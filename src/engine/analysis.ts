import {
  ConflictPoint,
  IntersectionNode,
  ModelValidationError,
  RoadSegment,
  TrafficNetwork,
} from '../types/traffic';
import {
  buildRoadGeometryMap,
  distanceToRoad,
  RoadGeometry,
  sampleRoadAt,
} from './geometry';

function getRoadAngleAtNode(g: RoadGeometry, nodeId: string): number {
  const fromThis = g.fromNode.id === nodeId;
  const sample = sampleRoadAt(g, fromThis ? Math.min(2, g.length * 0.1) : Math.max(0, g.length - Math.min(2, g.length * 0.1)));
  return fromThis ? sample.heading : sample.heading + Math.PI;
}

/**
 * Exact 2D segment-segment intersection test on XZ ground plane.
 * Returns normalized parameters t (on AB), u (on CD), and world point if crossing strictly inside.
 */
function segIntersectXZ(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number,
  dx: number,
  dz: number,
): { t: number; u: number; x: number; z: number } | null {
  const rx = bx - ax;
  const rz = bz - az;
  const sx = dx - cx;
  const sz = dz - cz;
  const denom = rx * sz - rz * sx;
  if (Math.abs(denom) < 1e-5) return null;
  const qpx = cx - ax;
  const qpz = cz - az;
  const t = (qpx * sz - qpz * sx) / denom;
  const u = (qpx * rz - qpz * rx) / denom;
  if (t > 0.06 && t < 0.94 && u > 0.06 && u < 0.94) {
    return { t, u, x: ax + t * rx, z: az + t * rz };
  }
  return null;
}

/**
 * Finds all at-grade road crossings where two roads cross without sharing an intersection node
 * (ignores elevated bridges/overpasses crossing over an underpass).
 */
export function findRoadCrossings(
  network: TrafficNetwork,
  geoms: Map<string, RoadGeometry>,
): { roadAId: string; roadBId: string; x: number; z: number; dA: number; dB: number }[] {
  const list = Array.from(geoms.values());
  const hits: { roadAId: string; roadBId: string; x: number; z: number; dA: number; dB: number }[] = [];

  for (let i = 0; i < list.length; i++) {
    const gA = list[i];
    for (let j = i + 1; j < list.length; j++) {
      const gB = list[j];
      // Skip roads that already share an endpoint node
      if (
        gA.fromNode.id === gB.fromNode.id ||
        gA.fromNode.id === gB.toNode.id ||
        gA.toNode.id === gB.fromNode.id ||
        gA.toNode.id === gB.toNode.id
      ) {
        continue;
      }
      // Skip grade-separated bridge/overpass crossings
      const elevA = gA.road.structureType === 'bridge' || gA.road.structureType === 'overpass';
      const elevB = gB.road.structureType === 'bridge' || gB.road.structureType === 'overpass';
      if (elevA !== elevB) continue;

      let found = false;
      for (let sa = 0; sa < gA.samples.length - 1 && !found; sa++) {
        const a0 = gA.samples[sa];
        const a1 = gA.samples[sa + 1];
        for (let sb = 0; sb < gB.samples.length - 1 && !found; sb++) {
          const b0 = gB.samples[sb];
          const b1 = gB.samples[sb + 1];
          const hit = segIntersectXZ(a0.x, a0.z, a1.x, a1.z, b0.x, b0.z, b1.x, b1.z);
          if (hit) {
            hits.push({
              roadAId: gA.road.id,
              roadBId: gB.road.id,
              x: hit.x,
              z: hit.z,
              dA: a0.d + hit.t * (a1.d - a0.d),
              dB: b0.d + hit.u * (b1.d - b0.d),
            });
            found = true;
          }
        }
      }
    }
  }
  return hits;
}

/**
 * Splits an existing road segment at world point (wx, wz) into two connected segments sharing a new
 * intersection node, creating a proper 3-leg junction whenever a new road starts or ends on an existing road.
 */
export function splitRoadAtPoint(
  network: TrafficNetwork,
  roadId: string,
  wx: number,
  wz: number,
): { network: TrafficNetwork; nodeId: string; roadAId: string; roadBId: string } | null {
  const road = network.roads.find((r) => r.id === roadId);
  if (!road) return null;
  const geoms = buildRoadGeometryMap(network);
  const g = geoms.get(roadId);
  if (!g) return null;

  const info = distanceToRoad(g, wx, wz);
  // Don't split right on top of existing endpoints
  if (info.along < 4 || info.along > g.length - 4) {
    const nearFrom = info.along < g.length * 0.5;
    return {
      network,
      nodeId: nearFrom ? road.fromNodeId : road.toNodeId,
      roadAId: road.id,
      roadBId: road.id,
    };
  }

  const stamp = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
  const splitRatio = Math.max(0.05, Math.min(0.95, info.along / Math.max(1, g.length)));
  const rAId = `${road.id}_a_${stamp}`;
  const rBId = `${road.id}_b_${stamp}`;
  const newNodeId = `n_t_${stamp}`;
  const newNode: IntersectionNode = {
    id: newNodeId,
    name: `Junction ${network.nodes.filter((n) => n.controlType !== 'external').length + 1}`,
    x: Math.round(info.x * 2) / 2,
    z: Math.round(info.z * 2) / 2,
    controlType: 'yield',
    cornerRadius: 7.0,
    cornerStyle: 'bell_mouth',
    tactileCurbs: true,
    showConnectors: true,
    majorRoadId: rAId,
    legPriorities: {
      [rAId]: 'major',
      [rBId]: 'major',
    },
  };

  // Preserve splice points on each side of the split
  const ptsA: { x: number; z: number }[] = [];
  const ptsB: { x: number; z: number }[] = [];
  for (const pt of road.splicePoints || []) {
    if (distanceToRoad(g, pt.x, pt.z).along < info.along - 2) ptsA.push(pt);
    else if (distanceToRoad(g, pt.x, pt.z).along > info.along + 2) ptsB.push(pt);
  }

  // Split median taper profile proportionally across both halves
  const profA = road.medianProfile
    ?.filter((p) => p.t < splitRatio - 0.01)
    .map((p) => ({ ...p, t: Math.round(Math.min(0.98, p.t / splitRatio) * 100) / 100 }));
  const profB = road.medianProfile
    ?.filter((p) => p.t > splitRatio + 0.01)
    .map((p) => ({ ...p, t: Math.round(Math.max(0.02, (p.t - splitRatio) / (1 - splitRatio)) * 100) / 100 }));
  const handleTsA = road.medianHandleTs
    ?.filter((t) => t < splitRatio - 0.01)
    .map((t) => Math.round(Math.min(0.98, t / splitRatio) * 100) / 100);
  const handleTsB = road.medianHandleTs
    ?.filter((t) => t > splitRatio + 0.01)
    .map((t) => Math.round(Math.max(0.02, (t - splitRatio) / (1 - splitRatio)) * 100) / 100);

  const rA: RoadSegment = {
    ...road,
    id: rAId,
    toNodeId: newNodeId,
    splicePoints: ptsA.length > 0 ? ptsA : undefined,
    medianProfile: profA && profA.length > 0 ? profA : undefined,
    medianHandleTs: handleTsA && handleTsA.length > 0 ? handleTsA : undefined,
    hasCrosswalkTo: true,
    hasSplitterTo: road.hasSplitterTo,
    stopLineOffsetTo: 0,
  };
  const rB: RoadSegment = {
    ...road,
    id: rBId,
    fromNodeId: newNodeId,
    splicePoints: ptsB.length > 0 ? ptsB : undefined,
    medianProfile: profB && profB.length > 0 ? profB : undefined,
    medianHandleTs: handleTsB && handleTsB.length > 0 ? handleTsB : undefined,
    hasCrosswalkFrom: true,
    hasSplitterFrom: road.hasSplitterFrom,
    stopLineOffsetFrom: 0,
  };

  // Re-link any placed assets (bus stops, signs, etc.) that referenced the old roadId
  const nextAssets = network.assets?.map((a) => {
    if (a.roadId !== roadId) return a;
    const along = distanceToRoad(g, a.x, a.z).along;
    return { ...a, roadId: along <= info.along ? rAId : rBId };
  });

  // Update any other nodes whose legPriorities or majorRoadId pointed at the split road
  const nextNodes = network.nodes.map((n) => {
    let changed = false;
    let nextMajor = n.majorRoadId;
    let nextLP = n.legPriorities;
    if (n.id === road.fromNodeId) {
      if (n.majorRoadId === roadId) { nextMajor = rAId; changed = true; }
      if (n.legPriorities && roadId in n.legPriorities) {
        nextLP = { ...n.legPriorities, [rAId]: n.legPriorities[roadId] };
        delete nextLP[roadId];
        changed = true;
      }
    } else if (n.id === road.toNodeId) {
      if (n.majorRoadId === roadId) { nextMajor = rBId; changed = true; }
      if (n.legPriorities && roadId in n.legPriorities) {
        nextLP = { ...n.legPriorities, [rBId]: n.legPriorities[roadId] };
        delete nextLP[roadId];
        changed = true;
      }
    }
    return changed ? { ...n, majorRoadId: nextMajor, legPriorities: nextLP } : n;
  });

  return {
    nodeId: newNodeId,
    roadAId: rAId,
    roadBId: rBId,
    network: {
      ...network,
      nodes: [...nextNodes, newNode],
      roads: network.roads.flatMap((r) => (r.id === roadId ? [rA, rB] : [r])),
      assets: nextAssets,
    },
  };
}

/**
 * Finds all at-grade T-junction touches where an external/degree-1 road endpoint node lands on
 * or touches another road segment's body/pavement without sharing an intersection node.
 */
export function findRoadTouches(
  network: TrafficNetwork,
  geoms: Map<string, RoadGeometry>,
): { hostRoadId: string; touchNodeId: string; x: number; z: number; along: number; dist: number }[] {
  const degree = new Map<string, number>();
  for (const r of network.roads) {
    degree.set(r.fromNodeId, (degree.get(r.fromNodeId) ?? 0) + 1);
    degree.set(r.toNodeId, (degree.get(r.toNodeId) ?? 0) + 1);
  }

  const hits: { hostRoadId: string; touchNodeId: string; x: number; z: number; along: number; dist: number }[] = [];
  const seenNodes = new Set<string>();

  for (const node of network.nodes) {
    const deg = degree.get(node.id) ?? 0;
    if (deg === 0) continue;
    // Only auto-join degree-1 endpoint stubs (or external single-leg ends) so established junctions aren't pulled sideways
    if (deg > 1 || node.controlType !== 'external') continue;
    if (seenNodes.has(node.id)) continue;

    const touchingRoad = network.roads.find((r) => r.fromNodeId === node.id || r.toNodeId === node.id);
    if (!touchingRoad) continue;
    const elevA = touchingRoad.structureType === 'bridge' || touchingRoad.structureType === 'overpass';

    let best: { hostRoadId: string; touchNodeId: string; x: number; z: number; along: number; dist: number } | null = null;
    for (const gHost of geoms.values()) {
      if (gHost.road.id === touchingRoad.id) continue;
      if (gHost.fromNode.id === node.id || gHost.toNode.id === node.id) continue;
      // Don't split a host road if the touching road already shares the host's other endpoint
      if (
        gHost.fromNode.id === touchingRoad.fromNodeId ||
        gHost.fromNode.id === touchingRoad.toNodeId ||
        gHost.toNode.id === touchingRoad.fromNodeId ||
        gHost.toNode.id === touchingRoad.toNodeId
      ) {
        continue;
      }
      const elevB = gHost.road.structureType === 'bridge' || gHost.road.structureType === 'overpass';
      if (elevA !== elevB) continue;

      const info = distanceToRoad(gHost, node.x, node.z);
      // Must land strictly inside the host road (not right on top of its existing endpoint nodes)
      if (info.along <= 4 || info.along >= gHost.length - 4) continue;
      // Touch tolerance covers full carriageway half-width + curb/snap margin
      if (info.dist <= gHost.halfWidthTotal + 2.4) {
        if (!best || info.dist < best.dist) {
          best = {
            hostRoadId: gHost.road.id,
            touchNodeId: node.id,
            x: info.x,
            z: info.z,
            along: info.along,
            dist: info.dist,
          };
        }
      }
    }

    if (best) {
      hits.push(best);
      seenNodes.add(node.id);
    }
  }

  return hits;
}

/**
 * Automatically creates intersection nodes wherever roads either:
 * 1. Cross at-grade (4-leg intersection with connectors, crosswalks, and bell-mouths), OR
 * 2. Touch an existing road at-grade (full 3-leg T-junction with connectors, turning lanes,
 *    yield/major priorities, crosswalks, and bell-mouths).
 */
export function detectAndSplitCrossings(network: TrafficNetwork): {
  network: TrafficNetwork;
  createdCount: number;
} {
  let curr = network;
  let createdCount = 0;

  for (let pass = 0; pass < 6; pass++) {
    const geoms = buildRoadGeometryMap(curr);
    const crossings = findRoadCrossings(curr, geoms);
    if (crossings.length > 0) {
      const c = crossings[0];
      const roadA = curr.roads.find((r) => r.id === c.roadAId);
      const roadB = curr.roads.find((r) => r.id === c.roadBId);
      if (!roadA || !roadB) break;

      const stamp = `${Date.now().toString(36)}_${pass}_${Math.random().toString(36).slice(2, 5)}`;
      const newNode: IntersectionNode = {
        id: `n_auto_${stamp}`,
        name: `Auto Junction ${curr.nodes.filter((n) => n.controlType !== 'external').length + 1}`,
        x: Math.round(c.x * 2) / 2,
        z: Math.round(c.z * 2) / 2,
        controlType: 'awsc',
        cornerRadius: 7.5,
        cornerStyle: 'bell_mouth',
        tactileCurbs: true,
        showConnectors: true,
      };

      const splitRoad = (r: RoadSegment, suffix: string): RoadSegment[] => {
        const r1: RoadSegment = {
          ...r,
          id: `${r.id}_${suffix}1`,
          name: `${r.name} A`,
          toNodeId: newNode.id,
          splicePoints: undefined,
          hasCrosswalkTo: true,
        };
        const r2: RoadSegment = {
          ...r,
          id: `${r.id}_${suffix}2`,
          name: `${r.name} B`,
          fromNodeId: newNode.id,
          splicePoints: undefined,
          hasCrosswalkFrom: true,
        };
        return [r1, r2];
      };

      const nextRoads = [
        ...curr.roads.filter((r) => r.id !== roadA.id && r.id !== roadB.id),
        ...splitRoad(roadA, `s${pass}a`),
        ...splitRoad(roadB, `s${pass}b`),
      ];

      curr = {
        ...curr,
        nodes: [...curr.nodes, newNode],
        roads: nextRoads,
      };
      createdCount++;
      continue;
    }

    // Check for at-grade T-junction touches (road endpoint landing on another road segment)
    const touches = findRoadTouches(curr, geoms);
    if (touches.length === 0) break;

    const t = touches[0];
    const splitRes = splitRoadAtPoint(curr, t.hostRoadId, t.x, t.z);
    if (!splitRes) break;

    const joinId = splitRes.nodeId;
    const attachedSideRoadIds: string[] = [];
    const rewiredRoads = splitRes.network.roads.map((r) => {
      if (r.fromNodeId === t.touchNodeId && r.toNodeId !== joinId) {
        attachedSideRoadIds.push(r.id);
        return { ...r, fromNodeId: joinId, hasCrosswalkFrom: true };
      }
      if (r.toNodeId === t.touchNodeId && r.fromNodeId !== joinId) {
        attachedSideRoadIds.push(r.id);
        return { ...r, toNodeId: joinId, hasCrosswalkTo: true };
      }
      return r;
    });

    // Mark side-road approaches as yield on the new 3-leg intersection while main road stays major
    const nextNodes = splitRes.network.nodes
      .filter((n) => n.id !== t.touchNodeId)
      .map((n) => {
        if (n.id !== joinId) return n;
        const lp: Record<string, 'major' | 'minor' | 'yield' | 'stop' | 'free'> = {
          ...(n.legPriorities || {}),
          [splitRes.roadAId]: 'major',
          [splitRes.roadBId]: 'major',
        };
        for (const sid of attachedSideRoadIds) {
          lp[sid] = 'yield';
        }
        return {
          ...n,
          controlType: n.controlType === 'external' ? 'yield' : n.controlType,
          showConnectors: true,
          cornerRadius: n.cornerRadius || 7.0,
          cornerStyle: n.cornerStyle || 'bell_mouth',
          tactileCurbs: true,
          majorRoadId: splitRes.roadAId,
          legPriorities: lp,
        };
      });

    curr = {
      ...splitRes.network,
      nodes: nextNodes,
      roads: rewiredRoads,
    };
    createdCount++;
  }

  return { network: curr, createdCount };
}

/**
 * Computes geometric conflict points inside every intersection:
 * - crossing (high severity, opposing/perpendicular paths cross)
 * - merging (medium severity, two movements enter the same exit leg)
 * - diverging (low severity, through and turn split from an approach)
 */
export function computeConflictPoints(
  network: TrafficNetwork,
  geoms: Map<string, RoadGeometry>,
): ConflictPoint[] {
  const out: ConflictPoint[] = [];

  for (const node of network.nodes) {
    if (node.controlType === 'external') continue;
    const connected = Array.from(geoms.values()).filter(
      (g) => g.fromNode.id === node.id || g.toNode.id === node.id,
    );
    if (connected.length < 2) continue;

    // Sort legs clockwise by angle
    const legs = connected
      .map((g) => ({ g, ang: getRoadAngleAtNode(g, node.id) }))
      .sort((a, b) => a.ang - b.ang);

    const r =
      node.controlType === 'roundabout'
        ? (node.roundaboutRadius ?? 11.5) + 4.5
        : Math.max(4.5, Math.min(9.5, node.cornerRadius * 0.72));

    if (node.controlType === 'roundabout') {
      // Roundabout has merging/diverging conflicts at each entry/exit nose (much fewer crossing conflicts)
      legs.forEach((leg, i) => {
        const entryX = node.x + Math.cos(leg.ang + 0.14) * r;
        const entryZ = node.z + Math.sin(leg.ang + 0.14) * r;
        const exitX = node.x + Math.cos(leg.ang - 0.14) * r;
        const exitZ = node.z + Math.sin(leg.ang - 0.14) * r;
        out.push({
          id: `cf_rb_m_${node.id}_${i}`,
          nodeId: node.id,
          x: entryX,
          z: entryZ,
          kind: 'merging',
          severity: 'medium',
          description: `Roundabout merge conflict (${leg.g.road.name})`,
          roadIds: [leg.g.road.id],
        });
        out.push({
          id: `cf_rb_d_${node.id}_${i}`,
          nodeId: node.id,
          x: exitX,
          z: exitZ,
          kind: 'diverging',
          severity: 'low',
          description: `Roundabout diverge conflict (${leg.g.road.name})`,
          roadIds: [leg.g.road.id],
        });
      });
      continue;
    }

    // Standard intersection: compute crossing, merging, diverging
    for (let i = 0; i < legs.length; i++) {
      const lA = legs[i];
      // Diverge point near approach nose
      const dX = node.x + Math.cos(lA.ang) * (r * 0.92);
      const dZ = node.z + Math.sin(lA.ang) * (r * 0.92);
      out.push({
        id: `cf_div_${node.id}_${i}`,
        nodeId: node.id,
        x: dX,
        z: dZ,
        kind: 'diverging',
        severity: 'low',
        description: `Diverge zone entering ${node.name} from ${lA.g.road.name}`,
        roadIds: [lA.g.road.id],
      });

      for (let j = i + 1; j < legs.length; j++) {
        const lB = legs[j];
        let dAng = Math.abs(lB.ang - lA.ang);
        if (dAng > Math.PI) dAng = Math.PI * 2 - dAng;
        const midAng = Math.atan2(
          Math.sin(lA.ang) + Math.sin(lB.ang),
          Math.cos(lA.ang) + Math.cos(lB.ang),
        );

        if (dAng > 1.0 && dAng < 2.15) {
          // Perpendicular crossing conflict inside intersection box
          out.push({
            id: `cf_x_${node.id}_${i}_${j}`,
            nodeId: node.id,
            x: node.x + Math.cos(midAng) * (r * 0.42),
            z: node.z + Math.sin(midAng) * (r * 0.42),
            kind: 'crossing',
            severity: 'high',
            description: `Crossing conflict: ${lA.g.road.name} × ${lB.g.road.name}`,
            roadIds: [lA.g.road.id, lB.g.road.id],
          });
        } else if (dAng >= 2.15) {
          // Opposing left-turn crossing conflict near center
          out.push({
            id: `cf_op_${node.id}_${i}_${j}`,
            nodeId: node.id,
            x: node.x + Math.cos(lA.ang + Math.PI / 2) * 1.4,
            z: node.z + Math.sin(lA.ang + Math.PI / 2) * 1.4,
            kind: 'crossing',
            severity: 'high',
            description: `Opposing left-turn conflict: ${lA.g.road.name} vs ${lB.g.road.name}`,
            roadIds: [lA.g.road.id, lB.g.road.id],
          });
        }
      }

      // Merge point at exit throat
      const nextLeg = legs[(i + 1) % legs.length];
      const mAng = Math.atan2(
        Math.sin(lA.ang) + Math.sin(nextLeg.ang),
        Math.cos(lA.ang) + Math.cos(nextLeg.ang),
      );
      out.push({
        id: `cf_mrg_${node.id}_${i}`,
        nodeId: node.id,
        x: node.x + Math.cos(mAng) * (r * 0.72),
        z: node.z + Math.sin(mAng) * (r * 0.72),
        kind: 'merging',
        severity: 'medium',
        description: `Merge conflict: ${lA.g.road.name} → ${nextLeg.g.road.name}`,
        roadIds: [lA.g.road.id, nextLeg.g.road.id],
      });
    }
  }

  return out;
}

/**
 * Live network integrity validator that red-flags errors and warnings with exact coordinates
 * and brief explanations.
 */
export function validateNetwork(
  network: TrafficNetwork,
  geoms: Map<string, RoadGeometry>,
): ModelValidationError[] {
  const errs: ModelValidationError[] = [];

  // 1. Unconnected / orphan nodes
  for (const n of network.nodes) {
    const degree = network.roads.filter(
      (r) => r.fromNodeId === n.id || r.toNodeId === n.id,
    ).length;
    if (degree === 0) {
      errs.push({
        id: `err_orphan_${n.id}`,
        severity: 'error',
        code: 'ORPHAN_NODE',
        title: `Unconnected node: ${n.name}`,
        message: 'Node has no roads connected. Connect a road or delete it.',
        x: n.x,
        z: n.z,
        targetKind: 'node',
        targetId: n.id,
      });
    } else if (n.controlType !== 'external' && degree === 1) {
      errs.push({
        id: `err_deadend_${n.id}`,
        severity: 'warning',
        code: 'DEAD_END',
        title: `Single-leg junction: ${n.name}`,
        message: 'Internal intersection has only one road leg; set to External Entry or add a leg.',
        x: n.x,
        z: n.z,
        targetKind: 'node',
        targetId: n.id,
      });
    }
  }

  // 2. Unsplit at-grade road crossings
  const crossings = findRoadCrossings(network, geoms);
  crossings.forEach((c, idx) => {
    const rA = network.roads.find((r) => r.id === c.roadAId);
    const rB = network.roads.find((r) => r.id === c.roadBId);
    errs.push({
      id: `err_cross_${idx}_${c.roadAId}_${c.roadBId}`,
      severity: 'error',
      code: 'UNSPLIT_CROSSING',
      title: 'Roads cross without intersection',
      message: `${rA?.name ?? 'Road A'} crosses ${rB?.name ?? 'Road B'} at-grade. Click "Split Crossings" or set one to Bridge/Overpass.`,
      x: c.x,
      z: c.z,
      targetKind: 'road',
      targetId: c.roadAId,
    });
  });

  // 3. Road geometry & per-lane checks
  for (const g of geoms.values()) {
    const r = g.road;
    if (g.length < 14) {
      const mid = sampleRoadAt(g, g.length * 0.5);
      errs.push({
        id: `err_short_${r.id}`,
        severity: 'warning',
        code: 'SHORT_SEGMENT',
        title: `Short road: ${r.name}`,
        message: `Segment is only ${g.length.toFixed(1)}m long, which may clip bell-mouth curbs or queues.`,
        x: mid.x,
        z: mid.z,
        targetKind: 'road',
        targetId: r.id,
      });
    }
    const allCfgs = [...(r.laneConfigsForward || []), ...(r.laneConfigsBackward || [])];
    const hasNarrow = allCfgs.some((c) => c.width !== undefined && c.width < 2.5);
    if (hasNarrow || r.laneWidth < 2.5) {
      const mid = sampleRoadAt(g, g.length * 0.5);
      errs.push({
        id: `err_narrow_${r.id}`,
        severity: 'warning',
        code: 'NARROW_LANE',
        title: `Narrow lane on ${r.name}`,
        message: 'Lane width is below 2.5m minimum; heavy vehicles/buses may encroach.',
        x: mid.x,
        z: mid.z,
        targetKind: 'road',
        targetId: r.id,
      });
    }
    // Check if ALL lanes in a direction are closed
    const fwdClosed =
      r.lanesForward > 0 &&
      (r.laneConfigsForward?.length ?? 0) >= r.lanesForward &&
      Array.from({ length: r.lanesForward }, (_, i) => r.laneConfigsForward?.[i]?.control).every(
        (c) => c === 'closed',
      );
    const bwdClosed =
      r.lanesBackward > 0 &&
      (r.laneConfigsBackward?.length ?? 0) >= r.lanesBackward &&
      Array.from({ length: r.lanesBackward }, (_, i) => r.laneConfigsBackward?.[i]?.control).every(
        (c) => c === 'closed',
      );
    if (fwdClosed || bwdClosed) {
      const mid = sampleRoadAt(g, g.length * 0.5);
      errs.push({
        id: `err_blocked_${r.id}`,
        severity: 'error',
        code: 'ALL_LANES_CLOSED',
        title: `Blocked direction: ${r.name}`,
        message: 'All lanes in one direction are set to Closed, preventing traffic flow.',
        x: mid.x,
        z: mid.z,
        targetKind: 'road',
        targetId: r.id,
      });
    }
  }

  // 4. Signal plan checks (conflicting greens, zero yellow/all-red, missing coverage)
  for (const n of network.nodes) {
    if (n.controlType !== 'signal' && n.controlType !== 'actuated') continue;
    const plan = n.signalPlan;
    const touching = network.roads.filter((r) => r.fromNodeId === n.id || r.toNodeId === n.id);
    if (!plan || plan.phases.length === 0) {
      errs.push({
        id: `err_nosig_${n.id}`,
        severity: 'error',
        code: 'MISSING_SIGNAL_PLAN',
        title: `Missing signal plan: ${n.name}`,
        message: 'Signalized intersection has no timing phases configured.',
        x: n.x,
        z: n.z,
        targetKind: 'node',
        targetId: n.id,
      });
      continue;
    }
    const served = new Set<string>();
    for (const ph of plan.phases) {
      ph.greenKeys.forEach((k) => served.add(k.split(':')[0]));
      if (ph.green < 5) {
        errs.push({
          id: `err_shortg_${n.id}_${ph.id}`,
          severity: 'warning',
          code: 'SHORT_GREEN',
          title: `Short green (${ph.green}s) at ${n.name}`,
          message: `Phase "${ph.name}" green is below recommended 5s minimum.`,
          x: n.x + 3,
          z: n.z - 3,
          targetKind: 'node',
          targetId: n.id,
        });
      }
      if (ph.yellow <= 0 || ph.allRed < 0.5) {
        errs.push({
          id: `err_clear_${n.id}_${ph.id}`,
          severity: 'error',
          code: 'UNSAFE_CLEARANCE',
          title: `Unsafe clearance at ${n.name}`,
          message: `Phase "${ph.name}" needs yellow (>0s) and all-red (>=0.5s) to clear the box safely.`,
          x: n.x - 3,
          z: n.z - 3,
          targetKind: 'node',
          targetId: n.id,
        });
      }
      // Flag conflicting perpendicular FULL greens (ALL) inside same phase
      const activeRoads = Array.from(new Set(ph.greenKeys.map((k) => k.split(':')[0])));
      if (activeRoads.length >= 3) {
        errs.push({
          id: `err_sigconflict_${n.id}_${ph.id}`,
          severity: 'error',
          code: 'CONFLICTING_GREENS',
          title: `Conflicting greens at ${n.name}`,
          message: `Phase "${ph.name}" gives simultaneous green to ${activeRoads.length} approaches.`,
          x: n.x,
          z: n.z + 3,
          targetKind: 'node',
          targetId: n.id,
        });
      }
    }
    const unserved = touching.filter((r) => !served.has(r.id));
    if (unserved.length > 0) {
      errs.push({
        id: `err_unserved_${n.id}`,
        severity: 'warning',
        code: 'UNSERVED_LEG',
        title: `Unserved approach at ${n.name}`,
        message: `${unserved.map((r) => r.name).join(', ')} never receives a green phase.`,
        x: n.x + 4,
        z: n.z + 4,
        targetKind: 'node',
        targetId: n.id,
      });
    }
  }

  return errs;
}

/**
 * Auto-snap helper: snaps a world cursor coordinate to nearby nodes, road centerlines,
 * or 1m grid depending on snapMode ('auto' vs 'manual').
 */
export function snapWorldPoint(
  wx: number,
  wz: number,
  network: TrafficNetwork,
  geoms: Map<string, RoadGeometry>,
  excludeNodeId?: string,
  skipRoadSnap?: boolean,
): { x: number; z: number; snappedTo?: 'node' | 'road' | 'grid' } {
  if ((network.snapMode ?? 'auto') === 'manual') {
    return { x: Math.round(wx * 2) / 2, z: Math.round(wz * 2) / 2 };
  }
  // 1. Snap to nearby intersection node (within 4.5m)
  if (!skipRoadSnap) {
    let bestNode: IntersectionNode | null = null;
    let bestND = 4.5;
    for (const n of network.nodes) {
      if (n.id === excludeNodeId) continue;
      const d = Math.hypot(wx - n.x, wz - n.z);
      if (d < bestND) {
        bestND = d;
        bestNode = n;
      }
    }
    if (bestNode) return { x: bestNode.x, z: bestNode.z, snappedTo: 'node' };
  }

  // 2. Snap to orthogonal alignment with nearby nodes (within 2.2m)
  let sx = Math.round(wx);
  let sz = Math.round(wz);
  for (const n of network.nodes) {
    if (n.id === excludeNodeId) continue;
    if (Math.abs(wx - n.x) < 2.2) sx = n.x;
    if (Math.abs(wz - n.z) < 2.2) sz = n.z;
  }

  // 3. Snap gently to road centerline if close (skipped when Ctrl is held)
  if (!skipRoadSnap) {
    for (const g of geoms.values()) {
      const info = distanceToRoad(g, wx, wz);
      if (info.dist < 2.4) {
        const p = sampleRoadAt(g, info.along);
        return { x: Math.round(p.x * 2) / 2, z: Math.round(p.z * 2) / 2, snappedTo: 'road' };
      }
    }
  }

  return { x: sx, z: sz, snappedTo: 'grid' };
}
