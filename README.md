<p align="center">
  <img src="https://cdn.jsdelivr.net/gh/xxxxxxxxxxxxxxxxxxx20gex/xizhou@3d9cb8f90925802914e0b00db93068b0354ffd70/assets/branding/xizhou-app-icon.svg" alt="" width="68" height="68">
</p>

<h1 align="center">栖舟 · xizhou</h1>

<p align="center">
  <strong>原版 Codex 内核驱动的 Windows AI 工作台</strong><br>
  接入常用模型，在一个窗口里读项目、改代码、跑测试、检查结果。
</p>

<p align="center">
  <strong><a href="https://github.com/xxxxxxxxxxxxxxxxxxx20gex/xizhou/releases/latest">GitHub 下载 Windows x64</a></strong> ·
  <a href="https://xizhou.doublell.online/#backup">官网备用下载</a><br>
  <a href="#快速开始">快速开始</a> ·
  <a href="#使用场景">使用场景</a> ·
  <a href="#技术架构">技术架构</a> ·
  <a href="#技术栈">技术栈</a>
</p>

<a href="docs/assets/tour.mp4?raw=true">
  <picture>
    <source media="(prefers-reduced-motion: no-preference)" type="image/webp" srcset="https://cdn.jsdelivr.net/gh/xxxxxxxxxxxxxxxxxxx20gex/xizhou@3d9cb8f90925802914e0b00db93068b0354ffd70/docs/assets/tour.webp">
    <img alt="栖舟工作台演示 · 点击查看完整视频" src="https://cdn.jsdelivr.net/gh/xxxxxxxxxxxxxxxxxxx20gex/xizhou@3d9cb8f90925802914e0b00db93068b0354ffd70/docs/assets/tour-cover.jpg" width="100%">
  </picture>
</a>

<p align="center">
  <a href="docs/assets/tour.mp4?raw=true">21 秒完整演示</a> · <a href="docs/assets/tour-cover.jpg">静态封面</a> · <a href="docs/user-guide.md#从一张草图到一次改动">分步看图</a>　使用示例项目和模拟回复
</p>

## 快速开始

准备一台 Windows x64 电脑和模型服务商提供的 API Key。安装包已包含 Codex 内核，无需登录 ChatGPT。模型请求可能产生费用。

1. **安装栖舟**　在 [GitHub Releases](https://github.com/xxxxxxxxxxxxxxxxxxx20gex/xizhou/releases/latest) 下载 `x64-setup.exe` 结尾的安装包，按向导安装。下载慢时可用[官网备用下载](https://xizhou.doublell.online/#backup)。
2. <a name="配置-gpt--deepseek"></a>**配置渠道**　打开「设置 → 模型渠道」，编辑已有渠道或点「新增渠道」。选择云驿、OpenAI 或 DeepSeek 预设，也可填写中转站地址。输入自己的 API Key。
3. **选择模型**　若列表未打开，点「获取模型」或「选择模型」。勾选常用模型，用星标指定默认项。点「保存渠道」，回到列表选中渠道左侧的圆圈。没有模型目录时可[手动添加模型 ID][channel-guide]。
4. <a name="创建第一条对话"></a>**打开项目**　按 `Ctrl+N` 新建对话，选择项目文件夹，在输入框下方选择模型和权限。

**第一次建议选「只读」。** 启动时默认「完全访问」，AI 可读写本机文件并联网，无需逐次批准。选好权限后，可以这样问。

```text
帮我读懂这个项目，先不要修改文件。
程序入口在哪里？怎么启动和运行测试？
请给出对应的文件路径和命令。
```

需要改代码时，切到「工作区写入」，说明要改什么、需要跑哪些测试。完成后展开「文件变更」检查改动，查看测试输出。

## 使用场景

| [在截图上圈出改动](docs/user-guide.md#从一张草图到一次改动) | [让桌宠跟随任务](docs/user-guide.md#可选桌宠) |
| --- | --- |
| [![查看文件变更和海报原图][file-preview]](docs/assets/file-preview.webp) | [![查看桌宠工坊原图][workshop]](docs/assets/workshop.webp) |
| 选用支持图片的模型。打开截图，点「编辑草图」圈出天空，写下「加几只海鸟，保留落日和小船」。改完打开文件看效果。 | 在工坊拖动节点，让小狗在执行时敲键盘、等你确认时抬头。还可以导入自己的 GIF，或让 AI 编排动作。 |

- **切换模型**　新对话从激活渠道选模型，已有对话保留原协议。原生 Responses 对话在原渠道内换模。换站或换协议，建议[先选渠道再新建对话](docs/user-guide.md#配置-gpt--deepseek)。
- **并行处理任务**　切换项目时，原任务继续运行。按 `Ctrl+Alt+S` 打开[侧聊](docs/user-guide.md#使用临时侧聊)，单独讨论细节。侧聊跟随主对话权限，可在授权范围内修改项目文件。
- **调用插件与技能**　输入 `@` 搜索文件、文件夹、插件或技能。启用内置「栖舟文档」后，输入 `@cs-docs` 可询问使用方法。有办公技能时，用 `@办公` [引用整个插件](docs/user-guide.md#管理扩展)。通过 [MCP](docs/user-guide.md#mcp-服务器) 可连接外部工具。

## 技术架构

一次任务从 React 工作台发出，经 Tauri 宿主送到本机的 `codex app-server`。原版 Codex 内核管理会话、调用工具、处理审批。命令输出和文件变更沿原路径回到工作台。

[![从栖舟工作台到 Codex 内核，再到本机工具和模型服务的请求与返回路径][workbench]](docs/diagrams/workbench.svg)

- **原生直连**　只要新对话使用 Responses，Codex 就直接请求所选渠道。保存多个中转站也能并行直连，同名模型各用各的密钥。
- **按需转换**　选择 Chat Completions、Anthropic Messages 或 Gemini 时，栖舟按需启动本机转换组件。部分旧会话仍通过原路径恢复。失败不会自动换站。[查看协议支持范围](docs/model-protocols.md)

渠道密钥保存在 Windows 凭据管理器。会话与官方 Codex 分开存放。执行任务时，选定的服务商可能收到相关文件内容与工具输出。[了解数据传输范围](docs/user-guide.md#隐私与数据传输)

## 技术栈

| 模块与源码 | 主要技术 | 职责 |
| --- | --- | --- |
| [工作台](src/App.tsx) | React 19、TypeScript、Vite | 项目与会话、消息流、草图和文件预览 |
| [桌面宿主](src-tauri/src/lib.rs) | Tauri 2、Rust、WebView2 | 管理本地进程、凭据、托盘通知与更新 |
| [内核通信](src/features/runtime/appServerClient.ts) | Codex app-server v2、JSON-RPC、stdio | 发送任务、接收事件、响应审批请求 |
| [模型适配](bridge/) | Go、CLIProxyAPI SDK | 按需转换协议和流式响应，处理旧版路由历史 |
| [功能模块与插件宿主](docs/plugin-development.md) | React、TypeScript | 按需加载内置页面、连接智能体，支持侧栏固定与[本地清单](docs/user-guide.md#功能模块) |
| [桌宠工坊](src/features/desktopPet/workshop/) | React Flow、GIF、精灵图 | 编辑动作节点、绑定工作台事件、预览播放 |
| [自动化测试](tests/scripts/README.md) | Vitest、Testing Library、Cargo、go test | 检查交互、桌面功能和多协议请求 |

<details>
<summary>项目结构 · 展开查看 Archify 3D 前端依赖图</summary>

<a name="项目结构"></a>

[![栖舟前端模块的 3D 依赖图，点击查看动图][atlas]](docs/assets/workbench-atlas.webp)

光点代表前端文件，连线表示依赖关系，高度表示依赖层级。[查看动图](docs/assets/workbench-atlas.webp) · [静态大图](docs/assets/workbench-atlas-still.webp) · [更多架构图](docs/README.md#架构图)

</details>

## 文档与开发

- [v0.8.0 正式版使用指南](https://github.com/xxxxxxxxxxxxxxxxxxx20gex/xizhou/blob/v0.8.0/docs/user-guide.md) · [本版更新](docs/releases/v0.8.0.md) · [桌宠素材仅供非商用](licenses/MALTESE-NOTICE.txt)
- [从源码运行](docs/development.md#从源码运行)介绍 Windows 开发环境和内核准备步骤。仓库不包含 Codex 可执行文件。
- [内置插件开发](docs/plugin-development.md)说明如何接入自己的工具和界面。[项目文档](docs/README.md)按模块整理了架构图、设计决策和验证方法。

[channel-guide]: https://github.com/xxxxxxxxxxxxxxxxxxx20gex/xizhou/blob/v0.8.0/docs/user-guide.md#配置-gpt--deepseek
[file-preview]: https://cdn.jsdelivr.net/gh/xxxxxxxxxxxxxxxxxxx20gex/xizhou@3d9cb8f90925802914e0b00db93068b0354ffd70/docs/assets/previews/file-preview.webp
[workshop]: https://cdn.jsdelivr.net/gh/xxxxxxxxxxxxxxxxxxx20gex/xizhou@3d9cb8f90925802914e0b00db93068b0354ffd70/docs/assets/previews/workshop.webp
[workbench]: https://cdn.jsdelivr.net/gh/xxxxxxxxxxxxxxxxxxx20gex/xizhou@3d9cb8f90925802914e0b00db93068b0354ffd70/docs/diagrams/workbench.svg
[atlas]: https://cdn.jsdelivr.net/gh/xxxxxxxxxxxxxxxxxxx20gex/xizhou@2c0252fae731f0701ecef3a4cd709ffd93c568e2/docs/assets/previews/workbench-atlas-still.webp
