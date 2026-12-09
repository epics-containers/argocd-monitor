import { test, expect } from "@playwright/test";
import { mockApi } from "./mock-api";

test("wide applications table fits a 1920px page without its own scrollbar", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 1000 });
  await mockApi(page);
  await page.goto("/");

  await expect(
    page.getByText("ioc-instance-with-a-long-name-0", { exact: true }),
  ).toBeVisible();
  const container = await page
    .locator('[data-slot="table-container"]')
    .boundingBox();
  const table = await page.locator('[data-slot="table"]').boundingBox();
  // No horizontal overflow: the table is no wider than its scroll container...
  expect(table!.width).toBeLessThanOrEqual(container!.width);
  // ...because the page grew past the old 80rem (1280px) cap to fit it.
  expect(container!.width).toBeGreaterThan(1280);
});
