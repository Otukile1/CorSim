import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Sun, Sunset, Moon, Signpost } from 'lucide-react';
import { Camera3DPreset, LightingMood, TrafficScene3D } from '../engine/scene3d';
import { TrafficSimulation } from '../engine/simulation';
import { SelectionTarget, SimulationSnapshot, SiteDisplayMode, TimeOfDay } from '../types/traffic';

interface Viewport3DProps {
  simRef: React.MutableRefObject<TrafficSimulation>;
  snapshotRef: React.MutableRefObject<SimulationSnapshot>;
  onSelect: (target: SelectionTarget | null) => void;
  timeOfDay?: TimeOfDay;
  onChangeTimeOfDay?: (t: TimeOfDay) => void;
  losMode?: boolean;
  siteDisplayMode?: SiteDisplayMode;
  showStreetNames?: boolean;
  onToggleStreetNames?: () => void;
}

export const Viewport3D: React.FC<Viewport3DProps> = ({
  simRef,
  snapshotRef,
  onSelect,
  timeOfDay = 'day',
  onChangeTimeOfDay,
  losMode = false,
  siteDisplayMode,
  showStreetNames = true,
  onToggleStreetNames,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<TrafficScene3D | null>(null);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  const [preset, setPreset] = useState<Camera3DPreset>('iso');
  const [mood, setMood] = useState<LightingMood>(
    timeOfDay === 'night' ? 'night' : timeOfDay === 'dusk' ? 'dusk' : 'daylight',
  );
  const [dockOpen, setDockOpen] = useState(true);
  const [webglError, setWebglError] = useState<string | null>(null);

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;

    let scene3d: TrafficScene3D;
    try {
      scene3d = new TrafficScene3D(el, (vehicleId) => {
        if (vehicleId !== null) {
          simRef.current.selectedVehicleId = vehicleId;
          onSelectRef.current({ kind: 'vehicle', id: String(vehicleId) });
        }
      });
    } catch (err) {
      setWebglError(err instanceof Error ? err.message : 'WebGL unavailable in this browser.');
      return;
    }

    sceneRef.current = scene3d;
    scene3d.setSiteDisplayMode(siteDisplayMode ?? (losMode ? 'los' : 'off'));
    scene3d.setShowStreetNames(Boolean(showStreetNames));
    let alive = true;
    let lastTime = performance.now();

    const ro = new ResizeObserver(() => scene3d.resize());
    ro.observe(el);

    const loop = () => {
      if (!alive) return;
      const now = performance.now();
      const dt = Math.min(0.08, (now - lastTime) / 1000);
      lastTime = now;
      scene3d.syncAndRender(simRef.current, snapshotRef.current, dt);
      scene3d.scheduleNextFrame(loop);
    };
    scene3d.scheduleNextFrame(loop);
    requestAnimationFrame(() => scene3d.resize());

    return () => {
      alive = false;
      ro.disconnect();
      scene3d.dispose();
      sceneRef.current = null;
    };
  }, [simRef, snapshotRef]);

  useEffect(() => {
    const nextMood: LightingMood =
      timeOfDay === 'night' ? 'night' : timeOfDay === 'dusk' ? 'dusk' : 'daylight';
    setMood(nextMood);
    sceneRef.current?.setLightingMood(nextMood);
  }, [timeOfDay]);

  useEffect(() => {
    sceneRef.current?.setSiteDisplayMode(siteDisplayMode ?? (losMode ? 'los' : 'off'));
  }, [losMode, siteDisplayMode]);

  useEffect(() => {
    sceneRef.current?.setShowStreetNames(Boolean(showStreetNames));
  }, [showStreetNames]);

  const applyPreset = (p: Camera3DPreset) => {
    setPreset(p);
    sceneRef.current?.setCameraPreset(p, simRef.current);
  };

  const applyMood = (m: LightingMood) => {
    setMood(m);
    sceneRef.current?.setLightingMood(m);
    if (onChangeTimeOfDay) {
      onChangeTimeOfDay(m === 'night' ? 'night' : m === 'dusk' ? 'dusk' : 'day');
    }
  };

  if (webglError) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-slate-100 p-6 text-center">
        <div className="max-w-sm rounded-lg border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-semibold text-slate-900">3D View Unavailable</h3>
          <p className="mt-1 text-xs text-slate-600">{webglError}</p>
        </div>
      </div>
    );
  }
      return (
    <div
      onMouseDown={(e) => {
        if (e.button === 1) e.preventDefault();
      }}
      onAuxClick={(e) => {
        if (e.button === 1) e.preventDefault();
      }}
      onContextMenu={(e) => e.preventDefault()}
      className="relative flex-1 h-full w-full min-h-[300px] overflow-hidden bg-[#dce6f2] select-none"
    >
      {/* Dedicated isolated WebGL canvas container */}
      <div ref={mountRef} className="absolute inset-0 h-full w-full" />

      {/* Collapsible bottom camera & lighting dock (no backdrop-filter over WebGL) */}


      <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 flex-col items-center gap-1">
        <button
          onClick={() => setDockOpen((v) => !v)}
          className="flex items-center gap-1 rounded-t-md border border-b-0 border-slate-300 bg-white px-2.5 py-0.5 text-[11px] font-medium text-slate-600 shadow-sm hover:text-slate-900"
        >
          {dockOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronUp className="h-3 w-3" />}
          <span>{dockOpen ? 'Hide Camera' : 'Camera'}</span>
        </button>

        {dockOpen && (
          <div className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2 py-1.5 shadow-sm">
            {([
              ['iso', 'Isometric'],
              ['overhead', 'Overhead'],
              ['street', 'Street'],
              ['follow', 'Follow'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                onClick={() => applyPreset(key)}
                className={`rounded px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                  preset === key
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}

            <div className="mx-1 h-4 w-px bg-slate-200" />

            <button
              onClick={() => applyMood('daylight')}
              title="Daylight"
              className={`flex h-7 w-7 items-center justify-center rounded transition-colors ${
                mood === 'daylight' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Sun className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={() => applyMood('golden')}
              title="Golden Hour"
              className={`flex h-7 w-7 items-center justify-center rounded transition-colors ${
                mood === 'golden' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Sunset className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={() => applyMood('dusk')}
              title="Dusk"
              className={`flex h-7 w-7 items-center justify-center rounded transition-colors ${
                mood === 'dusk' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <span className="text-[10px] font-bold">Dk</span>
            </button>
            <button
              onClick={() => applyMood('night')}
              title="Night (Stars & Lights)"
              className={`flex h-7 w-7 items-center justify-center rounded transition-colors ${
                mood === 'night' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Moon className="h-3.5 w-3.5" />
            </button>
            {onToggleStreetNames && (
              <>
                <div className="mx-1 h-4 w-px bg-slate-200" />
                <button
                  onClick={onToggleStreetNames}
                  title="Toggle Street Name Signs"
                  className={`flex h-7 items-center gap-1 rounded px-2 text-xs font-medium whitespace-nowrap transition-colors ${
                    showStreetNames
                      ? 'bg-emerald-700 text-white'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <Signpost className="h-3.5 w-3.5" />
                  <span>Streets</span>
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
