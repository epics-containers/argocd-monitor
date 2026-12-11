# Grant ArgoCD permissions

argocd-monitor has no permissions of its own. Every request goes to the ArgoCD
API as the person using it, so ArgoCD's RBAC decides what each user can see and
do. This page lists the permissions each feature needs, for ArgoCD
administrators who write `argocd-rbac-cm`.

## Whose permissions apply

That depends on the authentication mode (see {doc}`authentication-modes`):

- **Manual token:** the ArgoCD account whose token the user pasted.
- **oauth2-proxy:** the signed-in SSO user, with the groups in their ID token.
- **Anonymous:** ArgoCD's `policy.default` role, the same for everyone.

## What each feature needs

| Feature | ArgoCD API call | Permission |
|---|---|---|
| Applications list | `GET /api/v1/applications` | `applications, get`. The list shows only the Applications the user may get. |
| Application page, pods, workload labels | `GET /api/v1/applications/<app>`, `.../resource-tree`, `.../resource` | `applications, get` |
| Pod logs | `GET /api/v1/applications/<app>/logs` | `logs, get` (see below) |
| Restart a pod, **Restart all** | `DELETE /api/v1/applications/<app>/resource?kind=Pod...` | `applications, delete`, or a fine-grained `delete/...` action (see below) |
| **Stop** / **Start** | `GET /api/v1/applications/<parent>` and `PUT /api/v1/applications/<parent>/spec` | `applications, get` and `applications, update` on the parent (see below) |
| Views with `exec` sources | `/terminal` (WebSocket), `.../resource-tree`, `.../resource` | `applications, get` and `exec, create` (see below) |
| User name in the header | `GET /api/v1/session/userinfo` | None |
| Token refresh (manual mode) | `POST /api/v1/session` | None |

Grafana and Graylog links open other servers in the browser. argocd-monitor
does not check access to them; those servers apply their own.

### Logs

ArgoCD 2.4 added the `logs` RBAC resource. In 2.4 to 2.x it is enforced only
when `server.rbac.log.enforce.enable` is set in `argocd-cm`; before that,
`applications, get` was enough. From ArgoCD 3.0 it is always enforced, so
grant `logs, get` explicitly on any current version.

### Pod restart

argocd-monitor restarts a pod by deleting it through ArgoCD, and the pod's
controller recreates it. How ArgoCD checks the delete depends on the version:

- **ArgoCD 2.x:** `applications, delete` on the Application allows deleting
  its resources. It also allows deleting the Application itself.
- **ArgoCD 3.x:** by default `applications, delete` covers only the
  Application, not the resources it manages. Grant the fine-grained action for
  pods instead, `delete/<group>/<kind>/<namespace>/<name>`:
  `delete/*/Pod/*/*`. Setting `server.rbac.disableApplicationFineGrainedRBACInheritance`
  to `false` in `argocd-cm` restores the 2.x behaviour.

Check the RBAC page of the ArgoCD documentation for your version.

### Stop and Start

Stop and Start set a Helm parameter on the service's parent Application with
ArgoCD's `UpdateSpec` call; see {doc}`stoppable-services`. ArgoCD checks that
call as `applications, update`, so grant `applications, get` and
`applications, update` on the parent Applications. `update` allows any change
to the Application's spec, so narrow the object to the parents you want users
to stop and start. Despite the name, ArgoCD's `override` action does not cover
this Helm parameter override: it governs syncing with local manifests or a
different revision.

### Views with exec sources

A view's `exec` source runs a fixed command in a pod through ArgoCD's pod
terminal (see {doc}`views`). ArgoCD allows that only when `exec.enabled` is
`"true"` in `argocd-cm` and the user's role has `exec, create` on the
Application, for example `p, role:x, exec, create, */*, allow`. Without it
the view's source cells stay empty (see the troubleshooting section of
{doc}`views`); the rest of argocd-monitor is unaffected. `exec, create` lets
the user open any shell in those pods through the ArgoCD UI too, so grant it
only where that is wanted.
Views with only `http` sources need no extra permission.

## Example policy

A role that can use every feature, bound to an SSO group:

```text
p, role:argocd-monitor, applications, get, */*, allow
p, role:argocd-monitor, logs, get, */*, allow
# ArgoCD 3.x: restart pods without the right to delete the Application
p, role:argocd-monitor, applications, delete/*/Pod/*/*, */*, allow
# ArgoCD 2.x: use this line instead of the one above
# p, role:argocd-monitor, applications, delete, */*, allow
p, role:argocd-monitor, applications, update, */*, allow
g, my-sso-group, role:argocd-monitor
```

The object `*/*` is `<project>/<application>`. Narrow it to the projects
and Applications each group should manage. For a read-only role, keep the
first two `p` lines and the `g` line, and drop the other `p` lines.

(anonymous-access)=

## Anonymous read-only access

With anonymous mode, nobody signs in, and every request gets ArgoCD's
`policy.default` role. Set `users.anonymous.enabled: "true"` in `argocd-cm`
and give `policy.default` only read permissions, for example:

```yaml
# argocd-rbac-cm
data:
  policy.default: role:readonly
```

`role:readonly` includes `applications, get` and `logs, get`. Restart, Stop
and Start then fail with `403`. `policy.default` also applies to every
signed-in ArgoCD user, so anything you grant it, everyone gets.
{doc}`authentication-modes` shows how to turn on anonymous mode in
argocd-monitor.
