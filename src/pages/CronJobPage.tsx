import { ClipboardList, Play, SprayCan } from 'lucide-react';
import { useEffect } from 'react';
import { cronApi } from 'cdk-blocks';
import { BlockPage, Card, ErrorLine, fmtTime, useAction, useLoad, Tip } from '../components';
import { useI18n } from '../i18n';

const JOBS = [
  { id: 'cleaning', key: 'cleaning', icon: SprayCan, schedule: 'rate(1 minute)', tz: 'UTC' },
  { id: 'daily-report', key: 'dailyReport', icon: ClipboardList, schedule: 'cron(0 9 * * ? *)', tz: 'Asia/Tokyo' },
] as const;

export function CronJobPage() {
  const { t, locale } = useI18n();
  const runs = useLoad(() => cronApi.lastRuns());
  const { busy, error, run } = useAction();

  useEffect(() => {
    const timer = setInterval(() => void runs.reload(), 5000);
    return () => clearInterval(timer);
  }, [runs.reload]);

  return (
    <BlockPage id="cronjob">
      <div className="two-col">
        {JOBS.map((job) => {
          const last = runs.data?.[job.key];
          return (
            <Card key={job.id} title={<><job.icon size={16} aria-hidden /> {job.id}</>}>
              <p><code>{job.schedule}</code> <span className="muted small">({job.tz})</span></p>
              <p className="muted small">{t('cron.lastRun')}:</p>
              {last ? (
                <p>
                  <strong>{fmtTime(last.at, locale)}</strong> · {last.trigger === 'manual' ? t('cron.manual') : t('cron.schedule')} · {t('cron.count', { n: last.count })}
                  <br />
                  <span className="muted">{last.note}</span>
                </p>
              ) : (
                <p className="muted">{t('cron.never')}</p>
              )}
              <Tip text={t('tip.cronRun')} align="end"><button disabled={busy} onClick={async () => { await run(() => cronApi.runNow(job.id)); await runs.reload(); }}>
                <Play size={16} aria-hidden /> {t('cron.runNow')}
              </button></Tip>
            </Card>
          );
        })}
      </div>
      <ErrorLine error={error ?? runs.error} />
      <p className="muted small">{t('cron.autoRefresh')}</p>
    </BlockPage>
  );
}
