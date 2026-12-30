# 项目总状态

- 当前阶段：Milestone 2 · P0 Windows 桌面编程工作台。
- 最后更新：2026-12-31

## 跨模块当前快照

核对安装版时，先在「设置 → 关于」确认版本，再对照[发布记录](testing-release-status.md#最近发布)、对应标签和更新说明。旧版插件入口见[使用指南](../user-guide.md#管理扩展)。实际运行的内核另查[启动来源](runtime-status.md#内核来源)。

[栖舟](https://github.com/xxxxxxxxxxxxxxxxxxx20gex/xizhou)提供 [Windows 安装包](https://xizhou.doublell.online/)。[正式版本](../windows-release.md)在本机签名，GitHub Releases 提供原包和更新清单。官网提供同版[备用下载](https://xizhou.doublell.online/#backup)。旧客户端依赖改名前的更新地址，需保留旧路径的重定向。参见[已发布版本与更新验证](testing-release-status.md#最近发布)。

| 范围 | 应用 / Core | 核对依据 |
| --- | --- | --- |
| `main` | 0.8.0 / 0.177.4 | [应用版本](../../package.json)、[暂存清单](../../bundled/runtime-manifest.json)和[开发指南](../development.md)。 |
| 最近发布 | v0.8.0 / 0.177.4 | [更新说明与升级前备份](../releases/v0.8.0.md)和[发布资产验证](testing-release-status.md#最近发布)。 |

| 跨模块流程 | 责任边界与接手入口 |
| --- | --- |
| 执行与连接 | React 经 Tauri 的 stdio JSON-RPC 连接唯一核心 `codex app-server`。[收起和再启动](ui-shell-status.md#窗口与设置)保留原进程。主动退出和更新安装共用[清理流程](runtime-status.md)。 |
| 模型与渠道 | [新会话](model-config-status.md)按激活渠道选模。渠道提供凭据可见的 ID，栖舟按[原厂资料](../model-protocols.md#原厂接口依据)维护协议。原生 Responses 由同一 Core 按渠道直连，其他协议和部分旧历史按需启动[本机组件](../model-protocols.md#转换与传输)。原生对话换站、任何对话换协议都需手动新建。 |
| 主会话与侧聊 | [项目与线程](workspace-thread-status.md)负责本地阅读、按需恢复和队列。[项目 ID](workspace-thread-status.md#侧栏收录与排序)区分共享目录中的会话与归档，Codex 工作区、[项目文件与搜索](workspace-thread-status.md#项目文件与工作台事件)和[工作区写入](approvals-status.md)只使用当前项目的来源。[时间线](timeline-status.md)处理消息、链接跳转、审批与[变更](diff-status.md)。[侧聊](side-chat-status.md)复用主对话输入组件，跟随所属主会话的权限和审批设置，按标签保留草稿与独立临时上下文。[后台提醒](ui-shell-status.md#后台任务提醒)按会话定位。 |
| 数据与扩展 | [数据目录](runtime-status.md)独立于官方 Codex，[凭据](credentials-status.md)与普通配置分开。[内置技能](agent-capabilities-status.md#随包技能的职责)随客户端更新、按需启用。插件包与技能按回合选择，[服务启动与授权](mcp-status.md)单独管理。 |
| 工作台功能模块 | 在「插件」中统一[打开和固定模块](ui-shell-status.md#内置-ui-插件与桌宠)。侧栏与页面生命周期独立。[内置 UI 插件](../plugin-development.md)随应用编译，宿主连接 Codex，插件定义业务操作。[个人检查清单](../user-guide.md#功能模块)可以独立安装、更新和回退。 |

## 项目级风险

- [多协议验证](../verification/model-routing.md)区分本机模拟和真实服务。兼容和旧版路由若允许手动换站，所需历史会发给新上游。工具、图片和长上下文能力不保证等价。旧客户端可能无法续聊新 Provider 的会话，回退前保留原数据目录。
- Core 可能后台迁移旧会话。升级前备份完整 `CODEX_HOME`，降级不保证能读取已迁移数据。隔离探针不能代表大型旧库、忙文件或损坏数据，见 [ADR-005](../decisions/ADR-005-native-history-migration.md)。
- [客户端](app-server-client-status.md)隔离旧进程事件，但不会自动恢复崩溃时的任务。渠道配置和系统凭据跨存储写入只有失败补偿，不能保证崩溃原子性。
- 文件大小未知或检查后变大时，预览仍可能完整传输；超长活动、大型变更及完整 WebView2 操作仍需验证。浏览器专项不等于真实桌面验收。
- Runtime 二进制不进入 Git。打包会重新暂存，`release:verify` 不比对 Git 提交；上传前须按[发布步骤](../windows-release.md)核对候选提交的清单。客户端构建和质量门禁仍在本机执行。Updater 验签不能替代 Windows Authenticode。

## 下一里程碑

1. 验收真实系统凭据、外网跨渠道对话和第三方 MCP OAuth，维持个人 API Key 使用边界。
2. 在允许通知的 Windows 环境验收点击返回、跨会话待办和断线恢复，再从[对话候选方向](../../design-plans/conversation-experience.md)选择下一项。
3. 在干净 Windows 环境复核安装升级、沙箱和配套程序，建立客户端 CI 与 Authenticode 签名基线。

## 完整验证基线

- 2026-12-31，`main` 工作区以 `VITEST_MAX_WORKERS=2`、`NO_PROXY=127.0.0.1,localhost,::1` 通过 `pnpm test:quality`，包含 129 个文件共 1307 项 Vitest、34 项高德离线、[智能体离线评测](../verification/model-routing.md#智能体行为评测)、144 项常规 Rust 测试、Go test/vet、类型检查、静态分析和生产前端构建。Rust 默认跳过的 5 项中，模型提示词专项由离线评测单独执行。
- [Debug 与协议验证](testing-release-status.md#当前验证基线)、[浏览器、桌面与技能离线专项](testing-release-status.md#专项覆盖与边界)独立执行。已发布内容以[发布记录](testing-release-status.md#最近发布)为准。
