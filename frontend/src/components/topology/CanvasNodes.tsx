import React, { useState } from 'react';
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
import { getContrastTextColor } from '../../utils/color';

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

export const CARD_COLOR_SWATCHES = [
  '#6366f1',
  '#0ea5e9',
  '#10b981',
  '#f59e0b',
  '#ef4444',
  '#8b5cf6',
  '#ec4899',
  '#14b8a6',
  '#f97316',
  '#64748b',
];

const VIRTUAL_ROLES = new Set(['vm', 'lxc', 'container', 'docker', 'pod', 'k8s', 'kubernetes', 'virtual', 'jail']);

const ROLE_ACCENT: Record<string, string> = {
  router: 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30',
  switch: 'bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-500/30',
  firewall: 'bg-orange-500/15 text-orange-600 dark:text-orange-400 border-orange-500/30',
  ap: 'bg-violet-500/15 text-violet-600 dark:text-violet-400 border-violet-500/30',
  server: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border-indigo-500/30',
  nas: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
  vm: 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-400 border-cyan-500/40 border-dashed',
  lxc: 'bg-teal-500/15 text-teal-700 dark:text-teal-400 border-teal-500/40 border-dashed',
  container: 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-400 border-cyan-500/40 border-dashed',
  iot: 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30',
  workstation: 'bg-slate-500/20 text-slate-700 dark:text-slate-300 border-slate-500/30',
};

interface DeviceIpItem {
  id: number;
  ip_address: string;
  interface_name?: string | null;
  vlan_tag?: number | null;
  vlan_color?: string | null;
}

export const DEVICE_MIN_WIDTH = 160;
export const DEVICE_MIN_HEIGHT = 60;

export const DeviceNode: React.FC<NodeProps> = ({ data, selected, width, height }) => {
  const [ipsExpanded, setIpsExpanded] = useState(false);

  const role = String(data.role || 'server');
  const isVirtual = VIRTUAL_ROLES.has(role.toLowerCase()) || Boolean(data.parent_device_id);
  const Icon = ROLE_ICON[role.toLowerCase()] || (isVirtual ? Cpu : Server);
  const accent =
    ROLE_ACCENT[role.toLowerCase()] ||
    (isVirtual
      ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-400 border-cyan-500/40 border-dashed'
      : 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border-indigo-500/30');
  const vlans = Array.isArray(data.vlans) ? (data.vlans as Array<{ id: number; vlan_id: number; color: string }>) : [];
  const rawIps = Array.isArray(data.ips) ? (data.ips as DeviceIpItem[]) : [];
  const primaryIp = data.primary_ip ? String(data.primary_ip) : null;

  // Build ordered unique IP list (primary IP first, then any other assigned IPs)
  const orderedIps: DeviceIpItem[] = [];
  const seenIp = new Set<string>();
  if (primaryIp) {
    const match = rawIps.find((ip) => ip.ip_address === primaryIp);
    orderedIps.push(match || { id: -1, ip_address: primaryIp });
    seenIp.add(primaryIp);
  }
  for (const ip of rawIps) {
    if (!seenIp.has(ip.ip_address)) {
      orderedIps.push(ip);
      seenIp.add(ip.ip_address);
    }
  }

  const showIps = data._showIps !== false;
  const dimmed = Boolean(data._dimmed);
  const highlighted = Boolean(data._highlighted);
  const customColor = data.color ? String(data.color) : null;
  const hasCustomSize =
    (typeof width === 'number' && width > 0) || (typeof height === 'number' && height > 0);
  const extraIps = orderedIps.slice(1);
  const allIpsTooltip = orderedIps
    .map((ip) => `${ip.interface_name ? `${ip.interface_name}: ` : ''}${ip.ip_address}${ip.vlan_tag ? ` (VLAN ${ip.vlan_tag})` : ''}`)
    .join('\n');

  return (
    <div
      className={`${hasCustomSize ? 'w-full h-full overflow-hidden flex flex-col justify-center' : 'min-w-[200px] max-w-[240px]'} rounded-xl border ${isVirtual ? 'border-dashed border-cyan-500/45' : ''} bg-[var(--surface)] shadow-md px-3 py-2.5 transition-all ${
        selected || highlighted
          ? 'border-indigo-400 ring-2 ring-indigo-500/40 shadow-indigo-500/20'
          : 'hover:border-indigo-500/70'
      } ${dimmed ? 'opacity-20' : 'opacity-100'}`}
      style={
        customColor
          ? {
              borderColor: selected || highlighted ? undefined : `${customColor}99`,
              background: `linear-gradient(135deg, ${customColor}24 0%, var(--surface) 65%)`,
              boxShadow: selected || highlighted ? undefined : `inset 3px 0 0 0 ${customColor}`,
            }
          : undefined
      }
    >
      <NodeResizer
        isVisible={Boolean(selected && data._canEdit !== false)}
        minWidth={DEVICE_MIN_WIDTH}
        minHeight={DEVICE_MIN_HEIGHT}
        color={customColor || '#6366f1'}
      />
      <Handle id="top" type="source" position={Position.Top} className="canvas-handle" />
      <Handle id="right" type="source" position={Position.Right} className="canvas-handle" />
      <Handle id="bottom" type="source" position={Position.Bottom} className="canvas-handle" />
      <Handle id="left" type="source" position={Position.Left} className="canvas-handle" />
      <div className="flex items-start gap-2.5">
        <div
          className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 mt-0.5 ${customColor ? '' : accent}`}
          style={
            customColor
              ? {
                  backgroundColor: `${customColor}26`,
                  borderColor: `${customColor}66`,
                  color: customColor,
                }
              : undefined
          }
        >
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

          {showIps && orderedIps.length > 0 ? (
            <div className="mt-0.5">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-[10px] font-mono text-[var(--fg-muted)] truncate" title={allIpsTooltip}>
                  {orderedIps[0].ip_address}
                </span>
                {extraIps.length > 0 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setIpsExpanded((v) => !v);
                    }}
                    title={allIpsTooltip}
                    className="nodrag nopan text-[9px] font-mono font-semibold px-1.5 py-0.2 rounded bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/30 border border-indigo-500/30 shrink-0"
                  >
                    {ipsExpanded ? '−' : `+${extraIps.length}`}
                  </button>
                )}
              </div>
              {ipsExpanded && extraIps.length > 0 && (
                <div className="mt-1.5 pt-1.5 border-t border-[var(--border)] space-y-0.5">
                  {extraIps.map((ip) => (
                    <div key={ip.id} className="flex items-center justify-between gap-1.5 text-[9.5px] font-mono text-[var(--fg-muted)]">
                      <span className="truncate">{ip.ip_address}</span>
                      {ip.interface_name && (
                        <span className="text-[8.5px] opacity-75 shrink-0">{ip.interface_name}</span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="text-[10px] text-[var(--fg-muted)] truncate mt-0.5">{role}</div>
          )}

          {vlans.length > 0 && (
            <div className="flex items-center gap-1 mt-1.5">
              {vlans.slice(0, 5).map((v) => (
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
      </div>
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
        <div
          className="text-[11px] font-semibold px-2 py-0.5 rounded inline-block truncate"
          style={{ backgroundColor: color, color: getContrastTextColor(color) }}
        >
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
      className={`min-w-[180px] rounded-xl border border-violet-500/40 bg-violet-500/10 px-3 py-2 shadow-sm transition-all ${
        selected ? 'ring-2 ring-violet-400/50' : ''
      } ${dimmed ? 'opacity-20' : 'opacity-100'}`}
    >
      <Handle id="top" type="target" position={Position.Top} className="canvas-handle" />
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
      className={`min-w-[180px] rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 shadow-sm transition-all ${
        selected ? 'ring-2 ring-amber-400/50' : ''
      } ${dimmed ? 'opacity-20' : 'opacity-100'}`}
    >
      <Handle id="top" type="target" position={Position.Top} className="canvas-handle" />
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
      <NodeResizer isVisible={Boolean(selected && data._canEdit !== false)} minWidth={140} minHeight={90} color={color} />
      <div
        className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2 py-0.5 rounded"
        style={{ backgroundColor: color, color: getContrastTextColor(color) }}
      >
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
      <NodeResizer isVisible={Boolean(selected && data._canEdit !== false)} minWidth={150} minHeight={90} color={color} />
      <div
        className="px-2.5 py-1.5 flex items-center gap-1.5 text-[11px] font-semibold"
        style={{ backgroundColor: color, color: getContrastTextColor(color) }}
      >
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
  deviceNode: React.memo(DeviceNode),
  groupNode: React.memo(GroupNode),
  wirelessNode: React.memo(WirelessNode),
  vpnNode: React.memo(VPNNode),
  zoneNode: React.memo(ZoneNode),
  noteNode: React.memo(NoteNode),
};
