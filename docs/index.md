---
html_theme.sidebar_secondary.remove: true
---

```{include} ../README.md
:end-before: <!-- README only content
:relative-docs: docs/
:relative-images:
```

Start here
----------

- **Using argocd-monitor:** {doc}`tutorials/getting-started`, then
  {doc}`tutorials/exploring-an-application`.
- **Installing it for your site:** {doc}`how-to/helm-deployment` and
  {doc}`how-to/argocd-rbac`.
- **Contributing:** {doc}`tutorials/dev-environment`, then
  {doc}`tutorials/developer-workflow`.

How the documentation is structured
------------------------------------

Documentation is split into [four categories](https://diataxis.fr), also accessible from links in the top bar.

<!-- https://sphinx-design.readthedocs.io/en/latest/grids.html -->

::::{grid} 2
:gutter: 4

:::{grid-item-card} {material-regular}`directions_walk;2em`
```{toctree}
:maxdepth: 2
tutorials
```
+++
Using ArgoCD Monitor: a tour of the app for new users. Contributing: setting up a development environment and the developer workflow.
:::

:::{grid-item-card} {material-regular}`directions;2em`
```{toctree}
:maxdepth: 2
how-to
```
+++
Practical step-by-step guides for administrators and chart authors.
:::

:::{grid-item-card} {material-regular}`info;2em`
```{toctree}
:maxdepth: 2
explanations
```
+++
Explanations of how it works and why it works that way.
:::

:::{grid-item-card} {material-regular}`menu_book;2em`
```{toctree}
:maxdepth: 2
reference
```
+++
Technical reference material. Release notes are on
[GitHub Releases](https://github.com/epics-containers/argocd-monitor/releases).
:::

::::
