/**
 * The demos behave the way a user expects: what they can click, what they see
 * afterwards, and that messages follow a language switch.
 */
import { expect, test } from '@playwright/test';
import { openIn, signUp, signUpAsStaff, switchLanguage, trackErrors } from './helpers';

test.describe('Database', () => {
  test('ordering needs at least one item, then shows the total and the result', async ({ page }) => {
    const errors = trackErrors(page);
    await openIn(page, 'en', 'database');
    const order = page.getByRole('button', { name: 'Place order' });

    // Nothing picked: the button is disabled and the page says what to do.
    await expect(order).toBeDisabled();
    await expect(page.getByText('Choose at least one item.')).toBeVisible();
    await expect(page.locator('.order-total')).toHaveText('Total: ¥0');

    // Pick two lattes.
    const latte = page.locator('.order-line', { hasText: /^\s*Latte/ });
    await latte.getByRole('button', { name: '＋' }).click();
    await latte.getByRole('button', { name: '＋' }).click();
    await expect(page.locator('.order-total')).toHaveText('Total: ¥960');
    await expect(order).toBeEnabled();

    await order.click();
    await expect(page.locator('p.success')).toContainText(/Order #\w+ placed — ¥960/);
    await expect(page.locator('.order-total')).toHaveText('Total: ¥0');
    expect(errors).toEqual([]);
  });

  test('the result message follows a language switch', async ({ page }) => {
    await openIn(page, 'en', 'database');
    await page.locator('.order-line', { hasText: /^\s*Espresso/ }).getByRole('button', { name: '＋' }).click();
    await page.getByRole('button', { name: 'Place order' }).click();
    await expect(page.locator('p.success')).toContainText('placed');

    await switchLanguage(page, 'ja');
    await expect(page.locator('p.success')).toContainText(/注文 #\w+ を受け付けました（￥380）/);
    await expect(page.getByRole('button', { name: '注文する' })).toBeDisabled();
  });
});

test.describe('Prices', () => {
  test('a price stays in yen but is written the way each language writes it (issue #52)', async ({ page }) => {
    await openIn(page, 'en', 'database');
    await page.locator('.order-line', { hasText: /^\s*Latte/ }).getByRole('button', { name: '＋' }).click();
    const total = page.locator('.order-total strong');
    await expect(total).toHaveText('¥480');

    // In Chinese a bare ¥ is the yuan, so the yen is written JP¥.
    await switchLanguage(page, 'zh');
    await expect(total).toHaveText('JP¥480');
    await expect(page.locator('.order-line', { hasText: /^\s*Latte/ })).toContainText('JP¥480');

    await switchLanguage(page, 'de');
    await expect(total).toHaveText(/^480\s¥$/);
  });
});

test.describe('KVStore', () => {
  test('a visitor can like but not change the menu', async ({ page }) => {
    const errors = trackErrors(page);
    await openIn(page, 'en', 'kvstore');
    const latte = page.locator('.menu-item', { hasText: /^\s*Latte/ });
    await expect(latte).toBeVisible();
    await expect(page.getByRole('button', { name: 'Delete' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Add to menu' })).toHaveCount(0);
    await latte.getByRole('button', { name: 'Like' }).click();
    await expect(page.getByText(/Liked after \d+ attempt\(s\)/)).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('staff add an item with an icon, like it (message follows the language) and delete it', async ({ page }) => {
    const errors = trackErrors(page);
    await openIn(page, 'en', '');
    await signUpAsStaff(page);
    await page.goto('/#/kvstore');
    const name = `UI Tea ${Date.now().toString(36)}`;

    await page.getByRole('combobox', { name: 'Category' }).selectOption('tea');
    await page.getByRole('button', { name: 'tea', exact: true }).click();
    await expect(page.getByRole('button', { name: 'tea', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('textbox', { name: 'Name' }).fill(name);
    await page.getByRole('button', { name: 'Add to menu' }).click();

    const item = page.locator('.menu-item', { hasText: name });
    await expect(item).toBeVisible();
    await expect(item.locator('.menu-icon svg')).toHaveClass(/lucide-leaf/);

    await item.getByRole('button', { name: 'Like' }).click();
    await expect(item.getByRole('button', { name: 'Like' })).toHaveText('1');
    await expect(page.getByText('Liked after 1 attempt(s)')).toBeVisible();

    await switchLanguage(page, 'ja');
    await expect(page.getByText('1 回目の書き込みでいいねを保存しました')).toBeVisible();

    await item.getByRole('button', { name: '削除' }).click();
    await expect(item).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});

test.describe('Sign-in form', () => {
  test('shows one form at a time, switched by the links below it', async ({ page }) => {
    const errors = trackErrors(page);
    await openIn(page, 'ja', 'realtime');
    const heading = page.locator('[data-testid=authenticator-heading]');
    const form = (name: string) => page.locator(`[data-testid=authenticator-action-${name}]`);

    // First only the sign-in form, as on the Cognito managed login page.
    await expect(heading).toHaveText('サインイン');
    await expect(form('signIn').getByPlaceholder('メールアドレス')).toBeVisible();
    await expect(form('signIn').locator('[data-testid=authenticator-submit]')).toHaveText('サインイン');
    await expect(form('signUp')).toHaveCount(0);
    await expect(form('resetPassword')).toHaveCount(0);

    await page.getByTestId('signin-to-signUp').click();
    await expect(heading).toHaveText('アカウントを作成');
    await expect(form('signUp').locator('[data-testid=authenticator-submit]')).toHaveText('アカウントを作成');
    await expect(form('signIn')).toHaveCount(0);

    await page.getByTestId('signin-to-signIn').click();
    await page.getByTestId('signin-to-reset').click();
    await expect(heading).toHaveText('パスワードをリセット');
    await expect(form('resetPassword')).toBeVisible();
    await expect(form('signIn')).toHaveCount(0);

    // A language switch keeps the view and changes the copy.
    await switchLanguage(page, 'en');
    await expect(heading).toHaveText('Reset your password');
    await expect(page.getByTestId('signin-to-signIn')).toHaveText('Back to sign in');
    await expect(form('resetPassword')).toHaveCount(1);
    expect(errors).toEqual([]);
  });

  test('signing up from the create-account view hides the links during the code step', async ({ page }) => {
    await openIn(page, 'ja', 'realtime');
    await page.getByTestId('signin-to-signUp').click();
    const form = page.locator('[data-testid=authenticator-action-signUp]');
    await form.locator('input[name=username]').fill(`ui-${Date.now().toString(36)}@example.com`);
    await form.locator('input[name=password]').fill('TestPass123!');
    await form.locator('button[type=submit]').click();
    await expect(page.locator('[data-testid=authenticator-heading]')).toHaveText('メールに届いたコードを入力');
    await expect(page.locator('.signin-links')).toHaveCount(0);
  });
});

test.describe('KVStore reset', () => {
  test('staff reset the menu to the six defaults after a confirmation', async ({ page }) => {
    const errors = trackErrors(page);
    await openIn(page, 'en', '');
    await signUpAsStaff(page);
    await page.goto('/#/kvstore');
    await expect(page.locator('.menu-item').first()).toBeVisible();

    // Cancelling the confirmation changes nothing.
    page.once('dialog', (d) => d.dismiss());
    await page.getByRole('button', { name: 'Reset the menu' }).click();

    page.once('dialog', (d) => d.accept());
    await page.getByRole('button', { name: 'Reset the menu' }).click();
    await expect(page.locator('.menu-item')).toHaveCount(6);
    await expect(page.locator('.menu-item', { hasText: /^\s*Latte/ }).getByRole('button', { name: 'Like' })).toHaveText('0');
    expect(errors).toEqual([]);
  });

  test('a visitor does not see the reset button', async ({ page }) => {
    await openIn(page, 'en', 'kvstore');
    await expect(page.locator('.menu-item').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reset the menu' })).toHaveCount(0);
  });
});

test.describe('AsyncJob', () => {
  test('a normal job completes; a job set to fail is retried and ends as failed', async ({ page }) => {
    test.setTimeout(90_000);
    await openIn(page, 'en', 'auth');
    await signUp(page); // starting a job needs a sign-in
    await page.goto('/#/asyncjob');
    const submit = page.getByRole('button', { name: 'Brew in the background' });

    await submit.click();
    await page.getByRole('checkbox', { name: /Fail on purpose/ }).check();
    await submit.click();

    const jobs = page.locator('.job-list li');
    await expect(jobs).toHaveCount(2);
    // Newest first: [0] fails on purpose, [1] is the normal one.
    await expect(jobs.nth(1)).toHaveClass(/complete/, { timeout: 30_000 });
    await expect(jobs.nth(0)).toHaveClass(/failed/, { timeout: 60_000 });
    await expect(jobs.nth(0)).toContainText('Failed on purpose');
  });
});

test.describe('Core', () => {
  test('a caught ApiError is shown in the current language', async ({ page }) => {
    await openIn(page, 'en', 'core');
    await page.getByRole('button', { name: 'Like an item that does not exist' }).click();
    await expect(page.getByText('Caught: name = MenuItemNotFound, status = 404')).toBeVisible();
    await switchLanguage(page, 'ja');
    await expect(page.getByText('受け取ったエラー: name = MenuItemNotFound, status = 404')).toBeVisible();
  });
});

test.describe('Auth', () => {
  test('sign up, see protected results, sign out', async ({ page }) => {
    const errors = trackErrors(page);
    await openIn(page, 'en', 'auth');
    await expect(page.getByText('Signed out').first()).toBeVisible();

    // Signed out: the member-only method answers 401.
    await page.getByRole('button', { name: /memberSecret\(\)/ }).click();
    await expect(page.getByText(/NotAuthenticatedException \(401\)/)).toBeVisible();

    const email = await signUp(page);
    await page.getByRole('button', { name: /memberSecret\(\)/ }).click();
    await expect(page.getByText('Members get 10% off today!')).toBeVisible();
    await page.getByRole('button', { name: /staffOnly\(\)/ }).click();
    await expect(page.getByText(/NotAuthorizedException \(403\)/)).toBeVisible();

    const currentUser = page.locator('.card', { has: page.getByRole('heading', { name: 'Current user' }) });
    await expect(currentUser).toContainText(email);

    await page.getByRole('button', { name: /sign out/i }).first().click();
    await expect(currentUser).toContainText('Signed out');
    await expect(currentUser).not.toContainText(email);
    await expect(page.locator('.account')).not.toContainText(email);
    expect(errors).toEqual([]);
  });
});

test.describe('Compute', () => {
  test('orders go to one running environment: the second order reuses it; the explanation follows the language', async ({ page }) => {
    await openIn(page, 'en', 'compute');
    await expect(page.getByTestId('compute-station')).toContainText('no order sent yet');
    const send = page.getByRole('button', { name: 'Send an order' });
    await send.click();
    await expect(page.getByTestId('compute-log').locator('li')).toHaveCount(1);
    await send.click();
    const rows = page.getByTestId('compute-log').locator('li');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(1)).toHaveClass(/warm/);
    await expect(rows.nth(1)).toContainText('Reused');
    await expect(page.getByTestId('compute-station')).toContainText('running');
    await expect(page.getByTestId('compute-explain')).toContainText('Running locally');
    await switchLanguage(page, 'ja');
    await expect(rows.nth(1)).toContainText('再利用');
    await expect(page.getByTestId('compute-explain')).toContainText('ローカルで実行中です');
  });
});

test.describe('AppSetting and Secret', () => {
  test('only staff see the forms; a customer is told why and where to join', async ({ page }) => {
    const errors = trackErrors(page);
    await openIn(page, 'en', 'auth');
    await signUp(page);

    // Signed in, but not in "staff": no form, an explanation with a link to the Auth page.
    for (const route of ['appsetting', 'secret']) {
      await page.goto(`/#/${route}`);
      await expect(page.getByTestId('staff-required')).toBeVisible();
      await expect(page.getByTestId('staff-required').getByRole('link', { name: /Auth/ })).toBeVisible();
    }
    await expect(page.getByRole('button', { name: 'Store key' })).toHaveCount(0);

    // Join "staff" on the Auth page, then the forms appear.
    await page.goto('/#/auth');
    await page.getByRole('button', { name: 'Join the "staff" group (local demo only)' }).click();
    await expect(page.getByLabel('OK')).toBeVisible();
    await page.goto('/#/appsetting');
    await expect(page.getByRole('button', { name: 'Save' })).toBeVisible();
    await page.goto('/#/secret');
    await expect(page.getByRole('button', { name: 'Store key' })).toBeVisible();
    await expect(page.getByTestId('staff-required')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});

test.describe('Secret', () => {
  test('a signed receipt verifies, and a changed one does not', async ({ page }) => {
    const errors = trackErrors(page);
    await openIn(page, 'en', 'auth');
    await signUp(page);

    // An order to sign.
    await page.goto('/#/database');
    await page.locator('.order-line', { hasText: /^\s*Latte/ }).getByRole('button', { name: '＋' }).click();
    await page.getByRole('button', { name: 'Place order' }).click();
    const placed = (await page.locator('p.success').textContent()) ?? '';
    const orderId = /#(\w+)/.exec(placed)?.[1];
    expect(orderId).toBeTruthy();

    // The page never shows any part of the payment key.
    await page.goto('/#/secret');
    await expect(page.locator('main')).not.toContainText('sk_');

    // The newest order is preselected; the server writes and signs its receipt.
    await page.getByRole('button', { name: 'Sign a receipt' }).click();
    await expect(page.getByTestId('receipt-text')).toHaveValue(new RegExp(`#${orderId}`));
    await page.getByRole('button', { name: 'Verify' }).click();
    await expect(page.getByTestId('receipt-valid')).toBeVisible();

    // Change one character: the signature no longer matches.
    const text = await page.getByTestId('receipt-text').inputValue();
    await page.getByTestId('receipt-text').fill(text.replace('Latte x1', 'Latte x9'));
    await page.getByRole('button', { name: 'Verify' }).click();
    await expect(page.getByTestId('receipt-invalid')).toBeVisible();
    expect(errors).toEqual([]);
  });
});

test.describe('Agent', () => {
  test('the approval prompt names the tool, not the internal interrupt name (issue #47)', async ({ page }) => {
    const errors = trackErrors(page);
    await openIn(page, 'en', 'agent');
    await signUp(page);

    // The canned model calls placeOrder, which needs approval.
    await page.getByRole('button', { name: 'I want to order a latte' }).click();
    const approval = page.locator('.approval-prompt');
    await expect(approval).toContainText('The barista wants to run "placeOrder". Allow it?');
    await expect(approval).not.toContainText('approve:');
    await expect(approval).toHaveCSS('border-top-style', 'dashed');

    await approval.getByRole('button', { name: 'Deny' }).click();
    await expect(approval).toHaveCount(0);
    await expect(page.locator('.bubble.approval')).toHaveText('Denied "placeOrder"');
    expect(errors).toEqual([]);
  });

  test('the decision in the chat follows the language, names the tool and has its own icon (issue #49)', async ({ page }) => {
    const errors = trackErrors(page);
    await openIn(page, 'ja', 'agent');
    await signUp(page);

    await page.getByRole('button', { name: 'ラテを注文 (order) したい' }).click();
    const approval = page.locator('.approval-prompt');
    await approval.getByRole('button', { name: '拒否' }).click();

    // The chat client writes "Denied" in English; the page shows it in Japanese with the tool.
    const decision = page.locator('.bubble.approval');
    await expect(decision).toHaveText('「placeOrder」を拒否しました');
    await expect(decision.locator('svg.lucide-circle-x')).toHaveCount(1);
    await expect(decision.locator('svg.lucide-circle-check')).toHaveCount(0);
    // A decision already made has no dashed frame: that marks the prompt waiting for the user (issue #51).
    await expect(decision).not.toHaveCSS('border-top-style', 'dashed');

    await switchLanguage(page, 'en');
    await expect(decision).toHaveText('Denied "placeOrder"');
    expect(errors).toEqual([]);
  });
});
