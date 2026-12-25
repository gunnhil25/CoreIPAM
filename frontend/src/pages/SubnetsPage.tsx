import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Trash2, Grid3X3, Pencil } from 'lucide-react';
import { api } from '../api/client';
import { Site, Subnet, SubnetStatus, VLAN } from '../types';
import { Badge } from '../components/Badge';
import { Modal } from '../components/Modal';
import { EmptyState } from '../components/EmptyState';
import { getContrastTextColor } from '../utils/color';
import {
  CustomFieldEntry,
  CustomFieldsBadges,
  CustomFieldsEditor,
  entriesToRecord,
  recordToEntries,
} from '../components/CustomFieldsEditor';

export const SubnetsPage: React.FC = () => {
  const [subnets, setSubnets] = useState<Subnet[]>([]);
  const [sites, setSites] = useState<Site[]>([]);
  const [vlans, setVlans] = useState<VLAN[]>([]);
  const [search, setSearch] = useState('');
  const [ipVerFilter, setIpVerFilter] = useState<'all' | '4' | '6'>('all');
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Subnet | null>(null);
  const [error, setError] = useState('');

  const [cidr, setCidr] = useState('');
  const [siteId, setSiteId] = useState('');
  const [vlanId, setVlanId] = useState('');
  const [gatewayIp, setGatewayIp] = useState('');
  const [dhcpStart, setDhcpStart] = useState('');
  const [dhcpEnd, setDhcpEnd] = useState('');
  const [status, setStatus] = useState<SubnetStatus>('active');
  const [description, setDescription] = useState('');
  const [customFields, setCustomFields] = useState<CustomFieldEntry[]>([]);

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

  const openCreate = () => {
    setError('');
    setEditing(null);
    setCidr('');
    setSiteId(sites[0] ? String(sites[0].id) : '');
    setVlanId('');
    setGatewayIp('');
    setDhcpStart('');
    setDhcpEnd('');
    setStatus('active');
    setDescription('');
    setCustomFields([]);
    setOpen(true);
  };

  const openEdit = (s: Subnet) => {
    setError('');
    setEditing(s);
    setCidr(s.cidr);
    setSiteId(String(s.site_id));
    setVlanId(s.vlan_id ? String(s.vlan_id) : '');
    setGatewayIp(s.gateway_ip || '');
    setDhcpStart(s.dhcp_start || '');
    setDhcpEnd(s.dhcp_end || '');
    setStatus(s.status);
    setDescription(s.description || '');
    setCustomFields(recordToEntries(s.custom_fields));
    setOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const payload = {
        cidr,
        site_id: Number(siteId),
        vlan_id: vlanId ? Number(vlanId) : null,
        gateway_ip: gatewayIp || null,
        dhcp_start: dhcpStart || null,
        dhcp_end: dhcpEnd || null,
        status,
        description: description || null,
        custom_fields: entriesToRecord(customFields),
      };
      if (editing) {
        await api.put(`/subnets/${editing.id}`, payload);
      } else {
        await api.post('/subnets', payload);
      }
      setOpen(false);
      setEditing(null);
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

  const filtered = subnets.filter((s) => {
    if (ipVerFilter !== 'all' && String(s.ip_version) !== ipVerFilter) return false;
    return (
      s.cidr.toLowerCase().includes(search.toLowerCase()) ||
      (s.description || '').toLowerCase().includes(search.toLowerCase()) ||
      (s.site_name || '').toLowerCase().includes(search.toLowerCase())
    );
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Subnets</h1>
          <p className="text-xs text-[var(--fg-muted)]">Dual-stack IPv4 &amp; IPv6 prefixes — click any subnet to inspect or allocate IPs</p>
        </div>
        <button
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white text-xs font-medium"
        >
          <Plus className="w-3.5 h-3.5" /> Add Subnet
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filter subnets..."
          className="w-full sm:w-72 px-3 py-2 rounded-lg border bg-[var(--surface)] text-xs outline-none focus:border-indigo-500"
        />
        <div className="inline-flex rounded-lg border bg-[var(--surface)] p-0.5 text-xs">
          {(['all', '4', '6'] as const).map((v) => (
            <button
              key={v}
              onClick={() => setIpVerFilter(v)}
              className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                ipVerFilter === v ? 'bg-indigo-500 text-white' : 'text-[var(--fg-muted)] hover:text-[var(--fg)]'
              }`}
            >
              {v === 'all' ? 'All' : `IPv${v}`}
            </button>
          ))}
        </div>
      </div>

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
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`text-[10px] font-sans font-semibold px-1.5 py-0.5 rounded ${
                          s.ip_version === 6
                            ? 'bg-teal-500/20 text-teal-300 border border-teal-500/30'
                            : 'bg-indigo-500/15 text-indigo-300 border border-indigo-500/30'
                        }`}
                      >
                        v{s.ip_version}
                      </span>
                      <Link to={`/subnets/${s.id}`} className="text-indigo-400 hover:underline">
                        {s.cidr}
                      </Link>
                    </div>
                    {s.description && <div className="font-sans text-[11px] text-[var(--fg-muted)] mt-0.5">{s.description}</div>}
                    <div className="font-sans"><CustomFieldsBadges fields={s.custom_fields} /></div>
                  </td>
                  <td className="px-4 py-2.5">{s.site_name}</td>
                  <td className="px-4 py-2.5">
                    {s.vlan_tag ? (
                      <span
                        className="inline-flex px-1.5 py-0.5 rounded text-[10px] font-semibold"
                        style={{
                          backgroundColor: s.vlan_color || '#6366f1',
                          color: getContrastTextColor(s.vlan_color || '#6366f1'),
                        }}
                      >
                        {s.vlan_tag} · {s.vlan_name}
                      </span>
                    ) : (
                      <span className="text-[var(--fg-muted)]">—</span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 font-mono">{s.gateway_ip || '—'}</td>
                  <td className="px-4 py-2.5 font-mono">
                    {s.allocated_count}/{s.total_usable_display}
                    {s.supports_grid ? ` (${s.utilization_pct}%)` : ''}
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
                      onClick={() => openEdit(s)}
                      className="inline-flex p-1.5 rounded hover:bg-[var(--surface-2)] text-[var(--fg-muted)] hover:text-[var(--fg)]"
                      title="Edit Subnet"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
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

      <Modal open={open} onClose={() => { setOpen(false); setEditing(null); }} title={editing ? `Edit ${editing.cidr}` : 'Add Subnet'}>
        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          {error && <div className="p-2.5 rounded-lg bg-rose-500/15 text-rose-400 border border-rose-500/30">{error}</div>}
          <div className="grid grid-cols-2 gap-3">
            <label className="block col-span-2">
              <span className="text-[var(--fg-muted)]">CIDR (IPv4 or IPv6) *</span>
              <input required value={cidr} onChange={(e) => setCidr(e.target.value)} placeholder="10.10.50.0/24 or 2001:db8:10::/64" className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-mono" />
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
          <CustomFieldsEditor entries={customFields} onChange={setCustomFields} />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => { setOpen(false); setEditing(null); }} className="px-3 py-1.5 rounded-lg border hover:bg-[var(--surface-2)]">Cancel</button>
            <button type="submit" className="px-3 py-1.5 rounded-lg bg-indigo-500 text-white hover:bg-indigo-600">{editing ? 'Save Changes' : 'Create Subnet'}</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
