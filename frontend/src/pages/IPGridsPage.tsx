import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ExternalLink,
  Plus,
} from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import {
  Device,
  IPStatus,
  Site,
  Subnet,
  SubnetGridResponse,
  SubnetGridSlot,
  VLAN,
} from '../types';
import { Modal } from '../components/Modal';
import { ConfirmModal } from '../components/ConfirmModal';
import { Badge } from '../components/Badge';
import { EmptyState } from '../components/EmptyState';
import { getContrastTextColor } from '../utils/color';
import { toExternalHref } from '../utils/url';

const SLOT_STYLE: Record<SubnetGridSlot['status'], string> = {
  free: 'bg-[var(--surface-2)] text-[var(--fg-muted)] hover:border-emerald-500 hover:text-emerald-700 dark:hover:text-emerald-300',
  static: 'bg-indigo-500/20 text-indigo-800 dark:text-indigo-200 border-indigo-500/45 font-semibold',
  dhcp: 'bg-sky-500/20 text-sky-800 dark:text-sky-200 border-sky-500/45 font-semibold',
  dhcp_pool: 'bg-sky-500/10 text-sky-700 dark:text-sky-300/80 border-sky-500/30 hover:border-sky-500',
  reserved: 'bg-amber-500/20 text-amber-900 dark:text-amber-200 border-amber-500/45 font-semibold',
  deprecated: 'bg-rose-500/20 text-rose-800 dark:text-rose-200 border-rose-500/45',
  gateway: 'bg-emerald-500/25 text-emerald-900 dark:text-emerald-200 border-emerald-500/50 font-semibold',
  network: 'bg-slate-500/15 text-[var(--fg-muted)] border-dashed opacity-60 cursor-not-allowed',
  broadcast: 'bg-slate-500/15 text-[var(--fg-muted)] border-dashed opacity-60 cursor-not-allowed',
};

type SortKey = 'vlan' | 'cidr' | 'util_desc' | 'util_asc' | 'alloc_desc' | 'site';

function shortSlotLabel(ip: string, ipVersion: 4 | 6): string {
  if (ipVersion === 4) return `.${ip.split('.').pop()}`;
  return `:${ip.split(':').pop() || '0'}`;
}

export const IPGridsPage: React.FC = () => {
  const { user } = useAuth();
  const toast = useToast();
  const canEdit = user?.role === 'admin' || user?.role === 'editor';

  const [subnets, setSubnets] = useState<Subnet[]>([]);
  const [grids, setGrids] = useState<Record<number, SubnetGridResponse>>({});
  const [sites, setSites] = useState<Site[]>([]);
  const [vlans, setVlans] = useState<VLAN[]>([]);
  const [devices, setDevices] = useState<Device[]>([]);
  const [loading, setLoading] = useState(true);
  const [confirmReleaseOpen, setConfirmReleaseOpen] = useState(false);
  const [releaseBusy, setReleaseBusy] = useState(false);

  // Filters & sorting
  const [search, setSearch] = useState('');
  const [siteFilter, setSiteFilter] = useState('');
  const [vlanFilter, setVlanFilter] = useState('');
  const [ipVerFilter, setIpVerFilter] = useState<'all' | '4' | '6'>('all');
  const [statusFilter, setStatusFilter] = useState('');
  const [sortBy, setSortBy] = useState<SortKey>(() => {
    try {
      return (localStorage.getItem('coreipam_grids_sort') as SortKey) || 'vlan';
    } catch {
      return 'vlan';
    }
  });
  const [compact, setCompact] = useState<boolean>(() => {
    try {
      return localStorage.getItem('coreipam_grids_compact') === 'true';
    } catch {
      return false;
    }
  });
  const [collapsed, setCollapsed] = useState<Record<number, boolean>>({});

  useEffect(() => {
    try {
      localStorage.setItem('coreipam_grids_sort', sortBy);
      localStorage.setItem('coreipam_grids_compact', String(compact));
    } catch {
      // ignore storage errors
    }
  }, [sortBy, compact]);

  // Slot allocate/edit modal state
  const [activeSubnet, setActiveSubnet] = useState<Subnet | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<SubnetGridSlot | null>(null);
  const [customIpMode, setCustomIpMode] = useState(false);
  const [ipInput, setIpInput] = useState('');
  const [status, setStatus] = useState<IPStatus>('static');
  const [hostname, setHostname] = useState('');
  const [mac, setMac] = useState('');
  const [deviceId, setDeviceId] = useState('');
  const [iface, setIface] = useState('');
  const [accessUrl, setAccessUrl] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');

  const loadAll = async () => {
    setLoading(true);
    try {
      const [subList, siteList, vlanList, devList] = await Promise.all([
        api.get<Subnet[]>('/subnets'),
        api.get<Site[]>('/sites'),
        api.get<VLAN[]>('/vlans'),
        api.get<Device[]>('/devices'),
      ]);
      setSubnets(subList);
      setSites(siteList);
      setVlans(vlanList);
      setDevices(devList);

      const gridEntries = await Promise.all(
        subList.map(async (s) => {
          const g = await api.get<SubnetGridResponse>(`/subnets/${s.id}/grid?page=0`);
          return [s.id, g] as const;
        })
      );
      const map: Record<number, SubnetGridResponse> = {};
      gridEntries.forEach(([id, g]) => {
        map[id] = g;
      });
      setGrids(map);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll().catch(() => {});
  }, []);

  const reloadSubnetGrid = async (subnetId: number, page = 0) => {
    try {
      const g = await api.get<SubnetGridResponse>(`/subnets/${subnetId}/grid?page=${page}`);
      setGrids((prev) => ({ ...prev, [subnetId]: g }));
      setSubnets((prev) => prev.map((s) => (s.id === subnetId ? g.subnet : s)));
    } catch (err: any) {
      toast.error(err.message || 'Failed to load subnet grid');
    }
  };

  const openSlot = (subnet: Subnet, slot: SubnetGridSlot) => {
    if (slot.status === 'network' || slot.status === 'broadcast') return;
    if (!canEdit && !slot.ip_record_id && slot.status !== 'gateway') return;
    setError('');
    setActiveSubnet(subnet);
    setCustomIpMode(false);
    setSelectedSlot(slot);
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

  const openQuickAllocateV6 = (subnet: Subnet) => {
    setError('');
    setActiveSubnet(subnet);
    setCustomIpMode(true);
    const suggested = subnet.next_available_ip || '';
    setSelectedSlot({ ip: suggested, status: 'free' });
    setIpInput(suggested);
    setStatus('static');
    setHostname('');
    setMac('');
    setDeviceId('');
    setIface('');
    setAccessUrl('');
    setDescription('');
  };

  const handleSaveSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSubnet || !selectedSlot) return;
    setError('');
    try {
      const payload = {
        ip_address: customIpMode ? ipInput : selectedSlot.ip,
        subnet_id: activeSubnet.id,
        status,
        hostname: hostname || null,
        mac_address: mac || null,
        device_id: deviceId ? Number(deviceId) : null,
        interface_name: iface || null,
        access_url: accessUrl || null,
        description: description || null,
      };
      if (selectedSlot.ip_record_id) {
        await api.put(`/ips/${selectedSlot.ip_record_id}`, payload);
        toast.success(`Updated ${payload.ip_address}`);
      } else {
        await api.post('/ips', payload);
        toast.success(`Allocated ${payload.ip_address}`);
      }
      const currentPage = grids[activeSubnet.id]?.page || 0;
      setSelectedSlot(null);
      await reloadSubnetGrid(activeSubnet.id, currentPage);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleReleaseSlot = async () => {
    if (!activeSubnet || !selectedSlot?.ip_record_id) return;
    setReleaseBusy(true);
    try {
      const currentPage = grids[activeSubnet.id]?.page || 0;
      const releasedIp = selectedSlot.ip;
      await api.del(`/ips/${selectedSlot.ip_record_id}`);
      toast.success(`Released ${releasedIp}`);
      setConfirmReleaseOpen(false);
      setSelectedSlot(null);
      await reloadSubnetGrid(activeSubnet.id, currentPage);
    } catch (err: any) {
      toast.error(err.message || 'Failed to release IP');
    } finally {
      setReleaseBusy(false);
    }
  };

  const queryLower = search.trim().toLowerCase();

  const filteredSorted = useMemo(() => {
    const list = subnets.filter((s) => {
      if (siteFilter && String(s.site_id) !== siteFilter) return false;
      if (vlanFilter === 'none' && s.vlan_id != null) return false;
      if (vlanFilter && vlanFilter !== 'none' && String(s.vlan_id) !== vlanFilter) return false;
      if (ipVerFilter !== 'all' && String(s.ip_version) !== ipVerFilter) return false;
      if (statusFilter && s.status !== statusFilter) return false;
      if (!queryLower) return true;

      const metaMatch =
        s.cidr.toLowerCase().includes(queryLower) ||
        (s.description || '').toLowerCase().includes(queryLower) ||
        (s.vlan_name || '').toLowerCase().includes(queryLower) ||
        (s.vlan_tag != null && String(s.vlan_tag).includes(queryLower)) ||
        (s.site_name || '').toLowerCase().includes(queryLower);
      if (metaMatch) return true;

      const g = grids[s.id];
      if (!g) return false;
      return g.allocated_ips.some(
        (ip) =>
          ip.ip.toLowerCase().includes(queryLower) ||
          (ip.hostname || '').toLowerCase().includes(queryLower) ||
          (ip.device_name || '').toLowerCase().includes(queryLower) ||
          (ip.mac_address || '').toLowerCase().includes(queryLower)
      );
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === 'vlan') {
        const av = a.vlan_tag ?? 999999;
        const bv = b.vlan_tag ?? 999999;
        if (av !== bv) return av - bv;
        return a.cidr.localeCompare(b.cidr);
      }
      if (sortBy === 'util_desc') return b.utilization_pct - a.utilization_pct;
      if (sortBy === 'util_asc') return a.utilization_pct - b.utilization_pct;
      if (sortBy === 'alloc_desc') return b.allocated_count - a.allocated_count;
      if (sortBy === 'site') {
        const cmp = (a.site_name || '').localeCompare(b.site_name || '');
        return cmp !== 0 ? cmp : a.cidr.localeCompare(b.cidr);
      }
      return a.cidr.localeCompare(b.cidr);
    });
    return sorted;
  }, [subnets, grids, siteFilter, vlanFilter, ipVerFilter, statusFilter, queryLower, sortBy]);

  const allCollapsed = filteredSorted.length > 0 && filteredSorted.every((s) => collapsed[s.id]);
  const toggleAllCollapsed = () => {
    const next: Record<number, boolean> = {};
    filteredSorted.forEach((s) => {
      next[s.id] = !allCollapsed;
    });
    setCollapsed(next);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">IP Grids</h1>
          <p className="text-xs text-[var(--fg-muted)]">
            All VLAN &amp; subnet IP grids in one view — click any cell to allocate or edit
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <div className="inline-flex rounded-lg border bg-[var(--surface)] p-0.5">
            <button
              onClick={() => setCompact(false)}
              className={`px-2.5 py-1 rounded-md font-medium ${!compact ? 'bg-indigo-500 text-white' : 'text-[var(--fg-muted)]'}`}
            >
              Standard
            </button>
            <button
              onClick={() => setCompact(true)}
              className={`px-2.5 py-1 rounded-md font-medium ${compact ? 'bg-indigo-500 text-white' : 'text-[var(--fg-muted)]'}`}
            >
              Compact
            </button>
          </div>
          {filteredSorted.length > 1 && (
            <button
              onClick={toggleAllCollapsed}
              className="px-2.5 py-1.5 rounded-lg border bg-[var(--surface)] hover:bg-[var(--surface-2)] text-[var(--fg-muted)] hover:text-[var(--fg)]"
            >
              {allCollapsed ? 'Expand All' : 'Collapse All'}
            </button>
          )}
        </div>
      </div>

      {/* Filter & Sort Bar */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search CIDR, VLAN, IP, hostname, device..."
          className="w-full sm:w-64 px-3 py-2 rounded-lg border bg-[var(--surface)] outline-none focus:border-indigo-500"
        />
        <select value={siteFilter} onChange={(e) => setSiteFilter(e.target.value)} className="px-2.5 py-2 rounded-lg border bg-[var(--surface)]">
          <option value="">All sites</option>
          {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <select value={vlanFilter} onChange={(e) => setVlanFilter(e.target.value)} className="px-2.5 py-2 rounded-lg border bg-[var(--surface)]">
          <option value="">All VLANs</option>
          <option value="none">No VLAN</option>
          {vlans.map((v) => <option key={v.id} value={v.id}>VLAN {v.vlan_id} · {v.name}</option>)}
        </select>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="px-2.5 py-2 rounded-lg border bg-[var(--surface)]">
          <option value="">All statuses</option>
          <option value="active">active</option>
          <option value="reserved">reserved</option>
          <option value="planned">planned</option>
        </select>
        <div className="inline-flex rounded-lg border bg-[var(--surface)] p-0.5">
          {(['all', '4', '6'] as const).map((v) => (
            <button
              key={v}
              onClick={() => setIpVerFilter(v)}
              className={`px-2 py-1.5 rounded-md font-medium ${
                ipVerFilter === v ? 'bg-indigo-500 text-white' : 'text-[var(--fg-muted)] hover:text-[var(--fg)]'
              }`}
            >
              {v === 'all' ? 'All' : `IPv${v}`}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1.5 ml-auto">
          <span className="text-[var(--fg-muted)]">Sort:</span>
          <select value={sortBy} onChange={(e) => setSortBy(e.target.value as SortKey)} className="px-2.5 py-2 rounded-lg border bg-[var(--surface)]">
            <option value="vlan">VLAN ID</option>
            <option value="cidr">CIDR</option>
            <option value="util_desc">Utilization (High → Low)</option>
            <option value="util_asc">Utilization (Low → High)</option>
            <option value="alloc_desc">Allocated IPs (High → Low)</option>
            <option value="site">Site (A–Z)</option>
          </select>
        </div>
      </div>

      {/* Color Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--fg-muted)]">
        <div className="flex flex-wrap gap-3">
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
        <span className="font-mono">{filteredSorted.length} subnet{filteredSorted.length === 1 ? '' : 's'}</span>
      </div>

      {loading ? (
        <div className="text-xs text-[var(--fg-muted)] py-8 text-center">Loading subnet IP grids...</div>
      ) : filteredSorted.length === 0 ? (
        <EmptyState title="No matching subnets" description="Adjust your filters or add a subnet on the Subnets page." />
      ) : (
        <div className="space-y-4">
          {filteredSorted.map((sub) => {
            const g = grids[sub.id];
            const isCollapsed = Boolean(collapsed[sub.id]);
            return (
              <section key={sub.id} className="rounded-xl border bg-[var(--surface)] overflow-hidden">
                {/* Subnet Header */}
                <div className="px-4 py-3 border-b bg-[var(--surface-2)]/40 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <button
                      onClick={() => setCollapsed((prev) => ({ ...prev, [sub.id]: !prev[sub.id] }))}
                      className="p-1 rounded hover:bg-[var(--surface-2)] text-[var(--fg-muted)]"
                      title={isCollapsed ? 'Expand grid' : 'Collapse grid'}
                    >
                      {isCollapsed ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
                    </button>
                    <span
                      className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${
                        sub.ip_version === 6
                          ? 'bg-teal-500/15 text-teal-700 dark:text-teal-300 border-teal-500/30'
                          : 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30'
                      }`}
                    >
                      v{sub.ip_version}
                    </span>
                    <Link to={`/subnets/${sub.id}`} className="font-mono text-sm font-semibold text-[var(--accent-fg)] hover:underline">
                      {sub.cidr}
                    </Link>
                    {sub.vlan_tag != null && (
                      <span
                        className="inline-flex px-1.5 py-0.5 rounded text-[10px] font-semibold"
                        style={{
                          backgroundColor: sub.vlan_color || '#6366f1',
                          color: getContrastTextColor(sub.vlan_color || '#6366f1'),
                        }}
                      >
                        VLAN {sub.vlan_tag} · {sub.vlan_name}
                      </span>
                    )}
                    <Badge label={sub.status} tone={sub.status} />
                    {sub.site_name && <span className="text-xs text-[var(--fg-muted)]">{sub.site_name}</span>}
                    {sub.description && <span className="text-xs text-[var(--fg-muted)] truncate">· {sub.description}</span>}
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[var(--fg-muted)]">
                        {sub.allocated_count}/{sub.total_usable_display}
                        {sub.supports_grid ? ` (${sub.utilization_pct}%)` : ''}
                      </span>
                      {sub.supports_grid && (
                        <div className="w-16 h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden hidden sm:block">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${Math.min(100, Math.max(sub.allocated_count > 0 ? 4 : 0, sub.utilization_pct))}%`,
                              backgroundColor: sub.utilization_pct > 85 ? '#f43f5e' : sub.utilization_pct > 60 ? '#f59e0b' : '#6366f1',
                            }}
                          />
                        </div>
                      )}
                    </div>
                    {sub.next_available_ip && (
                      <span className="font-mono text-[11px] text-emerald-700 dark:text-emerald-400 hidden md:inline">
                        Next: {sub.next_available_ip}
                      </span>
                    )}
                    {g && g.supports_grid && g.total_pages > 1 && (
                      <div className="flex items-center gap-1">
                        <button
                          disabled={g.page === 0}
                          onClick={() => reloadSubnetGrid(sub.id, g.page - 1)}
                          className="p-1 rounded border disabled:opacity-40"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" />
                        </button>
                        <span className="font-mono text-[11px]">
                          {g.page + 1}/{g.total_pages}
                        </span>
                        <button
                          disabled={g.page + 1 >= g.total_pages}
                          onClick={() => reloadSubnetGrid(sub.id, g.page + 1)}
                          className="p-1 rounded border disabled:opacity-40"
                        >
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                    {canEdit && g && !g.supports_grid && (
                      <button
                        onClick={() => openQuickAllocateV6(sub)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-indigo-500 hover:bg-indigo-600 text-white text-[11px] font-medium"
                      >
                        <Plus className="w-3 h-3" /> Allocate IPv6
                      </button>
                    )}
                  </div>
                </div>

                {/* Grid Body */}
                {!isCollapsed && g && (
                  <div className="p-3.5">
                    {g.supports_grid ? (
                      <div
                        className={`grid ${
                          compact
                            ? 'grid-cols-8 sm:grid-cols-16 md:grid-cols-32 gap-1'
                            : 'grid-cols-4 sm:grid-cols-8 md:grid-cols-16 gap-1.5'
                        }`}
                      >
                        {g.slots.map((slot) => {
                          const matchesQuery =
                            Boolean(queryLower) &&
                            (slot.ip.toLowerCase().includes(queryLower) ||
                              (slot.hostname || '').toLowerCase().includes(queryLower) ||
                              (slot.device_name || '').toLowerCase().includes(queryLower) ||
                              (slot.mac_address || '').toLowerCase().includes(queryLower));
                          return (
                            <button
                              key={slot.ip}
                              onClick={() => openSlot(sub, slot)}
                              title={`${slot.ip} (${slot.status})${slot.hostname ? ` — ${slot.hostname}` : ''}${slot.device_name ? ` [${slot.device_name}]` : ''}${slot.access_url ? ` · ${slot.access_url}` : ''}`}
                              className={`relative rounded border font-mono transition-colors flex flex-col items-center justify-center leading-tight ${
                                compact ? 'h-6 text-[9px]' : 'h-8 text-[11px]'
                              } ${SLOT_STYLE[slot.status]} ${
                                matchesQuery ? 'ring-2 ring-amber-400 border-amber-400 z-10' : ''
                              }`}
                            >
                              <span>{shortSlotLabel(slot.ip, sub.ip_version)}</span>
                              {slot.access_url && (
                                <span className="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full bg-indigo-400" title="Has WebGUI link" />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    ) : g.allocated_ips.length === 0 ? (
                      <div className="text-xs text-[var(--fg-muted)] py-2">
                        No IPv6 addresses allocated in this /{sub.prefix_len} prefix yet.
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {g.allocated_ips.map((slot) => (
                          <button
                            key={slot.ip}
                            onClick={() => openSlot(sub, slot)}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-mono ${SLOT_STYLE[slot.status]}`}
                            title={slot.hostname || slot.device_name || slot.ip}
                          >
                            <span>{slot.ip}</span>
                            {(slot.device_name || slot.hostname) && (
                              <span className="font-sans text-[10px] opacity-80">
                                ({slot.device_name || slot.hostname})
                              </span>
                            )}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      {/* Quick Allocate / Edit IP Modal */}
      <Modal
        open={!!selectedSlot}
        onClose={() => setSelectedSlot(null)}
        title={
          !canEdit
            ? `IP Details — ${selectedSlot?.ip}`
            : selectedSlot?.ip_record_id
            ? `Edit ${selectedSlot.ip}`
            : `Allocate ${customIpMode ? `in ${activeSubnet?.cidr}` : selectedSlot?.ip}`
        }
      >
        {!canEdit && selectedSlot ? (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div><div className="text-[var(--fg-muted)]">IP Address</div><div className="font-mono font-medium mt-0.5">{selectedSlot.ip}</div></div>
              <div><div className="text-[var(--fg-muted)]">Status</div><div className="mt-0.5"><Badge label={selectedSlot.status} tone={selectedSlot.status} /></div></div>
              <div><div className="text-[var(--fg-muted)]">Hostname</div><div className="font-mono mt-0.5">{selectedSlot.hostname || '—'}</div></div>
              <div><div className="text-[var(--fg-muted)]">Device</div><div className="mt-0.5">{selectedSlot.device_name || '—'}</div></div>
              <div><div className="text-[var(--fg-muted)]">MAC</div><div className="font-mono mt-0.5">{selectedSlot.mac_address || '—'}</div></div>
              <div><div className="text-[var(--fg-muted)]">Interface</div><div className="font-mono mt-0.5">{selectedSlot.interface_name || '—'}</div></div>
            </div>
            {selectedSlot.description && (
              <div><div className="text-[var(--fg-muted)]">Description</div><div className="mt-0.5">{selectedSlot.description}</div></div>
            )}
            <div className="flex items-center justify-between pt-2">
              {toExternalHref(selectedSlot.access_url) ? (
                <a
                  href={toExternalHref(selectedSlot.access_url)!}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/10 text-[var(--accent-fg)] hover:bg-indigo-500/20"
                >
                  Open WebGUI <ExternalLink className="w-3 h-3" />
                </a>
              ) : <span />}
              <button type="button" onClick={() => setSelectedSlot(null)} className="px-3 py-1.5 rounded-lg border hover:bg-[var(--surface-2)]">Close</button>
            </div>
          </div>
        ) : (
        <form onSubmit={handleSaveSlot} className="space-y-3 text-xs">
          {error && <div className="p-2.5 rounded-lg bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30">{error}</div>}
          <div className="grid grid-cols-2 gap-3">
            {customIpMode && (
              <label className="block col-span-2">
                <span className="text-[var(--fg-muted)]">IP Address *</span>
                <input required value={ipInput} onChange={(e) => setIpInput(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-mono" />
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
              <input value={accessUrl} onChange={(e) => setAccessUrl(e.target.value)} placeholder="https://10.10.30.10:8006" className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-mono" />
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
              {toExternalHref(selectedSlot?.access_url) && (
                <a
                  href={toExternalHref(selectedSlot?.access_url)!}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/10 text-[var(--accent-fg)] hover:bg-indigo-500/20"
                >
                  Open WebGUI <ExternalLink className="w-3 h-3" />
                </a>
              )}
              {selectedSlot?.ip_record_id && (
                <button type="button" onClick={() => setConfirmReleaseOpen(true)} className="px-3 py-1.5 rounded-lg border border-rose-500/40 text-rose-600 dark:text-rose-400 hover:bg-rose-500/15">
                  Release IP
                </button>
              )}
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={() => setSelectedSlot(null)} className="px-3 py-1.5 rounded-lg border hover:bg-[var(--surface-2)]">Cancel</button>
              <button type="submit" className="px-3.5 py-1.5 rounded-lg bg-indigo-500 text-white hover:bg-indigo-600 font-medium">Save</button>
            </div>
          </div>
        </form>
        )}
      </Modal>

      <ConfirmModal
        open={confirmReleaseOpen}
        title={selectedSlot ? `Release ${selectedSlot.ip}?` : 'Release IP'}
        description="This IP address allocation will be freed back to the subnet pool."
        confirmLabel="Release IP"
        busy={releaseBusy}
        onConfirm={handleReleaseSlot}
        onClose={() => setConfirmReleaseOpen(false)}
      />
    </div>
  );
};
