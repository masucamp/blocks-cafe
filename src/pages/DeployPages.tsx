import { Info } from 'lucide-react';
import { BlockPage, Card } from '../components';
import { useI18n, type MessageKey } from '../i18n';

function Steps({ prefix, count }: { prefix: string; count: number }) {
  const { t } = useI18n();
  return (
    <ol className="steps">
      {Array.from({ length: count }, (_, i) => (
        <li key={i}>{t(`${prefix}${i + 1}` as MessageKey)}</li>
      ))}
    </ol>
  );
}

export function HostingPage() {
  const { t } = useI18n();
  return (
    <BlockPage id="hosting">
      <p className="notice small"><Info size={14} aria-hidden /> {t('common.deployTime')}</p>
      <Card title="npm run deploy">
        <Steps prefix="host.step" count={4} />
        <pre className="diagram">{`Browser ──> CloudFront ──┬──> S3 (dist/)            React app
                         └──> /cdk-blocks/* ──> API Gateway ──> Lambda (cdk-blocks/index.ts)`}</pre>
      </Card>
    </BlockPage>
  );
}

export function PipelinePage() {
  const { t } = useI18n();
  return (
    <BlockPage id="pipeline">
      <p className="notice small"><Info size={14} aria-hidden /> {t('common.deployTime')}</p>
      <Card title="cdk-blocks/pipeline.cdk.ts">
        <Steps prefix="pipe.step" count={3} />
        <pre className="diagram">{`GitHub (main) ──> CodePipeline ──> CodeBuild: npm ci && cdk synth ──> Deploy "prod" stack`}</pre>
      </Card>
    </BlockPage>
  );
}
