import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { ArrowUp, Sparkles, Square, X } from "lucide-react";
import type { PluginAgent, PluginPageProps } from "@xizhou/plugin-api";
import { CompactIconButton } from "../../../shared/CompactIconButton";
import { errorMessage } from "../../../shared/errors";
import { applyDesign, designChanged, designTools } from "./designTools";
import type { Motion } from "./library";
import type { Flow, Plan } from "./graph";

type Props = {
  renderModelPicker?: PluginPageProps["renderModelPicker"];
  ask: PluginAgent; plan: Plan; index: number; items: Map<string, Motion>; selected?: string;
  origin: (flow: Flow) => Flow; switchFlow: (index: number) => void;
  blocked: boolean; close: () => void; apply: (next: Flow, preview: boolean) => void;
};

type Job = { base: Flow; result?: { flow: Flow; preview: boolean }; review?: boolean };

export function DesignChat({ ask, renderModelPicker, plan, index, items, selected, blocked, close, apply, origin, switchFlow }: Props) {
  const [text, setText] = useState("");
  const [reply, setReply] = useState<{ flow: Flow; message: string }>();
  const [error, fail] = useState("");
  const [job, setJob] = useState<Job>();
  const pending = !!job;
  const target = job ? plan.flows.findIndex(f => origin(f) === origin(job.base)) : -1;
  const input = useRef<HTMLTextAreaElement>(null);
  const active = useRef<AbortController | null>(null);
  const flow = plan.flows[index];
  function finish() {
    active.current = null;
    setJob(undefined);
    if (input.current?.form?.matches(":focus-within")) input.current.focus();
  }
  function cancel() {
    active.current?.abort();
    finish();
  }
  useLayoutEffect(() => () => active.current?.abort(), []);

  const accept = useCallback(() => {
    if (!job?.result || !active.current || target !== index || blocked) return;
    const next = applyDesign(job.base, flow, job.result.flow);
    finish();
    if (next.steps.some(s => s.kind === "play" && !items.has(s.action))) {
      fail("方案引用的动作已移除，请重新编排。");
      return;
    }
    apply(next, job.result.preview);
    setReply({ flow: next, message: next === flow ? "已开始试播" : "已更新 · 可撤销" });
    setText("");
  }, [job, target, index, blocked, flow, items, apply]);

  useLayoutEffect(() => {
    if (!job || !active.current) return;
    if (target < 0) {
      active.current.abort();
      finish();
      fail("原工作流已移除，编排已结束。");
      return;
    }
    if (blocked || !job.result || target !== index || job.review) return;
    if (!designChanged(job.base, flow)) accept();
    else if (job.result.flow === job.base) {
      finish();
      fail("工作流已修改，请手动试播。");
    } else setJob({ ...job, review: true });
  }, [job, target, index, blocked, flow, accept]);

  async function send() {
    if (!text.trim() || active.current || blocked) return;
    const request = new AbortController();
    active.current = request;
    setJob({ base: flow }); setReply(undefined); fail("");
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
      setJob({ base: flow, result: next });
    } catch (e) {
      if (request.signal.aborted) return;
      finish();
      fail(errorMessage(e).slice(0, 240));
    }
  }
  const away = job && target >= 0 && target !== index;
  const review = !away && job?.review && job.result;
  return <form className="pw-design" onSubmit={e => { e.preventDefault(); void send(); }} onKeyDown={e => {
    if (e.defaultPrevented || e.nativeEvent.isComposing) return;
    if (e.key === "Escape") { e.preventDefault(); if (pending) cancel(); else close(); }
  }}>
    {error && <p role="alert">{error}</p>}
    {review && <div className="pw-decision">
      <span role="status">应用将替换手动编辑，可撤销</span>
      <button type="button" onClick={finish}>保留当前画布</button>
      <button type="button" className="pet-apply" onClick={accept}>应用 AI 方案</button>
    </div>}
    {away && <div className="pw-decision">
      <span role="status">{job.result ? "编排完成" : "正在编排"} · {plan.flows[target].name}</span>
      <button type="button" className="pet-apply" onClick={() => switchFlow(target)}>返回原工作流</button>
    </div>}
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
      <span role="status">{pending ? !away && !review && "编排中…" : reply?.flow === flow && reply.message}</span>
      {renderModelPicker?.({ scope: "编排", disabled: pending || blocked })}
    </div>
    {pending && !job.result && <CompactIconButton className="pw-stop" label="停止编排" icon={<Square />} onClick={cancel} />}
    {!pending && <CompactIconButton label="发送编排要求" title="发送编排要求 (Enter) · 换行 (Shift+Enter)" type="submit" icon={<ArrowUp />} disabled={!text.trim()} className="pw-send" />}
    <CompactIconButton label="关闭 AI 编排" icon={<X />} onClick={close} />
  </form>;
}
