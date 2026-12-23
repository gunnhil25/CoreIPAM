import React, { useEffect, useState } from 'react';
import { Pencil, Plus, SlidersHorizontal, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import { Device, OptionItem, Site, VLAN, WirelessSecurity, WirelessSSID } from '../types';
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

const PRESET_SECURITY = ['WPA3', 'WPA2/WPA3', 'WPA2-Enterprise', 'WPA3-Enterprise', 'Open', 'Captive Portal'];

export const WirelessPage: React.FC = () => {
  const [ssids, setSsids] = useState<WirelessSSID[]>([]);
  const [sites, setSites] = useState<Site[]>([]);
  const [vlans, setVlans] = useState<VLAN[]>([]);
  const [devices, setDevices] = useState<Device[]>([]);
  const [securityOptions, setSecurityOptions] = useState<OptionItem[]>([]);
  const [optionsLoaded, setOptionsLoaded] = useState(false);
  const [manageSecOpen, setManageSecOpen] = useState(false);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<WirelessSSID | null>(null);
  const [error, setError] = useState('');

  const [ssid, setSsid] = useState('');
  const [security, setSecurity] = useState<WirelessSecurity>('WPA2/WPA3');
  const [bands, setBands] = useState<string[]>(['2.4GHz', '5GHz']);
  const [siteId, setSiteId] = useState('');
  const [vlanId, setVlanId] = useState('');
  const [apDeviceIds, setApDeviceIds] = useState<number[]>([]);
  const [hidden, setHidden] = useState(false);
  const [notes, setNotes] = useState('');
  const [customFields, setCustomFields] = useState<CustomFieldEntry[]>([]);

  const load = async () => {
    const [w, s, v, d, opts] = await Promise.all([
      api.get<WirelessSSID[]>('/wireless'),
      api.get<Site[]>('/sites'),
      api.get<VLAN[]>('/vlans'),
      api.get<Device[]>('/devices'),
      api.get<OptionItem[]>('/options?category=wireless_security'),
    ]);
    setSsids(w);
    setSites(s);
    setVlans(v);
    setDevices(d);
    setSecurityOptions(opts);
    setOptionsLoaded(true);
    if (!siteId && s.length > 0) setSiteId(String(s[0].id));
    return opts;
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const toggleBand = (b: string) =>
    setBands((prev) => (prev.includes(b) ? prev.filter((x) => x !== b) : [...prev, b]));

  const toggleAp = (id: number) =>
    setApDeviceIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const openCreate = () => {
    setError('');
    setEditing(null);
    const defaultSite = sites[0] ? String(sites[0].id) : '';
    setSsid('');
    setSecurity(securityOptions[0]?.name ?? '');
    setBands(['2.4GHz', '5GHz']);
    setSiteId(defaultSite);
    setVlanId('');
    setApDeviceIds(devices.filter((d) => d.role === 'ap' && String(d.site_id) === defaultSite).map((d) => d.id));
    setHidden(false);
    setNotes('');
    setCustomFields([]);
    setOpen(true);
  };

  const openEdit = (w: WirelessSSID) => {
    setError('');
    setEditing(w);
    setSsid(w.ssid);
    setSecurity(w.security);
    setBands(w.bands || []);
    setSiteId(String(w.site_id));
    setVlanId(w.vlan_id ? String(w.vlan_id) : '');
    setApDeviceIds(w.ap_device_ids || []);
    setHidden(w.hidden);
    setNotes(w.notes || '');
    setCustomFields(recordToEntries(w.custom_fields));
    setOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const payload = {
        ssid,
        security,
        bands,
        site_id: Number(siteId),
        vlan_id: vlanId ? Number(vlanId) : null,
        ap_device_ids: apDeviceIds,
        hidden,
        notes: notes || null,
        custom_fields: entriesToRecord(customFields),
      };
      if (editing) {
        await api.put(`/wireless/${editing.id}`, payload);
      } else {
        await api.post('/wireless', payload);
      }
      setOpen(false);
      setEditing(null);
      await load();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleDelete = async (id: number) => {
    await api.del(`/wireless/${id}`);
    await load();
  };

  const siteAps = devices.filter((d) => d.role === 'ap' && String(d.site_id) === siteId);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Wireless SSIDs</h1>
          <p className="text-xs text-[var(--fg-muted)]">Wi-Fi networks, security modes, bands, and VLAN mappings</p>
        </div>
        <button onClick={openCreate} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white text-xs font-medium">
          <Plus className="w-3.5 h-3.5" /> Add SSID
        </button>
      </div>

      {ssids.length === 0 ? (
        <EmptyState title="No SSIDs" description="Add your Wi-Fi networks and link them to VLANs and APs." />
      ) : (
        <div className="rounded-xl border bg-[var(--surface)] overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b bg-[var(--surface-2)]/60 text-[var(--fg-muted)]">
              <tr>
                <th className="px-4 py-2.5 font-medium">SSID</th>
                <th className="px-4 py-2.5 font-medium">Security</th>
                <th className="px-4 py-2.5 font-medium">Bands</th>
                <th className="px-4 py-2.5 font-medium">VLAN</th>
                <th className="px-4 py-2.5 font-medium">APs</th>
                <th className="px-4 py-2.5 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {ssids.map((w) => (
                <tr key={w.id} className="hover:bg-[var(--surface-2)]/40">
                  <td className="px-4 py-2.5 font-medium">
                    <div>
                      {w.ssid} {w.hidden && <Badge label="hidden" tone="reserved" className="ml-1" />}
                    </div>
                    {w.notes && <div className="text-[11px] font-normal text-[var(--fg-muted)]">{w.notes}</div>}
                    <div className="font-normal"><CustomFieldsBadges fields={w.custom_fields} /></div>
                  </td>
                  <td className="px-4 py-2.5"><Badge label={w.security} tone="active" /></td>
                  <td className="px-4 py-2.5 font-mono text-[var(--fg-muted)]">{w.bands.join(', ')}</td>
                  <td className="px-4 py-2.5">{w.vlan_tag ? `VLAN ${w.vlan_tag} · ${w.vlan_name}` : '—'}</td>
                  <td className="px-4 py-2.5 text-[var(--fg-muted)]">{w.ap_device_names.join(', ') || '—'}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">
                    <button onClick={() => openEdit(w)} className="inline-flex p-1.5 rounded hover:bg-[var(--surface-2)] text-[var(--fg-muted)] hover:text-[var(--fg)]" title="Edit SSID">
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button onClick={() => handleDelete(w.id)} className="inline-flex p-1.5 rounded hover:bg-rose-500/15 text-[var(--fg-muted)] hover:text-rose-400" title="Delete SSID">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={open} onClose={() => { setOpen(false); setEditing(null); }} title={editing ? `Edit ${editing.ssid}` : 'Add Wireless SSID'}>
        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          {error && <div className="p-2.5 rounded-lg bg-rose-500/15 text-rose-400 border border-rose-500/30">{error}</div>}
          <label className="block">
            <span className="text-[var(--fg-muted)]">SSID Name *</span>
            <input required value={ssid} onChange={(e) => setSsid(e.target.value)} placeholder="CoreNet" className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <div className="flex items-center justify-between">
                <span className="text-[var(--fg-muted)]">Security</span>
                <button
                  type="button"
                  onClick={() => setManageSecOpen(true)}
                  className="inline-flex items-center gap-1 text-[10px] text-indigo-400 hover:underline"
                  title="Add, rename, or delete security modes"
                >
                  <SlidersHorizontal className="w-2.5 h-2.5" /> Manage
                </button>
              </div>
              <CreatableSelect
                required
                value={security}
                onChange={setSecurity}
                options={optionsLoaded ? securityOptions.map((o) => o.name) : PRESET_SECURITY}
                placeholder="e.g. WPA3-Enterprise..."
              />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Site *</span>
              <select required value={siteId} onChange={(e) => setSiteId(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]">
                {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
          </div>
          <div>
            <span className="text-[var(--fg-muted)]">Bands</span>
            <div className="flex gap-2 mt-1">
              {['2.4GHz', '5GHz', '6GHz'].map((b) => (
                <button
                  type="button"
                  key={b}
                  onClick={() => toggleBand(b)}
                  className={`px-2.5 py-1 rounded-lg border ${bands.includes(b) ? 'bg-indigo-500/20 border-indigo-500 text-indigo-300' : 'bg-[var(--surface-2)]'}`}
                >
                  {b}
                </button>
              ))}
            </div>
          </div>
          <label className="block">
            <span className="text-[var(--fg-muted)]">VLAN</span>
            <select value={vlanId} onChange={(e) => setVlanId(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]">
              <option value="">None</option>
              {vlans.map((v) => <option key={v.id} value={v.id}>VLAN {v.vlan_id} · {v.name}</option>)}
            </select>
          </label>
          {siteAps.length > 0 && (
            <div>
              <span className="text-[var(--fg-muted)]">Broadcasting APs</span>
              <div className="flex flex-wrap gap-1.5 mt-1">
                {siteAps.map((ap) => (
                  <button
                    type="button"
                    key={ap.id}
                    onClick={() => toggleAp(ap.id)}
                    className={`px-2 py-0.5 rounded border text-[11px] ${
                      apDeviceIds.includes(ap.id)
                        ? 'bg-indigo-500/20 border-indigo-500 text-indigo-300'
                        : 'bg-[var(--surface-2)] text-[var(--fg-muted)]'
                    }`}
                  >
                    {ap.name}
                  </button>
                ))}
              </div>
            </div>
          )}
          <label className="block">
            <span className="text-[var(--fg-muted)]">Notes</span>
            <input value={notes} onChange={(e) => setNotes(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
          </label>
          <label className="inline-flex items-center gap-2">
            <input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} />
            <span>Hidden SSID</span>
          </label>
          <CustomFieldsEditor entries={customFields} onChange={setCustomFields} />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => { setOpen(false); setEditing(null); }} className="px-3 py-1.5 rounded-lg border">Cancel</button>
            <button type="submit" className="px-3 py-1.5 rounded-lg bg-indigo-500 text-white">{editing ? 'Save Changes' : 'Create SSID'}</button>
          </div>
        </form>
      </Modal>

      <ManageOptionsModal
        open={manageSecOpen}
        category="wireless_security"
        title="Manage Wireless Security Modes"
        placeholder="New security mode (e.g. WPA3-Enterprise)..."
        items={securityOptions}
        onClose={() => setManageSecOpen(false)}
        onChanged={async (renamedFrom, renamedTo) => {
          const updated = await load();
          if (renamedFrom && renamedTo && security === renamedFrom) {
            setSecurity(renamedTo);
          } else if (security && !updated.some((o) => o.name === security) && !editing) {
            setSecurity(updated[0]?.name ?? '');
          }
        }}
      />
    </div>
  );
};
