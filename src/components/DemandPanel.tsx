import React, { useMemo, useState } from 'react';
import { GitBranch, Gauge, Plus, Trash2, Clock, Sparkles } from 'lucide-react';
import { VEHICLE_CLASSES, VEHICLE_CLASS_LIST } from '../data/presets';
import {
  RoadSegment,
  SimulationPhaseConfig,
  TrafficNetwork,
  VehicleClassId,
} from '../types/traffic';

interface DemandPanelProps {
  network: TrafficNetwork;
  onUpdateNetwork: (updater: (prev: TrafficNetwork) => TrafficNetwork) => void;
  onUpdateRoad: (roadId: string, patch: Partial<RoadSegment>) => void;
  activeSubTab?: 'volumes' | 'phases';
  selectedRoadId?: string;
}

const DEFAULT_PHASES: SimulationPhaseConfig = {
  enabled: true,
  warmupSec: 900,
  warmupFactor: 0.65,
  analysisSec: 3600,
  sliceFactors: [0.92, 1.0, 1.04, 0.94],
  cooldownSec: 900,
  cooldownFactor: 0.45,
};

export const DemandPanel: React.FC<DemandPanelProps> = ({
  network,
  onUpdateNetwork,
  onUpdateRoad,
  activeSubTab = 'volumes',
  selectedRoadId,
}) => {
  const [fallbackRoadId, setFallbackRoadId] = useState<string>(network.roads[0]?.id ?? '');
  const [dir, setDir] = useState<'forward' | 'backward'>('forward');
  const [destRoadId, setDestRoadId] = useState<string>('');

  const activeRoadId =
    selectedRoadId && network.roads.some((r) => r.id === selectedRoadId)
      ? selectedRoadId
      : network.roads.some((r) => r.id === fallbackRoadId)
        ? fallbackRoadId
        : network.roads[0]?.id ?? '';

  const road = network.roads.find((r) => r.id === activeRoadId) ?? network.roads[0];
  const phases = network.simPhases ?? DEFAULT_PHASES;

  const hl = network.highlightedLane;
  const laneCount = road ? (dir === 'forward' ? road.lanesForward : road.lanesBackward) : 0;
  const activeLaneIdx =
    hl && road && hl.roadId === road.id && hl.dir === dir
      ? Math.max(0, Math.min(Math.max(0, laneCount - 1), hl.laneIndex))
      : 0;

  const setSelectedLane = (idx: number) => {
    if (!road) return;
    onUpdateNetwork((n) => ({
      ...n,
      highlightedLane: { roadId: road.id, dir, laneIndex: idx },
    }));
  };

  // Downstream connected roads from the target node of the active approach
  const downstreamRoads = useMemo(() => {
    if (!road) return [];
    const targetNodeId = dir === 'forward' ? road.toNodeId : road.fromNodeId;
    return network.roads.filter(
      (r) =>
        r.id !== road.id &&
        (r.fromNodeId === targetNodeId || r.toNodeId === targetNodeId),
    );
  }, [network.roads, road, dir]);

  const routesForApproach = useMemo(() => {
    if (!road) return [];
    const list = network.fourStep?.routeShares?.[`${road.id}:${dir}`] ?? [];
    return list;
  }, [network.fourStep, road, dir]);

  const updatePhases = (patch: Partial<SimulationPhaseConfig>) => {
    onUpdateNetwork((n) => ({
      ...n,
      simPhases: { ...(n.simPhases ?? DEFAULT_PHASES), ...patch },
    }));
  };

  const updateClassVolume = (cid: VehicleClassId, vph: number) => {
    if (!road) return;
    const key = dir === 'forward' ? 'classVolumesForward' : 'classVolumesBackward';
    const nextMap = { ...(road[key] || {}), [cid]: Math.max(0, vph) };
    const sum = Object.values(nextMap).reduce((a, b) => a + (b || 0), 0);
    onUpdateRoad(road.id, {
      [key]: nextMap,
      ...(dir === 'forward' ? { volumeForward: sum } : { volumeBackward: sum }),
    });
  };

  return (
    <div className="space-y-4 p-3.5 text-xs">
      {/* ==================== SUB-TAB 1: VOLUMES & ROAD-TO-ROAD ROUTING ==================== */}
      {activeSubTab === 'volumes' && (
        <>
          {/* Global Demand Multiplier & PHF */}
          <section className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-900">
              <Gauge className="h-3.5 w-3.5 text-sky-600" />
              <span>Site Demand Scale &amp; PHF</span>
            </div>
            <div className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-600">Demand Multiplier</span>
                <span className="font-mono-num font-semibold text-slate-900">
                  {Math.round((network.demandMultiplier || 1) * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.25}
                max={2.5}
                step={0.05}
                value={network.demandMultiplier || 1}
                onChange={(e) =>
                  onUpdateNetwork((n) => ({ ...n, demandMultiplier: Number(e.target.value) }))
                }
                className="w-full"
              />
            </div>
            <div className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-600">Peak Hour Factor (PHF)</span>
                <span className="font-mono-num font-semibold text-slate-900">
                  {(network.peakHourFactor || 0.92).toFixed(2)}
                </span>
              </div>
              <input
                type="range"
                min={0.65}
                max={1.0}
                step={0.01}
                value={network.peakHourFactor || 0.92}
                onChange={(e) =>
                  onUpdateNetwork((n) => ({ ...n, peakHourFactor: Number(e.target.value) }))
                }
                className="w-full"
              />
            </div>
          </section>

          {/* Selected Road, Direction & Lane Selector (Syncs Yellow Highlight on 2D Canvas) */}
          {road ? (
            <section className="space-y-2.5 rounded-lg border border-slate-200 bg-white p-2.5">
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-[11px] font-semibold text-slate-900">Road &amp; Lane Volumes</span>
                <button
                  onClick={() =>
                    onUpdateNetwork((n) => ({
                      ...n,
                      highlightedLane: n.highlightedLane
                        ? null
                        : { roadId: road.id, dir, laneIndex: activeLaneIdx },
                    }))
                  }
                  className={`rounded border px-1.5 py-0.5 text-[9.5px] font-semibold ${
                    hl
                      ? 'border-amber-500 bg-amber-400 text-slate-950'
                      : 'border-slate-300 bg-slate-50 text-slate-600'
                  }`}
                >
                  {hl ? 'Yellow Highlight ON' : 'Highlight OFF'}
                </button>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                <select
                  value={road.id}
                  onChange={(e) => setFallbackRoadId(e.target.value)}
                  className="col-span-2 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium"
                >
                  {network.roads.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
                <select
                  value={dir}
                  onChange={(e) => setDir(e.target.value as 'forward' | 'backward')}
                  className="rounded border border-slate-200 bg-slate-50 px-1.5 py-1 text-[11px] font-semibold"
                >
                  <option value="forward">Fwd</option>
                  <option value="backward">Rev</option>
                </select>
              </div>

              {/* Per-Lane Selector Dropdown (L1, L2, L3...) */}
              {laneCount > 0 && (
                <div className="flex items-center justify-between rounded border border-amber-200 bg-amber-50/70 px-2 py-1">
                  <span className="text-[10.5px] font-medium text-amber-950">Active Lane</span>
                  <select
                    value={activeLaneIdx}
                    onChange={(e) => setSelectedLane(Number(e.target.value))}
                    className="rounded border border-amber-400 bg-white px-2 py-0.5 font-mono-num text-[11px] font-bold text-slate-900"
                  >
                    {Array.from({ length: laneCount }, (_, i) => (
                      <option key={i} value={i}>
                        L{i + 1}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Total Approach Volume + L/T/R Turning Volumes */}
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-0.5">
                  <span className="text-[10px] text-slate-500">Total Flow (veh/h)</span>
                  <input
                    type="number"
                    min={0}
                    max={6000}
                    step={25}
                    value={dir === 'forward' ? road.volumeForward : road.volumeBackward}
                    onChange={(e) => {
                      const val = Math.max(0, Number(e.target.value));
                      onUpdateRoad(
                        road.id,
                        dir === 'forward' ? { volumeForward: val } : { volumeBackward: val },
                      );
                    }}
                    className="font-mono-num w-full rounded border border-slate-200 px-2 py-1 text-xs font-semibold"
                  />
                </label>
                <div className="space-y-0.5">
                  <span className="text-[10px] text-slate-500">Turn Splits (L / T / R %)</span>
                  <div className="grid grid-cols-3 gap-1">
                    {(['left', 'through', 'right'] as const).map((k) => {
                      const split = dir === 'forward' ? road.turnSplitForward : road.turnSplitBackward;
                      return (
                        <input
                          key={k}
                          type="number"
                          min={0}
                          max={100}
                          step={5}
                          value={split[k]}
                          onChange={(e) => {
                            const nextSplit = { ...split, [k]: Math.max(0, Number(e.target.value)) };
                            onUpdateRoad(
                              road.id,
                              dir === 'forward'
                                ? { turnSplitForward: nextSplit }
                                : { turnSplitBackward: nextSplit },
                            );
                          }}
                          className="font-mono-num w-full rounded border border-slate-200 px-1 py-1 text-center text-[10.5px]"
                        />
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Volume Breakdown by Vehicle Class */}
              <div className="space-y-1.5 border-t border-slate-100 pt-2">
                <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  Volume by Vehicle Class (veh/h)
                </div>
                <div className="max-h-40 space-y-1 overflow-y-auto pr-0.5">
                  {VEHICLE_CLASS_LIST.map((cid) => {
                    const spec = VEHICLE_CLASSES[cid];
                    const clsVols =
                      dir === 'forward' ? road.classVolumesForward : road.classVolumesBackward;
                    const val = clsVols?.[cid] ?? 0;
                    return (
                      <div key={cid} className="flex items-center justify-between gap-2 text-[10.5px]">
                        <span className="flex items-center gap-1.5 text-slate-700">
                          <span
                            className="h-2 w-2 rounded-xs"
                            style={{ backgroundColor: spec.classColor }}
                          />
                          {spec.shortName}
                        </span>
                        <input
                          type="number"
                          min={0}
                          max={3000}
                          step={10}
                          value={val}
                          onChange={(e) => updateClassVolume(cid, Number(e.target.value))}
                          className="font-mono-num w-20 rounded border border-slate-200 px-1.5 py-0.5 text-right text-[10.5px]"
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>
          ) : (
            <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-3 text-[11px] text-slate-500">
              Draw or select a road to assign volumes and routes.
            </div>
          )}

          {/* Road-to-Road Route Assignment (Assign which downstream roads receive this volume) */}
          {road && (
            <section className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-900">
                <GitBranch className="h-3.5 w-3.5 text-emerald-700" />
                <span>Road-to-Road Route Assignment</span>
              </div>
              <p className="text-[10px] leading-snug text-slate-500">
                Select which outgoing roads receive traffic entering from <strong>{road.name} ({dir === 'forward' ? 'Fwd' : 'Rev'})</strong>:
              </p>

              {downstreamRoads.length === 0 ? (
                <div className="text-[10px] text-slate-400">
                  Connect this road to an intersection to route volume onto downstream roads.
                </div>
              ) : (
                <div className="space-y-1.5">
                  <div className="flex gap-1">
                    <select
                      value={destRoadId || downstreamRoads[0]?.id || ''}
                      onChange={(e) => setDestRoadId(e.target.value)}
                      className="flex-1 rounded border border-slate-200 bg-white px-2 py-1 text-[10.5px]"
                    >
                      {downstreamRoads.map((dr) => (
                        <option key={dr.id} value={dr.id}>
                          → {dr.name}
                        </option>
                      ))}
                    </select>
                    <button
                      onClick={() => {
                        const targetId = destRoadId || downstreamRoads[0]?.id;
                        if (!targetId) return;
                        const targetIdx = downstreamRoads.findIndex((r) => r.id === targetId);
                        if (targetIdx < 0) return;
                        const nextShares = downstreamRoads.map((_, idx) =>
                          idx === targetIdx ? 60 : Math.round(40 / Math.max(1, downstreamRoads.length - 1)),
                        );
                        onUpdateNetwork((n) => ({
                          ...n,
                          fourStep: {
                            zones: n.fourStep?.zones ?? [],
                            gravityBeta: n.fourStep?.gravityBeta ?? 0.01,
                            odOverrides: n.fourStep?.odOverrides ?? {},
                            modeSplit: n.fourStep?.modeSplit ?? {
                              car: 70,
                              taxi: 10,
                              bus: 5,
                              motorcycle: 3,
                              truck: 7,
                              bicycle: 2,
                              walk: 3,
                            },
                            avgCarOccupancy: n.fourStep?.avgCarOccupancy ?? 1.4,
                            avgBusOccupancy: n.fourStep?.avgBusOccupancy ?? 32,
                            avgTaxiOccupancy: n.fourStep?.avgTaxiOccupancy ?? 4,
                            routeShares: {
                              ...(n.fourStep?.routeShares || {}),
                              [`${road.id}:${dir}`]: nextShares,
                            },
                          },
                        }));
                      }}
                      className="flex items-center gap-1 rounded bg-emerald-700 px-2 py-1 text-[10px] font-semibold text-white hover:bg-emerald-800"
                    >
                      <Plus className="h-3 w-3" /> Prioritize
                    </button>
                  </div>

                  <div className="space-y-1">
                    {downstreamRoads.map((dr, idx) => {
                      const share =
                        routesForApproach[idx] ??
                        Math.round(100 / Math.max(1, downstreamRoads.length));
                      return (
                        <div
                          key={dr.id}
                          className="flex items-center justify-between gap-2 rounded border border-slate-200 bg-white px-2 py-1 text-[10.5px]"
                        >
                          <span className="truncate font-medium text-slate-800">→ {dr.name}</span>
                          <div className="flex items-center gap-1">
                            <input
                              type="number"
                              min={0}
                              max={100}
                              step={5}
                              value={share}
                              onChange={(e) => {
                                const val = Math.max(0, Math.min(100, Number(e.target.value)));
                                const base = downstreamRoads.map(
                                  (_, i) =>
                                    routesForApproach[i] ??
                                    Math.round(100 / Math.max(1, downstreamRoads.length)),
                                );
                                base[idx] = val;
                                onUpdateNetwork((n) => ({
                                  ...n,
                                  fourStep: {
                                    zones: n.fourStep?.zones ?? [],
                                    gravityBeta: n.fourStep?.gravityBeta ?? 0.01,
                                    odOverrides: n.fourStep?.odOverrides ?? {},
                                    modeSplit: n.fourStep?.modeSplit ?? {
                                      car: 70,
                                      taxi: 10,
                                      bus: 5,
                                      motorcycle: 3,
                                      truck: 7,
                                      bicycle: 2,
                                      walk: 3,
                                    },
                                    avgCarOccupancy: n.fourStep?.avgCarOccupancy ?? 1.4,
                                    avgBusOccupancy: n.fourStep?.avgBusOccupancy ?? 32,
                                    avgTaxiOccupancy: n.fourStep?.avgTaxiOccupancy ?? 4,
                                    routeShares: {
                                      ...(n.fourStep?.routeShares || {}),
                                      [`${road.id}:${dir}`]: base,
                                    },
                                  },
                                }));
                              }}
                              className="font-mono-num w-14 rounded border border-slate-200 px-1 py-0.5 text-right text-[10.5px]"
                            />
                            <span className="text-[10px] text-slate-400">%</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>
          )}
        </>
      )}

      {/* ==================== SUB-TAB 2: WARM-UP / ANALYSIS / COOL-DOWN PHASES ==================== */}
      {activeSubTab === 'phases' && (
        <section className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-900">
              <Clock className="h-3.5 w-3.5 text-sky-600" />
              <span>Simulation Period Phases</span>
            </div>
            <label className="flex items-center gap-1.5 text-[10.5px] font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={phases.enabled}
                onChange={(e) => updatePhases({ enabled: e.target.checked })}
              />
              Active
            </label>
          </div>

          {/* 1. Warm-up Phase */}
          <div className="space-y-1.5 rounded border border-amber-200 bg-amber-50/60 p-2">
            <div className="text-[10.5px] font-semibold text-amber-950">1. Warm-up Phase</div>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-0.5">
                <span className="text-[9.5px] text-slate-600">Duration (min)</span>
                <input
                  type="number"
                  min={0}
                  max={60}
                  step={5}
                  value={Math.round(phases.warmupSec / 60)}
                  onChange={(e) => updatePhases({ warmupSec: Math.max(0, Number(e.target.value) * 60) })}
                  className="font-mono-num w-full rounded border border-amber-200 bg-white px-1.5 py-0.5 text-[10.5px]"
                />
              </label>
              <label className="space-y-0.5">
                <span className="text-[9.5px] text-slate-600">Load Factor (%)</span>
                <input
                  type="number"
                  min={10}
                  max={100}
                  step={5}
                  value={Math.round(phases.warmupFactor * 100)}
                  onChange={(e) =>
                    updatePhases({ warmupFactor: Math.max(0.1, Math.min(1, Number(e.target.value) / 100)) })
                  }
                  className="font-mono-num w-full rounded border border-amber-200 bg-white px-1.5 py-0.5 text-[10.5px]"
                />
              </label>
            </div>
          </div>

          {/* 2. Analysis Phase (Peak Window) */}
          <div className="space-y-1.5 rounded border border-emerald-200 bg-emerald-50/60 p-2">
            <div className="text-[10.5px] font-semibold text-emerald-950">2. Analysis Phase (Peak Window)</div>
            <label className="block space-y-0.5">
              <span className="text-[9.5px] text-slate-600">Peak Analysis Window (min)</span>
              <input
                type="number"
                min={15}
                max={180}
                step={15}
                value={Math.round(phases.analysisSec / 60)}
                onChange={(e) =>
                  updatePhases({ analysisSec: Math.max(900, Number(e.target.value) * 60) })
                }
                className="font-mono-num w-full rounded border border-emerald-200 bg-white px-1.5 py-0.5 text-[10.5px]"
              />
            </label>
            <div className="space-y-1 pt-1">
              <span className="text-[9.5px] text-slate-600">Four 15-Min Quarter Multipliers</span>
              <div className="grid grid-cols-4 gap-1">
                {([0, 1, 2, 3] as const).map((q) => (
                  <label key={q} className="space-y-0.5 text-center">
                    <span className="block text-[9px] font-semibold text-slate-500">Q{q + 1}</span>
                    <input
                      type="number"
                      min={0.5}
                      max={1.5}
                      step={0.02}
                      value={phases.sliceFactors[q]}
                      onChange={(e) => {
                        const next: [number, number, number, number] = [...phases.sliceFactors];
                        next[q] = Math.max(0.5, Math.min(1.5, Number(e.target.value)));
                        updatePhases({ sliceFactors: next });
                      }}
                      className="font-mono-num w-full rounded border border-emerald-200 bg-white px-1 py-0.5 text-center text-[10px]"
                    />
                  </label>
                ))}
              </div>
            </div>
          </div>

          {/* 3. Cool-down Phase */}
          <div className="space-y-1.5 rounded border border-sky-200 bg-sky-50/60 p-2">
            <div className="text-[10.5px] font-semibold text-sky-950">3. Cool-down Phase</div>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-0.5">
                <span className="text-[9.5px] text-slate-600">Duration (min)</span>
                <input
                  type="number"
                  min={0}
                  max={60}
                  step={5}
                  value={Math.round(phases.cooldownSec / 60)}
                  onChange={(e) =>
                    updatePhases({ cooldownSec: Math.max(0, Number(e.target.value) * 60) })
                  }
                  className="font-mono-num w-full rounded border border-sky-200 bg-white px-1.5 py-0.5 text-[10.5px]"
                />
              </label>
              <label className="space-y-0.5">
                <span className="text-[9.5px] text-slate-600">Load Factor (%)</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round(phases.cooldownFactor * 100)}
                  onChange={(e) =>
                    updatePhases({
                      cooldownFactor: Math.max(0, Math.min(1, Number(e.target.value) / 100)),
                    })
                  }
                  className="font-mono-num w-full rounded border border-sky-200 bg-white px-1.5 py-0.5 text-[10.5px]"
                />
              </label>
            </div>
          </div>
        </section>
      )}
    </div>
  );
};
