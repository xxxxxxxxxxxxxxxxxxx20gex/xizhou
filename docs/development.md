# 栖舟开发指南

开发前先读 [AGENTS.md](../AGENTS.md)，修改 UI 还需阅读 [DESIGN.md](../DESIGN.md)。按问题查阅[文档地图](README.md)，跨模块交接看[项目总状态](status/PROJECT_STATUS.md)。

## 从源码运行

日常开发使用 `main`。以下 pnpm 命令均从仓库根目录运行。

| 任务 | 所需环境 | 入口 |
| --- | --- | --- |
| 只看前端 | [项目指定版本的 pnpm](../package.json) 及与其兼容的 Node.js | 安装依赖后运行 `pnpm dev`，或用 `pnpm build`、`pnpm preview` 查看构建结果。均不启动桌面端或内核 |
| 调试 Windows 桌面端 | 另需 Rust、Visual Studio C++ Build Tools、WebView2、[Go 1.26.10 或更高版本](../bridge/go.mod)和[同源内核文件组](status/runtime-status.md#内核来源) | 首次暂存内核后用 `pnpm tauri dev` 联调，或用 `pnpm desktop:build` 生成免安装 Debug 程序 |
| 完整质量检查 | 桌面构建环境和 Bun，Bun 用于高德离线测试 | [构建与质量验证](#构建与质量验证) |

### 换电脑继续开发

Git 不含内核二进制。先准备同源的 `codex.exe` 和三个配套程序。构建前在同一个 PowerShell 确认 `go version` 可用，[兼容组件构建脚本](../scripts/stage-bridge.ps1)通过 PATH 查找 `go.exe`。

若已有 Debug 实例，先等任务、数据迁移和清理完成。[构建脚本](../scripts/build-desktop.ps1)会在编译前停止本仓库 `src-tauri/target` 下的进程。

```powershell
git clone https://github.com/xxxxxxxxxxxxxxxxxxx20gex/xizhou.git
Set-Location xizhou
pnpm install
pnpm runtime:stage
pnpm desktop:build
```

如需指定内核，用 `pnpm runtime:stage -Source "C:\tools\candidate\codex.exe"` 替换上面的暂存命令。`CODEX_SHELL_RUNTIME` 还会影响实际启动，[暂存与运行时的查找顺序](status/runtime-status.md#内核来源)不同。

[Tauri 开发与构建](../src-tauri/tauri.conf.json)会准备并校验 `rg.exe`、构建模型兼容组件。下载受限时可用 `pnpm tools:stage -Proxy http://127.0.0.1:7897`，代理只用于此次下载。离线可用 `pnpm tools:stage -Source "C:\tools\rg.exe"`，须匹配固定版本和哈希。直接调用 Cargo 前先运行 `pnpm tools:stage`、`pnpm bridge:stage`。

### 运行已构建的桌面端

直接运行 `src-tauri/target/debug/xizhou.exe`。每次构建原位覆盖，无需安装或发布私钥。**Debug 默认与安装版共用数据目录**，首次运行新内核前先按[升级说明](user-guide.md#下载-windows-安装包)备份数据。

## 构建与质量验证

暂存内核后运行 `pnpm test:quality`。完整门禁不生成桌面程序。单项检查和浏览器探针见[测试脚本说明](../tests/scripts/README.md)。`pnpm rust:check` 和完整门禁共用仓库内的 `.codex-shell-cargo-check/` 缓存，停止检查后可删除，下次运行会重新编译。

### 升级内核

保留旧版 `codex.exe` 和同源的三个配套程序。若候选内核改变已有生成类型，先运行 `pnpm protocol:generate -Runtime "C:\tools\candidate\codex.exe"`，审查生成差异、适配调用方并运行相关测试。此命令会移除上游已删除的生成文件，不会替换内核。仅兼容更新可跳过生成。

**先暂存候选内核，再跑完整检查。** `test:quality` 中的四协议探针直接启动暂存目录里的 Core。改好示例路径后，在仓库根目录执行以下命令。

```powershell
& {
    $candidate = "C:\tools\candidate\codex.exe"
    $previous = "C:\tools\previous\codex.exe"
    pnpm runtime:stage -Source $candidate
    if ($LASTEXITCODE -ne 0) { throw "候选内核暂存失败" }
    pnpm test:quality
    if ($LASTEXITCODE -ne 0) { throw "完整检查失败" }
    pnpm runtime:probe-protocol
    if ($LASTEXITCODE -ne 0) { throw "协议验证失败" }
    pnpm runtime:probe-upgrade $candidate $previous
    if ($LASTEXITCODE -ne 0) { throw "升级或历史迁移验证失败" }
    pnpm desktop:build
    if ($LASTEXITCODE -ne 0) { throw "Debug 构建失败" }
}
```

暂存时检查[协议兼容性](status/protocol-status.md)并记录版本和哈希。探针使用隔离目录和本机模拟网关，旧版参数用于验证[历史迁移](decisions/ADR-005-native-history-migration.md)。失败时停止升级。需要回退开发环境时，恢复与旧版匹配的源码和生成类型，再从保留的旧版完整文件组重新暂存。更换程序不会还原已迁移的用户数据。

## 项目结构

发送消息后，[React 界面](../src/App.tsx)通过 [Tauri 宿主](../src-tauri/src/app_server/mod.rs)与原版 `codex app-server` 通信。内核在本机管理会话、调用工具并处理审批。需要转换协议时，[本地兼容组件](../bridge/)把请求转给选定的模型服务。

扩展工作台时先[选择接入方式](plugin-development.md#选择接入方式)。排查插件在对话里不可见时，先看[输入框候选与引用](status/agent-capabilities-status.md#输入框候选与引用)。排查本机服务是否启动，另查 [MCP 查询与启动](status/mcp-status.md#查询与启动)。

[工作台架构图](diagrams/workbench.svg) · [前端 3D 依赖图](../README.md#项目结构) · [模型请求如何路由](diagrams/model-routing.svg) · [更多架构图](README.md#架构图)
