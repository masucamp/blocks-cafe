/**
 * Blocks Café — backend (cdk-blocks/index.ts)
 *
 * A small café app that uses every AWS CDK Blocks Building Block once, so you
 * can see what each one is for. Each section below is one block:
 *
 *   Data & storage ....... KVStore (menu), Database (orders, SQL), FileBucket (photos)
 *   Authentication ....... Auth (customers + "staff" group)
 *   Compute & jobs ....... AsyncJob (brewing), CronJob (cleaning / daily report), Compute
 *   AI ................... Agent (AI barista), KnowledgeBase (café FAQ)
 *   Communication ........ Realtime (order board), EmailClient (receipts)
 *   Configuration ........ AppSetting (open/closed + banner), Secret (payment key)
 *   Observability ........ Logger, Metrics, Tracer, Dashboard
 *   Core ................. ApiNamespace, ApiError, RawRoute
 *   (Hosting and Pipeline are deploy-time constructs: see index.cdk.ts / pipeline.cdk.ts)
 *
 * Everything runs locally with `npm run dev` — no AWS account needed. Each
 * block switches to its local mock automatically.
 *
 * Every ApiNamespace method is a public endpoint unless it calls
 * `auth.requireAuth(context)` (or `requireRole`). Look for those calls, and for
 * namespaces made with `auth.protect(...)`, whose `methods` need a session.
 */
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  Agent,
  ApiError,
  ApiNamespace,
  AppSetting,
  AsyncJob,
  Auth,
  AuthErrors,
  Compute,
  CronJob,
  Dashboard,
  Database,
  DatabaseErrors,
  EmailClient,
  FileBucket,
  KnowledgeBase,
  KVStore,
  KVStoreErrors,
  Logger,
  Metrics,
  RawRoute,
  Realtime,
  Scope,
  Secret,
  Tracer,
  getDeploymentType,
  isAuthError,
  isBlocksError,
  sql,
} from 'aws-cdk-blocks';
import type { InterruptResponse } from '@aws-cdk-blocks/bb-agent';
import { z } from 'zod';

// The block ids below are permanent: renaming one creates a new, empty resource.
const scope = new Scope('cafe');

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const newId = () => randomUUID().slice(0, 8);

/** Text for an HTML body: `&` first, so the `&` of `&lt;` is not escaped again. */
const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * True only when a conditional KVStore write lost to another writer: read again and retry.
 * Any other error (a schema failure, a network error) is rethrown, not retried.
 */
const lostWriteRace = (e: unknown) => isBlocksError(e, KVStoreErrors.ConditionalCheckFailed);

/**
 * API arguments arrive as JSON from any client: their TypeScript types are not checked
 * on the wire. Each method parses its arguments first, so a wrong type or size is a
 * 400 InvalidInput here instead of a crash or a database error further down.
 */
function parseArgs<T extends z.ZodTuple>(schema: T, args: unknown[]): z.output<T> {
  const result = schema.safeParse(args);
  if (!result.success) {
    throw new ApiError(`Invalid input: ${z.prettifyError(result.error)}`, 400, { name: 'InvalidInput' });
  }
  return result.data;
}

// ═════════════════════════════════════════════════════════════════════════════
// Observability — Logger / Metrics / Tracer / Dashboard
// Declared first because the other sections log and emit metrics.
// ═════════════════════════════════════════════════════════════════════════════

/** Structured JSON logs. Locally they print in the `npm run dev` terminal; on AWS, CloudWatch Logs. */
const log = new Logger(scope, 'log', { level: 'debug', defaultContext: { service: 'blocks-cafe' } });

/** Custom CloudWatch metrics (Embedded Metric Format). Locally the EMF JSON prints to the terminal. */
const metrics = new Metrics(scope, 'metrics', { namespace: 'BlocksCafe' });

/** X-Ray traces. Locally the last 100 traces are written to .cdk-blocks/local/data/<id>/traces.json. */
const tracer = new Tracer(scope, 'tracer');

/** A CloudWatch dashboard for logs, traces and the metrics above. Locally: /cdk-blocks/dashboard. */
new Dashboard(scope, 'dashboard', {
  title: 'Blocks Café',
  metrics: {
    metrics,
    metricConfigs: [
      { name: 'CupsServed', title: 'Cups served' },
      { name: 'BrewTime', stat: 'p95', title: 'Brew time (p95)' },
      { name: 'OrdersPlaced', title: 'Orders placed' },
    ],
  },
});

// Logger and Metrics have no read-back API, so the demo keeps a small copy of
// recent log lines and counters in a KVStore to show them in the browser.
// The log message comes from the user, so the store gets a schema (the block checks every put).
const LOG_LEVELS = ['debug', 'info', 'warn', 'error'] as const;
const logLineSchema = z.object({
  level: z.enum(LOG_LEVELS),
  message: z.string().max(120),
  context: z.record(z.string(), z.unknown()),
  timestamp: z.string(),
});
type LogLine = z.infer<typeof logLineSchema>;
/**
 * One item, 'recent', holds the last 20 lines. `version` goes up with every write, so a write can
 * check that nobody changed the list since it was read (as boardHistory does). Items saved before
 * `version` existed have none.
 */
const recentLogs = new KVStore(scope, 'recent-logs', {
  schema: z.object({ version: z.number().int().min(1).optional(), lines: z.array(logLineSchema).max(20) }),
});
// Only the app writes the counters, so they stay plain numbers.
const counters = new KVStore<number>(scope, 'counters');

async function recentLogLines(): Promise<LogLine[]> {
  // Data saved before the schema existed is a bare array; it has no `lines`, so it reads as empty.
  return (await recentLogs.get('recent'))?.lines ?? [];
}

async function remember(line: LogLine) {
  // No atomic append: write only if nobody changed the list since we read it, else read again.
  for (let attempt = 0; attempt < 10; attempt++) {
    const current = await recentLogs.get('recent');
    const next = { version: (current?.version ?? 0) + 1, lines: [line, ...(current?.lines ?? [])].slice(0, 20) };
    try {
      if (current === null) await recentLogs.put('recent', next, { ifNotExists: true });
      else if (current.version === undefined) await recentLogs.put('recent', next); // a list saved before `version`: upgrade it once
      else await recentLogs.put('recent', next, { ifFieldEquals: { version: current.version } });
      return;
    } catch (e: unknown) {
      if (!lostWriteRace(e)) throw e;
    }
  }
  log.warn('Recent logs are busy; line not kept', { level: line.level });
}

async function bump(name: string, by = 1) {
  // KVStore has no atomic increment: read, then write only if nobody changed it.
  for (let attempt = 0; attempt < 10; attempt++) {
    const current = await counters.get(name);
    try {
      if (current === null) await counters.put(name, by, { ifNotExists: true });
      else await counters.put(name, current + by, { ifValueEquals: current });
      return current === null ? by : current + by;
    } catch (e: unknown) {
      if (!lostWriteRace(e)) throw e;
    }
  }
  throw new ApiError('Counter is busy, try again', 409, { name: 'CounterBusy', retriable: true });
}

/**
 * Runs a follow-up step after the real work is saved: a failure is logged, not thrown.
 * Use it where failing the whole call would be worse than missing the step — for example
 * an order that is already committed: an error would make the customer order again.
 */
async function bestEffort(step: string, context: Record<string, unknown>, fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch (e: unknown) {
    log.warn(`Skipped after a failure: ${step}`, { ...context, error: e instanceof Error ? `${e.name}: ${e.message}` : String(e) });
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// Auth — customers sign up with email + password; staff are a Cognito group
// ═════════════════════════════════════════════════════════════════════════════
const auth = new Auth(scope, 'auth', {
  users: { signInWith: ['email'], caseSensitive: false, groups: ['staff'] },
  admin: {}, // enables auth.admin.* (used by the local-only "become staff" demo)
  // A demo pool: `npm run destroy` deletes it with its users. Use 'retain' for real users.
  removalPolicy: 'destroy',
  // Local dev only: no email is sent, the code is printed in the terminal.
  codeDelivery: async (username, code, purpose) => {
    console.log(`[auth] ${purpose} code for ${username}: ${code}`);
  },
});

// ─── Per-user limits ─────────────────────────────────────────────────────────
// Signing up is free, so a sign-in alone does not stop one user from posting to the board,
// queueing jobs, sending mail or calling Bedrock in a loop. This is the per-user counter the
// EmailClient docs sketch ("Per-user send limit"): one key per user and fixed time window, so
// each window starts on a fresh key and the old one expires on its own (expiresAt on the put),
// updated with a conditional put, so two concurrent calls cannot both take the last slot.
// (Only the server writes these counts, so the store needs no schema.)
const LIMITS = {
  announce: { max: 10, windowSeconds: 3600 }, // board posts per hour
  brew: { max: 20, windowSeconds: 3600 }, // background jobs per hour
  barista: { max: 30, windowSeconds: 86_400 }, // AI barista messages per day (Bedrock on AWS)
  email: { max: 1, windowSeconds: 10 }, // receipt emails per 10 seconds
} as const;
type LimitedAction = keyof typeof LIMITS;

const usageCounts = new KVStore<number>(scope, 'usage-counts');

/** Takes one slot of `action` for this user, or throws 429 TooManyRequests when the window is full. */
async function takeSlot(action: LimitedAction, userSub: string): Promise<void> {
  const { max, windowSeconds } = LIMITS[action];
  const windowStart = Math.floor(Date.now() / 1000 / windowSeconds) * windowSeconds;
  const key = `${action}:${userSub}:${windowStart}`;
  const expiresAt = windowStart + windowSeconds;
  for (let attempt = 0; attempt < 10; attempt++) {
    // A strongly consistent read sees the latest count, so fewer calls lose the race below.
    const count = await usageCounts.get(key, { consistentRead: true });
    if (count !== null && count >= max) {
      throw new ApiError(`Limit reached (${max} per ${windowSeconds} s). Try again later.`, 429, {
        name: 'TooManyRequests',
        retriable: true,
      });
    }
    try {
      await usageCounts.put(
        key,
        (count ?? 0) + 1,
        count === null ? { ifNotExists: true, expiresAt } : { ifValueEquals: count, expiresAt },
      );
      return;
    } catch (e: unknown) {
      if (!lostWriteRace(e)) throw e; // another call took a slot first: read again
    }
  }
  throw new ApiError('Too many requests at once. Try again.', 429, { name: 'TooManyRequests', retriable: true });
}

/** Sign-up / sign-in state machine used by the UI components. */
export const authApi = auth.createApi();

export const authDemoApi = new ApiNamespace(scope, 'authDemoApi', (context) => ({
  /** Public: returns the signed-in user, or null. */
  async whoAmI() {
    const user = await auth.getCurrentUser(context);
    if (!user) return null;
    return { userId: user.userId, email: user.attributes.email ?? null, groups: user.groups };
  },
  /** Signed-in users only (401 otherwise). */
  async memberSecret() {
    const user = await auth.requireAuth(context);
    return { message: 'Members get 10% off today!', for: user.attributes.email ?? user.userId };
  },
  /**
   * Whether the caller may use the staff-only methods. requireRole reads the groups live
   * from the user pool, so this is right at once after becomeStaff; the groups on the
   * session user (whoAmI) change only at the next sign-in.
   */
  async isStaff() {
    try {
      await auth.requireRole(context, 'staff');
      return true;
    } catch (e: unknown) {
      if (isAuthError(e, AuthErrors.NotAuthenticated) || isAuthError(e, AuthErrors.NotAuthorized)) return false;
      throw e;
    }
  },
  /** "staff" group only (403 for other users). */
  async staffOnly() {
    await auth.requireRole(context, 'staff');
    return { message: 'Staff memo: the milk delivery arrives at 7:30.' };
  },
  /**
   * Demo shortcut so you can try requireRole without an admin console.
   * Refused anywhere but local dev — never let users pick their own role in production.
   */
  async becomeStaff() {
    const user = await auth.requireAuth(context);
    if (getDeploymentType() !== 'local') {
      throw new ApiError('Only available in local dev', 403, { name: 'LocalOnly' });
    }
    await auth.admin.addUserToGroup(user.username, 'staff');
    return { ok: true };
  },
}));

// ═════════════════════════════════════════════════════════════════════════════
// KVStore — the menu (DynamoDB on AWS)
// ═════════════════════════════════════════════════════════════════════════════
/** Icon names for menu items (the browser maps each one to an SVG icon). */
const MENU_ICONS = ['coffee', 'milk', 'ice', 'tea', 'croissant', 'cake', 'cookie', 'sandwich'] as const;
type MenuIcon = (typeof MENU_ICONS)[number];

const menuItemSchema = z.object({
  category: z.enum(['coffee', 'tea', 'food']), // partition key
  itemId: z.string(), // sort key
  name: z.string().min(1).max(40),
  icon: z.enum(MENU_ICONS), // the frontend draws it with lucide-react
  price: z.number().int().min(0).max(10000),
  likes: z.number().int(),
  version: z.number().int(), // optimistic locking
});
type MenuItem = z.infer<typeof menuItemSchema>;

const menu = new KVStore(scope, 'menu', {
  schema: menuItemSchema,
  key: { partitionKey: 'category', sortKey: 'itemId' },
});

const SEED_MENU: MenuItem[] = [
  { category: 'coffee', itemId: 'espresso', name: 'Espresso', icon: 'coffee', price: 380, likes: 0, version: 1 },
  { category: 'coffee', itemId: 'latte', name: 'Latte', icon: 'milk', price: 480, likes: 0, version: 1 },
  { category: 'coffee', itemId: 'cold-brew', name: 'Cold Brew', icon: 'ice', price: 450, likes: 0, version: 1 },
  { category: 'tea', itemId: 'matcha-latte', name: 'Matcha Latte', icon: 'tea', price: 520, likes: 0, version: 1 },
  { category: 'food', itemId: 'croissant', name: 'Croissant', icon: 'croissant', price: 320, likes: 0, version: 1 },
  { category: 'food', itemId: 'matcha-cake', name: 'Matcha Cake', icon: 'cake', price: 550, likes: 0, version: 1 },
];
const CATEGORIES = ['coffee', 'tea', 'food'] as const;
type Category = (typeof CATEGORIES)[number];

// Argument schemas shared by several methods (see parseArgs).
const categoryArg = z.enum(CATEGORIES);
const idArg = z.string().min(1).max(100);
const langArg = z.string().max(20);

// The default menu is written once, on the first run. A flag records that, so a menu that staff
// emptied stays empty instead of coming back on the next read. Only the server writes it.
const menuMeta = new KVStore<number>(scope, 'menu-meta');
let menuSeeded = false; // per process: skip the flag check once it is known to be set

/** Sets the "seeded" flag; true if this call set it, false if it was already set. */
async function markMenuSeeded(): Promise<boolean> {
  try {
    await menuMeta.put('seeded', Date.now(), { ifNotExists: true });
    return true;
  } catch (e: unknown) {
    if (!lostWriteRace(e)) throw e;
    return false;
  } finally {
    menuSeeded = true;
  }
}

async function seedMenu() {
  for (const item of SEED_MENU) {
    // Overwrites an item with the same key, so a seeded item comes back as it was (likes 0).
    await menu.put({ category: item.category, itemId: item.itemId }, item);
  }
}

async function listMenu(category?: Category): Promise<MenuItem[]> {
  const cats = category ? [category] : CATEGORIES;
  const items: MenuItem[] = [];
  for (const c of cats) {
    for await (const entry of menu.query({ where: { category: { equals: c } } })) items.push(entry.value);
  }
  if (category || menuSeeded) return items;
  // A menu saved before the flag existed is not empty: record that it was seeded.
  if (items.length > 0) {
    await markMenuSeeded();
    return items;
  }
  // First run: only the call that sets the flag seeds, so concurrent first reads seed once.
  if (!(await markMenuSeeded())) return items;
  await seedMenu();
  return [...SEED_MENU];
}

async function findMenuItem(name: string): Promise<MenuItem | null> {
  const all = await listMenu();
  const needle = name.trim().toLowerCase();
  return all.find((m) => m.name.toLowerCase() === needle || m.itemId === needle) ?? null;
}

// Anyone may read the menu and like an item (the like is the conditional-write demo);
// changing the menu is for the "staff" group (auth.protect with role, as in settingApi).
export const kvApi = auth.protect(
  scope,
  'kvApi',
  {
    public: () => ({
      /** query() by partition key — one query per category. */
      async listMenu(category?: Category) {
        [category] = parseArgs(z.tuple([categoryArg.optional()]), [category]);
        return listMenu(category);
      },
      /** Conditional write: only succeeds if `version` is unchanged (optimistic locking). */
      async like(category: Category, itemId: string) {
        [category, itemId] = parseArgs(z.tuple([categoryArg, idArg]), [category, itemId]);
        for (let attempt = 0; attempt < 10; attempt++) {
          const item = await menu.get({ category, itemId });
          if (!item) throw new ApiError('Menu item not found', 404, { name: 'MenuItemNotFound' });
          try {
            const next = { ...item, likes: item.likes + 1, version: item.version + 1 };
            await menu.put({ category, itemId }, next, { ifFieldEquals: { version: item.version } });
            return { likes: next.likes, attempts: attempt + 1 };
          } catch (e: unknown) {
            if (!lostWriteRace(e)) throw e; // someone else wrote first: read again and retry
          }
        }
        throw new ApiError('Too many concurrent likes', 409, { name: 'LikeConflict', retriable: true });
      },
    }),
    methods: () => ({
      /** put() with a schema: the block checks the whole item again before it writes. */
      async addItem(category: Category, name: string, icon: MenuIcon, price: number) {
        [category, name, icon, price] = parseArgs(
          z.tuple([categoryArg, menuItemSchema.shape.name, menuItemSchema.shape.icon, menuItemSchema.shape.price]),
          [category, name, icon, price],
        );
        const itemId = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 20)}-${newId()}`;
        const item: MenuItem = { category, itemId, name, icon, price, likes: 0, version: 1 };
        await menu.put({ category, itemId }, item, { ifNotExists: true });
        log.info('Menu item added', { category, itemId });
        return item;
      },
      async deleteItem(category: Category, itemId: string) {
        [category, itemId] = parseArgs(z.tuple([categoryArg, idArg]), [category, itemId]);
        await menu.delete({ category, itemId });
        return { ok: true };
      },
      /** Back to the six default items: every other item is deleted, and likes start at 0. */
      async resetMenu() {
        for (const item of await listMenu()) await menu.delete({ category: item.category, itemId: item.itemId });
        await seedMenu();
        await markMenuSeeded();
        log.info('Menu reset to the defaults');
        return listMenu();
      },
    }),
  },
  { role: 'staff' },
);

// ═════════════════════════════════════════════════════════════════════════════
// Realtime — the live order board (API Gateway WebSocket on AWS)
// ═════════════════════════════════════════════════════════════════════════════
const boardMessageSchema = z.object({
  kind: z.enum(['order', 'brew', 'announce']),
  text: z.string().max(200),
  at: z.number(),
});
type BoardMessage = z.infer<typeof boardMessageSchema>;

const realtime = new Realtime(scope, 'live', {
  namespaces: {
    board: Realtime.namespace(boardMessageSchema),
  },
});
const BOARD_CHANNEL = 'main';

// Realtime only delivers to pages that are subscribed right now. A page opened later reads
// the last messages from this KVStore first, then keeps up through the channel.
// It holds announcements users type, so it gets a schema: the same message schema as the channel.
const boardHistory = new KVStore(scope, 'board-history', {
  schema: z.object({ version: z.number().int(), messages: z.array(boardMessageSchema).max(20) }),
});

async function rememberBoard(message: BoardMessage) {
  // No atomic append: write only if nobody changed the list since we read it.
  for (let attempt = 0; attempt < 10; attempt++) {
    const current = await boardHistory.get('recent');
    const next = { version: (current?.version ?? 0) + 1, messages: [message, ...(current?.messages ?? [])].slice(0, 20) };
    try {
      if (current === null) await boardHistory.put('recent', next, { ifNotExists: true });
      else await boardHistory.put('recent', next, { ifFieldEquals: { version: current.version } });
      return;
    } catch (e: unknown) {
      if (!lostWriteRace(e)) throw e;
    }
  }
  log.warn('Board history is busy; message not kept', { kind: message.kind });
}

async function announce(kind: BoardMessage['kind'], text: string) {
  // A long order (up to 20 lines) can exceed the schema's 200 characters, so cut it here.
  const message: BoardMessage = { kind, text: text.length > 200 ? `${text.slice(0, 199)}…` : text, at: Date.now() };
  await rememberBoard(message);
  await realtime.publish('board', BOARD_CHANNEL, message);
}

// Anyone can watch the board; posting needs a sign-in and is limited per user.
export const realtimeApi = auth.protect(scope, 'realtimeApi', {
  public: () => ({
    /** Returns a channel handle; the browser calls .subscribe() on it. Publishing stays on the server. */
    async subscribeBoard() {
      return realtime.getChannel('board', BOARD_CHANNEL, { scope: 'exact' });
    },
    /** The last messages, newest first, for a page that was not subscribed when they were sent. */
    async recentBoard() {
      return (await boardHistory.get('recent'))?.messages ?? [];
    },
  }),
  methods: (_context, user) => ({
    async announce(text: string) {
      [text] = parseArgs(z.tuple([z.string().max(1000)]), [text]);
      const clean = text.trim().slice(0, 120);
      if (!clean) throw new ApiError('Message is empty', 400, { name: 'EmptyMessage' });
      await takeSlot('announce', user.userSub);
      await announce('announce', clean);
      return { ok: true };
    },
  }),
});

// ═════════════════════════════════════════════════════════════════════════════
// Database — orders in PostgreSQL (Aurora DSQL on AWS, PGlite locally)
// Schema: cdk-blocks/migrations/orders/*.sql (applied automatically)
// ═════════════════════════════════════════════════════════════════════════════
const ordersDb = new Database(scope, 'orders');

type PlacedOrder = { orderId: string; total: number; lines: { item: string; qty: number; unitPrice: number }[] };

/**
 * A saved order as placeOrder returns it, or null if there is none with this id.
 * An id that belongs to someone else is refused, so a guessed id reveals nothing.
 */
async function savedOrder(orderId: string, userSub: string | null): Promise<PlacedOrder | null> {
  const rows = await ordersDb.query<{ userSub: string | null; item: string; qty: number; unitPrice: number }>(sql`
    SELECT o.user_sub AS "userSub", i.item, i.qty, i.unit_price AS "unitPrice"
      FROM orders o JOIN order_items i ON i.order_id = o.id
     WHERE o.id = ${orderId}
     ORDER BY i.id`);
  if (rows.length === 0) return null;
  if (rows[0].userSub !== userSub) {
    throw new ApiError('This order id is already used', 409, { name: 'OrderIdTaken' });
  }
  const lines = rows.map(({ item, qty, unitPrice }) => ({ item, qty, unitPrice }));
  return { orderId, total: lines.reduce((sum, l) => sum + l.qty * l.unitPrice, 0), lines };
}

/**
 * Idempotent: the caller chooses `orderId` once per order and sends the same id when it retries.
 * API calls are delivered at least once (core docs, "Closed connections and the single resend"),
 * so a resent call must not save the order twice. If the id is already saved, the saved order is
 * returned and nothing is written, announced or counted again.
 * `userSub` records who placed the order (null for a signed-out guest), so receipts show only their own orders.
 */
async function placeOrder(orderId: string, customer: string, lines: { item: string; qty: number }[], userSub: string | null) {
  const already = await savedOrder(orderId, userSub);
  if (already) return already;
  if (lines.length === 0) throw new ApiError('Order is empty', 400, { name: 'EmptyOrder' });
  // Prices come from the KVStore menu, never from the client.
  const priced: { item: string; qty: number; unitPrice: number }[] = [];
  for (const line of lines) {
    const found = await findMenuItem(line.item);
    if (!found) throw new ApiError(`Unknown item: ${line.item}`, 400, { name: 'UnknownItem' });
    priced.push({ item: found.name, qty: line.qty, unitPrice: found.price });
  }
  // One transaction: the order and all its lines are written together, or not at all.
  // Two calls with the same id at once: on DSQL the later commit fails with SerializationFailure and
  // retryOnConflict re-runs it, which then finds the order; where the insert itself fails on the
  // primary key instead, the UniqueConstraintViolation is caught below. Either way one order is saved.
  let created: boolean;
  try {
    created = await ordersDb.transaction(
      async (tx) => {
        const exists = await tx.queryOne<{ id: string }>(sql`SELECT id FROM orders WHERE id = ${orderId}`);
        if (exists) return false;
        await tx.execute(
          sql`INSERT INTO orders (id, customer, created_at, user_sub) VALUES (${orderId}, ${customer}, ${Date.now()}, ${userSub})`,
        );
        for (const p of priced) {
          await tx.execute(
            sql`INSERT INTO order_items (id, order_id, item, qty, unit_price) VALUES (${newId()}, ${orderId}, ${p.item}, ${p.qty}, ${p.unitPrice})`,
          );
        }
        return true;
      },
      { retryOnConflict: true },
    );
  } catch (e: unknown) {
    if (!isBlocksError(e, DatabaseErrors.UniqueConstraintViolation)) throw e;
    created = false;
  }
  if (!created) {
    const saved = await savedOrder(orderId, userSub);
    if (!saved) throw new ApiError('Order could not be saved. Try again.', 409, { name: 'OrderConflict', retriable: true });
    return saved;
  }
  const total = priced.reduce((sum, p) => sum + p.qty * p.unitPrice, 0);
  log.info('Order placed', { orderId, total });
  // The order is committed. The steps below are best-effort, like Realtime delivery itself:
  // if one fails, the customer still gets the order back and does not place it twice.
  metrics.emit('OrdersPlaced', 1, { unit: 'Count' });
  await bestEffort('count the order', { orderId }, () => bump('OrdersPlaced'));
  await bestEffort('announce the order', { orderId }, () =>
    announce('order', `#${orderId.slice(0, 8)} ${customer}: ${priced.map((p) => `${p.item}×${p.qty}`).join(', ')}`),
  );
  return { orderId, total, lines: priced } satisfies PlacedOrder;
}

type OrderSummary = { id: string; customer: string; createdAt: number; items: string; total: number };

export const dbApi = new ApiNamespace(scope, 'dbApi', (context) => ({
  /**
   * Anyone can order; a signed-in customer's order is recorded as theirs.
   * `orderId` is a UUID the client makes once per order and reuses when it retries (idempotent).
   */
  async placeOrder(orderId: string, customer: string, lines: { item: string; qty: number }[]) {
    [orderId, customer, lines] = parseArgs(
      z.tuple([
        z.uuid(),
        z.string().max(100),
        // An empty list passes here and is refused by placeOrder() as EmptyOrder.
        z.array(z.object({ item: z.string().min(1).max(100), qty: z.number().int().min(1).max(10) })).max(20),
      ]),
      [orderId, customer, lines],
    );
    const name = customer.trim().slice(0, 30) || 'Guest';
    const user = await auth.getCurrentUser(context);
    return placeOrder(orderId, name, lines, user?.userSub ?? null);
  },
  /** JOIN + GROUP BY: each order with its total (everyone's: the café's order list). */
  async recentOrders() {
    return ordersDb.query<OrderSummary>(sql`
      SELECT o.id, o.customer, o.created_at::bigint AS "createdAt",
             string_agg(i.item || ' x' || i.qty::text, ', ' ORDER BY i.item) AS items,
             sum(i.qty * i.unit_price)::int AS total
        FROM orders o JOIN order_items i ON i.order_id = o.id
       GROUP BY o.id, o.customer, o.created_at
       ORDER BY o.created_at DESC
       LIMIT 10`);
  },
  /** The signed-in customer's own orders, newest first. */
  async myOrders() {
    const user = await auth.requireAuth(context);
    return ordersDb.query<OrderSummary>(sql`
      SELECT o.id, o.customer, o.created_at::bigint AS "createdAt",
             string_agg(i.item || ' x' || i.qty::text, ', ' ORDER BY i.item) AS items,
             sum(i.qty * i.unit_price)::int AS total
        FROM orders o JOIN order_items i ON i.order_id = o.id
       WHERE o.user_sub = ${user.userSub}
       GROUP BY o.id, o.customer, o.created_at
       ORDER BY o.created_at DESC
       LIMIT 10`);
  },
  /** Aggregation across all orders: what sells best. */
  async salesByItem() {
    return ordersDb.query<{ item: string; cups: number; revenue: number }>(sql`
      SELECT item, sum(qty)::int AS cups, sum(qty * unit_price)::int AS revenue
        FROM order_items GROUP BY item ORDER BY revenue DESC`);
  },
}));

// ═════════════════════════════════════════════════════════════════════════════
// FileBucket — photo gallery (S3 on AWS)
// ═════════════════════════════════════════════════════════════════════════════
const photos = new FileBucket(scope, 'photos', {
  allowedContentTypes: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'],
  maxUploadBytes: 2 * 1024 * 1024,
  // A deployed browser fetches presigned S3 URLs cross-origin, so the bucket
  // needs CORS. Set CAFE_ALLOWED_ORIGINS (comma separated) when you deploy.
  corsRules: [
    {
      allowedOrigins: (process.env.CAFE_ALLOWED_ORIGINS ?? 'http://localhost:3000').split(','),
      allowedMethods: ['GET', 'PUT'],
      allowedHeaders: ['Content-Type'],
    },
  ],
});

export const fileApi = new ApiNamespace(scope, 'fileApi', (context) => ({
  /** Returns an upload handle (a presigned PUT). The browser calls handle.upload(file). */
  async createUpload(fileName: string, contentType: string, size: number) {
    // The bucket itself enforces allowedContentTypes and maxUploadBytes.
    [fileName, contentType, size] = parseArgs(
      z.tuple([z.string().max(255), z.string().min(1).max(100), z.number().int().positive()]),
      [fileName, contentType, size],
    );
    await auth.requireAuth(context);
    const safe = fileName.replace(/[^\w.-]+/g, '_').slice(-60) || 'photo';
    return photos.createUploadHandle(`gallery/${Date.now()}-${newId()}-${safe}`, {
      contentType,
      contentLength: size,
      expiresIn: 300,
    });
  },
  /** Lists files and returns a short-lived download URL for each. */
  async listPhotos() {
    const out: { path: string; size: number; lastModified: number; url: string }[] = [];
    for await (const f of photos.scan({ prefix: 'gallery/' })) {
      out.push({
        path: f.path,
        size: f.size,
        lastModified: f.lastModified.getTime(),
        url: await photos.getUrl(f.path, { expiresIn: 600 }),
      });
    }
    return out.sort((a, b) => b.lastModified - a.lastModified).slice(0, 24);
  },
  async deletePhoto(path: string) {
    [path] = parseArgs(z.tuple([z.string().max(300)]), [path]);
    await auth.requireAuth(context);
    if (!path.startsWith('gallery/')) throw new ApiError('Bad path', 400, { name: 'BadPath' });
    await photos.delete(path);
    return { ok: true };
  },
}));

// ═════════════════════════════════════════════════════════════════════════════
// AsyncJob — brew a drink in the background (SQS + Lambda on AWS)
// ═════════════════════════════════════════════════════════════════════════════
const brewJob = new AsyncJob(scope, 'brew', {
  // The drink name comes from the user: submit() rejects a payload that does not match.
  schema: z.object({ drink: z.string().min(1).max(40), burn: z.boolean() }),
  trackStatus: true, // enables getStatus() / waitUntilComplete()
  maxRetries: 2, // total deliveries, including the first
  maxBatchingWindowSeconds: 0, // start right away on AWS
  handler: async (payload, ctx) => {
    log.info('Brewing started', { jobId: ctx.jobId, drink: payload.drink, attempt: ctx.receiveCount });
    const started = Date.now();
    await sleep(2500); // pretend the espresso machine is busy
    if (payload.burn) throw new Error(`Failed on purpose: ${payload.drink}`); // retried, then marked failed
    metrics.emit('CupsServed', 1, { unit: 'Count' });
    metrics.emit('BrewTime', Date.now() - started, { unit: 'Milliseconds' });
    // The drink is done. A failure below must not fail the job: SQS would deliver it again
    // and the drink would be brewed (and counted) twice.
    await bestEffort('count the cup', { jobId: ctx.jobId }, () => bump('CupsServed'));
    await bestEffort('announce the drink', { jobId: ctx.jobId }, () =>
      announce('brew', `${payload.drink} is ready! (job ${ctx.jobId.slice(0, 8)})`),
    );
  },
});

// Each job runs on SQS + Lambda on AWS, so starting one needs a sign-in and is limited per user.
export const jobApi = auth.protect(scope, 'jobApi', {
  public: () => ({
    /** Poll this from the browser: queued → processing → complete / failed. */
    async status(jobId: string) {
      [jobId] = parseArgs(z.tuple([idArg]), [jobId]);
      return brewJob.getStatus(jobId);
    },
  }),
  methods: (_context, user) => ({
    /** submit() returns immediately with a jobId; the work happens later. */
    async brew(drink: string, burn: boolean) {
      [drink, burn] = parseArgs(z.tuple([z.string().max(100), z.boolean()]), [drink, burn]);
      await takeSlot('brew', user.userSub);
      return brewJob.submit({ drink: drink.slice(0, 40) || 'Coffee', burn });
    },
  }),
});

// ═════════════════════════════════════════════════════════════════════════════
// CronJob — scheduled tasks (EventBridge Scheduler + Lambda on AWS)
// ═════════════════════════════════════════════════════════════════════════════
type CronRun = { job: string; trigger: 'schedule' | 'manual'; at: string; count: number; note: string };
const cronRuns = new KVStore<CronRun>(scope, 'cron-runs');

async function recordRun(job: string, trigger: CronRun['trigger'], note: string) {
  // `count` goes up with every run, so it doubles as the version: write only if it is unchanged,
  // else read again. A manual run and a scheduled run at the same moment both get counted.
  for (let attempt = 0; attempt < 10; attempt++) {
    const previous = await cronRuns.get(job);
    const run: CronRun = { job, trigger, at: new Date().toISOString(), count: (previous?.count ?? 0) + 1, note };
    try {
      if (previous === null) await cronRuns.put(job, run, { ifNotExists: true });
      else await cronRuns.put(job, run, { ifFieldEquals: { count: previous.count } });
      return run;
    } catch (e: unknown) {
      if (!lostWriteRace(e)) throw e;
    }
  }
  throw new ApiError('Too many runs at once. Try again.', 409, { name: 'RunConflict', retriable: true });
}

async function cleaningTask(trigger: CronRun['trigger']) {
  log.info('Cleaning the espresso machine', { trigger });
  return recordRun('cleaning', trigger, 'Espresso machine cleaned');
}

async function dailyReportTask(trigger: CronRun['trigger']) {
  const row = await ordersDb.queryOne<{ orders: number; revenue: number }>(sql`
    SELECT count(DISTINCT o.id)::int AS orders, coalesce(sum(i.qty * i.unit_price), 0)::int AS revenue
      FROM orders o JOIN order_items i ON i.order_id = o.id`);
  const note = `${row?.orders ?? 0} orders, ¥${row?.revenue ?? 0}`;
  log.info('Daily report', { trigger, note });
  return recordRun('daily-report', trigger, note);
}

// Every minute (the shortest schedule). Locally the first run is ~60 s after `npm run dev` starts.
new CronJob(scope, 'cleaning', {
  schedule: 'rate(1 minute)',
  description: 'Clean the espresso machine',
  handler: async () => {
    await cleaningTask('schedule');
  },
});

// 9:00 every day, Tokyo time (6-field cron, as in EventBridge).
new CronJob(scope, 'daily-report', {
  schedule: 'cron(0 9 * * ? *)',
  timezone: 'Asia/Tokyo',
  description: 'Summarize sales every morning',
  handler: async () => {
    await dailyReportTask('schedule');
  },
});

export const cronApi = new ApiNamespace(scope, 'cronApi', () => ({
  async lastRuns() {
    return { cleaning: await cronRuns.get('cleaning'), dailyReport: await cronRuns.get('daily-report') };
  },
  /** A CronJob has no "run now" method, so the demo calls the same handler function directly. */
  async runNow(job: 'cleaning' | 'daily-report') {
    [job] = parseArgs(z.tuple([z.enum(['cleaning', 'daily-report'])]), [job]);
    return job === 'cleaning' ? cleaningTask('manual') : dailyReportTask('manual');
  },
}));

// ═════════════════════════════════════════════════════════════════════════════
// Compute — choose where code runs: 'serverless' (Lambda) or 'container' (Fargate)
// ═════════════════════════════════════════════════════════════════════════════
/** A separate Lambda function with 512 MB, just for this namespace. */
const baristaStation = new Compute(scope, 'barista-station', { type: 'serverless', memory: 512 });

/**
 * One execution environment of barista-station. Once deployed that is one Lambda execution
 * environment: it loads this module when it starts (a cold start) and is reused for the
 * requests that follow. Locally the environment is the dev server process.
 */
const station = { id: Math.random().toString(36).slice(2, 8), startedAt: new Date().toISOString(), served: 0 };

/** Runs on the "barista-station" Compute (its own 512 MB Lambda function once deployed). */
export const computeApi = new ApiNamespace(
  scope,
  'computeApi',
  () => ({
    /** Takes one order and reports which environment served it, and whether it was its first. */
    async takeOrder() {
      station.served += 1;
      return {
        deployment: getDeploymentType(),
        instanceId: station.id,
        startedAt: station.startedAt,
        uptimeSeconds: Math.round((Date.now() - Date.parse(station.startedAt)) / 1000),
        servedByThisInstance: station.served,
        coldStart: station.served === 1,
        functionName: process.env.AWS_LAMBDA_FUNCTION_NAME ?? null,
        memoryMb: process.env.AWS_LAMBDA_FUNCTION_MEMORY_SIZE ? Number(process.env.AWS_LAMBDA_FUNCTION_MEMORY_SIZE) : null,
      };
    },
  }),
  { compute: baristaStation },
);

// ═════════════════════════════════════════════════════════════════════════════
// KnowledgeBase — café FAQ for retrieval (Bedrock Knowledge Bases on AWS)
// Documents: cdk-blocks/knowledge/<lang>/*.md (the folder becomes metadata.folder)
// ═════════════════════════════════════════════════════════════════════════════
const faq = new KnowledgeBase(scope, 'faq', {
  source: './cdk-blocks/knowledge',
  removalPolicy: 'destroy',
});
const faqFolder = (lang: string) => (lang === 'ja' ? 'ja' : 'en'); // other languages fall back to English

export const kbApi = new ApiNamespace(scope, 'kbApi', () => ({
  async search(query: string, lang: string) {
    [query, lang] = parseArgs(z.tuple([z.string().max(500), langArg]), [query, lang]);
    if (!query.trim()) return [];
    return faq.retrieve(query, { maxResults: 3, filter: { folder: { equals: faqFolder(lang) } } });
  },
  /** Always true locally; on AWS, false until the first ingestion finishes. */
  async synced() {
    return faq.isSynced();
  },
}));

// ═════════════════════════════════════════════════════════════════════════════
// Agent — an AI barista with tools (Amazon Bedrock on AWS, a canned model locally)
// ═════════════════════════════════════════════════════════════════════════════
const barista = new Agent(scope, 'barista', {
  removalPolicy: 'destroy',
  streamingMode: 'token',
  systemPrompt:
    'You are the friendly barista of Blocks Café. Keep answers short. ' +
    'Use listMenu for the menu, searchFaq for hours/allergies/payment, and placeOrder to order. ' +
    'Answer in the language given in the tool context (lang).',
  // Locally the deterministic "canned" model is used: it calls a tool when the
  // message mentions the tool's name (e.g. "menu", "faq", "order").
  model: { local: { provider: 'canned' } },
  toolContextSchema: z.object({ lang: z.string(), customer: z.string(), userSub: z.string() }),
  tools: (tool) => ({
    listMenu: tool({
      description: 'List the café menu with prices in yen',
      parameters: z.object({}),
      handler: async () => (await listMenu()).map((m) => ({ name: m.name, price: m.price })),
    }),
    searchFaq: tool({
      ...faq.asAgentTool({
        description: 'Search the café FAQ (opening hours, allergies, payment, Wi-Fi)',
        filter: (context: { lang: string }) => ({ folder: { equals: faqFolder(context.lang) } }),
      }),
      // The canned model always sends this query (en + ja words so both folders get hits).
      cannedExamples: { query: 'allergy milk アレルギー' },
    }),
    placeOrder: tool({
      description: 'Place an order for one menu item',
      parameters: z.object({ item: z.string(), qty: z.number().int().min(1).max(10).default(1) }),
      needsApproval: true, // the user must approve in the UI before the tool runs
      cannedExamples: { item: 'Latte', qty: 1 },
      // A tool handler gets no tool-call id to derive a stable order id from, so each run makes a new
      // order id. It runs only after the user approves it, and agentApi.resume passes each approval
      // on once (claimApprovals), so a resent approval does not order again (issue #27).
      handler: async ({ input, context }) =>
        placeOrder(randomUUID(), context.customer, [{ item: input.item, qty: input.qty }], context.userSub),
    }),
  }),
});

/**
 * Approvals already passed on to the Agent block. API calls can arrive more than once (a client
 * retry), and two resume() calls with the same approval at the same moment can both run the
 * approved tool: the block's docs don't promise otherwise, and a slow tool showed it locally.
 * So each approval is claimed with a conditional write first, and only the call that claims it
 * passes it on. Keys expire after a day, long after any retry.
 */
const approvalClaims = new KVStore<number>(scope, 'agent-approval-claims');
const CLAIM_SECONDS = 24 * 60 * 60;

/** The responses this call claimed; the others were already passed on by an earlier call. */
async function claimApprovals(userSub: string, conversationId: string, responses: InterruptResponse[]) {
  const expiresAt = Math.floor(Date.now() / 1000) + CLAIM_SECONDS;
  const claimed: { response: InterruptResponse; key: string }[] = [];
  for (const response of responses) {
    const key = JSON.stringify([userSub, conversationId, response.interruptId]);
    try {
      await approvalClaims.put(key, Date.now(), { ifNotExists: true, expiresAt });
      claimed.push({ response, key });
    } catch (e: unknown) {
      if (!lostWriteRace(e)) throw e; // already claimed: a resent approval
    }
  }
  return claimed;
}

export const agentApi = new ApiNamespace(scope, 'agentApi', (context) => {
  const userId = async () => (await auth.requireAuth(context)).userSub;
  return {
    async createConversation() {
      return { conversationId: await barista.createConversationId(await userId()) };
    },
    async getChannel(channelId: string) {
      [channelId] = parseArgs(z.tuple([idArg]), [channelId]);
      return { channel: await barista.getChannel(channelId, { userId: await userId() }) };
    },
    async getRawDescriptor(channelId: string) {
      [channelId] = parseArgs(z.tuple([idArg]), [channelId]);
      const channel = await barista.getChannel(channelId, { userId: await userId() });
      const { __blocks, ...descriptor } = channel.toJSON();
      return descriptor;
    },
    async stream(message: string, lang: string, conversationId?: string, channelId?: string) {
      [message, lang, conversationId, channelId] = parseArgs(
        z.tuple([z.string().min(1).max(2000), langArg, idArg.optional(), idArg.optional()]),
        [message, lang, conversationId, channelId],
      );
      const user = await auth.requireAuth(context);
      await takeSlot('barista', user.userSub); // each message is a Bedrock call on AWS
      await barista.stream(message, {
        conversationId,
        channelId,
        userId: user.userSub,
        context: { lang, customer: user.attributes.email ?? 'Guest', userSub: user.userSub },
      });
    },
    /** Idempotent: an approval that an earlier call already passed on is dropped (issue #27). */
    async resume(channelId: string, responses: InterruptResponse[], lang: string, conversationId?: string) {
      // Only the shape is checked here; the Agent block matches each interruptId itself.
      [channelId, , lang, conversationId] = parseArgs(
        z.tuple([idArg, z.array(z.looseObject({ interruptId: idArg })).max(20), langArg, idArg.optional()]),
        [channelId, responses, lang, conversationId],
      );
      const user = await auth.requireAuth(context);
      // toolName and input are saved to the history for audit, so they come from the pending
      // interrupt, not from the browser (issue #49).
      const pending = conversationId ? await barista.getPendingInterrupts(conversationId, { userId: user.userSub }) : [];
      const reasons = new Map(pending.map((p) => [p.id, p.reason as { tool?: unknown; input?: unknown } | undefined]));
      responses = responses.map((r) => {
        const reason = reasons.get(r.interruptId);
        return { ...r, toolName: typeof reason?.tool === 'string' ? reason.tool : undefined, input: reason?.input };
      });
      // Without a conversationId the block refuses the call (InterruptRequired): nothing to claim.
      const claimed = conversationId ? await claimApprovals(user.userSub, conversationId, responses) : [];
      if (conversationId && claimed.length === 0) return; // every approval was passed on already
      try {
        await barista.resume(channelId, conversationId ? claimed.map((c) => c.response) : responses, {
          conversationId,
          userId: user.userSub,
          context: { lang, customer: user.attributes.email ?? 'Guest', userSub: user.userSub },
        });
      } catch (e: unknown) {
        // The block refused the call (for example, not this user's conversation): release the
        // claims so a corrected call can still pass the approvals on.
        for (const c of claimed) await bestEffort('release an approval claim', { key: c.key }, () => approvalClaims.delete(c.key));
        throw e;
      }
    },
    async getConversation(conversationId: string) {
      [conversationId] = parseArgs(z.tuple([idArg]), [conversationId]);
      return { messages: await barista.getConversation(conversationId, { userId: await userId() }) };
    },
    async getPendingInterrupts(conversationId: string) {
      [conversationId] = parseArgs(z.tuple([idArg]), [conversationId]);
      return { interrupts: await barista.getPendingInterrupts(conversationId, { userId: await userId() }) };
    },
  };
});

// ═════════════════════════════════════════════════════════════════════════════
// EmailClient — receipts by email (Amazon SES on AWS; printed to the terminal locally)
// ═════════════════════════════════════════════════════════════════════════════
const mailer = new EmailClient(scope, 'mailer', {
  // On AWS this must be an SES-verified address. Set CAFE_FROM_EMAIL when you deploy.
  fromAddress: process.env.CAFE_FROM_EMAIL ?? 'noreply@example.com',
});

const outboxSchema = z.object({
  userSub: z.string(),
  sentAt: z.number(),
  messageId: z.string(),
  to: z.string(),
  subject: z.string(),
});
/** EmailClient cannot read sent mail back, so the demo keeps its own outbox. */
const outbox = new KVStore(scope, 'outbox', { schema: outboxSchema, key: { partitionKey: 'userSub', sortKey: 'sentAt' } });

export const emailApi = new ApiNamespace(scope, 'emailApi', (context) => ({
  /**
   * Sends a receipt to the signed-in user's own address only — never to an
   * address from the request, or the API becomes an open mail relay.
   */
  async sendReceipt() {
    const user = await auth.requireAuth(context);
    const to = user.attributes.email;
    if (!to) throw new ApiError('Your account has no email address', 400, { name: 'NoEmail' });

    // The receipt of the user's own latest order, never anyone else's.
    const latest = await ordersDb.queryOne<{ id: string }>(sql`
      SELECT id FROM orders WHERE user_sub = ${user.userSub} ORDER BY created_at DESC LIMIT 1`);
    const receipt = latest && (await receiptText(latest.id, user.userSub));
    if (!receipt) throw new ApiError('You have no orders yet', 404, { name: 'NoOrders' });
    const subject = 'Your Blocks Café receipt';
    const body = ['Thank you for visiting Blocks Café!', '', receipt].join('\n');
    // Only a mail that will really go out takes a slot.
    await takeSlot('email', user.userSub);
    const { messageId } = await mailer.send({ to, subject, body, html: `<pre>${escapeHtml(body)}</pre>` });
    await outbox.put({ userSub: user.userSub, sentAt: Date.now() }, { messageId, to, subject });
    return { messageId, to, subject, body };
  },
  async myOutbox() {
    const user = await auth.requireAuth(context);
    const sent = await Array.fromAsync(
      outbox.query({ where: { userSub: { equals: user.userSub } }, order: 'desc', limit: 10 }),
      (e) => e.value,
    );
    return sent;
  },
}));

// ═════════════════════════════════════════════════════════════════════════════
// AppSetting — open/closed sign and banner (SSM Parameter Store on AWS)
// ═════════════════════════════════════════════════════════════════════════════
const cafeStatusSchema = z.object({ open: z.boolean(), banner: z.string().max(80) });
const cafeStatus = new AppSetting(scope, 'cafe-status', {
  value: { open: true, banner: 'Fresh beans arrived today!' },
  schema: cafeStatusSchema,
});

// auth.protect: `public` methods need no session; `methods` run only for a signed-in member
// of the "staff" group (401 when signed out, 403 for other users). Anyone can sign up, so
// "signed in" alone would let any visitor change what every visitor sees.
export const settingApi = auth.protect(
  scope,
  'settingApi',
  {
    public: () => ({
      async get() {
        return cafeStatus.get();
      },
    }),
    methods: () => ({
      async update(open: boolean, banner: string) {
        [open, banner] = parseArgs(z.tuple([z.boolean(), z.string().max(200)]), [open, banner]);
        await cafeStatus.put({ open, banner: banner.slice(0, 80) }); // validated against the schema
        log.info('Café status changed', { open });
        return cafeStatus.get();
      },
    }),
  },
  { role: 'staff' },
);

// ═════════════════════════════════════════════════════════════════════════════
// Secret — payment provider key (AWS Secrets Manager on AWS)
// ═════════════════════════════════════════════════════════════════════════════
/** Starts empty (get() returns null) until someone stores a value. */
const paymentKey = new Secret(scope, 'payment-key', { allowRuntimeWrite: true });
/** Seeded with a random value; used to sign receipts (HMAC). */
const receiptSigningKey = new Secret(scope, 'receipt-signing-key', { generate: true });

/**
 * The receipt for one of this user's saved orders, written by the server: only this text is ever signed.
 * Null when the order does not exist or belongs to someone else, so the two cannot be told apart.
 */
async function receiptText(orderId: string, userSub: string): Promise<string | null> {
  const lines = await ordersDb.query<{ customer: string; createdAt: number; item: string; qty: number; unitPrice: number }>(sql`
    SELECT o.customer, o.created_at::bigint AS "createdAt", i.item, i.qty, i.unit_price AS "unitPrice"
      FROM orders o JOIN order_items i ON i.order_id = o.id
     WHERE o.id = ${orderId} AND o.user_sub = ${userSub}
     ORDER BY i.item`);
  if (lines.length === 0) return null;
  const total = lines.reduce((sum, l) => sum + l.qty * l.unitPrice, 0);
  return [
    `Blocks Café receipt #${orderId}`,
    `${new Date(Number(lines[0].createdAt)).toISOString()} ${lines[0].customer}`,
    ...lines.map((l) => `${l.item} x${l.qty}  ¥${l.qty * l.unitPrice}`),
    `Total ¥${total}`,
  ].join('\n');
}

const hmac = (key: string, text: string) => createHmac('sha256', key).update(text).digest('hex');

async function signingKey(): Promise<string> {
  const key = await receiptSigningKey.get();
  if (key === null) throw new ApiError('Signing key not configured', 500, { name: 'SecretNotConfigured' });
  return key;
}

// `public` needs no session; `methods` need a signed-in user, and setPaymentKey also checks
// the "staff" group with requireRole (the Auth docs' way to make one method stricter).
export const secretApi = auth.protect(scope, 'secretApi', {
  public: () => ({
    /** Never return a secret, or any part of it: only whether it is set and how many versions exist. */
    async status() {
      const value = await paymentKey.get();
      const versions = await paymentKey.listVersions();
      return { configured: value !== null, versions: versions.length };
    },
    /** Anyone can check a receipt: true only if the signature was made with the key in Secret. */
    async verifyReceipt(text: string, signature: string) {
      [text, signature] = parseArgs(z.tuple([z.string().max(2000), z.string().max(200)]), [text, signature]);
      const expected = Buffer.from(hmac(await signingKey(), text));
      const given = Buffer.from(signature);
      return { valid: expected.length === given.length && timingSafeEqual(expected, given) };
    },
  }),
  methods: (context, user) => ({
    /** Signs the server's own receipt for one of the caller's orders — never text sent by the caller. */
    async signReceipt(orderId: string) {
      [orderId] = parseArgs(z.tuple([idArg]), [orderId]);
      const text = await receiptText(orderId, user.userSub);
      if (text === null) throw new ApiError('Order not found', 404, { name: 'OrderNotFound' });
      return { text, signature: hmac(await signingKey(), text) };
    },
    async setPaymentKey(value: string) {
      await auth.requireRole(context, 'staff');
      [value] = parseArgs(z.tuple([z.string().max(500)]), [value]);
      if (value.trim().length < 8) throw new ApiError('Use at least 8 characters', 400, { name: 'KeyTooShort' });
      await paymentKey.put(value.trim());
      return { ok: true };
    },
  }),
});

// ═════════════════════════════════════════════════════════════════════════════
// Observability APIs — Logger / Metrics / Tracer / Dashboard demos
// ═════════════════════════════════════════════════════════════════════════════
export const observeApi = new ApiNamespace(scope, 'observeApi', () => ({
  /** Logger: writes one JSON line to stdout (CloudWatch Logs on AWS). */
  async writeLog(level: LogLine['level'], message: string) {
    // `level` picks the Logger method below, so only the four level names may pass.
    [level, message] = parseArgs(z.tuple([z.enum(LOG_LEVELS), z.string().max(1000)]), [level, message]);
    const text = message.slice(0, 120) || 'Hello from Blocks Café';
    const context = { table: Math.ceil(Math.random() * 8) };
    log[level](text, context);
    const line: LogLine = { level, message: text, context, timestamp: new Date().toISOString() };
    await remember(line);
    return line;
  },
  async recentLogs() {
    return recentLogLines();
  },

  /** Metrics: emits a CloudWatch metric (EMF). The counter copy is only for this UI. */
  async serveCup(drink: string) {
    [drink] = parseArgs(z.tuple([z.string().min(1).max(100)]), [drink]);
    // Each dimension value is a separate custom metric, billed monthly, so the value comes from the
    // menu (which only staff change), never from the caller: the Metrics docs' "keep dimension
    // cardinality low".
    const item = await findMenuItem(drink);
    if (!item) throw new ApiError(`Unknown item: ${drink}`, 400, { name: 'UnknownItem' });
    metrics.emit('CupsServed', 1, { unit: 'Count', dimensions: { drink: item.name } });
    return { total: await bump('CupsServed') };
  },
  async counters() {
    return {
      CupsServed: (await counters.get('CupsServed')) ?? 0,
      OrdersPlaced: (await counters.get('OrdersPlaced')) ?? 0,
    };
  },

  /** Tracer: one trace with nested segments, like an X-Ray service map. */
  async makeLatteTraced() {
    const result = await tracer.startSegment('makeLatte', async (root) => {
      root.addAnnotation('drink', 'Latte');
      await tracer.startSegment('grindBeans', async () => sleep(120));
      await tracer.startSegment('pullShot', async (s) => {
        s.addMetadata('pressureBar', 9);
        await sleep(250);
      });
      await tracer.startSegment('steamMilk', async () => sleep(180));
      return { traceId: tracer.getTraceId() };
    });
    if (getDeploymentType() !== 'local') return { ...result, segments: null };
    // Local only: read back the trace file the Tracer mock writes.
    try {
      const file = join(process.cwd(), '.cdk-blocks/local/data', tracer.fullId, 'traces.json');
      const traces: Array<{ traceId: string }> = JSON.parse(await readFile(file, 'utf8'));
      return { ...result, segments: traces.find((t) => t.traceId === result.traceId) ?? traces.at(-1) ?? null };
    } catch {
      return { ...result, segments: null };
    }
  },

  /** Where the app runs: 'local', 'sandbox' or 'production'. */
  async environment() {
    return { deployment: getDeploymentType() };
  },
}));

// ═════════════════════════════════════════════════════════════════════════════
// Core — RawRoute: plain HTTP endpoints outside JSON-RPC (webhooks, health checks)
// ═════════════════════════════════════════════════════════════════════════════
new RawRoute(scope, 'health', {
  method: 'GET',
  path: '/cafe/health',
  handler: async (ctx) => {
    const status = await cafeStatus.get();
    ctx.response.send({ ok: true, open: status.open, deployment: getDeploymentType(), at: new Date().toISOString() });
  },
});

new RawRoute(scope, 'menu-text', {
  method: 'GET',
  path: '/cafe/menu.txt',
  handler: async (ctx) => {
    const items = await listMenu();
    ctx.response.headers.set('Content-Type', 'text/plain; charset=utf-8');
    ctx.response.send(['BLOCKS CAFÉ MENU', '', ...items.map((m) => `${m.name.padEnd(16)} ¥${m.price}`)].join('\n'));
  },
});
