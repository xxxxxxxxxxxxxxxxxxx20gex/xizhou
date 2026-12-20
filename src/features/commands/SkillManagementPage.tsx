import { useEffect, useRef, useState } from "react";
import { FolderInput, Layers, Package, Plug, Plus, Search, Trash2 } from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import type { SkillMetadata } from "../../generated/app-server/v2/SkillMetadata";
import { CompactIconButton } from "../../shared/CompactIconButton";
import { useDismissiblePopover } from "../../shared/useDismissiblePopover";
import { moveMenuFocus } from "../../shared/menuNavigation";
import { errorMessage } from "../../shared/errors";
import type { UserMcpConfig } from "../extensions/mcpConfig";
import { readGroups, saveGroups, type PluginGroup } from "../extensions/pluginGroups";
import { PluginGroupEditor } from "./PluginGroupEditor";
import { PackageRows } from "./PackageRows";
import type { PersonalPackage } from "../extensions/pluginPackages";
import type { Scope } from "../extensions/pluginPolicy";
import "./CommandPanels.css";
import "./ExtensionManagement.css";
import { SkillDetailDialog } from "./SkillDetailDialog";
import { SkillUpdateAction, type SkillUpdate } from "./SkillUpdateAction";
import { builtins, localFolder, matchesSkillQuery, skillInfo, type Builtin } from "./skillCatalog";

interface Props {
  loadSkills: (forceReload?: boolean) => Promise<SkillMetadata[]>;
  readConfig: () => Promise<UserMcpConfig>;
  catalog: {
    listPackages: () => Promise<PersonalPackage[]>;
    manage: (pkg?: PersonalPackage) => void;
    mcp: () => void;
    scope: Scope;
  };
  revision: number;
  codexHome: string;
  setEnabled: (path: string, enabled: boolean) => Promise<boolean>;
  onClose: () => void;
  onChanged: () => void;
  readSkillContent?: (path: string) => Promise<string>;
  onOpenSkillPath?: (path: string) => Promise<void>;
}

function AddMenu({ catalog, busy, allowGroup, createGroup, importSkill }: {
  catalog: Props["catalog"]; busy: boolean; allowGroup: boolean; createGroup: () => void; importSkill: () => void;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const root = useDismissiblePopover<HTMLSpanElement>({ open, onClose: () => setOpen(false) });
  useEffect(() => {
    if (open) root.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus();
  }, [open, root]);
  const actions = [
    { label: "安装插件", Icon: Package, run: () => catalog.manage() },
    { label: "导入技能", Icon: FolderInput, run: importSkill },
    { label: "新建组合", Icon: Layers, run: createGroup, disabled: !allowGroup },
    { label: "管理 MCP 服务", Icon: Plug, run: catalog.mcp },
  ];
  return <span ref={root} className="plugin-add">
    <button ref={trigger} type="button" disabled={busy} aria-haspopup="menu" aria-expanded={open}
      onClick={() => setOpen(!open)}><Plus aria-hidden="true" />添加</button>
    {open && <span className="plugin-add-menu" role="menu" aria-label="添加与管理" onKeyDown={event => {
      if (event.key === "Tab") setOpen(false);
      else moveMenuFocus(event, event.currentTarget);
    }}>
      {actions.map(({ label, Icon, run, disabled }) => <button key={label} type="button" role="menuitem"
        tabIndex={-1} disabled={disabled} onClick={() => {
          trigger.current?.focus();
          setOpen(false);
          run();
        }}><Icon aria-hidden="true" />{label}</button>)}
    </span>}
  </span>;
}

export function SkillManagementPage({ loadSkills, readConfig, catalog, revision, codexHome, setEnabled, onClose, onChanged, readSkillContent, onOpenSkillPath }: Props) {
  const [skills, setSkills] = useState<SkillMetadata[]>([]);
  const [groupState, setGroups] = useState(() => ({ ...readGroups(codexHome), revision }));
  if (groupState.revision !== revision) setGroups({ ...readGroups(codexHome), revision });
  const { groups, error: groupError } = groupState;
  const [editing, setEditing] = useState<PluginGroup | null>(null);
  const [packages, setPackages] = useState<PersonalPackage[]>([]);
  const [packageError, setPackageError] = useState("");
  const listPackages = catalog.listPackages;
  useEffect(() => {
    let active = true;
    void listPackages().then(items => { if (active) { setPackages(items); setPackageError(""); } })
      .catch(value => { if (active) setPackageError(errorMessage(value)); });
    return () => { active = false; };
  }, [listPackages, revision]);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false);
  const [updates, setUpdates] = useState<Record<string, SkillUpdate>>({});
  const [checkError, setCheckError] = useState("");
  const [updated, setUpdated] = useState("");
  const [selected, setSelected] = useState<SkillMetadata | null>(null);
  const [content, setContent] = useState("");
  const [contentError, setContentError] = useState("");
  const [contentLoading, setContentLoading] = useState(false);
  useEffect(() => {
    let active = true;
    void loadSkills(true).then((items) => { if (active) { setSkills(items); setLoadError(""); } }).catch((value) => { if (active) setLoadError(errorMessage(value)); });
    return () => { active = false; };
  }, [loadSkills, revision]);
  useEffect(() => {
    if (!codexHome) return;
    let active = true;
    void invoke<Record<string, SkillUpdate>>("builtin_skill_updates", { codexHome }).then((result) => {
      if (!active) return;
      setUpdates(result);
      setCheckError("");
    }).catch((value) => {
      if (!active) return;
      setUpdates({});
      setCheckError(`无法检查技能更新：${errorMessage(value)}`);
    });
    return () => { active = false; };
  }, [codexHome, revision]);
  useEffect(() => {
    if (!selected?.path || !readSkillContent) return;
    let active = true;
    setContent(""); setContentError(""); setContentLoading(true);
    void readSkillContent(selected.path).then((text) => { if (active) setContent(text.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, "")); })
      .catch((value) => { if (active) setContentError(errorMessage(value)); })
      .finally(() => { if (active) setContentLoading(false); });
    return () => { active = false; };
  }, [readSkillContent, selected]);
  async function toggle(skill: SkillMetadata) {
    setBusy(true);
    setError("");
    try {
      const enabled = await setEnabled(skill.path, !skill.enabled);
      setSkills((items) => items.map((item) => item.path === skill.path ? { ...item, enabled } : item));
      if (enabled === skill.enabled) setError("配置已保存，但有效状态受上层策略限制。");
    } catch (value) { setError(errorMessage(value)); }
    finally { setBusy(false); }
  }
  async function install() {
    setBusy(true); setError("");
    try {
      const selected = await open({ directory: true, multiple: false, title: "选择包含 SKILL.md 的 Skill 目录" });
      if (typeof selected !== "string") return;
      await invoke("install_local_skill", { source: selected });
      onChanged();
    }
    catch (value) { setError(errorMessage(value)); }
    finally { setBusy(false); }
  }
  async function installBuiltin(command: Builtin["command"]) {
    setBusy(true); setError(""); setUpdated("");
    try {
      const path = await invoke<string>(command);
      try {
        if (await setEnabled(path, false)) setError("技能已安装，但有效状态仍为启用，请检查上层配置。");
      } catch (value) {
        setError(`技能已安装，但默认关闭失败，请检查开关状态：${errorMessage(value)}`);
      }
      onChanged();
    } catch (value) { setError(errorMessage(value)); }
    finally { setBusy(false); }
  }
  async function updateBuiltin(name: Builtin["id"], expected: SkillUpdate) {
    setBusy(true); setError(""); setUpdated("");
    try {
      await invoke("update_builtin_skill", { codexHome, name, expected });
      setUpdates((items) => ({ ...items, [name]: { state: "current" } }));
      setUpdated(name);
    } catch (value) { setError(errorMessage(value)); }
    finally { onChanged(); setBusy(false); }
  }
  async function uninstall(skill: SkillMetadata) {
    if (skill.scope !== "user" || skill.pluginId) return;
    setBusy(true); setError(""); setUpdated("");
    try {
      await invoke<string>("uninstall_local_skill", { path: skill.path });
      onChanged();
    }
    catch (value) { setError(errorMessage(value)); }
    finally { setBusy(false); }
  }

  const installed = new Map<string, SkillMetadata>();
  const others: SkillMetadata[] = [];
  for (const skill of skills) {
    const folder = localFolder(skill, codexHome);
    if (folder && builtins.some(item => item.id === folder)) installed.set(folder, skill);
    else others.push(skill);
  }
  others.sort((a, b) => a.name.localeCompare(b.name, "zh-CN") || a.path.localeCompare(b.path, "en"));
  const normalized = query.trim().toLocaleLowerCase();
  const visiblePackages = packages.filter(pkg => [pkg.name, ...pkg.skills, ...pkg.mcpServers ?? []].some(name => name.includes(normalized)));
  const visibleGroups = groups.filter(group => [group.name, ...group.members.map(ref => ref.name)]
    .some(text => text.toLowerCase().includes(normalized)));
  const selectedState = skills.find(skill => skill.path === selected?.path) || selected;
  const detail = selectedState && skillInfo(selectedState, builtins.find(item => installed.get(item.id) === selectedState));

  function enableSwitch(skill: SkillMetadata) {
    return <button type="button" className="skill-enable-switch" role="switch" aria-label={skill.name + " 启用状态"}
      title={skill.enabled ? "关闭技能" : "启用技能"} aria-checked={skill.enabled} disabled={busy}
      onClick={() => void toggle(skill)}><span /></button>;
  }

  return <div className="workspace-page skill-management-page extension-catalog">
    <div className="workspace-page-content">
      <header className="skill-management-header">
        <h1>插件</h1>
        <div>
          <AddMenu catalog={catalog} busy={busy} allowGroup={!!codexHome && !groupError}
            createGroup={() => setEditing({ id: "", name: "", members: [] })} importSkill={() => void install()} />
          <button type="button" onClick={onClose}>返回会话</button>
        </div>
      </header>
      <div className="skill-management-search"><Search aria-hidden="true" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索插件或技能" /></div>
      {error && !selectedState && <p className="error" role="alert">{error}</p>}
      {(loadError || packageError) && <p className="error" role="alert">{loadError || packageError}
        <button type="button" className="skill-management-install" onClick={onChanged}>重试</button></p>}
      {checkError && <p className="error" role="alert">{checkError}</p>}
      {groupError && <p className="error" role="alert">{groupError}</p>}
      {editing && <PluginGroupEditor group={editing} skills={skills} readConfig={readConfig} onClose={() => setEditing(null)}
        onSave={group => {
          const next = !group ? groups.filter(item => item.id !== editing.id)
            : editing.id ? groups.map(item => item.id === editing.id ? group : item) : [...groups, group];
          saveGroups(codexHome, groups, next);
          setGroups({ groups: next, error: "", revision });
        }} />}
      {["内置插件", "个人插件"].map(group => {
        const personal = group === "个人插件";
        const rows = [
          ...(personal ? [] : builtins).map(item => ({ ...item, skill: installed.get(item.id) })),
          ...others.filter(skill => (!!skill.pluginId || skill.scope === "user" || skill.scope === "repo") === personal)
            .map(skill => ({ ...skillInfo(skill), id: skill.path, aliases: skill.pluginId ?? "", skill })),
        ].filter(row => matchesSkillQuery(normalized, row.skill, row.title, row.aliases, row.description,
          "command" in row ? row.id : ""));
        if (!rows.length && !(personal && (visiblePackages.length || visibleGroups.length))) return null;
        return <section className="skill-management-section" aria-label={group} key={group}>
          <h2>{group}</h2>
          {personal && visiblePackages.length > 0 && <PackageRows key={revision} home={codexHome} scope={catalog.scope}
            packages={visiblePackages} onManage={catalog.manage} />}
          {personal && <>
            {visibleGroups.map(group => <div key={group.id} className="skill-management-card">
              <button type="button" className="skill-management-main" onClick={() => setEditing(group)}>
                <span className="skill-management-icon"><Layers aria-hidden="true" /></span>
                <span className="skill-management-copy">
                  <span className="skill-management-title"><strong>{group.name}</strong></span>
                  <span className="skill-management-description">组合 · {group.members.map(ref => ref.name).join(" · ")}</span>
                </span>
              </button>
              <button type="button" className="skill-management-install" aria-label={"编辑组合 " + group.name} onClick={() => setEditing(group)}>编辑</button>
            </div>)}
          </>}
          {rows.map(row => {
            const { skill } = row;
            const { title, description, Icon } = skill && "command" in row ? skillInfo(skill, row) : row;
            const update = "command" in row && skill ? updates[row.id] : undefined;
            const scope = skill?.pluginId ? "插件" : skill?.scope === "repo" ? "项目" : skill?.scope === "admin" ? "管理员" : skill?.scope === "system" ? "系统" : null;
            const summary = <>
              <span className="skill-management-icon"><Icon aria-hidden="true" /></span>
              <span className="skill-management-copy">
                <span className="skill-management-title"><strong>{title}</strong>{scope && <em className="skill-scope-badge">{scope}</em>}</span>
                {update?.state === "failed" ? <span className="error" role="alert">无法检查更新：{update.error}</span>
                  : <span className="skill-management-description">{skill?.pluginId && skill.pluginId + " · "}{description}</span>}
              </span>
            </>;
            return <article key={row.id} className="skill-management-card">
              {skill && readSkillContent
                ? <button type="button" className="skill-management-main" onClick={() => { setError(""); setSelected(skill); }}>{summary}</button>
                : <div className="skill-management-main">{summary}</div>}
              <div className="skill-management-actions">
                {skill ? <>
                  {updated === row.id && update?.state === "current" && <span role="status" className="skill-scope-badge">已更新</span>}
                  {update && "command" in row && <SkillUpdateAction title={row.title} installedTitle={title} update={update}
                    busy={busy} onUpdate={() => void updateBuiltin(row.id, update)} />}
                  {localFolder(skill, codexHome) && <CompactIconButton className="skill-management-remove" icon={<Trash2 aria-hidden="true" />}
                    label={"卸载" + title} title={"卸载" + title + "（可恢复）"} disabled={busy} onClick={() => void uninstall(skill)} />}
                  {skill.pluginId ? <span className="skill-scope-badge">由插件管理</span> : enableSwitch(skill)}
                </> : "command" in row && <button type="button" className="skill-management-install" aria-label={"安装" + title}
                  disabled={busy} onClick={() => void installBuiltin(row.command)}><Plus aria-hidden="true" />安装</button>}
              </div>
            </article>;
          })}
        </section>;
      })}
      {selectedState && detail && <SkillDetailDialog title={detail.title} description={detail.description} path={selectedState.path}
        icon={<detail.Icon />} toolbarAction={!selectedState.pluginId && enableSwitch(selectedState)} content={content} loading={contentLoading}
        contentError={contentError} error={error} onOpenPath={onOpenSkillPath} onClose={() => setSelected(null)} />}
    </div>
  </div>;
}
