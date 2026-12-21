import { Fragment, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactElement, type Ref } from "react";
import { BriefcaseBusiness, File, Folder, Package, Paperclip, ChevronLeft, ChevronRight, type LucideIcon } from "lucide-react";
import type { FuzzyFileSearchResult } from "../../generated/app-server/FuzzyFileSearchResult";
import type { SkillMetadata } from "../../generated/app-server/v2/SkillMetadata";
import { errorMessage } from "../../shared/errors";
import { classifySkills, officeMember } from "../commands/skillCatalog";
import { isOfficeGuide, officeId, officeReference } from "../extensions/officePlugin";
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
  searchFiles: (query: string) => Promise<FuzzyFileSearchResult[]>;
  listPackages: () => Promise<PersonalPackage[]>;
  listLocalPlugins: ExtensionClient["listLocalPlugins"];
  listSkills: () => Promise<SkillMetadata[]>;
  revision?: number;
  installOffice: (home: string) => Promise<void>;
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
  choose: () => void;
  expand?: () => void;
}

type LocalPlugins = Awaited<ReturnType<Props["listLocalPlugins"]>>;

function mentionCatalog(home: string, scope: Scope, skills: SkillMetadata[], packages: PersonalPackage[], local: LocalPlugins) {
  const titles = new Map(local.filter(pkg => pkg.enabled).map(pkg => [pkg.id, pkg.title]));
  const disabled = new Set(local.filter(pkg => !pkg.enabled && !titles.has(pkg.id)).map(pkg => pkg.id));
  const { selectable, allowed, policyError } = selectableSkills(home, scope,
    skills.filter(skill => !skill.pluginId || !disabled.has(skill.pluginId)), packages);
  const { members } = classifySkills(selectable, home);
  const office = (members.get(officeId) ?? []).filter(skill => !isOfficeGuide(skill)).map(skill => skillOption(skill, home));
  const guide = skills.find(isOfficeGuide);
  const officeState = disabled.has(officeId) || guide?.enabled === false ? "disabled" : guide ? "ready" : "install";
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
  const officeIds = new Set(office.flatMap(row => row.skill.pluginId ?? []));
  const options = selectable.filter(skill => !officeMember(skill)).map(skill => skillOption(skill, home));
  ids.delete(officeId);
  return { officeState, office, officeIds, ids, titles, options, policyError };
}

function extensionChoices(
  { officeState, office, officeIds, ids, titles, options }: ReturnType<typeof mentionCatalog>,
  query: string,
  onExtension: Props["onExtension"],
  showOffice: boolean,
  openOffice: () => void,
  offerInstall: () => void,
): Choice[] {
  const term = query.toLocaleLowerCase();
  const rows: Choice[] = [];
  const groupOffice = !showOffice && (officeReference.label.includes(term) || officeId.includes(term)
    || ["办公插件", "栖舟办公插件"].includes(term));
  if (groupOffice && office.length) {
    const subtitle = officeState === "disabled" ? "办公协作已关闭 · 选择单项技能" : office.map(item => item.title).join("、");
    rows.push({ key: officeId, Icon: BriefcaseBusiness, title: officeReference.label, subtitle, rank: 0, expand: openOffice,
      choose: officeState === "disabled" ? openOffice : officeState === "install" ? offerInstall : () => onExtension(officeReference) });
  }
  if (!showOffice) {
    for (const id of ids) {
      if (!term && officeIds.has(id)) continue;
      const [name, source] = id.split("@");
      const title = titles.get(id) || name;
      const names = [name, title].map(value => value.toLocaleLowerCase());
      if (!names.some(value => value.includes(term))) continue;
      const subtitle = managedPackageName(id) ? "个人插件" : source ? "插件 · " + source : "插件";
      rows.push({ key: id, Icon: Package, title, subtitle, rank: names.includes(term) ? 0 : 1,
        choose: () => onExtension({ type: "mention", name, path: "plugin://" + id, ...(title !== name && { label: title }) }) });
      if (!term && rows.length >= 4) break;
    }
  }

  const candidates = showOffice ? office : groupOffice ? options : [...office, ...options];
  let standalone = 0;
  for (const { skill, reference, title, description, Icon, source, matches } of candidates) {
    if (!showOffice && !term && skill.pluginId) continue;
    if (!showOffice && !matches(term)) continue;
    const names = [title, skill.name, skill.name.slice(skill.name.lastIndexOf(":") + 1)].map(name => name.toLocaleLowerCase());
    const rank = names.includes(term) ? 0 : names.some(name => name.includes(term)) ? 1 : 2;
    rows.push({ key: skill.path, Icon, title, subtitle: source ? source + " · " + description : description,
      rank: showOffice ? 0 : rank, choose: () => onExtension(reference) });
    if (!term && !showOffice && ++standalone >= 4) break;
  }
  return rows.sort((a, b) => a.rank - b.rank).slice(0, 12);
}

export function ComposerMentionMenu(props: Props): ReactElement {
  const { query, searchFiles, listSkills, listPackages, listLocalPlugins, onFile, onExtension, home, scope: { cwd, threadId } } = props;
  const [catalog, setCatalog] = useState<{ skills: SkillMetadata[]; packages: PersonalPackage[]; local: LocalPlugins; errors: string[] }>();
  const [files, setFiles] = useState<{ query: string; results: FuzzyFileSearchResult[]; error?: string }>();
  const [officeQuery, setOfficeQuery] = useState<string | null>(null);
  const [install, setInstall] = useState<"confirm" | "busy" | null>(null);
  const [installError, setInstallError] = useState("");
  const request = useRef<symbol | null>(null);
  useLayoutEffect(() => {
    setInstall(null);
    setInstallError("");
    return () => { request.current = null; };
  }, [query]);
  async function confirmInstall() {
    if (request.current) return;
    const token = Symbol();
    request.current = token;
    setInstall("busy");
    setInstallError("");
    try {
      await props.installOffice(home);
      if (request.current === token) onExtension(officeReference);
    } catch (error) {
      if (request.current !== token) return;
      setInstallError(errorMessage(error));
      setInstall("confirm");
    } finally {
      if (request.current === token) request.current = null;
    }
  }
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
  const directory = useMemo(() => mentionCatalog(home, { cwd, threadId }, catalog?.skills ?? [], catalog?.packages ?? [], catalog?.local ?? []),
    [catalog, home, cwd, threadId]);
  const choices = useMemo(() => extensionChoices(directory, query, onExtension, showOffice, () => {
    setOfficeQuery(query);
    setSelection(undefined);
  }, () => setInstall("confirm")), [directory, query, onExtension, showOffice]);
  const results: Choice[] = showOffice ? [] : (matches?.results ?? []).map(file => ({
    rank: query && file.file_name.toLocaleLowerCase() === query.toLocaleLowerCase() ? 0 : 3,
    key: file.root + ":" + file.path, Icon: file.match_type === "directory" ? Folder : File, title: file.file_name,
    subtitle: file.match_type === "directory" ? "目录" : file.file_name === file.path ? "文件" : file.path, choose: () => onFile(file),
  }));
  const browse = !query && !showOffice;
  const items: Choice[] = install ? [
    { key: "install", Icon: BriefcaseBusiness, title: install === "busy" ? "正在安装…" : "安装并引用栖舟办公",
      subtitle: "仅添加办公协作技能", rank: 0, choose: () => void confirmInstall() },
  ] : [...choices, ...results].sort((a, b) => a.rank - b.rank);
  if (install === "confirm") items.push({ key: "cancel", Icon: ChevronLeft, title: "返回", subtitle: "", rank: 0,
    choose: () => { setInstall(null); setSelection(officeId); setInstallError(""); } });
  if (browse && !install) {
    if (choices.length) items[0] = { ...items[0], section: "插件与技能" };
    if (results.length) items[choices.length] = { ...results[0], section: "项目文件" };
    items.unshift({ key: "attach", section: "添加", rank: 0, Icon: Paperclip,
      title: "文件和文件夹", subtitle: "", choose: props.onAttachments });
  }
  const index = Math.max(0, items.findIndex(row => row.key === selection));
  const loading = !catalog || (!showOffice && !matches);
  useImperativeHandle(props.ref, () => event => {
    if (event.nativeEvent.isComposing || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return false;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (!items.length) return false;
      setSelection(items[(index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length].key);
    } else if (event.key === "ArrowRight" && items[index]?.expand) {
      items[index].expand();
    } else if (event.key === "ArrowLeft" && showOffice) {
      setOfficeQuery(null);
      setSelection(officeId);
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
  }, [index, query, showOffice, items.length]);

  return <div ref={list} className="file-mention-menu" role="listbox" id="composer-mentions" aria-label={showOffice ? "栖舟办公" : "技能、插件与项目文件"}>
    {items.map(({ key, section, Icon, title, subtitle, choose, expand }, i) => <Fragment key={key}>
      {section && <div className="mention-section" role="presentation">{section}</div>}
      <div className="mention-row" role="presentation" onMouseDown={event => event.preventDefault()}
        onMouseMove={() => { if (i !== index) setSelection(key); }}>
        <button type="button" role="option" disabled={install === "busy"} id={`mention-option-${i}`} aria-selected={i === index} tabIndex={-1}
          title={expand ? "引用整组 · " + subtitle : subtitle ? title + " · " + subtitle : title}
          aria-keyshortcuts={key === "attach" ? "Control+U" : undefined} onClick={choose}>
          <Icon aria-hidden="true" />
          <span><strong>{title}</strong>{subtitle && <small>{subtitle}</small>}</span>
          {key === "attach" && <kbd>Ctrl+U</kbd>}
        </button>
        {expand && <button type="button" className="mention-disclosure" tabIndex={-1} onClick={expand}
          aria-label="选择办公技能" title="选择办公技能 (→)" aria-keyshortcuts="ArrowRight"><ChevronRight aria-hidden="true" /></button>}
      </div>
    </Fragment>)}
    {!items.length && <p role="status">{loading ? "搜索中…" : "没有匹配的技能、插件或文件"}</p>}
    {[...new Set([...(catalog?.errors ?? []), directory.policyError, matches?.error, installError])].map(error =>
      error && <p key={error} role="alert">{error}</p>)}
  </div>;
}
