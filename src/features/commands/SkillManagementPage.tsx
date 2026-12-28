import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, FolderInput, Layers, Package, Plus, Search } from "lucide-react";
import type { SkillMetadata } from "../../generated/app-server/v2/SkillMetadata";
import { useDismissiblePopover } from "../../shared/useDismissiblePopover";
import { moveMenuFocus } from "../../shared/menuNavigation";
import { errorMessage } from "../../shared/errors";
import { CatalogError, CatalogTabs, catalogSources, type CatalogSource } from "./CatalogTabs";
import { McpStatusPanel, type McpWorkspaceActions } from "./McpStatusPanel";
import { PackageDetail, PluginCatalog, type PackageCatalog } from "./PluginCatalog";
import { ModuleCatalog } from "./ModuleCatalog";
import type { WorkbenchModules } from "../../plugins/useWorkbenchModules";
import { PluginGroupEditor } from "./PluginGroupEditor";
import { packageId } from "../extensions/pluginPolicy";
import { readGroups, saveGroups, type PluginGroup } from "../extensions/pluginGroups";
import type { PersonalPackage } from "../extensions/pluginPackages";
import "./CommandPanels.css";
import "./ExtensionManagement.css";
import { SkillDetailDialog } from "./SkillDetailDialog";
import { SkillRows, SkillSwitch } from "./SkillRows";
import { builtins, skillInfo, type CatalogId } from "./skillCatalog";
import { useManagedSkills, type SkillManagementOptions } from "./useManagedSkills";

const tabs = ["插件包", "MCP", "技能", "功能模块"] as const;
type Tab = typeof tabs[number];

interface Props<Id extends string = string> extends SkillManagementOptions {
  active?: boolean;
  modules: WorkbenchModules<Id>;
  onOpenModule: (id: Id) => void;
  mcp: McpWorkspaceActions;
  catalog: PackageCatalog;
  onClose: () => void;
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

export function SkillManagementPage<Id extends string>(props: Props<Id>) {
  return <ManagementSession key={props.catalog.scope.threadId} {...props} />;
}

function ManagementSession<Id extends string>(props: Props<Id>) {
  const [mcpForm, setMcpForm] = useState({ busy: false, editing: false });
  if (props.active === false && !mcpForm.editing && !mcpForm.busy) return null;
  return <Catalog {...props} mcpForm={mcpForm} setMcpForm={setMcpForm} />;
}

type McpForm = { busy: boolean; editing: boolean };

function Catalog<Id extends string>(props: Props<Id> & { mcpForm: McpForm; setMcpForm: (form: McpForm) => void }) {
  const { mcp, catalog, revision, codexHome, onClose, onChanged, readSkillContent, onOpenSkillPath,
    active = true, mcpForm, setMcpForm } = props;
  const [tab, setTab] = useState<Tab>("插件包");
  const mcpActive = tab === "MCP";
  const usesSkills = tab === "插件包" || tab === "技能";
  const skills = useManagedSkills(props, { active: active && usesSkills, checkUpdates: active && tab === "技能" });
  const { loadedSkills, loadError, members, busy, error, clearError, selectedSkill, setSelectedPath } = skills;
  const [packages, setPackages] = useState<PersonalPackage[]>();
  const [packageError, setPackageError] = useState("");
  const [groupState, setGroups] = useState(() => ({ ...readGroups(codexHome), revision }));
  if (groupState.revision !== revision) setGroups({ ...readGroups(codexHome), revision });
  const { groups, error: groupError } = groupState;
  const [sources, setSources] = useState<Record<Tab, CatalogSource>>({ 插件包: "系统内置", MCP: "个人", 技能: "系统内置", 功能模块: "系统内置" });
  const [queries, setQueries] = useState({ 插件包: "", MCP: "", 技能: "", 功能模块: "" });
  const [editing, setEditing] = useState<PluginGroup | null>(null);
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

  function selectSource(target: Tab, source: CatalogSource) {
    setSources(current => ({ ...current, [target]: source }));
    clearError();
  }

  function showAdded(target: Tab, source: CatalogSource = "个人") {
    selectSource(target, source);
    setQueries(current => ({ ...current, [target]: "" }));
  }

  const receivePackages = useEffectEvent((items: PersonalPackage[]) => {
    if (selectedRecord && !items.some(pkg => pkg.name === selectedRecord.name)) {
      setSelectedPath(null);
      setSelectedPackage(null);
    } else if (!selectedPackage && packages && items.length > packages.length) {
      showAdded("插件包");
    }
    setPackages(items);
    setPackageError("");
  });
  const listPackages = catalog.listPackages;
  useEffect(() => {
    if (!active || tab !== "插件包") return;
    let current = true;
    void listPackages().then(items => { if (current) receivePackages(items); })
      .catch(value => { if (current) setPackageError(errorMessage(value)); });
    return () => { current = false; };
  }, [active, listPackages, revision, tab]);

  const query = queries[tab].trim().toLocaleLowerCase();
  const packageSkills = selectedPackage ? members.get(selectedPackage) ?? [] : [];
  const detail = selectedSkill && skillInfo(selectedSkill, builtins.find(item => skills.installed.get(item.id) === selectedSkill));

  function openSkill(skill: SkillMetadata) {
    clearError();
    setSelectedPath(skill.path);
  }
  function closePackage() {
    clearError();
    setSelectedPackage(null);
  }
  const rowProps = { skills, codexHome, onOpen: readSkillContent ? openSkill : undefined };
  return <div className="workspace-page skill-management-page extension-catalog" ref={page} hidden={!active} inert={!active} onKeyDown={event => {
    // Native dialogs restore focus before firing close; route Esc by the current target.
    if (event.key === "Escape" && selectedPackage && !(event.target as HTMLElement).closest("dialog")) {
      event.stopPropagation();
      closePackage();
    }
  }}>
    <div className="workspace-page-content">
      {error && !selectedSkill && <p className="error" role="alert">{error}</p>}
      {selectedPackage && <>
        <button type="button" ref={back} className="package-back" onClick={closePackage}>
          <ArrowLeft aria-hidden="true" />返回{sources.插件包 === "个人" ? "个人插件" : "内置插件"}
        </button>
        <PackageDetail id={selectedPackage} members={packageSkills} record={selectedRecord} manage={catalog.manage}
          packageError={packageError} loadError={loadError} retry={onChanged}>
          <SkillRows {...rowProps} members={packageSkills} />
        </PackageDetail>
      </>}
      <div className="catalog-overview" hidden={!!selectedPackage}>
        <header className="skill-management-header">
          <h1>插件</h1>
          <div>
            {tab === "插件包" && <AddMenu catalog={catalog} busy={busy} allowGroup={!!codexHome && !groupError}
              createGroup={() => setEditing({ id: "", name: "", members: [] })} />}
            {tab === "技能" && <button type="button" className="skill-import" disabled={busy}
              onClick={() => void skills.importLocal(() => showAdded("技能"))}>
              <FolderInput aria-hidden="true" />导入技能
            </button>}
            <button type="button" disabled={mcpForm.busy} onClick={onClose}>返回会话</button>
          </div>
        </header>
        <CatalogTabs label="扩展类型" tabs={tabs} value={tab} disabled={mcpForm.busy || busy}
          onSelect={next => {
            setTab(next);
            clearError();
          }}
          search={<label className="skill-management-search">
            <Search aria-hidden="true" />
            <input type="search" disabled={mcpActive && mcpForm.editing} value={queries[tab]}
              onChange={event => setQueries({ ...queries, [tab]: event.target.value })}
              aria-label={"搜索" + tab} placeholder={"搜索" + tab} />
          </label>}>
          {active && tab === "功能模块" && <ModuleCatalog modules={props.modules} query={query} source={sources.功能模块}
            onSource={value => selectSource("功能模块", value)} onInstalled={() => showAdded("功能模块")}
            onOpen={props.onOpenModule} />}
          {usesSkills && <CatalogTabs label={tab + "来源"} tabs={catalogSources} value={sources[tab]}
            onSelect={value => selectSource(tab, value)} disabled={busy}>
            {tab === "插件包" ? <PluginCatalog home={codexHome} scope={catalog.scope} revision={revision}
              loading={!loadedSkills} loadError={loadError} retry={onChanged} members={members}
              packages={packages} packageError={packageError} groups={groups} groupError={groupError}
              source={sources.插件包} query={query} onEdit={setEditing}
              onOpen={(id, element) => {
                listScroll.current = page.current?.scrollTop ?? 0;
                entry.current = element;
                clearError();
                setSelectedPackage(id);
              }} /> : <>
              <CatalogError message={loadError} retry={onChanged} />
              {sources.技能 === "系统内置" && skills.checkError && <p className="error" role="alert">{skills.checkError}</p>}
              <SkillRows {...rowProps} query={query} source={sources.技能} />
            </>}
          </CatalogTabs>}
          {(mcpActive || mcpForm.editing) && <div hidden={!mcpActive}>
            <McpStatusPanel {...mcp}
              workspace={{ active: active && mcpActive, query: queries.MCP.trim().toLowerCase(), onFormChange: setMcpForm,
                source: sources.MCP, onSource: value => selectSource("MCP", value), onAdded: () => showAdded("MCP") }} />
          </div>}
        </CatalogTabs>
      </div>
      {editing && <PluginGroupEditor group={editing} skills={loadedSkills ?? []} readConfig={mcp.readConfig} onClose={() => setEditing(null)}
        onSave={group => {
          let next: PluginGroup[];
          if (!group) next = groups.filter(item => item.id !== editing.id);
          else if (editing.id) next = groups.map(item => item.id === editing.id ? group : item);
          else next = [...groups, group];
          saveGroups(codexHome, groups, next);
          setGroups({ groups: next, error: "", revision });
          if (!editing.id) showAdded("插件包");
        }} />}
      {selectedSkill && detail && readSkillContent && <SkillDetailDialog key={selectedSkill.path}
        title={detail.title} description={detail.description} path={selectedSkill.path} readContent={readSkillContent}
        icon={<detail.Icon />} toolbarAction={<SkillSwitch skill={selectedSkill} skills={skills} />}
        error={error} onOpenPath={onOpenSkillPath} onClose={() => setSelectedPath(null)} />}
    </div>
  </div>;
}
