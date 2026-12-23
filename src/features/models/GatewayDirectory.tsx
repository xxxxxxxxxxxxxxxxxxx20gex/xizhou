import { useState } from "react";
import { Check, ChevronDown, ListChecks, ListX, Plus, Search, Star } from "lucide-react";
import { CompactIconButton } from "../../shared/CompactIconButton";
import type { ChannelDraft } from "./channelDraft";
import { acceptsModel, protocolLabels, protocolOptions, routeFor } from "./modelProtocols";
import type { ModelProtocol, ModelRoute } from "./types";
import { useModelSearch } from "./useModelSearch";
import "./GatewayDirectory.css";

interface Props {
  draft: ChannelDraft;
  picking: boolean;
  onChange: (next: ChannelDraft) => void;
}

export function GatewayDirectory({ draft, picking, onChange }: Props) {
  const { models, modelId } = draft;
  const directory = picking ? draft.directory : undefined;
  const [onlySelected, setOnlySelected] = useState(false);
  // Keep local entries available for re-selection until this editor or directory is replaced.
  const [local, setLocal] = useState(() => new Map(models.map(model => [model.id, model])));
  const checked = new Map(models.map(model => [model.id, model]));
  const rows = new Map(directory?.map(item => [item.id, item]));
  for (const id of local.keys()) {
    if (!rows.has(id)) rows.set(id, { id, protocols: [], toolOnly: false });
  }
  const choices = Array.from(rows.values(), item => {
    const route = checked.get(item.id) ?? local.get(item.id) ?? routeFor(item, draft);
    const unavailable = item.toolOnly ? "非对话" : !acceptsModel(route.protocol, item.id) ? "ID 不兼容"
      : route.source === "directory" && !protocolOptions(route, draft).length ? "接口不兼容" : "";
    return { ...item, route, unavailable };
  });
  const filtered = onlySelected ? choices.filter(item => checked.has(item.id)) : choices;
  const { query, search, visible, matches, more, onScroll } = useModelSearch(filtered, item => item.id + " " + (item.owner ?? ""));
  const needle = query.trim();
  const manual = needle && !onlySelected && !rows.has(needle) && (!matches.length || !directory);
  const known = manual && !picking ? draft.directory?.find(item => item.id === needle) : undefined;
  const canSelect = picking && !onlySelected ? matches.filter(item => !item.unavailable && !checked.has(item.id)) : [];
  const canClear = picking && matches.some(item => checked.has(item.id));
  const atLimit = models.length >= 1000;

  function update(next: Map<string, ModelRoute>) {
    onChange({ ...draft, models: Array.from(next.values()), modelId: next.has(modelId) ? modelId : next.keys().next().value ?? "" });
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
    if (!manual || atLimit || known?.toolOnly) return;
    const route = routeFor(known ?? { id: needle, protocols: [], toolOnly: false }, draft);
    setLocal(new Map(local).set(needle, route));
    update(new Map(checked).set(needle, route));
    search("");
  }

  return <section className="gateway-directory" aria-label="渠道模型" onKeyDown={event => {
    if (event.key === "Escape" && query && !event.nativeEvent.isComposing && !event.repeat) {
      event.preventDefault();
      event.stopPropagation();
      search("");
      event.currentTarget.querySelector("input")?.focus();
    }
  }}>
    <div className="gateway-search">
      <Search aria-hidden="true" />
      <input type="search" autoFocus={picking} maxLength={256} value={query} onChange={event => search(event.target.value)}
        aria-label="搜索或添加模型" placeholder={picking ? "搜索模型、厂商，或输入模型 ID" : "搜索已选模型，或输入完整 ID 添加"} onKeyDown={event => {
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
    {picking && <header>
      <div className="gateway-views" role="group" aria-label="显示范围">
        <button type="button" aria-pressed={!onlySelected} onClick={() => setOnlySelected(false)}>全部 <span>{rows.size}</span></button>
        <button type="button" aria-pressed={onlySelected} onClick={() => setOnlySelected(true)}>已选 <span>{models.length}</span></button>
      </div>
      <div className="gateway-batch">
        {!onlySelected && <button type="button" className="secondary-button" disabled={!canSelect.length || atLimit} onClick={() => selectMatches(true)}>
          <ListChecks aria-hidden="true" />{needle ? "全选匹配" : "全选"}
        </button>}
        <button type="button" className="secondary-button" disabled={!canClear} onClick={() => selectMatches(false)}>
          <ListX aria-hidden="true" />{needle ? "取消匹配" : "清空选择"}
        </button>
      </div>
    </header>}
    <div className="gateway-list" key={query + onlySelected} onScroll={onScroll}>
      {manual && <button type="button" className="gateway-manual" onClick={addManual} disabled={atLimit || known?.toolOnly}>
        <Plus aria-hidden="true" /><span>{known?.toolOnly ? "非对话模型" : atLimit ? "已达到 1000 个模型上限" : `手动添加 ${needle}`}</span>
      </button>}
      {!matches.length && !manual && <span className="gateway-note">{onlySelected && !models.length ? "暂无已选模型"
        : rows.size ? "没有匹配的模型" : "获取模型后勾选，或输入完整模型 ID"}</span>}
      {visible.map(item => {
        const { id, owner, route, unavailable } = item;
        const selected = checked.has(id);
        const isDefault = id === modelId;
        const showProtocol = selected && (onlySelected || !directory);
        const options = showProtocol ? protocolOptions(route, draft) : [];
        const withdrawn = showProtocol && !options.includes(route.protocol);
        const canChange = options.length > 1 || (options.length === 1 && withdrawn);
        return <div key={id} className="gateway-row" data-default={isDefault} data-unavailable={!!unavailable}>
          <label>
            <input type="checkbox" aria-label={id} checked={selected} disabled={!selected && (!!unavailable || atLimit)}
              onChange={() => toggle(item)} />
            <Check aria-hidden="true" />
            <span title={id}>{id}</span>
            {unavailable && <small>{unavailable}</small>}
            {owner && !onlySelected && <small title={owner}>{owner}</small>}
          </label>
          {showProtocol && !canChange && !unavailable && <small className="gateway-fixed-protocol">{protocolLabels[route.protocol]}</small>}
          {canChange && <div className="gateway-protocol">
            <select aria-label={id + " 接入方式"} value={route.protocol} onChange={event => {
              const protocol = event.target.value as ModelProtocol;
              const updated = routeFor({
                ...item, protocols: route.replacementProtocols ?? route.protocols ?? item.protocols,
                publicOnly: route.publicOnly, googleAuth: route.googleAuth || item.googleAuth,
              }, draft, protocol);
              setLocal(new Map(local).set(id, updated));
              update(new Map(checked).set(id, updated));
            }}>
              {withdrawn && <option disabled hidden value={route.protocol}>{protocolLabels[route.protocol]}</option>}
              {options.map(key => <option key={key} value={key}>{protocolLabels[key]}</option>)}
            </select>
            <ChevronDown aria-hidden="true" />
          </div>}
          {selected && <CompactIconButton icon={<Star aria-hidden="true" />} label={id + (isDefault ? " 默认模型" : " 设为默认")}
            disabled={isDefault} title={isDefault ? "渠道默认模型" : "设为渠道默认模型"} onClick={() => onChange({ ...draft, modelId: id })} />}
        </div>;
      })}
      {more && <button type="button" className="secondary-button" onClick={more}>显示更多模型</button>}
    </div>
  </section>;
}
