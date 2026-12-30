import { EnvProp, EnvPropType, PropShape } from '../types/traffic';

export interface BuildingMeta {
  label: string;
  width: number;
  depth: number;
  height: number;
  color: string;
  roofColor: string;
  defaultShape: PropShape;
  category: 'residential' | 'industrial' | 'commercial' | 'civic' | 'generic';
}

export const BUILDING_META: Partial<Record<EnvPropType, BuildingMeta>> = {
  building_low: {
    label: 'Low Building',
    width: 16,
    depth: 12,
    height: 7.5,
    color: '#e2e8f0',
    roofColor: '#94a3b8',
    defaultShape: 'rect',
    category: 'generic',
  },
  building_mid: {
    label: 'Mid Building',
    width: 18,
    depth: 14,
    height: 16,
    color: '#cbd5e1',
    roofColor: '#64748b',
    defaultShape: 'rect',
    category: 'generic',
  },
  building_tower: {
    label: 'Tower',
    width: 18,
    depth: 18,
    height: 34,
    color: '#94a3b8',
    roofColor: '#475569',
    defaultShape: 'rect',
    category: 'generic',
  },
  house_small: {
    label: 'House (Small)',
    width: 9,
    depth: 8,
    height: 4.5,
    color: '#f5efe6',
    roofColor: '#9a3412',
    defaultShape: 'rect',
    category: 'residential',
  },
  house_med: {
    label: 'House (Medium)',
    width: 13,
    depth: 10,
    height: 6.2,
    color: '#f1ede4',
    roofColor: '#7c2d12',
    defaultShape: 'l_shape',
    category: 'residential',
  },
  house_big: {
    label: 'House (Large)',
    width: 18,
    depth: 14,
    height: 8.5,
    color: '#ece6da',
    roofColor: '#4b5563',
    defaultShape: 'l_shape',
    category: 'residential',
  },
  warehouse_small: {
    label: 'Warehouse (S)',
    width: 22,
    depth: 14,
    height: 7.5,
    color: '#cbd5e1',
    roofColor: '#475569',
    defaultShape: 'rect',
    category: 'industrial',
  },
  warehouse_large: {
    label: 'Warehouse (L)',
    width: 38,
    depth: 22,
    height: 10.5,
    color: '#94a3b8',
    roofColor: '#334155',
    defaultShape: 'rect',
    category: 'industrial',
  },
  shop_small: {
    label: 'Shop (Small)',
    width: 10,
    depth: 9,
    height: 5.0,
    color: '#fef3c7',
    roofColor: '#0f766e',
    defaultShape: 'rect',
    category: 'commercial',
  },
  shop_large: {
    label: 'Shop / Store (L)',
    width: 18,
    depth: 14,
    height: 6.5,
    color: '#e0f2fe',
    roofColor: '#1d4ed8',
    defaultShape: 'rect',
    category: 'commercial',
  },
  supermarket: {
    label: 'Supermarket',
    width: 34,
    depth: 24,
    height: 8.0,
    color: '#f1f5f9',
    roofColor: '#059669',
    defaultShape: 'rect',
    category: 'commercial',
  },
  school: {
    label: 'School',
    width: 32,
    depth: 18,
    height: 9.0,
    color: '#fde68a',
    roofColor: '#b45309',
    defaultShape: 'l_shape',
    category: 'civic',
  },
  hospital: {
    label: 'Hospital',
    width: 36,
    depth: 22,
    height: 18.0,
    color: '#f8fafc',
    roofColor: '#dc2626',
    defaultShape: 'l_shape',
    category: 'civic',
  },
  clinic: {
    label: 'Clinic',
    width: 18,
    depth: 13,
    height: 6.0,
    color: '#f0fdf4',
    roofColor: '#16a34a',
    defaultShape: 'rect',
    category: 'civic',
  },
  filling_station: {
    label: 'Filling Station',
    width: 24,
    depth: 16,
    height: 5.8,
    color: '#e2e8f0',
    roofColor: '#ea580c',
    defaultShape: 'rect',
    category: 'commercial',
  },
};

export function isBuildingType(type: EnvPropType): boolean {
  return type in BUILDING_META;
}

export function isResizablePropType(type: EnvPropType): boolean {
  return isBuildingType(type) || type === 'grass_patch' || type === 'billboard';
}

export function getPropDimensions(p: EnvProp): { width: number; depth: number; height: number } {
  const sc = p.scale || 1;
  const meta = BUILDING_META[p.type];
  if (meta) {
    return {
      width: (p.width ?? meta.width) * sc,
      depth: (p.depth ?? meta.depth) * sc,
      height: (p.height ?? meta.height) * sc,
    };
  }
  if (p.type === 'grass_patch') {
    return {
      width: (p.width ?? 28) * sc,
      depth: (p.depth ?? 22) * sc,
      height: 0.25,
    };
  }
  if (p.type === 'billboard') {
    return {
      width: (p.width ?? 9) * sc,
      depth: (p.depth ?? 2.0) * sc,
      height: (p.height ?? 6.8) * sc,
    };
  }
  return { width: 5 * sc, depth: 5 * sc, height: 6 * sc };
}

export function getDefaultPolygonPoints(width: number, depth: number): { x: number; z: number }[] {
  const hw = width * 0.5;
  const hd = depth * 0.5;
  return [
    { x: -hw, z: -hd },
    { x: hw * 0.65, z: -hd },
    { x: hw, z: -hd * 0.25 },
    { x: hw * 0.85, z: hd },
    { x: -hw * 0.75, z: hd },
    { x: -hw, z: hd * 0.15 },
  ];
}

/**
 * Returns local-space contour vertices (clockwise in X-Z plane) for grass patches, buildings, etc.
 */
export function getPropContourLocal(
  p: EnvProp,
  pad = 0,
): { x: number; z: number }[] {
  const dims = getPropDimensions(p);
  const w = dims.width + pad * 2;
  const d = dims.depth + pad * 2;
  const hw = w * 0.5;
  const hd = d * 0.5;
  const shape: PropShape = p.shape ?? (p.type === 'grass_patch' ? 'oval' : BUILDING_META[p.type]?.defaultShape ?? 'rect');

  if (shape === 'polygon' && p.points && p.points.length >= 3) {
    const sc = p.scale || 1;
    if (pad === 0) {
      return p.points.map((pt) => ({ x: pt.x * sc, z: pt.z * sc }));
    }
    // Expand vertices outward from centroid by `pad`
    let cx = 0;
    let cz = 0;
    for (const pt of p.points) {
      cx += pt.x * sc;
      cz += pt.z * sc;
    }
    cx /= p.points.length;
    cz /= p.points.length;
    return p.points.map((pt) => {
      const lx = pt.x * sc;
      const lz = pt.z * sc;
      const vx = lx - cx;
      const vz = lz - cz;
      const len = Math.hypot(vx, vz) || 1;
      return { x: lx + (vx / len) * pad, z: lz + (vz / len) * pad };
    });
  }

  if (shape === 'oval') {
    const segs = 20;
    const pts: { x: number; z: number }[] = [];
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      pts.push({ x: Math.cos(a) * hw, z: Math.sin(a) * hd });
    }
    return pts;
  }

  if (shape === 'rounded') {
    const r = Math.min(hw, hd) * 0.34;
    const corners = [
      { cx: hw - r, cz: -hd + r, a0: -Math.PI / 2, a1: 0 },
      { cx: hw - r, cz: hd - r, a0: 0, a1: Math.PI / 2 },
      { cx: -hw + r, cz: hd - r, a0: Math.PI / 2, a1: Math.PI },
      { cx: -hw + r, cz: -hd + r, a0: Math.PI, a1: Math.PI * 1.5 },
    ];
    const pts: { x: number; z: number }[] = [];
    for (const c of corners) {
      for (let i = 0; i <= 4; i++) {
        const a = c.a0 + ((c.a1 - c.a0) * i) / 4;
        pts.push({ x: c.cx + Math.cos(a) * r, z: c.cz + Math.sin(a) * r });
      }
    }
    return pts;
  }

  if (shape === 'l_shape') {
    // Classic L-footprint in local space
    const notchX = hw * 0.1;
    const notchZ = -hd * 0.05;
    return [
      { x: -hw, z: -hd },
      { x: notchX, z: -hd },
      { x: notchX, z: notchZ },
      { x: hw, z: notchZ },
      { x: hw, z: hd },
      { x: -hw, z: hd },
    ];
  }

  return [
    { x: -hw, z: -hd },
    { x: hw, z: -hd },
    { x: hw, z: hd },
    { x: -hw, z: hd },
  ];
}

/**
 * Returns local-space perimeter fence segments around an EnvProp (with optional gate gap).
 */
export function getPropFenceLoop(p: EnvProp): { x: number; z: number }[] | null {
  if (!p.fence?.enabled) return null;
  const pad = Math.max(0.4, p.fence.offsetM ?? 1.8);
  return getPropContourLocal(p, pad);
}
