# 智能体命令与扩展能力状态

- 模块职责：把 app-server 的 Skill、MCP、上下文压缩、目标、计划和 Review 映射为 Composer `+` 菜单与 `/` 快捷命令体验。
- 当前状态：工作台管理独立 Skill、用户级 MCP 和经确认安装的个人插件包，不提供市场。桌宠属于[内置 UI 插件](ui-shell-status.md#内置-ui-插件与桌宠)，与 Core 插件协议无关。
- 最近变更：带正文的 `/plan` 在查询目标期间保留新编辑，切换会话后不再发送旧请求。
- 当前接口：`ComposerAddMenu`、`ComposerIntentControl`、`SlashCommandMenu`、`SkillPicker`、`SkillManagementPage`、`McpStatusPanel`、`ReviewPanel`、`useAgentCommands` 及固定协议 RPC 包装。`/review` 和审查面板只在当前会话发起审查。
- 最后更新：2026-12-22

## 管理页刷新

[刷新路径图](../diagrams/extension-refresh.svg) · [Archify 源图](../diagrams/extension-refresh.architecture.json) · [回归验证](testing-release-status.md#工作台与插件)

- [管理页](../../src/features/commands/SkillManagementPage.tsx)协调标签、搜索、包选择和焦点恢复。[技能读写](../../src/features/commands/useManagedSkills.ts)负责列表、安装、更新和卸载。独立技能和包内成员共用[列表与开关](../../src/features/commands/SkillRows.tsx)，启停统一通过 [useAgentCommands](../../src/features/runtime/useAgentCommands.ts) 写入。
- [会话](../../src/features/runtime/useAgentSession.ts)分发目录和服务两类刷新信号。[个人插件操作](../../src/features/commands/PluginAssistant.tsx)提交成功时同时通知两者，当前视图只读取所需数据。MCP 通知不会重查已选技能。

## 个人插件

- [主输入框](../../src/features/composer/ComposerMentionMenu.tsx)打开 `@` 时并行读取本地插件目录、技能目录与个人安装记录，键入后在本地检索名称、显示名、说明和别名。空查询先显示[附件入口](ui-shell-status.md#输入反馈与文件操作)，再展示至多四个插件或办公入口和四个独立技能。搜索时最多展示十二个扩展候选，可按显示名选包或直接选包内技能。文件搜索独立防抖，文件名精确匹配优先于技能说明命中。
- [本地目录](../../src/features/runtime/extensionClient.ts)按完整插件 ID 合并，过滤未安装、未启用或被管理员禁用的记录。显式禁用优先于技能推断。目录未列出某包时，可由启用技能或托管服务记录补齐。输入真实包名可单独引用办公源包。包名完全匹配时整包排在同名技能前。
- [候选过滤](../../src/features/commands/skillSelection.ts)只保留已启用技能，托管包按会话、项目、全局规则排除禁用项。`@` 还要求托管包有安装记录，含本机服务的包无需技能也可列出。独立 MCP 不参与引用，不查询服务状态。个人组合仍走 `/skills`。
- [提交](../../src/features/runtime/sessionInput.ts)单个技能时使用 `skill`、原始名称和路径。[行内标签](ui-shell-status.md#输入反馈与文件操作)不追加到消息正文。选包使用 `mention` 和完整 `plugin://包名@来源`，显式选包不逐个附加技能正文。托管包在发送时复核，缺失、禁用或无法验证时拒绝提交。[历史编辑](timeline-status.md#输入确认与历史编辑)按新回合校验。[排队、引导](workspace-thread-status.md#排队引导与临时侧聊)不能临时打开本轮被排除的包。

- [插件目录](../../src/features/commands/PluginCatalog.tsx)默认打开「系统内置」。个人标签按插件 ID 合并安装记录和内核返回的技能，也列出其他来源插件和个人组合。点击包名查看成员，托管包通过「管理插件」检查更新或卸载。刷新时按 ID 保留详情，确认卸载后回到列表。个人包目录读取失败时，详情提供重试，重新获取记录前不展示旧服务清单或管理入口。
- 个人插件可包含技能、本机 MCP 或两者。安装和更新含服务的包必须另行确认启动。目录选择不保证进程按需启动或停止，见 [ADR-008](../decisions/ADR-008-plugin-service-consent.md)。
- [管理窗口](../../src/features/commands/PluginAssistant.tsx)根据输入开头区分直接来源与自然语言。直接来源只检查包，`询问 AI` 通过临时对话生成提案，用户确认后才能检查提议的来源或执行变更。[目录工具](../../src/features/extensions/planPluginChange.ts)每页最多返回 30 项。技能或 MCP 读取失败时仍可查询包，成员查询标明缺失类别，不向模型返回错误详情。见[操作说明](../../README.md#个人插件)和[数据传输范围](../../README.md#隐私与数据传输)。
- [宿主](../../src-tauri/src/plugin_packages/mod.rs)仅从本机目录、ZIP 或公开仓库默认分支生成私有索引。名称限 1–64 位小写字母、数字、短横线或下划线，以字母或数字开头；技能目录须与技能名相符。仅支持清单中声明的 `skills/` 和根目录 `.mcp.json`，不接入钩子、额外技能配置或外部 UI。用户原始文件不修改。最多保留 200 个个人包，单包最多 100 个技能和 8 个本机 stdio 服务。栖舟生成的索引、回执和外层目录单独核对，不计入技能包容量；预览时计入 ZIP 未显式列出的技能目录。
- [变更协调](../../src/features/extensions/pluginPackages.ts)先核对目录、原记录、来源摘要、同名与权限，再调用内核；含服务的包必须携带用户允许的内容摘要，才会生成索引。核对内核声明、刷新技能列表，涉及服务时额外核对包注册再提交副本。检查不主动探活。提交失败尝试卸掉新包或重装旧副本，不能确认恢复时显示失败。不是跨进程原子事务；如中途断电或记录损坏，先保留原数据目录并核对内核与 `xizhou-plugins` 的差异，不直接删除缓存。
- [选择规则](../../src/features/extensions/pluginPolicy.ts)仅处理宿主管理的包，按本机数据目录存储，最多 2,000 条。自动发现按包名、技能或服务标识匹配，不作语义推理。`/skills` 单项和组合均跳过当前范围禁用的包。临时线程的普通发送排除托管包，不撤销继承的历史。独立 Skill 和 MCP 不支持逐线程过滤。
- [发送前检查](../../src/features/runtime/appServerClient.ts)遇到安装记录不可读时，从内核配置识别并排除托管包，含纯服务包。选择规则损坏时保留记录、排除全部已知托管包，独立技能仍可选。无法安全核对目录时停止提交。

## 技能来源与能力边界

- [个人组合](../../src/features/extensions/pluginGroups.ts)按数据目录写入 WebView 本地存储，不随数据迁移。技能按路径、名称和所属插件匹配，缺失或关闭的不附加；MCP 只记录用户配置名称，不读运行状态，不变更启停。每目录最多 200 个组合、每组 100 个引用；读取失败或外部变更时不覆盖。

- [资源解析](../../src-tauri/src/builtin_skills.rs)依次检查资源目录下的 `_up_/bundled/skills` 和 `bundled/skills`，以目标技能存在 `SKILL.md` 为准。只有 Debug 可再回退到源码。安装不覆盖已有目录，依赖、重装与恢复见[技能说明](../../README.md#技能)。
- 独立技能装卸、更新和 `skills/changed` 通知更新 `skillsRevision`，用于刷新当前的插件或技能视图、选择器以及复核已选技能。随包技能新装后请求默认关闭；启停写入 `skills/config/write`，以 `effectiveEnabled` 为准。管理页另查内置别名，选择器仅列启用项，提交使用 Core 返回的名称与路径。
- `builtin_skill_updates` 仅在「插件 → 技能」视图检查当前数据目录下、列入随包清单的用户副本。新装和更新时在目录内记录 `.xizhou-builtin.sha256`，用相对路径和内容判定变化。没有基线且内容不同须确认；本地已修改或校验失败不提供覆盖。`update_builtin_skill` 暂存随包副本，核对数据目录和两侧指纹，备份后复核，再原位替换；失败尝试回移，恢复失败提示备份路径。断电可能中断两次移动，恢复见[技能说明](../../README.md#技能)。不修改官方系统技能或其他目录。
- [技能目录](../../src/features/commands/skillCatalog.ts)默认打开「系统内置」，先按固定顺序展示随包项，再列系统和管理员技能。「个人」列其他用户技能和项目技能。包内成员只在所属包中展示。随包副本按当前用户技能目录的直接子目录名识别，显示副本名称与说明，支持按随包名称搜索旧副本。导入成功时定位对应来源并清空搜索，失败或取消保留原筛选。项目、系统与管理员技能不提供卸载。
- [栖舟办公](../../bundled/builtin-plugins/plugins/xizhou-office/plugin.json)使用 Agent Plugins 1.0 根清单，ID 为 `xizhou-office@xizhou-builtin`。包内只有[办公协作](../../bundled/builtin-plugins/plugins/xizhou-office/skills/office/SKILL.md)。管理页在同一详情展示 `skills/list` 返回且插件 ID 与技能名均匹配的六项 `openai-primary-runtime` 技能，Excel 两项共用一个来源包。管理页与 `/skills` 共用中文名称和搜索别名。五个来源包保留原安装与权限边界，开关只写单个技能路径，不迁移文件或新增整包授权。其他来源同名技能沿用原管理规则。
- 有可选来源技能时显示 `@办公`。首次引用经确认后，[安装逻辑](../../src/features/extensions/installOffice.ts)使用[随包本地索引](../../bundled/builtin-plugins/.agents/plugins/marketplace.json)读取清单，核对身份和能力，调用 `plugin/install`，刷新技能列表。已安装的同 ID 包不会被覆盖。安装成功后校验失败且仍在同一运行环境时尝试卸载。关闭办公协作后入口只选单项，不自动启用。技能目录刷新时，办公协作或所有来源技能失效则移除草稿中的办公引用。
- 办公包引用只向模型提示本包能力，不保证模型一定读取协作指南或调用具体技能。必须指定某项时单选该技能。个人包安装器仍按原有清单与权限规则检查，随包入口不接受外部路径。
- `cs-docs` 区分安装版与源码。`project-management-docs` 侧重导航与交接；`project-doc-audit` 侧重核实已有记录，未要求修改时只读。两者均为技能指令，不改变会话权限。`local-credential-memory` 的授权边界见[凭据安全](credentials-status.md)。
- 高德支持地点分页、路线消歧、途经点、避收费及真实底图行程图，不自动核实班次、价格或房态。
- [通用生图](../../bundled/skills/image-gen/SKILL.md)：命名渠道与默认配置独立，配置不完整不借用其他组或对话密钥。仅无新默认配置且未指定渠道时兼容旧环境变量及其型号路由。普通任务直接交付 PNG，视觉检查按需使用预览，失败不自动重发。支持范围见[调用指南](../../bundled/skills/image-gen/references/cli.md)。

## MCP 配置与运行状态

- 「插件 → MCP」与 `/mcp` 浮窗共用服务器状态和配置表单。MCP 启动状态、OAuth 结果及本地 MCP 配置写入只更新 `mcpRevision`。进入 MCP 标签时读取服务器，按名称过滤。切换标签保留编辑草稿及原始版本，隐藏期间暂停自动刷新状态。取消编辑时释放原始配置快照。退出管理页或切换会话不保留未提交的表单。
- [连接表单](../../src/features/commands/McpConnectionFields.tsx)使用[配置草稿](../../src/features/extensions/mcpDraft.ts)。STDIO 编辑命令、逐项参数、固定和传递环境变量、工作目录。流式 HTTP 编辑地址、Bearer 来源、固定和引用变量的请求头。切换连接方式保留普通草稿，保存仅提交选定方式的连接字段和原有通用策略。协议版本由[内核协商](protocol-status.md)，独立配置不放宽个人插件的服务限制。
- [状态读取](../../src/features/runtime/useAgentCommands.ts)在无会话时跳过自动探测，仅显示有效配置层中的名称、用户配置和可读取的托管包服务声明。此列表可能缺少只在运行时注册的服务。手动刷新会重新加载配置并主动发现服务。已有会话在打开面板时[按需恢复订阅](workspace-thread-status.md#目录与历史)，再用 `mcpServerStatus/list` 的 `toolsAndAuthOnly` 列表，展开时才按名称和当前环境请求 `full`，不为查看列表新建会话。
- 无会话时，[服务行](../../src/features/commands/McpServerRow.tsx)展开只按名称查询。托管包声明没有环境，按服务名和完整插件 ID [匹配唯一注册](../../src/features/extensions/mcpConfig.ts)。列表已指定环境时必须同时匹配该环境。未匹配或结果含糊时提示刷新。OAuth 与资源读取沿用匹配到的 `environmentId`。
- 只以 `runtimeStatus` 判断连接。未探测的声明显示配置状态，探测无运行状态显示「状态未知」。搜索可匹配服务名和所属插件名。
- 管理页默认打开「个人」。[配置读取](../../src/features/extensions/mcpConfig.ts)复用 `config/read` 已返回的层，只为分组提取名称。「系统内置」显示 `@openai-primary-runtime` 插件注册，以及仅由有效的随包、系统或管理层声明的共享服务。项目、用户、外部插件、其他环境和来源不明确的注册在「个人」。同名时插件与环境注册独立展示，编辑操作仅绑定用户配置记录。
- `/mcp` 浮窗合并显示全部来源。工具和资源按需展开，新增或编辑时表单替换列表。浮窗表单独立滚动，底部固定保存和取消。删除需模态确认。
- MCP 启动提示：启动失败按 Thread、环境和服务器名隔离为 8 秒警告，同一可见失败不延长计时。非失败状态刷新面板并清除对应警告；Runtime 停止清理启动警告。OAuth 结果仍提供反馈。
- 安全与生命周期：Token 通过系统凭据或环境变量引用，新增/替换 MCP Token 后需在任务结束后重启 Runtime；扩展变更刷新状态，不自动中断任务。凭据写入失败不撤销已写配置，须重新编辑补充 Token；删除凭据失败保留确认框供重试。资源预览累计至 100000 字符即停止拼接，但 RPC 仍先接收完整响应。非模态命令面板不限制焦点，删除确认使用原生模态 dialog。

## 目标控制

- [计划与目标](../../src/features/composer/useComposerSubmission.ts)共用输入框。进入计划模式前先确认没有活动目标。等待期间若正文、附件、技能或模式变化，保留最新草稿并提示确认后重发。切换会话后忽略原查询的结果和错误。
- [目标启动](../../src/features/runtime/useTurnExecution.ts)复用建会话、模型和插件过滤。同步设置后由 Core 激活目标并启动首轮，不再另发 `turn/start`。提交结果未知时保留草稿，重试前核对目标与最近回合。
- 目标条显示内核回执。暂停保留当前回合，编辑目标重置用量并暂停，单改预算保留目标状态。见[隔离实测](testing-release-status.md#对话能力隔离核对)。

## 风险与验证

- 已知问题：Images 编辑与多参考图未完成真实服务验收。高德账号权限、配额与干净机器上的外部依赖也未验收。
- 下一步：核验第三方 MCP OAuth 与系统凭据写入，验证干净 Windows 的随包技能安装。
- 验证证据：2026-12-22，[输入框回归](../../src/features/app/useAppController.test.tsx)覆盖计划查询期间改文、移除附件、切换会话、重复提交与失败恢复。[工作台与插件](testing-release-status.md#工作台与插件)记录界面与选择器覆盖，[内核与技能](testing-release-status.md#内核与技能)记录真实内核的启停、查询与冷恢复。2026-12-16，隔离 Core 0.177.4 识别 Debug 六个随包技能。两项文档技能和凭证管理分别启停，刷新目录后互不影响。2026-12-15 的更新回归覆盖旧副本确认、本地修改保护、拒绝后重查、备份、失败回移和原路径替换后的启停状态保留。
