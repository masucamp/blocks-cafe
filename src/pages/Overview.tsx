import { ArrowRight, Check, Coffee, RotateCcw, Store } from 'lucide-react';
import { useRef } from 'react';
import { CHAPTERS, STORY, blockById } from '../catalog';
import { Tip, blockLabel, clearVisited, useVisited } from '../components';
import { useI18n, type MessageKey } from '../i18n';

export function Overview() {
  const { t } = useI18n();
  const visited = useVisited();
  const resume = STORY.find((id) => !visited.includes(id)) ?? STORY[0];
  const startRef = useRef<HTMLAnchorElement>(null);
  return (
    <article className="overview">
      <h1><Coffee size={28} aria-hidden /> {t('app.title')}</h1>
      <p className="lead">{t('app.subtitle')}</p>

      <section className="prologue" data-testid="prologue">
        <span className="prologue-icon" aria-hidden><Store size={30} strokeWidth={1.75} /></span>
        <div>
          <h2>{t('overview.roleTitle')}</h2>
          <p>{t('overview.role1')}</p>
          <p>{t('overview.role2')}</p>
          <p className="prologue-start">
            <a href={`#/${resume}`} className="button primary" data-testid="story-start" ref={startRef}>
              {visited.length === 0 ? t('overview.begin') : t('overview.resume')}: {STORY.indexOf(resume) + 1}. {blockLabel(resume)} <ArrowRight size={16} aria-hidden />
            </a>
            {visited.length > 0 && (
              <Tip text={t('tip.startOver')}>
                <button
                  type="button"
                  data-testid="story-start-over"
                  onClick={() => {
                    // The button goes away with the ticks; keep the focus on Start.
                    clearVisited();
                    startRef.current?.focus();
                  }}
                >
                  <RotateCcw size={16} aria-hidden /> {t('overview.startOver')}
                </button>
              </Tip>
            )}
          </p>
          <p className="muted small">{t('overview.roleNote')}</p>
        </div>
      </section>

      <div className="two-col">
        <section className="card">
          <h3>{t('overview.whatBlock')}</h3>
          <p>{t('overview.whatBlockBody')}</p>
          <pre className="diagram">{`new KVStore(scope, 'menu')
   ├─ npm run dev  →  local JSON file   (mock)
   ├─ cdk deploy   →  DynamoDB table    (CDK construct)
   └─ on AWS       →  DynamoDB calls    (AWS SDK)`}</pre>
        </section>
        <section className="card">
          <h3>{t('overview.flow')}</h3>
          <p>{t('overview.flowBody')}</p>
          <pre className="diagram">{`// cdk-blocks/index.ts
export const kvApi = new ApiNamespace(
  scope, 'kvApi', () => ({
    async listMenu() { ... },
  }));

// src/pages/KVStorePage.tsx
import { kvApi } from 'cdk-blocks';
// typed: Promise<MenuItem[]>
const menu = await kvApi.listMenu();`}</pre>
        </section>
      </div>

      <h2>{t('overview.allBlocks')}</h2>
      <p className="muted">{t('overview.start')}</p>
      {CHAPTERS.map((ch) => (
        <section key={ch.id} className="ov-group">
          <h3>{t('story.chapter', { n: ch.id, title: t(`ch.${ch.id}` as MessageKey) })}</h3>
          <p className="chapter-intro">{t(`ch.${ch.id}.intro` as MessageKey)}</p>
          <ol className="ov-cards" start={STORY.indexOf(ch.blocks[0]) + 1}>
            {ch.blocks.map((id) => {
              const b = blockById(id)!;
              return (
                <li key={id}>
                  <a href={`#/${id}`} className={`ov-card ${visited.includes(id) ? 'seen' : ''}`}>
                    <span className="ov-top">
                      <span className="ov-num">{STORY.indexOf(id) + 1}</span>
                      <span className="ov-icon"><b.icon size={22} aria-hidden /></span>
                      <strong className="grow">{blockLabel(id)}</strong>
                      {visited.includes(id) && <Check size={16} className="nav-seen" aria-label={t('story.seen')} />}
                    </span>
                    <span className="small">{t(`${id}.problem` as MessageKey)}</span>
                    <span className="muted small">{b.aws}</span>
                  </a>
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </article>
  );
}
