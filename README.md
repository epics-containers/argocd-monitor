[![CI](https://github.com/epics-containers/argocd-monitor/actions/workflows/ci.yml/badge.svg)](https://github.com/epics-containers/argocd-monitor/actions/workflows/ci.yml)

# ArgoCD Monitor

A web dashboard for ArgoCD: see the health and sync state of the applications
you have access to, follow their pods and logs, and restart, stop or start
services, without the full ArgoCD UI.

Source          | <https://github.com/epics-containers/argocd-monitor>
:---:           | :---:
Container       | `ghcr.io/epics-containers/argocd-monitor`
Helm Chart      | `oci://ghcr.io/epics-containers/charts/argocd-monitor`
Documentation   | <https://epics-containers.github.io/argocd-monitor>
Releases        | <https://github.com/epics-containers/argocd-monitor/releases>

![ArgoCD Monitor applications table](docs/images/tutorial-list-03-overview.png)

## Features

- **Applications list** with health and sync status, descriptions and
  labels, sortable and searchable, refreshed automatically
  ([tour](docs/tutorials/getting-started.md)).
- **Namespace filter**, which can open already set to the user's namespace,
  chosen by IP address
  ([setup](docs/how-to/namespace-auto-filter.md)).
- **Application page** with pods grouped by workload, images and ages
  ([tour](docs/tutorials/exploring-an-application.md)).
- **Pod logs**, streamed live, with container selection, time range and
  search.
- **Restart** a pod, or all pods of a service, in one click.
- **Stop and Start** services through their parent ArgoCD Application.
  epics-containers IOCs deployed with the `ioc-instance` chart support this
  already ([setup](docs/how-to/stoppable-services.md)).
- **Grafana and Graylog links** for each workload and pod
  ([setup](docs/how-to/observability-links.md)).
- **Descriptions** from an annotation on each Application
  ([setup](docs/how-to/application-description.md)).
- **Single sign-on** through oauth2-proxy, manual ArgoCD tokens, or
  **anonymous** read-only access
  ([compare](docs/how-to/authentication-modes.md)).
- Light and dark themes.

## Install

Install the Helm chart behind an Ingress:

```bash
helm upgrade --install argocd-monitor oci://ghcr.io/epics-containers/charts/argocd-monitor \
  --namespace argocd-monitor --create-namespace \
  --set argocd.url=https://argocd.example.com \
  --set service.type=ClusterIP \
  --set ingress.enabled=true \
  --set ingress.host=argocd-monitor.example.com
```

By default, users sign in by pasting an ArgoCD token. To use single sign-on
or anonymous access instead, see
[Choose an authentication mode](docs/how-to/authentication-modes.md). The full
guide is [Deploy with Helm](docs/how-to/helm-deployment.md).

argocd-monitor acts with each user's own ArgoCD permissions. Which ones each
feature needs is in [Grant ArgoCD permissions](docs/how-to/argocd-rbac.md).

<!-- README only content. Anything below this line won't be included in index.md -->

## Develop

To work on argocd-monitor itself, open it in its
[Dev Container](https://containers.dev/) and run `just dev`. See
[Set up a development environment](docs/tutorials/dev-environment.md) and the
[developer workflow](docs/tutorials/developer-workflow.md).

See <https://epics-containers.github.io/argocd-monitor> for full documentation.
