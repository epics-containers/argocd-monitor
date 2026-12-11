# Environment variables

argocd-monitor reads environment variables at three different times. Where a
variable is read decides how you change it. Helm deployments are configured
with chart values instead; see {doc}`helm-values`.

## Build time: `VITE_*`

Vite bakes these into the JavaScript bundle when the app is built (`npm run
build`, or the `docker build` that runs it). They cannot be changed in a
running container or through Helm values.

The released container image is built with only `VITE_APP_VERSION` set, so it
uses the defaults below. To change them, build your own image: put the values
in a `.env.production.local` file at the repository root, then run
`docker build -f docker/Dockerfile .`.

| Variable | Description | Default |
|---|---|---|
| `VITE_ARGOCD_PROJECT` | Show only the Applications of this ArgoCD project (adds `?project=` to the list request). | All projects |
| `VITE_ARGOCD_HOST` | ArgoCD hostname shown in the manual-token dialog's example login command. Display only. | `argocd.diamond.ac.uk` |
| `VITE_ARGOCD_BASE_URL` | Prefix for ArgoCD API requests. Leave empty to use the same origin, which the nginx proxy needs. | `""` |
| `VITE_REFRESH_INTERVAL` | How often the applications list refreshes, in milliseconds. | `30000` |
| `VITE_APP_VERSION` | Version shown in the header. CI sets it from the git tag. | `dev` |

In development, set them in `.env`; the dev server picks them up on restart.

## Dev server only

These are read by the Vite dev server (`just dev`) from `.env` or the
environment. They have no effect on a built image.

| Variable | Description |
|---|---|
| `ARGOCD_AUTH_TOKEN` | ArgoCD auth token. The dev proxy sends it to ArgoCD as the `argocd.token` cookie when the browser has none. |
| `DEV_CLIENT_IP` | Pretend the browser has this IP address on `/api/client-ip` and `/api/beamline`. `just dev <ip>` sets it. See {doc}`/how-to/namespace-auto-filter`. |
| `VITE_DEV_BEAMLINE` | Namespace returned by `/api/beamline` when `DEV_CLIENT_IP` is not set. Empty by default (no auto-filter). |
| `DEV_GROUPS` | Set to `1` to serve the groups in `scripts/groups.yaml` on `/api/groups-config`. Unset, there are no groups and the Group menu is hidden. See {doc}`/how-to/namespace-groups`. |
| `DEV_GRAFANA_URL_TEMPLATE` | Turns on Grafana links, with this `urlTemplate`. |
| `DEV_GRAFANA_CLUSTER_PATTERN` | Grafana `clusterPattern`. |
| `DEV_GRAFANA_NODE_INSTANCE_TEMPLATE` | Grafana `nodeInstanceTemplate`, for example `{node}:9100`. |
| `DEV_GRAFANA_EXPLORE` | Set to `1` to turn on the Grafana Explore links. |
| `DEV_GRAYLOG_URL_TEMPLATE` | Turns on Graylog links, with this `urlTemplate`. |
| `DEV_GRAYLOG_POD_FIELD` | Graylog `podField`. Default `pod_name`. |

The `DEV_GRAFANA_*` and `DEV_GRAYLOG_*` variables mirror the Helm values in
{doc}`/how-to/observability-links`.

The ArgoCD server the dev server proxies to is not configurable: its host is
hard-coded in `vite.config.ts`. To develop against another ArgoCD, edit the
proxy `target` and `Host` header there.

## Container start-up: `ARGOCD_URL`

| Variable | Description | Default |
|---|---|---|
| `ARGOCD_URL` | ArgoCD server that nginx proxies to. | `https://argocd.diamond.ac.uk` |

The image's entrypoint writes it into the nginx config when the container
starts, so it applies to `docker run`:

```bash
docker run -p 8080:8080 -e ARGOCD_URL=https://argocd.example.com \
  ghcr.io/epics-containers/argocd-monitor
```

Under Helm the chart mounts its own nginx config and `ARGOCD_URL` is ignored;
set the `argocd.url` value instead. A container run this way has no namespace auto-filter or
observability links. It uses manual-token authentication, unless a proxy in
front of ArgoCD answers `/api/auth-mode` with `401` or `403`, which selects
oauth2-proxy mode; see {doc}`http-endpoints`.
