# 模型协议与兼容组件

适用范围为模型推理。工作台始终通过原版 Codex app-server 执行任务。[会话路由图](diagrams/model-routing.svg)说明哪些请求直连，哪些进入本机兼容组件。配置和恢复方式见[模型配置](status/model-config-status.md)。

## 一个模型支持多种接口时

[目录解析](../src-tauri/src/channel_probe/directory.rs)按原始 ID 合并协议声明。[选路策略](../src/features/models/modelProtocols.ts)只在编辑渠道时执行。每个模型在菜单里只显示一次，发送时只走一个接口。失败不换站、不换协议，不探测计费接口。

1. `supported_endpoint_types` 是模型的显式声明。`catalogProtocol` 只是目录格式提示。密钥目录已声明推理协议时，同站公开目录不能扩大候选范围或改变对话资格。公开元数据可补充缺失或仅靠名称、协议推断的[展示分类](status/model-config-status.md#目录与参数)。
2. 仅精确匹配原厂地址时采用下文的官方接口范围，并与显式声明取交集。GPT-5-Codex 固定 Responses。自定义站点可以提供原厂未提供的兼容接口，未声明时仅推断一个首选，不凭名字开通其他接口。
3. 渠道保存原始 ID、首选 `protocol` 和可选的 `protocols`。兼容范围包含首选，顺序由栖舟固定。刷新保留缺失的条目，协议字段缺省时沿用上次明确的声明。上游撤回手动首选时，保留原值并清除旧兼容范围。可改选的协议单独存入 `replacementProtocols`，空数组表示没有兼容选项。只有用户改选并保存后，新协议才参与路由。未声明过协议的中转模型仍可手动指定接口。
4. 新对话使用当前激活渠道的首选接口。恢复按 Core 记录的 Provider 和模型判断。原生线程只列原渠道的 Responses 模型。其他线程沿用原协议，协议不明时恢复原配置或新建对话。

| 使用场景 | 已声明多种协议时优先次序 | 无声明时 |
| --- | --- | --- |
| GPT、OpenAI | Responses → Chat → Messages → Gemini | Responses |
| DeepSeek | Responses → Chat → Messages → Gemini | 官方根地址或 DeepSeek 预设用 Responses，普通中转站用 Chat |
| GLM、千问 | Responses → Chat → Messages → Gemini | 中转站用 Chat，官方入口按下表选择 |
| Claude | Messages → Chat → Responses → Gemini | Messages |
| Gemini | Gemini → Chat → Responses → Messages | Gemini |
| 未识别的中转别名 | Chat → Responses → Messages → Gemini | Chat |

表中的次序是栖舟在渠道允许范围内的选择策略。原厂地址优先于模型名。Gemini 原生路径只接收单段 ID 或 `models/名称`。例如 `org/gemini-pro` 声明了 Gemini 和 Chat 时选 Chat，只有 Gemini 时禁选，不能截掉 `org/` 改写成另一个模型。

## 原厂接口依据

2026-12-23 核对下列官方资料。接口支持取决于具体模型和服务地址，文档核对与实际渠道验收分开记录。

| 厂商 | 已核实的接口和限制 |
| --- | --- |
| OpenAI | [官方迁移指南](https://developers.openai.com/api/docs/guides/migrate-to-responses/)推荐 Responses。[GPT-5.2](https://developers.openai.com/api/docs/models/gpt-5.2) 同时支持 Chat 和 Responses，[GPT-5-Codex](https://developers.openai.com/api/docs/models/gpt-5-codex) 只支持后者。标准根地址包含 `/v1`。 |
| DeepSeek | [Responses](https://api-docs.deepseek.com/guides/responses_api/) 无状态，每轮需带历史。另有 [Chat](https://api-docs.deepseek.com/api/create-chat-completion/) 和 [Messages](https://api-docs.deepseek.com/guides/anthropic_api/)。官方 `/anthropic` 入口用 `/anthropic/v1/messages`，查询仍用同站 [GET /models](https://api-docs.deepseek.com/api/list-models/)。其中 `api_capabilities.anthropic_messages` 描述行为差异，不能当成完整协议列表。 |
| 智谱开放平台 | [GLM-5.3](https://docs.bigmodel.cn/cn/guide/models/text/glm-5.3) 明列三种接口。GLM-5.4 见 [Chat](https://docs.bigmodel.cn/cn/guide/develop/openai/introduction)、[Responses](https://docs.bigmodel.cn/cn/guide/develop/responses/introduction)、[Messages](https://docs.bigmodel.cn/cn/guide/develop/claude/introduction) 官方示例。GLM-5.2 只启用 Chat 与 Messages。使用 `open.bigmodel.cn` 时首选配置的接口，空根路径首选 Chat。其他未核对的型号仅用所填入口或明确声明。 |
| 阿里云百炼 | [Chat](https://help.aliyun.com/zh/model-studio/qwen-api-via-openai-chat-completions)、[Responses](https://help.aliyun.com/zh/model-studio/qwen-api-via-openai-responses)、[Messages](https://help.aliyun.com/zh/model-studio/anthropic-api-messages) 分别有支持清单。`qwen4-max` 三种都支持，`qwen-plus` 支持 Chat 和 Messages，`qwen3.8-omni-flash` 支持 Chat 和 Responses。中国香港工作空间目前仅按前两份文档开放 OpenAI 兼容接口。未列出兼容协议的型号默认 Chat，账号可用性仍取决于地域和授权。 |
| Anthropic | 首选 [Messages](https://platform.claude.com/docs/en/api/messages/create)。[OpenAI 兼容层](https://platform.claude.com/docs/en/api/openai-sdk.md)用于测试和比较，支持 Chat，不支持 Responses。只有中转站明确提供 Responses 时才可能走该兼容路径。 |
| Google | [原生 GenerateContent](https://ai.google.dev/api/generate-content) 支持流式与非流式。[OpenAI 兼容入口](https://ai.google.dev/gemini-api/docs/openai) 的根地址为 `/v1beta/openai`，目录和 Chat 均用 Bearer。Google 推荐新应用采用 [Interactions](https://aistudio.google.com/docs/interactions-overview)，仍支持 GenerateContent。Interactions 默认在服务端存储会话，未在栖舟启用。 |

[同站路径表](../src/features/models/compatibleServices.json)限定可识别的域名和前缀。[型号清单](../src/features/models/compatibleServices.ts)按精确 ID 区分兼容范围。Coding Plan、其他主机和反向代理的自定义前缀均沿用其自身契约。

| 服务 | 获取目录 | Chat 根路径 | Responses 根路径 | Messages 根路径 |
| --- | --- | --- | --- | --- |
| 智谱开放平台 | 尝试 `/api/paas/v4/models`，未提供时手动填写模型 ID | `/api/paas/v4` | `/api/v1` | `/api/anthropic/v1` |
| 阿里云百炼 | [GET /api/v1/models](https://help.aliyun.com/zh/model-studio/list-models)，分页读取 `output.models[].model`，省略可选的 `capabilities` 筛选 | `/compatible-mode/v1` | `/compatible-mode/v1` | `/apps/anthropic/v1` |

百炼的 Messages 接口本身没有模型列表。工作空间和地域保持不变，获取模型单独走目录路径。Chat 和 Responses 使用同一个根路径时，能用 Responses 的型号优先使用 Responses。指定 Messages 根路径时，支持该接口的型号优先用 Messages。

## 高级设置与请求字段

2026-12-23 核对。新会话候选只读当前激活渠道已保存的模型，渠道须有密钥。高级设置按[协议与上游原始 ID](../src/features/models/modelPreferences.ts)决定控件。Core 的模型目录只提供参数元数据，不扩充候选。中转站自定义别名缺少能力依据时仍可正常选用，保持上游默认。

| 接口 | 官方契约 | 栖舟如何发送 |
| --- | --- | --- |
| [OpenAI Responses](https://developers.openai.com/api/reference/resources/responses/methods/create/) | `reasoning.effort` 档位因模型而异，`reasoning.summary` 可选 auto、concise、detailed，`text.verbosity` 可选 low、medium、high。服务层级另受账号限制。 | 优先采用 Core 精确匹配的强度和服务层级。摘要的「关闭」交给 Core 处理。回答详细程度沿用渠道设置。仅模型目录声明时显示 priority 或 flex。 |
| [Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create/) | `reasoning_effort` 与 `verbosity` 都在顶层。根据[推理指南](https://developers.openai.com/api/docs/guides/reasoning/)，GPT-6.3 Astra 在 Chat 支持 low、medium、high、xhigh，Responses 还支持 max。 | 只对已核对的型号提供强度。SDK 把显式选择映射为 `reasoning_effort`。不透传 Responses 摘要、详细程度或服务层级。 |
| [Anthropic Messages](https://platform.claude.com/docs/en/build-with-claude/effort) | `output_config.effort` 控制生成投入。Sonnet 5.6 和 Opus 5.6 支持 low、medium、high、xhigh、max。Opus 和 Sonnet 4.6 不支持 xhigh。 | 在转换后写入该字段并保留输出格式。让模型处理[自适应思考](https://platform.claude.com/docs/en/build-with-claude/thinking/adaptive)，不代填 `thinking.budget_tokens`。 |
| [Gemini GenerateContent](https://ai.google.dev/api/generate-content) | [思考等级表](https://ai.google.dev/gemini-api/docs/thinking)按型号区分。3 Pro Preview 仅 low、high，3 Flash Preview 还支持 minimal、medium。 | 通过 SDK 映射到 `generationConfig.thinkingConfig.thinkingLevel`。不将等级换算为 2.5 系列的 `thinkingBudget`，不启用 Interactions。 |
| DeepSeek Flash、V4 Pro | [Responses 说明](https://api-docs.deepseek.com/guides/responses_api/)中摘要与详细程度不生效，服务层级不支持。[思考模式](https://api-docs.deepseek.com/guides/thinking_mode/)说明 Chat 和 Messages 的不同字段。 | 只显示强度。Chat 和 Messages 取 low、high、max。Responses 优先取 Core，缺元数据时提供 none、low、high、max。百炼的 `deepseek-v4-pro` 只区分 high 和 max，Responses 另可选 none。 |
| GLM | 智谱[思考模式](https://docs.bigmodel.cn/cn/guide/capabilities/thinking)中 GLM-5.3、5.4 及 5.3 Flash、FlashX 的 Chat 区分 low、high、max，5.2 用 none、high、max。智谱 [Responses](https://docs.bigmodel.cn/api-reference/response/创建-response) 将 low、medium 映射为 high，将 xhigh 映射为 max。 | 智谱 Responses 仅列 high、max，Messages 使用默认值。百炼 GLM-5.3 三种接口都提供 low、high、max。百炼 GLM-5.2 提供 high、max，Responses 另可选 none。 |
| 千问 | 百炼 `qwen4-max` 的有效推理档位是 low、high、xhigh，`qwen3.8-max` 和 `qwen3.8-flash` 是 low、medium、xhigh。 | 按精确 ID 提供档位，Chat 与 Responses 另可选 none。GLM 和千问均不展示 GPT 的摘要、详细程度或服务层级控件。 |

非 Responses 的强度以可选 `catalog.models[].effort` 保存在对应渠道的单条路由。选「默认」移除此覆盖。同协议刷新保留，改协议后清除。旧配置未声明时不新增请求参数。兼容接口不继承首选接口的强度。切换会话不会把 Core 上一轮的强度当作该路由的显式配置。更改路由参数需重启兼容组件，普通选模不重启。见[请求回归](../bridge/switch_test.go)与[验证边界](verification/model-routing.md)。

## 转换与传输

[会话选路](decisions/ADR-011-native-providers.md)由 Provider 和模型共同确定。配置中的 `routed` 用于区分选择器 ID 和识别旧历史，其值不再决定是否启动转换进程。

| Core 记录的 Provider | 模型标识 | 请求路径 |
| --- | --- | --- |
| `xz-<渠道 ID>` | 上游原始 ID，包括其中的斜杠 | 原生 Responses 直连。即使同站有其他协议，也不启动组件。 |
| `xizhou_compat` | `xz-<渠道 ID>.<协议>/<原始 ID>` | 首次创建或恢复时准备本机转换。单站同样带渠道和协议，新增渠道、修改首选后仍能恢复。 |
| `codex_shell_gateway` | 旧记录的原始 ID、渠道别名或协议别名 | 未开启 `routed` 的纯 Responses 单站直连。其余由独立进程按旧表转发，保留历史中的 `xz1:` 来源关联。 |

[工作台](../src/features/models/modelDirectory.ts)只将实际传输标识交给内核。[客户端](../src/features/runtime/threadProviders.ts)在新建、恢复和分叉时设置 Provider，回合只传模型。兼容组件按[协议表](../bridge/protocols.go)还原上游 ID。旧记录未带协议时依赖原配置，缺少渠道归属时不能按同名自动换站。

栖舟只对已知官方入口调整请求路径，保存的地址和凭据归属不变。自定义中转站保留原前缀和原始 ID。

- [目录与 OpenAI 格式请求](../src-tauri/src/config/gateway.rs)在 DeepSeek 官方 `/anthropic` 或 `/anthropic/v1` 下使用同站根地址，Messages 仍走 `/anthropic/v1/messages`。OpenAI 官方空路径补 `/v1`。
- Google 官方 Chat 走 `/v1beta/openai/chat/completions`，请求体模型 ID 去掉 `models/`。切回原生时使用 `/v1beta/models/` 和 Google 鉴权。Anthropic 官方空路径切到 Chat 时使用 `/v1/chat/completions`。

| 保存值 | 请求与鉴权 | 非流式结果 | 结束依据 |
| --- | --- | --- | --- |
| `responses` | `/responses` · Bearer | 原生结果 | Core 原生处理，旧路由透传 |
| `chat` | `/chat/completions` · Bearer | `choices` | `finish_reason` |
| `claude` | `/messages` · x-api-key、anthropic-version，空根路径补 `/v1` | `content` | `message_stop` |
| `gemini` | `/v1beta/models/{id}:generateContent`，流式用 `:streamGenerateContent?alt=sse` · 原生 x-goog-api-key，中转按路由使用 Bearer 或 Google 鉴权 | `candidates` | `finishReason` |

- [路由](../bridge/routing.go)隔离来源及上游状态，对需要转换的请求移除继承的 `reasoning` 和 `service_tier`，只应用当前路由显式配置的[推理强度](#高级设置与请求字段)。原生 Responses 保持参数和压缩能力。
- [转发](../bridge/forward.go)调用 CLIProxyAPI 的 `TranslateRequestEnvelope`、`TranslateNonStream`。[事件处理](../bridge/stream.go)按完整 SSE 事件调用 `TranslateStream`，状态随请求释放。结束依据缺失时不能仅凭连接关闭或 `[DONE]` 宣告成功。
- 栖舟只引入 [SDK 转换器](https://github.com/router-for-me/CLIProxyAPI/tree/v8.1.31/sdk/translator)和内置注册。启动时检查配置用到的请求、流式回复与非流式回复转换器。原生 Responses 无需转换。智能体、审批、工具执行和历史仍归 Codex。

## 更新和扩展

1. [go.mod](../bridge/go.mod) 和 go.sum 锁定 SDK。升级前比较目标标签的 `sdk/translator` 和对应的 `internal/translator`，检查请求封装、工具增量、终止事件和新增的存储默认值。仅使用 SDK 的公开入口。
2. 接入已有协议的厂商时，先核对模型和地域范围。同站鉴权相同、路径不同的服务只需更新[路径表](../src/features/models/compatibleServices.json)、[型号与参数](../src/features/models/compatibleServices.ts)及对应契约测试。鉴权方式不同再调整[协议表](../bridge/protocols.go)。新增推理协议时同步 [Rust 枚举](../src-tauri/src/config/gateway.rs)、[前端类型](../src/features/models/types.ts)、目录识别、偏好和 Go 协议表。核对旧客户端读取新配置的行为，避免靠改名复用旧协议 ID。
3. 跑 `pnpm test:quality`，其中 [Go 契约](../bridge/protocols_test.go)查路径、鉴权和 SDK 注册，[真实 Core 探针](../tests/scripts/probe-model-bridge.mjs)使用本地模拟上游。验证同名模型、并发、流中断、工具结果及冷恢复。实站计费测试另行授权。对照[验收边界](verification/model-routing.md)后再决定升级。失败时回退依赖和同批适配改动并重新构建。
