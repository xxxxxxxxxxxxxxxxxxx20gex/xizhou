# 测试与发布状态

- 模块职责：维护质量门禁、Runtime 兼容验证、Windows 发布证据及未覆盖边界；模块行为由对应状态文档维护，历史由 Git 保留。
- 当前状态：[最近发布](#最近发布)仅记录已上传资产。v0.5.0 支持可选自动下载，安装需要用户确认；本地 Debug 验证不代表正式发布。
- 最近变更：[发布命令](../../README.md#发布-windows-安装包)串联本地签名、GitHub 草稿验收和私库 Actions 部署。中断后可[续传草稿或单独重试站点](../../README.md#排查和续发)。
- 当前接口：[`pnpm test:quality`](../../tests/scripts/README.md#日常检查)使用已暂存的 Core。Rust 检查在独立缓存中执行。浏览器和原生界面专项单独按 [UI 验收分级](../../AGENTS.md#ui-验收分级)选择。
- 已知问题：缺少客户端 CI、Windows Authenticode 和超长活动虚拟化。Vite 主 chunk 超过 500 kB；Rust 既有格式差异尚未整理，`cargo fmt --check` 未纳入门禁。
- 下一步：优先验证干净 Windows 安装升级、真实凭据与外网跨渠道对话，其余见[未覆盖范围](#未覆盖范围)。
- 最后更新：2026-12-24

## 当前验证基线

- 验证证据：[完整门禁](PROJECT_STATUS.md#完整验证基线)与[专项检查](#专项覆盖与边界)分别记录。复测方法见[测试脚本](../../tests/scripts/README.md)。
- 2026-12-24，Windows 上 4 个 Vitest 工作进程时，MCP 同名服务的资源选择用例等待超时。单独复测及 2 个工作进程的完整门禁均通过，原因未确认。重现方法见[并发检查](../../tests/scripts/README.md#日常检查)。
- 2026-12-23，`pnpm test:commit` 和 `pnpm test:protocol-surface` 通过。[提交检查](../../AGENTS.md#提交与复查)只验证本地消息格式。协议调用面检查不能替代真实内核探针。
- 2026-12-24，`pnpm desktop:build` 原位覆盖 `src-tauri/target/debug/xizhou.exe`，核对 Core 0.177.4、配套程序哈希和 57 个技能资源条目。WebView2 的工作台与快捷键验证见[窗口与设置](../verification/desktop.md#窗口与设置)。选模验证见[渠道和参数](../verification/model-routing.md#渠道和参数)。Rust 检查缓存与此路径隔离。2026-12-23，`runtime:probe-tools` 在隔离 PATH 下验证随包 rg。
- 2026-12-20，Windows 安装器专项检查桌面及开始菜单冲突、输出目录完整性、命名、签名配对、残留签名清理、更新地址和中文摘要。命令见[Windows 与发布专项](../../tests/scripts/README.md#windows-与发布专项)，实际发布证据见[最近发布](#最近发布)。
- 2026-12-24，`check-installer-name.ps1` 验证默认地址、带路径的镜像地址和无效地址拒绝。用本地 v0.5.0 资产通过 `pnpm release:verify`，在临时目录分别生成两种清单，核对版本、签名、摘要与已发布清单一致。未部署或实测自有 CDN。
- 2026-12-24，`pnpm release:site --check` 核对 v0.5.0 的签名与 GitHub 三项摘要。Windows tar 和本地 Git Bash 模拟上传、重试、冲突及中断。Chrome 检查 320–1440px 的下载页、键盘操作及演示视频。服务器首次同步与下载验证见[最近发布](#最近发布)。
- 2026-12-24，`pnpm test:release` 的 6 项隔离测试通过。模拟外部进程验证新版本发布、上传中断后恢复和拒绝冲突，未用新版本实发。站点接收程序在隔离目录验证首次切换和旧首页保留。

## 专项覆盖与边界

四尺寸指 1440×900、1280×780、1024×720、900×700。浏览器使用前端或模拟数据，不代表原生桌面验收；真实 Core 配合模拟网关不代表收费渠道可用。日期对应各专项，不表示每次构建都会重跑。

| 改动范围 | 专项证据 |
| --- | --- |
| 模型配置和兼容组件 | [渠道、路由、历史隔离与资源开销](../verification/model-routing.md) |
| 输入、历史、文件与侧聊 | [消息发送](../verification/conversation.md#消息发送与输入框) · [历史与阅读](../verification/conversation.md#历史与阅读) · [侧聊与预览](../verification/conversation.md#侧聊与预览) |
| 插件包、技能与 MCP | [回合引用与插件安装](../verification/extensions.md) · [服务启动与协议](../verification/extensions.md#mcp-传输与启动) · [随包技能](../verification/extensions.md#随包技能) |
| 内置 UI 插件 | [宿主、桌宠、素材与工坊](../verification/desktop-pet.md) |
| Windows 工作台 | [窗口与设置](../verification/desktop.md) · [目录、迁移与列表](../verification/desktop.md#工作目录与会话列表) |
| 会话、队列、通知与内核 | [跨模块回执](#对话能力隔离核对) · [内核与系统集成](#内核与系统集成) |

### 对话能力隔离核对

Windows 上的[隔离探针](../../tests/scripts/plugin-probe/runtime.mjs)核对随包哈希后使用 Core 0.177.4、临时数据目录、合成内容和回环模拟网关。组件联测通过模拟接口驱动，不会发送真实任务。

| 核对项 | 复测方法与观察 | 不能据此推断 |
| --- | --- | --- |
| 发送、切换与恢复 | 2026-12-22，`useAppController`、`threadLifecycle`、`useThreadRevert` 覆盖同帧重复提交、查询计划时编辑或切走、回退期间接收新回合、重置后迟到的引导、审查和删除回执。后台退订和队列失败不能覆盖新会话的发送提示。2026-12-21 另验切换时增量合并及双待办恢复。 | 使用模拟传输，未发送真实审批。 |
| 目标启动 | 2026-12-21，`pnpm runtime:probe-goal` 在新会话与已有会话分别立即或延迟激活，四组各一次开始、一次模拟请求。暂停、修改、清空预算和重启回读通过。旧路径在活动目标已触发请求后再发 `turn/start` 会观察到两次请求。 | 隔离网关不代表线上用量，首轮不含智能命名、工具或后续自动推进。 |
| 旧格式分页 | 2026-12-22，隔离 Core 0.177.4、临时关闭后台迁移，回环生成 25 轮。验证 `thread/resume` 与 `thread/turns/list` 用 `full` 连续向前和反向取页。仅使用合成文本。 | `legacy` 不支持 `thread/items/list`。实际客户端仍按原策略启用后台迁移。 |
| 历史定位 | 2026-12-22，`pnpm runtime:probe-history` 用中文、英文、表情及相同回复核对首轮、消息 ID 和命中游标，搜索未调用模型。隔离 Core 可搜索和读取归档，但拒绝直接恢复归档。 | 四尺寸双主题浏览器验证定位和返回，未验真实大库。 |
| 待发队列 | 2026-12-22，[`pnpm runtime:probe-queue`](../../tests/scripts/probe-conversation-queue.mjs) 验证编辑保留 ID、拒绝部分顺序、分两页取回全部 3 条、按 C、A、B′ 执行及同目录重启回读。Hook 测试另验游标重复时保留原快照、重置中断翻页、并发编辑、空快照复用与附件变化。四尺寸双主题验证编辑与排序。 | 未验多客户端并发写。 |
| 长会话读取 | 2026-12-21，`pnpm runtime:probe-history` 在同一份 240 轮隔离会话核对分页、图片输入、失败命令、输出省略与回读、首轮中文原文。`pnpm test:conversation-history` 四尺寸双主题覆盖上翻锚点、输出失败重试、回到最新。 | 未测真实大库、MCP 输出和真实桌面点击到正文绘制耗时。 |
| 未读同步 | 2026-12-24，`pnpm test conversationExperience useThreadHistory ConversationTimeline.behavior` 覆盖侧栏打开时回执变化、点击失败和重试、旧阅读位置、连续多轮、托盘恢复未触发 DOM 聚焦、从归档返回当前会话、延迟分页与写入、角标递减和零值重绘。 | 使用模拟 Core 和 Tauri，未在真实 Windows 通知中复测本次同步改动。 |
| 图标红点 | 2026-12-22，`pnpm runtime:probe-upgrade` 用隔离 Core 验证未读回执、更新、版本冲突和通知。联测覆盖去重、归档、隐藏、断线、恢复和过时监听，补测打开已读历史不显示完成点。四尺寸双主题复核侧栏。模拟未读回执，转交前端计数给原位 Debug，读取 Windows 图标与托盘提示。0 至 12 颗均可区分且不遮挡标志，16 时仍显示 12 颗、提示为 16，清零恢复原图。另有提问、回答、关闭提醒及恢复窗口回归。 | Windows 11，150% 缩放，托盘首颗居中。固定任务栏角标由系统定位，首颗在图标中线右侧约 5.5 个物理像素。未覆盖其他缩放、安装版、资源管理器重启或真实模型任务。 |
| 后台提醒 | 2026-12-22，`pnpm test taskReminders ServerInteractionDialog conversationExperience` 覆盖前台、拒绝、自动续答、过期和去重。Hook 联测在 A 激活目标并编辑队列，B 定位首轮留草稿，模拟通知返回 A 再回 B，核对草稿和定位。四尺寸双主题验证圆点悬停和提醒开关。Rust 用隔离的临时注册表项验证登记显示名且不覆盖已有值。 | 本机 Windows 返回 `DisabledForUser`。仍需在允许通知的 Windows 分别验证免安装与安装版的实际投递、前台静默、失焦、托盘和双会话同时等待，点击有效、已处理和过期提醒，检查原窗口唯一、无敏感预览、无自动批准。 |

2026-12-22，Windows Debug 实机通过 UI Automation 验证搜索无匹配和关闭、图标红点说明、通知禁用提示与「打开系统设置」入口、取消修改后开关保持原值。最小化和收起到托盘后分别再次启动，均恢复同一进程和主窗口句柄。未更改 Windows 通知设置，未实测系统弹出、点击返回或真实模型跨会话联动。

### 内核与系统集成

| 范围 | 验证依据 | 已验证与限制 |
| --- | --- | --- |
| [宿主身份](workspace-thread-status.md#目录与历史) | 2026-12-17，Vitest、隔离 Core 0.177.4 与本地模拟网关 | 单测覆盖宿主说明、随包 `cs-docs` 元数据和自定义路径保留。显式调用更新后的技能时，实测请求中旧名仅出现在默认数据目录说明；未验证真实模型回答。 |
| Windows 沙箱 | 2026-12-15，`runtime:probe-upgrade` 启用 MXC 和跨盘迁移专项、Vitest、Chrome | 真实 0.177.4 在新目录和迁移后的 `elevated` 目录均报告就绪，日志确认选中 MXC，配置内容不变。`command/exec` 在只读模式下无法创建目录、工作区写入模式下成功。单测覆盖迟到状态与失败清除，四尺寸双主题验证重试入口、键盘展开长错误和就绪状态。未验证不支持 MXC 的机器、实际提权或 WebView2。 |
| Runtime 与历史迁移 | 2026-12-15，协议调用面与真实 Core 升级探针 | 当前调用面见[协议状态](protocol-status.md)。三档权限、设置通知、换模、首屏与冷恢复、隔离 0.160.1 默认与 legacy 历史、CLI／后台迁移、回退、分叉、归档、队列、侧聊、已读冲突、置顶、审查、模型目录及文件大小通过。仅本机模拟 Responses；不代表真实大型库或收费渠道。 |

## 未覆盖范围

- 真实 Windows Credential Manager 故障注入、第三方 MCP OAuth、多渠道收费模型对话、生图／高德 API 账号权限和配额。
- 干净机器安装升级、真实客户端在线更新、跨实体显示器、长期动画性能。Chrome 已验证分栏拖动；WebView2 三栏拖动、手写触控与编辑仍缺完整端到端验证。
- 真实大型旧库迁移、忙文件／损坏历史恢复、网关安全缓冲／重路由、超长 Diff／活动性能。
- 未知大小或检查后变大的文件仍可能完整传输，需验证源端分段读取；[预览限制](workspace-thread-status.md#项目文件与工作台事件)不等于分页。
- 第三方网关在工具返回图片后续答失败的问题，不能据内核升级或本地预览测试认定已解决。
- Images 编辑与多参考图未完成真实服务验收。遮罩编辑不属于[当前支持范围](agent-capabilities-status.md#技能来源与能力边界)。

## 最近发布

[查看发布流程图](../diagrams/release-pipeline.svg) · [操作与排障](../../README.md#排查和续发)

[栖舟 v0.5.0](../releases/v0.5.0.md) · 2026-12-20 · Core 0.177.4。`release/v0.5.0` 与 `v0.5.0` 均指向 `3cb8fac`。[GitHub Release](https://github.com/xxxxxxxxxxxxxxxxxxx20gex/xizhou/releases/tag/v0.5.0) 发布时已设为 Latest，安装器 `xizhou_0.5.0_x64-setup.exe`、同名 `.sig` 与 `latest.json` 三项 SHA-256 与本地一致。安装器 128,134,276 字节，SHA-256：`8dc26409e9388602beb1396df3e7d8c03567665302d64cf3a2e829facc994472`。

打包时使用与提交清单匹配的同源四件套，104 处协议调用与订阅、生成类型及打包后清单差异检查通过。`pnpm release:verify` 校验更新签名、清单及内核文件组。在不执行安装器的情况下读取 NSIS 压缩数据，核对主程序（仅 Tauri 的 `UNK` → `NSS` 标记不同）、内嵌 72 个 GIF、6 个配套程序、36 个技能文件及 7 个许可文件。正式构建目录下 `runtime:probe-tools` 及快捷方式迁移夹具通过。

新旧仓库的公开更新入口都返回 v0.5.0 清单，清单与签名回读一致。安装器首次下载超时，分段补齐后逐段核对 SHA-256，覆盖全部 128,134,276 字节。v0.4.0 依赖旧仓库重定向，勿复用原仓库名。未实测干净 Windows 安装、卸载或客户端覆盖升级。安装器无 Windows Authenticode 签名。

2026-12-24，`pnpm release:site --publish <主机别名>` 将同一份 v0.5.0 安装器和下载页同步到服务器。[公网站点](https://xizhou.doublell.online/)已启用 HTTPS。Windows 外网实测 HTTP 跳转、证书、分段下载（206）和完整安装器，SHA-256 与上方一致。Chrome 在 320–1440px 七种宽度验证下载入口、键盘操作与演示播放。GitHub 备用链接返回同一版本，已比对首段字节。客户端更新地址未变。

同日用 `pnpm release:publish --sync-only` 从发布机触发私库工作流，实测 v0.5.0 的重复同步。源站独立验签，既有首页未重写。公网回读六个文件及 206 分段请求通过，工作流自动提交三件资产摘要和站点清单摘要。v0.5.0 早于下载站，站点代码固定在首次部署的 `e458c78`，后续版本使用对应的发布提交。
