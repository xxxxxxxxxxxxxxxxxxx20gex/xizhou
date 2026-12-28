# 桌面 UI 壳状态

- 模块职责：提供 Windows 三栏工作台、设置面板、主题与系统窗口交互；视觉契约以 [DESIGN.md](../../DESIGN.md) 为准。
- 当前状态：左栏为新建对话、插件、已固定模块和历史列表，中间展示主对话或所选功能页。右栏默认收起，打开后可查看项目文件或只读侧聊。[布局断点](../../DESIGN.md#responsive-behavior)决定并排显示还是覆盖显示。切换会话、返回与关闭的区别见[侧聊生命周期](side-chat-status.md)。
- 最近变更：项目文件按面板宽度切换阅读与目录布局，全宽时可从会话标题返回并保留文件标签。
- 当前接口：`App`、`WindowTitleBar`、`ContextMenuPolicy`、`ContextMenu`、`moveMenuFocus`、`PreferencesPanel`、`useResizablePanels`、`SidebarFooter`、`WorkspaceExplorer`、`SideChatPanel`、`TransientNotice`；Rust 原生窗口入口为 `window_layout` 与 Windows 专用 `window_icon`。
- 最后更新：2026-12-29

## 内置 UI 插件与桌宠

- 左栏「插件」中的插件包、MCP、技能和功能模块各自保留[来源标签](../../src/features/commands/CatalogTabs.tsx)与搜索词，支持方向键、Home 和 End 切换。点[栖舟办公](agent-capabilities-status.md#技能来源与能力边界)查看成员，Esc 逐层返回并恢复焦点。服务表单与刷新规则见[MCP 服务](mcp-status.md)。
- [模块目录](../../src/plugins/useWorkbenchModules.ts)从已注册页面和本地清单派生。仅侧栏按固定偏好过滤。重页面首次打开才加载。[个人模块](../plugin-development.md#个人模块格式)复用宿主的加载、错误隔离和重试，不接收智能体回调。菜单和版本操作见[使用指南](../user-guide.md#功能模块)。
- [管理页](../../src/features/commands/SkillManagementPage.tsx)只在 MCP 表单编辑或保存时保留隐藏页。切换会话直接释放旧表单，避免隐藏页重读新会话配置。清单和图钉只存于当前 WebView，清空站点数据会丢失进度。见[回归覆盖](../verification/extensions.md#功能模块与导航)。
- 主窗按插件声明加载状态与挂件，桌宠已关闭时延后到首次打开管理页。
- [应用注册表](../../src/pluginRegistry.tsx)将可信编译期模块按序传给[插件宿主](../../src/plugins/host.tsx)，[工作台](../../src/features/app/AgentPluginPage.tsx)负责提供模型选择与智能体调用。宿主不依赖具体插件或模型页面。主工作台和各插件平级，页面及挂件通过 Portal 挂载。主窗模块与独立窗口分别加载。宿主在 Provider 卸载时清理剩余订阅，纯本地页面可声明不接收智能体和模型选择回调。注册冲突跳过后项，页面与独立窗口出错可重试，失败挂件隐藏。共享 WebView 不是安全沙箱。
- [开发规范](../plugin-development.md)约定版本、挂载点、事件和原生权限。当前正式插件为[桌宠](../../src/features/desktopPet/README.md)；双插件夹具仅在测试中使用。
- 宿主支持插件在切换会话时保留编辑页，隐藏期间不接收输入，显式退出解除保留。插件负责暂停预览和处理在途任务。桌宠的[编排与播放](../../src/features/desktopPet/README.md#维护与验证)、[验收边界](../verification/desktop-pet.md)由插件维护。

## 窗口与设置

### 窗口、托盘与图标

- 默认窗口：启动最大化；标题栏还原按钮和双击共用 `toggle_window_maximized`，按当前显示器工作区宽、高的 85% 居中。最小外框为 900×640 逻辑像素，换算 DPI 并受工作区上限约束。普通窗口跨显示器、DPI 或工作区变化时只校正不再适配的边界，最大化／最小化时暂缓；不保存退出位置和大小。原生拖拽／快捷键还原沿用 Windows 保存位置。自绘标题栏不保证 Windows 11 Snap Layout 悬停菜单。
- [标题栏](../../src/features/window/WindowTitleBar.css)的侧栏开关独立于窗口拖动区，展开和隐藏时保持位置。对话标题和模块标题从内容区左侧开始。
- [系统托盘](../../src-tauri/src/window_tray.rs)仅拦截主窗 `CloseRequested`。关闭时查不到托盘图标或隐藏失败则最小化；最小化按钮始终使用任务栏。托盘左键、「显示栖舟」、桌宠菜单与[再次启动](../../src-tauri/src/single_instance.rs)共用恢复逻辑。Windows 登录会话内 Debug 和正式版各保留一个实例，不区分数据目录。托盘「退出栖舟」与 Shift 点击 × 共用[退出保护](runtime-status.md)。
- 收起托盘时同步设置 [WebView2 可见性](https://learn.microsoft.com/en-us/microsoft-edge/webview2/reference/win32/icorewebview2controller#get_isvisible)。支持 `ICoreWebView2_19` 时把内存目标调为 `LOW`，恢复时切回 `NORMAL`。不挂起脚本或停止内核，回收量由系统决定。
- Windows 名称：产品名、文件描述和发布者为“栖舟”。安装路径、旧注册键与快捷方式归属见[安装兼容说明](../../src-tauri/installer/README.md)。从 v0.4.0 起，普通安装创建快捷方式时也会检查同名冲突。
- 标题栏与浏览器标签共用[栖舟双弧 SVG](../../assets/branding/xizhou-app-icon.svg)，上弧为青蓝色，倒影为蓝紫色。主程序、安装器与卸载器使用派生 ICO。任务栏基础图标取自 EXE，托盘空闲时沿用 Tauri 默认窗口图标，快捷方式指向主程序。[图标规范](../../DESIGN.md#product-mark)约定生成方式；`build.rs` 跟踪图标资源，不修改系统图标缓存或固定快捷方式。

### 设置与偏好

- [侧栏设置按钮](../../src/features/app/SidebarFooter.tsx)打开个性化。个性化与外观共用保存按钮，模型渠道、运行环境、诊断和关于各自执行操作。主设置和高级设置都支持焦点循环与 Escape。
- 个性化、外观和渠道保存期间暂停切页和关闭设置。偏好保存失败保留草稿，错误显示在固定底栏，切换分类后清除；成功只关闭发起保存的窗口。
- 「个性化」提供[智能命名](workspace-thread-status.md#目录与历史)开关，提示额外模型调用可能计费。`smartTitles` 缺省为开启，随偏好保存，新主会话创建时读取。
- Studio Notebook 新配置默认浅色，保留已有偏好。主界面与右键 Portal 共用主题并可跟随系统。`contentWidth` 与主题共用本地个性化设置，顶栏和设置页分别更新自己的字段。缺失或未知档位按标准显示；独立侧聊、文件预览和对话框不继承主栏宽度。宽度保存失败保留原档，菜单内可重试；菜单已收起时在按钮下方短暂提示，不抢焦点。
- `uiAnimations` 与主题相互独立，旧偏好缺少该字段时按开启处理。关闭后统一停用界面动画和过渡，停止键描边和处理圆点保持静态，计时、桌宠媒体及主题跟随系统不变。见[动效契约](../../DESIGN.md#focus-and-motion)。

### 渠道与运行环境

- 渠道管理用单选行激活渠道，名称只在管理页展示。选模页收起连接字段，列表独立滚动，底栏可返回编辑或保存。Esc 优先清空模型搜索，之后依次返回编辑、渠道列表，最后关闭设置。离开模型渠道设置会丢弃未保存的编辑。保存、重启和失败恢复见[模型配置](model-config-status.md#保存与切换)。
- 「数据存储」提供仅切换、校验复制后切换和恢复默认。任务或沙箱配置期间禁用切换。下方的普通对话工作目录可独立更换，原目录不可用时也能操作。两项的隔离与迁移见[运行环境](runtime-status.md#启动与目录)。
- 沙箱配置：已就绪时隐藏管理员配置入口和旧错误；未配置或需要更新时才显示入口。提交后禁止重复操作，以 Runtime 完成通知为准，关闭设置不丢进度。失败时提供重试和可展开的错误详情；状态查询失败显示“未确认”。

### 检查与下载更新

[Tauri Updater](../../src-tauri/tauri.conf.json) 从 GitHub Releases 获取清单和安装包。失败时可重试，也可按[使用指南](../user-guide.md#下载-windows-安装包)手动下载安装。

- 发现新版本时，设置旁出现下载按钮。点击打开「关于」并发起下载，下载中显示进度环，就绪或失败后点击只查看详情。进度单独订阅，不触发工作台逐帧更新。
- [更新控制器](../../src/features/preferences/useUpdateNotice.ts)随主窗口运行。默认自动检查，自动下载默认关闭。同一版本按上次发起检查的时间安排下一次，间隔一小时，启动后至少等待 20 秒。手动检查和失败也重新计时。关闭检查或窗口隐藏时撤销定时器，恢复后若已到期只补查一次。手动检查只展示结果。下载前重新检查，目标版本变化需重新确认。安装只由用户点击触发，核对主会话、侧聊、插件任务、待发队列与沙箱，期间暂停提交，失败后恢复并显示错误。

## 后台任务提醒

![主会话状态、图标红点、Windows 通知与返回原窗口的条件](../diagrams/task-return.svg)

- [主会话事件](../../src/features/runtime/useAgentSession.ts)保留应用内待办和内核未读回执。审批、待回答优先于排队与运行。只暂存最近 128 个失败或待答状态。完成与停止清除这些状态，正常历史只根据未读回执显示蓝色圆环。系统完成通知独立判断。
- 主标题和活跃历史共用[会话圆点](../../src/features/threads/ThreadIndicator.tsx)，悬停显示状态及待发数，未读使用蓝色圆环。[图标红点](../../src/features/window/useTaskbarBadge.ts)复用这份状态，按已加载的活跃主会话和当前打开的会话去重，排除隐藏项目。未读、待审批、待回答均计入，单纯排队或执行不计入。无额外历史扫描，关闭偏好、断开或归零立即清除。
- [主窗命令](../../src-tauri/src/window_icon.rs) `set_taskbar_badge` 只接收数量。托盘从标志正上方顺时针增加。Windows 控制固定任务栏按钮的角标区域，首颗从区域上沿靠近主图标中线的一侧开始，沿右侧留白顺时针增加。两处最多显示 12 颗，悬停托盘显示准确计数。计数下降或归零时立即同步，增加时合并 300 毫秒。
- [恢复主窗](../../src-tauri/src/window_tray.rs)时的 `taskbar-restore` 同时触发[已读检查](workspace-thread-status.md#目录与历史)和角标重绘，即使 WebView2 没有再发聚焦事件或计数已为零。点击通知成功后返回活跃列表并定位到目标会话最新内容。收起窗口不会批量清除其他会话的未读或待办。
- [提醒调度](../../src/features/runtime/taskReminders.ts)仅在主窗后台、偏好开启时提交事件分类和随机标识。最终结果延迟 1.2 秒合并，工具进度、重试、停止和自动续答不逐步通知。最多暂存 64 个待确认结果和 512 个去重键。
- [Windows 通知](../../src-tauri/src/task_notifications.rs)检查主窗口与系统权限，使用应用现有标识，静音且无正文、路径、命令或凭据。系统拒绝时仍可从应用内处理。个性化中的 `taskNotifications` 缺省开启，系统未允许时提供「打开系统设置」。
- 免安装运行可能缺少[开始菜单快捷方式](../../src-tauri/installer/brand-migration.nsh)。Windows 允许发送且应用标识未注册时，在当前用户的 `Software\Classes\AppUserModelId` 下用同一标识临时登记显示名，注册表配置单元卸载时清除。已有注册和通知权限保持原样。登记失败仍尝试通过原标识投递。
- [点击返回](../../src/features/app/useTaskReturn.ts)只支持仍在运行的实例。最多 32 个通知，15 分钟过期。只消费一次，先核对当前目录、会话和可见性，成功后复用原窗口，已处理请求只看最新状态。关闭提醒或连接停止时清除映射。不会自动答复或批准。原生未验项见[专项核对](testing-release-status.md#对话能力隔离核对)。

## 输入、反馈与文件操作

### 引用与附件

- [主对话候选](../../src/features/composer/ComposerMentionMenu.tsx)点击「栖舟办公」或按 Enter、Tab 引用原生包。首次安装需确认，返回保留草稿，失败可重试。点右侧箭头或按 → 选单项，按 ← 返回。
- `@` 选中的插件或技能替换草稿末尾的查询词，`/skills` 选择的技能放在段首。[行内引用](../../src/features/composer/ComposerInput.tsx)可整项删除，移除最后一项后恢复普通文本框和光标位置。重新编辑时引用放在段首，按完整插件 ID 恢复内置包显示名，其余使用原生名称。协议不保存显示名或草稿位置。
- 主对话 `@` 首项和输入框 `Ctrl+U` 打开附件菜单。`+` 中直接选择文件或文件夹。[附件菜单](../../src/features/composer/ComposerAddMenu.tsx)选取成功才清除末尾单独的 `@`，取消保留原文。选择器明确返回的目录按路径引用，不按后缀识别成图片。草稿中的文件夹可定位到资源管理器。目录标记仅用于界面，提交沿用原有附件路径格式。
- 主对话在草稿末尾识别 `@`，可紧跟中文或空白。鼠标和方向键共用高亮项，Enter 或 Tab 选择，Esc 关闭并保留文字。候选来源见[扩展能力](agent-capabilities-status.md)。

### 输入框与窗口布局

- 切换会话时，[临时锁定](../../src/shared/threadButtonState.ts)的新建对话、项目、权限和侧聊按钮保留原配色，业务禁用仍置灰。主会话和右侧面板同帧切换。
- 任务运行且有草稿时，点击停止键左侧的时钟箭头或按 Enter 排队。悬停箭头或聚焦后按上下键可在输入框上方选择排队或立即引导。方向键跳过禁用项，Escape 或外部点击关闭。
- 失败队列项可恢复编辑或丢弃本地副本，不提供引导。继续发送仅统计原生队列和正在提交的消息。
- 已建会话的[上下文控件](../../src/features/threads/ContextUsageControl.tsx)显示当前用量占窗口上限的百分比，悬停或键盘聚焦可查看具体数值和会话累计。[打开历史](workspace-thread-status.md#打开与订阅)后若窗口未知，保留已知计数，百分比显示「—」。完全没有记录时显示「暂无用量记录」。空闲时点击可请求压缩，运行中与请求未完成时仅可查看。
- [useComposerSubmission](../../src/features/composer/useComposerSubmission.ts) 协调输入、引导、斜杠命令与编辑，`useComposerDraft` 管理草稿版本。
- 功能首页、项目文件和侧聊在窗口内分别记住宽度。[文件阅读布局](../../DESIGN.md#project-file-reader)按面板实际宽度切换，标签、返回和释放规则见[项目文件](workspace-thread-status.md#项目文件与工作台事件)。侧聊的快捷键、焦点与标签切换见[侧聊交互](side-chat-status.md#标签与释放)。
- 三栏并排时主对话至少保留 440 px。右栏被窗口挤窄后，左分隔线仍能从当前位置双向拖动或用方向键每次移动 16 px。调左栏不覆盖右栏的偏好宽度。
- 新建对话：`Ctrl+N` 与侧栏操作共用工作台入口。切换会话、提交和对话框打开时不触发，忽略按键重复和输入法组字。已有会话的草稿按[会话归属](workspace-thread-status.md#目录与历史)保留。
- 输入区：目标和队列为 Composer 上方独立无框行；提示关闭、目标清除、队列操作复用紧凑图标按钮。主输入框在支持 `field-sizing` 的 WebView2 中随内容和列宽自动调整，旧版按输入测高。右上手柄和方向键可指定 64–320px 的高度，清空草稿后恢复自动调整。Escape 取消拖动并还原原先的高度模式。编辑历史消息直接显示原文。叠放布局和导航避让见 [时间线](timeline-status.md)，队列及提交生命周期见 [项目与线程](workspace-thread-status.md)。

### 提示与文件操作

- 提示规则：普通信息／弃用提示 5 秒，一般警告 8 秒，安全提示持续到关闭或解除；普通重复提示刷新计时，MCP 同一可见启动失败不延长计时。沙箱准备完成清理旧提示，设置入口使用管理员模式。MCP 启动提示与模型安全缓冲的具体生命周期分别由 [MCP 服务](mcp-status.md#配置与反馈) 和 [客户端](app-server-client-status.md) 维护。
- 右键策略：只覆盖应用 DOM，不接管 iframe 文档查看器；编辑区提供选择／复制／粘贴，选中正文提供复制，文件树使用专用菜单。带本地路径的回复链接、资源和文件变更支持复制绝对路径，相对路径基于会话项目解析。粘贴在点击时读取剪贴板，拒绝时提示 Ctrl+V，不覆盖草稿；复制降级临时文本框通过 finally 释放并恢复焦点。
- 草图：共享图片预览支持本地图片编辑和 `/绘图` 空白画布，纯黑工作面、顶部浮动工具胶囊、左侧笔触粗细轨道和底部色板。支持添加／粘贴图片、画笔、直线、矩形、橡皮擦、颜色、大小、撤销／重做；取消指针恢复绘制前状态，保留最近 30 步。保存通过 Tauri `save_pasted_image` 生成独立 PNG 并附加到草稿，不自动发送；失败显示错误。托管 `fileId` 只读；空白画布取消关闭整个窗口，从已有图片进入则返回预览。

## 风险与验证

- 已知问题：文件／会话完整键盘导航、队列与侧聊状态播报仍不完整；会话重命名使用系统 `window.prompt`。
- 下一步：补齐上述键盘与播报边界；验收真实 WebView2 手写触控、长期动画性能和跨实体显示器行为，不将浏览器夹具结果视作完整桌面验收。
- 验证证据：[输入、历史与预览](../verification/conversation.md)、[窗口与设置](../verification/desktop.md)及[插件管理](../verification/extensions.md)分别记录浏览器和桌面端的覆盖范围。
