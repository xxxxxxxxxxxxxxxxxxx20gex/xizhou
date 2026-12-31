# 审批状态

- 模块职责：接收 app-server 反向请求并让用户批准或拒绝 Shell、文件和权限操作。
- 当前状态：常规对话的三类审批、工具结构化问答与 MCP elicitation 共用反向请求队列。新启动的 UI 默认使用「完全访问」。`request_user_input_async` 随 AgentMessage 抵达，由[时间线问答卡片](timeline-status.md#输入确认与历史编辑)处理。
- 最近变更：`item/tool/requestUserInput` 使用[单题面板](../../src/features/interactions/UserInputDialog.tsx)，按请求在内存中保存题号和草稿。收起后不提交，优先展示其他待处理请求，包括新到的侧聊审批。点击「继续回答」或从对应通知返回时恢复原题。全部答完后按问题 ID 一次回传，推荐标记只改变显示。取消仍返回空的 `answers`。见[问答验证](../verification/conversation.md#消息发送与输入框)。
- [侧聊](side-chat-status.md#权限与审批)跟随所属主对话的权限和审批设置。即使切到其他主会话，[审批弹窗](../../src/features/interactions/ServerInteractionDialog.tsx)仍显示侧聊请求。有首问文本时显示摘要，否则显示「侧边聊天」。「本侧聊允许」只针对发起请求的临时线程。线程关闭时清除该线程的待处理请求。
- 当前会话和侧聊都没有待处理请求时，后台主会话的请求显示为「其他会话待处理」。通过[系统通知](ui-shell-status.md#后台任务提醒)返回时，按会话与请求定位，未提交的问答或 MCP 表单按请求对象在内存中隔离。提交、拒绝只响应当前展示的请求，已关闭或被替换的请求不可操作。
- [临时插件对话](app-server-client-status.md#连接和消息归属)要求只读、禁网和 `never` 回执，匹配该线程的审批及结构化交互直接拒绝，不进入主队列。插件工具调用由宿主单独路由。
- [历史标识与恢复流程](../diagrams/conversation-history.svg)中的[本地摘要](workspace-thread-status.md#打开与订阅)用 `state_5.sqlite` 的 `sandbox_policy`、`cwd` 和按[会话归属](workspace-thread-status.md#侧栏收录与排序)解析的项目来源判断权限。受限网络下，内核托管策略的写入目录为当前目录或与全部来源完全匹配时，按工作区写入回显。额外写入仍显示自定义。缺记录时按钮只显示「权限」。索引不提供命名档位的身份，自定义档位可能与内置档位具有相同的访问范围。该值只供按钮展示，不用于勾选菜单、设置审批人或发送执行参数。打开菜单或继续执行时仍按内核回执核对。
- 权限选择：打开权限菜单时按项目调用 `permissionProfile/list`，只开放 Core 明确允许的三个内置档位。新建或主动切换时传 `permissions`（`:read-only`、`:workspace`、`:danger-full-access`）与审批策略，不再手工合成沙箱。新建回执与请求的档位或审批策略不符时不发首条消息，保留草稿。多来源项目的「工作区写入」只取当前项目的来源，共享目录不会合并两个项目的写入范围。项目设置和[权限菜单](../../src/features/approvals/PermissionModeSelector.tsx)显示范围。
- 权限回显：新建、恢复、分叉使用响应中的 `activePermissionProfile`，旧会话无标识时按生效沙箱显示，自定义档位和外部沙箱不假冒只读。已有会话修改只由 `thread/settings/updated` 更新选择；拒绝时保留原显示。审批人独立于权限，完全访问预设使用 `never`。未提供自定义配置编辑器。
- 自动审批：消费 `autoApprovalReview` started/completed，只保留审查 ID、状态、风险、目标 Item 和时间。迟到的 started 不覆盖 completed。
- 当前接口：`ServerInteractionStore`、`ServerInteractionDialog`、`PermissionModeSelector` 和 `onReverseRequest`。
- 权限菜单：打开聚焦当前模式，方向键循环，支持 Home／End；Tab 关闭，Escape 或选择后焦点返回触发按钮。档位单选、自动审查独立勾选，不提供“永久允许”。外观见 [DESIGN.md](../../DESIGN.md)。

## 风险与验证

- 已知问题：自动审批只作为 Turn 中间过程摘要展示，不作为可审计的持久化审批记录；其他会话入口依次打开未处理请求，不直接提交答案。
- 下一步：完善日期和日期时间等专用输入控件。异步问答的回复关联及历史恢复边界见 [时间线](timeline-status.md)。
- 验证证据：多来源写入范围见[多目录工作区验证](../verification/conversation.md#历史与阅读)。2026-12-22，[权限选择器](../../src/features/approvals/PermissionModeSelector.test.tsx)与组件测试覆盖历史标识、等待回执、禁用与键盘选择、设置拒绝和会话隔离。审批事件用模拟数据检查去重、乱序和缺失。界面验证见[历史与阅读](../verification/conversation.md#历史与阅读)，真实 Core 的权限回执及 Windows 沙箱执行另见[系统集成](testing-release-status.md#内核与系统集成)。
- 最后更新：2026-12-31
