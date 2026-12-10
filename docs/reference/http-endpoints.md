# HTTP endpoints

By default the browser talks only to argocd-monitor's own origin. (A custom
build with `VITE_ARGOCD_BASE_URL` set to another origin sends its ArgoCD API
calls there instead; see {doc}`environment-variables`.) nginx (in production)
or the Vite dev server (in development) answers some paths itself and
proxies the rest to ArgoCD. What each path does depends on how argocd-monitor
runs:

- **Helm:** the Helm chart, whose ConfigMap renders the nginx config from the
  chart values.
- **Docker:** the container image run on its own, with `ARGOCD_URL`.
- **Dev:** the Vite dev server started by `just dev`.

## Local endpoints

These are answered without contacting ArgoCD.

| Path | Helm | Docker | Dev |
|---|---|---|---|
| `GET /api/auth-mode` | `{"mode": ...}` from the chart values; see {doc}`/how-to/authentication-modes` | Not served: proxied to ArgoCD, which returns 404, so the app uses manual mode. A `401` or `403` (from a proxy in front of ArgoCD) selects oauth2-proxy mode instead | Same as Docker |
| `GET /api/oauth2/userinfo` | With `oauth2Proxy.enabled`: user name and email from the oauth2-proxy headers. Otherwise proxied to ArgoCD | Proxied to ArgoCD | Proxied to ArgoCD |
| `GET /api/client-ip` | `{"ip", "forwardedFor"}`: nginx's client address and the `X-Forwarded-For` header | Same | Same, from the dev server |
| `GET /api/beamline` | `{"namespace"}` from `namespaceMap`; see {doc}`/how-to/namespace-auto-filter` | Always `""` | From `scripts/beamline-namespaces.yaml` with `just dev <ip>`, else `VITE_DEV_BEAMLINE` |
| `GET /api/groups-config` | `{"groups"}` from the `groups` value; see {doc}`/how-to/namespace-groups` | No groups | From `scripts/groups.yaml` with `DEV_GROUPS=1`, else no groups |
| `GET /api/observability-config` | Grafana and Graylog settings from the chart values; see {doc}`/how-to/observability-links` | Both disabled | From the `DEV_GRAFANA_*` and `DEV_GRAYLOG_*` variables |
| `GET /api/views-config` | `{"views": [...]}` from the chart's `views` value; see {doc}`view-config` | `{"views": []}` | The JSON file named by `DEV_VIEWS_JSON`, else no views |
| `GET /healthz` | `ok`; used by the liveness and readiness probes | `ok` | Not served |
| `/oauth2/*` | Served by the oauth2-proxy sidecar when `oauth2Proxy.enabled` (sign-in, callback, sign-out) | Not available | Not available |

The app only calls `/api/oauth2/userinfo` in oauth2-proxy mode. Paths that
match neither this table nor the proxied paths below serve the single-page app
(`index.html` for unknown paths).

## Proxied paths

| Path | Helm | Docker | Dev |
|---|---|---|---|
| `/api/v1/applications/<app>/logs` | Proxied to `argocd.url` without buffering, for log streaming | Proxied to `ARGOCD_URL`, same | Proxied by the `/api` rule below |
| Any other `/api/...` | Proxied to `argocd.url` | Proxied to `ARGOCD_URL` | Proxied to the ArgoCD host hard-coded in `vite.config.ts`, adding `ARGOCD_AUTH_TOKEN` as the `argocd.token` cookie |
| `/auth/...` | Proxied to `argocd.url` | Proxied to `ARGOCD_URL` | Proxied |
| `/terminal` | Only when a view has an `exec` source: WebSocket proxied to `argocd.url`, with the `Cookie` header set as below | Proxied to `ARGOCD_URL`, same | Proxied, adding `ARGOCD_AUTH_TOKEN` as for `/api` |
| `/login` | Proxied to `argocd.url` | Proxied to `ARGOCD_URL` | Not proxied |

nginx forwards the browser's cookies, and with oauth2-proxy also the
`Authorization` header, so ArgoCD sees the user's own credentials. It does not
verify ArgoCD's TLS certificate (`proxy_ssl_verify off`).

`/terminal` is ArgoCD's pod terminal, used by views with `exec` sources (see
{doc}`/how-to/views`). ArgoCD accepts the token there only as the
`argocd.token` cookie. So when the request has an `Authorization: Bearer
<token>` header (oauth2-proxy mode), nginx replaces the `Cookie` header with
`argocd.token=<token>`. Without that header it passes the browser's cookies
unchanged, which carry `argocd.token` in manual mode.

nginx answers `403` unless the request's `Origin` names the same host and
port as its `Host`, so a page on another site cannot open a terminal with the
user's cookies (cross-site WebSocket hijacking). The dev server refuses such
upgrades too. CI checks the cookie and the `Origin` rule against the Docker
image and the chart's rendered config (`docker/test-terminal-proxy.sh`).

## ArgoCD API calls

These are the ArgoCD API calls the frontend makes (in `src/api/`). Each runs
with the user's credentials. {doc}`/how-to/argocd-rbac` lists the permission
each one needs.

| Call | Used for |
|---|---|
| `GET /api/v1/applications` | The applications list, refreshed every `VITE_REFRESH_INTERVAL` (30 seconds by default). With `VITE_ARGOCD_PROJECT` set, adds `?project=`. |
| `GET /api/v1/applications/<app>` | The application page, and reading the parent before Stop or Start. |
| `GET /api/v1/applications/<app>/resource-tree` | The pods and workloads on the application page. |
| `GET /api/v1/applications/<app>/resource?kind=Pod...` | Pod details for the Grafana links (volumes, host network, host IP). Only when Grafana links are on. |
| `GET /api/v1/applications/<app>/resource?kind=StatefulSet` (or `Deployment`) | Reading the workload's `enabled` and `domain` labels, to decide whether Stop and Start apply. |
| `GET /api/v1/applications/<app>/logs?podName=...` | Pod logs (streamed when **Follow** is on). |
| `GET /api/v1/applications/<app>/resource-tree` and `.../resource?kind=Pod...` | Each poll of a view row: finding the workload's pod and reading its containers, mounts and status. |
| WebSocket `/terminal?pod=...&appNamespace=...` | A view's `exec` sources, one session per row per poll. |
| `GET /api/v1/account/can-i/exec/create/<project>/<namespace>/<app>` | Only after ArgoCD refuses a terminal, to say whether the user's role lacks `exec`. |
| `DELETE /api/v1/applications/<app>/resource?kind=Pod...` | Restarting a pod, and **Restart all**. |
| `PUT /api/v1/applications/<parent>/spec?validate=false` | Stop and Start: sets `services.<service>.enabled` on the parent Application. Retried once on `409`. |
| `GET /api/v1/session/userinfo` | The user name in the header (manual and anonymous modes). |
| `POST /api/v1/session` | Exchanging the refresh token for a new auth token (manual mode). |
