# 栖舟 · xizhou

**原版 Codex 内核驱动的 Windows AI 工作台。**

在截图上圈出要改的地方，让 AI 改代码、跑测试，再逐项查看改动。

**[下载 Windows x64](https://xizhou.doublell.online/)**　·　[GitHub 备用下载](https://github.com/xxxxxxxxxxxxxxxxxxx20gex/xizhou/releases/latest)　·　[快速开始](#快速开始)

<a href="docs/assets/tour.mp4?raw=true">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/product-showcase.png">
    <img alt="栖舟交互演示：在海报上圈出天空，发送草图，在侧聊讨论构图，最后打开新增了海鸟的封面" src="docs/assets/tour.webp" width="100%">
  </picture>
</a>

[21 秒演示](docs/assets/tour.mp4?raw=true) · [图文示例](docs/user-guide.md#从一张草图到一次改动)　演示使用示例项目和模拟回复。

- **模型切换**　用自己的 API Key 接入 OpenAI、DeepSeek 或中转站，在对话中切换兼容模型。
- **独立侧聊**　按 `Ctrl+Alt+S` 在旁边追问细节，主任务继续执行，讨论不会写回主对话。
- **插件与技能**　输入 `@` 引用插件或技能，通过 MCP 连接外部工具。
- **互动桌宠**　任务执行时敲键盘，等你确认时抬头。你也可以自己[编排动作](docs/user-guide.md#可选桌宠)。

## 快速开始

1. <a name="配置-gpt--deepseek"></a>打开「设置 → 模型渠道」，选择预设或填写服务地址，再输入自己的 API Key。
2. 点「获取模型」，勾选常用模型，[保存并激活渠道](docs/user-guide.md#配置-gpt--deepseek)。
3. <a name="创建第一条对话"></a>[新建对话](docs/user-guide.md#创建第一条对话)，选择项目，试着问「这个项目怎么运行？」

启动时默认「完全访问」，AI 可读写本机文件并联网。初次体验建议先选「只读」。模型服务可能收费。

[使用指南](docs/user-guide.md) · [隐私与数据](docs/user-guide.md#隐私与数据传输) · [桌宠素材与非商用说明](licenses/MALTESE-NOTICE.txt) · [开发指南](docs/development.md)

<details>
<summary>项目结构 · Archify 3D 依赖图</summary>

<a name="项目结构"></a>
<a href="docs/assets/workbench-atlas-still.webp">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/workbench-atlas-still.webp">
    <img alt="栖舟前端模块的 3D 依赖图。上层是应用入口与布局，中间是输入框、对话和运行时，底部是插件宿主与共享工具。" src="docs/assets/workbench-atlas.webp" width="100%">
  </picture>
</a>

光点代表前端文件，连线表示依赖关系，高度表示依赖层级。[查看静态大图](docs/assets/workbench-atlas-still.webp) · [更多架构图](docs/README.md#架构图)

</details>
