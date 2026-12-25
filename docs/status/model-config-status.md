# 模型配置状态

- 模块职责：管理渠道、模型清单、路由身份和回答参数。凭据持久化与补偿见[凭据安全](credentials-status.md)。
- 当前状态：新对话可选择当前激活渠道已添加的对话模型。主会话独立选择，[临时侧聊](side-chat-status.md)和[插件对话](../plugin-development.md#插件对话)可跟随主对话或独立选模。
- 最近变更：首次配置预填并选中云驿。渠道列表和编辑页按实际服务地址显示云驿官网链接，点击只打开系统浏览器。
- 当前接口：`ProviderChannelsPanel`、`ModelSettingsPanel`、`load_model_settings`、`save_model_settings(settings, expected, secretChange)`、`channel_secret_presence`、`test_channel_connection(baseUrl, channelId, secret)`。
- 最后更新：2026-12-25

## 目录与参数

- [目录获取](../../src-tauri/src/channel_probe.rs)只在用户点击时请求。默认向渠道根地址下的 `/models` 发送 Bearer。已识别的原生地址优先使用对应目录。标准接口不兼容时，可按顺序尝试同站 Claude 和 Gemini 目录。遇限流即停，仅本机允许 HTTP，不跟随重定向。总时限 20 秒，单次目录最多 10 页、4 MiB、1000 项。
- [解析](../../src-tauri/src/channel_probe/directory.rs)读取 `data[].id`、`models[].slug` 或 `models[].name`。百炼不限定用途，分页读取 `output.models[].model`，保留厂商字段。含 `supported_endpoint_types` 时，用无凭据请求补充同站同前缀的 `/api/pricing`，最多额外占用剩余时限中的 4 秒。按大小写敏感的 ID 合并。仅公开项保留 `publicOnly`，补充失败保留密钥目录，不做计费试探。
- [用途分类](../../src-tauri/src/channel_probe/category.rs)依次参考类型与输出模态、能力与标签、专用接口、已知型号和对话协议。声明对话能力时，单独的图片、视频或音频标签也可能描述输入。明确的媒体生成用途仍按专用模型处理。每个 ID 只计入一个类别，用途字段 `category` 只供目录展示。`toolOnly` 控制非对话项禁选，无法辨认的别名归入「其他」并保留原有选择能力。公开目录补充的规则见[协议依据](../model-protocols.md#一个模型支持多种接口时)。
- [草稿](../../src/features/models/channelDraft.ts)在添加和刷新时调用[协议选择](../../src/features/models/modelProtocols.ts)。厂商依据、目录声明、兼容地址、Gemini 路径限制和覆盖顺序见[模型协议](../model-protocols.md)。手动覆盖、历史未标来源项、缺失项及顺序保留。筛选后批量操作只作用于当前视图和搜索的交集，取消编辑不写盘。
- [渠道编辑](../../src/features/models/ProviderChannelsPanel.tsx)获取到非空目录后进入[选模页](../../src/features/models/GatewayDirectory.tsx)。两页共享并可保存同一份草稿，返回编辑保留连接、已选模型、协议和默认项。目录仅在当前草稿内复用，改地址或密钥后重新获取。刷新期间返回会忽略迟到的结果。分类计数包含保留的本地项，不随搜索变化。仅含非对话项的目录也能浏览。选择时优先精确匹配原始 ID，避免误选仅大小写不同的条目。空目录或请求失败保留当前选择和上次有效目录。见[使用说明](../user-guide.md#配置-gpt--deepseek)。
- [模型清单](../../src/features/models/modelDirectory.ts)仅列激活渠道已勾选的原始 ID。无凭据时引导管理渠道，不从备用站补齐。每批 50 项，首批之外的当前项也可见。旧单站原生预设只列已保存的默认模型，历史仍能恢复。添加第二站时保留默认和当前原生选择。
- 仅高级设置选到 Responses 时，通过 `modelProvider/list` 定位默认 Provider 并分页读取 `model/list`，失败不影响本机清单。其他协议按[已核对的接口能力](../model-protocols.md#高级设置与请求字段)提供推理档位，选择保存在对应路由，切回默认即移除。

## 保存与切换

- 仅在[配置文件](../../src-tauri/src/config/mod.rs)不存在时创建云驿渠道，预填 `https://gateway.doublell.online/v1`，不预设密钥或模型。已有配置和主动清空的列表保持原样。只剩无密钥的初始云驿或旧版 OpenAI 预设时，首次保存其他带密钥的渠道会自动选中该渠道。
- 配置维持版本 2，保存原始模型 ID。`activeChannelId` 指定模型菜单来源和新对话默认渠道。切换时清除空白主对话暂选，保留文字及已发送会话的路由。[高级设置](../../src/features/models/ModelSettingsPanel.tsx)用浮层选择新对话默认模型，Esc 先收起列表并保留草稿。默认不可用时提示重选。
- [模型目录](../../src/features/models/modelDirectory.ts)对所有已配置渠道保留历史解析。以内核权威设置为先，缺失时读取线程模型。新多接口路由将协议写进 Core 模型标识，详见[协议与历史](../model-protocols.md#一个模型支持多种接口时)。原路由失效时不自动改投同名模型。旧的无渠道 ID 只有在所有匹配项协议一致时才能确认协议，仍需手动选择目的地。
- 主会话首轮发送前可跨协议选择，发送后按协议过滤。键盘操作和暂存校验使用同一限制。侧聊按[历史来源](side-chat-status.md)判断。高级设置仅编辑当前激活渠道，从其他渠道或兼容接口进入时显示该渠道默认模型，保存时指定新对话默认，独立插件请求可以跨协议选模。
- [会话选择](../../src/features/runtime/useConversationModel.ts)在提交前暂存，最多 64 份，超限移除最早的未提交选择。下次手动发送携带新选择。已提交的模型由 Core 保存，重开以会话记录恢复。跨渠道时提示历史将发给新渠道，可撤销，原来源不明或失效时不能按同名模型回退。
- 多渠道、移除渠道或替换地址后，`routed` 保持开启。旧单站 ID 在多站目录中可确定协议时需重选渠道，无法确定时须恢复原模型或新建。修改地址清空目录和密钥草稿，保留原地址时可更换密钥。修改连接或退出编辑会作废在途目录请求。
- [保存](../../src/features/models/useProviderSettingsSave.ts)拒绝并发写入，后端检查预期快照。持久化失败保留草稿，已保存但重启失败时用已落盘的配置重试同步。无可用密钥时停止内核。
- [重启判断](../../src/features/models/gatewayModels.ts)取决于渠道增删、身份、厂商、地址、密钥、目录种类、回答详细程度和兼容组件路由。涉及这些变化时，等任务结束再保存。只切换激活渠道、重命名渠道或在已有网关清单中改默认项时，无需重启。
- 增删模型 ID 只有在单渠道、`routed` 未开启且改动前后所有模型都只走 Responses 时才免重启。启用渠道标识后，厂商默认目录（`vendorDefault`）的默认模型 ID 也参与路由，改动需重启。
- [智能命名](../../src-tauri/src/app_server/thread_title.rs)沿用首轮路由，独立发送短指令和首条消息最多 160 个字符，无工具、无历史，输出上限 96 token，15 秒超时。失败不重试、不切站。

## 风险与验证

- 已知问题：目录可读不保证推理和工具权限。跨站时无法移交的压缩数据会阻止发送，可切回原渠道或新建对话。外部修改配置产生冲突时须重启读取。
- 下一步：经用户授权后，用真实服务验证图片、连续工具调用和长上下文切换。
- 验证证据：[目录、筛选、保存和模型参数](../verification/model-routing.md#渠道和参数)与[协议切换、并发及恢复](../verification/model-routing.md#协议与历史)分别列出模拟和实站覆盖范围。
- 相关决策：[ADR-009](../decisions/ADR-009-conversation-model-routing.md) · [ADR-010](../decisions/ADR-010-multi-protocol-models.md) · [架构图](../diagrams/model-routing.svg)。
