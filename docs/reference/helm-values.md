# Helm values

Every value the `argocd-monitor` Helm chart accepts, with its default. The
table is generated when the docs are built, from the chart's `values.yaml`
(defaults) and `values.schema.json` (descriptions), so it always matches the
chart in this version of the docs.

To see the same list from the command line, run:

```bash
helm show values oci://ghcr.io/epics-containers/charts/argocd-monitor
```

{doc}`/how-to/helm-deployment` explains the values most sites need to set.

```{include} ../_generated/helm-values.md
```

Notes:

- `argocd.url` defaults to one site's ArgoCD. Always set it to your own.
- `service.type` defaults to `LoadBalancer`. With an Ingress, set it to
  `ClusterIP`; see {doc}`/how-to/helm-deployment`.
- `namespaceMap.ranges` entries are `{cidr, namespace}` objects. nginx picks
  the most specific (longest-prefix) matching range, not the first one listed;
  see {doc}`/how-to/namespace-auto-filter`.
- `oauth2Proxy` works with any OIDC provider, not only Keycloak; see
  {doc}`/how-to/keycloak-authentication`.
- `grafana` and `graylog` are described in {doc}`/how-to/observability-links`.
