import React, { useEffect, useState } from 'react';
import { Edge, Node } from '@xyflow/react';
import { Crosshair, ExternalLink, Palette, Pencil, RotateCcw, Trash2 } from 'lucide-react';
import { api } from '../../api/client';
import { useToast } from '../../context/ToastContext';
import { DeviceRole, DeviceRoleOption, LinkType, OptionItem, VLAN } from '../../types';
import { SlideDrawer } from '../SlideDrawer';
import { ConfirmModal } from '../ConfirmModal';
import { Badge } from '../Badge';
import { CustomFieldsBadges } from '../CustomFieldsEditor';
import { CreatableSelect } from '../CreatableSelect';
import { toExternalHref } from '../../utils/url';
import { CARD_COLOR_SWATCHES } from './CanvasNodes';

interface CanvasInspectorProps {
  selectedNode: Node | null;
  selectedEdge: Edge | null;
  vlans: VLAN[];
  canEdit: boolean;
  onClose: () => void;
  onFocusNode: (nodeId: string) => void;
  onDeviceColorChange: (deviceId: number, color: string | null, debounce?: boolean) => void;
  onMutated: () => Promise<void>;
}

const DEVICE_ROLES: DeviceRole[] = ['router', 'switch', 'firewall', 'ap', 'server', 'vm', 'lxc', 'nas', 'iot', 'workstation', 'ups', 'pdu', 'camera', 'other'];
const LINK_TYPES: LinkType[] = ['ethernet', 'fiber', 'dac', 'wireless', 'vpn', 'virtual', 'lag', 'other'];

export const CanvasInspector: React.FC<CanvasInspectorProps> = ({
  selectedNode,
  selectedEdge,
  vlans,
  canEdit,
  onClose,
  onFocusNode,
  onDeviceColorChange,
  onMutated,
}) => {
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [confirmKind, setConfirmKind] = useState<'device' | 'link' | 'annotation' | null>(null);

  // Device edit fields
  const [devName, setDevName] = useState('');
  const [devRole, setDevRole] = useState<DeviceRole>('server');
  const [devMacAddress, setDevMacAddress] = useState('');
  const [devMgmtUrl, setDevMgmtUrl] = useState('');
  const [devColor, setDevColor] = useState('');
  const [devNotes, setDevNotes] = useState('');
  const [roleOpts, setRoleOpts] = useState<string[]>(DEVICE_ROLES);
  const [linkTypeOpts, setLinkTypeOpts] = useState<string[]>(LINK_TYPES);

  useEffect(() => {
    if (!editing) return;
    api.get<DeviceRoleOption[]>('/devices/roles').then((r) => setRoleOpts(r.map((x) => x.name))).catch(() => {});
    api.get<OptionItem[]>('/options?category=link_type').then((o) => setLinkTypeOpts(o.map((x) => x.name))).catch(() => {});
  }, [editing]);

  // Edge (Link) edit fields
  const [linkType, setLinkType] = useState<LinkType>('ethernet');
  const [speed, setSpeed] = useState('');
  const [srcIface, setSrcIface] = useState('');
  const [dstIface, setDstIface] = useState('');
  const [untaggedVlanId, setUntaggedVlanId] = useState('');
  const [taggedVlanIds, setTaggedVlanIds] = useState<number[]>([]);
  const [linkNotes, setLinkNotes] = useState('');

  // Annotation edit fields
  const [annLabel, setAnnLabel] = useState('');
  const [annText, setAnnText] = useState('');
  const [annColor, setAnnColor] = useState('#6366f1');

  useEffect(() => {
    setEditing(false);
    setError('');
    if (selectedNode?.data?.kind === 'device') {
      setDevName(String(selectedNode.data.label || ''));
      setDevRole((selectedNode.data.role as DeviceRole) || 'server');
      setDevMacAddress(String(selectedNode.data.mac_address || ''));
      setDevMgmtUrl(String(selectedNode.data.management_url || ''));
      setDevColor(selectedNode.data.color ? String(selectedNode.data.color) : '');
      setDevNotes(String(selectedNode.data.notes || ''));
    } else if (selectedNode?.data?.kind === 'zone' || selectedNode?.data?.kind === 'note') {
      setAnnLabel(String(selectedNode.data.label || ''));
      setAnnText(String(selectedNode.data.text || ''));
      setAnnColor(String(selectedNode.data.color || '#6366f1'));
    } else if (selectedEdge?.data?.kind === 'link') {
      setLinkType((selectedEdge.data.link_type as LinkType) || 'ethernet');
      setSpeed(String(selectedEdge.data.speed || ''));
      setSrcIface(String(selectedEdge.data.source_interface || ''));
      setDstIface(String(selectedEdge.data.target_interface || ''));
      setUntaggedVlanId(selectedEdge.data.untagged_vlan_id ? String(selectedEdge.data.untagged_vlan_id) : '');
      setTaggedVlanIds(Array.isArray(selectedEdge.data.tagged_vlan_ids) ? (selectedEdge.data.tagged_vlan_ids as number[]) : []);
      setLinkNotes(String(selectedEdge.data.notes || ''));
    }
  }, [selectedNode, selectedEdge]);

  const handleSaveDevice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedNode?.data?.device_id) return;
    setSaving(true);
    setError('');
    try {
      await api.put(`/devices/${selectedNode.data.device_id}`, {
        name: devName,
        role: devRole,
        mac_address: devMacAddress.trim() || null,
        management_url: devMgmtUrl || null,
        color: devColor || null,
        notes: devNotes || null,
      });
      setEditing(false);
      await onMutated();
      onClose();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleQuickColorChange = (color: string | null, debounce = false) => {
    if (!selectedNode?.data?.device_id || !canEdit) return;
    setDevColor(color || '');
    setError('');
    onDeviceColorChange(Number(selectedNode.data.device_id), color, debounce);
  };

  const handleDeleteDevice = async () => {
    if (!selectedNode?.data?.device_id) return;
    setSaving(true);
    try {
      await api.del(`/devices/${selectedNode.data.device_id}`);
      toast.success(`Deleted device "${selectedNode.data.label}"`);
      setConfirmKind(null);
      await onMutated();
      onClose();
    } catch (err: any) {
      setError(err.message);
      setConfirmKind(null);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEdge?.data?.link_id) return;
    setSaving(true);
    setError('');
    try {
      const cleanTagged = untaggedVlanId
        ? taggedVlanIds.filter((id) => String(id) !== untaggedVlanId)
        : taggedVlanIds;
      await api.put(`/links/${selectedEdge.data.link_id}`, {
        link_type: linkType,
        speed: speed || null,
        source_interface: srcIface,
        target_interface: dstIface,
        untagged_vlan_id: untaggedVlanId ? Number(untaggedVlanId) : null,
        tagged_vlan_ids: cleanTagged,
        notes: linkNotes || null,
      });
      toast.success('Updated link');
      setEditing(false);
      await onMutated();
      onClose();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteLink = async () => {
    if (!selectedEdge?.data?.link_id) return;
    setSaving(true);
    try {
      await api.del(`/links/${selectedEdge.data.link_id}`);
      toast.success('Deleted link');
      setConfirmKind(null);
      await onMutated();
      onClose();
    } catch (err: any) {
      setError(err.message);
      setConfirmKind(null);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAnnotation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedNode?.data?.annotation_id) return;
    setSaving(true);
    setError('');
    try {
      await api.put(`/topology/annotations/${selectedNode.data.annotation_id}`, {
        label: annLabel,
        text: annText || null,
        color: annColor,
      });
      setEditing(false);
      await onMutated();
      onClose();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteAnnotation = async () => {
    if (!selectedNode?.data?.annotation_id) return;
    setSaving(true);
    try {
      await api.del(`/topology/annotations/${selectedNode.data.annotation_id}`);
      toast.success('Deleted annotation');
      setConfirmKind(null);
      await onMutated();
      onClose();
    } catch (err: any) {
      setError(err.message);
      setConfirmKind(null);
    } finally {
      setSaving(false);
    }
  };

  const open = Boolean(selectedNode || selectedEdge);
  const title = selectedNode
    ? String(selectedNode.data?.label || '')
    : selectedEdge
      ? String(selectedEdge.label || 'Connection')
      : '';
  const subtitle = selectedNode
    ? String(selectedNode.data?.kind || selectedNode.data?.role || '')
    : selectedEdge
      ? String(selectedEdge.data?.link_type || 'link')
      : '';

  return (
    <SlideDrawer open={open} onClose={onClose} title={title} subtitle={subtitle}>
      <div className="space-y-4 text-xs">
        {error && <div className="p-2.5 rounded-lg bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30">{error}</div>}

        {selectedNode?.data?.kind === 'device' && !editing && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => onFocusNode(selectedNode.id)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border bg-[var(--surface-2)] hover:border-indigo-500"
              >
                <Crosshair className="w-3.5 h-3.5 text-indigo-400" /> Focus Neighbors
              </button>
              {canEdit && (
                <>
                  <button
                    onClick={() => setEditing(true)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border bg-[var(--surface-2)] hover:border-indigo-500"
                  >
                    <Pencil className="w-3.5 h-3.5" /> Quick Edit
                  </button>
                  <button
                    onClick={() => setConfirmKind('device')}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-rose-500/30 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Delete
                  </button>
                </>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div><div className="text-[var(--fg-muted)]">Role</div><div className="mt-0.5"><Badge label={String(selectedNode.data.role)} tone="static" /></div></div>
              <div><div className="text-[var(--fg-muted)]">Primary IP</div><div className="font-mono mt-0.5 truncate">{String(selectedNode.data.primary_ip || '—')}</div></div>
              <div><div className="text-[var(--fg-muted)]">Site</div><div className="mt-0.5">{String(selectedNode.data.site_name || '—')}</div></div>
              <div><div className="text-[var(--fg-muted)]">Rack</div><div className="mt-0.5">{String(selectedNode.data.rack_label || '—')}</div></div>
              {Boolean(selectedNode.data.mac_address) && (
                <div className="col-span-2">
                  <div className="text-[var(--fg-muted)]">MAC Address</div>
                  <div className="font-mono mt-0.5">{String(selectedNode.data.mac_address)}</div>
                </div>
              )}
              {Boolean(selectedNode.data.manufacturer || selectedNode.data.model) && (
                <div className="col-span-2">
                  <div className="text-[var(--fg-muted)]">Hardware</div>
                  <div className="mt-0.5">{[selectedNode.data.manufacturer, selectedNode.data.model].filter(Boolean).join(' ')}</div>
                </div>
              )}
            </div>

            {canEdit && (
              <div className="border-t pt-3">
                <div className="flex items-center justify-between mb-2">
                  <span className="inline-flex items-center gap-1.5 text-[var(--fg-muted)] font-medium">
                    <Palette className="w-3.5 h-3.5" /> Card Color
                  </span>
                  {devColor && (
                    <button
                      type="button"
                      onClick={() => handleQuickColorChange(null)}
                      className="inline-flex items-center gap-1 text-[10px] text-[var(--fg-muted)] hover:text-[var(--fg)]"
                      title="Reset to default role color"
                    >
                      <RotateCcw className="w-3 h-3" /> Reset
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {CARD_COLOR_SWATCHES.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => handleQuickColorChange(c)}
                      className={`w-5 h-5 rounded-full border transition-transform ${
                        devColor.toLowerCase() === c.toLowerCase()
                          ? 'scale-110 ring-2 ring-indigo-500 ring-offset-1 ring-offset-[var(--surface)]'
                          : 'hover:scale-110'
                      }`}
                      style={{ backgroundColor: c }}
                      title={c}
                    />
                  ))}
                  <label
                    className="relative w-5 h-5 rounded-full border border-dashed border-[var(--fg-muted)]/60 flex items-center justify-center cursor-pointer overflow-hidden hover:border-indigo-400"
                    title="Pick custom hex color"
                  >
                    <input
                      type="color"
                      value={devColor || '#6366f1'}
                      onChange={(e) => handleQuickColorChange(e.target.value, true)}
                      className="w-8 h-8 cursor-pointer opacity-0 absolute inset-0"
                    />
                    <span
                      className="w-3 h-3 rounded-full"
                      style={{
                        background:
                          devColor && !CARD_COLOR_SWATCHES.some((s) => s.toLowerCase() === devColor.toLowerCase())
                            ? devColor
                            : 'conic-gradient(#ef4444, #f59e0b, #10b981, #0ea5e9, #8b5cf6, #ec4899, #ef4444)',
                      }}
                    />
                  </label>
                </div>
              </div>
            )}

            {Boolean(toExternalHref(String(selectedNode.data.management_url || ''))) && (
              <a
                href={toExternalHref(String(selectedNode.data.management_url))!}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-500 text-white hover:bg-indigo-600 font-medium"
              >
                Open Management URL <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}

            {Array.isArray(selectedNode.data.ips) && selectedNode.data.ips.length > 0 && (
              <div className="border-t pt-3">
                <div className="text-[var(--fg-muted)] font-medium mb-2">Assigned IPv4 / IPv6 Addresses</div>
                <div className="space-y-1.5">
                  {selectedNode.data.ips.map((ip: any) => {
                    const ipHref = toExternalHref(ip.access_url);
                    return (
                      <div key={ip.id} className="flex items-center justify-between gap-2 font-mono bg-[var(--surface-2)] rounded px-2.5 py-1.5">
                        <span className="flex items-center gap-1.5 min-w-0">
                          <span className={`text-[9px] font-sans font-semibold px-1 rounded ${ip.ip_version === 6 ? 'bg-teal-500/20 text-teal-700 dark:text-teal-300' : 'bg-indigo-500/20 text-indigo-700 dark:text-indigo-300'}`}>
                            v{ip.ip_version || 4}
                          </span>
                          <span className="truncate">{ip.ip_address}</span>
                          {ipHref && (
                            <a href={ipHref} target="_blank" rel="noopener noreferrer" className="text-[var(--accent-fg)] hover:underline shrink-0" title={ipHref}>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </span>
                        <span className="text-[10px] text-[var(--fg-muted)] shrink-0">{ip.interface_name || ip.status}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {Boolean(selectedNode.data.notes) && (
              <div className="border-t pt-3 text-[var(--fg-muted)]">{String(selectedNode.data.notes)}</div>
            )}
            {Boolean(selectedNode.data.custom_fields && Object.keys(selectedNode.data.custom_fields).length > 0) && (
              <div className="border-t pt-3">
                <div className="text-[var(--fg-muted)] font-medium mb-1">Custom Fields</div>
                <CustomFieldsBadges fields={selectedNode.data.custom_fields as Record<string, string>} />
              </div>
            )}
          </>
        )}

        {selectedNode?.data?.kind === 'device' && editing && (
          <form onSubmit={handleSaveDevice} className="space-y-3">
            <label className="block">
              <span className="text-[var(--fg-muted)]">Name *</span>
              <input required value={devName} onChange={(e) => setDevName(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Role</span>
              <CreatableSelect
                required
                value={devRole}
                onChange={setDevRole}
                options={roleOpts}
                placeholder="e.g. firewall, pdu..."
              />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">MAC Address</span>
              <input value={devMacAddress} onChange={(e) => setDevMacAddress(e.target.value)} placeholder="AA:BB:CC:DD:EE:FF" className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-mono" />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Management URL</span>
              <input value={devMgmtUrl} onChange={(e) => setDevMgmtUrl(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-mono" />
            </label>
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-[var(--fg-muted)]">Card Color</span>
                {devColor && (
                  <button
                    type="button"
                    onClick={() => setDevColor('')}
                    className="inline-flex items-center gap-1 text-[10px] text-[var(--fg-muted)] hover:text-[var(--fg)]"
                  >
                    <RotateCcw className="w-3 h-3" /> Default
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {CARD_COLOR_SWATCHES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setDevColor(c)}
                    className={`w-5 h-5 rounded-full border ${
                      devColor.toLowerCase() === c.toLowerCase()
                        ? 'scale-110 ring-2 ring-indigo-500 ring-offset-1 ring-offset-[var(--surface)]'
                        : ''
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
                <input
                  type="color"
                  value={devColor || '#6366f1'}
                  onChange={(e) => setDevColor(e.target.value)}
                  className="h-6 w-8 rounded border bg-transparent cursor-pointer"
                  title="Custom hex color"
                />
              </div>
            </div>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Notes</span>
              <textarea rows={3} value={devNotes} onChange={(e) => setDevNotes(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditing(false)} className="px-3 py-1.5 rounded-lg border">Cancel</button>
              <button type="submit" disabled={saving} className="px-3 py-1.5 rounded-lg bg-indigo-500 text-white">Save</button>
            </div>
          </form>
        )}

        {(selectedNode?.data?.kind === 'zone' || selectedNode?.data?.kind === 'note') && (
          <form onSubmit={handleSaveAnnotation} className="space-y-3">
            <label className="block">
              <span className="text-[var(--fg-muted)]">Title *</span>
              <input required disabled={!canEdit} value={annLabel} onChange={(e) => setAnnLabel(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Text</span>
              <textarea rows={4} disabled={!canEdit} value={annText} onChange={(e) => setAnnText(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Color</span>
              <input type="color" disabled={!canEdit} value={annColor} onChange={(e) => setAnnColor(e.target.value)} className="mt-1 h-9 w-16 rounded border bg-transparent" />
            </label>
            {canEdit && (
              <div className="flex items-center justify-between pt-2">
                <button type="button" onClick={() => setConfirmKind('annotation')} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-rose-500/30 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10">
                  <Trash2 className="w-3.5 h-3.5" /> Delete
                </button>
                <button type="submit" disabled={saving} className="px-3 py-1.5 rounded-lg bg-indigo-500 text-white">Save</button>
              </div>
            )}
          </form>
        )}

        {selectedNode?.data?.kind === 'wireless' && (
          <div className="space-y-2">
            <div><span className="text-[var(--fg-muted)]">Security:</span> {String(selectedNode.data.security)}</div>
            <div><span className="text-[var(--fg-muted)]">Bands:</span> {Array.isArray(selectedNode.data.bands) ? selectedNode.data.bands.join(', ') : ''}</div>
            {Boolean(selectedNode.data.vlan_tag) && <div><span className="text-[var(--fg-muted)]">VLAN:</span> {String(selectedNode.data.vlan_tag)}</div>}
            {Boolean(selectedNode.data.notes) && <p className="text-[var(--fg-muted)] border-t pt-2">{String(selectedNode.data.notes)}</p>}
          </div>
        )}

        {selectedNode?.data?.kind === 'vpn' && (
          <div className="space-y-2">
            <div><span className="text-[var(--fg-muted)]">Protocol:</span> {String(selectedNode.data.protocol)}</div>
            <div><span className="text-[var(--fg-muted)]">Tunnel Subnet:</span> <span className="font-mono">{String(selectedNode.data.tunnel_subnet || '—')}</span></div>
            <div><span className="text-[var(--fg-muted)]">Endpoint:</span> <span className="font-mono">{String(selectedNode.data.endpoint || '—')}</span></div>
            <div><span className="text-[var(--fg-muted)]">Peers:</span> {String(selectedNode.data.peer_count || 0)}</div>
            {Boolean(selectedNode.data.notes) && <p className="text-[var(--fg-muted)] border-t pt-2">{String(selectedNode.data.notes)}</p>}
          </div>
        )}

        {selectedNode?.data?.kind === 'group' && (
          <div className="space-y-2">
            <div><span className="text-[var(--fg-muted)]">Group Type:</span> {String(selectedNode.data.group_type || 'group')}</div>
            {Boolean(selectedNode.data.subtitle) && <div><span className="text-[var(--fg-muted)]">Summary:</span> {String(selectedNode.data.subtitle)}</div>}
            {Boolean(selectedNode.data.description) && <p className="text-[var(--fg-muted)] border-t pt-2">{String(selectedNode.data.description)}</p>}
          </div>
        )}

        {selectedEdge && selectedEdge.data?.kind === 'link' && !editing && (
          <>
            {canEdit && (
              <div className="flex items-center gap-2">
                <button onClick={() => setEditing(true)} className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border bg-[var(--surface-2)] hover:border-indigo-500">
                  <Pencil className="w-3.5 h-3.5" /> Edit Link
                </button>
                <button onClick={() => setConfirmKind('link')} className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-rose-500/30 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10">
                  <Trash2 className="w-3.5 h-3.5" /> Delete Link
                </button>
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div><div className="text-[var(--fg-muted)]">Link Type</div><div className="mt-0.5"><Badge label={String(selectedEdge.data.link_type)} tone="static" /></div></div>
              <div><div className="text-[var(--fg-muted)]">Speed</div><div className="font-mono mt-0.5">{String(selectedEdge.data.speed || '—')}</div></div>
              <div><div className="text-[var(--fg-muted)]">Source Port</div><div className="font-mono mt-0.5">{String(selectedEdge.data.source_interface || '—')}</div></div>
              <div><div className="text-[var(--fg-muted)]">Target Port</div><div className="font-mono mt-0.5">{String(selectedEdge.data.target_interface || '—')}</div></div>
              <div>
                <div className="text-[var(--fg-muted)]">Untagged VLAN</div>
                <div className="mt-0.5">{selectedEdge.data.untagged_vlan_tag ? `VLAN ${selectedEdge.data.untagged_vlan_tag}` : '—'}</div>
              </div>
              <div>
                <div className="text-[var(--fg-muted)]">Tagged VLANs</div>
                <div className="font-mono mt-0.5">
                  {Array.isArray(selectedEdge.data.tagged_vlan_tags) && selectedEdge.data.tagged_vlan_tags.length > 0
                    ? selectedEdge.data.tagged_vlan_tags.join(', ')
                    : '—'}
                </div>
              </div>
            </div>
            {Boolean(selectedEdge.data.notes) && (
              <div className="border-t pt-3 text-[var(--fg-muted)]">{String(selectedEdge.data.notes)}</div>
            )}
          </>
        )}

        {selectedEdge && selectedEdge.data?.kind === 'link' && editing && (
          <form onSubmit={handleSaveLink} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-[var(--fg-muted)]">Type</span>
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
              {vlans.length > 0 && (
                <div className="col-span-2">
                  <span className="text-[var(--fg-muted)]">Tagged VLANs</span>
                  <div className="flex flex-wrap gap-1.5 mt-1">
                    {vlans
                      .filter((v) => String(v.id) !== untaggedVlanId)
                      .map((v) => (
                        <button
                          type="button"
                          key={v.id}
                          onClick={() =>
                            setTaggedVlanIds((prev) =>
                              prev.includes(v.id) ? prev.filter((x) => x !== v.id) : [...prev, v.id]
                            )
                          }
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
                <textarea rows={2} value={linkNotes} onChange={(e) => setLinkNotes(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
              </label>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditing(false)} className="px-3 py-1.5 rounded-lg border">Cancel</button>
              <button type="submit" disabled={saving} className="px-3 py-1.5 rounded-lg bg-indigo-500 text-white">Save Link</button>
            </div>
          </form>
        )}

        {selectedEdge && selectedEdge.data?.kind !== 'link' && (
          <div className="text-[var(--fg-muted)]">
            Implicit {String(selectedEdge.data?.link_type || 'logical')} connection ({String(selectedEdge.label || '')}).
          </div>
        )}
      </div>

      <ConfirmModal
        open={confirmKind !== null}
        title={
          confirmKind === 'device'
            ? `Delete "${selectedNode?.data?.label || 'device'}"?`
            : confirmKind === 'link'
            ? 'Delete Link?'
            : 'Delete Canvas Annotation?'
        }
        description={
          confirmKind === 'device'
            ? 'This will remove the device and its attached links. Assigned IPs will be preserved as unassigned.'
            : confirmKind === 'link'
            ? 'Remove this L1/L2 connection from your inventory and topology?'
            : 'Remove this annotation from the canvas?'
        }
        busy={saving}
        onConfirm={() => {
          if (confirmKind === 'device') return handleDeleteDevice();
          if (confirmKind === 'link') return handleDeleteLink();
          return handleDeleteAnnotation();
        }}
        onClose={() => setConfirmKind(null)}
      />
    </SlideDrawer>
  );
};
