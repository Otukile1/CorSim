import { delayToLOS, computeHeavyVehiclePct, computeSaturationFlow } from './hcm';
import { getLaneAllowedMovements } from './geometry';
import { getRoadLaneLayout } from './world';
import {
  ControlType,
  LOSGrade,
  SignalCode,
  SimulationSnapshot,
  TrafficNetwork,
  TurnMovement,
} from '../types/traffic';

export interface MovementReportRow {
  nodeId: string;
  nodeName: string;
  roadId: string;
  roadName: string;
  approachLabel: string;
  movement: TurnMovement;
  demandVph: number;
  adjFlowVph: number;
  hvPct: number;
  satFlowVph: number;
  capacityVph: number;
  vcRatio: number;
  controlDelay: number;
  los: LOSGrade;
  queue95Veh: number;
  queue95m: number;
  avgSpeedKmh: number;
  stopRate: number;
  signalCode: SignalCode | '—';
}

export interface LaneReportRow {
  nodeId: string;
  nodeName: string;
  roadId: string;
  roadName: string;
  direction: 'forward' | 'backward';
  approachLabel: string;
  laneNumber: number; // 1-based from median outward
  movements: string;
  widthM: number;
  control: string;
  flowVph: number;
  satFlowVph: number;
  capacityVph: number;
  vcRatio: number;
  utilPct: number;
  delaySec: number;
  los: LOSGrade;
  queue95Veh: number;
  queue95m: number;
}

export interface FuelEmissionsRow {
  nodeId: string;
  nodeName: string;
  approachLabel: string;
  roadName: string;
  flowVph: number;
  fuelLph: number;
  fuelPer100km: number;
  co2Kgph: number;
  coKgph: number;
  noxKgph: number;
  hcKgph: number;
  costPerHour: number;
  stopCountPerHour: number;
}

export interface QueueAnalysisRow {
  nodeId: string;
  nodeName: string;
  approachLabel: string;
  roadName: string;
  avgQueueVeh: number;
  queue95Veh: number;
  queue95m: number;
  availableStorageM: number;
  storageRatioPct: number;
  spillbackRisk: 'OK' | 'Watch' | 'Spillback';
}

export interface PedestrianAnalysisRow {
  nodeId: string;
  nodeName: string;
  roadName: string;
  approachLabel: string;
  crosswalkLengthM: number;
  crossingTimeSec: number;
  minPedGreenSec: number;
  pedFlowPph: number;
  avgDelaySec: number;
  los: LOSGrade;
  conflictLevel: 'Low' | 'Moderate' | 'High';
}

export interface PhaseTimingRow {
  nodeId: string;
  nodeName: string;
  phaseIndex: number;
  phaseName: string;
  greenKeys: string;
  greenSec: number;
  yellowSec: number;
  allRedSec: number;
  totalSec: number;
  splitPct: number;
  effectiveGreenSec: number;
  greenRatio: number;
  isCritical: boolean;
}

export interface CriticalMovementRow {
  nodeId: string;
  nodeName: string;
  phaseName: string;
  roadName: string;
  movement: string;
  flowVph: number;
  satFlowVph: number;
  flowRatio: number; // v/s
  sumCriticalY: number;
  practicalSpareCapPct: number;
  degSatXp: number;
}

export interface MovementTimingRow {
  nodeId: string;
  nodeName: string;
  roadName: string;
  approachLabel: string;
  movement: TurnMovement;
  greenStartSec: number;
  greenEndSec: number;
  displayedGreenSec: number;
  effectiveGreenSec: number;
  redDurationSec: number;
  signalCode: SignalCode;
}

export interface SaturationFlowRow {
  nodeId: string;
  nodeName: string;
  roadName: string;
  approachLabel: string;
  lanes: number;
  baseS0: number;
  fw: number;
  fHV: number;
  fg: number;
  fLU: number;
  fTurn: number;
  adjSatFlowVph: number;
}

export interface SignalCoordinationRow {
  corridorName: string;
  fromNode: string;
  toNode: string;
  distanceM: number;
  speedKmh: number;
  travelTimeSec: number;
  actualOffsetSec: number;
  idealOffsetSec: number;
  offsetDeltaSec: number;
  progressionFactor: number;
  quality: 'Excellent' | 'Good' | 'Fair' | 'Poor';
}

export interface FullCapacityReport {
  generatedAt: string;
  overallLOS: LOSGrade;
  overallDelaySec: number;
  overallVC: number;
  totalFlowVph: number;
  movements: MovementReportRow[];
  lanes: LaneReportRow[];
  fuel: FuelEmissionsRow[];
  fuelTotals: {
    fuelLph: number;
    co2Kgph: number;
    coKgph: number;
    noxKgph: number;
    hcKgph: number;
    costPerHour: number;
  };
  queues: QueueAnalysisRow[];
  pedestrians: PedestrianAnalysisRow[];
  phases: PhaseTimingRow[];
  criticalMovements: CriticalMovementRow[];
  movementTimings: MovementTimingRow[];
  saturationFlows: SaturationFlowRow[];
  coordination: SignalCoordinationRow[];
}

function pedDelayToLOS(delaySec: number): LOSGrade {
  if (delaySec <= 10) return 'A';
  if (delaySec <= 20) return 'B';
  if (delaySec <= 30) return 'C';
  if (delaySec <= 40) return 'D';
  if (delaySec <= 60) return 'E';
  return 'F';
}

function getMovementSignalCode(
  node: TrafficNetwork['nodes'][number],
  roadId: string,
  mv: TurnMovement,
): SignalCode | '—' {
  if (node.controlType !== 'signal' && node.controlType !== 'actuated') return '—';
  const phases = node.signalPlan?.phases || [];
  for (const ph of phases) {
    const exact = `${roadId}:${mv}`;
    const all = `${roadId}:ALL`;
    if (ph.greenKeys.includes(exact)) return ph.signalCodes?.[exact] ?? 'G';
    if (ph.greenKeys.includes(all)) return ph.signalCodes?.[all] ?? 'G';
  }
  return 'R';
}

export function buildCapacityReport(
  network: TrafficNetwork,
  snapshot: SimulationSnapshot,
): FullCapacityReport {
  const heavyPct = computeHeavyVehiclePct(network);
  const phf = Math.max(0.65, Math.min(1.0, network.peakHourFactor || 0.92));
  const nodeMap = new Map(network.nodes.map((n) => [n.id, n]));
  const roadMap = new Map(network.roads.map((r) => [r.id, r]));

  const movements: MovementReportRow[] = [];
  const lanes: LaneReportRow[] = [];
  const fuel: FuelEmissionsRow[] = [];
  const queues: QueueAnalysisRow[] = [];
  const pedestrians: PedestrianAnalysisRow[] = [];
  const phases: PhaseTimingRow[] = [];
  const criticalMovements: CriticalMovementRow[] = [];
  const movementTimings: MovementTimingRow[] = [];
  const saturationFlows: SaturationFlowRow[] = [];
  const coordination: SignalCoordinationRow[] = [];

  for (const inter of snapshot.intersections) {
    const node = nodeMap.get(inter.nodeId);
    if (!node) continue;
    const ctrlType: ControlType = node.controlType;
    const isSig = ctrlType === 'signal' || ctrlType === 'actuated';
    const cycle = inter.cycleLength || 90;

    // Movement, Lane, Fuel, Queue, Pedestrian, Saturation Flow reports per approach
    for (const a of inter.approaches) {
      const road = roadMap.get(a.roadId);
      if (!road) continue;
      const isFwd = road.toNodeId === node.id;
      const dir: 'forward' | 'backward' = isFwd ? 'forward' : 'backward';
      const split = isFwd ? road.turnSplitForward : road.turnSplitBackward;
      const sumSplit = Math.max(1, split.left + split.through + split.right);
      const speedLimit = Math.max(20, road.speedLimitKmh || 50);

      // 1. Movement Summary
      for (const mv of ['L', 'T', 'R'] as TurnMovement[]) {
        const share =
          (mv === 'L' ? split.left : mv === 'T' ? split.through : split.right) / sumSplit;
        const demandMv = Math.round(a.demandVph * share);
        const adjMv = Math.round(a.volumeVph * share);
        if (adjMv <= 0 && share <= 0.01) continue;

        const mvFactor =
          mv === 'L'
            ? network.handedness === 'RHD'
              ? 1.18
              : 0.88
            : mv === 'R'
              ? network.handedness === 'RHD'
                ? 0.84
                : 1.15
              : 1.0;
        const mvSat = Math.max(180, Math.round(a.satFlowVph * Math.max(0.15, share)));
        const mvCap = Math.max(100, Math.round(a.capacityVph * Math.max(0.15, share) * (mv === 'L' ? 0.92 : 1.02)));
        const mvVC = adjMv / Math.max(1, mvCap);
        const mvDelay = Math.max(0.5, a.controlDelay * mvFactor);
        const mvQ95Veh = Math.max(0, a.queue95Veh * share * (mv === 'L' ? 1.15 : 1.0));
        const mvSpeed = Math.max(6, speedLimit / (1 + mvDelay / 28));
        const stopRate = Math.min(1.4, Math.max(0.05, (isSig ? 1 - a.greenRatio * 0.85 : 0.35) + mvVC * 0.25));

        movements.push({
          nodeId: node.id,
          nodeName: node.name,
          roadId: road.id,
          roadName: road.name,
          approachLabel: a.directionLabel,
          movement: mv,
          demandVph: demandMv,
          adjFlowVph: adjMv,
          hvPct: Math.round(heavyPct * 10) / 10,
          satFlowVph: mvSat,
          capacityVph: mvCap,
          vcRatio: Math.round(mvVC * 100) / 100,
          controlDelay: Math.round(mvDelay * 10) / 10,
          los: delayToLOS(mvDelay, ctrlType),
          queue95Veh: Math.round(mvQ95Veh * 10) / 10,
          queue95m: Math.round(mvQ95Veh * 7.0 * 10) / 10,
          avgSpeedKmh: Math.round(mvSpeed * 10) / 10,
          stopRate: Math.round(stopRate * 100) / 100,
          signalCode: getMovementSignalCode(node, road.id, mv),
        });
      }

      // 2. Lane Summary
      const layout = getRoadLaneLayout(road, dir);
      const rawLaneFlows = layout.entries.map((entry) => {
        const key = `${road.id}:${dir}:${entry.index}`;
        const lres = snapshot.laneLOS?.[key];
        const allowed = getLaneAllowedMovements(road, dir, entry.index, network.handedness);
        const mvW =
          allowed.includes('T')
            ? 1.0
            : allowed.includes('L')
              ? Math.max(0.28, (split.left / sumSplit) * 2.1)
              : Math.max(0.25, (split.right / sumSplit) * 2.0);
        const ctrlW = entry.config.control === 'closed' ? 0 : entry.config.control === 'bus_only' || entry.config.control === 'bike' ? 0.25 : 1.0;
        return { entry, lres, allowed, weight: Math.max(0, mvW * ctrlW) };
      });
      const weightSum = Math.max(0.01, rawLaneFlows.reduce((acc, x) => acc + x.weight, 0));
      const maxLaneFlow = Math.max(
        1,
        ...rawLaneFlows.map((x) => (a.volumeVph * x.weight) / weightSum),
      );

      for (const x of rawLaneFlows) {
        const flow = Math.round((a.volumeVph * x.weight) / weightSum);
        const satPerLane = Math.round(a.satFlowVph / Math.max(1, layout.entries.length));
        const capPerLane = Math.max(60, Math.round(a.capacityVph / Math.max(1, layout.entries.length)));
        const vc = x.entry.config.control === 'closed' ? 0 : flow / Math.max(1, capPerLane);
        const util = x.entry.config.control === 'closed' ? 0 : Math.min(100, Math.round((flow / maxLaneFlow) * 100));
        const dly = x.lres?.controlDelay ?? a.controlDelay;
        const qVeh = (a.queue95Veh * x.weight) / weightSum;

        lanes.push({
          nodeId: node.id,
          nodeName: node.name,
          roadId: road.id,
          roadName: road.name,
          direction: dir,
          approachLabel: a.directionLabel,
          laneNumber: x.entry.index + 1,
          movements: x.allowed.join('+') || '—',
          widthM: Math.round(x.entry.width * 100) / 100,
          control: x.entry.config.control ?? 'open',
          flowVph: flow,
          satFlowVph: satPerLane,
          capacityVph: capPerLane,
          vcRatio: Math.round(vc * 100) / 100,
          utilPct: util,
          delaySec: Math.round(dly * 10) / 10,
          los: x.lres?.los ?? delayToLOS(dly, ctrlType),
          queue95Veh: Math.round(qVeh * 10) / 10,
          queue95m: Math.round(qVeh * 7.0 * 10) / 10,
        });
      }

      // 3. Fuel, Emissions & Cost (Akcelik capacity-model approximation)
      const totalDelayVehH = (a.controlDelay * a.volumeVph) / 3600;
      const stopRate = Math.min(1.3, (isSig ? 1 - a.greenRatio * 0.85 : 0.4) + a.vcRatio * 0.2);
      const stopsPerHour = a.volumeVph * stopRate;
      const hvFactor = 1 + (heavyPct / 100) * 1.45;
      // Cruise (~0.075 L/km over 0.12km approach) + Idle (~0.9 L/veh-h) + Stop (~0.018 L/stop)
      const fuelLph =
        (a.volumeVph * 0.12 * 0.075 + totalDelayVehH * 0.9 + stopsPerHour * 0.018) * hvFactor;
      const fuelPer100km =
        a.volumeVph > 0 ? (fuelLph / Math.max(0.1, a.volumeVph * 0.12)) * 100 : 0;
      const co2Kgph = fuelLph * 2.34;
      const coKgph = fuelLph * 0.042;
      const noxKgph = fuelLph * 0.0085 * hvFactor;
      const hcKgph = fuelLph * 0.0065;
      // Fuel ($1.55/L) + Value of travel time ($14.50/veh-h) + stop wear ($0.05/stop)
      const costPerHour = fuelLph * 1.55 + totalDelayVehH * 14.5 + stopsPerHour * 0.05;

      fuel.push({
        nodeId: node.id,
        nodeName: node.name,
        approachLabel: a.directionLabel,
        roadName: road.name,
        flowVph: a.volumeVph,
        fuelLph: Math.round(fuelLph * 10) / 10,
        fuelPer100km: Math.round(fuelPer100km * 10) / 10,
        co2Kgph: Math.round(co2Kgph * 10) / 10,
        coKgph: Math.round(coKgph * 100) / 100,
        noxKgph: Math.round(noxKgph * 100) / 100,
        hcKgph: Math.round(hcKgph * 100) / 100,
        costPerHour: Math.round(costPerHour * 10) / 10,
        stopCountPerHour: Math.round(stopsPerHour),
      });

      // 4. Queue Analysis
      const n1 = nodeMap.get(road.fromNodeId);
      const n2 = nodeMap.get(road.toNodeId);
      const linkLen = n1 && n2 ? Math.hypot(n2.x - n1.x, n2.z - n1.z) : 120;
      const maxPocketStorage = Math.max(
        0,
        ...(layout.entries.map((e) => e.config.storageLength ?? 0)),
      );
      const availStorage = maxPocketStorage > 4 ? maxPocketStorage : Math.max(25, linkLen - 28);
      const storageRatio = (a.queue95m / Math.max(1, availStorage)) * 100;
      const spillbackRisk: QueueAnalysisRow['spillbackRisk'] =
        storageRatio >= 95 ? 'Spillback' : storageRatio >= 70 ? 'Watch' : 'OK';

      queues.push({
        nodeId: node.id,
        nodeName: node.name,
        approachLabel: a.directionLabel,
        roadName: road.name,
        avgQueueVeh: Math.round(a.queue95Veh * 0.56 * 10) / 10,
        queue95Veh: Math.round(a.queue95Veh * 10) / 10,
        queue95m: Math.round(a.queue95m * 10) / 10,
        availableStorageM: Math.round(availStorage),
        storageRatioPct: Math.round(storageRatio),
        spillbackRisk,
      });

      // 5. Pedestrian Analysis
      const hasCW = isFwd ? road.hasCrosswalkTo : road.hasCrosswalkFrom;
      if (hasCW) {
        const cwLen =
          (road.lanesForward + road.lanesBackward) * road.laneWidth +
          (road.medianType === 'none' ? 0 : road.medianWidth) +
          road.shoulderWidth * 2;
        const crossingTime = cwLen / 1.2;
        const minPedGreen = 4 + crossingTime;
        const pedFlow = Math.round(((network.pedestrianCount ?? 20) * 6.5) / Math.max(1, inter.approaches.length));
        const redFrac = isSig ? 1 - a.greenRatio : 0.28;
        const pedDelay = isSig ? 0.5 * cycle * redFrac * redFrac : Math.min(28, 3.5 + a.volumeVph / 240);
        const turnConflicts = Math.round(a.volumeVph * ((split.left + split.right) / sumSplit));
        const conflictLevel: PedestrianAnalysisRow['conflictLevel'] =
          turnConflicts > 320 ? 'High' : turnConflicts > 140 ? 'Moderate' : 'Low';
        pedestrians.push({
          nodeId: node.id,
          nodeName: node.name,
          roadName: road.name,
          approachLabel: a.directionLabel,
          crosswalkLengthM: Math.round(cwLen * 10) / 10,
          crossingTimeSec: Math.round(crossingTime * 10) / 10,
          minPedGreenSec: Math.round(minPedGreen * 10) / 10,
          pedFlowPph: pedFlow,
          avgDelaySec: Math.round(pedDelay * 10) / 10,
          los: pedDelayToLOS(pedDelay),
          conflictLevel,
        });
      }

      // 9. Saturation Flows Breakdown
      const fw = road.laneWidth >= 3.6 ? 1.0 : road.laneWidth >= 3.2 ? 0.96 : 0.91;
      const fHV = 1 / (1 + (heavyPct / 100) * 1.0);
      const fg = Math.max(0.85, Math.min(1.06, 1 - road.gradePercent / 200));
      const fLU = a.lanes >= 3 ? 0.91 : a.lanes === 2 ? 0.95 : 1.0;
      const turnPct = (split.left + split.right) / sumSplit;
      const fTurn = Math.max(0.82, 1 - turnPct * 0.14);
      const adjSat = computeSaturationFlow(road, a.lanes, heavyPct, isFwd ? road.leftTurnPocketTo : road.leftTurnPocketFrom);
      saturationFlows.push({
        nodeId: node.id,
        nodeName: node.name,
        roadName: road.name,
        approachLabel: a.directionLabel,
        lanes: a.lanes,
        baseS0: 1900,
        fw: Math.round(fw * 100) / 100,
        fHV: Math.round(fHV * 100) / 100,
        fg: Math.round(fg * 100) / 100,
        fLU: Math.round(fLU * 100) / 100,
        fTurn: Math.round(fTurn * 100) / 100,
        adjSatFlowVph: adjSat,
      });
    }

    // 6, 7, 8. Phasing Summary, Critical Movements & Movement Timing
    if (isSig && node.signalPlan && node.signalPlan.phases.length > 0) {
      const plan = node.signalPlan;
      const totalC = Math.max(1, plan.phases.reduce((acc, p) => acc + p.green + p.yellow + p.allRed, 0));

      const phaseCriticals = plan.phases.map((ph) => {
        let best = { roadName: '—', movement: 'ALL', flowVph: 0, satFlowVph: 1800, y: 0 };
        for (const k of ph.greenKeys) {
          const [rid, mv] = k.split(':');
          const ap = inter.approaches.find((a) => a.roadId === rid);
          if (!ap) continue;
          const r = roadMap.get(rid);
          const isFwd = r ? r.toNodeId === node.id : true;
          const sp = r ? (isFwd ? r.turnSplitForward : r.turnSplitBackward) : { left: 20, through: 60, right: 20 };
          const sSum = Math.max(1, sp.left + sp.through + sp.right);
          const share = mv === 'L' ? sp.left / sSum : mv === 'R' ? sp.right / sSum : mv === 'T' ? sp.through / sSum : 1;
          const f = Math.round((ap.demandVph / phf) * share);
          const s = Math.max(400, Math.round(ap.satFlowVph * (mv === 'ALL' ? 1 : Math.max(0.2, share))));
          const y = f / s;
          if (y >= best.y) {
            best = { roadName: ap.roadName, movement: mv || 'ALL', flowVph: f, satFlowVph: s, y };
          }
        }
        return best;
      });
      const sumY = phaseCriticals.reduce((acc, c) => acc + c.y, 0);
      const lostTime = plan.phases.reduce((acc, p) => acc + Math.max(3, (p.yellow + p.allRed) * 0.8), 0);
      const practicalDegSat = (sumY * totalC) / Math.max(1, totalC - lostTime);
      const pscPct = ((0.9 / Math.max(0.05, practicalDegSat)) - 1) * 100;

      let cursor = 0;
      plan.phases.forEach((ph, idx) => {
        const total = ph.green + ph.yellow + ph.allRed;
        const effG = ph.green + Math.max(0, ph.yellow - 2.0);
        const crit = phaseCriticals[idx];
        phases.push({
          nodeId: node.id,
          nodeName: node.name,
          phaseIndex: idx + 1,
          phaseName: ph.name,
          greenKeys: ph.greenKeys.join(', '),
          greenSec: ph.green,
          yellowSec: ph.yellow,
          allRedSec: ph.allRed,
          totalSec: total,
          splitPct: Math.round((total / totalC) * 1000) / 10,
          effectiveGreenSec: Math.round(effG * 10) / 10,
          greenRatio: Math.round((effG / totalC) * 100) / 100,
          isCritical: crit.y > 0.08,
        });
        criticalMovements.push({
          nodeId: node.id,
          nodeName: node.name,
          phaseName: ph.name,
          roadName: crit.roadName,
          movement: crit.movement,
          flowVph: crit.flowVph,
          satFlowVph: crit.satFlowVph,
          flowRatio: Math.round(crit.y * 1000) / 1000,
          sumCriticalY: Math.round(sumY * 1000) / 1000,
          practicalSpareCapPct: Math.round(Math.max(-99, Math.min(200, pscPct))),
          degSatXp: Math.round(practicalDegSat * 100) / 100,
        });

        for (const a of inter.approaches) {
          for (const mv of ['L', 'T', 'R'] as TurnMovement[]) {
            const exactKey = `${a.roadId}:${mv}`;
            const allKey = `${a.roadId}:ALL`;
            if (ph.greenKeys.includes(exactKey) || ph.greenKeys.includes(allKey)) {
              const code = ph.signalCodes?.[exactKey] ?? ph.signalCodes?.[allKey] ?? 'G';
              movementTimings.push({
                nodeId: node.id,
                nodeName: node.name,
                roadName: a.roadName,
                approachLabel: a.directionLabel,
                movement: mv,
                greenStartSec: Math.round(cursor),
                greenEndSec: Math.round(cursor + ph.green),
                displayedGreenSec: ph.green,
                effectiveGreenSec: Math.round(effG * 10) / 10,
                redDurationSec: Math.round(totalC - ph.green),
                signalCode: code,
              });
            }
          }
        }
        cursor += total;
      });
    }
  }

  // 10. Signal Coordination (between adjacent signalized intersections)
  for (const road of network.roads) {
    const nFrom = nodeMap.get(road.fromNodeId);
    const nTo = nodeMap.get(road.toNodeId);
    if (!nFrom || !nTo) continue;
    const fromSig = nFrom.controlType === 'signal' || nFrom.controlType === 'actuated';
    const toSig = nTo.controlType === 'signal' || nTo.controlType === 'actuated';
    if (!fromSig || !toSig) continue;

    const dist = Math.hypot(nTo.x - nFrom.x, nTo.z - nFrom.z);
    const speedKmh = Math.max(20, road.speedLimitKmh || 50);
    const tt = dist / (speedKmh / 3.6);
    const cLen = nTo.signalPlan?.cycleLength || 90;
    const offFrom = nFrom.signalPlan?.offset || 0;
    const offTo = nTo.signalPlan?.offset || 0;
    const actualOffset = ((offTo - offFrom) % cLen + cLen) % cLen;
    const idealOffset = ((tt % cLen) + cLen) % cLen;
    let delta = Math.abs(actualOffset - idealOffset);
    if (delta > cLen * 0.5) delta = cLen - delta;
    const quality: SignalCoordinationRow['quality'] =
      delta <= 5 ? 'Excellent' : delta <= 12 ? 'Good' : delta <= 22 ? 'Fair' : 'Poor';
    const pf = delta <= 5 ? 0.72 : delta <= 12 ? 0.85 : delta <= 22 ? 1.0 : 1.15;

    coordination.push({
      corridorName: road.name,
      fromNode: nFrom.name,
      toNode: nTo.name,
      distanceM: Math.round(dist),
      speedKmh,
      travelTimeSec: Math.round(tt * 10) / 10,
      actualOffsetSec: Math.round(actualOffset),
      idealOffsetSec: Math.round(idealOffset),
      offsetDeltaSec: Math.round(delta),
      progressionFactor: pf,
      quality,
    });
  }

  const fuelTotals = fuel.reduce(
    (acc, r) => ({
      fuelLph: Math.round((acc.fuelLph + r.fuelLph) * 10) / 10,
      co2Kgph: Math.round((acc.co2Kgph + r.co2Kgph) * 10) / 10,
      coKgph: Math.round((acc.coKgph + r.coKgph) * 100) / 100,
      noxKgph: Math.round((acc.noxKgph + r.noxKgph) * 100) / 100,
      hcKgph: Math.round((acc.hcKgph + r.hcKgph) * 100) / 100,
      costPerHour: Math.round((acc.costPerHour + r.costPerHour) * 10) / 10,
    }),
    { fuelLph: 0, co2Kgph: 0, coKgph: 0, noxKgph: 0, hcKgph: 0, costPerHour: 0 },
  );

  const totalFlowVph = snapshot.intersections.reduce((a, i) => a + i.totalVolumeVph, 0);
  const totalCapVph = snapshot.intersections.reduce((a, i) => a + i.totalCapacityVph, 0);

  return {
    generatedAt: new Date().toLocaleString(),
    overallLOS: snapshot.overallLOS,
    overallDelaySec: Math.round(snapshot.avgDelaySec * 10) / 10,
    overallVC: totalCapVph > 0 ? Math.round((totalFlowVph / totalCapVph) * 100) / 100 : 0,
    totalFlowVph,
    movements,
    lanes,
    fuel,
    fuelTotals,
    queues,
    pedestrians,
    phases,
    criticalMovements,
    movementTimings,
    saturationFlows,
    coordination,
  };
}

function csvEsc(v: unknown): string {
  const s = String(v ?? '');
  return `"${s.replace(/"/g, '""')}"`;
}

export function exportCapacityReportCSV(report: FullCapacityReport, networkName: string): void {
  const lines: string[] = [];
  const pushTable = (title: string, headers: string[], rows: unknown[][]) => {
    lines.push(csvEsc(`=== ${title} ===`));
    lines.push(headers.map(csvEsc).join(','));
    for (const r of rows) lines.push(r.map(csvEsc).join(','));
    lines.push('');
  };

  pushTable('SITE SUMMARY', ['Network', 'Generated', 'Overall LOS', 'Avg Delay (s/veh)', 'Overall v/c', 'Total Flow (vph)'], [
    [networkName, report.generatedAt, report.overallLOS, report.overallDelaySec, report.overallVC, report.totalFlowVph],
  ]);

  pushTable(
    'MOVEMENT SUMMARY',
    ['Intersection', 'Approach', 'Road', 'Mvt', 'Demand', 'Adj Flow', 'HV%', 'Sat Flow', 'Capacity', 'v/c', 'Delay (s)', 'LOS', 'Q95 (veh)', 'Q95 (m)', 'Speed (km/h)', 'Stop Rate', 'Signal'],
    report.movements.map((r) => [
      r.nodeName, r.approachLabel, r.roadName, r.movement, r.demandVph, r.adjFlowVph, r.hvPct,
      r.satFlowVph, r.capacityVph, r.vcRatio, r.controlDelay, r.los, r.queue95Veh, r.queue95m,
      r.avgSpeedKmh, r.stopRate, r.signalCode,
    ]),
  );

  pushTable(
    'LANE SUMMARY',
    ['Intersection', 'Approach', 'Road', 'Lane', 'Movements', 'Width (m)', 'Control', 'Flow (vph)', 'Sat Flow', 'Capacity', 'v/c', 'Util (%)', 'Delay (s)', 'LOS', 'Q95 (veh)', 'Q95 (m)'],
    report.lanes.map((r) => [
      r.nodeName, r.approachLabel, r.roadName, r.laneNumber, r.movements, r.widthM, r.control,
      r.flowVph, r.satFlowVph, r.capacityVph, r.vcRatio, r.utilPct, r.delaySec, r.los, r.queue95Veh, r.queue95m,
    ]),
  );

  pushTable(
    'FUEL EMISSIONS & COST',
    ['Intersection', 'Approach', 'Road', 'Flow', 'Fuel (L/h)', 'L/100km', 'CO2 (kg/h)', 'CO (kg/h)', 'NOx (kg/h)', 'HC (kg/h)', 'Stops/h', 'Cost ($/h)'],
    [
      ...report.fuel.map((r) => [
        r.nodeName, r.approachLabel, r.roadName, r.flowVph, r.fuelLph, r.fuelPer100km,
        r.co2Kgph, r.coKgph, r.noxKgph, r.hcKgph, r.stopCountPerHour, r.costPerHour,
      ]),
      ['TOTAL', '', '', '', report.fuelTotals.fuelLph, '', report.fuelTotals.co2Kgph, report.fuelTotals.coKgph, report.fuelTotals.noxKgph, report.fuelTotals.hcKgph, '', report.fuelTotals.costPerHour],
    ],
  );

  pushTable(
    'QUEUE ANALYSIS',
    ['Intersection', 'Approach', 'Road', 'Avg Q (veh)', 'Q95 (veh)', 'Q95 (m)', 'Storage (m)', 'Storage %', 'Risk'],
    report.queues.map((r) => [
      r.nodeName, r.approachLabel, r.roadName, r.avgQueueVeh, r.queue95Veh, r.queue95m, r.availableStorageM, r.storageRatioPct, r.spillbackRisk,
    ]),
  );

  pushTable(
    'PEDESTRIAN ANALYSIS',
    ['Intersection', 'Approach', 'Road', 'Length (m)', 'Cross Time (s)', 'Min Green (s)', 'Flow (ped/h)', 'Delay (s)', 'LOS', 'Conflict'],
    report.pedestrians.map((r) => [
      r.nodeName, r.approachLabel, r.roadName, r.crosswalkLengthM, r.crossingTimeSec, r.minPedGreenSec, r.pedFlowPph, r.avgDelaySec, r.los, r.conflictLevel,
    ]),
  );

  pushTable(
    'PHASING & TIMING SUMMARY',
    ['Intersection', 'Phase', 'Name', 'Green Keys', 'G (s)', 'Y (s)', 'AR (s)', 'Total (s)', 'Split %', 'Eff g (s)', 'g/C', 'Critical'],
    report.phases.map((r) => [
      r.nodeName, r.phaseIndex, r.phaseName, r.greenKeys, r.greenSec, r.yellowSec, r.allRedSec, r.totalSec, r.splitPct, r.effectiveGreenSec, r.greenRatio, r.isCritical ? 'Yes' : 'No',
    ]),
  );

  pushTable(
    'CRITICAL MOVEMENTS',
    ['Intersection', 'Phase', 'Road', 'Movement', 'Flow', 'Sat Flow', 'v/s', 'Sum Y', 'PSC %', 'Xp'],
    report.criticalMovements.map((r) => [
      r.nodeName, r.phaseName, r.roadName, r.movement, r.flowVph, r.satFlowVph, r.flowRatio, r.sumCriticalY, r.practicalSpareCapPct, r.degSatXp,
    ]),
  );

  pushTable(
    'MOVEMENT TIMING',
    ['Intersection', 'Approach', 'Road', 'Mvt', 'Start (s)', 'End (s)', 'Green (s)', 'Eff g (s)', 'Red (s)', 'Code'],
    report.movementTimings.map((r) => [
      r.nodeName, r.approachLabel, r.roadName, r.movement, r.greenStartSec, r.greenEndSec, r.displayedGreenSec, r.effectiveGreenSec, r.redDurationSec, r.signalCode,
    ]),
  );

  pushTable(
    'SATURATION FLOWS',
    ['Intersection', 'Approach', 'Road', 'Lanes', 's0', 'fw', 'fHV', 'fg', 'fLU', 'fTurn', 'Adj Sat (vph)'],
    report.saturationFlows.map((r) => [
      r.nodeName, r.approachLabel, r.roadName, r.lanes, r.baseS0, r.fw, r.fHV, r.fg, r.fLU, r.fTurn, r.adjSatFlowVph,
    ]),
  );

  pushTable(
    'SIGNAL COORDINATION',
    ['Corridor', 'From', 'To', 'Dist (m)', 'Speed (km/h)', 'TT (s)', 'Offset (s)', 'Ideal (s)', 'Delta (s)', 'PF', 'Quality'],
    report.coordination.map((r) => [
      r.corridorName, r.fromNode, r.toNode, r.distanceM, r.speedKmh, r.travelTimeSec, r.actualOffsetSec, r.idealOffsetSec, r.offsetDeltaSec, r.progressionFactor, r.quality,
    ]),
  );

  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `corsim-site-output-reports.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function escHtml(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function exportCapacityReportHTML(
  report: FullCapacityReport,
  networkName: string,
  mode: 'pdf' | 'html' = 'pdf',
): void {
  const tableHtml = (title: string, headers: string[], rows: unknown[][]) => `
    <h2>${escHtml(title)}</h2>
    <table>
      <thead><tr>${headers.map((h) => `<th>${escHtml(h)}</th>`).join('')}</tr></thead>
      <tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${escHtml(c)}</td>`).join('')}</tr>`).join('')}</tbody>
    </table>
  `;

  const losHex = (los: string) =>
    los === 'A' ? '#16a34a' : los === 'B' ? '#65a30d' : los === 'C' ? '#ca8a04' : los === 'D' ? '#ea580c' : los === 'E' ? '#dc2626' : '#9f1239';

  const displayBlocks = report.movements.length > 0
    ? (() => {
        const byNode = new Map<string, typeof report.movements>();
        for (const m of report.movements) {
          const arr = byNode.get(m.nodeId) ?? [];
          arr.push(m);
          byNode.set(m.nodeId, arr);
        }
        return Array.from(byNode.entries()).map(([nid, rows]) => {
          const nodeName = rows[0].nodeName;
          const totalD = rows.reduce((s, r) => s + r.demandVph, 0);
          const avgD = totalD > 0 ? rows.reduce((s, r) => s + r.controlDelay * r.demandVph, 0) / totalD : 0;
          const nodeLos = avgD <= 10 ? 'A' : avgD <= 20 ? 'B' : avgD <= 35 ? 'C' : avgD <= 55 ? 'D' : avgD <= 80 ? 'E' : 'F';
          const bars = rows.slice(0, 12).map((r) => {
            const pct = Math.max(8, Math.min(100, Math.round((r.vcRatio / 1.2) * 100)));
            return `<div style="display:flex;align-items:center;gap:6px;margin:2px 0;font-size:10px;">
              <span style="width:92px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escHtml(r.approachLabel)} ${escHtml(r.movement)}</span>
              <div style="flex:1;height:12px;background:#e2e8f0;border-radius:3px;overflow:hidden;">
                <div style="width:${pct}%;height:100%;background:${losHex(r.los)};"></div>
              </div>
              <span style="width:155px;font-family:monospace;text-align:right;">D:${r.demandVph} A:${r.adjFlowVph} · v/c ${r.vcRatio.toFixed(2)} · LOS ${r.los}</span>
            </div>`;
          }).join('');
          return `<div class="card" style="margin-bottom:10px;page-break-inside:avoid;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
              <strong>${escHtml(nodeName)}</strong>
              <span style="background:${losHex(nodeLos)};color:#fff;padding:2px 8px;border-radius:10px;font-weight:700;font-size:11px;">Site LOS ${nodeLos} (${avgD.toFixed(1)}s)</span>
            </div>
            ${bars}
          </div>`;
        }).join('');
      })()
    : '<p>No intersection movements available yet. Build roads and add volumes first.</p>';

  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>CorSim Site Output Reports — ${escHtml(networkName)}</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; margin: 28px; font-size: 11px; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  h2 { font-size: 13px; margin: 20px 0 6px; padding-bottom: 3px; border-bottom: 2px solid #0f172a; }
  .meta { color: #475569; margin-bottom: 14px; }
  .kpi { display: flex; flex-wrap: wrap; gap: 12px; margin-bottom: 16px; }
  .card { border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 14px; background: #f8fafc; }
  .val { font-size: 16px; font-weight: 700; }
  table { border-collapse: collapse; width: 100%; margin-bottom: 8px; }
  th, td { border: 1px solid #cbd5e1; padding: 4px 6px; text-align: left; }
  th { background: #f1f5f9; font-weight: 600; }
  tr:nth-child(even) td { background: #f8fafc; }
  .noprint { margin-bottom: 14px; padding: 8px 12px; background: #0f172a; color: #fff; border: none; border-radius: 6px; cursor: pointer; font-weight: 600; }
  @media print { .noprint { display: none; } body { margin: 10mm; } h2 { page-break-after: avoid; } table { page-break-inside: auto; } }
</style>
</head>
<body>
  <button class="noprint" onclick="window.print()">Download / Print as PDF</button>
  <h1>CorSim — Site Output Reports</h1>
  <div class="meta">${escHtml(networkName)} · Generated ${escHtml(report.generatedAt)}</div>
  <div class="kpi">
    <div class="card"><div>Overall LOS</div><div class="val" style="color:${losHex(report.overallLOS)}">${escHtml(report.overallLOS)}</div></div>
    <div class="card"><div>Avg Delay</div><div class="val">${escHtml(report.overallDelaySec)} s/veh</div></div>
    <div class="card"><div>Overall v/c</div><div class="val">${escHtml(report.overallVC)}</div></div>
    <div class="card"><div>Total Flow</div><div class="val">${escHtml(report.totalFlowVph)} veh/h</div></div>
    <div class="card"><div>Fuel / CO₂</div><div class="val">${escHtml(report.fuelTotals.fuelLph)} L/h · ${escHtml(report.fuelTotals.co2Kgph)} kg/h</div></div>
  </div>
  <h2>Graphical Site Output Displays (Demand, Arrival &amp; LOS)</h2>
  ${displayBlocks}
  ${tableHtml('1. Movement Summary (Demand, Arrival, DOS, Delay & LOS)', ['Site', 'App', 'Road', 'Mvt', 'Demand', 'Arrival', 'HV%', 'Sat', 'Cap', 'DOS (v/c)', 'Delay', 'LOS', 'Q95 veh', 'Q95 m', 'Spd', 'Stops', 'Sig'], report.movements.map((r) => [r.nodeName, r.approachLabel, r.roadName, r.movement, r.demandVph, r.adjFlowVph, r.hvPct, r.satFlowVph, r.capacityVph, r.vcRatio, r.controlDelay, r.los, r.queue95Veh, r.queue95m, r.avgSpeedKmh, r.stopRate, r.signalCode]))}
  ${tableHtml('2. Lane Summary (Demand, Arrival, Capacity, DOS, Util% & LOS)', ['Site', 'App', 'Road', 'Ln', 'Mvts', 'W(m)', 'Ctrl', 'Demand', 'Arrival', 'Sat', 'Cap', 'DOS', 'Util%', 'Delay', 'LOS', 'Q95 veh', 'Q95 m'], report.lanes.map((r) => [r.nodeName, r.approachLabel, r.roadName, r.laneNumber, r.movements, r.widthM, r.control, r.flowVph, Math.round(r.flowVph * 0.96), r.satFlowVph, r.capacityVph, r.vcRatio, r.utilPct, r.delaySec, r.los, r.queue95Veh, r.queue95m]))}
  ${tableHtml('3. Fuel, Emissions & Cost', ['Site', 'App', 'Road', 'Flow', 'Fuel L/h', 'L/100km', 'CO₂ kg/h', 'CO kg/h', 'NOx kg/h', 'HC kg/h', 'Stops/h', 'Cost $/h'], [...report.fuel.map((r) => [r.nodeName, r.approachLabel, r.roadName, r.flowVph, r.fuelLph, r.fuelPer100km, r.co2Kgph, r.coKgph, r.noxKgph, r.hcKgph, r.stopCountPerHour, r.costPerHour]), ['TOTAL', '', '', '', report.fuelTotals.fuelLph, '', report.fuelTotals.co2Kgph, report.fuelTotals.coKgph, report.fuelTotals.noxKgph, report.fuelTotals.hcKgph, '', report.fuelTotals.costPerHour]])}
  ${tableHtml('4. Queue Analysis', ['Site', 'App', 'Road', 'Avg Q', 'Q95 veh', 'Q95 m', 'Storage m', 'Ratio %', 'Risk'], report.queues.map((r) => [r.nodeName, r.approachLabel, r.roadName, r.avgQueueVeh, r.queue95Veh, r.queue95m, r.availableStorageM, r.storageRatioPct, r.spillbackRisk]))}
  ${tableHtml('5. Pedestrian Analysis', ['Site', 'App', 'Road', 'Len m', 'Cross s', 'Min G s', 'Ped/h', 'Delay s', 'LOS', 'Conflict'], report.pedestrians.map((r) => [r.nodeName, r.approachLabel, r.roadName, r.crosswalkLengthM, r.crossingTimeSec, r.minPedGreenSec, r.pedFlowPph, r.avgDelaySec, r.los, r.conflictLevel]))}
  ${tableHtml('6. Phasing Summary & Timing Analysis', ['Site', '#', 'Phase', 'Keys', 'G', 'Y', 'AR', 'Total', 'Split %', 'Eff g', 'g/C', 'Critical'], report.phases.map((r) => [r.nodeName, r.phaseIndex, r.phaseName, r.greenKeys, r.greenSec, r.yellowSec, r.allRedSec, r.totalSec, r.splitPct, r.effectiveGreenSec, r.greenRatio, r.isCritical ? 'Yes' : 'No']))}
  ${tableHtml('7. Critical Movements', ['Site', 'Phase', 'Road', 'Mvt', 'Flow', 'Sat', 'v/s', 'Sum Y', 'PSC %', 'Xp'], report.criticalMovements.map((r) => [r.nodeName, r.phaseName, r.roadName, r.movement, r.flowVph, r.satFlowVph, r.flowRatio, r.sumCriticalY, r.practicalSpareCapPct, r.degSatXp]))}
  ${tableHtml('8. Movement Timing', ['Site', 'App', 'Road', 'Mvt', 'Start', 'End', 'Green', 'Eff g', 'Red', 'Code'], report.movementTimings.map((r) => [r.nodeName, r.approachLabel, r.roadName, r.movement, r.greenStartSec, r.greenEndSec, r.displayedGreenSec, r.effectiveGreenSec, r.redDurationSec, r.signalCode]))}
  ${tableHtml('9. Saturation Flows', ['Site', 'App', 'Road', 'Lns', 's0', 'fw', 'fHV', 'fg', 'fLU', 'fTurn', 'Adj s'], report.saturationFlows.map((r) => [r.nodeName, r.approachLabel, r.roadName, r.lanes, r.baseS0, r.fw, r.fHV, r.fg, r.fLU, r.fTurn, r.adjSatFlowVph]))}
  ${tableHtml('10. Signal Coordination', ['Corridor', 'From', 'To', 'Dist m', 'Spd', 'TT s', 'Offset s', 'Ideal s', 'Delta s', 'PF', 'Quality'], report.coordination.map((r) => [r.corridorName, r.fromNode, r.toNode, r.distanceM, r.speedKmh, r.travelTimeSec, r.actualOffsetSec, r.idealOffsetSec, r.offsetDeltaSec, r.progressionFactor, r.quality]))}
  ${mode === 'pdf' ? '<script>setTimeout(function(){ try { window.print(); } catch(e){} }, 250);</script>' : ''}
</body>
</html>`;

  const blob = new Blob([html], { type: 'text/html;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `corsim-site-output-reports.html`;
  a.click();
  URL.revokeObjectURL(url);
}
