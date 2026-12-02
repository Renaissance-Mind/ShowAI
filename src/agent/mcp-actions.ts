import { z } from "zod";
import type {
  McpServer,
  RegisteredTool,
} from "@modelcontextprotocol/sdk/server/mcp.js";
import { getObjectShape } from "@modelcontextprotocol/sdk/server/zod-compat.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { CoreError } from "../core/model";
import { mcpFailure } from "./presentation-tools";
import { actionRegistry, installToolCompatibility } from "./mcp-compat";

export function strictToolInputs<T extends McpServer>(
  server: T,
  boundProjectId?: string,
): T {
  const tools = new Map<string, RegisteredTool>();
  installToolCompatibility(server, tools, boundProjectId);
  const register = server.registerTool.bind(server) as (
    ...args: unknown[]
  ) => RegisteredTool;
  server.registerTool = ((...args: unknown[]) => {
    const tool = register(...args);
    let name = args[0] as string;
    tools.set(name, tool);
    const enforce = () => {
      const shape = getObjectShape(tool.inputSchema);
      if (shape) tool.inputSchema = z.object(shape as z.ZodRawShape).strict();
    };
    const update = tool.update.bind(tool);
    tool.update = (updates) => {
      update(updates);
      if (updates.name !== undefined && updates.name !== name) {
        tools.delete(name);
        if (updates.name) tools.set(updates.name, tool);
        name = updates.name ?? name;
      }
      if (updates.paramsSchema !== undefined) enforce();
    };
    enforce();
    return tool;
  }) as typeof server.registerTool;
  return server;
}

export interface ToolAction {
  fields: z.ZodRawShape;
  run(input: Record<string, unknown>): Promise<CallToolResult>;
}

const optional = (schema: z.ZodType) => schema.safeParse(undefined).success;
const required = (schema: z.ZodType): z.ZodType =>
  schema instanceof z.ZodOptional
    ? required(schema.unwrap() as z.ZodType)
    : schema;
const unlisted = new Set(["operationId", "message", "groupId"]);

export function actionTool(
  summary: string,
  actions: Record<string, ToolAction>,
) {
  const names = Object.keys(actions);
  if (!names.length) throw new Error("An action tool needs actions.");
  const variants = new Map<string, z.ZodType[]>();
  for (const [action, { fields }] of Object.entries(actions))
    for (const [key, schema] of Object.entries(fields)) {
      if (key === "action")
        throw new Error(`${action} cannot declare an action field.`);
      const empty = (schema as z.ZodType).safeParse(undefined);
      if (empty.success && empty.data !== undefined)
        throw new Error(`${action}.${key} cannot have a default.`);
      const list = variants.get(key) ?? [];
      const variant = required(schema as z.ZodType);
      if (!list.includes(variant)) list.push(variant);
      variants.set(key, list);
    }
  for (const [key, list] of variants)
    variants.set(
      key,
      list.filter(
        (variant) =>
          !list.some(
            (other) =>
              other instanceof z.ZodNullable && other.unwrap() === variant,
          ),
      ),
    );
  const inputSchema: Record<string, z.ZodType> = {
    action: z.enum(names as [string, ...string[]]),
  };
  actionRegistry.set(
    inputSchema.action,
    Object.fromEntries(
      Object.entries(actions).map(([name, { fields }]) => [name, fields]),
    ),
  );
  for (const [key, list] of variants)
    inputSchema[key] = (
      list.length === 1
        ? list[0]
        : z.union(list as [z.ZodType, z.ZodType, ...z.ZodType[]])
    ).optional();
  const signature = (fields: z.ZodRawShape) =>
    Object.entries(fields)
      .filter(([key]) => !unlisted.has(key))
      .map(([key, schema]) => (optional(schema as z.ZodType) ? `${key}?` : key))
      .join(",");
  const description = `${summary} Actions: ${names
    .map((name) => `${name}{${signature(actions[name].fields)}}`)
    .join("; ")}.`;
  const handler = async ({
    action,
    ...input
  }: Record<string, unknown>): Promise<CallToolResult> => {
    const selected = actions[action as string];
    if (!selected)
      return mcpFailure(
        new CoreError("INVALID_DATA", `Unknown action: ${String(action)}.`),
      );
    const parsed = z.object(selected.fields).strict().safeParse(input);
    if (!parsed.success)
      return mcpFailure(
        new CoreError(
          "INVALID_DATA",
          `${String(action)} accepts {${Object.keys(selected.fields).join(",")}}: ${parsed.error.issues
            .map(
              (issue) => `${issue.path.join(".") || "input"}: ${issue.message}`,
            )
            .join("; ")}`,
        ),
      );
    return selected.run(parsed.data);
  };
  return { description, inputSchema, handler };
}
