# Set up a Development Environment

This tutorial gets you from a fresh clone to the app running on the Vite
dev server against a real ArgoCD instance. It is for people who want to
change argocd-monitor itself. To deploy it for your users, see
{doc}`/how-to/helm-deployment` instead.

## Option 1: the dev container (recommended)

The repository includes a [Dev Container](https://containers.dev/)
definition with every tool already set up.

### Prerequisites

- [Podman](https://podman.io/) (rootless, recommended) or
  [Docker](https://www.docker.com/get-started/), installed and running
- [VS Code](https://code.visualstudio.com/) with the
  [Dev Containers extension](https://marketplace.visualstudio.com/items?itemName=ms-vscode-remote.remote-containers)

### Open the project in the container

1. Clone the repository and open the folder in VS Code.
2. When VS Code offers **Reopen in Container**, accept it.
3. Wait for the first build. This takes a few minutes.

The container image (`.devcontainer/Dockerfile`) builds on the
`ubuntu-devcontainer` base image, which provides Python and `uv`, and adds
Node.js 22, `just`, the GitHub CLI (`gh`), Helm and the
helm-values-schema-json plugin.

When the container is first created, `.devcontainer/postCreate.sh`:

- installs the Claude Code CLI;
- runs `npm install` for the JavaScript dependencies;
- runs `uv sync --all-extras`, which installs pre-commit and the Sphinx
  documentation tools into a Python virtual environment that is already
  on your `PATH`;
- runs `pre-commit install --install-hooks` to set up the git hooks.

Each time the container starts, `.devcontainer/postStart.sh` removes any
git credential helper and any rewrite of GitHub URLs to SSH that VS Code
copied in from your host's git configuration. It then registers the
GitHub CLI as the credential helper if `gh` is already logged in. To log
`gh` in, run `just gh-auth` and paste a fine-grained personal access
token. The token is kept in a volume for this repository, so it survives
container rebuilds.

The container also disables SSH agent forwarding (`SSH_AUTH_SOCK` is
empty), keeps caches for uv, pre-commit and the virtual environment in a
shared `/cache` volume, and mounts the clone's parent directory at
`/workspaces`, so sibling repositories are visible beside this one.

## Option 2: without a dev container

You need:

- Node.js 22 and npm
- [uv](https://docs.astral.sh/uv/), for the docs tools and pre-commit
- optionally [just](https://just.systems/), to use the recipes in the
  `justfile`; each recipe is a short command you can also run by hand

Then, from the repository root:

```bash
npm ci
uv sync --extra docs
uv run pre-commit install --install-hooks
```

`npm ci` installs exactly the versions in `package-lock.json`. The
repository's `.npmrc` stops npm running package install scripts.

## Point the dev server at your ArgoCD

The dev server proxies `/api/` and `/auth/` to ArgoCD. The target is
**hard-coded** to `https://argocd.diamond.ac.uk` in `vite.config.ts`, in
two places in `createProxyConfig()`: the `target` URL and the `Host`
header set on each proxied request. To use any other ArgoCD instance,
edit both lines locally, and do not commit the change:

```ts
target: 'https://argocd.example.com',
// ...
proxyReq.setHeader('Host', 'argocd.example.com');
```

The proxy does not verify ArgoCD's TLS certificate (`secure: false`).

## Get an ArgoCD token

The app authenticates with an ArgoCD auth token. Get one with the
[ArgoCD CLI](https://argo-cd.readthedocs.io/en/stable/cli_installation/):

1. Log in through your ArgoCD single sign-on:

   ```bash
   argocd login <your-argocd-host> --sso
   ```

   Add `--grpc-web` if your ArgoCD sits behind an ingress that does not
   pass gRPC.
2. Read the `auth-token` (and `refresh-token`) for that server from
   `~/.config/argocd/config`.

If you use a local ArgoCD account that has the `apiKey` capability, you
can instead create a long-lived token with
`argocd account generate-token`.

## Run the app

1. Copy the example environment file:

   ```bash
   cp .env.example .env
   ```

   Setting `ARGOCD_AUTH_TOKEN` in `.env` is optional; see
   {doc}`developer-workflow` for what it and the other variables do.
2. Start the dev server:

   ```bash
   just dev
   ```

3. Open `http://localhost:5173`. The login dialog appears. Paste your
   auth token, and optionally the refresh token, and click **Connect**.

The dev server has no `/api/auth-mode` endpoint, so the app always runs in
manual token mode during development.

## Next steps

- {doc}`developer-workflow` covers checks, tests, docs and commits.
- {doc}`/explanations/architecture` explains how the pieces fit together.
