import { CircleCheck, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { dbApi, kvApi } from 'cdk-blocks';
import { BlockLink, BlockPage, Card, ErrorLine, fmtTime, shortId, useAction, useLoad, Tip } from '../components';
import { useI18n } from '../i18n';
import { MenuIcon } from '../icons';

export function DatabasePage() {
  const { t, locale, yen } = useI18n();
  const menu = useLoad(() => kvApi.listMenu());
  const recent = useLoad(() => dbApi.recentOrders());
  const sales = useLoad(() => dbApi.salesByItem());
  const [qty, setQty] = useState<Record<string, number>>({});
  const [customer, setCustomer] = useState('Alex');
  // Keep the data, not the translated text, so a language switch re-renders it.
  const [placed, setPlaced] = useState<{ id: string; total: number } | null>(null);
  // One id per order: a retry after an error sends the same id, so the server saves the order once.
  const [orderId, setOrderId] = useState(() => crypto.randomUUID());
  const { busy, error, run } = useAction();

  const lines = Object.entries(qty).filter(([, n]) => n > 0).map(([item, n]) => ({ item, qty: n }));
  const total = lines.reduce((sum, l) => sum + l.qty * (menu.data?.find((m) => m.name === l.item)?.price ?? 0), 0);

  const place = async () => {
    if (lines.length === 0) return;
    setPlaced(null);
    const r = await run(() => dbApi.placeOrder(orderId, customer, lines));
    if (r) {
      setPlaced({ id: shortId(r.orderId), total: r.total });
      setOrderId(crypto.randomUUID()); // the next order is a new one
      setQty({});
      await Promise.all([recent.reload(), sales.reload()]);
    }
  };

  return (
    <BlockPage id="database">
      <Card title="transaction()">
        <div className="order-grid">
          {menu.data?.map((m) => (
            <div key={m.itemId} className="order-line">
              <span><MenuIcon name={m.icon} size={16} /> {m.name} <span className="muted small">{yen(m.price)}</span></span>
              <div className="stepper">
                <button onClick={() => setQty((q) => ({ ...q, [m.name]: Math.max(0, (q[m.name] ?? 0) - 1) }))}>−</button>
                <span>{qty[m.name] ?? 0}</span>
                <button onClick={() => setQty((q) => ({ ...q, [m.name]: Math.min(10, (q[m.name] ?? 0) + 1) }))}>＋</button>
              </div>
            </div>
          ))}
        </div>
        <div className="form-row">
          <label className="grow">{t('db.customer')}<input value={customer} onChange={(e) => setCustomer(e.target.value)} /></label>
          <span className="order-total">{t('db.total')}: <strong>{yen(total)}</strong></span>
          <Tip text={t('tip.dbPlace')} align="end"><button className="primary" disabled={busy || lines.length === 0} onClick={place}>{t('db.place')}</button></Tip>
        </div>
        {lines.length === 0 && !placed && <p className="muted small">{t('db.pickSomething')}</p>}
        {placed && <p className="success"><CircleCheck size={16} aria-hidden /> {t('db.placed', { id: placed.id, total: yen(placed.total) })}</p>}
        {placed && <p className="next-steps" data-testid="next-steps">{t('story.thenSee')} <BlockLink id="realtime" /> <BlockLink id="email" /> <BlockLink id="metrics" /></p>}
        <ErrorLine error={error} />
      </Card>

      <div className="two-col">
        <Card title={t('db.recent')} aside={<Tip text={t('tip.refresh')} align="end"><button className="ghost" onClick={() => recent.reload()} aria-label={t('common.refresh')}><RefreshCw size={16} aria-hidden /></button></Tip>}>
          <ErrorLine error={recent.error} />
          {recent.data?.length === 0 && <p className="muted">{t('common.empty')}</p>}
          <table>
            <tbody>
              {recent.data?.map((o) => (
                <tr key={o.id}>
                  <td className="muted small">{fmtTime(Number(o.createdAt), locale)}</td>
                  <td><strong>#{shortId(o.id)}</strong> {o.customer}<div className="muted small">{o.items}</div></td>
                  <td className="num">{yen(o.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        <Card title={t('db.sales')}>
          <ErrorLine error={sales.error} />
          {sales.data?.length === 0 && <p className="muted">{t('common.empty')}</p>}
          <table>
            {!!sales.data?.length && (
              <thead><tr><th></th><th className="num">{t('db.cups')}</th><th className="num">{t('db.revenue')}</th></tr></thead>
            )}
            <tbody>
              {sales.data?.map((s) => (
                <tr key={s.item}><td>{s.item}</td><td className="num">{s.cups}</td><td className="num">{yen(s.revenue)}</td></tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
    </BlockPage>
  );
}
