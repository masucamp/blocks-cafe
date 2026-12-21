import { Heart, RotateCcw, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { kvApi } from 'cdk-blocks';
import { BlockPage, Card, ErrorLine, RequireStaff, useAction, useIsStaff, useLoad, Tip } from '../components';
import { useI18n } from '../i18n';
import { MENU_ICONS, MenuIcon, type MenuIconName } from '../icons';

type Category = 'coffee' | 'tea' | 'food';
const CATS: Category[] = ['coffee', 'tea', 'food'];

export function KVStorePage() {
  const { t, yen } = useI18n();
  const [filter, setFilter] = useState<Category | undefined>(undefined);
  const menu = useLoad(() => kvApi.listMenu(filter), [filter]);
  const { busy, error, run } = useAction();
  const staff = useIsStaff(); // deleting and adding are staff-only on the server too
  const [note, setNote] = useState<number | null>(null);

  const [category, setCategory] = useState<Category>('coffee');
  const [name, setName] = useState('');
  const [icon, setIcon] = useState<MenuIconName>('coffee');
  const [price, setPrice] = useState(400);

  const add = async () => {
    const ok = await run(() => kvApi.addItem(category, name.trim(), icon, price));
    if (ok) {
      setName('');
      await menu.reload();
    }
  };

  const reset = async () => {
    if (!window.confirm(t('kv.resetConfirm'))) return;
    const ok = await run(() => kvApi.resetMenu());
    if (ok) await menu.reload();
  };

  return (
    <BlockPage id="kvstore">
      <Card title={`query({ where: { category } })`} aside={
        <Tip text={t('tip.kvFilter')} align="end"><div className="chips">
          <button className={!filter ? 'chip active' : 'chip'} onClick={() => setFilter(undefined)}>{t('kv.all')}</button>
          {CATS.map((c) => (
            <button key={c} className={filter === c ? 'chip active' : 'chip'} onClick={() => setFilter(c)}>{t(`kv.${c}`)}</button>
          ))}
        </div></Tip>
      }>
        <ErrorLine error={menu.error} />
        <ul className="menu-grid">
          {menu.data?.map((m) => (
            <li key={`${m.category}/${m.itemId}`} className="menu-item">
              <span className="menu-icon"><MenuIcon name={m.icon} size={28} strokeWidth={1.75} /></span>
              <div className="grow">
                <strong>{m.name}</strong>
                <div className="muted small">{t(`kv.${m.category}`)} · {yen(m.price)} · v{m.version}</div>
              </div>
              <Tip text={t('tip.kvLike')}><button
                disabled={busy}
                onClick={async () => {
                  const r = await run(() => kvApi.like(m.category, m.itemId));
                  if (r) setNote(r.attempts);
                  await menu.reload();
                }}
                aria-label={t('kv.like')}
              >
                <Heart size={16} aria-hidden /> {m.likes}
              </button></Tip>
              {staff && <Tip text={t('tip.kvDelete')} align="end"><button className="ghost" disabled={busy} aria-label={t('kv.delete')}
                onClick={async () => { await run(() => kvApi.deleteItem(m.category, m.itemId)); await menu.reload(); }}>
                <Trash2 size={16} aria-hidden />
              </button></Tip>}
            </li>
          ))}
        </ul>
        {note !== null && <p className="muted small">{t('kv.likedAfter', { n: note })} — <code>ifFieldEquals: {'{ version }'}</code></p>}
      </Card>

      <Card title="put()">
        <RequireStaff>
          <div className="form-row">
            <label>{t('kv.category')}
              <select value={category} onChange={(e) => setCategory(e.target.value as Category)}>
                {CATS.map((c) => <option key={c} value={c}>{t(`kv.${c}`)}</option>)}
              </select>
            </label>
            <fieldset className="icon-picker">
              <legend>{t('kv.icon')}</legend>
              {(Object.keys(MENU_ICONS) as MenuIconName[]).map((n) => (
                <button key={n} type="button" className={icon === n ? 'icon-choice active' : 'icon-choice'}
                  aria-pressed={icon === n} aria-label={n} title={n} onClick={() => setIcon(n)}>
                  <MenuIcon name={n} size={18} />
                </button>
              ))}
            </fieldset>
            <label className="grow">{t('kv.name')}<input value={name} onChange={(e) => setName(e.target.value)} placeholder="Chai Latte" /></label>
            <label>{t('kv.price')}<input type="number" value={price} onChange={(e) => setPrice(Number(e.target.value))} style={{ width: 90 }} /></label>
            <Tip text={t('tip.kvAdd')} align="end"><button className="primary" disabled={busy} onClick={add}>{t('kv.add')}</button></Tip>
          </div>
          <div className="form-row">
            <Tip text={t('tip.kvReset')}><button className="ghost" disabled={busy} onClick={reset}><RotateCcw size={16} aria-hidden /> {t('kv.reset')}</button></Tip>
          </div>
        </RequireStaff>
        <ErrorLine error={error} />
      </Card>
    </BlockPage>
  );
}
