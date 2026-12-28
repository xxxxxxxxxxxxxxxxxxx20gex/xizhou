# MCP 服务状态

- 模块职责：管理服务器配置、注册、连接、OAuth 与资源读取。传输协商由[原版内核](protocol-status.md)负责。
- 当前状态：独立服务按有效配置启用。托管包中的本机服务须[单独授权](../decisions/ADR-008-plugin-service-consent.md)。选择插件只影响回合能力，不能据此判断进程启停。独立 MCP 不参与 `@` 候选。
- 最近变更：同一会话的管理页在编辑或保存期间切走会保留表单，隐藏期间暂停刷新。切换会话后释放原表单。
- 当前接口：[管理页与浮窗](../../src/features/commands/McpStatusPanel.tsx)共用[状态读取](../../src/features/runtime/useAgentCommands.ts)和[注册匹配](../../src/features/extensions/mcpConfig.ts)。[刷新路径图](../diagrams/extension-refresh.svg)标出目录与服务的不同触发源。
- 最后更新：2026-12-28

## 查询与启动

| 操作 | Core 调用和可见范围 |
| --- | --- |
| 未打开会话，进入面板 | 读取有效配置层和可见的包声明，不自动探测。仅在运行时注册的服务可能缺席。 |
| 已打开会话，进入面板 | [按需恢复订阅](workspace-thread-status.md#目录与历史)，以 `mcpServerStatus/list` 的 `toolsAndAuthOnly` 查询列表，不新建会话。 |
| 主动刷新 | 重载配置并发现服务。无会话时即使查询轻量列表，也可能临时启动已启用的服务。 |
| 展开一项 | 按名称查询 `full`。有会话时附带环境 ID，无会话时查询只传名称。 |

- 托管包声明没有环境，按服务名和完整插件 ID [匹配唯一注册](../../src/features/extensions/mcpConfig.ts)。列表已指定环境时必须同时匹配该环境。未匹配或结果含糊时提示刷新。OAuth 与资源读取沿用匹配到的 `environmentId`。
- 只以 `runtimeStatus` 判断连接。未探测的声明显示配置状态，探测无运行状态显示「状态未知」。搜索可匹配服务名和所属插件名。
- 启用的服务可能随线程在首条消息前初始化，退订也不保证进程立即退出。实测范围见[传输与启动探针](../verification/extensions.md#mcp-传输与启动)。

## 配置与反馈

- 管理页默认打开「个人」。[配置读取](../../src/features/extensions/mcpConfig.ts)复用 `config/read` 已返回的层，只为分组提取名称。「系统内置」显示 `@openai-primary-runtime` 插件注册，以及仅由有效的随包、系统或管理层声明的共享服务。项目、用户、外部插件、其他环境和来源不明确的注册在「个人」。同名时插件与环境注册独立展示，编辑操作仅绑定用户配置记录。
- 「插件 → MCP」与 `/mcp` 浮窗共用服务器状态和配置表单。MCP 启动状态、OAuth 结果及本地 MCP 配置写入只更新 `mcpRevision`。进入 MCP 标签时读取服务器，按名称过滤。管理页中的表单仅在内存保留。同一会话返回对话或打开模块后，再进「插件」仍可继续编辑。切换会话、切换数据目录或取消编辑会释放表单和原始配置快照，浮窗沿用原关闭行为。
- [连接表单](../../src/features/commands/McpConnectionFields.tsx)使用[配置草稿](../../src/features/extensions/mcpDraft.ts)。STDIO 编辑命令、逐项参数、固定和传递环境变量、工作目录。流式 HTTP 编辑地址、Bearer 来源、固定和引用变量的请求头。切换连接方式保留普通草稿，保存仅提交选定方式的连接字段和原有通用策略。协议版本由[内核协商](protocol-status.md)，独立配置不放宽个人插件的服务限制。
- `/mcp` 浮窗合并显示全部来源。工具和资源按需展开，新增或编辑时表单替换列表。浮窗表单独立滚动，底部固定保存和取消。删除需模态确认。
- MCP 启动提示：启动失败按 Thread、环境和服务器名隔离为 8 秒警告，同一可见失败不延长计时。非失败状态刷新面板并清除对应警告；Runtime 停止清理启动警告。OAuth 结果仍提供反馈。
- 安全与生命周期：Token 通过系统凭据或环境变量引用，新增或替换 MCP Token 后需在任务结束后重启 Runtime；扩展变更刷新状态，不自动中断任务。凭据写入失败不撤销已写配置，须重新编辑补充 Token；删除凭据失败保留确认框供重试。资源预览累计至 100000 字符即停止拼接，但 RPC 仍先接收完整响应。非模态命令面板不限制焦点，删除确认使用原生模态 dialog。

## 风险与验证

- 已知问题：状态查询不能证明真实账号权限。令牌写入失败时配置可能已生效。大资源预览的截断只限制界面文本。
- 下一步：复测真实第三方 OAuth、系统凭据故障与恢复。
- 验证证据：2026-12-21，`test:mcp-layout`、Vitest、Windows Debug 与隔离 Core 的范围见[专项验证](../verification/extensions.md#mcp-传输与启动)。配置与引用的关系见[个人插件](agent-capabilities-status.md#个人插件)。
