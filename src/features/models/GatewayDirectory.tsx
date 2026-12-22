import { useState } from "react";
import { Plus, Search, Star, X } from "lucide-react";
import { CompactIconButton } from "../../shared/CompactIconButton";
import { addSelected, routeFor, supportsGeminiId, type ChannelDraft } from "./channelDraft";
import type { ModelProtocol, ModelRoute } from "./types";
import { useModelSearch } from "./useModelSearch";
import "./GatewayDirectory.css";

export const protocols: Record<ModelProtocol, string> = {
  responses: "Responses", chat: "Chat Completions", claude: "Claude Messages", gemini: "Gemini",
};

interface Props {
  draft: ChannelDraft;
  onChange: (next: ChannelDraft) => void;
}

export function GatewayDirectory({ draft, onChange }: Props) {
  const { directory, models, protocol, modelId } = draft;
  const [browse, setBrowse] = useState(!!directory);
  const checked = new Map(draft.pending.map(item => [item.id, item]));
  const [editing, setEditing] = useState("");
  const available = directory?.filter(item => !item.toolOnly) ?? [];
  const added = new Map(models.map(model => [model.id, model]));
  const candidates = new Map(available.map(item => [item.id, item]));
  const rows = browse ? available : models;
  const { query, search, visible, matches, more, onScroll } = useModelSearch<{ id: string }>(rows, row => row.id);
  const needle = query.trim();
  const manual = needle && !added.has(needle) && !checked.has(needle) && !directory?.some(item => item.id === needle);
  const invalid = protocol === "gemini" && !supportsGeminiId(needle);
  const capacity = 1000 - models.length;
  const canAdd = checked.size > 0 && checked.size <= capacity;

  function applySelection() {
    onChange(addSelected(draft));
    search("");
    setBrowse(false);
  }

  function addManual() {
    if (!manual || invalid || checked.size >= capacity) return;
    const route: ModelRoute = { id: needle, protocol, source: "manual", ...(protocol === "gemini" && { googleAuth: true }) };
    onChange(addSelected({ ...draft, pending: [...draft.pending, route] }));
    search("");
    setBrowse(false);
  }

  function toggle(id: string) {
    const pending = checked.has(id)
      ? draft.pending.filter(route => route.id !== id)
      : [...draft.pending, routeFor(candidates.get(id)!, protocol)];
    onChange({ ...draft, pending });
  }

  function remove(id: string) {
    const next = models.filter(item => item.id !== id);
    onChange({ ...draft, models: next, modelId: id === modelId ? next[0]?.id ?? "" : modelId });
    setEditing("");
  }

  return <section className="gateway-directory" aria-label="渠道模型">
    <header>
      <div className="gateway-views" role="group" aria-label="模型列表">
        <button type="button" aria-pressed={!browse} onClick={() => { setBrowse(false); search(""); }}>
          已添加 <span>{models.length}</span>
        </button>
        {directory && <button type="button" aria-pressed={browse} onClick={() => { setBrowse(true); search(""); }}>
          获取结果 <span>{available.length}</span>
        </button>}
      </div>
      {browse && <button type="button" className="secondary-button" disabled={!canAdd}
        onClick={applySelection}>
        <Plus aria-hidden="true" />添加所选{checked.size > 0 && ` (${checked.size})`}
      </button>}
      {!browse && modelId && <span className="gateway-selected" title={modelId}>默认 · {modelId}</span>}
    </header>
    <div className="gateway-search">
      <Search aria-hidden="true" />
      <input type="search" maxLength={256} value={query} onChange={event => search(event.target.value)}
        aria-label="搜索或添加模型" placeholder="搜索模型，或输入完整 ID 手动添加" onKeyDown={event => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "ArrowDown") {
            event.preventDefault();
            event.currentTarget.closest(".gateway-directory")?.querySelector<HTMLElement>(".gateway-list :is(input,button):enabled")?.focus();
          }
          if (event.key === "Enter") {
            event.preventDefault();
            if (browse && matches.length === 1) {
              const row = candidates.get(matches[0].id)!;
              if (checked.has(row.id) || (!added.has(row.id) && checked.size < capacity && (routeFor(row, protocol).protocol !== "gemini" || supportsGeminiId(row.id)))) toggle(row.id);
            } else if (!matches.length) addManual();
          }
        }} />
    </div>
    <div className="gateway-list" key={query + browse} onScroll={onScroll}>
      {checked.size > capacity && <span className="gateway-note" role="alert">此渠道还可添加 {capacity} 个模型</span>}
      {manual && <button type="button" className="gateway-manual" onClick={addManual} disabled={invalid || checked.size >= capacity}>
        <Plus aria-hidden="true" /><span>{invalid ? "Gemini 需要单个模型名称" : checked.size >= capacity ? "已达到 1000 个模型上限" : `手动添加 ${needle}`}</span><small>{protocols[protocol]}</small>
      </button>}
      {!matches.length && !manual && <span className="gateway-note">{!query && !models.length ? "获取模型后勾选添加，也可以手动输入模型 ID。" :
        directory?.some(item => item.id === needle && item.toolOnly) ? "该模型仅支持工具调用" :
        !browse && candidates.has(needle) ? "请在获取结果中勾选此模型" : "没有匹配的模型"}</span>}
      {visible.map(({ id }) => {
        const saved = added.get(id);
        const item = candidates.get(id);
        const conflict = saved && saved.source !== "manual" && !!item?.protocols.length && !item.protocols.includes(saved.protocol);
        if (browse && item) {
          const route = checked.get(id) ?? routeFor(item, protocol);
          const incompatible = route.protocol === "gemini" && !supportsGeminiId(id);
          return <label key={id} className="gateway-row" data-added={!!saved}>
            <input type="checkbox" aria-label={id} checked={!!saved || checked.has(id)} disabled={!!saved || (!checked.has(id) && (incompatible || checked.size >= capacity))}
              onChange={() => toggle(id)} />
            <span title={id}>{id}</span>
            <small data-conflict={!!conflict || incompatible}>{incompatible ? "ID 不支持 Gemini" : conflict ? `已添加 · 目录为 ${protocols[route.protocol]}`
              : saved ? "已添加" : route.protocol !== protocol ? `目录 · ${protocols[route.protocol]}` : protocols[route.protocol]}</small>
          </label>;
        }
        if (!saved) return null;
        const isDefault = id === modelId;
        return <div key={id} className="gateway-row" data-default={isDefault}>
          <CompactIconButton icon={<Star aria-hidden="true" />} label={id + (isDefault ? " 默认模型" : " 设为默认")}
            disabled={isDefault} title={isDefault ? "渠道默认模型" : "设为渠道默认模型"} onClick={() => onChange({ ...draft, modelId: id })} />
          <span title={id}>{id}</span>
          {editing === id ? <select aria-label={id + " 接入方式"} value={saved.protocol} autoFocus
            onBlur={() => setEditing("")} onChange={event => {
              const next = event.target.value as ModelProtocol;
              const updated: ModelRoute = { id, protocol: next, source: "manual", ...(next === "gemini" && { googleAuth: true }) };
              onChange({ ...draft, models: models.map(model => model.id === id ? updated : model) });
              setEditing("");
            }}>
            {Object.entries(protocols).map(([key, label]) => <option key={key} value={key} disabled={key === "gemini" && !supportsGeminiId(id)}>{label}</option>)}
          </select> : <button type="button" className="gateway-protocol" data-conflict={!!conflict} aria-label={id + " 修改接入方式"}
            onClick={() => setEditing(id)}>{conflict && <span>目录不符 · </span>}{protocols[saved.protocol]}</button>}
          <CompactIconButton label={id + " 移除"} title="移除模型" icon={<X aria-hidden="true" />} onClick={() => remove(id)} />
        </div>;
      })}
      {more && <button type="button" className="secondary-button" onClick={more}>显示更多模型</button>}
    </div>
  </section>;
}
