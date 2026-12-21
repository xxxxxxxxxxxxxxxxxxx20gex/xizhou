import { Fragment, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactElement, type Ref } from "react";
import { BriefcaseBusiness, File, Folder, Package, Paperclip, ChevronRight, type LucideIcon } from "lucide-react";
import type { FuzzyFileSearchResult } from "../../generated/app-server/FuzzyFileSearchResult";
import type { SkillMetadata } from "../../generated/app-server/v2/SkillMetadata";
import { errorMessage } from "../../shared/errors";
import { classifySkills, officeId, officeMember } from "../commands/skillCatalog";
import type { PersonalPackage } from "../extensions/pluginPackages";
import { selectableSkills, skillOption } from "../commands/skillSelection";
import { managedPackageName, packageId, type Scope } from "../extensions/pluginPolicy";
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
}

function mentionCatalog(home: string, scope: Scope, skills: SkillMetadata[], packages: PersonalPackage[]) {
  const { selectable, allowed, policyError } = selectableSkills(home, scope, skills, packages);
  const { members } = classifySkills(selectable, home);
  const office = (members.get(officeId) ?? []).map(skill => skillOption(skill, home));
  const ids = new Set([...members.keys()].filter(id => id !== officeId));
  for (const pkg of packages) {
    if (allowed.has(pkg.name) && pkg.mcpServers?.length) ids.add(packageId(pkg.name));
  }
  const options = selectable.filter(skill => !officeMember(skill)).map(skill => skillOption(skill, home));
  return { office, ids, options, policyError };
}

function extensionChoices(
  { office, ids, options }: ReturnType<typeof mentionCatalog>,
  query: string,
  onExtension: Props["onExtension"],
  showOffice: boolean,
  openOffice: () => void,
): Choice[] {
  const term = query.toLocaleLowerCase();
  const rows: Choice[] = [];
  const groupOffice = !showOffice && ("栖舟办公".includes(term) || "office".startsWith(term));
  if (groupOffice && office.length) {
    rows.push({ key: "office", Icon: BriefcaseBusiness, title: "栖舟办公", subtitle: office.map(item => item.title).join("、"), rank: 0, choose: openOffice });
  }
  if (!showOffice) {
    for (const id of ids) {
      const [name, source] = id.split("@");
      const normalized = name.toLocaleLowerCase();
      if (!normalized.includes(term)) continue;
      const subtitle = managedPackageName(id) ? "个人插件" : source ? "插件 · " + source : "插件";
      rows.push({ key: id, Icon: Package, title: name, subtitle, rank: normalized === term ? 0 : 1,
        choose: () => onExtension({ type: "mention", name, path: "plugin://" + id }) });
      if (!term && rows.length >= 4) break;
    }
  }

  const candidates = showOffice ? office : groupOffice ? options : [...office, ...options];
  let standalone = 0;
  for (const { skill, title, description, Icon, source, matches } of candidates) {
    if (!showOffice && !term && skill.pluginId) continue;
    if (!showOffice && !matches(term)) continue;
    const names = [title, skill.name, skill.name.slice(skill.name.lastIndexOf(":") + 1)].map(name => name.toLocaleLowerCase());
    const rank = names.includes(term) ? 0 : names.some(name => name.includes(term)) ? 1 : 2;
    rows.push({ key: skill.path, Icon, title, subtitle: source ? source + " · " + description : description,
      rank: showOffice ? 0 : rank, choose: () => onExtension({ name: skill.name, path: skill.path }) });
    if (!term && !showOffice && ++standalone >= 4) break;
  }
  return rows.sort((a, b) => a.rank - b.rank).slice(0, 12);
}

export function ComposerMentionMenu(props: Props): ReactElement {
  const { query, searchFiles, listSkills, listPackages, onFile, onExtension, home, scope: { cwd, threadId } } = props;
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
  const directory = useMemo(() => mentionCatalog(home, { cwd, threadId }, catalog?.skills ?? [], catalog?.packages ?? []),
    [catalog, home, cwd, threadId]);
  const choices = useMemo(() => extensionChoices(directory, query, onExtension, showOffice, () => {
    setOfficeQuery(query);
    setSelection(undefined);
  }), [directory, query, onExtension, showOffice]);
  const results: Choice[] = showOffice ? [] : (matches?.results ?? []).map(file => ({
    rank: query && file.file_name.toLocaleLowerCase() === query.toLocaleLowerCase() ? 0 : 3,
    key: file.root + ":" + file.path, Icon: file.match_type === "directory" ? Folder : File, title: file.file_name,
    subtitle: file.match_type === "directory" ? "目录" : file.file_name === file.path ? "文件" : file.path, choose: () => onFile(file),
  }));
  const browse = !query && !showOffice;
  const items = [...choices, ...results].sort((a, b) => a.rank - b.rank);
  if (browse) {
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
    if (index === 0) list.current!.scrollTop = 0;
    else selected.scrollIntoView({ block: "nearest" });
    input?.setAttribute("aria-activedescendant", selected.id);
    return () => input?.removeAttribute("aria-activedescendant");
  }, [index, query, showOffice, items.length]);

  return <div ref={list} className="file-mention-menu" role="listbox" id="composer-mentions" aria-label={showOffice ? "栖舟办公" : "技能、插件与项目文件"}>
    {items.map(({ key, section, Icon, title, subtitle, choose }, i) => <Fragment key={key}>
      {section && <div className="mention-section" role="presentation">{section}</div>}
      <button type="button" role="option" id={`mention-option-${i}`} aria-selected={i === index} tabIndex={-1}
        title={subtitle ? title + " · " + subtitle : title} aria-keyshortcuts={key === "attach" ? "Control+U" : undefined}
        onMouseMove={() => { if (i !== index) setSelection(key); }} onMouseDown={event => event.preventDefault()} onClick={choose}>
        <Icon aria-hidden="true" />
        <span><strong>{title}</strong>{subtitle && <small>{subtitle}</small>}</span>
        {key === "attach" && <kbd>Ctrl+U</kbd>}
        {key === "office" && <ChevronRight className="mention-disclosure" aria-hidden="true" />}
      </button>
    </Fragment>)}
    {!items.length && <p role="status">{loading ? "搜索中…" : "没有匹配的技能、插件或文件"}</p>}
    {[...new Set([...(catalog?.errors ?? []), directory.policyError, matches?.error])].map(error =>
      error && <p key={error} role="alert">{error}</p>)}
  </div>;
}
