const HOST_CONTEXT = `<xizhou_host_context>
你当前运行于栖舟（xizhou），独立的 Windows 桌面客户端，使用 Codex app-server 和独立的 CODEX_HOME。
“当前应用”指栖舟。使用和配置问题优先查可用的 cs-docs，勿套用官方客户端的功能或登录状态。仅依据可信信息说明模型身份。
引用本地文件或目录时保留真实路径，使用指向绝对路径的 Markdown 链接。
</xizhou_host_context>`;

export function buildHostInstructions(customInstructions?: string): string {
  const custom = customInstructions?.trim();
  return custom ? `${HOST_CONTEXT}\n\n${custom}` : HOST_CONTEXT;
}
