import React from 'react';
import {
  Building2,
  Droplets,
  Fence,
  Lamp,
  Landmark,
  Layers,
  PawPrint,
  PersonStanding,
  Plus,
  Signpost,
  Sun,
  Trash2,
  Trees,
  Waves,
  Check,
  X,
} from 'lucide-react';
import {
  EditorTool,
  EnvProp,
  PlaceableKind,
  RiverPath,
  SelectionTarget,
  SimulationSnapshot,
  StreetAsset,
  TrafficNetwork,
} from '../types/traffic';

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

const SIGNAL_AND_LIGHT_ITEMS: PlaceableKind[] = [
  { category: 'asset', type: 'signal_mast', label: 'Signal Mast' },
  { category: 'asset', type: 'signal_head', label: 'Signal Head' },
  { category: 'asset', type: 'light_solar', label: 'Solar Light' },
  { category: 'asset', type: 'light_cobra', label: 'Cobra Light' },
  { category: 'asset', type: 'light_double', label: 'Double Blvd' },
  { category: 'asset', type: 'light_pedestrian', label: 'Ped Lamp' },
];

const SAFETY_AND_FURNITURE_ITEMS: PlaceableKind[] = [
  { category: 'asset', type: 'bus_stop', label: 'Bus Stop' },
  { category: 'asset', type: 'parking_bay', label: 'Parking Bay' },
  { category: 'asset', type: 'bus_shelter', label: 'Bus Shelter' },
  { category: 'asset', type: 'guardrail', label: 'Guardrail' },
  { category: 'asset', type: 'drain', label: 'Storm Drain' },
  { category: 'asset', type: 'bench', label: 'Bench' },
  { category: 'asset', type: 'bollard', label: 'Bollard' },
  { category: 'asset', type: 'sign_stop', label: 'Stop (R1)' },
  { category: 'asset', type: 'sign_yield', label: 'Yield (R2)' },
  { category: 'asset', type: 'sign_speed', label: 'Speed (R201)' },
  { category: 'asset', type: 'sign_warning', label: 'Warn (W-Ser)' },
];

const BUILDING_AND_LANDSCAPE_ITEMS: PlaceableKind[] = [
  { category: 'prop', type: 'building_low', label: 'Low Bldg' },
  { category: 'prop', type: 'building_mid', label: 'Mid Bldg' },
  { category: 'prop', type: 'building_tower', label: 'Tower' },
  { category: 'prop', type: 'tree_deciduous', label: 'Oak Tree' },
  { category: 'prop', type: 'tree_pine', label: 'Pine Tree' },
  { category: 'prop', type: 'tree_palm', label: 'Palm Tree' },
  { category: 'prop', type: 'bush', label: 'Bush' },
  { category: 'prop', type: 'grass_patch', label: 'Grass Patch' },
];

function getItemIcon(item: PlaceableKind) {
  switch (item.type) {
    case 'signal_mast':
    case 'signal_head':
    case 'sign_stop':
    case 'sign_yield':
    case 'sign_speed':
    case 'sign_warning':
      return Signpost;
    case 'light_solar':
      return Sun;
    case 'light_cobra':
    case 'light_double':
    case 'light_pedestrian':
      return Lamp;
    case 'guardrail':
      return Fence;
    case 'drain':
      return Droplets;
    case 'bus_stop':
    case 'parking_bay':
    case 'bus_shelter':
    case 'bench':
    case 'bollard':
      return Landmark;
    case 'building_low':
    case 'building_mid':
    case 'building_tower':
      return Building2;
    default:
      return Trees;
  }
}

export const WorldPanel: React.FC<WorldPanelProps> = ({
  network,
  snapshot,
  selection,
  activePlaceable,
  activeTool,
  riverDraftCount,
  onSelectPlaceable,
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

  const isSelectedItem = (item: PlaceableKind) =>
    activeTool === 'place' &&
    activePlaceable.category === item.category &&
    activePlaceable.type === item.type;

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

      {/* Placement Palette */}
      <section className="space-y-3 border-t border-slate-200 pt-3.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold text-slate-900">Placement Palette</span>
          {activeTool === 'place' && (
            <span className="text-[10px] font-medium text-sky-700">Click 2D plan to place</span>
          )}
        </div>

        <div className="space-y-1.5">
          <div className="text-[10px] font-medium text-slate-500">Signals & Street Lighting</div>
          <div className="grid grid-cols-2 gap-1.5">
            {SIGNAL_AND_LIGHT_ITEMS.map((item) => {
              const Icon = getItemIcon(item);
              const active = isSelectedItem(item);
              return (
                <button
                  key={item.type}
                  onClick={() => {
                    onSelectPlaceable(item);
                    onSetTool('place');
                  }}
                  className={`flex items-center gap-1.5 rounded border px-2 py-1.5 text-[10px] font-medium whitespace-nowrap transition-colors ${
                    active
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Icon className="h-3 w-3 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="text-[10px] font-medium text-slate-500">Safety & Street Furniture</div>
          <div className="grid grid-cols-2 gap-1.5">
            {SAFETY_AND_FURNITURE_ITEMS.map((item) => {
              const Icon = getItemIcon(item);
              const active = isSelectedItem(item);
              return (
                <button
                  key={item.type}
                  onClick={() => {
                    onSelectPlaceable(item);
                    onSetTool('place');
                  }}
                  className={`flex items-center gap-1.5 rounded border px-2 py-1.5 text-[10px] font-medium whitespace-nowrap transition-colors ${
                    active
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Icon className="h-3 w-3 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="text-[10px] font-medium text-slate-500">Buildings & Landscaping</div>
          <div className="grid grid-cols-2 gap-1.5">
            {BUILDING_AND_LANDSCAPE_ITEMS.map((item) => {
              const Icon = getItemIcon(item);
              const active = isSelectedItem(item);
              return (
                <button
                  key={item.type}
                  onClick={() => {
                    onSelectPlaceable(item);
                    onSetTool('place');
                  }}
                  className={`flex items-center gap-1.5 rounded border px-2 py-1.5 text-[10px] font-medium whitespace-nowrap transition-colors ${
                    active
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Icon className="h-3 w-3 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>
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
                  onChange={(e) => onUpdateAsset(selectedAsset.id, { length: Number(e.target.value) })}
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
                        onChange={(e) => onUpdateAsset(selectedAsset.id, { width: Number(e.target.value) })}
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
                  </div>
                  <label className="flex items-center gap-1.5 text-[10px] text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedAsset.mergedWithRoad !== false}
                      onChange={(e) => onUpdateAsset(selectedAsset.id, { mergedWithRoad: e.target.checked })}
                    />
                    Merged cleanly with road curb
                  </label>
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

          {(selectedProp.type.startsWith('building_') || selectedProp.type === 'grass_patch') && (
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[10px] text-slate-500">Width (m)</span>
                <input
                  type="number"
                  min={6}
                  max={60}
                  step={1}
                  value={selectedProp.width ?? (selectedProp.type === 'grass_patch' ? 28 : 16)}
                  onChange={(e) => onUpdateProp(selectedProp.id, { width: Number(e.target.value) })}
                  className="font-mono-num w-full rounded border border-slate-200 px-2 py-1 text-xs"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] text-slate-500">Depth (m)</span>
                <input
                  type="number"
                  min={6}
                  max={60}
                  step={1}
                  value={selectedProp.depth ?? (selectedProp.type === 'grass_patch' ? 22 : 14)}
                  onChange={(e) => onUpdateProp(selectedProp.id, { depth: Number(e.target.value) })}
                  className="font-mono-num w-full rounded border border-slate-200 px-2 py-1 text-xs"
                />
              </label>
            </div>
          )}

          {selectedProp.type.startsWith('building_') && (
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[10px] text-slate-500">Height (m)</span>
                <input
                  type="number"
                  min={4}
                  max={65}
                  step={1}
                  value={
                    selectedProp.height ??
                    (selectedProp.type === 'building_tower'
                      ? 34
                      : selectedProp.type === 'building_mid'
                        ? 16
                        : 7)
                  }
                  onChange={(e) => onUpdateProp(selectedProp.id, { height: Number(e.target.value) })}
                  className="font-mono-num w-full rounded border border-slate-200 px-2 py-1 text-xs"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] text-slate-500">Facade Tint</span>
                <input
                  type="color"
                  value={selectedProp.color ?? '#cbd5e1'}
                  onChange={(e) => onUpdateProp(selectedProp.id, { color: e.target.value })}
                  className="h-7 w-full cursor-pointer rounded border border-slate-200 bg-white p-0.5"
                />
              </label>
            </div>
          )}

          {selectedProp.type === 'billboard' && (
            <label className="block space-y-1">
              <span className="text-[10px] text-slate-500">Billboard Text</span>
              <input
                type="text"
                value={selectedProp.text ?? 'DRIVE SAFE'}
                onChange={(e) => onUpdateProp(selectedProp.id, { text: e.target.value })}
                className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-xs"
              />
            </label>
          )}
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
