import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  FileUp,
  HardDrive,
  Pencil,
  Plus,
  RotateCw,
  ShieldCheck,
  Terminal,
  Thermometer,
  Trash2,
  Upload,
} from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useHardwareSettings } from '../context/HardwareSettingsContext';
import {
  HardwareDevice,
  SmartInspectResult,
  SmartSnapshot,
  StorageDrive,
  Transaction,
} from '../types';
import { Modal } from '../components/Modal';
import { ConfirmModal } from '../components/ConfirmModal';
import { EmptyState } from '../components/EmptyState';
import { CreatableSelect } from '../components/CreatableSelect';
import {
  CustomFieldEntry,
  CustomFieldsEditor,
  entriesToRecord,
  recordToEntries,
} from '../components/CustomFieldsEditor';
import { formatCapacityGb } from '../utils/hardwareCopy';
import { getContrastTextColor } from '../utils/color';
import { copyToClipboard } from '../utils/url';

type SortKey = 'name' | 'drive_type' | 'capacity_gb' | 'health' | 'temp' | 'poh' | 'status';

const HEALTH_COLOR: Record<string, string> = {
  PASSED: '#10b981',
  WARNING: '#f59e0b',
  FAILED: '#ef4444',
  UNKNOWN: '#64748b',
};

const SMART_COMMANDS = [
  {
    os: 'Proxmox / Linux (Recommended JSON)',
    cmd: 'smartctl -a -j /dev/sda > smart.json',
    note: 'Use /dev/nvme0n1 for NVMe drives (apt install smartmontools).',
  },
  {
    os: 'Proxmox / Linux (Plain Text)',
    cmd: 'smartctl -a /dev/sda > smart.txt',
    note: 'Fallback for older smartmontools without -j.',
  },
  {
    os: 'Windows (CrystalDiskInfo)',
    cmd: 'Edit → Copy (or File → Save text)',
    note: 'Supports single or multi-drive CrystalDiskInfo exports.',
  },
];

export const StorageDrivesPage: React.FC = () => {
  const { user } = useAuth();
  const toast = useToast();
  const { settings, formatCurrency, getOptionNames, getOptionColor, refreshHardwareSettings } =
    useHardwareSettings();
  const canEdit = user?.role === 'admin' || user?.role === 'editor';
  const compact = settings.compact_tables === 'true';

  const [drives, setDrives] = useState<StorageDrive[]>([]);
  const [devices, setDevices] = useState<HardwareDevice[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [sortKey, setSortKey] = useState<SortKey>('name');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  // Drive modal
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<StorageDrive | null>(null);
  const [dName, setDName] = useState('');
  const [dModel, setDModel] = useState('');
  const [dType, setDType] = useState('NVMe SSD');
  const [dIface, setDIface] = useState('NVMe PCIe');
  const [dCapGb, setDCapGb] = useState('');
  const [dCapLabel, setDCapLabel] = useState('');
  const [dSerial, setDSerial] = useState('');
  const [dDeviceId, setDDeviceId] = useState('');
  const [dTxId, setDTxId] = useState('');
  const [dStatus, setDStatus] = useState('In Use');
  const [dDesc, setDDesc] = useState('');
  const [dCustomFields, setDCustomFields] = useState<CustomFieldEntry[]>([]);

  // SMART Import modal
  const [importDrive, setImportDrive] = useState<StorageDrive | null>(null);
  const [rawPayload, setRawPayload] = useState('');
  const [autoFill, setAutoFill] = useState(true);
  const [showGuide, setShowGuide] = useState(true);
  const [copiedCmdIdx, setCopiedCmdIdx] = useState<number | null>(null);
  const [inspectResult, setInspectResult] = useState<SmartInspectResult | null>(null);
  const [selectedDriveIdx, setSelectedDriveIdx] = useState(0);

  // SMART Inspector modal
  const [inspectDrive, setInspectDrive] = useState<StorageDrive | null>(null);
  const [snapshots, setSnapshots] = useState<SmartSnapshot[]>([]);
  const [selectedSnapId, setSelectedSnapId] = useState<number | null>(null);
  const [snapLoading, setSnapLoading] = useState(false);

  const [deletingDrive, setDeletingDrive] = useState<StorageDrive | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const [dr, devs, txs] = await Promise.all([
        api.get<StorageDrive[]>('/drives'),
        api.get<HardwareDevice[]>('/hardware?include_all_physical=true'),
        api.get<Transaction[]>('/transactions'),
      ]);
      setDrives(dr);
      setDevices(devs);
      setTransactions(txs);
    } catch (err: any) {
      toast.error(err.message || 'Failed to load drives');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    if (!importDrive || !rawPayload.trim()) {
      setInspectResult(null);
      setSelectedDriveIdx(0);
      return;
    }
    const t = setTimeout(() => {
      api
        .post<SmartInspectResult>('/drives/smart/inspect', {
          raw_payload: rawPayload.trim(),
          drive_id: importDrive.id,
        })
        .then((res) => {
          setInspectResult(res);
          setSelectedDriveIdx(res.recommended_index);
        })
        .catch(() => setInspectResult(null));
    }, 250);
    return () => clearTimeout(t);
  }, [rawPayload, importDrive?.id]);

  const openInspectModal = async (drive: StorageDrive) => {
    setInspectDrive(drive);
    setSnapLoading(true);
    try {
      const list = await api.get<SmartSnapshot[]>(`/drives/${drive.id}/smart`);
      setSnapshots(list);
      setSelectedSnapId(list[0]?.id ?? null);
    } catch (err: any) {
      toast.error(err.message || 'Failed to load SMART history');
    } finally {
      setSnapLoading(false);
    }
  };

  const driveTypes = getOptionNames('drive_type');
  const driveInterfaces = getOptionNames('drive_interface');
  const driveStatuses = getOptionNames('drive_status');

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortKey(key);
      setSortDir(key === 'capacity_gb' || key === 'temp' || key === 'poh' ? 'desc' : 'asc');
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = drives.filter((d) => {
      if (typeFilter !== 'All' && d.drive_type !== typeFilter) return false;
      if (statusFilter !== 'All' && d.status !== statusFilter) return false;
      if (!q) return true;
      return (
        d.name.toLowerCase().includes(q) ||
        d.model.toLowerCase().includes(q) ||
        d.serial_number.toLowerCase().includes(q) ||
        d.description.toLowerCase().includes(q) ||
        (d.device_name || '').toLowerCase().includes(q)
      );
    });
    const mult = sortDir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      switch (sortKey) {
        case 'drive_type':
          return a.drive_type.localeCompare(b.drive_type) * mult;
        case 'capacity_gb':
          return (a.capacity_gb - b.capacity_gb) * mult;
        case 'health':
          return (a.latest_smart?.health_status || 'UNKNOWN').localeCompare(b.latest_smart?.health_status || 'UNKNOWN') * mult;
        case 'temp':
          return ((a.latest_smart?.temperature_c ?? -1) - (b.latest_smart?.temperature_c ?? -1)) * mult;
        case 'poh':
          return ((a.latest_smart?.power_on_hours ?? -1) - (b.latest_smart?.power_on_hours ?? -1)) * mult;
        case 'status':
          return a.status.localeCompare(b.status) * mult;
        default:
          return a.name.localeCompare(b.name) * mult;
      }
    });
  }, [drives, search, typeFilter, statusFilter, sortKey, sortDir]);

  const totalCapGb = useMemo(() => filtered.reduce((acc, d) => acc + (d.capacity_gb || 0), 0), [filtered]);
  const healthyCount = useMemo(() => drives.filter((d) => d.latest_smart?.health_status === 'PASSED').length, [drives]);

  const openCreate = () => {
    setEditing(null);
    setDName('');
    setDModel('');
    setDType(driveTypes[0] || 'NVMe SSD');
    setDIface(driveInterfaces[0] || 'NVMe PCIe');
    setDCapGb('');
    setDCapLabel('');
    setDSerial('');
    setDDeviceId('');
    setDTxId('');
    setDStatus(driveStatuses[0] || 'In Use');
    setDDesc('');
    setDCustomFields([]);
    setFormOpen(true);
  };

  const openEdit = (d: StorageDrive) => {
    setEditing(d);
    setDName(d.name);
    setDModel(d.model);
    setDType(d.drive_type);
    setDIface(d.interface);
    setDCapGb(d.capacity_gb ? String(d.capacity_gb) : '');
    setDCapLabel(d.capacity_label);
    setDSerial(d.serial_number);
    setDDeviceId(d.device_id ? String(d.device_id) : '');
    setDTxId(d.linked_transaction_id ? String(d.linked_transaction_id) : '');
    setDStatus(d.status);
    setDDesc(d.description);
    setDCustomFields(recordToEntries(d.custom_fields));
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const payload = {
        name: dName.trim(),
        model: dModel.trim(),
        drive_type: dType,
        interface: dIface,
        capacity_gb: Number(dCapGb) || 0,
        capacity_label: dCapLabel.trim(),
        serial_number: dSerial.trim(),
        device_id: dDeviceId ? Number(dDeviceId) : null,
        linked_transaction_id: dTxId ? Number(dTxId) : null,
        status: dStatus,
        description: dDesc.trim(),
        custom_fields: entriesToRecord(dCustomFields),
      };
      if (editing) {
        await api.put(`/drives/${editing.id}`, payload);
        toast.success('Drive updated');
      } else {
        await api.post('/drives', payload);
        toast.success('Drive added');
      }
      setFormOpen(false);
      await Promise.all([load(), refreshHardwareSettings()]);
    } catch (err: any) {
      toast.error(err.message || 'Failed to save drive');
    } finally {
      setBusy(false);
    }
  };

  const handleImportSmart = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importDrive || !rawPayload.trim()) return;
    setBusy(true);
    try {
      const snap = await api.post<SmartSnapshot>(`/drives/${importDrive.id}/smart`, {
        raw_payload: rawPayload,
        auto_fill: autoFill,
        drive_index: inspectResult && inspectResult.count > 1 ? selectedDriveIdx : null,
      });
      toast.success(`SMART imported (${snap.health_status})`);
      setImportDrive(null);
      setRawPayload('');
      setInspectResult(null);
      await load();
    } catch (err: any) {
      toast.error(err.message || 'SMART import failed');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteSnap = async (snapId: number) => {
    try {
      await api.del(`/drives/smart/${snapId}`);
      const next = snapshots.filter((s) => s.id !== snapId);
      setSnapshots(next);
      setSelectedSnapId(next[0]?.id ?? null);
      toast.success('SMART snapshot deleted');
      await load();
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete snapshot');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingDrive) return;
    setBusy(true);
    try {
      await api.del(`/drives/${deletingDrive.id}`);
      setDeletingDrive(null);
      toast.success('Drive deleted');
      await load();
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete drive');
    } finally {
      setBusy(false);
    }
  };

  const activeSnap = snapshots.find((s) => s.id === selectedSnapId) ?? snapshots[0] ?? null;

  const renderSortBtn = (label: string, key: SortKey, right = false) => {
    const active = sortKey === key;
    return (
      <button
        type="button"
        onClick={() => toggleSort(key)}
        className={`inline-flex items-center gap-1 uppercase text-[10px] font-semibold tracking-wider hover:text-[var(--fg)] ${
          active ? 'text-[var(--accent-fg)]' : 'text-[var(--fg-muted)]'
        } ${right ? 'justify-end w-full' : ''}`}
      >
        <span>{label}</span>
        {active ? (
          sortDir === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />
        ) : (
          <ArrowUpDown className="w-3 h-3 opacity-40" />
        )}
      </button>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Storage &amp; SMART</h1>
          <p className="text-xs text-[var(--fg-muted)]">
            Track SSDs, HDDs, Portable SSDs, and USB drives with smartctl &amp; CrystalDiskInfo health parsing
          </p>
        </div>
        {canEdit && (
          <button
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white text-xs font-medium shadow-sm"
          >
            <Plus className="w-3.5 h-3.5" /> Add Drive
          </button>
        )}
      </div>

      {/* KPI strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border bg-[var(--surface)] p-3.5 card-elevated">
          <div className="text-[11px] text-[var(--fg-muted)]">Total Drives</div>
          <div className="text-2xl font-semibold tabular-nums mt-1">{filtered.length}</div>
        </div>
        <div className="rounded-xl border bg-[var(--surface)] p-3.5 card-elevated">
          <div className="text-[11px] text-[var(--fg-muted)]">Combined Capacity</div>
          <div className="text-2xl font-semibold tabular-nums mt-1 text-violet-600 dark:text-violet-400">
            {formatCapacityGb(totalCapGb)}
          </div>
        </div>
        <div className="rounded-xl border bg-[var(--surface)] p-3.5 card-elevated">
          <div className="text-[11px] text-[var(--fg-muted)]">SMART Healthy</div>
          <div className="text-2xl font-semibold tabular-nums mt-1 text-emerald-600 dark:text-emerald-400">
            {healthyCount}
            <span className="text-xs font-normal text-[var(--fg-muted)] ml-1">/ {drives.length}</span>
          </div>
        </div>
        <div className="rounded-xl border bg-[var(--surface)] p-3.5 card-elevated">
          <div className="text-[11px] text-[var(--fg-muted)]">Spare / Unassigned</div>
          <div className="text-2xl font-semibold tabular-nums mt-1 text-sky-600 dark:text-sky-400">
            {drives.filter((d) => d.status === 'Spare' || !d.device_id).length}
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, model, serial, device..."
            className="w-full sm:w-64 px-3 py-1.5 rounded-lg border bg-[var(--surface)] text-xs outline-none"
          />
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg border bg-[var(--surface)] text-xs"
          >
            <option value="All">All drive types</option>
            {driveTypes.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg border bg-[var(--surface)] text-xs"
          >
            <option value="All">All statuses</option>
            {driveStatuses.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </div>
      </div>

      {loading ? (
        <div className="h-56 rounded-2xl border bg-[var(--surface)] skeleton-pulse" />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No storage drives"
          description="Add your SSDs, HDDs, Portable SSDs, and USB drives to monitor SMART health."
        />
      ) : (
        <div className="rounded-2xl border bg-[var(--surface)] overflow-x-auto card-elevated">
          <table className="w-full text-left text-xs min-w-[980px]">
            <thead className="border-b bg-[var(--surface-2)]/60">
              <tr>
                <th className="px-4 py-2.5">{renderSortBtn('Drive / Model', 'name')}</th>
                <th className="px-3 py-2.5">{renderSortBtn('Type', 'drive_type')}</th>
                <th className="px-3 py-2.5 text-right">{renderSortBtn('Size', 'capacity_gb', true)}</th>
                <th className="px-3 py-2.5 uppercase text-[10px] font-semibold tracking-wider text-[var(--fg-muted)]">Assigned Device</th>
                <th className="px-3 py-2.5">{renderSortBtn('SMART', 'health')}</th>
                <th className="px-3 py-2.5 text-right">{renderSortBtn('Temp', 'temp', true)}</th>
                <th className="px-3 py-2.5 text-right">{renderSortBtn('Hours', 'poh', true)}</th>
                <th className="px-3 py-2.5">{renderSortBtn('Status', 'status')}</th>
                <th className="px-4 py-2.5 text-right uppercase text-[10px] font-semibold tracking-wider text-[var(--fg-muted)]">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {filtered.map((d) => {
                const smart = d.latest_smart;
                const health = smart?.health_status || 'UNKNOWN';
                const hc = HEALTH_COLOR[health] || HEALTH_COLOR.UNKNOWN;
                const typeColor = getOptionColor('drive_type', d.drive_type);
                const statusColor = getOptionColor('drive_status', d.status);
                return (
                  <tr key={d.id} className="hover:bg-[var(--surface-2)]/40 transition-colors">
                    <td className={`px-4 ${compact ? 'py-2' : 'py-3'}`}>
                      <div className="font-semibold">{d.name}</div>
                      {d.model && <div className="text-[11px] text-[var(--fg-muted)]">{d.model}</div>}
                      {d.serial_number && <div className="text-[10px] font-mono text-[var(--fg-muted)]">S/N {d.serial_number}</div>}
                      {d.linked_transaction_id && d.linked_transaction_name && (
                        <Link
                          to="/purchases"
                          title={d.linked_transaction_name}
                          className="mt-1 inline-flex items-center px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-semibold tabular-nums"
                        >
                          {formatCurrency(d.linked_transaction_cost)}
                        </Link>
                      )}
                    </td>
                    <td className={`px-3 ${compact ? 'py-2' : 'py-3'} whitespace-nowrap`}>
                      <span
                        className="text-[10px] font-semibold px-2 py-0.5 rounded"
                        style={{ backgroundColor: typeColor, color: getContrastTextColor(typeColor) }}
                      >
                        {d.drive_type}
                      </span>
                      <div className="text-[10px] text-[var(--fg-muted)] mt-0.5">{d.interface}</div>
                    </td>
                    <td className={`px-3 ${compact ? 'py-2' : 'py-3'} text-right font-semibold tabular-nums whitespace-nowrap`}>
                      {formatCapacityGb(d.capacity_gb, d.capacity_label)}
                    </td>
                    <td className={`px-3 ${compact ? 'py-2' : 'py-3'} whitespace-nowrap`}>
                      {d.device_id && d.device_name ? (
                        <Link to={`/hardware?device=${d.device_id}`} className="text-[var(--accent-fg)] hover:underline">
                          {d.device_name}
                        </Link>
                      ) : (
                        <span className="text-[var(--fg-muted)]">Unassigned</span>
                      )}
                    </td>
                    <td className={`px-3 ${compact ? 'py-2' : 'py-3'} whitespace-nowrap`}>
                      {smart ? (
                        <button
                          onClick={() => openInspectModal(d)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border"
                          style={{ borderColor: `${hc}55`, backgroundColor: `${hc}18`, color: hc }}
                        >
                          <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: hc }} />
                          {health}
                        </button>
                      ) : (
                        <span className="text-[11px] text-[var(--fg-muted)]">No data</span>
                      )}
                    </td>
                    <td className={`px-3 ${compact ? 'py-2' : 'py-3'} text-right tabular-nums`}>
                      {smart?.temperature_c !== null && smart?.temperature_c !== undefined ? `${smart.temperature_c}°C` : '—'}
                    </td>
                    <td className={`px-3 ${compact ? 'py-2' : 'py-3'} text-right tabular-nums text-[var(--fg-muted)]`}>
                      {smart?.power_on_hours !== null && smart?.power_on_hours !== undefined ? `${smart.power_on_hours.toLocaleString()}h` : '—'}
                    </td>
                    <td className={`px-3 ${compact ? 'py-2' : 'py-3'} whitespace-nowrap`}>
                      <span
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border"
                        style={{ borderColor: `${statusColor}55`, backgroundColor: `${statusColor}18`, color: statusColor }}
                      >
                        {d.status}
                      </span>
                    </td>
                    <td className={`px-4 ${compact ? 'py-2' : 'py-3'} text-right whitespace-nowrap`}>
                      {canEdit && (
                        <button
                          onClick={() => {
                            setImportDrive(d);
                            setRawPayload('');
                            setInspectResult(null);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-violet-500/15 text-violet-700 dark:text-violet-300 hover:bg-violet-500/25 text-[11px] font-medium mr-1"
                          title="Import SMART report"
                        >
                          <Upload className="w-3 h-3" /> SMART
                        </button>
                      )}
                      {smart && (
                        <button
                          onClick={() => openInspectModal(d)}
                          className="inline-flex p-1.5 rounded-lg hover:bg-indigo-500/15 text-[var(--accent-fg)]"
                          title="Inspect SMART"
                        >
                          <Activity className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {canEdit && (
                        <>
                          <button
                            onClick={() => openEdit(d)}
                            className="inline-flex p-1.5 rounded-lg hover:bg-[var(--surface-2)] text-[var(--fg-muted)] hover:text-[var(--fg)]"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => setDeletingDrive(d)}
                            className="inline-flex p-1.5 rounded-lg hover:bg-rose-500/15 text-[var(--fg-muted)] hover:text-rose-500"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Drive Create / Edit Modal */}
      <Modal open={formOpen} onClose={() => setFormOpen(false)} title={editing ? `Edit ${editing.name}` : 'Add Storage Drive'} maxWidth="max-w-xl">
        <form onSubmit={handleSave} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-[var(--fg-muted)]">Drive Name / Label *</span>
              <input required value={dName} onChange={(e) => setDName(e.target.value)} placeholder="PVE Boot NVMe" className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Model</span>
              <input value={dModel} onChange={(e) => setDModel(e.target.value)} placeholder="Samsung SSD 980 1TB" className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Drive Type</span>
              <CreatableSelect value={dType} onChange={setDType} options={driveTypes} />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Interface</span>
              <CreatableSelect value={dIface} onChange={setDIface} options={driveInterfaces} />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Capacity (GB)</span>
              <input type="number" step="any" value={dCapGb} onChange={(e) => setDCapGb(e.target.value)} placeholder="1000" className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] tabular-nums" />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Display Label (optional)</span>
              <input value={dCapLabel} onChange={(e) => setDCapLabel(e.target.value)} placeholder="Auto (e.g. 1 TB)" className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Status</span>
              <CreatableSelect value={dStatus} onChange={setDStatus} options={driveStatuses} />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Serial Number</span>
              <input value={dSerial} onChange={(e) => setDSerial(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-mono" />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Assigned Device</span>
              <select value={dDeviceId} onChange={(e) => setDDeviceId(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]">
                <option value="">Unassigned / Portable</option>
                {devices.map((dev) => (
                  <option key={dev.id} value={dev.id}>{dev.name} ({dev.role})</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Linked Purchase</span>
              <select value={dTxId} onChange={(e) => setDTxId(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]">
                <option value="">Not linked</option>
                {transactions.map((tx) => (
                  <option key={tx.id} value={tx.id}>{tx.item_name} — {formatCurrency(tx.cost)}</option>
                ))}
              </select>
            </label>
            <label className="block col-span-2">
              <span className="text-[var(--fg-muted)]">Description</span>
              <input value={dDesc} onChange={(e) => setDDesc(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
            </label>
          </div>
          <CustomFieldsEditor entries={dCustomFields} onChange={setDCustomFields} entityType="drive" />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setFormOpen(false)} className="px-3 py-1.5 rounded-lg border hover:bg-[var(--surface-2)]">Cancel</button>
            <button type="submit" disabled={busy} className="px-3.5 py-1.5 rounded-lg bg-indigo-500 text-white font-medium disabled:opacity-50">
              {editing ? 'Save Changes' : 'Add Drive'}
            </button>
          </div>
        </form>
      </Modal>

      {/* SMART Import Modal */}
      <Modal open={!!importDrive} onClose={() => setImportDrive(null)} title={`Import SMART: ${importDrive?.name ?? ''}`} maxWidth="max-w-2xl">
        <form onSubmit={handleImportSmart} className="space-y-3 text-xs">
          <div className="rounded-xl border overflow-hidden">
            <button
              type="button"
              onClick={() => setShowGuide((v) => !v)}
              className="w-full flex items-center justify-between px-3 py-2 bg-[var(--surface-2)]/60 font-medium"
            >
              <span className="inline-flex items-center gap-1.5">
                <Terminal className="w-3.5 h-3.5 text-[var(--accent-fg)]" /> How to Generate SMART Data
              </span>
              {showGuide ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
            </button>
            {showGuide && (
              <div className="p-3 space-y-2 border-t bg-[var(--surface-2)]/20">
                {SMART_COMMANDS.map((item, idx) => (
                  <div key={item.os} className="space-y-1">
                    <div className="text-[11px] font-medium text-[var(--fg-muted)]">{item.os}</div>
                    <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border bg-[var(--surface)]">
                      <code className="font-mono text-[11px] truncate">{item.cmd}</code>
                      <button
                        type="button"
                        onClick={async () => {
                          if (await copyToClipboard(item.cmd)) {
                            setCopiedCmdIdx(idx);
                            setTimeout(() => setCopiedCmdIdx(null), 1500);
                          }
                        }}
                        className="p-1 text-[var(--accent-fg)] shrink-0"
                      >
                        {copiedCmdIdx === idx ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <label className="flex flex-col items-center justify-center gap-1.5 border-2 border-dashed rounded-xl p-4 cursor-pointer hover:border-indigo-500/50 transition-colors">
            <FileUp className="w-5 h-5 text-[var(--accent-fg)]" />
            <span className="font-medium">Upload .json or .txt SMART export</span>
            <input
              type="file"
              accept=".json,.txt,.log"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                const r = new FileReader();
                r.onload = () => {
                  if (typeof r.result === 'string') setRawPayload(r.result);
                };
                r.readAsText(file);
              }}
            />
          </label>

          <label className="block">
            <span className="text-[var(--fg-muted)]">Or paste raw smartctl / CrystalDiskInfo output</span>
            <textarea
              required
              rows={7}
              value={rawPayload}
              onChange={(e) => setRawPayload(e.target.value)}
              placeholder='Paste output from "smartctl -a -j /dev/sda" or CrystalDiskInfo...'
              className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-mono text-[11px] outline-none"
            />
          </label>

          {inspectResult && inspectResult.count > 1 && (
            <div className="p-3 rounded-xl border border-indigo-500/35 bg-indigo-500/10 space-y-2">
              <div className="inline-flex items-center gap-1.5 font-medium text-[var(--accent-fg)]">
                <HardDrive className="w-4 h-4" />
                Detected {inspectResult.count} drives — pick which one to import:
              </div>
              <select
                value={selectedDriveIdx}
                onChange={(e) => setSelectedDriveIdx(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg border bg-[var(--surface)]"
              >
                {inspectResult.candidates.map((c) => (
                  <option key={c.index} value={c.index}>
                    ({c.index + 1}) {c.model || 'Unknown Drive'}
                    {c.serial_number ? ` · S/N ${c.serial_number}` : ''}
                    {c.temperature_c !== null && c.temperature_c !== undefined ? ` · ${c.temperature_c}°C` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={autoFill} onChange={(e) => setAutoFill(e.target.checked)} />
            <span>Auto-fill drive Model, Serial Number, and Capacity from parsed SMART data</span>
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setImportDrive(null)} className="px-3 py-1.5 rounded-lg border hover:bg-[var(--surface-2)]">Cancel</button>
            <button type="submit" disabled={busy || !rawPayload.trim()} className="px-3.5 py-1.5 rounded-lg bg-indigo-500 text-white font-medium disabled:opacity-50">
              Parse &amp; Save
            </button>
          </div>
        </form>
      </Modal>

      {/* SMART Inspector Modal */}
      <Modal open={!!inspectDrive} onClose={() => setInspectDrive(null)} title={`SMART Health: ${inspectDrive?.name ?? ''}`} maxWidth="max-w-2xl">
        {snapLoading ? (
          <div className="h-40 rounded-xl bg-[var(--surface-2)] skeleton-pulse" />
        ) : !activeSnap ? (
          <p className="text-xs text-[var(--fg-muted)] py-6 text-center">No SMART snapshots recorded yet.</p>
        ) : (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {snapshots.length > 1 ? (
                <select
                  value={activeSnap.id}
                  onChange={(e) => setSelectedSnapId(Number(e.target.value))}
                  className="flex-1 px-3 py-1.5 rounded-lg border bg-[var(--surface-2)]"
                >
                  {snapshots.map((s) => (
                    <option key={s.id} value={s.id}>
                      {new Date(s.recorded_at).toLocaleString()} — {s.health_status} ({s.raw_format})
                    </option>
                  ))}
                </select>
              ) : (
                <span className="text-[var(--fg-muted)]">
                  Recorded {new Date(activeSnap.recorded_at).toLocaleString()} · {activeSnap.raw_format}
                </span>
              )}
              {canEdit && (
                <button
                  onClick={() => handleDeleteSnap(activeSnap.id)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/15 text-rose-600 dark:text-rose-400 font-medium"
                >
                  <Trash2 className="w-3 h-3" /> Delete Snapshot
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="rounded-xl border p-3 bg-[var(--surface-2)]/40">
                <div className="flex items-center gap-1 text-[var(--fg-muted)]"><ShieldCheck className="w-3.5 h-3.5" /> Health</div>
                <div className="text-base font-semibold mt-1" style={{ color: HEALTH_COLOR[activeSnap.health_status] || '#64748b' }}>
                  {activeSnap.health_status}
                </div>
              </div>
              <div className="rounded-xl border p-3 bg-[var(--surface-2)]/40">
                <div className="flex items-center gap-1 text-[var(--fg-muted)]"><Thermometer className="w-3.5 h-3.5" /> Temp</div>
                <div className="text-base font-semibold tabular-nums mt-1">
                  {activeSnap.temperature_c !== null && activeSnap.temperature_c !== undefined ? `${activeSnap.temperature_c}°C` : '—'}
                </div>
              </div>
              <div className="rounded-xl border p-3 bg-[var(--surface-2)]/40">
                <div className="flex items-center gap-1 text-[var(--fg-muted)]"><Clock className="w-3.5 h-3.5" /> Power-On</div>
                <div className="text-base font-semibold tabular-nums mt-1">
                  {activeSnap.power_on_hours !== null && activeSnap.power_on_hours !== undefined ? `${activeSnap.power_on_hours.toLocaleString()}h` : '—'}
                </div>
              </div>
              <div className="rounded-xl border p-3 bg-[var(--surface-2)]/40">
                <div className="flex items-center gap-1 text-[var(--fg-muted)]"><RotateCw className="w-3.5 h-3.5" /> Wear / Cycles</div>
                <div className="text-base font-semibold tabular-nums mt-1">
                  {activeSnap.wear_level_pct !== null && activeSnap.wear_level_pct !== undefined
                    ? `${activeSnap.wear_level_pct}% used`
                    : activeSnap.power_cycle_count !== null && activeSnap.power_cycle_count !== undefined
                    ? `${activeSnap.power_cycle_count} cyc`
                    : '—'}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5 text-center rounded-xl border p-3 bg-[var(--surface-2)]/25">
              <div>
                <div className="text-[10px] text-[var(--fg-muted)]">Reallocated</div>
                <div className="font-semibold tabular-nums mt-0.5">{activeSnap.reallocated_sectors ?? '—'}</div>
              </div>
              <div>
                <div className="text-[10px] text-[var(--fg-muted)]">Pending</div>
                <div className="font-semibold tabular-nums mt-0.5">{activeSnap.pending_sectors ?? '—'}</div>
              </div>
              <div>
                <div className="text-[10px] text-[var(--fg-muted)]">Data Written</div>
                <div className="font-semibold tabular-nums mt-0.5">
                  {activeSnap.data_units_written_tb !== null && activeSnap.data_units_written_tb !== undefined
                    ? `${activeSnap.data_units_written_tb} TB`
                    : '—'}
                </div>
              </div>
            </div>

            {activeSnap.parsed_attributes.length > 0 && (
              <div className="rounded-xl border overflow-hidden">
                <div className="px-3 py-2 border-b bg-[var(--surface-2)]/60 text-[10px] font-semibold uppercase tracking-wider text-[var(--fg-muted)]">
                  Parsed Attributes
                </div>
                <div className="max-h-64 overflow-y-auto divide-y">
                  {activeSnap.parsed_attributes.map((attr, idx) => (
                    <div key={`${attr.id}-${idx}`} className="flex items-center justify-between px-3 py-1.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono text-[10px] text-[var(--fg-muted)] w-12 shrink-0">{attr.id}</span>
                        <span className="truncate">{attr.name}</span>
                      </div>
                      <div className="text-right shrink-0 ml-2">
                        <span className="font-mono font-semibold">{attr.value}</span>
                        {attr.raw && <div className="text-[9px] font-mono text-[var(--fg-muted)]">{attr.raw}</div>}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      <ConfirmModal
        open={!!deletingDrive}
        title="Delete Storage Drive?"
        description={deletingDrive ? `Delete "${deletingDrive.name}" and all of its SMART snapshots?` : ''}
        busy={busy}
        onConfirm={handleConfirmDelete}
        onClose={() => setDeletingDrive(null)}
      />
    </div>
  );
};
