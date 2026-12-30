import * as THREE from 'three';
import { RoadStandard, RoadSurfaceTexture } from '../types/traffic';

/**
 * Generates seamless procedural textures for tarmac, concrete, brick paving, and gravel.
 * Used both in 2D canvas (CanvasPattern) and 3D Three.js (CanvasTexture).
 */

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export function createRoadSurfaceCanvas(
  texture: RoadSurfaceTexture,
  nightTint = false,
  size = 128,
): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const rnd = seededRand(
    texture === 'tarmac' ? 101 : texture === 'concrete' ? 202 : texture === 'brick' ? 303 : 404,
  );

  if (texture === 'tarmac') {
    ctx.fillStyle = nightTint ? '#1f2937' : '#3a414c';
    ctx.fillRect(0, 0, size, size);
    // Aggregate grain
    for (let i = 0; i < 1600; i++) {
      const x = Math.floor(rnd() * size);
      const y = Math.floor(rnd() * size);
      const v = rnd();
      ctx.fillStyle = nightTint
        ? v > 0.5
          ? 'rgba(148,163,184,0.08)'
          : 'rgba(2,6,23,0.18)'
        : v > 0.5
          ? 'rgba(255,255,255,0.065)'
          : 'rgba(0,0,0,0.11)';
      ctx.fillRect(x, y, rnd() > 0.7 ? 2 : 1, 1);
    }
    // Faint tire polish bands
    ctx.fillStyle = nightTint ? 'rgba(255,255,255,0.02)' : 'rgba(15,23,42,0.07)';
    ctx.fillRect(0, size * 0.25, size, size * 0.14);
    ctx.fillRect(0, size * 0.62, size, size * 0.14);
  } else if (texture === 'concrete') {
    ctx.fillStyle = nightTint ? '#4b5563' : '#9ca3af';
    ctx.fillRect(0, 0, size, size);
    // Subtle speckle
    for (let i = 0; i < 1100; i++) {
      const x = Math.floor(rnd() * size);
      const y = Math.floor(rnd() * size);
      ctx.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.09)' : 'rgba(15,23,42,0.08)';
      ctx.fillRect(x, y, 2, 1);
    }
    // Expansion joints
    ctx.strokeStyle = nightTint ? 'rgba(15,23,42,0.5)' : 'rgba(55,65,81,0.45)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, size * 0.5);
    ctx.lineTo(size, size * 0.5);
    ctx.moveTo(size * 0.5, 0);
    ctx.lineTo(size * 0.5, size);
    ctx.stroke();
    // Joint bevel highlight
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, size * 0.5 + 1.5);
    ctx.lineTo(size, size * 0.5 + 1.5);
    ctx.stroke();
  } else if (texture === 'brick') {
    ctx.fillStyle = nightTint ? '#3f2e2b' : '#7c6258';
    ctx.fillRect(0, 0, size, size);
    const rows = 8;
    const cols = 4;
    const bh = size / rows;
    const bw = size / cols;
    const brickPalette = nightTint
      ? ['#573b36', '#4c3532', '#63433d', '#493937']
      : ['#a46d58', '#92604d', '#b07b65', '#8b5e50'];
    for (let r = 0; r < rows; r++) {
      const shift = (r % 2) * (bw * 0.5);
      for (let col = -1; col <= cols; col++) {
        const bx = col * bw + shift;
        const by = r * bh;
        ctx.fillStyle = brickPalette[Math.floor(rnd() * brickPalette.length)];
        ctx.fillRect(bx + 1, by + 1, bw - 2, bh - 2);
        // Subtle bevel
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        ctx.fillRect(bx + 1, by + 1, bw - 2, 2);
      }
    }
  } else {
    // gravel
    ctx.fillStyle = nightTint ? '#4b453c' : '#a89f8d';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 1800; i++) {
      const x = Math.floor(rnd() * size);
      const y = Math.floor(rnd() * size);
      const r = 1 + rnd() * 2.2;
      const v = rnd();
      ctx.fillStyle = nightTint
        ? v > 0.6
          ? '#6b6357'
          : v > 0.3
            ? '#3c372f'
            : '#595146'
        : v > 0.68
          ? '#d6cfc0'
          : v > 0.34
            ? '#827866'
            : '#9a907d';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  return c;
}

const pattern2DCache = new Map<string, CanvasPattern | null>();
export function getRoadPattern2D(
  ctx: CanvasRenderingContext2D,
  texture: RoadSurfaceTexture,
  nightTint = false,
): CanvasPattern | null {
  const key = `${texture}_${nightTint ? 'n' : 'd'}`;
  if (pattern2DCache.has(key)) return pattern2DCache.get(key) || null;
  const c = createRoadSurfaceCanvas(texture, nightTint, 96);
  const pat = ctx.createPattern(c, 'repeat');
  pattern2DCache.set(key, pat);
  return pat;
}

const threeTexCache = new Map<string, THREE.CanvasTexture>();
export function getRoadTexture3D(
  texture: RoadSurfaceTexture,
  nightTint = false,
): THREE.CanvasTexture {
  const key = `${texture}_${nightTint ? 'n' : 'd'}`;
  const existing = threeTexCache.get(key);
  if (existing) return existing;
  const c = createRoadSurfaceCanvas(texture, nightTint, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.repeat.set(2, 6);
  tex.needsUpdate = true;
  threeTexCache.set(key, tex);
  return tex;
}

export function getRoadBaseColorHex(texture: RoadSurfaceTexture, nightTint = false): string {
  switch (texture) {
    case 'concrete':
      return nightTint ? '#4b5563' : '#a1a8b3';
    case 'brick':
      return nightTint ? '#543b36' : '#9c6854';
    case 'gravel':
      return nightTint ? '#4f483e' : '#a69d8a';
    default:
      return nightTint ? '#1f2937' : '#3d4551';
  }
}

/**
 * Generates SADC (Southern African Development Community) & MUTCD signage textures for 3D poles.
 */
const signTexCache = new Map<string, THREE.CanvasTexture>();
export function getSignTexture3D(
  kind: 'stop' | 'yield' | 'speed' | 'warning' | 'bus_stop' | 'hospital' | 'school' | 'ped_crossing',
  standard: RoadStandard = 'SADC',
  speedVal = 60,
): THREE.CanvasTexture {
  const key = `${kind}_${standard}_${speedVal}`;
  const cached = signTexCache.get(key);
  if (cached) return cached;

  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  if (kind === 'stop') {
    // Octagonal red STOP sign (SADC R1 / MUTCD R1-1)
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 + Math.PI / 8;
      const x = size / 2 + Math.cos(a) * 58;
      const y = size / 2 + Math.sin(a) * 58;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = '#dc2626';
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 31px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('STOP', size / 2, size / 2 + 2);
  } else if (kind === 'yield') {
    // Inverted red/white triangle (SADC R2)
    ctx.beginPath();
    ctx.moveTo(10, 20);
    ctx.lineTo(size - 10, 20);
    ctx.lineTo(size / 2, size - 12);
    ctx.closePath();
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 14;
    ctx.strokeStyle = '#dc2626';
    ctx.stroke();
    if (standard === 'MUTCD') {
      ctx.fillStyle = '#dc2626';
      ctx.font = 'bold 18px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('YIELD', size / 2, 52);
    }
  } else if (kind === 'speed') {
    if (standard === 'SADC') {
      // SADC R201: Circular white disc with thick red ring & bold black speed
      ctx.beginPath();
      ctx.arc(size / 2, size / 2, 56, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.lineWidth = 13;
      ctx.strokeStyle = '#dc2626';
      ctx.stroke();
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 48px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(speedVal), size / 2, size / 2 + 3);
    } else {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(18, 10, size - 36, size - 20);
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 6;
      ctx.strokeRect(20, 12, size - 40, size - 24);
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 16px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('SPEED', size / 2, 38);
      ctx.font = 'bold 42px sans-serif';
      ctx.fillText(String(speedVal), size / 2, 86);
    }
  } else if (kind === 'warning') {
    if (standard === 'SADC') {
      // SADC W-series: White equilateral triangle with red border
      ctx.beginPath();
      ctx.moveTo(size / 2, 12);
      ctx.lineTo(size - 10, size - 16);
      ctx.lineTo(10, size - 16);
      ctx.closePath();
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.lineWidth = 13;
      ctx.strokeStyle = '#dc2626';
      ctx.stroke();
      // Signal ahead triad
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(size / 2 - 10, 48, 20, 44);
      ctx.fillStyle = '#dc2626';
      ctx.beginPath(); ctx.arc(size / 2, 57, 5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#facc15';
      ctx.beginPath(); ctx.arc(size / 2, 70, 5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#16a34a';
      ctx.beginPath(); ctx.arc(size / 2, 83, 5, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.save();
      ctx.translate(size / 2, size / 2);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = '#facc15';
      ctx.fillRect(-40, -40, 80, 80);
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 5;
      ctx.strokeRect(-40, -40, 80, 80);
      ctx.restore();
    }
  } else if (kind === 'hospital') {
    // SADC IN-series / Blue hospital sign with white H
    ctx.fillStyle = '#1d4ed8';
    ctx.fillRect(14, 14, size - 28, size - 28);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 6;
    ctx.strokeRect(18, 18, size - 36, size - 36);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 68px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('H', size / 2, size / 2 + 2);
  } else if (kind === 'school') {
    // SADC W308 School / Children warning triangle
    ctx.beginPath();
    ctx.moveTo(size / 2, 12);
    ctx.lineTo(size - 10, size - 16);
    ctx.lineTo(10, size - 16);
    ctx.closePath();
    ctx.fillStyle = '#facc15';
    ctx.fill();
    ctx.lineWidth = 12;
    ctx.strokeStyle = '#dc2626';
    ctx.stroke();
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 18px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('SCHOOL', size / 2, 88);
  } else if (kind === 'ped_crossing') {
    // SADC W306 Pedestrian crossing triangle
    ctx.beginPath();
    ctx.moveTo(size / 2, 12);
    ctx.lineTo(size - 10, size - 16);
    ctx.lineTo(10, size - 16);
    ctx.closePath();
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 12;
    ctx.strokeStyle = '#dc2626';
    ctx.stroke();
    ctx.fillStyle = '#0f172a';
    for (let i = 0; i < 4; i++) {
      ctx.fillRect(36 + i * 16, 86, 10, 12);
    }
    ctx.beginPath();
    ctx.arc(size / 2, 54, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(size / 2 - 4, 62, 8, 20);
  } else {
    // SADC R114 / R304 bus stop sign (blue disc with yellow/white bus glyph)
    ctx.fillStyle = '#1d4ed8';
    ctx.fillRect(18, 12, size - 36, size - 24);
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 5;
    ctx.strokeRect(22, 16, size - 44, size - 32);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(36, 36, size - 72, 42);
    ctx.fillStyle = '#1d4ed8';
    ctx.fillRect(42, 42, size - 84, 18);
    ctx.fillStyle = '#facc15';
    ctx.font = 'bold 18px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('BUS', size / 2, 102);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  signTexCache.set(key, tex);
  return tex;
}

/**
 * Returns SADC vs MUTCD lane/edge line palette.
 * SADC uses yellow for edge/no-overtaking/barrier lines and white for lane dividers & stop lines.
 */
export function getStandardLineColors(standard: RoadStandard = 'SADC') {
  if (standard === 'SADC') {
    return {
      edgeLine: '#facc15', // SADC yellow edge / shoulder line
      noOvertakeCenter: '#facc15', // SADC yellow barrier / double center line
      laneDivider: '#f8fafc', // crisp white broken lane divider
      stopLine: '#ffffff',
      busBox: '#facc15', // SADC yellow bus stop bay
      parkingLine: '#f8fafc', // white parking stall (yellow for loading/no-parking)
      kerbAlert: '#facc15',
      crosswalk: '#f8fafc',
    };
  }
  return {
    edgeLine: '#f8fafc',
    noOvertakeCenter: '#facc15',
    laneDivider: '#f8fafc',
    stopLine: '#ffffff',
    busBox: '#facc15',
    parkingLine: '#f8fafc',
    kerbAlert: '#dc2626',
    crosswalk: '#f8fafc',
  };
}
