import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { runInTerminal, terminalUrl, TerminalError, type TerminalTarget } from "@/api/terminal";
import { fetchHttpSource, HttpSourceError } from "@/api/http-source";
import { isComplete } from "@/lib/view-sources";
import p47 from "./fixtures/terminal-p47.json";

const target: TerminalTarget = {
  appName: "p47-blueapi",
  appNamespace: "p47-beamline",
  projectName: "p47-beamline",
  namespace: "p47-beamline",
  pod: "p47-blueapi-0",
  container: "blueapi",
};

class FakeSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static last: FakeSocket;
  readyState = FakeSocket.CONNECTING;
  sent: string[] = [];
  url: string;
  onopen?: () => void;
  onmessage?: (ev: { data: string }) => void;
  onclose?: () => void;
  constructor(url: string) {
    this.url = url;
    FakeSocket.last = this;
  }
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.readyState = 3;
  }
  open() {
    this.readyState = FakeSocket.OPEN;
    this.onopen?.();
  }
  stdout(data: string) {
    this.onmessage?.({ data: JSON.stringify({ operation: "stdout", data }) });
  }
  closed() {
    this.readyState = 3;
    this.onclose?.();
  }
}

describe("terminal client", () => {
  beforeEach(() => vi.stubGlobal("WebSocket", FakeSocket));
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("builds the /terminal URL with appNamespace and project", () => {
    const url = new URL(terminalUrl(target, "https://monitor.example.com"));
    expect(url.protocol).toBe("wss:");
    expect(url.pathname).toBe("/terminal");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      pod: "p47-blueapi-0",
      container: "blueapi",
      appName: "p47-blueapi",
      appNamespace: "p47-beamline",
      projectName: "p47-beamline",
      namespace: "p47-beamline",
    });
  });

  it("sends resize then the command, and resolves at the DONE marker", async () => {
    const done = runInTerminal(target, "the command\n", isComplete);
    const ws = FakeSocket.last;
    ws.open();
    expect(ws.sent.map((s) => JSON.parse(s) as unknown)).toEqual([
      { operation: "resize", cols: 500, rows: 50 },
      { operation: "stdin", data: "the command\n" },
    ]);
    for (const chunk of p47.chunks) ws.stdout(chunk);
    await expect(done).resolves.toBe(p47.chunks.join(""));
    expect(ws.readyState).toBe(3);
  });

  it("is refused when the socket closes before opening", async () => {
    const done = runInTerminal(target, "x\n", isComplete);
    FakeSocket.last.closed();
    await expect(done).rejects.toMatchObject({ name: "TerminalError", refused: true });
  });

  it("reports ArgoCD's last line when the session ends early", async () => {
    const done = runInTerminal(target, "x\n", isComplete);
    const ws = FakeSocket.last;
    ws.open();
    ws.stdout("\x1b[31mcontainer not found (\"blueapi\")\x1b[0m\r\n");
    ws.closed();
    const err = (await done.catch((e: unknown) => e)) as TerminalError;
    expect(err.refused).toBe(false);
    expect(err.message).toBe('the terminal closed before the command finished: container not found ("blueapi")');
  });

  it("times out", async () => {
    vi.useFakeTimers();
    const done = runInTerminal(target, "x\n", isComplete, { timeoutMs: 5000 });
    FakeSocket.last.open();
    vi.advanceTimersByTime(5000);
    await expect(done).rejects.toThrow("no answer from the pod within 5 s");
    expect(FakeSocket.last.readyState).toBe(3);
  });

  it("closes the socket when aborted", async () => {
    const ctrl = new AbortController();
    const done = runInTerminal(target, "x\n", isComplete, { signal: ctrl.signal });
    FakeSocket.last.open();
    ctrl.abort();
    await expect(done).rejects.toMatchObject({ name: "AbortError" });
    expect(FakeSocket.last.readyState).toBe(3);
  });
});

describe("http source", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("fetches without credentials and returns the body", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('[{"name":"dodal"}]'));
    vi.stubGlobal("fetch", fetchMock);
    await expect(fetchHttpSource("https://i22-blueapi.example.com/x")).resolves.toBe('[{"name":"dodal"}]');
    expect(fetchMock).toHaveBeenCalledWith(
      "https://i22-blueapi.example.com/x",
      expect.objectContaining({ credentials: "omit" }),
    );
  });

  it("reports a non-200 status", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("nope", { status: 503 })));
    await expect(fetchHttpSource("https://x/y")).rejects.toThrow("HTTP 503 from https://x/y");
  });

  it("reports CORS or network failures", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    const err = await fetchHttpSource("https://x/y").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HttpSourceError);
    expect((err as Error).message).toBe("blocked by CORS or unreachable: https://x/y");
  });

  it("times out", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) => {
            init.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
          }),
      ),
    );
    const done = fetchHttpSource("https://x/y", { timeoutMs: 2000 });
    vi.advanceTimersByTime(2000);
    await expect(done).rejects.toThrow("no answer from https://x/y within 2 s");
  });
});
