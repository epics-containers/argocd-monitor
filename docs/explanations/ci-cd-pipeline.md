# CI/CD Pipeline

This page explains how the project's checks, builds and releases work,
from the pre-commit hooks on a developer's machine to the published
container image, Helm chart and documentation. It is the single reference
for CI, releases and pre-commit; {doc}`/tutorials/developer-workflow`
covers the day-to-day commands.

```{contents}
:local:
:depth: 2
```

## Pipeline overview

The pipeline is defined in `.github/workflows/ci.yml`, which calls six
reusable workflows (`_check.yml`, `_e2e.yml`, `_container.yml`,
`_helm.yml`, `_docs.yml` and `_release.yml`):

```{mermaid}
flowchart LR
    check --> container
    check --> helm
    check --> release
    e2e --> release
    container --> release
    helm --> release
    docs
```

It runs on every push to `main`, every pull request, and every tag.

- `container` and `helm` wait for `check` but run with `if: always()`, so
  they build even when `check` fails. That way a pull request shows image
  and chart problems alongside lint or test failures. They receive
  `publish: true` only when `check` succeeded.
- `release` runs only for tags, and only when `check`, `e2e`, `container`
  and `helm` all succeeded.
- `e2e` and `docs` run independently of the other jobs. `container` and
  `helm` do not wait for `e2e`, so a tag whose end-to-end tests fail
  still publishes its image and chart, but gets no GitHub Release.

## Check

`_check.yml` installs Node 22, runs `npm ci`, then runs four checks in
order. A failure stops the job:

1. **Registry signatures** (`npm audit signatures`) verifies the
   registry signatures and provenance attestations of every installed
   package.
2. **ESLint** (`npm run lint`).
3. **Type check** (`npx tsc --noEmit`).
4. **Unit tests with coverage** (`npm run test:coverage`), the Vitest
   suite.

`just check` runs the same lint, type check and tests locally, plus the
docs build, but not `npm audit signatures`.

## End-to-end tests

`_e2e.yml` runs the Playwright tests in `e2e/` against the Vite dev
server. No cluster is involved: the specs mock the API responses they
need. It installs Node 22 and runs `npm ci`, then:

1. Restores `~/.cache/ms-playwright` from the Actions cache, keyed on the
   installed `@playwright/test` version, so Chromium is downloaded only
   when Playwright is upgraded.
2. Installs Chromium with its system libraries
   (`npx playwright install --with-deps chromium`) on a cache miss, or
   just the system libraries (`npx playwright install-deps chromium`) on a
   hit, since those are not cached.
3. Runs `npx playwright test`. With `CI` set, Playwright always starts its
   own dev server on port 5173 rather than reusing one, and a stray
   `test.only` fails the run.
4. On failure, uploads the HTML report and the traces of failed tests as
   the `playwright-report` artifact. Open a trace with
   `npx playwright show-trace <trace.zip>`.

Locally, `just e2e` runs the same suite.

## Container image

`_container.yml` builds the image from `docker/Dockerfile`, starts it,
and checks that it answers `/healthz`:

```yaml
# from _container.yml
docker run -d --name test_container -p 8080:8080 tag_for_testing
sleep 2
docker logs test_container
curl -sf http://localhost:8080/healthz
```

The build argument `VITE_APP_VERSION` is the tag name on tag builds and
`dev` otherwise; the app shows it in its header. It is the only `VITE_*`
build argument CI passes, so the published image always uses the defaults
for the other build-time `VITE_*` variables.

The image is pushed to GitHub Container Registry
(`ghcr.io/<owner>/<repo>`) only when `publish` is true **and** the ref is a
tag. It is tagged with the git tag, unchanged (for example `1.2.3`), and
`latest`.
Pull requests and pushes to `main` build and test the image but never
publish it.

## Helm chart

`_helm.yml` lints the chart, packages it, and pushes it to an OCI
registry.

On a tag, the chart version and app version are the tag, with any
leading `v` removed:

```bash
# from _helm.yml
echo "chart_version=${GITHUB_REF_NAME#v}" >> "$GITHUB_OUTPUT"
```

So tag `1.2.3` produces chart version `1.2.3` with app version `1.2.3`.
The chart's default image tag is its app version, so the chart deploys
the image built from the same tag. This only works for tags without a
`v` prefix: the image keeps the prefix while the chart drops it, so a
chart built from tag `v1.2.3` would look for an image `1.2.3` that does
not exist. Release tags are therefore plain versions such as `1.3.0`.
On other runs the chart is packaged with the version in `Chart.yaml`,
which is never bumped by hand.

The job also uploads `helm/argocd-monitor/values.schema.json` as a
workflow artifact. Like the image, the chart is pushed (to
`oci://ghcr.io/<owner>/charts`) only when `publish` is true and the ref is
a tag:

```bash
helm install argocd-monitor oci://ghcr.io/<owner>/charts/argocd-monitor --version 1.2.3
```

## Documentation

`_docs.yml` builds this Sphinx site with
`sphinx-build --fresh-env --fail-on-warning`, so any Sphinx warning fails
the build. A page missing from every `toctree` is a warning.

- **Versioned directories.** Each build goes in a directory named after the
  ref, with characters other than letters, digits, `.`, `_` and `-`
  replaced by `_`. Tags keep their name unchanged, so tag `1.2.3` is
  published under `1.2.3/`, and `main` under `main/`.
- **Version switcher.** `.github/pages/make_switcher.py` adds the version to
  `switcher.json`, which drives the site's version drop-down.
- **Publishing.** Only builds for tags and `main` are pushed to the
  `gh-pages` branch. Pull requests build the docs but do not publish them.
- **Tag pushes** wait 60 seconds before checking out, to avoid a git
  conflict on `gh-pages` with a branch push made at the same time.

## Releases

To release, a maintainer pushes a tag:

```bash
git tag 1.2.3 && git push origin 1.2.3
```

The tag runs the whole pipeline. If `check`, `container` and `helm`
succeed, the image and chart are published; the GitHub Release also
needs `e2e`:

- the image is pushed to GHCR as `1.2.3` and `latest`;
- the chart is pushed as version `1.2.3`;
- the docs are published under `1.2.3/` (whether or not the other jobs
  succeed);
- `_release.yml` downloads the workflow artifacts and creates a **GitHub
  Release** with release notes generated from the merged pull requests.
  The artifacts, currently `values.schema.json`, are attached to the
  release. A tag name containing `a`, `b` or `rc` anywhere (for example
  `1.2.0-beta.1`) marks the release as a pre-release.

## Supply-chain hardening

Several settings reduce the risk from a compromised dependency:

- **No install scripts.** `.npmrc` sets `ignore-scripts=true`, so
  `npm install` and `npm ci` never run package lifecycle scripts, and the
  image build runs `npm ci --ignore-scripts`.
- **Signature checks.** `.npmrc` also sets `audit-signatures=true`, and CI
  runs `npm audit signatures`.
- **Dependabot with a cooldown.** `.github/dependabot.yml` checks npm, pip,
  GitHub Actions and the base images in `docker/Dockerfile` weekly (not
  the dev container's `Dockerfile`), but proposes a version
  only once it has been published for 30 days (60 for a major version).
  This gives the ecosystem time to spot a malicious release first. Minor
  and patch npm updates are grouped into one pull request.
- **CODEOWNERS.** `.github/CODEOWNERS` names a maintainer as owner of
  every path (`*`), and repeats it explicitly for the dependency manifests
  and lock files, `.npmrc`, `.github/`, `docker/` and `helm/`. It only
  forces a review when branch protection on `main` requires code-owner
  approval.
- **Pinned actions.** The two third-party actions that publish,
  `peaceiris/actions-gh-pages` (docs) and `softprops/action-gh-release`
  (releases), are pinned to a commit SHA. The others, including
  `docker/login-action` and `docker/build-push-action`, are pinned only to
  a major-version tag.

## Pre-commit hooks

`.pre-commit-config.yaml` defines hooks that run on `git commit`:

| Hook | Source | Purpose |
|------|--------|---------|
| `check-added-large-files` | pre-commit-hooks | Prevent accidental commits of large files |
| `check-yaml` | pre-commit-hooks | Validate YAML syntax (Helm templates excluded) |
| `check-merge-conflict` | pre-commit-hooks | Catch unresolved merge markers |
| `end-of-file-fixer` | pre-commit-hooks | Ensure files end with a newline |
| `eslint` | local | Lint and auto-fix JS and TS files |
| `tsc` | local | TypeScript type check |
| `helm-schema` | helm-values-schema-json | Regenerate `values.schema.json` from the `@schema` annotations in `values.yaml` |
| `gitleaks` | gitleaks | Scan for accidentally committed secrets |
| `conventional-pre-commit` | compilerla | Check the commit message follows Conventional Commits (a `commit-msg` hook) |

The `helm-schema` hook keeps the committed schema in step with
`values.yaml`. Edit the annotations in `values.yaml`, never the schema
file; if the hook rewrites the schema, stage it and commit again.

`conventional-pre-commit` runs at the `commit-msg` stage, which
`pre-commit install` does not set up by default. Run
`pre-commit install --hook-type commit-msg` once to enable it.

CI does not run pre-commit. The overlap with `just check` is deliberate:
the hooks check each commit's staged files and fix what they can, while
`just check` validates the whole project, including tests and the docs
build, without changing anything.
