import { useEffect, useRef } from "react";
import { useSearchParams } from "react-router";
import { RefreshCw } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/app-table/data-table";
import { columns } from "@/components/app-table/columns";
import { LoadingSpinner } from "@/components/shared/loading-spinner";
import { useApplications } from "@/hooks/use-applications";
import { useBeamlineNamespace } from "@/hooks/use-beamline-namespace";
import { useGroupsConfig } from "@/hooks/use-groups-config";

export function ApplicationsPage() {
  const project = (import.meta.env.VITE_ARGOCD_PROJECT as string) || undefined;
  const { data: applications, isLoading, error, dataUpdatedAt } = useApplications(project);
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const { data: beamlineNamespace } = useBeamlineNamespace();
  const { data: groups } = useGroupsConfig();

  useEffect(() => {
    sessionStorage.setItem("tableFilters", searchParams.toString());
  }, [searchParams]);

  // Auto-set ?ns= once per mount when the user lands without one. Re-mounts
  // (new tab/window) re-fire; clearing the filter in the same mount sticks
  // because the guard latches on first run. A ?group= filter (exclusive with
  // ?ns=) also latches it, so clearing the group doesn't bring ?ns= back.
  const autoNsApplied = useRef(false);
  useEffect(() => {
    if (autoNsApplied.current) return;
    // Checked before the beamline guard so a group seen while /api/beamline
    // is still pending latches too.
    if (searchParams.get("group")) {
      autoNsApplied.current = true;
      return;
    }
    if (!beamlineNamespace) return;
    if (searchParams.get("ns")) return;
    autoNsApplied.current = true;
    const next = new URLSearchParams(searchParams);
    next.set("ns", beamlineNamespace);
    setSearchParams(next, { replace: true });
  }, [beamlineNamespace, searchParams, setSearchParams]);

  if (isLoading) {
    return <LoadingSpinner message="Loading applications..." />;
  }

  if (error) {
    return (
      <div className="py-12 text-center">
        <p className="text-destructive">
          Failed to load applications: {error.message}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-semibold tracking-tight">Applications</h2>
        <div className="flex items-center gap-3">
          {dataUpdatedAt > 0 && (
            <span className="text-xs text-muted-foreground">
              Updated {new Date(dataUpdatedAt).toLocaleTimeString()}
            </span>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              void queryClient.invalidateQueries({ queryKey: ["applications"] })
            }
          >
            <RefreshCw className="mr-1 h-4 w-4" />
            Refresh
          </Button>
        </div>
      </div>
      <DataTable
        columns={columns}
        data={applications ?? []}
        groups={groups}
      />
    </div>
  );
}
