import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  Bookmark,
  Cable,
  Cpu,
  Database,
  Globe,
  HardDrive,
  Hash,
  Layers,
  Receipt,
  RefreshCw,
  Server,
  Shield,
  Sparkles,
  Wifi,
} from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useHardwareSettings } from '../context/HardwareSettingsContext';
import { DashboardResponse } from '../types';
import { Badge } from '../components/Badge';
import { getContrastTextColor } from '../utils/color';
import { formatCapacityGb } from '../utils/hardwareCopy';

export const DashboardPage: React.FC = () => {
  const { user } = useAuth();
  const toast = useToast();
  const { formatCurrency, getOptionColor } = useHardwareSettings();
  const isAdmin = user?.role === 'admin';

  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loadError, setLoadError] = useState('');
  const [seeding, setSeeding] = useState(false);

  const load = async () => {
    setLoadError('');
    try {
      const res = await api.get<DashboardResponse>('/dashboard');
      setData(res);
    } catch (err: any) {
      setLoadError(err.message || 'Failed to load dashboard');
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleSeed = async () => {
    setSeeding(true);
    try {
      await api.post('/seed/homelab');
      toast.success('Loaded sample homelab topology and IP space');
      await load();
    } catch (err: any) {
      toast.error(err.message || 'Failed to seed sample data');
    } finally {
      setSeeding(false);
    }
  };

  if (loadError && !data) {
    return (
      <div className="rounded-2xl border bg-[var(--surface)] p-6 text-center space-y-3 card-elevated">
        <p className="text-xs text-rose-600 dark:text-rose-400">{loadError}</p>
        <button
          onClick={load}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border bg-[var(--surface-2)] text-xs font-medium hover:border-indigo-500/40"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Retry
        </button>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="space-y-6">
        <div className="h-7 w-44 rounded-lg bg-[var(--surface-2)] skeleton-pulse" />
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-24 rounded-xl border bg-[var(--surface)] skeleton-pulse" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2 h-72 rounded-xl border bg-[var(--surface)] skeleton-pulse" />
          <div className="h-72 rounded-xl border bg-[var(--surface)] skeleton-pulse" />
        </div>
      </div>
    );
  }

  const kpis = [
    { label: 'Subnets', value: data.total_subnets, icon: Globe, to: '/subnets', color: 'text-indigo-600 dark:text-indigo-400' },
    { label: 'Allocated IPs', value: data.total_ips, icon: Hash, to: '/ips', color: 'text-emerald-600 dark:text-emerald-400' },
    { label: 'Devices', value: data.total_devices, icon: Server, to: '/devices', color: 'text-sky-600 dark:text-sky-400' },
    { label: 'VLANs', value: data.total_vlans, icon: Layers, to: '/vlans', color: 'text-violet-600 dark:text-violet-400' },
    { label: 'Racks', value: data.total_racks, icon: HardDrive, to: '/racks', color: 'text-cyan-600 dark:text-cyan-400' },
    { label: 'Links', value: data.total_links, icon: Cable, to: '/links', color: 'text-teal-600 dark:text-teal-400' },
    { label: 'Wireless', value: data.total_ssids, icon: Wifi, to: '/wireless', color: 'text-fuchsia-600 dark:text-fuchsia-400' },
    { label: 'VPNs', value: data.total_vpns, icon: Shield, to: '/vpns', color: 'text-amber-600 dark:text-amber-400' },
  ];

  const isEmpty = data.total_sites === 0 && data.total_subnets === 0 && data.total_devices === 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Dashboard</h1>
          <p className="text-xs text-[var(--fg-muted)] mt-0.5">
            Overview of your homelab IP space, hardware, and topology
          </p>
        </div>
        {isEmpty && isAdmin && (
          <button
            onClick={handleSeed}
            disabled={seeding}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white text-xs font-medium shadow-sm active:scale-[0.98] transition-all disabled:opacity-50"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {seeding ? 'Seeding...' : 'Load Sample Homelab Data'}
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3 stagger-grid">
        {kpis.map(({ label, value, icon: Icon, to, color }) => (
          <Link
            key={label}
            to={to}
            className="rounded-xl border bg-[var(--surface)] p-3.5 card-interactive"
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] text-[var(--fg-muted)] font-medium truncate">{label}</span>
              <Icon className={`w-4 h-4 shrink-0 ${color}`} />
            </div>
            <div className="text-2xl font-semibold mt-2 tabular-nums tracking-tight">{value}</div>
          </Link>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 rounded-2xl border bg-[var(--surface)] p-5 card-elevated">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold">Subnet Utilization</h2>
            <div className="flex items-center gap-3">
              <Link
                to="/grids"
                className="text-xs text-[var(--fg-muted)] hover:text-[var(--fg)] transition-colors"
              >
                IP Grids
              </Link>
              <Link
                to="/subnets"
                className="text-xs text-[var(--accent-fg)] hover:underline inline-flex items-center gap-1 font-medium"
              >
                View all <ArrowRight className="w-3 h-3" />
              </Link>
            </div>
          </div>
          {data.subnets.length === 0 ? (
            <p className="text-xs text-[var(--fg-muted)] py-8 text-center">No subnets defined yet.</p>
          ) : (
            <div className="space-y-2.5">
              {data.subnets.map((s) => (
                <Link
                  key={s.id}
                  to={`/subnets/${s.id}`}
                  className="block rounded-xl border p-3 hover:border-indigo-500/45 transition-all bg-[var(--surface-2)]/40 hover:bg-[var(--surface-2)]/75"
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`text-[10px] font-semibold px-1.5 py-0.5 rounded shrink-0 border ${
                          s.ip_version === 6
                            ? 'bg-teal-500/15 text-teal-700 dark:text-teal-300 border-teal-500/30'
                            : 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30'
                        }`}
                      >
                        v{s.ip_version}
                      </span>
                      <span className="font-mono text-sm font-medium">{s.cidr}</span>
                      {s.vlan_tag && (
                        <span
                          className="text-[10px] px-1.5 py-0.5 rounded font-semibold shrink-0"
                          style={{
                            backgroundColor: s.vlan_color || '#6366f1',
                            color: getContrastTextColor(s.vlan_color || '#6366f1'),
                          }}
                        >
                          VLAN {s.vlan_tag}
                        </span>
                      )}
                      <span className="text-xs text-[var(--fg-muted)] truncate">{s.description || s.site_name}</span>
                    </div>
                    <span className="text-xs font-mono text-[var(--fg-muted)] shrink-0">
                      {s.allocated_count}/{s.total_usable_display}
                      {s.supports_grid ? ` (${s.utilization_pct}%)` : ''}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${Math.min(100, Math.max(s.allocated_count > 0 ? 2 : 0, s.utilization_pct))}%`,
                        backgroundColor:
                          s.utilization_pct > 85 ? '#f43f5e' : s.utilization_pct > 60 ? '#f59e0b' : '#6366f1',
                      }}
                    />
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl border bg-[var(--surface)] p-5 card-elevated">
          <h2 className="text-sm font-semibold mb-4">Recent Changes</h2>
          {data.recent_changes.length === 0 ? (
            <p className="text-xs text-[var(--fg-muted)] py-8 text-center">No recent activity.</p>
          ) : (
            <div className="space-y-2.5">
              {data.recent_changes.map((c) => (
                <div
                  key={c.id}
                  className="flex items-start justify-between gap-2 text-xs border-b last:border-b-0 pb-2.5 last:pb-0"
                >
                  <div className="min-w-0">
                    <div className="font-medium truncate">{c.summary}</div>
                    <div className="text-[var(--fg-muted)] text-[10px] mt-0.5">
                      {new Date(c.created_at).toLocaleString()}
                    </div>
                  </div>
                  <Badge
                    label={c.action}
                    tone={c.action === 'delete' ? 'deprecated' : c.action === 'create' ? 'active' : 'neutral'}
                    className="shrink-0"
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {data.hardware_summary && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Hardware, Storage &amp; Asset Ledger</h2>
            <div className="flex items-center gap-3 text-xs text-[var(--fg-muted)]">
              <Link to="/hardware" className="hover:text-[var(--fg)]">Active Hardware</Link>
              <Link to="/storage" className="hover:text-[var(--fg)]">Storage</Link>
              <Link to="/purchases" className="hover:text-[var(--fg)]">Purchases</Link>
              <Link to="/wishlist" className="hover:text-[var(--fg)]">Wishlist</Link>
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Link to="/hardware" className="rounded-xl border bg-[var(--surface)] p-4 card-interactive">
              <div className="flex items-center justify-between text-[var(--fg-muted)] text-xs">
                <span>Tracked Builds</span>
                <Cpu className="w-4 h-4 text-emerald-500" />
              </div>
              <div className="text-2xl font-semibold tabular-nums mt-1.5">
                {data.hardware_summary.active_devices}
                <span className="text-xs font-normal text-[var(--fg-muted)] ml-1">
                  / {data.hardware_summary.tracked_devices}
                </span>
              </div>
              <div className="text-[11px] text-[var(--fg-muted)] mt-0.5">
                {data.hardware_summary.total_components} components
              </div>
            </Link>

            <Link to="/storage" className="rounded-xl border bg-[var(--surface)] p-4 card-interactive">
              <div className="flex items-center justify-between text-[var(--fg-muted)] text-xs">
                <span>Total Storage</span>
                <Database className="w-4 h-4 text-violet-500" />
              </div>
              <div className="text-2xl font-semibold tabular-nums mt-1.5">
                {formatCapacityGb(data.hardware_summary.total_capacity_gb)}
              </div>
              <div className="text-[11px] text-[var(--fg-muted)] mt-0.5">
                {data.hardware_summary.total_drives} drives ({data.hardware_summary.drives_in_use} in use, {data.hardware_summary.drives_spare} spare)
              </div>
            </Link>

            <Link to="/purchases" className="rounded-xl border bg-[var(--surface)] p-4 card-interactive">
              <div className="flex items-center justify-between text-[var(--fg-muted)] text-xs">
                <span>Net Hardware Spend</span>
                <Receipt className="w-4 h-4 text-amber-500" />
              </div>
              <div className="text-2xl font-semibold tabular-nums mt-1.5">
                {formatCurrency(data.hardware_summary.net_cost)}
              </div>
              <div className="text-[11px] text-[var(--fg-muted)] mt-0.5">
                {formatCurrency(data.hardware_summary.total_spent)} spent · {formatCurrency(data.hardware_summary.total_sold)} sold
              </div>
            </Link>

            <Link to="/wishlist" className="rounded-xl border bg-[var(--surface)] p-4 card-interactive">
              <div className="flex items-center justify-between text-[var(--fg-muted)] text-xs">
                <span>Wishlist Budget</span>
                <Bookmark className="w-4 h-4 text-fuchsia-500" />
              </div>
              <div className="text-2xl font-semibold tabular-nums mt-1.5">
                {formatCurrency(data.hardware_summary.wishlist_active_budget)}
              </div>
              <div className="text-[11px] text-[var(--fg-muted)] mt-0.5">
                {data.hardware_summary.wishlist_count} items ({data.hardware_summary.wishlist_high_priority} high priority)
              </div>
            </Link>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="lg:col-span-2 rounded-2xl border bg-[var(--surface)] p-5 card-elevated space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">Storage Capacity by Type</h3>
                <span className="text-xs font-mono text-[var(--fg-muted)]">
                  {formatCapacityGb(data.hardware_summary.total_capacity_gb)}
                </span>
              </div>
              {data.hardware_summary.storage_by_type.length === 0 ? (
                <p className="text-xs text-[var(--fg-muted)] py-4 text-center">No drives tracked yet.</p>
              ) : (
                <>
                  <div className="flex h-3.5 w-full overflow-hidden rounded-full bg-[var(--surface-2)] gap-[2px]">
                    {data.hardware_summary.storage_by_type.map((seg) => {
                      const total = data.hardware_summary!.total_capacity_gb;
                      const pct = total > 0 ? Math.max((seg.capacity_gb / total) * 100, 3) : 0;
                      return (
                        <div
                          key={seg.drive_type}
                          style={{ width: `${pct}%`, backgroundColor: getOptionColor('drive_type', seg.drive_type) }}
                          title={`${seg.drive_type}: ${formatCapacityGb(seg.capacity_gb)}`}
                        />
                      );
                    })}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                    {data.hardware_summary.storage_by_type.map((seg) => (
                      <div key={seg.drive_type} className="flex items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-sm shrink-0"
                          style={{ backgroundColor: getOptionColor('drive_type', seg.drive_type) }}
                        />
                        <div className="min-w-0">
                          <div className="font-medium truncate">{seg.drive_type}</div>
                          <div className="text-[11px] text-[var(--fg-muted)] tabular-nums">
                            {formatCapacityGb(seg.capacity_gb)} · {seg.count}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>

            <div className="rounded-2xl border bg-[var(--surface)] p-5 card-elevated space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">SMART Drive Health</h3>
                <Activity className="w-4 h-4 text-[var(--fg-muted)]" />
              </div>
              {[
                { label: 'Healthy (PASSED)', count: data.hardware_summary.health_counts.PASSED ?? 0, color: '#10b981' },
                { label: 'Warning', count: data.hardware_summary.health_counts.WARNING ?? 0, color: '#f59e0b' },
                { label: 'Failing', count: data.hardware_summary.health_counts.FAILED ?? 0, color: '#ef4444' },
                { label: 'No SMART Data', count: data.hardware_summary.health_counts.UNKNOWN ?? 0, color: '#64748b' },
              ].map((row) => (
                <div key={row.label} className="flex items-center justify-between rounded-lg px-3 py-1.5 bg-[var(--surface-2)]/60 text-xs">
                  <span className="inline-flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full" style={{ backgroundColor: row.color }} />
                    {row.label}
                  </span>
                  <span className="font-semibold tabular-nums">{row.count}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
