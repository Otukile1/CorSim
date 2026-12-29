import { VEHICLE_CLASSES, VEHICLE_CLASS_LIST } from '../data/presets';
import {
  ApproachDirection,
  ApproachHCMResult,
  ControlType,
  IntersectionHCMResult,
  IntersectionNode,
  LOSGrade,
  RoadSegment,
  SignalPlan,
  TrafficNetwork,
} from '../types/traffic';

/**
 * Compute official HCM 6th/7th Edition LOS grade from control delay (s/veh).
 */
export function delayToLOS(delaySec: number, controlType: ControlType): LOSGrade {
  if (controlType === 'signal' || controlType === 'actuated') {
    if (delaySec <= 10) return 'A';
    if (delaySec <= 20) return 'B';
    if (delaySec <= 35) return 'C';
    if (delaySec <= 55) return 'D';
    if (delaySec <= 80) return 'E';
    return 'F';
  }
  // Unsignalized (TWSC, AWSC, Roundabout, Yield)
  if (delaySec <= 10) return 'A';
  if (delaySec <= 15) return 'B';
  if (delaySec <= 25) return 'C';
  if (delaySec <= 35) return 'D';
  if (delaySec <= 50) return 'E';
  return 'F';
}

export function computeHeavyVehiclePct(network: TrafficNetwork): number {
  let total = 0;
  let heavy = 0;
  for (const id of VEHICLE_CLASS_LIST) {
    const share = Math.max(0, network.fleetMix[id] || 0);
    total += share;
    if (VEHICLE_CLASSES[id].isHeavy) heavy += share;
  }
  if (total <= 0) return 0;
  return (heavy / total) * 100;
}

export function computeWeightedPCE(network: TrafficNetwork): number {
  let total = 0;
  let pceSum = 0;
  for (const id of VEHICLE_CLASS_LIST) {
    const share = Math.max(0, network.fleetMix[id] || 0);
    total += share;
    pceSum += share * VEHICLE_CLASSES[id].pce;
  }
  if (total <= 0) return 1.0;
  return pceSum / total;
}

function getApproachBearing(fromX: number, fromZ: number, toX: number, toZ: number): ApproachDirection {
  const dx = toX - fromX;
  const dz = toZ - fromZ;
  if (Math.abs(dx) >= Math.abs(dz)) {
    return dx > 0 ? 'W' : 'E'; // vehicle coming from West heading East => Westbound approach = W
  }
  return dz > 0 ? 'N' : 'S';
}

function bearingToTravelLabel(bearing: ApproachDirection): string {
  switch (bearing) {
    case 'W': return 'EB';
    case 'E': return 'WB';
    case 'N': return 'SB';
    case 'S': return 'NB';
  }
}

/**
 * Estimate saturation flow rate per lane group (HCM Ch. 19):
 * s = s0 * N * fw * fHV * fg * fLU
 */
export function computeSaturationFlow(
  road: RoadSegment,
  lanes: number,
  heavyPct: number,
  leftPocketBonus: boolean,
): number {
  const s0 = 1900; // base saturation flow (pc/h/ln)
  // Lane width adjustment fw
  const fw = road.laneWidth >= 3.6 ? 1.0 : road.laneWidth >= 3.2 ? 0.96 : 0.91;
  // Heavy vehicle factor fHV = 1 / (1 + PT * (ET - 1)), ET = 2.0
  const pt = Math.max(0, Math.min(1, heavyPct / 100));
  const fHV = 1 / (1 + pt * 1.0);
  // Grade factor fg = 1 - grade% / 200
  const fg = Math.max(0.85, Math.min(1.06, 1 - road.gradePercent / 200));
  // Lane utilization factor fLU
  const effLanes = lanes + (leftPocketBonus ? 0.55 : 0);
  const fLU = lanes >= 3 ? 0.91 : lanes === 2 ? 0.95 : 1.0;

  return Math.round(s0 * effLanes * fw * fHV * fg * fLU);
}

/**
 * Estimate effective green ratio (g/C) for a given inbound road at a signalized node.
 */
function computeEffectiveGreenRatio(node: IntersectionNode, roadId: string): number {
  const plan = node.signalPlan;
  if (!plan || plan.phases.length === 0) return 0.45;
  const totalCycle = Math.max(
    1,
    plan.phases.reduce((acc, p) => acc + p.green + p.yellow + p.allRed, 0),
  );
  let effectiveGreen = 0;
  for (const phase of plan.phases) {
    const matchAll = phase.greenKeys.some((k) => k === `${roadId}:ALL`);
    const matchT = phase.greenKeys.some((k) => k === `${roadId}:T` || k === `${roadId}:R`);
    const matchL = phase.greenKeys.some((k) => k === `${roadId}:L`);
    if (matchAll) {
      effectiveGreen += phase.green + Math.max(0, phase.yellow - 2.0);
    } else if (matchT && matchL) {
      effectiveGreen += phase.green + Math.max(0, phase.yellow - 2.0);
    } else if (matchT) {
      effectiveGreen += (phase.green + Math.max(0, phase.yellow - 2.0)) * 0.85;
    } else if (matchL) {
      effectiveGreen += (phase.green + Math.max(0, phase.yellow - 2.0)) * 0.35;
    }
  }
  return Math.max(0.08, Math.min(0.92, effectiveGreen / totalCycle));
}

export interface LiveApproachMetrics {
  throughputVph: number;
  avgSpeedKmh: number;
  queueVeh: number;
  avgDelay: number;
}

/**
 * Evaluate HCM Capacity & Level of Service across every intersection in the network.
 */
export function evaluateNetworkHCM(
  network: TrafficNetwork,
  liveMetrics: Record<string, LiveApproachMetrics>,
): IntersectionHCMResult[] {
  const heavyPct = computeHeavyVehiclePct(network);
  const phf = Math.max(0.6, Math.min(1.0, network.peakHourFactor || 0.92));
  const nodeMap = new Map(network.nodes.map((n) => [n.id, n]));
  const results: IntersectionHCMResult[] = [];

  for (const node of network.nodes) {
    if (node.controlType === 'external') continue;

    // Collect all roads touching this node
    const inboundRoads = network.roads.filter(
      (r) => r.toNodeId === node.id || r.fromNodeId === node.id,
    );
    if (inboundRoads.length === 0) continue;

    const cycleLength =
      node.controlType === 'signal' || node.controlType === 'actuated'
        ? node.signalPlan?.phases.reduce((a, p) => a + p.green + p.yellow + p.allRed, 0) || 90
        : 0;

    const approaches: ApproachHCMResult[] = [];

    for (const road of inboundRoads) {
      const isForward = road.toNodeId === node.id;
      const otherNodeId = isForward ? road.fromNodeId : road.toNodeId;
      const otherNode = nodeMap.get(otherNodeId);
      if (!otherNode) continue;

      const lanes = isForward ? road.lanesForward : road.lanesBackward;
      const pocket = isForward ? road.leftTurnPocketTo : road.leftTurnPocketFrom;
      const rawDemand = isForward ? road.volumeForward : road.volumeBackward;

      // For internal connecting roads, estimate demand from upstream feeding volume
      let demandVph = rawDemand * network.demandMultiplier;
      if (demandVph <= 0 && otherNode.controlType !== 'external') {
        const upstreamSum = network.roads
          .filter((r) => r.id !== road.id && (r.toNodeId === otherNode.id || r.fromNodeId === otherNode.id))
          .reduce((acc, r) => acc + (r.toNodeId === otherNode.id ? r.volumeForward : r.volumeBackward), 0);
        demandVph = (upstreamSum * 0.42) * network.demandMultiplier;
      }

      const adjVolume = demandVph / phf;
      const satFlow = computeSaturationFlow(road, lanes, heavyPct, pocket);

      let greenRatio = 1.0;
      let capacityVph = satFlow;
      let vcRatio = 0;
      let d1 = 0;
      let d2 = 0;
      let controlDelay = 0;
      let queue95Veh = 0;

      if (node.controlType === 'signal' || node.controlType === 'actuated') {
        greenRatio = computeEffectiveGreenRatio(node, road.id);
        capacityVph = Math.max(120, Math.round(satFlow * greenRatio));
        vcRatio = adjVolume / capacityVph;
        const X = Math.min(1.8, vcRatio);
        const C = Math.max(30, cycleLength);
        const denom = Math.max(0.05, 1 - Math.min(1, X) * greenRatio);
        // HCM Uniform delay d1
        d1 = (0.5 * C * Math.pow(1 - greenRatio, 2)) / denom;
        // HCM Incremental delay d2 (T = 0.25 hr, k = 0.5 pretimed / 0.35 actuated, I = 1.0)
        const T = 0.25;
        const k = node.controlType === 'actuated' ? 0.35 : 0.5;
        const term = Math.pow(X - 1, 2) + (8 * k * X) / (capacityVph * T);
        d2 = 900 * T * ((X - 1) + Math.sqrt(Math.max(0, term)));
        controlDelay = d1 + d2;

        // Approximate 95th-percentile back of queue (veh)
        const arrivalRate = adjVolume / 3600;
        const redTime = C * (1 - greenRatio);
        const baseQueue = arrivalRate * redTime;
        const overflowQueue = vcRatio > 0.85 ? (vcRatio - 0.85) * 14 : 0;
        queue95Veh = baseQueue * 1.45 + overflowQueue;
      } else if (node.controlType === 'roundabout') {
        // HCM Ch. 22 Roundabout empirical capacity approximation
        const circLanes = node.roundaboutLanes || 2;
        const conflictingFlow = network.roads
          .filter((r) => r.id !== road.id && (r.toNodeId === node.id || r.fromNodeId === node.id))
          .reduce((acc, r) => acc + ((r.toNodeId === node.id ? r.volumeForward : r.volumeBackward) * 0.25 * network.demandMultiplier), 0);
        const A = circLanes >= 2 ? 1420 : 1130;
        const B = circLanes >= 2 ? 0.00085 : 0.0010;
        const perLaneCap = A * Math.exp(-B * conflictingFlow);
        capacityVph = Math.max(180, Math.round(perLaneCap * Math.min(2, lanes)));
        greenRatio = Math.min(1, capacityVph / satFlow);
        vcRatio = adjVolume / capacityVph;
        const X = Math.min(1.6, vcRatio);
        const T = 0.25;
        const baseService = 3600 / Math.max(200, capacityVph);
        d1 = baseService;
        d2 = 900 * T * ((X - 1) + Math.sqrt(Math.max(0, Math.pow(X - 1, 2) + (3600 * X) / (capacityVph * capacityVph * T))));
        controlDelay = d1 + d2 + 2.5;
        queue95Veh = Math.max(0, vcRatio * (vcRatio > 0.9 ? 16 : 6));
      } else if (node.controlType === 'awsc') {
        // All-way stop
        capacityVph = Math.max(220, Math.round(620 * lanes * (1 / (1 + (heavyPct / 100) * 0.6))));
        greenRatio = Math.min(1, capacityVph / satFlow);
        vcRatio = adjVolume / capacityVph;
        const X = Math.min(1.6, vcRatio);
        d1 = 3600 / Math.max(220, capacityVph) + 3.2;
        const T = 0.25;
        d2 = 900 * T * ((X - 1) + Math.sqrt(Math.max(0, Math.pow(X - 1, 2) + (3600 * X) / (capacityVph * capacityVph * T))));
        controlDelay = d1 + d2;
        queue95Veh = Math.max(0, vcRatio * 7.5);
      } else {
        // TWSC / Yield
        const isMajor = node.majorRoadId === road.id || (!node.majorRoadId && lanes >= 2);
        capacityVph = isMajor ? Math.round(satFlow * 0.88) : Math.max(180, Math.round(480 * lanes));
        greenRatio = isMajor ? 0.9 : 0.32;
        vcRatio = adjVolume / capacityVph;
        const X = Math.min(1.6, vcRatio);
        d1 = isMajor ? 1.5 : 8.5;
        d2 = isMajor ? X * 2.5 : 900 * 0.25 * ((X - 1) + Math.sqrt(Math.max(0, Math.pow(X - 1, 2) + (3600 * X) / (capacityVph * capacityVph * 0.25))));
        controlDelay = Math.max(0, d1 + d2);
        queue95Veh = isMajor ? X * 1.5 : X * 8;
      }

      const bearing = getApproachBearing(otherNode.x, otherNode.z, node.x, node.z);
      const liveKey = `${node.id}:${road.id}:${isForward ? 'forward' : 'backward'}`;
      const live = liveMetrics[liveKey] || { throughputVph: 0, avgSpeedKmh: 0, queueVeh: 0, avgDelay: 0 };

      approaches.push({
        nodeId: node.id,
        nodeName: node.name,
        roadId: road.id,
        roadName: road.name,
        directionLabel: bearingToTravelLabel(bearing),
        bearing,
        volumeVph: Math.round(adjVolume),
        demandVph: Math.round(demandVph),
        lanes,
        greenRatio,
        satFlowVph: satFlow,
        capacityVph,
        vcRatio,
        uniformDelay: d1,
        incrementalDelay: d2,
        controlDelay,
        queue95Veh,
        queue95m: queue95Veh * 7.0,
        los: delayToLOS(controlDelay, node.controlType),
        liveThroughputVph: live.throughputVph,
        liveAvgSpeedKmh: live.avgSpeedKmh,
        liveQueueVeh: live.queueVeh,
        liveAvgDelay: live.avgDelay,
      });
    }

    const totalVol = approaches.reduce((a, r) => a + r.volumeVph, 0);
    const totalCap = approaches.reduce((a, r) => a + r.capacityVph, 0);
    const overallDelay =
      totalVol > 0
        ? approaches.reduce((a, r) => a + r.controlDelay * r.volumeVph, 0) / totalVol
        : 0;
    const overallVC = totalCap > 0 ? totalVol / totalCap : 0;

    results.push({
      nodeId: node.id,
      nodeName: node.name,
      controlType: node.controlType,
      cycleLength,
      overallDelay,
      overallVC,
      overallLOS: delayToLOS(overallDelay, node.controlType),
      totalVolumeVph: Math.round(totalVol),
      totalCapacityVph: Math.round(totalCap),
      heavyVehiclePct: heavyPct,
      approaches,
    });
  }

  return results;
}

/**
 * Webster Optimal Cycle Length & Green Split Optimizer:
 * C_opt = (1.5 * L + 5) / (1 - Y)
 * where L = total lost time, Y = sum of critical phase flow ratios (v/s)
 */
export function optimizeSignalPlanWebster(
  node: IntersectionNode,
  network: TrafficNetwork,
): SignalPlan | null {
  if (!node.signalPlan || node.signalPlan.phases.length === 0) return null;
  const heavyPct = computeHeavyVehiclePct(network);
  const phf = Math.max(0.65, network.peakHourFactor || 0.92);
  const phases = node.signalPlan.phases;

  const phaseRatios: number[] = [];
  let totalLostTime = 0;

  for (const phase of phases) {
    let maxY = 0.05;
    for (const key of phase.greenKeys) {
      const [roadId, mv] = key.split(':');
      const road = network.roads.find((r) => r.id === roadId);
      if (!road) continue;
      const isForward = road.toNodeId === node.id;
      const lanes = isForward ? road.lanesForward : road.lanesBackward;
      const baseVol = (isForward ? road.volumeForward : road.volumeBackward) * network.demandMultiplier;
      const demand = (baseVol > 0 ? baseVol : 400 * network.demandMultiplier) / phf;
      const split = isForward ? road.turnSplitForward : road.turnSplitBackward;
      const mvFactor = mv === 'L' ? Math.max(0.15, split.left / 100) : mv === 'T' || mv === 'R' ? Math.max(0.35, (split.through + split.right) / 100) : 1.0;
      const sat = computeSaturationFlow(road, lanes, heavyPct, false);
      const y = (demand * mvFactor) / Math.max(600, sat);
      if (y > maxY) maxY = y;
    }
    phaseRatios.push(maxY);
    totalLostTime += Math.max(3.5, (phase.yellow + phase.allRed) * 0.75);
  }

  const sumY = Math.min(0.88, phaseRatios.reduce((a, b) => a + b, 0));
  const rawC = (1.5 * totalLostTime + 5) / Math.max(0.12, 1 - sumY);
  const optC = Math.round(Math.max(45, Math.min(150, rawC)) / 5) * 5;
  const effectiveGreenTotal = Math.max(
    phases.length * 8,
    optC - phases.reduce((a, p) => a + p.yellow + p.allRed, 0),
  );

  const newPhases = phases.map((p, idx) => {
    const share = sumY > 0 ? phaseRatios[idx] / sumY : 1 / phases.length;
    const g = Math.max(7, Math.round(effectiveGreenTotal * share));
    return { ...p, green: g };
  });

  const actualCycle = Math.round(newPhases.reduce((a, p) => a + p.green + p.yellow + p.allRed, 0));

  return {
    cycleLength: actualCycle,
    offset: node.signalPlan.offset,
    phases: newPhases,
  };
}
