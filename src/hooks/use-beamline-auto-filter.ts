import { useEffect, useRef } from "react";
import { useSearchParams } from "react-router";
import { useBeamlineNamespace } from "@/hooks/use-beamline-namespace";

/** Set `?ns=` to the beamline namespace for the client's IP once per mount,
 *  when the page is opened without one. Re-mounts (new tab/window) re-fire;
 *  clearing the filter in the same mount sticks because the guard latches on
 *  first run. */
export function useBeamlineAutoFilter() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { data: beamlineNamespace } = useBeamlineNamespace();
  const applied = useRef(false);
  useEffect(() => {
    if (applied.current) return;
    if (searchParams.get("ns")) {
      // Opened with a namespace already: never override it in this mount.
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
