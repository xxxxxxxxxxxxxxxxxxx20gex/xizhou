import { useEffect, useMemo, useState } from "react";
import { Check, Layers, Search, X } from "lucide-react";
import type { SkillMetadata } from "../../generated/app-server/v2/SkillMetadata";
import { errorMessage } from "../../shared/errors";
import { memberKey, readGroups, skillMember } from "../extensions/pluginGroups";
import { effectiveMode, managedPackageName, readRules, type Scope } from "../extensions/pluginPolicy";
import type { ExtensionMention } from "../runtime/useAgentSession";
import { builtins, localFolder, matchesSkillQuery, skillInfo } from "./skillCatalog";
import "./CommandPanels.css";

interface Props {
  codexHome: string;
  scope?: Scope;
  selected: ExtensionMention[];
  revision: number;
  loadSkills: (forceReload?: boolean) => Promise<SkillMetadata[]>;
  onToggle: (skill: ExtensionMention) => void;
  onClose: () => void;
}

export function SkillPicker({ codexHome, scope = {}, selected, revision, loadSkills, onToggle, onClose }: Props) {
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

  const { cwd, threadId } = scope;
  const { selectable, policyError } = useMemo(() => {
    const enabled = skills.filter(skill => skill.enabled);
    const packages = new Set(enabled.map(skill => managedPackageName(skill.pluginId)).filter(name => name !== null));
    if (!packages.size) return { selectable: enabled };
    try {
      const rules = readRules(codexHome);
      const blocked = new Set([...packages].filter(name => effectiveMode(rules, name, { cwd, threadId }) === "off"));
      return { selectable: enabled.filter(skill => !blocked.has(managedPackageName(skill.pluginId) ?? "")) };
    } catch (value) {
      return { selectable: enabled.filter(skill => !managedPackageName(skill.pluginId)), policyError: errorMessage(value) };
    }
  }, [codexHome, cwd, threadId, skills]);

  const filtered = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase();
    return selectable.map(skill => {
      const folder = localFolder(skill, codexHome);
      const builtin = builtins.find(item => item.id === folder);
      return { skill, builtin, ...skillInfo(skill, builtin) };
    }).filter(row => matchesSkillQuery(normalized, row.skill, row.title, row.description, row.builtin?.title ?? "",
      "aliases" in row ? row.aliases : ""));
  }, [codexHome, query, selectable]);

  const enabled = new Map(selectable.map(item => [memberKey(skillMember(item)), item]));
  const groupRows = groups.filter(group => group.name.toLowerCase().includes(query.trim().toLowerCase()));
  return <div className="agent-command-panel skill-picker">
    <header><div><strong>Skills</strong><small>选择后会附加到下一条消息</small></div><button onClick={onClose} aria-label="关闭 Skills"><X aria-hidden="true" /></button></header>
    <div className="command-filter"><Search aria-hidden="true" /><input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索 Skills…" /></div>
    <div className="command-panel-list">
      {loading && <p>正在读取 Skills…</p>}{error && <p className="error">{error}</p>}
      {groupError && <p className="error" role="alert">{groupError}</p>}
      {policyError && <p className="error" role="alert">{policyError}</p>}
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
      {filtered.map(({ skill, title, description, source, Icon }) => {
        const active = selected.some((item) => item.path === skill.path);
        return <button key={skill.path} className={active ? "active" : ""} onClick={() => onToggle({ name: skill.name, path: skill.path })}>
          <i><Icon aria-hidden="true" /></i><span><strong>{title}</strong><small>{source && source + " · "}{description}</small></span><em>{active ? <Check aria-label="已选择" /> : "可用"}</em>
        </button>;
      })}
    </div>
  </div>;
}
