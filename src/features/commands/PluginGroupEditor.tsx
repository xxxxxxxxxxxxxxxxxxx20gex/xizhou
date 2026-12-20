import { useEffect, useRef, useState } from "react";
import type { SkillMetadata } from "../../generated/app-server/v2/SkillMetadata";
import { errorMessage } from "../../shared/errors";
import type { UserMcpConfig } from "../extensions/mcpConfig";
import { memberKey, skillMember, type Member, type PluginGroup } from "../extensions/pluginGroups";
import { skillInfo } from "./skillCatalog";

interface Props {
  group: PluginGroup;
  skills: SkillMetadata[];
  readConfig: () => Promise<UserMcpConfig>;
  onSave: (group: PluginGroup | null) => void;
  onClose: () => void;
}

export function PluginGroupEditor({ group, skills, readConfig, onSave, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(group.name);
  const [selected, setSelected] = useState(() => new Map(group.members.map(ref => [memberKey(ref), ref])));
  const [servers, setServers] = useState<{name: string; enabled: boolean}[]>([]);
  const [configError, setConfigError] = useState("");
  const [error, setError] = useState("");
  const [removing, setRemoving] = useState(false);
  const [query, setQuery] = useState("");
  useEffect(() => { dialog.current?.showModal(); }, []);
  useEffect(() => {
    let active = true;
    void readConfig().then(config => {
      if (!active) return;
      setServers(Object.entries(config.servers).map(([name, value]) => ({ name, enabled: value.enabled !== false })));
      setConfigError("");
    }).catch(value => { if (active) setConfigError(errorMessage(value)); });
    return () => { active = false; };
  }, [readConfig]);

  const items = new Map<string, { ref: Member; title: string; enabled?: boolean }>();
  for (const skill of skills) {
    const ref = skillMember(skill);
    items.set(memberKey(ref), { ref, title: skillInfo(skill).title, enabled: skill.enabled });
  }
  for (const { name, enabled } of servers) {
    const ref: Member = { type: "mcp", name };
    items.set(memberKey(ref), { ref, title: name, enabled });
  }
  for (const ref of group.members) {
    if (!items.has(memberKey(ref))) items.set(memberKey(ref), { ref, title: ref.name });
  }

  function submit() {
    try {
      onSave(removing ? null : { id: group.id || crypto.randomUUID(), name: name.trim(), members: [...selected.values()] });
      dialog.current?.close();
    } catch (value) { setError(errorMessage(value)); }
  }

  return <dialog ref={dialog} className="plugin-skill-dialog plugin-group-editor" aria-labelledby="group-title"
    onClose={onClose} onKeyDown={event => event.stopPropagation()}>
    <header><h2 id="group-title">{removing ? "删除组合？" : group.id ? "编辑组合" : "新建组合"}</h2></header>
    {removing ? <p>仅删除「{group.name}」的组合记录，保留技能和 MCP 配置。</p> : <>
      <input autoFocus aria-label="组合名称" placeholder="组合名称" maxLength={48} value={name} onChange={e => setName(e.target.value)} />
      <input type="search" aria-label="查找成员" placeholder="查找技能或 MCP" value={query} onChange={e => setQuery(e.target.value)} />
      {configError && <p className="error" role="alert">无法读取 MCP 配置：{configError}</p>}
      <div className="plugin-group-members">
        {Array.from(items, ([key, { ref, title, enabled }]) => {
          const source = ref.type === "mcp" ? "MCP · 用户配置" : (ref.pluginId ? ref.pluginId + " · " : "") + ref.path;
          if (!(title + " " + ref.name + " " + source).toLowerCase().includes(query.trim().toLowerCase())) return null;
          return <label key={key}>
            <input type="checkbox" checked={selected.has(key)} onChange={() => {
              const next = new Map(selected);
              if (!next.delete(key)) next.set(key, ref);
              setSelected(next);
            }} />
            <span>{title}<small>{source}</small></span>
            {!enabled && <small>{enabled === false ? "已关闭" : "未找到"}</small>}
          </label>;
        })}
      </div>
      <p>使用组合仅附加已启用的技能。独立 MCP 沿用原配置，不随组合启停。</p>
    </>}
    {error && <p className="error" role="alert">{error}</p>}
    <footer>
      {group.id && !removing && <button type="button" className="skill-management-install" onClick={() => setRemoving(true)}>删除组合</button>}
      <button type="button" className="skill-management-install" onClick={() => removing ? setRemoving(false) : dialog.current?.close()}>取消</button>
      <button type="button" className="skill-management-install" onClick={submit}>{removing ? "确认删除" : "保存 (" + selected.size + ")"}</button>
    </footer>
  </dialog>;
}
