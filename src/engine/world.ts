import {
  AnimalSpecies,
  AnimalState,
  EnvProp,
  IntersectionNode,
  LaneConfig,
  PedestrianState,
  RiverPath,
  RoadSegment,
  TrafficIsland,
  TrafficNetwork,
} from '../types/traffic';
import { computeBellMouthContour, distanceToRoad, RoadGeometry, sampleRoadAt } from './geometry';

export interface LaneLayoutEntry {
  index: number;
  width: number;
  innerEdge: number; // distance from median outer edge (m)
  outerEdge: number; // innerEdge + width (m)
  centerFromMedian: number; // innerEdge + width * 0.5 (m)
  config: LaneConfig;
}

/**
 * Computes exact cumulative per-lane widths and offsets for one travel direction of a road.
 * Index 0 is the innermost lane (adjacent to median).
 */
export function getRoadLaneLayout(
  road: RoadSegment,
  direction: 'forward' | 'backward',
): { entries: LaneLayoutEntry[]; totalWidth: number } {
  const count = direction === 'forward' ? road.lanesForward : road.lanesBackward;
  const configs =
    direction === 'forward' ? road.laneConfigsForward : road.laneConfigsBackward;
  const entries: LaneLayoutEntry[] = [];
  let cursor = 0;
  for (let i = 0; i < count; i++) {
    const cfg = configs?.[i] || {};
    const w = Math.max(2.2, Math.min(5.0, cfg.width ?? road.laneWidth));
    entries.push({
      index: i,
      width: w,
      innerEdge: cursor,
      outerEdge: cursor + w,
      centerFromMedian: cursor + w * 0.5,
      config: cfg,
    });
    cursor += w;
  }
  return { entries, totalWidth: cursor };
}

/**
 * Returns deck elevation (y >= 0) at longitudinal distance d along a road segment.
 * Smooth cosine abutment ramps climb cleanly up to elevated bridge / overpass decks.
 */
export function getRoadElevationAt(road: RoadSegment, d: number, totalLength: number): number {
  const type = road.structureType ?? 'grade';
  if (type !== 'bridge' && type !== 'overpass') return 0;
  const peak = Math.max(2.2, Math.min(11, road.elevation ?? (type === 'overpass' ? 5.6 : 3.8)));
  const t = Math.max(0, Math.min(1, d / Math.max(1, totalLength)));
  const ramp = 0.24;
  if (t < ramp) {
    const u = t / ramp;
    return peak * (0.5 - 0.5 * Math.cos(u * Math.PI));
  }
  if (t > 1 - ramp) {
    const u = (1 - t) / ramp;
    return peak * (0.5 - 0.5 * Math.cos(u * Math.PI));
  }
  return peak;
}

/**
 * Automatically checks whether a road segment crosses any river polyline.
 */
export function findRiverCrossingDist(geom: RoadGeometry, rivers: RiverPath[] | undefined): number | null {
  if (!rivers || rivers.length === 0) return null;
  const steps = Math.max(8, Math.ceil(geom.length / 4));
  for (let i = 1; i < steps; i++) {
    const d = (geom.length * i) / steps;
    const p = sampleRoadAt(geom, d);
    for (const rv of rivers) {
      for (let j = 0; j < rv.points.length - 1; j++) {
        const a = rv.points[j];
        const b = rv.points[j + 1];
        const vx = b.x - a.x;
        const vz = b.z - a.z;
        const len2 = vx * vx + vz * vz;
        const t = len2 > 0.01 ? Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.z - a.z) * vz) / len2)) : 0;
        const cx = a.x + t * vx;
        const cz = a.z + t * vz;
        if (Math.hypot(p.x - cx, p.z - cz) <= rv.width * 0.5 + 1.5) {
          return d;
        }
      }
    }
  }
  return null;
}

/**
 * Automatically configures a road's median width, end bullnose radius, and landscaping
 * based on lane count and posted speed limit.
 */
export function autoConfigureRoadMedian(road: RoadSegment): Partial<RoadSegment> {
  const totalLanes = road.lanesForward + road.lanesBackward;
  if (totalLanes <= 2) {
    return {
      medianType: 'painted',
      medianWidth: 0.6,
      medianEndRadius: 0.6,
      medianLandscaping: 'none',
    };
  }
  if (road.speedLimitKmh >= 60 || totalLanes >= 4) {
    return {
      medianType: 'landscaped',
      medianWidth: totalLanes >= 6 ? 3.4 : 2.6,
      medianEndRadius: 1.4,
      medianLandscaping: 'mixed',
      stormDrains: true,
    };
  }
  return {
    medianType: 'raised',
    medianWidth: 1.8,
    medianEndRadius: 1.0,
    medianLandscaping: 'grass',
  };
}

/**
 * Automatically generates channelizing corner islands and pedestrian refuge islands
 * around an intersection node based on its bell-mouth leg geometry and turning radii.
 */
export function generateAutoIntersectionIslands(
  node: IntersectionNode,
  geoms: Map<string, RoadGeometry>,
): TrafficIsland[] {
  const out: TrafficIsland[] = [];
  const contour = computeBellMouthContour(node, geoms.values(), 0.2, 8);
  if (!contour) return out;

  const stamp = Date.now().toString(36);
  // Corner channelizing islands tucked inside flared bell-mouth corners
  contour.corners.forEach((c, idx) => {
    if (c.isStraight || c.radius < 4.5) return;
    const dx = c.center.x - node.x;
    const dz = c.center.z - node.z;
    const dLen = Math.hypot(dx, dz) || 1;
    // Offset slightly inward from arc center toward the intersection edge
    const ix = c.center.x - (dx / dLen) * Math.max(2.0, c.radius * 0.55);
    const iz = c.center.z - (dz / dLen) * Math.max(2.0, c.radius * 0.55);
    const size = Math.max(3.6, Math.min(6.4, c.radius * 0.52));
    out.push({
      id: `isl_auto_c_${node.id}_${idx}_${stamp}`,
      name: `Corner Island ${idx + 1}`,
      type: 'channelization',
      x: Math.round(ix * 2) / 2,
      z: Math.round(iz * 2) / 2,
      length: Number(size.toFixed(1)),
      width: Number((size * 0.58).toFixed(1)),
      rotation: Math.atan2(dz, dx) + Math.PI / 2,
      surface: 'landscaped',
      hasBollards: true,
      hasTrees: false,
      cornerRadius: Number(Math.max(0.8, size * 0.22).toFixed(1)),
      landscaping: 'bushes',
      shape: 'triangle',
    });
  });

  // Approach pedestrian refuge islands along each connected leg
  let rIdx = 0;
  for (const g of geoms.values()) {
    const isTo = g.toNode.id === node.id;
    const isFrom = g.fromNode.id === node.id;
    if (!isTo && !isFrom) continue;
    if (g.usableLength < 22) continue;
    const dPos = isTo ? g.length - g.trimTo - 6.8 : g.trimFrom + 6.8;
    const pt = sampleRoadAt(g, dPos);
    out.push({
      id: `isl_auto_r_${node.id}_${rIdx}_${stamp}`,
      name: `Refuge ${rIdx + 1}`,
      type: 'refuge',
      x: Math.round(pt.x * 2) / 2,
      z: Math.round(pt.z * 2) / 2,
      length: 5.2,
      width: Math.max(1.5, Math.min(2.6, g.medianHalf * 1.8 || 1.9)),
      rotation: pt.heading,
      surface: 'pavers',
      hasBollards: true,
      hasTrees: false,
      cornerRadius: 0.9,
      landscaping: 'grass',
      shape: 'pill',
    });
    rIdx++;
  }
  return out;
}

/**
 * Checks whether a world point (wx, wz) sits outside the road reserve (safe for trees, buildings, animals).
 */
export function isOutsideRoadReserve(
  wx: number,
  wz: number,
  geoms: Iterable<RoadGeometry>,
  nodes: IntersectionNode[],
  extraBuffer = 6.5,
): boolean {
  for (const n of nodes) {
    if (n.controlType === 'external') continue;
    const r = (n.controlType === 'roundabout' ? (n.roundaboutRadius ?? 11.5) + 12 : 18) + extraBuffer;
    if (Math.hypot(wx - n.x, wz - n.z) < r) return false;
  }
  for (const g of geoms) {
    if (distanceToRoad(g, wx, wz).dist < g.halfWidthTotal + extraBuffer) return false;
  }
  return true;
}

/**
 * Auto-populates tasteful trees, bushes, grass park reserves, and architectural buildings
 * cleanly outside the road reserve.
 */
export function generateReserveLandscaping(
  network: TrafficNetwork,
  geoms: Map<string, RoadGeometry>,
): EnvProp[] {
  const props: EnvProp[] = [];
  let minX = -80, maxX = 80, minZ = -70, maxZ = 70;
  for (const n of network.nodes) {
    minX = Math.min(minX, n.x - 45);
    maxX = Math.max(maxX, n.x + 45);
    minZ = Math.min(minZ, n.z - 45);
    maxZ = Math.max(maxZ, n.z + 45);
  }
  const stamp = Date.now().toString(36);
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // Grass reserve patches
  for (let i = 0; i < 6; i++) {
    for (let attempt = 0; attempt < 25; attempt++) {
      const x = minX + 18 + rand() * (maxX - minX - 36);
      const z = minZ + 18 + rand() * (maxZ - minZ - 36);
      if (isOutsideRoadReserve(x, z, geoms.values(), network.nodes, 13)) {
        props.push({
          id: `env_g_${i}_${stamp}`,
          type: 'grass_patch',
          x: Math.round(x),
          z: Math.round(z),
          rotation: rand() * Math.PI,
          scale: 1,
          width: 18 + Math.round(rand() * 14),
          depth: 14 + Math.round(rand() * 12),
        });
        break;
      }
    }
  }

  // Buildings in four quadrants outside the road reserve
  const bldgColors = ['#e2e8f0', '#cbd5e1', '#d6d3d1', '#cbd5e1', '#e5e7eb'];
  let bIdx = 0;
  for (let i = 0; i < 18; i++) {
    for (let attempt = 0; attempt < 30; attempt++) {
      const x = minX + 15 + rand() * (maxX - minX - 30);
      const z = minZ + 15 + rand() * (maxZ - minZ - 30);
      if (!isOutsideRoadReserve(x, z, geoms.values(), network.nodes, 14)) continue;
      if (props.some((p) => p.type.startsWith('building') && Math.hypot(p.x - x, p.z - z) < 20)) continue;
      const r = rand();
      const type = r < 0.45 ? 'building_low' : r < 0.82 ? 'building_mid' : 'building_tower';
      props.push({
        id: `env_b_${bIdx++}_${stamp}`,
        type,
        x: Math.round(x),
        z: Math.round(z),
        rotation: (Math.floor(rand() * 4) * Math.PI) / 2,
        scale: 1,
        width: 11 + Math.round(rand() * 9),
        depth: 10 + Math.round(rand() * 8),
        height: type === 'building_low' ? 6 + rand() * 5 : type === 'building_mid' ? 12 + rand() * 9 : 22 + rand() * 14,
        color: bldgColors[Math.floor(rand() * bldgColors.length)],
      });
      break;
    }
  }

  // Trees & bushes outside road reserve
  let tIdx = 0;
  for (let i = 0; i < 42; i++) {
    for (let attempt = 0; attempt < 25; attempt++) {
      const x = minX + 8 + rand() * (maxX - minX - 16);
      const z = minZ + 8 + rand() * (maxZ - minZ - 16);
      if (!isOutsideRoadReserve(x, z, geoms.values(), network.nodes, 5.2)) continue;
      if (props.some((p) => p.type.startsWith('building') && Math.hypot(p.x - x, p.z - z) < 11)) continue;
      const r = rand();
      const type = r < 0.42 ? 'tree_deciduous' : r < 0.65 ? 'tree_pine' : r < 0.74 ? 'tree_palm' : 'bush';
      props.push({
        id: `env_t_${tIdx++}_${stamp}`,
        type,
        x: Math.round(x * 10) / 10,
        z: Math.round(z * 10) / 10,
        rotation: rand() * Math.PI * 2,
        scale: 0.75 + rand() * 0.55,
      });
      break;
    }
  }
  return props;
}

/**
 * Generates a scenic winding river cutting across the network outside intersection centers.
 */
export function generateScenicRiver(network: TrafficNetwork): RiverPath {
  let minX = -95, maxX = 95;
  for (const n of network.nodes) {
    minX = Math.min(minX, n.x - 35);
    maxX = Math.max(maxX, n.x + 35);
  }
  const offsetZ = 34;
  return {
    id: `riv_${Date.now().toString(36)}`,
    name: 'Reserve River',
    width: 11,
    color: '#38bdf8',
    points: [
      { x: Math.round(minX), z: offsetZ - 14 },
      { x: Math.round(minX * 0.4), z: offsetZ + 10 },
      { x: 0, z: offsetZ - 4 },
      { x: Math.round(maxX * 0.45), z: offsetZ + 12 },
      { x: Math.round(maxX), z: offsetZ - 8 },
    ],
  };
}

/**
 * Creates a complete diamond-style elevated overpass interchange network snippet.
 */
export function addOverpassInterchange(network: TrafficNetwork): TrafficNetwork {
  const stamp = Date.now().toString(36);
  const cx = 0;
  const cz = -78;
  const wId = `n_ic_w_${stamp}`;
  const eId = `n_ic_e_${stamp}`;
  const nId = `n_ic_n_${stamp}`;
  const sId = `n_ic_s_${stamp}`;
  const newNodes: IntersectionNode[] = [
    { id: wId, name: 'IC West', x: cx - 72, z: cz, controlType: 'external', cornerRadius: 8 },
    { id: eId, name: 'IC East', x: cx + 72, z: cz, controlType: 'external', cornerRadius: 8 },
    { id: nId, name: 'IC North', x: cx, z: cz - 55, controlType: 'external', cornerRadius: 8 },
    { id: sId, name: 'IC South', x: cx, z: cz + 38, controlType: 'twsc', cornerRadius: 8, cornerStyle: 'bell_mouth' },
  ];
  const newRoads: RoadSegment[] = [
    {
      id: `r_ic_ov_${stamp}`,
      name: 'Elevated Overpass',
      fromNodeId: wId,
      toNodeId: eId,
      lanesForward: 2,
      lanesBackward: 2,
      laneWidth: 3.5,
      speedLimitKmh: 80,
      shoulderWidth: 1.8,
      medianType: 'raised',
      medianWidth: 1.4,
      volumeForward: 680,
      volumeBackward: 640,
      turnSplitForward: { left: 0, through: 100, right: 0 },
      turnSplitBackward: { left: 0, through: 100, right: 0 },
      hasCrosswalkFrom: false,
      hasCrosswalkTo: false,
      hasSplitterFrom: false,
      hasSplitterTo: false,
      leftTurnPocketFrom: false,
      leftTurnPocketTo: false,
      gradePercent: 3,
      structureType: 'overpass',
      elevation: 6.2,
      bridgeParapet: true,
      guardrailsLeft: true,
      guardrailsRight: true,
      streetLighting: 'double',
      lightingSpacing: 24,
    },
    {
      id: `r_ic_under_${stamp}`,
      name: 'Arterial Underpass',
      fromNodeId: nId,
      toNodeId: sId,
      lanesForward: 2,
      lanesBackward: 2,
      laneWidth: 3.4,
      speedLimitKmh: 60,
      shoulderWidth: 1.4,
      medianType: 'raised',
      medianWidth: 1.6,
      volumeForward: 460,
      volumeBackward: 420,
      turnSplitForward: { left: 15, through: 70, right: 15 },
      turnSplitBackward: { left: 15, through: 70, right: 15 },
      hasCrosswalkFrom: false,
      hasCrosswalkTo: true,
      hasSplitterFrom: false,
      hasSplitterTo: false,
      leftTurnPocketFrom: false,
      leftTurnPocketTo: false,
      gradePercent: 0,
      streetLighting: 'cobra',
      stormDrains: true,
    },
    {
      id: `r_ic_ramp_w_${stamp}`,
      name: 'West On-Ramp',
      fromNodeId: wId,
      toNodeId: sId,
      lanesForward: 1,
      lanesBackward: 1,
      laneWidth: 3.6,
      speedLimitKmh: 50,
      shoulderWidth: 1.2,
      medianType: 'none',
      medianWidth: 0,
      volumeForward: 220,
      volumeBackward: 180,
      turnSplitForward: { left: 20, through: 60, right: 20 },
      turnSplitBackward: { left: 0, through: 100, right: 0 },
      hasCrosswalkFrom: false,
      hasCrosswalkTo: false,
      hasSplitterFrom: false,
      hasSplitterTo: false,
      leftTurnPocketFrom: false,
      leftTurnPocketTo: false,
      gradePercent: -2,
      splicePoints: [{ x: cx - 32, z: cz + 26 }],
      guardrailsLeft: true,
      guardrailsRight: true,
    },
    {
      id: `r_ic_ramp_e_${stamp}`,
      name: 'East Off-Ramp',
      fromNodeId: sId,
      toNodeId: eId,
      lanesForward: 1,
      lanesBackward: 1,
      laneWidth: 3.6,
      speedLimitKmh: 50,
      shoulderWidth: 1.2,
      medianType: 'none',
      medianWidth: 0,
      volumeForward: 200,
      volumeBackward: 210,
      turnSplitForward: { left: 0, through: 100, right: 0 },
      turnSplitBackward: { left: 20, through: 60, right: 20 },
      hasCrosswalkFrom: false,
      hasCrosswalkTo: false,
      hasSplitterFrom: false,
      hasSplitterTo: false,
      leftTurnPocketFrom: false,
      leftTurnPocketTo: false,
      gradePercent: 2,
      splicePoints: [{ x: cx + 32, z: cz + 26 }],
      guardrailsLeft: true,
      guardrailsRight: true,
    },
  ];
  return {
    ...network,
    nodes: [...network.nodes, ...newNodes],
    roads: [...network.roads, ...newRoads],
  };
}

const PED_SHIRTS = ['#ef4444', '#2563eb', '#16a34a', '#d97706', '#7c3aed', '#0891b2', '#ec4899', '#f8fafc', '#475569'];
const PED_PANTS = ['#1e293b', '#334155', '#1e3a8a', '#44403c', '#374151'];

export function seedPedestrians(
  geoms: Map<string, RoadGeometry>,
  count: number,
  seed = 101,
): PedestrianState[] {
  const roads = Array.from(geoms.values()).filter((g) => g.length > 14);
  if (roads.length === 0 || count <= 0) return [];
  const peds: PedestrianState[] = [];
  let s = seed;
  const rand = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
  for (let i = 0; i < count; i++) {
    const g = roads[i % roads.length];
    const side: 1 | -1 = rand() > 0.5 ? 1 : -1;
    const prog = g.trimFrom + rand() * Math.max(4, g.usableLength);
    const pt = sampleRoadAt(g, prog);
    const lat = side * (g.halfWidthTotal + 0.95);
    peds.push({
      id: i + 1,
      x: pt.x + pt.rx * lat,
      z: pt.z + pt.rz * lat,
      heading: rand() > 0.5 ? pt.heading : pt.heading + Math.PI,
      speed: 1.15 + rand() * 0.45,
      roadId: g.road.id,
      side,
      progress: prog,
      dir: rand() > 0.5 ? 1 : -1,
      crossing: false,
      crossProgress: 0,
      crossEnd: 'to',
      shirtColor: PED_SHIRTS[Math.floor(rand() * PED_SHIRTS.length)],
      pantsColor: PED_PANTS[Math.floor(rand() * PED_PANTS.length)],
      walkPhase: rand() * Math.PI * 2,
      waiting: false,
    });
  }
  return peds;
}

export function stepPedestrians(
  peds: PedestrianState[],
  geoms: Map<string, RoadGeometry>,
  dt: number,
): void {
  for (const p of peds) {
    const g = geoms.get(p.roadId);
    if (!g) continue;
    p.walkPhase += dt * p.speed * 5.2;

    if (p.crossing) {
      p.crossProgress += (dt * p.speed) / Math.max(6, g.halfWidthTotal * 2 + 1.8);
      const dCross = p.crossEnd === 'to' ? g.length - g.trimTo + 1.9 : g.trimFrom - 1.9;
      const pt = sampleRoadAt(g, dCross);
      const startLat = p.side * (g.halfWidthTotal + 0.95);
      const endLat = -p.side * (g.halfWidthTotal + 0.95);
      const curLat = startLat + (endLat - startLat) * Math.min(1, p.crossProgress);
      p.x = pt.x + pt.rx * curLat;
      p.z = pt.z + pt.rz * curLat;
      p.heading = pt.heading + (p.side === 1 ? -Math.PI / 2 : Math.PI / 2);

      if (p.crossProgress >= 1) {
        p.crossing = false;
        p.side = p.side === 1 ? -1 : 1;
        p.dir = p.crossEnd === 'to' ? -1 : 1;
        p.progress = p.crossEnd === 'to' ? g.length - g.trimTo - 0.5 : g.trimFrom + 0.5;
      }
      continue;
    }

    p.progress += p.dir * p.speed * dt;
    const minD = Math.max(2, g.trimFrom);
    const maxD = Math.max(minD + 2, g.length - g.trimTo);

    if (p.progress >= maxD) {
      if (g.road.hasCrosswalkTo && g.toNode.controlType !== 'external' && g.toNode.controlType !== 'roundabout') {
        p.crossing = true;
        p.crossProgress = 0;
        p.crossEnd = 'to';
      } else {
        p.progress = maxD;
        p.dir = -1;
      }
    } else if (p.progress <= minD) {
      if (g.road.hasCrosswalkFrom && g.fromNode.controlType !== 'external' && g.fromNode.controlType !== 'roundabout') {
        p.crossing = true;
        p.crossProgress = 0;
        p.crossEnd = 'from';
      } else {
        p.progress = minD;
        p.dir = 1;
      }
    }

    const pt = sampleRoadAt(g, p.progress);
    const lat = p.side * (g.halfWidthTotal + 0.95);
    p.x = pt.x + pt.rx * lat;
    p.z = pt.z + pt.rz * lat;
    p.heading = pt.heading + (p.dir === 1 ? 0 : Math.PI);
  }
}

export function seedAnimals(
  network: TrafficNetwork,
  geoms: Map<string, RoadGeometry>,
  count: number,
  seed = 202,
): AnimalState[] {
  if (count <= 0) return [];
  let minX = -75, maxX = 75, minZ = -65, maxZ = 65;
  for (const n of network.nodes) {
    minX = Math.min(minX, n.x - 32);
    maxX = Math.max(maxX, n.x + 32);
    minZ = Math.min(minZ, n.z - 32);
    maxZ = Math.max(maxZ, n.z + 32);
  }
  const animals: AnimalState[] = [];
  let s = seed;
  const rand = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
  const speciesOrder: AnimalSpecies[] = ['deer', 'sheep', 'dog', 'bird'];
  for (let i = 0; i < count; i++) {
    const species = speciesOrder[i % speciesOrder.length];
    let hx = minX + 18 + rand() * (maxX - minX - 36);
    let hz = minZ + 18 + rand() * (maxZ - minZ - 36);
    if (species !== 'bird') {
      for (let a = 0; a < 35; a++) {
        const tx = minX + 14 + rand() * (maxX - minX - 28);
        const tz = minZ + 14 + rand() * (maxZ - minZ - 28);
        if (isOutsideRoadReserve(tx, tz, geoms.values(), network.nodes, 10)) {
          hx = tx;
          hz = tz;
          break;
        }
      }
    }
    const color =
      species === 'deer'
        ? '#9a6b3e'
        : species === 'sheep'
          ? '#f1f5f9'
          : species === 'dog'
            ? '#b45309'
            : '#334155';
    animals.push({
      id: i + 1,
      species,
      x: hx,
      z: hz,
      y: species === 'bird' ? 11 + rand() * 8 : 0,
      heading: rand() * Math.PI * 2,
      speed: species === 'bird' ? 6.5 + rand() * 2.5 : species === 'dog' ? 1.8 : 0.9 + rand() * 0.5,
      homeX: hx,
      homeZ: hz,
      wanderRadius: species === 'bird' ? 28 + rand() * 14 : 11 + rand() * 7,
      targetX: hx + (rand() - 0.5) * 10,
      targetZ: hz + (rand() - 0.5) * 10,
      color,
      gaitPhase: rand() * Math.PI * 2,
      idleTimer: rand() * 2,
    });
  }
  return animals;
}

export function stepAnimals(
  animals: AnimalState[],
  geoms: Map<string, RoadGeometry>,
  nodes: IntersectionNode[],
  dt: number,
): void {
  for (const a of animals) {
    if (a.species === 'bird') {
      a.gaitPhase += dt * 10;
      a.heading += dt * 0.36;
      a.x += Math.cos(a.heading) * a.speed * dt;
      a.z += Math.sin(a.heading) * a.speed * dt;
      continue;
    }

    if (a.idleTimer > 0) {
      a.idleTimer -= dt;
      continue;
    }

    const dx = a.targetX - a.x;
    const dz = a.targetZ - a.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 1.0) {
      a.idleTimer = 1.4 + (a.id % 3) * 0.9;
      const ang = (a.gaitPhase * 1.7 + a.id * 2.3) % (Math.PI * 2);
      const r = a.wanderRadius * 0.75;
      const candX = a.homeX + Math.cos(ang) * r;
      const candZ = a.homeZ + Math.sin(ang) * r;
      if (isOutsideRoadReserve(candX, candZ, geoms.values(), nodes, 7.5)) {
        a.targetX = candX;
        a.targetZ = candZ;
      } else {
        a.targetX = a.homeX;
        a.targetZ = a.homeZ;
      }
      continue;
    }

    const targetH = Math.atan2(dz, dx);
    let diff = targetH - a.heading;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    a.heading += diff * Math.min(1, dt * 3.0);

    const nx = a.x + Math.cos(a.heading) * a.speed * dt;
    const nz = a.z + Math.sin(a.heading) * a.speed * dt;
    if (isOutsideRoadReserve(nx, nz, geoms.values(), nodes, 6.5)) {
      a.x = nx;
      a.z = nz;
      a.gaitPhase += dt * a.speed * 6.5;
    } else {
      a.targetX = a.homeX;
      a.targetZ = a.homeZ;
      a.idleTimer = 0.8;
    }
  }
}
