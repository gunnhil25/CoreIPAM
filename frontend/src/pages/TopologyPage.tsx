import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  Connection,
  ConnectionMode,
  Controls,
  Edge,
  MiniMap,
  Node,
  ReactFlow,
  ReactFlowProvider,
  reconnectEdge,
  SelectionMode,
  useEdgesState,
  useNodesState,
  useReactFlow,
} from '@xyflow/react';
import ELK from 'elkjs/lib/elk.bundled.js';
import { toPng, toSvg } from 'html-to-image';
import {
  Bookmark,
  Crosshair,
  Download,
  Eye,
  Hand,
  MousePointer2,
  Plus,
  RefreshCw,
  Save,
  Search,
  SquareDashed,
  StickyNote,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import {
  AnnotationKind,
  LayoutDirection,
  Site,
  TopologyAnnotation,
  TopologyMode,
  TopologyResponse,
  TopologyView,
  VLAN,
} from '../types';
import { CANVAS_NODE_TYPES } from '../components/topology/CanvasNodes';
import { CanvasInspector } from '../components/topology/CanvasInspector';
import {
  AddAnnotationModal,
  ConnectLinkModal,
  QuickAddDeviceModal,
  SaveViewModal,
} from '../components/topology/CanvasModals';

const elk = new ELK();

function styleEdge(e: Edge, showLabels: boolean, layoutDir: LayoutDirection, canEdit: boolean): Edge {
  const linkType = String(e.data?.link_type || 'ethernet');
  const speed = String(e.data?.speed || '').toUpperCase();
  const isHighSpeed = speed.includes('10G') || speed.includes('25G') || speed.includes('40G') || speed.includes('100G');

  let stroke = '#6366f1';
  let strokeWidth = isHighSpeed ? 2.8 : 1.7;
  let strokeDasharray: string | undefined;

  if (linkType === 'fiber') {
    stroke = '#06b6d4';
    strokeWidth = isHighSpeed ? 3 : 2.2;
  } else if (linkType === 'wireless') {
    stroke = '#a855f7';
    strokeDasharray = '5 4';
  } else if (linkType === 'vpn') {
    stroke = '#f59e0b';
    strokeWidth = 2.2;
    strokeDasharray = '6 4';
  } else if (linkType === 'virtual') {
    stroke = '#10b981';
    strokeDasharray = '4 4';
  }

  const isLeafTarget = e.data?.kind === 'wireless' || e.data?.kind === 'vpn';
  const defaultSourceHandle = layoutDir === 'RIGHT' ? 'right' : 'bottom';
  const defaultTargetHandle = isLeafTarget ? 'top' : layoutDir === 'RIGHT' ? 'left' : 'top';

  return {
    ...e,
    sourceHandle: e.sourceHandle ?? defaultSourceHandle,
    targetHandle: e.targetHandle ?? defaultTargetHandle,
    reconnectable: e.data?.kind === 'link' && canEdit,
    label: showLabels ? e.label : undefined,
    style: { stroke, strokeWidth, ...(strokeDasharray ? { strokeDasharray } : {}) },
    labelStyle: { fill: 'var(--fg)', fontSize: 10, fontWeight: 500 },
    labelBgStyle: { fill: 'var(--surface)', fillOpacity: 0.92 },
    labelBgPadding: [5, 3] as [number, number],
    labelBgBorderRadius: 4,
  };
}

function annotationToNode(a: TopologyAnnotation): Node {
  return {
    id: `ann-${a.id}`,
    type: a.kind === 'note' ? 'noteNode' : 'zoneNode',
    position: { x: a.x, y: a.y },
    style: { width: a.width, height: a.height },
    zIndex: a.kind === 'zone' ? -10 : 5,
    data: {
      kind: a.kind,
      annotation_id: a.id,
      label: a.label,
      text: a.text || '',
      color: a.color,
    },
  };
}

async function layoutWithElk(
  rawNodes: Node[],
  rawEdges: Edge[],
  direction: LayoutDirection
): Promise<Node[]> {
  const layoutNodes = rawNodes.filter((n) => n.type !== 'zoneNode' && n.type !== 'noteNode');
  const annotationNodes = rawNodes.filter((n) => n.type === 'zoneNode' || n.type === 'noteNode');

  const topLevelNodes = layoutNodes.filter((n) => !n.parentId);
  const childrenByParent = new Map<string, Node[]>();
  layoutNodes.forEach((n) => {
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
        layoutOptions: { 'elk.padding': '[top=46,left=24,bottom=24,right=24]' },
        children: kids.map(buildElkNode),
      };
    }
    return {
      id: n.id,
      width: n.type === 'groupNode' ? 250 : 210,
      height: n.type === 'groupNode' ? 140 : 78,
    };
  };

  const layoutOptions: Record<string, string> =
    direction === 'COMPACT'
      ? {
          'elk.algorithm': 'box',
          'elk.spacing.nodeNode': '32',
        }
      : {
          'elk.algorithm': 'layered',
          'elk.direction': direction,
          'elk.spacing.nodeNode': '48',
          'elk.layered.spacing.nodeNodeBetweenLayers': '76',
        };

  const graph = {
    id: 'root',
    layoutOptions,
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

  const positioned = layoutNodes.map((n) => {
    const info = posMap.get(n.id);
    if (!info) return n;
    const isGroup = n.type === 'groupNode' || (childrenByParent.get(n.id)?.length || 0) > 0;
    return {
      ...n,
      position: { x: info.x, y: info.y },
      style: isGroup && info.width && info.height ? { width: info.width, height: info.height } : n.style,
    };
  });

  return [...annotationNodes, ...positioned];
}

const TopologyCanvasInner: React.FC = () => {
  const { user } = useAuth();
  const canEdit = user?.role === 'admin' || user?.role === 'editor';
  const { fitView } = useReactFlow();

  const [mode, setMode] = useState<TopologyMode>('physical');
  const [layoutDir, setLayoutDir] = useState<LayoutDirection>('DOWN');
  const [siteId, setSiteId] = useState('');
  const [vlanId, setVlanId] = useState('');
  const [role, setRole] = useState('');
  const [ipStack, setIpStack] = useState<'all' | 'v4' | 'v6' | 'dual'>('all');

  const [showIps, setShowIps] = useState(true);
  const [showWireless, setShowWireless] = useState(true);
  const [showVpns, setShowVpns] = useState(true);
  const [showZones, setShowZones] = useState(true);
  const [showEdgeLabels, setShowEdgeLabels] = useState(true);
  const [dragMode, setDragMode] = useState<'select' | 'pan'>('select');
  const [focusNodeId, setFocusNodeId] = useState<string | null>(null);

  const [canvasSearch, setCanvasSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);

  const [sites, setSites] = useState<Site[]>([]);
  const [vlans, setVlans] = useState<VLAN[]>([]);
  const [views, setViews] = useState<TopologyView[]>([]);
  const [activeViewId, setActiveViewId] = useState('');

  const [scopeKey, setScopeKey] = useState('');
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const nodesRef = useRef<Node[]>([]);
  nodesRef.current = nodes;
  const [selectedNode, setSelectedNode] = useState<Node | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<Edge | null>(null);
  const [saving, setSaving] = useState(false);

  // Modals
  const [connectPair, setConnectPair] = useState<{
    source: { id: number; label: string };
    target: { id: number; label: string };
    sourceHandle?: string | null;
    targetHandle?: string | null;
  } | null>(null);
  const [addDeviceOpen, setAddDeviceOpen] = useState(false);
  const [addAnnKind, setAddAnnKind] = useState<AnnotationKind | null>(null);
  const [saveViewOpen, setSaveViewOpen] = useState(false);

  const wrapperRef = useRef<HTMLDivElement>(null);

  const loadMeta = useCallback(async () => {
    const [s, v, tv] = await Promise.all([
      api.get<Site[]>('/sites'),
      api.get<VLAN[]>('/vlans'),
      api.get<TopologyView[]>('/topology/views'),
    ]);
    setSites(s);
    setVlans(v);
    setViews(tv);
  }, []);

  useEffect(() => {
    loadMeta().catch(() => {});
  }, [loadMeta]);

  const loadTopology = useCallback(
    async (
      forceAutoLayout = false,
      overridePositions?: Record<string, { x: number; y: number }>,
      overrideDir?: LayoutDirection
    ) => {
      const params = new URLSearchParams({ mode });
      if (siteId) params.set('site_id', siteId);
      if (vlanId) params.set('vlan_id', vlanId);
      if (role) params.set('role', role);

      const res = await api.get<TopologyResponse>(`/topology?${params.toString()}`);
      setScopeKey(res.scope_key);

      let rawNodes = res.nodes as Node[];
      let rawEdges = res.edges as Edge[];

      // Client-side layer & IP stack filtering
      if (!showWireless) {
        rawNodes = rawNodes.filter((n) => n.type !== 'wirelessNode');
      }
      if (!showVpns) {
        rawNodes = rawNodes.filter((n) => n.type !== 'vpnNode');
      }
      if (ipStack !== 'all') {
        rawNodes = rawNodes.filter((n) => {
          if (n.type !== 'deviceNode') return true;
          const vers = Array.isArray(n.data?.ip_versions) ? (n.data.ip_versions as number[]) : [];
          if (ipStack === 'v4') return vers.includes(4);
          if (ipStack === 'v6') return vers.includes(6);
          return vers.includes(4) && vers.includes(6);
        });
      }

      const activeDir = overrideDir || layoutDir;
      const visibleIds = new Set(rawNodes.map((n) => n.id));
      rawEdges = rawEdges
        .filter((e) => visibleIds.has(e.source) && visibleIds.has(e.target))
        .map((e) => styleEdge(e, showEdgeLabels, activeDir, canEdit));

      const annNodes = showZones ? (res.annotations || []).map(annotationToNode) : [];
      const combined = [...annNodes, ...rawNodes];

      if (overridePositions && Object.keys(overridePositions).length > 0) {
        const missingNodes = combined.filter(
          (n) => n.type !== 'zoneNode' && n.type !== 'noteNode' && !overridePositions[n.id]
        );
        let fallbackMap = new Map<string, { x: number; y: number }>();
        if (missingNodes.length > 0) {
          const positionedAll = await layoutWithElk(combined, rawEdges, overrideDir || layoutDir);
          positionedAll.forEach((n) => fallbackMap.set(n.id, n.position));
        }
        const applied = combined.map((n) => {
          if (overridePositions[n.id]) {
            return { ...n, position: overridePositions[n.id] };
          }
          const fb = fallbackMap.get(n.id);
          return fb ? { ...n, position: fb } : n;
        });
        setNodes(applied);
        setEdges(rawEdges);
        return;
      }

      if (res.has_saved_layout && !forceAutoLayout) {
        // If some nodes don't have saved coords yet, compute fallback positions only for them
        const unsaved = combined.filter(
          (n) =>
            n.type !== 'zoneNode' &&
            n.type !== 'noteNode' &&
            n.position.x === 0 &&
            n.position.y === 0
        );
        if (unsaved.length > 0 && unsaved.length < rawNodes.length) {
          const positionedAll = await layoutWithElk(combined, rawEdges, overrideDir || layoutDir);
          const posById = new Map(positionedAll.map((n) => [n.id, n.position]));
          setNodes(
            combined.map((n) =>
              n.position.x === 0 && n.position.y === 0 && posById.has(n.id)
                ? { ...n, position: posById.get(n.id)! }
                : n
            )
          );
        } else {
          setNodes(combined);
        }
        setEdges(rawEdges);
      } else {
        const positioned = await layoutWithElk(combined, rawEdges, overrideDir || layoutDir);
        setNodes(positioned);
        setEdges(rawEdges);
      }
    },
    [mode, siteId, vlanId, role, ipStack, showWireless, showVpns, showZones, showEdgeLabels, layoutDir, canEdit, setNodes, setEdges]
  );

  useEffect(() => {
    loadTopology(false).catch(() => {});
  }, [loadTopology]);

  // Compute focus/spotlight visual state & IP visibility flag
  const { displayNodes, displayEdges } = useMemo(() => {
    if (!focusNodeId) {
      return {
        displayNodes: nodes.map((n) =>
          n.type === 'deviceNode' ? { ...n, data: { ...n.data, _showIps: showIps } } : n
        ),
        displayEdges: edges,
      };
    }
    const neighborIds = new Set<string>([focusNodeId]);
    const connectedEdgeIds = new Set<string>();
    edges.forEach((e) => {
      if (e.source === focusNodeId || e.target === focusNodeId) {
        neighborIds.add(e.source);
        neighborIds.add(e.target);
        connectedEdgeIds.add(e.id);
      }
    });
    const dNodes = nodes.map((n) => {
      if (n.type === 'zoneNode' || n.type === 'noteNode' || n.type === 'groupNode') {
        return { ...n, data: { ...n.data, _dimmed: false, _highlighted: false } };
      }
      const inFocus = neighborIds.has(n.id);
      return {
        ...n,
        data: {
          ...n.data,
          _showIps: showIps,
          _dimmed: !inFocus,
          _highlighted: n.id === focusNodeId,
        },
      };
    });
    const dEdges = edges.map((e) => ({
      ...e,
      style: {
        ...e.style,
        opacity: connectedEdgeIds.has(e.id) ? 1 : 0.12,
      },
    }));
    return { displayNodes: dNodes, displayEdges: dEdges };
  }, [nodes, edges, focusNodeId, showIps]);

  const searchMatches = useMemo(() => {
    const q = canvasSearch.trim().toLowerCase();
    if (!q) return [];
    return nodes
      .filter((n) => n.type === 'deviceNode' || n.type === 'wirelessNode' || n.type === 'vpnNode')
      .filter((n) => {
        const label = String(n.data?.label || '').toLowerCase();
        const ip = String(n.data?.primary_ip || '').toLowerCase();
        const roleStr = String(n.data?.role || '').toLowerCase();
        return label.includes(q) || ip.includes(q) || roleStr.includes(q);
      })
      .slice(0, 8);
  }, [nodes, canvasSearch]);

  const jumpToNode = (node: Node) => {
    setSearchOpen(false);
    setCanvasSearch(String(node.data?.label || ''));
    setFocusNodeId(node.id);
    setSelectedNode(node);
    setSelectedEdge(null);
    fitView({ nodes: [{ id: node.id }], duration: 450, padding: 0.7 });
  };

  const handleConnect = useCallback(
    (conn: Connection) => {
      if (!canEdit || !conn.source || !conn.target || conn.source === conn.target) return;
      const srcNode = nodes.find((n) => n.id === conn.source);
      const dstNode = nodes.find((n) => n.id === conn.target);
      if (srcNode?.data?.kind === 'device' && dstNode?.data?.kind === 'device') {
        setConnectPair({
          source: { id: Number(srcNode.data.device_id), label: String(srcNode.data.label) },
          target: { id: Number(dstNode.data.device_id), label: String(dstNode.data.label) },
          sourceHandle: conn.sourceHandle ?? null,
          targetHandle: conn.targetHandle ?? null,
        });
      }
    },
    [canEdit, nodes]
  );

  const reloadPreservingPositions = useCallback(async () => {
    const currentPositions: Record<string, { x: number; y: number }> = {};
    nodesRef.current.forEach((n) => {
      if (n.type !== 'zoneNode' && n.type !== 'noteNode') {
        currentPositions[n.id] = { x: n.position.x, y: n.position.y };
      }
    });
    await loadTopology(false, currentPositions);
  }, [loadTopology]);

  const handleReconnect = useCallback(
    async (oldEdge: Edge, newConnection: Connection) => {
      if (!canEdit || oldEdge.data?.kind !== 'link' || !oldEdge.data?.link_id) return;
      if (!newConnection.source || !newConnection.target || newConnection.source === newConnection.target) return;
      const srcNode = nodesRef.current.find((n) => n.id === newConnection.source);
      const dstNode = nodesRef.current.find((n) => n.id === newConnection.target);
      if (srcNode?.data?.kind !== 'device' || dstNode?.data?.kind !== 'device') return;

      setEdges((els) => reconnectEdge(oldEdge, newConnection, els));
      try {
        await api.put(`/links/${oldEdge.data.link_id}`, {
          source_device_id: Number(srcNode.data.device_id),
          target_device_id: Number(dstNode.data.device_id),
          source_handle: newConnection.sourceHandle || null,
          target_handle: newConnection.targetHandle || null,
        });
      } catch {
        await reloadPreservingPositions();
      }
    },
    [canEdit, setEdges, reloadPreservingPositions]
  );

  const persistMovedNodes = useCallback(
    async (movedNodes: Node[]) => {
      if (!canEdit || movedNodes.length === 0) return;
      const movedMap = new Map(movedNodes.map((n) => [n.id, n]));

      // Persist any moved annotations (zones / notes)
      const movedAnns = movedNodes.filter(
        (n) => (n.type === 'zoneNode' || n.type === 'noteNode') && n.data?.annotation_id
      );
      for (const ann of movedAnns) {
        const width = typeof ann.measured?.width === 'number' ? ann.measured.width : undefined;
        const height = typeof ann.measured?.height === 'number' ? ann.measured.height : undefined;
        await api.put(`/topology/annotations/${ann.data.annotation_id}`, {
          x: ann.position.x,
          y: ann.position.y,
          ...(width ? { width } : {}),
          ...(height ? { height } : {}),
        }).catch(() => {});
      }

      // Auto-save all device/group node positions if any non-annotation node moved
      const hasLayoutMove = movedNodes.some((n) => n.type !== 'zoneNode' && n.type !== 'noteNode');
      if (hasLayoutMove && scopeKey) {
        const deviceOrGroupNodes = nodesRef.current.filter((n) => n.type !== 'zoneNode' && n.type !== 'noteNode');
        const positions = deviceOrGroupNodes.map((n) => {
          const updated = movedMap.get(n.id) || n;
          return { node_id: n.id, x: updated.position.x, y: updated.position.y };
        });
        await api.put('/topology/layout', { mode, scope_key: scopeKey, positions }).catch(() => {});
      }
    },
    [canEdit, mode, scopeKey]
  );

  const handleNodeDragStop = useCallback(
    async (_: any, node: Node, draggedNodes: Node[]) => {
      await persistMovedNodes(draggedNodes && draggedNodes.length > 0 ? draggedNodes : [node]);
    },
    [persistMovedNodes]
  );

  const handleSelectionDragStop = useCallback(
    async (_: any, draggedNodes: Node[]) => {
      await persistMovedNodes(draggedNodes);
    },
    [persistMovedNodes]
  );

  const handleSaveLayout = async () => {
    if (!scopeKey) return;
    setSaving(true);
    try {
      const deviceOrGroupNodes = nodes.filter((n) => n.type !== 'zoneNode' && n.type !== 'noteNode');
      await api.put('/topology/layout', {
        mode,
        scope_key: scopeKey,
        positions: deviceOrGroupNodes.map((n) => ({ node_id: n.id, x: n.position.x, y: n.position.y })),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleResetLayout = async () => {
    if (scopeKey && canEdit) {
      await api.del(`/topology/layout?mode=${mode}&scope_key=${encodeURIComponent(scopeKey)}`);
    }
    await loadTopology(true);
  };

  const handleDirectionChange = async (dir: LayoutDirection) => {
    setLayoutDir(dir);
    await loadTopology(true, undefined, dir);
  };

  const handleLoadSavedView = async (viewId: string) => {
    setActiveViewId(viewId);
    if (!viewId) return;
    const view = views.find((v) => String(v.id) === viewId);
    if (!view) return;
    setMode(view.view_mode);
    setLayoutDir(view.layout_direction);
    setSiteId(String(view.filters?.site_id || ''));
    setVlanId(String(view.filters?.vlan_id || ''));
    setRole(String(view.filters?.role || ''));
    setIpStack((view.filters?.ip_stack as any) || 'all');
    if (typeof view.filters?.show_wireless === 'boolean') setShowWireless(view.filters.show_wireless);
    if (typeof view.filters?.show_vpns === 'boolean') setShowVpns(view.filters.show_vpns);
    if (typeof view.filters?.show_zones === 'boolean') setShowZones(view.filters.show_zones);
    setTimeout(() => {
      loadTopology(false, view.positions, view.layout_direction).catch(() => {});
    }, 50);
  };

  const handleSaveNamedView = async (name: string, description: string) => {
    const posMap: Record<string, { x: number; y: number }> = {};
    nodes.forEach((n) => {
      posMap[n.id] = { x: n.position.x, y: n.position.y };
    });
    await api.post('/topology/views', {
      name,
      description: description || null,
      view_mode: mode,
      layout_direction: layoutDir,
      filters: {
        site_id: siteId,
        vlan_id: vlanId,
        role,
        ip_stack: ipStack,
        show_wireless: showWireless,
        show_vpns: showVpns,
        show_zones: showZones,
      },
      positions: posMap,
      annotations: [],
    });
    await loadMeta();
  };

  const handleDeleteNamedView = async (id: number) => {
    await api.del(`/topology/views/${id}`);
    if (String(id) === activeViewId) setActiveViewId('');
    await loadMeta();
  };

  const handleExport = async (fmt: 'png' | 'svg') => {
    if (!wrapperRef.current) return;
    const dataUrl =
      fmt === 'png'
        ? await toPng(wrapperRef.current, { backgroundColor: '#0b0d12' })
        : await toSvg(wrapperRef.current, { backgroundColor: '#0b0d12' });
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `coreipam-canvas-${mode}.${fmt}`;
    a.click();
  };

  const deviceCount = nodes.filter((n) => n.type === 'deviceNode').length;

  return (
    <div className="space-y-2.5 h-[calc(100vh-104px)] flex flex-col">
      {/* Primary Canvas Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {/* View Mode Switcher */}
          <div className="inline-flex rounded-lg border bg-[var(--surface)] p-0.5 text-xs">
            {(
              [
                ['physical', 'Physical'],
                ['logical', 'VLAN / VM'],
                ['rack', 'Rack'],
                ['site', 'Site'],
              ] as [TopologyMode, string][]
            ).map(([m, label]) => (
              <button
                key={m}
                onClick={() => { setMode(m); setFocusNodeId(null); }}
                className={`px-2.5 py-1.5 rounded-md font-medium transition-colors ${
                  mode === m ? 'bg-indigo-500 text-white' : 'text-[var(--fg-muted)] hover:text-[var(--fg)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Layout Direction */}
          <div className="inline-flex rounded-lg border bg-[var(--surface)] p-0.5 text-xs">
            {(
              [
                ['DOWN', 'Top-Down'],
                ['RIGHT', 'Left-Right'],
                ['COMPACT', 'Compact'],
              ] as [LayoutDirection, string][]
            ).map(([dir, label]) => (
              <button
                key={dir}
                onClick={() => handleDirectionChange(dir)}
                className={`px-2 py-1.5 rounded-md font-medium transition-colors ${
                  layoutDir === dir ? 'bg-[var(--surface-2)] text-[var(--fg)]' : 'text-[var(--fg-muted)] hover:text-[var(--fg)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Saved Views Picker */}
          <div className="inline-flex items-center gap-1">
            <select
              value={activeViewId}
              onChange={(e) => handleLoadSavedView(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border bg-[var(--surface)] text-xs max-w-[165px]"
              title="Load a saved canvas view"
            >
              <option value="">Saved Views ({views.length})</option>
              {views.map((v) => (
                <option key={v.id} value={v.id}>{v.name}</option>
              ))}
            </select>
            <button
              onClick={() => setSaveViewOpen(true)}
              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border bg-[var(--surface)] hover:bg-[var(--surface-2)] text-xs"
              title="Save or manage named views"
            >
              <Bookmark className="w-3.5 h-3.5 text-indigo-400" />
            </button>
          </div>
        </div>

        {/* Right Action Controls */}
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {canEdit && (
            <>
              <button
                onClick={() => setAddDeviceOpen(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white font-medium"
              >
                <Plus className="w-3.5 h-3.5" /> Device
              </button>
              <button
                onClick={() => setAddAnnKind('zone')}
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border bg-[var(--surface)] hover:bg-[var(--surface-2)]"
                title="Add colored boundary zone"
              >
                <SquareDashed className="w-3.5 h-3.5 text-sky-400" /> Zone
              </button>
              <button
                onClick={() => setAddAnnKind('note')}
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border bg-[var(--surface)] hover:bg-[var(--surface-2)]"
                title="Add sticky note"
              >
                <StickyNote className="w-3.5 h-3.5 text-amber-400" /> Note
              </button>
              <button
                onClick={handleSaveLayout}
                disabled={saving}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border bg-[var(--surface)] hover:bg-[var(--surface-2)]"
              >
                <Save className="w-3.5 h-3.5" /> Save
              </button>
            </>
          )}
          <button
            onClick={handleResetLayout}
            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border bg-[var(--surface)] hover:bg-[var(--surface-2)]"
            title="Auto-layout nodes"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => handleExport('png')}
            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border bg-[var(--surface)] hover:bg-[var(--surface-2)]"
          >
            <Download className="w-3.5 h-3.5" /> PNG
          </button>
          <button
            onClick={() => handleExport('svg')}
            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border bg-[var(--surface)] hover:bg-[var(--surface-2)]"
          >
            <Download className="w-3.5 h-3.5" /> SVG
          </button>
        </div>
      </div>

      {/* Secondary Search, Filters & Layer Toggles */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          {/* In-canvas Search & Jump */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[var(--fg-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              value={canvasSearch}
              onChange={(e) => { setCanvasSearch(e.target.value); setSearchOpen(true); }}
              onFocus={() => setSearchOpen(true)}
              placeholder="Jump to node / IP..."
              className="pl-8 pr-6 py-1.5 w-48 rounded-lg border bg-[var(--surface)] text-xs outline-none focus:border-indigo-500"
            />
            {canvasSearch && (
              <button
                onClick={() => { setCanvasSearch(''); setSearchOpen(false); }}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--fg-muted)] hover:text-[var(--fg)]"
              >
                <X className="w-3 h-3" />
              </button>
            )}
            {searchOpen && searchMatches.length > 0 && (
              <div className="absolute left-0 top-full mt-1 w-64 rounded-xl border bg-[var(--surface)] shadow-xl z-30 py-1 max-h-60 overflow-y-auto">
                {searchMatches.map((m) => (
                  <button
                    key={m.id}
                    onClick={() => jumpToNode(m)}
                    className="w-full px-3 py-1.5 text-left hover:bg-[var(--surface-2)] flex items-center justify-between gap-2"
                  >
                    <span className="font-medium truncate">{String(m.data?.label)}</span>
                    <span className="text-[10px] font-mono text-[var(--fg-muted)] shrink-0">
                      {String(m.data?.primary_ip || m.data?.role || m.data?.kind)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <select value={siteId} onChange={(e) => setSiteId(e.target.value)} className="px-2 py-1.5 rounded-lg border bg-[var(--surface)]">
            <option value="">All sites</option>
            {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <select value={vlanId} onChange={(e) => setVlanId(e.target.value)} className="px-2 py-1.5 rounded-lg border bg-[var(--surface)]">
            <option value="">All VLANs</option>
            {vlans.map((v) => <option key={v.id} value={v.id}>VLAN {v.vlan_id}</option>)}
          </select>
          <select value={role} onChange={(e) => setRole(e.target.value)} className="px-2 py-1.5 rounded-lg border bg-[var(--surface)]">
            <option value="">All roles</option>
            {['router', 'switch', 'ap', 'server', 'vm', 'lxc', 'nas', 'iot', 'workstation'].map((r) => (
              <option key={r} value={r}>{r}</option>
            ))}
          </select>
          <select value={ipStack} onChange={(e) => setIpStack(e.target.value as any)} className="px-2 py-1.5 rounded-lg border bg-[var(--surface)]">
            <option value="all">All IP stacks</option>
            <option value="v4">IPv4</option>
            <option value="v6">IPv6</option>
            <option value="dual">Dual-Stack (v4+v6)</option>
          </select>
        </div>

        {/* Layer Toggles & Focus indicator */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex rounded-md border bg-[var(--surface)] p-0.5">
            <button
              onClick={() => setDragMode('select')}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded transition-colors ${
                dragMode === 'select' ? 'bg-indigo-500 text-white' : 'text-[var(--fg-muted)] hover:text-[var(--fg)]'
              }`}
              title="Drag to box-select multiple cards (middle/right-drag to pan)"
            >
              <MousePointer2 className="w-3 h-3" /> Select
            </button>
            <button
              onClick={() => setDragMode('pan')}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded transition-colors ${
                dragMode === 'pan' ? 'bg-indigo-500 text-white' : 'text-[var(--fg-muted)] hover:text-[var(--fg)]'
              }`}
              title="Drag to pan canvas (hold Shift + drag to box-select)"
            >
              <Hand className="w-3 h-3" /> Pan
            </button>
          </div>
          {focusNodeId && (
            <button
              onClick={() => setFocusNodeId(null)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-indigo-500/20 text-indigo-300 border border-indigo-500/40"
            >
              <Crosshair className="w-3 h-3" /> Clear Focus <X className="w-3 h-3" />
            </button>
          )}
          {[
            ['IPs', showIps, () => setShowIps((v) => !v)],
            ['Wi-Fi', showWireless, () => setShowWireless((v) => !v)],
            ['VPN', showVpns, () => setShowVpns((v) => !v)],
            ['Zones', showZones, () => setShowZones((v) => !v)],
            ['Labels', showEdgeLabels, () => setShowEdgeLabels((v) => !v)],
          ].map(([label, active, toggle]) => (
            <button
              key={String(label)}
              onClick={toggle as () => void}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border transition-colors ${
                active
                  ? 'bg-indigo-500/15 border-indigo-500/40 text-indigo-300'
                  : 'bg-[var(--surface)] text-[var(--fg-muted)]'
              }`}
            >
              <Eye className="w-3 h-3" /> {String(label)}
            </button>
          ))}
        </div>
      </div>

      {/* Main Canvas */}
      <div ref={wrapperRef} className="relative flex-1 rounded-xl border bg-[var(--surface)] overflow-hidden min-h-[420px]">
        <ReactFlow
          nodes={displayNodes}
          edges={displayEdges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={handleConnect}
          onReconnect={handleReconnect}
          edgesReconnectable={canEdit}
          onNodeDragStop={handleNodeDragStop}
          onSelectionDragStop={handleSelectionDragStop}
          selectionOnDrag={dragMode === 'select'}
          selectionMode={SelectionMode.Partial}
          panOnDrag={dragMode === 'pan' ? true : [1, 2]}
          multiSelectionKeyCode={['Shift', 'Meta', 'Control']}
          connectionMode={ConnectionMode.Loose}
          onNodeClick={(_, node) => {
            setSelectedNode(node);
            setSelectedEdge(null);
            setSearchOpen(false);
          }}
          onEdgeClick={(_, edge) => {
            setSelectedEdge(edge);
            setSelectedNode(null);
            setSearchOpen(false);
          }}
          onPaneClick={() => {
            setSearchOpen(false);
            setFocusNodeId(null);
          }}
          nodeTypes={CANVAS_NODE_TYPES}
          fitView
        >
          <Background gap={20} size={1} color="var(--border)" />
          <Controls />
          <MiniMap nodeStrokeWidth={2} className="!bg-[var(--surface)] !border" />
        </ReactFlow>

        {/* Bottom-left Legend & Stats HUD */}
        <div className="pointer-events-none absolute bottom-3 left-14 hidden sm:flex items-center gap-3 px-3 py-1.5 rounded-lg border bg-[var(--surface)]/90 backdrop-blur text-[10px] text-[var(--fg-muted)]">
          <span className="font-mono text-[var(--fg)]">{deviceCount} devices · {edges.length} links</span>
          <span className="opacity-30">|</span>
          <span className="inline-flex items-center gap-1"><span className="w-3 h-0.5 bg-cyan-400 inline-block" /> Fiber</span>
          <span className="inline-flex items-center gap-1"><span className="w-3 h-0.5 bg-indigo-400 inline-block" /> Ethernet</span>
          <span className="inline-flex items-center gap-1"><span className="w-3 h-0.5 bg-purple-400 inline-block" /> Wi-Fi</span>
          <span className="inline-flex items-center gap-1"><span className="w-3 h-0.5 bg-amber-400 inline-block" /> VPN</span>
          <span className="inline-flex items-center gap-1"><span className="w-3 h-0.5 bg-emerald-400 inline-block" /> Virtual</span>
          {canEdit && (
            <>
              <span className="opacity-30">|</span>
              <span>Drag handles to connect</span>
            </>
          )}
        </div>
      </div>

      {/* Inspector Drawer for Nodes & Edges */}
      <CanvasInspector
        selectedNode={selectedNode}
        selectedEdge={selectedEdge}
        vlans={vlans}
        canEdit={canEdit}
        onClose={() => { setSelectedNode(null); setSelectedEdge(null); }}
        onFocusNode={(nid) => setFocusNodeId((curr) => (curr === nid ? null : nid))}
        onMutated={reloadPreservingPositions}
      />

      {/* Modals */}
      <ConnectLinkModal
        open={!!connectPair}
        sourceDevice={connectPair?.source || null}
        targetDevice={connectPair?.target || null}
        sourceHandle={connectPair?.sourceHandle}
        targetHandle={connectPair?.targetHandle}
        vlans={vlans}
        onClose={() => setConnectPair(null)}
        onCreated={reloadPreservingPositions}
      />

      <QuickAddDeviceModal
        open={addDeviceOpen}
        sites={sites}
        defaultSiteId={siteId}
        onClose={() => setAddDeviceOpen(false)}
        onCreated={reloadPreservingPositions}
      />

      {addAnnKind && (
        <AddAnnotationModal
          open={!!addAnnKind}
          kind={addAnnKind}
          mode={mode}
          scopeKey={scopeKey}
          onClose={() => setAddAnnKind(null)}
          onCreated={reloadPreservingPositions}
        />
      )}

      <SaveViewModal
        open={saveViewOpen}
        views={views}
        canEdit={canEdit}
        onSave={handleSaveNamedView}
        onDelete={handleDeleteNamedView}
        onClose={() => setSaveViewOpen(false)}
      />
    </div>
  );
};

export const TopologyPage: React.FC = () => (
  <ReactFlowProvider>
    <TopologyCanvasInner />
  </ReactFlowProvider>
);
