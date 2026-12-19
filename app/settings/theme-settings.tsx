'use client';

import { ChatIcon } from '../chat-icon';
import { useTheme } from '../theme-provider';
import { workspacePanel } from '../workspace-ui';

const themes = [
  { value: 'light', label: 'Terang', icon: 'sun' },
  { value: 'dark', label: 'Gelap', icon: 'moon' },
  { value: 'system', label: 'Sistem', icon: 'monitor' },
] as const;

export function ThemeSettings() {
  const { preference, changeTheme } = useTheme();

  return (
    <section aria-labelledby="theme-heading" className={`${workspacePanel} mb-4 flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5`}>
      <div className="min-w-0">
        <h2 id="theme-heading" className="text-sm font-semibold">Tema tampilan</h2>
        <p className="mt-1 text-sm text-console-muted">Pilih tema atau ikuti pengaturan perangkat.</p>
      </div>
      <div role="group" aria-labelledby="theme-heading"
        className="grid w-full grid-cols-3 gap-1 rounded-xl border border-console-line bg-console-panel p-1 sm:w-auto">
        {themes.map(({ value, label, icon }) => (
          <button key={value} type="button" aria-pressed={preference === value}
            className="theme-option inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg px-2 text-sm font-medium text-console-muted aria-pressed:bg-console-surface aria-pressed:text-console-accent sm:px-3"
            onClick={(event) => changeTheme(value, event.detail > 0 ? event.currentTarget.getBoundingClientRect() : undefined)}>
            <ChatIcon name={icon} /> {label}
          </button>
        ))}
      </div>
    </section>
  );
}
