import {
  DriveHandedness,
  IntersectionNode,
  LaneMarkingStyle,
  RoadSegment,
  RoadsideFacilityOrder,
  RoadsideFacilityPosition,
  StreetAsset,
  TrafficIsland,
  TrafficNetwork,
  TurnMovement,
} from '../types/traffic';
import { getRoadLaneLayout } from './world';

export interface Vec2 {
  x: number;
  z: number;
}

export interface RoadSample {
  d: number;       // cumulative arc length from fromNode
  x: number;
  z: number;
  ux: number;      // unit forward tangent
  uz: number;
  rx: number;      // unit right-hand normal (-uz, ux)
  rz: number;
  heading: number; // atan2(uz, ux)
}

export interface RoadGeometry {
  road: RoadSegment;
  fromNode: IntersectionNode;
  toNode: IntersectionNode;
  dx: number;
  dz: number;
  length: number;   // true arc length (straight or curved spline)
  ux: number;       // chord unit vector from -> to (or start tangent for straight)
  uz: number;
  rx: number;
  rz: number;
  startUx: number;  // unit outward tangent from fromNode
  startUz: number;
  endUx: number;    // unit outward tangent from toNode (pointing back along road)
  endUz: number;
  trimFrom: number; // setback distance from fromNode center to stop bar / curb line
  trimTo: number;   // setback distance from toNode center to stop bar / curb line
  usableLength: number;
  medianHalf: number;
  forwardWidth: number;
  backwardWidth: number;
  halfWidthTotal: number;
  sideSign: number;
  isCurved: boolean;
  controlPoints: Vec2[]; // [fromNode, ...splicePoints, toNode]
  samples: RoadSample[];
}

export interface BusBayDetour {
  side: 1 | -1;
  start: number;
  bayStart: number;
  bayEnd: number;
  end: number;
  offset: number;
}

export interface LaneMarkingLine {
  offset: number;
  dashed: boolean;
}

export interface RoadsideFacilityBand {
  facility: 'bike' | 'sidewalk' | 'shoulder';
  inner: number;
  outer: number;
  position: RoadsideFacilityPosition;
}

export interface RoadsideFacilityRange {
  startD: number;
  endD: number;
}

export function getBusBayShapePoints(length = 16, width = 3.4): Vec2[] {
  const halfLength = Math.max(2, length) * 0.5;
  const halfWidth = Math.max(1, width) * 0.5;
  const taperLength = Math.min(halfLength * 0.6, Math.max(2.5, width * 1.1));
  return [
    { x: -halfLength, z: -halfWidth },
    { x: -halfLength + taperLength, z: halfWidth },
    { x: halfLength - taperLength, z: halfWidth },
    { x: halfLength, z: -halfWidth },
  ];
}

export function getLaneMarkingLines(style: LaneMarkingStyle): LaneMarkingLine[] {
  switch (style) {
    case 'solid':
      return [{ offset: 0, dashed: false }];
    case 'double_solid':
      return [
        { offset: -0.18, dashed: false },
        { offset: 0.18, dashed: false },
      ];
    case 'double_solid_broken':
      return [
        { offset: -0.24, dashed: false },
        { offset: 0, dashed: true },
        { offset: 0.24, dashed: false },
      ];
    case 'broken':
    default:
      return [{ offset: 0, dashed: true }];
  }
}

function isMedianSide(road: RoadSegment): boolean {
  return road.lanesForward > 0 && road.lanesBackward > 0 && road.medianType !== 'none';
}

function hasSide(side: 'left' | 'right', option: RoadSegment['sidewalkSide']): boolean {
  return option === 'both' || option === side;
}

function getFacilityOrder(road: RoadSegment): RoadsideFacilityOrder {
  return road.roadsideFacilityOrder ?? 'bike_sidewalk';
}

function getInnerRoadsideFacilityWidth(road: RoadSegment, side: 1 | -1): number {
  if (!isMedianSide(road)) return 0;
  const sideName = side === 1 ? 'right' : 'left';
  const facilities = getFacilityOrder(road) === 'bike_sidewalk' ? ['bike', 'sidewalk'] as const : ['sidewalk', 'bike'] as const;
  let width = road.shoulderPosition === 'median' ? Math.max(0, road.shoulderWidth ?? 0) : 0;
  for (const facility of facilities) {
    if (facility === 'bike' && road.bikeLaneEnabled && road.bikeLanePosition === 'median' && hasSide(sideName, road.bikeLaneSide ?? (road.bikeLaneBothSides !== false ? 'both' : 'right'))) {
      width += Math.max(0, road.bikeLaneOffsetM ?? 0) + Math.max(1, road.bikeLaneWidth ?? 1.5);
    }
    if (facility === 'sidewalk' && road.sidewalksEnabled && road.sidewalkPosition === 'median' && hasSide(sideName, road.sidewalkSide ?? 'both')) {
      width += Math.max(0, road.sidewalkOffsetM ?? 0) + Math.max(0.8, road.sidewalkWidth ?? 1.8);
    }
  }
  return width;
}

export function getRoadsideFacilityBands(
  geom: RoadGeometry,
  side: 1 | -1,
): RoadsideFacilityBand[] {
  const { road, medianHalf } = geom;
  const sideName = side === 1 ? 'right' : 'left';
  const medianAvailable = isMedianSide(road);
  const bands: RoadsideFacilityBand[] = [];
  const facilities = getFacilityOrder(road) === 'bike_sidewalk' ? ['bike', 'sidewalk'] as const : ['sidewalk', 'bike'] as const;

  let innerCursor = medianHalf;
  if (medianAvailable && road.shoulderPosition === 'median' && (road.shoulderWidth ?? 0) > 0) {
    const outer = innerCursor + road.shoulderWidth;
    bands.push({ facility: 'shoulder', inner: innerCursor, outer, position: 'median' });
    innerCursor = outer;
  }
  for (const facility of facilities) {
    const isBike = facility === 'bike';
    const enabled = isBike ? road.bikeLaneEnabled : road.sidewalksEnabled;
    const selectedSide = isBike
      ? road.bikeLaneSide ?? (road.bikeLaneBothSides !== false ? 'both' : 'right')
      : road.sidewalkSide ?? 'both';
    const position = isBike ? road.bikeLanePosition ?? 'outside' : road.sidewalkPosition ?? 'outside';
    if (!enabled || !hasSide(sideName, selectedSide) || position !== 'median' || !medianAvailable) continue;
    const width = isBike ? Math.max(1, road.bikeLaneWidth ?? 1.5) : Math.max(0.8, road.sidewalkWidth ?? 1.8);
    const offset = isBike ? Math.max(0, road.bikeLaneOffsetM ?? 0) : Math.max(0, road.sidewalkOffsetM ?? 0);
    innerCursor += offset;
    const outer = innerCursor + width;
    bands.push({ facility, inner: innerCursor, outer, position: 'median' });
    innerCursor = outer;
  }

  let outerCursor = Math.max(getRoadOuterEdgeDistance(geom, side), geom.halfWidthTotal);
  for (const facility of facilities) {
    const isBike = facility === 'bike';
    const enabled = isBike ? road.bikeLaneEnabled : road.sidewalksEnabled;
    const selectedSide = isBike
      ? road.bikeLaneSide ?? (road.bikeLaneBothSides !== false ? 'both' : 'right')
      : road.sidewalkSide ?? 'both';
    const position = isBike ? road.bikeLanePosition ?? 'outside' : road.sidewalkPosition ?? 'outside';
    if (!enabled || !hasSide(sideName, selectedSide) || (position === 'median' && medianAvailable)) continue;
    const width = isBike ? Math.max(1, road.bikeLaneWidth ?? 1.5) : Math.max(0.8, road.sidewalkWidth ?? 1.8);
    const offset = isBike ? Math.max(0, road.bikeLaneOffsetM ?? 0) : Math.max(0, road.sidewalkOffsetM ?? 0);
    outerCursor += offset;
    const outer = outerCursor + width;
    bands.push({ facility, inner: outerCursor, outer, position: 'outside' });
    outerCursor = outer;
  }
  const shoulderIsInner = road.shoulderPosition === 'median' && medianAvailable;
  if (!shoulderIsInner && (road.shoulderWidth ?? 0) > 0) {
    const outer = Math.max(getRoadOuterEdgeDistance(geom, side), geom.halfWidthTotal);
    bands.push({
      facility: 'shoulder',
      inner: outer - road.shoulderWidth,
      outer,
      position: 'outside',
    });
  }
  bands.sort((a, b) => a.inner - b.inner);
  return bands;
}

export function getRoadsideFacilityRange(
  geom: RoadGeometry,
  facility: 'sidewalk' | 'bike',
): RoadsideFacilityRange {
  const { road, length, trimFrom, trimTo } = geom;
  const usableSpan = Math.max(0, length - trimFrom - trimTo);
  const startOffset = facility === 'bike' ? road.bikeLaneStartOffsetM : road.sidewalkStartOffsetM;
  const endOffset = facility === 'bike' ? road.bikeLaneEndOffsetM : road.sidewalkEndOffsetM;
  const legacyLength = facility === 'bike' ? road.bikeLaneLengthM : road.sidewalkLengthM;
  const start = Math.max(0, Math.min(usableSpan, startOffset ?? 0));
  const end = Math.max(0, Math.min(usableSpan, endOffset ?? (
    startOffset === undefined && endOffset === undefined && legacyLength !== undefined
      ? Math.max(0, usableSpan - legacyLength)
      : 0
  )));
  return { startD: trimFrom + start, endD: length - trimTo - end };
}

export function getSlipLaneShapePoints(geom: RoadGeometry): Vec2[] {
  const { length, trimFrom, trimTo, road } = geom;
  const endD = length - trimTo;
  const slipLength = Math.max(8, Math.min(endD - trimFrom, road.slipLaneLengthM ?? 22));
  const startD = Math.max(trimFrom, endD - slipLength);
  const taper = Math.min(slipLength * 0.6, Math.max(4, slipLength * 0.25));
  const width = Math.max(3.2, road.laneWidth ?? 3.5);
  return [
    { x: startD, z: 0 },
    { x: endD, z: 0 },
    { x: endD, z: width },
    { x: Math.min(endD, startD + taper), z: width },
  ];
}

export function getSlipLanePoints(geom: RoadGeometry): Vec2[] {
  const points = geom.road.slipLanePoints;
  return points && points.length >= 3 ? points : getSlipLaneShapePoints(geom);
}

export function getRoadLocalPointWorld(
  geom: RoadGeometry,
  point: Vec2,
  side: 1 | -1,
): Vec2 {
  const sample = sampleRoadAt(geom, Math.max(0, Math.min(geom.length, point.x)));
  const lateral = side * (getRoadOuterEdgeDistance(geom, side) + point.z);
  return {
    x: sample.x + sample.rx * lateral,
    z: sample.z + sample.rz * lateral,
  };
}

export function getTrafficIslandShapePoints(island: TrafficIsland): Vec2[] {
  const halfLength = Math.max(1, island.length * 0.5);
  const halfWidth = Math.max(0.5, island.width * 0.5);
  if (island.shape === 'triangle') {
    return [
      { x: halfLength, z: 0 },
      { x: 0, z: -halfWidth },
      { x: -halfLength, z: -halfWidth * 0.65 },
      { x: -halfLength, z: halfWidth * 0.65 },
      { x: 0, z: halfWidth },
    ];
  }
  if (island.shape === 'teardrop') {
    return [
      { x: halfLength, z: 0 },
      { x: halfLength * 0.2, z: -halfWidth },
      { x: -halfLength * 0.45, z: -halfWidth * 0.55 },
      { x: -halfLength, z: 0 },
      { x: -halfLength * 0.45, z: halfWidth * 0.55 },
      { x: halfLength * 0.2, z: halfWidth },
    ];
  }
  const count = island.shape === 'rect' ? 4 : 16;
  return Array.from({ length: count }, (_, index) => {
    const angle = (index / count) * Math.PI * 2;
    return {
      x: Math.cos(angle) * halfLength,
      z: Math.sin(angle) * halfWidth,
    };
  });
}

export function getBusBayDetours(geom: RoadGeometry, assets: StreetAsset[]): BusBayDetour[] {
  return assets
    .filter((asset) => asset.type === 'bus_stop' && asset.mergedWithRoad && asset.roadId === geom.road.id)
    .map((asset) => {
      const info = distanceToRoad(geom, asset.x, asset.z);
      const sample = sampleRoadAt(geom, info.along);
      const lateral = (asset.x - sample.x) * sample.rx + (asset.z - sample.z) * sample.rz;
      const points =
        asset.points && asset.points.length >= 3
          ? asset.points
          : getBusBayShapePoints(asset.length ?? 14, asset.width ?? 3.3);
      const worldPoints = points.map((point) => ({
        x: asset.x + Math.cos(asset.rotation) * point.x - Math.sin(asset.rotation) * point.z,
        z: asset.z + Math.sin(asset.rotation) * point.x + Math.cos(asset.rotation) * point.z,
      }));
      const pointStations = worldPoints.map((point) => distanceToRoad(geom, point.x, point.z).along);
      const bayStart = Math.min(...pointStations);
      const bayEnd = Math.max(...pointStations);
      const taper = Math.min(6, Math.max(3, (bayEnd - bayStart) * 0.2));
      const side: 1 | -1 = lateral >= 0 ? 1 : -1;
      const farthestLateral = Math.max(
        ...worldPoints.map(
          (point) => side * ((point.x - sample.x) * sample.rx + (point.z - sample.z) * sample.rz),
        ),
      );
      return {
        side,
        start: Math.max(geom.trimFrom, bayStart - taper),
        bayStart,
        bayEnd,
        end: Math.min(geom.length - geom.trimTo, bayEnd + taper),
        offset: Math.max(0, farthestLateral - getRoadOuterEdgeDistance(geom, side)) + 0.35,
      };
    })
    .filter((detour) => detour.start < detour.end);
}

export function getBusBayDetourOffset(
  detours: BusBayDetour[],
  side: 1 | -1,
  distance: number,
): number {
  let offset = 0;
  for (const detour of detours) {
    if (detour.side !== side) continue;
    if (distance < detour.start || distance > detour.end) continue;
    if (distance < detour.bayStart) {
      const span = Math.max(0.01, detour.bayStart - detour.start);
      offset += detour.offset * ((distance - detour.start) / span);
    } else if (distance > detour.bayEnd) {
      const span = Math.max(0.01, detour.end - detour.bayEnd);
      offset += detour.offset * ((detour.end - distance) / span);
    } else {
      offset += detour.offset;
    }
  }
  return offset;
}

export function getNodeClearance(node: IntersectionNode, network: TrafficNetwork): number {
  if (node.controlType === 'external') return 0;
  if (node.controlType === 'roundabout') {
    const inner = node.roundaboutRadius ?? 11.5;
    const circLanes = node.roundaboutLanes ?? 2;
    return inner + circLanes * 3.8 + 4.5;
  }
  let maxHalf = 4.2;
  for (const r of network.roads) {
    if (r.fromNodeId === node.id || r.toNodeId === node.id) {
      const mHalf = r.medianType === 'none' ? 0 : (r.medianWidth || 0.4) * 0.5;
      const isOneWaySingle = r.lanesBackward === 0 || r.lanesForward === 0;
      const activeLanes = Math.max(r.lanesForward, r.lanesBackward);
      const w = isOneWaySingle
        ? activeLanes * r.laneWidth * 0.5 + r.shoulderWidth
        : activeLanes * r.laneWidth + mHalf + r.shoulderWidth;
      if (w > maxHalf) maxHalf = w;
    }
  }
  return maxHalf + 3.0;
}

/**
 * Evaluate a centripetal-like Catmull-Rom spline through ordered control points.
 */
function buildSplineSamples(ctrl: Vec2[], stepsPerSpan = 16): RoadSample[] {
  const rawPts: Vec2[] = [];
  const n = ctrl.length;
  if (n < 2) return [];

  if (n === 2) {
    rawPts.push(ctrl[0], ctrl[1]);
  } else {
    for (let i = 0; i < n - 1; i++) {
      const p0 = i === 0 ? { x: 2 * ctrl[0].x - ctrl[1].x, z: 2 * ctrl[0].z - ctrl[1].z } : ctrl[i - 1];
      const p1 = ctrl[i];
      const p2 = ctrl[i + 1];
      const p3 =
        i + 2 < n
          ? ctrl[i + 2]
          : { x: 2 * ctrl[n - 1].x - ctrl[n - 2].x, z: 2 * ctrl[n - 1].z - ctrl[n - 2].z };

      const count = i === n - 2 ? stepsPerSpan : stepsPerSpan;
      for (let s = 0; s < count; s++) {
        const t = s / count;
        const t2 = t * t;
        const t3 = t2 * t;
        // Standard Catmull-Rom with 0.5 tension for smooth highway curves
        const x =
          0.5 *
          (2 * p1.x +
            (-p0.x + p2.x) * t +
            (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
            (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
        const z =
          0.5 *
          (2 * p1.z +
            (-p0.z + p2.z) * t +
            (2 * p0.z - 5 * p1.z + 4 * p2.z - p3.z) * t2 +
            (-p0.z + 3 * p1.z - 3 * p2.z + p3.z) * t3);
        rawPts.push({ x, z });
      }
    }
    rawPts.push(ctrl[n - 1]);
  }

  // Convert to arc-length parameterized samples with smooth unit tangents & normals
  const samples: RoadSample[] = [];
  let cumD = 0;
  for (let i = 0; i < rawPts.length; i++) {
    const p = rawPts[i];
    if (i > 0) {
      cumD += Math.hypot(p.x - rawPts[i - 1].x, p.z - rawPts[i - 1].z);
    }
    const prev = rawPts[Math.max(0, i - 1)];
    const next = rawPts[Math.min(rawPts.length - 1, i + 1)];
    let tx = next.x - prev.x;
    let tz = next.z - prev.z;
    const tl = Math.hypot(tx, tz) || 1;
    tx /= tl;
    tz /= tl;
    samples.push({
      d: cumD,
      x: p.x,
      z: p.z,
      ux: tx,
      uz: tz,
      rx: -tz,
      rz: tx,
      heading: Math.atan2(tz, tx),
    });
  }
  return samples;
}

/**
 * Sample road centerline position, unit tangent, and right-hand normal at exact arc length `along`.
 */
export function sampleRoadAt(geom: RoadGeometry, along: number): RoadSample {
  const s = geom.samples;
  if (s.length === 0) {
    return { d: 0, x: geom.fromNode.x, z: geom.fromNode.z, ux: geom.ux, uz: geom.uz, rx: geom.rx, rz: geom.rz, heading: Math.atan2(geom.uz, geom.ux) };
  }
  if (along <= 0) return s[0];
  if (along >= geom.length) return s[s.length - 1];

  // Binary search segment containing `along`
  let lo = 0;
  let hi = s.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (s[mid].d <= along) lo = mid;
    else hi = mid;
  }
  const a = s[lo];
  const b = s[hi];
  const span = Math.max(1e-6, b.d - a.d);
  const t = Math.max(0, Math.min(1, (along - a.d) / span));
  const x = a.x + (b.x - a.x) * t;
  const z = a.z + (b.z - a.z) * t;
  let ux = a.ux + (b.ux - a.ux) * t;
  let uz = a.uz + (b.uz - a.uz) * t;
  const ul = Math.hypot(ux, uz) || 1;
  ux /= ul;
  uz /= ul;
  return {
    d: along,
    x,
    z,
    ux,
    uz,
    rx: -uz,
    rz: ux,
    heading: Math.atan2(uz, ux),
  };
}

export function getRoadSliceSamples(geom: RoadGeometry, startD: number, endD: number, step = 4.0): RoadSample[] {
  const a = Math.max(0, startD);
  const b = Math.min(geom.length, endD);
  if (b <= a) return [];
  const count = Math.max(2, Math.ceil((b - a) / step));
  const out: RoadSample[] = [];
  for (let i = 0; i <= count; i++) {
    out.push(sampleRoadAt(geom, a + ((b - a) * i) / count));
  }
  return out;
}

export function buildRoadGeometryMap(network: TrafficNetwork): Map<string, RoadGeometry> {
  const nodeMap = new Map(network.nodes.map((n) => [n.id, n]));
  const map = new Map<string, RoadGeometry>();
  const sideSign = network.handedness === 'RHD' ? 1 : -1;

  for (const road of network.roads) {
    const fromNode = nodeMap.get(road.fromNodeId);
    const toNode = nodeMap.get(road.toNodeId);
    if (!fromNode || !toNode) continue;

    const dx = toNode.x - fromNode.x;
    const dz = toNode.z - fromNode.z;
    const chordLen = Math.hypot(dx, dz);
    if (chordLen < 1) continue;

    const splicePts = (road.splicePoints || []).filter(
      (p) => Number.isFinite(p.x) && Number.isFinite(p.z),
    );
    const isCurved = splicePts.length > 0;
    const controlPoints: Vec2[] = [
      { x: fromNode.x, z: fromNode.z },
      ...splicePts,
      { x: toNode.x, z: toNode.z },
    ];
    const samples = buildSplineSamples(controlPoints, isCurved ? 14 : 1);
    const length = samples.length > 0 ? Math.max(1, samples[samples.length - 1].d) : chordLen;

    const startS = samples[0];
    const endS = samples[samples.length - 1];
    const ux = isCurved ? startS.ux : dx / chordLen;
    const uz = isCurved ? startS.uz : dz / chordLen;
    const rx = -uz;
    const rz = ux;

    const trimFrom = Math.min(length * 0.36, getNodeClearance(fromNode, network));
    const trimTo = Math.min(length * 0.36, getNodeClearance(toNode, network));
    const usableLength = Math.max(4, length - trimFrom - trimTo);
    const medianHalf =
      road.medianType === 'none' || road.lanesForward === 0 || road.lanesBackward === 0
        ? 0
        : Math.max(0.15, road.medianWidth * 0.5);
    const forwardWidth = road.lanesForward > 0 ? getRoadLaneLayout(road, 'forward').totalWidth : 0;
    const backwardWidth = road.lanesBackward > 0 ? getRoadLaneLayout(road, 'backward').totalWidth : 0;
    const isOneWaySingle = road.lanesForward === 0 || road.lanesBackward === 0;
    const getSideRoadWidth = (side: 1 | -1) => {
      const directionWidth = side === sideSign ? forwardWidth : backwardWidth;
      const innerFacilities = getInnerRoadsideFacilityWidth(road, side);
      const shoulderIsInner = road.shoulderPosition === 'median' && isMedianSide(road);
      const outerShoulder = shoulderIsInner ? 0 : Math.max(0, road.shoulderWidth ?? 0);
      return isOneWaySingle
        ? Math.max(forwardWidth, backwardWidth) * 0.5 + outerShoulder
        : medianHalf + innerFacilities + directionWidth + outerShoulder;
    };
    const halfWidthTotal = Math.max(getSideRoadWidth(-1), getSideRoadWidth(1));

    map.set(road.id, {
      road,
      fromNode,
      toNode,
      dx,
      dz,
      length,
      ux,
      uz,
      rx,
      rz,
      startUx: startS ? startS.ux : ux,
      startUz: startS ? startS.uz : uz,
      endUx: endS ? -endS.ux : -ux,
      endUz: endS ? -endS.uz : -uz,
      trimFrom,
      trimTo,
      usableLength,
      medianHalf,
      forwardWidth,
      backwardWidth,
      halfWidthTotal,
      sideSign,
      isCurved,
      controlPoints,
      samples,
    });
  }
  return map;
}

/**
 * Computes lateral offset from road centerline given distance from the inner edge
 * of a direction's carriageway. Centers single-direction (one-way) roads cleanly on the centerline.
 */
export function roadLaneLat(
  geom: RoadGeometry,
  direction: 'forward' | 'backward',
  distFromInner: number,
): number {
  const { medianHalf, sideSign, forwardWidth, backwardWidth, road } = geom;
  if (road.lanesForward === 0 || road.lanesBackward === 0) {
    const activeW = direction === 'forward' ? forwardWidth : backwardWidth;
    // Center the one-way carriageway around 0; inner edge is at -activeW/2
    return sideSign * (direction === 'forward' ? 1 : -1) * (distFromInner - activeW * 0.5);
  }
  const dirSign = direction === 'forward' ? 1 : -1;
  const side = (sideSign * dirSign) as 1 | -1;
  return sideSign * dirSign * (medianHalf + getInnerRoadsideFacilityWidth(road, side) + distFromInner);
}

/**
 * Lateral offset from road centerline for a given travel direction & lane index.
 */
export function getLaneLateralOffset(
  geom: RoadGeometry,
  direction: 'forward' | 'backward',
  laneIndex: number,
  extraOffset = 0,
): number {
  const layout = getRoadLaneLayout(geom.road, direction);
  if (layout.entries.length === 0) return extraOffset;
  const clampedLane = Math.max(0, Math.min(layout.entries.length - 1, laneIndex));
  return roadLaneLat(geom, direction, layout.entries[clampedLane].centerFromMedian) + extraOffset;
}

/**
 * Convert longitudinal distance s (0 at entry of usable road segment) to world (x, z) and heading.
 * Automatically tracks smooth Catmull-Rom curved spliced alignments!
 */
export function roadLaneToWorld(
  geom: RoadGeometry,
  direction: 'forward' | 'backward',
  laneIndex: number,
  s: number,
  latExtra = 0,
): { x: number; z: number; heading: number } {
  const lat = getLaneLateralOffset(geom, direction, laneIndex, latExtra);
  if (direction === 'forward') {
    const pt = sampleRoadAt(geom, geom.trimFrom + s);
    return {
      x: pt.x + pt.rx * lat,
      z: pt.z + pt.rz * lat,
      heading: pt.heading,
    };
  }
  const pt = sampleRoadAt(geom, geom.length - geom.trimTo - s);
  return {
    x: pt.x + pt.rx * lat,
    z: pt.z + pt.rz * lat,
    heading: pt.heading + Math.PI,
  };
}

/**
 * Closest distance from world point (wx, wz) to a straight or curved spliced road centerline.
 */
export function distanceToRoad(
  geom: RoadGeometry,
  wx: number,
  wz: number,
): { dist: number; along: number; x: number; z: number } {
  const s = geom.samples;
  let bestDist = Infinity;
  let bestAlong = 0;
  let bestX = geom.fromNode.x;
  let bestZ = geom.fromNode.z;

  for (let i = 0; i < s.length - 1; i++) {
    const a = s[i];
    const b = s[i + 1];
    const vx = b.x - a.x;
    const vz = b.z - a.z;
    const len2 = vx * vx + vz * vz || 1;
    const t = Math.max(0, Math.min(1, ((wx - a.x) * vx + (wz - a.z) * vz) / len2));
    const px = a.x + vx * t;
    const pz = a.z + vz * t;
    const d = Math.hypot(wx - px, wz - pz);
    if (d < bestDist) {
      bestDist = d;
      bestAlong = a.d + (b.d - a.d) * t;
      bestX = px;
      bestZ = pz;
    }
  }
  return { dist: bestDist, along: bestAlong, x: bestX, z: bestZ };
}

/**
 * Insert a manual splice point in correct arc-length order along a road segment.
 */
export function insertSplicePointOrdered(
  geom: RoadGeometry,
  wx: number,
  wz: number,
): Vec2[] {
  const hit = distanceToRoad(geom, wx, wz);
  const existing = [...(geom.road.splicePoints || [])];
  if (existing.length === 0) return [{ x: Math.round(wx * 2) / 2, z: Math.round(wz * 2) / 2 }];

  // Compute approximate arc-length of each existing splice point
  const withAlong = existing.map((p) => ({
    pt: p,
    along: distanceToRoad(geom, p.x, p.z).along,
  }));
  let insertIdx = withAlong.findIndex((item) => item.along > hit.along);
  if (insertIdx === -1) insertIdx = existing.length;
  existing.splice(insertIdx, 0, { x: Math.round(wx * 2) / 2, z: Math.round(wz * 2) / 2 });
  return existing;
}

/**
 * Automatic Splice Generator: Single smooth curved arc bend.
 */
export function generateAutoCurveSplice(
  fromNode: Vec2,
  toNode: Vec2,
  bowOffset: number,
  count = 3,
): Vec2[] {
  const dx = toNode.x - fromNode.x;
  const dz = toNode.z - fromNode.z;
  const len = Math.hypot(dx, dz) || 1;
  const nx = -dz / len;
  const nz = dx / len;
  const pts: Vec2[] = [];
  for (let i = 1; i <= count; i++) {
    const t = i / (count + 1);
    const bulge = Math.sin(t * Math.PI) * bowOffset;
    pts.push({
      x: Math.round((fromNode.x + dx * t + nx * bulge) * 2) / 2,
      z: Math.round((fromNode.z + dz * t + nz * bulge) * 2) / 2,
    });
  }
  return pts;
}

/**
 * Automatic Splice Generator: Smooth S-curve / reverse chicane bend.
 */
export function generateAutoSCurveSplice(
  fromNode: Vec2,
  toNode: Vec2,
  amp: number,
): Vec2[] {
  const dx = toNode.x - fromNode.x;
  const dz = toNode.z - fromNode.z;
  const len = Math.hypot(dx, dz) || 1;
  const nx = -dz / len;
  const nz = dx / len;
  const ts = [0.22, 0.5, 0.78];
  return ts.map((t) => {
    const off = Math.sin(t * Math.PI * 2) * amp;
    return {
      x: Math.round((fromNode.x + dx * t + nx * off) * 2) / 2,
      z: Math.round((fromNode.z + dz * t + nz * off) * 2) / 2,
    };
  });
}

/**
 * Automatic Splice Generator: Evenly subdivide along current road alignment.
 */
export function generateAutoSubdivideSplice(geom: RoadGeometry, count = 3): Vec2[] {
  const pts: Vec2[] = [];
  for (let i = 1; i <= count; i++) {
    const t = i / (count + 1);
    const p = sampleRoadAt(geom, geom.length * t);
    pts.push({ x: Math.round(p.x * 2) / 2, z: Math.round(p.z * 2) / 2 });
  }
  return pts;
}

/**
 * Automatic Smoothing (Chaikin corner-cutting refinement) for sharp manual road bends.
 */
export function smoothSplicePointsChaikin(fromNode: Vec2, toNode: Vec2, existing: Vec2[]): Vec2[] {
  if (existing.length === 0) return [];
  const full = [fromNode, ...existing, toNode];
  const out: Vec2[] = [];
  for (let i = 0; i < full.length - 1; i++) {
    const a = full[i];
    const b = full[i + 1];
    const q = { x: a.x * 0.75 + b.x * 0.25, z: a.z * 0.75 + b.z * 0.25 };
    const r = { x: a.x * 0.25 + b.x * 0.75, z: a.z * 0.25 + b.z * 0.75 };
    if (i > 0) out.push({ x: Math.round(q.x * 2) / 2, z: Math.round(q.z * 2) / 2 });
    if (i < full.length - 2) out.push({ x: Math.round(r.x * 2) / 2, z: Math.round(r.z * 2) / 2 });
  }
  return out.slice(0, 12); // cap cleanly to keep editing nimble
}

/**
 * Evaluate cubic Bezier curve & tangent at t in [0, 1].
 */
export function evalCubicBezier(
  p0: Vec2,
  p1: Vec2,
  p2: Vec2,
  p3: Vec2,
  t: number,
): { x: number; z: number; heading: number } {
  const u = 1 - t;
  const tt = t * t;
  const uu = u * u;
  const uuu = uu * u;
  const ttt = tt * t;

  const x = uuu * p0.x + 3 * uu * t * p1.x + 3 * u * tt * p2.x + ttt * p3.x;
  const z = uuu * p0.z + 3 * uu * t * p1.z + 3 * u * tt * p2.z + ttt * p3.z;

  const dxdt =
    3 * uu * (p1.x - p0.x) +
    6 * u * t * (p2.x - p1.x) +
    3 * tt * (p3.x - p2.x);
  const dzdt =
    3 * uu * (p1.z - p0.z) +
    6 * u * t * (p2.z - p1.z) +
    3 * tt * (p3.z - p2.z);

  return { x, z, heading: Math.atan2(dzdt, dxdt) };
}

export function approxBezierLength(p0: Vec2, p1: Vec2, p2: Vec2, p3: Vec2, steps = 12): number {
  let len = 0;
  let prev = p0;
  for (let i = 1; i <= steps; i++) {
    const pt = evalCubicBezier(p0, p1, p2, p3, i / steps);
    len += Math.hypot(pt.x - prev.x, pt.z - prev.z);
    prev = pt;
  }
  return Math.max(2, len);
}

/**
 * Classify a turning movement between incoming heading and outgoing heading.
 * Correctly accounts for RHD vs LHD.
 */
export function classifyTurn(
  inHeading: number,
  outHeading: number,
  handedness: DriveHandedness,
): 'L' | 'T' | 'R' {
  // Angle difference in [-PI, PI]; in our (x east, z south) coords, positive dAngle is clockwise (turning RIGHT)
  let d = outHeading - inHeading;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;

  // Straight if within ~40 degrees
  if (Math.abs(d) < 0.72) return 'T';
  // Turning right (clockwise in top-down X-east Z-south)
  if (d > 0) return 'R';
  // Turning left (counter-clockwise)
  return 'L';
  void handedness;
}

/**
 * Returns true if the given turn is a "near-side" (curbside, non-conflicting) turn
 * vs a "cross-traffic" turn across oncoming lanes.
 */
export function isNearSideTurn(turn: 'L' | 'T' | 'R', handedness: DriveHandedness): boolean {
  return handedness === 'RHD' ? turn === 'R' : turn === 'L';
}

export type LaneArrowCode = 'T' | 'L' | 'R' | 'LT' | 'RT' | 'LR' | 'LTR';

const TURN_ORDER: TurnMovement[] = ['L', 'T', 'R'];

/**
 * Default lane movement arrows when no custom per-lane selection has been set.
 * Index 0 is the innermost lane (closest to the median).
 */
export function getDefaultLaneMovements(
  laneCount: number,
  laneIndex: number,
  handedness: DriveHandedness,
): TurnMovement[] {
  if (laneCount <= 1) return ['L', 'T', 'R'];
  const isInner = laneIndex === 0;
  const isOuter = laneIndex === laneCount - 1;
  if (laneCount === 2) {
    if (handedness === 'RHD') return isInner ? ['L', 'T'] : ['T', 'R'];
    return isInner ? ['T', 'R'] : ['L', 'T'];
  }
  if (isInner) return handedness === 'RHD' ? ['L'] : ['R'];
  if (isOuter) return handedness === 'RHD' ? ['T', 'R'] : ['L', 'T'];
  return ['T'];
}

/**
 * Returns the normalized allowed movements for a specific road lane.
 */
export function getLaneAllowedMovements(
  road: RoadSegment,
  direction: 'forward' | 'backward',
  laneIndex: number,
  handedness: DriveHandedness,
): TurnMovement[] {
  const count = direction === 'forward' ? road.lanesForward : road.lanesBackward;
  if (count <= 0) return [];
  const clamped = Math.max(0, Math.min(count - 1, laneIndex));
  const custom =
    direction === 'forward'
      ? road.laneMovementsForward?.[clamped]
      : road.laneMovementsBackward?.[clamped];
  if (custom && custom.length > 0) {
    const filtered = TURN_ORDER.filter((m) => custom.includes(m));
    if (filtered.length > 0) return filtered;
  }
  return getDefaultLaneMovements(count, clamped, handedness);
}

/**
 * Returns a complete per-lane array of allowed movements for a road approach.
 */
export function getAllLaneMovements(
  road: RoadSegment,
  direction: 'forward' | 'backward',
  handedness: DriveHandedness,
): TurnMovement[][] {
  const count = direction === 'forward' ? road.lanesForward : road.lanesBackward;
  const out: TurnMovement[][] = [];
  for (let i = 0; i < count; i++) {
    out.push([...getLaneAllowedMovements(road, direction, i, handedness)]);
  }
  return out;
}

/**
 * Maps any non-empty movement set to its canonical pavement arrow glyph code.
 */
export function getLaneArrowCode(movements: TurnMovement[]): LaneArrowCode {
  const hasL = movements.includes('L');
  const hasT = movements.includes('T');
  const hasR = movements.includes('R');
  if (hasL && hasT && hasR) return 'LTR';
  if (hasL && hasT) return 'LT';
  if (hasT && hasR) return 'RT';
  if (hasL && hasR) return 'LR';
  if (hasL) return 'L';
  if (hasR) return 'R';
  return 'T';
}

export function pointToSegmentDist(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const vx = bx - ax;
  const vz = bz - az;
  const wx = px - ax;
  const wz = pz - az;
  const c1 = wx * vx + wz * vz;
  if (c1 <= 0) return Math.hypot(px - ax, pz - az);
  const c2 = vx * vx + vz * vz;
  if (c2 <= c1) return Math.hypot(px - bx, pz - bz);
  const t = c1 / c2;
  return Math.hypot(px - (ax + t * vx), pz - (az + t * vz));
}

export interface BellMouthCorner {
  vertex: Vec2;       // theoretical sharp kerb intersection
  t1: Vec2;           // tangent point on leg i
  t2: Vec2;           // tangent point on leg i+1
  center: Vec2;       // fillet arc center
  radius: number;     // effective kerb return radius
  sweepAngle: number; // radians between adjacent legs
  points: Vec2[];     // sampled curve points from t1 to t2
  isStraight: boolean;
}

export interface BellMouthContour {
  points: Vec2[];           // closed CCW/CW outer polygon in world (x, z)
  corners: BellMouthCorner[];
  legEnds: {
    roadId: string;
    left: Vec2;
    right: Vec2;
    ux: number;
    uz: number;
    halfWidth: number;
  }[];
}

/**
 * Compute an exact highway-engineering bell-mouth curb return contour around
 * any intersection node (T-junction, 4-way, or arbitrary multi-leg skew).
 * `extraOffset` expands outward uniformly so asphalt (0), curb lip (+0.35),
 * and sidewalk apron (+1.85) stay perfectly concentric.
 */
export function computeBellMouthContour(
  node: IntersectionNode,
  geoms: Iterable<RoadGeometry>,
  extraOffset = 0,
  arcSteps = 12,
): BellMouthContour | null {
  interface Leg {
    roadId: string;
    ux: number;
    uz: number;
    angle: number;
    halfW: number;
    maxReach: number;
  }

  const legs: Leg[] = [];
  for (const g of geoms) {
    if (g.fromNode.id === node.id) {
      legs.push({
        roadId: g.road.id,
        ux: g.startUx,
        uz: g.startUz,
        angle: Math.atan2(g.startUz, g.startUx),
        halfW: g.halfWidthTotal + extraOffset,
        maxReach: g.length * 0.48,
      });
    } else if (g.toNode.id === node.id) {
      legs.push({
        roadId: g.road.id,
        ux: g.endUx,
        uz: g.endUz,
        angle: Math.atan2(g.endUz, g.endUx),
        halfW: g.halfWidthTotal + extraOffset,
        maxReach: g.length * 0.48,
      });
    }
  }

  if (legs.length < 2) return null;
  // Sort ascending by outgoing angle (clockwise sweep in X-east, Z-south)
  legs.sort((a, b) => a.angle - b.angle);

  const style = node.cornerStyle ?? 'bell_mouth';
  const baseR =
    style === 'square'
      ? 1.2
      : style === 'rounded'
        ? Math.max(2.5, Math.min(8.5, node.cornerRadius || 6.5))
        : Math.max(4.5, Math.min(20.0, (node.cornerRadius || 7.5) * 1.35));

  // For concentric outer sidewalk offset, reduce arc radius smoothly so curbs remain parallel
  const effectiveTargetR = Math.max(0.8, baseR - extraOffset);

  const points: Vec2[] = [];
  const corners: BellMouthCorner[] = [];
  const legEnds: BellMouthContour['legEnds'] = [];

  for (let i = 0; i < legs.length; i++) {
    const a = legs[i];
    const b = legs[(i + 1) % legs.length];

    // Sweep angle clockwise from leg a to leg b in (0, 2*PI)
    let sweep = b.angle - a.angle;
    if (sweep <= 0) sweep += Math.PI * 2;

    // Right-hand (clockwise) normal of leg a = (-a.uz, a.ux)
    const naX = -a.uz;
    const naZ = a.ux;
    // Left-hand (counter-clockwise) normal of leg b = (b.uz, -b.ux)
    const nbX = b.uz;
    const nbZ = -b.ux;

    // Edge anchor points at node plane
    const paX = node.x + naX * a.halfW;
    const paZ = node.z + naZ * a.halfW;
    const pbX = node.x + nbX * b.halfW;
    const pbZ = node.z + nbZ * b.halfW;

    legEnds.push({
      roadId: a.roadId,
      left: { x: node.x - naX * a.halfW, z: node.z - naZ * a.halfW },
      right: { x: paX, z: paZ },
      ux: a.ux,
      uz: a.uz,
      halfWidth: a.halfW,
    });

    // Near-collinear back edge (e.g., straight side of a T-junction): connect smoothly with zero bulge
    const cross = a.ux * b.uz - a.uz * b.ux;
    if (sweep > Math.PI * 0.91 && sweep < Math.PI * 1.09 || Math.abs(cross) < 0.08) {
      const midDist = Math.max(a.halfW, b.halfW) * 0.15;
      const p1 = { x: paX + a.ux * midDist, z: paZ + a.uz * midDist };
      const p2 = { x: pbX + b.ux * midDist, z: pbZ + b.uz * midDist };
      points.push(p1, p2);
      corners.push({
        vertex: { x: (p1.x + p2.x) * 0.5, z: (p1.z + p2.z) * 0.5 },
        t1: p1,
        t2: p2,
        center: { x: (p1.x + p2.x) * 0.5, z: (p1.z + p2.z) * 0.5 },
        radius: 0,
        sweepAngle: sweep,
        points: [p1, p2],
        isStraight: true,
      });
      continue;
    }

    // Solve line intersection: pa + tA * a.u = pb + tB * b.u
    const dx = pbX - paX;
    const dz = pbZ - paZ;
    const tA = (dx * b.uz - dz * b.ux) / cross;
    const tB = (dx * a.uz - dz * a.ux) / cross;

    // Sharp corner vertex V
    const vx = paX + tA * a.ux;
    const vz = paZ + tA * a.uz;

    // For obtuse (>180) reflex wedge fallback, just connect edges cleanly
    if (sweep >= Math.PI * 1.09) {
      points.push({ x: vx, z: vz });
      corners.push({
        vertex: { x: vx, z: vz },
        t1: { x: vx, z: vz },
        t2: { x: vx, z: vz },
        center: { x: vx, z: vz },
        radius: 0,
        sweepAngle: sweep,
        points: [{ x: vx, z: vz }],
        isStraight: true,
      });
      continue;
    }

    // Exact tangent distance T = R / tan(sweep / 2)
    const halfAngle = sweep * 0.5;
    const tanHalf = Math.tan(halfAngle);
    const maxTangent = Math.max(
      1.5,
      Math.min(a.maxReach - Math.max(0, tA), b.maxReach - Math.max(0, tB), 28),
    );
    const rawT = effectiveTargetR / Math.max(0.2, tanHalf);
    const T = Math.min(rawT, maxTangent);
    const effR = T * tanHalf;

    const t1 = { x: vx + a.ux * T, z: vz + a.uz * T };
    const t2 = { x: vx + b.ux * T, z: vz + b.uz * T };

    // Circle center C sits on corner angle bisector distance effR / sin(halfAngle) from V
    const bisX = a.ux + b.ux;
    const bisZ = a.uz + b.uz;
    const bisLen = Math.hypot(bisX, bisZ) || 1;
    const sinHalf = Math.max(0.15, Math.sin(halfAngle));
    const cx = vx + (bisX / bisLen) * (effR / sinHalf);
    const cz = vz + (bisZ / bisLen) * (effR / sinHalf);

    const startAng = Math.atan2(t1.z - cz, t1.x - cx);
    const endAng = Math.atan2(t2.z - cz, t2.x - cx);

    // Choose the shorter arc sweeping from t1 to t2 (inside the corner wedge)
    let dAng = endAng - startAng;
    while (dAng > Math.PI) dAng -= Math.PI * 2;
    while (dAng < -Math.PI) dAng += Math.PI * 2;

    const curvePts: Vec2[] = [];
    for (let s = 0; s <= arcSteps; s++) {
      const ang = startAng + (dAng * s) / arcSteps;
      const pt = { x: cx + Math.cos(ang) * effR, z: cz + Math.sin(ang) * effR };
      curvePts.push(pt);
      points.push(pt);
    }

    corners.push({
      vertex: { x: vx, z: vz },
      t1,
      t2,
      center: { x: cx, z: cz },
      radius: effR,
      sweepAngle: sweep,
      points: curvePts,
      isStraight: false,
    });
  }

  return { points, corners, legEnds };
}

export interface BusStopSnapResult {
  snapped: boolean;
  roadId?: string;
  side?: 1 | -1;
  x: number;
  z: number;
  rotation: number;
}

/**
 * Computes the exact outer carriageway edge distance from road centerline on side `s` (+1 right of from->to, -1 left).
 * Accounts for asymmetric lane counts, medians, shoulders, and one-way roads.
 */
export function getRoadOuterEdgeDistance(
  geom: RoadGeometry,
  side: 1 | -1,
): number {
  const { road, medianHalf, forwardWidth, backwardWidth, sideSign, halfWidthTotal } = geom;
  if (road.lanesForward === 0 || road.lanesBackward === 0) {
    return halfWidthTotal;
  }
  const isForwardSide = side === sideSign;
  const sideCarriageway = isForwardSide ? forwardWidth : backwardWidth;
  const innerFacilities = getInnerRoadsideFacilityWidth(road, side);
  const shoulderIsInner = road.shoulderPosition === 'median' && isMedianSide(road);
  const outerShoulder = shoulderIsInner ? 0 : Math.max(0, road.shoulderWidth ?? 0);
  return medianHalf + innerFacilities + sideCarriageway + outerShoulder;
}

/**
 * Precisely snaps a bus stop bay flush to the outer edge of the nearest road
 * on the right side of travel with its shelter/passengers oriented outward onto the verge.
 */
export function snapBusStopToRoad(
  wx: number,
  wz: number,
  geoms: Map<string, RoadGeometry>,
  bayWidth = 3.4,
  bayLength = 16,
  maxSnapDist = 20,
): BusStopSnapResult {
  let bestRoad: RoadGeometry | null = null;
  let bestAlong = 0;
  let bestEdgeDist = Infinity;
  let bestSide: 1 | -1 = 1;
  let bestSample: RoadSample | null = null;

  for (const g of geoms.values()) {
    const info = distanceToRoad(g, wx, wz);
    const sp = sampleRoadAt(g, info.along);
    const signedLat = (wx - sp.x) * sp.rx + (wz - sp.z) * sp.rz;

    // Pick side: one-way roads default to the right side of their active travel direction;
    // two-way roads snap to whichever curb the cursor is on (+1 right of from->to if centered).
    let side: 1 | -1;
    if (g.road.lanesForward > 0 && g.road.lanesBackward === 0) {
      side = Math.abs(signedLat) > g.halfWidthTotal + 3 && signedLat < 0 ? -1 : 1;
    } else if (g.road.lanesBackward > 0 && g.road.lanesForward === 0) {
      side = Math.abs(signedLat) > g.halfWidthTotal + 3 && signedLat > 0 ? 1 : -1;
    } else {
      side = signedLat >= -0.25 ? 1 : -1;
    }

    const outerEdge = getRoadOuterEdgeDistance(g, side);
    const distFromEdge = Math.abs(Math.abs(signedLat) - outerEdge);
    // Allow generous snap distance from centerline too so clicking on the road snaps cleanly to the curb
    const effectiveDist = Math.abs(signedLat) <= outerEdge + bayWidth ? distFromEdge * 0.5 : distFromEdge;

    if (effectiveDist < bestEdgeDist && Math.abs(signedLat) <= outerEdge + maxSnapDist) {
      bestEdgeDist = effectiveDist;
      bestRoad = g;
      bestAlong = info.along;
      bestSide = side;
      bestSample = sp;
    }
  }

  if (!bestRoad || !bestSample) {
    return { snapped: false, x: wx, z: wz, rotation: 0 };
  }

  const halfLen = Math.max(1, bayLength * 0.5);
  const minD = bestRoad.trimFrom + halfLen + 0.4;
  const maxD = bestRoad.length - bestRoad.trimTo - halfLen - 0.4;
  const clampedAlong =
    maxD >= minD
      ? Math.max(minD, Math.min(maxD, bestAlong))
      : Math.max(0, Math.min(bestRoad.length, (bestRoad.trimFrom + bestRoad.length - bestRoad.trimTo) * 0.5));

  const sp = sampleRoadAt(bestRoad, clampedAlong);
  const outerEdge = getRoadOuterEdgeDistance(bestRoad, bestSide);
  // Bay center offset places inner bay edge (-bayW/2 local Z) flush against exact outerEdge line
  const centerLat = bestSide * (outerEdge + bayWidth * 0.5);

  return {
    snapped: true,
    roadId: bestRoad.road.id,
    side: bestSide,
    x: sp.x + sp.rx * centerLat,
    z: sp.z + sp.rz * centerLat,
    // rotation = heading on +1 side (shelter at +Z => +normal outward verge)
    // rotation = heading + PI on -1 side (shelter at +Z => -normal outward verge)
    rotation: bestSide === 1 ? sp.heading : sp.heading + Math.PI,
  };
}

export interface LaneConnector {
  id: string;
  nodeId: string;
  fromRoadId: string;
  fromDir: 'forward' | 'backward';
  fromLane: number;
  toRoadId: string;
  toDir: 'forward' | 'backward';
  toLane: number;
  turn: TurnMovement;
  p0: Vec2;
  p1: Vec2;
  p2: Vec2;
  p3: Vec2;
}

/**
 * Computes exact lane-to-lane cubic Bezier connectors for an intersection or 2-road join node.
 * Start points snap directly to inbound stopline centers (accounting for stopLineOffset),
 * and end points snap directly to outbound lane mouths using exact road geometry & lane widths.
 */
export function computeNodeConnectors(
  node: IntersectionNode,
  geoms: Map<string, RoadGeometry>,
  handedness: DriveHandedness,
): LaneConnector[] {
  const legs = Array.from(geoms.values()).filter(
    (g) => g.fromNode.id === node.id || g.toNode.id === node.id,
  );
  if (legs.length < 2) return [];

  const isTwoLegJoin = legs.length === 2;
  const connectors: LaneConnector[] = [];

  for (const inG of legs) {
    const isTo = inG.toNode.id === node.id;
    const inDir: 'forward' | 'backward' = isTo ? 'forward' : 'backward';
    const inLanes = inDir === 'forward' ? inG.road.lanesForward : inG.road.lanesBackward;
    if (inLanes <= 0) continue;

    const actualInUsable = Math.max(0.5, inG.length - inG.trimFrom - inG.trimTo);
    const stopSetback = Math.max(
      0,
      isTo ? (inG.road.stopLineOffsetTo ?? 0) : (inG.road.stopLineOffsetFrom ?? 0),
    );
    const sIn = Math.max(0, actualInUsable - Math.min(actualInUsable - 0.1, isTwoLegJoin ? 0 : 0.35 + stopSetback));
    const inSampleEnd = sampleRoadAt(
      inG,
      inDir === 'forward' ? inG.trimFrom + sIn : inG.length - inG.trimTo - sIn,
    );
    const inHeading = inDir === 'forward' ? inSampleEnd.heading : inSampleEnd.heading + Math.PI;

    // Collect valid outbound road legs (excluding U-turn back onto same road)
    const outLegs: { geom: RoadGeometry; dir: 'forward' | 'backward'; lanes: number; turn: TurnMovement; heading: number }[] = [];
    for (const outG of legs) {
      if (outG.road.id === inG.road.id) continue;
      const outDir: 'forward' | 'backward' = outG.fromNode.id === node.id ? 'forward' : 'backward';
      const outLanes = outDir === 'forward' ? outG.road.lanesForward : outG.road.lanesBackward;
      if (outLanes <= 0) continue;
      const outSampleStart = sampleRoadAt(
        outG,
        outDir === 'forward' ? outG.trimFrom : outG.length - outG.trimTo,
      );
      const outHeading = outDir === 'forward' ? outSampleStart.heading : outSampleStart.heading + Math.PI;
      outLegs.push({
        geom: outG,
        dir: outDir,
        lanes: outLanes,
        turn: classifyTurn(inHeading, outHeading, handedness),
        heading: outHeading,
      });
    }
    if (outLegs.length === 0) continue;

    for (let inL = 0; inL < inLanes; inL++) {
      const startPos = roadLaneToWorld(inG, inDir, inL, sIn);
      const allowed = getLaneAllowedMovements(inG.road, inDir, inL, handedness);
      const matchingOut = isTwoLegJoin
        ? outLegs
        : outLegs.filter((o) => allowed.includes(o.turn));
      const targets = matchingOut.length > 0 ? matchingOut : outLegs;

      for (const out of targets) {
        const outL = Math.min(out.lanes - 1, inL);
        const endPos = roadLaneToWorld(out.geom, out.dir, outL, 0);
        const p0 = { x: startPos.x, z: startPos.z };
        const p3 = { x: endPos.x, z: endPos.z };

        let p1: Vec2;
        let p2: Vec2;
        if (node.controlType === 'roundabout') {
          const rCirc = (node.roundaboutRadius ?? 11.5) + (node.roundaboutLanes ?? 2) * 1.9;
          const a0 = Math.atan2(p0.z - node.z, p0.x - node.x);
          const a3 = Math.atan2(p3.z - node.z, p3.x - node.x);
          let delta = a3 - a0;
          if (handedness === 'LHD') {
            while (delta <= 0.25) delta += Math.PI * 2;
          } else {
            while (delta >= -0.25) delta -= Math.PI * 2;
          }
          const a1 = a0 + delta * 0.34;
          const a2 = a0 + delta * 0.67;
          const boost = 1.0 + Math.abs(delta) * 0.14;
          p1 = { x: node.x + Math.cos(a1) * rCirc * boost, z: node.z + Math.sin(a1) * rCirc * boost };
          p2 = { x: node.x + Math.cos(a2) * rCirc * boost, z: node.z + Math.sin(a2) * rCirc * boost };
        } else {
          const chordDist = Math.hypot(p3.x - p0.x, p3.z - p0.z);
          const pull = Math.max(1.5, chordDist * 0.42);
          p1 = { x: p0.x + Math.cos(startPos.heading) * pull, z: p0.z + Math.sin(startPos.heading) * pull };
          p2 = { x: p3.x - Math.cos(endPos.heading) * pull, z: p3.z - Math.sin(endPos.heading) * pull };
        }

        const cid = `${node.id}:${inG.road.id}:${inDir}:${inL}->${out.geom.road.id}:${out.dir}:${outL}`;
        const ov = node.connectorOverrides?.[cid];
        const finalP0 = ov?.p0 ?? p0;
        const finalP3 = ov?.p3 ?? p3;
        let finalP1 = p1;
        let finalP2 = p2;
        if (ov?.mid) {
          finalP1 = { x: ov.mid.x - (finalP3.x - finalP0.x) * 0.18, z: ov.mid.z - (finalP3.z - finalP0.z) * 0.18 };
          finalP2 = { x: ov.mid.x + (finalP3.x - finalP0.x) * 0.18, z: ov.mid.z + (finalP3.z - finalP0.z) * 0.18 };
        }

        connectors.push({
          id: cid,
          nodeId: node.id,
          fromRoadId: inG.road.id,
          fromDir: inDir,
          fromLane: inL,
          toRoadId: out.geom.road.id,
          toDir: out.dir,
          toLane: outL,
          turn: out.turn,
          p0: finalP0,
          p1: finalP1,
          p2: finalP2,
          p3: finalP3,
        });
      }
    }
  }

  return connectors;
}



