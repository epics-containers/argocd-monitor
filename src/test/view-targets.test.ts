import { describe, it, expect } from "vitest";
import { validateView, type ViewConfig } from "@/api/views-config";
import {
  argocdFields,
  findTargets,
  pickContainer,
  pickPod,
  placeholderResolver,
  resolveTemplate,
} from "@/lib/view-targets";
import { buildSubRows, formatCell, badgeTone } from "@/lib/view-rows";
import { GIT_STATUS_SNIPPET } from "@/lib/view-sources";
import type { PollResult } from "@/api/view-poll";
import type { Application } from "@/types/application";
import type { PodResource, ResourceNode } from "@/types/resource";
import { BLUEAPI_VIEW } from "./fixtures/blueapi-view";

const view = validateView(BLUEAPI_VIEW, 0).view as ViewConfig;

function app(name: string, ns: string, resources: { kind: string; name: string }[]): Application {
  return {
    metadata: { name, namespace: ns },
    spec: { project: ns, destination: { namespace: ns } },
    status: {
      health: { status: "Healthy" },
      sync: { status: "Synced" },
      resources: resources.map((r) => ({ ...r, version: "v1", namespace: ns })),
    },
  };
}

const apps = [
  app("i19-services", "i19-beamline", [{ kind: "Application", name: "i19-1-blueapi" }]),
  app("i19-2-blueapi", "i19-beamline", [
    { kind: "StatefulSet", name: "i19-2-blueapi" },
    { kind: "Service", name: "i19-2-blueapi" },
  ]),
  app("i19-1-blueapi", "i19-beamline", [{ kind: "StatefulSet", name: "i19-1-blueapi" }]),
  app("p47-blueapi", "p47-beamline", [{ kind: "StatefulSet", name: "p47-blueapi" }]),
  app("p47-other", "p47-beamline", [{ kind: "Deployment", name: "p47-blueapi" }]),
];

const pod: PodResource = {
  apiVersion: "v1",
  kind: "Pod",
  metadata: { name: "p47-blueapi-0", namespace: "p47-beamline", creationTimestamp: "2026-12-01T00:00:00Z" },
  spec: {
    nodeName: "p47-ws001.diamond.ac.uk",
    containers: [
      { name: "init-helper", volumeMounts: [{ name: "scratch-host", mountPath: "/elsewhere" }] },
      {
        name: "blueapi",
        image: "ghcr.io/diamondlightsource/blueapi:1.2.0",
        volumeMounts: [
          { name: "config", mountPath: "/config" },
          { name: "scratch-host", mountPath: "/workspaces" },
          { name: "scratch-2", mountPath: "/second" },
        ],
      },
    ],
  },
  status: {
    phase: "Running",
    containerStatuses: [{ name: "blueapi", ready: true, restartCount: 3, state: { running: {} } }],
  },
};

describe("findTargets", () => {
  it("keeps workloads of the target kind whose whole name matches, sorted", () => {
    const targets = findTargets(view, apps);
    expect(targets.map((t) => t.workload.name)).toEqual(["i19-1-blueapi", "i19-2-blueapi", "p47-blueapi"]);
    expect(targets[2]).toMatchObject({
      appName: "p47-blueapi",
      appNamespace: "p47-beamline",
      project: "p47-beamline",
      destNamespace: "p47-beamline",
      values: { name: "p47-blueapi", beamline: "p47" },
    });
  });

  it("keeps the built-in {name} when a capture group is also called name", () => {
    const v = { ...view, target: { ...view.target, workload: /^(?<name>.+)-blueapi$/ } };
    const [t] = findTargets(v, [apps[3]]);
    expect(t.values.name).toBe("p47-blueapi");
  });
});

describe("pickPod", () => {
  const [target] = findTargets(view, [apps[3]]);
  const node = (n: Partial<ResourceNode>): ResourceNode => ({ version: "v1", namespace: "p47-beamline", kind: "Pod", name: "", ...n });
  const sts = node({ kind: "StatefulSet", name: "p47-blueapi", group: "apps" });
  const ref = { kind: "StatefulSet", name: "p47-blueapi", namespace: "p47-beamline" };

  it("picks the workload's first pod by name", () => {
    const nodes = [sts, node({ name: "p47-blueapi-1", parentRefs: [ref] }), node({ name: "p47-blueapi-0", parentRefs: [ref] })];
    expect(pickPod(target, nodes)?.name).toBe("p47-blueapi-0");
  });

  it("never picks a pod of another workload", () => {
    const other = node({ kind: "StatefulSet", name: "p47-other" });
    const nodes = [sts, other, node({ name: "p47-other-0", parentRefs: [{ ...ref, name: "p47-other" }] })];
    expect(pickPod(target, nodes)).toBeUndefined();
  });
});

describe("placeholders", () => {
  const [target] = findTargets(view, [apps[3]]);
  const container = pickContainer(view, pod);
  const resolve = placeholderResolver(target, container);

  it("uses the container that matches target.container", () => {
    expect(container?.name).toBe("blueapi");
  });

  it("resolves {name}, workload groups, {mount:...} and {git-status}", () => {
    expect(resolveTemplate("{name} {beamline} {mount:scratch} {mount:config}", resolve)).toBe(
      "p47-blueapi p47 /workspaces /config",
    );
    expect(resolveTemplate("for r in {mount:scratch}/*/; do {git-status}; done", resolve)).toBe(
      `for r in /workspaces/*/; do ${GIT_STATUS_SNIPPET}; done`,
    );
  });

  it("reports unresolved placeholders instead of running anything", () => {
    expect(() => resolveTemplate("ls {mount:data} {mount:nope}", resolve)).toThrow(
      "unresolved placeholder {mount:data}, {mount:nope}",
    );
    const noContainer = placeholderResolver(target, undefined);
    expect(() => resolveTemplate("ls {mount:scratch}", noContainer)).toThrow(/unresolved/);
  });

  it("refuses placeholder values that are not plain", () => {
    const odd = placeholderResolver({ ...target, values: { name: "x;reboot", beamline: "a b" } }, container);
    expect(() => resolveTemplate("echo {name}", odd)).toThrow("unresolved placeholder {name}");
    expect(() => resolveTemplate("https://{beamline}.example.com", odd)).toThrow("unresolved placeholder {beamline}");
    expect(resolveTemplate("{git-status}", odd)).toBe(GIT_STATUS_SNIPPET);
  });

  it("refuses a mount path that is not a plain path", () => {
    const odd = placeholderResolver(target, { name: "blueapi", volumeMounts: [{ name: "scratch", mountPath: "/a b;rm -rf /" }] });
    expect(() => resolveTemplate("ls {mount:scratch}", odd)).toThrow(/unresolved placeholder \{mount:scratch\}/);
  });
});

describe("argocdFields", () => {
  it("reads status, restarts, image, tag, node and age from the pod", () => {
    const c = pickContainer(view, pod);
    expect(argocdFields(pod, { version: "v1", kind: "Pod", namespace: "x", name: "p", health: { status: "Healthy" } }, c)).toEqual({
      status: "Running",
      health: "Healthy",
      restarts: 3,
      image: "ghcr.io/diamondlightsource/blueapi:1.2.0",
      "image.tag": "1.2.0",
      node: "p47-ws001.diamond.ac.uk",
      age: "2026-12-01T00:00:00Z",
    });
  });

  it("shows a waiting reason, and no tag for a registry port", () => {
    const waiting: PodResource = {
      ...pod,
      status: { phase: "Running", containerStatuses: [{ name: "blueapi", ready: false, restartCount: 9, state: { waiting: { reason: "CrashLoopBackOff" } } }] },
    };
    const f = argocdFields(waiting, undefined, { name: "blueapi", image: "localhost:5000/blueapi" });
    expect(f.status).toBe("CrashLoopBackOff");
    expect(f["image.tag"]).toBeUndefined();
  });
});

describe("buildSubRows", () => {
  const [target] = findTargets(view, [apps[3]]);
  const result: PollResult = {
    pod: "p47-blueapi-0",
    argocd: argocdFields(pod, undefined, pickContainer(view, pod)),
    sources: {
      repos: {
        records: [
          { name: "dodal", branch: "main", commit: "b012bbb9d29d", state: "clean", untracked: [], subject: "Fix", remote: "https://x" },
          { name: "htss", branch: "dev", commit: "e45ee73395c4", state: "dirty", untracked: ["a", "b"], changed: ["c"] },
        ],
      },
    },
    updatedAt: 0,
  };

  it("one sub-row per repo; beamline and argocd columns on the first only", () => {
    const rows = buildSubRows(view, target, result);
    expect(rows).toHaveLength(2);
    const text = rows.map((r) => r.cells.map((c) => (c ? formatCell(c.value, c.render) : null)));
    expect(text[0]).toEqual(["p47", "1.2.0", "Running", "3", "dodal", "main", "b012bbb", "", "clean", "0", ""]);
    expect(text[1]).toEqual([null, null, null, null, "htss", "dev", "e45ee73", "", "dirty", "2", ""]);
  });

  it("puts the fields no column shows in the expanded details", () => {
    const rows = buildSubRows(view, target, result);
    expect(rows[0].details).toEqual([
      ["subject", "Fix"],
      ["remote", "https://x"],
    ]);
    expect(rows[1].details).toEqual([["changed", ["c"]]]);
  });

  it("one empty sub-row before the first poll or with no records", () => {
    const rows = buildSubRows(view, target, undefined);
    expect(rows).toHaveLength(1);
    expect(formatCell(rows[0].cells[0]!.value, "text")).toBe("p47");
    expect(rows[0].cells[4]?.value).toBeUndefined();
  });

  it("non-row sources fill the first sub-row from their first record", () => {
    const v = validateView(
      {
        ...BLUEAPI_VIEW,
        sources: [...BLUEAPI_VIEW.sources, { name: "info", type: "http", url: "https://x/{beamline}", parser: "kv" }],
        columns: [...BLUEAPI_VIEW.columns, { title: "Mode", from: "info", field: "mode" }],
      },
      0,
    ).view!;
    const rows = buildSubRows(v, target, {
      ...result,
      sources: { ...result.sources, info: { records: [{ mode: "live", extra: "1" }] } },
    });
    expect(rows[0].cells.at(-1)?.value).toBe("live");
    expect(rows[1].cells.at(-1)).toBeNull();
    expect(rows[0].details).toContainEqual(["info.extra", "1"]);
  });
});

describe("formatCell and badgeTone", () => {
  it.each([
    [["a", "b"], "count", "2"],
    [["a", "b"], "text", "a, b"],
    ["0123456789abcdef", "short-sha", "0123456"],
    [true, "badge", "yes"],
    [undefined, "text", ""],
  ] as const)("%s as %s", (v, r, out) => expect(formatCell(v as never, r)).toBe(out));

  it("colours known states", () => {
    expect(badgeTone("clean")).toBe("good");
    expect(badgeTone("Dirty")).toBe("warn");
    expect(badgeTone("CrashLoopBackOff")).toBe("bad");
    expect(badgeTone("main")).toBe("neutral");
  });
});
