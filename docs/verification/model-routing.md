# 模型目录、路由与参数验证

接手先看[模型配置](../status/model-config-status.md)和[协议适配表](../model-protocols.md)。[运行方法](../../tests/scripts/README.md#日常检查)区分本机模拟、Core 探针和外网上游。

## 渠道和参数

| 范围 | 验证依据 | 已验证与限制 |
| --- | --- | --- |
| 首次配置与官网 | 2026-12-26，Rust、Vitest、Chrome | 临时配置验证首次选中云驿、未使用的旧版预设仅更新一次，保留有密钥、凭据不可读、地址变更及空列表。Chrome 四尺寸双主题覆盖初次设置和模拟旧中转站，核对新增预填、官网链接、取消及模拟保存。原位 Debug 核对已有云驿的 API 地址和官网链接，取消后配置文件未变化。未在另一台电脑复现安装或读取其配置。 |
| 自动获取与取消 | 2026-12-27，[交互测试](../../src/features/models/ChannelDiscovery.test.tsx)、Rust、原位 Debug | 测试覆盖粘贴、连续输入、回车和点击去重、改址、换密钥、取消、失败重试和迟到结果。WebView2 连接回环服务，首次获取、换密钥刷新、挂起后取消各收到一次带鉴权的 `GET /v1/models`。返回重开复用目录，无匿名补查，取消后服务端收到断连，设置文件未变。 |
| 用途分类 | 2026-12-24，Rust、Vitest、离线回放 | 84 个公开样本按原始 ID 计大语言 36、图片 20、视频 19、音频 6、其他 3。合成目录覆盖混合输出、未知别名、跨页合并、能力顺序、仅非对话目录和同 ID 分类合并。大小写不同的 ID 跨类搜索后按回车不会误选。 |
| 分类与勾选 | 2026-12-26，`test:channel-layout`、原位 Debug | Chrome 四尺寸双主题检查切类、搜索批选、已选与底部按钮位置，验证单模型星标悬停、键盘聚焦和切换默认后的提示。Debug 实测两种星标提示，取消后配置未变。2026-12-24，WebView2 连接本机模拟渠道，核对计数、只读项、跨类同名与保留选择、返回复用、刷新、分行声明的对话与图片接口、专用生图禁选。取消后未保存。未验证真实账号调用权限。 |
| 目录与选路 | 2026-12-27，[选路单测](../../src/features/models/channelDraft.test.ts)、[回环测试](../../src-tauri/src/channel_probe/discovery_tests.rs) | 覆盖六家厂商的精确型号与快照、服务路径与地区、未知别名、重名与带前缀的 ID、工具项、百炼分页和原生鉴权。核对旧首选可直接编辑、改选后原协议仍能恢复、撤销改选保留原参数。手填 Gemini 型号或别名时，首尾空白、尾斜杠不改变选路和鉴权标记。改为 Chat 后保留原生鉴权标记，Go 契约测试确认 Chat 仍只用 Bearer。 |
| 获取与切站 | 2026-12-23，`test:channel-layout`、`test:studio-workspace` | Chrome 四尺寸双主题覆盖按站获取、千项搜索、批选、返回重入、手填、取消和无凭据时保留草稿。主会话与侧聊按原协议过滤，无内部编号。百炼五项样例在新对话列五项，Messages 会话列四项。 |
| 默认模型列表 | 2026-12-23，`test:channel-layout`、Windows Debug | Chrome 四尺寸双主题对比开合、千项列表翻页和偏好行数变化前后的弹窗与按钮坐标，覆盖方向键、Tab、Esc、外部点击和焦点恢复。WebView2 实测展开、收起、切换模型后，选模、取消和保存按钮位置及尺寸一致。关闭时放弃草稿，未写入真实配置。 |
| 原生推理强度 | 2026-12-28，[会话用例](../../src/features/runtime/conversationRouting.test.tsx)、[隔离探针](../../tests/scripts/probe-runtime-upgrade.mjs) | 单测覆盖同型号恢复默认、切换型号、显式关闭、计划发送、跟随主会话的侧聊与线程操作。Core 0.177.4 经回环端点分别核对 `turn/start` 和 `thread/settings/update`，从 high 重置后请求使用 `model/list` 给出的默认档。 |
| 重启前保留侧聊 | 2026-12-28，原位 Debug、[保存测试](../../src/features/models/useProviderSettingsSave.test.tsx) | Windows 实窗收起带草稿的侧聊，改回答详细程度后取消重启。设置文件未变，编辑选择和侧聊草稿保留。单测覆盖其他主会话、空白标签、无需重启、取消后重试与确认继续。未在用户数据上实际执行清空。 |
| 回答偏好与保存 | 2026-12-28，原位 Debug、Vitest、`test:composer-layout`、`test:channel-layout` | Chrome 四尺寸双主题覆盖输入框八档快调、切换前后按钮位置、点选与恢复默认、多次按键合并、拖动只在松手时提交。兼容快调另验延迟保存时 Tab 焦点、点击外部只提交一次、Esc 取消及改点其他档位。高级设置切换型号底栏位置稳定。单测覆盖读取原生元数据、首发强度、默认和关闭的区别、同值跳过、保存失败和重试。WebView2 验证滑块松手与连续点选后面板保持展开，按钮位置不变，点回输入区收起并获得输入焦点。兼容渠道重启时的面板归属用模拟会话验证。未发付费推理请求。 |
| 首选协议与旧配置 | 2026-12-27，Chrome 四尺寸双主题、原位 Debug | [浏览器场景](../../tests/scripts/check-channel-layout.mjs)核对修改、刷新和保存。Windows 客户端接入仅返回 ID 的 `gpt-6-astra` 和只标 Chat 的 `gpt-6.3-astra`，两者均首选 Responses。将后者改成 Chat，刷新保留选择。`gpt-5.3-codex` 只有固定接口。未保存真实配置或测试实站推理。 |
| 协议菜单 | 2026-12-27，Chrome、WebView2 | 四尺寸双主题验证展开、选项边界、键鼠交替、Esc 收起、回车提交及底栏位置。窄窗另验靠底展开、外部点击和保留搜索。原位 Debug 在模拟渠道展开 Gemini 并改选 Chat，刷新后保留，取消后配置未变。 |

## 协议与历史

- 2026-12-23，[协议契约](../../bridge/protocols_test.go)核对路径、鉴权和 SDK 转换。[请求测试](../../bridge/switch_test.go)检查 Chat、Messages、Gemini 的显式强度与默认参数隔离。智谱、百炼各端点按官方说明构造，Chat 的 none、max 和 Messages 的 xhigh 到达模拟上游，未对原厂计费端点验收。
- 2026-12-27，Windows、Core 0.177.4、`pnpm bridge:probe`。[原生探针](../../tests/scripts/probe-native-providers.mjs)在独立数据目录注册两站同名模型，核对并发请求的路径、原始 ID、模拟凭据、命令环境隔离和分站搜索设置。重启后核对列表、读取、拒绝错站恢复、分叉、旧 Provider 续聊和兼容端口重建。仅配置转换渠道可正常发送。停止转换进程后，直连仍完成，失败回合出现等待网络恢复时由探针主动中断。
- [客户端测试](../../src/features/runtime/threadProviders.test.ts)验证创建、恢复、分叉、插件限制、缺失组件和错误归属回执。[会话交互](../../src/features/runtime/conversationRouting.test.tsx)模拟手选型号后在 Chat 与 Responses 间双向改选，核对首发的 `thread/start` 与 `turn/start` 使用新协议、续聊锁定原协议，以及空白侧聊换站失败后保留草稿。上述探针使用模拟上游，未读写用户凭据或调用真实收费模型。
- [四协议探针](../../tests/scripts/probe-model-bridge.mjs)在同一旧路由线程按 Responses → Claude → Responses → Chat → Gemini 走五轮。覆盖别名还原、推理参数、工具结果、文件审批和冷恢复。该探针直接调用底层，客户端菜单仍按原协议筛选。
- 2026-12-22，同一兼容组件连接两个回环渠道，使用同名且含斜杠、大小写的模型。并发请求、切站后冷读与恢复、切回原站、鉴权和加密推理归属通过。Go 另验无前缀透传、跨站压缩拒绝、取消、断流、重定向、无效响应。Rust 另验纯原生直连和混合启动失败不回退。
- 2026-12-23，获授权的真实渠道使用合成 Messages 历史。带不支持的 `thinking` 返回 400，去除此字段返回 200。兼容组件处理带 `medium` 的历史后可流式复述测试词。未重发用户消息，未验证其他服务、跨站付费对话和工具返回图片后续答。

## 模型提示词

- 2026-12-26，Windows、Core 0.177.4。[目录测试](../../src-tauri/src/catalog.rs)生成混合目录，[回环探针](../../tests/scripts/probe-model-prompts.mjs)检查实际 Responses 请求。原生 GPT 基础提示与内核自带模板相同，带协议的两个别名使用相同正文。两个随包 DeepSeek 模板均无 GPT-5 身份。未识别模型使用桌面提示，工具定义与对照请求一致，保留权限信息。主会话、续聊及侧聊分叉各有一份宿主说明与自定义指令，换模可切回原生模板。
- [模型选择测试](../../src/features/models/modelDirectory.test.ts)覆盖 Claude、Gemini 从单站变为多站、首选协议变更后按原渠道恢复。目录测试还覆盖独立保存首选协议和排除未选候选项。将 Core 请求交给随包转换组件回放，确认 Claude 的 `system` 和 Gemini 的 `systemInstruction` 各包含一份桌面提示、宿主说明及用户自定义指令。核对用户消息、`exec_command` 工具定义、请求路径及流式文本和完成事件。
- [复验方法](../../tests/scripts/README.md#runtime-专项)使用临时目录和模拟上游。未衡量第三方服务计费、回答质量或过往会话中的提示词占用。

## 资源开销

2026-12-20，Windows x64、Core 0.177.4、Go 1.27.5。一次四轮本地探针握手 39 ms，结束后组件工作集约 30 MiB，空闲 4 秒采样进程 CPU 时间未增长。并非长期稳定性指标。相同 NSIS `/SOLID lzma` 参数，改前 Debug 主程序负载 10,100,121 字节，改后含主程序、组件和许可 15,764,488 字节，增量 **5.40 MiB**。同样使用 NSIS `/SOLID lzma`，v0.5.0 比 v0.4.0 整包增加 **8.24 MiB**，包含桌宠等其他变化，未单独归因给兼容组件。
