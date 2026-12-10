// Which workloads a view shows, which pod it reads, and the placeholder
// values for that pod. Pure functions over ArgoCD data.

import type { ViewConfig, ArgocdField } from "@/api/views-config";
import { fillPlaceholders } from "@/lib/placeholders";
import { groupPodsByWorkload } from "@/lib/observability";
import { GIT_STATUS_SNIPPET, type FieldValue } from "@/lib/view-sources";
import type { Application, HealthStatusCode } from "@/types/application";
import type { PodContainer, PodResource, ResourceNode } from "@/types/resource";

/** One row of a view: a workload matched by `target`. */
export interface ViewTarget {
  key: string;
  appName: string;
  appNamespace: string;
  project: string;
  /** The Application's destination namespace, for the namespace filter. */
  destNamespace: string;
  appHealth?: HealthStatusCode;
  workload: { kind: string; name: string; namespace: string };
  /** `{name}` and the named groups of `target.workload`. */
  values: Record<string, string>;
}

export function findTargets(view: ViewConfig, apps: Application[]): ViewTarget[] {
  const targets = new Map<string, ViewTarget>();
  for (const app of apps) {
    for (const r of app.status?.resources ?? []) {
      if (r.kind !== view.target.kind) continue;
      const m = view.target.workload.exec(r.name);
      if (!m) continue;
      const namespace = r.namespace ?? app.spec.destination?.namespace ?? "";
      const appNamespace = app.metadata.namespace;
      const key = `${appNamespace}/${app.metadata.name}/${r.kind}/${namespace}/${r.name}`;
      const values: Record<string, string> = {};
      for (const [k, v] of Object.entries(m.groups ?? {})) if (v !== undefined) values[k] = v;
      values.name = r.name; // the built-in {name} wins over a capture group of that name
      targets.set(key, {
        key,
        appName: app.metadata.name,
        appNamespace,
        project: app.spec.project,
        destNamespace: app.spec.destination?.namespace ?? namespace,
        appHealth: app.status?.health?.status,
        workload: { kind: r.kind, name: r.name, namespace },
        values,
      });
    }
  }
  return [...targets.values()].sort((a, b) => a.workload.name.localeCompare(b.workload.name));
}

/** The pod a view reads for a workload: the first by name of the pods the
 *  resource tree places under it. Only these pods are ever exec'd into. */
export function pickPod(target: ViewTarget, nodes: ResourceNode[]): ResourceNode | undefined {
  const w = target.workload;
  return groupPodsByWorkload(nodes).find(
    (g) => g.workload?.kind === w.kind && g.workload.name === w.name && g.workload.namespace === w.namespace,
  )?.pods.sort((a, b) => a.name.localeCompare(b.name))[0];
}

export function pickContainer(view: ViewConfig, pod: PodResource): PodContainer | undefined {
  return pod.spec?.containers?.find((c) => view.target.container.test(c.name));
}

/** The placeholder resolver for one pod: `{name}`, workload groups,
 *  `{mount:<substr>}` and (in exec commands) `{git-status}`. */
export function placeholderResolver(
  target: ViewTarget,
  container?: PodContainer,
): (key: string) => string | undefined {
  return (key) => {
    if (Object.hasOwn(target.values, key)) return target.values[key];
    if (key === "git-status") return GIT_STATUS_SNIPPET;
    if (key.startsWith("mount:")) {
      const sub = key.slice(6);
      return container?.volumeMounts?.find((m) => m.name.includes(sub))?.mountPath;
    }
    return undefined;
  };
}

// Placeholder values are spliced into shell commands and URLs, and some come
// from cluster data (workload names, mount paths). Allow only plain values.
const SAFE_PATH = /^\/[\w./-]*$/;
const SAFE_VALUE = /^[\w.-]+$/;

function isSafe(key: string, value: string): boolean {
  if (key === "git-status") return true; // the built-in snippet
  return key.startsWith("mount:") ? SAFE_PATH.test(value) : SAFE_VALUE.test(value);
}

/** Fill a command or URL; throws naming the placeholders that did not
 *  resolve, or resolved to anything but a plain value, so the source is
 *  reported unavailable and nothing is run. */
export function resolveTemplate(template: string, resolve: (key: string) => string | undefined): string {
  const { text, missing } = fillPlaceholders(template, (key) => {
    const v = resolve(key);
    return v !== undefined && isSafe(key, v) ? v : undefined;
  });
  if (missing.length) {
    throw new Error(`unresolved placeholder ${missing.map((k) => `{${k}}`).join(", ")}`);
  }
  return text;
}

/** The fixed set of fields `from: argocd` columns can show, from the pod
 *  manifest and its resource-tree node. */
export function argocdFields(
  pod: PodResource,
  node: ResourceNode | undefined,
  container: PodContainer | undefined,
): Record<ArgocdField, FieldValue> {
  const status = pod.status?.containerStatuses?.find((c) => c.name === container?.name);
  const reason = status?.state.waiting?.reason ?? status?.state.terminated?.reason;
  const image = container?.image;
  const tag = image?.includes("@") ? image.split("@")[1].slice(0, 19) : image?.match(/:([^:/]+)$/)?.[1];
  return {
    status: reason ?? pod.status?.phase,
    health: node?.health?.status,
    restarts: status?.restartCount ?? 0,
    image,
    "image.tag": tag,
    node: pod.spec?.nodeName,
    age: pod.metadata.creationTimestamp,
  };
}
