import React, { useEffect, useState } from 'react';
import { ExternalLink, Plus, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import { Device, Rack, Site } from '../types';
import { Modal } from '../components/Modal';
import { SlideDrawer } from '../components/SlideDrawer';
import { Badge } from '../components/Badge';
import { EmptyState } from '../components/EmptyState';

export const RacksPage: React.FC = () => {
  const [racks, setRacks] = useState<Rack[]>([]);
  const [sites, setSites] = useState<Site[]>([]);
  const [selectedRackId, setSelectedRackId] = useState<number | null>(null);
  const [elevation, setElevation] = useState<{ rack: Rack; devices: Device[] } | null>(null);
  const [drawerDevice, setDrawerDevice] = useState<Device | null>(null);
  const [open, setOpen] = useState(false);

  const [name, setName] = useState('');
  const [siteId, setSiteId] = useState('');
  const [height, setHeight] = useState('12');
  const [description, setDescription] = useState('');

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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.post('/racks', { name, site_id: Number(siteId), total_u_height: Number(height), description: description || null });
    setOpen(false);
    setName(''); setDescription('');
    await load();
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
    const occupied = new Map<number, Device>();
    elevation.devices.forEach((d) => {
      if (d.rack_u_position) {
        for (let u = d.rack_u_position; u < d.rack_u_position + d.rack_u_height; u++) {
          occupied.set(u, d);
        }
      }
    });

    const rows: React.ReactNode[] = [];
    let u = total;
    while (u >= 1) {
      const dev = occupied.get(u);
      if (dev && dev.rack_u_position != null) {
        const startU = dev.rack_u_position;
        const topU = startU + dev.rack_u_height - 1;
        if (u === topU) {
          rows.push(
            <div key={u} className="flex items-stretch gap-2" style={{ minHeight: `${dev.rack_u_height * 34}px` }}>
              <div className="w-10 text-[11px] font-mono text-[var(--fg-muted)] flex flex-col justify-center items-end pr-1">
                <span>U{topU}</span>
                {dev.rack_u_height > 1 && <span>U{dev.rack_u_position}</span>}
              </div>
              <button
                onClick={() => setDrawerDevice(dev)}
                className="flex-1 rounded-md border border-indigo-500/50 bg-indigo-500/15 hover:bg-indigo-500/25 px-3 py-1.5 flex items-center justify-between text-left transition-colors"
              >
                <div>
                  <div className="text-xs font-semibold">{dev.name}</div>
                  <div className="text-[10px] text-[var(--fg-muted)]">
                    {[dev.manufacturer, dev.model].filter(Boolean).join(' ') || dev.role}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {dev.primary_ip_address && <span className="text-[11px] font-mono text-indigo-300">{dev.primary_ip_address}</span>}
                  <Badge label={`${dev.rack_u_height}U`} tone="static" />
                </div>
              </button>
            </div>
          );
          u -= dev.rack_u_height;
          continue;
        }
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
          onClick={() => setOpen(true)}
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
                  </div>
                  <button
                    onClick={(e) => { e.stopPropagation(); handleDelete(r.id); }}
                    className="p-1 text-[var(--fg-muted)] hover:text-rose-400"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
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

      <Modal open={open} onClose={() => setOpen(false)} title="Add Rack">
        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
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
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setOpen(false)} className="px-3 py-1.5 rounded-lg border">Cancel</button>
            <button type="submit" className="px-3 py-1.5 rounded-lg bg-indigo-500 text-white">Create Rack</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
