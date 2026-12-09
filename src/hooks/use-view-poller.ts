import { useCallback, useEffect, useRef, useState } from "react";
import { pollTarget, type PollResult } from "@/api/view-poll";
import type { ViewConfig } from "@/api/views-config";
import { PollScheduler } from "@/lib/poll-scheduler";
import type { ViewTarget } from "@/lib/view-targets";

/**
 * Poll a view's rows under the PollScheduler's limits. Rows report whether
 * they are on screen through `rowRef(key)`; the tab's visibility pauses
 * polling. Results survive re-polls, so a row keeps its last data while a
 * new poll runs.
 */
export function useViewPoller(view: ViewConfig, targets: ViewTarget[]) {
  const [results, setResults] = useState<Record<string, PollResult>>({});
  const [running, setRunning] = useState<ReadonlySet<string>>(new Set());
  const targetsRef = useRef(new Map<string, ViewTarget>());
  targetsRef.current = new Map(targets.map((t) => [t.key, t]));

  const schedulerRef = useRef<PollScheduler | null>(null);
  const observerRef = useRef<IntersectionObserver | null>(null);
  const elements = useRef(new Map<Element, string>());

  useEffect(() => {
    const abort = new AbortController();
    const mark = (key: string, on: boolean) =>
      setRunning((prev) => {
        const next = new Set(prev);
        if (on) next.add(key);
        else next.delete(key);
        return next;
      });
    const scheduler = new PollScheduler({
      intervalMs: view.pollIntervalMs,
      poll: async (key, acquire) => {
        const target = targetsRef.current.get(key);
        if (!target) return;
        mark(key, true);
        try {
          const result = await pollTarget(view, target, acquire, abort.signal);
          if (!abort.signal.aborted) setResults((prev) => ({ ...prev, [key]: result }));
        } finally {
          if (!abort.signal.aborted) mark(key, false);
        }
      },
    });
    schedulerRef.current = scheduler;

    const onVisibility = () => scheduler.setPaused(document.hidden);
    document.addEventListener("visibilitychange", onVisibility);
    onVisibility();

    let observer: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== "undefined") {
      observer = new IntersectionObserver((entries) => {
        for (const e of entries) {
          const key = elements.current.get(e.target);
          if (key) scheduler.setVisible(key, e.isIntersecting);
        }
      });
      for (const el of elements.current.keys()) observer.observe(el);
    } else {
      // No IntersectionObserver (old browsers, tests): every row counts as visible.
      for (const key of elements.current.values()) scheduler.setVisible(key, true);
    }
    observerRef.current = observer;

    return () => {
      abort.abort();
      scheduler.dispose();
      observer?.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      schedulerRef.current = null;
      observerRef.current = null;
      setRunning(new Set());
    };
  }, [view]);

  // Stable ref callbacks, one per row key.
  const refs = useRef(new Map<string, (el: Element | null) => void>());
  const rowRef = useCallback((key: string) => {
    let cb = refs.current.get(key);
    if (!cb) {
      let current: Element | null = null;
      cb = (el: Element | null) => {
        if (current) {
          elements.current.delete(current);
          observerRef.current?.unobserve(current);
          schedulerRef.current?.setVisible(key, false);
        }
        current = el;
        if (!el) return;
        elements.current.set(el, key);
        if (observerRef.current) observerRef.current.observe(el);
        else if (typeof IntersectionObserver === "undefined") schedulerRef.current?.setVisible(key, true);
      };
      refs.current.set(key, cb);
    }
    return cb;
  }, []);

  /** Manual refresh; false when refused (within 30 s of the last poll). */
  const refresh = useCallback((key: string) => schedulerRef.current?.refresh(key) ?? false, []);
  const refreshWait = useCallback((key: string) => schedulerRef.current?.refreshWait(key) ?? 0, []);

  return { results, running, rowRef, refresh, refreshWait };
}
