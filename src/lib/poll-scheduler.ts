// Decides when each row of a view is polled. The limits are constants here,
// not config, so a config typo cannot hammer pods:
// - each key is polled at most every `intervalMs`, never faster than 2 minutes;
// - only keys whose rows are on screen are polled;
// - nothing starts while the browser tab is hidden;
// - at most 4 exec (terminal) sessions, 8 HTTP requests and 8 ArgoCD API
//   calls run at once;
// - a manual refresh of one key is allowed once per 30 seconds.

import { POLL_FLOOR_MS } from "@/api/views-config";

export const MAX_CONCURRENT = { exec: 4, http: 8, api: 8 } as const;
export const MANUAL_COOLDOWN_MS = 30_000;

export type Lane = keyof typeof MAX_CONCURRENT;
export type Acquire = (lane: Lane) => Promise<() => void>;

/** Runs one poll of `key`. It must call `acquire(lane)` before each exec
 *  session, HTTP request or ArgoCD API call, and the returned release
 *  function afterwards. */
export type PollFn = (key: string, acquire: Acquire) => Promise<void>;

/** A counting semaphore that grants nothing while paused. */
class Limiter {
  private active = 0;
  private waiting: (() => void)[] = [];
  private readonly max: number;
  private readonly isPaused: () => boolean;

  constructor(max: number, isPaused: () => boolean) {
    this.max = max;
    this.isPaused = isPaused;
  }

  get running() {
    return this.active;
  }

  acquire(): Promise<() => void> {
    return new Promise((resolve) => {
      this.waiting.push(() => {
        this.active++;
        let released = false;
        resolve(() => {
          if (released) return;
          released = true;
          this.active--;
          this.pump();
        });
      });
      this.pump();
    });
  }

  pump() {
    while (!this.isPaused() && this.active < this.max && this.waiting.length) {
      this.waiting.shift()!();
    }
  }
}

export class PollScheduler {
  private readonly poll: PollFn;
  private readonly now: () => number;
  private intervalMs: number;
  private paused = false;
  private disposed = false;
  private readonly visible = new Set<string>();
  private readonly running = new Set<string>();
  private readonly lastStart = new Map<string, number>();
  private readonly lastEnd = new Map<string, number>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  readonly limiters: Record<Lane, Limiter>;

  constructor(opts: { intervalMs: number; poll: PollFn; now?: () => number }) {
    this.poll = opts.poll;
    this.now = opts.now ?? Date.now;
    this.intervalMs = Math.max(opts.intervalMs, POLL_FLOOR_MS);
    const isPaused = () => this.paused || this.disposed;
    this.limiters = {
      exec: new Limiter(MAX_CONCURRENT.exec, isPaused),
      http: new Limiter(MAX_CONCURRENT.http, isPaused),
      api: new Limiter(MAX_CONCURRENT.api, isPaused),
    };
  }

  get interval() {
    return this.intervalMs;
  }

  isRunning(key: string) {
    return this.running.has(key);
  }

  setVisible(key: string, visible: boolean) {
    if (visible) this.visible.add(key);
    else this.visible.delete(key);
    this.check();
  }

  setPaused(paused: boolean) {
    this.paused = paused;
    if (!paused) {
      for (const l of Object.values(this.limiters)) l.pump();
    }
    this.check();
  }

  /** Milliseconds until `key` may be refreshed by hand (0 = now). */
  refreshWait(key: string): number {
    const last = this.lastStart.get(key);
    return last === undefined ? 0 : Math.max(0, last + MANUAL_COOLDOWN_MS - this.now());
  }

  /** Manual refresh. Refused (false) within the cooldown, while running,
   *  or while the tab is hidden. */
  refresh(key: string): boolean {
    if (this.disposed || this.paused || this.running.has(key) || this.refreshWait(key) > 0) {
      return false;
    }
    this.start(key);
    return true;
  }

  dispose() {
    this.disposed = true;
    clearTimeout(this.timer);
  }

  private due(key: string): number {
    const end = this.lastEnd.get(key);
    return end === undefined ? 0 : end + this.intervalMs;
  }

  private start(key: string) {
    this.running.add(key);
    this.lastStart.set(key, this.now());
    const acquire: Acquire = (lane) => this.limiters[lane].acquire();
    void this.poll(key, acquire)
      .catch(() => {})
      .finally(() => {
        this.running.delete(key);
        this.lastEnd.set(key, this.now());
        this.check();
      });
  }

  /** Start every visible key that is due, then sleep until the next is. */
  private check() {
    clearTimeout(this.timer);
    if (this.disposed || this.paused) return;
    const now = this.now();
    let next = Infinity;
    for (const key of this.visible) {
      if (this.running.has(key)) continue;
      const due = this.due(key);
      if (due <= now) this.start(key);
      else next = Math.min(next, due);
    }
    if (next < Infinity) this.timer = setTimeout(() => this.check(), next - now);
  }
}
