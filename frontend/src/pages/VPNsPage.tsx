import React, { useEffect, useState } from 'react';
import { Pencil, Plus, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { api } from '../api/client';
import { Device, OptionItem, VPN, VPNPeer, VPNProtocol } from '../types';
import { Badge } from '../components/Badge';
import { Modal } from '../components/Modal';
import { EmptyState } from '../components/EmptyState';
import { CreatableSelect } from '../components/CreatableSelect';
import { ManageOptionsModal } from '../components/ManageOptionsModal';
import {
  CustomFieldEntry,
  CustomFieldsBadges,
  CustomFieldsEditor,
  entriesToRecord,
  recordToEntries,
} from '../components/CustomFieldsEditor';

const PRESET_PROTOCOLS = ['WireGuard', 'Tailscale', 'OpenVPN', 'IPsec', 'ZeroTier', 'Cloudflare Tunnel'];

export const VPNsPage: React.FC = () => {
  const [vpns, setVpns] = useState<VPN[]>([]);
  const [devices, setDevices] = useState<Device[]>([]);
  const [protocolOptions, setProtocolOptions] = useState<OptionItem[]>([]);
  const [optionsLoaded, setOptionsLoaded] = useState(false);
  const [manageProtoOpen, setManageProtoOpen] = useState(false);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<VPN | null>(null);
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
    load().catch(() => {});
  }, []);

  const openCreate = () => {
    setError('');
    setEditing(null);
    setName('');
    setProtocol(protocolOptions[0]?.name ?? '');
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

  const addPeerRow = () => setPeers((prev) => [...prev, { name: '', tunnel_ip: '', allowed_ips: '' }]);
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
        name,
        protocol,
        tunnel_subnet: subnet || null,
        endpoint: endpoint || null,
        listen_port: port ? Number(port) : null,
        gateway_device_id: gwId ? Number(gwId) : null,
        peers: cleanedPeers,
        notes: notes || null,
        custom_fields: entriesToRecord(customFields),
      };
      if (editing) {
        await api.put(`/vpns/${editing.id}`, payload);
      } else {
        await api.post('/vpns', payload);
      }
      setOpen(false);
      setEditing(null);
      await load();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleDelete = async (id: number) => {
    await api.del(`/vpns/${id}`);
    await load();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">VPNs</h1>
          <p className="text-xs text-[var(--fg-muted)]">WireGuard, Tailscale, OpenVPN, and IPsec tunnels (public keys/notes only)</p>
        </div>
        <button onClick={openCreate} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white text-xs font-medium">
          <Plus className="w-3.5 h-3.5" /> Add VPN
        </button>
      </div>

      {vpns.length === 0 ? (
        <EmptyState title="No VPNs" description="Document your remote access tunnels and peers." />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {vpns.map((v) => (
            <div key={v.id} className="rounded-xl border bg-[var(--surface)] p-4 space-y-3">
              <div className="flex items-start justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-semibold">{v.name}</h3>
                    <Badge label={v.protocol} tone="planned" />
                  </div>
                  <div className="text-xs text-[var(--fg-muted)] font-mono mt-1">
                    {v.tunnel_subnet || 'No subnet'}{v.endpoint ? ` · ${v.endpoint}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <button onClick={() => openEdit(v)} className="p-1 text-[var(--fg-muted)] hover:text-[var(--fg)]" title="Edit VPN">
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button onClick={() => handleDelete(v.id)} className="p-1 text-[var(--fg-muted)] hover:text-rose-400" title="Delete VPN">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              <div className="text-xs text-[var(--fg-muted)]">
                Gateway: <span className="text-[var(--fg)]">{v.gateway_device_name || '—'}</span>
              </div>
              {v.notes && <p className="text-xs text-[var(--fg-muted)]">{v.notes}</p>}
              <CustomFieldsBadges fields={v.custom_fields} />
              {v.peers.length > 0 && (
                <div className="border-t pt-2 space-y-1">
                  <div className="text-[11px] font-medium text-[var(--fg-muted)]">Peers ({v.peers.length})</div>
                  {v.peers.map((p, idx) => (
                    <div key={idx} className="flex items-center justify-between text-xs font-mono">
                      <span>{p.name}</span>
                      <span className="text-[var(--fg-muted)]">{p.tunnel_ip || '—'}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <Modal open={open} onClose={() => { setOpen(false); setEditing(null); }} title={editing ? `Edit ${editing.name}` : 'Add VPN Tunnel'}>
        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          {error && <div className="p-2.5 rounded-lg bg-rose-500/15 text-rose-400 border border-rose-500/30">{error}</div>}
          <div className="grid grid-cols-2 gap-3">
            <label className="block col-span-2">
              <span className="text-[var(--fg-muted)]">Name *</span>
              <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Home WireGuard" className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
            </label>
            <label className="block">
              <div className="flex items-center justify-between">
                <span className="text-[var(--fg-muted)]">Protocol</span>
                <button
                  type="button"
                  onClick={() => setManageProtoOpen(true)}
                  className="inline-flex items-center gap-1 text-[10px] text-indigo-400 hover:underline"
                  title="Add, rename, or delete VPN protocols"
                >
                  <SlidersHorizontal className="w-2.5 h-2.5" /> Manage
                </button>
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
              <select value={gwId} onChange={(e) => setGwId(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]">
                <option value="">None</option>
                {devices.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Tunnel Subnet</span>
              <input value={subnet} onChange={(e) => setSubnet(e.target.value)} placeholder="10.99.0.0/24" className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-mono" />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Listen Port</span>
              <input type="number" value={port} onChange={(e) => setPort(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-mono" />
            </label>
            <label className="block col-span-2">
              <span className="text-[var(--fg-muted)]">Endpoint</span>
              <input value={endpoint} onChange={(e) => setEndpoint(e.target.value)} placeholder="vpn.example.com:51820" className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-mono" />
            </label>
            <label className="block col-span-2">
              <span className="text-[var(--fg-muted)]">Notes</span>
              <input value={notes} onChange={(e) => setNotes(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
            </label>
          </div>

          <div className="border-t pt-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[var(--fg-muted)] font-medium">Peers ({peers.length})</span>
              <button type="button" onClick={addPeerRow} className="inline-flex items-center gap-1 text-indigo-400 hover:underline">
                <Plus className="w-3 h-3" /> Add Peer
              </button>
            </div>
            {peers.map((p, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-1.5 items-center">
                <input
                  value={p.name}
                  onChange={(e) => updatePeer(idx, 'name', e.target.value)}
                  placeholder="Peer name"
                  className="col-span-4 px-2 py-1.5 rounded border bg-[var(--surface-2)]"
                />
                <input
                  value={p.tunnel_ip || ''}
                  onChange={(e) => updatePeer(idx, 'tunnel_ip', e.target.value)}
                  placeholder="10.99.0.2"
                  className="col-span-3 px-2 py-1.5 rounded border bg-[var(--surface-2)] font-mono"
                />
                <input
                  value={p.allowed_ips || ''}
                  onChange={(e) => updatePeer(idx, 'allowed_ips', e.target.value)}
                  placeholder="Allowed IPs"
                  className="col-span-4 px-2 py-1.5 rounded border bg-[var(--surface-2)] font-mono"
                />
                <button type="button" onClick={() => removePeer(idx)} className="col-span-1 p-1 text-[var(--fg-muted)] hover:text-rose-400 flex justify-center">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>

          <CustomFieldsEditor entries={customFields} onChange={setCustomFields} />

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => { setOpen(false); setEditing(null); }} className="px-3 py-1.5 rounded-lg border">Cancel</button>
            <button type="submit" className="px-3 py-1.5 rounded-lg bg-indigo-500 text-white">{editing ? 'Save Changes' : 'Create VPN'}</button>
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
    </div>
  );
};
