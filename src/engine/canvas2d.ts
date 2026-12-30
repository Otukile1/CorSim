import { LOS_COLORS } from '../data/presets';
import {
  computeBellMouthContour,
  getLaneAllowedMovements,
  getLaneArrowCode,
  getLaneLateralOffset,
  getNodeClearance,
  getRoadSliceSamples,
  LaneArrowCode,
  RoadGeometry,
  roadLaneToWorld,
  sampleRoadAt,
} from './geometry';
import { getRoadLaneLayout } from './world';
import { drawMapBackground2D } from './mapTiles';
import { getRoadBaseColorHex, getRoadPattern2D, getStandardLineColors } from './textures';
import { TrafficSimulation } from './simulation';
import {
  AnimalState,
  ConflictPoint,
  EnvProp,
  IntersectionNode,
  ModelValidationError,
  PedestrianState,
  RiverPath,
  RoadStandard,
  SelectionTarget,
  SignalCode,
  SimulationSnapshot,
  SiteDisplayMode,
  StreetAsset,
  TimeOfDay,
  TrafficIsland,
  VehicleState,
} from '../types/traffic';

export interface Camera2D {
  x: number; // world center X
  z: number; // world center Z
  zoom: number; // pixels per meter
}

export interface Render2DOptions {
  showLabels: boolean;
  showStreetNames?: boolean;
  showSignals: boolean;
  showArrows: boolean;
  showQueueBars: boolean;
  showGrid: boolean;
  showConflicts?: boolean;
  showErrors?: boolean;
  losMode?: boolean;
  siteDisplayMode?: SiteDisplayMode;
  showConnectors?: boolean;
  selection: SelectionTarget | null;
  selections?: SelectionTarget[];
  hoverRoadId: string | null;
  hoverNodeId: string | null;
  hoverErrorId?: string | null;
  roadDraftFromId: string | null;
  pendingRoadName?: string;
  cursorWorld: { x: number; z: number } | null;
  activeTool: string;
  riverDraftPoints?: { x: number; z: number }[];
}

export function render2DScene(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  sim: TrafficSimulation,
  snapshot: SimulationSnapshot,
  cam: Camera2D,
  opts: Render2DOptions,
): void {
  const { network, geoms } = sim;
  const timeOfDay: TimeOfDay = network.timeOfDay ?? 'day';
  const isNight = timeOfDay === 'night';
  const isDusk = timeOfDay === 'dusk';
  const standard: RoadStandard = network.standard ?? 'SADC';
  const displayMode: SiteDisplayMode = opts.siteDisplayMode ?? (opts.losMode ? 'los' : 'off');
  const hideVehicles = displayMode !== 'off';

  // 1. Background drafting field (day / dusk / night)
  ctx.fillStyle = isNight ? '#0a0f1d' : isDusk ? '#1f293b' : '#edf1f5';
  ctx.fillRect(0, 0, width, height);

  // 1b. Real-world Map Background (OSM / Satellite / Carto / Custom XYZ / Uploaded Image)
  if (network.mapBackground && network.mapBackground.provider !== 'none') {
    drawMapBackground2D(ctx, width, height, cam.x, cam.z, cam.zoom, network.mapBackground);
    if (isNight || isDusk) {
      ctx.fillStyle = isNight ? 'rgba(6, 11, 24, 0.58)' : 'rgba(18, 25, 42, 0.32)';
      ctx.fillRect(0, 0, width, height);
    }
  }

  ctx.save();
  ctx.translate(width / 2, height / 2);
  ctx.scale(cam.zoom, cam.zoom);
  ctx.translate(-cam.x, -cam.z);

  const px = 1 / Math.max(0.5, cam.zoom); // 1 screen pixel in world meters

  // 2. Engineering CAD Grid (hidden automatically when a background map is loaded)
  const hasMapBg = Boolean(network.mapBackground && network.mapBackground.provider !== 'none');
  if (opts.showGrid && !hasMapBg) {
    const viewW = width / cam.zoom;
    const viewH = height / cam.zoom;
    const minX = Math.floor((cam.x - viewW / 2) / 20) * 20 - 20;
    const maxX = Math.ceil((cam.x + viewW / 2) / 20) * 20 + 20;
    const minZ = Math.floor((cam.z - viewH / 2) / 20) * 20 - 20;
    const maxZ = Math.ceil((cam.z + viewH / 2) / 20) * 20 + 20;

    ctx.lineWidth = px;
    ctx.strokeStyle = 'rgba(100, 116, 139, 0.14)';
    ctx.beginPath();
    for (let gx = minX; gx <= maxX; gx += 20) {
      ctx.moveTo(gx, minZ);
      ctx.lineTo(gx, maxZ);
    }
    for (let gz = minZ; gz <= maxZ; gz += 20) {
      ctx.moveTo(minX, gz);
      ctx.lineTo(maxX, gz);
    }
    ctx.stroke();

    // Subtle origin crosshairs
    ctx.strokeStyle = 'rgba(100, 116, 139, 0.25)';
    ctx.beginPath();
    ctx.moveTo(-8, 0);
    ctx.lineTo(8, 0);
    ctx.moveTo(0, -8);
    ctx.lineTo(0, 8);
    ctx.stroke();
  }

  // 2b. Grass reserve patches & rivers (beneath roads / bridges)
  for (const prop of network.envProps || []) {
    if (prop.type === 'grass_patch') {
      drawEnvProp2D(ctx, prop, opts.selection?.kind === 'prop' && opts.selection.id === prop.id, px);
    }
  }
  for (const river of network.rivers || []) {
    drawRiver2D(ctx, river, sim.simTime, opts.selection?.kind === 'river' && opts.selection.id === river.id, px);
  }
  if (opts.riverDraftPoints && opts.riverDraftPoints.length > 0) {
    const draftPts = opts.cursorWorld ? [...opts.riverDraftPoints, opts.cursorWorld] : opts.riverDraftPoints;
    drawRiver2D(ctx, { id: 'draft', name: '', points: draftPts, width: 10, color: '#38bdf8' }, sim.simTime, true, px);
  }

  // 3. Road sidewalk / shoulder apron (underlayer)
  for (const geom of geoms.values()) {
    drawRoadApron(ctx, geom, opts.selection?.kind === 'road' && opts.selection.id === geom.road.id);
  }

  // 4. Intersection asphalt pads (squares / roundabouts)
  for (const node of network.nodes) {
    if (node.controlType === 'external') continue;
    drawIntersectionPad(ctx, node, sim, opts.selection?.kind === 'node' && opts.selection.id === node.id);
  }

  // 5. Road surfaces with procedural texture (tarmac / concrete / brick / gravel)
  for (const geom of geoms.values()) {
    drawRoadSurface(ctx, geom, opts.hoverRoadId === geom.road.id, opts.selection?.kind === 'road' && opts.selection.id === geom.road.id, isNight);
  }

  // 5b. SIDRA / Per-lane Display Fill (replaces vehicles when any display mode is active)
  if (displayMode !== 'off' && snapshot.laneLOS) {
    for (const geom of geoms.values()) {
      drawSiteDisplayOverlay2D(ctx, geom, snapshot, displayMode, px);
    }
  }

  // 6. Road markings (SADC/MUTCD colors, lane dashes, stop bars, crosswalks, turn arrows)
  for (const geom of geoms.values()) {
    drawRoadMarkings(ctx, geom, network.handedness, standard, opts.showArrows, px, opts.selection?.kind === 'road' && opts.selection.id === geom.road.id, hideVehicles);
  }

  // 6b. SIDRA Display Lane/Approach/Flow/Util/Demand badges on top of markings
  if (displayMode !== 'off' && snapshot.laneLOS) {
    for (const geom of geoms.values()) {
      drawSiteDisplayBadges2D(ctx, geom, snapshot, displayMode, cam.zoom);
    }
    if (displayMode === 'movement' || displayMode === 'movement_flows') {
      drawMovementDisplays2D(ctx, sim, snapshot, displayMode, cam.zoom);
    }
  }

  // 7. Medians (painted, raised, landscaped, TWLTL)
  for (const geom of geoms.values()) {
    drawRoadMedian(ctx, geom, network.handedness, standard, px);
  }

  // 8. Automatic splitter islands (roundabouts & road flags)
  for (const geom of geoms.values()) {
    if (geom.road.hasSplitterTo && geom.toNode.controlType !== 'external') {
      drawAutoSplitter(ctx, geom, 'to');
    }
    if (geom.road.hasSplitterFrom && geom.fromNode.controlType !== 'external') {
      drawAutoSplitter(ctx, geom, 'from');
    }
  }

  // 9. Roundabout central islands & lane rings
  for (const node of network.nodes) {
    if (node.controlType === 'roundabout') {
      drawRoundaboutDetails(ctx, node, network.handedness, px);
    }
  }

  // 10. Custom / preset traffic islands
  for (const island of network.islands) {
    drawTrafficIsland(ctx, island, opts.selection?.kind === 'island' && opts.selection.id === island.id, px);
  }

  // 11. Live Queue Heatmap Bars (hidden in display mode)
  if (opts.showQueueBars && !hideVehicles) {
    drawQueueBars(ctx, sim);
  }

  // 11b. Road infrastructure (bridges, culverts, guardrails, storm drains, street lighting)
  for (const geom of geoms.values()) {
    drawRoadInfrastructure2D(ctx, geom, px, isNight || isDusk);
  }

  // 11c. Environment props (trees, bushes, buildings outside road reserve)
  for (const prop of network.envProps || []) {
    if (prop.type === 'grass_patch') continue;
    drawEnvProp2D(ctx, prop, opts.selection?.kind === 'prop' && opts.selection.id === prop.id, px);
  }

  // 11d. Placed Street Assets (signal masts/heads, solar/cobra lights, bus stops, parking, signs)
  for (const asset of network.assets || []) {
    drawStreetAsset2D(ctx, asset, opts.selection?.kind === 'asset' && opts.selection.id === asset.id, px, standard, isNight || isDusk);
  }

  // 11e. Animated pedestrians & animals
  for (const ped of sim.pedestrians) {
    drawPedestrian2D(ctx, ped);
  }
  for (const animal of sim.animals) {
    if (animal.species !== 'bird') drawAnimal2D(ctx, animal);
  }

  // 12. Vehicles (hidden when LOS / SIDRA Display mode is active)
  if (!hideVehicles) {
    const ordered = [...sim.vehicles].sort((a, b) => {
      const as = a.id === sim.selectedVehicleId || a.isManual ? 1 : 0;
      const bs = b.id === sim.selectedVehicleId || b.isManual ? 1 : 0;
      return as - bs;
    });
    for (const v of ordered) {
      drawVehicle2D(
        ctx,
        v,
        sim.simTime,
        v.id === sim.selectedVehicleId,
        v.isManual,
        px,
        isNight || isDusk,
      );
    }
  }

  // Overhead birds draw above vehicles
  for (const animal of sim.animals) {
    if (animal.species === 'bird') drawAnimal2D(ctx, animal);
  }

  // 13. Traffic Signal Heads & Stop/Yield Markers
  if (opts.showSignals) {
    for (const node of network.nodes) {
      if (node.controlType === 'external') continue;
      drawControlIndicators(ctx, node, sim, snapshot, px);
    }
  }

  // 13b. Intersection & Road-Join Connectors (toggleable, can be hidden when running)
  const showConnectors = opts.showConnectors ?? (network.showConnectors !== false);
  if (showConnectors) {
    drawConnectors2D(ctx, sim, px);
  }

  // 14. External portal subtle markers (with multi-select ring support)
  for (const node of network.nodes) {
    if (node.controlType !== 'external') continue;
    const isHovered = opts.hoverNodeId === node.id;
    const isSelected =
      (opts.selection?.kind === 'node' && opts.selection.id === node.id) ||
      Boolean(opts.selections?.some((s) => s.kind === 'node' && s.id === node.id));
    ctx.fillStyle = isSelected ? '#1d4ed8' : isHovered ? '#334155' : '#64748b';
    ctx.beginPath();
    ctx.arc(node.x, node.z, isSelected || isHovered ? 3.2 : 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = isSelected ? '#93c5fd' : '#ffffff';
    ctx.lineWidth = px * (isSelected ? 2.2 : 1.5);
    ctx.stroke();
  }

  // 15. Road splice curve control handles (when road selected or Splice tool active)
  for (const geom of geoms.values()) {
    const showHandles =
      opts.activeTool === 'splice' ||
      (opts.selection?.kind === 'road' && opts.selection.id === geom.road.id);
    if (!showHandles) continue;
    const pts = geom.road.splicePoints || [];
    if (pts.length > 0) {
      ctx.save();
      ctx.strokeStyle = 'rgba(37, 99, 235, 0.45)';
      ctx.lineWidth = Math.max(0.2, px * 1.4);
      ctx.setLineDash([1.6, 1.4]);
      ctx.beginPath();
      ctx.moveTo(geom.fromNode.x, geom.fromNode.z);
      for (const p of pts) ctx.lineTo(p.x, p.z);
      ctx.lineTo(geom.toNode.x, geom.toNode.z);
      ctx.stroke();
      ctx.setLineDash([]);
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        ctx.fillStyle = '#2563eb';
        ctx.beginPath();
        ctx.arc(p.x, p.z, Math.max(1.8, 5.5 / cam.zoom), 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(0.35, 2 / cam.zoom);
        ctx.stroke();
      }
      ctx.restore();
    } else if (opts.activeTool === 'splice') {
      // Subtle midpoint indicator inviting click-to-splice
      const mid = sampleRoadAt(geom, geom.length * 0.5);
      ctx.save();
      ctx.fillStyle = 'rgba(37, 99, 235, 0.25)';
      ctx.strokeStyle = '#2563eb';
      ctx.lineWidth = Math.max(0.2, px * 1.3);
      ctx.beginPath();
      ctx.arc(mid.x, mid.z, Math.max(1.5, 4.5 / cam.zoom), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  // 15b. Road Builder rubberband preview
  if (opts.activeTool === 'road' && opts.roadDraftFromId && opts.cursorWorld) {
    const startNode = network.nodes.find((n) => n.id === opts.roadDraftFromId);
    if (startNode) {
      ctx.save();
      ctx.strokeStyle = '#2563eb';
      ctx.lineWidth = 4;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(startNode.x, startNode.z);
      ctx.lineTo(opts.cursorWorld.x, opts.cursorWorld.z);
      ctx.stroke();
      ctx.setLineDash([]);
      const dist = Math.hypot(opts.cursorWorld.x - startNode.x, opts.cursorWorld.z - startNode.z);
      const draftLabel = opts.pendingRoadName?.trim()
        ? `${opts.pendingRoadName.trim()} · ${Math.round(dist)} m`
        : `${Math.round(dist)} m`;
      drawPillTag(ctx, (startNode.x + opts.cursorWorld.x) / 2, (startNode.z + opts.cursorWorld.z) / 2 - 4, draftLabel, '#1e293b', '#ffffff', cam.zoom);
      ctx.restore();
    }
  }

  // 15c. Street Name Labels
  if (opts.showStreetNames) {
    drawStreetNames2D(ctx, sim, cam.zoom, isNight || isDusk, displayMode);
  }

  // 16. Labels & Prominent Overall Intersection LOS Badges
  for (const inter of snapshot.intersections) {
    const node = network.nodes.find((n) => n.id === inter.nodeId);
    if (!node) continue;
    const losInfo = LOS_COLORS[inter.overallLOS];

    // Central circular Overall LOS grade badge in SIDRA display modes
    if (hideVehicles && displayMode !== 'movement' && displayMode !== 'movement_flows') {
      const cr = Math.max(3.6, 15 / Math.max(1.2, cam.zoom));
      ctx.save();
      ctx.fillStyle = losInfo.hex;
      ctx.beginPath();
      ctx.arc(node.x, node.z, cr, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = cr * 0.16;
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = `800 ${cr * 1.05}px "IBM Plex Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(inter.overallLOS, node.x, node.z - cr * 0.14);
      ctx.font = `600 ${cr * 0.38}px "IBM Plex Mono", monospace`;
      ctx.fillText(`${inter.overallDelay.toFixed(0)}s`, node.x, node.z + cr * 0.45);
      ctx.restore();
    }

    if (opts.showLabels) {
      const tagY = node.z - getNodeClearance(node, network) - 5.5;
      drawPillTag(
        ctx,
        node.x,
        tagY,
        `${node.name} · LOS ${inter.overallLOS} (${inter.overallDelay.toFixed(1)}s · v/c ${inter.overallVC.toFixed(2)})`,
        losInfo.bg,
        losInfo.text,
        cam.zoom,
        losInfo.hex,
      );
    }
  }

  // 17. Intersection Conflict Points Overlay
  if (opts.showConflicts && snapshot.conflicts && snapshot.conflicts.length > 0) {
    drawConflictPoints2D(ctx, snapshot.conflicts, px);
  }

  // 18. Red-Flag Model Validation Errors & Warnings
  if (opts.showErrors !== false && snapshot.errors && snapshot.errors.length > 0) {
    drawErrorFlags2D(ctx, snapshot.errors, sim.simTime, cam.zoom, px, opts.hoverErrorId || null);
  }

  ctx.restore();

  // Subtle night sky tint Vignette / stars shimmer in corners when zoomed out at night
  if (isNight) {
    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
    for (let i = 0; i < 28; i++) {
      const sx = ((i * 197.3) % Math.max(100, width));
      const sy = ((i * 93.7) % Math.max(40, Math.min(80, height * 0.14)));
      const tw = 0.7 + 0.6 * Math.sin(sim.simTime * 2.2 + i * 1.7);
      ctx.globalAlpha = 0.18 * tw;
      ctx.beginPath();
      ctx.arc(sx, sy, 1.1, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

function drawRoadRibbonFill(
  ctx: CanvasRenderingContext2D,
  geom: RoadGeometry,
  startD: number,
  endD: number,
  halfWidth: number,
  fill: string,
): void {
  const slice = getRoadSliceSamples(geom, startD, endD, geom.isCurved ? 3.5 : 50);
  if (slice.length < 2) return;
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(slice[0].x + slice[0].rx * halfWidth, slice[0].z + slice[0].rz * halfWidth);
  for (let i = 1; i < slice.length; i++) {
    ctx.lineTo(slice[i].x + slice[i].rx * halfWidth, slice[i].z + slice[i].rz * halfWidth);
  }
  for (let i = slice.length - 1; i >= 0; i--) {
    ctx.lineTo(slice[i].x - slice[i].rx * halfWidth, slice[i].z - slice[i].rz * halfWidth);
  }
  ctx.closePath();
  ctx.fill();
}

function strokeRoadCurveLine(
  ctx: CanvasRenderingContext2D,
  geom: RoadGeometry,
  startD: number,
  endD: number,
  lat: number,
): void {
  const slice = getRoadSliceSamples(geom, startD, endD, geom.isCurved ? 3.5 : 50);
  if (slice.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(slice[0].x + slice[0].rx * lat, slice[0].z + slice[0].rz * lat);
  for (let i = 1; i < slice.length; i++) {
    ctx.lineTo(slice[i].x + slice[i].rx * lat, slice[i].z + slice[i].rz * lat);
  }
  ctx.stroke();
}

function drawRoadApron(ctx: CanvasRenderingContext2D, geom: RoadGeometry, isSelected: boolean): void {
  const { road, trimFrom, trimTo, length, halfWidthTotal } = geom;
  const swSide = road.sidewalkSide ?? (road.sidewalksEnabled ? 'both' : 'none');
  const hasSwLeft = swSide === 'left' || swSide === 'both';
  const hasSwRight = swSide === 'right' || swSide === 'both';
  const swW = Math.max(0.8, road.sidewalkWidth ?? 1.8);

  const bkSide = road.bikeLaneSide ?? (road.bikeLaneEnabled ? (road.bikeLaneBothSides !== false ? 'both' : 'right') : 'none');
  const hasBkLeft = bkSide === 'left' || bkSide === 'both';
  const hasBkRight = bkSide === 'right' || bkSide === 'both';
  const bikeW = Math.max(1.0, road.bikeLaneWidth ?? 1.5);

  const curbSide = road.curbSide ?? 'both';
  const usableSpan = Math.max(1, length - trimFrom - trimTo);
  const swLen = road.sidewalkLengthM ? Math.min(usableSpan, Math.max(2, road.sidewalkLengthM)) : usableSpan;
  const bkLen = road.bikeLaneLengthM ? Math.min(usableSpan, Math.max(2, road.bikeLaneLengthM)) : usableSpan;

  ctx.save();
  // Subtle selection apron highlight
  drawRoadRibbonFill(ctx, geom, 0, length, halfWidthTotal + 0.42, isSelected ? '#93c5fd' : '#cbd5e1');

  // Curbs (left / right / both / none)
  if (curbSide === 'left' || curbSide === 'both') {
    ctx.strokeStyle = isSelected ? '#2563eb' : '#94a3b8';
    ctx.lineWidth = 0.36;
    strokeRoadCurveLine(ctx, geom, 0, length, -(halfWidthTotal + 0.18));
  }
  if (curbSide === 'right' || curbSide === 'both') {
    ctx.strokeStyle = isSelected ? '#2563eb' : '#94a3b8';
    ctx.lineWidth = 0.36;
    strokeRoadCurveLine(ctx, geom, 0, length, halfWidthTotal + 0.18);
  }

  // Dedicated painted emerald green bicycle lanes (left / right / both, editable length)
  const drawBikeSide = (side: 1 | -1) => {
    const endB = Math.min(length - trimTo, trimFrom + bkLen);
    const slice = getRoadSliceSamples(geom, trimFrom, endB, geom.isCurved ? 3.5 : 50);
    if (slice.length < 2) return;
    const a = halfWidthTotal + 0.18;
    const b = halfWidthTotal + 0.18 + bikeW;
    ctx.fillStyle = '#059669';
    ctx.beginPath();
    ctx.moveTo(slice[0].x + slice[0].rx * side * a, slice[0].z + slice[0].rz * side * a);
    for (let i = 1; i < slice.length; i++) {
      ctx.lineTo(slice[i].x + slice[i].rx * side * a, slice[i].z + slice[i].rz * side * a);
    }
    for (let i = slice.length - 1; i >= 0; i--) {
      ctx.lineTo(slice[i].x + slice[i].rx * side * b, slice[i].z + slice[i].rz * side * b);
    }
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 0.14;
    strokeRoadCurveLine(ctx, geom, trimFrom, endB, side * a);
    strokeRoadCurveLine(ctx, geom, trimFrom, endB, side * b);

    for (let d = trimFrom + 8; d < endB - 6; d += 22) {
      const sp = sampleRoadAt(geom, d);
      const lat = side * (a + (b - a) * 0.5);
      ctx.save();
      ctx.translate(sp.x + sp.rx * lat, sp.z + sp.rz * lat);
      ctx.rotate(sp.heading + (side === 1 ? 0 : Math.PI));
      ctx.strokeStyle = 'rgba(255,255,255,0.92)';
      ctx.lineWidth = 0.13;
      ctx.beginPath(); ctx.arc(-0.38, 0, 0.24, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(0.38, 0, 0.24, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-0.38, 0); ctx.lineTo(0.05, -0.2); ctx.lineTo(0.38, 0); ctx.stroke();
      ctx.restore();
    }
  };
  if (hasBkLeft) drawBikeSide(-1);
  if (hasBkRight) drawBikeSide(1);

  // Concrete sidewalks (left / right / both, editable length)
  const drawSidewalkSide = (side: 1 | -1) => {
    const endS = Math.min(length - trimTo, trimFrom + swLen);
    const slice = getRoadSliceSamples(geom, trimFrom, endS, geom.isCurved ? 3.5 : 50);
    if (slice.length < 2) return;
    const bw = side === 1 ? (hasBkRight ? bikeW : 0) : (hasBkLeft ? bikeW : 0);
    const a = halfWidthTotal + 0.2 + bw;
    const b = a + swW;
    ctx.fillStyle = isSelected ? '#bfdbfe' : '#d6d3d1';
    ctx.beginPath();
    ctx.moveTo(slice[0].x + slice[0].rx * side * a, slice[0].z + slice[0].rz * side * a);
    for (let i = 1; i < slice.length; i++) {
      ctx.lineTo(slice[i].x + slice[i].rx * side * a, slice[i].z + slice[i].rz * side * a);
    }
    for (let i = slice.length - 1; i >= 0; i--) {
      ctx.lineTo(slice[i].x + slice[i].rx * side * b, slice[i].z + slice[i].rz * side * b);
    }
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = 'rgba(100, 116, 139, 0.36)';
    ctx.lineWidth = 0.12;
    for (let d = trimFrom; d < endS; d += 3.2) {
      const sp = sampleRoadAt(geom, d);
      ctx.beginPath();
      ctx.moveTo(sp.x + sp.rx * side * (a + 0.12), sp.z + sp.rz * side * (a + 0.12));
      ctx.lineTo(sp.x + sp.rx * side * (b - 0.12), sp.z + sp.rz * side * (b - 0.12));
      ctx.stroke();
    }
  };
  if (hasSwLeft) drawSidewalkSide(-1);
  if (hasSwRight) drawSidewalkSide(1);

  ctx.restore();
}

function drawRoadSurface(
  ctx: CanvasRenderingContext2D,
  geom: RoadGeometry,
  isHovered: boolean,
  isSelected: boolean,
  isNight = false,
): void {
  ctx.save();
  const texKind = geom.road.surfaceTexture ?? 'tarmac';
  const pat = !isSelected && !isHovered ? getRoadPattern2D(ctx, texKind, isNight) : null;
  const fallback = isSelected
    ? '#273549'
    : isHovered
      ? '#3d4a5e'
      : getRoadBaseColorHex(texKind, isNight);
  const slice = getRoadSliceSamples(geom, 0, geom.length, geom.isCurved ? 3.5 : 50);
  if (slice.length >= 2) {
    ctx.fillStyle = pat || fallback;
    ctx.beginPath();
    ctx.moveTo(slice[0].x + slice[0].rx * geom.halfWidthTotal, slice[0].z + slice[0].rz * geom.halfWidthTotal);
    for (let i = 1; i < slice.length; i++) {
      ctx.lineTo(slice[i].x + slice[i].rx * geom.halfWidthTotal, slice[i].z + slice[i].rz * geom.halfWidthTotal);
    }
    for (let i = slice.length - 1; i >= 0; i--) {
      ctx.lineTo(slice[i].x - slice[i].rx * geom.halfWidthTotal, slice[i].z - slice[i].rz * geom.halfWidthTotal);
    }
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function flowIntensityColor(flow: number): string {
  const t = Math.max(0, Math.min(1, flow / 900));
  if (t < 0.33) return '#0ea5e9';
  if (t < 0.62) return '#6366f1';
  if (t < 0.85) return '#f59e0b';
  return '#dc2626';
}

function utilColor(utilPct: number): string {
  if (utilPct >= 92) return '#dc2626';
  if (utilPct >= 75) return '#f59e0b';
  if (utilPct >= 50) return '#0284c7';
  return '#10b981';
}

function getApproachForRoadDir(
  snapshot: SimulationSnapshot,
  geom: RoadGeometry,
  dir: 'forward' | 'backward',
) {
  const nodeId = dir === 'forward' ? geom.toNode.id : geom.fromNode.id;
  const inter = snapshot.intersections.find((i) => i.nodeId === nodeId);
  if (!inter) return null;
  return inter.approaches.find((a) => a.roadId === geom.road.id) ?? null;
}

function drawSiteDisplayOverlay2D(
  ctx: CanvasRenderingContext2D,
  geom: RoadGeometry,
  snapshot: SimulationSnapshot,
  mode: SiteDisplayMode,
  px: number,
): void {
  const losMap = snapshot.laneLOS;
  if (!losMap) return;
  const { road, trimFrom, trimTo, medianHalf, sideSign, length } = geom;
  const startD = trimFrom;
  const endD = length - trimTo;
  if (endD <= startD) return;
  const slice = getRoadSliceSamples(geom, startD, endD, geom.isCurved ? 3.5 : 50);
  if (slice.length < 2) return;

  ctx.save();
  for (const dir of ['forward', 'backward'] as const) {
    const layout = getRoadLaneLayout(road, dir);
    const dSign = dir === 'forward' ? 1 : -1;
    const approach = getApproachForRoadDir(snapshot, geom, dir);
    const appVol = approach?.volumeVph ?? (dir === 'forward' ? road.volumeForward : road.volumeBackward);
    const nLanes = Math.max(1, layout.entries.length);
    const laneWeights: number[] = layout.entries.map((e) => (e.config.control === 'closed' ? 0 : e.config.control === 'bus_only' || e.config.control === 'bike' ? 0.35 : e.index === 0 ? 1.08 : 0.94));
    const wSum = Math.max(0.01, laneWeights.reduce((a, b) => a + b, 0));
    const maxFlow = Math.max(1, ...laneWeights.map((w) => (appVol * w) / wSum));

    for (let i = 0; i < layout.entries.length; i++) {
      const entry = layout.entries[i];
      const res = losMap[`${road.id}:${dir}:${entry.index}`];
      if (!res) continue;
      const laneFlow = Math.round((appVol * laneWeights[i]) / wSum);
      const utilPct = Math.round((laneFlow / maxFlow) * 100);

      let color = res.color;
      if (mode === 'approach' && approach) color = LOS_COLORS[approach.los].hex;
      else if (mode === 'lane_flows') color = flowIntensityColor(laneFlow);
      else if (mode === 'lane_util') color = res.isClosed ? '#64748b' : utilColor(utilPct);
      else if (mode === 'demand_arrival') {
        const capRatio = approach ? approach.vcRatio : laneFlow / 1200;
        color = capRatio > 1 ? '#dc2626' : capRatio > 0.85 ? '#f59e0b' : capRatio > 0.6 ? '#0284c7' : '#10b981';
      } else if (mode === 'movement' || mode === 'movement_flows') {
        color = '#1e293b';
      }

      const innerLat = sideSign * dSign * (medianHalf + entry.innerEdge + 0.08);
      const outerLat = sideSign * dSign * (medianHalf + entry.outerEdge - 0.08);

      ctx.fillStyle = color;
      ctx.globalAlpha = res.isClosed ? 0.65 : mode === 'movement' || mode === 'movement_flows' ? 0.45 : 0.90;
      ctx.beginPath();
      ctx.moveTo(slice[0].x + slice[0].rx * innerLat, slice[0].z + slice[0].rz * innerLat);
      for (let s = 1; s < slice.length; s++) {
        ctx.lineTo(slice[s].x + slice[s].rx * innerLat, slice[s].z + slice[s].rz * innerLat);
      }
      for (let s = slice.length - 1; s >= 0; s--) {
        ctx.lineTo(slice[s].x + slice[s].rx * outerLat, slice[s].z + slice[s].rz * outerLat);
      }
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = 'rgba(15, 23, 42, 0.28)';
      ctx.lineWidth = Math.max(0.12, px * 0.75);
      ctx.globalAlpha = 1;
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawSiteDisplayBadges2D(
  ctx: CanvasRenderingContext2D,
  geom: RoadGeometry,
  snapshot: SimulationSnapshot,
  mode: SiteDisplayMode,
  zoom: number,
): void {
  const losMap = snapshot.laneLOS;
  if (!losMap || geom.usableLength < 14) return;
  if (mode === 'movement' || mode === 'movement_flows') return;

  const { road, trimFrom, trimTo, medianHalf, sideSign, length } = geom;
  const midD = (trimFrom + (length - trimTo)) * 0.5;
  const mp = sampleRoadAt(geom, midD);
  let angle = mp.heading;
  if (angle > Math.PI * 0.5 || angle < -Math.PI * 0.5) angle += Math.PI;

  ctx.save();
  for (const dir of ['forward', 'backward'] as const) {
    const layout = getRoadLaneLayout(road, dir);
    const dSign = dir === 'forward' ? 1 : -1;
    const approach = getApproachForRoadDir(snapshot, geom, dir);
    const appVol = approach?.volumeVph ?? (dir === 'forward' ? road.volumeForward : road.volumeBackward);
    const demVol = approach?.demandVph ?? (dir === 'forward' ? road.volumeForward : road.volumeBackward);

    if (mode === 'approach' || mode === 'demand_arrival') {
      const midLat = sideSign * dSign * (medianHalf + layout.totalWidth * 0.5);
      const bx = mp.x + mp.rx * midLat;
      const bz = mp.z + mp.rz * midLat;
      const text =
        mode === 'approach'
          ? `${approach?.directionLabel ?? (dir === 'forward' ? 'FWD' : 'BWD')} · LOS ${approach?.los ?? 'A'} · ${approach ? approach.controlDelay.toFixed(1) : '0.0'}s · v/c ${approach ? approach.vcRatio.toFixed(2) : '0.00'}`
          : `D:${demVol} / A:${appVol} vph`;
      const fontSize = Math.max(1.4, Math.min(2.3, 1.9));
      ctx.save();
      ctx.translate(bx, bz);
      ctx.rotate(angle);
      ctx.font = `700 ${fontSize}px "IBM Plex Mono", monospace`;
      const tw = ctx.measureText(text).width;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.80)';
      ctx.beginPath();
      ctx.roundRect(-(tw * 0.5 + 0.8), -fontSize * 0.8, tw + 1.6, fontSize * 1.6, 0.55);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, 0, 0.05);
      ctx.restore();
      continue;
    }

    const laneWeights: number[] = layout.entries.map((e) => (e.config.control === 'closed' ? 0 : e.config.control === 'bus_only' || e.config.control === 'bike' ? 0.35 : e.index === 0 ? 1.08 : 0.94));
    const wSum = Math.max(0.01, laneWeights.reduce((a, b) => a + b, 0));
    const maxFlow = Math.max(1, ...laneWeights.map((w) => (appVol * w) / wSum));

    for (let i = 0; i < layout.entries.length; i++) {
      const entry = layout.entries[i];
      const res = losMap[`${road.id}:${dir}:${entry.index}`];
      if (!res) continue;
      const laneFlow = Math.round((appVol * laneWeights[i]) / wSum);
      const utilPct = Math.round((laneFlow / maxFlow) * 100);
      const centerLat = sideSign * dSign * (medianHalf + (entry.innerEdge + entry.outerEdge) * 0.5);
      const bx = mp.x + mp.rx * centerLat;
      const bz = mp.z + mp.rz * centerLat;

      let text: string = res.los;
      if (res.isClosed) text = 'X';
      else if (mode === 'los') text = zoom >= 3.2 ? `${res.los} ${res.controlDelay.toFixed(0)}s` : res.los;
      else if (mode === 'lane') text = zoom >= 3.6 ? `${laneFlow}|${res.vcRatio.toFixed(2)}|${res.los}` : `${res.los}`;
      else if (mode === 'lane_flows') text = `${laneFlow}`;
      else if (mode === 'lane_util') text = `${utilPct}%`;

      const fontSize = Math.max(1.2, Math.min(2.0, entry.width * 0.42));
      ctx.save();
      ctx.translate(bx, bz);
      ctx.rotate(angle);
      ctx.font = `700 ${fontSize}px "IBM Plex Mono", monospace`;
      const tw = ctx.measureText(text).width;
      const padX = fontSize * 0.42;
      const boxH = fontSize * 1.42;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.74)';
      ctx.beginPath();
      ctx.roundRect(-(tw * 0.5 + padX), -boxH * 0.5, tw + padX * 2, boxH, boxH * 0.35);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, 0, 0.05);
      ctx.restore();
    }
  }
  ctx.restore();
}

function drawMovementDisplays2D(
  ctx: CanvasRenderingContext2D,
  sim: TrafficSimulation,
  snapshot: SimulationSnapshot,
  mode: SiteDisplayMode,
  zoom: number,
): void {
  for (const inter of snapshot.intersections) {
    const node = sim.network.nodes.find((n) => n.id === inter.nodeId);
    if (!node) continue;
    for (const a of inter.approaches) {
      const geom = sim.geoms.get(a.roadId);
      if (!geom) continue;
      const isFwd = geom.road.toNodeId === node.id;
      const split = isFwd ? geom.road.turnSplitForward : geom.road.turnSplitBackward;
      const sumSplit = Math.max(1, split.left + split.through + split.right);
      const dEdge = isFwd ? geom.length - geom.trimTo - 2.5 : geom.trimFrom + 2.5;
      const sp = sampleRoadAt(geom, dEdge);
      const dirSign = isFwd ? 1 : -1;
      const midLat = geom.sideSign * dirSign * (geom.medianHalf + (isFwd ? geom.forwardWidth : geom.backwardWidth) * 0.5);
      const ax = sp.x + sp.rx * midLat;
      const az = sp.z + sp.rz * midLat;
      const inHeading = sp.heading + (isFwd ? 0 : Math.PI);

      const mvs: [string, number, number][] = [
        ['L', Math.round((a.volumeVph * split.left) / sumSplit), -0.55],
        ['T', Math.round((a.volumeVph * split.through) / sumSplit), 0],
        ['R', Math.round((a.volumeVph * split.right) / sumSplit), 0.55],
      ];

      ctx.save();
      ctx.translate(ax, az);
      ctx.rotate(inHeading);
      for (const [label, flow, angOffset] of mvs) {
        if (flow <= 0) continue;
        const len = Math.max(3.5, Math.min(11, 3 + (flow / 400) * 6));
        ctx.save();
        ctx.rotate(angOffset);
        ctx.strokeStyle = mode === 'movement' ? LOS_COLORS[a.los].hex : flowIntensityColor(flow);
        ctx.lineWidth = Math.max(0.55, Math.min(1.6, 0.45 + flow / 500));
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(len, 0);
        ctx.stroke();
        ctx.fillStyle = ctx.strokeStyle;
        ctx.beginPath();
        ctx.moveTo(len + 1.1, 0);
        ctx.lineTo(len - 0.6, -0.8);
        ctx.lineTo(len - 0.6, 0.8);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();

      const tag = `L:${Math.round((a.volumeVph * split.left) / sumSplit)} T:${Math.round((a.volumeVph * split.through) / sumSplit)} R:${Math.round((a.volumeVph * split.right) / sumSplit)}`;
      drawPillTag(ctx, ax, az, tag, '#0f172a', '#ffffff', zoom, LOS_COLORS[a.los].hex);
    }
  }
}

function traceContour(ctx: CanvasRenderingContext2D, pts: { x: number; z: number }[]): void {
  if (pts.length < 3) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].z);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i].x, pts[i].z);
  }
  ctx.closePath();
}

function drawIntersectionPad(
  ctx: CanvasRenderingContext2D,
  node: IntersectionNode,
  sim: TrafficSimulation,
  isSelected: boolean,
): void {
  ctx.save();
  if (node.controlType === 'roundabout') {
    const outerR = (node.roundaboutRadius ?? 11.5) + (node.roundaboutLanes ?? 2) * 3.8 + 1.8;
    // Outer sidewalk apron
    ctx.fillStyle = isSelected ? '#93c5fd' : '#cbd5e1';
    ctx.beginPath();
    ctx.arc(node.x, node.z, outerR + 2.0, 0, Math.PI * 2);
    ctx.fill();
    // Asphalt circulatory ring
    ctx.fillStyle = '#333b48';
    ctx.beginPath();
    ctx.arc(node.x, node.z, outerR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  const asphaltContour = computeBellMouthContour(node, sim.geoms.values(), 0, 14);
  const curbContour = computeBellMouthContour(node, sim.geoms.values(), 0.35, 14);
  const apronContour = computeBellMouthContour(node, sim.geoms.values(), 1.85, 14);

  if (asphaltContour && curbContour && apronContour) {
    // 1. Outer sidewalk / concrete verge apron (concentric bell mouth)
    ctx.fillStyle = isSelected ? '#bfdbfe' : '#cbd5e1';
    traceContour(ctx, apronContour.points);
    ctx.fill();

    // 2. Inner raised kerb lip ring
    ctx.fillStyle = isSelected ? '#93c5fd' : '#e2e8f0';
    traceContour(ctx, curbContour.points);
    ctx.fill();

    // 3. Bell-mouth asphalt carriageway flare
    ctx.fillStyle = '#333b48';
    traceContour(ctx, asphaltContour.points);
    ctx.fill();

    // 4. Crisp concrete kerb return edge stroke along every curved corner return
    ctx.strokeStyle = isSelected ? '#2563eb' : '#94a3b8';
    ctx.lineWidth = isSelected ? 0.35 : 0.22;
    for (const c of curbContour.corners) {
      if (c.points.length < 2) continue;
      ctx.beginPath();
      ctx.moveTo(c.points[0].x, c.points[0].z);
      for (let i = 1; i < c.points.length; i++) {
        ctx.lineTo(c.points[i].x, c.points[i].z);
      }
      ctx.stroke();
    }

    // 5. Painted white channelizing edge line wrapping cleanly around each bell-mouth return
    ctx.strokeStyle = 'rgba(255,255,255,0.68)';
    ctx.lineWidth = 0.22;
    for (const c of asphaltContour.corners) {
      if (c.isStraight || c.points.length < 2) continue;
      ctx.beginPath();
      ctx.moveTo(c.points[0].x, c.points[0].z);
      for (let i = 1; i < c.points.length; i++) {
        ctx.lineTo(c.points[i].x, c.points[i].z);
      }
      ctx.stroke();
    }

    // 6. Tactile drop-curb pedestrian warning ramps (warm buff paving at curved bell-mouth noses)
    if (node.tactileCurbs !== false) {
      for (const c of apronContour.corners) {
        if (c.isStraight || c.points.length < 4) continue;
        const midIdx = Math.floor(c.points.length / 2);
        const mp = c.points[midIdx];
        const prev = c.points[Math.max(0, midIdx - 1)];
        const next = c.points[Math.min(c.points.length - 1, midIdx + 1)];
        const tangAng = Math.atan2(next.z - prev.z, next.x - prev.x);
        ctx.save();
        ctx.translate(mp.x, mp.z);
        ctx.rotate(tangAng);
        ctx.fillStyle = '#eab308';
        ctx.globalAlpha = 0.72;
        ctx.fillRect(-1.1, -0.45, 2.2, 0.9);
        ctx.fillStyle = '#a16207';
        for (let dx = -0.75; dx <= 0.75; dx += 0.5) {
          ctx.beginPath();
          ctx.arc(dx, -0.18, 0.08, 0, Math.PI * 2);
          ctx.arc(dx, 0.18, 0.08, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    // 7. Engineering kerb return radius callout when node is selected
    if (isSelected) {
      const sampleCorner = asphaltContour.corners.find((c) => !c.isStraight && c.radius > 1);
      if (sampleCorner) {
        const midPt = sampleCorner.points[Math.floor(sampleCorner.points.length / 2)];
        ctx.strokeStyle = 'rgba(37,99,235,0.65)';
        ctx.lineWidth = 0.16;
        ctx.setLineDash([0.7, 0.7]);
        ctx.beginPath();
        ctx.moveTo(sampleCorner.center.x, sampleCorner.center.z);
        ctx.lineTo(midPt.x, midPt.z);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#1d4ed8';
        ctx.beginPath();
        ctx.arc(sampleCorner.center.x, sampleCorner.center.z, 0.35, 0, Math.PI * 2);
        ctx.fill();
        ctx.font = '600 1.9px "IBM Plex Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(
          `R${sampleCorner.radius.toFixed(1)}m`,
          (sampleCorner.center.x + midPt.x) * 0.5,
          (sampleCorner.center.z + midPt.z) * 0.5 - 1.2,
        );
      }
    }
  } else {
    const r = getNodeClearance(node, sim.network) + 0.4;
    ctx.fillStyle = isSelected ? '#93c5fd' : '#cbd5e1';
    ctx.beginPath();
    ctx.roundRect(node.x - r - 1.6, node.z - r - 1.6, (r + 1.6) * 2, (r + 1.6) * 2, node.cornerRadius + 1.6);
    ctx.fill();

    ctx.fillStyle = '#333b48';
    ctx.beginPath();
    ctx.roundRect(node.x - r, node.z - r, r * 2, r * 2, node.cornerRadius);
    ctx.fill();
  }
  ctx.restore();
}

function drawRoundaboutDetails(
  ctx: CanvasRenderingContext2D,
  node: IntersectionNode,
  handedness: 'RHD' | 'LHD',
  px: number,
): void {
  const inner = node.roundaboutRadius ?? 11.5;
  const lanes = node.roundaboutLanes ?? 2;
  ctx.save();
  // Circulatory lane divider
  if (lanes >= 2) {
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = Math.max(0.18, px);
    ctx.setLineDash([2.8, 2.8]);
    ctx.beginPath();
    ctx.arc(node.x, node.z, inner + 3.8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  // Circulatory direction arrows
  ctx.strokeStyle = 'rgba(255,255,255,0.5)';
  ctx.lineWidth = 0.25;
  const dir = handedness === 'LHD' ? 1 : -1;
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const rad = inner + lanes * 1.9;
    const ax = node.x + Math.cos(a) * rad;
    const az = node.z + Math.sin(a) * rad;
    ctx.save();
    ctx.translate(ax, az);
    ctx.rotate(a + (dir * Math.PI) / 2);
    ctx.beginPath();
    ctx.moveTo(-1.4, 0);
    ctx.lineTo(1.2, 0);
    ctx.moveTo(0.4, -0.6);
    ctx.lineTo(1.2, 0);
    ctx.lineTo(0.4, 0.6);
    ctx.stroke();
    ctx.restore();
  }

  // Apron ring (truck mountable pavers)
  ctx.fillStyle = '#94a3b8';
  ctx.beginPath();
  ctx.arc(node.x, node.z, inner, 0, Math.PI * 2);
  ctx.fill();
  // Curb edge
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 0.4;
  ctx.stroke();

  // Landscaped green central island
  ctx.fillStyle = '#4d7c0f';
  ctx.beginPath();
  ctx.arc(node.x, node.z, Math.max(2, inner - 1.8), 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#65a30d';
  ctx.beginPath();
  ctx.arc(node.x, node.z, Math.max(1, inner - 3.2), 0, Math.PI * 2);
  ctx.fill();

  // Architectural centerpiece monument ring
  ctx.fillStyle = '#e2e8f0';
  ctx.beginPath();
  ctx.arc(node.x, node.z, Math.max(1.2, inner * 0.24), 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 0.25;
  ctx.stroke();
  ctx.restore();
}

function drawRoadMarkings(
  ctx: CanvasRenderingContext2D,
  geom: RoadGeometry,
  handedness: 'RHD' | 'LHD',
  standard: RoadStandard,
  showArrows: boolean,
  px: number,
  isRoadSelected = false,
  losMode = false,
): void {
  const { road, fromNode, toNode, trimFrom, trimTo, medianHalf, sideSign, length } = geom;
  const startD = trimFrom;
  const endD = length - trimTo;
  if (endD <= startD) return;
  const palette = getStandardLineColors(standard);

  ctx.save();
  for (const dir of ['forward', 'backward'] as const) {
    const layout = getRoadLaneLayout(road, dir);
    const dSign = dir === 'forward' ? 1 : -1;

    // Individual lane control tints (bus / bike / hov / closed / turn_bay) & storage length pockets
    for (const entry of layout.entries) {
      const ctrl = entry.config.control ?? 'open';
      const innerLat = sideSign * dSign * (medianHalf + entry.innerEdge);
      const outerLat = sideSign * dSign * (medianHalf + entry.outerEdge);
      const centerLat = (innerLat + outerLat) * 0.5;
      const laneW = entry.width;

      if (!losMode && (ctrl === 'bus_only' || ctrl === 'bike' || ctrl === 'hov' || ctrl === 'closed' || ctrl === 'stop' || ctrl === 'yield' || ctrl === 'signal')) {
        const tint =
          ctrl === 'bus_only'
            ? 'rgba(190, 18, 60, 0.24)'
            : ctrl === 'bike'
              ? 'rgba(5, 150, 105, 0.26)'
              : ctrl === 'hov'
                ? 'rgba(37, 99, 235, 0.20)'
                : ctrl === 'closed'
                  ? 'rgba(220, 38, 38, 0.28)'
                  : ctrl === 'stop'
                    ? 'rgba(220, 38, 38, 0.16)'
                    : ctrl === 'yield'
                      ? 'rgba(245, 158, 11, 0.18)'
                      : 'rgba(22, 163, 74, 0.14)';
        const slice = getRoadSliceSamples(geom, startD, endD, geom.isCurved ? 4 : 50);
        if (slice.length >= 2) {
          ctx.fillStyle = tint;
          ctx.beginPath();
          ctx.moveTo(slice[0].x + slice[0].rx * innerLat, slice[0].z + slice[0].rz * innerLat);
          for (let i = 1; i < slice.length; i++) {
            ctx.lineTo(slice[i].x + slice[i].rx * innerLat, slice[i].z + slice[i].rz * innerLat);
          }
          for (let i = slice.length - 1; i >= 0; i--) {
            ctx.lineTo(slice[i].x + slice[i].rx * outerLat, slice[i].z + slice[i].rz * outerLat);
          }
          ctx.closePath();
          ctx.fill();
        }
        // Subtle mid-lane stencil mark (includes G/g/Y/R signal code overrides!)
        if (geom.usableLength > 18) {
          const midD = dir === 'forward' ? startD + geom.usableLength * 0.48 : endD - geom.usableLength * 0.48;
          const mp = sampleRoadAt(geom, midD);
          ctx.save();
          ctx.translate(mp.x + mp.rx * centerLat, mp.z + mp.rz * centerLat);
          ctx.rotate(mp.heading + (dir === 'backward' ? Math.PI : 0));
          ctx.fillStyle =
            ctrl === 'closed' || ctrl === 'stop'
              ? '#fca5a5'
              : ctrl === 'yield'
                ? '#fde68a'
                : 'rgba(255,255,255,0.82)';
          ctx.font = `700 ${Math.min(1.4, laneW * 0.42)}px "IBM Plex Mono", monospace`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          const lbl =
            ctrl === 'bus_only'
              ? 'BUS'
              : ctrl === 'bike'
                ? 'BIKE'
                : ctrl === 'hov'
                  ? 'HOV'
                  : ctrl === 'closed'
                    ? '✕'
                    : ctrl === 'stop'
                      ? 'STOP'
                      : ctrl === 'yield'
                        ? 'YLD'
                        : entry.config.signalCode && entry.config.signalCode !== 'auto'
                          ? entry.config.signalCode
                          : 'SIG';
          ctx.fillText(lbl, 0, 0);
          ctx.restore();
        }
      }

      // Dedicated turn-bay storage pocket line when storageLength > 0
      const storage = entry.config.storageLength ?? 0;
      if (storage > 2 && endD - startD > 10) {
        const bayLen = Math.min(geom.usableLength - 4, storage);
        const bayStart = dir === 'forward' ? endD - bayLen : startD;
        const bayEnd = dir === 'forward' ? endD : startD + bayLen;
        ctx.strokeStyle = 'rgba(255,255,255,0.88)';
        ctx.lineWidth = Math.max(0.22, px * 1.3);
        ctx.setLineDash([]);
        strokeRoadCurveLine(ctx, geom, bayStart, bayEnd, entry.index === 0 ? outerLat : innerLat);
      }
    }

    const outerLat = sideSign * dSign * (medianHalf + layout.totalWidth);
    ctx.strokeStyle = palette.edgeLine;
    ctx.globalAlpha = standard === 'SADC' ? 0.9 : 0.72;
    ctx.lineWidth = Math.max(0.22, px * 1.15);
    strokeRoadCurveLine(ctx, geom, startD, endD, outerLat);
    ctx.globalAlpha = 1;

    ctx.strokeStyle = palette.laneDivider;
    ctx.globalAlpha = 0.72;
    ctx.lineWidth = Math.max(0.14, px * 0.9);
    ctx.setLineDash([3.0, 4.2]);
    for (let l = 1; l < layout.entries.length; l++) {
      const lat = sideSign * dSign * (medianHalf + layout.entries[l].innerEdge);
      strokeRoadCurveLine(ctx, geom, startD, endD, lat);
    }
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }

  const drawEndControls = (end: 'from' | 'to') => {
    const node = end === 'from' ? fromNode : toNode;
    if (node.controlType === 'external') return;
    const inboundDir: 'forward' | 'backward' = end === 'to' ? 'forward' : 'backward';
    const dPos = end === 'to' ? endD : startD;
    const hasCW = end === 'to' ? road.hasCrosswalkTo : road.hasCrosswalkFrom;
    const outSign = end === 'to' ? 1 : -1;

    if (hasCW && node.controlType !== 'roundabout') {
      const cwPt = sampleRoadAt(geom, dPos + outSign * 2.1);
      const hw = geom.halfWidthTotal - road.shoulderWidth * 0.5;
      ctx.fillStyle = 'rgba(248,250,252,0.88)';
      for (let lat = -hw + 0.6; lat <= hw - 0.6; lat += 1.35) {
        ctx.save();
        ctx.translate(cwPt.x + cwPt.rx * lat, cwPt.z + cwPt.rz * lat);
        ctx.rotate(cwPt.heading);
        ctx.fillRect(-1.4, -0.35, 2.8, 0.7);
        ctx.restore();
      }
    }

    const layout = getRoadLaneLayout(road, inboundDir);
    const inLanes = layout.entries.length;
    const dSign = inboundDir === 'forward' ? 1 : -1;
    const latA = sideSign * dSign * medianHalf;
    const latB = sideSign * dSign * (medianHalf + layout.totalWidth);
    const stopSetback = Math.max(0, end === 'to' ? (road.stopLineOffsetTo ?? 0) : (road.stopLineOffsetFrom ?? 0));
    const barPt = sampleRoadAt(geom, dPos - outSign * (0.35 + stopSetback));
    if (node.controlType === 'roundabout' || node.controlType === 'yield') {
      ctx.strokeStyle = palette.stopLine;
      ctx.lineWidth = 0.45;
      ctx.setLineDash([0.8, 0.8]);
    } else {
      ctx.strokeStyle = isRoadSelected ? '#38bdf8' : palette.stopLine;
      ctx.lineWidth = isRoadSelected ? 0.8 : 0.65;
      ctx.setLineDash([]);
    }
    ctx.beginPath();
    ctx.moveTo(barPt.x + barPt.rx * latA, barPt.z + barPt.rz * latA);
    ctx.lineTo(barPt.x + barPt.rx * latB, barPt.z + barPt.rz * latB);
    ctx.stroke();
    ctx.setLineDash([]);

    // Draggable stop-line handle when this road is selected
    if (isRoadSelected) {
      const midLat = (latA + latB) * 0.5;
      ctx.fillStyle = '#0284c7';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(0.25, px * 1.6);
      ctx.beginPath();
      ctx.arc(barPt.x + barPt.rx * midLat, barPt.z + barPt.rz * midLat, Math.max(1.2, px * 5.2), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    if (showArrows && geom.usableLength > 18) {
      const primaryS = geom.usableLength - 9.5;
      const drawAt = (arrowS: number) => {
        for (let l = 0; l < inLanes; l++) {
          const ap = roadLaneToWorld(geom, inboundDir, l, arrowS);
          const allowed = getLaneAllowedMovements(road, inboundDir, l, handedness);
          const kind = getLaneArrowCode(allowed);
          drawTurnArrow(ctx, ap.x, ap.z, ap.heading, kind);
        }
      };
      drawAt(primaryS);
      if (geom.usableLength > 52) {
        drawAt(geom.usableLength - 28);
      }
    }
  };

  drawEndControls('to');
  drawEndControls('from');
  ctx.restore();
}

function drawTurnArrow(
  ctx: CanvasRenderingContext2D,
  x: number,
  z: number,
  heading: number,
  kind: LaneArrowCode,
): void {
  ctx.save();
  ctx.translate(x, z);
  ctx.rotate(heading);
  ctx.strokeStyle = 'rgba(255,255,255,0.78)';
  ctx.lineWidth = 0.28;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const hasT = kind === 'T' || kind === 'LT' || kind === 'RT' || kind === 'LTR';
  const hasL = kind === 'L' || kind === 'LT' || kind === 'LR' || kind === 'LTR';
  const hasR = kind === 'R' || kind === 'RT' || kind === 'LR' || kind === 'LTR';

  // Stem
  ctx.beginPath();
  ctx.moveTo(-1.8, 0);
  ctx.lineTo(hasT ? 0.8 : 0.2, 0);
  ctx.stroke();

  if (hasT) {
    ctx.beginPath();
    ctx.moveTo(0.5, 0);
    ctx.lineTo(1.75, 0);
    ctx.moveTo(1.05, -0.55);
    ctx.lineTo(1.75, 0);
    ctx.lineTo(1.05, 0.55);
    ctx.stroke();
  }
  if (hasL) {
    ctx.beginPath();
    ctx.moveTo(-0.2, 0);
    ctx.quadraticCurveTo(0.2, -0.2, 0.2, -1.05);
    ctx.moveTo(-0.25, -0.65);
    ctx.lineTo(0.2, -1.05);
    ctx.lineTo(0.65, -0.65);
    ctx.stroke();
  }
  if (hasR) {
    ctx.beginPath();
    ctx.moveTo(-0.2, 0);
    ctx.quadraticCurveTo(0.2, 0.2, 0.2, 1.05);
    ctx.moveTo(-0.25, 0.65);
    ctx.lineTo(0.2, 1.05);
    ctx.lineTo(0.65, 0.65);
    ctx.stroke();
  }
  ctx.restore();
}

function drawRoadMedian(
  ctx: CanvasRenderingContext2D,
  geom: RoadGeometry,
  handedness: 'RHD' | 'LHD',
  standard: RoadStandard,
  px: number,
): void {
  const { road, trimFrom, trimTo, length, medianHalf } = geom;
  const palette = getStandardLineColors(standard);
  if (road.medianType === 'none') {
    ctx.strokeStyle = standard === 'SADC' ? palette.noOvertakeCenter : handedness === 'RHD' ? '#f59e0b' : 'rgba(255,255,255,0.8)';
    ctx.lineWidth = Math.max(0.22, px * 1.1);
    strokeRoadCurveLine(ctx, geom, trimFrom, length - trimTo, 0);
    return;
  }

  const startD = trimFrom + 1.0;
  const endD = length - trimTo - 1.0;
  if (endD <= startD) return;
  ctx.save();

  if (road.medianType === 'painted') {
    ctx.strokeStyle = handedness === 'RHD' ? '#f59e0b' : '#f8fafc';
    ctx.lineWidth = Math.max(0.2, px);
    strokeRoadCurveLine(ctx, geom, startD, endD, -medianHalf * 0.55);
    strokeRoadCurveLine(ctx, geom, startD, endD, medianHalf * 0.55);
  } else if (road.medianType === 'twltl') {
    drawRoadRibbonFill(ctx, geom, startD, endD, medianHalf, 'rgba(255,255,255,0.08)');
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = Math.max(0.16, px);
    strokeRoadCurveLine(ctx, geom, startD, endD, -medianHalf);
    strokeRoadCurveLine(ctx, geom, startD, endD, medianHalf);
    ctx.setLineDash([2.2, 2.2]);
    strokeRoadCurveLine(ctx, geom, startD, endD, 0);
    ctx.setLineDash([]);
  } else if (road.medianType === 'raised') {
    drawRoadRibbonFill(ctx, geom, startD, endD, medianHalf, '#cbd5e1');
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 0.2;
    strokeRoadCurveLine(ctx, geom, startD, endD, -medianHalf);
    strokeRoadCurveLine(ctx, geom, startD, endD, medianHalf);
  } else if (road.medianType === 'landscaped') {
    drawRoadRibbonFill(ctx, geom, startD, endD, medianHalf, '#cbd5e1');
    const inset = Math.min(0.4, medianHalf * 0.25);
    const land = road.medianLandscaping ?? 'trees';
    if (land !== 'none') {
      drawRoadRibbonFill(ctx, geom, startD + 0.4, endD - 0.4, Math.max(0.2, medianHalf - inset), '#4d7c0f');
    }
    if (land === 'trees' || land === 'bushes' || land === 'mixed') {
      const spacing = Math.max(8, land === 'bushes' ? medianHalf * 3.5 : medianHalf * 6);
      const treeR = Math.min(1.6, Math.max(0.65, medianHalf * (land === 'bushes' ? 0.52 : 0.78)));
      let idx = 0;
      for (let d = startD + spacing * 0.5; d < endD - 4; d += spacing) {
        const tp = sampleRoadAt(geom, d);
        const isBush = land === 'bushes' || (land === 'mixed' && idx % 2 === 1);
        const rr = isBush ? treeR * 0.7 : treeR;
        ctx.fillStyle = isBush ? '#4d7c0f' : '#3f6212';
        ctx.beginPath();
        ctx.arc(tp.x, tp.z, rr, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#65a30d';
        ctx.beginPath();
        ctx.arc(tp.x - rr * 0.2, tp.z - rr * 0.2, rr * 0.65, 0, Math.PI * 2);
        ctx.fill();
        idx++;
      }
    }
  }
  // Bullnose end rounding for raised / landscaped medians
  if ((road.medianType === 'raised' || road.medianType === 'landscaped') && medianHalf >= 0.4) {
    const bullR = Math.min(medianHalf, Math.max(0.35, road.medianEndRadius ?? medianHalf));
    for (const d of [startD, endD]) {
      const ep = sampleRoadAt(geom, d);
      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.arc(ep.x, ep.z, bullR, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 0.16;
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawAutoSplitter(ctx: CanvasRenderingContext2D, geom: RoadGeometry, end: 'from' | 'to'): void {
  const dist = end === 'to' ? geom.length - geom.trimTo - 6.5 : geom.trimFrom + 6.5;
  const pt = sampleRoadAt(geom, dist);
  const ang = pt.heading + (end === 'to' ? 0 : Math.PI);
  ctx.save();
  ctx.translate(pt.x, pt.z);
  ctx.rotate(ang);
  // Triangular/teardrop concrete splitter island
  ctx.fillStyle = '#cbd5e1';
  ctx.beginPath();
  ctx.moveTo(5.2, -1.6);
  ctx.lineTo(5.2, 1.6);
  ctx.lineTo(-4.8, 0.45);
  ctx.quadraticCurveTo(-5.6, 0, -4.8, -0.45);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 0.2;
  ctx.stroke();
  // Diagonal hazard stripes
  ctx.strokeStyle = '#f59e0b';
  ctx.lineWidth = 0.22;
  for (let x = -2.5; x <= 4.0; x += 1.6) {
    ctx.beginPath();
    ctx.moveTo(x, -0.6);
    ctx.lineTo(x + 0.6, 0.6);
    ctx.stroke();
  }
  ctx.restore();
}

function drawTrafficIsland(
  ctx: CanvasRenderingContext2D,
  island: TrafficIsland,
  isSelected: boolean,
  px: number,
): void {
  ctx.save();
  ctx.translate(island.x, island.z);
  ctx.rotate(island.rotation);

  const hl = island.length * 0.5;
  const hw = island.width * 0.5;
  const r = Math.min(hl, hw, Math.max(0.3, island.cornerRadius ?? Math.min(hl, hw) * 0.8));

  const traceIslandShape = (pad = 0) => {
    const l = hl + pad;
    const w = hw + pad;
    const rr = Math.min(l, w, r + pad * 0.6);
    ctx.beginPath();
    if (island.shape === 'triangle') {
      ctx.moveTo(l, 0);
      ctx.quadraticCurveTo(l * 0.2, -w, -l, -w * 0.9);
      ctx.quadraticCurveTo(-l - rr * 0.25, 0, -l, w * 0.9);
      ctx.quadraticCurveTo(l * 0.2, w, l, 0);
      ctx.closePath();
    } else if (island.shape === 'teardrop') {
      ctx.moveTo(l, 0);
      ctx.quadraticCurveTo(l * 0.3, -w, -l * 0.3, -w * 0.55);
      ctx.quadraticCurveTo(-l, 0, -l * 0.3, w * 0.55);
      ctx.quadraticCurveTo(l * 0.3, w, l, 0);
      ctx.closePath();
    } else {
      ctx.roundRect(-l, -w, l * 2, w * 2, rr);
    }
  };

  // Selection ring
  if (isSelected) {
    ctx.strokeStyle = '#2563eb';
    ctx.lineWidth = Math.max(0.4, px * 2);
    traceIslandShape(0.8);
    ctx.stroke();
  }

  // Curb outer shell
  ctx.fillStyle = '#cbd5e1';
  traceIslandShape(0);
  ctx.fill();
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 0.22;
  ctx.stroke();

  // Inner surface fill
  const inset = 0.4;
  ctx.fillStyle =
    island.surface === 'landscaped'
      ? '#4d7c0f'
      : island.surface === 'pavers'
        ? '#94a3b8'
        : island.surface === 'striped'
          ? '#475569'
          : '#e2e8f0';
  ctx.beginPath();
  ctx.roundRect(-hl + inset, -hw + inset, Math.max(0.5, island.length - inset * 2), Math.max(0.5, island.width - inset * 2), Math.max(0.2, r - inset));
  ctx.fill();

  if (island.hasTrees && island.surface === 'landscaped') {
    const tr = Math.min(hw * 0.72, 1.35);
    ctx.fillStyle = '#3f6212';
    ctx.beginPath();
    ctx.arc(0, 0, tr, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#65a30d';
    ctx.beginPath();
    ctx.arc(-tr * 0.2, -tr * 0.2, tr * 0.6, 0, Math.PI * 2);
    ctx.fill();
  }

  if (island.hasBollards) {
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.arc(-hl + 0.8, 0, 0.28, 0, Math.PI * 2);
    ctx.arc(hl - 0.8, 0, 0.28, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawQueueBars(ctx: CanvasRenderingContext2D, sim: TrafficSimulation): void {
  for (const v of sim.vehicles) {
    if (v.speed >= 1.4 || v.inIntersectionId) continue;
    ctx.save();
    ctx.translate(v.x, v.z);
    ctx.rotate(v.heading);
    ctx.fillStyle = 'rgba(220, 38, 38, 0.26)';
    ctx.fillRect(-v.length * 0.62, -v.width * 0.72, v.length * 1.24, v.width * 1.44);
    ctx.restore();
  }
}

function drawVehicle2D(
  ctx: CanvasRenderingContext2D,
  v: VehicleState,
  simTime: number,
  isSelected: boolean,
  isManual: boolean,
  px: number,
  lightsOn = false,
): void {
  ctx.save();
  ctx.translate(v.x, v.z);
  ctx.rotate(v.heading);

  const hl = v.length * 0.5;
  const hw = v.width * 0.5;

  // Selection / Manual drive ring
  if (isSelected || isManual) {
    ctx.strokeStyle = isManual ? '#0ea5e9' : '#2563eb';
    ctx.lineWidth = Math.max(0.35, px * 2);
    ctx.beginPath();
    ctx.roundRect(-hl - 0.8, -hw - 0.8, v.length + 1.6, v.width + 1.6, 0.8);
    ctx.stroke();

    if (isManual) {
      ctx.fillStyle = '#0ea5e9';
      ctx.beginPath();
      ctx.moveTo(hl + 2.8, 0);
      ctx.lineTo(hl + 1.1, -0.9);
      ctx.lineTo(hl + 1.1, 0.9);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Ground shadow
  ctx.fillStyle = 'rgba(15, 23, 42, 0.3)';
  ctx.beginPath();
  ctx.roundRect(-hl + 0.22, -hw + 0.26, v.length, v.width, Math.min(0.45, hw * 0.45));
  ctx.fill();

  if (v.classId === 'truck_semi') {
    // Long trailer + gap + tractor cab
    const trailerL = v.length * 0.72;
    const cabL = v.length * 0.22;
    // Trailer
    ctx.fillStyle = '#f1f5f9';
    ctx.beginPath();
    ctx.roundRect(-hl, -hw, trailerL, v.width, 0.25);
    ctx.fill();
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 0.14;
    ctx.stroke();
    // Tractor cab
    ctx.fillStyle = v.color;
    ctx.beginPath();
    ctx.roundRect(hl - cabL, -hw * 0.94, cabL, v.width * 0.94, 0.35);
    ctx.fill();
    // Windshield
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(hl - cabL * 0.38, -hw * 0.76, cabL * 0.26, v.width * 0.76);
  } else if (v.classId === 'motorcycle' || v.classId === 'bicycle') {
    // Narrow frame + rider shoulders + helmet
    ctx.fillStyle = v.color;
    ctx.beginPath();
    ctx.roundRect(-hl, -hw * 0.45, v.length, v.width * 0.45, 0.25);
    ctx.fill();
    // Rider torso & helmet
    ctx.fillStyle = v.classId === 'bicycle' ? '#0f172a' : '#334155';
    ctx.beginPath();
    ctx.ellipse(-0.08, 0, v.length * 0.22, v.width * 0.48, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = v.color;
    ctx.beginPath();
    ctx.arc(0.05, 0, v.width * 0.36, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Standard / van / bus / box truck / taxi / emergency
    ctx.fillStyle = v.color;
    ctx.beginPath();
    ctx.roundRect(-hl, -hw, v.length, v.width, v.classId === 'bus' || v.classId === 'truck_su' ? 0.3 : 0.48);
    ctx.fill();
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.28)';
    ctx.lineWidth = 0.1;
    ctx.stroke();

    if (v.classId === 'bus') {
      // Transit bus windshield + roof AC pods
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(hl - 0.85, -hw * 0.86, 0.65, v.width * 0.86);
      ctx.fillStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.roundRect(-hl * 0.5, -hw * 0.55, v.length * 0.22, v.width * 0.55, 0.2);
      ctx.roundRect(hl * 0.1, -hw * 0.55, v.length * 0.22, v.width * 0.55, 0.2);
      ctx.fill();
    } else if (v.classId === 'truck_su') {
      // Cargo box vs cab
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(-hl + 0.15, -hw + 0.1, v.length * 0.68, v.width - 0.2);
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(hl - 0.9, -hw * 0.78, 0.55, v.width * 0.78);
    } else {
      // Windshield & rear glass
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.roundRect(hl * 0.14, -hw * 0.78, v.length * 0.18, v.width * 0.78, 0.15);
      ctx.fill();
      if (v.classId === 'car' || v.classId === 'taxi') {
        ctx.beginPath();
        ctx.roundRect(-hl * 0.56, -hw * 0.74, v.length * 0.13, v.width * 0.74, 0.15);
        ctx.fill();
      }
      if (v.classId === 'taxi') {
        ctx.fillStyle = '#111827';
        ctx.fillRect(-0.25, -0.35, 0.5, 0.7);
      }
      if (v.classId === 'emergency') {
        const flashRed = Math.floor(simTime * 7) % 2 === 0;
        ctx.fillStyle = flashRed ? '#ef4444' : '#3b82f6';
        ctx.fillRect(0.25, -hw * 0.6, 0.38, hw * 0.6);
        ctx.fillStyle = flashRed ? '#3b82f6' : '#ef4444';
        ctx.fillRect(0.25, 0, 0.38, hw * 0.6);
      }
    }
  }

  // Nighttime headlight cones projecting onto asphalt
  if (lightsOn) {
    const beamLen = v.classId === 'bicycle' ? 6.5 : 13.5;
    const beamGrad = ctx.createLinearGradient(hl, 0, hl + beamLen, 0);
    beamGrad.addColorStop(0, 'rgba(254, 249, 195, 0.42)');
    beamGrad.addColorStop(1, 'rgba(254, 249, 195, 0)');
    ctx.fillStyle = beamGrad;
    ctx.beginPath();
    ctx.moveTo(hl, -hw * 0.72);
    ctx.lineTo(hl + beamLen, -hw * 2.5);
    ctx.lineTo(hl + beamLen, hw * 2.5);
    ctx.lineTo(hl, hw * 0.72);
    ctx.closePath();
    ctx.fill();
  }

  // Headlights
  ctx.fillStyle = lightsOn ? '#fef08a' : '#fef9c3';
  ctx.fillRect(hl - 0.15, -hw * 0.72, 0.22, 0.3);
  ctx.fillRect(hl - 0.15, hw * 0.72 - 0.3, 0.22, 0.3);

  // Taillights / Brake lights glow
  if (v.braking || lightsOn) {
    ctx.fillStyle = v.braking ? '#ef4444' : 'rgba(220, 38, 38, 0.72)';
    const bh = v.braking ? 0.36 : 0.24;
    ctx.fillRect(-hl - 0.08, -hw * 0.74, v.braking ? 0.26 : 0.16, bh);
    ctx.fillRect(-hl - 0.08, hw * 0.74 - bh, v.braking ? 0.26 : 0.16, bh);
    if (lightsOn && v.braking) {
      ctx.fillStyle = 'rgba(239, 68, 68, 0.28)';
      ctx.beginPath();
      ctx.arc(-hl - 0.4, 0, hw * 1.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Blinking turn signal indicator
  if (v.signalFlash !== 'none' && Math.floor(simTime * 3.5) % 2 === 0) {
    const sy = v.signalFlash === 'left' ? -hw : hw;
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.arc(hl - 0.2, sy * 0.82, 0.24, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function drawControlIndicators(
  ctx: CanvasRenderingContext2D,
  node: IntersectionNode,
  sim: TrafficSimulation,
  snapshot: SimulationSnapshot,
  px: number,
): void {
  const statuses = snapshot.signalStates[node.id] || [];

  for (const geom of sim.geoms.values()) {
    const isTo = geom.toNode.id === node.id;
    const isFrom = geom.fromNode.id === node.id;
    if (!isTo && !isFrom) continue;
    const inDir: 'forward' | 'backward' = isTo ? 'forward' : 'backward';
    const dStop = isTo ? geom.length - geom.trimTo - 0.8 : geom.trimFrom + 0.8;
    const lanes = inDir === 'forward' ? geom.road.lanesForward : geom.road.lanesBackward;
    const midLat = getLaneLateralOffset(geom, inDir, Math.floor(lanes / 2), 0);
    const sp = sampleRoadAt(geom, dStop);
    const sx = sp.x + sp.rx * midLat;
    const sz = sp.z + sp.rz * midLat;

    const stopSetback = Math.max(0, isTo ? (geom.road.stopLineOffsetTo ?? 0) : (geom.road.stopLineOffsetFrom ?? 0));
    const dSig = isTo ? geom.length - geom.trimTo - 0.8 - stopSetback : geom.trimFrom + 0.8 + stopSetback;
    const spSig = sampleRoadAt(geom, dSig);
    const sxSig = spSig.x + spSig.rx * midLat;
    const szSig = spSig.z + spSig.rz * midLat;

    if (node.controlType === 'signal' || node.controlType === 'actuated') {
      const throughSt = statuses.find(
        (s) => s.roadId === geom.road.id && (s.movement === 'T' || s.movement === 'ALL'),
      );
      const laneCfg = (inDir === 'forward' ? geom.road.laneConfigsForward : geom.road.laneConfigsBackward)?.[Math.floor(lanes / 2)];
      const code: SignalCode =
        laneCfg?.signalCode && laneCfg.signalCode !== 'auto'
          ? laneCfg.signalCode
          : throughSt?.code ?? (throughSt?.state === 'green' ? 'G' : throughSt?.state === 'yellow' ? 'Y' : 'R');
      const fill =
        code === 'G'
          ? '#16a34a'
          : code === 'g'
            ? '#65a30d'
            : code === 'Y'
              ? '#eab308'
              : '#dc2626';

      ctx.save();
      // Draw crisp 3-lens Traffic Signal Housing (Red, Yellow, Green) beside the stopline — NOT a circle over the stopline
      const headLat = geom.sideSign * (inDir === 'forward' ? 1 : -1) * (geom.halfWidthTotal + 1.45);
      const hx = spSig.x + spSig.rx * headLat;
      const hz = spSig.z + spSig.rz * headLat;
      const faceAngle = spSig.heading + (inDir === 'forward' ? Math.PI * 0.5 : -Math.PI * 0.5);
      ctx.translate(hx, hz);
      ctx.rotate(faceAngle);

      // Signal mast arm bar linking pole to stop line edge
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 0.32;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, 1.5);
      ctx.stroke();

      // Dark rectangular housing with 3 stacked lenses (Red, Yellow, Green)
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 0.14;
      ctx.beginPath();
      ctx.roundRect(-1.15, -2.9, 2.3, 5.2, 0.45);
      ctx.fill();
      ctx.stroke();

      const lenses: { y: number; active: boolean; onColor: string; offColor: string; glyph?: string }[] = [
        { y: -1.75, active: code === 'R', onColor: '#ef4444', offColor: '#450a0a' },
        { y: -0.3, active: code === 'Y', onColor: '#facc15', offColor: '#422006' },
        { y: 1.15, active: code === 'G' || code === 'g', onColor: code === 'g' ? '#84cc16' : '#22c55e', offColor: '#052e16', glyph: code === 'g' ? 'g' : undefined },
      ];
      for (const ln of lenses) {
        ctx.fillStyle = ln.active ? ln.onColor : ln.offColor;
        ctx.beginPath();
        ctx.arc(0, ln.y, 0.62, 0, Math.PI * 2);
        ctx.fill();
        if (ln.active) {
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 0.12;
          ctx.stroke();
        }
        if (ln.active && ln.glyph) {
          ctx.fillStyle = '#052e16';
          ctx.font = '800 0.72px "IBM Plex Mono", monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(ln.glyph, 0, ln.y + 0.04);
        }
      }
      ctx.restore();

      // Subtle thin status bar right along the outer edge of the stop bar for at-a-glance reading
      ctx.save();
      ctx.strokeStyle = fill;
      ctx.lineWidth = 0.55;
      const inLayout = getRoadLaneLayout(geom.road, inDir);
      const dSignS = inDir === 'forward' ? 1 : -1;
      const lA = geom.sideSign * dSignS * geom.medianHalf;
      const lB = geom.sideSign * dSignS * (geom.medianHalf + inLayout.totalWidth);
      ctx.beginPath();
      ctx.moveTo(spSig.x + spSig.rx * lA, spSig.z + spSig.rz * lA);
      ctx.lineTo(spSig.x + spSig.rx * lB, spSig.z + spSig.rz * lB);
      ctx.stroke();
      ctx.restore();
    } else if (node.controlType === 'awsc' || (node.controlType === 'twsc' && node.majorRoadId !== geom.road.id)) {
      // SADC / MUTCD octagonal STOP marker at moved stop line
      ctx.save();
      ctx.translate(sxSig, szSig);
      ctx.fillStyle = '#dc2626';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(0.2, px);
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4 + Math.PI / 8;
        const r = 1.45;
        if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }
}

function drawPillTag(
  ctx: CanvasRenderingContext2D,
  x: number,
  z: number,
  text: string,
  bg: string,
  fg: string,
  zoom: number,
  borderColor?: string,
): void {
  const fontSize = Math.max(9.5, Math.min(12.5, 11)) / zoom;
  ctx.save();
  ctx.font = `600 ${fontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
  const metrics = ctx.measureText(text);
  const padX = 7 / zoom;
  const padY = 4 / zoom;
  const w = metrics.width + padX * 2;
  const h = fontSize + padY * 2;
  const rx = x - w / 2;
  const ry = z - h / 2;

  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(rx, ry, w, h, 4 / zoom);
  ctx.fill();
  ctx.strokeStyle = borderColor || 'rgba(15, 23, 42, 0.14)';
  ctx.lineWidth = 1 / zoom;
  ctx.stroke();

  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, z + 0.3 / zoom);
  ctx.restore();
}

function drawRiver2D(
  ctx: CanvasRenderingContext2D,
  river: RiverPath,
  simTime: number,
  isSelected: boolean,
  px: number,
): void {
  if (river.points.length < 2) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const trace = () => {
    ctx.beginPath();
    ctx.moveTo(river.points[0].x, river.points[0].z);
    for (let i = 1; i < river.points.length; i++) {
      ctx.lineTo(river.points[i].x, river.points[i].z);
    }
  };

  // Grassy riverbank verge
  ctx.strokeStyle = isSelected ? '#93c5fd' : '#84a98c';
  ctx.lineWidth = river.width + 3.2;
  trace();
  ctx.stroke();

  // Sandy edge
  ctx.strokeStyle = '#d6ccc2';
  ctx.lineWidth = river.width + 1.0;
  trace();
  ctx.stroke();

  // Main water channel
  ctx.strokeStyle = river.color || '#38bdf8';
  ctx.lineWidth = river.width;
  trace();
  ctx.stroke();

  // Subtle flowing shimmer lines
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.36)';
  ctx.lineWidth = Math.max(0.35, px * 1.4);
  ctx.setLineDash([4.5, 6.5]);
  ctx.lineDashOffset = -simTime * 2.8;
  trace();
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}

function drawRoadInfrastructure2D(
  ctx: CanvasRenderingContext2D,
  geom: RoadGeometry,
  px: number,
  lightsOn = false,
): void {
  const { road, trimFrom, trimTo, length, halfWidthTotal } = geom;
  const startD = trimFrom;
  const endD = length - trimTo;
  if (endD <= startD) return;
  ctx.save();

  // Bridge / Overpass side parapets & elevation indicator
  if (road.structureType === 'bridge' || road.structureType === 'overpass') {
    const hw = halfWidthTotal + 0.9;
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = Math.max(0.65, px * 2.5);
    strokeRoadCurveLine(ctx, geom, startD, endD, -hw);
    strokeRoadCurveLine(ctx, geom, startD, endD, hw);
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = Math.max(0.28, px);
    strokeRoadCurveLine(ctx, geom, startD, endD, -hw);
    strokeRoadCurveLine(ctx, geom, startD, endD, hw);
  }

  // Culvert concrete headwalls & wingwalls at road midpoint
  if (road.structureType === 'culvert') {
    const mid = sampleRoadAt(geom, length * 0.5);
    const hw = halfWidthTotal + 1.4;
    ctx.save();
    ctx.translate(mid.x, mid.z);
    ctx.rotate(mid.heading);
    ctx.fillStyle = '#0ea5e9';
    ctx.globalAlpha = 0.65;
    ctx.fillRect(-1.8, -hw - 3.0, 3.6, (hw + 3.0) * 2);
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#64748b';
    ctx.fillRect(-2.4, -hw - 0.5, 4.8, 0.9);
    ctx.fillRect(-2.4, hw - 0.4, 4.8, 0.9);
    ctx.restore();
  }

  // Road-side W-beam steel guardrails
  if (road.guardrailsLeft || road.guardrailsRight) {
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = Math.max(0.32, px * 1.4);
    if (road.guardrailsLeft) strokeRoadCurveLine(ctx, geom, startD + 1, endD - 1, -(halfWidthTotal + 0.55));
    if (road.guardrailsRight) strokeRoadCurveLine(ctx, geom, startD + 1, endD - 1, halfWidthTotal + 0.55);
  }

  // Storm water curb inlets / grates
  if (road.stormDrains) {
    ctx.fillStyle = '#1e293b';
    for (let d = startD + 8; d < endD - 6; d += 18) {
      const p = sampleRoadAt(geom, d);
      for (const side of [-1, 1]) {
        const lat = side * (halfWidthTotal - 0.35);
        ctx.save();
        ctx.translate(p.x + p.rx * lat, p.z + p.rz * lat);
        ctx.rotate(p.heading);
        ctx.fillRect(-0.6, -0.3, 1.2, 0.6);
        ctx.restore();
      }
    }
  }

  // Road-side street lighting poles (including Solar LED!)
  if (road.streetLighting && road.streetLighting !== 'none') {
    const spacing = Math.max(12, road.lightingSpacing ?? 24);
    for (let d = startD + spacing * 0.5; d < endD - 4; d += spacing) {
      const p = sampleRoadAt(geom, d);
      if (road.streetLighting === 'double') {
        drawLightGlyph2D(ctx, p.x, p.z, p.heading, 'double', lightsOn);
      } else {
        const lat = halfWidthTotal + 1.1;
        drawLightGlyph2D(ctx, p.x + p.rx * lat, p.z + p.rz * lat, p.heading, road.streetLighting, lightsOn);
        drawLightGlyph2D(ctx, p.x - p.rx * lat, p.z - p.rz * lat, p.heading + Math.PI, road.streetLighting, lightsOn);
      }
    }
  }

  ctx.restore();
}

function drawLightGlyph2D(
  ctx: CanvasRenderingContext2D,
  x: number,
  z: number,
  heading: number,
  kind: 'cobra' | 'solar' | 'double' | 'pedestrian',
  lightsOn = false,
): void {
  ctx.save();
  ctx.translate(x, z);
  ctx.rotate(heading);
  if (lightsOn) {
    const r = kind === 'pedestrian' ? 6.5 : 11.5;
    const g = ctx.createRadialGradient(0, 0, 0.4, 0, 0, r);
    if (kind === 'solar') {
      g.addColorStop(0, 'rgba(224, 242, 254, 0.42)');
      g.addColorStop(1, 'rgba(224, 242, 254, 0)');
    } else {
      g.addColorStop(0, 'rgba(253, 224, 71, 0.42)');
      g.addColorStop(1, 'rgba(253, 224, 71, 0)');
    }
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
  }
  if (kind === 'solar') {
    ctx.fillStyle = '#1e3a8a';
    ctx.strokeStyle = '#93c5fd';
    ctx.lineWidth = 0.12;
    ctx.fillRect(-0.7, -0.5, 1.4, 1.0);
    ctx.strokeRect(-0.7, -0.5, 1.4, 1.0);
    ctx.fillStyle = lightsOn ? '#e0f2fe' : '#fef08a';
    ctx.beginPath();
    ctx.arc(0, 0.65, 0.28, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = '#475569';
    ctx.beginPath();
    ctx.arc(0, 0, kind === 'pedestrian' ? 0.35 : 0.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = lightsOn ? '#fef08a' : '#fde047';
    ctx.beginPath();
    ctx.arc(0, 0, kind === 'pedestrian' ? 0.22 : 0.28, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawEnvProp2D(
  ctx: CanvasRenderingContext2D,
  prop: EnvProp,
  isSelected: boolean,
  px: number,
): void {
  ctx.save();
  ctx.translate(prop.x, prop.z);
  ctx.rotate(prop.rotation);

  if (prop.type === 'grass_patch') {
    const w = (prop.width ?? 18) * prop.scale;
    const d = (prop.depth ?? 14) * prop.scale;
    ctx.fillStyle = '#a3c987';
    ctx.beginPath();
    ctx.ellipse(0, 0, w * 0.5, d * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
    if (isSelected) {
      ctx.strokeStyle = '#2563eb';
      ctx.lineWidth = Math.max(0.35, px * 1.8);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  if (prop.type.startsWith('building')) {
    const w = (prop.width ?? 12) * prop.scale;
    const d = (prop.depth ?? 10) * prop.scale;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.16)';
    ctx.fillRect(-w * 0.5 + 1.4, -d * 0.5 + 1.6, w, d);
    ctx.fillStyle = prop.color || '#cbd5e1';
    ctx.fillRect(-w * 0.5, -d * 0.5, w, d);
    ctx.strokeStyle = isSelected ? '#2563eb' : '#64748b';
    ctx.lineWidth = isSelected ? Math.max(0.5, px * 2.2) : Math.max(0.18, px);
    ctx.strokeRect(-w * 0.5, -d * 0.5, w, d);
    // Roof parapet detail
    ctx.fillStyle = 'rgba(15, 23, 42, 0.08)';
    ctx.fillRect(-w * 0.36, -d * 0.36, w * 0.72, d * 0.72);
    ctx.restore();
    return;
  }

  if (prop.type === 'billboard') {
    const w = (prop.width ?? 8) * prop.scale;
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(-w * 0.5, -0.55, w, 1.1);
    ctx.strokeStyle = isSelected ? '#2563eb' : '#f8fafc';
    ctx.lineWidth = Math.max(0.18, px);
    ctx.strokeRect(-w * 0.5, -0.55, w, 1.1);
    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 0.95px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(prop.text || 'AD', 0, 0.04);
    ctx.restore();
    return;
  }

  const r = (prop.type === 'bush' ? 1.4 : prop.type === 'tree_palm' ? 2.4 : 2.8) * prop.scale;
  if (prop.type === 'tree_pine') {
    ctx.fillStyle = '#14532d';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.85, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#166534';
    ctx.beginPath();
    ctx.arc(-r * 0.15, -r * 0.15, r * 0.5, 0, Math.PI * 2);
    ctx.fill();
  } else if (prop.type === 'tree_palm') {
    ctx.strokeStyle = '#65a30d';
    ctx.lineWidth = 0.55 * prop.scale;
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI * 2) / 6;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      ctx.stroke();
    }
    ctx.fillStyle = '#78350f';
    ctx.beginPath();
    ctx.arc(0, 0, 0.45 * prop.scale, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = prop.type === 'bush' ? '#4d7c0f' : '#3f6212';
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = prop.type === 'bush' ? '#65a30d' : '#65a30d';
    ctx.beginPath();
    ctx.arc(-r * 0.22, -r * 0.22, r * 0.62, 0, Math.PI * 2);
    ctx.fill();
  }
  if (isSelected) {
    ctx.strokeStyle = '#2563eb';
    ctx.lineWidth = Math.max(0.35, px * 2);
    ctx.beginPath();
    ctx.arc(0, 0, r + 0.6, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

function drawStreetAsset2D(
  ctx: CanvasRenderingContext2D,
  asset: StreetAsset,
  isSelected: boolean,
  px: number,
  standard: RoadStandard = 'SADC',
  lightsOn = false,
): void {
  ctx.save();
  ctx.translate(asset.x, asset.z);
  ctx.rotate(asset.rotation);

  if (isSelected) {
    ctx.strokeStyle = '#2563eb';
    ctx.lineWidth = Math.max(0.35, px * 2);
    const selR =
      asset.type === 'guardrail' || asset.type === 'bus_stop' || asset.type === 'parking_bay'
        ? (asset.length ?? 12) * 0.5 + 0.8
        : 2.1;
    ctx.beginPath();
    ctx.arc(0, 0, selR, 0, Math.PI * 2);
    ctx.stroke();
  }

  switch (asset.type) {
    case 'signal_mast':
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(-0.4, -0.4, 0.8, 5.2);
      ctx.fillStyle = '#22c55e';
      ctx.beginPath();
      ctx.arc(0, 4.4, 0.48, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'signal_head':
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(0, 0, 0.85, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f59e0b';
      ctx.beginPath();
      ctx.arc(0, 0, 0.48, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'light_cobra':
      drawLightGlyph2D(ctx, 0, 0, 0, 'cobra', lightsOn);
      break;
    case 'light_solar':
      drawLightGlyph2D(ctx, 0, 0, 0, 'solar', lightsOn);
      break;
    case 'light_double':
      drawLightGlyph2D(ctx, 0, 0, 0, 'double', lightsOn);
      break;
    case 'light_pedestrian':
      drawLightGlyph2D(ctx, 0, 0, 0, 'pedestrian', lightsOn);
      break;
    case 'guardrail': {
      const len = asset.length ?? 10;
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(-len * 0.5, -0.22, len, 0.44);
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 0.14;
      ctx.strokeRect(-len * 0.5, -0.22, len, 0.44);
      break;
    }
    case 'bus_stop': {
      // SADC yellow bus stop bay box + shelter + waiting passengers
      const len = asset.length ?? 14;
      const wid = asset.width ?? 3.3;
      ctx.fillStyle = asset.mergedWithRoad ? 'rgba(51, 65, 85, 0.55)' : 'rgba(250, 204, 21, 0.18)';
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = Math.max(0.28, px * 1.4);
      ctx.setLineDash([1.2, 0.8]);
      ctx.fillRect(-len * 0.5, -wid * 0.5, len, wid);
      ctx.strokeRect(-len * 0.5, -wid * 0.5, len, wid);
      ctx.setLineDash([]);
      ctx.fillStyle = '#facc15';
      ctx.font = '800 1.4px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('BUS', 0, 0);
      // Shelter roof on verge side
      ctx.fillStyle = 'rgba(14, 165, 233, 0.48)';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 0.16;
      ctx.fillRect(-2.2, wid * 0.5 + 0.2, 4.4, 1.5);
      ctx.strokeRect(-2.2, wid * 0.5 + 0.2, 4.4, 1.5);
      // Waiting passengers dots at bus stop
      const waiting = Math.max(0, Math.min(10, asset.waitingCount ?? 3));
      const shirtCols = ['#e11d48', '#2563eb', '#16a34a', '#d97706', '#7c3aed', '#0ea5e9'];
      for (let i = 0; i < waiting; i++) {
        const pxW = -1.8 + (i % 5) * 0.9;
        const pyW = wid * 0.5 + 0.7 + Math.floor(i / 5) * 0.65;
        ctx.fillStyle = shirtCols[i % shirtCols.length];
        ctx.beginPath();
        ctx.arc(pxW, pyW, 0.28, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 0.08;
        ctx.stroke();
      }
      break;
    }
    case 'parking_bay': {
      // Roadside marked parallel parking bays
      const len = asset.length ?? 18;
      const bays = Math.max(1, Math.round(len / 6));
      const bw = len / bays;
      ctx.fillStyle = 'rgba(148, 163, 184, 0.22)';
      ctx.strokeStyle = standard === 'SADC' ? '#f8fafc' : '#e2e8f0';
      ctx.lineWidth = Math.max(0.2, px);
      ctx.fillRect(-len * 0.5, -1.35, len, 2.7);
      ctx.strokeRect(-len * 0.5, -1.35, len, 2.7);
      for (let i = 1; i < bays; i++) {
        const bx = -len * 0.5 + i * bw;
        ctx.beginPath();
        ctx.moveTo(bx, -1.35);
        ctx.lineTo(bx, 1.35);
        ctx.stroke();
      }
      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 1.25px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let i = 0; i < bays; i++) {
        ctx.fillText('P', -len * 0.5 + (i + 0.5) * bw, 0);
      }
      break;
    }
    case 'drain':
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(-0.7, -0.4, 1.4, 0.8);
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 0.12;
      ctx.strokeRect(-0.7, -0.4, 1.4, 0.8);
      break;
    case 'bench':
      ctx.fillStyle = '#78350f';
      ctx.fillRect(-1.1, -0.35, 2.2, 0.7);
      break;
    case 'bus_shelter':
      ctx.fillStyle = 'rgba(14, 165, 233, 0.35)';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 0.18;
      ctx.fillRect(-2.4, -1.0, 4.8, 2.0);
      ctx.strokeRect(-2.4, -1.0, 4.8, 2.0);
      break;
    case 'bollard':
      ctx.fillStyle = '#f59e0b';
      ctx.beginPath();
      ctx.arc(0, 0, 0.35, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'sign_stop':
      ctx.fillStyle = '#dc2626';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 0.14;
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4 + Math.PI / 8;
        if (i === 0) ctx.moveTo(Math.cos(a) * 0.8, Math.sin(a) * 0.8);
        else ctx.lineTo(Math.cos(a) * 0.8, Math.sin(a) * 0.8);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    case 'sign_yield':
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#dc2626';
      ctx.lineWidth = 0.24;
      ctx.beginPath();
      ctx.moveTo(-0.85, -0.6);
      ctx.lineTo(0.85, -0.6);
      ctx.lineTo(0, 0.85);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    case 'sign_speed':
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = standard === 'SADC' ? '#dc2626' : '#0f172a';
      ctx.lineWidth = 0.24;
      ctx.beginPath();
      ctx.arc(0, 0, 0.82, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#0f172a';
      ctx.font = '800 0.72px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('60', 0, 0.05);
      break;
    case 'sign_warning':
      ctx.fillStyle = standard === 'SADC' ? '#ffffff' : '#facc15';
      ctx.strokeStyle = standard === 'SADC' ? '#dc2626' : '#0f172a';
      ctx.lineWidth = 0.22;
      ctx.beginPath();
      ctx.moveTo(0, -0.9);
      ctx.lineTo(0.9, 0.75);
      ctx.lineTo(-0.9, 0.75);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    case 'sign_hospital':
      ctx.fillStyle = '#1d4ed8';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 0.14;
      ctx.fillRect(-0.85, -0.85, 1.7, 1.7);
      ctx.strokeRect(-0.85, -0.85, 1.7, 1.7);
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 1.1px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('H', 0, 0.06);
      break;
    case 'sign_school':
      ctx.fillStyle = '#facc15';
      ctx.strokeStyle = '#dc2626';
      ctx.lineWidth = 0.22;
      ctx.beginPath();
      ctx.moveTo(0, -0.95);
      ctx.lineTo(0.95, 0.75);
      ctx.lineTo(-0.95, 0.75);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#0f172a';
      ctx.font = '800 0.52px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('SCH', 0, 0.25);
      break;
    case 'sign_ped_crossing':
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#dc2626';
      ctx.lineWidth = 0.22;
      ctx.beginPath();
      ctx.moveTo(0, -0.95);
      ctx.lineTo(0.95, 0.75);
      ctx.lineTo(-0.95, 0.75);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(-0.35, 0.25, 0.7, 0.2);
      break;
    case 'sign_bus_stop':
      ctx.fillStyle = '#1d4ed8';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 0.14;
      ctx.fillRect(-0.7, -0.9, 1.4, 1.8);
      ctx.strokeRect(-0.7, -0.9, 1.4, 1.8);
      ctx.fillStyle = '#facc15';
      ctx.font = '800 0.58px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('BUS', 0, 0);
      break;
    case 'wheelchair_ramp':
      ctx.fillStyle = '#e2e8f0';
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 0.16;
      ctx.fillRect(-1.1, -0.75, 2.2, 1.5);
      ctx.strokeRect(-1.1, -0.75, 2.2, 1.5);
      ctx.fillStyle = '#facc15';
      ctx.fillRect(-1.05, 0.45, 2.1, 0.28);
      break;
  }
  ctx.restore();
}

function drawConnectors2D(ctx: CanvasRenderingContext2D, sim: TrafficSimulation, px: number): void {
  ctx.save();
  ctx.strokeStyle = 'rgba(14, 165, 233, 0.58)';
  ctx.lineWidth = Math.max(0.22, px * 1.4);
  ctx.setLineDash([0.9, 0.8]);
  for (const node of sim.network.nodes) {
    if (node.controlType === 'external' || node.showConnectors === false) continue;
    const legs = Array.from(sim.geoms.values()).filter(
      (g) => g.fromNode.id === node.id || g.toNode.id === node.id,
    );
    if (legs.length < 2) continue;
    const ends = legs.map((g) => {
      const isTo = g.toNode.id === node.id;
      const sp = sampleRoadAt(g, isTo ? g.length - g.trimTo : g.trimFrom);
      return { x: sp.x, z: sp.z, roadId: g.road.id };
    });
    for (let i = 0; i < ends.length; i++) {
      for (let j = i + 1; j < ends.length; j++) {
        ctx.beginPath();
        ctx.moveTo(ends[i].x, ends[i].z);
        ctx.quadraticCurveTo(node.x, node.z, ends[j].x, ends[j].z);
        ctx.stroke();
      }
    }
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(14, 165, 233, 0.85)';
    ctx.beginPath();
    ctx.arc(node.x, node.z, Math.max(0.7, px * 3), 0, Math.PI * 2);
    ctx.fill();
    ctx.setLineDash([0.9, 0.8]);
  }
  ctx.setLineDash([]);
  ctx.restore();
}

function drawStreetNames2D(
  ctx: CanvasRenderingContext2D,
  sim: TrafficSimulation,
  zoom: number,
  isDark: boolean,
  displayMode: SiteDisplayMode,
): void {
  const hideVehicles = displayMode !== 'off';
  ctx.save();
  for (const geom of sim.geoms.values()) {
    const label = geom.road.name?.trim();
    if (!label || geom.usableLength < 10) continue;

    const midD = (geom.trimFrom + (geom.length - geom.trimTo)) * 0.5;
    const sp = sampleRoadAt(geom, midD);

    let angle = sp.heading;
    let flip = false;
    if (angle > Math.PI * 0.5 || angle < -Math.PI * 0.5) {
      angle += Math.PI;
      flip = true;
    }

    // Offset onto verge/shoulder when SIDRA lane overlays are active so labels don't collide
    const sideShift = hideVehicles
      ? (flip ? -1 : 1) * (geom.halfWidthTotal + 3.2)
      : 0;
    const lx = sp.x + sp.rx * sideShift;
    const lz = sp.z + sp.rz * sideShift;

    // Keep text readable across zoom levels without ballooning
    const fontSize = Math.max(1.5, Math.min(3.4, 11.5 / Math.max(1.2, zoom)));
    ctx.save();
    ctx.translate(lx, lz);
    ctx.rotate(angle);
    ctx.font = `700 ${fontSize}px system-ui, -apple-system, sans-serif`;
    const tw = ctx.measureText(label).width;
    const padX = fontSize * 0.6;
    const boxW = tw + padX * 2;
    const boxH = fontSize * 1.55;
    const radius = fontSize * 0.35;

    // Crisp street-sign pill (emerald green sign for high road contrast)
    ctx.fillStyle = isDark ? 'rgba(6, 78, 59, 0.92)' : 'rgba(4, 120, 87, 0.92)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
    ctx.lineWidth = Math.max(0.14, 1 / Math.max(1, zoom));
    ctx.beginPath();
    ctx.roundRect(-boxW * 0.5, -boxH * 0.5, boxW, boxH, radius);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 0, fontSize * 0.04);
    ctx.restore();
  }
  ctx.restore();
}

function drawConflictPoints2D(
  ctx: CanvasRenderingContext2D,
  conflicts: ConflictPoint[],
  px: number,
): void {
  ctx.save();
  for (const c of conflicts) {
    ctx.save();
    ctx.translate(c.x, c.z);
    if (c.kind === 'crossing') {
      ctx.fillStyle = 'rgba(220, 38, 38, 0.88)';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(0.18, px);
      ctx.rotate(Math.PI / 4);
      ctx.fillRect(-0.85, -0.85, 1.7, 1.7);
      ctx.strokeRect(-0.85, -0.85, 1.7, 1.7);
    } else if (c.kind === 'merging') {
      ctx.fillStyle = 'rgba(245, 158, 11, 0.88)';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = Math.max(0.14, px * 0.8);
      ctx.beginPath();
      ctx.arc(0, 0, 0.85, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.fillStyle = 'rgba(14, 165, 233, 0.85)';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(0.14, px * 0.8);
      ctx.beginPath();
      ctx.moveTo(0, -0.9);
      ctx.lineTo(0.85, 0.7);
      ctx.lineTo(-0.85, 0.7);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }
  ctx.restore();
}

function drawErrorFlags2D(
  ctx: CanvasRenderingContext2D,
  errors: ModelValidationError[],
  simTime: number,
  zoom: number,
  px: number,
  hoverErrorId: string | null,
): void {
  const pulse = 1 + 0.18 * Math.sin(simTime * 5.2);
  for (const err of errors) {
    const isErr = err.severity === 'error';
    const baseCol = isErr ? '#dc2626' : '#f59e0b';
    ctx.save();
    ctx.translate(err.x, err.z);
    // Pulsing ground halo
    ctx.strokeStyle = baseCol;
    ctx.lineWidth = Math.max(0.28, px * 1.5);
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    ctx.arc(0, 0, (isErr ? 3.2 : 2.6) * pulse, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;

    // Flagpole & pennant
    const s = Math.max(0.8, 12 / zoom);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = Math.max(0.22, px * 1.4);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -s * 1.8);
    ctx.stroke();

    ctx.fillStyle = baseCol;
    ctx.beginPath();
    ctx.moveTo(0, -s * 1.8);
    ctx.lineTo(s * 1.35, -s * 1.35);
    ctx.lineTo(0, -s * 0.9);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    if (hoverErrorId === err.id) {
      drawPillTag(ctx, err.x, err.z - s * 2.5 - 2, `${err.title} — ${err.message}`, '#7f1d1d', '#ffffff', zoom, '#ef4444');
    }
  }
}

function drawPedestrian2D(ctx: CanvasRenderingContext2D, p: PedestrianState): void {
  ctx.save();
  ctx.translate(p.x, p.z);
  ctx.rotate(p.heading);
  const swing = Math.sin(p.walkPhase) * 0.18;
  ctx.fillStyle = p.shirtColor;
  ctx.beginPath();
  ctx.ellipse(swing * 0.4, 0, 0.28, 0.42, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fcd34d';
  ctx.beginPath();
  ctx.arc(0.05, 0, 0.22, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawAnimal2D(ctx: CanvasRenderingContext2D, a: AnimalState): void {
  ctx.save();
  ctx.translate(a.x, a.z);
  ctx.rotate(a.heading);
  if (a.species === 'bird') {
    const flap = Math.sin(a.gaitPhase) * 0.45;
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 0.24;
    ctx.beginPath();
    ctx.moveTo(-0.5, -0.9 + flap);
    ctx.lineTo(0.2, 0);
    ctx.lineTo(-0.5, 0.9 - flap);
    ctx.stroke();
  } else {
    const l = a.species === 'deer' ? 1.5 : a.species === 'sheep' ? 1.15 : 0.9;
    const w = a.species === 'sheep' ? 0.75 : 0.55;
    ctx.fillStyle = a.color;
    ctx.beginPath();
    ctx.ellipse(0, 0, l * 0.5, w * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(l * 0.48, 0, w * 0.36, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}
