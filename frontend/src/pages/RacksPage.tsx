import React, { useEffect, useState } from 'react';
import { ExternalLink, Pencil, Plus, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import { Device, Rack, Site } from '../types';
import { Modal } from '../components/Modal';
import { SlideDrawer } from '../components/SlideDrawer';
import { Badge } from '../components/Badge';
import { EmptyState } from '../components/EmptyState';
import {
  CustomFieldEntry,
  CustomFieldsBadges,
  CustomFieldsEditor,
  entriesToRecord,
  recordToEntries,
} from '../components/CustomFieldsEditor';

export const RacksPage: React.FC = () => {
  const [racks, setRacks] = useState<Rack[]>([]);
  const [sites, setSites] = useState<Site[]>([]);
  const [selectedRackId, setSelectedRackId] = useState<number | null>(null);
  const [elevation, setElevation] = useState<{ rack: Rack; devices: Device[] } | null>(null);
  const [drawerDevice, setDrawerDevice] = useState<Device | null>(null);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Rack | null>(null);
  const [error, setError] = useState('');

  const [name, setName] = useState('');
  const [siteId, setSiteId] = useState('');
  const [height, setHeight] = useState('12');
  const [description, setDescription] = useState('');
  const [customFields, setCustomFields] = useState<CustomFieldEntry[]>([]);

  const load = async () => {
    const [r, s] = await Promise.all([api.get<Rack[]>('/racks'), api.get<Site[]>('/sites')]);
    setRacks(r);
    setSites(s);
    if (!siteId && s.length > 0) setSiteId(String(s[0].id));
    if (r.length > 0 && !selectedRackId) setSelectedRackId(r[0].id);
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  useEffect(() => {
    if (!selectedRackId) {
      setElevation(null);
      return;
    }
    api.get<{ rack: Rack; devices: Device[] }>(`/racks/${selectedRackId}/elevation`).then(setElevation).catch(() => {});
  }, [selectedRackId]);

  const openCreate = () => {
    setError('');
    setEditing(null);
    setName('');
    setSiteId(sites[0] ? String(sites[0].id) : '');
    setHeight('12');
    setDescription('');
    setCustomFields([]);
    setOpen(true);
  };

  const openEdit = (r: Rack) => {
    setError('');
    setEditing(r);
    setName(r.name);
    setSiteId(String(r.site_id));
    setHeight(String(r.total_u_height));
    setDescription(r.description || '');
    setCustomFields(recordToEntries(r.custom_fields));
    setOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const payload = {
        name,
        site_id: Number(siteId),
        total_u_height: Number(height),
        description: description || null,
        custom_fields: entriesToRecord(customFields),
      };
      if (editing) {
        await api.put(`/racks/${editing.id}`, payload);
      } else {
        await api.post('/racks', payload);
      }
      setOpen(false);
      setEditing(null);
      await load();
      if (selectedRackId) {
        api.get<{ rack: Rack; devices: Device[] }>(`/racks/${selectedRackId}/elevation`).then(setElevation).catch(() => {});
      }
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleDelete = async (id: number) => {
    if (!confirm('Delete this rack?')) return;
    await api.del(`/racks/${id}`);
    setSelectedRackId(null);
    await load();
  };

  const renderSlots = () => {
    if (!elevation) return null;
    const total = elevation.rack.total_u_height;
    const slotDevices = new Map<number, Device[]>();
    elevation.devices.forEach((d) => {
      if (d.rack_u_position) {
        for (let u = d.rack_u_position; u < d.rack_u_position + d.rack_u_height; u++) {
          const list = slotDevices.get(u) || [];
          list.push(d);
          slotDevices.set(u, list);
        }
      }
    });

    const rows: React.ReactNode[] = [];
    let u = total;
    while (u >= 1) {
      const devsAtU = slotDevices.get(u) || [];
      if (devsAtU.length > 0) {
        // Expand connected overlapping devices into one shelf block [blockBottom..blockTop]
        let blockBottom = u;
        const blockDevs = new Map<number, Device>();
        const queue = [...devsAtU];
        while (queue.length > 0) {
          const d = queue.shift()!;
          if (blockDevs.has(d.id)) continue;
          blockDevs.set(d.id, d);
          const startU = d.rack_u_position || u;
          if (startU < blockBottom) {
            for (let k = startU; k < blockBottom; k++) {
              (slotDevices.get(k) || []).forEach((other) => {
                if (!blockDevs.has(other.id)) queue.push(other);
              });
            }
            blockBottom = startU;
          }
        }
        const blockTop = u;
        const blockHeight = blockTop - blockBottom + 1;
        const orderedDevs = Array.from(blockDevs.values()).sort((a, b) => a.name.localeCompare(b.name));

        rows.push(
          <div key={u} className="flex items-stretch gap-2" style={{ minHeight: `${blockHeight * 34}px` }}>
            <div className="w-10 text-[11px] font-mono text-[var(--fg-muted)] flex flex-col justify-center items-end pr-1 shrink-0">
              <span>U{blockTop}</span>
              {blockHeight > 1 && <span>U{blockBottom}</span>}
            </div>
            <div className="flex-1 flex flex-wrap sm:flex-nowrap items-stretch gap-1.5 min-w-0">
              {orderedDevs.map((dev) => (
                <button
                  key={dev.id}
                  onClick={() => setDrawerDevice(dev)}
                  className="flex-1 min-w-[120px] rounded-md border border-indigo-500/50 bg-indigo-500/15 hover:bg-indigo-500/25 px-2.5 py-1.5 flex items-center justify-between gap-2 text-left transition-colors"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate">{dev.name}</div>
                    <div className="text-[10px] text-[var(--fg-muted)] truncate">
                      {[dev.manufacturer, dev.model].filter(Boolean).join(' ') || dev.role}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {dev.primary_ip_address && (
                      <span className="text-[10px] font-mono text-indigo-300 hidden sm:inline">{dev.primary_ip_address}</span>
                    )}
                    <Badge label={`${dev.rack_u_height}U`} tone="static" />
                  </div>
                </button>
              ))}
            </div>
          </div>
        );
        u = blockBottom - 1;
        continue;
      }
      rows.push(
        <div key={u} className="flex items-center gap-2 h-[34px]">
          <div className="w-10 text-[11px] font-mono text-[var(--fg-muted)] text-right pr-1">U{u}</div>
          <div className="flex-1 h-full rounded-md border border-dashed border-[var(--border)] bg-[var(--surface-2)]/30 flex items-center px-3 text-[10px] text-[var(--fg-muted)]">
            empty
          </div>
        </div>
      );
      u -= 1;
    }
    return rows;
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Racks &amp; Elevation</h1>
          <p className="text-xs text-[var(--fg-muted)]">Interactive U-slot elevation diagram scaled by device height</p>
        </div>
        <button
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white text-xs font-medium"
        >
          <Plus className="w-3.5 h-3.5" /> Add Rack
        </button>
      </div>

      {racks.length === 0 ? (
        <EmptyState title="No racks" description="Add a rack (e.g. 12U, 42U) and assign devices to U positions." />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="space-y-2">
            {racks.map((r) => (
              <div
                key={r.id}
                onClick={() => setSelectedRackId(r.id)}
                className={`p-4 rounded-xl border cursor-pointer transition-colors ${
                  selectedRackId === r.id ? 'border-indigo-500 bg-indigo-500/10' : 'bg-[var(--surface)] hover:border-indigo-500/40'
                }`}
              >
                <div className="flex items-start justify-between">
                  <div>
                    <div className="text-sm font-semibold">{r.name}</div>
                    <div className="text-xs text-[var(--fg-muted)]">{r.site_name} · {r.used_u}/{r.total_u_height}U used</div>
                    <CustomFieldsBadges fields={r.custom_fields} />
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={(e) => { e.stopPropagation(); openEdit(r); }}
                      className="p-1 text-[var(--fg-muted)] hover:text-[var(--fg)]"
                      title="Edit Rack"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={(e) => { e.stopPropagation(); handleDelete(r.id); }}
                      className="p-1 text-[var(--fg-muted)] hover:text-rose-400"
                      title="Delete Rack"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="lg:col-span-2 rounded-xl border bg-[var(--surface)] p-5">
            {elevation ? (
              <div>
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-sm font-semibold">{elevation.rack.name} — {elevation.rack.total_u_height}U Elevation</h2>
                  <span className="text-xs text-[var(--fg-muted)]">{elevation.devices.length} mounted devices</span>
                </div>
                <div className="space-y-1 max-w-lg mx-auto p-3 rounded-xl border-2 border-[var(--border)] bg-[var(--bg)]">
                  {renderSlots()}
                </div>
              </div>
            ) : (
              <p className="text-xs text-[var(--fg-muted)] text-center py-10">Select a rack to inspect its elevation.</p>
            )}
          </div>
        </div>
      )}

      <SlideDrawer open={!!drawerDevice} onClose={() => setDrawerDevice(null)} title={drawerDevice?.name || ''} subtitle={drawerDevice?.role}>
        {drawerDevice && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div><div className="text-[var(--fg-muted)]">Primary IP</div><div className="font-mono mt-0.5">{drawerDevice.primary_ip_address || '—'}</div></div>
              <div><div className="text-[var(--fg-muted)]">Position</div><div className="mt-0.5">U{drawerDevice.rack_u_position} ({drawerDevice.rack_u_height}U)</div></div>
              <div><div className="text-[var(--fg-muted)]">Manufacturer</div><div className="mt-0.5">{drawerDevice.manufacturer || '—'}</div></div>
              <div><div className="text-[var(--fg-muted)]">Model</div><div className="mt-0.5">{drawerDevice.model || '—'}</div></div>
            </div>
            {drawerDevice.management_url && (
              <a
                href={drawerDevice.management_url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-500 text-white hover:bg-indigo-600"
              >
                Open Management UI <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
            {drawerDevice.notes && <p className="text-[var(--fg-muted)] border-t pt-3">{drawerDevice.notes}</p>}
          </div>
        )}
      </SlideDrawer>

      <Modal open={open} onClose={() => { setOpen(false); setEditing(null); }} title={editing ? `Edit ${editing.name}` : 'Add Rack'}>
        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          {error && <div className="p-2.5 rounded-lg bg-rose-500/15 text-rose-400 border border-rose-500/30">{error}</div>}
          <label className="block">
            <span className="text-[var(--fg-muted)]">Name *</span>
            <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Main 12U Rack" className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-[var(--fg-muted)]">Site *</span>
              <select required value={siteId} onChange={(e) => setSiteId(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]">
                {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Total U Height</span>
              <input required type="number" min={1} max={100} value={height} onChange={(e) => setHeight(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
            </label>
          </div>
          <label className="block">
            <span className="text-[var(--fg-muted)]">Description</span>
            <input value={description} onChange={(e) => setDescription(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
          </label>
          <CustomFieldsEditor entries={customFields} onChange={setCustomFields} />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => { setOpen(false); setEditing(null); }} className="px-3 py-1.5 rounded-lg border">Cancel</button>
            <button type="submit" className="px-3 py-1.5 rounded-lg bg-indigo-500 text-white">{editing ? 'Save Changes' : 'Create Rack'}</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
