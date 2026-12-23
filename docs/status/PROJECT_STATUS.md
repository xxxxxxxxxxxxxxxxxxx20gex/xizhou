# 项目总状态

- 当前阶段：Milestone 2 · P0 Windows 桌面编程工作台。
- 最后更新：2026-12-23

## 跨模块当前快照

安装版与开发版可能显示相同版本号。v0.5.0 安装版左栏为「技能」，主分支已改为「插件」。判断功能以对应标签的源码和发布说明为准，实际运行的内核另查[启动来源](runtime-status.md#内核来源)。

公开仓库为 [栖舟（xizhou）](https://github.com/xxxxxxxxxxxxxxxxxxx20gex/xizhou)。旧客户端仍使用改名前的更新地址，需保留旧路径的重定向，见[更新验证](testing-release-status.md#最近发布)。

| 范围 | 应用 / Core | 核对依据 |
| --- | --- | --- |
| `main` 开发版 | 0.5.0 / 0.177.4 | [应用版本](../../package.json)、[暂存清单](../../bundled/runtime-manifest.json)和[开发版指南](../../README.md)。 |
| 最近发布 | v0.5.0 / 0.177.4 | [更新说明与升级前备份](../releases/v0.5.0.md)和[发布资产验证](testing-release-status.md#最近发布)。 |

- **执行与配置**　React / Tauri 通过 stdio JSON-RPC 连接唯一执行核心 `codex app-server`。主窗[收起到后台与重复启动](ui-shell-status.md#窗口与设置)保留原进程，主动退出和更新安装共用[核心清理](runtime-status.md)。[会话选模](model-config-status.md)只列当前激活渠道已保存的模型，已有会话按原协议筛选，兼容多接口的模型只列一次。[高级设置](../model-protocols.md#高级设置与请求字段)按型号和协议管理参数。智谱和百炼的[官方地址](../model-protocols.md#原厂接口依据)支持同站多路径。跨协议需手动新建对话，多会话仍可并发使用不同渠道。未启用渠道标识的单站纯 Responses 直连，其余经[本机组件](../decisions/ADR-009-conversation-model-routing.md)。切换激活渠道或换模型无需重启，不重置[会话权限](approvals-status.md)。
- **对话体验**：主分支支持[首条消息即时显示](timeline-status.md#输入确认与历史编辑)、[目标控制](agent-capabilities-status.md#目标控制)、[本地阅读、按需恢复、排队编辑与搜索](workspace-thread-status.md#目录与历史)、[分页与输出回读](timeline-status.md)和[图标红点与后台通知](ui-shell-status.md#后台任务提醒)。[隔离验证和未验范围](testing-release-status.md#对话能力隔离核对)单独记录。
- **会话与文件**：[项目与线程](workspace-thread-status.md)负责恢复、分叉、排队、临时只读侧聊和文件预览；[时间线](timeline-status.md)呈现消息、工具过程、审批和[文件变更摘要](diff-status.md)。
- **数据与扩展**：[运行目录](runtime-status.md)与官方 Codex 隔离，支持仅切换或校验复制后切换，迁移后可单独确认清理重复历史和粘贴图片；渠道密钥只存于 Windows Credential Manager；[可选凭证技能](credentials-status.md)另用明文文件。[个人插件、技能与 MCP](agent-capabilities-status.md)由工作台管理，主对话可用 `@` 搜索技能、插件和文件。栖舟办公作为[内置原生插件](agent-capabilities-status.md#技能来源与能力边界)按需安装，个人插件经确认安装、按普通回合选择。[本机服务需另行授权](../decisions/ADR-008-plugin-service-consent.md)，可在消息发送前启动或后台驻留。[内置 UI 插件](../plugin-development.md)可独立开发、随应用编译接入，不接入 Core 插件市场。栖舟提供[插件对话连接与独立选模](../plugin-development.md#插件对话)，支持编辑页在切换会话时保留现场，业务工具由插件定义。

## 项目级风险

- [多协议验证](testing-release-status.md#多协议验证)区分本机模拟和真实服务。跨渠道提交会把所需历史交给新上游。来源不明时仅在协议明确时可重选渠道，否则需恢复原模型或新建对话。不可移交的压缩内容会阻止发送。工具、图片与长上下文能力不保证等价。v0.5.0 整包增量见[发布验证](testing-release-status.md#最近发布)。
- Core 可能后台迁移旧会话。升级前备份完整 `CODEX_HOME`，降级不保证能读取已迁移数据。隔离探针不能代表大型旧库、忙文件或损坏数据，见 [ADR-005](../decisions/ADR-005-native-history-migration.md)。
- [客户端](app-server-client-status.md)隔离旧进程事件，但不会自动恢复崩溃时的任务。渠道配置和系统凭据跨存储写入只有失败补偿，不能保证崩溃原子性。
- 2026-12-23，Archify 复查 236 个手写 TypeScript 文件，未发现错误级问题，仍有 79 条警告，未配置分层检查。深度 3 仍有扩展和运行时的双向模块依赖，含延迟或类型引用。改动[会话控制与队列](workspace-thread-status.md#风险与验证)时优先复测状态切换、迟到回执和失败恢复。
- 文件大小未知或检查后变大时，预览仍可能完整传输；超长活动、大型变更及完整 WebView2 操作仍需验证。浏览器专项不等于真实桌面验收。
- Runtime 二进制不进入 Git。打包会重新暂存，`release:verify` 不比对 Git 提交；上传前须按[发布步骤](../../README.md#发布-windows-安装包)核对候选提交的清单。目前没有 CI；Updater 验签不能替代 Windows Authenticode。

## 下一里程碑

1. 验收真实系统凭据、外网跨渠道对话和第三方 MCP OAuth，维持个人 API Key 使用边界。
2. 在允许通知的 Windows 环境验收点击返回、跨会话待办和断线恢复，再从[对话候选方向](../../design-plans/conversation-experience.md)选择下一项。
3. 在干净 Windows 环境复核安装升级、沙箱和配套程序，建立 CI 与 Authenticode 签名基线。

## 完整验证基线

- 2026-12-23，`VITEST_MAX_WORKERS=4` 下 `pnpm test:quality` 通过，120 个前端测试文件共 1091 项、34 项高德离线、125 项 Rust（另 3 项按需运行）、Go test/vet、四协议与双渠道隔离探针，以及类型、静态分析和生产前端构建检查。
- [Debug 与协议验证](testing-release-status.md#当前验证基线)、[浏览器、桌面与技能离线专项](testing-release-status.md#专项覆盖与边界)独立执行。已发布内容以[发布记录](testing-release-status.md#最近发布)为准。
