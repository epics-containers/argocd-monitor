# Set up namespace groups

argocd-monitor can show a **Group** menu beside the namespace menu on the
applications list. Each group is a named set of namespaces, for example a
science group made up of several beamlines. Choosing a group shows only the
applications whose destination namespace is in that group.

The feature is off by default. It is available only with the Helm chart.

## How it behaves

- The menu lists **All groups** and then each configured group, in the order
  of the config.
- Choosing a group resets the namespace menu to **All namespaces**, and
  choosing a namespace resets the group menu to **All groups**. Only one of
  the two filters is in effect at a time.
- The chosen group is kept in the address as `?group=<name>`, like the
  namespace filter's `?ns=`, so a link opens the list with that group
  selected. The two never appear together.
- A namespace may be in any number of groups. Namespaces in no group show
  only under **All groups**.
- The {doc}`namespace auto-filter <namespace-auto-filter>` sets `?ns=` only,
  and does nothing when the address already has `?group=`.
- A `?group=` that names no configured group is ignored.

## Configure the groups

Put the groups in a values file of their own and pass it to Helm with
`-f groups.yaml`, or list it in your deployment's value files:

```yaml
groups:
  - name: Magnetic Materials
    namespaces: [i06-beamline, i10-beamline, i16-beamline, i21-beamline]
  - name: Spectroscopy
    namespaces: [b18-beamline, i18-beamline, i20-beamline]
```

Each entry needs a `name` and a list of `namespaces`. The namespaces must
match the Applications' destination namespaces exactly, as shown in the
**Namespace** column. The chart default is `groups: []`, which hides the
menu and leaves the list unchanged.

The DLS deployment uses `scripts/groups.yaml`, which puts each of the
cluster's beamline namespaces in one science group.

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
