import React, { useCallback, useEffect, useState } from 'react';
import { ExternalLink, Pencil, Plus, Trash2, Unplug } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Device, Rack, Site } from '../types';
import { Modal } from '../components/Modal';
import { ConfirmModal } from '../components/ConfirmModal';
import { SlideDrawer } from '../components/SlideDrawer';
import { Badge } from '../components/Badge';
import { EmptyState } from '../components/EmptyState';
import { toExternalHref } from '../utils/url';
import {
  CustomFieldEntry,
  CustomFieldsBadges,
  CustomFieldsEditor,
  entriesToRecord,
  recordToEntries,
} from '../components/CustomFieldsEditor';

interface RackElevationResponse {
  rack: Rack;
  devices: Device[];
  unmounted_devices?: Device[];
}

export const RacksPage: React.FC = () => {
  const { user } = useAuth();
  const toast = useToast();
  const canEdit = user?.role === 'admin' || user?.role === 'editor';

  const [racks, setRacks] = useState<Rack[]>([]);
  const [sites, setSites] = useState<Site[]>([]);
  const [allDevices, setAllDevices] = useState<Device[]>([]);
  const [selectedRackId, setSelectedRackId] = useState<number | null>(null);
  const [elevation, setElevation] = useState<RackElevationResponse | null>(null);
  const [drawerDevice, setDrawerDevice] = useState<Device | null>(null);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Rack | null>(null);
  const [deletingRack, setDeletingRack] = useState<Rack | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [error, setError] = useState('');

  // Quick-mount modal on empty U click
  const [mountTargetU, setMountTargetU] = useState<number | null>(null);
  const [mountDeviceId, setMountDeviceId] = useState('');
  const [mountHeight, setMountHeight] = useState('1');
  const [mountError, setMountError] = useState('');

  const [name, setName] = useState('');
  const [siteId, setSiteId] = useState('');
  const [height, setHeight] = useState('12');
  const [description, setDescription] = useState('');
  const [customFields, setCustomFields] = useState<CustomFieldEntry[]>([]);

  const loadElevation = useCallback(async (rackId: number) => {
    const res = await api.get<RackElevationResponse>(`/racks/${rackId}/elevation`);
    setElevation(res);
  }, []);

  const load = useCallback(
    async (preferredRackId?: number | null) => {
      const [r, s, d] = await Promise.all([
        api.get<Rack[]>('/racks'),
        api.get<Site[]>('/sites'),
        api.get<Device[]>('/devices'),
      ]);
      setRacks(r);
      setSites(s);
      setAllDevices(d);
      if (s.length > 0) {
        setSiteId((curr) => curr || String(s[0].id));
      }
      setSelectedRackId((curr) => {
        const candidate = preferredRackId !== undefined ? preferredRackId : curr;
        if (candidate && r.some((x) => x.id === candidate)) return candidate;
        return r[0]?.id ?? null;
      });
    },
    []
  );

  useEffect(() => {
    load().catch((err) => toast.error(err.message));
  }, [load]);

  useEffect(() => {
    if (!selectedRackId) {
      setElevation(null);
      return;
    }
    loadElevation(selectedRackId).catch(() => {});
  }, [selectedRackId, loadElevation]);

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
    if (!siteId) {
      setError('Create a site first before adding racks.');
      return;
    }
    setError('');
    try {
      const payload = {
        name: name.trim(),
        site_id: Number(siteId),
        total_u_height: Number(height),
        description: description.trim() || null,
        custom_fields: entriesToRecord(customFields),
      };
      if (editing) {
        await api.put(`/racks/${editing.id}`, payload);
        toast.success(`Updated rack "${payload.name}"`);
        setOpen(false);
        setEditing(null);
        await load(editing.id);
        await loadElevation(editing.id);
      } else {
        const created = await api.post<Rack>('/racks', payload);
        toast.success(`Created rack "${payload.name}"`);
        setOpen(false);
        setEditing(null);
        await load(created.id);
      }
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingRack) return;
    setDeleteBusy(true);
    try {
      const deletedId = deletingRack.id;
      await api.del(`/racks/${deletedId}`);
      toast.success(`Deleted rack "${deletingRack.name}"`);
      setDeletingRack(null);
      await load(selectedRackId === deletedId ? null : selectedRackId);
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete rack');
    } finally {
      setDeleteBusy(false);
    }
  };

  const openMountAtU = (uPos: number) => {
    if (!canEdit || !elevation) return;
    const mountable = allDevices.filter(
      (d) => d.site_id === elevation.rack.site_id && (!d.rack_id || !d.rack_u_position)
    );
    setMountError('');
    setMountTargetU(uPos);
    setMountDeviceId(mountable[0] ? String(mountable[0].id) : '');
    setMountHeight(mountable[0] ? String(mountable[0].rack_u_height || 1) : '1');
  };

  const handleQuickMount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!elevation || !mountTargetU || !mountDeviceId) return;
    setMountError('');
    try {
      await api.put(`/devices/${mountDeviceId}`, {
        rack_id: elevation.rack.id,
        rack_u_position: mountTargetU,
        rack_u_height: Number(mountHeight) || 1,
      });
      toast.success(`Mounted device at U${mountTargetU}`);
      setMountTargetU(null);
      await load(elevation.rack.id);
      await loadElevation(elevation.rack.id);
    } catch (err: any) {
      setMountError(err.message);
    }
  };

  const handleUnmountDevice = async (dev: Device) => {
    if (!canEdit || !elevation) return;
    try {
      await api.put(`/devices/${dev.id}`, {
        rack_id: null,
        rack_u_position: null,
      });
      toast.success(`Unmounted "${dev.name}" from rack`);
      setDrawerDevice(null);
      await load(elevation.rack.id);
      await loadElevation(elevation.rack.id);
    } catch (err: any) {
      toast.error(err.message || 'Failed to unmount device');
    }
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
                  className="flex-1 min-w-[120px] rounded-lg border border-indigo-500/50 bg-indigo-500/15 hover:bg-indigo-500/25 px-2.5 py-1.5 flex items-center justify-between gap-2 text-left transition-all"
                  style={
                    dev.color
                      ? {
                          borderColor: `${dev.color}88`,
                          backgroundColor: `${dev.color}20`,
                          boxShadow: `inset 3px 0 0 0 ${dev.color}`,
                        }
                      : undefined
                  }
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate">{dev.name}</div>
                    <div className="text-[10px] text-[var(--fg-muted)] truncate">
                      {[dev.manufacturer, dev.model].filter(Boolean).join(' ') || dev.role}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {dev.primary_ip_address && (
                      <span className="text-[10px] font-mono text-indigo-700 dark:text-indigo-300 hidden sm:inline">
                        {dev.primary_ip_address}
                      </span>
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
      const slotNum = u;
      rows.push(
        <div key={slotNum} className="flex items-center gap-2 h-[34px]">
          <div className="w-10 text-[11px] font-mono text-[var(--fg-muted)] text-right pr-1">U{slotNum}</div>
          {canEdit ? (
            <button
              type="button"
              onClick={() => openMountAtU(slotNum)}
              className="group flex-1 h-full rounded-lg border border-dashed border-[var(--border)] hover:border-indigo-500/50 bg-[var(--surface-2)]/35 hover:bg-indigo-500/8 flex items-center justify-between px-3 text-[10px] text-[var(--fg-muted)] transition-colors"
              title={`Mount a device at U${slotNum}`}
            >
              <span>empty</span>
              <span className="opacity-0 group-hover:opacity-100 text-[var(--accent-fg)] font-medium transition-opacity">
                + Mount at U{slotNum}
              </span>
            </button>
          ) : (
            <div className="flex-1 h-full rounded-lg border border-dashed border-[var(--border)] bg-[var(--surface-2)]/30 flex items-center px-3 text-[10px] text-[var(--fg-muted)]">
              empty
            </div>
          )}
        </div>
      );
      u -= 1;
    }
    return rows;
  };

  const mountableDevices = elevation
    ? allDevices.filter((d) => d.site_id === elevation.rack.site_id && (!d.rack_id || !d.rack_u_position))
    : [];

  const drawerWebHref = toExternalHref(drawerDevice?.management_url);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Racks &amp; Elevation</h1>
          <p className="text-xs text-[var(--fg-muted)]">
            Interactive U-slot elevation diagram — click any device to inspect or an empty slot to mount hardware
          </p>
        </div>
        {canEdit && (
          <button
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white text-xs font-medium shadow-sm active:scale-[0.98] transition-all"
          >
            <Plus className="w-3.5 h-3.5" /> Add Rack
          </button>
        )}
      </div>

      {racks.length === 0 ? (
        <EmptyState title="No racks" description="Add a rack (e.g. 12U, 42U) and assign devices to U positions." />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="space-y-2.5">
            {racks.map((r) => {
              const pct = r.total_u_height > 0 ? Math.min(100, Math.round((r.used_u / r.total_u_height) * 100)) : 0;
              return (
                <div
                  key={r.id}
                  onClick={() => setSelectedRackId(r.id)}
                  className={`p-4 rounded-2xl border cursor-pointer transition-all ${
                    selectedRackId === r.id
                      ? 'border-indigo-500 bg-indigo-500/10 shadow-sm'
                      : 'bg-[var(--surface)] card-interactive'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold">{r.name}</div>
                      <div className="text-xs text-[var(--fg-muted)] mt-0.5">
                        {r.site_name} · {r.used_u}/{r.total_u_height}U ({pct}%)
                      </div>
                      {r.description && <div className="text-xs text-[var(--fg-muted)] mt-1">{r.description}</div>}
                      <CustomFieldsBadges fields={r.custom_fields} />
                    </div>
                    {canEdit && (
                      <div className="flex items-center gap-1">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            openEdit(r);
                          }}
                          className="p-1.5 rounded-lg text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface-2)]"
                          title="Edit Rack"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setDeletingRack(r);
                          }}
                          className="p-1.5 rounded-lg text-[var(--fg-muted)] hover:text-rose-500 hover:bg-rose-500/15"
                          title="Delete Rack"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden mt-3">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${pct}%`,
                        backgroundColor: pct > 85 ? '#f43f5e' : pct > 65 ? '#f59e0b' : '#6366f1',
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="lg:col-span-2 rounded-2xl border bg-[var(--surface)] p-5 card-elevated">
            {elevation ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold">
                    {elevation.rack.name} — {elevation.rack.total_u_height}U Elevation
                  </h2>
                  <span className="text-xs text-[var(--fg-muted)]">{elevation.devices.length} mounted devices</span>
                </div>
                <div className="space-y-1 max-w-lg mx-auto p-3 rounded-xl border-2 border-[var(--border)] bg-[var(--bg)]">
                  {renderSlots()}
                </div>
                {elevation.unmounted_devices && elevation.unmounted_devices.length > 0 && (
                  <div className="max-w-lg mx-auto pt-2 border-t space-y-1.5">
                    <div className="text-[11px] font-medium text-[var(--fg-muted)]">
                      Zero-U / Unpositioned Rack Hardware ({elevation.unmounted_devices.length})
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {elevation.unmounted_devices.map((ud) => (
                        <button
                          key={ud.id}
                          type="button"
                          onClick={() => setDrawerDevice(ud)}
                          className="px-2.5 py-1 rounded-lg border bg-[var(--surface-2)] hover:border-indigo-500/40 text-xs font-medium"
                        >
                          {ud.name} <span className="text-[var(--fg-muted)]">({ud.role})</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-[var(--fg-muted)] text-center py-10">Select a rack to inspect its elevation.</p>
            )}
          </div>
        </div>
      )}

      <SlideDrawer
        open={!!drawerDevice}
        onClose={() => setDrawerDevice(null)}
        title={drawerDevice?.name || ''}
        subtitle={drawerDevice?.role}
      >
        {drawerDevice && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className="text-[var(--fg-muted)]">Primary IP</div>
                <div className="font-mono mt-0.5">{drawerDevice.primary_ip_address || '—'}</div>
              </div>
              <div>
                <div className="text-[var(--fg-muted)]">Position</div>
                <div className="mt-0.5">
                  {drawerDevice.rack_u_position
                    ? `U${drawerDevice.rack_u_position} (${drawerDevice.rack_u_height}U)`
                    : 'Unpositioned (0U)'}
                </div>
              </div>
              <div>
                <div className="text-[var(--fg-muted)]">Manufacturer</div>
                <div className="mt-0.5">{drawerDevice.manufacturer || '—'}</div>
              </div>
              <div>
                <div className="text-[var(--fg-muted)]">Model</div>
                <div className="mt-0.5">{drawerDevice.model || '—'}</div>
              </div>
            </div>
            <CustomFieldsBadges fields={drawerDevice.custom_fields} />
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {drawerWebHref && (
                <a
                  href={drawerWebHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-500 text-white hover:bg-indigo-600 font-medium"
                >
                  Open Management UI <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
              {canEdit && (
                <button
                  type="button"
                  onClick={() => handleUnmountDevice(drawerDevice)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-rose-500/40 text-rose-600 dark:text-rose-400 hover:bg-rose-500/15"
                >
                  <Unplug className="w-3.5 h-3.5" /> Unmount from Rack
                </button>
              )}
            </div>
            {drawerDevice.notes && <p className="text-[var(--fg-muted)] border-t pt-3">{drawerDevice.notes}</p>}
          </div>
        )}
      </SlideDrawer>

      {/* Quick Mount Device Modal */}
      <Modal
        open={mountTargetU !== null}
        onClose={() => setMountTargetU(null)}
        title={`Mount Hardware at U${mountTargetU}`}
      >
        {mountableDevices.length === 0 ? (
          <div className="space-y-3 text-xs">
            <p className="text-[var(--fg-muted)]">
              All devices in this site are already mounted in a rack U-slot. Add a device on the Devices page first.
            </p>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setMountTargetU(null)}
                className="px-3 py-1.5 rounded-lg border hover:bg-[var(--surface-2)]"
              >
                Close
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleQuickMount} className="space-y-3 text-xs">
            {mountError && (
              <div className="p-2.5 rounded-lg bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30">
                {mountError}
              </div>
            )}
            <label className="block">
              <span className="text-[var(--fg-muted)]">Device *</span>
              <select
                required
                value={mountDeviceId}
                onChange={(e) => {
                  const id = e.target.value;
                  setMountDeviceId(id);
                  const dev = mountableDevices.find((d) => String(d.id) === id);
                  if (dev) setMountHeight(String(dev.rack_u_height || 1));
                }}
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]"
              >
                {mountableDevices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.role})
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Height (U)</span>
              <input
                required
                type="number"
                min={1}
                value={mountHeight}
                onChange={(e) => setMountHeight(e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] outline-none"
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setMountTargetU(null)}
                className="px-3 py-1.5 rounded-lg border hover:bg-[var(--surface-2)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-3.5 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white font-medium"
              >
                Mount at U{mountTargetU}
              </button>
            </div>
          </form>
        )}
      </Modal>

      <Modal
        open={open}
        onClose={() => {
          setOpen(false);
          setEditing(null);
        }}
        title={editing ? `Edit ${editing.name}` : 'Add Rack'}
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
              placeholder="Main 12U Rack"
              className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] outline-none"
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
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
            <label className="block">
              <span className="text-[var(--fg-muted)]">Total U Height</span>
              <input
                required
                type="number"
                min={1}
                max={100}
                value={height}
                onChange={(e) => setHeight(e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] outline-none"
              />
            </label>
          </div>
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
            <button
              type="submit"
              className="px-3.5 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white font-medium"
            >
              {editing ? 'Save Changes' : 'Create Rack'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={!!deletingRack}
        title={deletingRack ? `Delete rack "${deletingRack.name}"?` : 'Delete Rack'}
        description="Devices mounted in this rack will NOT be deleted — they will simply be unmounted."
        busy={deleteBusy}
        onConfirm={handleConfirmDelete}
        onClose={() => setDeletingRack(null)}
      />
    </div>
  );
};
