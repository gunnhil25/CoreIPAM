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
  NodeChange,
  NodeDimensionChange,
  NodePositionChange,
  ReactFlow,
  ReactFlowProvider,
  reconnectEdge,
  SelectionMode,
  useEdgesState,
  useNodesState,
  useReactFlow,
  ViewportPortal,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  AlignHorizontalDistributeCenter,
  AlignVerticalDistributeCenter,
  Bookmark,
  Crosshair,
  Download,
  Eye,
  Grid2x2,
  Hand,
  Magnet,
  MousePointer2,
  Palette,
  Plus,
  Redo2,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  SlidersHorizontal,
  SquareDashed,
  StickyNote,
  Undo2,
  Wand2,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import {
  AnnotationKind,
  DeviceRoleOption,
  LayoutDirection,
  OptionItem,
  Site,
  TopologyAnnotation,
  TopologyMode,
  TopologyResponse,
  TopologyView,
  VLAN,
} from '../types';
import {
  CANVAS_NODE_TYPES,
  CARD_COLOR_SWATCHES,
  DEVICE_MIN_HEIGHT,
  DEVICE_MIN_WIDTH,
} from '../components/topology/CanvasNodes';
import {
  computeObjectSnap,
  getParentRootOffset,
  GRID_SIZE,
  SnapGuideLine,
  snapValueToGrid,
} from '../components/topology/snapHelpers';
import { CanvasInspector } from '../components/topology/CanvasInspector';
import {
  AddAnnotationModal,
  ConnectLinkModal,
  LinkStylesModal,
  QuickAddDeviceModal,
  resolveLinkVisual,
  SaveViewModal,
} from '../components/topology/CanvasModals';

let elkInstancePromise: Promise<any> | null = null;
function getElk() {
  if (!elkInstancePromise) {
    elkInstancePromise = import('elkjs/lib/elk.bundled.js').then((m) => new m.default());
  }
  return elkInstancePromise;
}

const MAX_UNDO_HISTORY = 50;

type NodeGeometrySnapshot = {
  id: string;
  position: { x: number; y: number };
  width?: number;
  height?: number;
  annotationId?: number;
  isAnnotation: boolean;
};

type CanvasHistoryEntry =
  | {
      kind: 'positions';
      label: string;
      before: NodeGeometrySnapshot[];
      after: NodeGeometrySnapshot[];
      beforePreset?: 'CUSTOM' | LayoutDirection;
      afterPreset?: 'CUSTOM' | LayoutDirection;
    }
  | {
      kind: 'device_colors';
      label: string;
      before: Array<{ deviceId: number; color: string | null }>;
      after: Array<{ deviceId: number; color: string | null }>;
    }
  | {
      kind: 'edge_reconnect';
      label: string;
      linkId: number;
      edgeId: string;
      before: {
        source: string;
        target: string;
        sourceDeviceId: number;
        targetDeviceId: number;
        sourceHandle: string | null;
        targetHandle: string | null;
      };
      after: {
        source: string;
        target: string;
        sourceDeviceId: number;
        targetDeviceId: number;
        sourceHandle: string | null;
        targetHandle: string | null;
      };
    };

function getExplicitNodeSize(n: Node): { width?: number; height?: number } {
  const width =
    typeof n.width === 'number' && n.width > 0
      ? n.width
      : typeof n.style?.width === 'number' && n.style.width > 0
      ? n.style.width
      : undefined;
  const height =
    typeof n.height === 'number' && n.height > 0
      ? n.height
      : typeof n.style?.height === 'number' && n.style.height > 0
      ? n.style.height
      : undefined;
  return { width, height };
}

function getResizeMinDimensions(node: Node): { minWidth: number; minHeight: number } {
  if (node.type === 'zoneNode') return { minWidth: 140, minHeight: 80 };
  if (node.type === 'noteNode') return { minWidth: 160, minHeight: 80 };
  return { minWidth: DEVICE_MIN_WIDTH, minHeight: DEVICE_MIN_HEIGHT };
}

function captureNodeGeometry(nodeList: Node[]): NodeGeometrySnapshot[] {
  return nodeList.map((n) => {
    const isAnnotation = n.type === 'zoneNode' || n.type === 'noteNode';
    const explicit = getExplicitNodeSize(n);
    const width = isAnnotation
      ? explicit.width ?? (typeof n.measured?.width === 'number' ? n.measured.width : undefined)
      : explicit.width;
    const height = isAnnotation
      ? explicit.height ?? (typeof n.measured?.height === 'number' ? n.measured.height : undefined)
      : explicit.height;
    return {
      id: n.id,
      position: { x: n.position.x, y: n.position.y },
      width,
      height,
      annotationId: isAnnotation && n.data?.annotation_id ? Number(n.data.annotation_id) : undefined,
      isAnnotation,
    };
  });
}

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

function annotationToNode(a: TopologyAnnotation, canEdit = true): Node {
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
      _canEdit: canEdit,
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

  const elk = await getElk();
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
  const { resolvedTheme } = useTheme();
  const toast = useToast();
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
  const [snapToGrid, setSnapToGrid] = useState<boolean>(() => {
    try {
      return localStorage.getItem('coreipam_topology_snap_grid') === 'true';
    } catch {
      return false;
    }
  });
  const [snapToObjects, setSnapToObjects] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('coreipam_topology_snap_objects');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [snapGuides, setSnapGuides] = useState<SnapGuideLine[]>([]);
  const [dragMode, setDragMode] = useState<'select' | 'pan'>('select');
  const [focusNodeId, setFocusNodeId] = useState<string | null>(null);

  const [canvasSearch, setCanvasSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);

  const [sites, setSites] = useState<Site[]>([]);
  const [vlans, setVlans] = useState<VLAN[]>([]);
  const [views, setViews] = useState<TopologyView[]>([]);
  const [linkTypeOptions, setLinkTypeOptions] = useState<OptionItem[]>([]);
  const [roleOptions, setRoleOptions] = useState<string[]>([
    'router',
    'switch',
    'firewall',
    'ap',
    'server',
    'vm',
    'lxc',
    'container',
    'nas',
    'iot',
    'workstation',
  ]);
  const [activeViewId, setActiveViewId] = useState('');
  const pendingViewRef = useRef<{
    positions?: Record<string, { x: number; y: number; width?: number; height?: number }>;
    dir?: LayoutDirection;
  } | null>(null);

  const [scopeKey, setScopeKey] = useState('');
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const nodesRef = useRef<Node[]>([]);
  nodesRef.current = nodes;
  const [selectedNode, setSelectedNode] = useState<Node | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<Edge | null>(null);
  const [saving, setSaving] = useState(false);
  const [batchColorOpen, setBatchColorOpen] = useState(false);
  const [undoStack, setUndoStack] = useState<CanvasHistoryEntry[]>([]);
  const [redoStack, setRedoStack] = useState<CanvasHistoryEntry[]>([]);
  const [undoBusy, setUndoBusy] = useState(false);
  const loadSeqRef = useRef(0);
  const colorTimersRef = useRef<Map<number, number>>(new Map());
  const dragStartSnapshotRef = useRef<{
    nodes: Map<string, NodeGeometrySnapshot>;
    preset: 'CUSTOM' | LayoutDirection;
  } | null>(null);
  const lastSnappedPositionsRef = useRef<Map<string, { x: number; y: number }>>(new Map());
  const resizeStartSnapshotRef = useRef<{
    nodes: Map<string, NodeGeometrySnapshot>;
    preset: 'CUSTOM' | LayoutDirection;
  } | null>(null);
  const lastSnappedResizeRef = useRef<
    Map<string, { x: number; y: number; width: number; height: number }>
  >(new Map());
  const onResizeFinishRef = useRef<(resizedNodes: Node[]) => void>(() => {});
  const pendingColorUndoRef = useRef<Map<number, string | null>>(new Map());
  const pendingColorAfterRef = useRef<Map<number, string | null>>(new Map());
  const colorUndoFlushTimerRef = useRef<number | null>(null);

  const pushHistory = useCallback((entry: CanvasHistoryEntry) => {
    setUndoStack((prev) => [...prev.slice(-(MAX_UNDO_HISTORY - 1)), entry]);
    setRedoStack([]);
  }, []);

  useEffect(() => {
    const timers = colorTimersRef.current;
    return () => {
      timers.forEach((t) => window.clearTimeout(t));
      timers.clear();
      if (colorUndoFlushTimerRef.current) {
        window.clearTimeout(colorUndoFlushTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('coreipam_topology_snap_grid', String(snapToGrid));
    } catch {
      // ignore storage errors
    }
  }, [snapToGrid]);

  useEffect(() => {
    try {
      localStorage.setItem('coreipam_topology_snap_objects', String(snapToObjects));
    } catch {
      // ignore storage errors
    }
    if (!snapToObjects) {
      setSnapGuides([]);
    }
  }, [snapToObjects]);

  const handleNodesChange = useCallback(
    (changes: NodeChange[]) => {
      const hasDragEnd = changes.some((c) => c.type === 'position' && c.dragging === false);
      if (hasDragEnd) {
        setSnapGuides([]);
      }

      // Handle interactive node resizing (DeviceNode, ZoneNode, NoteNode) with optional snap-to-grid
      const resizingDimChanges = changes.filter(
        (c): c is NodeDimensionChange =>
          c.type === 'dimensions' && c.resizing === true && Boolean(c.dimensions)
      );
      if (resizingDimChanges.length > 0) {
        const currentNodes = nodesRef.current;
        const nodeById = new Map(currentNodes.map((n) => [n.id, n]));

        if (!resizeStartSnapshotRef.current) {
          const map = new Map<string, NodeGeometrySnapshot>();
          captureNodeGeometry(currentNodes).forEach((s) => map.set(s.id, s));
          resizeStartSnapshotRef.current = { nodes: map, preset: layoutPreset };
        }

        const posById = new Map<string, NodePositionChange>();
        changes.forEach((c) => {
          if (c.type === 'position' && c.position) {
            posById.set(c.id, c);
          }
        });

        const snappedById = new Map<string, { x: number; y: number; width: number; height: number }>();

        for (const dimChange of resizingDimChanges) {
          const node = nodeById.get(dimChange.id);
          if (!node || !dimChange.dimensions) continue;

          const startSnap = resizeStartSnapshotRef.current?.nodes.get(dimChange.id);
          const origX = startSnap ? startSnap.position.x : node.position.x;
          const origY = startSnap ? startSnap.position.y : node.position.y;
          const posChange = posById.get(dimChange.id);
          const rawX = posChange?.position ? posChange.position.x : node.position.x;
          const rawY = posChange?.position ? posChange.position.y : node.position.y;
          const rawW = dimChange.dimensions.width;
          const rawH = dimChange.dimensions.height;

          let finalX = rawX;
          let finalY = rawY;
          let finalW = rawW;
          let finalH = rawH;

          if (snapToGrid) {
            const parentOffset = getParentRootOffset(node.parentId, currentNodes);
            const { minWidth, minHeight } = getResizeMinDimensions(node);
            const leftMoved = Math.abs(rawX - origX) > 0.01;
            const topMoved = Math.abs(rawY - origY) > 0.01;

            if (leftMoved) {
              const rawRightAbs = rawX + parentOffset.x + rawW;
              let snappedLeftAbs = snapValueToGrid(rawX + parentOffset.x);
              if (rawRightAbs - snappedLeftAbs < minWidth) {
                snappedLeftAbs = rawRightAbs - minWidth;
              }
              finalX = snappedLeftAbs - parentOffset.x;
              finalW = Math.max(minWidth, rawRightAbs - snappedLeftAbs);
            } else {
              const leftAbs = origX + parentOffset.x;
              const snappedRightAbs = snapValueToGrid(leftAbs + rawW);
              finalX = origX;
              finalW = Math.max(minWidth, snappedRightAbs - leftAbs);
            }

            if (topMoved) {
              const rawBottomAbs = rawY + parentOffset.y + rawH;
              let snappedTopAbs = snapValueToGrid(rawY + parentOffset.y);
              if (rawBottomAbs - snappedTopAbs < minHeight) {
                snappedTopAbs = rawBottomAbs - minHeight;
              }
              finalY = snappedTopAbs - parentOffset.y;
              finalH = Math.max(minHeight, rawBottomAbs - snappedTopAbs);
            } else {
              const topAbs = origY + parentOffset.y;
              const snappedBottomAbs = snapValueToGrid(topAbs + rawH);
              finalY = origY;
              finalH = Math.max(minHeight, snappedBottomAbs - topAbs);
            }
          }

          const geom = { x: finalX, y: finalY, width: finalW, height: finalH };
          snappedById.set(dimChange.id, geom);
          lastSnappedResizeRef.current.set(dimChange.id, geom);
        }

        const adjustedResizeChanges = changes.map((c) => {
          if (c.type === 'dimensions' && c.resizing === true) {
            const geom = snappedById.get(c.id);
            if (!geom) return c;
            return {
              ...c,
              dimensions: { width: geom.width, height: geom.height },
            };
          }
          if (c.type === 'position' && c.position) {
            const geom = snappedById.get(c.id);
            if (!geom) return c;
            return {
              ...c,
              position: { x: geom.x, y: geom.y },
            };
          }
          return c;
        });

        onNodesChange(adjustedResizeChanges);
        return;
      }

      const resizeEndChanges = changes.filter(
        (c): c is NodeDimensionChange => c.type === 'dimensions' && c.resizing === false
      );
      if (resizeEndChanges.length > 0 && lastSnappedResizeRef.current.size > 0) {
        const currentNodes = nodesRef.current;
        const nodeById = new Map(currentNodes.map((n) => [n.id, n]));
        const resizedNodes: Node[] = [];

        const adjustedEndChanges: NodeChange[] = changes.map((c) => {
          if (c.type !== 'dimensions' || c.resizing !== false) return c;
          const geom = lastSnappedResizeRef.current.get(c.id);
          if (!geom) return c;
          const node = nodeById.get(c.id);
          if (node) {
            const isAnn = node.type === 'zoneNode' || node.type === 'noteNode';
            resizedNodes.push({
              ...node,
              position: { x: geom.x, y: geom.y },
              width: geom.width,
              height: geom.height,
              measured: { width: geom.width, height: geom.height },
              ...(isAnn ? { style: { ...node.style, width: geom.width, height: geom.height } } : {}),
            });
          }
          return {
            ...c,
            setAttributes: true,
            dimensions: { width: geom.width, height: geom.height },
          };
        });

        lastSnappedResizeRef.current.clear();
        onNodesChange(adjustedEndChanges);
        if (resizedNodes.length > 0) {
          onResizeFinishRef.current(resizedNodes);
        }
        return;
      }

      const draggingPosChanges = changes.filter(
        (c): c is NodePositionChange =>
          c.type === 'position' && Boolean(c.dragging) && Boolean(c.position)
      );

      if (draggingPosChanges.length === 0) {
        if (hasDragEnd && lastSnappedPositionsRef.current.size > 0) {
          const snappedMap = lastSnappedPositionsRef.current;
          const adjustedEndChanges = changes.map((c) => {
            if (c.type !== 'position' || c.dragging !== false) return c;
            const snapped = snappedMap.get(c.id);
            if (!snapped) return c;
            const deltaX = c.position ? snapped.x - c.position.x : 0;
            const deltaY = c.position ? snapped.y - c.position.y : 0;
            return {
              ...c,
              position: { x: snapped.x, y: snapped.y },
              ...(c.positionAbsolute
                ? {
                    positionAbsolute: {
                      x: c.positionAbsolute.x + deltaX,
                      y: c.positionAbsolute.y + deltaY,
                    },
                  }
                : {}),
            };
          });
          onNodesChange(adjustedEndChanges);
          queueMicrotask(() => {
            lastSnappedPositionsRef.current.clear();
          });
          return;
        }
        onNodesChange(changes);
        return;
      }

      if (!snapToObjects && !snapToGrid) {
        lastSnappedPositionsRef.current.clear();
        onNodesChange(changes);
        return;
      }

      const currentNodes = nodesRef.current;
      const nodeById = new Map(currentNodes.map((n) => [n.id, n]));
      const draggedItems = draggingPosChanges
        .map((c) => {
          const node = nodeById.get(c.id);
          return node && c.position ? { node, nextPos: c.position } : null;
        })
        .filter((item): item is { node: Node; nextPos: { x: number; y: number } } => item !== null);

      if (draggedItems.length === 0) {
        onNodesChange(changes);
        return;
      }

      let dx = 0;
      let dy = 0;
      let snappedX = false;
      let snappedY = false;
      let guides: SnapGuideLine[] = [];

      if (snapToObjects) {
        const snap = computeObjectSnap(draggedItems, currentNodes);
        dx = snap.dx;
        dy = snap.dy;
        snappedX = snap.snappedX;
        snappedY = snap.snappedY;
        guides = snap.guides;
      }

      const parentOffset = getParentRootOffset(draggedItems[0].node.parentId, currentNodes);

      if (!snappedX && snapToGrid) {
        const anchorAbsX = draggedItems[0].nextPos.x + parentOffset.x;
        dx = snapValueToGrid(anchorAbsX) - anchorAbsX;
      }
      if (!snappedY && snapToGrid) {
        const anchorAbsY = draggedItems[0].nextPos.y + parentOffset.y;
        dy = snapValueToGrid(anchorAbsY) - anchorAbsY;
      }

      setSnapGuides(guides);

      const appliedDx = snappedX || snapToGrid ? dx : 0;
      const appliedDy = snappedY || snapToGrid ? dy : 0;

      lastSnappedPositionsRef.current.clear();
      const adjustedChanges = changes.map((c) => {
        if (c.type !== 'position' || !c.dragging || !c.position) return c;
        const nextPos = {
          x: c.position.x + appliedDx,
          y: c.position.y + appliedDy,
        };
        lastSnappedPositionsRef.current.set(c.id, nextPos);
        return {
          ...c,
          position: nextPos,
          ...(c.positionAbsolute
            ? {
                positionAbsolute: {
                  x: c.positionAbsolute.x + appliedDx,
                  y: c.positionAbsolute.y + appliedDy,
                },
              }
            : {}),
        };
      });

      onNodesChange(adjustedChanges);
    },
    [onNodesChange, snapToGrid, snapToObjects, layoutPreset]
  );

  // Clear undo/redo history when switching scope (mode or server-side filters)
  useEffect(() => {
    setUndoStack([]);
    setRedoStack([]);
    dragStartSnapshotRef.current = null;
  }, [mode, siteId, vlanId, role]);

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
    const [s, v, tv, lto, ro] = await Promise.all([
      api.get<Site[]>('/sites'),
      api.get<VLAN[]>('/vlans'),
      api.get<TopologyView[]>('/topology/views'),
      api.get<OptionItem[]>('/options?category=link_type'),
      api.get<DeviceRoleOption[]>('/devices/roles'),
    ]);
    setSites(s);
    setVlans(v);
    setViews(tv);
    setLinkTypeOptions(lto);
    if (ro.length > 0) {
      setRoleOptions(ro.map((r) => r.name));
    }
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
      overridePositions?: Record<string, { x: number; y: number; width?: number; height?: number }>,
      overrideDir?: LayoutDirection
    ): Promise<Node[] | null> => {
      const seq = ++loadSeqRef.current;
      const params = new URLSearchParams({ mode });
      if (siteId) params.set('site_id', siteId);
      if (vlanId) params.set('vlan_id', vlanId);
      if (role) params.set('role', role);

      const res = await api.get<TopologyResponse>(`/topology?${params.toString()}`);
      if (seq !== loadSeqRef.current) return null;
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

      const annNodes = showZones ? (res.annotations || []).map((a) => annotationToNode(a, canEdit)) : [];
      const combined = [...annNodes, ...rawNodes];

      if (overridePositions && Object.keys(overridePositions).length > 0) {
        const missingNodes = combined.filter(
          (n) => n.type !== 'zoneNode' && n.type !== 'noteNode' && !overridePositions[n.id]
        );
        let fallbackMap = new Map<string, { x: number; y: number }>();
        if (missingNodes.length > 0) {
          const positionedAll = await layoutWithElk(combined, rawEdges, effectiveDir);
          if (seq !== loadSeqRef.current) return null;
          positionedAll.forEach((n) => fallbackMap.set(n.id, n.position));
        }
        const applied = combined.map((n) => {
          const ov = overridePositions[n.id];
          if (ov) {
            return {
              ...n,
              position: { x: ov.x, y: ov.y },
              ...(typeof ov.width === 'number' && ov.width > 0 ? { width: ov.width } : {}),
              ...(typeof ov.height === 'number' && ov.height > 0 ? { height: ov.height } : {}),
            };
          }
          const fb = fallbackMap.get(n.id);
          return fb ? { ...n, position: fb } : n;
        });
        setNodes(applied);
        setEdges(rawEdges);
        return applied;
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
          if (seq !== loadSeqRef.current) return null;
          const posById = new Map(positionedAll.map((n) => [n.id, n.position]));
          const merged = combined.map((n) =>
            n.position.x === 0 && n.position.y === 0 && posById.has(n.id)
              ? { ...n, position: posById.get(n.id)! }
              : n
          );
          setNodes(merged);
          setEdges(rawEdges);
          return merged;
        } else {
          setNodes(combined);
          setEdges(rawEdges);
          return combined;
        }
      } else {
        setLayoutPreset(effectiveDir);
        const positioned = await layoutWithElk(combined, rawEdges, effectiveDir);
        if (seq !== loadSeqRef.current) return null;
        setNodes(positioned);
        setEdges(rawEdges);
        return positioned;
      }
    },
    [mode, siteId, vlanId, role, ipStack, showWireless, showVpns, showZones, canEdit, setNodes, setEdges]
  );

  useEffect(() => {
    const pending = pendingViewRef.current;
    pendingViewRef.current = null;
    if (pending) {
      loadTopology(false, pending.positions, pending.dir).catch(() => {});
    } else {
      loadTopology(false).catch(() => {});
    }
  }, [loadTopology]);

  // Compute focus/spotlight visual state, IP visibility flag, and live edge styles
  const { displayNodes, displayEdges } = useMemo(() => {
    const styledEdges = edges.map((e) =>
      styleEdge(e, showEdgeLabels, layoutDir, canEdit, linkTypeOptions)
    );
    if (!focusNodeId) {
      return {
        displayNodes: nodes.map((n) =>
          n.type === 'deviceNode'
            ? { ...n, data: { ...n.data, _showIps: showIps, _canEdit: canEdit } }
            : n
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
          _canEdit: canEdit,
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
      const oldSrcNode = nodesRef.current.find((n) => n.id === oldEdge.source);
      const oldDstNode = nodesRef.current.find((n) => n.id === oldEdge.target);

      const linkId = Number(oldEdge.data.link_id);
      const nextSourceDeviceId = Number(srcNode.data.device_id);
      const nextTargetDeviceId = Number(dstNode.data.device_id);
      const nextSourceHandle = newConnection.sourceHandle || null;
      const nextTargetHandle = newConnection.targetHandle || null;

      setEdges((els) => reconnectEdge(oldEdge, newConnection, els));
      try {
        await api.put(`/links/${linkId}`, {
          source_device_id: nextSourceDeviceId,
          target_device_id: nextTargetDeviceId,
          source_handle: nextSourceHandle,
          target_handle: nextTargetHandle,
        });
        if (oldSrcNode?.data?.device_id && oldDstNode?.data?.device_id) {
          pushHistory({
            kind: 'edge_reconnect',
            label: 'Reconnect link',
            linkId,
            edgeId: oldEdge.id,
            before: {
              source: oldEdge.source,
              target: oldEdge.target,
              sourceDeviceId: Number(oldSrcNode.data.device_id),
              targetDeviceId: Number(oldDstNode.data.device_id),
              sourceHandle: oldEdge.sourceHandle || null,
              targetHandle: oldEdge.targetHandle || null,
            },
            after: {
              source: newConnection.source,
              target: newConnection.target,
              sourceDeviceId: nextSourceDeviceId,
              targetDeviceId: nextTargetDeviceId,
              sourceHandle: nextSourceHandle,
              targetHandle: nextTargetHandle,
            },
          });
        }
      } catch {
        await reloadPreservingPositions();
      }
    },
    [canEdit, setEdges, reloadPreservingPositions, pushHistory]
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
        const explicit = getExplicitNodeSize(ann);
        const width = explicit.width ?? (typeof ann.measured?.width === 'number' ? ann.measured.width : undefined);
        const height = explicit.height ?? (typeof ann.measured?.height === 'number' ? ann.measured.height : undefined);
        await api.put(`/topology/annotations/${ann.data.annotation_id}`, {
          x: ann.position.x,
          y: ann.position.y,
          ...(width ? { width } : {}),
          ...(height ? { height } : {}),
        }).catch(() => {});
      }

      // Auto-save all device/group node positions if any non-annotation node moved or resized
      const hasLayoutMove = movedNodes.some((n) => n.type !== 'zoneNode' && n.type !== 'noteNode');
      if (hasLayoutMove && scopeKey) {
        const deviceOrGroupNodes = nodesRef.current.filter((n) => n.type !== 'zoneNode' && n.type !== 'noteNode');
        const positions = deviceOrGroupNodes.map((n) => {
          const updated = movedMap.get(n.id) || n;
          const { width, height } = getExplicitNodeSize(updated);
          return {
            node_id: n.id,
            x: updated.position.x,
            y: updated.position.y,
            ...(width !== undefined ? { width } : {}),
            ...(height !== undefined ? { height } : {}),
          };
        });
        await api.put('/topology/layout', { mode, scope_key: scopeKey, positions }).catch(() => {});
        setHasSavedLayout(true);
        setLayoutPreset('CUSTOM');
      }
    },
    [canEdit, mode, scopeKey]
  );

  const handleDragStartCapture = useCallback(() => {
    lastSnappedPositionsRef.current.clear();
    if (!canEdit) return;
    const map = new Map<string, NodeGeometrySnapshot>();
    captureNodeGeometry(nodesRef.current).forEach((s) => map.set(s.id, s));
    dragStartSnapshotRef.current = { nodes: map, preset: layoutPreset };
  }, [canEdit, layoutPreset]);

  const recordDragHistory = useCallback(
    (movedNodes: Node[]) => {
      const start = dragStartSnapshotRef.current;
      dragStartSnapshotRef.current = null;
      if (!start || movedNodes.length === 0) return;

      const afterSnaps = captureNodeGeometry(movedNodes);
      const beforeSnaps: NodeGeometrySnapshot[] = [];
      const changedAfter: NodeGeometrySnapshot[] = [];

      for (const after of afterSnaps) {
        const before = start.nodes.get(after.id);
        if (!before) continue;
        const moved =
          Math.abs(before.position.x - after.position.x) > 0.5 ||
          Math.abs(before.position.y - after.position.y) > 0.5 ||
          before.width !== after.width ||
          before.height !== after.height;
        if (moved) {
          beforeSnaps.push(before);
          changedAfter.push(after);
        }
      }

      if (beforeSnaps.length > 0) {
        pushHistory({
          kind: 'positions',
          label: beforeSnaps.length > 1 ? `Move ${beforeSnaps.length} items` : 'Move item',
          before: beforeSnaps,
          after: changedAfter,
          beforePreset: start.preset,
          afterPreset: 'CUSTOM',
        });
      }
    },
    [pushHistory]
  );

  const resolveSnappedNodes = useCallback((nodeList: Node[]): Node[] => {
    const snappedMap = lastSnappedPositionsRef.current;
    if (snappedMap.size === 0) return nodeList;
    return nodeList.map((n) => {
      const snapped = snappedMap.get(n.id);
      return snapped ? { ...n, position: { x: snapped.x, y: snapped.y } } : n;
    });
  }, []);

  const handleNodeDragStop = useCallback(
    async (_: any, node: Node, draggedNodes: Node[]) => {
      setSnapGuides([]);
      const rawMoved = draggedNodes && draggedNodes.length > 0 ? draggedNodes : [node];
      const moved = resolveSnappedNodes(rawMoved);
      recordDragHistory(moved);
      await persistMovedNodes(moved);
    },
    [persistMovedNodes, recordDragHistory, resolveSnappedNodes]
  );

  const handleSelectionDragStop = useCallback(
    async (_: any, draggedNodes: Node[]) => {
      setSnapGuides([]);
      const moved = resolveSnappedNodes(draggedNodes);
      recordDragHistory(moved);
      await persistMovedNodes(moved);
    },
    [persistMovedNodes, recordDragHistory, resolveSnappedNodes]
  );

  onResizeFinishRef.current = (resizedNodes: Node[]) => {
    const start = resizeStartSnapshotRef.current;
    resizeStartSnapshotRef.current = null;
    if (start && resizedNodes.length > 0) {
      const afterSnaps = captureNodeGeometry(resizedNodes);
      const beforeSnaps: NodeGeometrySnapshot[] = [];
      const changedAfter: NodeGeometrySnapshot[] = [];
      for (const after of afterSnaps) {
        const before = start.nodes.get(after.id);
        if (!before) continue;
        const changed =
          Math.abs(before.position.x - after.position.x) > 0.5 ||
          Math.abs(before.position.y - after.position.y) > 0.5 ||
          before.width !== after.width ||
          before.height !== after.height;
        if (changed) {
          beforeSnaps.push(before);
          changedAfter.push(after);
        }
      }
      if (beforeSnaps.length > 0) {
        pushHistory({
          kind: 'positions',
          label: 'Resize item',
          before: beforeSnaps,
          after: changedAfter,
          beforePreset: start.preset,
          afterPreset: 'CUSTOM',
        });
      }
    }
    persistMovedNodes(resizedNodes).catch(() => {});
  };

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

      const beforeSnaps = captureNodeGeometry(selectedAlignableNodes);
      const beforePreset = layoutPreset;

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
        pushHistory({
          kind: 'positions',
          label: `Align ${movedNodes.length} cards`,
          before: beforeSnaps,
          after: captureNodeGeometry(movedNodes),
          beforePreset,
          afterPreset: 'CUSTOM',
        });
        await persistMovedNodes(movedNodes);
      }
    },
    [selectedAlignableNodes, setNodes, persistMovedNodes, layoutPreset, pushHistory]
  );

  const flushPendingColorHistory = useCallback(() => {
    if (colorUndoFlushTimerRef.current) {
      window.clearTimeout(colorUndoFlushTimerRef.current);
      colorUndoFlushTimerRef.current = null;
    }
    const beforeEntries: Array<{ deviceId: number; color: string | null }> = [];
    const afterEntries: Array<{ deviceId: number; color: string | null }> = [];
    pendingColorUndoRef.current.forEach((beforeColor, deviceId) => {
      const afterColor = pendingColorAfterRef.current.get(deviceId) ?? null;
      if (beforeColor !== afterColor) {
        beforeEntries.push({ deviceId, color: beforeColor });
        afterEntries.push({ deviceId, color: afterColor });
      }
    });
    pendingColorUndoRef.current.clear();
    pendingColorAfterRef.current.clear();
    if (beforeEntries.length > 0) {
      pushHistory({
        kind: 'device_colors',
        label: beforeEntries.length > 1 ? `Recolor ${beforeEntries.length} cards` : 'Change card color',
        before: beforeEntries,
        after: afterEntries,
      });
    }
  }, [pushHistory]);

  const scheduleColorHistory = useCallback(
    (changes: Array<{ deviceId: number; before: string | null; after: string | null }>, debounce: boolean) => {
      if (debounce) {
        changes.forEach(({ deviceId, before, after }) => {
          if (!pendingColorUndoRef.current.has(deviceId)) {
            pendingColorUndoRef.current.set(deviceId, before);
          }
          pendingColorAfterRef.current.set(deviceId, after);
        });
        if (colorUndoFlushTimerRef.current) {
          window.clearTimeout(colorUndoFlushTimerRef.current);
        }
        colorUndoFlushTimerRef.current = window.setTimeout(flushPendingColorHistory, 350);
      } else {
        const diff = changes.filter((c) => c.before !== c.after);
        if (diff.length > 0) {
          pushHistory({
            kind: 'device_colors',
            label: diff.length > 1 ? `Recolor ${diff.length} cards` : 'Change card color',
            before: diff.map((c) => ({ deviceId: c.deviceId, color: c.before })),
            after: diff.map((c) => ({ deviceId: c.deviceId, color: c.after })),
          });
        }
      }
    },
    [flushPendingColorHistory, pushHistory]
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
      const existingNode = nodesRef.current.find((n) => n.id === nodeId);
      const prevColor = existingNode?.data?.color ? String(existingNode.data.color) : null;
      scheduleColorHistory([{ deviceId, before: prevColor, after: color }], debounce);
      setNodes((curr) =>
        curr.map((n) => (n.id === nodeId ? { ...n, data: { ...n.data, color } } : n))
      );
      setSelectedNode((curr) =>
        curr && curr.id === nodeId ? { ...curr, data: { ...curr.data, color } } : curr
      );
      persistDeviceColor(deviceId, color, debounce);
    },
    [canEdit, setNodes, persistDeviceColor, scheduleColorHistory]
  );

  const handleBatchColor = useCallback(
    (color: string | null, closeMenu = true, debounce = false) => {
      if (!canEdit || selectedDeviceNodes.length === 0) return;
      const targetIds = new Set(selectedDeviceNodes.map((n) => n.id));
      const changes = selectedDeviceNodes.map((n) => ({
        deviceId: Number(n.data.device_id),
        before: n.data?.color ? String(n.data.color) : null,
        after: color,
      }));
      scheduleColorHistory(changes, debounce);
      setNodes((curr) =>
        curr.map((n) => (targetIds.has(n.id) ? { ...n, data: { ...n.data, color } } : n))
      );
      if (closeMenu) setBatchColorOpen(false);
      selectedDeviceNodes.forEach((n) => {
        persistDeviceColor(Number(n.data.device_id), color, debounce);
      });
    },
    [canEdit, selectedDeviceNodes, setNodes, persistDeviceColor, scheduleColorHistory]
  );

  const applyHistoryEntry = useCallback(
    async (entry: CanvasHistoryEntry, direction: 'undo' | 'redo') => {
      setUndoBusy(true);
      try {
        if (entry.kind === 'positions') {
          const targetSnaps = direction === 'undo' ? entry.before : entry.after;
          const snapMap = new Map(targetSnaps.map((s) => [s.id, s]));
          const updatedNodes = nodesRef.current.map((n) => {
            const snap = snapMap.get(n.id);
            if (!snap) return n;
            if (snap.isAnnotation) {
              return {
                ...n,
                position: { x: snap.position.x, y: snap.position.y },
                ...(snap.width && snap.height
                  ? {
                      width: snap.width,
                      height: snap.height,
                      style: { ...n.style, width: snap.width, height: snap.height },
                    }
                  : {}),
              };
            }
            const nextNode: Node = {
              ...n,
              position: { x: snap.position.x, y: snap.position.y },
              width: snap.width,
              height: snap.height,
            };
            return nextNode;
          });
          setNodes(updatedNodes);

          const targetPreset = direction === 'undo' ? entry.beforePreset : entry.afterPreset;
          if (targetPreset) {
            setLayoutPreset(targetPreset);
            if (targetPreset !== 'CUSTOM') {
              setLayoutDir(targetPreset);
              layoutDirRef.current = targetPreset;
            }
          }

          if (canEdit) {
            for (const snap of targetSnaps) {
              if (snap.isAnnotation && snap.annotationId) {
                await api
                  .put(`/topology/annotations/${snap.annotationId}`, {
                    x: snap.position.x,
                    y: snap.position.y,
                    ...(snap.width ? { width: snap.width } : {}),
                    ...(snap.height ? { height: snap.height } : {}),
                  })
                  .catch(() => {});
              }
            }
            const hasLayoutNodes = targetSnaps.some((s) => !s.isAnnotation);
            if (hasLayoutNodes && scopeKey) {
              const deviceOrGroupNodes = updatedNodes.filter(
                (n) => n.type !== 'zoneNode' && n.type !== 'noteNode'
              );
              await api
                .put('/topology/layout', {
                  mode,
                  scope_key: scopeKey,
                  positions: deviceOrGroupNodes.map((n) => {
                    const { width, height } = getExplicitNodeSize(n);
                    return {
                      node_id: n.id,
                      x: n.position.x,
                      y: n.position.y,
                      ...(width !== undefined ? { width } : {}),
                      ...(height !== undefined ? { height } : {}),
                    };
                  }),
                })
                .catch(() => {});
              setHasSavedLayout(true);
            }
          }
        } else if (entry.kind === 'device_colors') {
          const targets = direction === 'undo' ? entry.before : entry.after;
          const colorByNodeId = new Map(targets.map((t) => [`device-${t.deviceId}`, t.color]));
          setNodes((curr) =>
            curr.map((n) =>
              colorByNodeId.has(n.id)
                ? { ...n, data: { ...n.data, color: colorByNodeId.get(n.id) ?? null } }
                : n
            )
          );
          setSelectedNode((curr) =>
            curr && colorByNodeId.has(curr.id)
              ? { ...curr, data: { ...curr.data, color: colorByNodeId.get(curr.id) ?? null } }
              : curr
          );
          if (canEdit) {
            await Promise.all(
              targets.map((t) => api.put(`/devices/${t.deviceId}`, { color: t.color }).catch(() => {}))
            );
          }
        } else if (entry.kind === 'edge_reconnect') {
          const target = direction === 'undo' ? entry.before : entry.after;
          setEdges((els) =>
            els.map((e) =>
              e.id === entry.edgeId
                ? {
                    ...e,
                    source: target.source,
                    target: target.target,
                    sourceHandle: target.sourceHandle,
                    targetHandle: target.targetHandle,
                  }
                : e
            )
          );
          if (canEdit) {
            await api
              .put(`/links/${entry.linkId}`, {
                source_device_id: target.sourceDeviceId,
                target_device_id: target.targetDeviceId,
                source_handle: target.sourceHandle,
                target_handle: target.targetHandle,
              })
              .catch(() => {});
          }
        }
      } finally {
        setUndoBusy(false);
      }
    },
    [canEdit, mode, scopeKey, setEdges, setNodes]
  );

  const handleUndo = useCallback(async () => {
    if (!canEdit || undoBusy || undoStack.length === 0) return;
    const entry = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev.slice(-(MAX_UNDO_HISTORY - 1)), entry]);
    await applyHistoryEntry(entry, 'undo');
  }, [canEdit, undoBusy, undoStack, applyHistoryEntry]);

  const handleRedo = useCallback(async () => {
    if (!canEdit || undoBusy || redoStack.length === 0) return;
    const entry = redoStack[redoStack.length - 1];
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev.slice(-(MAX_UNDO_HISTORY - 1)), entry]);
    await applyHistoryEntry(entry, 'redo');
  }, [canEdit, undoBusy, redoStack, applyHistoryEntry]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!canEdit) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (connectPair || addDeviceOpen || addAnnKind || saveViewOpen || linkStylesOpen) return;
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const key = e.key.toLowerCase();
        if (key === 'z' && !e.shiftKey) {
          if (undoStack.length > 0) {
            e.preventDefault();
            handleUndo().catch(() => {});
          }
        } else if ((key === 'z' && e.shiftKey) || key === 'y') {
          if (redoStack.length > 0) {
            e.preventDefault();
            handleRedo().catch(() => {});
          }
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    canEdit,
    connectPair,
    addDeviceOpen,
    addAnnKind,
    saveViewOpen,
    linkStylesOpen,
    undoStack.length,
    redoStack.length,
    handleUndo,
    handleRedo,
  ]);

  const handleSaveLayout = async () => {
    if (!scopeKey) return;
    setSaving(true);
    try {
      const deviceOrGroupNodes = nodes.filter((n) => n.type !== 'zoneNode' && n.type !== 'noteNode');
      await api.put('/topology/layout', {
        mode,
        scope_key: scopeKey,
        positions: deviceOrGroupNodes.map((n) => {
          const { width, height } = getExplicitNodeSize(n);
          return {
            node_id: n.id,
            x: n.position.x,
            y: n.position.y,
            ...(width !== undefined ? { width } : {}),
            ...(height !== undefined ? { height } : {}),
          };
        }),
      });
      setHasSavedLayout(true);
      setLayoutPreset('CUSTOM');
      toast.success('Saved topology layout');
    } catch (err: any) {
      toast.error(err.message || 'Failed to save layout');
    } finally {
      setSaving(false);
    }
  };

  const handleResetLayout = async () => {
    const beforeSnaps = captureNodeGeometry(
      nodesRef.current.filter((n) => n.type !== 'zoneNode' && n.type !== 'noteNode')
    );
    const beforePreset = layoutPreset;
    if (scopeKey && canEdit) {
      await api.del(`/topology/layout?mode=${mode}&scope_key=${encodeURIComponent(scopeKey)}`).catch(() => {});
    }
    setHasSavedLayout(false);
    setLayoutPreset(layoutDirRef.current);
    const nextNodes = await loadTopology(true, undefined, layoutDirRef.current);
    if (nextNodes && beforeSnaps.length > 0) {
      pushHistory({
        kind: 'positions',
        label: 'Reset auto-layout',
        before: beforeSnaps,
        after: captureNodeGeometry(
          nextNodes.filter((n) => n.type !== 'zoneNode' && n.type !== 'noteNode')
        ),
        beforePreset,
        afterPreset: layoutDirRef.current,
      });
    }
  };

  const handleDirectionChange = async (preset: 'CUSTOM' | LayoutDirection) => {
    const beforeSnaps = captureNodeGeometry(
      nodesRef.current.filter((n) => n.type !== 'zoneNode' && n.type !== 'noteNode')
    );
    const beforePreset = layoutPreset;
    if (preset === 'CUSTOM') {
      setLayoutPreset('CUSTOM');
      const nextNodes = await loadTopology(false);
      if (nextNodes && beforeSnaps.length > 0) {
        pushHistory({
          kind: 'positions',
          label: 'Switch to custom layout',
          before: beforeSnaps,
          after: captureNodeGeometry(
            nextNodes.filter((n) => n.type !== 'zoneNode' && n.type !== 'noteNode')
          ),
          beforePreset,
          afterPreset: 'CUSTOM',
        });
      }
      return;
    }
    setLayoutPreset(preset);
    setLayoutDir(preset);
    layoutDirRef.current = preset;
    const nextNodes = await loadTopology(true, undefined, preset);
    if (nextNodes && beforeSnaps.length > 0) {
      pushHistory({
        kind: 'positions',
        label: `Auto-layout (${preset.toLowerCase()})`,
        before: beforeSnaps,
        after: captureNodeGeometry(
          nextNodes.filter((n) => n.type !== 'zoneNode' && n.type !== 'noteNode')
        ),
        beforePreset,
        afterPreset: preset,
      });
    }
  };

  const handleLoadSavedView = async (viewId: string) => {
    setActiveViewId(viewId);
    if (!viewId) return;
    const view = views.find((v) => String(v.id) === viewId);
    if (!view) return;
    pendingViewRef.current = { positions: view.positions, dir: view.layout_direction };
    layoutDirRef.current = view.layout_direction;
    setMode(view.view_mode);
    setLayoutDir(view.layout_direction);
    setSiteId(String(view.filters?.site_id || ''));
    setVlanId(String(view.filters?.vlan_id || ''));
    setRole(String(view.filters?.role || ''));
    setIpStack((view.filters?.ip_stack as any) || 'all');
    if (typeof view.filters?.show_wireless === 'boolean') setShowWireless(view.filters.show_wireless);
    if (typeof view.filters?.show_vpns === 'boolean') setShowVpns(view.filters.show_vpns);
    if (typeof view.filters?.show_zones === 'boolean') setShowZones(view.filters.show_zones);
    // If filters/mode happen to match current state (so loadTopology dep didn't change), trigger directly
    queueMicrotask(() => {
      if (pendingViewRef.current) {
        const pending = pendingViewRef.current;
        pendingViewRef.current = null;
        loadTopology(false, pending.positions, pending.dir).catch(() => {});
      }
    });
  };

  const handleSaveNamedView = async (name: string, description: string) => {
    const posMap: Record<string, { x: number; y: number; width?: number; height?: number }> = {};
    nodes.forEach((n) => {
      const { width, height } = getExplicitNodeSize(n);
      posMap[n.id] = {
        x: n.position.x,
        y: n.position.y,
        ...(width !== undefined ? { width } : {}),
        ...(height !== undefined ? { height } : {}),
      };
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
    try {
      await api.del(`/topology/views/${id}`);
      if (String(id) === activeViewId) setActiveViewId('');
      toast.success('Deleted saved view');
      await loadMeta();
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete view');
    }
  };

  const handleExport = async (fmt: 'png' | 'svg') => {
    if (!wrapperRef.current) return;
    try {
      const { toPng, toSvg } = await import('html-to-image');
      const bg = resolvedTheme === 'dark' ? '#0a0d14' : '#f4f6fb';
      const filter = (el: HTMLElement) => {
        const cls = el?.classList;
        if (!cls) return true;
        return !cls.contains('react-flow__controls') && !cls.contains('react-flow__minimap') && !cls.contains('canvas-hud-exclude');
      };
      const dataUrl =
        fmt === 'png'
          ? await toPng(wrapperRef.current, { backgroundColor: bg, filter })
          : await toSvg(wrapperRef.current, { backgroundColor: bg, filter });
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `coreipam-canvas-${mode}.${fmt}`;
      a.click();
      toast.success(`Exported ${fmt.toUpperCase()}`);
    } catch (err: any) {
      toast.error(err.message || `Failed to export ${fmt.toUpperCase()}`);
    }
  };

  const deviceCount = nodes.filter((n) => n.type === 'deviceNode').length;

  return (
    <div className="space-y-2.5 h-[calc(100vh-2rem)] lg:h-[calc(100vh-3rem)] flex flex-col">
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
              <div className="inline-flex rounded-lg border bg-[var(--surface)] overflow-hidden">
                <button
                  onClick={() => handleUndo().catch(() => {})}
                  disabled={undoBusy || undoStack.length === 0}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 hover:bg-[var(--surface-2)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                  title={
                    undoStack.length > 0
                      ? `Undo: ${undoStack[undoStack.length - 1].label} (Ctrl+Z)`
                      : 'Nothing to undo (Ctrl+Z)'
                  }
                >
                  <Undo2 className="w-3.5 h-3.5" /> Undo
                </button>
                <button
                  onClick={() => handleRedo().catch(() => {})}
                  disabled={undoBusy || redoStack.length === 0}
                  className="inline-flex items-center px-2 py-1.5 border-l hover:bg-[var(--surface-2)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                  title={
                    redoStack.length > 0
                      ? `Redo: ${redoStack[redoStack.length - 1].label} (Ctrl+Y)`
                      : 'Nothing to redo (Ctrl+Y)'
                  }
                >
                  <Redo2 className="w-3.5 h-3.5" />
                </button>
              </div>
              <button
                onClick={handleSaveLayout}
                disabled={saving}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border bg-[var(--surface)] hover:bg-[var(--surface-2)]"
              >
                <Save className="w-3.5 h-3.5" /> Save
              </button>
              <button
                onClick={handleResetLayout}
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border bg-[var(--surface)] hover:bg-[var(--surface-2)]"
                title="Reset to auto-layout"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </>
          )}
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
            {roleOptions.map((r) => (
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
            onClick={() => setSnapToGrid((v) => !v)}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border transition-colors ${
              snapToGrid
                ? 'bg-indigo-500/15 border-indigo-500/40 text-indigo-700 dark:text-indigo-300 font-medium'
                : 'bg-[var(--surface)] text-[var(--fg-muted)] hover:text-[var(--fg)]'
            }`}
            title={`Snap dragged items to ${GRID_SIZE}px grid`}
          >
            <Grid2x2 className="w-3 h-3" /> Snap Grid
          </button>
          <button
            onClick={() => setSnapToObjects((v) => !v)}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border transition-colors ${
              snapToObjects
                ? 'bg-indigo-500/15 border-indigo-500/40 text-indigo-700 dark:text-indigo-300 font-medium'
                : 'bg-[var(--surface)] text-[var(--fg-muted)] hover:text-[var(--fg)]'
            }`}
            title="Snap dragged items to nearby objects with alignment guides"
          >
            <Magnet className="w-3 h-3" /> Snap Objects
          </button>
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
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 border border-indigo-500/40 font-medium"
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
                  ? 'bg-indigo-500/15 border-indigo-500/40 text-indigo-700 dark:text-indigo-300 font-medium'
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
          <div className="canvas-hud-exclude absolute top-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border bg-[var(--surface)]/95 backdrop-blur shadow-xl text-xs">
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
          onNodesChange={handleNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={handleConnect}
          onReconnect={handleReconnect}
          edgesReconnectable={canEdit}
          onNodeDragStart={handleDragStartCapture}
          onSelectionDragStart={handleDragStartCapture}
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
          <Background
            gap={GRID_SIZE}
            size={snapToGrid ? 1.5 : 1}
            offset={(GRID_SIZE + (snapToGrid ? 1.5 : 1)) / 2}
            color="var(--border)"
          />
          {snapGuides.length > 0 && (
            <ViewportPortal>
              <svg
                className="pointer-events-none"
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  width: 1,
                  height: 1,
                  overflow: 'visible',
                  zIndex: 1000,
                }}
              >
                {snapGuides.map((guide, idx) =>
                  guide.orientation === 'vertical' ? (
                    <g key={`v-${idx}`}>
                      <line
                        x1={guide.position}
                        y1={guide.start}
                        x2={guide.position}
                        y2={guide.end}
                        stroke="#38bdf8"
                        strokeWidth={1.25}
                        strokeDasharray="4 3"
                        vectorEffect="non-scaling-stroke"
                      />
                    </g>
                  ) : (
                    <g key={`h-${idx}`}>
                      <line
                        x1={guide.start}
                        y1={guide.position}
                        x2={guide.end}
                        y2={guide.position}
                        stroke="#38bdf8"
                        strokeWidth={1.25}
                        strokeDasharray="4 3"
                        vectorEffect="non-scaling-stroke"
                      />
                    </g>
                  )
                )}
              </svg>
            </ViewportPortal>
          )}
          <Controls />
          <MiniMap
            nodeStrokeWidth={2}
            nodeColor={(n) => (n.data?.color ? String(n.data.color) : '#6366f1')}
            className="!bg-[var(--surface)] !border"
          />
        </ReactFlow>

        {/* Bottom-left Legend & Stats HUD */}
        <div className="canvas-hud-exclude absolute bottom-3 left-14 hidden sm:flex items-center gap-3 px-3 py-1.5 rounded-lg border bg-[var(--surface)]/90 backdrop-blur text-[10px] text-[var(--fg-muted)] max-w-[calc(100%-96px)] overflow-x-auto">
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
                disabled={!canEdit}
                onClick={() => canEdit && setLinkStylesOpen(true)}
                className="inline-flex items-center gap-1.5 shrink-0 hover:text-[var(--fg)] transition-colors disabled:cursor-default"
                title={canEdit ? `Configure ${lt} line style` : `${lt} link`}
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
