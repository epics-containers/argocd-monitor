// A view's `http` source: the browser fetches the URL itself, without
// credentials and without any proxy in argocd-monitor, so the target must
// send CORS headers for this site.

export class HttpSourceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "HttpSourceError";
  }
}

/** The response body of `url`. Rejects with an HttpSourceError that says why
 *  (status, CORS or network, timeout), or an AbortError when `signal` fires. */
export async function fetchHttpSource(
  url: string,
  { timeoutMs = 15_000, signal }: { timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<string> {
  signal?.throwIfAborted();
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, timeoutMs);
  const onAbort = () => ctrl.abort();
  signal?.addEventListener("abort", onAbort);
  try {
    // No custom headers, so the request stays CORS-simple (no preflight).
    const res = await fetch(url, { credentials: "omit", signal: ctrl.signal });
    if (!res.ok) throw new HttpSourceError(`HTTP ${res.status} from ${url}`);
    return await res.text();
  } catch (err) {
    if (err instanceof HttpSourceError) throw err;
    if (timedOut) throw new HttpSourceError(`no answer from ${url} within ${timeoutMs / 1000} s`);
    if (signal?.aborted) throw err;
    // fetch hides why a request failed: a missing CORS header and an
    // unreachable host both surface as a TypeError.
    throw new HttpSourceError(`blocked by CORS or unreachable: ${url}`);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}
