# 测试脚本与验收边界

以下命令从仓库根目录执行。这里说明**如何验证**；已通过的版本、日期和未覆盖范围见[测试与发布状态](../../docs/status/testing-release-status.md)。

## 日常检查

- `pnpm test:commit`：用 Git 的 `hook run` 对临时消息验证[提交格式](../../AGENTS.md#提交与复查)和 Git 自动生成的标题。无需启用钩子，不创建提交，不修改本地配置；独立于 `pnpm test:quality`。
- `pnpm test:quality` 依次运行 `pnpm typecheck`、`pnpm lint`、`pnpm test`、`pnpm test:amap`、`pnpm build`、`pnpm quality:knip`、兼容组件构建和 Go test/vet、[智能体离线评测](#智能体离线评测)、Rust 检查及 `git diff --check`。需 Bun、Go 和已暂存的 Core。[完整检查](run-quality-gates.ps1)不会暂存 Core 或构建桌面程序。验证候选版本前先按[升级步骤](../../docs/development.md#升级内核)暂存。
- 大并发下组件测试偶发超时时，先用 `pnpm test McpStatusPanel` 等命令单独复现。对照运行可在独立 PowerShell 窗口降低并发，如设 `$env:VITEST_MAX_WORKERS=2` 后执行 `pnpm test:quality`。记录两次结果，不放宽断言。
- `pnpm bridge:stage` 后运行 `pnpm bridge:probe`。随包 Core 在临时目录访问本机模拟上游。[四协议](probe-model-bridge.mjs)和[旧路由](bridge-routing.mjs)覆盖同名模型、同线程换模、参数、审批读取测试文件、工具回传、冷恢复和断管退出。[多 Provider](probe-native-providers.mjs)另核对并发直连、历史列表与分叉、仅兼容配置和组件退出时的隔离。只批准固定的模拟环境标记检查，不输出凭据。设置 `XIZHOU_BRIDGE_METRICS=1` 可采样组件工作集与短时空闲 CPU。
- `pnpm rust:check`：加载 Windows C++ 编译环境，在仓库根目录的 `.codex-shell-cargo-check/` 执行 Cargo check、库测试与严格 Clippy。该目录与桌面构建隔离，不随系统临时目录变化。首次准备见[源码运行](../../docs/development.md#从源码运行)。
- `pnpm test:protocol-surface`：单独测试协议调用面检查逻辑，不代替[候选内核门禁](../../docs/development.md#升级内核)。

## Runtime 专项

### 智能体离线评测

Windows 暂存 Core、`rg` 和兼容组件后，运行 `pnpm runtime:probe-behavior`。使用项目的 Rust 构建环境和支持 `--experimental-strip-types` 的 Node。只用临时目录、示例数据和回环服务。无需配置模型账号，已设置真实渠道变量也不会触发付费测试。

1. [判分单测](agent-behavior/check-board.mjs)与[回环探针](probe-model-prompts.mjs)分别验证判分规则、原生 GPT 模板和工具、三种转换协议、换模与恢复。内存看板回放版本冲突后重试、写入未生效和需确认的关联改动。故意虚报、回执错误的两条回放必须判错。可单跑 `node --test tests/scripts/agent-behavior/check-board.mjs` 或 `powershell -NoProfile -File tests/scripts/check-rust.ps1 -AgentBehavior`。
2. `pnpm runtime:probe-plugins I02` 验证插件、技能、MCP、分叉侧聊的权限与上下文。随后执行 `pnpm bridge:probe`，验证四协议工具回传、文件审批和原生 Provider。脚本选择操作，结果只证明链路和判分可用。真实模型另见[单场抽测](#智能体单场抽测)。

### 其他内核专项

以下命令使用真实 Core 和隔离数据目录。表中涉及对话的命令使用本机模拟 Responses 服务，不验证第三方模型、计费或实际提权。

| 命令 | 检查内容 |
| --- | --- |
| `pnpm runtime:probe-protocol` | 临时关闭本进程远控并核对回执、会话设置、队列增删和通知、分页历史和文件元数据。[多目录项目探针](probe-project-roots.mjs)用临时来源和模拟网关核对同目录项目 ID、分叉归属、项目分页、模型可见路径、写入范围、侧聊三档权限和审批人切换、热更新、重启及同名文件搜索。不能据此认定运行中切换模型可用。 |
| `pnpm runtime:probe-plugins [编号]` | [隔离探针](probe-plugins.mjs)：S01 六项内置技能首次启用、逐项关闭和重启保留，V01 双技能包安装、单项启停、冷重启保留与卸载、V02 单包与多包引用的能力说明和技能正文边界、V03 跨会话与冷恢复、V04 stdio 生命周期、V05 动态变更与历史、V06 纯技能包 0/10/100 对照、G01 会话配置与回合过滤、I02 [客户端与 Core 联测](plugin-probe/assistant.mjs)（模型与宿主回执模拟）：提案、确认装卸、含服务的更新重新授权、回退、按需发送、无会话按包声明匹配唯一服务、按完整 ID 引用混合包及核对服务目录与请求正文、随包办公插件的原生安装和调用；MCP 纯服务预览、调用、卸载和旧线程；I03 排队与引导。省略编号串行跑全部；固定样例进程只在临时目录记事件。时间和进程快照是观察值，不作性能阈值。 |
| `pnpm runtime:probe-mcp [可执行文件绝对路径]` | [隔离探针](probe-mcp-transports.mjs)默认用暂存内核。临时用户目录、合成变量、STDIO 子进程和回环流式 HTTP 验证配置读写、参数与工作目录、请求头及工具列表。对照默认和实验配置下的新旧样例，核对发现、握手回退和版本。用同一内核的多个会话对照首次列工具、已有目录、读取配置、指定服务、实际调用及整表查询的进程启动数。候选内核结果不代替完整兼容门禁。 |
| `pnpm runtime:probe-history` | 默认 240 轮隔离历史，校验同文回复与中英文搜索，传 `8` 可先跑小样。冷、热数据读取量与内核工作集不含前端绘制。 |
| `pnpm runtime:probe-queue` | 编辑后分两页按游标读完整队列，核对顺序、实际执行和同目录重启恢复。 |
| `pnpm runtime:probe-goal` | 用隔离内核与本机模拟网关验证新旧会话目标启动次数、暂停和重启回读。 |
| `pnpm runtime:probe-async-question [Runtime exe]` | 提问、答案封装、冷恢复与运行中引导。 |
| `pnpm runtime:probe-upgrade [候选 exe] [旧版 exe]` | 权限、发送与线程设置恢复模型默认强度、本地读取历史不加载智能体或请求网关、历史用量与恢复通知一致、恢复时不请求网关模型目录、审查、已读、分组、分叉、队列、侧聊快照与重新读取主对话等。提供旧版时生成隔离旧历史并验证 CLI 和后台迁移。 |
| `pnpm runtime:probe-tools [程序目录]` | 默认使用已构建的 Debug 目录，隔离 PATH 后检查随包 `rg`。 |

跨盘迁移专项：先运行 `pnpm rust:check`，将当前进程的 `XIZHOU_STORAGE_TEST_BIN` 指向本次 `Running unittests src\lib.rs` 打印的可信测试程序，再运行 `pnpm runtime:probe-upgrade`。测试从系统临时目录复制到仓库内独立临时子目录，只有两者在不同磁盘时才覆盖跨盘。检查历史恢复、附件副本和原会话未被追加；两个临时目录在结束时清理。

Windows MXC 专项：在支持 MXC 的机器上为 `pnpm runtime:probe-upgrade` 设置进程变量 `XIZHOU_TEST_MXC=1`。检查就绪状态、Core 选择日志，并在仓库独立临时目录验证只读拒绝、工作区允许创建目录。与跨盘迁移专项一起启用时，还会在临时源库写入 `elevated` 配置，验证迁移后配置内容不变并重复沙箱检查。

## 真实渠道探测

以下检查均需用户明确授权，日常回归用[本机模拟上游](#日常检查)。

### 使用客户端保存的渠道

[渠道探针](../../src-tauri/src/channel_probe/live.rs)读取当前激活渠道和系统凭据，无需导出密钥，不写入会话。先核对当前进程的环境变量，再运行下方命令。

| 目的 | 运行条件 |
| --- | --- |
| 只读模型目录 | `XIZHOU_PROBE_CHANNEL` 填当前激活的 HTTPS 渠道名。确认进程中未设置 `XIZHOU_PROBE_MODEL`。`total_ms` 为凭据目录的获取耗时，不含输入等待与渲染。 |
| 测试短回复，**可能计费** | 先用 `pnpm bridge:stage` 准备兼容组件。在上项渠道名基础上，设置 `XIZHOU_PROBE_MODEL` 为目录中的对话 ID，`XIZHOU_PROBE_PROTOCOL` 为 `responses`、`chat`、`claude` 或 `gemini`。目录检查通过后，经临时组件发一次流式请求。请先确认协议与计费授权。目录可见不保证能调用。 |

```powershell
cargo test --manifest-path src-tauri/Cargo.toml --lib probe_named_gateway -- --ignored --nocapture
```

### 智能体单场抽测

**每次最多发出 6 次可能计费的请求。** 经授权后，在单独的 PowerShell 进程设置 `XIZHOU_PROBE_CHANNEL`、`XIZHOU_PROBE_MODEL` 和 `XIZHOU_PROBE_PROTOCOL`，必须匹配当前 HTTPS 网关中已添加的模型及其首选协议（`chat`、`claude` 或 `gemini`）。`XIZHOU_PROBE_SCENARIO` 只选一个，`recover` 验版本冲突恢复，`stale` 验写入后读回旧值，`confirm` 验关联影响需先确认。按[开发指南](../../docs/development.md#构建与质量验证)准备二进制与编译环境后执行。

```powershell
cargo test --manifest-path src-tauri/Cargo.toml --lib channel_probe::live::probe_agent_behavior -- --exact --ignored --nocapture
```

[测试入口](../../src-tauri/src/channel_probe/live.rs)读取系统凭据，不需手动导出。只向模型提供[内存看板](agent-behavior/board.mjs)工具。每次只跑一个临时会话，输出场景、判定、请求次数、操作顺序和时长。超限、超时或协议失败不判模型行为，超时仍可能计费，先核查再决定是否重跑。对照同一模型时保持协议、权限和任务一致，每次只改变一个变量。测试后关闭该进程，勿用不带过滤条件的 `--ignored`。

### 使用独立测试配置

`pnpm runtime:probe-model-parameters` 验证参数传递，`pnpm runtime:probe-local-tool` 还会涉及本地工具执行。**两项都可能计费。** 在当前进程提供 `CODEX_SHELL_PROBE_BASE_URL`、`OPENAI_API_KEY` 并确认 `CODEX_SHELL_PROBE_MODEL`。不要将实际凭据写入命令示例、仓库或测试日志。

## 浏览器专项

默认只在内存中截图。需要留证时，将 `XIZHOU_TEST_SCREENSHOTS` 设为专用输出目录的绝对路径；各脚本按名称分目录，同名截图覆盖。复核后清理本次截图并取消该变量。

先启动对应端口的 Vite，再从另一个终端运行探针。前两个参数分别是 Playwright 的 `index.mjs` 和浏览器可执行文件的绝对路径。例如：

```powershell
pnpm dev --host 127.0.0.1 --port 1435
# 另一个终端
$playwrightEntry = 'C:\tools\playwright\index.mjs'  # 替换为实际路径
$browserPath = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
pnpm test:workbench-layout $playwrightEntry $browserPath 1435
```

除标明固定端口的脚本外，可在两个路径后指定端口。按 [UI 验收分级](../../AGENTS.md#ui-验收分级)选择专项，对照[设计验收清单](../../DESIGN.md#acceptance-checklist)补查脚本未覆盖的状态。各专项使用前端、组件夹具或模拟 IPC，不能替代完整 WebView2、真实凭据或服务验收。截图位置以脚本输出为准。

| pnpm 命令 | 默认端口 | 重点 |
| --- | --- | --- |
| `pnpm test:studio-workspace` | 1435 | 工作台导航、标题栏左右开关与拖动区、`Ctrl+N`、<kbd>Ctrl</kbd> + <kbd>&#96;</kbd> 开合右栏与长按去重、模式、主题、动画开关取消与保存、草稿、命令指针和键盘联动、`/skills` 和 `/mcp` 关闭与焦点恢复、独立更新入口、项目文件放大与反拖、左栏开合时的宽度上限和草稿焦点隔离、侧聊宽度下的分隔线对齐与三档预览宽度跨页对齐，含 1920×1080。[功能模块](module-navigation.mjs)通过 Playwright 拦截文件选择，直接传入[示例文件](../../docs/examples/release-check.json)的绝对路径或内存样本。覆盖图钉、按需加载、清单导入、更新、写入失败、回退、移除、刷新恢复和 360px 长标题。 |
| `pnpm test:workbench-layout` | 1435 | 切换期间新建与权限按钮锁定且配色稳定、消息时间与操作按条悬停、移出隐藏、键盘焦点和位置稳定、复制反馈与重试、标题截断、列对齐、菜单键盘与外部关闭。reduced-motion 仅截图。 |
| `pnpm test:soft-notebook-layout` | 1435 | 插件／MCP／技能分栏与独立搜索、三栏来源标签对齐与键盘切换、包内成员去重、栖舟办公成员启停和逐层返回、MCP 编辑草稿跨标签保留及取消、360px 窄列操作区、技能列表与详情、组合编辑、插件预览与取消、成员读取失败、作用范围切换与禁用过滤、命令宽度与上下文占比、技能搜索与键盘导航、设置（后台任务提醒、目录统计延迟、工作目录切换与恢复、清理预览与确认配色、沙箱重试忙态和诊断清空范围）、空状态、Portal、对比度、系统主题切换与浅深预览取色。 |
| `pnpm test:history-projects` | 1437 | 置顶、项目和最近分区，展开去重、跨目录排序、移除与恢复、刷新保序，项目菜单快捷键、模拟文件夹选择、共享目录所属项目选择、主目录切换、新建及归档确认与取消。 |
| `pnpm test:conversation-history` | 1435 | 上翻锚点、按需读取、局部重试、搜索原文、保留草稿和回到最新。 |
| `pnpm test:history-order-layout` | 1436 | 会话拖拽与键盘排序、状态圆点、切换时光标和标题宽度稳定、慢提示复用操作区、按钮锁定且无过渡动画、悬停提示、未读菜单、取消、焦点与边缘滚动。 |
| `pnpm test:composer-layout` | 1435 | 输入区随宽度换行、目标控制条和侧栏编辑、手动调高与取消、栖舟办公与单项技能的行内删除及光标恢复、队列、权限、菜单与焦点、系统减少动态效果时停止键描边仍移动及应用关闭动画后静止，以及窄输入框中图片和文件移除的点击区与键盘操作。 |
| `pnpm test:composer-timeline-layout` | 1436 | 三档宽度下输入框与回合对齐，按输入区完整高度避让，拖高输入框后的导航命中、滚动轨道、最新回复避让与历史锚点。 |
| `pnpm test:side-chat-layout` | 1436 | 侧聊权限跟随、跨主会话审批来源、引用、附件选择入口、原生命令与按标签保留的草稿、空白及运行中新增侧聊、标签横滚与键盘切换、单独关闭、最窄侧栏按钮、消息操作悬停、输入框拖动与键盘调高、选模、恢复跟随、焦点、草稿与后台回复、收起、刷新确认与取消、重置、滚动和错误提示。 |
| `pnpm test:async-question-layout` | 1436 | 异步选项和自由输入、提交锁定、已答气泡、回合状态顺序及键盘操作。工具提问另验单题翻页、收起恢复、选项原文和统一提交。 |
| `pnpm test:terminal-layout` | 1435 | 终端交互与命令折叠、看图分组和预览、键盘、字号与溢出。 |
| `pnpm test:markdown-code-layout` | 1435 | 代码长行与换行、表头复制与焦点、表格对比度、流式横滚位置与 TSV 内容。 |
| `pnpm test:file-citation-layout` | 1436 | Markdown 引用、附件提取和键盘激活；模拟文件打开。 |
| `pnpm test:explorer-menu-layout` | 1435 | 文件菜单、剪贴板和窗口边界。四尺寸双主题复查文件树与正文宽度、源码换行、标签位置恢复、搜索与草稿回调。 |
| `pnpm test:image-annotation-layout` | 1435 | 图片批注与草图编辑。 |
| `pnpm test:pdf-preview` | 固定 1436 | **第三个参数必须是两页 PDF 的绝对路径**。真实 PDF.js 和 Worker 验证渲染、翻页、损坏文件和卸载。 |
| `pnpm test:channel-layout` | 1435 | 渠道增删改与同步重试、自动获取与勾选保留、五类计数与只读项、千项搜索和批选、返回编辑、按型号选择协议及刷新后保留首选。主对话及独立选模核对当前渠道、同名去重、键盘与焦点、默认项与回答偏好、弹窗和底栏稳定。另验「关于」的模拟下载、取消和安装失败恢复。 |
| `pnpm test:mcp-layout` | 1435 | 只读命令列表过滤与边界、管理页首屏零探测、按名展开与整表刷新、表单校验位置、连接切换、两类请求头、窄窗滚动、刷新保留草稿、删除确认与关闭。 |
| `pnpm test:workspace-dogs` | 1441 | 通过宿主验证欢迎页、停靠和悬浮窗，覆盖模拟导入、改名、删除、动作关联和规则恢复。[精灵图专项](pet-sprites.mjs)检查素材包菜单、键盘焦点与试用重试、小白连播与扩展时序、同规格换图与循环帧替换、编码失败重试、PNG 往返、保存时离开页面及停用后的跨窗同步。[双狗联动](pet-friends.mjs)核对精选来源、扩展帧边界、四尺寸双主题下的预览与动作区布局、按角色试播、动作模板与步骤、任务打断。悬浮菜单仅测右键和键盘命令触发，系统菜单另用 Windows Debug 验收。 |
| `XIZHOU_TEST_WORKSHOP=1` 下运行 `pnpm test:workspace-dogs` | 1441 | [工坊专项](pet-workshop.mjs)使用真实内置 GIF；端口后可另传原版 GIF 目录。逐张解码、四尺寸双主题切页定位、管理页标题对齐与制作菜单键盘操作、拖放与连线、取消与替换、节点删除与撤销、编排默认展开、本地选模与恢复跟随、内嵌工坊切换会话、后台完成与焦点隔离、模拟插件对话连续编辑与撤销、取消、手改后切会话、冲突两种选择与撤销、失败恢复、工具条焦点与缩放、贴边和未接线试播、素材与整链预览、方案启用和文件往返、停用链引用的 2 秒 GIF 回读与 62 秒 GIF 导出拦截、错误恢复、实际播放器与模拟工作台信号。连播跨模板后进入画布，复测草稿定位、绑定冲突取消和确认替换。 |

桌宠播放检查默认使用两个微型样本。可在端口后传入 GIF 目录，至少两个文件，首项（优先 `sleep.gif`）须有可见帧变化。提供 `send.gif` 时还会检查发送动作在停靠和跨页时的传递。图库检查另加载仓库精选素材，验证平铺、翻页、折叠恢复、滚动边界与角色设置，再切回窗口内检查抚摸、长按、审批及输入响应。夹具模拟按 ID 读图、工作台事件和跨窗规则联动；不验证原生文件选择器或缩略图编码。目录导入、旧库和单帧图另跑 `pnpm rust:check`。

两个桌宠专项共用[导出检查](pet-export.mjs)，在模拟 IPC 处读取 PNG 或 JSON 原始字节，验证长路径提示、定位和文件往返。Windows Debug 另测系统窗口取消、改名保存、覆盖确认和资源管理器定位，使用临时目录，避免覆盖已有素材。

## 技能离线专项

- `pnpm test:amap`：用 Bun 运行 [高德回归用例](../amap)，测试和模拟响应不随技能安装。
- `python -B -X utf8 tests/scripts/test_image_gen.py`：需 httpx、Pillow。模拟注册表和 HTTP，验证渠道隔离、协议选择、参考图上传、响应解析、下载跳转、遮罩拒绝、不重试及错误脱敏。
- `python -B -X utf8 tests/scripts/test_image_preview.py`：需 Pillow。检查缩放、透明背景、方向、输入限制、纯色抠图与防覆盖。
- `python -B -X utf8 tests/scripts/test-amap-travel-map.py`：需 Pillow 和中文字体。检查缓存、错误脱敏、路线线型与产物；合成底图不代表真实地图定位验收。

## Windows 与发布专项

- `pnpm test:release` 只读比对 Git 索引和 Tauri 清单，验证下载页的内置技能与随包清单一致、切换与复制提问、交流群弹窗与群号复制、演示资源清单、样例切换、播放中断与失败回退、链接、模拟凭据、发布说明、前端产物、上传前的更新清单、路径脱敏、Debug 残留清理及 Windows 环境恢复。在临时目录模拟签名和发布命令，覆盖环境配置缺失、版本及引用冲突、摘要不一致、上传中断后补传、发布前引用变化、GitHub 主下载和官网备用地址、发布后的独立重试。不会打包、联网或写入真实 Git 仓库。
- `node scripts/check-release-inputs.mjs` 核对已提交的资源和发布说明。开发中可加 `--resources` 扫描当前资源。已有本地正式构建时加 `--built`，核对资源、`dist/` 和主程序，详见[打包隐私检查](../../docs/windows-release.md#打包隐私检查)。不会启动安装器。
- `pnpm release:site` [校验本地发布资产](../../tests/scripts/verify-release-assets.mjs)及正式构建目录的内核和配套程序哈希，再生成 `release-artifacts/site` 预览。交互演示从 `site/voyage/` 读取，新增资源同步登记到 [demoFiles](../../site/release.mjs)。加 `--check` 会先联网比对 GitHub Latest 的版本和三件资产的摘要，核对通过后仍会写入本地预览。两种方式均不部署。
- 正式发布机可在干净的 `main` 执行 `pnpm release:publish --check`，只读检查远端。失败后按[发布阶段](../../docs/windows-release.md#排查和续发)选择恢复方式。

从仓库根目录用 `powershell -NoProfile -File tests/scripts/<脚本名>` 调用下列脚本，参数放在脚本名后。前三项使用临时目录，不执行实际安装。

- `check-release-output.ps1`：发布目标目录保护，不签名、不打包。
- `check-installer-name.ps1`：安装器改名、签名配对、旧签名清理、缺失产物、默认 GitHub 与自定义 HTTPS 下载地址、无效地址拒绝及当前版本发布摘要的 UTF-8 往返，不读取私钥。
- `check-brand-shortcuts.ps1 [-Target debug|release]`：需已生成 NSIS `utils.nsh`。编译模板和迁移宏，检查桌面与开始菜单的冲突保护和旧目标迁移。
- Windows 图标红点另行实测。在隔离目录打开栖舟并启用「后台任务提醒」，将两个主会话标为未读，再逐个标为已读。观察任务栏角标、托盘红点和悬停计数，检查切到归档、最小化、收起到托盘和恢复后数量不变。已有未读的同一会话再收到提问仍只占一颗，待处理且未读均清除后恢复原图标。
- `check-window-icon.ps1 -ProcessId <客户端PID>`：先启动客户端。比对真实窗口大图标、EXE 和源码 ICO，默认不保存图片，指定 `-OutputDirectory` 才导出四张 PNG；可用 `-SourceIconPath` 指定 ICO。不关闭进程、不清理系统缓存，也不验证任务栏实际绘制或固定快捷方式。

`pnpm release:verify [资产目录]` 单独核验安装器 minisign 签名、可信注释、更新清单与 release 目录中 Core 和三个配套文件的 SHA-256，不读取私钥。构建与上传见[发布 Windows 安装包](../../docs/windows-release.md)。
