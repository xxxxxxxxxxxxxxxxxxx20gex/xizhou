import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { projectKey, projectPathKey } from "../../shared/projectPath";
import type { Thread } from "../../generated/app-server/v2/Thread";
import type { Project } from "../../generated/app-server/v2/Project";
import { errorMessage } from "../../shared/errors";
import type { AppServerClient } from "../runtime/appServerClient";
import { folderName, indexProjects, keyOf, LEGACY_ROOTS, type LocalProject, projectChoices, projectFolders, uniqueFolders } from "./projectIndex";

const LIMIT = 1_000;
type ProjectClient = Pick<AppServerClient, "listProjects" | "createProject" | "updateProject" | "onNotification">;
interface Projects { removed: string[]; added: string[]; order: string[]; pinned: string[]; configured: LocalProject[] }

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
      for (const project of configured) {
        const keys = paths(project.folders);
        if (typeof project.name !== "string" || project.name.length > 64 || !keys.length) throw new Error("invalid local project");
        if (keys.length !== project.folders.length) project.folders = uniqueFolders(project.folders);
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
export function useSidebarProjects(home: string, client?: ProjectClient) {
  const scope = projectPathKey(home);
  const [state, setState] = useState(() => ({ scope, ...readProjects(scope) }));
  const [catalog, setCatalog] = useState<{ scope: string; data: Project[]; error: string }>({ scope: "", data: [], error: "" });
  const [choosing, setChoosing] = useState(false);
  const promotions = useRef(new Map<string, Promise<string | undefined>>());
  const current = useRef({ scope, alive: true, busy: false, generation: 0 });
  if (current.current.scope !== scope) {
    promotions.current.clear();
    current.current.scope = scope;
    current.current.generation++;
  }
  useEffect(() => {
    const lifecycle = current.current;
    lifecycle.alive = true;
    return () => { lifecycle.alive = false; lifecycle.generation++; };
  }, []);
  if (state.scope !== scope) setState({ scope, ...readProjects(scope) });

  useEffect(() => {
    if (!client || !home) return;
    let revision = 0;
    async function load(api: ProjectClient) {
      const request = ++revision;
      try {
        const data: Project[] = [];
        let cursor: string | null = null;
        const cursors = new Set<string>();
        do {
          const page = await api.listProjects({ cursor, limit: 100 });
          if (revision !== request) return;
          data.push(...page.data);
          cursor = page.nextCursor;
          if (cursor && (cursors.has(cursor) || !page.data.length)) throw new Error("项目列表分页异常，请重新连接。");
          if (cursor) cursors.add(cursor);
          if (cursor && data.length >= LIMIT) {
            setCatalog({ scope, data, error: "已显示前 1,000 个项目。" });
            return;
          }
        } while (cursor);
        setCatalog({ scope, data, error: "" });
      } catch (reason) {
        if (revision === request) setCatalog(last => ({
          scope, data: last.scope === scope ? last.data : [], error: `无法读取项目：${errorMessage(reason)}`,
        }));
      }
    }
    void load(client);
    const unsubscribe = client.onNotification("project/changed", () => void load(client));
    return () => { revision++; unsubscribe(); };
  }, [client, home, scope]);

  const index = useMemo(() => indexProjects(state.configured, catalog.scope === scope ? catalog.data : []),
    [catalog, scope, state.configured]);
  const latest = useRef(index);
  useLayoutEffect(() => { latest.current = index; }, [index]);
  const getProjectFolders = useCallback((cwd: string, id?: string | null) =>
    projectFolders(latest.current, cwd, id), []);

  return useMemo(() => {
    function save(path: string, remove: boolean) {
      // Read latest persisted membership so an outstanding picker cannot restore stale state.
      const previous = readProjects(scope);
      if (previous.error) { setState(last => ({ ...last, error: previous.error })); return false; }
      const project = projectPathKey(path);
      const removed = previous.removed.filter(item => item !== project);
      const added = previous.added.filter(item => item !== project);
      if (remove) removed.push(project);
      else if (!project.startsWith("id:")) added.push(project);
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

    function choices(path: string, history?: readonly Thread[]) {
      const key = projectPathKey(path);
      const legacy = !latest.current.has(key) && (state.added.includes(key) || state.removed.includes(key)
        || history?.some(row => !row.projectId && projectPathKey(row.cwd) === key));
      return projectChoices(latest.current, path, legacy);
    }

    async function configure(key: string, name: string, paths: string[], createNew = false) {
      if (!client || !home) {
        setState(last => ({ ...last, error: "请连接运行环境后再保存项目。" }));
        return;
      }
      const generation = current.current.generation;
      const folders = uniqueFolders(paths);
      const existing = !createNew ? latest.current.get(key) : undefined;
      if (key.startsWith("id:") && !existing) {
        setState(last => ({ ...last, error: "暂时无法读取该项目，请重新连接后重试。" }));
        return;
      }
      const id = existing?.id;
      if (folders.length > LIMIT) {
        setState(last => ({ ...last, error: "来源文件夹已达上限。" }));
        return;
      }
      const localKey = !createNew && !id ? key : undefined;
      if (localKey && state.error) {
        const saved = readProjects(scope);
        if (saved.error) { setState(last => ({ ...last, error: saved.error })); return; }
      }
      const params = { name: name.trim() || folderName(folders[0]), roots: folders.map(path => ({ path })) };
      try {
        const legacy = localKey ? existing?.folders ?? [localKey] : [];
        const { project } = id
          ? await client.updateProject({ ...params, projectId: id })
          : await client.createProject({ ...params, idempotencyKey: crypto.randomUUID(),
              metadata: legacy.length ? { [LEGACY_ROOTS]: JSON.stringify(legacy) } : undefined });
        if (current.current.generation !== generation) return;
        setCatalog(last => {
          const data = last.scope === scope ? [...last.data] : [];
          const position = data.findIndex(item => item.id === project.id);
          if (position === -1) data.push(project);
          else data[position] = project;
          return { scope, data, error: "" };
        });
        if (localKey) {
          const prefs = readProjects(scope);
          if (prefs.error) {
            setState(last => ({ ...last, error: prefs.error }));
            return project.id;
          }
          const next = projectKey("", project.id);
          const rekey = (keys: string[]) => keys.map(item => item === key ? next : item);
          persist({
            configured: prefs.configured.filter(item => projectPathKey(item.folders[0]) !== key),
            added: prefs.added.filter(item => item !== key), removed: rekey(prefs.removed),
            pinned: rekey(prefs.pinned), order: rekey(prefs.order),
          }, prefs);
        } else setState(last => ({ ...last, error: "" }));
        return project.id;
      } catch (reason) {
        if (current.current.generation === generation) setState(last => ({ ...last, error: `保存项目失败：${errorMessage(reason)}` }));
      }
    }

    async function select(path: string, key?: string) {
      const options = key ? [] : choices(path);
      if (options.length > 1) {
        setState(last => ({ ...last, error: "该文件夹属于多个项目，请从侧栏选择项目新建对话。" }));
        return;
      }
      const original = key ?? options[0]?.key ?? projectPathKey(path);
      const project = latest.current.get(original);
      if (state.removed.includes(original) && !save(original, false)) return;
      if (project?.id) return project.id;
      // Two clicks on the same legacy group must share the first native creation.
      const pending = promotions.current;
      if (pending.has(original)) return pending.get(original);
      const request = configure(original, project?.name ?? "", project?.folders ?? [path]);
      pending.set(original, request);
      try { return await request; }
      finally { if (pending.get(original) === request) pending.delete(original); }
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

    async function add(history?: readonly Thread[]) {
      if (current.current.busy) return false;
      current.current.busy = true;
      const generation = current.current.generation;
      setChoosing(true);
      try {
        const selected = await open({ directory: true, multiple: false, title: "添加项目" });
        if (!current.current.alive || current.current.generation !== generation || typeof selected !== "string" || !selected.trim()) return false;
        const key = projectPathKey(selected);
        const owners = choices(selected, history);
        const hidden = owners.find(project => state.removed.includes(project.key));
        if (hidden) return save(hidden.key, false);
        if (!client || state.removed.includes(key)) return save(key, false);
        const duplicate = owners.length > 0;
        const names = new Set(owners.map(project => project.label));
        let name = folderName(selected);
        for (let n = 2; names.has(name); n++) name = `${folderName(selected)} (${n})`;
        return !!await configure(key, name, [selected], duplicate);
      } catch {
        if (current.current.alive && current.current.generation === generation) setState(previous => ({ ...previous, error: "无法打开文件夹选择器，请重试。" }));
      } finally {
        current.current.busy = false;
        if (current.current.alive) setChoosing(false);
      }
      return false;
    }

    const hidden = new Set(state.removed);
    const removed = [...state.removed];
    const added = [...state.added];
    for (const [key, project] of index) {
      if (key.startsWith("id:")) {
        if (!hidden.has(key)) added.push(key);
      } else if (hidden.has(keyOf(project)) && key !== keyOf(project)) removed.push(key);
    }
    return {
      removed, added, order: state.order, pinned: state.pinned,
      error: state.error || (catalog.scope === scope ? catalog.error : ""), choosing, add, move, togglePin,
      index, configure, choices, select, getProjectFolders,
      enroll: (key: string) => save(key, false), remove: (key: string) => save(key, true),
    };
  }, [catalog, choosing, client, getProjectFolders, home, index, scope, state]);
}
