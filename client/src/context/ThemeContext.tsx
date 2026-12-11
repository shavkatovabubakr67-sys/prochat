import React, { createContext, useContext, useEffect, useState } from 'react';
import type { ThemeChoice } from '../types';

interface ThemeContextValue {
  theme: ThemeChoice;
  resolvedTheme: 'dark' | 'light';
  setTheme: (next: ThemeChoice) => void;
  toggleQuickTheme: () => void;
}

const STORAGE_KEY = 'prochat-color-scheme';
const ThemeContext = createContext<ThemeContextValue | null>(null);

function getSystemScheme(): 'dark' | 'light' {
  if (typeof window === 'undefined') return 'dark';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function readStoredTheme(): ThemeChoice {
  try {
    const val = localStorage.getItem(STORAGE_KEY);
    if (val === 'dark' || val === 'light') return val;
  } catch {
    // ignore storage errors
  }
  return 'system';
}

function applyMetaColorScheme(choice: ThemeChoice) {
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) {
    meta.setAttribute('content', choice === 'system' ? 'light dark' : choice);
  }
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeChoice>(() => readStoredTheme());
  const [systemScheme, setSystemScheme] = useState<'dark' | 'light'>(() => getSystemScheme());

  useEffect(() => {
    applyMetaColorScheme(theme);
  }, [theme]);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => {
      setSystemScheme(e.matches ? 'dark' : 'light');
    };
    mq.addEventListener('change', onChange);

    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) {
        const next: ThemeChoice =
          e.newValue === 'dark' || e.newValue === 'light' ? e.newValue : 'system';
        setThemeState(next);
      }
    };
    window.addEventListener('storage', onStorage);

    return () => {
      mq.removeEventListener('change', onChange);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const setTheme = (next: ThemeChoice) => {
    setThemeState(next);
    try {
      if (next === 'system') {
        localStorage.removeItem(STORAGE_KEY);
      } else {
        localStorage.setItem(STORAGE_KEY, next);
      }
    } catch {
      // ignore storage errors
    }
    applyMetaColorScheme(next);
  };

  const resolvedTheme: 'dark' | 'light' = theme === 'system' ? systemScheme : theme;

  const toggleQuickTheme = () => {
    const target = resolvedTheme === 'dark' ? 'light' : 'dark';
    if (target === systemScheme) {
      setTheme('system');
    } else {
      setTheme(target);
    }
  };

  return (
    <ThemeContext.Provider value={{ theme, resolvedTheme, setTheme, toggleQuickTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme ThemeProvider ichida ishlatilishi kerak');
  return ctx;
}
