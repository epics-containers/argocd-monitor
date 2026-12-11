import { expect, type Locator, type Page } from "@playwright/test";

/** Whether an element's content is wider than it (clipped or scrolling). */
export const overflows = (el: { scrollWidth: number; clientWidth: number }) =>
  el.scrollWidth > el.clientWidth;

/** A table too wide for the window scrolls the page, not its own container,
 *  and its border still goes round it. The header and `pinned` (a control
 *  in the page's title row) are on screen both before and after the page is
 *  scrolled fully right. */
export async function expectPageScrollsNotTable(page: Page, pinned: Locator) {
  await expect(pinned).toBeInViewport({ ratio: 1 });
  expect(
    await page.evaluate<boolean>(
      "document.documentElement.scrollWidth > window.innerWidth",
    ),
  ).toBe(true);
  const container = page.locator('[data-slot="table-container"]');
  expect(await container.evaluate(overflows)).toBe(false);
  const border = await container.locator("..").boundingBox();
  const table = await page.locator('[data-slot="table"]').boundingBox();
  expect(border!.x + border!.width).toBeGreaterThanOrEqual(
    table!.x + table!.width,
  );

  await page.evaluate("window.scrollTo(document.documentElement.scrollWidth, 0)");
  await expect.poll(() => page.evaluate<number>("window.scrollX")).toBeGreaterThan(0);
  const header = await page.locator("header").boundingBox();
  expect(Math.abs(header!.x)).toBeLessThanOrEqual(1);
  // The theme toggle, last in the header, is still on screen.
  await expect(page.locator("header button").last()).toBeInViewport({ ratio: 1 });
  await expect(pinned).toBeInViewport({ ratio: 1 });
}
