import { useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import {
  type ColumnDef,
  type SortingState,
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
import { Input } from "@/components/ui/input";
import { Search } from "lucide-react";
import type { NamespaceGroup } from "@/api/groups-config";
import { NamespaceFilters } from "@/components/shared/namespace-filters";
import { useNamespaceFilters } from "@/hooks/use-namespace-filters";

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
  const [searchParams] = useSearchParams();
  const [sorting, setSorting] = useState<SortingState>([]);
  const globalFilter = searchParams.get("q") ?? "";
  const filters = useNamespaceFilters(groups);

  const namespaceOf = useMemo(() => {
    const col = columns.find((c) => "id" in c && c.id === namespaceColumnId);
    if (!col || !("accessorFn" in col) || !col.accessorFn) return null;
    const accessorFn = col.accessorFn;
    return (row: TData) => String(accessorFn(row, 0));
  }, [columns, namespaceColumnId]);

  const namespaces = useMemo(() => {
    if (!namespaceOf) return [];
    return [...new Set(data.map(namespaceOf))];
  }, [data, namespaceOf]);

  const { matches } = filters;
  const rows = useMemo(
    () => (namespaceOf ? data.filter((row) => matches(namespaceOf(row))) : data),
    [data, matches, namespaceOf],
  );

  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data: rows,
    columns,
    state: {
      sorting,
      globalFilter,
    },
    onSortingChange: setSorting,
    onGlobalFilterChange: (value: string) => filters.update({ q: value }),
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
  });

  return (
    <div className="space-y-4">
      <div className="pin-left flex flex-wrap items-center gap-3">
        <div className="relative max-w-sm">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search applications..."
            value={globalFilter}
            onChange={(e) => filters.update({ q: e.target.value })}
            className="pl-9"
          />
        </div>
        <NamespaceFilters
          filters={filters}
          groups={groups}
          namespaces={namespaces}
        />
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
      <div className="pin-left text-sm text-muted-foreground">
        {table.getFilteredRowModel().rows.length} application(s)
      </div>
    </div>
  );
}
