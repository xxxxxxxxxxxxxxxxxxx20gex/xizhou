import { useMemo } from "react";
import type { HistoryWindow } from "../runtime/useHistoryWindow";

// React detaches this ref when a summary becomes a full turn. Remaining
// summaries stay observed instead of reporting visibility again.
export function useSummaryFrame(report?: HistoryWindow["reveal"]) {
  return useMemo(() => {
    if (!report) return;
    let observer: IntersectionObserver | undefined;
    const frames = new Set<Element>();
    return (frame: HTMLDivElement | null) => {
      if (!frame) return;
      const id = frame.dataset.turnId!;
      frames.add(frame);
      if (typeof IntersectionObserver === "undefined") report(id, true);
      else {
        observer ??= new IntersectionObserver(events => {
          for (const entry of events) {
            if (frames.has(entry.target)) report((entry.target as HTMLElement).dataset.turnId!, entry.isIntersecting);
          }
        }, { root: frame.parentElement, rootMargin: "180px" });
        observer.observe(frame);
      }
      return () => {
        frames.delete(frame);
        observer?.unobserve(frame);
        if (!frames.size) observer?.disconnect();
        report(id, false);
      };
    };
  }, [report]);
}
