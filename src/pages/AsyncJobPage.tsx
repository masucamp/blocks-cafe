import { CircleCheck, CircleX, LoaderCircle, TriangleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { jobApi } from 'cdk-blocks';
import { BlockLink, BlockPage, Card, ErrorLine, RequireUser, Tip, useAction } from '../components';
import { useI18n, type MessageKey } from '../i18n';

type JobState = 'queued' | 'processing' | 'complete' | 'failed';
type Tracked = { jobId: string; drink: string; burn: boolean; state: JobState; attempts: number; error?: string };

export function AsyncJobPage() {
  const { t } = useI18n();
  const [drink, setDrink] = useState('Latte');
  const [burn, setBurn] = useState(false);
  const [jobs, setJobs] = useState<Tracked[]>([]);
  const { busy, error, run } = useAction();

  // Poll unfinished jobs once a second.
  useEffect(() => {
    const pending = jobs.filter((j) => j.state === 'queued' || j.state === 'processing');
    if (pending.length === 0) return;
    const timer = setTimeout(async () => {
      const updates = await Promise.all(pending.map((j) => jobApi.status(j.jobId).catch(() => null)));
      setJobs((all) =>
        all.map((j): Tracked => {
          const s = updates.find((u) => u?.jobId === j.jobId);
          return s ? { ...j, state: s.state as JobState, attempts: s.attempts, error: s.error } : j;
        }),
      );
    }, 1000);
    return () => clearTimeout(timer);
  }, [jobs]);

  const submit = async () => {
    const r = await run(() => jobApi.brew(drink, burn));
    if (r) setJobs((all) => [{ jobId: r.jobId, drink, burn, state: 'queued' as const, attempts: 0 }, ...all].slice(0, 8));
  };

  return (
    <BlockPage id="asyncjob">
      <Card title="submit() → getStatus()">
        <RequireUser>
          <div className="form-row">
            <label>{t('job.drink')}
              <select value={drink} onChange={(e) => setDrink(e.target.value)}>
                {['Espresso', 'Latte', 'Cold Brew', 'Matcha Latte'].map((d) => <option key={d}>{d}</option>)}
              </select>
            </label>
            <label className="check"><input type="checkbox" checked={burn} onChange={(e) => setBurn(e.target.checked)} /> <TriangleAlert size={16} aria-hidden /> {t('job.burn')}</label>
            <Tip text={t('tip.jobSubmit')} align="end"><button className="primary" disabled={busy} onClick={submit}>{t('job.submit')}</button></Tip>
          </div>
        </RequireUser>
        <ErrorLine error={error} />
        {jobs.some((j) => j.state === 'complete') && <p className="next-steps" data-testid="next-steps">{t('story.thenSee')} <BlockLink id="realtime" /> <BlockLink id="metrics" /></p>}
        <ul className="job-list">
          {jobs.map((j) => (
            <li key={j.jobId} className={`job ${j.state}`}>
              <span className={`job-icon ${j.state}`}>{j.state === 'complete' ? <CircleCheck size={20} aria-hidden /> : j.state === 'failed' ? <CircleX size={20} aria-hidden /> : <LoaderCircle size={20} className="spin" aria-hidden />}</span>
              <div className="grow">
                <strong>{j.drink}</strong>{j.burn && <> <TriangleAlert size={14} aria-hidden /></>} <code className="small">{j.jobId.slice(0, 8)}</code>
                <div className="muted small">
                  {t(`job.${j.state}` as MessageKey)} · {t('job.attempts', { n: j.attempts })}
                  {j.error && <> · {j.error}</>}
                </div>
              </div>
              <div className="pipeline-steps">
                {(['queued', 'processing', j.state === 'failed' ? 'failed' : 'complete'] as JobState[]).map((s) => (
                  <span key={s} className={`step ${stepClass(j.state, s)}`}>{t(`job.${s}` as MessageKey)}</span>
                ))}
              </div>
            </li>
          ))}
        </ul>
      </Card>
    </BlockPage>
  );
}

const ORDER: JobState[] = ['queued', 'processing', 'complete'];
function stepClass(current: JobState, step: JobState) {
  if (current === 'failed') return step === 'failed' ? 'bad' : 'done';
  return ORDER.indexOf(step) <= ORDER.indexOf(current) ? 'done' : '';
}
