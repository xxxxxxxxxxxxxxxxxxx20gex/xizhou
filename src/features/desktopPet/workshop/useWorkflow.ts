import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { dozeDelay, phases, type Clip } from "../petRules";
import type { Sprite } from "../sprite";
import type { Gesture } from "../usePetGestures";
import type { Mood } from "../usePetReaction";
import { critical, start, type Flow, type Plan, type Trigger } from "./graph";
import { library } from "./library";
import { watchPlan } from "./plans";
import type { Run } from "./Performance";

type Live = Run & { event: Trigger };
const sustained = new Set<Trigger>([...phases, "typing", "thinking"]);
const outcomes = new Set<Trigger>(["turnCompleted", "turnInterrupted", "turnFailed"]);

function bindings(plan: Plan, clips: Clip[], sprite?: Sprite) {
  const items = library(clips, plan.media, sprite);
  const events = new Map<Trigger, Flow>();
  const clock = new Map<string, Flow>();
  for (const flow of plan.flows) {
    if (!flow.enabled || flow.steps.some(s => s.kind === "play" && !items.has(s.action))) continue;
    const { event, time } = start(flow);
    if (event === "clock") clock.set(time, flow);
    else events.set(event, flow);
  }
  return { items, events, clock };
}

function mayReplace(old: Live, flow: Flow, event: Trigger) {
  if (old.flow === flow) return false;
  if (critical(event) || outcomes.has(event)) return true;
  return !critical(old.event) && old.flow.priority <= flow.priority;
}

export function useWorkflow(clips: Clip[], enabled: boolean, { phase, reaction, typing, thinking }: Mood, sprite?: Sprite, interacting = false) {
  const [plan, setPlan] = useState<Plan>();
  const [run, show] = useState<Live>();
  const [visible, setVisible] = useState(false);
  const current = useRef<Live | undefined>(undefined);
  const handled = useRef<Mood["reaction"]>(null);
  const [consumed, consume] = useState<Mood["reaction"]>(null);
  const [resume, refresh] = useState(0);
  useEffect(() => watchPlan(setPlan), []);
  const configured = useMemo(() => plan && enabled ? bindings(plan, clips, sprite) : undefined, [plan, clips, enabled, sprite]);
  const events = configured?.events;
  const failure = reaction?.kind === "turnFailed" && reaction !== consumed;
  const stop = useCallback(() => {
    current.current = undefined;
    show(undefined);
    setVisible(false);
  }, []);
  function trigger(event: Trigger, time?: string) {
    if (!configured || document.hidden) return false;
    const flow = time ? configured.clock.get(time) : configured.events.get(event);
    if (!flow || (!critical(event) && (critical(phase) || failure))) return false;
    if (current.current && !mayReplace(current.current, flow, event)) return true;
    current.current = { flow, library: configured.items, event, base: sprite?.pack ? sprite : undefined };
    show(current.current);
    return true;
  }
  function gesture(kind: Gesture, fromMenu = false) {
    if (!fromMenu && trigger(kind)) return true;
    const old = current.current;
    if (!old) return false;
    const canYield = !critical(old.event) && (sustained.has(old.event) || old.event === "doze");
    if (!fromMenu && (kind !== "click" || !canYield)) return true;
    stop();
    refresh(n => n + 1);
    return false;
  }
  const dispatch = useEffectEvent(trigger);
  const state = phase === "working" && thinking ? "thinking" : phase === "idle" && typing ? "typing" : phase;
  // A library refresh may change the next lookup without invalidating a live snapshot.
  useLayoutEffect(stop, [plan, sprite, stop]);
  useLayoutEffect(() => {
    const old = current.current;
    if (!old) return;
    const binding = old.event === "clock" ? configured?.clock.get(start(old.flow).time) : events?.get(old.event);
    if (binding !== old.flow) { stop(); refresh(n => n + 1); }
  }, [configured, events, stop]);
  useLayoutEffect(() => {
    const old = current.current;
    if (!old || (outcomes.has(old.event) && phase === "idle")) return;
    if (old.event === "messageAccepted" && phase === "working") return;
    stop();
  }, [phase, stop]);
  const active = !!configured;
  useEffect(() => {
    if (!active || !reaction || handled.current === reaction) return;
    handled.current = reaction;
    if (dispatch(reaction.kind)) consume(reaction);
    else if (critical(reaction.kind) || outcomes.has(reaction.kind)) stop();
  }, [reaction, stop, active]);

  const binding = events?.get(state) ?? events?.get(phase);
  useEffect(() => {
    const old = current.current;
    if (old && ((old.event === "doze" && state !== "idle") ||
      ((old.event === "thinking" || old.event === "typing") && old.event !== state))) stop();
    if (!binding || failure || (interacting && !critical(state))) return;
    const respond = () => {
      const playing = current.current;
      if (!playing || sustained.has(playing.event)) dispatch(start(binding).event);
    };
    if (critical(state)) { respond(); return; }
    const timer = window.setTimeout(respond, 520);
    return () => window.clearTimeout(timer);
  }, [binding, state, failure, interacting, stop, resume, sprite]);

  const doze = events?.get("doze");
  useEffect(() => {
    if (!doze || state !== "idle") return;
    const timer = window.setTimeout(() => dispatch("doze"), dozeDelay);
    return () => window.clearTimeout(timer);
  }, [doze, state]);
  const timed = !!configured?.clock.size;
  useEffect(() => {
    if (!timed) return;
    let timer: number;
    function schedule() {
      timer = window.setTimeout(() => {
        const now = new Date();
        dispatch("clock", `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`);
        schedule();
      }, 60000 - Date.now() % 60000);
    }
    schedule();
    return () => window.clearTimeout(timer);
  }, [timed]);

  function end() {
    const interrupted = current.current && !sustained.has(current.current.event);
    stop();
    if (interrupted) refresh(n => n + 1);
  }
  return { run, gesture, events, end, consumed, visible, ready: () => setVisible(true) };
}
