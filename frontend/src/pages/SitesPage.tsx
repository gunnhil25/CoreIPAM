import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { MapPin, Pencil, Plus, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Site } from '../types';
import { Modal } from '../components/Modal';
import { ConfirmModal } from '../components/ConfirmModal';
import { EmptyState } from '../components/EmptyState';
import {
  CustomFieldEntry,
  CustomFieldsBadges,
  CustomFieldsEditor,
  entriesToRecord,
  recordToEntries,
} from '../components/CustomFieldsEditor';

export const SitesPage: React.FC = () => {
  const { user } = useAuth();
  const toast = useToast();
  const canEdit = user?.role === 'admin' || user?.role === 'editor';

  const [sites, setSites] = useState<Site[]>([]);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Site | null>(null);
  const [deletingSite, setDeletingSite] = useState<Site | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [location, setLocation] = useState('');
  const [description, setDescription] = useState('');
  const [customFields, setCustomFields] = useState<CustomFieldEntry[]>([]);

  const load = async () => setSites(await api.get<Site[]>('/sites'));

  useEffect(() => {
    load().catch((err) => toast.error(err.message));
  }, []);

  const openCreate = () => {
    setError('');
    setEditing(null);
    setName('');
    setLocation('');
    setDescription('');
    setCustomFields([]);
    setOpen(true);
  };

  const openEdit = (s: Site) => {
    setError('');
    setEditing(s);
    setName(s.name);
    setLocation(s.location || '');
    setDescription(s.description || '');
    setCustomFields(recordToEntries(s.custom_fields));
    setOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const payload = {
        name: name.trim(),
        location: location.trim() || null,
        description: description.trim() || null,
        custom_fields: entriesToRecord(customFields),
      };
      if (editing) {
        await api.put(`/sites/${editing.id}`, payload);
        toast.success(`Updated site "${payload.name}"`);
      } else {
        await api.post('/sites', payload);
        toast.success(`Created site "${payload.name}"`);
      }
      setOpen(false);
      setEditing(null);
      await load();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingSite) return;
    setDeleteBusy(true);
    try {
      await api.del(`/sites/${deletingSite.id}`);
      toast.success(`Deleted site "${deletingSite.name}"`);
      setDeletingSite(null);
      await load();
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete site');
    } finally {
      setDeleteBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Sites</h1>
          <p className="text-xs text-[var(--fg-muted)]">Physical homelab locations or cloud regions</p>
        </div>
        {canEdit && (
          <button
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white text-xs font-medium shadow-sm active:scale-[0.98] transition-all"
          >
            <Plus className="w-3.5 h-3.5" /> Add Site
          </button>
        )}
      </div>

      {sites.length === 0 ? (
        <EmptyState title="No sites" description="Create your first site (e.g. Home Lab or Cloud VPS)." />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 stagger-grid">
          {sites.map((s) => (
            <div key={s.id} className="rounded-2xl border bg-[var(--surface)] p-4 card-interactive flex flex-col justify-between">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold">{s.name}</h3>
                    <p className="text-xs text-[var(--fg-muted)] mt-0.5 inline-flex items-center gap-1">
                      <MapPin className="w-3 h-3 opacity-70" />
                      {s.location || 'No location'}
                    </p>
                  </div>
                  {canEdit && (
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => openEdit(s)}
                        className="p-1.5 rounded-lg text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface-2)] transition-colors"
                        title="Edit Site"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => setDeletingSite(s)}
                        className="p-1.5 rounded-lg text-[var(--fg-muted)] hover:text-rose-500 hover:bg-rose-500/15 transition-colors"
                        title="Delete Site"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
                {s.description && <p className="text-xs text-[var(--fg-muted)] mt-2">{s.description}</p>}
                <CustomFieldsBadges fields={s.custom_fields} />
              </div>

              <div className="grid grid-cols-4 gap-2 mt-4 pt-3 border-t text-center text-[11px]">
                <Link to="/racks" className="rounded-lg py-1 hover:bg-[var(--surface-2)] transition-colors">
                  <div className="font-semibold font-mono text-sm">{s.rack_count}</div>
                  <div className="text-[var(--fg-muted)]">Racks</div>
                </Link>
                <Link to="/vlans" className="rounded-lg py-1 hover:bg-[var(--surface-2)] transition-colors">
                  <div className="font-semibold font-mono text-sm">{s.vlan_count}</div>
                  <div className="text-[var(--fg-muted)]">VLANs</div>
                </Link>
                <Link to="/subnets" className="rounded-lg py-1 hover:bg-[var(--surface-2)] transition-colors">
                  <div className="font-semibold font-mono text-sm">{s.subnet_count}</div>
                  <div className="text-[var(--fg-muted)]">Subnets</div>
                </Link>
                <Link to="/devices" className="rounded-lg py-1 hover:bg-[var(--surface-2)] transition-colors">
                  <div className="font-semibold font-mono text-sm">{s.device_count}</div>
                  <div className="text-[var(--fg-muted)]">Devices</div>
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={open}
        onClose={() => {
          setOpen(false);
          setEditing(null);
        }}
        title={editing ? `Edit ${editing.name}` : 'Add Site'}
      >
        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          {error && (
            <div className="p-2.5 rounded-lg bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30">
              {error}
            </div>
          )}
          <label className="block">
            <span className="text-[var(--fg-muted)]">Name *</span>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Home Lab"
              className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] outline-none"
            />
          </label>
          <label className="block">
            <span className="text-[var(--fg-muted)]">Location</span>
            <input
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="Main Residence"
              className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] outline-none"
            />
          </label>
          <label className="block">
            <span className="text-[var(--fg-muted)]">Description</span>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] outline-none"
            />
          </label>
          <CustomFieldsEditor entries={customFields} onChange={setCustomFields} />
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setEditing(null);
              }}
              className="px-3 py-1.5 rounded-lg border hover:bg-[var(--surface-2)]"
            >
              Cancel
            </button>
            <button type="submit" className="px-3.5 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white font-medium">
              {editing ? 'Save Changes' : 'Create Site'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={!!deletingSite}
        title={deletingSite ? `Delete "${deletingSite.name}"?` : 'Delete Site'}
        description={
          deletingSite
            ? `Deleting "${deletingSite.name}" will permanently remove ${deletingSite.rack_count} racks, ${deletingSite.vlan_count} VLANs, ${deletingSite.subnet_count} subnets, and ${deletingSite.device_count} devices inside it.`
            : ''
        }
        busy={deleteBusy}
        onConfirm={handleConfirmDelete}
        onClose={() => setDeletingSite(null)}
      />
    </div>
  );
};
