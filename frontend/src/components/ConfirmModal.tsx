import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { Modal } from './Modal';

interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  busy?: boolean;
  onConfirm: () => void | Promise<void>;
  onClose: () => void;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  open,
  title,
  description,
  confirmLabel = 'Delete',
  busy = false,
  onConfirm,
  onClose,
}) => (
  <Modal open={open} onClose={busy ? () => {} : onClose} title={title} maxWidth="max-w-md">
    <div className="space-y-4 text-xs">
      <div className="flex items-start gap-3">
        <div className="w-9 h-9 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
          <AlertTriangle className="w-4 h-4" />
        </div>
        <p className="text-[var(--fg-muted)] leading-relaxed pt-1">{description}</p>
      </div>
      <div className="flex justify-end gap-2 pt-1">
        <button
          type="button"
          disabled={busy}
          onClick={onClose}
          className="px-3 py-1.5 rounded-lg border hover:bg-[var(--surface-2)] transition-colors disabled:opacity-50"
        >
          Cancel
        </button>
        <button
          type="button"
          autoFocus
          disabled={busy}
          onClick={() => onConfirm()}
          className="px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-medium transition-colors disabled:opacity-50"
        >
          {busy ? 'Working...' : confirmLabel}
        </button>
      </div>
    </div>
  </Modal>
);
