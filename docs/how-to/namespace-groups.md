# Set up namespace groups

argocd-monitor can show a **Group** menu beside the namespace menu on the
applications list and on each {doc}`view <views>` page. Each group is a named
set of namespaces, for example a science group made up of several beamlines.
Ticking one or more groups shows only the applications (or, on a view, the
workloads) whose destination namespace is in any of the ticked groups.

The feature is off by default. It is available only with the Helm chart.

## How it behaves

- The menu lists **All groups** and then each configured group, in the order
  of the config, with a tick beside each one chosen. The menu stays open
  while you tick or untick groups, so you can pick several in one go. Press
  Escape or click outside it to close it.
- With several groups ticked, the list shows every row whose namespace is in
  any of them. A namespace in two ticked groups shows once.
- The menu shows the group's name when one is ticked and **N groups** when
  more are; hover over it, or open it, to see which.
- **All groups** is ticked when no group is. Choosing it clears every tick.
- Ticking a group resets the namespace menu to **All namespaces**, and
  choosing a namespace clears every group. Only one of the two filters is in
  effect at a time.
- The ticked groups are kept in the address as one `?group=<name>` each, for
  example `?group=Spectroscopy&group=Structures+%26+Surfaces`, like the
  namespace filter's `?ns=`, so a link opens the list with those groups
  ticked. A link with a single `?group=` works as before. The applications
  list and the view pages share the same `?ns=` and `?group=` parameters and
  behave the same. The menus never put both in the address; a hand-made link
  that has both shows only rows that match both.
- A namespace may be in any number of groups. Namespaces in no group show
  only under **All groups**.
- The {doc}`namespace auto-filter <namespace-auto-filter>` sets `?ns=` only,
  and does nothing when the address already has a `?group=`.
- A `?group=` that names no configured group is ignored.

## Configure the groups

Put the groups in a values file of their own and pass it to Helm with
`-f groups.yaml`, or list it in your deployment's value files. The DLS
deployment uses `scripts/groups.yaml`, which puts each of the cluster's
beamline namespaces in one science group:

```{literalinclude} ../../scripts/groups.yaml
:language: yaml
```

Each entry needs a `name` and a list of `namespaces`. The namespaces must
match the Applications' destination namespaces exactly, as shown in the
**Namespace** column. The chart default is `groups: []`, which hides the
menu and leaves the list unchanged.

## Check it

`/api/groups-config` returns the groups the frontend reads, as
`{"groups":[{"name": ..., "namespaces": [...]}]}`.

## Try it in development

The Vite dev server serves `/api/groups-config` with no groups, so the menu
is hidden. Set `DEV_GROUPS=1` to serve the groups from `scripts/groups.yaml`
instead:

```bash
DEV_GROUPS=1 just dev
```

The dev server reads that file line by line, so keep each group's
`namespaces` as a flow list (`[a, b]`) on the line after its `name`.
