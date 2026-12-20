import { useState, type FormEvent, type MouseEvent } from 'react';
import {
  AuthError,
  signIn,
  signInDemoWorkspace,
  signUp,
  type UserSession,
} from '../../lib/auth/authService';
import { SCENARIO_PRESETS } from '../../data/presets';
import { ThemeButton } from '../layout/HeaderBar';
import { Icon } from '../layout/Icon';
import { moveHorizontalTabFocus } from '../layout/horizontalTabs';
import type { ThemeMode } from '../../lib/theme';

interface AuthScreenProps {
  theme: ThemeMode;
  onToggleTheme: () => void;
  onAuthenticated: (session: UserSession, pointerDemo?: boolean) => void;
}

const INPUT_CLASS =
  'w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30';

export function AuthScreen({ theme, onToggleTheme, onAuthenticated }: AuthScreenProps) {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const switchMode = (next: 'signin' | 'signup'): void => {
    setMode(next);
    setErrorMsg(null);
  };

  const handleSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setErrorMsg(null);
    setBusy(true);
    try {
      const session =
        mode === 'signup'
          ? await signUp({ name, email, password })
          : await signIn({ email, password });
      onAuthenticated(session);
    } catch (err) {
      if (err instanceof AuthError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Authentication failed.');
      }
    } finally {
      setBusy(false);
    }
  };

  const preset = SCENARIO_PRESETS[0]!.scenario;
  const handleDemo = (event: MouseEvent<HTMLButtonElement>): void => {
    setErrorMsg(null);
    onAuthenticated(signInDemoWorkspace(), event.detail > 0);
  };

  return (
    <div className="cm-app cm-auth">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-blue-600 focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:text-white"
      >
        Skip to main content
      </a>

      <div className="cm-auth-toolbar"><ThemeButton theme={theme} onToggleTheme={onToggleTheme} /></div>
      <main id="main-content" tabIndex={-1} className="cm-auth-grid">
        <section className="cm-auth-intro">
          <div className="cm-auth-brand"><span className="cm-mark"><Icon name="brand" /></span> Crisis Manager</div>
          <h1>Keep the festival running when plans change.</h1>
          <p>{preset.totalAttendees?.toLocaleString('en-IN')} attendees · {preset.volunteers.length} volunteers · {preset.venues.length} venues · {preset.events.length} events</p>
          <div className="cm-auth-demo">
            <button type="button" className="cm-control cm-primary" onClick={handleDemo}>Open local demo <Icon name="next" /></button>
            <p>No account needed · Uses this device</p>
          </div>
        </section>
        <div className="cm-surface cm-panel cm-auth-form space-y-5">
          <div
            role="tablist"
            aria-label="Authentication mode"
            onKeyDown={moveHorizontalTabFocus}
            className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 dark:bg-slate-800/80 p-1"
          >
            <button
              id="auth-tab-signin"
              type="button"
              role="tab"
              aria-selected={mode === 'signin'}
              tabIndex={mode === 'signin' ? 0 : -1}
              aria-controls="auth-panel-form"
              onClick={() => switchMode('signin')}
              className={
                mode === 'signin'
                  ? 'rounded-lg bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-900 dark:text-slate-50 shadow-xs'
                  : 'rounded-lg px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
              }
            >
              Sign In
            </button>
            <button
              id="auth-tab-signup"
              type="button"
              role="tab"
              aria-selected={mode === 'signup'}
              tabIndex={mode === 'signup' ? 0 : -1}
              aria-controls="auth-panel-form"
              onClick={() => switchMode('signup')}
              className={
                mode === 'signup'
                  ? 'rounded-lg bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-900 dark:text-slate-50 shadow-xs'
                  : 'rounded-lg px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
              }
            >
              Create Account
            </button>
          </div>

          <div
            id="auth-panel-form"
            role="tabpanel"
            aria-labelledby={mode === 'signin' ? 'auth-tab-signin' : 'auth-tab-signup'}
          >
            <form
              onSubmit={(e) => {
                void handleSubmit(e);
              }}
              className="space-y-3.5"
            >
              {mode === 'signup' ? (
                <div>
                  <label
                    htmlFor="auth-full-name"
                    className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1"
                  >
                    Full Name
                  </label>
                  <input
                    id="auth-full-name"
                    type="text"
                    autoComplete="name"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Priya Sharma"
                    className={INPUT_CLASS}
                  />
                </div>
              ) : null}

              <div>
                <label
                  htmlFor="auth-email"
                  className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1"
                >
                  Email Address
                </label>
                <input
                  id="auth-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="organizer@college.edu"
                  className={INPUT_CLASS}
                />
              </div>

              <div>
                <label
                  htmlFor="auth-password"
                  className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1"
                >
                  Password (min 8 chars)
                </label>
                <input
                  id="auth-password"
                  type="password"
                  autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                  required
                  minLength={8}
                  maxLength={128}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={INPUT_CLASS}
                />
              </div>

              {errorMsg ? (
                <div
                  role="alert"
                  className="rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 p-2.5 text-xs text-rose-900 dark:text-rose-200"
                >
                  {errorMsg}
                </div>
              ) : null}

              <button
                type="submit"
                disabled={busy}
                className="cm-control cm-primary w-full"
              >
                {busy
                  ? 'Verifying...'
                  : mode === 'signup'
                    ? 'Create Account'
                    : 'Sign In'}
              </button>
            </form>
          </div>

        </div>
      </main>
    </div>
  );
}
