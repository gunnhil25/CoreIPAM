import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Trash2, Grid3X3 } from 'lucide-react';
import { api } from '../api/client';
import { Site, Subnet, SubnetStatus, VLAN } from '../types';
import { Badge } from '../components/Badge';
import { Modal } from '../components/Modal';
import { EmptyState } from '../components/EmptyState';

export const SubnetsPage: React.FC = () => {
  const [subnets, setSubnets] = useState<Subnet[]>([]);
  const [sites, setSites] = useState<Site[]>([]);
  const [vlans, setVlans] = useState<VLAN[]>([]);
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');

  const [cidr, setCidr] = useState('');
  const [siteId, setSiteId] = useState('');
  const [vlanId, setVlanId] = useState('');
  const [gatewayIp, setGatewayIp] = useState('');
  const [dhcpStart, setDhcpStart] = useState('');
  const [dhcpEnd, setDhcpEnd] = useState('');
  const [status, setStatus] = useState<SubnetStatus>('active');
  const [description, setDescription] = useState('');

  const load = async () => {
    const [sub, st, vl] = await Promise.all([
      api.get<Subnet[]>('/subnets'),
      api.get<Site[]>('/sites'),
      api.get<VLAN[]>('/vlans'),
    ]);
    setSubnets(sub);
    setSites(st);
    setVlans(vl);
    if (!siteId && st.length > 0) setSiteId(String(st[0].id));
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await api.post('/subnets', {
        cidr,
        site_id: Number(siteId),
        vlan_id: vlanId ? Number(vlanId) : null,
        gateway_ip: gatewayIp || null,
        dhcp_start: dhcpStart || null,
        dhcp_end: dhcpEnd || null,
        status,
        description: description || null,
      });
      setOpen(false);
      setCidr(''); setGatewayIp(''); setDhcpStart(''); setDhcpEnd(''); setDescription('');
      await load();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleDelete = async (id: number) => {
    if (!confirm('Delete this subnet and all its IP addresses?')) return;
    await api.del(`/subnets/${id}`);
    await load();
  };

  const filtered = subnets.filter(
    (s) =>
      s.cidr.toLowerCase().includes(search.toLowerCase()) ||
      (s.description || '').toLowerCase().includes(search.toLowerCase()) ||
      (s.site_name || '').toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Subnets</h1>
          <p className="text-xs text-[var(--fg-muted)]">Click any subnet to open its interactive color-coded IP grid</p>
        </div>
        <button
          onClick={() => setOpen(true)}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white text-xs font-medium"
        >
          <Plus className="w-3.5 h-3.5" /> Add Subnet
        </button>
      </div>

      <input
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Filter subnets..."
        className="w-full sm:w-72 px-3 py-2 rounded-lg border bg-[var(--surface)] text-xs outline-none focus:border-indigo-500"
      />

      {filtered.length === 0 ? (
        <EmptyState title="No subnets" description="Create a subnet prefix like 10.10.10.0/24 to start tracking IP addresses." />
      ) : (
        <div className="rounded-xl border bg-[var(--surface)] overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b bg-[var(--surface-2)]/60 text-[var(--fg-muted)]">
              <tr>
                <th className="px-4 py-2.5 font-medium">CIDR</th>
                <th className="px-4 py-2.5 font-medium">Site</th>
                <th className="px-4 py-2.5 font-medium">VLAN</th>
                <th className="px-4 py-2.5 font-medium">Gateway</th>
                <th className="px-4 py-2.5 font-medium">Utilization</th>
                <th className="px-4 py-2.5 font-medium">Next Free</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {filtered.map((s) => (
                <tr key={s.id} className="hover:bg-[var(--surface-2)]/40">
                  <td className="px-4 py-2.5 font-mono font-medium">
                    <Link to={`/subnets/${s.id}`} className="text-indigo-400 hover:underline">
                      {s.cidr}
                    </Link>
                    {s.description && <div className="font-sans text-[11px] text-[var(--fg-muted)]">{s.description}</div>}
                  </td>
                  <td className="px-4 py-2.5">{s.site_name}</td>
                  <td className="px-4 py-2.5">
                    {s.vlan_tag ? (
                      <span
                        className="inline-flex px-1.5 py-0.5 rounded text-[10px] font-medium text-white"
                        style={{ backgroundColor: s.vlan_color || '#6366f1' }}
                      >
                        {s.vlan_tag} · {s.vlan_name}
                      </span>
                    ) : (
                      <span className="text-[var(--fg-muted)]">—</span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 font-mono">{s.gateway_ip || '—'}</td>
                  <td className="px-4 py-2.5 font-mono">
                    {s.allocated_count}/{s.total_usable} ({s.utilization_pct}%)
                  </td>
                  <td className="px-4 py-2.5 font-mono text-emerald-400">{s.next_available_ip || 'Full'}</td>
                  <td className="px-4 py-2.5">
                    <Badge label={s.status} tone={s.status} />
                  </td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">
                    <Link
                      to={`/subnets/${s.id}`}
                      className="inline-flex p-1.5 rounded hover:bg-[var(--surface-2)] text-indigo-400"
                      title="Open IP Grid"
                    >
                      <Grid3X3 className="w-3.5 h-3.5" />
                    </Link>
                    <button
                      onClick={() => handleDelete(s.id)}
                      className="inline-flex p-1.5 rounded hover:bg-rose-500/15 text-[var(--fg-muted)] hover:text-rose-400"
                      title="Delete"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title="Add Subnet">
        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          {error && <div className="p-2.5 rounded-lg bg-rose-500/15 text-rose-400 border border-rose-500/30">{error}</div>}
          <div className="grid grid-cols-2 gap-3">
            <label className="block col-span-2">
              <span className="text-[var(--fg-muted)]">CIDR *</span>
              <input required value={cidr} onChange={(e) => setCidr(e.target.value)} placeholder="10.10.50.0/24" className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-mono" />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Site *</span>
              <select required value={siteId} onChange={(e) => setSiteId(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]">
                {sites.map((st) => <option key={st.id} value={st.id}>{st.name}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">VLAN</span>
              <select value={vlanId} onChange={(e) => setVlanId(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]">
                <option value="">None</option>
                {vlans.map((v) => <option key={v.id} value={v.id}>VLAN {v.vlan_id} · {v.name}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Gateway IP</span>
              <input value={gatewayIp} onChange={(e) => setGatewayIp(e.target.value)} placeholder="10.10.50.1" className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-mono" />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Status</span>
              <select value={status} onChange={(e) => setStatus(e.target.value as SubnetStatus)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]">
                <option value="active">active</option>
                <option value="reserved">reserved</option>
                <option value="planned">planned</option>
              </select>
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">DHCP Start</span>
              <input value={dhcpStart} onChange={(e) => setDhcpStart(e.target.value)} placeholder="10.10.50.100" className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-mono" />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">DHCP End</span>
              <input value={dhcpEnd} onChange={(e) => setDhcpEnd(e.target.value)} placeholder="10.10.50.200" className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-mono" />
            </label>
            <label className="block col-span-2">
              <span className="text-[var(--fg-muted)]">Description</span>
              <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Guest Wi-Fi network" className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setOpen(false)} className="px-3 py-1.5 rounded-lg border hover:bg-[var(--surface-2)]">Cancel</button>
            <button type="submit" className="px-3 py-1.5 rounded-lg bg-indigo-500 text-white hover:bg-indigo-600">Create Subnet</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
