import React, { useMemo, useState } from 'react';
import { X, Ruler, ArrowLeftRight } from 'lucide-react';
import { RoadSegment, TrafficNetwork } from '../types/traffic';
import { buildRoadGeometryMap, getMedianHalfAtT, sampleRoadAt } from '../engine/geometry';

interface CrossSectionModalProps {
  road: RoadSegment;
  network: TrafficNetwork;
  onUpdateRoad?: (patch: Partial<RoadSegment>) => void;
  onClose: () => void;
}

interface SectionBand {
  label: string;
  sublabel?: string;
  widthM: number;
  fill: string;
  stroke: string;
  kind: 'reserve' | 'verge' | 'sidewalk' | 'bike' | 'shoulder' | 'lane' | 'median' | 'slip' | 'curb';
  elevM?: number;
}

export const CrossSectionModal: React.FC<CrossSectionModalProps> = ({
  road,
  network,
  onUpdateRoad,
  onClose,
}) => {
  const [stationPct, setStationPct] = useState(50);

  const section = useMemo(() => {
    const geom = buildRoadGeometryMap(network).get(road.id) ?? null;
    const roadLenM = geom ? geom.length : 0;
    const t = Math.max(0, Math.min(1, stationPct / 100));
    const chainageM = roadLenM * t;
    const sampled = geom ? sampleRoadAt(geom, chainageM) : null;

    const isRHD = network.handedness === 'RHD';
    const laneW = road.laneWidth || 3.5;
    const shSide = road.shoulderSide ?? 'both';
    const shBase = Math.max(0, road.shoulderWidth ?? 0);
    const shLeft = shSide === 'left' || shSide === 'both' ? shBase : 0;
    const shRight = shSide === 'right' || shSide === 'both' ? shBase : 0;
    const hasTwoWay = road.lanesForward > 0 && road.lanesBackward > 0;
    const hasMedian = hasTwoWay && road.medianType !== 'none';
    const medShoulder = hasMedian ? Math.max(0, road.medianShoulderWidth ?? 0) : 0;

    // Exact local median half-widths at current station (honors tapered medianProfile!)
    const medLeftHalf = hasMedian && geom ? getMedianHalfAtT(geom, t, -1) : hasMedian ? (road.medianWidth || 0) * 0.5 : 0;
    const medRightHalf = hasMedian && geom ? getMedianHalfAtT(geom, t, 1) : hasMedian ? (road.medianWidth || 0) * 0.5 : 0;
    const medianW = hasMedian ? medLeftHalf + medRightHalf : 0;

    const swW = road.sidewalksEnabled ? Math.max(0.8, road.sidewalkWidth || 1.8) : 0;
    const swSide = road.sidewalksEnabled ? road.sidewalkSide || 'both' : 'none';
    const swOff = Math.max(0, road.sidewalkOffsetM ?? 0);
    const bkW = road.bikeLaneEnabled ? Math.max(1.0, road.bikeLaneWidth || 1.5) : 0;
    const bkSide = road.bikeLaneEnabled ? road.bikeLaneSide || 'both' : 'none';
    const bkOff = Math.max(0, road.bikeLaneOffsetM ?? 0);
    const curbW = 0.25;
    const order = road.edgeFacilityOrder ?? 'cycle_first';
    const placement = road.facilityPlacement ?? 'outer';
    const doOuter = placement !== 'median';
    const doMedian = (placement === 'median' || placement === 'both') && hasMedian;

    const leftHasSw = swW > 0 && (swSide === 'both' || swSide === 'left');
    const rightHasSw = swW > 0 && (swSide === 'both' || swSide === 'right');
    const leftHasBk = bkW > 0 && (bkSide === 'both' || bkSide === 'left');
    const rightHasBk = bkW > 0 && (bkSide === 'both' || bkSide === 'right');

    const slipLenM = road.slipLaneLengthM ?? 22;
    const slipActiveAtStation =
      !!road.slipLaneSide &&
      road.slipLaneSide !== 'none' &&
      chainageM >= Math.max(0, roadLenM - slipLenM - 2);
    const slipW = slipActiveAtStation ? Math.max(3.2, road.slipLaneWidthM ?? laneW) : 0;

    // Street lights lateral positions (match canvas2d / scene3d: double on median, others at edge + 1.1m)
    const lighting = road.streetLighting ?? 'none';
    const hasOuterLights = lighting !== 'none' && lighting !== 'double';
    const hasMedianLight = lighting === 'double' && hasMedian;
    const lightClearanceM = 1.1; // pole offset past outer carriageway edge

    // Helper: append outer facilities (offset gaps + bike/sidewalk in configured order) going outward from carriageway edge
    const buildOuterBands = (side: 'left' | 'right'): SectionBand[] => {
      if (!doOuter) return [];
      const hasBk = side === 'left' ? leftHasBk : rightHasBk;
      const hasSw = side === 'left' ? leftHasSw : rightHasSw;
      const out: SectionBand[] = [];
      const pushVerge = (w: number, lbl = 'Offset') => {
        if (w > 0.05) {
          out.push({
            label: lbl,
            widthM: w,
            fill: '#1e3a2f',
            stroke: '#4d7c0f',
            kind: 'verge',
            elevM: 0.04,
          });
        }
      };
      const bikeBand: SectionBand = {
        label: 'Cycle',
        widthM: bkW,
        fill: '#059669',
        stroke: '#6ee7b7',
        kind: 'bike',
        elevM: 0.03,
      };
      const swBand: SectionBand = {
        label: 'Sidewalk',
        widthM: swW,
        fill: '#cbd5e1',
        stroke: '#64748b',
        kind: 'sidewalk',
        elevM: 0.16,
      };
      if (order === 'sidewalk_first') {
        if (hasSw) { pushVerge(swOff); out.push(swBand); }
        if (hasBk) { pushVerge(bkOff); out.push(bikeBand); }
      } else {
        if (hasBk) { pushVerge(bkOff); out.push(bikeBand); }
        if (hasSw) { pushVerge(swOff); out.push(swBand); }
      }
      // If left side, reverse so inner band is nearest carriageway and outermost is farthest left
      return side === 'left' ? out.reverse() : out;
    };

    const bands: SectionBand[] = [];

    // Left side outer built facilities
    bands.push(...buildOuterBands('left'));
    if (road.curbSide === 'left' || road.curbSide === 'both' || (doOuter && leftHasSw)) {
      bands.push({ label: '', widthM: curbW, fill: '#94a3b8', stroke: '#475569', kind: 'curb', elevM: 0.16 });
    }
    if (slipActiveAtStation && (road.slipLaneSide === 'left' || road.slipLaneSide === 'both')) {
      bands.push({ label: 'Slip', sublabel: '⊗', widthM: slipW, fill: '#475569', stroke: '#cbd5e1', kind: 'slip' });
      bands.push({ label: 'Island', widthM: 1.4, fill: '#cde0c0', stroke: '#1e293b', kind: 'median', elevM: 0.14 });
    }
    if (shLeft > 0) {
      bands.push({ label: 'Shld', widthM: shLeft, fill: '#64748b', stroke: '#cbd5e1', kind: 'shoulder' });
    }

    // Carriageway lanes ordered left -> right
    const leftDir: 'fwd' | 'bwd' = isRHD ? 'bwd' : 'fwd';
    const rightDir: 'fwd' | 'bwd' = isRHD ? 'fwd' : 'bwd';
    const leftCount = leftDir === 'fwd' ? road.lanesForward : road.lanesBackward;
    const rightCount = rightDir === 'fwd' ? road.lanesForward : road.lanesBackward;

    for (let i = 0; i < leftCount; i++) {
      const idx = leftDir === 'fwd' ? i + 1 : leftCount - i;
      bands.push({
        label: `${leftDir === 'fwd' ? 'Fwd' : 'Bwd'} L${idx}`,
        sublabel: leftDir === 'fwd' ? '⊗' : '⊙',
        widthM: laneW,
        fill: '#334155',
        stroke: '#e2e8f0',
        kind: 'lane',
      });
    }

    // Inner/median shoulder (left of median)
    if (medShoulder > 0) {
      bands.push({ label: 'In Shld', widthM: medShoulder, fill: '#64748b', stroke: '#cbd5e1', kind: 'shoulder' });
    }

        // Median + optional median-edge bike lanes/sidewalks
    if (medianW > 0) {
      const medFacNote: string[] = [];
      if (doMedian && (leftHasBk || rightHasBk)) medFacNote.push(`Cycle ${bkW.toFixed(1)}m`);
      if (doMedian && (leftHasSw || rightHasSw)) medFacNote.push(`Walk ${swW.toFixed(1)}m`);
      const subParts = [road.medianType, ...medFacNote].filter(Boolean);
      bands.push({
        label: 'Median',
        sublabel: subParts.join(' · '),
        widthM: medianW,
        fill:
          road.medianType === 'painted'
            ? '#facc15'
            : road.medianType === 'twltl'
              ? '#fbbf24'
              : '#cde0c0',
        stroke: road.medianType === 'painted' || road.medianType === 'twltl' ? '#a16207' : '#1e293b',
        kind: 'median',
        elevM: road.medianType === 'painted' || road.medianType === 'twltl' ? 0.01 : 0.16,
      });
    }

    // Standalone Traffic Islands (Divisional, Channelizing, Pedestrian Refuge) intersecting this cross-section station
    if (sampled && network.islands.length > 0) {
      for (const isl of network.islands) {
        const dx = isl.x - sampled.x;
        const dz = isl.z - sampled.z;
        const alongOff = Math.abs(dx * sampled.ux + dz * sampled.uz);
        const latOff = dx * sampled.rx + dz * sampled.rz;
        const halfLen = Math.max(isl.length, isl.width) * 0.55;
        if (alongOff <= halfLen && Math.abs(latOff) <= (geom?.halfWidthTotal ?? 10) + 12) {
          const islandBand: SectionBand = {
            label:
              isl.type === 'refuge'
                ? 'Ped Island'
                : isl.type === 'median_island' || isl.type === 'splitter'
                  ? 'Divisional'
                  : 'Channel Isl',
            sublabel: isl.surface,
            widthM: Math.max(0.8, isl.width),
            fill: '#cde0c0',
            stroke: '#1e293b',
            kind: 'median',
            elevM: 0.16,
          };
          if (latOff < 0) bands.unshift(islandBand);
          else bands.push(islandBand);
        }
      }
    }


    // Inner/median shoulder (right of median)
    if (medShoulder > 0) {
      bands.push({ label: 'In Shld', widthM: medShoulder, fill: '#64748b', stroke: '#cbd5e1', kind: 'shoulder' });
    }

    for (let i = 0; i < rightCount; i++) {
      const idx = rightDir === 'fwd' ? i + 1 : rightCount - i;
      bands.push({
        label: `${rightDir === 'fwd' ? 'Fwd' : 'Bwd'} L${idx}`,
        sublabel: rightDir === 'fwd' ? '⊗' : '⊙',
        widthM: laneW,
        fill: '#334155',
        stroke: '#e2e8f0',
        kind: 'lane',
      });
    }

    if (shRight > 0) {
      bands.push({ label: 'Shld', widthM: shRight, fill: '#64748b', stroke: '#cbd5e1', kind: 'shoulder' });
    }
    if (slipActiveAtStation && (road.slipLaneSide === 'right' || road.slipLaneSide === 'both')) {
      bands.push({ label: 'Island', widthM: 1.4, fill: '#cde0c0', stroke: '#1e293b', kind: 'median', elevM: 0.14 });
      bands.push({ label: 'Slip', sublabel: '⊗', widthM: slipW, fill: '#475569', stroke: '#cbd5e1', kind: 'slip' });
    }
    if (road.curbSide === 'right' || road.curbSide === 'both' || (doOuter && rightHasSw)) {
      bands.push({ label: '', widthM: curbW, fill: '#94a3b8', stroke: '#475569', kind: 'curb', elevM: 0.16 });
    }
    bands.push(...buildOuterBands('right'));

    // Built envelope width from leftmost to rightmost active element (including street lights if outside!)
    const leftOuterExtrasW =
      (doOuter ? (leftHasSw ? swW + swOff : 0) + (leftHasBk ? bkW + bkOff : 0) : 0) +
      (road.curbSide === 'left' || road.curbSide === 'both' || (doOuter && leftHasSw) ? curbW : 0) +
      (slipActiveAtStation && (road.slipLaneSide === 'left' || road.slipLaneSide === 'both') ? slipW + 1.4 : 0);
    const rightOuterExtrasW =
      (doOuter ? (rightHasSw ? swW + swOff : 0) + (rightHasBk ? bkW + bkOff : 0) : 0) +
      (road.curbSide === 'right' || road.curbSide === 'both' || (doOuter && rightHasSw) ? curbW : 0) +
      (slipActiveAtStation && (road.slipLaneSide === 'right' || road.slipLaneSide === 'both') ? slipW + 1.4 : 0);

    // Street light pole clearance extends beyond outer carriageway edge if poles exist
    const lightLeftPad = hasOuterLights ? Math.max(0, lightClearanceM - leftOuterExtrasW) : 0;
    const lightRightPad = hasOuterLights ? Math.max(0, lightClearanceM - rightOuterExtrasW) : 0;

    if (lightLeftPad > 0.05) {
      bands.unshift({
        label: 'Light',
        widthM: lightLeftPad,
        fill: '#1e293b',
        stroke: '#64748b',
        kind: 'verge',
        elevM: 0.02,
      });
    }
    if (lightRightPad > 0.05) {
      bands.push({
        label: 'Light',
        widthM: lightRightPad,
        fill: '#1e293b',
        stroke: '#64748b',
        kind: 'verge',
        elevM: 0.02,
      });
    }

    const builtWidthM = bands.reduce((acc, b) => acc + b.widthM, 0);
    const reserveDefined = !!road.roadReserveWidth && road.roadReserveWidth > 0;
    const reserveWidthM = reserveDefined ? road.roadReserveWidth! : 0;
    const remReserveTotal = reserveDefined ? Math.max(0, reserveWidthM - builtWidthM) : 0;
    const remLeft = remReserveTotal * 0.5;
    const remRight = remReserveTotal * 0.5;

    if (reserveDefined && remLeft > 0.05) {
      bands.unshift({
        label: 'Reserve',
        sublabel: 'verge',
        widthM: remLeft,
        fill: '#17251e',
        stroke: '#d97706',
        kind: 'reserve',
        elevM: 0.01,
      });
    }
    if (reserveDefined && remRight > 0.05) {
      bands.push({
        label: 'Reserve',
        sublabel: 'verge',
        widthM: remRight,
        fill: '#17251e',
        stroke: '#d97706',
        kind: 'reserve',
        elevM: 0.01,
      });
    }

    const totalSectionWidthM = bands.reduce((acc, b) => acc + b.widthM, 0);
    const carriagewayWidthM =
      (road.lanesForward + road.lanesBackward) * laneW + medianW + shLeft + shRight + medShoulder * 2;
    const isBridge = road.structureType === 'bridge' || road.structureType === 'overpass';

    // Exact lateral center offsets of street light poles inside `bands`
    let accX = 0;
    let medCenterM: number | null = null;
    for (const b of bands) {
      if (b.kind === 'median' && b.label === 'Median') medCenterM = accX + b.widthM * 0.5;
      accX += b.widthM;
    }

    const lightOffsetsM: { xM: number; kind: 'double' | 'outer_left' | 'outer_right' }[] = [];
    if (hasMedianLight && medCenterM !== null) {
      lightOffsetsM.push({ xM: medCenterM, kind: 'double' });
    } else if (hasOuterLights) {
      const firstNonReserveIdx = bands.findIndex((b) => b.kind !== 'reserve');
      let lastNonReserveIdx = bands.length - 1;
      while (lastNonReserveIdx >= 0 && bands[lastNonReserveIdx].kind === 'reserve') lastNonReserveIdx--;
      let lx = 0;
      for (let i = 0; i < firstNonReserveIdx; i++) lx += bands[i].widthM;
      let rx = 0;
      for (let i = 0; i <= lastNonReserveIdx; i++) rx += bands[i].widthM;
      lightOffsetsM.push({ xM: lx + Math.min(0.45, builtWidthM * 0.05), kind: 'outer_left' });
      lightOffsetsM.push({ xM: rx - Math.min(0.45, builtWidthM * 0.05), kind: 'outer_right' });
    }

    return {
      bands,
      totalSectionWidthM,
      builtWidthM,
      carriagewayWidthM,
      reserveDefined,
      reserveWidthM,
      remReserveTotal,
      medianW,
      roadLenM,
      chainageM,
      sampled,
      elevationM: isBridge ? road.elevation ?? 6 : 0,
      isBridge,
      slipActiveAtStation,
      lightOffsetsM,
      lighting,
      doMedian,
      leftHasBk,
      rightHasBk,
      leftHasSw,
      rightHasSw,
      bkW,
      swW,
    };
  }, [road, network, stationPct]);

  const svgW = 880;
  const svgH = 360;
  const padX = 64;
  const usableW = svgW - padX * 2;
  const scale = section.totalSectionWidthM > 0 ? Math.min(48, usableW / section.totalSectionWidthM) : 24;
  const drawnW = section.totalSectionWidthM * scale;
  const startX = (svgW - drawnW) / 2;
  const roadTopY = section.isBridge ? 185 : 240;
  const deckH = 26;

  let cursorX = startX;
  const bandPositions = section.bands.map((b) => {
    const x = cursorX;
    const w = b.widthM * scale;
    cursorX += w;
    return { band: b, x, w };
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-4xl rounded-xl border border-slate-700 bg-slate-900 text-slate-100 shadow-2xl overflow-hidden flex flex-col">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800 bg-slate-950/60">
          <div className="flex items-center gap-2.5">
            <Ruler className="w-4 h-4 text-sky-400" />
            <div>
              <h2 className="text-sm font-semibold leading-tight">
                Road Cross-Section — {road.name}
              </h2>
              <p className="text-[11px] text-slate-400">
                Chainage {section.chainageM.toFixed(1)} m / {section.roadLenM.toFixed(1)} m ·{' '}
                {network.handedness} · Built {section.builtWidthM.toFixed(2)} m
                {section.reserveDefined
                  ? ` · Reserve ${section.reserveWidthM.toFixed(2)} m`
                  : ' · Auto (elements only)'}
                {section.isBridge ? ` · Bridge (+${section.elevationM.toFixed(1)} m)` : ''}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            title="Close cross-section"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-4 py-2.5 bg-slate-900 border-b border-slate-800 flex flex-wrap items-center gap-4">
          <label className="text-[11px] font-medium text-slate-300 whitespace-nowrap">
            Station
          </label>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={stationPct}
            onChange={(e) => setStationPct(Number(e.target.value))}
            className="flex-1 min-w-[140px] accent-sky-500 cursor-pointer"
          />
          <span className="text-[11px] font-mono text-sky-300 w-24 text-right">
            {stationPct}% ({section.chainageM.toFixed(0)}m)
          </span>
          {onUpdateRoad && (
            <div className="flex items-center gap-1.5 border-l border-slate-700 pl-3">
              <label className="text-[11px] text-amber-300 whitespace-nowrap">Reserve (m)</label>
              <input
                type="number"
                min={0}
                max={120}
                step={0.5}
                placeholder="Auto"
                value={road.roadReserveWidth ?? ''}
                onChange={(e) =>
                  onUpdateRoad({
                    roadReserveWidth:
                      e.target.value === ''
                        ? undefined
                        : Math.max(0, Math.min(120, Number(e.target.value))),
                  })
                }
                className="w-16 rounded border border-slate-600 bg-slate-800 px-1.5 py-0.5 text-right font-mono text-[11px] text-amber-200 focus:border-amber-400 focus:outline-none"
              />
              {road.roadReserveWidth ? (
                <button
                  onClick={() => onUpdateRoad({ roadReserveWidth: undefined })}
                  className="rounded px-1.5 py-0.5 text-[10px] text-slate-400 hover:bg-slate-800 hover:text-white"
                  title="Clear reserve (auto-fit to elements)"
                >
                  Auto
                </button>
              ) : null}
            </div>
          )}
        </div>

        <div className="p-4 bg-slate-950/70">
          <svg
            viewBox={`0 0 ${svgW} ${svgH}`}
            className="w-full h-auto rounded-lg border border-slate-800 bg-[#0b1220]"
          >
            {/* Ground line */}
            <line
              x1={20}
              y1={section.isBridge ? 310 : roadTopY + deckH}
              x2={svgW - 20}
              y2={section.isBridge ? 310 : roadTopY + deckH}
              stroke="#334155"
              strokeWidth={1.5}
              strokeDasharray="6 4"
            />
            <text
              x={26}
              y={(section.isBridge ? 310 : roadTopY + deckH) - 6}
              fill="#64748b"
              fontSize={10}
              fontFamily="monospace"
            >
              Existing Ground (0.0m)
            </text>

            {/* Road Reserve dashed boundary lines when defined */}
            {section.reserveDefined && (
              <>
                <line
                  x1={startX}
                  y1={28}
                  x2={startX}
                  y2={roadTopY + deckH + 14}
                  stroke="#f59e0b"
                  strokeWidth={1.8}
                  strokeDasharray="6 4"
                />
                <line
                  x1={startX + drawnW}
                  y1={28}
                  x2={startX + drawnW}
                  y2={roadTopY + deckH + 14}
                  stroke="#f59e0b"
                  strokeWidth={1.8}
                  strokeDasharray="6 4"
                />
                <text x={startX + 4} y={24} fill="#fbbf24" fontSize={9.5} fontFamily="monospace">
                  ROW
                </text>
                <text
                  x={startX + drawnW - 4}
                  y={24}
                  textAnchor="end"
                  fill="#fbbf24"
                  fontSize={9.5}
                  fontFamily="monospace"
                >
                  ROW
                </text>
              </>
            )}

            {/* Sub-base / Bridge deck */}
            {section.isBridge ? (
              <g>
                <rect
                  x={startX - 8}
                  y={roadTopY}
                  width={drawnW + 16}
                  height={deckH}
                  fill="#475569"
                  stroke="#94a3b8"
                  strokeWidth={1}
                />
                <rect
                  x={startX + drawnW * 0.22}
                  y={roadTopY + deckH}
                  width={18}
                  height={310 - (roadTopY + deckH)}
                  fill="#64748b"
                  stroke="#94a3b8"
                  strokeWidth={1}
                />
                <rect
                  x={startX + drawnW * 0.78 - 18}
                  y={roadTopY + deckH}
                  width={18}
                  height={310 - (roadTopY + deckH)}
                  fill="#64748b"
                  stroke="#94a3b8"
                  strokeWidth={1}
                />
                <text
                  x={svgW / 2}
                  y={roadTopY + deckH + 44}
                  textAnchor="middle"
                  fill="#94a3b8"
                  fontSize={11}
                  fontFamily="monospace"
                >
                  Bridge Clearance: +{section.elevationM.toFixed(1)} m
                </text>
              </g>
            ) : (
              <rect
                x={startX - 4}
                y={roadTopY}
                width={drawnW + 8}
                height={deckH}
                fill="#1e293b"
                stroke="#334155"
                strokeWidth={1}
              />
            )}

            {/* Overall dimension bar */}
            <line
              x1={startX}
              y1={48}
              x2={startX + drawnW}
              y2={48}
              stroke={section.reserveDefined ? '#f59e0b' : '#38bdf8'}
              strokeWidth={1.5}
            />
            <line
              x1={startX}
              y1={40}
              x2={startX}
              y2={56}
              stroke={section.reserveDefined ? '#f59e0b' : '#38bdf8'}
              strokeWidth={1.5}
            />
            <line
              x1={startX + drawnW}
              y1={40}
              x2={startX + drawnW}
              y2={56}
              stroke={section.reserveDefined ? '#f59e0b' : '#38bdf8'}
              strokeWidth={1.5}
            />
            <text
              x={startX + drawnW / 2}
              y={38}
              textAnchor="middle"
              fill={section.reserveDefined ? '#fbbf24' : '#38bdf8'}
              fontSize={12}
              fontWeight="bold"
              fontFamily="monospace"
            >
              {section.reserveDefined
                ? `Road Reserve: ${section.totalSectionWidthM.toFixed(2)} m (Built: ${section.builtWidthM.toFixed(2)} m)`
                : `Total Active Section: ${section.builtWidthM.toFixed(2)} m`}
            </text>

            {/* Cross-section bands */}
            {bandPositions.map(({ band, x, w }, i) => {
              const elevPx = Math.min(34, (band.elevM ?? 0) * 32);
              const surfaceY = roadTopY - elevPx;
              const h = elevPx + 8;
              return (
                <g key={`${band.kind}-${i}`}>
                  <rect
                    x={x}
                    y={surfaceY}
                    width={Math.max(2, w)}
                    height={h}
                    fill={band.fill}
                    stroke={band.stroke}
                    strokeDasharray={band.kind === 'reserve' ? '4 2' : undefined}
                    strokeWidth={1}
                  />
                  {band.widthM >= 0.45 && (
                    <>
                      <line x1={x} y1={96} x2={x + w} y2={96} stroke="#94a3b8" strokeWidth={1} />
                      <line x1={x} y1={91} x2={x} y2={101} stroke="#94a3b8" strokeWidth={1} />
                      <line x1={x + w} y1={91} x2={x + w} y2={101} stroke="#94a3b8" strokeWidth={1} />
                      <text
                        x={x + w / 2}
                        y={88}
                        textAnchor="middle"
                        fill={band.kind === 'reserve' ? '#fbbf24' : '#e2e8f0'}
                        fontSize={w < 34 ? 8.5 : 9.5}
                        fontFamily="monospace"
                      >
                        {band.widthM.toFixed(1)}m
                      </text>
                    </>
                  )}
                  {band.label && w >= 20 && (
                    <>
                      <text
                        x={x + w / 2}
                        y={Math.min(surfaceY - 14, roadTopY - 26)}
                        textAnchor="middle"
                        fill={band.kind === 'reserve' ? '#fcd34d' : '#cbd5e1'}
                        fontSize={w < 46 ? 8.5 : 10}
                        fontWeight={600}
                      >
                        {band.label}
                      </text>
                      {band.sublabel && w >= 30 && (
                        <text
                          x={x + w / 2}
                          y={Math.min(surfaceY - 3, roadTopY - 14)}
                          textAnchor="middle"
                          fill={band.kind === 'reserve' ? '#f59e0b' : '#38bdf8'}
                          fontSize={8.5}
                          fontFamily="monospace"
                        >
                          {band.sublabel}
                        </text>
                      )}
                    </>
                  )}
                </g>
              );
            })}

            {/* Street lighting poles drawn at exact positions */}
            {section.lightOffsetsM.map((lt, idx) => {
              const px = startX + lt.xM * scale;
              const poleH = section.lighting === 'pedestrian' ? 42 : 76;
              const baseY = lt.kind === 'double' ? roadTopY - 6 : roadTopY - 2;
              const topY = baseY - poleH;
              return (
                <g key={`light-${idx}`}>
                  <line x1={px} y1={baseY} x2={px} y2={topY} stroke="#cbd5e1" strokeWidth={2.2} />
                  {lt.kind === 'double' ? (
                    <>
                      <line x1={px - 18} y1={topY + 4} x2={px + 18} y2={topY + 4} stroke="#cbd5e1" strokeWidth={2} />
                      <circle cx={px - 18} cy={topY + 7} r={3.2} fill="#fef08a" />
                      <circle cx={px + 18} cy={topY + 7} r={3.2} fill="#fef08a" />
                    </>
                  ) : (
                    <>
                      <line
                        x1={px}
                        y1={topY + 3}
                        x2={px + (lt.kind === 'outer_left' ? 14 : -14)}
                        y2={topY + 3}
                        stroke="#cbd5e1"
                        strokeWidth={2}
                      />
                      <circle
                        cx={px + (lt.kind === 'outer_left' ? 14 : -14)}
                        cy={topY + 6}
                        r={3.2}
                        fill={section.lighting === 'solar' ? '#bae6fd' : '#fef08a'}
                      />
                    </>
                  )}
                </g>
              );
            })}

            {/* Median-side facility callout badge */}
            {section.doMedian && (section.leftHasBk || section.rightHasBk || section.leftHasSw || section.rightHasSw) && (
              <text
                x={svgW / 2}
                y={svgH - 30}
                textAnchor="middle"
                fill="#6ee7b7"
                fontSize={9.5}
                fontFamily="monospace"
              >
                Median-edge facilities active ({road.facilityPlacement === 'both' ? 'All Edges: Outer + Median' : 'Median Edges'})
              </text>
            )}

            <text
              x={svgW / 2}
              y={svgH - 12}
              textAnchor="middle"
              fill="#64748b"
              fontSize={10}
              fontFamily="monospace"
            >
              ⊗ Away (From → To)   ·   ⊙ Toward (To → From)   ·   Looking forward along {road.name}
            </text>
          </svg>
        </div>

        <div className="px-4 py-2.5 border-t border-slate-800 bg-slate-900 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <ArrowLeftRight className="w-3.5 h-3.5 text-sky-400" />
              Lanes: <b>{road.lanesForward}</b> Fwd / <b>{road.lanesBackward}</b> Bwd (
              {(road.laneWidth || 3.5).toFixed(1)} m)
            </span>
            <span>
              Carriageway: <b>{section.carriagewayWidthM.toFixed(1)} m</b>
            </span>
            <span>
              Median:{' '}
              <b>
                {road.lanesForward > 0 && road.lanesBackward > 0 && road.medianType !== 'none'
                  ? `${road.medianType} (${section.medianW.toFixed(1)} m here)`
                  : 'None'}
              </b>
            </span>
            {section.lighting !== 'none' && (
              <span>
                Lights: <b>{section.lighting}</b>
              </span>
            )}
            <span>
              Reserve:{' '}
              <b className={section.reserveDefined ? 'text-amber-300' : 'text-slate-400'}>
                {section.reserveDefined
                  ? `${section.reserveWidthM.toFixed(1)} m (${section.remReserveTotal.toFixed(1)} m remaining)`
                  : 'Undefined (auto)'}
              </b>
            </span>
          </div>
          <span className="text-slate-400">
            {section.slipActiveAtStation ? 'Slip lane active at this station' : 'Section at station'}
          </span>
        </div>
      </div>
    </div>
  );
};
