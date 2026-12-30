import React, { useMemo, useState } from 'react';
import { X, Ruler, ArrowLeftRight } from 'lucide-react';
import { RoadSegment, TrafficNetwork } from '../types/traffic';
import { buildRoadGeometryMap, sampleRoadAt } from '../engine/geometry';

interface CrossSectionModalProps {
  road: RoadSegment;
  network: TrafficNetwork;
  onClose: () => void;
}

interface SectionBand {
  label: string;
  sublabel?: string;
  widthM: number;
  fill: string;
  stroke: string;
  kind: 'sidewalk' | 'bike' | 'shoulder' | 'lane' | 'median' | 'slip' | 'curb';
  elevM?: number;
}

export const CrossSectionModal: React.FC<CrossSectionModalProps> = ({
  road,
  network,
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
    const shoulderW = Math.max(0, road.shoulderWidth ?? 0);
    const hasTwoWay = road.lanesForward > 0 && road.lanesBackward > 0;
    const medianW =
      hasTwoWay && road.medianType !== 'none' ? Math.max(0, road.medianWidth || 0) : 0;
    const sidewalkW = road.sidewalksEnabled ? Math.max(0, road.sidewalkWidth || 2.0) : 0;
    const sidewalkSide = road.sidewalksEnabled ? road.sidewalkSide || 'both' : 'none';
    const bikeW = road.bikeLaneEnabled ? Math.max(0, road.bikeLaneWidth || 1.5) : 0;
    const bikeSide = road.bikeLaneEnabled ? road.bikeLaneSide || 'both' : 'none';
    const curbW = 0.25;

    const leftHasSidewalk = sidewalkSide === 'both' || sidewalkSide === 'left';
    const rightHasSidewalk = sidewalkSide === 'both' || sidewalkSide === 'right';
    const leftHasBike = bikeSide === 'both' || bikeSide === 'left';
    const rightHasBike = bikeSide === 'both' || bikeSide === 'right';

    const slipLenM = road.slipLaneLengthM ?? 22;
    const slipActiveAtStation =
      road.slipLaneSide &&
      road.slipLaneSide !== 'none' &&
      chainageM >= Math.max(0, roadLenM - slipLenM - 2);
    const slipW = slipActiveAtStation ? Math.max(3.2, laneW) : 0;

    // Build bands left-to-right looking in the forward direction (from -> to)
    const bands: SectionBand[] = [];

    if (leftHasSidewalk && sidewalkW > 0) {
      bands.push({
        label: 'Sidewalk',
        widthM: sidewalkW,
        fill: '#cbd5e1',
        stroke: '#64748b',
        kind: 'sidewalk',
        elevM: 0.16,
      });
    }
    if (road.curbSide === 'left' || road.curbSide === 'both' || leftHasSidewalk) {
      bands.push({
        label: '',
        widthM: curbW,
        fill: '#94a3b8',
        stroke: '#475569',
        kind: 'curb',
        elevM: 0.16,
      });
    }
    if (slipActiveAtStation && (road.slipLaneSide === 'left' || road.slipLaneSide === 'both')) {
      bands.push({
        label: 'Slip',
        sublabel: '⊗',
        widthM: slipW,
        fill: '#475569',
        stroke: '#cbd5e1',
        kind: 'slip',
      });
      bands.push({
        label: 'Island',
        widthM: 1.4,
        fill: '#86efac',
        stroke: '#166534',
        kind: 'median',
        elevM: 0.14,
      });
    }
    if (leftHasBike && bikeW > 0) {
      bands.push({
        label: 'Bike',
        widthM: bikeW,
        fill: '#0f766e',
        stroke: '#99f6e4',
        kind: 'bike',
        elevM: 0.02,
      });
    }
    if (shoulderW > 0) {
      bands.push({
        label: 'Shld',
        widthM: shoulderW,
        fill: '#64748b',
        stroke: '#cbd5e1',
        kind: 'shoulder',
      });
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

    if (medianW > 0) {
      bands.push({
        label: 'Median',
        sublabel: road.medianType,
        widthM: medianW,
        fill:
          road.medianType === 'painted'
            ? '#facc15'
            : road.medianType === 'twltl'
              ? '#fbbf24'
              : '#4ade80',
        stroke: road.medianType === 'painted' || road.medianType === 'twltl' ? '#a16207' : '#166534',
        kind: 'median',
        elevM: road.medianType === 'painted' || road.medianType === 'twltl' ? 0.01 : 0.16,
      });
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

    if (shoulderW > 0) {
      bands.push({
        label: 'Shld',
        widthM: shoulderW,
        fill: '#64748b',
        stroke: '#cbd5e1',
        kind: 'shoulder',
      });
    }
    if (rightHasBike && bikeW > 0) {
      bands.push({
        label: 'Bike',
        widthM: bikeW,
        fill: '#0f766e',
        stroke: '#99f6e4',
        kind: 'bike',
        elevM: 0.02,
      });
    }
    if (slipActiveAtStation && (road.slipLaneSide === 'right' || road.slipLaneSide === 'both')) {
      bands.push({
        label: 'Island',
        widthM: 1.4,
        fill: '#86efac',
        stroke: '#166534',
        kind: 'median',
        elevM: 0.14,
      });
      bands.push({
        label: 'Slip',
        sublabel: '⊗',
        widthM: slipW,
        fill: '#475569',
        stroke: '#cbd5e1',
        kind: 'slip',
      });
    }
    if (road.curbSide === 'right' || road.curbSide === 'both' || rightHasSidewalk) {
      bands.push({
        label: '',
        widthM: curbW,
        fill: '#94a3b8',
        stroke: '#475569',
        kind: 'curb',
        elevM: 0.16,
      });
    }
    if (rightHasSidewalk && sidewalkW > 0) {
      bands.push({
        label: 'Sidewalk',
        widthM: sidewalkW,
        fill: '#cbd5e1',
        stroke: '#64748b',
        kind: 'sidewalk',
        elevM: 0.16,
      });
    }

    const totalRowWidthM = bands.reduce((acc, b) => acc + b.widthM, 0);
    const carriagewayWidthM =
      (road.lanesForward + road.lanesBackward) * laneW + medianW + shoulderW * 2;
    const isBridge = road.structureType === 'bridge' || road.structureType === 'overpass';

    return {
      bands,
      totalRowWidthM,
      carriagewayWidthM,
      roadLenM,
      chainageM,
      sampled,
      elevationM: isBridge ? road.elevation ?? 6 : 0,
      isBridge,
      slipActiveAtStation,
    };
  }, [road, network, stationPct]);

  const svgW = 860;
  const svgH = 340;
  const padX = 70;
  const usableW = svgW - padX * 2;
  const scale = section.totalRowWidthM > 0 ? Math.min(48, usableW / section.totalRowWidthM) : 24;
  const drawnW = section.totalRowWidthM * scale;
  const startX = (svgW - drawnW) / 2;
  const roadTopY = section.isBridge ? 175 : 225;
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
                {network.handedness} · Total ROW {section.totalRowWidthM.toFixed(2)} m
                {section.isBridge ? ` · Elevated Bridge (+${section.elevationM.toFixed(1)} m)` : ''}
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

        <div className="px-4 py-2.5 bg-slate-900 border-b border-slate-800 flex items-center gap-4">
          <label className="text-[11px] font-medium text-slate-300 whitespace-nowrap">
            Section Station
          </label>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={stationPct}
            onChange={(e) => setStationPct(Number(e.target.value))}
            className="flex-1 accent-sky-500 cursor-pointer"
          />
          <span className="text-[11px] font-mono text-sky-300 w-24 text-right">
            {stationPct}% ({section.chainageM.toFixed(0)}m)
          </span>
          {section.sampled && (
            <span className="hidden sm:inline text-[11px] font-mono text-slate-400">
              ({section.sampled.x.toFixed(1)}, {section.sampled.z.toFixed(1)})
            </span>
          )}
        </div>

        <div className="p-4 bg-slate-950/70">
          <svg
            viewBox={`0 0 ${svgW} ${svgH}`}
            className="w-full h-auto rounded-lg border border-slate-800 bg-[#0b1220]"
          >
            <line
              x1={20}
              y1={section.isBridge ? 295 : roadTopY + deckH}
              x2={svgW - 20}
              y2={section.isBridge ? 295 : roadTopY + deckH}
              stroke="#334155"
              strokeWidth={1.5}
              strokeDasharray="6 4"
            />
            <text
              x={26}
              y={(section.isBridge ? 295 : roadTopY + deckH) - 6}
              fill="#64748b"
              fontSize={10}
              fontFamily="monospace"
            >
              Existing Ground (0.0m)
            </text>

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
                  height={295 - (roadTopY + deckH)}
                  fill="#64748b"
                  stroke="#94a3b8"
                  strokeWidth={1}
                />
                <rect
                  x={startX + drawnW * 0.78 - 18}
                  y={roadTopY + deckH}
                  width={18}
                  height={295 - (roadTopY + deckH)}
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
                x={startX - 6}
                y={roadTopY}
                width={drawnW + 12}
                height={deckH}
                fill="#1e293b"
                stroke="#334155"
                strokeWidth={1}
              />
            )}

            <line
              x1={startX}
              y1={56}
              x2={startX + drawnW}
              y2={56}
              stroke="#38bdf8"
              strokeWidth={1.5}
            />
            <line x1={startX} y1={48} x2={startX} y2={64} stroke="#38bdf8" strokeWidth={1.5} />
            <line
              x1={startX + drawnW}
              y1={48}
              x2={startX + drawnW}
              y2={64}
              stroke="#38bdf8"
              strokeWidth={1.5}
            />
            <text
              x={startX + drawnW / 2}
              y={46}
              textAnchor="middle"
              fill="#38bdf8"
              fontSize={12}
              fontWeight="bold"
              fontFamily="monospace"
            >
              Total ROW: {section.totalRowWidthM.toFixed(2)} m
            </text>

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
                    strokeWidth={1}
                  />
                  {band.widthM >= 0.45 && (
                    <>
                      <line x1={x} y1={110} x2={x + w} y2={110} stroke="#94a3b8" strokeWidth={1} />
                      <line x1={x} y1={105} x2={x} y2={115} stroke="#94a3b8" strokeWidth={1} />
                      <line x1={x + w} y1={105} x2={x + w} y2={115} stroke="#94a3b8" strokeWidth={1} />
                      <text
                        x={x + w / 2}
                        y={102}
                        textAnchor="middle"
                        fill="#e2e8f0"
                        fontSize={w < 34 ? 9 : 10}
                        fontFamily="monospace"
                      >
                        {band.widthM.toFixed(1)}m
                      </text>
                    </>
                  )}
                  {band.label && w >= 22 && (
                    <>
                      <text
                        x={x + w / 2}
                        y={Math.min(surfaceY - 12, roadTopY - 26)}
                        textAnchor="middle"
                        fill="#cbd5e1"
                        fontSize={w < 46 ? 9 : 10.5}
                        fontWeight={600}
                      >
                        {band.label}
                      </text>
                      {band.sublabel && (
                        <text
                          x={x + w / 2}
                          y={Math.min(surfaceY - 2, roadTopY - 14)}
                          textAnchor="middle"
                          fill="#38bdf8"
                          fontSize={10}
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

            <text
              x={svgW / 2}
              y={svgH - 14}
              textAnchor="middle"
              fill="#64748b"
              fontSize={10}
              fontFamily="monospace"
            >
              ⊗ Away from viewer (From → To)   ·   ⊙ Toward viewer (To → From)   ·   Looking forward along {road.name}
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
                  ? `${road.medianType} (${(road.medianWidth || 0).toFixed(1)} m)`
                  : 'None'}
              </b>
            </span>
            <span>
              Speed: <b>{road.speedLimitKmh} km/h</b>
            </span>
          </div>
          <span className="text-slate-400">
            {section.slipActiveAtStation ? 'Slip lane active at this station' : 'Typical section'}
          </span>
        </div>
      </div>
    </div>
  );
};
