import { Coffee, Flame, Info, Power, Snowflake } from 'lucide-react';
import { useState } from 'react';
import { computeApi } from 'cdk-blocks';
import { BlockPage, Card, ErrorLine, useAction, Tip } from '../components';
import { useI18n } from '../i18n';

type Order = Awaited<ReturnType<typeof computeApi.takeOrder>>;

export function ComputePage() {
  const { t, locale } = useI18n();
  const [orders, setOrders] = useState<Order[]>([]);
  const { busy, error, run } = useAction();
  const last = orders.at(-1);
  const time = (iso: string) => new Date(iso).toLocaleTimeString(locale);

  const order = async () => {
    const r = await run(() => computeApi.takeOrder());
    if (r) setOrders((o) => [...o, r]);
  };

  return (
    <BlockPage id="compute">
      <Card title="computeApi.takeOrder()">
        <p className="muted">{t('compute.howto')}</p>
        <Tip text={t('tip.computeOrder')}><button className="primary" disabled={busy} onClick={order}>
          <Coffee size={16} aria-hidden /> {t('compute.order')}
        </button></Tip>
        <ErrorLine error={error} />

        <div className="station" data-testid="compute-station">
          <div className={`station-head ${last ? 'on' : ''}`}>
            <Power size={18} aria-hidden />
            <strong>barista-station</strong>
            <span>{last ? t('compute.running') : t('compute.notYet')}</span>
          </div>
          {last && (
            <dl className="station-facts">
              <div><dt>{t('compute.instance')}</dt><dd><code>{last.instanceId}</code></dd></div>
              <div><dt>{t('compute.startedAt')}</dt><dd>{time(last.startedAt)}</dd></div>
              <div><dt>{t('compute.served')}</dt><dd>{last.servedByThisInstance}</dd></div>
              <div><dt>{t('compute.memory')}</dt><dd>{last.memoryMb ? `${last.memoryMb} MB` : t('compute.memoryLocal')}</dd></div>
            </dl>
          )}
        </div>

        {orders.length > 0 && (
          <ol className="order-log" data-testid="compute-log">
            {orders.map((o, i) => (
              <li key={i} className={o.coldStart ? 'cold' : 'warm'}>
                <span className="badge">
                  {o.coldStart ? <Snowflake size={14} aria-hidden /> : <Flame size={14} aria-hidden />}
                  {o.coldStart ? t('compute.cold') : t('compute.warm')}
                </span>
                <span>
                  {o.coldStart
                    ? t('compute.coldLine', { time: time(o.startedAt), id: o.instanceId })
                    : t('compute.warmLine', { n: o.servedByThisInstance, s: o.uptimeSeconds, id: o.instanceId })}
                </span>
              </li>
            ))}
          </ol>
        )}
        {last && (
          <p className="notice" data-testid="compute-explain">
            <Info size={16} aria-hidden />
            {last.deployment === 'local' ? t('compute.explainLocal') : t('compute.explainAws')}
          </p>
        )}
      </Card>
      <Card title={t('compute.typeTitle')}>
        <table>
          <tbody>
            <tr><td><code>'serverless'</code></td><td>AWS Lambda</td><td className="muted small">memory, maxTimeoutSeconds</td></tr>
            <tr><td><code>'container'</code></td><td>AWS Fargate</td><td className="muted small">size, scaling, image</td></tr>
          </tbody>
        </table>
        <p className="muted small">{t('compute.typeHint')}</p>
      </Card>
    </BlockPage>
  );
}
