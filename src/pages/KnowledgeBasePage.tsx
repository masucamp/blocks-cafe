import { useState } from 'react';
import { kbApi } from 'cdk-blocks';
import { BlockPage, Card, ErrorLine, useAction, Tip } from '../components';
import { useI18n } from '../i18n';

type Hit = Awaited<ReturnType<typeof kbApi.search>>[number];

export function KnowledgeBasePage() {
  const { t, locale } = useI18n();
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<Hit[] | null>(null);
  const { busy, error, run } = useAction();

  const search = async (q: string) => {
    setQuery(q);
    const r = await run(() => kbApi.search(q, locale));
    if (r) setHits(r);
  };

  return (
    <BlockPage id="knowledgebase">
      <Card title="retrieve(query, { filter: { folder } })">
        <form className="form-row" onSubmit={(e) => { e.preventDefault(); void search(query); }}>
          <input className="grow" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('kb.placeholder')} />
          <Tip text={t('tip.kbSearch')} align="end"><button className="primary" disabled={busy || !query.trim()}>{t('kb.search')}</button></Tip>
        </form>
        <div className="chips">
          {(['kb.q1', 'kb.q2', 'kb.q3'] as const).map((k) => (
            <Tip key={k} text={t('tip.kbSearch')}><button className="chip" onClick={() => search(t(k))}>{t(k)}</button></Tip>
          ))}
        </div>
        <p className="muted small">{t('kb.folderNote', { folder: locale === 'ja' ? 'ja' : 'en' })}</p>
        <ErrorLine error={error} />
        {hits?.length === 0 && <p className="muted">{t('common.empty')}</p>}
        <ol className="hits">
          {hits?.map((h, i) => (
            <li key={i}>
              <div className="hit-meta">
                <span className="score" style={{ ['--w' as string]: `${Math.round(h.score * 100)}%` }}>{t('kb.score')} {h.score.toFixed(2)}</span>
                <code className="small">{h.source}</code>
              </div>
              <p>{h.text}</p>
            </li>
          ))}
        </ol>
      </Card>
    </BlockPage>
  );
}
