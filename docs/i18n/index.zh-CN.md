# ShowAI 文档

**语言：** [English](../README.md) | 简体中文

ShowAI 是可进化的人机交互界面：Agent 的回答不再只是一段文字，而是一个可以交互、可以归档、在使用中不断进化的界面。初次使用从快速上手开始。

指南对应当前源码。已发布的 App、插件和托管服务分别更新；下载见 [GitHub Releases](https://github.com/Renaissance-Mind/ShowAI/releases)。

## 开始使用

| 文档                                             | 内容                                  |
| ------------------------------------------------ | ------------------------------------- |
| [快速上手](quick-start.zh-CN.md)                 | 在 macOS 或 Windows 上安装、连接 Agent、创建并分享第一个界面    |
| [在 Claude Code 与 Codex 中使用](codex.zh-CN.md) | 从 App 安装插件、项目与页面工作流     |
| [内置 Agent](agent-host.zh-CN.md)                | 本机/API、云端与配对 Mac 执行         |
| [Page 与 Board](page-surface.zh-CN.md)           | 嵌套容器、绘画、阅读与快捷键          |
| [可移植墨迹](portable-ink.zh-CN.md) | 钢笔与荧光笔的数据格式、编辑和兼容性 |
| [本地浏览器版](local-browser.zh-CN.md)           | 在 macOS、Linux 与 Windows 从源码运行 |
| [网页版 ChatGPT（本机 MCP）](chatgpt.zh-CN.md)     | 桌面隧道、配对、权限与更新            |

## 组件与模板

| 文档                                      | 内容                                 |
| ----------------------------------------- | ------------------------------------ |
| [组件与模板](catalog-lifecycle.zh-CN.md)  | 作用域、不可变版本、组合与发布       |
| [Skills 与工作流程](skills.zh-CN.md)      | 六个 Skill 与任务分工                |
| [模板文件夹](template-bundles.zh-CN.md)   | 元信息、指南与组件库                 |
| [组件参数](component-parameters.zh-CN.md) | 生成式参数参考、省略行为与关系校验   |
| [G2 数据图表](g2-components.zh-CN.md)     | 43 种图表、数据源与字段映射          |
| [思维导图](mindmap.zh-CN.md)              | 布局、快捷键、数据与导出             |
| [图形组件](diagram-components.zh-CN.md)   | Archify、Diagram Design 与 Fireworks |
| [应用图标](icons.zh-CN.md)                | 图标浏览器、共享来源与 SVG           |

## 保存与服务

| 文档                                                 | 内容                              |
| ---------------------------------------------------- | --------------------------------- |
| [内容库](versioned-library.zh-CN.md)                 | SQLite 当前内容、草稿、恢复与维护 |
| [ShowAI Cloud](cloud.zh-CN.md)                       | 账号、服务绑定与模型来源          |
| [项目服务器与同步](project-sync.zh-CN.md)            | 自部署、权限、传输与冲突          |
| [服务器运维](server-operations.zh-CN.md)             | 一致备份、恢复、迁移与预算        |
| [Cloudflare MCP 部署](cloud-mcp-deployment.zh-CN.md) | 网关、共享指南与部署检查          |

## 集成与开发

[界面场景](ui-lab.zh-CN.md)提供真实应用 Demo、共享交互步骤、后台截图和视觉比较。

各任务可复制[独立界面验收模板](../../examples/ui-acceptance/README.zh-CN.md)，交付自己的预览和检查结果。

| 文档                                             | 内容                                       |
| ------------------------------------------------ | ------------------------------------------ |
| [Agent 接入](agent-integration.zh-CN.md)         | stdio/HTTP、OAuth、工具与展示              |
| [CLI 脚本参考](agent-usage.zh-CN.md)             | 脚本、诊断、服务配置与运维                 |
| [页面数据格式 v3](artifact-format.zh-CN.md)      | 节点、几何、组件、导出与限制               |
| [品牌资源](branding.zh-CN.md)                    | 标识来源、变体与生成                       |
| [开发与测试](development.zh-CN.md)               | 开发实例、`dev:status`、交互性能基准、测试套件与持续集成 |
| [贡献内置组件](contributing-components.zh-CN.md) | 数据契约、注册点与验证                     |
| [贡献内置模板](contributing-templates.zh-CN.md)  | 文件夹、注册、修订与系统呈现规则           |

[插件说明](../../plugins/showai/README.zh-CN.md)介绍各个 Skill 与从源码安装。[参与开发](CONTRIBUTING.zh-CN.md)说明每类改动需要更新什么、如何验证，参与项目须遵循[行为准则](CODE_OF_CONDUCT.zh-CN.md)。

## 运行时提供的参考

源码构建后，在仓库查询当前指南与能力：

```sh
node dist-runtime/scripts/cli.mjs guide --json
node dist-runtime/scripts/cli.mjs runtime info --json
```

已安装软件使用设置或目标库 agent-runtime.json 中的真实命令。Agent 文档操作使用 MCP，本机与托管连接的工作流均从已安装的 ShowAI Skill 读取。

可通过 [GitHub Issues](https://github.com/Renaissance-Mind/ShowAI/issues) 报告文档问题，注明语言、指南与运行时版本。贡献修改时同步中英文对应指南及两个目录。
