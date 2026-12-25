import type { ReactElement } from "react";
import { ChevronRight, Plus, Trash2 } from "lucide-react";
import type { SkillMetadata } from "../../generated/app-server/v2/SkillMetadata";
import { CompactIconButton } from "../../shared/CompactIconButton";
import type { CatalogSource } from "./CatalogTabs";
import { builtinPlugins } from "../extensions/builtinPlugins";
import { builtins, localFolder, matchesSkillQuery, skillInfo, type Builtin } from "./skillCatalog";
import { SkillUpdateAction } from "./SkillUpdateAction";
import type { ManagedSkills } from "./useManagedSkills";

interface Props {
  skills: ManagedSkills;
  codexHome: string;
  onOpen?: (skill: SkillMetadata) => void;
}

interface Row {
  id: string;
  skill?: SkillMetadata;
  builtin?: Builtin;
  info: Builtin | ReturnType<typeof skillInfo>;
}

function installedRow(skill: SkillMetadata): Row {
  return { id: skill.path, skill, info: skillInfo(skill) };
}

function standaloneRows({ installed, others }: ManagedSkills, source: CatalogSource, query: string): Row[] {
  const system = source === "系统内置";
  const rows: Row[] = system ? builtins.map(builtin => {
    const skill = installed.get(builtin.id);
    return { id: builtin.id, skill, builtin, info: skill ? skillInfo(skill, builtin) : builtin };
  }) : [];
  for (const skill of others) {
    if (system === (skill.scope === "system" || skill.scope === "admin")) rows.push(installedRow(skill));
  }
  return rows.filter(({ skill, info, builtin }) =>
    matchesSkillQuery(query, skill, builtin?.title ?? info.title, builtin?.aliases ?? "",
      builtin?.description ?? info.description, builtin?.id ?? ""));
}

const scopeLabels = { repo: "项目", admin: "管理员", system: "系统", user: null };

export function SkillSwitch({ skill, skills, showOwner }: {
  skill: SkillMetadata; skills: ManagedSkills; showOwner?: boolean;
}): ReactElement | null {
  const member = builtinPlugins.member(skill);
  if (skill.pluginId && !member) {
    return showOwner ? <span className="skill-scope-badge">由插件管理</span> : null;
  }
  const label = member?.title ?? skill.name;
  return <button type="button" className="skill-enable-switch" role="switch" aria-label={label + " 启用状态"}
    title={skill.enabled ? "关闭技能" : "启用技能"} aria-checked={skill.enabled} aria-disabled={skills.busy}
    onClick={() => { if (!skills.busy) void skills.toggle(skill); }}><span /></button>;
}

function SkillCard({ row, skills, codexHome, onOpen }: Props & { row: Row }): ReactElement {
  const { skill, builtin, info: { title, description, Icon } } = row;
  const update = builtin && skill ? skills.updates[builtin.id] : undefined;
  const scope = skill && !skill.pluginId && scopeLabels[skill.scope];
  const summary = <>
    <span className="skill-management-icon"><Icon aria-hidden="true" /></span>
    <span className="skill-management-copy">
      <span className="skill-management-title"><strong>{title}</strong>{scope && <em className="skill-scope-badge">{scope}</em>}</span>
      {update?.state === "failed" ? <span className="error" role="alert">无法检查更新：{update.error}</span>
        : <span className="skill-management-description">{description}</span>}
    </span>
  </>;
  return <article className="skill-management-card">
    {skill && onOpen
      ? <button type="button" className="skill-management-main" onClick={() => onOpen(skill)}>
          {summary}{skill.pluginId && <ChevronRight aria-hidden="true" />}
        </button>
      : <div className="skill-management-main">{summary}</div>}
    <div className="skill-management-actions">
      {skill && <>
        {skills.updated === row.id && update?.state === "current" && <span role="status" className="skill-scope-badge">已更新</span>}
        {update && builtin && <SkillUpdateAction title={builtin.title} installedTitle={title} update={update}
          busy={skills.busy} onUpdate={() => void skills.updateBuiltin(builtin.id, update)} />}
        {localFolder(skill, codexHome) && <CompactIconButton className="skill-management-remove" icon={<Trash2 aria-hidden="true" />}
          label={"卸载" + title} title={"卸载" + title + "（可恢复）"} disabled={skills.busy} onClick={() => void skills.uninstall(skill)} />}
        <SkillSwitch skill={skill} skills={skills} showOwner />
      </>}
      {!skill && builtin && <button type="button" className="skill-management-install" aria-label={"安装" + title}
        disabled={skills.busy} onClick={() => void skills.installBuiltin(builtin.command)}><Plus aria-hidden="true" />安装</button>}
    </div>
  </article>;
}

export function SkillRows(props: Props & ({ members: SkillMetadata[] } | { source: CatalogSource; query: string })): ReactElement {
  const rows = "members" in props ? props.members.map(installedRow) : standaloneRows(props.skills, props.source, props.query);
  if ("source" in props && !rows.length && !props.skills.loadError) {
    const empty = props.query ? "没有匹配的技能" : "暂无个人技能，可从「导入技能」添加。";
    return <p className="catalog-empty" role="status">{props.skills.loadedSkills ? empty : "正在读取技能…"}</p>;
  }
  return <>{rows.map(row => <SkillCard key={row.id} row={row} {...props} />)}</>;
}
