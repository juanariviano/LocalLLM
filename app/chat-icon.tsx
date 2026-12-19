const icons = {
  activity: <path d="M3 12h4l3-6 4 12 3-6h4" />,
  back: <path d="M20 12H4m6-6-6 6 6 6" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  check: <path d="m5 12 4 4L19 6" />,
  context: <><rect x="3" y="5" width="18" height="14" rx="3" /><path d="M14 5v14m3-10h1m-1 3h1" /></>,
  copy: <><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></>,
  down: <path d="m6 9 6 6 6-6" />,
  knowledge: <><path d="M3 5.5h5a4 4 0 0 1 4 4v10a4 4 0 0 0-4-4H3z" /><path d="M21 5.5h-5a4 4 0 0 0-4 4v10a4 4 0 0 1 4-4h5z" /></>,
  memory: <path d="M6 5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16l-6-4-6 4z" />,
  message: <path d="M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 3v-5a2 2 0 0 1-1-2V6a2 2 0 0 1 2-2zm2 5h10M7 13h7" />,
  monitor: <><rect x="3" y="4" width="18" height="13" rx="2" /><path d="M12 17v4m-4 0h8" /></>,
  moon: <path d="M20.7 14.4A9 9 0 0 1 9.6 3.3 9 9 0 1 0 20.7 14.4Z" />,
  more: <><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>,
  network: <><circle cx="5" cy="12" r="2" /><circle cx="18" cy="5" r="2" /><circle cx="18" cy="19" r="2" /><path d="m7 11 9-5m-9 7 9 5" /></>,
  plus: <path d="M12 5v14m-7-7h14" />,
  retry: <><path d="M20 10a8 8 0 1 0-2 7.5M20 4v6h-6" /></>,
  review: <><rect x="5" y="3" width="14" height="18" rx="2" /><path d="m8.5 12 2 2 4.5-4m-6.5 7h7" /></>,
  search: <><circle cx="10.5" cy="10.5" r="5.5" /><path d="m15 15 4 4" /></>,
  right: <path d="m9 6 6 6-6 6" />,
  sidebar: <path d="M4 5h16v14H4zM9 5v14" />,
  send: <path d="M12 19V5m-6 6 6-6 6 6" />,
  settings: <><path d="M4 6h16M4 12h16M4 18h16" /><circle cx="8" cy="6" r="2" fill="var(--console-chrome)" /><circle cx="16" cy="12" r="2" fill="var(--console-chrome)" /><circle cx="10" cy="18" r="2" fill="var(--console-chrome)" /></>,
  stop: <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none" />,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M19 5l-1.5 1.5m-11 11L5 19" /></>,
  user: <><circle cx="12" cy="8" r="3" /><path d="M6 19v-1a6 6 0 0 1 12 0v1" /></>,
};

export function ChatIcon({ name, className = 'size-4' }: { name: keyof typeof icons; className?: string }) {
  return (
    <svg className={`${className} shrink-0`} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {icons[name]}
    </svg>
  );
}
