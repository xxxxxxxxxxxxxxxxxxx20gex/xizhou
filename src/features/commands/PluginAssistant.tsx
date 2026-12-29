import { useEffect, useRef, useState } from "react";
import type { PluginAgent } from "@xizhou/plugin-api";
import type { AgentSession } from "../runtime/useAgentSession";
import { errorMessage } from "../../shared/errors";
import { planPluginChange, type Proposal } from "../extensions/planPluginChange";
import { readGroups, saveGroups, type PluginGroup } from "../extensions/pluginGroups";
import { discardPackage, preparePackage, type PersonalPackage, type PreparedPackage } from "../extensions/pluginPackages";
import { modeLabels, writeRule } from "../extensions/pluginPolicy";
import "./ExtensionManagement.css";

interface Props {
  session: Pick<AgentSession, "codexHome" | "listSkills" | "extensionsChanged"> & {
    extensions: Pick<AgentSession["extensions"], "listPackages" | "readMcpConfig" | "changePackage">;
  };
  ask: PluginAgent;
  initial?: string | PersonalPackage;
  onClose: () => void;
}

const labels = { install: "安装", update: "更新", remove: "卸载", configure: "更改全局策略", group: "创建组合" };

export function PluginAssistant({ session, ask, initial, onClose }: Props) {
  const { extensions, codexHome } = session;
  const dialog = useRef<HTMLDialogElement>(null);
  const abort = useRef<AbortController | null>(null);
  const [selected, setSelected] = useState(typeof initial === "object" ? initial : null);
  const [prompt, setPrompt] = useState(typeof initial === "string" ? initial : "");
  const [approved, setApproved] = useState<string>();
  const [proposal, setProposal] = useState<Proposal>();
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"plan" | "inspect" | "apply" | null>(null);
  const [preview, setPreview] = useState<PreparedPackage>();
  const pending = useRef<PreparedPackage | undefined>(undefined);
  const applying = useRef(false);
  const groups = useRef<PluginGroup[]>([]);
  const packages = useRef<PersonalPackage[]>([]);
  const source = proposal && "source" in proposal ? proposal.source : undefined;
  const previous = proposal && "previous" in proposal ? proposal.previous : undefined;
  const services = preview?.package.mcpServers ?? [];
  const needsConsent = services.length > 0 && approved !== preview?.package.digest;
  const direct = /^(https?:\/\/|[a-z]:[\\/]|\\\\)/i.test(prompt.trim());
  const title = proposal ? labels[proposal.action] + " " + (preview?.package.name ?? previous?.name ?? "")
    : selected?.name ?? (initial ? "管理插件" : "安装插件");

  useEffect(() => {
    dialog.current?.showModal();
    return () => {
      abort.current?.abort();
      if (pending.current && !applying.current) void discardPackage(pending.current).catch(() => console.warn("未能释放插件预览"));
    };
  }, []);

  async function plan() {
    const controller = new AbortController();
    abort.current = controller;
    setBusy("plan"); setError(""); setAnswer("");
    try {
      const text = prompt.trim();
      packages.current = await extensions.listPackages();
      controller.signal.throwIfAborted();
      if (direct) {
        await inspect({ action: "install", source: text });
        return;
      }
      const saved = readGroups(codexHome);
      if (saved.error) throw Error(saved.error);
      groups.current = saved.groups;
      const [skills, config] = await Promise.allSettled([session.listSkills(), extensions.readMcpConfig()]);
      controller.signal.throwIfAborted();
      const result = await planPluginChange(ask, controller.signal, text, {
        packages: packages.current, groups: saved.groups,
        skills: skills.status === "fulfilled" ? skills.value : null,
        servers: config.status === "fulfilled" ? Object.keys(config.value.servers) : null,
      });
      if (result.missingMembers.length) setError("未能读取" + result.missingMembers.join("和") + "，仅列出可用成员。");
      setProposal(result.proposal);
      setAnswer(result.proposal ? "" : result.answer || "未生成操作，请说明要管理的插件。");
    } catch (value) {
      if (!controller.signal.aborted) setError(errorMessage(value));
    } finally { setBusy(null); }
  }

  async function inspect(change: Extract<Proposal, { action: "install" | "update" }>) {
    const previous = change.action === "update" ? change.previous : undefined;
    setApproved(undefined);
    setBusy("inspect"); setError("");
    try {
      const prepared = await preparePackage(codexHome, change.source);
      if (!dialog.current?.open || abort.current?.signal.aborted) { await discardPackage(prepared); return; }
      if (previous ? previous.name !== prepared.package.name : packages.current.some(p => p.name === prepared.package.name)) {
        await discardPackage(prepared);
        throw Error(previous ? "来源中的插件与要更新的插件不同。" : "已有同名插件，请点击已安装的插件检查更新。");
      }
      if (previous?.digest === prepared.package.digest && previous.source === prepared.package.source) {
        await discardPackage(prepared);
        setAnswer("已是当前版本。");
        setProposal(undefined);
        return;
      }
      pending.current = prepared;
      setProposal(change);
      setPreview(prepared);
    } catch (value) { setError(errorMessage(value)); }
    finally { setBusy(null); }
  }

  async function reset() {
    setError("");
    try {
      if (pending.current) await discardPackage(pending.current);
      pending.current = undefined;
      setApproved(undefined);
      setPreview(undefined); setProposal(undefined);
    } catch (e) { setError(errorMessage(e)); }
  }

  async function confirm() {
    if (!proposal || busy || applying.current || needsConsent) return;
    applying.current = true;
    setBusy("apply"); setError("");
    try {
      if (proposal.action === "group") {
        saveGroups(codexHome, groups.current, [...groups.current, proposal.group]);
      } else if (proposal.action === "configure") {
        writeRule(codexHome, proposal.previous.name, "global", proposal.mode);
      } else if (proposal.action === "remove") {
        await extensions.changePackage(codexHome, { previous: proposal.previous });
      } else if (preview) {
        await extensions.changePackage(codexHome, { previous, candidate: preview, approvedMcpDigest: approved });
        pending.current = undefined;
      } else throw Error("需要先检查来源。");
      session.extensionsChanged();
      setSelected(null);
      setApproved(undefined);
      setAnswer(labels[proposal.action] + "成功。");
      setPreview(undefined); setProposal(undefined); setPrompt("");
    } catch (value) { setError(errorMessage(value)); }
    finally { applying.current = false; setBusy(null); }
  }

  return <dialog ref={dialog} aria-labelledby="plugin-change-title" className="plugin-skill-dialog plugin-group-editor plugin-assistant"
    onClose={onClose} onCancel={e => { if (busy === "apply") e.preventDefault(); }}
    onKeyDown={e => e.stopPropagation()}>
    <header><h2 id="plugin-change-title">{title}</h2></header>
    {!proposal && selected ? <div className="plugin-assistant-result">
      <p>版本 {selected.version} · {selected.source}</p>
      {answer && <p role="status">{answer}</p>}
      {!!selected.skills.length && <p>技能：{selected.skills.join("、")}</p>}
      {!!selected.mcpServers?.length && <>
        <p>已授权的 MCP 服务：{selected.mcpServers.join("、")}</p>
        <p>禁用只影响对话选择。卸载可撤销启动授权，已启动的服务可能驻留至退出栖舟。</p>
      </>}
    </div> : !proposal ? <>
      <textarea autoFocus aria-label="插件需求" rows={3} maxLength={3000} value={prompt} disabled={!!busy}
        placeholder="粘贴 GitHub 仓库链接、本机 ZIP 或文件夹路径"
        onChange={e => { setPrompt(e.target.value); setAnswer(""); setError(""); }} />
      {!answer && <p>{direct ? "仅检查来源，确认后才会安装。" : "也可以问 AI，例如「列出已安装的插件」。请勿发送凭据。"}</p>}
      {answer && <div className="plugin-assistant-result" role="status">{answer}</div>}
    </> : <div className="plugin-assistant-result">
      {proposal.action === "group" && <>
        <p>{proposal.group.name} · 仅添加引用</p>
        {proposal.group.members.map((ref, i) => <p key={i}>{ref.name} · {ref.type === "skill" ? ref.path : "用户 MCP"}</p>)}
      </>}
      {proposal.action === "configure" && <p>{modeLabels[proposal.mode]} · 已设置的项目或会话规则优先</p>}
      {previous && <p>已安装 {previous.version} · {previous.source}</p>}
      {source && previous?.source !== source && <p>来源：{source}</p>}

      {preview && <>
        <p>版本 {preview.package.version}{!!preview.package.resources && " · " + preview.package.resources + " 个附属文件"}</p>
        {!!preview.package.skills.length && <>
          <p>技能：{preview.package.skills.join("、")}</p>
          <p>技能会向模型提供指令，可能包含脚本。仅安装可信来源。</p>
        </>}
        {!!previous?.mcpServers?.length && <p>原服务：{previous.mcpServers.join("、")}。替换后原进程可能仍驻留。</p>}
        <details><summary>内容摘要</summary><code>{preview.package.digest}</code></details>
        {!!services.length && <div className="plugin-consent">
          <strong>此版本需要启动本机 MCP 服务</strong>
          {services.map(name => {
            const launch = preview.services?.[name];
            return <p key={name}>{name}<code>{launch ? [launch.command, ...launch.args].map(part => JSON.stringify(part)).join(" ") : "无法读取命令"}</code></p>;
          })}
          <p>服务以你的系统权限运行，可能在使用前启动并后台驻留。按需或禁用不保证停止。</p>
          <label><input type="checkbox" checked={!needsConsent} disabled={!!busy}
            onChange={event => setApproved(event.target.checked ? preview.package.digest : undefined)} />允许启动以上服务</label>
        </div>}
      </>}
      {proposal.action === "remove" && <>
        <p>将移除内核缓存和栖舟保留的副本。原始来源和组合引用不删除。</p>
        {!!previous?.mcpServers?.length && <p>撤销 {previous.mcpServers.join("、")} 的启动授权。已启动的服务可能驻留至退出栖舟。</p>}
      </>}
      {proposal.action === "configure" && !!previous?.mcpServers?.length && <p>更改使用方式不会撤销 MCP 启动授权。</p>}
    </div>}
    {error && <p className="error" role="alert">{error}</p>}
    <footer>
      {!proposal && selected && <button type="button" className="skill-management-install" disabled={!!busy}
        onClick={() => { setError(""); setProposal({ action: "remove", previous: selected }); }}>卸载</button>}
      {proposal ? <button type="button" className="skill-management-install" disabled={!!busy} onClick={() => void reset()}>取消</button>
        : <button type="button" className="skill-management-install"
          onClick={() => dialog.current?.close()}>{busy === "plan" ? "停止" : "关闭"}</button>}
      {proposal ? "source" in proposal && !preview
        ? <button type="button" className="skill-management-install" disabled={!!busy} onClick={() => void inspect(proposal)}>{busy ? "检查中…" : "检查来源"}</button>
        : <button type="button" className="skill-management-install" data-destructive={proposal.action === "remove"}
          disabled={!!busy || needsConsent} onClick={() => void confirm()}>{busy ? "处理中…" : "确认" + labels[proposal.action]}</button>
        : selected ? <button type="button" className="skill-management-install" disabled={!!busy}
          onClick={() => void inspect({action: "update", previous: selected, source: selected.source})}>{busy ? "检查中…" : "检查更新"}</button>
        : <button type="button" className="skill-management-install" disabled={!!busy || !prompt.trim() || !codexHome} onClick={() => void plan()}>
          {busy ? direct ? "检查中…" : "分析中…" : direct || !prompt.trim() ? "检查来源" : "询问 AI"}
        </button>}
    </footer>
  </dialog>;
}
