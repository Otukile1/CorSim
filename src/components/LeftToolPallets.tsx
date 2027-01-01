import React, { useState } from 'react';
import {
  Bird,
  ChevronRight,
  Eye,
  EyeOff,
  Hand,
  MousePointer2,
  PersonStanding,
  Trees,
  X,
} from 'lucide-react';
import {
  EditorTool,
  LeftPalletId,
  PlaceableKind,
  TrafficNetwork,
} from '../types/traffic';
import {
  AutoIslandsIcon,
  AuxiliaryCadIcon,
  BridgeIcon,
  CrossSectionIcon,
  DemandCadIcon,
  IntersectionCadIcon,
  IslandIcon,
  MedianRoadIcon,
  MiscCadIcon,
  PrioritiesIcon,
  renderAuxiliaryIcon,
  renderMiscCadIcon,
  RiverCadIcon,
  RoadCadIcon,
  SignalHeadIcon,
  SignalMastIcon,
  SlipLaneIcon,
  SpliceRoadIcon,
} from './PaletteIcons';

interface LeftToolPalletsProps {
  activeTool: EditorTool;
  activePlaceable: PlaceableKind;
  network: TrafficNetwork;
  onSetTool: (tool: EditorTool) => void;
  onSelectPlaceable: (item: PlaceableKind) => void;
  onUpdateNetwork: (updater: (prev: TrafficNetwork) => TrafficNetwork) => void;
  onOpenDemand: () => void;
  onOpenInterchange: () => void;
  onOpenProperties: () => void;
  onAutoIslands: () => void;
  onAutoLandscape: () => void;
  onAddSlipLane?: () => void;
  onOpenCrossSection?: () => void;
}

const AUXILIARY_ITEMS: PlaceableKind[] = [
  { category: 'asset', type: 'bus_stop', label: 'Bus Stop Bay' },
  { category: 'asset', type: 'bus_shelter', label: 'Bus Shelter' },
  { category: 'asset', type: 'sign_bus_stop', label: 'Bus Sign (SADC)' },
  { category: 'asset', type: 'parking_bay', label: 'Parking Bays' },
  { category: 'asset', type: 'wheelchair_ramp', label: 'Wheelchair Ramp' },
  { category: 'asset', type: 'fence', label: 'Perimeter Fence' },
  { category: 'asset', type: 'guardrail', label: 'Guardrail' },
  { category: 'asset', type: 'sign_stop', label: 'Stop Sign (R1)' },
  { category: 'asset', type: 'sign_yield', label: 'Yield Sign (R2)' },
  { category: 'asset', type: 'sign_speed', label: 'Speed Sign' },
  { category: 'asset', type: 'sign_hospital', label: 'Hospital (H)' },
  { category: 'asset', type: 'sign_school', label: 'School Zone' },
  { category: 'asset', type: 'sign_ped_crossing', label: 'Ped Crossing' },
  { category: 'asset', type: 'sign_warning', label: 'Warning Sign' },
  { category: 'asset', type: 'light_solar', label: 'Solar Light' },
  { category: 'asset', type: 'light_cobra', label: 'Cobra Light' },
  { category: 'asset', type: 'light_double', label: 'Double Blvd' },
  { category: 'asset', type: 'light_pedestrian', label: 'Ped Lamp' },
  { category: 'asset', type: 'drain', label: 'Storm Drain' },
  { category: 'asset', type: 'bench', label: 'Bench' },
  { category: 'asset', type: 'bollard', label: 'Bollard' },
];

const MISC_GROUPS: { title: string; items: PlaceableKind[] }[] = [
  {
    title: 'Residential Houses',
    items: [
      { category: 'prop', type: 'house_small', label: 'House (Small)' },
      { category: 'prop', type: 'house_med', label: 'House (Medium)' },
      { category: 'prop', type: 'house_big', label: 'House (Large)' },
    ],
  },
  {
    title: 'Commercial & Industrial',
    items: [
      { category: 'prop', type: 'warehouse_small', label: 'Warehouse (S)' },
      { category: 'prop', type: 'warehouse_large', label: 'Warehouse (L)' },
      { category: 'prop', type: 'shop_small', label: 'Shop (Small)' },
      { category: 'prop', type: 'shop_large', label: 'Shop / Store (L)' },
      { category: 'prop', type: 'supermarket', label: 'Supermarket' },
      { category: 'prop', type: 'filling_station', label: 'Filling Station' },
    ],
  },
  {
    title: 'Civic & Office',
    items: [
      { category: 'prop', type: 'school', label: 'School' },
      { category: 'prop', type: 'hospital', label: 'Hospital' },
      { category: 'prop', type: 'clinic', label: 'Clinic' },
      { category: 'prop', type: 'building_low', label: 'Low Office' },
      { category: 'prop', type: 'building_mid', label: 'Mid Building' },
      { category: 'prop', type: 'building_tower', label: 'Tower' },
    ],
  },
  {
    title: 'Signage, Fence & Nature',
    items: [
      { category: 'prop', type: 'billboard', label: 'Billboard (Image/Text)' },
      { category: 'asset', type: 'fence', label: 'Fence Run' },
      { category: 'prop', type: 'grass_patch', label: 'Grass Patch (Shapable)' },
      { category: 'prop', type: 'tree_deciduous', label: 'Oak Tree' },
      { category: 'prop', type: 'tree_pine', label: 'Pine Tree' },
      { category: 'prop', type: 'tree_palm', label: 'Palm Tree' },
      { category: 'prop', type: 'bush', label: 'Landscaping Bush' },
    ],
  },
];

const PALLETS: { id: LeftPalletId; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'road', label: 'Road', icon: RoadCadIcon },
  { id: 'intersection', label: 'Jct', icon: IntersectionCadIcon },
  { id: 'auxiliary', label: 'Aux', icon: AuxiliaryCadIcon },
  { id: 'misc', label: 'Misc', icon: MiscCadIcon },
  { id: 'demand', label: 'Dem', icon: DemandCadIcon },
];

export const LeftToolPallets: React.FC<LeftToolPalletsProps> = ({
  activeTool,
  activePlaceable,
  network,
  onSetTool,
  onSelectPlaceable,
  onUpdateNetwork,
  onOpenDemand,
  onOpenInterchange,
  onOpenProperties,
  onAutoIslands,
  onAutoLandscape,
  onAddSlipLane,
  onOpenCrossSection,
}) => {
  const [openPallet, setOpenPallet] = useState<LeftPalletId | null>(null);

  const togglePallet = (id: LeftPalletId) => {
    if (id === 'demand') {
      onOpenDemand();
      setOpenPallet((p) => (p === 'demand' ? null : 'demand'));
      return;
    }
    setOpenPallet((p) => (p === id ? null : id));
  };

  const isPlacedActive = (item: PlaceableKind) =>
    activeTool === 'place' &&
    activePlaceable.category === item.category &&
    activePlaceable.type === item.type;

  const showConnectors = network.showConnectors !== false;

  const renderIconTile = (node: React.ReactNode, darkBg: boolean) => (
    <span
      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded ${
        darkBg ? 'bg-white/95 shadow-sm' : 'bg-slate-100/90 border border-slate-200/70'
      }`}
    >
      {node}
    </span>
  );

  return (
    <div className="relative flex h-full shrink-0">
      {/* Slender Left Tool Rail */}
      <nav className="flex w-13 shrink-0 flex-col items-center gap-1 border-r border-slate-200 bg-white py-2">
        <button
          onClick={() => onSetTool('select')}
          title="Select / Move / Resize (Ctrl+Click multi-select)"
          className={`flex h-8 w-9 items-center justify-center rounded-md transition-colors ${
            activeTool === 'select' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <MousePointer2 className="h-4 w-4" />
        </button>
        <button
          onClick={() => onSetTool('pan')}
          title="Pan Viewport"
          className={`flex h-8 w-9 items-center justify-center rounded-md transition-colors ${
            activeTool === 'pan' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Hand className="h-4 w-4" />
        </button>

        <div className="my-1 h-px w-8 bg-slate-200" />

        {PALLETS.map(({ id, label, icon: Icon }) => {
          const active = openPallet === id;
          return (
            <button
              key={id}
              onClick={() => togglePallet(id)}
              title={`${label} Pallet`}
              className={`flex w-11 flex-col items-center gap-0.5 rounded-md py-1 text-[9px] font-semibold transition-colors ${
                active
                  ? 'bg-sky-700 text-white shadow-sm'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <span
                className={`flex h-7 w-7 items-center justify-center rounded ${
                  active ? 'bg-white/95 shadow-xs' : 'bg-slate-50 border border-slate-200/80'
                }`}
              >
                <Icon className="h-5 w-5" />
              </span>
              <span>{label}</span>
            </button>
          );
        })}

        <div className="mt-auto h-px w-8 bg-slate-200" />
        <button
          onClick={() =>
            onUpdateNetwork((n) => ({ ...n, showConnectors: n.showConnectors === false }))
          }
          title={showConnectors ? 'Hide Intersection Connectors' : 'Show Intersection Connectors'}
          className={`flex h-8 w-9 items-center justify-center rounded-md transition-colors ${
            showConnectors ? 'bg-sky-50 text-sky-700' : 'text-slate-400 hover:bg-slate-100'
          }`}
        >
          {showConnectors ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
        </button>
      </nav>

      {/* Expandable Pallet Drawer */}
      {openPallet && (
        <div className="flex h-full w-60 flex-col overflow-y-auto border-r border-slate-200 bg-slate-50/95 p-3 text-xs shadow-sm">
          <div className="mb-2.5 flex items-center justify-between border-b border-slate-200 pb-2">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-800">
              {openPallet === 'road' && 'Road Pallet'}
              {openPallet === 'intersection' && 'Intersection Pallet'}
              {openPallet === 'auxiliary' && 'Auxiliary Pallet'}
              {openPallet === 'misc' && 'Buildings & Misc'}
              {openPallet === 'demand' && 'Demand Pallet'}
            </span>
            <button onClick={() => setOpenPallet(null)} className="rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-800">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* ROAD PALLET */}
          {openPallet === 'road' && (
            <div className="space-y-1.5">
              <p className="text-[10px] leading-snug text-slate-500">
                Touch or cross roads to auto-build 3-leg or 4-leg intersections. Hold <strong>Ctrl</strong> to skip auto-intersection.
              </p>
                                          <button
                onClick={() => onSetTool('road')}
                className={`flex w-full items-center gap-2 rounded-md border px-2 py-1.5 text-left text-[11px] font-medium ${
                  activeTool === 'road' ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-100'
                }`}
              >
                {renderIconTile(<RoadCadIcon className="h-4 w-4" />, activeTool === 'road')} Add Road
              </button>
              <button
                onClick={() => onSetTool('ramp')}
                className={`flex w-full items-center gap-2 rounded-md border px-2 py-1.5 text-left text-[11px] font-medium ${
                  activeTool === 'ramp' ? 'border-sky-800 bg-sky-700 text-white' : 'border-sky-200 bg-sky-50/70 text-sky-900 hover:bg-sky-100'
                }`}
                title="Click outside edge of exit road, click bends, right-click outside edge of entry road (no automatic Yield sign)"
              >
                {renderIconTile(<SlipLaneIcon className="h-4 w-4" />, activeTool === 'ramp')} Add Slip Lane (Exit → Entry)
              </button>
              <button
                onClick={() => onSetTool('splice')}
                className={`flex w-full items-center gap-2 rounded-md border px-2 py-1.5 text-left text-[11px] font-medium ${
                  activeTool === 'splice' ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-100'
                }`}
              >
                {renderIconTile(<SpliceRoadIcon className="h-4 w-4" />, activeTool === 'splice')} Curve / Splice Road
              </button>
              <button
                onClick={() => onSetTool('median')}
                className={`flex w-full items-center gap-2 rounded-md border px-2 py-1.5 text-left text-[11px] font-medium ${
                  activeTool === 'median' ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-100'
                }`}
              >
                {renderIconTile(<MedianRoadIcon className="h-4 w-4" />, activeTool === 'median')} Toggle Road Median
              </button>
              {onAddSlipLane && (
                <button
                  onClick={onAddSlipLane}
                  className="flex w-full items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50/80 px-2 py-1.5 text-left text-[11px] font-medium text-emerald-900 hover:bg-emerald-100"
                  title="Auto-snap an outer-edge slip lane + channelizing island onto the selected road"
                >
                  {renderIconTile(<SlipLaneIcon className="h-4 w-4" />, false)} Auto Slip Lane (+ Island)
                </button>
              )}

              {onOpenCrossSection && (
                <button
                  onClick={onOpenCrossSection}
                  className="flex w-full items-center gap-2 rounded-md border border-slate-200 bg-white px-2 py-1.5 text-left text-[11px] font-medium text-slate-800 hover:bg-slate-100"
                >
                  {renderIconTile(<CrossSectionIcon className="h-4 w-4" />, false)} Road Cross-Section
                </button>
              )}
              <button
                onClick={() => onSetTool('island')}
                className={`flex w-full items-center gap-2 rounded-md border px-2 py-1.5 text-left text-[11px] font-medium ${
                  activeTool === 'island' ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-100'
                }`}
              >
                {renderIconTile(<IslandIcon className="h-4 w-4" />, activeTool === 'island')} Add Turn / Refuge Island
              </button>
              <button
                onClick={onAutoIslands}
                className="flex w-full items-center justify-between rounded-md border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
              >
                <span className="flex items-center gap-2">
                  {renderIconTile(<AutoIslandsIcon className="h-4 w-4" />, false)}
                  Auto-Generate Islands
                </span>
                <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
              </button>
              <button
                onClick={onOpenInterchange}
                className="flex w-full items-center gap-2 rounded-md border border-indigo-200 bg-indigo-50 px-2 py-1.5 text-left text-[11px] font-medium text-indigo-800 hover:bg-indigo-100"
              >
                {renderIconTile(<BridgeIcon className="h-4 w-4" />, false)} Add Bridge / Interchange
              </button>
              <button
                onClick={onOpenProperties}
                className="flex w-full items-center justify-between rounded-md border border-slate-200 bg-white px-2.5 py-2 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
              >
                <span>Road Properties →</span>
                <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
              </button>
            </div>
          )}

          {/* INTERSECTION PALLET */}
          {openPallet === 'intersection' && (
            <div className="space-y-1.5">
              <p className="text-[10px] leading-snug text-slate-500">
                Place intersections or right-click any junction to set Yield/Stop approach priorities.
              </p>
                            <button
                onClick={() => onSetTool('node')}
                className={`flex w-full items-center gap-2 rounded-md border px-2 py-1.5 text-left text-[11px] font-medium ${
                  activeTool === 'node' ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-100'
                }`}
              >
                {renderIconTile(<IntersectionCadIcon className="h-4 w-4" />, activeTool === 'node')} Add Intersection Node
              </button>
              <button
                onClick={() => onSetTool('crosswalk')}
                className={`flex w-full items-center gap-2 rounded-md border px-2 py-1.5 text-left text-[11px] font-medium ${
                  activeTool === 'crosswalk' ? 'border-amber-700 bg-amber-600 text-white' : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-100'
                }`}
                title="Click any road end near an intersection to place a pavement pedestrian crossing"
              >
                {renderIconTile(<CrossSectionIcon className="h-4 w-4" />, activeTool === 'crosswalk')} Pedestrian Crossing
              </button>
              <button
                onClick={() => onSetTool('island')}
                className={`flex w-full items-center gap-2 rounded-md border px-2 py-1.5 text-left text-[11px] font-medium ${
                  activeTool === 'island' ? 'border-emerald-800 bg-emerald-700 text-white' : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-100'
                }`}
                title="Place Channelizing, Divisional, Pedestrian Refuge, or Rotary Island"
              >
                {renderIconTile(<IslandIcon className="h-4 w-4" />, activeTool === 'island')} Add Traffic Island
              </button>

              <button
                onClick={() => {
                  onSelectPlaceable({ category: 'asset', type: 'signal_mast', label: 'Signal Mast' });
                  onSetTool('place');
                }}
                className={`flex w-full items-center gap-2 rounded-md border px-2 py-1.5 text-left text-[11px] font-medium ${
                  activeTool === 'place' && activePlaceable.type === 'signal_mast'
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-100'
                }`}
              >
                {renderIconTile(<SignalMastIcon className="h-4 w-4" />, activeTool === 'place' && activePlaceable.type === 'signal_mast')} Place Signal Mast
              </button>
              <button
                onClick={() => {
                  onSelectPlaceable({ category: 'asset', type: 'signal_head', label: 'Signal Head' });
                  onSetTool('place');
                }}
                className={`flex w-full items-center gap-2 rounded-md border px-2 py-1.5 text-left text-[11px] font-medium ${
                  activeTool === 'place' && activePlaceable.type === 'signal_head'
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-100'
                }`}
              >
                {renderIconTile(<SignalHeadIcon className="h-4 w-4" />, activeTool === 'place' && activePlaceable.type === 'signal_head')} Place Signal Head
              </button>
              <button
                onClick={onOpenProperties}
                className="flex w-full items-center justify-between rounded-md border border-sky-200 bg-sky-50 px-2 py-1.5 text-[11px] font-semibold text-sky-900 hover:bg-sky-100"
              >
                <span className="flex items-center gap-2">
                  {renderIconTile(<PrioritiesIcon className="h-4 w-4" />, false)}
                  Priorities &amp; Phases
                </span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* AUXILIARY PALLET */}
          {openPallet === 'auxiliary' && (
            <div className="space-y-1.5">
              <p className="text-[10px] leading-snug text-slate-500">
                Click an item, then click on the 2D canvas to place.
              </p>
              <div className="grid grid-cols-1 gap-1">
                {AUXILIARY_ITEMS.map((item) => {
                  const isActive = isPlacedActive(item);
                  return (
                    <button
                      key={item.type}
                      onClick={() => {
                        onSelectPlaceable(item);
                        onSetTool('place');
                      }}
                      className={`flex items-center gap-2 rounded border px-2 py-1 text-left text-[11px] font-medium transition-colors ${
                        isActive
                          ? 'border-emerald-700 bg-emerald-700 text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {renderIconTile(renderAuxiliaryIcon(item.type), isActive)}
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* MISCELLANEOUS & BUILDINGS PALLET */}
          {openPallet === 'misc' && (
            <div className="space-y-2.5">
              <p className="text-[10px] leading-snug text-slate-500">
                Drag handles on buildings, grass patches, and billboards to resize or reshape. Add perimeter fences in the World tab.
              </p>
              {MISC_GROUPS.map((grp) => (
                <div key={grp.title} className="space-y-1">
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    {grp.title}
                  </div>
                  <div className="grid grid-cols-1 gap-1">
                    {grp.items.map((item) => {
                      const isActive = isPlacedActive(item);
                      return (
                        <button
                          key={`${item.category}-${item.type}`}
                          onClick={() => {
                            onSelectPlaceable(item);
                            onSetTool('place');
                          }}
                          className={`flex items-center gap-2 rounded border px-2 py-1 text-left text-[11px] font-medium transition-colors ${
                            isActive
                              ? 'border-emerald-700 bg-emerald-700 text-white'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {renderIconTile(renderMiscCadIcon(item.type), isActive)}
                          <span className="truncate">{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
              <div className="space-y-1.5 border-t border-slate-200 pt-2">
                <button
                  onClick={() => onSetTool('river')}
                  className={`flex w-full items-center gap-2 rounded border px-2 py-1 text-[11px] font-medium ${
                    activeTool === 'river' ? 'border-sky-700 bg-sky-700 text-white' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {renderIconTile(<RiverCadIcon className="h-4 w-4" />, activeTool === 'river')} Draw River Channel
                </button>
                <button
                  onClick={onAutoLandscape}
                  className="flex w-full items-center gap-2 rounded border border-emerald-200 bg-emerald-50 px-2 py-1.5 text-[11px] font-medium text-emerald-800 hover:bg-emerald-100"
                >
                  <Trees className="h-3.5 w-3.5" /> Auto-Landscape Reserve
                </button>
                <button
                  onClick={() =>
                    onUpdateNetwork((n) => ({
                      ...n,
                      pedestriansEnabled: !(n.pedestriansEnabled !== false),
                      pedestrianCount: n.pedestriansEnabled === false && !n.pedestrianCount ? 14 : n.pedestrianCount,
                    }))
                  }
                  className="flex w-full items-center justify-between rounded border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                >
                  <span className="flex items-center gap-1.5">
                    <PersonStanding className="h-3.5 w-3.5" /> Sidewalk People
                  </span>
                  <span className="font-mono-num text-[10px] font-bold">
                    {network.pedestriansEnabled !== false ? 'ON' : 'OFF'}
                  </span>
                </button>
                <button
                  onClick={() =>
                    onUpdateNetwork((n) => ({
                      ...n,
                      animalsEnabled: !(n.animalsEnabled !== false),
                      animalCount: n.animalsEnabled === false && !n.animalCount ? 10 : n.animalCount,
                    }))
                  }
                  className="flex w-full items-center justify-between rounded border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                >
                  <span className="flex items-center gap-1.5">
                    <Bird className="h-3.5 w-3.5" /> Flying Birds &amp; Fauna
                  </span>
                  <span className="font-mono-num text-[10px] font-bold">
                    {network.animalsEnabled !== false ? 'ON' : 'OFF'}
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* DEMAND PALLET */}
          {openPallet === 'demand' && (
            <div className="space-y-2">
              <p className="text-[10px] leading-snug text-slate-600">
                The <strong>Demand</strong> tab is open on the right. Configure:
              </p>
              <ul className="list-disc space-y-1 pl-4 text-[10px] text-slate-600">
                <li>Traffic volumes by vehicle class</li>
                <li>Origin volumes &amp; turning movement counts (L / T / R)</li>
                <li>Warm-up, 4×15-min Analysis Peak, and Cool-down phases</li>
                <li>4-Step Travel Demand Model</li>
              </ul>
              <button
                onClick={onOpenDemand}
                className="w-full rounded bg-slate-900 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800"
              >
                Focus Demand Panel →
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
