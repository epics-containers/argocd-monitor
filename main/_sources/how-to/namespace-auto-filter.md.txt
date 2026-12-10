# Set up the namespace auto-filter

argocd-monitor can open the applications list already filtered to the
namespace that matches the user's computer, chosen by its IP address. For
example, the machines on a beamline can land on that beamline's namespace.
{doc}`/tutorials/getting-started` shows what users see.

The feature is off by default. It is available only with the Helm chart.

## How it works

1. With `namespaceMap.enabled: true`, the chart renders an nginx `geo` block
   that maps client IP ranges to namespaces.
2. nginx serves the result for the requesting client at
   `GET /api/beamline`, as `{"namespace":"<name>"}`. It returns an empty
   string when no range matches or the feature is off.
3. When a user opens the applications list without a `?ns=` in the address,
   or with an empty one, the frontend sets `?ns=` to that namespace. A link
   whose `?ns=` already names a namespace is left alone. If the user picks **All namespaces**, the filter stays off
   until the list is loaded again without `?ns=`, for example in a new tab.
   One exception: after landing on a link that already had `?ns=`, the first
   pick of **All namespaces** applies the mapped namespace instead.
   A link with a `?group=` (see {doc}`namespace-groups`) is also left alone,
   and clearing that group does not bring the auto-filter back.

The namespace is the Application's destination namespace, the one shown in
the **Namespace** column and the namespace menu.

## Configure the map

Put the map in a values file:

```yaml
namespaceMap:
  enabled: true
  # Forwarding layers whose X-Forwarded-For header nginx trusts,
  # usually the ingress controller's pod network.
  trustedProxies:
    - 10.0.0.0/8
  ranges:
    - { cidr: 172.23.115.0/24, namespace: i15-beamline }
    - { cidr: 172.23.116.0/24, namespace: i16-beamline }
```

The DLS deployment uses `scripts/beamline-namespaces.yaml`, which maps each
beamline's subnet to its namespace.

Each entry maps a CIDR to one namespace. When ranges overlap, nginx's `geo`
module picks the most specific range that contains the client address
(longest prefix), whatever the order of the list. For example, with an extra
`{ cidr: 172.23.0.0/16, namespace: other }` entry, `172.23.115.7` would still
get `i15-beamline`, and only addresses outside the `/24` ranges would get
`other`.

## Recover the real client IP

nginx sees the address of whatever connects to it: the ingress controller, or
the oauth2-proxy sidecar on `127.0.0.1`. To match on the user's address, it
reads `X-Forwarded-For`, trusting the header only from `127.0.0.1` (always)
and the CIDRs in `trustedProxies`. Set `trustedProxies` to the addresses your
ingress controller connects from. If it is empty, the lookup uses the ingress
controller's address instead of the user's. That usually matches no range, but
if a range contains the controller's address, every user gets that range's
namespace.

The ingress controller must itself see the user's address. Behind a cloud
load balancer that may need `externalTrafficPolicy: Local` or the PROXY
protocol on the controller.

## Check it

Open these in the user's browser:

- `/api/client-ip`: `ip` is the address nginx matches against the ranges,
  after applying `trustedProxies`. `forwardedFor` is the raw
  `X-Forwarded-For` header. If `ip` is the ingress controller's address,
  `trustedProxies` does not cover it.
- `/api/beamline`: the namespace nginx chose.

The IP address in the app's header is the first `X-Forwarded-For` entry, so it
can show the user's address even when the lookup does not use it.

## Try it in development

The Vite dev server mimics `/api/beamline`. Pass an IP address to
`just dev` to pretend the browser has it:

```bash
just dev 172.23.115.5
```

The dev server then matches that address against the ranges in
`scripts/beamline-namespaces.yaml` (the same shape as the Helm values), so
this example resolves to `i15-beamline`. It
takes the first matching entry, not the longest prefix, so avoid
overlapping ranges there. Without an IP address, `/api/beamline` returns the
value of `VITE_DEV_BEAMLINE` from `.env`, empty by default. See
{doc}`/reference/environment-variables`.
