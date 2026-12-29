import React from 'react';
import { SlidersHorizontal, Plus, Trash2 } from 'lucide-react';
import { IntersectionNode, RoadSegment, SignalPhase, SignalPlan } from '../types/traffic';

interface SignalGanttProps {
  node: IntersectionNode;
  roads: RoadSegment[];
  cyclePos: number;
  activePhaseIndex: number;
  activePhaseState: 'green' | 'yellow' | 'red';
  activeRemaining: number;
  onUpdatePlan: (nodeId: string, plan: SignalPlan) => void;
  onOptimizeWebster: (nodeId: string) => void;
}

export const SignalGantt: React.FC<SignalGanttProps> = ({
  node,
  roads,
  cyclePos,
  activePhaseIndex,
  activePhaseState,
  activeRemaining,
  onUpdatePlan,
  onOptimizeWebster,
}) => {
  const plan = node.signalPlan;
  if (!plan || plan.phases.length === 0) {
    return (
      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
        No signal plan configured for this intersection. Switch control type to Signalized to edit phases.
      </div>
    );
  }

  const totalCycle = Math.max(
    1,
    plan.phases.reduce((a, p) => a + p.green + p.yellow + p.allRed, 0),
  );
  const connectedRoads = roads.filter((r) => r.fromNodeId === node.id || r.toNodeId === node.id);

  const updatePhase = (idx: number, patch: Partial<SignalPhase>) => {
    const phases = plan.phases.map((p, i) => (i === idx ? { ...p, ...patch } : p));
    const newCycle = Math.round(phases.reduce((a, p) => a + p.green + p.yellow + p.allRed, 0));
    onUpdatePlan(node.id, { ...plan, cycleLength: newCycle, phases });
  };

  const toggleGreenKey = (idx: number, key: string) => {
    const p = plan.phases[idx];
    const has = p.greenKeys.includes(key);
    const next = has ? p.greenKeys.filter((k) => k !== key) : [...p.greenKeys, key];
    updatePhase(idx, { greenKeys: next });
  };

  const addPhase = () => {
    const colors = ['#0284c7', '#16a34a', '#7c3aed', '#d97706', '#e11d48'];
    const newPhase: SignalPhase = {
      id: `ph_${Date.now()}`,
      name: `Phase ${plan.phases.length + 1}`,
      greenKeys: connectedRoads[0] ? [`${connectedRoads[0].id}:ALL`] : [],
      green: 16,
      yellow: 3.5,
      allRed: 1.5,
      color: colors[plan.phases.length % colors.length],
    };
    const phases = [...plan.phases, newPhase];
    const newCycle = Math.round(phases.reduce((a, p) => a + p.green + p.yellow + p.allRed, 0));
    onUpdatePlan(node.id, { ...plan, cycleLength: newCycle, phases });
  };

  const removePhase = (idx: number) => {
    if (plan.phases.length <= 2) return;
    const phases = plan.phases.filter((_, i) => i !== idx);
    const newCycle = Math.round(phases.reduce((a, p) => a + p.green + p.yellow + p.allRed, 0));
    onUpdatePlan(node.id, { ...plan, cycleLength: newCycle, phases });
  };

  return (
    <div className="space-y-4">
      {/* Summary Header & Webster Optimizer */}
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="text-xs font-semibold text-slate-900">{node.name}</div>
          <div className="font-mono-num text-[11px] text-slate-500">
            Cycle {totalCycle.toFixed(0)}s · Offset {plan.offset}s · Active P{activePhaseIndex + 1} ({activePhaseState.toUpperCase()} {activeRemaining.toFixed(1)}s)
          </div>
        </div>
        <button
          onClick={() => onOptimizeWebster(node.id)}
          className="flex shrink-0 items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-800 whitespace-nowrap transition-colors hover:bg-slate-50"
          title="Compute optimal cycle and green splits using Webster formula"
        >
          <SlidersHorizontal className="h-3 w-3 text-sky-600" />
          Optimize
        </button>
      </div>

      {/* Live Ring-Barrier Phase Timeline Bar */}
      <div className="space-y-1.5">
        <div className="relative h-9 w-full overflow-hidden rounded-md border border-slate-300 bg-slate-100">
          <div className="flex h-full w-full">
            {plan.phases.map((p, idx) => {
              const gW = (p.green / totalCycle) * 100;
              const yW = (p.yellow / totalCycle) * 100;
              const rW = (p.allRed / totalCycle) * 100;
              const isActive = idx === activePhaseIndex;
              return (
                <div
                  key={p.id}
                  className={`flex h-full transition-opacity ${isActive ? 'opacity-100' : 'opacity-70'}`}
                  style={{ width: `${gW + yW + rW}%` }}
                >
                  <div
                    className="flex h-full items-center justify-center overflow-hidden text-[10px] font-semibold text-white"
                    style={{ width: `${(gW / (gW + yW + rW)) * 100}%`, backgroundColor: p.color }}
                    title={`${p.name}: Green ${p.green}s`}
                  >
                    <span className="truncate px-1">P{idx + 1}</span>
                  </div>
                  <div
                    className="h-full bg-amber-400"
                    style={{ width: `${(yW / (gW + yW + rW)) * 100}%` }}
                    title={`Yellow ${p.yellow}s`}
                  />
                  <div
                    className="h-full bg-rose-600"
                    style={{ width: `${(rW / (gW + yW + rW)) * 100}%` }}
                    title={`All-Red ${p.allRed}s`}
                  />
                </div>
              );
            })}
          </div>
          {/* Live Playhead */}
          <div
            className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-slate-950"
            style={{ left: `${Math.min(100, (cyclePos / totalCycle) * 100)}%` }}
          />
        </div>
        <div className="font-mono-num flex justify-between text-[10px] text-slate-500">
          <span>0s</span>
          <span>{Math.round(totalCycle * 0.25)}s</span>
          <span>{Math.round(totalCycle * 0.5)}s</span>
          <span>{Math.round(totalCycle * 0.75)}s</span>
          <span>{totalCycle.toFixed(0)}s</span>
        </div>
      </div>

      {/* Coordination Offset Slider */}
      <div className="space-y-1 border-t border-slate-200 pt-3">
        <div className="flex justify-between text-xs">
          <span className="font-medium text-slate-700">Signal Offset (Progression)</span>
          <span className="font-mono-num text-slate-900">{plan.offset} s</span>
        </div>
        <input
          type="range"
          min={0}
          max={Math.max(10, Math.round(totalCycle))}
          step={1}
          value={plan.offset}
          onChange={(e) => onUpdatePlan(node.id, { ...plan, offset: Number(e.target.value) })}
          className="w-full"
        />
      </div>

      {/* Individual Phase Cards */}
      <div className="space-y-2.5 border-t border-slate-200 pt-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-800">Phase Timing Splits</span>
          <button
            onClick={addPhase}
            className="flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
          >
            <Plus className="h-3 w-3" /> Add Phase
          </button>
        </div>

        {plan.phases.map((p, idx) => (
          <div
            key={p.id}
            className={`space-y-2 rounded-lg border p-2.5 transition-colors ${
              idx === activePhaseIndex ? 'border-slate-400 bg-slate-50' : 'border-slate-200 bg-white'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: p.color }} />
                <input
                  value={p.name}
                  onChange={(e) => updatePhase(idx, { name: e.target.value })}
                  className="min-w-0 bg-transparent text-xs font-semibold text-slate-900 focus:outline-none"
                />
              </div>
              {plan.phases.length > 2 && (
                <button
                  onClick={() => removePhase(idx)}
                  className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-rose-600"
                  title="Remove Phase"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2">
              <label className="space-y-0.5">
                <span className="block text-[10px] text-slate-500">Green (s)</span>
                <input
                  type="number"
                  min={5}
                  max={120}
                  step={1}
                  value={p.green}
                  onChange={(e) => updatePhase(idx, { green: Math.max(5, Number(e.target.value)) })}
                  className="font-mono-num w-full rounded border border-slate-200 bg-white px-1.5 py-1 text-xs text-slate-900"
                />
              </label>
              <label className="space-y-0.5">
                <span className="block text-[10px] text-slate-500">Yellow (s)</span>
                <input
                  type="number"
                  min={2}
                  max={7}
                  step={0.5}
                  value={p.yellow}
                  onChange={(e) => updatePhase(idx, { yellow: Math.max(2, Number(e.target.value)) })}
                  className="font-mono-num w-full rounded border border-slate-200 bg-white px-1.5 py-1 text-xs text-slate-900"
                />
              </label>
              <label className="space-y-0.5">
                <span className="block text-[10px] text-slate-500">All-Red (s)</span>
                <input
                  type="number"
                  min={0.5}
                  max={5}
                  step={0.5}
                  value={p.allRed}
                  onChange={(e) => updatePhase(idx, { allRed: Math.max(0.5, Number(e.target.value)) })}
                  className="font-mono-num w-full rounded border border-slate-200 bg-white px-1.5 py-1 text-xs text-slate-900"
                />
              </label>
            </div>

            {/* Movement assignment & G/g signal code toggles */}
            <div className="space-y-1.5 pt-0.5">
              <div className="flex items-center justify-between text-[10px] text-slate-500">
                <span>Approach Phases (click G/g to switch permitted/restricted)</span>
              </div>
              <div className="flex flex-wrap gap-1">
                {connectedRoads.map((r) => {
                  const keyAll = `${r.id}:ALL`;
                  const isAll = p.greenKeys.includes(keyAll);
                  const currentCode = p.signalCodes?.[keyAll] ?? 'G';
                  const shortName = r.name.split(' ')[0];
                  const toggleCode = (e: React.MouseEvent) => {
                    e.stopPropagation();
                    const nextCode: 'G' | 'g' = currentCode === 'G' ? 'g' : 'G';
                    updatePhase(idx, {
                      signalCodes: { ...(p.signalCodes || {}), [keyAll]: nextCode },
                    });
                  };
                  return (
                    <div key={r.id} className="inline-flex items-center overflow-hidden rounded border border-slate-200">
                      <button
                        onClick={() => toggleGreenKey(idx, keyAll)}
                        className={`px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
                          isAll
                            ? 'bg-slate-900 text-white'
                            : p.greenKeys.some((k) => k.startsWith(`${r.id}:`))
                              ? 'bg-sky-50 text-sky-800'
                              : 'bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                        title={`Toggle all movements for ${r.name}`}
                      >
                        {shortName}
                      </button>
                      {isAll && (
                        <button
                          onClick={toggleCode}
                          className={`px-1.5 py-0.5 font-mono-num text-[10px] font-bold transition-colors ${
                            currentCode === 'G'
                              ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                              : 'bg-lime-500 text-slate-950 hover:bg-lime-400'
                          }`}
                          title={
                            currentCode === 'G'
                              ? 'G = Permitted full green (click for restricted g)'
                              : 'g = Restricted green, yield to opposing traffic (click for G)'
                          }
                        >
                          {currentCode}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="flex gap-3 text-[9px] text-slate-500">
                <span><b className="text-emerald-700">G</b> Permitted Green</span>
                <span><b className="text-lime-700">g</b> Restricted Green</span>
                <span><b className="text-amber-600">Y</b> Yellow</span>
                <span><b className="text-rose-600">R</b> Red</span>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
