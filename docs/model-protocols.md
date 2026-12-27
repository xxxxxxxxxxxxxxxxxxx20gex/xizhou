# 模型协议与兼容组件

适用范围为模型推理。工作台始终通过原版 Codex app-server 执行任务。[会话路由图](diagrams/model-routing.svg)说明哪些请求直连，哪些进入本机兼容组件。配置和恢复方式见[模型配置](status/model-config-status.md)。

## 一个模型支持多种接口时

[渠道目录](../src-tauri/src/channel_probe/directory.rs)回答当前凭据能看到哪些 ID。[栖舟的协议表](../src/features/models/modelProtocols.ts)根据原厂文档决定这些 ID 有哪些接入方式。目录中的接口标签仅辅助[用途分类](status/model-config-status.md#目录与参数)，不增减协议。详见 [ADR-012](decisions/ADR-012-model-protocol-rules.md)。

| 中转站返回的完整模型 ID | 新增时的首选 | 还可改选 |
| --- | --- | --- |
| `gpt-6.3-astra`、`gpt-6-astra` | Responses | Chat Completions |
| `gpt-5.3-codex`、`gpt-5.4-pro` | Responses | 无 |
| `claude-opus-5-6` | Claude Messages | Chat Completions |
| `gemini-3.8-flash`、`models/gemini-3.8-flash` | Gemini | Chat Completions |
| `deepseek-flash`、`glm-5.3`、`qwen4-max` | Responses | Chat Completions、Claude Messages |
| `glm-5.2`、`qwen-plus` | Chat Completions | Claude Messages |

- 精确匹配时区分大小写和快照。原厂直连还考虑服务入口和地区，见下表。未收录的中转别名按名称或渠道给出可改的默认值，首次添加只注册选定的协议。Gemini 原生只接受单段 ID 或 `models/名称`，保留 `org/` 等其他前缀的原义。
- [渠道草稿](../src/features/models/channelDraft.ts)在添加模型或改选时生成路由。`protocol` 用于新对话，`protocols` 记录同一模型可沿用的接口。刷新仅替换目录，不改已选模型。旧配置的 `source`、`replacementProtocols` 和 `publicOnly` 不限制菜单。修改首选并保存后，同一渠道、地址和 ID 下已配置的接口仍可供原协议会话使用。
- 同一个模型只展示一次。恢复时按 Core 记录的 Provider 和模型选择原协议。中转站实际开放的接口可能少于原厂，不自动试发或在失败后重投。需要换协议时，改选后新建对话。

## 原厂接口依据

2026-12-27 核对下列官方资料。原厂文档与真实渠道的验收范围[分别记录](verification/model-routing.md)。

| 厂商 | 已核实的接口和限制 |
| --- | --- |
| OpenAI | [迁移指南](https://developers.openai.com/api/docs/guides/migrate-to-responses/)推荐 Responses。[GPT-6.3 Astra](https://developers.openai.com/api/docs/models/gpt-6.3-astra) 和 [GPT-6 Astra](https://developers.openai.com/api/docs/models/gpt-6-astra) 的端点表同时列出 Responses 和 Chat。[GPT-5.3-Codex](https://developers.openai.com/api/docs/models/gpt-5.3-codex) 和 [GPT-5.4 Pro](https://developers.openai.com/api/docs/models/gpt-5.4-pro) 仅支持 Responses。 |
| DeepSeek | [型号与接口清单](https://api-docs.deepseek.com/quick_start/pricing/)列出各型号的能力。[Responses](https://api-docs.deepseek.com/guides/responses_api/) 无状态，每轮需带历史。另有 [Chat](https://api-docs.deepseek.com/api/create-chat-completion/) 和 [Messages](https://api-docs.deepseek.com/guides/anthropic_api/)。官方 `/anthropic` 入口用 `/anthropic/v1/messages`，查询仍用同站 [GET /models](https://api-docs.deepseek.com/api/list-models/)。其中 `api_capabilities.anthropic_messages` 描述行为差异，不能当成完整协议列表。 |
| 智谱开放平台 | [GLM-5.3](https://docs.bigmodel.cn/cn/guide/models/text/glm-5.3) 明列三种接口。GLM-5.4 见 [Chat](https://docs.bigmodel.cn/cn/guide/develop/openai/introduction)、[Responses](https://docs.bigmodel.cn/cn/guide/develop/responses/introduction)、[Messages](https://docs.bigmodel.cn/cn/guide/develop/claude/introduction) 官方示例。GLM-5.2 只启用 Chat 与 Messages。使用 `open.bigmodel.cn` 时首选配置的接口，空根路径首选 Chat。未收录型号可按服务入口手动选协议。 |
| 阿里云百炼 | [Chat](https://help.aliyun.com/zh/model-studio/qwen-api-via-openai-chat-completions)、[Responses](https://help.aliyun.com/zh/model-studio/qwen-api-via-openai-responses)、[Messages](https://help.aliyun.com/zh/model-studio/anthropic-api-messages) 分别有支持清单。`qwen4-max` 三种都支持，`qwen-plus` 支持 Chat 和 Messages，`qwen3.8-omni-flash` 支持 Chat 和 Responses。中国香港工作空间目前仅按前两份文档开放 OpenAI 兼容接口。账号可用性仍取决于地域和授权。 |
| Anthropic | [模型清单](https://platform.claude.com/docs/en/about-claude/models/overview)中的 Claude 型号优先用 [Messages](https://platform.claude.com/docs/en/api/messages/create)。[OpenAI 兼容层](https://platform.claude.com/docs/en/cli-sdks-libraries/libraries/openai-sdk)支持 Chat，不支持 Responses。 |
| Google | [原生 GenerateContent](https://ai.google.dev/api/generate-content) 支持流式与非流式。[OpenAI 兼容入口](https://aistudio.google.com/docs/openai) 的根地址为 `/v1beta/openai`，目录和 Chat 均用 Bearer。Google 推荐新应用采用 [Interactions](https://aistudio.google.com/docs/interactions-overview)，仍支持 GenerateContent。Interactions 默认在服务端存储会话，未在栖舟启用。 |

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
| [OpenAI Responses](https://developers.openai.com/api/reference/resources/responses/methods/create/) | `reasoning.effort` 档位因模型而异，`reasoning.summary` 可选 auto、concise、detailed，`text.verbosity` 可选 low、medium、high。服务层级另受账号限制。 | 优先采用 Core 精确匹配的强度和服务层级。缺少元数据时按[型号表](../src/features/models/modelPreferences.ts)回退，例如 [GPT-5](https://developers.openai.com/api/docs/models/gpt-5) 从 minimal 起，[GPT-5.4](https://developers.openai.com/api/docs/models/gpt-5.4) 支持 none 到 xhigh。摘要的「关闭」交给 Core 处理。回答详细程度沿用渠道设置。仅模型目录声明时显示 priority 或 flex。 |
| [Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create/) | `reasoning_effort` 与 `verbosity` 都在顶层。根据[推理指南](https://developers.openai.com/api/docs/guides/reasoning/)，GPT-6.3 Astra 在 Chat 支持 low、medium、high、xhigh，Responses 还支持 max。 | 只对已核对的型号提供强度。SDK 把显式选择映射为 `reasoning_effort`。不透传 Responses 摘要、详细程度或服务层级。 |
| [Anthropic Messages](https://platform.claude.com/docs/en/build-with-claude/effort) | `output_config.effort` 控制生成投入。Sonnet 5.6 和 Opus 5.6 支持 low、medium、high、xhigh、max。Opus 和 Sonnet 4.6 不支持 xhigh，Opus 4.5 仅低、中、高。 | 在转换后写入该字段并保留输出格式。让模型处理[自适应思考](https://platform.claude.com/docs/en/build-with-claude/thinking/adaptive)，不代填 `thinking.budget_tokens`。 |
| [Gemini GenerateContent](https://ai.google.dev/api/generate-content) | [思考等级表](https://ai.google.dev/gemini-api/docs/thinking)按型号区分。3 Pro Preview 仅 low、high，3 Flash Preview 还支持 minimal、medium。 | 通过 SDK 映射到 `generationConfig.thinkingConfig.thinkingLevel`。不将等级换算为 2.5 系列的 `thinkingBudget`，不启用 Interactions。 |
| DeepSeek Flash、V4 Pro | [Responses 说明](https://api-docs.deepseek.com/guides/responses_api/)中摘要与详细程度不生效，服务层级不支持。[思考模式](https://api-docs.deepseek.com/guides/thinking_mode/)说明 Chat 和 Messages 的不同字段。 | 只显示强度。Chat 和 Messages 取 low、high、max。Responses 优先取 Core，缺元数据时提供 none、low、high、max。百炼的 `deepseek-v4-pro` 只区分 high 和 max，Responses 另可选 none。 |
| GLM | 智谱[思考模式](https://docs.bigmodel.cn/cn/guide/capabilities/thinking)中 GLM-5.3、5.4 及 5.3 Flash、FlashX 的 Chat 区分 low、high、max，5.2 用 none、high、max。智谱 [Responses](https://docs.bigmodel.cn/api-reference/response/创建-response) 将 low、medium 映射为 high，将 xhigh 映射为 max。 | 智谱 Responses 仅列 high、max，Messages 使用默认值。百炼 GLM-5.3 三种接口都提供 low、high、max。百炼 GLM-5.2 提供 high、max，Responses 另可选 none。 |
| 千问 | 百炼 `qwen4-max` 的有效推理档位是 low、high、xhigh，`qwen3.8-max` 和 `qwen3.8-flash` 是 low、medium、xhigh。 | Chat 与 Responses 另可选 none，3.8 的 max-0902、2.4t-a95b、27b 同样支持这两种接口的档位。3.6 Flash 仅在 Chat 开放分档。GLM 和千问均不展示 GPT 的摘要、详细程度或服务层级控件。 |

主输入框仅为本地已知档位的型号提供快调。打开 Responses 快调时按 Provider 读取 Core 元数据，精确命中的空档位列表同样有效。其他原生型号可通过高级设置读取 Core 目录。点选档位或松开滑块生效。原生快调复用待发送的模型选择，保留渠道默认型号。兼容快调合并连续按键，松键后停顿 350 毫秒只提交最终档。Tab 保留待提交的选择，点击外部立即提交，Esc 取消尚未提交的选择。

原生 Responses 选「默认」使用该型号在 Core 中的默认强度。`effort: null` 单独发送会沿用旧档，因此[发送适配](../src/features/runtime/sessionInput.ts)在应用默认档时用 `collaborationMode.settings.reasoning_effort: null` 清除覆盖。主会话只在有待应用选择时重置，侧聊按本线程上一档判断。计划发送保留 `plan`，普通续聊无需重复重置。压缩和审查前用 `thread/settings/update` 应用待选参数。

非 Responses 的强度以可选 `catalog.models[].effort` 保存在对应渠道的单条路由。选「默认」移除此覆盖。同协议刷新保留，改协议后清除。旧配置未声明时不新增请求参数。兼容接口不继承首选接口的强度。切换会话不会把 Core 上一轮的强度当作该路由的显式配置。更改兼容路由的强度需[重启执行核心](status/model-config-status.md#保存与切换)，普通选模不重启。见[请求回归](../bridge/switch_test.go)与[验证边界](verification/model-routing.md)。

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
2. 扩充已知型号时，核对原厂端点表和快照 ID，更新[精确型号表](../src/features/models/modelProtocols.ts)或[服务清单](../src/features/models/compatibleServices.ts)，并在[选路测试](../src/features/models/channelDraft.test.ts)覆盖无声明、冲突声明和相似别名。同站鉴权相同、路径不同的服务只需更新[路径表](../src/features/models/compatibleServices.json)、[型号与参数](../src/features/models/compatibleServices.ts)及对应契约测试。鉴权方式不同再调整[协议表](../bridge/protocols.go)。新增推理协议时同步 [Rust 枚举](../src-tauri/src/config/gateway.rs)、[前端类型](../src/features/models/types.ts)、本地规则、偏好和 Go 协议表。核对旧客户端读取新配置的行为，避免靠改名复用旧协议 ID。
3. 跑 `pnpm test:quality`，其中 [Go 契约](../bridge/protocols_test.go)查路径、鉴权和 SDK 注册，[真实 Core 探针](../tests/scripts/probe-model-bridge.mjs)使用本地模拟上游。验证同名模型、并发、流中断、工具结果及冷恢复。实站计费测试另行授权。对照[验收边界](verification/model-routing.md)后再决定升级。失败时回退依赖和同批适配改动并重新构建。
