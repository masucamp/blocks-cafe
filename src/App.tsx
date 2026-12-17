import { Check, Coffee, House, Languages, Menu } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { authApi, observeApi, settingApi } from 'cdk-blocks';
import { AccountMenuBar, onAuthChange } from 'aws-cdk-blocks/ui';
import { CHAPTERS, STORY, blockById, type BlockId } from './catalog';
import { STATUS_EVENT, UserContext, blockLabel, useVisited, type User } from './components';
import { LOCALES, useI18n, type Locale, type MessageKey } from './i18n';
import { Overview } from './pages/Overview';
import { KVStorePage } from './pages/KVStorePage';
import { DatabasePage } from './pages/DatabasePage';
import { FileBucketPage } from './pages/FileBucketPage';
import { AuthPage } from './pages/AuthPage';
import { ComputePage } from './pages/ComputePage';
import { AsyncJobPage } from './pages/AsyncJobPage';
import { CronJobPage } from './pages/CronJobPage';
import { AgentPage } from './pages/AgentPage';
import { KnowledgeBasePage } from './pages/KnowledgeBasePage';
import { RealtimePage } from './pages/RealtimePage';
import { EmailPage } from './pages/EmailPage';
import { AppSettingPage } from './pages/AppSettingPage';
import { SecretPage } from './pages/SecretPage';
import { LoggerPage, MetricsPage, TracerPage, DashboardPage } from './pages/ObservabilityPages';
import { HostingPage, PipelinePage } from './pages/DeployPages';
import { CorePage } from './pages/CorePage';

const PAGES: Record<BlockId, () => ReactNode> = {
  kvstore: KVStorePage,
  database: DatabasePage,
  filebucket: FileBucketPage,
  auth: AuthPage,
  compute: ComputePage,
  asyncjob: AsyncJobPage,
  cronjob: CronJobPage,
  agent: AgentPage,
  knowledgebase: KnowledgeBasePage,
  realtime: RealtimePage,
  email: EmailPage,
  appsetting: AppSettingPage,
  secret: SecretPage,
  logger: LoggerPage,
  metrics: MetricsPage,
  tracer: TracerPage,
  dashboard: DashboardPage,
  hosting: HostingPage,
  pipeline: PipelinePage,
  core: CorePage,
};

function useHashRoute(): string {
  const read = () => window.location.hash.replace(/^#\/?/, '') || 'overview';
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const onChange = () => {
      setRoute(read());
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}

function StatusBanner() {
  const { t } = useI18n();
  const [status, setStatus] = useState<{ open: boolean; banner: string } | null>(null);
  useEffect(() => {
    const load = () => settingApi.get().then(setStatus).catch(() => setStatus(null));
    load();
    window.addEventListener(STATUS_EVENT, load);
    return () => window.removeEventListener(STATUS_EVENT, load);
  }, []);
  if (!status) return null;
  return (
    <a className={`status ${status.open ? 'open' : 'closed'}`} href="#/appsetting" title="AppSetting">
      <strong>{status.open ? t('app.open') : t('app.closed')}</strong>
      <span>{status.banner}</span>
    </a>
  );
}

export function App() {
  const { t, locale, setLocale } = useI18n();
  const route = useHashRoute();
  const [user, setUser] = useState<User | null>(null);
  const [env, setEnv] = useState<string>('');
  const [navOpen, setNavOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const visited = useVisited();

  useEffect(() => {
    if (menuRef.current && !menuRef.current.hasChildNodes()) menuRef.current.appendChild(AccountMenuBar(authApi));
  }, []);
  useEffect(() => onAuthChange(authApi, (u) => setUser(u)), []);
  useEffect(() => {
    observeApi.environment().then((e) => setEnv(e.deployment)).catch(() => setEnv('?'));
  }, []);
  useEffect(() => {
    setNavOpen(false);
  }, [route]);

  const Page = PAGES[route as BlockId] ?? Overview;

  return (
    <UserContext.Provider value={user}>
      <header className="topbar">
        <button className="nav-toggle" onClick={() => setNavOpen((o) => !o)} aria-label={t('app.menu')}><Menu size={20} aria-hidden /></button>
        <a href="#/" className="brand">
          <Coffee size={20} aria-hidden /> <span className="brand-text">{t('app.title')}</span>
        </a>
        <StatusBanner />
        <div className="topbar-right">
          {env && <span className="env-badge">{t('app.env', { env })}</span>}
          <label className="lang">
            <Languages size={16} aria-hidden />
            <span className="sr-only">{t('app.language')}</span>
            <select value={locale} onChange={(e) => setLocale(e.target.value as Locale)} aria-label={t('app.language')}>
              {Object.entries(LOCALES).map(([code, { label }]) => (
                <option key={code} value={code}>{label}</option>
              ))}
            </select>
          </label>
          <div ref={menuRef} className="account" />
        </div>
      </header>

      <div className="layout">
        <nav className={`sidebar ${navOpen ? 'open' : ''}`}>
          <a href="#/" className={`nav-item ${route === 'overview' ? 'active' : ''}`}><House size={16} aria-hidden /> {t('common.overview')}</a>
          {CHAPTERS.map((ch) => (
            <div key={ch.id} className="nav-group">
              <div className="nav-cat">{t('story.chapter', { n: ch.id, title: t(`ch.${ch.id}` as MessageKey) })}</div>
              {ch.blocks.map((id) => {
                const Icon = blockById(id)!.icon;
                const seen = visited.includes(id);
                return (
                  <a key={id} href={`#/${id}`} className={`nav-item ${route === id ? 'active' : ''} ${seen ? 'seen' : ''}`} aria-current={route === id ? 'page' : undefined}>
                    <span className="nav-num">{STORY.indexOf(id) + 1}</span>
                    <Icon size={16} aria-hidden /> <span className="grow">{blockLabel(id)}</span>
                    {seen && <Check size={14} className="nav-seen" aria-label={t('story.seen')} />}
                  </a>
                );
              })}
            </div>
          ))}
        </nav>
        <main className="content">
          <Page />
        </main>
      </div>
    </UserContext.Provider>
  );
}
