#!/bin/bash
# Check that nginx's /terminal location hands ArgoCD the argocd.token cookie.
#
# Usage: docker/test-terminal-proxy.sh <nginx-base-url>
#
# Starts a stand-in ArgoCD on 127.0.0.1:9000 that answers every request with
# the Cookie header it received. nginx must already be running with its ArgoCD
# URL set to http://127.0.0.1:9000 (CI does this for the container image and
# for the Helm chart's rendered config).
set -euo pipefail

nginx_url="${1:?usage: $0 <nginx-base-url>}"

python3 - <<'EOF' &
from http.server import BaseHTTPRequestHandler, HTTPServer


class Echo(BaseHTTPRequestHandler):
    def do_GET(self):
        body = (self.headers.get("Cookie") or "").encode()
        self.send_response(200)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


HTTPServer(("127.0.0.1", 9000), Echo).serve_forever()
EOF
echo_pid=$!
trap 'kill $echo_pid' EXIT
sleep 1

fail=0
check() {
    local name="$1" want="$2"
    shift 2
    local got
    got=$(curl -sf --max-time 10 "$@" "$nginx_url/terminal?pod=p-0&container=c")
    if [ "$got" = "$want" ]; then
        echo "ok: $name"
    else
        echo "FAIL: $name: upstream got Cookie '$got', want '$want'"
        fail=1
    fi
}

# The browser's Origin for a page served by this nginx.
origin="${nginx_url%/}"
ws=(-H "Connection: Upgrade" -H "Upgrade: websocket" -H "Origin: $origin")
check "bearer header becomes the cookie" "argocd.token=abc.def" \
    "${ws[@]}" -H "Authorization: Bearer abc.def" -H "Cookie: _oauth2_proxy=x"
check "cookies pass through without a header" "argocd.token=xyz; other=1" \
    "${ws[@]}" -H "Cookie: argocd.token=xyz; other=1"

# Cross-site WebSocket hijacking: a page on another origin must be refused.
status() {
    local name="$1" want="$2"
    shift 2
    local got
    got=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$@" "$nginx_url/terminal?pod=p-0&container=c")
    if [ "$got" = "$want" ]; then
        echo "ok: $name"
    else
        echo "FAIL: $name: HTTP $got, want $want"
        fail=1
    fi
}
status "foreign Origin is refused" 403 \
    -H "Connection: Upgrade" -H "Upgrade: websocket" -H "Origin: https://evil.example.com" \
    -H "Authorization: Bearer abc.def"
status "missing Origin is refused" 403 -H "Authorization: Bearer abc.def"
status "same Origin passes" 200 "${ws[@]}" -H "Authorization: Bearer abc.def"
exit $fail
