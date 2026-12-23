import React, { useEffect, useState } from 'react';
import { ExternalLink, Pencil, Plus, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import { Device, IPAddress, IPStatus, Subnet } from '../types';
import { Badge } from '../components/Badge';
import { Modal } from '../components/Modal';
import { EmptyState } from '../components/EmptyState';
import {
  CustomFieldEntry,
  CustomFieldsBadges,
  CustomFieldsEditor,
  entriesToRecord,
  recordToEntries,
} from '../components/CustomFieldsEditor';

function shortUrlLabel(url: string): string {
  return url.replace(/^https?:\/\//i, '').replace(/\/$/, '');
}

export const IPAddressesPage: React.FC = () => {
  const [ips, setIps] = useState<IPAddress[]>([]);
  const [subnets, setSubnets] = useState<Subnet[]>([]);
  const [devices, setDevices] = useState<Device[]>([]);
  const [search, setSearch] = useState('');
  const [ipVerFilter, setIpVerFilter] = useState<'all' | '4' | '6'>('all');
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<IPAddress | null>(null);
  const [error, setError] = useState('');

  const [ipAddress, setIpAddress] = useState('');
  const [subnetId, setSubnetId] = useState('');
  const [status, setStatus] = useState<IPStatus>('static');
  const [hostname, setHostname] = useState('');
  const [mac, setMac] = useState('');
  const [deviceId, setDeviceId] = useState('');
  const [iface, setIface] = useState('');
  const [accessUrl, setAccessUrl] = useState('');
  const [description, setDescription] = useState('');
  const [customFields, setCustomFields] = useState<CustomFieldEntry[]>([]);

  const load = async () => {
    const [i, s, d] = await Promise.all([
      api.get<IPAddress[]>('/ips'),
      api.get<Subnet[]>('/subnets'),
      api.get<Device[]>('/devices'),
    ]);
    setIps(i);
    setSubnets(s);
    setDevices(d);
    if (!subnetId && s.length > 0) setSubnetId(String(s[0].id));
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const openCreate = () => {
    setError('');
    setEditing(null);
    setIpAddress('');
    setSubnetId(subnets[0] ? String(subnets[0].id) : '');
    setStatus('static');
    setHostname('');
    setMac('');
    setDeviceId('');
    setIface('');
    setAccessUrl('');
    setDescription('');
    setCustomFields([]);
    setOpen(true);
  };

  const openEdit = (ip: IPAddress) => {
    setError('');
    setEditing(ip);
    setIpAddress(ip.ip_address);
    setSubnetId(String(ip.subnet_id));
    setStatus(ip.status);
    setHostname(ip.hostname || '');
    setMac(ip.mac_address || '');
    setDeviceId(ip.device_id ? String(ip.device_id) : '');
    setIface(ip.interface_name || '');
    setAccessUrl(ip.access_url || '');
    setDescription(ip.description || '');
    setCustomFields(recordToEntries(ip.custom_fields));
    setOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const payload = {
        ip_address: ipAddress,
        subnet_id: Number(subnetId),
        status,
        hostname: hostname || null,
        mac_address: mac || null,
        device_id: deviceId ? Number(deviceId) : null,
        interface_name: iface || null,
        access_url: accessUrl || null,
        description: description || null,
        custom_fields: entriesToRecord(customFields),
      };
      if (editing) {
        await api.put(`/ips/${editing.id}`, payload);
      } else {
        await api.post('/ips', payload);
      }
      setOpen(false);
      setEditing(null);
      await load();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleDelete = async (id: number) => {
    await api.del(`/ips/${id}`);
    await load();
  };

  const filtered = ips.filter((ip) => {
    if (ipVerFilter !== 'all' && String(ip.ip_version) !== ipVerFilter) return false;
    return (
      ip.ip_address.toLowerCase().includes(search.toLowerCase()) ||
      (ip.hostname || '').toLowerCase().includes(search.toLowerCase()) ||
      (ip.mac_address || '').toLowerCase().includes(search.toLowerCase()) ||
      (ip.device_name || '').toLowerCase().includes(search.toLowerCase()) ||
      (ip.access_url || '').toLowerCase().includes(search.toLowerCase())
    );
  });

  const selectedSubnetObj = subnets.find((s) => String(s.id) === subnetId);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">IP Addresses</h1>
          <p className="text-xs text-[var(--fg-muted)]">Numerically sorted dual-stack IPv4 &amp; IPv6 allocations with direct WebGUI access links</p>
        </div>
        <button
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white text-xs font-medium"
        >
          <Plus className="w-3.5 h-3.5" /> Allocate IP
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filter by IP, hostname, MAC, device, URL..."
          className="w-full sm:w-80 px-3 py-2 rounded-lg border bg-[var(--surface)] text-xs outline-none focus:border-indigo-500"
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
        <EmptyState title="No IP addresses" description="Allocate an IP address inside a subnet." />
      ) : (
        <div className="rounded-xl border bg-[var(--surface)] overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b bg-[var(--surface-2)]/60 text-[var(--fg-muted)]">
              <tr>
                <th className="px-4 py-2.5 font-medium">IP Address</th>
                <th className="px-4 py-2.5 font-medium">Subnet</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 font-medium">Hostname</th>
                <th className="px-4 py-2.5 font-medium">Device</th>
                <th className="px-4 py-2.5 font-medium">Access Link</th>
                <th className="px-4 py-2.5 font-medium">MAC</th>
                <th className="px-4 py-2.5 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {filtered.map((ip) => (
                <tr key={ip.id} className="hover:bg-[var(--surface-2)]/40">
                  <td className="px-4 py-2.5 font-mono font-medium">
                    <span
                      className={`mr-1.5 text-[10px] font-sans font-semibold px-1.5 py-0.5 rounded ${
                        ip.ip_version === 6
                          ? 'bg-teal-500/20 text-teal-300 border border-teal-500/30'
                          : 'bg-indigo-500/15 text-indigo-300 border border-indigo-500/30'
                      }`}
                    >
                      v{ip.ip_version}
                    </span>
                    {ip.ip_address}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-[var(--fg-muted)]">{ip.subnet_cidr}</td>
                  <td className="px-4 py-2.5"><Badge label={ip.status} tone={ip.status} /></td>
                  <td className="px-4 py-2.5 font-mono">
                    <div>{ip.hostname || '—'}</div>
                    <div className="font-sans"><CustomFieldsBadges fields={ip.custom_fields} /></div>
                  </td>
                  <td className="px-4 py-2.5">{ip.device_name || '—'}</td>
                  <td className="px-4 py-2.5">
                    {ip.access_url ? (
                      <a
                        href={ip.access_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-indigo-500/30 bg-indigo-500/10 text-indigo-400 hover:bg-indigo-500/20 font-mono text-[11px] max-w-[200px]"
                        title={ip.access_url}
                      >
                        <ExternalLink className="w-3 h-3 shrink-0" />
                        <span className="truncate">{shortUrlLabel(ip.access_url)}</span>
                      </a>
                    ) : (
                      <span className="text-[var(--fg-muted)]">—</span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-[var(--fg-muted)]">{ip.mac_address || '—'}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">
                    <button onClick={() => openEdit(ip)} className="inline-flex p-1.5 rounded hover:bg-[var(--surface-2)] text-[var(--fg-muted)] hover:text-[var(--fg)]" title="Edit IP">
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button onClick={() => handleDelete(ip.id)} className="inline-flex p-1.5 rounded hover:bg-rose-500/15 text-[var(--fg-muted)] hover:text-rose-400" title="Release IP">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={open} onClose={() => { setOpen(false); setEditing(null); }} title={editing ? `Edit ${editing.ip_address}` : 'Allocate IP Address'}>
        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          {error && <div className="p-2.5 rounded-lg bg-rose-500/15 text-rose-400 border border-rose-500/30">{error}</div>}
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-[var(--fg-muted)]">Subnet *</span>
              <select required value={subnetId} onChange={(e) => setSubnetId(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-mono">
                {subnets.map((s) => <option key={s.id} value={s.id}>{s.cidr}</option>)}
              </select>
            </label>
            <label className="block">
              <div className="flex items-center justify-between">
                <span className="text-[var(--fg-muted)]">IP Address *</span>
                {selectedSubnetObj?.next_available_ip && !editing && (
                  <button
                    type="button"
                    onClick={() => setIpAddress(selectedSubnetObj.next_available_ip || '')}
                    className="text-[10px] text-indigo-400 hover:underline"
                  >
                    Use next free
                  </button>
                )}
              </div>
              <input required value={ipAddress} onChange={(e) => setIpAddress(e.target.value)} placeholder={selectedSubnetObj?.next_available_ip || '10.10.10.25 or 2001:db8::10'} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-mono" />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Status</span>
              <select value={status} onChange={(e) => setStatus(e.target.value as IPStatus)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]">
                <option value="static">static</option>
                <option value="dhcp">dhcp</option>
                <option value="reserved">reserved</option>
                <option value="deprecated">deprecated</option>
              </select>
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Device</span>
              <select value={deviceId} onChange={(e) => setDeviceId(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]">
                <option value="">None</option>
                {devices.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </label>
            <label className="block col-span-2">
              <span className="text-[var(--fg-muted)]">Access URL (WebGUI)</span>
              <input value={accessUrl} onChange={(e) => setAccessUrl(e.target.value)} placeholder="https://10.10.30.10:8006 or 10.10.30.12/admin" className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-mono" />
            </label>
            <label className="block col-span-2">
              <span className="text-[var(--fg-muted)]">Hostname</span>
              <input value={hostname} onChange={(e) => setHostname(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-mono" />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">MAC</span>
              <input value={mac} onChange={(e) => setMac(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-mono" />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Interface</span>
              <input value={iface} onChange={(e) => setIface(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-mono" />
            </label>
            <label className="block col-span-2">
              <span className="text-[var(--fg-muted)]">Description</span>
              <input value={description} onChange={(e) => setDescription(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
            </label>
          </div>
          <CustomFieldsEditor entries={customFields} onChange={setCustomFields} />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => { setOpen(false); setEditing(null); }} className="px-3 py-1.5 rounded-lg border hover:bg-[var(--surface-2)]">Cancel</button>
            <button type="submit" className="px-3 py-1.5 rounded-lg bg-indigo-500 text-white hover:bg-indigo-600">{editing ? 'Save Changes' : 'Allocate'}</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
