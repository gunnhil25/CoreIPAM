import React, { useEffect, useState } from 'react';
import { Copy, KeyRound, Pencil, Plus, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Device, OptionItem, VPN, VPNPeer, VPNProtocol } from '../types';
import { Badge } from '../components/Badge';
import { Modal } from '../components/Modal';
import { ConfirmModal } from '../components/ConfirmModal';
import { EmptyState } from '../components/EmptyState';
import { CreatableSelect } from '../components/CreatableSelect';
import { ManageOptionsModal } from '../components/ManageOptionsModal';
import { copyToClipboard } from '../utils/url';
import {
  CustomFieldEntry,
  CustomFieldsBadges,
  CustomFieldsEditor,
  entriesToRecord,
  recordToEntries,
} from '../components/CustomFieldsEditor';

const PRESET_PROTOCOLS = ['WireGuard', 'Tailscale', 'OpenVPN', 'IPsec', 'ZeroTier', 'Cloudflare Tunnel'];

export const VPNsPage: React.FC = () => {
  const { user } = useAuth();
  const toast = useToast();
  const canEdit = user?.role === 'admin' || user?.role === 'editor';

  const [vpns, setVpns] = useState<VPN[]>([]);
  const [devices, setDevices] = useState<Device[]>([]);
  const [protocolOptions, setProtocolOptions] = useState<OptionItem[]>([]);
  const [optionsLoaded, setOptionsLoaded] = useState(false);
  const [manageProtoOpen, setManageProtoOpen] = useState(false);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<VPN | null>(null);
  const [deletingVpn, setDeletingVpn] = useState<VPN | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [error, setError] = useState('');

  const [name, setName] = useState('');
  const [protocol, setProtocol] = useState<VPNProtocol>('WireGuard');
  const [subnet, setSubnet] = useState('');
  const [endpoint, setEndpoint] = useState('');
  const [port, setPort] = useState('51820');
  const [gwId, setGwId] = useState('');
  const [notes, setNotes] = useState('');
  const [peers, setPeers] = useState<VPNPeer[]>([]);
  const [customFields, setCustomFields] = useState<CustomFieldEntry[]>([]);

  const load = async () => {
    const [v, d, opts] = await Promise.all([
      api.get<VPN[]>('/vpns'),
      api.get<Device[]>('/devices'),
      api.get<OptionItem[]>('/options?category=vpn_protocol'),
    ]);
    setVpns(v);
    setDevices(d);
    setProtocolOptions(opts);
    setOptionsLoaded(true);
    return opts;
  };

  useEffect(() => {
    load().catch((err) => toast.error(err.message));
  }, []);

  const openCreate = () => {
    setError('');
    setEditing(null);
    setName('');
    setProtocol(protocolOptions[0]?.name ?? 'WireGuard');
    setSubnet('');
    setEndpoint('');
    setPort('51820');
    setGwId('');
    setNotes('');
    setPeers([]);
    setCustomFields([]);
    setOpen(true);
  };

  const openEdit = (v: VPN) => {
    setError('');
    setEditing(v);
    setName(v.name);
    setProtocol(v.protocol);
    setSubnet(v.tunnel_subnet || '');
    setEndpoint(v.endpoint || '');
    setPort(v.listen_port ? String(v.listen_port) : '');
    setGwId(v.gateway_device_id ? String(v.gateway_device_id) : '');
    setNotes(v.notes || '');
    setPeers(v.peers ? v.peers.map((p) => ({ ...p })) : []);
    setCustomFields(recordToEntries(v.custom_fields));
    setOpen(true);
  };

  const addPeerRow = () =>
    setPeers((prev) => [...prev, { name: '', tunnel_ip: '', allowed_ips: '', public_key: '', notes: '' }]);
  const updatePeer = (idx: number, field: keyof VPNPeer, value: string) =>
    setPeers((prev) => prev.map((p, i) => (i === idx ? { ...p, [field]: value } : p)));
  const removePeer = (idx: number) => setPeers((prev) => prev.filter((_, i) => i !== idx));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const cleanedPeers = peers
        .filter((p) => p.name.trim())
        .map((p) => ({
          name: p.name.trim(),
          tunnel_ip: p.tunnel_ip?.trim() || null,
          public_key: p.public_key?.trim() || null,
          allowed_ips: p.allowed_ips?.trim() || null,
          notes: p.notes?.trim() || null,
        }));
      const payload = {
        name: name.trim(),
        protocol,
        tunnel_subnet: subnet.trim() || null,
        endpoint: endpoint.trim() || null,
        listen_port: port ? Number(port) : null,
        gateway_device_id: gwId ? Number(gwId) : null,
        peers: cleanedPeers,
        notes: notes.trim() || null,
        custom_fields: entriesToRecord(customFields),
      };
      if (editing) {
        await api.put(`/vpns/${editing.id}`, payload);
        toast.success(`Updated VPN "${payload.name}"`);
      } else {
        await api.post('/vpns', payload);
        toast.success(`Created VPN "${payload.name}"`);
      }
      setOpen(false);
      setEditing(null);
      await load();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingVpn) return;
    setDeleteBusy(true);
    try {
      await api.del(`/vpns/${deletingVpn.id}`);
      toast.success(`Deleted VPN "${deletingVpn.name}"`);
      setDeletingVpn(null);
      await load();
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete VPN');
    } finally {
      setDeleteBusy(false);
    }
  };

  const handleCopy = async (text: string, label = 'Copied') => {
    if (await copyToClipboard(text)) {
      toast.info(`${label}: ${text.length > 24 ? `${text.slice(0, 20)}...` : text}`);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">VPNs</h1>
          <p className="text-xs text-[var(--fg-muted)]">
            WireGuard, Tailscale, OpenVPN, and IPsec tunnels (public keys &amp; notes only — never store private keys)
          </p>
        </div>
        {canEdit && (
          <button
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white text-xs font-medium shadow-sm active:scale-[0.98] transition-all"
          >
            <Plus className="w-3.5 h-3.5" /> Add VPN
          </button>
        )}
      </div>

      {vpns.length === 0 ? (
        <EmptyState title="No VPNs" description="Document your remote access tunnels and peers." />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 stagger-grid">
          {vpns.map((v) => (
            <div key={v.id} className="rounded-2xl border bg-[var(--surface)] p-4 space-y-3 card-interactive">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold">{v.name}</h3>
                    <Badge label={v.protocol} tone="planned" />
                    {v.listen_port && (
                      <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-[var(--surface-2)] text-[var(--fg-muted)]">
                        UDP/TCP :{v.listen_port}
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-[var(--fg-muted)] font-mono mt-1">
                    {v.tunnel_subnet || 'No tunnel subnet'}
                    {v.endpoint ? ` · ${v.endpoint}` : ''}
                  </div>
                </div>
                {canEdit && (
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => openEdit(v)}
                      className="p-1.5 rounded-lg text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface-2)]"
                      title="Edit VPN"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => setDeletingVpn(v)}
                      className="p-1.5 rounded-lg text-[var(--fg-muted)] hover:text-rose-500 hover:bg-rose-500/15"
                      title="Delete VPN"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
              <div className="text-xs text-[var(--fg-muted)]">
                Gateway: <span className="text-[var(--fg)] font-medium">{v.gateway_device_name || '—'}</span>
              </div>
              {v.notes && <p className="text-xs text-[var(--fg-muted)]">{v.notes}</p>}
              <CustomFieldsBadges fields={v.custom_fields} />
              {v.peers.length > 0 && (
                <div className="border-t pt-2.5 space-y-2">
                  <div className="text-[11px] font-medium text-[var(--fg-muted)]">Peers ({v.peers.length})</div>
                  <div className="space-y-1.5">
                    {v.peers.map((p, idx) => (
                      <div key={idx} className="rounded-lg border bg-[var(--surface-2)]/50 px-2.5 py-2 text-xs space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium">{p.name}</span>
                          <span className="font-mono text-[var(--fg-muted)]">{p.tunnel_ip || '—'}</span>
                        </div>
                        {(p.allowed_ips || p.public_key) && (
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--fg-muted)]">
                            {p.allowed_ips && <span className="font-mono">Allowed: {p.allowed_ips}</span>}
                            {p.public_key && (
                              <button
                                type="button"
                                onClick={() => handleCopy(p.public_key!, 'Copied public key')}
                                className="inline-flex items-center gap-1 font-mono text-[var(--accent-fg)] hover:underline"
                                title={`Copy public key: ${p.public_key}`}
                              >
                                <KeyRound className="w-3 h-3" />
                                {p.public_key.length > 16 ? `${p.public_key.slice(0, 12)}…` : p.public_key}
                                <Copy className="w-2.5 h-2.5" />
                              </button>
                            )}
                          </div>
                        )}
                        {p.notes && <div className="text-[11px] text-[var(--fg-muted)]">{p.notes}</div>}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <Modal
        open={open}
        onClose={() => {
          setOpen(false);
          setEditing(null);
        }}
        title={editing ? `Edit ${editing.name}` : 'Add VPN Tunnel'}
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          {error && (
            <div className="p-2.5 rounded-lg bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30">
              {error}
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <label className="block col-span-2">
              <span className="text-[var(--fg-muted)]">Name *</span>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Home WireGuard"
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] outline-none"
              />
            </label>
            <label className="block">
              <div className="flex items-center justify-between">
                <span className="text-[var(--fg-muted)]">Protocol</span>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => setManageProtoOpen(true)}
                    className="inline-flex items-center gap-1 text-[10px] text-[var(--accent-fg)] hover:underline"
                    title="Add, rename, or delete VPN protocols"
                  >
                    <SlidersHorizontal className="w-2.5 h-2.5" /> Manage
                  </button>
                )}
              </div>
              <CreatableSelect
                required
                value={protocol}
                onChange={setProtocol}
                options={optionsLoaded ? protocolOptions.map((o) => o.name) : PRESET_PROTOCOLS}
                placeholder="e.g. ZeroTier, Nebula..."
              />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Gateway Device</span>
              <select
                value={gwId}
                onChange={(e) => setGwId(e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]"
              >
                <option value="">None</option>
                {devices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Tunnel Subnet</span>
              <input
                value={subnet}
                onChange={(e) => setSubnet(e.target.value)}
                placeholder="10.99.0.0/24"
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-mono outline-none"
              />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Listen Port</span>
              <input
                type="number"
                min={1}
                max={65535}
                value={port}
                onChange={(e) => setPort(e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-mono outline-none"
              />
            </label>
            <label className="block col-span-2">
              <span className="text-[var(--fg-muted)]">Endpoint</span>
              <input
                value={endpoint}
                onChange={(e) => setEndpoint(e.target.value)}
                placeholder="vpn.example.com:51820"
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
          </div>

          <div className="border-t pt-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[var(--fg-muted)] font-medium">Peers ({peers.length})</span>
              <button
                type="button"
                onClick={addPeerRow}
                className="inline-flex items-center gap-1 text-[var(--accent-fg)] hover:underline font-medium"
              >
                <Plus className="w-3 h-3" /> Add Peer
              </button>
            </div>
            {peers.map((p, idx) => (
              <div key={idx} className="rounded-xl border bg-[var(--surface-2)]/45 p-2.5 space-y-2">
                <div className="grid grid-cols-12 gap-1.5 items-center">
                  <input
                    value={p.name}
                    onChange={(e) => updatePeer(idx, 'name', e.target.value)}
                    placeholder="Peer name (e.g. Laptop)"
                    className="col-span-4 px-2 py-1.5 rounded-lg border bg-[var(--surface)] outline-none"
                  />
                  <input
                    value={p.tunnel_ip || ''}
                    onChange={(e) => updatePeer(idx, 'tunnel_ip', e.target.value)}
                    placeholder="Tunnel IP (10.99.0.2)"
                    className="col-span-3 px-2 py-1.5 rounded-lg border bg-[var(--surface)] font-mono outline-none"
                  />
                  <input
                    value={p.allowed_ips || ''}
                    onChange={(e) => updatePeer(idx, 'allowed_ips', e.target.value)}
                    placeholder="Allowed IPs (10.99.0.2/32)"
                    className="col-span-4 px-2 py-1.5 rounded-lg border bg-[var(--surface)] font-mono outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => removePeer(idx)}
                    className="col-span-1 p-1 rounded text-[var(--fg-muted)] hover:text-rose-500 flex justify-center"
                    title="Remove peer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    value={p.public_key || ''}
                    onChange={(e) => updatePeer(idx, 'public_key', e.target.value)}
                    placeholder="Public key (never enter private key)"
                    className="px-2 py-1.5 rounded-lg border bg-[var(--surface)] font-mono outline-none"
                  />
                  <input
                    value={p.notes || ''}
                    onChange={(e) => updatePeer(idx, 'notes', e.target.value)}
                    placeholder="Peer notes (optional)"
                    className="px-2 py-1.5 rounded-lg border bg-[var(--surface)] outline-none"
                  />
                </div>
              </div>
            ))}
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
              {editing ? 'Save Changes' : 'Create VPN'}
            </button>
          </div>
        </form>
      </Modal>

      <ManageOptionsModal
        open={manageProtoOpen}
        category="vpn_protocol"
        title="Manage VPN Protocols"
        placeholder="New protocol (e.g. ZeroTier, Nebula)..."
        items={protocolOptions}
        onClose={() => setManageProtoOpen(false)}
        onChanged={async (renamedFrom, renamedTo) => {
          const updated = await load();
          if (renamedFrom && renamedTo && protocol === renamedFrom) {
            setProtocol(renamedTo);
          } else if (protocol && !updated.some((o) => o.name === protocol) && !editing) {
            setProtocol(updated[0]?.name ?? '');
          }
        }}
      />

      <ConfirmModal
        open={!!deletingVpn}
        title={deletingVpn ? `Delete VPN "${deletingVpn.name}"?` : 'Delete VPN'}
        description="This tunnel and its documented peer list will be permanently deleted."
        busy={deleteBusy}
        onConfirm={handleConfirmDelete}
        onClose={() => setDeletingVpn(null)}
      />
    </div>
  );
};
