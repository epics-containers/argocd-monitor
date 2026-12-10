import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { NamespaceGroup } from "@/api/groups-config";
import type { NamespaceFilters as Filters } from "@/hooks/use-namespace-filters";

/** The Group and Namespace dropdowns for {@link useNamespaceFilters}. The
 *  Group dropdown ticks any number of groups and stays open while you tick;
 *  "All groups" clears the ticks. The Group dropdown is hidden when no
 *  groups are configured; the Namespace one when there is only one namespace
 *  to choose and none chosen. The filtered namespace stays in the menu even
 *  with no rows, so it can always be cleared. */
// Size each menu to its longest option rather than to the trigger, so long
// group names show in full, but never wider than the screen.
const CONTENT = "w-auto min-w-(--anchor-width) max-w-(--available-width)";

export function NamespaceFilters({
  filters,
  groups = [],
  namespaces,
}: {
  filters: Filters;
  groups?: NamespaceGroup[];
  /** The namespaces of the unfiltered rows. */
  namespaces: string[];
}) {
  const { ns, groups: ticked, update } = filters;
  const options = [...new Set([...namespaces, ...(ns ? [ns] : [])])].sort();
  // "All groups" is the "" item, ticked exactly when no group is.
  const value = ticked.length ? ticked : [""];
  const label =
    ticked.length === 0
      ? "All groups"
      : ticked.length === 1
        ? ticked[0]
        : `${String(ticked.length)} groups`;
  return (
    <>
      {groups.length > 0 && (
        <Select
          multiple
          value={value}
          onValueChange={(next: string[]) =>
            // Choosing "All groups" while groups are ticked clears them.
            update({ groups: next.includes("") && ticked.length ? [] : next.filter(Boolean) })
          }
        >
          <SelectTrigger
            size="default"
            aria-label="Group"
            title={ticked.length > 1 ? ticked.join(", ") : undefined}
            className="max-w-full"
          >
            <SelectValue>{() => label}</SelectValue>
          </SelectTrigger>
          <SelectContent className={CONTENT}>
            <SelectItem value="">All groups</SelectItem>
            {groups.map((g) => (
              <SelectItem key={g.name} value={g.name}>
                {g.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      {(options.length > 1 || ns) && (
        <Select value={ns} onValueChange={(value) => update({ ns: value ?? "" })}>
          <SelectTrigger size="default" aria-label="Namespace" className="max-w-full">
            <SelectValue placeholder="All namespaces" />
          </SelectTrigger>
          <SelectContent className={CONTENT}>
            <SelectItem value="">All namespaces</SelectItem>
            {options.map((n) => (
              <SelectItem key={n} value={n}>
                {n}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </>
  );
}
