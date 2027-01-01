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
import {
  computeNodeConnectors,
  distanceToRoad,
  getBusStopBayPoints,
  getIslandPolygonPoints,
  getMedianHalfAtT,
  getPolygonBounds,
  insertPolygonVertexNearestEdge,
  roadLaneToWorld,
  sampleConnectorPoints,
  sampleRoadAt,
  snapBusStopToRoad,
} from '../engine/geometry';
import { getPropDimensions, isBuildingType, isResizablePropType } from '../engine/propShapes';
import { snapWorldPoint } from '../engine/analysis';
import { TrafficSimulation } from '../engine/simulation';
import {
  ApproachPriority,
  ConnectorOverride,
  ControlType,
  EditorTool,
  EnvProp,
  IntersectionNode,
  MedianType,
  PlaceableKind,
  RiverPath,
  RoadSegment,
  RoadSurfaceTexture,
  SelectionTarget,
  SideOption,
  SimulationSnapshot,
  SiteDisplayMode,
  StreetAsset,
  TrafficIsland,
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
  onUpdateIsland?: (islandId: string, patch: Partial<TrafficIsland>) => void;
  onUpdateAsset?: (assetId: string, patch: Partial<StreetAsset>) => void;
  onUpdateProp?: (propId: string, patch: Partial<EnvProp>) => void;
  onUpdateRiver?: (riverId: string, patch: Partial<RiverPath>) => void;
  onRotateNode?: (
    nodeId: string,
    deltaRad: number,
    origPositions?: { nodes: Record<string, { x: number; z: number }>; splices: Record<string, { x: number; z: number }[]> },
  ) => void;
  onRotateRoad?: (
    roadId: string,
    deltaRad: number,
    origPositions?: {
      cx: number;
      cz: number;
      from: { x: number; z: number };
      to: { x: number; z: number };
      splices: { x: number; z: number }[];
    },
  ) => void;
  onDeleteTarget?: (target: SelectionTarget) => void;
  onDeleteMultiple?: () => void;
  onAddNode: (x: number, z: number) => string;
  onConnectRoad: (
    fromNodeId: string,
    toNodeId: string,
    customName?: string,
    splicePoints?: { x: number; z: number }[],
    skipAutoIntersect?: boolean,
  ) => void;
  onSplitRoadAtPoint?: (roadId: string, x: number, z: number) => string | null;
  onAutoSplitIntersections?: () => void;
  onMoveRoad?: (
    roadId: string,
    dx: number,
    dz: number,
    origPositions: {
      fromId: string;
      toId: string;
      from: { x: number; z: number };
      to: { x: number; z: number };
      splices: { x: number; z: number }[];
    },
  ) => void;
  onAddIsland: (x: number, z: number) => void;
  onAddSlipLane?: (roadId: string) => void;
  onOpenCrossSection?: (roadId: string) => void;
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
  onUpdateConnector?: (override: ConnectorOverride) => void;
  onResetConnector?: (connectorId: string) => void;
  onRestoreNodeConnectors?: (nodeId: string) => void;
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
  onUpdateIsland,
  onUpdateAsset,
  onUpdateProp,
  onUpdateRiver,
  onRotateNode,
  onRotateRoad,
  onDeleteTarget,
  onDeleteMultiple,
  onAddNode,
  onConnectRoad,
  onSplitRoadAtPoint,
  onAutoSplitIntersections,
  onMoveRoad,
  onAddIsland,
  onAddSlipLane,
  onOpenCrossSection,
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
  onUpdateConnector,
  onResetConnector,
  onRestoreNodeConnectors,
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
  const [roadDraftSplicePoints, setRoadDraftSplicePoints] = useState<{ x: number; z: number }[]>([]);
  const [newRoadName, setNewRoadName] = useState('');
  const [cursorWorld, setCursorWorld] = useState<{ x: number; z: number } | null>(null);
  const [ctrlHeld, setCtrlHeld] = useState(false);

  useEffect(() => {
    const sync = (e: KeyboardEvent) => setCtrlHeld(e.ctrlKey || e.metaKey);
    const clear = () => setCtrlHeld(false);
    window.addEventListener('keydown', sync);
    window.addEventListener('keyup', sync);
    window.addEventListener('blur', clear);
    return () => {
      window.removeEventListener('keydown', sync);
      window.removeEventListener('keyup', sync);
      window.removeEventListener('blur', clear);
    };
  }, []);
  const [ctxMenu, setCtxMenu] = useState<{
    sx: number;
    sy: number;
    wx: number;
    wz: number;
    target: SelectionTarget;
  } | null>(null);

  const dragRef = useRef<{
    active: boolean;
    mode:
      | 'pan'
      | 'node'
      | 'node_radius'
      | 'node_rotate'
      | 'island'
      | 'island_length'
      | 'island_width'
      | 'island_vertex'
      | 'island_rotate'
      | 'splice'
      | 'asset'
      | 'asset_length'
      | 'asset_width'
      | 'asset_rotate'
      | 'asset_vertex'
      | 'prop'
      | 'prop_resize'
      | 'prop_vertex'
      | 'prop_scale'
      | 'prop_rotate'
      | 'road_label'
      | 'road_rotate'
      | 'road_move'
      | 'median_width'
      | 'road_lane_width'
      | 'road_bike_width'
      | 'road_sidewalk_width'
      | 'sidewalk_start'
      | 'sidewalk_end'
      | 'bike_start'
      | 'bike_end'
      | 'river_vertex'
      | 'river_width'
      | 'river_rotate'
      | 'stopline'
      | 'connector_from'
      | 'connector_to'
      | 'connector_splice'
      | 'multi';
    id?: string;
    spliceIndex?: number;
    handleIdx?: number;
    handleSideX?: number;
    handleSideZ?: number;
    handleT?: number;
    stopEnd?: 'from' | 'to';
    startX: number;
    startY: number;
    lastWx: number;
    lastWz: number;
    origX: number;
    origZ: number;
    origW?: number;
    origD?: number;
    origStartM?: number;
    origEndM?: number;
    origAngle?: number;
    origPts?: { x: number; z: number }[];
    origNodeRot?: { nodes: Record<string, { x: number; z: number }>; splices: Record<string, { x: number; z: number }[]> };
    origRoadRot?: {
      cx: number;
      cz: number;
      from: { x: number; z: number };
      to: { x: number; z: number };
      splices: { x: number; z: number }[];
    };
    origRoadMove?: {
      fromId: string;
      toId: string;
      from: { x: number; z: number };
      to: { x: number; z: number };
      splices: { x: number; z: number }[];
    };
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
    setRoadDraftSplicePoints([]);
  }, [networkVersion, simRef]);

    // Clear draft when changing away from road or ramp tool
  useEffect(() => {
    if (activeTool !== 'road' && activeTool !== 'ramp') {
      setRoadDraftFromId(null);
      setRoadDraftSplicePoints([]);
    }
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
    roadDraftSplicePoints,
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
    roadDraftSplicePoints,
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
            roadDraftSplicePoints: optsRef.current.roadDraftSplicePoints,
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

  const findPropResizeHandle = (
    wx: number,
    wz: number,
  ): { kind: 'vertex' | 'box'; propId: string; index: number } | null => {
    if (selection?.kind !== 'prop' || !onUpdateProp) return null;
    const p = (simRef.current.network.envProps || []).find((x) => x.id === selection.id);
    if (!p || !isResizablePropType(p.type)) return null;
    const cos = Math.cos(-p.rotation);
    const sin = Math.sin(-p.rotation);
    const lx = (wx - p.x) * cos - (wz - p.z) * sin;
    const lz = (wx - p.x) * sin + (wz - p.z) * cos;
    const hitR = Math.max(1.4, 9 / camRef.current.zoom);
    if (p.shape === 'polygon' && p.points && p.points.length >= 3) {
      const sc = p.scale || 1;
      for (let i = 0; i < p.points.length; i++) {
        if (Math.hypot(lx - p.points[i].x * sc, lz - p.points[i].z * sc) <= hitR) {
          return { kind: 'vertex', propId: p.id, index: i };
        }
      }
      return null;
    }
    const dims = getPropDimensions(p);
    const hw = dims.width * 0.5;
    const hd = dims.depth * 0.5;
    const handles = [
      [-hw, -hd], [0, -hd], [hw, -hd],
      [hw, 0], [hw, hd], [0, hd],
      [-hw, hd], [-hw, 0],
    ];
    for (let i = 0; i < handles.length; i++) {
      if (Math.hypot(lx - handles[i][0], lz - handles[i][1]) <= hitR) {
        return { kind: 'box', propId: p.id, index: i };
      }
    }
    return null;
  };

  const findComponentResizeHandle = (
    wx: number,
    wz: number,
  ): {
    mode:
      | 'median_width'
      | 'road_lane_width'
      | 'road_bike_width'
      | 'road_sidewalk_width'
      | 'sidewalk_start'
      | 'sidewalk_end'
      | 'bike_start'
      | 'bike_end'
      | 'road_rotate'
      | 'median_edge_insert'
      | 'island_length'
      | 'island_width'
      | 'island_vertex'
      | 'island_edge_insert'
      | 'island_rotate'
      | 'asset_length'
      | 'asset_width'
      | 'asset_rotate'
      | 'asset_vertex'
      | 'asset_edge_insert'
      | 'prop_scale'
      | 'prop_rotate'
      | 'node_radius'
      | 'node_rotate'
      | 'river_vertex'
      | 'river_width'
      | 'connector_from'
      | 'connector_to'
      | 'connector_splice'
      | 'connector_splice_insert'
      | 'river_rotate';
    id: string;
    index?: number;
    sideX?: number;
    sideZ?: number;
    handleT?: number;
  } | null => {
    if (!selection) return null;
    const sim = simRef.current;
    const px = 1 / Math.max(0.05, camRef.current.zoom);
    const hitR = Math.max(1.6, 10 / camRef.current.zoom);

    // Median & Road width + rotation + sidewalk/bike start-end handles
    if ((selection.kind === 'median' || selection.kind === 'road') && onUpdateRoad) {
      const g = sim.geoms.get(selection.id);
      if (g) {
        const startD = g.trimFrom + 1.0;
        const endD = g.length - g.trimTo - 1.0;
        if (endD > startD) {
          const spanD = endD - startD;
          const mid = sampleRoadAt(g, (startD + endD) * 0.5);
          // 1. Median independent per-side taper handles + amber midpoint add-handle dots
          if (selection.kind === 'median' || g.road.medianType !== 'none') {
            const profTs = (g.road.medianProfile || []).map((p) => p.t);
            const ts = Array.from(
              new Set([0.03, 0.25, 0.5, 0.75, 0.97, ...(g.road.medianHandleTs || []), ...profTs].map((v) => Math.round(v * 100) / 100)),
            ).sort((a, b) => a - b);
            for (const t of ts) {
              const clampedT = Math.max(0.03, Math.min(0.97, t));
              const hp = sampleRoadAt(g, startD + spanD * clampedT);
              for (const sgn of [-1, 1] as const) {
                const hOff = Math.max(0.15, getMedianHalfAtT(g, clampedT, sgn));
                const hx = hp.x + hp.rx * hOff * sgn;
                const hz = hp.z + hp.rz * hOff * sgn;
                if (Math.hypot(wx - hx, wz - hz) <= hitR) {
                  return { mode: 'median_width', id: g.road.id, handleT: clampedT, sideX: sgn };
                }
              }
            }
            // Amber midpoint add-handle dots when median is selected
            if (selection.kind === 'median') {
              for (let i = 0; i < ts.length - 1; i++) {
                const mt = Math.round(((ts[i] + ts[i + 1]) * 0.5) * 100) / 100;
                const mp = sampleRoadAt(g, startD + spanD * mt);
                for (const sgn of [-1, 1] as const) {
                  const mOff = Math.max(0.15, getMedianHalfAtT(g, mt, sgn));
                  if (Math.hypot(wx - (mp.x + mp.rx * mOff * sgn), wz - (mp.z + mp.rz * mOff * sgn)) <= Math.max(1.2, hitR * 0.85)) {
                    return { mode: 'median_edge_insert', id: g.road.id, handleT: mt, sideX: sgn };
                  }
                }
              }
              // Allow dragging anywhere along either median edge when median is selected
              const info = distanceToRoad(g, wx, wz);
              if (info.along >= startD && info.along <= endD) {
                const t = Math.round(Math.max(0.03, Math.min(0.97, (info.along - startD) / spanD)) * 100) / 100;
                const hp = sampleRoadAt(g, info.along);
                const sgn: 1 | -1 = (wx - hp.x) * hp.rx + (wz - hp.z) * hp.rz >= 0 ? 1 : -1;
                const mOff = Math.max(0.15, getMedianHalfAtT(g, t, sgn));
                if (Math.abs(info.dist - mOff) <= Math.max(1.0, hitR * 0.8)) {
                  return { mode: 'median_width', id: g.road.id, handleT: t, sideX: sgn };
                }
              }
            }
          }
          if (selection.kind === 'road') {
            const swSide = g.road.sidewalkSide ?? (g.road.sidewalksEnabled ? 'both' : 'none');
            const hasSwL = swSide === 'left' || swSide === 'both';
            const hasSwR = swSide === 'right' || swSide === 'both';
            const swW = hasSwL || hasSwR ? Math.max(0.8, g.road.sidewalkWidth ?? 1.8) : 0;
            const bkSide = g.road.bikeLaneSide ?? (g.road.bikeLaneEnabled ? (g.road.bikeLaneBothSides !== false ? 'both' : 'right') : 'none');
            const hasBkL = bkSide === 'left' || bkSide === 'both';
            const hasBkR = bkSide === 'right' || bkSide === 'both';
            const bikeW = hasBkL || hasBkR ? Math.max(1.0, g.road.bikeLaneWidth ?? 1.5) : 0;
            const usableSpan = Math.max(1, g.length - g.trimFrom - g.trimTo);
            const swStart = Math.max(0, Math.min(usableSpan - 1, g.road.sidewalkStartM ?? 0));
            const swLen = g.road.sidewalkLengthM ? Math.min(usableSpan - swStart, Math.max(2, g.road.sidewalkLengthM)) : usableSpan - swStart;
            const swOff = Math.max(0, g.road.sidewalkOffsetM ?? 0);
            const bkStart = Math.max(0, Math.min(usableSpan - 1, g.road.bikeLaneStartM ?? 0));
            const bkLen = g.road.bikeLaneLengthM ? Math.min(usableSpan - bkStart, Math.max(2, g.road.bikeLaneLengthM)) : usableSpan - bkStart;
            const bkOff = Math.max(0, g.road.bikeLaneOffsetM ?? 0);
            const order = g.road.edgeFacilityOrder ?? 'cycle_first';
            const onMedianOnly = g.road.facilityPlacement === 'median' && g.medianHalf > 0.25;

            const getBandLat = (side: 1 | -1, kind: 'bike' | 'sidewalk') => {
              const hasBk = side === 1 ? hasBkR : hasBkL;
              const hasSw = side === 1 ? hasSwR : hasSwL;
              const outerSide = side === 1 ? g.rightHalfWidth : g.leftHalfWidth;
              const baseEdge = onMedianOnly ? 0.15 : outerSide + 0.18;
              if (order === 'sidewalk_first') {
                if (kind === 'sidewalk') return { a: baseEdge + swOff, b: baseEdge + swOff + swW };
                const swSpace = hasSw ? swOff + swW : 0;
                return { a: baseEdge + swSpace + bkOff, b: baseEdge + swSpace + bkOff + bikeW };
              }
              if (kind === 'bike') return { a: baseEdge + bkOff, b: baseEdge + bkOff + bikeW };
              const bkSpace = hasBk ? bkOff + bikeW : 0;
              return { a: baseEdge + bkSpace + swOff, b: baseEdge + bkSpace + swOff + swW };
            };

            // Sidewalk & bike lane start/end handles (matches drawRoadApron)
            for (const sgn of [-1, 1] as const) {
              const hasBk = sgn === 1 ? hasBkR : hasBkL;
              if (hasBk) {
                const { a, b } = getBandLat(sgn, 'bike');
                const midLat = sgn * (a + b) * 0.5;
                const sB = g.trimFrom + bkStart;
                const eB = Math.min(g.length - g.trimTo, sB + bkLen);
                const spS = sampleRoadAt(g, sB);
                if (Math.hypot(wx - (spS.x + spS.rx * midLat), wz - (spS.z + spS.rz * midLat)) <= hitR) {
                  return { mode: 'bike_start', id: g.road.id };
                }
                const spE = sampleRoadAt(g, eB);
                if (Math.hypot(wx - (spE.x + spE.rx * midLat), wz - (spE.z + spE.rz * midLat)) <= hitR) {
                  return { mode: 'bike_end', id: g.road.id };
                }
              }
              const hasSw = sgn === 1 ? hasSwR : hasSwL;
              if (hasSw) {
                const { a, b } = getBandLat(sgn, 'sidewalk');
                const midLat = sgn * (a + b) * 0.5;
                const sS = g.trimFrom + swStart;
                const eS = Math.min(g.length - g.trimTo, sS + swLen);
                const spS = sampleRoadAt(g, sS);
                if (Math.hypot(wx - (spS.x + spS.rx * midLat), wz - (spS.z + spS.rz * midLat)) <= hitR) {
                  return { mode: 'sidewalk_start', id: g.road.id };
                }
                const spE = sampleRoadAt(g, eS);
                if (Math.hypot(wx - (spE.x + spE.rx * midLat), wz - (spE.z + spE.rz * midLat)) <= hitR) {
                  return { mode: 'sidewalk_end', id: g.road.id };
                }
              }
            }

            // Road rotation knob extending past outer edge on +1 normal
            if (onRotateRoad) {
              const stemTip = g.rightHalfWidth + bikeW + swW + Math.max(3.2, px * 15);
              if (Math.hypot(wx - (mid.x + mid.rx * stemTip), wz - (mid.z + mid.rz * stemTip)) <= hitR) {
                return { mode: 'road_rotate', id: g.road.id };
              }
            }
            for (const sgn of [-1, 1] as const) {
              const outerSide = sgn === 1 ? g.rightHalfWidth : g.leftHalfWidth;
              if (swW > 0) {
                if ((swSide === 'both') || (swSide === 'right' && sgn === 1) || (swSide === 'left' && sgn === -1)) {
                  const { b } = getBandLat(sgn, 'sidewalk');
                  if (Math.hypot(wx - (mid.x + mid.rx * b * sgn), wz - (mid.z + mid.rz * b * sgn)) <= hitR) {
                    return { mode: 'road_sidewalk_width', id: g.road.id, sideX: sgn };
                  }
                }
              }
              if (bikeW > 0) {
                if ((bkSide === 'both') || (bkSide === 'right' && sgn === 1) || (bkSide === 'left' && sgn === -1)) {
                  const { b } = getBandLat(sgn, 'bike');
                  if (Math.hypot(wx - (mid.x + mid.rx * b * sgn), wz - (mid.z + mid.rz * b * sgn)) <= hitR) {
                    return { mode: 'road_bike_width', id: g.road.id, sideX: sgn };
                  }
                }
              }
              if (Math.hypot(wx - (mid.x + mid.rx * outerSide * sgn), wz - (mid.z + mid.rz * outerSide * sgn)) <= hitR) {
                return { mode: 'road_lane_width', id: g.road.id, sideX: sgn };
              }
            }
          }
        }
      }
    }

    // Island editable polygon vertex handles + edge-midpoint add-handle dots + rotation knob
    if (selection.kind === 'island' && onUpdateIsland) {
      const isl = sim.network.islands.find((i) => i.id === selection.id);
      if (isl) {
        const cos = Math.cos(-isl.rotation);
        const sin = Math.sin(-isl.rotation);
        const lx = (wx - isl.x) * cos - (wz - isl.z) * sin;
        const lz = (wx - isl.x) * sin + (wz - isl.z) * cos;
        const pts = getIslandPolygonPoints(isl);
        const b = getPolygonBounds(pts);
        if (Math.hypot(lx - (b.maxX + 2.4), lz - b.cz) <= hitR) return { mode: 'island_rotate', id: isl.id };
        // Independent vertex handles
        for (let i = 0; i < pts.length; i++) {
          if (Math.hypot(lx - pts[i].x, lz - pts[i].z) <= hitR) {
            return { mode: 'island_vertex', id: isl.id, index: i };
          }
        }
        // Edge midpoint dots: click/drag inserts a new handle right on that edge
        for (let i = 0; i < pts.length; i++) {
          const p0 = pts[i];
          const p1 = pts[(i + 1) % pts.length];
          const mx = (p0.x + p1.x) * 0.5;
          const mz = (p0.z + p1.z) * 0.5;
          if (Math.hypot(lx - mx, lz - mz) <= Math.max(1.2, hitR * 0.85)) {
            return { mode: 'island_edge_insert', id: isl.id, index: i + 1 };
          }
        }
      }
    }

    // Street asset length / width / rotation handles (ALL assets support rotation knob)
    if (selection.kind === 'asset' && onUpdateAsset) {
      const a = (sim.network.assets || []).find((x) => x.id === selection.id);
      if (a) {
        const cos = Math.cos(-a.rotation);
        const sin = Math.sin(-a.rotation);
        const lx = (wx - a.x) * cos - (wz - a.z) * sin;
        const lz = (wx - a.x) * sin + (wz - a.z) * cos;
        if (a.type === 'bus_stop') {
          const pts = getBusStopBayPoints(a);
          const b = getPolygonBounds(pts);
          const rotX = b.maxX + Math.max(2.4, px * 13);
          if (Math.hypot(lx - rotX, lz - b.cz) <= hitR) return { mode: 'asset_rotate', id: a.id };
          // Prioritize existing corner/taper vertices for independent dragging
          for (let i = 0; i < pts.length; i++) {
            if (Math.hypot(lx - pts[i].x, lz - pts[i].z) <= hitR) {
              return { mode: 'asset_vertex', id: a.id, index: i };
            }
          }
          // Edge midpoints: clicking/dragging spawns a new vertex on that edge immediately
          for (let i = 0; i < pts.length; i++) {
            const p0 = pts[i];
            const p1 = pts[(i + 1) % pts.length];
            const mx = (p0.x + p1.x) * 0.5;
            const mz = (p0.z + p1.z) * 0.5;
            if (Math.hypot(lx - mx, lz - mz) <= Math.max(1.2, hitR * 0.85)) {
              return { mode: 'asset_edge_insert', id: a.id, index: i + 1 };
            }
          }
        } else if (a.type === 'fence' || a.type === 'guardrail' || a.type === 'parking_bay') {
          const hl = (a.length ?? (a.type === 'fence' ? 16 : 12)) * 0.5;
          const hw = (a.type === 'parking_bay' ? a.width ?? 3.4 : 1.4) * 0.5;
          const rotX = hl + Math.max(2.4, px * 13);
          if (Math.hypot(lx - rotX, lz) <= hitR) return { mode: 'asset_rotate', id: a.id };
          if (Math.hypot(lx - hl, lz) <= hitR) return { mode: 'asset_length', id: a.id, sideX: 1, sideZ: 0 };
          if (Math.hypot(lx + hl, lz) <= hitR) return { mode: 'asset_length', id: a.id, sideX: -1, sideZ: 0 };
          if (a.type === 'parking_bay') {
            if (Math.hypot(lx, lz - hw) <= hitR) return { mode: 'asset_width', id: a.id, sideX: 0, sideZ: 1 };
            if (Math.hypot(lx, lz + hw) <= hitR) return { mode: 'asset_width', id: a.id, sideX: 0, sideZ: -1 };
          }
        } else {
          const rotX = 2.1 + Math.max(1.8, px * 11);
          if (Math.hypot(lx - rotX, lz) <= hitR) return { mode: 'asset_rotate', id: a.id };
        }
      }
    }

    // Prop rotation + tree/bush scale handles (ALL props support rotation knob)
    if (selection.kind === 'prop' && onUpdateProp) {
      const p = (sim.network.envProps || []).find((x) => x.id === selection.id);
      if (p) {
        const cos = Math.cos(-p.rotation);
        const sin = Math.sin(-p.rotation);
        const lx = (wx - p.x) * cos - (wz - p.z) * sin;
        const lz = (wx - p.x) * sin + (wz - p.z) * cos;
        if (!isResizablePropType(p.type)) {
          const baseR = (p.type === 'bush' ? 1.4 : p.type === 'tree_palm' ? 2.4 : 2.8) * (p.scale || 1);
          const rotZ = -(baseR + Math.max(2.4, px * 12));
          if (Math.hypot(lx, lz - rotZ) <= hitR) return { mode: 'prop_rotate', id: p.id };
          if (Math.hypot(lx - (baseR + 0.6), lz) <= hitR) return { mode: 'prop_scale', id: p.id };
        } else if (p.shape === 'polygon' && p.points && p.points.length >= 3) {
          const sc = p.scale || 1;
          const minZ = Math.min(...p.points.map((pt) => pt.z * sc));
          const rotZ = minZ - Math.max(2.6, px * 14);
          if (Math.hypot(lx, lz - rotZ) <= hitR) return { mode: 'prop_rotate', id: p.id };
        } else {
          const dims = getPropDimensions(p);
          const rotZ = -dims.depth * 0.5 - Math.max(2.6, px * 14);
          if (Math.hypot(lx, lz - rotZ) <= hitR) return { mode: 'prop_rotate', id: p.id };
        }
      }
    }

    // Node roundabout / corner radius & rotation handles
    if (selection.kind === 'node' && onUpdateNode) {
      const n = sim.network.nodes.find((nd) => nd.id === selection.id);
      if (n && n.controlType !== 'external') {
        const r = n.controlType === 'roundabout' ? n.roundaboutRadius ?? 11.5 : n.cornerRadius ?? 7.5;
        const rotStem = r + Math.max(2.6, px * 14);
        if (onRotateNode && Math.hypot(wx - n.x, wz - (n.z - rotStem)) <= hitR) {
          return { mode: 'node_rotate', id: n.id };
        }
        if (Math.hypot(wx - (n.x + r), wz - n.z) <= hitR) return { mode: 'node_radius', id: n.id };
      }
    }

    // River vertex, width & rotation handles
    if (selection.kind === 'river' && onUpdateRiver) {
      const rv = (sim.network.rivers || []).find((r) => r.id === selection.id);
      if (rv && rv.points.length >= 2) {
        for (let i = 0; i < rv.points.length; i++) {
          if (Math.hypot(wx - rv.points[i].x, wz - rv.points[i].z) <= hitR) {
            return { mode: 'river_vertex', id: rv.id, index: i };
          }
        }
        const midIdx = Math.max(0, Math.floor((rv.points.length - 1) * 0.5));
        const a = rv.points[midIdx];
        const b = rv.points[midIdx + 1];
        const mx = (a.x + b.x) * 0.5;
        const mz = (a.z + b.z) * 0.5;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const len = Math.hypot(dx, dz) || 1;
        const nx = -dz / len;
        const nz = dx / len;
        const rotDist = rv.width * 0.5 + Math.max(3.2, px * 14);
        if (Math.hypot(wx - (mx - nx * rotDist), wz - (mz - nz * rotDist)) <= hitR) {
          return { mode: 'river_rotate', id: rv.id };
        }
        if (Math.hypot(wx - (mx + nx * rv.width * 0.5), wz - (mz + nz * rv.width * 0.5)) <= hitR) {
          return { mode: 'river_width', id: rv.id };
        }
      }
    }

    // Connector endpoint, splice & midpoint-insert handles
    if (selection.kind === 'connector' && showConnectors && onUpdateConnector) {
      const ovs = sim.network.connectorOverrides;
      for (const nd of sim.network.nodes) {
        const list = computeNodeConnectors(nd, sim.geoms, sim.network.handedness, ovs);
        const c = list.find((x) => x.id === selection.id);
        if (!c || c.deleted) continue;
        if (Math.hypot(wx - c.p0.x, wz - c.p0.z) <= hitR * 1.15) return { mode: 'connector_from', id: c.id };
        if (Math.hypot(wx - c.p3.x, wz - c.p3.z) <= hitR * 1.15) return { mode: 'connector_to', id: c.id };
        for (let i = 0; i < c.splicePoints.length; i++) {
          if (Math.hypot(wx - c.splicePoints[i].x, wz - c.splicePoints[i].z) <= hitR * 1.1) {
            return { mode: 'connector_splice', id: c.id, index: i };
          }
        }
        const chain = [c.p0, ...c.splicePoints, c.p3];
        for (let i = 0; i < chain.length - 1; i++) {
          const mx = (chain[i].x + chain[i + 1].x) * 0.5;
          const mz = (chain[i].z + chain[i + 1].z) * 0.5;
          if (Math.hypot(wx - mx, wz - mz) <= hitR * 0.95) {
            return { mode: 'connector_splice_insert', id: c.id, index: i };
          }
        }
      }
    }

    return null;
  };

  const findRoadLabelHit = (wx: number, wz: number): string | null => {
    if (!showStreetNames || !onUpdateRoad) return null;
    const hitR = Math.max(3.8, 18 / camRef.current.zoom);
    for (const g of simRef.current.geoms.values()) {
      if (!g.road.name?.trim() || g.usableLength < 10) continue;
      const midD = (g.trimFrom + (g.length - g.trimTo)) * 0.5;
      const sp = sampleRoadAt(g, midD);
      const lx = sp.x + (g.road.nameOffsetX ?? 0);
      const lz = sp.z + (g.road.nameOffsetZ ?? 0);
      if (Math.hypot(wx - lx, wz - lz) <= hitR) return g.road.id;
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
    // 2. Street Assets (signals, lights, furniture, fences)
    const assets = sim.network.assets || [];
    for (let i = assets.length - 1; i >= 0; i--) {
      const a = assets[i];
      if (a.type === 'bus_stop') {
        const cos = Math.cos(-a.rotation);
        const sin = Math.sin(-a.rotation);
        const lx = (wx - a.x) * cos - (wz - a.z) * sin;
        const lz = (wx - a.x) * sin + (wz - a.z) * cos;
        const b = getPolygonBounds(getBusStopBayPoints(a));
        if (lx >= b.minX - 1.2 && lx <= b.maxX + 1.2 && lz >= b.minZ - 1.2 && lz <= b.maxZ + 2.2) {
          return { kind: 'asset' as const, id: a.id };
        }
        continue;
      }
      const hitR =
        a.type === 'guardrail' || a.type === 'fence' || a.type === 'parking_bay'
          ? Math.max(3.5, (a.length ?? 14) * 0.45)
          : 2.6;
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
    // 3b. Connectors (when visible — crisp hit radius so clicking directly on a connector picks it over the node)
    if (showConnectors) {
      const ovs = sim.network.connectorOverrides;
      const connHitR = Math.max(1.2, 8 / camRef.current.zoom);
      for (const n of sim.network.nodes) {
        if (n.controlType === 'external' || n.showConnectors === false) continue;
        const conns = computeNodeConnectors(n, sim.geoms, sim.network.handedness, ovs);
        for (const c of conns) {
          if (c.deleted) continue;
          if (Math.hypot(wx - c.p0.x, wz - c.p0.z) <= connHitR * 1.2 || Math.hypot(wx - c.p3.x, wz - c.p3.z) <= connHitR * 1.2) {
            return { kind: 'connector' as const, id: c.id };
          }
          const poly = sampleConnectorPoints(c, 16);
          for (let j = 0; j < poly.length - 1; j++) {
            const a = poly[j];
            const b = poly[j + 1];
            const vx = b.x - a.x;
            const vz = b.z - a.z;
            const len2 = vx * vx + vz * vz;
            const t = len2 > 0.01 ? Math.max(0, Math.min(1, ((wx - a.x) * vx + (wz - a.z) * vz) / len2)) : 0;
            const cx = a.x + t * vx;
            const cz = a.z + t * vz;
            if (Math.hypot(wx - cx, wz - cz) <= connHitR) {
              return { kind: 'connector' as const, id: c.id };
            }
          }
        }
      }
    }
    // 4. Nodes
    for (const n of sim.network.nodes) {
      const hitR = n.controlType === 'external' ? 5.5 : 10.5;
      if (Math.hypot(wx - n.x, wz - n.z) <= hitR) {
        return { kind: 'node' as const, id: n.id };
      }
    }
    // 4b. Road Medians (independently selectable when median is present)
    for (const g of sim.geoms.values()) {
      if (g.road.medianType === 'none' || g.medianHalf < 0.25) continue;
      const info = distanceToRoad(g, wx, wz);
      if (
        info.along >= g.trimFrom + 1.0 &&
        info.along <= g.length - g.trimTo - 1.0 &&
        info.dist <= g.medianHalf + 0.65
      ) {
        return { kind: 'median' as const, id: g.road.id };
      }
    }
    // 5. Roads (curved spline distance)
    for (const g of sim.geoms.values()) {
      const d = distanceToRoad(g, wx, wz).dist;
      if (d <= g.halfWidthTotal + 2.0) {
        return { kind: 'road' as const, id: g.road.id };
      }
    }
    // 6. Environment Props (buildings & billboards first, then trees, then grass patches)
    const props = sim.network.envProps || [];
    for (let i = props.length - 1; i >= 0; i--) {
      const p = props[i];
      if (p.type === 'grass_patch') continue;
      const dims = getPropDimensions(p);
      const r = isBuildingType(p.type) || p.type === 'billboard'
        ? Math.max(dims.width, dims.depth) * 0.54
        : 3.4 * p.scale;
      if (Math.hypot(wx - p.x, wz - p.z) <= r) {
        return { kind: 'prop' as const, id: p.id };
      }
    }
    for (let i = props.length - 1; i >= 0; i--) {
      const p = props[i];
      if (p.type !== 'grass_patch') continue;
      const dims = getPropDimensions(p);
      const r = Math.max(dims.width, dims.depth) * 0.5;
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

        // Right-click: finish road/ramp creation with accumulated splice points, delete splice handle, or open context menu
    if (e.button === 2) {
      if ((activeTool === 'road' || activeTool === 'ramp') && roadDraftFromId) {
        const pts = [...roadDraftSplicePoints];
        let endPt = { x: Math.round(w.x * 2) / 2, z: Math.round(w.z * 2) / 2 };
        let midPts = pts;
        const startNode = simRef.current.network.nodes.find((n) => n.id === roadDraftFromId);
        if (pts.length > 0) {
          endPt = pts[pts.length - 1];
          midPts = pts.slice(0, -1);
        }
        const hitNode = findHit(w.x, w.z);
        const skipAuto = activeTool === 'ramp' || e.ctrlKey || e.metaKey;
        if (hitNode?.kind === 'node' && hitNode.id !== roadDraftFromId) {
          onConnectRoad(roadDraftFromId, hitNode.id, newRoadName, pts, skipAuto);
        } else if ((hitNode?.kind === 'road' || hitNode?.kind === 'median') && !skipAuto && onSplitRoadAtPoint) {
          const joinId = onSplitRoadAtPoint(hitNode.id, w.x, w.z);
          if (joinId && joinId !== roadDraftFromId) {
            onConnectRoad(roadDraftFromId, joinId, newRoadName, pts, false);
          }
        } else if (startNode && Math.hypot(endPt.x - startNode.x, endPt.z - startNode.z) >= 4) {
          const snapped = snapWorldPoint(endPt.x, endPt.z, simRef.current.network, simRef.current.geoms, undefined, skipAuto);
          const endId = onAddNode(snapped.x, snapped.z);
          onConnectRoad(roadDraftFromId, endId, newRoadName, midPts, skipAuto);
        }
        setRoadDraftFromId(null);
        setRoadDraftSplicePoints([]);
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
      // Right-clicking directly on a selected bus stop vertex removes it (keeps min 3 vertices)
      if (selection?.kind === 'asset' && onUpdateAsset) {
        const selAsset = (simRef.current.network.assets || []).find((x) => x.id === selection.id);
        if (selAsset && selAsset.type === 'bus_stop') {
          const pts = getBusStopBayPoints(selAsset);
          if (pts.length > 3) {
            const cos = Math.cos(-selAsset.rotation);
            const sin = Math.sin(-selAsset.rotation);
            const lx = (w.x - selAsset.x) * cos - (w.z - selAsset.z) * sin;
            const lz = (w.x - selAsset.x) * sin + (w.z - selAsset.z) * cos;
            const hitR = Math.max(1.6, 10 / camRef.current.zoom);
            const vIdx = pts.findIndex((pt) => Math.hypot(lx - pt.x, lz - pt.z) <= hitR);
            if (vIdx >= 0) {
              const nextPts = pts.filter((_, i) => i !== vIdx);
              const b = getPolygonBounds(nextPts);
              onUpdateAsset(selAsset.id, {
                points: nextPts,
                length: Math.max(3, Math.round((b.maxX - b.minX) * 10) / 10),
                width: Math.max(1.5, Math.round((b.maxZ - b.minZ) * 10) / 10),
              });
              setCtxMenu(null);
              return;
            }
          }
        }
      }
      // Right-clicking directly on a selected island vertex removes it (keeps min 3 vertices)
      if (selection?.kind === 'island' && onUpdateIsland) {
        const selIsl = simRef.current.network.islands.find((i) => i.id === selection.id);
        if (selIsl) {
          const pts = getIslandPolygonPoints(selIsl);
          if (pts.length > 3) {
            const cos = Math.cos(-selIsl.rotation);
            const sin = Math.sin(-selIsl.rotation);
            const lx = (w.x - selIsl.x) * cos - (w.z - selIsl.z) * sin;
            const lz = (w.x - selIsl.x) * sin + (w.z - selIsl.z) * cos;
            const hitR = Math.max(1.6, 10 / camRef.current.zoom);
            const vIdx = pts.findIndex((pt) => Math.hypot(lx - pt.x, lz - pt.z) <= hitR);
            if (vIdx >= 0) {
              const nextPts = pts.filter((_, i) => i !== vIdx);
              const b = getPolygonBounds(nextPts);
              onUpdateIsland(selIsl.id, {
                points: nextPts,
                length: Math.max(1.5, Math.round((b.maxX - b.minX) * 10) / 10),
                width: Math.max(1.0, Math.round((b.maxZ - b.minZ) * 10) / 10),
              });
              setCtxMenu(null);
              return;
            }
          }
        }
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

    if (activeTool === 'crosswalk' && onUpdateRoad) {
      const hitRoad = findHit(w.x, w.z);
      if (hitRoad?.kind === 'road' || hitRoad?.kind === 'median') {
        const g = simRef.current.geoms.get(hitRoad.id);
        if (g) {
          const info = distanceToRoad(g, w.x, w.z);
          const nearTo = info.along >= g.length * 0.5;
          onUpdateRoad(
            g.road.id,
            nearTo
              ? { hasCrosswalkTo: !g.road.hasCrosswalkTo }
              : { hasCrosswalkFrom: !g.road.hasCrosswalkFrom },
          );
          onSelect({ kind: 'road', id: g.road.id });
        }
      }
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

    // In Select mode, allow dragging component resize handles, prop resize/vertex handles, road labels, splice handles, or stop-line handles
    if (activeTool === 'select') {
      const ch = findComponentResizeHandle(w.x, w.z);
      if (ch) {
        const net = simRef.current.network;
        let origAngle: number | undefined;
        let origPts: { x: number; z: number }[] | undefined;
        let origX = w.x;
        let origZ = w.z;
        let origNodeRot: { nodes: Record<string, { x: number; z: number }>; splices: Record<string, { x: number; z: number }[]> } | undefined;
        let origRoadRot: {
          cx: number;
          cz: number;
          from: { x: number; z: number };
          to: { x: number; z: number };
          splices: { x: number; z: number }[];
        } | undefined;

        if (ch.mode === 'node_rotate') {
          const n = net.nodes.find((nd) => nd.id === ch.id);
          if (n) {
            origX = n.x;
            origZ = n.z;
            origAngle = Math.atan2(w.z - n.z, w.x - n.x);
            const nodes: Record<string, { x: number; z: number }> = {};
            const splices: Record<string, { x: number; z: number }[]> = {};
            for (const r of net.roads) {
              if (r.fromNodeId === n.id || r.toNodeId === n.id) {
                const otherId = r.fromNodeId === n.id ? r.toNodeId : r.fromNodeId;
                const other = net.nodes.find((nd) => nd.id === otherId);
                if (other) nodes[other.id] = { x: other.x, z: other.z };
                if (r.splicePoints?.length) splices[r.id] = r.splicePoints.map((pt) => ({ ...pt }));
              }
            }
            origNodeRot = { nodes, splices };
          }
        } else if (ch.mode === 'road_rotate') {
          const r = net.roads.find((rd) => rd.id === ch.id);
          const fn = r ? net.nodes.find((nd) => nd.id === r.fromNodeId) : undefined;
          const tn = r ? net.nodes.find((nd) => nd.id === r.toNodeId) : undefined;
          if (r && fn && tn) {
            const cx = (fn.x + tn.x) * 0.5;
            const cz = (fn.z + tn.z) * 0.5;
            origX = cx;
            origZ = cz;
            origAngle = Math.atan2(w.z - cz, w.x - cx);
            origRoadRot = {
              cx,
              cz,
              from: { x: fn.x, z: fn.z },
              to: { x: tn.x, z: tn.z },
              splices: (r.splicePoints || []).map((pt) => ({ ...pt })),
            };
          }
        } else if (ch.mode === 'river_rotate') {
          const rv = (net.rivers || []).find((r) => r.id === ch.id);
          if (rv && rv.points.length >= 2) {
            const cx = rv.points.reduce((s, p) => s + p.x, 0) / rv.points.length;
            const cz = rv.points.reduce((s, p) => s + p.z, 0) / rv.points.length;
            origX = cx;
            origZ = cz;
            origAngle = Math.atan2(w.z - cz, w.x - cx);
            origPts = rv.points.map((pt) => ({ ...pt }));
          }
        }

        let origW: number | undefined;
        let origD: number | undefined;
        let origStartM: number | undefined;
        let origEndM: number | undefined;

        let resolvedMode = ch.mode;
        let resolvedIdx = ch.index;
        if (ch.mode === 'median_edge_insert' && ch.handleT !== undefined && onUpdateRoad) {
          const g = simRef.current.geoms.get(ch.id);
          if (g) {
            const baseProf = (g.road.medianProfile && g.road.medianProfile.length > 0)
              ? g.road.medianProfile.map((p) => ({ ...p }))
              : [0.03, 0.25, 0.5, 0.75, 0.97].map((t) => ({ t, leftHalf: g.medianHalf, rightHalf: g.medianHalf }));
            const exists = baseProf.some((p) => Math.abs(p.t - ch.handleT!) < 0.02);
            if (!exists) {
              baseProf.push({
                t: ch.handleT,
                leftHalf: getMedianHalfAtT(g, ch.handleT, -1),
                rightHalf: getMedianHalfAtT(g, ch.handleT, 1),
              });
              baseProf.sort((a, b) => a.t - b.t);
            }
            const nextHandleTs = Array.from(new Set([...(g.road.medianHandleTs || []), ch.handleT])).sort((a, b) => a - b);
            onUpdateRoad(g.road.id, {
              medianProfile: baseProf,
              medianHandleTs: nextHandleTs,
              medianType: g.road.medianType === 'none' ? 'landscaped' : g.road.medianType,
            });
            resolvedMode = 'median_width';
          }
        } else if (ch.mode === 'connector_splice_insert' && ch.index !== undefined && onUpdateConnector) {
          const ovs = net.connectorOverrides;
          for (const nd of net.nodes) {
            const c = computeNodeConnectors(nd, simRef.current.geoms, net.handedness, ovs).find((x) => x.id === ch.id);
            if (c) {
              const chain = [c.p0, ...c.splicePoints, c.p3];
              const a = chain[ch.index];
              const b = chain[ch.index + 1];
              const nextSplices = [...c.splicePoints];
              nextSplices.splice(ch.index, 0, {
                x: Math.round(((a.x + b.x) * 0.5) * 10) / 10,
                z: Math.round(((a.z + b.z) * 0.5) * 10) / 10,
              });
              onUpdateConnector({
                id: c.id,
                nodeId: c.nodeId,
                fromRoadId: c.fromRoadId,
                fromDir: c.fromDir,
                fromLane: c.fromLane,
                toRoadId: c.toRoadId,
                toDir: c.toDir,
                toLane: c.toLane,
                extendFromM: c.extendFromM,
                extendToM: c.extendToM,
                splicePoints: nextSplices,
                disabled: c.disabled,
                deleted: c.deleted,
              });
              resolvedMode = 'connector_splice';
              resolvedIdx = ch.index;
              break;
            }
          }
        } else if (ch.mode === 'island_vertex' || ch.mode === 'island_edge_insert') {
          const isl = net.islands.find((i) => i.id === ch.id);
          if (isl && onUpdateIsland) {
            const pts = getIslandPolygonPoints(isl).map((p) => ({ ...p }));
            if (ch.mode === 'island_edge_insert' && ch.index !== undefined) {
              const p0 = pts[(ch.index - 1 + pts.length) % pts.length];
              const p1 = pts[ch.index % pts.length];
              const inserted = {
                x: Math.round(((p0.x + p1.x) * 0.5) * 10) / 10,
                z: Math.round(((p0.z + p1.z) * 0.5) * 10) / 10,
              };
              pts.splice(ch.index, 0, inserted);
              onUpdateIsland(isl.id, { points: pts });
              resolvedMode = 'island_vertex';
              resolvedIdx = ch.index;
            }
            origPts = pts;
          }
        } else if (ch.mode === 'island_length' || ch.mode === 'island_width') {
          const isl = net.islands.find((i) => i.id === ch.id);
          if (isl) { origX = isl.x; origZ = isl.z; origW = isl.length; origD = isl.width; }
        } else if (ch.mode === 'asset_vertex' || ch.mode === 'asset_edge_insert') {
          const a = (net.assets || []).find((x) => x.id === ch.id);
          if (a && onUpdateAsset) {
            const pts = getBusStopBayPoints(a);
            if (ch.mode === 'asset_edge_insert' && ch.index !== undefined) {
              const p0 = pts[(ch.index - 1 + pts.length) % pts.length];
              const p1 = pts[ch.index % pts.length];
              const inserted = {
                x: Math.round(((p0.x + p1.x) * 0.5) * 10) / 10,
                z: Math.round(((p0.z + p1.z) * 0.5) * 10) / 10,
              };
              pts.splice(ch.index, 0, inserted);
              onUpdateAsset(a.id, { points: pts });
              resolvedMode = 'asset_vertex';
              resolvedIdx = ch.index;
            }
            origPts = pts;
          }
        } else if (ch.mode === 'asset_length' || ch.mode === 'asset_width') {
          const a = (net.assets || []).find((x) => x.id === ch.id);
          if (a) {
            origX = a.x;
            origZ = a.z;
            origW = a.length ?? (a.type === 'fence' || a.type === 'bus_stop' ? 16 : 12);
            origD = a.width ?? 3.4;
          }
        } else if (ch.mode === 'sidewalk_start' || ch.mode === 'sidewalk_end' || ch.mode === 'bike_start' || ch.mode === 'bike_end') {
          const g = simRef.current.geoms.get(ch.id);
          if (g) {
            const usable = Math.max(1, g.length - g.trimFrom - g.trimTo);
            if (ch.mode.startsWith('sidewalk')) {
              origStartM = Math.max(0, Math.min(usable - 1, g.road.sidewalkStartM ?? 0));
              origEndM = g.road.sidewalkLengthM ? Math.min(usable, origStartM + g.road.sidewalkLengthM) : usable;
            } else {
              origStartM = Math.max(0, Math.min(usable - 1, g.road.bikeLaneStartM ?? 0));
              origEndM = g.road.bikeLaneLengthM ? Math.min(usable, origStartM + g.road.bikeLaneLengthM) : usable;
            }
          }
        }

        const finalMode =
          resolvedMode === 'asset_edge_insert'
            ? 'asset_vertex'
            : resolvedMode === 'island_edge_insert'
              ? 'island_vertex'
              : resolvedMode === 'median_edge_insert'
                ? 'median_width'
                : resolvedMode === 'connector_splice_insert'
                  ? 'connector_splice'
                  : resolvedMode;

        dragRef.current = {
          active: true,
          mode: finalMode,
          id: ch.id,
          handleIdx: resolvedIdx,
          spliceIndex: finalMode === 'connector_splice' ? resolvedIdx : undefined,
          handleSideX: ch.sideX,
          handleSideZ: ch.sideZ,
          handleT: ch.handleT,
          startX: e.clientX,
          startY: e.clientY,
          lastWx: w.x,
          lastWz: w.z,
          origX,
          origZ,
          origW,
          origD,
          origStartM,
          origEndM,
          origAngle,
          origPts,
          origNodeRot,
          origRoadRot,
        };
        return;
      }
      const rh = findPropResizeHandle(w.x, w.z);
      if (rh) {
        const p = (simRef.current.network.envProps || []).find((x) => x.id === rh.propId);
        if (p) {
          const dims = getPropDimensions(p);
          dragRef.current = {
            active: true,
            mode: rh.kind === 'vertex' ? 'prop_vertex' : 'prop_resize',
            id: p.id,
            handleIdx: rh.index,
            startX: e.clientX,
            startY: e.clientY,
            lastWx: w.x,
            lastWz: w.z,
            origX: p.x,
            origZ: p.z,
            origW: dims.width / (p.scale || 1),
            origD: dims.depth / (p.scale || 1),
          };
          return;
        }
      }
      const lblRoadId = findRoadLabelHit(w.x, w.z);
      if (lblRoadId) {
        const r = simRef.current.network.roads.find((rd) => rd.id === lblRoadId);
        if (r) {
          onSelect({ kind: 'road', id: lblRoadId });
          dragRef.current = {
            active: true,
            mode: 'road_label',
            id: lblRoadId,
            startX: e.clientX,
            startY: e.clientY,
            lastWx: w.x,
            lastWz: w.z,
            origX: r.nameOffsetX ?? 0,
            origZ: r.nameOffsetZ ?? 0,
          };
          return;
        }
      }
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

            if (activeTool === 'road' || activeTool === 'ramp') {
      const isSlipMode = activeTool === 'ramp';
      const skipAuto = isSlipMode || e.ctrlKey || e.metaKey;
      let snapped = snapWorldPoint(w.x, w.z, simRef.current.network, simRef.current.geoms, undefined, skipAuto);

      // Snap slip lane onto the outside carriageway edge of the exit/entry road
      if (isSlipMode) {
        let bestEdgePt: { x: number; z: number } | null = null;
        let bestDist = 14;
        for (const g of simRef.current.geoms.values()) {
          const info = distanceToRoad(g, w.x, w.z);
          if (info.along < 2 || info.along > g.length - 2) continue;
          const sp = sampleRoadAt(g, info.along);
          const signedLat = (w.x - sp.x) * sp.rx + (w.z - sp.z) * sp.rz;
          const side: 1 | -1 = signedLat >= 0 ? 1 : -1;
          const outerLat = side * (side === 1 ? g.rightHalfWidth : g.leftHalfWidth);
          const ex = sp.x + sp.rx * outerLat;
          const ez = sp.z + sp.rz * outerLat;
          const d = Math.hypot(w.x - ex, w.z - ez);
          if (d < bestDist) {
            bestDist = d;
            bestEdgePt = { x: Math.round(ex * 2) / 2, z: Math.round(ez * 2) / 2 };
          }
        }
        if (bestEdgePt) snapped = { ...snapped, x: bestEdgePt.x, z: bestEdgePt.z };
      }

      const isRoadTouch = hit?.kind === 'road' || hit?.kind === 'median';
      if (!roadDraftFromId) {
        if (hit?.kind === 'node') {
          setRoadDraftFromId(hit.id);
        } else if (isRoadTouch && !skipAuto && onSplitRoadAtPoint) {
          const joinId = onSplitRoadAtPoint(hit.id, w.x, w.z);
          setRoadDraftFromId(joinId ?? onAddNode(snapped.x, snapped.z));
        } else {
          const id = onAddNode(snapped.x, snapped.z);
          setRoadDraftFromId(id);
        }
        setRoadDraftSplicePoints([]);
      } else {
        // Clicking an existing node finishes the road immediately with accumulated splice points
        if (hit?.kind === 'node' && hit.id !== roadDraftFromId) {
          onConnectRoad(roadDraftFromId, hit.id, newRoadName, roadDraftSplicePoints, skipAuto);
          setRoadDraftFromId(null);
          setRoadDraftSplicePoints([]);
        } else if (isRoadTouch && !skipAuto && onSplitRoadAtPoint) {
          // Clicking an existing road (or its median) auto-splits it into a full 3-leg intersection
          const joinId = onSplitRoadAtPoint(hit.id, w.x, w.z);
          if (joinId && joinId !== roadDraftFromId) {
            onConnectRoad(roadDraftFromId, joinId, newRoadName, roadDraftSplicePoints, false);
            setRoadDraftFromId(null);
            setRoadDraftSplicePoints([]);
          }
        } else {
          // Each left-click adds a splice/bend point until right-click finishes the road
          setRoadDraftSplicePoints((prev) => [...prev, { x: snapped.x, z: snapped.z }]);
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
      } else if (hit.kind === 'road' && onMoveRoad) {
        const r = simRef.current.network.roads.find((rd) => rd.id === hit.id);
        const fn = r ? simRef.current.network.nodes.find((nd) => nd.id === r.fromNodeId) : undefined;
        const tn = r ? simRef.current.network.nodes.find((nd) => nd.id === r.toNodeId) : undefined;
        if (r && fn && tn) {
          dragRef.current = {
            active: true,
            mode: 'road_move',
            id: r.id,
            startX: e.clientX,
            startY: e.clientY,
            lastWx: w.x,
            lastWz: w.z,
            origX: w.x,
            origZ: w.z,
            origRoadMove: {
              fromId: fn.id,
              toId: tn.id,
              from: { x: fn.x, z: fn.z },
              to: { x: tn.x, z: tn.z },
              splices: (r.splicePoints || []).map((pt) => ({ ...pt })),
            },
          };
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
        const rawX = dragRef.current.origX + dx / camRef.current.zoom;
        const rawZ = dragRef.current.origZ + dy / camRef.current.zoom;
        const a = (simRef.current.network.assets || []).find((x) => x.id === dragRef.current.id);
        if (a && a.type === 'bus_stop' && onUpdateAsset) {
          const snap = snapBusStopToRoad(rawX, rawZ, simRef.current.geoms, a.width ?? 3.4, a.length ?? 16);
          if (snap.snapped) {
            onUpdateAsset(a.id, { x: snap.x, z: snap.z, rotation: snap.rotation, roadId: snap.roadId });
          } else {
            onMoveAsset(dragRef.current.id, Math.round(rawX * 2) / 2, Math.round(rawZ * 2) / 2);
          }
        } else {
          onMoveAsset(
            dragRef.current.id,
            Math.round(rawX * 2) / 2,
            Math.round(rawZ * 2) / 2,
          );
        }
      } else if (dragRef.current.mode === 'prop' && dragRef.current.id && onMoveProp && Math.hypot(dx, dy) > 1.5) {
        onMoveProp(
          dragRef.current.id,
          Math.round((dragRef.current.origX + dx / camRef.current.zoom) * 2) / 2,
          Math.round((dragRef.current.origZ + dy / camRef.current.zoom) * 2) / 2,
        );
      } else if (dragRef.current.mode === 'prop_resize' && dragRef.current.id && onUpdateProp) {
        const p = (simRef.current.network.envProps || []).find((x) => x.id === dragRef.current.id);
        if (p) {
          const cos = Math.cos(-p.rotation);
          const sin = Math.sin(-p.rotation);
          const lx = (w.x - p.x) * cos - (w.z - p.z) * sin;
          const lz = (w.x - p.x) * sin + (w.z - p.z) * cos;
          const sc = p.scale || 1;
          const idx = dragRef.current.handleIdx ?? 4;
          const affectsW = idx === 0 || idx === 2 || idx === 3 || idx === 4 || idx === 6 || idx === 7;
          const affectsD = idx === 0 || idx === 1 || idx === 2 || idx === 4 || idx === 5 || idx === 6;
          const patch: Partial<EnvProp> = {};
          if (affectsW) patch.width = Math.max(3, Math.round(Math.abs(lx) * 2 / sc * 2) / 2);
          if (affectsD) patch.depth = Math.max(2, Math.round(Math.abs(lz) * 2 / sc * 2) / 2);
          onUpdateProp(p.id, patch);
        }
      } else if (dragRef.current.mode === 'prop_vertex' && dragRef.current.id && onUpdateProp && dragRef.current.handleIdx !== undefined) {
        const p = (simRef.current.network.envProps || []).find((x) => x.id === dragRef.current.id);
        if (p && p.points) {
          const cos = Math.cos(-p.rotation);
          const sin = Math.sin(-p.rotation);
          const lx = (w.x - p.x) * cos - (w.z - p.z) * sin;
          const lz = (w.x - p.x) * sin + (w.z - p.z) * cos;
          const sc = p.scale || 1;
          const nextPts = p.points.map((pt, i) =>
            i === dragRef.current.handleIdx ? { x: Math.round((lx / sc) * 2) / 2, z: Math.round((lz / sc) * 2) / 2 } : pt,
          );
          onUpdateProp(p.id, { points: nextPts });
        }
      } else if (dragRef.current.mode === 'median_width' && dragRef.current.id && onUpdateRoad) {
        const g = simRef.current.geoms.get(dragRef.current.id);
        if (g) {
          const info = distanceToRoad(g, w.x, w.z);
          if (e.shiftKey || dragRef.current.handleT === undefined || !dragRef.current.handleSideX) {
            // Shift+drag (or fallback): uniform symmetric median resize
            const nextW = Math.max(0, Math.min(15.0, Math.round(info.dist * 2 * 10) / 10));
            onUpdateRoad(g.road.id, {
              medianWidth: nextW,
              medianProfile: e.shiftKey ? undefined : g.road.medianProfile,
              medianType: nextW < 0.3 ? 'none' : g.road.medianType === 'none' ? 'landscaped' : g.road.medianType,
            });
          } else {
            // Independent per-side taper shaping at handleT (does NOT alter road.medianWidth or neighboring handles!)
            const startD = g.trimFrom + 1.0;
            const endD = Math.max(startD + 1, g.length - g.trimTo - 1.0);
            const t = Math.max(0.02, Math.min(0.98, dragRef.current.handleT));
            const hp = sampleRoadAt(g, startD + (endD - startD) * t);
            const sideSign = dragRef.current.handleSideX;
            const signedLat = (w.x - hp.x) * hp.rx + (w.z - hp.z) * hp.rz;
            const nextHalf = Math.max(0.05, Math.min(7.5, Math.round(Math.max(0.05, signedLat * sideSign) * 20) / 20));
            const baseProf = (g.road.medianProfile && g.road.medianProfile.length > 0)
              ? g.road.medianProfile.map((p) => ({ ...p }))
              : [0.03, 0.25, 0.5, 0.75, 0.97].map((st) => ({ t: st, leftHalf: g.medianHalf, rightHalf: g.medianHalf }));
            const idx = baseProf.findIndex((p) => Math.abs(p.t - t) < 0.025);
            if (idx >= 0) {
              if (sideSign === -1) baseProf[idx].leftHalf = nextHalf;
              else baseProf[idx].rightHalf = nextHalf;
            } else {
              baseProf.push({
                t,
                leftHalf: sideSign === -1 ? nextHalf : getMedianHalfAtT(g, t, -1),
                rightHalf: sideSign === 1 ? nextHalf : getMedianHalfAtT(g, t, 1),
              });
              baseProf.sort((a, b) => a.t - b.t);
            }
            onUpdateRoad(g.road.id, {
              medianProfile: baseProf,
              medianType: g.road.medianType === 'none' ? 'landscaped' : g.road.medianType,
            });
          }
        }
      } else if (dragRef.current.mode === 'road_lane_width' && dragRef.current.id && onUpdateRoad) {
        const g = simRef.current.geoms.get(dragRef.current.id);
        if (g) {
          const info = distanceToRoad(g, w.x, w.z);
          const sgn = dragRef.current.handleSideX ?? 1;
          const isOneWaySingle = g.road.lanesForward === 0 || g.road.lanesBackward === 0;
          const sideLanes = Math.max(
            1,
            isOneWaySingle
              ? Math.max(g.road.lanesForward, g.road.lanesBackward) * 0.5
              : (sgn === g.sideSign ? g.road.lanesForward : g.road.lanesBackward),
          );
          const sideSh = sgn === -1 ? g.shoulderLeft : g.shoulderRight;
          const avail = Math.max(1.4, info.dist - (isOneWaySingle ? 0 : g.medianHalf + g.medianShoulder) - sideSh);
          const nextLaneW = Math.max(2.6, Math.min(5.0, Math.round((avail / sideLanes) * 10) / 10));
          onUpdateRoad(g.road.id, { laneWidth: nextLaneW });
        }
      } else if (dragRef.current.mode === 'road_bike_width' && dragRef.current.id && onUpdateRoad) {
        const g = simRef.current.geoms.get(dragRef.current.id);
        if (g) {
          const info = distanceToRoad(g, w.x, w.z);
          const sideHalf = dragRef.current.handleSideX === -1 ? g.leftHalfWidth : g.rightHalfWidth;
          const nextW = Math.max(0.8, Math.min(4.0, Math.round((info.dist - sideHalf) * 10) / 10));
          onUpdateRoad(g.road.id, { bikeLaneWidth: nextW, bikeLaneEnabled: true });
        }
      } else if (dragRef.current.mode === 'road_sidewalk_width' && dragRef.current.id && onUpdateRoad) {
        const g = simRef.current.geoms.get(dragRef.current.id);
        if (g) {
          const info = distanceToRoad(g, w.x, w.z);
          const sideHalf = dragRef.current.handleSideX === -1 ? g.leftHalfWidth : g.rightHalfWidth;
          const bikeW = g.road.bikeLaneEnabled ? Math.max(0.8, g.road.bikeLaneWidth ?? 1.5) : 0;
          const nextW = Math.max(1.0, Math.min(6.0, Math.round((info.dist - sideHalf - bikeW) * 10) / 10));
          onUpdateRoad(g.road.id, { sidewalkWidth: nextW, sidewalksEnabled: true });
        }
      } else if (dragRef.current.mode === 'road_move' && dragRef.current.id && onMoveRoad && dragRef.current.origRoadMove && Math.hypot(dx, dy) > 2) {
        onMoveRoad(
          dragRef.current.id,
          Math.round((dx / camRef.current.zoom) * 2) / 2,
          Math.round((dy / camRef.current.zoom) * 2) / 2,
          dragRef.current.origRoadMove,
        );
      } else if ((dragRef.current.mode === 'sidewalk_start' || dragRef.current.mode === 'sidewalk_end' || dragRef.current.mode === 'bike_start' || dragRef.current.mode === 'bike_end') && dragRef.current.id && onUpdateRoad) {
        const g = simRef.current.geoms.get(dragRef.current.id);
        if (g) {
          const info = distanceToRoad(g, w.x, w.z);
          const usable = Math.max(2, g.length - g.trimFrom - g.trimTo);
          const localD = Math.max(0, Math.min(usable, info.along - g.trimFrom));
          const origStart = dragRef.current.origStartM ?? 0;
          const origEnd = dragRef.current.origEndM ?? usable;
          if (dragRef.current.mode === 'sidewalk_start') {
            const nextStart = Math.round(Math.min(origEnd - 2, localD) * 2) / 2;
            onUpdateRoad(g.road.id, {
              sidewalkStartM: nextStart,
              sidewalkLengthM: Math.max(2, Math.round((origEnd - nextStart) * 2) / 2),
            });
          } else if (dragRef.current.mode === 'sidewalk_end') {
            const nextEnd = Math.round(Math.max(origStart + 2, localD) * 2) / 2;
            onUpdateRoad(g.road.id, {
              sidewalkStartM: origStart,
              sidewalkLengthM: nextEnd >= usable - 0.5 && origStart <= 0.1 ? undefined : Math.max(2, Math.round((nextEnd - origStart) * 2) / 2),
            });
          } else if (dragRef.current.mode === 'bike_start') {
            const nextStart = Math.round(Math.min(origEnd - 2, localD) * 2) / 2;
            onUpdateRoad(g.road.id, {
              bikeLaneStartM: nextStart,
              bikeLaneLengthM: Math.max(2, Math.round((origEnd - nextStart) * 2) / 2),
            });
          } else {
            const nextEnd = Math.round(Math.max(origStart + 2, localD) * 2) / 2;
            onUpdateRoad(g.road.id, {
              bikeLaneStartM: origStart,
              bikeLaneLengthM: nextEnd >= usable - 0.5 && origStart <= 0.1 ? undefined : Math.max(2, Math.round((nextEnd - origStart) * 2) / 2),
            });
          }
        }
      } else if (dragRef.current.mode === 'island_vertex' && dragRef.current.id && dragRef.current.handleIdx !== undefined && onUpdateIsland) {
        const isl = simRef.current.network.islands.find((i) => i.id === dragRef.current.id);
        if (isl) {
          const cos = Math.cos(-isl.rotation);
          const sin = Math.sin(-isl.rotation);
          const lx = (w.x - isl.x) * cos - (w.z - isl.z) * sin;
          const lz = (w.x - isl.x) * sin + (w.z - isl.z) * cos;
          const step = e.shiftKey ? 2 : 10; // Hold Shift for 0.5m snap; default 0.1m precision
          const nextPt = { x: Math.round(lx * step) / step, z: Math.round(lz * step) / step };
          const basePts = dragRef.current.origPts ? dragRef.current.origPts.map((p) => ({ ...p })) : getIslandPolygonPoints(isl);
          if (dragRef.current.handleIdx < basePts.length) {
            basePts[dragRef.current.handleIdx] = nextPt;
            const b = getPolygonBounds(basePts);
            onUpdateIsland(isl.id, {
              points: basePts,
              length: Math.max(1.5, Math.round((b.maxX - b.minX) * 10) / 10),
              width: Math.max(1.0, Math.round((b.maxZ - b.minZ) * 10) / 10),
            });
          }
        }
      } else if (dragRef.current.mode === 'island_length' && dragRef.current.id && onUpdateIsland) {
        const isl = simRef.current.network.islands.find((i) => i.id === dragRef.current.id);
        if (isl) {
          const cos = Math.cos(isl.rotation);
          const sin = Math.sin(isl.rotation);
          const origL = dragRef.current.origW ?? isl.length;
          const origW = dragRef.current.origD ?? isl.width;
          const ox = dragRef.current.origX;
          const oz = dragRef.current.origZ;
          const lx = (w.x - ox) * cos + (w.z - oz) * sin;
          const lz = -(w.x - ox) * sin + (w.z - oz) * cos;
          const sx = dragRef.current.handleSideX ?? 1;
          const sz = dragRef.current.handleSideZ ?? 0;
          // Anchor the opposite edge/corner while dragging this handle
          const patch: Partial<TrafficIsland> = {};
          let dcxLocal = 0;
          let dczLocal = 0;
          if (sx !== 0) {
            const fixedX = -sx * origL * 0.5;
            const rawL = (lx - fixedX) * sx;
            const nextL = Math.max(2, Math.min(35, Math.round(rawL * 2) / 2));
            patch.length = nextL;
            dcxLocal = fixedX + sx * nextL * 0.5;
          }
          if (sz !== 0) {
            const fixedZ = -sz * origW * 0.5;
            const rawW = (lz - fixedZ) * sz;
            const nextW = Math.max(1, Math.min(18, Math.round(rawW * 2) / 2));
            patch.width = nextW;
            dczLocal = fixedZ + sz * nextW * 0.5;
          }
          patch.x = Math.round((ox + dcxLocal * cos - dczLocal * sin) * 2) / 2;
          patch.z = Math.round((oz + dcxLocal * sin + dczLocal * cos) * 2) / 2;
          onUpdateIsland(isl.id, patch);
        }
      } else if (dragRef.current.mode === 'island_width' && dragRef.current.id && onUpdateIsland) {
        const isl = simRef.current.network.islands.find((i) => i.id === dragRef.current.id);
        if (isl) {
          const cos = Math.cos(isl.rotation);
          const sin = Math.sin(isl.rotation);
          const origW = dragRef.current.origD ?? isl.width;
          const ox = dragRef.current.origX;
          const oz = dragRef.current.origZ;
          const lz = -(w.x - ox) * sin + (w.z - oz) * cos;
          const sz = dragRef.current.handleSideZ ?? 1;
          const fixedZ = -sz * origW * 0.5;
          const nextW = Math.max(1, Math.min(18, Math.round(((lz - fixedZ) * sz) * 2) / 2));
          const dczLocal = fixedZ + sz * nextW * 0.5;
          onUpdateIsland(isl.id, {
            width: nextW,
            x: Math.round((ox - dczLocal * sin) * 2) / 2,
            z: Math.round((oz + dczLocal * cos) * 2) / 2,
          });
        }
      } else if (dragRef.current.mode === 'island_rotate' && dragRef.current.id && onUpdateIsland) {
        const isl = simRef.current.network.islands.find((i) => i.id === dragRef.current.id);
        if (isl) {
          let ang = Math.atan2(w.z - isl.z, w.x - isl.x);
          if (e.shiftKey) ang = Math.round(ang / (Math.PI / 12)) * (Math.PI / 12);
          onUpdateIsland(isl.id, { rotation: ang });
        }
      } else if (dragRef.current.mode === 'asset_length' && dragRef.current.id && onUpdateAsset) {
        const a = (simRef.current.network.assets || []).find((x) => x.id === dragRef.current.id);
        if (a) {
          const cos = Math.cos(a.rotation);
          const sin = Math.sin(a.rotation);
          const origL = dragRef.current.origW ?? a.length ?? 16;
          const ox = dragRef.current.origX;
          const oz = dragRef.current.origZ;
          const lx = (w.x - ox) * cos + (w.z - oz) * sin;
          const sx = dragRef.current.handleSideX ?? 1;
          const fixedX = -sx * origL * 0.5;
          const nextL = Math.max(3, Math.min(120, Math.round(((lx - fixedX) * sx) * 2) / 2));
          const dcxLocal = fixedX + sx * nextL * 0.5;
          onUpdateAsset(a.id, {
            length: nextL,
            x: Math.round((ox + dcxLocal * cos) * 2) / 2,
            z: Math.round((oz + dcxLocal * sin) * 2) / 2,
          });
        }
      } else if (dragRef.current.mode === 'asset_width' && dragRef.current.id && onUpdateAsset) {
        const a = (simRef.current.network.assets || []).find((x) => x.id === dragRef.current.id);
        if (a) {
          const cos = Math.cos(a.rotation);
          const sin = Math.sin(a.rotation);
          const origW = dragRef.current.origD ?? a.width ?? 3.4;
          const ox = dragRef.current.origX;
          const oz = dragRef.current.origZ;
          const lz = -(w.x - ox) * sin + (w.z - oz) * cos;
          const sz = dragRef.current.handleSideZ ?? 1;
          const fixedZ = -sz * origW * 0.5;
          const nextW = Math.max(1.8, Math.min(12, Math.round(((lz - fixedZ) * sz) * 2) / 2));
          const dczLocal = fixedZ + sz * nextW * 0.5;
          onUpdateAsset(a.id, {
            width: nextW,
            x: Math.round((ox - dczLocal * sin) * 2) / 2,
            z: Math.round((oz + dczLocal * cos) * 2) / 2,
          });
        }
      } else if (dragRef.current.mode === 'asset_vertex' && dragRef.current.id && dragRef.current.handleIdx !== undefined && onUpdateAsset) {
        const a = (simRef.current.network.assets || []).find((x) => x.id === dragRef.current.id);
        if (a) {
          const cos = Math.cos(-a.rotation);
          const sin = Math.sin(-a.rotation);
          const lx = (w.x - a.x) * cos - (w.z - a.z) * sin;
          const lz = (w.x - a.x) * sin + (w.z - a.z) * cos;
          const step = e.shiftKey ? 2 : 10; // Hold Shift for 0.5m snap; default 0.1m precision
          const nextPt = { x: Math.round(lx * step) / step, z: Math.round(lz * step) / step };
          const basePts = dragRef.current.origPts ? dragRef.current.origPts.map((p) => ({ ...p })) : getBusStopBayPoints(a);
          if (dragRef.current.handleIdx < basePts.length) {
            basePts[dragRef.current.handleIdx] = nextPt;
            const b = getPolygonBounds(basePts);
            onUpdateAsset(a.id, {
              points: basePts,
              length: Math.max(3, Math.round((b.maxX - b.minX) * 10) / 10),
              width: Math.max(1.5, Math.round((b.maxZ - b.minZ) * 10) / 10),
            });
          }
        }
      } else if (dragRef.current.mode === 'asset_rotate' && dragRef.current.id && onUpdateAsset) {
        const a = (simRef.current.network.assets || []).find((x) => x.id === dragRef.current.id);
        if (a) {
          let ang = Math.atan2(w.z - a.z, w.x - a.x);
          if (e.shiftKey) ang = Math.round(ang / (Math.PI / 12)) * (Math.PI / 12);
          onUpdateAsset(a.id, { rotation: ang });
        }
      } else if (dragRef.current.mode === 'prop_scale' && dragRef.current.id && onUpdateProp) {
        const p = (simRef.current.network.envProps || []).find((x) => x.id === dragRef.current.id);
        if (p) {
          const base = p.type === 'bush' ? 1.4 : p.type === 'tree_palm' ? 2.4 : 2.8;
          const dist = Math.hypot(w.x - p.x, w.z - p.z);
          onUpdateProp(p.id, { scale: Math.max(0.4, Math.min(4.0, Math.round((dist / base) * 20) / 20)) });
        }
      } else if (dragRef.current.mode === 'prop_rotate' && dragRef.current.id && onUpdateProp) {
        const p = (simRef.current.network.envProps || []).find((x) => x.id === dragRef.current.id);
        if (p) {
          // Knob sits at local -Z, so add PI/2 so angle tracks pointer smoothly
          let ang = Math.atan2(w.z - p.z, w.x - p.x) + Math.PI * 0.5;
          while (ang > Math.PI) ang -= Math.PI * 2;
          while (ang < -Math.PI) ang += Math.PI * 2;
          if (e.shiftKey) ang = Math.round(ang / (Math.PI / 12)) * (Math.PI / 12);
          onUpdateProp(p.id, { rotation: ang });
        }
      } else if (dragRef.current.mode === 'node_radius' && dragRef.current.id && onUpdateNode) {
        const n = simRef.current.network.nodes.find((nd) => nd.id === dragRef.current.id);
        if (n) {
          const dist = Math.hypot(w.x - n.x, w.z - n.z);
          if (n.controlType === 'roundabout') {
            onUpdateNode(n.id, { roundaboutRadius: Math.max(6, Math.min(30, Math.round(dist * 2) / 2)) });
          } else {
            onUpdateNode(n.id, { cornerRadius: Math.max(3, Math.min(20, Math.round(dist * 2) / 2)) });
          }
        }
      } else if (dragRef.current.mode === 'node_rotate' && dragRef.current.id && onRotateNode && dragRef.current.origAngle !== undefined) {
        let delta = Math.atan2(w.z - dragRef.current.origZ, w.x - dragRef.current.origX) - dragRef.current.origAngle;
        if (e.shiftKey) delta = Math.round(delta / (Math.PI / 12)) * (Math.PI / 12);
        onRotateNode(dragRef.current.id, delta, dragRef.current.origNodeRot);
      } else if (dragRef.current.mode === 'road_rotate' && dragRef.current.id && onRotateRoad && dragRef.current.origAngle !== undefined) {
        let delta = Math.atan2(w.z - dragRef.current.origZ, w.x - dragRef.current.origX) - dragRef.current.origAngle;
        if (e.shiftKey) delta = Math.round(delta / (Math.PI / 12)) * (Math.PI / 12);
        onRotateRoad(dragRef.current.id, delta, dragRef.current.origRoadRot);
      } else if (dragRef.current.mode === 'river_vertex' && dragRef.current.id && dragRef.current.handleIdx !== undefined && onUpdateRiver) {
        const rv = (simRef.current.network.rivers || []).find((r) => r.id === dragRef.current.id);
        if (rv) {
          const nextPts = rv.points.map((pt, i) =>
            i === dragRef.current.handleIdx ? { x: Math.round(w.x * 2) / 2, z: Math.round(w.z * 2) / 2 } : pt,
          );
          onUpdateRiver(rv.id, { points: nextPts });
        }
      } else if (dragRef.current.mode === 'river_width' && dragRef.current.id && onUpdateRiver) {
        const rv = (simRef.current.network.rivers || []).find((r) => r.id === dragRef.current.id);
        if (rv && rv.points.length >= 2) {
          const midIdx = Math.max(0, Math.floor((rv.points.length - 1) * 0.5));
          const a = rv.points[midIdx];
          const b = rv.points[midIdx + 1];
          const mx = (a.x + b.x) * 0.5;
          const mz = (a.z + b.z) * 0.5;
          const dist = Math.hypot(w.x - mx, w.z - mz);
          onUpdateRiver(rv.id, { width: Math.max(3, Math.min(45, Math.round(dist * 2 * 2) / 2)) });
        }
      } else if (dragRef.current.mode === 'river_rotate' && dragRef.current.id && onUpdateRiver && dragRef.current.origPts && dragRef.current.origAngle !== undefined) {
        let delta = Math.atan2(w.z - dragRef.current.origZ, w.x - dragRef.current.origX) - dragRef.current.origAngle;
        if (e.shiftKey) delta = Math.round(delta / (Math.PI / 12)) * (Math.PI / 12);
        const c = Math.cos(delta);
        const s = Math.sin(delta);
        const cx = dragRef.current.origX;
        const cz = dragRef.current.origZ;
        const nextPts = dragRef.current.origPts.map((pt) => ({
          x: Math.round((cx + (pt.x - cx) * c - (pt.z - cz) * s) * 2) / 2,
          z: Math.round((cz + (pt.x - cx) * s + (pt.z - cz) * c) * 2) / 2,
        }));
        onUpdateRiver(dragRef.current.id, { points: nextPts });
      } else if (dragRef.current.mode === 'road_label' && dragRef.current.id && onUpdateRoad) {
        onUpdateRoad(dragRef.current.id, {
          nameOffsetX: Math.round((dragRef.current.origX + dx / camRef.current.zoom) * 2) / 2,
          nameOffsetZ: Math.round((dragRef.current.origZ + dy / camRef.current.zoom) * 2) / 2,
        });
      } else if (
        (dragRef.current.mode === 'connector_from' ||
          dragRef.current.mode === 'connector_to' ||
          dragRef.current.mode === 'connector_splice') &&
        dragRef.current.id &&
        onUpdateConnector
      ) {
        const net = simRef.current.network;
        const geoms = simRef.current.geoms;
        let found: ReturnType<typeof computeNodeConnectors>[number] | null = null;
        for (const nd of net.nodes) {
          const hitC = computeNodeConnectors(nd, geoms, net.handedness, net.connectorOverrides).find(
            (x) => x.id === dragRef.current.id,
          );
          if (hitC) { found = hitC; break; }
        }
        if (found) {
          const baseOv: ConnectorOverride = {
            id: found.id,
            nodeId: found.nodeId,
            fromRoadId: found.fromRoadId,
            fromDir: found.fromDir,
            fromLane: found.fromLane,
            toRoadId: found.toRoadId,
            toDir: found.toDir,
            toLane: found.toLane,
            extendFromM: found.extendFromM,
            extendToM: found.extendToM,
            splicePoints: found.splicePoints.map((pt) => ({ ...pt })),
            disabled: found.disabled,
            deleted: found.deleted,
          };
          if (dragRef.current.mode === 'connector_splice' && dragRef.current.spliceIndex !== undefined) {
            baseOv.splicePoints![dragRef.current.spliceIndex] = {
              x: Math.round(w.x * 4) / 4,
              z: Math.round(w.z * 4) / 4,
            };
            onUpdateConnector(baseOv);
          } else if (dragRef.current.mode === 'connector_from') {
            const g = geoms.get(found.fromRoadId);
            if (g) {
              const info = distanceToRoad(g, w.x, w.z);
              const alongUsable =
                found.fromDir === 'forward'
                  ? info.along - g.trimFrom
                  : g.length - g.trimTo - info.along;
              const ext = Math.round(Math.max(-6, Math.min(g.usableLength - 1, found.sInBase - alongUsable)) * 2) / 2;
              const inLanes = found.fromDir === 'forward' ? g.road.lanesForward : g.road.lanesBackward;
              let bestLane = found.fromLane;
              let bestD = Infinity;
              const sSnap = Math.max(0.2, Math.min(g.usableLength, found.sInBase - ext));
              for (let l = 0; l < inLanes; l++) {
                const lp = roadLaneToWorld(g, found.fromDir, l, sSnap);
                const d = Math.hypot(w.x - lp.x, w.z - lp.z);
                if (d < bestD) { bestD = d; bestLane = l; }
              }
              baseOv.fromLane = bestLane;
              baseOv.extendFromM = ext;
              onUpdateConnector(baseOv);
            }
          } else if (dragRef.current.mode === 'connector_to') {
            const g = geoms.get(found.toRoadId);
            if (g) {
              const info = distanceToRoad(g, w.x, w.z);
              const alongUsable =
                found.toDir === 'forward'
                  ? info.along - g.trimFrom
                  : g.length - g.trimTo - info.along;
              const ext = Math.round(Math.max(0, Math.min(g.usableLength - 1, alongUsable)) * 2) / 2;
              const outLanes = found.toDir === 'forward' ? g.road.lanesForward : g.road.lanesBackward;
              let bestLane = found.toLane;
              let bestD = Infinity;
              const sSnap = Math.max(0, Math.min(g.usableLength - 0.2, ext));
              for (let l = 0; l < outLanes; l++) {
                const lp = roadLaneToWorld(g, found.toDir, l, sSnap);
                const d = Math.hypot(w.x - lp.x, w.z - lp.z);
                if (d < bestD) { bestD = d; bestLane = l; }
              }
              baseOv.toLane = bestLane;
              baseOv.extendToM = ext;
              onUpdateConnector(baseOv);
            }
          }
        }
      }
      return;
    }

    const errId = showErrors ? findErrorHit(w.x, w.z) : null;
    setHoverErrorId(errId);
    const hit = findHit(w.x, w.z);
    setHoverRoadId(hit?.kind === 'road' ? hit.id : null);
    setHoverNodeId(hit?.kind === 'node' ? hit.id : null);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const wasNodeDrag = dragRef.current.active && dragRef.current.mode === 'node';
    dragRef.current.active = false;
    const skipAuto = e.ctrlKey || e.metaKey;
    if (wasNodeDrag && !skipAuto && onAutoSplitIntersections && simRef.current.network.autoIntersect !== false) {
      onAutoSplitIntersections();
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const before = screenToWorld(e.clientX, e.clientY);
    const factor = e.deltaY < 0 ? 1.14 : 0.87;
    const nextZoom = Math.max(0.02, Math.min(26, camRef.current.zoom * factor));
    camRef.current.zoom = nextZoom;
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    camRef.current.x = before.x - (sx - rect.width / 2) / nextZoom;
    camRef.current.z = before.z - (sy - rect.height / 2) / nextZoom;
  };

  const fitView = () => {
    const net = simRef.current.network;
    const props = net.envProps || [];
    if ((!net.nodes.length && !props.length) || !containerRef.current) return;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const n of net.nodes) {
      minX = Math.min(minX, n.x);
      maxX = Math.max(maxX, n.x);
      minZ = Math.min(minZ, n.z);
      maxZ = Math.max(maxZ, n.z);
    }
    for (const p of props) {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minZ = Math.min(minZ, p.z);
      maxZ = Math.max(maxZ, p.z);
    }
    const spanX = Math.max(60, maxX - minX + 40);
    const spanZ = Math.max(50, maxZ - minZ + 40);
    camRef.current = {
      x: (minX + maxX) * 0.5,
      z: (minZ + maxZ) * 0.5,
      zoom: Math.max(0.04, Math.min(10, Math.min(containerRef.current.clientWidth / spanX, containerRef.current.clientHeight / spanZ) * 0.9)),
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
            {roadDraftFromId
              ? `${roadDraftSplicePoints.length} pt(s) · Click bend · Right-click finish`
              : 'Click start · Click bends · Right-click finish'}
          </span>
          <span className="text-slate-300">|</span>
          <span
            className={`text-[11px] font-semibold ${
              ctrlHeld ? 'text-amber-700' : 'text-slate-500'
            }`}
          >
            {ctrlHeld ? 'Ctrl held: Manual mode (no auto-intersection)' : 'Hold Ctrl to skip auto-intersection'}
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
        const medianRoad = ctxMenu.target.kind === 'median' ? net.roads.find((r) => r.id === ctxMenu.target.id) : null;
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
            {medianRoad && (
              <>
                <div className="border-b border-slate-100 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Median: {medianRoad.name}
                </div>
                <div className="px-3 py-1">
                  <div className="mb-1 text-[9px] font-semibold uppercase text-slate-400">Median Type</div>
                  <div className="grid grid-cols-2 gap-1">
                    {([['painted', 'Painted'], ['twltl', 'TWLTL'], ['raised', 'Raised'], ['landscaped', 'Landscaped']] as [MedianType, string][]).map(([mt, lbl]) => (
                      <button
                        key={mt}
                        onClick={() => {
                          onUpdateRoad?.(medianRoad.id, {
                            medianType: mt,
                            medianWidth: Math.max(mt === 'painted' ? 0.6 : 1.8, medianRoad.medianWidth || 2.0),
                          });
                          close();
                        }}
                        className={`rounded border py-0.5 text-[10px] font-medium ${
                          medianRoad.medianType === mt ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center justify-between border-t border-slate-100 px-3 py-1.5 text-[10px]">
                  <span className="text-slate-600">Width: <b>{medianRoad.medianWidth.toFixed(1)}m</b></span>
                  <div className="flex gap-1">
                    <button
                      onClick={() => onUpdateRoad?.(medianRoad.id, { medianWidth: Math.max(0.4, Math.round((medianRoad.medianWidth - 0.5) * 10) / 10) })}
                      className="rounded border border-slate-200 px-1.5 py-0.5 hover:bg-slate-100"
                    >
                      −0.5
                    </button>
                    <button
                      onClick={() => onUpdateRoad?.(medianRoad.id, { medianWidth: Math.min(15.0, Math.round((medianRoad.medianWidth + 0.5) * 10) / 10) })}
                      className="rounded border border-slate-200 px-1.5 py-0.5 hover:bg-slate-100"
                    >
                      +0.5
                    </button>
                  </div>
                </div>
                <button
                  onClick={() => {
                    const g = simRef.current.geoms.get(medianRoad.id);
                    if (g) {
                      const info = distanceToRoad(g, ctxMenu.wx, ctxMenu.wz);
                      const startD = g.trimFrom + 1.0;
                      const endD = Math.max(startD + 1, g.length - g.trimTo - 1.0);
                      const t = Math.round(Math.max(0.03, Math.min(0.97, (info.along - startD) / (endD - startD))) * 100) / 100;
                      const baseProf = (medianRoad.medianProfile && medianRoad.medianProfile.length > 0)
                        ? medianRoad.medianProfile.map((p) => ({ ...p }))
                        : [0.03, 0.25, 0.5, 0.75, 0.97].map((st) => ({ t: st, leftHalf: g.medianHalf, rightHalf: g.medianHalf }));
                      if (!baseProf.some((p) => Math.abs(p.t - t) < 0.025)) {
                        baseProf.push({
                          t,
                          leftHalf: getMedianHalfAtT(g, t, -1),
                          rightHalf: getMedianHalfAtT(g, t, 1),
                        });
                        baseProf.sort((a, b) => a.t - b.t);
                      }
                      onUpdateRoad?.(medianRoad.id, {
                        medianHandleTs: Array.from(new Set([...(medianRoad.medianHandleTs || []), t])).sort((a, b) => a - b),
                        medianProfile: baseProf,
                      });
                    }
                    close();
                  }}
                  className="block w-full border-t border-slate-100 px-3 py-1.5 text-left font-medium text-sky-700 hover:bg-sky-50"
                >
                  Add Resize Handle Here
                </button>
                {(() => {
                  const g = simRef.current.geoms.get(medianRoad.id);
                  if (!g) return null;
                  const info = distanceToRoad(g, ctxMenu.wx, ctxMenu.wz);
                  const startD = g.trimFrom + 1.0;
                  const endD = Math.max(startD + 1, g.length - g.trimTo - 1.0);
                  const tHit = (info.along - startD) / (endD - startD);
                  const customTs = (medianRoad.medianHandleTs || []).filter((ct) => Math.abs(ct - tHit) < 0.06);
                  const profHit = (medianRoad.medianProfile || []).find(
                    (p) => p.t > 0.02 && p.t < 0.98 && ![0.03, 0.25, 0.5, 0.75, 0.97].some((d) => Math.abs(p.t - d) < 0.02) && Math.abs(p.t - tHit) < 0.06,
                  );
                  if (customTs.length === 0 && !profHit) return null;
                  return (
                    <button
                      onClick={() => {
                        const rmT = profHit ? profHit.t : customTs[0];
                        onUpdateRoad?.(medianRoad.id, {
                          medianHandleTs: (medianRoad.medianHandleTs || []).filter((ct) => Math.abs(ct - rmT) >= 0.03),
                          medianProfile: medianRoad.medianProfile?.filter((p) => Math.abs(p.t - rmT) >= 0.03),
                        });
                        close();
                      }}
                      className="block w-full border-t border-slate-100 px-3 py-1.5 text-left text-amber-700 hover:bg-amber-50"
                    >
                      Remove Nearby Handle
                    </button>
                  );
                })()}
                {medianRoad.medianProfile && medianRoad.medianProfile.length > 0 && (
                  <button
                    onClick={() => {
                      onUpdateRoad?.(medianRoad.id, { medianProfile: undefined, medianHandleTs: undefined });
                      close();
                    }}
                    className="block w-full border-t border-slate-100 px-3 py-1.5 text-left text-amber-700 hover:bg-amber-50"
                  >
                    Reset Median Taper
                  </button>
                )}
                <button
                  onClick={() => { onDeleteTarget?.(ctxMenu.target); close(); }}
                  className="block w-full border-t border-slate-100 px-3 py-1.5 text-left font-semibold text-rose-600 hover:bg-rose-50"
                >
                  Remove Median
                </button>
              </>
            )}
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
                {onAddSlipLane && (
                  <button
                    onClick={() => { onAddSlipLane(road.id); close(); }}
                    className="block w-full border-t border-slate-100 px-3 py-1.5 text-left font-medium text-emerald-700 hover:bg-emerald-50"
                  >
                    Add Slip Lane (+ Auto Island)
                  </button>
                )}
                <button
                  onClick={() => {
                    onUpdateRoad?.(road.id, { pedestrianRamps: road.pedestrianRamps === false });
                    close();
                  }}
                  className="block w-full border-t border-slate-100 px-3 py-1.5 text-left hover:bg-slate-100"
                >
                  {road.pedestrianRamps === false ? 'Add Crossing Ramps' : 'Remove Crossing Ramps'}
                </button>
                <div className="border-t border-slate-100 px-3 py-1">
                  <div className="mb-1 text-[9px] font-semibold uppercase text-slate-400">Lane Divider</div>
                  <select
                    value={road.laneDividerStyle ?? 'broken'}
                    onChange={(e) => {
                      onUpdateRoad?.(road.id, {
                        laneDividerStyle: e.target.value as RoadSegment['laneDividerStyle'],
                      });
                      close();
                    }}
                    className="w-full rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px]"
                  >
                    <option value="broken">Broken Line</option>
                    <option value="solid">Single Solid</option>
                    <option value="double_solid">Double Solid</option>
                    <option value="double_mixed_left">Solid Left / Broken Right</option>
                    <option value="double_mixed_right">Broken Left / Solid Right</option>
                  </select>
                </div>
                {onOpenCrossSection && (
                  <button
                    onClick={() => { onOpenCrossSection(road.id); close(); }}
                    className="block w-full border-t border-slate-100 px-3 py-1.5 text-left font-medium text-sky-700 hover:bg-sky-50"
                  >
                    View Road Cross-Section
                  </button>
                )}
                {onRotateRoad && (
                  <div className="border-t border-slate-100 px-3 py-1.5">
                    <div className="mb-1 text-[9px] font-semibold uppercase text-slate-400">Rotate Road</div>
                    <div className="grid grid-cols-3 gap-1">
                      {[-15, 15, 90].map((deg) => (
                        <button
                          key={deg}
                          onClick={() => onRotateRoad(road.id, (deg * Math.PI) / 180)}
                          className="rounded border border-slate-200 py-0.5 text-[10px] font-medium hover:bg-slate-50"
                        >
                          {deg > 0 ? `+${deg}°` : `${deg}°`}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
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
                {onRestoreNodeConnectors && (net.connectorOverrides || []).some((o) => o.nodeId === node.id) && (
                  <button
                    onClick={() => {
                      onRestoreNodeConnectors(node.id);
                      close();
                    }}
                    className="block w-full border-t border-slate-100 px-3 py-1.5 text-left font-medium text-sky-700 hover:bg-sky-50"
                  >
                    Restore / Reset Connectors
                  </button>
                )}
                {(node.controlType === 'yield' || node.controlType === 'twsc' || node.controlType === 'awsc') && (
                  <div className="border-t border-slate-100 px-3 py-1.5">
                    <div className="mb-1 text-[9px] font-semibold uppercase text-slate-400">Approach Priorities</div>
                    <div className="space-y-1">
                      {net.roads
                        .filter((r) => r.fromNodeId === node.id || r.toNodeId === node.id)
                        .map((r) => (
                          <div key={r.id} className="flex items-center justify-between gap-1 text-[10px]">
                            <span className="truncate text-slate-700">{r.name}</span>
                            <select
                              value={node.legPriorities?.[r.id] ?? (node.controlType === 'awsc' ? 'stop' : 'yield')}
                              onChange={(e) =>
                                onUpdateNode?.(node.id, {
                                  legPriorities: {
                                    ...(node.legPriorities || {}),
                                    [r.id]: e.target.value as ApproachPriority,
                                  },
                                })
                              }
                              className="rounded border border-slate-200 bg-white px-1 py-0.5 text-[9.5px]"
                            >
                              <option value="major">Major</option>
                              <option value="free">Free</option>
                              <option value="yield">Yield</option>
                              <option value="stop">Stop</option>
                              <option value="minor">Minor</option>
                            </select>
                          </div>
                        ))}
                    </div>
                  </div>
                )}
                {onRotateNode && (
                  <div className="border-t border-slate-100 px-3 py-1.5">
                    <div className="mb-1 text-[9px] font-semibold uppercase text-slate-400">Rotate Intersection</div>
                    <div className="grid grid-cols-3 gap-1">
                      {[-15, 15, 90].map((deg) => (
                        <button
                          key={deg}
                          onClick={() => onRotateNode(node.id, (deg * Math.PI) / 180)}
                          className="rounded border border-slate-200 py-0.5 text-[10px] font-medium hover:bg-slate-50"
                        >
                          {deg > 0 ? `+${deg}°` : `${deg}°`}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <button
                  onClick={() => { onDeleteTarget?.(ctxMenu.target); close(); }}
                  className="block w-full border-t border-slate-100 px-3 py-1.5 text-left font-semibold text-rose-600 hover:bg-rose-50"
                >
                  Delete Intersection
                </button>
              </>
            )}

            {!road && !medianRoad && !node && (() => {
              const t = ctxMenu.target;
              const assetObj = t.kind === 'asset' ? (net.assets || []).find((a) => a.id === t.id) : null;
              const rotateBy = (deg: number) => {
                const rad = (deg * Math.PI) / 180;
                if (t.kind === 'island') {
                  const isl = net.islands.find((i) => i.id === t.id);
                  if (isl) onUpdateIsland?.(isl.id, { rotation: isl.rotation + rad });
                } else if (t.kind === 'asset' && assetObj) {
                  onUpdateAsset?.(assetObj.id, { rotation: assetObj.rotation + rad });
                } else if (t.kind === 'prop') {
                  const p = (net.envProps || []).find((x) => x.id === t.id);
                  if (p) onUpdateProp?.(p.id, { rotation: p.rotation + rad });
                } else if (t.kind === 'river') {
                  const rv = (net.rivers || []).find((r) => r.id === t.id);
                  if (rv && rv.points.length >= 2) {
                    const cx = rv.points.reduce((s, p) => s + p.x, 0) / rv.points.length;
                    const cz = rv.points.reduce((s, p) => s + p.z, 0) / rv.points.length;
                    const c = Math.cos(rad);
                    const s = Math.sin(rad);
                    onUpdateRiver?.(rv.id, {
                      points: rv.points.map((pt) => ({
                        x: Math.round((cx + (pt.x - cx) * c - (pt.z - cz) * s) * 2) / 2,
                        z: Math.round((cz + (pt.x - cx) * s + (pt.z - cz) * c) * 2) / 2,
                      })),
                    });
                  }
                }
              };
              return (
                <>
                  <div className="border-b border-slate-100 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    {assetObj ? assetObj.type.replace(/_/g, ' ') : t.kind}
                  </div>
                  {(t.kind === 'island' || t.kind === 'asset' || t.kind === 'prop' || t.kind === 'river') && (
                    <div className="border-b border-slate-100 px-3 py-1.5">
                      <div className="mb-1 text-[9px] font-semibold uppercase text-slate-400">Rotate</div>
                      <div className="grid grid-cols-3 gap-1">
                        {[-15, 15, 90].map((deg) => (
                          <button
                            key={deg}
                            onClick={() => rotateBy(deg)}
                            className="rounded border border-slate-200 py-0.5 text-[10px] font-medium hover:bg-slate-50"
                          >
                            {deg > 0 ? `+${deg}°` : `${deg}°`}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  {t.kind === 'connector' && (() => {
                    const ovs = net.connectorOverrides;
                    let conn: ReturnType<typeof computeNodeConnectors>[number] | null = null;
                    for (const nd of net.nodes) {
                      const hitC = computeNodeConnectors(nd, simRef.current.geoms, net.handedness, ovs).find(
                        (x) => x.id === t.id,
                      );
                      if (hitC) { conn = hitC; break; }
                    }
                    if (!conn) return null;
                    const makeOv = (patch: Partial<ConnectorOverride>): ConnectorOverride => ({
                      id: conn!.id,
                      nodeId: conn!.nodeId,
                      fromRoadId: conn!.fromRoadId,
                      fromDir: conn!.fromDir,
                      fromLane: conn!.fromLane,
                      toRoadId: conn!.toRoadId,
                      toDir: conn!.toDir,
                      toLane: conn!.toLane,
                      extendFromM: conn!.extendFromM,
                      extendToM: conn!.extendToM,
                      splicePoints: conn!.splicePoints.map((pt) => ({ ...pt })),
                      disabled: conn!.disabled,
                      deleted: conn!.deleted,
                      ...patch,
                    });
                    return (
                      <>
                        <div className="border-b border-slate-100 px-3 py-1 text-[10px] text-slate-500">
                          L{conn.fromLane + 1} → L{conn.toLane + 1} ({conn.turn})
                        </div>
                        <button
                          onClick={() => {
                            const nextSplices = [
                              ...conn!.splicePoints,
                              { x: Math.round(ctxMenu.wx * 2) / 2, z: Math.round(ctxMenu.wz * 2) / 2 },
                            ];
                            onUpdateConnector?.(makeOv({ splicePoints: nextSplices }));
                            close();
                          }}
                          className="block w-full border-b border-slate-100 px-3 py-1.5 text-left font-medium text-sky-700 hover:bg-sky-50"
                        >
                          Add Splice Point Here
                        </button>
                        <button
                          onClick={() => {
                            onUpdateConnector?.(makeOv({ disabled: !conn!.disabled }));
                            close();
                          }}
                          className="block w-full border-b border-slate-100 px-3 py-1.5 text-left text-amber-700 hover:bg-amber-50"
                        >
                          {conn.disabled ? 'Enable Connector' : 'Disable Connector'}
                        </button>
                        {onResetConnector && (
                          <button
                            onClick={() => {
                              onResetConnector(conn!.id);
                              close();
                            }}
                            className="block w-full border-b border-slate-100 px-3 py-1.5 text-left text-slate-700 hover:bg-slate-50"
                          >
                            Reset Connector to Auto
                          </button>
                        )}
                      </>
                    );
                  })()}
                  {t.kind === 'island' && (() => {
                    const isl = net.islands.find((i) => i.id === t.id);
                    if (!isl) return null;
                    return (
                      <>
                        <button
                          onClick={() => {
                            const cos = Math.cos(-isl.rotation);
                            const sin = Math.sin(-isl.rotation);
                            const lx = (ctxMenu.wx - isl.x) * cos - (ctxMenu.wz - isl.z) * sin;
                            const lz = (ctxMenu.wx - isl.x) * sin + (ctxMenu.wz - isl.z) * cos;
                            const res = insertPolygonVertexNearestEdge(getIslandPolygonPoints(isl), lx, lz);
                            const b = getPolygonBounds(res.points);
                            onUpdateIsland?.(isl.id, {
                              points: res.points,
                              length: Math.max(1.5, Math.round((b.maxX - b.minX) * 10) / 10),
                              width: Math.max(1.0, Math.round((b.maxZ - b.minZ) * 10) / 10),
                            });
                            close();
                          }}
                          className="block w-full border-b border-slate-100 px-3 py-1.5 text-left font-medium text-sky-700 hover:bg-sky-50"
                        >
                          Add Edge Handle Here
                        </button>
                        <button
                          onClick={() => {
                            onUpdateIsland?.(isl.id, { channelizedStyle: isl.channelizedStyle === false });
                            close();
                          }}
                          className="block w-full border-b border-slate-100 px-3 py-1.5 text-left text-emerald-700 hover:bg-emerald-50"
                        >
                          {isl.channelizedStyle === false ? 'Enable Channelized Green Style' : 'Use Standard Concrete Style'}
                        </button>
                        {isl.points && isl.points.length >= 3 && (
                          <button
                            onClick={() => {
                              onUpdateIsland?.(isl.id, { points: undefined });
                              close();
                            }}
                            className="block w-full border-b border-slate-100 px-3 py-1.5 text-left text-amber-700 hover:bg-amber-50"
                          >
                            Reset Island Shape
                          </button>
                        )}
                      </>
                    );
                  })()}
                  {assetObj?.type === 'bus_stop' && (
                    <>
                      <button
                        onClick={() => {
                          const cos = Math.cos(-assetObj.rotation);
                          const sin = Math.sin(-assetObj.rotation);
                          const lx = (ctxMenu.wx - assetObj.x) * cos - (ctxMenu.wz - assetObj.z) * sin;
                          const lz = (ctxMenu.wx - assetObj.x) * sin + (ctxMenu.wz - assetObj.z) * cos;
                          const res = insertPolygonVertexNearestEdge(getBusStopBayPoints(assetObj), lx, lz);
                          const b = getPolygonBounds(res.points);
                          onUpdateAsset?.(assetObj.id, {
                            points: res.points,
                            length: Math.max(3, Math.round((b.maxX - b.minX) * 10) / 10),
                            width: Math.max(1.5, Math.round((b.maxZ - b.minZ) * 10) / 10),
                          });
                          close();
                        }}
                        className="block w-full border-b border-slate-100 px-3 py-1.5 text-left font-medium text-sky-700 hover:bg-sky-50"
                      >
                        Add Vertex Here
                      </button>
                      {assetObj.points && assetObj.points.length >= 3 && (
                        <button
                          onClick={() => {
                            onUpdateAsset?.(assetObj.id, { points: undefined });
                            close();
                          }}
                          className="block w-full border-b border-slate-100 px-3 py-1.5 text-left text-amber-700 hover:bg-amber-50"
                        >
                          Reset Taper Shape
                        </button>
                      )}
                      <button
                        onClick={() => {
                          onUpdateAsset?.(assetObj.id, {
                            busStopActive: assetObj.busStopActive === false,
                          });
                          close();
                        }}
                        className="block w-full border-b border-slate-100 px-3 py-1.5 text-left text-slate-700 hover:bg-slate-50"
                      >
                        {assetObj.busStopActive === false ? 'Enable Bus Stop (Direct Agents)' : 'Pause Bus Stop'}
                      </button>
                      <button
                        onClick={() => {
                          const snap = snapBusStopToRoad(
                            assetObj.x,
                            assetObj.z,
                            simRef.current.geoms,
                            assetObj.width ?? 3.4,
                            assetObj.length ?? 16,
                            60,
                          );
                          if (snap.snapped) {
                            onUpdateAsset?.(assetObj.id, {
                              x: snap.x,
                              z: snap.z,
                              rotation: snap.rotation,
                              roadId: snap.roadId,
                            });
                          }
                          close();
                        }}
                        className="block w-full border-b border-slate-100 px-3 py-1.5 text-left font-medium text-emerald-700 hover:bg-emerald-50"
                      >
                        Snap to Nearest Road Edge
                      </button>
                      <button
                        onClick={() => {
                          onUpdateAsset?.(assetObj.id, { rotation: assetObj.rotation + Math.PI });
                          close();
                        }}
                        className="block w-full border-b border-slate-100 px-3 py-1.5 text-left hover:bg-slate-100"
                      >
                        Flip Orientation (180°)
                      </button>
                    </>
                  )}
                  <button
                    onClick={() => { onDeleteTarget?.(t); close(); }}
                    className="block w-full px-3 py-1.5 text-left font-semibold text-rose-600 hover:bg-rose-50"
                  >
                    Delete Selected Object
                  </button>
                </>
              );
            })()}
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
          onClick={() => (camRef.current.zoom = Math.max(0.02, camRef.current.zoom * 0.72))}
          title="Zoom Out (to globe scale)"
          className="flex h-7 w-7 items-center justify-center rounded text-slate-700 hover:bg-slate-100"
        >
          <ZoomOut className="h-3.5 w-3.5" />
        </button>
        <button
          onClick={fitView}
          title="Zoom to Project"
          className="flex h-7 items-center gap-1 rounded px-2 text-[10px] font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
        >
          <Maximize2 className="h-3.5 w-3.5" />
          <span>Zoom to Project</span>
        </button>
      </div>
    </div>
  );
};
