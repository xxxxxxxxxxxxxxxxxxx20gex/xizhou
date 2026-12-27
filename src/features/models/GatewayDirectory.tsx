import { useState } from "react";
import { Check, ChevronDown, ListChecks, ListX, Plus, Search, Star } from "lucide-react";
import { CompactIconButton } from "../../shared/CompactIconButton";
import type { ChannelDraft } from "./channelDraft";
import { acceptsModel, protocolLabels, protocolOptions, routeFor } from "./modelProtocols";
import type { DiscoveredModel, ModelCategory, ModelProtocol, ModelRoute } from "./types";
import { useModelSearch } from "./useModelSearch";
import "./GatewayDirectory.css";

const categories = [
  ["language", "大语言"], ["image", "图片"], ["video", "视频"], ["audio", "音频"], ["other", "其他"],
] as const;

type View = "all" | "selected" | ModelCategory;

interface Props {
  draft: ChannelDraft;
  picking: boolean;
  onChange: (next: ChannelDraft) => void;
}

export function GatewayDirectory({ draft, picking, onChange }: Props) {
  const { models, modelId } = draft;
  const directory = picking ? draft.directory : undefined;
  const [requestedView, setView] = useState<View>(() => directory?.some(item => item.category === "language") ? "language" : "all");
  // Keep local entries available for re-selection until this editor or directory is replaced.
  const [local, setLocal] = useState(() => new Map(models.map(model => [model.id, model])));
  const checked = new Map(models.map(model => [model.id, model]));
  const catalog = new Map(draft.directory?.map(item => [item.id, item]));
  const rows = picking ? catalog : new Map<string, DiscoveredModel>();
  for (const id of local.keys()) {
    if (!rows.has(id)) rows.set(id, catalog.get(id) ?? { id, protocols: [], toolOnly: false });
  }
  const counts: Record<ModelCategory, number> = { language: 0, image: 0, video: 0, audio: 0, other: 0 };
  const choices = Array.from(rows.values(), item => {
    const category = item.category ?? "other";
    counts[category]++;
    const route = checked.get(item.id) ?? local.get(item.id) ?? routeFor(item, draft);
    const unavailable = item.toolOnly ? "非对话" : !acceptsModel(route.protocol, item.id) ? "ID 不兼容"
      : route.source === "directory" && !protocolOptions(route, draft).length ? "接口不兼容" : "";
    return { ...item, category, route, unavailable };
  });
  // 公开目录可能修正用途，当前分类消失后回到全部。
  const view = requestedView === "all" || requestedView === "selected" || counts[requestedView] ? requestedView : "all";
  const onlySelected = view === "selected";
  const { query, search, visible, matches, totalMatches, reset, more, onScroll } = useModelSearch(
    choices, item => directory && item.owner ? item.id + " " + item.owner : item.id,
    item => view === "all" || (onlySelected ? checked.has(item.id) : item.category === view),
  );
  const needle = query.trim();
  const hasExactId = rows.has(needle);
  let exact = hasExactId ? matches.find(item => item.id === needle) : undefined;
  if (!hasExactId && !catalog.has(needle) && matches.length === 1 && matches[0].id.toLowerCase() === needle.toLowerCase()) {
    exact = matches[0];
  }
  const elsewhere = needle && totalMatches > 0 && (!matches.length || (hasExactId && !exact));
  const manual = needle && !onlySelected && !elsewhere && !exact;
  const known = manual && !picking ? catalog.get(needle) : undefined;
  const canSelect = picking && !onlySelected ? matches.filter(item => !item.unavailable && !checked.has(item.id)) : [];
  const canClear = picking && matches.some(item => checked.has(item.id));
  const atLimit = models.length >= 1000;

  function switchView(next: View) {
    setView(next);
    reset();
  }

  function update(next: Map<string, ModelRoute>) {
    const models = Array.from(next.values());
    const nextDefault = next.has(modelId) ? modelId : models.find(item => !catalog.get(item.id)?.toolOnly)?.id ?? models[0]?.id ?? "";
    onChange({ ...draft, models, modelId: nextDefault });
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
    setView("all");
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
    <div className="gateway-toolbar">
      <div className="gateway-search">
        <Search aria-hidden="true" />
        <input type="search" autoFocus={picking} maxLength={256} value={query} onChange={event => search(event.target.value)}
          aria-label="搜索或添加模型" placeholder={picking ? "搜索模型或厂商" : "搜索已选模型，或输入完整 ID 添加"} onKeyDown={event => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "ArrowDown") {
              event.preventDefault();
              event.currentTarget.closest(".gateway-directory")?.querySelector<HTMLElement>(".gateway-list :is(input,button):enabled")?.focus();
            }
            if (event.key === "Enter") {
              event.preventDefault();
              if (exact) toggle(exact);
              else if (elsewhere) switchView("all");
              else if (!matches.length && manual) addManual();
            }
          }} />
      </div>
      {picking && <div className="gateway-batch">
        {!onlySelected && <button type="button" className="secondary-button" disabled={!canSelect.length || atLimit} onClick={() => selectMatches(true)}>
          <ListChecks aria-hidden="true" />{needle ? "全选匹配" : "全选"}
        </button>}
        <button type="button" className="secondary-button" disabled={!canClear} onClick={() => selectMatches(false)}>
          <ListX aria-hidden="true" />{needle ? "取消匹配" : view === "all" || onlySelected ? "清空选择" : "取消本类"}
        </button>
      </div>}
    </div>
    {picking && <div className="gateway-views" role="group" aria-label="显示范围">
      <button type="button" aria-pressed={view === "all"} onClick={() => switchView("all")}>全部 <span>{rows.size}</span></button>
      {categories.map(([key, label]) => counts[key] > 0 && <button type="button" key={key}
        aria-pressed={view === key} onClick={() => switchView(key)}>{label} <span>{counts[key]}</span></button>)}
      <button type="button" aria-pressed={onlySelected} onClick={() => switchView("selected")}>已选 <span>{models.length}</span></button>
    </div>}
    <div className="gateway-list" key={view + ":" + query} onScroll={onScroll}>
      {elsewhere && <button type="button" className="gateway-manual" onClick={() => switchView("all")}>
        <Search aria-hidden="true" />查看全部匹配 <span>{totalMatches}</span>
      </button>}
      {!matches.length && !manual && !elsewhere && <span className="gateway-note">{onlySelected && !models.length ? "暂无已选模型"
        : rows.size ? "没有匹配的模型" : "获取模型后勾选，或输入完整模型 ID"}</span>}
      {visible.map(item => {
        const { id, owner, route, unavailable } = item;
        const selected = checked.has(id);
        const isDefault = id === modelId;
        const showProtocol = selected && !item.toolOnly && (onlySelected || !directory);
        const options = showProtocol ? protocolOptions(route, draft) : [];
        const withdrawn = showProtocol && !options.includes(route.protocol);
        const canChange = options.length > 1 || (options.length === 1 && withdrawn);
        return <div key={id} className="gateway-row" data-unavailable={!!unavailable}>
          <label>
            <input type="checkbox" aria-label={id} checked={selected} disabled={!selected && (!!unavailable || atLimit)}
              onChange={() => toggle(item)} />
            <Check aria-hidden="true" />
            <span title={id}>{id}</span>
            {unavailable && <small>{unavailable}</small>}
            {owner && directory && !onlySelected && <small title={owner}>{owner}</small>}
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
          {selected && !item.toolOnly && <CompactIconButton className="gateway-default"
            label={id + (isDefault ? " 默认模型" : " 设为默认")} title="" aria-disabled={isDefault}
            onClick={isDefault ? undefined : () => onChange({ ...draft, modelId: id })}
            icon={<>
              <Star aria-hidden="true" />
              <span role="tooltip">{isDefault ? "已是该渠道的默认模型" : "设为渠道默认模型"}</span>
            </>} />}
        </div>;
      })}
      {manual && <button type="button" className="gateway-manual" onClick={addManual} disabled={atLimit || known?.toolOnly}>
        <Plus aria-hidden="true" /><span>{known?.toolOnly ? "非对话模型" : atLimit ? "已达到 1000 个模型上限" : `手动添加 ${needle}`}</span>
      </button>}
      {more && <button type="button" className="secondary-button" onClick={more}>显示更多模型</button>}
    </div>
  </section>;
}
