import { REALISTIC_CAR_PALETTE, VEHICLE_CLASSES, VEHICLE_CLASS_LIST, VIVID_RANDOM_PALETTE } from '../data/presets';
import {
  approxBezierLength,
  buildRoadGeometryMap,
  classifyTurn,
  evalCubicBezier,
  getBusBayExtraAt,
  getLaneAllowedMovements,
  getLaneLateralOffset,
  getRoadBusBaySpans,
  getRoadOuterEdgeDistance,
  RoadBusBaySpan,
  RoadGeometry,
  roadLaneToWorld,
} from './geometry';
import { computeLaneLOSMap, evaluateNetworkHCM, LiveApproachMetrics, LiveLaneMetrics } from './hcm';
import { computeConflictPoints, validateNetwork } from './analysis';
import { seedAnimals, seedPedestrians, stepAnimals, stepPedestrians } from './world';
import {
  AnimalState,
  ConflictPoint,
  IntersectionNode,
  ManualInput,
  ModelValidationError,
  PedestrianState,
  SignalCode,
  SignalLightStatus,
  SimulationSnapshot,
  TrafficNetwork,
  TurnMovement,
  VehicleClassId,
  VehicleColorMode,
  VehicleState,
} from '../types/traffic';

class Mulberry32 {
  private s: number;
  constructor(seed: number) {
    this.s = seed >>> 0;
  }
  next(): number {
    this.s += 0x6d2b79f5;
    let t = Math.imul(this.s ^ (this.s >>> 15), 1 | this.s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
}

export function pickVehicleColor(
  classId: VehicleClassId,
  mode: VehicleColorMode,
  rng: () => number,
): string {
  const spec = VEHICLE_CLASSES[classId];
  if (mode === 'class') return spec.classColor;
  if (mode === 'vivid') {
    return VIVID_RANDOM_PALETTE[Math.floor(rng() * VIVID_RANDOM_PALETTE.length)];
  }
  if (mode === 'random') {
    const hue = Math.floor(rng() * 360);
    const sat = 60 + Math.floor(rng() * 28);
    const light = 38 + Math.floor(rng() * 22);
    return hslToHex(hue, sat, light);
  }
  if (mode === 'realistic') {
    const palette = spec.paintPalette.length > 0 ? spec.paintPalette : REALISTIC_CAR_PALETTE;
    return palette[Math.floor(rng() * palette.length)];
  }
  return spec.classColor;
}

function hslToHex(h: number, s: number, l: number): string {
  s /= 100;
  l /= 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) =>
    l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const toHex = (x: number) =>
    Math.round(255 * x)
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(f(0))}${toHex(f(8))}${toHex(f(4))}`;
}

export function speedToHeatmapColor(speedKmh: number): string {
  if (speedKmh < 8) return '#dc2626'; // stopped / jammed
  if (speedKmh < 20) return '#ea580c'; // heavy congestion
  if (speedKmh < 35) return '#ca8a04'; // slow
  if (speedKmh < 50) return '#65a30d'; // moderate
  return '#16a34a'; // free flow
}

interface ApproachPassRecord {
  times: number[];
  delays: number[];
}

export class TrafficSimulation {
  public network: TrafficNetwork;
  public geoms: Map<string, RoadGeometry>;
  public vehicles: VehicleState[] = [];
  public pedestrians: PedestrianState[] = [];
  public animals: AnimalState[] = [];
  public simTime = 0;
  public completedVehicles = 0;
  public manualVehicleId: number | null = null;
  public selectedVehicleId: number | null = null;

  private rng: Mulberry32;
  private nextVehicleId = 1;
  private spawnAccum = new Map<string, number>();
  private awscLastPass = new Map<string, number>(); // nodeId -> simTime
  private awscQueueTurn = new Map<string, number>(); // nodeId -> vehicle id allowed next
  private approachPassLog = new Map<string, ApproachPassRecord>();
  private totalDelaySamples: number[] = [];
  private delayHistory: { t: number; delay: number; speed: number; queue: number }[] = [];
  private lastHistoryT = -5;
  private lastCompletionTimes: number[] = [];
  private nodeMap: Map<string, IntersectionNode>;
  public conflicts: ConflictPoint[] = [];
  public errors: ModelValidationError[] = [];

  constructor(network: TrafficNetwork) {
    this.network = network;
    this.rng = new Mulberry32(network.randomSeed || 42);
    this.geoms = buildRoadGeometryMap(network);
    this.nodeMap = new Map(network.nodes.map((n) => [n.id, n]));
    this.recomputeAudit();
    this.seedInitialTraffic();
    this.syncLifeEntities();
  }

  private recomputeAudit(): void {
    this.conflicts = computeConflictPoints(this.network, this.geoms);
    this.errors = validateNetwork(this.network, this.geoms);
  }

  private getScaledDims(classId: VehicleClassId, vary = false): { length: number; width: number; height: number } {
    const spec = VEHICLE_CLASSES[classId];
    const mult = this.network.fleetSizeMultipliers?.[classId];
    const varPct = vary ? Math.max(0, Math.min(0.3, this.network.vehicleLengthVariance ?? 0)) : 0;
    const lv = varPct > 0 ? 1 + (this.rng.next() - 0.5) * 2 * varPct : 1;
    return {
      length: Math.max(1.4, spec.length * (mult?.length ?? 1) * lv),
      width: Math.max(0.55, spec.width * (mult?.width ?? 1)),
      height: Math.max(1.0, spec.height * (mult?.height ?? 1)),
    };
  }

  private syncLifeEntities(): void {
    const pEnabled = this.network.pedestriansEnabled !== false;
    const targetPeds = pEnabled ? (this.network.pedestrianCount ?? 14) : 0;
    if (this.pedestrians.length !== targetPeds) {
      this.pedestrians = seedPedestrians(this.geoms, targetPeds, (this.network.randomSeed || 42) + 101);
    }
    const aEnabled = this.network.animalsEnabled !== false;
    const targetAnimals = aEnabled ? (this.network.animalCount ?? 10) : 0;
    if (this.animals.length !== targetAnimals) {
      this.animals = seedAnimals(this.network, this.geoms, targetAnimals, (this.network.randomSeed || 42) + 202);
    }
  }

  public updateNetwork(network: TrafficNetwork, preserveVehicles = true): void {
    const handednessChanged = this.network.handedness !== network.handedness;
    const prevNodeIds = new Set(this.network.nodes.map((n) => n.id));
    const topologyChanged =
      this.network.id !== network.id ||
      this.network.roads.length !== network.roads.length ||
      this.network.nodes.length !== network.nodes.length ||
      network.nodes.some((n) => !prevNodeIds.has(n.id));
    const colorModeChanged = this.network.colorMode !== network.colorMode;

    this.network = network;
    this.geoms = buildRoadGeometryMap(network);
    this.nodeMap = new Map(network.nodes.map((n) => [n.id, n]));
    this.recomputeAudit();

    if (!preserveVehicles || topologyChanged) {
      this.reset();
      return;
    }
    this.syncLifeEntities();

    // Update live vehicle dimensions whenever class size multipliers change
    for (const v of this.vehicles) {
      const dims = this.getScaledDims(v.classId, false);
      v.width = dims.width;
      v.height = dims.height;
      // Only snap length if multiplier changed from default so variance stays natural
      if (this.network.fleetSizeMultipliers?.[v.classId]) {
        v.length = dims.length;
      }
    }

    if (handednessChanged) {
      // Clear vehicles inside intersections to avoid wrong-side artifacts, reposition road vehicles cleanly
      this.vehicles = this.vehicles.filter((v) => !v.inIntersectionId);
      for (const v of this.vehicles) {
        const g = this.geoms.get(v.currentRoadId);
        if (!g) continue;
        const pos = roadLaneToWorld(g, v.direction, v.laneIndex, v.s, v.latOffset);
        v.x = pos.x;
        v.z = pos.z;
        v.heading = pos.heading;
      }
    }

    if (colorModeChanged) {
      this.rerandomizeColors(network.colorMode);
    }

    // Clamp vehicles whose road lost lanes or shortened via splicing, and snap onto updated curve geometry
    this.vehicles = this.vehicles.filter((v) => this.geoms.has(v.currentRoadId));
    for (const v of this.vehicles) {
      if (v.inIntersectionId || v.isManual) continue;
      const g = this.geoms.get(v.currentRoadId);
      if (!g) continue;
      const maxLane = (v.direction === 'forward' ? g.road.lanesForward : g.road.lanesBackward) - 1;
      if (v.laneIndex > maxLane) v.laneIndex = Math.max(0, maxLane);
      if (
        handednessChanged ||
        (v.laneChangeActive &&
          ((v.laneChangeToLane !== undefined && v.laneChangeToLane > maxLane) ||
            (v.laneChangeFromLane !== undefined && v.laneChangeFromLane > maxLane)))
      ) {
        v.laneChangeActive = false;
        v.laneChangeFromLane = undefined;
        v.laneChangeToLane = undefined;
        v.laneChangeProgress = 0;
        v.laneChangeStartS = undefined;
        v.laneChangeLengthM = undefined;
        v.laneChangeFromLat = undefined;
        v.laneChangeToLat = undefined;
        v.laneChangeIntentTimer = 0;
        v.laneChangeTargetLane = undefined;
        v.latOffset = 0;
      }
      v.s = Math.max(0, Math.min(Math.max(0.5, g.usableLength - 0.5), v.s));
      const pos = roadLaneToWorld(g, v.direction, v.laneIndex, v.s, v.latOffset);
      v.x = pos.x;
      v.z = pos.z;
      v.heading = pos.heading;
    }
  }

  public rerandomizeColors(mode?: VehicleColorMode): void {
    const m = mode ?? this.network.colorMode;
    for (const v of this.vehicles) {
      if (v.customColor && m !== 'speed' && m !== 'class') continue;
      if (m === 'speed') {
        v.color = speedToHeatmapColor(v.speed * 3.6);
      } else {
        v.color = pickVehicleColor(v.classId, m, () => this.rng.next());
      }
    }
  }

  public reset(): void {
    this.vehicles = [];
    this.simTime = 0;
    this.completedVehicles = 0;
    this.nextVehicleId = 1;
    this.manualVehicleId = null;
    this.selectedVehicleId = null;
    this.spawnAccum.clear();
    this.awscLastPass.clear();
    this.awscQueueTurn.clear();
    this.approachPassLog.clear();
    this.totalDelaySamples = [];
    this.delayHistory = [];
    this.lastHistoryT = -5;
    this.lastCompletionTimes = [];
    this.rng = new Mulberry32(this.network.randomSeed || 42);
    this.pedestrians = [];
    this.animals = [];
    this.seedInitialTraffic();
    this.syncLifeEntities();
  }

  /**
   * Populate a light natural wave of traffic immediately on start so the viewport feels alive right away.
   */
  private seedInitialTraffic(): void {
    for (const geom of this.geoms.values()) {
      const { road, fromNode, toNode } = geom;
      if (fromNode.controlType === 'external' && road.volumeForward > 0 && road.lanesForward > 0) {
        const count = Math.min(4, Math.max(1, Math.round((road.volumeForward * this.network.demandMultiplier) / 340)));
        for (let i = 0; i < count; i++) {
          const lane = i % road.lanesForward;
          const s = geom.usableLength * (0.18 + (i / count) * 0.65);
          this.spawnVehicleOnRoad(geom, 'forward', lane, s, road.speedLimitKmh * 0.65 / 3.6);
        }
      }
      if (toNode.controlType === 'external' && road.volumeBackward > 0 && road.lanesBackward > 0) {
        const count = Math.min(4, Math.max(1, Math.round((road.volumeBackward * this.network.demandMultiplier) / 340)));
        for (let i = 0; i < count; i++) {
          const lane = i % road.lanesBackward;
          const s = geom.usableLength * (0.18 + (i / count) * 0.65);
          this.spawnVehicleOnRoad(geom, 'backward', lane, s, road.speedLimitKmh * 0.65 / 3.6);
        }
      }
    }
  }

  private pickVehicleClass(): VehicleClassId {
    let total = 0;
    for (const id of VEHICLE_CLASS_LIST) {
      total += Math.max(0, this.network.fleetMix[id] || 0);
    }
    if (total <= 0) return 'car';
    let r = this.rng.next() * total;
    for (const id of VEHICLE_CLASS_LIST) {
      const w = Math.max(0, this.network.fleetMix[id] || 0);
      if (r <= w) return id;
      r -= w;
    }
    return 'car';
  }

  private chooseTurnIntent(roadId: string, direction: 'forward' | 'backward'): TurnMovement {
    const geom = this.geoms.get(roadId);
    if (!geom) return 'T';
    const split = direction === 'forward' ? geom.road.turnSplitForward : geom.road.turnSplitBackward;
    const targetNode = direction === 'forward' ? geom.toNode : geom.fromNode;
    const available = this.getOutgoingOptions(targetNode, roadId, direction);
    if (available.length === 0) return 'T';

    const byTurn: Record<TurnMovement, boolean> = { L: false, T: false, R: false };
    for (const opt of available) byTurn[opt.turn] = true;

    const wL = byTurn.L ? Math.max(1, split.left) : 0;
    const wT = byTurn.T ? Math.max(1, split.through) : 0;
    const wR = byTurn.R ? Math.max(1, split.right) : 0;
    const total = wL + wT + wR;
    if (total <= 0) return available[0].turn;
    const r = this.rng.next() * total;
    if (r < wL) return 'L';
    if (r < wL + wT) return 'T';
    return 'R';
  }

  private getOutgoingOptions(
    node: IntersectionNode,
    inRoadId: string,
    inDirection: 'forward' | 'backward',
  ): { roadId: string; direction: 'forward' | 'backward'; turn: TurnMovement; outHeading: number }[] {
    const inGeom = this.geoms.get(inRoadId);
    if (!inGeom) return [];
    const inHeading =
      inDirection === 'forward'
        ? Math.atan2(-inGeom.endUz, -inGeom.endUx)
        : Math.atan2(-inGeom.startUz, -inGeom.startUx);

    const options: { roadId: string; direction: 'forward' | 'backward'; turn: TurnMovement; outHeading: number }[] = [];
    for (const g of this.geoms.values()) {
      if (g.road.id === inRoadId) continue;
      if (g.fromNode.id === node.id) {
        const outHeading = Math.atan2(g.startUz, g.startUx);
        options.push({
          roadId: g.road.id,
          direction: 'forward',
          turn: classifyTurn(inHeading, outHeading, this.network.handedness),
          outHeading,
        });
      } else if (g.toNode.id === node.id) {
        const outHeading = Math.atan2(g.endUz, g.endUx);
        options.push({
          roadId: g.road.id,
          direction: 'backward',
          turn: classifyTurn(inHeading, outHeading, this.network.handedness),
          outHeading,
        });
      }
    }
    return options;
  }

  private isLanePermittedForClass(
    geom: RoadGeometry,
    direction: 'forward' | 'backward',
    laneIndex: number,
    classId?: VehicleClassId,
  ): boolean {
    const cfgs = direction === 'forward' ? geom.road.laneConfigsForward : geom.road.laneConfigsBackward;
    const ctrl = cfgs?.[laneIndex]?.control ?? 'open';
    if (ctrl === 'closed') return false;
    if (!classId) return true;
    if (ctrl === 'bus_only') return classId === 'bus' || classId === 'emergency' || classId === 'taxi';
    if (ctrl === 'bike') return classId === 'bicycle' || classId === 'motorcycle';
    return true;
  }

  private getEligibleLanesForTurn(
    geom: RoadGeometry,
    direction: 'forward' | 'backward',
    turn: TurnMovement,
    classId?: VehicleClassId,
  ): number[] {
    const lanes = direction === 'forward' ? geom.road.lanesForward : geom.road.lanesBackward;
    const out: number[] = [];
    for (let l = 0; l < lanes; l++) {
      if (!this.isLanePermittedForClass(geom, direction, l, classId)) continue;
      const allowed = getLaneAllowedMovements(geom.road, direction, l, this.network.handedness);
      if (allowed.includes(turn)) out.push(l);
    }
    if (out.length > 0) return out;
    // Fallback ignoring class restriction (still respects closed lanes if any open)
    for (let l = 0; l < lanes; l++) {
      const cfgs = direction === 'forward' ? geom.road.laneConfigsForward : geom.road.laneConfigsBackward;
      if (cfgs?.[l]?.control === 'closed') continue;
      const allowed = getLaneAllowedMovements(geom.road, direction, l, this.network.handedness);
      if (allowed.includes(turn)) out.push(l);
    }
    return out;
  }

  private isLaneEligibleForTurn(
    geom: RoadGeometry,
    direction: 'forward' | 'backward',
    laneIndex: number,
    turn: TurnMovement,
    classId?: VehicleClassId,
  ): boolean {
    if (!this.isLanePermittedForClass(geom, direction, laneIndex, classId)) return false;
    const allowed = getLaneAllowedMovements(geom.road, direction, laneIndex, this.network.handedness);
    return allowed.includes(turn);
  }

  private pickInitialLaneForTurn(
    geom: RoadGeometry,
    direction: 'forward' | 'backward',
    turnIntent: TurnMovement,
    classId: VehicleClassId,
  ): number {
    const lanes = direction === 'forward' ? geom.road.lanesForward : geom.road.lanesBackward;
    const eligible = this.getEligibleLanesForTurn(geom, direction, turnIntent, classId);
    if (eligible.length > 0) {
      if ((classId === 'bicycle' || classId === 'bus') && eligible.includes(lanes - 1)) {
        return lanes - 1;
      }
      if (turnIntent === 'L') {
        return this.network.handedness === 'RHD' ? eligible[0] : eligible[eligible.length - 1];
      }
      if (turnIntent === 'R') {
        return this.network.handedness === 'RHD' ? eligible[eligible.length - 1] : eligible[0];
      }
      return eligible[Math.floor(this.rng.next() * eligible.length)];
    }
    if (classId === 'bicycle' || classId === 'bus') return lanes - 1;
    if (turnIntent === 'L') return this.network.handedness === 'RHD' ? 0 : lanes - 1;
    if (turnIntent === 'R') return this.network.handedness === 'RHD' ? lanes - 1 : 0;
    return Math.floor(this.rng.next() * lanes);
  }

  private spawnVehicleOnRoad(
    geom: RoadGeometry,
    direction: 'forward' | 'backward',
    preferredLane: number | null = null,
    initialS = 1.2,
    initialSpeed?: number,
  ): VehicleState | null {
    const lanes = direction === 'forward' ? geom.road.lanesForward : geom.road.lanesBackward;
    if (lanes <= 0) return null;
    const classId = this.pickVehicleClass();
    const spec = VEHICLE_CLASSES[classId];
    let turnIntent = this.chooseTurnIntent(geom.road.id, direction);

    let lane = preferredLane ?? this.pickInitialLaneForTurn(geom, direction, turnIntent, classId);
    lane = Math.max(0, Math.min(lanes - 1, lane));

    // If a specific lane was forced, align turnIntent with that lane's allowed arrows when possible
    if (preferredLane !== null) {
      const allowed = getLaneAllowedMovements(geom.road, direction, lane, this.network.handedness);
      if (!allowed.includes(turnIntent) && allowed.length > 0) {
        const targetNode = direction === 'forward' ? geom.toNode : geom.fromNode;
        const avail = this.getOutgoingOptions(targetNode, geom.road.id, direction);
        const match = avail.find((o) => allowed.includes(o.turn));
        if (match) turnIntent = match.turn;
      }
    }

    // Ensure clearance from existing vehicles at spawn point
    const minClear = spec.length + 3.5;
    for (const other of this.vehicles) {
      if (
        !other.inIntersectionId &&
        other.currentRoadId === geom.road.id &&
        other.direction === direction &&
        other.laneIndex === lane &&
        Math.abs(other.s - initialS) < (spec.length + other.length) * 0.5 + minClear
      ) {
        return null;
      }
    }

    const pos = roadLaneToWorld(geom, direction, lane, initialS);
    const variance = this.network.driverParams.speedVariance || 0.1;
    const speedFactor = Math.max(0.76, Math.min(1.24, 1 + (this.rng.next() - 0.5) * 2 * variance));
    const speed =
      initialSpeed !== undefined
        ? initialSpeed
        : Math.min(spec.maxSpeedKmh, geom.road.speedLimitKmh * speedFactor) / 3.6 * 0.85;

    const color =
      this.network.colorMode === 'speed'
        ? speedToHeatmapColor(speed * 3.6)
        : pickVehicleColor(classId, this.network.colorMode, () => this.rng.next());

    const dims = this.getScaledDims(classId, true);
    const v: VehicleState = {
      id: this.nextVehicleId++,
      classId,
      color,
      x: pos.x,
      z: pos.z,
      heading: pos.heading,
      speed,
      accel: 0,
      targetSpeedFactor: speedFactor,
      aggressiveness: 0.25 + this.rng.next() * 0.65,
      length: dims.length,
      width: dims.width,
      height: dims.height,
      currentRoadId: geom.road.id,
      direction,
      laneIndex: lane,
      s: initialS,
      targetOffsetLat: 0,
      latOffset: 0,
      inIntersectionId: null,
      intersectionProgress: 0,
      intersectionDuration: 10,
      nextRoadId: null,
      nextDirection: null,
      nextLaneIndex: 0,
      turnIntent,
      braking: false,
      stoppedTime: 0,
      totalDelay: 0,
      travelTime: 0,
      distanceTraveled: 0,
      enteredAt: this.simTime,
      signalFlash: turnIntent === 'L' ? 'left' : turnIntent === 'R' ? 'right' : 'none',
      isManual: false,
      spawnedAtNodeId: direction === 'forward' ? geom.fromNode.id : geom.toNode.id,
    };

    this.vehicles.push(v);
    return v;
  }

  public getNodeSignalState(node: IntersectionNode): {
    phaseIndex: number;
    phaseName: string;
    elapsed: number;
    remaining: number;
    state: 'green' | 'yellow' | 'red';
    cyclePos: number;
    cycleLength: number;
    statuses: SignalLightStatus[];
  } {
    const plan = node.signalPlan;
    if (!plan || plan.phases.length === 0) {
      return {
        phaseIndex: 0,
        phaseName: 'Free',
        elapsed: 0,
        remaining: 0,
        state: 'green',
        cyclePos: 0,
        cycleLength: 0,
        statuses: [],
      };
    }

    const totalCycle = Math.max(
      1,
      plan.phases.reduce((a, p) => a + p.green + p.yellow + p.allRed, 0),
    );
    let cyclePos = (this.simTime - (plan.offset || 0)) % totalCycle;
    if (cyclePos < 0) cyclePos += totalCycle;

    let acc = 0;
    let activeIdx = 0;
    let phaseElapsed = 0;
    let phaseState: 'green' | 'yellow' | 'red' = 'green';
    let remaining = 0;

    for (let i = 0; i < plan.phases.length; i++) {
      const p = plan.phases[i];
      const pTotal = p.green + p.yellow + p.allRed;
      if (cyclePos < acc + pTotal || i === plan.phases.length - 1) {
        activeIdx = i;
        phaseElapsed = cyclePos - acc;
        if (phaseElapsed < p.green) {
          phaseState = 'green';
          remaining = p.green - phaseElapsed;
        } else if (phaseElapsed < p.green + p.yellow) {
          phaseState = 'yellow';
          remaining = p.green + p.yellow - phaseElapsed;
        } else {
          phaseState = 'red';
          remaining = Math.max(0, pTotal - phaseElapsed);
        }
        break;
      }
      acc += pTotal;
    }

    const activePhase = plan.phases[activeIdx];
    const statuses: SignalLightStatus[] = [];

    for (const road of this.network.roads) {
      const isFwd = road.toNodeId === node.id;
      const isBwd = road.fromNodeId === node.id;
      if (!isFwd && !isBwd) continue;
      const direction: 'forward' | 'backward' = isFwd ? 'forward' : 'backward';

      const movements: (TurnMovement | 'ALL')[] = ['L', 'T', 'R'];
      for (const mv of movements) {
        const matchedKey = activePhase.greenKeys.find(
          (k) => k === `${road.id}:${mv}` || k === `${road.id}:ALL`,
        );
        const isAllowed = Boolean(matchedKey);
        const state: 'green' | 'yellow' | 'red' = isAllowed ? phaseState : 'red';
        let code: SignalCode = 'R';
        if (state === 'yellow') code = 'Y';
        else if (state === 'green') {
          code =
            (matchedKey && activePhase.signalCodes?.[matchedKey]) ||
            (mv === 'L' && matchedKey?.endsWith(':ALL') ? 'g' : 'G');
        }
        statuses.push({
          roadId: road.id,
          direction,
          nodeId: node.id,
          movement: mv,
          state,
          code,
          remainingSec: state === 'red' ? totalCycle - cyclePos : remaining,
          phaseName: activePhase.name,
        });
      }
    }

    return {
      phaseIndex: activeIdx,
      phaseName: activePhase.name,
      elapsed: phaseElapsed,
      remaining,
      state: phaseState,
      cyclePos,
      cycleLength: totalCycle,
      statuses,
    };
  }

  private getSignalForVehicle(
    node: IntersectionNode,
    roadId: string,
    turn: TurnMovement,
  ): { state: 'green' | 'yellow' | 'red'; code: SignalCode; remaining: number } {
    if (node.controlType !== 'signal' && node.controlType !== 'actuated') {
      return { state: 'green', code: 'G', remaining: 99 };
    }
    const info = this.getNodeSignalState(node);
    const match = info.statuses.find(
      (s) => s.roadId === roadId && (s.movement === turn || s.movement === 'ALL'),
    );
    return match
      ? { state: match.state, code: match.code ?? (match.state === 'green' ? 'G' : match.state === 'yellow' ? 'Y' : 'R'), remaining: match.remainingSec }
      : { state: 'red', code: 'R', remaining: info.remaining };
  }

  private isApproachingNode(v: VehicleState): IntersectionNode | null {
    const geom = this.geoms.get(v.currentRoadId);
    if (!geom) return null;
    return v.direction === 'forward' ? geom.toNode : geom.fromNode;
  }

  public spawnCustomVehicle(
    classId: VehicleClassId,
    color?: string,
    takeControl = false,
  ): VehicleState | null {
    const candidates = Array.from(this.geoms.values()).filter(
      (g) => g.fromNode.controlType === 'external' || g.toNode.controlType === 'external',
    );
    if (candidates.length === 0) return null;
    const geom = candidates[Math.floor(this.rng.next() * candidates.length)];
    const dir: 'forward' | 'backward' =
      geom.fromNode.controlType === 'external' ? 'forward' : 'backward';
    const spec = VEHICLE_CLASSES[classId];
    const lane = Math.min(
      (dir === 'forward' ? geom.road.lanesForward : geom.road.lanesBackward) - 1,
      0,
    );
    const pos = roadLaneToWorld(geom, dir, lane, 4);
    const chosenColor =
      color || pickVehicleColor(classId, this.network.colorMode, () => this.rng.next());
    const dims = this.getScaledDims(classId, false);
    const v: VehicleState = {
      id: this.nextVehicleId++,
      classId,
      color: chosenColor,
      customColor: color,
      x: pos.x,
      z: pos.z,
      heading: pos.heading,
      speed: 8,
      accel: 0,
      targetSpeedFactor: 1.0,
      aggressiveness: 0.65,
      length: dims.length,
      width: dims.width,
      height: dims.height,
      currentRoadId: geom.road.id,
      direction: dir,
      laneIndex: lane,
      s: 4,
      targetOffsetLat: 0,
      latOffset: 0,
      inIntersectionId: null,
      intersectionProgress: 0,
      intersectionDuration: 10,
      nextRoadId: null,
      nextDirection: null,
      nextLaneIndex: 0,
      turnIntent: 'T',
      braking: false,
      stoppedTime: 0,
      totalDelay: 0,
      travelTime: 0,
      distanceTraveled: 0,
      enteredAt: this.simTime,
      signalFlash: 'none',
      isManual: takeControl,
      spawnedAtNodeId: dir === 'forward' ? geom.fromNode.id : geom.toNode.id,
    };
    this.vehicles.push(v);
    this.selectedVehicleId = v.id;
    if (takeControl) {
      this.setManualVehicle(v.id);
    }
    return v;
  }

  public setManualVehicle(id: number | null): void {
    for (const v of this.vehicles) {
      v.isManual = v.id === id;
    }
    this.manualVehicleId = id;
    if (id !== null) this.selectedVehicleId = id;
  }

  public getPhaseInfo(): { phase: 'warmup' | 'analysis' | 'cooldown'; progress: number; slice: number; scale: number } {
    const cfg = this.network.simPhases;
    if (!cfg || !cfg.enabled) {
      return { phase: 'analysis', progress: Math.min(1, this.simTime / 3600), slice: 1, scale: 1.0 };
    }
    const wDur = Math.max(0, cfg.warmupSec);
    const aDur = Math.max(60, cfg.analysisSec);
    const cDur = Math.max(0, cfg.cooldownSec);
    const phf = Math.max(0.65, Math.min(1.0, this.network.peakHourFactor || 0.92));

    if (this.simTime < wDur) {
      return {
        phase: 'warmup',
        progress: wDur > 0 ? Math.max(0, this.simTime / wDur) : 1,
        slice: 0,
        scale: cfg.warmupFactor ?? 0.65,
      };
    }
    const aT = this.simTime - wDur;
    if (aT < aDur) {
      const idx = Math.min(3, Math.floor((aT / aDur) * 4));
      const sliceFactor = cfg.sliceFactors?.[idx] ?? 1.0;
      return {
        phase: 'analysis',
        progress: aT / aDur,
        slice: idx + 1,
        scale: sliceFactor / Math.max(0.85, phf),
      };
    }
    const cT = aT - aDur;
    return {
      phase: 'cooldown',
      progress: cDur > 0 ? Math.min(1, cT / cDur) : 1,
      slice: 0,
      scale: cT >= cDur ? 0.1 : (cfg.cooldownFactor ?? 0.45),
    };
  }

  public step(dt: number, manualInput?: ManualInput): void {
    const clampedDt = Math.min(0.1, Math.max(0.001, dt));
    this.simTime += clampedDt;

    // 1. Spawn new vehicles according to approach demand & Warm-up / Analysis / Cool-down phase
    const phaseInfo = this.getPhaseInfo();
    const mult = Math.max(0.05, (this.network.demandMultiplier || 1.0) * phaseInfo.scale);
    for (const geom of this.geoms.values()) {
      const allowFwd = geom.road.oneWay !== 'backward';
      const allowBwd = geom.road.oneWay !== 'forward';
      if (allowFwd && geom.fromNode.controlType === 'external' && geom.road.volumeForward > 0) {
        const key = `${geom.road.id}:fwd`;
        const ratePerSec = (geom.road.volumeForward * mult) / 3600;
        const acc = (this.spawnAccum.get(key) || 0) + ratePerSec * clampedDt;
        if (acc >= 1.0) {
          if (this.spawnVehicleOnRoad(geom, 'forward', null, 0.8)) {
            this.spawnAccum.set(key, acc - 1.0);
          } else {
            this.spawnAccum.set(key, Math.min(2.0, acc));
          }
        } else {
          this.spawnAccum.set(key, acc);
        }
      }
      if (allowBwd && geom.toNode.controlType === 'external' && geom.road.volumeBackward > 0) {
        const key = `${geom.road.id}:bwd`;
        const ratePerSec = (geom.road.volumeBackward * mult) / 3600;
        const acc = (this.spawnAccum.get(key) || 0) + ratePerSec * clampedDt;
        if (acc >= 1.0) {
          if (this.spawnVehicleOnRoad(geom, 'backward', null, 0.8)) {
            this.spawnAccum.set(key, acc - 1.0);
          } else {
            this.spawnAccum.set(key, Math.min(2.0, acc));
          }
        } else {
          this.spawnAccum.set(key, acc);
        }
      }
    }

    // Limit total vehicles for smooth frame rate
    const dp = this.network.driverParams;
    const vehiclesToRemove = new Set<number>();

    // Index road vehicles by (roadId, direction, laneIndex) for fast leader lookup
    // Vehicles mid-lane-change occupy BOTH fromLane and toLane so merges never overlap
    const laneBuckets = new Map<string, VehicleState[]>();
    const addToBucket = (bKey: string, veh: VehicleState) => {
      let arr = laneBuckets.get(bKey);
      if (!arr) {
        arr = [];
        laneBuckets.set(bKey, arr);
      }
      arr.push(veh);
    };
    for (const v of this.vehicles) {
      if (v.inIntersectionId || v.isManual) continue;
      addToBucket(`${v.currentRoadId}:${v.direction}:${v.laneIndex}`, v);
      if (v.laneChangeActive) {
        if (v.laneChangeFromLane !== undefined && v.laneChangeFromLane !== v.laneIndex) {
          addToBucket(`${v.currentRoadId}:${v.direction}:${v.laneChangeFromLane}`, v);
        }
        if (v.laneChangeToLane !== undefined && v.laneChangeToLane !== v.laneIndex) {
          addToBucket(`${v.currentRoadId}:${v.direction}:${v.laneChangeToLane}`, v);
        }
      }
    }
    for (const arr of laneBuckets.values()) {
      arr.sort((a, b) => a.s - b.s);
    }

    // Check emergency vehicles active (for yielding behavior)
    const activeEmergency = dp.emergencyYielding
      ? this.vehicles.filter((v) => v.classId === 'emergency')
      : [];

    // Precompute active bus stop bays per road so matching agents pull in, dwell, and merge out
    const activeBaySpansByRoad = new Map<string, RoadBusBaySpan[]>();
    const hasBusStops = (this.network.assets || []).some(
      (a) => a.type === 'bus_stop' && a.mergedWithRoad !== false && a.busStopActive !== false,
    );
    if (hasBusStops) {
      for (const g of this.geoms.values()) {
        const spans = getRoadBusBaySpans(g, this.network.assets).filter((sp) => sp.asset.busStopActive !== false);
        if (spans.length > 0) activeBaySpansByRoad.set(g.road.id, spans);
      }
    }

    // 2. Update every vehicle
    for (const v of this.vehicles) {
      v.travelTime += clampedDt;

      // Custom Manual Drive Control (WASD / Arrow keys)
      if (v.isManual) {
        this.stepManualVehicle(v, clampedDt, manualInput);
        continue;
      }

      const spec = VEHICLE_CLASSES[v.classId];
      const geom = this.geoms.get(v.currentRoadId);
      if (!geom) {
        vehiclesToRemove.add(v.id);
        continue;
      }

      const laneCfgs = v.direction === 'forward' ? geom.road.laneConfigsForward : geom.road.laneConfigsBackward;
      const laneSpeedCap = laneCfgs?.[v.laneIndex]?.speedLimitKmh ?? geom.road.speedLimitKmh;
      const roadMaxMs =
        Math.min(
          v.customMaxSpeedKmh ?? spec.maxSpeedKmh,
          laneSpeedCap * v.targetSpeedFactor,
        ) / 3.6;

      // Inside intersection curve
      if (v.inIntersectionId && v.curveP0 && v.curveP1 && v.curveP2 && v.curveP3) {
        const turnSpeedCap = v.turnIntent === 'T' ? roadMaxMs : Math.min(roadMaxMs, v.classId === 'truck_semi' ? 7.5 : 9.2);
        // Simple collision check inside intersection against other intersection vehicles ahead
        let targetSpeed = turnSpeedCap;
        for (const other of this.vehicles) {
          if (other.id === v.id || !other.inIntersectionId) continue;
          const dist = Math.hypot(other.x - v.x, other.z - v.z);
          if (dist < (v.length + other.length) * 0.5 + 3.2) {
            const dx = other.x - v.x;
            const dz = other.z - v.z;
            const dot = dx * Math.cos(v.heading) + dz * Math.sin(v.heading);
            if (dot > 0.5) {
              targetSpeed = Math.min(targetSpeed, Math.max(0.5, other.speed * 0.55));
            }
          }
        }
        const diff = targetSpeed - v.speed;
        const maxA = spec.maxAccel * dp.accelScale;
        const maxD = spec.comfortDecel * dp.decelScale * 1.4;
        v.accel = Math.max(-maxD, Math.min(maxA, diff * 1.8));
        v.speed = Math.max(0.2, v.speed + v.accel * clampedDt);
        v.braking = v.accel < -0.7;

        const dDist = v.speed * clampedDt;
        v.distanceTraveled += dDist;
        v.intersectionProgress += dDist / Math.max(2, v.intersectionDuration);

        if (v.intersectionProgress >= 1.0) {
          // Exit intersection onto next road
          if (v.nextRoadId && v.nextDirection) {
            const nextGeom = this.geoms.get(v.nextRoadId);
            if (!nextGeom) {
              vehiclesToRemove.add(v.id);
              continue;
            }
            v.currentRoadId = v.nextRoadId;
            v.direction = v.nextDirection;
            v.laneIndex = Math.max(
              0,
              Math.min(
                (v.nextDirection === 'forward' ? nextGeom.road.lanesForward : nextGeom.road.lanesBackward) - 1,
                v.nextLaneIndex,
              ),
            );
            v.s = 0.5;
            v.inIntersectionId = null;
            v.intersectionProgress = 0;
            v.laneChangeActive = false;
            v.laneChangeFromLane = undefined;
            v.laneChangeToLane = undefined;
            v.laneChangeProgress = 0;
            v.laneChangeStartS = undefined;
            v.laneChangeLengthM = undefined;
            v.laneChangeFromLat = undefined;
            v.laneChangeToLat = undefined;
            v.laneChangeIntentTimer = 0;
            v.laneChangeTargetLane = undefined;
            v.latOffset = 0;
            v.laneChangeCooldown = 0.7;
            v.busStopAssetId = undefined;
            v.busStopPhase = undefined;
            v.busStopDwellTimer = 0;
            v.visitedBusStopIds = undefined;
            v.turnIntent = this.chooseTurnIntent(v.currentRoadId, v.direction);
            // If current entry lane doesn't match turnIntent arrows, plan a gentle merge shortly after entry
            v.signalFlash = v.turnIntent === 'L' ? 'left' : v.turnIntent === 'R' ? 'right' : 'none';
            const p = roadLaneToWorld(nextGeom, v.direction, v.laneIndex, v.s);
            v.x = p.x;
            v.z = p.z;
            v.heading = p.heading;
          } else {
            vehiclesToRemove.add(v.id);
          }
        } else {
          const p = evalCubicBezier(v.curveP0, v.curveP1, v.curveP2, v.curveP3, v.intersectionProgress);
          v.x = p.x;
          v.z = p.z;
          v.heading = p.heading;
        }
        continue;
      }

      // On road segment — find leader in same lane (skip vehicles pulled off & dwelling in a bus bay)
      const bKey = `${v.currentRoadId}:${v.direction}:${v.laneIndex}`;
      const bucket = laneBuckets.get(bKey) || [];
      const myIdx = bucket.indexOf(v);
      let leaderGap = 9999;
      let leaderSpeed = roadMaxMs;
      if (myIdx >= 0 && myIdx < bucket.length - 1) {
        for (let k = myIdx + 1; k < bucket.length; k++) {
          const leader = bucket[k];
          if (leader.busStopPhase === 'dwelling' && v.busStopAssetId !== leader.busStopAssetId) {
            continue;
          }
          leaderGap = Math.max(0.1, leader.s - v.s - (leader.length + v.length) * 0.5);
          leaderSpeed = leader.speed;
          break;
        }
      }

      // Optional emergency yield slowing if emergency vehicle is behind close
      let desiredV = roadMaxMs;
      if (v.classId !== 'emergency' && activeEmergency.length > 0) {
        for (const em of activeEmergency) {
          if (em.currentRoadId === v.currentRoadId && em.direction === v.direction && em.s < v.s && v.s - em.s < 28) {
            desiredV = Math.min(desiredV, roadMaxMs * 0.45);
          }
        }
      }

      // Check active bus bay routing for this vehicle class & direction
      const roadBays = activeBaySpansByRoad.get(geom.road.id);
      const getBayBoundsS = (sp: RoadBusBaySpan) => {
        if (v.direction === 'forward') {
          const sStart = Math.max(0.5, sp.dStart - geom.trimFrom);
          const sEnd = Math.min(geom.usableLength - 0.5, sp.dEnd - geom.trimFrom);
          const sStop = Math.max(
            sStart + 2,
            Math.min(sEnd - 2, sp.dFullEnd - geom.trimFrom - Math.min(2.2, (sp.dFullEnd - sp.dFullStart) * 0.25)),
          );
          return { sStart, sStop, sEnd };
        }
        const sStart = Math.max(0.5, geom.length - geom.trimTo - sp.dEnd);
        const sEnd = Math.min(geom.usableLength - 0.5, geom.length - geom.trimTo - sp.dStart);
        const sStop = Math.max(
          sStart + 2,
          Math.min(sEnd - 2, geom.length - geom.trimTo - sp.dFullStart - Math.min(2.2, (sp.dFullEnd - sp.dFullStart) * 0.25)),
        );
        return { sStart, sStop, sEnd };
      };
      let targetBay: RoadBusBaySpan | undefined;
      if (roadBays && roadBays.length > 0) {
        if (v.busStopAssetId) {
          targetBay = roadBays.find((sp) => sp.assetId === v.busStopAssetId);
          if (!targetBay) {
            v.busStopAssetId = undefined;
            v.busStopPhase = undefined;
            v.busStopDwellTimer = 0;
          }
        }
        if (!targetBay) {
          let bestS = Infinity;
          for (const sp of roadBays) {
            if (sp.direction !== v.direction) continue;
            if (v.visitedBusStopIds?.includes(sp.assetId)) continue;
            const served = sp.asset.servedClasses && sp.asset.servedClasses.length > 0 ? sp.asset.servedClasses : ['bus'];
            if (!served.includes(v.classId)) continue;
            const { sStop, sEnd } = getBayBoundsS(sp);
            if (sEnd <= Math.max(0.5, sStop - 40)) continue;
            if (v.s < sStop + 1.5 && sStop < bestS) {
              bestS = sStop;
              targetBay = sp;
            }
          }
          if (targetBay) {
            v.busStopAssetId = targetBay.assetId;
            v.busStopPhase = 'approaching';
          }
        }
      }
      let bayTargetLatOffset: number | null = null;
      let baySignalOverride: 'none' | 'left' | 'right' | null = null;
      let bayMustStop = false;
      const lanesCountNow = v.direction === 'forward' ? geom.road.lanesForward : geom.road.lanesBackward;
      const outerLaneIdx = Math.max(0, lanesCountNow - 1);
      if (targetBay) {
        const { sStart, sStop, sEnd } = getBayBoundsS(targetBay);
        const curD = v.direction === 'forward' ? geom.trimFrom + v.s : geom.length - geom.trimTo - v.s;
        const extraAtD = getBusBayExtraAt(roadBays!, targetBay.side, curD);
        const outerEdge = getRoadOuterEdgeDistance(geom, targetBay.side);
        const outerLaneLatAbs = Math.abs(getLaneLateralOffset(geom, v.direction, outerLaneIdx, 0));
        const maxShift = Math.max(
          0.6,
          outerEdge + Math.min(targetBay.extraWidth * 0.62, Math.max(0.5, targetBay.extraWidth - v.width * 0.5)) - outerLaneLatAbs,
        );
        const taperFrac = Math.max(0, Math.min(1, extraAtD / Math.max(0.5, targetBay.extraWidth)));
        const rightSign = v.direction === 'forward' ? 1 : -1;
        const towardBaySignal: 'left' | 'right' = targetBay.side * rightSign > 0 ? 'right' : 'left';
        const towardRoadSignal: 'left' | 'right' = targetBay.side * rightSign > 0 ? 'left' : 'right';

        if (v.busStopPhase === 'approaching') {
          if (v.s >= sStart - 22 && v.s <= sStop + 1.5) {
            baySignalOverride = towardBaySignal;
            desiredV = Math.min(desiredV, v.s >= sStart ? 6.0 : 9.5);
          }
          if (v.laneIndex === outerLaneIdx && v.s >= sStart && v.s <= sStop + 1.0) {
            bayTargetLatOffset = targetBay.side * maxShift * Math.max(taperFrac, Math.min(1, (v.s - sStart) / Math.max(4, sStop - sStart)));
          }
          const distToBayStop = Math.max(0, sStop - v.s);
          if (v.laneIndex === outerLaneIdx && distToBayStop < 20) {
            bayMustStop = true;
            if (distToBayStop < leaderGap) {
              leaderGap = Math.max(0.05, distToBayStop);
              leaderSpeed = 0;
            }
          }
          if (v.laneIndex === outerLaneIdx && v.s >= sStop - 1.4 && v.speed < 1.1) {
            v.busStopPhase = 'dwelling';
            v.busStopDwellTimer = Math.max(1, targetBay.asset.busStopDwellSec ?? 6);
            bayTargetLatOffset = targetBay.side * maxShift;
            v.speed = 0;
            v.accel = 0;
            v.braking = true;
          } else if (v.s > sEnd + 1) {
            // Missed the bay (e.g. blocked in inner lane), mark visited and move on
            v.visitedBusStopIds = [...(v.visitedBusStopIds || []), targetBay.assetId];
            v.busStopAssetId = undefined;
            v.busStopPhase = undefined;
            targetBay = undefined;
          }
        } else if (v.busStopPhase === 'dwelling') {
          v.busStopDwellTimer = Math.max(0, (v.busStopDwellTimer ?? 0) - clampedDt);
          v.latOffset = targetBay.side * maxShift;
          v.stoppedTime += clampedDt;
          if (v.busStopDwellTimer <= 0) {
            v.busStopPhase = 'exiting';
            v.visitedBusStopIds = [...(v.visitedBusStopIds || []), targetBay.assetId];
            baySignalOverride = towardRoadSignal;
            desiredV = Math.min(desiredV, 8.0);
            bayTargetLatOffset = targetBay.side * maxShift * taperFrac;
          } else {
            v.speed = 0;
            v.accel = 0;
            v.braking = true;
            v.signalFlash = v.busStopDwellTimer < 1.5 ? towardRoadSignal : towardBaySignal;
            const pos = roadLaneToWorld(geom, v.direction, v.laneIndex, v.s, v.latOffset);
            v.x = pos.x;
            v.z = pos.z;
            v.heading = pos.heading;
            continue;
          }
        } else if (v.busStopPhase === 'exiting') {
          baySignalOverride = towardRoadSignal;
          desiredV = Math.min(desiredV, 8.0);
          bayTargetLatOffset = targetBay.side * maxShift * taperFrac;
          if (v.s >= sEnd + 1.0) {
            v.busStopAssetId = undefined;
            v.busStopPhase = undefined;
            v.busStopDwellTimer = 0;
            bayTargetLatOffset = 0;
            targetBay = undefined;
          }
        }
      }

      // Distance to stop bar at end of road segment (honors draggable stopLineOffsetFrom/To!)
      const stopSetback =
        v.direction === 'forward'
          ? Math.max(0, geom.road.stopLineOffsetTo ?? 0)
          : Math.max(0, geom.road.stopLineOffsetFrom ?? 0);
      const stopBarPos = Math.max(2, geom.usableLength - stopSetback);
      const distToStop = Math.max(0, stopBarPos - v.s - v.length * 0.48);
      const nextNode = this.isApproachingNode(v);
      const laneCfg = laneCfgs?.[v.laneIndex];
      const laneControl = laneCfg?.control ?? 'open';
      const laneSigOverride = laneCfg?.signalCode && laneCfg.signalCode !== 'auto' ? laneCfg.signalCode : null;
      let mustStopAtBar = false;

      if (nextNode && nextNode.controlType !== 'external') {
        if (laneSigOverride === 'R') {
          mustStopAtBar = true;
        } else if (laneSigOverride === 'Y') {
          const stopDist = (v.speed * v.speed) / (2 * spec.comfortDecel * 1.15);
          if (distToStop > stopDist * 0.6 && distToStop > 2.2) mustStopAtBar = true;
        } else if (laneSigOverride === 'g') {
          // Restricted/filtered green: yield to conflicting vehicles in the box
          if (distToStop < 9.5) {
            const conflicting = this.vehicles.some(
              (o) =>
                o.id !== v.id &&
                o.inIntersectionId === nextNode.id &&
                Math.hypot(o.x - nextNode.x, o.z - nextNode.z) < 12,
            );
            if (conflicting) mustStopAtBar = true;
            else desiredV = Math.min(desiredV, 8.5);
          }
        } else if (laneControl === 'stop') {
          if (distToStop < 8.5) {
            const someoneInside = this.vehicles.some((o) => o.inIntersectionId === nextNode.id);
            if (someoneInside || (v.speed > 1.8 && distToStop > 2.0)) mustStopAtBar = true;
          }
        } else if (laneControl === 'yield') {
          if (distToStop < 9.5) {
            const conflict = this.vehicles.some(
              (o) => o.id !== v.id && o.inIntersectionId === nextNode.id,
            );
            if (conflict) mustStopAtBar = true;
          }
                } else if (nextNode.controlType === 'signal' || nextNode.controlType === 'actuated') {
          const isPermissiveTurn =
            (this.network.handedness === 'LHD' && v.turnIntent === 'L') ||
            (this.network.handedness === 'RHD' && v.turnIntent === 'R');
          let sig = this.getSignalForVehicle(nextNode, geom.road.id, v.turnIntent);
          if (sig.state === 'red' && isPermissiveTurn) {
            const throughSig = this.getSignalForVehicle(nextNode, geom.road.id, 'T');
            if (throughSig.state === 'green') {
              sig = { state: 'green', code: 'g', remaining: throughSig.remaining };
            }
          }
          if (sig.code === 'R' || sig.state === 'red') {
            mustStopAtBar = true;
          } else if (sig.code === 'Y' || sig.state === 'yellow') {
            const stopDist = (v.speed * v.speed) / (2 * spec.comfortDecel * 1.15);
            if (distToStop > stopDist * 0.72 || dp.yellowStopCompliance > 0.8) {
              if (distToStop > 3.0) mustStopAtBar = true;
            }
          } else if (sig.code === 'g' && distToStop < 9.5) {
            const critGapSec = nextNode.gapAcceptance?.criticalGapLeftSec ?? 4.1;
            const conflictDist = Math.max(14, critGapSec * 7.5);
            const conflict = this.vehicles.some(
              (o) =>
                o.id !== v.id &&
                (o.inIntersectionId === nextNode.id ||
                  (o.currentRoadId !== geom.road.id &&
                    Math.hypot(o.x - nextNode.x, o.z - nextNode.z) < conflictDist &&
                    o.speed > 1.5)),
            );
            if (conflict) mustStopAtBar = true;
            else desiredV = Math.min(desiredV, 8.5);
          }
        } else if (nextNode.controlType === 'roundabout') {
          // Yield to circulating vehicles inside roundabout near this entry
          if (distToStop < 11) {
            const conflicting = this.vehicles.some(
              (o) =>
                o.id !== v.id &&
                o.inIntersectionId === nextNode.id &&
                Math.hypot(o.x - v.x, o.z - v.z) < 16.5,
            );
            if (conflicting) mustStopAtBar = true;
          }
        } else if (nextNode.controlType === 'awsc') {
          const explicitPri = nextNode.legPriorities?.[geom.road.id];
          if (explicitPri === 'free' || explicitPri === 'major') {
            // Free/major override skips mandatory stop
          } else if (distToStop < 8.5) {
            const lastPass = this.awscLastPass.get(nextNode.id) ?? -10;
            const someoneInside = this.vehicles.some((o) => o.inIntersectionId === nextNode.id);
            if (someoneInside || this.simTime - lastPass < 1.65) {
              mustStopAtBar = true;
            } else if (explicitPri !== 'yield' && v.speed > 2.2 && distToStop > 2.5) {
              mustStopAtBar = true;
            } else {
              this.awscQueueTurn.set(nextNode.id, v.id);
            }
          }
        } else if (nextNode.controlType === 'twsc' || nextNode.controlType === 'yield') {
          const explicitPri = nextNode.legPriorities?.[geom.road.id];
          const isMajor =
            explicitPri === 'major' ||
            explicitPri === 'free' ||
            (!explicitPri &&
              (nextNode.majorRoadId === geom.road.id ||
                (!nextNode.majorRoadId &&
                  (v.direction === 'forward' ? geom.road.lanesForward : geom.road.lanesBackward) >= 2)));
          const mustFullStop =
            explicitPri === 'stop' || (!explicitPri && nextNode.controlType === 'twsc');
          if (!isMajor && distToStop < 10) {
            const conflict = this.vehicles.some(
              (o) =>
                o.id !== v.id &&
                (o.inIntersectionId === nextNode.id ||
                  Math.hypot(o.x - nextNode.x, o.z - nextNode.z) < 26) &&
                o.speed > 2.0,
            );
            if (conflict || (mustFullStop && v.speed > 2.0 && distToStop > 2.2)) {
              mustStopAtBar = true;
            }
          }
        }
      }

      if (mustStopAtBar && distToStop < leaderGap) {
        leaderGap = Math.max(0.05, distToStop);
        leaderSpeed = 0;
      }

      // Advance cooperative speed modulation when searching for a mandatory lane-change gap
      const lanesCountPre = v.direction === 'forward' ? geom.road.lanesForward : geom.road.lanesBackward;
      const canTurnHerePre =
        !nextNode ||
        nextNode.controlType === 'external' ||
        this.isLaneEligibleForTurn(geom, v.direction, v.laneIndex, v.turnIntent, v.classId);
      if (!v.laneChangeActive && !canTurnHerePre && !targetBay && lanesCountPre > 1 && distToStop > 4) {
        const eligiblePre = this.getEligibleLanesForTurn(geom, v.direction, v.turnIntent, v.classId);
        if (eligiblePre.length > 0) {
          let lanesNeeded = Math.abs(eligiblePre[0] - v.laneIndex);
          for (const el of eligiblePre) lanesNeeded = Math.min(lanesNeeded, Math.abs(el - v.laneIndex));
          const mergeHorizon = Math.max(48, lanesNeeded * 36 + v.speed * 3.0);
          if (distToStop < mergeHorizon) {
            // Gently moderate speed so we can smoothly slot into an opening instead of charging to the stop bar
            const urgencyFrac = Math.max(0, Math.min(1, 1 - distToStop / Math.max(12, mergeHorizon)));
            const coopCap = Math.max(4.5, desiredV * (1 - 0.38 * urgencyFrac));
            desiredV = Math.min(desiredV, coopCap);
          }
        }
      }

      // Intelligent Driver Model (IDM)
      const aMax = spec.maxAccel * dp.accelScale;
      const bComf = spec.comfortDecel * dp.decelScale;
      const T = v.customHeadway ?? dp.timeHeadway;
      const s0 = dp.minGap;
      const deltaV = v.speed - leaderSpeed;
      const sStar =
        s0 +
        Math.max(
          0,
          v.speed * T + (v.speed * deltaV) / (2 * Math.sqrt(Math.max(0.1, aMax * bComf))),
        );
      const freeTerm = 1 - Math.pow(v.speed / Math.max(1, desiredV), 4);
      const intTerm = leaderGap < 900 ? Math.pow(sStar / Math.max(0.25, leaderGap), 2) : 0;
      let accel = aMax * (freeTerm - intTerm);
      accel = Math.max(-bComf * 2.5, Math.min(aMax, accel));

      v.accel = accel;
      v.speed = Math.max(0, v.speed + accel * clampedDt);
      v.braking = accel < -0.6 || (v.speed < 0.8 && (mustStopAtBar || bayMustStop));

      const dS = v.speed * clampedDt;
      v.s += dS;
      v.distanceTraveled += dS;

      // Delay accounting
      const freeFlowDt = dS / Math.max(1, desiredV);
      if (clampedDt > freeFlowDt) {
        v.totalDelay += clampedDt - freeFlowDt;
      }
      if (v.speed < 0.6) {
        v.stoppedTime += clampedDt;
      }

      // Lane-change cooldown tick
      if (v.laneChangeCooldown && v.laneChangeCooldown > 0) {
        v.laneChangeCooldown = Math.max(0, v.laneChangeCooldown - clampedDt);
      }

      const lanesCount = v.direction === 'forward' ? geom.road.lanesForward : geom.road.lanesBackward;
      const rightSign = v.direction === 'forward' ? 1 : -1;

      // Kinematic target-lane safety check (current gap + relative-speed closing buffer)
      const evaluateTargetLane = (tl: number, urgent: boolean): { safe: boolean; leadGap: number; leadSpeed: number } => {
        if (tl < 0 || tl >= lanesCount || tl === v.laneIndex) {
          return { safe: false, leadGap: 0, leadSpeed: 0 };
        }
        const adj = laneBuckets.get(`${v.currentRoadId}:${v.direction}:${tl}`) || [];
        const baseFront = (urgent ? 3.2 : 6.0) + Math.min(6.0, v.speed * (urgent ? 0.32 : 0.65));
        const baseRear = (urgent ? 2.8 : 5.5) + Math.min(5.0, v.speed * (urgent ? 0.25 : 0.55));
        const politeness = dp.laneChangePoliteness ?? 0.45;
        let bestLeadGap = 999;
        let bestLeadSpeed = desiredV;

        for (const o of adj) {
          if (o.id === v.id) continue;
          const ds = o.s - v.s;
          const halfSum = (o.length + v.length) * 0.5;
          if (ds >= 0) {
            const frontGap = ds - halfSum;
            const closingFront = Math.max(0, v.speed - o.speed);
            const reqFront = baseFront + closingFront * (urgent ? 0.9 : 1.75);
            if (frontGap < reqFront) return { safe: false, leadGap: 0, leadSpeed: 0 };
            if (frontGap < bestLeadGap) {
              bestLeadGap = frontGap;
              bestLeadSpeed = o.speed;
            }
          } else {
            const rearGap = -ds - halfSum;
            const closingRear = Math.max(0, o.speed - v.speed);
            // Honor politeness: never cut off fast-approaching traffic in the adjacent lane
            const rearTtc = urgent ? 1.0 : 1.65 + politeness * 1.1;
            const reqRear = baseRear + closingRear * rearTtc;
            if (rearGap < reqRear) return { safe: false, leadGap: 0, leadSpeed: 0 };
          }
        }
        return { safe: true, leadGap: bestLeadGap, leadSpeed: bestLeadSpeed };
      };

      const isTargetLaneSafe = (tl: number, urgent: boolean): boolean => evaluateTargetLane(tl, urgent).safe;

      // Start an arc-length parameterized quintic S-curve lane change (never slides in place!)
      const startGradualLaneChange = (toLane: number, urgent: boolean) => {
        const fromLat = getLaneLateralOffset(geom, v.direction, v.laneIndex, v.latOffset);
        const toLat = getLaneLateralOffset(geom, v.direction, toLane, 0);
        const deltaAbs = Math.abs(toLat - fromLat);
        if (deltaAbs < 0.08) {
          v.laneIndex = toLane;
          v.latOffset = 0;
          return;
        }
        const heavyMult = spec.isHeavy ? 1.32 : v.length > 6 ? 1.15 : 1.0;
        const speedRef = Math.max(6.5, v.speed);
        const baseLen = speedRef * (urgent ? 2.15 : 2.95) * heavyMult;
        // Enforce minimum geometry ratio so peak steering yaw stays realistic (<= ~15-17 deg)
        const minGeomLen = Math.max(urgent ? 14 : 19, deltaAbs * (urgent ? 4.8 : 6.2));
        const maxRemain = Math.max(minGeomLen * 0.72, Math.max(12, distToStop - 3.5));
        const lengthM = Math.max(
          Math.min(minGeomLen, maxRemain),
          Math.min(58 * heavyMult, baseLen, maxRemain),
        );
        v.laneChangeActive = true;
        v.laneChangeFromLane = v.laneIndex;
        v.laneChangeToLane = toLane;
        v.laneChangeStartS = v.s;
        v.laneChangeLengthM = Math.max(10, lengthM);
        v.laneChangeFromLat = fromLat;
        v.laneChangeToLat = toLat;
        v.laneChangeProgress = 0;
        v.laneChangeIntentTimer = 0;
        v.laneChangeTargetLane = undefined;
        v.laneChangeDuration = v.laneChangeLengthM / Math.max(4, v.speed);
      };

      // Priority 1: Mandatory advance lane change if current lane does NOT permit v.turnIntent
      const canTurnHere = canTurnHerePre;

      let laneChangeYawTilt = 0;
      let laneChangeSignal: 'none' | 'left' | 'right' | null = null;

      // Priority 0: Move into kerbside lane WELL in advance when approaching an assigned bus bay
      if (
        !v.laneChangeActive &&
        targetBay &&
        v.busStopPhase === 'approaching' &&
        v.laneIndex !== outerLaneIdx &&
        lanesCount > 1 &&
        v.s > 1.5
      ) {
        const { sStart } = getBayBoundsS(targetBay);
        const lanesToKerb = Math.abs(outerLaneIdx - v.laneIndex);
        const busHorizon = Math.max(58, lanesToKerb * 36 + v.speed * 4.2);
        if (v.s >= sStart - busHorizon) {
          const stepLane = v.laneIndex + Math.sign(outerLaneIdx - v.laneIndex);
          const fromL = getLaneLateralOffset(geom, v.direction, v.laneIndex, 0);
          const toL = getLaneLateralOffset(geom, v.direction, stepLane, 0);
          laneChangeSignal = (toL - fromL) * rightSign < 0 ? 'left' : 'right';
          const urgent = v.s >= sStart - 22;
          if (v.speed > 0.6 && (v.laneChangeCooldown ?? 0) <= 0 && isTargetLaneSafe(stepLane, urgent)) {
            startGradualLaneChange(stepLane, urgent);
          }
        }
      }

      // Mandatory advance turn-lane alignment (starts as soon as inside generous horizon, with pre-blink)
      if (!v.laneChangeActive && !canTurnHere && !targetBay && lanesCount > 1 && v.s > 1.0 && distToStop > 4.0) {
        const eligible = this.getEligibleLanesForTurn(geom, v.direction, v.turnIntent, v.classId);
        if (eligible.length > 0) {
          let nearest = eligible[0];
          let bestDist = Math.abs(nearest - v.laneIndex);
          for (const el of eligible) {
            const d = Math.abs(el - v.laneIndex);
            if (d < bestDist) {
              bestDist = d;
              nearest = el;
            }
          }
          const stepLane = v.laneIndex + Math.sign(nearest - v.laneIndex);
          const lanesNeeded = Math.abs(nearest - v.laneIndex);
          const urgent = distToStop < Math.max(24, lanesNeeded * 20);
          const fromL = getLaneLateralOffset(geom, v.direction, v.laneIndex, 0);
          const toL = getLaneLateralOffset(geom, v.direction, stepLane, 0);
          laneChangeSignal = (toL - fromL) * rightSign < 0 ? 'left' : 'right';

          if (v.speed > 0.6 && (v.laneChangeCooldown ?? 0) <= 0 && isTargetLaneSafe(stepLane, urgent)) {
            // Brief anticipation blinker before steering (skipped when urgent near stop bar)
            if (!urgent && (v.laneChangeTargetLane !== stepLane || (v.laneChangeIntentTimer ?? 0) < 0.4)) {
              v.laneChangeTargetLane = stepLane;
              v.laneChangeIntentTimer = (v.laneChangeIntentTimer ?? 0) + clampedDt;
            } else {
              startGradualLaneChange(stepLane, urgent);
            }
          } else if (distToStop < 11 && v.speed < 1.8) {
            // Last resort if trapped right at the stop bar with zero gap: adopt an allowed arrow movement
            const allowedHere = getLaneAllowedMovements(geom.road, v.direction, v.laneIndex, this.network.handedness);
            const avail = this.getOutgoingOptions(nextNode!, geom.road.id, v.direction);
            const validOpt = avail.find((o) => allowedHere.includes(o.turn));
            if (validOpt) {
              v.turnIntent = validOpt.turn;
            }
          }
        }
      }

      // Priority 2: Discretionary overtaking lane change (MOBIL-style gain check + turn compatibility + pre-blink!)
      if (
        !v.laneChangeActive &&
        canTurnHere &&
        !targetBay &&
        (v.laneChangeCooldown ?? 0) <= 0 &&
        !mustStopAtBar &&
        leaderGap < Math.max(20, v.speed * 1.9) &&
        leaderSpeed < desiredV * 0.78 &&
        distToStop > Math.max(42, v.speed * 3.4) &&
        v.s > 6 &&
        v.speed > 2.8 &&
        lanesCount > 1
      ) {
        const tryLanes = [v.laneIndex - 1, v.laneIndex + 1].filter((l) => l >= 0 && l < lanesCount);
        let bestLane = -1;
        let bestGain = 0;
        for (const tl of tryLanes) {
          if (
            nextNode &&
            nextNode.controlType !== 'external' &&
            !this.isLaneEligibleForTurn(geom, v.direction, tl, v.turnIntent, v.classId)
          ) {
            continue;
          }
          const check = evaluateTargetLane(tl, false);
          if (!check.safe) continue;
          // Require meaningful speed or headway gain so drivers don't weave unnecessarily
          const gapGain = Math.min(45, check.leadGap) - Math.min(45, leaderGap);
          const speedGain = check.leadSpeed - leaderSpeed;
          const score = gapGain * 0.45 + speedGain * 2.2;
          if (score > 6.5 && score > bestGain) {
            bestGain = score;
            bestLane = tl;
          }
        }
        if (bestLane >= 0) {
          const fromL = getLaneLateralOffset(geom, v.direction, v.laneIndex, 0);
          const toL = getLaneLateralOffset(geom, v.direction, bestLane, 0);
          laneChangeSignal = (toL - fromL) * rightSign < 0 ? 'left' : 'right';
          if (v.laneChangeTargetLane !== bestLane || (v.laneChangeIntentTimer ?? 0) < 0.55) {
            v.laneChangeTargetLane = bestLane;
            v.laneChangeIntentTimer = (v.laneChangeIntentTimer ?? 0) + clampedDt;
          } else {
            startGradualLaneChange(bestLane, false);
          }
        } else if (v.laneChangeTargetLane !== undefined && canTurnHere) {
          v.laneChangeTargetLane = undefined;
          v.laneChangeIntentTimer = 0;
        }
      }

      // Advance active gradual arc-length quintic S-curve lane change (ZERO sideways sliding when stopped!)
      if (
        v.laneChangeActive &&
        v.laneChangeFromLane !== undefined &&
        v.laneChangeToLane !== undefined
      ) {
        const startS = v.laneChangeStartS ?? v.s;
        const lengthM = Math.max(10, v.laneChangeLengthM ?? 28);
        const fromLat =
          v.laneChangeFromLat ?? getLaneLateralOffset(geom, v.direction, v.laneChangeFromLane, 0);
        const toLat =
          v.laneChangeToLat ?? getLaneLateralOffset(geom, v.direction, v.laneChangeToLane, 0);

        // Progress strictly follows longitudinal distance s — if vehicle stops, lateral motion pauses naturally
        const u = Math.max(0, Math.min(1, (v.s - startS) / lengthM));
        v.laneChangeProgress = u;

        // Quintic smoothstep: zero lateral velocity AND zero lateral acceleration at entry & exit
        const smooth = u * u * u * (u * (u * 6 - 15) + 10);
        const dSmoothDu = 30 * u * u * (u - 1) * (u - 1);
        const curLat = fromLat + (toLat - fromLat) * smooth;

        // Seamless logical lane switch at midpoint with zero positional jump
        if (u >= 0.5) {
          v.laneIndex = v.laneChangeToLane;
        }
        const myBaseLat = getLaneLateralOffset(geom, v.direction, v.laneIndex, 0);
        v.latOffset = curLat - myBaseLat;

        // Exact tangent steering yaw angle matching dy/ds so nose points strictly along motion vector
        const dyDs = ((toLat - fromLat) * dSmoothDu) / lengthM;
        laneChangeYawTilt = Math.max(-0.28, Math.min(0.28, Math.atan(dyDs * rightSign)));
        laneChangeSignal = (toLat - fromLat) * rightSign < 0 ? 'left' : 'right';

        if (u >= 1.0) {
          v.laneChangeActive = false;
          v.laneIndex = v.laneChangeToLane;
          v.laneChangeFromLane = undefined;
          v.laneChangeToLane = undefined;
          v.laneChangeStartS = undefined;
          v.laneChangeLengthM = undefined;
          v.laneChangeFromLat = undefined;
          v.laneChangeToLat = undefined;
          v.laneChangeProgress = 0;
          v.laneChangeIntentTimer = 0;
          v.laneChangeTargetLane = undefined;
          v.latOffset = 0;
          v.laneChangeCooldown = 3.2 + this.rng.next() * 2.2;
        }
      } else if (bayTargetLatOffset !== null) {
        // Steer into or out of the bus bay proportional to forward arc traveled (no sliding when stopped!)
        const diffLat = bayTargetLatOffset - v.latOffset;
        const maxLatStep = Math.max(0.0, dS * 0.30);
        const stepLat = Math.sign(diffLat) * Math.min(Math.abs(diffLat), maxLatStep);
        v.latOffset += stepLat;
        const dyDs = dS > 0.005 ? stepLat / dS : 0;
        laneChangeYawTilt = Math.max(-0.24, Math.min(0.24, Math.atan(dyDs * rightSign)));
      } else if (Math.abs(v.latOffset) > 0.001) {
        // Residual centering tied to forward movement so stopped vehicles never shift sideways
        const decay = Math.exp(-0.28 * dS);
        const prevLat = v.latOffset;
        v.latOffset *= decay;
        if (Math.abs(v.latOffset) < 0.012) v.latOffset = 0;
        const dyDs = dS > 0.005 ? (v.latOffset - prevLat) / dS : 0;
        laneChangeYawTilt = Math.max(-0.18, Math.min(0.18, Math.atan(dyDs * rightSign)));
      }

      if (baySignalOverride) {
        v.signalFlash = baySignalOverride;
      } else if (laneChangeSignal) {
        v.signalFlash = laneChangeSignal;
      } else {
        v.signalFlash = v.turnIntent === 'L' ? 'left' : v.turnIntent === 'R' ? 'right' : 'none';
      }

      // Check if exiting road into intersection or external portal
      if (v.s >= geom.usableLength) {
        if (!nextNode || nextNode.controlType === 'external') {
          this.completedVehicles++;
          this.lastCompletionTimes.push(this.simTime);
          this.totalDelaySamples.push(v.totalDelay);
          if (this.totalDelaySamples.length > 200) this.totalDelaySamples.shift();
          vehiclesToRemove.add(v.id);
          continue;
        }

        // Record approach pass for live telemetry
        const appKey = `${nextNode.id}:${geom.road.id}:${v.direction}`;
        let rec = this.approachPassLog.get(appKey);
        if (!rec) {
          rec = { times: [], delays: [] };
          this.approachPassLog.set(appKey, rec);
        }
        rec.times.push(this.simTime);
        rec.delays.push(v.totalDelay);
        if (rec.times.length > 120) {
          rec.times.shift();
          rec.delays.shift();
        }

        // Pick outgoing road obeying lane movement arrows AND user connector overrides (disabled/deleted/moved toLane)
        const overrides = (this.network.connectorOverrides || []).filter(
          (ov) =>
            ov.nodeId === nextNode.id &&
            ov.fromRoadId === geom.road.id &&
            ov.fromDir === v.direction &&
            ov.fromLane === v.laneIndex,
        );
        const allOutgoingRaw = this.getOutgoingOptions(nextNode, geom.road.id, v.direction);
        const allOutgoing = allOutgoingRaw.filter((o) => {
          const matchingOvs = overrides.filter(
            (ov) => ov.toRoadId === o.roadId && ov.toDir === o.direction,
          );
          if (matchingOvs.length === 0) return true;
          return matchingOvs.some((ov) => !ov.disabled && !ov.deleted);
        });
        if (allOutgoing.length === 0) {
          this.completedVehicles++;
          this.lastCompletionTimes.push(this.simTime);
          vehiclesToRemove.add(v.id);
          continue;
        }
        const laneAllowed = getLaneAllowedMovements(geom.road, v.direction, v.laneIndex, this.network.handedness);
        const arrowAllowedOutgoing = allOutgoing.filter((o) => laneAllowed.includes(o.turn));
        const pool = arrowAllowedOutgoing.length > 0 ? arrowAllowedOutgoing : allOutgoing;
        let chosen = pool.find((o) => o.turn === v.turnIntent);
        if (!chosen) chosen = pool[Math.floor(this.rng.next() * pool.length)];

        const outGeom = this.geoms.get(chosen.roadId);
        if (!outGeom) {
          vehiclesToRemove.add(v.id);
          continue;
        }

        const outLanes = chosen.direction === 'forward' ? outGeom.road.lanesForward : outGeom.road.lanesBackward;
        const activeOv = overrides.find(
          (ov) => !ov.disabled && !ov.deleted && ov.toRoadId === chosen!.roadId && ov.toDir === chosen!.direction,
        );
        const nextLane = Math.max(
          0,
          Math.min(outLanes - 1, activeOv ? activeOv.toLane : v.laneIndex),
        );

        const p0 = { x: v.x, z: v.z };
        const endPos = roadLaneToWorld(outGeom, chosen.direction, nextLane, 0.2);
        const p3 = { x: endPos.x, z: endPos.z };

        let p1 = { x: 0, z: 0 };
        let p2 = { x: 0, z: 0 };

        if (nextNode.controlType === 'roundabout') {
          // Sweep around the central island perimeter properly for LHD (CW) / RHD (CCW)!
          const rCirc = (nextNode.roundaboutRadius ?? 11.5) + (nextNode.roundaboutLanes ?? 2) * 1.9;
          const a0 = Math.atan2(p0.z - nextNode.z, p0.x - nextNode.x);
          const a3 = Math.atan2(p3.z - nextNode.z, p3.x - nextNode.x);
          let delta = a3 - a0;
          if (this.network.handedness === 'LHD') {
            while (delta <= 0.25) delta += Math.PI * 2;
          } else {
            while (delta >= -0.25) delta -= Math.PI * 2;
          }
          const a1 = a0 + delta * 0.34;
          const a2 = a0 + delta * 0.67;
          const boost = 1.0 + Math.abs(delta) * 0.14;
          p1 = { x: nextNode.x + Math.cos(a1) * rCirc * boost, z: nextNode.z + Math.sin(a1) * rCirc * boost };
          p2 = { x: nextNode.x + Math.cos(a2) * rCirc * boost, z: nextNode.z + Math.sin(a2) * rCirc * boost };
        } else {
          // Standard intersection smooth Bezier curve
          const pull = Math.max(4, Math.hypot(p3.x - p0.x, p3.z - p0.z) * 0.44);
          p1 = { x: p0.x + Math.cos(v.heading) * pull, z: p0.z + Math.sin(v.heading) * pull };
          p2 = { x: p3.x - Math.cos(endPos.heading) * pull, z: p3.z - Math.sin(endPos.heading) * pull };
        }

        const connId = `${nextNode.id}:${geom.road.id}:${v.direction}:${v.laneIndex}->${chosen.roadId}:${chosen.direction}:${nextLane}`;
        const connOv = nextNode.connectorOverrides?.[connId];
        if (connOv) {
          if (connOv.p0) { p0.x = connOv.p0.x; p0.z = connOv.p0.z; }
          if (connOv.p3) { p3.x = connOv.p3.x; p3.z = connOv.p3.z; }
          if (connOv.mid) {
            p1 = { x: connOv.mid.x - (p3.x - p0.x) * 0.18, z: connOv.mid.z - (p3.z - p0.z) * 0.18 };
            p2 = { x: connOv.mid.x + (p3.x - p0.x) * 0.18, z: connOv.mid.z + (p3.z - p0.z) * 0.18 };
          }
        }

        v.inIntersectionId = nextNode.id;
        v.intersectionProgress = 0;
        v.intersectionDuration = approxBezierLength(p0, p1, p2, p3, 14);
        v.laneChangeActive = false;
        v.curveP0 = p0;
        v.curveP1 = p1;
        v.curveP2 = p2;
        v.curveP3 = p3;
        v.nextRoadId = chosen.roadId;
        v.nextDirection = chosen.direction;
        v.nextLaneIndex = nextLane;
        v.turnIntent = chosen.turn;
        if (nextNode.controlType === 'awsc') {
          this.awscLastPass.set(nextNode.id, this.simTime);
        }
        continue;
      }

      const pos = roadLaneToWorld(geom, v.direction, v.laneIndex, v.s, v.latOffset);
      v.x = pos.x;
      v.z = pos.z;
      v.heading = pos.heading + laneChangeYawTilt;

      // Live speed-heatmap color mode update
      if (this.network.colorMode === 'speed') {
        v.color = speedToHeatmapColor(v.speed * 3.6);
      }
      // Suppress unused warning for getLaneLateralOffset import if optimized
      void getLaneLateralOffset;
    }

    if (vehiclesToRemove.size > 0) {
      this.vehicles = this.vehicles.filter((v) => !vehiclesToRemove.has(v.id));
      if (this.manualVehicleId !== null && vehiclesToRemove.has(this.manualVehicleId)) {
        this.manualVehicleId = null;
      }
      if (this.selectedVehicleId !== null && vehiclesToRemove.has(this.selectedVehicleId)) {
        this.selectedVehicleId = null;
      }
    }

    // Prune completion window to last 120s
    while (this.lastCompletionTimes.length > 0 && this.simTime - this.lastCompletionTimes[0] > 120) {
      this.lastCompletionTimes.shift();
    }

    // Sample delay/speed/queue history every 2.0 sim seconds
    if (this.simTime - this.lastHistoryT >= 2.0) {
      this.lastHistoryT = this.simTime;
      const snapSpeed =
        this.vehicles.length > 0
          ? this.vehicles.reduce((a, v) => a + v.speed * 3.6, 0) / this.vehicles.length
          : 0;
      const stopped = this.vehicles.filter((v) => v.speed < 0.8).length;
      const avgD =
        this.totalDelaySamples.length > 0
          ? this.totalDelaySamples.reduce((a, b) => a + b, 0) / this.totalDelaySamples.length
          : this.vehicles.length > 0
            ? this.vehicles.reduce((a, v) => a + v.totalDelay, 0) / this.vehicles.length
            : 0;
      this.delayHistory.push({
        t: Math.round(this.simTime),
        delay: Number(avgD.toFixed(1)),
        speed: Number(snapSpeed.toFixed(1)),
        queue: stopped,
      });
      if (this.delayHistory.length > 40) this.delayHistory.shift();
    }

    // Advance sidewalk pedestrians & roaming reserve animals
    if (this.pedestrians.length > 0) {
      stepPedestrians(this.pedestrians, this.geoms, clampedDt);
    }
    if (this.animals.length > 0) {
      stepAnimals(this.animals, this.geoms, this.network.nodes, clampedDt);
    }
  }

  private stepManualVehicle(v: VehicleState, dt: number, input?: ManualInput): void {
    const spec = VEHICLE_CLASSES[v.classId];
    const maxSpeedMs = ((v.customMaxSpeedKmh ?? spec.maxSpeedKmh) * (input?.boost ? 1.25 : 1.0)) / 3.6;
    const throttle = input?.throttle ? 1 : 0;
    const brake = input?.brake ? 1 : 0;
    const steer = (input?.left ? -1 : 0) + (input?.right ? 1 : 0);

    if (throttle) {
      v.accel = spec.maxAccel * 1.35 * (input?.boost ? 1.4 : 1);
      v.speed = Math.min(maxSpeedMs, v.speed + v.accel * dt);
      v.braking = false;
    } else if (brake) {
      v.accel = -spec.comfortDecel * 1.8;
      v.speed = Math.max(-5, v.speed + v.accel * dt);
      v.braking = true;
    } else {
      // Natural rolling drag
      v.accel = -Math.sign(v.speed) * 1.2;
      if (Math.abs(v.speed) < 0.25) v.speed = 0;
      else v.speed += v.accel * dt;
      v.braking = false;
    }

    if (Math.abs(v.speed) > 0.2 && steer !== 0) {
      const turnRate = 1.9 * Math.min(1, Math.abs(v.speed) / 6.5) * Math.sign(v.speed);
      v.heading += steer * turnRate * dt;
    }
    v.x += Math.cos(v.heading) * v.speed * dt;
    v.z += Math.sin(v.heading) * v.speed * dt;
    v.distanceTraveled += Math.abs(v.speed) * dt;
    v.signalFlash = steer < 0 ? 'left' : steer > 0 ? 'right' : 'none';
  }

  public getSnapshot(): SimulationSnapshot {
    const liveMetrics: Record<string, LiveApproachMetrics> = {};
    const signalStates: Record<string, SignalLightStatus[]> = {};
    const activePhaseByNode: SimulationSnapshot['activePhaseByNode'] = {};

    for (const node of this.network.nodes) {
      if (node.controlType === 'external') continue;
      const sigInfo = this.getNodeSignalState(node);
      signalStates[node.id] = sigInfo.statuses;
      activePhaseByNode[node.id] = {
        phaseIndex: sigInfo.phaseIndex,
        phaseName: sigInfo.phaseName,
        elapsed: sigInfo.elapsed,
        remaining: sigInfo.remaining,
        state: sigInfo.state,
        cyclePos: sigInfo.cyclePos,
        cycleLength: sigInfo.cycleLength,
      };
    }

    // Gather live queue & speed per approach AND per lane
    const approachVehMap = new Map<string, VehicleState[]>();
    const laneVehMap = new Map<string, VehicleState[]>();
    for (const v of this.vehicles) {
      if (v.inIntersectionId) continue;
      const g = this.geoms.get(v.currentRoadId);
      if (!g) continue;

      const laneKey = `${v.currentRoadId}:${v.direction}:${v.laneIndex}`;
      let lArr = laneVehMap.get(laneKey);
      if (!lArr) {
        lArr = [];
        laneVehMap.set(laneKey, lArr);
      }
      lArr.push(v);

      const node = v.direction === 'forward' ? g.toNode : g.fromNode;
      if (node.controlType === 'external') continue;
      const key = `${node.id}:${v.currentRoadId}:${v.direction}`;
      let arr = approachVehMap.get(key);
      if (!arr) {
        arr = [];
        approachVehMap.set(key, arr);
      }
      arr.push(v);
    }

    const liveLaneMetrics: Record<string, LiveLaneMetrics> = {};
    for (const [laneKey, arr] of laneVehMap.entries()) {
      const q = arr.filter((v) => v.speed < 1.2).length;
      const avgSpd = arr.reduce((a, v) => a + v.speed * 3.6, 0) / Math.max(1, arr.length);
      const avgDel = arr.reduce((a, v) => a + v.totalDelay, 0) / Math.max(1, arr.length);
      liveLaneMetrics[laneKey] = {
        vehCount: arr.length,
        queueVeh: q,
        avgSpeedKmh: Math.round(avgSpd * 10) / 10,
        avgDelay: Math.round(avgDel * 10) / 10,
      };
    }

    let maxQueueVeh = 0;
    for (const [key, arr] of approachVehMap.entries()) {
      const q = arr.filter((v) => v.speed < 1.2).length;
      if (q > maxQueueVeh) maxQueueVeh = q;
      const avgSpd = arr.reduce((a, v) => a + v.speed * 3.6, 0) / Math.max(1, arr.length);
      const passRec = this.approachPassLog.get(key);
      const windowSec = Math.max(10, Math.min(120, this.simTime));
      const recentPasses = passRec
        ? passRec.times.filter((t) => this.simTime - t <= windowSec).length
        : 0;
      const liveDelay =
        passRec && passRec.delays.length > 0
          ? passRec.delays.reduce((a, b) => a + b, 0) / passRec.delays.length
          : arr.reduce((a, v) => a + v.totalDelay, 0) / Math.max(1, arr.length);
      liveMetrics[key] = {
        throughputVph: Math.round((recentPasses / windowSec) * 3600),
        avgSpeedKmh: Math.round(avgSpd * 10) / 10,
        queueVeh: q,
        avgDelay: Math.round(liveDelay * 10) / 10,
      };
    }

    const intersections = evaluateNetworkHCM(this.network, liveMetrics);
    const laneLOS = computeLaneLOSMap(this.network, intersections, liveLaneMetrics);
    const totalVol = intersections.reduce((a, i) => a + i.totalVolumeVph, 0);
    const weightedDelay =
      totalVol > 0
        ? intersections.reduce((a, i) => a + i.overallDelay * i.totalVolumeVph, 0) / totalVol
        : 0;
    const avgSpeedKmh =
      this.vehicles.length > 0
        ? this.vehicles.reduce((a, v) => a + v.speed * 3.6, 0) / this.vehicles.length
        : 0;
    const stoppedCount = this.vehicles.filter((v) => v.speed < 0.8).length;
    const windowSec = Math.max(10, Math.min(120, this.simTime));
    const throughputVph = Math.round((this.lastCompletionTimes.length / windowSec) * 3600);
    const overallLOS = intersections.length > 0
      ? intersections.reduce((worst, i) => (i.overallDelay > worst.overallDelay ? i : worst), intersections[0]).overallLOS
      : 'A';

    const phaseInfo = this.getPhaseInfo();
    return {
      simTime: this.simTime,
      activeVehicles: this.vehicles.length,
      completedVehicles: this.completedVehicles,
      avgSpeedKmh,
      avgDelaySec: weightedDelay,
      maxQueueVeh,
      throughputVph,
      overallLOS,
      stoppedCount,
      delayHistory: this.delayHistory,
      intersections,
      signalStates,
      activePhaseByNode,
      pedestrianCount: this.pedestrians.length,
      animalCount: this.animals.length,
      conflicts: this.conflicts,
      errors: this.errors,
      laneLOS,
      simPhase: phaseInfo.phase,
      simPhaseProgress: phaseInfo.progress,
      simPhaseSlice: phaseInfo.slice,
      simDemandScale: phaseInfo.scale,
    };
  }
}
