import { useState } from "react";
import { Plus, Search, Star } from "lucide-react";
import { CompactIconButton } from "../../shared/CompactIconButton";
import { routeFor, supportsGeminiId, usesGoogleKey, type ChannelDraft } from "./channelDraft";
import type { DiscoveredModel, ModelProtocol, ModelRoute } from "./types";
import { useModelSearch } from "./useModelSearch";
import "./GatewayDirectory.css";

const protocols: Record<ModelProtocol, string> = {
  responses: "Responses", chat: "Chat Completions", claude: "Claude Messages", gemini: "Gemini",
};

interface Props {
  draft: ChannelDraft;
  onChange: (next: ChannelDraft) => void;
}

export function GatewayDirectory({ draft, onChange }: Props) {
  const { directory, models, modelId } = draft;
  const [onlySelected, setOnlySelected] = useState(false);
  const [editing, setEditing] = useState("");
  // Keep local entries available for re-selection until this editor or directory is replaced.
  const [local, setLocal] = useState(() => new Map(models.map(model => [model.id, model])));
  const checked = new Map(models.map(model => [model.id, model]));
  const rows = new Map(directory?.map(item => [item.id, item]));
  for (const id of local.keys()) {
    if (!rows.has(id)) rows.set(id, { id, protocols: [], toolOnly: false });
  }
  const choices = Array.from(rows.values(), item => {
    const route = checked.get(item.id) ?? local.get(item.id) ?? routeFor(item, draft);
    const unavailable = item.toolOnly ? "非对话" : route.protocol === "gemini" && !supportsGeminiId(item.id) ? "ID 不兼容" : "";
    return { ...item, route, unavailable };
  });
  const filtered = onlySelected ? choices.filter(item => checked.has(item.id)) : choices;
  const { query, search, visible, matches, more, onScroll } = useModelSearch(filtered, item => item.id + " " + (item.owner ?? ""));
  const needle = query.trim();
  const manual = needle && !onlySelected && !rows.has(needle) && (!matches.length || !directory);
  const canSelect = matches.filter(item => !item.unavailable && !checked.has(item.id));
  const canClear = matches.some(item => checked.has(item.id));
  const atLimit = models.length >= 1000;

  function update(next: Map<string, ModelRoute>) {
    onChange({ ...draft, models: Array.from(next.values()), modelId: next.has(modelId) ? modelId : next.keys().next().value ?? "" });
    setEditing("");
  }

  function toggle(item: typeof choices[number]) {
    const next = new Map(checked);
    if (!next.delete(item.id)) {
      if (item.unavailable || atLimit) return;
      next.set(item.id, item.route);
    }
    update(next);
  }

  function selectMatches(select: boolean) {
    const next = new Map(checked);
    if (select) {
      for (const item of canSelect.slice(0, 1000 - next.size)) next.set(item.id, item.route);
    } else {
      for (const item of matches) next.delete(item.id);
    }
    update(next);
  }

  function addManual() {
    if (!manual || atLimit) return;
    const item: DiscoveredModel = { id: needle, protocols: [], toolOnly: false };
    const route = routeFor(item, draft);
    if (route.protocol === "gemini" && !supportsGeminiId(needle)) route.protocol = "chat";
    setLocal(new Map(local).set(needle, route));
    update(new Map(checked).set(needle, route));
    search("");
  }

  return <section className="gateway-directory" aria-label="渠道模型">
    <div className="gateway-search">
      <Search aria-hidden="true" />
      <input type="search" maxLength={256} value={query} onChange={event => search(event.target.value)}
        aria-label="搜索或添加模型" placeholder="搜索模型、厂商，或输入模型 ID" onKeyDown={event => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "ArrowDown") {
            event.preventDefault();
            event.currentTarget.closest(".gateway-directory")?.querySelector<HTMLElement>(".gateway-list :is(input,button):enabled")?.focus();
          }
          if (event.key === "Enter") {
            event.preventDefault();
            if (matches.length === 1) toggle(matches[0]);
            else if (!matches.length && manual) addManual();
          }
        }} />
    </div>
    <header>
      <div className="gateway-views">
        <button type="button" disabled={!canSelect.length || atLimit} onClick={() => selectMatches(true)}>{needle ? "全选匹配" : "全选"}</button>
        <button type="button" disabled={!canClear} onClick={() => selectMatches(false)}>{needle ? "取消匹配" : "全不选"}</button>
        <span>已选 {models.length} / {rows.size}</span>
      </div>
      <label><input type="checkbox" checked={onlySelected} onChange={event => setOnlySelected(event.target.checked)} />只看已选</label>
    </header>
    <div className="gateway-list" key={query + onlySelected} onScroll={onScroll}>
      {manual && <button type="button" className="gateway-manual" onClick={addManual} disabled={atLimit}>
        <Plus aria-hidden="true" /><span>{atLimit ? "已达到 1000 个模型上限" : `手动添加 ${needle}`}</span>
      </button>}
      {!matches.length && !manual && <span className="gateway-note">{onlySelected && !models.length ? "暂无已选模型"
        : rows.size ? "没有匹配的模型" : "获取模型后勾选，或输入完整模型 ID"}</span>}
      {visible.map(item => {
        const { id, owner, route, unavailable } = item;
        const selected = checked.has(id);
        const isDefault = id === modelId;
        return <div key={id} className="gateway-row" data-default={isDefault} data-unavailable={!!unavailable}>
          <label>
            <input type="checkbox" aria-label={id} checked={selected} disabled={!selected && (!!unavailable || atLimit)}
              onChange={() => toggle(item)} />
            <span title={id}>{id}</span>
            {unavailable ? <small>{unavailable}</small> : route.publicOnly && <small className="gateway-public">权限待确认</small>}
            {owner && !onlySelected && <small title={owner}>{owner}</small>}
          </label>
          {selected && (onlySelected || !directory) && (editing === id
            ? <select aria-label={id + " 接入方式"} value={route.protocol} autoFocus
              onBlur={() => setEditing("")} onChange={event => {
                const protocol = event.target.value as ModelProtocol;
                const updated: ModelRoute = { id, protocol, source: "manual", publicOnly: route.publicOnly,
                  ...(protocol === "gemini" && usesGoogleKey(item, draft) && { googleAuth: true }) };
                setLocal(new Map(local).set(id, updated));
                update(new Map(checked).set(id, updated));
              }}>
              {Object.entries(protocols).map(([key, label]) => <option key={key} value={key} disabled={key === "gemini" && !supportsGeminiId(id)}>{label}</option>)}
            </select>
            : <button type="button" className="gateway-protocol" aria-label={id + " 修改接入方式"}
              onClick={() => setEditing(id)}>{protocols[route.protocol]}</button>)}
          {selected && <CompactIconButton icon={<Star aria-hidden="true" />} label={id + (isDefault ? " 默认模型" : " 设为默认")}
            disabled={isDefault} title={isDefault ? "渠道默认模型" : "设为渠道默认模型"} onClick={() => onChange({ ...draft, modelId: id })} />}
        </div>;
      })}
      {more && <button type="button" className="secondary-button" onClick={more}>显示更多模型</button>}
    </div>
  </section>;
}
