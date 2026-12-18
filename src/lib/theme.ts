import { z } from 'zod';

export type ThemeMode = 'light' | 'dark';

const THEME_STORAGE_KEY = 'crisis-manager-theme';
const ThemeModeSchema = z.enum(['light', 'dark']);

function getSystemTheme(): ThemeMode {
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

export function getInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') {
    return 'light';
  }
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (stored !== null) {
      const parsed = ThemeModeSchema.safeParse(stored);
      if (parsed.success) {
        return parsed.data;
      }
    }
  } catch {
    return getSystemTheme();
  }
  return getSystemTheme();
}

export function applyTheme(mode: ThemeMode): void {
  if (typeof document !== 'undefined') {
    document.documentElement.classList.toggle('dark', mode === 'dark');
    document.documentElement.dataset.theme = mode;
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, mode);
    } catch {
      // Storage may be unavailable in restricted browsing contexts.
    }
  }
}
