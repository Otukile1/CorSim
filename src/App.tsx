import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  StepForward,
  MousePointer2,
  Route,
  CircleDot,
  Trees,
  Columns2,
  Hand,
  PanelRightClose,
  PanelRightOpen,
  Shuffle,
  Spline,
  Building2,
  Waves,
  Sun,
  Sunset,
  Moon,
  Magnet,
  AlertTriangle,
  BarChart3,
  Signpost,
  Undo2,
  Redo2,
  FolderOpen,
  FilePlus2,
  Save,
  SaveAll,
  Globe,
  Eye,
  EyeOff,
} from 'lucide-react';
import { InspectorPanel } from './components/InspectorPanel';
import { Viewport2D } from './components/Viewport2D';
import { Viewport3D } from './components/Viewport3D';
import { LeftToolPallets } from './components/LeftToolPallets';
import { GlobeLocationPicker } from './components/GlobeLocationPicker';
import { CrossSectionModal } from './components/CrossSectionModal';
import { BUILDING_META, isBuildingType } from './engine/propShapes';
import {
  cloneNetwork,
  createBlankNetwork,
  LOS_COLORS,
  NETWORK_PRESETS,
} from './data/presets';
import { buildRoadGeometryMap, distanceToRoad, insertSplicePointOrdered, snapBusStopToRoad } from './engine/geometry';

import { optimizeSignalPlanWebster } from './engine/hcm';
import { detectAndSplitCrossings, splitRoadAtPoint } from './engine/analysis';
import { downloadKML, downloadKMZ } from './engine/kmlExport';
import {
  addOverpassInterchange,
  generateAutoIntersectionIslands,
  generateReserveLandscaping,
  generateScenicRiver,
} from './engine/world';
import { TrafficSimulation } from './engine/simulation';
import {
  DriveHandedness,
  EditorTool,
  EnvProp,
  InspectorTab,
  IntersectionNode,
  IslandType,
  ManualInput,
  MedianType,
  ModelValidationError,
  PlaceableKind,
  RiverPath,
  RoadSegment,
  SelectionTarget,
  SignalPlan,
  ConnectorOverride,
  SimulationSnapshot,
  SiteDisplayMode,
  StreetAsset,
  TimeOfDay,
  TrafficIsland,
  TrafficNetwork,
  VehicleClassId,
  VehicleColorMode,
  VehicleState,
  ViewMode,
} from './types/traffic';

const STORAGE_KEY = 'corridorsim_network_v1';
const SPEED_OPTIONS = [0.25, 0.5, 1, 2, 4, 8, 16];

function loadInitialNetwork(): TrafficNetwork {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as TrafficNetwork;
      if (parsed && Array.isArray(parsed.nodes) && Array.isArray(parsed.roads)) {
        return parsed;
      }
    }
  } catch {
    // ignore corrupted storage
  }
  return createBlankNetwork();
}

function formatClock(sec: number): string {
  const s = Math.floor(sec);
  const hh = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

export default function App() {
  const [network, setNetworkState] = useState<TrafficNetwork>(() => loadInitialNetwork());
  const [undoStack, setUndoStack] = useState<TrafficNetwork[]>([]);
  const [redoStack, setRedoStack] = useState<TrafficNetwork[]>([]);
  const [networkVersion, setNetworkVersion] = useState(0);
  const [viewMode, setViewMode] = useState<ViewMode>('2d');
  const [siteDisplayMode, setSiteDisplayMode] = useState<SiteDisplayMode>('off');
  const losMode = siteDisplayMode !== 'off';
  const showStreetNames = network.showStreetNames !== false;
  const showConnectors = network.showConnectors !== false;
  const [activeTool, setActiveTool] = useState<EditorTool>('select');
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('network');
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [selection, setSelection] = useState<SelectionTarget | null>(null);
  const [selections, setSelections] = useState<SelectionTarget[]>([]);
      const [globePickerOpen, setGlobePickerOpen] = useState(false);
  const [projectMenuOpen, setProjectMenuOpen] = useState(false);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [saveNameInput, setSaveNameInput] = useState('');

  const [topDropdown, setTopDropdown] = useState<'none' | 'driving' | 'map' | 'los' | 'layers'>('none');
  const [showGrid2D, setShowGrid2D] = useState(true);
  const [showArrows2D, setShowArrows2D] = useState(true);
  const [showQueueBars2D, setShowQueueBars2D] = useState(true);
  const [showLabels2D, setShowLabels2D] = useState(true);
  const [showConflicts2D, setShowConflicts2D] = useState(true);
  const [showErrors2D, setShowErrors2D] = useState(true);
  const [crossSectionRoadId, setCrossSectionRoadId] = useState<string | null>(null);

  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [activePlaceable, setActivePlaceable] = useState<PlaceableKind>({
    category: 'asset',
    type: 'light_solar',
    label: 'Solar Light',
  });
  const [riverDraftPoints, setRiverDraftPoints] = useState<{ x: number; z: number }[]>([]);
  const [playing, setPlaying] = useState(true);
  const [simSpeed, setSimSpeed] = useState(1);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const skipUndoRef = useRef(false);
  const lastUndoPushRef = useRef(0);

  const setNetwork = useCallback(
    (action: React.SetStateAction<TrafficNetwork>, recordUndo = true) => {
      setNetworkState((prev) => {
        const next = typeof action === 'function' ? (action as (p: TrafficNetwork) => TrafficNetwork)(prev) : action;
        if (next === prev) return prev;
        if (recordUndo && !skipUndoRef.current) {
          const now = Date.now();
          if (now - lastUndoPushRef.current > 220) {
            setUndoStack((stk) => [...stk.slice(-39), cloneNetwork(prev)]);
            setRedoStack([]);
            lastUndoPushRef.current = now;
          }
        }
        return next;
      });
    },
    [],
  );

  const handleUndo = useCallback(() => {
    setUndoStack((stk) => {
      if (stk.length === 0) return stk;
      const prevNet = stk[stk.length - 1];
      setRedoStack((r) => [...r.slice(-39), cloneNetwork(network)]);
      skipUndoRef.current = true;
      setNetworkState(prevNet);
      window.setTimeout(() => { skipUndoRef.current = false; }, 0);
      return stk.slice(0, -1);
    });
  }, [network]);

  const handleRedo = useCallback(() => {
    setRedoStack((stk) => {
      if (stk.length === 0) return stk;
      const nextNet = stk[stk.length - 1];
      setUndoStack((u) => [...u.slice(-39), cloneNetwork(network)]);
      skipUndoRef.current = true;
      setNetworkState(nextNet);
      window.setTimeout(() => { skipUndoRef.current = false; }, 0);
      return stk.slice(0, -1);
    });
  }, [network]);

  const simRef = useRef<TrafficSimulation>(null as unknown as TrafficSimulation);
  if (!simRef.current) {
    simRef.current = new TrafficSimulation(network);
  }
  const snapshotRef = useRef<SimulationSnapshot>(simRef.current.getSnapshot());
  const [snapshot, setSnapshot] = useState<SimulationSnapshot>(snapshotRef.current);
  const [selectedVehicle, setSelectedVehicle] = useState<VehicleState | null>(null);
  const [manualVehicleId, setManualVehicleId] = useState<number | null>(null);

  const playingRef = useRef(playing);
  playingRef.current = playing;
  const speedRef = useRef(simSpeed);
  speedRef.current = simSpeed;

  const manualInputRef = useRef<ManualInput>({
    throttle: false,
    brake: false,
    left: false,
    right: false,
    boost: false,
  });

  // Save network to localStorage on change
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(network));
    } catch {
      // ignore quota error
    }
    simRef.current.updateNetwork(network, true);
    const snap = simRef.current.getSnapshot();
    snapshotRef.current = snap;
    setSnapshot(snap);
  }, [network]);

  // Fixed-timestep simulation loop + throttled React UI snapshot (~6 Hz)
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let uiAccum = 0;

    const tick = (now: number) => {
      const realDt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;

      if (playingRef.current) {
        const simDt = realDt * speedRef.current;
        const substeps = Math.max(1, Math.min(12, Math.ceil(simDt / 0.04)));
        const h = simDt / substeps;
        for (let i = 0; i < substeps; i++) {
          simRef.current.step(h, manualInputRef.current);
        }
      }

      uiAccum += realDt;
      if (uiAccum >= 0.16) {
        uiAccum = 0;
        const snap = simRef.current.getSnapshot();
        snapshotRef.current = snap;
        setSnapshot(snap);
        const selId = simRef.current.selectedVehicleId;
        if (selId !== null) {
          const found = simRef.current.vehicles.find((v) => v.id === selId) || null;
          setSelectedVehicle(found ? { ...found } : null);
        } else {
          setSelectedVehicle(null);
        }
        setManualVehicleId(simRef.current.manualVehicleId);
      }

      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  // Keyboard shortcuts & Manual Vehicle Drive keys
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      const k = e.key.toLowerCase();
      if (simRef.current.manualVehicleId !== null) {
        if (k === 'w' || k === 'arrowup') { manualInputRef.current.throttle = true; e.preventDefault(); return; }
        if (k === 's' || k === 'arrowdown') { manualInputRef.current.brake = true; e.preventDefault(); return; }
        if (k === 'a' || k === 'arrowleft') { manualInputRef.current.left = true; e.preventDefault(); return; }
        if (k === 'd' || k === 'arrowright') { manualInputRef.current.right = true; e.preventDefault(); return; }
        if (k === 'shift') { manualInputRef.current.boost = true; return; }
      }

      if ((e.ctrlKey || e.metaKey) && k === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && k === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selections.length > 0 || selection) {
          e.preventDefault();
          const targets = selections.length > 0 ? selections : selection ? [selection] : [];
          setNetwork((prev) => {
            const nodeIds = new Set(targets.filter((t) => t.kind === 'node').map((t) => t.id));
            const roadIds = new Set(targets.filter((t) => t.kind === 'road').map((t) => t.id));
            const medianRoadIds = new Set(targets.filter((t) => t.kind === 'median').map((t) => t.id));
            const islandIds = new Set(targets.filter((t) => t.kind === 'island').map((t) => t.id));
            const assetIds = new Set(targets.filter((t) => t.kind === 'asset').map((t) => t.id));
            const propIds = new Set(targets.filter((t) => t.kind === 'prop').map((t) => t.id));
            const riverIds = new Set(targets.filter((t) => t.kind === 'river').map((t) => t.id));
            const nextRoads = prev.roads
              .filter(
                (r) => !roadIds.has(r.id) && !nodeIds.has(r.fromNodeId) && !nodeIds.has(r.toNodeId),
              )
              .map((r) =>
                medianRoadIds.has(r.id) ? { ...r, medianType: 'none' as const, medianWidth: 0 } : r,
              );
            const usedNodes = new Set<string>();
            for (const r of nextRoads) {
              usedNodes.add(r.fromNodeId);
              usedNodes.add(r.toNodeId);
            }
            return {
              ...prev,
              nodes: prev.nodes.filter((n) => !nodeIds.has(n.id) && usedNodes.has(n.id)),
              roads: nextRoads,
              islands: prev.islands.filter((i) => !islandIds.has(i.id)),
              assets: (prev.assets || []).filter((a) => !assetIds.has(a.id)),
              envProps: (prev.envProps || []).filter((p) => !propIds.has(p.id)),
              rivers: (prev.rivers || []).filter((r) => !riverIds.has(r.id)),
            };
          });
          setSelections([]);
          setSelection(null);
          return;
        }
      }

      if (e.code === 'Space') {
        e.preventDefault();
        setPlaying((p) => !p);
      } else if (k === '2') {
        setViewMode('2d');
      } else if (k === '3') {
        setViewMode('3d');
      } else if (k === 'h') {
        setInspectorOpen((v) => !v);
      } else if (k === 'v') {
        setActiveTool('select');
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === 'w' || k === 'arrowup') manualInputRef.current.throttle = false;
      if (k === 's' || k === 'arrowdown') manualInputRef.current.brake = false;
      if (k === 'a' || k === 'arrowleft') manualInputRef.current.left = false;
      if (k === 'd' || k === 'arrowright') manualInputRef.current.right = false;
      if (k === 'shift') manualInputRef.current.boost = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [handleUndo, handleRedo, selection, selections, setNetwork]);

    const handleLoadPreset = useCallback((presetId: string) => {
    if (presetId === '__restore_user_project__') {
      try {
        const saved = localStorage.getItem('corridorsim_user_project_backup');
        if (saved) {
          const parsed = JSON.parse(saved) as TrafficNetwork;
          setNetwork(parsed);
          simRef.current.updateNetwork(parsed, false);
          setSelection(null);
          setNetworkVersion((v) => v + 1);
          return;
        }
      } catch {
        // ignore
      }
      return;
    }
    if (!network.id.startsWith('preset-')) {
      try {
        localStorage.setItem('corridorsim_user_project_backup', JSON.stringify(network));
      } catch {
        // ignore
      }
    }
    const found = NETWORK_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    const next = found.create();
    setNetwork(next);
    simRef.current.updateNetwork(next, false);
    setSelection(null);
    setSelectedVehicle(null);
    setManualVehicleId(null);
    setNetworkVersion((v) => v + 1);
  }, [network, setNetwork]);


  const handleResetSim = () => {
    simRef.current.reset();
    const snap = simRef.current.getSnapshot();
    snapshotRef.current = snap;
    setSnapshot(snap);
    setSelectedVehicle(null);
    setManualVehicleId(null);
  };

  const handleStepOnce = () => {
    setPlaying(false);
    simRef.current.step(0.1, manualInputRef.current);
    const snap = simRef.current.getSnapshot();
    snapshotRef.current = snap;
    setSnapshot(snap);
  };

  const handleChangeHandedness = useCallback((h: DriveHandedness) => {
    setNetwork((prev) => ({ ...prev, handedness: h }));
  }, []);

  const handleUpdateRoad = useCallback((roadId: string, patch: Partial<RoadSegment>) => {
    setNetwork((prev) => ({
      ...prev,
      roads: prev.roads.map((r) => (r.id === roadId ? { ...r, ...patch } : r)),
    }));
  }, []);

  const handleUpdateRoadSplice = useCallback((roadId: string, pts: { x: number; z: number }[]) => {
    setNetwork((prev) => ({
      ...prev,
      roads: prev.roads.map((r) => (r.id === roadId ? { ...r, splicePoints: pts } : r)),
    }));
  }, []);

  const handleInsertSplicePoint = useCallback((roadId: string, x: number, z: number) => {
    setNetwork((prev) => {
      const g = buildRoadGeometryMap(prev).get(roadId);
      if (!g) return prev;
      const nextPts = insertSplicePointOrdered(g, x, z);
      return {
        ...prev,
        roads: prev.roads.map((r) => (r.id === roadId ? { ...r, splicePoints: nextPts } : r)),
      };
    });
  }, []);

  const handleMoveSplicePoint = useCallback((roadId: string, index: number, x: number, z: number) => {
    setNetwork((prev) => ({
      ...prev,
      roads: prev.roads.map((r) => {
        if (r.id !== roadId || !r.splicePoints) return r;
        const nextPts = r.splicePoints.map((pt, i) => (i === index ? { x, z } : pt));
        return { ...r, splicePoints: nextPts };
      }),
    }));
  }, []);

  const handleDeleteSplicePoint = useCallback((roadId: string, index: number) => {
    setNetwork((prev) => ({
      ...prev,
      roads: prev.roads.map((r) => {
        if (r.id !== roadId || !r.splicePoints) return r;
        return { ...r, splicePoints: r.splicePoints.filter((_, i) => i !== index) };
      }),
    }));
  }, []);

  const handleUpdateNode = useCallback((nodeId: string, patch: Partial<IntersectionNode>) => {
    setSelection({ kind: 'node', id: nodeId });
    setNetwork((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => {
        if (n.id !== nodeId) return n;
        const next: IntersectionNode = { ...n, ...patch };
        // Ensure a valid default signal plan when switching into signal control
        if (
          (next.controlType === 'signal' || next.controlType === 'actuated') &&
          !next.signalPlan
        ) {
          const touching = prev.roads.filter((r) => r.fromNodeId === nodeId || r.toNodeId === nodeId);
          const half = Math.max(1, Math.ceil(touching.length / 2));
          next.signalPlan = {
            cycleLength: 70,
            offset: 0,
            phases: [
              {
                id: `ph_a_${Date.now()}`,
                name: 'Phase 1',
                greenKeys: touching.slice(0, half).map((r) => `${r.id}:ALL`),
                green: 28,
                yellow: 4,
                allRed: 1.5,
                color: '#16a34a',
              },
              {
                id: `ph_b_${Date.now()}`,
                name: 'Phase 2',
                greenKeys: touching.slice(half).map((r) => `${r.id}:ALL`),
                green: 28,
                yellow: 4,
                allRed: 1.5,
                color: '#d97706',
              },
            ],
          };
        }
        return next;
      }),
    }));
  }, []);

  const handleUpdateIsland = useCallback((islandId: string, patch: Partial<TrafficIsland>) => {
    setNetwork((prev) => ({
      ...prev,
      islands: prev.islands.map((i) => (i.id === islandId ? { ...i, ...patch } : i)),
    }));
  }, []);

  const handleAddNode = useCallback((x: number, z: number) => {
    const id = `n_${Date.now().toString(36)}`;
    setNetwork((prev) => ({
      ...prev,
      nodes: [
        ...prev.nodes,
        {
          id,
          name: `Junction ${prev.nodes.filter((n) => n.controlType !== 'external').length + 1}`,
          x,
          z,
          controlType: 'external',
          cornerRadius: 7,
        },
      ],
    }));
    return id;
  }, []);

  const handleToggleStreetNames = useCallback(() => {
    setNetwork((prev) => ({
      ...prev,
      showStreetNames: prev.showStreetNames === false,
    }));
  }, []);

  const handleConnectRoad = useCallback(
    (
      fromNodeId: string,
      toNodeId: string,
      customName?: string,
      splicePoints?: { x: number; z: number }[],
      skipAutoIntersect?: boolean,
    ) => {
      setNetwork((prev) => {
        const exists = prev.roads.some(
          (r) =>
            (r.fromNodeId === fromNodeId && r.toNodeId === toNodeId) ||
            (r.fromNodeId === toNodeId && r.toNodeId === fromNodeId),
        );
        if (exists) return prev;
                        const fromNode = prev.nodes.find((n) => n.id === fromNodeId);
        const toNode = prev.nodes.find((n) => n.id === toNodeId);
        const geoms = buildRoadGeometryMap(prev);
                let parentRoad: RoadSegment | undefined;
        let touchedOuterEdgeOnly = false;
        for (const nd of [fromNode, toNode]) {
          if (!nd || parentRoad) continue;
          for (const g of geoms.values()) {
            const info = distanceToRoad(g, nd.x, nd.z);
            if (info.along > 2 && info.along < g.length - 2 && info.dist <= g.halfWidthTotal + 3.0) {
              parentRoad = g.road;
              // Touching outer carriageway edge (> 1.4m from centerline) creates a Left-In/Left-Out (LILO) junction;
              // touching centerline/median (<= 1.4m) creates a full 3-leg intersection (and 4-way when opposite road added)
              touchedOuterEdgeOnly = info.dist > 1.4;
              break;
            }
          }
        }

        const isSlipConnection = Boolean(parentRoad && skipAutoIntersect);
        const newRoadId = `r_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
        const newRoad: RoadSegment = {
          id: newRoadId,
          name: customName?.trim() || (isSlipConnection ? `Slip Lane ${prev.roads.length + 1}` : `New Rd ${prev.roads.length + 1}`),
          isRamp: isSlipConnection,
          fromNodeId,
          toNodeId,
          lanesForward: 1,
          lanesBackward: isSlipConnection ? 0 : 1,
          oneWay: isSlipConnection ? 'forward' : 'none',
          laneWidth: parentRoad?.laneWidth ?? 3.5,
          speedLimitKmh: parentRoad?.speedLimitKmh ?? 50,
          surfaceTexture: parentRoad?.surfaceTexture ?? 'tarmac',
          shoulderWidth: 0,
          medianType: 'none',
          medianWidth: 0,
          sidewalksEnabled: false,
          sidewalkSide: 'none',
          bikeLaneEnabled: false,
          bikeLaneSide: 'none',
          volumeForward: 0,
          volumeBackward: 0,
          turnSplitForward: { left: 20, through: 60, right: 20 },
          turnSplitBackward: { left: 20, through: 60, right: 20 },
          hasCrosswalkFrom: false,
          hasCrosswalkTo: false,
          hasSplitterFrom: false,
          hasSplitterTo: false,
          leftTurnPocketFrom: false,
          leftTurnPocketTo: false,
          gradePercent: 0,
          splicePoints: splicePoints && splicePoints.length > 0 ? splicePoints : undefined,
        };
        const nextNodes = prev.nodes.map((n) => {
          if (n.id !== fromNodeId && n.id !== toNodeId) return n;
          if (isSlipConnection) return n; // Slip lanes never create bell-mouth intersections
          const legCount = prev.roads.filter((r) => r.fromNodeId === n.id || r.toNodeId === n.id).length + 1;
          if (legCount >= 3) {
            const nextCtrl =
              legCount === 3 && touchedOuterEdgeOnly
                ? ('left_in_left_out' as const)
                : n.controlType === 'left_in_left_out' && legCount >= 4
                  ? ('external' as const)
                  : n.controlType;
            return {
              ...n,
              controlType: nextCtrl,
              showConnectors: true,
              cornerStyle: 'bell_mouth' as const,
              tactileCurbs: false,
            };
          }
          return n;
        });
        return { ...prev, nodes: nextNodes, roads: [...prev.roads, newRoad] };


        const nextNet: TrafficNetwork = { ...prev, nodes: nextNodes, roads: [...prev.roads, newRoad] };
        if (!skipAutoIntersect && prev.autoIntersect !== false) {
          return detectAndSplitCrossings(nextNet).network;
        }
        return nextNet;
      });
    },
    [],
  );

  const handleSplitRoadAtPoint = useCallback(
    (roadId: string, wx: number, wz: number): string | null => {
      const baseNet = simRef.current.network;
      const res = splitRoadAtPoint(baseNet, roadId, wx, wz);
      if (!res) return null;
      setNetwork(res.network);
      return res.nodeId;
    },
    [],
  );

  const handleMoveRoad = useCallback(
    (
      roadId: string,
      dx: number,
      dz: number,
      origPositions: {
        fromId: string;
        toId: string;
        from: { x: number; z: number };
        to: { x: number; z: number };
        splices: { x: number; z: number }[];
      },
    ) => {
      setNetwork((prev) => ({
        ...prev,
        nodes: prev.nodes.map((n) => {
          if (n.id === origPositions.fromId) {
            return { ...n, x: origPositions.from.x + dx, z: origPositions.from.z + dz };
          }
          if (n.id === origPositions.toId) {
            return { ...n, x: origPositions.to.x + dx, z: origPositions.to.z + dz };
          }
          return n;
        }),
                roads: prev.roads.map((r) =>
          r.id === roadId && origPositions.splices.length > 0
            ? { ...r, splicePoints: origPositions.splices.map((pt) => ({ x: pt.x + dx, z: pt.z + dz })) }
            : r,
        ),
      }));
    },
    [],
  );

  const handleMoveRoadEnd = useCallback(
    (roadId: string, end: 'from' | 'to', wx: number, wz: number, commitSnap = false) => {
      setNetwork((prev) => {
        const road = prev.roads.find((r) => r.id === roadId);
        if (!road) return prev;
        const targetNodeId = end === 'from' ? road.fromNodeId : road.toNodeId;
        const targetNode = prev.nodes.find((n) => n.id === targetNodeId);
        if (!targetNode) return prev;

        const touchingRoads = prev.roads.filter(
          (r) => r.fromNodeId === targetNodeId || r.toNodeId === targetNodeId,
        );

        const distFromNode = Math.hypot(wx - targetNode.x, wz - targetNode.z);
        if (touchingRoads.length > 1 && distFromNode > 5.0) {
          const detachedId = `n_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
          const detachedNode: IntersectionNode = {
            id: detachedId,
            name: `End ${prev.nodes.length + 1}`,
            x: Math.round(wx * 2) / 2,
            z: Math.round(wz * 2) / 2,
            controlType: 'external',
            cornerRadius: 7,
          };
          return {
            ...prev,
            nodes: [...prev.nodes, detachedNode],
            roads: prev.roads.map((r) =>
              r.id === roadId
                ? end === 'from'
                  ? { ...r, fromNodeId: detachedId }
                  : { ...r, toNodeId: detachedId }
                : r,
            ),
          };
        }

        if (commitSnap) {
          const snapTarget = prev.nodes.find(
            (n) => n.id !== targetNodeId && Math.hypot(wx - n.x, wz - n.z) <= 6.0,
          );
          if (snapTarget) {
            const nextRoads = prev.roads.map((r) =>
              r.id === roadId
                ? end === 'from'
                  ? { ...r, fromNodeId: snapTarget.id }
                  : { ...r, toNodeId: snapTarget.id }
                : r,
            );
            const stillUsed = nextRoads.some(
              (r) => r.fromNodeId === targetNodeId || r.toNodeId === targetNodeId,
            );
            return {
              ...prev,
              nodes: stillUsed ? prev.nodes : prev.nodes.filter((n) => n.id !== targetNodeId),
              roads: nextRoads,
            };
          }
        }

        return {
          ...prev,
          nodes: prev.nodes.map((n) =>
            n.id === targetNodeId
              ? { ...n, x: Math.round(wx * 2) / 2, z: Math.round(wz * 2) / 2 }
              : n,
          ),
        };
      }, commitSnap);
    },
    [setNetwork],
  );



  const handleAddSlipLane = useCallback(
    (roadId?: string) => {
      const targetId =
        roadId ?? (selection?.kind === 'road' ? selection.id : network.roads[0]?.id);
      if (!targetId) return;
      setNetwork((prev) => {
        const road = prev.roads.find((r) => r.id === targetId);
        if (!road) return prev;
        const side: 'left' | 'right' = prev.handedness === 'LHD' ? 'left' : 'right';
        const slipLen = road.slipLaneLengthM ?? 22;
        const geoms = buildRoadGeometryMap(prev);
        const geom = geoms.get(targetId);
        const updatedRoads = prev.roads.map((r) =>
          r.id === targetId
            ? { ...r, slipLaneSide: side, slipLaneLengthM: slipLen }
            : r,
        );
        // Auto-create a modifiable triangular channelization island between through lane and slip lane
        let nextIslands = prev.islands;
        const islandId = `isl_slip_${targetId}`;
        if (geom && !prev.islands.some((i) => i.id === islandId)) {
          const toNode = prev.nodes.find((n) => n.id === road.toNodeId);
          const fromNode = prev.nodes.find((n) => n.id === road.fromNodeId);
          if (toNode && fromNode) {
            const dx = toNode.x - fromNode.x;
            const dz = toNode.z - fromNode.z;
            const len = Math.hypot(dx, dz) || 1;
            const ux = dx / len;
            const uz = dz / len;
            // Normal pointing to the right of forward travel
            const rx = -uz;
            const rz = ux;
            const sign = side === 'right' ? 1 : -1;
            const backDist = Math.min(len * 0.45, geom.trimTo + 7.5);
            const sideEdge = sign === 1 ? geom.rightHalfWidth : geom.leftHalfWidth;
            const latDist = sideEdge + 0.95;
            nextIslands = [
              ...prev.islands,
              {
                id: islandId,
                name: `${road.name} Slip Island`,
                type: 'channelization',
                shape: 'triangle',
                channelizedStyle: true,
                x: toNode.x - ux * backDist + rx * sign * latDist,
                z: toNode.z - uz * backDist + rz * sign * latDist,
                length: 6.2,
                width: 2.8,
                rotation: Math.atan2(uz, ux),
                cornerRadius: 0.9,
                surface: 'landscaped',
                hasBollards: true,
                hasTrees: false,
              },
            ];
          }
        }
        return { ...prev, roads: updatedRoads, islands: nextIslands };
      });
    },
    [network.roads, selection, setNetwork],
  );

  const handleMoveStopLine = useCallback((roadId: string, end: 'from' | 'to', setback: number) => {
    setNetwork((prev) => ({
      ...prev,
      roads: prev.roads.map((r) =>
        r.id === roadId
          ? end === 'to'
            ? { ...r, stopLineOffsetTo: setback }
            : { ...r, stopLineOffsetFrom: setback }
          : r,
      ),
    }));
  }, []);

  const handleSplitCrossings = useCallback(() => {
    setNetwork((prev) => {
      const res = detectAndSplitCrossings(prev);
      return res.createdCount > 0 ? res.network : prev;
    });
  }, []);

  const handleFocusError = useCallback((err: ModelValidationError) => {
    if (err.targetKind === 'node' && err.targetId) {
      setSelection({ kind: 'node', id: err.targetId });
    } else if (err.targetKind === 'road' && err.targetId) {
      setSelection({ kind: 'road', id: err.targetId });
    }
    setInspectorTab('network');
    setInspectorOpen(true);
  }, []);

  const handleCycleTimeOfDay = useCallback(() => {
    setNetwork((prev) => {
      const order: TimeOfDay[] = ['day', 'dusk', 'night'];
      const cur = prev.timeOfDay ?? 'day';
      const next = order[(order.indexOf(cur) + 1) % order.length];
      return { ...prev, timeOfDay: next };
    });
  }, []);

  const handleSetTimeOfDay = useCallback((t: TimeOfDay) => {
    setNetwork((prev) => ({ ...prev, timeOfDay: t }));
  }, []);

  const handleExportKML = useCallback((mode: '2d' | '3d') => {
    downloadKML(network, mode, simRef.current.vehicles);
  }, [network]);

  const handleExportKMZ = useCallback((mode: '2d' | '3d') => {
    void downloadKMZ(network, mode, simRef.current.vehicles);
  }, [network]);

    const handleAddIsland = useCallback((x: number, z: number) => {
    const id = `isl_${Date.now().toString(36)}`;
    const isl: TrafficIsland = {
      id,
      name: `Concrete Island ${Math.floor(Math.random() * 90 + 10)}`,
      type: 'channelization',
      shape: 'triangle',
      channelizedStyle: false,
      x,
      z,
      length: 6.5,
      width: 3.0,
      rotation: 0,
      surface: 'concrete',
      hasBollards: false,
      hasTrees: false,
    };
    setNetwork((prev) => ({ ...prev, islands: [...prev.islands, isl] }));
    setSelection({ kind: 'island', id });
  }, []);


  const handleAddQuickIsland = useCallback((nodeId: string, type: IslandType) => {
    setNetwork((prev) => {
      const node = prev.nodes.find((n) => n.id === nodeId);
      if (!node) return prev;
      const offset = type === 'channelization' ? 15 : 18;
      const sign = prev.islands.length % 2 === 0 ? 1 : -1;
      const isl: TrafficIsland = {
        id: `isl_${Date.now().toString(36)}`,
        name: type === 'channelization' ? 'Corner Island' : 'Refuge Island',
        type,
        x: node.x + (type === 'channelization' ? offset * sign : 0),
        z: node.z + (type === 'channelization' ? -offset * sign : offset * sign),
        length: type === 'channelization' ? 6.5 : 5.5,
        width: type === 'channelization' ? 3.2 : 2.2,
        rotation: type === 'channelization' ? Math.PI / 4 : Math.PI / 2,
        surface: type === 'channelization' ? 'concrete' : 'pavers',
        hasBollards: true,
        hasTrees: type === 'channelization',
      };
      return { ...prev, islands: [...prev.islands, isl] };
    });
  }, []);

  const handleCycleMedian = useCallback((roadId: string) => {
    const order: MedianType[] = ['none', 'painted', 'twltl', 'raised', 'landscaped'];
    setNetwork((prev) => ({
      ...prev,
      roads: prev.roads.map((r) => {
        if (r.id !== roadId) return r;
        const nextType = order[(order.indexOf(r.medianType) + 1) % order.length];
        return {
          ...r,
          medianType: nextType,
          medianWidth: nextType === 'none' ? 0 : nextType === 'painted' ? 0.6 : Math.max(2.0, r.medianWidth || 2.4),
        };
      }),
    }));
  }, []);

  const handleMoveNode = useCallback((nodeId: string, x: number, z: number) => {
    setNetwork((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => (n.id === nodeId ? { ...n, x, z } : n)),
    }));
  }, []);

  const handleMoveIsland = useCallback((islandId: string, x: number, z: number) => {
    setNetwork((prev) => ({
      ...prev,
      islands: prev.islands.map((i) => (i.id === islandId ? { ...i, x, z } : i)),
    }));
  }, []);

  const handleAutoIslands = useCallback((nodeId: string) => {
    setNetwork((prev) => {
      const node = prev.nodes.find((n) => n.id === nodeId);
      if (!node) return prev;
      const geoms = buildRoadGeometryMap(prev);
      const generated = generateAutoIntersectionIslands(node, geoms);
      if (generated.length === 0) return prev;
      const filtered = prev.islands.filter((i) => !i.id.startsWith(`isl_auto_`) || !i.id.includes(`_${nodeId}_`));
      return { ...prev, islands: [...filtered, ...generated] };
    });
  }, []);

  const handlePlaceItem = useCallback(
    (x: number, z: number) => {
      const stamp = Date.now().toString(36);
      if (activePlaceable.category === 'asset') {
        const type = activePlaceable.type;
        let nodeId: string | undefined;
        let roadId: string | undefined;
        if (type === 'signal_mast' || type === 'signal_head') {
          let bestDist = Infinity;
          for (const n of network.nodes) {
            if (n.controlType === 'external') continue;
            const d = Math.hypot(x - n.x, z - n.z);
            if (d < bestDist) {
              bestDist = d;
              nodeId = n.id;
            }
          }
          if (nodeId) {
            const nodeObj = network.nodes.find((n) => n.id === nodeId);
            const touching = network.roads.filter(
              (r) => r.fromNodeId === nodeId || r.toNodeId === nodeId,
            );
            let bestRDist = Infinity;
            for (const r of touching) {
              const otherId = r.fromNodeId === nodeId ? r.toNodeId : r.fromNodeId;
              const other = network.nodes.find((n) => n.id === otherId);
              if (!nodeObj || !other) continue;
              const vx = other.x - nodeObj.x;
              const vz = other.z - nodeObj.z;
              const len2 = vx * vx + vz * vz || 1;
              const t = Math.max(0, Math.min(1, ((x - nodeObj.x) * vx + (z - nodeObj.z) * vz) / len2));
              const rd = Math.hypot(x - (nodeObj.x + t * vx), z - (nodeObj.z + t * vz));
              if (rd < bestRDist) {
                bestRDist = rd;
                roadId = r.id;
              }
            }
          }
        }
        let placeX = x;
        let placeZ = z;
        let placeRot = 0;
        if (type === 'bus_stop') {
          const geoms = buildRoadGeometryMap(network);
          const snap = snapBusStopToRoad(x, z, geoms, 3.4, 16, 24);
          if (snap.snapped) {
            placeX = snap.x;
            placeZ = snap.z;
            placeRot = snap.rotation;
            roadId = snap.roadId;
          }
        }
                const asset: StreetAsset = {
          id: `ast_${stamp}`,
          type,
          x: placeX,
          z: placeZ,
          rotation: placeRot,
          length:
            type === 'fence'
              ? 16
              : type === 'guardrail'
                ? 12
                : type === 'bus_stop'
                  ? 16
                  : undefined,
          fenceStyle: type === 'fence' ? 'palisade' : undefined,
          width: type === 'bus_stop' ? 3.4 : undefined,
          taperInM: type === 'bus_stop' ? 4.5 : undefined,
          taperOutM: type === 'bus_stop' ? 4.5 : undefined,
          waitingCount: type === 'bus_stop' ? 3 : undefined,
          mergedWithRoad: type === 'bus_stop' ? true : undefined,
          height:
            type === 'fence'
              ? 2.0
              : type === 'signal_mast'
                ? 6.6
                : type === 'light_pedestrian'
                  ? 3.8
                  : type.startsWith('light_')
                    ? 7.2
                    : undefined,
          nodeId,
          roadId,
          linkedEnd,
        };

        setNetwork((prev) => ({ ...prev, assets: [...(prev.assets || []), asset] }));
        setSelection({ kind: 'asset', id: asset.id });
      } else {
        const type = activePlaceable.type;
        const meta = isBuildingType(type) ? BUILDING_META[type] : undefined;
        const prop: EnvProp = {
          id: `prp_${stamp}`,
          type,
          x,
          z,
          rotation: 0,
          scale: 1,
          shape: type === 'grass_patch' ? 'oval' : meta?.defaultShape,
          width:
            meta?.width ??
            (type === 'grass_patch' ? 28 : type === 'billboard' ? 9 : undefined),
          depth:
            meta?.depth ??
            (type === 'grass_patch' ? 22 : type === 'billboard' ? 2.0 : undefined),
          height: meta?.height ?? (type === 'billboard' ? 6.8 : undefined),
          text: type === 'billboard' ? 'DRIVE SAFE' : undefined,
          textColor: type === 'billboard' ? '#ffffff' : undefined,
          color: meta?.color ?? (type === 'billboard' ? '#0f172a' : undefined),
        };
        setNetwork((prev) => ({ ...prev, envProps: [...(prev.envProps || []), prop] }));
        setSelection({ kind: 'prop', id: prop.id });
      }
    },
    [activePlaceable, network],
  );

  const handleAddRiverPoint = useCallback((x: number, z: number) => {
    setRiverDraftPoints((pts) => [...pts, { x, z }]);
  }, []);

  const handleFinishRiver = useCallback(() => {
    if (riverDraftPoints.length < 2) return;
    const rv: RiverPath = {
      id: `riv_${Date.now().toString(36)}`,
      name: `River ${(network.rivers || []).length + 1}`,
      points: riverDraftPoints,
      width: 11,
      color: '#38bdf8',
    };
    setNetwork((prev) => ({ ...prev, rivers: [...(prev.rivers || []), rv] }));
    setSelection({ kind: 'river', id: rv.id });
    setRiverDraftPoints([]);
    setActiveTool('select');
  }, [riverDraftPoints, network.rivers]);

  const handleCancelRiver = useCallback(() => {
    setRiverDraftPoints([]);
    setActiveTool('select');
  }, []);

  const handleAutoLandscape = useCallback(() => {
    setNetwork((prev) => {
      const geoms = buildRoadGeometryMap(prev);
      const added = generateReserveLandscaping(prev, geoms);
      return { ...prev, envProps: [...(prev.envProps || []), ...added] };
    });
  }, []);

  const handleAddRiver = useCallback(() => {
    setNetwork((prev) => {
      const rv = generateScenicRiver(prev);
      return { ...prev, rivers: [...(prev.rivers || []), rv] };
    });
  }, []);

  const handleAddInterchange = useCallback(() => {
    setNetwork((prev) => addOverpassInterchange(prev));
    setNetworkVersion((v) => v + 1);
  }, []);

  const handleUpdateAsset = useCallback((id: string, patch: Partial<StreetAsset>) => {
    setSelection({ kind: 'asset', id });
    setNetwork((prev) => ({
      ...prev,
      assets: (prev.assets || []).map((a) => (a.id === id ? { ...a, ...patch } : a)),
    }));
  }, []);

  const handleMoveAsset = useCallback((id: string, x: number, z: number) => {
    setNetwork((prev) => ({
      ...prev,
      assets: (prev.assets || []).map((a) => (a.id === id ? { ...a, x, z } : a)),
    }));
  }, []);

  const handleUpdateProp = useCallback((id: string, patch: Partial<EnvProp>) => {
    setSelection({ kind: 'prop', id });
    setNetwork((prev) => ({
      ...prev,
      envProps: (prev.envProps || []).map((p) => (p.id === id ? { ...p, ...patch } : p)),
    }));
  }, []);

  const handleMoveProp = useCallback((id: string, x: number, z: number) => {
    setNetwork((prev) => ({
      ...prev,
      envProps: (prev.envProps || []).map((p) => (p.id === id ? { ...p, x, z } : p)),
    }));
  }, []);

  const handleUpdateRiver = useCallback((id: string, patch: Partial<RiverPath>) => {
    setSelection({ kind: 'river', id });
    setNetwork((prev) => ({
      ...prev,
      rivers: (prev.rivers || []).map((r) => (r.id === id ? { ...r, ...patch } : r)),
    }));
  }, []);

  const handleRotateNode = useCallback(
    (
      nodeId: string,
      deltaRad: number,
      origPositions?: {
        nodes: Record<string, { x: number; z: number }>;
        splices: Record<string, { x: number; z: number }[]>;
      },
    ) => {
      const c = Math.cos(deltaRad);
      const s = Math.sin(deltaRad);
      setNetwork((prev) => {
        const pivot = prev.nodes.find((n) => n.id === nodeId);
        if (!pivot) return prev;
        const px = pivot.x;
        const pz = pivot.z;
        const rotPt = (pt: { x: number; z: number }) => ({
          x: Math.round((px + (pt.x - px) * c - (pt.z - pz) * s) * 2) / 2,
          z: Math.round((pz + (pt.x - px) * s + (pt.z - pz) * c) * 2) / 2,
        });
        const touchingIds = new Set(
          prev.roads
            .filter((r) => r.fromNodeId === nodeId || r.toNodeId === nodeId)
            .map((r) => (r.fromNodeId === nodeId ? r.toNodeId : r.fromNodeId)),
        );
        return {
          ...prev,
          nodes: prev.nodes.map((n) => {
            if (!touchingIds.has(n.id)) return n;
            const src = origPositions?.nodes[n.id] ?? { x: n.x, z: n.z };
            return { ...n, ...rotPt(src) };
          }),
          roads: prev.roads.map((r) => {
            if (r.fromNodeId !== nodeId && r.toNodeId !== nodeId) return r;
            const srcPts = origPositions?.splices[r.id] ?? r.splicePoints;
            if (!srcPts || srcPts.length === 0) return r;
            return { ...r, splicePoints: srcPts.map(rotPt) };
          }),
        };
      });
    },
    [],
  );

  const handleRotateRoad = useCallback(
    (
      roadId: string,
      deltaRad: number,
      origPositions?: {
        cx: number;
        cz: number;
        from: { x: number; z: number };
        to: { x: number; z: number };
        splices: { x: number; z: number }[];
      },
    ) => {
      const c = Math.cos(deltaRad);
      const s = Math.sin(deltaRad);
      setNetwork((prev) => {
        const road = prev.roads.find((r) => r.id === roadId);
        if (!road) return prev;
        const fn = prev.nodes.find((n) => n.id === road.fromNodeId);
        const tn = prev.nodes.find((n) => n.id === road.toNodeId);
        if (!fn || !tn) return prev;
        const cx = origPositions?.cx ?? (fn.x + tn.x) * 0.5;
        const cz = origPositions?.cz ?? (fn.z + tn.z) * 0.5;
        const srcFrom = origPositions?.from ?? { x: fn.x, z: fn.z };
        const srcTo = origPositions?.to ?? { x: tn.x, z: tn.z };
        const srcSplices = origPositions?.splices ?? (road.splicePoints || []);
        const rotPt = (pt: { x: number; z: number }) => ({
          x: Math.round((cx + (pt.x - cx) * c - (pt.z - cz) * s) * 2) / 2,
          z: Math.round((cz + (pt.x - cx) * s + (pt.z - cz) * c) * 2) / 2,
        });
        return {
          ...prev,
          nodes: prev.nodes.map((n) => {
            if (n.id === road.fromNodeId) return { ...n, ...rotPt(srcFrom) };
            if (n.id === road.toNodeId) return { ...n, ...rotPt(srcTo) };
            return n;
          }),
          roads: prev.roads.map((r) =>
            r.id === roadId && srcSplices.length > 0
              ? { ...r, splicePoints: srcSplices.map(rotPt) }
              : r,
          ),
        };
      });
    },
    [],
  );

  const handleDeleteTarget = useCallback((target: SelectionTarget) => {
    setNetwork((prev) => {
      if (target.kind === 'island') {
        return { ...prev, islands: prev.islands.filter((i) => i.id !== target.id) };
      }
      if (target.kind === 'asset') {
        return { ...prev, assets: (prev.assets || []).filter((a) => a.id !== target.id) };
      }
      if (target.kind === 'prop') {
        return { ...prev, envProps: (prev.envProps || []).filter((p) => p.id !== target.id) };
      }
      if (target.kind === 'river') {
        return { ...prev, rivers: (prev.rivers || []).filter((r) => r.id !== target.id) };
      }
      if (target.kind === 'median') {
        return {
          ...prev,
          roads: prev.roads.map((r) =>
            r.id === target.id ? { ...r, medianType: 'none', medianWidth: 0 } : r,
          ),
        };
      }
      if (target.kind === 'connector') {
        const parts = target.id.split('->');
        const left = (parts[0] || '').split(':');
        const right = (parts[1] || '').split(':');
        const ov: ConnectorOverride = {
          id: target.id,
          nodeId: left[0] || '',
          fromRoadId: left[1] || '',
          fromDir: (left[2] === 'backward' ? 'backward' : 'forward'),
          fromLane: Number(left[3] || 0),
          toRoadId: right[0] || '',
          toDir: (right[1] === 'backward' ? 'backward' : 'forward'),
          toLane: Number(right[2] || 0),
          deleted: true,
        };
        const list = [...(prev.connectorOverrides || [])];
        const idx = list.findIndex((x) => x.id === ov.id);
        if (idx >= 0) list[idx] = { ...list[idx], deleted: true };
        else list.push(ov);
        return { ...prev, connectorOverrides: list };
      }
            if (target.kind === 'road') {
        const nextRoads = prev.roads.filter((r) => r.id !== target.id);
        const usedNodes = new Set<string>();
        for (const r of nextRoads) {
          usedNodes.add(r.fromNodeId);
          usedNodes.add(r.toNodeId);
        }
        return {
          ...prev,
          roads: nextRoads,
          nodes: prev.nodes.filter((n) => usedNodes.has(n.id)),
          islands: prev.islands.filter((i) => i.id !== `isl_slip_${target.id}`),
          highlightedLane: prev.highlightedLane?.roadId === target.id ? null : prev.highlightedLane,
        };
      }

      if (target.kind === 'node') {
        const nextRoads = prev.roads.filter(
          (r) => r.fromNodeId !== target.id && r.toNodeId !== target.id,
        );
        const usedNodes = new Set<string>();
        for (const r of nextRoads) {
          usedNodes.add(r.fromNodeId);
          usedNodes.add(r.toNodeId);
        }
        return {
          ...prev,
          nodes: prev.nodes.filter((n) => n.id !== target.id && usedNodes.has(n.id)),
          roads: nextRoads,
        };
      }
      return prev;
    });
    setSelection((cur) => (cur?.kind === target.kind && cur.id === target.id ? null : cur));
    setSelections((cur) => cur.filter((s) => !(s.kind === target.kind && s.id === target.id)));
  }, [setNetwork]);

  const handleDeleteMultiple = useCallback(() => {
    const targets = selections.length > 0 ? selections : selection ? [selection] : [];
    if (targets.length === 0) return;
    setNetwork((prev) => {
      const nodeIds = new Set(targets.filter((t) => t.kind === 'node').map((t) => t.id));
      const roadIds = new Set(targets.filter((t) => t.kind === 'road').map((t) => t.id));
      const medianRoadIds = new Set(targets.filter((t) => t.kind === 'median').map((t) => t.id));
      const islandIds = new Set(targets.filter((t) => t.kind === 'island').map((t) => t.id));
      const assetIds = new Set(targets.filter((t) => t.kind === 'asset').map((t) => t.id));
      const propIds = new Set(targets.filter((t) => t.kind === 'prop').map((t) => t.id));
      const riverIds = new Set(targets.filter((t) => t.kind === 'river').map((t) => t.id));
      const nextRoads = prev.roads
        .filter(
          (r) => !roadIds.has(r.id) && !nodeIds.has(r.fromNodeId) && !nodeIds.has(r.toNodeId),
        )
        .map((r) =>
          medianRoadIds.has(r.id) ? { ...r, medianType: 'none' as const, medianWidth: 0 } : r,
        );
      const usedNodes = new Set<string>();
      for (const r of nextRoads) {
        usedNodes.add(r.fromNodeId);
        usedNodes.add(r.toNodeId);
      }
      return {
        ...prev,
        nodes: prev.nodes.filter((n) => !nodeIds.has(n.id) && usedNodes.has(n.id)),
        roads: nextRoads,
        islands: prev.islands.filter((i) => !islandIds.has(i.id)),
        assets: (prev.assets || []).filter((a) => !assetIds.has(a.id)),
        envProps: (prev.envProps || []).filter((p) => !propIds.has(p.id)),
        rivers: (prev.rivers || []).filter((r) => !riverIds.has(r.id)),
      };
    });
    setSelections([]);
    setSelection(null);
  }, [selection, selections, setNetwork]);

  const handleMoveMultiple = useCallback((dx: number, dz: number) => {
    if (selections.length === 0) return;
    setNetwork((prev) => {
      const nodeIds = new Set(selections.filter((t) => t.kind === 'node').map((t) => t.id));
      const islandIds = new Set(selections.filter((t) => t.kind === 'island').map((t) => t.id));
      const assetIds = new Set(selections.filter((t) => t.kind === 'asset').map((t) => t.id));
      const propIds = new Set(selections.filter((t) => t.kind === 'prop').map((t) => t.id));
      return {
        ...prev,
        nodes: prev.nodes.map((n) => (nodeIds.has(n.id) ? { ...n, x: n.x + dx, z: n.z + dz } : n)),
        islands: prev.islands.map((i) => (islandIds.has(i.id) ? { ...i, x: i.x + dx, z: i.z + dz } : i)),
        assets: (prev.assets || []).map((a) => (assetIds.has(a.id) ? { ...a, x: a.x + dx, z: a.z + dz } : a)),
        envProps: (prev.envProps || []).map((p) => (propIds.has(p.id) ? { ...p, x: p.x + dx, z: p.z + dz } : p)),
      };
    }, false);
  }, [selections, setNetwork]);

  const handleDeleteSelected = useCallback(() => {
    if (!selection) return;
    handleDeleteTarget(selection);
  }, [selection, handleDeleteTarget]);

  const handleNewProject = useCallback(() => {
    const blank = createBlankNetwork();
    setNetworkState(blank);
    setUndoStack([]);
    setRedoStack([]);
    simRef.current.updateNetwork(blank, false);
    setSelection(null);
    setSelections([]);
    setNetworkVersion((v) => v + 1);
    setProjectMenuOpen(false);
  }, []);

  const handleSaveProjectAs = useCallback(() => {
    const suggested = window.prompt('Save project as:', network.name || 'CorSim Project');
    if (!suggested) return;
    const renamed = { ...network, name: suggested.trim() };
    setNetworkState(renamed);
    const blob = new Blob([JSON.stringify(cloneNetwork(renamed), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${renamed.name.toLowerCase().replace(/\s+/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setProjectMenuOpen(false);
  }, [network]);

  const handleCloseProject = useCallback(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(network));
      localStorage.setItem(`${STORAGE_KEY}_last_closed`, JSON.stringify(network));
    } catch {
      // ignore quota error
    }
    const blank = createBlankNetwork();
    setNetworkState(blank);
    setUndoStack([]);
    setRedoStack([]);
    simRef.current.updateNetwork(blank, false);
    setSelection(null);
    setSelections([]);
    setCrossSectionRoadId(null);
    setNetworkVersion((v) => v + 1);
    setProjectMenuOpen(false);
    setToastMsg('Project auto-saved and closed.');
    window.setTimeout(() => setToastMsg(null), 2800);
  }, [network]);

  const handleUpdateSignalPlan = useCallback((nodeId: string, plan: SignalPlan) => {
    setNetwork((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => (n.id === nodeId ? { ...n, signalPlan: plan } : n)),
    }));
  }, []);

  const handleOptimizeWebster = useCallback((nodeId: string) => {
    setNetwork((prev) => {
      const node = prev.nodes.find((n) => n.id === nodeId);
      if (!node) return prev;
      const opt = optimizeSignalPlanWebster(node, prev);
      if (!opt) return prev;
      return {
        ...prev,
        nodes: prev.nodes.map((n) => (n.id === nodeId ? { ...n, signalPlan: opt } : n)),
      };
    });
  }, []);

  const handleRerandomizeColors = useCallback((mode?: VehicleColorMode) => {
    simRef.current.rerandomizeColors(mode);
  }, []);

  const handleSpawnCustomVehicle = useCallback((classId: VehicleClassId, takeControl: boolean) => {
    const v = simRef.current.spawnCustomVehicle(classId, undefined, takeControl);
    if (v) {
      setSelection({ kind: 'vehicle', id: String(v.id) });
      setSelectedVehicle({ ...v });
      setManualVehicleId(simRef.current.manualVehicleId);
      setInspectorTab('vehicles');
    }
  }, []);

  const handleToggleManualVehicle = useCallback((vehicleId: number | null) => {
    simRef.current.setManualVehicle(vehicleId);
    setManualVehicleId(vehicleId);
  }, []);

  const handleCustomizeVehicle = useCallback(
    (vehicleId: number, patch: { color?: string; customMaxSpeedKmh?: number; customHeadway?: number }) => {
      const v = simRef.current.vehicles.find((veh) => veh.id === vehicleId);
      if (!v) return;
      if (patch.color) {
        v.color = patch.color;
        v.customColor = patch.color;
      }
      if (patch.customMaxSpeedKmh !== undefined) v.customMaxSpeedKmh = patch.customMaxSpeedKmh;
      if (patch.customHeadway !== undefined) v.customHeadway = patch.customHeadway;
      setSelectedVehicle({ ...v });
    },
    [],
  );

      const performSaveProject = (projectName: string) => {
    const finalName = projectName.trim() || network.name || 'My CorSim Project';
    const named = { ...network, name: finalName };
    setNetworkState(named);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(named));
      if (!named.id.startsWith('preset-')) {
        localStorage.setItem('corridorsim_user_project_backup', JSON.stringify(named));
      }
    } catch {
      // ignore
    }
    const blob = new Blob([JSON.stringify(cloneNetwork(named), null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${finalName.toLowerCase().replace(/[^a-z0-9_-]+/g, '-')}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setSaveModalOpen(false);
  };

  const handleExportJSON = () => {
    setSaveNameInput(network.name || 'My CorSim Project');
    setSaveModalOpen(true);
  };



  const handleImportJSON = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as TrafficNetwork;
        if (parsed && Array.isArray(parsed.nodes) && Array.isArray(parsed.roads)) {
          setNetwork(parsed);
          setNetworkVersion((v) => v + 1);
        }
      } catch {
        // invalid json
      }
    };
    reader.readAsText(file);
  };

  const handleExportCSV = () => {
    const rows = [
      ['Intersection', 'Control', 'Approach', 'Road', 'Lanes', 'Demand (vph)', 'Capacity (vph)', 'v/c', 'g/C', 'Delay (s/veh)', 'Queue 95% (veh)', 'LOS'],
    ];
    for (const inter of snapshot.intersections) {
      for (const a of inter.approaches) {
        rows.push([
          inter.nodeName,
          inter.controlType,
          a.directionLabel,
          a.roadName,
          String(a.lanes),
          String(a.volumeVph),
          String(a.capacityVph),
          a.vcRatio.toFixed(2),
          a.greenRatio.toFixed(2),
          a.controlDelay.toFixed(1),
          a.queue95Veh.toFixed(1),
          a.los,
        ]);
      }
    }
    const csv = rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `corsim-hcm-los-report.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const losInfo = LOS_COLORS[snapshot.overallLOS];

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-slate-100 text-slate-900">
      {/* Compact Single-Row Top Bar */}
      <header className="flex h-12 shrink-0 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4">
        {/* Zone 1: Brand + Project Menu + Undo/Redo */}
        <div className="relative flex items-center gap-2 shrink-0">
          <span className="text-[15px] font-bold tracking-tight text-slate-900 whitespace-nowrap">
            CorSim
          </span>
          <button
            onClick={() => setProjectMenuOpen((v) => !v)}
            className="flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            <span>Project</span>
          </button>
          {projectMenuOpen && (
            <div className="absolute top-10 left-0 z-50 w-48 rounded-lg border border-slate-200 bg-white py-1 text-xs shadow-xl">
              <button
                onClick={handleNewProject}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-slate-100"
              >
                <FilePlus2 className="h-3.5 w-3.5 text-slate-500" /> New Project (Blank)
              </button>
              <button
                onClick={() => { fileInputRef.current?.click(); setProjectMenuOpen(false); }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-slate-100"
              >
                <FolderOpen className="h-3.5 w-3.5 text-slate-500" /> Open Project...
              </button>
              <button
                onClick={() => { handleExportJSON(); setProjectMenuOpen(false); }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-slate-100"
              >
                <Save className="h-3.5 w-3.5 text-slate-500" /> Save Project
              </button>
              <button
                onClick={handleSaveProjectAs}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-slate-100"
              >
                <SaveAll className="h-3.5 w-3.5 text-slate-500" /> Save Project As...
              </button>
              <button
                onClick={handleCloseProject}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-amber-800 hover:bg-amber-50"
              >
                <RotateCcw className="h-3.5 w-3.5 text-amber-600" /> Close Project (Save &amp; Close)
              </button>
              <div className="my-1 border-t border-slate-100" />
              <div className="px-3 py-1 text-[9.5px] font-semibold uppercase text-slate-400">Load Sample</div>
              {NETWORK_PRESETS.slice(0, 3).map((p) => (
                <button
                  key={p.id}
                  onClick={() => { handleLoadPreset(p.id); setProjectMenuOpen(false); }}
                  className="block w-full px-3 py-1 text-left text-[11px] text-slate-700 hover:bg-slate-100"
                >
                  {p.label}
                </button>
              ))}
            </div>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept=".json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleImportJSON(f);
              e.target.value = '';
            }}
          />
                    <div className="flex items-center gap-1 border-l border-slate-200 pl-2">
            <button
              onClick={handleUndo}
              disabled={undoStack.length === 0}
              title="Undo (Ctrl+Z)"
              className={`flex h-7 w-7 items-center justify-center rounded border transition-colors ${
                undoStack.length > 0
                  ? 'border-blue-600 bg-blue-600 text-white hover:bg-blue-700'
                  : 'border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed'
              }`}
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={handleRedo}
              disabled={redoStack.length === 0}
              title="Redo (Ctrl+Y)"
              className={`flex h-7 w-7 items-center justify-center rounded border transition-colors ${
                redoStack.length > 0
                  ? 'border-blue-600 bg-blue-600 text-white hover:bg-blue-700'
                  : 'border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed'
              }`}
            >
                            <Redo2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Zone 2: View Switcher + Collapsible Driving, Map, LOS & Canvas Layers Menus */}

        <div className="relative flex items-center gap-2">
          <div className="flex items-center rounded-md border border-slate-200 bg-slate-100 p-0.5">
            {([
              ['2d', '2D Plan'],
              ['3d', '3D View'],
              ['split', 'Split'],
            ] as const).map(([mode, label]) => (
              <button
                key={mode}
                onClick={() => setViewMode(mode)}
                className={`rounded px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                  viewMode === mode
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Collapsible Driving Rule & Standard Menu */}
          <div className="relative">
            <button
              onClick={() => setTopDropdown((d) => (d === 'driving' ? 'none' : 'driving'))}
              className="flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <span>{network.handedness} · {network.standard ?? 'SADC'} ▾</span>
            </button>
            {topDropdown === 'driving' && (
              <div className="absolute top-9 left-0 z-50 w-56 space-y-2 rounded-lg border border-slate-200 bg-white p-2.5 text-xs shadow-xl">
                <div>
                  <div className="mb-1 text-[10px] font-bold uppercase text-slate-400">Driving Rule</div>
                  <div className="grid grid-cols-2 gap-1">
                    {(['RHD', 'LHD'] as const).map((h) => (
                      <button
                        key={h}
                        onClick={() => handleChangeHandedness(h)}
                        className={`rounded border py-1 text-[11px] font-semibold ${
                          network.handedness === h ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {h === 'RHD' ? 'Right-Hand' : 'Left-Hand'}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="mb-1 text-[10px] font-bold uppercase text-slate-400">Markings Standard</div>
                  <div className="grid grid-cols-2 gap-1">
                    {(['SADC', 'MUTCD'] as const).map((std) => (
                      <button
                        key={std}
                        onClick={() => setNetwork((n) => ({ ...n, standard: std }))}
                        className={`rounded border py-1 text-[11px] font-semibold ${
                          (network.standard ?? 'SADC') === std ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {std}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center justify-between border-t border-slate-100 pt-2">
                  <span className="text-[11px] text-slate-600">Point Snapping</span>
                  <button
                    onClick={() => setNetwork((n) => ({ ...n, snapMode: (n.snapMode ?? 'auto') === 'auto' ? 'manual' : 'auto' }))}
                    className="rounded border border-slate-200 px-2 py-0.5 text-[10.5px] font-semibold hover:bg-slate-50"
                  >
                    {(network.snapMode ?? 'auto') === 'auto' ? 'Auto Snap' : 'Free'}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Collapsible Background Map Menu */}
          <div className="relative">
            <button
              onClick={() => setTopDropdown((d) => (d === 'map' ? 'none' : 'map'))}
              className={`flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium ${
                network.mapBackground && network.mapBackground.provider !== 'none'
                  ? 'border-sky-600 bg-sky-50 text-sky-800'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Globe className="h-3.5 w-3.5 text-sky-600" />
              <span>Map ▾</span>
            </button>
            {topDropdown === 'map' && (
              <div className="absolute top-9 left-0 z-50 w-64 space-y-2 rounded-lg border border-slate-200 bg-white p-2.5 text-xs shadow-xl">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase text-slate-400">Background Map</span>
                  <button
                    onClick={() => { setTopDropdown('none'); setGlobePickerOpen(true); }}
                    className="rounded bg-sky-600 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-sky-700"
                  >
                    Pick Globe
                  </button>
                </div>
                <select
                  value={network.mapBackground?.provider ?? 'none'}
                  onChange={(e) => {
                    const provider = e.target.value as TrafficNetwork['mapBackground'] extends infer T ? T extends { provider: infer P } ? P : never : never;
                    setNetwork((n) => ({
                      ...n,
                      mapBackground: {
                        provider,
                        opacity: n.mapBackground?.opacity ?? 0.72,
                        originLat: n.mapBackground?.originLat ?? -24.6541,
                        originLng: n.mapBackground?.originLng ?? 25.9087,
                        showIn3D: n.mapBackground?.showIn3D ?? true,
                        laneScaleFactor: n.mapBackground?.laneScaleFactor ?? 1.0,
                      },
                    }));
                  }}
                  className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-[11px]"
                >
                  <option value="none">None (CAD Drafting Sheet)</option>
                  <option value="google_satellite">Google Satellite</option>
                  <option value="google_hybrid">Google Hybrid</option>
                  <option value="google_roadmap">Google Roadmap</option>
                  <option value="osm">OpenStreetMap</option>
                  <option value="satellite">Esri Satellite</option>
                </select>
                {network.mapBackground && network.mapBackground.provider !== 'none' && (
                  <>
                    <div className="space-y-0.5">
                      <div className="flex justify-between text-[10px]">
                        <span>Opacity</span>
                        <span>{Math.round((network.mapBackground.opacity ?? 0.72) * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min={0.1}
                        max={1}
                        step={0.05}
                        value={network.mapBackground.opacity ?? 0.72}
                        onChange={(e) =>
                          setNetwork((n) => ({
                            ...n,
                            mapBackground: { ...n.mapBackground!, opacity: Number(e.target.value) },
                          }))
                        }
                        className="w-full"
                      />
                    </div>
                    <label className="flex items-center gap-1.5 text-[10.5px] text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={network.mapBackground.showIn3D !== false}
                        onChange={(e) =>
                          setNetwork((n) => ({
                            ...n,
                            mapBackground: { ...n.mapBackground!, showIn3D: e.target.checked },
                          }))
                        }
                      />
                      Show Map in 3D View
                    </label>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Collapsible LOS & Site Display Modes Menu */}
          <div className="relative">
            <button
              onClick={() => setTopDropdown((d) => (d === 'los' ? 'none' : 'los'))}
              className={`flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-semibold ${
                losMode
                  ? 'border-emerald-700 bg-emerald-600 text-white shadow-sm'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <BarChart3 className="h-3.5 w-3.5" />
              <span>LOS ▾</span>
            </button>
            {topDropdown === 'los' && (
              <div className="absolute top-9 left-0 z-50 w-52 space-y-1 rounded-lg border border-slate-200 bg-white p-1.5 text-xs shadow-xl">
                {([
                  ['off', 'Live Vehicles (Overlay Off)'],
                  ['los', 'Per-Lane LOS (A–F)'],
                  ['approach', 'Approach LOS & Delay'],
                  ['lane', 'Lane Summary (Flow|v/c|LOS)'],
                  ['movement', 'Movement Arrows & LOS'],
                  ['lane_flows', 'Lane Flows (veh/h)'],
                  ['lane_util', 'Lane Utilization (%)'],
                  ['demand_arrival', 'Demand & Arrival (vph)'],
                ] as [SiteDisplayMode, string][]).map(([mode, lbl]) => (
                  <button
                    key={mode}
                    onClick={() => { setSiteDisplayMode(mode); setTopDropdown('none'); }}
                    className={`block w-full rounded px-2 py-1 text-left text-[11px] font-medium ${
                      siteDisplayMode === mode ? 'bg-emerald-700 text-white' : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Collapsible Canvas Layers & View Controls (Replaces Bottom-Right Canvas Bar) */}
          <div className="relative">
            <button
              onClick={() => setTopDropdown((d) => (d === 'layers' ? 'none' : 'layers'))}
              className="flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Signpost className="h-3.5 w-3.5 text-emerald-700" />
              <span>Layers ▾</span>
            </button>
            {topDropdown === 'layers' && (
              <div className="absolute top-9 right-0 z-50 w-52 space-y-1.5 rounded-lg border border-slate-200 bg-white p-2.5 text-xs shadow-xl">
                {([
                  ['Street Names', showStreetNames, handleToggleStreetNames],
                  ['CAD Grid', showGrid2D, () => setShowGrid2D((v) => !v)],
                  ['Lane Arrows', showArrows2D, () => setShowArrows2D((v) => !v)],
                  ['Queue Highlights', showQueueBars2D, () => setShowQueueBars2D((v) => !v)],
                  ['Intersection LOS Tags', showLabels2D, () => setShowLabels2D((v) => !v)],
                  ['Conflict Points', showConflicts2D, () => setShowConflicts2D((v) => !v)],
                  ['Model Audit Flags', showErrors2D, () => setShowErrors2D((v) => !v)],
                ] as const).map(([lbl, active, toggle]) => (
                  <label key={lbl} className="flex items-center justify-between text-[11px] text-slate-700 cursor-pointer">
                    <span>{lbl}</span>
                    <input type="checkbox" checked={active} onChange={toggle} />
                  </label>
                ))}
                <div className="border-t border-slate-100 pt-1.5 flex gap-1">
                  <button
                    onClick={() => { setNetworkVersion((v) => v + 1); setTopDropdown('none'); }}
                    className="flex-1 rounded border border-slate-200 py-1 text-[10.5px] font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Zoom to Project
                  </button>
                  <button
                    onClick={handleCycleTimeOfDay}
                    className="rounded border border-slate-200 px-2 py-1 text-[10.5px] font-medium text-slate-700 hover:bg-slate-50"
                  >
                    {(network.timeOfDay ?? 'day').toUpperCase()}
                  </button>
                </div>
              </div>
            )}
          </div>

          <button
            onClick={() => {
              const nextMode: VehicleColorMode = network.colorMode === 'random' ? 'realistic' : 'random';
              setNetwork((n) => ({ ...n, colorMode: nextMode }));
              handleRerandomizeColors(nextMode);
            }}
            className="hidden items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 whitespace-nowrap transition-colors hover:bg-slate-50 md:flex"
            title="Randomize vehicle colours"
          >
            <Shuffle className="h-3.5 w-3.5" />
            <span>Colours</span>
          </button>
        </div>


        {/* Zone 3: Playback, Variable Speed & Inspector Toggle */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            onClick={() => setPlaying((p) => !p)}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
              playing
                ? 'bg-slate-900 text-white hover:bg-slate-800'
                : 'bg-sky-600 text-white hover:bg-sky-700'
            }`}
            title="Play / Pause (Space)"
          >
            {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            <span>{playing ? 'Pause' : 'Run'}</span>
          </button>

          <button
            onClick={handleStepOnce}
            className="flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            title="Step +0.1s"
          >
            <StepForward className="h-3.5 w-3.5" />
          </button>

          <button
            onClick={handleResetSim}
            className="flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            title="Reset Simulation"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>

          <select
            value={simSpeed}
            onChange={(e) => setSimSpeed(Number(e.target.value))}
            className="font-mono-num h-8 rounded-md border border-slate-200 bg-white px-2 text-xs font-medium text-slate-800"
            title="Simulation Speed Multiplier"
          >
            {SPEED_OPTIONS.map((sp) => (
              <option key={sp} value={sp}>
                {sp}×
              </option>
            ))}
          </select>

          <button
            onClick={() => setInspectorOpen((v) => !v)}
            className="ml-1 flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            title="Toggle Inspector Panel (H)"
          >
            {inspectorOpen ? (
              <PanelRightClose className="h-4 w-4" />
            ) : (
              <PanelRightOpen className="h-4 w-4" />
            )}
          </button>
        </div>
      </header>

      {/* Main Workspace */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Tool Pallets (Road, Intersection, Auxiliary, Misc, Demand) */}
        {(viewMode === '2d' || viewMode === 'split') && (
          <LeftToolPallets
            activeTool={activeTool}
            activePlaceable={activePlaceable}
            network={network}
            onSetTool={setActiveTool}
            onSelectPlaceable={setActivePlaceable}
            onUpdateNetwork={(updater) => setNetwork(updater)}
            onOpenDemand={() => { setInspectorTab('demand'); setInspectorOpen(true); }}
            onOpenInterchange={handleAddInterchange}
            onOpenProperties={() => { setInspectorTab('network'); setInspectorOpen(true); }}
            onAutoIslands={() => {
              const target = selection?.kind === 'node' ? selection.id : network.nodes.find((n) => n.controlType !== 'external')?.id;
              if (target) handleAutoIslands(target);
            }}
            onAutoLandscape={handleAutoLandscape}
            onAddSlipLane={() => handleAddSlipLane()}
            onOpenCrossSection={() => {
              const rid = selection?.kind === 'road' ? selection.id : network.roads[0]?.id;
              if (rid) setCrossSectionRoadId(rid);
            }}
          />
        )}

        {/* Primary Canvas Area */}
        <main className="relative flex min-w-0 flex-1 overflow-hidden">
          {viewMode === '2d' && (
            <Viewport2D
              simRef={simRef}
              snapshotRef={snapshotRef}
              activeTool={activeTool}
              activePlaceable={activePlaceable}
              riverDraftPoints={riverDraftPoints}
              selection={selection}
              selections={selections}
              onSelect={setSelection}
              onMultiSelect={setSelections}
              onMoveMultiple={handleMoveMultiple}
              onUpdateRoad={handleUpdateRoad}
              onUpdateNode={handleUpdateNode}
              onUpdateIsland={handleUpdateIsland}
              onUpdateAsset={handleUpdateAsset}
              onUpdateRiver={handleUpdateRiver}
              onRotateNode={handleRotateNode}
              onRotateRoad={handleRotateRoad}
              onDeleteTarget={handleDeleteTarget}
              onDeleteMultiple={handleDeleteMultiple}
              onAddNode={handleAddNode}
              onConnectRoad={handleConnectRoad}
              onSplitRoadAtPoint={handleSplitRoadAtPoint}
              onAutoSplitIntersections={handleSplitCrossings}
               onMoveRoad={handleMoveRoad}
              onMoveRoadEnd={handleMoveRoadEnd}
              onSelectLane={(roadId, dir, laneIndex) =>
                setNetwork((n) => ({ ...n, highlightedLane: { roadId, dir, laneIndex } }), false)
              }
              onAddIsland={handleAddIsland}
              onCycleMedian={handleCycleMedian}
              onMoveNode={handleMoveNode}
              onMoveIsland={handleMoveIsland}
              onPlaceItem={handlePlaceItem}
              onAddRiverPoint={handleAddRiverPoint}
              onMoveAsset={handleMoveAsset}
              onMoveProp={handleMoveProp}
              onUpdateProp={handleUpdateProp}
              onAddSlipLane={handleAddSlipLane}
              onOpenCrossSection={(rid) => setCrossSectionRoadId(rid)}
              onMoveStopLine={handleMoveStopLine}
              onInsertSplicePoint={handleInsertSplicePoint}
              onMoveSplicePoint={handleMoveSplicePoint}
              onDeleteSplicePoint={handleDeleteSplicePoint}
                            networkVersion={networkVersion}
              losMode={losMode}
              siteDisplayMode={siteDisplayMode}
              showStreetNames={showStreetNames}
              showConnectors={showConnectors}
              showGrid={showGrid2D}
              showArrows={showArrows2D}
              showQueueBars={showQueueBars2D}
              showLabels={showLabels2D}
              showConflicts={showConflicts2D}
              showErrors={showErrors2D}
              onToggleStreetNames={handleToggleStreetNames}
            />

          )}

          {viewMode === '3d' && (
            <Viewport3D
              simRef={simRef}
              snapshotRef={snapshotRef}
              onSelect={setSelection}
              timeOfDay={network.timeOfDay ?? 'day'}
              onChangeTimeOfDay={handleSetTimeOfDay}
              losMode={losMode}
              siteDisplayMode={siteDisplayMode}
              showStreetNames={showStreetNames}
              onToggleStreetNames={handleToggleStreetNames}
            />
          )}

          {viewMode === 'split' && (
            <div className="grid h-full w-full grid-cols-2 divide-x divide-slate-300">
              <Viewport2D
                simRef={simRef}
                snapshotRef={snapshotRef}
                activeTool={activeTool}
                activePlaceable={activePlaceable}
                riverDraftPoints={riverDraftPoints}
                selection={selection}
                selections={selections}
                onSelect={setSelection}
                onMultiSelect={setSelections}
                onMoveMultiple={handleMoveMultiple}
                onUpdateRoad={handleUpdateRoad}
                onUpdateNode={handleUpdateNode}
                onUpdateIsland={handleUpdateIsland}
                onUpdateAsset={handleUpdateAsset}
                onUpdateRiver={handleUpdateRiver}
                onRotateNode={handleRotateNode}
                onRotateRoad={handleRotateRoad}
                onDeleteTarget={handleDeleteTarget}
                onDeleteMultiple={handleDeleteMultiple}
                onAddNode={handleAddNode}
                onConnectRoad={handleConnectRoad}
                onSplitRoadAtPoint={handleSplitRoadAtPoint}
                onAutoSplitIntersections={handleSplitCrossings}
                                onMoveRoad={handleMoveRoad}
                onMoveRoadEnd={handleMoveRoadEnd}
                onSelectLane={(roadId, dir, laneIndex) =>
                  setNetwork((n) => ({ ...n, highlightedLane: { roadId, dir, laneIndex } }), false)
                }
                onAddIsland={handleAddIsland}
                onCycleMedian={handleCycleMedian}
                onMoveNode={handleMoveNode}
                onMoveIsland={handleMoveIsland}

                onPlaceItem={handlePlaceItem}
                onAddRiverPoint={handleAddRiverPoint}
                onMoveAsset={handleMoveAsset}
                onMoveProp={handleMoveProp}
                onUpdateProp={handleUpdateProp}
                onAddSlipLane={handleAddSlipLane}
                onOpenCrossSection={(rid) => setCrossSectionRoadId(rid)}
                onMoveStopLine={handleMoveStopLine}
                onInsertSplicePoint={handleInsertSplicePoint}
                onMoveSplicePoint={handleMoveSplicePoint}
                onDeleteSplicePoint={handleDeleteSplicePoint}
                onUpdateConnector={(ov) =>
                  setNetwork((prev) => {
                    const list = [...(prev.connectorOverrides || [])];
                    const idx = list.findIndex((x) => x.id === ov.id);
                    if (idx >= 0) list[idx] = ov;
                    else list.push(ov);
                    return { ...prev, connectorOverrides: list };
                  })
                }
                onResetConnector={(id) =>
                  setNetwork((prev) => ({
                    ...prev,
                    connectorOverrides: (prev.connectorOverrides || []).filter((x) => x.id !== id),
                  }))
                }
                onRestoreNodeConnectors={(nodeId) =>
                  setNetwork((prev) => ({
                    ...prev,
                    connectorOverrides: (prev.connectorOverrides || []).filter((x) => x.nodeId !== nodeId),
                  }))
                }
                                networkVersion={networkVersion}
                losMode={losMode}
                siteDisplayMode={siteDisplayMode}
                showStreetNames={showStreetNames}
                showConnectors={showConnectors}
                showGrid={showGrid2D}
                showArrows={showArrows2D}
                showQueueBars={showQueueBars2D}
                showLabels={showLabels2D}
                showConflicts={showConflicts2D}
                showErrors={showErrors2D}
                onToggleStreetNames={handleToggleStreetNames}
              />

              <Viewport3D
                simRef={simRef}
                snapshotRef={snapshotRef}
                onSelect={setSelection}
                timeOfDay={network.timeOfDay ?? 'day'}
                onChangeTimeOfDay={handleSetTimeOfDay}
                losMode={losMode}
                siteDisplayMode={siteDisplayMode}
                showStreetNames={showStreetNames}
                onToggleStreetNames={handleToggleStreetNames}
              />
            </div>
          )}

          {/* Variable Site Display Legend (visible when any display mode is active) */}
          {losMode && (
            <div className="absolute bottom-13 left-3 flex flex-col gap-1 rounded-lg border border-slate-300 bg-white/95 px-3 py-2 text-[11px] shadow-sm">
              <div className="flex items-center justify-between gap-4">
                <span className="font-semibold text-slate-800">
                  {siteDisplayMode === 'lane_flows'
                    ? 'Lane Flows (veh/h)'
                    : siteDisplayMode === 'lane_util'
                      ? 'Lane Utilization (%)'
                      : siteDisplayMode === 'demand_arrival'
                        ? 'Demand & Arrival (vph)'
                        : siteDisplayMode === 'approach'
                          ? 'Approach Display (LOS)'
                          : siteDisplayMode === 'movement' || siteDisplayMode === 'movement_flows'
                            ? 'Movement Flows & LOS'
                            : siteDisplayMode === 'lane'
                              ? 'Lane Display (flow|v/c|LOS)'
                              : 'Per-Lane LOS (s/veh)'}
                </span>
                <button
                  onClick={() => setSiteDisplayMode('off')}
                  className="text-[10px] font-medium text-sky-700 hover:underline"
                >
                  Show vehicles
                </button>
              </div>
              {siteDisplayMode === 'lane_flows' ? (
                <>
                  <div className="h-2.5 w-52 rounded-sm bg-[linear-gradient(90deg,#0ea5e9_0%,#6366f1_40%,#f59e0b_75%,#dc2626_100%)]" />
                  <div className="flex justify-between font-mono-num text-[10px] font-semibold text-slate-600">
                    <span>Low</span>
                    <span>300</span>
                    <span>600</span>
                    <span>900+ vph</span>
                  </div>
                </>
              ) : siteDisplayMode === 'lane_util' ? (
                <>
                  <div className="h-2.5 w-52 rounded-sm bg-[linear-gradient(90deg,#10b981_0%,#0284c7_40%,#f59e0b_75%,#dc2626_100%)]" />
                  <div className="flex justify-between font-mono-num text-[10px] font-semibold text-slate-600">
                    <span>&lt;50%</span>
                    <span>65%</span>
                    <span>80%</span>
                    <span>95%+</span>
                  </div>
                </>
              ) : (
                <>
                  <div className="h-2.5 w-52 rounded-sm bg-[linear-gradient(90deg,#15803d_0%,#22c55e_14%,#84cc16_30%,#eab308_48%,#f97316_68%,#dc2626_86%,#9f1239_100%)]" />
                  <div className="flex justify-between font-mono-num text-[10px] font-semibold text-slate-600">
                    <span>A ≤10</span>
                    <span>B</span>
                    <span>C</span>
                    <span>D</span>
                    <span>E</span>
                    <span>F &gt;80</span>
                  </div>
                </>
              )}
            </div>
          )}

          {/* Compact Bottom-Left Live Readout (clean, unboxed typographic strip) */}
          <div className="absolute bottom-3 left-3 flex items-center gap-3 rounded-lg border border-slate-300 bg-white/95 px-3 py-1.5 text-xs shadow-sm">
            <span className="font-mono-num font-semibold text-slate-900">
              {formatClock(snapshot.simTime)}
            </span>
            {snapshot.simPhase && (
              <>
                <span className="text-slate-300">·</span>
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                    snapshot.simPhase === 'warmup'
                      ? 'bg-amber-100 text-amber-800'
                      : snapshot.simPhase === 'cooldown'
                        ? 'bg-sky-100 text-sky-800'
                        : 'bg-emerald-100 text-emerald-800'
                  }`}
                >
                  {snapshot.simPhase === 'warmup'
                    ? 'Warm-up'
                    : snapshot.simPhase === 'cooldown'
                      ? 'Cool-down'
                      : `Peak Q${snapshot.simPhaseSlice ?? 1}`}
                </span>
              </>
            )}
            <span className="text-slate-300">·</span>
            <span className="font-mono-num text-slate-700">
              {snapshot.activeVehicles} veh
            </span>
            <span className="text-slate-300">·</span>
            <span className="font-mono-num text-slate-700">
              {snapshot.avgDelaySec.toFixed(1)}s delay
            </span>
            <span className="text-slate-300">·</span>
            <span
              className="font-mono-num font-bold"
              style={{ color: losInfo.hex }}
            >
              LOS {snapshot.overallLOS}
            </span>
            {(snapshot.errors || []).length > 0 && (
              <>
                <span className="text-slate-300">·</span>
                <button
                  onClick={() => {
                    setInspectorTab('network');
                    setInspectorOpen(true);
                  }}
                  className="flex items-center gap-1 font-mono-num font-semibold text-rose-600 hover:underline"
                  title="Inspect flagged model errors"
                >
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {(snapshot.errors || []).length}
                </button>
              </>
            )}
          </div>
        </main>

        {/* Right Engineering Inspector */}
        {inspectorOpen && (
          <InspectorPanel
            tab={inspectorTab}
            onTabChange={setInspectorTab}
            network={network}
            snapshot={snapshot}
            selection={selection}
            selectedVehicle={selectedVehicle}
            manualVehicleId={manualVehicleId}
            onLoadPreset={handleLoadPreset}
            onChangeHandedness={handleChangeHandedness}
            onUpdateNetwork={(updater) => setNetwork(updater)}
            onUpdateRoad={handleUpdateRoad}
            onUpdateRoadSplice={handleUpdateRoadSplice}
            onSetActiveTool={setActiveTool}
            onUpdateNode={handleUpdateNode}
            onUpdateIsland={handleUpdateIsland}
            onDeleteSelected={handleDeleteSelected}
            onAddQuickIsland={handleAddQuickIsland}
            onAutoIslands={handleAutoIslands}
            onUpdateSignalPlan={handleUpdateSignalPlan}
            onOptimizeWebster={handleOptimizeWebster}
            onRerandomizeColors={handleRerandomizeColors}
            onSpawnCustomVehicle={handleSpawnCustomVehicle}
            onToggleManualVehicle={handleToggleManualVehicle}
            onCustomizeVehicle={handleCustomizeVehicle}
            onExportJSON={handleExportJSON}
            onImportJSON={handleImportJSON}
            onExportCSV={handleExportCSV}
            onExportKML={handleExportKML}
            onExportKMZ={handleExportKMZ}
            onSplitCrossings={handleSplitCrossings}
            onFocusError={handleFocusError}
            activeTool={activeTool}
            activePlaceable={activePlaceable}
            riverDraftCount={riverDraftPoints.length}
            onSelectPlaceable={setActivePlaceable}
            onFinishRiver={handleFinishRiver}
            onCancelRiver={handleCancelRiver}
            onAutoLandscape={handleAutoLandscape}
            onAddRiver={handleAddRiver}
            onAddInterchange={handleAddInterchange}
            onUpdateAsset={handleUpdateAsset}
            onUpdateProp={handleUpdateProp}
            onUpdateRiver={handleUpdateRiver}
            siteDisplayMode={siteDisplayMode}
            onChangeSiteDisplayMode={setSiteDisplayMode}
            onOpenGlobePicker={() => setGlobePickerOpen(true)}
            onAddSlipLane={handleAddSlipLane}
            onOpenCrossSection={(rid) => setCrossSectionRoadId(rid)}
            onUpdateConnector={(ov) =>
              setNetwork((prev) => {
                const list = [...(prev.connectorOverrides || [])];
                const idx = list.findIndex((x) => x.id === ov.id);
                if (idx >= 0) list[idx] = ov;
                else list.push(ov);
                return { ...prev, connectorOverrides: list };
              })
            }
            onResetConnector={(id) =>
              setNetwork((prev) => ({
                ...prev,
                connectorOverrides: (prev.connectorOverrides || []).filter((x) => x.id !== id),
              }))
            }
            onRestoreNodeConnectors={(nodeId) =>
              setNetwork((prev) => ({
                ...prev,
                connectorOverrides: (prev.connectorOverrides || []).filter((x) => x.nodeId !== nodeId),
              }))
            }
          />
        )}
      </div>

            {saveModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-sm space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-2xl">
            <div className="text-sm font-bold text-slate-900">Save CorSim Project</div>
            <p className="text-xs text-slate-500">
              Give your project a name before saving to disk and browser storage.
            </p>
            <input
              type="text"
              autoFocus
              value={saveNameInput}
              onChange={(e) => setSaveNameInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') performSaveProject(saveNameInput);
                if (e.key === 'Escape') setSaveModalOpen(false);
              }}
              placeholder="e.g. Ramotswa Main Corridor"
              className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-900 focus:border-sky-600 focus:outline-none"
            />
            <div className="flex justify-end gap-2 pt-1">
              <button
                onClick={() => setSaveModalOpen(false)}
                className="rounded-md border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                onClick={() => performSaveProject(saveNameInput)}
                className="rounded-md bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700"
              >
                Save Project
              </button>
            </div>
          </div>
        </div>
      )}

      <GlobeLocationModal
        open={globePickerOpen}

        config={
          network.mapBackground ?? {
            provider: 'google_satellite',
            opacity: 0.78,
            originLat: -24.6541,
            originLng: 25.9087,
            showIn3D: true,
            laneScaleFactor: 1.0,
          }
        }
        onClose={() => setGlobePickerOpen(false)}
        onApply={(next) => {
          setNetwork((prev) => ({ ...prev, mapBackground: next }));
          setGlobePickerOpen(false);
        }}
      />

      {crossSectionRoadId && (() => {
        const road = network.roads.find((r) => r.id === crossSectionRoadId);
        if (!road) return null;
        return (
          <CrossSectionModal
            road={road}
            network={network}
            onUpdateRoad={(patch) => handleUpdateRoad(road.id, patch)}
            onClose={() => setCrossSectionRoadId(null)}
          />
        );
      })()}

      {toastMsg && (
        <div className="fixed top-14 left-1/2 z-50 -translate-x-1/2 rounded-lg border border-emerald-200 bg-emerald-950/95 px-4 py-2 text-xs font-medium text-emerald-100 shadow-xl">
          {toastMsg}
        </div>
      )}
    </div>
  );
}
