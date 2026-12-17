import { CircleCheck, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { authDemoApi } from 'cdk-blocks';
import { BlockPage, Card, Json, SignInBox, errorText, useLoad, useUser, Tip } from '../components';
import { useI18n, type MessageKey } from '../i18n';

export function AuthPage() {
  const { t } = useI18n();
  const user = useUser();
  const [results, setResults] = useState<Record<string, { ok: boolean; value: unknown }>>({});
  // Groups are read live on the server (requireRole does the same), so they update right after joining.
  const me = useLoad(() => authDemoApi.whoAmI(), [user]);

  const call = async (key: string, fn: () => Promise<unknown>) => {
    try {
      const value = await fn();
      setResults((r) => ({ ...r, [key]: { ok: true, value } }));
    } catch (e) {
      setResults((r) => ({ ...r, [key]: { ok: false, value: errorText(e) } }));
    }
  };

  const rows: { key: string; label: string; tip: MessageKey; fn: () => Promise<unknown> }[] = [
    { key: 'whoAmI', label: `${t('auth.public')} — whoAmI()`, tip: 'tip.authWhoAmI', fn: () => authDemoApi.whoAmI() },
    { key: 'memberSecret', label: `${t('auth.member')} — memberSecret()`, tip: 'tip.authMember', fn: () => authDemoApi.memberSecret() },
    { key: 'staffOnly', label: `${t('auth.staff')} — staffOnly()`, tip: 'tip.authStaff', fn: () => authDemoApi.staffOnly() },
  ];

  return (
    <BlockPage id="auth">
      <div className="two-col">
        <Card title={t('auth.current')}>
          {user ? (
            <>
              <p><strong>{user.displayName ?? user.username}</strong></p>
              <p className="muted small">{t('auth.groups')}: {me.data?.groups.length ? me.data.groups.join(', ') : '—'}</p>
              <Tip text={t('tip.authBecomeStaff')}><button onClick={async () => { await call('becomeStaff', () => authDemoApi.becomeStaff()); await me.reload(); }}>{t('auth.becomeStaff')}</button></Tip>
              {results.becomeStaff && (
                <p className={results.becomeStaff.ok ? 'success' : 'error'}>{results.becomeStaff.ok ? <CircleCheck size={16} aria-label="OK" /> : <><TriangleAlert size={16} aria-hidden /> {String(results.becomeStaff.value)}</>}</p>
              )}
            </>
          ) : (
            <>
              <p className="muted">{t('auth.signedOut')}</p>
              <p className="muted small">{t('common.codeHint')}</p>
              <SignInBox />
            </>
          )}
        </Card>
        <Card title="requireAuth / requireRole">
          {rows.map((r) => (
            <div key={r.key} className="call-row">
              <Tip text={t(r.tip)}><button onClick={() => call(r.key, r.fn)}>{r.label}</button></Tip>
              {results[r.key] && (
                results[r.key].ok
                  ? <Json value={results[r.key].value} />
                  : <p className="error"><TriangleAlert size={16} aria-hidden /> {String(results[r.key].value)}</p>
              )}
            </div>
          ))}
        </Card>
      </div>
    </BlockPage>
  );
}
