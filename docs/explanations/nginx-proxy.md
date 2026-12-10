# The nginx Proxy

The argocd-monitor container runs nginx on port 8080. nginx is the app's
only server-side component. This page explains what it does, how its
configuration is produced in the two deployment modes, and the trade-offs
built into it.

```{contents}
:local:
:depth: 2
```

## What nginx does

nginx has three jobs:

1. **Serve the React SPA.** Static files are served from
   `/usr/share/nginx/html`. The catch-all `location /` uses
   `try_files $uri $uri/ /index.html`, so client-side routes such as
   `/apps/my-app` return `index.html` and React Router handles the path.
   Files with common asset extensions (`.js`, `.css`, `.png`, `.svg`,
   fonts and so on) get a one-year `Cache-Control: public, immutable`
   header, which is safe because Vite fingerprints their file names on
   each build.
2. **Answer local endpoints.** A few small JSON endpoints under `/api/`,
   plus `/healthz`, are answered by nginx itself and never reach ArgoCD.
   They are listed [below](#nginx-local-endpoints).
3. **Reverse-proxy ArgoCD.** All other requests under `/api/`, plus
   `/login`, `/auth/` and the pod terminal WebSocket `/terminal`, go to the
   upstream ArgoCD server. For `/terminal`, nginx turns an
   `Authorization: Bearer` header into the `argocd.token` cookie, the only
   form ArgoCD's terminal accepts; see {doc}`/reference/http-endpoints`. The browser only
   ever talks to the nginx origin, so there are no CORS issues and the
   ArgoCD session cookies are first-party cookies.

(nginx-local-endpoints)=
## Local endpoints

Which local endpoints exist, and what they return, depends on how the
container is run. The Vite dev server mimics some of them with middleware
so the app can be developed without nginx.

| Endpoint | Helm chart | Bare Docker image | Dev server (`just dev`) |
|---|---|---|---|
| `/api/auth-mode` | `manual`, `oauth2-proxy` or `anonymous`, from the chart values | Not present: proxied to ArgoCD, which returns an error, so the app falls back to `manual` | Not present: same fallback to `manual` |
| `/api/oauth2/userinfo` | Only with `oauth2Proxy.enabled`: user name and email from the headers oauth2-proxy adds | Not present | Not present |
| `/api/client-ip` | `$remote_addr` and `X-Forwarded-For` | Same | Middleware returning the socket address and `X-Forwarded-For` |
| `/api/beamline` | Namespace from a `geo` map of client IP ranges when `namespaceMap.enabled`, else empty | Always empty (no auto-filter) | `VITE_DEV_BEAMLINE`, or a CIDR match of `DEV_CLIENT_IP` against `scripts/beamline-namespaces.yaml` |
| `/api/groups-config` | JSON rendered from the `groups` value | No groups | `scripts/groups.yaml` with `DEV_GROUPS=1`, else no groups |
| `/api/observability-config` | JSON rendered from the `grafana` and `graylog` values | Both disabled | Built from the `DEV_GRAFANA_*` and `DEV_GRAYLOG_*` variables |
| `/api/views-config` | JSON rendered from the `views` value | No views | The file named by `DEV_VIEWS_JSON`, else no views |
| `/healthz` | `200 ok`, used by the liveness and readiness probes | `200 ok` | Not present |

When `namespaceMap.enabled` is set, the chart also configures nginx's
real-IP module (`set_real_ip_from` for `127.0.0.1` and each entry of
`namespaceMap.trustedProxies`, with `real_ip_header X-Forwarded-For`), so
that `$remote_addr`, and therefore the `geo` lookup, reflects the user
rather than the ingress controller or the oauth2-proxy sidecar. `geo`
matches the longest matching CIDR, not the first one listed.

## How nginx picks a location

Several locations can match the same request. For example, a log request
`/api/v1/applications/my-app/logs` matches both of these:

```text
location ~ ^/api/v1/applications/[^/]+/logs { ... }   # regex
location /api/ { ... }                                 # prefix
```

nginx does not simply take the first block in the file. It chooses a
location in this order:

1. An **exact** match (`location = /path`) wins immediately. This is how
   the local endpoints such as `location = /api/auth-mode` take priority
   over the `/api/` proxy.
2. Otherwise nginx finds the **longest matching prefix** location. If that
   prefix is marked `^~`, it is used and regexes are not checked.
3. Otherwise nginx tries the **regex** locations (`~` and `~*`) in the order
   they appear in the file. The first one that matches wins.
4. If no regex matches, the longest prefix from step 2 is used.

So the log-streaming regex wins over the `/api/` prefix wherever it
appears in the file; the configuration comment saying it "must be above"
the `/api/` block is not accurate. File order only matters between regex
locations: here, the log regex and the static-asset regex
(`~* \.(js|css|...)$`). The same rule means the static-asset regex also
wins over the `/` prefix, which is how built assets get their cache
headers.

## Streaming logs through the proxy

Log streaming uses ArgoCD's `logs` endpoint with `follow=true`, which keeps
the HTTP response open and sends one JSON object per line as the pod
writes output. Its location disables everything that would hold data back:

```nginx
proxy_buffering off;
proxy_cache off;
gzip off;
proxy_read_timeout 3600s;
add_header X-Accel-Buffering no always;
```

- **`proxy_buffering off`** stops nginx collecting the upstream response
  before forwarding it.
- **`gzip off`** avoids compression, which would wait to fill a
  compression block before sending anything.
- **`proxy_read_timeout 3600s`** keeps a quiet stream open for up to an
  hour without data, instead of nginx's default 60 seconds.
- **`X-Accel-Buffering: no`** tells any proxy in front of nginx that
  honours this header (for example the ingress-nginx controller) not to
  buffer the response either.

The log and `/api/` locations also send `Accept-Encoding: identity`, so
ArgoCD returns uncompressed responses, and use HTTP/1.1 with an empty
`Connection` header, which allows keep-alive connections to ArgoCD. The
`/login` and `/auth/` locations set neither.

## Upstream TLS is not verified

```{warning}
Every proxied location sets `proxy_ssl_verify off` (which is also nginx's
default). nginx does not check ArgoCD's TLS certificate, so anyone who can
intercept traffic between nginx and ArgoCD could impersonate ArgoCD and
read the users' tokens. This is acceptable when nginx and ArgoCD talk over
a trusted network, such as inside one cluster. If they do not, put a
verifying proxy in between, or build a custom configuration that sets
`proxy_ssl_verify on` and `proxy_ssl_trusted_certificate`.
```

`proxy_ssl_server_name on` is set, so nginx sends the ArgoCD host name as
SNI during the TLS handshake. The `Host` header is set to the ArgoCD host
name taken from the configured URL. The Vite dev server's proxy is
likewise configured with `secure: false`.

## How the configuration is produced

The same image is configured in two different ways.

### Bare Docker image: envsubst at start-up

The image contains a template, `docker/nginx.conf.template`, and an
entrypoint script that renders it:

```{literalinclude} ../../docker/docker-entrypoint.sh
:language: sh
```

- If `ARGOCD_URL` is not set, it defaults to `https://argocd.diamond.ac.uk`.
- `ARGOCD_HOST` is the URL with the scheme stripped, used for the `Host`
  header.
- `envsubst` substitutes only those two variables. Naming them matters,
  because the template also contains nginx variables such as `$uri` that
  must be left alone.

The template sets the upstream through a variable:

```nginx
resolver 127.0.0.11 8.8.8.8 valid=30s;
set $argocd_url "${ARGOCD_URL}";
```

Because `proxy_pass $argocd_url` uses a variable, nginx resolves the
ArgoCD host name at request time rather than at start-up, so nginx starts
even if ArgoCD cannot be resolved yet. The cost is that nginx needs its own
`resolver` and does not use the system's `/etc/resolv.conf`:

- **`127.0.0.11`** is Docker's embedded DNS server. It exists only for
  containers on user-defined Docker networks. It is not present on Docker's
  default bridge network or in Kubernetes.
- **`8.8.8.8`** is Google's public DNS, hard-coded. It cannot resolve
  private or cluster-internal names, and it is unreachable at air-gapped
  sites.
- nginx sends queries to the listed servers **round-robin**; the second
  is not a fallback for the first. If one of them cannot answer, some
  lookups are slow or fail.
- `valid=30s` caches each answer for 30 seconds, whatever its DNS TTL.

If neither resolver works where you run the image, the bare image cannot
reach ArgoCD. Use the Helm chart, or supply your own configuration in one
of two ways:

- Mount your own template over `/etc/nginx/templates/default.conf.template`.
  The entrypoint renders it as usual, so `${ARGOCD_URL}` and
  `${ARGOCD_HOST}` still work.
- Mount a finished configuration over `/etc/nginx/conf.d/default.conf`
  **read-only** (for example `-v "$PWD/default.conf:/etc/nginx/conf.d/default.conf:ro"`).
  The entrypoint always tries to write that path, so a read-write mount
  would be overwritten with the rendered built-in template, and with a
  bind mount that overwrites the file on your host.

The template answers `/api/client-ip` and serves stubs for
`/api/beamline`, `/api/groups-config` and `/api/observability-config`. It has no
`/api/auth-mode`, so the bare image always runs in manual token mode.

### Helm chart: a rendered ConfigMap

The Helm chart does not use the template. It renders the complete nginx
`server` block into a ConfigMap at deploy time, with `argocd.url` written
directly into each `proxy_pass` and `Host` header, and mounts it read-only
at `/etc/nginx/conf.d/default.conf`. Because the URL is a literal, not a
variable, nginx resolves it once at start-up using the pod's normal DNS
(the cluster DNS service), and no `resolver` line is needed. Two
consequences follow: if the ArgoCD host name cannot be resolved when the
pod starts, nginx refuses to start and the pod fails its probes; and if
ArgoCD's IP address changes later, nginx keeps using the old one until the
pod is restarted.

The entrypoint still runs, but its `envsubst` write to the read-only file
fails. The `|| true` lets the entrypoint continue, and nginx uses the
mounted configuration. Any `ARGOCD_URL` environment variable is ignored.

The ConfigMap also carries:

- `observability-config.json`, mounted at
  `/etc/nginx/argocd-monitor/observability-config.json` and served by an
  `alias` at `/api/observability-config`. Keeping it in a separate file
  means regex backslashes and quotes in the Grafana `clusterPattern` need
  no nginx escaping.
- `groups-config.json`, mounted beside it and served the same way at
  `/api/groups-config`.
- `geo.conf`, only when `namespaceMap.enabled`, mounted beside
  `default.conf`. nginx's main configuration includes every
  `conf.d/*.conf` file at `http` level, so the `geo` block defines
  `$beamline_namespace` for the server block.

The Deployment has a `checksum/nginx-config` annotation holding a SHA-256
hash of the rendered ConfigMap. Changing `argocd.url` or any other value
that affects the ConfigMap changes the hash, and therefore the pod
template, so Kubernetes rolls out new pods with the new configuration.
Without it, a ConfigMap change would not restart the pods, and nginx
would keep its old configuration.
