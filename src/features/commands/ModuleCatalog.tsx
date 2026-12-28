import { Ellipsis, FileInput, Pin } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { CompactIconButton } from "../../shared/CompactIconButton";
import { errorMessage } from "../../shared/errors";
import { CatalogError, CatalogTabs, catalogSources, type CatalogSource } from "./CatalogTabs";
import { installChecklist, localId, readChecklist, type Checklist, type InstalledModule, type ModuleLibrary } from "../../plugins/moduleLibrary";
import type { WorkbenchModules } from "../../plugins/useWorkbenchModules";
import "./ModuleCatalog.css";

type Action =
  | { kind: "import"; next: Checklist; existing?: InstalledModule; personal: InstalledModule[] }
  | { kind: "manage" | "remove"; item: InstalledModule };

interface Props<Id extends string> {
  modules: WorkbenchModules<Id>;
  query: string;
  source: CatalogSource;
  onSource: (value: CatalogSource) => void;
  onInstalled: () => void;
  onOpen: (id: Id) => void;
}

export function ModuleCatalog<Id extends string>({ modules, query, source, onSource, onInstalled, onOpen }: Props<Id>) {
  const { library, pages, error, reload, save } = modules;
  const [failure, setFailure] = useState("");
  const [action, setAction] = useState<Action>();
  const [reading, setReading] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const importButton = useRef<HTMLButtonElement>(null);
  const personal = source === "个人";
  const visible = pages.filter(page => !!page.local === personal &&
    (!query || page.label.toLocaleLowerCase().includes(query) || page.id.includes(query)));

  function commit(next: ModuleLibrary) {
    try {
      save(next);
      setFailure("");
      setAction(undefined);
      if (action?.kind === "remove" || action?.kind === "import") {
        requestAnimationFrame(() => {
          if (document.activeElement === document.body) importButton.current?.focus();
        });
      }
      return true;
    } catch (reason) {
      setFailure("未能保存更改。" + errorMessage(reason));
      return false;
    }
  }

  async function preview(selected: File) {
    setReading(true);
    setFailure("");
    try {
      const next = await readChecklist(selected);
      const existing = library.personal.find(item => item.current.id === next.id);
      setAction({ kind: "import", next, existing, personal: installChecklist(library, next).personal });
    } catch (reason) {
      setFailure(errorMessage(reason));
    } finally {
      setReading(false);
    }
  }

  function apply(action: Action) {
    if (action.kind === "import") {
      if (commit({ ...library, personal: action.personal })) onInstalled();
      return;
    }
    const { item } = action;
    if (action.kind === "remove") {
      commit({ pinned: library.pinned.filter(id => id !== localId(item.current.id)),
        personal: library.personal.filter(value => value !== item) });
    } else if (item.previous) {
      const restored = { current: item.previous, previous: item.current, checked: item.checked };
      commit({ ...library, personal: library.personal.map(value => value === item ? restored : value) });
    }
  }

  const add = <>
    <input type="file" hidden ref={file} accept=".json,application/json" onChange={event => {
      const selected = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      if (selected) void preview(selected);
    }} />
    <button type="button" ref={importButton} className="skill-management-install" disabled={!!error} aria-disabled={reading}
      onClick={() => { if (!reading) file.current?.click(); }}><FileInput aria-hidden="true" size={14} />导入清单</button>
  </>;
  return <CatalogTabs label="功能模块来源" tabs={catalogSources} value={source} actions={add}
    onSelect={value => { setFailure(""); onSource(value); }}>
    <CatalogError message={error} retry={reload} />
    {!action && failure && <p className="error" role="alert">{failure}</p>}
    {visible.map(({ id, Icon, label, local }) => {
      const pinned = library.pinned.includes(id);
      return <div key={id} className="module-row">
        <button type="button" className="module-open" onClick={() => onOpen(id)}>
          <Icon /><span>{label}</span>
          {local && <small>{local.current.id} · v{local.current.version}</small>}
        </button>
        <CompactIconButton label={`固定${label}到侧栏`} title={pinned ? "取消固定" : "固定到侧栏"} aria-pressed={pinned}
          icon={<Pin fill={pinned ? "currentColor" : "none"} aria-hidden="true" />} disabled={!!error}
          onClick={() => commit({ ...library, pinned: pinned ? library.pinned.filter(value => value !== id) : [...library.pinned, id] })} />
        {local && <CompactIconButton label={`管理${label}`} icon={<Ellipsis aria-hidden="true" />} disabled={reading}
          onClick={() => { setFailure(""); setAction({ kind: "manage", item: local }); }} />}
      </div>;
    })}
    {!visible.length && !error && <p className="catalog-empty">{query ? "没有匹配的模块" : personal ? "暂无个人清单" : "暂无内置模块"}</p>}
    {action && <ModuleDialog action={action} failure={failure} apply={() => apply(action)}
      close={() => { setFailure(""); setAction(undefined); }}
      remove={item => { setFailure(""); setAction({ kind: "remove", item }); }} />}
  </CatalogTabs>;
}

function ModuleDialog({ action, failure, apply, close, remove }: {
  action: Action; failure: string; apply: () => void; close: () => void; remove: (item: InstalledModule) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  useLayoutEffect(() => { cancel.current?.focus(); }, [action.kind]);
  const current = action.kind === "import" ? action.next : action.item.current;
  const title = action.kind === "import" ? action.existing ? "更新清单" : "安装清单"
    : action.kind === "remove" ? "移除清单？" : "管理清单";
  const confirm = action.kind === "manage" ? action.item.previous && `恢复到 v${action.item.previous.version}`
    : action.kind === "remove" ? "移除" : title;
  return <dialog ref={ref} className="skill-update-confirm module-confirm" aria-label={title}
    onCancel={close} onKeyDown={event => event.stopPropagation()}>
    <h2>{title}</h2>
    {action.kind === "import" && action.existing && <p>当前为 {action.existing.current.name} · v{action.existing.current.version}</p>}
    <p>{current.name} · v{current.version} · {current.items.length} 项<br />{current.id}</p>
    {action.kind === "remove" && <p>将删除本机保存的版本和勾选记录。原文件会保留。</p>}
    {failure && <p className="error" role="alert">{failure}</p>}
    <footer>
      {action.kind === "manage" && <button type="button" className="skill-management-install module-remove"
        onClick={() => remove(action.item)}>移除…</button>}
      <button type="button" className="skill-management-install" ref={cancel} onClick={close}>取消</button>
      {confirm && <button type="button" className="skill-management-install" onClick={apply}>{confirm}</button>}
    </footer>
  </dialog>;
}
