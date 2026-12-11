# Add a description to an application

The applications list has a **Description** column. It shows a short text
that you set on each ArgoCD Application. Applications without one show a dash.

## Set the annotation

Add the annotation `epics-containers.github.io/description` to the
Application resource:

```yaml
apiVersion: argoproj.io/v1alpha1
kind: Application
metadata:
  name: my-service
  namespace: argocd
  annotations:
    epics-containers.github.io/description: Motion controller for the sample stage
spec:
  # ...
```

If an app-of-apps chart or ApplicationSet creates your Applications, add the
annotation to its Application template, so that each child gets its own
description.

The text can be any length. The list shows all of it when the window is wide
enough. In a narrower window it cuts long text to fit the column, and shows
all of it when you hover over it. Search in the list also matches the
description.

## Check it

Open the applications list. The new text appears in the **Description**
column within about 30 seconds, or straight away if you click **Refresh**.
