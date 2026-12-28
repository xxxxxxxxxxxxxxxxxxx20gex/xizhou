# 栖舟功能模块开发规范

栖舟负责连接智能体，插件定义业务操作。所有智能体任务都由原版 Codex 执行。

## 选择接入方式

| 开发任务 | 入口 | 生效方式 |
| --- | --- | --- |
| 增加工作台页面、挂件或独立窗口 | 本文的 UI 契约和[应用注册表](../src/pluginRegistry.tsx) | 独立开发和测试，审核后显式注册，重新构建应用 |
| 分发个人检查清单 | [个人模块格式](#个人模块格式) | 由已有控件显示本地 JSON，用户从「功能模块」导入或更新 |
| 随应用提供可在对话里引用的聚合包 | [内置聚合包接入](status/agent-capabilities-status.md#内置聚合包接入) · [栖舟办公](status/agent-capabilities-status.md#栖舟办公) | 随包分发清单和协作技能，首次引用经确认后由内核安装，来源技能保留原归属 |
| 让用户安装自己的技能包或本机服务 | [个人插件](status/agent-capabilities-status.md#个人插件) · [服务启动授权](decisions/ADR-008-plugin-service-consent.md) | 由用户确认变更，内核安装和选用。含本机 MCP 的包另需启动授权 |

参见[模块边界决策](decisions/ADR-013-workbench-modules.md)。下文的 API v1 只适用于经过审核的 UI 插件。界面代码只从编译期注册表加载，宿主不扫描目录、执行下载的脚本或在运行时安装界面代码。共享主窗口的代码具有相同的 WebView 权限，渲染错误隔离不提供安全沙箱。

## 目录与导航

- 「插件 → 功能模块」读取带 `page` 的注册项和个人清单。没有页面的窗口或挂件只按声明挂载。目录只消费 ID、标题和图标，不能从这里导入页面实现。此入口不发布 `@` 候选，也不改变包、技能和服务的开关。
- 注册顺序决定内置入口顺序。桌宠初始固定，新增模块默认只出现在目录。侧栏按固定偏好过滤，页面查找、宿主、独立窗口和保留中的编辑器使用完整注册表。固定偏好属于当前设备的客户端界面，跨会话、项目和数据目录共用。
- 重页面使用[延迟入口](#按需加载与重试)，打开时加载页面代码。普通页面退出即释放，长编辑器显式请求保留。即使任务在后台结束，也要等用户退出编辑器才释放草稿。宿主不为所有页面建立常驻缓存。

## 个人模块格式

从可直接导入的 [release-check.json](examples/release-check.json) 开始。作者只提供 UTF-8 JSON，渲染器由客户端维护。修改 `items` 后保持清单 `id`，递增 `version` 并重新导入即可更新。另建清单时请换一个 ID。

- 目前支持 `format: 1` 和 `type: "checklist"`。`version` 是正整数，独立于内置插件的 `apiVersion`。ID 以小写字母开头，只含小写字母、数字和短横线，最长 64 个字符。条目 ID 在模块内唯一，改变条目含义时应更换 ID。显示名 1–48 字符，清单 1–100 项，每项文字 1–240 字符。只接受示例中的字段，文件不超过 32 KiB。
- 个人路由以 `local:` 为前缀，不能覆盖同名内置页面。内容只渲染为文本，不提供 HTML、命令、远程链接、智能体回调或 Tauri 接口。格式扩展由宿主先实现并验证，不能由文件指定代码路径。
- 同一 ID 指向同一模块。确认时核对当前与目标名称、ID 和版本。保留一份上一版供回退，勾选记录按条目 ID 在两个版本间共享。只保留两版中仍有的条目进度。写入失败保持当前状态。移除时一并删除本机版本和进度，原文件不变。
- [模块库](../src/plugins/moduleLibrary.ts)将图钉、两版内容和勾选进度一次写入当前 WebView 的 `localStorage` 键 `xizhou.modules.v1`，与内核数据目录分开。最多 24 份清单，序列化总长上限为 131072 个 UTF-16 码元。读取失败可重试，此时仍可打开内置页面，暂停改写。保留原始 JSON 便于重新安装。

## 从一个页面开始

仓内可放在 `src/features/notes/`。仓内和独立仓库都用 `import type` 引入 `@xizhou/plugin-api`。宿主的 [tsconfig.json](../tsconfig.json) 将该名称映射到[公共类型包](../src/plugins/api)，包括独立插件 `.d.ts` 中的引用。独立仓库开发时可执行 `pnpm add -D ../xizhou/src/plugins/api`（按实际相邻路径调整）。这是私有的纯类型包，无运行时代码。

```tsx
import { Notebook } from "lucide-react";
import type { PluginPageProps, ShellPlugin } from "@xizhou/plugin-api";

function Notes({ onClose }: PluginPageProps) {
  return <section className="workspace-page" aria-label="笔记">
    <div className="workspace-page-content">
      <button type="button" onClick={onClose}>返回会话</button>
      <h2>笔记</h2>
    </div>
  </section>;
}

export const notes = {
  apiVersion: 1, id: "notes",
  page: { label: "笔记", Icon: Notebook, agent: false, Panel: Notes },
} as const satisfies ShellPlugin;
```

1. 独立包导出 ESM 和 `.d.ts`，使用 React 19、`@types/react` 19、`lucide-react` 1；把 React 和图标库作为 peer，构建排除 `react`、`react/jsx-runtime`、`lucide-react`，避免重复运行时。其他 TypeScript 工程消费声明时也要提供匹配版本的公共类型包或等效 `paths` 映射。样式随入口加载。独立测试时自行传入 `onClose` 和模拟订阅函数。
2. 应用层引入仓内入口或已构建的包（本地联调可用 `pnpm add ../notes`）。在[应用注册表](../src/pluginRegistry.tsx)导入 `notes`，将列表改为 `createPluginHost([desktopPet, notes])`。纯 UI 插件无需修改 App、事件生产者、Rust 或其他插件。正式接入须确保干净检出也能还原依赖，不提交开发机路径。
3. 在插件根目录维护 `README.md`，将链接加入[文档地图](README.md)。移除时同步移除注册、依赖、权限与导航，说明已存数据去向，不自动清空用户数据。

## 按需加载与重试

![内置 UI 插件从主窗挂载到智能体调用的路径](diagrams/plugin-host.svg)

[可编辑源图](diagrams/plugin-host.architecture.json) · [宿主实现](../src/plugins/host.tsx) · [桌宠入口](../src/features/desktopPet/DesktopPet.tsx)

| 要加载的部分 | 声明方式 | 加载和释放时机 |
| --- | --- | --- |
| 轻量主窗逻辑 | `ShellPlugin` 可直接声明 `Provider` 和 `widgets` | 主窗挂载时可用，跨页面和挂件共享状态 |
| 较重的主窗逻辑 | 类型包 1.8 起用 `DeferredPlugin`，声明 `loadMain: () => import("./Provider")`。把可选的 `Provider` 和 `widgets` 作为该模块的具名导出 | 默认主窗启动时加载。有页面且 `activateOnStartup()` 返回 `false` 时，首次打开页面才加载。激活后保留到主窗卸载或该插件重置 |
| 页面或独立窗口 | 可直接传组件。类型包 1.1 起也可用 `Panel: { load: () => import("./Notes") }` 或 `View: { load: () => import("./NotesWindow") }`，对应模块默认导出组件 | 页面挂载时加载 `Panel`。独立窗口只挂载与标签匹配的 `View`，不继承主窗的 Provider |

两种声明都使用 `apiVersion: 1`。延迟加载时，静态入口只保留必要的元数据和加载函数，避免从入口静态导入重模块。`activateOnStartup` 应同步读取偏好且无副作用。没有页面的插件始终随主窗启动。

宿主在普通重渲染时复用加载结果。传入加载函数，避免传入预先创建的 `React.lazy` 实例或缓存失败的 Promise。「重试」会重新调用失败入口的加载函数。主窗模块失败时，可从该插件的页面重试。页面或独立窗口单独失败时，仅重挂该入口，用户也可返回会话或关闭窗口。挂件失败时隐藏该挂件。

## 边界与生命周期

- [类型声明](../src/plugins/api/index.d.ts)是唯一接口定义。保留字 `main`、`conversation`、`skills` 不可作插件 ID，窗口标签保留 `main`。二者各自唯一，均以小写字母开头，仅用小写字母、数字和短横线。按注册顺序保留首个有效项，不支持的版本、无效或重复项跳过并报告。增量能力使用可选字段；破坏性变化升级 `apiVersion`，同步升级使用方和测试。
- `page` 生成可固定的目录入口，`Panel` 接收 `onClose` 和可选的 `askAgent`。`widgets.welcome` 和 `widgets.conversationDock` 分别面向欢迎页和已有对话。只声明需要的入口。页面和挂件切换时可卸载，跨视图状态放在自己的 `Provider` 内。遵循[布局契约](../DESIGN.md#built-in-plugin-surfaces)，样式限于插件自己的类名，不定位其他插件或工作台 DOM。
- 类型包 1.7 起，长时编辑器可在打开时调用 `setRetained?.(true)`，退出和卸载清理时释放（`false`）。仅切换导航时宿主保留同一页面，传入 `active=false` 并隐藏、禁用交互；回到前台再恢复。页面应停止不可见的试播，不抢焦点或接管全局快捷键。普通页面默认切走即卸载。此机制不提供跨重启持久化。
- `Provider` 必须渲染 `children`。模块顶层只声明，不启动任务。用 effect 注册并返回清理函数，取消定时器、监听与未完成请求，忽略迟到结果。支持 StrictMode 的重复挂载，停用时停止无用工作，跨窗口只传必要数据。
- 宿主隔离渲染、生命周期错误和等待加载的组件。插件自行处理异步请求、用户操作错误和加载反馈。静态模块顶层异常、阻塞主线程或全局样式污染仍会影响工作台。

## 插件对话

从类型包 1.8 起，纯本地页面声明 `page.agent: false`，宿主不传 `askAgent` 和 `renderModelPicker`。需要智能体的页面声明 `true`。API v1 省略该字段时仍接收宿主可用的回调。该字段只影响页面参数，不改变 WebView 权限。

类型包 1.5 起，主窗页面可在用户主动提交时调用 `askAgent({ prompt, instructions, tools, signal })`，返回本轮助手文本。宿主负责连接和回合生命周期，插件负责定义业务操作。未提供该能力时保留手工操作。仅可信编译期插件可用，不向主聊天、侧聊、挂件或独立窗口全局注册工具。

- 默认跟随主对话。类型包 1.6 起，页面可渲染 `renderModelPicker?.({ scope: "编排", disabled: pending })`，从当前激活渠道的已添加模型中独立选择。宿主按当前页保存选择，发送前核对模型归属，失效时要求重选。插件不读取渠道和密钥，也不向 `askAgent` 传入模型参数。选择器缺失时仍可跟随主对话。
- 提交时按当前选择创建只读临时线程，不继承主会话历史。每个客户端同时限一次插件请求；回合等待 120 秒，最多 12 次插件工具调用。协议归属和释放见[客户端状态](status/app-server-client-status.md)。
- 插件提供带业务前缀的 `PluginTool`：`name`、`description`、`inputSchema` 和同步 `call(unknown): string`。回调自行校验参数；抛出可修正的错误时宿主返回失败结果给模型。不要在回调里直接写入正式配置，先更新临时副本，成功结束且原数据未变再合并。模型文本不作为执行指令或操作成功的依据。
- 只发送任务所需数据，避免文件内容、路径和凭据。用户取消、页面卸载或原目标失效时应中止 `AbortSignal` 并丢弃迟到结果。保留页面的导航不等于取消。并发编辑时不得静默覆盖手改：能识别原目标和版本的插件可暂存候选结果并让用户选择，否则应中止。测试需要覆盖失败、撤销、跨线程隔离及释放。参考[工具定义](../src/features/desktopPet/workshop/designTools.ts)和[调用方](../src/features/desktopPet/workshop/DesignChat.tsx)。

## 工作台事件

从 `PluginProviderProps` 取 `subscribe`，例如 `useEffect(() => subscribe(["turnCompleted"], onDone), [subscribe, onDone])`。回调只收到订阅的名称，不含原始消息、会话 ID、路径或凭据。单次订阅去重。宿主在 Provider 卸载时回收未释放的订阅。插件仍应在自身停用时取消监听，并用 `AbortSignal` 或任务标识处理已开始的异步操作。回调抛错或拒绝不影响其他订阅。不要依赖所有事件都有本插件对应的配置。

类型包 1.2 起增加 `WorkspacePhase`，1.3 增加主输入区编辑事件，1.4 增加主会话工作项开始信号，注册仍用 `apiVersion: 1`。订阅包含当前阶段时会立即收到一次该阶段，后续随当前主会话状态变化更新。其余均为瞬时事件，不回放。切换到同阶段的另一个会话不保证再次通知。

| 事件 | 触发条件 |
| --- | --- |
| `working`、`waitingOnApproval`、`waitingOnUserInput`、`idle` | 持续阶段：执行、等待审批、等待回答、无活动回合；同时等待时审批优先 |
| `newConversation` | 工作台切入新对话，不代表 Core 已创建线程 |
| `typingStarted`、`typingStopped` | 主输入区开始编辑非空文本时通知一次，停输 2 秒、失焦、清空、换会话或离开对话页时结束。不发送输入内容或逐键事件，恢复草稿不触发。 |
| `messageAccepted` | 内核确认当前主会话的用户消息，不是点击发送 |
| `considering`、`producing` | 当前主会话 `item/started` 中推理、网页搜索对应前者，助手消息、命令执行、文件修改对应后者。不转发内容或增量，不保证成对，不能用来判断回合结束。 |
| `turnCompleted`、`turnFailed`、`turnInterrupted` | 当前主会话的回合结束通知，分别对应成功、失败或带错误、中断 |
| `longRunning` | 同一回合连续执行三分钟后一次；等待或切换回合重新计时 |
| `threadArchived` | 收到会话归档通知 |
| `threadDeleted` | 收到会话永久删除通知，非归档 |
| `undo` | 当前会话回退、撤回排队消息或草图撤销 |

插件不导入 App、会话控制器、Runtime 客户端或其他插件的内部模块。新事件须有实际用户场景，在工作台语义边界发布并补生产者测试；单插件动作留在插件内。

## 数据与原生能力

配置使用稳定的插件命名空间，自行校验、限制容量、迁移旧值，缺项只补默认，不重置已有偏好。不得读取或导出渠道密钥。纯 UI 无须原生权限；确需系统能力时，按[桌宠模块](../src-tauri/src/desktop_pet.rs)组织自己的 Tauri 插件及生命周期，`lib.rs` 只注册 `init()`。在 [build.rs](../src-tauri/build.rs)声明命令，按[窗口](../src-tauri/capabilities)最小授权，调用 `plugin:<原生名>|<命令>`。Rust 校验写入方和参数；新窗口只授所需命令及必要的关闭权限。

## 交付清单

- 插件自己的 `README.md` 至少说明：功能和入口、配置与默认值、所用事件与权限、数据位置与清理、限制与失败恢复、验证命令。没有的能力不必凑章节。功能变化由同一改动同步说明，独立仓库链接到与接入版本对应的文档。参考[桌宠](../src/features/desktopPet/README.md)。
- 独立测试正常操作、取消、失败恢复、旧配置和卸载清理；在宿主跑 `pnpm exec vitest run src/plugins tests/plugins` 及 `pnpm test:quality`。前者覆盖入口重试及本页示例生成声明后的严格类型检查。确保无注册拒绝，与其他插件共存时草稿、订阅和路由互不干扰。
- 遵循[界面设计与验收规范](../AGENTS.md#ui-设计规范)。有原生能力时使用 `pnpm desktop:build` 实测窗口和权限，记录未覆盖边界；浏览器模拟不代替原生验收。
