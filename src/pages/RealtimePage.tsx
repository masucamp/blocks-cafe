import { Circle, Coffee, Megaphone, Receipt } from 'lucide-react';
import { useEffect, useState } from 'react';
import { realtimeApi } from 'cdk-blocks';
import { BlockPage, Card, ErrorLine, fmtTime, RequireUser, Tip, useAction } from '../components';
import { useI18n } from '../i18n';

type BoardMessage = { kind: 'order' | 'brew' | 'announce'; text: string; at: number };
const ICON = { order: Receipt, brew: Coffee, announce: Megaphone } as const;

/** Newest first, without the same message twice (history and live can overlap). */
const merge = (a: BoardMessage[], b: BoardMessage[]) => {
  const seen = new Set<string>();
  return [...a, ...b]
    .filter((m) => { const k = `${m.at}|${m.kind}|${m.text}`; return seen.has(k) ? false : (seen.add(k), true); })
    .sort((x, y) => y.at - x.at)
    .slice(0, 30);
};

export function RealtimePage() {
  const { t, locale } = useI18n();
  const [connected, setConnected] = useState(false);
  const [messages, setMessages] = useState<BoardMessage[]>([]);
  const [text, setText] = useState('');
  const { busy, error, run } = useAction();

  useEffect(() => {
    let stop = () => {};
    let cancelled = false;
    (async () => {
      // Messages sent before this page opened come from the history (a KVStore on the server).
      const history = await realtimeApi.recentBoard().catch(() => [] as BoardMessage[]);
      if (cancelled) return;
      setMessages((live) => merge(live, history));
      // The server hands out a channel handle; the browser subscribes over WebSocket.
      const channel = await realtimeApi.subscribeBoard();
      if (cancelled) return;
      const sub = channel.subscribe({
        onMessage: (m) => setMessages((all) => merge([m], all)),
        onDisconnect: () => setConnected(false),
        onReconnect: () => setConnected(true),
      });
      stop = () => sub.unsubscribe();
      await sub.established;
      if (!cancelled) setConnected(true);
    })().catch(() => setConnected(false));
    return () => {
      cancelled = true;
      stop();
    };
  }, []);

  const send = async () => {
    const ok = await run(() => realtimeApi.announce(text));
    if (ok) setText('');
  };

  const kindLabel = { order: t('rt.order'), brew: t('rt.brew'), announce: t('rt.announceKind') };

  return (
    <BlockPage id="realtime">
      <Card title="publish() → channel.subscribe()" aside={
        <span className={`pill ${connected ? 'ok' : ''}`}>{connected ? <><Circle size={10} fill="currentColor" aria-hidden /> {t('rt.connected')}</> : <><Circle size={10} aria-hidden /> {t('rt.connecting')}</>}</span>
      }>
        <RequireUser>
          <form className="form-row" onSubmit={(e) => { e.preventDefault(); void send(); }}>
            <input className="grow" value={text} onChange={(e) => setText(e.target.value)} placeholder={t('rt.placeholder')} maxLength={120} />
            <Tip text={t('tip.rtAnnounce')} align="end"><button className="primary" disabled={busy || !text.trim()}><Megaphone size={16} aria-hidden /> {t('rt.announce')}</button></Tip>
          </form>
        </RequireUser>
        <ErrorLine error={error} />
        <p className="muted small">{t('rt.hint')}</p>
        <ul className="board">
          {messages.length === 0 && <li className="muted">{t('common.empty')}</li>}
          {messages.map((m, i) => (
            <li key={`${m.at}-${i}`} className={`board-msg ${m.kind}`}>
              <span>{(() => { const Icon = ICON[m.kind]; return <Icon size={16} aria-hidden />; })()}</span>
              <span className="muted small">{fmtTime(m.at, locale)}</span>
              <span className="tag">{kindLabel[m.kind]}</span>
              <span className="grow">{m.text}</span>
            </li>
          ))}
        </ul>
      </Card>
    </BlockPage>
  );
}
