import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Cpu,
  Database,
  ExternalLink,
  GripVertical,
  MapPin,
  Monitor,
  Network,
  Pencil,
  Plus,
  Receipt,
  Server,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useHardwareSettings } from '../context/HardwareSettingsContext';
import {
  DeviceComponent,
  HardwareDevice,
  Site,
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
import { formatCapacityGb, formatDeviceSpecsForCopy } from '../utils/hardwareCopy';
import { copyToClipboard, toExternalHref } from '../utils/url';
import { getContrastTextColor } from '../utils/color';

const HEALTH_COLOR: Record<string, string> = {
  PASSED: '#10b981',
  WARNING: '#f59e0b',
  FAILED: '#ef4444',
  UNKNOWN: '#64748b',
};

export const ActiveHardwarePage: React.FC = () => {
  const { user } = useAuth();
  const toast = useToast();
  const {
    settings,
    formatCurrency,
    getOptionNames,
    getOptionColor,
    refreshHardwareSettings,
  } = useHardwareSettings();
  const canEdit = user?.role === 'admin' || user?.role === 'editor';
  const compact = settings.compact_tables === 'true';

  const [searchParams, setSearchParams] = useSearchParams();
  const highlightedParam = searchParams.get('device');

  const [devices, setDevices] = useState<HardwareDevice[]>([]);
  const [sites, setSites] = useState<Site[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [viewScope, setViewScope] = useState<'tracked' | 'all'>('tracked');
  const [typeFilter, setTypeFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [collapsed, setCollapsed] = useState<Record<number, boolean>>({});
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [highlightId, setHighlightId] = useState<number | null>(null);

  // Quick-add component draft per device
  const [quickAdd, setQuickAdd] = useState<
    Record<number, { category: string; model_spec: string; summary: string }>
  >({});

  // Drag reorder
  const [dragReadyId, setDragReadyId] = useState<number | null>(null);
  const [draggingId, setDraggingId] = useState<number | null>(null);
  const [dragOverId, setDragOverId] = useState<number | null>(null);

  // Track / Create / Edit Device modal
  const [devModalOpen, setDevModalOpen] = useState(false);
  const [editingDev, setEditingDev] = useState<HardwareDevice | null>(null);
  const [devMode, setDevMode] = useState<'track' | 'create'>('track');
  const [trackDeviceId, setTrackDeviceId] = useState('');
  const [dName, setDName] = useState('');
  const [dRole, setDRole] = useState('server');
  const [dSiteId, setDSiteId] = useState('');
  const [dHwType, setDHwType] = useState('Server');
  const [dStatus, setDStatus] = useState('Active');
  const [dOs, setDOs] = useState('');
  const [dLocation, setDLocation] = useState('');
  const [dManufacturer, setDManufacturer] = useState('');
  const [dModel, setDModel] = useState('');
  const [dNotes, setDNotes] = useState('');
  const [dCustomFields, setDCustomFields] = useState<CustomFieldEntry[]>([]);

  // Component modal
  const [compModalDev, setCompModalDev] = useState<HardwareDevice | null>(null);
  const [editingComp, setEditingComp] = useState<DeviceComponent | null>(null);
  const [cCategory, setCCategory] = useState('CPU');
  const [cModelSpec, setCModelSpec] = useState('');
  const [cSummary, setCSummary] = useState('');
  const [cQty, setCQty] = useState('1');
  const [cLinkedTxIds, setCLinkedTxIds] = useState<number[]>([]);
  const [cLinkedSubIds, setCLinkedSubIds] = useState<number[]>([]);
  const [cCustomFields, setCCustomFields] = useState<CustomFieldEntry[]>([]);

  const [deletingComp, setDeletingComp] = useState<DeviceComponent | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const [hw, s, txs] = await Promise.all([
        api.get<HardwareDevice[]>('/hardware?include_all_physical=true'),
        api.get<Site[]>('/sites'),
        api.get<Transaction[]>('/transactions'),
      ]);
      setDevices(hw);
      setSites(s);
      setTransactions(txs);
      if (!dSiteId && s.length > 0) setDSiteId(String(s[0].id));
    } catch (err: any) {
      toast.error(err.message || 'Failed to load hardware');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    if (!highlightedParam || loading) return;
    const idNum = Number(highlightedParam);
    if (!Number.isFinite(idNum)) return;
    // Switch to all physical devices if the target device isn't tracked yet
    const target = devices.find((d) => d.id === idNum);
    if (target && !target.hardware_tracked && target.components.length === 0 && target.assigned_drives.length === 0) {
      setViewScope('all');
    }
    setHighlightId(idNum);
    setTimeout(() => {
      document.getElementById(`hw-card-${idNum}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 80);
    const timer = setTimeout(() => {
      setHighlightId(null);
      searchParams.delete('device');
      setSearchParams(searchParams, { replace: true });
    }, 2400);
    return () => clearTimeout(timer);
  }, [highlightedParam, loading, devices.length]);

  const hwTypes = getOptionNames('hardware_type');
  const devStatuses = getOptionNames('device_status');
  const compCategories = getOptionNames('component_category');

  const trackedCount = useMemo(
    () => devices.filter((d) => d.hardware_tracked || d.components.length > 0 || d.assigned_drives.length > 0).length,
    [devices]
  );

  const untrackedDevices = useMemo(
    () => devices.filter((d) => !d.hardware_tracked),
    [devices]
  );

  const filteredDevices = useMemo(() => {
    const q = search.trim().toLowerCase();
    return devices.filter((d) => {
      if (
        viewScope === 'tracked' &&
        !d.hardware_tracked &&
        d.components.length === 0 &&
        d.assigned_drives.length === 0
      ) {
        return false;
      }
      if (typeFilter !== 'All' && (d.hardware_type || '') !== typeFilter) return false;
      if (statusFilter !== 'All' && (d.status || 'Active') !== statusFilter) return false;
      if (!q) return true;
      const devMatch =
        d.name.toLowerCase().includes(q) ||
        (d.manufacturer || '').toLowerCase().includes(q) ||
        (d.model || '').toLowerCase().includes(q) ||
        (d.os || '').toLowerCase().includes(q) ||
        (d.location || '').toLowerCase().includes(q) ||
        (d.primary_ip_address || '').includes(q) ||
        (d.hardware_type || '').toLowerCase().includes(q);
      if (devMatch) return true;
      return d.components.some(
        (c) =>
          c.category.toLowerCase().includes(q) ||
          c.model_spec.toLowerCase().includes(q) ||
          c.summary.toLowerCase().includes(q)
      );
    });
  }, [devices, search, viewScope, typeFilter, statusFilter]);

  const openAddHardware = () => {
    setEditingDev(null);
    setDevMode(untrackedDevices.length > 0 ? 'track' : 'create');
    setTrackDeviceId(untrackedDevices[0] ? String(untrackedDevices[0].id) : '');
    setDName('');
    setDRole('server');
    setDSiteId(sites[0] ? String(sites[0].id) : '');
    setDHwType(hwTypes[0] || 'Server');
    setDStatus('Active');
    setDOs('');
    setDLocation('');
    setDManufacturer('');
    setDModel('');
    setDNotes('');
    setDCustomFields([]);
    setDevModalOpen(true);
  };

  const openEditHardware = (d: HardwareDevice) => {
    setEditingDev(d);
    setDName(d.name);
    setDRole(d.role);
    setDSiteId(String(d.site_id));
    setDHwType(d.hardware_type || 'Server');
    setDStatus(d.status || 'Active');
    setDOs(d.os || '');
    setDLocation(d.location || '');
    setDManufacturer(d.manufacturer || '');
    setDModel(d.model || '');
    setDNotes(d.notes || '');
    setDCustomFields(recordToEntries(d.custom_fields));
    setDevModalOpen(true);
  };

  const handleSaveDevice = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (editingDev) {
        await api.put(`/devices/${editingDev.id}`, {
          name: dName.trim(),
          role: dRole,
          hardware_type: dHwType || null,
          status: dStatus || 'Active',
          os: dOs.trim() || null,
          location: dLocation.trim() || null,
          manufacturer: dManufacturer.trim() || null,
          model: dModel.trim() || null,
          notes: dNotes.trim() || null,
          hardware_tracked: true,
          custom_fields: entriesToRecord(dCustomFields),
        });
        toast.success(`Updated hardware specs for "${dName.trim()}"`);
      } else if (devMode === 'track') {
        if (!trackDeviceId) return;
        await api.put(`/devices/${trackDeviceId}`, {
          hardware_tracked: true,
          hardware_type: dHwType || null,
          status: dStatus || 'Active',
          os: dOs.trim() || undefined,
          location: dLocation.trim() || undefined,
        });
        toast.success('Device added to Active Hardware');
      } else {
        await api.post('/devices', {
          name: dName.trim(),
          role: dRole,
          site_id: Number(dSiteId),
          hardware_type: dHwType || null,
          status: dStatus || 'Active',
          os: dOs.trim() || null,
          location: dLocation.trim() || null,
          manufacturer: dManufacturer.trim() || null,
          model: dModel.trim() || null,
          notes: dNotes.trim() || null,
          hardware_tracked: true,
          custom_fields: entriesToRecord(dCustomFields),
        });
        toast.success(`Created "${dName.trim()}"`);
      }
      setDevModalOpen(false);
      await Promise.all([load(), refreshHardwareSettings()]);
    } catch (err: any) {
      toast.error(err.message || 'Failed to save hardware');
    } finally {
      setBusy(false);
    }
  };

  const handleLinkDeviceTx = async (txId: number, deviceId: number | null) => {
    try {
      await api.put(`/transactions/${txId}`, {
        linked_device_id: deviceId,
        linked_component_id: null,
      });
      await load();
      if (editingDev) {
        const refreshed = (await api.get<HardwareDevice[]>('/hardware?include_all_physical=true')).find(
          (x) => x.id === editingDev.id
        );
        if (refreshed) setEditingDev(refreshed);
      }
      toast.success(deviceId ? 'Purchase linked to device' : 'Purchase unlinked');
    } catch (err: any) {
      toast.error(err.message || 'Failed to update purchase link');
    }
  };

  const openComponentModal = (dev: HardwareDevice, comp: DeviceComponent | null) => {
    setCompModalDev(dev);
    setEditingComp(comp);
    if (comp) {
      setCCategory(comp.category);
      setCModelSpec(comp.model_spec);
      setCSummary(comp.summary);
      setCQty(String(comp.quantity || 1));
      setCLinkedTxIds(comp.linked_transactions.map((t) => t.id));
      setCLinkedSubIds(comp.linked_subitems.map((s) => s.id));
      setCCustomFields(recordToEntries(comp.custom_fields));
    } else {
      setCCategory(compCategories[0] || 'CPU');
      setCModelSpec('');
      setCSummary('');
      setCQty('1');
      setCLinkedTxIds([]);
      setCLinkedSubIds([]);
      setCCustomFields([]);
    }
  };

  const handleSaveComponent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!compModalDev) return;
    setBusy(true);
    try {
      const payload = {
        category: cCategory.trim(),
        model_spec: cModelSpec.trim(),
        summary: cSummary.trim(),
        quantity: Math.max(1, Number(cQty) || 1),
        custom_fields: entriesToRecord(cCustomFields),
        linked_transaction_ids: cLinkedTxIds,
        linked_subitem_ids: cLinkedSubIds,
      };
      if (editingComp) {
        await api.put(`/components/${editingComp.id}`, payload);
        toast.success('Component updated');
      } else {
        await api.post(`/devices/${compModalDev.id}/components`, payload);
        toast.success(`Added ${payload.category} component`);
      }
      setCompModalDev(null);
      setEditingComp(null);
      await Promise.all([load(), refreshHardwareSettings()]);
    } catch (err: any) {
      toast.error(err.message || 'Failed to save component');
    } finally {
      setBusy(false);
    }
  };

  const handleQuickAdd = async (deviceId: number) => {
    const draft = quickAdd[deviceId];
    if (!draft || (!draft.model_spec.trim() && !draft.summary.trim())) return;
    const category = draft.category || compCategories[0] || 'CPU';
    try {
      await api.post(`/devices/${deviceId}/components`, {
        category,
        model_spec: draft.model_spec.trim(),
        summary: draft.summary.trim(),
        quantity: 1,
      });
      setQuickAdd((p) => ({ ...p, [deviceId]: { category, model_spec: '', summary: '' } }));
      toast.success(`Added ${category}`);
      await load();
    } catch (err: any) {
      toast.error(err.message || 'Failed to add component');
    }
  };

  const handleDeleteComponent = async () => {
    if (!deletingComp) return;
    setBusy(true);
    try {
      await api.del(`/components/${deletingComp.id}`);
      setDeletingComp(null);
      toast.success('Component deleted');
      await load();
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete component');
    } finally {
      setBusy(false);
    }
  };

  const moveComponent = async (dev: HardwareDevice, idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= dev.components.length) return;
    const next = [...dev.components];
    const [moved] = next.splice(idx, 1);
    next.splice(target, 0, moved);
    setDevices((prev) => prev.map((d) => (d.id === dev.id ? { ...d, components: next } : d)));
    try {
      await api.post(`/devices/${dev.id}/components/reorder`, { ordered_ids: next.map((c) => c.id) });
    } catch (err: any) {
      toast.error(err.message || 'Failed to reorder components');
      await load();
    }
  };

  const handleDeviceDrop = async (targetId: number) => {
    const srcId = draggingId;
    setDragReadyId(null);
    setDraggingId(null);
    setDragOverId(null);
    if (!srcId || srcId === targetId) return;
    const fromIdx = devices.findIndex((d) => d.id === srcId);
    const toIdx = devices.findIndex((d) => d.id === targetId);
    if (fromIdx === -1 || toIdx === -1) return;
    const next = [...devices];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    setDevices(next);
    try {
      await api.post('/hardware/reorder', { ordered_ids: next.map((d) => d.id) });
    } catch (err: any) {
      toast.error(err.message || 'Failed to save order');
      await load();
    }
  };

  const handleCopySpecs = async (dev: HardwareDevice) => {
    const ok = await copyToClipboard(formatDeviceSpecsForCopy(dev));
    if (ok) {
      setCopiedId(dev.id);
      setTimeout(() => setCopiedId((curr) => (curr === dev.id ? null : curr)), 2000);
      toast.info(`Copied "${dev.name}" specs`);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Active Hardware</h1>
          <p className="text-xs text-[var(--fg-muted)]">
            Track physical build specs (CPU, RAM, NIC, PSU), linked purchases, and assigned SMART drives on your CoreIPAM devices
          </p>
        </div>
        {canEdit && (
          <button
            onClick={openAddHardware}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white text-xs font-medium shadow-sm active:scale-[0.98] transition-all"
          >
            <Plus className="w-3.5 h-3.5" /> Add Hardware Specs
          </button>
        )}
      </div>

      {/* Filters & Scope */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border bg-[var(--surface)] p-0.5 text-xs">
            <button
              onClick={() => setViewScope('tracked')}
              className={`px-2.5 py-1.5 rounded-md font-medium transition-colors ${
                viewScope === 'tracked' ? 'bg-indigo-500 text-white' : 'text-[var(--fg-muted)] hover:text-[var(--fg)]'
              }`}
            >
              Tracked Builds ({trackedCount})
            </button>
            <button
              onClick={() => setViewScope('all')}
              className={`px-2.5 py-1.5 rounded-md font-medium transition-colors ${
                viewScope === 'all' ? 'bg-indigo-500 text-white' : 'text-[var(--fg-muted)] hover:text-[var(--fg)]'
              }`}
            >
              All Physical ({devices.length})
            </button>
          </div>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search devices, CPUs, RAM, OS, IPs..."
            className="w-full sm:w-64 px-3 py-1.5 rounded-lg border bg-[var(--surface)] text-xs outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg border bg-[var(--surface)] text-xs outline-none"
          >
            <option value="All">All hardware types</option>
            {hwTypes.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg border bg-[var(--surface)] text-xs outline-none"
          >
            <option value="All">All statuses</option>
            {devStatuses.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
      </div>

      {loading ? (
        <div className="space-y-4">
          <div className="h-44 rounded-2xl border bg-[var(--surface)] skeleton-pulse" />
          <div className="h-44 rounded-2xl border bg-[var(--surface)] skeleton-pulse" />
        </div>
      ) : filteredDevices.length === 0 ? (
        <EmptyState
          title="No tracked hardware builds"
          description="Attach component specs to any existing CoreIPAM physical device or create a new one."
        />
      ) : (
        <div className="space-y-4">
          {filteredDevices.map((dev) => {
            const isCollapsed = !!collapsed[dev.id];
            const draft = quickAdd[dev.id] ?? {
              category: compCategories[0] || 'CPU',
              model_spec: '',
              summary: '',
            };
            const isDragging = draggingId === dev.id;
            const isDragOver = dragOverId === dev.id && draggingId !== dev.id;
            const isHighlighted = highlightId === dev.id;
            const webHref = toExternalHref(dev.management_url);
            const hwTypeColor = dev.hardware_type ? getOptionColor('hardware_type', dev.hardware_type) : '#6366f1';
            const statusColor = getOptionColor('device_status', dev.status || 'Active', '#10b981');

            return (
              <div
                key={dev.id}
                id={`hw-card-${dev.id}`}
                draggable={dragReadyId === dev.id}
                onDragStart={(e) => {
                  setDraggingId(dev.id);
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', String(dev.id));
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (draggingId && draggingId !== dev.id && dragOverId !== dev.id) {
                    setDragOverId(dev.id);
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  handleDeviceDrop(dev.id);
                }}
                onDragEnd={() => {
                  setDragReadyId(null);
                  setDraggingId(null);
                  setDragOverId(null);
                }}
                className={`rounded-2xl border bg-[var(--surface)] overflow-hidden card-elevated transition-all ${
                  isDragging ? 'opacity-50' : ''
                } ${isDragOver || isHighlighted ? 'ring-2 ring-indigo-500' : ''}`}
              >
                {/* Header */}
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 border-b bg-[var(--surface)]">
                  <div className="flex items-center gap-2 min-w-0">
                    {canEdit && (
                      <div
                        onMouseDown={() => setDragReadyId(dev.id)}
                        onMouseUp={() => setDragReadyId(null)}
                        title="Drag to reorder"
                        className="p-1 rounded text-[var(--fg-muted)] hover:text-[var(--fg)] cursor-grab active:cursor-grabbing"
                      >
                        <GripVertical className="w-4 h-4" />
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => setCollapsed((p) => ({ ...p, [dev.id]: !isCollapsed }))}
                      className="p-1 rounded hover:bg-[var(--surface-2)] text-[var(--fg-muted)]"
                    >
                      {isCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    </button>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-sm font-semibold truncate">{dev.name}</h2>
                        {(dev.manufacturer || dev.model) && (
                          <span className="text-xs text-[var(--fg-muted)] truncate">
                            {[dev.manufacturer, dev.model].filter(Boolean).join(' ')}
                          </span>
                        )}
                        {dev.hardware_type && (
                          <span
                            className="text-[10px] font-semibold px-1.5 py-0.5 rounded"
                            style={{
                              backgroundColor: hwTypeColor,
                              color: getContrastTextColor(hwTypeColor),
                            }}
                          >
                            {dev.hardware_type}
                          </span>
                        )}
                        <span
                          className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full border"
                          style={{
                            borderColor: `${statusColor}55`,
                            backgroundColor: `${statusColor}18`,
                            color: statusColor,
                          }}
                        >
                          <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: statusColor }} />
                          {dev.status || 'Active'}
                        </span>
                        {(dev.total_linked_cost ?? 0) > 0 && (
                          <Link
                            to="/purchases"
                            className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 tabular-nums hover:bg-emerald-500/25"
                            title="Total linked purchase cost"
                          >
                            <Receipt className="w-3 h-3" />
                            {formatCurrency(dev.total_linked_cost)}
                          </Link>
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--fg-muted)]">
                        {dev.primary_ip_address && (
                          <span className="inline-flex items-center gap-1 font-mono">
                            <Network className="w-3 h-3" />
                            {dev.primary_ip_address}
                          </span>
                        )}
                        {webHref && (
                          <a
                            href={webHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[var(--accent-fg)] hover:underline"
                          >
                            <ExternalLink className="w-3 h-3" /> WebGUI
                          </a>
                        )}
                        {dev.os && (
                          <span className="inline-flex items-center gap-1">
                            <Monitor className="w-3 h-3" />
                            {dev.os}
                          </span>
                        )}
                        {(dev.rack_name || dev.location || dev.site_name) && (
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="w-3 h-3" />
                            {dev.rack_name
                              ? `${dev.rack_name}${dev.rack_u_position ? ` · U${dev.rack_u_position}` : ''}`
                              : dev.location || dev.site_name}
                          </span>
                        )}
                        {dev.child_count > 0 && (
                          <span className="inline-flex items-center gap-1 font-mono">
                            <Server className="w-3 h-3" />
                            {dev.child_count} guests
                          </span>
                        )}
                        <span>{dev.components.length} components</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1">
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => openComponentModal(dev, null)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-500/15 text-[var(--accent-fg)] hover:bg-indigo-500/25 text-xs font-medium"
                      >
                        <Plus className="w-3.5 h-3.5" /> Component
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleCopySpecs(dev)}
                      title="Copy specs to clipboard"
                      className="p-1.5 rounded-lg hover:bg-[var(--surface-2)] text-[var(--fg-muted)] hover:text-[var(--fg)]"
                    >
                      {copiedId === dev.id ? (
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => openEditHardware(dev)}
                        title="Edit hardware metadata & linked purchases"
                        className="p-1.5 rounded-lg hover:bg-[var(--surface-2)] text-[var(--fg-muted)] hover:text-[var(--fg)]"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Assigned Storage Drives strip */}
                {!isCollapsed && dev.assigned_drives.length > 0 && (
                  <div className="px-4 py-2 border-b bg-[var(--surface-2)]/30 flex flex-wrap items-center gap-2 text-[11px]">
                    <span className="inline-flex items-center gap-1 text-[var(--fg-muted)] font-medium">
                      <Database className="w-3 h-3" /> Drives:
                    </span>
                    {dev.assigned_drives.map((dr) => {
                      const hc = HEALTH_COLOR[dr.latest_health] || HEALTH_COLOR.UNKNOWN;
                      return (
                        <Link
                          key={dr.id}
                          to="/storage"
                          className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border bg-[var(--surface)] hover:border-indigo-500/40"
                        >
                          <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: hc }} />
                          <span className="font-medium">{dr.name}</span>
                          <span className="text-[var(--fg-muted)] tabular-nums">
                            {formatCapacityGb(dr.capacity_gb, dr.capacity_label)}
                          </span>
                          {dr.latest_temp_c !== null && dr.latest_temp_c !== undefined && (
                            <span className="text-[var(--fg-muted)] tabular-nums">{dr.latest_temp_c}°C</span>
                          )}
                        </Link>
                      );
                    })}
                  </div>
                )}

                {/* Components Table */}
                {!isCollapsed && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b bg-[var(--surface-2)]/40 text-[10px] uppercase tracking-wider text-[var(--fg-muted)]">
                        <tr>
                          <th className="px-4 py-2 w-44">Category</th>
                          <th className="px-3 py-2 min-w-[260px]">Model / Description</th>
                          <th className="px-3 py-2 min-w-[180px]">Summary &amp; Cost</th>
                          {canEdit && <th className="px-4 py-2 w-28 text-right">Actions</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {dev.components.map((comp, idx) => {
                          const catColor = getOptionColor('component_category', comp.category, '#6366f1');
                          const txSum = comp.linked_transactions.reduce((acc, t) => acc + t.cost, 0);
                          return (
                            <tr key={comp.id} className="hover:bg-[var(--surface-2)]/35 transition-colors">
                              <td className={`px-4 ${compact ? 'py-1.5' : 'py-2.5'}`}>
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className="text-[10px] font-semibold px-2 py-0.5 rounded"
                                    style={{
                                      backgroundColor: catColor,
                                      color: getContrastTextColor(catColor),
                                    }}
                                  >
                                    {comp.category}
                                  </span>
                                  {comp.quantity > 1 && (
                                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[var(--surface-2)] text-[var(--fg-muted)]">
                                      ×{comp.quantity}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className={`px-3 ${compact ? 'py-1.5' : 'py-2.5'}`}>
                                <div>{comp.model_spec || <span className="text-[var(--fg-muted)]">—</span>}</div>
                                {comp.custom_fields && Object.keys(comp.custom_fields).length > 0 && (
                                  <div className="flex flex-wrap gap-1 mt-1">
                                    {Object.entries(comp.custom_fields).map(([k, v]) => (
                                      <span
                                        key={k}
                                        className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--surface-2)] border text-[var(--fg-muted)]"
                                      >
                                        {k}: <strong className="text-[var(--fg)]">{v}</strong>
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </td>
                              <td className={`px-3 ${compact ? 'py-1.5' : 'py-2.5'}`}>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {comp.summary ? (
                                    <span className="px-2 py-0.5 rounded-md bg-indigo-500/15 text-[var(--accent-fg)] font-semibold tabular-nums">
                                      {comp.summary}
                                    </span>
                                  ) : (
                                    <span className="text-[var(--fg-muted)]">—</span>
                                  )}
                                  {comp.linked_transactions.length > 0 && (
                                    <Link
                                      to="/purchases"
                                      title={comp.linked_transactions.map((t) => `${t.item_name} (${formatCurrency(t.cost)})`).join('\n')}
                                      className="px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold tabular-nums hover:bg-emerald-500/25"
                                    >
                                      {formatCurrency(txSum)}
                                    </Link>
                                  )}
                                  {comp.linked_subitems.map((sub) => (
                                    <Link
                                      key={sub.id}
                                      to="/purchases"
                                      className="px-2 py-0.5 rounded-md bg-violet-500/15 text-violet-700 dark:text-violet-300 text-[10px] font-medium hover:bg-violet-500/25"
                                    >
                                      From: {sub.bundle_name}
                                    </Link>
                                  ))}
                                </div>
                              </td>
                              {canEdit && (
                                <td className={`px-4 ${compact ? 'py-1.5' : 'py-2.5'} text-right whitespace-nowrap`}>
                                  <button
                                    disabled={idx === 0}
                                    onClick={() => moveComponent(dev, idx, -1)}
                                    className="p-1 rounded hover:bg-[var(--surface-2)] text-[var(--fg-muted)] disabled:opacity-30"
                                  >
                                    <ArrowUp className="w-3 h-3" />
                                  </button>
                                  <button
                                    disabled={idx === dev.components.length - 1}
                                    onClick={() => moveComponent(dev, idx, 1)}
                                    className="p-1 rounded hover:bg-[var(--surface-2)] text-[var(--fg-muted)] disabled:opacity-30"
                                  >
                                    <ArrowDown className="w-3 h-3" />
                                  </button>
                                  <button
                                    onClick={() => openComponentModal(dev, comp)}
                                    className="p-1 rounded hover:bg-[var(--surface-2)] text-[var(--fg-muted)] hover:text-[var(--fg)]"
                                  >
                                    <Pencil className="w-3 h-3" />
                                  </button>
                                  <button
                                    onClick={() => setDeletingComp(comp)}
                                    className="p-1 rounded hover:bg-rose-500/15 text-[var(--fg-muted)] hover:text-rose-500"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </td>
                              )}
                            </tr>
                          );
                        })}

                        {canEdit && (
                          <tr className="bg-[var(--surface-2)]/20">
                            <td className="px-4 py-2">
                              <CreatableSelect
                                value={draft.category}
                                onChange={(val) => setQuickAdd((p) => ({ ...p, [dev.id]: { ...draft, category: val } }))}
                                options={compCategories}
                                placeholder="Category..."
                                className="w-full px-2 py-1.5 rounded-lg border bg-[var(--surface)] text-xs"
                              />
                            </td>
                            <td className="px-3 py-2">
                              <input
                                value={draft.model_spec}
                                onChange={(e) => setQuickAdd((p) => ({ ...p, [dev.id]: { ...draft, model_spec: e.target.value } }))}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') handleQuickAdd(dev.id);
                                }}
                                placeholder="Quick-add model / spec..."
                                className="w-full px-2.5 py-1.5 rounded-lg border bg-[var(--surface)] text-xs outline-none focus:border-indigo-500"
                              />
                            </td>
                            <td className="px-3 py-2">
                              <input
                                value={draft.summary}
                                onChange={(e) => setQuickAdd((p) => ({ ...p, [dev.id]: { ...draft, summary: e.target.value } }))}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') handleQuickAdd(dev.id);
                                }}
                                placeholder="Summary (e.g. 32GB)"
                                className="w-full px-2.5 py-1.5 rounded-lg border bg-[var(--surface)] text-xs outline-none focus:border-indigo-500"
                              />
                            </td>
                            <td className="px-4 py-2 text-right">
                              <button
                                onClick={() => handleQuickAdd(dev.id)}
                                disabled={!draft.model_spec.trim() && !draft.summary.trim()}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-500 text-white text-xs font-medium disabled:opacity-40"
                              >
                                <Plus className="w-3 h-3" /> Add
                              </button>
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Track / Create / Edit Hardware Device Modal */}
      <Modal
        open={devModalOpen}
        onClose={() => setDevModalOpen(false)}
        title={editingDev ? `Hardware Specs: ${editingDev.name}` : 'Add Hardware Specs'}
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleSaveDevice} className="space-y-3 text-xs">
          {!editingDev && (
            <div className="inline-flex rounded-lg border bg-[var(--surface-2)] p-0.5 w-full">
              <button
                type="button"
                onClick={() => setDevMode('track')}
                className={`flex-1 py-1.5 rounded-md font-medium transition-colors ${
                  devMode === 'track' ? 'bg-indigo-500 text-white' : 'text-[var(--fg-muted)]'
                }`}
              >
                Track Existing CoreIPAM Device ({untrackedDevices.length})
              </button>
              <button
                type="button"
                onClick={() => setDevMode('create')}
                className={`flex-1 py-1.5 rounded-md font-medium transition-colors ${
                  devMode === 'create' ? 'bg-indigo-500 text-white' : 'text-[var(--fg-muted)]'
                }`}
              >
                Create New Physical Device
              </button>
            </div>
          )}

          {!editingDev && devMode === 'track' ? (
            <label className="block">
              <span className="text-[var(--fg-muted)]">Select Physical Device *</span>
              <select
                required
                value={trackDeviceId}
                onChange={(e) => setTrackDeviceId(e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]"
              >
                {untrackedDevices.length === 0 && <option value="">All physical devices are already tracked</option>}
                {untrackedDevices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.role}){d.primary_ip_address ? ` · ${d.primary_ip_address}` : ''}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-[var(--fg-muted)]">Device Name *</span>
                <input
                  required
                  value={dName}
                  onChange={(e) => setDName(e.target.value)}
                  className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] outline-none"
                />
              </label>
              <label className="block">
                <span className="text-[var(--fg-muted)]">Site *</span>
                <select
                  required
                  disabled={!!editingDev}
                  value={dSiteId}
                  onChange={(e) => setDSiteId(e.target.value)}
                  className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] disabled:opacity-60"
                >
                  {sites.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="text-[var(--fg-muted)]">Manufacturer</span>
                <input
                  value={dManufacturer}
                  onChange={(e) => setDManufacturer(e.target.value)}
                  className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] outline-none"
                />
              </label>
              <label className="block">
                <span className="text-[var(--fg-muted)]">Model</span>
                <input
                  value={dModel}
                  onChange={(e) => setDModel(e.target.value)}
                  className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] outline-none"
                />
              </label>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-[var(--fg-muted)]">Hardware Type</span>
              <CreatableSelect value={dHwType} onChange={setDHwType} options={hwTypes} />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Status</span>
              <CreatableSelect value={dStatus} onChange={setDStatus} options={devStatuses} />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">OS / Firmware</span>
              <input
                value={dOs}
                onChange={(e) => setDOs(e.target.value)}
                placeholder="e.g. Proxmox VE 8.3"
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] outline-none"
              />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Location Note</span>
              <input
                value={dLocation}
                onChange={(e) => setDLocation(e.target.value)}
                placeholder="e.g. Closet Shelf"
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] outline-none"
              />
            </label>
          </div>

          {(editingDev || devMode === 'create') && (
            <>
              <label className="block">
                <span className="text-[var(--fg-muted)]">Notes</span>
                <input
                  value={dNotes}
                  onChange={(e) => setDNotes(e.target.value)}
                  className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] outline-none"
                />
              </label>
              <CustomFieldsEditor entries={dCustomFields} onChange={setDCustomFields} entityType="device" />
            </>
          )}

          {editingDev && (
            <div className="border-t pt-3 space-y-2">
              <span className="text-[var(--fg-muted)] font-medium">Linked Device Purchases</span>
              {editingDev.linked_transactions.length > 0 && (
                <div className="space-y-1">
                  {editingDev.linked_transactions.map((tx) => (
                    <div
                      key={tx.id}
                      className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[var(--surface-2)]"
                    >
                      <span className="truncate">
                        {tx.item_name} — <strong>{formatCurrency(tx.cost)}</strong>
                      </span>
                      <button
                        type="button"
                        onClick={() => handleLinkDeviceTx(tx.id, null)}
                        className="p-0.5 text-[var(--fg-muted)] hover:text-rose-500"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <select
                value=""
                onChange={(e) => {
                  if (e.target.value) handleLinkDeviceTx(Number(e.target.value), editingDev.id);
                }}
                className="w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]"
              >
                <option value="">+ Link a purchase record to {editingDev.name}...</option>
                {transactions
                  .filter((t) => t.linked_device_id !== editingDev.id)
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.item_name} — {formatCurrency(t.cost)}
                    </option>
                  ))}
              </select>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setDevModalOpen(false)}
              className="px-3 py-1.5 rounded-lg border hover:bg-[var(--surface-2)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy || (!editingDev && devMode === 'track' && !trackDeviceId)}
              className="px-3.5 py-1.5 rounded-lg bg-indigo-500 text-white hover:bg-indigo-600 font-medium disabled:opacity-50"
            >
              {editingDev ? 'Save' : devMode === 'track' ? 'Track Device' : 'Create Device'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Component Create / Edit Modal */}
      <Modal
        open={!!compModalDev}
        onClose={() => {
          setCompModalDev(null);
          setEditingComp(null);
        }}
        title={editingComp ? `Edit Component (${compModalDev?.name})` : `Add Component to ${compModalDev?.name}`}
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleSaveComponent} className="space-y-3 text-xs">
          <div className="grid grid-cols-3 gap-3">
            <label className="col-span-2 block">
              <span className="text-[var(--fg-muted)]">Category *</span>
              <CreatableSelect value={cCategory} onChange={setCCategory} options={compCategories} />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Quantity</span>
              <input
                type="number"
                min={1}
                value={cQty}
                onChange={(e) => setCQty(e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] tabular-nums"
              />
            </label>
          </div>
          <label className="block">
            <span className="text-[var(--fg-muted)]">Model / Spec Description</span>
            <input
              value={cModelSpec}
              onChange={(e) => setCModelSpec(e.target.value)}
              placeholder="e.g. Intel Core i5-8500 (Coffee Lake)"
              className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]"
            />
          </label>
          <label className="block">
            <span className="text-[var(--fg-muted)]">Summary Highlight</span>
            <input
              value={cSummary}
              onChange={(e) => setCSummary(e.target.value)}
              placeholder="e.g. 6C / 6T, 32GB, 1TB"
              className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]"
            />
          </label>

          {/* Linked purchases & bundle parts */}
          <div className="border-t pt-3 space-y-2">
            <span className="text-[var(--fg-muted)] font-medium">Linked Purchases / Bundle Parts</span>
            {(cLinkedTxIds.length > 0 || cLinkedSubIds.length > 0) && (
              <div className="space-y-1">
                {cLinkedTxIds.map((id) => {
                  const tx = transactions.find((t) => t.id === id);
                  if (!tx) return null;
                  return (
                    <div key={`tx-${id}`} className="flex items-center justify-between px-2.5 py-1 rounded bg-[var(--surface-2)]">
                      <span className="truncate">{tx.item_name} — {formatCurrency(tx.cost)}</span>
                      <button
                        type="button"
                        onClick={() => setCLinkedTxIds((p) => p.filter((x) => x !== id))}
                        className="p-0.5 hover:text-rose-500"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
                {cLinkedSubIds.map((id) => {
                  const parent = transactions.find((t) => t.subitems.some((s) => s.id === id));
                  const sub = parent?.subitems.find((s) => s.id === id);
                  if (!parent || !sub) return null;
                  return (
                    <div key={`sub-${id}`} className="flex items-center justify-between px-2.5 py-1 rounded bg-violet-500/10">
                      <span className="truncate">↳ {sub.name} (from {parent.item_name})</span>
                      <button
                        type="button"
                        onClick={() => setCLinkedSubIds((p) => p.filter((x) => x !== id))}
                        className="p-0.5 hover:text-rose-500"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
            <select
              value=""
              onChange={(e) => {
                const v = e.target.value;
                if (!v) return;
                if (v.startsWith('tx:')) {
                  const id = Number(v.slice(3));
                  if (!cLinkedTxIds.includes(id)) setCLinkedTxIds((p) => [...p, id]);
                } else if (v.startsWith('sub:')) {
                  const id = Number(v.slice(4));
                  if (!cLinkedSubIds.includes(id)) setCLinkedSubIds((p) => [...p, id]);
                }
              }}
              className="w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]"
            >
              <option value="">+ Link a purchase or bundle part...</option>
              {transactions
                .filter((t) => !cLinkedTxIds.includes(t.id))
                .map((t) => (
                  <option key={`tx-${t.id}`} value={`tx:${t.id}`}>
                    {t.item_name} — {formatCurrency(t.cost)}
                  </option>
                ))}
              {transactions.flatMap((t) =>
                t.subitems
                  .filter((s) => !cLinkedSubIds.includes(s.id))
                  .map((s) => (
                    <option key={`sub-${s.id}`} value={`sub:${s.id}`}>
                      ↳ {s.name} (from {t.item_name})
                    </option>
                  ))
              )}
            </select>
          </div>

          <CustomFieldsEditor entries={cCustomFields} onChange={setCCustomFields} entityType="component" />
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setCompModalDev(null);
                setEditingComp(null);
              }}
              className="px-3 py-1.5 rounded-lg border hover:bg-[var(--surface-2)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-3.5 py-1.5 rounded-lg bg-indigo-500 text-white hover:bg-indigo-600 font-medium disabled:opacity-50"
            >
              {editingComp ? 'Save Changes' : 'Add Component'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={!!deletingComp}
        title="Delete Component?"
        description={deletingComp ? `Remove "${deletingComp.category}: ${deletingComp.model_spec}" from this device?` : ''}
        busy={busy}
        onConfirm={handleDeleteComponent}
        onClose={() => setDeletingComp(null)}
      />
    </div>
  );
};
