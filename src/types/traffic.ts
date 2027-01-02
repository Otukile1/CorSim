export type DriveHandedness = 'RHD' | 'LHD';

export type ViewMode = '2d' | '3d' | 'split';

export type EditorTool =
  | 'select'
  | 'road'
  | 'ramp'
  | 'crosswalk'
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

export type LeftPalletId =
  | 'road'
  | 'intersection'
  | 'auxiliary'
  | 'misc'
  | 'demand';

export type SideOption = 'none' | 'left' | 'right' | 'both';

export type SimPhaseMode = 'warmup' | 'analysis' | 'cooldown';

export interface SimulationPhaseConfig {
  enabled: boolean;
  warmupSec: number; // default 900 (15 min)
  warmupFactor: number; // default 0.65 (65% of peak)
  analysisSec: number; // default 3600 (60 min, four 15-min slices)
  sliceFactors: [number, number, number, number]; // four 15-min slices inside peak window
  cooldownSec: number; // default 900 (15 min)
  cooldownFactor: number; // default 0.45
}

export interface PedestrianCrossingData {
  id: string;
  mode: 'none' | 'full' | 'staged';
  crossingDistanceM: number; // default 14
  conflictZoneLengthM: number; // default 8
  opposingPedFactor: number; // default 1.0
  practicalDOS: number; // default 0.85
  satFlowPph: number; // default 12000 ped/h
  walkingSpeedMs: number; // default 1.3 m/s
  approachDistM: number; // default 20
  downstreamDistM: number; // default 20
  queueSpaceM: number; // default 1.0 m
  walkGreenSec: number; // default 7
  clearanceSec: number; // default 12
  stage1DistM?: number;
  stage2DistM?: number;
}

export interface GapAcceptanceData {
  criticalGapLeftSec: number; // default 4.1
  criticalGapThroughSec: number; // default 6.5
  criticalGapRightSec: number; // default 6.2
  followUpHeadwaySec: number; // default 2.2..3.5
}

export interface MovementSpeedData {
  approachSpeedKmh: number;
  exitSpeedKmh: number;
  cruiseSpeedKmh?: number;
}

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

export type MapLayerType =
  | 'none'
  | 'osm'
  | 'satellite'
  | 'google_satellite'
  | 'google_traffic'
  | 'google_roadmap'
  | 'google_hybrid'
  | 'light'
  | 'dark'
  | 'topo'
  | 'custom';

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
  laneScaleFactor?: number; // calibrated from background map (default 1.0)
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

export type LaneConfigKind = 'full' | 'short' | 'short_parking';
export type LaneTypeKind = 'normal' | 'slip_low' | 'slip_high';

export interface LaneConfig {
  laneId?: string; // user-editable lane ID e.g. L1, L2
  width?: number; // individual lane width (m), falls back to road.laneWidth
  storageLength?: number; // dedicated turn-bay pocket storage length (m)
  laneLengthM?: number; // explicit lane length (m)
  laneKind?: LaneConfigKind; // full length, short, short with parking
  laneType?: LaneTypeKind; // normal, slip/bypass low angle, slip/bypass high angle
  baseSatFlow?: number; // basic lane saturation flow (pcu/h), default 1900
  excludeFromSignalAnalysis?: boolean; // exclude slip/bypass lane from signal analysis
  control?: LaneControlType;
  speedLimitKmh?: number; // optional per-lane speed limit override
  signalCode?: 'auto' | SignalCode; // explicit G (permitted), g (restricted), Y, R override
}

export type LandscapingStyle = 'none' | 'grass' | 'bushes' | 'trees' | 'mixed';

export type RoadStructureType = 'grade' | 'bridge' | 'culvert' | 'overpass';

export type RoadLightingType = 'none' | 'cobra' | 'solar' | 'double' | 'pedestrian';

export type FenceStyle = 'chain_link' | 'palisade' | 'brick' | 'timber' | 'wire';

export interface FenceConfig {
  enabled: boolean;
  style: FenceStyle;
  heightM: number; // default 1.8m
  gateSide?: 'none' | 'front' | 'back' | 'left' | 'right';
  offsetM?: number; // clearance around object footprint (default 1.5m)
  color?: string;
}

export type PropShape = 'rect' | 'rounded' | 'oval' | 'l_shape' | 'polygon';

export type ApproachPriority = 'major' | 'free' | 'yield' | 'stop' | 'minor';

export type StreetAssetType =
  | 'signal_mast'
  | 'signal_head'
  | 'light_cobra'
  | 'light_solar'
  | 'light_double'
  | 'light_pedestrian'
  | 'guardrail'
  | 'fence'
  | 'drain'
  | 'bench'
  | 'bus_shelter'
  | 'bollard'
  | 'sign_stop'
  | 'sign_yield'
  | 'sign_speed'
  | 'sign_warning'
  | 'sign_hospital'
  | 'sign_school'
  | 'sign_ped_crossing'
  | 'sign_bus_stop'
  | 'wheelchair_ramp'
  | 'bus_stop'
  | 'parking_bay';

export interface StreetAsset {
  id: string;
  type: StreetAssetType;
  x: number;
  z: number;
  rotation: number; // radians
  length?: number; // for guardrail, fence, bus_stop, parking_bay (m)
  width?: number; // for bus_stop, parking_bay (m)
  height?: number; // optional custom height (m)
  speedLimit?: number; // posted speed for sign_speed (km/h)
    nodeId?: string; // optional linked intersection for signal heads/masts
  roadId?: string; // optional linked road for signal/stopline sync
  linkedEnd?: 'from' | 'to'; // which end's stopline a placed Stop/Yield sign controls

  waitingCount?: number; // people waiting at bus stop
  mergedWithRoad?: boolean; // bus stop bay merged smoothly into curb
  taperInM?: number; // entry taper length from road edge into bus stop bay (m)
  taperOutM?: number; // exit taper length from bus stop bay back to road edge (m)
  busStopActive?: boolean; // whether matching agents pull into this bay (default true)
  busStopDwellSec?: number; // dwell time inside bay in seconds (default 6)
  servedClasses?: VehicleClassId[]; // agent classes directed to stop here (default ['bus'])
  label?: string;
  fenceStyle?: FenceStyle; // for standalone fence asset
  points?: { x: number; z: number }[]; // optional custom polyline for fence
}

export type EnvPropType =
  | 'building_low'
  | 'building_mid'
  | 'building_tower'
  | 'house_small'
  | 'house_med'
  | 'house_big'
  | 'warehouse_small'
  | 'warehouse_large'
  | 'shop_small'
  | 'shop_large'
  | 'supermarket'
  | 'school'
  | 'hospital'
  | 'clinic'
  | 'filling_station'
  | 'billboard'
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
  width?: number; // building/grass/billboard width (m)
  depth?: number; // building/grass depth (m)
  height?: number; // building/billboard height (m)
  color?: string;
  textColor?: string; // billboard text color
  text?: string; // billboard text
  imageDataUrl?: string; // billboard uploaded image
  shape?: PropShape; // rect | rounded | oval | l_shape | polygon
  points?: { x: number; z: number }[]; // local-space polygon vertices when shape === 'polygon'
  fence?: FenceConfig; // optional perimeter fence around component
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
  | 'left_in_left_out'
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
  | 'tractor'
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

export type SignalPhasingMethod =
  | 'two_phase'
  | 'three_phase'
  | 'four_phase_split'
  | 'leading_left'
  | 'lagging_left'
  | 'exclusive_ped';

export interface IntersectionNode {
  id: string;
  name: string;
  siteId?: string;
  siteTitle?: string;
  x: number; // world meters (+X east)
  z: number; // world meters (+Z south)
  controlType: ControlType;
  roundaboutRadius?: number; // inner central island radius (m)
  roundaboutLanes?: number; // 1 or 2 circulatory lanes
  signalPlan?: SignalPlan;
  signalAnalysisMethod?: 'hcm' | 'webster' | 'akcelik';
  phasingMethod?: SignalPhasingMethod;
  unitTimeMin?: number; // volume unit time (default 60 min)
  peakFlowPeriodMin?: number; // analysis period (default 30 min)
  pedestrianCrossing?: PedestrianCrossingData;
  gapAcceptance?: GapAcceptanceData;
  movementSpeed?: MovementSpeedData;
  movementIds?: Record<string, string>; // e.g. "roadId:L" => "W1"
  cornerRadius: number; // bell-mouth curb return radius (m)
  cornerStyle?: 'bell_mouth' | 'rounded' | 'square';
  tactileCurbs?: boolean;
  majorRoadId?: string; // for TWSC
  legPriorities?: Record<string, ApproachPriority>; // per-roadId priority for yield/twsc/awsc
  hasCentralIsland?: boolean;
  hasChannelIslands?: boolean;
  hasRefugeIslands?: boolean;
  showConnectors?: boolean; // toggle visibility of intersection connectors
}

export interface RoadSegment {
  id: string;
  name: string;
  isRamp?: boolean; // single-direction on/off ramp (no bell-mouths, connects to one side only)
  fromNodeId: string;
  toNodeId: string;

  lanesForward: number; // from -> to
  lanesBackward: number; // to -> from
  laneWidth: number; // meters
  speedLimitKmh: number;
  shoulderWidth: number; // meters
  shoulderSide?: SideOption; // none | left | right | both (default 'both')
  medianShoulderWidth?: number; // inner/median-edge shoulder width (m)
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
  sidewalkSide?: SideOption; // none | left | right | both
  sidewalkWidth?: number; // meters per side (default 1.8)
  sidewalkStartM?: number; // distance from trimFrom where sidewalk starts (default 0)
  sidewalkLengthM?: number; // editable length in meters (undefined = full road)
  sidewalkOffsetM?: number; // gap/verge offset from road edge (m)
  bikeLaneEnabled?: boolean; // dedicated painted green bicycle lanes
  bikeLaneSide?: SideOption; // none | left | right | both
  bikeLaneWidth?: number; // meters per side (default 1.5)
  bikeLaneStartM?: number; // distance from trimFrom where bike lane starts (default 0)
  bikeLaneLengthM?: number; // editable length in meters (undefined = full road)
  bikeLaneOffsetM?: number; // buffer/offset from road edge (m)
  bikeLaneBothSides?: boolean; // legacy alias
  edgeFacilityOrder?: 'cycle_first' | 'sidewalk_first'; // order from road edge outward
  facilityPlacement?: 'outer' | 'median' | 'both'; // outer edges, median edges, or all edges
  roadReserveWidth?: number; // optional total road reserve / right-of-way width (m)
  laneDividerStyle?: 'broken' | 'solid' | 'double_solid' | 'double_mixed_left' | 'double_mixed_right';
  pedestrianRamps?: boolean; // tactile curb ramps at both ends of crosswalks
  medianHandleTs?: number[]; // normalized 0..1 positions of custom resize handles along median
  medianProfile?: { t: number; leftHalf: number; rightHalf: number }[]; // independent per-side median taper handles along 0..1
  curbSide?: SideOption; // kerb along left, right, both, or none
  medianSide?: 'center' | 'left' | 'right';
  oneWay?: 'none' | 'forward' | 'backward'; // one-way road option
  capacityVph?: number; // optional manual road capacity (vph)
  turnVolumesForward?: { left: number; through: number; right: number }; // explicit turning counts at toNode
  turnVolumesBackward?: { left: number; through: number; right: number }; // explicit turning counts at fromNode
  classVolumesForward?: Partial<Record<VehicleClassId, number>>; // demand by vehicle class (vph)
  classVolumesBackward?: Partial<Record<VehicleClassId, number>>;
  nameOffsetX?: number; // draggable street name label world offset X (m)
  nameOffsetZ?: number; // draggable street name label world offset Z (m)
  slipLaneSide?: SideOption; // snapped outer-edge slip/bypass lane
  slipLaneLengthM?: number; // length of slip lane near intersection
  slipLaneWidthM?: number; // adjustable slip lane width (m, default 3.2)
  slipLaneAngleDeg?: number; // flare/deflection angle hint (deg)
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
  customHandles?: { nx: number; nz: number }[]; // normalized -1..1 edge handle positions added by user
  points?: { x: number; z: number }[]; // custom local-space polygon vertices for independent edge shaping
  channelizedStyle?: boolean; // render with sage-green channelized fill and crisp dark curb outline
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
  showConnectors?: boolean; // show intersection/road-join connectors (hide when running)
  highlightedLane?: { roadId: string; dir: 'forward' | 'backward'; laneIndex: number } | null;

  simPhases?: SimulationPhaseConfig; // Warm-up, Analysis (4x15m), Cool-down
  fourStep?: FourStepConfig;
  connectorOverrides?: ConnectorOverride[];
}

export interface ConnectorOverride {
  id: string; // matches base connector id `${nodeId}:${fromRoadId}:${fromDir}:${origFromLane}->${toRoadId}:${toDir}:${origToLane}`
  nodeId: string;
  fromRoadId: string;
  fromDir: 'forward' | 'backward';
  fromLane: number;
  toRoadId: string;
  toDir: 'forward' | 'backward';
  toLane: number;
  extendFromM?: number; // positive extends start back into inbound road, negative trims toward node
  extendToM?: number; // positive extends end further into outbound road, negative trims toward node
  splicePoints?: { x: number; z: number }[];
  disabled?: boolean;
  deleted?: boolean;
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
  laneChangeProgress?: number; // 0..1 quintic S-curve progress (arc-length driven)
  laneChangeDuration?: number; // reference duration (seconds)
  laneChangeStartS?: number; // longitudinal s where lane change started (m)
  laneChangeLengthM?: number; // longitudinal distance spanning the full S-curve (m)
  laneChangeFromLat?: number; // starting lateral offset from road centerline (m)
  laneChangeToLat?: number; // target lane center lateral offset from centerline (m)
  laneChangeIntentTimer?: number; // pre-change anticipation blinker timer (s)
  laneChangeTargetLane?: number; // planned target lane while signaling before moving
  laneChangeCooldown?: number; // seconds before next lane change
  // Bus bay pull-in / dwell / merge-out state
  busStopAssetId?: string;
  busStopPhase?: 'approaching' | 'dwelling' | 'exiting';
  busStopDwellTimer?: number;
  visitedBusStopIds?: string[];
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
  simPhase?: SimPhaseMode; // current Warm-up / Analysis / Cool-down phase
  simPhaseProgress?: number; // 0..1 progress inside active phase
  simPhaseSlice?: number; // 1..4 inside Analysis peak window
  simDemandScale?: number; // effective demand multiplier in current phase
}

export interface SelectionTarget {
  kind: 'node' | 'road' | 'median' | 'island' | 'vehicle' | 'asset' | 'prop' | 'river' | 'connector' | 'stopline';
  id: string; // for stopline: `${roadId}:${end}` ('from' | 'to')
}


export interface ManualInput {
  throttle: boolean;
  brake: boolean;
  left: boolean;
  right: boolean;
  boost: boolean;
}
