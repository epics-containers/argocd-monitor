# Deploy with Helm

This guide deploys argocd-monitor to Kubernetes with the Helm chart published
at `oci://ghcr.io/epics-containers/charts/argocd-monitor`.

## What the chart deploys

- A **Deployment** running the nginx container that serves the app and
  proxies API requests to ArgoCD, plus an optional oauth2-proxy sidecar.
- A **ConfigMap** holding the nginx config, rendered from the chart values.
- A **Service**, and an optional **Ingress**.

{doc}`/reference/helm-values` lists every value.

## Install

Write a values file, for example `values.yaml`:

```yaml
argocd:
  url: https://argocd.example.com

service:
  type: ClusterIP

ingress:
  enabled: true
  className: nginx
  host: argocd-monitor.example.com
  annotations:
    cert-manager.io/cluster-issuer: letsencrypt-prod
  tls:
    - secretName: argocd-monitor-tls
      hosts:
        - argocd-monitor.example.com
```

Then install or upgrade:

```bash
helm upgrade --install argocd-monitor \
  oci://ghcr.io/epics-containers/charts/argocd-monitor \
  --namespace argocd-monitor --create-namespace \
  -f values.yaml
```

## Point it at ArgoCD

`argocd.url` is the ArgoCD server that nginx proxies `/api/`, `/auth/` and
`/login` to. It defaults to the DLS ArgoCD, `https://argocd.diamond.ac.uk`.
Set it explicitly in your values file, as in the example above, even when
you use that default.

nginx sends the browser's cookies, and with oauth2-proxy its bearer token, so
ArgoCD sees each user's own identity. nginx does not verify ArgoCD's TLS
certificate. {doc}`/explanations/nginx-proxy` explains the proxy config.

## Choose how users sign in

By default users paste an ArgoCD token into a dialog. You can instead turn on
single sign-on with oauth2-proxy, or anonymous read-only access. See
{doc}`authentication-modes`, then {doc}`argocd-rbac` for the ArgoCD
permissions users need.

## Expose it

Use an Ingress with `service.type: ClusterIP`, as in the example above. The
chart's default `service.type` is `LoadBalancer`, which also exposes the
Service directly, outside the Ingress and its TLS. `NodePort` is also
accepted.

The Ingress sends all paths (`/`, `Prefix`) to the Service. `className` picks
the ingress controller, and `tls` takes the standard Kubernetes list. Pair it
with cert-manager or an existing TLS Secret. oauth2-proxy needs HTTPS, because
its session cookie is `Secure`.

With `oauth2Proxy.enabled`, the chart also adds the annotation
`nginx.ingress.kubernetes.io/proxy-buffer-size: "8k"`, because ingress-nginx's
default buffer is too small for the proxy's large cookie and auth headers.

## Optional features

- {doc}`namespace-auto-filter`: open the list filtered to the user's
  namespace, by IP address.
- {doc}`namespace-groups`: a Group menu that filters the list to a named
  set of namespaces.
- {doc}`observability-links`: Grafana and Graylog links on the application
  page.
- {doc}`stoppable-services`: Stop and Start buttons for services.

## Configuration changes restart the pods

The Deployment's pod template carries a checksum of the rendered ConfigMap:

```yaml
checksum/nginx-config: {{ include (print $.Template.BasePath "/configmap.yaml") . | sha256sum }}
```

When `argocd.url` or any other value in the nginx config changes, the
checksum changes, and Kubernetes rolls the pods so nginx picks up the new
config. Without it, changing only the ConfigMap would not restart nginx.

## Run without Kubernetes

The image also runs on its own, with the ArgoCD server in `ARGOCD_URL`:

```bash
docker run -p 8080:8080 -e ARGOCD_URL=https://argocd.example.com \
  ghcr.io/epics-containers/argocd-monitor
```

It then supports only manual-token sign-in, without the namespace
auto-filter or observability links. See
{doc}`/reference/environment-variables`.
