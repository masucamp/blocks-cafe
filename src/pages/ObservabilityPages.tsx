import { Activity, Coffee, LayoutDashboard, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { observeApi } from 'cdk-blocks';
import { BlockPage, Card, ErrorLine, fmtTime, useAction, useLoad, Tip } from '../components';
import { useI18n } from '../i18n';

const LEVELS = ['debug', 'info', 'warn', 'error'] as const;

export function LoggerPage() {
  const { t, locale } = useI18n();
  const recent = useLoad(() => observeApi.recentLogs());
  const [level, setLevel] = useState<(typeof LEVELS)[number]>('info');
  const [message, setMessage] = useState('Out of oat milk');
  const { busy, error, run } = useAction();

  return (
    <BlockPage id="logger">
      <Card title="log.info(message, context)">
        <div className="form-row">
          <label>{t('log.level')}
            <select value={level} onChange={(e) => setLevel(e.target.value as typeof level)}>
              {LEVELS.map((l) => <option key={l}>{l}</option>)}
            </select>
          </label>
          <label className="grow">{t('log.message')}<input value={message} onChange={(e) => setMessage(e.target.value)} /></label>
          <Tip text={t('tip.logWrite')}><button className="primary" disabled={busy} onClick={async () => { await run(() => observeApi.writeLog(level, message)); await recent.reload(); }}>
            {t('log.write')}
          </button></Tip>
        </div>
        <ErrorLine error={error} />
      </Card>
      <Card title={t('log.recent')} aside={<Tip text={t('tip.refresh')} align="end"><button className="ghost" onClick={() => recent.reload()} aria-label={t('common.refresh')}><RefreshCw size={16} aria-hidden /></button></Tip>}>
        {recent.data?.length === 0 && <p className="muted">{t('common.empty')}</p>}
        <ul className="log-lines">
          {recent.data?.map((l, i) => (
            <li key={i} className={`lvl-${l.level}`}>
              <span className="muted small">{fmtTime(l.timestamp, locale)}</span>
              <code>{JSON.stringify({ level: l.level, message: l.message, logger: 'log', service: 'blocks-cafe', ...l.context })}</code>
            </li>
          ))}
        </ul>
      </Card>
    </BlockPage>
  );
}

export function MetricsPage() {
  const { t } = useI18n();
  const counters = useLoad(() => observeApi.counters());
  const { busy, error, run } = useAction();
  return (
    <BlockPage id="metrics">
      <Card title="metrics.emit('CupsServed', 1, { unit: 'Count' })">
        <div className="stats">
          <div className="stat"><span className="stat-value">{counters.data?.CupsServed ?? '–'}</span><span className="muted">{t('met.cups')}</span></div>
          <div className="stat"><span className="stat-value">{counters.data?.OrdersPlaced ?? '–'}</span><span className="muted">{t('met.orders')}</span></div>
        </div>
        <Tip text={t('tip.metServe')}><button className="primary" disabled={busy} onClick={async () => { await run(() => observeApi.serveCup('Latte')); await counters.reload(); }}>
          <Coffee size={16} aria-hidden /> {t('met.serve')}
        </button></Tip>
        <ErrorLine error={error ?? counters.error} />
        <p className="muted small">→ <a href="#/asyncjob">AsyncJob</a> · <a href="#/database">Database</a> · <a href="#/dashboard">Dashboard</a></p>
      </Card>
    </BlockPage>
  );
}

type Segment = { segment?: string; name?: string; durationMs?: number; startTime?: number; children?: Segment[] };

function Waterfall({ root }: { root: Segment }) {
  const start = root.startTime ?? 0;
  const total = root.durationMs || 1;
  const rows: { name: string; offset: number; ms: number; depth: number }[] = [];
  const walk = (s: Segment, depth: number) => {
    rows.push({ name: s.segment ?? s.name ?? '?', offset: (s.startTime ?? start) - start, ms: s.durationMs ?? 0, depth });
    s.children?.forEach((c) => walk(c, depth + 1));
  };
  walk(root, 0);
  return (
    <div className="waterfall">
      {rows.map((r, i) => (
        <div key={i} className="wf-row">
          <span className="wf-name" style={{ paddingLeft: r.depth * 14 }}>{r.name}</span>
          <span className="wf-track">
            <span className="wf-bar" style={{ left: `${(r.offset / total) * 100}%`, width: `${Math.max(1, (r.ms / total) * 100)}%` }} />
          </span>
          <span className="wf-ms">{Math.round(r.ms)} ms</span>
        </div>
      ))}
    </div>
  );
}

export function TracerPage() {
  const { t } = useI18n();
  const [trace, setTrace] = useState<{ traceId: string | null; segments: unknown } | null>(null);
  const { busy, error, run } = useAction();
  return (
    <BlockPage id="tracer">
      <Card title="tracer.startSegment(name, fn)">
        <Tip text={t('tip.traceRun')}><button className="primary" disabled={busy} onClick={async () => setTrace((await run(() => observeApi.makeLatteTraced())) ?? null)}>
          <Activity size={16} aria-hidden /> {t('tr.run')}
        </button></Tip>
        <ErrorLine error={error} />
        {trace && (
          <>
            <p className="small">{t('tr.traceId')}: <code>{trace.traceId ?? '—'}</code></p>
            {trace.segments ? <Waterfall root={trace.segments as Segment} /> : null}
          </>
        )}
      </Card>
    </BlockPage>
  );
}

export function DashboardPage() {
  const { t } = useI18n();
  return (
    <BlockPage id="dashboard">
      <Card title="GET /cdk-blocks/dashboard">
        <Tip text={t('tip.dashOpen')}><a className="button primary" href="/cdk-blocks/dashboard" target="_blank" rel="noreferrer"><LayoutDashboard size={16} aria-hidden /> {t('dash.open')}</a></Tip>
        <h4>{t('dash.widgets')}</h4>
        <ul>
          <li>Logs (Logger) · Traces (Tracer)</li>
          <li><code>CupsServed</code> — Sum</li>
          <li><code>BrewTime</code> — p95</li>
          <li><code>OrdersPlaced</code> — Sum</li>
        </ul>
      </Card>
    </BlockPage>
  );
}
