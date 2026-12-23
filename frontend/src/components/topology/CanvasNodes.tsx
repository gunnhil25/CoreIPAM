import React from 'react';
import { Handle, NodeProps, NodeResizer, Position } from '@xyflow/react';
import {
  Cpu,
  HardDrive,
  Monitor,
  Network,
  Router,
  Server,
  Shield,
  StickyNote,
  Wifi,
  Box,
} from 'lucide-react';

export const ROLE_ICON: Record<string, React.FC<{ className?: string }>> = {
  router: Router,
  switch: Network,
  ap: Wifi,
  server: Server,
  nas: HardDrive,
  workstation: Monitor,
  vm: Cpu,
  lxc: Cpu,
  container: Box,
  iot: Box,
};

const VIRTUAL_ROLES = new Set(['vm', 'lxc', 'container', 'docker', 'pod', 'k8s', 'kubernetes', 'virtual', 'jail']);

const ROLE_ACCENT: Record<string, string> = {
  router: 'bg-rose-500/15 text-rose-400 border-rose-500/30',
  switch: 'bg-sky-500/15 text-sky-400 border-sky-500/30',
  ap: 'bg-violet-500/15 text-violet-400 border-violet-500/30',
  server: 'bg-indigo-500/15 text-indigo-400 border-indigo-500/30',
  nas: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
  vm: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/40 border-dashed',
  lxc: 'bg-teal-500/15 text-teal-400 border-teal-500/40 border-dashed',
  container: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/40 border-dashed',
  iot: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
  workstation: 'bg-slate-500/20 text-slate-300 border-slate-500/30',
};

export const DeviceNode: React.FC<NodeProps> = ({ data, selected }) => {
  const role = String(data.role || 'server');
  const isVirtual = VIRTUAL_ROLES.has(role.toLowerCase()) || Boolean(data.parent_device_id);
  const Icon = ROLE_ICON[role.toLowerCase()] || (isVirtual ? Cpu : Server);
  const accent = ROLE_ACCENT[role.toLowerCase()] || (isVirtual ? 'bg-cyan-500/15 text-cyan-400 border-cyan-500/40 border-dashed' : 'bg-indigo-500/15 text-indigo-400 border-indigo-500/30');
  const ipVersions = Array.isArray(data.ip_versions) ? (data.ip_versions as number[]) : [];
  const vlans = Array.isArray(data.vlans) ? (data.vlans as Array<{ id: number; vlan_id: number; color: string }>) : [];
  const dimmed = Boolean(data._dimmed);
  const highlighted = Boolean(data._highlighted);

  return (
    <div
      className={`min-w-[196px] max-w-[230px] rounded-xl border ${isVirtual ? 'border-dashed border-cyan-500/45' : ''} bg-[var(--surface)] shadow-md px-3 py-2.5 transition-all ${
        selected || highlighted
          ? 'border-indigo-400 ring-2 ring-indigo-500/40 shadow-indigo-500/20'
          : 'hover:border-indigo-500/70'
      } ${dimmed ? 'opacity-20' : 'opacity-100'}`}
    >
      <Handle id="top" type="target" position={Position.Top} className="!bg-indigo-400 !w-2.5 !h-2.5 !border-2 !border-[var(--surface)]" />
      <Handle id="left" type="target" position={Position.Left} className="!bg-indigo-400 !w-2 !h-2 !border !border-[var(--surface)] opacity-60 hover:opacity-100" />
      <div className="flex items-start gap-2.5">
        <div className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 mt-0.5 ${accent}`}>
          <Icon className="w-4 h-4" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-1">
            <div className="text-xs font-semibold truncate">{String(data.label)}</div>
            {Boolean(data.rack_u_position) && (
              <span className="text-[9px] font-mono px-1 py-0.2 rounded bg-[var(--surface-2)] text-[var(--fg-muted)] shrink-0">
                U{String(data.rack_u_position)}
              </span>
            )}
          </div>
          <div className="text-[10px] font-mono text-[var(--fg-muted)] truncate mt-0.5">
            {data.primary_ip ? String(data.primary_ip) : role}
          </div>
          {(ipVersions.length > 0 || vlans.length > 0) && (
            <div className="flex items-center justify-between gap-1 mt-1.5">
              <div className="flex items-center gap-1">
                {ipVersions.includes(4) && (
                  <span className="text-[9px] font-semibold px-1 rounded bg-indigo-500/15 text-indigo-300">v4</span>
                )}
                {ipVersions.includes(6) && (
                  <span className="text-[9px] font-semibold px-1 rounded bg-teal-500/20 text-teal-300">v6</span>
                )}
              </div>
              {vlans.length > 0 && (
                <div className="flex items-center gap-1">
                  {vlans.slice(0, 4).map((v) => (
                    <span
                      key={v.id}
                      className="w-2 h-2 rounded-full"
                      style={{ backgroundColor: v.color || '#6366f1' }}
                      title={`VLAN ${v.vlan_id}`}
                    />
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      <Handle id="right" type="source" position={Position.Right} className="!bg-indigo-400 !w-2 !h-2 !border !border-[var(--surface)] opacity-60 hover:opacity-100" />
      <Handle id="bottom" type="source" position={Position.Bottom} className="!bg-indigo-400 !w-2.5 !h-2.5 !border-2 !border-[var(--surface)]" />
    </div>
  );
};

export const GroupNode: React.FC<NodeProps> = ({ data }) => {
  const color = String(data.color || '#6366f1');
  const dimmed = Boolean(data._dimmed);
  return (
    <div
      className={`w-full h-full rounded-2xl border-2 border-dashed p-3 transition-opacity ${dimmed ? 'opacity-25' : 'opacity-100'}`}
      style={{ borderColor: color, backgroundColor: `${color}12` }}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="text-[11px] font-semibold px-2 py-0.5 rounded inline-block text-white truncate" style={{ backgroundColor: color }}>
          {String(data.label)}
        </div>
        {Boolean(data.subtitle) && (
          <span className="text-[10px] font-mono text-[var(--fg-muted)] truncate">{String(data.subtitle)}</span>
        )}
      </div>
    </div>
  );
};

export const WirelessNode: React.FC<NodeProps> = ({ data, selected }) => {
  const dimmed = Boolean(data._dimmed);
  return (
    <div
      className={`min-w-[165px] rounded-xl border border-violet-500/40 bg-violet-500/10 px-3 py-2 shadow-sm transition-all ${
        selected ? 'ring-2 ring-violet-400/50' : ''
      } ${dimmed ? 'opacity-20' : 'opacity-100'}`}
    >
      <Handle id="top" type="target" position={Position.Top} className="!bg-violet-400 !w-2 !h-2" />
      <div className="flex items-center gap-2">
        <Wifi className="w-4 h-4 text-violet-400 shrink-0" />
        <div className="min-w-0">
          <div className="text-xs font-semibold truncate">{String(data.label)}</div>
          <div className="text-[10px] text-[var(--fg-muted)]">
            {String(data.security)}
            {data.vlan_tag ? ` · VLAN ${data.vlan_tag}` : ''}
          </div>
        </div>
      </div>
    </div>
  );
};

export const VPNNode: React.FC<NodeProps> = ({ data, selected }) => {
  const dimmed = Boolean(data._dimmed);
  return (
    <div
      className={`min-w-[175px] rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 shadow-sm transition-all ${
        selected ? 'ring-2 ring-amber-400/50' : ''
      } ${dimmed ? 'opacity-20' : 'opacity-100'}`}
    >
      <Handle id="top" type="target" position={Position.Top} className="!bg-amber-400 !w-2 !h-2" />
      <div className="flex items-center gap-2">
        <Shield className="w-4 h-4 text-amber-400 shrink-0" />
        <div className="min-w-0">
          <div className="text-xs font-semibold truncate">{String(data.label)}</div>
          <div className="text-[10px] text-[var(--fg-muted)] font-mono truncate">
            {String(data.protocol)} · {String(data.peer_count || 0)} peers
          </div>
        </div>
      </div>
    </div>
  );
};

export const ZoneNode: React.FC<NodeProps> = ({ data, selected }) => {
  const color = String(data.color || '#6366f1');
  return (
    <div
      className="w-full h-full rounded-2xl border-2 border-dashed p-2.5 select-none"
      style={{ borderColor: color, backgroundColor: `${color}14` }}
    >
      <NodeResizer isVisible={selected} minWidth={140} minHeight={90} color={color} />
      <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2 py-0.5 rounded text-white" style={{ backgroundColor: color }}>
        {String(data.label)}
      </div>
      {Boolean(data.text) && (
        <div className="text-[10px] text-[var(--fg-muted)] mt-1.5 whitespace-pre-wrap">{String(data.text)}</div>
      )}
    </div>
  );
};

export const NoteNode: React.FC<NodeProps> = ({ data, selected }) => {
  const color = String(data.color || '#f59e0b');
  return (
    <div
      className="w-full h-full rounded-xl border bg-[var(--surface)] shadow-md overflow-hidden flex flex-col"
      style={{ borderColor: `${color}88` }}
    >
      <NodeResizer isVisible={selected} minWidth={150} minHeight={90} color={color} />
      <div className="px-2.5 py-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-white" style={{ backgroundColor: color }}>
        <StickyNote className="w-3 h-3 shrink-0" />
        <span className="truncate">{String(data.label)}</span>
      </div>
      <div className="p-2.5 text-[11px] text-[var(--fg)] whitespace-pre-wrap overflow-auto flex-1">
        {String(data.text || '')}
      </div>
    </div>
  );
};

export const CANVAS_NODE_TYPES = {
  deviceNode: DeviceNode,
  groupNode: GroupNode,
  wirelessNode: WirelessNode,
  vpnNode: VPNNode,
  zoneNode: ZoneNode,
  noteNode: NoteNode,
};
