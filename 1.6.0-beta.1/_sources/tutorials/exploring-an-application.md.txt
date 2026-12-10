---
html_theme.sidebar_secondary.remove: true
---

# Exploring an application

This page walks you through the page for one application. You see its pods,
read their logs and open their dashboards. You can also restart pods, and stop
or start the application. To get here, click an application's name in the
applications list (see {doc}`getting-started`).

## The top of the page

```{image} ../images/tutorial-app-01-overview.png
:alt: The top of an application page
:target: ../_images/tutorial-app-01-overview.png
```

The top of the page shows:

- **Applications / *name***. Click **Applications** to go back to the list,
  with your filters kept.
- The application name. A grey **Stopped** badge follows it when the
  application is stopped.
- Health and sync status, as a dot and a word. The colours match the badges
  in the applications list. A hollow ring means Progressing or Unknown.
- The ArgoCD project and the namespace the application deploys into.
- The **Restart all**, **Stop** or **Start** buttons, when they apply. The
  sections below explain them.

Two cards sit below:

- **Source**: the git repository (a link when it is a web address), the
  revision ArgoCD deploys and the path inside the repository.
- **Deployment**: the destination cluster and namespace, the result and age of
  the last sync, and when the application was created. Hover over a time to see
  the exact date.

The page refreshes itself every 15 seconds.

## The pods table

The **Pods** table lists every pod in the application. The number next to the
heading is the pod count.

```{image} ../images/tutorial-app-02-pods.png
:alt: The pods table, grouped by StatefulSet
:target: ../_images/tutorial-app-02-pods.png
```

Pods are grouped under the workload that owns them: a StatefulSet, Deployment
or DaemonSet. Each group starts with a row that shows the workload's kind and
name. A workload scaled to zero keeps its row and shows "No pods running."
Pods with no such owner, for example pods run by a Job, go under **Other
pods** at the end.

Each pod row has these columns:

| Column | What it shows |
|---|---|
| Status | The pod's health: a dot and a word. Green is Healthy, red is Degraded, a blue ring is Progressing, amber is Missing and grey is Suspended. |
| Pod | The pod name. The line below it shows the reason when the pod is not running normally (for example `CrashLoopBackOff`), the container images, and the node the pod runs on. Problem reasons are amber. |
| Ready | Ready containers out of all containers, for example `1/1`. Amber when some are not ready. |
| Restarts | How many times the pod's containers have restarted. Amber when it is more than zero. |
| Age | How long ago the pod was created. Hover to see the exact time. |
| Actions | **Logs**, the **Dashboards** menu and the restart button. |

To sort pods, click **Status**, **Pod** or **Age**. Click again to reverse the
order. Pods are sorted within their workload group.

## Read a pod's logs

To see a pod's logs, click **Logs** on its row. The log page opens and streams
new lines as the pod writes them.

```{image} ../images/tutorial-app-03-logs.png
:alt: The log page for a pod
:target: ../_images/tutorial-app-03-logs.png
```

The controls above the log are:

| Control | What it does |
|---|---|
| Time range | Show lines from the last 5 minutes, 15 minutes, hour or 6 hours, or **All time** (the default). |
| Line count | Start with the last 100 or 1000 lines (the default), or all of them. |
| Previous | Show the logs of the container's previous run. Use this after a crash, to see why it stopped. |
| Follow | Keep the newest line in view as lines arrive. On by default. |
| Stop / Start | Pause the stream, or start it again. |

The page keeps the newest 10,000 lines. Colours that the program writes are
shown.

To search the log, type in **Search logs**. Matches are highlighted and the
count shows the matching lines, for example `3 of 12`. Search does not hide
any lines.

- Press **Enter** for the next match and **Shift+Enter** for the previous one.
- Press **Esc** to clear the search.
- Click **Aa** to match case.
- Click **.\*** to search with a regular expression.

While you search, the view stays on the current match even if Follow is on.

To go back to the application, click **Back**.

## Restart pods

To restart one pod, click the circular arrow at the end of its row and
confirm. The app deletes the pod. Its workload then creates a new one in its
place.

```{warning}
Pods under **Other pods** have no workload to replace them. Restarting a pod
with no owner removes it for good. A Job's pod comes back only if the Job is
still running.
```

To restart every pod in the application, click **Restart all** and confirm.
The app deletes all the pods at once. This covers pods owned by a
StatefulSet, Deployment or DaemonSet. It leaves out pods run by Jobs and pods
with no owner. The button only appears when there are at least two such pods
and the application is not stopped.

## Stop and start an application

Some applications can be stopped and started from here. The **Stop** button
appears when the application's StatefulSet or Deployment is marked as
stoppable (it carries an `enabled` label). epics-containers services get this
label from their Helm chart.

To stop an application, click **Stop** and confirm. The app tells the parent
ArgoCD application to turn this service off. ArgoCD then scales it to zero
pods. While this happens, the page shows **Stopping...** and refreshes every
2 seconds. When ArgoCD has applied the change, the **Stopped** badge appears.
The application also shows a **Stopped** badge in the applications list. The
pods may take a little longer to go: check the pods table to confirm.

```{image} ../images/tutorial-app-04-stop.png
:alt: The Stop Service confirmation
:target: ../_images/tutorial-app-04-stop.png
```

To start it again, click **Start**. The page shows **Starting...** until
ArgoCD has applied the change. Check the pods table to see the pods come back.

**Stopping...** and **Starting...** also clear if the request fails, or after
2 minutes if ArgoCD has not applied the change by then.

Stop and start change a setting on the parent application in ArgoCD, not in
git. The setting wins over what git says, until someone changes it here or in
ArgoCD. If the action fails, the page
shows **Stop/Start failed** with the reason and the parent application it
tried to change.

To make your own services stoppable, see {doc}`/how-to/stoppable-services`.

## Logs in Graylog

Your site may send pod logs to Graylog. If so, each workload row has a
**Graylog** button. It searches Graylog for the logs of all the workload's
pods, including pods that no longer exist. Use it to read logs from before a
restart. Hover over the button to see the search, and the time range when
the app can derive it from your site's Graylog link. The search matches pod names, not
namespaces, so it can also find a workload with the same name in another
namespace.

A pod with no owner has its **Graylog** link in its **Dashboards** menu
instead. Pods run by Jobs have no Graylog link.

## Dashboards in Grafana

Your site may link the application's cluster to Grafana. If so, you get these
links. Each one opens Grafana in a new tab.

- **Resources** on each workload row opens the workload's CPU and memory
  dashboard.
- **Open Grafana**, above the pods table, opens the cluster's Grafana home
  page.
- Each pod's **Dashboards** menu has the pod's and its node's dashboards. See
  below.
- **All pods in Explore** shows **CPU**, **Memory** and **Restarts** links
  above the pods table, on sites that turn them on. Each opens a Grafana
  Explore graph with one line per pod in the application. They need Explore
  access in Grafana, which Grafana's Viewer role does not have.

Hover over a workload button to see which dashboard it opens and its time
range.

### The pod Dashboards menu

To see a pod's dashboards, click the chart icon between **Logs** and the
restart button. The menu has up to two sections. The icon is hidden when the
menu would be empty.

```{image} ../images/tutorial-app-05-dashboards-menu.png
:alt: A pod's Dashboards menu
:target: ../_images/tutorial-app-05-dashboards-menu.png
```

The **Pod** section lists, in order:

| Item | Opens | Shown when |
|---|---|---|
| Graylog | Graylog search for this pod's logs | Graylog is on and the pod has no owner. |
| Resources | Kubernetes / Compute Resources / Pod | Grafana is on for the cluster. |
| Network | Kubernetes / Networking / Pod | The pod has its own network. It is hidden for `hostNetwork: true` pods, where the counters are the whole host's. |
| *PVC name* | Kubernetes / Persistent Volumes | One item for each PersistentVolumeClaim the pod mounts. |

The **Node** section is headed with the node's short name, for example
**Node worker1**. It lists:

| Item | Opens | Shown when |
|---|---|---|
| Pods | Kubernetes / Compute Resources / Node (Pods) | Always. |
| Hardware | Node Exporter / Nodes | The node's address is known. |

Each item shows its time range on the right: 6h for most Grafana dashboards,
1h for Hardware, and for Graylog the range when the app can derive it from
your site's Graylog link.

The app reads each pod's details from Kubernetes to build the Network, volume
and Node items. Until that finishes, the menu shows "Loading network and
volume links…" and has no Node section. If your account may not read the pod,
the menu shows only Resources (and Graylog for a pod with no owner).

Administrators set up these links in {doc}`/how-to/observability-links`.
