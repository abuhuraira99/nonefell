import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { measure } from '../../../scripts/softness.ts';

/** Every screen, in both themes and two sizes: no serious barrier, and nothing hard. */
const look = async (page: Page, name: string): Promise<void> => {
  await page.waitForTimeout(500);
  const { violations } = await new AxeBuilder({ page: page as never })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect
    .soft(
      violations.flatMap((v) => v.nodes.map((n) => `${v.id} ${n.target.join(' ')}`)),
      `${name}: barriers`,
    )
    .toEqual([]);
  const { hard } = await measure(page);
  expect.soft(hard, `${name}: hard shapes`).toEqual([]);
  const wide = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect.soft(wide, `${name}: scrolls sideways`).toBeLessThanOrEqual(0);
};

for (const colorScheme of ['light', 'dark'] as const)
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
  ] as const)
    test(`${colorScheme}, ${width} wide`, async ({ browser }) => {
      const page = await (
        await browser.newContext({
          baseURL: test.info().project.use.baseURL!,
          colorScheme,
          viewport: { width, height },
          reducedMotion: 'reduce',
        })
      ).newPage();
      await page.goto('/');
      await expect(page.locator('.runs button').first()).toBeVisible();
      await look(page, 'log');
      await page.getByRole('button', { name: 'Follow the orders' }).click();
      await expect(page.locator('.show')).toHaveAttribute('data-phase', 'found');
      await look(page, 'found');
      await page.goto('/how/');
      await look(page, 'how');
      await page.goto('/check/');
      await look(page, 'check');
      await page.getByRole('button', { name: 'Try an n8n example' }).click();
      await look(page, 'weak spots');
      await page.goto('/app/');
      await page.getByLabel('Email').fill('demo@example.com');
      await look(page, 'gate');
      await page.getByLabel('Password').fill('demo password 123');
      await page.getByRole('button', { name: 'Sign in' }).click();
      await expect(page.locator('.desk')).toBeVisible();
      await look(page, 'desk');
      await page.locator('.trouble a').first().click();
      await expect(page.locator('.steps li').first()).toBeVisible();
      await look(page, 'flow');
      await page.getByRole('button', { name: 'See why' }).click();
      await expect(page.locator('.fell a').first()).toBeVisible();
      await look(page, 'incident');
      await page.locator('.fell a').first().click();
      await expect(page.locator('.path')).toBeVisible();
      await look(page, 'record');
      await page.goto('/app/#/settings');
      await expect(page.locator('.rows li').first()).toBeVisible();
      await look(page, 'settings');
      await page.goto('/app/#/');
      await page.getByRole('link', { name: 'Report', exact: true }).first().click();
      await expect(page.locator('.month')).toBeVisible();
      await look(page, 'report');
    });
