export type DriveHandedness = 'RHD' | 'LHD';

export type ViewMode = '2d' | '3d' | 'split';

export type EditorTool =
  | 'select'
  | 'road'
  | 'node'
  | 'splice'
  | 'island'
  | 'median'
  | 'place'
  | 'river'
  | 'pan';

export type InspectorTab = 'network' | 'demand' | 'world' | 'signals' | 'vehicles' | 'analysis';

export type SiteDisplayMode =
  | 'off'
  | 'los'
  | 'approach'
  | 'lane'
  | 'movement'
  | 'lane_flows'
  | 'lane_util'
  | 'movement_flows'
  | 'demand_arrival';

export interface FourStepZone {
  nodeId: string;
  production: number; // trips/h leaving zone
  attraction: number; // trips/h entering zone
}

export interface FourStepModeSplit {
  car: number;
  taxi: number;
  bus: number;
  motorcycle: number;
  truck: number;
  bicycle: number;
  walk: number;
}

export interface FourStepConfig {
  zones: FourStepZone[];
  gravityBeta: number; // impedance friction factor (0.002 .. 0.03)
  odOverrides: Record<string, number>; // `${originId}->${destId}` manual trips/h
  modeSplit: FourStepModeSplit;
  routeShares: Record<string, number[]>; // `${originId}->${destId}` => percentage weights per discovered route
  avgCarOccupancy: number;
  avgBusOccupancy: number;
  avgTaxiOccupancy: number;
}

export type LaneControlType =
  | 'open'
  | 'hov'
  | 'bus_only'
  | 'bike'
  | 'turn_bay'
  | 'closed'
  | 'stop'
  | 'yield'
  | 'signal';

export type SignalCode = 'G' | 'g' | 'Y' | 'R';

export type RoadSurfaceTexture = 'tarmac' | 'concrete' | 'brick' | 'gravel';

export type RoadStandard = 'SADC' | 'MUTCD';

export type TimeOfDay = 'day' | 'dusk' | 'night';

export type MapLayerType = 'none' | 'osm' | 'satellite' | 'light' | 'dark' | 'topo' | 'custom';

export interface MapBackgroundConfig {
  provider: MapLayerType;
  opacity: number; // 0..1
  originLat: number;
  originLng: number;
  customUrl?: string; // XYZ template with {z}/{x}/{y}
  imageDataUrl?: string; // uploaded map image
  imageWidthM?: number;
  imageHeightM?: number;
  showIn3D?: boolean;
}

export interface AgentSizeMultiplier {
  length: number;
  width: number;
  height: number;
}

export interface ConflictPoint {
  id: string;
  nodeId: string;
  x: number;
  z: number;
  kind: 'crossing' | 'merging' | 'diverging';
  severity: 'high' | 'medium' | 'low';
  description: string;
  roadIds: string[];
}

export interface ModelValidationError {
  id: string;
  severity: 'error' | 'warning';
  code: string;
  title: string;
  message: string;
  x: number;
  z: number;
  targetKind?: 'node' | 'road' | 'island' | 'asset';
  targetId?: string;
}

export interface LaneConfig {
  width?: number; // individual lane width (m), falls back to road.laneWidth
  storageLength?: number; // dedicated turn-bay pocket storage length (m)
  control?: LaneControlType;
  speedLimitKmh?: number; // optional per-lane speed limit override
  signalCode?: 'auto' | SignalCode; // explicit G (permitted), g (restricted), Y, R override
}

export type LandscapingStyle = 'none' | 'grass' | 'bushes' | 'trees' | 'mixed';

export type RoadStructureType = 'grade' | 'bridge' | 'culvert' | 'overpass';

export type RoadLightingType = 'none' | 'cobra' | 'solar' | 'double' | 'pedestrian';

export type StreetAssetType =
  | 'signal_mast'
  | 'signal_head'
  | 'light_cobra'
  | 'light_solar'
  | 'light_double'
  | 'light_pedestrian'
  | 'guardrail'
  | 'drain'
  | 'bench'
  | 'bus_shelter'
  | 'bollard'
  | 'sign_stop'
  | 'sign_yield'
  | 'sign_speed'
  | 'sign_warning'
  | 'bus_stop'
  | 'parking_bay';

export interface StreetAsset {
  id: string;
  type: StreetAssetType;
  x: number;
  z: number;
  rotation: number; // radians
  length?: number; // for guardrail, bus_stop, parking_bay (m)
  width?: number; // for bus_stop, parking_bay (m)
  height?: number; // optional custom height (m)
  speedLimit?: number; // posted speed for sign_speed (km/h)
  nodeId?: string; // optional linked intersection for signal heads/masts
  roadId?: string; // optional linked road for signal phase sync
}

export type EnvPropType =
  | 'building_low'
  | 'building_mid'
  | 'building_tower'
  | 'tree_deciduous'
  | 'tree_pine'
  | 'tree_palm'
  | 'bush'
  | 'grass_patch';

export interface EnvProp {
  id: string;
  type: EnvPropType;
  x: number;
  z: number;
  rotation: number; // radians
  scale: number; // 0.6..2.5
  width?: number; // building/grass width (m)
  depth?: number; // building/grass depth (m)
  height?: number; // building height (m)
  color?: string;
}

export interface RiverPath {
  id: string;
  name: string;
  points: { x: number; z: number }[];
  width: number; // meters
  color?: string;
}

export type AnimalSpecies = 'deer' | 'sheep' | 'dog' | 'bird';

export interface PedestrianState {
  id: number;
  x: number;
  z: number;
  heading: number;
  speed: number;
  roadId: string;
  side: 1 | -1; // sidewalk side relative to road normal
  progress: number; // longitudinal distance along road (m)
  dir: 1 | -1;
  crossing: boolean;
  crossProgress: number; // 0..1 across crosswalk
  crossEnd: 'from' | 'to';
  shirtColor: string;
  pantsColor: string;
  walkPhase: number;
  waiting: boolean;
}

export interface AnimalState {
  id: number;
  species: AnimalSpecies;
  x: number;
  z: number;
  y: number; // height (0 for ground, >0 for birds)
  heading: number;
  speed: number;
  homeX: number;
  homeZ: number;
  wanderRadius: number;
  targetX: number;
  targetZ: number;
  color: string;
  gaitPhase: number;
  idleTimer: number;
}

export type PlaceableKind =
  | { category: 'asset'; type: StreetAssetType; label: string }
  | { category: 'prop'; type: EnvPropType; label: string };

export type ControlType =
  | 'signal'
  | 'actuated'
  | 'twsc'
  | 'awsc'
  | 'yield'
  | 'roundabout'
  | 'external';

export type MedianType = 'none' | 'painted' | 'raised' | 'landscaped' | 'twltl';

export type IslandType =
  | 'splitter'
  | 'channelization'
  | 'refuge'
  | 'roundabout'
  | 'median_island';

export type VehicleClassId =
  | 'car'
  | 'taxi'
  | 'motorcycle'
  | 'van'
  | 'bus'
  | 'truck_su'
  | 'truck_semi'
  | 'bicycle'
  | 'emergency';

export type VehicleColorMode = 'realistic' | 'random' | 'vivid' | 'class' | 'speed';

export type TurnMovement = 'L' | 'T' | 'R';

export type ApproachDirection = 'N' | 'E' | 'S' | 'W';

export type LOSGrade = 'A' | 'B' | 'C' | 'D' | 'E' | 'F';

export interface VehicleClassSpec {
  id: VehicleClassId;
  name: string;
  shortName: string;
  length: number; // meters
  width: number; // meters
  height: number; // meters
  maxSpeedKmh: number;
  maxAccel: number; // m/s^2
  comfortDecel: number; // m/s^2
  pce: number; // Passenger Car Equivalent (HCM)
  isHeavy: boolean;
  defaultMix: number; // percentage
  classColor: string;
  paintPalette: string[];
}

export interface TurnSplit {
  left: number;
  through: number;
  right: number;
}

export interface SignalPhase {
  id: string;
  name: string;
  // Road IDs whose inbound approach toward this intersection gets green
  // Format: `${roadId}:${movement}` or `${roadId}:ALL`
  greenKeys: string[];
  // Optional per-key green code override: 'G' = permitted full green, 'g' = restricted/filtered green
  signalCodes?: Record<string, 'G' | 'g'>;
  green: number; // seconds
  yellow: number; // seconds
  allRed: number; // seconds
  color: string; // UI bar color
  minGreen?: number;
  maxGreen?: number;
}

export interface SignalPlan {
  cycleLength: number; // seconds
  offset: number; // seconds
  phases: SignalPhase[];
}

export interface IntersectionNode {
  id: string;
  name: string;
  x: number; // world meters (+X east)
  z: number; // world meters (+Z south)
  controlType: ControlType;
  roundaboutRadius?: number; // inner central island radius (m)
  roundaboutLanes?: number; // 1 or 2 circulatory lanes
  signalPlan?: SignalPlan;
  cornerRadius: number; // bell-mouth curb return radius (m)
  cornerStyle?: 'bell_mouth' | 'rounded' | 'square';
  tactileCurbs?: boolean;
  majorRoadId?: string; // for TWSC
  hasCentralIsland?: boolean;
  hasChannelIslands?: boolean;
  hasRefugeIslands?: boolean;
}

export interface RoadSegment {
  id: string;
  name: string;
  fromNodeId: string;
  toNodeId: string;
  lanesForward: number; // from -> to
  lanesBackward: number; // to -> from
  laneWidth: number; // meters
  speedLimitKmh: number;
  shoulderWidth: number; // meters
  medianType: MedianType;
  medianWidth: number; // meters
  // Demand when entering from external end
  volumeForward: number; // veh/h entering at fromNode going -> toNode
  volumeBackward: number; // veh/h entering at toNode going -> fromNode
  turnSplitForward: TurnSplit; // turning split upon reaching toNode
  turnSplitBackward: TurnSplit; // turning split upon reaching fromNode
  hasCrosswalkFrom: boolean;
  hasCrosswalkTo: boolean;
  hasSplitterFrom: boolean;
  hasSplitterTo: boolean;
  leftTurnPocketFrom: boolean; // extra turn bay entering fromNode
  leftTurnPocketTo: boolean; // extra turn bay entering toNode
  gradePercent: number; // -6 to +6
  splicePoints?: { x: number; z: number }[]; // manual/auto curve control points from -> to
  laneMovementsForward?: TurnMovement[][]; // per-lane allowed movements approaching toNode (index 0 = innermost near median)
  laneMovementsBackward?: TurnMovement[][]; // per-lane allowed movements approaching fromNode (index 0 = innermost near median)
  laneConfigsForward?: LaneConfig[]; // individual per-lane width, storage length, control, speed limit
  laneConfigsBackward?: LaneConfig[];
  medianLandscaping?: LandscapingStyle;
  medianEndRadius?: number; // bullnose turning radius (m)
  structureType?: RoadStructureType;
  elevation?: number; // deck height above grade for bridge/overpass (m)
  bridgeParapet?: boolean;
  guardrailsLeft?: boolean;
  guardrailsRight?: boolean;
  streetLighting?: RoadLightingType;
  lightingSpacing?: number; // meters between poles
  stormDrains?: boolean;
  surfaceTexture?: RoadSurfaceTexture;
  stopLineOffsetFrom?: number; // extra setback (m) from intersection trim at fromNode
  stopLineOffsetTo?: number; // extra setback (m) from intersection trim at toNode
  sidewalksEnabled?: boolean; // concrete sidewalks outside kerb/bike lane
  sidewalkWidth?: number; // meters per side (default 1.8)
  bikeLaneEnabled?: boolean; // dedicated painted green bicycle lanes
  bikeLaneWidth?: number; // meters per side (default 1.5)
  bikeLaneBothSides?: boolean; // default true
}

export interface TrafficIsland {
  id: string;
  name: string;
  type: IslandType;
  x: number;
  z: number;
  length: number; // meters
  width: number; // meters
  rotation: number; // radians
  surface: 'concrete' | 'landscaped' | 'pavers' | 'striped';
  hasBollards: boolean;
  hasTrees: boolean;
  cornerRadius?: number; // turning / fillet radius (m)
  landscaping?: LandscapingStyle;
  shape?: 'pill' | 'teardrop' | 'triangle' | 'rect';
}

export interface DriverModelParams {
  timeHeadway: number; // T (seconds), safe following headway
  minGap: number; // s0 (meters), standstill gap
  accelScale: number; // multiplier on vehicle class maxAccel
  decelScale: number; // multiplier on comfortDecel
  laneChangePoliteness: number; // 0..1
  speedVariance: number; // 0..0.25 std dev factor
  yellowStopCompliance: number; // 0..1
  emergencyYielding: boolean;
}

export interface TrafficNetwork {
  id: string;
  name: string;
  description: string;
  handedness: DriveHandedness;
  nodes: IntersectionNode[];
  roads: RoadSegment[];
  islands: TrafficIsland[];
  fleetMix: Record<VehicleClassId, number>;
  driverParams: DriverModelParams;
  colorMode: VehicleColorMode;
  demandMultiplier: number; // 0.25 to 2.5
  peakHourFactor: number; // 0.65 to 1.0 (HCM PHF)
  randomSeed: number;
  assets?: StreetAsset[];
  envProps?: EnvProp[];
  rivers?: RiverPath[];
  pedestriansEnabled?: boolean;
  pedestrianCount?: number;
  animalsEnabled?: boolean;
  animalCount?: number;
  standard?: RoadStandard; // SADC (default) or MUTCD
  timeOfDay?: TimeOfDay; // day / dusk / night
  snapMode?: 'auto' | 'manual';
  autoIntersect?: boolean;
  mapBackground?: MapBackgroundConfig;
  fleetSizeMultipliers?: Partial<Record<VehicleClassId, AgentSizeMultiplier>>;
  vehicleLengthVariance?: number; // 0..0.3 random per-vehicle length variance
  showStreetNames?: boolean; // toggle street name labels in 2D and 3D views
  fourStep?: FourStepConfig;
}

export interface VehicleState {
  id: number;
  classId: VehicleClassId;
  color: string;
  customColor?: string;
  // Position in world meters (y = 0 ground)
  x: number;
  z: number;
  heading: number; // radians (0 = +X east, PI/2 = +Z south)
  speed: number; // m/s
  accel: number; // m/s^2
  targetSpeedFactor: number; // individual driver multiplier
  aggressiveness: number; // 0..1
  length: number;
  width: number;
  height: number;
  // Route state
  currentRoadId: string;
  direction: 'forward' | 'backward';
  laneIndex: number; // 0 = innermost (near median), higher = outer
  s: number; // longitudinal distance along road approach (0 at entry)
  targetOffsetLat: number; // lateral shift for smooth lane change
  latOffset: number;
  laneChangeActive?: boolean;
  laneChangeFromLane?: number;
  laneChangeToLane?: number;
  laneChangeProgress?: number; // 0..1 quintic S-curve progress
  laneChangeDuration?: number; // seconds for complete gradual lane change
  laneChangeCooldown?: number; // seconds before next lane change
  // Intersection state
  inIntersectionId: string | null;
  intersectionProgress: number; // 0..1 along Bezier curve
  intersectionDuration: number; // curve length meters
  nextRoadId: string | null;
  nextDirection: 'forward' | 'backward' | null;
  nextLaneIndex: number;
  turnIntent: TurnMovement;
  curveP0?: { x: number; z: number };
  curveP1?: { x: number; z: number };
  curveP2?: { x: number; z: number };
  curveP3?: { x: number; z: number };
  // Visual & control flags
  braking: boolean;
  stoppedTime: number; // total seconds stopped
  totalDelay: number; // total seconds delayed vs free-flow
  travelTime: number; // seconds alive
  distanceTraveled: number; // meters
  enteredAt: number; // simTime
  signalFlash: 'none' | 'left' | 'right';
  isManual: boolean;
  customMaxSpeedKmh?: number;
  customHeadway?: number;
  spawnedAtNodeId: string;
}

export interface SignalLightStatus {
  roadId: string;
  direction: 'forward' | 'backward'; // inbound direction toward nodeId
  nodeId: string;
  movement: TurnMovement | 'ALL';
  state: 'green' | 'yellow' | 'red';
  code?: SignalCode; // 'G' permitted, 'g' restricted, 'Y' yellow, 'R' red
  remainingSec: number;
  phaseName: string;
}

export interface ApproachHCMResult {
  nodeId: string;
  nodeName: string;
  roadId: string;
  roadName: string;
  directionLabel: string; // e.g. "EB", "WB", "NB", "SB"
  bearing: ApproachDirection;
  volumeVph: number; // adjusted vph
  demandVph: number; // raw demand
  lanes: number;
  greenRatio: number; // g/C
  satFlowVph: number; // s
  capacityVph: number; // c = s * g/C
  vcRatio: number; // X = v/c
  uniformDelay: number; // d1 (s/veh)
  incrementalDelay: number; // d2 (s/veh)
  controlDelay: number; // d (s/veh)
  queue95m: number; // meters
  queue95Veh: number; // vehicles
  los: LOSGrade;
  liveThroughputVph: number;
  liveAvgSpeedKmh: number;
  liveQueueVeh: number;
  liveAvgDelay: number;
}

export interface LaneLOSResult {
  roadId: string;
  direction: 'forward' | 'backward';
  laneIndex: number;
  controlDelay: number; // s/veh
  vcRatio: number;
  los: LOSGrade;
  color: string; // smooth variable hex color anchored to HCM LOS A-F scale
  liveQueueVeh: number;
  liveAvgSpeedKmh: number;
  isClosed?: boolean;
}

export interface IntersectionHCMResult {
  nodeId: string;
  nodeName: string;
  controlType: ControlType;
  cycleLength: number;
  overallDelay: number; // s/veh
  overallVC: number;
  overallLOS: LOSGrade;
  totalVolumeVph: number;
  totalCapacityVph: number;
  heavyVehiclePct: number;
  approaches: ApproachHCMResult[];
}

export interface SimulationSnapshot {
  simTime: number;
  activeVehicles: number;
  completedVehicles: number;
  avgSpeedKmh: number;
  avgDelaySec: number;
  maxQueueVeh: number;
  throughputVph: number;
  overallLOS: LOSGrade;
  stoppedCount: number;
  delayHistory: { t: number; delay: number; speed: number; queue: number }[];
  intersections: IntersectionHCMResult[];
  signalStates: Record<string, SignalLightStatus[]>; // keyed by nodeId
  activePhaseByNode: Record<string, { phaseIndex: number; phaseName: string; elapsed: number; remaining: number; state: 'green' | 'yellow' | 'red'; cyclePos: number; cycleLength: number }>;
  pedestrianCount?: number;
  animalCount?: number;
  conflicts?: ConflictPoint[];
  errors?: ModelValidationError[];
  laneLOS?: Record<string, LaneLOSResult>; // keyed by `${roadId}:${direction}:${laneIndex}`
}

export interface SelectionTarget {
  kind: 'node' | 'road' | 'island' | 'vehicle' | 'asset' | 'prop' | 'river';
  id: string;
}

export interface ManualInput {
  throttle: boolean;
  brake: boolean;
  left: boolean;
  right: boolean;
  boost: boolean;
}
