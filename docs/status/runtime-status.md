# Codex Runtime 状态

- 模块职责：选择、验证和启动原版 `codex.exe` 及其同源配套程序，隔离运行目录和子进程环境。
- 当前状态：开发版暂存版本和四个文件的 SHA-256 以 [Runtime 清单](../../bundled/runtime-manifest.json) 为准。二进制不进入 Git；公开包版本见[最近发布](testing-release-status.md#最近发布)。
- 最近变更：宿主将智谱与百炼的[同站接口路径](../model-protocols.md#原厂接口依据)传入兼容组件。直连、兼容转发和智能命名共用 Responses 根地址解析，保留渠道凭据归属。
- 退出与更新：主窗口独占更新下载，可取消；验签后暂存在匿名临时文件，安装前核对摘要，不把路径或安装包交给前端。主窗口收起不停止执行核心。主动退出与[更新安装](../../src-tauri/src/application_update.rs)在工作线程先终止并等待子进程退出，`RunEvent::Exit` 仅兜底。启动核心、修改数据目录、清理和退出互斥；退出遇忙时提示重试，不等待迁移完成。安装器启动失败会尝试恢复主窗并允许重新连接。
- 最后更新：2026-12-24

## 内核来源

| 阶段 | 查找规则 |
| --- | --- |
| [构建前暂存](../../scripts/stage-runtime.ps1) | 显式 `-Source` 只检查指定候选。未指定时，依次尝试 `CODEX_SHELL_RUNTIME`、`%USERPROFILE%\.codex\plugins\.plugin-appserver\codex.exe`、PATH 中的 `codex` 和已暂存文件，选取首个能返回有效 `codex-cli` 版本的候选。 |
| [应用启动](../../src-tauri/src/runtime/mod.rs) | 优先用 `CODEX_SHELL_RUNTIME` 指定的文件或目录，相对路径按启动工作目录解析；指定失效直接报错。未指定时先找应用同目录的 `codex.exe`，再找 PATH。 |

[升级内核](../../README.md#升级内核)时要区分暂存和实际启动。四协议探针使用已暂存的 Core，应用启动时可由 `CODEX_SHELL_RUNTIME` 覆盖，且不会对覆盖路径重跑协议门禁。排查时先核对运行进程的实际路径，再对照清单。使用官方安装目录中的二进制不会复用其登录状态或数据目录。

- 暂存要求三个配套程序来自同一文件组，支持同目录和 `codex-resources` 布局。检查现有生成文件及源码调用／订阅，允许新增协议，不自动重新生成类型。变更生成基线见[协议状态](protocol-status.md)。
- `pnpm desktop:build` 不自动暂存 Core。Tauri 只复制[清单](../../src-tauri/tauri.conf.json)内逐项登记的技能与插件资源，新增文件需同步清单。Debug 构建后核对 Core、配套程序和[随包技能](../../scripts/sync-debug-skills.mjs)的哈希，仅清理 Debug 技能资源中的多余项。`pnpm release:package` 会重新暂存，需再次核实来源。操作见[升级内核](../../README.md#升级内核)和[发布说明](../../README.md#发布-windows-安装包)。
- Tauri 开发和构建前单独准备并校验 `rg.exe`。启动时只将应用目录前置到子进程 PATH，缺少工具时报错。仅随包内核清除继承的 `CODEX_WINDOWS_REGISTERED_CORE` 选择标记。

## 启动与目录

- 当前接口：[进程入口](../../src-tauri/src/app_server/mod.rs)的 `app_server_start` / `app_server_stop` 按代际管理唯一 Core 和可选兼容组件。`app_server_arguments` 保持 `codex_shell_gateway` 和 Responses。无可用渠道时不启动。仅在 `routed` 关闭且全部模型使用 Responses 时直接连接，Core 使用渠道密钥。曾启用渠道标识的配置即使只剩一站也经过本机组件。启用组件时只给 Core 临时令牌。保存与失败恢复见[模型配置](model-config-status.md)。
- [兼容组件](../../src-tauri/src/app_server/bridge.rs)用于多渠道来源区分、非 Responses 协议或同一模型的多接口选路。仅从应用同目录启动，5 秒内通过管道接收有密钥的渠道和路由表，在 IPv4 回环随机端口握手。停机、重启、启动失败和对应代际的 Core 输出关闭时回收。宿主退出后 stdin 断开自退。失败不切换渠道。
- [转发](../../bridge/forward.go)使用已匹配的目标。[协议契约](../model-protocols.md#转换与传输)定义鉴权、终止条件和 SDK 边界。转换前移除继承的 `reasoning` 和 `service_tier`。仅显式配置的[强度](../model-protocols.md#高级设置与请求字段)参与转换。Chat 和 Gemini 复用 SDK 映射，Messages 转换后仅写原生强度，Responses 保留原参数。401、403 和 404 提示检查渠道权限或模型地址，不回显上游错误正文。最多并发 8 个请求，单请求和响应各限 32 MiB，单个转换事件限 4 MiB。非 Responses 不支持远程压缩。
- 显式模型清单或回环组件会关闭 Core 的 `api_key_model_discovery`，避免恢复历史等待第三方目录。回环模式还关闭请求和流重试。[路由处理](../../bridge/routing.go)将渠道与协议限定的别名还原为原始 ID。多渠道另剥离上游会话状态，仅向原渠道还原可复用的加密内容。遇到无法转移的压缩历史、仅靠上游状态续接的请求时停止发送。见[路由决策](../decisions/ADR-009-conversation-model-routing.md)。
- [目录准备](../../src-tauri/src/catalog.rs)在只有 DeepSeek 时使用随包目录。与其他厂商共用内核时，以 `debug models --bundled` 读取 Core 本机目录，合并 DeepSeek 元数据再注入 `model_catalog_json`。单站 DeepSeek 在启动参数中禁用 `web_search`，多渠道仅对 DeepSeek 路由过滤该工具。
- Windows 启动参数 `-c features.prefer_mxc=true` 仅表达偏好，实际选择和回退由 Core 决定，不改写 `windows.sandbox` 或会话权限。每次连接检查 `windowsSandbox/readiness`，忽略切库前的迟到结果。仅在未配置或需要更新时提供 `elevated` 配置入口；MXC 不是配置 RPC 的模式。
- [目录解析](../../src-tauri/src/codex_home/mod.rs)：默认 `%USERPROFILE%\.codex-shell`，不能与官方 `.codex` 重叠。`storage_info` 统计当前目录并检查清理资格。`set_codex_home` 在执行核心停止期间独占切换，原子替换 `runtime-settings.json`。读取失败仍可仅切换，不合并；已连接时重连失败尝试切回，离线切换不启动 Core，见[历史重置](workspace-thread-status.md#目录与历史)。
- [可选清理](../../src-tauri/src/codex_home/cleanup.rs)：Windows `cleanup_storage` 与切库共用文件锁。来源取自应用设置，旧版仅接受默认目录，另核对当前目录和迁移记录。只处理 `sessions`、`archived_sessions` 的 `rollout-*.jsonl` 和 `attachments` 的粘贴图片。预览不删除，确认时重算两端 SHA-256 和批次指纹；不同则整批停止。每批最多 1,024 对，保持句柄锁定，按句柄永久删除旧文件，失败单独计数，已删除项不回滚。保留索引、配置、技能及其他文件，清理后不能依靠切回原目录恢复完整历史。
- [迁移](../../src-tauri/src/codex_home/storage.rs)：空目录下新建 `Xizhou`，保留原目录。跳过沙箱、临时文件夹、运行锁及 SQLite 共享内存，复制 WAL，拒绝链接；逐文件 SHA-256 校验，复查目录快照。未完成标记清除前禁止启用。扫描限制为 20 万项、64 层，统计超时显示部分结果。
- [索引定位](../../src-tauri/src/codex_home/index.rs)：0.177.4 列表路径正确不代表恢复会写新位置。仅在副本事务中重定位 `state_5.sqlite` 的 `threads.rollout_path` 并执行 `quick_check`，未知版本或越界路径阻止迁移。此处不转换历史格式、不改 JSONL；升级 Core 时重跑跨盘探针。历史粘贴图片见[客户端](app-server-client-status.md)。
- 从旧应用本地数据目录的 `codex-home` 迁移到默认目录使用同卷 `rename`，两边都有数据时拒绝合并。此操作与 Core 迁移历史格式是两件事。
- [普通对话工作目录](../../src-tauri/src/workspace/mod.rs)默认使用系统文档目录下的 `Codex-Shell/YYYY-MM-DD`。选用本机文件夹或恢复默认时，验证当天目录后在同一存储锁下更新 `runtime-settings.json` 的 `workspaces` 字段，保留数据存储和清理来源。最多记录 256 个不同的自定义根，用于[历史分组](workspace-thread-status.md#侧栏收录与排序)。工作目录与内核数据目录双向检查重叠。
- 当天文件夹不可用时，返回原根路径和错误，不切回默认；内核可用进程专属临时目录启动以访问其他会话，临时目录随内核会话释放，不作为新对话目录。

## 风险与验证

- 已知问题：旧应用目录的自动迁移仍仅支持同卷。手动迁移非全局事务，需关闭其他实例；异常退出或切回可能留下副本。沙箱和绑定目录的 MCP 凭据不复制，用户配置中的绝对路径不改写。进程崩溃后不会自动恢复任务。
- 下一步：验证真实旧库迁移、沙箱管理员配置和干净 Windows 环境下的启动恢复。
- 验证证据：[2026-12-23 多协议验证](../verification/model-routing.md)覆盖原生直连、同名模型并发、同进程切站和冷恢复。2026-12-15，0.177.4 临时库跨盘迁移、恢复、续聊和附件校验通过。Debug 哈希及探针范围见[测试与发布](testing-release-status.md#当前验证基线)，不等于真实模型或完整用户库验收。
- 相关决策：[数据隔离](../decisions/ADR-002-isolated-runtime-data.md) · [兼容更新](../decisions/ADR-003-compatible-runtime-updates.md) · [历史迁移](../decisions/ADR-005-native-history-migration.md) · [会话选模与路由](../decisions/ADR-009-conversation-model-routing.md)。
