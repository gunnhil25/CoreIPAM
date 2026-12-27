import React, { useEffect, useRef, useState } from 'react';
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { api } from '../../api/client';
import { AnnotationKind, DeviceRole, DeviceRoleOption, LineStyle, LinkType, OptionItem, Site, TopologyMode, TopologyView, VLAN } from '../../types';
import { Modal } from '../Modal';
import { CreatableSelect } from '../CreatableSelect';
import { CARD_COLOR_SWATCHES } from './CanvasNodes';

const DEVICE_ROLES: DeviceRole[] = ['router', 'switch', 'firewall', 'ap', 'server', 'vm', 'lxc', 'nas', 'iot', 'workstation', 'ups', 'pdu', 'camera', 'other'];
const LINK_TYPES: LinkType[] = ['ethernet', 'fiber', 'dac', 'wireless', 'vpn', 'virtual', 'lag', 'other'];
const SWATCHES = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899'];

export const LINE_STYLE_DASHARRAY: Record<LineStyle, string | undefined> = {
  solid: undefined,
  dashed: '6 4',
  dotted: '2 5',
  'long-dash': '12 6',
};

export const DEFAULT_LINK_STYLES: Record<string, { color: string; line_style: LineStyle }> = {
  ethernet: { color: '#eab308', line_style: 'solid' },
  fiber: { color: '#06b6d4', line_style: 'solid' },
  dac: { color: '#ef4444', line_style: 'solid' },
  wireless: { color: '#3b82f6', line_style: 'dotted' },
  vpn: { color: '#f59e0b', line_style: 'dashed' },
  virtual: { color: '#10b981', line_style: 'dashed' },
  lag: { color: '#8b5cf6', line_style: 'solid' },
  other: { color: '#94a3b8', line_style: 'solid' },
};

export function resolveLinkVisual(
  linkType: string,
  options: OptionItem[]
): { color: string; lineStyle: LineStyle; dasharray: string | undefined } {
  const key = linkType.trim().toLowerCase();
  const opt = options.find((o) => o.name.trim().toLowerCase() === key);
  const fallback = DEFAULT_LINK_STYLES[key] || { color: '#6366f1', line_style: 'solid' as LineStyle };
  const color = opt?.color || fallback.color;
  const lineStyle: LineStyle = (opt?.line_style as LineStyle) || fallback.line_style;
  return { color, lineStyle, dasharray: LINE_STYLE_DASHARRAY[lineStyle] };
}

export const ConnectLinkModal: React.FC<{
  open: boolean;
  sourceDevice: { id: number; label: string } | null;
  targetDevice: { id: number; label: string } | null;
  sourceHandle?: string | null;
  targetHandle?: string | null;
  vlans: VLAN[];
  onClose: () => void;
  onCreated: () => Promise<void>;
}> = ({ open, sourceDevice, targetDevice, sourceHandle, targetHandle, vlans, onClose, onCreated }) => {
  const [linkType, setLinkType] = useState<LinkType>('ethernet');
  const [linkTypeOpts, setLinkTypeOpts] = useState<string[]>(LINK_TYPES);
  const [speed, setSpeed] = useState('1G');
  const [srcIface, setSrcIface] = useState('');
  const [dstIface, setDstIface] = useState('');
  const [untaggedVlanId, setUntaggedVlanId] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    api.get<OptionItem[]>('/options?category=link_type').then((items) => {
      const names = items.map((i) => i.name);
      setLinkTypeOpts(names);
      setLinkType(names[0] ?? '');
    }).catch(() => {});
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sourceDevice || !targetDevice) return;
    setError('');
    try {
      await api.post('/links', {
        source_device_id: sourceDevice.id,
        source_interface: srcIface,
        source_handle: sourceHandle || null,
        target_device_id: targetDevice.id,
        target_interface: dstIface,
        target_handle: targetHandle || null,
        link_type: linkType,
        speed: speed || null,
        untagged_vlan_id: untaggedVlanId ? Number(untaggedVlanId) : null,
        tagged_vlan_ids: [],
        notes: notes || null,
      });
      setSrcIface(''); setDstIface(''); setNotes('');
      await onCreated();
      onClose();
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Connect Devices">
      <form onSubmit={handleSubmit} className="space-y-3 text-xs">
        {error && <div className="p-2.5 rounded-lg bg-rose-500/15 text-rose-400 border border-rose-500/30">{error}</div>}
        <div className="p-2.5 rounded-lg bg-[var(--surface-2)] font-mono text-center">
          {sourceDevice?.label} <span className="text-indigo-400">↔</span> {targetDevice?.label}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="text-[var(--fg-muted)]">Link Type</span>
            <CreatableSelect
              required
              value={linkType}
              onChange={setLinkType}
              options={linkTypeOpts}
              placeholder="e.g. dac, sfp+..."
            />
          </label>
          <label className="block">
            <span className="text-[var(--fg-muted)]">Speed</span>
            <input value={speed} onChange={(e) => setSpeed(e.target.value)} placeholder="10G, 2.5G, 1G" className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-mono" />
          </label>
          <label className="block">
            <span className="text-[var(--fg-muted)]">Source Port</span>
            <input value={srcIface} onChange={(e) => setSrcIface(e.target.value)} placeholder="sfp+1" className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-mono" />
          </label>
          <label className="block">
            <span className="text-[var(--fg-muted)]">Target Port</span>
            <input value={dstIface} onChange={(e) => setDstIface(e.target.value)} placeholder="eth0" className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-mono" />
          </label>
          <label className="block col-span-2">
            <span className="text-[var(--fg-muted)]">Untagged VLAN</span>
            <select value={untaggedVlanId} onChange={(e) => setUntaggedVlanId(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]">
              <option value="">None</option>
              {vlans.map((v) => <option key={v.id} value={v.id}>VLAN {v.vlan_id} · {v.name}</option>)}
            </select>
          </label>
          <label className="block col-span-2">
            <span className="text-[var(--fg-muted)]">Notes</span>
            <input value={notes} onChange={(e) => setNotes(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
          </label>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="px-3 py-1.5 rounded-lg border">Cancel</button>
          <button type="submit" className="px-3 py-1.5 rounded-lg bg-indigo-500 text-white">Create Link</button>
        </div>
      </form>
    </Modal>
  );
};

export const QuickAddDeviceModal: React.FC<{
  open: boolean;
  sites: Site[];
  defaultSiteId?: string;
  onClose: () => void;
  onCreated: () => Promise<void>;
}> = ({ open, sites, defaultSiteId, onClose, onCreated }) => {
  const [name, setName] = useState('');
  const [role, setRole] = useState<DeviceRole>('server');
  const [roleOpts, setRoleOpts] = useState<string[]>(DEVICE_ROLES);
  const [siteId, setSiteId] = useState(defaultSiteId || (sites[0] ? String(sites[0].id) : ''));
  const [manufacturer, setManufacturer] = useState('');
  const [model, setModel] = useState('');
  const [macAddress, setMacAddress] = useState('');
  const [managementUrl, setManagementUrl] = useState('');
  const [color, setColor] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    setSiteId(defaultSiteId || (sites[0] ? String(sites[0].id) : ''));
    api.get<DeviceRoleOption[]>('/devices/roles').then((items) => {
      const names = items.map((i) => i.name);
      setRoleOpts(names);
      setRole(names[0] ?? 'server');
    }).catch(() => {});
  }, [open, defaultSiteId, sites]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetSite = siteId || (sites[0] ? String(sites[0].id) : '');
    if (!targetSite) {
      setError('Create a site first before adding a device.');
      return;
    }
    setError('');
    try {
      await api.post('/devices', {
        name,
        role,
        site_id: Number(targetSite),
        manufacturer: manufacturer || null,
        model: model || null,
        mac_address: macAddress.trim() || null,
        management_url: managementUrl || null,
        color: color || null,
      });
      setName(''); setManufacturer(''); setModel(''); setMacAddress(''); setManagementUrl(''); setColor('');
      await onCreated();
      onClose();
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Quick-Add Device to Canvas">
      <form onSubmit={handleSubmit} className="space-y-3 text-xs">
        {error && <div className="p-2.5 rounded-lg bg-rose-500/15 text-rose-400 border border-rose-500/30">{error}</div>}
        <div className="grid grid-cols-2 gap-3">
          <label className="block col-span-2">
            <span className="text-[var(--fg-muted)]">Device Name *</span>
            <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="core-sw-02" className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
          </label>
          <label className="block">
            <span className="text-[var(--fg-muted)]">Role</span>
            <CreatableSelect
              required
              value={role}
              onChange={setRole}
              options={roleOpts}
              placeholder="e.g. firewall, pdu..."
            />
          </label>
          <label className="block">
            <span className="text-[var(--fg-muted)]">Site *</span>
            <select required value={siteId || (sites[0] ? String(sites[0].id) : '')} onChange={(e) => setSiteId(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]">
              {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="text-[var(--fg-muted)]">Manufacturer</span>
            <input value={manufacturer} onChange={(e) => setManufacturer(e.target.value)} placeholder="Ubiquiti" className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
          </label>
          <label className="block">
            <span className="text-[var(--fg-muted)]">Model</span>
            <input value={model} onChange={(e) => setModel(e.target.value)} placeholder="USW-Aggregation" className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
          </label>
          <label className="block">
            <span className="text-[var(--fg-muted)]">MAC Address</span>
            <input value={macAddress} onChange={(e) => setMacAddress(e.target.value)} placeholder="AA:BB:CC:DD:EE:FF" className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-mono" />
          </label>
          <label className="block">
            <span className="text-[var(--fg-muted)]">Management URL</span>
            <input value={managementUrl} onChange={(e) => setManagementUrl(e.target.value)} placeholder="https://10.10.10.5" className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-mono" />
          </label>
          <div className="col-span-2">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[var(--fg-muted)]">Card Color (optional)</span>
              {color && (
                <button type="button" onClick={() => setColor('')} className="text-[10px] text-[var(--fg-muted)] hover:text-[var(--fg)]">
                  Reset to role default
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {CARD_COLOR_SWATCHES.map((c) => (
                <button
                  type="button"
                  key={c}
                  onClick={() => setColor(c)}
                  className={`w-5 h-5 rounded-full border ${
                    color === c ? 'scale-110 ring-2 ring-indigo-500 ring-offset-1 ring-offset-[var(--surface)]' : ''
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
              <input
                type="color"
                value={color || '#6366f1'}
                onChange={(e) => setColor(e.target.value)}
                className="h-6 w-8 rounded border bg-transparent cursor-pointer"
                title="Custom hex color"
              />
            </div>
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="px-3 py-1.5 rounded-lg border">Cancel</button>
          <button type="submit" className="px-3 py-1.5 rounded-lg bg-indigo-500 text-white">Add Device</button>
        </div>
      </form>
    </Modal>
  );
};

export const AddAnnotationModal: React.FC<{
  open: boolean;
  kind: AnnotationKind;
  mode: TopologyMode;
  scopeKey: string;
  onClose: () => void;
  onCreated: () => Promise<void>;
}> = ({ open, kind, mode, scopeKey, onClose, onCreated }) => {
  const [label, setLabel] = useState('');
  const [text, setText] = useState('');
  const [color, setColor] = useState(kind === 'note' ? '#f59e0b' : '#6366f1');
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await api.post('/topology/annotations', {
        view_mode: mode,
        scope_key: scopeKey,
        kind,
        label,
        text: text || null,
        color,
        x: 40,
        y: 40,
        width: kind === 'zone' ? 320 : 210,
        height: kind === 'zone' ? 200 : 130,
      });
      setLabel(''); setText('');
      await onCreated();
      onClose();
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={kind === 'zone' ? 'Add Boundary Zone' : 'Add Sticky Note'}>
      <form onSubmit={handleSubmit} className="space-y-3 text-xs">
        {error && <div className="p-2.5 rounded-lg bg-rose-500/15 text-rose-400 border border-rose-500/30">{error}</div>}
        <label className="block">
          <span className="text-[var(--fg-muted)]">Title *</span>
          <input required value={label} onChange={(e) => setLabel(e.target.value)} placeholder={kind === 'zone' ? 'DMZ / Edge Zone' : 'Maintenance Reminder'} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
        </label>
        <label className="block">
          <span className="text-[var(--fg-muted)]">Description / Note</span>
          <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="Optional details..." className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
        </label>
        <div>
          <span className="text-[var(--fg-muted)] block mb-1.5">Color</span>
          <div className="flex items-center gap-2">
            {SWATCHES.map((c) => (
              <button
                type="button"
                key={c}
                onClick={() => setColor(c)}
                className={`w-6 h-6 rounded-full border ${
                  color === c ? 'scale-110 ring-2 ring-indigo-500 ring-offset-1 ring-offset-[var(--surface)]' : ''
                }`}
                style={{ backgroundColor: c }}
              />
            ))}
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="px-3 py-1.5 rounded-lg border">Cancel</button>
          <button type="submit" className="px-3 py-1.5 rounded-lg bg-indigo-500 text-white">Add {kind === 'zone' ? 'Zone' : 'Note'}</button>
        </div>
      </form>
    </Modal>
  );
};

export const SaveViewModal: React.FC<{
  open: boolean;
  views: TopologyView[];
  canEdit: boolean;
  onSave: (name: string, description: string) => Promise<void>;
  onDelete: (id: number) => Promise<void>;
  onClose: () => void;
}> = ({ open, views, canEdit, onSave, onDelete, onClose }) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await onSave(name, description);
      setName(''); setDescription('');
      onClose();
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Save / Manage Canvas Views">
      <div className="space-y-4 text-xs">
        {canEdit && (
          <form onSubmit={handleSubmit} className="space-y-2.5 border-b pb-4">
            {error && <div className="p-2 rounded-lg bg-rose-500/15 text-rose-400 border border-rose-500/30">{error}</div>}
            <label className="block">
              <span className="text-[var(--fg-muted)]">View Name *</span>
              <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Core 10G Backbone / Site Overview" className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Description</span>
              <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Optional notes about this view" className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
            </label>
            <div className="flex justify-end">
              <button type="submit" className="px-3 py-1.5 rounded-lg bg-indigo-500 text-white">Save Current Canvas</button>
            </div>
          </form>
        )}

        <div>
          <div className="text-[var(--fg-muted)] font-medium mb-2">Saved Views ({views.length})</div>
          {views.length === 0 ? (
            <p className="text-[var(--fg-muted)]">No saved views yet.</p>
          ) : (
            <div className="space-y-1.5 max-h-48 overflow-y-auto">
              {views.map((v) => (
                <div key={v.id} className="flex items-center justify-between gap-2 rounded-lg border bg-[var(--surface-2)]/60 px-3 py-2">
                  <div className="min-w-0">
                    <div className="font-medium truncate">{v.name}</div>
                    <div className="text-[10px] text-[var(--fg-muted)]">{v.view_mode} · {v.layout_direction}</div>
                  </div>
                  {canEdit && (
                    <button onClick={() => onDelete(v.id)} className="p-1 text-[var(--fg-muted)] hover:text-rose-400" title="Delete view">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
};

export const LinkStylesModal: React.FC<{
  open: boolean;
  options: OptionItem[];
  canEdit: boolean;
  onPreviewOption: (optionId: number, patch: { color?: string; line_style?: LineStyle }) => void;
  onChanged: (reloadGraph?: boolean) => Promise<void>;
  onClose: () => void;
}> = ({ open, options, canEdit, onPreviewOption, onChanged, onClose }) => {
  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState('#6366f1');
  const [newStyle, setNewStyle] = useState<LineStyle>('solid');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editName, setEditName] = useState('');
  const [editColor, setEditColor] = useState('#6366f1');
  const [editStyle, setEditStyle] = useState<LineStyle>('solid');
  const [error, setError] = useState('');
  const debounceTimersRef = useRef<Map<number, number>>(new Map());

  useEffect(() => {
    const timers = debounceTimersRef.current;
    return () => {
      timers.forEach((t) => window.clearTimeout(t));
      timers.clear();
    };
  }, []);

  const handleUpdate = (
    opt: OptionItem,
    patch: { name?: string; color?: string; line_style?: LineStyle },
    debounce = false
  ) => {
    if (!canEdit) return;
    setError('');
    onPreviewOption(opt.id, { color: patch.color, line_style: patch.line_style });

    const commit = async () => {
      try {
        await api.put(`/options/${opt.id}`, patch);
        await onChanged(false);
      } catch (err: any) {
        setError(err.message);
      }
    };

    const existingTimer = debounceTimersRef.current.get(opt.id);
    if (existingTimer) window.clearTimeout(existingTimer);

    if (debounce) {
      const timer = window.setTimeout(() => {
        debounceTimersRef.current.delete(opt.id);
        commit();
      }, 250);
      debounceTimersRef.current.set(opt.id, timer);
    } else {
      commit();
    }
  };

  const startEdit = (opt: OptionItem) => {
    const vis = resolveLinkVisual(opt.name, options);
    setError('');
    setEditingId(opt.id);
    setEditName(opt.name);
    setEditColor(vis.color);
    setEditStyle(vis.lineStyle);
  };

  const handleSaveEdit = async (opt: OptionItem) => {
    if (!canEdit || !editName.trim()) return;
    setError('');
    try {
      const renamed = editName.trim() !== opt.name;
      await api.put(`/options/${opt.id}`, {
        name: editName.trim(),
        color: editColor,
        line_style: editStyle,
      });
      setEditingId(null);
      await onChanged(renamed);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleDelete = async (opt: OptionItem) => {
    if (!canEdit) return;
    if (!confirm(`Delete link type '${opt.name}'?`)) return;
    setError('');
    try {
      await api.del(`/options/${opt.id}`);
      if (editingId === opt.id) setEditingId(null);
      await onChanged(false);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !newName.trim()) return;
    setError('');
    try {
      await api.post('/options', {
        category: 'link_type',
        name: newName.trim(),
        color: newColor,
        line_style: newStyle,
      });
      setNewName('');
      await onChanged(false);
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Link Line Styles">
      <div className="space-y-3 text-xs">
        <p className="text-[var(--fg-muted)]">
          Add, rename, style, or remove connection types. Renaming automatically updates existing links using that type.
        </p>
        {error && (
          <div className="p-2 rounded-lg bg-rose-500/15 text-rose-400 border border-rose-500/30">
            {error}
          </div>
        )}

        {canEdit && (
          <form onSubmit={handleAdd} className="flex flex-wrap items-center gap-2 pb-2 border-b">
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="New type (e.g. sfp28, coax)..."
              className="flex-1 min-w-[130px] px-2.5 py-1.5 rounded-lg border bg-[var(--surface-2)] outline-none focus:border-indigo-500"
            />
            <input
              type="color"
              value={newColor}
              onChange={(e) => setNewColor(e.target.value)}
              className="h-8 w-9 rounded border bg-transparent cursor-pointer shrink-0"
              title="Line color"
            />
            <select
              value={newStyle}
              onChange={(e) => setNewStyle(e.target.value as LineStyle)}
              className="px-2 py-1.5 rounded-lg border bg-[var(--surface-2)]"
            >
              <option value="solid">Solid</option>
              <option value="dashed">Dashed</option>
              <option value="dotted">Dotted</option>
              <option value="long-dash">Long Dash</option>
            </select>
            <button
              type="submit"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white font-medium shrink-0"
            >
              <Plus className="w-3.5 h-3.5" /> Add
            </button>
          </form>
        )}

        <div className="max-h-72 overflow-y-auto divide-y rounded-lg border bg-[var(--surface-2)]/40">
          {options.length === 0 ? (
            <div className="p-4 text-center text-[var(--fg-muted)]">No link types configured yet.</div>
          ) : (
            options.map((opt) => {
              const vis = resolveLinkVisual(opt.name, options);
              const isEditing = editingId === opt.id;
              const previewColor = isEditing ? editColor : vis.color;
              const previewDash = isEditing ? LINE_STYLE_DASHARRAY[editStyle] : vis.dasharray;

              return (
                <div key={opt.id} className="flex items-center justify-between gap-2 px-3 py-2">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <svg width="42" height="16" viewBox="0 0 42 16" className="shrink-0">
                      <path
                        d="M 2 12 C 14 12, 28 4, 40 4"
                        fill="none"
                        stroke={previewColor}
                        strokeWidth="2.4"
                        strokeDasharray={previewDash}
                        strokeLinecap="round"
                      />
                    </svg>
                    {isEditing ? (
                      <input
                        autoFocus
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleSaveEdit(opt);
                          } else if (e.key === 'Escape') {
                            setEditingId(null);
                          }
                        }}
                        className="flex-1 min-w-[70px] px-2 py-1 rounded border bg-[var(--surface)] font-mono outline-none focus:border-indigo-500"
                      />
                    ) : (
                      <span className="font-mono font-medium truncate">{opt.name}</span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <input
                      type="color"
                      disabled={!canEdit}
                      value={previewColor}
                      onChange={(e) =>
                        isEditing
                          ? setEditColor(e.target.value)
                          : handleUpdate(opt, { color: e.target.value, line_style: vis.lineStyle }, true)
                      }
                      className="h-6 w-7 rounded border bg-transparent cursor-pointer disabled:opacity-50"
                      title={`Color for ${opt.name}`}
                    />
                    <select
                      disabled={!canEdit}
                      value={isEditing ? editStyle : vis.lineStyle}
                      onChange={(e) =>
                        isEditing
                          ? setEditStyle(e.target.value as LineStyle)
                          : handleUpdate(opt, { color: vis.color, line_style: e.target.value as LineStyle })
                      }
                      className="px-1.5 py-1 rounded border bg-[var(--surface)] text-[11px] disabled:opacity-50"
                    >
                      <option value="solid">Solid</option>
                      <option value="dashed">Dashed</option>
                      <option value="dotted">Dotted</option>
                      <option value="long-dash">Long Dash</option>
                    </select>

                    {canEdit &&
                      (isEditing ? (
                        <>
                          <button
                            type="button"
                            onClick={() => handleSaveEdit(opt)}
                            className="p-1 rounded text-emerald-400 hover:bg-emerald-500/15"
                            title="Save changes"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="p-1 rounded text-[var(--fg-muted)] hover:bg-[var(--surface-2)]"
                            title="Cancel"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => startEdit(opt)}
                            className="p-1 rounded text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface-2)]"
                            title="Rename / edit link type"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(opt)}
                            className="p-1 rounded text-[var(--fg-muted)] hover:text-rose-400 hover:bg-rose-500/15"
                            title="Delete link type"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      ))}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="flex justify-end pt-1">
          <button type="button" onClick={onClose} className="px-3 py-1.5 rounded-lg border hover:bg-[var(--surface-2)]">
            Done
          </button>
        </div>
      </div>
    </Modal>
  );
};
