# 项目总状态

- 当前阶段：Milestone 2 · P0 Windows 桌面编程工作台。
- 最后更新：2026-12-24

## 跨模块当前快照

安装版与开发版可能显示相同版本号。v0.5.0 安装版左栏为「技能」，主分支已改为「插件」。判断功能以对应标签的源码和发布说明为准，实际运行的内核另查[启动来源](runtime-status.md#内核来源)。

公开仓库为 [栖舟（xizhou）](https://github.com/xxxxxxxxxxxxxxxxxxx20gex/xizhou)。[正式发布](../../README.md#发布-windows-安装包)由 Windows 发布机签名并上传 GitHub，私库 Actions 接力同步、验收和归档下载站。[下载站](https://xizhou.doublell.online/)提供 Windows 安装器，GitHub Release 保留备用下载和客户端更新。旧客户端仍使用改名前的更新地址，需保留旧路径的重定向。参见[静态站接入与更新验证](testing-release-status.md#最近发布)。

| 范围 | 应用 / Core | 核对依据 |
| --- | --- | --- |
| `main` 开发版 | 0.5.0 / 0.177.4 | [应用版本](../../package.json)、[暂存清单](../../bundled/runtime-manifest.json)和[开发版指南](../../README.md)。 |
| 最近发布 | v0.5.0 / 0.177.4 | [更新说明与升级前备份](../releases/v0.5.0.md)和[发布资产验证](testing-release-status.md#最近发布)。 |

| 跨模块流程 | 责任边界与接手入口 |
| --- | --- |
| 执行与连接 | React 经 Tauri 的 stdio JSON-RPC 连接唯一核心 `codex app-server`。[收起和再启动](ui-shell-status.md#窗口与设置)保留原进程。主动退出和更新安装共用[清理流程](runtime-status.md)。 |
| 模型与渠道 | [激活渠道](model-config-status.md)提供候选，[协议适配](../model-protocols.md)决定请求路径和参数。已发送会话沿用原协议，跨协议手动新建。切换渠道或模型不重置[权限](approvals-status.md)。 |
| 主会话与侧聊 | [项目与线程](workspace-thread-status.md)负责本地阅读、按需恢复和队列。[时间线](timeline-status.md)处理消息、链接跳转、审批与[变更](diff-status.md)。[侧聊](side-chat-status.md)独立保留临时上下文。[后台提醒](ui-shell-status.md#后台任务提醒)按会话定位。 |
| 数据与扩展 | [数据目录](runtime-status.md)独立于官方 Codex，[凭据](credentials-status.md)与普通配置分开。[插件包与技能](agent-capabilities-status.md)按回合选择，[服务启动与授权](mcp-status.md)单独管理。[内置 UI 插件](../plugin-development.md)随应用编译，宿主提供智能体连接，业务工具由插件定义。 |

## 项目级风险

- [多协议验证](../verification/model-routing.md)区分本机模拟和真实服务。跨渠道提交会把所需历史交给新上游。来源不明时仅在协议明确时可重选渠道，否则需恢复原模型或新建对话。不可移交的压缩内容会阻止发送。工具、图片与长上下文能力不保证等价。v0.5.0 整包增量见[资源开销](../verification/model-routing.md#资源开销)。
- Core 可能后台迁移旧会话。升级前备份完整 `CODEX_HOME`，降级不保证能读取已迁移数据。隔离探针不能代表大型旧库、忙文件或损坏数据，见 [ADR-005](../decisions/ADR-005-native-history-migration.md)。
- [客户端](app-server-client-status.md)隔离旧进程事件，但不会自动恢复崩溃时的任务。渠道配置和系统凭据跨存储写入只有失败补偿，不能保证崩溃原子性。
- 2026-12-23，Archify 在 TypeScript 扩展和运行时之间发现双向依赖，扩展侧从运行时导入的 [AppServerClient](../../src/features/extensions/pluginPackages.ts) 仅用于类型。未启用分层检查，不能据此判断运行时循环。修改[服务刷新](mcp-status.md#查询与启动)、[回合与队列](workspace-thread-status.md#风险与验证)时复查迟到回执与失败恢复。Rust 目录解析和插件检查、Go 转发和协议转换的主要风险是分支组合，回归入口见[专项检查](testing-release-status.md#专项覆盖与边界)。
- 文件大小未知或检查后变大时，预览仍可能完整传输；超长活动、大型变更及完整 WebView2 操作仍需验证。浏览器专项不等于真实桌面验收。
- Runtime 二进制不进入 Git。打包会重新暂存，`release:verify` 不比对 Git 提交；上传前须按[发布步骤](../../README.md#发布-windows-安装包)核对候选提交的清单。客户端构建和质量门禁仍在本机执行。Updater 验签不能替代 Windows Authenticode。

## 下一里程碑

1. 验收真实系统凭据、外网跨渠道对话和第三方 MCP OAuth，维持个人 API Key 使用边界。
2. 在允许通知的 Windows 环境验收点击返回、跨会话待办和断线恢复，再从[对话候选方向](../../design-plans/conversation-experience.md)选择下一项。
3. 在干净 Windows 环境复核安装升级、沙箱和配套程序，建立客户端 CI 与 Authenticode 签名基线。

## 完整验证基线

- 2026-12-24，工作区以 `VITEST_MAX_WORKERS=4` 通过 `pnpm test:quality`，包含 120 个文件共 1130 项 Vitest、34 项高德离线、129 项 Rust（另 3 项按需运行）、Go test/vet、四协议与双渠道隔离探针、类型检查、静态分析和生产前端构建。
- [Debug 与协议验证](testing-release-status.md#当前验证基线)、[浏览器、桌面与技能离线专项](testing-release-status.md#专项覆盖与边界)独立执行。已发布内容以[发布记录](testing-release-status.md#最近发布)为准。
