import type { ReactElement, ReactNode } from "react";
import { BriefcaseBusiness, ChevronRight, Layers, Package } from "lucide-react";
import type { SkillMetadata } from "../../generated/app-server/v2/SkillMetadata";
import type { PluginGroup } from "../extensions/pluginGroups";
import type { PersonalPackage } from "../extensions/pluginPackages";
import { packageId, type Scope } from "../extensions/pluginPolicy";
import { CatalogError, CatalogTabs } from "./CatalogTabs";
import { PackageRows } from "./PackageRows";
import { matchesSkillQuery, officeId, skillInfo, type CatalogId } from "./skillCatalog";

const sources = ["内置插件", "个人插件"] as const;
export type Source = typeof sources[number];

export interface PackageCatalog {
  listPackages: () => Promise<PersonalPackage[]>;
  manage: (pkg?: PersonalPackage) => void;
  scope: Scope;
}

interface Props {
  home: string;
  revision: number;
  scope: Scope;
  packages?: PersonalPackage[];
  packageError: string;
  groups: PluginGroup[];
  groupError: string;
  members: Map<CatalogId, SkillMetadata[]>;
  loading: boolean;
  loadError: string;
  retry: () => void;
  query: string;
  source: Source;
  onSource: (value: Source) => void;
  onOpen: (id: CatalogId, element: HTMLButtonElement) => void;
  onEdit: (group: PluginGroup) => void;
}

function filterPlugins({ packages, packageError, groups, members, query, source }: Props) {
  function matches(skill: SkillMetadata): boolean {
    if (!query) return true;
    const info = skillInfo(skill);
    return matchesSkillQuery(query, skill, info.title, info.description, skill.pluginId ?? "",
      "aliases" in info ? info.aliases : "");
  }

  const other: [CatalogId, SkillMetadata[]][] = [];
  if (source === "内置插件") {
    const office = members.get(officeId);
    if (office?.some(matches)) other.push([officeId, office]);
    return { packages: [], groups: [], other };
  }

  // Wait for installation records before classifying a plugin as unmanaged.
  if (packages || packageError) {
    const managed = new Set(packages?.map(pkg => packageId(pkg.name)));
    for (const [id, skills] of members) {
      if (id !== officeId && !managed.has(id) && skills.some(matches)) other.push([id, skills]);
    }
  }
  const includesQuery = (name: string) => name.toLowerCase().includes(query);
  return {
    packages: (packages ?? []).filter(pkg => includesQuery(pkg.name) || pkg.skills.some(includesQuery)
      || pkg.mcpServers?.some(includesQuery) || members.get(packageId(pkg.name))?.some(matches)),
    groups: groups.filter(group => includesQuery(group.name) || group.members.some(ref => includesQuery(ref.name))),
    other,
  };
}

function emptyLabel(loading: boolean, query: string, personal: boolean): string {
  if (loading) return "正在读取插件…";
  if (query) return "当前标签没有匹配的插件";
  return personal ? "暂无个人插件，可从「添加」安装。" : "当前环境没有内置插件。";
}

function packageSummary(id: CatalogId, skills: SkillMetadata[]) {
  const office = id === officeId;
  return {
    Icon: office ? BriefcaseBusiness : Package,
    title: office ? "栖舟办公" : id.split("@")[0],
    status: `已启用 ${skills.filter(skill => skill.enabled).length} / ${skills.length}`,
  };
}

interface DetailProps {
  id: CatalogId;
  members: SkillMetadata[];
  record?: PersonalPackage;
  manage: PackageCatalog["manage"];
  loadError: string;
  packageError: string;
  retry: () => void;
  children: ReactNode;
}

export function PackageDetail({ id, members, record, manage, loadError, packageError, retry, children }: DetailProps): ReactElement {
  const { Icon, title, status } = packageSummary(id, members);
  const error = (id !== officeId && packageError) || loadError;
  const current = packageError ? undefined : record;
  const services = current?.mcpServers ?? [];
  return <>
    <header className="package-heading">
      <Icon aria-hidden="true" />
      <h1>{title}</h1>
      {id === officeId && <span>{status}</span>}
      {current && <button type="button" className="skill-management-install" onClick={() => manage(current)}>管理插件</button>}
    </header>
    <CatalogError message={error} retry={retry} />
    {services.length > 0 && <p className="package-services">MCP 服务 · {services.join("、")}</p>}
    <section className="package-members" aria-label="包内技能">
      {!members.length && !error && !services.length && <p role="status">当前没有可用的技能。</p>}
      {children}
    </section>
  </>;
}

export function PluginCatalog(props: Props): ReactElement {
  const { home, revision, scope, packages, packageError, groupError, loading, loadError, retry, query,
    source, onSource, onOpen, onEdit } = props;
  const personal = source === "个人插件";
  const readError = loadError || (personal ? packageError : "");
  const visible = filterPlugins(props);
  const empty = !visible.packages.length && !visible.groups.length && !visible.other.length;
  return <CatalogTabs label="插件来源" tabs={sources} value={source} onSelect={onSource}>
    <CatalogError message={readError} retry={retry} />
    {personal && groupError && <p className="error" role="alert">{groupError}</p>}
    {empty && !readError && !(personal && groupError) && <p className="catalog-empty" role="status">
      {emptyLabel(loading || (personal && !packages), query, personal)}
    </p>}
    {visible.packages.length > 0 && <PackageRows revision={revision} home={home} scope={scope}
      packages={visible.packages} onManage={(pkg, element) => onOpen(packageId(pkg.name), element)} />}
    {visible.other.map(([id, skills]) => {
      const { Icon, title, status } = packageSummary(id, skills);
      return <button key={String(id)} type="button" className="skill-management-card package-entry"
        onClick={event => onOpen(id, event.currentTarget)}>
        <span className="skill-management-main">
          <span className="skill-management-icon"><Icon aria-hidden="true" /></span>
          <span className="skill-management-copy">
            <span className="skill-management-title"><strong>{title}</strong></span>
            <span className="skill-management-description">{id === officeId ? skills.map(skill => skillInfo(skill).title).join("、") : id}</span>
          </span>
        </span>
        <span className="package-status">{status}<ChevronRight aria-hidden="true" /></span>
      </button>;
    })}
    {visible.groups.map(group => <div key={group.id} className="skill-management-card">
      <button type="button" className="skill-management-main" onClick={() => onEdit(group)}>
        <span className="skill-management-icon"><Layers aria-hidden="true" /></span>
        <span className="skill-management-copy">
          <span className="skill-management-title"><strong>{group.name}</strong></span>
          <span className="skill-management-description">组合 · {group.members.map(ref => ref.name).join(" · ")}</span>
        </span>
      </button>
      <button type="button" className="skill-management-install" aria-label={"编辑组合 " + group.name} onClick={() => onEdit(group)}>编辑</button>
    </div>)}
  </CatalogTabs>;
}
