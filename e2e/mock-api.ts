import type { Page } from "@playwright/test";

/** One application per namespace, with enough labels to make the table wide. */
export function wideApplications(count = 60) {
  return Array.from({ length: count }, (_, i) => {
    const ns = `beamline-namespace-${String(i).padStart(2, "0")}`;
    return {
      metadata: {
        name: `ioc-instance-with-a-long-name-${i}`,
        namespace: "argocd",
        labels: {
          "argocd.argoproj.io/instance": ns,
          "ec_service": "true",
          "is_ioc": "true",
          "location": `bl${String(i).padStart(2, "0")}i`,
          "rollout-group": "experiment-hall-north",
          "maintainer": "controls-group-long-team-name",
        },
        annotations: {
          "epics-containers.github.io/description": `Motion controller ${i} for the sample stage`,
        },
      },
      spec: {
        project: "default",
        source: {
          repoURL: "https://github.com/epics-containers/example-services",
          targetRevision: "2026.12.1-long-revision-tag",
        },
        destination: { namespace: ns },
      },
      status: {
        health: { status: "Healthy" },
        sync: { status: "Synced", revision: "abc" },
        operationState: { finishedAt: "2026-12-01T10:00:00Z" },
      },
    };
  });
}

/** Serve a mocked ArgoCD API: anonymous auth and a wide application list.
 *  `groups` is served at /api/groups-config (none by default). */
export async function mockApi(
  page: Page,
  apps: unknown[] = wideApplications(),
  groups: { name: string; namespaces: string[] }[] = [],
) {
  const api = (path: string) => (url: URL) => url.pathname === path;
  // Match on pathname: a "**/api/**" glob would also catch Vite's /src/api/*.ts.
  await page.route(
    (url) => url.pathname.startsWith("/api/"),
    (route) => route.fulfill({ status: 404, body: "not mocked" }),
  );
  await page.route(api("/api/auth-mode"), (route) =>
    route.fulfill({ json: { mode: "anonymous" } }),
  );
  await page.route(api("/api/beamline"), (route) =>
    route.fulfill({ json: { namespace: "" } }),
  );
  await page.route(api("/api/groups-config"), (route) =>
    route.fulfill({ json: { groups } }),
  );
  await page.route(api("/api/v1/applications"), (route) =>
    route.fulfill({ json: { items: apps, metadata: {} } }),
  );
}
