import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, Pencil, Plus, SlidersHorizontal, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Device, Link as NetLink, LinkType, OptionItem, VLAN } from '../types';
import { Badge } from '../components/Badge';
import { Modal } from '../components/Modal';
import { ConfirmModal } from '../components/ConfirmModal';
import { EmptyState } from '../components/EmptyState';
import { CreatableSelect } from '../components/CreatableSelect';
import { ManageOptionsModal } from '../components/ManageOptionsModal';
import { resolveLinkVisual } from '../components/topology/CanvasModals';
import {
  CustomFieldEntry,
  CustomFieldsBadges,
  CustomFieldsEditor,
  entriesToRecord,
  recordToEntries,
} from '../components/CustomFieldsEditor';

const PRESET_LINK_TYPES = ['ethernet', 'fiber', 'dac', 'wireless', 'vpn', 'virtual', 'lag', 'other'];

export const LinksPage: React.FC = () => {
  const { user } = useAuth();
  const toast = useToast();
  const canEdit = user?.role === 'admin' || user?.role === 'editor';

  const [links, setLinks] = useState<NetLink[]>([]);
  const [devices, setDevices] = useState<Device[]>([]);
  const [vlans, setVlans] = useState<VLAN[]>([]);
  const [linkTypeOptions, setLinkTypeOptions] = useState<OptionItem[]>([]);
  const [optionsLoaded, setOptionsLoaded] = useState(false);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [manageTypesOpen, setManageTypesOpen] = useState(false);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<NetLink | null>(null);
  const [deletingLink, setDeletingLink] = useState<NetLink | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [error, setError] = useState('');

  const [srcDev, setSrcDev] = useState('');
  const [srcIf, setSrcIf] = useState('');
  const [dstDev, setDstDev] = useState('');
  const [dstIf, setDstIf] = useState('');
  const [linkType, setLinkType] = useState<LinkType>('ethernet');
  const [speed, setSpeed] = useState('1G');
  const [untaggedVlan, setUntaggedVlan] = useState('');
  const [taggedVlanIds, setTaggedVlanIds] = useState<number[]>([]);
  const [notes, setNotes] = useState('');
  const [customFields, setCustomFields] = useState<CustomFieldEntry[]>([]);

  const load = async () => {
    const [l, d, v, opts] = await Promise.all([
      api.get<NetLink[]>('/links'),
      api.get<Device[]>('/devices'),
      api.get<VLAN[]>('/vlans'),
      api.get<OptionItem[]>('/options?category=link_type'),
    ]);
    setLinks(l);
    setDevices(d);
    setVlans(v);
    setLinkTypeOptions(opts);
    setOptionsLoaded(true);
    if (!srcDev && d.length > 0) setSrcDev(String(d[0].id));
    if (!dstDev && d.length > 1) setDstDev(String(d[1].id));
    return opts;
  };

  useEffect(() => {
    load().catch((err) => toast.error(err.message));
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return links.filter((lk) => {
      if (typeFilter && lk.link_type !== typeFilter) return false;
      if (!q) return true;
      return (
        (lk.source_device_name || '').toLowerCase().includes(q) ||
        (lk.target_device_name || '').toLowerCase().includes(q) ||
        (lk.source_interface || '').toLowerCase().includes(q) ||
        (lk.target_interface || '').toLowerCase().includes(q) ||
        lk.link_type.toLowerCase().includes(q) ||
        (lk.speed || '').toLowerCase().includes(q)
      );
    });
  }, [links, search, typeFilter]);

  const openCreate = () => {
    setError('');
    setEditing(null);
    setSrcDev(devices[0] ? String(devices[0].id) : '');
    setDstDev(devices[1] ? String(devices[1].id) : '');
    setSrcIf('');
    setDstIf('');
    setLinkType(linkTypeOptions[0]?.name ?? 'ethernet');
    setSpeed('1G');
    setUntaggedVlan('');
    setTaggedVlanIds([]);
    setNotes('');
    setCustomFields([]);
    setOpen(true);
  };

  const openEdit = (lk: NetLink) => {
    setError('');
    setEditing(lk);
    setSrcDev(String(lk.source_device_id));
    setDstDev(String(lk.target_device_id));
    setSrcIf(lk.source_interface || '');
    setDstIf(lk.target_interface || '');
    setLinkType(lk.link_type);
    setSpeed(lk.speed || '');
    setUntaggedVlan(lk.untagged_vlan_id ? String(lk.untagged_vlan_id) : '');
    setTaggedVlanIds(lk.tagged_vlan_ids || []);
    setNotes(lk.notes || '');
    setCustomFields(recordToEntries(lk.custom_fields));
    setOpen(true);
  };

  const swapEndpoints = () => {
    setSrcDev(dstDev);
    setDstDev(srcDev);
    setSrcIf(dstIf);
    setDstIf(srcIf);
  };

  const toggleTaggedVlan = (id: number) =>
    setTaggedVlanIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!srcDev || !dstDev) {
      setError('At least two devices are required to create a link.');
      return;
    }
    if (srcDev === dstDev) {
      setError('Source and target device must be different.');
      return;
    }
    setError('');
    try {
      const cleanTagged = untaggedVlan
        ? taggedVlanIds.filter((id) => String(id) !== untaggedVlan)
        : taggedVlanIds;
      const payload = {
        source_device_id: Number(srcDev),
        source_interface: srcIf.trim(),
        target_device_id: Number(dstDev),
        target_interface: dstIf.trim(),
        link_type: linkType,
        speed: speed.trim() || null,
        untagged_vlan_id: untaggedVlan ? Number(untaggedVlan) : null,
        tagged_vlan_ids: cleanTagged,
        notes: notes.trim() || null,
        custom_fields: entriesToRecord(customFields),
      };
      if (editing) {
        await api.put(`/links/${editing.id}`, payload);
        toast.success('Updated link');
      } else {
        await api.post('/links', payload);
        toast.success('Created link');
      }
      setOpen(false);
      setEditing(null);
      await load();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingLink) return;
    setDeleteBusy(true);
    try {
      await api.del(`/links/${deletingLink.id}`);
      toast.success('Deleted link');
      setDeletingLink(null);
      await load();
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete link');
    } finally {
      setDeleteBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Links &amp; Connections</h1>
          <p className="text-xs text-[var(--fg-muted)]">
            Physical and virtual uplinks rendered automatically in Topology
          </p>
        </div>
        {canEdit && (
          <button
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white text-xs font-medium shadow-sm active:scale-[0.98] transition-all"
          >
            <Plus className="w-3.5 h-3.5" /> Add Link
          </button>
        )}
      </div>

      {links.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by device, port, speed..."
            className="w-full sm:w-72 px-3 py-2 rounded-lg border bg-[var(--surface)] outline-none"
          />
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="px-2.5 py-2 rounded-lg border bg-[var(--surface)]"
          >
            <option value="">All link types</option>
            {Array.from(new Set(links.map((l) => l.link_type))).map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>
      )}

      {filtered.length === 0 ? (
        <EmptyState title="No links" description="Connect devices together to build your L1/L2 topology map." />
      ) : (
        <div className="rounded-2xl border bg-[var(--surface)] overflow-x-auto card-elevated">
          <table className="w-full text-left text-xs">
            <thead className="border-b bg-[var(--surface-2)]/60 text-[var(--fg-muted)]">
              <tr>
                <th className="px-4 py-2.5 font-medium">Source</th>
                <th className="px-4 py-2.5 font-medium">Target</th>
                <th className="px-4 py-2.5 font-medium">Type</th>
                <th className="px-4 py-2.5 font-medium">Speed</th>
                <th className="px-4 py-2.5 font-medium">VLANs</th>
                {canEdit && <th className="px-4 py-2.5 font-medium text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y">
              {filtered.map((lk) => {
                const vis = resolveLinkVisual(lk.link_type, linkTypeOptions);
                return (
                  <tr key={lk.id} className="hover:bg-[var(--surface-2)]/45 transition-colors">
                    <td className="px-4 py-2.5">
                      <div>
                        <span className="font-medium">{lk.source_device_name}</span>
                        {lk.source_interface && (
                          <span className="font-mono text-[var(--fg-muted)] ml-1.5">{lk.source_interface}</span>
                        )}
                      </div>
                      {lk.notes && <div className="text-[11px] text-[var(--fg-muted)] mt-0.5">{lk.notes}</div>}
                      <CustomFieldsBadges fields={lk.custom_fields} />
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="font-medium">{lk.target_device_name}</span>
                      {lk.target_interface && (
                        <span className="font-mono text-[var(--fg-muted)] ml-1.5">{lk.target_interface}</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="inline-flex items-center gap-1.5">
                        <svg width="16" height="6" viewBox="0 0 16 6" className="shrink-0">
                          <line
                            x1="1"
                            y1="3"
                            x2="15"
                            y2="3"
                            stroke={vis.color}
                            strokeWidth="2.2"
                            strokeDasharray={vis.dasharray}
                            strokeLinecap="round"
                          />
                        </svg>
                        <Badge label={lk.link_type} tone="neutral" />
                      </span>
                    </td>
                    <td className="px-4 py-2.5 font-mono">{lk.speed || '—'}</td>
                    <td className="px-4 py-2.5 text-[var(--fg-muted)]">
                      {lk.untagged_vlan_name ? `U: ${lk.untagged_vlan_name}` : ''}
                      {lk.tagged_vlan_tags.length > 0 ? ` T: ${lk.tagged_vlan_tags.join(', ')}` : ''}
                      {!lk.untagged_vlan_name && lk.tagged_vlan_tags.length === 0 && '—'}
                    </td>
                    {canEdit && (
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <button
                          onClick={() => openEdit(lk)}
                          className="inline-flex p-1.5 rounded-lg hover:bg-[var(--surface-2)] text-[var(--fg-muted)] hover:text-[var(--fg)]"
                          title="Edit Link"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => setDeletingLink(lk)}
                          className="inline-flex p-1.5 rounded-lg hover:bg-rose-500/15 text-[var(--fg-muted)] hover:text-rose-500"
                          title="Delete Link"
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
      )}

      <Modal
        open={open}
        onClose={() => {
          setOpen(false);
          setEditing(null);
        }}
        title={editing ? 'Edit Link' : 'Add Link'}
      >
        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          {error && (
            <div className="p-2.5 rounded-lg bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30">
              {error}
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-[var(--fg-muted)]">Source Device *</span>
              <select
                required
                value={srcDev}
                onChange={(e) => setSrcDev(e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]"
              >
                <option value="" disabled>
                  Select device...
                </option>
                {devices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Source Port</span>
              <input
                value={srcIf}
                onChange={(e) => setSrcIf(e.target.value)}
                placeholder="sfp+1"
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-mono outline-none"
              />
            </label>
            <div className="col-span-2 flex justify-center -my-1">
              <button
                type="button"
                onClick={swapEndpoints}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border bg-[var(--surface-2)] text-[11px] text-[var(--fg-muted)] hover:text-[var(--fg)] transition-colors"
                title="Swap source and target endpoints"
              >
                <ArrowLeftRight className="w-3 h-3" /> Swap Endpoints
              </button>
            </div>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Target Device *</span>
              <select
                required
                value={dstDev}
                onChange={(e) => setDstDev(e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]"
              >
                <option value="" disabled>
                  Select device...
                </option>
                {devices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Target Port</span>
              <input
                value={dstIf}
                onChange={(e) => setDstIf(e.target.value)}
                placeholder="eth0"
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-mono outline-none"
              />
            </label>
            <label className="block">
              <div className="flex items-center justify-between">
                <span className="text-[var(--fg-muted)]">Link Type</span>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => setManageTypesOpen(true)}
                    className="inline-flex items-center gap-1 text-[10px] text-[var(--accent-fg)] hover:underline"
                    title="Add, rename, or delete link types"
                  >
                    <SlidersHorizontal className="w-2.5 h-2.5" /> Manage
                  </button>
                )}
              </div>
              <CreatableSelect
                required
                value={linkType}
                onChange={setLinkType}
                options={optionsLoaded ? linkTypeOptions.map((o) => o.name) : PRESET_LINK_TYPES}
                placeholder="e.g. dac, sfp+, moca..."
              />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Speed</span>
              <input
                value={speed}
                onChange={(e) => setSpeed(e.target.value)}
                placeholder="10G"
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-mono outline-none"
              />
            </label>
            <label className="block col-span-2">
              <span className="text-[var(--fg-muted)]">Untagged VLAN</span>
              <select
                value={untaggedVlan}
                onChange={(e) => {
                  const next = e.target.value;
                  setUntaggedVlan(next);
                  if (next) {
                    setTaggedVlanIds((prev) => prev.filter((id) => String(id) !== next));
                  }
                }}
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]"
              >
                <option value="">None</option>
                {vlans.map((v) => (
                  <option key={v.id} value={v.id}>
                    VLAN {v.vlan_id} · {v.name}
                  </option>
                ))}
              </select>
            </label>
            {vlans.length > 0 && (
              <div className="col-span-2">
                <span className="text-[var(--fg-muted)]">Tagged VLANs</span>
                <div className="flex flex-wrap gap-1.5 mt-1">
                  {vlans
                    .filter((v) => String(v.id) !== untaggedVlan)
                    .map((v) => (
                      <button
                        type="button"
                        key={v.id}
                        onClick={() => toggleTaggedVlan(v.id)}
                        className={`px-2 py-0.5 rounded border text-[11px] font-mono transition-colors ${
                          taggedVlanIds.includes(v.id)
                            ? 'bg-indigo-500/20 border-indigo-500 text-indigo-700 dark:text-indigo-300 font-semibold'
                            : 'bg-[var(--surface-2)] text-[var(--fg-muted)] hover:text-[var(--fg)]'
                        }`}
                      >
                        {v.vlan_id} · {v.name}
                      </button>
                    ))}
                </div>
              </div>
            )}
            <label className="block col-span-2">
              <span className="text-[var(--fg-muted)]">Notes</span>
              <input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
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
              {editing ? 'Save Changes' : 'Create Link'}
            </button>
          </div>
        </form>
      </Modal>

      <ManageOptionsModal
        open={manageTypesOpen}
        category="link_type"
        title="Manage Link Types"
        placeholder="New link type (e.g. dac, moca, sfp+)..."
        items={linkTypeOptions}
        onClose={() => setManageTypesOpen(false)}
        onChanged={async (renamedFrom, renamedTo) => {
          const updated = await load();
          if (renamedFrom && renamedTo && linkType === renamedFrom) {
            setLinkType(renamedTo);
          } else if (linkType && !updated.some((o) => o.name === linkType) && !editing) {
            setLinkType(updated[0]?.name ?? '');
          }
        }}
      />

      <ConfirmModal
        open={!!deletingLink}
        title="Delete Link?"
        description={
          deletingLink
            ? `Remove the ${deletingLink.link_type} connection between "${deletingLink.source_device_name}" and "${deletingLink.target_device_name}"?`
            : ''
        }
        busy={deleteBusy}
        onConfirm={handleConfirmDelete}
        onClose={() => setDeletingLink(null)}
      />
    </div>
  );
};
