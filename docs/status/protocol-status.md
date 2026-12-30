# 协议与生成类型状态

- 模块职责：维护 app-server v2 调用面、生成类型和兼容门禁。
- 当前状态：[生成类型](../../src/generated/app-server)与 `codex-cli 0.177.4` 的 `generate-ts --experimental` 对齐。初始化声明 `experimentalApi: true`。实验性的已读、队列编辑与调序、命令输出回读和正文搜索接口只通过协议客户端调用。已发布版本见[发布记录](testing-release-status.md#最近发布)。
- 最近变更：复用 Core 项目接口，按项目 ID 关联会话与工作区。
- 最后更新：2026-12-30

## 插件与 MCP

- MCP 兼容性：0.177.4 的[本地 STDIO 策略](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/rmcp-client/src/protocol_mode.rs)支持对符合条件的服务先尝试新版发现。流式 HTTP 默认仍使用旧握手。栖舟未开启开发中的 [mcp_2026_07_28](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/features/src/lib.rs#L1960-L1964)，升级前用[隔离探针](../verification/extensions.md#mcp-传输与启动)复核两种传输。
- 插件引用：主对话通过 `plugin/list` 查询本地目录，限定 `marketplaceKinds: ["local"]`，[输入序列化](../../src/features/runtime/sessionInput.ts)将栖舟办公作为一条 v2 `UserInput.mention` 提交，路径为 `plugin://xizhou-office@xizhou-builtin`，不传草稿位置和显示名。`mcpServerStatus/list` 区分[列表与单项查询](mcp-status.md#查询与启动)。
- 当前接口：[扩展客户端](../../src/features/runtime/extensionClient.ts)复用 `plugin/read`、`plugin/install`、`plugin/uninstall` 与 `turn/start.disabledPluginIds`。用 `config/read` 核对服务包注册，不主动探活。`plugin/read` 返回的来源版本不能证明已安装版本。
- 仅[临时插件对话](app-server-client-status.md#连接和消息归属)使用实验字段 `thread/start.dynamicTools` 和反向请求 `item/tool/call`。动态工具列表不能限制内核的全部工具。

## 历史读取与迁移

- [协议客户端](../../src/features/runtime/appServerClient.ts)沿用 `experimentalApi: true`，调用 `project/list`、`project/create`、`project/update`。创建传 `idempotencyKey`，更新保留原有元数据。`project/changed` 刷新目录。`thread/start.projectId` 指定归属，`thread/fork` 由内核继承。`thread/list.projectId` 省略时查全部，传 ID 时查指定项目，传 `null` 时只查无归属会话。见[归属与迁移](workspace-thread-status.md#侧栏收录与排序)。
- 多目录会话在 `thread/start`、`thread/fork`、按需 `thread/resume` 及侧聊 `turn/start` 使用实验字段 `runtimeWorkspaceRoots`。恢复单目录时显式传 `[cwd]` 清除旧来源。已加载主会话及执行压缩、审查的侧聊用 `thread/settings/update.environments` 更新唯一的 `local` 环境，由 `thread/settings/updated` 回填。升级时用[序列化测试](../../src/features/runtime/projectWorkspace.test.tsx)和[真实请求探针](../../tests/scripts/probe-project-roots.mjs)复核。
- 侧聊通过 `permissions` 传递命名档位，保留 `approvalPolicy` 和 `approvalsReviewer`。分叉侧聊在 `turn/start.additionalContext` 使用独立的 `application` 条目说明父历史仅供参考，权限仍由 Core 执行。见[序列化测试](../../src/features/runtime/projectWorkspace.test.tsx)和[真实客户端探针](../../tests/scripts/plugin-probe/assistant.mjs)。
- 会话选模复用 Provider 下的模型 ID 与既有回合设置。原生对话恢复默认推理强度时使用实验字段 `collaborationMode`，触发条件见[请求字段](../model-protocols.md#高级设置与请求字段)。随包 Core 可在一个线程中按回合提交带来源的模型 ID，验证见[多协议验证](../verification/model-routing.md)。

- `thread/search`、`thread/searchOccurrences` 只用于历史工具栏。正文不可用时保留标题，命中游标交给 `thread/turns/list`。见[隔离核对](testing-release-status.md#对话能力隔离核对)。
- 权限与历史：未加载会话用 `thread/read` 和 `thread/turns/list` 读取，`thread/resume` 按需恢复 `activePermissionProfile`，已加载会话切回时同时取 `initialTurnsPage`。`permissionProfile/list` 提供项目可用档位。命名权限不能和 `sandbox` / `sandboxPolicy` 混传。见[审批](approvals-status.md)和[项目与线程](workspace-thread-status.md)。
- 读取范围：[会话恢复](../../src/features/runtime/threadHistoryClient.ts)和翻页依据 `historyMode` 选择 `itemsView`。`paginated` 用 `summary` 加可见区 `thread/items/list`，`legacy` 用 `full`。若收到旧格式摘要，再读一页完整回合。隔离验证见[对话能力](testing-release-status.md#对话能力隔离核对)。
- 历史语义：`turn/start` 返回时首轮可能尚未持久化。验证运行中历史前应等待模拟网关收到请求。此时短暂出现 `list_turns is not supported yet` 不足以判定分页能力。仅明确的未持久化或历史不可读错误允许尝试原生读取或恢复，网络错误按原路径上报。
- 实验边界：为保留 legacy 会话编辑能力，在 Rust 启动参数中开启官方 `background_paginated_rollout_migration`；参数单测、CLI 迁移和启动后台迁移均有真实隔离证据。数据格式与回退边界见 [ADR-005](../decisions/ADR-005-native-history-migration.md)。

## 升级与验证

- [升级流程](../development.md#升级内核)：`protocol:generate` 在临时目录生成类型再同步到源码。`runtime:stage` 必须核对源码实际调用、订阅和已有生成文件，通过后才替换暂存文件组。完整门禁中的[四协议探针](../../tests/scripts/probe-model-bridge.mjs)使用已暂存的内核。新增类型仍需接入和验证。
- 已知问题：`turn/settings/update` 默认受 `step_model_switching` 限制，产品不调用。`thread/settings/update` 在空闲线程可用，有对应更新通知。Core 会为栖舟主动开启的迁移实验参数发送一次开发功能提示，栖舟精确过滤该已知提示，其他 warning 仍进入诊断；AST 门禁只覆盖字面量调用，不能替代真实协议探针。无 CI 门禁。
- 产品边界：`ThreadAttachment` 是 JSON 元数据接口；栖舟仍使用隔离 CODEX_HOME 中的本地图片存储，不假定 Core 会管理图片文件回收。账户、Gateway OAuth、Connector、插件市场及实时音频不接入。
- 2026-12-28，[序列化测试](../../src/features/runtime/appServerClient.test.ts)和 `pnpm runtime:probe-upgrade` 验证清除强度后的请求与[目录默认值一致](../verification/model-routing.md#渠道和参数)。
- 2026-12-28，`pnpm test:protocol-surface` 和 `pnpm runtime:probe-protocol` 通过，已覆盖[多目录工作区](../verification/conversation.md#历史与阅读)。[协议探针](../../tests/scripts/probe-protocol-runtime.mjs)在隔离 Core 0.177.4 上验证 `remoteControl/disable` 传入 `ephemeral: true` 后仅对本进程关闭远控，回执为 `disabled`，后续本地会话、队列与分页操作成功。客户端测试覆盖重复启动去重和接口失败后维持连接。
- 验证证据：2026-12-21，`pnpm test:protocol-surface` 和原生输入序列化测试通过。插件工具往返、安装和多包引用见[原生插件验证](../verification/extensions.md#原生插件安装与按需选择)，分页、回退、分叉与冷恢复见[内核专项](testing-release-status.md#内核与系统集成)。
- 下一步：真实 WebView2 的历史编辑与大型旧库迁移验收，再单独评估运行回合模型切换。
- 相关决策：[ADR-003：Runtime 兼容更新](../decisions/ADR-003-compatible-runtime-updates.md)。
