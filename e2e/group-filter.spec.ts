import { test, expect, type Page } from "@playwright/test";
import { mockApi, wideApplications } from "./mock-api";

const ns = (i: number) => `beamline-namespace-${String(i).padStart(2, "0")}`;
const app = (i: number) => `ioc-instance-with-a-long-name-${i}`;

const groups = [
  { name: "Magnetic Materials", namespaces: [ns(0), ns(1)] },
  { name: "Imaging & Microscopy", namespaces: [ns(2)] },
  { name: "Spectroscopy", namespaces: [ns(1), ns(3)] },
];

const count = (page: Page) => page.getByText(/^\d+ application\(s\)$/);

const expectSearch = (page: Page, search: string) =>
  expect.poll(() => new URL(page.url()).search).toBe(search);

async function choose(page: Page, dropdown: string, option: string) {
  await page.getByRole("combobox", { name: dropdown }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
  // The Group menu stays open for more ticks.
  await page.keyboard.press("Escape");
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

test("ticked groups show their union and round-trip as repeated ?group=", async ({
  page,
}) => {
  await mockApi(page, wideApplications(5), groups);
  await page.goto(`/?ns=${ns(4)}`);
  await expect(count(page)).toHaveText("1 application(s)");
  const group = page.getByRole("combobox", { name: "Group" });

  // Tick two groups in one go; ns(1) is in both and shows once.
  await group.click();
  await page.getByRole("option", { name: "Magnetic Materials" }).click();
  await page.getByRole("option", { name: "Spectroscopy" }).click();
  await page.keyboard.press("Escape");
  await expect(count(page)).toHaveText("3 application(s)");
  await expect(page.getByText(app(1), { exact: true })).toHaveCount(1);
  await expect(page.getByText(app(3), { exact: true })).toBeVisible();
  await expectSearch(page, "?group=Magnetic+Materials&group=Spectroscopy");
  await expect(group).toHaveText(/2 groups/);
  await expect(group).toHaveAttribute("title", "Magnetic Materials, Spectroscopy");

  // Choosing a namespace clears every group.
  await choose(page, "Namespace", ns(2));
  await expectSearch(page, `?ns=${ns(2)}`);
  await expect(group).toHaveText(/All groups/);

  // The URL alone restores the ticks (a single ?group= link is tested above).
  await page.goto("/?group=Imaging+%26+Microscopy&group=Spectroscopy");
  await expect(count(page)).toHaveText("3 application(s)");
  await group.click();
  for (const [name, ticked] of [
    ["Imaging & Microscopy", "true"],
    ["Spectroscopy", "true"],
    ["Magnetic Materials", "false"],
  ]) {
    await expect(page.getByRole("option", { name })).toHaveAttribute("aria-selected", ticked);
  }

  // All groups clears them.
  await page.getByRole("option", { name: "All groups" }).click();
  await expectSearch(page, "");
  await expect(count(page)).toHaveText("5 application(s)");
});

test("no Group dropdown when no groups are configured", async ({ page }) => {
  await mockApi(page, wideApplications(5));
  await page.goto("/");
  await expect(count(page)).toHaveText("5 application(s)");
  await expect(page.getByRole("combobox", { name: "Namespace" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Group" })).toHaveCount(0);
});
