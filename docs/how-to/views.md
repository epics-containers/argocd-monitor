# Add a view

A view is an extra page, with a link in the header, that lists the pods of
the workloads matching a pattern and shows data read from each pod. The
view's path, which pods it shows, where its data comes from and its columns
are all set in the Helm chart's `views` value. No code changes are needed.

{doc}`/reference/view-config` lists every setting. This page walks through
writing one, using the `/blueapi` view that DLS runs as the example: every
beamline's blueapi, and the git state of the repos in its scratch area.

The chart default is `views: []`, which adds no pages and leaves argocd-monitor
exactly as it was.

## Choose where the data comes from

Each view reads one or more **sources** per pod. There are two types.

### `http` sources (preferred)

The browser fetches a URL, built from the pod's placeholders, for example
`https://{beamline}-blueapi.example.com/api/scratch_status`. This is the
preferred way: it is cheap for the target service, needs no pod exec, and is
the same for everyone.

- The request is made **by the browser, directly** to the service, without
  cookies or credentials. argocd-monitor does not proxy it.
- So the endpoint must be readable without signing in, and must send CORS
  headers (`Access-Control-Allow-Origin`) that allow argocd-monitor's address.
  If it does not, the row's source cells stay empty (see Troubleshooting
  below); the browser's developer console shows whether CORS or the network
  was the cause.
- The response is parsed with one of the built-in parsers, normally `json`.

### `exec` sources (fallback)

When a service has no such endpoint yet, an `exec` source runs a fixed command
in the pod's container through ArgoCD's pod terminal, the same as the
**Terminal** tab in the ArgoCD UI, and parses what it prints.

- The command comes only from the Helm values. The page never builds or
  edits a command, and nothing a user types is sent to a pod.
- It runs as the signed-in user, so it works only where that user's ArgoCD
  role allows `exec` and ArgoCD has the terminal turned on; see
  {doc}`argocd-rbac`. Where it is not allowed, the row's source cells stay
  empty (see Troubleshooting below).
- argocd-monitor wraps the command: it sets `GIT_OPTIONAL_LOCKS=0`, prints
  markers around each source's output and ends the session with `exit`.
  All of a view's exec sources for one pod run in one terminal session per
  poll.
- Every poll is a pod exec, recorded in the audit logs (see
  [Load and auditing](#load-and-auditing)).

Never put secrets in a view's URLs or commands. The views config is served to
every browser that opens argocd-monitor, and exec commands are visible to
anyone who can list processes in the pod.

Use `exec` only until the service can serve the data itself, then switch
the source to `http`. That needs only a values change, not a new
argocd-monitor release.

## Write the view

The blueapi view lives in `scripts/views/blueapi.yaml`:

```{literalinclude} ../../scripts/views/blueapi.yaml
:language: yaml
```

Taking it a part at a time:

- **`path` and `title`**: the page is at `/blueapi`, and the header link
  says `blueapi`.
- **`target`** picks the rows. Every workload of kind `StatefulSet`, in any
  Application the user can see, whose whole name matches
  `(?<beamline>.*)-blueapi`, becomes a row. The named group `beamline` becomes
  the `{beamline}` placeholder (`i15-1` for `i15-1-blueapi`). The view reads
  the workload's first pod, and the container whose name matches `blueapi`.
- **`sources`**: one `exec` source called `repos`. `{mount:scratch}` is
  replaced with the mount path of the container's first volume mount whose
  name contains `scratch`, read from the live pod (`/workspace` on most
  beamlines, `/workspaces` on some). `{git-status}` is a built-in read-only
  snippet that prints the git state of the repo in `$r`; the `git-status`
  parser reads it. `rows: true` makes each repo a sub-row of the pod's row.
- **`columns`**: `Beamline` is a template; `Version`, `Pod` and `Restarts`
  come from ArgoCD (`from: argocd`); the rest are fields of each `repos`
  record. Clicking the arrow at the start of a row shows the fields no column
  shows, here the changed and untracked files, the commit subject and the
  remote.

Once blueapi serves its scratch git state as JSON, the source becomes:

```yaml
    sources:
      - name: repos
        type: http
        url: "https://{beamline}-blueapi.diamond.ac.uk/api/v1/scratch_status"
        parser: json
        rows: true
```

The columns stay the same as long as the JSON uses the same field names.

## Deploy it

Pass the file to Helm with `-f`, as the other values files:

```bash
helm upgrade --install argocd-monitor oci://ghcr.io/epics-containers/charts/argocd-monitor \
  -f scripts/views/blueapi.yaml ...
```

argocd-monitor checks the view when the page loads. If anything is wrong, for
example an unknown source type or a column naming a source that does not
exist, the view's page shows a banner listing the problems. Other views and
pages keep working.

To try a view with `just dev`, convert it to JSON (`{"views": [...]}`) and set
`DEV_VIEWS_JSON` to the file's path. The dev server proxies the pod terminal
to ArgoCD.

## Troubleshooting

When a row's source cells stay empty, the view could not read them: the
workload has no pod, its pod is not running and ready, or the source failed.
The page shows no error text; click the workload's name to see its pod in
argocd-monitor, or check the application in ArgoCD. argocd-monitor does not
open a terminal or send a request to a pod that is not running and ready, so
the ArgoCD columns (status, restarts) still show while it crash-loops.

When the pod is running and ready but the cells stay empty for an exec source,
ArgoCD may have refused the pod terminal: the WebSocket was closed before it
opened. Check, in order:

- **ArgoCD**: `exec.enabled` in `argocd-cm`, and the user's `exec, create`
  permission ({doc}`argocd-rbac`).
- **argocd-monitor's nginx**: it answers `403` to `/terminal` when the
  browser's `Origin` does not match the `Host` it received, and the browser
  reports that the same way. If the ArgoCD UI's **Terminal** tab works for the
  same user and pod but the view does not, check that the ingress and
  oauth2-proxy pass the original `Host` header through, and look for `403`s
  on `/terminal` in the nginx log.

(load-and-auditing)=
## Load and auditing

Polling limits are fixed in the code, so no config mistake can flood the pods:

- each row is polled every `poll.interval` (5 minutes by default), and never
  more often than every 2 minutes;
- only rows on screen are polled, and nothing is polled while the browser tab
  is hidden;
- at most 4 terminal sessions, 8 HTTP requests and 8 ArgoCD API calls run at
  once from one tab;
- the refresh button of a row works at most once every 30 seconds.

Each open tab still polls on its own. With an `exec` source, every poll from
every tab is a pod exec. ArgoCD runs the exec with its own credentials, so the
Kubernetes audit log most likely attributes it to the `argocd-server` service
account, not to the person. ArgoCD's server logs record which user opened
each terminal session. Tell whoever watches those logs before deploying an
exec view.
