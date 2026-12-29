# 凭据安全状态

- 模块职责：在 Windows Credential Manager 保存渠道 API Key，仅在后端读取并注入授权子进程。
- 当前状态：Windows 凭据管理器中，服务 `com.codexshell.desktop` 下的 `provider-channel-credentials` 按渠道 ID 保存密钥。前端只可提交密钥和查询存在性。MCP Token 通过独立环境变量注入。
- 最近变更：获取模型不再补查匿名目录。所有目录请求都使用当前渠道的凭据。
- 最后更新：2026-12-27

## 渠道凭据

- [宿主](../../src-tauri/src/app_server/providers.rs)按当前进程代际持有渠道快照。Core 通过 `env_key` 取各站原生密钥或本机临时令牌。保留用户排除规则，并将 `XIZHOU_KEY_*` 从 Core 启动的命令环境中排除。转换和旧路由使用不同令牌。宿主以专用管道传入令牌、路由和所需密钥，组件只回传本机端口。转换进程排除纯原生渠道，旧历史进程按原表加载。两者清空继承环境，只保留系统与临时路径，不走外部代理或重定向。
- [诊断过滤](../../src-tauri/src/app_server/diagnostics.rs)先去除 ANSI 样式，再匹配当前进程加载的渠道密钥、MCP 和桥接令牌，以及常见认证头、敏感字段和带凭据的 URL。命中时整行替换，再向主窗口发送 `app-server://log`。范围限于宿主转发的 stderr，不改协议正文、Core 自管日志或第三方日志。
- 渠道绑定：自动获取目录使用新输入的密钥和当前地址。读取已保存密钥获取目录须手动触发。获取目录和直连命名仅在渠道 ID 与已保存地址一致时复用密钥，忽略首尾空白与地址末尾的 `/`。经本机组件命名时沿用首轮模型的路由，组件退出不回退其他渠道。改址或复用旧 ID 时不能沿用旧密钥。
- 迁移边界：v1 按 `<vendor>-legacy` 生成稳定 ID，保留 `settings.v1.bak.json`；新映射及配置成功写入后才删除旧凭据。备份或落盘失败上报且保留旧凭据，重试不会生成另一个随机身份。首次启动也先持久化默认渠道身份。
- 当前接口：`save_model_settings`、`channel_secret_presence`、[后端密钥匹配](../../src-tauri/src/config/channel_keys.rs)、`migrate_legacy_channel_secret`。
- 渠道安全边界：Key 不进入源码、普通配置、日志、命令行参数或前端回读。[目录请求](../../src-tauri/src/channel_probe.rs)只返回状态、数量、模型 ID、展示分类和必要的鉴权方式标记。返回前检查模型 ID 和厂商字段是否回显密钥，不转发原始响应。
- 保存时先检查配置及预期版本，持有凭据锁完成密钥更新和配置提交；配置失败恢复旧映射，回滚失败显式报错。配置通过同目录临时文件原子替换。

## MCP 与凭证技能

- `save_mcp_secret` 管理 MCP Token，后端在[启动 Core 时](../../src-tauri/src/app_server/mod.rs)用 [`read_environment`](../../src-tauri/src/mcp_credentials.rs) 注入。
- MCP 保存边界：与渠道配置事务不同，MCP 依次写 Core 配置、写／删系统凭据、重载；重载失败不跳过凭据处理，配置被上层覆盖作为警告返回。凭据失败时配置可能已落盘，界面明确报告并提供重新编辑或删除重试，不能保证跨存储原子性。远程地址在新增／编辑及启用写入边界要求 HTTPS，HTTP 只允许本机回环。
- [MCP 表单](../../src/features/extensions/mcpDraft.ts)拒绝手动引用 `OPENAI_API_KEY`、`XIZHOU_KEY_*` 和 `CS_MCP_*`，按常见敏感键名拦截新增明文值，已有匹配项不在表单回显。参数、固定变量和固定头仍为明文，不能依靠键名识别所有秘密。跨来源改址时阻止同时提交 Bearer 和请求头。更改认证方式只改引用，删除服务器才清除栖舟保存的 Token。运行中内核的环境在重启后才更新。
- 可选[凭证技能](../../bundled/skills/local-credential-memory/SKILL.md)：内置指令默认关闭，既有启停状态以 Core 回执为准。[本地明文文件](../user-guide.md#技能)独立于系统凭据库。查询只检查记录，不联网；读取或临时使用不代表同意保存。按服务、环境、账号及连接地址辨别同名记录，来源冲突时不自动合并或覆盖。删除本地条目不等于服务端撤销。以上是技能指令，不是新的后端权限控制。[打包检查](../windows-release.md#打包隐私检查)只允许随附技能文件，不提供渠道密钥导出，不自动读取官方 Codex 的存储。

## 风险与验证

- 已知问题：文件系统和系统凭据无法在崩溃时保证同时提交。断电、强制退出或补偿失败后可能需重新保存密钥。v1 迁移最后一步删除失败时，新配置已有效，旧凭据可能残留。单条映射受 Windows 凭据容量限制。
- 下一步：人工验证真实系统凭据增删、迁移及容量边界；不为测试改动现有用户密钥。
- 验证证据：2026-12-27，Rust 单测覆盖带控制字符的密钥、认证头和 URL 脱敏以及普通错误保留。回环覆盖同一连接交替使用两把密钥且不追加匿名请求、目录回显拦截、站点前缀与原生目录鉴权。内存替身和临时目录覆盖地址绑定、孤立密钥、迁移、持久化失败与补偿。未在真实系统凭据库做增删或故障注入。[跨渠道隔离验证](../verification/model-routing.md#协议与历史)
- 相关决策：[数据隔离](../decisions/ADR-002-isolated-runtime-data.md) · [原生 Provider 的凭据归属](../decisions/ADR-011-native-providers.md) · [沿用的渠道和模型身份规则](../decisions/ADR-009-conversation-model-routing.md)。
