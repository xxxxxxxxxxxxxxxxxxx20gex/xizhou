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

**复现仓库版本**　Git 只保存 [Runtime 清单](../bundled/runtime-manifest.json)。准备与清单匹配的[同源文件组](status/runtime-status.md#内核来源)，例如同版栖舟安装目录中的 `codex.exe` 和三个配套程序。确认 `go version` 可用，[兼容组件构建脚本](../scripts/stage-bridge.ps1)从 PATH 查找 `go.exe`。

首次克隆时，在准备存放仓库的目录执行以下命令。已有仓库直接进入根目录。新克隆按[提交与复查](../AGENTS.md#提交与复查)检查现有钩子后再接入提交校验。

```powershell
& {
    git clone https://github.com/xxxxxxxxxxxxxxxxxxx20gex/xizhou.git
    if ($LASTEXITCODE -ne 0) { throw '克隆失败' }
    Set-Location -LiteralPath xizhou -ErrorAction Stop
}
```

在仓库根目录安装依赖，输入可信来源的 `codex.exe` 完整路径。暂存会验证协议并更新本地二进制和清单。复现仓库版本时，最后一步应无差异。

```powershell
& {
    pnpm install --frozen-lockfile
    if ($LASTEXITCODE -ne 0) { throw '依赖安装失败' }
    $runtime = Read-Host 'codex.exe 完整路径'
    if (-not $runtime) { throw '请先确定内核来源' }
    pnpm runtime:stage -Source $runtime
    if ($LASTEXITCODE -ne 0) { throw '内核暂存失败' }
    git diff --exit-code HEAD -- bundled/runtime-manifest.json
    if ($LASTEXITCODE -ne 0) { throw '请核对内核文件组与仓库清单' }
}
```

有差异时，换回匹配的文件组重新暂存。若要采用其他兼容版本，走[升级内核](#升级内核)。`-Source` 只影响本次暂存，`CODEX_SHELL_RUNTIME` 还会覆盖[实际启动路径](status/runtime-status.md#内核来源)。复现随包行为前，确认启动环境没有额外覆盖。

**日常构建**　[构建脚本](../scripts/build-desktop.ps1)会结束本仓库 `src-tauri/target` 下的进程，先核对占用路径，等任务、迁移和清理结束。内核已暂存且未变化时，直接用 `pnpm desktop:build` 原位更新 Debug，它不会重新暂存 Core。随后[运行桌面端](#运行已构建的桌面端)。

[Tauri 开发与构建](../src-tauri/tauri.conf.json)会准备并校验 `rg.exe`、构建模型兼容组件。下载受限时可用 `pnpm tools:stage -Proxy http://127.0.0.1:7897`，代理只用于此次下载。离线可用 `pnpm tools:stage -Source "C:\tools\rg.exe"`，须匹配固定版本和哈希。直接调用 Cargo 前先运行 `pnpm tools:stage`、`pnpm bridge:stage`。

### 运行已构建的桌面端

**Debug 默认与安装版共用数据目录**，首次运行新内核前先按[升级说明](user-guide.md#下载-windows-安装包)备份数据。直接运行 `src-tauri/target/debug/xizhou.exe`，无需安装或发布私钥。需要前端热更新时用 `pnpm tauri dev`。

## 构建与质量验证

**日常检查**　准备好内核和 `rg.exe` 后运行 `pnpm test:quality`。尚未做过桌面构建时先运行 `pnpm tools:stage`。完整检查会构建兼容组件，使用已暂存的 Core 做[智能体离线评测](../tests/scripts/README.md#智能体离线评测)，包含四协议探针。不会生成桌面程序或调用付费模型。

**专项检查**　内核升级另跑下方协议和历史探针。发布流程和随包资源另用 `pnpm test:release`。单项检查和浏览器探针见[测试脚本说明](../tests/scripts/README.md)。`pnpm rust:check` 和完整门禁共用仓库内的 `.codex-shell-cargo-check/` 缓存，停止检查后可删除，下次运行会重新编译。

### 升级内核

保留旧版 `codex.exe` 和同源的三个配套程序。若候选内核改变已有生成类型，先运行 `pnpm protocol:generate -Runtime "C:\tools\candidate\codex.exe"`，审查生成差异、适配调用方并运行相关测试。此命令会移除上游已删除的生成文件，不会替换内核。仅兼容更新可跳过生成。

**先暂存候选内核，再跑完整检查。** 改好两个示例路径后，在仓库根目录执行以下命令。最后的 Debug 构建会停止本项目构建目录中的进程，请先确认可以退出。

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
