import React, { useEffect, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import { Site, VLAN } from '../types';
import { Modal } from '../components/Modal';
import { EmptyState } from '../components/EmptyState';
import { getContrastTextColor } from '../utils/color';
import {
  CustomFieldEntry,
  CustomFieldsBadges,
  CustomFieldsEditor,
  entriesToRecord,
  recordToEntries,
} from '../components/CustomFieldsEditor';

export const VLANsPage: React.FC = () => {
  const [vlans, setVlans] = useState<VLAN[]>([]);
  const [sites, setSites] = useState<Site[]>([]);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<VLAN | null>(null);
  const [error, setError] = useState('');

  const [vlanId, setVlanId] = useState('');
  const [name, setName] = useState('');
  const [siteId, setSiteId] = useState('');
  const [color, setColor] = useState('#6366f1');
  const [description, setDescription] = useState('');
  const [customFields, setCustomFields] = useState<CustomFieldEntry[]>([]);

  const load = async () => {
    const [v, s] = await Promise.all([api.get<VLAN[]>('/vlans'), api.get<Site[]>('/sites')]);
    setVlans(v);
    setSites(s);
    if (!siteId && s.length > 0) setSiteId(String(s[0].id));
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const openCreate = () => {
    setError('');
    setEditing(null);
    setVlanId('');
    setName('');
    setSiteId(sites[0] ? String(sites[0].id) : '');
    setColor('#6366f1');
    setDescription('');
    setCustomFields([]);
    setOpen(true);
  };

  const openEdit = (v: VLAN) => {
    setError('');
    setEditing(v);
    setVlanId(String(v.vlan_id));
    setName(v.name);
    setSiteId(String(v.site_id));
    setColor(v.color || '#6366f1');
    setDescription(v.description || '');
    setCustomFields(recordToEntries(v.custom_fields));
    setOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const payload = {
        vlan_id: Number(vlanId),
        name,
        site_id: Number(siteId),
        color,
        description: description || null,
        custom_fields: entriesToRecord(customFields),
      };
      if (editing) {
        await api.put(`/vlans/${editing.id}`, payload);
      } else {
        await api.post('/vlans', payload);
      }
      setOpen(false);
      setEditing(null);
      await load();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleDelete = async (id: number) => {
    if (!confirm('Delete this VLAN?')) return;
    await api.del(`/vlans/${id}`);
    await load();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">VLANs</h1>
          <p className="text-xs text-[var(--fg-muted)]">IEEE 802.1Q VLAN IDs (1–4094), unique per site</p>
        </div>
        <button onClick={openCreate} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white text-xs font-medium">
          <Plus className="w-3.5 h-3.5" /> Add VLAN
        </button>
      </div>

      {vlans.length === 0 ? (
        <EmptyState title="No VLANs" description="Create VLANs to organize subnets, links, and SSIDs." />
      ) : (
        <div className="rounded-xl border bg-[var(--surface)] overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b bg-[var(--surface-2)]/60 text-[var(--fg-muted)]">
              <tr>
                <th className="px-4 py-2.5 font-medium">VLAN ID</th>
                <th className="px-4 py-2.5 font-medium">Name</th>
                <th className="px-4 py-2.5 font-medium">Site</th>
                <th className="px-4 py-2.5 font-medium">Subnets</th>
                <th className="px-4 py-2.5 font-medium">Description</th>
                <th className="px-4 py-2.5 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {vlans.map((v) => (
                <tr key={v.id} className="hover:bg-[var(--surface-2)]/40">
                  <td className="px-4 py-2.5">
                    <span
                      className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded font-mono font-semibold text-[11px]"
                      style={{
                        backgroundColor: v.color,
                        color: getContrastTextColor(v.color),
                      }}
                    >
                      {v.vlan_id}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 font-medium">{v.name}</td>
                  <td className="px-4 py-2.5">{v.site_name}</td>
                  <td className="px-4 py-2.5 font-mono">{v.subnet_count}</td>
                  <td className="px-4 py-2.5 text-[var(--fg-muted)]">
                    <div>{v.description || '—'}</div>
                    <CustomFieldsBadges fields={v.custom_fields} />
                  </td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">
                    <button onClick={() => openEdit(v)} className="inline-flex p-1.5 rounded hover:bg-[var(--surface-2)] text-[var(--fg-muted)] hover:text-[var(--fg)]" title="Edit VLAN">
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button onClick={() => handleDelete(v.id)} className="inline-flex p-1.5 rounded hover:bg-rose-500/15 text-[var(--fg-muted)] hover:text-rose-400" title="Delete VLAN">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={open} onClose={() => { setOpen(false); setEditing(null); }} title={editing ? `Edit VLAN ${editing.vlan_id}` : 'Add VLAN'}>
        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          {error && <div className="p-2.5 rounded-lg bg-rose-500/15 text-rose-400 border border-rose-500/30">{error}</div>}
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-[var(--fg-muted)]">VLAN ID (1–4094) *</span>
              <input required type="number" min={1} max={4094} value={vlanId} onChange={(e) => setVlanId(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-mono" />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Color</span>
              <input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="mt-1 w-full h-9 rounded-lg border bg-[var(--surface-2)] p-1" />
            </label>
            <label className="block col-span-2">
              <span className="text-[var(--fg-muted)]">Name *</span>
              <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Management" className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
            </label>
            <label className="block col-span-2">
              <span className="text-[var(--fg-muted)]">Site *</span>
              <select required value={siteId} onChange={(e) => setSiteId(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]">
                {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
            <label className="block col-span-2">
              <span className="text-[var(--fg-muted)]">Description</span>
              <input value={description} onChange={(e) => setDescription(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
            </label>
          </div>
          <CustomFieldsEditor entries={customFields} onChange={setCustomFields} />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => { setOpen(false); setEditing(null); }} className="px-3 py-1.5 rounded-lg border">Cancel</button>
            <button type="submit" className="px-3 py-1.5 rounded-lg bg-indigo-500 text-white">{editing ? 'Save Changes' : 'Create VLAN'}</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
