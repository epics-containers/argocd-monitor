import { describe, it, expect, vi, afterEach } from "vitest";
import {
  getViewsConfig,
  parseDuration,
  POLL_DEFAULT_MS,
  POLL_FLOOR_MS,
  validateView,
  validateViews,
} from "@/api/views-config";
import { BLUEAPI_VIEW } from "./fixtures/blueapi-view";

const withChanges = (changes: Record<string, unknown>) => ({ ...BLUEAPI_VIEW, ...changes });

describe("validateView", () => {
  it("accepts the blueapi view", () => {
    const e = validateView(BLUEAPI_VIEW, 0);
    expect(e.errors).toEqual([]);
    expect(e.view?.pollIntervalMs).toBe(5 * 60_000);
    expect(e.view?.target.workload.exec("i15-1-blueapi")?.groups?.beamline).toBe("i15-1");
    expect(e.view?.target.workload.test("i15-1-blueapi-oauth2")).toBe(false);
    expect(e.view?.target.container.test("blueapi")).toBe(true);
    expect(e.view?.target.container.test("blueapi-sidecar")).toBe(false);
  });

  it("accepts an http source", () => {
    const e = validateView(
      withChanges({
        sources: [{ name: "repos", type: "http", url: "https://{beamline}-blueapi.example.com/x", rows: true }],
      }),
      0,
    );
    expect(e.errors).toEqual([]);
    expect(e.view?.sources[0]).toMatchObject({ type: "http", parser: "json", rows: true });
  });

  it("defaults: 5 minute poll, StatefulSet, any container", () => {
    const e = validateView(withChanges({ poll: undefined, target: { workload: "(?<beamline>.*)-blueapi" } }), 0);
    expect(e.view?.pollIntervalMs).toBe(POLL_DEFAULT_MS);
    expect(e.view?.target.kind).toBe("StatefulSet");
    expect(e.view?.target.container.test("anything")).toBe(true);
  });

  it("renders argocd age as a date unless render is set", () => {
    const cols = validateView(
      withChanges({
        columns: [
          { title: "Age", from: "argocd", field: "age" },
          { title: "Started", from: "argocd", field: "age", render: "text" },
        ],
      }),
      0,
    ).view?.columns;
    expect(cols?.map((c) => ("render" in c ? c.render : undefined))).toEqual(["date", "text"]);
  });

  it("rejects a target kind whose pods cannot be found", () => {
    const e = validateView(withChanges({ target: { workload: "(?<beamline>.*)-blueapi", kind: "Job" } }), 0);
    expect(e.errors).toContain("target.kind must be one of StatefulSet, Deployment, DaemonSet");
  });

  it("raises a poll interval below the floor to 2 minutes", () => {
    expect(validateView(withChanges({ poll: { interval: "10s" } }), 0).view?.pollIntervalMs).toBe(POLL_FLOOR_MS);
  });

  it.each([
    ["bad path", { path: "blueapi" }, /path must look like/],
    ["reserved path", { path: "/apps" }, /used by argocd-monitor/],
    ["the terminal path", { path: "/terminal" }, /used by argocd-monitor/],
    ["the oauth2 path", { path: "/oauth2" }, /used by argocd-monitor/],
    ["missing workload", { target: {} }, /target.workload is required/],
    ["bad regex", { target: { workload: "(" } }, /not a valid regex/],
    ["bad interval", { poll: { interval: "soon" } }, /poll.interval/],
    ["no sources", { sources: [] }, /at least one source/],
    ["unknown type", { sources: [{ name: "x", type: "ssh", command: "ls" }] }, /type must be http or exec/],
    ["exec without command", { sources: [{ name: "repos", type: "exec" }] }, /needs a command/],
    ["http without url", { sources: [{ name: "repos", type: "http" }] }, /needs a url/],
    ["http url scheme", { sources: [{ name: "repos", type: "http", url: "ftp://x" }] }, /must start with http/],
    ["unknown parser", { sources: [{ name: "repos", type: "exec", command: "ls", parser: "yaml" }] }, /parser must be one of/],
    ["reserved source name", { sources: [{ name: "argocd", type: "exec", command: "ls" }] }, /name must be/],
    [
      "two row sources",
      {
        sources: [
          { name: "a", type: "exec", command: "ls", rows: true },
          { name: "b", type: "exec", command: "ls", rows: true },
        ],
        columns: [{ title: "A", from: "a", field: "value" }],
      },
      /only one source/,
    ],
    ["unknown placeholder", { sources: [{ name: "repos", type: "exec", command: "ls {where}" }] }, /unknown placeholder \{where\}/],
    ["git-status in a url", { sources: [{ name: "repos", type: "http", url: "https://x/{git-status}" }] }, /unknown placeholder/],
    ["no columns", { columns: [] }, /at least one column/],
    ["unknown argocd field", { columns: [{ title: "X", from: "argocd", field: "cpu" }] }, /argocd field must be/],
    ["unknown from", { columns: [{ title: "X", from: "nope", field: "a" }] }, /needs value, or from/],
    ["unknown renderer", { columns: [{ title: "X", from: "repos", field: "a", render: "sparkline" }] }, /render must be/],
    ["value with unknown placeholder", { columns: [{ title: "X", value: "{mount:scratch}" }] }, /unknown placeholder/],
  ])("rejects %s", (_name, changes, error) => {
    const e = validateView(withChanges(changes), 0);
    expect(e.view).toBeUndefined();
    expect(e.errors.join("\n")).toMatch(error);
  });

  it("keeps the path and title of an invalid view, for its error banner", () => {
    const e = validateView(withChanges({ sources: [] }), 0);
    expect(e).toMatchObject({ path: "/blueapi", title: "blueapi" });
  });
});

describe("validateViews", () => {
  it("rejects a second view with the same path, keeping the first", () => {
    const [a, b] = validateViews([BLUEAPI_VIEW, BLUEAPI_VIEW]);
    expect(a.view).toBeDefined();
    expect(b.view).toBeUndefined();
    expect(b.errors).toEqual(["path /blueapi is used by an earlier view"]);
  });

  it("treats anything but a list as no views", () => {
    expect(validateViews(undefined)).toEqual([]);
    expect(validateViews({})).toEqual([]);
  });
});

describe("parseDuration", () => {
  it.each([
    ["90s", 90_000],
    ["5m", 300_000],
    ["1h", 3_600_000],
    [600, 600_000],
    ["5 minutes", null],
    [-1, null],
  ])("%s", (v, ms) => expect(parseDuration(v)).toBe(ms));
});

describe("getViewsConfig", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("validates what the server sends", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ views: [BLUEAPI_VIEW] }))));
    const [e] = await getViewsConfig();
    expect(e.view?.path).toBe("/blueapi");
  });

  it("means no views on 404 or a body that is not JSON", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status: 404 })));
    expect(await getViewsConfig()).toEqual([]);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("<html>")));
    expect(await getViewsConfig()).toEqual([]);
  });

  it("throws on other errors so they are retried", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status: 502 })));
    await expect(getViewsConfig()).rejects.toThrow(/502/);
  });
});
