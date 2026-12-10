import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/api/resources", () => ({ getResourceTree: vi.fn(), getPodResource: vi.fn() }));
vi.mock("@/api/terminal", async (orig) => ({
  ...(await orig<typeof import("@/api/terminal")>()),
  runInTerminal: vi.fn(),
}));
vi.mock("@/api/argocd-client", async (orig) => ({
  ...(await orig<typeof import("@/api/argocd-client")>()),
  argocdFetch: vi.fn(),
}));
vi.mock("@/api/http-source", async (orig) => ({
  ...(await orig<typeof import("@/api/http-source")>()),
  fetchHttpSource: vi.fn(),
}));

import { getPodResource, getResourceTree } from "@/api/resources";
import { runInTerminal, TerminalError } from "@/api/terminal";
import { argocdFetch, ApiError } from "@/api/argocd-client";
import { fetchHttpSource, HttpSourceError } from "@/api/http-source";
import { pollTarget } from "@/api/view-poll";
import { validateView, type ViewConfig } from "@/api/views-config";
import { findTargets } from "@/lib/view-targets";
import { MAX_CONCURRENT, PollScheduler, type Acquire } from "@/lib/poll-scheduler";
import type { Application } from "@/types/application";
import type { PodResource } from "@/types/resource";
import { BLUEAPI_VIEW } from "./fixtures/blueapi-view";
import p47 from "./fixtures/terminal-p47.json";

const app: Application = {
  metadata: { name: "p47-blueapi", namespace: "p47-beamline" },
  spec: { project: "p47-beamline", destination: { namespace: "p47-beamline" } },
  status: {
    health: { status: "Healthy" },
    sync: { status: "Synced" },
    resources: [{ kind: "StatefulSet", name: "p47-blueapi", namespace: "p47-beamline", version: "v1" }],
  },
};

const pod = (phase = "Running", scratch = "/workspaces"): PodResource => ({
  apiVersion: "v1",
  kind: "Pod",
  metadata: { name: "p47-blueapi-0", namespace: "p47-beamline" },
  spec: {
    containers: [{ name: "blueapi", image: "blueapi:1.0", volumeMounts: [{ name: "scratch-host", mountPath: scratch }] }],
  },
  status: { phase, containerStatuses: [{ name: "blueapi", ready: true, restartCount: 0, state: {} }] },
});

const tree = {
  nodes: [
    { kind: "StatefulSet", name: "p47-blueapi", namespace: "p47-beamline", version: "v1", group: "apps" },
    {
      kind: "Pod",
      name: "p47-blueapi-0",
      namespace: "p47-beamline",
      version: "v1",
      parentRefs: [{ kind: "StatefulSet", name: "p47-blueapi", namespace: "p47-beamline" }],
    },
  ],
};

const lanes: string[] = [];
const acquire: Acquire = (lane) => {
  lanes.push(lane);
  return Promise.resolve(() => {});
};

function viewWith(changes: Record<string, unknown> = {}): ViewConfig {
  const e = validateView({ ...BLUEAPI_VIEW, ...changes }, 0);
  if (!e.view) throw new Error(e.errors.join("; "));
  return e.view;
}

describe("pollTarget", () => {
  beforeEach(() => {
    vi.mocked(getResourceTree).mockReset().mockResolvedValue(tree);
    vi.mocked(getPodResource).mockReset().mockResolvedValue(pod());
    vi.mocked(runInTerminal).mockReset();
    vi.mocked(argocdFetch).mockReset();
    vi.mocked(fetchHttpSource).mockReset();
    lanes.length = 0;
  });

  it("runs the exec sources in the workload's pod and parses the output", async () => {
    vi.mocked(runInTerminal).mockResolvedValue(p47.chunks.join(""));
    const view = viewWith();
    const [t] = findTargets(view, [app]);
    const r = await pollTarget(view, t, acquire);

    expect(vi.mocked(runInTerminal).mock.calls[0][0]).toEqual({
      appName: "p47-blueapi",
      appNamespace: "p47-beamline",
      projectName: "p47-beamline",
      namespace: "p47-beamline",
      pod: "p47-blueapi-0",
      container: "blueapi",
    });
    expect(vi.mocked(runInTerminal).mock.calls[0][1]).toContain("for r in /workspaces/*/; do [ -e");
    expect(lanes).toEqual(["api", "api", "exec"]);
    expect(r.error).toBeUndefined();
    expect(r.argocd?.["image.tag"]).toBe("1.0");
    expect(r.sources.repos.records?.map((x) => x.name)).toEqual(["dodal", "htss-rig-bluesky"]);
  });

  it("does not run a command with an unresolved placeholder", async () => {
    const view = viewWith({
      sources: [{ name: "repos", type: "exec", command: "ls {mount:data}", parser: "lines", rows: true }],
    });
    const [t] = findTargets(view, [app]);
    const r = await pollTarget(view, t, acquire);
    expect(runInTerminal).not.toHaveBeenCalled();
    expect(r.sources.repos.error).toBe("unresolved placeholder {mount:data}");
  });

  it("explains a refused terminal with the user's exec permission", async () => {
    vi.mocked(runInTerminal).mockRejectedValue(new TerminalError("refused", true));
    vi.mocked(argocdFetch).mockResolvedValue({ value: "no" });
    const view = viewWith();
    const [t] = findTargets(view, [app]);
    const r = await pollTarget(view, t, acquire);
    expect(argocdFetch).toHaveBeenCalledWith("/api/v1/account/can-i/exec/create/p47-beamline/p47-beamline/p47-blueapi");
    expect(r.sources.repos.error).toBe("your ArgoCD role does not allow exec into this application");

    vi.mocked(argocdFetch).mockResolvedValue({ value: "yes" });
    expect((await pollTarget(view, t, acquire)).sources.repos.error).toMatch(/exec may be disabled/);
  });

  it("does not exec into a pod that is not running", async () => {
    vi.mocked(getPodResource).mockResolvedValue(pod("Pending"));
    const view = viewWith();
    const [t] = findTargets(view, [app]);
    const r = await pollTarget(view, t, acquire);
    expect(runInTerminal).not.toHaveBeenCalled();
    expect(r.sources.repos.error).toBe("pod is Pending");
  });

  it("reads no source from a running pod whose container is not ready, but keeps the ArgoCD fields", async () => {
    const crashing = pod();
    crashing.status.containerStatuses = [
      { name: "blueapi", ready: false, restartCount: 7, state: { waiting: { reason: "CrashLoopBackOff" } } },
    ];
    vi.mocked(getPodResource).mockResolvedValue(crashing);
    const view = viewWith({
      sources: [
        BLUEAPI_VIEW.sources[0],
        { name: "info", type: "http", url: "https://{beamline}-blueapi.example.com/info", parser: "json" },
      ],
    });
    const [t] = findTargets(view, [app]);
    const r = await pollTarget(view, t, acquire);
    expect(runInTerminal).not.toHaveBeenCalled();
    expect(fetchHttpSource).not.toHaveBeenCalled();
    expect(lanes).toEqual(["api", "api"]);
    expect(r.sources.repos.records).toBeUndefined();
    expect(r.sources.info.records).toBeUndefined();
    expect(r.argocd?.status).toBe("CrashLoopBackOff");
    expect(r.argocd?.restarts).toBe(7);
  });

  it("marks the row unavailable when there is no pod or no permission", async () => {
    const view = viewWith();
    const [t] = findTargets(view, [app]);
    vi.mocked(getResourceTree).mockResolvedValue({ nodes: [tree.nodes[0]] });
    expect((await pollTarget(view, t, acquire)).error).toBe("p47-blueapi has no pod");
    expect(getPodResource).not.toHaveBeenCalled();
    expect(runInTerminal).not.toHaveBeenCalled();
    vi.mocked(getResourceTree).mockRejectedValue(new ApiError(403, "denied"));
    expect((await pollTarget(view, t, acquire)).error).toBe("no permission to read the resource tree");
  });

  it("runs at most 8 ArgoCD API calls at once however many rows are due", async () => {
    vi.useFakeTimers();
    try {
      let active = 0;
      let peak = 0;
      vi.mocked(getResourceTree).mockImplementation(async () => {
        active++;
        peak = Math.max(peak, active);
        await new Promise((r) => setTimeout(r, 1000));
        active--;
        return { nodes: [] };
      });
      const view = viewWith();
      const apps = Array.from({ length: 30 }, (_, i) => ({
        ...app,
        metadata: { name: `bl${i}-blueapi`, namespace: `bl${i}-beamline` },
        status: { ...app.status, resources: [{ kind: "StatefulSet", name: `bl${i}-blueapi`, namespace: "x", version: "v1" }] },
      }));
      const targets = new Map(findTargets(view, apps).map((t) => [t.key, t]));
      let done = 0;
      const s = new PollScheduler({
        intervalMs: view.pollIntervalMs,
        poll: async (key, acq) => {
          await pollTarget(view, targets.get(key)!, acq);
          done++;
        },
      });
      for (const key of targets.keys()) s.setVisible(key, true);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(done).toBe(30);
      expect(peak).toBe(MAX_CONCURRENT.api);
      s.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  describe("http sources", () => {
    const view = () =>
      viewWith({
        sources: [{ name: "repos", type: "http", url: "https://{beamline}-blueapi.example.com/scratch", parser: "json", rows: true }],
      });

    it("fetches the resolved URL in the http lane and parses JSON", async () => {
      vi.mocked(fetchHttpSource).mockResolvedValue('[{"name":"dodal","branch":"main"}]');
      const [t] = findTargets(view(), [app]);
      const r = await pollTarget(view(), t, acquire);
      expect(vi.mocked(fetchHttpSource).mock.calls[0][0]).toBe("https://p47-blueapi.example.com/scratch");
      expect(lanes).toEqual(["api", "api", "http"]);
      expect(runInTerminal).not.toHaveBeenCalled();
      expect(r.sources.repos.records).toEqual([{ name: "dodal", branch: "main" }]);
    });

    it.each([
      ["non-200", new HttpSourceError("HTTP 500 from https://p47-blueapi.example.com/scratch"), /HTTP 500/],
      ["CORS", new HttpSourceError("blocked by CORS or unreachable: https://p47-blueapi.example.com/scratch"), /blocked by CORS/],
      ["timeout", new HttpSourceError("no answer from https://p47-blueapi.example.com/scratch within 15 s"), /no answer/],
    ])("reports %s as unavailable", async (_n, err, msg) => {
      vi.mocked(fetchHttpSource).mockRejectedValue(err);
      const [t] = findTargets(view(), [app]);
      expect((await pollTarget(view(), t, acquire)).sources.repos.error).toMatch(msg);
    });

    it("reports a body that is not JSON", async () => {
      vi.mocked(fetchHttpSource).mockResolvedValue("<html>login</html>");
      const [t] = findTargets(view(), [app]);
      expect((await pollTarget(view(), t, acquire)).sources.repos.error).toBe("not JSON: <html>login</html>");
    });
  });
});
