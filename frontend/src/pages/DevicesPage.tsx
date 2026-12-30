import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Copy,
  Cpu,
  Database,
  ExternalLink,
  Layers,
  List,
  Pencil,
  Plus,
  Receipt,
  RotateCcw,
  Server,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useHardwareSettings } from '../context/HardwareSettingsContext';
import { Device, DeviceRole, DeviceRoleOption, IPAddress, Rack, Site } from '../types';
import { Badge } from '../components/Badge';
import { Modal } from '../components/Modal';
import { ConfirmModal } from '../components/ConfirmModal';
import { EmptyState } from '../components/EmptyState';
import { CreatableSelect } from '../components/CreatableSelect';
import { ManageRolesModal } from '../components/ManageRolesModal';
import { CARD_COLOR_SWATCHES } from '../components/topology/CanvasNodes';
import { copyToClipboard, toExternalHref } from '../utils/url';
import {
  CustomFieldEntry,
  CustomFieldsBadges,
  CustomFieldsEditor,
  entriesToRecord,
  recordToEntries,
} from '../components/CustomFieldsEditor';

const PRESET_ROLES: DeviceRole[] = [
  'router',
  'switch',
  'firewall',
  'ap',
  'server',
  'vm',
  'lxc',
  'container',
  'nas',
  'iot',
  'workstation',
  'ups',
  'pdu',
  'camera',
  'other',
];

const VIRTUAL_ROLES = new Set(['vm', 'lxc', 'container', 'docker', 'pod', 'k8s', 'kubernetes', 'virtual', 'jail']);

function isVirtualDevice(d: Device): boolean {
  return VIRTUAL_ROLES.has(d.role.toLowerCase()) || Boolean(d.parent_device_id);
}

function shortUrlLabel(url: string): string {
  return url.replace(/^https?:\/\//i, '').replace(/\/$/, '');
}

export const DevicesPage: React.FC = () => {
  const { user } = useAuth();
  const toast = useToast();
  const { formatCurrency, getOptionNames } = useHardwareSettings();
  const canEdit = user?.role === 'admin' || user?.role === 'editor';

  const [devices, setDevices] = useState<Device[]>([]);
  const [sites, setSites] = useState<Site[]>([]);
  const [racks, setRacks] = useState<Rack[]>([]);
  const [ips, setIps] = useState<IPAddress[]>([]);
  const [roleOptions, setRoleOptions] = useState<DeviceRoleOption[]>([]);
  const [rolesLoaded, setRolesLoaded] = useState(false);
  const [manageRolesOpen, setManageRolesOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [viewMode, setViewMode] = useState<'grouped' | 'unified'>('grouped');
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Device | null>(null);
  const [deletingDevice, setDeletingDevice] = useState<Device | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [error, setError] = useState('');

  const [name, setName] = useState('');
  const [role, setRole] = useState<DeviceRole>('server');
  const [siteId, setSiteId] = useState('');
  const [rackId, setRackId] = useState('');
  const [rackUPos, setRackUPos] = useState('');
  const [rackUHeight, setRackUHeight] = useState('1');
  const [parentId, setParentId] = useState('');
  const [primaryIpId, setPrimaryIpId] = useState('');
  const [color, setColor] = useState('');
  const [manufacturer, setManufacturer] = useState('');
  const [model, setModel] = useState('');
  const [serialNumber, setSerialNumber] = useState('');
  const [macAddress, setMacAddress] = useState('');
  const [mgmtUrl, setMgmtUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [devStatus, setDevStatus] = useState('Active');
  const [hardwareType, setHardwareType] = useState('');
  const [osName, setOsName] = useState('');
  const [locationNote, setLocationNote] = useState('');
  const [customFields, setCustomFields] = useState<CustomFieldEntry[]>([]);

  const load = async () => {
    const [d, s, r, ro, ipList] = await Promise.all([
      api.get<Device[]>('/devices'),
      api.get<Site[]>('/sites'),
      api.get<Rack[]>('/racks'),
      api.get<DeviceRoleOption[]>('/devices/roles'),
      api.get<IPAddress[]>('/ips'),
    ]);
    setDevices(d);
    setSites(s);
    setRacks(r);
    setRoleOptions(ro);
    setIps(ipList);
    setRolesLoaded(true);
    if (!siteId && s.length > 0) setSiteId(String(s[0].id));
    return ro;
  };

  useEffect(() => {
    load().catch((err) => toast.error(err.message));
  }, []);

  const siteRacks = useMemo(
    () => racks.filter((r) => String(r.site_id) === siteId),
    [racks, siteId]
  );

  const eligiblePrimaryIps = useMemo(() => {
    if (editing) {
      return ips.filter((ip) => ip.device_id === editing.id || ip.device_id === null);
    }
    return ips.filter((ip) => ip.device_id === null);
  }, [ips, editing]);

  const handleSiteChange = (nextSiteId: string) => {
    setSiteId(nextSiteId);
    if (rackId && !racks.some((r) => String(r.id) === rackId && String(r.site_id) === nextSiteId)) {
      setRackId('');
      setRackUPos('');
    }
  };

  const openCreate = () => {
    setError('');
    setEditing(null);
    setName('');
    setRole(roleOptions[0]?.name ?? 'server');
    setSiteId(sites[0] ? String(sites[0].id) : '');
    setRackId('');
    setRackUPos('');
    setRackUHeight('1');
    setParentId('');
    setPrimaryIpId('');
    setColor('');
    setManufacturer('');
    setModel('');
    setSerialNumber('');
    setMacAddress('');
    setMgmtUrl('');
    setNotes('');
    setDevStatus('Active');
    setHardwareType('');
    setOsName('');
    setLocationNote('');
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
    setPrimaryIpId(d.primary_ip_id ? String(d.primary_ip_id) : '');
    setColor(d.color || '');
    setManufacturer(d.manufacturer || '');
    setModel(d.model || '');
    setSerialNumber(d.serial_number || '');
    setMacAddress(d.mac_address || '');
    setMgmtUrl(d.management_url || '');
    setNotes(d.notes || '');
    setDevStatus(d.status || 'Active');
    setHardwareType(d.hardware_type || '');
    setOsName(d.os || '');
    setLocationNote(d.location || '');
    setCustomFields(recordToEntries(d.custom_fields));
    setOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!siteId) {
      setError('Create a site first before adding devices.');
      return;
    }
    setError('');
    try {
      const payload = {
        name: name.trim(),
        role,
        site_id: Number(siteId),
        rack_id: rackId ? Number(rackId) : null,
        rack_u_position: rackId && rackUPos ? Number(rackUPos) : null,
        rack_u_height: Number(rackUHeight) || 1,
        parent_device_id: parentId ? Number(parentId) : null,
        primary_ip_id: primaryIpId ? Number(primaryIpId) : null,
        color: color || null,
        manufacturer: manufacturer.trim() || null,
        model: model.trim() || null,
        serial_number: serialNumber.trim() || null,
        mac_address: macAddress.trim() || null,
        management_url: mgmtUrl.trim() || null,
        notes: notes.trim() || null,
        status: devStatus || 'Active',
        hardware_type: hardwareType.trim() || null,
        os: osName.trim() || null,
        location: locationNote.trim() || null,
        custom_fields: entriesToRecord(customFields),
      };
      if (editing) {
        await api.put(`/devices/${editing.id}`, payload);
        toast.success(`Updated device "${payload.name}"`);
      } else {
        await api.post('/devices', payload);
        toast.success(`Created device "${payload.name}"`);
      }
      setOpen(false);
      setEditing(null);
      await load();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingDevice) return;
    setDeleteBusy(true);
    try {
      await api.del(`/devices/${deletingDevice.id}`);
      toast.success(`Deleted device "${deletingDevice.name}"`);
      setDeletingDevice(null);
      await load();
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete device');
    } finally {
      setDeleteBusy(false);
    }
  };

  const managedRoleNames = rolesLoaded ? roleOptions.map((r) => r.name) : PRESET_ROLES;
  const availableRoles = Array.from(new Set([...managedRoleNames, ...devices.map((d) => d.role)]));

  const filtered = devices.filter(
    (d) =>
      (!roleFilter || d.role === roleFilter) &&
      (d.name.toLowerCase().includes(search.toLowerCase()) ||
        (d.primary_ip_address || '').includes(search) ||
        (d.mac_address || '').toLowerCase().includes(search.toLowerCase()) ||
        (d.model || '').toLowerCase().includes(search.toLowerCase()) ||
        (d.parent_device_name || '').toLowerCase().includes(search.toLowerCase()) ||
        (d.management_url || '').toLowerCase().includes(search.toLowerCase()))
  );

  const physicalDevices = filtered.filter((d) => !isVirtualDevice(d));
  const virtualDevices = filtered.filter((d) => isVirtualDevice(d));

  const renderDeviceTable = (rows: Device[], variant: 'all' | 'physical' | 'virtual') => (
    <div className="rounded-2xl border bg-[var(--surface)] overflow-x-auto card-elevated">
      <table className="w-full text-left text-xs">
        <thead className="border-b bg-[var(--surface-2)]/60 text-[var(--fg-muted)]">
          <tr>
            <th className="px-4 py-2.5 font-medium">Name</th>
            <th className="px-4 py-2.5 font-medium">Role</th>
            <th className="px-4 py-2.5 font-medium">Primary IP</th>
            <th className="px-4 py-2.5 font-medium">MAC Address</th>
            <th className="px-4 py-2.5 font-medium">Access Link</th>
            {variant !== 'virtual' && <th className="px-4 py-2.5 font-medium">Site / Rack</th>}
            {variant !== 'virtual' && <th className="px-4 py-2.5 font-medium">Hardware</th>}
            {variant !== 'physical' && <th className="px-4 py-2.5 font-medium">Host / Parent</th>}
            {variant === 'virtual' && <th className="px-4 py-2.5 font-medium">Site</th>}
            {canEdit && <th className="px-4 py-2.5 font-medium text-right">Actions</th>}
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((d) => {
            const virtual = isVirtualDevice(d);
            const webHref = toExternalHref(d.management_url);
            return (
              <tr
                key={d.id}
                className={`hover:bg-[var(--surface-2)]/45 transition-colors ${
                  virtual ? 'border-l-2 border-l-cyan-500/60' : 'border-l-2 border-l-indigo-500/50'
                }`}
                style={d.color ? { borderLeftColor: d.color } : undefined}
              >
                <td className="px-4 py-2.5 font-medium">
                  <div className="flex items-center gap-2">
                    <span
                      className={`w-5 h-5 rounded flex items-center justify-center shrink-0 ${
                        virtual
                          ? 'border border-dashed border-cyan-500/60 bg-cyan-500/10 text-cyan-600 dark:text-cyan-400'
                          : 'border border-indigo-500/30 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400'
                      }`}
                      style={
                        d.color
                          ? {
                              borderColor: `${d.color}88`,
                              backgroundColor: `${d.color}22`,
                              color: d.color,
                            }
                          : undefined
                      }
                      title={virtual ? 'Virtual / Logical' : 'Physical Hardware'}
                    >
                      {virtual ? <Cpu className="w-3 h-3" /> : <Server className="w-3 h-3" />}
                    </span>
                    <span>{d.name}</span>
                    {d.child_count > 0 && (
                      <button
                        type="button"
                        onClick={() => setSearch(d.name)}
                        className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[var(--surface-2)] text-[var(--fg-muted)] hover:text-[var(--fg)]"
                        title={`${d.child_count} guest VMs/LXCs hosted — click to filter`}
                      >
                        {d.child_count} guests
                      </button>
                    )}
                    {variant === 'all' && (
                      <span
                        className={`text-[9px] font-semibold px-1.5 py-0.5 rounded ${
                          virtual
                            ? 'border border-dashed border-cyan-500/40 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300'
                            : 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-300'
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
                <td className="px-4 py-2.5 font-mono">
                  {d.primary_ip_address ? (
                    <span className="inline-flex items-center gap-1">
                      <span>{d.primary_ip_address}</span>
                      <button
                        type="button"
                        onClick={async () => {
                          if (await copyToClipboard(d.primary_ip_address!)) {
                            toast.info(`Copied ${d.primary_ip_address}`);
                          }
                        }}
                        className="p-0.5 rounded text-[var(--fg-muted)] hover:text-[var(--fg)] opacity-60 hover:opacity-100"
                        title="Copy IP"
                      >
                        <Copy className="w-3 h-3" />
                      </button>
                    </span>
                  ) : (
                    '—'
                  )}
                </td>
                <td className="px-4 py-2.5 font-mono text-[11px] text-[var(--fg-muted)]">
                  {d.mac_address ? (
                    <span className="inline-flex items-center gap-1">
                      <span>{d.mac_address}</span>
                      <button
                        type="button"
                        onClick={async () => {
                          if (await copyToClipboard(d.mac_address!)) {
                            toast.info(`Copied ${d.mac_address}`);
                          }
                        }}
                        className="p-0.5 rounded text-[var(--fg-muted)] hover:text-[var(--fg)] opacity-60 hover:opacity-100"
                        title="Copy MAC"
                      >
                        <Copy className="w-3 h-3" />
                      </button>
                    </span>
                  ) : (
                    '—'
                  )}
                </td>
                <td className="px-4 py-2.5">
                  {webHref && d.management_url ? (
                    <a
                      href={webHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-indigo-500/30 bg-indigo-500/10 text-[var(--accent-fg)] hover:bg-indigo-500/20 font-mono text-[11px] max-w-[200px]"
                      title={webHref}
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
                        {d.rack_name}
                        {d.rack_u_position ? ` · U${d.rack_u_position}` : ''}
                      </div>
                    )}
                  </td>
                )}
                {variant !== 'virtual' && (
                  <td className="px-4 py-2.5 text-[var(--fg-muted)]">
                    <div>{[d.manufacturer, d.model].filter(Boolean).join(' ') || '—'}</div>
                    {((d.component_count ?? 0) > 0 || (d.drive_count ?? 0) > 0 || (d.total_linked_cost ?? 0) > 0) && (
                      <div className="flex flex-wrap items-center gap-1 mt-1">
                        {(d.component_count ?? 0) > 0 && (
                          <Link
                            to={`/hardware?device=${d.id}`}
                            className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded bg-indigo-500/10 text-[var(--accent-fg)] hover:bg-indigo-500/20"
                          >
                            <Cpu className="w-2.5 h-2.5" /> {d.component_count}
                          </Link>
                        )}
                        {(d.drive_count ?? 0) > 0 && (
                          <Link
                            to="/storage"
                            className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded bg-violet-500/10 text-violet-700 dark:text-violet-300 hover:bg-violet-500/20"
                          >
                            <Database className="w-2.5 h-2.5" /> {d.drive_count}
                          </Link>
                        )}
                        {(d.total_linked_cost ?? 0) > 0 && (
                          <Link
                            to="/purchases"
                            className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 tabular-nums"
                          >
                            <Receipt className="w-2.5 h-2.5" /> {formatCurrency(d.total_linked_cost)}
                          </Link>
                        )}
                      </div>
                    )}
                  </td>
                )}
                {variant !== 'physical' && (
                  <td className="px-4 py-2.5 text-[var(--fg-muted)]">{d.parent_device_name || '—'}</td>
                )}
                {variant === 'virtual' && <td className="px-4 py-2.5 text-[var(--fg-muted)]">{d.site_name}</td>}
                {canEdit && (
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">
                    {!virtual && (
                      <Link
                        to={`/hardware?device=${d.id}`}
                        className="inline-flex p-1.5 rounded-lg hover:bg-[var(--surface-2)] text-[var(--fg-muted)] hover:text-[var(--accent-fg)]"
                        title="Open hardware specs"
                      >
                        <Cpu className="w-3.5 h-3.5" />
                      </Link>
                    )}
                    <button
                      onClick={() => openEdit(d)}
                      className="inline-flex p-1.5 rounded-lg hover:bg-[var(--surface-2)] text-[var(--fg-muted)] hover:text-[var(--fg)]"
                      title="Edit device"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => setDeletingDevice(d)}
                      className="inline-flex p-1.5 rounded-lg hover:bg-rose-500/15 text-[var(--fg-muted)] hover:text-rose-500"
                      title="Delete device"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                )}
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
          <p className="text-xs text-[var(--fg-muted)]">
            Physical hardware, Proxmox hypervisors, VMs, LXCs, and containers with direct WebGUI links
          </p>
        </div>
        {canEdit && (
          <button
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white text-xs font-medium shadow-sm active:scale-[0.98] transition-all"
          >
            <Plus className="w-3.5 h-3.5" /> Add Device
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search devices, IPs, MACs, hosts, or URLs..."
            className="w-full sm:w-64 px-3 py-2 rounded-lg border bg-[var(--surface)] text-xs outline-none"
          />
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="px-3 py-2 rounded-lg border bg-[var(--surface)] text-xs outline-none"
          >
            <option value="">All roles</option>
            {availableRoles.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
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
        <EmptyState
          title="No devices"
          description="Add routers, switches, servers, VMs, LXCs, or containers to populate your inventory."
        />
      ) : viewMode === 'unified' ? (
        renderDeviceTable(filtered, 'all')
      ) : (
        <div className="space-y-5">
          <section className="space-y-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center justify-center w-6 h-6 rounded-md border border-indigo-500/30 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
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
              <span className="inline-flex items-center justify-center w-6 h-6 rounded-md border border-dashed border-cyan-500/60 bg-cyan-500/10 text-cyan-600 dark:text-cyan-400">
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

      <Modal
        open={open}
        onClose={() => {
          setOpen(false);
          setEditing(null);
        }}
        title={editing ? `Edit ${editing.name}` : 'Add Device'}
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          {error && (
            <div className="p-2.5 rounded-lg bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30">
              {error}
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-[var(--fg-muted)]">Name *</span>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="pve-02"
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] outline-none"
              />
            </label>
            <label className="block">
              <div className="flex items-center justify-between">
                <span className="text-[var(--fg-muted)]">Role</span>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => setManageRolesOpen(true)}
                    className="inline-flex items-center gap-1 text-[10px] text-[var(--accent-fg)] hover:underline"
                    title="Add, rename, or delete role options"
                  >
                    <SlidersHorizontal className="w-2.5 h-2.5" /> Manage
                  </button>
                )}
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
              <select
                required
                value={siteId}
                onChange={(e) => handleSiteChange(e.target.value)}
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
              <span className="text-[var(--fg-muted)]">Parent Hypervisor</span>
              <select
                value={parentId}
                onChange={(e) => setParentId(e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]"
              >
                <option value="">None</option>
                {devices
                  .filter((d) => d.id !== editing?.id)
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
              </select>
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Rack</span>
              <select
                value={rackId}
                onChange={(e) => {
                  setRackId(e.target.value);
                  if (!e.target.value) setRackUPos('');
                }}
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]"
              >
                <option value="">None</option>
                {siteRacks.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({r.total_u_height}U)
                  </option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block" title="Bottom rack unit slot where this device starts (1 = bottom of rack)">
                <span className="text-[var(--fg-muted)]">Rack U Position</span>
                <input
                  type="number"
                  min={1}
                  disabled={!rackId}
                  value={rackUPos}
                  onChange={(e) => setRackUPos(e.target.value)}
                  placeholder={rackId ? 'e.g. 5' : 'Select rack'}
                  className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] disabled:opacity-50 outline-none"
                />
              </label>
              <label className="block" title="Number of rack units (U) the device occupies">
                <span className="text-[var(--fg-muted)]">Height (U)</span>
                <input
                  type="number"
                  min={1}
                  value={rackUHeight}
                  onChange={(e) => setRackUHeight(e.target.value)}
                  placeholder="1"
                  className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] outline-none"
                />
              </label>
            </div>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Primary IP</span>
              <select
                value={primaryIpId}
                onChange={(e) => setPrimaryIpId(e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-mono"
              >
                <option value="">None</option>
                {eligiblePrimaryIps.map((ip) => (
                  <option key={ip.id} value={ip.id}>
                    {ip.ip_address}
                    {ip.hostname ? ` (${ip.hostname})` : ''}
                  </option>
                ))}
              </select>
            </label>
            <div className="block">
              <span className="text-[var(--fg-muted)]">Topology Card Color</span>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                {CARD_COLOR_SWATCHES.slice(0, 7).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColor(c)}
                    className={`w-5 h-5 rounded-full border transition-transform hover:scale-110 ${
                      color.toLowerCase() === c ? 'ring-2 ring-indigo-500 ring-offset-1 ring-offset-[var(--surface)]' : ''
                    }`}
                    style={{ backgroundColor: c }}
                    title={c}
                  />
                ))}
                <input
                  type="color"
                  value={color || '#6366f1'}
                  onChange={(e) => setColor(e.target.value)}
                  className="w-6 h-6 rounded border bg-transparent cursor-pointer"
                  title="Custom hex color"
                />
                {color && (
                  <button
                    type="button"
                    onClick={() => setColor('')}
                    className="p-1 rounded text-[var(--fg-muted)] hover:text-[var(--fg)]"
                    title="Reset to default role color"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Manufacturer</span>
              <input
                value={manufacturer}
                onChange={(e) => setManufacturer(e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] outline-none"
              />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Model</span>
              <input
                value={model}
                onChange={(e) => setModel(e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] outline-none"
              />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Serial / Asset Tag</span>
              <input
                value={serialNumber}
                onChange={(e) => setSerialNumber(e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-mono outline-none"
              />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">MAC Address</span>
              <input
                value={macAddress}
                onChange={(e) => setMacAddress(e.target.value)}
                placeholder="AA:BB:CC:DD:EE:FF"
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-mono outline-none"
              />
            </label>
            <label className="block col-span-2">
              <span className="text-[var(--fg-muted)]">Management WebGUI URL</span>
              <input
                value={mgmtUrl}
                onChange={(e) => setMgmtUrl(e.target.value)}
                placeholder="https://10.10.30.10:8006"
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-mono outline-none"
              />
            </label>
            <label className="block col-span-2">
              <span className="text-[var(--fg-muted)]">Notes</span>
              <input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] outline-none"
              />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Status</span>
              <CreatableSelect value={devStatus} onChange={setDevStatus} options={getOptionNames('device_status')} />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Hardware Type</span>
              <input
                list="hw-type-options"
                value={hardwareType}
                onChange={(e) => setHardwareType(e.target.value)}
                placeholder="e.g. Server, Mini PC, AP"
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] outline-none"
              />
              <datalist id="hw-type-options">
                {getOptionNames('hardware_type').map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">OS / Firmware</span>
              <input
                value={osName}
                onChange={(e) => setOsName(e.target.value)}
                placeholder="e.g. Proxmox VE 8.3"
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] outline-none"
              />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Location Note</span>
              <input
                value={locationNote}
                onChange={(e) => setLocationNote(e.target.value)}
                placeholder="e.g. Closet Shelf"
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] outline-none"
              />
            </label>
          </div>
          <CustomFieldsEditor entries={customFields} onChange={setCustomFields} entityType="device" />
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
              className="px-3.5 py-1.5 rounded-lg bg-indigo-500 text-white hover:bg-indigo-600 font-medium"
            >
              {editing ? 'Save Changes' : 'Create Device'}
            </button>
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

      <ConfirmModal
        open={!!deletingDevice}
        title={deletingDevice ? `Delete "${deletingDevice.name}"?` : 'Delete Device'}
        description={
          deletingDevice
            ? `This will remove "${deletingDevice.name}" and any connected L1/L2 links. Assigned IPs will be kept and marked unassigned.`
            : ''
        }
        busy={deleteBusy}
        onConfirm={handleConfirmDelete}
        onClose={() => setDeletingDevice(null)}
      />
    </div>
  );
};
