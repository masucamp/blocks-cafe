# Blocks Café — AWS CDK Blocks 全 Building Block ツアー

[English](./README.en.md)

[AWS CDK Blocks](https://github.com/aws/cdk-blocks)（v1.0）の **すべての Building Block** を 1 つのアプリで試せるデモです。
小さなカフェ「Blocks Café」の開店準備から AWS にお店を出すまでを、全 6 章・20 ページの物語にしています。あなたはこのカフェのオーナーとして、お店を育てていきます。各ページで「困りごと」を 1 つ出し、それを 1 つのブロックで解決するので、1 ページ目から順に見ていくとブロックが 1 つずつ理解できます。

![Blocks Café の概要ページ。左に章ごとのページ一覧、右にカフェのオーナーとして始める物語と「続きから」「最初からやり直す」ボタンがある](./docs/images/overview-ja.png)

- **AWS アカウント不要**: `npm run dev` だけで、すべてのブロックがローカルのモックで動きます
- **UI は 7 言語対応**: 日本語 / English / 简体中文 / 한국어 / Español / Français / Deutsch（右上で切り替え）
- 各ページで「困りごと」「何をするブロックか」「カフェでの役割」「ローカルでの動き」「AWS での実体」「実際のコード」を表示します
- **ブロック同士のつながりが見える**: Database で入れた注文が Realtime の注文ボード、EmailClient のレシート、Metrics の件数に出るなど、実際のつながりを各ページで示し、そのページへ移動できます
- サイドバーは章ごとの番号付きで、見たページにチェックが付きます。概要ページの「続きから」で、まだ見ていないページから再開できます。「最初からやり直す」でチェックをすべて外し、「始める」から 1 ページ目に戻れます

## 収録している Building Block

`Hosting` と `Pipeline` はデプロイ用の CDK コンストラクトで、コアの `ApiNamespace` などは `@aws-cdk-blocks/core` の基本部品です。これらは Building Block ではありませんが、あわせて紹介しています。

| 章 | ブロック | Blocks Café での役割 | AWS での実体 |
|---|---|---|---|
| 1 開店準備 | `ApiNamespace` / `ApiError` / `RawRoute` | 型付き RPC、型付きエラー、`/cafe/health` などの素の HTTP | API Gateway + Lambda |
| 1 開店準備 | `KVStore` | メニュー（カテゴリ別クエリ、楽観的ロックの「いいね」） | DynamoDB |
| 1 開店準備 | `Auth` | 会員登録とサインイン、`requireAuth`（401）、`requireRole`（403） | Cognito |
| 1 開店準備 | `AppSetting` | 営業中／準備中の表示とバナー | SSM Parameter Store |
| 1 開店準備 | `Secret` | 決済キー（値は返さない）と、サーバーが作るレシートの署名・検証 | Secrets Manager |
| 2 営業開始 | `Database` | 注文（トランザクション、JOIN、GROUP BY、SQL マイグレーション） | Aurora DSQL |
| 2 営業開始 | `Realtime` | ライブ注文ボード（複数タブに即時配信、直近の履歴は KVStore） | API Gateway WebSocket |
| 2 営業開始 | `AsyncJob` | ドリンクのバックグラウンド抽出（リトライ、ステータス追跡） | SQS + Lambda |
| 2 営業開始 | `EmailClient` | レシートのメール送信 | SES |
| 2 営業開始 | `FileBucket` | 写真ギャラリー（署名付きアップロード） | S3 |
| 3 混雑と自動化 | `Compute` | 専用 512 MB Lambda で動く API | Lambda / Fargate |
| 3 混雑と自動化 | `CronJob` | 毎分の清掃と毎朝 9:00（JST）の売上レポート | EventBridge Scheduler |
| 4 AI スタッフ | `KnowledgeBase` | 店舗 FAQ の検索（日本語と英語の Markdown） | Bedrock Knowledge Bases |
| 4 AI スタッフ | `Agent` | AI バリスタ（ツール呼び出し、承認フロー、ストリーミング） | Bedrock |
| 5 お店を見守る | `Logger` / `Metrics` / `Tracer` / `Dashboard` | 構造化ログ、カスタムメトリクス、トレースのウォーターフォール表示、ダッシュボード | CloudWatch / X-Ray |
| 6 AWS にお店を出す | `Hosting` / `Pipeline` | フロントエンドの配信、GitHub 連携の CI/CD | CloudFront + S3 / CodePipeline |

## 動かしかた

必要なもの: **Node.js 22 以上**、npm 10 以上（Docker や DB サーバーは不要です）

```bash
git clone https://github.com/masucamp/blocks-cafe.git
cd blocks-cafe
npm install
npm run dev
```

ブラウザで <http://localhost:3000> を開きます。

- **サインイン**: 一部のデモ（FileBucket、Agent、EmailClient など）はサインインが必要です。KVStore のメニューの変更と、AppSetting・Secret の変更は、さらに `staff` グループのメンバーに限られます。ローカルでは Auth のページのボタンで参加できます。サインインのフォームの下にある「アカウントを作成」を押し、任意のメールアドレス（例: `you@example.com`）とパスワードでアカウントを作成してください。ローカルではメールは届きません。**6 桁の確認コードは `npm run dev` のターミナルに表示されます**（`[auth] signUp code for ...`）。
- **Agent（AI バリスタ）**: ローカルでは決まった応答を返す「canned」モデルが動きます（返答は英語です）。メッセージに `menu` / `faq` / `order` が含まれるとツールを呼び出します。画面の「例」ボタンを押すと試せます。
- **CronJob**: `rate(1 minute)` の初回実行は起動の約 60 秒後です。「今すぐ実行」でも試せます。
- **Realtime**: 注文ボードを 2 つのタブで開くと、注文やお知らせが両方に届きます。

### テスト

```bash
npm run test:e2e         # API のテスト: すべてのブロックを型付きクライアントから呼び出す（38 件）
npm run test:ui:install  # 画面のテストに使う Chromium をダウンロード（初回だけ。約 130 MB）
npm run test:ui          # 画面のテスト: Playwright でブラウザを操作する（35 件）
npm test                 # 上の 2 つを続けて実行
npm run typecheck
```

画面のテストは、全ページが日本語と英語でエラーなく開くか、言語を切り替えると表示中のメッセージも切り替わるか、注文やサインインなどの操作が期待どおりか、物語の順にページをたどれるかを確かめます。どちらのテストも、開発サーバーが動いていなければ自動で起動し、終わると止めます。

> [!NOTE]
> テストは、`npm run dev` と同じローカルのデータ（`.cdk-blocks/local/data/`）に書き込みます。テストのあとは、テスト用のユーザーや注文、お知らせ、写真が画面に残ります。だれかにデモを見せる前にテストを流したときは、下の手順でデータをリセットしてください。

### ローカルデータのリセット

ローカルのデータ（ユーザー、メニュー、注文、写真など）は `.cdk-blocks/local/data/` に保存されます。`npm run dev:stop` で開発サーバーを止めてから、このフォルダを削除するとリセットできます。メニューだけを初期の 6 品に戻すときは、`staff` グループのユーザーで KVStore のページを開き、「メニューを初期状態に戻す」を押してください。

## ディレクトリ構成

```
cdk-blocks/
  index.ts              バックエンド。全ブロックの定義と API（ここを読むのがおすすめ）
  index.cdk.ts          デプロイ用 CDK アプリ（BlocksStack + Hosting）
  pipeline.cdk.ts       CI/CD パイプライン（任意）
  migrations/orders/    Database の SQL マイグレーション
  knowledge/{en,ja}/    KnowledgeBase の文書
src/
  App.tsx               レイアウト、サイドバー、言語切り替え
  catalog.ts            ブロックの一覧とコード抜粋
  pages/                ブロックごとのデモページ
  i18n/locales/         UI 翻訳（en が基準。7 言語）
test/e2e.test.ts        API のテスト
test/ui/                画面のテスト（Playwright）
```

フロントエンドは `import { kvApi } from 'cdk-blocks'` のようにバックエンドの API を直接 import し、型付きの関数として呼び出します。REST のパスを書く必要も、コードを生成する必要もありません。

## AWS へのデプロイ（任意）

> [!WARNING]
> 実際の AWS リソースが作成され、料金が発生します。`npm run sandbox` の検証環境も同じです。試したあとは必ず削除してください（`npm run destroy`、`npm run sandbox:destroy`）。
>
> デプロイしたアプリはデモです。公開サービスとして使う前提の対策は入っていません。たとえば、サインインしたユーザーはだれの写真でも削除でき、FAQ 検索や CronJob の手動実行などの一部の API には回数の上限がありません。URL は信頼できる人にだけ共有してください。

料金には、だれもアクセスしなくても削除するまでかかり続けるものと、使った分だけかかるものがあります。金額は CDK Blocks のドキュメントに書かれているものです。最新の料金は AWS の料金ページで確かめてください。

- **アクセスがなくてもかかり続けるもの**
  - Secrets Manager: シークレット 1 つにつき月 0.40 ドル（無料枠なし）。このアプリは 2 つ使います。
  - CloudWatch のダッシュボード: 無料枠（3 つまで）を超えると、1 つにつき月 3 ドル。
  - CronJob の `cleaning`: 1 分ごとに実行されるので、Lambda、KVStore への書き込み、ログが常に発生します。
- **使った分だけかかるもの**
  - AI バリスタ: メッセージごとに Bedrock を呼び出し、会話の間は AgentCore Runtime の料金もかかります。
  - CloudWatch のカスタムメトリクス: 送られたメトリクスの名前とディメンションの組み合わせ 1 つにつき月 0.30 ドルほど。
  - Aurora DSQL、Lambda、API Gateway、DynamoDB、S3、CloudFront、KnowledgeBase の埋め込みと検索など。
- **有効にした場合だけかかるもの**: AWS WAF（`CAFE_WAF=true`）は月額の料金がかかります（「使いすぎを防ぐ制限」を参照）。

1. AWS の認証情報を設定し（`aws login` など）、初回だけ CDK のブートストラップを行います（コマンドはデプロイ時に案内されます）。
2. 環境変数を設定します。
   - `CAFE_FROM_EMAIL`: SES で検証済みの送信元アドレス（未設定だと `noreply@example.com` になり、メール送信は失敗します）
   - `CAFE_ALLOWED_ORIGINS`: FileBucket の CORS で許可するオリジン（カンマ区切り）。初回デプロイで表示されたサイト URL を設定して、もう一度デプロイしてください。
   - `CAFE_WAF`: `true` にすると AWS WAF で IP アドレスごとの上限を設けます（us-east-1 のみ。「使いすぎを防ぐ制限」を参照）。
3. Agent を使う場合は、Amazon Bedrock で Anthropic モデルへのアクセスを有効にします。
4. デプロイします。

```bash
npm run sandbox          # 自分専用の検証環境（変更を監視して反映）
npm run sandbox:destroy  # 検証環境の削除

npm run deploy           # 本番スタック（Hosting 込み）
npm run destroy          # 本番スタックの削除
```

`synth` 時に表示される「EmailClient の example.com」「Hosting の監視アラームに購読者がいない」などの WARNING は、デモ用の既定値に対するものです。本番で使う場合は内容に従って設定してください。

### 使いすぎを防ぐ制限

サインインはだれでもできるので、サインインしたユーザーごとに回数の上限を設けています。回数は KVStore に時間の区切りごとに数え、条件付きの書き込みで更新します（EmailClient のドキュメントの「Per-user send limit」の方法）。上限を超えると `429 TooManyRequests` を返します。

| 操作 | 上限 |
|---|---|
| 注文ボードへの投稿 | 1 時間に 10 回 |
| バックグラウンドの抽出（AsyncJob） | 1 時間に 20 件 |
| AI バリスタへのメッセージ（AWS では Bedrock を呼び出す） | 1 日 30 回 |
| レシートのメール | 10 秒に 1 通 |

注文はサインインしなくてもできるので、ユーザーごとの上限ではなく、IP アドレスごとの上限で守ります。これは AWS WAF で行い、`CAFE_WAF=true` を付けてデプロイすると有効になります（`CAFE_WAF=true npm run deploy`）。IP アドレスごとに 5 分あたり 1000 リクエストまでになります。WAF は既定では無効です。月額の料金がかかることと、CloudFront 用の WAF は us-east-1 にデプロイする場合にしか作れないことが理由です。ほかのリージョンでは、`CAFE_WAF` を付けるとデプロイが失敗します。

### Pipeline（CI/CD）

`cdk-blocks/pipeline.cdk.ts` は、GitHub の `main` が更新されるたびにアプリをデプロイするパイプラインです。

1. AWS コンソールで AWS CodeConnections の GitHub 接続を作成し、承認します。
2. `npm run pipeline:deploy -- -c connectionArn=<接続の ARN>` を実行します（フォークした場合は `-c repo=<owner>/<repo>` も指定）。

パイプラインには、アプリとは別に CodePipeline と CodeBuild の料金がかかります。また、パイプラインはアプリを本番環境にデプロイするので、上に書いたアプリの料金もかかります。`npm run destroy` ではパイプラインは削除されません。使わなくなったら、CloudFormation のコンソールで、パイプラインのスタック（`BlocksCafePipeline`）と、パイプラインがデプロイしたスタックを削除してください。

## 補足

- この README とアプリは AWS CDK Blocks **1.0.x** で確認しています。
- AWS CDK Blocks の CLI は利用状況のテレメトリを送信します。無効にするには `export CDK_DISABLE_CLI_TELEMETRY=1` を設定してください（詳しくは `npm run dev` の初回表示を参照）。
- ブロックごとのドキュメントは `npm run docs <ブロック名>`（例: `npm run docs KVStore`）で読めます。
- `AGENTS.md` は、コーディングエージェント向けの AWS CDK Blocks アプリ開発ガイドです（テンプレートに付属）。

## ライセンス

[MIT](LICENSE) です。ただし、`AGENTS.md` は AWS CDK Blocks のテンプレート（`@aws-cdk-blocks/create-blocks-app`）に付属するファイルで、そのライセンス（Apache-2.0）に従います。
