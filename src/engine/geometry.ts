import { ConnectorOverride, DriveHandedness, IntersectionNode, RoadSegment, StreetAsset, TrafficNetwork, TurnMovement } from '../types/traffic';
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
  medianShoulder: number;
  shoulderLeft: number;
  shoulderRight: number;
  forwardWidth: number;
  backwardWidth: number;
  leftHalfWidth: number; // exact distance from centerline to -rx/-rz outer pavement edge
  rightHalfWidth: number; // exact distance from centerline to +rx/+rz outer pavement edge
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
  const mapScale = Math.max(0.35, Math.min(3.0, network.mapBackground?.laneScaleFactor ?? 1.0));
  let maxHalf = 4.2;
  for (const r of network.roads) {
    if (r.fromNodeId === node.id || r.toNodeId === node.id) {
      const mHalf = r.medianType === 'none' ? 0 : (r.medianWidth || 0.4) * 0.5 * mapScale;
      const isOneWaySingle = r.lanesBackward === 0 || r.lanesForward === 0;
      const activeLanes = Math.max(r.lanesForward, r.lanesBackward);
      const w = isOneWaySingle
        ? activeLanes * r.laneWidth * mapScale * 0.5 + r.shoulderWidth * mapScale
        : activeLanes * r.laneWidth * mapScale + mHalf + r.shoulderWidth * mapScale;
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

  const mapScale = Math.max(0.35, Math.min(3.0, network.mapBackground?.laneScaleFactor ?? 1.0));

  for (const rawRoad of network.roads) {
    const road: RoadSegment =
      Math.abs(mapScale - 1.0) < 0.001
        ? rawRoad
        : {
            ...rawRoad,
            laneWidth: rawRoad.laneWidth * mapScale,
            shoulderWidth: (rawRoad.shoulderWidth ?? 0) * mapScale,
            medianWidth: (rawRoad.medianWidth ?? 0) * mapScale,
            laneConfigsForward: rawRoad.laneConfigsForward?.map((c) =>
              c.width ? { ...c, width: c.width * mapScale } : c,
            ),
            laneConfigsBackward: rawRoad.laneConfigsBackward?.map((c) =>
              c.width ? { ...c, width: c.width * mapScale } : c,
            ),
          };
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
    const shSide = road.shoulderSide ?? 'both';
    const shoulder = Math.max(0, road.shoulderWidth ?? 0);
    const shoulderLeft = shSide === 'left' || shSide === 'both' ? shoulder : 0;
    const shoulderRight = shSide === 'right' || shSide === 'both' ? shoulder : 0;
    const medianShoulder =
      !isOneWaySingle && road.medianType !== 'none'
        ? Math.max(0, road.medianShoulderWidth ?? 0)
        : 0;
    const halfWidthTotal = isOneWaySingle
      ? Math.max(forwardWidth, backwardWidth) * 0.5 + Math.max(shoulderLeft, shoulderRight)
      : Math.max(forwardWidth, backwardWidth) + medianHalf + medianShoulder + Math.max(shoulderLeft, shoulderRight);
    const leftHalfWidth = isOneWaySingle
      ? Math.max(forwardWidth, backwardWidth) * 0.5 + shoulderLeft
      : medianHalf + medianShoulder + (sideSign === -1 ? forwardWidth : backwardWidth) + shoulderLeft;
    const rightHalfWidth = isOneWaySingle
      ? Math.max(forwardWidth, backwardWidth) * 0.5 + shoulderRight
      : medianHalf + medianShoulder + (sideSign === 1 ? forwardWidth : backwardWidth) + shoulderRight;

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
      medianShoulder,
      shoulderLeft,
      shoulderRight,
      forwardWidth,
      backwardWidth,
      leftHalfWidth,
      rightHalfWidth,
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
  return sideSign * dirSign * (medianHalf + geom.medianShoulder + distFromInner);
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
    halfWRight: number; // clockwise side of outgoing leg vector (na = (-uz, ux))
    halfWLeft: number; // counter-clockwise side of outgoing leg vector (nb = (uz, -ux))
    maxReach: number;
  }

  const legs: Leg[] = [];
  for (const g of geoms) {
    if (g.fromNode.id === node.id) {
      // Outgoing leg = from->to; road's +rx/+rz matches (-startUz, startUx) = clockwise side!
      legs.push({
        roadId: g.road.id,
        ux: g.startUx,
        uz: g.startUz,
        angle: Math.atan2(g.startUz, g.startUx),
        halfWRight: g.rightHalfWidth + extraOffset,
        halfWLeft: g.leftHalfWidth + extraOffset,
        maxReach: g.length * 0.48,
      });
    } else if (g.toNode.id === node.id) {
      // Outgoing leg = to->from (reversed!); clockwise side is road's -rx/-rz (leftHalfWidth)!
      legs.push({
        roadId: g.road.id,
        ux: g.endUx,
        uz: g.endUz,
        angle: Math.atan2(g.endUz, g.endUx),
        halfWRight: g.leftHalfWidth + extraOffset,
        halfWLeft: g.rightHalfWidth + extraOffset,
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

    // Edge anchor points at node plane using EXACT per-side carriageway width
    const paX = node.x + naX * a.halfWRight;
    const paZ = node.z + naZ * a.halfWRight;
    const pbX = node.x + nbX * b.halfWLeft;
    const pbZ = node.z + nbZ * b.halfWLeft;

    legEnds.push({
      roadId: a.roadId,
      left: { x: node.x - naX * a.halfWLeft, z: node.z - naZ * a.halfWLeft },
      right: { x: paX, z: paZ },
      ux: a.ux,
      uz: a.uz,
      halfWidth: (a.halfWLeft + a.halfWRight) * 0.5,
    });

    // Near-collinear back edge (e.g., straight side of a T-junction): connect smoothly with zero bulge
    const cross = a.ux * b.uz - a.uz * b.ux;
    if (sweep > Math.PI * 0.91 && sweep < Math.PI * 1.09 || Math.abs(cross) < 0.08) {
      const midDist = Math.max(a.halfWRight, b.halfWLeft) * 0.15;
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
  return side === 1 ? geom.rightHalfWidth : geom.leftHalfWidth;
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

/**
 * Returns the local-space polygon vertices for a bus stop bay.
 * Uses custom `asset.points` when reshaped; otherwise generates the standard SADC tapered bay.
 */
export function getBusStopBayPoints(
  asset: Pick<StreetAsset, 'length' | 'width' | 'taperInM' | 'taperOutM' | 'points'>,
): Vec2[] {
  if (asset.points && asset.points.length >= 3) {
    return asset.points.map((p) => ({ x: p.x, z: p.z }));
  }
  const len = asset.length ?? 16;
  const wid = asset.width ?? 3.4;
  const tIn = Math.min(len * 0.42, Math.max(0, asset.taperInM ?? 4.5));
  const tOut = Math.min(len * 0.42, Math.max(0, asset.taperOutM ?? 4.5));
  const hl = len * 0.5;
  const hw = wid * 0.5;
  return [
    { x: -hl, z: -hw },       // road-side entry
    { x: hl, z: -hw },        // road-side exit
    { x: hl - tOut, z: hw },  // verge-side exit taper corner
    { x: -hl + tIn, z: hw },  // verge-side entry taper corner
  ];
}

export function getPolygonBounds(pts: Vec2[]): {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  cx: number;
  cz: number;
} {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  if (!Number.isFinite(minX)) {
    return { minX: -1, maxX: 1, minZ: -1, maxZ: 1, cx: 0, cz: 0 };
  }
  return {
    minX,
    maxX,
    minZ,
    maxZ,
    cx: (minX + maxX) * 0.5,
    cz: (minZ + maxZ) * 0.5,
  };
}

export function insertPolygonVertexNearestEdge(
  pts: Vec2[],
  lx: number,
  lz: number,
): { points: Vec2[]; insertedIndex: number } {
  const n = pts.length;
  let bestIdx = n;
  let bestDist = Infinity;
  let bestPt: Vec2 = { x: Math.round(lx * 10) / 10, z: Math.round(lz * 10) / 10 };
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    const vx = b.x - a.x;
    const vz = b.z - a.z;
    const len2 = vx * vx + vz * vz;
    const t = len2 > 1e-4 ? Math.max(0.05, Math.min(0.95, ((lx - a.x) * vx + (lz - a.z) * vz) / len2)) : 0.5;
    const px = a.x + t * vx;
    const pz = a.z + t * vz;
    const d = Math.hypot(lx - px, lz - pz);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i + 1;
      bestPt = { x: Math.round(lx * 10) / 10, z: Math.round(lz * 10) / 10 };
    }
  }
  const next = [...pts.map((p) => ({ ...p }))];
  next.splice(bestIdx, 0, bestPt);
  return { points: next, insertedIndex: bestIdx };
}

export interface RoadBusBaySpan {
  assetId: string;
  side: 1 | -1; // +1 = right of from->to tangent, -1 = left of from->to tangent
  direction: 'forward' | 'backward';
  dStart: number;
  dFullStart: number;
  dFullEnd: number;
  dEnd: number;
  extraWidth: number;
  profile: { d: number; extra: number }[]; // sorted along-road outer envelope
  asset: StreetAsset;
}

/**
 * Projects all merged bus_stop assets connected to (or flush with) a road onto its centerline
 * so curbs, shoulders, pavement, cycle lanes, sidewalks, and bus agents wrap around the exact bay shape.
 */
export function getRoadBusBaySpans(
  geom: RoadGeometry,
  assets: StreetAsset[] | undefined,
): RoadBusBaySpan[] {
  if (!assets || assets.length === 0) return [];
  const spans: RoadBusBaySpan[] = [];
  for (const a of assets) {
    if (a.type !== 'bus_stop' || a.mergedWithRoad === false) continue;
    const isLinked = a.roadId === geom.road.id;
    const centerInfo = distanceToRoad(geom, a.x, a.z);
    const centerSp = sampleRoadAt(geom, centerInfo.along);
    const centerLat = (a.x - centerSp.x) * centerSp.rx + (a.z - centerSp.z) * centerSp.rz;
    const side: 1 | -1 = centerLat >= 0 ? 1 : -1;
    const outerEdge = getRoadOuterEdgeDistance(geom, side);
    if (!isLinked) {
      if (a.roadId) continue; // explicitly linked to another road
      if (centerInfo.along < 0 || centerInfo.along > geom.length) continue;
      if (Math.abs(Math.abs(centerLat) - outerEdge) > (a.width ?? 3.4) + 3.0) continue;
    }

    const localPts = getBusStopBayPoints(a);
    const cos = Math.cos(a.rotation);
    const sin = Math.sin(a.rotation);
    const proj: { d: number; extra: number }[] = [];
    for (const lp of localPts) {
      const wx = a.x + lp.x * cos - lp.z * sin;
      const wz = a.z + lp.x * sin + lp.z * cos;
      const info = distanceToRoad(geom, wx, wz);
      const sp = sampleRoadAt(geom, info.along);
      const signedLat = (wx - sp.x) * sp.rx + (wz - sp.z) * sp.rz;
      const outward = signedLat * side - outerEdge;
      proj.push({
        d: Math.max(0.2, Math.min(geom.length - 0.2, info.along)),
        extra: Math.max(0, outward),
      });
    }
    if (proj.length < 3) continue;

    // Build sorted upper outer envelope profile along d
    const dMin = Math.min(...proj.map((p) => p.d));
    const dMax = Math.max(...proj.map((p) => p.d));
    if (dMax - dMin < 2) continue;
    const maxExtra = Math.max(...proj.map((p) => p.extra));
    if (maxExtra < 0.25) continue;

    const sampleCount = Math.max(12, Math.min(60, Math.ceil((dMax - dMin) * 1.2)));
    const rawStations: number[] = [];
    for (let i = 0; i <= sampleCount; i++) {
      rawStations.push(dMin + ((dMax - dMin) * i) / sampleCount);
    }
    for (const p of proj) rawStations.push(p.d);
    rawStations.sort((u, v) => u - v);
    const stations: number[] = [];
    for (const s of rawStations) {
      if (stations.length === 0 || s - stations[stations.length - 1] > 0.05) {
        stations.push(s);
      }
    }

    const profile: { d: number; extra: number }[] = stations.map((d) => {
      let best = 0;
      for (let i = 0; i < proj.length; i++) {
        const p0 = proj[i];
        const p1 = proj[(i + 1) % proj.length];
        const lo = Math.min(p0.d, p1.d);
        const hi = Math.max(p0.d, p1.d);
        if (d >= lo - 0.01 && d <= hi + 0.01) {
          const span = Math.abs(p1.d - p0.d);
          const t = span > 1e-4 ? Math.max(0, Math.min(1, (d - p0.d) / (p1.d - p0.d))) : 0.5;
          const val = p0.extra + (p1.extra - p0.extra) * t;
          if (val > best) best = val;
        }
      }
      return { d, extra: best };
    });
    // Ensure clean flush connection at both ends
    profile[0] = { d: dMin, extra: 0 };
    profile[profile.length - 1] = { d: dMax, extra: 0 };

    // Estimate full-width plateau bounds for bus dwell & taper interpolation
    const fullThresh = maxExtra * 0.85;
    let dFullStart = dMin;
    let dFullEnd = dMax;
    for (const p of profile) {
      if (p.extra >= fullThresh) { dFullStart = p.d; break; }
    }
    for (let i = profile.length - 1; i >= 0; i--) {
      if (profile[i].extra >= fullThresh) { dFullEnd = profile[i].d; break; }
    }
    if (dFullEnd < dFullStart) {
      const mid = (dMin + dMax) * 0.5;
      dFullStart = mid;
      dFullEnd = mid;
    }

    // Determine traffic direction on this side (handles both LHD & RHD via geom.sideSign)
    let direction: 'forward' | 'backward' = side === geom.sideSign ? 'forward' : 'backward';
    if (geom.road.lanesForward > 0 && geom.road.lanesBackward === 0) direction = 'forward';
    if (geom.road.lanesBackward > 0 && geom.road.lanesForward === 0) direction = 'backward';

    spans.push({
      assetId: a.id,
      side,
      direction,
      dStart: dMin,
      dFullStart,
      dFullEnd,
      dEnd: dMax,
      extraWidth: maxExtra,
      profile,
      asset: a,
    });
  }
  return spans;
}

/**
 * Evaluates the outward pavement bulge (meters past normal road outer edge) at station `d` on `side`.
 */
export function getBusBayExtraAt(
  spans: RoadBusBaySpan[],
  side: 1 | -1,
  d: number,
): number {
  let maxExtra = 0;
  for (const sp of spans) {
    if (sp.side !== side || d <= sp.dStart || d >= sp.dEnd) continue;
    const prof = sp.profile;
    for (let i = 0; i < prof.length - 1; i++) {
      const a = prof[i];
      const b = prof[i + 1];
      if (d >= a.d && d <= b.d) {
        const len = b.d - a.d;
        const t = len > 1e-4 ? (d - a.d) / len : 0;
        const val = a.extra + (b.extra - a.extra) * t;
        if (val > maxExtra) maxExtra = val;
        break;
      }
    }
  }
  return maxExtra;
}

/**
 * Builds road slice samples including exact bus-bay taper vertex stations so curves/bulges render razor sharp.
 */
export function getRoadSliceSamplesWithBays(
  geom: RoadGeometry,
  startD: number,
  endD: number,
  baseStep: number,
  spans: RoadBusBaySpan[],
): RoadSample[] {
  if (spans.length === 0) return getRoadSliceSamples(geom, startD, endD, baseStep);
  const ds: number[] = [];
  const a = Math.max(0, startD);
  const b = Math.min(geom.length, endD);
  if (b <= a) return [];
  for (let d = a; d < b; d += baseStep) ds.push(d);
  ds.push(b);
  for (const sp of spans) {
    for (const p of sp.profile) {
      if (p.d >= a && p.d <= b) ds.push(p.d);
    }
  }
  ds.sort((u, v) => u - v);
  const unique: number[] = [];
  for (const d of ds) {
    if (unique.length === 0 || d - unique[unique.length - 1] > 0.08) unique.push(d);
  }
  return unique.map((d) => sampleRoadAt(geom, d));
}

export interface LaneConnector {
  id: string;
  nodeId: string;
  fromRoadId: string;
  fromDir: 'forward' | 'backward';
  fromLane: number;
  origFromLane: number;
  toRoadId: string;
  toDir: 'forward' | 'backward';
  toLane: number;
  origToLane: number;
  turn: TurnMovement;
  extendFromM: number;
  extendToM: number;
  splicePoints: Vec2[];
  disabled: boolean;
  deleted: boolean;
  p0: Vec2;
  p1: Vec2;
  p2: Vec2;
  p3: Vec2;
  sInBase: number;
  sOutBase: number;
}

/**
 * Evaluates a connector's polyline points (honoring user splice points if present, else smooth cubic Bezier).
 */
export function sampleConnectorPoints(c: LaneConnector, steps = 18): Vec2[] {
  if (c.splicePoints && c.splicePoints.length > 0) {
    const raw = [c.p0, ...c.splicePoints, c.p3];
    const pts: Vec2[] = [raw[0]];
    for (let i = 0; i < raw.length - 1; i++) {
      const a = raw[i];
      const b = raw[i + 1];
      const segs = Math.max(4, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 2.2));
      for (let k = 1; k <= segs; k++) {
        const t = k / segs;
        pts.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
      }
    }
    return pts;
  }
  const pts: Vec2[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    pts.push({
      x: mt * mt * mt * c.p0.x + 3 * mt * mt * t * c.p1.x + 3 * mt * t * t * c.p2.x + t * t * t * c.p3.x,
      z: mt * mt * mt * c.p0.z + 3 * mt * mt * t * c.p1.z + 3 * mt * t * t * c.p2.z + t * t * t * c.p3.z,
    });
  }
  return pts;
}

/**
 * Computes exact lane-to-lane cubic Bezier connectors for an intersection or 2-road join node.
 * Start points snap directly to inbound stopline centers (accounting for stopLineOffset),
 * and end points snap directly to outbound lane mouths using exact road geometry & lane widths.
 * Optional `overrides` lets users extend, reassign lanes, splice, disable, or delete individual connectors.
 */
export function computeNodeConnectors(
  node: IntersectionNode,
  geoms: Map<string, RoadGeometry>,
  handedness: DriveHandedness,
  overrides?: ConnectorOverride[],
): LaneConnector[] {
  const legs = Array.from(geoms.values()).filter(
    (g) => g.fromNode.id === node.id || g.toNode.id === node.id,
  );
  if (legs.length < 2) return [];

  const ovMap = new Map<string, ConnectorOverride>();
  if (overrides) {
    for (const ov of overrides) {
      if (ov.nodeId === node.id) ovMap.set(ov.id, ov);
    }
  }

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
    const sInBase = Math.max(0, actualInUsable - Math.min(actualInUsable - 0.1, isTwoLegJoin ? 0 : 0.35 + stopSetback));
    const inSampleEnd = sampleRoadAt(
      inG,
      inDir === 'forward' ? inG.trimFrom + sInBase : inG.length - inG.trimTo - sInBase,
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
      const allowed = getLaneAllowedMovements(inG.road, inDir, inL, handedness);
      const matchingOut = isTwoLegJoin
        ? outLegs
        : outLegs.filter((o) => allowed.includes(o.turn));
      const targets = matchingOut.length > 0 ? matchingOut : outLegs;

      for (const out of targets) {
        const defaultOutL = Math.min(out.lanes - 1, inL);
        const id = `${node.id}:${inG.road.id}:${inDir}:${inL}->${out.geom.road.id}:${out.dir}:${defaultOutL}`;
        const ov = ovMap.get(id);

        const effFromLane = ov ? Math.max(0, Math.min(inLanes - 1, ov.fromLane)) : inL;
        const effToLane = ov ? Math.max(0, Math.min(out.lanes - 1, ov.toLane)) : defaultOutL;
        const extendFromM = ov?.extendFromM ?? 0;
        const extendToM = ov?.extendToM ?? 0;
        const actualOutUsable = Math.max(0.5, out.geom.length - out.geom.trimFrom - out.geom.trimTo);

        const sIn = Math.max(0.2, Math.min(actualInUsable, sInBase - extendFromM));
        const sOut = Math.max(0, Math.min(actualOutUsable - 0.2, extendToM));

        const startPos = roadLaneToWorld(inG, inDir, effFromLane, sIn);
        const endPos = roadLaneToWorld(out.geom, out.dir, effToLane, sOut);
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

        connectors.push({
          id,
          nodeId: node.id,
          fromRoadId: inG.road.id,
          fromDir: inDir,
          fromLane: effFromLane,
          origFromLane: inL,
          toRoadId: out.geom.road.id,
          toDir: out.dir,
          toLane: effToLane,
          origToLane: defaultOutL,
          turn: out.turn,
          extendFromM,
          extendToM,
          splicePoints: ov?.splicePoints ? ov.splicePoints.map((pt) => ({ x: pt.x, z: pt.z })) : [],
          disabled: Boolean(ov?.disabled),
          deleted: Boolean(ov?.deleted),
          p0,
          p1,
          p2,
          p3,
          sInBase,
          sOutBase: 0,
        });
      }
    }
  }

  return connectors;
}

/**
 * Evaluates a road median's half-width on `side` (-1 = left, +1 = right) at normalized position `t` in [0, 1],
 * supporting independent user-shaped taper profiles (`road.medianProfile`).
 */
export function getMedianHalfAtT(
  geom: RoadGeometry,
  t: number,
  side: 1 | -1,
): number {
  const base = geom.medianHalf;
  const prof = geom.road.medianProfile;
  if (!prof || prof.length === 0) return base;
  const sorted = [...prof].sort((a, b) => a.t - b.t);
  const ct = Math.max(0, Math.min(1, t));
  const pick = (p: { leftHalf: number; rightHalf: number }) => (side === -1 ? p.leftHalf : p.rightHalf);
  if (ct <= sorted[0].t) return Math.max(0.05, pick(sorted[0]));
  if (ct >= sorted[sorted.length - 1].t) return Math.max(0.05, pick(sorted[sorted.length - 1]));
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (ct >= a.t && ct <= b.t) {
      const span = b.t - a.t;
      const u = span > 1e-4 ? (ct - a.t) / span : 0;
      // Smoothstep S-curve interpolation for natural median tapers
      const s = u * u * (3 - 2 * u);
      return Math.max(0.05, pick(a) + (pick(b) - pick(a)) * s);
    }
  }
  return base;
}

/**
 * Builds longitudinal stations for a median including profile control points so tapers stay smooth & sharp.
 */
export function getMedianProfileSamples(
  geom: RoadGeometry,
  startD: number,
  endD: number,
  baseStep: number,
): RoadSample[] {
  const prof = geom.road.medianProfile;
  if (!prof || prof.length === 0) {
    return getRoadSliceSamples(geom, startD, endD, geom.isCurved ? baseStep : 50);
  }
  const span = Math.max(0.5, endD - startD);
  const step = Math.min(baseStep, Math.max(1.2, span / 24));
  const ds: number[] = [];
  for (let d = startD; d < endD; d += step) ds.push(d);
  ds.push(endD);
  for (const p of prof) {
    const dp = startD + Math.max(0, Math.min(1, p.t)) * span;
    if (dp >= startD && dp <= endD) ds.push(dp);
  }
  ds.sort((a, b) => a - b);
  const unique: number[] = [];
  for (const d of ds) {
    if (unique.length === 0 || d - unique[unique.length - 1] > 0.08) unique.push(d);
  }
  return unique.map((d) => sampleRoadAt(geom, d));
}

/**
 * Returns local-space polygon vertices for any TrafficIsland (honoring user-edited `island.points`).
 * Defaults produce smooth curved triangles, teardrops, pills, or rectangles.
 */
export function getIslandPolygonPoints(island: {
  length: number;
  width: number;
  cornerRadius?: number;
  shape?: 'pill' | 'teardrop' | 'triangle' | 'rect';
  points?: { x: number; z: number }[];
}): { x: number; z: number }[] {
  if (island.points && island.points.length >= 3) {
    return island.points.map((p) => ({ x: p.x, z: p.z }));
  }
  const hl = Math.max(0.8, island.length * 0.5);
  const hw = Math.max(0.5, island.width * 0.5);
  if (island.shape === 'triangle') {
    // Curved triangular corner/slip-lane island with rounded apex & flared base
    return [
      { x: Math.round(hl * 10) / 10, z: 0 },
      { x: Math.round(hl * 0.35 * 10) / 10, z: Math.round(-hw * 0.62 * 10) / 10 },
      { x: Math.round(-hl * 0.72 * 10) / 10, z: Math.round(-hw * 0.96 * 10) / 10 },
      { x: Math.round(-hl * 10) / 10, z: Math.round(-hw * 0.45 * 10) / 10 },
      { x: Math.round(-hl * 10) / 10, z: Math.round(hw * 0.45 * 10) / 10 },
      { x: Math.round(-hl * 0.72 * 10) / 10, z: Math.round(hw * 0.96 * 10) / 10 },
      { x: Math.round(hl * 0.35 * 10) / 10, z: Math.round(hw * 0.62 * 10) / 10 },
    ];
  }
  if (island.shape === 'teardrop') {
    return [
      { x: Math.round(hl * 10) / 10, z: 0 },
      { x: Math.round(hl * 0.35 * 10) / 10, z: Math.round(-hw * 0.85 * 10) / 10 },
      { x: Math.round(-hl * 0.35 * 10) / 10, z: Math.round(-hw * 0.55 * 10) / 10 },
      { x: Math.round(-hl * 10) / 10, z: 0 },
      { x: Math.round(-hl * 0.35 * 10) / 10, z: Math.round(hw * 0.55 * 10) / 10 },
      { x: Math.round(hl * 0.35 * 10) / 10, z: Math.round(hw * 0.85 * 10) / 10 },
    ];
  }
  const r = Math.min(hl, hw, Math.max(0.2, island.cornerRadius ?? (island.shape === 'rect' ? 0.3 : Math.min(hl, hw) * 0.85)));
  const k = Math.min(r * 0.6, hl * 0.35, hw * 0.35);
  return [
    { x: Math.round((-hl + k) * 10) / 10, z: Math.round(-hw * 10) / 10 },
    { x: Math.round((hl - k) * 10) / 10, z: Math.round(-hw * 10) / 10 },
    { x: Math.round(hl * 10) / 10, z: Math.round((-hw + k) * 10) / 10 },
    { x: Math.round(hl * 10) / 10, z: Math.round((hw - k) * 10) / 10 },
    { x: Math.round((hl - k) * 10) / 10, z: Math.round(hw * 10) / 10 },
    { x: Math.round((-hl + k) * 10) / 10, z: Math.round(hw * 10) / 10 },
    { x: Math.round(-hl * 10) / 10, z: Math.round((hw - k) * 10) / 10 },
    { x: Math.round(-hl * 10) / 10, z: Math.round((-hw + k) * 10) / 10 },
  ];
}




