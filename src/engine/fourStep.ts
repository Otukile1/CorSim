import { classifyTurn } from './geometry';
import {
  FourStepConfig,
  FourStepModeSplit,
  FourStepZone,
  RoadSegment,
  TrafficNetwork,
  VehicleClassId,
} from '../types/traffic';

export interface DiscoveredRoute {
  id: string;
  originId: string;
  destId: string;
  nodeIds: string[];
  roadSteps: { roadId: string; roadName: string; dir: 'forward' | 'backward'; fromId: string; toId: string; lengthM: number; travelTimeSec: number }[];
  totalDistM: number;
  totalTimeSec: number;
  label: string;
}

export function getBoundaryZoneNodes(network: TrafficNetwork) {
  const externals = network.nodes.filter((n) => n.controlType === 'external');
  if (externals.length >= 2) return externals;
  return network.nodes;
}

export function createDefaultFourStep(network: TrafficNetwork): FourStepConfig {
  const zoneNodes = getBoundaryZoneNodes(network);
  const zones: FourStepZone[] = zoneNodes.map((n) => {
    // Estimate initial P/A from connected road volumes
    let prod = 0;
    let attr = 0;
    for (const r of network.roads) {
      if (r.fromNodeId === n.id) {
        prod += r.volumeForward;
        attr += r.volumeBackward;
      } else if (r.toNodeId === n.id) {
        prod += r.volumeBackward;
        attr += r.volumeForward;
      }
    }
    return {
      nodeId: n.id,
      production: Math.max(200, Math.round(prod || 450)),
      attraction: Math.max(200, Math.round(attr || 450)),
    };
  });

  const modeSplit: FourStepModeSplit = {
    car: 58,
    taxi: 12,
    bus: 6,
    motorcycle: 5,
    truck: 8,
    bicycle: 4,
    walk: 7,
  };

  return {
    zones,
    gravityBeta: 0.008,
    odOverrides: {},
    modeSplit,
    routeShares: {},
    avgCarOccupancy: 1.35,
    avgTaxiOccupancy: 3.2,
    avgBusOccupancy: 24,
  };
}

export function ensureSyncedFourStep(network: TrafficNetwork): FourStepConfig {
  const base = network.fourStep ?? createDefaultFourStep(network);
  const zoneNodes = getBoundaryZoneNodes(network);
  const existingMap = new Map(base.zones.map((z) => [z.nodeId, z]));
  const zones: FourStepZone[] = zoneNodes.map(
    (n) =>
      existingMap.get(n.id) ?? {
        nodeId: n.id,
        production: 400,
        attraction: 400,
      },
  );
  return { ...base, zones };
}

/**
 * Step 2: Gravity Model Trip Distribution
 * T_ij = P_i * (A_j * exp(-beta * d_ij)) / sum_k(A_k * exp(-beta * d_ik))
 */
export function computeODMatrix(
  network: TrafficNetwork,
  config: FourStepConfig,
): Record<string, number> {
  const nodeMap = new Map(network.nodes.map((n) => [n.id, n]));
  const beta = Math.max(0.0005, Math.min(0.05, config.gravityBeta || 0.008));
  const od: Record<string, number> = {};

  for (const zi of config.zones) {
    const ni = nodeMap.get(zi.nodeId);
    if (!ni) continue;
    let denom = 0;
    const weights: { jId: string; w: number }[] = [];
    for (const zj of config.zones) {
      if (zj.nodeId === zi.nodeId) continue;
      const nj = nodeMap.get(zj.nodeId);
      if (!nj) continue;
      const dist = Math.max(20, Math.hypot(nj.x - ni.x, nj.z - ni.z));
      const f = Math.exp(-beta * dist);
      const w = Math.max(0, zj.attraction) * f;
      weights.push({ jId: zj.nodeId, w });
      denom += w;
    }
    for (const item of weights) {
      const key = `${zi.nodeId}->${item.jId}`;
      const override = config.odOverrides[key];
      if (override !== undefined && Number.isFinite(override)) {
        od[key] = Math.max(0, Math.round(override));
      } else {
        const trips = denom > 0 ? (Math.max(0, zi.production) * item.w) / denom : 0;
        od[key] = Math.round(trips);
      }
    }
  }
  return od;
}

/**
 * Step 3: Mode Split — convert person trips into vehicular trips + fleetMix shares + ped flow
 */
export function computeModeSplitSummary(
  totalPersonTrips: number,
  modeSplit: FourStepModeSplit,
  avgCarOcc = 1.35,
  avgTaxiOcc = 3.2,
  avgBusOcc = 24,
): {
  totalPct: number;
  vehicleTrips: number;
  walkTrips: number;
  bikeTrips: number;
  byMode: Record<keyof FourStepModeSplit, { personTrips: number; vehTrips: number }>;
  fleetMix: Record<VehicleClassId, number>;
} {
  const keys: (keyof FourStepModeSplit)[] = [
    'car',
    'taxi',
    'bus',
    'motorcycle',
    'truck',
    'bicycle',
    'walk',
  ];
  const totalPct = Math.max(1, keys.reduce((a, k) => a + Math.max(0, modeSplit[k] || 0), 0));

  const calc = (k: keyof FourStepModeSplit, occ: number) => {
    const pt = (totalPersonTrips * Math.max(0, modeSplit[k] || 0)) / totalPct;
    return { personTrips: Math.round(pt), vehTrips: Math.round(pt / Math.max(0.5, occ)) };
  };

  const byMode = {
    car: calc('car', avgCarOcc),
    taxi: calc('taxi', avgTaxiOcc),
    bus: calc('bus', avgBusOcc),
    motorcycle: calc('motorcycle', 1.1),
    truck: calc('truck', 1.0),
    bicycle: calc('bicycle', 1.0),
    walk: calc('walk', 1.0),
  };

  const vehicleTrips =
    byMode.car.vehTrips +
    byMode.taxi.vehTrips +
    byMode.bus.vehTrips +
    byMode.motorcycle.vehTrips +
    byMode.truck.vehTrips +
    byMode.bicycle.vehTrips;

  const vDenom = Math.max(1, vehicleTrips);
  const truckSu = Math.round(((byMode.truck.vehTrips * 0.6) / vDenom) * 100);
  const truckSemi = Math.round(((byMode.truck.vehTrips * 0.4) / vDenom) * 100);
  const fleetMix: Record<VehicleClassId, number> = {
    car: Math.round((byMode.car.vehTrips / vDenom) * 100),
    taxi: Math.round((byMode.taxi.vehTrips / vDenom) * 100),
    bus: Math.round((byMode.bus.vehTrips / vDenom) * 100),
    motorcycle: Math.round((byMode.motorcycle.vehTrips / vDenom) * 100),
    van: Math.max(1, Math.round((byMode.car.vehTrips * 0.08) / vDenom * 100)),
    truck_su: truckSu,
    truck_semi: truckSemi,
    tractor: 0,
    bicycle: Math.round((byMode.bicycle.vehTrips / vDenom) * 100),
    emergency: 1,
  };

  return {
    totalPct: Math.round(totalPct),
    vehicleTrips,
    walkTrips: byMode.walk.personTrips,
    bikeTrips: byMode.bicycle.vehTrips,
    byMode,
    fleetMix,
  };
}

/**
 * Step 4: Enumerate up to `maxRoutes` simple loopless routes between Origin and Destination.
 */
export function discoverRoutesForOD(
  network: TrafficNetwork,
  originId: string,
  destId: string,
  maxRoutes = 4,
): DiscoveredRoute[] {
  const nodeMap = new Map(network.nodes.map((n) => [n.id, n]));
  const adj = new Map<string, { road: RoadSegment; dir: 'forward' | 'backward'; nextId: string; dist: number; tt: number }[]>();

  for (const r of network.roads) {
    const nf = nodeMap.get(r.fromNodeId);
    const nt = nodeMap.get(r.toNodeId);
    if (!nf || !nt) continue;
    const dist = Math.max(1, Math.hypot(nt.x - nf.x, nt.z - nf.z));
    const speedMs = Math.max(4, (r.speedLimitKmh || 50) / 3.6);
    const tt = dist / speedMs;

    if (r.lanesForward > 0) {
      const list = adj.get(r.fromNodeId) || [];
      list.push({ road: r, dir: 'forward', nextId: r.toNodeId, dist, tt });
      adj.set(r.fromNodeId, list);
    }
    if (r.lanesBackward > 0) {
      const list = adj.get(r.toNodeId) || [];
      list.push({ road: r, dir: 'backward', nextId: r.fromNodeId, dist, tt });
      adj.set(r.toNodeId, list);
    }
  }

  const found: DiscoveredRoute[] = [];
  const dfs = (
    curId: string,
    visited: Set<string>,
    nodeIds: string[],
    steps: DiscoveredRoute['roadSteps'],
    totalDist: number,
    totalTime: number,
  ) => {
    if (found.length >= 16) return;
    if (steps.length > 6) return;
    if (curId === destId && steps.length > 0) {
      found.push({
        id: `${originId}->${destId}#${steps.map((s) => `${s.roadId}${s.dir === 'forward' ? '+' : '-'}`).join('_')}`,
        originId,
        destId,
        nodeIds: [...nodeIds],
        roadSteps: [...steps],
        totalDistM: Math.round(totalDist),
        totalTimeSec: Math.round(totalTime * 10) / 10,
        label: steps.map((s) => s.roadName).join(' → '),
      });
      return;
    }
    const edges = adj.get(curId) || [];
    for (const e of edges) {
      if (visited.has(e.nextId)) continue;
      visited.add(e.nextId);
      nodeIds.push(e.nextId);
      steps.push({
        roadId: e.road.id,
        roadName: e.road.name,
        dir: e.dir,
        fromId: curId,
        toId: e.nextId,
        lengthM: e.dist,
        travelTimeSec: e.tt,
      });
      dfs(e.nextId, visited, nodeIds, steps, totalDist + e.dist, totalTime + e.tt);
      steps.pop();
      nodeIds.pop();
      visited.delete(e.nextId);
    }
  };

  dfs(originId, new Set([originId]), [originId], [], 0, 0);
  found.sort((a, b) => a.totalTimeSec - b.totalTimeSec);
  return found.slice(0, maxRoutes);
}

/**
 * Compute logit/proportional route splits across competing paths (SUE-style approximation)
 */
export function computeLogitRouteShares(routes: DiscoveredRoute[], theta = 0.25): number[] {
  if (routes.length === 0) return [];
  if (routes.length === 1) return [100];
  const minT = Math.min(...routes.map((r) => r.totalTimeSec));
  const ws = routes.map((r) => Math.exp(-theta * (r.totalTimeSec - minT)));
  const sum = ws.reduce((a, b) => a + b, 0) || 1;
  const pcts = ws.map((w) => Math.round((w / sum) * 100));
  const diff = 100 - pcts.reduce((a, b) => a + b, 0);
  pcts[0] = Math.max(0, pcts[0] + diff);
  return pcts;
}

/**
 * Apply the full Four-Step demand model (P/A → Gravity OD → Mode Split → Custom Route Assignment)
 * directly onto `TrafficNetwork` road volumes, turning splits, fleet mix, and pedestrian count.
 */
export function applyFourStepToNetwork(
  network: TrafficNetwork,
  config: FourStepConfig,
): TrafficNetwork {
  const nodeMap = new Map(network.nodes.map((n) => [n.id, n]));
  const od = computeODMatrix(network, config);
  const totalPersonTrips = Object.values(od).reduce((a, b) => a + b, 0);
  const modeSummary = computeModeSplitSummary(
    totalPersonTrips,
    config.modeSplit,
    config.avgCarOccupancy,
    config.avgTaxiOccupancy,
    config.avgBusOccupancy,
  );
  const vehFactor = totalPersonTrips > 0 ? modeSummary.vehicleTrips / totalPersonTrips : 0.7;

  // Accumulate link flows and turning counts per (roadId, dir)
  const linkVol = new Map<string, number>();
  const turnCounts = new Map<string, { left: number; through: number; right: number }>();
  const addLinkVol = (roadId: string, dir: 'forward' | 'backward', v: number) => {
    const k = `${roadId}:${dir}`;
    linkVol.set(k, (linkVol.get(k) || 0) + v);
  };
  const addTurn = (roadId: string, dir: 'forward' | 'backward', mv: 'L' | 'T' | 'R', v: number) => {
    const k = `${roadId}:${dir}`;
    const rec = turnCounts.get(k) || { left: 0, through: 0, right: 0 };
    if (mv === 'L') rec.left += v;
    else if (mv === 'R') rec.right += v;
    else rec.through += v;
    turnCounts.set(k, rec);
  };

  for (const [key, personTrips] of Object.entries(od)) {
    if (personTrips <= 0) continue;
    const [originId, destId] = key.split('->');
    const routes = discoverRoutesForOD(network, originId, destId, 4);
    if (routes.length === 0) continue;

    const rawShares = config.routeShares[key];
    const shares =
      rawShares && rawShares.length === routes.length && rawShares.some((s) => s > 0)
        ? rawShares
        : computeLogitRouteShares(routes);
    const shareSum = Math.max(1, shares.reduce((a, b) => a + Math.max(0, b), 0));
    const vehTripsOD = personTrips * vehFactor;

    routes.forEach((route, idx) => {
      const flow = (vehTripsOD * Math.max(0, shares[idx] || 0)) / shareSum;
      if (flow <= 0) return;

      for (let i = 0; i < route.roadSteps.length; i++) {
        const st = route.roadSteps[i];
        addLinkVol(st.roadId, st.dir, flow);

        if (i < route.roadSteps.length - 1) {
          const next = route.roadSteps[i + 1];
          const nFrom = nodeMap.get(st.fromId);
          const nMid = nodeMap.get(st.toId);
          const nNext = nodeMap.get(next.toId);
          if (nFrom && nMid && nNext) {
            const inH = Math.atan2(nMid.z - nFrom.z, nMid.x - nFrom.x);
            const outH = Math.atan2(nNext.z - nMid.z, nNext.x - nMid.x);
            const mv = classifyTurn(inH, outH, network.handedness);
            addTurn(st.roadId, st.dir, mv, flow);
          }
        }
      }
    });
  }

  const roads = network.roads.map((r) => {
    const vf = Math.round(linkVol.get(`${r.id}:forward`) ?? r.volumeForward);
    const vb = Math.round(linkVol.get(`${r.id}:backward`) ?? r.volumeBackward);
    const tf = turnCounts.get(`${r.id}:forward`);
    const tb = turnCounts.get(`${r.id}:backward`);

    const toSplit = (rec?: { left: number; through: number; right: number }, fallback = { left: 20, through: 60, right: 20 }) => {
      if (!rec) return fallback;
      const sum = rec.left + rec.through + rec.right;
      if (sum <= 0) return fallback;
      const l = Math.round((rec.left / sum) * 100);
      const rt = Math.round((rec.right / sum) * 100);
      const t = Math.max(0, 100 - l - rt);
      return { left: l, through: t, right: rt };
    };

    return {
      ...r,
      volumeForward: vf,
      volumeBackward: vb,
      turnSplitForward: toSplit(tf, r.turnSplitForward),
      turnSplitBackward: toSplit(tb, r.turnSplitBackward),
    };
  });

  return {
    ...network,
    roads,
    fleetMix: modeSummary.fleetMix,
    pedestrianCount: Math.max(4, Math.min(80, Math.round(modeSummary.walkTrips / 12))),
    pedestriansEnabled: modeSummary.walkTrips > 0 ? true : network.pedestriansEnabled,
    fourStep: config,
  };
}
