// One poll of one view row: find the workload's pod through ArgoCD, then read
// every source (all exec sources in a single terminal session, each http
// source with its own request) and parse the output.

import { argocdFetch, ApiError } from "@/api/argocd-client";
import { getPodResource, getResourceTree } from "@/api/resources";
import { fetchHttpSource } from "@/api/http-source";
import { runInTerminal, TerminalError, type TerminalTarget } from "@/api/terminal";
import type { ArgocdField, ExecSource, ViewConfig } from "@/api/views-config";
import type { Acquire } from "@/lib/poll-scheduler";
import {
  argocdFields,
  pickContainer,
  pickPod,
  placeholderResolver,
  resolveTemplate,
  type ViewTarget,
} from "@/lib/view-targets";
import {
  isComplete,
  parseSourceOutput,
  splitExecOutputs,
  wrapExecSources,
  type FieldValue,
  type ViewRecord,
} from "@/lib/view-sources";

export interface SourceResult {
  records?: ViewRecord[];
  /** Why the source is unavailable. */
  error?: string;
}

export interface PollResult {
  pod?: string;
  argocd?: Record<ArgocdField, FieldValue>;
  sources: Record<string, SourceResult>;
  /** Why the whole row is unavailable (no pod, no permission, ...). */
  error?: string;
  updatedAt: number;
}

/** Run one ArgoCD API call in the scheduler's api lane, so a page of rows
 *  coming due together does not fire every call at once. */
async function limited<T>(acquire: Acquire, call: () => Promise<T>): Promise<T> {
  const release = await acquire("api");
  try {
    return await call();
  } finally {
    release();
  }
}

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

function apiReason(err: unknown, what: string): string {
  if (err instanceof ApiError) {
    if (err.status === 403) return `no permission to read ${what}`;
    if (err.status === 404) return `${what} not found`;
    return `reading ${what} failed (HTTP ${err.status})`;
  }
  return `reading ${what} failed: ${message(err)}`;
}

/** Why ArgoCD refused the terminal: the user's role, or exec being off. */
async function refusalReason(t: TerminalTarget): Promise<string> {
  try {
    const res = await argocdFetch<{ value?: string }>(
      `/api/v1/account/can-i/exec/create/${[t.projectName, t.appNamespace, t.appName]
        .map(encodeURIComponent)
        .join("/")}`,
    );
    if (res?.value === "no") return "your ArgoCD role does not allow exec into this application";
  } catch {
    // fall through to the generic reason
  }
  return "ArgoCD refused the pod terminal (exec may be disabled)";
}

async function readExecSources(
  sources: ExecSource[],
  terminal: TerminalTarget,
  resolve: (key: string) => string | undefined,
  acquire: Acquire,
  signal?: AbortSignal,
): Promise<Record<string, SourceResult>> {
  const results: Record<string, SourceResult> = {};
  const runnable: { source: ExecSource; command: string }[] = [];
  for (const source of sources) {
    try {
      runnable.push({ source, command: resolveTemplate(source.command, resolve) });
    } catch (err) {
      results[source.name] = { error: message(err) };
    }
  }
  if (!runnable.length) return results;

  const release = await acquire("exec");
  let output: string;
  try {
    output = await runInTerminal(
      terminal,
      wrapExecSources(runnable.map((r) => ({ name: r.source.name, command: r.command }))),
      isComplete,
      { signal },
    );
  } catch (err) {
    if (signal?.aborted) throw err;
    const reason =
      err instanceof TerminalError && err.refused ? await refusalReason(terminal) : message(err);
    for (const r of runnable) results[r.source.name] = { error: reason };
    return results;
  } finally {
    release();
  }
  const split = splitExecOutputs(output, runnable.map((r) => r.source.name));
  for (const { source } of runnable) {
    const lines = split[source.name];
    if (lines instanceof Error) results[source.name] = { error: lines.message };
    else {
      try {
        results[source.name] = { records: parseSourceOutput(source.parser, lines) };
      } catch (err) {
        results[source.name] = { error: message(err) };
      }
    }
  }
  return results;
}

export async function pollTarget(
  view: ViewConfig,
  target: ViewTarget,
  acquire: Acquire,
  signal?: AbortSignal,
): Promise<PollResult> {
  const updatedAt = () => Date.now();
  let podNode;
  try {
    const tree = await limited(acquire, () => getResourceTree(target.appName, target.appNamespace));
    podNode = pickPod(target, tree.nodes ?? []);
  } catch (err) {
    return { sources: {}, error: apiReason(err, "the resource tree"), updatedAt: updatedAt() };
  }
  if (!podNode) {
    return { sources: {}, error: `${target.workload.name} has no pod`, updatedAt: updatedAt() };
  }
  let pod;
  try {
    const { name, namespace } = podNode;
    pod = await limited(acquire, () => getPodResource(target.appName, name, namespace, target.appNamespace));
  } catch (err) {
    return { pod: podNode.name, sources: {}, error: apiReason(err, `pod ${podNode.name}`), updatedAt: updatedAt() };
  }
  const container = pickContainer(view, pod);
  const argocd = argocdFields(pod, podNode, container);
  const resolve = placeholderResolver(target, container);
  const sources: Record<string, SourceResult> = {};

  // Read nothing from a pod that is not running and ready (starting up,
  // crash-looping): a terminal session would only fail. Its cells stay empty.
  const ready = pod.status?.containerStatuses?.find((c) => c.name === container?.name)?.ready;
  const notReady = !container
    ? "no container matches target.container"
    : pod.status?.phase !== "Running"
      ? `pod is ${pod.status?.phase ?? "not running"}`
      : !ready
        ? `container ${container.name} is not ready`
        : undefined;
  if (!container || notReady) {
    for (const s of view.sources) sources[s.name] = { error: notReady };
    return { pod: podNode.name, argocd, sources, updatedAt: updatedAt() };
  }

  const execSources = view.sources.filter((s): s is ExecSource => s.type === "exec");
  const tasks: Promise<void>[] = [];
  if (execSources.length) {
    const terminal: TerminalTarget = {
      appName: target.appName,
      appNamespace: target.appNamespace,
      projectName: target.project,
      namespace: podNode.namespace,
      pod: podNode.name,
      container: container.name,
    };
    tasks.push(
      readExecSources(execSources, terminal, resolve, acquire, signal).then((r) => {
        Object.assign(sources, r);
      }),
    );
  }
  for (const source of view.sources) {
    if (source.type !== "http") continue;
    tasks.push(
      (async () => {
        let url: string;
        try {
          url = resolveTemplate(source.url, resolve);
        } catch (err) {
          sources[source.name] = { error: message(err) };
          return;
        }
        const release = await acquire("http");
        try {
          const body = await fetchHttpSource(url, { signal });
          sources[source.name] = { records: parseSourceOutput(source.parser, body.split(/\r?\n/)) };
        } catch (err) {
          if (signal?.aborted) throw err;
          sources[source.name] = { error: message(err) };
        } finally {
          release();
        }
      })(),
    );
  }
  await Promise.all(tasks);
  return { pod: podNode.name, argocd, sources, updatedAt: updatedAt() };
}
