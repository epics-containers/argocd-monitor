/** Views: config-driven pages that show, per pod of matching workloads, data
 *  read from HTTP endpoints or by a command run in the pod. The config comes
 *  from the Helm chart's `views` value, served by nginx at /api/views-config.
 *  It is validated here; an invalid view keeps its route and shows its errors. */

import { PARSERS, type ParserName } from "@/lib/view-sources";
import { PLACEHOLDER, wholeNameRegex } from "@/lib/placeholders";

/** Polling limits. They live in code so that no config can hammer pods. */
export const POLL_DEFAULT_MS = 5 * 60_000;
export const POLL_FLOOR_MS = 2 * 60_000;

/** Workload kinds whose pods argocd-monitor can find. */
const TARGET_KINDS = ["StatefulSet", "Deployment", "DaemonSet"];

export const ARGOCD_FIELDS = ["status", "health", "restarts", "image", "image.tag", "node", "age"] as const;
export type ArgocdField = (typeof ARGOCD_FIELDS)[number];

export const RENDERERS = ["text", "badge", "short-sha", "count", "date"] as const;
export type Renderer = (typeof RENDERERS)[number];

export type SourceType = "exec" | "http";

interface SourceBase {
  name: string;
  parser: ParserName;
  /** Each record of this source is a sub-row of the pod's row. */
  rows: boolean;
}
export interface ExecSource extends SourceBase {
  type: "exec";
  command: string;
}
export interface HttpSource extends SourceBase {
  type: "http";
  url: string;
}
export type ViewSource = ExecSource | HttpSource;

export type ViewColumn =
  | { title: string; value: string }
  | { title: string; from: string; field: string; render: Renderer };

export interface ViewConfig {
  path: string;
  title: string;
  target: {
    /** Anchored regex over the workload name; named groups are placeholders. */
    workload: RegExp;
    kind: string;
    /** Anchored regex over container names; the first match is used. */
    container: RegExp;
  };
  pollIntervalMs: number;
  sources: ViewSource[];
  columns: ViewColumn[];
}

/** One entry of `views`. `view` is set only when the entry is valid. */
export interface ViewEntry {
  path: string;
  title: string;
  view?: ViewConfig;
  errors: string[];
}

/** A view path: one lower-case segment. Only these get a route and a link. */
export const PATH_RE = /^\/[a-z0-9][a-z0-9-]*$/;
const NAME_RE = /^[a-z][a-z0-9-]*$/;
// Paths argocd-monitor, nginx or oauth2-proxy already use.
const RESERVED_PATHS = new Set(["/apps", "/api", "/auth", "/login", "/terminal", "/healthz", "/oauth2"]);

const obj = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
const str = (v: unknown): string | undefined =>
  typeof v === "string" && v.trim() ? v : undefined;

/** "5m", "90s", "1h", or a number of seconds, in milliseconds. */
export function parseDuration(v: unknown): number | null {
  if (typeof v === "number" && v > 0) return v * 1000;
  if (typeof v !== "string") return null;
  const m = /^(\d+)(s|m|h)$/.exec(v.trim());
  if (!m) return null;
  return Number(m[1]) * { s: 1000, m: 60_000, h: 3_600_000 }[m[2] as "s" | "m" | "h"];
}

function groupNames(re: RegExp): string[] {
  // Named groups, read from the pattern itself: a match may not exist yet.
  return [...re.source.matchAll(/\(\?<([A-Za-z_]\w*)>/g)].map((m) => m[1]);
}

function checkPlaceholders(
  text: string,
  allowed: (key: string) => boolean,
  where: string,
  errors: string[],
) {
  for (const m of text.matchAll(PLACEHOLDER)) {
    if (!allowed(m[1])) errors.push(`${where}: unknown placeholder {${m[1]}}`);
  }
}

/** Validate one `views` entry. */
export function validateView(raw: unknown, index: number): ViewEntry {
  const errors: string[] = [];
  const data = obj(raw) ?? {};
  const path = str(data.path) ?? "";
  const title = str(data.title) ?? (path.slice(1) || `view ${index + 1}`);
  if (!PATH_RE.test(path)) errors.push(`path must look like /my-view, got "${path}"`);
  else if (RESERVED_PATHS.has(path)) errors.push(`path ${path} is used by argocd-monitor`);
  if (!obj(raw)) errors.push("a view must be a mapping");

  const target = obj(data.target) ?? {};
  let workload: RegExp | undefined;
  let container = /.*/;
  const workloadSrc = str(target.workload);
  if (!workloadSrc) errors.push("target.workload is required");
  else {
    try {
      workload = wholeNameRegex(workloadSrc);
    } catch {
      errors.push(`target.workload is not a valid regex: ${workloadSrc}`);
    }
  }
  if (target.container !== undefined) {
    try {
      container = wholeNameRegex(str(target.container) ?? "");
    } catch {
      errors.push(`target.container is not a valid regex: ${JSON.stringify(target.container)}`);
    }
  }
  const kind = str(target.kind) ?? "StatefulSet";
  if (!TARGET_KINDS.includes(kind)) errors.push(`target.kind must be one of ${TARGET_KINDS.join(", ")}`);
  const groups = workload ? groupNames(workload) : [];
  const basic = (k: string) => k === "name" || groups.includes(k) || k.startsWith("mount:");

  const poll = obj(data.poll) ?? {};
  let pollIntervalMs = POLL_DEFAULT_MS;
  if (poll.interval !== undefined) {
    const ms = parseDuration(poll.interval);
    if (ms === null) errors.push(`poll.interval must look like 5m or 90s, got ${JSON.stringify(poll.interval)}`);
    else pollIntervalMs = Math.max(ms, POLL_FLOOR_MS);
  }

  const sources: ViewSource[] = [];
  const rawSources = Array.isArray(data.sources) ? data.sources : [];
  if (!rawSources.length) errors.push("sources must list at least one source");
  rawSources.forEach((rs, i) => {
    const s = obj(rs) ?? {};
    const name = str(s.name) ?? "";
    const where = `sources[${i}]${name ? ` (${name})` : ""}`;
    if (!NAME_RE.test(name) || name === "argocd") {
      errors.push(`${where}: name must be lower-case letters, digits and dashes, and not "argocd"`);
    } else if (sources.some((o) => o.name === name)) {
      errors.push(`${where}: duplicate name`);
    }
    const parser = (str(s.parser) ?? "json") as ParserName;
    if (!PARSERS.includes(parser)) {
      errors.push(`${where}: parser must be one of ${PARSERS.join(", ")}`);
    }
    const base = { name, parser, rows: s.rows === true };
    if (s.type === "http") {
      const url = str(s.url);
      if (!url) errors.push(`${where}: an http source needs a url`);
      else {
        if (!/^https?:\/\//.test(url)) errors.push(`${where}: url must start with http:// or https://`);
        checkPlaceholders(url, basic, where, errors);
        sources.push({ ...base, type: "http", url });
      }
    } else if (s.type === "exec") {
      const command = str(s.command);
      if (!command) errors.push(`${where}: an exec source needs a command`);
      else {
        checkPlaceholders(command, (k) => basic(k) || k === "git-status", where, errors);
        sources.push({ ...base, type: "exec", command });
      }
    } else {
      errors.push(`${where}: type must be http or exec, got "${String(s.type)}"`);
    }
  });
  if (sources.filter((s) => s.rows).length > 1) {
    errors.push("only one source can have rows: true");
  }

  const columns: ViewColumn[] = [];
  const rawColumns = Array.isArray(data.columns) ? data.columns : [];
  if (!rawColumns.length) errors.push("columns must list at least one column");
  rawColumns.forEach((rc, i) => {
    const c = obj(rc) ?? {};
    const colTitle = str(c.title) ?? "";
    const where = `columns[${i}]${colTitle ? ` (${colTitle})` : ""}`;
    if (!colTitle) errors.push(`${where}: title is required`);
    const value = str(c.value);
    if (value !== undefined) {
      checkPlaceholders(value, (k) => k === "name" || groups.includes(k), where, errors);
      columns.push({ title: colTitle, value });
      return;
    }
    const from = str(c.from) ?? "";
    const field = str(c.field) ?? "";
    const render = (str(c.render) ?? (from === "argocd" && field === "age" ? "date" : "text")) as Renderer;
    if (from === "argocd") {
      if (!(ARGOCD_FIELDS as readonly string[]).includes(field)) {
        errors.push(`${where}: argocd field must be one of ${ARGOCD_FIELDS.join(", ")}`);
      }
    } else if (!rawSources.some((s) => obj(s)?.name === from)) {
      errors.push(`${where}: needs value, or from: argocd or a source name`);
    } else if (!field) {
      errors.push(`${where}: field is required`);
    }
    if (!RENDERERS.includes(render)) {
      errors.push(`${where}: render must be one of ${RENDERERS.join(", ")}`);
    }
    columns.push({ title: colTitle, from, field, render });
  });

  return {
    path,
    title,
    errors,
    view:
      errors.length || !workload
        ? undefined
        : { path, title, target: { workload, kind, container }, pollIntervalMs, sources, columns },
  };
}

/** Validate the whole `views` list; duplicate paths are errors too. */
export function validateViews(raw: unknown): ViewEntry[] {
  const entries = (Array.isArray(raw) ? raw : []).map(validateView);
  entries.forEach((e, i) => {
    if (e.path && entries.findIndex((o) => o.path === e.path) < i) {
      e.errors.push(`path ${e.path} is used by an earlier view`);
      e.view = undefined;
    }
  });
  return entries;
}

/** Fetch and validate the views config. A 404 (images without the endpoint,
 *  or the dev server) means no views. Other failures throw so they are
 *  retried rather than cached. */
export async function getViewsConfig(): Promise<ViewEntry[]> {
  const res = await fetch("/api/views-config");
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(`Failed to fetch views config: ${res.status}`);
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    return [];
  }
  return validateViews(obj(data)?.views);
}
