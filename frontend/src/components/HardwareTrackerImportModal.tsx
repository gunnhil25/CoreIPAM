import React, { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  FileJson,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { api } from '../api/client';
import { useToast } from '../context/ToastContext';
import { useHardwareSettings } from '../context/HardwareSettingsContext';
import {
  HTDeviceLinkDecision,
  HTImportCommitResponse,
  HTImportPreviewResponse,
  HTNodeMappingDecision,
  Site,
} from '../types';
import { Modal } from './Modal';

interface HardwareTrackerImportModalProps {
  open: boolean;
  onClose: () => void;
  onImported?: () => void;
}

const CONF_BADGE: Record<string, string> = {
  high: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35',
  medium: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35',
  low: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/35',
  none: 'bg-[var(--surface-2)] text-[var(--fg-muted)] border-[var(--border)]',
};

export const HardwareTrackerImportModal: React.FC<HardwareTrackerImportModalProps> = ({
  open,
  onClose,
  onImported,
}) => {
  const toast = useToast();
  const { refreshHardwareSettings } = useHardwareSettings();
  const fileRef = useRef<HTMLInputElement>(null);

  const [step, setStep] = useState<'upload' | 'nodes' | 'unlinked' | 'done'>('upload');
  const [rawPayload, setRawPayload] = useState<Record<string, any> | null>(null);
  const [fileName, setFileName] = useState('');
  const [preview, setPreview] = useState<HTImportPreviewResponse | null>(null);
  const [sites, setSites] = useState<Site[]>([]);
  const [nodeDecisions, setNodeDecisions] = useState<Record<string, HTNodeMappingDecision>>({});
  const [txDecisions, setTxDecisions] = useState<Record<string, HTDeviceLinkDecision>>({});
  const [driveDecisions, setDriveDecisions] = useState<Record<string, HTDeviceLinkDecision>>({});
  const [skipDupWish, setSkipDupWish] = useState(true);
  const [importOptions, setImportOptions] = useState(true);
  const [importFieldDefs, setImportFieldDefs] = useState(true);
  const [importSettings, setImportSettings] = useState(true);
  const [commitResult, setCommitResult] = useState<HTImportCommitResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const reset = () => {
    setStep('upload');
    setRawPayload(null);
    setFileName('');
    setPreview(null);
    setNodeDecisions({});
    setTxDecisions({});
    setDriveDecisions({});
    setCommitResult(null);
    setError('');
  };

  const handleClose = () => {
    if (step === 'done') reset();
    onClose();
  };

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (fileRef.current) fileRef.current.value = '';
    if (!file) return;
    setError('');
    setBusy(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const [prev, siteList] = await Promise.all([
        api.post<HTImportPreviewResponse>('/backup/hardware-tracker/preview', parsed),
        api.get<Site[]>('/sites'),
      ]);
      setRawPayload(parsed);
      setFileName(file.name);
      setPreview(prev);
      setSites(siteList);

      const nd: Record<string, HTNodeMappingDecision> = {};
      for (const n of prev.node_previews) {
        nd[n.ht_id] = {
          ht_id: n.ht_id,
          action: n.suggested_action,
          target_device_id: n.suggested_device_id ?? null,
          site_id: prev.default_site_id ?? siteList[0]?.id ?? null,
          backfill_model: n.suggest_backfill_model,
        };
      }
      setNodeDecisions(nd);

      const td: Record<string, HTDeviceLinkDecision> = {};
      for (const tx of prev.unlinked_tx_previews) {
        td[tx.ht_id] = {
          ht_id: tx.ht_id,
          target_device_id: tx.is_duplicate ? null : tx.suggested_device_id ?? null,
          backfill_model: false,
          skip: tx.is_duplicate,
        };
      }
      setTxDecisions(td);

      const dd: Record<string, HTDeviceLinkDecision> = {};
      for (const dr of prev.unlinked_drive_previews) {
        dd[dr.ht_id] = {
          ht_id: dr.ht_id,
          target_device_id: dr.is_duplicate ? null : dr.suggested_device_id ?? null,
          backfill_model: false,
          skip: dr.is_duplicate,
        };
      }
      setDriveDecisions(dd);

      setStep(prev.node_previews.length > 0 ? 'nodes' : 'unlinked');
    } catch (err: any) {
      setError(err.message || 'Could not parse Hardware Tracker backup JSON.');
    } finally {
      setBusy(false);
    }
  };

  const handleCommit = async () => {
    if (!rawPayload || !preview) return;
    setBusy(true);
    setError('');
    try {
      const res = await api.post<HTImportCommitResponse>('/backup/hardware-tracker/commit', {
        payload: rawPayload,
        node_mappings: Object.values(nodeDecisions),
        unlinked_tx_links: Object.values(txDecisions),
        unlinked_drive_links: Object.values(driveDecisions),
        skip_duplicate_wishlist_ids: skipDupWish ? preview.duplicate_wishlist_ids : [],
        import_options: importOptions,
        import_field_defs: importFieldDefs,
        import_settings: importSettings,
      });
      setCommitResult(res);
      setStep('done');
      await refreshHardwareSettings();
      onImported?.();
      toast.success('Hardware Tracker data imported successfully');
    } catch (err: any) {
      setError(err.message || 'Import failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title="Import from Hardware Tracker"
      maxWidth="max-w-3xl"
    >
      <div className="space-y-4 text-xs">
        {error && (
          <div className="p-2.5 rounded-lg border border-rose-500/35 bg-rose-500/15 text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        {step === 'upload' && (
          <div className="space-y-4">
            <div className="p-3 rounded-xl border border-indigo-500/30 bg-indigo-500/10 text-[var(--fg)] flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-[var(--accent-fg)] shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold">Non-destructive reconciliation</div>
                <div className="text-[var(--fg-muted)] mt-0.5">
                  CoreIPAM automatically saves a server snapshot before importing and never overwrites your existing Sites, VLANs, Subnets, IPs, Rack U-slots, or Topology layouts.
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={busy}
              className="w-full flex flex-col items-center justify-center gap-2 border-2 border-dashed rounded-2xl p-8 hover:border-indigo-500/60 transition-colors"
            >
              <Upload className="w-7 h-7 text-[var(--accent-fg)]" />
              <span className="text-sm font-medium">
                {busy ? 'Analyzing backup...' : 'Select hardware-tracker-backup-*.json'}
              </span>
              <span className="text-[var(--fg-muted)]">
                Export from Hardware Tracker → Settings → Export Full Backup
              </span>
            </button>
            <input ref={fileRef} type="file" accept="application/json,.json" onChange={handleFile} className="hidden" />
          </div>
        )}

        {step === 'nodes' && preview && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-[var(--surface-2)]/60 border">
              <div className="inline-flex items-center gap-1.5 font-medium">
                <FileJson className="w-4 h-4 text-[var(--accent-fg)]" />
                <span>{fileName}</span>
              </div>
              <div className="text-[11px] font-mono text-[var(--fg-muted)]">
                {preview.counts.nodes} nodes · {preview.counts.node_components} comps · {preview.counts.drives} drives · {preview.counts.smart_snapshots} SMART · {preview.counts.transactions} purchases · {preview.counts.wishlist_items} wishlist
              </div>
            </div>

            <div>
              <h3 className="font-semibold text-sm">Step 1: Reconcile Active Hardware Nodes</h3>
              <p className="text-[var(--fg-muted)] mt-0.5">
                Matched by IP address, hostname/name, and role. Merging keeps CoreIPAM&apos;s device name and networking fields intact while attaching components, drives, and purchases.
              </p>
            </div>

            <div className="max-h-80 overflow-y-auto space-y-2 pr-1">
              {preview.node_previews.map((n) => {
                const dec = nodeDecisions[n.ht_id];
                if (!dec) return null;
                return (
                  <div key={n.ht_id} className="p-3 rounded-xl border bg-[var(--surface-2)]/30 space-y-2">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-sm">{n.name}</span>
                          <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full border ${CONF_BADGE[n.confidence]}`}>
                            {n.confidence === 'none' ? 'no match' : `${n.confidence} match`}
                          </span>
                          {n.match_reason && <span className="text-[10px] text-[var(--fg-muted)]">{n.match_reason}</span>}
                        </div>
                        <div className="text-[11px] text-[var(--fg-muted)] mt-0.5">
                          {[n.node_role, n.node_type, n.ip_address, n.os].filter(Boolean).join(' · ')}
                          {' · '}
                          {n.component_count} comps, {n.drive_count} drives, {n.linked_tx_count} purchases
                        </div>
                      </div>
                      <select
                        value={dec.action}
                        onChange={(e) => {
                          const action = e.target.value as 'merge' | 'create' | 'skip';
                          setNodeDecisions((p) => ({
                            ...p,
                            [n.ht_id]: {
                              ...dec,
                              action,
                              target_device_id: action === 'merge' ? dec.target_device_id ?? preview.physical_devices[0]?.id ?? null : null,
                            },
                          }));
                        }}
                        className="px-2.5 py-1 rounded-lg border bg-[var(--surface)]"
                      >
                        <option value="merge">Merge into existing Device</option>
                        <option value="create">Create new Device</option>
                        <option value="skip">Skip</option>
                      </select>
                    </div>

                    {dec.action === 'merge' && (
                      <div className="flex flex-wrap items-center gap-3 pt-1">
                        <select
                          value={dec.target_device_id ?? ''}
                          onChange={(e) =>
                            setNodeDecisions((p) => ({
                              ...p,
                              [n.ht_id]: { ...dec, target_device_id: e.target.value ? Number(e.target.value) : null },
                            }))
                          }
                          className="flex-1 min-w-[200px] px-2.5 py-1.5 rounded-lg border bg-[var(--surface)]"
                        >
                          {preview.physical_devices.map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.name} ({d.role}){d.primary_ip ? ` · ${d.primary_ip}` : ''}{d.model ? ` — ${d.model}` : ''}
                            </option>
                          ))}
                        </select>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer text-[11px]">
                          <input
                            type="checkbox"
                            checked={dec.backfill_model}
                            onChange={(e) =>
                              setNodeDecisions((p) => ({
                                ...p,
                                [n.ht_id]: { ...dec, backfill_model: e.target.checked },
                              }))
                            }
                          />
                          <span>Save &quot;{n.name}&quot; as Device Model if blank</span>
                        </label>
                      </div>
                    )}

                    {dec.action === 'create' && sites.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <span className="text-[var(--fg-muted)]">Target Site:</span>
                        <select
                          value={dec.site_id ?? sites[0].id}
                          onChange={(e) =>
                            setNodeDecisions((p) => ({
                              ...p,
                              [n.ht_id]: { ...dec, site_id: Number(e.target.value) },
                            }))
                          }
                          className="px-2.5 py-1 rounded-lg border bg-[var(--surface)]"
                        >
                          {sites.map((s) => (
                            <option key={s.id} value={s.id}>{s.name}</option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="flex justify-between pt-2 border-t">
              <button type="button" onClick={reset} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border hover:bg-[var(--surface-2)]">
                <ArrowLeft className="w-3.5 h-3.5" /> Choose Different File
              </button>
              <button
                type="button"
                onClick={() => setStep('unlinked')}
                className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-indigo-500 text-white font-medium hover:bg-indigo-600"
              >
                Next: Unassigned Purchases <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {step === 'unlinked' && preview && (
          <div className="space-y-4">
            <div>
              <h3 className="font-semibold text-sm">Step 2: Link Unassigned &quot;Owned&quot; Purchases &amp; Drives</h3>
              <p className="text-[var(--fg-muted)] mt-0.5">
                Link appliances that existed only in Purchase History (e.g. Ubiquiti U7 Lite → WAP01) or leave genuine spare parts unassigned.
              </p>
            </div>

            {preview.unlinked_tx_previews.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--fg-muted)]">
                  Unlinked Owned Purchases ({preview.unlinked_tx_previews.length})
                </div>
                <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                  {preview.unlinked_tx_previews.map((tx) => {
                    const dec = txDecisions[tx.ht_id];
                    if (!dec) return null;
                    return (
                      <div key={tx.ht_id} className="p-2.5 rounded-xl border bg-[var(--surface-2)]/30 flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-medium truncate">{tx.item_name}</span>
                            {tx.is_duplicate && (
                              <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300">
                                <AlertTriangle className="w-2.5 h-2.5" /> Duplicate
                              </span>
                            )}
                            {tx.confidence !== 'none' && (
                              <span className={`text-[10px] px-1.5 py-0.5 rounded-full border ${CONF_BADGE[tx.confidence]}`}>
                                {tx.match_reason}
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-[var(--fg-muted)]">
                            {tx.category} · ${tx.cost}{tx.purchase_date ? ` · ${tx.purchase_date}` : ''}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            disabled={dec.skip}
                            value={dec.target_device_id ?? ''}
                            onChange={(e) =>
                              setTxDecisions((p) => ({
                                ...p,
                                [tx.ht_id]: {
                                  ...dec,
                                  target_device_id: e.target.value ? Number(e.target.value) : null,
                                },
                              }))
                            }
                            className="px-2 py-1 rounded-lg border bg-[var(--surface)] disabled:opacity-40"
                          >
                            <option value="">Leave as Spare</option>
                            {preview.physical_devices.map((d) => (
                              <option key={d.id} value={d.id}>Link → {d.name} ({d.role})</option>
                            ))}
                          </select>
                          {dec.target_device_id && !dec.skip && (
                            <label className="inline-flex items-center gap-1 text-[10px] cursor-pointer">
                              <input
                                type="checkbox"
                                checked={dec.backfill_model}
                                onChange={(e) =>
                                  setTxDecisions((p) => ({
                                    ...p,
                                    [tx.ht_id]: { ...dec, backfill_model: e.target.checked },
                                  }))
                                }
                              />
                              <span>Model</span>
                            </label>
                          )}
                          <label className="inline-flex items-center gap-1 text-[10px] text-[var(--fg-muted)] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={dec.skip}
                              onChange={(e) =>
                                setTxDecisions((p) => ({
                                  ...p,
                                  [tx.ht_id]: { ...dec, skip: e.target.checked },
                                }))
                              }
                            />
                            <span>Skip</span>
                          </label>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {preview.unlinked_drive_previews.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--fg-muted)]">
                  Unassigned Drives ({preview.unlinked_drive_previews.length})
                </div>
                <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1">
                  {preview.unlinked_drive_previews.map((dr) => {
                    const dec = driveDecisions[dr.ht_id];
                    if (!dec) return null;
                    return (
                      <div key={dr.ht_id} className="p-2.5 rounded-xl border bg-[var(--surface-2)]/30 flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="font-medium">{dr.name}</span>
                          <span className="text-[10px] text-[var(--fg-muted)] ml-2">
                            {[dr.drive_type, dr.capacity_label, dr.model].filter(Boolean).join(' · ')}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <select
                            disabled={dec.skip}
                            value={dec.target_device_id ?? ''}
                            onChange={(e) =>
                              setDriveDecisions((p) => ({
                                ...p,
                                [dr.ht_id]: { ...dec, target_device_id: e.target.value ? Number(e.target.value) : null },
                              }))
                            }
                            className="px-2 py-1 rounded-lg border bg-[var(--surface)] disabled:opacity-40"
                          >
                            <option value="">Leave Unassigned</option>
                            {preview.physical_devices.map((d) => (
                              <option key={d.id} value={d.id}>Assign → {d.name}</option>
                            ))}
                          </select>
                          <label className="inline-flex items-center gap-1 text-[10px] text-[var(--fg-muted)] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={dec.skip}
                              onChange={(e) =>
                                setDriveDecisions((p) => ({ ...p, [dr.ht_id]: { ...dec, skip: e.target.checked } }))
                              }
                            />
                            <span>Skip</span>
                          </label>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-4 pt-2 border-t text-[11px]">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={importOptions} onChange={(e) => setImportOptions(e.target.checked)} />
                <span>Import custom categories &amp; colors</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={importFieldDefs} onChange={(e) => setImportFieldDefs(e.target.checked)} />
                <span>Import field templates</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={importSettings} onChange={(e) => setImportSettings(e.target.checked)} />
                <span>Import currency &amp; table preferences</span>
              </label>
              {preview.duplicate_wishlist_ids.length > 0 && (
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={skipDupWish} onChange={(e) => setSkipDupWish(e.target.checked)} />
                  <span>Skip {preview.duplicate_wishlist_ids.length} duplicate wishlist items</span>
                </label>
              )}
            </div>

            <div className="flex justify-between pt-2 border-t">
              <button
                type="button"
                onClick={() => setStep(preview.node_previews.length > 0 ? 'nodes' : 'upload')}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border hover:bg-[var(--surface-2)]"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Back
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleCommit}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-medium disabled:opacity-50"
              >
                {busy ? 'Importing...' : 'Save Snapshot & Commit Import'}
              </button>
            </div>
          </div>
        )}

        {step === 'done' && commitResult && (
          <div className="space-y-4">
            <div className="p-4 rounded-xl border border-emerald-500/35 bg-emerald-500/10 flex items-start gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold text-sm">Import Complete</div>
                <div className="text-[var(--fg-muted)] mt-0.5">
                  Safety snapshot saved: <code className="font-mono">{commitResult.pre_import_snapshot}</code>
                </div>
              </div>
            </div>
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 text-center">
              {[
                ['Merged Devices', commitResult.imported.nodes_merged ?? 0],
                ['Created Devices', commitResult.imported.nodes_created ?? 0],
                ['Components', commitResult.imported.components ?? 0],
                ['Drives', commitResult.imported.drives ?? 0],
                ['SMART Snapshots', commitResult.imported.smart_snapshots ?? 0],
                ['Purchases', commitResult.imported.transactions ?? 0],
                ['Bundle Parts', commitResult.imported.subitems ?? 0],
                ['Wishlist', commitResult.imported.wishlist_items ?? 0],
              ].map(([label, val]) => (
                <div key={String(label)} className="rounded-xl border p-2.5 bg-[var(--surface-2)]/40">
                  <div className="text-[10px] text-[var(--fg-muted)]">{label}</div>
                  <div className="text-lg font-semibold tabular-nums mt-0.5">{val}</div>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap justify-between gap-2 pt-2 border-t">
              <div className="flex gap-2">
                <Link to="/hardware" onClick={handleClose} className="px-3 py-1.5 rounded-lg border hover:bg-[var(--surface-2)]">View Hardware</Link>
                <Link to="/storage" onClick={handleClose} className="px-3 py-1.5 rounded-lg border hover:bg-[var(--surface-2)]">View Storage</Link>
                <Link to="/purchases" onClick={handleClose} className="px-3 py-1.5 rounded-lg border hover:bg-[var(--surface-2)]">View Purchases</Link>
              </div>
              <button onClick={handleClose} className="px-3.5 py-1.5 rounded-lg bg-indigo-500 text-white font-medium">
                Done
              </button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};
