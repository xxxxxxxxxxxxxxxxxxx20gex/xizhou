import { Fragment, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactElement, type Ref } from "react";
import { File, Folder, Package, Paperclip, ChevronLeft, ChevronRight, type LucideIcon } from "lucide-react";
import type { FuzzyFileSearchResult } from "../../generated/app-server/FuzzyFileSearchResult";
import type { SkillMetadata } from "../../generated/app-server/v2/SkillMetadata";
import { projectName, projectRelativePath, resolveFileSearchPath } from "../workspaces/workspaceState";
import { errorMessage } from "../../shared/errors";
import { classifySkills } from "../commands/skillCatalog";
import { builtinPlugins, type BuiltinPlugin } from "../extensions/builtinPlugins";
import type { PersonalPackage } from "../extensions/pluginPackages";
import { selectableSkills, skillOption } from "../commands/skillSelection";
import { managedPackageName, packageId, type Scope } from "../extensions/pluginPolicy";
import type { ExtensionMention } from "../runtime/sessionInput";
import type { ExtensionClient } from "../runtime/extensionClient";

export type MentionKeyHandler = (event: KeyboardEvent<HTMLElement>) => boolean;
interface Props {
  ref?: Ref<MentionKeyHandler>;
  query: string;
  home: string;
  scope: Scope;
  multiRoot?: boolean;
  searchFiles: (query: string) => Promise<FuzzyFileSearchResult[]>;
  listPackages: () => Promise<PersonalPackage[]>;
  listLocalPlugins: ExtensionClient["listLocalPlugins"];
  listSkills: () => Promise<SkillMetadata[]>;
  revision?: number;
  installBuiltinPlugin: (home: string, id: string) => Promise<void>;
  onFile: (file: FuzzyFileSearchResult) => void;
  onAttachments: () => void;
  onExtension: (item: ExtensionMention) => void;
}

interface Choice {
  key: string;
  rank: number;
  section?: string;
  Icon: LucideIcon;
  title: string;
  subtitle: string;
  fullPath?: string;
  choose: () => void;
  expand?: { label: string; open: () => void };
}

type LocalPlugins = Awaited<ReturnType<Props["listLocalPlugins"]>>;

function mentionCatalog(home: string, scope: Scope, skills: SkillMetadata[], packages: PersonalPackage[], local: LocalPlugins) {
  const titles = new Map(local.filter(pkg => pkg.enabled).map(pkg => [pkg.id, pkg.title]));
  const disabled = new Set(local.filter(pkg => !pkg.enabled && !titles.has(pkg.id)).map(pkg => pkg.id));
  const { selectable, allowed, policyError } = selectableSkills(home, scope,
    skills.filter(skill => !skill.pluginId || !disabled.has(skill.pluginId)), packages);
  const { members } = classifySkills(selectable, home);
  const ids = new Set<string>();
  for (const id of titles.keys()) {
    const name = managedPackageName(id);
    if (!name || allowed.has(name)) ids.add(id);
  }
  // Core can resolve installed skills even without a discoverable marketplace.
  for (const skill of selectable) if (skill.pluginId) ids.add(skill.pluginId);
  for (const pkg of packages) {
    const id = packageId(pkg.name);
    if (allowed.has(pkg.name) && !disabled.has(id) && pkg.mcpServers?.length) ids.add(id);
  }
  const groupedIds = new Set<string>();
  const groups = builtinPlugins.plugins.flatMap(plugin => {
    ids.delete(plugin.id);
    const items = (members.get(plugin.id) ?? []).filter(skill => skill.pluginId !== plugin.id);
    if (!items.length) return [];
    for (const { pluginId } of items) if (pluginId) groupedIds.add(pluginId);
    const guide = skills.find(plugin.matchesGuide);
    const state = disabled.has(plugin.id) || guide?.enabled === false ? "disabled" : guide ? "ready" : "install";
    return [{ plugin, state, options: items.map(skill => skillOption(skill, home)) }];
  });
  const options = selectable.filter(skill => !builtinPlugins.member(skill)).map(skill => skillOption(skill, home));
  return { groups, groupedIds, ids, titles, options, policyError };
}

function extensionChoices(
  { groups, groupedIds, ids, titles, options }: ReturnType<typeof mentionCatalog>,
  query: string,
  onExtension: Props["onExtension"],
  expanded: string | null,
  openGroup: (id: string) => void,
  offerInstall: (plugin: BuiltinPlugin) => void,
): Choice[] {
  const term = query.toLocaleLowerCase();
  const rows: Choice[] = [];
  const candidates: typeof options = [];
  for (const { plugin, state, options: members } of groups) {
    const { id, reference, keyword, guide, Icon } = plugin;
    if (expanded) {
      if (expanded === id) candidates.push(...members);
      continue;
    }
    if (!plugin.matches(term)) {
      candidates.push(...members);
      continue;
    }
    const open = () => openGroup(id);
    if (!term && rows.length >= 4) break;
    const subtitle = state === "disabled" ? guide.title + "已关闭 · 选择单项技能" : members.map(item => item.title).join("、");
    rows.push({ key: id, Icon, title: reference.label, subtitle, rank: 0, expand: { label: "选择" + keyword + "技能", open },
      choose: state === "disabled" ? open : state === "install" ? () => offerInstall(plugin) : () => onExtension(reference) });
  }
  if (!expanded) {
    candidates.push(...options);
    for (const id of ids) {
      if (!term && rows.length >= 4) break;
      if (!term && groupedIds.has(id)) continue;
      const [name, source] = id.split("@");
      const title = titles.get(id) || name;
      const names = [name, title].map(value => value.toLocaleLowerCase());
      if (!names.some(value => value.includes(term))) continue;
      const subtitle = managedPackageName(id) ? "个人插件" : source ? "插件 · " + source : "插件";
      rows.push({ key: id, Icon: Package, title, subtitle, rank: names.includes(term) ? 0 : 1,
        choose: () => onExtension({ type: "mention", name, path: "plugin://" + id, ...(title !== name && { label: title }) }) });
    }
  }

  let standalone = 0;
  for (const { skill, reference, title, description, Icon, source, matches } of candidates) {
    if (!expanded && !term && skill.pluginId) continue;
    if (!expanded && !matches(term)) continue;
    const names = [title, skill.name, skill.name.slice(skill.name.lastIndexOf(":") + 1)].map(name => name.toLocaleLowerCase());
    const rank = names.includes(term) ? 0 : names.some(name => name.includes(term)) ? 1 : 2;
    rows.push({ key: skill.path, Icon, title, subtitle: source ? source + " · " + description : description,
      rank: expanded ? 0 : rank, choose: () => onExtension(reference) });
    if (!term && !expanded && ++standalone >= 4) break;
  }
  return rows.sort((a, b) => a.rank - b.rank).slice(0, 12);
}

export function ComposerMentionMenu(props: Props): ReactElement {
  const { query, searchFiles, listSkills, listPackages, listLocalPlugins, onFile, onExtension, home, scope: { cwd, threadId } } = props;
  const [catalog, setCatalog] = useState<{ skills: SkillMetadata[]; packages: PersonalPackage[]; local: LocalPlugins; errors: string[] }>();
  const [files, setFiles] = useState<{ query: string; results: FuzzyFileSearchResult[]; error?: string }>();
  const [expanded, setExpanded] = useState<string | null>(null);
  const [install, setInstall] = useState<{ plugin: BuiltinPlugin; busy: boolean } | null>(null);
  const [installError, setInstallError] = useState("");
  const request = useRef<symbol | null>(null);
  useLayoutEffect(() => {
    setExpanded(null);
    setInstall(null);
    setInstallError("");
    return () => { request.current = null; };
  }, [query]);
  async function confirmInstall() {
    if (!install || request.current) return;
    const { plugin } = install;
    const token = Symbol();
    request.current = token;
    setInstall({ plugin, busy: true });
    setInstallError("");
    try {
      await props.installBuiltinPlugin(home, plugin.id);
      if (request.current === token) onExtension(plugin.reference);
    } catch (error) {
      if (request.current !== token) return;
      setInstallError(errorMessage(error));
      setInstall({ plugin, busy: false });
    } finally {
      if (request.current === token) request.current = null;
    }
  }
  const [selection, setSelection] = useState<string>();
  const list = useRef<HTMLDivElement>(null);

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
    void Promise.allSettled([listSkills(), listPackages(), listLocalPlugins(cwd)]).then(([skills, packages, local]) => {
      if (active) setCatalog({
        skills: skills.status === "fulfilled" ? skills.value : [],
        packages: packages.status === "fulfilled" ? packages.value : [],
        local: local.status === "fulfilled" ? local.value : [],
        errors: [skills, packages, local].flatMap(r => r.status === "rejected" ? [errorMessage(r.reason)] : []),
      });
    });
    return () => { active = false; };
  }, [listSkills, listPackages, listLocalPlugins, cwd, props.revision]);
  useEffect(() => {
    let active = true;
    setSelection(undefined);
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
  const directory = useMemo(() => mentionCatalog(home, { cwd, threadId }, catalog?.skills ?? [], catalog?.packages ?? [], catalog?.local ?? []),
    [catalog, home, cwd, threadId]);
  const choices = useMemo(() => extensionChoices(directory, query, onExtension, expanded, id => {
    setExpanded(id);
    setSelection(undefined);
  }, plugin => setInstall({ plugin, busy: false })), [directory, query, onExtension, expanded]);
  const sources = props.multiRoot && query ? new Set(matches?.results.map(file => file.root)) : null;
  function fileLocation(file: FuzzyFileSearchResult) {
    if (!sources) return file.match_type === "directory" ? "目录" : file.file_name === file.path ? "文件" : file.path;
    const label = projectName(file.root);
    const duplicate = [...sources].some(root => root !== file.root && projectName(root) === label);
    const relative = projectRelativePath(file.root, file.path);
    const parent = relative.slice(0, -file.file_name.length).replace(/[\\/]+$/, "");
    const source = duplicate ? file.root : label;
    return parent ? source + " / " + parent : source;
  }
  const results: Choice[] = expanded ? [] : (matches?.results ?? []).map(file => ({
    rank: query && file.file_name.toLocaleLowerCase() === query.toLocaleLowerCase() ? 0 : 3,
    key: file.root + ":" + file.path, Icon: file.match_type === "directory" ? Folder : File, title: file.file_name,
    subtitle: fileLocation(file),
    fullPath: sources ? resolveFileSearchPath(file) : undefined,
    choose: () => onFile(file),
  }));
  const browse = !query && !expanded;
  const items: Choice[] = install ? [
    { key: "install", Icon: install.plugin.Icon, title: install.busy ? "正在安装…" : "安装并引用" + install.plugin.reference.label,
      subtitle: "仅添加" + install.plugin.guide.title + "技能", rank: 0, choose: () => void confirmInstall() },
  ] : [...choices, ...results].sort((a, b) => a.rank - b.rank);
  if (install && !install.busy) items.push({ key: "cancel", Icon: ChevronLeft, title: "返回", subtitle: "", rank: 0,
    choose: () => { setInstall(null); setSelection(install.plugin.id); setInstallError(""); } });
  if (browse && !install) {
    if (choices.length) items[0] = { ...items[0], section: "插件与技能" };
    if (results.length) items[choices.length] = { ...results[0], section: "项目文件" };
    items.unshift({ key: "attach", section: "添加", rank: 0, Icon: Paperclip,
      title: "文件和文件夹", subtitle: "", choose: props.onAttachments });
  }
  const index = Math.max(0, items.findIndex(row => row.key === selection));
  const loading = !catalog || (!expanded && !matches);
  useImperativeHandle(props.ref, () => event => {
    if (event.nativeEvent.isComposing || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return false;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (!items.length) return false;
      setSelection(items[(index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length].key);
    } else if (event.key === "ArrowRight" && items[index]?.expand) {
      items[index].expand.open();
    } else if (event.key === "ArrowLeft" && expanded) {
      setExpanded(null);
      setSelection(expanded);
    } else if (event.key === "Enter" || event.key === "Tab") {
      if (!items.length && !(loading && event.key === "Enter")) return false;
      items[index]?.choose();
    } else return false;
    event.preventDefault();
    return true;
  });
  useEffect(() => {
    const selected = list.current?.querySelector('[aria-selected="true"]');
    const input = list.current?.parentElement?.querySelector(".composer-input");
    if (!selected) return;
    if (index === 0) list.current!.scrollTop = 0;
    else selected.scrollIntoView({ block: "nearest" });
    input?.setAttribute("aria-activedescendant", selected.id);
    return () => input?.removeAttribute("aria-activedescendant");
  }, [index, query, expanded, items.length]);

  return <div ref={list} className="file-mention-menu" role="listbox" id="composer-mentions" aria-label={(expanded && builtinPlugins.byId(expanded)?.reference.label) || "技能、插件与项目文件"}>
    {items.map(({ key, section, Icon, title, subtitle, fullPath, choose, expand }, i) => <Fragment key={key}>
      {section && <div className="mention-section" role="presentation">{section}</div>}
      <div className="mention-row" role="presentation" onMouseDown={event => event.preventDefault()}
        onMouseMove={() => { if (i !== index) setSelection(key); }}>
        <button type="button" role="option" disabled={install?.busy} id={`mention-option-${i}`} aria-selected={i === index} tabIndex={-1}
          title={fullPath ?? (expand ? "引用整组 · " + subtitle : subtitle ? title + " · " + subtitle : title)}
          aria-keyshortcuts={key === "attach" ? "Control+U" : undefined} onClick={choose}>
          <Icon aria-hidden="true" />
          <span><strong>{title}</strong>{subtitle && <small>{subtitle}</small>}</span>
          {key === "attach" && <kbd>Ctrl+U</kbd>}
        </button>
        {expand && <button type="button" className="mention-disclosure" tabIndex={-1} onClick={expand.open}
          aria-label={expand.label} title={expand.label + " (→)"} aria-keyshortcuts="ArrowRight"><ChevronRight aria-hidden="true" /></button>}
      </div>
    </Fragment>)}
    {!items.length && <p role="status">{loading ? "搜索中…" : "没有匹配的技能、插件或文件"}</p>}
    {[...new Set([...(catalog?.errors ?? []), directory.policyError, matches?.error, installError])].map(error =>
      error && <p key={error} role="alert">{error}</p>)}
  </div>;
}
