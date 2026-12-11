# Run all checks before committing (lint, test, docs in parallel)
check:
    #!/bin/bash
    set -euo pipefail
    just lint & pid_lint=$!
    just test & pid_test=$!
    just docs & pid_docs=$!
    fail=0
    wait $pid_lint  || fail=1
    wait $pid_test  || fail=1
    wait $pid_docs  || fail=1
    exit $fail


# language specific features ###################################################

# ESLint + TypeScript type check
lint:
    npm run lint
    npx tsc --noEmit

# Run vitest with coverage
test:
    npm run test:coverage

# Run vitest in watch mode
test-watch:
    npm run test:watch

# Start Vite dev server. Optional IP spoofs X-Forwarded-For on local /api/*
# endpoints (e.g. /api/client-ip, /api/beamline) so IP-dependent features
# like the namespace auto-filter can be exercised off the real subnet.
# Example: `just dev 172.23.116.5` → /api/beamline resolves to i16-beamline.
dev ip="":
    DEV_CLIENT_IP="{{ip}}" npm run dev

# Production build
build:
    npm run build

# Run Playwright E2E smoke tests (skips the browser install if PLAYWRIGHT_BROWSERS_PATH is set)
e2e:
    #!/bin/bash
    set -euo pipefail
    if [ -z "${PLAYWRIGHT_BROWSERS_PATH:-}" ]; then
        npx playwright install --with-deps chromium
    fi
    npm run test:e2e

# generic development tasks ####################################################

# Build Sphinx documentation
docs:
    uv run --extra docs sphinx-build --fresh-env --show-traceback --fail-on-warning --keep-going docs build/html

# Auto-rebuild docs on change
docs-watch:
    uv run --extra docs sphinx-autobuild --show-traceback --watch README.md --watch helm/argocd-monitor docs build/html

# Run pre-commit hooks on all files
pre-commit:
    uv run pre-commit run --all-files --show-diff-on-failure

# Create a SealedSecret for oauth2-proxy (plaintext client secret)
seal-secret-plain namespace secret-name:
    #!/bin/bash
    set -euo pipefail
    read -sp "Client secret: " client_secret && echo
    cookie_secret=$(openssl rand -hex 16)
    echo "Creating SealedSecret '{{secret-name}}' in namespace '{{namespace}}'..."
    kubectl create secret generic {{secret-name}} \
        --namespace="{{namespace}}" \
        --from-literal=client-secret="$client_secret" \
        --from-literal=cookie-secret="$cookie_secret" \
        --dry-run=client -o json \
    | kubeseal --format yaml \
        --namespace="{{namespace}}" \
    | kubectl apply -f -
    echo "SealedSecret '{{secret-name}}' applied to namespace '{{namespace}}'"

# Create a SealedSecret for oauth2-proxy (PGP-encrypted client secret)
seal-secret namespace secret-name:
    #!/bin/bash
    set -euo pipefail
    echo "Paste your PGP-encrypted client secret, then press Ctrl-D:"
    encrypted=$(cat)
    echo ""
    echo "Decrypting client secret..."
    client_secret=$(echo "$encrypted" | gpg --decrypt --quiet 2>/dev/null)
    cookie_secret=$(openssl rand -hex 16)
    echo "Creating SealedSecret '{{secret-name}}' in namespace '{{namespace}}'..."
    kubectl create secret generic {{secret-name}} \
        --namespace="{{namespace}}" \
        --from-literal=client-secret="$client_secret" \
        --from-literal=cookie-secret="$cookie_secret" \
        --dry-run=client -o json \
    | kubeseal --format yaml \
        --namespace="{{namespace}}" \
    | kubectl apply -f -
    echo "SealedSecret '{{secret-name}}' applied to namespace '{{namespace}}'"

# Authenticate gh CLI with a GitHub PAT (token not stored in shell history)
gh-auth:
    #!/bin/bash
    read -sp "GitHub PAT: " t && echo
    echo "$t" | gh auth login --with-token
    unset t
    gh auth setup-git
    gh auth status
