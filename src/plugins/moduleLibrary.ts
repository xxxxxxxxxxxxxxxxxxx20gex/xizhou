import { errorMessage } from "../shared/errors";

export interface Checklist {
  format: 1;
  type: "checklist";
  id: string;
  name: string;
  version: number;
  items: { id: string; text: string }[];
}

export type InstalledModule = { current: Checklist; previous?: Checklist; checked: string[] };
export interface ModuleLibrary {
  pinned: string[];
  personal: InstalledModule[];
}

const key = "xizhou.modules.v1";
const maxModules = 24;
const maxFileBytes = 32 * 1024;
const idPattern = /^[a-z][a-z0-9-]{0,63}$/;

function record(value: unknown, keys: string[]): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).every(name => keys.includes(name));
}

function isId(value: unknown): value is string {
  return typeof value === "string" && idPattern.test(value);
}

function text(value: unknown, limit: number) {
  if (typeof value !== "string" || !value.trim() || value.length > limit) {
    throw new Error(`清单文字需为 1 至 ${limit} 个字符。`);
  }
  return value.trim();
}

function checklist(value: unknown): Checklist {
  if (!record(value, ["format", "type", "id", "name", "version", "items"]) || value.format !== 1 || value.type !== "checklist") {
    throw new Error("请选择格式版本为 1 的检查清单 JSON 文件。");
  }
  const { id, version, items } = value;
  if (!isId(id) || typeof version !== "number" || !Number.isSafeInteger(version) || version < 1) {
    throw new Error("清单 ID 不符合规范或版本不是正整数。");
  }
  if (!Array.isArray(items) || !items.length || items.length > 100) throw new Error("清单需包含 1 至 100 项。");
  const ids = new Set<string>();
  return { format: 1, type: "checklist", id, version, name: text(value.name, 48), items: items.map(item => {
    if (!record(item, ["id", "text"]) || !isId(item.id) || ids.has(item.id)) {
      throw new Error("清单项只能包含唯一的 ID 和文字。");
    }
    ids.add(item.id);
    return { id: item.id, text: text(item.text, 240) };
  }) };
}

export async function readChecklist(file: File) {
  if (file.size > maxFileBytes) throw new Error("清单文件不能超过 32 KiB。");
  const source = await file.text();
  try {
    return checklist(JSON.parse(source));
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error("无法解析清单，请检查 JSON 格式。");
    throw error;
  }
}

export function localId(id: string) {
  return `local:${id}` as const;
}

function installed(value: unknown): InstalledModule {
  if (!record(value, ["current", "previous", "checked"]) || !Array.isArray(value.checked) || !value.checked.every(isId)) {
    throw new Error("清单进度数据异常。");
  }
  const current = checklist(value.current);
  const previous = value.previous === undefined ? undefined : checklist(value.previous);
  if (previous && previous.id !== current.id) throw new Error("清单历史版本 ID 不匹配。");
  return { current, previous, checked: value.checked };
}

export function loadLibrary(initialPins: readonly string[]) {
  const fallback = { pinned: [...initialPins], personal: [] };
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return { library: fallback, error: "" };
    const { pinned, personal } = JSON.parse(raw);
    if (!Array.isArray(pinned) || !pinned.every(id => typeof id === "string")
        || !Array.isArray(personal) || personal.length > maxModules) throw new Error("目录格式异常。");
    const modules = personal.map(installed);
    if (new Set(modules.map(item => item.current.id)).size !== modules.length) throw new Error("清单 ID 重复。");
    return { library: { pinned: pinned as string[], personal: modules }, error: "" };
  } catch (error) {
    return { library: fallback, error: "无法读取本机模块，原数据已保留。" + errorMessage(error) };
  }
}

export function saveLibrary(library: ModuleLibrary) {
  const raw = JSON.stringify(library);
  if (raw.length > 128 * 1024) throw new Error("本机模块总容量已满，请先移除不用的清单。");
  // One bounded write keeps versions, progress and pin removal consistent on quota failure.
  localStorage.setItem(key, raw);
}

export function installChecklist(library: ModuleLibrary, next: Checklist): ModuleLibrary {
  const existing = library.personal.find(m => m.current.id === next.id);
  if (!existing) {
    if (library.personal.length >= maxModules) throw new Error(`最多可安装 ${maxModules} 份个人清单。`);
    return { ...library, personal: [...library.personal, { current: next, checked: [] }] };
  }
  if (next.version <= existing.current.version) {
    throw new Error(`已安装「${existing.current.name}」v${existing.current.version}，请选择更新的版本。`);
  }
  const retained = new Set([...next.items, ...existing.current.items].map(item => item.id));
  return { ...library, personal: library.personal.map(item => item === existing
    ? { current: next, previous: existing.current, checked: existing.checked.filter(id => retained.has(id)) }
    : item) };
}
