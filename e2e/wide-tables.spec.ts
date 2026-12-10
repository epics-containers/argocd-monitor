import { test, expect, type Locator, type Page } from "@playwright/test";
import { mockApi, wideApplications } from "./mock-api";

async function box(locator: Locator) {
  const b = await locator.boundingBox();
  if (!b) throw new Error("element has no bounding box");
  return b;
}

/** The header's content and <main> share the same edges (both are px-4). */
async function expectHeaderAlignedWithMain(page: Page) {
  const header = await box(page.locator("header > div"));
  const main = await box(page.locator("main"));
  expect(Math.abs(header.x - main.x)).toBeLessThanOrEqual(2);
  expect(
    Math.abs(header.x + header.width - (main.x + main.width)),
  ).toBeLessThanOrEqual(2);
}

/** Whether an element's content is wider than it (clipped or scrolling). */
const OVERFLOWS = (el: { scrollWidth: number; clientWidth: number }) =>
  el.scrollWidth > el.clientWidth;

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1000 });
});

test("wide applications table spans the content width without its own scrollbar", async ({
  page,
}) => {
  await mockApi(page);
  await page.goto("/");
  await expect(
    page.getByText("ioc-instance-with-a-long-name-0", { exact: true }),
  ).toBeVisible();

  const main = await box(page.locator("main"));
  const container = await box(page.locator('[data-slot="table-container"]'));
  const table = await box(page.locator('[data-slot="table"]'));
  expect(table.width).toBeLessThanOrEqual(container.width);
  const padding = 16; // px-4
  expect(Math.abs(container.x - (main.x + padding))).toBeLessThanOrEqual(2);
  expect(
    Math.abs(container.width - (main.width - 2 * padding)),
  ).toBeLessThanOrEqual(2);
  await expectHeaderAlignedWithMain(page);
});

test("descriptions show in full on a wide window", async ({ page }) => {
  await mockApi(page);
  await page.goto("/");
  const description = page.getByText("Motion controller 0 for the sample stage");
  await expect(description).toBeVisible();
  expect(await description.evaluate(OVERFLOWS)).toBe(false);
});

test("a narrow window scrolls the page, not the table", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 800 });
  await mockApi(page);
  await page.goto("/");
  const description = page.getByText("Motion controller 0 for the sample stage");
  await expect(description).toBeVisible();

  // Description gives up its width first, clipping with an ellipsis.
  expect(await description.evaluate(OVERFLOWS)).toBe(true);
  // Then the document overflows, so the browser's own scrollbar is used...
  expect(
    await page.evaluate<boolean>(
      "document.documentElement.scrollWidth > window.innerWidth",
    ),
  ).toBe(true);
  // ...and the table has no scroll container of its own.
  const container = page.locator('[data-slot="table-container"]');
  expect(await container.evaluate(OVERFLOWS)).toBe(false);
  // The table's border still goes round the whole table.
  const border = await box(container.locator(".."));
  const table = await box(page.locator('[data-slot="table"]'));
  expect(border.x + border.width).toBeGreaterThanOrEqual(table.x + table.width);
});

test("page width does not change while applications load or are filtered out", async ({
  page,
}) => {
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  await mockApi(page);
  await page.route(
    (url) => url.pathname === "/api/v1/applications",
    async (route) => {
      await released;
      await route.fulfill({
        json: { items: wideApplications(), metadata: {} },
      });
    },
  );
  await page.goto("/");

  await expect(page.getByText("Loading applications...")).toBeVisible();
  const loading = await box(page.locator("main"));
  release();
  await expect(
    page.getByText("ioc-instance-with-a-long-name-0", { exact: true }),
  ).toBeVisible();
  const loaded = await box(page.locator("main"));
  await page.getByPlaceholder("Search applications...").fill("no-such-app");
  await expect(page.getByText("No applications found.")).toBeVisible();
  const empty = await box(page.locator("main"));

  expect(loaded.width).toBe(loading.width);
  expect(empty.width).toBe(loading.width);
});

test("logs page lines up with the header and long lines scroll inside the viewer", async ({
  page,
}) => {
  await mockApi(page);
  const longLine = "a very long log line that goes on and on ".repeat(40);
  await page.route(
    (url) => url.pathname.endsWith("/logs"),
    (route) =>
      route.fulfill({
        body: JSON.stringify({ result: { content: longLine } }) + "\n",
      }),
  );
  await page.goto(
    "/apps/app/logs/pod-0?appNamespace=argocd&namespace=beamline-namespace-00",
  );
  await expect(page.getByText(longLine.trim())).toBeVisible();

  const pageWidth = await page.evaluate<number>(
    "document.documentElement.scrollWidth",
  );
  expect(pageWidth).toBeLessThanOrEqual(1920);
  await expectHeaderAlignedWithMain(page);
});
