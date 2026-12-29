# 模型配置状态

- 模块职责：管理渠道、模型清单、路由身份和回答参数。凭据持久化与补偿见[凭据安全](credentials-status.md)。
- 当前状态：新对话可选择当前激活渠道已添加的对话模型。主会话独立选择，[临时侧聊](side-chat-status.md)和[插件对话](../plugin-development.md#插件对话)可跟随主对话或独立选模。
- 最近变更：推理强度快调选档后保持展开，兼容渠道重启期间保留原会话的快调面板。
- 当前接口：`ProviderChannelsPanel`、`ModelSettingsPanel`、`load_model_settings`、`save_model_settings(settings, expected, secretChange)`、`channel_secret_presence`、`test_channel_connection(baseUrl, channelId, secret, requestId)` 和 `cancel_channel_probe(id)`。
- 最后更新：2026-12-28

## 目录与参数

- [渠道编辑](../../src/features/models/ProviderChannelsPanel.tsx)粘贴密钥后等 120 毫秒，键入停顿 700 毫秒后获取。回车或点击「获取模型」立即执行并取消排队的请求。打开已有渠道不自动请求。窗口隐藏时取消排队的自动获取，恢复后不补发。
- 主窗口只有一个渠道编辑器。更换密钥或地址、返回、保存和退出编辑都会用 `requestId` [取消在途请求](../../src-tauri/src/channel_probe/cancellation.rs)。新请求替换旧请求，迟到的取消和结果不会影响新请求。
- [目录获取](../../src-tauri/src/channel_probe.rs)复用 HTTP 连接池，鉴权仅随当前请求发送。默认向渠道根地址下的 `/models` 发送 Bearer。已识别的原生地址优先使用对应目录。标准接口不兼容时，可按顺序尝试同站 Claude 和 Gemini 目录。遇限流即停，仅本机允许 HTTP，不跟随重定向。总时限 20 秒，单次目录最多 10 页、4 MiB、1000 项。
- [解析](../../src-tauri/src/channel_probe/directory.rs)读取 `data[].id`、`models[].slug` 或 `models[].name`。百炼不限定用途，分页读取 `output.models[].model`。保留可用的厂商和分类信息，按区分大小写的原始 ID 合并。不请求匿名目录或推理接口。
- [用途分类](../../src-tauri/src/channel_probe/category.rs)依次参考类型与输出模态、能力与标签、专用接口、已知型号和对话协议。声明对话能力时，单独的图片、视频或音频标签也可能描述输入。明确的媒体生成用途仍按专用模型处理。每个 ID 只计入一个类别，用途字段 `category` 只供目录展示。`toolOnly` 控制非对话项禁选，无法辨认的别名归入「其他」并保留原有选择能力。
- [渠道草稿](../../src/features/models/channelDraft.ts)刷新时仅更新目录。新增、手动添加与改选使用同一套[本地协议规则](../model-protocols.md#一个模型支持多种接口时)。保留旧勾选、首选和顺序，批量操作限当前视图和搜索的交集。取消编辑不写盘。
- 获取到非空目录后进入[选模页](../../src/features/models/GatewayDirectory.tsx)。自动获取时若焦点已移到其他控件，留在编辑页，通过「选择模型」打开目录。返回编辑保留同一份草稿和已获取的目录，忽略迟到结果。协议菜单展开时，Esc 只收起菜单，保留当前筛选和草稿。
- 分类计数包含保留的本地项，不随搜索变化。星标用于指定本渠道的默认模型，悬停或聚焦时提示当前状态或可执行的操作。仅含非对话项的目录也能浏览。选择时优先精确匹配原始 ID，避免误选仅大小写不同的条目。空目录或请求失败保留当前选择和上次有效目录。见[使用说明](../user-guide.md#配置-gpt--deepseek)。
- [模型清单](../../src/features/models/modelDirectory.ts)在新对话列激活渠道的勾选项。已发送的原生会话只列原渠道支持 Responses 的模型。缺少凭据不从别站补齐。每批 50 项，首批之外的当前项也可见。旧单站原生预设只列已保存的默认模型，添加第二站时保留默认和当前原生选择。
- [推理强度快调](../../src/features/models/EffortPicker.tsx)支持连续点选、拖动和方向键调整，点击外部、再次点击入口或按 Esc 收起。[提交与取消](../model-protocols.md#高级设置与请求字段)按协议处理。
- 打开原生快调或在高级设置选到 Responses 时，通过 `modelProvider/list` 确认所选渠道的 Provider 并按该身份分页读取 `model/list`，失败不影响本机清单。其他协议按[已核对的接口能力](../model-protocols.md#高级设置与请求字段)提供推理档位，选择保存在对应路由，切回默认即移除。

## 保存与切换

- [初始渠道](../../src-tauri/src/config/presets.rs)预填云驿，使用新 ID，模型和密钥留空。缺少配置文件时创建。启动时仅将旧版单个 OpenAI 原始预设在确认无密钥且从未启用多站路由时换为云驿。地址、名称、模型或参数已改动、已有密钥、凭据状态未知及主动清空的列表都保留。
- 列表中没有云驿地址时，「新增渠道」预选云驿。已有同源渠道时预选自定义网关。旧版「OpenAI 官方」名与实际站点不符时显示云驿或实际主机名，不替换原地址和密钥。只剩无密钥的初始云驿或旧版 OpenAI 预设时，首次保存其他带密钥的渠道会自动选中该渠道。
- 配置维持版本 2，保存原始模型 ID。`activeChannelId` 指定新对话的候选清单和默认渠道，原生历史会话按已绑定的 Provider 选模。切换时清除空白主对话暂选，保留文字及已发送会话的路由。[高级设置](../../src/features/models/ModelSettingsPanel.tsx)用浮层选择新对话默认模型，Esc 先收起列表并保留草稿。默认不可用时提示重选。
- 恢复时取内核权威模型，缺失时读取线程模型。结合 `thread.modelProvider` 确认原站和协议。原生绑定的渠道不可用时需恢复原渠道或新建。旧版无渠道标识的历史仅在所有匹配项协议一致时允许手动选择目的地。
- 主会话首发前按渠道和原始 ID 取最新协议与参数。同型号仍走 Responses 时保留本次明确选择的强度。移除手选型号后需重新选择。首发后按原协议过滤候选，键盘操作和暂存校验使用同一限制。侧聊按[历史来源](side-chat-status.md)判断。高级设置仅编辑当前激活渠道，从其他渠道或兼容接口进入时显示该渠道默认模型，保存时指定新对话默认，独立插件请求可以跨协议选模。
- [会话选择](../../src/features/runtime/useConversationModel.ts)在提交前暂存，最多 64 份，超限移除最早的未提交选择。下次手动发送生效。仅当兼容或旧路由会话可显式换站时，提示历史将发给新渠道。切换激活渠道不会移动已有会话。
- 多渠道、移除渠道或替换地址后，`routed` 保持开启。旧单站 ID 在多站目录中可确定协议时需重选渠道，无法确定时须恢复原模型或新建。修改地址清空目录和密钥草稿，保留原地址时可更换密钥。
- [保存](../../src/features/models/useProviderSettingsSave.ts)拒绝并发写入，后端检查预期快照。需要重启且任一主会话的临时侧聊有消息或非空草稿时，先在主窗口确认。取消返回 `false`，保留编辑内容和原配置。持久化失败保留草稿，已保存但重启失败时用已落盘的配置重试同步。无可用密钥时停止内核。
- [重启判断](../../src/features/models/gatewayModels.ts)取决于渠道增删、身份、厂商、地址、密钥、目录种类、回答详细程度和兼容组件路由。涉及这些变化时，等任务结束再保存。只切换激活渠道、重命名渠道或在已有网关清单中改默认项时，无需重启。
- 增删模型 ID 只有在单渠道、`routed` 未开启且改动前后所有模型都只走 Responses 时才免重启。启用渠道标识后，厂商默认目录（`vendorDefault`）的默认模型 ID 也参与路由，改动需重启。
- [智能命名](../../src-tauri/src/app_server/thread_title.rs)沿用首轮路由，独立发送短指令和首条消息最多 160 个字符，无工具、无历史，输出上限 96 token，15 秒超时。失败不重试、不切站。

## 风险与验证

- 已知问题：目录可读不保证推理和工具权限。跨站时无法移交的压缩数据会阻止发送，可切回原渠道或新建对话。外部修改配置产生冲突时须重启读取。
- 下一步：经用户授权后，用真实服务验证图片、连续工具调用和长上下文切换。
- 验证证据：[目录、筛选、保存和模型参数](../verification/model-routing.md#渠道和参数)与[协议切换、并发及恢复](../verification/model-routing.md#协议与历史)分别列出模拟和实站覆盖范围。
- 相关决策：[会话路由](../decisions/ADR-011-native-providers.md) · [协议来源](../decisions/ADR-012-model-protocol-rules.md) · [架构图](../diagrams/model-routing.svg)。
