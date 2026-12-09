import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { ChevronDown, ChevronRight, RefreshCw, TriangleAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { LoadingSpinner } from "@/components/shared/loading-spinner";
import { useApplications } from "@/hooks/use-applications";
import { useBeamlineNamespace } from "@/hooks/use-beamline-namespace";
import { useViewsConfig } from "@/hooks/use-views-config";
import { useViewPoller } from "@/hooks/use-view-poller";
import type { PollResult } from "@/api/view-poll";
import type { ViewConfig } from "@/api/views-config";
import { badgeTone, buildSubRows, formatCell, type Cell } from "@/lib/view-rows";
import { findTargets, type ViewTarget } from "@/lib/view-targets";
import type { FieldValue } from "@/lib/view-sources";
import { cn } from "@/lib/utils";

const TONES = {
  good: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400",
  warn: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400",
  bad: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400",
  neutral: "",
};

/** Route element for `/:viewPath`: the configured view with that path, or
 *  nothing (as before views existed) when there is none. */
export function ViewRoute() {
  const { viewPath } = useParams<{ viewPath: string }>();
  const { data: entries, isLoading, error } = useViewsConfig();
  if (isLoading) return <LoadingSpinner message="Loading view..." />;
  if (error) {
    return <p className="py-12 text-center text-destructive">Failed to load views: {error.message}</p>;
  }
  const entry = entries?.find((e) => e.path === `/${viewPath}`);
  if (!entry) return null;
  if (!entry.view) {
    return (
      <div className="space-y-4">
        <h2 className="text-2xl font-semibold tracking-tight">{entry.title}</h2>
        <div role="alert" className="rounded-md border border-destructive/50 bg-destructive/10 p-4 text-sm">
          <p className="mb-2 flex items-center gap-2 font-medium text-destructive">
            <TriangleAlert className="h-4 w-4" />
            This view's configuration is invalid
          </p>
          <ul className="list-disc space-y-1 pl-6">
            {entry.errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </div>
      </div>
    );
  }
  return <ViewPage key={entry.path} view={entry.view} />;
}

function CellValue({ cell }: { cell: Cell | null }) {
  if (!cell) return null;
  const text = formatCell(cell.value, cell.render);
  if (!text) return <span className="text-muted-foreground">-</span>;
  if (cell.render === "badge") {
    return (
      <Badge variant="outline" className={TONES[badgeTone(text)]}>
        {text}
      </Badge>
    );
  }
  if (cell.render === "date" || cell.render === "short-sha") {
    return (
      <span className="font-mono text-xs" title={String(cell.value)}>
        {text}
      </span>
    );
  }
  return <span>{text}</span>;
}

function DetailValue({ value }: { value: FieldValue }) {
  if (Array.isArray(value)) {
    return (
      <ul className="font-mono text-xs">
        {value.map((v) => (
          <li key={v}>{v}</li>
        ))}
      </ul>
    );
  }
  return <span className="font-mono text-xs break-all">{String(value)}</span>;
}

function rowProblems(view: ViewConfig, result?: PollResult): string[] {
  if (!result) return [];
  if (result.error) return [`unavailable: ${result.error}`];
  return view.sources
    .filter((s) => result.sources[s.name]?.error)
    .map((s) => `${s.name} unavailable: ${result.sources[s.name].error}`);
}

function TargetRows({
  view,
  target,
  result,
  running,
  rowRef,
  onRefresh,
}: {
  view: ViewConfig;
  target: ViewTarget;
  result?: PollResult;
  running: boolean;
  rowRef: (el: Element | null) => void;
  onRefresh: () => string | null;
}) {
  const [expanded, setExpanded] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const subRows = useMemo(() => buildSubRows(view, target, result), [view, target, result]);
  const problems = rowProblems(view, result);
  const hasDetails = subRows.some((r) => r.details.length > 0);
  const span = view.columns.length + 2;

  return (
    <>
      {subRows.map((sub, i) => (
        <TableRow
          key={i}
          ref={i === 0 ? rowRef : undefined}
          data-testid={i === 0 ? `view-row-${target.workload.name}` : undefined}
          className={cn(i > 0 && "border-t-0")}
        >
          <TableCell className="w-8 align-top">
            {i === 0 && hasDetails && (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={expanded ? "Collapse" : "Expand"}
                onClick={() => setExpanded((e) => !e)}
              >
                {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
              </Button>
            )}
          </TableCell>
          {sub.cells.map((c, j) => (
            <TableCell key={j} className="align-top">
              {i === 0 && j === 0 && c ? (
                <Link
                  to={`/apps/${encodeURIComponent(target.appName)}?appNamespace=${encodeURIComponent(target.appNamespace)}`}
                  className="font-medium hover:underline"
                >
                  {formatCell(c.value, c.render)}
                </Link>
              ) : (
                <CellValue cell={c} />
              )}
            </TableCell>
          ))}
          <TableCell className="w-28 align-top text-right">
            {i === 0 && (
              <span className="inline-flex items-center gap-2">
                <span className="text-xs text-muted-foreground" title={result ? new Date(result.updatedAt).toLocaleString() : undefined}>
                  {result ? new Date(result.updatedAt).toLocaleTimeString() : running ? "" : "waiting"}
                </span>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Refresh ${target.workload.name}`}
                  title={refusal ?? "Refresh"}
                  disabled={running}
                  onClick={() => setRefusal(onRefresh())}
                >
                  <RefreshCw className={cn("h-4 w-4", running && "animate-spin")} />
                </Button>
              </span>
            )}
          </TableCell>
        </TableRow>
      ))}
      {problems.length > 0 && (
        <TableRow className="border-t-0 hover:bg-transparent">
          <TableCell />
          <TableCell colSpan={span - 1} className="pt-0 text-xs text-destructive">
            {problems.map((p) => (
              <div key={p}>{p}</div>
            ))}
          </TableCell>
        </TableRow>
      )}
      {expanded && (
        <TableRow className="bg-muted/30 hover:bg-muted/30">
          <TableCell />
          <TableCell colSpan={span - 1}>
            <div className="space-y-3 py-1">
              {subRows.map((sub, i) =>
                sub.details.length ? (
                  <dl key={i} className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
                    {sub.details.map(([k, v]) => (
                      <Fragment key={k}>
                        <dt className="text-muted-foreground">{k}</dt>
                        <dd>
                          <DetailValue value={v} />
                        </dd>
                      </Fragment>
                    ))}
                  </dl>
                ) : null,
              )}
            </div>
          </TableCell>
        </TableRow>
      )}
    </>
  );
}

export function ViewPage({ view }: { view: ViewConfig }) {
  const project = (import.meta.env.VITE_ARGOCD_PROJECT as string) || undefined;
  const { data: apps, isLoading, error } = useApplications(project);
  const [searchParams, setSearchParams] = useSearchParams();
  const { data: beamlineNamespace } = useBeamlineNamespace();
  const nsFilter = searchParams.get("ns") ?? "";

  const allTargets = useMemo(() => findTargets(view, apps ?? []), [view, apps]);
  const namespaces = useMemo(
    () => [...new Set(allTargets.map((t) => t.destNamespace))].sort(),
    [allTargets],
  );
  const targets = useMemo(
    () => (nsFilter ? allTargets.filter((t) => t.destNamespace === nsFilter) : allTargets),
    [allTargets, nsFilter],
  );
  const { results, running, rowRef, refresh, refreshWait } = useViewPoller(view, targets);

  // Same beamline auto-filter as the applications list: once per mount.
  const autoNsApplied = useRef(false);
  useEffect(() => {
    if (autoNsApplied.current || !beamlineNamespace || searchParams.get("ns")) return;
    autoNsApplied.current = true;
    const next = new URLSearchParams(searchParams);
    next.set("ns", beamlineNamespace);
    setSearchParams(next, { replace: true });
  }, [beamlineNamespace, searchParams, setSearchParams]);

  if (isLoading) return <LoadingSpinner message="Loading applications..." />;
  if (error) {
    return <p className="py-12 text-center text-destructive">Failed to load applications: {error.message}</p>;
  }

  const minutes = Math.round(view.pollIntervalMs / 60_000);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">{view.title}</h2>
          <p className="text-sm text-muted-foreground">
            Rows on screen refresh every {minutes} minute{minutes === 1 ? "" : "s"} while this tab is visible.
          </p>
        </div>
        {namespaces.length > 1 && (
          <Select
            value={nsFilter}
            onValueChange={(value) => {
              const next = new URLSearchParams(searchParams);
              if (value) next.set("ns", value);
              else next.delete("ns");
              setSearchParams(next, { replace: true });
            }}
          >
            <SelectTrigger size="default">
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
            <TableRow>
              <TableHead className="w-8" />
              {view.columns.map((c) => (
                <TableHead key={c.title}>{c.title}</TableHead>
              ))}
              <TableHead className="w-28 text-right">Updated</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {targets.length ? (
              targets.map((t) => (
                <TargetRows
                  key={t.key}
                  view={view}
                  target={t}
                  result={results[t.key]}
                  running={running.has(t.key)}
                  rowRef={rowRef(t.key)}
                  onRefresh={() =>
                    refresh(t.key)
                      ? null
                      : `Refreshed recently: try again in ${Math.ceil(refreshWait(t.key) / 1000)} s`
                  }
                />
              ))
            ) : (
              <TableRow>
                <TableCell colSpan={view.columns.length + 2} className="h-24 text-center text-muted-foreground">
                  No matching workloads.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
      <div className="text-sm text-muted-foreground">{targets.length} workload(s)</div>
    </div>
  );
}
