import React from 'react';
import { Inbox } from 'lucide-react';

interface EmptyStateProps {
  title: string;
  description: string;
  action?: React.ReactNode;
}

export const EmptyState: React.FC<EmptyStateProps> = ({ title, description, action }) => (
  <div className="flex flex-col items-center justify-center py-16 px-4 text-center rounded-xl border border-dashed bg-[var(--surface)]">
    <div className="w-11 h-11 rounded-full bg-[var(--surface-2)] flex items-center justify-center text-[var(--fg-muted)] mb-3">
      <Inbox className="w-5 h-5" />
    </div>
    <h4 className="text-sm font-semibold">{title}</h4>
    <p className="text-xs text-[var(--fg-muted)] max-w-sm mt-1">{description}</p>
    {action && <div className="mt-4">{action}</div>}
  </div>
);
