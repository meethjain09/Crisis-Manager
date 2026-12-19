import { useCallback, useEffect, useState } from 'react';
import { AuthScreen } from './components/auth/AuthScreen';
import { WorkspaceView } from './components/WorkspaceView';
import { getActiveSession, signOut, type UserSession } from './lib/auth/authService';
import { applyTheme, getInitialTheme, type ThemeMode } from './lib/theme';

export default function App() {
  const [theme, setTheme] = useState<ThemeMode>(() => getInitialTheme());
  const [session, setSession] = useState<UserSession | null>(() => getActiveSession());

  useEffect(() => {
    document.documentElement.lang = 'en';
    applyTheme(theme);
  }, [theme]);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const handleSignOut = useCallback(() => {
    signOut();
    setSession(null);
  }, []);

  if (!session) {
    return (
      <AuthScreen
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onAuthenticated={setSession}
      />
    );
  }

  return (
    <WorkspaceView
      key={session.userId}
      session={session}
      theme={theme}
      onToggleTheme={handleToggleTheme}
      onSignOut={handleSignOut}
    />
  );
}
