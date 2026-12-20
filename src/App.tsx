import { useCallback, useEffect, useState } from 'react';
import { AuthScreen } from './components/auth/AuthScreen';
import { WorkspaceView } from './components/WorkspaceView';
import { getActiveSession, signOut, type UserSession } from './lib/auth/authService';
import { applyTheme, getInitialTheme, type ThemeMode } from './lib/theme';

export default function App() {
  const [theme, setTheme] = useState<ThemeMode>(() => getInitialTheme());
  const [session, setSession] = useState<UserSession | null>(() => getActiveSession());
  const [demoEntrance, setDemoEntrance] = useState(false);

  useEffect(() => {
    document.documentElement.lang = 'en';
    applyTheme(theme);
  }, [theme]);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const handleSignOut = useCallback(() => {
    signOut();
    setDemoEntrance(false);
    setSession(null);
  }, []);

  if (!session) {
    return (
      <AuthScreen
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onAuthenticated={(authenticated, pointerDemo = false) => {
          setDemoEntrance(pointerDemo);
          setSession(authenticated);
        }}
      />
    );
  }

  return (
    <WorkspaceView
      key={session.userId}
      session={session}
      theme={theme}
      demoEntrance={demoEntrance}
      onToggleTheme={handleToggleTheme}
      onSignOut={handleSignOut}
    />
  );
}
