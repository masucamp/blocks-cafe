/**
 * End-to-end tests for Blocks Café — one or more tests per Building Block.
 *
 * Run:  npm run test:e2e   (starts `npm run dev:server` if it is not running)
 *
 * The tests call the backend through the same typed client the frontend uses
 * (`import ... from 'cdk-blocks'`).
 */
import { test } from 'node:test';
import assert from 'node:assert';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { isBlocksError } from 'aws-cdk-blocks/client';
import { createTestClient, getLastAuthCode, installCookieJar, isServerRunning } from 'aws-cdk-blocks/utils';

const isWin = process.platform === 'win32';
installCookieJar();

let server: ChildProcess | null = null;
let app: typeof import('cdk-blocks');
let authApi: typeof import('cdk-blocks').authApi;
let authDemoApi: typeof import('cdk-blocks').authDemoApi;
let kvApi: typeof import('cdk-blocks').kvApi;
let dbApi: typeof import('cdk-blocks').dbApi;
let realtimeApi: typeof import('cdk-blocks').realtimeApi;
let jobApi: typeof import('cdk-blocks').jobApi;
let cronApi: typeof import('cdk-blocks').cronApi;
let computeApi: typeof import('cdk-blocks').computeApi;
let kbApi: typeof import('cdk-blocks').kbApi;
let emailApi: typeof import('cdk-blocks').emailApi;
let settingApi: typeof import('cdk-blocks').settingApi;
let secretApi: typeof import('cdk-blocks').secretApi;
let observeApi: typeof import('cdk-blocks').observeApi;

const serverPort: number = JSON.parse(readFileSync('package.json', 'utf-8')).blocks?.dev?.port ?? 3000;
const testUrl = process.env.TEST_URL?.replace(/\/$/, '') || undefined;
const readinessUrl = `http://localhost:${serverPort}/.blocks-sandbox/config.json`;
const baseUrl = testUrl ?? `http://localhost:${serverPort}`;

const username = `testuser-${Date.now().toString(36)}@example.com`;
const password = 'TestPass123!';

// ─── Setup (don't touch) ─────────────────────────────────────────────────────

// Wait for the CDK Blocks server to be ready without depending on the sample API.
async function waitForServer() {
  for (let i = 0; i < 30; i++) {
    try {
      const response = await fetch(readinessUrl);
      if (response.ok) return;
    } catch {
      // The server is not listening yet.
    }
    await sleep(1000);
  }
  throw new Error(`Server not ready at ${readinessUrl}`);
}

test.before(async () => {
  // Use existing dev server if running, otherwise start one
  if (!testUrl && !await isServerRunning(serverPort)) {
    server = spawn('npm', ['run', 'dev:server'], {
      cwd: process.cwd(),
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: !isWin,
      shell: isWin,
      env: { ...process.env, NODE_OPTIONS: '' },
    });
    server.unref();
  }

  // A deployed app (TEST_URL) has no dev server to wait for.
  if (!testUrl) await waitForServer();

  // Pin the client to the app under test. Only now: a dev server started above must not inherit it.
  process.env.BLOCKS_API_URL = `${testUrl ?? `http://localhost:${serverPort}`}/cdk-blocks/api`;

  // Import the client only once the server answers: the dev server regenerates
  // cdk-blocks/client.js before it listens, so an earlier import could load a
  // stale client that lacks namespaces exported since the last generation.
  app = await import('cdk-blocks');
  ({ authApi, authDemoApi, kvApi, dbApi, realtimeApi, jobApi, cronApi, computeApi, kbApi, emailApi, settingApi, secretApi, observeApi } = app);
});

// Signal the dev server's process group; signal 0 only reports whether any of it is still alive.
function signalServer(pid: number, signal: NodeJS.Signals | 0) {
  try {
    process.kill(-pid, signal);
    return true;
  } catch {
    return false;
  }
}

async function waitForServerExit(pid: number, ms: number) {
  for (const deadline = Date.now() + ms; signalServer(pid, 0); await sleep(100)) {
    if (Date.now() >= deadline) return false;
  }
  return true;
}

// The dev server shuts down gracefully, so wait for it to exit: it can still be
// writing to the app's directory when this file ends and the caller removes it.
test.after(async () => {
  if (!server?.pid) return;
  if (isWin) {
    spawnSync('taskkill', ['/pid', String(server.pid), '/T', '/F'], { stdio: 'ignore' });
    return;
  }
  if (!signalServer(server.pid, 'SIGTERM') || await waitForServerExit(server.pid, 15_000)) return;
  signalServer(server.pid, 'SIGKILL');
  await waitForServerExit(server.pid, 2_000);
});

// ─── App readiness (independent of the sample API) ────────────────────────────

test('app: server serves its AWS CDK Blocks config', { skip: testUrl && 'TEST_URL targets a deployed app' }, async () => {
  const response = await fetch(readinessUrl);
  assert.ok(response.ok, `expected ${readinessUrl} to respond ok`);
});

// ─── Core: RawRoute ───────────────────────────────────────────────────────────

test('RawRoute: /cafe/health answers plain JSON', async () => {
  const res = await fetch(`${baseUrl}/cafe/health`);
  assert.ok(res.ok);
  const body = await res.json();
  assert.strictEqual(body.ok, true);
});

// ─── Auth ─────────────────────────────────────────────────────────────────────

test('Auth: protected methods reject signed-out callers', async () => {
  assert.strictEqual(await authDemoApi.whoAmI(), null);
  await assert.rejects(() => authDemoApi.memberSecret(), (e: unknown) => isBlocksError(e, 'NotAuthenticatedException'));
});

test('Auth: sign up, confirm with the code, signed in', async () => {
  const s1 = await authApi.setAuthState({ action: 'signUp', username, password });
  assert.strictEqual(s1.state, 'confirmingSignUp');
  await authApi.setAuthState({ action: 'confirmSignUp', username, code: await getLastAuthCode(username) });
  const s2 = await authApi.setAuthState({ action: 'autoSignIn', username });
  assert.strictEqual(s2.state, 'signedIn');
  const me = await authDemoApi.whoAmI();
  assert.strictEqual(me?.email, username);
});

test('Auth: requireRole — 403 until the user joins "staff"', async () => {
  await assert.rejects(() => authDemoApi.staffOnly(), (e: unknown) => isBlocksError(e, 'NotAuthorizedException'));
  if (testUrl) return;
  assert.strictEqual(await authDemoApi.isStaff(), false);
  await authDemoApi.becomeStaff();
  // requireRole reads the groups live, so the change applies at the next request.
  assert.strictEqual(await authDemoApi.isStaff(), true);
  const memo = await authDemoApi.staffOnly();
  assert.match(memo.message, /milk/);
});

// ─── KVStore ──────────────────────────────────────────────────────────────────

// The main test user joined "staff" in the requireRole test; becomeStaff works only locally.
const needsStaff = { skip: testUrl && 'needs a staff user, and becomeStaff is local only' };

/** A second signed-in user who is not in "staff". */
async function signedInCustomer() {
  const customer = createTestClient(app);
  const email = `customer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}@example.com`;
  await customer.authApi.setAuthState({ action: 'signUp', username: email, password });
  await customer.authApi.setAuthState({ action: 'confirmSignUp', username: email, code: await getLastAuthCode(email) });
  await customer.authApi.setAuthState({ action: 'autoSignIn', username: email });
  return customer;
}

test('KVStore: menu is seeded and queryable by category', async () => {
  const all = await kvApi.listMenu();
  assert.ok(all.length >= 6);
  const coffee = await kvApi.listMenu('coffee');
  assert.ok(coffee.every((m) => m.category === 'coffee'));
});

test('KVStore: staff add, like (conditional write) and delete', needsStaff, async () => {
  const item = await kvApi.addItem('tea', 'Earl Grey', 'tea', 400);
  const liked = await kvApi.like('tea', item.itemId);
  assert.strictEqual(liked.likes, 1);
  await kvApi.deleteItem('tea', item.itemId);
  assert.ok(!(await kvApi.listMenu('tea')).some((m) => m.itemId === item.itemId));
});

test('KVStore: concurrent likes all land (a lost conditional write is read again and retried)', needsStaff, async () => {
  const item = await kvApi.addItem('tea', 'Assam', 'tea', 420);
  try {
    const results = await Promise.all(Array.from({ length: 5 }, () => kvApi.like('tea', item.itemId)));
    assert.deepStrictEqual(results.map((r) => r.likes).sort((a, b) => a - b), [1, 2, 3, 4, 5]);
    const stored = (await kvApi.listMenu('tea')).find((m) => m.itemId === item.itemId);
    assert.strictEqual(stored?.likes, 5);
  } finally {
    await kvApi.deleteItem('tea', item.itemId);
  }
});

test('KVStore: anyone can read and like; only staff can add or delete (auth.protect with role)', async () => {
  const notAuthenticated = (e: unknown) => isBlocksError(e, 'NotAuthenticatedException');
  const notAuthorized = (e: unknown) => isBlocksError(e, 'NotAuthorizedException');
  const visitor = createTestClient(app);
  const latte = (await visitor.kvApi.listMenu('coffee')).find((m) => m.itemId === 'latte');
  assert.ok(latte, 'expected the seeded latte');
  const liked = await visitor.kvApi.like('coffee', 'latte');
  assert.ok(liked.likes > latte.likes);
  await assert.rejects(() => visitor.kvApi.addItem('tea', 'Visitor Tea', 'tea', 100), notAuthenticated);
  await assert.rejects(() => visitor.kvApi.deleteItem('coffee', 'latte'), notAuthenticated);

  const customer = await signedInCustomer();
  await assert.rejects(() => customer.kvApi.addItem('tea', 'Customer Tea', 'tea', 100), notAuthorized);
  await assert.rejects(() => customer.kvApi.deleteItem('coffee', 'latte'), notAuthorized);
  assert.ok((await visitor.kvApi.listMenu('coffee')).some((m) => m.itemId === 'latte'), 'the latte must still be there');
});

test('KVStore: a menu staff emptied stays empty; resetMenu brings back the defaults', needsStaff, async () => {
  for (const item of await kvApi.listMenu()) await kvApi.deleteItem(item.category, item.itemId);
  try {
    // Before the fix, the next read seeded the six default items again.
    assert.deepStrictEqual(await kvApi.listMenu(), []);
    assert.deepStrictEqual(await createTestClient(app).kvApi.listMenu(), []);
  } finally {
    const reset = await kvApi.resetMenu();
    assert.deepStrictEqual(
      reset.map((m) => m.itemId).sort(),
      ['cold-brew', 'croissant', 'espresso', 'latte', 'matcha-cake', 'matcha-latte'],
    );
  }
  assert.ok((await kvApi.listMenu()).every((m) => m.likes === 0));
  // Resetting is for staff only.
  const visitor = createTestClient(app);
  await assert.rejects(() => visitor.kvApi.resetMenu(), (e: unknown) => isBlocksError(e, 'NotAuthenticatedException'));
  const customer = await signedInCustomer();
  await assert.rejects(() => customer.kvApi.resetMenu(), (e: unknown) => isBlocksError(e, 'NotAuthorizedException'));
});

test('KVStore: liking a missing item is a 404, not a conflict', async () => {
  await assert.rejects(() => kvApi.like('tea', 'no-such-item'), (e: unknown) => isBlocksError(e, 'MenuItemNotFound'));
});

test('KVStore: the schema rejects invalid input', needsStaff, async () => {
  const invalid = (e: unknown) => isBlocksError(e, 'InvalidInput');
  await assert.rejects(() => kvApi.addItem('tea', '', 'tea', -1), invalid);
  // icon must be one of the names the schema allows
  await assert.rejects(() => kvApi.addItem('tea', 'Chai', 'teapot' as never, 400), invalid);
});

// ─── Database + Realtime ──────────────────────────────────────────────────────

test('Database: an order is written in a transaction and broadcast on Realtime', async () => {
  const channel = await realtimeApi.subscribeBoard();
  let received: { kind: string; text: string } | null = null;
  const sub = channel.subscribe((m) => { if (m.kind === 'order') received = m; });
  await sub.established;
  const order = await dbApi.placeOrder(crypto.randomUUID(), 'Tester', [{ item: 'Latte', qty: 2 }, { item: 'Croissant', qty: 1 }]);
  assert.strictEqual(order.total, 480 * 2 + 320);
  const recent = await dbApi.recentOrders();
  assert.ok(recent.some((o) => o.id === order.orderId && o.total === order.total));
  const sales = await dbApi.salesByItem();
  assert.ok(sales.some((s) => s.item === 'Latte'));
  for (let i = 0; i < 50 && !received; i++) await sleep(100);
  sub.unsubscribe();
  assert.ok(received, 'expected an order message on the board');
});

test('Realtime: a page opened after an order still sees it in the board history', async () => {
  const order = await dbApi.placeOrder(crypto.randomUUID(), 'Latecomer', [{ item: 'Latte', qty: 1 }]);
  const history = await realtimeApi.recentBoard();
  assert.ok(history.length <= 20);
  assert.ok(history.some((m) => m.kind === 'order' && m.text.includes(`#${order.orderId.slice(0, 8)} `)), 'expected the order in the history');
  assert.ok(history.every((m, i) => i === 0 || history[i - 1].at >= m.at), 'expected newest first');
});

test('Database: a 20-line order is placed and its board message fits the 200-character schema', async () => {
  const lines = Array.from({ length: 20 }, () => ({ item: 'Matcha Latte', qty: 1 }));
  const order = await dbApi.placeOrder(crypto.randomUUID(), 'Big table', lines);
  assert.strictEqual(order.lines.length, 20);
  const message = (await realtimeApi.recentBoard()).find((m) => m.text.includes(`#${order.orderId.slice(0, 8)} `));
  assert.ok(message, 'expected the order in the board history');
  assert.ok(message.text.length <= 200, `board message is ${message.text.length} characters`);
});

test('Database: unknown items are rejected (whole order rolls back)', async () => {
  await assert.rejects(() => dbApi.placeOrder(crypto.randomUUID(), 'Tester', [{ item: 'Pizza', qty: 1 }]), (e: unknown) => isBlocksError(e, 'UnknownItem'));
});

// ─── AsyncJob ─────────────────────────────────────────────────────────────────

test('AsyncJob: a brew job goes queued → complete; a burnt one fails', async () => {
  const ok = await jobApi.brew('Latte', false);
  const bad = await jobApi.brew('Espresso', true);
  let okState = '', badState = '';
  for (let i = 0; i < 60 && (okState !== 'complete' || badState !== 'failed'); i++) {
    await sleep(500);
    okState = (await jobApi.status(ok.jobId))?.state ?? '';
    badState = (await jobApi.status(bad.jobId))?.state ?? '';
  }
  assert.strictEqual(okState, 'complete');
  assert.strictEqual(badState, 'failed');
});

// ─── CronJob / Compute ────────────────────────────────────────────────────────

test('CronJob: run the handlers now', async () => {
  const run = await cronApi.runNow('daily-report');
  assert.strictEqual(run.trigger, 'manual');
  const runs = await cronApi.lastRuns();
  assert.ok(runs.dailyReport);
});

test('CronJob: runs at the same moment are all counted (conditional write on count)', async () => {
  // Locally KVStore handles one request at a time, so this cannot reproduce the race (there is no
  // KVStore conflict simulator); it checks that the conditional write still counts every run.
  // daily-report is scheduled once a day, so nothing else runs it during the test.
  const before = (await cronApi.lastRuns()).dailyReport?.count ?? 0;
  await Promise.all(Array.from({ length: 3 }, () => cronApi.runNow('daily-report')));
  assert.strictEqual((await cronApi.lastRuns()).dailyReport?.count, before + 3);
});

test('Compute: the execution environment starts once and is reused for the next order', async () => {
  const first = await computeApi.takeOrder();
  const second = await computeApi.takeOrder();
  assert.equal(second.instanceId, first.instanceId);
  assert.equal(second.startedAt, first.startedAt);
  assert.equal(second.servedByThisInstance, first.servedByThisInstance + 1);
  assert.equal(second.coldStart, false);
  if (second.deployment !== 'local') assert.equal(second.memoryMb, 512);
});

// ─── KnowledgeBase ────────────────────────────────────────────────────────────

test('KnowledgeBase: retrieves FAQ chunks in English and Japanese', async () => {
  const en = await kbApi.search('Which drinks contain milk?', 'en');
  assert.ok(en.length > 0 && /milk/i.test(en[0].text));
  const ja = await kbApi.search('営業時間', 'ja');
  assert.ok(ja.length > 0 && /営業/.test(ja[0].text));
});

// ─── Agent ────────────────────────────────────────────────────────────────────

/** Polls until check() returns true, or fails after `ms`. */
async function eventually(check: () => Promise<boolean>, ms = 10_000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (await check()) return;
  assert.fail(`not true within ${ms} ms`);
}

// The placeOrder tool makes a new order id each time it runs (a tool handler gets no tool-call id),
// so a resent approval must not run it again: agentApi.resume passes each approval on only once.
test('Agent: an approved order is placed once, however often the approval is sent (issue #27)',
  { skip: testUrl && 'needs the local canned model, which always orders one Latte' },
  async () => {
    const customer = await signedInCustomer();
    const { conversationId } = await customer.agentApi.createConversation();
    await customer.agentApi.stream('I want to order a latte', 'en', conversationId);
    let pending: { id: string; name: string }[] = [];
    await eventually(async () => {
      pending = (await customer.agentApi.getPendingInterrupts(conversationId)).interrupts;
      return pending.length > 0;
    });
    assert.match(pending[0].name, /^approve:placeOrder:/);

    // A client that retries: the same approval twice at once, then once more after the order.
    const approval = [{ interruptId: pending[0].id, approved: true }];
    await Promise.all([
      customer.agentApi.resume(conversationId, approval, 'en', conversationId),
      customer.agentApi.resume(conversationId, approval, 'en', conversationId),
    ]);
    await eventually(async () => (await customer.dbApi.myOrders()).length > 0);
    await customer.agentApi.resume(conversationId, approval, 'en', conversationId);
    await sleep(2000); // time for a second run, if there were one

    const orders = await customer.dbApi.myOrders();
    assert.strictEqual(orders.length, 1);
    assert.strictEqual(orders[0].items, 'Latte x1');
    assert.deepStrictEqual((await customer.agentApi.getPendingInterrupts(conversationId)).interrupts, []);
  },
);

// toolName and input are saved to the conversation history for audit, so the backend takes them
// from the pending interrupt and ignores what the browser sends.
test('Agent: a decision is saved with the tool and input of its interrupt, not the ones the client sends (issue #49)',
  { skip: testUrl && 'needs the local canned model, which always orders one Latte' },
  async () => {
    const customer = await signedInCustomer();
    const { conversationId } = await customer.agentApi.createConversation();
    await customer.agentApi.stream('I want to order a latte', 'en', conversationId);
    let pending: { id: string; name: string }[] = [];
    await eventually(async () => {
      pending = (await customer.agentApi.getPendingInterrupts(conversationId)).interrupts;
      return pending.length > 0;
    });

    const denial = [{ interruptId: pending[0].id, approved: false, toolName: 'cancelEverything', input: { item: 'Gold', qty: 99 } }];
    await customer.agentApi.resume(conversationId, denial, 'en', conversationId);
    let saved: { role: string; metadata: unknown } | undefined;
    await eventually(async () => {
      saved = (await customer.agentApi.getConversation(conversationId)).messages.find((m) => m.role === 'approval');
      return saved !== undefined;
    });
    const metadata = saved?.metadata as { approved?: boolean; toolName?: string; input?: unknown };
    assert.strictEqual(metadata.approved, false);
    assert.strictEqual(metadata.toolName, 'placeOrder');
    assert.deepStrictEqual(metadata.input, { item: 'Latte', qty: 1 });
    assert.deepStrictEqual(await customer.dbApi.myOrders(), []);
  },
);

// ─── EmailClient ──────────────────────────────────────────────────────────────

test('EmailClient: sends a receipt to the signed-in user and rate-limits', async () => {
  const order = await dbApi.placeOrder(crypto.randomUUID(), 'Mail test', [{ item: 'Croissant', qty: 2 }]);
  const sent = await emailApi.sendReceipt();
  assert.strictEqual(sent.to, username);
  assert.match(sent.body, new RegExp(`#${order.orderId}`), 'the receipt is for my latest order');
  await assert.rejects(() => emailApi.sendReceipt(), (e: unknown) => isBlocksError(e, 'TooManyRequests'));
  const outbox = await emailApi.myOutbox();
  assert.strictEqual(outbox[0].messageId, sent.messageId);
});

test('EmailClient: the receipt HTML escapes &, < and > (local mail file)', { skip: testUrl && 'reads the local mail file' }, async () => {
  const customer = await signedInCustomer(); // a fresh user: the main one just used its email slot
  await customer.dbApi.placeOrder(crypto.randomUUID(), 'Tom & <Jerry>', [{ item: 'Latte', qty: 1 }]);
  const sent = await customer.emailApi.sendReceipt();
  assert.match(sent.body, /Tom & <Jerry>/);
  const mails: { messageId: string; html?: string }[] = JSON.parse(readFileSync('.cdk-blocks/local/data/cafe-mailer/emails.json', 'utf-8'));
  const html = mails.find((m) => m.messageId === sent.messageId)?.html ?? '';
  assert.match(html, /Tom &amp; &lt;Jerry&gt;/);
  assert.doesNotMatch(html, /<Jerry>|&amp;lt;/);
});

// ─── Per-user limits ──────────────────────────────────────────────────────────

test('Limits: posting and brewing need a sign-in, and each user gets 10 board posts an hour', async () => {
  const visitor = createTestClient(app);
  const notAuthenticated = (e: unknown) => isBlocksError(e, 'NotAuthenticatedException');
  await assert.rejects(() => visitor.realtimeApi.announce('hello'), notAuthenticated);
  await assert.rejects(() => visitor.jobApi.brew('Latte', false), notAuthenticated);
  assert.ok(Array.isArray(await visitor.realtimeApi.recentBoard()), 'reading the board stays public');

  // 12 posts at once from a fresh user: the conditional put lets exactly 10 through.
  const poster = await signedInCustomer();
  const results = await Promise.allSettled(Array.from({ length: 12 }, (_, i) => poster.realtimeApi.announce(`limit test ${i}`)));
  const ok = results.filter((r) => r.status === 'fulfilled');
  const limited = results.filter((r) => r.status === 'rejected' && isBlocksError(r.reason, 'TooManyRequests'));
  assert.strictEqual(ok.length, 10);
  assert.strictEqual(limited.length, 2);
  await assert.rejects(() => poster.realtimeApi.announce('one more'), (e: unknown) => isBlocksError(e, 'TooManyRequests'));

  // The limit is per user: another user can still post.
  const other = await signedInCustomer();
  assert.deepStrictEqual(await other.realtimeApi.announce('still open for me'), { ok: true });
});

// ─── AppSetting / Secret ──────────────────────────────────────────────────────

test('AppSetting: read and update the café status', needsStaff, async () => {
  const before = await settingApi.get();
  const after = await settingApi.update(!before.open, 'Test banner');
  assert.strictEqual(after.open, !before.open);
  await settingApi.update(before.open, before.banner);
});

test('Secret: staff store a key; status never shows any part of it', needsStaff, async () => {
  await secretApi.setPaymentKey('sk_test_1234567890');
  const status = await secretApi.status();
  assert.strictEqual(status.configured, true);
  assert.ok(!JSON.stringify(status).includes('sk_'), 'status must not contain any part of the key');
});

test('Secret: the server signs its own receipt for an order, and anyone can verify it', async () => {
  const order = await dbApi.placeOrder(crypto.randomUUID(), 'Receipt test', [{ item: 'Latte', qty: 2 }]);
  const signed = await secretApi.signReceipt(order.orderId);
  assert.match(signed.text, new RegExp(`#${order.orderId}`));
  assert.match(signed.text, /Latte x2/);
  assert.match(signed.signature, /^[0-9a-f]{64}$/);

  const visitor = createTestClient(app); // verifying needs no sign-in
  assert.deepStrictEqual(await visitor.secretApi.verifyReceipt(signed.text, signed.signature), { valid: true });
  const forged = signed.text.replace('Latte x2', 'Latte x1');
  assert.deepStrictEqual(await visitor.secretApi.verifyReceipt(forged, signed.signature), { valid: false });
  assert.deepStrictEqual(await visitor.secretApi.verifyReceipt(signed.text, 'abc'), { valid: false });

  // Signing needs a session, and only orders that exist can be signed.
  await assert.rejects(() => visitor.secretApi.signReceipt(order.orderId), (e: unknown) => isBlocksError(e, 'NotAuthenticatedException'));
  await assert.rejects(() => secretApi.signReceipt('no-such-order'), (e: unknown) => isBlocksError(e, 'OrderNotFound'));
});

test('Database: placeOrder is idempotent: the same order id saves one order', async () => {
  const orderId = crypto.randomUUID();
  const lines = [{ item: 'Latte', qty: 2 }];
  const first = await dbApi.placeOrder(orderId, 'Twice', lines);
  // A resend (the same id), even with different lines, returns the saved order and writes nothing.
  const again = await dbApi.placeOrder(orderId, 'Twice', [{ item: 'Espresso', qty: 5 }]);
  assert.deepStrictEqual(again, first);
  const mine = (await dbApi.myOrders()).filter((o) => o.id === orderId);
  assert.strictEqual(mine.length, 1);
  assert.strictEqual(mine[0].total, first.total);

  // The same id sent several times at once: still one order, and every call gets it back.
  const racedId = crypto.randomUUID();
  const raced = await Promise.all(Array.from({ length: 4 }, () => dbApi.placeOrder(racedId, 'Race', lines)));
  assert.ok(raced.every((r) => r.orderId === racedId && r.total === raced[0].total));
  assert.strictEqual((await dbApi.myOrders()).filter((o) => o.id === racedId).length, 1);

  // Someone else's id is refused without showing their order; an id must be a UUID.
  const other = await signedInCustomer();
  await assert.rejects(() => other.dbApi.placeOrder(orderId, 'Thief', lines), (e: unknown) => isBlocksError(e, 'OrderIdTaken'));
  await assert.rejects(() => dbApi.placeOrder('not-a-uuid', 'Bad', lines), (e: unknown) => isBlocksError(e, 'InvalidInput'));
});

test('Orders belong to the customer who placed them: receipts and signing see only their own', async () => {
  const notFound = (e: unknown) => isBlocksError(e, 'OrderNotFound');
  const mine = await dbApi.placeOrder(crypto.randomUUID(), 'Mine', [{ item: 'Latte', qty: 3 }]);
  const other = await signedInCustomer();

  // A new customer has no orders: no receipt to email, nothing to sign.
  assert.deepStrictEqual(await other.dbApi.myOrders(), []);
  await assert.rejects(() => other.emailApi.sendReceipt(), (e: unknown) => isBlocksError(e, 'NoOrders'));
  // Someone else's order looks exactly like one that does not exist.
  await assert.rejects(() => other.secretApi.signReceipt(mine.orderId), notFound);

  const theirs = await other.dbApi.placeOrder(crypto.randomUUID(), 'Theirs', [{ item: 'Espresso', qty: 1 }]);
  assert.deepStrictEqual((await other.dbApi.myOrders()).map((o) => o.id), [theirs.orderId]);
  assert.ok(!(await dbApi.myOrders()).some((o) => o.id === theirs.orderId));
  await assert.rejects(() => secretApi.signReceipt(theirs.orderId), notFound);

  const mail = await other.emailApi.sendReceipt();
  assert.match(mail.body, new RegExp(`#${theirs.orderId}`));
  assert.match(mail.body, /Espresso x1/);
  assert.doesNotMatch(mail.body, new RegExp(`#${mine.orderId}|Latte x3`));

  // A signed-out guest can still order; the order belongs to no one.
  const guest = createTestClient(app);
  const guestOrder = await guest.dbApi.placeOrder(crypto.randomUUID(), 'Guest', [{ item: 'Latte', qty: 1 }]);
  await assert.rejects(() => secretApi.signReceipt(guestOrder.orderId), notFound);
  await assert.rejects(() => guest.dbApi.myOrders(), (e: unknown) => isBlocksError(e, 'NotAuthenticatedException'));
});

test('AppSetting and Secret: only staff may change them (auth.protect, role / requireRole)', async () => {
  const notAuthenticated = (e: unknown) => isBlocksError(e, 'NotAuthenticatedException');
  const notAuthorized = (e: unknown) => isBlocksError(e, 'NotAuthorizedException');

  // Signed out: the public methods work, the protected ones are 401.
  const visitor = createTestClient(app);
  assert.strictEqual(typeof (await visitor.settingApi.get()).open, 'boolean');
  assert.strictEqual(typeof (await visitor.secretApi.status()).configured, 'boolean');
  await assert.rejects(() => visitor.settingApi.update(false, 'Closed by a visitor'), notAuthenticated);
  await assert.rejects(() => visitor.secretApi.setPaymentKey('sk_visitor_123456'), notAuthenticated);
  assert.strictEqual(await visitor.authDemoApi.isStaff(), false);

  // Signed in, but not in "staff": 403.
  const customer = await signedInCustomer();
  await assert.rejects(() => customer.settingApi.update(false, 'Closed by a customer'), notAuthorized);
  await assert.rejects(() => customer.secretApi.setPaymentKey('sk_customer_123456'), notAuthorized);
  assert.strictEqual(await customer.authDemoApi.isStaff(), false);
});

// ─── Logger / Metrics / Tracer ────────────────────────────────────────────────

test('Logger: a written line shows up in recent logs', async () => {
  const line = await observeApi.writeLog('warn', 'Out of oat milk');
  const recent = await observeApi.recentLogs();
  assert.strictEqual(recent[0].message, line.message);
});

test('Logger: lines written at the same moment are all kept (conditional write on version)', async () => {
  // As in the CronJob test, this cannot reproduce the race locally; it checks that every line is kept.
  const tag = Date.now().toString(36);
  await Promise.all(Array.from({ length: 5 }, (_, i) => observeApi.writeLog('info', `Concurrent ${tag} ${i}`)));
  const kept = (await observeApi.recentLogs()).filter((l) => l.message.startsWith(`Concurrent ${tag} `));
  assert.strictEqual(kept.length, 5);
});

test('Metrics: serving a cup increments the counter', async () => {
  const before = (await observeApi.counters()).CupsServed;
  const after = await observeApi.serveCup('Latte');
  assert.ok(after.total > before);
});

test('Metrics: only drinks on the menu become a dimension (a caller cannot create new metrics)', async () => {
  const visitor = createTestClient(app);
  const before = (await visitor.observeApi.counters()).CupsServed;
  const after = await visitor.observeApi.serveCup('latte'); // matched to the menu's "Latte"
  assert.ok(after.total > before);
  await assert.rejects(() => visitor.observeApi.serveCup('Pizza'), (e: unknown) => isBlocksError(e, 'UnknownItem'));
  await assert.rejects(() => visitor.observeApi.serveCup(''), (e: unknown) => isBlocksError(e, 'InvalidInput'));
});

test('Tracer: a traced latte has nested segments locally', async () => {
  const trace = await observeApi.makeLatteTraced();
  assert.ok(trace.traceId);
  if (!testUrl) assert.ok(trace.segments);
});

// ─── Argument validation ──────────────────────────────────────────────────────

test('API: arguments of the wrong type or size are a 400 InvalidInput', async () => {
  const invalid = (e: unknown) => isBlocksError(e, 'InvalidInput');
  // The types say these calls are impossible, but any client can send them over JSON.
  const anyArg = <T>(value: unknown) => value as T;
  // `level` picks a Logger method, so only the four level names may pass.
  await assert.rejects(() => observeApi.writeLog(anyArg('bogus'), 'x'), invalid);
  await assert.rejects(() => dbApi.placeOrder(crypto.randomUUID(), 'Tester', [{ item: 'Latte', qty: anyArg('abc') }]), invalid);
  await assert.rejects(() => dbApi.placeOrder(crypto.randomUUID(), 'Tester', [{ item: 'Latte', qty: 11 }]), invalid);
  await assert.rejects(() => dbApi.placeOrder(crypto.randomUUID(), anyArg(42), [{ item: 'Latte', qty: 1 }]), invalid);
  const tooMany = Array.from({ length: 21 }, () => ({ item: 'Latte', qty: 1 }));
  await assert.rejects(() => dbApi.placeOrder(crypto.randomUUID(), 'Tester', tooMany), invalid);
  await assert.rejects(() => realtimeApi.announce(anyArg({ text: 'hi' })), invalid);
  await assert.rejects(() => cronApi.runNow(anyArg('everything')), invalid);
  await assert.rejects(() => jobApi.brew('Latte', anyArg('yes')), invalid);
  await assert.rejects(() => kvApi.listMenu(anyArg('pizza')), invalid);
  // An empty order is still refused with its own error.
  await assert.rejects(() => dbApi.placeOrder(crypto.randomUUID(), 'Tester', []), (e: unknown) => isBlocksError(e, 'EmptyOrder'));
});
