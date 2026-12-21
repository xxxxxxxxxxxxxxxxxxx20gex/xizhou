import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, BriefcaseBusiness, ChevronRight, FolderInput, Layers, Package, Plus, Search, Trash2 } from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import type { SkillMetadata } from "../../generated/app-server/v2/SkillMetadata";
import { CompactIconButton } from "../../shared/CompactIconButton";
import { useDismissiblePopover } from "../../shared/useDismissiblePopover";
import { moveMenuFocus } from "../../shared/menuNavigation";
import { errorMessage } from "../../shared/errors";
import { CatalogTabs } from "./CatalogTabs";
import { McpStatusPanel, type McpWorkspaceActions } from "./McpStatusPanel";
import { PluginCatalog, type PackageCatalog, type Source } from "./PluginCatalog";
import { PluginGroupEditor } from "./PluginGroupEditor";
import { packageId } from "../extensions/pluginPolicy";
import { readGroups, saveGroups, type PluginGroup } from "../extensions/pluginGroups";
import type { PersonalPackage } from "../extensions/pluginPackages";
import "./CommandPanels.css";
import "./ExtensionManagement.css";
import { SkillDetailDialog } from "./SkillDetailDialog";
import { SkillUpdateAction, type SkillUpdate } from "./SkillUpdateAction";
import { builtins, classifySkills, localFolder, matchesSkillQuery, officeId, officeMember, skillInfo, type Builtin, type CatalogId } from "./skillCatalog";

const tabs = ["插件", "MCP", "技能"] as const;
type Tab = typeof tabs[number];

interface Props {
  loadSkills: (forceReload?: boolean) => Promise<SkillMetadata[]>;
  mcp: McpWorkspaceActions;
  catalog: PackageCatalog;
  revision: number;
  codexHome: string;
  setEnabled: (path: string, enabled: boolean) => Promise<boolean>;
  onClose: () => void;
  onChanged: () => void;
  readSkillContent?: (path: string) => Promise<string>;
  onOpenSkillPath?: (path: string) => Promise<void>;
}

function AddMenu({ catalog, busy, allowGroup, createGroup }: {
  catalog: Props["catalog"]; busy: boolean; allowGroup: boolean; createGroup: () => void;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const root = useDismissiblePopover<HTMLSpanElement>({ open, onClose: () => setOpen(false) });
  useEffect(() => {
    if (open) root.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus();
  }, [open, root]);
  const actions = [
    { label: "安装插件", Icon: Package, run: () => catalog.manage() },
    { label: "新建组合", Icon: Layers, run: createGroup, disabled: !allowGroup },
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

export function SkillManagementPage({ loadSkills, mcp, catalog, revision, codexHome, setEnabled, onClose, onChanged, readSkillContent, onOpenSkillPath }: Props) {
  const [loadedSkills, setSkills] = useState<SkillMetadata[]>();
  const { installed, members, others } = useMemo(() => classifySkills(loadedSkills ?? [], codexHome), [loadedSkills, codexHome]);
  const [packages, setPackages] = useState<PersonalPackage[]>();
  const [packageError, setPackageError] = useState("");
  const [groupState, setGroups] = useState(() => ({ ...readGroups(codexHome), revision }));
  if (groupState.revision !== revision) setGroups({ ...readGroups(codexHome), revision });
  const { groups, error: groupError } = groupState;
  const [tab, setTab] = useState<Tab>("插件");
  const mcpActive = tab === "MCP";
  const [source, setSource] = useState<Source>("内置插件");
  const [queries, setQueries] = useState({ 插件: "", MCP: "", 技能: "" });
  const [editing, setEditing] = useState<PluginGroup | null>(null);
  const [mcpForm, setMcpForm] = useState({ busy: false, editing: false });
  const [selectedPackage, setSelectedPackage] = useState<CatalogId | null>(null);
  const selectedRecord = packages?.find(pkg => packageId(pkg.name) === selectedPackage);
  const page = useRef<HTMLDivElement>(null);
  const entry = useRef<HTMLButtonElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const listScroll = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (!page.current) return;
    if (selectedPackage) {
      page.current.scrollTop = 0;
      back.current?.focus({ preventScroll: true });
    } else if (listScroll.current !== null) {
      page.current.scrollTop = listScroll.current;
      listScroll.current = null;
      const target = entry.current?.isConnected ? entry.current : page.current.querySelector<HTMLButtonElement>('[aria-selected="true"]');
      target?.focus({ preventScroll: true });
      entry.current = null;
    }
  }, [selectedPackage]);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false);
  const [updates, setUpdates] = useState<Record<string, SkillUpdate>>({});
  const [checkError, setCheckError] = useState("");
  const [updated, setUpdated] = useState("");
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [content, setContent] = useState("");
  const [contentError, setContentError] = useState("");
  const [contentLoading, setContentLoading] = useState(false);

  function showPersonal() {
    setSource("个人插件");
    setQueries(current => ({ ...current, 插件: "" }));
  }

  const receivePackages = useEffectEvent((items: PersonalPackage[]) => {
    if (selectedRecord && !items.some(pkg => pkg.name === selectedRecord.name)) {
      setSelectedPath(null);
      setSelectedPackage(null);
    } else if (!selectedPackage && packages && items.length > packages.length) {
      showPersonal();
    }
    setPackages(items);
    setPackageError("");
  });
  const listPackages = catalog.listPackages;
  useEffect(() => {
    if (tab !== "插件") return;
    let active = true;
    void listPackages().then(items => { if (active) receivePackages(items); })
      .catch(value => { if (active) setPackageError(errorMessage(value)); });
    return () => { active = false; };
  }, [listPackages, revision, tab]);
  useEffect(() => {
    if (mcpActive) return;
    let active = true;
    void loadSkills(true).then(items => {
      if (!active) return;
      setSkills(items);
      setLoadError("");
      setSelectedPath(path => path && items.some(item => item.path === path) ? path : null);
    }).catch(value => { if (active) setLoadError(errorMessage(value)); });
    return () => { active = false; };
  }, [loadSkills, mcpActive, revision]);
  useEffect(() => {
    if (!codexHome || tab !== "技能") return;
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
  }, [codexHome, revision, tab]);
  useEffect(() => {
    if (!selectedPath || !readSkillContent) return;
    let active = true;
    setContent(""); setContentError(""); setContentLoading(true);
    void readSkillContent(selectedPath).then((text) => { if (active) setContent(text.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, "")); })
      .catch((value) => { if (active) setContentError(errorMessage(value)); })
      .finally(() => { if (active) setContentLoading(false); });
    return () => { active = false; };
  }, [readSkillContent, selectedPath]);
  async function toggle(skill: SkillMetadata) {
    setBusy(true);
    setError("");
    try {
      const enabled = await setEnabled(skill.path, !skill.enabled);
      setSkills((items) => items?.map((item) => item.path === skill.path ? { ...item, enabled } : item));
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
      setQueries(current => ({ ...current, 技能: "" }));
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

  const query = queries[tab].trim().toLocaleLowerCase();
  const packageSkills = selectedPackage ? members.get(selectedPackage) ?? [] : [];
  const office = selectedPackage === officeId;
  const detailError = (!office && packageError) || loadError;
  const managedPackage = packageError ? undefined : selectedRecord;
  const PackageIcon = office ? BriefcaseBusiness : Package;
  const selectedState = selectedPath && loadedSkills?.find(skill => skill.path === selectedPath);
  const detail = selectedState && skillInfo(selectedState, builtins.find(item => installed.get(item.id) === selectedState));

  function enableSwitch(skill: SkillMetadata) {
    const member = officeMember(skill);
    if (skill.pluginId && !member) return null;
    const label = member?.title ?? skill.name;
    return <button type="button" className="skill-enable-switch" role="switch" aria-label={label + " 启用状态"}
      title={skill.enabled ? "关闭技能" : "启用技能"} aria-checked={skill.enabled} aria-disabled={busy}
      onClick={() => { if (!busy) void toggle(skill); }}><span /></button>;
  }

  const rows = selectedPackage
    ? packageSkills.map(skill => ({ ...skillInfo(skill), id: skill.path, skill }))
    : tab === "技能" ? [
      ...builtins.map(item => ({ ...item, skill: installed.get(item.id) })),
      ...others.map(skill => ({ ...skillInfo(skill), id: skill.path, aliases: "", skill })),
    ].filter(row => matchesSkillQuery(query, row.skill, row.title, row.aliases, row.description,
      "command" in row ? row.id : "")) : [];
  function openSkill(skill: SkillMetadata) {
    setError("");
    setSelectedPath(skill.path);
  }
  function closePackage() {
    setError("");
    setSelectedPackage(null);
  }
  const skillRows = rows.map(row => {
    const { skill } = row;
    const { title, description, Icon } = skill && "command" in row ? skillInfo(skill, row) : row;
    const update = "command" in row && skill ? updates[row.id] : undefined;
    const scope = skill?.pluginId ? null : skill?.scope === "repo" ? "项目" : skill?.scope === "admin" ? "管理员" : skill?.scope === "system" ? "系统" : null;
    const summary = <>
      <span className="skill-management-icon"><Icon aria-hidden="true" /></span>
      <span className="skill-management-copy">
        <span className="skill-management-title"><strong>{title}</strong>{scope && <em className="skill-scope-badge">{scope}</em>}</span>
        {update?.state === "failed" ? <span className="error" role="alert">无法检查更新：{update.error}</span>
          : <span className="skill-management-description">{description}</span>}
      </span>
    </>;
    return <article key={row.id} className="skill-management-card">
      {skill && readSkillContent
        ? <button type="button" className="skill-management-main" onClick={() => openSkill(skill)}>
            {summary}{selectedPackage && <ChevronRight aria-hidden="true" />}
          </button>
        : <div className="skill-management-main">{summary}</div>}
      <div className="skill-management-actions">
        {skill ? <>
          {updated === row.id && update?.state === "current" && <span role="status" className="skill-scope-badge">已更新</span>}
          {update && "command" in row && <SkillUpdateAction title={row.title} installedTitle={title} update={update}
            busy={busy} onUpdate={() => void updateBuiltin(row.id, update)} />}
          {localFolder(skill, codexHome) && <CompactIconButton className="skill-management-remove" icon={<Trash2 aria-hidden="true" />}
            label={"卸载" + title} title={"卸载" + title + "（可恢复）"} disabled={busy} onClick={() => void uninstall(skill)} />}
          {enableSwitch(skill) ?? <span className="skill-scope-badge">由插件管理</span>}
        </> : "command" in row && <button type="button" className="skill-management-install" aria-label={"安装" + title}
          disabled={busy} onClick={() => void installBuiltin(row.command)}><Plus aria-hidden="true" />安装</button>}
      </div>
    </article>;
  });
  return <div className="workspace-page skill-management-page extension-catalog" ref={page} onKeyDown={event => {
    // Native dialogs restore focus before firing close; route Esc by the current target.
    if (event.key === "Escape" && selectedPackage && !(event.target as HTMLElement).closest("dialog")) {
      event.stopPropagation();
      closePackage();
    }
  }}>
    <div className="workspace-page-content">
      {error && !selectedState && <p className="error" role="alert">{error}</p>}
      {selectedPackage && <>
        <button type="button" ref={back} className="package-back" onClick={closePackage}>
          <ArrowLeft aria-hidden="true" />返回{source}
        </button>
        <header className="package-heading">
          <PackageIcon aria-hidden="true" />
          <h1>{office ? "栖舟办公" : selectedPackage.split("@")[0]}</h1>
          {office && <span>已启用 {packageSkills.filter(skill => skill.enabled).length} / {packageSkills.length}</span>}
          {managedPackage && <button type="button" className="skill-management-install"
            onClick={() => catalog.manage(managedPackage)}>管理插件</button>}
        </header>
        {detailError && <p className="error" role="alert">{detailError}
          <button type="button" className="skill-management-install" onClick={onChanged}>重试</button></p>}
        {!!managedPackage?.mcpServers?.length && <p className="package-services">MCP 服务 · {managedPackage.mcpServers.join("、")}</p>}
        <section className="package-members" aria-label="包内技能">
          {!packageSkills.length && !detailError && !managedPackage?.mcpServers?.length && <p role="status">当前没有可用的技能。</p>}
          {skillRows}
        </section>
      </>}
      <div className="catalog-overview" hidden={!!selectedPackage}>
        <header className="skill-management-header">
          <h1>插件</h1>
          <div>
            {tab === "插件" && <AddMenu catalog={catalog} busy={busy} allowGroup={!!codexHome && !groupError}
              createGroup={() => setEditing({ id: "", name: "", members: [] })} />}
            {tab === "技能" && <button type="button" className="skill-import" disabled={busy} onClick={() => void install()}>
              <FolderInput aria-hidden="true" />导入技能
            </button>}
            <button type="button" disabled={mcpForm.busy} onClick={onClose}>返回会话</button>
          </div>
        </header>
        <CatalogTabs label="扩展类型" tabs={tabs} value={tab} disabled={mcpForm.busy || busy}
          onSelect={next => {
            setTab(next);
            setError("");
          }}
          search={<label className="skill-management-search">
            <Search aria-hidden="true" />
            <input type="search" disabled={mcpActive && mcpForm.editing} value={queries[tab]}
              onChange={event => setQueries({ ...queries, [tab]: event.target.value })}
              aria-label={"搜索" + tab} placeholder={"搜索" + tab} />
          </label>}>
          {tab === "插件" && <PluginCatalog home={codexHome} scope={catalog.scope} revision={revision}
            loading={!loadedSkills} loadError={loadError} retry={onChanged} members={members}
            packages={packages} packageError={packageError} groups={groups} groupError={groupError}
            source={source} onSource={setSource} query={query} onEdit={setEditing}
            onOpen={(id, element) => {
              listScroll.current = page.current?.scrollTop ?? 0;
              entry.current = element;
              setError("");
              setSelectedPackage(id);
            }} />}
          {(mcpActive || mcpForm.editing) && <div hidden={!mcpActive}>
            <McpStatusPanel key={catalog.scope.threadId} {...mcp} revision={revision} onChanged={onChanged}
              workspace={{ active: mcpActive, query: queries.MCP.trim().toLowerCase(), onFormChange: setMcpForm,
                onAdded: () => setQueries(current => ({ ...current, MCP: "" })) }} />
          </div>}
          {tab === "技能" && <>
            {loadError && <p className="error" role="alert">{loadError}
              <button type="button" className="skill-management-install" onClick={onChanged}>重试</button></p>}
            {checkError && <p className="error" role="alert">{checkError}</p>}
            {skillRows}
            {!rows.length && !loadError && <p className="catalog-empty" role="status">
              {loadedSkills ? "没有匹配的技能" : "正在读取技能…"}
            </p>}
          </>}
        </CatalogTabs>
      </div>
      {editing && <PluginGroupEditor group={editing} skills={loadedSkills ?? []} readConfig={mcp.readConfig} onClose={() => setEditing(null)}
        onSave={group => {
          const next = !group ? groups.filter(item => item.id !== editing.id)
            : editing.id ? groups.map(item => item.id === editing.id ? group : item) : [...groups, group];
          saveGroups(codexHome, groups, next);
          setGroups({ groups: next, error: "", revision });
          if (!editing.id) showPersonal();
        }} />}
      {selectedState && detail && <SkillDetailDialog title={detail.title} description={detail.description} path={selectedState.path}
        icon={<detail.Icon />} toolbarAction={enableSwitch(selectedState)} content={content} loading={contentLoading}
        contentError={contentError} error={error} onOpenPath={onOpenSkillPath} onClose={() => setSelectedPath(null)} />}
    </div>
  </div>;
}
