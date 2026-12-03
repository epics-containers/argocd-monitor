# Choose an authentication mode

argocd-monitor calls the ArgoCD API as the user, so each request needs
ArgoCD credentials. It has three ways to get them. You pick one with Helm
values.

| Mode | How users sign in | Helm values |
|---|---|---|
| Manual token | Paste an ArgoCD token into a dialog | The default |
| oauth2-proxy | Single sign-on through your OIDC provider | `oauth2Proxy.enabled: true` |
| Anonymous | Nobody signs in; read-only | `argocd.anonymous.enabled: true` |

{doc}`argocd-rbac` lists the ArgoCD permissions each mode's users need.

## How the app picks the mode

On load, the frontend fetches `GET /api/auth-mode`. In the Helm chart, nginx
answers it itself, from the chart values:

- `{"mode":"anonymous"}` when `argocd.anonymous.enabled` is true. This wins
  over `oauth2Proxy.enabled`.
- `{"mode":"oauth2-proxy"}` when `oauth2Proxy.enabled` is true.
- `{"mode":"manual"}` otherwise.

If the request fails with `401` or `403`, the frontend assumes oauth2-proxy
(the proxy is asking the user to sign in). Any other failure, such as `404`,
means manual mode. The plain Docker image and the Vite dev server do not
serve `/api/auth-mode`, so they always use manual mode.

## Manual token

The default. The app shows an **ArgoCD Authentication** dialog until the user
pastes an ArgoCD auth token, and optionally a refresh token. Users get them
by logging in with the `argocd` CLI and copying `auth-token` and
`refresh-token` from `~/.config/argocd/config`.

The browser keeps the tokens in local storage and sends the auth token to
ArgoCD as the `argocd.token` cookie. When ArgoCD returns `401`, the app tries
the refresh token once (`POST /api/v1/session`), then shows the dialog again.
The sign-out button clears the stored tokens.

No Helm values are needed:

```yaml
oauth2Proxy:
  enabled: false
argocd:
  anonymous:
    enabled: false
```

:::{note}
The dialog's example login command is specific to Diamond Light Source: it
uses a `/dls_sw/...` path to the `argocd` CLI and, unless `VITE_ARGOCD_HOST`
is set at build time, DLS's ArgoCD host (see
{doc}`/reference/environment-variables`). Users elsewhere should run their own
`argocd login <host> --sso`. This is tracked in
[argocd-monitor_#71](https://github.com/epics-containers/argocd-monitor/issues/71).
:::

## oauth2-proxy (single sign-on)

The chart adds an [oauth2-proxy](https://oauth2-proxy.github.io/oauth2-proxy/)
sidecar in front of nginx. Users sign in through your OIDC provider, and the
proxy passes their ID token to ArgoCD as a bearer token. There is no token
dialog. When the session expires, the app sends the browser back to sign in,
and the sign-out button goes to `/oauth2/sign_out`.

This needs an OIDC client, a secret, an Ingress with HTTPS, and ArgoCD that
accepts the tokens. {doc}`keycloak-authentication` walks through it.

## Anonymous read-only

Everyone gets ArgoCD's `policy.default` permissions without signing in. Use
it for a read-only status screen on a trusted network.

1. In ArgoCD, enable anonymous access and keep `policy.default` read-only;
   see {ref}`anonymous-access`.

   ```yaml
   # argocd-cm
   data:
     users.anonymous.enabled: "true"
   ```

2. Install argocd-monitor with:

   ```yaml
   argocd:
     anonymous:
       enabled: true
   ```

The app shows no token dialog. Restart, Stop and Start stay visible but fail
with `403` unless `policy.default` allows them.

:::{warning}
Anyone who can reach argocd-monitor, or ArgoCD itself, sees what
`policy.default` allows. Restrict network access accordingly.
:::
