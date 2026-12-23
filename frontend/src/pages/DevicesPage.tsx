import React, { useEffect, useState } from 'react';
import { Cpu, ExternalLink, Layers, List, Pencil, Plus, Server, SlidersHorizontal, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import { Device, DeviceRole, DeviceRoleOption, Rack, Site } from '../types';
import { Badge } from '../components/Badge';
import { Modal } from '../components/Modal';
import { EmptyState } from '../components/EmptyState';
import { CreatableSelect } from '../components/CreatableSelect';
import { ManageRolesModal } from '../components/ManageRolesModal';
import {
  CustomFieldEntry,
  CustomFieldsBadges,
  CustomFieldsEditor,
  entriesToRecord,
  recordToEntries,
} from '../components/CustomFieldsEditor';

const PRESET_ROLES: DeviceRole[] = [
  'router', 'switch', 'firewall', 'ap', 'server', 'vm', 'lxc', 'container', 'nas', 'iot', 'workstation', 'ups', 'pdu', 'camera', 'other',
];

const VIRTUAL_ROLES = new Set(['vm', 'lxc', 'container', 'docker', 'pod', 'k8s', 'kubernetes', 'virtual', 'jail']);

function isVirtualDevice(d: Device): boolean {
  return VIRTUAL_ROLES.has(d.role.toLowerCase()) || Boolean(d.parent_device_id);
}

function shortUrlLabel(url: string): string {
  return url.replace(/^https?:\/\//i, '').replace(/\/$/, '');
}

export const DevicesPage: React.FC = () => {
  const [devices, setDevices] = useState<Device[]>([]);
  const [sites, setSites] = useState<Site[]>([]);
  const [racks, setRacks] = useState<Rack[]>([]);
  const [roleOptions, setRoleOptions] = useState<DeviceRoleOption[]>([]);
  const [rolesLoaded, setRolesLoaded] = useState(false);
  const [manageRolesOpen, setManageRolesOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [viewMode, setViewMode] = useState<'grouped' | 'unified'>('grouped');
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Device | null>(null);
  const [error, setError] = useState('');

  const [name, setName] = useState('');
  const [role, setRole] = useState<DeviceRole>('server');
  const [siteId, setSiteId] = useState('');
  const [rackId, setRackId] = useState('');
  const [rackUPos, setRackUPos] = useState('');
  const [rackUHeight, setRackUHeight] = useState('1');
  const [parentId, setParentId] = useState('');
  const [manufacturer, setManufacturer] = useState('');
  const [model, setModel] = useState('');
  const [mgmtUrl, setMgmtUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [customFields, setCustomFields] = useState<CustomFieldEntry[]>([]);

  const load = async () => {
    const [d, s, r, ro] = await Promise.all([
      api.get<Device[]>('/devices'),
      api.get<Site[]>('/sites'),
      api.get<Rack[]>('/racks'),
      api.get<DeviceRoleOption[]>('/devices/roles'),
    ]);
    setDevices(d);
    setSites(s);
    setRacks(r);
    setRoleOptions(ro);
    setRolesLoaded(true);
    if (!siteId && s.length > 0) setSiteId(String(s[0].id));
    return ro;
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const openCreate = () => {
    setError('');
    setEditing(null);
    setName('');
    setRole(roleOptions[0]?.name ?? '');
    setSiteId(sites[0] ? String(sites[0].id) : '');
    setRackId('');
    setRackUPos('');
    setRackUHeight('1');
    setParentId('');
    setManufacturer('');
    setModel('');
    setMgmtUrl('');
    setNotes('');
    setCustomFields([]);
    setOpen(true);
  };

  const openEdit = (d: Device) => {
    setError('');
    setEditing(d);
    setName(d.name);
    setRole(d.role);
    setSiteId(String(d.site_id));
    setRackId(d.rack_id ? String(d.rack_id) : '');
    setRackUPos(d.rack_u_position ? String(d.rack_u_position) : '');
    setRackUHeight(String(d.rack_u_height || 1));
    setParentId(d.parent_device_id ? String(d.parent_device_id) : '');
    setManufacturer(d.manufacturer || '');
    setModel(d.model || '');
    setMgmtUrl(d.management_url || '');
    setNotes(d.notes || '');
    setCustomFields(recordToEntries(d.custom_fields));
    setOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const payload = {
        name,
        role,
        site_id: Number(siteId),
        rack_id: rackId ? Number(rackId) : null,
        rack_u_position: rackUPos ? Number(rackUPos) : null,
        rack_u_height: Number(rackUHeight) || 1,
        parent_device_id: parentId ? Number(parentId) : null,
        manufacturer: manufacturer || null,
        model: model || null,
        management_url: mgmtUrl || null,
        notes: notes || null,
        custom_fields: entriesToRecord(customFields),
      };
      if (editing) {
        await api.put(`/devices/${editing.id}`, payload);
      } else {
        await api.post('/devices', payload);
      }
      setOpen(false);
      setEditing(null);
      await load();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleDelete = async (id: number) => {
    if (!confirm('Delete this device?')) return;
    await api.del(`/devices/${id}`);
    await load();
  };

  const managedRoleNames = rolesLoaded ? roleOptions.map((r) => r.name) : PRESET_ROLES;
  const availableRoles = Array.from(new Set([...managedRoleNames, ...devices.map((d) => d.role)]));

  const filtered = devices.filter(
    (d) =>
      (!roleFilter || d.role === roleFilter) &&
      (d.name.toLowerCase().includes(search.toLowerCase()) ||
        (d.primary_ip_address || '').includes(search) ||
        (d.model || '').toLowerCase().includes(search.toLowerCase()) ||
        (d.management_url || '').toLowerCase().includes(search.toLowerCase()))
  );

  const physicalDevices = filtered.filter((d) => !isVirtualDevice(d));
  const virtualDevices = filtered.filter((d) => isVirtualDevice(d));

  const renderDeviceTable = (rows: Device[], variant: 'all' | 'physical' | 'virtual') => (
    <div className="rounded-xl border bg-[var(--surface)] overflow-x-auto">
      <table className="w-full text-left text-xs">
        <thead className="border-b bg-[var(--surface-2)]/60 text-[var(--fg-muted)]">
          <tr>
            <th className="px-4 py-2.5 font-medium">Name</th>
            <th className="px-4 py-2.5 font-medium">Role</th>
            <th className="px-4 py-2.5 font-medium">Primary IP</th>
            <th className="px-4 py-2.5 font-medium">Access Link</th>
            {variant !== 'virtual' && <th className="px-4 py-2.5 font-medium">Site / Rack</th>}
            {variant !== 'virtual' && <th className="px-4 py-2.5 font-medium">Hardware</th>}
            {variant !== 'physical' && <th className="px-4 py-2.5 font-medium">Host / Parent</th>}
            {variant === 'virtual' && <th className="px-4 py-2.5 font-medium">Site</th>}
            <th className="px-4 py-2.5 font-medium text-right">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((d) => {
            const virtual = isVirtualDevice(d);
            return (
              <tr
                key={d.id}
                className={`hover:bg-[var(--surface-2)]/40 ${
                  virtual ? 'border-l-2 border-l-cyan-500/60' : 'border-l-2 border-l-indigo-500/50'
                }`}
              >
                <td className="px-4 py-2.5 font-medium">
                  <div className="flex items-center gap-2">
                    <span
                      className={`w-5 h-5 rounded flex items-center justify-center shrink-0 ${
                        virtual
                          ? 'border border-dashed border-cyan-500/60 bg-cyan-500/10 text-cyan-400'
                          : 'border border-indigo-500/30 bg-indigo-500/10 text-indigo-400'
                      }`}
                      title={virtual ? 'Virtual / Logical' : 'Physical Hardware'}
                    >
                      {virtual ? <Cpu className="w-3 h-3" /> : <Server className="w-3 h-3" />}
                    </span>
                    <span>{d.name}</span>
                    {variant === 'all' && (
                      <span
                        className={`text-[9px] font-medium px-1.5 py-0.5 rounded ${
                          virtual
                            ? 'border border-dashed border-cyan-500/40 bg-cyan-500/10 text-cyan-300'
                            : 'bg-indigo-500/10 text-indigo-300'
                        }`}
                      >
                        {virtual ? 'Virtual' : 'Physical'}
                      </span>
                    )}
                  </div>
                  <CustomFieldsBadges fields={d.custom_fields} />
                </td>
                <td className="px-4 py-2.5">
                  <Badge label={d.role} tone={virtual ? 'dhcp' : 'static'} />
                </td>
                <td className="px-4 py-2.5 font-mono">{d.primary_ip_address || '—'}</td>
                <td className="px-4 py-2.5">
                  {d.management_url ? (
                    <a
                      href={d.management_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-indigo-500/30 bg-indigo-500/10 text-indigo-400 hover:bg-indigo-500/20 font-mono text-[11px] max-w-[200px]"
                      title={d.management_url}
                    >
                      <ExternalLink className="w-3 h-3 shrink-0" />
                      <span className="truncate">{shortUrlLabel(d.management_url)}</span>
                    </a>
                  ) : (
                    <span className="text-[var(--fg-muted)]">—</span>
                  )}
                </td>
                {variant !== 'virtual' && (
                  <td className="px-4 py-2.5">
                    {d.site_name}
                    {d.rack_name && (
                      <div className="text-[11px] text-[var(--fg-muted)]">
                        {d.rack_name}{d.rack_u_position ? ` · U${d.rack_u_position}` : ''}
                      </div>
                    )}
                  </td>
                )}
                {variant !== 'virtual' && (
                  <td className="px-4 py-2.5 text-[var(--fg-muted)]">
                    {[d.manufacturer, d.model].filter(Boolean).join(' ') || '—'}
                  </td>
                )}
                {variant !== 'physical' && (
                  <td className="px-4 py-2.5 text-[var(--fg-muted)]">{d.parent_device_name || '—'}</td>
                )}
                {variant === 'virtual' && <td className="px-4 py-2.5 text-[var(--fg-muted)]">{d.site_name}</td>}
                <td className="px-4 py-2.5 text-right whitespace-nowrap">
                  <button onClick={() => openEdit(d)} className="inline-flex p-1.5 rounded hover:bg-[var(--surface-2)] text-[var(--fg-muted)] hover:text-[var(--fg)]" title="Edit device">
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button onClick={() => handleDelete(d.id)} className="inline-flex p-1.5 rounded hover:bg-rose-500/15 text-[var(--fg-muted)] hover:text-rose-400" title="Delete device">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Devices &amp; Hardware</h1>
          <p className="text-xs text-[var(--fg-muted)]">Physical hardware, hypervisors, VMs, LXCs, and containers with direct WebGUI links</p>
        </div>
        <button
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white text-xs font-medium"
        >
          <Plus className="w-3.5 h-3.5" /> Add Device
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search devices or URLs..."
            className="w-full sm:w-64 px-3 py-2 rounded-lg border bg-[var(--surface)] text-xs outline-none focus:border-indigo-500"
          />
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="px-3 py-2 rounded-lg border bg-[var(--surface)] text-xs outline-none"
          >
            <option value="">All roles</option>
            {availableRoles.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </div>

        <div className="inline-flex rounded-lg border bg-[var(--surface)] p-0.5 text-xs">
          <button
            onClick={() => setViewMode('grouped')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md font-medium transition-colors ${
              viewMode === 'grouped' ? 'bg-indigo-500 text-white' : 'text-[var(--fg-muted)] hover:text-[var(--fg)]'
            }`}
          >
            <Layers className="w-3.5 h-3.5" /> Grouped
          </button>
          <button
            onClick={() => setViewMode('unified')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md font-medium transition-colors ${
              viewMode === 'unified' ? 'bg-indigo-500 text-white' : 'text-[var(--fg-muted)] hover:text-[var(--fg)]'
            }`}
          >
            <List className="w-3.5 h-3.5" /> All in One
          </button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState title="No devices" description="Add routers, switches, servers, VMs, LXCs, or containers to populate your inventory." />
      ) : viewMode === 'unified' ? (
        renderDeviceTable(filtered, 'all')
      ) : (
        <div className="space-y-5">
          <section className="space-y-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center justify-center w-6 h-6 rounded-md border border-indigo-500/30 bg-indigo-500/10 text-indigo-400">
                <Server className="w-3.5 h-3.5" />
              </span>
              <h2 className="text-sm font-semibold">Physical Hardware</h2>
              <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-[var(--surface-2)] text-[var(--fg-muted)]">
                {physicalDevices.length}
              </span>
            </div>
            {physicalDevices.length === 0 ? (
              <div className="rounded-xl border border-dashed bg-[var(--surface)]/50 p-4 text-xs text-[var(--fg-muted)]">
                No physical devices match the current filter.
              </div>
            ) : (
              renderDeviceTable(physicalDevices, 'physical')
            )}
          </section>

          <section className="space-y-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center justify-center w-6 h-6 rounded-md border border-dashed border-cyan-500/60 bg-cyan-500/10 text-cyan-400">
                <Cpu className="w-3.5 h-3.5" />
              </span>
              <h2 className="text-sm font-semibold">Virtual &amp; Logical (VMs, LXCs, Containers)</h2>
              <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-[var(--surface-2)] text-[var(--fg-muted)]">
                {virtualDevices.length}
              </span>
            </div>
            {virtualDevices.length === 0 ? (
              <div className="rounded-xl border border-dashed bg-[var(--surface)]/50 p-4 text-xs text-[var(--fg-muted)]">
                No VMs, LXCs, or containers match the current filter.
              </div>
            ) : (
              renderDeviceTable(virtualDevices, 'virtual')
            )}
          </section>
        </div>
      )}

      <Modal open={open} onClose={() => { setOpen(false); setEditing(null); }} title={editing ? `Edit ${editing.name}` : 'Add Device'} maxWidth="max-w-xl">
        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          {error && <div className="p-2.5 rounded-lg bg-rose-500/15 text-rose-400 border border-rose-500/30">{error}</div>}
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-[var(--fg-muted)]">Name *</span>
              <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="pve-02" className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
            </label>
            <label className="block">
              <div className="flex items-center justify-between">
                <span className="text-[var(--fg-muted)]">Role</span>
                <button
                  type="button"
                  onClick={() => setManageRolesOpen(true)}
                  className="inline-flex items-center gap-1 text-[10px] text-indigo-400 hover:underline"
                  title="Add, rename, or delete role options"
                >
                  <SlidersHorizontal className="w-2.5 h-2.5" /> Manage
                </button>
              </div>
              <CreatableSelect
                required
                value={role}
                onChange={setRole}
                options={managedRoleNames}
                placeholder="e.g. firewall, ups, pdu..."
              />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Site *</span>
              <select required value={siteId} onChange={(e) => setSiteId(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]">
                {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Parent Hypervisor</span>
              <select value={parentId} onChange={(e) => setParentId(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]">
                <option value="">None</option>
                {devices.filter((d) => d.id !== editing?.id).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Rack</span>
              <select value={rackId} onChange={(e) => setRackId(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]">
                <option value="">None</option>
                {racks.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block" title="Bottom rack unit slot where this device starts (1 = bottom of rack)">
                <span className="text-[var(--fg-muted)]">Rack U Position</span>
                <input type="number" min={1} value={rackUPos} onChange={(e) => setRackUPos(e.target.value)} placeholder="e.g. 5" className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
              </label>
              <label className="block" title="Number of rack units (U) the device occupies">
                <span className="text-[var(--fg-muted)]">Height (U)</span>
                <input type="number" min={1} value={rackUHeight} onChange={(e) => setRackUHeight(e.target.value)} placeholder="1" className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
              </label>
            </div>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Manufacturer</span>
              <input value={manufacturer} onChange={(e) => setManufacturer(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Model</span>
              <input value={model} onChange={(e) => setModel(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
            </label>
            <label className="block col-span-2">
              <span className="text-[var(--fg-muted)]">Access URL / Management WebGUI</span>
              <input value={mgmtUrl} onChange={(e) => setMgmtUrl(e.target.value)} placeholder="https://10.10.30.10:8006" className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-mono" />
            </label>
            <label className="block col-span-2">
              <span className="text-[var(--fg-muted)]">Notes</span>
              <input value={notes} onChange={(e) => setNotes(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
            </label>
          </div>
          <CustomFieldsEditor entries={customFields} onChange={setCustomFields} />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => { setOpen(false); setEditing(null); }} className="px-3 py-1.5 rounded-lg border hover:bg-[var(--surface-2)]">Cancel</button>
            <button type="submit" className="px-3 py-1.5 rounded-lg bg-indigo-500 text-white hover:bg-indigo-600">{editing ? 'Save Changes' : 'Create Device'}</button>
          </div>
        </form>
      </Modal>

      <ManageRolesModal
        open={manageRolesOpen}
        roles={roleOptions}
        onClose={() => setManageRolesOpen(false)}
        onChanged={async (renamedFrom, renamedTo) => {
          const updatedRoles = await load();
          if (renamedFrom && renamedTo && role === renamedFrom) {
            setRole(renamedTo);
          } else if (role && !updatedRoles.some((r) => r.name === role) && !editing) {
            setRole(updatedRoles[0]?.name ?? '');
          }
        }}
      />
    </div>
  );
};
