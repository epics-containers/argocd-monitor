# Architecture

argocd-monitor is a React single-page application (SPA) that shows the
state of the Applications managed by an ArgoCD instance. It has no backend
of its own: an nginx server delivers the static files, answers a few
configuration endpoints itself, and proxies everything else to the ArgoCD
API. Every action the app performs is an ordinary ArgoCD API call, made
with the signed-in user's own credentials, so ArgoCD's RBAC decides what
each user can see and do.

## Request flow

```{mermaid}
flowchart LR
    Browser -->|optional| OP["oauth2-proxy<br/>sidecar"]
    OP --> Nginx
    Browser --> Nginx
    Nginx -->|"/ (static files)"| SPA["React SPA<br/>index.html, assets"]
    Nginx -->|"local endpoints<br/>/api/auth-mode<br/>/api/oauth2/userinfo<br/>/api/client-ip<br/>/api/beamline<br/>/api/groups-config<br/>/api/observability-config<br/>/healthz"| Local["answered by nginx"]
    Nginx -->|"/api/*<br/>/api/v1/applications/*/logs (streaming)<br/>/login, /auth/"| ArgoCD["ArgoCD API server"]
    Browser -.->|"links opened by the user"| Obs["Grafana / Graylog"]
```

- **oauth2-proxy** is an optional sidecar in the same pod. When enabled,
  the Kubernetes Service points at it instead of nginx, so every request
  is authenticated before it reaches nginx.
- **nginx** answers a small set of local endpoints from its own
  configuration and never forwards them to ArgoCD. They tell the SPA which
  auth mode is active, who the oauth2-proxy user is, the client's IP, the
  namespace to pre-filter on, the namespace groups, and how to build
  Grafana and Graylog links.
- **Everything else under `/api/`**, plus `/login` and `/auth/`, is proxied
  to ArgoCD. Log streams get a dedicated location with buffering disabled.
- **Grafana and Graylog** are never called by the app or by nginx. The app
  builds URLs from the observability configuration and the browser opens
  them as normal links.

{doc}`nginx-proxy` describes the nginx configuration in detail.

## Stack

- **Frontend:** React, TypeScript and Vite
- **Styling:** Tailwind CSS
- **UI components:** base-ui headless components styled with Tailwind (the
  shadcn pattern)
- **Tables:** TanStack Table, for the application list and pod table
- **Data fetching:** TanStack React Query
- **Routing:** React Router
- **Production server:** nginx (static files, local endpoints and reverse
  proxy), optionally behind an oauth2-proxy sidecar

## Authentication modes

The app supports three ways of authenticating to ArgoCD. On start-up it
asks nginx which one is active by fetching `/api/auth-mode`.
{doc}`api-and-auth` explains the client-side logic for each.

**Manual (the default).** Each user runs `argocd login --sso` on their
workstation and pastes the resulting auth token (and optionally the
refresh token) into the app's login dialog. The app stores them in
localStorage and as cookies, and nginx forwards the cookies to ArgoCD.
This needs nothing beyond the container itself, but users must repeat the
paste whenever the token expires and cannot be refreshed.

**oauth2-proxy.** With `oauth2Proxy.enabled`, the Helm chart adds an
oauth2-proxy sidecar that signs users in through an OIDC provider. It
passes the user's OIDC ID token to nginx in the `Authorization` header,
which nginx forwards to ArgoCD. ArgoCD must trust the same identity
provider and accept that token. The login dialog never appears; when the
session expires the app sends the browser back through the oauth2-proxy
sign-in page. See {doc}`/how-to/keycloak-authentication`.

**Anonymous.** With `argocd.anonymous.enabled`, the app sends requests
without any credentials and relies on ArgoCD's anonymous access
(`users.anonymous.enabled` in `argocd-cm`). Users can browse whatever the
anonymous role can read. Mutating actions such as restart and Stop/Start
fail with 403 unless that role allows them.

## Features and the ArgoCD API

Each feature maps to one or more ArgoCD API calls, made by the browser
through the nginx proxy. The user's ArgoCD RBAC permissions therefore
decide which features work for them.

| Feature | ArgoCD API call |
|---|---|
| Application list | `GET /api/v1/applications` (optionally `?project=`) |
| Application detail | `GET /api/v1/applications/{name}` |
| Resource tree (pod table, workloads) | `GET /api/v1/applications/{name}/resource-tree` |
| Pod and workload manifests (node details for Grafana links, the Stop/Start marker label) | `GET /api/v1/applications/{name}/resource?kind=…&name=…` |
| Log viewer | `GET /api/v1/applications/{name}/logs?podName=…&follow=true` (a long-lived stream) |
| Restart a pod, or all pods | `DELETE /api/v1/applications/{name}/resource?kind=Pod&…` per pod; the pod's controller recreates it |
| Stop / Start a service | `GET` the parent Application, then `PUT /api/v1/applications/{parent}/spec?validate=false` with `services.<service>.enabled` set in its Helm parameters |
| Signed-in user | `GET /api/v1/session/userinfo` (manual and anonymous modes; oauth2-proxy mode uses the local `/api/oauth2/userinfo`) |
| Token refresh | `POST /api/v1/session` with the stored refresh token |

The namespace auto-filter, the Group menu, the client IP display and the
Grafana and Graylog links use only the local nginx endpoints, not ArgoCD.
{doc}`/how-to/stoppable-services` covers what a service needs for Stop and
Start to work.

## Helm chart and Docker image

The same container image runs in two ways, and they do not behave the
same.

**Bare Docker image.** The image's entrypoint renders
`docker/nginx.conf.template` with `envsubst`, substituting the
`ARGOCD_URL` environment variable (default
`https://argocd.diamond.ac.uk`). The template answers
`/api/client-ip` for real but serves stubs for `/api/beamline` (empty
namespace, so no auto-filter), `/api/groups-config` (no groups) and
`/api/observability-config` (Grafana and Graylog disabled). It has no `/api/auth-mode` location, so that request is
proxied to ArgoCD, which does not know it; the app then falls back to
manual mode. The bare image therefore supports manual token
authentication only.

**Helm chart.** The chart renders the whole nginx configuration into a
ConfigMap and mounts it read-only over the image's config file, so the
entrypoint's `envsubst` step fails harmlessly and `ARGOCD_URL` is ignored.
The ArgoCD URL comes from the `argocd.url` value instead. The chart's
configuration adds a real `/api/auth-mode`, the `/api/oauth2/userinfo`
endpoint when oauth2-proxy is enabled, a geo-based `/api/beamline` when
`namespaceMap.enabled` is set, an `/api/groups-config` built from the
`groups` value, and an `/api/observability-config` built from the
`grafana` and `graylog` values. It can also add the oauth2-proxy
sidecar.

See {doc}`/how-to/helm-deployment` to install the chart.
