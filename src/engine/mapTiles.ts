import { MapBackgroundConfig, MapLayerType } from '../types/traffic';

/**
 * Web Mercator XYZ tile projection and caching for background map layers.
 * Supports OpenStreetMap, Esri Satellite Imagery, Carto Light/Dark, OpenTopoMap,
 * and custom user-supplied XYZ tile URLs (e.g. Bing/Mapbox/licensed aerial servers).
 */

const TILE_SIZE = 256;
const EARTH_RADIUS = 6378137;

export function getTileUrl(
  provider: MapLayerType,
  z: number,
  x: number,
  y: number,
  customUrl?: string,
): string | null {
  switch (provider) {
    case 'osm':
      return `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
    case 'satellite':
      return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;
    case 'google_satellite':
      return `https://mt1.google.com/vt/lyrs=s&x=${x}&y=${y}&z=${z}`;
    case 'google_traffic':
      return `https://mt1.google.com/vt/lyrs=m,traffic&x=${x}&y=${y}&z=${z}`;
    case 'google_roadmap':
      return `https://mt1.google.com/vt/lyrs=m&x=${x}&y=${y}&z=${z}`;
    case 'google_hybrid':
      return `https://mt1.google.com/vt/lyrs=y&x=${x}&y=${y}&z=${z}`;
    case 'light':
      return `https://a.basemaps.cartocdn.com/light_all/${z}/${x}/${y}.png`;
    case 'dark':
      return `https://a.basemaps.cartocdn.com/dark_all/${z}/${x}/${y}.png`;
    case 'topo':
      return `https://a.tile.opentopomap.org/${z}/${x}/${y}.png`;
    case 'custom': {
      if (!customUrl) return null;
      return customUrl
        .replace('{z}', String(z))
        .replace('{x}', String(x))
        .replace('{y}', String(y));
    }
    default:
      return null;
  }
}

function latToMercatorY(latDeg: number): number {
  const clamped = Math.max(-85.05112878, Math.min(85.05112878, latDeg));
  return Math.log(Math.tan(Math.PI / 4 + (clamped * Math.PI) / 360)) * EARTH_RADIUS;
}

export function latLngToMeters(
  lat: number,
  lng: number,
  originLat: number,
  originLng: number,
): { x: number; z: number } {
  const cosLat = Math.cos((originLat * Math.PI) / 180) || 1;
  const x = ((lng - originLng) * Math.PI * EARTH_RADIUS * cosLat) / 180;
  // +Z in simulation is south, while Web Mercator +Y is north; multiply by cosLat to match local ground meters
  const z = -(latToMercatorY(lat) - latToMercatorY(originLat)) * cosLat;
  return { x, z };
}

export function metersToLatLng(
  x: number,
  z: number,
  originLat: number,
  originLng: number,
): { lat: number; lng: number } {
  const cosLat = Math.cos((originLat * Math.PI) / 180) || 1;
  const lng = originLng + (x * 180) / (Math.PI * EARTH_RADIUS * cosLat);
  const my = latToMercatorY(originLat) - z / cosLat;
  const lat = ((2 * Math.atan(Math.exp(my / EARTH_RADIUS)) - Math.PI / 2) * 180) / Math.PI;
  return { lat, lng };
}

function latLngToTileFloat(lat: number, lng: number, zoom: number): { tx: number; ty: number } {
  const n = Math.pow(2, zoom);
  const tx = ((lng + 180) / 360) * n;
  const rad = (lat * Math.PI) / 180;
  const ty = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n;
  return { tx, ty };
}

function tileToLatLng(tx: number, ty: number, zoom: number): { lat: number; lng: number } {
  const n = Math.pow(2, zoom);
  const lng = (tx / n) * 360 - 180;
  const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * ty) / n)));
  const lat = (latRad * 180) / Math.PI;
  return { lat, lng };
}

interface TileCacheEntry {
  img: HTMLImageElement;
  loaded: boolean;
  failed: boolean;
  lastUsed: number;
}

const tileCache = new Map<string, TileCacheEntry>();
const uploadedImgCache = new Map<string, HTMLImageElement>();

function getOrFetchTile(url: string): TileCacheEntry {
  const existing = tileCache.get(url);
  if (existing) {
    existing.lastUsed = Date.now();
    return existing;
  }
  // Evict oldest if cache gets large
  if (tileCache.size > 160) {
    let oldestKey = '';
    let oldestTime = Infinity;
    for (const [k, v] of tileCache.entries()) {
      if (v.lastUsed < oldestTime) {
        oldestTime = v.lastUsed;
        oldestKey = k;
      }
    }
    if (oldestKey) tileCache.delete(oldestKey);
  }
  const img = new Image();
  img.crossOrigin = 'anonymous';
  const entry: TileCacheEntry = { img, loaded: false, failed: false, lastUsed: Date.now() };
  img.onload = () => {
    entry.loaded = true;
  };
  img.onerror = () => {
    entry.failed = true;
  };
  img.src = url;
  tileCache.set(url, entry);
  return entry;
}

/**
 * Draws the configured background map tiles (or uploaded image) underneath the 2D CAD canvas.
 */
export function drawMapBackground2D(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  camX: number,
  camZ: number,
  camZoom: number, // pixels per world meter
  cfg: MapBackgroundConfig | undefined,
): void {
  if (!cfg || cfg.provider === 'none') return;

  ctx.save();
  ctx.globalAlpha = Math.max(0.05, Math.min(1, cfg.opacity ?? 0.65));

  // Uploaded georeferenced raster image overrides tiles if provided
  if (cfg.imageDataUrl) {
    let img = uploadedImgCache.get(cfg.imageDataUrl);
    if (!img) {
      img = new Image();
      img.src = cfg.imageDataUrl;
      uploadedImgCache.set(cfg.imageDataUrl, img);
    }
    if (img.complete && img.naturalWidth > 0) {
      const worldW = cfg.imageWidthM ?? 260;
      const worldH =
        cfg.imageHeightM ?? (worldW * img.naturalHeight) / Math.max(1, img.naturalWidth);
      const sx = (-worldW / 2 - camX) * camZoom + w / 2;
      const sy = (-worldH / 2 - camZ) * camZoom + h / 2;
      ctx.drawImage(img, sx, sy, worldW * camZoom, worldH * camZoom);
    }
    ctx.restore();
    return;
  }

  // Choose zoom level matching current pixels-per-meter
  const cosLat = Math.cos((cfg.originLat * Math.PI) / 180) || 1;
  const targetMpp = 1 / Math.max(0.2, camZoom); // meters per pixel
  const rawZoom = Math.log2((156543.03392 * cosLat) / targetMpp);
  const z = Math.max(12, Math.min(19, Math.round(rawZoom)));
  const maxTile = Math.pow(2, z) - 1;

  const worldMinX = camX - w / (2 * camZoom);
  const worldMaxX = camX + w / (2 * camZoom);
  const worldMinZ = camZ - h / (2 * camZoom);
  const worldMaxZ = camZ + h / (2 * camZoom);

  const tl = metersToLatLng(worldMinX, worldMinZ, cfg.originLat, cfg.originLng);
  const br = metersToLatLng(worldMaxX, worldMaxZ, cfg.originLat, cfg.originLng);

  const t0 = latLngToTileFloat(tl.lat, tl.lng, z);
  const t1 = latLngToTileFloat(br.lat, br.lng, z);

  const minTX = Math.max(0, Math.floor(Math.min(t0.tx, t1.tx)));
  const maxTX = Math.min(maxTile, Math.floor(Math.max(t0.tx, t1.tx)));
  const minTY = Math.max(0, Math.floor(Math.min(t0.ty, t1.ty)));
  const maxTY = Math.min(maxTile, Math.floor(Math.max(t0.ty, t1.ty)));

  // Cap tile draws per frame for performance
  let drawn = 0;
  for (let tx = minTX; tx <= maxTX && drawn < 49; tx++) {
    for (let ty = minTY; ty <= maxTY && drawn < 49; ty++) {
      drawn++;
      const url = getTileUrl(cfg.provider, z, tx, ty, cfg.customUrl);
      if (!url) continue;
      const entry = getOrFetchTile(url);
      if (!entry.loaded || entry.failed) continue;
      const cornerNW = tileToLatLng(tx, ty, z);
      const cornerSE = tileToLatLng(tx + 1, ty + 1, z);
      const mNW = latLngToMeters(cornerNW.lat, cornerNW.lng, cfg.originLat, cfg.originLng);
      const mSE = latLngToMeters(cornerSE.lat, cornerSE.lng, cfg.originLat, cfg.originLng);
      const sx = (mNW.x - camX) * camZoom + w / 2;
      const sy = (mNW.z - camZ) * camZoom + h / 2;
      const sw = (mSE.x - mNW.x) * camZoom + 0.6;
      const sh = (mSE.z - mNW.z) * camZoom + 0.6;
      ctx.drawImage(entry.img, sx, sy, sw, sh);
    }
  }

  ctx.restore();
}

/**
 * Generates an offscreen canvas stitching a 3x3 grid of map tiles around the origin
 * for use as a 3D ground plane texture.
 */
export async function buildMapGroundCanvas3D(
  cfg: MapBackgroundConfig,
  spanMeters = 320,
  centerX = 0,
  centerZ = 0,
): Promise<HTMLCanvasElement | null> {
  if (cfg.provider === 'none') return null;

  if (cfg.imageDataUrl) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas');
        c.width = 1024;
        c.height = 1024;
        const ctx = c.getContext('2d')!;
        ctx.drawImage(img, 0, 0, 1024, 1024);
        resolve(c);
      };
      img.onerror = () => resolve(null);
      img.src = cfg.imageDataUrl!;
    });
  }

  const cosLat = Math.cos((cfg.originLat * Math.PI) / 180) || 1;
  const targetMpp = spanMeters / 1024;
  const rawZoom = Math.log2((156543.03392 * cosLat) / Math.max(0.15, targetMpp));
  const z = Math.max(13, Math.min(19, Math.round(rawZoom)));
  const maxTile = Math.pow(2, z) - 1;
  const minX = centerX - spanMeters / 2;
  const minZ = centerZ - spanMeters / 2;
  const tl = metersToLatLng(minX, minZ, cfg.originLat, cfg.originLng);
  const br = metersToLatLng(centerX + spanMeters / 2, centerZ + spanMeters / 2, cfg.originLat, cfg.originLng);
  const t0 = latLngToTileFloat(tl.lat, tl.lng, z);
  const t1 = latLngToTileFloat(br.lat, br.lng, z);
  const minTX = Math.max(0, Math.floor(Math.min(t0.tx, t1.tx)));
  const maxTX = Math.min(maxTile, Math.floor(Math.max(t0.tx, t1.tx)));
  const minTY = Math.max(0, Math.floor(Math.min(t0.ty, t1.ty)));
  const maxTY = Math.min(maxTile, Math.floor(Math.max(t0.ty, t1.ty)));

  const outSize = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = outSize;
  canvas.height = outSize;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#d1d5db';
  ctx.fillRect(0, 0, outSize, outSize);

  const jobs: Promise<void>[] = [];
  let count = 0;
  for (let tx = minTX; tx <= maxTX && count < 49; tx++) {
    for (let ty = minTY; ty <= maxTY && count < 49; ty++) {
      count++;
      const url = getTileUrl(cfg.provider, z, tx, ty, cfg.customUrl);
      if (!url) continue;
      jobs.push(
        new Promise((resolve) => {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          img.onload = () => {
            const cNW = tileToLatLng(tx, ty, z);
            const cSE = tileToLatLng(tx + 1, ty + 1, z);
            const mNW = latLngToMeters(cNW.lat, cNW.lng, cfg.originLat, cfg.originLng);
            const mSE = latLngToMeters(cSE.lat, cSE.lng, cfg.originLat, cfg.originLng);
            const px = ((mNW.x - minX) / spanMeters) * outSize;
            const py = ((mNW.z - minZ) / spanMeters) * outSize;
            const pw = ((mSE.x - mNW.x) / spanMeters) * outSize + 1;
            const ph = ((mSE.z - mNW.z) / spanMeters) * outSize + 1;
            ctx.drawImage(img, px, py, pw, ph);
            resolve();
          };
          img.onerror = () => resolve();
          img.src = url;
        }),
      );
    }
  }
  await Promise.all(jobs);
  return canvas;
}

export const MAP_PROVIDER_LABELS: { id: MapLayerType; label: string }[] = [
  { id: 'none', label: 'None (CAD)' },
  { id: 'google_satellite', label: 'Google Satellite' },
  { id: 'google_traffic', label: 'Google Traffic' },
  { id: 'google_hybrid', label: 'Google Hybrid' },
  { id: 'google_roadmap', label: 'Google Maps' },
  { id: 'satellite', label: 'Esri Satellite' },
  { id: 'osm', label: 'OpenStreetMap' },
  { id: 'light', label: 'Light Basemap' },
  { id: 'dark', label: 'Dark Basemap' },
  { id: 'topo', label: 'Topographic' },
  { id: 'custom', label: 'Custom XYZ URL' },
];
export { TILE_SIZE };
