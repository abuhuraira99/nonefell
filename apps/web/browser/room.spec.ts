import { expect, test, type Page } from '@playwright/test';

const enter = async (page: Page): Promise<void> => {
  await page.goto('/app/');
  await page.getByLabel('Email').fill('demo@example.com');
  await page.getByLabel('Password').fill('demo password 123');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('.desk')).toBeVisible();
};

test('from the alarm to seven orders put back', async ({ page }) => {
  await enter(page);
  await page.getByRole('link', { name: /7 orders didn’t arrive/ }).click();
  await page.getByRole('button', { name: 'See why' }).click();
  await expect(page.locator('.reasons')).toContainText('contact_email');
  await page.getByRole('button', { name: 'Put the 7 back' }).click();
  await expect(page.getByRole('heading', { name: /what would be sent, 21 things/ })).toBeVisible();
  await page.getByRole('button', { name: 'Send all 7' }).click();
  await expect(page.getByRole('heading', { name: 'All 7 landed' })).toBeVisible({
    timeout: 60_000,
  });
  await page.goto('/app/#/');
  await expect(page.getByRole('link', { name: /7 orders didn’t arrive/ })).toHaveCount(0);
});

test('values stay hidden until somebody asks', async ({ page }) => {
  await enter(page);
  await page.getByRole('link', { name: /12 orders didn’t arrive/ }).click();
  await page.getByRole('button', { name: 'See why' }).click();
  await page.locator('.fell a').first().click();
  await expect(page.locator('.path')).toBeVisible();
  await expect(page.locator('main')).not.toContainText('@example');
  await page.getByRole('button', { name: 'Show values' }).click();
  await expect(page.locator('main')).toContainText('@example');
});

test('a client opens one month and nothing else', async ({ page, browser }) => {
  await enter(page);
  await page.getByRole('link', { name: 'Report', exact: true }).first().click();
  await page.getByRole('button', { name: 'Make a link for the client' }).click();
  const link = await page.locator('.address code').textContent();
  const other = await (await browser.newContext()).newPage();
  await other.goto(link!);
  await expect(other.locator('.month')).toBeVisible();
  const answers = await other.evaluate(async () =>
    Promise.all(['me', 'channels', 'people'].map(async (p) => (await fetch(`/api/${p}`)).status)),
  );
  expect(answers).toEqual([401, 401, 401]);
});

test('a new flow is connected and its promise drafted', async ({ page }) => {
  await enter(page);
  await page.getByRole('link', { name: 'Follow another flow' }).last().click();
  await page.locator('.tiles button:not(.new)').first().click();
  await page.getByRole('button', { name: 'Next' }).click();
  await page.locator('.tiles button').first().click();
  await page.locator('.flows button').first().click();
  await page.getByRole('button', { name: 'Next' }).click();
  for (const name of ['Ledger', 'Orders sheet', 'Mail log'])
    await page.locator('.tiles button:not(.new)', { hasText: name }).first().click();
  await page.getByRole('button', { name: 'Write the promise' }).click();
  await expect(page.locator('.words')).toContainText('one invoice');
  await page.getByRole('button', { name: 'Follow every one' }).click();
  await expect(page.locator('.show.live .steps li').first()).toBeVisible({ timeout: 60_000 });
});
