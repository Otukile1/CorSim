import React, { useMemo, useState } from 'react';
import { FileSpreadsheet, Printer } from 'lucide-react';
import { LOS_COLORS } from '../data/presets';
import {
  buildCapacityReport,
  exportCapacityReportCSV,
  exportCapacityReportHTML,
} from '../engine/capacityReports';
import {
  SimulationSnapshot,
  SiteDisplayMode,
  TrafficNetwork,
} from '../types/traffic';

interface CapacityReportsPanelProps {
  network: TrafficNetwork;
  snapshot: SimulationSnapshot;
  siteDisplayMode: SiteDisplayMode;
  onChangeSiteDisplayMode: (mode: SiteDisplayMode) => void;
  onExportCSV: () => void;
}

type ReportTab =
  | 'overview'
  | 'movements'
  | 'lanes'
  | 'fuel'
  | 'queues'
  | 'peds'
  | 'phases'
  | 'critical'
  | 'mvtiming'
  | 'satflow'
  | 'coord';

const REPORT_TABS: [ReportTab, string][] = [
  ['overview', 'Site Display'],
  ['movements', 'Movement'],
  ['lanes', 'Lane Sum.'],
  ['fuel', 'Fuel/CO₂'],
  ['queues', 'Queues'],
  ['peds', 'Pedestrian'],
  ['phases', 'Phasing'],
  ['critical', 'Critical'],
  ['mvtiming', 'Mvt Timing'],
  ['satflow', 'Sat Flow'],
  ['coord', 'Coord.'],
];

const DISPLAY_OPTIONS: [SiteDisplayMode, string][] = [
  ['off', 'Normal (Vehicles)'],
  ['los', 'Per-Lane LOS'],
  ['approach', 'Approach Display'],
  ['lane', 'Lane Display'],
  ['movement', 'Movement Display'],
  ['lane_flows', 'Lane Flows'],
  ['lane_util', 'Lane Utilization'],
  ['movement_flows', 'Movement Flows'],
  ['demand_arrival', 'Demand & Arrival'],
];

export const CapacityReportsPanel: React.FC<CapacityReportsPanelProps> = ({
  network,
  snapshot,
  siteDisplayMode,
  onChangeSiteDisplayMode,
}) => {
  const [reportTab, setReportTab] = useState<ReportTab>('overview');
  const [selectedSiteId, setSelectedSiteId] = useState<string>('');

  const report = useMemo(
    () => buildCapacityReport(network, snapshot),
    [network, snapshot],
  );

  const activeSite =
    snapshot.intersections.find((i) => i.nodeId === selectedSiteId) ??
    snapshot.intersections[0] ??
    null;

  const losBadge = (los: keyof typeof LOS_COLORS) => (
    <span
      className="inline-block min-w-[18px] rounded px-1 py-0.5 text-center font-mono-num text-[10px] font-bold"
      style={{ backgroundColor: LOS_COLORS[los].bg, color: LOS_COLORS[los].text }}
    >
      {los}
    </span>
  );

  return (
    <div className="space-y-3 p-3.5 text-xs">
      {/* Header + Export Actions */}
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-xs font-semibold text-slate-900">Site Output Reports</h3>
          <p className="text-[10px] text-slate-500">Reports &amp; graphical displays (PDF / CSV)</p>
        </div>
        <div className="flex gap-1">
          <button
            onClick={() => exportCapacityReportCSV(report, network.name)}
            className="flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[10px] font-medium text-slate-700 hover:bg-slate-50"
            title="Download all Site Output Reports as CSV"
          >
            <FileSpreadsheet className="h-3 w-3" /> CSV
          </button>
          <button
            onClick={() => exportCapacityReportHTML(report, network.name, 'pdf')}
            className="flex items-center gap-1 rounded border border-slate-900 bg-slate-900 px-2 py-1 text-[10px] font-medium text-white hover:bg-slate-800"
            title="Download Site Output Reports & Graphical Displays as PDF"
          >
            <Printer className="h-3 w-3" /> PDF
          </button>
        </div>
      </div>

      {/* Prominent Overall Site KPI Strip */}
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-2">
          <div className="text-[10px] text-slate-500">Overall Intersection LOS</div>
          <div className="mt-0.5 flex items-baseline gap-1.5">
            <span
              className="font-mono-num text-xl font-extrabold"
              style={{ color: LOS_COLORS[report.overallLOS].hex }}
            >
              {report.overallLOS}
            </span>
            <span className="truncate text-[10px] font-medium text-slate-600">
              {LOS_COLORS[report.overallLOS].label}
            </span>
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-2">
          <div className="text-[10px] text-slate-500">Delay · v/c · Fuel</div>
          <div className="font-mono-num mt-0.5 text-sm font-bold text-slate-900">
            {report.overallDelaySec.toFixed(1)}s · {report.overallVC.toFixed(2)}
          </div>
          <div className="font-mono-num text-[9px] text-slate-500">
            {report.fuelTotals.fuelLph} L/h · {report.fuelTotals.co2Kgph} kg CO₂/h
          </div>
        </div>
      </div>

      {/* On-Canvas Site Output Display Selector */}
      <div className="flex items-center justify-between gap-2 rounded border border-slate-200 bg-white px-2.5 py-1.5">
        <span className="text-[10px] font-semibold text-slate-700 whitespace-nowrap">Canvas Display</span>
        <select
          value={siteDisplayMode}
          onChange={(e) => onChangeSiteDisplayMode(e.target.value as SiteDisplayMode)}
          className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-800"
        >
          {DISPLAY_OPTIONS.map(([val, label]) => (
            <option key={val} value={val}>
              {label}
            </option>
          ))}
        </select>
      </div>

      {/* Report Sub-tabs (scrollable crisp strip) */}
      <div className="flex flex-wrap gap-1 border-b border-slate-200 pb-2">
        {REPORT_TABS.map(([key, label]) => (
          <button
            key={key}
            onClick={() => setReportTab(key)}
            className={`rounded px-1.5 py-1 text-[10px] font-medium transition-colors whitespace-nowrap ${
              reportTab === key
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* 0. Site Output Display SVG Schematic */}
      {reportTab === 'overview' && (
        <div className="space-y-2.5">
          {snapshot.intersections.length > 1 && (
            <select
              value={activeSite?.nodeId ?? ''}
              onChange={(e) => setSelectedSiteId(e.target.value)}
              className="w-full rounded border border-slate-200 px-2 py-1 text-[11px] font-medium"
            >
              {snapshot.intersections.map((i) => (
                <option key={i.nodeId} value={i.nodeId}>
                  {i.nodeName} — LOS {i.overallLOS} ({i.overallDelay.toFixed(1)}s)
                </option>
              ))}
            </select>
          )}

          {activeSite && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-2">
              <div className="mb-1 flex items-center justify-between text-[10px]">
                <span className="font-semibold text-slate-800">{activeSite.nodeName}</span>
                <span className="font-mono-num text-slate-500">
                  {activeSite.controlType.toUpperCase()} · {activeSite.totalVolumeVph} veh/h
                </span>
              </div>
              <svg viewBox="0 0 260 220" className="w-full rounded bg-white border border-slate-200">
                {/* Crossroad guide lines */}
                <rect x="106" y="0" width="48" height="220" fill="#e2e8f0" />
                <rect x="0" y="86" width="260" height="48" fill="#e2e8f0" />
                {/* Approach legs with live flow/LOS bars */}
                {activeSite.approaches.map((a) => {
                  const col = LOS_COLORS[a.los].hex;
                  const pos =
                    a.bearing === 'N'
                      ? { x: 118, y: 12, tx: 130, ty: 56 }
                      : a.bearing === 'S'
                        ? { x: 118, y: 158, tx: 130, ty: 170 }
                        : a.bearing === 'W'
                          ? { x: 12, y: 98, tx: 52, ty: 110 }
                          : { x: 188, y: 98, tx: 212, ty: 110 };
                  return (
                    <g key={a.roadId}>
                      <rect
                        x={pos.tx - 30}
                        y={pos.ty - 16}
                        width={60}
                        height={32}
                        rx={4}
                        fill={col}
                        opacity={0.92}
                      />
                      <text x={pos.tx} y={pos.ty - 4} textAnchor="middle" fill="#fff" fontSize="8" fontWeight="700">
                        {a.directionLabel} · LOS {a.los}
                      </text>
                      <text x={pos.tx} y={pos.ty + 6} textAnchor="middle" fill="#fff" fontSize="7" fontFamily="IBM Plex Mono, monospace">
                        {a.volumeVph} vph · {a.vcRatio.toFixed(2)}
                      </text>
                      <text x={pos.tx} y={pos.ty + 14} textAnchor="middle" fill="#fff" fontSize="6.5" fontFamily="IBM Plex Mono, monospace">
                        {a.controlDelay.toFixed(1)}s · Q{a.queue95Veh.toFixed(0)}
                      </text>
                    </g>
                  );
                })}
                {/* Central Overall Intersection LOS Circle */}
                <circle
                  cx="130"
                  cy="110"
                  r="24"
                  fill={LOS_COLORS[activeSite.overallLOS].hex}
                  stroke="#ffffff"
                  strokeWidth="3"
                />
                <text x="130" y="108" textAnchor="middle" fill="#ffffff" fontSize="16" fontWeight="800" fontFamily="IBM Plex Mono, monospace">
                  {activeSite.overallLOS}
                </text>
                <text x="130" y="121" textAnchor="middle" fill="#ffffff" fontSize="7.5" fontFamily="IBM Plex Mono, monospace">
                  {activeSite.overallDelay.toFixed(1)}s
                </text>
              </svg>
            </div>
          )}

          {/* Intersection list */}
          <div className="space-y-1.5">
            {snapshot.intersections.map((inter) => (
              <div key={inter.nodeId} className="flex items-center justify-between rounded border border-slate-200 bg-white px-2.5 py-1.5">
                <div>
                  <div className="text-[11px] font-semibold text-slate-800">{inter.nodeName}</div>
                  <div className="font-mono-num text-[9px] text-slate-500">
                    v/c {inter.overallVC.toFixed(2)} · Cap {inter.totalCapacityVph} · Delay {inter.overallDelay.toFixed(1)}s
                  </div>
                </div>
                {losBadge(inter.overallLOS)}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 1. Movement Summary */}
      {reportTab === 'movements' && (
        <div className="overflow-x-auto rounded border border-slate-200">
          <table className="w-full text-left text-[9.5px]">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
              <tr>
                <th className="px-1.5 py-1">App</th>
                <th className="px-1 py-1">Mvt</th>
                <th className="px-1 py-1 text-right">Flow</th>
                <th className="px-1 py-1 text-right">v/c</th>
                <th className="px-1 py-1 text-right">Dly</th>
                <th className="px-1 py-1 text-right">Q95m</th>
                <th className="px-1 py-1 text-center">Sig</th>
                <th className="px-1 py-1 text-center">LOS</th>
              </tr>
            </thead>
            <tbody className="font-mono-num divide-y divide-slate-100">
              {report.movements.map((r, i) => (
                <tr key={i}>
                  <td className="px-1.5 py-1 font-sans font-medium">{r.approachLabel}</td>
                  <td className="px-1 py-1 font-semibold">{r.movement}</td>
                  <td className="px-1 py-1 text-right">{r.adjFlowVph}</td>
                  <td className="px-1 py-1 text-right">{r.vcRatio.toFixed(2)}</td>
                  <td className="px-1 py-1 text-right">{r.controlDelay.toFixed(1)}</td>
                  <td className="px-1 py-1 text-right">{r.queue95m.toFixed(0)}</td>
                  <td className="px-1 py-1 text-center font-bold">{r.signalCode}</td>
                  <td className="px-1 py-1 text-center">{losBadge(r.los)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* 2. Lane Summary */}
      {reportTab === 'lanes' && (
        <div className="overflow-x-auto rounded border border-slate-200">
          <table className="w-full text-left text-[9.5px]">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
              <tr>
                <th className="px-1.5 py-1">App</th>
                <th className="px-1 py-1">Ln</th>
                <th className="px-1 py-1">Mvt</th>
                <th className="px-1 py-1 text-right">Flow</th>
                <th className="px-1 py-1 text-right">v/c</th>
                <th className="px-1 py-1 text-right">Util</th>
                <th className="px-1 py-1 text-center">LOS</th>
              </tr>
            </thead>
            <tbody className="font-mono-num divide-y divide-slate-100">
              {report.lanes.map((r, i) => (
                <tr key={i}>
                  <td className="px-1.5 py-1 font-sans font-medium">{r.approachLabel}</td>
                  <td className="px-1 py-1">L{r.laneNumber}</td>
                  <td className="px-1 py-1">{r.movements}</td>
                  <td className="px-1 py-1 text-right">{r.flowVph}</td>
                  <td className="px-1 py-1 text-right">{r.vcRatio.toFixed(2)}</td>
                  <td className="px-1 py-1 text-right">{r.utilPct}%</td>
                  <td className="px-1 py-1 text-center">{losBadge(r.los)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* 3. Fuel, Emissions & Cost */}
      {reportTab === 'fuel' && (
        <div className="space-y-2">
          <div className="grid grid-cols-3 gap-1.5 text-center">
            <div className="rounded border border-slate-200 bg-slate-50 p-1.5">
              <div className="text-[9px] text-slate-500">Fuel</div>
              <div className="font-mono-num text-[11px] font-bold">{report.fuelTotals.fuelLph} L/h</div>
            </div>
            <div className="rounded border border-slate-200 bg-slate-50 p-1.5">
              <div className="text-[9px] text-slate-500">CO₂</div>
              <div className="font-mono-num text-[11px] font-bold">{report.fuelTotals.co2Kgph} kg/h</div>
            </div>
            <div className="rounded border border-slate-200 bg-slate-50 p-1.5">
              <div className="text-[9px] text-slate-500">Op. Cost</div>
              <div className="font-mono-num text-[11px] font-bold">${report.fuelTotals.costPerHour}/h</div>
            </div>
          </div>
          <div className="overflow-x-auto rounded border border-slate-200">
            <table className="w-full text-left text-[9.5px]">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-1.5 py-1">App</th>
                  <th className="px-1 py-1 text-right">L/h</th>
                  <th className="px-1 py-1 text-right">CO₂</th>
                  <th className="px-1 py-1 text-right">NOx</th>
                  <th className="px-1 py-1 text-right">$/h</th>
                </tr>
              </thead>
              <tbody className="font-mono-num divide-y divide-slate-100">
                {report.fuel.map((r, i) => (
                  <tr key={i}>
                    <td className="px-1.5 py-1 font-sans font-medium">{r.approachLabel}</td>
                    <td className="px-1 py-1 text-right">{r.fuelLph}</td>
                    <td className="px-1 py-1 text-right">{r.co2Kgph}</td>
                    <td className="px-1 py-1 text-right">{r.noxKgph}</td>
                    <td className="px-1 py-1 text-right">${r.costPerHour}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 4. Queue Analysis */}
      {reportTab === 'queues' && (
        <div className="overflow-x-auto rounded border border-slate-200">
          <table className="w-full text-left text-[9.5px]">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
              <tr>
                <th className="px-1.5 py-1">App</th>
                <th className="px-1 py-1 text-right">Avg Q</th>
                <th className="px-1 py-1 text-right">Q95 m</th>
                <th className="px-1 py-1 text-right">Stor m</th>
                <th className="px-1 py-1 text-right">%</th>
                <th className="px-1.5 py-1 text-center">Risk</th>
              </tr>
            </thead>
            <tbody className="font-mono-num divide-y divide-slate-100">
              {report.queues.map((r, i) => (
                <tr key={i}>
                  <td className="px-1.5 py-1 font-sans font-medium">{r.approachLabel}</td>
                  <td className="px-1 py-1 text-right">{r.avgQueueVeh.toFixed(1)}</td>
                  <td className="px-1 py-1 text-right">{r.queue95m.toFixed(1)}</td>
                  <td className="px-1 py-1 text-right">{r.availableStorageM}</td>
                  <td className="px-1 py-1 text-right">{r.storageRatioPct}%</td>
                  <td className={`px-1.5 py-1 text-center font-semibold ${r.spillbackRisk === 'Spillback' ? 'text-rose-700' : r.spillbackRisk === 'Watch' ? 'text-amber-700' : 'text-emerald-700'}`}>
                    {r.spillbackRisk}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* 5. Pedestrian Analysis */}
      {reportTab === 'peds' && (
        <div className="overflow-x-auto rounded border border-slate-200">
          <table className="w-full text-left text-[9.5px]">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
              <tr>
                <th className="px-1.5 py-1">App</th>
                <th className="px-1 py-1 text-right">Len m</th>
                <th className="px-1 py-1 text-right">Min G</th>
                <th className="px-1 py-1 text-right">Ped/h</th>
                <th className="px-1 py-1 text-right">Dly</th>
                <th className="px-1 py-1 text-center">LOS</th>
              </tr>
            </thead>
            <tbody className="font-mono-num divide-y divide-slate-100">
              {report.pedestrians.length === 0 ? (
                <tr><td colSpan={6} className="p-2 text-center text-slate-400">No crosswalks enabled.</td></tr>
              ) : (
                report.pedestrians.map((r, i) => (
                  <tr key={i}>
                    <td className="px-1.5 py-1 font-sans font-medium">{r.approachLabel}</td>
                    <td className="px-1 py-1 text-right">{r.crosswalkLengthM}</td>
                    <td className="px-1 py-1 text-right">{r.minPedGreenSec}s</td>
                    <td className="px-1 py-1 text-right">{r.pedFlowPph}</td>
                    <td className="px-1 py-1 text-right">{r.avgDelaySec}s</td>
                    <td className="px-1 py-1 text-center">{losBadge(r.los)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* 6. Phasing & Timing Summary */}
      {reportTab === 'phases' && (
        <div className="overflow-x-auto rounded border border-slate-200">
          <table className="w-full text-left text-[9.5px]">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
              <tr>
                <th className="px-1.5 py-1">Phase</th>
                <th className="px-1 py-1 text-right">G</th>
                <th className="px-1 py-1 text-right">Y</th>
                <th className="px-1 py-1 text-right">AR</th>
                <th className="px-1 py-1 text-right">Split</th>
                <th className="px-1 py-1 text-right">g/C</th>
              </tr>
            </thead>
            <tbody className="font-mono-num divide-y divide-slate-100">
              {report.phases.map((r, i) => (
                <tr key={i}>
                  <td className="px-1.5 py-1 font-sans font-medium">{r.phaseIndex}: {r.phaseName}</td>
                  <td className="px-1 py-1 text-right">{r.greenSec}s</td>
                  <td className="px-1 py-1 text-right">{r.yellowSec}s</td>
                  <td className="px-1 py-1 text-right">{r.allRedSec}s</td>
                  <td className="px-1 py-1 text-right">{r.splitPct}%</td>
                  <td className="px-1 py-1 text-right">{r.greenRatio}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* 7. Critical Movements */}
      {reportTab === 'critical' && (
        <div className="overflow-x-auto rounded border border-slate-200">
          <table className="w-full text-left text-[9.5px]">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
              <tr>
                <th className="px-1.5 py-1">Phase</th>
                <th className="px-1 py-1">Mvt</th>
                <th className="px-1 py-1 text-right">v/s</th>
                <th className="px-1 py-1 text-right">ΣY</th>
                <th className="px-1 py-1 text-right">PSC</th>
                <th className="px-1 py-1 text-right">Xp</th>
              </tr>
            </thead>
            <tbody className="font-mono-num divide-y divide-slate-100">
              {report.criticalMovements.map((r, i) => (
                <tr key={i}>
                  <td className="px-1.5 py-1 font-sans font-medium">{r.phaseName}</td>
                  <td className="px-1 py-1">{r.movement}</td>
                  <td className="px-1 py-1 text-right">{r.flowRatio.toFixed(3)}</td>
                  <td className="px-1 py-1 text-right">{r.sumCriticalY.toFixed(2)}</td>
                  <td className={`px-1 py-1 text-right font-semibold ${r.practicalSpareCapPct < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                    {r.practicalSpareCapPct}%
                  </td>
                  <td className="px-1 py-1 text-right">{r.degSatXp.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* 8. Movement Timing */}
      {reportTab === 'mvtiming' && (
        <div className="overflow-x-auto rounded border border-slate-200">
          <table className="w-full text-left text-[9.5px]">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
              <tr>
                <th className="px-1.5 py-1">App</th>
                <th className="px-1 py-1">Mvt</th>
                <th className="px-1 py-1 text-right">Start</th>
                <th className="px-1 py-1 text-right">End</th>
                <th className="px-1 py-1 text-right">Green</th>
                <th className="px-1 py-1 text-right">Red</th>
                <th className="px-1 py-1 text-center">Cd</th>
              </tr>
            </thead>
            <tbody className="font-mono-num divide-y divide-slate-100">
              {report.movementTimings.map((r, i) => (
                <tr key={i}>
                  <td className="px-1.5 py-1 font-sans font-medium">{r.approachLabel}</td>
                  <td className="px-1 py-1">{r.movement}</td>
                  <td className="px-1 py-1 text-right">{r.greenStartSec}s</td>
                  <td className="px-1 py-1 text-right">{r.greenEndSec}s</td>
                  <td className="px-1 py-1 text-right">{r.displayedGreenSec}s</td>
                  <td className="px-1 py-1 text-right">{r.redDurationSec}s</td>
                  <td className="px-1 py-1 text-center font-bold">{r.signalCode}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* 9. Saturation Flows */}
      {reportTab === 'satflow' && (
        <div className="overflow-x-auto rounded border border-slate-200">
          <table className="w-full text-left text-[9.5px]">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
              <tr>
                <th className="px-1.5 py-1">App</th>
                <th className="px-1 py-1 text-right">s₀</th>
                <th className="px-1 py-1 text-right">fw</th>
                <th className="px-1 py-1 text-right">fHV</th>
                <th className="px-1 py-1 text-right">fg</th>
                <th className="px-1 py-1 text-right">fLU</th>
                <th className="px-1 py-1 text-right">Adj s</th>
              </tr>
            </thead>
            <tbody className="font-mono-num divide-y divide-slate-100">
              {report.saturationFlows.map((r, i) => (
                <tr key={i}>
                  <td className="px-1.5 py-1 font-sans font-medium">{r.approachLabel}</td>
                  <td className="px-1 py-1 text-right">{r.baseS0}</td>
                  <td className="px-1 py-1 text-right">{r.fw}</td>
                  <td className="px-1 py-1 text-right">{r.fHV}</td>
                  <td className="px-1 py-1 text-right">{r.fg}</td>
                  <td className="px-1 py-1 text-right">{r.fLU}</td>
                  <td className="px-1 py-1 text-right font-semibold">{r.adjSatFlowVph}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* 10. Signal Coordination */}
      {reportTab === 'coord' && (
        <div className="overflow-x-auto rounded border border-slate-200">
          <table className="w-full text-left text-[9.5px]">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
              <tr>
                <th className="px-1.5 py-1">Corridor</th>
                <th className="px-1 py-1 text-right">TT</th>
                <th className="px-1 py-1 text-right">Off</th>
                <th className="px-1 py-1 text-right">Ideal</th>
                <th className="px-1 py-1 text-right">PF</th>
                <th className="px-1.5 py-1 text-center">Qual.</th>
              </tr>
            </thead>
            <tbody className="font-mono-num divide-y divide-slate-100">
              {report.coordination.length === 0 ? (
                <tr><td colSpan={6} className="p-2 text-center text-slate-400">Load a multi-signal corridor preset to evaluate coordination.</td></tr>
              ) : (
                report.coordination.map((r, i) => (
                  <tr key={i}>
                    <td className="px-1.5 py-1 font-sans font-medium">{r.corridorName}</td>
                    <td className="px-1 py-1 text-right">{r.travelTimeSec}s</td>
                    <td className="px-1 py-1 text-right">{r.actualOffsetSec}s</td>
                    <td className="px-1 py-1 text-right">{r.idealOffsetSec}s</td>
                    <td className="px-1 py-1 text-right">{r.progressionFactor}</td>
                    <td className="px-1.5 py-1 text-center font-semibold">{r.quality}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
