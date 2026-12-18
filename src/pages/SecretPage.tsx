import { Circle, CircleCheck, Lock } from 'lucide-react';
import { useState } from 'react';
import { secretApi } from 'cdk-blocks';
import { BlockPage, Card, ErrorLine, RequireStaff, useAction, useLoad, Tip } from '../components';
import { useI18n } from '../i18n';

export function SecretPage() {
  const { t } = useI18n();
  const status = useLoad(() => secretApi.status());
  const [value, setValue] = useState('');
  const [text, setText] = useState('Latte x1 ¥480');
  const [signature, setSignature] = useState<string | null>(null);
  const { busy, error, run } = useAction();

  return (
    <BlockPage id="secret">
      <p className="notice small"><Lock size={14} aria-hidden /> {t('sec.never')}</p>
      <div className="two-col">
        <Card title={`${t('sec.payment')} — new Secret(scope, 'payment-key')`}>
          {status.data && (
            <p>
              {status.data.configured
                ? <><CircleCheck size={16} aria-hidden /> {t('sec.configured')}: <code>{status.data.preview}</code></>
                : <><Circle size={16} aria-hidden /> {t('sec.notConfigured')}</>}
              <br /><span className="muted small">{t('sec.versions', { n: status.data.versions })}</span>
            </p>
          )}
          <RequireStaff>
            <form className="form-row" onSubmit={async (e) => {
              e.preventDefault();
              const ok = await run(() => secretApi.setPaymentKey(value));
              if (ok) { setValue(''); await status.reload(); }
            }}>
              <input className="grow" type="password" autoComplete="off" value={value} onChange={(e) => setValue(e.target.value)} placeholder={t('sec.placeholder')} />
              <Tip text={t('tip.secStore')} align="end"><button className="primary" disabled={busy}>{t('sec.store')}</button></Tip>
            </form>
          </RequireStaff>
        </Card>
        <Card title={`${t('sec.sign')} — { generate: true }`}>
          <div className="form-row">
            <input className="grow" value={text} onChange={(e) => setText(e.target.value)} />
            <Tip text={t('tip.secSign')}><button disabled={busy} onClick={async () => {
              const r = await run(() => secretApi.signReceipt(text));
              if (r) setSignature(r.signature);
            }}>{t('sec.sign')}</button></Tip>
          </div>
          {signature && <p className="small">{t('sec.signature')}:<br /><code className="wrap">{signature}</code></p>}
        </Card>
      </div>
      <ErrorLine error={error ?? status.error} />
    </BlockPage>
  );
}
