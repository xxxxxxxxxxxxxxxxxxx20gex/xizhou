import { useEffect, useMemo, useState } from "react";
import { Check, Layers, Search, Sparkles, X } from "lucide-react";
import type { SkillMetadata } from "../../generated/app-server/v2/SkillMetadata";
import { errorMessage } from "../../shared/errors";
import { memberKey, readGroups, skillMember } from "../extensions/pluginGroups";
import type { SkillMention } from "../runtime/useAgentSession";
import { builtins, localFolder, matchesSkillQuery, skillInfo } from "./skillCatalog";
import "./CommandPanels.css";

interface Props {
  codexHome: string;
  selected: SkillMention[];
  revision: number;
  loadSkills: (forceReload?: boolean) => Promise<SkillMetadata[]>;
  onToggle: (skill: SkillMention) => void;
  onClose: () => void;
}

export function SkillPicker({ codexHome, selected, revision, loadSkills, onToggle, onClose }: Props) {
  const [skills, setSkills] = useState<SkillMetadata[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [{ groups, error: groupError }] = useState(() => readGroups(codexHome));

  useEffect(() => {
    let active = true;
    void loadSkills(true).then((items) => { if (active) { setSkills(items); setError(""); } }).catch((value) => { if (active) setError(errorMessage(value)); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [loadSkills, revision]);

  const filtered = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase();
    return skills.filter(skill => skill.enabled).map(skill => {
      const folder = localFolder(skill, codexHome);
      const builtin = builtins.find(item => item.id === folder);
      return { skill, builtin, ...skillInfo(skill, builtin) };
    }).filter(row => matchesSkillQuery(normalized, row.skill, row.title, row.description, row.builtin?.title ?? ""));
  }, [codexHome, query, skills]);

  const enabled = new Map(skills.filter(item => item.enabled).map(item => [memberKey(skillMember(item)), item]));
  const groupRows = groups.filter(group => group.name.toLowerCase().includes(query.trim().toLowerCase()));
  return <div className="agent-command-panel skill-picker">
    <header><div><strong>Skills</strong><small>选择后会附加到下一条消息</small></div><button onClick={onClose} aria-label="关闭 Skills"><X aria-hidden="true" /></button></header>
    <div className="command-filter"><Search aria-hidden="true" /><input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索 Skills…" /></div>
    <div className="command-panel-list">
      {loading && <p>正在读取 Skills…</p>}{error && <p className="error">{error}</p>}
      {groupError && <p className="error" role="alert">{groupError}</p>}
      {!loading && !error && !groupRows.length && !filtered.length && <p>没有可用的 Skill。</p>}
      {!loading && !error && groupRows.map(group => {
        const refs = group.members.filter(item => item.type === "skill");
        const available = refs.flatMap(item => enabled.get(memberKey(item)) ?? []);
        const missing = available.filter(skill => !selected.some(item => item.path === skill.path));
        const mcp = group.members.length - refs.length;
        return <button key={group.id} disabled={!missing.length} onClick={() => {
          for (const { name, path } of missing) onToggle({ name, path });
        }}>
          <i><Layers aria-hidden="true" /></i>
          <span><strong>{group.name}</strong><small>组合 · {available.length}/{refs.length} 个技能可用{mcp > 0 && " · MCP 沿用原配置"}</small></span>
          <em>{missing.length ? "添加" : available.length ? "已添加" : "无可添加项"}</em>
        </button>;
      })}
      {filtered.map(({ skill, title, description }) => {
        const active = selected.some((item) => item.path === skill.path);
        return <button key={skill.path} className={active ? "active" : ""} onClick={() => onToggle({ name: skill.name, path: skill.path })}>
          <i><Sparkles aria-hidden="true" /></i><span><strong>{title}</strong><small>{skill.pluginId ? `${skill.pluginId.split("@")[0]} · ` : ""}{description}</small></span><em>{active ? <Check aria-label="已选择" /> : "可用"}</em>
        </button>;
      })}
    </div>
  </div>;
}
