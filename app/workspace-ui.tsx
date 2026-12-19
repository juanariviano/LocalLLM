import type { ComponentProps, ReactNode } from 'react';
import { Input } from '../components/ui/input';
import { ChatIcon } from './chat-icon';

export const workspacePanel = 'rounded-2xl border border-console-line bg-console-surface';
export const workspaceField = 'min-w-0 rounded-xl border border-console-line bg-console-base px-3 py-2.5 text-sm disabled:opacity-50';
export const workspacePrimary = 'workspace-press inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-console-action px-4 py-2 text-sm font-semibold text-console-on-action transition-colors hover:bg-console-action-hover disabled:cursor-default disabled:opacity-50';
export const workspaceSecondary = 'workspace-press inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-console-line bg-console-surface px-3.5 py-2 text-sm font-medium text-console-text transition-colors hover:border-console-frame hover:bg-console-panel disabled:cursor-default disabled:opacity-50';
const compactButton = 'workspace-press inline-flex min-h-8 items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium transition-colors hover:bg-console-panel disabled:cursor-default disabled:opacity-50';
export const workspaceSubtle = `${compactButton} text-console-muted hover:text-console-text`;
export const workspaceDanger = `${compactButton} text-console-error`;
const badgeLayout = 'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium';

type IconName = ComponentProps<typeof ChatIcon>['name'];

export function WorkspacePage({ title, description, actions, children }: {
  title: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <main className="mx-auto w-full max-w-[72rem] px-4 py-7 sm:px-8 sm:py-9 lg:px-10">
      <header className="mb-7 flex flex-wrap items-center justify-between gap-4 sm:mb-8">
        <div className="min-w-0">
          <h1 className="text-[1.8rem] leading-tight font-semibold tracking-[-.05em] sm:text-[2.15rem]">{title}</h1>
          {description && <p className="mt-2 max-w-prose text-sm leading-5 text-console-muted">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </header>
      {children}
    </main>
  );
}

export function WorkspaceSearch({ wrapperClassName = '', ...props }: ComponentProps<typeof Input> & {
  wrapperClassName?: string;
}) {
  return (
    <div className={`relative min-w-0 ${wrapperClassName}`}>
      <ChatIcon name="search" className="pointer-events-none absolute top-1/2 left-3 size-[17px] -translate-y-1/2 text-console-muted" />
      <Input {...props} className={`w-full pl-10 ${props.className ?? ''}`} />
    </div>
  );
}

export function WorkspaceEmpty({ icon, children }: { icon: IconName; children: ReactNode }) {
  return (
    <div className="col-span-full grid justify-items-center gap-3 rounded-2xl border border-dashed border-console-frame px-4 py-9 text-center text-sm text-console-muted">
      <span className="grid size-10 place-items-center rounded-xl bg-console-panel"><ChatIcon name={icon} className="size-[18px]" /></span>
      <p>{children}</p>
    </div>
  );
}

export function WorkspaceToggle({ label, className = '', ...props }: Pick<ComponentProps<'input'>, 'checked' | 'disabled' | 'onChange'> & {
  label: string;
  className?: string;
}) {
  return (
    <label className={`flex cursor-pointer items-center justify-between gap-3 text-sm font-medium has-disabled:cursor-default ${className}`}>
      <span>{label}</span>
      <input type="checkbox" className="peer sr-only" {...props} />
      <span aria-hidden="true" className="workspace-switch relative h-6 w-10 shrink-0 rounded-full border border-console-frame bg-console-panel transition-colors
        before:absolute before:top-0.5 before:left-0.5 before:size-4 before:rounded-full before:bg-console-muted
        peer-checked:border-console-action peer-checked:bg-console-action peer-checked:before:translate-x-4 peer-checked:before:bg-console-on-action
        peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-console-accent peer-disabled:opacity-50" />
    </label>
  );
}

export function WorkspaceStatus({ online, children }: { online: boolean; children: ReactNode }) {
  return (
    <span className={`${badgeLayout} ${online ? 'bg-console-accent-soft text-console-accent' : 'bg-console-panel text-console-error'}`}>
      <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-current" /> {children}
    </span>
  );
}
