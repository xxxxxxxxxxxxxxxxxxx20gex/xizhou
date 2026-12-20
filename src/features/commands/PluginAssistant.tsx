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
  session: Pick<AgentSession, "codexHome" | "extensions" | "listSkills" | "extensionsChanged">;
  ask: PluginAgent;
  initial?: string;
  onClose: () => void;
}

const labels = { install: "安装", update: "更新", remove: "卸载", configure: "更改全局策略", group: "创建组合" };

export function PluginAssistant({ session, ask, initial, onClose }: Props) {
  const { extensions, codexHome } = session;
  const dialog = useRef<HTMLDialogElement>(null);
  const abort = useRef<AbortController | null>(null);
  const [prompt, setPrompt] = useState(initial ?? "");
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
      const saved = readGroups(codexHome);
      if (saved.error) throw Error(saved.error);
      groups.current = saved.groups;
      packages.current = await extensions.listPackages();
      const text = prompt.trim();
      if (/^(https:\/\/github\.com\/\S+|[a-z]:[\\/].*)$/i.test(text)) {
        setProposal({ action: "install", source: text });
        return;
      }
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

  async function inspect() {
    if (!source) return;
    setBusy("inspect"); setError("");
    try {
      const prepared = await preparePackage(codexHome, source);
      if (!dialog.current?.open || abort.current?.signal.aborted) { await discardPackage(prepared); return; }
      if (previous ? previous.name !== prepared.package.name : packages.current.some(p => p.name === prepared.package.name)) {
        await discardPackage(prepared);
        throw Error(previous ? "来源中的插件与要更新的插件不同。" : "已有同名插件，请明确要求更新。");
      }
      pending.current = prepared;
      setPreview(prepared);
    } catch (value) { setError(errorMessage(value)); }
    finally { setBusy(null); }
  }

  async function reset() {
    setError("");
    try {
      if (pending.current) await discardPackage(pending.current);
      pending.current = undefined;
      setPreview(undefined); setProposal(undefined);
    } catch (e) { setError(errorMessage(e)); }
  }

  async function confirm() {
    if (!proposal || busy || applying.current) return;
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
        await extensions.changePackage(codexHome, previous ? { previous, candidate: preview } : { candidate: preview });
        pending.current = undefined;
      } else throw Error("需要先检查来源。");
      session.extensionsChanged();
      setAnswer(labels[proposal.action] + "成功。");
      setPreview(undefined); setProposal(undefined); setPrompt("");
    } catch (value) { setError(errorMessage(value)); }
    finally { applying.current = false; setBusy(null); }
  }

  return <dialog ref={dialog} aria-label="插件助手" className="plugin-skill-dialog plugin-group-editor plugin-assistant"
    onClose={onClose} onCancel={e => { if (busy === "apply") e.preventDefault(); }}
    onKeyDown={e => e.stopPropagation()}>
    <header><h2>插件助手</h2></header>
    {!proposal ? <>
      <textarea autoFocus aria-label="插件需求" rows={3} maxLength={3000} value={prompt} disabled={!!busy}
        placeholder="描述要做的事，或直接粘贴 GitHub 仓库、ZIP、目录路径"
        onChange={e => setPrompt(e.target.value)} />
      {answer && <div className="plugin-assistant-result" role="status">{answer}</div>}
    </> : <div className="plugin-assistant-result">
      <strong>{labels[proposal.action]} {preview?.package.name ?? previous?.name}</strong>
      {proposal.action === "group" && <>
        <p>{proposal.group.name} · 仅添加引用</p>
        {proposal.group.members.map((ref, i) => <p key={i}>{ref.name} · {ref.type === "skill" ? ref.path : "用户 MCP"}</p>)}
      </>}
      {proposal.action === "configure" && <p>{modeLabels[proposal.mode]} · 已设置的项目或会话规则优先</p>}
      {previous && <p>已安装 {previous.version} · {previous.source}</p>}
      {source && <p>来源：{source}</p>}

      {preview && <>
        <p>版本 {preview.package.version} · {preview.package.skills.length} 个技能 · {preview.package.resources} 个附属文件</p>
        <p>{preview.package.skills.join("、")}</p>
        <p>技能可向模型提供指令，附属文件可能包含脚本。仅安装可信来源。不会启用 MCP 或授予额外执行权限。</p>
        <details><summary>内容摘要</summary><code>{preview.package.digest}</code></details>
      </>}
      {proposal.action === "remove" && <p>将移除内核缓存和栖舟保留的副本。原始来源和组合引用不删除。</p>}
    </div>}
    {error && <p className="error" role="alert">{error}</p>}
    <footer>
      {proposal ? <button type="button" className="skill-management-install" disabled={!!busy} onClick={() => void reset()}>取消</button>
        : <button type="button" className="skill-management-install"
          onClick={() => dialog.current?.close()}>{busy === "plan" ? "停止" : "关闭"}</button>}
      {proposal ? source && !preview
        ? <button type="button" className="skill-management-install" disabled={!!busy} onClick={() => void inspect()}>{busy ? "检查中…" : "检查来源"}</button>
        : <button type="button" className="skill-management-install" disabled={!!busy} onClick={() => void confirm()}>{busy ? "处理中…" : "确认" + labels[proposal.action]}</button>
        : <button type="button" className="skill-management-install" disabled={!!busy || !prompt.trim() || !codexHome} onClick={() => void plan()}>{busy ? "分析中…" : "继续"}</button>}
    </footer>
  </dialog>;
}
