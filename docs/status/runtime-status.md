# Codex Runtime 状态

- 模块职责：选择、验证和启动原版 `codex.exe` 及其同源配套程序，隔离运行目录和子进程环境。
- 当前状态：开发版暂存版本和四个文件的 SHA-256 以 [Runtime 清单](../../bundled/runtime-manifest.json) 为准。二进制不进入 Git；公开包版本见[最近发布](testing-release-status.md#最近发布)。
- 最近变更：启动后由[协议客户端](app-server-client-status.md#连接和消息归属)停止当前内核的远控认证等待。内核自管的插件同步仍可能联网。
- 退出与更新：主窗口独占更新下载，可取消；验签后暂存在匿名临时文件，安装前核对摘要，不把路径或安装包交给前端。主窗口收起不停止执行核心。主动退出与[更新安装](../../src-tauri/src/application_update.rs)在工作线程先终止并等待子进程退出，`RunEvent::Exit` 仅兜底。启动核心、修改数据目录、清理和退出互斥；退出遇忙时提示重试，不等待迁移完成。安装器启动失败会尝试恢复主窗并允许重新连接。
- 最后更新：2026-12-27

## 内核来源

| 阶段 | 查找规则 |
| --- | --- |
| [构建前暂存](../../scripts/stage-runtime.ps1) | 显式 `-Source` 只检查指定候选。未指定时，依次尝试 `CODEX_SHELL_RUNTIME`、`%USERPROFILE%\.codex\plugins\.plugin-appserver\codex.exe`、PATH 中的 `codex` 和已暂存文件，选取首个能返回有效 `codex-cli` 版本的候选。 |
| [应用启动](../../src-tauri/src/runtime/mod.rs) | 优先用 `CODEX_SHELL_RUNTIME` 指定的文件或目录，相对路径按启动工作目录解析；指定失效直接报错。未指定时先找应用同目录的 `codex.exe`，再找 PATH。 |

[升级内核](../development.md#升级内核)时要区分暂存和实际启动。四协议探针使用已暂存的 Core，应用启动时可由 `CODEX_SHELL_RUNTIME` 覆盖，且不会对覆盖路径重跑协议门禁。排查时先核对运行进程的实际路径，再对照清单。使用官方安装目录中的二进制不会复用其登录状态或数据目录。

- 暂存时从 `codex.exe` 所在目录或其 `codex-resources` 子目录读取同源的 `codex-code-mode-host.exe`、`codex-windows-sandbox-setup.exe` 和 `codex-command-runner.exe`。若主程序位于 `bin`，也查找与 `bin` 同级的 `codex-resources`。只有 `src-tauri/binaries` 中带目标平台后缀的产物时，重新暂存会找不到原名配套程序。
- 暂存时检查现有生成文件及源码调用／订阅，允许新增协议，不自动重新生成类型。变更生成基线见[协议状态](protocol-status.md)。
- `pnpm desktop:build` 不自动暂存 Core。Tauri 只复制[清单](../../src-tauri/tauri.conf.json)内逐项登记的技能与插件资源，新增文件需同步清单。Debug 构建后核对 Core、配套程序和[随包技能](../../scripts/sync-debug-skills.mjs)的哈希，仅清理 Debug 技能资源中的多余项。`pnpm release:package` 会重新暂存，需再次核实来源。操作见[升级内核](../development.md#升级内核)和[发布说明](../windows-release.md)。
- Tauri 开发和构建前单独准备并校验 `rg.exe`。启动时只将应用目录前置到子进程 PATH，缺少工具时报错。仅随包内核清除继承的 `CODEX_WINDOWS_REGISTERED_CORE` 选择标记。

## 启动与目录

### 连接与转发

- 当前接口：[进程入口](../../src-tauri/src/app_server/mod.rs)用 `app_server_start` / `app_server_stop` 管理唯一 Core。启动时读取渠道、密钥和目录快照，无可用密钥时不启动。
- [Provider 注册](../../src-tauri/src/app_server/providers.rs)按渠道声明和密钥注册 Responses 地址，只把 Provider 标识与搜索、详细程度选项交给前端。只有兼容渠道时，Core 的默认地址是未监听的回环占位，线程创建时提供实际地址。[保存与失败恢复](model-config-status.md#保存与切换)
- 0.177.4 未使用远程全局目录且策略允许时，启用插件会触发[精选目录同步](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/core-plugins/src/manager.rs#L1033-L1049)。成功后进程内去重，失败时允许后续触发。隔离启动时拒绝外联，观察到 GitHub 请求及失败后的 ChatGPT 目录回退，关闭 `features.remote_plugin` 仍会触发。栖舟保留插件能力，不关闭整个 `features.plugins`。此路径独立于模型获取和客户端更新。
- `prepare_model_bridge` 校验 Core 代际，在独立工作线程启动[同目录组件](../../src-tauri/src/app_server/bridge.rs)。协议转换和旧路由各自按需复用一个进程。5 秒内通过专用管道提交临时令牌和路由，组件返回 IPv4 回环随机端口。握手不占用 Core 消息锁。停机、启动失败和 Core 输出关闭时回收，宿主退出时断管自退。
- [转发](../../bridge/forward.go)最多并发 8 个请求，单请求和响应各限 32 MiB，单个转换事件限 4 MiB。401、403 和 404 提示检查渠道权限或模型地址，不回显上游错误正文。鉴权、参数映射和流结束条件见[协议契约](../model-protocols.md#转换与传输)。
- 显式网关清单或 `routed` 开启时禁用 `api_key_model_discovery`。Provider 的请求和流重试上限均为 0，断线后 Core 仍可能等待网络恢复。非 Responses 不支持远程压缩。组件退出不改投其他渠道，不影响直连会话。详见[路由决策](../decisions/ADR-011-native-providers.md)。
- [目录准备](../../src-tauri/src/catalog.rs)只在使用网关清单或 DeepSeek 时设置 `model_catalog_json`。纯 DeepSeek 使用随包目录，其他组合通过本机 `debug models --bundled` 读取原生元数据，按需合入 DeepSeek。DeepSeek 路由仍禁用内置网页搜索。
- 提示词目录按实际发出的模型 ID 匹配。Responses 直连使用原始 ID。兼容渠道与转换组件共用[已启用协议](../../src-tauri/src/config/gateway.rs)，单站也使用 `xz-<渠道>.<协议>/<原始 ID>`，保留历史别名。仅供改选的协议不参与匹配。
- 网关别名缺少原生配置时补充隐藏项，沿用内核缺省工具和上下文配置。原始 ID 命中已知模型时复用其提示，否则使用桌面通用提示。短别名遮挡原生模型时优先保留完整原生配置。单站直连增删模型后原子更新目录，新建线程读取新内容。已加载线程和历史保留原有指令。无 DeepSeek 渠道时，目录生成失败会记录原因并回退到内核目录。[验证范围](../verification/model-routing.md#模型提示词)

### 沙箱与内核数据目录

- Windows 启动参数 `-c features.prefer_mxc=true` 仅表达偏好，实际选择和回退由 Core 决定，不改写 `windows.sandbox` 或会话权限。每次连接检查 `windowsSandbox/readiness`，忽略切库前的迟到结果。仅在未配置或需要更新时提供 `elevated` 配置入口；MXC 不是配置 RPC 的模式。
- [目录解析](../../src-tauri/src/codex_home/mod.rs)：默认 `%USERPROFILE%\.codex-shell`，不能与官方 `.codex` 重叠。`storage_info` 统计当前目录并检查清理资格。`set_codex_home` 在执行核心停止期间独占切换，原子替换 `runtime-settings.json`。读取失败仍可仅切换，不合并；已连接时重连失败尝试切回，离线切换不启动 Core，见[历史重置](workspace-thread-status.md#目录与历史)。
- [可选清理](../../src-tauri/src/codex_home/cleanup.rs)：Windows `cleanup_storage` 与切库共用文件锁。来源取自应用设置，旧版仅接受默认目录，另核对当前目录和迁移记录。只处理 `sessions`、`archived_sessions` 的 `rollout-*.jsonl` 和 `attachments` 的粘贴图片。预览不删除，确认时重算两端 SHA-256 和批次指纹；不同则整批停止。每批最多 1,024 对，保持句柄锁定，按句柄永久删除旧文件，失败单独计数，已删除项不回滚。保留索引、配置、技能及其他文件，清理后不能依靠切回原目录恢复完整历史。
- [迁移](../../src-tauri/src/codex_home/storage.rs)：空目录下新建 `Xizhou`，保留原目录。跳过沙箱、临时文件夹、运行锁及 SQLite 共享内存，复制 WAL，拒绝链接；逐文件 SHA-256 校验，复查目录快照。未完成标记清除前禁止启用。扫描限制为 20 万项、64 层，统计超时显示部分结果。
- [索引定位](../../src-tauri/src/codex_home/index.rs)：0.177.4 列表路径正确不代表恢复会写新位置。仅在副本事务中重定位 `state_5.sqlite` 的 `threads.rollout_path` 并执行 `quick_check`，未知版本或越界路径阻止迁移。此处不转换历史格式、不改 JSONL；升级 Core 时重跑跨盘探针。历史粘贴图片见[客户端](app-server-client-status.md)。
- 从旧应用本地数据目录的 `codex-home` 迁移到默认目录使用同卷 `rename`，两边都有数据时拒绝合并。此操作与 Core 迁移历史格式是两件事。

### 普通对话工作目录

- [普通对话工作目录](../../src-tauri/src/workspace/mod.rs)默认使用系统文档目录下的 `Codex-Shell/YYYY-MM-DD`。选用本机文件夹或恢复默认时，验证当天目录后在同一存储锁下更新 `runtime-settings.json` 的 `workspaces` 字段，保留数据存储和清理来源。最多记录 256 个不同的自定义根，用于[历史分组](workspace-thread-status.md#侧栏收录与排序)。工作目录与内核数据目录双向检查重叠。
- 当天文件夹不可用时，返回原根路径和错误，不切回默认；内核可用进程专属临时目录启动以访问其他会话，临时目录随内核会话释放，不作为新对话目录。

## 风险与验证

- 已知问题：旧应用目录的自动迁移仍仅支持同卷。手动迁移非全局事务，需关闭其他实例；异常退出或切回可能留下副本。沙箱和绑定目录的 MCP 凭据不复制，用户配置中的绝对路径不改写。进程崩溃后不会自动恢复任务。
- 下一步：验证真实旧库迁移、沙箱管理员配置和干净 Windows 环境下的启动恢复。
- 验证证据：[多 Provider 与兼容通道](../verification/model-routing.md#协议与历史)覆盖并发、分叉、冷恢复和故障隔离。2026-12-15，0.177.4 临时库跨盘迁移、恢复、续聊和附件校验通过。Debug 哈希及探针范围见[测试与发布](testing-release-status.md#当前验证基线)。
- 相关决策：[数据隔离](../decisions/ADR-002-isolated-runtime-data.md) · [兼容更新](../decisions/ADR-003-compatible-runtime-updates.md) · [历史迁移](../decisions/ADR-005-native-history-migration.md) · [原生渠道与按需转换](../decisions/ADR-011-native-providers.md)。
