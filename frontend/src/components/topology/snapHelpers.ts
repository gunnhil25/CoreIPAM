import { Node } from '@xyflow/react';

export const GRID_SIZE = 20;
export const OBJECT_SNAP_THRESHOLD = 8;

export interface SnapGuideLine {
  orientation: 'vertical' | 'horizontal';
  position: number;
  start: number;
  end: number;
}

export interface DraggedNodeTarget {
  node: Node;
  nextPos: { x: number; y: number };
}

export interface ObjectSnapResult {
  dx: number;
  dy: number;
  snappedX: boolean;
  snappedY: boolean;
  guides: SnapGuideLine[];
}

export function snapValueToGrid(value: number, gridSize = GRID_SIZE): number {
  return Math.round(value / gridSize) * gridSize;
}

export function getParentRootOffset(
  parentId: string | null | undefined,
  allNodes: Node[]
): { x: number; y: number } {
  let x = 0;
  let y = 0;
  if (!parentId) return { x, y };
  const byId = new Map(allNodes.map((n) => [n.id, n]));
  let currId: string | null | undefined = parentId;
  const seen = new Set<string>();
  while (currId && !seen.has(currId)) {
    seen.add(currId);
    const parent = byId.get(currId);
    if (!parent) break;
    x += parent.position.x;
    y += parent.position.y;
    currId = parent.parentId;
  }
  return { x, y };
}

export function getNodeDimensions(node: Node): { width: number; height: number } {
  const explicitW = typeof node.width === 'number' && node.width > 0 ? node.width : null;
  const explicitH = typeof node.height === 'number' && node.height > 0 ? node.height : null;
  const measuredW = typeof node.measured?.width === 'number' && node.measured.width > 0 ? node.measured.width : null;
  const measuredH = typeof node.measured?.height === 'number' && node.measured.height > 0 ? node.measured.height : null;
  const styleW = typeof node.style?.width === 'number' && node.style.width > 0 ? node.style.width : null;
  const styleH = typeof node.style?.height === 'number' && node.style.height > 0 ? node.style.height : null;

  const defaultW = node.type === 'groupNode' || node.type === 'zoneNode' ? 250 : 210;
  const defaultH = node.type === 'groupNode' || node.type === 'zoneNode' ? 140 : 78;

  return {
    width: explicitW ?? measuredW ?? styleW ?? defaultW,
    height: explicitH ?? measuredH ?? styleH ?? defaultH,
  };
}

interface Box {
  left: number;
  right: number;
  centerX: number;
  top: number;
  bottom: number;
  centerY: number;
}

function makeBox(x: number, y: number, width: number, height: number): Box {
  return {
    left: x,
    right: x + width,
    centerX: x + width / 2,
    top: y,
    bottom: y + height,
    centerY: y + height / 2,
  };
}

export function computeObjectSnap(
  draggedItems: DraggedNodeTarget[],
  allNodes: Node[],
  threshold = OBJECT_SNAP_THRESHOLD
): ObjectSnapResult {
  if (draggedItems.length === 0) {
    return { dx: 0, dy: 0, snappedX: false, snappedY: false, guides: [] };
  }

  const draggedIds = new Set(draggedItems.map((d) => d.node.id));
  const sharedParentId = draggedItems[0].node.parentId ?? null;
  const allSameParent = draggedItems.every((d) => (d.node.parentId ?? null) === sharedParentId);
  if (!allSameParent) {
    return { dx: 0, dy: 0, snappedX: false, snappedY: false, guides: [] };
  }

  // Combined bounding box of the dragged node(s)
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const item of draggedItems) {
    const { width, height } = getNodeDimensions(item.node);
    minX = Math.min(minX, item.nextPos.x);
    maxX = Math.max(maxX, item.nextPos.x + width);
    minY = Math.min(minY, item.nextPos.y);
    maxY = Math.max(maxY, item.nextPos.y + height);
  }
  const dragBox = makeBox(minX, minY, maxX - minX, maxY - minY);

  // Compare against sibling nodes in the same coordinate space
  const targetBoxes: Box[] = [];
  for (const n of allNodes) {
    if (draggedIds.has(n.id) || n.hidden) continue;
    if ((n.parentId ?? null) !== sharedParentId) continue;
    const { width, height } = getNodeDimensions(n);
    targetBoxes.push(makeBox(n.position.x, n.position.y, width, height));
  }

  if (targetBoxes.length === 0) {
    return { dx: 0, dy: 0, snappedX: false, snappedY: false, guides: [] };
  }

  let bestDx = 0;
  let bestAbsDx = threshold + 1;
  let bestSnapXLine: number | null = null;

  let bestDy = 0;
  let bestAbsDy = threshold + 1;
  let bestSnapYLine: number | null = null;

  const dragXAnchors = [dragBox.left, dragBox.centerX, dragBox.right];
  const dragYAnchors = [dragBox.top, dragBox.centerY, dragBox.bottom];

  for (const target of targetBoxes) {
    const targetXAnchors = [target.left, target.centerX, target.right];
    for (const da of dragXAnchors) {
      for (const ta of targetXAnchors) {
        const delta = ta - da;
        const abs = Math.abs(delta);
        if (abs <= threshold && abs < bestAbsDx) {
          bestAbsDx = abs;
          bestDx = delta;
          bestSnapXLine = ta;
        }
      }
    }

    const targetYAnchors = [target.top, target.centerY, target.bottom];
    for (const da of dragYAnchors) {
      for (const ta of targetYAnchors) {
        const delta = ta - da;
        const abs = Math.abs(delta);
        if (abs <= threshold && abs < bestAbsDy) {
          bestAbsDy = abs;
          bestDy = delta;
          bestSnapYLine = ta;
        }
      }
    }
  }

  const snappedX = bestSnapXLine !== null;
  const snappedY = bestSnapYLine !== null;
  const guides: SnapGuideLine[] = [];
  const GUIDE_PAD = 24;

  const snappedDragBox = makeBox(
    dragBox.left + (snappedX ? bestDx : 0),
    dragBox.top + (snappedY ? bestDy : 0),
    dragBox.right - dragBox.left,
    dragBox.bottom - dragBox.top
  );

  // Compute root-space offset if dragged nodes are nested inside a parent group
  const { x: offsetX, y: offsetY } = getParentRootOffset(sharedParentId, allNodes);

  if (snappedX && bestSnapXLine !== null) {
    let startY = snappedDragBox.top;
    let endY = snappedDragBox.bottom;
    for (const target of targetBoxes) {
      if (
        Math.abs(target.left - bestSnapXLine) < 0.5 ||
        Math.abs(target.centerX - bestSnapXLine) < 0.5 ||
        Math.abs(target.right - bestSnapXLine) < 0.5
      ) {
        startY = Math.min(startY, target.top);
        endY = Math.max(endY, target.bottom);
      }
    }
    guides.push({
      orientation: 'vertical',
      position: bestSnapXLine + offsetX,
      start: startY - GUIDE_PAD + offsetY,
      end: endY + GUIDE_PAD + offsetY,
    });
  }

  if (snappedY && bestSnapYLine !== null) {
    let startX = snappedDragBox.left;
    let endX = snappedDragBox.right;
    for (const target of targetBoxes) {
      if (
        Math.abs(target.top - bestSnapYLine) < 0.5 ||
        Math.abs(target.centerY - bestSnapYLine) < 0.5 ||
        Math.abs(target.bottom - bestSnapYLine) < 0.5
      ) {
        startX = Math.min(startX, target.left);
        endX = Math.max(endX, target.right);
      }
    }
    guides.push({
      orientation: 'horizontal',
      position: bestSnapYLine + offsetY,
      start: startX - GUIDE_PAD + offsetX,
      end: endX + GUIDE_PAD + offsetX,
    });
  }

  return {
    dx: snappedX ? bestDx : 0,
    dy: snappedY ? bestDy : 0,
    snappedX,
    snappedY,
    guides,
  };
}
