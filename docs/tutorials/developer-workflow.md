# Developer Workflow

This page covers the day-to-day commands for working on argocd-monitor,
and the conventions the project follows. It assumes you have finished
{doc}`dev-environment`.

The project uses [just](https://just.systems/) as its task runner. Run
`just --list` to see every recipe. The tools underneath are Node.js 22
with npm, Vite, Vitest, ESLint and TypeScript for the app, and uv with
Sphinx for the docs.

## Before committing

Run all checks (lint, type check, unit tests and the docs build) in
parallel:

```bash
just check
```

It runs the same lint, type check and tests as CI, plus the docs build, so
a passing `just check` predicts a passing `check` job.
{doc}`/explanations/ci-cd-pipeline` describes everything CI runs.

## Code quality

```bash
just lint          # ESLint, then a full TypeScript type check
just test          # Vitest with a coverage report
just test-watch    # Vitest in watch mode (re-runs on file change)
just pre-commit    # Run every pre-commit hook on every file
just e2e           # Playwright end-to-end smoke tests
```

`just test` prints a coverage table showing which source files are tested
and which lines are missed.

`just e2e` is not part of `just check`; CI runs the same tests in a
separate `e2e` job. It installs Chromium and its system libraries first
(a large download on the first run), then runs the tests in `e2e/`. It
skips the install when `PLAYWRIGHT_BROWSERS_PATH` is set, for
environments with browsers already installed there. Playwright starts its
own dev server on port 5173, or reuses one that is already running there.

## Pre-commit hooks

The hooks run on `git commit`:

- `eslint` (with auto-fix) and `tsc` on changed JavaScript and TypeScript
- `check-yaml` (Helm templates excluded), `end-of-file-fixer`,
  `check-merge-conflict` and `check-added-large-files`
- `helm-schema`, which regenerates `helm/argocd-monitor/values.schema.json`
  from the `@schema` annotations in `values.yaml`
- `gitleaks`, which scans for secrets
- `conventional-pre-commit`, which checks the commit message (see
  [Commit messages](#dev-commit-messages))

If a hook changes a file (an ESLint fix, a newline, a regenerated schema),
the commit stops: review the change, stage it, and commit again. The
commit message check is a `commit-msg` hook, which `pre-commit install`
does not set up; enable it once with:

```bash
pre-commit install --hook-type commit-msg
```

(Outside the dev container, prefix it with `uv run`.)

## The dev server

```bash
just dev           # Vite dev server on http://localhost:5173
just build         # Production build (type check + Vite build) into dist/
```

`just dev` starts Vite with hot module replacement. It proxies `/api/` and
`/auth/` to ArgoCD (see {doc}`dev-environment` for the hard-coded target),
and serves its own versions of the endpoints that nginx answers in
production: `/api/client-ip`, `/api/beamline` and
`/api/observability-config`. {doc}`/explanations/nginx-proxy` compares
them.

### Environment variables

Vite reads `.env` (copy it from `.env.example`) as well as the shell
environment.

Read by the dev server only:

| Variable | Effect |
|---|---|
| `ARGOCD_AUTH_TOKEN` | Sent to ArgoCD as the `argocd.token` cookie on proxied requests that do not already carry one. The app's login dialog still appears until you paste a token, because it checks the browser's own storage; the variable mainly helps requests made outside the app. |
| `DEV_CLIENT_IP` | Pretend requests come from this IP (see below) |
| `VITE_DEV_BEAMLINE` | Namespace returned by `/api/beamline` when `DEV_CLIENT_IP` is not set (default empty: no auto-filter) |
| `DEV_GRAFANA_URL_TEMPLATE` | Enables Grafana links, with this URL template (for example `https://k8s-{cluster}-grafana.example.com`) |
| `DEV_GRAFANA_CLUSTER_PATTERN` | Grafana `clusterPattern` |
| `DEV_GRAFANA_NODE_INSTANCE_TEMPLATE` | Grafana `nodeInstanceTemplate` (for example `{node}:9100`) |
| `DEV_GRAFANA_EXPLORE` | Set to `1` to show the app-wide Explore links |
| `DEV_GRAYLOG_URL_TEMPLATE` | Enables Graylog links, with this search URL template (containing `{query}`) |
| `DEV_GRAYLOG_POD_FIELD` | Graylog pod-name field (default `pod_name`) |

The `VITE_*` variables (`VITE_ARGOCD_PROJECT`, `VITE_ARGOCD_HOST`,
`VITE_ARGOCD_BASE_URL`, `VITE_REFRESH_INTERVAL`, `VITE_APP_VERSION`) are
compiled into the app. They apply to the dev server and to any build you
make yourself, but the published container image is built with only
`VITE_APP_VERSION` set. {doc}`/reference/environment-variables` lists
them.

### Testing IP-dependent features

The namespace auto-filter depends on the client's IP address. To try it
from your desk, pass an IP to `just dev`:

```bash
just dev 172.23.116.5
```

This sets `DEV_CLIENT_IP`. The dev server then reports that IP from
`/api/client-ip`, and resolves `/api/beamline` by matching it against the
CIDR ranges in `scripts/beamline-namespaces.yaml`, the same `namespaceMap`
values fragment the Helm chart uses. The fake IP is only added to those
two local endpoints, never to requests proxied to ArgoCD.

## Documentation

```bash
just docs          # Build the Sphinx docs into build/html (fails on warnings)
just docs-watch    # Rebuild and live-reload in the browser on each change
```

CI treats Sphinx warnings as errors, so run `just docs` before committing
any change under `docs/`. Every new page must be listed in a `toctree` in
its section's index page (for example `docs/how-to.md`), or the build
fails.

The docs follow the [Diataxis](https://diataxis.fr) framework:
tutorials (learning), how-to guides (tasks), explanations
(understanding) and reference (facts). Put a new page in the section that
matches what the reader is trying to do.

## Helm chart

Describe each value in `values.yaml` with `@schema` annotations; the
pre-commit hook regenerates `values.schema.json` from them. Never edit the
schema by hand, and never bump `version` in `Chart.yaml`: CI sets the
chart version from the release tag.

To render the chart locally, run `helm template helm/argocd-monitor`
with your values.

### Sealed secrets for oauth2-proxy

Two recipes create the Kubernetes Secret that the oauth2-proxy sidecar
needs (keys `client-secret` and `cookie-secret`), sealed with
[kubeseal](https://github.com/bitnami-labs/sealed-secrets), and apply it to
the cluster your `kubectl` points at:

```bash
just seal-secret-plain <namespace> <secret-name>   # prompts for the client secret
just seal-secret <namespace> <secret-name>         # reads a PGP-encrypted client secret
```

Both generate a random cookie secret. `seal-secret` decrypts the pasted
secret with your `gpg` key. Use the secret name as the chart's
`oauth2Proxy.existingSecret` value.

(dev-commit-messages)=
## Commit messages

Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/),
checked by the `conventional-pre-commit` hook. Start the summary with one
of the types the hook accepts by default: `feat`, `fix`, `docs`, `chore`,
`refactor`, `test`, `build`, `ci`, `perf`, `style` or `revert`, for
example:

```text
fix: keep the refresh token when the auth token expires
```

Keep the summary line under about 70 characters and put details in the
body.

## Typical workflow

1. Create a branch. Nothing is pushed directly to `main`; every change
   goes through a pull request, which is also what triggers CI.
2. Make your changes, with `just test-watch` or `just docs-watch` for fast
   feedback.
3. Run `just check`.
4. Commit; the pre-commit hooks run.
5. Push and open a pull request.

Releases are made by pushing a tag; see
{doc}`/explanations/ci-cd-pipeline`.
