# 智能体命令与扩展能力状态

- 模块职责：管理智能体命令、插件包与技能目录，协调主会话与侧聊的 `@` 引用、`/` 命令、目标和计划。
- 当前状态：工作台管理内置聚合包、个人插件包、独立 Skill 和用户级 MCP，不提供市场。桌宠属于[内置 UI 插件](ui-shell-status.md#内置-ui-插件与桌宠)，与 Core 插件协议无关。
- 最近变更：[目标栏](../../src/features/composer/ComposerGoalStatus.tsx)可直接暂停、继续或确认清除目标。[目标编辑](../../src/features/composer/GoalEditor.tsx)在右栏进行，不阻塞主对话。
- 当前接口：`ComposerAddMenu`、`ComposerIntentControl`、`SlashCommandMenu`、`SkillPicker`、`SkillManagementPage`、`ReviewPanel`、`useAgentCommands` 及固定协议 RPC 包装。主会话和侧聊分别在自己的线程发起审查。
- 最后更新：2026-12-31

## 管理页刷新

[刷新路径图](../diagrams/extension-refresh.svg) · [Archify 源图](../diagrams/extension-refresh.architecture.json) · [回归验证](../verification/extensions.md)

- [管理页](../../src/features/commands/SkillManagementPage.tsx)协调标签、搜索、包选择和焦点恢复。[技能读写](../../src/features/commands/useManagedSkills.ts)负责列表、安装、更新和卸载。独立技能和包内成员共用[列表与开关](../../src/features/commands/SkillRows.tsx)，启停统一通过 [useAgentCommands](../../src/features/runtime/useAgentCommands.ts) 写入。
- [插件目录](../../src/features/commands/PluginCatalog.tsx)默认打开「系统内置」。个人标签按插件 ID 合并安装记录和内核返回的技能，也列出其他来源插件和个人组合。点击包名查看成员，托管包通过「管理插件」检查更新或卸载。刷新时按 ID 保留详情，确认卸载后回到列表。个人包目录读取失败时，详情提供重试，重新获取记录前不展示旧服务清单或管理入口。
- [会话](../../src/features/runtime/useAgentSession.ts)分发目录和服务两类刷新信号。[个人插件操作](../../src/features/commands/PluginAssistant.tsx)提交成功时同时通知两者，当前视图只读取所需数据。配置写入和 OAuth 结果只更新 MCP 视图。启动通知只处理运行提示。服务启动时机、环境匹配与失败恢复见[MCP 服务](mcp-status.md)。

## 输入框候选与引用

- [快捷命令](../../src/features/commands/SlashCommandMenu.tsx)和[文本解析](../../src/features/commands/slashCommands.ts)共用命令清单。候选按命令 ID 或中文名筛选，鼠标与上下键共用选中项，方向键跳过禁用命令。压缩项有用量数据时显示当前占比。[技能选择器](../../src/features/commands/SkillPicker.tsx)支持搜索、键盘选择和多选，关闭后保留原草稿。
- [主输入框](../../src/features/composer/ComposerMentionMenu.tsx)打开 `@` 时并行读取本地插件目录、技能目录与个人安装记录，键入后在本地检索名称、显示名、说明和别名。空查询先显示[附件入口](ui-shell-status.md#输入反馈与文件操作)，再展示至多四个插件入口和四个独立技能。搜索时最多展示十二个扩展候选，可按显示名选包或直接选包内技能。[文件搜索](workspace-thread-status.md#项目文件与工作台事件)独立防抖，输入关键词后覆盖所有项目来源。文件名精确匹配优先于技能说明命中。
- [本地目录](../../src/features/runtime/extensionClient.ts)按完整插件 ID 合并，过滤未安装、未启用或被管理员禁用的记录。显式禁用优先于技能推断。目录未列出某包时，可由启用技能或托管服务记录补齐。输入真实包名可单独引用办公源包。包名完全匹配时整包排在同名技能前。
- [候选过滤](../../src/features/commands/skillSelection.ts)只保留已启用技能，托管包按会话、项目、全局规则排除禁用项。`@` 还要求托管包有安装记录，含本机服务的包无需技能也可列出。独立 MCP 不参与引用，不查询服务状态。个人组合仍走 `/skills`。
- [提交](../../src/features/runtime/sessionInput.ts)单个技能时使用 `skill`、原始名称和路径。[行内标签](ui-shell-status.md#输入反馈与文件操作)不追加到消息正文。选包使用 `mention` 和完整 `plugin://包名@来源`，显式选包不逐个附加技能正文。托管包在发送时复核，缺失、禁用或无法验证时拒绝提交。[历史编辑](timeline-status.md#输入确认与历史编辑)按新回合校验。[排队、引导](workspace-thread-status.md#排队与引导)不能临时打开本轮被排除的包。

## 个人插件

个人包由用户确认后交给内核安装，按回合选择。设计取舍见 [ADR-007](../decisions/ADR-007-personal-plugin-boundary.md)。

### 安装与选择规则

- 个人插件可包含技能、本机 MCP 或两者。安装或更新含服务的包还需[单独确认启动](../decisions/ADR-008-plugin-service-consent.md)。按回合筛选目录无法控制服务进程的启停。
- [管理窗口](../../src/features/commands/PluginAssistant.tsx)根据输入开头区分直接来源与自然语言。直接来源只检查包，`询问 AI` 通过临时对话生成提案，用户确认后才能检查提议的来源或执行变更。[目录工具](../../src/features/extensions/planPluginChange.ts)每页最多返回 30 项。技能或 MCP 读取失败时仍可查询包，成员查询标明缺失类别，不向模型返回错误详情。见[操作说明](../user-guide.md#个人插件)和[数据传输范围](../user-guide.md#隐私与数据传输)。
- [宿主](../../src-tauri/src/plugin_packages/mod.rs)仅从本机目录、ZIP 或公开仓库默认分支生成私有索引。名称限 1–64 位小写字母、数字、短横线或下划线，以字母或数字开头；技能目录须与技能名相符。仅支持清单中声明的 `skills/` 和根目录 `.mcp.json`，不接入钩子、额外技能配置或外部 UI。用户原始文件不修改。最多保留 200 个个人包，单包最多 100 个技能和 8 个本机 stdio 服务。栖舟生成的索引、回执和外层目录单独核对，不计入技能包容量；预览时计入 ZIP 未显式列出的技能目录。
- [变更协调](../../src/features/extensions/pluginPackages.ts)先核对目录、原记录、来源摘要、同名与权限，再调用内核；含服务的包必须携带用户允许的内容摘要，才会生成索引。核对内核声明、刷新技能列表，涉及服务时额外核对包注册再提交副本。检查不主动探活。提交失败尝试卸掉新包或重装旧副本，不能确认恢复时显示失败。不是跨进程原子事务；如中途断电或记录损坏，先保留原数据目录并核对内核与 `xizhou-plugins` 的差异，不直接删除缓存。
- [选择规则](../../src/features/extensions/pluginPolicy.ts)仅处理宿主管理的包，按本机数据目录存储，最多 2,000 条。「按需」匹配显式引用或消息中的包名、技能和服务标识。选「始终可用」后，普通回合无需命中这些标识，是否调用仍由内核和模型决定。`/skills` 单项和组合均跳过当前范围禁用的包。临时线程的普通发送排除托管包。[侧聊命令](../../src/features/runtime/appServerClient.ts)在压缩和审查前随线程设置同步禁用列表，首个操作也生效。已继承的历史内容保留。独立 Skill 和 MCP 不支持逐线程过滤。
- [发送前检查](../../src/features/runtime/appServerClient.ts)遇到安装记录不可读时，从内核配置识别并排除托管包，含纯服务包。选择规则损坏时保留记录、排除全部已知托管包，独立技能仍可选。无法安全核对目录时停止提交。

## 技能来源与能力边界

- [个人组合](../../src/features/extensions/pluginGroups.ts)按数据目录写入 WebView 本地存储，不随数据迁移。技能按路径、名称和所属插件匹配，缺失或关闭的不附加；MCP 只记录用户配置名称，不读运行状态，不变更启停。每目录最多 200 个组合、每组 100 个引用；读取失败或外部变更时不覆盖。
- [内置资源](../../src-tauri/src/builtin_skills.rs)按 [Tauri 文件清单](../../src-tauri/tauri.conf.json)提取。优先读取资源路径 `_up_/bundled/skills`，其次 `bundled/skills`，仅 Debug 允许回退到源码。首次打开开关才调用 `prepare_builtin_skill`，在当前数据目录暂存并写入新副本，不覆盖同名目录。开关调用 `skills/config/write`，以 `effectiveEnabled` 为准。
- [内核启动](../../src-tauri/src/app_server/mod.rs)在 Core 索引技能前对比随包指纹和 `.xizhou-builtin.sha256`。版本变化且本地仍与基线一致才自动升级。更新异常不阻断内核启动。技能页通过 `builtin_skill_updates` 检查本地副本，可重试更新。无基线且内容不同须确认，本地修改或检查失败保留原件。自动与手动更新均复核目录与指纹，备份后原位替换，失败尝试回移。断电中断时按[技能说明](../user-guide.md#技能)恢复。
- [技能目录](../../src/features/commands/skillCatalog.ts)默认在「系统内置」列出六项技能，再列系统和管理员技能。已有副本按用户技能根目录下的直接子目录识别，展示实际名称和说明，可按内置名称搜索。「个人」包括其他用户技能和项目技能。个人导入须避开内置目录名，只可卸载用户目录中的独立个人技能。包内成员在所属包中展示。
- 首次启用、更新、个人装卸和 `skills/changed` 通知刷新当前列表与选择器，复核已选技能。选择器仅列启用项，提交使用 Core 返回的名称与路径。

### 内置聚合包接入

适用于由一个协作技能引导、复用现有来源技能的原生包。个人插件和[工作台 UI 插件](../plugin-development.md#选择接入方式)各走自己的接入流程。

1. 在[随包索引](../../bundled/builtin-plugins/.agents/plugins/marketplace.json)登记本地包，将清单和技能逐文件列入 [Tauri 资源](../../src-tauri/tauri.conf.json)。[安装器](../../src/features/extensions/installBuiltinPlugin.ts)只接受匹配的本地包和一个指定的协作技能，不能附带 MCP、应用、钩子、应用模板或定时任务。
2. 在[内置声明](../../src/features/extensions/builtinPluginDefinitions.ts)复用清单名称与显示名，登记协作技能、关键词及来源成员。[目录](../../src/features/extensions/builtinPlugins.ts)按 `owner@openai-primary-runtime` 和技能名匹配，接受 `name` 和 `owner:name` 两种成员名。同一来源技能只归一个展示组，分组、搜索、引用与历史标签共用声明。
3. 用[双包测试](../../src/features/extensions/builtinPlugins.test.tsx)检查同名来源隔离、展开、安装目标和失效引用清理。变更随包资源后运行 `pnpm test:release`。[隔离探针 I02](../verification/extensions.md#原生插件安装与按需选择)的内置包样例固定为栖舟办公，新增包需另验自己的 ID 和安装结果。

### 栖舟办公

[栖舟办公](../../bundled/builtin-plugins/plugins/xizhou-office/plugin.json)使用 Agent Plugins 1.0 根清单，ID 为 `xizhou-office@xizhou-builtin`，包内只有[办公协作](../../bundled/builtin-plugins/plugins/xizhou-office/skills/office/SKILL.md)。五个 `openai-primary-runtime` 来源包提供六项技能，Excel 两项来自同一包。分组不迁移文件或新增授权。

| 操作 | 行为与排查 |
| --- | --- |
| 浏览和开关 | 只展示 `skills/list` 中来源和技能名均匹配的成员。开关只写对应技能路径。其他来源的同名技能沿用原管理规则。 |
| 搜索和引用 | 管理页与 `/skills` 共用中文名和搜索别名。主输入框的 [`@` 查询](../../src/features/workspaces/workspaceState.ts)在空白处结束，可用 `@办公` 或 `@xizhou-office`。至少有一个可选来源技能才显示入口。 |
| 首次引用整包 | 用户确认后加载安装模块，核对随包清单，调用 `plugin/install` 并刷新技能列表。入口不接受外部路径，不覆盖已安装的同 ID 包。本次新装后若复核失败，仅在原运行环境尝试卸载新包。 |
| 安装期间切换查询或关闭菜单 | 安装仍可完成，结果不插入新草稿。 |
| 关闭技能 | 关闭办公协作后只能选择单项，不自动启用。刷新时，办公协作或全部来源技能失效则移除草稿中的办公包引用。 |

整包引用向模型提示可用能力，无法保证它一定读取协作指南或调用指定技能。任务依赖某一项时，直接选择该技能。

### 随包技能的职责

- `cs-docs` 区分安装版与源码。`project-management-docs` 侧重导航与交接；`project-doc-audit` 侧重核实已有记录，未要求修改时只读。两者均为技能指令，不改变会话权限。`local-credential-memory` 的授权边界见[凭据安全](credentials-status.md)。
- 高德支持地点分页、路线消歧、途经点、避收费及真实底图行程图，不自动核实班次、价格或房态。
- [通用生图](../../bundled/skills/image-gen/SKILL.md)：命名渠道与默认配置独立，配置不完整不借用其他组或对话密钥。仅无新默认配置且未指定渠道时兼容旧环境变量及其型号路由。普通任务直接交付 PNG，视觉检查按需使用预览，失败不自动重发。支持范围见[调用指南](../../bundled/skills/image-gen/references/cli.md)。

## 目标控制

- [计划与目标](../../src/features/composer/useComposerSubmission.ts)共用输入框。进入计划模式前先确认没有活动目标。等待期间若正文、附件、技能或模式变化，保留最新草稿并提示确认后重发。切换会话后忽略原查询的结果和错误。
- [目标启动](../../src/features/runtime/useTurnExecution.ts)复用建会话、模型和插件过滤。同步设置后由 Core 激活目标并启动首轮，不再另发 `turn/start`。提交结果未知时保留草稿，重试前核对目标与最近回合。
- 目标状态、耗时、更新时间和用量取自内核回执。暂停保留当前回合，编辑正文会重置用量并暂停。只改预算时只传预算，留空传 `null`。继续沿用原有激活路径，详见[隔离实测](testing-release-status.md#对话能力隔离核对)。
- [编辑器](../../src/features/composer/GoalEditor.tsx)在同一数据目录的窗口内保留最近 64 个会话的未保存目标草稿，按会话和目标创建时间区分。切换会话或保存失败保留草稿。刷新计数或状态不改正文。内核另行改写正文或预算时，先提示保留草稿并载入最新目标，避免覆盖。见[界面验证](../verification/conversation.md#消息发送与输入框)。

## 风险与验证

- 已知问题：Images 编辑与多参考图未完成真实服务验收。高德账号权限、配额与干净机器上的外部依赖也未验收。
- 下一步：核验干净 Windows 安装后首次启用和跨版本更新。
- 验证证据：2026-12-26，隔离内核、管理页与 Debug 覆盖[内置技能启停及更新](../verification/extensions.md#随包技能)。2026-12-22，[输入框回归](../../src/features/app/useAppController.test.tsx)覆盖 `/plan` 查询期间改文、移除附件、切换会话、重复提交与失败恢复。另见[管理页与引用](../verification/extensions.md#管理页和回合引用)、[插件安装与选用](../verification/extensions.md#原生插件安装与按需选择)和 [MCP 启动](../verification/extensions.md#mcp-传输与启动)。
