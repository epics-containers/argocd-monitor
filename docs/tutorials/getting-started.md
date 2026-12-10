---
html_theme.sidebar_secondary.remove: true
---

# Getting started with ArgoCD Monitor

ArgoCD Monitor shows the ArgoCD applications that your signed-in account may
see in ArgoCD, with their health and sync state. You can open any application
to see its pods and logs, and restart, stop or start it. This page walks you through the applications list.
{doc}`exploring-an-application` covers the page for a single application.

## Sign in

Open ArgoCD Monitor in your browser. It takes you to your site's
authenticator page. Sign in there and you come back to the applications list.
When your session expires, the app sends you back to sign in.

## The header

The bar at the top of every page shows:

- **ArgoCD Monitor** and the version. Click it to go back to the applications
  list. Your search and namespace filter are kept.
- Your email and user name, once you are signed in.
- Your computer's IP address, as the server sees it.
- A sign-out button (the arrow out of a door).
- A sun or moon button that switches between light and dark mode.

```{image} ../images/tutorial-list-02-header.png
:alt: The ArgoCD Monitor header
:target: ../_images/tutorial-list-02-header.png
```

## Read the applications list

The home page is the **Applications** table. Each row is one ArgoCD
application.

```{image} ../images/tutorial-list-03-overview.png
:alt: The applications list, filtered to one namespace
:target: ../_images/tutorial-list-03-overview.png
```

| Column | What it shows |
|---|---|
| Name | The application name. Click it to open the application. |
| Description | A short description, if the application has one. Long text is cut off when the window is too narrow for it. Hover over it to read it all. To set one, see {doc}`/how-to/application-description`. |
| Health | ArgoCD's health status, as a coloured badge. A red **Stopped** badge sits beside it when the application has been stopped. |
| Sync | Whether the cluster matches what is in git. |
| Namespace | The Kubernetes namespace the application deploys into. |
| Target Revision | The git branch, tag or commit ArgoCD deploys. |
| Last Sync | When ArgoCD last finished a sync, in your local time. |
| Properties | The application's labels, shown as `key=value` chips. |

A dash (`-`) means the value is not set.

The health badges mean:

| Badge | Meaning |
|---|---|
| Healthy (green) | Everything is running as expected. |
| Progressing (blue) | Something is starting up or changing. |
| Degraded (red) | Something has failed, for example a pod keeps crashing. |
| Suspended (grey) | The application is paused. |
| Missing (yellow) | The resources are not in the cluster. |
| Unknown (grey) | ArgoCD cannot tell. |

The sync badges mean:

| Badge | Meaning |
|---|---|
| Synced (green) | The cluster matches git. |
| OutOfSync (amber) | The cluster differs from git. |
| Unknown (grey) | ArgoCD cannot tell. |

To sort the table, click a column heading. Click it again to reverse the
order.

The count under the table shows how many applications match your filters.

## Keep the list up to date

The list refreshes itself about every 30 seconds. It also refreshes when you
come back to the browser tab. **Updated** at the top right shows when the data
was last fetched. To fetch it now, click **Refresh**.

## Find an application

To find an application, type in **Search applications...**. The table keeps
rows whose name, description, health, sync, namespace, revision or labels
contain your text. Case does not matter. For example,
`degraded` finds every Degraded application, and `b01` finds names,
namespaces and labels that contain `b01`.

To show one namespace only, pick it from the namespace menu next to the search
box. To see every namespace again, pick **All namespaces**. The menu only
appears when the list has more than one namespace.

The menu lists only the namespaces of applications your account may see. If a
namespace you expect is missing, your ArgoCD account does not have access to
its applications. Ask your ArgoCD administrator.

```{image} ../images/tutorial-list-04-filters.png
:alt: The applications list searched for "night" across all namespaces
:target: ../_images/tutorial-list-04-filters.png
```

Your search and namespace go into the page address, as `?q=` and `?ns=`. You
can bookmark the address or send it to someone. When you open an application
and come back, the filters are still set.

### The automatic namespace filter

Your site can map computers to namespaces by IP address. For example, the
computers on a beamline can map to that beamline's namespace. If your computer
is in the map, the list opens already filtered to your namespace.

To see every namespace, pick **All namespaces**. The filter comes back the next
time the list loads without a namespace, for example when you return from an
application or open a new tab. A link that
already has `?ns=` in it is left alone.

Administrators set up the map; see {doc}`/how-to/namespace-auto-filter`.

## Next steps

To see an application's pods, logs and dashboards, and to restart, stop or
start it, see {doc}`exploring-an-application`.
