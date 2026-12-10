import { useCallback, useMemo } from "react";
import { useSearchParams } from "react-router";
import type { NamespaceGroup } from "@/api/groups-config";

export interface NamespaceFilters {
  /** The `?ns=` filter, or "". */
  ns: string;
  /** The `?group=` filter if it names a configured group, else "". An unknown
   *  group is ignored rather than hiding every row behind a filter the
   *  dropdown cannot show. */
  group: string;
  /** Whether a row in this namespace passes the namespace and group filters. */
  matches: (namespace: string) => boolean;
  /** Set or clear (with "") URL params, keeping the others. The namespace and
   *  group filters are exclusive: choosing one resets the other. */
  update: (updates: { q?: string; ns?: string; group?: string }) => void;
}

/** The namespace (`?ns=`) and Group (`?group=`) filters, kept in the URL and
 *  shared by the applications list and the views pages. */
export function useNamespaceFilters(groups: NamespaceGroup[] = []): NamespaceFilters {
  const [searchParams, setSearchParams] = useSearchParams();
  const ns = searchParams.get("ns") ?? "";
  const activeGroup = groups.find((g) => g.name === searchParams.get("group"));

  const matches = useMemo(() => {
    const members = activeGroup ? new Set(activeGroup.namespaces) : null;
    return (namespace: string) =>
      (!ns || namespace === ns) && (!members || members.has(namespace));
  }, [ns, activeGroup]);

  const update = useCallback(
    (updates: { q?: string; ns?: string; group?: string }) => {
      const all = { ...updates };
      if (updates.ns) all.group = "";
      if (updates.group) all.ns = "";
      const next = new URLSearchParams(searchParams);
      for (const [key, value] of Object.entries(all)) {
        if (value) next.set(key, value);
        else next.delete(key);
      }
      setSearchParams(next, { replace: true });
    },
    [searchParams, setSearchParams],
  );

  return { ns, group: activeGroup?.name ?? "", matches, update };
}
