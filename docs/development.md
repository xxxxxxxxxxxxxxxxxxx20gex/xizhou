# 栖舟开发指南

开发前先读 [AGENTS.md](../AGENTS.md)，修改 UI 还需阅读 [DESIGN.md](../DESIGN.md)。按问题查阅[文档地图](README.md)，跨模块交接看[项目总状态](status/PROJECT_STATUS.md)。

## 从源码运行

日常开发使用 `main`。Windows 需要与[项目指定 pnpm 版本](../package.json)兼容的 Node.js、Rust、Go 1.26.10 或更高版本（用于构建协议兼容组件）、Visual Studio C++ Build Tools 和 WebView2。准备同源的 `codex.exe` 与三个配套程序，详见[内核来源](status/runtime-status.md#内核来源)。Runtime 二进制不在 Git 中。Debug 构建无需发布私钥。

### 换电脑继续开发

先结束本仓库 Debug 实例中正在进行的任务。`desktop:build` 会停止本仓库 `src-tauri/target` 下的进程以释放文件占用。

```powershell
git clone https://github.com/xxxxxxxxxxxxxxxxxxx20gex/xizhou.git
cd xizhou
pnpm install
pnpm runtime:stage
pnpm desktop:build
```

### 运行已构建的桌面端

直接运行 `src-tauri/target/debug/xizhou.exe`，无需安装。`pnpm desktop:build` 每次覆盖这个固定路径，任务栏只需固定这一个程序。调试完整桌面端用 `pnpm tauri dev`。首次运行新内核前先按[升级说明](user-guide.md#下载-windows-安装包)备份数据，Debug 默认与安装版使用相同的数据目录。

仅查看前端时可用 `pnpm dev`，或先运行 `pnpm build`，再用 `pnpm preview` 查看构建结果。这两种方式都不会启动桌面端和内核。

首次构建必须先暂存内核，`desktop:build` 自动准备 ripgrep 并构建模型兼容组件。临时指定来源可用 `pnpm runtime:stage -Source "C:\tools\candidate\codex.exe"`。`CODEX_SHELL_RUNTIME` 还会影响实际启动；[暂存与运行时的查找顺序](status/runtime-status.md#内核来源)不同。

Tauri 开发与构建会准备并校验 `rg.exe`，无需修改系统 PATH。网络受限时可用 `pnpm tools:stage -Proxy http://127.0.0.1:7897`，离线可用 `pnpm tools:stage -Source "C:\tools\rg.exe"`（须匹配固定版本和哈希）。代理只用于此次下载。直接调用 Cargo 前先运行 `pnpm tools:stage`、`pnpm bridge:stage`。

## 构建与质量验证

从仓库根目录运行 `pnpm test:quality`。完整门禁额外需要 Bun，用于高德离线测试；日常桌面构建不需要 Bun。单项检查和浏览器探针见[测试脚本说明](../tests/scripts/README.md)。质量门禁不生成桌面程序，需单独执行 `pnpm desktop:build`。`pnpm rust:check` 和完整门禁共用仓库内的 `.codex-shell-cargo-check/` 缓存，停止检查后可删除，下次运行会重新编译。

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

[工作台架构图](diagrams/workbench.svg) · [前端 3D 依赖图](../README.md#项目结构) · [模型请求如何路由](diagrams/model-routing.svg) · [更多架构图](README.md#架构图)
