import React from 'react';
import {
  Fence,
  Layers,
  PawPrint,
  PersonStanding,
  Plus,
  Trash2,
  Trees,
  Waves,
  Check,
  X,
} from 'lucide-react';
import {
  EditorTool,
  EnvProp,
  FenceStyle,
  PlaceableKind,
  PropShape,
  RiverPath,
  SelectionTarget,
  SimulationSnapshot,
  StreetAsset,
  TrafficNetwork,
  VehicleClassId,
} from '../types/traffic';
import {
  BUILDING_META,
  getDefaultPolygonPoints,
  isBuildingType,
  isResizablePropType,
} from '../engine/propShapes';

interface WorldPanelProps {
  network: TrafficNetwork;
  snapshot: SimulationSnapshot;
  selection: SelectionTarget | null;
  activePlaceable: PlaceableKind;
  activeTool: EditorTool;
  riverDraftCount: number;
  onSelectPlaceable: (item: PlaceableKind) => void;
  onSetTool: (tool: EditorTool) => void;
  onFinishRiver: () => void;
  onCancelRiver: () => void;
  onUpdateNetwork: (updater: (prev: TrafficNetwork) => TrafficNetwork) => void;
  onAutoLandscape: () => void;
  onAddRiver: () => void;
  onAddInterchange: () => void;
  onUpdateAsset: (id: string, patch: Partial<StreetAsset>) => void;
  onUpdateProp: (id: string, patch: Partial<EnvProp>) => void;
  onUpdateRiver: (id: string, patch: Partial<RiverPath>) => void;
  onDeleteSelected: () => void;
}

export const WorldPanel: React.FC<WorldPanelProps> = ({
  network,
  snapshot,
  selection,
  activeTool,
  riverDraftCount,
  onSetTool,
  onFinishRiver,
  onCancelRiver,
  onUpdateNetwork,
  onAutoLandscape,
  onAddRiver,
  onAddInterchange,
  onUpdateAsset,
  onUpdateProp,
  onUpdateRiver,
  onDeleteSelected,
}) => {
  const selectedAsset =
    selection?.kind === 'asset'
      ? (network.assets || []).find((a) => a.id === selection.id) || null
      : null;
  const selectedProp =
    selection?.kind === 'prop'
      ? (network.envProps || []).find((p) => p.id === selection.id) || null
      : null;
  const selectedRiver =
    selection?.kind === 'river'
      ? (network.rivers || []).find((r) => r.id === selection.id) || null
      : null;

  const pedEnabled = network.pedestriansEnabled !== false;
  const pedTarget = network.pedestrianCount ?? 14;
  const animalEnabled = network.animalsEnabled !== false;
  const animalTarget = network.animalCount ?? 10;

  return (
    <div className="space-y-4">
      {/* Quick World Builders */}
      <section className="space-y-2">
        <div className="text-[11px] font-semibold text-slate-900">Quick World Builders</div>
        <div className="grid grid-cols-1 gap-1.5">
          <button
            onClick={onAutoLandscape}
            className="flex items-center justify-between rounded-md border border-slate-200 bg-white px-2.5 py-2 text-left text-[11px] font-medium text-slate-800 transition-colors hover:bg-slate-50"
          >
            <span className="flex items-center gap-2">
              <Trees className="h-3.5 w-3.5 text-emerald-600" />
              Auto-Landscape Reserve
            </span>
            <Plus className="h-3.5 w-3.5 text-slate-400" />
          </button>
          <button
            onClick={onAddRiver}
            className="flex items-center justify-between rounded-md border border-slate-200 bg-white px-2.5 py-2 text-left text-[11px] font-medium text-slate-800 transition-colors hover:bg-slate-50"
          >
            <span className="flex items-center gap-2">
              <Waves className="h-3.5 w-3.5 text-sky-600" />
              Add Scenic River
            </span>
            <Plus className="h-3.5 w-3.5 text-slate-400" />
          </button>
          <button
            onClick={onAddInterchange}
            className="flex items-center justify-between rounded-md border border-slate-200 bg-white px-2.5 py-2 text-left text-[11px] font-medium text-slate-800 transition-colors hover:bg-slate-50"
          >
            <span className="flex items-center gap-2">
              <Layers className="h-3.5 w-3.5 text-indigo-600" />
              Add Overpass Interchange
            </span>
            <Plus className="h-3.5 w-3.5 text-slate-400" />
          </button>
        </div>
      </section>

      {/* River Drawing */}
      <section className="space-y-2 border-t border-slate-200 pt-3.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold text-slate-900">River Channel</span>
          <span className="font-mono-num text-[10px] text-slate-500">
            {(network.rivers || []).length} built
          </span>
        </div>
        <button
          onClick={() => onSetTool(activeTool === 'river' ? 'select' : 'river')}
          className={`flex w-full items-center justify-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
            activeTool === 'river'
              ? 'border-sky-700 bg-sky-600 text-white'
              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
          }`}
        >
          <Waves className="h-3.5 w-3.5" />
          <span>{activeTool === 'river' ? 'Drawing River (Click 2D Plan)' : 'Draw Custom River'}</span>
        </button>

        {riverDraftCount > 0 && (
          <div className="flex items-center gap-1.5 rounded-md border border-sky-200 bg-sky-50 p-2">
            <span className="font-mono-num flex-1 text-[10px] font-medium text-sky-900">
              {riverDraftCount} river pts
            </span>
            <button
              onClick={onFinishRiver}
              disabled={riverDraftCount < 2}
              className="flex items-center gap-1 rounded bg-sky-700 px-2 py-1 text-[10px] font-medium text-white hover:bg-sky-800 disabled:opacity-40"
            >
              <Check className="h-3 w-3" /> Finish
            </button>
            <button
              onClick={onCancelRiver}
              className="flex items-center gap-1 rounded border border-sky-200 bg-white px-2 py-1 text-[10px] font-medium text-sky-800 hover:bg-sky-100"
            >
              <X className="h-3 w-3" /> Cancel
            </button>
          </div>
        )}

        {(network.rivers || []).length > 0 && (
          <div className="space-y-1">
            {(network.rivers || []).map((rv) => (
              <div
                key={rv.id}
                onClick={() => onUpdateRiver(rv.id, {})}
                className={`flex cursor-pointer items-center justify-between rounded border px-2 py-1 text-[10px] transition-colors ${
                  selectedRiver?.id === rv.id
                    ? 'border-sky-600 bg-sky-50 text-sky-900'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <span className="truncate font-medium">{rv.name}</span>
                <span className="font-mono-num text-slate-500">{rv.width.toFixed(0)}m wide</span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Pedestrians & Animals */}
      <section className="space-y-3 border-t border-slate-200 pt-3.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold text-slate-900">Pedestrians & Wildlife</span>
          <span className="font-mono-num text-[10px] text-slate-500">
            {snapshot.pedestrianCount ?? 0} ped · {snapshot.animalCount ?? 0} fauna
          </span>
        </div>

        <div className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[11px] font-medium text-slate-800">
              <PersonStanding className="h-3.5 w-3.5 text-slate-600" />
              Pedestrians
            </span>
            <button
              onClick={() =>
                onUpdateNetwork((n) => ({
                  ...n,
                  pedestriansEnabled: !(n.pedestriansEnabled !== false),
                }))
              }
              className={`rounded border px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                pedEnabled
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-300 bg-white text-slate-500'
              }`}
            >
              {pedEnabled ? 'On' : 'Off'}
            </button>
          </div>
          {pedEnabled && (
            <div className="space-y-1">
              <div className="flex justify-between text-[10px] text-slate-600">
                <span>Count</span>
                <span className="font-mono-num font-semibold text-slate-900">{pedTarget}</span>
              </div>
              <input
                type="range"
                min={0}
                max={40}
                step={1}
                value={pedTarget}
                onChange={(e) =>
                  onUpdateNetwork((n) => ({ ...n, pedestrianCount: Number(e.target.value) }))
                }
                className="w-full"
              />
            </div>
          )}
        </div>

        <div className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[11px] font-medium text-slate-800">
              <PawPrint className="h-3.5 w-3.5 text-slate-600" />
              Reserve Animals
            </span>
            <button
              onClick={() =>
                onUpdateNetwork((n) => ({
                  ...n,
                  animalsEnabled: !(n.animalsEnabled !== false),
                }))
              }
              className={`rounded border px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                animalEnabled
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-300 bg-white text-slate-500'
              }`}
            >
              {animalEnabled ? 'On' : 'Off'}
            </button>
          </div>
          {animalEnabled && (
            <div className="space-y-1">
              <div className="flex justify-between text-[10px] text-slate-600">
                <span>Count (outside reserve)</span>
                <span className="font-mono-num font-semibold text-slate-900">{animalTarget}</span>
              </div>
              <input
                type="range"
                min={0}
                max={28}
                step={1}
                value={animalTarget}
                onChange={(e) =>
                  onUpdateNetwork((n) => ({ ...n, animalCount: Number(e.target.value) }))
                }
                className="w-full"
              />
            </div>
          )}
        </div>
      </section>

      {/* Concise tip directing placement to left pallets to reduce UI duplication */}
      <section className="rounded-lg border border-dashed border-slate-300 bg-slate-50/70 px-3 py-2 text-[10px] leading-relaxed text-slate-600">
        Place houses, warehouses, shops, schools, hospitals, filling stations, grass patches, billboards, and fences from the <strong>Misc</strong> &amp; <strong>Aux</strong> pallets on the left. Select any item on the map to reshape, add a perimeter fence, or upload billboard artwork below.
      </section>

      {/* Selected Street Asset Editor */}
      {selectedAsset && (
        <section className="space-y-2.5 border-t border-slate-200 pt-3.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-900">
              Asset: {selectedAsset.type.replace(/_/g, ' ')}
            </span>
            <button
              onClick={onDeleteSelected}
              className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
              title="Delete asset"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-[11px]">
              <span className="text-slate-600">Rotation</span>
              <span className="font-mono-num">
                {Math.round((selectedAsset.rotation * 180) / Math.PI)}°
              </span>
            </div>
            <input
              type="range"
              min={-180}
              max={180}
              step={5}
              value={Math.round((selectedAsset.rotation * 180) / Math.PI)}
              onChange={(e) =>
                onUpdateAsset(selectedAsset.id, {
                  rotation: (Number(e.target.value) * Math.PI) / 180,
                })
              }
              className="w-full"
            />
          </div>

          {selectedAsset.type === 'fence' && (
            <div className="space-y-2 rounded border border-slate-200 bg-slate-50 p-2">
              <label className="block space-y-0.5">
                <span className="text-[10px] text-slate-600">Fence Style</span>
                <select
                  value={selectedAsset.fenceStyle ?? 'palisade'}
                  onChange={(e) =>
                    onUpdateAsset(selectedAsset.id, { fenceStyle: e.target.value as FenceStyle })
                  }
                  className="w-full rounded border border-slate-200 bg-white px-1.5 py-1 text-[10px]"
                >
                  <option value="palisade">Palisade Steel</option>
                  <option value="chain_link">Chain Link</option>
                  <option value="brick">Brick Wall</option>
                  <option value="timber">Timber</option>
                  <option value="wire">Wire Strand</option>
                </select>
              </label>
              <div className="space-y-1">
                <div className="flex justify-between text-[10px]">
                  <span className="text-slate-600">Length</span>
                  <span className="font-mono-num">{(selectedAsset.length ?? 16).toFixed(1)} m</span>
                </div>
                <input
                  type="range"
                  min={4}
                  max={80}
                  step={1}
                  value={selectedAsset.length ?? 16}
                  onChange={(e) => onUpdateAsset(selectedAsset.id, { length: Number(e.target.value) })}
                  className="w-full"
                />
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-[10px]">
                  <span className="text-slate-600">Height</span>
                  <span className="font-mono-num">{(selectedAsset.height ?? 2.0).toFixed(1)} m</span>
                </div>
                <input
                  type="range"
                  min={1.0}
                  max={4.0}
                  step={0.1}
                  value={selectedAsset.height ?? 2.0}
                  onChange={(e) => onUpdateAsset(selectedAsset.id, { height: Number(e.target.value) })}
                  className="w-full"
                />
              </div>
            </div>
          )}

          {(selectedAsset.type === 'guardrail' ||
            selectedAsset.type === 'bus_stop' ||
            selectedAsset.type === 'parking_bay') && (
            <>
              <div className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-600">
                  {selectedAsset.type === 'bus_stop'
                    ? 'Bus Bay Length'
                    : selectedAsset.type === 'parking_bay'
                      ? 'Parking Zone Length'
                      : 'Guardrail Length'}
                </span>
                <span className="font-mono-num">{(selectedAsset.length ?? 12).toFixed(1)} m</span>
              </div>
                <input
                  type="range"
                  min={6}
                  max={42}
                  step={1}
                  value={selectedAsset.length ?? 12}
                  onChange={(e) =>
                    onUpdateAsset(
                      selectedAsset.id,
                      selectedAsset.type === 'bus_stop'
                        ? { length: Number(e.target.value), points: undefined }
                        : { length: Number(e.target.value) },
                    )
                  }
                  className="w-full"
                />
              </div>
              {selectedAsset.type === 'bus_stop' && (
                <div className="space-y-2 rounded border border-slate-200 bg-slate-50 p-2">
                  <div className="grid grid-cols-2 gap-2">
                    <label className="space-y-0.5">
                      <span className="text-[10px] text-slate-600">Bay Width (m)</span>
                      <input
                        type="number"
                        min={2.2}
                        max={6}
                        step={0.2}
                        value={selectedAsset.width ?? 3.4}
                        onChange={(e) => onUpdateAsset(selectedAsset.id, { width: Number(e.target.value), points: undefined })}
                        className="font-mono-num w-full rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px]"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[10px] text-slate-600">Waiting People</span>
                      <input
                        type="number"
                        min={0}
                        max={16}
                        step={1}
                        value={selectedAsset.waitingCount ?? 3}
                        onChange={(e) => onUpdateAsset(selectedAsset.id, { waitingCount: Math.max(0, Number(e.target.value)) })}
                        className="font-mono-num w-full rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px]"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[10px] text-slate-600">Taper In (m)</span>
                      <input
                        type="number"
                        min={0}
                        max={12}
                        step={0.5}
                        value={selectedAsset.taperInM ?? 4.5}
                        onChange={(e) => onUpdateAsset(selectedAsset.id, { taperInM: Math.max(0, Math.min(12, Number(e.target.value))), points: undefined })}
                        className="font-mono-num w-full rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px]"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[10px] text-slate-600">Taper Out (m)</span>
                      <input
                        type="number"
                        min={0}
                        max={12}
                        step={0.5}
                        value={selectedAsset.taperOutM ?? 4.5}
                        onChange={(e) => onUpdateAsset(selectedAsset.id, { taperOutM: Math.max(0, Math.min(12, Number(e.target.value))), points: undefined })}
                        className="font-mono-num w-full rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px]"
                      />
                    </label>
                  </div>
                  {selectedAsset.points && selectedAsset.points.length >= 3 && (
                    <div className="flex items-center justify-between rounded border border-amber-200 bg-amber-50 px-2 py-1 text-[10px] text-amber-900">
                      <span>Custom bay ({selectedAsset.points.length} vertices)</span>
                      <button
                        onClick={() => onUpdateAsset(selectedAsset.id, { points: undefined })}
                        className="rounded border border-amber-300 bg-white px-1.5 py-0.5 font-medium text-amber-800 hover:bg-amber-100"
                      >
                        Reset Shape
                      </button>
                    </div>
                  )}
                  <p className="text-[9.5px] leading-snug text-slate-500">
                    Drag corner handles to reshape independently. Drag edge dots or right-click to add vertices; right-click a vertex to remove.
                  </p>
                  <label className="flex items-center gap-1.5 text-[10px] text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedAsset.mergedWithRoad !== false}
                      onChange={(e) => onUpdateAsset(selectedAsset.id, { mergedWithRoad: e.target.checked })}
                    />
                    Part of road pavement (curbs &amp; lanes wrap)
                  </label>
                  <div className="space-y-1.5 border-t border-slate-200 pt-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                        Direct Agents to Bay
                      </span>
                      <span className="text-[9.5px] text-slate-500">
                        {selectedAsset.roadId
                          ? `Road: ${network.roads.find((r) => r.id === selectedAsset.roadId)?.name ?? 'Linked'}`
                          : 'Not snapped'}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="flex items-center gap-1.5 text-[10px] text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={selectedAsset.busStopActive !== false}
                          onChange={(e) => onUpdateAsset(selectedAsset.id, { busStopActive: e.target.checked })}
                        />
                        Active Stop
                      </label>
                      <label className="flex items-center justify-between gap-1 text-[10px] text-slate-600">
                        <span>Dwell (s)</span>
                        <input
                          type="number"
                          min={1}
                          max={30}
                          step={1}
                          value={selectedAsset.busStopDwellSec ?? 6}
                          onChange={(e) =>
                            onUpdateAsset(selectedAsset.id, {
                              busStopDwellSec: Math.max(1, Math.min(30, Number(e.target.value))),
                            })
                          }
                          className="font-mono-num w-12 rounded border border-slate-200 bg-white px-1 py-0.5 text-[10px]"
                        />
                      </label>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {(
                        [
                          { id: 'bus', label: 'Bus' },
                          { id: 'taxi', label: 'Taxi' },
                          { id: 'van', label: 'Van' },
                          { id: 'car', label: 'Car' },
                        ] as { id: VehicleClassId; label: string }[]
                      ).map((cls) => {
                        const current =
                          selectedAsset.servedClasses && selectedAsset.servedClasses.length > 0
                            ? selectedAsset.servedClasses
                            : (['bus'] as VehicleClassId[]);
                        const enabled = current.includes(cls.id);
                        return (
                          <button
                            key={cls.id}
                            type="button"
                            onClick={() => {
                              const next = enabled
                                ? current.filter((c) => c !== cls.id)
                                : [...current, cls.id];
                              onUpdateAsset(selectedAsset.id, {
                                servedClasses: next.length > 0 ? next : ['bus'],
                              });
                            }}
                            className={`rounded border px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
                              enabled
                                ? 'border-amber-500 bg-amber-100 text-amber-900'
                                : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-100'
                            }`}
                          >
                            {cls.label}
                          </button>
                        );
                      })}
                    </div>
                    <p className="text-[9.5px] leading-snug text-slate-500">
                      Matching agents on the connected road pull into the bay, wait for the dwell timer, and merge back into traffic. Right-click a bay to snap or pause it.
                    </p>
                  </div>
                </div>
              )}
            </>
          )}

          {selectedAsset.type === 'sign_speed' && (
            <div className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-600">Posted Speed (km/h)</span>
                <span className="font-mono-num">{selectedAsset.speedLimit ?? 60}</span>
              </div>
              <input
                type="range"
                min={20}
                max={120}
                step={10}
                value={selectedAsset.speedLimit ?? 60}
                onChange={(e) => onUpdateAsset(selectedAsset.id, { speedLimit: Number(e.target.value) })}
                className="w-full"
              />
            </div>
          )}

          {(selectedAsset.type === 'signal_mast' ||
            selectedAsset.type === 'signal_head' ||
            selectedAsset.type.startsWith('light_')) && (
            <div className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-600">Pole / Mount Height</span>
                <span className="font-mono-num">{(selectedAsset.height ?? 6.5).toFixed(1)} m</span>
              </div>
              <input
                type="range"
                min={2.5}
                max={12}
                step={0.5}
                value={selectedAsset.height ?? 6.5}
                onChange={(e) => onUpdateAsset(selectedAsset.id, { height: Number(e.target.value) })}
                className="w-full"
              />
            </div>
          )}

          {(selectedAsset.type === 'signal_mast' || selectedAsset.type === 'signal_head') && (
            <div className="rounded border border-slate-200 bg-slate-50 px-2 py-1.5 text-[10px] text-slate-600">
              {selectedAsset.nodeId
                ? `Synced to node ${network.nodes.find((n) => n.id === selectedAsset.nodeId)?.name ?? selectedAsset.nodeId}`
                : 'Unlinked standalone signal'}
            </div>
          )}
        </section>
      )}

      {/* Selected Building / Landscape Prop Editor */}
      {selectedProp && (
        <section className="space-y-2.5 border-t border-slate-200 pt-3.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-900">
              Prop: {selectedProp.type.replace(/_/g, ' ')}
            </span>
            <button
              onClick={onDeleteSelected}
              className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
              title="Delete prop"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-[11px]">
              <span className="text-slate-600">Rotation</span>
              <span className="font-mono-num">
                {Math.round((selectedProp.rotation * 180) / Math.PI)}°
              </span>
            </div>
            <input
              type="range"
              min={-180}
              max={180}
              step={5}
              value={Math.round((selectedProp.rotation * 180) / Math.PI)}
              onChange={(e) =>
                onUpdateProp(selectedProp.id, {
                  rotation: (Number(e.target.value) * Math.PI) / 180,
                })
              }
              className="w-full"
            />
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-[11px]">
              <span className="text-slate-600">Scale</span>
              <span className="font-mono-num">{selectedProp.scale.toFixed(2)}×</span>
            </div>
            <input
              type="range"
              min={0.6}
              max={2.4}
              step={0.05}
              value={selectedProp.scale}
              onChange={(e) => onUpdateProp(selectedProp.id, { scale: Number(e.target.value) })}
              className="w-full"
            />
          </div>

          {isResizablePropType(selectedProp.type) && (() => {
            const meta = BUILDING_META[selectedProp.type];
            const curW = selectedProp.width ?? meta?.width ?? (selectedProp.type === 'grass_patch' ? 28 : 9);
            const curD = selectedProp.depth ?? meta?.depth ?? (selectedProp.type === 'grass_patch' ? 22 : 2);
            const curH = selectedProp.height ?? meta?.height ?? (selectedProp.type === 'billboard' ? 6.8 : 0.25);
            const curShape: PropShape =
              selectedProp.shape ??
              (selectedProp.type === 'grass_patch' ? 'oval' : meta?.defaultShape ?? 'rect');
            return (
              <>
                {selectedProp.type !== 'billboard' && (
                  <div className="space-y-1">
                    <span className="text-[10px] font-medium text-slate-600">Footprint Shape</span>
                    <select
                      value={curShape}
                      onChange={(e) => {
                        const nextShape = e.target.value as PropShape;
                        onUpdateProp(selectedProp.id, {
                          shape: nextShape,
                          points:
                            nextShape === 'polygon' && !selectedProp.points?.length
                              ? getDefaultPolygonPoints(curW, curD)
                              : selectedProp.points,
                        });
                      }}
                      className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-[11px]"
                    >
                      <option value="rect">Rectangle</option>
                      <option value="rounded">Rounded</option>
                      <option value="oval">Oval / Ellipse</option>
                      <option value="l_shape">L-Shape</option>
                      <option value="polygon">Custom Polygon (drag corners)</option>
                    </select>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="text-[10px] text-slate-500">Width (m)</span>
                    <input
                      type="number"
                      min={2}
                      max={120}
                      step={0.5}
                      value={curW}
                      onChange={(e) =>
                        onUpdateProp(selectedProp.id, { width: Math.max(2, Number(e.target.value)) })
                      }
                      className="font-mono-num w-full rounded border border-slate-200 px-2 py-1 text-xs"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] text-slate-500">Depth (m)</span>
                    <input
                      type="number"
                      min={1}
                      max={120}
                      step={0.5}
                      value={curD}
                      onChange={(e) =>
                        onUpdateProp(selectedProp.id, { depth: Math.max(1, Number(e.target.value)) })
                      }
                      className="font-mono-num w-full rounded border border-slate-200 px-2 py-1 text-xs"
                    />
                  </label>
                </div>

                {(isBuildingType(selectedProp.type) || selectedProp.type === 'billboard') && (
                  <div className="grid grid-cols-2 gap-2">
                    <label className="space-y-1">
                      <span className="text-[10px] text-slate-500">Height (m)</span>
                      <input
                        type="number"
                        min={2}
                        max={80}
                        step={0.5}
                        value={curH}
                        onChange={(e) =>
                          onUpdateProp(selectedProp.id, { height: Math.max(2, Number(e.target.value)) })
                        }
                        className="font-mono-num w-full rounded border border-slate-200 px-2 py-1 text-xs"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[10px] text-slate-500">
                        {selectedProp.type === 'billboard' ? 'Board Bg Color' : 'Facade Tint'}
                      </span>
                      <input
                        type="color"
                        value={selectedProp.color ?? meta?.color ?? '#0f172a'}
                        onChange={(e) => onUpdateProp(selectedProp.id, { color: e.target.value })}
                        className="h-7 w-full cursor-pointer rounded border border-slate-200 bg-white p-0.5"
                      />
                    </label>
                  </div>
                )}

                {selectedProp.type === 'grass_patch' && (
                  <label className="flex items-center justify-between text-[10px]">
                    <span className="text-slate-600">Grass Tint</span>
                    <input
                      type="color"
                      value={selectedProp.color ?? '#86b86b'}
                      onChange={(e) => onUpdateProp(selectedProp.id, { color: e.target.value })}
                      className="h-7 w-16 cursor-pointer rounded border border-slate-200 bg-white p-0.5"
                    />
                  </label>
                )}
              </>
            );
          })()}

          {selectedProp.type === 'billboard' && (
            <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
              <div className="text-[10px] font-semibold text-slate-800">Billboard Content</div>
              <label className="block space-y-0.5">
                <span className="text-[10px] text-slate-500">Message Text</span>
                <input
                  type="text"
                  value={selectedProp.text ?? 'DRIVE SAFE'}
                  onChange={(e) => onUpdateProp(selectedProp.id, { text: e.target.value })}
                  className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-xs"
                />
              </label>
              <label className="flex items-center justify-between text-[10px]">
                <span className="text-slate-600">Text Color</span>
                <input
                  type="color"
                  value={selectedProp.textColor ?? '#ffffff'}
                  onChange={(e) => onUpdateProp(selectedProp.id, { textColor: e.target.value })}
                  className="h-6 w-14 cursor-pointer rounded border border-slate-200 bg-white p-0.5"
                />
              </label>
              <div className="flex items-center gap-1.5">
                <label className="flex-1 cursor-pointer rounded border border-slate-300 bg-white px-2 py-1 text-center text-[10px] font-medium text-slate-700 hover:bg-slate-100">
                  {selectedProp.imageDataUrl ? 'Replace Image' : 'Upload Image'}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      const reader = new FileReader();
                      reader.onload = () => {
                        if (typeof reader.result === 'string') {
                          onUpdateProp(selectedProp.id, { imageDataUrl: reader.result });
                        }
                      };
                      reader.readAsDataURL(f);
                      e.target.value = '';
                    }}
                  />
                </label>
                {selectedProp.imageDataUrl && (
                  <button
                    onClick={() => onUpdateProp(selectedProp.id, { imageDataUrl: undefined })}
                    className="rounded border border-rose-200 bg-rose-50 px-2 py-1 text-[10px] font-medium text-rose-700 hover:bg-rose-100"
                  >
                    Clear
                  </button>
                )}
              </div>
              {selectedProp.imageDataUrl && (
                <img
                  src={selectedProp.imageDataUrl}
                  alt="Billboard preview"
                  className="h-14 w-full rounded border border-slate-200 object-cover"
                />
              )}
            </div>
          )}

          {/* Perimeter Fence around any EnvProp */}
          <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
            <label className="flex cursor-pointer items-center justify-between text-[11px] font-semibold text-slate-800">
              <span className="flex items-center gap-1.5">
                <Fence className="h-3.5 w-3.5 text-slate-600" /> Perimeter Fence
              </span>
              <input
                type="checkbox"
                checked={Boolean(selectedProp.fence?.enabled)}
                onChange={(e) =>
                  onUpdateProp(selectedProp.id, {
                    fence: {
                      enabled: e.target.checked,
                      style: selectedProp.fence?.style ?? 'palisade',
                      heightM: selectedProp.fence?.heightM ?? 2.0,
                      offsetM: selectedProp.fence?.offsetM ?? 2.0,
                      color: selectedProp.fence?.color ?? '#334155',
                    },
                  })
                }
              />
            </label>
            {selectedProp.fence?.enabled && (
              <div className="space-y-1.5 pt-0.5">
                <label className="block space-y-0.5">
                  <span className="text-[10px] text-slate-500">Fence Style</span>
                  <select
                    value={selectedProp.fence.style}
                    onChange={(e) =>
                      onUpdateProp(selectedProp.id, {
                        fence: { ...selectedProp.fence!, style: e.target.value as FenceStyle },
                      })
                    }
                    className="w-full rounded border border-slate-200 bg-white px-1.5 py-1 text-[10px]"
                  >
                    <option value="palisade">Palisade Steel</option>
                    <option value="chain_link">Chain Link</option>
                    <option value="brick">Brick Wall</option>
                    <option value="timber">Timber</option>
                    <option value="wire">Wire Strand</option>
                  </select>
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-0.5">
                    <span className="text-[10px] text-slate-500">Height (m)</span>
                    <input
                      type="number"
                      min={0.8}
                      max={4.5}
                      step={0.1}
                      value={selectedProp.fence.heightM ?? 2.0}
                      onChange={(e) =>
                        onUpdateProp(selectedProp.id, {
                          fence: { ...selectedProp.fence!, heightM: Number(e.target.value) },
                        })
                      }
                      className="font-mono-num w-full rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px]"
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[10px] text-slate-500">Offset (m)</span>
                    <input
                      type="number"
                      min={0.4}
                      max={12}
                      step={0.2}
                      value={selectedProp.fence.offsetM ?? 2.0}
                      onChange={(e) =>
                        onUpdateProp(selectedProp.id, {
                          fence: { ...selectedProp.fence!, offsetM: Number(e.target.value) },
                        })
                      }
                      className="font-mono-num w-full rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px]"
                    />
                  </label>
                </div>
                <label className="flex items-center justify-between text-[10px]">
                  <span className="text-slate-600">Fence Color</span>
                  <input
                    type="color"
                    value={selectedProp.fence.color ?? '#334155'}
                    onChange={(e) =>
                      onUpdateProp(selectedProp.id, {
                        fence: { ...selectedProp.fence!, color: e.target.value },
                      })
                    }
                    className="h-6 w-14 cursor-pointer rounded border border-slate-200 bg-white p-0.5"
                  />
                </label>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Selected River Editor */}
      {selectedRiver && (
        <section className="space-y-2.5 border-t border-slate-200 pt-3.5">
          <div className="flex items-center justify-between">
            <input
              value={selectedRiver.name}
              onChange={(e) => onUpdateRiver(selectedRiver.id, { name: e.target.value })}
              className="bg-transparent text-xs font-semibold text-slate-900 focus:outline-none"
            />
            <button
              onClick={onDeleteSelected}
              className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
              title="Delete river"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="space-y-1">
            <div className="flex justify-between text-[11px]">
              <span className="text-slate-600">Channel Width</span>
              <span className="font-mono-num">{selectedRiver.width.toFixed(1)} m</span>
            </div>
            <input
              type="range"
              min={4}
              max={32}
              step={1}
              value={selectedRiver.width}
              onChange={(e) => onUpdateRiver(selectedRiver.id, { width: Number(e.target.value) })}
              className="w-full"
            />
          </div>
          <div className="space-y-1">
            <span className="text-[11px] text-slate-600">Rotate River</span>
            <div className="grid grid-cols-3 gap-1">
              {[-15, 15, 90].map((deg) => (
                <button
                  key={deg}
                  onClick={() => {
                    if (selectedRiver.points.length < 2) return;
                    const rad = (deg * Math.PI) / 180;
                    const cx = selectedRiver.points.reduce((s, p) => s + p.x, 0) / selectedRiver.points.length;
                    const cz = selectedRiver.points.reduce((s, p) => s + p.z, 0) / selectedRiver.points.length;
                    const c = Math.cos(rad);
                    const s = Math.sin(rad);
                    onUpdateRiver(selectedRiver.id, {
                      points: selectedRiver.points.map((pt) => ({
                        x: Math.round((cx + (pt.x - cx) * c - (pt.z - cz) * s) * 2) / 2,
                        z: Math.round((cz + (pt.x - cx) * s + (pt.z - cz) * c) * 2) / 2,
                      })),
                    });
                  }}
                  className="rounded border border-slate-200 bg-white py-1 text-[10px] font-medium text-slate-700 hover:bg-slate-50"
                >
                  {deg > 0 ? `+${deg}°` : `${deg}°`}
                </button>
              ))}
            </div>
          </div>
          <label className="flex items-center justify-between text-[11px]">
            <span className="text-slate-600">Water Tint</span>
            <input
              type="color"
              value={selectedRiver.color ?? '#38bdf8'}
              onChange={(e) => onUpdateRiver(selectedRiver.id, { color: e.target.value })}
              className="h-7 w-16 cursor-pointer rounded border border-slate-200 bg-white p-0.5"
            />
          </label>
        </section>
      )}

      {!selectedAsset && !selectedProp && !selectedRiver && (
        <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/60 p-2.5 text-[10px] leading-relaxed text-slate-500">
          Pick an item from the palette and click the 2D plan to install signals, solar lights, furniture, buildings, or landscaping. Click placed items in Select mode to move, rotate, or delete them.
        </div>
      )}
    </div>
  );
};
