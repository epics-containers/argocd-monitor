import { test, expect, type Page } from "@playwright/test";
import { BLUEAPI_VIEW } from "../src/test/fixtures/blueapi-view";
import { mockApi } from "./mock-api";
import { expectPageScrollsNotTable } from "./page-scroll";
import p47 from "../src/test/fixtures/terminal-p47.json" with { type: "json" };

// A /blueapi view against a mocked ArgoCD: the applications list, the
// resource tree, the pod manifest and the /terminal WebSocket (replaying
// output captured from p47-blueapi-0).

const NS = "p47-beamline";

async function mockArgocd(
  page: Page,
  views: unknown[],
  apps: unknown[] = appList.items,
  groups: { name: string; namespaces: string[] }[] = [],
) {
  await mockApi(page, apps, groups);
  await page.route(
    (url) => url.pathname === "/api/views-config",
    (route) => route.fulfill({ json: { views } }),
  );
  await page.route(
    (url) => url.pathname === "/api/v1/applications/p47-blueapi/resource-tree",
    (route) => route.fulfill({ json: tree }),
  );
  await page.route(
    (url) => url.pathname === "/api/v1/applications/p47-blueapi/resource",
    (route) => route.fulfill({ json: { manifest: JSON.stringify(pod) } }),
  );
}

const appList = {
  metadata: {},
  items: [
    {
      metadata: { name: "p47-blueapi", namespace: NS },
      spec: { project: NS, destination: { namespace: NS } },
      status: {
        health: { status: "Healthy" },
        sync: { status: "Synced" },
        resources: [{ kind: "StatefulSet", name: "p47-blueapi", namespace: NS, version: "v1" }],
      },
    },
  ],
};
const tree = {
  nodes: [
    { kind: "StatefulSet", name: "p47-blueapi", namespace: NS, version: "v1", group: "apps" },
    {
      kind: "Pod",
      name: "p47-blueapi-0",
      namespace: NS,
      version: "v1",
      parentRefs: [{ kind: "StatefulSet", name: "p47-blueapi", namespace: NS }],
    },
  ],
};
const pod = {
  apiVersion: "v1",
  kind: "Pod",
  metadata: { name: "p47-blueapi-0", namespace: NS },
  spec: {
    containers: [
      {
        name: "blueapi",
        image: "ghcr.io/diamondlightsource/blueapi:1.4.0",
        volumeMounts: [{ name: "scratch-host", mountPath: "/workspaces" }],
      },
    ],
  },
  status: {
    phase: "Running",
    containerStatuses: [{ name: "blueapi", ready: true, restartCount: 1, state: { running: {} } }],
  },
};

test("a view lists matching workloads with data read through the pod terminal", async ({ page }) => {
  await mockArgocd(page, [BLUEAPI_VIEW]);
  const sent: unknown[] = [];
  let url = "";
  await page.routeWebSocket(/\/terminal\?/, (ws) => {
    url = ws.url();
    ws.onMessage((m) => {
      const msg = JSON.parse(String(m)) as { operation: string };
      sent.push(msg);
      if (msg.operation === "stdin") for (const chunk of p47.chunks) ws.send(JSON.stringify({ operation: "stdout", data: chunk }));
    });
  });

  await page.goto("/");
  await page.getByRole("navigation").getByRole("link", { name: "blueapi", exact: true }).click();
  await expect(page).toHaveURL(/\/blueapi$/);

  const row = page.getByTestId("view-row-p47-blueapi");
  await expect(row.getByText("dodal")).toBeVisible();
  await expect(row.getByText("1.4.0")).toBeVisible();
  await expect(row.getByText("b012bbb")).toBeVisible();
  await expect(page.getByText("htss-rig-bluesky")).toBeVisible();

  const params = new URL(url).searchParams;
  expect(params.get("appNamespace")).toBe(NS);
  expect(params.get("pod")).toBe("p47-blueapi-0");
  expect(params.get("container")).toBe("blueapi");
  expect(sent[0]).toEqual({ operation: "resize", cols: 500, rows: 50 });
  expect((sent[1] as { data: string }).data).toContain("for r in /workspaces/*/;");

  await row.getByRole("button", { name: "Expand" }).click();
  await expect(page.getByText("https://github.com/DiamondLightSource/dodal.git")).toBeVisible();
});

test("an invalid view shows its errors and the rest of the app still works", async ({ page }) => {
  await mockArgocd(page, [{ ...BLUEAPI_VIEW, sources: [{ name: "repos", type: "ssh" }] }]);
  await page.goto("/blueapi");
  await expect(page.getByRole("alert")).toContainText('type must be http or exec, got "ssh"');
  await page.getByRole("button", { name: /ArgoCD Monitor/ }).click();
  await expect(page.getByRole("heading", { name: "Applications" })).toBeVisible();
});

test("a view too wide for the window scrolls the page, not the table", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await mockArgocd(page, [BLUEAPI_VIEW]);
  await page.routeWebSocket(/\/terminal\?/, () => {});
  await page.goto("/blueapi");
  await expect(page.getByTestId("view-row-p47-blueapi")).toBeVisible();
  await expectPageScrollsNotTable(page, page.getByRole("heading", { name: "blueapi" }));
});

test("no views: no header links, as before", async ({ page }) => {
  await mockArgocd(page, []);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Applications" })).toBeVisible();
  await expect(page.getByRole("navigation")).toHaveCount(0);
});

test("the Group and namespace filters work on a view as on the applications list", async ({ page }) => {
  // A second beamline's blueapi; only p47's pod data is mocked, which is
  // enough here as rows come from the applications list.
  const i22 = structuredClone(appList.items[0]);
  i22.metadata = { name: "i22-blueapi", namespace: "i22-beamline" };
  i22.spec.destination.namespace = "i22-beamline";
  i22.status.resources = [{ kind: "StatefulSet", name: "i22-blueapi", namespace: "i22-beamline", version: "v1" }];
  await mockArgocd(page, [BLUEAPI_VIEW], [...appList.items, i22], [
    { name: "Soft Condensed Matter", namespaces: [NS] },
    { name: "Macromolecular Crystallography", namespaces: ["i22-beamline"] },
  ]);
  await page.routeWebSocket(/\/terminal\?/, () => {});
  const rows = page.getByTestId(/^view-row-/);
  const count = page.getByText(/^\d+ workload\(s\)$/);
  const search = () => new URL(page.url()).search;
  const choose = async (dropdown: string, option: string) => {
    await page.getByRole("combobox", { name: dropdown }).click();
    await page.getByRole("option", { name: option, exact: true }).click();
  };

  await page.goto("/blueapi?group=Soft+Condensed+Matter");
  await expect(count).toHaveText("1 workload(s)");
  await expect(rows).toHaveCount(1);
  await expect(page.getByTestId("view-row-p47-blueapi")).toBeVisible();

  // Choosing a namespace resets the group.
  await choose("Namespace", "i22-beamline");
  await expect(page.getByTestId("view-row-i22-blueapi")).toBeVisible();
  await expect(rows).toHaveCount(1);
  await expect.poll(search).toBe("?ns=i22-beamline");
  await expect(page.getByRole("combobox", { name: "Group" })).toHaveText(/All groups/);

  // Choosing a group resets the namespace.
  await choose("Group", "Soft Condensed Matter");
  await expect.poll(search).toBe("?group=Soft+Condensed+Matter");
  await expect(page.getByTestId("view-row-p47-blueapi")).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Namespace" })).toHaveText(/All namespaces/);

  // The menu stays open, so a second group can be ticked: rows are the union.
  await page.getByRole("option", { name: "Macromolecular Crystallography" }).click();
  await expect.poll(search).toBe("?group=Soft+Condensed+Matter&group=Macromolecular+Crystallography");
  await expect(rows).toHaveCount(2);
  await expect(page.getByRole("combobox", { name: "Group" })).toHaveText(/2 groups/);
});
