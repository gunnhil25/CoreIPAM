import React, { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import { Device, VPN, VPNProtocol } from '../types';
import { Badge } from '../components/Badge';
import { Modal } from '../components/Modal';
import { EmptyState } from '../components/EmptyState';

export const VPNsPage: React.FC = () => {
  const [vpns, setVpns] = useState<VPN[]>([]);
  const [devices, setDevices] = useState<Device[]>([]);
  const [open, setOpen] = useState(false);

  const [name, setName] = useState('');
  const [protocol, setProtocol] = useState<VPNProtocol>('WireGuard');
  const [subnet, setSubnet] = useState('');
  const [endpoint, setEndpoint] = useState('');
  const [port, setPort] = useState('51820');
  const [gwId, setGwId] = useState('');

  const load = async () => {
    const [v, d] = await Promise.all([api.get<VPN[]>('/vpns'), api.get<Device[]>('/devices')]);
    setVpns(v);
    setDevices(d);
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.post('/vpns', {
      name,
      protocol,
      tunnel_subnet: subnet || null,
      endpoint: endpoint || null,
      listen_port: port ? Number(port) : null,
      gateway_device_id: gwId ? Number(gwId) : null,
      peers: [],
    });
    setOpen(false);
    setName(''); setSubnet(''); setEndpoint('');
    await load();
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
        <button onClick={() => setOpen(true)} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white text-xs font-medium">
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
                <button onClick={() => handleDelete(v.id)} className="p-1 text-[var(--fg-muted)] hover:text-rose-400">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="text-xs text-[var(--fg-muted)]">
                Gateway: <span className="text-[var(--fg)]">{v.gateway_device_name || '—'}</span>
              </div>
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

      <Modal open={open} onClose={() => setOpen(false)} title="Add VPN Tunnel">
        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <label className="block col-span-2">
              <span className="text-[var(--fg-muted)]">Name *</span>
              <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Home WireGuard" className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Protocol</span>
              <select value={protocol} onChange={(e) => setProtocol(e.target.value as VPNProtocol)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]">
                {(['WireGuard', 'Tailscale', 'OpenVPN', 'IPsec'] as VPNProtocol[]).map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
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
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setOpen(false)} className="px-3 py-1.5 rounded-lg border">Cancel</button>
            <button type="submit" className="px-3 py-1.5 rounded-lg bg-indigo-500 text-white">Create VPN</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
