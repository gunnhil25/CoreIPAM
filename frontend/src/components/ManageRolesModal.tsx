import React, { useEffect, useState } from 'react';
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { api } from '../api/client';
import { DeviceRoleOption } from '../types';
import { Modal } from './Modal';

interface ManageRolesModalProps {
  open: boolean;
  roles: DeviceRoleOption[];
  onClose: () => void;
  onChanged: (renamedFrom?: string, renamedTo?: string) => Promise<void>;
}

export const ManageRolesModal: React.FC<ManageRolesModalProps> = ({
  open,
  roles,
  onClose,
  onChanged,
}) => {
  const [newRole, setNewRole] = useState('');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editValue, setEditValue] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) {
      setError('');
      setEditingId(null);
      setEditValue('');
      setNewRole('');
    }
  }, [open]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRole.trim()) return;
    setError('');
    try {
      await api.post('/devices/roles', { name: newRole.trim() });
      setNewRole('');
      await onChanged();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const startEdit = (r: DeviceRoleOption) => {
    setError('');
    setEditingId(r.id);
    setEditValue(r.name);
  };

  const handleSaveEdit = async (r: DeviceRoleOption) => {
    if (!editValue.trim()) return;
    setError('');
    try {
      const nextName = editValue.trim();
      await api.put(`/devices/roles/${r.id}`, { name: nextName });
      setEditingId(null);
      await onChanged(r.name, nextName);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleDelete = async (r: DeviceRoleOption) => {
    setError('');
    try {
      await api.del(`/devices/roles/${r.id}`);
      await onChanged();
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Manage Device Roles">
      <div className="space-y-3 text-xs">
        <p className="text-[var(--fg-muted)]">
          Add, rename, or remove roles shown in the Role picker. Renaming a role automatically updates devices using it.
        </p>

        {error && (
          <div className="p-2 rounded-lg bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30">
            {error}
          </div>
        )}

        <form onSubmit={handleAdd} className="flex gap-2">
          <input
            value={newRole}
            onChange={(e) => setNewRole(e.target.value)}
            placeholder="New role (e.g. firewall, smart-pdu, kvm)..."
            className="flex-1 px-3 py-2 rounded-lg border bg-[var(--surface-2)] outline-none focus:border-indigo-500"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white font-medium shrink-0"
          >
            <Plus className="w-3.5 h-3.5" /> Add
          </button>
        </form>

        <div className="max-h-72 overflow-y-auto divide-y rounded-lg border bg-[var(--surface-2)]/40">
          {roles.length === 0 ? (
            <div className="p-4 text-center text-[var(--fg-muted)]">No roles configured yet.</div>
          ) : (
            roles.map((r) => (
              <div key={r.id} className="flex items-center justify-between gap-2 px-3 py-2">
                {editingId === r.id ? (
                  <div className="flex-1 flex items-center gap-1.5">
                    <input
                      autoFocus
                      value={editValue}
                      onChange={(e) => setEditValue(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleSaveEdit(r);
                        } else if (e.key === 'Escape') {
                          setEditingId(null);
                        }
                      }}
                      className="flex-1 px-2 py-1 rounded border bg-[var(--surface)] outline-none focus:border-indigo-500"
                    />
                    <button
                      type="button"
                      onClick={() => handleSaveEdit(r)}
                      className="p-1 rounded text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/15"
                      title="Save"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="p-1 rounded text-[var(--fg-muted)] hover:bg-[var(--surface-2)]"
                      title="Cancel"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <>
                    <span className="font-mono">{r.name}</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => startEdit(r)}
                        className="p-1 rounded text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface-2)]"
                        title="Rename role"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(r)}
                        className="p-1 rounded text-[var(--fg-muted)] hover:text-rose-400 hover:bg-rose-500/15"
                        title="Delete role"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </>
                )}
              </div>
            ))
          )}
        </div>

        <div className="flex justify-end pt-1">
          <button type="button" onClick={onClose} className="px-3 py-1.5 rounded-lg border hover:bg-[var(--surface-2)]">
            Done
          </button>
        </div>
      </div>
    </Modal>
  );
};
