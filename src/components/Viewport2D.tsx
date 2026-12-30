import React, { useEffect, useRef, useState } from 'react';
import {
  ZoomIn,
  ZoomOut,
  Maximize2,
  Grid3x3,
  Navigation,
  Layers,
  Activity,
  AlertTriangle,
  Crosshair,
  Signpost,
} from 'lucide-react';
import { Camera2D, render2DScene } from '../engine/canvas2d';
import { distanceToRoad, sampleRoadAt } from '../engine/geometry';
import { snapWorldPoint } from '../engine/analysis';
import { TrafficSimulation } from '../engine/simulation';
import {
  ControlType,
  EditorTool,
  IntersectionNode,
  PlaceableKind,
  RoadSegment,
  RoadSurfaceTexture,
  SelectionTarget,
  SideOption,
  SimulationSnapshot,
  SiteDisplayMode,
} from '../types/traffic';

interface Viewport2DProps {
  simRef: React.MutableRefObject<TrafficSimulation>;
  snapshotRef: React.MutableRefObject<SimulationSnapshot>;
  activeTool: EditorTool;
  activePlaceable?: PlaceableKind | null;
  riverDraftPoints?: { x: number; z: number }[];
  selection: SelectionTarget | null;
  selections?: SelectionTarget[];
  onSelect: (target: SelectionTarget | null) => void;
  onMultiSelect?: (targets: SelectionTarget[]) => void;
  onMoveMultiple?: (dx: number, dz: number) => void;
  onUpdateRoad?: (roadId: string, patch: Partial<RoadSegment>) => void;
  onUpdateNode?: (nodeId: string, patch: Partial<IntersectionNode>) => void;
  onDeleteTarget?: (target: SelectionTarget) => void;
  onDeleteMultiple?: () => void;
  onAddNode: (x: number, z: number) => string;
  onConnectRoad: (fromNodeId: string, toNodeId: string, customName?: string) => void;
  onAddIsland: (x: number, z: number) => void;
  onCycleMedian: (roadId: string) => void;
  onMoveNode: (nodeId: string, x: number, z: number) => void;
  onMoveIsland: (islandId: string, x: number, z: number) => void;
  onPlaceItem?: (x: number, z: number) => void;
  onAddRiverPoint?: (x: number, z: number) => void;
  onMoveAsset?: (id: string, x: number, z: number) => void;
  onMoveProp?: (id: string, x: number, z: number) => void;
  onMoveStopLine?: (roadId: string, end: 'from' | 'to', setback: number) => void;
  onInsertSplicePoint: (roadId: string, x: number, z: number) => void;
  onMoveSplicePoint: (roadId: string, index: number, x: number, z: number) => void;
  onDeleteSplicePoint: (roadId: string, index: number) => void;
  networkVersion: number;
  losMode?: boolean;
  siteDisplayMode?: SiteDisplayMode;
  showStreetNames?: boolean;
  showConnectors?: boolean;
  onToggleStreetNames?: () => void;
}

export const Viewport2D: React.FC<Viewport2DProps> = ({
  simRef,
  snapshotRef,
  activeTool,
  activePlaceable,
  riverDraftPoints,
  selection,
  selections = [],
  onSelect,
  onMultiSelect,
  onMoveMultiple,
  onUpdateRoad,
  onUpdateNode,
  onDeleteTarget,
  onDeleteMultiple,
  onAddNode,
  onConnectRoad,
  onAddIsland,
  onCycleMedian,
  onMoveNode,
  onMoveIsland,
  onPlaceItem,
  onAddRiverPoint,
  onMoveAsset,
  onMoveProp,
  onMoveStopLine,
  onInsertSplicePoint,
  onMoveSplicePoint,
  onDeleteSplicePoint,
  networkVersion,
  losMode = false,
  siteDisplayMode,
  showStreetNames = true,
  showConnectors = true,
  onToggleStreetNames,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const camRef = useRef<Camera2D>({ x: 0, z: 0, zoom: 4.2 });

  const [showGrid, setShowGrid] = useState(true);
  const [showLabels, setShowLabels] = useState(true);
  const [showArrows, setShowArrows] = useState(true);
  const [showQueueBars, setShowQueueBars] = useState(true);
  const [showConflicts, setShowConflicts] = useState(true);
  const [showErrors, setShowErrors] = useState(true);
  const [hoverRoadId, setHoverRoadId] = useState<string | null>(null);
  const [hoverNodeId, setHoverNodeId] = useState<string | null>(null);
  const [hoverErrorId, setHoverErrorId] = useState<string | null>(null);
  const [roadDraftFromId, setRoadDraftFromId] = useState<string | null>(null);
  const [newRoadName, setNewRoadName] = useState('');
  const [cursorWorld, setCursorWorld] = useState<{ x: number; z: number } | null>(null);
  const [ctxMenu, setCtxMenu] = useState<{
    sx: number;
    sy: number;
    wx: number;
    wz: number;
    target: SelectionTarget;
  } | null>(null);

  const dragRef = useRef<{
    active: boolean;
    mode: 'pan' | 'node' | 'island' | 'splice' | 'asset' | 'prop' | 'stopline' | 'multi';
    id?: string;
    spliceIndex?: number;
    stopEnd?: 'from' | 'to';
    startX: number;
    startY: number;
    lastWx: number;
    lastWz: number;
    origX: number;
    origZ: number;
  }>({ active: false, mode: 'pan', startX: 0, startY: 0, lastWx: 0, lastWz: 0, origX: 0, origZ: 0 });

  // Fit view nicely when switching networks
  useEffect(() => {
    const net = simRef.current.network;
    if (net.nodes.length === 0) return;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const n of net.nodes) {
      if (n.x < minX) minX = n.x;
      if (n.x > maxX) maxX = n.x;
      if (n.z < minZ) minZ = n.z;
      if (n.z > maxZ) maxZ = n.z;
    }
    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    const spanX = Math.max(80, maxX - minX + 40);
    const spanZ = Math.max(70, maxZ - minZ + 40);
    const el = containerRef.current;
    if (el) {
      const zx = el.clientWidth / spanX;
      const zy = el.clientHeight / spanZ;
      camRef.current = { x: cx, z: cz, zoom: Math.max(1.5, Math.min(8.5, Math.min(zx, zy) * 0.94)) };
    }
    setRoadDraftFromId(null);
  }, [networkVersion, simRef]);

  // Clear draft when changing away from road tool
  useEffect(() => {
    if (activeTool !== 'road') setRoadDraftFromId(null);
  }, [activeTool]);

  // Store latest options in ref so animation loop reads smoothly without recreating
  const optsRef = useRef({
    showGrid,
    showLabels,
    showStreetNames,
    showConnectors,
    showArrows,
    showQueueBars,
    showConflicts,
    showErrors,
    losMode,
    siteDisplayMode,
    selection,
    selections,
    hoverRoadId,
    hoverNodeId,
    hoverErrorId,
    roadDraftFromId,
    pendingRoadName: newRoadName,
    cursorWorld,
    activeTool,
    riverDraftPoints,
  });
  optsRef.current = {
    showGrid,
    showLabels,
    showStreetNames,
    showConnectors,
    showArrows,
    showQueueBars,
    showConflicts,
    showErrors,
    losMode,
    siteDisplayMode,
    selection,
    selections,
    hoverRoadId,
    hoverNodeId,
    hoverErrorId,
    roadDraftFromId,
    pendingRoadName: newRoadName,
    cursorWorld,
    activeTool,
    riverDraftPoints,
  };

  useEffect(() => {
    let raf = 0;
    const draw = () => {
      const canvas = canvasRef.current;
      const container = containerRef.current;
      if (canvas && container) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = Math.max(1, container.clientWidth);
        const h = Math.max(1, container.clientHeight);
        if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
          canvas.width = Math.round(w * dpr);
          canvas.height = Math.round(h * dpr);
          canvas.style.width = `${w}px`;
          canvas.style.height = `${h}px`;
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          render2DScene(ctx, w, h, simRef.current, snapshotRef.current, camRef.current, {
            showLabels: optsRef.current.showLabels,
            showStreetNames: optsRef.current.showStreetNames,
            showConnectors: optsRef.current.showConnectors,
            showSignals: true,
            showArrows: optsRef.current.showArrows,
            showQueueBars: optsRef.current.showQueueBars,
            showGrid: optsRef.current.showGrid,
            showConflicts: optsRef.current.showConflicts,
            showErrors: optsRef.current.showErrors,
            losMode: optsRef.current.losMode,
            siteDisplayMode: optsRef.current.siteDisplayMode,
            selection: optsRef.current.selection,
            selections: optsRef.current.selections,
            hoverRoadId: optsRef.current.hoverRoadId,
            hoverNodeId: optsRef.current.hoverNodeId,
            hoverErrorId: optsRef.current.hoverErrorId,
            roadDraftFromId: optsRef.current.roadDraftFromId,
            pendingRoadName: optsRef.current.activeTool === 'road' ? optsRef.current.pendingRoadName : undefined,
            cursorWorld: optsRef.current.cursorWorld,
            activeTool: optsRef.current.activeTool,
            riverDraftPoints: optsRef.current.riverDraftPoints,
          });
        }
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [simRef, snapshotRef]);

  const screenToWorld = (clientX: number, clientY: number) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const cam = camRef.current;
    return {
      x: (sx - rect.width / 2) / cam.zoom + cam.x,
      z: (sy - rect.height / 2) / cam.zoom + cam.z,
    };
  };

  const findSpliceHandle = (wx: number, wz: number): { roadId: string; index: number } | null => {
    const sim = simRef.current;
    const hitR = Math.max(2.6, 8 / camRef.current.zoom);
    // Prioritize handles on currently selected road
    if (selection?.kind === 'road') {
      const selRoad = sim.network.roads.find((r) => r.id === selection.id);
      const pts = selRoad?.splicePoints;
      if (selRoad && pts) {
        for (let i = 0; i < pts.length; i++) {
          if (Math.hypot(wx - pts[i].x, wz - pts[i].z) <= hitR) {
            return { roadId: selRoad.id, index: i };
          }
        }
      }
    }
    if (activeTool === 'splice') {
      for (const road of sim.network.roads) {
        const pts = road.splicePoints;
        if (!pts) continue;
        for (let i = 0; i < pts.length; i++) {
          if (Math.hypot(wx - pts[i].x, wz - pts[i].z) <= hitR) {
            return { roadId: road.id, index: i };
          }
        }
      }
    }
    return null;
  };

  const findStopLineHandle = (wx: number, wz: number): { roadId: string; end: 'from' | 'to' } | null => {
    if (selection?.kind !== 'road' || !onMoveStopLine) return null;
    const g = simRef.current.geoms.get(selection.id);
    if (!g) return null;
    const hitR = Math.max(3.0, 12 / camRef.current.zoom);
    for (const end of ['to', 'from'] as const) {
      const node = end === 'to' ? g.toNode : g.fromNode;
      if (node.controlType === 'external') continue;
      const offset = end === 'to' ? (g.road.stopLineOffsetTo ?? 0) : (g.road.stopLineOffsetFrom ?? 0);
      const dStop = end === 'to' ? g.length - g.trimTo - 0.5 - offset : g.trimFrom + 0.5 + offset;
      const sp = sampleRoadAt(g, Math.max(0, Math.min(g.length, dStop)));
      const dSign = end === 'to' ? 1 : -1;
      const lat = g.sideSign * dSign * (g.medianHalf + g.road.laneWidth * (end === 'to' ? g.road.lanesForward : g.road.lanesBackward) * 0.5);
      const hx = sp.x + sp.rx * lat;
      const hz = sp.z + sp.rz * lat;
      if (Math.hypot(wx - hx, wz - hz) <= hitR) {
        return { roadId: g.road.id, end };
      }
    }
    return null;
  };

  const findErrorHit = (wx: number, wz: number): string | null => {
    const errs = snapshotRef.current.errors || [];
    const hitR = Math.max(3.2, 16 / camRef.current.zoom);
    for (const err of errs) {
      if (Math.hypot(wx - err.x, wz - err.z) <= hitR) return err.id;
    }
    return null;
  };

  const findHit = (wx: number, wz: number) => {
    const sim = simRef.current;
    // 1. Vehicles
    for (let i = sim.vehicles.length - 1; i >= 0; i--) {
      const v = sim.vehicles[i];
      if (Math.hypot(wx - v.x, wz - v.z) <= Math.max(2.6, v.length * 0.58)) {
        return { kind: 'vehicle' as const, id: String(v.id) };
      }
    }
    // 2. Street Assets (signals, lights, furniture)
    const assets = sim.network.assets || [];
    for (let i = assets.length - 1; i >= 0; i--) {
      const a = assets[i];
      const hitR = a.type === 'guardrail' ? Math.max(3.5, (a.length ?? 12) * 0.4) : 2.6;
      if (Math.hypot(wx - a.x, wz - a.z) <= hitR) {
        return { kind: 'asset' as const, id: a.id };
      }
    }
    // 3. Islands
    for (const isl of sim.network.islands) {
      if (Math.hypot(wx - isl.x, wz - isl.z) <= Math.max(3.5, Math.max(isl.length, isl.width) * 0.55)) {
        return { kind: 'island' as const, id: isl.id };
      }
    }
    // 4. Nodes
    for (const n of sim.network.nodes) {
      const hitR = n.controlType === 'external' ? 5.5 : 10.5;
      if (Math.hypot(wx - n.x, wz - n.z) <= hitR) {
        return { kind: 'node' as const, id: n.id };
      }
    }
    // 5. Roads (curved spline distance)
    for (const g of sim.geoms.values()) {
      const d = distanceToRoad(g, wx, wz).dist;
      if (d <= g.halfWidthTotal + 2.0) {
        return { kind: 'road' as const, id: g.road.id };
      }
    }
    // 6. Environment Props (non-grass first, then grass patches)
    const props = sim.network.envProps || [];
    for (let i = props.length - 1; i >= 0; i--) {
      const p = props[i];
      if (p.type === 'grass_patch') continue;
      const r = p.type.startsWith('building_')
        ? Math.max((p.width ?? 16), (p.depth ?? 14)) * 0.5 * p.scale
        : 3.4 * p.scale;
      if (Math.hypot(wx - p.x, wz - p.z) <= r) {
        return { kind: 'prop' as const, id: p.id };
      }
    }
    for (let i = props.length - 1; i >= 0; i--) {
      const p = props[i];
      if (p.type !== 'grass_patch') continue;
      const r = Math.max(p.width ?? 28, p.depth ?? 22) * 0.45 * p.scale;
      if (Math.hypot(wx - p.x, wz - p.z) <= r) {
        return { kind: 'prop' as const, id: p.id };
      }
    }
    // 7. Rivers
    for (const rv of sim.network.rivers || []) {
      for (let j = 0; j < rv.points.length - 1; j++) {
        const a = rv.points[j];
        const b = rv.points[j + 1];
        const vx = b.x - a.x;
        const vz = b.z - a.z;
        const len2 = vx * vx + vz * vz;
        const t = len2 > 0.01 ? Math.max(0, Math.min(1, ((wx - a.x) * vx + (wz - a.z) * vz) / len2)) : 0;
        const cx = a.x + t * vx;
        const cz = a.z + t * vz;
        if (Math.hypot(wx - cx, wz - cz) <= rv.width * 0.55) {
          return { kind: 'river' as const, id: rv.id };
        }
      }
    }
    return null;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const w = screenToWorld(e.clientX, e.clientY);
    if (e.button !== 2) setCtxMenu(null);

    // Right-click: end road creation, delete splice handle, or open context menu
    if (e.button === 2) {
      if (activeTool === 'road' && roadDraftFromId) {
        setRoadDraftFromId(null);
        setCtxMenu(null);
        return;
      }
      const sp = findSpliceHandle(w.x, w.z);
      if (sp) {
        onDeleteSplicePoint(sp.roadId, sp.index);
        onSelect({ kind: 'road', id: sp.roadId });
        setCtxMenu(null);
        return;
      }
      const hit = findHit(w.x, w.z);
      if (hit) {
        onSelect(hit);
        const rect = containerRef.current?.getBoundingClientRect();
        const sx = rect ? e.clientX - rect.left : e.clientX;
        const sy = rect ? e.clientY - rect.top : e.clientY;
        setCtxMenu({ sx, sy, wx: w.x, wz: w.z, target: hit });
      } else {
        setCtxMenu(null);
      }
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);

    // Middle mouse or Pan tool always pans
    if (e.button === 1 || activeTool === 'pan') {
      dragRef.current = { active: true, mode: 'pan', startX: e.clientX, startY: e.clientY, lastWx: w.x, lastWz: w.z, origX: camRef.current.x, origZ: camRef.current.z };
      return;
    }

    if (activeTool === 'node') {
      const snapped = snapWorldPoint(w.x, w.z, simRef.current.network, simRef.current.geoms);
      const newId = onAddNode(snapped.x, snapped.z);
      onSelect({ kind: 'node', id: newId });
      return;
    }

    if (activeTool === 'island') {
      onAddIsland(Math.round(w.x * 2) / 2, Math.round(w.z * 2) / 2);
      return;
    }

    if (activeTool === 'place' && onPlaceItem) {
      onPlaceItem(Math.round(w.x * 2) / 2, Math.round(w.z * 2) / 2);
      return;
    }

    if (activeTool === 'river' && onAddRiverPoint) {
      onAddRiverPoint(Math.round(w.x * 2) / 2, Math.round(w.z * 2) / 2);
      return;
    }

    // Splice tool: drag existing handle, or click road to insert a new splice point
    if (activeTool === 'splice') {
      const sp = findSpliceHandle(w.x, w.z);
      if (sp) {
        const road = simRef.current.network.roads.find((r) => r.id === sp.roadId);
        const pt = road?.splicePoints?.[sp.index];
        onSelect({ kind: 'road', id: sp.roadId });
        if (pt) {
          dragRef.current = {
            active: true,
            mode: 'splice',
            id: sp.roadId,
            spliceIndex: sp.index,
            startX: e.clientX,
            startY: e.clientY,
            lastWx: w.x,
            lastWz: w.z,
            origX: pt.x,
            origZ: pt.z,
          };
        }
        return;
      }
      const roadHit = findHit(w.x, w.z);
      if (roadHit?.kind === 'road') {
        onInsertSplicePoint(roadHit.id, w.x, w.z);
        onSelect(roadHit);
      } else {
        dragRef.current = { active: true, mode: 'pan', startX: e.clientX, startY: e.clientY, lastWx: w.x, lastWz: w.z, origX: camRef.current.x, origZ: camRef.current.z };
      }
      return;
    }

    // In Select mode, allow dragging splice handles or stop-line handles directly on the selected road
    if (activeTool === 'select') {
      const stHandle = findStopLineHandle(w.x, w.z);
      if (stHandle) {
        dragRef.current = {
          active: true,
          mode: 'stopline',
          id: stHandle.roadId,
          stopEnd: stHandle.end,
          startX: e.clientX,
          startY: e.clientY,
          lastWx: w.x,
          lastWz: w.z,
          origX: w.x,
          origZ: w.z,
        };
        return;
      }
      const sp = findSpliceHandle(w.x, w.z);
      if (sp) {
        const road = simRef.current.network.roads.find((r) => r.id === sp.roadId);
        const pt = road?.splicePoints?.[sp.index];
        if (pt) {
          dragRef.current = {
            active: true,
            mode: 'splice',
            id: sp.roadId,
            spliceIndex: sp.index,
            startX: e.clientX,
            startY: e.clientY,
            lastWx: w.x,
            lastWz: w.z,
            origX: pt.x,
            origZ: pt.z,
          };
          return;
        }
      }
    }

    const hit = findHit(w.x, w.z);

    if (activeTool === 'median') {
      if (hit?.kind === 'road') {
        onCycleMedian(hit.id);
        onSelect(hit);
      }
      return;
    }

    if (activeTool === 'road') {
      const snapped = snapWorldPoint(w.x, w.z, simRef.current.network, simRef.current.geoms);
      if (!roadDraftFromId) {
        if (hit?.kind === 'node') {
          setRoadDraftFromId(hit.id);
        } else {
          const id = onAddNode(snapped.x, snapped.z);
          setRoadDraftFromId(id);
        }
      } else {
        if (hit?.kind === 'node' && hit.id !== roadDraftFromId) {
          onConnectRoad(roadDraftFromId, hit.id, newRoadName);
          setRoadDraftFromId(null);
        } else {
          const endId = onAddNode(snapped.x, snapped.z);
          onConnectRoad(roadDraftFromId, endId, newRoadName);
          setRoadDraftFromId(null);
        }
      }
      return;
    }

    // Select tool (with Ctrl+Click multi-select & drag-to-move)
    if (hit) {
      const isMultiKey = e.ctrlKey || e.metaKey;
      const inMulti = selections.some((s) => s.kind === hit.kind && s.id === hit.id);

      if (isMultiKey && onMultiSelect) {
        const next = inMulti
          ? selections.filter((s) => !(s.kind === hit.kind && s.id === hit.id))
          : [...selections, hit];
        onMultiSelect(next);
        onSelect(next[next.length - 1] ?? null);
        return;
      }

      if (inMulti && selections.length > 1 && onMoveMultiple) {
        dragRef.current = {
          active: true,
          mode: 'multi',
          startX: e.clientX,
          startY: e.clientY,
          lastWx: w.x,
          lastWz: w.z,
          origX: w.x,
          origZ: w.z,
        };
        return;
      }

      if (onMultiSelect) onMultiSelect([hit]);
      onSelect(hit);
      simRef.current.selectedVehicleId = hit.kind === 'vehicle' ? Number(hit.id) : null;
      if (hit.kind === 'node') {
        const n = simRef.current.network.nodes.find((nd) => nd.id === hit.id);
        if (n) {
          dragRef.current = { active: true, mode: 'node', id: n.id, startX: e.clientX, startY: e.clientY, lastWx: w.x, lastWz: w.z, origX: n.x, origZ: n.z };
        }
      } else if (hit.kind === 'island') {
        const isl = simRef.current.network.islands.find((i) => i.id === hit.id);
        if (isl) {
          dragRef.current = { active: true, mode: 'island', id: isl.id, startX: e.clientX, startY: e.clientY, lastWx: w.x, lastWz: w.z, origX: isl.x, origZ: isl.z };
        }
      } else if (hit.kind === 'asset') {
        const a = (simRef.current.network.assets || []).find((x) => x.id === hit.id);
        if (a) {
          dragRef.current = { active: true, mode: 'asset', id: a.id, startX: e.clientX, startY: e.clientY, lastWx: w.x, lastWz: w.z, origX: a.x, origZ: a.z };
        }
      } else if (hit.kind === 'prop') {
        const p = (simRef.current.network.envProps || []).find((x) => x.id === hit.id);
        if (p) {
          dragRef.current = { active: true, mode: 'prop', id: p.id, startX: e.clientX, startY: e.clientY, lastWx: w.x, lastWz: w.z, origX: p.x, origZ: p.z };
        }
      }
    } else {
      if (onMultiSelect) onMultiSelect([]);
      onSelect(null);
      simRef.current.selectedVehicleId = null;
      dragRef.current = { active: true, mode: 'pan', startX: e.clientX, startY: e.clientY, lastWx: w.x, lastWz: w.z, origX: camRef.current.x, origZ: camRef.current.z };
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const w = screenToWorld(e.clientX, e.clientY);
    setCursorWorld(w);

    if (dragRef.current.active) {
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;
      if (dragRef.current.mode === 'pan') {
        camRef.current.x = dragRef.current.origX - dx / camRef.current.zoom;
        camRef.current.z = dragRef.current.origZ - dy / camRef.current.zoom;
      } else if (dragRef.current.mode === 'multi' && onMoveMultiple) {
        const dWx = w.x - dragRef.current.lastWx;
        const dWz = w.z - dragRef.current.lastWz;
        if (Math.hypot(dWx, dWz) > 0.05) {
          onMoveMultiple(dWx, dWz);
          dragRef.current.lastWx = w.x;
          dragRef.current.lastWz = w.z;
        }
      } else if (dragRef.current.mode === 'stopline' && dragRef.current.id && dragRef.current.stopEnd && onMoveStopLine) {
        const g = simRef.current.geoms.get(dragRef.current.id);
        if (g) {
          const info = distanceToRoad(g, w.x, w.z);
          const setback =
            dragRef.current.stopEnd === 'to'
              ? g.length - g.trimTo - 0.5 - info.along
              : info.along - g.trimFrom - 0.5;
          onMoveStopLine(
            dragRef.current.id,
            dragRef.current.stopEnd,
            Math.round(Math.max(0, Math.min(18, setback)) * 2) / 2,
          );
        }
      } else if (dragRef.current.mode === 'splice' && dragRef.current.id && dragRef.current.spliceIndex !== undefined) {
        const rawX = dragRef.current.origX + dx / camRef.current.zoom;
        const rawZ = dragRef.current.origZ + dy / camRef.current.zoom;
        const snapped = snapWorldPoint(rawX, rawZ, simRef.current.network, simRef.current.geoms);
        onMoveSplicePoint(dragRef.current.id, dragRef.current.spliceIndex, snapped.x, snapped.z);
      } else if (dragRef.current.mode === 'node' && dragRef.current.id && Math.hypot(dx, dy) > 1.5) {
        const rawX = dragRef.current.origX + dx / camRef.current.zoom;
        const rawZ = dragRef.current.origZ + dy / camRef.current.zoom;
        const snapped = snapWorldPoint(rawX, rawZ, simRef.current.network, simRef.current.geoms, dragRef.current.id);
        onMoveNode(dragRef.current.id, snapped.x, snapped.z);
      } else if (dragRef.current.mode === 'island' && dragRef.current.id && Math.hypot(dx, dy) > 1.5) {
        onMoveIsland(
          dragRef.current.id,
          Math.round((dragRef.current.origX + dx / camRef.current.zoom) * 2) / 2,
          Math.round((dragRef.current.origZ + dy / camRef.current.zoom) * 2) / 2,
        );
      } else if (dragRef.current.mode === 'asset' && dragRef.current.id && onMoveAsset && Math.hypot(dx, dy) > 1.5) {
        onMoveAsset(
          dragRef.current.id,
          Math.round((dragRef.current.origX + dx / camRef.current.zoom) * 2) / 2,
          Math.round((dragRef.current.origZ + dy / camRef.current.zoom) * 2) / 2,
        );
      } else if (dragRef.current.mode === 'prop' && dragRef.current.id && onMoveProp && Math.hypot(dx, dy) > 1.5) {
        onMoveProp(
          dragRef.current.id,
          Math.round((dragRef.current.origX + dx / camRef.current.zoom) * 2) / 2,
          Math.round((dragRef.current.origZ + dy / camRef.current.zoom) * 2) / 2,
        );
      }
      return;
    }

    const errId = showErrors ? findErrorHit(w.x, w.z) : null;
    setHoverErrorId(errId);
    const hit = findHit(w.x, w.z);
    setHoverRoadId(hit?.kind === 'road' ? hit.id : null);
    setHoverNodeId(hit?.kind === 'node' ? hit.id : null);
  };

  const handlePointerUp = () => {
    dragRef.current.active = false;
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const before = screenToWorld(e.clientX, e.clientY);
    const factor = e.deltaY < 0 ? 1.14 : 0.87;
    const nextZoom = Math.max(0.8, Math.min(26, camRef.current.zoom * factor));
    camRef.current.zoom = nextZoom;
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    camRef.current.x = before.x - (sx - rect.width / 2) / nextZoom;
    camRef.current.z = before.z - (sy - rect.height / 2) / nextZoom;
  };

  const fitView = () => {
    const net = simRef.current.network;
    if (!net.nodes.length || !containerRef.current) return;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const n of net.nodes) {
      minX = Math.min(minX, n.x);
      maxX = Math.max(maxX, n.x);
      minZ = Math.min(minZ, n.z);
      maxZ = Math.max(maxZ, n.z);
    }
    const spanX = Math.max(80, maxX - minX + 40);
    const spanZ = Math.max(70, maxZ - minZ + 40);
    camRef.current = {
      x: (minX + maxX) * 0.5,
      z: (minZ + maxZ) * 0.5,
      zoom: Math.max(1.5, Math.min(8.5, Math.min(containerRef.current.clientWidth / spanX, containerRef.current.clientHeight / spanZ) * 0.94)),
    };
  };

  const cursorClass =
    activeTool === 'pan'
      ? 'cursor-grab active:cursor-grabbing'
      : activeTool === 'road' || activeTool === 'node' || activeTool === 'island' || activeTool === 'splice' || activeTool === 'place' || activeTool === 'river'
        ? 'cursor-crosshair'
        : 'cursor-default';

  return (
    <div ref={containerRef} className="relative h-full w-full overflow-hidden bg-[#edf1f5] select-none">
      <canvas
        ref={canvasRef}
        className={`block h-full w-full ${cursorClass}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerUp}
        onWheel={handleWheel}
        onContextMenu={(e) => e.preventDefault()}
      />

      {/* Contextual builder hint */}
      {activeTool === 'road' && (
        <div className="pointer-events-auto absolute top-3 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-md border border-slate-300 bg-white/95 px-3 py-1.5 text-xs font-medium text-slate-700 shadow-sm whitespace-nowrap">
          <Signpost className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
          <label className="flex items-center gap-1.5">
            <span className="text-[11px] font-semibold text-slate-600">Street Name</span>
            <input
              type="text"
              value={newRoadName}
              onChange={(e) => setNewRoadName(e.target.value)}
              placeholder="e.g. Main St (auto if blank)"
              className="w-44 rounded border border-slate-300 bg-white px-2 py-0.5 text-xs font-normal text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none"
            />
          </label>
          <span className="text-slate-300">|</span>
          <span className="text-[11px] text-slate-600">
            {roadDraftFromId ? 'Click end or right-click to finish' : 'Click start node or canvas'}
          </span>
        </div>
      )}
      {selections.length > 1 && (
        <div className="absolute top-3 right-3 flex items-center gap-2 rounded-md border border-sky-300 bg-sky-50/95 px-2.5 py-1 text-[11px] font-medium text-sky-900 shadow-sm">
          <span>{selections.length} objects selected · Drag to move together</span>
          {onDeleteMultiple && (
            <button
              onClick={onDeleteMultiple}
              className="rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-semibold text-white hover:bg-rose-700"
            >
              Delete All
            </button>
          )}
        </div>
      )}
      {(activeTool === 'node' || activeTool === 'island' || activeTool === 'median' || activeTool === 'splice' || activeTool === 'place' || activeTool === 'river') && (
        <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 rounded-md border border-slate-300 bg-white/95 px-3 py-1.5 text-xs font-medium text-slate-700 shadow-sm whitespace-nowrap">
          {activeTool === 'node' && 'Click canvas to place a new intersection node'}
          {activeTool === 'island' && 'Click near an intersection or road to place a traffic island'}
          {activeTool === 'median' && 'Click any road segment to cycle its median type'}
          {activeTool === 'splice' && 'Click any road to add a splice point · Drag handles to bend · Right-click handle to remove'}
          {activeTool === 'place' && `Click canvas to place ${activePlaceable?.label ?? 'item'}`}
          {activeTool === 'river' && 'Click canvas to add river channel points · Use Finish in World tab'}
        </div>
      )}

      {/* Right-click context menu */}
      {ctxMenu && (() => {
        const net = simRef.current.network;
        const road = ctxMenu.target.kind === 'road' ? net.roads.find((r) => r.id === ctxMenu.target.id) : null;
        const node = ctxMenu.target.kind === 'node' ? net.nodes.find((n) => n.id === ctxMenu.target.id) : null;
        const close = () => setCtxMenu(null);
        const menuX = Math.min(ctxMenu.sx, (containerRef.current?.clientWidth ?? 800) - 210);
        const menuY = Math.min(ctxMenu.sy, (containerRef.current?.clientHeight ?? 600) - 310);

        return (
          <div
            className="absolute z-40 w-52 rounded-lg border border-slate-200 bg-white py-1 text-[11px] shadow-xl"
            style={{ left: Math.max(8, menuX), top: Math.max(8, menuY) }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            {road && (
              <>
                <div className="border-b border-slate-100 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Road: {road.name}
                </div>
                <button
                  onClick={() => { onInsertSplicePoint(road.id, ctxMenu.wx, ctxMenu.wz); close(); }}
                  className="block w-full px-3 py-1.5 text-left hover:bg-slate-100"
                >
                  Add Splice Point Here
                </button>
                <div className="border-t border-slate-100 px-3 py-1">
                  <div className="mb-1 text-[9px] font-semibold uppercase text-slate-400">Direction / One-Way</div>
                  <div className="grid grid-cols-3 gap-1">
                    {([['none', '2-Way'], ['forward', 'Fwd'], ['backward', 'Rev']] as const).map(([val, lbl]) => (
                      <button
                        key={val}
                        onClick={() => { onUpdateRoad?.(road.id, { oneWay: val }); close(); }}
                        className={`rounded border py-0.5 text-[10px] font-medium ${
                          (road.oneWay ?? 'none') === val
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="border-t border-slate-100 px-3 py-1">
                  <div className="mb-1 text-[9px] font-semibold uppercase text-slate-400">Surface Texture</div>
                  <div className="grid grid-cols-4 gap-1">
                    {(['tarmac', 'concrete', 'brick', 'gravel'] as RoadSurfaceTexture[]).map((tex) => (
                      <button
                        key={tex}
                        onClick={() => { onUpdateRoad?.(road.id, { surfaceTexture: tex }); close(); }}
                        className={`rounded border py-0.5 text-[9px] capitalize ${
                          (road.surfaceTexture ?? 'tarmac') === tex
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {tex.slice(0, 4)}
                      </button>
                    ))}
                  </div>
                </div>
                {([
                  ['Curb', 'curbSide', road.curbSide ?? 'both'],
                  ['Sidewalk', 'sidewalkSide', road.sidewalkSide ?? (road.sidewalksEnabled ? 'both' : 'none')],
                  ['Cycle Lane', 'bikeLaneSide', road.bikeLaneSide ?? (road.bikeLaneEnabled ? 'both' : 'none')],
                ] as const).map(([label, field, current]) => (
                  <div key={field} className="border-t border-slate-100 px-3 py-1">
                    <div className="mb-1 text-[9px] font-semibold uppercase text-slate-400">{label}</div>
                    <div className="grid grid-cols-4 gap-1">
                      {(['none', 'left', 'right', 'both'] as SideOption[]).map((side) => (
                        <button
                          key={side}
                          onClick={() => {
                            if (field === 'curbSide') {
                              onUpdateRoad?.(road.id, { curbSide: side });
                            } else if (field === 'sidewalkSide') {
                              onUpdateRoad?.(road.id, { sidewalkSide: side, sidewalksEnabled: side !== 'none' });
                            } else {
                              onUpdateRoad?.(road.id, {
                                bikeLaneSide: side,
                                bikeLaneEnabled: side !== 'none',
                                bikeLaneBothSides: side === 'both',
                              });
                            }
                            close();
                          }}
                          className={`rounded border py-0.5 text-[9px] capitalize ${
                            current === side
                              ? 'border-emerald-700 bg-emerald-700 text-white'
                              : 'border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          {side}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
                <button
                  onClick={() => { onCycleMedian(road.id); close(); }}
                  className="block w-full border-t border-slate-100 px-3 py-1.5 text-left hover:bg-slate-100"
                >
                  Cycle Median Type
                </button>
                <button
                  onClick={() => { onDeleteTarget?.(ctxMenu.target); close(); }}
                  className="block w-full border-t border-slate-100 px-3 py-1.5 text-left font-semibold text-rose-600 hover:bg-rose-50"
                >
                  Delete Road
                </button>
              </>
            )}

            {node && (
              <>
                <div className="border-b border-slate-100 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  {node.name}
                </div>
                <div className="px-3 py-1">
                  <div className="mb-1 text-[9px] font-semibold uppercase text-slate-400">Control / Stopline</div>
                  <div className="grid grid-cols-2 gap-1">
                    {([
                      ['signal', 'Signal'],
                      ['awsc', 'Stop (AWSC)'],
                      ['yield', 'Yield'],
                      ['roundabout', 'Roundabout'],
                    ] as [ControlType, string][]).map(([ct, lbl]) => (
                      <button
                        key={ct}
                        onClick={() => { onUpdateNode?.(node.id, { controlType: ct }); close(); }}
                        className={`rounded border py-1 text-[10px] font-medium ${
                          node.controlType === ct
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>
                <button
                  onClick={() => {
                    onUpdateNode?.(node.id, {
                      pedestrianCrossing: {
                        id: node.pedestrianCrossing?.id ?? `ped_${node.id}`,
                        mode: node.pedestrianCrossing?.mode === 'none' ? 'full' : 'none',
                        crossingDistanceM: node.pedestrianCrossing?.crossingDistanceM ?? 14,
                        conflictZoneLengthM: node.pedestrianCrossing?.conflictZoneLengthM ?? 8,
                        opposingPedFactor: node.pedestrianCrossing?.opposingPedFactor ?? 1.0,
                        practicalDOS: node.pedestrianCrossing?.practicalDOS ?? 0.85,
                        satFlowPph: node.pedestrianCrossing?.satFlowPph ?? 12000,
                        walkingSpeedMs: node.pedestrianCrossing?.walkingSpeedMs ?? 1.3,
                        approachDistM: node.pedestrianCrossing?.approachDistM ?? 20,
                        downstreamDistM: node.pedestrianCrossing?.downstreamDistM ?? 20,
                        queueSpaceM: node.pedestrianCrossing?.queueSpaceM ?? 1.0,
                        walkGreenSec: node.pedestrianCrossing?.walkGreenSec ?? 7,
                        clearanceSec: node.pedestrianCrossing?.clearanceSec ?? 12,
                      },
                    });
                    close();
                  }}
                  className="block w-full border-t border-slate-100 px-3 py-1.5 text-left hover:bg-slate-100"
                >
                  Toggle Pedestrian Cycle
                </button>
                <button
                  onClick={() => {
                    onUpdateNode?.(node.id, { showConnectors: node.showConnectors === false });
                    close();
                  }}
                  className="block w-full border-t border-slate-100 px-3 py-1.5 text-left hover:bg-slate-100"
                >
                  {node.showConnectors === false ? 'Show Connectors' : 'Hide Connectors'}
                </button>
                <button
                  onClick={() => { onDeleteTarget?.(ctxMenu.target); close(); }}
                  className="block w-full border-t border-slate-100 px-3 py-1.5 text-left font-semibold text-rose-600 hover:bg-rose-50"
                >
                  Delete Intersection
                </button>
              </>
            )}

            {!road && !node && (
              <>
                <div className="border-b border-slate-100 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  {ctxMenu.target.kind}
                </div>
                <button
                  onClick={() => { onDeleteTarget?.(ctxMenu.target); close(); }}
                  className="block w-full px-3 py-1.5 text-left font-semibold text-rose-600 hover:bg-rose-50"
                >
                  Delete Selected Object
                </button>
              </>
            )}
          </div>
        );
      })()}

      {/* Compact bottom-right 2D layer & zoom toolbar */}
      <div className="absolute right-3 bottom-3 flex items-center gap-1 rounded-lg border border-slate-200 bg-white/95 p-1 shadow-sm">
        <button
          onClick={() => setShowGrid((v) => !v)}
          title="Toggle CAD Grid"
          className={`flex h-7 w-7 items-center justify-center rounded text-slate-600 transition-colors ${showGrid ? 'bg-slate-900 text-white' : 'hover:bg-slate-100'}`}
        >
          <Grid3x3 className="h-3.5 w-3.5" />
        </button>
        <button
          onClick={() => setShowArrows((v) => !v)}
          title="Toggle Lane Arrows"
          className={`flex h-7 w-7 items-center justify-center rounded text-slate-600 transition-colors ${showArrows ? 'bg-slate-900 text-white' : 'hover:bg-slate-100'}`}
        >
          <Navigation className="h-3.5 w-3.5" />
        </button>
        <button
          onClick={() => setShowQueueBars((v) => !v)}
          title="Toggle Queue Highlights"
          className={`flex h-7 w-7 items-center justify-center rounded text-slate-600 transition-colors ${showQueueBars ? 'bg-slate-900 text-white' : 'hover:bg-slate-100'}`}
        >
          <Activity className="h-3.5 w-3.5" />
        </button>
        <button
          onClick={() => setShowLabels((v) => !v)}
          title="Toggle LOS Labels"
          className={`flex h-7 w-7 items-center justify-center rounded text-slate-600 transition-colors ${showLabels ? 'bg-slate-900 text-white' : 'hover:bg-slate-100'}`}
        >
          <Layers className="h-3.5 w-3.5" />
        </button>
        {onToggleStreetNames && (
          <button
            onClick={onToggleStreetNames}
            title="Toggle Street Names"
            className={`flex h-7 w-7 items-center justify-center rounded text-slate-600 transition-colors ${showStreetNames ? 'bg-emerald-700 text-white' : 'hover:bg-slate-100'}`}
          >
            <Signpost className="h-3.5 w-3.5" />
          </button>
        )}
        <button
          onClick={() => setShowConflicts((v) => !v)}
          title="Toggle Intersection Conflict Points"
          className={`flex h-7 w-7 items-center justify-center rounded text-slate-600 transition-colors ${showConflicts ? 'bg-rose-600 text-white' : 'hover:bg-slate-100'}`}
        >
          <Crosshair className="h-3.5 w-3.5" />
        </button>
        <button
          onClick={() => setShowErrors((v) => !v)}
          title="Toggle Model Error Flags"
          className={`flex h-7 w-7 items-center justify-center rounded text-slate-600 transition-colors ${showErrors ? 'bg-amber-600 text-white' : 'hover:bg-slate-100'}`}
        >
          <AlertTriangle className="h-3.5 w-3.5" />
        </button>
        <div className="mx-0.5 h-4 w-px bg-slate-200" />
        <button
          onClick={() => (camRef.current.zoom = Math.min(22, camRef.current.zoom * 1.25))}
          title="Zoom In"
          className="flex h-7 w-7 items-center justify-center rounded text-slate-700 hover:bg-slate-100"
        >
          <ZoomIn className="h-3.5 w-3.5" />
        </button>
        <button
          onClick={() => (camRef.current.zoom = Math.max(1.2, camRef.current.zoom * 0.8))}
          title="Zoom Out"
          className="flex h-7 w-7 items-center justify-center rounded text-slate-700 hover:bg-slate-100"
        >
          <ZoomOut className="h-3.5 w-3.5" />
        </button>
        <button
          onClick={fitView}
          title="Fit Network"
          className="flex h-7 w-7 items-center justify-center rounded text-slate-700 hover:bg-slate-100"
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};
