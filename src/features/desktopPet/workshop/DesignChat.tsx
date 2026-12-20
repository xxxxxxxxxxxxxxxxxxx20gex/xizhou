import { useLayoutEffect, useRef, useState } from "react";
import { ArrowUp, Sparkles, Square, X } from "lucide-react";
import type { PluginAgent, PluginPageProps } from "@xizhou/plugin-api";
import { CompactIconButton } from "../../../shared/CompactIconButton";
import { errorMessage } from "../../../shared/errors";
import { designTools } from "./designTools";
import type { Motion } from "./library";
import type { Flow, Plan } from "./graph";

type Props = {
  renderModelPicker?: PluginPageProps["renderModelPicker"];
  ask: PluginAgent; plan: Plan; index: number; items: Map<string, Motion>; selected?: string;
  blocked: boolean; close: () => void; apply: (next: Flow, preview: boolean) => void;
};

export function DesignChat({ ask, renderModelPicker, plan, index, items, selected, blocked, close, apply }: Props) {
  const [text, setText] = useState("");
  const [reply, setReply] = useState<{ flow: Flow; message: string }>();
  const [error, fail] = useState("");
  const [proposal, setProposal] = useState<"running" | { flow: Flow; preview: boolean }>();
  const pending = !!proposal;
  const input = useRef<HTMLTextAreaElement>(null);
  const active = useRef<AbortController | null>(null);
  const flow = plan.flows[index];
  function finish() {
    active.current = null;
    setProposal(undefined);
    if (input.current?.form?.matches(":focus-within")) input.current.focus();
  }
  function cancel() {
    active.current?.abort();
    finish();
  }
  useLayoutEffect(() => {
    if (active.current) {
      finish();
      fail("画布已更改，已停止本次编排。可重新发送。");
    }
    return () => active.current?.abort();
  }, [plan, index, items]);

  // A confirmation or save owns its original snapshot until the editor unlocks.
  useLayoutEffect(() => {
    if (blocked || !proposal || proposal === "running" || !active.current) return;
    finish();
    apply(proposal.flow, proposal.preview);
    setReply({ flow: proposal.flow, message: proposal.flow === flow ? "已开始试播" : "已更新 · 可撤销" });
    setText("");
  }, [blocked, proposal, flow, apply]);

  async function send() {
    if (!text.trim() || active.current || blocked) return;
    const request = new AbortController();
    active.current = request;
    setProposal("running"); setReply(undefined); fail("");
    try {
      const { tools, instructions, result } = designTools(flow, items, selected);
      const answer = await ask({ tools, instructions, prompt: text.trim(), signal: request.signal });
      if (request.signal.aborted) return;
      const next = result();
      if (next.flow === flow && !next.preview) {
        finish();
        fail(`画布未修改。${answer.slice(0, 240) || "请提供具体的动作和触发方式。"}`);
        return;
      }
      setProposal(next);
    } catch (e) {
      if (request.signal.aborted) return;
      finish();
      fail(errorMessage(e).slice(0, 240));
    }
  }
  return <form className="pw-design" onSubmit={e => { e.preventDefault(); void send(); }} onKeyDown={e => {
    if (e.defaultPrevented || e.nativeEvent.isComposing) return;
    if (e.key === "Escape") { e.preventDefault(); if (pending) cancel(); else close(); }
  }}>
    {error && <p role="alert">{error}</p>}
    <Sparkles aria-hidden="true" />
    <textarea ref={input} rows={1} autoFocus aria-label="AI 编排要求"
      maxLength={2000} value={text} readOnly={pending} aria-keyshortcuts="Enter"
      placeholder={selected ? "想怎么改这个节点？" : "描述动作链…"}
      onKeyDown={e => {
        if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
        e.preventDefault();
        if (!e.repeat) e.currentTarget.form?.requestSubmit();
      }}
      onChange={e => { setText(e.target.value); fail(""); setReply(undefined); }} />
    <div className="pw-design-options">
      <span role="status">{pending ? "编排中…" : reply?.flow === flow && reply.message}</span>
      {renderModelPicker?.({ scope: "编排", disabled: pending || blocked })}
    </div>
    {pending ? <CompactIconButton key="stop" className="pw-stop" label="停止编排" icon={<Square />} onClick={e => { e.preventDefault(); cancel(); }} /> :
      <CompactIconButton label="发送编排要求" title="发送编排要求 (Enter) · 换行 (Shift+Enter)" type="submit" icon={<ArrowUp />} disabled={!text.trim()} className="pw-send" />}
    <CompactIconButton label="关闭 AI 编排" icon={<X />} onClick={close} />
  </form>;
}
