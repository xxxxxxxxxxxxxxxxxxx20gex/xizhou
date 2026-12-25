# 发布 Windows 安装包

Windows 发布机在本地打包、签名并验签，再把安装器、同名 `.sig` 和 `latest.json` 上传到同一个 GitHub Release。签名私钥只留在发布机。普通推送不会发布版本。

## 正式发布

维护者在已配置分发任务的 Windows 发布机上，用 GitHub CLI 登录具有发布权限的账号。本地 Git 配置 `xizhou.mirrorPublisher` 指向发布机上审核过的镜像同步脚本绝对路径。镜像凭据由该脚本在本机使用，客户端和 Actions 只访问公开下载地址。仅构建客户端或手动发布时，看[单独打包与手工恢复](#单独打包与手工恢复)。

同步 `package.json`、`src-tauri/Cargo.toml`、`src-tauri/tauri.conf.json` 的版本。运行 `cargo check --manifest-path src-tauri/Cargo.toml` 后核对 `src-tauri/Cargo.lock`。准备 `docs/releases/vX.Y.Z.md`，核对[随包许可](../licenses/README.md)，通过[质量门禁](../tests/scripts/README.md#日常检查)后将候选提交推送到 `main`，保持工作区干净。

```powershell
pnpm release:publish --check     # 可选预检，只读远端并记本地日志
pnpm release:publish             # 仅在确认发布新版本后执行
```

[发布命令](../scripts/publish-release.mjs)比对版本、发布说明和生产环境配置。新版本须高于 Latest，远端 `main` 须与本机提交一致。本机打包、验签并确认 Runtime 清单无变化后，一次推送 `release/vX.Y.Z` 与同名标签 `vX.Y.Z`。先向草稿上传三件资产，逐一核对 GitHub 返回的 SHA-256，再发布为 Latest。随后发布机比对签名和 GitHub 摘要，将同一安装器同步至国内镜像，匿名完整下载校验后更新镜像清单，最后才触发下载站同步。预检只读检查存储桶可访问性，不执行上传、打包或签名。

## 打包隐私检查

- 发布前可离线运行 `node scripts/check-release-inputs.mjs`，检查完整发布说明和[随包资源](../src-tauri/tauri.conf.json)。预检和正式发布会自动执行。新增内置技能或插件时在 `bundle.resources` 逐文件登记并运行 `pnpm test:release`。
- 使用上述发布命令或 `pnpm desktop:package`。[构建脚本](../scripts/build-installer.ps1)临时移除签名、GitHub 及常用模型密钥变量，重映射 Rust 构建路径。前端生产构建不自动复制 `public/`，也不注入本机 `VITE_*`。生成安装器前检查资源、前端产物和主程序。自动发布与续传在上传前检查签名文件和更新清单。普通打包不签名，正式签名只向签名进程提供仓库外的私钥路径。
- 检查覆盖常见私钥格式、令牌和带账号密码的网址。仍需人工核对自定义凭据、图片和视频内容。命中时先移除来源并重新构建。已公开的真实凭据应立即撤销或轮换。Updater 密钥轮换需按[发布约定](../AGENTS.md#分支与发布)处理旧版信任关系。

## 排查和续发

每次运行在 `release-artifacts/publish/vX.Y.Z/` 留下独立的 `.jsonl`。从失败事件查阶段和提交，从 `watch_site` 事件查分发任务链接。`prepared.json` 绑定验签后的本地提交与三件资产摘要。保留该目录和同版本产物，日志只在本机查阅。

| 停在哪一步 | 如何继续 |
| --- | --- |
| 预检或打包 | 核对版本、说明、GitHub 权限和工作区。若 Runtime 清单有差异，按下方说明重新确认候选提交。 |
| 已生成 `prepared.json`，尚未正式发布 | 在原提交运行 `pnpm release:publish --resume`，核对本地资产后只补传草稿缺失项。分支、标签或已有资产冲突时先查明原因，禁止覆盖。 |
| 发布请求中断，结果未知 | 先用 `gh release view vX.Y.Z` 和 `gh release view` 核对草稿及 Latest，确认公开状态后再选择续发或重试分发。 |
| 已成为 Latest，国内镜像未通过 | 查看 `sync_mirror` 的错误。核对发布机本地配置和版本文件，禁止覆盖不同摘要的同名安装器。修复后在与 Latest 版本一致的工作区运行 `pnpm release:publish --sync-only`。 |
| 已出现 `mirror_verified`，下载站未完成 | 从运行链接核对结果。确认没有在途任务后执行 `pnpm release:publish --sync-only`，重验国内镜像并同步首页，保留原有标签、签名和资产。 |

## 单独打包与手工恢复

仅在检查本机打包或手工恢复时使用以下步骤。普通 `pnpm desktop:package` 只准备 Tauri 安装包。

```powershell
# 在工作区干净、HEAD 为候选发布提交时执行
$releaseCommit = git rev-parse --verify HEAD
if ($LASTEXITCODE -ne 0) { throw '无法确定候选发布提交' }
pnpm release:package -Repository "xxxxxxxxxxxxxxxxxxx20gex/xizhou"
if ($LASTEXITCODE -ne 0) { throw '打包失败，停止发布' }
git diff --exit-code $releaseCommit -- bundled/runtime-manifest.json
if ($LASTEXITCODE -ne 0) { throw '无法确认 Runtime 与候选提交一致，停止发布' }
pnpm release:verify
if ($LASTEXITCODE -ne 0) { throw '资产验证失败，停止发布' }
```

- `release:package` 会重新暂存 Runtime，按 Tauri 配置推导 `vX.Y.Z`；显式 `-Tag` 必须匹配。请先准备 UTF-8 的 `docs/releases/vX.Y.Z.md`：一级标题以版本标签结尾，升级注意事项放在首个二级标题之前，第一节用 `- ` 列出主要变化。注意事项与前三条变化会写入 `latest.json` 的纯文本摘要，总长不超过 1200 字符。缺少说明或格式不符会停止打包。签名文件按 `-SigningKeyPath`、`TAURI_SIGNING_PRIVATE_KEY_PATH`、`%USERPROFILE%\.tauri\codex-shell.key` 的顺序定位。脚本使用无密码签名，私钥须受控保管并独立备份，不得提交或上传。
- 默认输出到 `release-artifacts/vX.Y.Z/`。自定义 `-OutputDirectory` 请使用新空目录，只有同版本三件资产齐全的专用目录允许复用。验证自定义目录时将其作为 `pnpm release:verify` 的参数。
- **上传前核对版本**：上面的 `git diff` 比对打包后的清单和候选提交。若有差异，先核实[内核来源](status/runtime-status.md#内核来源)；若采用新内核，完成[升级回归](development.md#升级内核)并提交新清单，再从新的候选提交重新打包。不要只还原清单或沿用旧产物。发布分支和标签必须指向通过验证的提交。
- `release:verify` 对照工作区清单验证本机构建目录 `src-tauri/target/release` 中的 Runtime 哈希，并验证安装器签名和更新清单。它不比对 Git 提交、不解包安装器，也不能替代安装升级测试。
- 手工发版时，本地验证通过后将安装器、同名 `.sig` 和 `latest.json` 上传到同一 GitHub Release，核对下载地址和更新清单，确认 Latest 已指向该版本。已配置自动分发的发布机可用 `--sync-only` 补发。打包、提交或创建标签本身都不代表用户已收到更新。

## 自定义更新包地址

[主线配置](../src-tauri/tauri.conf.json)由 Tauri Updater 先读国内清单，连接失败时再尝试 GitHub。两个清单指向各自的安装包，共用同一签名和公钥。已取得有效清单时不会再比较另一份版本，下载中断也不会自动换源。切换期间可从[下载站](https://xizhou.doublell.online/)手动下载。已发布的 v0.6.0 及此前安装器仍按原配置从 GitHub 更新。

以下仅供单独打包、自行分发使用。正式自动发布保留 GitHub 清单原地址。若已有自管的 HTTPS 对象存储或 CDN，可在上面的 `pnpm release:package` 命令追加 `-DownloadBaseUrl "https://cdn.example.com/xizhou"`，将示例替换为实际的公开目录。地址不带凭据、查询或片段。[使用阿里云 OSS 的自定义域名](https://help.aliyun.com/zh/oss/user-guide/map-custom-domain-names-5)时，中国内地存储桶要求域名已备案。

1. 先把同一份签名安装器上传到 `<目录>/vX.Y.Z/xizhou_X.Y.Z_x64-setup.exe`。用生成的 `latest.json` 中的 URL 完整下载一次，核对 SHA-256 与 `pnpm release:verify` 一致。
2. 再把三件资产发布到 GitHub，并在发布说明中附上这个直链，方便首次安装。[Tauri 更新清单](https://v2.tauri.app/plugin/updater/#static-json-file)只改变安装器地址。客户端需能读取其配置的清单，并使用原公钥验签。
3. 镜像故障时先提供 GitHub Release 原包。若需恢复自动更新，从同一版本的安装器和 `.sig` 用 `scripts/generate-updater-manifest.ps1` 重新生成清单，保留原摘要，省略 `-DownloadBaseUrl`。验证后替换该版本的 `latest.json`。
