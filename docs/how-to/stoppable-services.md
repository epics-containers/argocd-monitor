# Make a service stoppable

The Application detail page can show **Stop** and **Start** buttons. This page
explains what a service needs for those buttons to appear and work. It is for
people who write the Helm charts and ArgoCD Applications that deploy services.

{doc}`/tutorials/exploring-an-application` shows what users see.

## What Stop and Start do

argocd-monitor does not scale anything itself. When a user clicks **Stop**,
it sets one Helm parameter on the service's **parent** Application in ArgoCD:

```text
services.<service>.enabled=false
```

**Start** sets the same parameter to `true`. `<service>` is the name of the
service's own ArgoCD Application. The parameter goes into the parent's
`spec.source.helm.parameters`, through ArgoCD's `UpdateSpec` API
(`PUT /api/v1/applications/<parent>/spec`). This is the same change that
`argocd app set <parent> -p services.<service>.enabled=false` makes.

ArgoCD then re-renders the parent. The parent renders the service's
Application with the new value, and the service's chart scales its workload
to zero replicas, or back up. While this happens, the service shows
OutOfSync for a moment, then Synced.

The override lives in the parent Application in ArgoCD, not in git. It wins
over the value committed in git until someone clicks Stop or Start again, or
removes the parameter in ArgoCD.

## Requirements

A service is stoppable when all of these hold.

1. **An app-of-apps parent.** The service's Application is rendered by a
   parent Application from a Helm chart. That chart reads
   `services.<service>.enabled` and passes it down to the service.
2. **A `STOPPED` label on the service's Application.** The parent puts
   `STOPPED: "1"` on the service's Application when `enabled` is false.
   argocd-monitor reads this label to show the **Stopped** badge and to
   choose between **Stop** and **Start**.
3. **A chart that scales to zero.** The service's chart sets `replicas: 0`
   on its StatefulSet or Deployment when it is disabled.
4. **An `enabled` label on the workload.** The StatefulSet or Deployment
   carries a label whose key is `enabled`. argocd-monitor only checks that
   the key is there; its value does not matter. Without it, the buttons do
   not appear.
5. **A way to find the parent.** argocd-monitor takes the parent's name
   from a label on the workload whose key is `domain`. The key is fixed,
   and its value must be the parent Application's name. Without that
   label, the parent's name must equal the service Application's
   namespace, with a trailing `-beamline` removed (a naming convention
   from epics-containers). The parent must be in the same namespace as the
   service's Application.
6. **ArgoCD permission.** The identity argocd-monitor uses must be allowed
   to update the parent Application. See [Permissions](#permissions).

The parameter path `services.<service>.enabled` and the label
`STOPPED: "1"` are a fixed contract: argocd-monitor writes and reads exactly
these, so the parent chart must use the same names.

## Minimal example

These snippets show one way to meet the requirements. Copy the parts you
need.

The parent's values list the services:

```yaml
services:
  my-service:
    enabled: true
```

The parent's template renders one Application per service. It labels the
Application when the service is stopped, and passes the value to the child
as `global.enabled`:

```yaml
{{- /* Create the child Applications in the parent Application's namespace. */}}
{{- range $service, $settings := .Values.services }}
{{- $settings := default dict $settings }}
apiVersion: argoproj.io/v1alpha1
kind: Application
metadata:
  name: {{ $service }}
  labels:
    {{- if eq $settings.enabled false }}
    STOPPED: "1"
    {{- end }}
spec:
  source:
    helm:
      parameters:
        - name: global.enabled
          value: {{ eq $settings.enabled false | ternary false true | quote }}
  # project, destination, repoURL, path, syncPolicy ...
---
{{- end }}
```

The service's chart turns `global.enabled` into a replica count and the two
labels. A missing value counts as enabled:

```yaml
{{- $enabled := eq .Values.global.enabled false | ternary false true }}
apiVersion: apps/v1
kind: StatefulSet   # or Deployment
metadata:
  name: {{ .Release.Name }}
  labels:
    enabled: {{ $enabled | quote }}
    domain: my-parent   # the parent Application's name
spec:
  replicas: {{ $enabled | ternary 1 0 }}
```

Use an automated sync policy on the parent and the service, so that ArgoCD
applies the change without someone clicking **Sync**.

## Reference implementation: epics-containers

The [epics-containers](https://github.com/epics-containers) charts implement
this pattern, and their deployments usually meet all of the requirements
already. This was checked against ec-helm-charts 5.17.0. The exception is a
service whose Application is put in a different namespace from its parent
(with `appNamespace` or `destination.namespace`): argocd-monitor cannot find
the parent, so Stop and Start fail for it.

- The parent comes from
  [deployment-template-argocd](https://github.com/epics-containers/deployment-template-argocd).
  Its root Application is named after the domain (for example `p47`). It
  renders each service's Application with the `argocd-apps` chart, which
  handles `services.<service>.enabled` and the `STOPPED` label.
- IOCs use the `ioc-instance` chart. It sets the `enabled` and `domain`
  labels and scales its StatefulSet to zero when disabled. The `domain`
  label comes from the IOC's `domain` value or `global.domain`.

Other charts in a services repository are not stoppable unless they follow
the same pattern. The `deployment-template-argocd` values file says
`enabled` works for the ioc-instance chart only for now.

(permissions)=

## Permissions

Stop and Start set a Helm parameter override on the parent Application. In
ArgoCD RBAC this is the `override` action on `applications`. Give the role
that argocd-monitor's users bind to `get` and `override` on the parent
Applications:

```text
p, role:argocd-monitor, applications, get, */*, allow
p, role:argocd-monitor, applications, override, */*, allow
```

If your ArgoCD version still requires the broader `update` action for
parameter-only changes, use `update` instead of `override`.

Narrow the `*/*` glob to the projects and Applications you want people to
stop and start. {doc}`/how-to/configure-argocd` covers the rest of the
ArgoCD setup.

## Check that it works

1. Open the service in argocd-monitor. The **Stop** button should be there.
   If it is not, check that the first StatefulSet or Deployment of the
   service has an `enabled` label.
2. Click **Stop** and confirm. The page shows **Stopping...** and refreshes
   every 2 seconds. When the service's Application gets the `STOPPED: "1"`
   label, the **Stopped** badge and the **Start** button appear.
3. In ArgoCD, the parent's parameters now include
   `services.<service>.enabled=false`, and the workload has zero replicas.
4. Click **Start** to bring it back.

If the change fails, the page shows **Stop/Start failed**. The message names
the parent Application it tried to change and how it found the name. A
`403` there means the permission is missing. A wrong parent name means the
`domain` label is missing or wrong.

If the parameter is written but the badge never appears, the parent is not
adding the `STOPPED` label. The page gives up waiting after 2 minutes.

If the page shows **Could not determine Start/Stop availability**,
argocd-monitor could not read the service's resource tree or workload
manifest, so it cannot tell whether the workload has the `enabled` label.
Check that your ArgoCD account can view the Application's resources.

## Limitations

- **Single-source parents only.** The parent must use `spec.source`. A
  parent with `spec.sources` (multi-source) fails with an error.
- **First workload only.** argocd-monitor checks only the first
  StatefulSet or Deployment in the service's resource tree for the
  `enabled` label. Other workloads in the same service are scaled only if
  their chart also reads `global.enabled`.
- **One replica when started.** In the example above, Start brings the
  workload back to one replica.
- **The override stays.** The parameter stays on the parent after Start
  too (with value `true`). It overrides a later `enabled: false` committed
  in git until you remove it in ArgoCD.
