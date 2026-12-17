import { useState } from 'react';
import { kvApi } from 'cdk-blocks';
import { ApiError } from 'aws-cdk-blocks/client';
import { BlockPage, Card, errorText, Tip } from '../components';
import { useI18n } from '../i18n';

function RawRouteDemo({ path }: { path: string }) {
  const { t } = useI18n();
  const [body, setBody] = useState<string | null>(null);
  return (
    <div className="call-row">
      <Tip text={t('tip.coreRaw')}><button onClick={async () => {
        const res = await fetch(path);
        setBody(`HTTP ${res.status} ${res.headers.get('content-type') ?? ''}\n\n${await res.text()}`);
      }}>GET {path}</button></Tip>
      {body && <pre className="json">{body}</pre>}
    </div>
  );
}

export function CorePage() {
  const { t } = useI18n();
  const [caught, setCaught] = useState<{ name: string; status: number } | string | null>(null);
  return (
    <BlockPage id="core">
      <div className="two-col">
        <Card title={t('core.raw')}>
          <RawRouteDemo path="/cafe/health" />
          <RawRouteDemo path="/cafe/menu.txt" />
        </Card>
        <Card title={t('core.error')}>
          <Tip text={t('tip.coreError')}><button onClick={async () => {
            try {
              await kvApi.like('coffee', 'does-not-exist');
            } catch (e) {
              setCaught(e instanceof ApiError ? { name: e.name, status: e.status } : errorText(e));
            }
          }}>{t('core.tryError')}</button></Tip>
          {caught && <p className="error">{typeof caught === 'string' ? caught : t('core.caught', caught)}</p>}
          <pre className="json">{`try { await kvApi.like('coffee', 'does-not-exist') }
catch (e) { isBlocksError(e, 'MenuItemNotFound') }  // true`}</pre>
        </Card>
      </div>
    </BlockPage>
  );
}
