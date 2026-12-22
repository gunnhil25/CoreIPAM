import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Background,
  Controls,
  Edge,
  Handle,
  MiniMap,
  Node,
  NodeProps,
  Position,
  ReactFlow,
  useEdgesState,
  useNodesState,
} from '@xyflow/react';
import ELK from 'elkjs/lib/elk.bundled.js';
import { toPng, toSvg } from 'html-to-image';
import { Download, ExternalLink, RefreshCw, Save, Shield, Wifi, Server, Router, Network, HardDrive, Monitor, Cpu } from 'lucide-react';
import { api } from '../api/client';
import { Site, TopologyResponse, VLAN } from '../types';
import { SlideDrawer } from '../components/SlideDrawer';
import { Badge } from '../components/Badge';

const elk = new ELK();

const ROLE_ICON: Record<string, React.FC<{ className?: string }>> = {
  router: Router,
  switch: Network,
  ap: Wifi,
  server: Server,
  nas: HardDrive,
  workstation: Monitor,
  vm: Cpu,
  lxc: Cpu,
};

const DeviceNode: React.FC<NodeProps> = ({ data }) => {
  const Icon = ROLE_ICON[String(data.role)] || Server;
  return (
    <div className="min-w-[180px] rounded-xl border bg-[var(--surface)] shadow-md px-3 py-2.5 hover:border-indigo-500 transition-colors">
      <Handle type="target" position={Position.Top} className="!bg-indigo-500 !w-2 !h-2" />
      <div className="flex items-center gap-2">
        <div className="w-7 h-7 rounded-lg bg-indigo-500/15 text-indigo-400 flex items-center justify-center shrink-0">
          <Icon className="w-3.5 h-3.5" />
        </div>
        <div className="min-w-0">
          <div className="text-xs font-semibold truncate">{String(data.label)}</div>
          <div className="text-[10px] font-mono text-[var(--fg-muted)] truncate">
            {data.primary_ip ? String(data.primary_ip) : String(data.role)}
          </div>
        </div>
      </div>
      <Handle type="source" position={Position.Bottom} className="!bg-indigo-500 !w-2 !h-2" />
    </div>
  );
};

const GroupNode: React.FC<NodeProps> = ({ data }) => (
  <div
    className="w-full h-full rounded-2xl border-2 border-dashed p-3"
    style={{ borderColor: String(data.color || '#6366f1'), backgroundColor: `${String(data.color || '#6366f1')}12` }}
  >
    <div className="text-[11px] font-semibold px-2 py-0.5 rounded inline-block text-white" style={{ backgroundColor: String(data.color || '#6366f1') }}>
      {String(data.label)}
    </div>
  </div>
);

const WirelessNode: React.FC<NodeProps> = ({ data }) => (
  <div className="min-w-[155px] rounded-xl border border-violet-500/40 bg-violet-500/10 px-3 py-2 shadow-sm">
    <Handle type="target" position={Position.Top} className="!bg-violet-400 !w-2 !h-2" />
    <div className="flex items-center gap-2">
      <Wifi className="w-4 h-4 text-violet-400 shrink-0" />
      <div className="min-w-0">
        <div className="text-xs font-semibold truncate">{String(data.label)}</div>
        <div className="text-[10px] text-[var(--fg-muted)]">{String(data.security)}</div>
      </div>
    </div>
  </div>
);

const VPNNode: React.FC<NodeProps> = ({ data }) => (
  <div className="min-w-[165px] rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 shadow-sm">
    <Handle type="target" position={Position.Top} className="!bg-amber-400 !w-2 !h-2" />
    <div className="flex items-center gap-2">
      <Shield className="w-4 h-4 text-amber-400 shrink-0" />
      <div className="min-w-0">
        <div className="text-xs font-semibold truncate">{String(data.label)}</div>
        <div className="text-[10px] text-[var(--fg-muted)] font-mono">{String(data.protocol)}</div>
      </div>
    </div>
  </div>
);

const nodeTypes = {
  deviceNode: DeviceNode,
  groupNode: GroupNode,
  wirelessNode: WirelessNode,
  vpnNode: VPNNode,
};

async function layoutWithElk(rawNodes: Node[], rawEdges: Edge[]): Promise<Node[]> {
  const topLevelNodes = rawNodes.filter((n) => !n.parentId);
  const childrenByParent = new Map<string, Node[]>();
  rawNodes.forEach((n) => {
    if (n.parentId) {
      const list = childrenByParent.get(n.parentId) || [];
      list.push(n);
      childrenByParent.set(n.parentId, list);
    }
  });

  const buildElkNode = (n: Node): any => {
    const kids = childrenByParent.get(n.id) || [];
    if (kids.length > 0) {
      return {
        id: n.id,
        layoutOptions: { 'elk.padding': '[top=42,left=24,bottom=24,right=24]' },
        children: kids.map(buildElkNode),
      };
    }
    return {
      id: n.id,
      width: n.type === 'groupNode' ? 240 : 190,
      height: n.type === 'groupNode' ? 140 : 62,
    };
  };

  const graph = {
    id: 'root',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': 'DOWN',
      'elk.spacing.nodeNode': '48',
      'elk.layered.spacing.nodeNodeBetweenLayers': '72',
    },
    children: topLevelNodes.map(buildElkNode),
    edges: rawEdges.map((e) => ({ id: e.id, sources: [e.source], targets: [e.target] })),
  };

  const laidOut = await elk.layout(graph);
  const posMap = new Map<string, { x: number; y: number; width?: number; height?: number }>();

  const collect = (node: any) => {
    if (node.id !== 'root') {
      posMap.set(node.id, { x: node.x || 0, y: node.y || 0, width: node.width, height: node.height });
    }
    if (node.children) node.children.forEach(collect);
  };
  collect(laidOut);

  return rawNodes.map((n) => {
    const info = posMap.get(n.id);
    if (!info) return n;
    const isGroup = n.type === 'groupNode' || (childrenByParent.get(n.id)?.length || 0) > 0;
    return {
      ...n,
      position: { x: info.x, y: info.y },
      style: isGroup && info.width && info.height ? { width: info.width, height: info.height } : n.style,
    };
  });
}

export const TopologyPage: React.FC = () => {
  const [mode, setMode] = useState<'physical' | 'logical'>('physical');
  const [siteId, setSiteId] = useState('');
  const [vlanId, setVlanId] = useState('');
  const [role, setRole] = useState('');
  const [sites, setSites] = useState<Site[]>([]);
  const [vlans, setVlans] = useState<VLAN[]>([]);
  const [scopeKey, setScopeKey] = useState('');
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [selectedNode, setSelectedNode] = useState<Node | null>(null);
  const [saving, setSaving] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    Promise.all([api.get<Site[]>('/sites'), api.get<VLAN[]>('/vlans')]).then(([s, v]) => {
      setSites(s);
      setVlans(v);
    }).catch(() => {});
  }, []);

  const loadTopology = useCallback(async (forceAutoLayout = false) => {
    const params = new URLSearchParams({ mode });
    if (siteId) params.set('site_id', siteId);
    if (vlanId) params.set('vlan_id', vlanId);
    if (role) params.set('role', role);

    const res = await api.get<TopologyResponse>(`/topology?${params.toString()}`);
    setScopeKey(res.scope_key);

    const rawNodes = res.nodes as Node[];
    const rawEdges = res.edges.map((e) => ({
      ...e,
      style: { stroke: '#6366f1', strokeWidth: 1.5 },
      labelStyle: { fill: 'var(--fg-muted)', fontSize: 10 },
      labelBgStyle: { fill: 'var(--surface)', fillOpacity: 0.9 },
    })) as Edge[];

    if (res.has_saved_layout && !forceAutoLayout) {
      setNodes(rawNodes);
      setEdges(rawEdges);
    } else {
      const positioned = await layoutWithElk(rawNodes, rawEdges);
      setNodes(positioned);
      setEdges(rawEdges);
    }
  }, [mode, siteId, vlanId, role, setNodes, setEdges]);

  useEffect(() => {
    loadTopology(false).catch(() => {});
  }, [loadTopology]);

  const handleSaveLayout = async () => {
    if (!scopeKey) return;
    setSaving(true);
    try {
      await api.put('/topology/layout', {
        mode,
        scope_key: scopeKey,
        positions: nodes.map((n) => ({ node_id: n.id, x: n.position.x, y: n.position.y })),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleResetLayout = async () => {
    if (scopeKey) {
      await api.del(`/topology/layout?mode=${mode}&scope_key=${encodeURIComponent(scopeKey)}`);
    }
    await loadTopology(true);
  };

  const handleExport = async (fmt: 'png' | 'svg') => {
    if (!wrapperRef.current) return;
    const dataUrl = fmt === 'png'
      ? await toPng(wrapperRef.current, { backgroundColor: '#0b0d12' })
      : await toSvg(wrapperRef.current, { backgroundColor: '#0b0d12' });
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `coreipam-topology-${mode}.${fmt}`;
    a.click();
  };

  return (
    <div className="space-y-3 h-[calc(100vh-110px)] flex flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border bg-[var(--surface)] p-0.5 text-xs">
            <button
              onClick={() => setMode('physical')}
              className={`px-3 py-1.5 rounded-md font-medium transition-colors ${mode === 'physical' ? 'bg-indigo-500 text-white' : 'text-[var(--fg-muted)]'}`}
            >
              Physical (L1/L2)
            </button>
            <button
              onClick={() => setMode('logical')}
              className={`px-3 py-1.5 rounded-md font-medium transition-colors ${mode === 'logical' ? 'bg-indigo-500 text-white' : 'text-[var(--fg-muted)]'}`}
            >
              Logical (VLAN / VM)
            </button>
          </div>
          <select value={siteId} onChange={(e) => setSiteId(e.target.value)} className="px-2.5 py-1.5 rounded-lg border bg-[var(--surface)] text-xs">
            <option value="">All sites</option>
            {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <select value={vlanId} onChange={(e) => setVlanId(e.target.value)} className="px-2.5 py-1.5 rounded-lg border bg-[var(--surface)] text-xs">
            <option value="">All VLANs</option>
            {vlans.map((v) => <option key={v.id} value={v.id}>VLAN {v.vlan_id}</option>)}
          </select>
          <select value={role} onChange={(e) => setRole(e.target.value)} className="px-2.5 py-1.5 rounded-lg border bg-[var(--surface)] text-xs">
            <option value="">All roles</option>
            {['router', 'switch', 'ap', 'server', 'vm', 'lxc', 'nas', 'iot', 'workstation'].map((r) => (
              <option key={r} value={r}>{r}</option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1.5 text-xs">
          <button onClick={handleSaveLayout} disabled={saving} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border bg-[var(--surface)] hover:bg-[var(--surface-2)]">
            <Save className="w-3.5 h-3.5" /> Save Layout
          </button>
          <button onClick={handleResetLayout} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border bg-[var(--surface)] hover:bg-[var(--surface-2)]">
            <RefreshCw className="w-3.5 h-3.5" /> Auto-Layout
          </button>
          <button onClick={() => handleExport('png')} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border bg-[var(--surface)] hover:bg-[var(--surface-2)]">
            <Download className="w-3.5 h-3.5" /> PNG
          </button>
          <button onClick={() => handleExport('svg')} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border bg-[var(--surface)] hover:bg-[var(--surface-2)]">
            <Download className="w-3.5 h-3.5" /> SVG
          </button>
        </div>
      </div>

      <div ref={wrapperRef} className="flex-1 rounded-xl border bg-[var(--surface)] overflow-hidden min-h-[420px]">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onNodeClick={(_, node) => setSelectedNode(node)}
          nodeTypes={nodeTypes}
          fitView
        >
          <Background gap={20} size={1} color="var(--border)" />
          <Controls />
          <MiniMap nodeStrokeWidth={2} className="!bg-[var(--surface)] !border" />
        </ReactFlow>
      </div>

      <SlideDrawer
        open={!!selectedNode}
        onClose={() => setSelectedNode(null)}
        title={String(selectedNode?.data?.label || '')}
        subtitle={String(selectedNode?.data?.kind || selectedNode?.data?.role || '')}
      >
        {selectedNode && (
          <div className="space-y-4 text-xs">
            {selectedNode.data.kind === 'device' && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div><div className="text-[var(--fg-muted)]">Role</div><div className="mt-0.5"><Badge label={String(selectedNode.data.role)} tone="static" /></div></div>
                  <div><div className="text-[var(--fg-muted)]">Primary IP</div><div className="font-mono mt-0.5">{String(selectedNode.data.primary_ip || '—')}</div></div>
                  <div><div className="text-[var(--fg-muted)]">Site</div><div className="mt-0.5">{String(selectedNode.data.site_name || '—')}</div></div>
                  <div><div className="text-[var(--fg-muted)]">Rack</div><div className="mt-0.5">{String(selectedNode.data.rack_label || '—')}</div></div>
                </div>
                {Boolean(selectedNode.data.management_url) && (
                  <a
                    href={String(selectedNode.data.management_url)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-500 text-white hover:bg-indigo-600"
                  >
                    Open Management URL <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
                {Array.isArray(selectedNode.data.ips) && selectedNode.data.ips.length > 0 && (
                  <div className="border-t pt-3">
                    <div className="text-[var(--fg-muted)] font-medium mb-2">Assigned IPs</div>
                    <div className="space-y-1.5">
                      {selectedNode.data.ips.map((ip: any) => (
                        <div key={ip.id} className="flex items-center justify-between gap-2 font-mono bg-[var(--surface-2)] rounded px-2.5 py-1.5">
                          <span className="flex items-center gap-1.5 min-w-0">
                            <span className="truncate">{ip.ip_address}</span>
                            {ip.access_url && (
                              <a
                                href={ip.access_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-indigo-400 hover:text-indigo-300 shrink-0"
                                title={ip.access_url}
                              >
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                          </span>
                          <span className="text-[10px] text-[var(--fg-muted)] shrink-0">{ip.interface_name || ip.status}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
            {selectedNode.data.kind === 'wireless' && (
              <div className="space-y-2">
                <div><span className="text-[var(--fg-muted)]">Security:</span> {String(selectedNode.data.security)}</div>
                <div><span className="text-[var(--fg-muted)]">Bands:</span> {Array.isArray(selectedNode.data.bands) ? selectedNode.data.bands.join(', ') : ''}</div>
                {Boolean(selectedNode.data.vlan_tag) && <div><span className="text-[var(--fg-muted)]">VLAN:</span> {String(selectedNode.data.vlan_tag)}</div>}
              </div>
            )}
            {selectedNode.data.kind === 'vpn' && (
              <div className="space-y-2">
                <div><span className="text-[var(--fg-muted)]">Protocol:</span> {String(selectedNode.data.protocol)}</div>
                <div><span className="text-[var(--fg-muted)]">Tunnel Subnet:</span> <span className="font-mono">{String(selectedNode.data.tunnel_subnet || '—')}</span></div>
                <div><span className="text-[var(--fg-muted)]">Endpoint:</span> <span className="font-mono">{String(selectedNode.data.endpoint || '—')}</span></div>
                <div><span className="text-[var(--fg-muted)]">Peers:</span> {String(selectedNode.data.peer_count || 0)}</div>
              </div>
            )}
          </div>
        )}
      </SlideDrawer>
    </div>
  );
};
