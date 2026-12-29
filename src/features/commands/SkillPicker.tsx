import { useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { Check, Layers, Search, X } from "lucide-react";
import type { SkillMetadata } from "../../generated/app-server/v2/SkillMetadata";
import { useComposerMenu } from "../composer/useComposerMenu";
import { errorMessage } from "../../shared/errors";
import { memberKey, readGroups, skillMember } from "../extensions/pluginGroups";
import type { Scope } from "../extensions/pluginPolicy";
import type { ExtensionMention } from "../runtime/sessionInput";
import { selectableSkills, skillOption } from "./skillSelection";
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
  const menu = useComposerMenu();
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
  const { selectable, policyError } = useMemo(() => selectableSkills(codexHome, { cwd, threadId }, skills),
    [codexHome, cwd, threadId, skills]);
  const options = useMemo(() => selectable.map(skill => skillOption(skill, codexHome)), [codexHome, selectable]);
  const term = query.trim().toLocaleLowerCase();
  const filtered = options.filter(option => option.matches(term));

  const enabled = new Map(options.map(({ skill, reference }) => [memberKey(skillMember(skill)), reference]));
  const groupRows = groups.filter(group => group.name.toLowerCase().includes(term));

  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    if (event.nativeEvent.isComposing) return;
    const search = event.currentTarget.querySelector("input")!;
    const fromSearch = event.target === search;
    const submit = fromSearch && event.key === "Enter";
    if (!submit && event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const rows = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>(".command-panel-list button:enabled"));
    if (submit) return rows[0]?.click();
    const index = rows.indexOf(event.target as HTMLButtonElement);
    const next = event.key === "ArrowDown" ? index + 1 : index < 0 ? rows.length - 1 : index - 1;
    (rows[next] ?? search).focus();
  }

  return <div ref={menu} className="agent-command-panel composer-command-menu skill-picker"
    role="dialog" aria-label="选择技能" onKeyDown={navigate}>
    <div className="command-filter">
      <Search aria-hidden="true" />
      <input autoFocus aria-label="搜索技能或组合" value={query} onChange={event => setQuery(event.target.value)} placeholder="搜索技能或组合" />
      <button type="button" onClick={onClose} aria-label="关闭技能选择"><X aria-hidden="true" /></button>
    </div>
    <div className="command-panel-list">
      {loading && <p>正在读取技能…</p>}{error && <p className="error">{error}</p>}
      {groupError && <p className="error" role="alert">{groupError}</p>}
      {policyError && <p className="error" role="alert">{policyError}</p>}
      {!loading && !error && !groupRows.length && !filtered.length && <p role="status">{term ? "没有匹配的技能或组合" : "暂无可用技能"}</p>}
      {!loading && !error && groupRows.map(group => {
        const refs = group.members.filter(item => item.type === "skill");
        const available = refs.flatMap(item => enabled.get(memberKey(item)) ?? []);
        const missing = available.filter(skill => !selected.some(item => item.path === skill.path));
        const mcp = group.members.length - refs.length;
        return <button type="button" key={group.id} disabled={!missing.length} onClick={() => {
          for (const reference of missing) onToggle(reference);
        }}>
          <Layers aria-hidden="true" />
          <strong>{group.name}</strong>
          <small>组合 · {available.length}/{refs.length} 个技能可用{mcp > 0 && " · MCP 沿用原配置"}</small>
          {!!available.length && !missing.length && <Check aria-label="已添加" />}
        </button>;
      })}
      {filtered.map(({ skill, reference, title, description, source, Icon }) => {
        const active = selected.some((item) => item.path === skill.path);
        const detail = source ? source + " · " + description : description;
        return <button type="button" key={skill.path} aria-pressed={active} title={title + " · " + detail}
          onClick={() => onToggle(reference)}>
          <Icon aria-hidden="true" />
          <strong>{title}</strong>
          <small>{detail}</small>
          {active && <Check aria-hidden="true" />}
        </button>;
      })}
    </div>
  </div>;
}
