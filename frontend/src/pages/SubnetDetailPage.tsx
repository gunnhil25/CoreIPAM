import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ChevronLeft, ChevronRight, ExternalLink, Pencil, Plus, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import { Device, IPStatus, SubnetGridResponse, SubnetGridSlot } from '../types';
import { Modal } from '../components/Modal';
import { Badge } from '../components/Badge';
import { EmptyState } from '../components/EmptyState';

const SLOT_STYLE: Record<SubnetGridSlot['status'], string> = {
  free: 'bg-[var(--surface-2)] text-[var(--fg-muted)] hover:border-emerald-400 hover:text-emerald-400',
  static: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40',
  dhcp: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
  dhcp_pool: 'bg-sky-500/8 text-sky-400/70 border-sky-500/25 hover:border-sky-400',
  reserved: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
  deprecated: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
  gateway: 'bg-emerald-500/25 text-emerald-300 border-emerald-500/50',
  network: 'bg-slate-500/15 text-[var(--fg-muted)] border-dashed opacity-60 cursor-not-allowed',
  broadcast: 'bg-slate-500/15 text-[var(--fg-muted)] border-dashed opacity-60 cursor-not-allowed',
};

function shortSlotLabel(ip: string, ipVersion: 4 | 6): string {
  if (ipVersion === 4) {
    return `.${ip.split('.').pop()}`;
  }
  const lastSegment = ip.split(':').pop() || '0';
  return `:${lastSegment}`;
}

export const SubnetDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const [page, setPage] = useState(0);
  const [grid, setGrid] = useState<SubnetGridResponse | null>(null);
  const [devices, setDevices] = useState<Device[]>([]);
  const [selected, setSelected] = useState<SubnetGridSlot | null>(null);
  const [customIpMode, setCustomIpMode] = useState(false);
  const [ipInput, setIpInput] = useState('');
  const [error, setError] = useState('');

  const [status, setStatus] = useState<IPStatus>('static');
  const [hostname, setHostname] = useState('');
  const [mac, setMac] = useState('');
  const [deviceId, setDeviceId] = useState('');
  const [iface, setIface] = useState('');
  const [accessUrl, setAccessUrl] = useState('');
  const [description, setDescription] = useState('');

  const load = async (p = page) => {
    const [g, d] = await Promise.all([
      api.get<SubnetGridResponse>(`/subnets/${id}/grid?page=${p}`),
      api.get<Device[]>('/devices'),
    ]);
    setGrid(g);
    setDevices(d);
  };

  useEffect(() => {
    load(page).catch(() => {});
  }, [id, page]);

  const openSlot = (slot: SubnetGridSlot) => {
    if (slot.status === 'network' || slot.status === 'broadcast') return;
    setError('');
    setCustomIpMode(false);
    setSelected(slot);
    setIpInput(slot.ip);
    setStatus(
      slot.status === 'static' || slot.status === 'dhcp' || slot.status === 'reserved' || slot.status === 'deprecated'
        ? slot.status
        : 'static'
    );
    setHostname(slot.hostname || '');
    setMac(slot.mac_address || '');
    setDeviceId(slot.device_id ? String(slot.device_id) : '');
    setIface(slot.interface_name || '');
    setAccessUrl(slot.access_url || '');
    setDescription(slot.description || '');
  };

  const openQuickAllocate = () => {
    if (!grid) return;
    setError('');
    setCustomIpMode(true);
    const suggested = grid.subnet.next_available_ip || '';
    setSelected({ ip: suggested, status: 'free' });
    setIpInput(suggested);
    setStatus('static');
    setHostname('');
    setMac('');
    setDeviceId('');
    setIface('');
    setAccessUrl('');
    setDescription('');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !grid) return;
    setError('');
    try {
      const payload = {
        ip_address: customIpMode ? ipInput : selected.ip,
        subnet_id: grid.subnet.id,
        status,
        hostname: hostname || null,
        mac_address: mac || null,
        device_id: deviceId ? Number(deviceId) : null,
        interface_name: iface || null,
        access_url: accessUrl || null,
        description: description || null,
      };
      if (selected.ip_record_id) {
        await api.put(`/ips/${selected.ip_record_id}`, payload);
      } else {
        await api.post('/ips', payload);
      }
      setSelected(null);
      await load();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleRelease = async (recordId?: number | null) => {
    const targetId = recordId ?? selected?.ip_record_id;
    if (!targetId) return;
    await api.del(`/ips/${targetId}`);
    setSelected(null);
    await load();
  };

  if (!grid) return <div className="text-sm text-[var(--fg-muted)]">Loading subnet...</div>;

  const isV6 = grid.subnet.ip_version === 6;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link to="/subnets" className="inline-flex items-center gap-1 text-xs text-[var(--fg-muted)] hover:text-[var(--fg)] mb-1">
            <ArrowLeft className="w-3 h-3" /> Back to Subnets
          </Link>
          <div className="flex items-center gap-2">
            <span
              className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                isV6
                  ? 'bg-teal-500/20 text-teal-300 border border-teal-500/30'
                  : 'bg-indigo-500/15 text-indigo-300 border border-indigo-500/30'
              }`}
            >
              IPv{grid.subnet.ip_version}
            </span>
            <h1 className="text-xl font-semibold font-mono">{grid.subnet.cidr}</h1>
          </div>
          <p className="text-xs text-[var(--fg-muted)] mt-0.5">
            {grid.subnet.description || grid.subnet.site_name} · {grid.subnet.allocated_count}/{grid.subnet.total_usable_display} used
            {grid.supports_grid ? ` (${grid.subnet.utilization_pct}%)` : ''}
            {grid.subnet.next_available_ip && ` · Next free: ${grid.subnet.next_available_ip}`}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {!grid.supports_grid && (
            <button
              onClick={openQuickAllocate}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white text-xs font-medium"
            >
              <Plus className="w-3.5 h-3.5" /> Allocate IPv6
            </button>
          )}
          {grid.supports_grid && grid.total_pages > 1 && (
            <div className="flex items-center gap-2 text-xs">
              <button disabled={page === 0} onClick={() => setPage((p) => p - 1)} className="p-1.5 rounded border disabled:opacity-40">
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="font-mono">{grid.page_cidr} ({page + 1}/{grid.total_pages})</span>
              <button disabled={page + 1 >= grid.total_pages} onClick={() => setPage((p) => p + 1)} className="p-1.5 rounded border disabled:opacity-40">
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </div>

      {grid.supports_grid ? (
        <>
          <div className="flex flex-wrap gap-3 text-[11px] text-[var(--fg-muted)]">
            {[
              ['Free', 'bg-[var(--surface-2)]'],
              ['Static', 'bg-indigo-500/40'],
              ['DHCP Lease', 'bg-sky-500/40'],
              ['DHCP Pool', 'bg-sky-500/15'],
              ['Reserved', 'bg-amber-500/40'],
              ['Gateway', 'bg-emerald-500/40'],
              ['Deprecated', 'bg-rose-500/40'],
            ].map(([label, cls]) => (
              <div key={label} className="inline-flex items-center gap-1.5">
                <span className={`w-3 h-3 rounded-sm border ${cls}`} />
                {label}
              </div>
            ))}
          </div>

          <div className="rounded-xl border bg-[var(--surface)] p-4">
            <div className="grid grid-cols-4 sm:grid-cols-8 md:grid-cols-16 gap-1.5">
              {grid.slots.map((slot) => (
                <button
                  key={slot.ip}
                  onClick={() => openSlot(slot)}
                  title={`${slot.ip} (${slot.status})${slot.hostname ? ` — ${slot.hostname}` : ''}${slot.device_name ? ` [${slot.device_name}]` : ''}${slot.access_url ? ` · ${slot.access_url}` : ''}`}
                  className={`relative h-9 rounded border text-[11px] font-mono transition-colors flex flex-col items-center justify-center leading-tight ${SLOT_STYLE[slot.status]}`}
                >
                  <span>{shortSlotLabel(slot.ip, grid.subnet.ip_version)}</span>
                  {slot.access_url && (
                    <span className="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full bg-indigo-400" title="Has WebGUI link" />
                  )}
                </button>
              ))}
            </div>
          </div>
        </>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="rounded-xl border bg-[var(--surface)] p-3.5">
              <div className="text-[var(--fg-muted)]">Gateway</div>
              <div className="font-mono font-medium mt-1 text-emerald-400">{grid.subnet.gateway_ip || '—'}</div>
            </div>
            <div className="rounded-xl border bg-[var(--surface)] p-3.5">
              <div className="text-[var(--fg-muted)]">DHCPv6 / SLAAC Pool</div>
              <div className="font-mono font-medium mt-1 text-sky-400 truncate">
                {grid.subnet.dhcp_start && grid.subnet.dhcp_end
                  ? `${grid.subnet.dhcp_start} – ${grid.subnet.dhcp_end}`
                  : 'Not configured'}
              </div>
            </div>
            <div className="rounded-xl border bg-[var(--surface)] p-3.5">
              <div className="text-[var(--fg-muted)]">Next Available IPv6</div>
              <div className="font-mono font-medium mt-1 text-indigo-400 truncate">{grid.subnet.next_available_ip || '—'}</div>
            </div>
          </div>

          {grid.allocated_ips.length === 0 ? (
            <EmptyState
              title="No IPv6 addresses allocated yet"
              description={`Large IPv6 prefixes (/${grid.subnet.prefix_len}) use a sparse allocation list instead of a 256-slot grid. Click Allocate IPv6 to add an address.`}
            />
          ) : (
            <div className="rounded-xl border bg-[var(--surface)] overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b bg-[var(--surface-2)]/60 text-[var(--fg-muted)]">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">IPv6 Address</th>
                    <th className="px-4 py-2.5 font-medium">Status</th>
                    <th className="px-4 py-2.5 font-medium">Hostname</th>
                    <th className="px-4 py-2.5 font-medium">Device</th>
                    <th className="px-4 py-2.5 font-medium">Interface</th>
                    <th className="px-4 py-2.5 font-medium">Access Link</th>
                    <th className="px-4 py-2.5 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {grid.allocated_ips.map((slot) => (
                    <tr key={slot.ip} className="hover:bg-[var(--surface-2)]/40">
                      <td className="px-4 py-2.5 font-mono font-medium">{slot.ip}</td>
                      <td className="px-4 py-2.5"><Badge label={slot.status} tone={slot.status} /></td>
                      <td className="px-4 py-2.5 font-mono">{slot.hostname || '—'}</td>
                      <td className="px-4 py-2.5">{slot.device_name || '—'}</td>
                      <td className="px-4 py-2.5 font-mono text-[var(--fg-muted)]">{slot.interface_name || '—'}</td>
                      <td className="px-4 py-2.5">
                        {slot.access_url ? (
                          <a
                            href={slot.access_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-indigo-400 hover:underline font-mono"
                          >
                            Open <ExternalLink className="w-3 h-3" />
                          </a>
                        ) : (
                          <span className="text-[var(--fg-muted)]">—</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <button onClick={() => openSlot(slot)} className="inline-flex p-1.5 rounded hover:bg-[var(--surface-2)] text-[var(--fg-muted)] hover:text-[var(--fg)]" title="Edit">
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button onClick={() => handleRelease(slot.ip_record_id)} className="inline-flex p-1.5 rounded hover:bg-rose-500/15 text-[var(--fg-muted)] hover:text-rose-400" title="Release">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <Modal open={!!selected} onClose={() => setSelected(null)} title={selected?.ip_record_id ? `Edit ${selected.ip}` : `Allocate ${customIpMode ? 'IP' : selected?.ip}`}>
        <form onSubmit={handleSave} className="space-y-3 text-xs">
          {error && <div className="p-2.5 rounded-lg bg-rose-500/15 text-rose-400 border border-rose-500/30">{error}</div>}
          <div className="grid grid-cols-2 gap-3">
            {customIpMode && (
              <label className="block col-span-2">
                <span className="text-[var(--fg-muted)]">IP Address *</span>
                <input required value={ipInput} onChange={(e) => setIpInput(e.target.value)} placeholder={grid.subnet.next_available_ip || '2001:db8:10::10'} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-mono" />
              </label>
            )}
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
                <option value="">Unassigned</option>
                {devices.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </label>
            <label className="block col-span-2">
              <span className="text-[var(--fg-muted)]">Access URL (WebGUI)</span>
              <input value={accessUrl} onChange={(e) => setAccessUrl(e.target.value)} placeholder="https://10.10.30.10:8006 or https://[2001:db8:10::10]:8006" className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-mono" />
            </label>
            <label className="block col-span-2">
              <span className="text-[var(--fg-muted)]">Hostname / DNS</span>
              <input value={hostname} onChange={(e) => setHostname(e.target.value)} placeholder="host.home.lan" className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-mono" />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">MAC Address</span>
              <input value={mac} onChange={(e) => setMac(e.target.value)} placeholder="aa:bb:cc:dd:ee:ff" className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-mono" />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Interface</span>
              <input value={iface} onChange={(e) => setIface(e.target.value)} placeholder="eth0" className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-mono" />
            </label>
            <label className="block col-span-2">
              <span className="text-[var(--fg-muted)]">Description</span>
              <input value={description} onChange={(e) => setDescription(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
            </label>
          </div>
          <div className="flex items-center justify-between pt-2">
            <div className="flex items-center gap-2">
              {selected?.access_url && (
                <a
                  href={selected.access_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/10 text-indigo-400 hover:bg-indigo-500/20"
                >
                  Open WebGUI <ExternalLink className="w-3 h-3" />
                </a>
              )}
              {selected?.ip_record_id && (
                <button type="button" onClick={() => handleRelease()} className="px-3 py-1.5 rounded-lg border border-rose-500/40 text-rose-400 hover:bg-rose-500/15">
                  Release IP
                </button>
              )}
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={() => setSelected(null)} className="px-3 py-1.5 rounded-lg border hover:bg-[var(--surface-2)]">Cancel</button>
              <button type="submit" className="px-3 py-1.5 rounded-lg bg-indigo-500 text-white hover:bg-indigo-600">Save</button>
            </div>
          </div>
        </form>
      </Modal>
    </div>
  );
};
