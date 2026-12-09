import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { MAX_CONCURRENT, PollScheduler, type Lane, type PollFn } from "@/lib/poll-scheduler";

const MIN = 60_000;

/** A poll that takes one lane slot and holds it until `finish(key)`. */
function harness(intervalMs = 5 * MIN, lane: Lane = "exec") {
  const started: string[] = [];
  const holding = new Map<string, () => void>();
  let active = 0;
  let peak = 0;
  const poll: PollFn = async (key, acquire) => {
    started.push(key);
    const release = await acquire(lane);
    active++;
    peak = Math.max(peak, active);
    await new Promise<void>((resolve) => holding.set(key, resolve));
    active--;
    release();
  };
  const s = new PollScheduler({ intervalMs, poll });
  const finish = async (key: string) => {
    await vi.advanceTimersByTimeAsync(0); // let the poll reach its hold
    holding.get(key)?.();
    holding.delete(key);
    await vi.advanceTimersByTimeAsync(0);
  };
  const finishAll = async () => {
    await vi.advanceTimersByTimeAsync(0);
    while (holding.size) for (const k of [...holding.keys()]) await finish(k);
  };
  return { s, started, finish, finishAll, active: () => active, peak: () => peak, holding };
}

describe("PollScheduler", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("polls a row as soon as it is visible, then every interval", async () => {
    const h = harness(5 * MIN);
    h.s.setVisible("a", true);
    expect(h.started).toEqual(["a"]);
    await h.finish("a");
    await vi.advanceTimersByTimeAsync(5 * MIN - 1);
    expect(h.started).toEqual(["a"]);
    await vi.advanceTimersByTimeAsync(1);
    expect(h.started).toEqual(["a", "a"]);
  });

  it("never polls faster than the 2 minute floor", async () => {
    const h = harness(10_000);
    expect(h.s.interval).toBe(2 * MIN);
    h.s.setVisible("a", true);
    await h.finish("a");
    await vi.advanceTimersByTimeAsync(2 * MIN - 1);
    expect(h.started).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(h.started).toHaveLength(2);
  });

  it("does not poll rows that are off screen", async () => {
    const h = harness();
    h.s.setVisible("a", true);
    h.s.setVisible("b", true);
    h.s.setVisible("b", false);
    await h.finishAll();
    h.s.setVisible("a", false);
    await vi.advanceTimersByTimeAsync(60 * MIN);
    expect(h.started).toEqual(["a", "b"]);
    // Scrolled back after its interval: polled at once.
    h.s.setVisible("a", true);
    expect(h.started).toEqual(["a", "b", "a"]);
  });

  it("pauses while the tab is hidden and catches up when shown", async () => {
    const h = harness();
    h.s.setPaused(true);
    h.s.setVisible("a", true);
    await vi.advanceTimersByTimeAsync(60 * MIN);
    expect(h.started).toEqual([]);
    h.s.setPaused(false);
    expect(h.started).toEqual(["a"]);
    await h.finish("a");
    h.s.setPaused(true);
    await vi.advanceTimersByTimeAsync(60 * MIN);
    expect(h.started).toEqual(["a"]);
  });

  it("does not start queued sessions while the tab is hidden", async () => {
    const h = harness();
    for (let i = 0; i < 6; i++) h.s.setVisible(`k${i}`, true);
    await vi.advanceTimersByTimeAsync(0);
    expect(h.active()).toBe(4);
    h.s.setPaused(true);
    await h.finish("k0");
    expect(h.active()).toBe(3);
    h.s.setPaused(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(h.active()).toBe(4);
  });

  it.each(["exec", "http"] as const)("runs at most the %s limit of sessions at once", async (lane) => {
    const h = harness(5 * MIN, lane);
    for (let i = 0; i < 20; i++) h.s.setVisible(`k${i}`, true);
    await vi.advanceTimersByTimeAsync(0);
    expect(h.active()).toBe(MAX_CONCURRENT[lane]);
    await h.finishAll();
    expect(h.peak()).toBe(MAX_CONCURRENT[lane]);
    expect(new Set(h.started).size).toBe(20);
  });

  it("limits exec and http separately", async () => {
    const holds: (() => void)[] = [];
    const counts = { exec: 0, http: 0 };
    const s = new PollScheduler({
      intervalMs: 5 * MIN,
      poll: async (_key, acquire) => {
        await Promise.all(
          (["exec", "http"] as const).map(async (lane) => {
            const release = await acquire(lane);
            counts[lane]++;
            await new Promise<void>((r) => holds.push(r));
            release();
          }),
        );
      },
    });
    for (let i = 0; i < 20; i++) s.setVisible(`k${i}`, true);
    await vi.advanceTimersByTimeAsync(0);
    expect(counts).toEqual({ exec: 4, http: 8 });
  });

  it("allows a manual refresh once per 30 seconds per row", async () => {
    const h = harness();
    h.s.setVisible("a", true);
    await h.finish("a");
    expect(h.s.refresh("a")).toBe(false);
    expect(h.s.refreshWait("a")).toBe(30_000);
    await vi.advanceTimersByTimeAsync(29_999);
    expect(h.s.refresh("a")).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(h.s.refresh("a")).toBe(true);
    expect(h.started).toEqual(["a", "a"]);
    // Refused while that poll is still running, and again for 30 s after it started.
    expect(h.s.refresh("a")).toBe(false);
    await h.finish("a");
    expect(h.s.refresh("a")).toBe(false);
    // Another row has its own cooldown.
    expect(h.s.refresh("b")).toBe(true);
  });

  it("a manual refresh restarts the row's interval", async () => {
    const h = harness();
    h.s.setVisible("a", true);
    await h.finish("a");
    await vi.advanceTimersByTimeAsync(4 * MIN);
    h.s.refresh("a");
    await h.finish("a");
    await vi.advanceTimersByTimeAsync(4 * MIN);
    expect(h.started).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(MIN);
    expect(h.started).toHaveLength(3);
  });

  it("keeps polling after a failed poll", async () => {
    let calls = 0;
    const s = new PollScheduler({
      intervalMs: 2 * MIN,
      poll: () => {
        calls++;
        return Promise.reject(new Error("boom"));
      },
    });
    s.setVisible("a", true);
    await vi.advanceTimersByTimeAsync(2 * MIN);
    expect(calls).toBe(2);
  });

  it("stops after dispose", async () => {
    const h = harness();
    h.s.setVisible("a", true);
    await h.finish("a");
    h.s.dispose();
    await vi.advanceTimersByTimeAsync(60 * MIN);
    expect(h.started).toEqual(["a"]);
    expect(h.s.refresh("b")).toBe(false);
  });
});
