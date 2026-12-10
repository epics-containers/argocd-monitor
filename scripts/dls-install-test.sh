#!/bin/bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

helm upgrade --install test-argocd-monitor oci://ghcr.io/epics-containers/charts/argocd-monitor \
    --version 1.6.0-beta.1 \
    --namespace argocd-monitor \
    -f "$SCRIPT_DIR/beamline-namespaces.yaml" \
    -f "$SCRIPT_DIR/observability.yaml" \
    -f "$SCRIPT_DIR/views/blueapi.yaml" \
    -f "$SCRIPT_DIR/groups.yaml" \
    --set oauth2Proxy.enabled=true \
    --set oauth2Proxy.clientId=argocd-monitor-test \
    --set oauth2Proxy.issuerUrl=https://argocd.diamond.ac.uk/api/dex \
    --set oauth2Proxy.existingSecret=test-argocd-monitor-oauth2 \
    --set ingress.enabled=true \
    --set ingress.host=test-argocd-monitor.diamond.ac.uk \
    --set argocd.url=https://argocd.diamond.ac.uk \
    --set 'oauth2Proxy.extraArgs[0]=--scope=openid profile email audience:server:client_id:argocd' \
    --set 'oauth2Proxy.extraArgs[1]=--redirect-url=https://test-argocd-monitor.diamond.ac.uk/oauth2/callback' \
    --set 'oauth2Proxy.extraArgs[2]=--cookie-name=_oauth2_proxy_monitor' \
    --set 'oauth2Proxy.extraArgs[3]=--api-route=/api/' \
    --set 'oauth2Proxy.extraArgs[4]=--prompt=login'
