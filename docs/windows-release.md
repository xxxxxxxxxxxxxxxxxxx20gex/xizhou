# 发布 Windows 安装包

日常开发用 [`pnpm desktop:build`](development.md#换电脑继续开发) 原位更新 Debug。普通推送不会发布版本。只有在明确授权发布后才打包、签名和上传。已有发布记录或上次运行中断时，先看[排查和续发](#排查和续发)，保留原产物。

## 正式发布

正式版本从 Windows 发布机运行 [`pnpm release:publish`](../scripts/publish-release.mjs)。脚本负责打包、签名、创建分支和标签、核对草稿、发布 Latest 和触发下载站分发。无需预建发布分支、标签或草稿。

### 准备候选提交

1. **核对发布机。** GitHub CLI 账号需能发布本仓库并向下载站私有仓库写入。本地 Git 的 `xizhou.siteRepository` 指向该私库，可由 `XIZHOU_SITE_REPOSITORY` 覆盖。私库默认分支为 `main`，启用 `release-site.yml`，`production` 只允许 `main` 部署，并已配置部署密钥和主机校验信息。确认发布机持有与客户端更新公钥匹配的[签名私钥](#单独打包与手工恢复)，私钥留在仓库外。
2. **确定内核。** [打包脚本](../scripts/build-installer.ps1)会重新运行 `pnpm runtime:stage`。上次手动指定的 `-Source` 不会保留。需要固定来源时，在本次发布专用的 PowerShell 进程中把 `$env:CODEX_SHELL_RUNTIME` 指向已验证的[同源文件组](status/runtime-status.md#内核来源)中的 `codex.exe`。先暂存并核对清单。若有变化，先完成[升级验证](development.md#升级内核)。发布后退出该终端，避免覆盖日常启动路径。
3. **同步版本和说明。** 更新 `package.json`、`src-tauri/Cargo.toml`、`src-tauri/tauri.conf.json`，运行 `cargo check --manifest-path src-tauri/Cargo.toml` 后核对 `src-tauri/Cargo.lock`。准备 UTF-8 的 `docs/releases/vX.Y.Z.md`，一级标题以版本标签结尾，升级注意事项放在首个二级标题之前，第一节用 `- ` 列出主要变化。注意事项与前三条变化进入更新摘要，最多 1200 字符。
4. **核对交付内容。** 检查[随包许可](../licenses/README.md)、[使用指南](user-guide.md)适用版本和[首页](../README.md)、[文档地图](README.md)的正式版标签链接。运行 [`pnpm test:quality`](development.md#构建与质量验证) 和 `pnpm test:release`。涉及内核或项目权限时另跑 `pnpm runtime:probe-protocol`。通过后提交，运行 `node scripts/check-release-inputs.mjs` 检查已提交内容，再推送到 `main`。

### 预检与执行

在干净的 `main` 单独运行预检。它读取远端并写本地日志，不打包、不验证私钥。

```powershell
pnpm release:publish --check
```

先看 `check_complete` 的 `next`。没有完成事件时先[排查失败阶段](#排查和续发)。

| 预检结果 | 下一步 |
| --- | --- |
| `--sync-only` | 该版本已是 Latest。分发正常就结束，仅下载站需要恢复时按[续发流程](#排查和续发)操作。 |
| 新标签 `vX.Y.Z` | 确认版本高于 Latest、远端 `main` 与本地 HEAD 一致、分支和标签未占用。若已有同版本 `prepared.json`，转到续发流程。 |

**仅在首次发布该版本且预检通过时执行**

```powershell
pnpm release:publish
```

脚本核对 Runtime 清单和本地签名，记录资产摘要，原子推送 `release/vX.Y.Z` 与 `vX.Y.Z`。安装器、同名 `.sig` 和 `latest.json` 先上传至同一草稿，三件资产的 SHA-256 全部匹配后才公开为 Latest。再次核对 Latest 后触发下载站同步。

### 核对发布结果

- **GitHub 与自动更新**　核对发布分支和标签均指向候选提交、Latest 版本及三件资产摘要。用 `pnpm release:site --check` 比对本地产物和 GitHub 并生成本地预览。再从客户端使用的公开地址核对 `latest.json`、签名和安装器下载地址。保留旧仓库名的更新重定向。
- **下载站**　从 `watch_site` 查看任务，确认成功和 `complete` 记录。核对公网首页版本、主备下载链接与实际安装器摘要。本地预览不能证明线上已更新。飞书附件单独维护，另查文件版本。
- **交接**　分别报告 GitHub 发布、网站分发和未验证项，同步[发布证据](status/testing-release-status.md#最近发布)和[项目快照](status/PROJECT_STATUS.md#跨模块当前快照)。首次写入未发布功能时，将 `main` 的使用指南标为开发版，保留正式版标签入口。

## 打包隐私检查

- 开发期间运行 `node scripts/check-release-inputs.mjs --resources` 检查[资源清单](../src-tauri/tauri.conf.json)，加资源时逐文件登记并运行 `pnpm test:release`。Debug 与正式构建在前端生成后检查资源和 `dist/`。Debug 另按清单核对技能与插件副本，清除生成目录的旧文件。
- 提交后运行 `node scripts/check-release-inputs.mjs` 检查资源和完整发布说明。发布预检和生成安装器前均核对 Git 提交中的技能、插件及许可文件，拒绝未提交的资源改动。请在 Git 工作区执行发布命令或 `pnpm desktop:package`。
- [构建脚本](../scripts/build-installer.ps1)临时移除签名、GitHub、渠道、MCP、生图、地图及常用云服务凭据变量，重映射 Rust 路径。前端生产构建不自动复制 `public/`，也不注入本机 `VITE_*`。生成安装器前复查资源、前端产物和主程序。自动发布与续传在上传前检查签名文件和更新清单。普通打包不签名，正式签名只向签名进程提供仓库外的私钥路径。
- 检查覆盖常见私钥格式、令牌和带账号密码的网址。仍需人工核对自定义凭据、图片和视频内容。命中时先移除来源并重新构建。已公开的真实凭据应立即撤销或轮换。Updater 密钥轮换需按[发布约定](../AGENTS.md#分支与发布)处理旧版信任关系。

## 排查和续发

进入预检后，每次运行会在 `release-artifacts/publish/vX.Y.Z/` 生成独立的 `.jsonl`。从失败事件查阶段和提交，从 `watch_site` 事件查分发任务链接。`prepared.json` 绑定验签后的本地提交与三件资产摘要。保留该目录和同版本产物，日志只在本机查阅。

| 停在哪一步 | 如何继续 |
| --- | --- |
| 预检或打包失败，尚无 `prepared.json` | 核对版本、说明、资源、GitHub 权限和工作区。Runtime 清单有差异时先核实[内核来源](status/runtime-status.md#内核来源)，重新确定候选提交后再预检。 |
| 已有 `prepared.json`，确认尚未公开 | 保留原提交和产物，在干净的 `main` 核实本机与远端仍指向该提交，执行 `pnpm release:publish --resume`。脚本重新验签并比对记录，按需创建草稿或补传缺失项。分支与标签应同时不存在或都指向原提交，任何冲突先查明原因，禁止覆盖。 |
| 发布请求中断，结果未知 | 用 `gh release view vX.Y.Z` 和 `gh release view` 分别确认目标版本是否仍是草稿、当前 Latest 是哪个版本。公开后不要续传或重新打包。 |
| 已成为 Latest，下载站未完成 | 查看 `watch_site` 或私库 Actions。若任务仍在运行，等待完成。确认需要补发且无在途任务后，在与 Latest 版本一致的工作区运行 `pnpm release:publish --sync-only`。只重试下载站分发，保留标签、签名和原有资产。 |

## 单独打包与手工恢复

以下仅用于已获授权的单独打包或手工恢复。先按[准备候选提交](#准备候选提交)确认版本和内核来源。`pnpm desktop:package` 只生成未签名的 Tauri 安装包。有 `prepared.json` 时优先[续发](#排查和续发)，不要重新打包覆盖原产物。

```powershell
# 在工作区干净、HEAD 为候选发布提交时执行
& {
    $releaseCommit = git rev-parse --verify HEAD
    if ($LASTEXITCODE -ne 0) { throw '无法确定候选发布提交' }
    pnpm release:package -Repository "xxxxxxxxxxxxxxxxxxx20gex/xizhou"
    if ($LASTEXITCODE -ne 0) { throw '打包失败，停止发布' }
    git diff --exit-code $releaseCommit -- bundled/runtime-manifest.json
    if ($LASTEXITCODE -ne 0) { throw '无法确认 Runtime 与候选提交一致，停止发布' }
    pnpm release:verify
    if ($LASTEXITCODE -ne 0) { throw '资产验证失败，停止发布' }
}
```

- `release:package` 按 Tauri 配置推导 `vX.Y.Z`，显式 `-Tag` 必须匹配。签名私钥按 `-SigningKeyPath`、`TAURI_SIGNING_PRIVATE_KEY_PATH`、`%USERPROFILE%\.tauri\codex-shell.key` 的顺序定位。脚本使用无密码签名，私钥须受控保管并独立备份，不得提交或上传。
- 默认输出到 `release-artifacts/vX.Y.Z/`。自定义 `-OutputDirectory` 请使用新空目录，只有同版本三件资产齐全的专用目录允许复用。验证自定义目录时将其作为 `pnpm release:verify` 的参数。
- **上传前核对版本**　上面的 `git diff` 比对打包后的清单和候选提交。有差异就停止，按[准备候选提交](#准备候选提交)复核并重新打包，避免只还原清单或沿用旧产物。
- `release:verify` 对照工作区清单验证本机构建目录 `src-tauri/target/release` 中的 Runtime 哈希，并验证安装器签名和更新清单。它不比对 Git 提交、不解包安装器，也不能替代安装升级测试。
- 确需手工恢复时，同样要核对发布分支、标签与已验证提交一致，三件资产上传到同一草稿，逐一比对 SHA-256 后再公开为 Latest。随后按[续发流程](#排查和续发)同步下载站并[核对结果](#核对发布结果)。

## 自定义更新包地址

[Tauri Updater](../src-tauri/tauri.conf.json) 从 GitHub Releases 读取 `latest.json` 并下载签名安装器。官网[备用下载](https://xizhou.doublell.online/#backup)供手动安装，客户端不会自动切到备用站。

以下步骤仅适用于独立维护的分发渠道。栖舟官方发布保持 GitHub 原地址，已公开的官方资产不覆盖。若已有自管的 HTTPS 对象存储或 CDN，可在上面的 `pnpm release:package` 命令追加 `-DownloadBaseUrl "https://cdn.example.com/xizhou"`，将示例替换为实际的公开目录。地址不带凭据、查询或片段。[使用阿里云 OSS 的自定义域名](https://help.aliyun.com/zh/oss/user-guide/map-custom-domain-names-5)时，中国内地存储桶要求域名已备案。

1. 先把同一份签名安装器上传到 `<目录>/vX.Y.Z/xizhou_X.Y.Z_x64-setup.exe`。用生成的 `latest.json` 中的 URL 完整下载一次，核对 SHA-256 与 `pnpm release:verify` 一致。
2. 在自管仓库按草稿核验流程发布三件资产，可在发布说明中附上这个直链。[Tauri 更新清单](https://v2.tauri.app/plugin/updater/#static-json-file)只改变安装器地址。客户端需能读取其配置的清单，并使用原公钥验签。
3. 镜像故障时先提供 GitHub Release 原包。若需恢复自动更新，从同一版本的安装器和 `.sig` 用 `scripts/generate-updater-manifest.ps1` 重新生成清单，保留原摘要，省略 `-DownloadBaseUrl`。核对签名和下载摘要，按自管渠道的更新规则部署清单。
