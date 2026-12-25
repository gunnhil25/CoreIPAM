import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Globe, Hash, Server, Layers, Shield, Sparkles, ArrowRight } from 'lucide-react';
import { api } from '../api/client';
import { DashboardResponse } from '../types';
import { Badge } from '../components/Badge';
import { getContrastTextColor } from '../utils/color';

export const DashboardPage: React.FC = () => {
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [seeding, setSeeding] = useState(false);

  const load = async () => {
    const res = await api.get<DashboardResponse>('/dashboard');
    setData(res);
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const handleSeed = async () => {
    setSeeding(true);
    try {
      await api.post('/seed/homelab');
      await load();
    } finally {
      setSeeding(false);
    }
  };

  if (!data) {
    return <div className="text-sm text-[var(--fg-muted)]">Loading dashboard...</div>;
  }

  const kpis = [
    { label: 'Subnets', value: data.total_subnets, icon: Globe, to: '/subnets', color: 'text-indigo-400' },
    { label: 'Allocated IPs', value: data.total_ips, icon: Hash, to: '/ips', color: 'text-emerald-400' },
    { label: 'Devices', value: data.total_devices, icon: Server, to: '/devices', color: 'text-sky-400' },
    { label: 'VLANs', value: data.total_vlans, icon: Layers, to: '/vlans', color: 'text-violet-400' },
    { label: 'VPNs', value: data.total_vpns, icon: Shield, to: '/vpns', color: 'text-amber-400' },
  ];

  const isEmpty = data.total_sites === 0 && data.total_subnets === 0 && data.total_devices === 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Dashboard</h1>
          <p className="text-xs text-[var(--fg-muted)] mt-0.5">Overview of your homelab IP space, hardware, and topology</p>
        </div>
        {isEmpty && (
          <button
            onClick={handleSeed}
            disabled={seeding}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white text-xs font-medium disabled:opacity-50"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {seeding ? 'Loading...' : 'Load Sample Homelab Data'}
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {kpis.map(({ label, value, icon: Icon, to, color }) => (
          <Link
            key={label}
            to={to}
            className="rounded-xl border bg-[var(--surface)] p-4 hover:border-indigo-500/40 transition-colors"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs text-[var(--fg-muted)] font-medium">{label}</span>
              <Icon className={`w-4 h-4 ${color}`} />
            </div>
            <div className="text-2xl font-semibold mt-2 tabular-nums">{value}</div>
          </Link>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 rounded-xl border bg-[var(--surface)] p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold">Subnet Utilization</h2>
            <Link to="/subnets" className="text-xs text-indigo-400 hover:underline inline-flex items-center gap-1">
              View all <ArrowRight className="w-3 h-3" />
            </Link>
          </div>
          {data.subnets.length === 0 ? (
            <p className="text-xs text-[var(--fg-muted)] py-8 text-center">No subnets defined yet.</p>
          ) : (
            <div className="space-y-3">
              {data.subnets.map((s) => (
                <Link
                  key={s.id}
                  to={`/subnets/${s.id}`}
                  className="block rounded-lg border p-3 hover:border-indigo-500/40 transition-colors bg-[var(--surface-2)]/40"
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`text-[10px] font-semibold px-1.5 py-0.5 rounded shrink-0 ${
                          s.ip_version === 6
                            ? 'bg-teal-500/20 text-teal-300 border border-teal-500/30'
                            : 'bg-indigo-500/15 text-indigo-300 border border-indigo-500/30'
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
                      {s.allocated_count}/{s.total_usable_display}{s.supports_grid ? ` (${s.utilization_pct}%)` : ''}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[var(--surface-2)] overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${Math.min(100, Math.max(s.allocated_count > 0 ? 2 : 0, s.utilization_pct))}%`,
                        backgroundColor: s.utilization_pct > 85 ? '#f43f5e' : s.utilization_pct > 60 ? '#f59e0b' : '#6366f1',
                      }}
                    />
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border bg-[var(--surface)] p-5">
          <h2 className="text-sm font-semibold mb-4">Recent Changes</h2>
          {data.recent_changes.length === 0 ? (
            <p className="text-xs text-[var(--fg-muted)] py-8 text-center">No recent activity.</p>
          ) : (
            <div className="space-y-3">
              {data.recent_changes.map((c) => (
                <div key={c.id} className="flex items-start justify-between gap-2 text-xs border-b last:border-b-0 pb-2.5 last:pb-0">
                  <div className="min-w-0">
                    <div className="font-medium truncate">{c.summary}</div>
                    <div className="text-[var(--fg-muted)] text-[10px] mt-0.5">
                      {new Date(c.created_at).toLocaleString()}
                    </div>
                  </div>
                  <Badge label={c.action} tone={c.action === 'delete' ? 'deprecated' : 'neutral'} className="shrink-0" />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
