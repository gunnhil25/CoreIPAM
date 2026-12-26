import React from 'react';

const TONE_MAP: Record<string, string> = {
  active: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35',
  static: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/35',
  dhcp: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/35',
  reserved: 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/35',
  planned: 'bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/35',
  deprecated: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/35',
  neutral: 'bg-[var(--surface-2)] text-[var(--fg-muted)] border-[var(--border)]',
};

export const Badge: React.FC<{ label: string; tone?: string; className?: string }> = ({
  label,
  tone = 'neutral',
  className = '',
}) => {
  const cls = TONE_MAP[tone] || TONE_MAP.neutral;
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium border ${cls} ${className}`}
    >
      {label}
    </span>
  );
};
