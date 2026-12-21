import { BriefcaseBusiness, ChevronRight, Layers, Package } from "lucide-react";
import type { SkillMetadata } from "../../generated/app-server/v2/SkillMetadata";
import type { PluginGroup } from "../extensions/pluginGroups";
import type { PersonalPackage } from "../extensions/pluginPackages";
import { packageId, type Scope } from "../extensions/pluginPolicy";
import { CatalogTabs } from "./CatalogTabs";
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

export function PluginCatalog({ home, revision, scope, packages, packageError, groups, groupError, members,
  loading, loadError, retry, query, source, onSource, onOpen, onEdit }: Props) {
  const personal = source === "个人插件";
  const readError = loadError || (personal && packageError);
  const managed = new Set(packages?.map(pkg => packageId(pkg.name)));
  const matches = (skill: SkillMetadata) => {
    if (!query) return true;
    const info = skillInfo(skill);
    return matchesSkillQuery(query, skill, info.title, info.description, skill.pluginId ?? "",
      "aliases" in info ? info.aliases : "");
  };
  const visiblePackages = personal ? (packages ?? []).filter(pkg =>
    [pkg.name, ...pkg.skills, ...pkg.mcpServers ?? []].some(name => name.toLowerCase().includes(query))
    || members.get(packageId(pkg.name))?.some(matches)) : [];
  const visibleGroups = personal ? groups.filter(group => [group.name, ...group.members.map(ref => ref.name)]
    .some(text => text.toLowerCase().includes(query))) : [];
  const visibleOthers = [...members].filter(([id, entries]) =>
    (personal ? id !== officeId && (packages || packageError) && !managed.has(id) : id === officeId) && entries.some(matches));
  const empty = !visiblePackages.length && !visibleGroups.length && !visibleOthers.length;
  return <CatalogTabs label="插件来源" tabs={sources} value={source} onSelect={onSource}>
    {readError && <p className="error" role="alert">{readError}
      <button type="button" className="skill-management-install" onClick={retry}>重试</button></p>}
    {personal && groupError && <p className="error" role="alert">{groupError}</p>}
    {empty && !readError && !(personal && groupError) && <p className="catalog-empty" role="status">
      {loading || (personal && !packages) ? "正在读取插件…" : query ? "当前标签没有匹配的插件"
        : personal ? "暂无个人插件，可从「添加」安装。" : "当前环境没有内置插件。"}
    </p>}
    {visiblePackages.length > 0 && <PackageRows revision={revision} home={home} scope={scope}
      packages={visiblePackages} onManage={(pkg, element) => onOpen(packageId(pkg.name), element)} />}
    {visibleOthers.map(([id, members]) => {
      const office = id === officeId;
      const Icon = office ? BriefcaseBusiness : Package;
      return <button key={String(id)} type="button" className="skill-management-card package-entry"
        onClick={event => onOpen(id, event.currentTarget)}>
        <span className="skill-management-main">
          <span className="skill-management-icon"><Icon aria-hidden="true" /></span>
          <span className="skill-management-copy">
            <span className="skill-management-title"><strong>{office ? "栖舟办公" : id.split("@")[0]}</strong></span>
            <span className="skill-management-description">{office ? members.map(skill => skillInfo(skill).title).join("、") : id}</span>
          </span>
        </span>
        <span className="package-status">已启用 {members.filter(item => item.enabled).length} / {members.length}<ChevronRight aria-hidden="true" /></span>
      </button>;
    })}
    {visibleGroups.map(group => <div key={group.id} className="skill-management-card">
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
