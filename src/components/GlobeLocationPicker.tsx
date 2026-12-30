import React, { useEffect, useRef, useState } from 'react';
import { Globe, MapPin, Search, X, ZoomIn, ZoomOut, Check } from 'lucide-react';
import { getTileUrl, MAP_PROVIDER_LABELS } from '../engine/mapTiles';
import { MapBackgroundConfig, MapLayerType } from '../types/traffic';

interface GlobeLocationPickerProps {
  open: boolean;
  config: MapBackgroundConfig;
  onClose: () => void;
  onApply: (next: MapBackgroundConfig) => void;
}

const QUICK_LOCATIONS: { label: string; lat: number; lng: number; zoom: number }[] = [
  { label: 'Gaborone', lat: -24.6541, lng: 25.9087, zoom: 16 },
  { label: 'Johannesburg', lat: -26.2041, lng: 28.0473, zoom: 16 },
  { label: 'Cape Town', lat: -33.9249, lng: 18.4241, zoom: 16 },
  { label: 'Francistown', lat: -21.17, lng: 27.5079, zoom: 16 },
  { label: 'Windhoek', lat: -22.5609, lng: 17.0658, zoom: 16 },
  { label: 'Nairobi', lat: -1.2921, lng: 36.8219, zoom: 16 },
  { label: 'London', lat: 51.5072, lng: -0.1276, zoom: 16 },
  { label: 'New York', lat: 40.758, lng: -73.9855, zoom: 16 },
];

function latLngToWorldPx(lat: number, lng: number, zoom: number) {
  const n = Math.pow(2, zoom) * 256;
  const x = ((lng + 180) / 360) * n;
  const rad = Math.max(-85, Math.min(85, lat)) * (Math.PI / 180);
  const y = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n;
  return { x, y };
}

function worldPxToLatLng(x: number, y: number, zoom: number) {
  const n = Math.pow(2, zoom) * 256;
  const lng = ((x / n) * 360 - 180);
  const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n)));
  const lat = (latRad * 180) / Math.PI;
  return {
    lat: Math.max(-85, Math.min(85, lat)),
    lng: ((lng + 540) % 360) - 180,
  };
}

export const GlobeLocationPicker: React.FC<GlobeLocationPickerProps> = ({
  open,
  config,
  onClose,
  onApply,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const dragRef = useRef<{ active: boolean; sx: number; sy: number; lat: number; lng: number; moved: boolean }>({
    active: false, sx: 0, sy: 0, lat: config.originLat, lng: config.originLng, moved: false,
  });

  const [lat, setLat] = useState(config.originLat);
  const [lng, setLng] = useState(config.originLng);
  const [zoom, setZoom] = useState(2); // start zoomed out to globe view!
  const [provider, setProvider] = useState<MapLayerType>(
    config.provider === 'none' ? 'google_satellite' : config.provider,
  );
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchErr, setSearchErr] = useState('');
  const [laneScaleFactor, setLaneScaleFactor] = useState(config.laneScaleFactor ?? 1.0);
  const [, setTick] = useState(0);

  useEffect(() => {
    if (!open) return;
    setLat(config.originLat);
    setLng(config.originLng);
    setProvider(config.provider === 'none' ? 'google_satellite' : config.provider);
    setLaneScaleFactor(config.laneScaleFactor ?? 1.0);
    setZoom(2);
  }, [open, config.originLat, config.originLng, config.provider, config.laneScaleFactor]);

  useEffect(() => {
    if (!open) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = '#0c192c';
    ctx.fillRect(0, 0, w, h);

    const centerPx = latLngToWorldPx(lat, lng, zoom);
    const tileCount = Math.pow(2, zoom);
    const startX = Math.floor((centerPx.x - w / 2) / 256);
    const endX = Math.floor((centerPx.x + w / 2) / 256);
    const startY = Math.max(0, Math.floor((centerPx.y - h / 2) / 256));
    const endY = Math.min(tileCount - 1, Math.floor((centerPx.y + h / 2) / 256));

    for (let tx = startX; tx <= endX; tx++) {
      const wrappedTx = ((tx % tileCount) + tileCount) % tileCount;
      for (let ty = startY; ty <= endY; ty++) {
        const url = getTileUrl(provider, zoom, wrappedTx, ty, config.customUrl);
        if (!url) continue;
        let img = cacheRef.current.get(url);
        if (!img) {
          img = new Image();
          img.crossOrigin = 'anonymous';
          img.onload = () => setTick((t) => t + 1);
          img.src = url;
          cacheRef.current.set(url, img);
        }
        const sx = tx * 256 - centerPx.x + w / 2;
        const sy = ty * 256 - centerPx.y + h / 2;
        if (img.complete && img.naturalWidth > 0) {
          ctx.drawImage(img, sx, sy, 256, 256);
        } else {
          ctx.fillStyle = '#1e293b';
          ctx.fillRect(sx, sy, 255, 255);
        }
      }
    }

    // Center crosshair pin
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(w / 2 - 14, h / 2); ctx.lineTo(w / 2 + 14, h / 2);
    ctx.moveTo(w / 2, h / 2 - 14); ctx.lineTo(w / 2, h / 2 + 14);
    ctx.stroke();

    ctx.fillStyle = '#ef4444';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  });

  if (!open) return null;

  const handleSearch = async () => {
    const q = query.trim();
    if (!q) return;
    setSearching(true);
    setSearchErr('');
    try {
      const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`);
      const data = (await res.json()) as { lat: string; lon: string }[];
      if (data && data[0]) {
        setLat(parseFloat(data[0].lat));
        setLng(parseFloat(data[0].lon));
        setZoom(16);
      } else {
        setSearchErr('Location not found.');
      }
    } catch {
      setSearchErr('Search unavailable offline.');
    } finally {
      setSearching(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4">
      <div className="flex w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-300 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-3">
          <div className="flex items-center gap-2">
            <Globe className="h-4 w-4 text-sky-700" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">Globe &amp; Location Picker</h2>
              <p className="text-[11px] text-slate-500">
                Zoom from globe view to street level, pick a site, and overlay your roads
              </p>
            </div>
          </div>
          <button onClick={onClose} className="rounded p-1 text-slate-500 hover:bg-slate-200 hover:text-slate-900">
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Search & layer bar */}
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-4 py-2 text-xs">
          <div className="flex flex-1 items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1">
            <Search className="h-3.5 w-3.5 text-slate-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
              placeholder="Search city, street or intersection..."
              className="w-full text-xs focus:outline-none"
            />
            <button
              onClick={handleSearch}
              disabled={searching}
              className="rounded bg-slate-900 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {searching ? '...' : 'Go'}
            </button>
          </div>
          <select
            value={provider}
            onChange={(e) => setProvider(e.target.value as MapLayerType)}
            className="rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium"
          >
            {MAP_PROVIDER_LABELS.filter((p) => p.id !== 'none').map((p) => (
              <option key={p.id} value={p.id}>{p.label}</option>
            ))}
          </select>
          <div className="flex items-center gap-1">
            <button onClick={() => setZoom((z) => Math.max(1, z - 1))} className="rounded border border-slate-300 p-1 hover:bg-slate-100" title="Zoom out to globe">
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <span className="font-mono-num w-10 text-center text-[11px] font-semibold">Z{zoom}</span>
            <button onClick={() => setZoom((z) => Math.min(18, z + 1))} className="rounded border border-slate-300 p-1 hover:bg-slate-100" title="Zoom in">
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
        {searchErr && <div className="bg-rose-50 px-4 py-1 text-[11px] text-rose-700">{searchErr}</div>}

        {/* Quick location pills */}
        <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 bg-slate-50/70 px-4 py-1.5">
          <span className="text-[10px] font-semibold uppercase text-slate-500">Quick jump:</span>
          {QUICK_LOCATIONS.map((loc) => (
            <button
              key={loc.label}
              onClick={() => {
                setLat(loc.lat);
                setLng(loc.lng);
                setZoom(loc.zoom);
              }}
              className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-700 hover:bg-sky-50 hover:text-sky-800"
            >
              {loc.label}
            </button>
          ))}
        </div>

        {/* Interactive Globe/Map Canvas */}
        <div className="relative bg-slate-900">
          <canvas
            ref={canvasRef}
            width={880}
            height={420}
            className="block h-[420px] w-full cursor-grab active:cursor-grabbing"
            onWheel={(e) => {
              e.preventDefault();
              setZoom((z) => Math.max(1, Math.min(18, z + (e.deltaY < 0 ? 1 : -1))));
            }}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              dragRef.current = { active: true, sx: e.clientX, sy: e.clientY, lat, lng, moved: false };
            }}
            onPointerMove={(e) => {
              if (!dragRef.current.active) return;
              const dx = e.clientX - dragRef.current.sx;
              const dy = e.clientY - dragRef.current.sy;
              if (Math.hypot(dx, dy) > 4) dragRef.current.moved = true;
              const startPx = latLngToWorldPx(dragRef.current.lat, dragRef.current.lng, zoom);
              const next = worldPxToLatLng(startPx.x - dx, startPx.y - dy, zoom);
              setLat(next.lat);
              setLng(next.lng);
            }}
            onPointerUp={(e) => {
              const wasClick = dragRef.current.active && !dragRef.current.moved;
              dragRef.current.active = false;
              if (wasClick && canvasRef.current) {
                const rect = canvasRef.current.getBoundingClientRect();
                const sx = ((e.clientX - rect.left) / rect.width) * canvasRef.current.width;
                const sy = ((e.clientY - rect.top) / rect.height) * canvasRef.current.height;
                const cPx = latLngToWorldPx(lat, lng, zoom);
                const clicked = worldPxToLatLng(
                  cPx.x + (sx - canvasRef.current.width / 2),
                  cPx.y + (sy - canvasRef.current.height / 2),
                  zoom,
                );
                setLat(clicked.lat);
                setLng(clicked.lng);
              }
            }}
          />
          <div className="pointer-events-none absolute bottom-2 left-2 flex items-center gap-1.5 rounded bg-slate-900/85 px-2.5 py-1 font-mono-num text-[11px] text-white">
            <MapPin className="h-3.5 w-3.5 text-rose-400" />
            {lat.toFixed(5)}, {lng.toFixed(5)} · Drag to pan · Click to pin · Wheel to zoom
          </div>
        </div>

        {/* Footer actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-4 py-2.5 text-xs">
          <label className="flex items-center gap-2 text-[11px] text-slate-700">
            <span className="font-semibold">Lane Scale vs Map:</span>
            <input
              type="range"
              min={0.6}
              max={1.8}
              step={0.05}
              value={laneScaleFactor}
              onChange={(e) => setLaneScaleFactor(Number(e.target.value))}
              className="w-28"
            />
            <span className="font-mono-num w-10 font-semibold">{laneScaleFactor.toFixed(2)}×</span>
          </label>
          <div className="flex items-center gap-2">
            <button onClick={onClose} className="rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100">
              Cancel
            </button>
            <button
              onClick={() => {
                onApply({
                  ...config,
                  provider,
                  originLat: lat,
                  originLng: lng,
                  laneScaleFactor,
                  opacity: config.opacity > 0.1 ? config.opacity : 0.85,
                });
                onClose();
              }}
              className="flex items-center gap-1.5 rounded bg-emerald-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
            >
              <Check className="h-3.5 w-3.5" /> Overlay Roads Here
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
