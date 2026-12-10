import { useCallback, useMemo } from "react";
import { useSearchParams } from "react-router";
import type { NamespaceGroup } from "@/api/groups-config";

export interface FilterUpdates {
  q?: string;
  ns?: string;
  groups?: string[];
}

export interface NamespaceFilters {
  /** The `?ns=` filter, or "". */
  ns: string;
  /** The ticked groups, one repeated `?group=` param each, in config
   *  order. Unknown names are dropped rather than hiding every row behind a filter
   *  the dropdown cannot show. */
  groups: string[];
  /** Whether a row in this namespace passes the namespace and group filters.
   *  The groups are a union: a namespace in any ticked group passes. */
  matches: (namespace: string) => boolean;
  /** Set or clear (with "" or []) URL params, keeping the others. The
   *  namespace and group filters are exclusive: choosing one resets the
   *  other. */
  update: (updates: FilterUpdates) => void;
}

/** The namespace (`?ns=`) and Group (`?group=`, repeatable) filters, kept in
 *  the URL and shared by the applications list and the views pages. */
export function useNamespaceFilters(groups: NamespaceGroup[] = []): NamespaceFilters {
  const [searchParams, setSearchParams] = useSearchParams();
  const ns = searchParams.get("ns") ?? "";
  // A string, not getAll()'s new array, so it is a stable memo key.
  const groupParams = searchParams.getAll("group").join("\n");

  const active = useMemo(() => {
    const names = new Set(groupParams.split("\n"));
    return groups.filter((g) => names.has(g.name));
  }, [groups, groupParams]);

  const matches = useMemo(() => {
    const members = active.length ? new Set(active.flatMap((g) => g.namespaces)) : null;
    return (namespace: string) =>
      (!ns || namespace === ns) && (!members || members.has(namespace));
  }, [ns, active]);

  const update = useCallback(
    (updates: FilterUpdates) => {
      const { groups: ticked, ...params } = updates;
      const names = updates.ns ? [] : ticked;
      const next = new URLSearchParams(searchParams);
      if (names?.length) params.ns = "";
      for (const [key, value] of Object.entries(params)) {
        if (value) next.set(key, value);
        else next.delete(key);
      }
      if (names) {
        next.delete("group");
        for (const name of names) next.append("group", name);
      }
      setSearchParams(next, { replace: true });
    },
    [searchParams, setSearchParams],
  );

  return { ns, groups: active.map((g) => g.name), matches, update };
}
