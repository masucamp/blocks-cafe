/**
 * Every page opens without errors, in Japanese and in English, and shows no emoji
 * (the app draws icons with lucide-react instead).
 */
import { expect, test } from '@playwright/test';
import { ROUTES, openIn, signUp, trackErrors } from './helpers';

const EMOJI = /\p{Extended_Pictographic}/u;

for (const locale of ['ja', 'en'] as const) {
  test(`all pages open without errors (${locale})`, async ({ page }) => {
    const errors = trackErrors(page);
    await openIn(page, locale, '');
    for (const route of ROUTES) {
      await page.goto(`/#/${route}`);
      await expect(page.locator('main.content h1').first()).toBeVisible();
      // Wait for the page's own data to settle before reading its text.
      await page.waitForLoadState('networkidle');
      const text = await page.locator('body').innerText();
      expect(text.match(EMOJI)?.[0], `emoji on #/${route}`).toBeUndefined();
      await expect(page.locator('html')).toHaveAttribute('lang', locale);
    }
    expect(errors).toEqual([]);
  });
}

test('the "Try it" heading and the navigation follow the language', async ({ page }) => {
  await openIn(page, 'en', 'kvstore');
  await expect(page.getByRole('heading', { name: 'Try it' })).toBeVisible();
  await page.locator('.lang select').selectOption('ja');
  await expect(page.getByRole('heading', { name: '試してみる' })).toBeVisible();
  await expect(page.locator('.sidebar')).toContainText('概要');
});

test('the sign-in dialog: close button does not overlap the form, and it closes the dialog', async ({ page }) => {
  await openIn(page, 'en', '');
  await page.getByTestId('account-menu-signin').click();
  const dialog = page.getByTestId('account-menu-modal');
  await expect(dialog).toBeVisible();

  // The close button must not cover the heading or any field or button of the form.
  const close = (await page.getByTestId('account-menu-modal-close').boundingBox())!;
  const overlaps = (r: { x: number; y: number; width: number; height: number }) =>
    close.x < r.x + r.width && r.x < close.x + close.width && close.y < r.y + r.height && r.y < close.y + close.height;
  // Headings are full-width blocks, so measure the area their text actually covers.
  const boxes = await dialog.locator('.bb-authenticator').evaluate((root) =>
    Array.from(root.querySelectorAll('h1, h2, h3, input, button')).map((el) => {
      let r: DOMRect = el.getBoundingClientRect();
      if (/^H\d$/.test(el.tagName)) {
        const range = document.createRange();
        range.selectNodeContents(el);
        r = range.getBoundingClientRect();
      }
      return { what: el.tagName + ' ' + (el.textContent || (el as HTMLInputElement).placeholder), x: r.x, y: r.y, width: r.width, height: r.height };
    }));
  for (const box of boxes) expect(overlaps(box), `close button overlaps ${box.what}`).toBe(false);
  // The button stays inside the dialog.
  const content = (await dialog.boundingBox())!;
  expect(close.x + close.width).toBeLessThanOrEqual(content.x + content.width);
  // No second frame inside the dialog.
  await expect(dialog.locator('.bb-card').first()).toHaveCSS('border-top-width', '0px');

  await page.getByTestId('account-menu-modal-close').click();
  await expect(dialog).toHaveCount(0);
});

test('the header menu is in the current language; signing in closes the dialog, signing out brings back the button', async ({ page }) => {
  const errors = trackErrors(page);
  await openIn(page, 'ja', '');
  const signIn = page.getByTestId('account-menu-signin');
  await expect(signIn).toHaveText('サインイン');
  await signIn.click();
  const dialog = page.getByTestId('account-menu-modal');
  await expect(dialog.getByTestId('authenticator-heading')).toHaveText('サインインまたはアカウントの作成');
  // Escape closes the dialog, as for any modal dialog.
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  // Signing up in the dialog closes it once the user is signed in.
  await signIn.click();
  await signUp(page);
  await expect(dialog).toHaveCount(0);
  // The name has an icon in front, not an emoji.
  const name = page.getByTestId('account-menu-username');
  await expect(name).not.toContainText('👤');
  await expect(name.locator('svg')).toHaveCount(1);
  await expect(page.getByTestId('account-menu-signout')).toHaveText('サインアウト');

  await page.getByTestId('account-menu-signout').click();
  await expect(signIn).toBeVisible();
  await expect(name).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('the app opens in the browser language, falls back to English, and remembers a choice', async ({ browser }) => {
  // Browser language that the app supports: open in it.
  let context = await browser.newContext({ locale: 'de-DE' });
  let page = await context.newPage();
  await page.goto('/#/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await expect(page.locator('.sidebar')).toContainText('Übersicht');

  // A choice made in the header wins over the browser language on the next visit.
  await page.locator('.lang select').selectOption('ja');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
  await expect(page.locator('.sidebar')).toContainText('概要');
  await context.close();

  // Browser language the app does not support: English.
  context = await browser.newContext({ locale: 'pt-BR' });
  page = await context.newPage();
  await page.goto('/#/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('.sidebar')).toContainText('Overview');
  await context.close();
});

test('the account area in the header has no box of its own', async ({ page }) => {
  await openIn(page, 'en', '');
  const bar = page.getByTestId('account-menu');
  await expect(bar).toBeVisible();
  await expect(bar).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(bar).toHaveCSS('border-bottom-width', '0px');
});

// Text must stay readable on the café palette, in light and dark mode (WCAG AA: 4.5:1).
for (const colorScheme of ['light', 'dark'] as const) {
  test(`text contrast is at least 4.5:1 (${colorScheme})`, async ({ browser }) => {
    const context = await browser.newContext({ colorScheme });
    const page = await context.newPage();
    await page.addInitScript(() => localStorage.setItem('blocks-cafe.locale', 'en'));
    await page.goto('/#/kvstore');
    await expect(page.locator('.menu-item').first()).toBeVisible();
    const pairs = await page.evaluate(() => {
      type RGBA = [number, number, number, number];
      const parse = (c: string): RGBA => {
        const n = (c.match(/[\d.]+/g) ?? []).map(Number);
        return [n[0] ?? 0, n[1] ?? 0, n[2] ?? 0, n[3] ?? 1];
      };
      const over = (top: RGBA, under: RGBA): RGBA =>
        [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1) as RGBA;
      const lum = ([r, g, b]: RGBA) => {
        const [R, G, B] = [r, g, b].map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
        return 0.2126 * R + 0.7152 * G + 0.0722 * B;
      };
      // The colour actually painted behind an element: its backgrounds and its ancestors', composited.
      const bgOf = (el: Element | null): RGBA => {
        const layers: RGBA[] = [];
        for (; el; el = el.parentElement) {
          const c = parse(getComputedStyle(el).backgroundColor);
          if (c[3] > 0) layers.push(c);
          if (c[3] === 1) break;
        }
        return layers.reduceRight<RGBA>((under, top) => over(top, under), [255, 255, 255, 1]);
      };
      const check = (selector: string) => {
        const el = document.querySelector(selector);
        if (!el) return { selector, ratio: 0 };
        const bg = bgOf(el);
        const [a, b] = [lum(over(parse(getComputedStyle(el).color), bg)), lum(bg)].sort((x, y) => y - x);
        return { selector, ratio: Math.round(((a + 0.05) / (b + 0.05)) * 100) / 100 };
      };
      return ['body', '.block-head p', '.facts dt', '.menu-item .small', 'button.primary, .button.primary', '.chip.active', '.nav-item.active', '.story-step', '.problem', '.block-link', '.topbar .brand', '.topbar .env-badge', '[data-testid=account-menu-signin]', '.card pre, .code pre'].map(check);
    });
    for (const { selector, ratio } of pairs) expect(ratio, `contrast of ${selector}`).toBeGreaterThanOrEqual(4.5);
    await context.close();
  });
}

// ─── Tooltips: what a button does ──────────────────────────────────────────────
test('a button tooltip appears on hover and on keyboard focus, is linked for screen readers, and Escape hides it', async ({ page }) => {
  await openIn(page, 'ja', 'compute');
  const button = page.getByRole('button', { name: '注文を送る' });
  const tip = page.locator(`#${await button.getAttribute('aria-describedby')}`);
  await expect(tip).toHaveAttribute('role', 'tooltip');
  await expect(tip).toContainText('computeApi.takeOrder()');
  await expect(tip).toBeHidden();

  await button.hover();
  await expect(tip).toBeVisible();
  await page.mouse.move(0, 0);
  await expect(tip).toBeHidden();

  await button.focus();
  await expect(tip).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(tip).toBeHidden();
});

test('every action button on every page has a tooltip, and no tooltip runs off the screen', async ({ page }) => {
  await openIn(page, 'en', 'auth');
  await signUp(page); // so the buttons shown only to signed-in users are checked too
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const route of ROUTES) {
      await page.goto(`/#/${route}`);
      await expect(page.locator('main.content h1').first()).toBeVisible();
      await page.waitForLoadState('networkidle');
      const report = await page.evaluate(async () => {
        const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const missing = Array.from(document.querySelectorAll('main.content button.primary, main.content a.button'))
          // Page-to-page navigation says where it goes in its own text; it needs no tooltip.
          .filter((b) => !b.closest('.bb-authenticator, .story-nav') && !b.matches('[data-testid=story-start]'))
          .filter((b) => {
            const tip = document.getElementById(b.getAttribute('aria-describedby') ?? '');
            return !tip || tip.getAttribute('role') !== 'tooltip' || !tip.textContent?.trim();
          })
          .map((b) => b.textContent?.trim());
        // Bring each tooltip up the way a keyboard user does, then check it fits the window.
        const offscreen: string[] = [];
        for (const tip of Array.from(document.querySelectorAll<HTMLElement>('main.content .tip'))) {
          const target = tip.querySelector<HTMLElement>('button, a');
          if (!target || target.offsetParent === null) continue;
          target.scrollIntoView({ block: 'center' });
          target.focus();
          await frame();
          const r = tip.querySelector('.tip-text')!.getBoundingClientRect();
          if (r.left < 0 || r.right > window.innerWidth || r.top < 0) {
            offscreen.push(`${tip.textContent?.slice(0, 40)}… (${Math.round(r.left)}–${Math.round(r.right)}, top ${Math.round(r.top)})`);
          }
          target.blur();
        }
        return { missing, offscreen };
      });
      expect(report.missing, `buttons without a tooltip on /#/${route}`).toEqual([]);
      expect(report.offscreen, `tooltips off screen on /#/${route} at ${width}px`).toEqual([]);
    }
  }
});

test('no page is wider than a phone screen (390px), signed out or in', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openIn(page, 'ja', 'auth');
  for (const phase of ['signed out', 'signed in'] as const) {
    if (phase === 'signed in') {
      await page.goto('/#/auth');
      await signUp(page); // the header then shows the user name
    }
    for (const route of ROUTES) {
      await page.goto(`/#/${route}`);
      await expect(page.locator('main.content h1, main.content h2').first()).toBeVisible();
      await page.waitForLoadState('networkidle');
      const width = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(width, `#/${route} (${phase})`).toBeLessThanOrEqual(390);
    }
  }
});
