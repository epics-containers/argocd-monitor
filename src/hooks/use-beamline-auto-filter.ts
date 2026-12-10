import { useEffect, useRef } from "react";
import { useSearchParams } from "react-router";
import { useBeamlineNamespace } from "@/hooks/use-beamline-namespace";

/** Set `?ns=` to the beamline namespace for the client's IP once per mount,
 *  when the page is opened without one. Re-mounts (new tab/window) re-fire;
 *  clearing the filter in the same mount sticks because the guard latches on
 *  first run. Any ticked `?group=` (exclusive with `?ns=`) also latches it, so
 *  clearing the group doesn't bring `?ns=` back. */
export function useBeamlineAutoFilter() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { data: beamlineNamespace } = useBeamlineNamespace();
  const applied = useRef(false);
  useEffect(() => {
    if (applied.current) return;
    // Checked before the beamline guard so a filter seen while /api/beamline
    // is still pending latches too.
    if (searchParams.get("group") || searchParams.get("ns")) {
      // Opened with a filter already: never override it in this mount.
      applied.current = true;
      return;
    }
    if (!beamlineNamespace) return;
    applied.current = true;
    const next = new URLSearchParams(searchParams);
    next.set("ns", beamlineNamespace);
    setSearchParams(next, { replace: true });
  }, [beamlineNamespace, searchParams, setSearchParams]);
}
