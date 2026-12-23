# 模型协议与兼容组件

适用范围为模型推理。工作台始终通过原版 Codex app-server 执行任务。[会话路由图](diagrams/model-routing.svg)说明哪些请求直连，哪些进入本机兼容组件。配置和恢复方式见[模型配置](status/model-config-status.md)。

## 一个模型支持多种接口时

[目录解析](../src-tauri/src/channel_probe/directory.rs)按原始 ID 合并协议声明。[选路策略](../src/features/models/modelProtocols.ts)只在添加模型和刷新目录时执行。发送时使用已保存的唯一协议，不探测收费接口，不因失败换协议或换站。

1. 已手动指定的协议始终保留。未标来源的旧配置与目录丢失的条目原样保留。上一次有声明、本次没声明时沿用原选择。
2. 自动选择先限定到渠道声明的协议和可用路径。厂商支持某个接口，不能证明中转站也开放了它。密钥目录已声明对话协议时，公开目录既不能扩大候选范围，也不能把该项改成非对话模型。
3. 在候选中按下表选取。明确的官方兼容地址优先于模型名。其他渠道先看模型族，再用厂商标签和渠道预设补充判断。相同声明换序不会改变结果。
4. 选择结果只在保存后生效。既有会话按当前路由对应的协议筛选，鼠标、键盘选择和发送前校验使用同一限制。改变已保存的路由协议会影响原会话。要保留旧路径，可另建渠道并新建对话。

| 使用场景 | 已声明多种协议时优先次序 | 无声明时 |
| --- | --- | --- |
| GPT、OpenAI | Responses → Chat → Messages → Gemini | Responses |
| DeepSeek | Responses → Chat → Messages → Gemini | 官方根地址或 DeepSeek 预设用 Responses，普通中转站用 Chat |
| Claude | Messages → Chat → Responses → Gemini | Messages |
| Gemini | Gemini → Chat → Responses → Messages | Gemini |
| 未识别的中转别名 | Chat → Responses → Messages → Gemini | Chat |

表中的次序是栖舟在渠道允许范围内的选择策略。无声明时只能推断，用户可在「只看已选」中修改。Gemini 原生路径只接收单段 ID 或 `models/名称`。例如 `org/gemini-pro` 声明了 Gemini 和 Chat 时选 Chat，只有 Gemini 时禁选，不能截掉 `org/` 改写成另一个模型。

## 原厂接口依据

2026-12-23 核对下列官方资料。接口支持取决于具体模型和服务地址，文档核对与实际渠道验收分开记录。

| 厂商 | 已核实的接口和限制 |
| --- | --- |
| OpenAI | [官方迁移指南](https://developers.openai.com/api/docs/guides/migrate-to-responses/)推荐 Responses。[GPT-5.2](https://developers.openai.com/api/docs/models/gpt-5.2) 同时支持 Chat 和 Responses，[GPT-5-Codex](https://developers.openai.com/api/docs/models/gpt-5-codex) 只支持后者。标准根地址包含 `/v1`。 |
| DeepSeek | [Responses](https://api-docs.deepseek.com/guides/responses_api/) 无状态，每轮需带历史。另有 [Chat](https://api-docs.deepseek.com/api/create-chat-completion/) 和 [Messages](https://api-docs.deepseek.com/guides/anthropic_api/)。官方 `/anthropic` 入口用 `/anthropic/v1/messages`，查询仍用同站 [GET /models](https://api-docs.deepseek.com/api/list-models/)。其中 `api_capabilities.anthropic_messages` 描述行为差异，不能当成完整协议列表。 |
| Anthropic | 首选 [Messages](https://platform.claude.com/docs/en/api/messages/create)。[OpenAI 兼容层](https://platform.claude.com/docs/en/api/openai-sdk.md)用于测试和比较，支持 Chat，不支持 Responses。只有中转站明确提供 Responses 时才可能走该兼容路径。 |
| Google | [原生 GenerateContent](https://ai.google.dev/api/generate-content) 支持流式与非流式。[OpenAI 兼容入口](https://ai.google.dev/gemini-api/docs/openai) 的根地址为 `/v1beta/openai`，目录和 Chat 均用 Bearer。Google 推荐新应用采用 [Interactions](https://aistudio.google.com/docs/interactions-overview)，仍支持 GenerateContent。Interactions 默认在服务端存储会话，未在栖舟启用。 |

## 高级设置与请求字段

2026-12-23 核对。会话候选只读已保存且有密钥的渠道模型。高级设置按[协议与上游原始 ID](../src/features/models/modelPreferences.ts)决定控件。Core 的模型目录只提供参数元数据，不扩充候选。中转站自定义别名缺少能力依据时仍可正常选用，保持上游默认。

| 接口 | 官方契约 | 栖舟如何发送 |
| --- | --- | --- |
| [OpenAI Responses](https://developers.openai.com/api/reference/resources/responses/methods/create/) | `reasoning.effort` 档位因模型而异，`reasoning.summary` 可选 auto、concise、detailed，`text.verbosity` 可选 low、medium、high。服务层级另受账号限制。 | 优先采用 Core 精确匹配的强度和服务层级。摘要的「关闭」交给 Core 处理。回答详细程度沿用渠道设置。仅模型目录声明时显示 priority 或 flex。 |
| [Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create/) | `reasoning_effort` 与 `verbosity` 都在顶层。根据[推理指南](https://developers.openai.com/api/docs/guides/reasoning/)，GPT-6.3 Astra 在 Chat 支持 low、medium、high、xhigh，Responses 还支持 max。 | 只对已核对的型号提供强度。SDK 把显式选择映射为 `reasoning_effort`。不透传 Responses 摘要、详细程度或服务层级。 |
| [Anthropic Messages](https://platform.claude.com/docs/en/build-with-claude/effort) | `output_config.effort` 控制生成投入。Sonnet 5.6 和 Opus 5.6 支持 low、medium、high、xhigh、max。Opus 和 Sonnet 4.6 不支持 xhigh。 | 在转换后写入该字段并保留输出格式。让模型处理[自适应思考](https://platform.claude.com/docs/en/build-with-claude/thinking/adaptive)，不代填 `thinking.budget_tokens`。 |
| [Gemini GenerateContent](https://ai.google.dev/api/generate-content) | [思考等级表](https://ai.google.dev/gemini-api/docs/thinking)按型号区分。3 Pro Preview 仅 low、high，3 Flash Preview 还支持 minimal、medium。 | 通过 SDK 映射到 `generationConfig.thinkingConfig.thinkingLevel`。不将等级换算为 2.5 系列的 `thinkingBudget`，不启用 Interactions。 |
| DeepSeek Flash、V4 Pro | [Responses 说明](https://api-docs.deepseek.com/guides/responses_api/)中摘要与详细程度不生效，服务层级不支持。[思考模式](https://api-docs.deepseek.com/guides/thinking_mode/)说明 Chat 和 Messages 的不同字段。 | 只显示强度。Chat 和 Messages 取 low、high、max。Responses 优先取 Core，缺元数据时提供 none、low、high、max。 |

非 Responses 的强度以可选 `catalog.models[].effort` 保存在对应渠道的单条路由。选「默认」移除此覆盖。同协议刷新保留，改协议后清除。旧配置未声明时不新增请求参数。切换会话不会把 Core 上一轮的强度当作该路由的显式配置。更改路由参数需重启兼容组件，普通选模不重启。见[请求回归](../bridge/switch_test.go)与[验证边界](status/testing-release-status.md#多协议验证)。

## 转换与传输

[协议表](../bridge/protocols.go)集中定义 HTTP 契约。未启用渠道标识的单站纯 Responses 由 Core 直连。保留渠道标识或存在转换模型时，统一使用本机组件。

手动换协议时，栖舟只对已知官方入口调整请求路径，保存的地址和凭据归属不变。自定义中转站保留原前缀和原始 ID。

- [目录与 OpenAI 格式请求](../src-tauri/src/config/gateway.rs)在 DeepSeek 官方 `/anthropic` 或 `/anthropic/v1` 下使用同站根地址，Messages 仍走 `/anthropic/v1/messages`。OpenAI 官方空路径补 `/v1`。
- Google 官方 Chat 走 `/v1beta/openai/chat/completions`，请求体模型 ID 去掉 `models/`。切回原生时使用 `/v1beta/models/` 和 Google 鉴权。Anthropic 官方空路径切到 Chat 时使用 `/v1/chat/completions`。

| 保存值 | 请求与鉴权 | 非流式结果 | 结束依据 |
| --- | --- | --- | --- |
| `responses` | `/responses` · Bearer | 原生结果 | 原生事件透传 |
| `chat` | `/chat/completions` · Bearer | `choices` | `finish_reason` |
| `claude` | `/messages` · x-api-key、anthropic-version，空根路径补 `/v1` | `content` | `message_stop` |
| `gemini` | `/v1beta/models/{id}:generateContent`，流式用 `:streamGenerateContent?alt=sse` · 原生 x-goog-api-key，中转按路由使用 Bearer 或 Google 鉴权 | `candidates` | `finishReason` |

- [路由](../bridge/routing.go)隔离来源及上游状态，移除转换请求继承的顶层推理设置。原生 Responses 保持参数和压缩能力。
- [转发](../bridge/forward.go)调用 CLIProxyAPI 的 `TranslateRequestEnvelope`、`TranslateNonStream`。[事件处理](../bridge/stream.go)按完整 SSE 事件调用 `TranslateStream`，状态随请求释放。结束依据缺失时不能仅凭连接关闭或 `[DONE]` 宣告成功。
- 栖舟只引入 [SDK 转换器](https://github.com/router-for-me/CLIProxyAPI/tree/v8.1.31/sdk/translator)和内置注册。启动时检查配置用到的请求、流式回复与非流式回复转换器。原生 Responses 无需转换。智能体、审批、工具执行和历史仍归 Codex。

## 更新和扩展

1. [go.mod](../bridge/go.mod) 和 go.sum 锁定 SDK。升级前比较目标标签的 `sdk/translator` 和对应的 `internal/translator`，检查请求封装、工具增量、终止事件和新增的存储默认值。仅使用 SDK 的公开入口。
2. 新增同协议厂商时先改目录识别与偏好测试。新增推理协议时同步 [Rust 枚举](../src-tauri/src/config/gateway.rs)、[前端类型](../src/features/models/types.ts)、目录识别、偏好和 Go 协议表。核对旧客户端读取新配置的行为，避免靠改名复用旧协议 ID。
3. 跑 `pnpm test:quality`，其中 [Go 契约](../bridge/protocols_test.go)查路径、鉴权和 SDK 注册，[真实 Core 探针](../tests/scripts/probe-model-bridge.mjs)使用本地模拟上游。验证同名模型、并发、流中断、工具结果及冷恢复。实站计费测试另行授权。对照[验收边界](status/testing-release-status.md#多协议验证)后再决定升级。失败时回退依赖和同批适配改动并重新构建。
