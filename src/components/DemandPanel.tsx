import React, { useMemo, useState } from 'react';
import { Check, GitBranch, Play, Scale, Shuffle } from 'lucide-react';
import {
  applyFourStepToNetwork,
  computeLogitRouteShares,
  computeModeSplitSummary,
  computeODMatrix,
  discoverRoutesForOD,
  ensureSyncedFourStep,
} from '../engine/fourStep';
import { buildRoadGeometryMap, classifyTurn } from '../engine/geometry';
import { DEFAULT_SIM_PHASES, VEHICLE_CLASSES } from '../data/presets';
import {
  FourStepConfig,
  FourStepModeSplit,
  RoadSegment,
  SimulationPhaseConfig,
  TrafficNetwork,
  VehicleClassId,
} from '../types/traffic';

interface DemandPanelProps {
  network: TrafficNetwork;
  onUpdateNetwork: (updater: (prev: TrafficNetwork) => TrafficNetwork) => void;
  onUpdateRoad: (roadId: string, patch: Partial<RoadSegment>) => void;
}

type DemandSection = 'direct' | 'phases' | 'gen' | 'dist' | 'mode' | 'assign';

const VOLUME_CLASSES: { id: VehicleClassId; label: string }[] = [
  { id: 'car', label: 'Cars' },
  { id: 'truck_semi', label: 'Heavy' },
  { id: 'bus', label: 'Buses' },
  { id: 'motorcycle', label: 'Moto' },
  { id: 'taxi', label: 'Combis' },
  { id: 'tractor', label: 'Tractors' },
  { id: 'van', label: 'Vans' },
  { id: 'bicycle', label: 'Bikes' },
];

export const DemandPanel: React.FC<DemandPanelProps> = ({
  network,
  onUpdateNetwork,
  onUpdateRoad,
}) => {
  const [section, setSection] = useState<DemandSection>('direct');
  const [appliedToast, setAppliedToast] = useState(false);

  const config = useMemo(() => ensureSyncedFourStep(network), [network]);
  const nodeMap = useMemo(
    () => new Map(network.nodes.map((n) => [n.id, n])),
    [network.nodes],
  );
  const od = useMemo(() => computeODMatrix(network, config), [network, config]);
  const totalPersonTrips = useMemo(
    () => Object.values(od).reduce((a, b) => a + b, 0),
    [od],
  );
  const modeSummary = useMemo(
    () =>
      computeModeSplitSummary(
        totalPersonTrips,
        config.modeSplit,
        config.avgCarOccupancy,
        config.avgTaxiOccupancy,
        config.avgBusOccupancy,
      ),
    [totalPersonTrips, config.modeSplit, config.avgCarOccupancy, config.avgTaxiOccupancy, config.avgBusOccupancy],
  );

  const updateConfig = (patch: Partial<FourStepConfig>) => {
    onUpdateNetwork((prev) => {
      const cur = ensureSyncedFourStep(prev);
      return { ...prev, fourStep: { ...cur, ...patch } };
    });
  };

  const handleBalancePA = () => {
    const sumP = config.zones.reduce((a, z) => a + z.production, 0);
    const sumA = config.zones.reduce((a, z) => a + z.attraction, 0);
    if (sumA <= 0 || sumP <= 0) return;
    const scale = sumP / sumA;
    updateConfig({
      zones: config.zones.map((z) => ({
        ...z,
        attraction: Math.round(z.attraction * scale),
      })),
    });
  };

  const handleApply = () => {
    onUpdateNetwork((prev) => applyFourStepToNetwork(prev, ensureSyncedFourStep(prev)));
    setAppliedToast(true);
    window.setTimeout(() => setAppliedToast(false), 1800);
  };

  const handleAutoRoutes = (mode: 'shortest' | 'logit') => {
    const nextShares: Record<string, number[]> = { ...config.routeShares };
    for (const zi of config.zones) {
      for (const zj of config.zones) {
        if (zi.nodeId === zj.nodeId) continue;
        const key = `${zi.nodeId}->${zj.nodeId}`;
        const routes = discoverRoutesForOD(network, zi.nodeId, zj.nodeId, 4);
        if (routes.length === 0) continue;
        if (mode === 'shortest') {
          nextShares[key] = routes.map((_, idx) => (idx === 0 ? 100 : 0));
        } else {
          nextShares[key] = computeLogitRouteShares(routes);
        }
      }
    }
    updateConfig({ routeShares: nextShares });
  };

  const totalP = config.zones.reduce((a, z) => a + z.production, 0);
  const totalA = config.zones.reduce((a, z) => a + z.attraction, 0);

  return (
    <div className="space-y-3 p-3.5 text-xs">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-xs font-semibold text-slate-900">Traffic Demand &amp; 4-Step Model</h3>
          <p className="text-[10px] text-slate-500">
            Input direct link volumes or route OD trips through Generation → Distribution → Mode Split → Assignment.
          </p>
        </div>
      </div>

      {/* Sub-navigation pills */}
      <div className="grid grid-cols-6 gap-0.5 rounded-md border border-slate-200 bg-slate-100 p-0.5 text-[9.5px] font-medium">
        {([
          ['direct', 'Volumes'],
          ['phases', 'Phases'],
          ['gen', '1.Gen'],
          ['dist', '2.OD'],
          ['mode', '3.Mode'],
          ['assign', '4.Route'],
        ] as const).map(([k, lbl]) => (
          <button
            key={k}
            onClick={() => setSection(k)}
            className={`rounded py-1 transition-colors whitespace-nowrap ${
              section === k ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {lbl}
          </button>
        ))}
      </div>

      {/* Direct Traffic Volumes & Turn Splits */}
      {section === 'direct' && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between rounded border border-slate-200 bg-slate-50 px-2.5 py-2">
            <span className="text-[11px] font-medium text-slate-700">Demand Multiplier</span>
            <div className="flex items-center gap-2">
              <input
                type="range"
                min={0.25}
                max={2.5}
                step={0.05}
                value={network.demandMultiplier}
                onChange={(e) =>
                  onUpdateNetwork((n) => ({ ...n, demandMultiplier: Number(e.target.value) }))
                }
                className="w-24 accent-slate-900"
              />
              <span className="font-mono-num w-9 text-right text-[11px] font-semibold">
                {network.demandMultiplier.toFixed(2)}×
              </span>
            </div>
          </div>

          <div className="flex items-center justify-between rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5">
            <span className="text-[11px] font-medium text-slate-700">Peak Hour Factor (PHF)</span>
            <input
              type="number"
              min={0.65}
              max={1.0}
              step={0.01}
              value={network.peakHourFactor}
              onChange={(e) =>
                onUpdateNetwork((n) => ({
                  ...n,
                  peakHourFactor: Math.max(0.65, Math.min(1.0, Number(e.target.value))),
                }))
              }
              className="font-mono-num w-16 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-right text-[11px]"
            />
          </div>

          <div className="space-y-2">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              Road Link Volumes (veh/h) &amp; Turn Splits (%)
            </div>
            {network.roads.map((r) => {
              const nf = nodeMap.get(r.fromNodeId);
              const nt = nodeMap.get(r.toNodeId);
              return (
                <div key={r.id} className="space-y-1.5 rounded-md border border-slate-200 bg-white p-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-slate-800">{r.name}</span>
                    <span className="text-[9px] text-slate-400">
                      {nf?.name ?? r.fromNodeId} ↔ {nt?.name ?? r.toNodeId}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="space-y-0.5">
                      <span className="text-[10px] text-slate-500">Fwd (→ {nt?.name.split(' ')[0] ?? 'to'})</span>
                      <input
                        type="number"
                        min={0}
                        max={4000}
                        step={20}
                        value={r.volumeForward}
                        onChange={(e) =>
                          onUpdateRoad(r.id, { volumeForward: Math.max(0, Number(e.target.value)) })
                        }
                        className="font-mono-num w-full rounded border border-slate-200 px-1.5 py-1 text-[11px]"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[10px] text-slate-500">Bwd (→ {nf?.name.split(' ')[0] ?? 'from'})</span>
                      <input
                        type="number"
                        min={0}
                        max={4000}
                        step={20}
                        value={r.volumeBackward}
                        onChange={(e) =>
                          onUpdateRoad(r.id, { volumeBackward: Math.max(0, Number(e.target.value)) })
                        }
                        className="font-mono-num w-full rounded border border-slate-200 px-1.5 py-1 text-[11px]"
                      />
                    </label>
                  </div>
                  <div className="grid grid-cols-3 gap-1 pt-0.5">
                    {(['left', 'through', 'right'] as const).map((k) => {
                      const tv = r.turnVolumesForward ?? {
                        left: Math.round((r.volumeForward * r.turnSplitForward.left) / 100),
                        through: Math.round((r.volumeForward * r.turnSplitForward.through) / 100),
                        right: Math.round((r.volumeForward * r.turnSplitForward.right) / 100),
                      };
                      return (
                        <label key={k} className="space-y-0.5">
                          <span className="text-[9px] text-slate-400 uppercase">{k} (vph)</span>
                          <input
                            type="number"
                            min={0}
                            max={3000}
                            step={10}
                            value={tv[k]}
                            onChange={(e) => {
                              const nextTv = { ...tv, [k]: Math.max(0, Number(e.target.value)) };
                              const total = nextTv.left + nextTv.through + nextTv.right;
                              onUpdateRoad(r.id, {
                                turnVolumesForward: nextTv,
                                volumeForward: total,
                                turnSplitForward:
                                  total > 0
                                    ? {
                                        left: Math.round((nextTv.left / total) * 100),
                                        through: Math.round((nextTv.through / total) * 100),
                                        right: Math.round((nextTv.right / total) * 100),
                                      }
                                    : r.turnSplitForward,
                              });
                            }}
                            className="font-mono-num w-full rounded border border-slate-200 px-1 py-0.5 text-[10px]"
                          />
                        </label>
                      );
                    })}
                  </div>
                  <div className="border-t border-slate-100 pt-1.5">
                    <div className="mb-1 text-[9px] font-semibold uppercase tracking-wide text-slate-400">
                      Vehicle Class Volumes (veh/h)
                    </div>
                    <div className="grid grid-cols-4 gap-1">
                      {VOLUME_CLASSES.map((vc) => {
                        const val = r.classVolumesForward?.[vc.id] ?? 0;
                        return (
                          <label key={vc.id} className="space-y-0.5">
                            <span className="text-[8.5px] text-slate-500 truncate block" title={VEHICLE_CLASSES[vc.id].name}>
                              {vc.label}
                            </span>
                            <input
                              type="number"
                              min={0}
                              max={2500}
                              step={5}
                              value={val}
                              onChange={(e) => {
                                const nextMap = {
                                  ...(r.classVolumesForward || {}),
                                  [vc.id]: Math.max(0, Number(e.target.value)),
                                };
                                const sum = Object.values(nextMap).reduce((a, b) => a + (b || 0), 0);
                                onUpdateRoad(r.id, {
                                  classVolumesForward: nextMap,
                                  volumeForward: sum > 0 ? sum : r.volumeForward,
                                });
                              }}
                              className="font-mono-num w-full rounded border border-slate-200 px-1 py-0.5 text-[9.5px]"
                            />
                          </label>
                        );
                      })}
                    </div>
                  </div>
                </div>
              );
            })}
            {network.roads.length === 0 && (
              <div className="rounded-md border border-dashed border-slate-300 bg-slate-50 p-3 text-center text-[10px] text-slate-500">
                Build roads first using the Road pallet on the left, then enter traffic volumes here.
              </div>
            )}
          </div>

          {/* Connected Road-to-Road OD Flow Assignment */}
          {network.roads.length >= 2 && (() => {
            const geoms = buildRoadGeometryMap(network);
            const activeNodes = network.nodes.filter((nd) => {
              if (nd.controlType === 'external') return false;
              let legCount = 0;
              for (const g of geoms.values()) {
                if (g.fromNode.id === nd.id || g.toNode.id === nd.id) legCount++;
              }
              return legCount >= 2;
            });
            if (activeNodes.length === 0) return null;
            return (
              <div className="space-y-2 border-t border-slate-200 pt-2.5">
                <div>
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-700">
                    Connected Road OD Assignment (veh/h)
                  </div>
                  <p className="text-[9.5px] text-slate-500">
                    Assign direct flows from any inbound road to each connected outbound road.
                  </p>
                </div>
                {activeNodes.map((nd) => {
                  const legs = Array.from(geoms.values()).filter(
                    (g) => g.fromNode.id === nd.id || g.toNode.id === nd.id,
                  );
                  return (
                    <div key={nd.id} className="space-y-1.5 rounded-md border border-slate-200 bg-white p-2">
                      <div className="text-[10.5px] font-semibold text-slate-800">{nd.name}</div>
                      {legs.map((inG) => {
                        const isTo = inG.toNode.id === nd.id;
                        const inDir: 'forward' | 'backward' = isTo ? 'forward' : 'backward';
                        const inLanes = inDir === 'forward' ? inG.road.lanesForward : inG.road.lanesBackward;
                        if (inLanes <= 0) return null;
                        const inHeading = inDir === 'forward'
                          ? Math.atan2(-inG.endUz, -inG.endUx)
                          : Math.atan2(-inG.startUz, -inG.startUx);
                        const vol = inDir === 'forward' ? inG.road.volumeForward : inG.road.volumeBackward;
                        const split = inDir === 'forward' ? inG.road.turnSplitForward : inG.road.turnSplitBackward;
                        const stored = inDir === 'forward' ? inG.road.turnVolumesForward : inG.road.turnVolumesBackward;
                        const tv = stored ?? {
                          left: Math.round((vol * split.left) / 100),
                          through: Math.round((vol * split.through) / 100),
                          right: Math.round((vol * split.right) / 100),
                        };
                        const outLegs = legs.filter((outG) => {
                          if (outG.road.id === inG.road.id) return false;
                          const outDir: 'forward' | 'backward' = outG.fromNode.id === nd.id ? 'forward' : 'backward';
                          return (outDir === 'forward' ? outG.road.lanesForward : outG.road.lanesBackward) > 0;
                        });
                        if (outLegs.length === 0) return null;
                        return (
                          <div key={`${nd.id}:${inG.road.id}:${inDir}`} className="rounded border border-slate-100 bg-slate-50/70 p-1.5">
                            <div className="mb-1 text-[9.5px] font-semibold text-slate-700">
                              From: {inG.road.name} ({inDir === 'forward' ? 'Fwd' : 'Bwd'})
                            </div>
                            <div className="space-y-1">
                              {outLegs.map((outG) => {
                                const outDir: 'forward' | 'backward' = outG.fromNode.id === nd.id ? 'forward' : 'backward';
                                const outHeading = outDir === 'forward'
                                  ? Math.atan2(outG.startUz, outG.startUx)
                                  : Math.atan2(outG.endUz, outG.endUx);
                                const turn = classifyTurn(inHeading, outHeading, network.handedness);
                                const key = turn === 'L' ? 'left' : turn === 'R' ? 'right' : 'through';
                                return (
                                  <div key={`${outG.road.id}:${outDir}`} className="flex items-center justify-between gap-2 text-[9.5px]">
                                    <span className="min-w-0 flex-1 truncate text-slate-600">
                                      → {outG.road.name} <span className="font-semibold text-slate-400">({turn})</span>
                                    </span>
                                    <input
                                      type="number"
                                      min={0}
                                      max={3000}
                                      step={10}
                                      value={tv[key]}
                                      onChange={(e) => {
                                        const val = Math.max(0, Number(e.target.value));
                                        const nextTv = { ...tv, [key]: val };
                                        const total = nextTv.left + nextTv.through + nextTv.right;
                                        const nextSplit = total > 0
                                          ? {
                                              left: Math.round((nextTv.left / total) * 100),
                                              through: Math.round((nextTv.through / total) * 100),
                                              right: Math.round((nextTv.right / total) * 100),
                                            }
                                          : split;
                                        if (inDir === 'forward') {
                                          onUpdateRoad(inG.road.id, {
                                            turnVolumesForward: nextTv,
                                            volumeForward: total,
                                            turnSplitForward: nextSplit,
                                          });
                                        } else {
                                          onUpdateRoad(inG.road.id, {
                                            turnVolumesBackward: nextTv,
                                            volumeBackward: total,
                                            turnSplitBackward: nextSplit,
                                          });
                                        }
                                      }}
                                      className="font-mono-num w-14 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-right text-[10px]"
                                    />
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            );
          })()}
        </div>
      )}

      {/* Simulation Analysis Phases: Warm-up, Analysis Peak (4x15 min), Cool-down */}
      {section === 'phases' && (() => {
        const sp: SimulationPhaseConfig = { ...DEFAULT_SIM_PHASES, ...(network.simPhases || {}) };
        const setSp = (patch: Partial<SimulationPhaseConfig>) =>
          onUpdateNetwork((n) => ({
            ...n,
            simPhases: { ...DEFAULT_SIM_PHASES, ...(n.simPhases || {}), ...patch },
          }));
        return (
          <div className="space-y-2.5">
            <label className="flex items-center justify-between rounded-md border border-slate-200 bg-slate-50 px-2.5 py-2 cursor-pointer">
              <span className="text-[11px] font-semibold text-slate-800">Enable Warm-up / Peak / Cool-down</span>
              <input
                type="checkbox"
                checked={sp.enabled}
                onChange={(e) => setSp({ enabled: e.target.checked })}
              />
            </label>

            <div className="space-y-1.5 rounded-md border border-amber-200 bg-amber-50/50 p-2.5">
              <div className="text-[11px] font-semibold text-amber-900">1. Warm-up Phase (Pre-Peak Seeding)</div>
              <p className="text-[9.5px] text-amber-800/80">
                Baseline shoulder flow so links, cycles, and queues reach steady state before t = 0s.
              </p>
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-0.5">
                  <span className="text-[9.5px] text-slate-600">Duration (min)</span>
                  <input
                    type="number"
                    min={0}
                    max={45}
                    step={5}
                    value={Math.round(sp.warmupSec / 60)}
                    onChange={(e) => setSp({ warmupSec: Math.max(0, Number(e.target.value)) * 60 })}
                    className="font-mono-num w-full rounded border border-amber-200 bg-white px-1.5 py-1 text-[11px]"
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="text-[9.5px] text-slate-600">Flow Factor (%)</span>
                  <input
                    type="number"
                    min={20}
                    max={100}
                    step={5}
                    value={Math.round(sp.warmupFactor * 100)}
                    onChange={(e) => setSp({ warmupFactor: Math.max(0.1, Math.min(1.5, Number(e.target.value) / 100)) })}
                    className="font-mono-num w-full rounded border border-amber-200 bg-white px-1.5 py-1 text-[11px]"
                  />
                </label>
              </div>
            </div>

            <div className="space-y-1.5 rounded-md border border-emerald-200 bg-emerald-50/50 p-2.5">
              <div className="text-[11px] font-semibold text-emerald-900">2. Analysis Phase (Peak Window)</div>
              <p className="text-[9.5px] text-emerald-800/80">
                Target window split into four 15-min slices adjusted by PHF ({network.peakHourFactor.toFixed(2)}).
              </p>
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-0.5">
                  <span className="text-[9.5px] text-slate-600">Duration (min)</span>
                  <input
                    type="number"
                    min={15}
                    max={120}
                    step={15}
                    value={Math.round(sp.analysisSec / 60)}
                    onChange={(e) => setSp({ analysisSec: Math.max(60, Number(e.target.value) * 60) })}
                    className="font-mono-num w-full rounded border border-emerald-200 bg-white px-1.5 py-1 text-[11px]"
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="text-[9.5px] text-slate-600">PHF</span>
                  <input
                    type="number"
                    min={0.65}
                    max={1.0}
                    step={0.01}
                    value={network.peakHourFactor}
                    onChange={(e) => onUpdateNetwork((n) => ({ ...n, peakHourFactor: Math.max(0.65, Math.min(1, Number(e.target.value))) }))}
                    className="font-mono-num w-full rounded border border-emerald-200 bg-white px-1.5 py-1 text-[11px]"
                  />
                </label>
              </div>
              <div className="grid grid-cols-4 gap-1 pt-0.5">
                {sp.sliceFactors.map((val, idx) => (
                  <label key={idx} className="space-y-0.5">
                    <span className="text-[9px] text-slate-600">Q{idx + 1} (×)</span>
                    <input
                      type="number"
                      min={0.3}
                      max={1.6}
                      step={0.05}
                      value={val}
                      onChange={(e) => {
                        const next = [...sp.sliceFactors] as [number, number, number, number];
                        next[idx] = Math.max(0.1, Number(e.target.value));
                        setSp({ sliceFactors: next });
                      }}
                      className="font-mono-num w-full rounded border border-emerald-200 bg-white px-1 py-0.5 text-center text-[10px]"
                    />
                  </label>
                ))}
              </div>
            </div>

            <div className="space-y-1.5 rounded-md border border-sky-200 bg-sky-50/50 p-2.5">
              <div className="text-[11px] font-semibold text-sky-900">3. Cool-down Phase (Post-Peak Clearance)</div>
              <p className="text-[9.5px] text-sky-800/80">
                Reduced demand after peak so vehicles complete routes for accurate travel times.
              </p>
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-0.5">
                  <span className="text-[9.5px] text-slate-600">Duration (min)</span>
                  <input
                    type="number"
                    min={0}
                    max={45}
                    step={5}
                    value={Math.round(sp.cooldownSec / 60)}
                    onChange={(e) => setSp({ cooldownSec: Math.max(0, Number(e.target.value)) * 60 })}
                    className="font-mono-num w-full rounded border border-sky-200 bg-white px-1.5 py-1 text-[11px]"
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="text-[9.5px] text-slate-600">Flow Factor (%)</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step={5}
                    value={Math.round(sp.cooldownFactor * 100)}
                    onChange={(e) => setSp({ cooldownFactor: Math.max(0, Math.min(1, Number(e.target.value) / 100)) })}
                    className="font-mono-num w-full rounded border border-sky-200 bg-white px-1.5 py-1 text-[11px]"
                  />
                </label>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Step 1: Trip Generation */}
      {section === 'gen' && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-[11px] font-semibold text-slate-800">Step 1 · Trip Generation</div>
              <div className="font-mono-num text-[10px] text-slate-500">
                Total P: {totalP} · Total A: {totalA} trips/h
              </div>
            </div>
            <button
              onClick={handleBalancePA}
              className="flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[10px] font-medium text-slate-700 hover:bg-slate-50"
            >
              <Scale className="h-3 w-3" /> Balance P=A
            </button>
          </div>

          <div className="overflow-hidden rounded border border-slate-200">
            <table className="w-full text-left text-[10px]">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-2 py-1.5 font-medium">Zone (TAZ)</th>
                  <th className="px-1.5 py-1.5 text-right font-medium">Prod (P)</th>
                  <th className="px-1.5 py-1.5 text-right font-medium">Attr (A)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {config.zones.map((z, idx) => {
                  const node = nodeMap.get(z.nodeId);
                  return (
                    <tr key={z.nodeId}>
                      <td className="px-2 py-1.5 font-medium text-slate-800">
                        Z{idx + 1}: {node?.name ?? z.nodeId}
                      </td>
                      <td className="px-1.5 py-1">
                        <input
                          type="number"
                          min={0}
                          max={5000}
                          step={25}
                          value={z.production}
                          onChange={(e) => {
                            const val = Math.max(0, Number(e.target.value));
                            updateConfig({
                              zones: config.zones.map((item) =>
                                item.nodeId === z.nodeId ? { ...item, production: val } : item,
                              ),
                            });
                          }}
                          className="font-mono-num w-full rounded border border-slate-200 px-1.5 py-0.5 text-right text-[10px]"
                        />
                      </td>
                      <td className="px-1.5 py-1">
                        <input
                          type="number"
                          min={0}
                          max={5000}
                          step={25}
                          value={z.attraction}
                          onChange={(e) => {
                            const val = Math.max(0, Number(e.target.value));
                            updateConfig({
                              zones: config.zones.map((item) =>
                                item.nodeId === z.nodeId ? { ...item, attraction: val } : item,
                              ),
                            });
                          }}
                          className="font-mono-num w-full rounded border border-slate-200 px-1.5 py-0.5 text-right text-[10px]"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Step 2: Trip Distribution (Gravity Model OD Matrix) */}
      {section === 'dist' && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="text-[11px] font-semibold text-slate-800">Step 2 · Gravity OD Matrix</div>
            <button
              onClick={() => updateConfig({ odOverrides: {} })}
              className="text-[10px] font-medium text-sky-700 hover:underline"
            >
              Reset overrides
            </button>
          </div>
          <label className="flex items-center justify-between gap-2 rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5">
            <span className="text-[10px] text-slate-600">Friction β (distance decay)</span>
            <div className="flex items-center gap-1.5">
              <input
                type="range"
                min={0.001}
                max={0.025}
                step={0.001}
                value={config.gravityBeta}
                onChange={(e) => updateConfig({ gravityBeta: Number(e.target.value) })}
                className="w-20 accent-slate-900"
              />
              <span className="font-mono-num text-[10px] font-semibold">
                {config.gravityBeta.toFixed(3)}
              </span>
            </div>
          </label>

          <div className="overflow-x-auto rounded border border-slate-200">
            <table className="w-full text-[10px]">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-1.5 py-1 text-left font-medium">O \ D</th>
                  {config.zones.map((_, j) => (
                    <th key={j} className="px-1 py-1 text-center font-medium">Z{j + 1}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="font-mono-num divide-y divide-slate-100">
                {config.zones.map((zi, i) => (
                  <tr key={zi.nodeId}>
                    <td className="px-1.5 py-1 font-sans font-semibold text-slate-700">Z{i + 1}</td>
                    {config.zones.map((zj) => {
                      if (zi.nodeId === zj.nodeId) {
                        return (
                          <td key={zj.nodeId} className="bg-slate-100 px-1 py-1 text-center text-slate-400">
                            —
                          </td>
                        );
                      }
                      const key = `${zi.nodeId}->${zj.nodeId}`;
                      const isOver = config.odOverrides[key] !== undefined;
                      return (
                        <td key={zj.nodeId} className="p-0.5">
                          <input
                            type="number"
                            min={0}
                            step={10}
                            value={od[key] ?? 0}
                            onChange={(e) => {
                              const next = { ...config.odOverrides, [key]: Math.max(0, Number(e.target.value)) };
                              updateConfig({ odOverrides: next });
                            }}
                            className={`w-12 rounded border px-1 py-0.5 text-center text-[10px] ${
                              isOver ? 'border-sky-500 bg-sky-50 font-semibold text-sky-900' : 'border-slate-200'
                            }`}
                          />
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="font-mono-num text-[10px] text-slate-500">
            Total Distributed Person-Trips: <strong>{totalPersonTrips}</strong> trips/h
          </div>
        </div>
      )}

      {/* Step 3: Mode Split */}
      {section === 'mode' && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="text-[11px] font-semibold text-slate-800">Step 3 · Mode Split</div>
            <span className="font-mono-num text-[10px] text-slate-500">
              Sum: {modeSummary.totalPct}% · {modeSummary.vehicleTrips} veh/h
            </span>
          </div>

          <div className="space-y-1.5">
            {([
              ['car', 'Private Car', modeSummary.byMode.car],
              ['taxi', 'Taxi / Minibus', modeSummary.byMode.taxi],
              ['bus', 'Bus / Transit', modeSummary.byMode.bus],
              ['motorcycle', 'Motorcycle', modeSummary.byMode.motorcycle],
              ['truck', 'Freight / Truck', modeSummary.byMode.truck],
              ['bicycle', 'Bicycle', modeSummary.byMode.bicycle],
              ['walk', 'Walking / Ped', modeSummary.byMode.walk],
            ] as [keyof FourStepModeSplit, string, { personTrips: number; vehTrips: number }][]).map(
              ([k, label, stats]) => (
                <div key={k} className="rounded border border-slate-200 bg-white px-2 py-1.5">
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="font-medium text-slate-800">{label}</span>
                    <span className="font-mono-num text-slate-500">
                      {stats.personTrips} pax → <strong>{stats.vehTrips}</strong> {k === 'walk' ? 'peds' : 'veh'}/h
                    </span>
                  </div>
                  <div className="mt-1 flex items-center gap-2">
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={1}
                      value={config.modeSplit[k]}
                      onChange={(e) =>
                        updateConfig({
                          modeSplit: { ...config.modeSplit, [k]: Number(e.target.value) },
                        })
                      }
                      className="flex-1 accent-slate-900"
                    />
                    <span className="font-mono-num w-8 text-right text-[10px] font-semibold">
                      {config.modeSplit[k]}%
                    </span>
                  </div>
                </div>
              ),
            )}
          </div>

          <div className="grid grid-cols-3 gap-1.5 rounded border border-slate-200 bg-slate-50 p-2">
            <label className="space-y-0.5">
              <span className="text-[9px] text-slate-500">Car occ</span>
              <input
                type="number"
                min={1}
                max={5}
                step={0.05}
                value={config.avgCarOccupancy}
                onChange={(e) => updateConfig({ avgCarOccupancy: Math.max(1, Number(e.target.value)) })}
                className="font-mono-num w-full rounded border border-slate-200 bg-white px-1 py-0.5 text-[10px]"
              />
            </label>
            <label className="space-y-0.5">
              <span className="text-[9px] text-slate-500">Taxi occ</span>
              <input
                type="number"
                min={1}
                max={16}
                step={0.5}
                value={config.avgTaxiOccupancy}
                onChange={(e) => updateConfig({ avgTaxiOccupancy: Math.max(1, Number(e.target.value)) })}
                className="font-mono-num w-full rounded border border-slate-200 bg-white px-1 py-0.5 text-[10px]"
              />
            </label>
            <label className="space-y-0.5">
              <span className="text-[9px] text-slate-500">Bus occ</span>
              <input
                type="number"
                min={4}
                max={80}
                step={1}
                value={config.avgBusOccupancy}
                onChange={(e) => updateConfig({ avgBusOccupancy: Math.max(1, Number(e.target.value)) })}
                className="font-mono-num w-full rounded border border-slate-200 bg-white px-1 py-0.5 text-[10px]"
              />
            </label>
          </div>
        </div>
      )}

      {/* Step 4: Traffic Assignment & Custom Route Selection */}
      {section === 'assign' && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-1">
            <div className="flex items-center gap-1 text-[11px] font-semibold text-slate-800">
              <GitBranch className="h-3.5 w-3.5" /> Step 4 · Route Assignment
            </div>
            <div className="flex gap-1">
              <button
                onClick={() => handleAutoRoutes('shortest')}
                className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[9px] font-medium text-slate-700 hover:bg-slate-50"
                title="All-or-Nothing shortest travel time"
              >
                AON
              </button>
              <button
                onClick={() => handleAutoRoutes('logit')}
                className="flex items-center gap-0.5 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[9px] font-medium text-slate-700 hover:bg-slate-50"
                title="Split proportionally by travel-time impedance"
              >
                <Shuffle className="h-2.5 w-2.5" /> Logit
              </button>
            </div>
          </div>

          <div className="max-h-72 space-y-2 overflow-y-auto pr-0.5">
            {config.zones.flatMap((zi, i) =>
              config.zones
                .filter((zj) => zj.nodeId !== zi.nodeId)
                .map((zj) => {
                  const key = `${zi.nodeId}->${zj.nodeId}`;
                  const trips = od[key] ?? 0;
                  if (trips <= 0) return null;
                  const routes = discoverRoutesForOD(network, zi.nodeId, zj.nodeId, 4);
                  if (routes.length === 0) return null;
                  const saved = config.routeShares[key];
                  const shares =
                    saved && saved.length === routes.length
                      ? saved
                      : computeLogitRouteShares(routes);

                  return (
                    <div key={key} className="space-y-1 rounded border border-slate-200 bg-white p-2">
                      <div className="flex items-center justify-between text-[10px]">
                        <span className="font-semibold text-slate-800">
                          Z{i + 1} → {nodeMap.get(zj.nodeId)?.name.split(' ')[0] ?? zj.nodeId}
                        </span>
                        <span className="font-mono-num text-slate-500">{trips} pax/h</span>
                      </div>
                      {routes.map((rt, rIdx) => (
                        <div key={rt.id} className="flex items-center gap-1.5 text-[9px]">
                          <span className="min-w-0 flex-1 truncate text-slate-600" title={rt.label}>
                            R{rIdx + 1}: {rt.label} ({rt.totalDistM}m)
                          </span>
                          <input
                            type="number"
                            min={0}
                            max={100}
                            step={5}
                            value={shares[rIdx] ?? 0}
                            onChange={(e) => {
                              const nextArr = [...shares];
                              nextArr[rIdx] = Math.max(0, Math.min(100, Number(e.target.value)));
                              updateConfig({
                                routeShares: { ...config.routeShares, [key]: nextArr },
                              });
                            }}
                            className="font-mono-num w-11 rounded border border-slate-200 px-1 py-0.5 text-right text-[10px]"
                          />
                          <span className="text-slate-400">%</span>
                        </div>
                      ))}
                    </div>
                  );
                }),
            )}
          </div>
        </div>
      )}

      {/* Prominent Apply 4-Step Demand Button */}
      {section !== 'direct' && (
        <button
          onClick={handleApply}
          className={`flex w-full items-center justify-center gap-1.5 rounded-md px-3 py-2 text-xs font-semibold transition-colors ${
            appliedToast
              ? 'bg-emerald-600 text-white'
              : 'bg-slate-900 text-white hover:bg-slate-800'
          }`}
        >
          {appliedToast ? (
            <>
              <Check className="h-3.5 w-3.5" /> Applied to Network Volumes &amp; Mode Split
            </>
          ) : (
            <>
              <Play className="h-3.5 w-3.5" /> Apply 4-Step Demand to Network
            </>
          )}
        </button>
      )}
    </div>
  );
};
