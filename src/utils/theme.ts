import { useEffect, useState } from 'react';

export type ThemeMode = 'dark' | 'light';

export const THEME_STORAGE_KEY = 'vact_theme_mode';

export function getStoredTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') {
      return saved;
    }
  } catch {
    // Ignore storage restriction
  }
  return 'dark';
}

export function applyThemeToDocument(theme: ThemeMode): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (theme === 'dark') {
    root.classList.add('dark');
    root.style.colorScheme = 'dark';
  } else {
    root.classList.remove('dark');
    root.style.colorScheme = 'light';
  }
}

export function setThemeMode(theme: ThemeMode): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage restriction
  }
  applyThemeToDocument(theme);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('vact_theme_changed', { detail: { theme } }));
  }
}

export function useTheme(): { theme: ThemeMode; toggleTheme: () => void; setTheme: (t: ThemeMode) => void } {
  const [theme, setThemeState] = useState<ThemeMode>(() => {
    const initial = getStoredTheme();
    applyThemeToDocument(initial);
    return initial;
  });

  useEffect(() => {
    const sync = () => {
      const next = getStoredTheme();
      applyThemeToDocument(next);
      setThemeState(next);
    };
    window.addEventListener('vact_theme_changed', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('vact_theme_changed', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const setTheme = (next: ThemeMode) => {
    setThemeMode(next);
    setThemeState(next);
  };

  const toggleTheme = () => {
    setTheme(theme === 'dark' ? 'light' : 'dark');
  };

  return { theme, toggleTheme, setTheme };
}
