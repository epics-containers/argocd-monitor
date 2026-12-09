/** Runtime observability link configuration served by nginx at
 *  /api/observability-config (rendered from the Helm chart's `grafana` and
 *  `graylog` values). Each feature is enabled independently. */
export interface ObservabilityConfig {
  grafana: GrafanaConfig;
  graylog: GraylogConfig;
}

export interface GrafanaConfig {
  enabled: boolean;
  /** Optional regex with one capture group applied to the cluster key
   *  (destination.name, falling back to destination.server); group 1 becomes
   *  `{cluster}`. Empty = use the cluster key verbatim. */
  clusterPattern?: string;
  /** Grafana base URL with `{cluster}` replaced by the captured cluster name. */
  urlTemplate?: string;
  /** Cluster name (or raw cluster key) → Grafana base URL.
   *  An empty string disables Grafana links for that cluster. */
  overrides?: Record<string, string>;
  /** Prometheus datasource UID used by Explore links. */
  datasourceUid?: string;
  /** node-exporter `instance` for Node hardware links; `{hostIP}` and `{node}`
   *  are replaced. Empty = `{hostIP}:9100`. */
  nodeInstanceTemplate?: string;
  /** Show the app-wide Explore links. Off by default: Grafana's Viewer role
   *  cannot open Explore, and is redirected to the home page. */
  exploreLinks?: boolean;
}

/** A single global Graylog server shared by every cluster. */
export interface GraylogConfig {
  enabled: boolean;
  /** Graylog search URL with `{query}` replaced by the URL-encoded Lucene query. */
  urlTemplate?: string;
  /** Graylog message field holding the pod name. */
  podField?: string;
  /** Replacement queries for matching workloads, first match wins. */
  queryOverrides?: GraylogQueryOverride[];
}

/** Replaces the default Graylog query of the workloads (and bare pods) whose
 *  name matches `match`. */
export interface GraylogQueryOverride {
  /** JavaScript regex that must match the whole workload or bare-pod name. */
  match: string;
  /** Lucene query. `{podQuery}` is replaced with the default pod-name query,
   *  `{name}` with the workload (or bare pod) name and `{<group>}` with each
   *  named capture group of `match`. */
  query: string;
}

const DISABLED: ObservabilityConfig = {
  grafana: { enabled: false },
  graylog: { enabled: false },
};

const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);

const obj = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

function parseGrafana(v: unknown): GrafanaConfig {
  const data = obj(v);
  if (!data || data.enabled !== true) return { enabled: false };
  const overrides: Record<string, string> = {};
  for (const [k, o] of Object.entries(obj(data.overrides) ?? {})) {
    if (typeof o === "string") overrides[k] = o;
  }
  return {
    enabled: true,
    clusterPattern: str(data.clusterPattern),
    urlTemplate: str(data.urlTemplate),
    overrides,
    datasourceUid: str(data.datasourceUid),
    nodeInstanceTemplate: str(data.nodeInstanceTemplate),
    exploreLinks: data.exploreLinks === true,
  };
}

function parseGraylog(v: unknown): GraylogConfig {
  const data = obj(v);
  if (!data || data.enabled !== true) return { enabled: false };
  const queryOverrides: GraylogQueryOverride[] = [];
  for (const o of Array.isArray(data.queryOverrides) ? data.queryOverrides : []) {
    const match = str(obj(o)?.match);
    const query = str(obj(o)?.query);
    if (match && query) queryOverrides.push({ match, query });
  }
  return {
    enabled: true,
    urlTemplate: str(data.urlTemplate),
    podField: str(data.podField),
    queryOverrides: queryOverrides.length ? queryOverrides : undefined,
  };
}

/** Fetch the observability link config. A 404 (images without the endpoint)
 *  or a malformed body resolves to disabled and mistyped fields are dropped,
 *  so the feature stays hidden rather than crashing. Other HTTP and network
 *  errors throw, so a transient failure isn't cached and the next mount
 *  retries. */
export async function getObservabilityConfig(): Promise<ObservabilityConfig> {
  const res = await fetch("/api/observability-config");
  if (res.status === 404) return DISABLED;
  if (!res.ok) throw new Error(`Failed to fetch observability config: ${res.status}`);
  try {
    const data = obj(await res.json());
    if (!data) return DISABLED;
    return { grafana: parseGrafana(data.grafana), graylog: parseGraylog(data.graylog) };
  } catch {
    return DISABLED;
  }
}
