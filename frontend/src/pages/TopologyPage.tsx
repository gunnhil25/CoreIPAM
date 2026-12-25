import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  Connection,
  ConnectionLineType,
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
  AlignHorizontalDistributeCenter,
  AlignVerticalDistributeCenter,
  Bookmark,
  Crosshair,
  Download,
  Eye,
  Hand,
  MousePointer2,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  SlidersHorizontal,
  SquareDashed,
  StickyNote,
  Wand2,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import {
  AnnotationKind,
  LayoutDirection,
  OptionItem,
  Site,
  TopologyAnnotation,
  TopologyMode,
  TopologyResponse,
  TopologyView,
  VLAN,
} from '../types';
import { CANVAS_NODE_TYPES, CARD_COLOR_SWATCHES } from '../components/topology/CanvasNodes';
import { CanvasInspector } from '../components/topology/CanvasInspector';
import {
  AddAnnotationModal,
  ConnectLinkModal,
  LinkStylesModal,
  QuickAddDeviceModal,
  resolveLinkVisual,
  SaveViewModal,
} from '../components/topology/CanvasModals';

const elk = new ELK();

function styleEdge(
  e: Edge,
  showLabels: boolean,
  layoutDir: LayoutDirection,
  canEdit: boolean,
  linkTypeOptions: OptionItem[]
): Edge {
  const linkType = String(e.data?.link_type || 'ethernet');
  const speed = String(e.data?.speed || '').toUpperCase();
  const isHighSpeed = speed.includes('10G') || speed.includes('25G') || speed.includes('40G') || speed.includes('100G');

  const vis = resolveLinkVisual(linkType, linkTypeOptions);
  const stroke = vis.color;
  const strokeDasharray = vis.dasharray;
  const strokeWidth = isHighSpeed ? 2.8 : vis.lineStyle === 'dotted' ? 2.2 : 2;

  const isLeafTarget = e.data?.kind === 'wireless' || e.data?.kind === 'vpn';
  const defaultSourceHandle = layoutDir === 'RIGHT' ? 'right' : 'bottom';
  const defaultTargetHandle = isLeafTarget ? 'top' : layoutDir === 'RIGHT' ? 'left' : 'top';

  return {
    ...e,
    type: 'default',
    sourceHandle: e.sourceHandle ?? defaultSourceHandle,
    targetHandle: e.targetHandle ?? defaultTargetHandle,
    reconnectable: e.data?.kind === 'link' && canEdit,
    label: showLabels ? e.label : undefined,
    style: {
      stroke,
      strokeWidth,
      strokeLinecap: 'round',
      ...(strokeDasharray ? { strokeDasharray } : {}),
    },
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
  const layoutDirRef = useRef<LayoutDirection>('DOWN');
  layoutDirRef.current = layoutDir;
  const [layoutPreset, setLayoutPreset] = useState<'CUSTOM' | LayoutDirection>('CUSTOM');
  const [hasSavedLayout, setHasSavedLayout] = useState(false);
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
  const [linkTypeOptions, setLinkTypeOptions] = useState<OptionItem[]>([]);
  const [activeViewId, setActiveViewId] = useState('');

  const [scopeKey, setScopeKey] = useState('');
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const nodesRef = useRef<Node[]>([]);
  nodesRef.current = nodes;
  const [selectedNode, setSelectedNode] = useState<Node | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<Edge | null>(null);
  const [saving, setSaving] = useState(false);
  const [batchColorOpen, setBatchColorOpen] = useState(false);
  const loadSeqRef = useRef(0);
  const colorTimersRef = useRef<Map<number, number>>(new Map());

  useEffect(() => {
    const timers = colorTimersRef.current;
    return () => {
      timers.forEach((t) => window.clearTimeout(t));
      timers.clear();
    };
  }, []);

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
  const [linkStylesOpen, setLinkStylesOpen] = useState(false);

  const wrapperRef = useRef<HTMLDivElement>(null);

  const loadMeta = useCallback(async () => {
    const [s, v, tv, lto] = await Promise.all([
      api.get<Site[]>('/sites'),
      api.get<VLAN[]>('/vlans'),
      api.get<TopologyView[]>('/topology/views'),
      api.get<OptionItem[]>('/options?category=link_type'),
    ]);
    setSites(s);
    setVlans(v);
    setViews(tv);
    setLinkTypeOptions(lto);
  }, []);

  useEffect(() => {
    loadMeta().catch(() => {});
  }, [loadMeta]);

  useEffect(() => {
    if (linkStylesOpen) {
      loadMeta().catch(() => {});
    }
  }, [linkStylesOpen, loadMeta]);

  const loadTopology = useCallback(
    async (
      forceAutoLayout = false,
      overridePositions?: Record<string, { x: number; y: number }>,
      overrideDir?: LayoutDirection
    ) => {
      const seq = ++loadSeqRef.current;
      const params = new URLSearchParams({ mode });
      if (siteId) params.set('site_id', siteId);
      if (vlanId) params.set('vlan_id', vlanId);
      if (role) params.set('role', role);

      const res = await api.get<TopologyResponse>(`/topology?${params.toString()}`);
      if (seq !== loadSeqRef.current) return;
      setScopeKey(res.scope_key);
      setHasSavedLayout(res.has_saved_layout);
      const effectiveDir = overrideDir || layoutDirRef.current;

      let rawNodes = (res.nodes as Node[]).map((n) => ({
        ...n,
        position: {
          x: Number.isFinite(n.position?.x) ? n.position.x : 0,
          y: Number.isFinite(n.position?.y) ? n.position.y : 0,
        },
      }));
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

      const visibleIds = new Set(rawNodes.map((n) => n.id));
      rawEdges = rawEdges.filter((e) => visibleIds.has(e.source) && visibleIds.has(e.target));

      const annNodes = showZones ? (res.annotations || []).map(annotationToNode) : [];
      const combined = [...annNodes, ...rawNodes];

      if (overridePositions && Object.keys(overridePositions).length > 0) {
        const missingNodes = combined.filter(
          (n) => n.type !== 'zoneNode' && n.type !== 'noteNode' && !overridePositions[n.id]
        );
        let fallbackMap = new Map<string, { x: number; y: number }>();
        if (missingNodes.length > 0) {
          const positionedAll = await layoutWithElk(combined, rawEdges, effectiveDir);
          if (seq !== loadSeqRef.current) return;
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
        setLayoutPreset('CUSTOM');
        // If some nodes don't have saved coords yet, compute fallback positions only for them
        const unsaved = combined.filter(
          (n) =>
            n.type !== 'zoneNode' &&
            n.type !== 'noteNode' &&
            n.position.x === 0 &&
            n.position.y === 0
        );
        if (unsaved.length > 0 && unsaved.length < rawNodes.length) {
          const positionedAll = await layoutWithElk(combined, rawEdges, effectiveDir);
          if (seq !== loadSeqRef.current) return;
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
        setLayoutPreset(effectiveDir);
        const positioned = await layoutWithElk(combined, rawEdges, effectiveDir);
        if (seq !== loadSeqRef.current) return;
        setNodes(positioned);
        setEdges(rawEdges);
      }
    },
    [mode, siteId, vlanId, role, ipStack, showWireless, showVpns, showZones, setNodes, setEdges]
  );

  useEffect(() => {
    loadTopology(false).catch(() => {});
  }, [loadTopology]);

  // Compute focus/spotlight visual state, IP visibility flag, and live edge styles
  const { displayNodes, displayEdges } = useMemo(() => {
    const styledEdges = edges.map((e) =>
      styleEdge(e, showEdgeLabels, layoutDir, canEdit, linkTypeOptions)
    );
    if (!focusNodeId) {
      return {
        displayNodes: nodes.map((n) =>
          n.type === 'deviceNode' ? { ...n, data: { ...n.data, _showIps: showIps } } : n
        ),
        displayEdges: styledEdges,
      };
    }
    const neighborIds = new Set<string>([focusNodeId]);
    const connectedEdgeIds = new Set<string>();
    styledEdges.forEach((e) => {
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
    const dEdges = styledEdges.map((e) => ({
      ...e,
      style: {
        ...e.style,
        opacity: connectedEdgeIds.has(e.id) ? 1 : 0.12,
      },
    }));
    return { displayNodes: dNodes, displayEdges: dEdges };
  }, [nodes, edges, focusNodeId, showIps, showEdgeLabels, layoutDir, canEdit, linkTypeOptions]);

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
        setHasSavedLayout(true);
        setLayoutPreset('CUSTOM');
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

  const selectedAlignableNodes = useMemo(
    () =>
      nodes.filter(
        (n) =>
          n.selected &&
          n.type !== 'zoneNode' &&
          n.type !== 'noteNode' &&
          n.type !== 'groupNode'
      ),
    [nodes]
  );

  const selectedDeviceNodes = useMemo(
    () => selectedAlignableNodes.filter((n) => n.data?.kind === 'device' && n.data?.device_id),
    [selectedAlignableNodes]
  );

  useEffect(() => {
    if (selectedAlignableNodes.length < 2) {
      setBatchColorOpen(false);
    }
  }, [selectedAlignableNodes.length]);

  const handleAlignSelected = useCallback(
    async (axis: 'auto' | 'horizontal' | 'vertical' = 'auto') => {
      if (selectedAlignableNodes.length < 2) return;

      const getDim = (n: Node) => ({
        w: typeof n.measured?.width === 'number' && n.measured.width > 0 ? n.measured.width : 210,
        h: typeof n.measured?.height === 'number' && n.measured.height > 0 ? n.measured.height : 78,
      });

      const centers = selectedAlignableNodes.map((n) => {
        const { w, h } = getDim(n);
        return { cx: n.position.x + w / 2, cy: n.position.y + h / 2 };
      });
      const spanX = Math.max(...centers.map((c) => c.cx)) - Math.min(...centers.map((c) => c.cx));
      const spanY = Math.max(...centers.map((c) => c.cy)) - Math.min(...centers.map((c) => c.cy));
      const orientation: 'horizontal' | 'vertical' =
        axis === 'auto' ? (spanX >= spanY ? 'horizontal' : 'vertical') : axis;

      const newPosMap = new Map<string, { x: number; y: number }>();

      if (orientation === 'horizontal') {
        const sorted = [...selectedAlignableNodes].sort(
          (a, b) => a.position.x - b.position.x || a.position.y - b.position.y
        );
        const avgCenterY =
          sorted.reduce((acc, n) => acc + n.position.y + getDim(n).h / 2, 0) / sorted.length;
        const first = sorted[0];
        const last = sorted[sorted.length - 1];
        const totalWidth = sorted.reduce((acc, n) => acc + getDim(n).w, 0);
        const currentSpan = last.position.x + getDim(last).w - first.position.x;
        const gap = Math.max(40, (currentSpan - totalWidth) / (sorted.length - 1));

        let cursorX = first.position.x;
        for (const n of sorted) {
          const { w, h } = getDim(n);
          newPosMap.set(n.id, {
            x: Math.round(cursorX),
            y: Math.round(avgCenterY - h / 2),
          });
          cursorX += w + gap;
        }
      } else {
        const sorted = [...selectedAlignableNodes].sort(
          (a, b) => a.position.y - b.position.y || a.position.x - b.position.x
        );
        const avgCenterX =
          sorted.reduce((acc, n) => acc + n.position.x + getDim(n).w / 2, 0) / sorted.length;
        const first = sorted[0];
        const last = sorted[sorted.length - 1];
        const totalHeight = sorted.reduce((acc, n) => acc + getDim(n).h, 0);
        const currentSpan = last.position.y + getDim(last).h - first.position.y;
        const gap = Math.max(36, (currentSpan - totalHeight) / (sorted.length - 1));

        let cursorY = first.position.y;
        for (const n of sorted) {
          const { w, h } = getDim(n);
          newPosMap.set(n.id, {
            x: Math.round(avgCenterX - w / 2),
            y: Math.round(cursorY),
          });
          cursorY += h + gap;
        }
      }

      const movedNodes: Node[] = selectedAlignableNodes
        .map((n) => {
          const pos = newPosMap.get(n.id);
          return pos ? { ...n, position: pos } : null;
        })
        .filter((n): n is Node => n !== null);

      setNodes((curr) =>
        curr.map((n) => {
          const pos = newPosMap.get(n.id);
          return pos ? { ...n, position: pos } : n;
        })
      );

      if (movedNodes.length > 0) {
        await persistMovedNodes(movedNodes);
      }
    },
    [selectedAlignableNodes, setNodes, persistMovedNodes]
  );

  const persistDeviceColor = useCallback((deviceId: number, color: string | null, debounce = false) => {
    const existing = colorTimersRef.current.get(deviceId);
    if (existing) window.clearTimeout(existing);

    const save = () => {
      colorTimersRef.current.delete(deviceId);
      api.put(`/devices/${deviceId}`, { color }).catch(() => {});
    };

    if (debounce) {
      const t = window.setTimeout(save, 250);
      colorTimersRef.current.set(deviceId, t);
    } else {
      save();
    }
  }, []);

  const handleDeviceColorChange = useCallback(
    (deviceId: number, color: string | null, debounce = false) => {
      if (!canEdit) return;
      const nodeId = `device-${deviceId}`;
      setNodes((curr) =>
        curr.map((n) => (n.id === nodeId ? { ...n, data: { ...n.data, color } } : n))
      );
      setSelectedNode((curr) =>
        curr && curr.id === nodeId ? { ...curr, data: { ...curr.data, color } } : curr
      );
      persistDeviceColor(deviceId, color, debounce);
    },
    [canEdit, setNodes, persistDeviceColor]
  );

  const handleBatchColor = useCallback(
    (color: string | null, closeMenu = true, debounce = false) => {
      if (!canEdit || selectedDeviceNodes.length === 0) return;
      const targetIds = new Set(selectedDeviceNodes.map((n) => n.id));
      setNodes((curr) =>
        curr.map((n) => (targetIds.has(n.id) ? { ...n, data: { ...n.data, color } } : n))
      );
      if (closeMenu) setBatchColorOpen(false);
      selectedDeviceNodes.forEach((n) => {
        persistDeviceColor(Number(n.data.device_id), color, debounce);
      });
    },
    [canEdit, selectedDeviceNodes, setNodes, persistDeviceColor]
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
      setHasSavedLayout(true);
      setLayoutPreset('CUSTOM');
    } finally {
      setSaving(false);
    }
  };

  const handleResetLayout = async () => {
    if (scopeKey && canEdit) {
      await api.del(`/topology/layout?mode=${mode}&scope_key=${encodeURIComponent(scopeKey)}`);
    }
    setHasSavedLayout(false);
    setLayoutPreset(layoutDirRef.current);
    await loadTopology(true, undefined, layoutDirRef.current);
  };

  const handleDirectionChange = async (preset: 'CUSTOM' | LayoutDirection) => {
    if (preset === 'CUSTOM') {
      setLayoutPreset('CUSTOM');
      await loadTopology(false);
      return;
    }
    setLayoutPreset(preset);
    setLayoutDir(preset);
    layoutDirRef.current = preset;
    await loadTopology(true, undefined, preset);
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
                ['CUSTOM', 'Custom'],
                ['DOWN', 'Top-Down'],
                ['RIGHT', 'Left-Right'],
                ['COMPACT', 'Compact'],
              ] as ['CUSTOM' | LayoutDirection, string][]
            ).map(([preset, label]) => (
              <button
                key={preset}
                onClick={() => handleDirectionChange(preset)}
                disabled={preset === 'CUSTOM' && !hasSavedLayout}
                title={
                  preset === 'CUSTOM'
                    ? hasSavedLayout
                      ? 'Restore your custom arranged layout'
                      : 'Drag nodes or click Save to create a custom layout'
                    : `Auto-layout ${label}`
                }
                className={`px-2 py-1.5 rounded-md font-medium transition-colors ${
                  layoutPreset === preset
                    ? 'bg-[var(--surface-2)] text-[var(--fg)]'
                    : 'text-[var(--fg-muted)] hover:text-[var(--fg)]'
                } disabled:opacity-40 disabled:cursor-not-allowed`}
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
                onClick={() => setLinkStylesOpen(true)}
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border bg-[var(--surface)] hover:bg-[var(--surface-2)]"
                title="Configure line colors & styles per link type"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-indigo-400" /> Lines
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
          <button
            onClick={() => handleAlignSelected('auto')}
            disabled={selectedAlignableNodes.length < 2}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border transition-colors ${
              selectedAlignableNodes.length >= 2
                ? 'bg-indigo-500 text-white border-indigo-500 hover:bg-indigo-600'
                : 'bg-[var(--surface)] text-[var(--fg-muted)] opacity-50 cursor-not-allowed'
            }`}
            title={
              selectedAlignableNodes.length >= 2
                ? `Auto-align ${selectedAlignableNodes.length} selected cards with equal spacing`
                : 'Drag-select 2+ cards to auto-align with equal spacing'
            }
          >
            <Wand2 className="w-3 h-3" /> Align
            {selectedAlignableNodes.length >= 2 && (
              <span className="font-mono text-[10px]">({selectedAlignableNodes.length})</span>
            )}
          </button>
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
        {/* Floating Multi-Selection Alignment & Color Toolbar */}
        {selectedAlignableNodes.length >= 2 && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border bg-[var(--surface)]/95 backdrop-blur shadow-xl text-xs">
            <span className="text-[11px] font-mono text-[var(--fg-muted)] px-1">
              {selectedAlignableNodes.length} selected
            </span>
            <span className="h-4 w-px bg-[var(--border)]" />
            <button
              onClick={() => handleAlignSelected('auto')}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white font-medium"
              title="Auto-detect row/column and line up selected cards with equal spacing"
            >
              <Wand2 className="w-3.5 h-3.5" /> Auto-Align
            </button>
            <button
              onClick={() => handleAlignSelected('horizontal')}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border bg-[var(--surface-2)] hover:border-indigo-500"
              title="Line up horizontally with equal spacing"
            >
              <AlignHorizontalDistributeCenter className="w-3.5 h-3.5" /> Row
            </button>
            <button
              onClick={() => handleAlignSelected('vertical')}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border bg-[var(--surface-2)] hover:border-indigo-500"
              title="Line up vertically with equal spacing"
            >
              <AlignVerticalDistributeCenter className="w-3.5 h-3.5" /> Column
            </button>
            {canEdit && selectedDeviceNodes.length > 0 && (
              <>
                <span className="h-4 w-px bg-[var(--border)]" />
                <div className="relative">
                  <button
                    onClick={() => setBatchColorOpen((v) => !v)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border bg-[var(--surface-2)] hover:border-indigo-500"
                    title="Assign custom color to selected device cards"
                  >
                    <Palette className="w-3.5 h-3.5 text-indigo-400" /> Color
                  </button>
                  {batchColorOpen && (
                    <div className="absolute right-0 top-full mt-1.5 p-2 rounded-xl border bg-[var(--surface)] shadow-xl flex items-center gap-1.5 z-30">
                      {CARD_COLOR_SWATCHES.map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => handleBatchColor(c)}
                          className="w-5 h-5 rounded-full border border-white/20 hover:scale-110 transition-transform"
                          style={{ backgroundColor: c }}
                          title={c}
                        />
                      ))}
                      <input
                        type="color"
                        defaultValue="#6366f1"
                        onChange={(e) => handleBatchColor(e.target.value, false, true)}
                        className="w-6 h-6 rounded border bg-transparent cursor-pointer"
                        title="Custom hex color"
                      />
                      <button
                        type="button"
                        onClick={() => handleBatchColor(null)}
                        className="p-1 rounded hover:bg-[var(--surface-2)] text-[var(--fg-muted)] hover:text-[var(--fg)]"
                        title="Reset to default role colors"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        )}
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
          connectionLineType={ConnectionLineType.Bezier}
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
          <MiniMap
            nodeStrokeWidth={2}
            nodeColor={(n) => (n.data?.color ? String(n.data.color) : '#6366f1')}
            className="!bg-[var(--surface)] !border"
          />
        </ReactFlow>

        {/* Bottom-left Legend & Stats HUD */}
        <div className="absolute bottom-3 left-14 hidden sm:flex items-center gap-3 px-3 py-1.5 rounded-lg border bg-[var(--surface)]/90 backdrop-blur text-[10px] text-[var(--fg-muted)] max-w-[calc(100%-96px)] overflow-x-auto">
          <span className="font-mono text-[var(--fg)] shrink-0">{deviceCount} devices · {edges.length} links</span>
          <span className="opacity-30 shrink-0">|</span>
          {(linkTypeOptions.length > 0
            ? linkTypeOptions.map((o) => o.name)
            : ['ethernet', 'fiber', 'dac', 'wireless', 'vpn', 'virtual']
          ).map((lt) => {
            const vis = resolveLinkVisual(lt, linkTypeOptions);
            return (
              <button
                key={lt}
                type="button"
                onClick={() => setLinkStylesOpen(true)}
                className="inline-flex items-center gap-1.5 shrink-0 hover:text-[var(--fg)] transition-colors"
                title={`Configure ${lt} line style`}
              >
                <svg width="18" height="6" viewBox="0 0 18 6" className="shrink-0">
                  <line
                    x1="1"
                    y1="3"
                    x2="17"
                    y2="3"
                    stroke={vis.color}
                    strokeWidth="2"
                    strokeDasharray={vis.dasharray}
                    strokeLinecap="round"
                  />
                </svg>
                <span className="capitalize">{lt}</span>
              </button>
            );
          })}
          {canEdit && (
            <>
              <span className="opacity-30 shrink-0">|</span>
              <span className="shrink-0">Drag handles to connect</span>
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
        onDeviceColorChange={handleDeviceColorChange}
        onMutated={async () => {
          await loadMeta();
          await reloadPreservingPositions();
        }}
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
        onCreated={async () => {
          await loadMeta();
          await reloadPreservingPositions();
        }}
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

      <LinkStylesModal
        open={linkStylesOpen}
        options={linkTypeOptions}
        canEdit={canEdit}
        onPreviewOption={(optionId, patch) => {
          setLinkTypeOptions((curr) =>
            curr.map((o) => (o.id === optionId ? { ...o, ...patch } : o))
          );
        }}
        onChanged={async (reloadGraph = false) => {
          await loadMeta();
          if (reloadGraph) {
            await reloadPreservingPositions();
          }
        }}
        onClose={() => setLinkStylesOpen(false)}
      />
    </div>
  );
};

export const TopologyPage: React.FC = () => (
  <ReactFlowProvider>
    <TopologyCanvasInner />
  </ReactFlowProvider>
);
