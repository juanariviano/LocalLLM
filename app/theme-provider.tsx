'use client';

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { darkSchemeQuery, themeStorageKey, type ThemePreference } from './theme';

type ThemeControl = {
  preference: ThemePreference;
  changeTheme: (preference: ThemePreference, origin?: DOMRect) => void;
};

const ThemeContext = createContext<ThemeControl | null>(null);

function resolveTheme(preference: ThemePreference) {
  return preference === 'system' ? (window.matchMedia(darkSchemeQuery).matches ? 'dark' : 'light') : preference;
}

function readPreference(value: string | null | undefined): ThemePreference {
  return value === 'light' || value === 'dark' ? value : 'system';
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [preference, setPreference] = useState<ThemePreference>('system');
  const reveal = useRef<ViewTransition | null>(null);

  function applyPreference(value: ThemePreference) {
    const root = document.documentElement;
    root.dataset.themePreference = value;
    root.dataset.theme = resolveTheme(value);
    setPreference(value);
  }

  function clearReveal() {
    const root = document.documentElement;
    delete root.dataset.themeReveal;
    root.style.removeProperty('--theme-reveal-x');
    root.style.removeProperty('--theme-reveal-y');
    root.style.removeProperty('--theme-reveal-radius');
    reveal.current = null;
  }

  function interruptReveal() {
    if (!reveal.current) return false;
    reveal.current.skipTransition();
    clearReveal();
    return true;
  }

  useEffect(() => {
    const root = document.documentElement;
    const scheme = window.matchMedia(darkSchemeQuery);
    applyPreference(readPreference(root.dataset.themePreference));

    function followSystem() {
      if (root.dataset.themePreference === 'system') root.dataset.theme = scheme.matches ? 'dark' : 'light';
    }

    function followStorage(event: StorageEvent) {
      if (event.storageArea !== localStorage || (event.key !== themeStorageKey && event.key !== null)) return;
      interruptReveal();
      applyPreference(readPreference(event.newValue));
    }

    scheme.addEventListener('change', followSystem);
    window.addEventListener('storage', followStorage);
    return () => {
      scheme.removeEventListener('change', followSystem);
      window.removeEventListener('storage', followStorage);
      interruptReveal();
    };
  }, []);

  function changeTheme(value: ThemePreference, origin?: DOMRect) {
    const root = document.documentElement;
    const interrupted = interruptReveal();
    if (!interrupted && root.dataset.themePreference === value) return;

    try {
      localStorage.setItem(themeStorageKey, value);
    } catch {
      // The current tab can apply the theme even when storage is blocked.
    }

    if (interrupted || !origin || root.dataset.theme === resolveTheme(value) ||
        !document.startViewTransition || !window.matchMedia('(prefers-reduced-motion: no-preference)').matches) {
      applyPreference(value);
      return;
    }

    const x = origin.left + origin.width / 2;
    const y = origin.top + origin.height / 2;
    const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    root.style.setProperty('--theme-reveal-x', `${x}px`);
    root.style.setProperty('--theme-reveal-y', `${y}px`);
    root.style.setProperty('--theme-reveal-radius', `${Math.ceil(radius)}px`);
    root.dataset.themeReveal = '';

    const transition = document.startViewTransition(() => {
      if (reveal.current === transition) flushSync(() => applyPreference(value));
    });
    reveal.current = transition;

    function finish() {
      if (reveal.current === transition) clearReveal();
    }

    void transition.ready.catch(() => {});
    void transition.finished.then(finish, finish);
  }

  return <ThemeContext value={{ preference, changeTheme }}>{children}</ThemeContext>;
}

export function useTheme() {
  const theme = useContext(ThemeContext);
  if (!theme) throw new Error('ThemeProvider is required.');
  return theme;
}
