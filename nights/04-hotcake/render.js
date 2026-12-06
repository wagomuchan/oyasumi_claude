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
  LAND_PUFF_FRAG,
  CEILING_VERT,
  CEILING_FRAG,
  STAINLESS_VERT,
  STAINLESS_FRAG,
  BATTER_STREAM_VERT,
  BATTER_STREAM_FRAG,
} from './shaders.js';

// Weld vertex normals across the phi=0 / phi=2*PI seam of THREE.LatheGeometry
// so zero vertical shading seam ever appears on pans, plates, or bowls.
function weldLatheSeamNormals(geo, profileLen, segments) {
  geo.computeVertexNormals();
  const norm = geo.attributes.normal;
  if (!norm) return geo;
  for (let j = 0; j < profileLen; j++) {
    const i0 = j;
    const i1 = segments * profileLen + j;
    if (i1 >= norm.count) continue;
    let nx = norm.getX(i0) + norm.getX(i1);
    let ny = norm.getY(i0) + norm.getY(i1);
    let nz = norm.getZ(i0) + norm.getZ(i1);
    const len = Math.hypot(nx, ny, nz);
    if (len > 1e-6) {
      nx /= len;
      ny /= len;
      nz /= len;
      norm.setXYZ(i0, nx, ny, nz);
      norm.setXYZ(i1, nx, ny, nz);
    }
  }
  norm.needsUpdate = true;
  return geo;
}

// Match HOTCAKE_VERT profileHalfThick exactly in JS for millimeter-accurate syrup placement
function profileHalfThickJS(h, puff) {
  const edgeT = Math.max(0, Math.min(1, (h - 0.015) / 0.14));
  const roundProf = Math.pow(Math.sqrt(Math.max(0, 1 - (1 - edgeT) * (1 - edgeT))), 0.82);
  const dt = Math.max(0, Math.min(1, (h - 0.15) / (1.05 - 0.15)));
  const domeCenter = dt * dt * (3 - 2 * dt);
  return (0.042 + 0.046 * Math.max(0, Math.min(1.45, h)) + 0.014 * domeCenter) * puff * roundProf;
}

// Build a custom tapered, surface-hugging teardrop rivulet mesh along a 3D curve.
// Wide flat meniscus root at t=0 -> slim tapered stream along wall -> compact plump rounded droplet at tip.
function buildTaperedDripGeometry(curve, segs, radSegs, baseWidth, centerX, centerZ) {
  const totalLen = Math.max(0.05, curve.getLength());
  // Keep hanging teardrop bulb compact & realistically proportioned in world units (~3-4mm drop, never a long spear!)
  const bulbFrac = Math.min(0.32, Math.max(0.075, 0.042 / totalLen));
  const bulbStart = 1.0 - bulbFrac;

  const frames = curve.computeFrenetFrames(segs, false);
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];

  const pt = new THREE.Vector3();
  const outVec = new THREE.Vector3();
  const sideVec = new THREE.Vector3();
  const tanVec = new THREE.Vector3();
  const pos = new THREE.Vector3();
  const nrm = new THREE.Vector3();

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    curve.getPointAt(t, pt);
    tanVec.copy(frames.tangents[i]).normalize();

    // Outward radial direction away from stack center (so cross-section hugs the pancake side wall!)
    outVec.set(pt.x - centerX, 0, pt.z - centerZ);
    if (outVec.lengthSq() < 1e-6) outVec.set(0, 0, 1);
    outVec.normalize();

    // Orthogonalize outward normal against curve tangent
    const dotTO = tanVec.dot(outVec);
    outVec.addScaledVector(tanVec, -dotTO);
    if (outVec.lengthSq() < 1e-6) outVec.copy(frames.normals[i]);
    outVec.normalize();

    sideVec.crossVectors(tanVec, outVec).normalize();

    // Organic tapered rivulet + compact plump rounded hanging drop:
    let wMult;
    let outMult;
    let shaderV;
    if (t < 0.16) {
      const k = t / 0.16;
      const s = k * k * (3 - 2 * k);
      wMult = 1.65 - 0.65 * s;
      outMult = 0.34 + 0.38 * s;
      shaderV = k * 0.16;
    } else if (t < bulbStart) {
      const k = (t - 0.16) / Math.max(0.05, bulbStart - 0.16);
      wMult = 1.00 - 0.54 * k; // slim graceful taper from shoulder to neck
      outMult = 0.72 - 0.24 * k;
      shaderV = 0.16 + k * 0.66;
    } else {
      const k = (t - bulbStart) / Math.max(0.01, 1.0 - bulbStart); // 0 -> 1 across compact hanging drop
      // Plump rounded teardrop: smoothly swells from neck (0.46) to round belly (1.42) at k=0.62,
      // then closes with a true circular arc (sqrt(1-u^2)) to a soft round tip at k=1!
      let bulbShape;
      if (k < 0.62) {
        const u = k / 0.62;
        const s = u * u * (3 - 2 * u);
        bulbShape = 0.46 + (1.42 - 0.46) * s;
      } else {
        const u = (k - 0.62) / 0.38;
        bulbShape = 1.42 * Math.sqrt(Math.max(0, 1 - u * u));
      }
      wMult = Math.max(0.001, bulbShape);
      outMult = Math.max(0.001, bulbShape * 0.92);
      shaderV = 0.82 + k * 0.18;
    }

    const rx = baseWidth * wMult;
    const rz = baseWidth * outMult;

    for (let j = 0; j <= radSegs; j++) {
      const u = j / radSegs;
      const theta = u * Math.PI * 2;
      const cosA = Math.cos(theta);
      const sinA = Math.sin(theta);

      // Flush meniscus profile: outer face domes smoothly outward, back side hugs the pancake wall
      const outScale = cosA >= 0 ? rz : rz * 0.34;
      pos.copy(pt)
        .addScaledVector(outVec, cosA * outScale)
        .addScaledVector(sideVec, sinA * rx);

      positions.push(pos.x, pos.y, pos.z);

      // Smooth elliptical surface normal (curving gently downward at rounded drop tip)
      nrm.set(0, 0, 0)
        .addScaledVector(outVec, cosA / Math.max(0.0005, outScale))
        .addScaledVector(sideVec, sinA / Math.max(0.0005, rx));
      if (t > bulbStart + (1 - bulbStart) * 0.62) {
        const capU = (t - (bulbStart + (1 - bulbStart) * 0.62)) / Math.max(0.001, (1 - bulbStart) * 0.38);
        nrm.normalize().multiplyScalar(Math.sqrt(Math.max(0, 1 - capU * capU)));
        nrm.addScaledVector(tanVec, capU);
      }
      nrm.normalize();
      normals.push(nrm.x, nrm.y, nrm.z);
      uvs.push(u, shaderV);
    }
  }

  const stride = radSegs + 1;
  for (let i = 0; i < segs; i++) {
    for (let j = 0; j < radSegs; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

function createRoundedButterGeometry(w = 1, h = 0.50, d = 1) {
  const geo = new THREE.BoxGeometry(w, h, d, 16, 10, 16);
  const pos = geo.attributes.position;
  const rx = w * 0.5;
  const ry = h * 0.5;
  const rz = d * 0.5;
  const bevel = 0.34; // Generously softened rounded corners for melting butter pat

  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const ix = Math.max(-rx + bevel * rx, Math.min(rx - bevel * rx, v.x));
    const iy = Math.max(-ry + bevel * ry * 1.35, Math.min(ry - bevel * ry * 1.35, v.y));
    const iz = Math.max(-rz + bevel * rz, Math.min(rz - bevel * rz, v.z));
    const dx = v.x - ix;
    const dy = v.y - iy;
    const dz = v.z - iz;
    const dl = Math.hypot(dx, dy, dz);
    if (dl > 1e-5) {
      const targetR = Math.min(rx, ry * 1.35, rz) * bevel;
      const sx = Math.abs(v.x) / rx;
      const sy = Math.abs(v.y) / ry;
      const sz = Math.abs(v.z) / rz;
      const cornerFactor = Math.max(0, Math.min(1, (Math.max(sx, sy, sz) - (1 - bevel)) / bevel));
      if (cornerFactor > 0) {
        const nx = ix + (dx / dl) * targetR;
        const ny = iy + (dy / dl) * targetR;
        const nz = iz + (dz / dl) * targetR;
        v.x = v.x + (nx - v.x) * 0.90;
        v.y = v.y + (ny - v.y) * 0.90;
        v.z = v.z + (nz - v.z) * 0.90;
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
    this.buildBatterBowl();
    this.buildSidePlatePreview();
    this.buildPourStream();
    this.buildSpatula();
    this.buildAtmosphere();
    this.buildLandingPuff();

    // Shared pancake plane geometry (adapted for crisp silhouette + smooth mobile GPU perf)
    const isMobile = Math.min(window.innerWidth, window.innerHeight) <= 520
      || (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0);
    const panSegs = isMobile ? 152 : 176;
    const plateTopSegs = isMobile ? 120 : 140;
    const plateLowSegs = isMobile ? 56 : 68;

    this.pancakeGeo = new THREE.PlaneGeometry(GRID_SPAN, GRID_SPAN, panSegs, panSegs);
    this.pancakeGeo.rotateX(-Math.PI / 2);

    this.plateTopGeo = new THREE.PlaneGeometry(GRID_SPAN, GRID_SPAN, plateTopSegs, plateTopSegs);
    this.plateTopGeo.rotateX(-Math.PI / 2);

    this.plateLowGeo = new THREE.PlaneGeometry(GRID_SPAN, GRID_SPAN, plateLowSegs, plateLowSegs);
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

    // Subtle tactile pan recoil & floury steam puff when a flipped pancake lands
    this.panRecoil = {
      active: false,
      t: 0,
      duration: 0.42,
      impactX: 0,
      impactZ: 0,
    };
    this.landPuffAnim = {
      active: false,
      t: 0,
      duration: 0.65,
      x: 0,
      z: 0,
      seed: 1.0,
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
    weldLatheSeamNormals(panGeo, pts.length, 128);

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
    weldLatheSeamNormals(woodGeo, woodPts.length, 36);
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

  // 3D Brushed Stainless Mixing Bowl filled with cream hotcake batter + ladle (pan scene)
  buildBatterBowl() {
    this.bowlGroup = new THREE.Group();

    // Shared photorealistic kitchen stainless-steel shader (bright metallic reflections, NEVER dark blue!)
    this.stainlessMat = new THREE.ShaderMaterial({
      vertexShader: STAINLESS_VERT,
      fragmentShader: STAINLESS_FRAG,
      side: THREE.DoubleSide,
    });

    // Shared glossy warm cream batter shader matching hotcake batter (#efd9a0)
    this.batterFillMat = new THREE.ShaderMaterial({
      vertexShader: BATTER_STREAM_VERT,
      fragmentShader: BATTER_STREAM_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uIsStream: { value: 0.0 },
        uOpacity: { value: 1.0 },
      },
      side: THREE.DoubleSide,
    });

    // Bowl profile ordered bottom-center -> outer wall -> rolled lip -> inner wall -> inner floor (outward normals!)
    const bowlPts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.26, 0.0),
      new THREE.Vector2(0.35, 0.04),
      new THREE.Vector2(0.43, 0.14),
      new THREE.Vector2(0.47, 0.27),
      new THREE.Vector2(0.495, 0.31),
      new THREE.Vector2(0.495, 0.335),
      new THREE.Vector2(0.468, 0.338),
      new THREE.Vector2(0.452, 0.31),
      new THREE.Vector2(0.415, 0.17),
      new THREE.Vector2(0.33, 0.06),
      new THREE.Vector2(0.0, 0.045),
    ];
    const bowlGeo = new THREE.LatheGeometry(bowlPts, 48);
    weldLatheSeamNormals(bowlGeo, bowlPts.length, 48);
    const bowlMesh = new THREE.Mesh(bowlGeo, this.stainlessMat);
    this.bowlGroup.add(bowlMesh);

    // Subtle soft dark contact shadow disc under the bowl on the stovetop
    const shadGeo = new THREE.CircleGeometry(0.48, 36);
    shadGeo.rotateX(-Math.PI / 2);
    const shadMat = new THREE.MeshBasicMaterial({
      color: 0x050506,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    const shadMesh = new THREE.Mesh(shadGeo, shadMat);
    shadMesh.position.y = -0.008;
    this.bowlGroup.add(shadMesh);

    // Glossy cream hotcake batter surface inside the bowl (#efd9a0)
    const batterGeo = new THREE.CircleGeometry(0.422, 40);
    batterGeo.rotateX(-Math.PI / 2);
    const batterSurface = new THREE.Mesh(batterGeo, this.batterFillMat);
    batterSurface.position.y = 0.225;
    this.bowlGroup.add(batterSurface);

    // Helper to build a realistic stainless ladle (rounded bowl with rolled lip, cream batter inside, long flat stainless handle)
    const makeLadle = (longHandle = false) => {
      const g = new THREE.Group();
      const cupR = longHandle ? 0.215 : 0.145;
      const cupD = longHandle ? 0.115 : 0.080;

      // Lathe cup profile: bottom -> outer rounded wall -> rolled stainless rim -> inner wall -> inner bottom
      const cupPts = [];
      const arcSteps = 10;
      for (let i = 0; i <= arcSteps; i++) {
        const th = (i / arcSteps) * (Math.PI * 0.5);
        cupPts.push(new THREE.Vector2(Math.sin(th) * cupR, -Math.cos(th) * cupD));
      }
      // Rolled lip
      cupPts.push(new THREE.Vector2(cupR + 0.011, 0.004));
      cupPts.push(new THREE.Vector2(cupR + 0.006, 0.011));
      cupPts.push(new THREE.Vector2(cupR - 0.008, 0.006));
      for (let i = arcSteps; i >= 0; i--) {
        const th = (i / arcSteps) * (Math.PI * 0.5);
        cupPts.push(new THREE.Vector2(Math.sin(th) * (cupR - 0.012), -Math.cos(th) * (cupD - 0.010)));
      }
      const cupGeo = new THREE.LatheGeometry(cupPts, 40);
      weldLatheSeamNormals(cupGeo, cupPts.length, 40);
      const cup = new THREE.Mesh(cupGeo, this.stainlessMat);
      g.add(cup);

      // Glossy cream batter filling the ladle bowl (recessed slightly so inner concave stainless wall clearly shows at back!)
      if (longHandle) {
        const fillGeo = new THREE.CircleGeometry(cupR * 0.83, 36);
        fillGeo.rotateX(-Math.PI / 2);
        const fill = new THREE.Mesh(fillGeo, this.batterFillMat);
        // Tilted level with gravity inside forward-tilted ladle (tiltX = 0.50), pooled right up to the front +Z pouring lip!
        fill.position.set(0, -0.042, 0.036);
        fill.rotation.x = -0.44;
        g.add(fill);
      } else {
        const fillGeo = new THREE.CircleGeometry(cupR - 0.014, 28);
        fillGeo.rotateX(-Math.PI / 2);
        const fill = new THREE.Mesh(fillGeo, this.batterFillMat);
        fill.position.set(0, -0.022, 0);
        g.add(fill);
      }

      if (longHandle) {
        // Cream batter meniscus overflowing smoothly over the front +Z lip of the ladle
        const lipBeadGeo = new THREE.SphereGeometry(0.034, 16, 12);
        lipBeadGeo.scale(1.22, 0.52, 1.35);
        const lipBead = new THREE.Mesh(lipBeadGeo, this.batterFillMat);
        lipBead.position.set(0, -0.004, cupR - 0.010);
        g.add(lipBead);

        // Long curved brushed-stainless handle extending smoothly off the upper-right edge (clear of top-right clock!)
        const handleGroup = new THREE.Group();
        handleGroup.rotation.y = -0.58;

        // Curved neck joining the back rim cleanly
        const neckCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0, -0.012, -(cupR - 0.004)),
          new THREE.Vector3(0, 0.045, -(cupR + 0.06)),
          new THREE.Vector3(0, 0.10, -(cupR + 0.19)),
          new THREE.Vector3(0, 0.44, -(cupR + 3.05)),
        ]);
        const segs = 36;
        const radSegs = 16;
        const frames = neckCurve.computeFrenetFrames(segs, false);
        const positions = [];
        const normals = [];
        const indices = [];
        const pt = new THREE.Vector3();
        const pos = new THREE.Vector3();
        const nrm = new THREE.Vector3();
        const upRef = new THREE.Vector3(0, 1, 0);
        const sideV = new THREE.Vector3();
        const upV = new THREE.Vector3();

        for (let i = 0; i <= segs; i++) {
          const t = i / segs;
          neckCurve.getPointAt(t, pt);
          const tan = frames.tangents[i];
          sideV.crossVectors(tan, upRef).normalize();
          upV.crossVectors(sideV, tan).normalize();

          // Narrow neck near bowl (0.020) widening smoothly to a curved stainless handle strip (0.044)
          // Slightly arched top cross-section catches an unmistakable stainless specular highlight along its spine!
          const halfW = 0.020 + 0.025 * Math.pow(t, 0.55);
          const halfT = 0.012 + 0.003 * (1 - t);

          for (let j = 0; j <= radSegs; j++) {
            const ang = (j / radSegs) * Math.PI * 2;
            const c = Math.cos(ang);
            const s = Math.sin(ang);
            pos.copy(pt).addScaledVector(sideV, c * halfW).addScaledVector(upV, s * halfT);
            positions.push(pos.x, pos.y, pos.z);
            nrm.set(0, 0, 0).addScaledVector(sideV, c / halfW).addScaledVector(upV, s / halfT).normalize();
            normals.push(nrm.x, nrm.y, nrm.z);
          }
        }
        const stride = radSegs + 1;
        for (let i = 0; i < segs; i++) {
          for (let j = 0; j < radSegs; j++) {
            const a = i * stride + j;
            const b = (i + 1) * stride + j;
            const c = (i + 1) * stride + (j + 1);
            const d = i * stride + (j + 1);
            indices.push(a, b, d, b, c, d);
          }
        }
        const handleGeo = new THREE.BufferGeometry();
        handleGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        handleGeo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
        handleGeo.setIndex(indices);
        const handleMesh = new THREE.Mesh(handleGeo, this.stainlessMat);
        handleGroup.add(handleMesh);
        g.add(handleGroup);
      } else {
        // Resting ladle inside mixing bowl
        const neckGeo = new THREE.CylinderGeometry(0.015, 0.018, 0.62, 12);
        const neck = new THREE.Mesh(neckGeo, this.stainlessMat);
        neck.position.set(0.24, 0.23, 0);
        neck.rotation.z = -0.78;
        g.add(neck);

        const tipGeo = new THREE.SphereGeometry(0.021, 10, 8);
        const tip = new THREE.Mesh(tipGeo, this.stainlessMat);
        tip.position.set(0.46, 0.44, 0);
        g.add(tip);
      }
      return g;
    };

    // Ladle resting gracefully against bowl rim (hidden while pouring batter!)
    this.bowlLadleGroup = makeLadle(false);
    this.bowlLadleGroup.position.set(-0.07, 0.262, 0.02);
    this.bowlLadleGroup.rotation.set(0.24, 0.58, 0.24);
    this.bowlGroup.add(this.bowlLadleGroup);

    // Tilted stainless pouring ladle floating just above pour spot with long handle extending off-screen
    this.pourLadleGroup = makeLadle(true);
    this.pourLadleGroup.visible = false;
    this.panGroup.add(this.pourLadleGroup);

    this.bowlGroup.position.set(-0.16, -0.50, 1.90);
    this.stoveGroup.add(this.bowlGroup);
  }

  // Desktop-only subtle peek of the white ceramic plate & stacked hotcakes on the right counter
  buildSidePlatePreview() {
    this.sidePlateGroup = new THREE.Group();

    const platePts = [
      new THREE.Vector2(0.0, 0.016),
      new THREE.Vector2(0.45, 0.016),
      new THREE.Vector2(0.50, 0.002),
      new THREE.Vector2(0.55, 0.002),
      new THREE.Vector2(0.68, 0.036),
      new THREE.Vector2(0.86, 0.095),
      new THREE.Vector2(0.90, 0.116),
      new THREE.Vector2(0.885, 0.126),
      new THREE.Vector2(0.82, 0.114),
      new THREE.Vector2(0.64, 0.068),
      new THREE.Vector2(0.52, 0.048),
      new THREE.Vector2(0.0, 0.046),
    ];
    const plateGeo = new THREE.LatheGeometry(platePts, 64);
    weldLatheSeamNormals(plateGeo, platePts.length, 64);

    this.sidePlateMat = new THREE.ShaderMaterial({
      vertexShader: PLATE_VERT,
      fragmentShader: PLATE_FRAG,
      uniforms: {
        uStackRadius: { value: 0.0 },
        uSyrupPool: { value: 0.0 },
        uStackOffset: { value: new THREE.Vector2(0, 0) },
        uRimLineR: { value: 0.815 },
      },
    });
    const plateMesh = new THREE.Mesh(plateGeo, this.sidePlateMat);
    this.sidePlateGroup.add(plateMesh);

    // Subtle soft contact shadow under side plate
    const shadGeo = new THREE.CircleGeometry(0.94, 48);
    shadGeo.rotateX(-Math.PI / 2);
    const shadMat = new THREE.MeshBasicMaterial({
      color: 0x050506,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });
    const shad = new THREE.Mesh(shadGeo, shadMat);
    shad.position.y = -0.006;
    this.sidePlateGroup.add(shad);

    // Lightweight preview stack discs reflecting plated hotcakes
    this.sidePlateCakeGroup = new THREE.Group();
    this.sidePlateGroup.add(this.sidePlateCakeGroup);
    this.sidePlateCakeCount = -1;
    this.sideCakeTopMat = new THREE.MeshStandardMaterial({
      color: 0xa65f26,
      roughness: 0.62,
      metalness: 0.0,
    });
    this.sideCakeSideMat = new THREE.MeshStandardMaterial({
      color: 0xeedbb4,
      roughness: 0.78,
      metalness: 0.0,
    });
    this.sideCakeGeo = new THREE.CylinderGeometry(0.41, 0.42, 0.105, 32);

    this.sidePlateGroup.position.set(2.66, -0.50, -0.22);
    this.sidePlateGroup.visible = false;
    this.stoveGroup.add(this.sidePlateGroup);
  }

  _syncSidePlateCakes(count) {
    const shown = Math.min(10, count);
    if (shown === this.sidePlateCakeCount) return;
    this.sidePlateCakeCount = shown;
    while (this.sidePlateCakeGroup.children.length > 0) {
      this.sidePlateCakeGroup.remove(this.sidePlateCakeGroup.children[0]);
    }
    this.sidePlateMat.uniforms.uStackRadius.value = shown > 0 ? 0.42 : 0.0;
    for (let i = 0; i < shown; i++) {
      const m = new THREE.Mesh(this.sideCakeGeo, [this.sideCakeSideMat, this.sideCakeTopMat, this.sideCakeTopMat]);
      const ox = Math.sin(i * 2.4) * 0.025;
      const oz = Math.cos(i * 1.9) * 0.025;
      m.position.set(ox, 0.098 + i * 0.096, oz);
      this.sidePlateCakeGroup.add(m);
    }
  }

  // Soft floury/steamy puff emitted when a flipped pancake lands back onto the pan
  buildLandingPuff() {
    const geo = new THREE.PlaneGeometry(1.55, 1.55);
    geo.rotateX(-Math.PI / 2);
    this.landPuffMat = new THREE.ShaderMaterial({
      vertexShader: STEAM_VERT,
      fragmentShader: LAND_PUFF_FRAG,
      uniforms: {
        uProgress: { value: 0 },
        uSeed: { value: 1.0 },
      },
      transparent: true,
      depthWrite: false,
    });
    this.landPuffMesh = new THREE.Mesh(geo, this.landPuffMat);
    this.landPuffMesh.visible = false;
    this.panGroup.add(this.landPuffMesh);
  }

  triggerPanLandRecoil(wx = 0, wz = 0) {
    this.panRecoil.active = true;
    this.panRecoil.t = 0;
    this.panRecoil.impactX = wx;
    this.panRecoil.impactZ = wz;

    this.landPuffAnim.active = true;
    this.landPuffAnim.t = 0;
    this.landPuffAnim.x = wx;
    this.landPuffAnim.z = wz;
    this.landPuffAnim.seed = (this.landPuffAnim.seed + 3.7) % 97.0;
  }

  buildPourStream() {
    // Graceful curved tapered cream batter stream pouring from the tilted ladle's front lip down to the pour spot!
    // Origin (0,0,0) = impact point on batter surface; top = ladle pouring lip at (0, +0.34, -0.14)
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.0, 0.345, -0.145),
      new THREE.Vector3(0.0, 0.285, -0.082),
      new THREE.Vector3(0.0, 0.165, -0.025),
      new THREE.Vector3(0.0, 0.0, 0.0),
    ]);
    const segs = 28;
    const radSegs = 16;
    const frames = curve.computeFrenetFrames(segs, false);
    const positions = [];
    const normals = [];
    const uvs = [];
    const indices = [];
    const pt = new THREE.Vector3();
    const pos = new THREE.Vector3();
    const nrm = new THREE.Vector3();

    for (let i = 0; i <= segs; i++) {
      const t = i / segs; // 0 = ladle lip, 1 = pan/batter impact
      curve.getPointAt(t, pt);
      const N = frames.normals[i];
      const B = frames.binormals[i];
      // Viscous gravity-tapered cream stream: wider ribbon at lip (0.028) -> slender middle (0.015) -> soft foot (0.026)
      let rad;
      if (t < 0.20) {
        const k = t / 0.20;
        rad = 0.029 - 0.011 * (k * k * (3 - 2 * k));
      } else if (t < 0.86) {
        const k = (t - 0.20) / 0.66;
        rad = 0.018 - 0.003 * k;
      } else {
        const k = (t - 0.86) / 0.14;
        rad = 0.015 + 0.013 * (k * k);
      }

      for (let j = 0; j <= radSegs; j++) {
        const u = j / radSegs;
        const ang = u * Math.PI * 2;
        const c = Math.cos(ang);
        const s = Math.sin(ang);
        pos.copy(pt).addScaledVector(N, c * rad).addScaledVector(B, s * rad);
        positions.push(pos.x, pos.y, pos.z);
        nrm.set(0, 0, 0).addScaledVector(N, c).addScaledVector(B, s).normalize();
        normals.push(nrm.x, nrm.y, nrm.z);
        uvs.push(u, t);
      }
    }
    const stride = radSegs + 1;
    for (let i = 0; i < segs; i++) {
      for (let j = 0; j < radSegs; j++) {
        const a = i * stride + j;
        const b = (i + 1) * stride + j;
        const c = (i + 1) * stride + (j + 1);
        const d = i * stride + (j + 1);
        indices.push(a, b, d, b, c, d);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);

    this.pourMat = new THREE.ShaderMaterial({
      vertexShader: BATTER_STREAM_VERT,
      fragmentShader: BATTER_STREAM_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uIsStream: { value: 1.0 },
        uOpacity: { value: 0.98 },
      },
      transparent: true,
    });
    this.pourMesh = new THREE.Mesh(geo, this.pourMat);
    this.pourMesh.visible = false;
    this.panGroup.add(this.pourMesh);

    // Small smooth glossy cream mound where the falling stream folds into the batter
    const beadGeo = new THREE.SphereGeometry(0.036, 18, 12);
    beadGeo.scale(1.15, 0.36, 1.15);
    this.pourBead = new THREE.Mesh(beadGeo, this.batterFillMat);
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
      uPourLocal: { value: new THREE.Vector2(0, 0) },
      uPourStrength: { value: 0 },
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

    view = {
      group,
      topMesh,
      botMesh,
      texMain,
      texSurf,
      texBubble,
      topMat,
      botMat,
      lastMainVersion: p.texMainVersion,
      lastBubbleVersion: p.texBubbleVersion,
    };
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
    this.scene.background.setHex(isPlate ? 0x120d0a : 0x141517);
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

    // Responsively place 3D batter bowl & PC side-plate peek on the stovetop counter
    if (this.bowlGroup) {
      if (this.camera.aspect < 0.85) {
        // Portrait mobile: lower-left-center on counter, cleanly clear of "まず、火をつける" and wet cloth
        this.bowlGroup.position.set(-0.48, -0.50, 1.84);
        this.bowlGroup.scale.setScalar(0.76);
      } else {
        // Desktop landscape: open left counter beside pan
        this.bowlGroup.position.set(-2.06, -0.50, 0.38);
        this.bowlGroup.scale.setScalar(1.0);
      }
    }
    if (this.sidePlateGroup) {
      this.sidePlateGroup.visible = this.camera.aspect >= 1.15;
    }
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
    // 1. Warm oak-walnut wooden cafe table (wide plane with seamless distance fade)
    const tableGeo = new THREE.PlaneGeometry(60, 60);
    tableGeo.rotateX(-Math.PI / 2);
    this.tableMat = new THREE.ShaderMaterial({
      vertexShader: TABLE_WOOD_VERT,
      fragmentShader: TABLE_WOOD_FRAG,
      uniforms: {
        uPlateRadius: { value: 0.87 },
        uShowFork: { value: 0.0 },
        uStackHeight: { value: 0.2 },
      },
    });
    const tableMesh = new THREE.Mesh(tableGeo, this.tableMat);
    tableMesh.position.y = 0;
    this.plateSceneGroup.add(tableMesh);

    // 2. White ceramic kissaten dessert plate (snug ~20cm proportion, outward-facing Lathe winding, zero seam!)
    // Ordered bottom-center -> outer rim -> top-center so THREE.LatheGeometry normals point OUTWARD (+Y on top)!
    const platePts = [
      new THREE.Vector2(0.0, 0.018),
      new THREE.Vector2(0.44, 0.018),
      new THREE.Vector2(0.47, 0.002),
      new THREE.Vector2(0.51, 0.002),
      new THREE.Vector2(0.56, 0.014),
      new THREE.Vector2(0.68, 0.042),
      new THREE.Vector2(0.81, 0.086),
      new THREE.Vector2(0.875, 0.116),
      new THREE.Vector2(0.882, 0.132),
      new THREE.Vector2(0.865, 0.142),
      new THREE.Vector2(0.828, 0.138),
      new THREE.Vector2(0.765, 0.122),
      new THREE.Vector2(0.685, 0.094),
      new THREE.Vector2(0.605, 0.070),
      new THREE.Vector2(0.545, 0.060),
      new THREE.Vector2(0.485, 0.0565),
      new THREE.Vector2(0.34, 0.056),
      new THREE.Vector2(0.16, 0.056),
      new THREE.Vector2(0.0, 0.056),
    ];
    const plateGeo = new THREE.LatheGeometry(platePts, 112);
    weldLatheSeamNormals(plateGeo, platePts.length, 112);
    this.plateMat = new THREE.ShaderMaterial({
      vertexShader: PLATE_VERT,
      fragmentShader: PLATE_FRAG,
      uniforms: {
        uStackRadius: { value: 0.44 },
        uSyrupPool: { value: 0.0 },
        uStackOffset: { value: new THREE.Vector2(0, 0) },
        uRimLineR: { value: 0.795 },
      },
    });
    this.plateMesh = new THREE.Mesh(plateGeo, this.plateMat);
    this.plateSceneGroup.add(this.plateMesh);

    // 3. Stack container for frozen real baked hotcakes
    this.plateStackGroup = new THREE.Group();
    this.plateSceneGroup.add(this.plateStackGroup);

    // 4. Melting Butter pat meshes (pool of up to 3 softly rounded butter squares)
    this.butterGeo = createRoundedButterGeometry(0.24, 0.112, 0.24);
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

    // 5. Maple syrup pouring stream + custom tapered teardrop side-drip rivulets
    const streamGeo = new THREE.CylinderGeometry(0.020, 0.013, 2.2, 18, 20, false);
    streamGeo.translate(0, 1.1, 0);
    this.syrupStreamMat = new THREE.ShaderMaterial({
      vertexShader: SYRUP_VERT,
      fragmentShader: SYRUP_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uIsStream: { value: 1.0 },
        uOpacity: { value: 0.86 },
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
        uOpacity: { value: 0.84 },
      },
      transparent: true,
      depthWrite: false,
    });
    this.syrupDripGroup = new THREE.Group();
    this.plateSceneGroup.add(this.syrupDripGroup);
    this.syrupDripViews = [];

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

    // Place cleanly beside the snug kissaten plate on the right
    group.position.set(1.12, 0.0, 0.10);
    group.rotation.y = -0.06;
    group.scale.setScalar(0.86);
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
      uPourLocal: { value: new THREE.Vector2(0, 0) },
      uPourStrength: { value: 0 },
    });

    const topMat = new THREE.ShaderMaterial({
      vertexShader: HOTCAKE_VERT,
      fragmentShader: HOTCAKE_FRAG,
      uniforms: makeUniforms(1.0),
      side: THREE.FrontSide,
      transparent: false,
      depthWrite: true,
    });

    const botMat = new THREE.ShaderMaterial({
      vertexShader: HOTCAKE_VERT,
      fragmentShader: HOTCAKE_FRAG,
      uniforms: makeUniforms(-1.0),
      side: THREE.BackSide,
      transparent: false,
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
      const hr = data[(gj * GRID + gi) * 4] / 255;
      const h = hr * hr * 1.45;
      if (h >= hThreshold) {
        edgeR = r;
        break;
      }
    }
    return edgeR;
  }

  // Sample exact height value h at (worldAngle, radius) on a plated cake
  _sampleCakeHAt(cake, worldAngle, r) {
    const cosR = Math.cos(-cake.rotY);
    const sinR = Math.sin(-cake.rotY);
    const wx = Math.cos(worldAngle) * r;
    const wz = Math.sin(worldAngle) * r;
    const lx = wx * cosR - wz * sinR;
    const lzRaw = wx * sinR + wz * cosR;
    const lz = cake.flipped ? -lzRaw : lzRaw;
    const u = lx / GRID_SPAN + 0.5;
    const v = lz / GRID_SPAN + 0.5;
    if (u < 0 || u > 1 || v < 0 || v > 1) return 0;
    const gi = Math.min(GRID - 1, Math.max(0, Math.round(u * (GRID - 1))));
    const gj = Math.min(GRID - 1, Math.max(0, Math.round(v * (GRID - 1))));
    const hr = cake.texMainData[(gj * GRID + gi) * 4] / 255;
    return hr * hr * 1.45;
  }

  _updateSyrupDrips(plateSim, top, topY) {
    const sy = plateSim.syrup;
    const drips = sy.drips;

    while (this.syrupDripViews.length < drips.length) {
      const dripMesh = new THREE.Mesh(new THREE.BufferGeometry(), this.syrupDripMat);
      dripMesh.visible = false;
      this.syrupDripGroup.add(dripMesh);
      this.syrupDripViews.push({ dripMesh, lastLen: -1, lastTopId: -1 });
    }
    // Hide any surplus view slots if drip count decreased
    for (let i = drips.length; i < this.syrupDripViews.length; i++) {
      this.syrupDripViews[i].dripMesh.visible = false;
    }

    const stack = plateSim.stack;
    // Sample the exact OUTSIDE side-wall surface point at height yy along angle a (never clipping inside!)
    const sampleWallPoint = (yy, a, widthPad) => {
      const cosA = Math.cos(a);
      const sinA = Math.sin(a);
      let bestDist = Infinity;
      let bestCake = top;
      for (let k = stack.length - 1; k >= 0; k--) {
        const c = stack[k];
        const dy = Math.abs(yy - c.y);
        if (dy < bestDist) {
          bestDist = dy;
          bestCake = c;
        }
      }
      // Measure true outer silhouette of the pancake (h=0.019 = exact rendered edge!)
      const normDy = Math.min(1.0, bestDist / Math.max(0.035, bestCake.halfThickness));
      // Only tuck inward right near top/bottom rounded shoulder (normDy > 0.68), stay cleanly outside equator!
      const shoulderT = Math.max(0, (normDy - 0.65) / 0.35);
      const hThresh = 0.019 + 0.14 * shoulderT * shoulderT;
      const layerR = this._sampleCakeEdgeRadius(bestCake, a, hThresh);
      // Sit snugly flush right on top of the outer sponge skin (never buried inside!)
      const rSurf = layerR + 0.0085 + widthPad * 0.25;
      return new THREE.Vector3(
        bestCake.offsetX + cosA * rSurf,
        yy,
        bestCake.offsetZ + sinA * rSurf
      );
    };

    for (let i = 0; i < drips.length; i++) {
      const d = drips[i];
      const dv = this.syrupDripViews[i];
      if (d.length < 0.020) {
        dv.dripMesh.visible = false;
        dv.lastLen = 0;
        continue;
      }

      if (Math.abs(d.length - dv.lastLen) > 0.006 || dv.lastLen <= 0 || dv.lastTopId !== top.id) {
        dv.lastLen = d.length;
        dv.lastTopId = top.id;
        const pts = [];
        const ang = d.angle;
        const cosA = Math.cos(ang);
        const sinA = Math.sin(ang);

        // Smoothly roll out of the top syrup puddle right near the outer rim (works cleanly for ANY pancake thickness!)
        const rEdge = this._sampleCakeEdgeRadius(top, ang, 0.019);
        const rInner = rEdge * 0.82;
        const rShoulder = rEdge * 0.935;
        const rOuter = rEdge + 0.007 + d.width * 0.25;

        const yInner = top.y + profileHalfThickJS(this._sampleCakeHAt(top, ang, rInner), top.puffScale) - 0.002;
        const yShoulder = top.y + profileHalfThickJS(this._sampleCakeHAt(top, ang, rShoulder), top.puffScale) + 0.0005;
        const yOuterStart = top.y + profileHalfThickJS(0.05, top.puffScale) * 0.55;

        pts.push(new THREE.Vector3(
          top.offsetX + cosA * rInner,
          yInner,
          top.offsetZ + sinA * rInner
        ));
        pts.push(new THREE.Vector3(
          top.offsetX + cosA * rShoulder,
          yShoulder,
          top.offsetZ + sinA * rShoulder
        ));
        pts.push(new THREE.Vector3(
          top.offsetX + cosA * rOuter,
          yOuterStart,
          top.offsetZ + sinA * rOuter
        ));

        // Sample densely down the stacked walls so every millimeter hugs the outside curve cleanly!
        const endY = Math.max(PLATE_WELL_Y + 0.018, topY - d.length);
        const dropSpan = Math.max(0.02, yOuterStart - endY);
        const steps = Math.max(10, Math.ceil(dropSpan / 0.018));
        for (let s = 1; s <= steps; s++) {
          const frac = s / steps;
          const yy = yOuterStart - dropSpan * frac;
          const wobble = Math.sin(frac * 4.8 + i * 2.3) * 0.014 + Math.cos(frac * 2.5 - i) * 0.006;
          pts.push(sampleWallPoint(yy, ang + wobble, d.width));
        }

        const curve = new THREE.CatmullRomCurve3(pts, false, 'chordal', 0.12);
        const segs = Math.max(36, steps * 3);
        const newGeo = buildTaperedDripGeometry(curve, segs, 12, d.width, top.offsetX, top.offsetZ);
        dv.dripMesh.geometry.dispose();
        dv.dripMesh.geometry = newGeo;
      }

      dv.dripMesh.visible = true;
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

        // Shrink & flatten gently as it melts into a soft glistening butter cushion
        const shrinkXZ = 1.0 - b.melt * 0.24;
        const shrinkY  = 1.0 - b.melt * 0.56;
        let bounceY = 1.0;
        if (b.landed && b.bounceT > 0 && b.bounceT < 0.45) {
          const damp = Math.exp(-b.bounceT * 12.0);
          bounceY = 1.0 - 0.18 * damp * Math.cos(b.bounceT * 26.0);
        }

        const halfH = 0.056 * shrinkY * bounceY;
        const restY = topY + halfH - 0.015;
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
        dv.dripMesh.visible = false;
      }
    }

    // 5. Update intimate angled plate camera:
    // For 1-5 pancakes, zoom in so hotcake diameter spans ~55% of portrait mobile width & fills plate richly!
    // Smoothly pull back as stack grows to 10 (fork), 20 (tower), and 50 (ceiling).
    const aspect = this.camera.aspect;
    const isPortrait = aspect < 0.85;
    const vFovRad = THREE.MathUtils.degToRad(this.camera.fov);
    const tanHalfV = Math.tan(vFovRad * 0.5);
    const tanHalfH = tanHalfV * aspect;

    const topCakeR = top ? Math.max(0.38, top.boundsRadius) : 0.44;
    let distW;
    if (showFork) {
      // Fit snug plate (0.88) + fork at +1.12 cleanly
      const fitWidthR = 1.32;
      distW = (fitWidthR / (isPortrait ? 0.90 : 0.78)) / Math.max(0.14, tanHalfH);
    } else if (count <= 5) {
      // Target hotcake diameter ~55% of mobile viewport width; plate (r=0.88) fills edge-to-edge richly!
      const targetCakeHalfFrac = isPortrait ? 0.545 : 0.36;
      distW = (topCakeR / targetCakeHalfFrac) / Math.max(0.14, tanHalfH);
    } else {
      const fitWidthR = 0.96;
      distW = (fitWidthR / (isPortrait ? 0.92 : 0.78)) / Math.max(0.14, tanHalfH);
    }

    // Smooth elevation: 33 deg for close 3-stack, lowering gently for 20-50 towers so ceiling shows at 50
    const tallFrac = Math.max(0, Math.min(1, (count - 18) / 32));
    const targetElevDeg = count >= 40 ? 22.0 - tallFrac * 6.0 : (33.0 - Math.min(5.5, stackH * 1.35));

    const verticalSpan = count <= 5
      ? Math.max(0.68, stackH * 0.66 + 0.44)
      : Math.max(0.90, stackH * 0.66 + 0.62);
    const distH = (verticalSpan / (isPortrait ? 0.60 : 0.72)) / Math.max(0.15, tanHalfV);
    const targetDist = Math.max(distW, distH) * (count >= 40 ? 1.18 : 1.0);
    const targetLookY = count >= 40
      ? PLATE_WELL_Y + stackH * 0.54
      : PLATE_WELL_Y + stackH * 0.46 + 0.02;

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

    // 1. Pan tilt/lift animation (wet cloth cooling + tactile landing recoil dip & wobble)
    let panX = 0;
    let panY = 0;
    let panZ = 0;
    let panRX = 0;
    let panRY = 0;
    let panRZ = 0;

    if (panSim.clothAnim > 0) {
      const p = 1 - panSim.clothAnim;
      const arch = Math.sin(p * Math.PI); // 0 -> 1 -> 0
      panX -= 0.22 * arch;
      panY += 0.20 * arch;
      panZ += 0.16 * arch;
      panRX += 0.08 * arch;
      panRY += 0.04 * arch;
      panRZ += 0.13 * arch;
    }

    const pr = this.panRecoil;
    if (pr.active) {
      pr.t += dt;
      if (pr.t >= pr.duration) {
        pr.active = false;
      } else {
        const damp = Math.exp(-pr.t * 9.5);
        const dip = -0.026 * Math.sin(pr.t * 19.0) * damp;
        const wobble = Math.sin(pr.t * 26.0) * damp;
        panY += dip;
        panRX += (0.014 + pr.impactZ * 0.022) * wobble;
        panRZ += (-pr.impactX * 0.024 + 0.008) * wobble;
      }
    }

    this.panGroup.position.set(panX, panY, panZ);
    this.panGroup.rotation.set(panRX, panRY, panRZ);

    // Sync desktop side-plate stack preview when visible
    if (this.sidePlateGroup && this.sidePlateGroup.visible && plateSim) {
      this._syncSidePlateCakes(plateSim.stack.length);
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

      // Upload DataTextures ONLY when simulation actually repacked them (saves >1MB/frame GPU upload on mobile!)
      if (view.lastMainVersion !== p.texMainVersion) {
        view.texMain.needsUpdate = true;
        view.texSurf.needsUpdate = true;
        view.lastMainVersion = p.texMainVersion;
      }
      if (view.lastBubbleVersion !== p.texBubbleVersion) {
        view.texBubble.needsUpdate = true;
        view.lastBubbleVersion = p.texBubbleVersion;
      }

      const isAir = (p.flip.active || p.drag.lift > 0.02) ? 1.0 : 0.0;
      const isFlatOnPan = !p.flip.active && p.drag.lift < 0.01 && Math.abs(p.rimTiltX) < 0.01 && Math.abs(p.rimTiltZ) < 0.01;
      // Hide pan-facing underside shell while resting flat on pan (halves vertex shader load!)
      view.topMesh.visible = !isFlatOnPan || !p.flipped;
      view.botMesh.visible = !isFlatOnPan || p.flipped;

      view.topMat.uniforms.uPuff.value = p.puffScale;
      view.botMat.uniforms.uPuff.value = p.puffScale;
      view.topMat.uniforms.uTime.value = t;
      view.botMat.uniforms.uTime.value = t;
      view.topMat.uniforms.uIsAirborne.value = isAir;
      view.botMat.uniforms.uIsAirborne.value = isAir;

      // Update active pour impact ripples directly on the pancake surface
      const pvCur = this.pourVisual;
      if (pvCur.strength > 0.02 && !p.flip.active) {
        const lx = pvCur.smoothX - p.cx;
        const lz = p.flipped ? -(pvCur.smoothZ - p.cz) : (pvCur.smoothZ - p.cz);
        view.topMat.uniforms.uPourLocal.value.set(lx, lz);
        view.botMat.uniforms.uPourLocal.value.set(lx, lz);
        view.topMat.uniforms.uPourStrength.value = pvCur.strength;
        view.botMat.uniforms.uPourStrength.value = pvCur.strength;
      } else {
        view.topMat.uniforms.uPourStrength.value = 0;
        view.botMat.uniforms.uPourStrength.value = 0;
      }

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
        const shX = drawX + p.centerLx;
        const shZ = drawZ + (p.flipped ? -p.centerLz : p.centerLz);
        shadows[i].set(shX, shZ, Math.max(0.08, p.shadowRadius), drawLift);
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

    // 4. Pour stream ribbon + stainless ladle hovering just screen-upward of pour spot!
    const pv = this.pourVisual;
    pv.strength += ((pv.active ? 1 : 0) - pv.strength) * Math.min(1, dt * 16);
    if (this.pourMat && this.pourMat.uniforms) {
      this.pourMat.uniforms.uTime.value = t;
    }
    if (this.batterFillMat && this.batterFillMat.uniforms) {
      this.batterFillMat.uniforms.uTime.value = t;
    }

    if (pv.strength > 0.02) {
      // Snap on initial pour start so ladle doesn't fly across from (0,0)
      if (pv.strength < 0.15) {
        pv.smoothX = pv.wx;
        pv.smoothZ = pv.wz;
      } else {
        pv.smoothX += (pv.wx - pv.smoothX) * Math.min(1, dt * 14);
        pv.smoothZ += (pv.wz - pv.smoothZ) * Math.min(1, dt * 14);
      }

      // Compute current batter surface height at pour point so stream lands seamlessly on the puddle
      let impactY = 0.032;
      const targetCake = panSim.findPancakeAt(pv.smoothX, pv.smoothZ, 0.08);
      if (targetCake) {
        const restY = (0.026 + 0.050 * Math.min(1.15, Math.max(0.25, targetCake.maxH))) * targetCake.puffScale;
        impactY = restY + profileHalfThickJS(Math.min(1.2, targetCake.maxH), targetCake.puffScale) * 0.82;
      }

      const thick = 0.45 + 0.55 * pv.strength;
      this.pourMesh.visible = true;
      this.pourBead.visible = true;
      this.pourMesh.position.set(pv.smoothX, impactY, pv.smoothZ);
      this.pourMesh.scale.set(thick, 1.0, thick);
      // Slight gentle lag tilt as finger moves
      this.pourMesh.rotation.z = (pv.wx - pv.smoothX) * 0.55;
      this.pourMesh.rotation.x = -(pv.wz - pv.smoothZ) * 0.55;
      this.pourBead.position.set(pv.smoothX, impactY + 0.004, pv.smoothZ);
      this.pourBead.scale.set(1.15 * thick, 0.42 * thick, 1.15 * thick);

      if (this.bowlLadleGroup) this.bowlLadleGroup.visible = false;
      if (this.pourLadleGroup) {
        this.pourLadleGroup.visible = true;
        // Hover tilted stainless ladle slightly screen-upward (-Z) so its round bowl + cream batter + front lip + stream are all clearly visible from top-down view!
        // Front lip of bowl (local z = +0.215) meets top of curved stream at (smoothX, impactY + 0.345, smoothZ - 0.145)
        const tiltX = 0.50;
        const lipY = impactY + 0.345;
        const lipZ = pv.smoothZ - 0.145;
        const cupR = 0.212;
        const bowlY = lipY + cupR * Math.sin(tiltX);
        const bowlZ = lipZ - cupR * Math.cos(tiltX);
        this.pourLadleGroup.position.set(pv.smoothX, bowlY, bowlZ);
        this.pourLadleGroup.rotation.set(tiltX, 0.0, 0.0);
      }
    } else {
      this.pourMesh.visible = false;
      this.pourBead.visible = false;
      if (this.bowlLadleGroup) this.bowlLadleGroup.visible = true;
      if (this.pourLadleGroup) this.pourLadleGroup.visible = false;
    }

    // 4.5. Floury steam puff emitted when a flipped pancake lands on the pan
    const lp = this.landPuffAnim;
    if (lp.active) {
      lp.t += dt;
      if (lp.t >= lp.duration) {
        lp.active = false;
        this.landPuffMesh.visible = false;
      } else {
        const prog = lp.t / lp.duration;
        this.landPuffMesh.visible = true;
        this.landPuffMesh.position.set(lp.x, 0.07 + prog * 0.24, lp.z);
        this.landPuffMat.uniforms.uProgress.value = prog;
        this.landPuffMat.uniforms.uSeed.value = lp.seed;
      }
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
