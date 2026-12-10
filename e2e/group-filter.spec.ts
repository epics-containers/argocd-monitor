import { test, expect, type Page } from "@playwright/test";
import { mockApi, wideApplications } from "./mock-api";

const ns = (i: number) => `beamline-namespace-${String(i).padStart(2, "0")}`;
const app = (i: number) => `ioc-instance-with-a-long-name-${i}`;

const groups = [
  { name: "Magnetic Materials", namespaces: [ns(0), ns(1)] },
  { name: "Imaging & Microscopy", namespaces: [ns(2)] },
];

const count = (page: Page) => page.getByText(/^\d+ application\(s\)$/);

const expectSearch = (page: Page, search: string) =>
  expect.poll(() => new URL(page.url()).search).toBe(search);

async function choose(page: Page, dropdown: string, option: string) {
  await page.getByRole("combobox", { name: dropdown }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

test("group and namespace filters reset each other and round-trip ?group=", async ({
  page,
}) => {
  await mockApi(page, wideApplications(5), groups);
  await page.goto("/");
  await expect(count(page)).toHaveText("5 application(s)");

  await choose(page, "Group", "Magnetic Materials");
  await expect(count(page)).toHaveText("2 application(s)");
  await expect(page.getByText(app(0), { exact: true })).toBeVisible();
  await expect(page.getByText(app(2), { exact: true })).toBeHidden();
  await expectSearch(page, "?group=Magnetic+Materials");

  // Choosing a namespace resets the group.
  await choose(page, "Namespace", ns(2));
  await expect(count(page)).toHaveText("1 application(s)");
  await expectSearch(page, `?ns=${ns(2)}`);
  await expect(page.getByRole("combobox", { name: "Group" })).toHaveText(
    /All groups/,
  );

  // Choosing a group resets the namespace.
  await choose(page, "Group", "Imaging & Microscopy");
  await expectSearch(page, "?group=Imaging+%26+Microscopy");
  await expect(page.getByRole("combobox", { name: "Namespace" })).toHaveText(
    /All namespaces/,
  );

  // The URL alone restores the filter.
  await page.goto("/?group=Magnetic+Materials");
  await expect(count(page)).toHaveText("2 application(s)");
  await expect(page.getByRole("combobox", { name: "Group" })).toHaveText(
    /Magnetic Materials/,
  );
});

test("no Group dropdown when no groups are configured", async ({ page }) => {
  await mockApi(page, wideApplications(5));
  await page.goto("/");
  await expect(count(page)).toHaveText("5 application(s)");
  await expect(page.getByRole("combobox", { name: "Namespace" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Group" })).toHaveCount(0);
});
