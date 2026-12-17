import { Mail } from 'lucide-react';
import { useState } from 'react';
import { emailApi } from 'cdk-blocks';
import { BlockPage, Card, ErrorLine, RequireUser, fmtTime, useAction, useLoad, Tip } from '../components';
import { useI18n } from '../i18n';

function Outbox() {
  const { t, locale } = useI18n();
  const outbox = useLoad(() => emailApi.myOutbox());
  const [last, setLast] = useState<{ to: string; subject: string; body: string } | null>(null);
  const { busy, error, run } = useAction();

  const send = async () => {
    const r = await run(() => emailApi.sendReceipt());
    if (r) {
      setLast(r);
      await outbox.reload();
    }
  };

  return (
    <>
      <Tip text={t('tip.mailSend')}><button className="primary" disabled={busy} onClick={send}><Mail size={16} aria-hidden /> {t('mail.send')}</button></Tip>
      <ErrorLine error={error} />
      {last && (
        <div className="mail-preview">
          <div><span className="muted">{t('mail.to')}:</span> {last.to}</div>
          <div><strong>{last.subject}</strong></div>
          <pre>{last.body}</pre>
        </div>
      )}
      <h4>{t('mail.outbox')}</h4>
      {outbox.data?.length === 0 && <p className="muted">{t('common.empty')}</p>}
      <table>
        <tbody>
          {outbox.data?.map((m) => (
            <tr key={m.messageId}>
              <td className="muted small">{fmtTime(m.sentAt, locale)}</td>
              <td>{m.subject}</td>
              <td className="muted small">{m.to}</td>
              <td><code className="small">{m.messageId.slice(0, 12)}</code></td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

export function EmailPage() {
  return (
    <BlockPage id="email">
      <Card title="mailer.send({ to, subject, body, html })">
        <RequireUser>
          <Outbox />
        </RequireUser>
      </Card>
    </BlockPage>
  );
}
