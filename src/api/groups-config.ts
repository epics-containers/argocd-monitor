/** A named set of namespaces for the Group filter on the applications list,
 *  served by nginx at /api/groups-config (rendered from the Helm chart's
 *  `groups` value). */
export interface NamespaceGroup {
  name: string;
  namespaces: string[];
}

/** Fetch the configured groups, in config order. A 404 (images without the
 *  endpoint) or a malformed body resolves to no groups and malformed entries
 *  are dropped, so the Group filter stays hidden rather than crashing. Other
 *  HTTP and network errors throw, so a transient failure isn't cached. */
export async function getGroupsConfig(): Promise<NamespaceGroup[]> {
  const res = await fetch("/api/groups-config");
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(`Failed to fetch groups config: ${res.status}`);
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    return [];
  }
  const groups = (data as { groups?: unknown } | null)?.groups;
  if (!Array.isArray(groups)) return [];
  const result: NamespaceGroup[] = [];
  for (const g of groups as { name?: unknown; namespaces?: unknown }[]) {
    if (typeof g?.name !== "string" || !g.name || !Array.isArray(g.namespaces)) continue;
    result.push({
      name: g.name,
      namespaces: g.namespaces.filter((n): n is string => typeof n === "string"),
    });
  }
  return result;
}
