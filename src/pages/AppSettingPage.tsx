import { useEffect, useState } from 'react';
import { settingApi } from 'cdk-blocks';
import { BlockPage, Card, ErrorLine, Json, RequireStaff, STATUS_EVENT, useAction, useLoad, Tip } from '../components';
import { useI18n } from '../i18n';

export function AppSettingPage() {
  const { t } = useI18n();
  const current = useLoad(() => settingApi.get());
  const [open, setOpen] = useState(true);
  const [banner, setBanner] = useState('');
  const { busy, error, run } = useAction();

  useEffect(() => {
    if (current.data) {
      setOpen(current.data.open);
      setBanner(current.data.banner);
    }
  }, [current.data]);

  const save = async () => {
    const r = await run(() => settingApi.update(open, banner));
    if (r) {
      current.setData(r);
      window.dispatchEvent(new Event(STATUS_EVENT)); // the header banner re-reads the setting
    }
  };

  return (
    <BlockPage id="appsetting">
      <div className="two-col">
        <Card title="put(value)">
          <RequireStaff>
            <label className="check"><input type="checkbox" checked={open} onChange={(e) => setOpen(e.target.checked)} /> {t('set.open')}</label>
            <label>{t('set.banner')}<input value={banner} maxLength={80} onChange={(e) => setBanner(e.target.value)} /></label>
            <Tip text={t('tip.setSave')}><button className="primary" disabled={busy} onClick={save}>{t('set.save')}</button></Tip>
            <ErrorLine error={error} />
          </RequireStaff>
        </Card>
        <Card title={`${t('set.current')} — get()`}>
          <ErrorLine error={current.error} />
          {current.data && <Json value={current.data} />}
        </Card>
      </div>
    </BlockPage>
  );
}
