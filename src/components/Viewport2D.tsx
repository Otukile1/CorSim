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
  getBusBayShapePoints,
  getRoadLocalPointWorld,
  getRoadOuterEdgeDistance,
  getRoadsideFacilityBands,
  getRoadsideFacilityRange,
  getSlipLanePoints,
  getTrafficIslandShapePoints,
  sampleRoadAt,
  snapBusStopToRoad,
} from '../engine/geometry';
import { getPropDimensions, isBuildingType, isResizablePropType } from '../engine/propShapes';
import { snapWorldPoint } from '../engine/analysis';
import { TrafficSimulation } from '../engine/simulation';
import {
  ApproachPriority,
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
    suppressAutoIntersect?: boolean,
  ) => void;
  onAddIsland: (x: number, z: number) => void;
  onAddSlipLane?: (roadId: string) => void;
  onOpenCrossSection?: (roadId: string) => void;
  onCycleMedian: (roadId: string) => void;
  onMoveNode: (nodeId: string, x: number, z: number) => void;
  onMoveRoad?: (roadId: string, dx: number, dz: number) => void;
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
  onAddIsland,
  onAddSlipLane,
  onOpenCrossSection,
  onCycleMedian,
  onMoveNode,
  onMoveRoad,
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

  const [showGrid, setShowGrid] = useState(false);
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
      | 'island_rotate'
      | 'splice'
      | 'asset'
      | 'asset_length'
      | 'asset_width'
      | 'asset_rotate'
      | 'prop'
      | 'prop_resize'
      | 'prop_vertex'
      | 'prop_scale'
      | 'prop_rotate'
      | 'road_label'
      | 'road_rotate'
      | 'median_width'
      | 'road_lane_width'
      | 'road_bike_width'
      | 'road_sidewalk_width'
      | 'road_bike_start'
      | 'road_bike_end'
      | 'road_sidewalk_start'
      | 'road_sidewalk_end'
      | 'slip_pt'
      | 'river_vertex'
      | 'river_width'
      | 'river_rotate'
      | 'stopline'
      | 'multi'
      | 'road'
      | 'road_draw'
      | 'connector_pt'
      | 'island_pt'
      | 'median_pt'
      | 'asset_pt';
    id?: string;
    spliceIndex?: number;
    handleIdx?: number;
    facilitySide?: 1 | -1;
    stopEnd?: 'from' | 'to';
    startX: number;
    startY: number;
    lastWx: number;
    lastWz: number;
    origX: number;
    origZ: number;
    origW?: number;
    origD?: number;
    didDrag?: boolean;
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

  // Clear draft when changing away from road tool
  useEffect(() => {
    if (activeTool !== 'road') {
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
      | 'road_bike_start'
      | 'road_bike_end'
      | 'road_sidewalk_start'
      | 'road_sidewalk_end'
      | 'slip_pt'
      | 'road_rotate'
      | 'island_length'
      | 'island_width'
      | 'island_rotate'
      | 'asset_length'
      | 'asset_width'
      | 'asset_rotate'
      | 'prop_scale'
      | 'prop_rotate'
      | 'node_radius'
      | 'node_rotate'
      | 'river_vertex'
      | 'river_width'
      | 'river_rotate'
      | 'connector_pt'
      | 'island_pt'
      | 'median_pt'
      | 'asset_pt';
    id: string;
    index?: number;
    side?: 1 | -1;
  } | null => {
    const sim = simRef.current;
    const px = 1 / Math.max(0.05, camRef.current.zoom);
    const hitR = Math.max(1.6, 10 / camRef.current.zoom);

    // Connector start/mid/end handles (when connectors are visible)
    if (showConnectors && onUpdateNode) {
      for (const n of sim.network.nodes) {
        if (n.showConnectors === false) continue;
        const conns = computeNodeConnectors(n, sim.geoms, sim.network.handedness);
        for (const c of conns) {
          const mid = { x: (c.p0.x + 3 * c.p1.x + 3 * c.p2.x + c.p3.x) / 8, z: (c.p0.z + 3 * c.p1.z + 3 * c.p2.z + c.p3.z) / 8 };
          if (Math.hypot(wx - c.p0.x, wz - c.p0.z) <= hitR) return { mode: 'connector_pt', id: `${n.id}|${c.id}|p0` };
          if (Math.hypot(wx - c.p3.x, wz - c.p3.z) <= hitR) return { mode: 'connector_pt', id: `${n.id}|${c.id}|p3` };
          if (Math.hypot(wx - mid.x, wz - mid.z) <= hitR) return { mode: 'connector_pt', id: `${n.id}|${c.id}|mid` };
        }
      }
    }

    if (!selection) return null;

    // Median & Road width + rotation handles
    if ((selection.kind === 'median' || selection.kind === 'road') && onUpdateRoad) {
      const g = sim.geoms.get(selection.id);
      if (g) {
        const startD = g.trimFrom + 1.0;
        const endD = g.length - g.trimTo - 1.0;
        if (endD > startD) {
          const mid = sampleRoadAt(g, (startD + endD) * 0.5);
          // 0. Custom median polygon/width handles
          if (g.road.medianPoints && g.road.medianPoints.length > 0) {
            for (let i = 0; i < g.road.medianPoints.length; i++) {
              const mp = g.road.medianPoints[i];
              const sp = sampleRoadAt(g, mp.x);
              for (const sgn of [-1, 1]) {
                const hx = sp.x + sp.rx * mp.z * sgn;
                const hz = sp.z + sp.rz * mp.z * sgn;
                if (Math.hypot(wx - hx, wz - hz) <= hitR) {
                  return { mode: 'median_pt', id: g.road.id, index: i };
                }
              }
            }
          }
          // 1. Median width handle
          if (selection.kind === 'median' || g.road.medianType !== 'none') {
            const mOff = Math.max(0.55, g.medianHalf);
            for (const sgn of [-1, 1]) {
              const hx = mid.x + mid.rx * mOff * sgn;
              const hz = mid.z + mid.rz * mOff * sgn;
              if (Math.hypot(wx - hx, wz - hz) <= hitR) {
                return { mode: 'median_width', id: g.road.id };
              }
            }
          }
          if (selection.kind === 'road') {
            if (g.road.slipLaneSide && g.road.slipLaneSide !== 'none') {
              const slipSides: (1 | -1)[] =
                g.road.slipLaneSide === 'both'
                  ? [-1, 1]
                  : [g.road.slipLaneSide === 'right' ? 1 : -1];
              for (const side of slipSides) {
                const points = getSlipLanePoints(g);
                for (let index = 0; index < points.length; index++) {
                  const p = getRoadLocalPointWorld(g, points[index], side);
                  if (Math.hypot(wx - p.x, wz - p.z) <= hitR) {
                    return { mode: 'slip_pt', id: g.road.id, index, side };
                  }
                }
              }
            }
            // Road rotation knob extending past outer edge on +1 normal
            if (onRotateRoad) {
              const maxFacility = Math.max(
                getRoadOuterEdgeDistance(g, 1),
                ...getRoadsideFacilityBands(g, 1).map((band) => band.outer),
              );
              const stemTip = maxFacility + Math.max(3.2, px * 15);
              if (Math.hypot(wx - (mid.x + mid.rx * stemTip), wz - (mid.z + mid.rz * stemTip)) <= hitR) {
                return { mode: 'road_rotate', id: g.road.id };
              }
            }
            for (const sgn of [-1, 1] as const) {
              const outer = getRoadOuterEdgeDistance(g, sgn);
              if (Math.hypot(wx - (mid.x + mid.rx * outer * sgn), wz - (mid.z + mid.rz * outer * sgn)) <= hitR) {
                return { mode: 'road_lane_width', id: g.road.id };
              }
              for (const band of getRoadsideFacilityBands(g, sgn)) {
                if (band.facility !== 'bike' && band.facility !== 'sidewalk') continue;
                const facility = band.facility;
                const range = getRoadsideFacilityRange(g, facility);
                const lateral = (band.inner + band.outer) * 0.5 * sgn;
                if (range.endD > range.startD + 0.1) {
                  for (const [distance, endpoint] of [[range.startD, 'start'], [range.endD, 'end']] as const) {
                    const p = sampleRoadAt(g, distance);
                    if (Math.hypot(wx - (p.x + p.rx * lateral), wz - (p.z + p.rz * lateral)) <= hitR) {
                      return {
                        mode: facility === 'bike'
                          ? endpoint === 'start' ? 'road_bike_start' : 'road_bike_end'
                          : endpoint === 'start' ? 'road_sidewalk_start' : 'road_sidewalk_end',
                        id: g.road.id,
                        side: sgn,
                      };
                    }
                  }
                }
                const hx = mid.x + mid.rx * band.outer * sgn;
                const hz = mid.z + mid.rz * band.outer * sgn;
                if (Math.hypot(wx - hx, wz - hz) <= hitR) {
                  return {
                    mode: facility === 'bike' ? 'road_bike_width' : 'road_sidewalk_width',
                    id: g.road.id,
                    side: sgn,
                  };
                }
              }
            }
          }
        }
      }
    }

    // Island length / width / rotation handles
    if (selection.kind === 'island' && onUpdateIsland) {
      const isl = sim.network.islands.find((i) => i.id === selection.id);
      if (isl) {
        const cos = Math.cos(-isl.rotation);
        const sin = Math.sin(-isl.rotation);
        const lx = (wx - isl.x) * cos - (wz - isl.z) * sin;
        const lz = (wx - isl.x) * sin + (wz - isl.z) * cos;
        const hl = isl.length * 0.5;
        const hw = isl.width * 0.5;
        const editPoints = isl.points && isl.points.length >= 3 ? isl.points : getTrafficIslandShapePoints(isl);
        for (let i = 0; i < editPoints.length; i++) {
            if (Math.hypot(lx - editPoints[i].x, lz - editPoints[i].z) <= hitR) {
              return { mode: 'island_pt', id: isl.id, index: i };
            }
        }
        if (Math.hypot(lx - (hl + 2.2), lz) <= hitR) return { mode: 'island_rotate', id: isl.id };
        if (Math.hypot(lx - hl, lz) <= hitR || Math.hypot(lx + hl, lz) <= hitR) return { mode: 'island_length', id: isl.id };
        if (Math.hypot(lx, lz - hw) <= hitR || Math.hypot(lx, lz + hw) <= hitR) return { mode: 'island_width', id: isl.id };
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
        const points =
          a.points && a.points.length >= 3
            ? a.points
            : a.type === 'bus_stop'
              ? getBusBayShapePoints(a.length ?? 16, a.width ?? 3.4)
              : null;
        if (points) {
          for (let i = 0; i < points.length; i++) {
            if (Math.hypot(lx - points[i].x, lz - points[i].z) <= hitR) {
              return { mode: 'asset_pt', id: a.id, index: i };
            }
          }
        }
        if (a.type === 'bus_stop') {
          const hl = (a.length ?? 16) * 0.5;
          const rotX = hl + Math.max(2.4, px * 13);
          if (Math.hypot(lx - rotX, lz) <= hitR) return { mode: 'asset_rotate', id: a.id };
        } else if (a.type === 'fence' || a.type === 'guardrail' || a.type === 'parking_bay') {
          const hl = (a.length ?? (a.type === 'fence' ? 16 : 12)) * 0.5;
          const hw = (a.type === 'parking_bay' ? a.width ?? 3.4 : 1.4) * 0.5;
          const rotX = hl + Math.max(2.4, px * 13);
          if (Math.hypot(lx - rotX, lz) <= hitR) return { mode: 'asset_rotate', id: a.id };
          if (Math.hypot(lx - hl, lz) <= hitR || Math.hypot(lx + hl, lz) <= hitR) return { mode: 'asset_length', id: a.id };
          if (a.type === 'parking_bay' && (Math.hypot(lx, lz - hw) <= hitR || Math.hypot(lx, lz + hw) <= hitR)) {
            return { mode: 'asset_width', id: a.id };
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
      const hitR =
        a.type === 'guardrail' || a.type === 'fence' || a.type === 'bus_stop' || a.type === 'parking_bay'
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

    // Right-click: finish road creation with accumulated splice points, delete splice handle, or open context menu
    if (e.button === 2) {
      if (activeTool === 'road' && roadDraftFromId) {
        const pts = [...roadDraftSplicePoints];
        let endPt = { x: Math.round(w.x * 2) / 2, z: Math.round(w.z * 2) / 2 };
        let midPts = pts;
        const startNode = simRef.current.network.nodes.find((n) => n.id === roadDraftFromId);
        if (pts.length > 0) {
          endPt = pts[pts.length - 1];
          midPts = pts.slice(0, -1);
        }
        const hitNode = findHit(w.x, w.z);
        if (hitNode?.kind === 'node' && hitNode.id !== roadDraftFromId) {
          onConnectRoad(roadDraftFromId, hitNode.id, newRoadName, pts, e.ctrlKey);
        } else if (hitNode?.kind === 'road') {
          const snapped = snapWorldPoint(w.x, w.z, simRef.current.network, simRef.current.geoms);
          const endId = onAddNode(snapped.x, snapped.z);
          onConnectRoad(roadDraftFromId, endId, newRoadName, pts, e.ctrlKey);
        } else if (startNode && Math.hypot(endPt.x - startNode.x, endPt.z - startNode.z) >= 4) {
          const snapped = snapWorldPoint(endPt.x, endPt.z, simRef.current.network, simRef.current.geoms);
          const endId = onAddNode(snapped.x, snapped.z);
          onConnectRoad(roadDraftFromId, endId, newRoadName, midPts, e.ctrlKey);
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

        dragRef.current = {
          active: true,
          mode: ch.mode,
          id: ch.id,
          handleIdx: ch.index,
          facilitySide: ch.side,
          startX: e.clientX,
          startY: e.clientY,
          lastWx: w.x,
          lastWz: w.z,
          origX,
          origZ,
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

    if (activeTool === 'road') {
      const snapped = snapWorldPoint(w.x, w.z, simRef.current.network, simRef.current.geoms);
      if (!roadDraftFromId) {
        let startId: string;
        if (hit?.kind === 'node') {
          startId = hit.id;
        } else {
          startId = onAddNode(snapped.x, snapped.z);
        }
        setRoadDraftFromId(startId);
        setRoadDraftSplicePoints([]);
        dragRef.current = {
          active: true,
          mode: 'road_draw',
          id: startId,
          startX: e.clientX,
          startY: e.clientY,
          lastWx: w.x,
          lastWz: w.z,
          origX: snapped.x,
          origZ: snapped.z,
          didDrag: false,
        };
      } else {
        // Clicking an existing node finishes the road immediately with accumulated splice points
        if (hit?.kind === 'node' && hit.id !== roadDraftFromId) {
          onConnectRoad(roadDraftFromId, hit.id, newRoadName, roadDraftSplicePoints, e.ctrlKey);
          setRoadDraftFromId(null);
          setRoadDraftSplicePoints([]);
        } else if (hit?.kind === 'road') {
          const endId = onAddNode(snapped.x, snapped.z);
          onConnectRoad(roadDraftFromId, endId, newRoadName, roadDraftSplicePoints, e.ctrlKey);
          setRoadDraftFromId(null);
          setRoadDraftSplicePoints([]);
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
        dragRef.current = {
          active: true,
          mode: 'road',
          id: hit.id,
          startX: e.clientX,
          startY: e.clientY,
          lastWx: w.x,
          lastWz: w.z,
          origX: w.x,
          origZ: w.z,
        };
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
      if (dragRef.current.mode === 'road_draw') {
        if (Math.hypot(dx, dy) > 4) dragRef.current.didDrag = true;
        return;
      }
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
          const nextW = Math.max(0, Math.min(15.0, Math.round(info.dist * 2 * 10) / 10));
          onUpdateRoad(g.road.id, {
            medianWidth: nextW,
            medianType: nextW < 0.3 ? 'none' : g.road.medianType === 'none' ? 'raised' : g.road.medianType,
          });
        }
      } else if (dragRef.current.mode === 'road_lane_width' && dragRef.current.id && onUpdateRoad) {
        const g = simRef.current.geoms.get(dragRef.current.id);
        if (g) {
          const info = distanceToRoad(g, w.x, w.z);
          const totalLanesHalf = Math.max(0.5, (g.road.lanesForward + g.road.lanesBackward) * 0.5);
          const avail = Math.max(1.4, info.dist - g.medianHalf - (g.road.shoulderWidth ?? 0));
          const nextLaneW = Math.max(2.6, Math.min(5.0, Math.round((avail / totalLanesHalf) * 10) / 10));
          onUpdateRoad(g.road.id, { laneWidth: nextLaneW });
        }
      } else if (dragRef.current.mode === 'road_bike_width' && dragRef.current.id && onUpdateRoad) {
        const g = simRef.current.geoms.get(dragRef.current.id);
        const side = dragRef.current.facilitySide;
        if (g && side) {
          const info = distanceToRoad(g, w.x, w.z);
          const point = sampleRoadAt(g, info.along);
          const signedLat = ((w.x - point.x) * point.rx + (w.z - point.z) * point.rz) * side;
          const band = getRoadsideFacilityBands(g, side).find((entry) => entry.facility === 'bike');
          if (!band) return;
          const nextW = Math.max(0.8, Math.min(4.0, Math.round((signedLat - band.inner) * 10) / 10));
          onUpdateRoad(g.road.id, { bikeLaneWidth: nextW, bikeLaneEnabled: true });
        }
      } else if (dragRef.current.mode === 'road_sidewalk_width' && dragRef.current.id && onUpdateRoad) {
        const g = simRef.current.geoms.get(dragRef.current.id);
        const side = dragRef.current.facilitySide;
        if (g && side) {
          const info = distanceToRoad(g, w.x, w.z);
          const point = sampleRoadAt(g, info.along);
          const signedLat = ((w.x - point.x) * point.rx + (w.z - point.z) * point.rz) * side;
          const band = getRoadsideFacilityBands(g, side).find((entry) => entry.facility === 'sidewalk');
          if (!band) return;
          const nextW = Math.max(1.0, Math.min(6.0, Math.round((signedLat - band.inner) * 10) / 10));
          onUpdateRoad(g.road.id, { sidewalkWidth: nextW, sidewalksEnabled: true });
        }
      } else if (
        ['road_bike_start', 'road_bike_end', 'road_sidewalk_start', 'road_sidewalk_end'].includes(dragRef.current.mode) &&
        dragRef.current.id &&
        onUpdateRoad
      ) {
        const g = simRef.current.geoms.get(dragRef.current.id);
        if (g) {
          const facility = dragRef.current.mode.startsWith('road_bike') ? 'bike' : 'sidewalk';
          const endpoint = dragRef.current.mode.endsWith('start') ? 'start' : 'end';
          const range = getRoadsideFacilityRange(g, facility);
          const usableSpan = Math.max(0, g.length - g.trimFrom - g.trimTo);
          const startOffset = range.startD - g.trimFrom;
          const endOffset = g.length - g.trimTo - range.endD;
          const along = distanceToRoad(g, w.x, w.z).along;
          const patch =
            facility === 'bike'
              ? endpoint === 'start'
                ? {
                    bikeLaneStartOffsetM: Math.max(0, Math.min(usableSpan - endOffset - 1, along - g.trimFrom)),
                    bikeLaneEndOffsetM: endOffset,
                    bikeLaneLengthM: undefined,
                  }
                : {
                    bikeLaneStartOffsetM: startOffset,
                    bikeLaneEndOffsetM: Math.max(0, Math.min(usableSpan - startOffset - 1, g.length - g.trimTo - along)),
                    bikeLaneLengthM: undefined,
                  }
              : endpoint === 'start'
                ? {
                    sidewalkStartOffsetM: Math.max(0, Math.min(usableSpan - endOffset - 1, along - g.trimFrom)),
                    sidewalkEndOffsetM: endOffset,
                    sidewalkLengthM: undefined,
                  }
                : {
                    sidewalkStartOffsetM: startOffset,
                    sidewalkEndOffsetM: Math.max(0, Math.min(usableSpan - startOffset - 1, g.length - g.trimTo - along)),
                    sidewalkLengthM: undefined,
                  };
          onUpdateRoad(g.road.id, patch);
        }
      } else if (dragRef.current.mode === 'island_length' && dragRef.current.id && onUpdateIsland) {
        const isl = simRef.current.network.islands.find((i) => i.id === dragRef.current.id);
        if (isl) {
          const cos = Math.cos(-isl.rotation);
          const sin = Math.sin(-isl.rotation);
          const lx = (w.x - isl.x) * cos - (w.z - isl.z) * sin;
          onUpdateIsland(isl.id, { length: Math.max(2, Math.min(35, Math.round(Math.abs(lx) * 2 * 2) / 2)) });
        }
      } else if (dragRef.current.mode === 'island_width' && dragRef.current.id && onUpdateIsland) {
        const isl = simRef.current.network.islands.find((i) => i.id === dragRef.current.id);
        if (isl) {
          const cos = Math.cos(-isl.rotation);
          const sin = Math.sin(-isl.rotation);
          const lz = (w.x - isl.x) * sin + (w.z - isl.z) * cos;
          onUpdateIsland(isl.id, { width: Math.max(1, Math.min(18, Math.round(Math.abs(lz) * 2 * 2) / 2)) });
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
          const cos = Math.cos(-a.rotation);
          const sin = Math.sin(-a.rotation);
          const lx = (w.x - a.x) * cos - (w.z - a.z) * sin;
          onUpdateAsset(a.id, { length: Math.max(3, Math.min(120, Math.round(Math.abs(lx) * 2 * 2) / 2)) });
        }
      } else if (dragRef.current.mode === 'asset_width' && dragRef.current.id && onUpdateAsset) {
        const a = (simRef.current.network.assets || []).find((x) => x.id === dragRef.current.id);
        if (a) {
          const cos = Math.cos(-a.rotation);
          const sin = Math.sin(-a.rotation);
          const lz = (w.x - a.x) * sin + (w.z - a.z) * cos;
          onUpdateAsset(a.id, { width: Math.max(1.8, Math.min(12, Math.round(Math.abs(lz) * 2 * 2) / 2)) });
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
        const rv = (simRef.current.network.rivers || []).find((river) => river.id === dragRef.current.id);
        if (rv) {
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
          onUpdateRiver(rv.id, { points: nextPts });
        }
      } else if (
        dragRef.current.mode === 'slip_pt' &&
        dragRef.current.id &&
        dragRef.current.handleIdx !== undefined &&
        dragRef.current.facilitySide &&
        onUpdateRoad
      ) {
        const g = simRef.current.geoms.get(dragRef.current.id);
        if (g) {
          const side = dragRef.current.facilitySide;
          const along = distanceToRoad(g, w.x, w.z).along;
          const point = sampleRoadAt(g, along);
          const signedLat = (w.x - point.x) * point.rx + (w.z - point.z) * point.rz;
          const offset = Math.max(0, side * signedLat - getRoadOuterEdgeDistance(g, side));
          const points = getSlipLanePoints(g).map((item, index) =>
            index === dragRef.current.handleIdx
              ? { x: Math.round(along * 2) / 2, z: Math.round(offset * 2) / 2 }
              : item,
          );
          onUpdateRoad(g.road.id, { slipLanePoints: points });
        }
      } else if (dragRef.current.mode === 'road' && dragRef.current.id && onMoveRoad) {
        const dWx = w.x - dragRef.current.lastWx;
        const dWz = w.z - dragRef.current.lastWz;
        if (Math.hypot(dWx, dWz) > 0.05) {
          onMoveRoad(dragRef.current.id, dWx, dWz);
          dragRef.current.lastWx = w.x;
          dragRef.current.lastWz = w.z;
        }
      } else if (dragRef.current.mode === 'connector_pt' && dragRef.current.id && onUpdateNode) {
        const [nodeId, connId, ptKind] = dragRef.current.id.split('|');
        const n = simRef.current.network.nodes.find((nd) => nd.id === nodeId);
        if (n && connId && (ptKind === 'p0' || ptKind === 'p3' || ptKind === 'mid')) {
          const prevOv = n.connectorOverrides || {};
          const cur = prevOv[connId] || {};
          onUpdateNode(nodeId, {
            connectorOverrides: {
              ...prevOv,
              [connId]: {
                ...cur,
                [ptKind]: { x: Math.round(w.x * 2) / 2, z: Math.round(w.z * 2) / 2 },
              },
            },
          });
        }
      } else if (dragRef.current.mode === 'island_pt' && dragRef.current.id && dragRef.current.handleIdx !== undefined && onUpdateIsland) {
        const isl = simRef.current.network.islands.find((i) => i.id === dragRef.current.id);
        if (isl) {
          const cos = Math.cos(-isl.rotation);
          const sin = Math.sin(-isl.rotation);
          const lx = Math.round(((w.x - isl.x) * cos - (w.z - isl.z) * sin) * 2) / 2;
          const lz = Math.round(((w.x - isl.x) * sin + (w.z - isl.z) * cos) * 2) / 2;
          const points = isl.points && isl.points.length >= 3 ? isl.points : getTrafficIslandShapePoints(isl);
          const nextPts = points.map((pt, i) => (i === dragRef.current.handleIdx ? { x: lx, z: lz } : pt));
          const xs = nextPts.map((point) => point.x);
          const zs = nextPts.map((point) => point.z);
          onUpdateIsland(isl.id, {
            points: nextPts,
            length: Math.max(2, Math.max(...xs) - Math.min(...xs)),
            width: Math.max(1, Math.max(...zs) - Math.min(...zs)),
          });
        }
      } else if (dragRef.current.mode === 'median_pt' && dragRef.current.id && dragRef.current.handleIdx !== undefined && onUpdateRoad) {
        const g = simRef.current.geoms.get(dragRef.current.id);
        if (g && g.road.medianPoints) {
          const info = distanceToRoad(g, w.x, w.z);
          const nextPts = g.road.medianPoints.map((pt, i) =>
            i === dragRef.current.handleIdx ? { x: info.along, z: Math.max(0.5, info.dist) } : pt,
          );
          onUpdateRoad(g.road.id, { medianPoints: nextPts });
        }
      } else if (dragRef.current.mode === 'asset_pt' && dragRef.current.id && dragRef.current.handleIdx !== undefined && onUpdateAsset) {
        const a = (simRef.current.network.assets || []).find((x) => x.id === dragRef.current.id);
        if (a && (a.points || a.type === 'bus_stop')) {
          const cos = Math.cos(-a.rotation);
          const sin = Math.sin(-a.rotation);
          const lx = Math.round(((w.x - a.x) * cos - (w.z - a.z) * sin) * 2) / 2;
          const lz = Math.round(((w.x - a.x) * sin + (w.z - a.z) * cos) * 2) / 2;
          const points =
            a.points && a.points.length >= 3
              ? a.points
              : getBusBayShapePoints(a.length ?? 16, a.width ?? 3.4);
          const nextPts = points.map((pt, i) => (i === dragRef.current.handleIdx ? { x: lx, z: lz } : pt));
          if (a.type === 'bus_stop') {
            const xs = nextPts.map((pt) => pt.x);
            const zs = nextPts.map((pt) => pt.z);
            onUpdateAsset(a.id, {
              points: nextPts,
              length: Math.max(3, Math.max(...xs) - Math.min(...xs)),
              width: Math.max(1, Math.max(...zs) - Math.min(...zs)),
            });
          } else {
            onUpdateAsset(a.id, { points: nextPts });
          }
        }
      } else if (dragRef.current.mode === 'road_label' && dragRef.current.id && onUpdateRoad) {
        onUpdateRoad(dragRef.current.id, {
          nameOffsetX: Math.round((dragRef.current.origX + dx / camRef.current.zoom) * 2) / 2,
          nameOffsetZ: Math.round((dragRef.current.origZ + dy / camRef.current.zoom) * 2) / 2,
        });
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
    if (dragRef.current.active && dragRef.current.mode === 'road_draw') {
      const startId = dragRef.current.id;
      const startX = dragRef.current.origX;
      const startZ = dragRef.current.origZ;
      if (startId && dragRef.current.didDrag) {
        const w = screenToWorld(e.clientX, e.clientY);
        const snapped = snapWorldPoint(w.x, w.z, simRef.current.network, simRef.current.geoms);
        if (Math.hypot(snapped.x - startX, snapped.z - startZ) >= 4) {
          const hit = findHit(w.x, w.z);
          const endId =
            hit?.kind === 'node' && hit.id !== startId
              ? hit.id
              : onAddNode(snapped.x, snapped.z);
          onConnectRoad(startId, endId, newRoadName, undefined, e.ctrlKey);
          setRoadDraftFromId(null);
          setRoadDraftSplicePoints([]);
        }
      }
    }
    dragRef.current.active = false;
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
              ? `${roadDraftSplicePoints.length} pt(s) · Drag to draw · Click adds bend · Ctrl skips auto-intersections · Right-click finishes`
              : 'Drag to draw a road · Click nodes or roads to connect · Ctrl skips auto-intersections'}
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
                      const pts = [...(medianRoad.medianPoints || []), { x: info.along, z: Math.max(0.5, info.dist) }];
                      onUpdateRoad?.(medianRoad.id, { medianPoints: pts });
                    }
                    close();
                  }}
                  className="block w-full border-t border-slate-100 px-3 py-1.5 text-left font-medium text-sky-700 hover:bg-sky-50"
                >
                  Add Handle Here
                </button>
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
                  {assetObj?.type === 'bus_stop' && (
                    <>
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
                  {(t.kind === 'island' || assetObj?.type === 'bus_stop' || assetObj?.type === 'parking_bay' || assetObj?.type === 'fence') && (
                    <button
                      onClick={() => {
                        if (t.kind === 'island') {
                          const isl = net.islands.find((i) => i.id === t.id);
                          if (isl) {
                            const cos = Math.cos(-isl.rotation);
                            const sin = Math.sin(-isl.rotation);
                            const lx = Math.round(((ctxMenu.wx - isl.x) * cos - (ctxMenu.wz - isl.z) * sin) * 2) / 2;
                            const lz = Math.round(((ctxMenu.wx - isl.x) * sin + (ctxMenu.wz - isl.z) * cos) * 2) / 2;
                            const hl = isl.length * 0.5;
                            const hw = isl.width * 0.5;
                            const base = isl.points && isl.points.length >= 3
                              ? [...isl.points]
                              : [{ x: -hl, z: -hw }, { x: hl, z: -hw }, { x: hl, z: hw }, { x: -hl, z: hw }];
                            base.push({ x: lx, z: lz });
                            onUpdateIsland?.(isl.id, { points: base });
                          }
                        } else if (assetObj) {
                          const cos = Math.cos(-assetObj.rotation);
                          const sin = Math.sin(-assetObj.rotation);
                          const lx = Math.round(((ctxMenu.wx - assetObj.x) * cos - (ctxMenu.wz - assetObj.z) * sin) * 2) / 2;
                          const lz = Math.round(((ctxMenu.wx - assetObj.x) * sin + (ctxMenu.wz - assetObj.z) * cos) * 2) / 2;
                          const hl = (assetObj.length ?? 16) * 0.5;
                          const hw = (assetObj.width ?? 3.4) * 0.5;
                          const base = assetObj.points && assetObj.points.length >= 3
                            ? [...assetObj.points]
                            : assetObj.type === 'bus_stop'
                              ? getBusBayShapePoints(assetObj.length ?? 16, assetObj.width ?? 3.4)
                              : [{ x: -hl, z: -hw }, { x: hl, z: -hw }, { x: hl, z: hw }, { x: -hl, z: hw }];
                          base.push({ x: lx, z: lz });
                          onUpdateAsset?.(assetObj.id, { points: base });
                        }
                        close();
                      }}
                      className="block w-full border-b border-slate-100 px-3 py-1.5 text-left font-medium text-sky-700 hover:bg-sky-50"
                    >
                      Add Handle Here
                    </button>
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