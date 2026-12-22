import React, { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import { Site } from '../types';
import { Modal } from '../components/Modal';
import { EmptyState } from '../components/EmptyState';

export const SitesPage: React.FC = () => {
  const [sites, setSites] = useState<Site[]>([]);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [location, setLocation] = useState('');
  const [description, setDescription] = useState('');

  const load = async () => setSites(await api.get<Site[]>('/sites'));

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await api.post('/sites', { name, location: location || null, description: description || null });
      setOpen(false);
      setName(''); setLocation(''); setDescription('');
      await load();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleDelete = async (id: number) => {
    if (!confirm('Delete this site and all resources inside it?')) return;
    await api.del(`/sites/${id}`);
    await load();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Sites</h1>
          <p className="text-xs text-[var(--fg-muted)]">Physical locations or cloud regions</p>
        </div>
        <button onClick={() => setOpen(true)} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white text-xs font-medium">
          <Plus className="w-3.5 h-3.5" /> Add Site
        </button>
      </div>

      {sites.length === 0 ? (
        <EmptyState title="No sites" description="Create your first site (e.g. Home Lab or Cloud VPS)." />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {sites.map((s) => (
            <div key={s.id} className="rounded-xl border bg-[var(--surface)] p-4">
              <div className="flex items-start justify-between">
                <div>
                  <h3 className="text-sm font-semibold">{s.name}</h3>
                  <p className="text-xs text-[var(--fg-muted)] mt-0.5">{s.location || 'No location'}</p>
                </div>
                <button onClick={() => handleDelete(s.id)} className="p-1 text-[var(--fg-muted)] hover:text-rose-400">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              {s.description && <p className="text-xs text-[var(--fg-muted)] mt-2">{s.description}</p>}
              <div className="grid grid-cols-4 gap-2 mt-4 pt-3 border-t text-center text-[11px]">
                <div><div className="font-semibold font-mono">{s.rack_count}</div><div className="text-[var(--fg-muted)]">Racks</div></div>
                <div><div className="font-semibold font-mono">{s.vlan_count}</div><div className="text-[var(--fg-muted)]">VLANs</div></div>
                <div><div className="font-semibold font-mono">{s.subnet_count}</div><div className="text-[var(--fg-muted)]">Subnets</div></div>
                <div><div className="font-semibold font-mono">{s.device_count}</div><div className="text-[var(--fg-muted)]">Devices</div></div>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title="Add Site">
        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          {error && <div className="p-2.5 rounded-lg bg-rose-500/15 text-rose-400 border border-rose-500/30">{error}</div>}
          <label className="block">
            <span className="text-[var(--fg-muted)]">Name *</span>
            <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Home Lab" className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
          </label>
          <label className="block">
            <span className="text-[var(--fg-muted)]">Location</span>
            <input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Main Residence" className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
          </label>
          <label className="block">
            <span className="text-[var(--fg-muted)]">Description</span>
            <input value={description} onChange={(e) => setDescription(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setOpen(false)} className="px-3 py-1.5 rounded-lg border">Cancel</button>
            <button type="submit" className="px-3 py-1.5 rounded-lg bg-indigo-500 text-white">Create Site</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
