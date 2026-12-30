import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  ChevronRight,
  GripVertical,
  HardDrive,
  Link2,
  Package,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useHardwareSettings } from '../context/HardwareSettingsContext';
import { HardwareDevice, Transaction, TransactionSubitem } from '../types';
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
import { getContrastTextColor } from '../utils/color';

type SortKey =
  | 'sort_order'
  | 'item_name'
  | 'category'
  | 'quantity'
  | 'cost'
  | 'sold_price'
  | 'net'
  | 'purchase_date'
  | 'status';

function inferDrivePayload(name: string, desc: string, deviceId: number | null, txId: number, subId?: number | null) {
  const capMatch = name.match(/(\d+(?:\.\d+)?)\s*(TB|GB)/i);
  let capacity_gb = 0;
  let capacity_label = '';
  if (capMatch) {
    const val = parseFloat(capMatch[1]);
    const unit = capMatch[2].toUpperCase();
    capacity_gb = unit === 'TB' ? val * 1000 : val;
    capacity_label = `${capMatch[1]} ${unit}`;
  }
  let drive_type = 'NVMe SSD';
  let iface = 'NVMe PCIe';
  if (/nvme/i.test(name)) {
    drive_type = 'NVMe SSD';
    iface = 'NVMe PCIe';
  } else if (/portable/i.test(name)) {
    drive_type = 'Portable SSD';
    iface = 'USB-C / USB 3.2';
  } else if (/usb|flash|thumb|ventoy/i.test(name)) {
    drive_type = 'USB Flash Drive';
    iface = 'USB-A';
  } else if (/hdd|ironwolf|barracuda|red|exos|skyhawk|3\.5/i.test(name)) {
    drive_type = '3.5" HDD';
    iface = 'SATA III';
  } else if (/ssd|mx500|870|evo|qvo/i.test(name)) {
    drive_type = 'SATA SSD';
    iface = 'SATA III';
  }
  return {
    name,
    model: name,
    drive_type,
    interface: iface,
    capacity_gb,
    capacity_label,
    device_id: deviceId,
    linked_transaction_id: txId,
    linked_subitem_id: subId ?? null,
    status: deviceId ? 'In Use' : 'Spare',
    description: desc,
  };
}

export const PurchaseHistoryPage: React.FC = () => {
  const { user } = useAuth();
  const toast = useToast();
  const { settings, formatCurrency, getOptionNames, getOptionColor, refreshHardwareSettings } =
    useHardwareSettings();
  const canEdit = user?.role === 'admin' || user?.role === 'editor';
  const compact = settings.compact_tables === 'true';

  const [items, setItems] = useState<Transaction[]>([]);
  const [devices, setDevices] = useState<HardwareDevice[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [viewMode, setViewMode] = useState<'all' | 'bundles' | 'spares'>('all');
  const [expanded, setExpanded] = useState<Record<number, boolean>>({});
  const [sortKey, setSortKey] = useState<SortKey>('sort_order');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const [dragReadyId, setDragReadyId] = useState<number | null>(null);
  const [draggingId, setDraggingId] = useState<number | null>(null);
  const [dragOverId, setDragOverId] = useState<number | null>(null);

  // Transaction modal
  const [txOpen, setTxOpen] = useState(false);
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [tName, setTName] = useState('');
  const [tCat, setTCat] = useState('Server / PC');
  const [tQty, setTQty] = useState('1');
  const [tCost, setTCost] = useState('');
  const [tCostMode, setTCostMode] = useState<'total' | 'unit'>('total');
  const [tSold, setTSold] = useState('');
  const [tPDate, setTPDate] = useState('');
  const [tSDate, setTSDate] = useState('');
  const [tVendor, setTVendor] = useState('');
  const [tStatus, setTStatus] = useState('Owned');
  const [tDesc, setTDesc] = useState('');
  const [tDevId, setTDevId] = useState('');
  const [tCompId, setTCompId] = useState('');
  const [tCustomFields, setTCustomFields] = useState<CustomFieldEntry[]>([]);

  // Subitem modal
  const [subParent, setSubParent] = useState<Transaction | null>(null);
  const [editingSub, setEditingSub] = useState<TransactionSubitem | null>(null);
  const [sName, setSName] = useState('');
  const [sCat, setSCat] = useState('CPU');
  const [sQty, setSQty] = useState('1');
  const [sSold, setSSold] = useState('');
  const [sSDate, setSSDate] = useState('');
  const [sNotes, setSNotes] = useState('');
  const [sStatus, setSStatus] = useState('Owned');
  const [sDevId, setSDevId] = useState('');
  const [sCompId, setSCompId] = useState('');

  const [deletingTx, setDeletingTx] = useState<Transaction | null>(null);
  const [deletingSub, setDeletingSub] = useState<TransactionSubitem | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const [txs, devs] = await Promise.all([
        api.get<Transaction[]>('/transactions'),
        api.get<HardwareDevice[]>('/hardware?include_all_physical=true'),
      ]);
      setItems(txs);
      setDevices(devs);
    } catch (err: any) {
      toast.error(err.message || 'Failed to load purchase history');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const purchaseCats = getOptionNames('purchase_category');
  const purchaseStatuses = getOptionNames('purchase_status');
  const compCats = getOptionNames('component_category');

  const rowNumberMap = useMemo(() => {
    const ordered = [...items].sort((a, b) => a.sort_order - b.sort_order);
    const map = new Map<number, number>();
    ordered.forEach((tx, idx) => map.set(tx.id, idx + 1));
    return map;
  }, [items]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const isSpareSub = (s: TransactionSubitem) => s.status === 'Owned' && !s.linked_device_id && s.linked_drives.length === 0;
    const isSpareTx = (tx: Transaction) =>
      tx.subitems.length > 0
        ? tx.subitems.some(isSpareSub)
        : tx.status === 'Owned' && !tx.linked_device_id && tx.linked_drives.length === 0;

    const list = items.filter((item) => {
      if (categoryFilter !== 'All' && item.category !== categoryFilter) return false;
      if (statusFilter !== 'All' && item.status !== statusFilter) return false;
      if (viewMode === 'bundles' && item.subitems.length === 0) return false;
      if (viewMode === 'spares' && !isSpareTx(item)) return false;
      if (!q) return true;
      return (
        item.item_name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.vendor.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.subitems.some((s) => s.name.toLowerCase().includes(q) || (s.linked_device_name || '').toLowerCase().includes(q))
      );
    });

    const mult = sortDir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      const soldA = a.effective_sold_price ?? a.sold_price;
      const soldB = b.effective_sold_price ?? b.sold_price;
      switch (sortKey) {
        case 'item_name': return a.item_name.localeCompare(b.item_name) * mult;
        case 'category': return a.category.localeCompare(b.category) * mult;
        case 'status': return a.status.localeCompare(b.status) * mult;
        case 'quantity': return (a.quantity - b.quantity) * mult;
        case 'cost': return (a.cost - b.cost) * mult;
        case 'sold_price': return ((soldA ?? -1) - (soldB ?? -1)) * mult;
        case 'net': return ((a.cost - (soldA ?? 0)) - (b.cost - (soldB ?? 0))) * mult;
        case 'purchase_date': return a.purchase_date.localeCompare(b.purchase_date) * mult;
        default: return (a.sort_order - b.sort_order) * mult;
      }
    });
  }, [items, search, categoryFilter, statusFilter, viewMode, sortKey, sortDir]);

  const totals = useMemo(() => {
    let spent = 0;
    let sold = 0;
    for (const i of filtered) {
      spent += i.cost;
      sold += i.effective_sold_price ?? i.sold_price ?? 0;
    }
    return { spent, sold, net: spent - sold };
  }, [filtered]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortKey(key);
      setSortDir(key === 'sort_order' || key === 'item_name' || key === 'category' || key === 'status' ? 'asc' : 'desc');
    }
  };

  const openCreateTx = () => {
    setEditing(null);
    setTName('');
    setTCat(purchaseCats[0] || 'Server / PC');
    setTQty('1');
    setTCost('');
    setTCostMode('total');
    setTSold('');
    setTPDate('');
    setTSDate('');
    setTVendor('');
    setTStatus('Owned');
    setTDesc('');
    setTDevId('');
    setTCompId('');
    setTCustomFields([]);
    setTxOpen(true);
  };

  const openEditTx = (tx: Transaction) => {
    setEditing(tx);
    setTName(tx.item_name);
    setTCat(tx.category);
    setTQty(String(tx.quantity || 1));
    setTCost(String(tx.cost ?? ''));
    setTCostMode('total');
    setTSold(tx.sold_price !== null && tx.sold_price !== undefined ? String(tx.sold_price) : '');
    setTPDate(tx.purchase_date);
    setTSDate(tx.sold_date);
    setTVendor(tx.vendor);
    setTStatus(tx.status);
    setTDesc(tx.description);
    setTDevId(tx.linked_device_id ? String(tx.linked_device_id) : '');
    setTCompId(tx.linked_component_id ? String(tx.linked_component_id) : '');
    setTCustomFields(recordToEntries(tx.custom_fields));
    setTxOpen(true);
  };

  const handleSaveTx = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const qty = Math.max(1, Number(tQty) || 1);
      const rawCost = Number(tCost) || 0;
      const finalCost = tCostMode === 'unit' ? Math.round(rawCost * qty * 100) / 100 : rawCost;
      const payload = {
        item_name: tName.trim(),
        category: tCat,
        quantity: qty,
        cost: finalCost,
        sold_price: tSold.trim() === '' ? null : Number(tSold),
        purchase_date: tPDate,
        sold_date: tSDate,
        vendor: tVendor.trim(),
        status: tStatus,
        description: tDesc.trim(),
        linked_device_id: tDevId ? Number(tDevId) : null,
        linked_component_id: tDevId && tCompId ? Number(tCompId) : null,
        custom_fields: entriesToRecord(tCustomFields),
      };
      if (editing) {
        await api.put(`/transactions/${editing.id}`, payload);
        toast.success('Purchase record updated');
      } else {
        await api.post('/transactions', payload);
        toast.success('Purchase record added');
      }
      setTxOpen(false);
      await Promise.all([load(), refreshHardwareSettings()]);
    } catch (err: any) {
      toast.error(err.message || 'Failed to save purchase');
    } finally {
      setBusy(false);
    }
  };

  const openSubModal = (parent: Transaction, sub: TransactionSubitem | null) => {
    setSubParent(parent);
    setEditingSub(sub);
    if (sub) {
      setSName(sub.name);
      setSCat(sub.category);
      setSQty(String(sub.quantity || 1));
      setSSold(sub.sold_price !== null && sub.sold_price !== undefined ? String(sub.sold_price) : '');
      setSSDate(sub.sold_date);
      setSNotes(sub.buyer_notes);
      setSStatus(sub.status);
      setSDevId(sub.linked_device_id ? String(sub.linked_device_id) : '');
      setSCompId(sub.linked_component_id ? String(sub.linked_component_id) : '');
    } else {
      setSName('');
      setSCat(compCats[0] || 'CPU');
      setSQty('1');
      setSSold('');
      setSSDate('');
      setSNotes('');
      setSStatus('Owned');
      setSDevId(parent.linked_device_id ? String(parent.linked_device_id) : '');
      setSCompId('');
    }
  };

  const handleSaveSub = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subParent) return;
    setBusy(true);
    try {
      const payload = {
        name: sName.trim(),
        category: sCat,
        quantity: Math.max(1, Number(sQty) || 1),
        sold_price: sSold.trim() === '' ? null : Number(sSold),
        sold_date: sSDate,
        buyer_notes: sNotes.trim(),
        status: sStatus,
        linked_device_id: sDevId ? Number(sDevId) : null,
        linked_component_id: sDevId && sCompId ? Number(sCompId) : null,
      };
      if (editingSub) {
        await api.put(`/transactions/subitems/${editingSub.id}`, payload);
        toast.success('Bundle part updated');
      } else {
        await api.post(`/transactions/${subParent.id}/subitems`, payload);
        setExpanded((p) => ({ ...p, [subParent.id]: true }));
        toast.success('Bundle part added');
      }
      setSubParent(null);
      setEditingSub(null);
      await load();
    } catch (err: any) {
      toast.error(err.message || 'Failed to save bundle part');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateDrive = async (tx: Transaction, sub?: TransactionSubitem) => {
    try {
      const payload = inferDrivePayload(
        sub ? sub.name : tx.item_name,
        sub ? `From ${tx.item_name}${sub.buyer_notes ? ` · ${sub.buyer_notes}` : ''}` : tx.description,
        sub ? sub.linked_device_id ?? null : tx.linked_device_id ?? null,
        tx.id,
        sub?.id
      );
      await api.post('/drives', payload);
      toast.success(`Added "${payload.name}" to Storage & SMART`);
      await load();
    } catch (err: any) {
      toast.error(err.message || 'Failed to create storage drive');
    }
  };

  const handleDrop = async (targetId: number) => {
    const srcId = draggingId;
    setDragReadyId(null);
    setDraggingId(null);
    setDragOverId(null);
    if (!srcId || srcId === targetId) return;
    const base = [...items].sort((a, b) => a.sort_order - b.sort_order);
    const fromIdx = base.findIndex((t) => t.id === srcId);
    const toIdx = base.findIndex((t) => t.id === targetId);
    if (fromIdx === -1 || toIdx === -1) return;
    const next = [...base];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    const renumbered = next.map((t, idx) => ({ ...t, sort_order: idx }));
    setItems(renumbered);
    setSortKey('sort_order');
    setSortDir('asc');
    try {
      await api.post('/transactions/reorder', { ordered_ids: renumbered.map((t) => t.id) });
    } catch (err: any) {
      toast.error(err.message || 'Failed to save order');
      await load();
    }
  };

  const handleDeleteTx = async () => {
    if (!deletingTx) return;
    setBusy(true);
    try {
      await api.del(`/transactions/${deletingTx.id}`);
      setDeletingTx(null);
      toast.success('Record deleted');
      await load();
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete record');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteSub = async () => {
    if (!deletingSub) return;
    setBusy(true);
    try {
      await api.del(`/transactions/subitems/${deletingSub.id}`);
      setDeletingSub(null);
      toast.success('Bundle part deleted');
      await load();
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete part');
    } finally {
      setBusy(false);
    }
  };

  const selectedTxDevice = devices.find((d) => String(d.id) === tDevId) || null;
  const selectedSubDevice = devices.find((d) => String(d.id) === sDevId) || null;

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
        {active ? (sortDir === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />) : <ArrowUpDown className="w-3 h-3 opacity-40" />}
      </button>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Purchase &amp; Sold History</h1>
          <p className="text-xs text-[var(--fg-muted)]">
            Track homelab spend, recovered sales, bundle parts, and link purchases directly to CoreIPAM devices
          </p>
        </div>
        {canEdit && (
          <button
            onClick={openCreateTx}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white text-xs font-medium shadow-sm"
          >
            <Plus className="w-3.5 h-3.5" /> Add Record
          </button>
        )}
      </div>

      {/* KPI strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border bg-[var(--surface)] p-3.5 card-elevated">
          <div className="text-[11px] text-[var(--fg-muted)]">Total Spent</div>
          <div className="text-2xl font-semibold tabular-nums mt-1">{formatCurrency(totals.spent)}</div>
        </div>
        <div className="rounded-xl border bg-[var(--surface)] p-3.5 card-elevated">
          <div className="text-[11px] text-[var(--fg-muted)]">Recovered (Sold)</div>
          <div className="text-2xl font-semibold tabular-nums mt-1 text-emerald-600 dark:text-emerald-400">{formatCurrency(totals.sold)}</div>
        </div>
        <div className="rounded-xl border bg-[var(--surface)] p-3.5 card-elevated">
          <div className="text-[11px] text-[var(--fg-muted)]">Net Cost</div>
          <div className="text-2xl font-semibold tabular-nums mt-1 text-[var(--accent-fg)]">{formatCurrency(totals.net)}</div>
        </div>
        <div className="rounded-xl border bg-[var(--surface)] p-3.5 card-elevated">
          <div className="text-[11px] text-[var(--fg-muted)]">Showing Records</div>
          <div className="text-2xl font-semibold tabular-nums mt-1">{filtered.length}</div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border bg-[var(--surface)] p-0.5 text-xs">
            {(['all', 'bundles', 'spares'] as const).map((m) => (
              <button
                key={m}
                onClick={() => setViewMode(m)}
                className={`px-2.5 py-1.5 rounded-md font-medium capitalize ${
                  viewMode === m ? 'bg-indigo-500 text-white' : 'text-[var(--fg-muted)] hover:text-[var(--fg)]'
                }`}
              >
                {m === 'spares' ? 'Spares (Unassigned)' : m}
              </button>
            ))}
          </div>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search items, vendors, parts..."
            className="w-full sm:w-64 px-3 py-1.5 rounded-lg border bg-[var(--surface)] text-xs outline-none"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} className="px-2.5 py-1.5 rounded-lg border bg-[var(--surface)] text-xs">
            <option value="All">All categories</option>
            {purchaseCats.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="px-2.5 py-1.5 rounded-lg border bg-[var(--surface)] text-xs">
            <option value="All">All statuses</option>
            {purchaseStatuses.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
      </div>

      {loading ? (
        <div className="h-56 rounded-2xl border bg-[var(--surface)] skeleton-pulse" />
      ) : filtered.length === 0 ? (
        <EmptyState title="No purchase records" description="Log hardware you have bought or sold to track net spend." />
      ) : (
        <div className="rounded-2xl border bg-[var(--surface)] overflow-x-auto card-elevated">
          <table className="w-full text-left text-xs min-w-[1040px]">
            <thead className="border-b bg-[var(--surface-2)]/60">
              <tr>
                <th className="px-3 py-2.5 w-16">{renderSortBtn('#', 'sort_order')}</th>
                <th className="px-3 py-2.5 min-w-[260px]">{renderSortBtn('Item', 'item_name')}</th>
                <th className="px-3 py-2.5">{renderSortBtn('Category', 'category')}</th>
                <th className="px-2 py-2.5 text-right">{renderSortBtn('Qty', 'quantity', true)}</th>
                <th className="px-3 py-2.5 text-right">{renderSortBtn('Cost', 'cost', true)}</th>
                <th className="px-3 py-2.5 text-right">{renderSortBtn('Sold', 'sold_price', true)}</th>
                <th className="px-3 py-2.5 text-right">{renderSortBtn('Net', 'net', true)}</th>
                <th className="px-3 py-2.5">{renderSortBtn('Date', 'purchase_date')}</th>
                <th className="px-3 py-2.5">{renderSortBtn('Status', 'status')}</th>
                {canEdit && <th className="px-4 py-2.5 text-right uppercase text-[10px] font-semibold text-[var(--fg-muted)]">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y">
              {filtered.map((tx) => {
                const effSold = tx.effective_sold_price ?? tx.sold_price;
                const net = tx.cost - (effSold ?? 0);
                const hasSubs = tx.subitems.length > 0;
                const isExp = !!expanded[tx.id] || viewMode === 'spares';
                const isSpare = !hasSubs && tx.status === 'Owned' && !tx.linked_device_id && tx.linked_drives.length === 0;
                const catColor = getOptionColor('purchase_category', tx.category);
                const stColor = getOptionColor('purchase_status', tx.status);
                const isDragOver = dragOverId === tx.id && draggingId !== tx.id;

                return (
                  <React.Fragment key={tx.id}>
                    <tr
                      draggable={dragReadyId === tx.id}
                      onDragStart={(e) => {
                        setDraggingId(tx.id);
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', String(tx.id));
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        if (draggingId && draggingId !== tx.id && dragOverId !== tx.id) setDragOverId(tx.id);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        handleDrop(tx.id);
                      }}
                      onDragEnd={() => {
                        setDragReadyId(null);
                        setDraggingId(null);
                        setDragOverId(null);
                      }}
                      className={`hover:bg-[var(--surface-2)]/40 transition-colors ${draggingId === tx.id ? 'opacity-45' : ''} ${isDragOver ? 'bg-indigo-500/10' : ''}`}
                    >
                      <td className={`px-3 ${compact ? 'py-2' : 'py-2.5'} whitespace-nowrap`}>
                        <div className="inline-flex items-center gap-1">
                          {canEdit && (
                            <span
                              onMouseDown={() => setDragReadyId(tx.id)}
                              onMouseUp={() => setDragReadyId(null)}
                              className="cursor-grab text-[var(--fg-muted)] hover:text-[var(--fg)]"
                            >
                              <GripVertical className="w-3.5 h-3.5" />
                            </span>
                          )}
                          <span className="font-mono text-[var(--fg-muted)]">{rowNumberMap.get(tx.id) ?? 0}</span>
                        </div>
                      </td>
                      <td className={`px-3 ${compact ? 'py-2' : 'py-2.5'}`}>
                        <div className="font-semibold">{tx.item_name}</div>
                        {tx.description && <div className="text-[11px] text-[var(--fg-muted)] line-clamp-2">{tx.description}</div>}
                        {tx.vendor && <div className="text-[10px] text-[var(--fg-muted)]">{tx.vendor}</div>}
                        <div className="flex flex-wrap items-center gap-1 mt-1">
                          {hasSubs && (
                            <button
                              onClick={() => setExpanded((p) => ({ ...p, [tx.id]: !p[tx.id] }))}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-violet-500/15 text-violet-700 dark:text-violet-300 text-[10px] font-semibold"
                            >
                              {isExp ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                              <Package className="w-3 h-3" /> {tx.subitems.length} parts
                            </button>
                          )}
                          {isSpare && (
                            <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px] font-medium">
                              Spare
                            </span>
                          )}
                          {tx.linked_device_id && tx.linked_device_name && (
                            <Link
                              to={`/hardware?device=${tx.linked_device_id}`}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-500/15 text-[var(--accent-fg)] text-[10px] font-medium hover:bg-indigo-500/25"
                            >
                              <Link2 className="w-2.5 h-2.5" />
                              {tx.linked_device_name}
                              {tx.linked_component_category ? ` · ${tx.linked_component_category}` : ''}
                            </Link>
                          )}
                          {tx.linked_drives.length > 0 && (
                            <Link
                              to="/storage"
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-violet-500/10 text-violet-700 dark:text-violet-300 text-[10px] font-medium"
                            >
                              <HardDrive className="w-2.5 h-2.5" />
                              {tx.linked_drives.length === 1 ? tx.linked_drives[0].name : `${tx.linked_drives.length} Drives`}
                            </Link>
                          )}
                        </div>
                      </td>
                      <td className={`px-3 ${compact ? 'py-2' : 'py-2.5'} whitespace-nowrap`}>
                        <span
                          className="text-[10px] font-semibold px-2 py-0.5 rounded"
                          style={{ backgroundColor: catColor, color: getContrastTextColor(catColor) }}
                        >
                          {tx.category}
                        </span>
                      </td>
                      <td className={`px-2 ${compact ? 'py-2' : 'py-2.5'} text-right tabular-nums`}>{tx.quantity}</td>
                      <td className={`px-3 ${compact ? 'py-2' : 'py-2.5'} text-right tabular-nums font-medium whitespace-nowrap`}>
                        <div>{formatCurrency(tx.cost)}</div>
                        {tx.quantity > 1 && tx.cost > 0 && (
                          <div className="text-[10px] text-[var(--fg-muted)]">{formatCurrency(tx.cost / tx.quantity)}/ea</div>
                        )}
                      </td>
                      <td className={`px-3 ${compact ? 'py-2' : 'py-2.5'} text-right tabular-nums text-emerald-600 dark:text-emerald-400 font-medium whitespace-nowrap`}>
                        {effSold !== null && effSold !== undefined ? formatCurrency(effSold) : '—'}
                      </td>
                      <td className={`px-3 ${compact ? 'py-2' : 'py-2.5'} text-right tabular-nums font-semibold whitespace-nowrap`}>
                        {formatCurrency(net)}
                      </td>
                      <td className={`px-3 ${compact ? 'py-2' : 'py-2.5'} font-mono text-[11px] text-[var(--fg-muted)] whitespace-nowrap`}>
                        {tx.purchase_date || '—'}
                      </td>
                      <td className={`px-3 ${compact ? 'py-2' : 'py-2.5'} whitespace-nowrap`}>
                        <span
                          className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border"
                          style={{ borderColor: `${stColor}55`, backgroundColor: `${stColor}18`, color: stColor }}
                        >
                          {tx.status}
                        </span>
                      </td>
                      {canEdit && (
                        <td className={`px-4 ${compact ? 'py-2' : 'py-2.5'} text-right whitespace-nowrap`}>
                          <button
                            onClick={() => openSubModal(tx, null)}
                            title="Add bundle part"
                            className="inline-flex p-1.5 rounded-lg hover:bg-violet-500/15 text-violet-600 dark:text-violet-400"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleCreateDrive(tx)}
                            title="Add to Storage & SMART"
                            className="inline-flex p-1.5 rounded-lg hover:bg-indigo-500/15 text-[var(--accent-fg)]"
                          >
                            <HardDrive className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => openEditTx(tx)}
                            className="inline-flex p-1.5 rounded-lg hover:bg-[var(--surface-2)] text-[var(--fg-muted)] hover:text-[var(--fg)]"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => setDeletingTx(tx)}
                            className="inline-flex p-1.5 rounded-lg hover:bg-rose-500/15 text-[var(--fg-muted)] hover:text-rose-500"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>

                    {hasSubs && isExp && tx.subitems.map((sub) => (
                      <tr key={sub.id} className="bg-[var(--surface-2)]/25 hover:bg-[var(--surface-2)]/45">
                        <td className="px-3 py-1.5 text-right text-[var(--fg-muted)]">↳</td>
                        <td className="px-3 py-1.5">
                          <div className="font-medium">{sub.name}</div>
                          <div className="flex flex-wrap gap-1 mt-0.5">
                            {sub.linked_device_id && sub.linked_device_name ? (
                              <Link
                                to={`/hardware?device=${sub.linked_device_id}`}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-indigo-500/15 text-[var(--accent-fg)] text-[10px]"
                              >
                                <Link2 className="w-2.5 h-2.5" />
                                {sub.linked_device_name}{sub.linked_component_category ? ` · ${sub.linked_component_category}` : ''}
                              </Link>
                            ) : sub.status === 'Owned' ? (
                              <span className="px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px]">
                                Spare
                              </span>
                            ) : null}
                            {sub.linked_drives.map((dr) => (
                              <Link key={dr.id} to="/storage" className="px-1.5 py-0.5 rounded-full bg-violet-500/10 text-violet-700 dark:text-violet-300 text-[10px]">
                                {dr.name}
                              </Link>
                            ))}
                          </div>
                        </td>
                        <td className="px-3 py-1.5 text-[11px] text-[var(--fg-muted)]">{sub.category}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums text-[var(--fg-muted)]">{sub.quantity}</td>
                        <td className="px-3 py-1.5 text-right text-[10px] text-[var(--fg-muted)]">Included</td>
                        <td className="px-3 py-1.5 text-right tabular-nums text-emerald-600 dark:text-emerald-400">
                          {sub.sold_price !== null && sub.sold_price !== undefined ? formatCurrency(sub.sold_price) : '—'}
                        </td>
                        <td className="px-3 py-1.5 text-right text-[var(--fg-muted)]">—</td>
                        <td className="px-3 py-1.5 font-mono text-[10px] text-[var(--fg-muted)]">{sub.sold_date || '—'}</td>
                        <td className="px-3 py-1.5 text-[10px]">{sub.status}</td>
                        {canEdit && (
                          <td className="px-4 py-1.5 text-right whitespace-nowrap">
                            <button
                              onClick={() => handleCreateDrive(tx, sub)}
                              title="Add part to Storage & SMART"
                              className="inline-flex p-1 rounded hover:bg-indigo-500/15 text-[var(--accent-fg)]"
                            >
                              <HardDrive className="w-3 h-3" />
                            </button>
                            <button
                              onClick={() => openSubModal(tx, sub)}
                              className="inline-flex p-1 rounded hover:bg-[var(--surface-2)] text-[var(--fg-muted)] hover:text-[var(--fg)]"
                            >
                              <Pencil className="w-3 h-3" />
                            </button>
                            <button
                              onClick={() => setDeletingSub(sub)}
                              className="inline-flex p-1 rounded hover:bg-rose-500/15 text-[var(--fg-muted)] hover:text-rose-500"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Transaction Create / Edit Modal */}
      <Modal open={txOpen} onClose={() => setTxOpen(false)} title={editing ? 'Edit Purchase Record' : 'New Purchase Record'} maxWidth="max-w-xl">
        <form onSubmit={handleSaveTx} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <label className="block col-span-2">
              <span className="text-[var(--fg-muted)]">Item Name *</span>
              <input required value={tName} onChange={(e) => setTName(e.target.value)} placeholder="HP EliteDesk 800 G4 SFF" className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Category</span>
              <CreatableSelect value={tCat} onChange={setTCat} options={purchaseCats} />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Status</span>
              <CreatableSelect value={tStatus} onChange={setTStatus} options={purchaseStatuses} />
            </label>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <label className="block">
              <span className="text-[var(--fg-muted)]">Quantity</span>
              <input type="number" min={1} value={tQty} onChange={(e) => setTQty(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] tabular-nums" />
            </label>
            <label className="block">
              <div className="flex items-center justify-between">
                <span className="text-[var(--fg-muted)]">{tCostMode === 'total' ? 'Total Cost' : 'Unit Cost'} ({settings.currency_symbol})</span>
                <button type="button" onClick={() => setTCostMode((m) => (m === 'total' ? 'unit' : 'total'))} className="text-[10px] text-[var(--accent-fg)] hover:underline">
                  {tCostMode === 'total' ? 'Per unit?' : 'Total?'}
                </button>
              </div>
              <input type="number" step="0.01" value={tCost} onChange={(e) => setTCost(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] tabular-nums" />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Sold Price ({settings.currency_symbol})</span>
              <input type="number" step="0.01" value={tSold} onChange={(e) => setTSold(e.target.value)} placeholder="Optional" className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] tabular-nums" />
            </label>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <label className="block">
              <div className="flex items-center justify-between">
                <span className="text-[var(--fg-muted)]">Purchase Date</span>
                <button type="button" onClick={() => setTPDate(new Date().toISOString().slice(0, 10))} className="text-[10px] text-[var(--accent-fg)] hover:underline">Today</button>
              </div>
              <input type="date" value={tPDate} onChange={(e) => setTPDate(e.target.value)} className="mt-1 w-full px-2.5 py-2 rounded-lg border bg-[var(--surface-2)]" />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Sold Date</span>
              <input type="date" value={tSDate} onChange={(e) => setTSDate(e.target.value)} className="mt-1 w-full px-2.5 py-2 rounded-lg border bg-[var(--surface-2)]" />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Vendor / Buyer</span>
              <input value={tVendor} onChange={(e) => setTVendor(e.target.value)} placeholder="eBay, Amazon..." className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-[var(--fg-muted)]">Linked Physical Device</span>
              <select
                value={tDevId}
                onChange={(e) => {
                  setTDevId(e.target.value);
                  setTCompId('');
                }}
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]"
              >
                <option value="">Unlinked / Spare</option>
                {devices.map((d) => (
                  <option key={d.id} value={d.id}>{d.name} ({d.role})</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Component (Optional)</span>
              <select
                disabled={!selectedTxDevice}
                value={tCompId}
                onChange={(e) => setTCompId(e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] disabled:opacity-50"
              >
                <option value="">Whole Device</option>
                {(selectedTxDevice?.components ?? []).map((c) => (
                  <option key={c.id} value={c.id}>{c.category} — {c.model_spec || c.summary}</option>
                ))}
              </select>
            </label>
          </div>
          <label className="block">
            <span className="text-[var(--fg-muted)]">Description</span>
            <input value={tDesc} onChange={(e) => setTDesc(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
          </label>
          <CustomFieldsEditor entries={tCustomFields} onChange={setTCustomFields} entityType="transaction" />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setTxOpen(false)} className="px-3 py-1.5 rounded-lg border hover:bg-[var(--surface-2)]">Cancel</button>
            <button type="submit" disabled={busy} className="px-3.5 py-1.5 rounded-lg bg-indigo-500 text-white font-medium disabled:opacity-50">
              {editing ? 'Save Changes' : 'Add Record'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Bundle Subitem Modal */}
      <Modal open={!!subParent} onClose={() => { setSubParent(null); setEditingSub(null); }} title={editingSub ? 'Edit Bundle Part' : `Add Part to ${subParent?.item_name ?? ''}`} maxWidth="max-w-lg">
        <form onSubmit={handleSaveSub} className="space-y-3 text-xs">
          <label className="block">
            <span className="text-[var(--fg-muted)]">Part Name *</span>
            <input required value={sName} onChange={(e) => setSName(e.target.value)} placeholder="SK Hynix 16GB DDR4" className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
          </label>
          <div className="grid grid-cols-3 gap-3">
            <label className="col-span-2 block">
              <span className="text-[var(--fg-muted)]">Category</span>
              <CreatableSelect value={sCat} onChange={setSCat} options={compCats} />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Quantity</span>
              <input type="number" min={1} value={sQty} onChange={(e) => setSQty(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] tabular-nums" />
            </label>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <label className="block">
              <span className="text-[var(--fg-muted)]">Status</span>
              <CreatableSelect value={sStatus} onChange={setSStatus} options={purchaseStatuses} />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Sold Price</span>
              <input type="number" step="0.01" value={sSold} onChange={(e) => setSSold(e.target.value)} placeholder="Optional" className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] tabular-nums" />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Sold Date</span>
              <input type="date" value={sSDate} onChange={(e) => setSSDate(e.target.value)} className="mt-1 w-full px-2.5 py-2 rounded-lg border bg-[var(--surface-2)]" />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-[var(--fg-muted)]">Installed In Device</span>
              <select value={sDevId} onChange={(e) => { setSDevId(e.target.value); setSCompId(''); }} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]">
                <option value="">Unassigned / Spare</option>
                {devices.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Component</span>
              <select disabled={!selectedSubDevice} value={sCompId} onChange={(e) => setSCompId(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] disabled:opacity-50">
                <option value="">Device level</option>
                {(selectedSubDevice?.components ?? []).map((c) => (
                  <option key={c.id} value={c.id}>{c.category} — {c.model_spec || c.summary}</option>
                ))}
              </select>
            </label>
          </div>
          <label className="block">
            <span className="text-[var(--fg-muted)]">Notes</span>
            <input value={sNotes} onChange={(e) => setSNotes(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => { setSubParent(null); setEditingSub(null); }} className="px-3 py-1.5 rounded-lg border hover:bg-[var(--surface-2)]">Cancel</button>
            <button type="submit" disabled={busy} className="px-3.5 py-1.5 rounded-lg bg-indigo-500 text-white font-medium disabled:opacity-50">Save Part</button>
          </div>
        </form>
      </Modal>

      <ConfirmModal open={!!deletingTx} title="Delete Purchase Record?" description={deletingTx ? `Delete "${deletingTx.item_name}" and its bundle parts?` : ''} busy={busy} onConfirm={handleDeleteTx} onClose={() => setDeletingTx(null)} />
      <ConfirmModal open={!!deletingSub} title="Delete Bundle Part?" description={deletingSub ? `Remove "${deletingSub.name}" from this bundle?` : ''} busy={busy} onConfirm={handleDeleteSub} onClose={() => setDeletingSub(null)} />
    </div>
  );
};
