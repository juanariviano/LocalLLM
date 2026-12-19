export type ThemePreference = 'light' | 'dark' | 'system';

export const themeStorageKey = 'localllm.theme';
export const darkSchemeQuery = '(prefers-color-scheme: dark)';

export const initializeTheme = `
(() => {
  const root = document.documentElement;
  let preference = 'system';
  try {
    const stored = localStorage.getItem(${JSON.stringify(themeStorageKey)});
    if (stored === 'light' || stored === 'dark') preference = stored;
  } catch {}
  root.dataset.themePreference = preference;
  root.dataset.theme = preference === 'system'
    ? (matchMedia(${JSON.stringify(darkSchemeQuery)}).matches ? 'dark' : 'light')
    : preference;
})();
`;
