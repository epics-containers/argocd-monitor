# View config

The settings of one entry of the Helm chart's `views` list. Each entry adds a
page; {doc}`/how-to/views` explains how to write one.

The chart serves the list to the browser at `GET /api/views-config`, and the
browser checks it. An entry with errors still gets its page, which lists the
errors instead of the table.

## View

| Key | Required | Meaning |
|---|---|---|
| `path` | Yes | The page's address, one segment such as `/blueapi`: lower-case letters, digits and `-`. It must not be another view's path, or one argocd-monitor uses: `/apps`, `/api`, `/auth`, `/login`, `/terminal`, `/healthz` or `/oauth2`. |
| `title` | No | The page heading and header link text. Defaults to the path without `/`. |
| `target.workload` | Yes | JavaScript regex that must match the whole workload name. Its named groups (`(?<beamline>...)`) become placeholders. |
| `target.kind` | No | Workload kind: `StatefulSet` (the default), `Deployment` or `DaemonSet`. |
| `target.container` | No | JavaScript regex that must match the whole container name. The first matching container of the pod is used. Defaults to the first container. |
| `poll.interval` | No | How often each row is read: `90s`, `5m`, `1h` or a number of seconds. Defaults to `5m`. Anything under 2 minutes counts as 2 minutes. |
| `sources` | Yes | Where the data comes from; see [Sources](#view-sources). At least one. |
| `columns` | Yes | The table columns; see [Columns](#view-columns). At least one. |

Each workload of `target.kind` that an Application the user can see manages,
and whose name matches `target.workload`, is a row. The row reads the
workload's first pod (by name) in ArgoCD's resource tree. The page's
namespace and Group menus (`?ns=` and `?group=`) filter by the Application's
destination namespace, as on the applications list, including the beamline
auto-filter; see {doc}`/how-to/namespace-groups`.

(view-sources)=
## Sources

| Key | Required | Meaning |
|---|---|---|
| `name` | Yes | Lower-case letters, digits and `-`, unique in the view, not `argocd`. Columns name it in `from`. |
| `type` | Yes | `http` (preferred) or `exec`. |
| `url` | `http` | The URL the browser fetches, with placeholders. Must start with `http://` or `https://`. |
| `command` | `exec` | The command run in the container's shell, with placeholders. |
| `parser` | No | How the output becomes records: `json` (default), `kv`, `lines` or `git-status`. |
| `rows` | No | `true` makes each record a sub-row of the pod's row. At most one source per view. Without it, columns use the source's first record. |

An `http` source is fetched by the browser, without credentials, with a
15 second timeout. The server must allow argocd-monitor's address with CORS
headers.

An `exec` source runs through ArgoCD's pod terminal as the signed-in user,
only in a running pod found under a matching workload, with a 30 second
timeout for the whole session. argocd-monitor adds `unset HISTFILE`,
`GIT_OPTIONAL_LOCKS=0`, the markers around each source's output, and `exit`.

### Placeholders

| Placeholder | Value |
|---|---|
| `{name}` | The workload name. |
| `{<group>}` | Each named group of `target.workload`. |
| `{mount:<text>}` | The `mountPath` of the container's first volume mount whose name contains `<text>`, from the live pod. |
| `{git-status}` | `exec` only: the built-in git snippet; see below. |

Placeholder values must be plain: letters, digits, `_`, `.` and `-`, plus `/`
for mount paths. If a placeholder of a source cannot be filled for a pod, or
its value is anything else, nothing is run and that source's cells stay
empty for the row. A shell variable
written `${var}` looks like a placeholder; write `$var` instead.

### Parsers

| Parser | Records |
|---|---|
| `json` | The output is a JSON object (one record) or an array of objects (one record each). Nested values are shown as JSON text, lists of strings as lists. |
| `kv` | One record from the `key=value` lines; other lines are ignored. |
| `lines` | One record per non-empty line, with the line in `value`. |
| `git-status` | One record per repo printed by the `{git-status}` snippet. |

`{git-status}` prints the state of the git repo in the shell variable `$r`,
which must end in `/`, and skips directories that are not repos. Use it in a
loop such as `for r in {mount:scratch}/*/; do {git-status}; done`. It only
reads: it passes `safe.directory` and `core.fsmonitor=false` on the command
line instead of changing git config, and makes no network calls, so `behind` counts against the pod's last
fetch. Its records have these fields:

| Field | Value |
|---|---|
| `name`, `path` | The repo directory's name and path. |
| `branch` | The branch, or `detached at <sha>`. |
| `detached` | `true` for a detached HEAD. |
| `commit`, `commitDate`, `subject` | The HEAD commit. |
| `upstream`, `ahead`, `behind` | The upstream branch and the counts against it. |
| `aheadBehind` | `+<ahead> -<behind>`, `no upstream`, or `upstream gone` when the upstream branch no longer exists. |
| `state` | `clean`, `dirty` (tracked files changed) or `error` (git could not read the repo). |
| `dirty` | `true` when tracked files changed. |
| `changed`, `untracked` | Lists of file paths. |
| `remote` | The `origin` URL, without any `user:password@`. |
| `errors` | Messages git printed, such as `detected dubious ownership`. |

(view-columns)=
## Columns

Each column has a `title` and one of:

- `value`: a template over `{name}` and the `target.workload` groups;
- `from: argocd` and a `field` read from the pod: `status` (the container's
  waiting or terminated reason, else the pod phase), `health`, `restarts`,
  `image`, `image.tag`, `node` or `age`;
- `from: <source name>` and a `field` of that source's records.

`render` sets how the value is shown:

| Renderer | Shows |
|---|---|
| `text` | The value as text (the default, except for the argocd `age` field, which defaults to `date`). Lists are joined with commas. |
| `badge` | A coloured badge. `true`/`false` show as `yes`/`no`. |
| `short-sha` | The first 7 characters. |
| `count` | The length of a list. |
| `date` | How long ago, from an ISO 8601 date. |

With a `rows: true` source, `value` and `from: argocd` columns, and columns
of other sources, show on the first sub-row only. The expanded row shows the
fields of each record that no column shows.

## Limits

These are fixed in the code and cannot be configured:

| Limit | Value |
|---|---|
| Shortest poll interval | 2 minutes |
| Rows polled | Only those on screen, and none while the tab is hidden |
| Concurrent terminal sessions | 4 per tab |
| Concurrent HTTP requests | 8 per tab |
| Concurrent ArgoCD API calls for views | 8 per tab |
| Manual refresh | Once per 30 seconds per row |
