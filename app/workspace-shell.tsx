'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { createContext, Suspense, useContext, useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { ChatIcon } from './chat-icon';

const mainLinks = [
  { href: '/', label: 'Chat', icon: 'message' },
  { href: '/memory', label: 'Memory', icon: 'memory' },
  { href: '/knowledge', label: 'Knowledge', icon: 'knowledge' },
  { href: '/network', label: 'Network', icon: 'network' },
  { href: '/memory/review', label: 'Tinjauan', icon: 'review' },
  { href: '/settings', label: 'Setelan', icon: 'settings' },
  { href: '/status', label: 'Status', icon: 'activity' },
] as const;

const iconButton = 'workspace-press grid size-9 shrink-0 place-items-center rounded-lg text-console-muted transition-colors hover:bg-console-accent-soft hover:text-console-accent';
const railLink = 'mx-auto flex min-h-12 w-[62px] shrink-0 flex-col items-center justify-center gap-1 rounded-lg text-[10px] leading-none font-medium text-console-muted hover:bg-console-panel hover:text-console-text aria-[current=page]:bg-console-accent-soft aria-[current=page]:text-console-accent';

export const workspaceLink = 'flex min-h-10 min-w-0 items-center gap-2 rounded-lg px-3 py-2 text-sm text-console-muted hover:bg-console-panel hover:text-console-text aria-[current=page]:bg-console-accent-soft aria-[current=page]:font-semibold aria-[current=page]:text-console-text';
export const workspaceNewAction = 'workspace-press inline-flex min-h-9 shrink-0 items-center gap-1 rounded-lg px-2 text-sm font-semibold text-console-accent hover:bg-console-accent-soft disabled:opacity-50';

function BrandMark() {
  return <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-console-action font-mono text-sm font-semibold text-console-on-action">&gt;_</span>;
}

function WorkspaceRail({ pathname, dismiss, toggle }: { pathname: string; dismiss?: () => void; toggle?: ReactNode }) {
  const activePath = pathname === '/history' ? '/' : pathname;
  const links = mainLinks.map(({ href, label, icon }) => (
    <Link key={href} href={href} onClick={dismiss} title={label} aria-current={activePath === href ? 'page' : undefined} className={railLink}>
      <ChatIcon name={icon} className="size-[18px]" />
      <span>{label}</span>
    </Link>
  ));

  return (
    <nav aria-label="Navigasi aplikasi" className="chat-scroll relative z-10 flex min-h-0 w-[72px] shrink-0 flex-col gap-1 overflow-y-auto bg-console-rail py-4">
      <Link href="/" onClick={dismiss} aria-label="Personal AI · Beranda" className="mx-auto mb-3 rounded-[10px]"><BrandMark /></Link>
      {links.slice(0, 5)}
      <div className="mt-auto grid gap-1 pt-2">{links.slice(5)}</div>
      {toggle}
    </nav>
  );
}

type SidebarContent = (dismiss?: () => void) => ReactNode;
const sidebarStorageKey = 'localllm.sidebarCollapsed';
const SidebarContext = createContext<{ collapsed: boolean; toggleSidebar: () => void } | null>(null);

export function WorkspaceViewport({ children, title, action, sidebar }: {
  children: ReactNode;
  title: string;
  action?: SidebarContent;
  sidebar: SidebarContent;
}) {
  const pathname = usePathname();
  const drawer = useRef<HTMLDialogElement>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const sidebarState = useContext(SidebarContext);
  if (!sidebarState) throw new Error('WorkspaceViewport requires WorkspaceShell.');
  const { collapsed, toggleSidebar } = sidebarState;

  function closeDrawer() {
    drawer.current?.close();
    setDrawerOpen(false);
  }

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 48rem)');
    const onResize = () => { if (desktop.matches) closeDrawer(); };
    desktop.addEventListener('change', onResize);
    return () => desktop.removeEventListener('change', onResize);
  }, []);

  useEffect(closeDrawer, [pathname]);

  function section(mobile: boolean) {
    const dismiss = mobile ? closeDrawer : undefined;
    return (
      <>
        <header className="flex min-h-10 shrink-0 items-center justify-between gap-1">
          <h2 className="min-w-0 text-lg font-semibold tracking-[-.045em] md:text-xl">{title}</h2>
          <div className="flex shrink-0 items-center gap-0.5">
            {action?.(dismiss)}
            {mobile && <button type="button" aria-label="Tutup sidebar" className={iconButton} onClick={closeDrawer}><ChatIcon name="close" /></button>}
          </div>
        </header>
        {sidebar(dismiss)}
      </>
    );
  }

  return (
    <div className="flex h-dvh min-h-0 min-w-0 flex-col bg-console-base md:flex-row">
      <header className="flex h-14 shrink-0 items-center justify-between gap-3 bg-console-chrome px-4 md:hidden">
        <Link href="/" className="flex items-center gap-2.5 rounded-lg text-sm font-semibold"><BrandMark /> Personal AI</Link>
        <button type="button" aria-label="Buka sidebar" aria-expanded={drawerOpen} aria-controls="workspace-drawer" className={iconButton}
          onClick={() => {
            drawer.current?.showModal();
            setDrawerOpen(true);
          }}><ChatIcon name="sidebar" className="size-5" /></button>
      </header>
      <aside className="hidden shrink-0 overflow-hidden md:flex" aria-label="Sidebar ruang kerja">
        <WorkspaceRail pathname={pathname} toggle={
          <button type="button" aria-label={collapsed ? 'Perluas sidebar' : 'Ciutkan sidebar'} title={collapsed ? 'Perluas sidebar' : 'Ciutkan sidebar'}
            aria-expanded={!collapsed} aria-controls="workspace-section" className={`${iconButton} mx-auto mt-1`}
            onClick={toggleSidebar}><ChatIcon name="sidebar" className="size-[18px]" /></button>
        } />
        <section id="workspace-section" aria-label={title} data-open={!collapsed} inert={collapsed}
          className="workspace-resizing-panel relative shrink-0 overflow-hidden bg-console-chrome [--workspace-panel-width:232px]">
          <div className="chat-scroll absolute inset-y-0 left-0 flex w-(--workspace-panel-width) flex-col gap-3 overflow-y-auto px-3.5 py-4">
            {section(false)}
          </div>
        </section>
      </aside>
      <div data-workspace-content className="min-h-0 min-w-0 flex-1">{children}</div>
      <dialog id="workspace-drawer" ref={drawer} aria-label="Sidebar ruang kerja"
        className="workspace-dialog workspace-drawer fixed inset-y-0 left-0 m-0 h-dvh max-h-none w-[min(320px,88vw)] max-w-none bg-console-chrome p-0 text-console-text backdrop:bg-black/35 md:hidden"
        onClose={(event) => setDrawerOpen(event.currentTarget.open)} onClick={(event) => { if (event.target === event.currentTarget) closeDrawer(); }}>
        <div className="flex h-full min-w-0">
          <WorkspaceRail pathname={pathname} dismiss={closeDrawer} />
          <section aria-label={title} className="chat-scroll flex min-w-0 flex-1 flex-col gap-3 overflow-y-auto px-3 py-4">{section(true)}</section>
        </div>
      </dialog>
    </div>
  );
}

type Section = { title: string; create?: string; groups: [string, [string, string][]][] };
const memory: Section = {
  title: 'Memory', create: '/memory?new=1',
  groups: [['Memory', [['Daftar memory', '/memory'], ['Arsip', '/memory?arsip=1'], ['Tinjauan otomatis', '/memory/review']]]],
};
const system: Section = {
  title: 'Pengaturan',
  groups: [['Sistem', [['Model dan konteks', '/settings'], ['Status layanan', '/status']]]],
};
const sections: Record<string, Section> = {
  '/memory': memory, '/memory/review': memory,
  '/settings': system, '/status': { ...system, title: 'Status layanan' },
  '/knowledge': {
    title: 'Knowledge', create: '/knowledge?new=1',
    groups: [['Pustaka', [['Daftar dokumen', '/knowledge'], ['Pencarian semantik', '/knowledge?mode=semantic']]], ['Sumber konteks', [['Peta Network', '/network']]]],
  },
  '/network': {
    title: 'Network',
    groups: [['Peta konteks', [['Peta sumber', '/network'], ['Sumber Knowledge', '/network?source=knowledge'], ['Sumber Memory', '/network?source=memory']]]],
  },
  '/history': {
    title: 'Riwayat chat',
    groups: [['Percakapan', [['Cari riwayat', '/history'], ['Kembali ke Chat', '/']]]],
  },
};

function SectionLinks({ section, pathname, dismiss }: { section: Section; pathname: string; dismiss?: () => void }) {
  const search = useSearchParams();
  const view = search.get('arsip') ? 'arsip=1' : search.get('mode') === 'semantic' ? 'mode=semantic'
    : search.get('source') ? `source=${search.get('source')}` : '';
  const current = view ? `${pathname}?${view}` : pathname;

  function sectionHref(href: string) {
    if (pathname !== '/network') return href;
    const target = new URL(href, 'http://workspace.local');
    for (const field of ['chat', 'answer']) {
      const value = search.get(field);
      if (value) target.searchParams.set(field, value);
    }
    return target.pathname + target.search;
  }

  return section.groups.map(([label, links]) => (
    <nav key={label} aria-label={label} className="grid gap-1">
      <p className="px-3 py-1 text-xs font-medium text-console-muted">{label}</p>
      {links.map(([text, href]) => (
        <Link key={href} href={sectionHref(href)} onClick={dismiss} aria-current={current === href ? 'page' : undefined} className={workspaceLink}>
          <span className="min-w-0 flex-1">{text}</span>
          {current === href && <ChatIcon name="right" className="size-3.5 text-console-accent" />}
        </Link>
      ))}
    </nav>
  ));
}

export function WorkspaceShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const motionRoot = useRef<HTMLDivElement>(null);
  const pointerDestination = useRef<string | null>(null);
  const [collapsed, setCollapsed] = useState(false);

  useLayoutEffect(() => {
    try {
      setCollapsed(localStorage.getItem(sidebarStorageKey) === 'true');
    } catch {
      // Keep the default when browser storage is unavailable.
    }
  }, []);

  function toggleSidebar() {
    const next = !collapsed;
    setCollapsed(next);
    try {
      localStorage.setItem(sidebarStorageKey, String(next));
    } catch {
      // The sidebar can still be toggled for the current session.
    }
  }

  useEffect(() => {
    function clearNavigationMotion() {
      pointerDestination.current = null;
      motionRoot.current?.removeAttribute('data-workspace-input');
    }
    window.addEventListener('popstate', clearNavigationMotion);
    return () => window.removeEventListener('popstate', clearNavigationMotion);
  }, []);

  useLayoutEffect(() => {
    const fromPointer = pointerDestination.current === pathname;
    pointerDestination.current = null;
    if (!fromPointer || !window.matchMedia('(prefers-reduced-motion: no-preference)').matches) return;

    const content = motionRoot.current?.querySelector<HTMLElement>('[data-workspace-content]');
    if (!content?.animate) return;
    const easing = getComputedStyle(content).getPropertyValue('--ease-out').trim();
    const animation = content.animate([{ opacity: 0.8 }, { opacity: 1 }], { duration: 150, easing });
    return () => animation.cancel();
  }, [pathname]);

  function recordClick(event: MouseEvent<HTMLDivElement>) {
    const pointer = event.detail > 0;
    event.currentTarget.dataset.workspaceInput = pointer ? 'pointer' : 'keyboard';
    pointerDestination.current = null;
    if (!pointer || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

    const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
    if (!(link instanceof HTMLAnchorElement) || link.hasAttribute('download') || (link.target && link.target !== '_self')) return;
    const url = new URL(link.href);
    if (url.origin === window.location.origin && url.pathname !== pathname) pointerDestination.current = url.pathname;
  }

  const section = sections[pathname] ?? system;
  return (
    <SidebarContext value={{ collapsed, toggleSidebar }}>
      <div ref={motionRoot} className="contents" onClickCapture={recordClick}
        onPointerDownCapture={(event) => { event.currentTarget.dataset.workspaceInput = 'pointer'; }}
        onKeyDownCapture={(event) => { event.currentTarget.dataset.workspaceInput = 'keyboard'; }}>
        {pathname === '/' ? children : (
          <WorkspaceViewport title={section.title} action={section.create ? (dismiss) => (
            <Link href={section.create!} onClick={dismiss} className={workspaceNewAction} aria-label={`Buat baru di ${section.title}`}>
              <ChatIcon name="plus" /> Baru
            </Link>
          ) : undefined} sidebar={(dismiss) => (
            <Suspense><SectionLinks section={section} pathname={pathname} dismiss={dismiss} /></Suspense>
          )}>
            <div key={pathname} className="chat-scroll h-full overflow-y-auto">{children}</div>
          </WorkspaceViewport>
        )}
      </div>
    </SidebarContext>
  );
}
