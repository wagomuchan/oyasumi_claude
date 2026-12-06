import * as THREE from 'three';
import { GRID, BUBBLE_GRID, GRID_SPAN, PLATE_WELL_Y } from './sim.js';
import {
  HOTCAKE_VERT,
  HOTCAKE_FRAG,
  PAN_VERT,
  PAN_FRAG,
  WOOD_VERT,
  WOOD_FRAG,
  STOVETOP_VERT,
  STOVETOP_FRAG,
  FLAME_VERT,
  FLAME_FRAG,
  STEAM_VERT,
  STEAM_FRAG,
  SHIMMER_FRAG,
  TABLE_WOOD_VERT,
  TABLE_WOOD_FRAG,
  PLATE_VERT,
  PLATE_FRAG,
  BUTTER_VERT,
  BUTTER_FRAG,
  SYRUP_VERT,
  SYRUP_FRAG,
  CEILING_VERT,
  CEILING_FRAG,
} from './shaders.js';

function createRoundedButterGeometry(w = 1, h = 0.50, d = 1) {
  const geo = new THREE.BoxGeometry(w, h, d, 10, 8, 10);
  const pos = geo.attributes.position;
  const rx = w * 0.5;
  const ry = h * 0.5;
  const rz = d * 0.5;
  const bevel = 0.24; // Softly rounded square pat corners

  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const ix = Math.max(-rx + bevel * rx, Math.min(rx - bevel * rx, v.x));
    const iy = Math.max(-ry + bevel * ry * 1.4, Math.min(ry - bevel * ry * 1.4, v.y));
    const iz = Math.max(-rz + bevel * rz, Math.min(rz - bevel * rz, v.z));
    const dx = v.x - ix;
    const dy = v.y - iy;
    const dz = v.z - iz;
    const dl = Math.hypot(dx, dy, dz);
    if (dl > 1e-5) {
      const targetR = Math.min(rx, ry * 1.4, rz) * bevel;
      const sx = Math.abs(v.x) / rx;
      const sy = Math.abs(v.y) / ry;
      const sz = Math.abs(v.z) / rz;
      const cornerFactor = Math.max(0, Math.min(1, (Math.max(sx, sy, sz) - (1 - bevel)) / bevel));
      if (cornerFactor > 0) {
        const nx = ix + (dx / dl) * targetR;
        const ny = iy + (dy / dl) * targetR;
        const nz = iz + (dz / dl) * targetR;
        v.x = v.x + (nx - v.x) * 0.85;
        v.y = v.y + (ny - v.y) * 0.85;
        v.z = v.z + (nz - v.z) * 0.85;
      }
    }
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

export class HotcakeRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.96;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x141517);

    this.camera = new THREE.PerspectiveCamera(35, 1, 0.1, 120);
    this.raycaster = new THREE.Raycaster();
    this.panPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

    this.mode = 'pan'; // 'pan' | 'plate'
    this.viewportW = window.innerWidth;
    this.viewportH = window.innerHeight;
    this.plateOrbitYaw = 0.0;
    this.plateCamState = {
      dist: 4.4,
      lookY: 0.25,
      elevDeg: 35,
      initialized: false,
    };

    // Subtle lights for standard-material parts (trivet, rivets, spatula, droplets, fork)
    this.setupLights();

    // Scene groups: Pan scene & Plate scene
    this.stoveGroup = new THREE.Group();
    this.scene.add(this.stoveGroup);

    this.panGroup = new THREE.Group();
    this.scene.add(this.panGroup);

    this.plateSceneGroup = new THREE.Group();
    this.plateSceneGroup.visible = false;
    this.scene.add(this.plateSceneGroup);

    // Build static & animated stove + pan environment
    this.buildStovetopAndTrivet();
    this.buildGasFlames();
    this.buildFryingPan();
    this.buildPourStream();
    this.buildSpatula();
    this.buildAtmosphere();

    // Shared high-res pancake plane geometry (200x200 for pan, 144x144 & 80x80 for plated stack)
    this.pancakeGeo = new THREE.PlaneGeometry(GRID_SPAN, GRID_SPAN, 200, 200);
    this.pancakeGeo.rotateX(-Math.PI / 2);

    this.plateTopGeo = new THREE.PlaneGeometry(GRID_SPAN, GRID_SPAN, 144, 144);
    this.plateTopGeo.rotateX(-Math.PI / 2);

    this.plateLowGeo = new THREE.PlaneGeometry(GRID_SPAN, GRID_SPAN, 76, 76);
    this.plateLowGeo.rotateX(-Math.PI / 2);

    // Map pancakeId -> { group, topMesh, botMesh, texMain, texSurf, texBubble, topMat, botMat }
    this.pancakeViews = new Map();
    this.platedViews = new Map();

    // Build Plate scene (wooden table, white porcelain plate with thin rim line, fork, butter, syrup, ceiling)
    this.buildPlateEnvironment();

    // Water droplet pool
    this.dropletGeo = new THREE.SphereGeometry(1, 20, 14);
    this.dropletMat = new THREE.MeshPhysicalMaterial({
      color: 0xe6f2ff,
      roughness: 0.04,
      metalness: 0.08,
      transmission: 0.0,
      transparent: true,
      opacity: 0.84,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      reflectivity: 1.0,
    });
    this.dropletMeshes = [];

    // Spatula flip animation tracker
    this.spatulaAnim = {
      active: false,
      t: 0,
      duration: 0.46,
      targetX: 0,
      targetZ: 0,
    };

    // Pour stream state
    this.pourVisual = {
      active: false,
      strength: 0,
      wx: 0,
      wz: 0,
      smoothX: 0,
      smoothZ: 0,
    };

    this.resize(window.innerWidth, window.innerHeight);
  }

  setupLights() {
    // Warm upper-left kitchen lamp (matches shader L1)
    const key = new THREE.DirectionalLight(0xffeed8, 2.3);
    key.position.set(-4.2, 5.4, -3.4);
    this.scene.add(key);

    // Cool midnight window fill
    const fill = new THREE.DirectionalLight(0x88b0e0, 0.78);
    fill.position.set(4.5, 3.2, 3.6);
    this.scene.add(fill);

    // Soft hemisphere ambient
    const hemi = new THREE.HemisphereLight(0xf0e9e0, 0x1c1e22, 0.56);
    this.scene.add(hemi);
  }

  buildStovetopAndTrivet() {
    // 1. Stovetop deck (aged brushed dark stainless)
    const deckGeo = new THREE.PlaneGeometry(14, 14);
    deckGeo.rotateX(-Math.PI / 2);
    this.stovetopMat = new THREE.ShaderMaterial({
      vertexShader: STOVETOP_VERT,
      fragmentShader: STOVETOP_FRAG,
      uniforms: {
        uHeatLevel: { value: 0 },
        uTime: { value: 0 },
      },
    });
    const deck = new THREE.Mesh(deckGeo, this.stovetopMat);
    deck.position.y = -0.52;
    this.stoveGroup.add(deck);

    // 2. Burner base ring recessed under the pan
    const burnerMat = new THREE.MeshStandardMaterial({
      color: 0x26282c,
      roughness: 0.62,
      metalness: 0.75,
    });
    const burner = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.76, 0.16, 48), burnerMat);
    burner.position.y = -0.44;
    this.stoveGroup.add(burner);

    // 3. Cast-iron trivet (五徳 / gotoku): outer ring + 6 curved matte black iron prongs
    const castIronMat = new THREE.MeshStandardMaterial({
      color: 0x1b1c1f,
      roughness: 0.88,
      metalness: 0.25,
    });

    const ringGeo = new THREE.TorusGeometry(1.36, 0.068, 14, 64);
    ringGeo.rotateX(Math.PI / 2);
    const ring = new THREE.Mesh(ringGeo, castIronMat);
    ring.position.y = -0.34;
    this.stoveGroup.add(ring);

    // 6 radial prongs cradling the pan
    for (let i = 0; i < 6; i++) {
      const angle = (i / 6) * Math.PI * 2 + Math.PI / 6;
      const prongGroup = new THREE.Group();
      prongGroup.rotation.y = angle;

      // Horizontal/angled cast-iron arm extending from outer ring inward under pan
      const armGeo = new THREE.BoxGeometry(0.84, 0.15, 0.088);
      const arm = new THREE.Mesh(armGeo, castIronMat);
      arm.position.set(1.16, -0.24, 0);
      arm.rotation.z = -0.14;
      prongGroup.add(arm);

      // Raised outer lug (classic Japanese gas trivet silhouette)
      const lugGeo = new THREE.BoxGeometry(0.22, 0.24, 0.092);
      const lug = new THREE.Mesh(lugGeo, castIronMat);
      lug.position.set(1.42, -0.28, 0);
      lug.rotation.z = 0.22;
      prongGroup.add(lug);

      this.stoveGroup.add(prongGroup);
    }
  }

  buildGasFlames() {
    // Flat luminous flame ring just beneath pan rim
    const flameGeo = new THREE.PlaneGeometry(3.1, 3.1);
    flameGeo.rotateX(-Math.PI / 2);
    this.flameMat = new THREE.ShaderMaterial({
      vertexShader: FLAME_VERT,
      fragmentShader: FLAME_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uHeatLevel: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.flameMesh = new THREE.Mesh(flameGeo, this.flameMat);
    this.flameMesh.position.y = -0.14;
    this.stoveGroup.add(this.flameMesh);

    // Second slightly tilted soft halo layer for depth
    this.flameMesh2 = new THREE.Mesh(flameGeo, this.flameMat);
    this.flameMesh2.position.y = -0.09;
    this.flameMesh2.scale.set(0.97, 1, 0.97);
    this.flameMesh2.rotation.y = 0.22;
    this.stoveGroup.add(this.flameMesh2);
  }

  buildFryingPan() {
    // Lathe profile for a realistic thick seasoned-iron frying pan:
    // Flat bottom r=0..0.95 -> gentle curve -> flared wall up to y=0.22 at r=1.14 -> rolled lip -> outer wall
    const pts = [
      new THREE.Vector2(0.0, -0.012),
      new THREE.Vector2(0.92, -0.012),
      new THREE.Vector2(0.98, -0.004),
      new THREE.Vector2(1.03, 0.022),
      new THREE.Vector2(1.08, 0.085),
      new THREE.Vector2(1.13, 0.175),
      new THREE.Vector2(1.155, 0.222),
      new THREE.Vector2(1.175, 0.232),
      new THREE.Vector2(1.192, 0.218),
      new THREE.Vector2(1.185, 0.172),
      new THREE.Vector2(1.13, 0.060),
      new THREE.Vector2(1.03, -0.045),
      new THREE.Vector2(0.92, -0.068),
      new THREE.Vector2(0.0, -0.068),
    ];

    const panGeo = new THREE.LatheGeometry(pts, 128);
    panGeo.computeVertexNormals();

    this.panMat = new THREE.ShaderMaterial({
      vertexShader: PAN_VERT,
      fragmentShader: PAN_FRAG,
      uniforms: {
        uTemp: { value: 26 },
        uHeatLevel: { value: 0 },
        uTime: { value: 0 },
        uShadow0: { value: new THREE.Vector4(0, 0, 0, 0) },
        uShadow1: { value: new THREE.Vector4(0, 0, 0, 0) },
        uShadow2: { value: new THREE.Vector4(0, 0, 0, 0) },
        uShadow3: { value: new THREE.Vector4(0, 0, 0, 0) },
      },
    });

    const panMesh = new THREE.Mesh(panGeo, this.panMat);
    this.panGroup.add(panMesh);

    // Long turned wooden handle extending cleanly toward bottom-right (+X, +Z) off-screen
    const handleGroup = new THREE.Group();
    const handleAngle = 1.04; // ~59.5 degrees down-right so a generous wooden handle spans off-screen
    handleGroup.rotation.y = -handleAngle;

    const bracketMat = new THREE.MeshStandardMaterial({
      color: 0x454952,
      roughness: 0.32,
      metalness: 0.86,
    });
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0xa2a9b6,
      roughness: 0.24,
      metalness: 0.92,
    });

    // Inner pan wall mounting plate + two crisp stainless rivets
    const plateGeo = new THREE.BoxGeometry(0.025, 0.085, 0.20);
    const plate = new THREE.Mesh(plateGeo, bracketMat);
    plate.position.set(1.135, 0.165, 0);
    plate.rotation.z = -0.32;
    handleGroup.add(plate);

    const rivetGeo = new THREE.SphereGeometry(0.026, 14, 12);
    for (const rz of [-0.056, 0.056]) {
      const rivet = new THREE.Mesh(rivetGeo, steelMat);
      rivet.scale.set(0.45, 1.0, 1.0);
      rivet.position.set(1.12, 0.162, rz);
      handleGroup.add(rivet);
    }

    // Compact tapered iron neck attaching pan rim to wooden handle
    const neckPts = [
      new THREE.Vector2(0.088, 0.0),
      new THREE.Vector2(0.072, 0.10),
      new THREE.Vector2(0.068, 0.20),
      new THREE.Vector2(0.078, 0.25),
    ];
    const bracketGeo = new THREE.LatheGeometry(neckPts, 24);
    bracketGeo.scale(0.54, 1.0, 1.18);
    const bracket = new THREE.Mesh(bracketGeo, bracketMat);
    bracket.rotation.z = -Math.PI / 2 + 0.15;
    bracket.position.set(1.14, 0.195, 0);
    handleGroup.add(bracket);

    // Brushed metal ferrule collar fastening the wood handle
    const collarGeo = new THREE.CylinderGeometry(0.078, 0.086, 0.13, 28);
    collarGeo.rotateZ(-Math.PI / 2);
    const collar = new THREE.Mesh(collarGeo, steelMat);
    collar.position.set(1.37, 0.232, 0);
    collar.rotation.z = 0.15;
    handleGroup.add(collar);

    // Small steel pin rivet on top of the metal collar
    const pin = new THREE.Mesh(new THREE.SphereGeometry(0.017, 10, 8), steelMat);
    pin.position.set(1.37, 0.308, 0);
    handleGroup.add(pin);

    // Long turned dark-brown wooden handle extending well past the screen edge
    const woodPts = [
      new THREE.Vector2(0.074, 0.0),
      new THREE.Vector2(0.088, 0.18),
      new THREE.Vector2(0.104, 0.72),
      new THREE.Vector2(0.118, 1.45),
      new THREE.Vector2(0.122, 2.25),
      new THREE.Vector2(0.095, 2.55),
      new THREE.Vector2(0.0, 2.62),
    ];
    const woodGeo = new THREE.LatheGeometry(woodPts, 36);
    this.woodMat = new THREE.ShaderMaterial({
      vertexShader: WOOD_VERT,
      fragmentShader: WOOD_FRAG,
    });
    const woodMesh = new THREE.Mesh(woodGeo, this.woodMat);
    woodMesh.rotation.z = -Math.PI / 2 + 0.15;
    woodMesh.position.set(1.42, 0.240, 0);
    handleGroup.add(woodMesh);

    this.panGroup.add(handleGroup);
  }

  buildPourStream() {
    // Smooth tapered glossy cream batter ribbon descending from ladle above
    const geo = new THREE.CylinderGeometry(0.044, 0.022, 1.75, 20, 10, false);
    geo.translate(0, 0.875, 0);
    this.pourMat = new THREE.MeshPhysicalMaterial({
      color: 0xefdba6,
      roughness: 0.18,
      metalness: 0.0,
      clearcoat: 0.9,
      clearcoatRoughness: 0.14,
      transparent: true,
      opacity: 0.96,
    });
    this.pourMesh = new THREE.Mesh(geo, this.pourMat);
    this.pourMesh.visible = false;
    this.panGroup.add(this.pourMesh);

    // Small pooled glossy impact bead at base of stream
    const beadGeo = new THREE.SphereGeometry(0.048, 16, 12);
    beadGeo.scale(1.2, 0.45, 1.2);
    this.pourBead = new THREE.Mesh(beadGeo, this.pourMat);
    this.pourBead.visible = false;
    this.panGroup.add(this.pourBead);
  }

  buildSpatula() {
    // Realistic matte dark nylon turner spatula that slides under pancake on flip
    this.spatulaGroup = new THREE.Group();
    const nylonMat = new THREE.MeshStandardMaterial({
      color: 0x1e2024,
      roughness: 0.54,
      metalness: 0.12,
    });
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0x8c929c,
      roughness: 0.32,
      metalness: 0.82,
    });

    // Flat tapered blade
    const bladeGeo = new THREE.BoxGeometry(0.46, 0.012, 0.56);
    const blade = new THREE.Mesh(bladeGeo, nylonMat);
    blade.position.set(0, 0.015, 0);
    this.spatulaGroup.add(blade);

    // Angled neck + handle
    const neckGeo = new THREE.BoxGeometry(0.055, 0.014, 0.55);
    const neck = new THREE.Mesh(neckGeo, steelMat);
    neck.position.set(0, 0.10, 0.50);
    neck.rotation.x = -0.32;
    this.spatulaGroup.add(neck);

    const gripGeo = new THREE.CylinderGeometry(0.038, 0.042, 0.85, 16);
    gripGeo.rotateX(Math.PI / 2 - 0.32);
    const grip = new THREE.Mesh(gripGeo, nylonMat);
    grip.position.set(0, 0.30, 1.08);
    this.spatulaGroup.add(grip);

    this.spatulaGroup.visible = false;
    this.panGroup.add(this.spatulaGroup);
  }

  buildAtmosphere() {
    // 3 soft layered steam/smoke planes floating gently above pan
    this.steamLayers = [];
    const steamGeo = new THREE.PlaneGeometry(2.15, 2.15);
    steamGeo.rotateX(-Math.PI / 2);

    for (let i = 0; i < 3; i++) {
      const mat = new THREE.ShaderMaterial({
        vertexShader: STEAM_VERT,
        fragmentShader: STEAM_FRAG,
        uniforms: {
          uTime: { value: 0 },
          uIntensity: { value: 0 },
          uSmokeMix: { value: 0 },
          uSeed: { value: 3.1 + i * 7.4 },
        },
        transparent: true,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(steamGeo, mat);
      mesh.position.y = 0.38 + i * 0.18;
      mesh.rotation.y = i * 1.1;
      this.panGroup.add(mesh);
      this.steamLayers.push({ mesh, mat });
    }

    // Subtle heat shimmer plane above pan
    const shimmerGeo = new THREE.PlaneGeometry(2.25, 2.25);
    shimmerGeo.rotateX(-Math.PI / 2);
    this.shimmerMat = new THREE.ShaderMaterial({
      vertexShader: STEAM_VERT,
      fragmentShader: SHIMMER_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uHeat: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
    });
    this.shimmerMesh = new THREE.Mesh(shimmerGeo, this.shimmerMat);
    this.shimmerMesh.position.y = 0.58;
    this.panGroup.add(this.shimmerMesh);
  }

  ensurePancakeView(p) {
    let view = this.pancakeViews.get(p.id);
    if (view) return view;

    const texMain = new THREE.DataTexture(p.texMainData, GRID, GRID, THREE.RGBAFormat);
    texMain.magFilter = THREE.LinearFilter;
    texMain.minFilter = THREE.LinearFilter;
    texMain.flipY = true;
    texMain.needsUpdate = true;

    const texSurf = new THREE.DataTexture(p.texSurfData, GRID, GRID, THREE.RGBAFormat);
    texSurf.magFilter = THREE.LinearFilter;
    texSurf.minFilter = THREE.LinearFilter;
    texSurf.flipY = true;
    texSurf.needsUpdate = true;

    const texBubble = new THREE.DataTexture(p.texBubbleData, BUBBLE_GRID, BUBBLE_GRID, THREE.RGBAFormat);
    texBubble.magFilter = THREE.LinearFilter;
    texBubble.minFilter = THREE.LinearFilter;
    texBubble.flipY = true;
    texBubble.needsUpdate = true;

    const makeUniforms = (side) => ({
      uTexMain: { value: texMain },
      uTexSurf: { value: texSurf },
      uTexBubble: { value: texBubble },
      uSide: { value: side },
      uPuff: { value: p.puffScale },
      uGridSpan: { value: GRID_SPAN },
      uSeed: { value: (p.seed % 10000) * 0.13 },
      uTime: { value: 0 },
      uIsAirborne: { value: 0 },
      uOnPlate: { value: 0 },
      uButter0: { value: new THREE.Vector4(0, 0, 0, 0) },
      uButter1: { value: new THREE.Vector4(0, 0, 0, 0) },
      uButter2: { value: new THREE.Vector4(0, 0, 0, 0) },
      uSyrupAmt: { value: 0 },
      uSyrupCenter: { value: new THREE.Vector2(0, 0) },
      uSyrupR: { value: 0 },
      uBubbleTexel: { value: 1 / BUBBLE_GRID },
    });

    const topMat = new THREE.ShaderMaterial({
      vertexShader: HOTCAKE_VERT,
      fragmentShader: HOTCAKE_FRAG,
      uniforms: makeUniforms(1.0),
      side: THREE.FrontSide,
      transparent: true,
      depthWrite: true,
    });

    const botMat = new THREE.ShaderMaterial({
      vertexShader: HOTCAKE_VERT,
      fragmentShader: HOTCAKE_FRAG,
      uniforms: makeUniforms(-1.0),
      side: THREE.BackSide,
      transparent: true,
      depthWrite: true,
    });

    const topMesh = new THREE.Mesh(this.pancakeGeo, topMat);
    const botMesh = new THREE.Mesh(this.pancakeGeo, botMat);
    topMesh.frustumCulled = false;
    botMesh.frustumCulled = false;

    const group = new THREE.Group();
    group.add(topMesh);
    group.add(botMesh);
    this.panGroup.add(group);

    view = { group, topMesh, botMesh, texMain, texSurf, texBubble, topMat, botMat };
    this.pancakeViews.set(p.id, view);
    return view;
  }

  triggerSpatulaFlip(wx, wz) {
    this.spatulaAnim.active = true;
    this.spatulaAnim.t = 0;
    this.spatulaAnim.targetX = wx;
    this.spatulaAnim.targetZ = wz;
  }

  setPourState(active, wx = 0, wz = 0) {
    this.pourVisual.active = active;
    if (active) {
      this.pourVisual.wx = wx;
      this.pourVisual.wz = wz;
    }
  }

  // Convert normalized client screen coords (x, y) to pan world coords (wx, wz)
  screenToPan(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    const hit = new THREE.Vector3();
    if (!this.raycaster.ray.intersectPlane(this.panPlane, hit)) {
      return null;
    }
    return { wx: hit.x, wz: hit.z, r: Math.hypot(hit.x, hit.z) };
  }

  setMode(mode, snapCamera = false) {
    this.mode = mode === 'plate' ? 'plate' : 'pan';
    const isPlate = this.mode === 'plate';
    this.stoveGroup.visible = !isPlate;
    this.panGroup.visible = !isPlate;
    this.plateSceneGroup.visible = isPlate;
    this.scene.background.setHex(isPlate ? 0x16100c : 0x141517);
    if (snapCamera) {
      this.plateCamState.initialized = false;
    }
    if (!isPlate) {
      this.applyPanCamera();
    }
  }

  adjustPlateYaw(deltaRad) {
    this.plateOrbitYaw = Math.max(-0.9, Math.min(0.9, this.plateOrbitYaw + deltaRad));
  }

  // Convert pan world coordinates (wx, wz) to client screen pixel coordinates
  panWorldToScreen(wx, wz, wy = 0.08) {
    const rect = this.canvas.getBoundingClientRect();
    const v = new THREE.Vector3(wx, wy, wz);
    v.project(this.camera);
    return {
      x: rect.left + (v.x * 0.5 + 0.5) * rect.width,
      y: rect.top + (-v.y * 0.5 + 0.5) * rect.height,
    };
  }

  applyPanCamera() {
    const vFovRad = THREE.MathUtils.degToRad(this.camera.fov);
    const tanHalfV = Math.tan(vFovRad * 0.5);
    const tanHalfH = tanHalfV * this.camera.aspect;

    // Pan outer diameter = 2.36; target ~91% of viewport width on mobile portrait
    const panOuterR = 1.18;
    const distForWidth = (panOuterR / 0.915) / Math.max(0.1, tanHalfH);
    const distForHeight = (panOuterR / 0.64) / tanHalfV;
    const dist = Math.max(distForWidth, distForHeight);

    // 13-degree natural overhead tilt toward viewer (+Z)
    const tiltRad = THREE.MathUtils.degToRad(13.0);
    const lookZ = this.camera.aspect < 0.72 ? 0.08 : 0.04;
    this.camera.position.set(0, dist * Math.cos(tiltRad), lookZ + dist * Math.sin(tiltRad));
    this.camera.lookAt(0, -0.02, lookZ);
  }

  resize(width, height) {
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    this.viewportW = w;
    this.viewportH = h;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();

    if (this.mode === 'pan') {
      this.applyPanCamera();
    } else {
      this.plateCamState.initialized = false;
    }
  }

  buildPlateEnvironment() {
    // 1. Rich dark walnut wooden table (こげ茶の木目、シェーダーで)
    const tableGeo = new THREE.PlaneGeometry(36, 36);
    tableGeo.rotateX(-Math.PI / 2);
    this.tableMat = new THREE.ShaderMaterial({
      vertexShader: TABLE_WOOD_VERT,
      fragmentShader: TABLE_WOOD_FRAG,
      uniforms: {
        uPlateRadius: { value: 1.24 },
        uShowFork: { value: 0.0 },
        uStackHeight: { value: 0.2 },
      },
    });
    const tableMesh = new THREE.Mesh(tableGeo, this.tableMat);
    tableMesh.position.y = 0;
    this.plateSceneGroup.add(tableMesh);

    // 2. White ceramic kissaten plate (白い陶器・ふちに細い線一本, silky smooth curved well)
    const platePts = [
      new THREE.Vector2(0.0, 0.056),
      new THREE.Vector2(0.26, 0.056),
      new THREE.Vector2(0.52, 0.056),
      new THREE.Vector2(0.70, 0.0565),
      new THREE.Vector2(0.78, 0.059),
      new THREE.Vector2(0.85, 0.065),
      new THREE.Vector2(0.93, 0.082),
      new THREE.Vector2(1.03, 0.112),
      new THREE.Vector2(1.13, 0.142),
      new THREE.Vector2(1.20, 0.156),
      new THREE.Vector2(1.245, 0.160),
      new THREE.Vector2(1.268, 0.154),
      new THREE.Vector2(1.260, 0.132),
      new THREE.Vector2(1.15, 0.094),
      new THREE.Vector2(0.95, 0.042),
      new THREE.Vector2(0.76, 0.010),
      new THREE.Vector2(0.70, 0.002),
      new THREE.Vector2(0.65, 0.002),
      new THREE.Vector2(0.62, 0.020),
      new THREE.Vector2(0.0, 0.020),
    ];
    const plateGeo = new THREE.LatheGeometry(platePts, 112);
    plateGeo.computeVertexNormals();
    this.plateMat = new THREE.ShaderMaterial({
      vertexShader: PLATE_VERT,
      fragmentShader: PLATE_FRAG,
      uniforms: {
        uStackRadius: { value: 0.46 },
        uSyrupPool: { value: 0.0 },
        uStackOffset: { value: new THREE.Vector2(0, 0) },
      },
    });
    this.plateMesh = new THREE.Mesh(plateGeo, this.plateMat);
    this.plateSceneGroup.add(this.plateMesh);

    // 3. Stack container for frozen real baked hotcakes
    this.plateStackGroup = new THREE.Group();
    this.plateSceneGroup.add(this.plateStackGroup);

    // 4. Melting Butter pat meshes (pool of up to 3 rounded butter squares)
    this.butterGeo = createRoundedButterGeometry(0.24, 0.115, 0.24);
    this.butterPool = [];
    for (let i = 0; i < 3; i++) {
      const mat = new THREE.ShaderMaterial({
        vertexShader: BUTTER_VERT,
        fragmentShader: BUTTER_FRAG,
        uniforms: {
          uMelt: { value: 0 },
        },
      });
      const mesh = new THREE.Mesh(this.butterGeo, mat);
      mesh.visible = false;
      this.plateSceneGroup.add(mesh);
      this.butterPool.push({ mesh, mat });
    }

    // 5. Maple syrup pouring stream + dynamic side-drip rivulets
    const streamGeo = new THREE.CylinderGeometry(0.020, 0.013, 2.2, 18, 20, false);
    streamGeo.translate(0, 1.1, 0);
    this.syrupStreamMat = new THREE.ShaderMaterial({
      vertexShader: SYRUP_VERT,
      fragmentShader: SYRUP_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uIsStream: { value: 1.0 },
        uOpacity: { value: 0.90 },
      },
      transparent: true,
      depthWrite: false,
    });
    this.syrupStreamMesh = new THREE.Mesh(streamGeo, this.syrupStreamMat);
    this.syrupStreamMesh.visible = false;
    this.plateSceneGroup.add(this.syrupStreamMesh);

    this.syrupDripMat = new THREE.ShaderMaterial({
      vertexShader: SYRUP_VERT,
      fragmentShader: SYRUP_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uIsStream: { value: 0.0 },
        uOpacity: { value: 0.92 },
      },
      transparent: true,
      depthWrite: false,
    });
    this.syrupDripGroup = new THREE.Group();
    this.plateSceneGroup.add(this.syrupDripGroup);
    this.syrupDripViews = [];
    this.syrupBeadGeo = new THREE.SphereGeometry(1, 12, 10);

    // 6. Silver dessert fork beside the plate (appears at >= 10 pancakes!)
    this.forkGroup = this.buildSilverFork();
    this.forkGroup.visible = false;
    this.plateSceneGroup.add(this.forkGroup);

    // 7. Kitchen ceiling + warm pendant lamp (appears when tower reaches ~50 pancakes!)
    this.ceilingGroup = this.buildKitchenCeiling();
    this.ceilingGroup.visible = false;
    this.plateSceneGroup.add(this.ceilingGroup);
  }

  buildSilverFork() {
    const group = new THREE.Group();
    // Bright brushed-silver cutlery material calibrated for scene without envMap
    const silverMat = new THREE.MeshStandardMaterial({
      color: 0xe8edf4,
      emissive: 0x262a30,
      emissiveIntensity: 0.45,
      roughness: 0.24,
      metalness: 0.48,
    });

    // Tapered handle lying flat on table
    const handleGeo = new THREE.BoxGeometry(0.068, 0.018, 0.86);
    const handle = new THREE.Mesh(handleGeo, silverMat);
    handle.position.set(0, 0.016, 0.44);
    group.add(handle);

    // Rounded handle butt end
    const butt = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.018, 16), silverMat);
    butt.position.set(0, 0.016, 0.86);
    group.add(butt);

    // Slim neck
    const neck = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.015, 0.24), silverMat);
    neck.position.set(0, 0.020, -0.06);
    group.add(neck);

    // Broad shoulder base of tines
    const shoulder = new THREE.Mesh(new THREE.BoxGeometry(0.142, 0.014, 0.09), silverMat);
    shoulder.position.set(0, 0.024, -0.20);
    group.add(shoulder);

    // 4 crisp tines with gentle upward curve
    for (let i = 0; i < 4; i++) {
      const tx = -0.054 + i * 0.036;
      const tine = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.012, 0.28), silverMat);
      tine.position.set(tx, 0.032, -0.37);
      tine.rotation.x = 0.08;
      group.add(tine);
    }

    // Place cleanly beside plate on the right
    group.position.set(1.56, 0.0, 0.14);
    group.rotation.y = -0.07;
    return group;
  }

  buildKitchenCeiling() {
    const group = new THREE.Group();
    // Ceiling plane positioned high above table so it enters view at ~45-50 pancakes
    const ceilGeo = new THREE.PlaneGeometry(42, 42);
    ceilGeo.rotateX(Math.PI / 2); // Facing downward
    const ceilMat = new THREE.ShaderMaterial({
      vertexShader: CEILING_VERT,
      fragmentShader: CEILING_FRAG,
    });
    const ceilMesh = new THREE.Mesh(ceilGeo, ceilMat);
    ceilMesh.position.y = 14.5;
    group.add(ceilMesh);

    // Wooden ceiling rafters for unmistakable "whoa, we're seeing the ceiling!" depth
    const beamMat = new THREE.MeshStandardMaterial({
      color: 0x452d1d,
      emissive: 0x160d07,
      emissiveIntensity: 0.55,
      roughness: 0.72,
      metalness: 0.05,
    });
    for (const bz of [-4.5, -1.5, 1.5, 4.5]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(28, 0.42, 0.34), beamMat);
      beam.position.set(0, 14.3, bz);
      group.add(beam);
    }

    // Hanging retro cafe pendant lamp cord + warm glowing shade
    const cordMat = new THREE.MeshStandardMaterial({ color: 0x22201e, roughness: 0.8 });
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 2.2, 10), cordMat);
    cord.position.set(-0.6, 13.4, -0.4);
    group.add(cord);

    const shadePts = [
      new THREE.Vector2(0.14, 0.48),
      new THREE.Vector2(0.35, 0.34),
      new THREE.Vector2(0.88, 0.05),
      new THREE.Vector2(1.02, 0.0),
    ];
    const shadeGeo = new THREE.LatheGeometry(shadePts, 32);
    const shadeMat = new THREE.MeshStandardMaterial({
      color: 0x3b342d,
      emissive: 0x1c140c,
      emissiveIntensity: 0.5,
      roughness: 0.38,
      metalness: 0.32,
      side: THREE.DoubleSide,
    });
    const shade = new THREE.Mesh(shadeGeo, shadeMat);
    shade.position.set(-0.6, 12.12, -0.4);
    group.add(shade);

    const bulbMat = new THREE.MeshBasicMaterial({ color: 0xfff0c8 });
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.20, 16, 12), bulbMat);
    bulb.position.set(-0.6, 12.12, -0.4);
    group.add(bulb);

    return group;
  }

  ensurePlatedView(cake, isTopTier) {
    let view = this.platedViews.get(cake.id);
    if (view) {
      if (cake.needsBubbleResize) {
        view.texBubble.dispose();
        const bN = cake.bubbleGridSize;
        const texBubble = new THREE.DataTexture(cake.texBubbleData, bN, bN, THREE.RGBAFormat);
        texBubble.magFilter = THREE.LinearFilter;
        texBubble.minFilter = THREE.LinearFilter;
        texBubble.flipY = true;
        texBubble.needsUpdate = true;
        view.texBubble = texBubble;
        view.topMat.uniforms.uTexBubble.value = texBubble;
        view.botMat.uniforms.uTexBubble.value = texBubble;
        view.topMat.uniforms.uBubbleTexel.value = 1 / bN;
        view.botMat.uniforms.uBubbleTexel.value = 1 / bN;
        cake.needsBubbleResize = false;
      }
      // Swap geometry down to lighter mesh if no longer in top 4 layers
      const desiredGeo = isTopTier ? this.plateTopGeo : this.plateLowGeo;
      if (view.topMesh.geometry !== desiredGeo) {
        view.topMesh.geometry = desiredGeo;
        view.botMesh.geometry = desiredGeo;
      }
      return view;
    }

    const texMain = new THREE.DataTexture(cake.texMainData, GRID, GRID, THREE.RGBAFormat);
    texMain.magFilter = THREE.LinearFilter;
    texMain.minFilter = THREE.LinearFilter;
    texMain.flipY = true;
    texMain.needsUpdate = true;

    const texSurf = new THREE.DataTexture(cake.texSurfData, GRID, GRID, THREE.RGBAFormat);
    texSurf.magFilter = THREE.LinearFilter;
    texSurf.minFilter = THREE.LinearFilter;
    texSurf.flipY = true;
    texSurf.needsUpdate = true;

    const bN = cake.bubbleGridSize || BUBBLE_GRID;
    const texBubble = new THREE.DataTexture(cake.texBubbleData, bN, bN, THREE.RGBAFormat);
    texBubble.magFilter = THREE.LinearFilter;
    texBubble.minFilter = THREE.LinearFilter;
    texBubble.flipY = true;
    texBubble.needsUpdate = true;

    const makeUniforms = (side) => ({
      uTexMain: { value: texMain },
      uTexSurf: { value: texSurf },
      uTexBubble: { value: texBubble },
      uSide: { value: side },
      uPuff: { value: cake.puffScale },
      uGridSpan: { value: GRID_SPAN },
      uSeed: { value: (cake.seed % 10000) * 0.13 },
      uTime: { value: 0 },
      uIsAirborne: { value: 0 },
      uOnPlate: { value: 1.0 },
      uButter0: { value: new THREE.Vector4(0, 0, 0, 0) },
      uButter1: { value: new THREE.Vector4(0, 0, 0, 0) },
      uButter2: { value: new THREE.Vector4(0, 0, 0, 0) },
      uSyrupAmt: { value: 0 },
      uSyrupCenter: { value: new THREE.Vector2(0, 0) },
      uSyrupR: { value: 0 },
      uBubbleTexel: { value: 1 / bN },
    });

    const topMat = new THREE.ShaderMaterial({
      vertexShader: HOTCAKE_VERT,
      fragmentShader: HOTCAKE_FRAG,
      uniforms: makeUniforms(1.0),
      side: THREE.FrontSide,
      transparent: true,
      depthWrite: true,
    });

    const botMat = new THREE.ShaderMaterial({
      vertexShader: HOTCAKE_VERT,
      fragmentShader: HOTCAKE_FRAG,
      uniforms: makeUniforms(-1.0),
      side: THREE.BackSide,
      transparent: true,
      depthWrite: true,
    });

    const geo = isTopTier ? this.plateTopGeo : this.plateLowGeo;
    const topMesh = new THREE.Mesh(geo, topMat);
    const botMesh = new THREE.Mesh(geo, botMat);
    topMesh.frustumCulled = false;
    botMesh.frustumCulled = false;

    const group = new THREE.Group();
    group.add(topMesh);
    group.add(botMesh);
    this.plateStackGroup.add(group);

    view = { group, topMesh, botMesh, texMain, texSurf, texBubble, topMat, botMat };
    this.platedViews.set(cake.id, view);
    return view;
  }

  // Ray-march a plated cake's exact height texture along world direction (cosA, sinA) to find exact edge radius
  _sampleCakeEdgeRadius(cake, worldAngle, hThreshold = 0.22) {
    const cosR = Math.cos(-cake.rotY);
    const sinR = Math.sin(-cake.rotY);
    const wx = Math.cos(worldAngle);
    const wz = Math.sin(worldAngle);
    const lxDir = wx * cosR - wz * sinR;
    const lzDirRaw = wx * sinR + wz * cosR;
    const lzDir = cake.flipped ? -lzDirRaw : lzDirRaw;

    const data = cake.texMainData;
    const maxR = Math.min(GRID_SPAN * 0.48, cake.boundsRadius + 0.06);
    const steps = 40;
    let edgeR = cake.boundsRadius * 0.82;
    for (let s = steps; s >= 2; s--) {
      const r = (s / steps) * maxR;
      const u = (lxDir * r) / GRID_SPAN + 0.5;
      const v = (lzDir * r) / GRID_SPAN + 0.5;
      if (u < 0.01 || u > 0.99 || v < 0.01 || v > 0.99) continue;
      const gi = Math.min(GRID - 1, Math.max(0, Math.round(u * (GRID - 1))));
      const gj = Math.min(GRID - 1, Math.max(0, Math.round(v * (GRID - 1))));
      const h = (data[(gj * GRID + gi) * 4] / 255) * 1.45;
      if (h >= hThreshold) {
        edgeR = r;
        break;
      }
    }
    return edgeR;
  }

  _updateSyrupDrips(plateSim, top, topY) {
    const sy = plateSim.syrup;
    const drips = sy.drips;

    while (this.syrupDripViews.length < drips.length) {
      const tubeMesh = new THREE.Mesh(new THREE.BufferGeometry(), this.syrupDripMat);
      const beadMesh = new THREE.Mesh(this.syrupBeadGeo, this.syrupDripMat);
      tubeMesh.visible = false;
      beadMesh.visible = false;
      this.syrupDripGroup.add(tubeMesh);
      this.syrupDripGroup.add(beadMesh);
      this.syrupDripViews.push({ tubeMesh, beadMesh, lastLen: -1, lastTopId: -1 });
    }

    const stack = plateSim.stack;
    const contourAtY = (y) => {
      let best = top;
      let bestDist = Infinity;
      for (let k = stack.length - 1; k >= 0; k--) {
        const c = stack[k];
        const d = Math.abs(y - c.y);
        if (d < bestDist) {
          bestDist = d;
          best = c;
        }
      }
      return best;
    };

    for (let i = 0; i < drips.length; i++) {
      const d = drips[i];
      const dv = this.syrupDripViews[i];
      if (d.length < 0.018) {
        dv.tubeMesh.visible = false;
        dv.beadMesh.visible = false;
        dv.lastLen = 0;
        continue;
      }

      if (Math.abs(d.length - dv.lastLen) > 0.008 || dv.lastLen <= 0 || dv.lastTopId !== top.id) {
        dv.lastLen = d.length;
        dv.lastTopId = top.id;
        const pts = [];
        const ang = d.angle;
        const cosA = Math.cos(ang);
        const sinA = Math.sin(ang);

        // Find millimeter-exact top pancake edge radius at this angle!
        const rEdgeTop = this._sampleCakeEdgeRadius(top, ang, 0.24);
        const rShoulder = this._sampleCakeEdgeRadius(top, ang, 0.50);

        // Smoothly hug top surface -> rounded shoulder -> continuous glistening amber ribbon down side wall!
        pts.push(new THREE.Vector3(
          top.offsetX + cosA * (rShoulder * 0.84),
          topY + 0.002,
          top.offsetZ + sinA * (rShoulder * 0.84)
        ));
        pts.push(new THREE.Vector3(
          top.offsetX + cosA * (rShoulder * 0.99),
          topY - 0.006,
          top.offsetZ + sinA * (rShoulder * 0.99)
        ));
        pts.push(new THREE.Vector3(
          top.offsetX + cosA * (rEdgeTop * 1.014),
          topY - 0.032,
          top.offsetZ + sinA * (rEdgeTop * 1.014)
        ));

        const segs = Math.max(4, Math.ceil(d.length / 0.042));
        for (let s = 1; s <= segs; s++) {
          const frac = s / segs;
          const yy = Math.max(PLATE_WELL_Y + 0.012, topY - 0.034 - (d.length - 0.016) * frac);
          const layer = contourAtY(yy);
          const wobble = Math.sin(frac * 4.5 + i * 2.1) * 0.016;
          const a = ang + wobble;
          // Hug just outside the exact pancake edge (h=0.12) so the ribbon is unbroken & glossy!
          const layerR = this._sampleCakeEdgeRadius(layer, a, 0.12) * 1.008;
          const dyFromMid = Math.abs(yy - layer.y) / Math.max(0.04, layer.halfThickness);
          const tuck = 1.0 - 0.012 * Math.min(1, dyFromMid * dyFromMid);
          pts.push(new THREE.Vector3(
            layer.offsetX + Math.cos(a) * layerR * tuck,
            yy,
            layer.offsetZ + Math.sin(a) * layerR * tuck
          ));
        }

        const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.25);
        const newGeo = new THREE.TubeGeometry(curve, Math.max(12, segs * 3), d.width, 8, false);
        dv.tubeMesh.geometry.dispose();
        dv.tubeMesh.geometry = newGeo;

        const tip = pts[pts.length - 1];
        dv.beadMesh.position.copy(tip);
        dv.beadMesh.scale.set(d.width * 1.32, d.width * 1.72, d.width * 1.32);
      }

      dv.tubeMesh.visible = true;
      dv.beadMesh.visible = true;
    }
  }

  renderPlate(plateSim, dt) {
    const stack = plateSim.stack;
    const count = stack.length;
    const stackH = plateSim.getStackHeight();
    const top = plateSim.getTopCake();
    const topY = plateSim.getStackTopY();

    // 1. Update table, plate, fork (>=10), ceiling (>=40)
    const showFork = count >= 10;
    this.forkGroup.visible = showFork;
    this.tableMat.uniforms.uShowFork.value = showFork ? 1.0 : 0.0;
    this.tableMat.uniforms.uStackHeight.value = stackH;

    const showCeiling = count >= 38;
    this.ceilingGroup.visible = showCeiling;

    if (stack.length > 0) {
      this.plateMat.uniforms.uStackRadius.value = stack[0].boundsRadius;
      this.plateMat.uniforms.uStackOffset.value.set(stack[0].offsetX, stack[0].offsetZ);
    }
    this.plateMat.uniforms.uSyrupPool.value = plateSim.syrup.platePool;

    // 2. Sync stacked hotcakes
    const activeIds = new Set();
    for (let i = 0; i < count; i++) {
      const cake = stack[i];
      activeIds.add(cake.id);
      const isTop = i === count - 1;
      const isTopTier = i >= count - 4;
      const view = this.ensurePlatedView(cake, isTopTier);

      // Drop & pillowy landing squish
      let cy = cake.y;
      let sy = 1.0;
      let sxz = 1.0;
      if (cake.dropT < 1.0) {
        const easeIn = cake.dropT * cake.dropT;
        cy = cake.dropStartY + (cake.y - cake.dropStartY) * easeIn;
      } else if (cake.dropBounceT > 0 && cake.dropBounceT < 0.55) {
        const bt = cake.dropBounceT;
        const damp = Math.exp(-bt * 10.0);
        const osc = Math.sin(bt * 24.0) * damp;
        sy = 1.0 - 0.14 * Math.exp(-bt * 13.0) + osc * 0.06;
        sxz = 1.0 / Math.sqrt(Math.max(0.8, sy));
      }

      view.group.position.set(cake.offsetX, cy, cake.offsetZ);
      view.group.scale.set(sxz, sy, sxz);
      view.group.rotation.set(cake.flipped ? Math.PI : 0, cake.rotY, 0);

      // Update toppings uniforms ONLY on the top pancake (mapped into its local rotated frame)
      const activeMat = cake.flipped ? view.botMat : view.topMat;
      const otherMat = cake.flipped ? view.topMat : view.botMat;

      otherMat.uniforms.uButter0.value.set(0, 0, 0, 0);
      otherMat.uniforms.uButter1.value.set(0, 0, 0, 0);
      otherMat.uniforms.uButter2.value.set(0, 0, 0, 0);
      otherMat.uniforms.uSyrupAmt.value = 0;
      otherMat.uniforms.uSyrupR.value = 0;

      if (isTop) {
        const cosR = Math.cos(-cake.rotY);
        const sinR = Math.sin(-cake.rotY);
        const toLocalXZ = (wx, wz) => {
          const rx = wx * cosR - wz * sinR;
          const rz = wx * sinR + wz * cosR;
          // When flipped by PI around X, local +Z maps to -Z in world space
          return { x: rx, z: cake.flipped ? -rz : rz };
        };

        const bUniforms = [activeMat.uniforms.uButter0.value, activeMat.uniforms.uButter1.value, activeMat.uniforms.uButter2.value];
        for (let bi = 0; bi < 3; bi++) {
          if (bi < plateSim.butters.length && plateSim.butters[bi].landed) {
            const b = plateSim.butters[bi];
            const lp = toLocalXZ(b.lx, b.lz);
            bUniforms[bi].set(lp.x, lp.z, b.puddleR, b.puddleStrength);
          } else {
            bUniforms[bi].set(0, 0, 0, 0);
          }
        }

        const sLocal = toLocalXZ(plateSim.syrup.centerX, plateSim.syrup.centerZ);
        activeMat.uniforms.uSyrupAmt.value = plateSim.syrup.amount;
        activeMat.uniforms.uSyrupCenter.value.set(sLocal.x, sLocal.z);
        activeMat.uniforms.uSyrupR.value = plateSim.syrup.puddleR;
      } else {
        activeMat.uniforms.uButter0.value.set(0, 0, 0, 0);
        activeMat.uniforms.uButter1.value.set(0, 0, 0, 0);
        activeMat.uniforms.uButter2.value.set(0, 0, 0, 0);
        activeMat.uniforms.uSyrupAmt.value = 0;
        activeMat.uniforms.uSyrupR.value = 0;
      }
    }

    // Cleanup removed plated views
    for (const [id, view] of this.platedViews.entries()) {
      if (!activeIds.has(id)) {
        this.plateStackGroup.remove(view.group);
        view.texMain.dispose();
        view.texSurf.dispose();
        view.texBubble.dispose();
        view.topMat.dispose();
        view.botMat.dispose();
        this.platedViews.delete(id);
      }
    }

    // 3. Sync melting Butter pats
    for (let i = 0; i < this.butterPool.length; i++) {
      const slot = this.butterPool[i];
      if (top && i < plateSim.butters.length) {
        const b = plateSim.butters[i];
        slot.mesh.visible = true;
        slot.mat.uniforms.uMelt.value = b.melt;

        // Shrink & flatten gently as it melts into a smaller rounded butter cushion
        const shrinkXZ = 1.0 - b.melt * 0.42;
        const shrinkY  = 1.0 - b.melt * 0.62;
        let bounceY = 1.0;
        if (b.landed && b.bounceT > 0 && b.bounceT < 0.45) {
          const damp = Math.exp(-b.bounceT * 12.0);
          bounceY = 1.0 - 0.18 * damp * Math.cos(b.bounceT * 26.0);
        }

        const halfH = 0.056 * shrinkY * bounceY;
        const restY = topY + halfH - 0.012;
        const curY = b.landed
          ? restY
          : (restY + 0.72 * (1 - b.fallT * b.fallT));

        slot.mesh.position.set(top.offsetX + b.lx, curY, top.offsetZ + b.lz);
        slot.mesh.rotation.set(0, b.rotY, 0);
        slot.mesh.scale.set(shrinkXZ, shrinkY * bounceY, shrinkXZ);
      } else {
        slot.mesh.visible = false;
      }
    }

    // 4. Sync Maple Syrup stream & side drips
    const sy = plateSim.syrup;
    this.syrupStreamMat.uniforms.uTime.value = plateSim.time;
    this.syrupDripMat.uniforms.uTime.value = plateSim.time;

    if (top && sy.streamStrength > 0.02) {
      this.syrupStreamMesh.visible = true;
      const sx = top.offsetX + sy.pourX;
      const sz = top.offsetZ + sy.pourZ;
      this.syrupStreamMesh.position.set(sx, topY - 0.01, sz);
      const thick = 0.35 + 0.65 * sy.streamStrength;
      this.syrupStreamMesh.scale.set(thick, 1.0, thick);
    } else {
      this.syrupStreamMesh.visible = false;
    }

    if (top) {
      this._updateSyrupDrips(plateSim, top, topY);
    } else {
      for (const dv of this.syrupDripViews) {
        dv.tubeMesh.visible = false;
        dv.beadMesh.visible = false;
      }
    }

    // 5. Update 35-degree angled plate camera (pulls back gracefully as stack grows to 10, 20, 50!)
    const aspect = this.camera.aspect;
    const isPortrait = aspect < 0.85;
    const vFovRad = THREE.MathUtils.degToRad(this.camera.fov);
    const tanHalfV = Math.tan(vFovRad * 0.5);
    const tanHalfH = tanHalfV * aspect;

    // Fit plate width (radius ~1.35, slightly wider when fork shows) AND total stack height
    const fitWidthR = showFork ? 1.65 : 1.38;
    const distW = (fitWidthR / (isPortrait ? 0.90 : 0.78)) / Math.max(0.15, tanHalfH);
    // For tall towers (20..50), pull back dramatically and lower elevation slightly at 50 so ceiling shows!
    const tallFrac = Math.max(0, Math.min(1, (count - 18) / 32));
    const targetElevDeg = count >= 40 ? 22.0 - tallFrac * 6.0 : (35.0 - Math.min(6.0, stackH * 1.4));
    const elevRad = THREE.MathUtils.degToRad(targetElevDeg);

    const verticalSpan = Math.max(0.95, stackH * 0.68 + 0.72);
    const distH = (verticalSpan / (isPortrait ? 0.62 : 0.72)) / Math.max(0.15, tanHalfV);
    const targetDist = Math.max(distW, distH) * (count >= 40 ? 1.18 : 1.0);
    const targetLookY = count >= 40
      ? PLATE_WELL_Y + stackH * 0.54
      : PLATE_WELL_Y + stackH * 0.44 + 0.04;

    const cs = this.plateCamState;
    if (!cs.initialized) {
      cs.dist = targetDist;
      cs.lookY = targetLookY;
      cs.elevDeg = targetElevDeg;
      cs.initialized = true;
    } else {
      const k = Math.min(1, dt * 4.5);
      cs.dist += (targetDist - cs.dist) * k;
      cs.lookY += (targetLookY - cs.lookY) * k;
      cs.elevDeg += (targetElevDeg - cs.elevDeg) * k;
    }

    const eRad = THREE.MathUtils.degToRad(cs.elevDeg);
    const horiz = cs.dist * Math.cos(eRad);
    const camY = cs.lookY + cs.dist * Math.sin(eRad);
    const camX = Math.sin(this.plateOrbitYaw) * horiz;
    const camZ = Math.cos(this.plateOrbitYaw) * horiz;

    this.camera.position.set(camX, camY, camZ);
    this.camera.lookAt(0, cs.lookY, 0);

    this.renderer.render(this.scene, this.camera);
  }

  render(panSim, plateSimOrDt, maybeDt) {
    // Support both render(panSim, dt) and render(panSim, plateSim, dt)
    let plateSim = null;
    let dt = 1 / 60;
    if (typeof plateSimOrDt === 'number') {
      dt = plateSimOrDt;
    } else {
      plateSim = plateSimOrDt;
      dt = typeof maybeDt === 'number' ? maybeDt : 1 / 60;
    }

    if (this.mode === 'plate' && plateSim) {
      this.renderPlate(plateSim, dt);
      return;
    }

    const t = panSim.time;

    // 1. Pan tilt/lift animation when cooled on wet cloth (ぬれ布巾)
    if (panSim.clothAnim > 0) {
      const p = 1 - panSim.clothAnim;
      const arch = Math.sin(p * Math.PI); // 0 -> 1 -> 0
      this.panGroup.position.set(-0.22 * arch, 0.20 * arch, 0.16 * arch);
      this.panGroup.rotation.set(0.08 * arch, 0.04 * arch, 0.13 * arch);
    } else {
      this.panGroup.position.set(0, 0, 0);
      this.panGroup.rotation.set(0, 0, 0);
    }

    // 2. Sync stove & flames
    this.stovetopMat.uniforms.uHeatLevel.value = panSim.heatLevel;
    this.stovetopMat.uniforms.uTime.value = t;
    this.flameMat.uniforms.uHeatLevel.value = panSim.heatLevel;
    this.flameMat.uniforms.uTime.value = t;
    this.flameMesh.visible = panSim.heatLevel > 0;
    this.flameMesh2.visible = panSim.heatLevel > 0;

    // 3. Sync pancakes & dynamic pan shadows
    const activeIds = new Set();
    const shadows = [
      this.panMat.uniforms.uShadow0.value,
      this.panMat.uniforms.uShadow1.value,
      this.panMat.uniforms.uShadow2.value,
      this.panMat.uniforms.uShadow3.value,
    ];
    for (let i = 0; i < 4; i++) shadows[i].set(0, 0, 0, 0);

    for (let i = 0; i < panSim.pancakes.length; i++) {
      const p = panSim.pancakes[i];
      activeIds.add(p.id);
      const view = this.ensurePancakeView(p);

      view.texMain.needsUpdate = true;
      view.texSurf.needsUpdate = true;
      view.texBubble.needsUpdate = true;

      const isAir = (p.flip.active || p.drag.lift > 0.02) ? 1.0 : 0.0;
      view.topMat.uniforms.uPuff.value = p.puffScale;
      view.botMat.uniforms.uPuff.value = p.puffScale;
      view.topMat.uniforms.uTime.value = t;
      view.botMat.uniforms.uTime.value = t;
      view.topMat.uniforms.uIsAirborne.value = isAir;
      view.botMat.uniforms.uIsAirborne.value = isAir;

      // Rest height so bottom shell sits gently on pan surface (y = -0.012)
      const restY = (0.026 + 0.050 * Math.min(1.15, Math.max(0.25, p.maxH))) * p.puffScale;

      // Landing squish-bounce spring
      let sy = 1.0;
      let sxz = 1.0;
      if (p.flip.bounceActive) {
        const bt = p.flip.bounceT;
        const damp = Math.exp(-bt * 9.0);
        const osc = Math.sin(bt * 24.0) * damp;
        sy = 1.0 - 0.16 * Math.exp(-bt * 12.0) + osc * 0.08;
        sxz = 1.0 / Math.sqrt(Math.max(0.75, sy));
      }

      // Smooth drag-to-plate lift & tracking offset
      const dragTargetLift = p.drag.active ? 0.34 : 0.0;
      p.drag.lift += (dragTargetLift - p.drag.lift) * Math.min(1, dt * 14);
      if (!p.drag.active) {
        p.drag.dx += (0 - p.drag.dx) * Math.min(1, dt * 12);
        p.drag.dz += (0 - p.drag.dz) * Math.min(1, dt * 12);
      }

      const drawX = p.cx + p.drag.dx;
      const drawZ = p.cz + p.drag.dz;
      const drawLift = p.flip.y + p.drag.lift;

      view.group.position.set(drawX, restY * sy + drawLift, drawZ);
      view.group.scale.set(sxz, sy, sxz);

      const wobbleZ = p.flip.active
        ? Math.sin((p.flip.t / p.flip.duration) * Math.PI) * p.flip.wobbleZ
        : 0;
      const dragTiltZ = p.drag.active ? -p.drag.dx * 0.18 : 0;
      const dragTiltX = p.drag.active ? p.drag.dz * 0.14 : 0;
      view.group.rotation.set(
        p.flip.rotX + p.rimTiltX + dragTiltX,
        0,
        wobbleZ + p.rimTiltZ + dragTiltZ
      );

      if (i < 4 && p.volume > 2) {
        shadows[i].set(drawX, drawZ, Math.max(0.12, p.boundsRadius * 0.995), drawLift);
      }
    }

    // Remove stale pancake views if any
    for (const [id, view] of this.pancakeViews.entries()) {
      if (!activeIds.has(id)) {
        this.panGroup.remove(view.group);
        view.texMain.dispose();
        view.texSurf.dispose();
        view.texBubble.dispose();
        view.topMat.dispose();
        view.botMat.dispose();
        this.pancakeViews.delete(id);
      }
    }

    // Update pan shader uniforms
    this.panMat.uniforms.uTemp.value = panSim.temp;
    this.panMat.uniforms.uHeatLevel.value = panSim.heatLevel;
    this.panMat.uniforms.uTime.value = t;

    // 4. Pour stream ribbon animation
    const pv = this.pourVisual;
    pv.strength += ((pv.active ? 1 : 0) - pv.strength) * Math.min(1, dt * 16);
    if (pv.strength > 0.02) {
      pv.smoothX += (pv.wx - pv.smoothX) * Math.min(1, dt * 14);
      pv.smoothZ += (pv.wz - pv.smoothZ) * Math.min(1, dt * 14);
      this.pourMesh.visible = true;
      this.pourBead.visible = true;
      this.pourMesh.position.set(pv.smoothX, 0.04, pv.smoothZ);
      const thick = 0.35 + 0.65 * pv.strength;
      this.pourMesh.scale.set(thick, 1.0, thick);
      // Slight gentle lag tilt as finger moves
      this.pourMesh.rotation.z = (pv.wx - pv.smoothX) * 0.8;
      this.pourMesh.rotation.x = -(pv.wz - pv.smoothZ) * 0.8;
      this.pourBead.position.set(pv.smoothX, 0.05, pv.smoothZ);
      this.pourBead.scale.set(1.2 * thick, 0.45 * thick, 1.2 * thick);
    } else {
      this.pourMesh.visible = false;
      this.pourBead.visible = false;
    }

    // 5. Spatula scoop animation
    const sa = this.spatulaAnim;
    if (sa.active) {
      sa.t += dt;
      const p = Math.min(1, sa.t / sa.duration);
      this.spatulaGroup.visible = true;
      if (p < 0.38) {
        // Slide rapidly in from front (+Z) right beneath the pancake
        const k = p / 0.38;
        const ease = 1 - Math.pow(1 - k, 3);
        this.spatulaGroup.position.set(sa.targetX, 0.02, sa.targetZ + (1 - ease) * 1.45);
        this.spatulaGroup.rotation.set(0.02, 0, 0);
      } else if (p < 0.62) {
        // Brisk upward flick!
        const k = (p - 0.38) / 0.24;
        const flick = Math.sin(k * Math.PI);
        this.spatulaGroup.position.set(sa.targetX, 0.02 + flick * 0.30, sa.targetZ - k * 0.08);
        this.spatulaGroup.rotation.set(-flick * 0.48, 0, 0);
      } else {
        // Retract cleanly
        const k = (p - 0.62) / 0.38;
        const ease = k * k;
        this.spatulaGroup.position.set(sa.targetX, 0.04 + ease * 0.16, sa.targetZ - 0.08 + ease * 1.65);
        this.spatulaGroup.rotation.set(-0.08 * (1 - ease), 0, 0);
      }
      if (p >= 1) {
        sa.active = false;
        this.spatulaGroup.visible = false;
      }
    }

    // 6. Sync water droplets
    const drops = panSim.droplets;
    while (this.dropletMeshes.length < drops.length) {
      const m = new THREE.Mesh(this.dropletGeo, this.dropletMat);
      this.panGroup.add(m);
      this.dropletMeshes.push(m);
    }
    for (let i = 0; i < this.dropletMeshes.length; i++) {
      const m = this.dropletMeshes[i];
      if (i < drops.length) {
        const d = drops[i];
        const fade = 1 - Math.pow(d.life / d.maxLife, 2.2);
        const r = d.radius * Math.max(0.15, fade);
        m.visible = true;
        m.position.set(d.x, d.y, d.z);
        if (d.mode === 'cold') {
          m.scale.set(r * d.spread * 1.35, r * 0.22, r * d.spread * 1.35);
        } else {
          m.scale.set(r, r * 0.78, r);
        }
      } else {
        m.visible = false;
      }
    }

    // 7. Steam, burnt smoke, and subtle heat shimmer
    const sizzle = panSim.getSizzleLevel();
    const burnt = panSim.getBurntSmokeLevel();
    const steamBoost = panSim.clothSteamBurst;
    const baseSteam = Math.min(0.42, sizzle * 0.14 + steamBoost * 0.42 + burnt * 0.22);
    const smokeMix = burnt > 0.05 ? Math.min(0.95, burnt * 0.96 * (1 - steamBoost * 0.7)) : 0;

    for (let i = 0; i < this.steamLayers.length; i++) {
      const layer = this.steamLayers[i];
      layer.mat.uniforms.uTime.value = t * (0.9 + i * 0.22);
      layer.mat.uniforms.uIntensity.value = baseSteam * (1.0 - i * 0.18);
      layer.mat.uniforms.uSmokeMix.value = smokeMix;
      layer.mesh.visible = baseSteam > 0.008;
    }

    const shimmerAmt = Math.max(0, Math.min(1, (panSim.temp - 115) / 110));
    this.shimmerMat.uniforms.uTime.value = t;
    this.shimmerMat.uniforms.uHeat.value = shimmerAmt;
    this.shimmerMesh.visible = shimmerAmt > 0.05;

    this.renderer.render(this.scene, this.camera);
  }
}
