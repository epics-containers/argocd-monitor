# API and Authentication

This page explains how the app talks to the ArgoCD API: how it
authenticates, fetches and caches data, and streams logs. Code is referred
to by function name; the authentication code is in `src/lib/auth-token.ts`
and `src/api/argocd-client.ts`.

```{contents}
:local:
:depth: 2
```

## Auth modes

The app runs in one of three auth modes: `manual`, `oauth2-proxy` or
`anonymous`. {doc}`architecture` describes what each means for a
deployment; this section covers how the client decides and behaves.

### Choosing the mode

`fetchAuthMode()` runs once, when `AuthGate` mounts, and fetches
`/api/auth-mode`. The Helm chart's nginx answers it with the configured
mode. The result is cached in a module-level variable that components
subscribe to with `useSyncExternalStore`.

- The cache is set to `manual` **before** the request is made, so `manual`
  is the default whenever the response is unusable: a network error, a 404
  or 5xx, or a body with an unknown mode. This covers the bare Docker image
  and the Vite dev server, where `/api/auth-mode` is proxied to ArgoCD,
  which has no such endpoint.
- A **401 or 403** response is taken to mean `oauth2-proxy`: the request
  was stopped by oauth2-proxy because the user has no session yet. Treating
  it as oauth2-proxy mode avoids flashing the token dialog just before the
  proxy redirects the browser to sign in.

Until the mode is known, `AuthGate` shows no dialog. Once it is known,
the token dialog opens only in `manual` mode when no auth token is stored.

### Manual mode

The user pastes tokens into the token dialog, as described under
[Token lifecycle](#auth-token-lifecycle). A 401 from ArgoCD triggers a token
refresh, and if that fails the dialog reappears.

### oauth2-proxy mode

oauth2-proxy owns the session, so the app stores no tokens and never shows
the dialog. When an ArgoCD call fails because the session has expired,
`argocdFetch` and `argocdFetchStream` call `redirectToLogin()`, which sends
the browser to `/oauth2/sign_in?rd=<current path>`. Two signs of an expired
session trigger this:

- a 401 response, or
- a response that was redirected (`response.redirected`), which happens
  when oauth2-proxy answers with a redirect to the identity provider and
  `fetch` follows it.

While the redirect is under way, the calling function returns a promise
that never settles, so no error flashes on screen. `redirectToLogin()`
guards against loops: if it has already redirected within the last 30
seconds it does nothing and returns `false`. On the 401 path the caller
then throws an ordinary 401 error. On the redirected path the caller
carries on with the response it has, which is the identity provider's
HTML sign-in page: `argocdFetch` then fails to parse it as JSON, and
`argocdFetchStream` returns the page as the stream body.

ArgoCD's `/api/v1/session/userinfo` does not identify users who
authenticate with a bearer token, so in this mode `getUserInfo()` reads
`/api/oauth2/userinfo` instead. nginx builds that response from the user
name and email headers that oauth2-proxy adds to each request. Logging out
navigates to `/oauth2/sign_out`, which ends the oauth2-proxy session.

### Anonymous mode

The app sends no credentials and relies on ArgoCD's anonymous access. 401
handling is skipped entirely: there is no refresh, no redirect and no
dialog, and a 401 or 403 surfaces as an ordinary error on the action that
caused it.

(auth-token-lifecycle)=
## Token lifecycle

In manual mode, authentication starts when a user runs
`argocd login <host> --sso` on their workstation and copies the
`auth-token` and (optionally) `refresh-token` from
`~/.config/argocd/config` into the app's login dialog.

When the user submits the `TokenDialog`, `saveTokens()` writes both values
to localStorage **and** sets them as the `argocd.token` and
`argocd.token.refresh` cookies. This dual storage is intentional:
localStorage is the durable source of truth, while the cookies are what
reaches ArgoCD, because `argocdFetch` uses `credentials: "include"` and
nginx forwards the `Cookie` header.

`argocd-client.ts` calls `applyStoredTokens()` when the module is first
imported, re-creating the cookies from localStorage in case the browser
has dropped them between sessions.

### Cookie security flags

Cookies are set with `SameSite=Strict` to prevent CSRF, and with `Secure`
when the page is served over HTTPS. The `Secure` flag is conditional
because the dev server runs over plain HTTP.

### Handling 401s: the singleton refresh promise

When an API call returns a 401 in manual mode, the client tries to refresh
the auth token before giving up. The difficulty is concurrency: if several
requests are in flight and all receive 401s at once, the app must not fire
several refresh requests in parallel.

The solution is a module-level singleton promise. The first 401 to call
`tryRefreshToken()` creates the promise and stores it in `refreshPromise`.
Any 401 that arrives while that refresh is still running receives the
**same** promise, so all callers wait on one network request
(`POST /api/v1/session` with the refresh token). A `finally` block clears
`refreshPromise` once the attempt settles, so a later 401 can try again.

If the refresh succeeds, `saveTokens()` stores the new auth token and the
original request is retried. If it fails, or the retry still returns 401,
the client calls `onAuthFailure()`.

### Asymmetric token clearing on failure

`onAuthFailure()` clears only the auth token and its cookie. The refresh
token is deliberately kept. The `TokenDialog` reappears, because the auth
token snapshot becomes false, with the refresh-token field still filled
in, so the user only needs to paste a new auth token.

By contrast, `clearStoredToken()` removes **both** tokens. It is used for
an explicit logout in manual mode.

### The AuthGate pattern

`AuthGate` (in `src/App.tsx`) wraps all routes. It subscribes to the token
store and the auth-mode store with `useSyncExternalStore`, and opens the
`TokenDialog` as a modal when the mode is `manual` and no auth token is
stored.

The routes are still rendered behind the dialog; `AuthGate` does not
unmount them. If a token expires mid-session, the dialog appears, the user
pastes a new token, and the app carries on with its state intact. After a
successful submission, the `onTokenSubmit` callback invalidates every
React Query cache entry, so all active queries refetch with the new
credentials.

### Why useAuth disables refetchOnWindowFocus

The `useAuth` hook fetches the current user (`getUserInfo()`) to show the
user name in the header. It sets `refetchOnWindowFocus: false`, overriding
the app-wide default of `true` set on the `QueryClient`.

Without this override, every return to the browser tab would fire a
userinfo request. With an expired token that request returns a 401, which
leads to `onAuthFailure()` and pops the login dialog just because the user
switched windows.

## Data fetching with React Query

All ArgoCD API calls go through `argocdFetch<T>` (JSON) and
`argocdFetchStream` (streaming) in `src/api/argocd-client.ts`. Both share
the auth handling described above. Calls to the local nginx endpoints
(`/api/auth-mode`, `/api/oauth2/userinfo`, `/api/client-ip`,
`/api/beamline`, `/api/groups-config`, `/api/observability-config`) use
plain `fetch`, because
they are not ArgoCD calls and need none of that handling.

### Query keys

React Query identifies cached data by **query keys**. The first element of
each key names the kind of data:

| Hook | Query key | Data |
|---|---|---|
| `useApplications` | `["applications", project]` | All Applications, optionally filtered by project |
| `useApplication` | `["application", name, appNamespace]` | One Application |
| `useResourceTree` | `["resourceTree", appName, appNamespace]` | The Kubernetes resources owned by one Application |
| `useStoppableWorkload` | `["stoppable", appName, appNamespace]` | The workload Stop/Start acts on, or null |
| `usePodManifests` | `["pod-manifest", appName, appNamespace, podNamespace, podName, podUid]` | One pod's full manifest, one query per pod |
| `useAuth` | `["auth", "userinfo", authMode]` | The signed-in user |
| `useBeamlineNamespace` | `["beamline-namespace"]` | The namespace for the auto-filter |
| `useClientIp` | `["client-ip"]` | The client IP shown in the header |
| `useGroupsConfig` | `["groups-config"]` | The namespace groups for the Group menu |
| `useObservabilityConfig` | `["observability-config"]` | Grafana and Graylog link settings |

React Query matches keys by prefix, so invalidating `["applications"]`
marks every project-filtered variant stale and refetches the ones in use,
and invalidating `["application", name]` does the same for that
Application in every namespace.

The last four, and the pod manifests, never go stale (`staleTime:
Infinity`): they cannot change while the page is open, or (for pod
manifests) are fixed for the life of the pod, whose UID is in the key.

### Polling

Three hooks poll so the UI stays current without manual refreshes:

- **`useApplications`** refetches every `VITE_REFRESH_INTERVAL`
  milliseconds (default 30 000, fixed at build time) and treats data as
  stale after 10 seconds.
- **`useApplication`** and **`useResourceTree`** refetch every 15 seconds.
  On the Application detail page they switch to every 2 seconds while a
  Stop or Start is in progress and while it settles, so the pod list and
  sync status catch up without a manual refresh.

React Query also refetches stale queries when the window regains focus,
except where a hook turns that off.

### Mutation invalidation

After a mutation, the hook invalidates the cached data the change affects,
so every view refetches it:

- **`useRestartPod`** (one pod) and **`useRestartAllPods`** (every pod of
  an Application) invalidate `["resourceTree", appName]`,
  `["application", appName]` and `["applications"]`. `useRestartPod` does
  this on success. `useRestartAllPods` deletes the pods in parallel, reports
  any that failed, and invalidates when it settles, whether or not every
  delete succeeded, because some pods may have restarted anyway.
- **`useSetEnabled`** (Stop and Start) invalidates the parent Application,
  the service's Application, the service's resource tree, and
  `["applications"]`.

## Streaming logs

Log streaming bypasses React Query, because a log is an append-only
stream, not a cacheable query result.

### The transport

`argocdFetchStream` returns the raw `ReadableStream<Uint8Array>` of the
response body. It handles 401s in the same way as `argocdFetch`.

### The async generator

`streamLogs` (in `src/api/logs.ts`) wraps the stream in an **async
generator**. It decodes chunks into a text buffer, splits it on newlines,
and yields one `LogEntry` per line. ArgoCD sends each line as a JSON
object whose `result` field is the entry. A line that is not valid JSON is
yielded as an entry containing just the raw text, so nothing is silently
lost. This design:

- lets the consumer use a simple `for await...of` loop;
- keeps a partial line that spans two chunks in the buffer until the rest
  arrives;
- releases the stream reader in a `finally` block, so the connection is
  cleaned up however the loop exits.

### The React hook

`useLogs` (in `src/hooks/use-logs.ts`) manages the stream's lifecycle:

- **Start and stop.** `start` aborts any running stream, clears the lines,
  and opens a new stream with a fresh `AbortController`. `stop` aborts the
  controller, flushes lines not yet shown, and marks the stream as stopped.
  The lines already received stay on screen.
- **Appending lines.** Entries are collected in a ref and flushed into
  state once per animation frame, so a burst of lines costs one render
  rather than one per line.
- **Bounded buffer.** The viewer keeps the most recent `MAX_LINES` (10 000)
  lines and discards older ones, so a long follow of a chatty pod cannot
  grow without limit. This applies even when "All lines" is selected in the
  tail control.
- **Auto-reconnect.** When follow mode is on and the stream fails, the hook
  retries up to `MAX_RETRIES` (3) times, 2 seconds apart. Any entry
  received resets the count, so only consecutive failures count.
- **Resume, not replay.** The hook remembers the timestamp of the last
  entry. A reconnect asks for logs since that second (as a relative
  `sinceSeconds`, with slack for clock skew) and no `tailLines`, so nothing
  logged during the outage is missed. Kubernetes resumes only to the
  second, so the hook also remembers the entries it already holds from
  that second and drops the replayed copies, along with anything older
  than the resume point.

### Cancellation

Log streams are the only requests the app cancels. `useLogs` keeps its
`AbortController` in a ref; calling `stop()`, restarting, or unmounting the
page aborts it. The abort propagates through `argocdFetchStream` into
`fetch`, the generator's `reader.read()` rejects with an `AbortError`, and
the hook ignores that error. Leaving the logs page therefore closes the
long-lived connection to ArgoCD.

Ordinary queries are not cancelled: the query functions do not pass React
Query's `AbortSignal` to `fetch`, so a request that is in flight when its
component unmounts runs to completion and its result is cached.
