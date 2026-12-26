import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Copy, Grid3X3, Pencil, Plus, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Site, Subnet, SubnetStatus, VLAN } from '../types';
import { Badge } from '../components/Badge';
import { Modal } from '../components/Modal';
import { ConfirmModal } from '../components/ConfirmModal';
import { EmptyState } from '../components/EmptyState';
import { getContrastTextColor } from '../utils/color';
import { copyToClipboard } from '../utils/url';
import {
  CustomFieldEntry,
  CustomFieldsBadges,
  CustomFieldsEditor,
  entriesToRecord,
  recordToEntries,
} from '../components/CustomFieldsEditor';

export const SubnetsPage: React.FC = () => {
  const { user } = useAuth();
  const toast = useToast();
  const canEdit = user?.role === 'admin' || user?.role === 'editor';

  const [subnets, setSubnets] = useState<Subnet[]>([]);
  const [sites, setSites] = useState<Site[]>([]);
  const [vlans, setVlans] = useState<VLAN[]>([]);
  const [search, setSearch] = useState('');
  const [ipVerFilter, setIpVerFilter] = useState<'all' | '4' | '6'>('all');
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Subnet | null>(null);
  const [deletingSubnet, setDeletingSubnet] = useState<Subnet | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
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
    load().catch((err) => toast.error(err.message));
  }, []);

  const siteVlans = useMemo(
    () => vlans.filter((v) => String(v.site_id) === siteId),
    [vlans, siteId]
  );

  const handleSiteChange = (nextSiteId: string) => {
    setSiteId(nextSiteId);
    if (vlanId && !vlans.some((v) => String(v.id) === vlanId && String(v.site_id) === nextSiteId)) {
      setVlanId('');
    }
  };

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
    if (!siteId) {
      setError('Create a site first before adding subnets.');
      return;
    }
    setError('');
    try {
      const payload = {
        cidr: cidr.trim(),
        site_id: Number(siteId),
        vlan_id: vlanId ? Number(vlanId) : null,
        gateway_ip: gatewayIp.trim() || null,
        dhcp_start: dhcpStart.trim() || null,
        dhcp_end: dhcpEnd.trim() || null,
        status,
        description: description.trim() || null,
        custom_fields: entriesToRecord(customFields),
      };
      if (editing) {
        await api.put(`/subnets/${editing.id}`, payload);
        toast.success(`Updated subnet ${payload.cidr}`);
      } else {
        await api.post('/subnets', payload);
        toast.success(`Created subnet ${payload.cidr}`);
      }
      setOpen(false);
      setEditing(null);
      await load();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingSubnet) return;
    setDeleteBusy(true);
    try {
      await api.del(`/subnets/${deletingSubnet.id}`);
      toast.success(`Deleted subnet ${deletingSubnet.cidr}`);
      setDeletingSubnet(null);
      await load();
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete subnet');
    } finally {
      setDeleteBusy(false);
    }
  };

  const handleCopy = async (text: string) => {
    if (await copyToClipboard(text)) {
      toast.info(`Copied ${text}`);
    }
  };

  const filtered = subnets.filter((s) => {
    if (ipVerFilter !== 'all' && String(s.ip_version) !== ipVerFilter) return false;
    const q = search.toLowerCase();
    return (
      s.cidr.toLowerCase().includes(q) ||
      (s.description || '').toLowerCase().includes(q) ||
      (s.site_name || '').toLowerCase().includes(q) ||
      (s.vlan_name || '').toLowerCase().includes(q) ||
      (s.vlan_tag != null && String(s.vlan_tag).includes(q))
    );
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Subnets</h1>
          <p className="text-xs text-[var(--fg-muted)]">
            Dual-stack IPv4 &amp; IPv6 prefixes — click any subnet to inspect or allocate IPs
          </p>
        </div>
        {canEdit && (
          <button
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white text-xs font-medium shadow-sm active:scale-[0.98] transition-all"
          >
            <Plus className="w-3.5 h-3.5" /> Add Subnet
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filter subnets, VLANs, sites..."
          className="w-full sm:w-72 px-3 py-2 rounded-lg border bg-[var(--surface)] text-xs outline-none"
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
        <EmptyState
          title="No subnets"
          description="Create a subnet prefix like 10.10.10.0/24 to start tracking IP addresses."
        />
      ) : (
        <div className="rounded-2xl border bg-[var(--surface)] overflow-x-auto card-elevated">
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
                <tr key={s.id} className="hover:bg-[var(--surface-2)]/45 transition-colors">
                  <td className="px-4 py-2.5 font-mono font-medium">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`text-[10px] font-sans font-semibold px-1.5 py-0.5 rounded border ${
                          s.ip_version === 6
                            ? 'bg-teal-500/15 text-teal-700 dark:text-teal-300 border-teal-500/30'
                            : 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30'
                        }`}
                      >
                        v{s.ip_version}
                      </span>
                      <Link to={`/subnets/${s.id}`} className="text-[var(--accent-fg)] hover:underline">
                        {s.cidr}
                      </Link>
                      <button
                        type="button"
                        onClick={() => handleCopy(s.cidr)}
                        className="p-0.5 rounded text-[var(--fg-muted)] hover:text-[var(--fg)] opacity-60 hover:opacity-100"
                        title="Copy CIDR"
                      >
                        <Copy className="w-3 h-3" />
                      </button>
                    </div>
                    {s.description && (
                      <div className="font-sans text-[11px] text-[var(--fg-muted)] mt-0.5">{s.description}</div>
                    )}
                    <div className="font-sans">
                      <CustomFieldsBadges fields={s.custom_fields} />
                    </div>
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
                  <td className="px-4 py-2.5 font-mono text-emerald-700 dark:text-emerald-400">
                    {s.next_available_ip ? (
                      <button
                        type="button"
                        onClick={() => handleCopy(s.next_available_ip!)}
                        className="hover:underline"
                        title="Click to copy next free IP"
                      >
                        {s.next_available_ip}
                      </button>
                    ) : (
                      'Full'
                    )}
                  </td>
                  <td className="px-4 py-2.5">
                    <Badge label={s.status} tone={s.status} />
                  </td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">
                    <Link
                      to={`/subnets/${s.id}`}
                      className="inline-flex p-1.5 rounded-lg hover:bg-[var(--surface-2)] text-[var(--accent-fg)]"
                      title="Open IP Grid"
                    >
                      <Grid3X3 className="w-3.5 h-3.5" />
                    </Link>
                    {canEdit && (
                      <>
                        <button
                          onClick={() => openEdit(s)}
                          className="inline-flex p-1.5 rounded-lg hover:bg-[var(--surface-2)] text-[var(--fg-muted)] hover:text-[var(--fg)]"
                          title="Edit Subnet"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => setDeletingSubnet(s)}
                          className="inline-flex p-1.5 rounded-lg hover:bg-rose-500/15 text-[var(--fg-muted)] hover:text-rose-500"
                          title="Delete Subnet"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={open}
        onClose={() => {
          setOpen(false);
          setEditing(null);
        }}
        title={editing ? `Edit ${editing.cidr}` : 'Add Subnet'}
      >
        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          {error && (
            <div className="p-2.5 rounded-lg bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30">
              {error}
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <label className="block col-span-2">
              <span className="text-[var(--fg-muted)]">CIDR (IPv4 or IPv6) *</span>
              <input
                required
                value={cidr}
                onChange={(e) => setCidr(e.target.value)}
                placeholder="10.10.50.0/24 or 2001:db8:10::/64"
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-mono outline-none"
              />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Site *</span>
              <select
                required
                value={siteId}
                onChange={(e) => handleSiteChange(e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]"
              >
                {sites.length === 0 && <option value="">No sites available</option>}
                {sites.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">VLAN</span>
              <select
                value={vlanId}
                onChange={(e) => setVlanId(e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]"
              >
                <option value="">None</option>
                {siteVlans.map((v) => (
                  <option key={v.id} value={v.id}>
                    VLAN {v.vlan_id} · {v.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Gateway IP</span>
              <input
                value={gatewayIp}
                onChange={(e) => setGatewayIp(e.target.value)}
                placeholder="10.10.50.1"
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-mono outline-none"
              />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Status</span>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as SubnetStatus)}
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]"
              >
                <option value="active">active</option>
                <option value="reserved">reserved</option>
                <option value="planned">planned</option>
              </select>
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">DHCP Start</span>
              <input
                value={dhcpStart}
                onChange={(e) => setDhcpStart(e.target.value)}
                placeholder="10.10.50.100"
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-mono outline-none"
              />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">DHCP End</span>
              <input
                value={dhcpEnd}
                onChange={(e) => setDhcpEnd(e.target.value)}
                placeholder="10.10.50.200"
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-mono outline-none"
              />
            </label>
            <label className="block col-span-2">
              <span className="text-[var(--fg-muted)]">Description</span>
              <input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Guest Wi-Fi network"
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] outline-none"
              />
            </label>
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
              {editing ? 'Save Changes' : 'Create Subnet'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={!!deletingSubnet}
        title={deletingSubnet ? `Delete subnet ${deletingSubnet.cidr}?` : 'Delete Subnet'}
        description={
          deletingSubnet
            ? `This will permanently delete subnet ${deletingSubnet.cidr} and all ${deletingSubnet.allocated_count} allocated IP addresses inside it.`
            : ''
        }
        busy={deleteBusy}
        onConfirm={handleConfirmDelete}
        onClose={() => setDeletingSubnet(null)}
      />
    </div>
  );
};
