import { z } from "zod";
import { isId } from "./identifier";
import { CoreError } from "./model";

const groupId = z.string().refine(isId);
const settingsSchema = z.strictObject({
  changes: z
    .array(
      z.strictObject({
        id: groupId,
        name: z.string().max(1000).trim().min(1).optional(),
        hidden: z.boolean().optional(),
      }),
    )
    .max(1000),
  order: z.array(groupId).max(1000).optional(),
});

export type ProjectGroupSettings = z.infer<typeof settingsSchema>;

export function readProjectGroupSettings(value: unknown): ProjectGroupSettings {
  const result = settingsSchema.safeParse(value);
  if (!result.success)
    throw new CoreError("INVALID_DATA", "Invalid project group settings.");
  const { changes, order } = result.data;
  if (
    new Set(changes.map(({ id }) => id)).size !== changes.length ||
    (order && new Set(order).size !== order.length)
  )
    throw new CoreError("INVALID_DATA", "Duplicate project group.");
  return result.data;
}
