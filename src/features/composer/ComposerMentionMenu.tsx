import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactElement, type Ref } from "react";
import { BriefcaseBusiness, File, Folder, Package, type LucideIcon } from "lucide-react";
import type { FuzzyFileSearchResult } from "../../generated/app-server/FuzzyFileSearchResult";
import type { SkillMetadata } from "../../generated/app-server/v2/SkillMetadata";
import { errorMessage } from "../../shared/errors";
import { classifySkills, officeId, officeMember } from "../commands/skillCatalog";
import type { PersonalPackage } from "../extensions/pluginPackages";
import { effectiveMode, managedPackageName, packageId, readRules, type Scope } from "../extensions/pluginPolicy";
import type { ExtensionMention } from "../runtime/sessionInput";

export type MentionKeyHandler = (event: KeyboardEvent<HTMLTextAreaElement>) => boolean;
interface Props {
  ref?: Ref<MentionKeyHandler>;
  query: string;
  home: string;
  scope: Scope;
  searchFiles: (query: string) => Promise<FuzzyFileSearchResult[]>;
  listPackages: () => Promise<PersonalPackage[]>;
  listSkills: () => Promise<SkillMetadata[]>;
  onFile: (file: FuzzyFileSearchResult) => void;
  onExtension: (item: ExtensionMention) => void;
}

interface Choice {
  key: string;
  Icon: LucideIcon;
  title: string;
  subtitle: string;
  choose: () => void;
}

interface PluginCatalog {
  office: SkillMetadata[];
  ids: string[];
  error?: string;
}

function pluginCatalog(home: string, scope: Scope, skills: SkillMetadata[], packages: PersonalPackage[]): PluginCatalog {
  const { members } = classifySkills(skills.filter(skill => skill.enabled && skill.pluginId), home);
  const office = members.get(officeId) ?? [];
  const ids: string[] = [];
  for (const id of members.keys()) {
    if (id !== officeId && !managedPackageName(id)) ids.push(id);
  }
  if (!packages.length) return { office, ids };
  let rules;
  try { rules = readRules(home); }
  catch (error) { return { office, ids, error: errorMessage(error) }; }
  for (const pkg of packages) {
    if (effectiveMode(rules, pkg.name, scope) === "off") continue;
    const id = packageId(pkg.name);
    if (members.has(id) || pkg.mcpServers?.length) ids.push(id);
  }
  return { office, ids };
}

function extensionChoices(
  { office, ids }: PluginCatalog,
  { query, onExtension }: Props,
  showOffice: boolean,
  openOffice: () => void,
): Choice[] {
  const term = query.toLowerCase();
  const choices: Choice[] = [];
  if (!showOffice && office.length && ("栖舟办公".includes(term) || "office".startsWith(term))) {
    choices.push({ key: "office", Icon: BriefcaseBusiness, title: "栖舟办公", subtitle: "选择办公技能", choose: openOffice });
  } else {
    for (const skill of office) {
      const info = officeMember(skill)!;
      if (!showOffice && ![info.title, info.aliases, skill.name].join(" ").toLowerCase().includes(term)) continue;
      choices.push({ key: skill.path, Icon: info.Icon, title: info.title, subtitle: "栖舟办公",
        choose: () => onExtension({ name: skill.name, path: skill.path }) });
    }
  }
  if (showOffice) return choices;
  for (const id of ids) {
    const [name, source] = id.split("@");
    const normalized = name.toLowerCase();
    const exact = term === normalized;
    if (!exact && (choices.length >= 8 || !normalized.includes(term))) continue;
    let subtitle = "插件";
    if (managedPackageName(id)) subtitle = "个人插件";
    else if (source) subtitle += " · " + source;
    const choice = { key: id, Icon: Package, title: name, subtitle,
      choose: () => onExtension({ type: "mention", name, path: "plugin://" + id }) };
    if (exact) choices.unshift(choice);
    else choices.push(choice);
  }
  return choices;
}

export function ComposerMentionMenu(props: Props): ReactElement {
  const { query, searchFiles, listSkills, listPackages, onFile, home, scope: { cwd, threadId } } = props;
  const [catalog, setCatalog] = useState<{ skills: SkillMetadata[]; packages: PersonalPackage[]; errors: string[] }>();
  const [files, setFiles] = useState<{ query: string; results: FuzzyFileSearchResult[]; error?: string }>();
  const [officeQuery, setOfficeQuery] = useState<string | null>(null);
  const [selection, setSelection] = useState<string>();
  const list = useRef<HTMLDivElement>(null);
  const showOffice = officeQuery === query;

  useLayoutEffect(() => {
    const menu = list.current!;
    const composer = menu.parentElement!;
    function resize() {
      const top = composer.getBoundingClientRect().top;
      menu.style.setProperty("--mention-room", `${Math.max(96, top - 56)}px`);
    }
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(composer);
    window.addEventListener("resize", resize);
    return () => { observer.disconnect(); window.removeEventListener("resize", resize); };
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.allSettled([listSkills(), listPackages()]).then(([skills, packages]) => {
      if (active) setCatalog({
        skills: skills.status === "fulfilled" ? skills.value : [],
        packages: packages.status === "fulfilled" ? packages.value : [],
        errors: [skills, packages].flatMap(r => r.status === "rejected" ? [errorMessage(r.reason)] : []),
      });
    });
    return () => { active = false; };
  }, [listSkills, listPackages]);
  useEffect(() => {
    let active = true;
    setSelection(undefined);
    setOfficeQuery(null);
    setFiles(undefined);
    const timer = window.setTimeout(() => {
      void searchFiles(query).then(results => {
        if (active) setFiles({ query, results });
      }).catch(error => {
        if (active) setFiles({ query, results: [], error: errorMessage(error) });
      });
    }, 120);
    return () => { active = false; window.clearTimeout(timer); };
  }, [query, searchFiles]);

  const matches = files?.query === query ? files : undefined;
  const plugins = useMemo(() => pluginCatalog(home, { cwd, threadId }, catalog?.skills ?? [], catalog?.packages ?? []),
    [catalog, home, cwd, threadId]);
  const choices = extensionChoices(plugins, props, showOffice, () => {
    setOfficeQuery(query);
    setSelection(undefined);
  });
  const results: Choice[] = showOffice ? [] : (matches?.results ?? []).map(file => ({
    key: file.root + ":" + file.path, Icon: file.match_type === "directory" ? Folder : File, title: file.file_name,
    subtitle: file.match_type === "directory" ? "目录" : file.file_name === file.path ? "文件" : file.path, choose: () => onFile(file),
  }));
  const items = [...choices, ...results];
  const index = Math.max(0, items.findIndex(row => row.key === selection));
  const loading = !catalog || (!showOffice && !matches);
  useImperativeHandle(props.ref, () => event => {
    if (event.nativeEvent.isComposing || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return false;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (!items.length) return false;
      setSelection(items[(index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length].key);
    } else if (event.key === "Enter" || event.key === "Tab") {
      if (!items.length && !(loading && event.key === "Enter")) return false;
      items[index]?.choose();
    } else return false;
    event.preventDefault();
    return true;
  });
  useEffect(() => {
    const selected = list.current?.querySelector('[aria-selected="true"]');
    const input = list.current?.parentElement?.querySelector("textarea");
    if (!selected) return;
    selected.scrollIntoView({ block: "nearest" });
    input?.setAttribute("aria-activedescendant", selected.id);
    return () => input?.removeAttribute("aria-activedescendant");
  }, [index, query, showOffice, items.length]);

  return <div ref={list} className="file-mention-menu" role="listbox" id="composer-mentions" aria-label="插件与项目文件">
    <header><span>{showOffice ? "栖舟办公" : "插件与项目文件"}</span>{loading && <small>搜索中…</small>}</header>
    {items.map(({ key, Icon, title, subtitle, choose }, i) =>
      <button key={key} type="button" role="option" id={`mention-option-${i}`} aria-selected={i === index} tabIndex={-1}
        title={title + " · " + subtitle} onMouseDown={event => event.preventDefault()} onClick={choose}>
        <Icon aria-hidden="true" /><span><strong>{title}</strong><small>{subtitle}</small></span>
      </button>)}
    {!loading && !items.length && <p>没有匹配的插件或文件。</p>}
    {[...new Set([...(catalog?.errors ?? []), plugins.error, matches?.error])].map(error =>
      error && <p key={error} role="alert">{error}</p>)}
  </div>;
}
