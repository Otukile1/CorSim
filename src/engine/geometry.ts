import { DriveHandedness, IntersectionNode, RoadSegment, TrafficNetwork, TurnMovement } from '../types/traffic';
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

export function getNodeClearance(node: IntersectionNode, network: TrafficNetwork): number {
  if (node.controlType === 'external') return 0;
  if (node.controlType === 'roundabout') {
    const inner = node.roundaboutRadius ?? 11.5;
    const circLanes = node.roundaboutLanes ?? 2;
    return inner + circLanes * 3.8 + 4.5;
  }
  let maxHalf = 7.5;
  for (const r of network.roads) {
    if (r.fromNodeId === node.id || r.toNodeId === node.id) {
      const mHalf = r.medianType === 'none' ? 0 : (r.medianWidth || 0.4) * 0.5;
      const w =
        Math.max(r.lanesForward, r.lanesBackward) * r.laneWidth +
        mHalf +
        r.shoulderWidth;
      if (w > maxHalf) maxHalf = w;
    }
  }
  return maxHalf + 3.2;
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
    const medianHalf = road.medianType === 'none' ? 0 : Math.max(0.15, road.medianWidth * 0.5);
    const forwardWidth = getRoadLaneLayout(road, 'forward').totalWidth;
    const backwardWidth = getRoadLaneLayout(road, 'backward').totalWidth;
    const halfWidthTotal = Math.max(forwardWidth, backwardWidth) + medianHalf + road.shoulderWidth;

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
 * Lateral offset from road centerline for a given travel direction & lane index.
 */
export function getLaneLateralOffset(
  geom: RoadGeometry,
  direction: 'forward' | 'backward',
  laneIndex: number,
  extraOffset = 0,
): number {
  const { medianHalf, sideSign, road } = geom;
  const layout = getRoadLaneLayout(road, direction);
  const clampedLane = Math.max(0, Math.min(layout.entries.length - 1, laneIndex));
  const distFromCenter = medianHalf + layout.entries[clampedLane].centerFromMedian;
  const dirSign = direction === 'forward' ? 1 : -1;
  return sideSign * dirSign * distFromCenter + extraOffset;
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

