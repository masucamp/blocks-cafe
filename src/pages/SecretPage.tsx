import { Circle, CircleCheck, CircleX, Lock } from 'lucide-react';
import { useEffect, useState } from 'react';
import { dbApi, secretApi } from 'cdk-blocks';
import { BlockLink, BlockPage, Card, ErrorLine, RequireStaff, RequireUser, shortId, useAction, useLoad, useUser, Tip } from '../components';
import { useI18n } from '../i18n';

export function SecretPage() {
  const { t, yen } = useI18n();
  const user = useUser();
  const status = useLoad(() => secretApi.status());
  const orders = useLoad(() => (user ? dbApi.myOrders() : Promise.resolve([])), [user]);
  const [value, setValue] = useState('');
  const [orderId, setOrderId] = useState('');
  const [text, setText] = useState('');
  const [signature, setSignature] = useState('');
  const [valid, setValid] = useState<boolean | null>(null);
  const { busy, error, run } = useAction();

  // Pick the newest order once the list arrives.
  useEffect(() => {
    if (!orderId && orders.data?.length) setOrderId(orders.data[0].id);
  }, [orders.data, orderId]);

  const sign = async () => {
    const r = await run(() => secretApi.signReceipt(orderId));
    if (r) {
      setText(r.text);
      setSignature(r.signature);
      setValid(null);
    }
  };
  const verify = async () => {
    const r = await run(() => secretApi.verifyReceipt(text, signature));
    if (r) setValid(r.valid);
  };

  return (
    <BlockPage id="secret">
      <p className="notice small"><Lock size={14} aria-hidden /> {t('sec.never')}</p>
      <div className="two-col">
        <Card title={`${t('sec.payment')} — new Secret(scope, 'payment-key')`}>
          {status.data && (
            <p>
              {status.data.configured
                ? <><CircleCheck size={16} aria-hidden /> {t('sec.configured')}</>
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
          <RequireUser>
            {orders.data && orders.data.length === 0 ? (
              <p className="small">{t('sec.noOrders')} <BlockLink id="database" /></p>
            ) : (
              <div className="form-row">
                <label className="grow">{t('sec.order')}
                  <select value={orderId} onChange={(e) => setOrderId(e.target.value)}>
                    {orders.data?.map((o) => <option key={o.id} value={o.id}>#{shortId(o.id)} {o.customer} · {yen(o.total)}</option>)}
                  </select>
                </label>
                <Tip text={t('tip.secSign')} align="end"><button disabled={busy || !orderId} onClick={sign}>{t('sec.sign')}</button></Tip>
              </div>
            )}
            {signature && (
              <>
                <label>{t('sec.receipt')}
                  <textarea rows={5} value={text} onChange={(e) => { setText(e.target.value); setValid(null); }} data-testid="receipt-text" />
                </label>
                <label>{t('sec.signature')}
                  <input value={signature} onChange={(e) => { setSignature(e.target.value); setValid(null); }} data-testid="receipt-signature" />
                </label>
                <p className="muted small">{t('sec.verifyHint')}</p>
                <div className="form-row">
                  <Tip text={t('tip.secVerify')}><button disabled={busy} onClick={verify}>{t('sec.verify')}</button></Tip>
                  {valid === true && <span className="success" data-testid="receipt-valid"><CircleCheck size={16} aria-hidden /> {t('sec.valid')}</span>}
                  {valid === false && <span className="error" data-testid="receipt-invalid"><CircleX size={16} aria-hidden /> {t('sec.invalid')}</span>}
                </div>
              </>
            )}
          </RequireUser>
        </Card>
      </div>
      <ErrorLine error={error ?? status.error ?? orders.error} />
    </BlockPage>
  );
}
