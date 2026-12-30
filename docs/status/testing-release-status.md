# 测试与发布状态

- 模块职责：维护质量门禁、Runtime 兼容验证、Windows 发布证据及未覆盖边界；模块行为由对应状态文档维护，历史由 Git 保留。
- 当前状态：[最近发布](#最近发布)仅记录已上传资产。v0.8.0 已在 GitHub 和下载站发布。自动下载默认关闭，安装需要用户确认。
- 最近变更：[Windows 发布流程](../windows-release.md)在 GitHub 发布并核对摘要后直接同步下载站。客户端构建与质量检查仍在本机执行。
- 当前接口：[`pnpm test:quality`](../../tests/scripts/README.md#日常检查)使用已暂存的 Core，包含[智能体离线评测](../../tests/scripts/README.md#智能体离线评测)。真实渠道抽测单独授权。Rust 检查在独立缓存中执行。浏览器和原生界面专项单独按 [UI 验收分级](../../AGENTS.md#ui-验收分级)选择。
- 已知问题：缺少客户端 CI、Windows Authenticode 和超长活动虚拟化。Vite 主 chunk 超过 500 kB；Rust 既有格式差异尚未整理，`cargo fmt --check` 未纳入门禁。
- 下一步：优先验证干净 Windows 安装升级、真实凭据与外网跨渠道对话，其余见[未覆盖范围](#未覆盖范围)。
- 最后更新：2026-12-31

## 当前验证基线

- 验证证据：[完整门禁](PROJECT_STATUS.md#完整验证基线)与[专项检查](#专项覆盖与边界)分别记录。复测方法见[测试脚本](../../tests/scripts/README.md)。

| 专项 | 最近验证与边界 |
| --- | --- |
| 并发稳定性 | 2026-12-24，Windows 上 4 个 Vitest 工作进程曾在 MCP 同名服务的资源选择用例超时。单独复测、2 个工作进程及后续 4 个工作进程的完整门禁均通过。原因未确认，复现见[并发检查](../../tests/scripts/README.md#日常检查)。 |
| 提交与协议 | 2026-12-29，`pnpm test:commit` 与 `pnpm test:protocol-surface` 通过。分别检查[本地提交格式](../../AGENTS.md#提交与复查)与源码调用面，真实内核另做探针。 |
| Debug | 2026-12-29，`pnpm desktop:build` 原位更新 `src-tauri/target/debug/xizhou.exe`，核对 Core 0.177.4、配套程序哈希与[内置技能和插件资源](../verification/extensions.md#随包技能)。2026-12-23，`runtime:probe-tools` 隔离 PATH 核对随包 rg。实窗覆盖见[项目文件](../verification/conversation.md#侧聊与预览)、[历史与阅读](../verification/conversation.md#历史与阅读)、[窗口与设置](../verification/desktop.md#窗口与设置)、[渠道和参数](../verification/model-routing.md#渠道和参数)。 |
| 安装器与更新 | 2026-12-29，[Windows 专项](../../tests/scripts/README.md#windows-与发布专项)覆盖快捷方式迁移、输出目录、命名、签名配对及清理、默认和镜像下载地址、无效地址拒绝、中文摘要。2026-12-29，`pnpm test:release` 覆盖 GitHub 主下载、官网备用链接和分发失败后单独重试。偏好设置测试核对 GitHub 更新地址和网络失败提示。 |
| 资源与发布流程 | 2026-12-29，`pnpm test:release` 18 项通过，覆盖资源与提交比对、模拟密钥拦截、环境恢复、模拟签名、上传中断、补传和冲突。实际产物见[最近发布](#最近发布)。 |
| 下载页 | 2026-12-29，Chrome 在四档桌面、三档手机尺寸和双主题核对本版页面的版本、主备链接与飞书入口布局。`pnpm test:release` 验证演示资源和切换、播放中断与失败回退。[分发脚本测试](../../tests/scripts/check-release-site.sh)覆盖重复发布、传输中断、摘要不符、保留旧下载和回退页面。 |

## 专项覆盖与边界

四尺寸指 1440×900、1280×780、1024×720、900×700。浏览器使用前端或模拟数据，不代表原生桌面验收；真实 Core 配合模拟网关不代表收费渠道可用。日期对应各专项，不表示每次构建都会重跑。

| 改动范围 | 专项证据 |
| --- | --- |
| 模型配置和兼容组件 | [渠道、路由、历史隔离与资源开销](../verification/model-routing.md) · [智能体行为评测](../verification/model-routing.md#智能体行为评测) |
| 输入、历史、文件与侧聊 | [消息发送](../verification/conversation.md#消息发送与输入框) · [历史与阅读](../verification/conversation.md#历史与阅读) · [侧聊与预览](../verification/conversation.md#侧聊与预览) |
| 插件包、技能与 MCP | [回合引用与插件安装](../verification/extensions.md) · [服务启动与协议](../verification/extensions.md#mcp-传输与启动) · [随包技能](../verification/extensions.md#随包技能) |
| 功能模块 | [侧栏、清单与跨页恢复](../verification/extensions.md#功能模块与导航) · [宿主、桌宠、素材与工坊](../verification/desktop-pet.md) |
| Windows 工作台 | [窗口与设置](../verification/desktop.md) · [目录、迁移与列表](../verification/desktop.md#工作目录与会话列表) |
| 会话、队列、通知与内核 | [跨模块回执](#对话能力隔离核对) · [内核与系统集成](#内核与系统集成) |

### 对话能力隔离核对

Windows 上的[隔离探针](../../tests/scripts/plugin-probe/runtime.mjs)核对随包哈希后使用 Core 0.177.4、临时数据目录、合成内容和回环模拟网关。组件联测通过模拟接口驱动，不会发送真实任务。

| 核对项 | 复测方法与观察 | 不能据此推断 |
| --- | --- | --- |
| 多目录工作区 | 2026-12-29，`pnpm runtime:probe-protocol` 核对主会话和分叉、侧聊、切换权限、目录增减、重启后范围与文件搜索。见[历史与阅读](../verification/conversation.md#历史与阅读)。 | 权限回执与模拟网关请求不能证明每个文件都能写入。 |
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

[发布 Windows 安装包](../windows-release.md) · [操作与排障](../windows-release.md#排查和续发)

[栖舟 v0.8.0](../releases/v0.8.0.md) · 2026-12-29 · Core 0.177.4。发布分支 `release/v0.8.0` 和标签 `v0.8.0` 均指向 `11221e31`。[GitHub Release](https://github.com/xxxxxxxxxxxxxxxxxxx20gex/xizhou/releases/tag/v0.8.0) 已设为 Latest，[Windows 下载站](https://xizhou.doublell.online/)已同步。

- **客户端**　[完整门禁](PROJECT_STATUS.md#完整验证基线)、110 处协议调用与订阅、生成类型兼容性和项目来源探针通过。`pnpm release:publish --check` 和 `pnpm release:publish` 成功。`pnpm release:verify` 核对更新签名、清单和内核哈希。正式构建目录的 `runtime:probe-tools` 在隔离 PATH 下通过。
- **安装器**　`xizhou_0.8.0_x64-setup.exe` 共 128,621,857 字节，SHA-256 为 `3f6efd4a91638b1de0273e6393c2199905124d107bf488af336f0e0c2d2e1998`。打包输入和产物检查通过。只读解包比对 6 个配套程序及 46 份资源。主程序与构建产物仅差 Tauri 写入的 NSIS 类型标记。主程序和安装器头未检出本机用户或仓库绝对路径。
- **客户端更新**　GitHub 三件资产的 SHA-256 与本地一致。v0.4.0 至 v0.7.0 的更新公钥一致，新旧入口都返回本版 `latest.json`。公开签名文件与本地一致，从 GitHub 分段下载的安装器逐字节比对通过。旧入口依赖仓库改名重定向，勿复用旧仓库名。
- **下载站**　`pnpm release:site --check` 通过。线上首页与本地生成结果一致，两个主按钮指向 GitHub，备用链接指向官网同版安装器。分发任务通过公网断点续传及整包摘要验证。本机核对了备用包首尾各 64 KiB。
- **飞书附件**　发布后匿名打开官网的「飞书下载」，页面仍列出 v0.7.0。该附件独立维护，未随下载站任务更新。

未在干净 Windows 环境实测安装、卸载或客户端覆盖升级。Tauri Updater 验签通过，安装器未使用 Windows Authenticode。
