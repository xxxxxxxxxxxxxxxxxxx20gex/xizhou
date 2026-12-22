import { useState } from "react";
import { Check, Plus, Search } from "lucide-react";
import { supportsGeminiId, type DirectoryRow } from "./channelDraft";
import type { ModelProtocol } from "./types";
import { useModelSearch } from "./useModelSearch";
import "./GatewayDirectory.css";

const protocols: Record<ModelProtocol, string> = {
  responses: "Responses", chat: "Chat Completions", claude: "Claude Messages", gemini: "Gemini",
};

function needsProtocol(row: DirectoryRow) {
  return row.protocol === "gemini" && !supportsGeminiId(row.id);
}

function protocolOptions(gemini: boolean) {
  return Object.entries(protocols).map(([key, label]) =>
    <option key={key} value={key} disabled={key === "gemini" && !gemini}>{label}</option>);
}

interface Props {
  rows: DirectoryRow[];
  modelId: string;
  tools?: string[];
  onChange: (rows: DirectoryRow[], modelId: string) => void;
  onUseNative?: () => void;
}

export function GatewayDirectory({ rows, modelId, tools = [], onChange, onUseNative }: Props) {
  const [manage, setManage] = useState(false);
  const { query, search, visible, matches, more, onScroll } = useModelSearch(rows, row => row.id);
  const needle = query.trim();
  const selected = rows.filter(row => row.enabled);
  const canAdd = !!needle && rows.length < 1000 && !tools.includes(needle) && !matches.some(row => row.id === needle);
  const otherTools = needle ? tools.filter(id => id.toLowerCase().includes(needle.toLowerCase())) : tools;

  function choose(row: DirectoryRow) {
    onChange(row.enabled ? rows : rows.map(item => item === row ? { ...item, enabled: true } : item), row.id);
  }

  function add() {
    onChange([{ id: needle, protocol: "responses", manual: true, enabled: true }, ...rows], needle);
    search("");
  }

  function changeMatching(protocol?: ModelProtocol) {
    const matched = new Set(matches);
    const next = rows.map(row => {
      if (!matched.has(row)) return row;
      if (!protocol) return needsProtocol(row) ? row : { ...row, enabled: true };
      return { ...row, protocol, inferred: false, enabled: row.enabled || needsProtocol(row) };
    });
    onChange(next, modelId || next.find(row => row.enabled)?.id || "");
  }

  return <section className="gateway-directory" aria-label="渠道模型">
    <header>
      <strong>对话模型 <span>{selected.length}</span></strong>
      {rows.length > 6 && selected.some(row => row.id === modelId) &&
        <span className="gateway-selected" title={modelId}>默认 · {modelId}</span>}
      {matches.some(row => !row.enabled && !needsProtocol(row)) && <button type="button" className="secondary-button"
        onClick={() => changeMatching()}>{needle ? "加入匹配项" : "全部加入"}</button>}
      <button type="button" className="secondary-button" aria-pressed={manage} onClick={() => setManage(!manage)}>
        {manage ? "完成管理" : "管理模型"}
      </button>
    </header>
    <div className="gateway-controls">
      <div className="gateway-search">
        <Search aria-hidden="true" />
        <input type="search" maxLength={256} value={query} onChange={e => search(e.target.value)}
          aria-label="搜索或添加模型" placeholder="搜索或添加模型 ID" onKeyDown={event => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Enter" && matches.length === 1 && !needsProtocol(matches[0])) choose(matches[0]);
            if (event.key === "ArrowDown") {
              event.preventDefault();
              event.currentTarget.closest(".gateway-directory")?.querySelector<HTMLButtonElement>(".gateway-default:enabled")?.focus();
            }
          }} />
      </div>
      {manage && <>
        <select aria-label="批量设置协议" value="" disabled={!matches.length} onChange={e => changeMatching(e.target.value as ModelProtocol)}>
          <option value="" disabled>{needle ? "修改匹配项协议" : "修改全部协议"}</option>
          {protocolOptions(matches.every(row => supportsGeminiId(row.id)))}
        </select>
        {onUseNative && <button type="button" className="secondary-button" onClick={onUseNative}>使用内置目录</button>}
      </>}
    </div>
    <div className="gateway-list" key={query} onScroll={onScroll}>
      {!matches.length && !canAdd && otherTools.length === 0 && <span className="gateway-tool">没有匹配的模型</span>}
      {visible.map(row => {
        const incompatible = needsProtocol(row);
        const isDefault = row.enabled && row.id === modelId;
        return <div key={row.id} className="gateway-row" data-default={isDefault}>
          {manage && <input type="checkbox" checked={row.enabled} disabled={isDefault || incompatible} aria-label={row.id + " 加入列表"}
            title={isDefault ? "选择其他默认模型后可移除" : undefined}
            onChange={() => onChange(rows.map(item => item === row ? { ...item, enabled: !row.enabled } : item), modelId)} />}
          <button type="button" className="gateway-default" disabled={incompatible} aria-pressed={isDefault}
            aria-label={row.id + " 设为默认"} title={row.id} onClick={() => choose(row)}>
            <Check aria-hidden="true" />
            <span>{row.id}</span>
            {incompatible ? <small>该 ID 不支持 Gemini，请改协议</small> : isDefault ? <small>默认</small> : !row.enabled && <small>未加入</small>}
            {!manage && !incompatible && <small>{row.inferred && "预估 · "}{protocols[row.protocol]}</small>}
          </button>
          {(manage || incompatible) && <select aria-label={row.id + " 协议"} value={row.protocol} onChange={e => {
            const protocol = e.target.value as ModelProtocol;
            const enable = row.enabled || incompatible;
            onChange(rows.map(item => item === row ? { ...item, protocol, enabled: enable, inferred: false } : item), modelId || row.id);
          }}>
            {protocolOptions(supportsGeminiId(row.id))}
          </select>}
        </div>;
      })}
      {more && <button type="button" className="secondary-button" onClick={more}>显示更多模型</button>}
      {!!otherTools.length && <details><summary>工具模型 · {otherTools.length}（仅查看）</summary>
        {otherTools.map(id => <div className="gateway-tool" key={id}>{id}</div>)}
      </details>}
      {canAdd && <button type="button" className="secondary-button" onClick={add}><Plus aria-hidden="true" />添加此 ID</button>}
    </div>
  </section>;
}
