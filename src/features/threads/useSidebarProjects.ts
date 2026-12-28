import { useEffect, useMemo, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { projectPathKey } from "../../shared/projectPath";

const LIMIT = 1_000;
export interface LocalProject { name: string; folders: string[] }
interface Projects { removed: string[]; added: string[]; order: string[]; pinned: string[]; configured: LocalProject[] }

function indexProjects(configured: LocalProject[]) {
  const index = new Map<string, LocalProject>();
  for (const project of configured) {
    for (const path of project.folders) index.set(projectPathKey(path), project);
  }
  return index;
}

function paths(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > LIMIT || value.some(path => typeof path !== "string" || !path.trim() || path.length > 32768)) throw new Error("invalid project paths");
  return [...new Set((value as string[]).map(projectPathKey))];
}

function readProjects(scope: string): Projects & { error: string } {
  try {
    const saved = localStorage.getItem(`codex-shell.sidebar-projects:${scope}`);
    if (saved !== null) {
      const value = JSON.parse(saved);
      const configured: LocalProject[] = value.configured === undefined ? [] : value.configured;
      if (!Array.isArray(configured) || configured.length > LIMIT) throw new Error("invalid projects");
      const seen = new Set<string>();
      for (const project of configured) {
        const keys = paths(project.folders);
        if (typeof project.name !== "string" || project.name.length > 64 || !keys.length || keys.length !== project.folders.length
          || keys.some(key => seen.has(key))) throw new Error("invalid local project");
        keys.forEach(key => seen.add(key));
      }
      return {
        removed: paths(value.removed), added: paths(value.added), order: paths(value.order === undefined ? [] : value.order),
        pinned: paths(value.pinned === undefined ? [] : value.pinned), configured, error: "",
      };
    }
    // Preserve the previous display preference until the first successful write.
    return { removed: paths(JSON.parse(localStorage.getItem(`codex-shell.hidden-projects:${scope}`) ?? "[]")), added: [], order: [], pinned: [], configured: [], error: "" };
  } catch {
    return { removed: [], added: [], order: [], pinned: [], configured: [], error: "无法读取侧栏项目设置。" };
  }
}

/** Only configured sources affect the workspace. Hiding a project leaves its sources intact. */
export function useSidebarProjects(home: string) {
  const scope = projectPathKey(home);
  const [state, setState] = useState(() => ({ scope, ...readProjects(scope) }));
  const [choosing, setChoosing] = useState(false);
  const current = useRef({ scope, alive: true, busy: false, generation: 0 });
  if (current.current.scope !== scope) {
    current.current.scope = scope;
    current.current.generation++;
  }
  useEffect(() => {
    const lifecycle = current.current;
    lifecycle.alive = true;
    return () => { lifecycle.alive = false; lifecycle.generation++; };
  }, []);
  if (state.scope !== scope) setState({ scope, ...readProjects(scope) });

  return useMemo(() => {
    const byFolder = indexProjects(state.configured);
    function save(path: string, remove: boolean) {
      // Read latest persisted membership so an outstanding picker cannot restore stale state.
      const previous = readProjects(scope);
      if (previous.error) { setState(last => ({ ...last, error: previous.error })); return false; }
      const owner = indexProjects(previous.configured).get(projectPathKey(path));
      const project = projectPathKey(owner?.folders[0] ?? path);
      const removed = previous.removed.filter(item => item !== project);
      const added = previous.added.filter(item => item !== project);
      (remove ? removed : added).push(project);
      return persist({ ...previous, removed, added }, previous);
    }

    function persist(next: Projects, previous: Projects) {
      if (next.removed.length > LIMIT || next.added.length > LIMIT || next.order.length > LIMIT || next.pinned.length > LIMIT || next.configured.length > LIMIT) {
        setState({ scope, ...previous, error: "项目列表已达上限，无法保存此次更改。" });
        return false;
      }
      try {
        const { removed, added, order, pinned, configured } = next;
        localStorage.setItem(`codex-shell.sidebar-projects:${scope}`, JSON.stringify({ removed, added, order, pinned, configured }));
        setState({ scope, ...next, error: "" });
        return true;
      } catch {
        setState({ scope, ...previous, error: "无法保存项目列表，请检查本地存储空间或权限。" });
        return false;
      }
    }

    function configure(path: string, name: string, folders: string[]) {
      const previous = readProjects(scope);
      if (previous.error) { setState(last => ({ ...last, error: previous.error })); return false; }
      const original = projectPathKey(path);
      const sources = new Set(folders.map(projectPathKey));
      const primary = projectPathKey(folders[0]);
      const configured = previous.configured.filter(item => projectPathKey(item.folders[0]) !== original);
      const conflict = configured.find(item => item.folders.some(folder => sources.has(projectPathKey(folder))));
      if (conflict) {
        setState({ scope, ...previous, error: `文件夹已属于「${conflict.name || conflict.folders[0]}」。` });
        return false;
      }
      if (folders.length > LIMIT) {
        setState({ scope, ...previous, error: "来源文件夹已达上限。" });
        return false;
      }
      if (folders.length > 1 || name.trim()) configured.push({ name: name.trim(), folders });
      // Moving the primary folder keeps this project's pin and position.
      const rekey = (keys: string[]) => keys.filter(key => !sources.has(key) || key === original)
        .map(key => key === original ? primary : key);
      const separate = (key: string) => key !== original && !sources.has(key);
      return persist({
        configured, removed: previous.removed.filter(separate), added: [...previous.added.filter(separate), primary],
        pinned: rekey(previous.pinned), order: rekey(previous.order),
      }, previous);
    }

    function move(source: string, target: string, after: boolean, visible: string[]) {
      const sourceKey = projectPathKey(source), targetKey = projectPathKey(target);
      const previous = readProjects(scope);
      if (previous.error) { setState(last => ({ ...last, error: previous.error })); return; }
      const members = visible.map(projectPathKey).filter(path => !previous.removed.includes(path));
      if (sourceKey === targetKey || !members.includes(sourceKey) || !members.includes(targetKey)) return;
      if (previous.pinned.includes(sourceKey) !== previous.pinned.includes(targetKey)) return;
      // Retain missing/removed projects so pagination and re-enrollment keep their order.
      const order = [...new Set([...previous.order, ...members])].filter(path => path !== sourceKey);
      order.splice(order.indexOf(targetKey) + Number(after), 0, sourceKey);
      persist({ ...previous, order }, previous);
    }

    function togglePin(path: string) {
      const project = projectPathKey(path);
      const previous = readProjects(scope);
      if (previous.error) { setState(last => ({ ...last, error: previous.error })); return; }
      const pinned = previous.pinned.includes(project) ? previous.pinned.filter(item => item !== project) : [...previous.pinned, project];
      persist({ ...previous, pinned }, previous);
    }

    async function add() {
      if (current.current.busy) return false;
      current.current.busy = true;
      const generation = current.current.generation;
      setChoosing(true);
      try {
        const selected = await open({ directory: true, multiple: false, title: "添加项目" });
        if (current.current.alive && current.current.generation === generation && typeof selected === "string" && selected.trim()) return save(selected, false);
      } catch {
        if (current.current.alive && current.current.generation === generation) setState(previous => ({ ...previous, error: "无法打开文件夹选择器，请重试。" }));
      } finally {
        current.current.busy = false;
        if (current.current.alive) setChoosing(false);
      }
      return false;
    }

    const removed = state.removed.flatMap(key => byFolder.get(key)?.folders.map(projectPathKey) ?? [key]);
    return {
      removed, added: state.added, order: state.order, pinned: state.pinned,
      error: state.error, choosing, add, move, togglePin, byFolder, configure,
      enroll: (path: string) => save(path, false), remove: (path: string) => save(path, true),
    };
  }, [choosing, scope, state]);
}
