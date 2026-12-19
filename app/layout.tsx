import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { initializeTheme } from './theme';
import { ThemeProvider } from './theme-provider';
import { WorkspaceShell } from './workspace-shell';
import './globals.css';

export const metadata: Metadata = {
  title: 'Personal AI',
  description: 'Local AI workspace',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="id" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: initializeTheme }} />
      </head>
      <body className="h-dvh overflow-hidden bg-console-base font-sans text-console-text antialiased">
        <ThemeProvider><WorkspaceShell>{children}</WorkspaceShell></ThemeProvider>
      </body>
    </html>
  );
}
