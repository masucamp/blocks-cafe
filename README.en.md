# Blocks Café — a tour of every AWS CDK Blocks Building Block

[日本語](./README.md)

A demo app that lets you try **every Building Block** of [AWS CDK Blocks](https://github.com/aws/cdk-blocks) (v1.0) in one place.
It tells the story of a small café, "Blocks Café", from getting ready to open to opening on AWS, in 6 chapters and 20 pages. You play the owner and grow the café. Each page brings one problem and solves it with one block, so reading from page 1 in order explains the blocks one at a time.

![The Blocks Café overview page: the chapter-by-chapter page list on the left, and on the right the story that makes you the café owner, with Continue and Start over buttons](./docs/images/overview-en.png)

- **No AWS account needed**: `npm run dev` runs every block with its local mock
- **UI in 7 languages**: 日本語 / English / 简体中文 / 한국어 / Español / Français / Deutsch (switch at the top right)
- Every page shows its problem, what the block does, its job in the café, how it behaves locally, what it becomes on AWS, and the actual code
- **See how the blocks work together**: an order placed with Database appears on the Realtime order board, in the EmailClient receipt and in the Metrics counts. Each page shows its real connections and links to those pages
- The sidebar numbers the pages by chapter and ticks the ones you have seen; Continue on the overview picks up at the first page not seen yet, and Start over removes every tick so Start leads to page 1 again

## Building Blocks in this app

`Hosting` and `Pipeline` are deploy-time CDK constructs, and the Core row (`ApiNamespace` and the others) comes from the core primitives in `@aws-cdk-blocks/core`. They are not Building Blocks, but the app shows them too.

| Chapter | Block | Job in Blocks Café | On AWS |
|---|---|---|---|
| 1 Getting ready to open | `ApiNamespace` / `ApiError` / `RawRoute` | Typed RPC, typed errors, plain HTTP such as `/cafe/health` | API Gateway + Lambda |
| 1 Getting ready to open | `KVStore` | Menu (query by category, likes with optimistic locking) | DynamoDB |
| 1 Getting ready to open | `Auth` | Sign-up / sign-in, `requireAuth` (401), `requireRole` (403) | Cognito |
| 1 Getting ready to open | `AppSetting` | Open/closed sign and banner | SSM Parameter Store |
| 1 Getting ready to open | `Secret` | Payment key (never returned) and signing / verifying server-written receipts | Secrets Manager |
| 2 Open for business | `Database` | Orders (transactions, JOIN, GROUP BY, SQL migrations) | Aurora DSQL |
| 2 Open for business | `Realtime` | Live order board (instant updates in every tab, recent history in a KVStore) | API Gateway WebSocket |
| 2 Open for business | `AsyncJob` | Brewing drinks in the background (retries, status) | SQS + Lambda |
| 2 Open for business | `EmailClient` | Receipts by email | SES |
| 2 Open for business | `FileBucket` | Photo gallery (presigned uploads) | S3 |
| 3 Rush hour and automation | `Compute` | An API on its own 512 MB Lambda | Lambda / Fargate |
| 3 Rush hour and automation | `CronJob` | Cleaning every minute, sales report at 9:00 JST | EventBridge Scheduler |
| 4 AI staff | `KnowledgeBase` | Café FAQ search (Japanese and English Markdown) | Bedrock Knowledge Bases |
| 4 AI staff | `Agent` | AI barista (tool calls, approval, streaming) | Bedrock |
| 5 Keeping an eye on the café | `Logger` / `Metrics` / `Tracer` / `Dashboard` | Structured logs, custom metrics, a trace waterfall, a dashboard | CloudWatch / X-Ray |
| 6 Opening the café on AWS | `Hosting` / `Pipeline` | Serving the frontend, CI/CD from GitHub | CloudFront + S3 / CodePipeline |

## Run it

You need **Node.js 22+** and npm 10+ (no Docker, no database server).

```bash
git clone https://github.com/masucamp/blocks-cafe.git
cd blocks-cafe
npm install
npm run dev
```

Open <http://localhost:3000>.

- **Signing in**: some demos (FileBucket, Agent, EmailClient, …) need a user. Changing the KVStore menu, AppSetting and Secret is also limited to the `staff` group; locally, join it with the button on the Auth page. Choose "Create an account" below the sign-in form, and create one with any email (e.g. `you@example.com`) and a password. No email is sent locally — **the 6-digit code is printed in the `npm run dev` terminal** (`[auth] signUp code for ...`).
- **Agent (AI barista)**: locally a deterministic "canned" model answers (in English) and calls a tool when your message contains `menu`, `faq` or `order`. Use the suggestion buttons.
- **CronJob**: the first `rate(1 minute)` run happens about 60 s after start. "Run now" works too.
- **Realtime**: open the order board in two tabs; orders and announcements appear in both.

### Tests

```bash
npm run test:e2e         # API tests: call every block through the typed client (38)
npm run test:ui:install  # download Chromium for the UI tests (first time only, about 130 MB)
npm run test:ui          # UI tests: drive the app in a browser with Playwright (35)
npm test                 # both of the above
npm run typecheck
```

The UI tests check that every page opens without errors in Japanese and English, that messages already on screen change when you switch the language, that ordering, sign-in and the other demos behave as expected, and that the pages can be followed in story order. Both suites start the dev server when it is not running and stop it afterwards.

> [!NOTE]
> The tests write to the same local data as `npm run dev` (`.cdk-blocks/local/data/`). After a run, test users, orders, announcements and photos stay on screen. If you ran the tests before showing the demo to someone, reset the data as described below.

### Reset local data

Local data (users, menu, orders, photos, …) lives in `.cdk-blocks/local/data/`. Stop the server with `npm run dev:stop`, then delete that folder. To put back only the six default menu items, open the KVStore page as a user in the `staff` group and press "Reset the menu".

## Project layout

```
cdk-blocks/
  index.ts              Backend: every block and its API (start reading here)
  index.cdk.ts          CDK app for deployment (BlocksStack + Hosting)
  pipeline.cdk.ts       CI/CD pipeline (optional)
  migrations/orders/    SQL migrations for Database
  knowledge/{en,ja}/    Documents for KnowledgeBase
src/
  App.tsx               Layout, sidebar, language switcher
  catalog.ts            Block list and code excerpts
  pages/                One demo page per block
  i18n/locales/         UI translations (en is the source, 7 languages)
test/e2e.test.ts        API tests
test/ui/                UI tests (Playwright)
```

The frontend imports the backend directly (`import { kvApi } from 'cdk-blocks'`) and calls it like typed functions — no REST paths, no code generation.

## Deploy to AWS (optional)

> [!WARNING]
> This creates real AWS resources that cost money, and so does the `npm run sandbox` environment. Delete them when you are done (`npm run destroy`, `npm run sandbox:destroy`).
>
> A deployed app is still a demo, not hardened as a public service. For example, any signed-in user can delete anyone's photo, and some APIs, such as the FAQ search and running a CronJob by hand, have no call limit. Share the URL only with people you trust.

Some costs keep running until you delete the stack, even with no visitors; others depend on use. The prices below are the ones the CDK Blocks docs give; check the AWS pricing pages for current prices.

- **Costs that keep running with no visitors**
  - Secrets Manager: $0.40 per secret per month, no free tier. The app has 2 secrets.
  - The CloudWatch dashboard: $3 per month beyond the free tier of 3 dashboards.
  - The `cleaning` CronJob runs every minute, so it keeps causing Lambda invocations, KVStore writes and logs.
- **Costs that depend on use**
  - The AI barista calls Bedrock for every message, and AgentCore Runtime bills while a conversation is active.
  - CloudWatch custom metrics: about $0.30 per month for each metric name and dimension combination that is sent.
  - Aurora DSQL, Lambda, API Gateway, DynamoDB, S3, CloudFront, and the KnowledgeBase embeddings and searches.
- **Only if you turn it on**: AWS WAF (`CAFE_WAF=true`) costs money every month (see "Limits against overuse").

1. Configure AWS credentials (for example `aws login`) and bootstrap CDK once (the deploy prints the command).
2. Set environment variables:
   - `CAFE_FROM_EMAIL`: an SES-verified sender (otherwise `noreply@example.com` is used and sending fails)
   - `CAFE_ALLOWED_ORIGINS`: comma-separated origins allowed by the FileBucket CORS rules. Set it to the site URL printed by the first deploy, then deploy again.
   - `CAFE_WAF`: set to `true` for a per-IP limit with AWS WAF (us-east-1 only; see "Limits against overuse").
3. For the Agent, enable access to Anthropic models in Amazon Bedrock.
4. Deploy:

```bash
npm run sandbox          # your own dev environment on AWS (watches for changes)
npm run sandbox:destroy

npm run deploy           # production stack (with Hosting)
npm run destroy
```

Warnings printed at synth time (the `example.com` sender, an alarm topic with no subscriber, …) are about the demo defaults. Follow them before you use this for anything real.

### Limits against overuse

Anyone can sign up, so each signed-in user has limits. The counts are kept in a KVStore per time window and updated with a conditional write (the "Per-user send limit" pattern from the EmailClient docs). Over the limit, the API returns `429 TooManyRequests`.

| Action | Limit |
|---|---|
| Posting to the order board | 10 per hour |
| Brewing in the background (AsyncJob) | 20 per hour |
| Messages to the AI barista (a Bedrock call on AWS) | 30 per day |
| Receipt emails | 1 per 10 seconds |

Ordering needs no sign-in, so it is protected per IP address rather than per user. AWS WAF does that when you deploy with `CAFE_WAF=true` (`CAFE_WAF=true npm run deploy`): at most 1000 requests per IP address per 5 minutes. WAF is off by default, because it costs money every month and the CloudFront web ACL can only be created when you deploy to us-east-1. In any other Region, a deploy with `CAFE_WAF` fails.

### Pipeline (CI/CD)

`cdk-blocks/pipeline.cdk.ts` defines a pipeline that deploys the app whenever `main` changes on GitHub.

1. Create an AWS CodeConnections connection to GitHub in the console and approve it.
2. `npm run pipeline:deploy -- -c connectionArn=<connection ARN>` (add `-c repo=<owner>/<repo>` for a fork).

The pipeline has its own costs (CodePipeline and CodeBuild), and it deploys the app to production, so the app's costs above apply too. `npm run destroy` does not remove the pipeline. When you no longer need it, delete the pipeline stack (`BlocksCafePipeline`) and the stacks it deployed in the CloudFormation console.

## Notes

- Tested with AWS CDK Blocks **1.0.x**.
- The AWS CDK Blocks CLI sends usage telemetry. Opt out with `export CDK_DISABLE_CLI_TELEMETRY=1` (see the notice printed by the first `npm run dev`).
- Read any block's docs with `npm run docs <Block>` (e.g. `npm run docs KVStore`).
- `AGENTS.md` is the AWS CDK Blocks app guide for coding agents that ships with the template.

## License

[MIT](LICENSE), except `AGENTS.md`, which ships with the AWS CDK Blocks template (`@aws-cdk-blocks/create-blocks-app`) and stays under its license, Apache-2.0.
