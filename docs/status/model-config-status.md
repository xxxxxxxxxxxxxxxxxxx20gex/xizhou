# 模型配置状态

- 模块职责：管理渠道、模型清单、路由身份和回答参数。凭据持久化与补偿见[凭据安全](credentials-status.md)。
- 当前状态：新对话可选择各渠道已添加的对话模型。主会话独立选择，[临时侧聊](workspace-thread-status.md#排队引导与临时侧聊)和[插件对话](../plugin-development.md#插件对话)可跟随主对话或独立选模。
- 最近变更：密钥目录明确支持的对话模型不再被公开目录的媒体标签禁选。使用方法见[配置说明](../../README.md#配置-gpt--deepseek)。
- 当前接口：`ProviderChannelsPanel`、`ModelSettingsPanel`、`load_model_settings`、`save_model_settings(settings, expected, secretChange)`、`channel_secret_presence`、`test_channel_connection(baseUrl, channelId, secret)`。
- 最后更新：2026-12-23

## 目录与参数

- [目录获取](../../src-tauri/src/channel_probe.rs)只在用户点击时请求。默认向渠道根地址下的 `/models` 发送 Bearer。已识别的原生地址优先使用对应目录。标准接口不兼容时，可按顺序尝试同站 Claude 和 Gemini 目录。遇限流即停，仅本机允许 HTTP，不跟随重定向。总时限 20 秒，单次目录最多 10 页、4 MiB、1000 项。
- [解析](../../src-tauri/src/channel_probe/directory.rs)读取 `data[].id`、`models[].slug` 或 `models[].name`。含 `supported_endpoint_types` 时，用无凭据请求补充同站同前缀的 `/api/pricing`，最多额外占用剩余时限中的 4 秒。按大小写敏感的 ID 合并，密钥目录的协议优先，只有缺少协议时才补充公开项的协议和非对话分类。补充失败保留密钥目录。仅公开项在后台保留 `publicOnly`，可直接勾选，不做计费试探。非对话项排在后面，禁选。
- [草稿](../../src/features/models/channelDraft.ts)在添加和刷新时调用[协议选择](../../src/features/models/modelProtocols.ts)。厂商依据、目录声明、兼容地址、Gemini 路径限制和覆盖顺序见[模型协议](../model-protocols.md)。手动覆盖、历史未标来源项、缺失项及顺序保留。筛选后的批量操作仅作用于匹配项，取消编辑不写盘。
- [模型清单](../../src/features/models/modelDirectory.ts)按渠道 ID 和精确模型 ID 绑定。同名渠道附短 ID，缺密钥的显式选项禁用。多渠道时可按站筛选或搜索全部渠道，多渠道或超过 6 项时显示搜索框，首批最多 50 项。单站原生预设保留 Core 目录和 [OpenAI 快捷项](../../src/features/models/channels.ts)。新增第二个渠道时保留当前原生选择和已存默认，旧多站预设只知道曾保存的默认项，其他候选需手动添加。
- `modelProvider/list` 定位默认 Provider，固定 ID 分页读取 `model/list`。仅精确匹配的 Responses 模型采用 Core 元数据，其他协议不推断推理强度、图片和服务层级。仅有转换协议时跳过元数据读取。网关元数据不可用时仍可使用显式清单。选模和调整推理强度不会反复加载已打开的菜单。

## 保存与切换

- 配置维持版本 2，保存原始模型 ID。`activeChannelId` 只标记新对话的默认渠道。高级设置管理新对话默认与回答参数，默认不可用时提示重选。首次配置可用渠道时可替代无密钥的 OpenAI 初始占位。
- [模型目录](../../src/features/models/modelDirectory.ts)按会话最近记录的渠道和原始 ID 查当前配置中的协议。使用内核权威设置，缺失时读取线程模型。旧的无渠道 ID 只有在所有匹配项协议一致时才能确认协议，仍需手动选择目的地。原路由已删除或无法判定协议时，提示恢复原模型或新建对话。协议未单独写入历史，手动修改同一路由的协议会改变旧会话的判定。
- 快选先按协议过滤，再筛选渠道、搜索和处理键盘选择。校验已暂存选择时同样核对协议。新对话、全局默认设置和独立插件请求不受当前会话限制。侧聊按[历史来源](workspace-thread-status.md#排队引导与临时侧聊)判断。转换协议的模型不显示旧回合继承的推理强度。
- [会话选择](../../src/features/runtime/useConversationModel.ts)在提交前暂存，最多 64 份，超限移除最早的未提交选择。下次手动发送携带新选择。已提交的模型由 Core 保存，重开以会话记录恢复。跨渠道提醒可撤销，原来源不明或失效时不能按同名模型回退。
- 多渠道、移除渠道或替换地址后，`routed` 保持开启。旧单站 ID 在多站目录中可确定协议时需重选渠道，无法确定时须恢复原模型或新建。修改地址清空目录和密钥草稿，保留原地址时可更换密钥。修改连接或退出编辑会作废在途目录请求。
- [保存](../../src/features/models/useProviderSettingsSave.ts)拒绝并发写入并在后端检查预期快照。渠道、密钥、目录种类、兼容组件路由表或回答详细程度变化时需在任务结束后重启。重命名、修改新对话默认和直连清单增删同协议 ID 不要求重启。持久化失败保留草稿，已保存但重启失败时用已落盘的配置重试同步。无可用密钥时停止内核。
- [智能命名](../../src-tauri/src/app_server/thread_title.rs)沿用首轮路由，独立发送短指令和首条消息最多 160 个字符，无工具、无历史，输出上限 96 token，15 秒超时。失败不重试、不切站。

## 风险与验证

- 已知问题：目录可读不保证推理和工具权限。跨站时无法移交的压缩数据会阻止发送，可切回原渠道或新建对话。外部修改配置产生冲突时须重启读取。
- 下一步：经用户授权后，用真实服务验证图片、连续工具调用和长上下文切换。
- 验证证据：2026-12-23，Vitest 覆盖同协议筛选、手动新建、历史恢复、分叉与独立侧聊、目录刷新、自动选协议、公开项与搜索批选、同名渠道、默认失效、跨站撤销、暂存上限、侧聊独立选模和保存失败恢复。Chrome 渠道专项通过四尺寸、双主题及 1000 项搜索。原版 Core 与本地模拟上游的范围见[多协议验证](testing-release-status.md#多协议验证)。
- 相关决策：[ADR-009](../decisions/ADR-009-conversation-model-routing.md) · [架构图](../diagrams/model-routing.svg)。
