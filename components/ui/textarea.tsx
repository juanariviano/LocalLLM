import type { ComponentProps } from 'react';

// Adapted from shadcn/ui's New York Textarea to use the application's Tailwind colors.
export function Textarea({ className = '', ...props }: ComponentProps<'textarea'>) {
  return (
    <textarea
      data-slot="textarea"
      className={`block min-h-16 w-full rounded-xl border border-console-line bg-console-base px-3 py-2.5 text-sm outline-none transition-[color,box-shadow] placeholder:text-console-muted focus-visible:border-console-accent focus-visible:ring-2 focus-visible:ring-console-accent/20 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-console-error ${className}`}
      {...props}
    />
  );
}
