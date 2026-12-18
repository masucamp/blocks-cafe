/**
 * The catalog of blocks shown in the sidebar, and the story order they are visited in.
 * Texts live in src/i18n/locales/*; this file holds language-neutral facts.
 */
import {
  Activity, AlarmClock, BookOpen, Bot, Cpu, Database, FolderOpen, Globe, Hourglass, KeyRound, LayoutDashboard,
  Mail, Puzzle, RadioTower, Rocket, Rows3, ScrollText, ShieldCheck, SlidersHorizontal, TrendingUp, type LucideIcon,
} from 'lucide-react';

export type BlockId =
  | 'kvstore' | 'database' | 'filebucket'
  | 'auth'
  | 'compute' | 'asyncjob' | 'cronjob'
  | 'agent' | 'knowledgebase'
  | 'realtime' | 'email'
  | 'appsetting' | 'secret'
  | 'logger' | 'metrics' | 'tracer' | 'dashboard'
  | 'hosting' | 'pipeline'
  | 'core';

export interface BlockInfo {
  id: BlockId;
  className: string;
  icon: LucideIcon;
  aws: string;
  pkg: string;
  /** A short excerpt of how this app uses the Block (see cdk-blocks/index.ts). */
  code: string;
}

export const BLOCKS: BlockInfo[] = [
  {
    id: 'kvstore', className: 'KVStore', icon: Rows3, aws: 'Amazon DynamoDB', pkg: '@aws-cdk-blocks/bb-kv-store',
    code: `const menu = new KVStore(scope, 'menu', {
  schema: menuItemSchema,                       // Zod: validation + types
  key: { partitionKey: 'category', sortKey: 'itemId' },
});

menu.query({ where: { category: { equals: 'coffee' } } });
try {
  await menu.put(key, { ...item, likes: item.likes + 1, version: item.version + 1 },
    { ifFieldEquals: { version: item.version } });  // optimistic locking
} catch (e) {
  if (!isBlocksError(e, KVStoreErrors.ConditionalCheckFailed)) throw e;
  // someone else wrote first: read the item again and retry
}`,
  },
  {
    id: 'database', className: 'Database', icon: Database, aws: 'Amazon Aurora DSQL (PostgreSQL)', pkg: '@aws-cdk-blocks/bb-database',
    code: `// cdk-blocks/migrations/orders/*.sql are applied automatically, in name order
// (003_orders_user_sub.sql: ALTER TABLE orders ADD COLUMN user_sub TEXT)
const ordersDb = new Database(scope, 'orders');

await ordersDb.transaction(async (tx) => {
  await tx.execute(sql\`INSERT INTO orders (id, customer, created_at, user_sub) VALUES (\${id}, \${name}, \${now}, \${userSub})\`);
  await tx.execute(sql\`INSERT INTO order_items ... \`);
});
await ordersDb.query(sql\`SELECT item, sum(qty)::int AS cups FROM order_items GROUP BY item\`);`,
  },
  {
    id: 'filebucket', className: 'FileBucket', icon: FolderOpen, aws: 'Amazon S3', pkg: '@aws-cdk-blocks/bb-file-bucket',
    code: `const photos = new FileBucket(scope, 'photos', {
  allowedContentTypes: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'],
  maxUploadBytes: 2 * 1024 * 1024,
});
// server: hand the browser a presigned upload handle
return photos.createUploadHandle(path, { contentType, contentLength: size });
// browser
const handle = await fileApi.createUpload(file.name, file.type, file.size);
await handle.upload(file);`,
  },
  {
    id: 'auth', className: 'Auth', icon: ShieldCheck, aws: 'Amazon Cognito', pkg: '@aws-cdk-blocks/bb-auth',
    code: `const auth = new Auth(scope, 'auth', {
  users: { signInWith: ['email'], caseSensitive: false, groups: ['staff'] },
});
export const authApi = auth.createApi();      // sign-up / sign-in state machine

async memberSecret() { const user = await auth.requireAuth(context); ... }  // 401
async staffOnly()    { await auth.requireRole(context, 'staff'); ... }      // 403

// Or guard a whole namespace: every method in \`methods\` needs a staff member
export const settingApi = auth.protect(scope, 'settingApi',
  { public: () => ({ get }), methods: () => ({ update }) }, { role: 'staff' });`,
  },
  {
    id: 'compute', className: 'Compute', icon: Cpu, aws: 'AWS Lambda / AWS Fargate', pkg: '@aws-cdk-blocks/bb-compute',
    code: `const baristaStation = new Compute(scope, 'barista-station', {
  type: 'serverless',   // or 'container' (AWS Fargate)
  memory: 512,
});
// Module scope: set once when the execution environment starts
const station = { startedAt: new Date().toISOString(), served: 0 };

export const computeApi = new ApiNamespace(scope, 'computeApi', () => ({
  async takeOrder() {
    station.served += 1;
    return { ...station, coldStart: station.served === 1 };
  },
}), { compute: baristaStation });`,
  },
  {
    id: 'asyncjob', className: 'AsyncJob', icon: Hourglass, aws: 'Amazon SQS + AWS Lambda', pkg: '@aws-cdk-blocks/bb-async-job',
    code: `const brewJob = new AsyncJob(scope, 'brew', {
  schema: z.object({ drink: z.string().min(1).max(40), burn: z.boolean() }),   // submit() validates the payload
  trackStatus: true,
  maxRetries: 2,
  handler: async (payload) => {
    await sleep(2500);
    if (payload.burn) throw new Error('Failed on purpose');   // retried, then 'failed'
  },
});
const { jobId } = await brewJob.submit({ drink, burn });
await brewJob.getStatus(jobId);   // queued → processing → complete | failed`,
  },
  {
    id: 'cronjob', className: 'CronJob', icon: AlarmClock, aws: 'Amazon EventBridge Scheduler + AWS Lambda', pkg: '@aws-cdk-blocks/bb-cron-job',
    code: `new CronJob(scope, 'cleaning', {
  schedule: 'rate(1 minute)',
  handler: async () => { await cleaningTask('schedule'); },
});
new CronJob(scope, 'daily-report', {
  schedule: 'cron(0 9 * * ? *)',
  timezone: 'Asia/Tokyo',
  handler: async () => { await dailyReportTask('schedule'); },
});`,
  },
  {
    id: 'agent', className: 'Agent', icon: Bot, aws: 'Amazon Bedrock', pkg: '@aws-cdk-blocks/bb-agent',
    code: `const barista = new Agent(scope, 'barista', {
  systemPrompt: 'You are the friendly barista of Blocks Café...',
  model: { local: { provider: 'canned' } },   // deployed: Claude on Bedrock
  tools: (tool) => ({
    listMenu:   tool({ description: 'List the menu', parameters: z.object({}), handler: ... }),
    searchFaq:  tool({ ...faq.asAgentTool({ filter: ... }) }),     // KnowledgeBase as a tool
    placeOrder: tool({ ..., needsApproval: true, handler: ... }),   // human approval
  }),
});
// browser: createChat({ transport: realtimeTransport(...) }) streams the answer`,
  },
  {
    id: 'knowledgebase', className: 'KnowledgeBase', icon: BookOpen, aws: 'Amazon Bedrock Knowledge Bases', pkg: '@aws-cdk-blocks/bb-knowledge-base',
    code: `const faq = new KnowledgeBase(scope, 'faq', {
  source: './cdk-blocks/knowledge',     // en/*.md, ja/*.md → metadata.folder
});
await faq.retrieve(query, {
  maxResults: 3,
  filter: { folder: { equals: 'ja' } },
});`,
  },
  {
    id: 'realtime', className: 'Realtime', icon: RadioTower, aws: 'Amazon API Gateway WebSocket', pkg: '@aws-cdk-blocks/bb-realtime',
    code: `const boardMessage = z.object({ kind: z.enum(['order', 'brew', 'announce']), text: z.string().max(200), at: z.number() });
const realtime = new Realtime(scope, 'live', { namespaces: { board: Realtime.namespace(boardMessage) } });
// the history holds what users type, so it gets the same message schema
const boardHistory = new KVStore(scope, 'board-history', {
  schema: z.object({ version: z.number().int(), messages: z.array(boardMessage).max(20) }),
});
// server: keep the last 20 in a KVStore for pages opened later, then push to open pages
await boardHistory.put('recent', next, { ifFieldEquals: { version } });
await realtime.publish('board', 'main', { kind: 'order', text, at: Date.now() });
return realtime.getChannel('board', 'main', { scope: 'exact' });
// browser: history first, then live messages
show(await realtimeApi.recentBoard());
const channel = await realtimeApi.subscribeBoard();
channel.subscribe((msg) => show(msg));`,
  },
  {
    id: 'email', className: 'EmailClient', icon: Mail, aws: 'Amazon SES', pkg: '@aws-cdk-blocks/bb-email-client',
    code: `const mailer = new EmailClient(scope, 'mailer', {
  fromAddress: process.env.CAFE_FROM_EMAIL ?? 'noreply@example.com',
});
const user = await auth.requireAuth(context);   // never mail an address from the request
await mailer.send({ to: user.attributes.email, subject, body, html });`,
  },
  {
    id: 'appsetting', className: 'AppSetting', icon: SlidersHorizontal, aws: 'AWS Systems Manager Parameter Store', pkg: '@aws-cdk-blocks/bb-app-setting',
    code: `const cafeStatus = new AppSetting(scope, 'cafe-status', {
  value: { open: true, banner: 'Fresh beans arrived today!' },
  schema: z.object({ open: z.boolean(), banner: z.string().max(80) }),
});
await cafeStatus.get();
await cafeStatus.put({ open: false, banner: 'Closed for cleaning' });`,
  },
  {
    id: 'secret', className: 'Secret', icon: KeyRound, aws: 'AWS Secrets Manager', pkg: '@aws-cdk-blocks/bb-secret',
    code: `const paymentKey = new Secret(scope, 'payment-key', { allowRuntimeWrite: true });
const receiptSigningKey = new Secret(scope, 'receipt-signing-key', { generate: true });

await paymentKey.get();        // null until a value is stored
await paymentKey.put(value);
// sign text the server wrote (a receipt for a saved order), never text from the caller
const text = await receiptText(orderId);
createHmac('sha256', await receiptSigningKey.get()).update(text).digest('hex');
// verify: recompute and compare with timingSafeEqual`,
  },
  {
    id: 'logger', className: 'Logger', icon: ScrollText, aws: 'Amazon CloudWatch Logs', pkg: '@aws-cdk-blocks/bb-logger',
    code: `const log = new Logger(scope, 'log', { level: 'debug', defaultContext: { service: 'blocks-cafe' } });
log.info('Order placed', { orderId, total });
// → {"level":"info","message":"Order placed","timestamp":"...","logger":"log","service":"blocks-cafe","orderId":"..."}`,
  },
  {
    id: 'metrics', className: 'Metrics', icon: TrendingUp, aws: 'Amazon CloudWatch Metrics', pkg: '@aws-cdk-blocks/bb-metrics',
    code: `const metrics = new Metrics(scope, 'metrics', { namespace: 'BlocksCafe' });
metrics.emit('CupsServed', 1, { unit: 'Count', dimensions: { drink: 'Latte' } });
metrics.emit('BrewTime', 2500, { unit: 'Milliseconds' });`,
  },
  {
    id: 'tracer', className: 'Tracer', icon: Activity, aws: 'AWS X-Ray', pkg: '@aws-cdk-blocks/bb-tracer',
    code: `const tracer = new Tracer(scope, 'tracer');
await tracer.startSegment('makeLatte', async (root) => {
  root.addAnnotation('drink', 'Latte');
  await tracer.startSegment('grindBeans', async () => ...);
  await tracer.startSegment('pullShot',   async (s) => s.addMetadata('pressureBar', 9));
  await tracer.startSegment('steamMilk',  async () => ...);
});`,
  },
  {
    id: 'dashboard', className: 'Dashboard', icon: LayoutDashboard, aws: 'Amazon CloudWatch Dashboards', pkg: '@aws-cdk-blocks/bb-dashboard',
    code: `new Dashboard(scope, 'dashboard', {
  title: 'Blocks Café',
  metrics: {
    metrics,
    metricConfigs: [
      { name: 'CupsServed' },
      { name: 'BrewTime', stat: 'p95' },
      { name: 'OrdersPlaced' },
    ],
  },
});   // GET /cdk-blocks/dashboard → the CloudWatch dashboard`,
  },
  {
    id: 'hosting', className: 'Hosting', icon: Globe, aws: 'Amazon CloudFront + Amazon S3', pkg: '@aws-cdk-blocks/hosting',
    code: `// cdk-blocks/index.cdk.ts
export const blocksStack = await BlocksStack.create(app, stackName, { ... });
new Hosting(blocksStack, 'Hosting', {
  ...HostingPresets.production,
  root: join(__dirname, '..'),
  buildCommand: 'npm run build',
  buildOutputDir: 'dist',
  api: blocksStack,
});`,
  },
  {
    id: 'pipeline', className: 'Pipeline', icon: Rocket, aws: 'AWS CodePipeline + AWS CodeBuild', pkg: '@aws-cdk-blocks/pipeline',
    code: `// cdk-blocks/pipeline.cdk.ts  (npm run pipeline:deploy -- -c connectionArn=...)
await Pipeline.create(app, 'BlocksCafePipeline', {
  source: { repo: 'masucamp/blocks-cafe', connectionArn },
  branches: [{ branch: 'main', stages: [{ name: 'prod' }] }],
});`,
  },
  {
    id: 'core', className: 'ApiNamespace · ApiError · RawRoute', icon: Puzzle, aws: 'Amazon API Gateway + AWS Lambda', pkg: '@aws-cdk-blocks/core',
    code: `// Typed JSON-RPC: the browser imports the same names
export const kvApi = new ApiNamespace(scope, 'kvApi', (context) => ({
  async like(category, itemId) {
    if (!item) throw new ApiError('Menu item not found', 404, { name: 'MenuItemNotFound' });
  },
}));
// A plain HTTP endpoint
new RawRoute(scope, 'health', { method: 'GET', path: '/cafe/health',
  handler: async (ctx) => ctx.response.send({ ok: true }) });`,
  },
];

export const blockById = (id: string) => BLOCKS.find((b) => b.id === id);

/**
 * The story: the café from opening day to going live on AWS. Each page brings one problem and
 * the one block that solves it, so reading in order adds one block at a time.
 * Auth comes early because several later pages need a signed-in user.
 */
export const CHAPTERS: { id: number; blocks: BlockId[] }[] = [
  { id: 1, blocks: ['core', 'kvstore', 'auth', 'appsetting', 'secret'] },
  { id: 2, blocks: ['database', 'realtime', 'asyncjob', 'email', 'filebucket'] },
  { id: 3, blocks: ['compute', 'cronjob'] },
  { id: 4, blocks: ['knowledgebase', 'agent'] },
  { id: 5, blocks: ['logger', 'metrics', 'tracer', 'dashboard'] },
  { id: 6, blocks: ['hosting', 'pipeline'] },
];

/** Every block in story order. */
export const STORY: BlockId[] = CHAPTERS.flatMap((c) => c.blocks);

export const chapterOf = (id: BlockId) => CHAPTERS.find((c) => c.blocks.includes(id))!;

/**
 * How each block works with the others, as the backend (cdk-blocks/index.ts) actually wires them.
 * The text of each link is the message `link.<key>`; `to` are the pages it points at.
 */
export const LINKS: Record<BlockId, { key: string; to: BlockId[] }[]> = {
  core: [{ key: 'coreApi', to: ['kvstore'] }, { key: 'coreRoutes', to: ['appsetting', 'kvstore'] }],
  kvstore: [{ key: 'kvPrice', to: ['database'] }, { key: 'kvAgent', to: ['agent'] }],
  auth: [{ key: 'authNeeded', to: ['appsetting', 'secret', 'email', 'filebucket', 'agent'] }],
  appsetting: [{ key: 'setBanner', to: [] }, { key: 'setHealth', to: ['core'] }],
  secret: [{ key: 'secAuth', to: ['auth'] }],
  database: [
    { key: 'dbPrice', to: ['kvstore'] },
    { key: 'dbBoard', to: ['realtime'] },
    { key: 'dbCount', to: ['metrics', 'logger'] },
    { key: 'dbUse', to: ['email', 'cronjob'] },
  ],
  realtime: [{ key: 'rtFrom', to: ['database', 'asyncjob', 'agent'] }, { key: 'rtHistory', to: ['kvstore'] }],
  asyncjob: [{ key: 'jobBoard', to: ['realtime'] }, { key: 'jobMetrics', to: ['metrics', 'dashboard'] }],
  email: [{ key: 'mailOrders', to: ['database'] }, { key: 'mailAuth', to: ['auth'] }],
  filebucket: [{ key: 'fbAuth', to: ['auth'] }],
  compute: [],
  cronjob: [{ key: 'cronReport', to: ['database'] }, { key: 'cronLog', to: ['logger'] }],
  knowledgebase: [{ key: 'kbAgent', to: ['agent'] }],
  agent: [
    { key: 'agentTools', to: ['kvstore', 'knowledgebase', 'database'] },
    { key: 'agentStream', to: ['realtime'] },
    { key: 'agentAuth', to: ['auth'] },
  ],
  logger: [{ key: 'logFrom', to: ['database', 'asyncjob', 'cronjob'] }],
  metrics: [{ key: 'metFrom', to: ['database', 'asyncjob'] }, { key: 'metDash', to: ['dashboard'] }],
  tracer: [],
  dashboard: [{ key: 'dashFrom', to: ['metrics'] }],
  hosting: [{ key: 'hostFront', to: [] }],
  pipeline: [],
};
