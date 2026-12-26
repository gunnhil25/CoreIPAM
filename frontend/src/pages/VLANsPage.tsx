import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Site, VLAN } from '../types';
import { Modal } from '../components/Modal';
import { ConfirmModal } from '../components/ConfirmModal';
import { EmptyState } from '../components/EmptyState';
import { getContrastTextColor } from '../utils/color';
import {
  CustomFieldEntry,
  CustomFieldsBadges,
  CustomFieldsEditor,
  entriesToRecord,
  recordToEntries,
} from '../components/CustomFieldsEditor';

const VLAN_COLOR_PRESETS = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#facc15', '#ef4444', '#8b5cf6', '#ec4899'];

export const VLANsPage: React.FC = () => {
  const { user } = useAuth();
  const toast = useToast();
  const canEdit = user?.role === 'admin' || user?.role === 'editor';

  const [vlans, setVlans] = useState<VLAN[]>([]);
  const [sites, setSites] = useState<Site[]>([]);
  const [search, setSearch] = useState('');
  const [siteFilter, setSiteFilter] = useState('');
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<VLAN | null>(null);
  const [deletingVlan, setDeletingVlan] = useState<VLAN | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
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
    load().catch((err) => toast.error(err.message));
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return vlans.filter((v) => {
      if (siteFilter && String(v.site_id) !== siteFilter) return false;
      if (!q) return true;
      return (
        String(v.vlan_id).includes(q) ||
        v.name.toLowerCase().includes(q) ||
        (v.description || '').toLowerCase().includes(q) ||
        (v.site_name || '').toLowerCase().includes(q)
      );
    });
  }, [vlans, search, siteFilter]);

  const openCreate = () => {
    setError('');
    setEditing(null);
    setVlanId('');
    setName('');
    setSiteId(siteFilter || (sites[0] ? String(sites[0].id) : ''));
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
    if (!siteId) {
      setError('Create a site first before adding VLANs.');
      return;
    }
    setError('');
    try {
      const payload = {
        vlan_id: Number(vlanId),
        name: name.trim(),
        site_id: Number(siteId),
        color,
        description: description.trim() || null,
        custom_fields: entriesToRecord(customFields),
      };
      if (editing) {
        await api.put(`/vlans/${editing.id}`, payload);
        toast.success(`Updated VLAN ${payload.vlan_id}`);
      } else {
        await api.post('/vlans', payload);
        toast.success(`Created VLAN ${payload.vlan_id} (${payload.name})`);
      }
      setOpen(false);
      setEditing(null);
      await load();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingVlan) return;
    setDeleteBusy(true);
    try {
      await api.del(`/vlans/${deletingVlan.id}`);
      toast.success(`Deleted VLAN ${deletingVlan.vlan_id}`);
      setDeletingVlan(null);
      await load();
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete VLAN');
    } finally {
      setDeleteBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">VLANs</h1>
          <p className="text-xs text-[var(--fg-muted)]">IEEE 802.1Q VLAN IDs (1–4094), unique per site</p>
        </div>
        {canEdit && (
          <button
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white text-xs font-medium shadow-sm active:scale-[0.98] transition-all"
          >
            <Plus className="w-3.5 h-3.5" /> Add VLAN
          </button>
        )}
      </div>

      {vlans.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by VLAN ID, name, description..."
            className="w-full sm:w-72 px-3 py-2 rounded-lg border bg-[var(--surface)] outline-none"
          />
          {sites.length > 1 && (
            <select
              value={siteFilter}
              onChange={(e) => setSiteFilter(e.target.value)}
              className="px-2.5 py-2 rounded-lg border bg-[var(--surface)]"
            >
              <option value="">All sites</option>
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          )}
        </div>
      )}

      {filtered.length === 0 ? (
        <EmptyState title="No VLANs" description="Create VLANs to organize subnets, links, and SSIDs." />
      ) : (
        <div className="rounded-2xl border bg-[var(--surface)] overflow-x-auto card-elevated">
          <table className="w-full text-left text-xs">
            <thead className="border-b bg-[var(--surface-2)]/60 text-[var(--fg-muted)]">
              <tr>
                <th className="px-4 py-2.5 font-medium">VLAN ID</th>
                <th className="px-4 py-2.5 font-medium">Name</th>
                <th className="px-4 py-2.5 font-medium">Site</th>
                <th className="px-4 py-2.5 font-medium">Subnets</th>
                <th className="px-4 py-2.5 font-medium">Description</th>
                {canEdit && <th className="px-4 py-2.5 font-medium text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y">
              {filtered.map((v) => (
                <tr key={v.id} className="hover:bg-[var(--surface-2)]/45 transition-colors">
                  <td className="px-4 py-2.5">
                    <span
                      className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md font-mono font-semibold text-[11px]"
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
                  <td className="px-4 py-2.5 font-mono">
                    {v.subnet_count > 0 ? (
                      <Link to="/grids" className="text-[var(--accent-fg)] hover:underline">
                        {v.subnet_count}
                      </Link>
                    ) : (
                      0
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-[var(--fg-muted)]">
                    <div>{v.description || '—'}</div>
                    <CustomFieldsBadges fields={v.custom_fields} />
                  </td>
                  {canEdit && (
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      <button
                        onClick={() => openEdit(v)}
                        className="inline-flex p-1.5 rounded-lg hover:bg-[var(--surface-2)] text-[var(--fg-muted)] hover:text-[var(--fg)] transition-colors"
                        title="Edit VLAN"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => setDeletingVlan(v)}
                        className="inline-flex p-1.5 rounded-lg hover:bg-rose-500/15 text-[var(--fg-muted)] hover:text-rose-500 transition-colors"
                        title="Delete VLAN"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={open}
        onClose={() => {
          setOpen(false);
          setEditing(null);
        }}
        title={editing ? `Edit VLAN ${editing.vlan_id}` : 'Add VLAN'}
      >
        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          {error && (
            <div className="p-2.5 rounded-lg bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30">
              {error}
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-[var(--fg-muted)]">VLAN ID (1–4094) *</span>
              <input
                required
                type="number"
                min={1}
                max={4094}
                value={vlanId}
                onChange={(e) => setVlanId(e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-mono outline-none"
              />
            </label>
            <div className="block">
              <div className="flex items-center justify-between">
                <span className="text-[var(--fg-muted)]">Color</span>
                <span
                  className="px-2 py-0.5 rounded font-mono font-semibold text-[10px]"
                  style={{ backgroundColor: color, color: getContrastTextColor(color) }}
                >
                  VLAN {vlanId || '10'}
                </span>
              </div>
              <div className="mt-1 flex items-center gap-1.5">
                <input
                  type="color"
                  value={color}
                  onChange={(e) => setColor(e.target.value)}
                  className="w-9 h-9 rounded-lg border bg-[var(--surface-2)] p-0.5 cursor-pointer shrink-0"
                />
                <div className="flex flex-wrap gap-1">
                  {VLAN_COLOR_PRESETS.map((c) => (
                    <button
                      type="button"
                      key={c}
                      onClick={() => setColor(c)}
                      className={`w-5 h-5 rounded-full border transition-transform hover:scale-110 ${
                        color.toLowerCase() === c ? 'ring-2 ring-indigo-500 ring-offset-1 ring-offset-[var(--surface)]' : ''
                      }`}
                      style={{ backgroundColor: c }}
                      title={c}
                    />
                  ))}
                </div>
              </div>
            </div>
            <label className="block col-span-2">
              <span className="text-[var(--fg-muted)]">Name *</span>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Management"
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] outline-none"
              />
            </label>
            <label className="block col-span-2">
              <span className="text-[var(--fg-muted)]">Site *</span>
              <select
                required
                value={siteId}
                onChange={(e) => setSiteId(e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]"
              >
                {sites.length === 0 && <option value="">No sites available</option>}
                {sites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block col-span-2">
              <span className="text-[var(--fg-muted)]">Description</span>
              <input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] outline-none"
              />
            </label>
          </div>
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
              {editing ? 'Save Changes' : 'Create VLAN'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={!!deletingVlan}
        title={deletingVlan ? `Delete VLAN ${deletingVlan.vlan_id} (${deletingVlan.name})?` : 'Delete VLAN'}
        description="Assigned subnets and wireless SSIDs will remain intact with their VLAN cleared."
        busy={deleteBusy}
        onConfirm={handleConfirmDelete}
        onClose={() => setDeletingVlan(null)}
      />
    </div>
  );
};
