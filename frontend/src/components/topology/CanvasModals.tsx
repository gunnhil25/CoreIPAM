import React, { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { api } from '../../api/client';
import { AnnotationKind, DeviceRole, DeviceRoleOption, LinkType, OptionItem, Site, TopologyMode, TopologyView, VLAN } from '../../types';
import { Modal } from '../Modal';
import { CreatableSelect } from '../CreatableSelect';
import { CARD_COLOR_SWATCHES } from './CanvasNodes';

const DEVICE_ROLES: DeviceRole[] = ['router', 'switch', 'firewall', 'ap', 'server', 'vm', 'lxc', 'nas', 'iot', 'workstation', 'ups', 'pdu', 'camera', 'other'];
const LINK_TYPES: LinkType[] = ['ethernet', 'fiber', 'dac', 'wireless', 'vpn', 'virtual', 'lag', 'other'];
const SWATCHES = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899'];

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
  const [managementUrl, setManagementUrl] = useState('');
  const [color, setColor] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    api.get<DeviceRoleOption[]>('/devices/roles').then((items) => {
      const names = items.map((i) => i.name);
      setRoleOpts(names);
      setRole(names[0] ?? '');
    }).catch(() => {});
  }, [open]);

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
        management_url: managementUrl || null,
        color: color || null,
      });
      setName(''); setManufacturer(''); setModel(''); setManagementUrl(''); setColor('');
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
          <label className="block col-span-2">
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
                  className={`w-5 h-5 rounded-full border-2 ${color === c ? 'border-white scale-110' : 'border-transparent'}`}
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
                className={`w-6 h-6 rounded-full border-2 ${color === c ? 'border-white scale-110' : 'border-transparent'}`}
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
