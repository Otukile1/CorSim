import JSZip from 'jszip';
import { TrafficNetwork, VehicleState } from '../types/traffic';
import { buildRoadGeometryMap, getIslandPolygonPoints, sampleRoadAt } from './geometry';
import { metersToLatLng } from './mapTiles';
import { getPropContourLocal, getPropDimensions, isBuildingType } from './propShapes';
import { getRoadElevationAt } from './world';

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Converts #RRGGBB + opacity (0..1) into KML AABBGGRR format */
function hexToKmlColor(hex: string, alpha = 1): string {
  const clean = hex.replace('#', '');
  const r = clean.slice(0, 2) || 'ff';
  const g = clean.slice(2, 4) || 'ff';
  const b = clean.slice(4, 6) || 'ff';
  const a = Math.round(Math.max(0, Math.min(1, alpha)) * 255)
    .toString(16)
    .padStart(2, '0');
  return `${a}${b}${g}${r}`.toLowerCase();
}

export function generateNetworkKML(
  network: TrafficNetwork,
  mode: '2d' | '3d',
  vehicles: VehicleState[] = [],
): string {
  const originLat = network.mapBackground?.originLat ?? -24.6541;
  const originLng = network.mapBackground?.originLng ?? 25.9087;
  const laneScale = network.mapBackground?.laneScaleFactor ?? 1;
  const is3D = mode === '3d';
  const altMode = is3D ? 'relativeToGround' : 'clampToGround';
  const geoms = buildRoadGeometryMap(network);

  // Convert local simulation meters directly to WGS84 coordinates (aligned with Web Mercator map tiles)
  const toCoord = (x: number, z: number, elev = 0) => {
    const ll = metersToLatLng(x, z, originLat, originLng);
    return is3D
      ? `${ll.lng.toFixed(7)},${ll.lat.toFixed(7)},${elev.toFixed(2)}`
      : `${ll.lng.toFixed(7)},${ll.lat.toFixed(7)},0`;
  };

  // Compute bounding box so Google Earth opens focused straight onto the site
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  const expand = (x: number, z: number) => {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  };
  for (const n of network.nodes) expand(n.x, n.z);
  for (const isl of network.islands) expand(isl.x, isl.z);
  for (const p of network.envProps || []) expand(p.x, p.z);
  for (const a of network.assets || []) expand(a.x, a.z);
  for (const rv of network.rivers || []) {
    for (const pt of rv.points) expand(pt.x, pt.z);
  }
  const hasBounds = Number.isFinite(minX);
  const cx = hasBounds ? (minX + maxX) * 0.5 : 0;
  const cz = hasBounds ? (minZ + maxZ) * 0.5 : 0;
  const spanM = hasBounds ? Math.max(80, maxX - minX, maxZ - minZ) : 200;
  const centerLL = metersToLatLng(cx, cz, originLat, originLng);

  const roadColorByTex = (tex?: string) => {
    if (tex === 'concrete') return '#9ca3af';
    if (tex === 'brick') return '#9c6854';
    if (tex === 'gravel') return '#a69d8a';
    return '#374151';
  };

  const parts: string[] = [];
  parts.push(`<?xml version="1.0" encoding="UTF-8"?>`);
  parts.push(`<kml xmlns="http://www.opengis.net/kml/2.2">`);
  parts.push(`<Document>`);
  parts.push(`  <name>${escapeXml(network.name)} (${mode.toUpperCase()})</name>`);
  parts.push(
    `  <description>Exported from CorSim (${network.standard ?? 'SADC'} standard, ${network.handedness}) — Origin ${originLat.toFixed(6)}, ${originLng.toFixed(6)}</description>`,
  );
  parts.push(`  <LookAt>`);
  parts.push(`    <longitude>${centerLL.lng.toFixed(7)}</longitude>`);
  parts.push(`    <latitude>${centerLL.lat.toFixed(7)}</latitude>`);
  parts.push(`    <altitude>0</altitude>`);
  parts.push(`    <heading>0</heading>`);
  parts.push(`    <tilt>${is3D ? '52' : '0'}</tilt>`);
  parts.push(`    <range>${Math.round(spanM * (is3D ? 1.65 : 1.9))}</range>`);
  parts.push(`    <altitudeMode>relativeToGround</altitudeMode>`);
  parts.push(`  </LookAt>`);
  parts.push(`  <ExtendedData>`);
  parts.push(`    <Data name="originLat"><value>${originLat.toFixed(7)}</value></Data>`);
  parts.push(`    <Data name="originLng"><value>${originLng.toFixed(7)}</value></Data>`);
  parts.push(`    <Data name="laneScaleFactor"><value>${laneScale}</value></Data>`);
  parts.push(`    <Data name="standard"><value>${escapeXml(network.standard ?? 'SADC')}</value></Data>`);
  parts.push(`    <Data name="handedness"><value>${escapeXml(network.handedness)}</value></Data>`);
  parts.push(`  </ExtendedData>`);

  // Roads folder
  parts.push(`  <Folder><name>Roads</name>`);
  for (const g of geoms.values()) {
    const r = g.road;
    const hwRight = g.rightHalfWidth;
    const hwLeft = g.leftHalfWidth;
    const steps = Math.max(8, Math.ceil(g.length / 6));
    const rightPts: string[] = [];
    const leftPts: string[] = [];
    const centerPts: string[] = [];
    for (let i = 0; i <= steps; i++) {
      const d = (g.length * i) / steps;
      const p = sampleRoadAt(g, d);
      const rx = -Math.sin(p.heading);
      const rz = Math.cos(p.heading);
      const elev = is3D ? getRoadElevationAt(r, d, g.length) + 0.15 : 0;
      rightPts.push(toCoord(p.x + rx * hwRight, p.z + rz * hwRight, elev));
      leftPts.push(toCoord(p.x - rx * hwLeft, p.z - rz * hwLeft, elev));
      centerPts.push(toCoord(p.x, p.z, elev + 0.05));
    }
    const ring = [...rightPts, ...leftPts.reverse(), rightPts[0]];
    const color = hexToKmlColor(roadColorByTex(r.surfaceTexture), 0.94);

    parts.push(`    <Placemark>`);
    parts.push(`      <name>${escapeXml(r.name)}</name>`);
    parts.push(
      `      <description>Lanes: ${r.lanesForward}/${r.lanesBackward}, Speed: ${r.speedLimitKmh} km/h, Texture: ${r.surfaceTexture ?? 'tarmac'}, Structure: ${r.structureType ?? 'grade'}</description>`,
    );
    parts.push(
      `      <Style><LineStyle><color>${hexToKmlColor('#facc15', 0.9)}</color><width>1.5</width></LineStyle><PolyStyle><color>${color}</color></PolyStyle></Style>`,
    );
    parts.push(`      <Polygon>`);
    parts.push(`        <extrude>${is3D && (r.structureType === 'bridge' || r.structureType === 'overpass') ? 1 : 0}</extrude>`);
    parts.push(`        <altitudeMode>${altMode}</altitudeMode>`);
    parts.push(`        <outerBoundaryIs><LinearRing><coordinates>${ring.join(' ')}</coordinates></LinearRing></outerBoundaryIs>`);
    parts.push(`      </Polygon>`);
    parts.push(`    </Placemark>`);

    parts.push(`    <Placemark>`);
    parts.push(`      <name>${escapeXml(r.name)} Centerline</name>`);
    parts.push(
      `      <Style><LineStyle><color>${hexToKmlColor('#facc15', 1)}</color><width>2</width></LineStyle></Style>`,
    );
    parts.push(`      <LineString><altitudeMode>${altMode}</altitudeMode><coordinates>${centerPts.join(' ')}</coordinates></LineString>`);
    parts.push(`    </Placemark>`);
  }
  parts.push(`  </Folder>`);

  // Intersections folder
  parts.push(`  <Folder><name>Intersections</name>`);
  for (const n of network.nodes) {
    parts.push(`    <Placemark>`);
    parts.push(`      <name>${escapeXml(n.name)}</name>`);
    parts.push(`<description>Control: ${n.controlType}, Corner Radius: ${n.cornerRadius}m</description>`);
    parts.push(`<Point><altitudeMode>${altMode}</altitudeMode><coordinates>${toCoord(n.x, n.z, is3D ? 1.5 : 0)}</coordinates></Point>`);
    parts.push(`    </Placemark>`);
  }
  parts.push(`  </Folder>`);

  // Islands folder
  if (network.islands.length > 0) {
    parts.push(`  <Folder><name>Islands</name>`);
    for (const isl of network.islands) {
      const c = Math.cos(isl.rotation);
      const s = Math.sin(isl.rotation);
      const poly = getIslandPolygonPoints(isl);
      const corners = [...poly, poly[0]].map((pt) =>
        toCoord(isl.x + pt.x * c - pt.z * s, isl.z + pt.x * s + pt.z * c, is3D ? 0.4 : 0),
      );
      parts.push(`    <Placemark>`);
      parts.push(`      <name>${escapeXml(isl.name)}</name>`);
      parts.push(
        `      <Style><PolyStyle><color>${hexToKmlColor(isl.surface === 'landscaped' ? '#bdd4ae' : '#cbd5e1', 0.95)}</color></PolyStyle></Style>`,
      );
      parts.push(`      <Polygon><extrude>${is3D ? 1 : 0}</extrude><altitudeMode>${altMode}</altitudeMode><outerBoundaryIs><LinearRing><coordinates>${corners.join(' ')}</coordinates></LinearRing></outerBoundaryIs></Polygon>`);
      parts.push(`    </Placemark>`);
    }
    parts.push(`  </Folder>`);
  }

  // Rivers folder
  if ((network.rivers || []).length > 0) {
    parts.push(`  <Folder><name>Rivers</name>`);
    for (const rv of network.rivers || []) {
      const coords = rv.points.map((p) => toCoord(p.x, p.z, 0)).join(' ');
      parts.push(`    <Placemark>`);
      parts.push(`      <name>${escapeXml(rv.name)}</name>`);
      parts.push(`<Style><LineStyle><color>${hexToKmlColor(rv.color || '#38bdf8', 0.85)}</color><width>${Math.max(4, rv.width * 0.6).toFixed(1)}</width></LineStyle></Style>`);
      parts.push(`<LineString><altitudeMode>clampToGround</altitudeMode><coordinates>${coords}</coordinates></LineString>`);
      parts.push(`    </Placemark>`);
    }
    parts.push(`  </Folder>`);
  }

  // Buildings & Landscaping folder
  if ((network.envProps || []).length > 0) {
    parts.push(`  <Folder><name>Buildings and Landscaping</name>`);
    for (const p of network.envProps || []) {
      if (isBuildingType(p.type)) {
        const dims = getPropDimensions(p);
        const bh = dims.height;
        const c = Math.cos(p.rotation);
        const s = Math.sin(p.rotation);
        const contour = getPropContourLocal(p);
        const corners = [...contour, contour[0]].map((pt) =>
          toCoord(p.x + pt.x * c - pt.z * s, p.z + pt.x * s + pt.z * c, is3D ? bh : 0),
        );
        parts.push(`    <Placemark>`);
        parts.push(`      <name>${escapeXml(p.type.replace(/_/g, ' '))}</name>`);
        parts.push(`<Style><PolyStyle><color>${hexToKmlColor(p.color || '#cbd5e1', 0.96)}</color></PolyStyle></Style>`);
        parts.push(`<Polygon><extrude>${is3D ? 1 : 0}</extrude><altitudeMode>${altMode}</altitudeMode><outerBoundaryIs><LinearRing><coordinates>${corners.join(' ')}</coordinates></LinearRing></outerBoundaryIs></Polygon>`);
        parts.push(`    </Placemark>`);
      } else {
        const h = p.type.startsWith('tree_') ? 7 * p.scale : 1.5;
        parts.push(`    <Placemark>`);
        parts.push(`      <name>${escapeXml(p.type.replace(/_/g, ' '))}</name>`);
        parts.push(`<Point><altitudeMode>${altMode}</altitudeMode><coordinates>${toCoord(p.x, p.z, is3D ? h : 0)}</coordinates></Point>`);
        parts.push(`    </Placemark>`);
      }
    }
    parts.push(`  </Folder>`);
  }

  // Street Furniture / Signals / Bus Stops / Parking
  if ((network.assets || []).length > 0) {
    parts.push(`  <Folder><name>Street Assets</name>`);
    for (const a of network.assets || []) {
      const h = a.height ?? (a.type.startsWith('light_') ? 7 : a.type === 'signal_mast' ? 6.6 : 2.2);
      parts.push(`    <Placemark>`);
      parts.push(`      <name>${escapeXml(a.type.replace(/_/g, ' '))}</name>`);
      parts.push(`<Point><altitudeMode>${altMode}</altitudeMode><coordinates>${toCoord(a.x, a.z, is3D ? h : 0)}</coordinates></Point>`);
      parts.push(`    </Placemark>`);
    }
    parts.push(`  </Folder>`);
  }

  // Snapshot Vehicles (3D extruded footprints or 2D pins)
  if (vehicles.length > 0) {
    parts.push(`  <Folder><name>Vehicles Snapshot</name>`);
    for (const v of vehicles) {
      parts.push(`    <Placemark>`);
      parts.push(`      <name>${escapeXml(`${v.classId} #${v.id}`)}</name>`);
      parts.push(`<description>Speed: ${(v.speed * 3.6).toFixed(1)} km/h</description>`);
      parts.push(`<Point><altitudeMode>${altMode}</altitudeMode><coordinates>${toCoord(v.x, v.z, is3D ? v.height * 0.5 : 0)}</coordinates></Point>`);
      parts.push(`    </Placemark>`);
    }
    parts.push(`  </Folder>`);
  }

  parts.push(`</Document>`);
  parts.push(`</kml>`);
  return parts.join('\n');
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function downloadKML(
  network: TrafficNetwork,
  mode: '2d' | '3d',
  vehicles: VehicleState[] = [],
) {
  const kml = generateNetworkKML(network, mode, vehicles);
  const slug = network.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  triggerDownload(
    new Blob([kml], { type: 'application/vnd.google-earth.kml+xml' }),
    `${slug}-${mode}.kml`,
  );
}

export async function downloadKMZ(
  network: TrafficNetwork,
  mode: '2d' | '3d',
  vehicles: VehicleState[] = [],
) {
  const kml = generateNetworkKML(network, mode, vehicles);
  const zip = new JSZip();
  zip.file('doc.kml', kml);
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  const slug = network.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  triggerDownload(blob, `${slug}-${mode}.kmz`);
}
