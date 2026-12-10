import { useCallback, useEffect, useRef, useState } from "react";
import { pollTarget, type PollResult } from "@/api/view-poll";
import type { ViewConfig } from "@/api/views-config";
import { PollScheduler } from "@/lib/poll-scheduler";
import type { ViewTarget } from "@/lib/view-targets";

/**
 * Poll a view's rows under the PollScheduler's limits. Every table row of a
 * pod (its sub-rows too) takes `rowRef(key)`, and the pod counts as on screen
 * while any of them is; the tab's visibility pauses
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
  const onScreen = useRef(new Set<Element>());

  /** Tell the scheduler whether any element of `key` is on screen. */
  const report = useCallback((key: string) => {
    let visible = false;
    for (const [el, k] of elements.current) if (k === key && onScreen.current.has(el)) visible = true;
    schedulerRef.current?.setVisible(key, visible);
  }, []);

  useEffect(() => {
    const abort = new AbortController();
    const screen = onScreen.current;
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
        const keys = new Set<string>();
        for (const e of entries) {
          if (e.isIntersecting) onScreen.current.add(e.target);
          else onScreen.current.delete(e.target);
          const key = elements.current.get(e.target);
          if (key) keys.add(key);
        }
        keys.forEach(report);
      });
      for (const el of elements.current.keys()) observer.observe(el);
    } else {
      // No IntersectionObserver (old browsers, tests): every row counts as visible.
      for (const [el, key] of elements.current) {
        onScreen.current.add(el);
        scheduler.setVisible(key, true);
      }
    }
    observerRef.current = observer;

    return () => {
      abort.abort();
      scheduler.dispose();
      observer?.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      screen.clear();
      schedulerRef.current = null;
      observerRef.current = null;
      setRunning(new Set());
    };
  }, [view, report]);

  // Stable ref callbacks, one per pod key, shared by all of the pod's rows.
  // Each returns a cleanup (React 19), so one callback can track many rows.
  const refs = useRef(new Map<string, (el: Element | null) => (() => void) | undefined>());
  const rowRef = useCallback(
    (key: string) => {
      let cb = refs.current.get(key);
      if (!cb) {
        cb = (el: Element | null) => {
          if (!el) return undefined;
          elements.current.set(el, key);
          if (observerRef.current) observerRef.current.observe(el);
          else if (typeof IntersectionObserver === "undefined") onScreen.current.add(el);
          report(key);
          return () => {
            elements.current.delete(el);
            onScreen.current.delete(el);
            observerRef.current?.unobserve(el);
            report(key);
          };
        };
        refs.current.set(key, cb);
      }
      return cb;
    },
    [report],
  );

  /** Manual refresh; false when refused (within 30 s of the last poll). */
  const refresh = useCallback((key: string) => schedulerRef.current?.refresh(key) ?? false, []);
  const refreshWait = useCallback((key: string) => schedulerRef.current?.refreshWait(key) ?? 0, []);

  return { results, running, rowRef, refresh, refreshWait };
}
