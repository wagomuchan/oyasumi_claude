import * as THREE from 'three';
import { GRID, BUBBLE_GRID, GRID_SPAN } from './sim.js';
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
} from './shaders.js';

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

    this.camera = new THREE.PerspectiveCamera(35, 1, 0.1, 40);
    this.raycaster = new THREE.Raycaster();
    this.panPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

    // Subtle lights for standard-material parts (trivet, rivets, spatula, droplets)
    this.setupLights();

    // Scene groups
    this.stoveGroup = new THREE.Group();
    this.scene.add(this.stoveGroup);

    this.panGroup = new THREE.Group();
    this.scene.add(this.panGroup);

    // Build static & animated stove + pan environment
    this.buildStovetopAndTrivet();
    this.buildGasFlames();
    this.buildFryingPan();
    this.buildPourStream();
    this.buildSpatula();
    this.buildAtmosphere();

    // Shared high-res pancake plane geometry (200x200 for silky-smooth rounded silhouette & domes)
    this.pancakeGeo = new THREE.PlaneGeometry(GRID_SPAN, GRID_SPAN, 200, 200);
    this.pancakeGeo.rotateX(-Math.PI / 2);

    // Map pancakeId -> { group, topMesh, botMesh, texMain, texSurf, topMat, botMat }
    this.pancakeViews = new Map();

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

  resize(width, height) {
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();

    // Frame pan cleanly at ~90% width on mobile portrait (390x844), comfortable on landscape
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

  render(panSim, dt) {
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

      const isAir = p.flip.active ? 1.0 : 0.0;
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

      view.group.position.set(p.cx, restY * sy + p.flip.y, p.cz);
      view.group.scale.set(sxz, sy, sxz);

      const wobbleZ = p.flip.active
        ? Math.sin((p.flip.t / p.flip.duration) * Math.PI) * p.flip.wobbleZ
        : 0;
      view.group.rotation.set(
        p.flip.rotX + p.rimTiltX,
        0,
        wobbleZ + p.rimTiltZ
      );

      if (i < 4 && p.volume > 2) {
        shadows[i].set(p.cx, p.cz, Math.max(0.12, p.boundsRadius * 0.995), p.flip.y);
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
