import { expect, test } from '@playwright/test';

test('a stranger finds the seven orders and puts them back', async ({ page }) => {
  const wrong: string[] = [];
  page.on('pageerror', (e) => wrong.push(e.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('7 never arrived');
  await page.getByRole('button', { name: 'Follow the orders' }).click();
  await expect(page.locator('.show')).toHaveAttribute('data-phase', 'found', { timeout: 20_000 });
  await expect(page.locator('.goods li')).toHaveCount(7);
  await page.getByRole('button', { name: /^Put the 7 back/ }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('All 7 are back', {
    timeout: 40_000,
  });
  expect(wrong).toEqual([]);
});

test('the whole showpiece works from the keyboard, without movement', async ({ browser }) => {
  const page = await (await browser.newContext({ reducedMotion: 'reduce' })).newPage();
  await page.goto(test.info().project.use.baseURL!);
  const follow = page.getByRole('button', { name: 'Follow the orders' });
  await expect(follow).toBeEnabled();
  await follow.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.show')).toHaveAttribute('data-phase', 'found', { timeout: 20_000 });
  await page.locator('.goods button').first().focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('still waiting');
  await page.keyboard.press('Escape');
  await expect(page.locator('.show')).toBeVisible();
});

test('a workflow file is read without a network, and gives a handover page', async ({
  page,
  context,
}) => {
  await page.goto('/check/');
  await page.getByRole('button', { name: 'Try an n8n example' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('places where something');
  await page.getByRole('button', { name: 'Another file' }).click();
  await context.setOffline(true);
  await page.locator('input[type=file]').setInputFiles({
    name: 'flow.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        name: 'Leads',
        nodes: [
          {
            id: '1',
            name: 'Form',
            type: 'n8n-nodes-base.webhook',
            typeVersion: 2,
            position: [0, 0],
            parameters: {},
          },
          {
            id: '2',
            name: 'Save lead',
            type: 'n8n-nodes-base.httpRequest',
            typeVersion: 4,
            position: [200, 0],
            onError: 'continueRegularOutput',
            parameters: { method: 'POST', url: 'https://crm.example/leads' },
          },
        ],
        connections: { Form: { main: [[{ node: 'Save lead', type: 'main', index: 0 }]] } },
      }),
    ),
  });
  await expect(page.locator('.finds')).toContainText('Save lead');
  await page.getByRole('button', { name: 'Handover page' }).click();
  await expect(page.locator('main')).toContainText('Leads');
});

test('a file that is no workflow gets a plain answer', async ({ page }) => {
  await page.goto('/check/');
  await page.locator('input[type=file]').setInputFiles({
    name: 'notes.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{"hello": 1}'),
  });
  await expect(page.getByRole('alert')).toBeVisible();
});

test('on a small laptop no name hides behind the row of views', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 650 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Follow the orders' }).click();
  await expect(page.locator('.show')).toHaveAttribute('data-phase', 'found', { timeout: 20_000 });
  await page.waitForTimeout(900);
  const views = (await page.locator('.shelf').boundingBox())!;
  for (const name of await page.locator('.goods li span').all()) {
    const at = (await name.boundingBox())!;
    expect(at.y + at.height).toBeLessThan(views.y);
  }
});
