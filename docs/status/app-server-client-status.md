# app-server 客户端状态

- 模块职责：维护双向 JSON-RPC 请求、响应、通知和反向请求。
- 当前状态：主会话、临时侧聊和插件对话复用同一连接。业务接口按[协议与生成类型](protocol-status.md)适配；有生成类型不代表存在业务调用。
- 最近变更：本机连接就绪后异步关闭本次 Core 的远控认证等待，不延迟业务请求。
- 当前接口：Tauri Transport、Thread／Turn、文件读写与监听、Skills、MCP、模型、Review、压缩、目标、Windows 沙箱和 Item 事件。`searchThreads`、`searchOccurrences` 负责正文查询，标题沿用 `thread/list.searchTerm`。见[历史搜索](workspace-thread-status.md#目录与历史)。插件工具处理 `item/tool/call`，审批与问答按[审批规则](approvals-status.md)分派。
- 最后更新：2026-12-27

## 连接和消息归属

- [会话打开流程](../../src/features/runtime/threadProviders.ts)统一处理启动、恢复和分叉。未指定来源时先读取线程元数据，显式设置原 Provider 与模型，并校验回执。历史列表传 `modelProviders: []` 覆盖所有渠道。只读查看休眠历史不准备兼容组件。
- `thread/start`、`thread/fork`、`thread/resume` 记录目录与禁用列表，设置通知更新、退订和断线清理。宿主记录读取失败时通过 `config/read` 找出托管包 ID，不调用服务。

- [文件变更](diff-status.md)从回合项与补丁更新通知读取。未使用的整轮差异不再进入会话状态。

- [插件对话](../../src/features/runtime/pluginAgent.ts)按次绑定动态工具，插件管理与桌宠共用临时线程入口，不向主对话注册安装工具。`turn/start` 过滤时保留非托管禁用项；记录上限 256 条，缺少托管包所需的上下文时要求重新打开会话。

- `xizhou-plugin` 不加入普通线程退订集合，完成时不刷新主历史。调用必须匹配进程代际、临时线程、回合及无命名空间的本轮工具名。取消或超时后释放监听，在原连接可用时尝试中断及退订；断开不重放。
- [需要重启的模型配置变更](model-config-status.md#保存与切换)与数据目录切换共用重连入口。会话内选择已配置模型无需重连。切换中禁止业务组件自行启动 Core，启动失败仅在已取得进程时请求停止。
- 连接按进程代际隔离。发送 `initialized` 后复核进程身份与连接状态。握手期间退出则启动失败，保持停止，下次显式启动重新握手。每次握手成功后调用一次 `remoteControl/disable`，失败只在当前连接记诊断，不重试或断开。验证见[协议状态](protocol-status.md#升级与验证)。
- [客户端](../../src/features/runtime/appServerClient.ts)用 `RpcNotSentError` 标识排队前插件校验、执行暂停或连接未就绪导致的本地拦截。`RpcResponseError` 表示收到内核拒绝。传输超时或断开时无法判定请求是否执行。
- 普通分叉先取元数据再分页，回退复用响应和游标并合并通知加载。旧历史例外见[协议状态](protocol-status.md)，消息 ID、占位和编辑见[时间线](timeline-status.md#输入确认与历史编辑)。
- `xizhou-side-chat` 不加入主会话自动退订集合，但参与全局运行状态跟踪。按 Thread ID 将增量、过程与生命周期事件分发到保留的侧聊，包括隐藏侧聊。完成不刷新主历史；删除通知与 RPC 回调幂等清理。保留和释放条件见[侧聊生命周期](side-chat-status.md)。
- 剪贴板图片经 `save_pasted_image` 存到 `CODEX_HOME/attachments`，以 `localImage` 发送，预览按需用 `fs/readFile`。恢复、读取和分页时仅重定位已迁移来源下的 `attachments/pasted-时间戳` 图片，不改项目引用或磁盘消息。托管图片保留 `fileId`，不下载到本地。

## 模型提示

- 缺少模型元数据但已采用默认值的固定通知不进入横幅或计数；模型不存在和请求失败仍显示。服务层级过滤见[模型配置](model-config-status.md)。
- 重路由、验证与安全缓冲按 Thread／Turn 隔离。主会话仅显示当前 Thread 的提示，其他来源可查诊断。安全缓冲不计时消失；解除、回合结束、终止错误或关闭 Thread 时清理，Runtime 停止清空会话提示。

## 风险与验证

- 2026-12-18，模拟传输验证插件工具序列化、跨回合拒绝、取消、断开及回收；真实内核和模型编辑见[插件专项](../verification/extensions.md)。
- 已知问题：没有自动重连、请求级取消和历史附件自动清理；未触发真实网关安全缓冲或重路由。
- 下一步：优先增加断线后的可控恢复，保持 Skills 和 MCP 的薄管理边界。
- 验证证据：2026-12-17，Vitest 校验握手身份、主会话与侧聊上下文和订阅归属；`runtime:probe-protocol` 与 `runtime:probe-upgrade` 使用隔离 Core 和模拟网关验证新身份握手、侧聊保留、队列及冷恢复，未发起真实模型请求。
- 相关决策：[ADR-003：Runtime 兼容更新](../decisions/ADR-003-compatible-runtime-updates.md)。客户端与执行核心的职责见[架构边界](../../AGENTS.md#架构边界)。
