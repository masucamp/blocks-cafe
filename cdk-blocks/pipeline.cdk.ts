/**
 * Pipeline — CI/CD for Blocks Café (optional)
 *
 * A self-mutating CodePipeline that deploys the app (cdk-blocks/index.cdk.ts)
 * every time `main` changes on GitHub. Not used by `npm run dev`,
 * `npm run sandbox` or `npm run deploy`: cdk.json keeps pointing at index.cdk.ts.
 *
 * One-time setup:
 *   1. Create an AWS CodeConnections connection to GitHub and approve it in the
 *      console (Developer Tools → Settings → Connections). Copy its ARN.
 *   2. npm run pipeline:deploy -- -c connectionArn=arn:aws:codeconnections:<region>:<account>:connection/<id>
 *      (optionally -c repo=<owner>/<repo> if you forked this repository)
 */
import * as cdk from 'aws-cdk-lib';
import { Pipeline } from 'aws-cdk-blocks/cdk';

const app = new cdk.App();

// The synth step inside CodeBuild runs this file again, so the values are also
// passed to it through environment variables (see synth.env below).
const connectionArn: string | undefined = app.node.tryGetContext('connectionArn') ?? process.env.CODECONNECTIONS_ARN;
const repo: string = app.node.tryGetContext('repo') ?? process.env.PIPELINE_REPO ?? 'masucamp/blocks-cafe';

if (!connectionArn) {
  throw new Error(
    'Missing the CodeConnections ARN. Run: npm run pipeline:deploy -- -c connectionArn=arn:aws:codeconnections:<region>:<account>:connection/<id>',
  );
}

await Pipeline.create(app, 'BlocksCafePipeline', {
  source: { repo, connectionArn },
  synth: {
    commands: ['npm ci', 'npx cdk synth --app "npx tsx -C cdk cdk-blocks/pipeline.cdk.ts"'],
    env: { CODECONNECTIONS_ARN: connectionArn, PIPELINE_REPO: repo },
  },
  branches: [
    {
      branch: 'main',
      // Add { name: 'beta' } before prod, or requireApproval: true, as you need.
      stages: [{ name: 'prod' }],
    },
  ],
});
