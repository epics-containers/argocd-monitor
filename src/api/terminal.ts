// ArgoCD's pod terminal: a WebSocket at /terminal that runs a shell in a pod
// container, as the ArgoCD UI's Terminal tab does. ArgoCD reads the user's
// token from the argocd.token cookie; nginx builds that cookie from the
// oauth2-proxy Authorization header (see docs/explanations/nginx-proxy.md).

import { stripTerminal } from "@/lib/view-sources";

export interface TerminalTarget {
  appName: string;
  appNamespace: string;
  projectName: string;
  namespace: string;
  pod: string;
  container: string;
}

export class TerminalError extends Error {
  /** True when the WebSocket never opened (refused before the shell ran). */
  readonly refused: boolean;

  constructor(message: string, refused = false) {
    super(message);
    this.name = "TerminalError";
    this.refused = refused;
  }
}

export function terminalUrl(t: TerminalTarget, base?: string): string {
  const params = new URLSearchParams({
    pod: t.pod,
    container: t.container,
    appName: t.appName,
    appNamespace: t.appNamespace,
    projectName: t.projectName,
    namespace: t.namespace,
  });
  const origin =
    base ||
    (import.meta.env.VITE_ARGOCD_BASE_URL as string | undefined) ||
    window.location.origin;
  return `${origin.replace(/^http/, "ws")}/terminal?${params}`;
}

/**
 * Open a terminal, type `command` and collect stdout until `isDone(output)`.
 * Rejects with a TerminalError on refusal, early close or timeout.
 */
export function runInTerminal(
  target: TerminalTarget,
  command: string,
  isDone: (output: string) => boolean,
  { timeoutMs = 30_000, signal }: { timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<string> {
  return new Promise((resolve, reject) => {
    let output = "";
    let opened = false;
    let settled = false;
    const ws = new WebSocket(terminalUrl(target));

    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.close();
      }
      if (err) reject(err);
      else resolve(output);
    };
    const onAbort = () => finish(new DOMException("Aborted", "AbortError"));
    const timer = setTimeout(
      () => finish(new TerminalError(`no answer from the pod within ${timeoutMs / 1000} s`)),
      timeoutMs,
    );
    signal?.addEventListener("abort", onAbort);

    ws.onopen = () => {
      opened = true;
      ws.send(JSON.stringify({ operation: "resize", cols: 500, rows: 50 }));
      ws.send(JSON.stringify({ operation: "stdin", data: command }));
    };
    ws.onmessage = (ev: MessageEvent) => {
      let msg: { operation?: string; data?: string };
      try {
        msg = JSON.parse(String(ev.data)) as typeof msg;
      } catch {
        return;
      }
      if (msg.operation !== "stdout" || typeof msg.data !== "string") return;
      output += msg.data;
      if (isDone(output)) finish();
    };
    ws.onclose = () => {
      if (!opened) {
        finish(new TerminalError("the pod terminal was refused", true));
        return;
      }
      // ArgoCD reports errors after the upgrade (e.g. no such container) as
      // terminal output, so the last line says why the session ended.
      const last = stripTerminal(output).trim().split("\n").pop()?.trim();
      finish(
        new TerminalError(
          `the terminal closed before the command finished${last ? `: ${last.slice(0, 200)}` : ""}`,
        ),
      );
    };
  });
}
