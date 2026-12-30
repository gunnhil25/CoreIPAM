import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, ExternalLink, Pencil, Plus, ShoppingCart, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useHardwareSettings } from '../context/HardwareSettingsContext';
import { HardwareDevice, WishlistItem } from '../types';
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
import { toExternalHref } from '../utils/url';

const PRIORITY_COLOR: Record<string, string> = {
  High: '#ef4444',
  Medium: '#f59e0b',
  Low: '#64748b',
};

export const WishlistPage: React.FC = () => {
  const { user } = useAuth();
  const toast = useToast();
  const { settings, formatCurrency, getOptionNames, getOptionColor, refreshHardwareSettings } =
    useHardwareSettings();
  const canEdit = user?.role === 'admin' || user?.role === 'editor';

  const [items, setItems] = useState<WishlistItem[]>([]);
  const [devices, setDevices] = useState<HardwareDevice[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('All');
  const [priorityFilter, setPriorityFilter] = useState('All');
  const [sortBy, setSortBy] = useState<'priority' | 'cost_desc' | 'cost_asc' | 'name'>('priority');

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<WishlistItem | null>(null);
  const [wName, setWName] = useState('');
  const [wRole, setWRole] = useState('Storage');
  const [wBrand, setWBrand] = useState('');
  const [wModel, setWModel] = useState('');
  const [wCost, setWCost] = useState('');
  const [wPriority, setWPriority] = useState<'High' | 'Medium' | 'Low'>('Medium');
  const [wStatus, setWStatus] = useState('Researching');
  const [wUrl, setWUrl] = useState('');
  const [wDesc, setWDesc] = useState('');
  const [wCustomFields, setWCustomFields] = useState<CustomFieldEntry[]>([]);

  const [buying, setBuying] = useState<WishlistItem | null>(null);
  const [actualCost, setActualCost] = useState('');
  const [vendor, setVendor] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(new Date().toISOString().slice(0, 10));
  const [linkDeviceId, setLinkDeviceId] = useState('');

  const [deleting, setDeleting] = useState<WishlistItem | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const [list, devs] = await Promise.all([
        api.get<WishlistItem[]>('/wishlist'),
        api.get<HardwareDevice[]>('/hardware?include_all_physical=true'),
      ]);
      setItems(list);
      setDevices(devs);
    } catch (err: any) {
      toast.error(err.message || 'Failed to load wishlist');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const roles = getOptionNames('wishlist_role');
  const statuses = getOptionNames('wishlist_status');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = items.filter((i) => {
      if (roleFilter !== 'All' && i.role !== roleFilter) return false;
      if (priorityFilter !== 'All' && i.priority !== priorityFilter) return false;
      if (!q) return true;
      return (
        i.name.toLowerCase().includes(q) ||
        i.brand.toLowerCase().includes(q) ||
        i.model.toLowerCase().includes(q) ||
        i.role.toLowerCase().includes(q) ||
        i.description.toLowerCase().includes(q)
      );
    });
    const pOrder: Record<string, number> = { High: 0, Medium: 1, Low: 2 };
    return [...list].sort((a, b) => {
      if (sortBy === 'cost_desc') return (b.estimated_cost ?? 0) - (a.estimated_cost ?? 0);
      if (sortBy === 'cost_asc') return (a.estimated_cost ?? 0) - (b.estimated_cost ?? 0);
      if (sortBy === 'name') return a.name.localeCompare(b.name);
      return (pOrder[a.priority] ?? 1) - (pOrder[b.priority] ?? 1);
    });
  }, [items, search, roleFilter, priorityFilter, sortBy]);

  const activeBudget = useMemo(
    () => items.filter((i) => i.status !== 'Purchased').reduce((acc, i) => acc + (i.estimated_cost ?? 0), 0),
    [items]
  );
  const readyBudget = useMemo(
    () => items.filter((i) => i.status === 'Ready to Buy').reduce((acc, i) => acc + (i.estimated_cost ?? 0), 0),
    [items]
  );

  const openCreate = () => {
    setEditing(null);
    setWName('');
    setWRole(roles[0] || 'Storage');
    setWBrand('');
    setWModel('');
    setWCost('');
    setWPriority('Medium');
    setWStatus('Researching');
    setWUrl('');
    setWDesc('');
    setWCustomFields([]);
    setFormOpen(true);
  };

  const openEdit = (i: WishlistItem) => {
    setEditing(i);
    setWName(i.name);
    setWRole(i.role);
    setWBrand(i.brand);
    setWModel(i.model);
    setWCost(i.estimated_cost !== null && i.estimated_cost !== undefined ? String(i.estimated_cost) : '');
    setWPriority(i.priority);
    setWStatus(i.status);
    setWUrl(i.url);
    setWDesc(i.description);
    setWCustomFields(recordToEntries(i.custom_fields));
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const payload = {
        name: wName.trim(),
        role: wRole,
        brand: wBrand.trim(),
        model: wModel.trim(),
        estimated_cost: wCost.trim() === '' ? null : Number(wCost),
        priority: wPriority,
        status: wStatus,
        url: wUrl.trim(),
        description: wDesc.trim(),
        custom_fields: entriesToRecord(wCustomFields),
      };
      if (editing) {
        await api.put(`/wishlist/${editing.id}`, payload);
        toast.success('Wishlist item updated');
      } else {
        await api.post('/wishlist', payload);
        toast.success('Added to wishlist');
      }
      setFormOpen(false);
      await Promise.all([load(), refreshHardwareSettings()]);
    } catch (err: any) {
      toast.error(err.message || 'Failed to save wishlist item');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!buying) return;
    setBusy(true);
    try {
      await api.post(`/wishlist/${buying.id}/purchase`, {
        actual_cost: actualCost.trim() === '' ? null : Number(actualCost),
        vendor: vendor.trim(),
        purchase_date: purchaseDate,
        linked_device_id: linkDeviceId ? Number(linkDeviceId) : null,
      });
      setBuying(null);
      toast.success('Marked purchased & logged in Purchase History');
      await load();
    } catch (err: any) {
      toast.error(err.message || 'Purchase conversion failed');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await api.del(`/wishlist/${deleting.id}`);
      setDeleting(null);
      toast.success('Removed from wishlist');
      await load();
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete item');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Wishlist</h1>
          <p className="text-xs text-[var(--fg-muted)]">
            Plan future homelab upgrades and convert items directly into Purchase History
          </p>
        </div>
        {canEdit && (
          <button
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white text-xs font-medium shadow-sm"
          >
            <Plus className="w-3.5 h-3.5" /> Add Item
          </button>
        )}
      </div>

      {/* KPI strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border bg-[var(--surface)] p-3.5 card-elevated">
          <div className="text-[11px] text-[var(--fg-muted)]">Active Items</div>
          <div className="text-2xl font-semibold tabular-nums mt-1">{items.filter((i) => i.status !== 'Purchased').length}</div>
        </div>
        <div className="rounded-xl border bg-[var(--surface)] p-3.5 card-elevated">
          <div className="text-[11px] text-[var(--fg-muted)]">Planned Budget</div>
          <div className="text-2xl font-semibold tabular-nums mt-1 text-fuchsia-600 dark:text-fuchsia-400">{formatCurrency(activeBudget)}</div>
        </div>
        <div className="rounded-xl border bg-[var(--surface)] p-3.5 card-elevated">
          <div className="text-[11px] text-[var(--fg-muted)]">Ready to Buy</div>
          <div className="text-2xl font-semibold tabular-nums mt-1 text-emerald-600 dark:text-emerald-400">{formatCurrency(readyBudget)}</div>
        </div>
        <div className="rounded-xl border bg-[var(--surface)] p-3.5 card-elevated">
          <div className="text-[11px] text-[var(--fg-muted)]">High Priority</div>
          <div className="text-2xl font-semibold tabular-nums mt-1 text-rose-600 dark:text-rose-400">
            {items.filter((i) => i.priority === 'High' && i.status !== 'Purchased').length}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search name, role, brand, model..."
          className="w-full sm:w-64 px-3 py-1.5 rounded-lg border bg-[var(--surface)] text-xs outline-none"
        />
        <div className="flex flex-wrap gap-2">
          <select value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} className="px-2.5 py-1.5 rounded-lg border bg-[var(--surface)] text-xs">
            <option value="All">All roles</option>
            {roles.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
          <select value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)} className="px-2.5 py-1.5 rounded-lg border bg-[var(--surface)] text-xs">
            <option value="All">All priorities</option>
            <option value="High">High</option>
            <option value="Medium">Medium</option>
            <option value="Low">Low</option>
          </select>
          <select value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)} className="px-2.5 py-1.5 rounded-lg border bg-[var(--surface)] text-xs">
            <option value="priority">Sort: Priority</option>
            <option value="cost_desc">Sort: Cost (High → Low)</option>
            <option value="cost_asc">Sort: Cost (Low → High)</option>
            <option value="name">Sort: Name</option>
          </select>
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          <div className="h-40 rounded-2xl border bg-[var(--surface)] skeleton-pulse" />
          <div className="h-40 rounded-2xl border bg-[var(--surface)] skeleton-pulse" />
          <div className="h-40 rounded-2xl border bg-[var(--surface)] skeleton-pulse" />
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState title="Wishlist is empty" description="Add future upgrades like switches, drives, racks, or IoT gear." />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((item) => {
            const isPurchased = item.status === 'Purchased';
            const roleColor = getOptionColor('wishlist_role', item.role);
            const stColor = getOptionColor('wishlist_status', item.status);
            const pColor = PRIORITY_COLOR[item.priority] || '#64748b';
            const href = toExternalHref(item.url);

            return (
              <div
                key={item.id}
                className={`rounded-2xl border bg-[var(--surface)] p-4 flex flex-col justify-between gap-3 card-elevated ${
                  isPurchased ? 'opacity-70' : ''
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className="text-[10px] font-semibold px-2 py-0.5 rounded"
                          style={{ backgroundColor: roleColor, color: getContrastTextColor(roleColor) }}
                        >
                          {item.role}
                        </span>
                        <span
                          className="text-[10px] font-semibold px-2 py-0.5 rounded-full border"
                          style={{ borderColor: `${pColor}55`, backgroundColor: `${pColor}18`, color: pColor }}
                        >
                          {item.priority}
                        </span>
                        <span
                          className="text-[10px] font-semibold px-2 py-0.5 rounded-full border"
                          style={{ borderColor: `${stColor}55`, backgroundColor: `${stColor}18`, color: stColor }}
                        >
                          {item.status}
                        </span>
                      </div>
                      <h3 className="mt-2 text-sm font-semibold leading-snug">{item.name}</h3>
                      {(item.brand || item.model) && (
                        <div className="text-[11px] text-[var(--fg-muted)]">
                          {[item.brand, item.model].filter(Boolean).join(' · ')}
                        </div>
                      )}
                    </div>
                    <div className="text-lg font-semibold tabular-nums shrink-0">{formatCurrency(item.estimated_cost)}</div>
                  </div>
                  {item.description && <p className="text-xs text-[var(--fg-muted)] leading-relaxed">{item.description}</p>}
                </div>

                <div className="flex items-center justify-between border-t pt-3">
                  <div className="flex items-center gap-2">
                    {!isPurchased && canEdit ? (
                      <button
                        onClick={() => {
                          setBuying(item);
                          setActualCost(item.estimated_cost !== null && item.estimated_cost !== undefined ? String(item.estimated_cost) : '');
                          setVendor('');
                          setPurchaseDate(new Date().toISOString().slice(0, 10));
                          setLinkDeviceId('');
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold hover:bg-emerald-500/25"
                      >
                        <ShoppingCart className="w-3 h-3" /> Mark Purchased
                      </button>
                    ) : isPurchased ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Purchased
                      </span>
                    ) : null}
                    {href && (
                      <a
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-full border text-[11px] text-[var(--accent-fg)] hover:bg-[var(--surface-2)]"
                      >
                        <ExternalLink className="w-3 h-3" /> Link
                      </a>
                    )}
                  </div>
                  {canEdit && (
                    <div className="flex items-center gap-1">
                      <button onClick={() => openEdit(item)} className="p-1.5 rounded-lg hover:bg-[var(--surface-2)] text-[var(--fg-muted)] hover:text-[var(--fg)]">
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button onClick={() => setDeleting(item)} className="p-1.5 rounded-lg hover:bg-rose-500/15 text-[var(--fg-muted)] hover:text-rose-500">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Modal */}
      <Modal open={formOpen} onClose={() => setFormOpen(false)} title={editing ? 'Edit Wishlist Item' : 'Add Wishlist Item'} maxWidth="max-w-lg">
        <form onSubmit={handleSave} className="space-y-3 text-xs">
          <label className="block">
            <span className="text-[var(--fg-muted)]">Name *</span>
            <input required value={wName} onChange={(e) => setWName(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-[var(--fg-muted)]">Role / Category</span>
              <CreatableSelect value={wRole} onChange={setWRole} options={roles} />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Status</span>
              <CreatableSelect value={wStatus} onChange={setWStatus} options={statuses} />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Brand</span>
              <input value={wBrand} onChange={(e) => setWBrand(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Model</span>
              <input value={wModel} onChange={(e) => setWModel(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Estimated Cost ({settings.currency_symbol})</span>
              <input type="number" step="0.01" value={wCost} onChange={(e) => setWCost(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] tabular-nums" />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Priority</span>
              <select value={wPriority} onChange={(e) => setWPriority(e.target.value as 'High' | 'Medium' | 'Low')} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]">
                <option value="High">High</option>
                <option value="Medium">Medium</option>
                <option value="Low">Low</option>
              </select>
            </label>
            <label className="block col-span-2">
              <span className="text-[var(--fg-muted)]">Product URL</span>
              <input value={wUrl} onChange={(e) => setWUrl(e.target.value)} placeholder="https://..." className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-mono" />
            </label>
            <label className="block col-span-2">
              <span className="text-[var(--fg-muted)]">Notes</span>
              <input value={wDesc} onChange={(e) => setWDesc(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
            </label>
          </div>
          <CustomFieldsEditor entries={wCustomFields} onChange={setWCustomFields} entityType="wishlist" />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setFormOpen(false)} className="px-3 py-1.5 rounded-lg border hover:bg-[var(--surface-2)]">Cancel</button>
            <button type="submit" disabled={busy} className="px-3.5 py-1.5 rounded-lg bg-indigo-500 text-white font-medium disabled:opacity-50">
              {editing ? 'Save Changes' : 'Add Item'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Mark Purchased Modal */}
      <Modal open={!!buying} onClose={() => setBuying(null)} title={`Mark Purchased: ${buying?.name ?? ''}`} maxWidth="max-w-md">
        <form onSubmit={handleConfirmPurchase} className="space-y-3 text-xs">
          <p className="text-[var(--fg-muted)]">
            Marks this item as <strong>Purchased</strong> and automatically creates a record in <strong>Purchase History</strong>.
          </p>
          <label className="block">
            <span className="text-[var(--fg-muted)]">Actual Cost ({settings.currency_symbol})</span>
            <input type="number" step="0.01" value={actualCost} onChange={(e) => setActualCost(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] tabular-nums" />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-[var(--fg-muted)]">Purchase Date</span>
              <input type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} className="mt-1 w-full px-2.5 py-2 rounded-lg border bg-[var(--surface-2)]" />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Vendor</span>
              <input value={vendor} onChange={(e) => setVendor(e.target.value)} placeholder="Ubiquiti, Amazon..." className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
            </label>
          </div>
          <label className="block">
            <span className="text-[var(--fg-muted)]">Link to Physical Device (Optional)</span>
            <select value={linkDeviceId} onChange={(e) => setLinkDeviceId(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]">
              <option value="">Unlinked / New</option>
              {devices.map((d) => (
                <option key={d.id} value={d.id}>{d.name} ({d.role})</option>
              ))}
            </select>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setBuying(null)} className="px-3 py-1.5 rounded-lg border hover:bg-[var(--surface-2)]">Cancel</button>
            <button type="submit" disabled={busy} className="px-3.5 py-1.5 rounded-lg bg-emerald-600 text-white font-medium disabled:opacity-50">
              Confirm Purchase
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmModal open={!!deleting} title="Delete Wishlist Item?" description={deleting ? `Remove "${deleting.name}" from your wishlist?` : ''} busy={busy} onConfirm={handleDelete} onClose={() => setDeleting(null)} />
    </div>
  );
};
