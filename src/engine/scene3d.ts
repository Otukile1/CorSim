import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  computeBellMouthContour,
  getBusBayExtraAt,
  getBusStopBayPoints,
  getIslandPolygonPoints,
  getLaneAllowedMovements,
  getLaneArrowCode,
  getLaneLateralOffset,
  getMedianHalfAtT,
  getMedianProfileSamples,
  getNodeClearance,
  getPolygonBounds,
  getRoadBusBaySpans,
  getRoadOuterEdgeDistance,
  getRoadSliceSamples,
  getRoadSliceSamplesWithBays,
  LaneArrowCode,
  RoadBusBaySpan,
  RoadGeometry,
  roadLaneLat,
  roadLaneToWorld,
  sampleRoadAt,
} from './geometry';
import { getRoadElevationAt, getRoadLaneLayout } from './world';
import { BUILDING_META, getPropContourLocal, getPropDimensions, getPropFenceLoop, isBuildingType } from './propShapes';
import { TrafficSimulation } from './simulation';
import { LOS_COLORS, VEHICLE_CLASSES } from '../data/presets';
import { getRoadTexture3D, getSignTexture3D, getStandardLineColors } from './textures';
import { buildMapGroundCanvas3D } from './mapTiles';
import {
  AnimalState,
  EnvProp,
  FenceStyle,
  IntersectionNode,
  PedestrianState,
  RiverPath,
  RoadStandard,
  SimulationSnapshot,
  SiteDisplayMode,
  StreetAsset,
  TrafficIsland,
  VehicleState,
} from '../types/traffic';

export type Camera3DPreset = 'iso' | 'overhead' | 'street' | 'follow';
export type LightingMood = 'daylight' | 'golden' | 'dusk' | 'night';

// Reusable scratch math objects (zero GC in frame loop)
const _camGoalPos = new THREE.Vector3();
const _camGoalTarget = new THREE.Vector3();
const _pointer = new THREE.Vector2();

function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

function createAsphaltTexture(maxAniso: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#333944';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 6500; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const v = 40 + Math.floor(Math.random() * 32);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
    ctx.fillRect(x, y, 2, 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 8);
  tex.anisotropy = maxAniso;
  return tex;
}

function createGrassTexture(maxAniso: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#a3b393';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4500; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const g = 160 + Math.floor(Math.random() * 28);
    ctx.fillStyle = `rgb(${g - 18},${g + 4},${g - 32})`;
    ctx.fillRect(x, y, 3, 3);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(36, 36);
  tex.anisotropy = maxAniso;
  return tex;
}

function createFacadeTexture(baseHex: string, maxAniso: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.28)';
  for (let y = 10; y < 120; y += 22) {
    for (let x = 10; x < 120; x += 22) {
      ctx.fillRect(x, y, 12, 14);
      ctx.fillStyle = 'rgba(226, 232, 240, 0.22)';
      ctx.fillRect(x + 1, y + 1, 5, 12);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.28)';
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

function createTreeGroup(scale = 1.0, seed = 0): THREE.Group {
  const g = new THREE.Group();
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.92, metalness: 0.0 });
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18 * scale, 0.28 * scale, 2.2 * scale, 7), trunkMat);
  trunk.position.y = 1.1 * scale;
  trunk.castShadow = true;
  g.add(trunk);

  const hueShift = (seed % 3) * 0x060902;
  const leafDark = new THREE.MeshStandardMaterial({ color: 0x3b6e22 + hueShift, roughness: 0.85, metalness: 0.0 });
  const leafLight = new THREE.MeshStandardMaterial({ color: 0x558b2f + hueShift, roughness: 0.82, metalness: 0.0 });

  const c1 = new THREE.Mesh(new THREE.DodecahedronGeometry(1.55 * scale, 0), leafDark);
  c1.position.y = 2.9 * scale;
  c1.scale.set(1.0, 0.82, 1.0);
  c1.castShadow = true;
  g.add(c1);

  const c2 = new THREE.Mesh(new THREE.DodecahedronGeometry(1.15 * scale, 0), leafLight);
  c2.position.set(0.55 * scale, 3.55 * scale, 0.35 * scale);
  c2.castShadow = true;
  g.add(c2);

  const c3 = new THREE.Mesh(new THREE.DodecahedronGeometry(1.0 * scale, 0), leafLight);
  c3.position.set(-0.5 * scale, 3.35 * scale, -0.4 * scale);
  g.add(c3);

  return g;
}

interface VehicleMeshEntry {
  group: THREE.Group;
  bodyMats: THREE.MeshStandardMaterial[];
  brakeMat: THREE.MeshStandardMaterial;
  leftLightbar?: THREE.MeshStandardMaterial;
  rightLightbar?: THREE.MeshStandardMaterial;
  selectRing: THREE.Mesh;
  headlightBeams: THREE.Mesh[];
  baseL: number;
  baseW: number;
  baseH: number;
}

interface SignalHeadEntry {
  nodeId: string;
  roadId: string;
  redMat: THREE.MeshStandardMaterial;
  yellowMat: THREE.MeshStandardMaterial;
  greenMat: THREE.MeshStandardMaterial;
}

export class TrafficScene3D {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private isSoftwareGl: boolean;

  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private rimLight: THREE.DirectionalLight;

  private staticGroup = new THREE.Group();
  private contextGroup = new THREE.Group();
  private vehicleGroup = new THREE.Group();
  private lifeGroup = new THREE.Group();
  private errorGroup = new THREE.Group();
  private losGroup = new THREE.Group();
  private streetNamesGroup = new THREE.Group();
  private skyNightGroup = new THREE.Group();
  private losMode = false;
  private showStreetNames = false;
  private siteDisplayMode: SiteDisplayMode = 'off';
  private losLaneMats = new Map<string, THREE.MeshBasicMaterial>();
  private vehicleMeshes = new Map<number, VehicleMeshEntry>();
  private pedMeshes = new Map<number, { group: THREE.Group; legL: THREE.Mesh; legR: THREE.Mesh }>();
  private animalMeshes = new Map<number, { group: THREE.Group; extra?: THREE.Object3D[] }>();
  private lampMats: THREE.MeshStandardMaterial[] = [];
  private lampPoolMats: THREE.MeshBasicMaterial[] = [];
  private buildingMats: THREE.MeshStandardMaterial[] = [];
  private signalHeads: SignalHeadEntry[] = [];
  private currentMood: LightingMood = 'daylight';
  private activeErrorHash = '';
  private activeMapKey = '';
  private mapGroundMesh: THREE.Mesh | null = null;
  private grassGroundMat!: THREE.MeshStandardMaterial;
  private headlightBeamMat!: THREE.MeshBasicMaterial;

  private asphaltTex: THREE.CanvasTexture;
  private grassTex: THREE.CanvasTexture;
  private facadeTextures: THREE.CanvasTexture[];
  private arrowMaterials = new Map<LaneArrowCode, THREE.MeshBasicMaterial>();

  private sharedGlassMat: THREE.MeshPhysicalMaterial;
  private sharedTireMat: THREE.MeshStandardMaterial;
  private sharedRimMat: THREE.MeshStandardMaterial;
  private sharedHeadlightMat: THREE.MeshStandardMaterial;
  private sharedWhiteMat: THREE.MeshStandardMaterial;
  private sharedTrailerMat: THREE.MeshStandardMaterial;
  private sharedRingMat: THREE.MeshBasicMaterial;
  private sharedSelectManualMat: THREE.MeshBasicMaterial;

  private activeNetworkHash = '';
  private activeNetworkId = '';
  private cameraPresetGoal: { pos: THREE.Vector3; target: THREE.Vector3 } | null = null;
  private followMode = false;
  private hasAutoFramed = false;
  private billboardTexCache = new Map<string, THREE.CanvasTexture>();
  private raycaster = new THREE.Raycaster();
  private onSelectVehicle?: (id: number | null) => void;
  private frameId = 0;
  private disposed = false;

  constructor(container: HTMLElement, onSelectVehicle?: (id: number | null) => void) {
    this.container = container;
    this.onSelectVehicle = onSelectVehicle;
    this.isSoftwareGl = detectSoftwareGl();

        this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
      logarithmicDepthBuffer: true,
    });

    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const width = Math.max(100, container.clientWidth);
    const height = Math.max(100, container.clientHeight);
    this.renderer.setSize(width, height);
    container.innerHTML = '';
    container.appendChild(this.renderer.domElement);

        this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xdce6f2);
    this.scene.fog = new THREE.Fog(0xdce6f2, 1400, 4500);

    // Mandatory RoomEnvironment IBL
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(45, width / height, 0.5, 12000);
    this.camera.position.set(58, 52, 66);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.08;
    this.controls.screenSpacePanning = false;
    this.controls.panSpeed = 1.15;
    this.controls.mouseButtons = {
      LEFT: THREE.MOUSE.ROTATE,
      MIDDLE: THREE.MOUSE.PAN,
      RIGHT: THREE.MOUSE.PAN,
    };
    this.controls.maxPolarAngle = Math.PI * 0.485;
    this.controls.minDistance = 5;
    this.controls.maxDistance = 3500;
    this.controls.target.set(0, 0, 0);
    this.controls.addEventListener('start', () => {
      this.cameraPresetGoal = null;
      this.followMode = false;
    });

    // 3-point warm/cool outdoor studio rig
    this.hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x6b7280, 0.95);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff4dc, 2.0);
    this.sunLight.position.set(65, 110, 55);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.width = 2048;
    this.sunLight.shadow.mapSize.height = 2048;
    this.sunLight.shadow.camera.left = -120;
    this.sunLight.shadow.camera.right = 120;
    this.sunLight.shadow.camera.top = 120;
    this.sunLight.shadow.camera.bottom = -120;
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 280;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.03;
    this.scene.add(this.sunLight);

    this.rimLight = new THREE.DirectionalLight(0xbcd4f5, 0.55);
    this.rimLight.position.set(-70, 45, -60);
    this.scene.add(this.rimLight);

    // Procedural PBR Textures
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.asphaltTex = createAsphaltTexture(maxAniso);
    this.grassTex = createGrassTexture(maxAniso);
    this.facadeTextures = [
      createFacadeTexture('#d5dbe3', maxAniso),
      createFacadeTexture('#e2dcd2', maxAniso),
      createFacadeTexture('#c9d2dc', maxAniso),
    ];

    // Shared Materials
    this.sharedGlassMat = new THREE.MeshPhysicalMaterial({
      color: 0x1e293b,
      roughness: 0.12,
      metalness: 0.2,
      clearcoat: 1.0,
      clearcoatRoughness: 0.1,
    });
    this.sharedTireMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.9, metalness: 0.05 });
    this.sharedRimMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.28, metalness: 0.85 });
    this.sharedHeadlightMat = new THREE.MeshStandardMaterial({
      color: 0xfef9c3,
      emissive: 0xfef08a,
      emissiveIntensity: 0.85,
      roughness: 0.2,
    });
    this.sharedWhiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.55, metalness: 0.05 });
    this.sharedTrailerMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.52, metalness: 0.15 });
    this.sharedRingMat = new THREE.MeshBasicMaterial({ color: 0x2563eb, side: THREE.DoubleSide });
    this.sharedSelectManualMat = new THREE.MeshBasicMaterial({ color: 0x0ea5e9, side: THREE.DoubleSide });
    this.headlightBeamMat = new THREE.MeshBasicMaterial({
      color: 0xfef9c3,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });

    // Night sky starfield & moon (shown at dusk/night)
    const starCount = 1100;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const u = Math.random();
      const v = Math.random();
      const theta = u * Math.PI * 2;
      const phi = Math.acos(0.08 + v * 0.92); // upper hemisphere
      const rad = 390 + Math.random() * 40;
      starPos[i * 3] = rad * Math.sin(phi) * Math.cos(theta);
      starPos[i * 3 + 1] = rad * Math.cos(phi);
      starPos[i * 3 + 2] = rad * Math.sin(phi) * Math.sin(theta);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    const starMat = new THREE.PointsMaterial({
      color: 0xe2e8f0,
      size: 1.9,
      sizeAttenuation: false,
      fog: false,
      transparent: true,
      opacity: 0.92,
    });
    const stars = new THREE.Points(starGeo, starMat);
    this.skyNightGroup.add(stars);

    const moon = new THREE.Mesh(
      new THREE.SphereGeometry(9, 16, 16),
      new THREE.MeshBasicMaterial({ color: 0xfef9c3, fog: false }),
    );
    moon.position.set(-190, 210, -240);
    this.skyNightGroup.add(moon);
    this.skyNightGroup.visible = false;
    this.scene.add(this.skyNightGroup);

    // Ground plane extending to horizon fog
    this.grassGroundMat = new THREE.MeshStandardMaterial({
      map: this.grassTex,
      roughness: 0.96,
      metalness: 0.0,
    });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(8000, 8000), this.grassGroundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.02;
    ground.receiveShadow = true;
    this.scene.add(ground);

    this.scene.add(this.contextGroup);
    this.scene.add(this.staticGroup);
    this.scene.add(this.vehicleGroup);
    this.scene.add(this.lifeGroup);
    this.scene.add(this.errorGroup);
    this.losGroup.visible = false;
    this.scene.add(this.losGroup);
    this.streetNamesGroup.visible = false;
    this.scene.add(this.streetNamesGroup);

    this.renderer.domElement.addEventListener('pointerdown', this.handlePointerDown);
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }
  }

  private handlePointerDown = (ev: PointerEvent) => {
    if (!this.onSelectVehicle || ev.button !== 0) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    _pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    _pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(_pointer, this.camera);
    const meshes: THREE.Object3D[] = [];
    for (const entry of this.vehicleMeshes.values()) {
      meshes.push(entry.group);
    }
    const hits = this.raycaster.intersectObjects(meshes, true);
    if (hits.length > 0) {
      let cur: THREE.Object3D | null = hits[0].object;
      while (cur) {
        if (cur.userData && typeof cur.userData.vehicleId === 'number') {
          this.onSelectVehicle(cur.userData.vehicleId);
          return;
        }
        cur = cur.parent;
      }
    }
  };

  public setLightingMood(mood: LightingMood): void {
    if (this.currentMood === mood && this.skyNightGroup.visible === (mood === 'night' || mood === 'dusk')) {
      // still update dynamically if needed
    }
    this.currentMood = mood;
    const isNight = mood === 'night';
    const isDusk = mood === 'dusk';
    const lampIntensity = isNight ? 5.2 : isDusk ? 3.4 : mood === 'golden' ? 1.4 : 0.15;
    for (const m of this.lampMats) m.emissiveIntensity = lampIntensity;
    for (const pm of this.lampPoolMats) pm.opacity = isNight ? 0.34 : isDusk ? 0.18 : 0.0;
    for (const bm of this.buildingMats) {
      bm.emissive.setHex(isNight ? 0x334155 : isDusk ? 0x1e293b : 0x000000);
      bm.emissiveIntensity = isNight ? 0.35 : isDusk ? 0.16 : 0.0;
    }
    this.skyNightGroup.visible = isNight || isDusk;
    this.sharedHeadlightMat.emissiveIntensity = isNight ? 3.6 : isDusk ? 2.2 : 0.85;
    this.headlightBeamMat.opacity = isNight ? 0.2 : isDusk ? 0.09 : 0.0;

    if (mood === 'daylight') {
      this.scene.background = new THREE.Color(0xdce6f2);
      this.scene.fog = new THREE.Fog(0xdce6f2, 1400, 4500);
      this.sunLight.color.setHex(0xfff4dc);
      this.sunLight.intensity = 2.0;
      this.sunLight.position.set(65, 110, 55);
      this.hemiLight.color.setHex(0xdbeafe);
      this.hemiLight.groundColor.setHex(0x6b7280);
      this.hemiLight.intensity = 0.95;
      this.grassGroundMat.color.setHex(0xffffff);
      this.renderer.toneMappingExposure = 1.08;
    } else if (mood === 'golden') {
      this.scene.background = new THREE.Color(0xebd4b7);
      this.scene.fog = new THREE.Fog(0xebd4b7, 1400, 4500);
      this.sunLight.color.setHex(0xffbe7b);
      this.sunLight.intensity = 2.35;
      this.sunLight.position.set(95, 38, 60);
      this.hemiLight.color.setHex(0xfde68a);
      this.hemiLight.groundColor.setHex(0x4b5563);
      this.hemiLight.intensity = 0.72;
      this.grassGroundMat.color.setHex(0xffe8cc);
      this.renderer.toneMappingExposure = 1.02;
    } else if (mood === 'dusk') {
      this.scene.background = new THREE.Color(0x1b2436);
      this.scene.fog = new THREE.Fog(0x1b2436, 1400, 4500);
      this.sunLight.color.setHex(0x93c5fd);
      this.sunLight.intensity = 0.65;
      this.sunLight.position.set(-50, 70, 50);
      this.hemiLight.color.setHex(0x334155);
      this.hemiLight.groundColor.setHex(0x0f172a);
      this.hemiLight.intensity = 0.55;
      this.grassGroundMat.color.setHex(0x64748b);
      this.renderer.toneMappingExposure = 1.15;
    } else {
      // Deep night mode with stars, moon, glowing street lamps & headlights
      this.scene.background = new THREE.Color(0x050914);
      this.scene.fog = new THREE.Fog(0x050914, 1400, 4500);
      this.sunLight.color.setHex(0x60a5fa);
      this.sunLight.intensity = 0.34;
      this.sunLight.position.set(-80, 95, -90);
      this.hemiLight.color.setHex(0x1e293b);
      this.hemiLight.groundColor.setHex(0x020617);
      this.hemiLight.intensity = 0.42;
      this.grassGroundMat.color.setHex(0x283548);
      this.renderer.toneMappingExposure = 1.24;
    }
  }

  public fitToNetwork(sim: TrafficSimulation, instant = false): void {
    const nodes = sim.network.nodes;
    const props = sim.network.envProps || [];
    if (nodes.length === 0 && props.length === 0) return;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const n of nodes) {
      if (n.x < minX) minX = n.x;
      if (n.x > maxX) maxX = n.x;
      if (n.z < minZ) minZ = n.z;
      if (n.z > maxZ) maxZ = n.z;
    }
    for (const p of props) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    }
    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    const span = Math.max(45, maxX - minX, maxZ - minZ);
    const dist = Math.min(620, Math.max(48, span * 1.15));
    const goalPos = new THREE.Vector3(cx + dist * 0.62, dist * 0.58, cz + dist * 0.72);
    const goalTarget = new THREE.Vector3(cx, 0, cz);
    if (instant) {
      this.camera.position.copy(goalPos);
      this.controls.target.copy(goalTarget);
      this.cameraPresetGoal = null;
      this.controls.update();
    } else {
      this.cameraPresetGoal = { pos: goalPos, target: goalTarget };
    }
  }

  public setCameraPreset(preset: Camera3DPreset, sim?: TrafficSimulation): void {
    this.followMode = preset === 'follow';
    if (preset === 'iso') {
      if (sim && (sim.network.nodes.length > 0 || (sim.network.envProps || []).length > 0)) {
        this.fitToNetwork(sim, false);
      } else {
        this.cameraPresetGoal = { pos: new THREE.Vector3(58, 52, 66), target: new THREE.Vector3(0, 0, 0) };
      }
    } else if (preset === 'overhead') {
      const target = this.controls.target.clone();
      this.cameraPresetGoal = { pos: new THREE.Vector3(target.x, 128, target.z + 12), target };
    } else if (preset === 'street') {
      const target = this.controls.target.clone();
      this.cameraPresetGoal = { pos: new THREE.Vector3(target.x + 24, 5.8, target.z + 18), target: new THREE.Vector3(target.x, 2.2, target.z) };
    }
  }

  public resize(): void {
    const w = Math.max(100, this.container.clientWidth);
    const h = Math.max(100, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  private computeNetworkHash(sim: TrafficSimulation): string {
    const n = sim.network;
    return JSON.stringify({
      id: n.id,
      h: n.handedness,
      std: n.standard ?? 'SADC',
      tod: n.timeOfDay ?? 'day',
      ls: n.mapBackground?.laneScaleFactor ?? 1,
      nodes: n.nodes.map((nd) => [
        nd.id, nd.x, nd.z, nd.controlType, nd.roundaboutRadius, nd.roundaboutLanes,
        nd.cornerRadius, nd.cornerStyle ?? 'bell_mouth', nd.tactileCurbs !== false,
        nd.legPriorities || {},
      ]),
      roads: n.roads.map((r) => [
        r.id, r.name, r.fromNodeId, r.toNodeId, r.lanesForward, r.lanesBackward, r.laneWidth, r.shoulderWidth,
        r.shoulderSide ?? 'both', r.medianShoulderWidth ?? 0, r.roadReserveWidth ?? 0,
        r.laneDividerStyle ?? 'broken',
        r.medianType, r.medianWidth, r.medianLandscaping, r.medianEndRadius, r.medianProfile || [],
        r.hasCrosswalkFrom, r.hasCrosswalkTo, r.pedestrianRamps !== false, r.hasSplitterFrom, r.hasSplitterTo,
        r.surfaceTexture ?? 'tarmac', r.stopLineOffsetFrom ?? 0, r.stopLineOffsetTo ?? 0,
        r.splicePoints || [], r.laneMovementsForward || [], r.laneMovementsBackward || [],
        r.laneConfigsForward || [], r.laneConfigsBackward || [],
        r.structureType || 'grade', r.elevation || 0, r.bridgeParapet,
        r.guardrailsLeft, r.guardrailsRight, r.streetLighting || 'none', r.lightingSpacing, r.stormDrains,
        r.sidewalksEnabled, r.sidewalkSide, r.sidewalkWidth, r.sidewalkLengthM, r.sidewalkStartM ?? 0, r.sidewalkOffsetM ?? 0,
        r.bikeLaneEnabled, r.bikeLaneSide, r.bikeLaneWidth, r.bikeLaneLengthM, r.bikeLaneBothSides, r.bikeLaneStartM ?? 0, r.bikeLaneOffsetM ?? 0,
        r.edgeFacilityOrder ?? 'cycle_first', r.facilityPlacement ?? 'outer',
        r.curbSide, r.medianSide, r.oneWay,
        r.nameOffsetX ?? 0, r.nameOffsetZ ?? 0, r.slipLaneSide ?? 'none', r.slipLaneLengthM ?? 0,
        r.slipLaneWidthM ?? 3.2, r.slipLaneAngleDeg ?? 20,
      ]),
      islands: n.islands,
      assets: n.assets || [],
      envProps: n.envProps || [],
      rivers: n.rivers || [],
    });
  }

  private getArrowMaterial(kind: LaneArrowCode): THREE.MeshBasicMaterial {
    const existing = this.arrowMaterials.get(kind);
    if (existing) return existing;
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, 128, 128);
    // Draw pointing toward +X (right of canvas), matching world heading=0 on rotated PlaneGeometry
    ctx.translate(64, 64);
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.86)';
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const hasT = kind === 'T' || kind === 'LT' || kind === 'RT' || kind === 'LTR';
    const hasL = kind === 'L' || kind === 'LT' || kind === 'LR' || kind === 'LTR';
    const hasR = kind === 'R' || kind === 'RT' || kind === 'LR' || kind === 'LTR';
    ctx.beginPath();
    ctx.moveTo(-44, 0);
    ctx.lineTo(hasT ? 22 : 8, 0);
    ctx.stroke();
    if (hasT) {
      ctx.beginPath();
      ctx.moveTo(12, 0);
      ctx.lineTo(44, 0);
      ctx.moveTo(26, -16);
      ctx.lineTo(44, 0);
      ctx.lineTo(26, 16);
      ctx.stroke();
    }
    if (hasL) {
      ctx.beginPath();
      ctx.moveTo(-6, 0);
      ctx.quadraticCurveTo(6, -6, 6, -34);
      ctx.moveTo(-9, -20);
      ctx.lineTo(6, -34);
      ctx.lineTo(21, -20);
      ctx.stroke();
    }
    if (hasR) {
      ctx.beginPath();
      ctx.moveTo(-6, 0);
      ctx.quadraticCurveTo(6, 6, 6, 34);
      ctx.moveTo(-9, 20);
      ctx.lineTo(6, 34);
      ctx.lineTo(21, 20);
      ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
    });
    this.arrowMaterials.set(kind, mat);
    return mat;
  }

  private rebuildStaticWorld(sim: TrafficSimulation): void {
    // Dispose old meshes cleanly
    const clearGroup = (grp: THREE.Group) => {
      grp.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          const m = obj.material;
          if (Array.isArray(m)) m.forEach((mm) => mm.dispose());
        }
      });
      grp.clear();
    };
    clearGroup(this.staticGroup);
    clearGroup(this.contextGroup);
    this.losGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        const m = obj.material;
        if (Array.isArray(m)) m.forEach((mm) => mm.dispose());
        else m.dispose();
      }
    });
    this.losGroup.clear();
    this.losLaneMats.clear();
    this.buildLaneLOSRibbons3D(sim);
    this.clearStreetNameLabels3D();
    this.buildStreetNameLabels3D(sim);
    this.signalHeads = [];
    this.lampMats = [];
    this.lampPoolMats = [];
    this.buildingMats = [];

    const standard: RoadStandard = sim.network.standard ?? 'SADC';
    const isNight = (sim.network.timeOfDay ?? 'day') === 'night';
    const lineColors = getStandardLineColors(standard);

    const asphaltMat = new THREE.MeshStandardMaterial({
      map: getRoadTexture3D('tarmac', isNight),
      roughness: 0.88,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const sidewalkMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.88, metalness: 0.02 });
    const curbMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.8, metalness: 0.02 });
    const turfMat = new THREE.MeshStandardMaterial({ color: 0x4d7c0f, roughness: 0.94, metalness: 0.0 });
    const yellowMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(lineColors.edgeLine), roughness: 0.6 });
    const stripeMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(lineColors.laneDivider),
      roughness: 0.6,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.4, metalness: 0.78 });
    const housingMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.6, metalness: 0.2 });

    // 0. Rivers & grass patches beneath roads/bridges
    for (const prop of sim.network.envProps || []) {
      if (prop.type === 'grass_patch') this.buildEnvProp3D(prop);
    }
    for (const river of sim.network.rivers || []) {
      this.buildRiver3D(river);
    }

    // 1. Roads
    for (const geom of sim.geoms.values()) {
      const roadTex = geom.road.surfaceTexture ?? 'tarmac';
      const roadMat =
        roadTex === 'tarmac'
          ? asphaltMat
          : new THREE.MeshStandardMaterial({
              map: getRoadTexture3D(roadTex, isNight),
              roughness: roadTex === 'gravel' ? 0.96 : 0.86,
              metalness: 0.02,
              polygonOffset: true,
              polygonOffsetFactor: -1,
            });
      const baySpans = getRoadBusBaySpans(geom, sim.network.assets);
      this.buildRoad3D(geom, sim.network.handedness, standard, roadMat, sidewalkMat, curbMat, turfMat, yellowMat, stripeMat, baySpans);
      this.buildRoadInfrastructure3D(geom, curbMat, poleMat);
    }

        // 2. Intersections, Seamless Road-Join Miters & Roundabouts
    for (const node of sim.network.nodes) {
      const touchingCount = sim.network.roads.filter(
        (r) => r.fromNodeId === node.id || r.toNodeId === node.id,
      ).length;
      if (node.controlType === 'external' && touchingCount < 2) continue;
      if (node.controlType === 'roundabout') {
        this.buildRoundabout3D(node, asphaltMat, sidewalkMat, curbMat, turfMat);
      } else {
        this.buildIntersectionPad3D(node, sim, asphaltMat, sidewalkMat);
      }

      if (node.controlType === 'signal' || node.controlType === 'actuated') {
        this.buildSignalGantries3D(node, sim, poleMat, housingMat);
      }
    }

    // 3. Custom / preset islands
    for (const isl of sim.network.islands) {
      this.buildIsland3D(isl, curbMat, turfMat, sidewalkMat, yellowMat);
    }

    // 3b. User-placed environment props (buildings, trees, bushes) & street assets (signals, solar lights, guardrails, drains, furniture)
    for (const prop of sim.network.envProps || []) {
      if (prop.type !== 'grass_patch') this.buildEnvProp3D(prop);
    }
    for (const asset of sim.network.assets || []) {
      this.buildStreetAsset3D(asset, poleMat, housingMat, curbMat, standard);
    }

    // Sync map background ground texture centered on the active network
    this.syncMapGround3D(sim);
  }

  private makeRoadRibbon3D(
    geom: RoadGeometry,
    startD: number,
    endD: number,
    latA: number,
    latB: number,
    height: number,
    yBase: number,
    mat: THREE.Material,
    step = 3.5,
    baySpans?: RoadBusBaySpan[],
    latFn?: (d: number) => [number, number],
  ): THREE.Mesh | null {
    if (!latFn && Math.abs(latB - latA) < 0.02) return null;
    if (endD <= startD + 0.05) return null;
    const slice =
      baySpans && baySpans.length > 0
        ? getRoadSliceSamplesWithBays(geom, startD, endD, step, baySpans)
        : getRoadSliceSamples(geom, startD, endD, step);
    if (slice.length < 2) return null;
    const shape = new THREE.Shape();
    const pair0 = latFn ? latFn(slice[0].d) : [latA, latB];
    shape.moveTo(slice[0].x + slice[0].rx * pair0[0], -(slice[0].z + slice[0].rz * pair0[0]));
    for (let i = 1; i < slice.length; i++) {
      const pi = latFn ? latFn(slice[i].d) : [latA, latB];
      shape.lineTo(slice[i].x + slice[i].rx * pi[0], -(slice[i].z + slice[i].rz * pi[0]));
    }
    for (let i = slice.length - 1; i >= 0; i--) {
      const pi = latFn ? latFn(slice[i].d) : [latA, latB];
      shape.lineTo(slice[i].x + slice[i].rx * pi[1], -(slice[i].z + slice[i].rz * pi[1]));
    }
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = yBase;
    mesh.receiveShadow = true;
    return mesh;
  }

  private buildRoad3D(
    geom: RoadGeometry,
    handedness: 'RHD' | 'LHD',
    standard: RoadStandard,
    asphaltMat: THREE.MeshStandardMaterial,
    sidewalkMat: THREE.MeshStandardMaterial,
    curbMat: THREE.MeshStandardMaterial,
    turfMat: THREE.MeshStandardMaterial,
    yellowMat: THREE.MeshStandardMaterial,
    stripeMat: THREE.MeshStandardMaterial,
    baySpans: RoadBusBaySpan[] = [],
  ): void {
    const { road, fromNode, toNode, length, leftHalfWidth, rightHalfWidth, trimFrom, trimTo, medianHalf, sideSign } = geom;
    const startD = trimFrom;
    const endD = length - trimTo;
    const markLen = Math.max(0, endD - startD);
    const step = geom.isCurved ? 3.5 : 80;
    const edgeMat = standard === 'SADC' ? yellowMat : stripeMat;
    const sideEdge = (side: 1 | -1) => (side === 1 ? rightHalfWidth : leftHalfWidth);
    const bayOut = (side: 1 | -1, d: number) => (baySpans.length > 0 ? getBusBayExtraAt(baySpans, side, d) : 0);

    // Extruded sidewalk apron, optional dedicated green bike lanes & asphalt carriageway
    const swSide = road.sidewalkSide ?? (road.sidewalksEnabled ? 'both' : 'none');
    const hasSwL = swSide === 'left' || swSide === 'both';
    const hasSwR = swSide === 'right' || swSide === 'both';
    const swW = Math.max(0.8, road.sidewalkWidth ?? 1.8);
    const bkSide = road.bikeLaneSide ?? (road.bikeLaneEnabled ? (road.bikeLaneBothSides !== false ? 'both' : 'right') : 'none');
    const hasBkL = bkSide === 'left' || bkSide === 'both';
    const hasBkR = bkSide === 'right' || bkSide === 'both';
    const bikeW = Math.max(1.0, road.bikeLaneWidth ?? 1.5);
    const curbSide = road.curbSide ?? 'both';
    const usableSpan = Math.max(1, length - trimFrom - trimTo);
    const swStart = Math.max(0, Math.min(usableSpan - 1, road.sidewalkStartM ?? 0));
    const swLen = road.sidewalkLengthM ? Math.min(usableSpan - swStart, Math.max(2, road.sidewalkLengthM)) : usableSpan - swStart;
    const swOff = Math.max(0, road.sidewalkOffsetM ?? 0);
    const bkStart = Math.max(0, Math.min(usableSpan - 1, road.bikeLaneStartM ?? 0));
    const bkLen = road.bikeLaneLengthM ? Math.min(usableSpan - bkStart, Math.max(2, road.bikeLaneLengthM)) : usableSpan - bkStart;
    const bkOff = Math.max(0, road.bikeLaneOffsetM ?? 0);
    const order = road.edgeFacilityOrder ?? 'cycle_first';
    const placement = road.facilityPlacement ?? 'outer';
    const doOuter = placement !== 'median';
    const doMedian = (placement === 'median' || placement === 'both') && medianHalf > 0.25;

    const getBand3D = (side: 1 | -1, kind: 'bike' | 'sidewalk', onMed: boolean) => {
      const hasBk = side === 1 ? hasBkR : hasBkL;
      const hasSw = side === 1 ? hasSwR : hasSwL;
      if (onMed) {
        const medEdge = medianHalf;
        if (order === 'sidewalk_first') {
          if (kind === 'sidewalk') {
            const b = Math.max(0.15 + swW, medEdge - swOff);
            return { a: Math.max(0.15, b - swW), b };
          }
          const swSpace = hasSw ? swOff + swW : 0;
          const b = Math.max(0.15 + bikeW, medEdge - swSpace - bkOff);
          return { a: Math.max(0.15, b - bikeW), b };
        }
        if (kind === 'bike') {
          const b = Math.max(0.15 + bikeW, medEdge - bkOff);
          return { a: Math.max(0.15, b - bikeW), b };
        }
        const bkSpace = hasBk ? bkOff + bikeW : 0;
        const b = Math.max(0.15 + swW, medEdge - bkSpace - swOff);
        return { a: Math.max(0.15, b - swW), b };
      }
      const baseEdge = sideEdge(side) + 0.16;
      if (order === 'sidewalk_first') {
        if (kind === 'sidewalk') return { a: baseEdge + swOff, b: baseEdge + swOff + swW };
        const swSpace = hasSw ? swOff + swW : 0;
        return { a: baseEdge + swSpace + bkOff, b: baseEdge + swSpace + bkOff + bikeW };
      }
      if (kind === 'bike') return { a: baseEdge + bkOff, b: baseEdge + bkOff + bikeW };
      const bkSpace = hasBk ? bkOff + bikeW : 0;
      return { a: baseEdge + bkSpace + swOff, b: baseEdge + bkSpace + swOff + swW };
    };

    // Raised curb ribbons wrapping exact per-side width & merged bus bays
    if (curbSide === 'left' || curbSide === 'both') {
      const cL = this.makeRoadRibbon3D(
        geom,
        0,
        length,
        0,
        0,
        0.26,
        -0.02,
        curbMat,
        step,
        baySpans,
        (d) => {
          const out = leftHalfWidth + bayOut(-1, d);
          return [-(out + 0.34), -out];
        },
      );
      if (cL) this.staticGroup.add(cL);
    }
    if (curbSide === 'right' || curbSide === 'both') {
      const cR = this.makeRoadRibbon3D(
        geom,
        0,
        length,
        0,
        0,
        0.26,
        -0.02,
        curbMat,
        step,
        baySpans,
        (d) => {
          const out = rightHalfWidth + bayOut(1, d);
          return [out, out + 0.34];
        },
      );
      if (cR) this.staticGroup.add(cR);
    }

    const sSw = startD + swStart;
    const eSw = Math.min(endD, sSw + swLen);
    if (eSw > sSw) {
      const swConfigs: { side: 1 | -1; onMed: boolean }[] = [];
      if (doOuter && hasSwL) swConfigs.push({ side: -1, onMed: false });
      if (doOuter && hasSwR) swConfigs.push({ side: 1, onMed: false });
      if (doMedian && hasSwL) swConfigs.push({ side: -1, onMed: true });
      if (doMedian && hasSwR) swConfigs.push({ side: 1, onMed: true });
      for (const { side: s, onMed } of swConfigs) {
        const { a, b } = getBand3D(s, 'sidewalk', onMed);
        const swMesh = this.makeRoadRibbon3D(
          geom,
          sSw,
          eSw,
          Math.min(s * a, s * b),
          Math.max(s * a, s * b),
          0.28,
          onMed ? 0.02 : -0.04,
          sidewalkMat,
          step,
          baySpans,
          baySpans.length > 0 && !onMed
            ? (d) => {
                const e = bayOut(s, d);
                const lo = s * (a + e);
                const hi = s * (b + e);
                return [Math.min(lo, hi), Math.max(lo, hi)];
              }
            : undefined,
        );
        if (swMesh) this.staticGroup.add(swMesh);
      }
    }

    const sBk = startD + bkStart;
    const eBk = Math.min(endD, sBk + bkLen);
    if ((hasBkL || hasBkR) && eBk > sBk) {
      const bikeMat = new THREE.MeshStandardMaterial({ color: 0x059669, roughness: 0.85, metalness: 0.0, polygonOffset: true, polygonOffsetFactor: -1 });
      const bkConfigs: { side: 1 | -1; onMed: boolean }[] = [];
      if (doOuter && hasBkL) bkConfigs.push({ side: -1, onMed: false });
      if (doOuter && hasBkR) bkConfigs.push({ side: 1, onMed: false });
      if (doMedian && hasBkL) bkConfigs.push({ side: -1, onMed: true });
      if (doMedian && hasBkR) bkConfigs.push({ side: 1, onMed: true });
      for (const { side: s, onMed } of bkConfigs) {
        const { a, b } = getBand3D(s, 'bike', onMed);
        const bl = this.makeRoadRibbon3D(
          geom,
          sBk,
          eBk,
          Math.min(s * a, s * b),
          Math.max(s * a, s * b),
          onMed ? 0.16 : 0.145,
          onMed ? 0.14 : 0.012,
          bikeMat,
          step,
          baySpans,
          baySpans.length > 0 && !onMed
            ? (d) => {
                const e = bayOut(s, d);
                const lo = s * (a + e);
                const hi = s * (b + e);
                return [Math.min(lo, hi), Math.max(lo, hi)];
              }
            : undefined,
        );
        if (bl) this.staticGroup.add(bl);
        const edgeB = this.makeRoadRibbon3D(
          geom,
          sBk,
          eBk,
          s * b - 0.06,
          s * b + 0.06,
          0.02,
          onMed ? 0.305 : 0.16,
          stripeMat,
          step,
          baySpans,
          baySpans.length > 0 && !onMed
            ? (d) => {
                const pos = s * (b + bayOut(s, d));
                return [pos - 0.06, pos + 0.06];
              }
            : undefined,
        );
        if (edgeB) this.staticGroup.add(edgeB);
      }
    }

    // Inner median-edge shoulder edge stripe when medianShoulder > 0
    if (geom.medianShoulder > 0.05 && medianHalf > 0.1 && markLen > 2) {
      for (const s of [-1, 1] as const) {
        const innerLat = s * (medianHalf + geom.medianShoulder);
        const ln = this.makeRoadRibbon3D(geom, startD, endD, innerLat - 0.08, innerLat + 0.08, 0.02, 0.15, edgeMat, step);
        if (ln) this.staticGroup.add(ln);
      }
    }

    const deck = this.makeRoadRibbon3D(
      geom,
      0,
      length,
      -leftHalfWidth,
      rightHalfWidth,
      0.14,
      0.01,
      asphaltMat,
      step,
      baySpans,
      (d) => [-(leftHalfWidth + bayOut(-1, d)), rightHalfWidth + bayOut(1, d)],
    );
    if (deck) this.staticGroup.add(deck);

    if (markLen > 2) {
      const isOneWaySingle = road.lanesForward === 0 || road.lanesBackward === 0;
      // Edge solid lines (yellow on SADC, white on MUTCD) wrapping around bus bays, plus per-lane tints & dashed dividers
      for (const dir of ['forward', 'backward'] as const) {
        const layout = getRoadLaneLayout(road, dir);
        if (layout.entries.length === 0) continue;
        const edgeLat = roadLaneLat(geom, dir, layout.totalWidth);
        const edgeSide: 1 | -1 = edgeLat >= 0 ? 1 : -1;
        const edgeLine = this.makeRoadRibbon3D(
          geom,
          startD,
          endD,
          edgeLat - 0.09,
          edgeLat + 0.09,
          0.02,
          0.15,
          edgeMat,
          step,
          baySpans,
          baySpans.length > 0
            ? (d) => {
                const el = edgeLat + edgeSide * bayOut(edgeSide, d);
                return [el - 0.09, el + 0.09];
              }
            : undefined,
        );
        if (edgeLine) this.staticGroup.add(edgeLine);
        if (isOneWaySingle) {
          const innerEdgeLat = roadLaneLat(geom, dir, 0);
          const innerSide: 1 | -1 = innerEdgeLat >= 0 ? 1 : -1;
          const innerEdgeLine = this.makeRoadRibbon3D(
            geom,
            startD,
            endD,
            innerEdgeLat - 0.09,
            innerEdgeLat + 0.09,
            0.02,
            0.15,
            edgeMat,
            step,
            baySpans,
            baySpans.length > 0
              ? (d) => {
                  const il = innerEdgeLat + innerSide * bayOut(innerSide, d);
                  return [il - 0.09, il + 0.09];
                }
              : undefined,
          );
          if (innerEdgeLine) this.staticGroup.add(innerEdgeLine);
        }

        // Dashed separation / merge line connecting each bus bay mouth to the main road in 3D
        for (const sp of baySpans) {
          if (sp.direction !== dir) continue;
          const mouthLat = sp.side * getRoadOuterEdgeDistance(geom, sp.side);
          const d0 = Math.max(startD, sp.dStart);
          const d1 = Math.min(endD, sp.dEnd);
          for (let d = d0 + 0.8; d < d1 - 0.8; d += 3.0) {
            const dp = sampleRoadAt(geom, Math.min(d1, d + 0.75));
            const dash = new THREE.Mesh(
              new THREE.BoxGeometry(1.5, 0.02, 0.16),
              sp.asset.busStopActive === false ? curbMat : edgeMat,
            );
            dash.position.set(dp.x + dp.rx * mouthLat, 0.16, dp.z + dp.rz * mouthLat);
            dash.rotation.y = -dp.heading;
            this.staticGroup.add(dash);
          }
        }

        for (const entry of layout.entries) {
          const ctrl = entry.config.control ?? 'open';
          if (ctrl === 'bus_only' || ctrl === 'bike' || ctrl === 'hov' || ctrl === 'closed' || ctrl === 'stop' || ctrl === 'yield') {
            const innerL = roadLaneLat(geom, dir, entry.innerEdge);
            const outerL = roadLaneLat(geom, dir, entry.outerEdge);
            const col =
              ctrl === 'bus_only' ? 0xbe123c
                : ctrl === 'bike' ? 0x059669
                  : ctrl === 'hov' ? 0x2563eb
                    : ctrl === 'stop' ? 0xb91c1c
                      : ctrl === 'yield' ? 0xd97706
                        : 0xdc2626;
            const mat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.25, polygonOffset: true, polygonOffsetFactor: -2 });
            const tint = this.makeRoadRibbon3D(geom, startD, endD, Math.min(innerL, outerL), Math.max(innerL, outerL), 0.015, 0.156, mat, step);
            if (tint) this.staticGroup.add(tint);
          }
        }

        for (let l = 1; l < layout.entries.length; l++) {
          const zLat = roadLaneLat(geom, dir, layout.entries[l].innerEdge);
          for (let d = startD + 1.5; d < endD - 2.5; d += 7.0) {
            const dp = sampleRoadAt(geom, d + 1.5);
            const dash = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.02, 0.16), stripeMat);
            dash.position.set(dp.x + dp.rx * zLat, 0.16, dp.z + dp.rz * zLat);
            dash.rotation.y = -dp.heading;
            this.staticGroup.add(dash);
          }
        }

        // Direction arrow on 1-lane one-way road so travel direction is clear in 3D
        if (isOneWaySingle && markLen > 6) {
          const midPt = sampleRoadAt(geom, (startD + endD) * 0.5);
          const arrowMesh = new THREE.Mesh(
            new THREE.PlaneGeometry(3.2, 2.2),
            this.getArrowMaterial('T'),
          );
          arrowMesh.rotation.x = -Math.PI / 2;
          arrowMesh.rotation.z = -(midPt.heading + (dir === 'backward' ? Math.PI : 0));
          arrowMesh.position.set(midPt.x, 0.168, midPt.z);
          this.staticGroup.add(arrowMesh);
        }
      }

      // Median 3D geometry following the exact spline (skip on single-direction one-way roads)
      const medStart = startD + 1.0;
      const medEnd = endD - 1.0;
      if (!isOneWaySingle && medEnd > medStart + 1) {
        if (road.medianType === 'none') {
          const lineMat = standard === 'SADC' || handedness === 'RHD' ? yellowMat : stripeMat;
          const cl = this.makeRoadRibbon3D(geom, startD, endD, -0.11, 0.11, 0.02, 0.155, lineMat, step);
          if (cl) this.staticGroup.add(cl);
        } else if (road.medianType === 'painted' || road.medianType === 'twltl') {
          const lineMat = standard === 'SADC' || handedness === 'RHD' ? yellowMat : stripeMat;
          const l1 = this.makeRoadRibbon3D(geom, medStart, medEnd, -medianHalf * 0.7 - 0.09, -medianHalf * 0.7 + 0.09, 0.02, 0.155, lineMat, step);
          const l2 = this.makeRoadRibbon3D(geom, medStart, medEnd, medianHalf * 0.7 - 0.09, medianHalf * 0.7 + 0.09, 0.02, 0.155, lineMat, step);
          if (l1) this.staticGroup.add(l1);
          if (l2) this.staticGroup.add(l2);
        } else {
          const spanMed = Math.max(0.5, medEnd - medStart);
          const medSlice = getMedianProfileSamples(geom, medStart, medEnd, step);
          const landscapedMedMat = new THREE.MeshStandardMaterial({ color: 0xbdd4ae, roughness: 0.9, metalness: 0.0 });
          if (medSlice.length >= 2) {
            const shape = new THREE.Shape();
            const r0 = Math.max(0.05, getMedianHalfAtT(geom, (medSlice[0].d - medStart) / spanMed, 1));
            shape.moveTo(medSlice[0].x + medSlice[0].rx * r0, -(medSlice[0].z + medSlice[0].rz * r0));
            for (let i = 1; i < medSlice.length; i++) {
              const ri = Math.max(0.05, getMedianHalfAtT(geom, (medSlice[i].d - medStart) / spanMed, 1));
              shape.lineTo(medSlice[i].x + medSlice[i].rx * ri, -(medSlice[i].z + medSlice[i].rz * ri));
            }
            for (let i = medSlice.length - 1; i >= 0; i--) {
              const li = Math.max(0.05, getMedianHalfAtT(geom, (medSlice[i].d - medStart) / spanMed, -1));
              shape.lineTo(medSlice[i].x - medSlice[i].rx * li, -(medSlice[i].z - medSlice[i].rz * li));
            }
            shape.closePath();
            const mGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.34, bevelEnabled: false });
            mGeo.rotateX(-Math.PI / 2);
            const curbed = new THREE.Mesh(mGeo, road.medianType === 'landscaped' ? landscapedMedMat : curbMat);
            curbed.position.y = 0.07;
            curbed.castShadow = true;
            curbed.receiveShadow = true;
            this.staticGroup.add(curbed);
          }

          if (road.medianType === 'landscaped') {
            const spacing = Math.max(12, medianHalf * 7);
            let idx = 0;
            for (let d = medStart + spacing * 0.5; d < medEnd - 4; d += spacing) {
              const t = (d - medStart) / spanMed;
              const lW = getMedianHalfAtT(geom, t, -1);
              const rW = getMedianHalfAtT(geom, t, 1);
              const localH = Math.min(lW, rW);
              if (localH < 0.7) continue;
              const tp = sampleRoadAt(geom, d);
              const midShift = (rW - lW) * 0.5;
              const tree = createTreeGroup(Math.min(1.0, Math.max(0.55, localH * 0.55)), idx++);
              tree.position.set(tp.x + tp.rx * midShift, 0.42, tp.z + tp.rz * midShift);
              this.staticGroup.add(tree);
            }
          }
        }
      }

      // Stop bars, crosswalks & splitter islands aligned to spline tangent
      const addEndDetails = (isTo: boolean) => {
        const endNode = isTo ? toNode : fromNode;
        if (endNode.controlType === 'external') return;
        const offset = Math.max(0, Math.min(18, isTo ? (road.stopLineOffsetTo ?? 0) : (road.stopLineOffsetFrom ?? 0)));
        const dStop = isTo ? endD - 0.4 - offset : startD + 0.4 + offset;
        const sp = sampleRoadAt(geom, dStop);
        const inDir = isTo ? 'forward' : 'backward';
        const dSign = inDir === 'forward' ? 1 : -1;
        const lanes = inDir === 'forward' ? road.lanesForward : road.lanesBackward;
        const barW = lanes * road.laneWidth;
        const barLat = sideSign * dSign * (medianHalf + barW * 0.5);
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.03, barW), stripeMat);
        bar.position.set(sp.x + sp.rx * barLat, 0.165, sp.z + sp.rz * barLat);
        bar.rotation.y = -sp.heading;
        this.staticGroup.add(bar);

        const hasCW = isTo ? road.hasCrosswalkTo : road.hasCrosswalkFrom;
        if (hasCW && endNode.controlType !== 'roundabout') {
          const cwP = sampleRoadAt(geom, isTo ? endD + 2.0 : startD - 2.0);
          for (let lat = -leftHalfWidth + 0.8; lat <= rightHalfWidth - 0.8; lat += 1.4) {
            const zebra = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.025, 0.65), stripeMat);
            zebra.position.set(cwP.x + cwP.rx * lat, 0.162, cwP.z + cwP.rz * lat);
            zebra.rotation.y = -cwP.heading;
            this.staticGroup.add(zebra);
          }
          // Tactile wheelchair curb ramps at both ends of crosswalk
          if (road.pedestrianRamps !== false) {
            const rampMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.72, metalness: 0.05 });
            for (const sgn of [-1, 1] as const) {
              const rampLat = sgn * ((sgn === 1 ? rightHalfWidth : leftHalfWidth) + 0.72);
              const ramp = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.12, 1.45), rampMat);
              ramp.position.set(cwP.x + cwP.rx * rampLat, 0.15, cwP.z + cwP.rz * rampLat);
              ramp.rotation.y = -cwP.heading;
              ramp.rotation.x = sgn * 0.12;
              this.staticGroup.add(ramp);
            }
          }
        }

        const hasSplit = isTo ? road.hasSplitterTo : road.hasSplitterFrom;
        if (hasSplit) {
          const slP = sampleRoadAt(geom, isTo ? endD - 6.0 : startD + 6.0);
          const spl = new THREE.Mesh(new THREE.BoxGeometry(8.5, 0.34, 2.4), curbMat);
          spl.position.set(slP.x, 0.24, slP.z);
          spl.rotation.y = -slP.heading;
          spl.castShadow = true;
          this.staticGroup.add(spl);
        }

        // Dynamic per-lane pavement movement arrows
        if (geom.usableLength > 18) {
          const placeArrowsAt = (arrowS: number) => {
            for (let l = 0; l < lanes; l++) {
              const ap = roadLaneToWorld(geom, inDir, l, arrowS);
              const kind = getLaneArrowCode(getLaneAllowedMovements(road, inDir, l, handedness));
              const arrowGeo = new THREE.PlaneGeometry(3.4, Math.min(2.6, road.laneWidth * 0.8));
              arrowGeo.rotateX(-Math.PI / 2);
              const arrowMesh = new THREE.Mesh(arrowGeo, this.getArrowMaterial(kind));
              arrowMesh.position.set(ap.x, 0.172, ap.z);
              arrowMesh.rotation.y = -ap.heading;
              this.staticGroup.add(arrowMesh);
            }
          };
          placeArrowsAt(geom.usableLength - 9.5);
          if (geom.usableLength > 52) {
            placeArrowsAt(geom.usableLength - 28);
          }
        }
      };
      addEndDetails(true);
      addEndDetails(false);
    }
  }

  private makeExtrudedContour(
    pts: { x: number; z: number }[],
    height: number,
    yBase: number,
    mat: THREE.Material,
  ): THREE.Mesh {
    const shape = new THREE.Shape();
    // Shape is defined in XY, then rotated -PI/2 around X so (x, y) maps to (x, -z).
    // Passing (p.x, -p.z) maps world (x, z) identically!
    shape.moveTo(pts[0].x, -pts[0].z);
    for (let i = 1; i < pts.length; i++) {
      shape.lineTo(pts[i].x, -pts[i].z);
    }
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = yBase;
    mesh.receiveShadow = true;
    return mesh;
  }

  private buildIntersectionPad3D(
    node: IntersectionNode,
    sim: TrafficSimulation,
    asphaltMat: THREE.MeshStandardMaterial,
    sidewalkMat: THREE.MeshStandardMaterial,
  ): void {
    const asphaltContour = computeBellMouthContour(node, sim.geoms.values(), 0, 14);
    const curbContour = computeBellMouthContour(node, sim.geoms.values(), 0.38, 14);
    const apronContour = computeBellMouthContour(node, sim.geoms.values(), 1.85, 14);

        if (asphaltContour && curbContour && apronContour && asphaltContour.points.length >= 3) {
      // 1. Outer bell-mouth sidewalk apron (lowest layer: top at y = 0.10)
      const apronMesh = this.makeExtrudedContour(apronContour.points, 0.12, -0.02, sidewalkMat);
      this.staticGroup.add(apronMesh);

      // 2. Curb lip ring (top at y = 0.125, strictly below asphalt top y = 0.155)
      const curbLipMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.85, metalness: 0.02 });
      const curbMesh = this.makeExtrudedContour(curbContour.points, 0.13, -0.005, curbLipMat);
      this.staticGroup.add(curbMesh);

      // 3. Flared bell-mouth asphalt carriageway on top (top at y = 0.155, matching road deck!)
      const padMesh = this.makeExtrudedContour(asphaltContour.points, 0.15, 0.005, asphaltMat);
      this.staticGroup.add(padMesh);


      // 4. Tactile drop-curb pedestrian ramp plates along curved bell-mouth noses
      if (node.tactileCurbs !== false) {
        const tactileMat = new THREE.MeshStandardMaterial({ color: 0xd9a406, roughness: 0.85, metalness: 0.0 });
        for (const c of apronContour.corners) {
          if (c.isStraight || c.points.length < 4) continue;
          const midIdx = Math.floor(c.points.length / 2);
          const mp = c.points[midIdx];
          const prev = c.points[Math.max(0, midIdx - 1)];
          const next = c.points[Math.min(c.points.length - 1, midIdx + 1)];
          const ang = -Math.atan2(next.z - prev.z, next.x - prev.x);
          const plate = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.04, 0.85), tactileMat);
          plate.position.set(mp.x, 0.2, mp.z);
          plate.rotation.y = ang;
          plate.receiveShadow = true;
          this.staticGroup.add(plate);
        }
      }
      return;
    }

    // Fallback for single-leg node
    const r = getNodeClearance(node, sim.network) + 0.5;
    const apron = new THREE.Mesh(new THREE.BoxGeometry((r + 1.8) * 2, 0.24, (r + 1.8) * 2), sidewalkMat);
    apron.position.set(node.x, 0.075, node.z);
    apron.receiveShadow = true;
    this.staticGroup.add(apron);

    const pad = new THREE.Mesh(new THREE.BoxGeometry(r * 2, 0.16, r * 2), asphaltMat);
    pad.position.set(node.x, 0.075, node.z);
    pad.receiveShadow = true;
    this.staticGroup.add(pad);
  }

  private buildRoundabout3D(
    node: IntersectionNode,
    asphaltMat: THREE.MeshStandardMaterial,
    sidewalkMat: THREE.MeshStandardMaterial,
    curbMat: THREE.MeshStandardMaterial,
    turfMat: THREE.MeshStandardMaterial,
  ): void {
    const inner = node.roundaboutRadius ?? 11.5;
    const outer = inner + (node.roundaboutLanes ?? 2) * 3.8 + 1.8;

    const apron = new THREE.Mesh(new THREE.CylinderGeometry(outer + 2.2, outer + 2.2, 0.24, 48), sidewalkMat);
    apron.position.set(node.x, 0.07, node.z);
    apron.receiveShadow = true;
    this.staticGroup.add(apron);

    const ring = new THREE.Mesh(new THREE.CylinderGeometry(outer, outer, 0.18, 48), asphaltMat);
    ring.position.set(node.x, 0.075, node.z);
    ring.receiveShadow = true;
    this.staticGroup.add(ring);

    const centralCurb = new THREE.Mesh(new THREE.CylinderGeometry(inner, inner + 0.35, 0.42, 36), curbMat);
    centralCurb.position.set(node.x, 0.26, node.z);
    centralCurb.receiveShadow = true;
    centralCurb.castShadow = true;
    this.staticGroup.add(centralCurb);

    const lawn = new THREE.Mesh(new THREE.CylinderGeometry(Math.max(2, inner - 1.5), Math.max(2, inner - 1.5), 0.48, 32), turfMat);
    lawn.position.set(node.x, 0.3, node.z);
    lawn.receiveShadow = true;
    this.staticGroup.add(lawn);

    // Monument sculpture centerpiece + perimeter trees
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.8, 1.2, 16), curbMat);
    plinth.position.set(node.x, 0.9, node.z);
    plinth.castShadow = true;
    this.staticGroup.add(plinth);
    const spire = new THREE.Mesh(
      new THREE.ConeGeometry(1.1, 4.6, 8),
      new THREE.MeshStandardMaterial({ color: 0x0f766e, roughness: 0.35, metalness: 0.65 }),
    );
    spire.position.set(node.x, 3.8, node.z);
    spire.castShadow = true;
    this.staticGroup.add(spire);

    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const t = createTreeGroup(0.85, i);
      t.position.set(node.x + Math.cos(a) * (inner - 3.6), 0.5, node.z + Math.sin(a) * (inner - 3.6));
      this.staticGroup.add(t);
    }
  }

  private buildSignalGantries3D(
    node: IntersectionNode,
    sim: TrafficSimulation,
    poleMat: THREE.MeshStandardMaterial,
    housingMat: THREE.MeshStandardMaterial,
  ): void {
    for (const geom of sim.geoms.values()) {
      const isTo = geom.toNode.id === node.id;
      const isFrom = geom.fromNode.id === node.id;
      if (!isTo && !isFrom) continue;
      const inDir = isTo ? 'forward' : 'backward';
      const dStop = isTo ? geom.length - geom.trimTo + 0.2 : geom.trimFrom - 0.2;
      const gp = sampleRoadAt(geom, dStop);
      const dSign = inDir === 'forward' ? 1 : -1;
      const side = geom.sideSign * dSign;
      const poleLat = side * ((side === 1 ? geom.rightHalfWidth : geom.leftHalfWidth) + 1.0);
      const px = gp.x + gp.rx * poleLat;
      const pz = gp.z + gp.rz * poleLat;
      const armTargetLat = getLaneLateralOffset(geom, inDir, 0, 0);
      const armLen = Math.abs(poleLat - armTargetLat) + 1.0;

      const gantry = new THREE.Group();
      gantry.position.set(px, 0, pz);
      gantry.rotation.y = -gp.heading + (isTo ? 0 : Math.PI);

      // Vertical mast pole
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 6.8, 10), poleMat);
      pole.position.y = 3.4;
      pole.castShadow = true;
      gantry.add(pole);

      // Horizontal mast arm stretching across inbound lanes
      const armDir = -Math.sign(poleLat) * (isTo ? 1 : -1);
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, armLen, 8), poleMat);
      arm.rotation.x = Math.PI / 2;
      arm.position.set(0, 6.3, armDir * armLen * 0.5);
      gantry.add(arm);

      // Signal head housing box
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.8, 0.55), housingMat);
      box.position.set(0, 5.5, armDir * armLen * 0.72);
      gantry.add(box);

      const redMat = new THREE.MeshStandardMaterial({ color: 0x450a0a, emissive: 0xef4444, emissiveIntensity: 0.1, roughness: 0.25 });
      const yellowMat = new THREE.MeshStandardMaterial({ color: 0x451a03, emissive: 0xf59e0b, emissiveIntensity: 0.1, roughness: 0.25 });
      const greenMat = new THREE.MeshStandardMaterial({ color: 0x052e16, emissive: 0x22c55e, emissiveIntensity: 0.1, roughness: 0.25 });

      const lensGeo = new THREE.SphereGeometry(0.19, 10, 10);
      const rLens = new THREE.Mesh(lensGeo, redMat);
      rLens.position.set(-0.24, 6.02, armDir * armLen * 0.72);
      const yLens = new THREE.Mesh(lensGeo, yellowMat);
      yLens.position.set(-0.24, 5.5, armDir * armLen * 0.72);
      const gLens = new THREE.Mesh(lensGeo, greenMat);
      gLens.position.set(-0.24, 4.98, armDir * armLen * 0.72);
      gantry.add(rLens, yLens, gLens);

      this.signalHeads.push({ nodeId: node.id, roadId: geom.road.id, redMat, yellowMat, greenMat });
      this.staticGroup.add(gantry);
    }
  }

  private buildIsland3D(
    isl: TrafficIsland,
    curbMat: THREE.MeshStandardMaterial,
    turfMat: THREE.MeshStandardMaterial,
    sidewalkMat: THREE.MeshStandardMaterial,
    yellowMat: THREE.MeshStandardMaterial,
  ): void {
    const g = new THREE.Group();
    g.position.set(isl.x, 0, isl.z);
    g.rotation.y = -isl.rotation;

    const pts = getIslandPolygonPoints(isl);
    const b = getPolygonBounds(pts);
    const isChannelized =
      isl.channelizedStyle !== false &&
      (isl.type === 'channelization' || isl.type === 'splitter' || isl.surface === 'landscaped');
    const channelizedMat = new THREE.MeshStandardMaterial({ color: 0xbdd4ae, roughness: 0.88, metalness: 0.0 });
    const shape = new THREE.Shape();
    shape.moveTo(pts[0].x, -pts[0].z);
    for (let i = 1; i < pts.length; i++) {
      shape.lineTo(pts[i].x, -pts[i].z);
    }
    shape.closePath();
    const islGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.32, bevelEnabled: false });
    islGeo.rotateX(-Math.PI / 2);
    const base = new THREE.Mesh(
      islGeo,
      isChannelized ? channelizedMat : isl.surface === 'landscaped' ? turfMat : sidewalkMat,
    );
    base.position.y = 0.1;
    base.castShadow = true;
    base.receiveShadow = true;
    g.add(base);

    // Crisp dark curb outline for channelized islands
    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(islGeo),
      new THREE.LineBasicMaterial({ color: isChannelized ? 0x1e293b : 0x64748b }),
    );
    edges.position.y = 0.105;
    g.add(edges);

    if (isl.hasTrees && isl.surface === 'landscaped') {
      const t = createTreeGroup(0.65, Math.abs(Math.round(isl.x)));
      t.position.set(b.cx, 0.42, b.cz);
      g.add(t);
    }

    if (isl.hasBollards) {
      const b1 = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.9, 8), yellowMat);
      b1.position.set(b.minX + 0.8, 0.75, b.cz);
      const b2 = b1.clone();
      b2.position.x = b.maxX - 0.8;
      g.add(b1, b2);
    }

    this.staticGroup.add(g);
  }

  private createVehicleMesh(v: VehicleState): VehicleMeshEntry {
    const group = new THREE.Group();
    group.userData = { vehicleId: v.id };

    const bodyMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(v.color),
      roughness: 0.34,
      metalness: 0.38,
    });
    const brakeMat = new THREE.MeshStandardMaterial({
      color: 0x7f1d1d,
      emissive: 0xef4444,
      emissiveIntensity: 0.15,
      roughness: 0.25,
    });
    const bodyMats = [bodyMat];

    const l = v.length;
    const w = v.width;
    const h = v.height;

    const addWheel = (wx: number, wz: number, rad = 0.35, thick = 0.24) => {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad, thick, 10), this.sharedTireMat);
      wheel.rotation.x = Math.PI / 2;
      wheel.position.set(wx, rad, wz);
      wheel.castShadow = true;
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(rad * 0.56, rad * 0.56, thick + 0.02, 8), this.sharedRimMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.set(wx, rad, wz);
      group.add(wheel, rim);
    };

    let leftLightbar: THREE.MeshStandardMaterial | undefined;
    let rightLightbar: THREE.MeshStandardMaterial | undefined;

    if (v.classId === 'truck_semi') {
      // Articulated sleeper cab + fifth-wheel + long trailer
      const cab = new THREE.Mesh(new THREE.BoxGeometry(l * 0.2, h * 0.72, w * 0.94), bodyMat);
      cab.position.set(l * 0.38, h * 0.48, 0);
      cab.castShadow = true;
      const cabGlass = new THREE.Mesh(new THREE.BoxGeometry(0.18, h * 0.24, w * 0.8), this.sharedGlassMat);
      cabGlass.position.set(l * 0.475, h * 0.62, 0);
      const trailer = new THREE.Mesh(new THREE.BoxGeometry(l * 0.72, h * 0.78, w), this.sharedTrailerMat);
      trailer.position.set(-l * 0.12, h * 0.57, 0);
      trailer.castShadow = true;
      group.add(cab, cabGlass, trailer);
      addWheel(l * 0.36, w * 0.44, 0.48, 0.28);
      addWheel(l * 0.36, -w * 0.44, 0.48, 0.28);
      addWheel(l * 0.16, w * 0.44, 0.48, 0.28);
      addWheel(l * 0.16, -w * 0.44, 0.48, 0.28);
      addWheel(-l * 0.34, w * 0.44, 0.48, 0.28);
      addWheel(-l * 0.34, -w * 0.44, 0.48, 0.28);
    } else if (v.classId === 'bus') {
      const body = new THREE.Mesh(new THREE.BoxGeometry(l, h * 0.82, w), bodyMat);
      body.position.y = h * 0.52;
      body.castShadow = true;
      const glassBand = new THREE.Mesh(new THREE.BoxGeometry(l * 0.96, h * 0.34, w + 0.04), this.sharedGlassMat);
      glassBand.position.y = h * 0.62;
      const ac1 = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.3, 1.4), this.sharedWhiteMat);
      ac1.position.set(-l * 0.2, h * 0.98, 0);
      const ac2 = ac1.clone();
      ac2.position.x = l * 0.2;
      group.add(body, glassBand, ac1, ac2);
      addWheel(l * 0.31, w * 0.46, 0.48, 0.28);
      addWheel(l * 0.31, -w * 0.46, 0.48, 0.28);
      addWheel(-l * 0.31, w * 0.46, 0.48, 0.28);
      addWheel(-l * 0.31, -w * 0.46, 0.48, 0.28);
    } else if (v.classId === 'truck_su') {
      const cargo = new THREE.Mesh(new THREE.BoxGeometry(l * 0.72, h * 0.78, w), this.sharedTrailerMat);
      cargo.position.set(-l * 0.13, h * 0.56, 0);
      cargo.castShadow = true;
      const cab = new THREE.Mesh(new THREE.BoxGeometry(l * 0.26, h * 0.56, w * 0.92), bodyMat);
      cab.position.set(l * 0.36, h * 0.44, 0);
      cab.castShadow = true;
      const glass = new THREE.Mesh(new THREE.BoxGeometry(0.16, h * 0.24, w * 0.78), this.sharedGlassMat);
      glass.position.set(l * 0.485, h * 0.55, 0);
      group.add(cargo, cab, glass);
      addWheel(l * 0.32, w * 0.44, 0.42, 0.26);
      addWheel(l * 0.32, -w * 0.44, 0.42, 0.26);
      addWheel(-l * 0.28, w * 0.44, 0.42, 0.26);
      addWheel(-l * 0.28, -w * 0.44, 0.42, 0.26);
    } else if (v.classId === 'motorcycle' || v.classId === 'bicycle') {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(l * 0.85, 0.42, 0.22), bodyMat);
      frame.position.y = 0.52;
      frame.castShadow = true;
      const rider = new THREE.Mesh(
        new THREE.BoxGeometry(0.45, 0.65, 0.42),
        new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.85 }),
      );
      rider.position.set(-0.08, 0.98, 0);
      const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 10), bodyMat);
      helmet.position.set(0.02, 1.42, 0);
      group.add(frame, rider, helmet);
      addWheel(l * 0.34, 0, 0.32, 0.14);
      addWheel(-l * 0.34, 0, 0.32, 0.14);
    } else {
      // Car / Taxi / Van / Emergency
      const lowerH = v.classId === 'van' || v.classId === 'emergency' ? h * 0.65 : h * 0.44;
      const lower = new THREE.Mesh(new THREE.BoxGeometry(l, lowerH, w), bodyMat);
      lower.position.y = 0.28 + lowerH * 0.5;
      lower.castShadow = true;
      group.add(lower);

      const cabinL = v.classId === 'van' || v.classId === 'emergency' ? l * 0.88 : l * 0.56;
      const cabinH = v.classId === 'van' || v.classId === 'emergency' ? h * 0.35 : h * 0.42;
      const cabinX = v.classId === 'van' || v.classId === 'emergency' ? -l * 0.04 : -l * 0.06;
      const cabin = new THREE.Mesh(new THREE.BoxGeometry(cabinL, cabinH, w * 0.88), bodyMat);
      cabin.position.set(cabinX, 0.28 + lowerH + cabinH * 0.42, 0);
      cabin.castShadow = true;
      group.add(cabin);

      const glass = new THREE.Mesh(new THREE.BoxGeometry(cabinL + 0.05, cabinH * 0.72, w * 0.9), this.sharedGlassMat);
      glass.position.set(cabinX, 0.28 + lowerH + cabinH * 0.38, 0);
      group.add(glass);

      if (v.classId === 'taxi') {
        const sign = new THREE.Mesh(
          new THREE.BoxGeometry(0.45, 0.2, 0.75),
          new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xfacc15, emissiveIntensity: 0.4 }),
        );
        sign.position.set(0, h + 0.12, 0);
        group.add(sign);
      }
      if (v.classId === 'emergency') {
        leftLightbar = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 2.0 });
        rightLightbar = new THREE.MeshStandardMaterial({ color: 0x3b82f6, emissive: 0x3b82f6, emissiveIntensity: 2.0 });
        const lb1 = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.22, w * 0.34), leftLightbar);
        lb1.position.set(l * 0.16, h + 0.1, -w * 0.2);
        const lb2 = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.22, w * 0.34), rightLightbar);
        lb2.position.set(l * 0.16, h + 0.1, w * 0.2);
        group.add(lb1, lb2);
      }

      addWheel(l * 0.3, w * 0.46, 0.33, 0.22);
      addWheel(l * 0.3, -w * 0.46, 0.33, 0.22);
      addWheel(-l * 0.3, w * 0.46, 0.33, 0.22);
      addWheel(-l * 0.3, -w * 0.46, 0.33, 0.22);
    }

    // Headlights, night beam cones & brake lights
    const hl1 = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.18, 0.32), this.sharedHeadlightMat);
    hl1.position.set(l * 0.5, 0.58, -w * 0.32);
    const hl2 = hl1.clone();
    hl2.position.z = w * 0.32;
    const beamGeo = new THREE.ConeGeometry(1.75, 11.5, 10, 1, true);
    beamGeo.rotateZ(Math.PI / 2);
    const beamL = new THREE.Mesh(beamGeo, this.headlightBeamMat);
    beamL.position.set(l * 0.5 + 5.7, 0.52, -w * 0.3);
    const beamR = new THREE.Mesh(beamGeo, this.headlightBeamMat);
    beamR.position.set(l * 0.5 + 5.7, 0.52, w * 0.3);
    const bl1 = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.18, 0.34), brakeMat);
    bl1.position.set(-l * 0.5, 0.6, -w * 0.32);
    const bl2 = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.18, 0.34), brakeMat);
    bl2.position.set(-l * 0.5, 0.6, w * 0.32);
    group.add(hl1, hl2, beamL, beamR, bl1, bl2);

    // Selection ring on ground
    const ringGeo = new THREE.RingGeometry(Math.max(l, w) * 0.62, Math.max(l, w) * 0.72, 24);
    ringGeo.rotateX(-Math.PI / 2);
    const selectRing = new THREE.Mesh(ringGeo, this.sharedRingMat);
    selectRing.position.y = 0.2;
    selectRing.visible = false;
    group.add(selectRing);

    this.vehicleGroup.add(group);
    return {
      group,
      bodyMats,
      brakeMat,
      leftLightbar,
      rightLightbar,
      selectRing,
      headlightBeams: [beamL, beamR],
      baseL: Math.max(0.5, l),
      baseW: Math.max(0.4, w),
      baseH: Math.max(0.5, h),
    };
  }

  public setLosMode(enabled: boolean): void {
    this.setSiteDisplayMode(enabled ? 'los' : 'off');
  }

  public setSiteDisplayMode(mode: SiteDisplayMode): void {
    this.siteDisplayMode = mode;
    this.losMode = mode !== 'off';
    this.losGroup.visible = this.losMode;
    this.vehicleGroup.visible = !this.losMode;
  }

  public setShowStreetNames(show: boolean): void {
    this.showStreetNames = show;
    this.streetNamesGroup.visible = show;
  }

  private clearStreetNameLabels3D(): void {
    this.streetNamesGroup.traverse((obj) => {
      if (obj instanceof THREE.Sprite) {
        const mat = obj.material;
        mat.map?.dispose();
        mat.dispose();
      }
    });
    this.streetNamesGroup.clear();
  }

  private buildStreetNameLabels3D(sim: TrafficSimulation): void {
    for (const geom of sim.geoms.values()) {
      const label = geom.road.name?.trim();
      if (!label || geom.usableLength < 8) continue;

      const midD = (geom.trimFrom + (geom.length - geom.trimTo)) * 0.5;
      const sp = sampleRoadAt(geom, midD);
      const deckY = geom.road.structureType === 'bridge' || geom.road.structureType === 'overpass'
        ? Math.max(0, geom.road.elevation ?? 5.5)
        : 0;

      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;

      const fontSize = 44;
      ctx.font = `700 ${fontSize}px system-ui, -apple-system, sans-serif`;
      const textW = Math.ceil(ctx.measureText(label).width);
      const padX = 32;
      const padY = 18;
      canvas.width = Math.max(128, textW + padX * 2);
      canvas.height = fontSize + padY * 2;

      const r = 18;
      ctx.fillStyle = 'rgba(4, 120, 87, 0.94)';
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.roundRect(4, 4, canvas.width - 8, canvas.height - 8, r);
      ctx.fill();
      ctx.stroke();

      ctx.font = `700 ${fontSize}px system-ui, -apple-system, sans-serif`;
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, canvas.width * 0.5, canvas.height * 0.5 + 2);

      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;

      const mat = new THREE.SpriteMaterial({
        map: tex,
        transparent: true,
        depthTest: false,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      const spriteH = 3.2;
      const spriteW = spriteH * (canvas.width / canvas.height);
      sprite.scale.set(spriteW, spriteH, 1);
      sprite.position.set(
        sp.x + (geom.road.nameOffsetX ?? 0),
        deckY + 6.2,
        sp.z + (geom.road.nameOffsetZ ?? 0),
      );
      sprite.renderOrder = 20;
      this.streetNamesGroup.add(sprite);
    }
    this.streetNamesGroup.visible = this.showStreetNames;
  }

  private buildLaneLOSRibbons3D(sim: TrafficSimulation): void {
    for (const geom of sim.geoms.values()) {
      const { road, trimFrom, trimTo, length, medianHalf, sideSign } = geom;
      const startD = trimFrom;
      const endD = length - trimTo;
      if (endD <= startD + 1) continue;
      const step = geom.isCurved ? 3.5 : 80;

      for (const dir of ['forward', 'backward'] as const) {
        const layout = getRoadLaneLayout(road, dir);
        if (layout.entries.length === 0) continue;
        for (const entry of layout.entries) {
          const innerL = roadLaneLat(geom, dir, entry.innerEdge + 0.08);
          const outerL = roadLaneLat(geom, dir, entry.outerEdge - 0.08);
          const key = `${road.id}:${dir}:${entry.index}`;
          const mat = new THREE.MeshBasicMaterial({
            color: 0x22c55e,
            transparent: true,
            opacity: 0.9,
            polygonOffset: true,
            polygonOffsetFactor: -2,
            polygonOffsetUnits: -2,
          });
          const ribbon = this.makeRoadRibbon3D(
            geom,
            startD,
            endD,
            Math.min(innerL, outerL),
            Math.max(innerL, outerL),
            0.014,
            0.145,
            mat,
            step,
          );
          if (ribbon) {
            ribbon.receiveShadow = false;
            this.losGroup.add(ribbon);
            this.losLaneMats.set(key, mat);
          } else {
            mat.dispose();
          }
        }
      }
    }
  }

  public syncAndRender(sim: TrafficSimulation, snapshot: SimulationSnapshot, dt: number): void {
    if (this.disposed) return;

    const hash = this.computeNetworkHash(sim);
    const projectSwitched = sim.network.id !== this.activeNetworkId;
    if (hash !== this.activeNetworkHash || projectSwitched) {
      this.activeNetworkHash = hash;
      if (projectSwitched) {
        this.activeNetworkId = sim.network.id;
        this.hasAutoFramed = false;
        this.cameraPresetGoal = null;
        // Clear cached vehicle/life meshes from the previous project
        for (const entry of this.vehicleMeshes.values()) {
          entry.group.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
          this.vehicleGroup.remove(entry.group);
        }
        this.vehicleMeshes.clear();
        for (const entry of this.pedMeshes.values()) {
          entry.group.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
          this.lifeGroup.remove(entry.group);
        }
        this.pedMeshes.clear();
        for (const entry of this.animalMeshes.values()) {
          entry.group.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
          this.lifeGroup.remove(entry.group);
        }
        this.animalMeshes.clear();
        this.activeErrorHash = '';
        this.activeMapKey = '';
      }
      this.rebuildStaticWorld(sim);
      if (sim.network.nodes.length === 0 && (sim.network.envProps || []).length === 0) {
        this.hasAutoFramed = false;
      } else if (!this.hasAutoFramed) {
        this.hasAutoFramed = true;
        this.fitToNetwork(sim, true);
      }
    }

    // Apply Site Display / LOS visibility (hides all vehicles cleanly when active)
    this.losGroup.visible = this.losMode;
    this.vehicleGroup.visible = !this.losMode;
    if (this.losMode && snapshot.laneLOS) {
      for (const [key, mat] of this.losLaneMats.entries()) {
        const res = snapshot.laneLOS[key];
        if (!res) continue;
        let hex = res.color;
        if (this.siteDisplayMode === 'approach') {
          const geom = sim.geoms.get(res.roadId);
          const nodeId = geom ? (res.direction === 'forward' ? geom.toNode.id : geom.fromNode.id) : '';
          const app = snapshot.intersections.find((i) => i.nodeId === nodeId)?.approaches.find((a) => a.roadId === res.roadId);
          if (app) hex = LOS_COLORS[app.los].hex;
        } else if (this.siteDisplayMode === 'lane_flows') {
          const t = Math.max(0, Math.min(1, res.vcRatio / 1.1));
          hex = t < 0.35 ? '#0ea5e9' : t < 0.65 ? '#6366f1' : t < 0.88 ? '#f59e0b' : '#dc2626';
        } else if (this.siteDisplayMode === 'lane_util' && !res.isClosed) {
          hex = res.vcRatio >= 0.9 ? '#dc2626' : res.vcRatio >= 0.7 ? '#f59e0b' : '#10b981';
        }
        mat.color.set(hex);
        mat.opacity = res.isClosed ? 0.65 : 0.9;
      }
    }

    // Sync live signal heads (G = permitted green, g = restricted lime green, Y = yellow, R = red)
    for (const head of this.signalHeads) {
      const sts = snapshot.signalStates[head.nodeId];
      const match = sts?.find((s) => s.roadId === head.roadId && (s.movement === 'T' || s.movement === 'ALL'));
      const st = match?.state ?? 'red';
      const code = match?.code;
      head.redMat.emissiveIntensity = st === 'red' ? 2.6 : 0.08;
      head.yellowMat.emissiveIntensity = st === 'yellow' ? 2.6 : 0.08;
      head.greenMat.emissive.setHex(code === 'g' ? 0x84cc16 : 0x22c55e);
      head.greenMat.emissiveIntensity = st === 'green' ? (code === 'g' ? 2.0 : 2.8) : 0.08;
    }

    // Sync red-flag validation error pins in 3D
    this.syncErrorPins3D(snapshot);

    // Sync vehicle meshes & dynamic agent resizing
    const aliveIds = new Set<number>();
    const flashOn = Math.floor(sim.simTime * 7) % 2 === 0;
    const isNightish = this.currentMood === 'night' || this.currentMood === 'dusk';
    let focusVehicle: VehicleState | null = null;

    for (const v of sim.vehicles) {
      aliveIds.add(v.id);
      let entry = this.vehicleMeshes.get(v.id);
      if (!entry) {
        entry = this.createVehicleMesh(v);
        this.vehicleMeshes.set(v.id, entry);
      }
      const geom = sim.geoms.get(v.currentRoadId);
      const elevY =
        geom && !v.inIntersectionId
          ? getRoadElevationAt(geom.road, v.direction === 'forward' ? geom.trimFrom + v.s : geom.length - geom.trimTo - v.s, geom.length)
          : 0;
      entry.group.position.set(v.x, 0.14 + elevY, v.z);
      entry.group.rotation.y = -v.heading;
      entry.group.scale.set(
        v.length / entry.baseL,
        v.height / entry.baseH,
        v.width / entry.baseW,
      );
      entry.bodyMats[0].color.set(v.color);
      entry.brakeMat.emissiveIntensity = v.braking ? 2.8 : isNightish ? 1.1 : 0.18;
      for (const beam of entry.headlightBeams) beam.visible = isNightish;
      if (entry.leftLightbar && entry.rightLightbar) {
        entry.leftLightbar.emissiveIntensity = flashOn ? 3.2 : 0.15;
        entry.rightLightbar.emissiveIntensity = flashOn ? 0.15 : 3.2;
      }
      const isSel = v.id === sim.selectedVehicleId || v.isManual;
      entry.selectRing.visible = isSel;
      if (isSel) {
        entry.selectRing.material = v.isManual ? this.sharedSelectManualMat : this.sharedRingMat;
        focusVehicle = v;
      }
    }
    void VEHICLE_CLASSES;

    // Remove dead vehicles
    for (const [id, entry] of this.vehicleMeshes.entries()) {
      if (!aliveIds.has(id)) {
        entry.group.traverse((o) => {
          if (o instanceof THREE.Mesh) o.geometry.dispose();
        });
        entry.bodyMats.forEach((m) => m.dispose());
        entry.brakeMat.dispose();
        entry.leftLightbar?.dispose();
        entry.rightLightbar?.dispose();
        this.vehicleGroup.remove(entry.group);
        this.vehicleMeshes.delete(id);
      }
    }

    // Sync live 3D Pedestrians & Animals
    this.syncLifeMeshes(sim.pedestrians, sim.animals);

    // Camera exponential damping presets or Follow vehicle
    if (this.followMode && focusVehicle) {
      const dist = 16;
      _camGoalPos.set(
        focusVehicle.x - Math.cos(focusVehicle.heading) * dist,
        7.2,
        focusVehicle.z - Math.sin(focusVehicle.heading) * dist,
      );
      _camGoalTarget.set(focusVehicle.x, 1.4, focusVehicle.z);
      this.camera.position.lerp(_camGoalPos, 1 - Math.exp(-5 * dt));
      this.controls.target.lerp(_camGoalTarget, 1 - Math.exp(-8 * dt));
    } else if (this.cameraPresetGoal) {
      this.camera.position.lerp(this.cameraPresetGoal.pos, 1 - Math.exp(-4.5 * dt));
      this.controls.target.lerp(this.cameraPresetGoal.target, 1 - Math.exp(-5 * dt));
      if (
        this.camera.position.distanceTo(this.cameraPresetGoal.pos) < 0.2 &&
        this.controls.target.distanceTo(this.cameraPresetGoal.target) < 0.2
      ) {
        this.cameraPresetGoal = null;
      }
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  public scheduleNextFrame(cb: () => void): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(cb, 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    } else {
      this.frameId = requestAnimationFrame(cb);
    }
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    this.renderer.domElement.removeEventListener('pointerdown', this.handlePointerDown);
    this.controls.dispose();
    this.asphaltTex.dispose();
    this.grassTex.dispose();
    this.facadeTextures.forEach((t) => t.dispose());
    this.arrowMaterials.forEach((m) => {
      m.map?.dispose();
      m.dispose();
    });
    this.arrowMaterials.clear();
    this.losLaneMats.clear();
    this.clearStreetNameLabels3D();
    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        const m = obj.material;
        if (Array.isArray(m)) m.forEach((mm) => mm.dispose());
        else m.dispose();
      }
    });
    this.renderer.dispose();
  }

  private buildRiver3D(river: RiverPath): void {
    if (river.points.length < 2) return;
    const bankMat = new THREE.MeshStandardMaterial({ color: 0xd6ccc2, roughness: 0.94, metalness: 0.0 });
    const waterMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(river.color || '#38bdf8'),
      roughness: 0.16,
      metalness: 0.08,
      clearcoat: 0.85,
      clearcoatRoughness: 0.12,
      transparent: true,
      opacity: 0.92,
    });
    for (let i = 0; i < river.points.length - 1; i++) {
      const a = river.points[i];
      const b = river.points[i + 1];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      if (len < 0.5) continue;
      const ang = Math.atan2(b.z - a.z, b.x - a.x);
      const bank = new THREE.Mesh(new THREE.BoxGeometry(len + river.width * 0.4, 0.04, river.width + 1.8), bankMat);
      bank.position.set((a.x + b.x) * 0.5, 0.0, (a.z + b.z) * 0.5);
      bank.rotation.y = -ang;
      bank.receiveShadow = true;
      this.staticGroup.add(bank);
      const water = new THREE.Mesh(new THREE.BoxGeometry(len + river.width * 0.35, 0.05, river.width), waterMat);
      water.position.set((a.x + b.x) * 0.5, 0.015, (a.z + b.z) * 0.5);
      water.rotation.y = -ang;
      this.staticGroup.add(water);
    }
  }

  private buildRoadInfrastructure3D(
    geom: RoadGeometry,
    curbMat: THREE.MeshStandardMaterial,
    poleMat: THREE.MeshStandardMaterial,
  ): void {
    const { road, length, halfWidthTotal, trimFrom, trimTo } = geom;
    const startD = trimFrom;
    const endD = length - trimTo;
    if (endD <= startD) return;
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.38, metalness: 0.72 });
    const drainMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.65, metalness: 0.5 });

    // Elevated bridge / overpass deck segments, side parapets & supporting piers
    if (road.structureType === 'bridge' || road.structureType === 'overpass') {
      const segCount = Math.max(10, Math.ceil(length / 5));
      const deckW = halfWidthTotal * 2 + 2.4;
      const deckMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.85, metalness: 0.05 });
      for (let i = 0; i < segCount; i++) {
        const d0 = (length * i) / segCount;
        const d1 = (length * (i + 1)) / segCount;
        const dm = (d0 + d1) * 0.5;
        const y0 = getRoadElevationAt(road, d0, length);
        const y1 = getRoadElevationAt(road, d1, length);
        const ym = (y0 + y1) * 0.5;
        const segLen = Math.hypot(d1 - d0, y1 - y0) + 0.3;
        const pitch = Math.atan2(y1 - y0, d1 - d0);
        const sp = sampleRoadAt(geom, dm);
        const g = new THREE.Group();
        g.position.set(sp.x, ym, sp.z);
        g.rotation.y = -sp.heading;
        g.rotation.z = pitch;
        const slab = new THREE.Mesh(new THREE.BoxGeometry(segLen, 0.55, deckW), deckMat);
        slab.position.y = -0.14;
        slab.receiveShadow = true;
        slab.castShadow = true;
        g.add(slab);
        if (road.bridgeParapet !== false) {
          for (const side of [-1, 1]) {
            const p = new THREE.Mesh(new THREE.BoxGeometry(segLen, 1.05, 0.42), curbMat);
            p.position.set(0, 0.55, side * (deckW * 0.5 - 0.21));
            p.castShadow = true;
            g.add(p);
          }
        }
        this.staticGroup.add(g);

        // Concrete bridge piers every ~16m where elevated > 1.2m
        if (i % 3 === 1 && ym > 1.2) {
          for (const side of [-1, 1]) {
            const pier = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.65, ym, 10), curbMat);
            pier.position.set(sp.x + sp.rx * side * (deckW * 0.32), ym * 0.5 - 0.15, sp.z + sp.rz * side * (deckW * 0.32));
            pier.castShadow = true;
            this.staticGroup.add(pier);
          }
        }
      }
    }

    // Concrete box/arch culvert beneath road midpoint
    if (road.structureType === 'culvert') {
      const mid = sampleRoadAt(geom, length * 0.5);
      const hw = halfWidthTotal + 1.6;
      const waterMat = new THREE.MeshBasicMaterial({ color: 0x0ea5e9 });
      const cg = new THREE.Group();
      cg.position.set(mid.x, 0, mid.z);
      cg.rotation.y = -mid.heading;
      const stream = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.08, (hw + 4.5) * 2), waterMat);
      stream.position.y = 0.02;
      cg.add(stream);
      for (const side of [-1, 1]) {
        const wall = new THREE.Mesh(new THREE.BoxGeometry(5.6, 1.4, 0.7), curbMat);
        wall.position.set(0, 0.65, side * hw);
        wall.castShadow = true;
        cg.add(wall);
        const hole = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.75, 0.78), drainMat);
        hole.position.set(0, 0.38, side * hw);
        cg.add(hole);
      }
      this.staticGroup.add(cg);
    }

    // Roadside W-beam steel guardrails
    if (road.guardrailsLeft || road.guardrailsRight) {
      const sides = [
        ...(road.guardrailsLeft ? [-1] : []),
        ...(road.guardrailsRight ? [1] : []),
      ];
      for (const side of sides) {
        const sideHalf = side === 1 ? geom.rightHalfWidth : geom.leftHalfWidth;
        const lat = side * (sideHalf + 0.55);
        for (let d = startD + 2; d < endD - 2; d += 4.5) {
          const segL = Math.min(4.5, endD - 2 - d);
          const p = sampleRoadAt(geom, d + segL * 0.5);
          const elev = getRoadElevationAt(road, d + segL * 0.5, length);
          const rail = new THREE.Mesh(new THREE.BoxGeometry(segL + 0.1, 0.28, 0.12), steelMat);
          rail.position.set(p.x + p.rx * lat, elev + 0.72, p.z + p.rz * lat);
          rail.rotation.y = -p.heading;
          this.staticGroup.add(rail);
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.85, 0.14), poleMat);
          post.position.set(p.x + p.rx * lat, elev + 0.42, p.z + p.rz * lat);
          this.staticGroup.add(post);
        }
      }
    }

    // Storm water curb inlets
    if (road.stormDrains) {
      for (let d = startD + 8; d < endD - 6; d += 18) {
        const p = sampleRoadAt(geom, d);
        for (const side of [-1, 1]) {
          const sideHalf = side === 1 ? geom.rightHalfWidth : geom.leftHalfWidth;
          const lat = side * (sideHalf - 0.35);
          const grate = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.04, 0.55), drainMat);
          grate.position.set(p.x + p.rx * lat, 0.165, p.z + p.rz * lat);
          grate.rotation.y = -p.heading;
          this.staticGroup.add(grate);
        }
      }
    }

    // Street lighting along road (cobra, solar LED, double boulevard, pedestrian)
    if (road.streetLighting && road.streetLighting !== 'none') {
      const spacing = Math.max(12, road.lightingSpacing ?? 24);
      for (let d = startD + spacing * 0.5; d < endD - 4; d += spacing) {
        const p = sampleRoadAt(geom, d);
        const elev = getRoadElevationAt(road, d, length);
        if (road.streetLighting === 'double') {
          this.addStreetLampMesh(p.x, elev, p.z, p.heading, 'light_double', poleMat);
        } else {
          const latR = geom.rightHalfWidth + 1.1;
          const latL = geom.leftHalfWidth + 1.1;
          const kind = road.streetLighting === 'solar' ? 'light_solar' : road.streetLighting === 'pedestrian' ? 'light_pedestrian' : 'light_cobra';
          this.addStreetLampMesh(p.x + p.rx * latR, elev, p.z + p.rz * latR, p.heading + Math.PI / 2, kind, poleMat);
          this.addStreetLampMesh(p.x - p.rx * latL, elev, p.z - p.rz * latL, p.heading - Math.PI / 2, kind, poleMat);
        }
      }
    }
  }

  private addStreetLampMesh(
    x: number,
    y: number,
    z: number,
    heading: number,
    kind: 'light_cobra' | 'light_solar' | 'light_double' | 'light_pedestrian',
    poleMat: THREE.MeshStandardMaterial,
  ): void {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = -heading;
    const h = kind === 'light_pedestrian' ? 3.2 : kind === 'light_double' ? 8.2 : 7.4;
    const isNight = this.currentMood === 'night';
    const isDusk = this.currentMood === 'dusk';
    const lampMat = new THREE.MeshStandardMaterial({
      color: 0xfef9c3,
      emissive: kind === 'light_solar' ? 0xe0f2fe : 0xfde68a,
      emissiveIntensity: isNight ? 5.2 : isDusk ? 3.4 : this.currentMood === 'golden' ? 1.4 : 0.15,
      roughness: 0.2,
    });
    this.lampMats.push(lampMat);

    // Subtle additive ground light pool for night/dusk ambiance
    const poolRadius = kind === 'light_pedestrian' ? 4.5 : kind === 'light_double' ? 10.5 : 8.5;
    const poolMat = new THREE.MeshBasicMaterial({
      color: kind === 'light_solar' ? 0xbae6fd : 0xfef08a,
      transparent: true,
      opacity: isNight ? 0.34 : isDusk ? 0.18 : 0.0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.lampPoolMats.push(poolMat);
    const poolGeo = new THREE.CircleGeometry(poolRadius, 18);
    poolGeo.rotateX(-Math.PI / 2);
    const pool = new THREE.Mesh(poolGeo, poolMat);
    pool.position.set(kind === 'light_double' || kind === 'light_pedestrian' ? 0 : 1.5, 0.22, 0);
    g.add(pool);

    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.16, h, 8), poleMat);
    pole.position.y = h * 0.5;
    pole.castShadow = true;
    g.add(pole);

    if (kind === 'light_pedestrian') {
      const globe = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), lampMat);
      globe.position.y = h + 0.12;
      g.add(globe);
    } else if (kind === 'light_double') {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.12, 0.12), poleMat);
      bar.position.y = h;
      g.add(bar);
      for (const ox of [-1.45, 1.45]) {
        const lum = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.16, 0.34), lampMat);
        lum.position.set(ox, h - 0.08, 0);
        g.add(lum);
      }
    } else {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.12, 0.12), poleMat);
      arm.position.set(0.85, h, 0);
      g.add(arm);
      const lum = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.14, 0.36), lampMat);
      lum.position.set(1.55, h - 0.06, 0);
      g.add(lum);
      if (kind === 'light_solar') {
        const pvMat = new THREE.MeshStandardMaterial({ color: 0x1e3a8a, roughness: 0.22, metalness: 0.65 });
        const panel = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.06, 1.0), pvMat);
        panel.position.set(-0.05, h + 0.65, 0);
        panel.rotation.z = -0.35;
        panel.castShadow = true;
        g.add(panel);
        const batBox = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.55, 0.32), poleMat);
        batBox.position.set(0, h * 0.45, 0);
        g.add(batBox);
      }
    }
    this.staticGroup.add(g);
  }

  private addFenceLoop3D(
    parent: THREE.Group,
    pts: { x: number; z: number }[],
    style: FenceStyle,
    heightM: number,
    closed = true,
    color?: string,
  ): void {
    const h = Math.max(0.8, Math.min(4.5, heightM || 1.8));
    const baseColor =
      color ||
      (style === 'brick' ? '#9a3412' : style === 'timber' ? '#854d0e' : style === 'palisade' ? '#1e293b' : '#64748b');
    const postMat = new THREE.MeshStandardMaterial({ color: baseColor, roughness: 0.7, metalness: style === 'palisade' || style === 'chain_link' ? 0.6 : 0.1 });
    const panelMat = new THREE.MeshStandardMaterial({
      color: baseColor,
      roughness: 0.75,
      metalness: style === 'chain_link' ? 0.5 : 0.05,
      transparent: style === 'chain_link' || style === 'wire' || style === 'palisade',
      opacity: style === 'chain_link' ? 0.42 : style === 'wire' ? 0.32 : style === 'palisade' ? 0.85 : 1.0,
    });
    const segCount = closed ? pts.length : pts.length - 1;
    for (let i = 0; i < segCount; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len < 0.2) continue;
      const ang = Math.atan2(dz, dx);
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, h + 0.15, 0.16), postMat);
      post.position.set(a.x, (h + 0.15) * 0.5, a.z);
      parent.add(post);
      const thick = style === 'brick' ? 0.22 : style === 'timber' ? 0.1 : 0.06;
      const panel = new THREE.Mesh(new THREE.BoxGeometry(len, h * (style === 'wire' ? 0.25 : 0.92), thick), panelMat);
      panel.position.set((a.x + b.x) * 0.5, h * 0.5, (a.z + b.z) * 0.5);
      panel.rotation.y = -ang;
      panel.castShadow = style !== 'wire';
      parent.add(panel);
    }
    if (!closed && pts.length > 0) {
      const last = pts[pts.length - 1];
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, h + 0.15, 0.16), postMat);
      post.position.set(last.x, (h + 0.15) * 0.5, last.z);
      parent.add(post);
    }
  }

  private getBillboardTexture(prop: EnvProp): THREE.CanvasTexture {
    const key = `${prop.id}:${prop.text || ''}:${prop.color || ''}:${prop.textColor || ''}:${prop.imageDataUrl ? prop.imageDataUrl.slice(0, 48) + prop.imageDataUrl.length : ''}`;
    const cached = this.billboardTexCache.get(key);
    if (cached) return cached;
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 256;
    const ctx = c.getContext('2d')!;
    const drawText = () => {
      if (prop.text) {
        ctx.fillStyle = prop.textColor || '#ffffff';
        ctx.font = 'bold 48px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(prop.text, 256, prop.imageDataUrl ? 212 : 128);
      }
    };
    ctx.fillStyle = prop.color || '#0f172a';
    ctx.fillRect(0, 0, 512, 256);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 8;
    ctx.strokeRect(6, 6, 500, 244);
    drawText();
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    if (prop.imageDataUrl) {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        ctx.clearRect(0, 0, 512, 256);
        ctx.drawImage(img, 0, 0, 512, 256);
        if (prop.text) {
          ctx.fillStyle = 'rgba(15,23,42,0.58)';
          ctx.fillRect(0, 180, 512, 76);
          drawText();
        }
        tex.needsUpdate = true;
      };
      img.src = prop.imageDataUrl;
    }
    this.billboardTexCache.set(key, tex);
    return tex;
  }

  private buildEnvProp3D(prop: EnvProp): void {
    const g = new THREE.Group();
    g.position.set(prop.x, 0, prop.z);
    g.rotation.y = -prop.rotation;

    const fenceLoop = getPropFenceLoop(prop);

    if (prop.type === 'grass_patch') {
      const pts = getPropContourLocal(prop, 0);
      if (pts.length >= 3) {
        const shape = new THREE.Shape();
        shape.moveTo(pts[0].x, -pts[0].z);
        for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i].x, -pts[i].z);
        shape.closePath();
        const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.08, bevelEnabled: false });
        geo.rotateX(-Math.PI / 2);
        const mesh = new THREE.Mesh(
          geo,
          new THREE.MeshStandardMaterial({ color: prop.color || '#65a30d', roughness: 0.96 }),
        );
        mesh.position.y = 0.01;
        mesh.receiveShadow = true;
        g.add(mesh);
      }
      if (fenceLoop) this.addFenceLoop3D(g, fenceLoop, prop.fence!.style, prop.fence!.heightM, true, prop.fence!.color);
      this.staticGroup.add(g);
      return;
    }

    if (prop.type === 'billboard') {
      const dims = getPropDimensions(prop);
      const w = dims.width;
      const h = Math.max(2.2, dims.height * 0.56);
      const poleMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.7, roughness: 0.4 });
      const postL = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 5.2, 8), poleMat);
      postL.position.set(-w * 0.3, 2.6, 0);
      const postR = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 5.2, 8), poleMat);
      postR.position.set(w * 0.3, 2.6, 0);
      const tex = this.getBillboardTexture(prop);
      const board = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, 0.36),
        new THREE.MeshStandardMaterial({
          map: tex,
          roughness: 0.4,
          emissive: this.currentMood === 'night' ? 0x38bdf8 : 0x000000,
          emissiveIntensity: this.currentMood === 'night' ? 0.35 : 0,
        }),
      );
      board.position.y = 5.2 + h * 0.5;
      board.castShadow = true;
      g.add(postL, postR, board);
      if (fenceLoop) this.addFenceLoop3D(g, fenceLoop, prop.fence!.style, prop.fence!.heightM, true, prop.fence!.color);
      this.staticGroup.add(g);
      return;
    }

    if (isBuildingType(prop.type)) {
      const meta = BUILDING_META[prop.type]!;
      const dims = getPropDimensions(prop);
      const w = dims.width;
      const d = dims.depth;
      const h = dims.height;
      const pts = getPropContourLocal(prop, 0);
      const tex = this.facadeTextures[Math.abs(Math.round(prop.x + prop.z)) % this.facadeTextures.length];
      const mat = new THREE.MeshStandardMaterial({
        color: prop.color || meta.color,
        map: prop.type === 'filling_station' || prop.type.startsWith('house_') ? undefined : tex,
        roughness: 0.78,
        metalness: 0.08,
        emissive: this.currentMood === 'night' ? 0x334155 : this.currentMood === 'dusk' ? 0x1e293b : 0x000000,
        emissiveIntensity: this.currentMood === 'night' ? 0.35 : this.currentMood === 'dusk' ? 0.16 : 0.0,
      });
      this.buildingMats.push(mat);

      if (prop.type === 'filling_station') {
        // Fueling canopy on columns + fuel pumps + convenience shop
        const canopy = new THREE.Mesh(
          new THREE.BoxGeometry(w * 0.72, 0.75, d * 0.58),
          new THREE.MeshStandardMaterial({ color: prop.color || meta.roofColor, roughness: 0.5 }),
        );
        canopy.position.set(-w * 0.1, h, d * 0.12);
        canopy.castShadow = true;
        g.add(canopy);
        const colMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 });
        for (const cx of [-w * 0.34, w * 0.14]) {
          for (const cz of [-d * 0.08, d * 0.32]) {
            const col = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.3, h, 8), colMat);
            col.position.set(cx, h * 0.5, cz);
            g.add(col);
          }
        }
        const shop = new THREE.Mesh(new THREE.BoxGeometry(w * 0.38, h * 0.72, d * 0.72), mat);
        shop.position.set(w * 0.34, h * 0.36, -d * 0.1);
        shop.castShadow = true;
        g.add(shop);
        const pumpMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.4 });
        for (const px of [-w * 0.2, 0]) {
          const pump = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.8, 1.4), pumpMat);
          pump.position.set(px, 0.9, d * 0.12);
          g.add(pump);
        }
      } else if (pts.length >= 3) {
        const shape = new THREE.Shape();
        shape.moveTo(pts[0].x, -pts[0].z);
        for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i].x, -pts[i].z);
        shape.closePath();
        const geo = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false });
        geo.rotateX(-Math.PI / 2);
        const body = new THREE.Mesh(geo, mat);
        body.castShadow = true;
        body.receiveShadow = true;
        g.add(body);

        const roofMat = new THREE.MeshStandardMaterial({ color: meta.roofColor, roughness: 0.82 });
        if (prop.type.startsWith('house_')) {
          const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(w, d) * 0.56, Math.min(4.2, h * 0.58), 4), roofMat);
          roof.rotation.y = Math.PI / 4;
          roof.position.y = h + Math.min(4.2, h * 0.58) * 0.48;
          roof.castShadow = true;
          g.add(roof);
        } else {
          const roofGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.42, bevelEnabled: false });
          roofGeo.rotateX(-Math.PI / 2);
          const roof = new THREE.Mesh(roofGeo, roofMat);
          roof.position.y = h;
          g.add(roof);
        }

        if (prop.type === 'hospital' || prop.type === 'clinic') {
          const crossMat = new THREE.MeshBasicMaterial({ color: prop.type === 'hospital' ? 0xdc2626 : 0x16a34a });
          const c1 = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.25, 0.9), crossMat);
          const c2 = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.25, 3.2), crossMat);
          c1.position.y = h + 0.55;
          c2.position.y = h + 0.55;
          g.add(c1, c2);
        } else if (prop.type === 'school') {
          const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 7, 6), new THREE.MeshStandardMaterial({ color: 0xe2e8f0 }));
          pole.position.set(w * 0.35, 3.5, d * 0.35);
          const flag = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.0, 0.08), new THREE.MeshBasicMaterial({ color: 0xf59e0b }));
          flag.position.set(w * 0.35 + 0.9, 6.4, d * 0.35);
          g.add(pole, flag);
        }
      }

      if (fenceLoop) this.addFenceLoop3D(g, fenceLoop, prop.fence!.style, prop.fence!.heightM, true, prop.fence!.color);
      this.staticGroup.add(g);
      return;
    }

    if (prop.type === 'tree_pine') {
      const trunk = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18 * prop.scale, 0.28 * prop.scale, 2.0 * prop.scale, 7),
        new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.92 }),
      );
      trunk.position.y = prop.scale;
      g.add(trunk);
      const coneMat = new THREE.MeshStandardMaterial({ color: 0x166534, roughness: 0.85 });
      for (let i = 0; i < 3; i++) {
        const cone = new THREE.Mesh(new THREE.ConeGeometry((2.1 - i * 0.5) * prop.scale, (2.8 - i * 0.3) * prop.scale, 7), coneMat);
        cone.position.y = (2.2 + i * 1.4) * prop.scale;
        cone.castShadow = true;
        g.add(cone);
      }
    } else if (prop.type === 'tree_palm') {
      const trunk = new THREE.Mesh(
        new THREE.CylinderGeometry(0.16 * prop.scale, 0.26 * prop.scale, 5.2 * prop.scale, 7),
        new THREE.MeshStandardMaterial({ color: 0x8d6e63, roughness: 0.92 }),
      );
      trunk.position.y = 2.6 * prop.scale;
      trunk.castShadow = true;
      g.add(trunk);
      const frondMat = new THREE.MeshStandardMaterial({ color: 0x65a30d, roughness: 0.82 });
      for (let i = 0; i < 6; i++) {
        const fr = new THREE.Mesh(new THREE.BoxGeometry(2.6 * prop.scale, 0.12 * prop.scale, 0.45 * prop.scale), frondMat);
        const a = (i * Math.PI * 2) / 6;
        fr.position.set(Math.cos(a) * 1.1 * prop.scale, 5.1 * prop.scale, Math.sin(a) * 1.1 * prop.scale);
        fr.rotation.y = -a;
        fr.rotation.z = -0.35;
        g.add(fr);
      }
    } else if (prop.type === 'bush') {
      const bMat = new THREE.MeshStandardMaterial({ color: 0x4d7c0f, roughness: 0.88 });
      const b1 = new THREE.Mesh(new THREE.DodecahedronGeometry(1.05 * prop.scale, 0), bMat);
      b1.position.y = 0.65 * prop.scale;
      b1.scale.set(1.2, 0.72, 1.0);
      b1.castShadow = true;
      g.add(b1);
    } else {
      g.add(createTreeGroup(prop.scale, Math.abs(Math.round(prop.x))));
    }
    this.staticGroup.add(g);
  }

  private buildStreetAsset3D(
    asset: StreetAsset,
    poleMat: THREE.MeshStandardMaterial,
    housingMat: THREE.MeshStandardMaterial,
    curbMat: THREE.MeshStandardMaterial,
    standard: RoadStandard = 'SADC',
  ): void {
    if (
      asset.type === 'light_cobra' ||
      asset.type === 'light_solar' ||
      asset.type === 'light_double' ||
      asset.type === 'light_pedestrian'
    ) {
      this.addStreetLampMesh(asset.x, 0, asset.z, asset.rotation, asset.type, poleMat);
      return;
    }

    const g = new THREE.Group();
    g.position.set(asset.x, 0, asset.z);
    g.rotation.y = -asset.rotation;

    if (asset.type === 'fence') {
      const len = Math.max(2, asset.length ?? 16);
      const pts = asset.points && asset.points.length >= 2
        ? asset.points
        : [{ x: -len * 0.5, z: 0 }, { x: len * 0.5, z: 0 }];
      this.addFenceLoop3D(g, pts, asset.fenceStyle ?? 'palisade', asset.height ?? 2.0, false);
      this.staticGroup.add(g);
      return;
    }

    if (asset.type === 'signal_mast' || asset.type === 'signal_head') {
      const h = asset.type === 'signal_mast' ? (asset.height ?? 6.2) : (asset.height ?? 3.2);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, h, 8), poleMat);
      pole.position.y = h * 0.5;
      pole.castShadow = true;
      g.add(pole);
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.45, 0.45), housingMat);
      if (asset.type === 'signal_mast') {
        const arm = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.18, 0.18), poleMat);
        arm.position.set(2.1, h - 0.1, 0);
        g.add(arm);
        box.position.set(3.9, h - 0.85, 0);
      } else {
        box.position.set(0, h + 0.5, 0);
      }
      g.add(box);
      const redMat = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 0.1 });
      const yelMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xf59e0b, emissiveIntensity: 0.1 });
      const grnMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x22c55e, emissiveIntensity: 2.0 });
      [0.42, 0, -0.42].forEach((oy, idx) => {
        const lens = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), idx === 0 ? redMat : idx === 1 ? yelMat : grnMat);
        lens.position.set(box.position.x, box.position.y + oy, box.position.z + 0.24);
        g.add(lens);
      });
      if (asset.nodeId && asset.roadId) {
        this.signalHeads.push({ nodeId: asset.nodeId, roadId: asset.roadId, redMat, yellowMat: yelMat, greenMat: grnMat });
      }
    } else if (asset.type === 'guardrail') {
      const len = asset.length ?? 10;
      const beam = new THREE.Mesh(new THREE.BoxGeometry(len, 0.3, 0.14), new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.7, roughness: 0.35 }));
      beam.position.y = 0.72;
      beam.castShadow = true;
      g.add(beam);
      for (let x = -len * 0.45; x <= len * 0.45 + 0.1; x += 2.5) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.85, 0.14), poleMat);
        post.position.set(x, 0.42, 0);
        g.add(post);
      }
    } else if (asset.type === 'drain') {
      const grate = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.08, 0.75), new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.6, roughness: 0.5 }));
      grate.position.y = 0.17;
      g.add(grate);
    } else if (asset.type === 'bench') {
      const seat = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.16, 0.65), new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.82 }));
      seat.position.y = 0.52;
      seat.castShadow = true;
      g.add(seat);
      const back = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.48, 0.1), new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.82 }));
      back.position.set(0, 0.85, -0.26);
      g.add(back);
    } else if (asset.type === 'bus_shelter') {
      const roof = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.18, 2.1), poleMat);
      roof.position.y = 2.55;
      roof.castShadow = true;
      g.add(roof);
      const backGlass = new THREE.Mesh(
        new THREE.BoxGeometry(4.6, 2.2, 0.1),
        new THREE.MeshPhysicalMaterial({ color: 0xbae6fd, transparent: true, opacity: 0.42, roughness: 0.1 }),
      );
      backGlass.position.set(0, 1.3, -0.92);
      g.add(backGlass);
      for (const ox of [-2.2, 2.2]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2.5, 6), poleMat);
        post.position.set(ox, 1.25, -0.92);
        g.add(post);
      }
    } else if (asset.type === 'bus_stop') {
      const bayPts = getBusStopBayPoints(asset);
      const b = getPolygonBounds(bayPts);
      const bayShape = new THREE.Shape();
      bayShape.moveTo(bayPts[0].x, bayPts[0].z);
      for (let i = 1; i < bayPts.length; i++) {
        bayShape.lineTo(bayPts[i].x, bayPts[i].z);
      }
      bayShape.closePath();
      const bayGeo = new THREE.ExtrudeGeometry(bayShape, { depth: 0.05, bevelEnabled: false });
      bayGeo.rotateX(Math.PI / 2);
      const isMerged = asset.mergedWithRoad !== false;
      const isPaused = asset.busStopActive === false;
      const bayMat = new THREE.MeshBasicMaterial({
        color: isPaused ? 0x94a3b8 : 0xfacc15,
        transparent: true,
        opacity: isMerged ? 0.14 : 0.36,
      });
      const bay = new THREE.Mesh(bayGeo, bayMat);
      bay.position.y = isMerged ? 0.162 : 0.19;
      g.add(bay);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.7, 6), poleMat);
      pole.position.set(b.minX + Math.min(1.5, (b.maxX - b.minX) * 0.15), 1.35, b.maxZ + 0.15);
      g.add(pole);
      const signMat = new THREE.MeshBasicMaterial({ map: getSignTexture3D('bus_stop', standard), transparent: true, side: THREE.DoubleSide });
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9), signMat);
      plate.position.set(b.minX + Math.min(1.5, (b.maxX - b.minX) * 0.15), 2.65, b.maxZ + 0.15);
      g.add(plate);
      // Waiting passengers in 3D at bus stop
      const waiting = Math.max(0, Math.min(8, asset.waitingCount ?? 3));
      const shirtHex = [0xe11d48, 0x2563eb, 0x16a34a, 0xd97706, 0x7c3aed, 0x0ea5e9];
      for (let i = 0; i < waiting; i++) {
        const pxW = b.cx - 1.8 + (i % 4) * 1.15;
        const pzW = b.maxZ + 0.8 + Math.floor(i / 4) * 0.8;
        const body = new THREE.Mesh(
          new THREE.CylinderGeometry(0.18, 0.22, 1.05, 8),
          new THREE.MeshStandardMaterial({ color: shirtHex[i % shirtHex.length], roughness: 0.7 }),
        );
        body.position.set(pxW, 0.72, pzW);
        const head = new THREE.Mesh(
          new THREE.SphereGeometry(0.18, 8, 8),
          new THREE.MeshStandardMaterial({ color: 0xf1c27d, roughness: 0.65 }),
        );
        head.position.set(pxW, 1.45, pzW);
        g.add(body, head);
      }
    } else if (asset.type === 'parking_bay') {
      const len = asset.length ?? 14;
      const wid = asset.width ?? 2.6;
      const bayMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.9 });
      const pad = new THREE.Mesh(new THREE.BoxGeometry(len, 0.04, wid), bayMat);
      pad.position.y = 0.16;
      g.add(pad);
      const lineMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
      const slots = Math.max(2, Math.round(len / 5.5));
      for (let i = 0; i <= slots; i++) {
        const lx = -len * 0.5 + (len * i) / slots;
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.05, wid), lineMat);
        bar.position.set(lx, 0.17, 0);
        g.add(bar);
      }
      const edge = new THREE.Mesh(new THREE.BoxGeometry(len, 0.05, 0.14), lineMat);
      edge.position.set(0, 0.17, -wid * 0.5);
      g.add(edge);
    } else if (asset.type === 'bollard') {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.95, 8), new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.45 }));
      b.position.y = 0.48;
      b.castShadow = true;
      g.add(b);
    } else if (asset.type === 'wheelchair_ramp') {
      const ramp = new THREE.Mesh(
        new THREE.BoxGeometry(2.2, 0.14, 1.5),
        new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.8 }),
      );
      ramp.rotation.x = 0.08;
      ramp.position.y = 0.1;
      const strip = new THREE.Mesh(
        new THREE.BoxGeometry(2.1, 0.16, 0.28),
        new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.6 }),
      );
      strip.position.set(0, 0.12, 0.55);
      g.add(ramp, strip);
    } else if (
      asset.type === 'sign_stop' ||
      asset.type === 'sign_yield' ||
      asset.type === 'sign_speed' ||
      asset.type === 'sign_warning' ||
      asset.type === 'sign_hospital' ||
      asset.type === 'sign_school' ||
      asset.type === 'sign_ped_crossing' ||
      asset.type === 'sign_bus_stop'
    ) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.5, 6), poleMat);
      p.position.y = 1.25;
      g.add(p);
      const kind =
        asset.type === 'sign_stop' ? 'stop'
          : asset.type === 'sign_yield' ? 'yield'
            : asset.type === 'sign_speed' ? 'speed'
              : asset.type === 'sign_hospital' ? 'hospital'
                : asset.type === 'sign_school' ? 'school'
                  : asset.type === 'sign_ped_crossing' ? 'ped_crossing'
                    : asset.type === 'sign_bus_stop' ? 'bus_stop'
                      : 'warning';
      const signMat = new THREE.MeshBasicMaterial({
        map: getSignTexture3D(kind, standard, asset.speedLimit ?? 60),
        transparent: true,
        side: THREE.DoubleSide,
      });
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(1.05, 1.05), signMat);
      plate.position.y = 2.5;
      g.add(plate);
    }
    void curbMat;
    this.staticGroup.add(g);
  }

  private syncMapGround3D(sim: TrafficSimulation): void {
    const cfg = sim.network.mapBackground;
    const enabled = cfg && cfg.provider !== 'none' && cfg.showIn3D !== false;

    // Center 3D map ground on the active project's bounding box instead of hardcoded (0, 0)
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const n of sim.network.nodes) {
      if (n.x < minX) minX = n.x;
      if (n.x > maxX) maxX = n.x;
      if (n.z < minZ) minZ = n.z;
      if (n.z > maxZ) maxZ = n.z;
    }
    for (const p of sim.network.envProps || []) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    }
    const cx = Number.isFinite(minX) ? Math.round((minX + maxX) * 0.5) : 0;
    const cz = Number.isFinite(minZ) ? Math.round((minZ + maxZ) * 0.5) : 0;
    const rawSpan = Number.isFinite(minX) ? Math.max(240, maxX - minX + 180, maxZ - minZ + 180) : 340;
    const span = Math.min(2400, Math.ceil(rawSpan / 60) * 60);

    const key = enabled
      ? `${cfg.provider}_${cfg.originLat}_${cfg.originLng}_${cfg.opacity}_${cx}_${cz}_${span}_${cfg.customUrl ?? ''}_${cfg.imageDataUrl?.slice(0, 32) ?? ''}`
      : 'none';
    if (key === this.activeMapKey) return;
    this.activeMapKey = key;

    if (this.mapGroundMesh) {
      this.scene.remove(this.mapGroundMesh);
      this.mapGroundMesh.geometry.dispose();
      const mat = this.mapGroundMesh.material as THREE.MeshBasicMaterial;
      mat.map?.dispose();
      mat.dispose();
      this.mapGroundMesh = null;
    }

    if (!enabled || !cfg) return;
    buildMapGroundCanvas3D(cfg, span, cx, cz).then((canvas) => {
      if (this.disposed || this.activeMapKey !== key || !canvas) return;
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        opacity: Math.max(0.15, Math.min(1, cfg.opacity ?? 0.72)),
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(span, span), mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(cx, 0.005, cz);
      this.scene.add(mesh);
      this.mapGroundMesh = mesh;
    });
  }

  private syncErrorPins3D(snapshot: SimulationSnapshot): void {
    const errs = snapshot.errors || [];
    const hash = errs.map((e) => `${e.id}_${e.x.toFixed(1)}_${e.z.toFixed(1)}`).join('|');
    if (hash === this.activeErrorHash) return;
    this.activeErrorHash = hash;

    this.errorGroup.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
      }
    });
    this.errorGroup.clear();

    const poleMat = new THREE.MeshBasicMaterial({ color: 0x1e293b });
    const errFlagMat = new THREE.MeshBasicMaterial({ color: 0xdc2626, side: THREE.DoubleSide });
    const warnFlagMat = new THREE.MeshBasicMaterial({ color: 0xd97706, side: THREE.DoubleSide });

    for (const e of errs) {
      const g = new THREE.Group();
      g.position.set(e.x, 0, e.z);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 9, 6), poleMat);
      pole.position.y = 4.5;
      const flag = new THREE.Mesh(
        new THREE.PlaneGeometry(3.2, 2.0),
        e.severity === 'error' ? errFlagMat : warnFlagMat,
      );
      flag.position.set(1.6, 8.2, 0);
      g.add(pole, flag);
      this.errorGroup.add(g);
    }
  }

  private syncLifeMeshes(pedestrians: PedestrianState[], animals: AnimalState[]): void {
    const aliveP = new Set<number>();
    for (const p of pedestrians) {
      aliveP.add(p.id);
      let entry = this.pedMeshes.get(p.id);
      if (!entry) {
        const group = new THREE.Group();
        const shirt = new THREE.MeshStandardMaterial({ color: p.shirtColor, roughness: 0.8 });
        const pants = new THREE.MeshStandardMaterial({ color: p.pantsColor, roughness: 0.85 });
        const skin = new THREE.MeshStandardMaterial({ color: 0xfcd34d, roughness: 0.75 });
        const torso = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.62, 0.42), shirt);
        torso.position.y = 1.05;
        torso.castShadow = true;
        const head = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 8), skin);
        head.position.y = 1.54;
        const legL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.72, 0.14), pants);
        legL.position.set(0, 0.36, -0.1);
        const legR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.72, 0.14), pants);
        legR.position.set(0, 0.36, 0.1);
        group.add(torso, head, legL, legR);
        this.lifeGroup.add(group);
        entry = { group, legL, legR };
        this.pedMeshes.set(p.id, entry);
      }
      entry.group.position.set(p.x, 0.18, p.z);
      entry.group.rotation.y = -p.heading;
      const swing = Math.sin(p.walkPhase) * 0.42;
      entry.legL.rotation.z = swing;
      entry.legR.rotation.z = -swing;
    }
    for (const [id, entry] of this.pedMeshes.entries()) {
      if (!aliveP.has(id)) {
        entry.group.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
        this.lifeGroup.remove(entry.group);
        this.pedMeshes.delete(id);
      }
    }

    const aliveA = new Set<number>();
    for (const a of animals) {
      aliveA.add(a.id);
      let entry = this.animalMeshes.get(a.id);
      if (!entry) {
        const group = new THREE.Group();
        const mat = new THREE.MeshStandardMaterial({ color: a.color, roughness: 0.85 });
        const extra: THREE.Object3D[] = [];
        if (a.species === 'bird') {
          const body = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.22, 0.28), mat);
          const wingL = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.06, 0.95), mat);
          wingL.position.set(0, 0.06, -0.5);
          const wingR = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.06, 0.95), mat);
          wingR.position.set(0, 0.06, 0.5);
          group.add(body, wingL, wingR);
          extra.push(wingL, wingR);
        } else {
          const s = a.species === 'deer' ? 1.0 : a.species === 'sheep' ? 0.78 : 0.58;
          const body = new THREE.Mesh(new THREE.BoxGeometry(1.35 * s, 0.6 * s, 0.58 * s), mat);
          body.position.y = 0.72 * s;
          body.castShadow = true;
          const head = new THREE.Mesh(new THREE.BoxGeometry(0.45 * s, 0.36 * s, 0.34 * s), mat);
          head.position.set(0.8 * s, 1.15 * s, 0);
          group.add(body, head);
          for (const [ox, oz] of [[0.42, -0.2], [0.42, 0.2], [-0.42, -0.2], [-0.42, 0.2]]) {
            const leg = new THREE.Mesh(new THREE.BoxGeometry(0.14 * s, 0.52 * s, 0.14 * s), mat);
            leg.position.set(ox * s, 0.26 * s, oz * s);
            group.add(leg);
            extra.push(leg);
          }
        }
        this.lifeGroup.add(group);
        entry = { group, extra };
        this.animalMeshes.set(a.id, entry);
      }
      entry.group.position.set(a.x, a.y, a.z);
      entry.group.rotation.y = -a.heading;
      if (a.species === 'bird' && entry.extra && entry.extra.length === 2) {
        const flap = Math.sin(a.gaitPhase) * 0.55;
        entry.extra[0].rotation.x = flap;
        entry.extra[1].rotation.x = -flap;
      } else if (entry.extra && entry.extra.length === 4) {
        const g = Math.sin(a.gaitPhase) * 0.25;
        entry.extra[0].rotation.z = g;
        entry.extra[1].rotation.z = -g;
        entry.extra[2].rotation.z = -g;
        entry.extra[3].rotation.z = g;
      }
    }
    for (const [id, entry] of this.animalMeshes.entries()) {
      if (!aliveA.has(id)) {
        entry.group.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
        this.lifeGroup.remove(entry.group);
        this.animalMeshes.delete(id);
      }
    }
  }
}
