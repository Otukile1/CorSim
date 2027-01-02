import React, { useEffect, useState } from 'react';
import {
  Download,
  Upload,
  Shuffle,
  Trash2,
  Gamepad2,
  Plus,
  CarFront,
  BarChart3,
  TrafficCone,
  Network,
  FileSpreadsheet,
  Spline,
  CornerUpLeft,
  ArrowUp,
  CornerUpRight,
  RotateCcw,
  Trees,
  AlertTriangle,
  Map as MapIcon,
  Globe,
  Crosshair,
  Split,
  GitBranch,
} from 'lucide-react';
import {
  buildRoadGeometryMap,
  computeNodeConnectors,
  generateAutoCurveSplice,
  generateAutoSCurveSplice,
  generateAutoSubdivideSplice,
  getAllLaneMovements,
  getLaneAllowedMovements,
  insertSplicePointOrdered,
  sampleRoadAt,
  smoothSplicePointsChaikin,
} from '../engine/geometry';
import {
  FLEET_MIX_PRESETS,
  LOS_COLORS,
  NETWORK_PRESETS,
  VEHICLE_CLASSES,
  VEHICLE_CLASS_LIST,
} from '../data/presets';
import { autoConfigureRoadMedian } from '../engine/world';
import { MAP_PROVIDER_LABELS } from '../engine/mapTiles';
import {
  ApproachPriority,
  ConnectorOverride,
  ControlType,
  DriveHandedness,
  EditorTool,
  EnvProp,
  InspectorTab,
  IntersectionNode,
  IslandType,
  LaneConfig,
  LaneConfigKind,
  LaneControlType,
  LaneTypeKind,
  LandscapingStyle,
  MapLayerType,
  MedianType,
  ModelValidationError,
  PlaceableKind,
  RiverPath,
  RoadLightingType,
  RoadSegment,
  RoadStandard,
  RoadStructureType,
  RoadSurfaceTexture,
  SelectionTarget,
  SideOption,
  SignalCode,
  SignalPhasingMethod,
  SignalPlan,
  SimulationSnapshot,
  SiteDisplayMode,
  StreetAsset,
  TrafficIsland,
  TrafficNetwork,
  TurnMovement,
  VehicleClassId,
  VehicleColorMode,
  VehicleState,
} from '../types/traffic';
import { SignalGantt } from './SignalGantt';
import { WorldPanel } from './WorldPanel';
import { DemandPanel } from './DemandPanel';
import { CapacityReportsPanel } from './CapacityReportsPanel';

interface InspectorPanelProps {
  tab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  network: TrafficNetwork;
  snapshot: SimulationSnapshot;
  selection: SelectionTarget | null;
  selectedVehicle: VehicleState | null;
  manualVehicleId: number | null;
  onLoadPreset: (presetId: string) => void;
  onChangeHandedness: (h: DriveHandedness) => void;
  onUpdateNetwork: (updater: (prev: TrafficNetwork) => TrafficNetwork) => void;
  onUpdateRoad: (roadId: string, patch: Partial<RoadSegment>) => void;
  onUpdateRoadSplice: (roadId: string, pts: { x: number; z: number }[]) => void;
  onSetActiveTool?: (tool: EditorTool) => void;
  onUpdateNode: (nodeId: string, patch: Partial<IntersectionNode>) => void;
  onUpdateIsland: (islandId: string, patch: Partial<TrafficIsland>) => void;
  onDeleteSelected: () => void;
  onAddQuickIsland: (nodeId: string, type: IslandType) => void;
  onAutoIslands?: (nodeId: string) => void;
  onUpdateSignalPlan: (nodeId: string, plan: SignalPlan) => void;
  onOptimizeWebster: (nodeId: string) => void;
  onRerandomizeColors: (mode?: VehicleColorMode) => void;
  onSpawnCustomVehicle: (classId: VehicleClassId, takeControl: boolean) => void;
  onToggleManualVehicle: (vehicleId: number | null) => void;
  onCustomizeVehicle: (vehicleId: number, patch: { color?: string; customMaxSpeedKmh?: number; customHeadway?: number }) => void;
  onExportJSON: () => void;
  onImportJSON: (file: File) => void;
  onExportCSV: () => void;
  onExportKML?: (mode: '2d' | '3d') => void;
  onExportKMZ?: (mode: '2d' | '3d') => void;
  onSplitCrossings?: () => void;
  onFocusError?: (err: ModelValidationError) => void;
  activeTool: EditorTool;
  activePlaceable: PlaceableKind;
  riverDraftCount: number;
  onSelectPlaceable: (item: PlaceableKind) => void;
  onFinishRiver: () => void;
  onCancelRiver: () => void;
  onAutoLandscape: () => void;
  onAddRiver: () => void;
  onAddInterchange: () => void;
  onUpdateAsset: (id: string, patch: Partial<StreetAsset>) => void;
  onUpdateProp: (id: string, patch: Partial<EnvProp>) => void;
  onUpdateRiver: (id: string, patch: Partial<RiverPath>) => void;
  siteDisplayMode?: SiteDisplayMode;
  onChangeSiteDisplayMode?: (mode: SiteDisplayMode) => void;
  onOpenGlobePicker?: () => void;
  onAddSlipLane?: (roadId: string) => void;
  onOpenCrossSection?: (roadId: string) => void;
  onUpdateConnector?: (override: ConnectorOverride) => void;
  onResetConnector?: (connectorId: string) => void;
  onRestoreNodeConnectors?: (nodeId: string) => void;
}

const MEDIAN_OPTIONS: { value: MedianType; label: string }[] = [
  { value: 'none', label: 'None (Line)' },
  { value: 'painted', label: 'Painted' },
  { value: 'twltl', label: 'Flush TWLTL' },
  { value: 'raised', label: 'Raised Curb' },
  { value: 'landscaped', label: 'Landscaped' },
];

const CONTROL_OPTIONS: { value: ControlType; label: string }[] = [
  { value: 'signal', label: 'Signal (Pre-timed)' },
  { value: 'actuated', label: 'Signal (Actuated)' },
  { value: 'roundabout', label: 'Roundabout' },
  { value: 'awsc', label: 'All-Way Stop' },
  { value: 'twsc', label: 'Two-Way Stop' },
  { value: 'yield', label: 'Yield / Priority' },
  { value: 'external', label: 'External Entry' },
];

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  tab,
  onTabChange,
  network,
  snapshot,
  selection,
  selectedVehicle,
  manualVehicleId,
  onLoadPreset,
  onChangeHandedness,
  onUpdateNetwork,
  onUpdateRoad,
  onUpdateRoadSplice,
  onSetActiveTool,
  onUpdateNode,
  onUpdateIsland,
  onDeleteSelected,
  onAddQuickIsland,
  onAutoIslands,
  onUpdateSignalPlan,
  onOptimizeWebster,
  onRerandomizeColors,
  onSpawnCustomVehicle,
  onToggleManualVehicle,
  onCustomizeVehicle,
  onExportJSON,
  onImportJSON,
  onExportCSV,
  onExportKML,
  onExportKMZ,
  onSplitCrossings,
  onFocusError,
  activeTool,
  activePlaceable,
  riverDraftCount,
  onSelectPlaceable,
  onFinishRiver,
  onCancelRiver,
  onAutoLandscape,
  onAddRiver,
  onAddInterchange,
  onUpdateAsset,
  onUpdateProp,
  onUpdateRiver,
  siteDisplayMode = 'off',
  onChangeSiteDisplayMode,
  onOpenGlobePicker,
  onAddSlipLane,
  onOpenCrossSection,
  onUpdateConnector,
  onResetConnector,
  onRestoreNodeConnectors,
}) => {
  const isMedianSelected = selection?.kind === 'median';
  const selectedRoad =
    selection?.kind === 'road' || selection?.kind === 'median'
      ? network.roads.find((r) => r.id === selection.id)
      : null;
  const selectedNode = selection?.kind === 'node' ? network.nodes.find((n) => n.id === selection.id) : null;
  const selectedIsland = selection?.kind === 'island' ? network.islands.find((i) => i.id === selection.id) : null;

    const [netSubTab, setNetSubTab] = useState<'scenarios' | 'roads' | 'intersection' | 'structure'>('roads');
  const [demSubTab, setDemSubTab] = useState<'volumes' | 'phases'>('volumes');
  const [arcBow, setArcBow] = useState(0);
  useEffect(() => {
    setArcBow(0);
  }, [selectedRoad?.id]);
  useEffect(() => {
    if (selection?.kind === 'node' || selection?.kind === 'island') setNetSubTab('intersection');
    else if (selection?.kind === 'road' || selection?.kind === 'median') setNetSubTab('roads');
  }, [selection?.kind, selection?.id]);


  const signalNodes = network.nodes.filter(
    (n) => n.controlType === 'signal' || n.controlType === 'actuated',
  );
  const activeSignalNode =
    selectedNode && (selectedNode.controlType === 'signal' || selectedNode.controlType === 'actuated')
      ? selectedNode
      : signalNodes[0] || null;

  const totalMix = VEHICLE_CLASS_LIST.reduce((acc, id) => acc + (network.fleetMix[id] || 0), 0);

  return (
    <aside className="flex h-full w-[388px] shrink-0 flex-col border-l border-slate-200 bg-white">
      {/* Tab Bar */}
      <div className="grid grid-cols-6 border-b border-slate-200 bg-slate-50/70">
                {([
          ['network', 'Network', Network],
          ['demand', 'Demand', GitBranch],
          ['world', 'Environment', Trees],
          ['signals', 'Signals', TrafficCone],
          ['vehicles', 'Vehicles', CarFront],
          ['analysis', 'Reports', BarChart3],
        ] as const).map(([key, label, Icon]) => {

          const active = tab === key;
          return (
            <button
              key={key}
              onClick={() => onTabChange(key)}
              className={`flex items-center justify-center gap-0.5 border-b-2 px-0.5 py-2.5 text-[9.5px] font-medium whitespace-nowrap transition-colors ${
                active
                  ? 'border-slate-900 bg-white text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Icon className="h-3 w-3 shrink-0" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

            {/* Contextual Sub-Tab Bar for Network & Demand */}
      {tab === 'network' && (
        <div className="grid grid-cols-4 border-b border-slate-200 bg-slate-100/80 px-1 py-1 gap-1">
          {([
            ['scenarios', 'Scenarios'],
            ['roads', 'Roads'],
            ['intersection', 'Intersection'],
            ['structure', 'Structure'],
          ] as const).map(([st, lbl]) => (
            <button
              key={st}
              onClick={() => setNetSubTab(st)}
              className={`rounded py-1 text-[10px] font-semibold transition-colors ${
                netSubTab === st ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>
      )}
      {tab === 'demand' && (
        <div className="grid grid-cols-2 border-b border-slate-200 bg-slate-100/80 px-2 py-1 gap-1.5">
          {([
            ['volumes', 'Volumes & Routing'],
            ['phases', 'Analysis Phases'],
          ] as const).map(([st, lbl]) => (
            <button
              key={st}
              onClick={() => setDemSubTab(st)}
              className={`rounded py-1 text-[10.5px] font-semibold transition-colors ${
                demSubTab === st ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>
      )}

      {/* Scrollable Inspector Body */}
      <div className={`flex-1 overflow-y-auto text-xs ${tab === 'demand' || tab === 'analysis' ? '' : 'space-y-5 p-4'}`}>
        {/* ==================== DEMAND TAB (Volumes & Routing / Phases) ==================== */}
        {tab === 'demand' && (
          <DemandPanel
            network={network}
            onUpdateNetwork={onUpdateNetwork}
            onUpdateRoad={onUpdateRoad}
            activeSubTab={demSubTab}
            selectedRoadId={selectedRoad?.id}
          />
        )}

        {/* ==================== NETWORK TAB ==================== */}
        {tab === 'network' && (
          <>


                        {/* ==================== NETWORK TAB ==================== */}
        {tab === 'network' && (
          <>
            {netSubTab === 'scenarios' && (
            <>
            {/* Scenario Presets + Return to User Project */}
            <section className="space-y-2">


              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-slate-900">Scenario Templates</span>
                {network.id.startsWith('preset-') && (
                  <button
                    onClick={() => onLoadPreset('__restore_user_project__')}
                    className="rounded border border-sky-600 bg-sky-600 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-sky-700"
                  >
                    ← Back to My Project
                  </button>
                )}
              </div>
              <div className="grid grid-cols-2 gap-1.5">

                {NETWORK_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => onLoadPreset(p.id)}
                    className={`rounded-md border px-2.5 py-2 text-left text-[11px] font-medium transition-colors ${
                      network.id === p.id
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </section>

            {/* Global Rules: LHD / RHD + Demand */}
            <section className="space-y-3 border-t border-slate-200 pt-4">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-900">Driving Rule</span>
                <div className="flex rounded-md border border-slate-200 bg-slate-100 p-0.5">
                  {(['RHD', 'LHD'] as const).map((h) => (
                    <button
                      key={h}
                      onClick={() => onChangeHandedness(h)}
                      className={`rounded px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        network.handedness === h
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      {h === 'RHD' ? 'Right-Hand' : 'Left-Hand'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[10px] text-slate-600">
                Adjust Demand Multiplier, Peak Hour Factor, and 4-Step demand in the <strong>Demand</strong> tab.
              </div>

              {/* Standard (SADC / MUTCD), Snapping & Auto-Intersect */}
              <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-slate-700">Road Standard</span>
                  <div className="flex rounded border border-slate-200 bg-white p-0.5">
                    {(['SADC', 'MUTCD'] as RoadStandard[]).map((std) => (
                      <button
                        key={std}
                        onClick={() => onUpdateNetwork((n) => ({ ...n, standard: std }))}
                        className={`rounded px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                          (network.standard ?? 'SADC') === std
                            ? 'bg-slate-900 text-white'
                            : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        {std}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-slate-700">Point Snapping</span>
                  <div className="flex rounded border border-slate-200 bg-white p-0.5">
                    {([
                      ['auto', 'Auto'],
                      ['manual', 'Manual'],
                    ] as const).map(([mode, lbl]) => (
                      <button
                        key={mode}
                        onClick={() => onUpdateNetwork((n) => ({ ...n, snapMode: mode }))}
                        className={`rounded px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                          (network.snapMode ?? 'auto') === mode
                            ? 'bg-slate-900 text-white'
                            : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <label className="flex items-center gap-1.5 text-[11px] text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={network.autoIntersect !== false}
                      onChange={(e) =>
                        onUpdateNetwork((n) => ({ ...n, autoIntersect: e.target.checked }))
                      }
                    />
                    Auto-Intersect
                  </label>
                  {onSplitCrossings && (
                    <button
                      onClick={onSplitCrossings}
                      className="flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[10px] font-semibold text-slate-800 hover:bg-slate-100"
                      title="Split any crossing roads into at-grade intersections"
                    >
                      <Split className="h-3 w-3" /> Split Crossings
                    </button>
                  )}
                </div>
              </div>

              {/* Background Map Settings */}
              <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-800">
                    <MapIcon className="h-3.5 w-3.5 text-sky-600" />
                    Background Map
                  </div>
                  {onOpenGlobePicker && (
                    <button
                      onClick={onOpenGlobePicker}
                      className="flex items-center gap-1 rounded border border-sky-300 bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-800 hover:bg-sky-100"
                    >
                      <Globe className="h-3 w-3" /> Pick Globe
                    </button>
                  )}
                </div>
                <select
                  value={network.mapBackground?.provider ?? 'none'}
                  onChange={(e) => {
                    const provider = e.target.value as MapLayerType;
                    onUpdateNetwork((n) => ({
                      ...n,
                      mapBackground: {
                        provider,
                        opacity: n.mapBackground?.opacity ?? 0.68,
                        originLat: n.mapBackground?.originLat ?? -25.7479,
                        originLng: n.mapBackground?.originLng ?? 28.2293,
                        customUrl: n.mapBackground?.customUrl,
                        imageDataUrl: n.mapBackground?.imageDataUrl,
                        imageWidthM: n.mapBackground?.imageWidthM ?? 260,
                        showIn3D: n.mapBackground?.showIn3D ?? true,
                      },
                    }));
                  }}
                  className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-[11px]"
                >
                  {MAP_PROVIDER_LABELS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>

                {network.mapBackground && network.mapBackground.provider !== 'none' && (
                  <div className="space-y-2 pt-1">
                    {network.mapBackground.provider === 'custom' && (
                      <label className="block space-y-0.5">
                        <span className="text-[10px] text-slate-600">XYZ URL Template</span>
                        <input
                          value={network.mapBackground.customUrl ?? ''}
                          placeholder="https://server/{z}/{x}/{y}.png"
                          onChange={(e) =>
                            onUpdateNetwork((n) => ({
                              ...n,
                              mapBackground: { ...n.mapBackground!, customUrl: e.target.value },
                            }))
                          }
                          className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-[10px]"
                        />
                      </label>
                    )}

                    <div className="space-y-0.5">
                      <div className="flex justify-between text-[10px]">
                        <span className="text-slate-600">Opacity</span>
                        <span className="font-mono-num">
                          {Math.round((network.mapBackground.opacity ?? 0.68) * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.1}
                        max={1}
                        step={0.05}
                        value={network.mapBackground.opacity ?? 0.68}
                        onChange={(e) =>
                          onUpdateNetwork((n) => ({
                            ...n,
                            mapBackground: { ...n.mapBackground!, opacity: Number(e.target.value) },
                          }))
                        }
                        className="w-full"
                      />
                    </div>

                    <div className="space-y-0.5">
                      <div className="flex justify-between text-[10px]">
                        <span className="text-slate-600">Lane Scale vs Map</span>
                        <span className="font-mono-num">
                          {(network.mapBackground.laneScaleFactor ?? 1).toFixed(2)}×
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.5}
                        max={2.0}
                        step={0.05}
                        value={network.mapBackground.laneScaleFactor ?? 1}
                        onChange={(e) =>
                          onUpdateNetwork((n) => ({
                            ...n,
                            mapBackground: { ...n.mapBackground!, laneScaleFactor: Number(e.target.value) },
                          }))
                        }
                        className="w-full"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-1.5">
                      <label className="space-y-0.5">
                        <span className="text-[10px] text-slate-600">Origin Lat</span>
                        <input
                          type="number"
                          step={0.001}
                          value={network.mapBackground.originLat}
                          onChange={(e) =>
                            onUpdateNetwork((n) => ({
                              ...n,
                              mapBackground: { ...n.mapBackground!, originLat: Number(e.target.value) },
                            }))
                          }
                          className="font-mono-num w-full rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px]"
                        />
                      </label>
                      <label className="space-y-0.5">
                        <span className="text-[10px] text-slate-600">Origin Lng</span>
                        <input
                          type="number"
                          step={0.001}
                          value={network.mapBackground.originLng}
                          onChange={(e) =>
                            onUpdateNetwork((n) => ({
                              ...n,
                              mapBackground: { ...n.mapBackground!, originLng: Number(e.target.value) },
                            }))
                          }
                          className="font-mono-num w-full rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px]"
                        />
                      </label>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <label className="flex cursor-pointer items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[10px] font-medium text-slate-700 hover:bg-slate-100">
                        <Upload className="h-3 w-3" /> Upload Image
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (!f) return;
                            const rd = new FileReader();
                            rd.onload = () => {
                              onUpdateNetwork((n) => ({
                                ...n,
                                mapBackground: {
                                  ...n.mapBackground!,
                                  imageDataUrl: String(rd.result),
                                },
                              }));
                            };
                            rd.readAsDataURL(f);
                            e.target.value = '';
                          }}
                        />
                      </label>
                      <label className="flex items-center gap-1 text-[10px] text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={network.mapBackground.showIn3D !== false}
                          onChange={(e) =>
                            onUpdateNetwork((n) => ({
                              ...n,
                              mapBackground: { ...n.mapBackground!, showIn3D: e.target.checked },
                            }))
                          }
                        />
                        Show in 3D
                      </label>
                    </div>
                  </div>
                )}
              </div>

              {/* Model Validation Audit (Red-Flag Errors & Warnings) */}
              {(snapshot.errors || []).length > 0 && (
                <div className="space-y-1.5 rounded-lg border border-rose-200 bg-rose-50/70 p-2.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-rose-900">
                    <AlertTriangle className="h-3.5 w-3.5 text-rose-600" />
                    Model Audit ({(snapshot.errors || []).length})
                  </div>
                  <div className="max-h-36 space-y-1 overflow-y-auto pr-0.5">
                    {(snapshot.errors || []).map((err) => (
                      <button
                        key={err.id}
                        onClick={() => onFocusError?.(err)}
                        className={`w-full rounded border px-2 py-1.5 text-left text-[10px] transition-colors ${
                          err.severity === 'error'
                            ? 'border-rose-200 bg-white hover:bg-rose-50'
                            : 'border-amber-200 bg-white hover:bg-amber-50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span
                            className={`font-semibold ${
                              err.severity === 'error' ? 'text-rose-800' : 'text-amber-800'
                            }`}
                          >
                            {err.title}
                          </span>
                          <span className="text-[9px] uppercase text-slate-400">{err.severity}</span>
                        </div>
                        <div className="mt-0.5 text-[10px] leading-snug text-slate-600">
                          {err.message}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </section>

                        </>
            )}

                        </>
            )}

            {/* Selected Road / Median Editor */}
            {netSubTab === 'roads' && selectedRoad && (
              <section className="space-y-3 border-t border-slate-200 pt-4">


                {isMedianSelected && (
                  <div className="flex items-center justify-between rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-[11px] font-semibold text-blue-900">
                    <span>Median Selected — Drag blue edge handles to resize</span>
                    <button
                      onClick={() => onUpdateRoad(selectedRoad.id, { medianType: 'none', medianWidth: 0 })}
                      className="rounded border border-rose-200 bg-white px-1.5 py-0.5 text-[10px] text-rose-600 hover:bg-rose-50"
                    >
                      Remove
                    </button>
                  </div>
                )}
                <div className="flex items-end gap-2">
                  <label className="flex-1 space-y-1">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                      Street Name
                    </span>
                    <input
                      value={selectedRoad.name}
                      onChange={(e) => onUpdateRoad(selectedRoad.id, { name: e.target.value })}
                      placeholder="Enter street name..."
                      className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-900 focus:border-emerald-600 focus:outline-none"
                    />
                  </label>
                  <button
                    onClick={onDeleteSelected}
                    className="mb-0.5 rounded p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    title="Delete road"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                                    <label className="space-y-1">
                    <span className="text-[11px] text-slate-500">Lanes Forward</span>
                    <input
                      type="number"
                      min={0}
                      max={30}
                      value={selectedRoad.lanesForward}
                      onChange={(e) => {
                        const val = Math.max(0, Math.min(30, Number(e.target.value)));
                        const safeVal = val === 0 && selectedRoad.lanesBackward === 0 ? 1 : val;
                        onUpdateRoad(selectedRoad.id, {
                          lanesForward: safeVal,
                          laneConfigsForward: selectedRoad.laneConfigsForward?.slice(0, safeVal),
                          laneMovementsForward: selectedRoad.laneMovementsForward?.slice(0, safeVal),
                          oneWay:
                            safeVal === 0
                              ? 'backward'
                              : selectedRoad.lanesBackward === 0
                                ? 'forward'
                                : 'none',
                        });
                      }}
                      className="font-mono-num w-full rounded border border-slate-200 px-2 py-1 text-xs"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-500">Lanes Reverse</span>
                    <input
                      type="number"
                      min={0}
                      max={30}
                      value={selectedRoad.lanesBackward}
                      onChange={(e) => {
                        const val = Math.max(0, Math.min(30, Number(e.target.value)));
                        const safeVal = val === 0 && selectedRoad.lanesForward === 0 ? 1 : val;
                        onUpdateRoad(selectedRoad.id, {
                          lanesBackward: safeVal,
                          laneConfigsBackward: selectedRoad.laneConfigsBackward?.slice(0, safeVal),
                          laneMovementsBackward: selectedRoad.laneMovementsBackward?.slice(0, safeVal),
                          oneWay:
                            safeVal === 0
                              ? 'forward'
                              : selectedRoad.lanesForward === 0
                                ? 'backward'
                                : 'none',
                        });
                      }}
                      className="font-mono-num w-full rounded border border-slate-200 px-2 py-1 text-xs"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-500">Lane Width (m)</span>
                    <input
                      type="number"
                      min={2.8}
                      max={4.2}
                      step={0.1}
                      value={selectedRoad.laneWidth}
                      onChange={(e) =>
                        onUpdateRoad(selectedRoad.id, {
                          laneWidth: Math.max(2.8, Math.min(4.2, Number(e.target.value))),
                        })
                      }
                      className="font-mono-num w-full rounded border border-slate-200 px-2 py-1 text-xs"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-500">Speed Limit (km/h)</span>
                    <input
                      type="number"
                      min={20}
                      max={100}
                      step={5}
                      value={selectedRoad.speedLimitKmh}
                      onChange={(e) =>
                        onUpdateRoad(selectedRoad.id, {
                          speedLimitKmh: Math.max(20, Math.min(100, Number(e.target.value))),
                        })
                      }
                      className="font-mono-num w-full rounded border border-slate-200 px-2 py-1 text-xs"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-500">One-Way</span>
                    <select
                      value={selectedRoad.oneWay ?? 'none'}
                      onChange={(e) =>
                        onUpdateRoad(selectedRoad.id, {
                          oneWay: e.target.value as 'none' | 'forward' | 'backward',
                        })
                      }
                      className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-xs"
                    >
                      <option value="none">Two-Way</option>
                      <option value="forward">Forward Only</option>
                      <option value="backward">Reverse Only</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-500">Road Capacity (vph)</span>
                    <input
                      type="number"
                      min={100}
                      max={10000}
                      step={50}
                      value={selectedRoad.capacityVph ?? 1800 * Math.max(selectedRoad.lanesForward, selectedRoad.lanesBackward)}
                      onChange={(e) =>
                        onUpdateRoad(selectedRoad.id, {
                          capacityVph: Math.max(100, Number(e.target.value)),
                        })
                      }
                      className="font-mono-num w-full rounded border border-slate-200 px-2 py-1 text-xs"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-500">Shoulder (m)</span>
                    <input
                      type="number"
                      min={0}
                      max={5}
                      step={0.1}
                      value={selectedRoad.shoulderWidth ?? 0.6}
                      onChange={(e) =>
                        onUpdateRoad(selectedRoad.id, {
                          shoulderWidth: Math.max(0, Math.min(5, Number(e.target.value))),
                        })
                      }
                      className="font-mono-num w-full rounded border border-slate-200 px-2 py-1 text-xs"
                    />
                  </label>
                </div>

                {/* Shoulder Edges & Median/Inner Shoulder */}
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-0.5">
                    <span className="text-[10px] text-slate-500">Shoulder Side</span>
                    <select
                      value={selectedRoad.shoulderSide ?? 'both'}
                      onChange={(e) =>
                        onUpdateRoad(selectedRoad.id, { shoulderSide: e.target.value as SideOption })
                      }
                      className="w-full rounded border border-slate-200 bg-white px-1.5 py-1 text-[10px]"
                    >
                      <option value="both">Both Outer Edges</option>
                      <option value="left">Left Outer Only</option>
                      <option value="right">Right Outer Only</option>
                      <option value="none">None</option>
                    </select>
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[10px] text-slate-500">Median Shoulder (m)</span>
                    <input
                      type="number"
                      min={0}
                      max={4}
                      step={0.1}
                      value={selectedRoad.medianShoulderWidth ?? 0}
                      onChange={(e) =>
                        onUpdateRoad(selectedRoad.id, {
                          medianShoulderWidth: Math.max(0, Math.min(4, Number(e.target.value))),
                        })
                      }
                      className="font-mono-num w-full rounded border border-slate-200 bg-white px-1.5 py-1 text-[10px]"
                    />
                  </label>
                </div>

                {/* Curb & Median Placement */}
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-0.5">
                    <span className="text-[10px] text-slate-500">Curb Side</span>
                    <select
                      value={selectedRoad.curbSide ?? 'both'}
                      onChange={(e) =>
                        onUpdateRoad(selectedRoad.id, { curbSide: e.target.value as SideOption })
                      }
                      className="w-full rounded border border-slate-200 bg-white px-1.5 py-1 text-[10px]"
                    >
                      <option value="both">Both Sides</option>
                      <option value="left">Left Only</option>
                      <option value="right">Right Only</option>
                      <option value="none">None</option>
                    </select>
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[10px] text-slate-500">Median Position</span>
                    <select
                      value={selectedRoad.medianSide ?? 'center'}
                      onChange={(e) =>
                        onUpdateRoad(selectedRoad.id, {
                          medianSide: e.target.value as 'center' | 'left' | 'right',
                        })
                      }
                      className="w-full rounded border border-slate-200 bg-white px-1.5 py-1 text-[10px]"
                    >
                      <option value="center">Center</option>
                      <option value="left">Left Offset</option>
                      <option value="right">Right Offset</option>
                    </select>
                  </label>
                </div>

                {/* Road Surface Texture & Movable Stop Line Offsets */}
                <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                  <div className="text-[11px] font-semibold text-slate-800">
                    Surface &amp; Stop Lines
                  </div>
                  <div className="grid grid-cols-4 gap-1">
                    {([
                      ['tarmac', 'Tarmac'],
                      ['concrete', 'Concrete'],
                      ['brick', 'Brick'],
                      ['gravel', 'Gravel'],
                    ] as [RoadSurfaceTexture, string][]).map(([tex, lbl]) => (
                      <button
                        key={tex}
                        onClick={() => onUpdateRoad(selectedRoad.id, { surfaceTexture: tex })}
                        className={`rounded border px-1 py-1 text-[10px] font-medium transition-colors ${
                          (selectedRoad.surfaceTexture ?? 'tarmac') === tex
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                  <label className="flex items-center justify-between text-[10px] text-slate-600">
                    <span>Lane Divider Style</span>
                    <select
                      value={selectedRoad.laneDividerStyle ?? 'broken'}
                      onChange={(e) =>
                        onUpdateRoad(selectedRoad.id, {
                          laneDividerStyle: e.target.value as RoadSegment['laneDividerStyle'],
                        })
                      }
                      className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px]"
                    >
                      <option value="broken">Broken Line</option>
                      <option value="solid">Single Solid</option>
                      <option value="double_solid">Double Solid</option>
                      <option value="double_mixed_left">Solid L / Broken R</option>
                      <option value="double_mixed_right">Broken L / Solid R</option>
                    </select>
                  </label>
                  <div className="grid grid-cols-2 gap-2 pt-0.5">
                    <label className="space-y-0.5">
                      <div className="flex justify-between text-[10px]">
                        <span className="text-slate-600">Stop Line From</span>
                        <span className="font-mono-num">{(selectedRoad.stopLineOffsetFrom ?? 0).toFixed(1)}m</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={18}
                        step={0.5}
                        value={selectedRoad.stopLineOffsetFrom ?? 0}
                        onChange={(e) =>
                          onUpdateRoad(selectedRoad.id, { stopLineOffsetFrom: Number(e.target.value) })
                        }
                        className="w-full"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <div className="flex justify-between text-[10px]">
                        <span className="text-slate-600">Stop Line To</span>
                        <span className="font-mono-num">{(selectedRoad.stopLineOffsetTo ?? 0).toFixed(1)}m</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={18}
                        step={0.5}
                        value={selectedRoad.stopLineOffsetTo ?? 0}
                        onChange={(e) =>
                          onUpdateRoad(selectedRoad.id, { stopLineOffsetTo: Number(e.target.value) })
                        }
                        className="w-full"
                      />
                    </label>
                  </div>
                </div>

                {/* Median Controls */}
                <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-slate-800">Road Median</span>
                    <button
                      onClick={() =>
                        onUpdateRoad(selectedRoad.id, autoConfigureRoadMedian(selectedRoad))
                      }
                      className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-700 hover:bg-slate-100"
                      title="Auto-configure median width, radius, and landscaping"
                    >
                      Auto
                    </button>
                  </div>
                  <select
                    value={selectedRoad.medianType}
                    onChange={(e) => {
                      const mt = e.target.value as MedianType;
                      onUpdateRoad(selectedRoad.id, {
                        medianType: mt,
                        medianWidth:
                          mt === 'none'
                            ? 0
                            : mt === 'painted'
                              ? 0.6
                              : Math.max(1.8, selectedRoad.medianWidth || 2.4),
                      });
                    }}
                    className="w-full rounded border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-800"
                  >
                    {MEDIAN_OPTIONS.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                  {selectedRoad.medianType !== 'none' && (
                    <>
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-slate-600">Median Width</span>
                          <div className="flex items-center gap-1">
                            <input
                              type="number"
                              min={0.4}
                              max={15.0}
                              step={0.1}
                              value={Number(selectedRoad.medianWidth.toFixed(1))}
                              onChange={(e) =>
                                onUpdateRoad(selectedRoad.id, {
                                  medianWidth: Math.max(0.4, Math.min(15.0, Number(e.target.value) || 0.4)),
                                })
                              }
                              className="font-mono-num w-14 rounded border border-slate-200 bg-white px-1 py-0.5 text-right text-[11px] text-slate-900"
                            />
                            <span className="text-[10px] text-slate-500">m</span>
                          </div>
                        </div>
                        <input
                          type="range"
                          min={0.4}
                          max={15.0}
                          step={0.1}
                          value={Math.min(15.0, selectedRoad.medianWidth)}
                          onChange={(e) =>
                            onUpdateRoad(selectedRoad.id, { medianWidth: Number(e.target.value) })
                          }
                          className="w-full"
                        />
                        {selectedRoad.medianProfile && selectedRoad.medianProfile.length > 0 && (
                          <div className="flex items-center justify-between pt-0.5 text-[10px]">
                            <span className="text-slate-500">
                              Custom taper ({selectedRoad.medianProfile.length} pts)
                            </span>
                            <button
                              onClick={() =>
                                onUpdateRoad(selectedRoad.id, {
                                  medianProfile: undefined,
                                  medianHandleTs: undefined,
                                })
                              }
                              className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 font-medium text-amber-800 hover:bg-amber-100"
                            >
                              Reset Taper
                            </button>
                          </div>
                        )}
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-1">
                          <div className="flex justify-between text-[10px]">
                            <span className="text-slate-600">Bullnose R</span>
                            <span className="font-mono-num text-slate-900">
                              {(selectedRoad.medianEndRadius ?? 1.0).toFixed(1)}m
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0.4}
                            max={7.5}
                            step={0.2}
                            value={Math.min(7.5, selectedRoad.medianEndRadius ?? 1.0)}
                            onChange={(e) =>
                              onUpdateRoad(selectedRoad.id, {
                                medianEndRadius: Number(e.target.value),
                              })
                            }
                            className="w-full"
                          />
                        </div>
                        <label className="space-y-0.5">
                          <span className="text-[10px] text-slate-600">Landscaping</span>
                          <select
                            value={
                              selectedRoad.medianLandscaping ??
                              (selectedRoad.medianType === 'landscaped' ? 'mixed' : 'none')
                            }
                            onChange={(e) =>
                              onUpdateRoad(selectedRoad.id, {
                                medianLandscaping: e.target.value as LandscapingStyle,
                              })
                            }
                            className="w-full rounded border border-slate-200 bg-white px-1.5 py-1 text-[10px]"
                          >
                            <option value="none">None</option>
                            <option value="grass">Grass</option>
                            <option value="bushes">Bushes</option>
                            <option value="trees">Trees</option>
                            <option value="mixed">Mixed</option>
                          </select>
                        </label>
                      </div>
                    </>
                  )}
                </div>

                                {/* Per-Lane Configuration (Per-Approach Dropdown + Yellow Highlight Toggle) */}
                {(() => {
                  const hl = network.highlightedLane;
                  const hlEnabled = hl !== null && hl !== undefined;
                  const selFwdIdx =
                    hl && hl.roadId === selectedRoad.id && hl.dir === 'forward'
                      ? Math.min(Math.max(0, selectedRoad.lanesForward - 1), hl.laneIndex)
                      : 0;
                  const selBwdIdx =
                    hl && hl.roadId === selectedRoad.id && hl.dir === 'backward'
                      ? Math.min(Math.max(0, selectedRoad.lanesBackward - 1), hl.laneIndex)
                      : 0;

                  const setSelectedLane = (dir: 'forward' | 'backward', idx: number, forceShow = true) => {
                    onUpdateNetwork((n) => ({
                      ...n,
                      highlightedLane:
                        forceShow || n.highlightedLane !== null
                          ? { roadId: selectedRoad.id, dir, laneIndex: idx }
                          : null,
                    }));
                  };

                  const updateLaneCfg = (
                    dir: 'forward' | 'backward',
                    laneIdx: number,
                    patch: Partial<LaneConfig>,
                  ) => {
                    const count =
                      dir === 'forward' ? selectedRoad.lanesForward : selectedRoad.lanesBackward;
                    const existing =
                      dir === 'forward'
                        ? selectedRoad.laneConfigsForward
                        : selectedRoad.laneConfigsBackward;
                    const nextArr: LaneConfig[] = Array.from({ length: count }, (_, i) => ({
                      ...(existing?.[i] || {}),
                    }));
                    nextArr[laneIdx] = { ...nextArr[laneIdx], ...patch };
                    onUpdateRoad(
                      selectedRoad.id,
                      dir === 'forward'
                        ? { laneConfigsForward: nextArr }
                        : { laneConfigsBackward: nextArr },
                    );
                  };

                  const renderApproachLaneEditor = (
                    dir: 'forward' | 'backward',
                    laneCount: number,
                    activeIdx: number,
                  ) => {
                    if (laneCount <= 0) return null;
                    const cfgs =
                      dir === 'forward'
                        ? selectedRoad.laneConfigsForward
                        : selectedRoad.laneConfigsBackward;
                    const idx = Math.max(0, Math.min(laneCount - 1, activeIdx));
                    const cfg = cfgs?.[idx] || {};
                    const isThisHighlighted =
                      hlEnabled && hl?.roadId === selectedRoad.id && hl?.dir === dir && hl?.laneIndex === idx;

                    return (
                      <div key={dir} className="space-y-1.5 rounded border border-slate-200 bg-white p-2">
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="text-[10.5px] font-semibold text-slate-800">
                            {dir === 'forward' ? 'Forward Approach' : 'Reverse Approach'}
                          </span>
                          <select
                            value={idx}
                            onChange={(e) => setSelectedLane(dir, Number(e.target.value), true)}
                            className={`rounded border px-2 py-0.5 font-mono-num text-[10.5px] font-bold ${
                              isThisHighlighted
                                ? 'border-amber-500 bg-amber-100 text-amber-950'
                                : 'border-slate-300 bg-slate-50 text-slate-800'
                            }`}
                          >
                            {Array.from({ length: laneCount }, (_, i) => (
                              <option key={i} value={i}>
                                L{i + 1}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <select
                            value={cfg.control ?? 'open'}
                            onChange={(e) =>
                              updateLaneCfg(dir, idx, { control: e.target.value as LaneControlType })
                            }
                            className="min-w-0 flex-1 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px]"
                          >
                            <option value="open">Open</option>
                            <option value="turn_bay">Turn Bay</option>
                            <option value="signal">Signalized</option>
                            <option value="stop">Stop (R1)</option>
                            <option value="yield">Yield (R2)</option>
                            <option value="bus_only">Bus Only</option>
                            <option value="bike">Bike Lane</option>
                            <option value="hov">HOV</option>
                            <option value="closed">Closed</option>
                          </select>
                          <select
                            value={cfg.signalCode ?? 'auto'}
                            onChange={(e) =>
                              updateLaneCfg(dir, idx, { signalCode: e.target.value as 'auto' | SignalCode })
                            }
                            className="w-16 shrink-0 rounded border border-slate-200 bg-white px-1 py-0.5 font-mono-num text-[10px] font-semibold"
                          >
                            <option value="auto">Auto</option>
                            <option value="G">G (Full)</option>
                            <option value="g">g (Restr)</option>
                            <option value="Y">Y (Yel)</option>
                            <option value="R">R (Red)</option>
                          </select>
                        </div>

                        <div className="grid grid-cols-3 gap-1">
                          <label className="space-y-0.5">
                            <span className="text-[9px] text-slate-500">Width m</span>
                            <input
                              type="number"
                              min={2.2}
                              max={4.8}
                              step={0.1}
                              value={cfg.width ?? selectedRoad.laneWidth}
                              onChange={(e) =>
                                updateLaneCfg(dir, idx, {
                                  width: Math.max(2.2, Math.min(4.8, Number(e.target.value))),
                                })
                              }
                              className="font-mono-num w-full rounded border border-slate-200 px-1 py-0.5 text-[10px]"
                            />
                          </label>
                          <label className="space-y-0.5">
                            <span className="text-[9px] text-slate-500">Storage m</span>
                            <input
                              type="number"
                              min={0}
                              max={60}
                              step={2}
                              value={cfg.storageLength ?? 0}
                              onChange={(e) =>
                                updateLaneCfg(dir, idx, {
                                  storageLength: Math.max(0, Math.min(60, Number(e.target.value))),
                                })
                              }
                              className="font-mono-num w-full rounded border border-slate-200 px-1 py-0.5 text-[10px]"
                            />
                          </label>
                          <label className="space-y-0.5">
                            <span className="text-[9px] text-slate-500">Speed</span>
                            <input
                              type="number"
                              min={20}
                              max={120}
                              step={5}
                              value={cfg.speedLimitKmh ?? selectedRoad.speedLimitKmh}
                              onChange={(e) =>
                                updateLaneCfg(dir, idx, {
                                  speedLimitKmh: Math.max(20, Math.min(120, Number(e.target.value))),
                                })
                              }
                              className="font-mono-num w-full rounded border border-slate-200 px-1 py-0.5 text-[10px]"
                            />
                          </label>
                        </div>

                        <div className="grid grid-cols-3 gap-1">
                          <label className="space-y-0.5">
                            <span className="text-[9px] text-slate-500">Lane ID</span>
                            <input
                              type="text"
                              value={cfg.laneId ?? `L${idx + 1}`}
                              onChange={(e) => updateLaneCfg(dir, idx, { laneId: e.target.value })}
                              className="font-mono-num w-full rounded border border-slate-200 px-1 py-0.5 text-[10px]"
                            />
                          </label>
                          <label className="space-y-0.5">
                            <span className="text-[9px] text-slate-500">Config</span>
                            <select
                              value={cfg.laneKind ?? 'full'}
                              onChange={(e) => updateLaneCfg(dir, idx, { laneKind: e.target.value as LaneConfigKind })}
                              className="w-full rounded border border-slate-200 bg-white px-1 py-0.5 text-[9.5px]"
                            >
                              <option value="full">Full Len</option>
                              <option value="short">Short</option>
                              <option value="short_parking">Short+Pkg</option>
                            </select>
                          </label>
                          <label className="space-y-0.5">
                            <span className="text-[9px] text-slate-500">Type</span>
                            <select
                              value={cfg.laneType ?? 'normal'}
                              onChange={(e) => updateLaneCfg(dir, idx, { laneType: e.target.value as LaneTypeKind })}
                              className="w-full rounded border border-slate-200 bg-white px-1 py-0.5 text-[9.5px]"
                            >
                              <option value="normal">Normal</option>
                              <option value="slip_low">Slip (Low)</option>
                              <option value="slip_high">Slip (High)</option>
                            </select>
                          </label>
                        </div>

                        <div className="grid grid-cols-2 gap-1">
                          <label className="space-y-0.5">
                            <span className="text-[9px] text-slate-500">Lane Len (m)</span>
                            <input
                              type="number"
                              min={5}
                              max={500}
                              step={5}
                              value={cfg.laneLengthM ?? 60}
                              onChange={(e) => updateLaneCfg(dir, idx, { laneLengthM: Number(e.target.value) })}
                              className="font-mono-num w-full rounded border border-slate-200 px-1 py-0.5 text-[10px]"
                            />
                          </label>
                          <label className="space-y-0.5">
                            <span className="text-[9px] text-slate-500">Base Sat (pcu/h)</span>
                            <input
                              type="number"
                              min={800}
                              max={2400}
                              step={50}
                              value={cfg.baseSatFlow ?? 1900}
                              onChange={(e) => updateLaneCfg(dir, idx, { baseSatFlow: Number(e.target.value) })}
                              className="font-mono-num w-full rounded border border-slate-200 px-1 py-0.5 text-[10px]"
                            />
                          </label>
                        </div>

                        <label className="flex items-center gap-1.5 text-[9.5px] text-slate-600 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(cfg.excludeFromSignalAnalysis)}
                            onChange={(e) =>
                              updateLaneCfg(dir, idx, { excludeFromSignalAnalysis: e.target.checked })
                            }
                          />
                          Exclude slip/bypass from signal analysis
                        </label>
                      </div>
                    );
                  };

                  return (
                    <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] font-semibold text-slate-800">
                          Per-Lane Configuration
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() =>
                              onUpdateNetwork((n) => ({
                                ...n,
                                highlightedLane: n.highlightedLane
                                  ? null
                                  : {
                                      roadId: selectedRoad.id,
                                      dir: selectedRoad.lanesForward > 0 ? 'forward' : 'backward',
                                      laneIndex: 0,
                                    },
                              }))
                            }
                            className={`rounded border px-1.5 py-0.5 text-[9.5px] font-semibold ${
                              hlEnabled
                                ? 'border-amber-500 bg-amber-400 text-slate-950'
                                : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-100'
                            }`}
                            title="Toggle yellow lane highlight on the 2D road"
                          >
                            {hlEnabled ? 'Highlight ON' : 'Highlight OFF'}
                          </button>
                          {(selectedRoad.laneConfigsForward || selectedRoad.laneConfigsBackward) && (
                            <button
                              onClick={() =>
                                onUpdateRoad(selectedRoad.id, {
                                  laneConfigsForward: undefined,
                                  laneConfigsBackward: undefined,
                                })
                              }
                              className="flex items-center gap-0.5 text-[10px] font-medium text-slate-500 hover:text-slate-900"
                            >
                              <RotateCcw className="h-2.5 w-2.5" /> Reset
                            </button>
                          )}
                        </div>
                      </div>
                      {renderApproachLaneEditor('forward', selectedRoad.lanesForward, selFwdIdx)}
                      {renderApproachLaneEditor('backward', selectedRoad.lanesBackward, selBwdIdx)}
                    </div>
                  );
                })()}


                              </section>
            )}

            {netSubTab === 'structure' && selectedRoad && (
              <section className="space-y-3">
                              </section>
            )}

            {netSubTab === 'structure' && selectedRoad && (
              <section className="space-y-3">
                {/* Structure, Street Lighting, Guardrails & Storm Drainage */}
                <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                  <div className="text-[11px] font-semibold text-slate-800">
                    Structure, Lighting & Drainage
                  </div>


                  <div className="grid grid-cols-2 gap-2">
                    <label className="space-y-0.5">
                      <span className="text-[10px] text-slate-600">Structure</span>
                      <select
                        value={selectedRoad.structureType ?? 'grade'}
                        onChange={(e) =>
                          onUpdateRoad(selectedRoad.id, {
                            structureType: e.target.value as RoadStructureType,
                          })
                        }
                        className="w-full rounded border border-slate-200 bg-white px-1.5 py-1 text-[10px]"
                      >
                        <option value="grade">At-Grade</option>
                        <option value="bridge">Bridge</option>
                        <option value="overpass">Overpass</option>
                        <option value="culvert">Box Culvert</option>
                      </select>
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[10px] text-slate-600">Street Lighting</span>
                      <select
                        value={selectedRoad.streetLighting ?? 'none'}
                        onChange={(e) =>
                          onUpdateRoad(selectedRoad.id, {
                            streetLighting: e.target.value as RoadLightingType,
                          })
                        }
                        className="w-full rounded border border-slate-200 bg-white px-1.5 py-1 text-[10px]"
                      >
                        <option value="none">None</option>
                        <option value="solar">Solar LED</option>
                        <option value="cobra">Cobra Head</option>
                        <option value="double">Double Blvd</option>
                        <option value="pedestrian">Pedestrian</option>
                      </select>
                    </label>
                  </div>

                  {(selectedRoad.structureType === 'bridge' ||
                    selectedRoad.structureType === 'overpass') && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[10px]">
                        <span className="text-slate-600">Deck Elevation</span>
                        <span className="font-mono-num text-slate-900">
                          {(selectedRoad.elevation ?? 5.0).toFixed(1)} m
                        </span>
                      </div>
                      <input
                        type="range"
                        min={2.5}
                        max={10}
                        step={0.5}
                        value={selectedRoad.elevation ?? 5.0}
                        onChange={(e) =>
                          onUpdateRoad(selectedRoad.id, { elevation: Number(e.target.value) })
                        }
                        className="w-full"
                      />
                    </div>
                  )}

                  {selectedRoad.streetLighting && selectedRoad.streetLighting !== 'none' && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[10px]">
                        <span className="text-slate-600">Light Pole Spacing</span>
                        <span className="font-mono-num text-slate-900">
                          {selectedRoad.lightingSpacing ?? 22} m
                        </span>
                      </div>
                      <input
                        type="range"
                        min={12}
                        max={40}
                        step={2}
                        value={selectedRoad.lightingSpacing ?? 22}
                        onChange={(e) =>
                          onUpdateRoad(selectedRoad.id, { lightingSpacing: Number(e.target.value) })
                        }
                        className="w-full"
                      />
                    </div>
                  )}

                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    <button
                      onClick={() =>
                        onUpdateRoad(selectedRoad.id, {
                          guardrailsLeft: !selectedRoad.guardrailsLeft,
                        })
                      }
                      className={`rounded border px-2 py-0.5 text-[10px] font-medium ${
                        selectedRoad.guardrailsLeft
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-200 bg-white text-slate-600'
                      }`}
                    >
                      Guardrail L
                    </button>
                    <button
                      onClick={() =>
                        onUpdateRoad(selectedRoad.id, {
                          guardrailsRight: !selectedRoad.guardrailsRight,
                        })
                      }
                      className={`rounded border px-2 py-0.5 text-[10px] font-medium ${
                        selectedRoad.guardrailsRight
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-200 bg-white text-slate-600'
                      }`}
                    >
                      Guardrail R
                    </button>
                    <button
                      onClick={() =>
                        onUpdateRoad(selectedRoad.id, {
                          stormDrains: !selectedRoad.stormDrains,
                        })
                      }
                      className={`rounded border px-2 py-0.5 text-[10px] font-medium ${
                        selectedRoad.stormDrains
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-200 bg-white text-slate-600'
                      }`}
                    >
                      Storm Drains
                    </button>
                    {(selectedRoad.structureType === 'bridge' ||
                      selectedRoad.structureType === 'overpass') && (
                      <button
                        onClick={() =>
                          onUpdateRoad(selectedRoad.id, {
                            bridgeParapet: selectedRoad.bridgeParapet === false,
                          })
                        }
                        className={`rounded border px-2 py-0.5 text-[10px] font-medium ${
                          selectedRoad.bridgeParapet !== false
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-200 bg-white text-slate-600'
                        }`}
                      >
                        Parapets
                      </button>
                    )}
                  </div>
                </div>

                              </section>
            )}

            {/* Lane Movement Arrows (Inside Intersection Sub-Tab) */}
            {netSubTab === 'intersection' && selectedRoad && (
              <section className="space-y-3">
                {/* Per-Lane Movement Arrows Selector */}
                {(() => {
                  const fromNode = network.nodes.find((n) => n.id === selectedRoad.fromNodeId);

                  const toNode = network.nodes.find((n) => n.id === selectedRoad.toNodeId);
                  const hasCustom =
                    (selectedRoad.laneMovementsForward && selectedRoad.laneMovementsForward.length > 0) ||
                    (selectedRoad.laneMovementsBackward && selectedRoad.laneMovementsBackward.length > 0);

                  const toggleMovement = (dir: 'forward' | 'backward', laneIdx: number, mv: TurnMovement) => {
                    const current = getAllLaneMovements(selectedRoad, dir, network.handedness);
                    const row = current[laneIdx] || ['T'];
                    let nextRow: TurnMovement[];
                    if (row.includes(mv)) {
                      if (row.length <= 1) return; // keep at least 1 active movement per lane
                      nextRow = row.filter((m) => m !== mv);
                    } else {
                      nextRow = (['L', 'T', 'R'] as TurnMovement[]).filter((m) => m === mv || row.includes(m));
                    }
                    const nextArr = current.map((r, i) => (i === laneIdx ? nextRow : r));
                    onUpdateRoad(
                      selectedRoad.id,
                      dir === 'forward'
                        ? { laneMovementsForward: nextArr }
                        : { laneMovementsBackward: nextArr },
                    );
                  };

                  const renderApproach = (dir: 'forward' | 'backward', destName: string, laneCount: number) => {
                    // Display lanes left-to-right from the driver's perspective approaching the intersection
                    const laneOrder =
                      network.handedness === 'RHD'
                        ? Array.from({ length: laneCount }, (_, i) => i) // inner(left) -> outer(right)
                        : Array.from({ length: laneCount }, (_, i) => laneCount - 1 - i); // outer(left) -> inner(right)
                    return (
                      <div key={dir} className="space-y-1.5">
                        <div className="flex items-center justify-between text-[10px] text-slate-500">
                          <span className="truncate font-medium text-slate-600">
                            {dir === 'forward' ? 'Fwd' : 'Rev'} → {destName}
                          </span>
                          <span className="font-mono-num shrink-0">{laneCount}L</span>
                        </div>
                        <div className="space-y-1">
                          {laneOrder.map((laneIdx) => {
                            const allowed = getLaneAllowedMovements(
                              selectedRoad,
                              dir,
                              laneIdx,
                              network.handedness,
                            );
                            const tag =
                              laneCount === 1
                                ? 'All'
                                : laneIdx === 0
                                  ? 'Inner'
                                  : laneIdx === laneCount - 1
                                    ? 'Curb'
                                    : `L${laneIdx + 1}`;
                            return (
                              <div
                                key={laneIdx}
                                className="flex items-center justify-between gap-1.5 rounded border border-slate-200 bg-white px-2 py-1"
                              >
                                <span className="w-10 shrink-0 text-[10px] font-medium text-slate-500">
                                  {tag}
                                </span>
                                <div className="flex flex-1 gap-1">
                                  {([
                                    ['L', CornerUpLeft, 'Left Turn'],
                                    ['T', ArrowUp, 'Through'],
                                    ['R', CornerUpRight, 'Right Turn'],
                                  ] as const).map(([mv, Icon, label]) => {
                                    const active = allowed.includes(mv);
                                    return (
                                      <button
                                        key={mv}
                                        onClick={() => toggleMovement(dir, laneIdx, mv)}
                                        title={`${label} (${active ? 'Allowed' : 'Blocked'})`}
                                        className={`flex flex-1 items-center justify-center gap-0.5 rounded border py-0.5 text-[10px] font-semibold transition-colors ${
                                          active
                                            ? 'border-slate-900 bg-slate-900 text-white'
                                            : 'border-slate-200 bg-slate-50 text-slate-400 hover:bg-slate-100 hover:text-slate-700'
                                        }`}
                                      >
                                        <Icon className="h-3 w-3" />
                                        <span>{mv}</span>
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  };

                  return (
                    <div className="space-y-2.5 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-slate-800">
                          Lane Movement Arrows
                        </span>
                        {hasCustom && (
                          <button
                            onClick={() =>
                              onUpdateRoad(selectedRoad.id, {
                                laneMovementsForward: undefined,
                                laneMovementsBackward: undefined,
                              })
                            }
                            className="flex items-center gap-0.5 text-[10px] font-medium text-slate-500 hover:text-slate-900"
                            title="Reset lane arrows to default"
                          >
                            <RotateCcw className="h-2.5 w-2.5" /> Reset
                          </button>
                        )}
                      </div>
                      {toNode && toNode.controlType !== 'external' &&
                        renderApproach('forward', toNode.name, selectedRoad.lanesForward)}
                      {fromNode && fromNode.controlType !== 'external' &&
                        renderApproach('backward', fromNode.name, selectedRoad.lanesBackward)}
                      {(!toNode || toNode.controlType === 'external') &&
                        (!fromNode || fromNode.controlType === 'external') && (
                          <div className="text-[10px] text-slate-500">
                            Connect to an intersection to configure movement arrows.
                          </div>
                        )}
                    </div>
                  );
                })()}

                              </section>
            )}

            {netSubTab === 'roads' && selectedRoad && (
              <section className="space-y-3">
                {/* Approach Volume & Splits */}
                <div className="grid grid-cols-3 gap-2">

                  <label className="space-y-1">
                    <span className="text-[10px] text-slate-500">Vol Fwd (vph)</span>
                    <input
                      type="number"
                      min={0}
                      max={4000}
                      step={20}
                      value={selectedRoad.volumeForward}
                      onChange={(e) =>
                        onUpdateRoad(selectedRoad.id, { volumeForward: Math.max(0, Number(e.target.value)) })
                      }
                      className="font-mono-num w-full rounded border border-slate-200 px-2 py-1 text-xs"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] text-slate-500">Vol Bwd (vph)</span>
                    <input
                      type="number"
                      min={0}
                      max={4000}
                      step={20}
                      value={selectedRoad.volumeBackward}
                      onChange={(e) =>
                        onUpdateRoad(selectedRoad.id, { volumeBackward: Math.max(0, Number(e.target.value)) })
                      }
                      className="font-mono-num w-full rounded border border-slate-200 px-2 py-1 text-xs"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] text-slate-500">Grade (%)</span>
                    <input
                      type="number"
                      min={-6}
                      max={6}
                      step={0.5}
                      value={selectedRoad.gradePercent}
                      onChange={(e) =>
                        onUpdateRoad(selectedRoad.id, {
                          gradePercent: Math.max(-6, Math.min(6, Number(e.target.value))),
                        })
                      }
                      className="font-mono-num w-full rounded border border-slate-200 px-2 py-1 text-xs"
                    />
                  </label>
                </div>

                {/* Sidewalks & Dedicated Bicycle Lanes */}
                <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                  <div className="text-[11px] font-semibold text-slate-800">Sidewalks &amp; Bicycle Lanes</div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <button
                        onClick={() =>
                          onUpdateRoad(selectedRoad.id, {
                            sidewalksEnabled: selectedRoad.sidewalksEnabled === false ? true : !selectedRoad.sidewalksEnabled,
                            sidewalkWidth: selectedRoad.sidewalkWidth ?? 1.8,
                          })
                        }
                        className={`w-full rounded border px-2 py-1 text-[11px] font-medium ${
                          selectedRoad.sidewalksEnabled
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-200 bg-white text-slate-600'
                        }`}
                      >
                        Sidewalk {selectedRoad.sidewalksEnabled ? 'ON' : 'OFF'}
                      </button>
                      <label className="flex items-center justify-between text-[10px] text-slate-500">
                        <span>Side</span>
                        <select
                          value={selectedRoad.sidewalkSide ?? (selectedRoad.sidewalksEnabled ? 'both' : 'none')}
                          onChange={(e) => {
                            const s = e.target.value as SideOption;
                            onUpdateRoad(selectedRoad.id, { sidewalkSide: s, sidewalksEnabled: s !== 'none' });
                          }}
                          className="rounded border border-slate-200 bg-white px-1 py-0.5 text-[10px]"
                        >
                          <option value="none">None</option>
                          <option value="left">Left</option>
                          <option value="right">Right</option>
                          <option value="both">Both</option>
                        </select>
                      </label>
                      <label className="flex items-center justify-between text-[10px] text-slate-500">
                        <span>Width (m)</span>
                        <input
                          type="number"
                          min={1.0}
                          max={5.0}
                          step={0.2}
                          value={selectedRoad.sidewalkWidth ?? 1.8}
                          onChange={(e) =>
                            onUpdateRoad(selectedRoad.id, {
                              sidewalksEnabled: true,
                              sidewalkWidth: Math.max(1.0, Math.min(5.0, Number(e.target.value))),
                            })
                          }
                          className="font-mono-num w-14 rounded border border-slate-200 bg-white px-1 py-0.5 text-right text-[10px]"
                        />
                      </label>
                      <label className="flex items-center justify-between text-[10px] text-slate-500">
                        <span>Len (m)</span>
                        <input
                          type="number"
                          min={0}
                          max={500}
                          step={5}
                          placeholder="Full"
                          value={selectedRoad.sidewalkLengthM ?? ''}
                          onChange={(e) =>
                            onUpdateRoad(selectedRoad.id, {
                              sidewalkLengthM: e.target.value === '' ? undefined : Math.max(5, Number(e.target.value)),
                            })
                          }
                          className="font-mono-num w-14 rounded border border-slate-200 bg-white px-1 py-0.5 text-right text-[10px]"
                        />
                      </label>
                      <label className="flex items-center justify-between text-[10px] text-slate-500">
                        <span>Start (m)</span>
                        <input
                          type="number"
                          min={0}
                          max={500}
                          step={2}
                          value={selectedRoad.sidewalkStartM ?? 0}
                          onChange={(e) =>
                            onUpdateRoad(selectedRoad.id, { sidewalkStartM: Math.max(0, Number(e.target.value)) })
                          }
                          className="font-mono-num w-14 rounded border border-slate-200 bg-white px-1 py-0.5 text-right text-[10px]"
                        />
                      </label>
                      <label className="flex items-center justify-between text-[10px] text-slate-500">
                        <span>Offset (m)</span>
                        <input
                          type="number"
                          min={0}
                          max={10}
                          step={0.2}
                          value={selectedRoad.sidewalkOffsetM ?? 0}
                          onChange={(e) =>
                            onUpdateRoad(selectedRoad.id, { sidewalkOffsetM: Math.max(0, Number(e.target.value)) })
                          }
                          className="font-mono-num w-14 rounded border border-slate-200 bg-white px-1 py-0.5 text-right text-[10px]"
                        />
                      </label>
                    </div>
                    <div className="space-y-1">
                      <button
                        onClick={() =>
                          onUpdateRoad(selectedRoad.id, {
                            bikeLaneEnabled: !selectedRoad.bikeLaneEnabled,
                            bikeLaneWidth: selectedRoad.bikeLaneWidth ?? 1.5,
                            bikeLaneBothSides: selectedRoad.bikeLaneBothSides ?? true,
                          })
                        }
                        className={`w-full rounded border px-2 py-1 text-[11px] font-medium ${
                          selectedRoad.bikeLaneEnabled
                            ? 'border-emerald-700 bg-emerald-600 text-white'
                            : 'border-slate-200 bg-white text-slate-600'
                        }`}
                      >
                        Bike Lane {selectedRoad.bikeLaneEnabled ? 'ON' : 'OFF'}
                      </button>
                      <label className="flex items-center justify-between text-[10px] text-slate-500">
                        <span>Side</span>
                        <select
                          value={selectedRoad.bikeLaneSide ?? (selectedRoad.bikeLaneEnabled ? 'both' : 'none')}
                          onChange={(e) => {
                            const s = e.target.value as SideOption;
                            onUpdateRoad(selectedRoad.id, {
                              bikeLaneSide: s,
                              bikeLaneEnabled: s !== 'none',
                              bikeLaneBothSides: s === 'both',
                            });
                          }}
                          className="rounded border border-slate-200 bg-white px-1 py-0.5 text-[10px]"
                        >
                          <option value="none">None</option>
                          <option value="left">Left</option>
                          <option value="right">Right</option>
                          <option value="both">Both</option>
                        </select>
                      </label>
                      <label className="flex items-center justify-between text-[10px] text-slate-500">
                        <span>Width (m)</span>
                        <input
                          type="number"
                          min={1.0}
                          max={3.5}
                          step={0.1}
                          value={selectedRoad.bikeLaneWidth ?? 1.5}
                          onChange={(e) =>
                            onUpdateRoad(selectedRoad.id, {
                              bikeLaneEnabled: true,
                              bikeLaneWidth: Math.max(1.0, Math.min(3.5, Number(e.target.value))),
                            })
                          }
                          className="font-mono-num w-14 rounded border border-slate-200 bg-white px-1 py-0.5 text-right text-[10px]"
                        />
                      </label>
                      <label className="flex items-center justify-between text-[10px] text-slate-500">
                        <span>Len (m)</span>
                        <input
                          type="number"
                          min={0}
                          max={500}
                          step={5}
                          placeholder="Full"
                          value={selectedRoad.bikeLaneLengthM ?? ''}
                          onChange={(e) =>
                            onUpdateRoad(selectedRoad.id, {
                              bikeLaneLengthM: e.target.value === '' ? undefined : Math.max(5, Number(e.target.value)),
                            })
                          }
                          className="font-mono-num w-14 rounded border border-slate-200 bg-white px-1 py-0.5 text-right text-[10px]"
                        />
                      </label>
                      <label className="flex items-center justify-between text-[10px] text-slate-500">
                        <span>Start (m)</span>
                        <input
                          type="number"
                          min={0}
                          max={500}
                          step={2}
                          value={selectedRoad.bikeLaneStartM ?? 0}
                          onChange={(e) =>
                            onUpdateRoad(selectedRoad.id, { bikeLaneStartM: Math.max(0, Number(e.target.value)) })
                          }
                          className="font-mono-num w-14 rounded border border-slate-200 bg-white px-1 py-0.5 text-right text-[10px]"
                        />
                      </label>
                      <label className="flex items-center justify-between text-[10px] text-slate-500">
                        <span>Offset (m)</span>
                        <input
                          type="number"
                          min={0}
                          max={10}
                          step={0.2}
                          value={selectedRoad.bikeLaneOffsetM ?? 0}
                          onChange={(e) =>
                            onUpdateRoad(selectedRoad.id, { bikeLaneOffsetM: Math.max(0, Number(e.target.value)) })
                          }
                          className="font-mono-num w-14 rounded border border-slate-200 bg-white px-1 py-0.5 text-right text-[10px]"
                        />
                      </label>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2 border-t border-slate-200 pt-2">
                    <label className="space-y-0.5">
                      <span className="text-[10px] text-slate-500">Edge Order</span>
                      <select
                        value={selectedRoad.edgeFacilityOrder ?? 'cycle_first'}
                        onChange={(e) =>
                          onUpdateRoad(selectedRoad.id, {
                            edgeFacilityOrder: e.target.value as 'cycle_first' | 'sidewalk_first',
                          })
                        }
                        className="w-full rounded border border-slate-200 bg-white px-1 py-0.5 text-[10px]"
                      >
                        <option value="cycle_first">Cycle First</option>
                        <option value="sidewalk_first">Sidewalk First</option>
                      </select>
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[10px] text-slate-500">Placement</span>
                      <select
                        value={selectedRoad.facilityPlacement ?? 'outer'}
                        onChange={(e) =>
                          onUpdateRoad(selectedRoad.id, {
                            facilityPlacement: e.target.value as 'outer' | 'median' | 'both',
                          })
                        }
                        className="w-full rounded border border-slate-200 bg-white px-1 py-0.5 text-[10px]"
                      >
                        <option value="outer">Outer Edges</option>
                        <option value="median">Median Edges</option>
                        <option value="both">All Edges (Outer + Median)</option>
                      </select>
                    </label>
                  </div>
                </div>

                {/* Quick Geometry Toggles */}
                <div className="flex flex-wrap gap-1.5">
                  <button
                    onClick={() =>
                      onUpdateRoad(selectedRoad.id, { hasCrosswalkTo: !selectedRoad.hasCrosswalkTo })
                    }
                    className={`rounded border px-2 py-1 text-[11px] font-medium ${
                      selectedRoad.hasCrosswalkTo
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 text-slate-600'
                    }`}
                  >
                    Crosswalk
                  </button>
                  <button
                    onClick={() =>
                      onUpdateRoad(selectedRoad.id, {
                        pedestrianRamps: selectedRoad.pedestrianRamps === false,
                      })
                    }
                    className={`rounded border px-2 py-1 text-[11px] font-medium ${
                      selectedRoad.pedestrianRamps !== false
                        ? 'border-amber-600 bg-amber-500 text-white'
                        : 'border-slate-200 text-slate-600'
                    }`}
                  >
                    Crossing Ramps
                  </button>
                  <button
                    onClick={() =>
                      onUpdateRoad(selectedRoad.id, { hasSplitterTo: !selectedRoad.hasSplitterTo })
                    }
                    className={`rounded border px-2 py-1 text-[11px] font-medium ${
                      selectedRoad.hasSplitterTo
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 text-slate-600'
                    }`}
                  >
                    Splitter Island
                  </button>
                  <button
                    onClick={() =>
                      onUpdateRoad(selectedRoad.id, {
                        leftTurnPocketTo: !selectedRoad.leftTurnPocketTo,
                      })
                    }
                    className={`rounded border px-2 py-1 text-[11px] font-medium ${
                      selectedRoad.leftTurnPocketTo
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 text-slate-600'
                    }`}
                  >
                    Turn Bay Bonus
                  </button>
                  {onAddSlipLane && (
                    <button
                      onClick={() => onAddSlipLane(selectedRoad.id)}
                      className="rounded border border-sky-300 bg-sky-50 px-2 py-1 text-[11px] font-medium text-sky-900 hover:bg-sky-100"
                    >
                      + Slip Lane (Island)
                    </button>
                  )}
                  {onOpenCrossSection && (
                    <button
                      onClick={() => onOpenCrossSection(selectedRoad.id)}
                      className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-800 hover:bg-slate-100"
                    >
                      Cross-Section
                    </button>
                  )}
                </div>

                {/* Road Reserve / Right-of-Way definition for cross-section */}
                <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-200/80 bg-amber-50/50 px-2 py-1.5">
                  <div>
                    <div className="text-[10px] font-semibold text-amber-950">Road Reserve / ROW (m)</div>
                    <div className="text-[9px] text-amber-800/80">
                      Leave blank to auto-fit to lights, sidewalks & cycle lanes
                    </div>
                  </div>
                  <input
                    type="number"
                    min={0}
                    max={120}
                    step={0.5}
                    placeholder="Auto"
                    value={selectedRoad.roadReserveWidth ?? ''}
                    onChange={(e) =>
                      onUpdateRoad(selectedRoad.id, {
                        roadReserveWidth:
                          e.target.value === ''
                            ? undefined
                            : Math.max(0, Math.min(120, Number(e.target.value))),
                      })
                    }
                    className="font-mono-num w-16 rounded border border-amber-300 bg-white px-1.5 py-1 text-right text-[11px] text-slate-900"
                  />
                </div>

                {selectedRoad.slipLaneSide && selectedRoad.slipLaneSide !== 'none' && (
                  <div className="grid grid-cols-2 gap-2 rounded-lg border border-sky-200 bg-sky-50/70 p-2">
                    <label className="space-y-0.5">
                      <span className="text-[10px] text-sky-800">Slip Lane Side</span>
                      <select
                        value={selectedRoad.slipLaneSide}
                        onChange={(e) =>
                          onUpdateRoad(selectedRoad.id, {
                            slipLaneSide: e.target.value as SideOption,
                          })
                        }
                        className="w-full rounded border border-sky-200 bg-white px-1.5 py-0.5 text-[10px]"
                      >
                        <option value="none">None</option>
                        <option value="left">Outer Left</option>
                        <option value="right">Outer Right</option>
                        <option value="both">Both Edges</option>
                      </select>
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[10px] text-sky-800">Slip Length (m)</span>
                      <input
                        type="number"
                        min={8}
                        max={60}
                        step={2}
                        value={selectedRoad.slipLaneLengthM ?? 22}
                        onChange={(e) =>
                          onUpdateRoad(selectedRoad.id, {
                            slipLaneLengthM: Math.max(8, Number(e.target.value)),
                          })
                        }
                        className="font-mono-num w-full rounded border border-sky-200 bg-white px-1.5 py-0.5 text-[10px]"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[10px] text-sky-800">Slip Width (m)</span>
                      <input
                        type="number"
                        min={2.6}
                        max={5.5}
                        step={0.1}
                        value={selectedRoad.slipLaneWidthM ?? 3.2}
                        onChange={(e) =>
                          onUpdateRoad(selectedRoad.id, {
                            slipLaneWidthM: Math.max(2.6, Math.min(5.5, Number(e.target.value))),
                          })
                        }
                        className="font-mono-num w-full rounded border border-sky-200 bg-white px-1.5 py-0.5 text-[10px]"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[10px] text-sky-800">Flare Angle (°)</span>
                      <input
                        type="number"
                        min={10}
                        max={40}
                        step={1}
                        value={selectedRoad.slipLaneAngleDeg ?? 20}
                        onChange={(e) =>
                          onUpdateRoad(selectedRoad.id, {
                            slipLaneAngleDeg: Math.max(10, Math.min(40, Number(e.target.value))),
                          })
                        }
                        className="font-mono-num w-full rounded border border-sky-200 bg-white px-1.5 py-0.5 text-[10px]"
                      />
                    </label>
                  </div>
                )}

                {/* Curve / Splice Alignment (Manual & Automatic) */}
                {(() => {
                  const fromNode = network.nodes.find((n) => n.id === selectedRoad.fromNodeId);
                  const toNode = network.nodes.find((n) => n.id === selectedRoad.toNodeId);
                  if (!fromNode || !toNode) return null;
                  const pts = selectedRoad.splicePoints || [];
                  const getGeom = () => buildRoadGeometryMap(network).get(selectedRoad.id);

                  return (
                    <div className="space-y-2.5 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-slate-800">
                          Curve / Splice Alignment
                        </span>
                        <span className="font-mono-num text-[10px] text-slate-500">
                          {pts.length === 0 ? 'Straight' : `${pts.length} splice pts`}
                        </span>
                      </div>

                      {/* Automatic Arc Bow Offset Slider */}
                      <div className="space-y-1">
                        <div className="flex justify-between text-[11px]">
                          <span className="text-slate-600">Arc Bend Offset</span>
                          <span className="font-mono-num font-semibold text-slate-900">
                            {arcBow > 0 ? `+${arcBow}` : arcBow} m
                          </span>
                        </div>
                        <input
                          type="range"
                          min={-45}
                          max={45}
                          step={1}
                          value={arcBow}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            setArcBow(val);
                            onUpdateRoadSplice(
                              selectedRoad.id,
                              val === 0 ? [] : generateAutoCurveSplice(fromNode, toNode, val, 3),
                            );
                          }}
                          className="w-full"
                        />
                      </div>

                      {/* Automatic Splice Generators */}
                      <div className="grid grid-cols-3 gap-1">
                        <button
                          onClick={() => {
                            const nextBow = arcBow > 0 ? -18 : 18;
                            setArcBow(nextBow);
                            onUpdateRoadSplice(
                              selectedRoad.id,
                              generateAutoCurveSplice(fromNode, toNode, nextBow, 3),
                            );
                          }}
                          className="rounded border border-slate-200 bg-white px-2 py-1 text-[10px] font-medium text-slate-700 hover:bg-slate-100"
                          title="Auto-splice into a smooth circular arc"
                        >
                          Arc
                        </button>
                        <button
                          onClick={() => {
                            setArcBow(0);
                            onUpdateRoadSplice(
                              selectedRoad.id,
                              generateAutoSCurveSplice(fromNode, toNode, 14),
                            );
                          }}
                          className="rounded border border-slate-200 bg-white px-2 py-1 text-[10px] font-medium text-slate-700 hover:bg-slate-100"
                          title="Auto-splice into an S-curve chicane"
                        >
                          S-Curve
                        </button>
                        <button
                          onClick={() => {
                            const g = getGeom();
                            if (!g) return;
                            onUpdateRoadSplice(selectedRoad.id, generateAutoSubdivideSplice(g, 3));
                          }}
                          className="rounded border border-slate-200 bg-white px-2 py-1 text-[10px] font-medium text-slate-700 hover:bg-slate-100"
                          title="Auto-subdivide road into 3 editable splice points"
                        >
                          Subdivide
                        </button>
                        <button
                          disabled={pts.length === 0}
                          onClick={() => {
                            onUpdateRoadSplice(
                              selectedRoad.id,
                              smoothSplicePointsChaikin(fromNode, toNode, pts),
                            );
                          }}
                          className="rounded border border-slate-200 bg-white px-2 py-1 text-[10px] font-medium text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
                          title="Smooth bends automatically using Chaikin corner-cutting"
                        >
                          Smooth
                        </button>
                        <button
                          disabled={pts.length === 0}
                          onClick={() => {
                            setArcBow(0);
                            onUpdateRoadSplice(selectedRoad.id, []);
                          }}
                          className="col-span-2 rounded border border-slate-200 bg-white px-2 py-1 text-[10px] font-medium text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
                          title="Remove all splice points and straighten road"
                        >
                          Straighten
                        </button>
                      </div>

                      {/* Manual Splice Actions */}
                      <div className="flex gap-1.5 border-t border-slate-200/80 pt-2">
                        {onSetActiveTool && (
                          <button
                            onClick={() => onSetActiveTool('splice')}
                            className="flex flex-1 items-center justify-center gap-1 rounded border border-slate-900 bg-slate-900 px-2 py-1 text-[10px] font-medium text-white hover:bg-slate-800"
                          >
                            <Spline className="h-3 w-3" /> Manual Splice
                          </button>
                        )}
                        <button
                          onClick={() => {
                            const g = getGeom();
                            if (!g) return;
                            const mid = sampleRoadAt(g, g.length * 0.5);
                            onUpdateRoadSplice(
                              selectedRoad.id,
                              insertSplicePointOrdered(g, mid.x, mid.z),
                            );
                          }}
                          className="flex flex-1 items-center justify-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[10px] font-medium text-slate-700 hover:bg-slate-100"
                        >
                          <Plus className="h-3 w-3" /> Add Midpoint
                        </button>
                      </div>

                      {/* Existing Splice Control Points List */}
                      {pts.length > 0 && (
                        <div className="max-h-28 space-y-1 overflow-y-auto pr-0.5">
                          {pts.map((pt, idx) => (
                            <div
                              key={idx}
                              className="flex items-center justify-between rounded border border-slate-200 bg-white px-2 py-1 text-[10px]"
                            >
                              <span className="font-mono-num text-slate-700">
                                S{idx + 1} · ({pt.x.toFixed(1)}, {pt.z.toFixed(1)})
                              </span>
                              <button
                                onClick={() =>
                                  onUpdateRoadSplice(
                                    selectedRoad.id,
                                    pts.filter((_, i) => i !== idx),
                                  )
                                }
                                className="rounded p-0.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                title="Delete splice point"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </section>
            )}

                                                            {/* Selected Stopline Inspector (Assign Signal Timing, Yield, or Stop Control) */}
            {selection?.kind === 'stopline' && (() => {
              const [slRoadId, slEnd] = selection.id.split(':') as [string, 'from' | 'to'];
              const slRoad = network.roads.find((r) => r.id === slRoadId);
              const slNodeId = slRoad ? (slEnd === 'to' ? slRoad.toNodeId : slRoad.fromNodeId) : undefined;
              const slNode = network.nodes.find((n) => n.id === slNodeId);
              if (!slRoad || !slNode) return null;
              const curPri = slNode.legPriorities?.[slRoad.id] ?? 'free';
              return (
                <section className="space-y-2.5 rounded-lg border border-sky-300 bg-sky-50/70 p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-sky-950">
                      Stopline: {slRoad.name} ({slEnd === 'to' ? 'Fwd End' : 'Rev End'})
                    </span>
                    <button
                      onClick={() => onTabChange('signals')}
                      className="rounded bg-sky-700 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-sky-800"
                    >
                      Open Signals →
                    </button>
                  </div>
                  <div className="grid grid-cols-4 gap-1">
                    {([
                      ['signal', 'Signal'],
                      ['yield', 'Yield'],
                      ['stop', 'Stop'],
                      ['free', 'Free'],
                    ] as const).map(([val, lbl]) => {
                      const isActive =
                        val === 'signal'
                          ? slNode.controlType === 'signal' || slNode.controlType === 'actuated'
                          : curPri === val;
                      return (
                        <button
                          key={val}
                          onClick={() => {
                            if (val === 'signal') {
                              onUpdateNode(slNode.id, { controlType: 'signal' });
                              onTabChange('signals');
                            } else {
                              onUpdateNode(slNode.id, {
                                controlType: slNode.controlType === 'signal' ? 'yield' : slNode.controlType,
                                legPriorities: { ...(slNode.legPriorities || {}), [slRoad.id]: val },
                              });
                            }
                          }}
                          className={`rounded border py-1 text-[10px] font-semibold ${
                            isActive
                              ? 'border-slate-900 bg-slate-900 text-white'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          {lbl}
                        </button>
                      );
                    })}
                  </div>
                  <label className="block space-y-0.5">
                    <div className="flex justify-between text-[10px] text-slate-700">
                      <span>Stopline Setback</span>
                      <span className="font-mono-num">
                        {(slEnd === 'to' ? slRoad.stopLineOffsetTo ?? 0 : slRoad.stopLineOffsetFrom ?? 0).toFixed(1)} m
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={18}
                      step={0.5}
                      value={slEnd === 'to' ? slRoad.stopLineOffsetTo ?? 0 : slRoad.stopLineOffsetFrom ?? 0}
                      onChange={(e) =>
                        onUpdateRoad(
                          slRoad.id,
                          slEnd === 'to'
                            ? { stopLineOffsetTo: Number(e.target.value) }
                            : { stopLineOffsetFrom: Number(e.target.value) },
                        )
                      }
                      className="w-full"
                    />
                  </label>
                </section>
              );
            })()}

            {/* Selected Node Editor (13-Step Engineering Setup Workflow) */}
            {netSubTab === 'intersection' && selectedNode && (
              <section className="space-y-3 border-t border-slate-200 pt-4">



                <div className="rounded-lg border border-slate-200 bg-slate-50 p-2">
                  <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Intersection Setup Workflow (13 Steps)
                  </div>
                  <div className="grid grid-cols-2 gap-1 text-[10px]">
                    {[
                      ['1. Intersection', 'network'],
                      ['2. Movement Defs', 'network'],
                      ['3. Lane Geometry', 'network'],
                      ['4. Lane Movements', 'network'],
                      ['5. Pedestrians', 'network'],
                      ['6. Volumes', 'demand'],
                      ['7. Site Scenarios', 'demand'],
                      ['8. Priorities', 'network'],
                      ['9. Gap Acceptance', 'network'],
                      ['10. Veh Movement Data', 'network'],
                      ['11. Phasing & Timing', 'signals'],
                      ['12. Demand & Sens.', 'demand'],
                      ['13. Parameter Settings', 'vehicles'],
                    ].map(([stepLabel, targetTab]) => (
                      <button
                        key={stepLabel}
                        onClick={() => {
                          if (targetTab !== 'network') onTabChange(targetTab as InspectorTab);
                        }}
                        className="truncate rounded border border-slate-200 bg-white px-1.5 py-1 text-left font-medium text-slate-700 hover:border-sky-400 hover:bg-sky-50 hover:text-sky-900"
                      >
                        {stepLabel}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center justify-between">

                  <input
                    value={selectedNode.name}
                    onChange={(e) => onUpdateNode(selectedNode.id, { name: e.target.value })}
                    className="bg-transparent text-xs font-semibold text-slate-900 focus:outline-none"
                  />
                  <button
                    onClick={onDeleteSelected}
                    className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    title="Delete intersection"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* Site Identification */}
                <div className="grid grid-cols-2 gap-1.5">
                  <label className="space-y-0.5">
                    <span className="text-[10px] text-slate-500">Site ID</span>
                    <input
                      value={selectedNode.siteId ?? selectedNode.id}
                      onChange={(e) => onUpdateNode(selectedNode.id, { siteId: e.target.value })}
                      className="font-mono-num w-full rounded border border-slate-200 px-2 py-1 text-[11px]"
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[10px] text-slate-500">Site Title</span>
                    <input
                      value={selectedNode.siteTitle ?? selectedNode.name}
                      onChange={(e) => onUpdateNode(selectedNode.id, { siteTitle: e.target.value })}
                      className="w-full rounded border border-slate-200 px-2 py-1 text-[11px]"
                    />
                  </label>
                </div>

                <label className="flex items-center justify-between rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] cursor-pointer">
                  <span className="font-medium text-slate-700">Show Intersection Connectors</span>
                  <input
                    type="checkbox"
                    checked={selectedNode.showConnectors !== false}
                    onChange={(e) => onUpdateNode(selectedNode.id, { showConnectors: e.target.checked })}
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] text-slate-500">Traffic Control Type</span>
                  <select
                    value={selectedNode.controlType}
                    onChange={(e) => {
                      const ct = e.target.value as ControlType;
                      onUpdateNode(selectedNode.id, {
                        controlType: ct,
                        roundaboutRadius: ct === 'roundabout' ? selectedNode.roundaboutRadius ?? 11.5 : selectedNode.roundaboutRadius,
                        roundaboutLanes: ct === 'roundabout' ? selectedNode.roundaboutLanes ?? 2 : selectedNode.roundaboutLanes,
                      });
                    }}
                    className="w-full rounded border border-slate-200 bg-white px-2 py-1.5 text-xs"
                  >
                    {CONTROL_OPTIONS.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </label>

                {(selectedNode.controlType === 'yield' ||
                  selectedNode.controlType === 'twsc' ||
                  selectedNode.controlType === 'awsc') && (() => {
                  const touching = network.roads.filter(
                    (r) => r.fromNodeId === selectedNode.id || r.toNodeId === selectedNode.id,
                  );
                  if (touching.length === 0) return null;
                  return (
                    <div className="space-y-1.5 rounded-lg border border-amber-200 bg-amber-50/70 p-2.5">
                      <div className="text-[11px] font-semibold text-amber-900">
                        Approach Priorities
                      </div>
                      <div className="space-y-1">
                        {touching.map((r) => {
                          const cur =
                            selectedNode.legPriorities?.[r.id] ??
                            (selectedNode.controlType === 'awsc'
                              ? 'stop'
                              : selectedNode.controlType === 'yield'
                                ? 'yield'
                                : 'major');
                          return (
                            <div key={r.id} className="flex items-center justify-between gap-2 text-[10px]">
                              <span className="truncate font-medium text-slate-800">{r.name}</span>
                              <select
                                value={cur}
                                onChange={(e) =>
                                  onUpdateNode(selectedNode.id, {
                                    legPriorities: {
                                      ...(selectedNode.legPriorities || {}),
                                      [r.id]: e.target.value as ApproachPriority,
                                    },
                                  })
                                }
                                className="rounded border border-amber-300 bg-white px-1.5 py-0.5 text-[10px] font-medium"
                              >
                                <option value="major">Major (Priority)</option>
                                <option value="free">Free Flow</option>
                                <option value="yield">Yield (R2)</option>
                                <option value="stop">Stop (R1)</option>
                                <option value="minor">Minor</option>
                              </select>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}

                {selectedNode.controlType === 'roundabout' && (
                  <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-slate-600">Central Island Radius</span>
                      <span className="font-mono-num font-semibold">
                        {(selectedNode.roundaboutRadius ?? 11.5).toFixed(1)} m
                      </span>
                    </div>
                    <input
                      type="range"
                      min={6}
                      max={20}
                      step={0.5}
                      value={selectedNode.roundaboutRadius ?? 11.5}
                      onChange={(e) =>
                        onUpdateNode(selectedNode.id, { roundaboutRadius: Number(e.target.value) })
                      }
                      className="w-full"
                    />
                  </div>
                )}

                {selectedNode.controlType !== 'external' && selectedNode.controlType !== 'roundabout' && (
                  <div className="space-y-2.5 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-slate-800">Bell-Mouth Finishings</span>
                      <button
                        onClick={() =>
                          onUpdateNode(selectedNode.id, {
                            tactileCurbs: selectedNode.tactileCurbs === false ? true : false,
                          })
                        }
                        className={`rounded border px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
                          selectedNode.tactileCurbs !== false
                            ? 'border-amber-600 bg-amber-50 text-amber-800'
                            : 'border-slate-200 bg-white text-slate-500'
                        }`}
                        title="Toggle tactile drop-curb pedestrian ramps"
                      >
                        Tactile Ramps
                      </button>
                    </div>

                    <div className="grid grid-cols-3 gap-1">
                      {([
                        ['bell_mouth', 'Bell Mouth'],
                        ['rounded', 'Standard'],
                        ['square', 'Tight'],
                      ] as const).map(([style, label]) => {
                        const active = (selectedNode.cornerStyle ?? 'bell_mouth') === style;
                        return (
                          <button
                            key={style}
                            onClick={() => onUpdateNode(selectedNode.id, { cornerStyle: style })}
                            className={`rounded border px-1.5 py-1 text-[10px] font-medium whitespace-nowrap transition-colors ${
                              active
                                ? 'border-slate-900 bg-slate-900 text-white'
                                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                            }`}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>

                    {(selectedNode.cornerStyle ?? 'bell_mouth') !== 'square' && (
                      <div className="space-y-1">
                        <div className="flex justify-between text-[11px]">
                          <span className="text-slate-600">Kerb Return Radius</span>
                          <span className="font-mono-num font-semibold text-slate-900">
                            {((selectedNode.cornerStyle ?? 'bell_mouth') === 'bell_mouth'
                              ? (selectedNode.cornerRadius || 7.5) * 1.35
                              : selectedNode.cornerRadius || 6.5
                            ).toFixed(1)}{' '}
                            m
                          </span>
                        </div>
                        <input
                          type="range"
                          min={3.5}
                          max={15}
                          step={0.5}
                          value={selectedNode.cornerRadius || 7.5}
                          onChange={(e) =>
                            onUpdateNode(selectedNode.id, { cornerRadius: Number(e.target.value) })
                          }
                          className="w-full"
                        />
                      </div>
                    )}
                  </div>
                )}

                {selectedNode.controlType !== 'external' && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-slate-600">Traffic Islands</div>
                    {onAutoIslands && (
                      <button
                        onClick={() => onAutoIslands(selectedNode.id)}
                        className="flex w-full items-center justify-center gap-1 rounded border border-slate-900 bg-slate-900 px-2 py-1.5 text-[11px] font-medium text-white hover:bg-slate-800"
                      >
                        Auto-Generate Islands
                      </button>
                    )}
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        onClick={() => onAddQuickIsland(selectedNode.id, 'channelization')}
                        className="flex items-center justify-center gap-1 rounded border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <Plus className="h-3 w-3" /> Corner Island
                      </button>
                      <button
                        onClick={() => onAddQuickIsland(selectedNode.id, 'refuge')}
                        className="flex items-center justify-center gap-1 rounded border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <Plus className="h-3 w-3" /> Refuge Island
                      </button>
                    </div>
                  </div>
                )}

                {/* Signal Analysis & Pedestrian Crossing / Gap Acceptance / Speeds */}
                {selectedNode.controlType !== 'external' && (() => {
                  const ped = selectedNode.pedestrianCrossing ?? {
                    id: `ped_${selectedNode.id}`,
                    mode: 'full' as const,
                    crossingDistanceM: 14,
                    conflictZoneLengthM: 8,
                    opposingPedFactor: 1.0,
                    practicalDOS: 0.85,
                    satFlowPph: 12000,
                    walkingSpeedMs: 1.3,
                    approachDistM: 20,
                    downstreamDistM: 20,
                    queueSpaceM: 1.0,
                    walkGreenSec: 7,
                    clearanceSec: 12,
                  };
                  const gap = selectedNode.gapAcceptance ?? {
                    criticalGapLeftSec: 4.1,
                    criticalGapThroughSec: 6.5,
                    criticalGapRightSec: 6.2,
                    followUpHeadwaySec: 2.2,
                  };
                  const spd = selectedNode.movementSpeed ?? {
                    approachSpeedKmh: 60,
                    exitSpeedKmh: 60,
                  };
                  return (
                    <div className="space-y-2.5 border-t border-slate-200 pt-2.5">
                      <div className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 p-2">
                        <div className="text-[10.5px] font-semibold text-slate-800">Signal Phasing &amp; Timing</div>
                        <div className="grid grid-cols-2 gap-1.5">
                          <label className="space-y-0.5">
                            <span className="text-[9.5px] text-slate-500">Phasing Method</span>
                            <select
                              value={selectedNode.phasingMethod ?? 'four_phase_split'}
                              onChange={(e) => onUpdateNode(selectedNode.id, { phasingMethod: e.target.value as SignalPhasingMethod })}
                              className="w-full rounded border border-slate-200 bg-white px-1 py-0.5 text-[10px]"
                            >
                              <option value="two_phase">Two-Phase</option>
                              <option value="three_phase">Three-Phase</option>
                              <option value="four_phase_split">Four-Phase Split</option>
                              <option value="leading_lagging">Lead/Lag Left</option>
                              <option value="exclusive_ped">Exclusive Ped</option>
                            </select>
                          </label>
                          <label className="space-y-0.5">
                            <span className="text-[9.5px] text-slate-500">Unit Time (min)</span>
                            <input
                              type="number"
                              min={15}
                              max={120}
                              step={5}
                              value={selectedNode.unitTimeMin ?? 60}
                              onChange={(e) => onUpdateNode(selectedNode.id, { unitTimeMin: Number(e.target.value) })}
                              className="font-mono-num w-full rounded border border-slate-200 bg-white px-1 py-0.5 text-[10px]"
                            />
                          </label>
                          <label className="space-y-0.5">
                            <span className="text-[9.5px] text-slate-500">Peak Period (min)</span>
                            <input
                              type="number"
                              min={5}
                              max={60}
                              step={5}
                              value={selectedNode.peakFlowPeriodMin ?? 30}
                              onChange={(e) => onUpdateNode(selectedNode.id, { peakFlowPeriodMin: Number(e.target.value) })}
                              className="font-mono-num w-full rounded border border-slate-200 bg-white px-1 py-0.5 text-[10px]"
                            />
                          </label>
                          <label className="space-y-0.5">
                            <span className="text-[9.5px] text-slate-500">Analysis Method</span>
                            <select
                              value={selectedNode.signalAnalysisMethod ?? 'hcm'}
                              onChange={(e) =>
                                onUpdateNode(selectedNode.id, {
                                  signalAnalysisMethod: e.target.value as 'akcelik' | 'hcm' | 'webster',
                                })
                              }
                              className="w-full rounded border border-slate-200 bg-white px-1 py-0.5 text-[10px]"
                            >
                              <option value="hcm">HCM</option>
                              <option value="webster">Webster</option>
                              <option value="akcelik">Akcelik</option>
                            </select>
                          </label>
                        </div>
                      </div>

                      <div className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 p-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[10.5px] font-semibold text-slate-800">Pedestrian Crossing</span>
                          <select
                            value={ped.mode}
                            onChange={(e) =>
                              onUpdateNode(selectedNode.id, {
                                pedestrianCrossing: { ...ped, mode: e.target.value as 'none' | 'full' | 'staged' },
                              })
                            }
                            className="rounded border border-slate-200 bg-white px-1 py-0.5 text-[10px]"
                          >
                            <option value="none">None</option>
                            <option value="full">Full</option>
                            <option value="staged">Staged (2)</option>
                          </select>
                        </div>
                        {ped.mode !== 'none' && (
                          <div className="grid grid-cols-3 gap-1">
                            {([
                              ['Dist (m)', 'crossingDistanceM', 1],
                              ['Conflict (m)', 'conflictZoneLengthM', 0.5],
                              ['Opp Factor', 'opposingPedFactor', 0.1],
                              ['Pract DOS', 'practicalDOS', 0.05],
                              ['Sat Flow', 'satFlowPph', 500],
                              ['Walk m/s', 'walkingSpeedMs', 0.1],
                              ['Appr (m)', 'approachDistM', 1],
                              ['Down (m)', 'downstreamDistM', 1],
                              ['Q Space', 'queueSpaceM', 0.1],
                            ] as const).map(([lbl, key, step]) => (
                              <label key={key} className="space-y-0.5">
                                <span className="text-[8.5px] text-slate-500">{lbl}</span>
                                <input
                                  type="number"
                                  step={step}
                                  value={ped[key]}
                                  onChange={(e) =>
                                    onUpdateNode(selectedNode.id, {
                                      pedestrianCrossing: { ...ped, [key]: Number(e.target.value) },
                                    })
                                  }
                                  className="font-mono-num w-full rounded border border-slate-200 bg-white px-1 py-0.5 text-[9.5px]"
                                />
                              </label>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-slate-200 bg-slate-50 p-2">
                        <label className="space-y-0.5">
                          <span className="text-[9.5px] text-slate-500">Crit Gap L (s)</span>
                          <input
                            type="number"
                            step={0.1}
                            value={gap.criticalGapLeftSec}
                            onChange={(e) => onUpdateNode(selectedNode.id, { gapAcceptance: { ...gap, criticalGapLeftSec: Number(e.target.value) } })}
                            className="font-mono-num w-full rounded border border-slate-200 bg-white px-1 py-0.5 text-[10px]"
                          />
                        </label>
                        <label className="space-y-0.5">
                          <span className="text-[9.5px] text-slate-500">Follow-up (s)</span>
                          <input
                            type="number"
                            step={0.1}
                            value={gap.followUpHeadwaySec}
                            onChange={(e) => onUpdateNode(selectedNode.id, { gapAcceptance: { ...gap, followUpHeadwaySec: Number(e.target.value) } })}
                            className="font-mono-num w-full rounded border border-slate-200 bg-white px-1 py-0.5 text-[10px]"
                          />
                        </label>
                        <label className="space-y-0.5">
                          <span className="text-[9.5px] text-slate-500">Appr Speed (km/h)</span>
                          <input
                            type="number"
                            step={5}
                            value={spd.approachSpeedKmh}
                            onChange={(e) => onUpdateNode(selectedNode.id, { movementSpeed: { ...spd, approachSpeedKmh: Number(e.target.value) } })}
                            className="font-mono-num w-full rounded border border-slate-200 bg-white px-1 py-0.5 text-[10px]"
                          />
                        </label>
                        <label className="space-y-0.5">
                          <span className="text-[9.5px] text-slate-500">Exit Speed (km/h)</span>
                          <input
                            type="number"
                            step={5}
                            value={spd.exitSpeedKmh}
                            onChange={(e) => onUpdateNode(selectedNode.id, { movementSpeed: { ...spd, exitSpeedKmh: Number(e.target.value) } })}
                            className="font-mono-num w-full rounded border border-slate-200 bg-white px-1 py-0.5 text-[10px]"
                          />
                        </label>
                      </div>
                    </div>
                  );
                })()}
              </section>
            )}

                        {/* Selected Island Editor */}
            {netSubTab === 'intersection' && selectedIsland && (
              <section className="space-y-3 border-t border-slate-200 pt-4">

                <div className="flex items-center justify-between">
                  <input
                    value={selectedIsland.name}
                    onChange={(e) => onUpdateIsland(selectedIsland.id, { name: e.target.value })}
                    className="bg-transparent text-xs font-semibold text-slate-900 focus:outline-none"
                  />
                  <button
                    onClick={onDeleteSelected}
                    className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    title="Delete island"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-500">Length (m)</span>
                    <input
                      type="number"
                      min={2}
                      max={20}
                      step={0.5}
                      value={selectedIsland.length}
                      onChange={(e) => onUpdateIsland(selectedIsland.id, { length: Number(e.target.value) })}
                      className="font-mono-num w-full rounded border border-slate-200 px-2 py-1 text-xs"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-500">Width (m)</span>
                    <input
                      type="number"
                      min={1}
                      max={10}
                      step={0.5}
                      value={selectedIsland.width}
                      onChange={(e) => onUpdateIsland(selectedIsland.id, { width: Number(e.target.value) })}
                      className="font-mono-num w-full rounded border border-slate-200 px-2 py-1 text-xs"
                    />
                  </label>
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-slate-600">Rotation</span>
                    <span className="font-mono-num">
                      {Math.round((selectedIsland.rotation * 180) / Math.PI)}°
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-180}
                    max={180}
                    step={5}
                    value={Math.round((selectedIsland.rotation * 180) / Math.PI)}
                    onChange={(e) =>
                      onUpdateIsland(selectedIsland.id, {
                        rotation: (Number(e.target.value) * Math.PI) / 180,
                      })
                    }
                    className="w-full"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-slate-600">Turning / Corner Radius</span>
                    <span className="font-mono-num">
                      {(selectedIsland.cornerRadius ?? 1.2).toFixed(1)} m
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.4}
                    max={6.0}
                    step={0.2}
                    value={selectedIsland.cornerRadius ?? 1.2}
                    onChange={(e) =>
                      onUpdateIsland(selectedIsland.id, { cornerRadius: Number(e.target.value) })
                    }
                    className="w-full"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-0.5">
                    <span className="text-[10px] text-slate-500">Shape</span>
                    <select
                      value={selectedIsland.shape ?? 'pill'}
                      onChange={(e) =>
                        onUpdateIsland(selectedIsland.id, {
                          shape: e.target.value as TrafficIsland['shape'],
                        })
                      }
                      className="w-full rounded border border-slate-200 bg-white px-1.5 py-1 text-[10px]"
                    >
                      <option value="pill">Pill</option>
                      <option value="teardrop">Teardrop</option>
                      <option value="triangle">Triangle</option>
                      <option value="rect">Rounded Rect</option>
                    </select>
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[10px] text-slate-500">Landscaping</span>
                    <select
                      value={selectedIsland.landscaping ?? (selectedIsland.hasTrees ? 'trees' : 'none')}
                      onChange={(e) =>
                        onUpdateIsland(selectedIsland.id, {
                          landscaping: e.target.value as LandscapingStyle,
                        })
                      }
                      className="w-full rounded border border-slate-200 bg-white px-1.5 py-1 text-[10px]"
                    >
                      <option value="none">None</option>
                      <option value="grass">Grass</option>
                      <option value="bushes">Bushes</option>
                      <option value="trees">Trees</option>
                      <option value="mixed">Mixed</option>
                    </select>
                  </label>
                </div>

                <select
                  value={selectedIsland.surface}
                  onChange={(e) =>
                    onUpdateIsland(selectedIsland.id, {
                      surface: e.target.value as TrafficIsland['surface'],
                    })
                  }
                  className="w-full rounded border border-slate-200 bg-white px-2 py-1.5 text-xs"
                >
                  <option value="concrete">Concrete Curb</option>
                  <option value="landscaped">Landscaped Turf</option>
                  <option value="pavers">Textured Pavers</option>
                  <option value="striped">Striped Gore</option>
                </select>

                <div className="flex gap-2">
                  <button
                    onClick={() =>
                      onUpdateIsland(selectedIsland.id, {
                        channelizedStyle: selectedIsland.channelizedStyle === false,
                      })
                    }
                    className={`flex-1 rounded border px-2 py-1 text-[11px] font-medium ${
                      selectedIsland.channelizedStyle !== false
                        ? 'border-emerald-700 bg-emerald-700 text-white'
                        : 'border-slate-200 text-slate-600'
                    }`}
                  >
                    Channelized Green
                  </button>
                  {selectedIsland.points && selectedIsland.points.length >= 3 && (
                    <button
                      onClick={() => onUpdateIsland(selectedIsland.id, { points: undefined })}
                      className="rounded border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-800 hover:bg-amber-100"
                    >
                      Reset Shape
                    </button>
                  )}
                </div>

                <div className="flex gap-2">
                  <button
                    onClick={() => onUpdateIsland(selectedIsland.id, { hasTrees: !selectedIsland.hasTrees })}
                    className={`flex-1 rounded border px-2 py-1 text-[11px] font-medium ${
                      selectedIsland.hasTrees ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 text-slate-600'
                    }`}
                  >
                    Trees
                  </button>
                  <button
                    onClick={() => onUpdateIsland(selectedIsland.id, { hasBollards: !selectedIsland.hasBollards })}
                    className={`flex-1 rounded border px-2 py-1 text-[11px] font-medium ${
                      selectedIsland.hasBollards ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 text-slate-600'
                    }`}
                  >
                    Bollards
                  </button>
                </div>
              </section>
            )}

                        {/* Selected Connector Inspector */}
            {netSubTab === 'intersection' && selection?.kind === 'connector' && (() => {

              const geoms = buildRoadGeometryMap(network);
              let conn: ReturnType<typeof computeNodeConnectors>[number] | null = null;
              for (const nd of network.nodes) {
                const hit = computeNodeConnectors(nd, geoms, network.handedness, network.connectorOverrides).find(
                  (x) => x.id === selection.id,
                );
                if (hit) { conn = hit; break; }
              }
              if (!conn) return null;
              const fromRoad = network.roads.find((r) => r.id === conn!.fromRoadId);
              const toRoad = network.roads.find((r) => r.id === conn!.toRoadId);
              const node = network.nodes.find((n) => n.id === conn!.nodeId);
              const inLanes = fromRoad
                ? (conn.fromDir === 'forward' ? fromRoad.lanesForward : fromRoad.lanesBackward)
                : 1;
              const outLanes = toRoad
                ? (conn.toDir === 'forward' ? toRoad.lanesForward : toRoad.lanesBackward)
                : 1;
              const makeOv = (patch: Partial<ConnectorOverride>): ConnectorOverride => ({
                id: conn!.id,
                nodeId: conn!.nodeId,
                fromRoadId: conn!.fromRoadId,
                fromDir: conn!.fromDir,
                fromLane: conn!.fromLane,
                toRoadId: conn!.toRoadId,
                toDir: conn!.toDir,
                toLane: conn!.toLane,
                extendFromM: conn!.extendFromM,
                extendToM: conn!.extendToM,
                splicePoints: conn!.splicePoints.map((pt) => ({ ...pt })),
                disabled: conn!.disabled,
                deleted: conn!.deleted,
                ...patch,
              });
              return (
                <section className="space-y-3 border-t border-slate-200 pt-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-xs font-semibold text-slate-900">Connector ({conn.turn})</h3>
                      <p className="text-[10px] text-slate-500">
                        {fromRoad?.name ?? conn.fromRoadId} → {toRoad?.name ?? conn.toRoadId} at {node?.name ?? conn.nodeId}
                      </p>
                    </div>
                    <button
                      onClick={onDeleteSelected}
                      className="rounded border border-rose-200 p-1 text-rose-600 hover:bg-rose-50"
                      title="Delete connector"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="space-y-0.5 text-[11px] text-slate-600">
                      <span>From Lane</span>
                      <select
                        value={conn.fromLane}
                        onChange={(e) => onUpdateConnector?.(makeOv({ fromLane: Number(e.target.value) }))}
                        className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-xs"
                      >
                        {Array.from({ length: Math.max(1, inLanes) }, (_, l) => (
                          <option key={l} value={l}>Lane {l + 1}</option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-0.5 text-[11px] text-slate-600">
                      <span>To Lane</span>
                      <select
                        value={conn.toLane}
                        onChange={(e) => onUpdateConnector?.(makeOv({ toLane: Number(e.target.value) }))}
                        className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-xs"
                      >
                        {Array.from({ length: Math.max(1, outLanes) }, (_, l) => (
                          <option key={l} value={l}>Lane {l + 1}</option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="space-y-0.5 text-[11px] text-slate-600">
                      <span>Extend From (m)</span>
                      <input
                        type="number"
                        step={0.5}
                        min={-6}
                        max={80}
                        value={conn.extendFromM}
                        onChange={(e) => onUpdateConnector?.(makeOv({ extendFromM: Number(e.target.value) }))}
                        className="font-mono-num w-full rounded border border-slate-200 bg-white px-2 py-1 text-xs"
                      />
                    </label>
                    <label className="space-y-0.5 text-[11px] text-slate-600">
                      <span>Extend To (m)</span>
                      <input
                        type="number"
                        step={0.5}
                        min={0}
                        max={80}
                        value={conn.extendToM}
                        onChange={(e) => onUpdateConnector?.(makeOv({ extendToM: Number(e.target.value) }))}
                        className="font-mono-num w-full rounded border border-slate-200 bg-white px-2 py-1 text-xs"
                      />
                    </label>
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-slate-600">
                    <span>Splice Points: <strong>{conn.splicePoints.length}</strong></span>
                    <div className="flex gap-1.5">
                      <button
                        onClick={() => {
                          const mx = Math.round(((conn!.p0.x + conn!.p3.x) * 0.5) * 10) / 10;
                          const mz = Math.round(((conn!.p0.z + conn!.p3.z) * 0.5) * 10) / 10;
                          onUpdateConnector?.(makeOv({ splicePoints: [...conn!.splicePoints, { x: mx, z: mz }] }));
                        }}
                        className="rounded border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-medium text-sky-700 hover:bg-sky-100"
                      >
                        + Splice
                      </button>
                      {conn.splicePoints.length > 0 && (
                        <button
                          onClick={() => onUpdateConnector?.(makeOv({ splicePoints: [] }))}
                          className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[10px] text-slate-600 hover:bg-slate-50"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex gap-2">
                    <button
                      onClick={() => onUpdateConnector?.(makeOv({ disabled: !conn!.disabled }))}
                      className={`flex-1 rounded border px-2 py-1.5 text-[11px] font-medium ${
                        conn.disabled
                          ? 'border-amber-600 bg-amber-600 text-white'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {conn.disabled ? 'Enable Connector' : 'Disable Connector'}
                    </button>
                    {onResetConnector && (
                      <button
                        onClick={() => onResetConnector(conn!.id)}
                        className="rounded border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                  {onRestoreNodeConnectors && (network.connectorOverrides || []).some((o) => o.nodeId === conn!.nodeId) && (
                    <button
                      onClick={() => onRestoreNodeConnectors(conn!.nodeId)}
                      className="w-full rounded border border-sky-200 bg-sky-50 px-2 py-1 text-[10px] font-medium text-sky-700 hover:bg-sky-100"
                    >
                      Restore All Connectors at {node?.name ?? 'Node'}
                    </button>
                  )}
                  <p className="text-[10px] text-slate-400">
                    Drag the blue start or white end handle in 2D to move lanes or extend along the road. Click any amber + handle to splice.
                  </p>
                </section>
              );
            })()}

            {/* Empty hint when nothing selected */}
            {!selectedRoad && !selectedNode && !selectedIsland && selection?.kind !== 'connector' && (
              <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/60 p-3 text-[11px] leading-relaxed text-slate-500">
                Click any road, intersection, connector, median, island, or vehicle in the 2D plan to inspect and modify its geometry, demand, or control settings.
              </div>
            )}

            {/* Save / Export JSON + KML / KMZ (2D & 3D) */}
            <section className="space-y-2 border-t border-slate-200 pt-4">
              <div className="flex gap-2">
                <button
                  onClick={onExportJSON}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-2 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" /> Export JSON
                </button>
                <label className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-2 text-[11px] font-medium text-slate-700 hover:bg-slate-50">
                  <Upload className="h-3.5 w-3.5" /> Import JSON
                  <input
                    type="file"
                    accept=".json"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) onImportJSON(f);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
              {(onExportKML || onExportKMZ) && (
                <div className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 p-2">
                  <div className="flex items-center gap-1.5 text-[10px] font-semibold text-slate-700">
                    <Globe className="h-3 w-3 text-sky-600" />
                    Export to KML / KMZ (Google Earth)
                  </div>
                  <div className="grid grid-cols-4 gap-1">
                    <button
                      onClick={() => onExportKML?.('2d')}
                      className="rounded border border-slate-200 bg-white px-1 py-1 text-[10px] font-medium text-slate-700 hover:bg-slate-100"
                    >
                      2D KML
                    </button>
                    <button
                      onClick={() => onExportKMZ?.('2d')}
                      className="rounded border border-slate-200 bg-white px-1 py-1 text-[10px] font-medium text-slate-700 hover:bg-slate-100"
                    >
                      2D KMZ
                    </button>
                    <button
                      onClick={() => onExportKML?.('3d')}
                      className="rounded border border-slate-200 bg-white px-1 py-1 text-[10px] font-medium text-slate-700 hover:bg-slate-100"
                    >
                      3D KML
                    </button>
                    <button
                      onClick={() => onExportKMZ?.('3d')}
                      className="rounded border border-slate-200 bg-white px-1 py-1 text-[10px] font-medium text-slate-700 hover:bg-slate-100"
                    >
                      3D KMZ
                    </button>
                  </div>
                </div>
              )}
            </section>
          </>
        )}

        {/* ==================== WORLD TAB ==================== */}
        {tab === 'world' && (
          <WorldPanel
            network={network}
            snapshot={snapshot}
            selection={selection}
            activePlaceable={activePlaceable}
            activeTool={activeTool}
            riverDraftCount={riverDraftCount}
            onSelectPlaceable={onSelectPlaceable}
            onSetTool={onSetActiveTool || (() => {})}
            onFinishRiver={onFinishRiver}
            onCancelRiver={onCancelRiver}
            onUpdateNetwork={onUpdateNetwork}
            onAutoLandscape={onAutoLandscape}
            onAddRiver={onAddRiver}
            onAddInterchange={onAddInterchange}
            onUpdateAsset={onUpdateAsset}
            onUpdateProp={onUpdateProp}
            onUpdateRiver={onUpdateRiver}
            onDeleteSelected={onDeleteSelected}
          />
        )}

        {/* ==================== SIGNALS TAB ==================== */}
        {tab === 'signals' && (
          <>
            {signalNodes.length === 0 ? (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
                This network has no signalized intersections (e.g., it uses a roundabout or stop control). Select an intersection in the Network tab to switch it to Signalized.
              </div>
            ) : (
              <>
                {signalNodes.length > 1 && (
                  <div className="flex flex-wrap gap-1.5">
                    {signalNodes.map((sn) => (
                      <button
                        key={sn.id}
                        onClick={() => onUpdateNode(sn.id, {})}
                        className={`rounded-md border px-2.5 py-1 text-[11px] font-medium ${
                          activeSignalNode?.id === sn.id
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {sn.name}
                      </button>
                    ))}
                  </div>
                )}

                {activeSignalNode && (
                  <SignalGantt
                    node={activeSignalNode}
                    roads={network.roads}
                    cyclePos={snapshot.activePhaseByNode[activeSignalNode.id]?.cyclePos || 0}
                    activePhaseIndex={snapshot.activePhaseByNode[activeSignalNode.id]?.phaseIndex || 0}
                    activePhaseState={snapshot.activePhaseByNode[activeSignalNode.id]?.state || 'green'}
                    activeRemaining={snapshot.activePhaseByNode[activeSignalNode.id]?.remaining || 0}
                    onUpdatePlan={onUpdateSignalPlan}
                    onOptimizeWebster={onOptimizeWebster}
                  />
                )}
              </>
            )}
          </>
        )}

        {/* ==================== VEHICLES TAB ==================== */}
        {tab === 'vehicles' && (
          <>
            {/* Color Mode + Randomize */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-900">Vehicle Colour Mode</span>
                <button
                  onClick={() => onRerandomizeColors(network.colorMode === 'realistic' ? 'random' : network.colorMode)}
                  className="flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Shuffle className="h-3 w-3" /> Randomize
                </button>
              </div>
              <div className="grid grid-cols-3 gap-1">
                {([
                  ['realistic', 'Realistic'],
                  ['random', 'Random'],
                  ['vivid', 'Vivid'],
                  ['class', 'By Class'],
                  ['speed', 'Speed Map'],
                ] as [VehicleColorMode, string][]).map(([mode, label]) => (
                  <button
                    key={mode}
                    onClick={() => {
                      onUpdateNetwork((n) => ({ ...n, colorMode: mode }));
                      onRerandomizeColors(mode);
                    }}
                    className={`rounded border px-2 py-1.5 text-[11px] font-medium transition-colors ${
                      network.colorMode === mode
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </section>

            {/* Custom Vehicle Control / Manual Drive */}
            <section className="space-y-2.5 border-t border-slate-200 pt-4">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-900">Custom Vehicle Control</span>
                {manualVehicleId !== null && (
                  <button
                    onClick={() => onToggleManualVehicle(null)}
                    className="rounded bg-rose-600 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-rose-700"
                  >
                    Release Drive
                  </button>
                )}
              </div>

              {selectedVehicle ? (
                <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                  <div className="flex items-center justify-between">
                    <div className="font-medium text-slate-900">
                      #{selectedVehicle.id} · {VEHICLE_CLASSES[selectedVehicle.classId].name}
                    </div>
                    <span className="font-mono-num text-[11px] text-slate-600">
                      {(selectedVehicle.speed * 3.6).toFixed(1)} km/h
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() =>
                        onToggleManualVehicle(
                          selectedVehicle.isManual ? null : selectedVehicle.id,
                        )
                      }
                      className={`flex flex-1 items-center justify-center gap-1.5 rounded px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                        selectedVehicle.isManual
                          ? 'bg-sky-600 text-white hover:bg-sky-700'
                          : 'bg-slate-900 text-white hover:bg-slate-800'
                      }`}
                    >
                      <Gamepad2 className="h-3.5 w-3.5" />
                      {selectedVehicle.isManual ? 'Driving (WASD / Arrows)' : 'Drive This Vehicle'}
                    </button>
                    <input
                      type="color"
                      value={selectedVehicle.color}
                      onChange={(e) =>
                        onCustomizeVehicle(selectedVehicle.id, { color: e.target.value })
                      }
                      className="h-7 w-9 cursor-pointer rounded border border-slate-300 bg-white p-0.5"
                      title="Custom vehicle paint"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-slate-600">Custom Max Speed</span>
                      <span className="font-mono-num">
                        {Math.round(
                          selectedVehicle.customMaxSpeedKmh ??
                            VEHICLE_CLASSES[selectedVehicle.classId].maxSpeedKmh,
                        )}{' '}
                        km/h
                      </span>
                    </div>
                    <input
                      type="range"
                      min={15}
                      max={140}
                      step={5}
                      value={
                        selectedVehicle.customMaxSpeedKmh ??
                        VEHICLE_CLASSES[selectedVehicle.classId].maxSpeedKmh
                      }
                      onChange={(e) =>
                        onCustomizeVehicle(selectedVehicle.id, {
                          customMaxSpeedKmh: Number(e.target.value),
                        })
                      }
                      className="w-full"
                    />
                  </div>

                  {selectedVehicle.isManual && (
                    <div className="rounded border border-sky-200 bg-sky-50 px-2 py-1 text-[10px] text-sky-900">
                      Use <b>W / S</b> or <b>↑ / ↓</b> for throttle &amp; brake, <b>A / D</b> or <b>← / →</b> to steer, <b>Shift</b> to boost.
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="text-[11px] text-slate-500">
                    Click any vehicle in 2D/3D to inspect or drive, or spawn one now:
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {(['car', 'bus', 'truck_semi', 'motorcycle', 'emergency', 'bicycle'] as VehicleClassId[]).map(
                      (cid) => (
                        <button
                          key={cid}
                          onClick={() => onSpawnCustomVehicle(cid, cid === 'car' || cid === 'emergency')}
                          className="rounded border border-slate-200 bg-white px-2 py-1.5 text-[10px] font-medium text-slate-700 hover:bg-slate-50"
                        >
                          + {VEHICLE_CLASSES[cid].shortName}
                        </button>
                      ),
                    )}
                  </div>
                </div>
              )}
            </section>

            {/* All 9 Vehicle Classes Mix */}
            <section className="space-y-2.5 border-t border-slate-200 pt-4">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-900">Fleet Class Mix</span>
                <span className="font-mono-num text-[10px] text-slate-500">Sum {totalMix}%</span>
              </div>

              <div className="grid grid-cols-2 gap-1">
                {Object.entries(FLEET_MIX_PRESETS).map(([k, preset]) => (
                  <button
                    key={k}
                    onClick={() =>
                      onUpdateNetwork((n) => ({ ...n, fleetMix: { ...preset.mix } }))
                    }
                    className="rounded border border-slate-200 bg-white px-2 py-1 text-[10px] font-medium text-slate-700 hover:bg-slate-50"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <div className="space-y-2 pt-1">
                {VEHICLE_CLASS_LIST.map((cid) => {
                  const spec = VEHICLE_CLASSES[cid];
                  const val = network.fleetMix[cid] ?? 0;
                  return (
                    <div key={cid} className="space-y-0.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="h-2.5 w-2.5 rounded-sm"
                            style={{ backgroundColor: spec.classColor }}
                          />
                          <span className="font-medium text-slate-800">{spec.name}</span>
                          <span className="font-mono-num text-[10px] text-slate-400">
                            {spec.length}m · PCE {spec.pce}
                          </span>
                        </div>
                        <span className="font-mono-num font-semibold text-slate-900">{val}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={80}
                        step={1}
                        value={val}
                        onChange={(e) =>
                          onUpdateNetwork((n) => ({
                            ...n,
                            fleetMix: { ...n.fleetMix, [cid]: Number(e.target.value) },
                          }))
                        }
                        className="w-full"
                      />
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Agent Resizing (Varying lengths/widths/heights per vehicle class) */}
            <section className="space-y-2.5 border-t border-slate-200 pt-4">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-900">Agent Resizing</span>
                <button
                  onClick={() =>
                    onUpdateNetwork((n) => ({
                      ...n,
                      fleetSizeMultipliers: undefined,
                      vehicleLengthVariance: 0.1,
                    }))
                  }
                  className="flex items-center gap-0.5 text-[10px] font-medium text-slate-500 hover:text-slate-900"
                >
                  <RotateCcw className="h-2.5 w-2.5" /> Reset
                </button>
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-slate-600">Random Length Variance</span>
                  <span className="font-mono-num">
                    ±{Math.round((network.vehicleLengthVariance ?? 0.1) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={0.3}
                  step={0.02}
                  value={network.vehicleLengthVariance ?? 0.1}
                  onChange={(e) =>
                    onUpdateNetwork((n) => ({
                      ...n,
                      vehicleLengthVariance: Number(e.target.value),
                    }))
                  }
                  className="w-full"
                />
              </div>
              <div className="space-y-1.5">
                {(['car', 'bus', 'truck_su', 'truck_semi', 'van'] as VehicleClassId[]).map((cid) => {
                  const spec = VEHICLE_CLASSES[cid];
                  const mult = network.fleetSizeMultipliers?.[cid] ?? {
                    length: 1,
                    width: 1,
                    height: 1,
                  };
                  const setMult = (patch: Partial<{ length: number; width: number; height: number }>) =>
                    onUpdateNetwork((n) => ({
                      ...n,
                      fleetSizeMultipliers: {
                        ...(n.fleetSizeMultipliers || {}),
                        [cid]: { ...mult, ...patch },
                      },
                    }));
                  return (
                    <div key={cid} className="space-y-1 rounded border border-slate-200 bg-slate-50 p-1.5">
                      <div className="flex items-center justify-between text-[10px]">
                        <span className="font-semibold text-slate-800">{spec.shortName}</span>
                        <span className="font-mono-num text-slate-500">
                          {(spec.length * mult.length).toFixed(1)}×{(spec.width * mult.width).toFixed(1)}×{(spec.height * mult.height).toFixed(1)}m
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-1.5">
                        <label className="space-y-0.5">
                          <span className="text-[9px] text-slate-500">L {mult.length.toFixed(1)}×</span>
                          <input
                            type="range"
                            min={0.6}
                            max={1.8}
                            step={0.05}
                            value={mult.length}
                            onChange={(e) => setMult({ length: Number(e.target.value) })}
                            className="w-full"
                          />
                        </label>
                        <label className="space-y-0.5">
                          <span className="text-[9px] text-slate-500">W {mult.width.toFixed(1)}×</span>
                          <input
                            type="range"
                            min={0.75}
                            max={1.4}
                            step={0.05}
                            value={mult.width}
                            onChange={(e) => setMult({ width: Number(e.target.value) })}
                            className="w-full"
                          />
                        </label>
                        <label className="space-y-0.5">
                          <span className="text-[9px] text-slate-500">H {mult.height.toFixed(1)}×</span>
                          <input
                            type="range"
                            min={0.7}
                            max={1.6}
                            step={0.05}
                            value={mult.height}
                            onChange={(e) => setMult({ height: Number(e.target.value) })}
                            className="w-full"
                          />
                        </label>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* IDM Car-Following Model */}
            <section className="space-y-2.5 border-t border-slate-200 pt-4">
              <div className="font-semibold text-slate-900">Driver Behavior (IDM)</div>
              <div className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-slate-600">Safe Time Headway (T)</span>
                  <span className="font-mono-num">{network.driverParams.timeHeadway.toFixed(2)} s</span>
                </div>
                <input
                  type="range"
                  min={0.7}
                  max={2.8}
                  step={0.05}
                  value={network.driverParams.timeHeadway}
                  onChange={(e) =>
                    onUpdateNetwork((n) => ({
                      ...n,
                      driverParams: { ...n.driverParams, timeHeadway: Number(e.target.value) },
                    }))
                  }
                  className="w-full"
                />
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-slate-600">Standstill Jam Gap (s0)</span>
                  <span className="font-mono-num">{network.driverParams.minGap.toFixed(1)} m</span>
                </div>
                <input
                  type="range"
                  min={1.0}
                  max={6.0}
                  step={0.2}
                  value={network.driverParams.minGap}
                  onChange={(e) =>
                    onUpdateNetwork((n) => ({
                      ...n,
                      driverParams: { ...n.driverParams, minGap: Number(e.target.value) },
                    }))
                  }
                  className="w-full"
                />
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-slate-600">Aggression / Accel Scale</span>
                  <span className="font-mono-num">{network.driverParams.accelScale.toFixed(2)}×</span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={1.8}
                  step={0.05}
                  value={network.driverParams.accelScale}
                  onChange={(e) =>
                    onUpdateNetwork((n) => ({
                      ...n,
                      driverParams: { ...n.driverParams, accelScale: Number(e.target.value) },
                    }))
                  }
                  className="w-full"
                />
              </div>
            </section>
          </>
        )}

        {/* ==================== CAPACITY REPORTS & DISPLAYS TAB ==================== */}
        {tab === 'analysis' && (
          <div className="space-y-2 pb-4">
            <CapacityReportsPanel
              network={network}
              snapshot={snapshot}
              siteDisplayMode={siteDisplayMode}
              onChangeSiteDisplayMode={onChangeSiteDisplayMode ?? (() => {})}
              onExportCSV={onExportCSV}
            />

            {/* Intersection Conflict Points Summary */}
            <div className="px-3.5">
              {(() => {
                const conflicts = snapshot.conflicts || [];
                const crossing = conflicts.filter((c) => c.kind === 'crossing').length;
                const merging = conflicts.filter((c) => c.kind === 'merging').length;
                const diverging = conflicts.filter((c) => c.kind === 'diverging').length;
                return (
                  <div className="space-y-2 border-t border-slate-200 pt-3">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-900">
                      <Crosshair className="h-3.5 w-3.5 text-rose-600" />
                      Conflict Areas ({conflicts.length})
                    </div>
                    <div className="grid grid-cols-3 gap-1.5 text-center">
                      <div className="rounded border border-rose-200 bg-rose-50 px-1.5 py-1">
                        <div className="font-mono-num text-sm font-bold text-rose-700">{crossing}</div>
                        <div className="text-[9px] text-rose-800">Crossing</div>
                      </div>
                      <div className="rounded border border-amber-200 bg-amber-50 px-1.5 py-1">
                        <div className="font-mono-num text-sm font-bold text-amber-700">{merging}</div>
                        <div className="text-[9px] text-amber-800">Merging</div>
                      </div>
                      <div className="rounded border border-sky-200 bg-sky-50 px-1.5 py-1">
                        <div className="font-mono-num text-sm font-bold text-sky-700">{diverging}</div>
                        <div className="text-[9px] text-sky-800">Diverging</div>
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* HCM Threshold Reference */}
            <div className="space-y-1 border-t border-slate-200 px-3.5 pt-3 text-[10px] text-slate-500">
              <div className="font-medium text-slate-700">HCM Signalized LOS Thresholds (s/veh)</div>
              <div className="font-mono-num grid grid-cols-3 gap-x-2 gap-y-0.5">
                <span>A: ≤ 10s</span>
                <span>B: 10–20s</span>
                <span>C: 20–35s</span>
                <span>D: 35–55s</span>
                <span>E: 55–80s</span>
                <span>F: &gt; 80s</span>
              </div>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
