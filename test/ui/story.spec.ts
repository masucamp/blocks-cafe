/**
 * The story: the pages read in order, one block at a time, and the blocks visibly
 * work together (an order placed on one page shows up on the next ones).
 */
import { expect, test } from '@playwright/test';
import { openIn, switchLanguage, trackErrors } from './helpers';

/** The story order: must match CHAPTERS in src/catalog.ts. */
const STORY = [
  'core', 'kvstore', 'auth', 'appsetting', 'secret',
  'database', 'realtime', 'asyncjob', 'email', 'filebucket',
  'compute', 'cronjob',
  'knowledgebase', 'agent',
  'logger', 'metrics', 'tracer', 'dashboard',
  'hosting', 'pipeline',
];

test('the sidebar lists the pages as numbered chapters, in story order', async ({ page }) => {
  await openIn(page, 'en', '');
  const items = page.locator('.sidebar .nav-group .nav-item');
  await expect(items).toHaveCount(STORY.length);
  const hrefs = await items.evaluateAll((links) => links.map((a) => a.getAttribute('href')));
  expect(hrefs).toEqual(STORY.map((id) => `#/${id}`));
  await expect(page.locator('.sidebar .nav-cat')).toHaveText([
    'Chapter 1: Getting ready to open', 'Chapter 2: Open for business', 'Chapter 3: Rush hour and automation',
    'Chapter 4: AI staff', 'Chapter 5: Keeping an eye on the café', 'Chapter 6: Opening the café on AWS',
  ]);
  await expect(items.nth(5).locator('.nav-num')).toHaveText('6');
});

test('Next walks through every page in order, and the last page leads back to the contents', async ({ page }) => {
  const errors = trackErrors(page);
  await openIn(page, 'en', '');
  await expect(page.locator('.sidebar .nav-seen')).toHaveCount(0);
  await expect(page.getByTestId('prologue')).toContainText('You are the owner of Blocks Café');
  const start = page.getByTestId('story-start');
  await expect(start).toHaveText(/Start: 1\. Core/);
  await start.click();

  for (const [i, id] of STORY.entries()) {
    await expect(page).toHaveURL(new RegExp(`#/${id}$`));
    await expect(page.getByTestId('story-step')).toContainText(`${i + 1} / ${STORY.length}`);
    await expect(page.getByTestId('story-problem')).toContainText('Problem:');
    await expect(page.getByTestId('story-solution')).toContainText('Solution:');
    // The first page of each chapter opens with the chapter's intro.
    await expect(page.getByTestId('chapter-intro')).toHaveCount(['core', 'database', 'compute', 'knowledgebase', 'logger', 'hosting'].includes(id) ? 1 : 0);
    // Every link to another block points at a real page of the story.
    const targets = await page.locator('[data-testid=story-links] .block-link').evaluateAll((links) => links.map((a) => a.getAttribute('href')));
    for (const href of targets) expect(STORY.map((s) => `#/${s}`)).toContain(href);
    if (i > 0) await expect(page.locator('.story-nav a[rel=prev]')).toHaveText(new RegExp(`${i}\\. `));
    if (i === STORY.length - 1) break;
    await page.locator('.story-nav a[rel=next]').click();
  }
  // The last page has no Next: it leads back to the contents.
  await expect(page.locator('.story-nav a[rel=next]')).toHaveCount(0);
  await expect(page.locator('.story-nav a.primary')).toHaveText(/Back to contents/);
  await expect(page.locator('.sidebar .nav-seen')).toHaveCount(STORY.length);
  expect(errors).toEqual([]);
});

test('the sidebar ticks the pages seen, and the overview continues from the first one not seen yet', async ({ page }) => {
  await openIn(page, 'en', '');
  for (const id of STORY.slice(0, 6)) {
    await page.goto(`/#/${id}`);
    await expect(page.getByTestId('story-step')).toBeVisible();
  }
  await expect(page.locator('.sidebar .nav-seen')).toHaveCount(6);
  await page.goto('/#/');
  await expect(page.getByTestId('story-start')).toHaveText(/Continue: 7\. Realtime/);
  await page.reload();
  await expect(page.locator('.sidebar .nav-seen')).toHaveCount(6);
});

test('Start over clears every tick and stays on the overview, where Start leads to page 1 (issue #45)', async ({ page }) => {
  await openIn(page, 'en', '');
  await expect(page.getByTestId('story-start-over')).toHaveCount(0);
  for (const id of STORY.slice(0, 4)) {
    await page.goto(`/#/${id}`);
    await expect(page.getByTestId('story-step')).toBeVisible();
  }
  await page.goto('/#/');
  await expect(page.locator('.sidebar .nav-seen')).toHaveCount(4);
  const startOver = page.getByTestId('story-start-over');
  await expect(startOver).toHaveText('Start over');
  await expect(startOver).toHaveAccessibleDescription(/Orders, accounts and other data are kept/);
  await startOver.click();

  // Every tick is gone, the page stays, and the button is back to Start (with the focus on it).
  await expect(page).toHaveURL(/#\/$/);
  await expect(page.locator('.sidebar .nav-seen')).toHaveCount(0);
  await expect(page.locator('.ov-card.seen')).toHaveCount(0);
  await expect(startOver).toHaveCount(0);
  const start = page.getByTestId('story-start');
  await expect(start).toHaveText(/Start: 1\. Core/);
  await expect(start).toBeFocused();
  await page.reload();
  await expect(page.locator('.sidebar .nav-seen')).toHaveCount(0);

  await page.goto('/#/core');
  await page.goto('/#/');
  await switchLanguage(page, 'ja');
  await expect(page.getByTestId('story-start-over')).toHaveText('最初からやり直す');
});

test('an order placed on the Database page leads on to the order board, which still shows it', async ({ page }) => {
  const errors = trackErrors(page);
  await openIn(page, 'en', 'database');
  const customer = `Story-${Date.now().toString(36)}`;
  await page.getByLabel('Your name').fill(customer);
  const latte = page.locator('.order-line', { hasText: /^\s*Latte/ });
  await latte.getByRole('button', { name: '＋' }).click();
  await page.getByRole('button', { name: 'Place order' }).click();
  await expect(page.locator('p.success')).toBeVisible();

  // The page offers where to see what happens next…
  const next = page.getByTestId('next-steps');
  await expect(next.locator('.block-link')).toHaveText([/Realtime/, /EmailClient/, /Metrics/]);
  await next.getByRole('link', { name: /Realtime/ }).click();

  // …and the board, opened after the order, shows it from the history.
  await expect(page).toHaveURL(/#\/realtime$/);
  await expect(page.locator('.board')).toContainText(customer);
  expect(errors).toEqual([]);
});

test('the problem, the solution, the chapter and the links follow a language switch', async ({ page }) => {
  await openIn(page, 'en', 'database');
  await expect(page.getByTestId('story-step')).toContainText('Chapter 2: Open for business');
  await expect(page.getByTestId('story-problem')).toContainText('We want to take orders.');
  await expect(page.getByTestId('story-solution')).toContainText('Solution: Write orders to a Database (PostgreSQL).');
  await expect(page.getByTestId('story-links')).toContainText('Prices come from the KVStore menu.');
  await switchLanguage(page, 'ja');
  await expect(page.getByTestId('story-step')).toContainText('第2章 営業開始');
  await expect(page.getByTestId('chapter-intro')).toContainText('最初のお客さんが来ました。');
  await expect(page.getByTestId('story-problem')).toContainText('注文を受けたい。');
  await expect(page.getByTestId('story-solution')).toContainText('解決策: Database（PostgreSQL）に注文を書き込みます。');
  await expect(page.getByTestId('story-links')).toContainText('値段は KVStore のメニューから取ります。');
  await expect(page.locator('.story-nav a[rel=next]')).toHaveText(/次へ: 7\. Realtime/);
});
