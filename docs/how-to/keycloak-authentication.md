# Single sign-on with oauth2-proxy

This guide turns on single sign-on with an
[oauth2-proxy](https://oauth2-proxy.github.io/oauth2-proxy/) sidecar. Users
sign in through your identity provider instead of pasting ArgoCD tokens.
{doc}`authentication-modes` compares this with the other modes.

The example below uses ArgoCD's bundled [Dex](https://dexidp.io/) as the OIDC
issuer, with Keycloak behind it as the upstream identity provider. Any setup
works where oauth2-proxy can get an ID token that ArgoCD accepts.

## Prerequisites

- ArgoCD configured with Dex as its OIDC provider (or another issuer whose
  tokens ArgoCD accepts)
- An OIDC client registered for argocd-monitor (see below)
- An Ingress with a real hostname and HTTPS: the OIDC callback needs a stable
  URL, and the chart sets `--cookie-secure=true`, so the session cookie is
  only sent over HTTPS
- `kubectl` (and `kubeseal` if you use Sealed Secrets)

## How it works

When `oauth2Proxy.enabled` is `true`, the Helm chart deploys an oauth2-proxy
sidecar container alongside nginx. Traffic flows through the proxy first:

```{mermaid}
flowchart LR
    Browser -->|"Service :80"| oauth2-proxy["oauth2-proxy :4180"]
    oauth2-proxy --> nginx["nginx :8080"]
    nginx -->|https| ArgoCD[ArgoCD API]

    subgraph " "
        direction TB
        oauth2-proxy <-->|OIDC| Dex
        Dex <-->|Upstream IdP| Keycloak
    end
```

The Service sends traffic to oauth2-proxy instead of nginx. The proxy handles
the OIDC login flow with ArgoCD's Dex instance, which in turn authenticates
against Keycloak. After authentication, oauth2-proxy
passes the OIDC ID token to nginx via the `Authorization: Bearer` header.
Nginx forwards this header when proxying API requests to ArgoCD, which
validates the token against Dex's JWKS.

The frontend detects the auth mode automatically via the `/api/auth-mode`
endpoint and skips the manual token dialog.

## Dex configuration (required)

:::{warning}
These Dex steps describe one site's setup and may need adapting to yours.
Stock ArgoCD names its own Dex client `argo-cd`, not `argocd`, and accepts
tokens whose audience is `argo-cd` or `argo-cd-cli`. Check your `argocd-cm`
and the ArgoCD and Dex documentation for how to make Dex issue argocd-monitor
a token that ArgoCD accepts.
:::

The ArgoCD team needs to configure two things in Dex:

### 1. Register a static client for argocd-monitor

Add a static client to ArgoCD's `argocd-cm` ConfigMap under `dex.config`:

```yaml
dex.config: |
  staticClients:
    - id: argocd-monitor
      name: ArgoCD Monitor
      secret: <client-secret>
      redirectURIs:
        - https://argocd-monitor.example.com/oauth2/callback
```

### 2. Enable cross-client trust for the audience claim

ArgoCD only accepts tokens where the `aud` (audience) claim includes its
own client ID (`argocd`). To make Dex include `argocd` in tokens issued to
`argocd-monitor`, add `argocd-monitor` as a trusted peer on the `argocd`
client:

```yaml
dex.config: |
  staticClients:
    - id: argocd
      # ... existing ArgoCD client config ...
      trustedPeers:
        - argocd-monitor
```

Then set the cross-client audience scope when deploying (see step 2 below).

## Step 1: Create the secret

oauth2-proxy needs a **client secret** (matching the OIDC client) and a
**cookie secret** (for session encryption). Put both in a Kubernetes Secret
with the keys `client-secret` and `cookie-secret`:

```bash
kubectl create secret generic argocd-monitor-oauth2 \
  --namespace <namespace> \
  --from-literal=client-secret='<client-secret>' \
  --from-literal=cookie-secret="$(openssl rand -hex 16)"
```

If you use Sealed Secrets, the repository has two `just` recipes that do the
same through `kubeseal` and apply a SealedSecret. Both prompt for the client
secret and generate the cookie secret:

```bash
# Client secret in plaintext:
just seal-secret-plain <namespace> argocd-monitor-oauth2

# PGP-encrypted client secret (decrypted with gpg):
just seal-secret <namespace> argocd-monitor-oauth2
```

## Step 2: Deploy with oauth2-proxy enabled

### Using `--set` flags

```bash
helm upgrade --install argocd-monitor \
  oci://ghcr.io/epics-containers/charts/argocd-monitor \
  --namespace <namespace> \
  --set argocd.url=https://argocd.example.com \
  --set oauth2Proxy.enabled=true \
  --set oauth2Proxy.clientId=argocd-monitor \
  --set oauth2Proxy.issuerUrl=https://argocd.example.com/api/dex \
  --set oauth2Proxy.existingSecret=argocd-monitor-oauth2 \
  --set ingress.enabled=true \
  --set ingress.host=argocd-monitor.example.com \
  --set service.type=ClusterIP \
  --set 'oauth2Proxy.extraArgs[0]=--scope=openid profile email audience:server:client_id:argocd' \
  --set 'oauth2Proxy.extraArgs[1]=--api-route=/api/'
```

The `audience:server:client_id:argocd` scope tells Dex to include `argocd`
in the token's `aud` claim (requires the `trustedPeers` config above).

`--api-route=/api/` makes oauth2-proxy answer an expired session on API
requests with `401` instead of a redirect to the sign-in page. The app then
sends the browser to sign in again.

### Using a values file

Create a `values-keycloak.yaml`:

```yaml
argocd:
  url: https://argocd.example.com

service:
  type: ClusterIP

ingress:
  enabled: true
  host: argocd-monitor.example.com
  # Add tls: here; the session cookie needs HTTPS.

oauth2Proxy:
  enabled: true
  clientId: argocd-monitor
  issuerUrl: https://argocd.example.com/api/dex
  existingSecret: argocd-monitor-oauth2
  extraArgs:
    - "--scope=openid profile email audience:server:client_id:argocd"
    - "--api-route=/api/"
```

Then deploy:

```bash
helm upgrade --install argocd-monitor \
  oci://ghcr.io/epics-containers/charts/argocd-monitor \
  --namespace <namespace> \
  -f values-keycloak.yaml
```

## OAuth2 proxy values

{doc}`/reference/helm-values` lists all `oauth2Proxy.*` values. `issuerUrl`
is the OIDC issuer; for ArgoCD's Dex it is `<argocd.url>/api/dex`.

## Passing additional oauth2-proxy arguments

Use `oauth2Proxy.extraArgs` for any extra flags. The chart lets anyone who
signs in through the proxy (`--email-domain=*`); ArgoCD RBAC then decides
what they can see. To let only some groups in, use `--allowed-group`, and
request the `groups` scope so the token carries the user's groups:

```yaml
oauth2Proxy:
  extraArgs:
    - "--scope=openid profile email groups audience:server:client_id:argocd"
    - "--api-route=/api/"
    - --allowed-group=my-team
    - --cookie-expire=12h
```

## Deploying without single sign-on

When `oauth2Proxy.enabled` is `false` (the default), the chart deploys
without the proxy sidecar. Users authenticate by pasting ArgoCD tokens
into the login dialog as before. No secret or additional configuration is
needed.
