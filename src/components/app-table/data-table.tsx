import { useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import {
  type ColumnDef,
  type SortingState,
  type ColumnFiltersState,
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getSortedRowModel,
  useReactTable,
} from "@tanstack/react-table";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Search } from "lucide-react";
import type { NamespaceGroup } from "@/api/groups-config";

interface DataTableProps<TData, TValue> {
  columns: ColumnDef<TData, TValue>[];
  data: TData[];
  /** Column id to use for the namespace dropdown filter. */
  namespaceColumnId?: string;
  /** Named sets of namespaces for the Group dropdown. Hidden when empty. */
  groups?: NamespaceGroup[];
}

export function DataTable<TData, TValue>({
  columns,
  data,
  namespaceColumnId = "namespace",
  groups = [],
}: DataTableProps<TData, TValue>) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [sorting, setSorting] = useState<SortingState>([]);
  const globalFilter = searchParams.get("q") ?? "";
  const namespaceFilter = searchParams.get("ns") ?? "";
  const groupFilter = searchParams.get("group") ?? "";

  const namespaceOf = useMemo(() => {
    const col = columns.find((c) => "id" in c && c.id === namespaceColumnId);
    if (!col || !("accessorFn" in col) || !col.accessorFn) return null;
    const accessorFn = col.accessorFn;
    return (row: TData) => String(accessorFn(row, 0));
  }, [columns, namespaceColumnId]);

  const namespaces = useMemo(() => {
    if (!namespaceOf) return [];
    return [...new Set(data.map(namespaceOf))].sort();
  }, [data, namespaceOf]);

  // An unknown ?group= (not in the config) is ignored rather than hiding
  // every application behind a filter the dropdown cannot show.
  const activeGroup = groups.find((g) => g.name === groupFilter);
  const rows = useMemo(() => {
    if (!activeGroup || !namespaceOf) return data;
    const members = new Set(activeGroup.namespaces);
    return data.filter((row) => members.has(namespaceOf(row)));
  }, [data, activeGroup, namespaceOf]);

  const columnFilters = useMemo<ColumnFiltersState>(
    () =>
      namespaceFilter
        ? [{ id: namespaceColumnId, value: namespaceFilter }]
        : [],
    [namespaceFilter, namespaceColumnId],
  );

  function updateParams(updates: { q?: string; ns?: string; group?: string }) {
    const next = { q: globalFilter, ns: namespaceFilter, group: groupFilter, ...updates };
    // The namespace and group filters are exclusive: choosing one resets the other.
    if (updates.ns) next.group = "";
    if (updates.group) next.ns = "";
    setSearchParams(
      Object.fromEntries(Object.entries(next).filter(([, v]) => v)),
      { replace: true },
    );
  }

  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data: rows,
    columns,
    state: {
      sorting,
      columnFilters,
      globalFilter,
    },
    onSortingChange: setSorting,
    onGlobalFilterChange: (value: string) => updateParams({ q: value }),
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
  });

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <div className="relative max-w-sm">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search applications..."
            value={globalFilter}
            onChange={(e) => updateParams({ q: e.target.value })}
            className="pl-9"
          />
        </div>
        {groups.length > 0 && (
          <Select
            value={activeGroup ? groupFilter : ""}
            onValueChange={(value) => updateParams({ group: value ?? "" })}
          >
            <SelectTrigger size="default" aria-label="Group">
              <SelectValue placeholder="All groups" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">All groups</SelectItem>
              {groups.map((g) => (
                <SelectItem key={g.name} value={g.name}>
                  {g.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        {namespaces.length > 1 && (
          <Select
            value={namespaceFilter}
            onValueChange={(value) => updateParams({ ns: value ?? "" })}
          >
            <SelectTrigger size="default" aria-label="Namespace">
              <SelectValue placeholder="All namespaces" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">All namespaces</SelectItem>
              {namespaces.map((ns) => (
                <SelectItem key={ns} value={ns}>
                  {ns}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>
      <div className="rounded-md border">
        <Table>
          <TableHeader>
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id}>
                {headerGroup.headers.map((header) => (
                  <TableHead key={header.id}>
                    {header.isPlaceholder
                      ? null
                      : flexRender(
                          header.column.columnDef.header,
                          header.getContext(),
                        )}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {table.getRowModel().rows.length ? (
              table.getRowModel().rows.map((row) => (
                <TableRow key={row.id}>
                  {row.getVisibleCells().map((cell) => (
                    <TableCell key={cell.id}>
                      {flexRender(
                        cell.column.columnDef.cell,
                        cell.getContext(),
                      )}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell
                  colSpan={columns.length}
                  className="h-24 text-center text-muted-foreground"
                >
                  No applications found.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
      <div className="text-sm text-muted-foreground">
        {table.getFilteredRowModel().rows.length} application(s)
      </div>
    </div>
  );
}
