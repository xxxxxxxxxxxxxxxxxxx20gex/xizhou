# 模型配置状态

- 模块职责：管理渠道、模型清单、路由身份和回答参数。凭据持久化与补偿见[凭据安全](credentials-status.md)。
- 当前状态：工作台统一列出各渠道已添加的对话模型。主会话独立选择，[临时侧聊](workspace-thread-status.md#排队引导与临时侧聊)和[插件对话](../plugin-development.md#插件对话)可跟随主对话或独立选模。
- 最近变更：获取目录只更新候选，勾选后才加入。选模型即选目的地，移除全局激活操作和运行中回合的设置写入。使用方法见[配置说明](../../README.md#配置-gpt--deepseek)。
- 当前接口：`ProviderChannelsPanel`、`ModelSettingsPanel`、`load_model_settings`、`save_model_settings(settings, expected, secretChange)`、`channel_secret_presence`、`test_channel_connection(baseUrl, channelId, secret, protocol)`。
- 最后更新：2026-12-22

## 目录与参数

- [目录获取](../../src-tauri/src/channel_probe.rs)只在用户点击时请求。Responses、Chat 使用根地址下的 `/models` 与 Bearer。Claude 对没有路径的地址补 `/v1`，使用 `x-api-key`。Gemini 使用 `/v1beta/models` 与 `x-goog-api-key`。仅本机允许 HTTP，不跟随重定向，整次请求限 20 秒、10 页、4 MiB、1000 项。
- [解析](../../src-tauri/src/channel_probe/directory.rs)支持 `data[].id`、`models[].slug`、`models[].name`，只采纳标识及接口提示。工具专用模型不进入对话列表。首次获取、刷新或失败均保留已添加项、顺序和默认值。[草稿](../../src/features/models/channelDraft.ts)支持直接添加并保存、手填完整 ID、逐项改协议。目录支持所选协议时沿用该协议，明确不支持时采用声明中的可用协议，未声明时使用所选接入方式。Gemini 要求单段名称或 `models/名称`。
- [模型清单](../../src/features/models/modelDirectory.ts)按渠道 ID 和精确模型 ID 绑定。同名渠道附短 ID，缺密钥的显式选项禁用。多渠道或超过 6 项时可搜索全表，首批最多 50 项。单站原生预设保留 Core 目录和 [OpenAI 快捷项](../../src/features/models/channels.ts)。新增第二个渠道时保留当前原生选择和已存默认，旧多站预设只知道曾保存的默认项，其他候选需手动添加。
- `modelProvider/list` 定位默认 Provider，固定 ID 分页读取 `model/list`。仅精确匹配的 Responses 模型采用 Core 元数据，其他协议不推断推理强度、图片和服务层级。仅有转换协议时跳过元数据读取。网关元数据不可用时仍可使用显式清单。选模和调整推理强度不会反复加载已打开的菜单。

## 保存与切换

- 配置维持版本 2，保存原始模型 ID。`activeChannelId` 只标记新对话的默认渠道。高级设置管理新对话默认与回答参数，默认不可用时提示重选。首次配置可用渠道时可替代无密钥的 OpenAI 初始占位。
- [会话选择](../../src/features/runtime/useConversationModel.ts)在提交前暂存，最多 64 份，超限移除最早的未提交选择。下次手动发送携带新选择。已提交的模型由 Core 保存，重开以会话记录恢复。跨渠道提醒可撤销，原来源不明或失效时不能按同名模型回退。
- 多渠道、移除渠道或替换地址后，`routed` 保持开启。旧单站原生 ID 进入多站环境后需明确重选。修改地址清空目录和密钥草稿，保留原地址时可更换密钥。修改连接或退出编辑会作废在途目录请求。
- [保存](../../src/features/models/useProviderSettingsSave.ts)拒绝并发写入并在后端检查预期快照。渠道、密钥、目录种类、兼容组件路由表或回答详细程度变化时需在任务结束后重启。重命名、修改新对话默认和直连清单增删同协议 ID 不要求重启。持久化失败保留草稿，已保存但重启失败时用已落盘的配置重试同步。无可用密钥时停止内核。
- [智能命名](../../src-tauri/src/app_server/thread_title.rs)沿用首轮路由，独立发送短指令和首条消息最多 160 个字符，无工具、无历史，输出上限 96 token，15 秒超时。失败不重试、不切站。

## 风险与验证

- 已知问题：目录可读不保证推理和工具权限。跨站时无法移交的压缩数据会阻止发送，可切回原渠道或新建对话。外部修改配置产生冲突时须重启读取。
- 下一步：经用户授权后，用真实服务验证图片、连续工具调用和长上下文切换。
- 验证证据：2026-12-22，Vitest 覆盖目录刷新、按协议添加、同名渠道、默认失效、跨站撤销、暂存上限、侧聊独立选模和保存失败恢复。Chrome 渠道专项通过四尺寸、双主题及 1000 项搜索。原版 Core 与本地模拟上游的范围见[多协议验证](testing-release-status.md#多协议验证)。
- 相关决策：[ADR-009](../decisions/ADR-009-conversation-model-routing.md) · [架构图](../diagrams/model-routing.svg)。
