import { ArrowLeft, ArrowRight, CircleCheck, CircleUser, FlaskConical, Info, Link2, List, TriangleAlert, X } from 'lucide-react';
import { cloneElement, createContext, useCallback, useContext, useEffect, useId, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import { ApiError } from 'aws-cdk-blocks/client';
import { Authenticator, authOverrides, getAuthStateSnapshot, submitAuthAction, subscribeAuthState, type AuthUserOf } from 'aws-cdk-blocks/ui';
import { authApi, authDemoApi } from 'cdk-blocks';
import { LINKS, STORY, blockById, chapterOf, type BlockId } from './catalog';
import { useI18n, type MessageKey } from './i18n';

/** The café status (AppSetting) changes on its page; the header listens for this event. */
export const STATUS_EVENT = 'cafe-status-changed';

export type User = AuthUserOf<typeof authApi>;
export const UserContext = createContext<User | null>(null);
export const useUser = () => useContext(UserContext);

// ─── The story: which pages the visitor has seen ─────────────────────────────

const VISITED_KEY = 'blocks-cafe.visited';
const VISITED_EVENT = 'cafe-visited-changed';

function readVisited(): BlockId[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(VISITED_KEY) ?? '[]');
    return Array.isArray(value) ? value.filter((id): id is BlockId => STORY.includes(id as BlockId)) : [];
  } catch {
    return [];
  }
}

export function markVisited(id: BlockId) {
  const seen = readVisited();
  if (seen.includes(id)) return;
  localStorage.setItem(VISITED_KEY, JSON.stringify([...seen, id]));
  window.dispatchEvent(new Event(VISITED_EVENT));
}

/** Forgets every page seen, so the story starts over (the overview's "Start over"). */
export function clearVisited() {
  localStorage.removeItem(VISITED_KEY);
  window.dispatchEvent(new Event(VISITED_EVENT));
}

/** The pages seen so far, kept in localStorage so the sidebar can tick them. */
export function useVisited(): BlockId[] {
  const [seen, setSeen] = useState(readVisited);
  useEffect(() => {
    const update = () => setSeen(readVisited());
    window.addEventListener(VISITED_EVENT, update);
    window.addEventListener('storage', update);
    return () => {
      window.removeEventListener(VISITED_EVENT, update);
      window.removeEventListener('storage', update);
    };
  }, []);
  return seen;
}

/** The name shown for a block in the sidebar, the overview and links. */
export const blockLabel = (id: BlockId) => (id === 'core' ? 'Core' : blockById(id)!.className);

/** "6. Database" style link to another page of the story. */
export function BlockLink({ id }: { id: BlockId }) {
  const Icon = blockById(id)!.icon;
  return (
    <a href={`#/${id}`} className="block-link">
      <Icon size={14} aria-hidden /> {STORY.indexOf(id) + 1}. {blockLabel(id)}
    </a>
  );
}

/** Turns any thrown value into a readable message (name + status for ApiError). */
export function errorText(e: unknown): string {
  if (e instanceof ApiError) return `${e.name} (${e.status}): ${e.message}`;
  if (e instanceof Error) return e.message;
  return String(e);
}

/** Runs async actions and tracks busy / error state. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    setBusy(true);
    setError(null);
    try {
      return await fn();
    } catch (e) {
      setError(errorText(e));
      return undefined;
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, run, setError };
}

/** Loads data on mount (and when deps change); exposes reload(). */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    try {
      setData(await fn());
      setError(null);
    } catch (e) {
      setError(errorText(e));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { data, error, reload, setData };
}

/** Order ids are UUIDs; people see the first 8 characters, as on the order board. */
export const shortId = (id: string) => id.slice(0, 8);

export function ErrorLine({ error }: { error: string | null | undefined }) {
  if (!error) return null;
  return <p className="error" role="alert"><TriangleAlert size={16} aria-hidden /> {error}</p>;
}

export function Json({ value }: { value: unknown }) {
  return <pre className="json">{JSON.stringify(value, null, 2)}</pre>;
}

export function Card({ title, children, aside }: { title?: ReactNode; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="card">
      {(title || aside) && (
        <div className="card-head">
          {title && <h3>{title}</h3>}
          {aside}
        </div>
      )}
      {children}
    </section>
  );
}

type SignInView = 'signIn' | 'signUp' | 'reset';
/** The views of SignInBox, and the Authenticator actions each one hides. */
const HIDDEN_IN: Record<SignInView, ('signIn' | 'signUp' | 'resetPassword')[]> = {
  signIn: ['signUp', 'resetPassword'],
  signUp: ['signIn', 'resetPassword'],
  reset: ['signIn', 'signUp'],
};

const subscribeAuth = (onChange: () => void) => subscribeAuthState(authApi, onChange);
const authSnapshot = () => getAuthStateSnapshot(authApi);

/**
 * Mounts the framework's sign-in / sign-up component (it returns a DOM node), one form at a time
 * like the Amazon Cognito managed login page: sign in first, with links to create an account or
 * reset the password. Both are Depth 1 of CUSTOMIZING-AUTH-UI.md: hideActions hides the other
 * views' forms, and authOverrides puts the copy in the current language. The flow is unchanged:
 * the code step and the new-password step follow as the state machine sends them.
 */
export function SignInBox() {
  const ref = useRef<HTMLDivElement>(null);
  const { t } = useI18n(); // t changes with the language, so the form is rebuilt in the new one
  const [view, setView] = useState<SignInView>('signIn');
  // The shared auth state (the Auth docs' useSyncExternalStore recipe): the links show only while
  // signed out, not during the code or new-password steps.
  const state = useSyncExternalStore(subscribeAuth, authSnapshot, () => null)?.state;
  const previous = useRef(state);
  useEffect(() => {
    // A finished password reset ends signed out: back to the sign-in form, to use the new password.
    if (previous.current === 'confirmingPasswordReset' && state === 'signedOut') setView('signIn');
    previous.current = state;
  }, [state]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const email = { label: t('signin.email'), placeholder: t('signin.email') };
    const password = { label: t('signin.password'), placeholder: t('signin.password') };
    const code = { label: t('signin.code'), placeholder: t('signin.code') };
    const title = { signIn: t('signin.titleSignIn'), signUp: t('signin.titleSignUp'), reset: t('signin.titleReset') }[view];
    const node = Authenticator(
      authApi,
      authOverrides({
        hideActions: HIDDEN_IN[view],
        headings: {
          signedOut: title,
          confirmingSignUp: t('signin.confirmingSignUp'),
          confirmingPasswordReset: t('signin.confirmingPasswordReset'),
        },
        actions: {
          signIn: { submitLabel: t('signin.signInSubmit'), fields: { username: email, password } },
          signUp: { submitLabel: t('signin.signUpSubmit'), fields: { username: email, password } },
          resetPassword: { submitLabel: t('signin.resetPasswordSubmit'), fields: { username: email } },
          confirmSignUp: { submitLabel: t('signin.confirmSignUpSubmit'), fields: { username: email, code } },
          resendSignUpCode: { submitLabel: t('signin.resendSignUpCodeSubmit') }, // its email field is hidden (already known)
          confirmResetPassword: {
            submitLabel: t('signin.confirmResetPasswordSubmit'),
            fields: {
              username: email,
              code,
              newPassword: { label: t('signin.newPassword'), placeholder: t('signin.newPassword') },
            },
          },
        },
      }),
    );
    el.appendChild(node);
    return () => node.remove();
  }, [t, view]);

  const link = (to: SignInView, label: string) => (
    <button type="button" className="link-button" data-testid={`signin-to-${to}`} onClick={() => setView(to)}>{label}</button>
  );
  return (
    <div className="signin-box">
      <div ref={ref} />
      {state === 'signedOut' && (
        <div className="signin-links">
          {view === 'signIn' ? (
            <>
              <p>{link('reset', t('signin.toReset'))}</p>
              <hr />
              <p>{t('signin.newUser')} {link('signUp', t('signin.toSignUp'))}</p>
            </>
          ) : (
            <p>{link('signIn', t('signin.toSignIn'))}</p>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * The account menu in the header: the user and a sign-out button, or a button that opens the
 * sign-in form in a dialog. The ready-made AccountMenuBar takes no options (its labels are English
 * and it puts an emoji before the name), so this is built from the pieces the Auth docs give for a
 * custom UI: the user from onAuthChange (passed in) and sign-out through submitAuthAction, which
 * notifies every component and tab. The dialog closes itself once the user is signed in.
 */
export function AccountMenu({ user }: { user: User | null }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);
  useEffect(() => {
    if (user) setOpen(false);
  }, [user]);

  if (user) {
    const signOut = async () => {
      setBusy(true);
      try {
        await submitAuthAction(authApi, { action: 'signOut' });
      } finally {
        setBusy(false);
      }
    };
    return (
      <div className="account" data-testid="account-menu">
        <span className="account-user" data-testid="account-menu-username">
          <CircleUser size={16} aria-hidden /> {user.displayName ?? user.username}
        </span>
        <button className="account-signout" data-testid="account-menu-signout" disabled={busy} onClick={signOut}>{t('signin.signOut')}</button>
      </div>
    );
  }
  return (
    <div className="account" data-testid="account-menu">
      <button className="account-signin" data-testid="account-menu-signin" onClick={() => setOpen(true)}>{t('signin.open')}</button>
      {open && (
        // The form is mounted only while the dialog is open, so a page never has two sign-in forms.
        <dialog
          ref={dialog}
          className="signin-dialog"
          data-testid="account-menu-modal"
          aria-label={t('signin.open')}
          onClose={() => setOpen(false)}
          onClick={(e) => e.target === e.currentTarget && dialog.current?.close()} // a click on the backdrop
        >
          <button className="ghost dialog-close" data-testid="account-menu-modal-close" aria-label={t('signin.close')} onClick={() => dialog.current?.close()}>
            <X size={18} aria-hidden />
          </button>
          <SignInBox />
        </dialog>
      )}
    </div>
  );
}

/** Shows children only to signed-in users; otherwise a sign-in form. */
export function RequireUser({ children }: { children: ReactNode }) {
  const user = useUser();
  const { t } = useI18n();
  if (user) return <>{children}</>;
  return (
    <div className="notice">
      <p>{t('common.signInRequired')}</p>
      <p className="muted small">{t('common.codeHint')}</p>
      <SignInBox />
    </div>
  );
}

/**
 * Whether the signed-in user is in the "staff" group (undefined while loading).
 * Groups can change during the session (becomeStaff), so it asks the server, not the cached user.
 */
export function useIsStaff(): boolean | undefined {
  const user = useUser();
  return useLoad(() => (user ? authDemoApi.isStaff() : Promise.resolve(false)), [user]).data;
}

/**
 * Shows its children to members of the "staff" group. A signed-out visitor sees the sign-in
 * form; a signed-in user outside the group sees why, with a link to the Auth page.
 * The backend enforces the same rule (auth.protect with role 'staff'); this only explains it.
 */
export function RequireStaff({ children }: { children: ReactNode }) {
  const user = useUser();
  const { t } = useI18n();
  const staff = useIsStaff();
  if (!user) return <RequireUser>{children}</RequireUser>;
  if (staff === undefined) return null;
  if (staff) return <>{children}</>;
  return (
    <div className="notice" data-testid="staff-required">
      <p><Info size={16} aria-hidden /> {t('common.staffRequired')}</p>
      <p><BlockLink id="auth" /></p>
    </div>
  );
}

/** The common frame of every block page: what it is, its role in the café, local vs AWS, demo, code. */
export function BlockPage({ id, children }: { id: BlockId; children: ReactNode }) {
  const { t } = useI18n();
  const info = blockById(id)!;
  const k = (suffix: string) => `${id}.${suffix}` as MessageKey;
  const step = STORY.indexOf(id);
  const chapter = chapterOf(id);
  const prev = STORY[step - 1];
  const next = STORY[step + 1];
  const links = LINKS[id];
  useEffect(() => markVisited(id), [id]);
  return (
    <article className="block-page">
      <p className="story-step" data-testid="story-step">
        <span>{t('story.chapter', { n: chapter.id, title: t(`ch.${chapter.id}` as MessageKey) })}</span>
        <span className="muted">{t('story.step', { n: step + 1, total: STORY.length })}</span>
      </p>
      {chapter.blocks[0] === id && <p className="chapter-intro" data-testid="chapter-intro">{t(`ch.${chapter.id}.intro` as MessageKey)}</p>}
      <header className="block-head">
        <span className="block-icon" aria-hidden><info.icon size={32} strokeWidth={1.75} /></span>
        <div>
          <h1>{info.className}</h1>
          <p className="muted">{t(k('what'))}</p>
        </div>
      </header>

      <div className="problem">
        <div className="problem-row" data-testid="story-problem">
          <Info size={20} className="problem-icon" aria-hidden />
          <p><strong>{t('story.problem')}</strong> {t(k('problem'))}</p>
        </div>
        <div className="problem-row solution" data-testid="story-solution">
          <CircleCheck size={20} className="problem-icon" aria-hidden />
          <p><strong>{t('story.solution')}</strong> {t(k('solve'))}</p>
        </div>
      </div>

      <dl className="facts">
        <div><dt>{t('common.inCafe')}</dt><dd>{t(k('cafe'))}</dd></div>
        <div><dt>{t('common.locally')}</dt><dd>{t(k('local'))}</dd></div>
        <div><dt>{t('common.onAws')}</dt><dd>{info.aws}</dd></div>
        <div><dt>{t('common.package')}</dt><dd><code>{info.pkg}</code></dd></div>
      </dl>

      <h3 className="section-title"><FlaskConical size={20} aria-hidden /> {t('common.tryIt')}</h3>
      <div className="demo">{children}</div>

      {links.length > 0 && (
        <section className="links" data-testid="story-links">
          <h3 className="section-title"><Link2 size={20} aria-hidden /> {t('story.links')}</h3>
          <ul>
            {links.map((l) => (
              <li key={l.key}>
                <span>{t(`link.${l.key}` as MessageKey)}</span>
                {l.to.length > 0 && <span className="link-targets">{l.to.map((to) => <BlockLink key={to} id={to} />)}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      <details className="code" open>
        <summary>{t('common.code')}</summary>
        <pre><code>{info.code}</code></pre>
      </details>

      <nav className="story-nav" aria-label={t('story.navLabel')}>
        {prev ? (
          <a href={`#/${prev}`} className="button" rel="prev"><ArrowLeft size={16} aria-hidden /> {t('story.prev')}: {step}. {blockLabel(prev)}</a>
        ) : <a href="#/" className="button"><List size={16} aria-hidden /> {t('story.toc')}</a>}
        {next ? (
          <a href={`#/${next}`} className="button primary" rel="next">{t('story.next')}: {step + 2}. {blockLabel(next)} <ArrowRight size={16} aria-hidden /></a>
        ) : <a href="#/" className="button primary"><List size={16} aria-hidden /> {t('story.toc')}</a>}
      </nav>
    </article>
  );
}

export const fmtTime = (ms: number | string, locale: string) =>
  new Date(ms).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', second: '2-digit' });

/**
 * Explains what a button does. Shown on hover and on keyboard focus, and read by screen
 * readers through aria-describedby. When it appears it moves itself back inside the window:
 * sideways near an edge, and below the button when there is no room above.
 */
export function Tip({ text, align, children }: { text: string; align?: 'end'; children: ReactElement<{ 'aria-describedby'?: string }> }) {
  const id = useId();
  const tipRef = useRef<HTMLSpanElement>(null);
  const [hidden, setHidden] = useState(false);
  const [place, setPlace] = useState<{ shift: number; below: boolean }>({ shift: 0, below: false });

  const fit = () => {
    setHidden(false);
    const el = tipRef.current;
    if (!el) return;
    // Measure where it would sit with no adjustment, then shift by the overflow.
    el.style.setProperty('--tip-shift', '0px');
    const r = el.getBoundingClientRect();
    const margin = 8;
    let shift = 0;
    if (r.right > window.innerWidth - margin) shift = window.innerWidth - margin - r.right;
    if (r.left + shift < margin) shift = margin - r.left;
    el.style.removeProperty('--tip-shift');
    setPlace({ shift: Math.round(shift), below: r.top < margin });
  };

  return (
    <span
      className={`tip${align === 'end' ? ' tip-end' : ''}${place.below ? ' tip-below' : ''}${hidden ? ' tip-hidden' : ''}`}
      style={{ '--tip-shift': `${place.shift}px` } as CSSProperties}
      onPointerEnter={fit}
      onFocus={fit}
      onKeyDown={(e) => { if (e.key === 'Escape') setHidden(true); }}
    >
      {cloneElement(children, { 'aria-describedby': id })}
      <span ref={tipRef} role="tooltip" id={id} className="tip-text">{text}</span>
    </span>
  );
}
