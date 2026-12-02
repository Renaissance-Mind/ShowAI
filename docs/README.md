# ShowAI documentation

**Language:** English | [简体中文](i18n/index.zh-CN.md)

ShowAI is the evolving interface between humans and agents: your agent's answers become interfaces — interactive, archived, and evolving as you use them. New to ShowAI? Start with the quick start.

Guides describe the current source. The released app, the plugin and hosted services update separately; downloads are on [GitHub Releases](https://github.com/Renaissance-Mind/ShowAI/releases).

## Start here

| Guide                                          | Contents                                            |
| ---------------------------------------------- | --------------------------------------------------- |
| [Quick start](quick-start.md)                  | Install on macOS or Windows, connect an agent, create and share your first interface   |
| [Use in Claude Code and Codex](codex.md)       | Install the plugin from the app, projects and pages |
| [Built-in agent](agent-host.md)                | Local/API, Cloud and paired Mac execution           |
| [Page and Board](page-surface.md)              | Nested containers, drawing, reading and shortcuts   |
| [Portable ink](portable-ink.md) | Shared pen and marker format, editing and compatibility |
| [Local browser edition](local-browser.md)      | Run from source on macOS, Linux and Windows         |
| [ChatGPT on the web (local MCP)](chatgpt.md) | Desktop tunnels, pairing, permissions and updates            |

## Components and templates

| Guide                                            | Contents                                                |
| ------------------------------------------------ | ------------------------------------------------------- |
| [Components and templates](catalog-lifecycle.md) | Scopes, immutable versions, composition and publication |
| [Skills and workflows](skills.md)                | Six Skills, chat previews and saved pages                             |
| [Template folders](template-bundles.md)          | Metadata, guides and component libraries                |
| [Component parameters](component-parameters.md)  | Generated references, omission and relation checks      |
| [G2 data charts](g2-components.md)               | 43 charts, datasets and field mapping                   |
| [Mind maps](mindmap.md)                          | Layouts, shortcuts, data and export                     |
| [Diagram components](diagram-components.md)      | Archify, Diagram Design and Fireworks                   |
| [Application icons](icons.md)                    | Icon browser, shared exports and SVG                    |

## Storage and services

| Guide                                                | Contents                                               |
| ---------------------------------------------------- | ------------------------------------------------------ |
| [Content library](versioned-library.md)              | SQLite current state, drafts, recovery and maintenance |
| [ShowAI Cloud](cloud.md)                             | Accounts, linked servers and model sources             |
| [Project synchronization](project-sync.md)           | Self-hosting, permissions, transfer and conflicts      |
| [Server operations](server-operations.md)            | Consistent backup, restore, migration and budgets      |
| [Cloudflare MCP deployment](cloud-mcp-deployment.md) | Gateway, shared guides and acceptance                  |

## Integration and development

[UI scenarios](ui-lab.md) provides an interactive real-app Demo, shared interaction steps, background screenshots and visual comparison.

Use the [independent UI acceptance template](../examples/ui-acceptance/README.md) for a preview and checks owned by one task.

| Guide                                                           | Contents                                               |
| --------------------------------------------------------------- | ------------------------------------------------------ |
| [Agent integration](agent-integration.md)                       | stdio/HTTP, OAuth, tools and presentation              |
| [CLI reference](agent-usage.md)                                 | Scripts, diagnostics, service setup and administration |
| [Artifact format v3](artifact-format.md)                        | Nodes, geometry, components, export and limits         |
| [Brand assets](branding.md)                                     | Logo source, variants and generation                   |
| [Development and testing](development.md)                       | Instances, `dev:status`, interaction benchmarks, test suites and CI            |
| [Contributing a built-in component](contributing-components.md) | Contract, registration points and verification         |
| [Contributing a built-in template](contributing-templates.md)   | Folder, registration, revisions and system workflow    |

[Plugin documentation](../plugins/showai/README.md) covers the Skills and installing from source. [Contributing](../CONTRIBUTING.md) explains what each kind of change updates and how to verify it; participation follows the [Code of Conduct](../CODE_OF_CONDUCT.md).

## Runtime-provided reference

After building, inspect the current operation guide from the repository:

```sh
node dist-runtime/scripts/cli.mjs guide --json
node dist-runtime/scripts/cli.mjs runtime info --json
```

For installed applications, use the actual command from Settings or the selected library's `agent-runtime.json`. Agent document operations use MCP, and workflows come from the installed ShowAI Skills for both local and hosted connections.

Report documentation problems through [GitHub Issues](https://github.com/Renaissance-Mind/ShowAI/issues), including the affected language, guide and runtime version. When contributing, update the paired English/Chinese guide and both indexes.
