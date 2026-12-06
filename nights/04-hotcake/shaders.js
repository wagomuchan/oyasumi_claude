// Custom GLSL shaders for photorealistic hotcake, seasoned iron pan,
// wooden handle, brushed stovetop, blue gas flames, steam/smoke, and heat shimmer.

const GLSL_NOISE = /* glsl */ `
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm4(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 4; i++) {
    v += a * vnoise(p);
    p = rot * p * 2.04 + vec2(13.7, 7.3);
    a *= 0.5;
  }
  return v;
}

float fbm3(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 3; i++) {
    v += a * vnoise(p);
    p = rot * p * 2.03 + vec2(5.1, 11.4);
    a *= 0.5;
  }
  return v;
}

vec3 srgbToLin(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(2.2));
}

float ggxDist(float NdotH, float rough) {
  float a = max(0.04, rough * rough);
  float a2 = a * a;
  float d = (NdotH * NdotH) * (a2 - 1.0) + 1.0;
  return a2 / (3.14159265 * d * d + 1e-5);
}

float schlickFresnel(float cosTheta, float F0) {
  return F0 + (1.0 - F0) * pow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
}
`;

// ============================================================
// 1. HOTCAKE SHADER (Double-shell volumetric pancake)
// ============================================================
export const HOTCAKE_VERT = /* glsl */ `
uniform sampler2D uTexMain;
uniform sampler2D uTexSurf;
uniform sampler2D uTexBubble;
uniform float uSide;      // +1.0 for Side A (top), -1.0 for Side B (bottom)
uniform float uPuff;
uniform float uGridSpan;

varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vLocalPos;
varying vec3 vBasisX;
varying vec3 vBasisY;
varying vec3 vBasisZ;

float profileHalfThick(float h) {
  // Plump 10-12mm cafe cushion: full rounded vertical side wall + gentle central dome (welds cleanly to y=0 at h=0.015)
  float edgeT = clamp((h - 0.015) / 0.14, 0.0, 1.0);
  float roundProf = pow(sqrt(max(0.0, 1.0 - (1.0 - edgeT) * (1.0 - edgeT))), 0.82);
  float domeCenter = smoothstep(0.15, 1.05, h);
  return (0.042 + 0.046 * clamp(h, 0.0, 1.45) + 0.014 * domeCenter) * uPuff * roundProf;
}

void main() {
  vUv = uv;
  vec4 m = texture2D(uTexMain, uv);
  vec4 b = texture2D(uTexBubble, uv);

  float h = (m.r * m.r) * 1.45;
  float halfT = profileHalfThick(h);

  float domeVal   = uSide > 0.0 ? b.r : b.b;
  float craterVal = uSide > 0.0 ? b.g : b.a;
  float interiorMask = smoothstep(0.04, 0.14, h);
  float bubLift = (domeVal * 0.0035 - craterVal * 0.0065) * interiorMask;

  vec3 pos = position;
  pos.y = uSide * (halfT + bubLift);

  vLocalPos = pos;
  mat3 m3 = mat3(modelMatrix);
  vBasisX = normalize(m3[0]);
  vBasisY = normalize(m3[1]);
  vBasisZ = normalize(m3[2]);

  vec4 worldPosition = modelMatrix * vec4(pos, 1.0);
  vWorldPos = worldPosition.xyz;
  gl_Position = projectionMatrix * viewMatrix * worldPosition;
}
`;

export const HOTCAKE_FRAG = /* glsl */ `
precision highp float;

uniform sampler2D uTexMain;
uniform sampler2D uTexSurf;
uniform sampler2D uTexBubble;
uniform float uSide;
uniform float uPuff;
uniform float uGridSpan;
uniform float uSeed;
uniform float uTime;
uniform float uIsAirborne;
uniform float uOnPlate;
uniform vec4 uButter0;    // (localX, localZ, puddleRadius, strength)
uniform vec4 uButter1;
uniform vec4 uButter2;
uniform float uSyrupAmt;  // 0..1 overall syrup puddle coverage
uniform vec2 uSyrupCenter;
uniform float uSyrupR;    // world radius of syrup puddle on top face
uniform float uBubbleTexel;
uniform vec2 uPourLocal;  // local (x, z) where batter stream hits pancake
uniform float uPourStrength; // 0..1 active pouring ripple intensity

varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vLocalPos;
varying vec3 vBasisX;
varying vec3 vBasisY;
varying vec3 vBasisZ;

${GLSL_NOISE}

float profileHalfThick(float h) {
  float edgeT = clamp((h - 0.015) / 0.14, 0.0, 1.0);
  float roundProf = pow(sqrt(max(0.0, 1.0 - (1.0 - edgeT) * (1.0 - edgeT))), 0.82);
  float domeCenter = smoothstep(0.15, 1.05, h);
  return (0.042 + 0.046 * clamp(h, 0.0, 1.45) + 0.014 * domeCenter) * uPuff * roundProf;
}

// Sparse jittered 1-2mm pale bubble-print spots on seared hotcake crust (organic & subtle, tens of spots)
float searPaleSpots(vec2 uv, float seed) {
  vec2 warp = vec2(fbm3(uv * 11.0 + seed * 0.11), fbm3(uv * 11.0 + vec2(4.7, 9.2) + seed * 0.11)) - 0.5;
  vec2 p = (uv + warp * 0.009) * 24.0 + vec2(seed * 0.37, seed * 0.61);
  vec2 cell = floor(p);
  vec2 f = fract(p);
  float spot = 0.0;
  for (int dy = -1; dy <= 1; dy++) {
    for (int dx = -1; dx <= 1; dx++) {
      vec2 nb = cell + vec2(float(dx), float(dy));
      float exist = hash12(nb + vec2(17.3, 41.7));
      if (exist < 0.68) continue; // ~32% of cells -> ~40-50 sparse subtle spots
      vec2 jitter = vec2(
        hash12(nb + vec2(3.1, 11.9)),
        hash12(nb + vec2(29.4, 5.7))
      );
      vec2 center = vec2(float(dx), float(dy)) + 0.22 + jitter * 0.56;
      // Small soft circle, diameter ~1.0-1.8mm
      float rad = mix(0.08, 0.145, hash12(nb + vec2(53.2, 19.8)));
      float d = length(f - center);
      float s = smoothstep(rad, rad * 0.28, d);
      float strength = mix(0.45, 0.95, hash12(nb + vec2(71.1, 83.5)));
      spot = max(spot, s * strength);
    }
  }
  return spot;
}

// Photographic hotcake Maillard-to-charcoal color ramp (warm reddish-brown kitsune-iro, center #9a5823 -> outer #b97a3c)
vec3 browningColor(float cook, float dryAmt, float variation) {
  // Raw wet egg-milk batter -> calibrated under ACES + kitchen light to warm egg-batter cream (#ecd398)
  vec3 cRaw     = srgbToLin(vec3(0.996, 0.796, 0.422));
  // Dried matte batter -> matching warm egg cream, gently lighter/matte as surface sets (NEVER grey-white!)
  vec3 cDry     = srgbToLin(vec3(0.992, 0.818, 0.468));
  // Barely toasted pale biscuit tan
  vec3 cLight   = srgbToLin(vec3(0.845, 0.625, 0.345));
  // Outer ideal kitsune-iro -> calibrated to render near #b97a3c (warm golden-brown, not orange)
  vec3 cGold1   = srgbToLin(vec3(0.708, 0.452, 0.214));
  // Center ideal kitsune-iro -> calibrated to render near #9a5823 (rich warm reddish-brown chestnut)
  vec3 cKitsune = srgbToLin(vec3(0.556, 0.292, 0.108));
  // Deep toasted mahogany brown
  vec3 cDeep    = srgbToLin(vec3(0.382, 0.184, 0.072));
  // Heavy scorch dark umber
  vec3 cScorch  = srgbToLin(vec3(0.185, 0.088, 0.042));
  // Burnt matte charcoal
  vec3 cChar    = srgbToLin(vec3(0.065, 0.048, 0.040));

  vec3 baseUncooked = mix(cRaw, cDry, dryAmt);
  float c = clamp(cook + variation, 0.0, 1.0);

  vec3 col = baseUncooked;
  col = mix(col, cLight,   smoothstep(0.04, 0.16, c));
  col = mix(col, cGold1,   smoothstep(0.14, 0.35, c));
  col = mix(col, cKitsune, smoothstep(0.34, 0.58, c));
  col = mix(col, cDeep,    smoothstep(0.57, 0.76, c));
  col = mix(col, cScorch,  smoothstep(0.74, 0.89, c));
  col = mix(col, cChar,    smoothstep(0.87, 0.97, c));
  return col;
}

void main() {
  vec4 mainC = texture2D(uTexMain, vUv);
  float h = (mainC.r * mainC.r) * 1.45;

  float texel = 1.0 / 160.0;
  float hLr = texture2D(uTexMain, vUv - vec2(texel, 0.0)).r;
  float hRr = texture2D(uTexMain, vUv + vec2(texel, 0.0)).r;
  float hDr = texture2D(uTexMain, vUv - vec2(0.0, texel)).r;
  float hUr = texture2D(uTexMain, vUv + vec2(0.0, texel)).r;
  float hL = (hLr * hLr) * 1.45;
  float hR = (hRr * hRr) * 1.45;
  float hD = (hDr * hDr) * 1.45;
  float hU = (hUr * hUr) * 1.45;

  // Smooth 5-tap filtered height for silky-smooth, stair-step-free silhouette edge
  float hSmooth = (h * 4.0 + hL + hR + hD + hU) * 0.125;
  if (hSmooth < 0.015) discard;

  vec4 surfC = texture2D(uTexSurf, vUv);
  vec4 bubC  = texture2D(uTexBubble, vUv);
  float cookRaw   = uSide > 0.0 ? mainC.g : mainC.b;
  float setVal    = mainC.a;
  float domeVal   = uSide > 0.0 ? bubC.r : bubC.b;
  float craterVal = uSide > 0.0 ? bubC.g : bubC.a;
  float wetVal    = uSide > 0.0 ? surfC.b : surfC.a;

  // Upper-left directional kitchen light (creates clear highlight on upper-left rim & shadow on opposite rim)
  vec3 L1 = normalize(vec3(-0.56, 0.70, -0.44));
  vec3 C1 = vec3(1.06, 1.00, 0.92); // Natural warm kitchen light (not overly orange)

  vec3 L2 = normalize(vec3(0.66, 0.48, 0.58));   // Soft cool window fill from lower-right
  vec3 C2 = vec3(0.22, 0.27, 0.36);

  vec3 L3 = normalize(vec3(0.12, 0.80, -0.58));  // Soft overhead fill
  vec3 C3 = vec3(0.15, 0.145, 0.14);

  // 1. Heightmap (160x160) + high-res bubble dome & crisp crater normals
  float bTexel = uBubbleTexel > 0.0 ? uBubbleTexel : (1.0 / 512.0);
  float worldStep = (uGridSpan / 160.0) * 2.0;
  float bWorldStep = (uGridSpan * bTexel) * 2.0;

  float yL = profileHalfThick(hL);
  float yR = profileHalfThick(hR);
  float yD = profileHalfThick(hD);
  float yU = profileHalfThick(hU);

  // Smooth wider height gradient for subtle central dome readability
  float wStep = texel * 3.0;
  float hWLr = texture2D(uTexMain, vUv - vec2(wStep, 0.0)).r;
  float hWRr = texture2D(uTexMain, vUv + vec2(wStep, 0.0)).r;
  float hWDr = texture2D(uTexMain, vUv - vec2(0.0, wStep)).r;
  float hWUr = texture2D(uTexMain, vUv + vec2(0.0, wStep)).r;
  float hWL = (hWLr * hWLr) * 1.45;
  float hWR = (hWRr * hWRr) * 1.45;
  float hWD = (hWDr * hWDr) * 1.45;
  float hWU = (hWUr * hWUr) * 1.45;
  float macroDx = (profileHalfThick(hWR) - profileHalfThick(hWL)) / (worldStep * 3.0);
  float macroDz = (profileHalfThick(hWU) - profileHalfThick(hWD)) / (worldStep * 3.0);

  vec4 bL = texture2D(uTexBubble, vUv - vec2(bTexel, 0.0));
  vec4 bR = texture2D(uTexBubble, vUv + vec2(bTexel, 0.0));
  vec4 bD = texture2D(uTexBubble, vUv - vec2(0.0, bTexel));
  vec4 bU = texture2D(uTexBubble, vUv + vec2(0.0, bTexel));

  float dL = uSide > 0.0 ? bL.r : bL.b;
  float dR = uSide > 0.0 ? bR.r : bR.b;
  float dD = uSide > 0.0 ? bD.r : bD.b;
  float dU = uSide > 0.0 ? bU.r : bU.b;

  float cL = uSide > 0.0 ? bL.g : bL.a;
  float cR = uSide > 0.0 ? bR.g : bR.a;
  float cD = uSide > 0.0 ? bD.g : bD.a;
  float cU = uSide > 0.0 ? bU.g : bU.a;

  // Raised circular lip right around each popped hole via tighter neighborhood blur
  float lipTap = bTexel * 1.9;
  vec4 cN1 = texture2D(uTexBubble, vUv + vec2(lipTap, 0.0));
  vec4 cN2 = texture2D(uTexBubble, vUv - vec2(lipTap, 0.0));
  vec4 cN3 = texture2D(uTexBubble, vUv + vec2(0.0, lipTap));
  vec4 cN4 = texture2D(uTexBubble, vUv - vec2(0.0, lipTap));
  float cBlur = 0.25 * (
    (uSide > 0.0 ? cN1.g : cN1.a) +
    (uSide > 0.0 ? cN2.g : cN2.a) +
    (uSide > 0.0 ? cN3.g : cN3.a) +
    (uSide > 0.0 ? cN4.g : cN4.a)
  );
  float holeMask = smoothstep(0.18, 0.44, craterVal);
  float lipRing  = clamp((cBlur - craterVal) * 2.2, 0.0, 1.0) * (1.0 - holeMask);

  // Subtle lip normal (ring pushes outward from hole center)
  float lipDx = ( (uSide > 0.0 ? cN1.g : cN1.a) - (uSide > 0.0 ? cN2.g : cN2.a) );
  float lipDz = ( (uSide > 0.0 ? cN3.g : cN3.a) - (uSide > 0.0 ? cN4.g : cN4.a) );

  float interiorMask = smoothstep(0.04, 0.14, hSmooth);
  // Seared pan-contact face is naturally flattened by the iron pan (no lingering central pour-tip normal bump!)
  float macroWeight = mix(0.85, 0.25, smoothstep(0.08, 0.30, cookRaw));
  // Low, subtle realistic 1.5-3mm domes + crisp recessed pinhole craters
  float domeScale   = 0.0150 * interiorMask;
  float craterScale = 0.0170 * interiorMask;

  float dYdX = (yR - yL) / worldStep + macroDx * macroWeight
             + ((dR - dL) * domeScale - (cR - cL) * craterScale) / bWorldStep
             + lipDx * lipRing * 0.32;
  float dYdZ = (yU - yD) / worldStep + macroDz * macroWeight
             + ((dU - dD) * domeScale - (cU - cD) * craterScale) / bWorldStep
             + lipDz * lipRing * 0.32;

  vec3 nLocal = normalize(vec3(-dYdX, uSide, dYdZ));
  float flatness = clamp(abs(nLocal.y), 0.0, 1.0);

  // 2. Smooth large-scale cloud mottling (broad gentle clouds, NO tight spots or high-frequency noise!)
  vec2 pUv = vUv * 5.2 + vec2(uSeed * 0.017, uSeed * 0.031);
  float cloudLarge = fbm4(pUv * 0.62);
  float cloudMed   = fbm3(pUv * 1.45);
  float softVelvet = fbm3(pUv * 4.8);

  float dryAmt = clamp(1.0 - wetVal, 0.0, 1.0);
  float domeMask = smoothstep(0.05, 0.26, domeVal);

  // Very subtle organic liquid ripples ("さざなみ") on raw wet batter
  vec2 fromCenter = vUv - vec2(0.5);
  float radDist = length(fromCenter);
  float ripPhase = radDist * 56.0 + (cloudMed - 0.5) * 6.0;
  float ripGrad = cos(ripPhase) * 0.022 * wetVal * (1.0 - smoothstep(0.06, 0.25, cookRaw)) * (1.0 - domeMask);
  vec2 radDir = radDist > 0.001 ? fromCenter / radDist : vec2(0.0);
  vec3 ripplePerturb = vec3(-radDir.x * ripGrad, 0.0, radDir.y * ripGrad);

  // Small concentric viscous ripples radiating around active pour impact point!
  if (uPourStrength > 0.01 && uOnPlate < 0.5) {
    vec2 dp = vLocalPos.xz - uPourLocal;
    float dPour = length(dp);
    if (dPour > 0.006 && dPour < 0.26) {
      vec2 pDir = dp / dPour;
      float ringEnv = smoothstep(0.008, 0.026, dPour) * exp(-dPour * 11.5) * uPourStrength * wetVal;
      float wave = cos(dPour * 112.0 - uTime * 8.4) * 0.275 * ringEnv;
      ripplePerturb += vec3(-pDir.x * wave, 0.0, -pDir.y * wave);
    }
  }

  // Gentle low-frequency velvety micro-normal (strictly NO high-frequency sparkles!)
  float velvetStrength = mix(0.003, 0.036, dryAmt) + smoothstep(0.70, 0.95, cookRaw) * 0.045;
  velvetStrength *= (1.0 - domeMask * 0.90);
  float vEps = 0.024;
  float v0 = fbm3(pUv * 5.0);
  float vx = fbm3((pUv + vec2(vEps, 0.0)) * 5.0);
  float vz = fbm3((pUv + vec2(0.0, vEps)) * 5.0);
  vec3 velvetPerturb = vec3((v0 - vx) * 4.0, 0.0, (vz - v0) * 4.0) * velvetStrength;

  nLocal = normalize(nLocal + ripplePerturb + velvetPerturb);

  // Transform local normal to world space (handles 3D flipping seamlessly)
  vec3 N = normalize(vBasisX * nLocal.x + vBasisY * nLocal.y + vBasisZ * nLocal.z);
  vec3 V = normalize(cameraPosition - vWorldPos);

  // 3. Seared face reaches cleanly to the shoulder; ONLY the thin rounded side wall (~2-3% radius top-down) is pale egg-cream sponge!
  float rimFeather = (cloudMed - 0.5) * 0.014;
  float outerEdgeZone = 1.0 - smoothstep(0.055, 0.145, hSmooth);
  float sideSlopeMask = mix(1.0, smoothstep(0.24, 0.54, flatness + rimFeather * 0.35), outerEdgeZone);
  float rimMask = smoothstep(0.016, 0.042, hSmooth + rimFeather * 0.6) * sideSlopeMask;
  float effCook = cookRaw * rimMask;

  // Smooth large cloud-like mottling + sparse subtle 1-2mm pale bubble-print spots
  float searMask = smoothstep(0.08, 0.28, effCook);
  float cloudMottle = (cloudLarge - 0.5) * 0.235 + (cloudMed - 0.5) * 0.075 + (softVelvet - 0.5) * 0.018;
  float paleSpots = searMask > 0.005
    ? searPaleSpots(vUv, uSeed) * searMask * (1.0 - smoothstep(0.76, 0.94, effCook) * 0.78)
    : 0.0;
  float cookJitter = cloudMottle * searMask - paleSpots * 0.095;

  // Subtle warm lightening right near the rounded shoulder (no artificial bullseye contrast)
  float edgeLighten = (1.0 - smoothstep(0.06, 0.24, hSmooth)) * 0.042 * searMask;
  vec3 albedo = browningColor(effCook - edgeLighten, dryAmt, cookJitter);

  // Plump warm egg-cream sponge side wall (clearly visible from 33 deg plate view, crisp 2-3% pale rim from top-down!)
  float sideWall = 1.0 - rimMask;
  if (sideWall > 0.01) {
    float spongePore = fbm3(vec2(vUv * 54.0 + uSeed * 0.19));
    float airBubbles = smoothstep(0.62, 0.82, vnoise(vec2(vUv * 85.0 + uSeed * 0.37)));
    vec3 sideCream = srgbToLin(vec3(0.965, 0.822, 0.505)) * (0.93 + 0.11 * spongePore - 0.10 * airBubbles);
    // Keep burnt pancakes slightly toasted on side, normal pancakes warm egg-sponge cream
    float charSide = smoothstep(0.78, 0.96, cookRaw);
    vec3 sideFinal = mix(sideCream, srgbToLin(vec3(0.32, 0.21, 0.13)), charSide * 0.55);
    albedo = mix(albedo, sideFinal, sideWall * mix(0.45, 0.96, dryAmt));
  }

  // 4. Crisp popped holes (warm-shadowed cream interior, NEVER black specks or brown!) & low cream bubble domes
  if (holeMask > 0.005) {
    // Clean warm-neutral shadowed cream interior so small 1.5-3mm holes look realistic & appetizing
    vec3 holeInterior = albedo * vec3(0.60, 0.57, 0.54);
    albedo = mix(albedo, holeInterior, holeMask * 0.86);
  }
  // Very subtle creamy translucency on taut inflated domes (same uniform cream batter color)
  if (domeMask > 0.01) {
    albedo = mix(albedo, albedo * vec3(1.022, 1.018, 1.012), domeMask * 0.50);
  }

  // Soft tiny cast shadow just lower-right of unpopped small bubble domes (skip on plated/seared faces for mobile perf)
  float domeCastShadow = 0.0;
  if (uOnPlate < 0.5 && searMask < 0.6) {
    vec2 lightDirUv = normalize(vec2(dot(L1, vBasisX), -dot(L1, vBasisZ)));
    vec4 bS1 = texture2D(uTexBubble, vUv + lightDirUv * (bTexel * 2.5));
    vec4 bS2 = texture2D(uTexBubble, vUv + lightDirUv * (bTexel * 4.4));
    float dS1 = uSide > 0.0 ? bS1.r : bS1.b;
    float dS2 = uSide > 0.0 ? bS2.r : bS2.b;
    float domeTowardLight = max(dS1, dS2 * 0.74);
    domeCastShadow = clamp((domeTowardLight - domeVal) * 1.32, 0.0, 1.0) * (1.0 - holeMask);
  }

  // 4.5. Plate-mode toppings on upward-facing surface: Melted Butter stain & Amber Maple Syrup puddle!
  float butterPool = 0.0;
  float syrupPool = 0.0;
  float syrupThickness = 0.0;
  vec3 syrupMeniscusN = vec3(0.0);

  if (uOnPlate > 0.5 && N.y > 0.15) {
    vec2 lxz = vLocalPos.xz;
    float topFaceMask = smoothstep(0.18, 0.55, N.y) * smoothstep(0.03, 0.12, h);

    // Accumulate up to 3 organic melted butter stains (transparent golden melted butter soaking into crust!)
    for (int bi = 0; bi < 3; bi++) {
      vec4 bp = bi == 0 ? uButter0 : (bi == 1 ? uButter1 : uButter2);
      if (bp.w > 0.005 && bp.z > 0.005) {
        vec2 bd = lxz - bp.xy;
        float bWarp = (fbm3(lxz * 9.5 + vec2(float(bi) * 4.1, uSeed * 0.07)) - 0.5) * 0.095
                    + (fbm3(lxz * 19.0 + vec2(1.7, float(bi) * 3.3)) - 0.5) * 0.030;
        float dist = length(bd) + bWarp;
        float m = (1.0 - smoothstep(bp.z * 0.16, bp.z * 1.10, dist)) * bp.w;
        butterPool = max(butterPool, m);
      }
    }
    butterPool *= topFaceMask;

    if (butterPool > 0.005) {
      // Softly feathered transparent melted yellow butter stain soaking organically into warm brown crust:
      float innerFillet = smoothstep(0.32, 0.96, butterPool);
      float outerSoak = smoothstep(0.02, 0.72, butterPool);
      // Warm oil-soaked golden sheen that lets the browned crust show right through
      vec3 oilSoaked = albedo * mix(vec3(1.0), vec3(0.98, 0.80, 0.36), outerSoak * 0.65);
      vec3 clearYellow = srgbToLin(vec3(0.96, 0.81, 0.25));
      albedo = mix(oilSoaked, mix(oilSoaked * vec3(1.10, 1.02, 0.65), clearYellow, 0.34), innerFillet * 0.74);
    }

    // Amber maple syrup puddle (#a45816 clear amber -> #d49238 golden honey edges)
    if (uSyrupAmt > 0.005 && uSyrupR > 0.01) {
      vec2 sd = lxz - uSyrupCenter;
      float sAng = atan(sd.y, sd.x);
      // Organic wavy puddle lobes reaching outward toward side drip channels
      float lobe = sin(sAng * 5.0 + uSeed * 0.2) * 0.036 + cos(sAng * 3.0 - uSeed * 0.1) * 0.030;
      float sWarp1 = (fbm3(lxz * 5.6 + vec2(2.3, uSeed * 0.11)) - 0.5) * 0.095;
      float sDist = length(sd) + sWarp1 - lobe;
      float edgeSoft = 0.022;
      syrupPool = (1.0 - smoothstep(uSyrupR - edgeSoft, uSyrupR + edgeSoft * 0.25, sDist)) * smoothstep(0.0, 0.08, uSyrupAmt);
      syrupPool *= topFaceMask;

      if (syrupPool > 0.004) {
        // Thick amber liquid thickness peaks inside the pool and forms a rounded glossy meniscus at the edge
        float innerDepth = clamp((uSyrupR - sDist) / max(0.06, uSyrupR * 0.55), 0.0, 1.0);
        syrupThickness = syrupPool * (0.36 + 0.64 * sqrt(innerDepth)) * (0.55 + 0.45 * uSyrupAmt);

        // Rich translucent maple amber glazing & deepening the browned crust (Beer-Lambert absorption, NEVER lighter outline!)
        vec3 amberDeep = srgbToLin(vec3(0.46, 0.20, 0.032));
        vec3 amberEdge = srgbToLin(vec3(0.66, 0.35, 0.080));
        vec3 syrupTint = mix(amberEdge, amberDeep, smoothstep(0.15, 0.85, syrupThickness));
        vec3 absorbed = albedo * mix(vec3(1.0), vec3(0.54, 0.28, 0.080), syrupThickness * 0.78);
        float butterProtect = smoothstep(0.28, 0.85, butterPool);
        float syrupBlend = (0.32 + 0.26 * syrupThickness) * (1.0 - butterProtect * 0.65);
        albedo = mix(albedo, mix(absorbed, syrupTint, syrupBlend), syrupPool * (1.0 - butterProtect * 0.40));

        // Raised liquid meniscus normal right at puddle perimeter so it catches crisp specular rim glints
        float menBand = smoothstep(uSyrupR - 0.055, uSyrupR - 0.012, sDist) * (1.0 - smoothstep(uSyrupR - 0.012, uSyrupR + 0.012, sDist));
        vec2 outDir = length(sd) > 0.001 ? normalize(sd) : vec2(1.0, 0.0);
        syrupMeniscusN = vec3(outDir.x, 0.0, outDir.y) * menBand * 0.32 * syrupPool;
        // Liquid smooths out fine cake texture underneath
        N = normalize(mix(N, normalize(vec3(0.0, 1.0, 0.0) + syrupMeniscusN), syrupPool * 0.68));
      }
    }
  }

  // 5. Photographic Kitchen Lighting
  float wrap = mix(0.16, 0.04, smoothstep(0.65, 0.95, effCook));
  // Soft airy sponge bounce on pale cream vertical side wall (eliminates dark equator crease!)
  wrap = mix(wrap, 0.44, sideWall * uOnPlate);
  float NdotL1 = max(0.0, dot(N, L1));
  float wrap1  = clamp((dot(N, L1) + wrap) / (1.0 + wrap), 0.0, 1.0);
  float wrap2  = clamp((dot(N, L2) + wrap * 0.7) / (1.0 + wrap * 0.7), 0.0, 1.0);
  float wrap3  = max(0.0, dot(N, L3));

  vec3 hemiLow = mix(vec3(0.055, 0.052, 0.050), vec3(0.24, 0.215, 0.185), sideWall * uOnPlate);
  vec3 hemiAmb = mix(hemiLow, vec3(0.21, 0.20, 0.19), N.y * 0.5 + 0.5);

  float craterAO = 1.0 - holeMask * 0.34;
  float domeAO   = 1.0 - domeCastShadow * 0.24;
  float panContactAO = mix(1.0, mix(0.64, 1.0, smoothstep(0.0, 0.030, vWorldPos.y)), (1.0 - uIsAirborne) * (1.0 - uOnPlate));
  // Soft contact shadow tucked under the lower belly of stacked pancakes so crevices look natural & grounded (never grey-dirty)
  float stackCreviceAO = mix(1.0, mix(0.58, 1.0, smoothstep(-0.55, 0.08, N.y)), uOnPlate);
  float ao = craterAO * domeAO * panContactAO * stackCreviceAO;

  vec3 diffuse = albedo * (C1 * wrap1 + C2 * wrap2 + C3 * wrap3 + hemiAmb) * ao;

  // Subtle warm creamy subsurface scatter in wet batter
  float sss = pow(clamp(1.0 - NdotL1, 0.0, 1.0), 2.2) * wetVal * (1.0 - effCook) * 0.05;
  diffuse += srgbToLin(vec3(0.95, 0.78, 0.42)) * sss * wrap1;

  // Subtle deep internal amber glow in maple syrup (restrained so it stays rich translucent amber, never milky)
  if (syrupPool > 0.01) {
    diffuse += srgbToLin(vec3(0.65, 0.30, 0.05)) * syrupPool * (0.025 + 0.045 * NdotL1);
  }

  // 6. Microfacet Specular + Soft Rectangular Window Reflection on Wet Batter & Gentle Semi-Gloss on Seared Crust
  float roughWet   = 0.13;
  float roughDry   = 0.95;
  float roughSear  = 0.50 + (cloudMed - 0.5) * 0.05; // Warm velvety subtle semi-gloss on freshly seared crust
  float roughChar  = 0.96;

  float wetMask = smoothstep(0.16, 0.78, wetVal);
  float rough = mix(roughDry, roughWet, wetMask);
  // Subtle pinpoint sheen on small unpopped domes (avoid overly broad white blobs!)
  rough = mix(rough, 0.14, domeMask * (1.0 - searMask));
  rough = mix(rough, roughSear, searMask * (1.0 - wetMask * 0.85));
  rough = mix(rough, roughChar, smoothstep(0.76, 0.94, effCook));
  // Melted butter & maple syrup transform the top into gleaming liquid glass!
  rough = mix(rough, 0.075, butterPool);
  rough = mix(rough, 0.032, syrupPool);
  rough = clamp(rough, 0.030, 0.97);

  float F0 = mix(0.010, 0.056, wetMask);
  F0 = mix(F0, 0.048, domeMask * (1.0 - searMask));
  F0 = mix(F0, 0.030, searMask * (1.0 - wetMask));
  F0 = mix(F0, 0.008, smoothstep(0.78, 0.94, effCook));
  F0 = mix(F0, 0.088, butterPool);
  F0 = mix(F0, 0.105, syrupPool);

  vec3 H1 = normalize(L1 + V);
  vec3 H2 = normalize(L2 + V);
  float NdotV = max(0.001, dot(N, V));

  float specGain1 = mix(0.17, 0.48, max(wetMask * (1.0 - searMask), max(butterPool, syrupPool)));
  // Attenuate broad GGX on small bubble domes so only the tiny pinpoint domeGlint gleams!
  specGain1 *= (1.0 - domeMask * 0.58);
  float spec1 = ggxDist(max(0.0, dot(N, H1)), rough) * schlickFresnel(max(0.0, dot(H1, V)), F0) * NdotL1 * specGain1;
  float spec2 = ggxDist(max(0.0, dot(N, H2)), rough) * schlickFresnel(max(0.0, dot(H2, V)), F0) * max(0.0, dot(N, L2)) * mix(0.11, 0.28, max(butterPool, syrupPool));

  // Tiny crisp pinpoint white specular dot on upper-left of small unpopped cream bubble domes
  float domeGlint = ggxDist(max(0.0, dot(N, H1)), 0.046) * 0.046 * domeMask * (1.0 - searMask) * NdotL1;

  // Soft blurred rectangular window reflection positioned cleanly across wet batter, butter & syrup
  vec3 R = reflect(-V, N);
  vec3 winDir = uOnPlate > 0.5 ? normalize(vec3(-0.32, 0.78, -0.54)) : normalize(vec3(-0.16, 0.93, -0.32));
  vec3 winRight = normalize(cross(vec3(0.0, 0.0, 1.0), winDir));
  vec3 winUp = normalize(cross(winDir, winRight));
  float rDotW = dot(R, winDir);
  float winReflection = 0.0;
  if (rDotW > 0.2) {
    vec2 winCoord = vec2(dot(R, winRight), dot(R, winUp)) / max(0.3, rDotW);
    mat2 winRot = mat2(0.95, -0.31, 0.31, 0.95);
    vec2 wc = winRot * winCoord;
    vec2 boxD = abs(wc) - vec2(0.18, 0.23);
    float sdf = length(max(boxD, vec2(0.0))) + min(max(boxD.x, boxD.y), 0.0);
    float blurW = mix(0.045, 0.28, rough);
    float rect = 1.0 - smoothstep(-0.04, blurW, sdf);
    float sashV = 1.0 - 0.13 * (1.0 - smoothstep(0.0, 0.055, abs(wc.x)));
    float sashH = 1.0 - 0.11 * (1.0 - smoothstep(0.0, 0.055, abs(wc.y + 0.01)));
    winReflection = rect * sashV * sashH;
  }

  // Keep ambient sky reflection dark & rich on plate (zero milky washout!) while keeping window glint crisp & bright
  float liquidGain = max(butterPool * 0.95, syrupPool * 1.15);
  float wetEnvGain = max(wetMask * (1.0 - searMask) * (1.0 - domeMask * 0.85), liquidGain);
  float envSky = smoothstep(-0.1, 0.85, R.y);
  vec3 envBase = uOnPlate > 0.5
    ? mix(vec3(0.02, 0.015, 0.012), vec3(0.07, 0.065, 0.060), envSky)
    : mix(vec3(0.04, 0.04, 0.045), vec3(0.24, 0.245, 0.265), envSky);
  float winGain = uOnPlate > 0.5 ? (0.03 + 0.36 * wetEnvGain) : (0.06 + 1.22 * wetEnvGain);
  vec3 envCol = envBase + vec3(1.88, 1.82, 1.66) * winReflection * winGain * (1.0 - domeMask * 0.88);
  float envWeight = schlickFresnel(NdotV, F0) * pow(clamp(1.0 - rough, 0.0, 1.0), 1.45) * mix(0.20, 1.48, wetEnvGain) * ao;

  // Suppress specular inside popped holes
  float specMask = 1.0 - holeMask * 0.92;
  vec3 spec = ((C1 * spec1 + C2 * spec2 + vec3(1.0, 0.99, 0.97) * domeGlint) * ao + envCol * envWeight) * specMask;

  // Directional upper-left bevel highlight for plump 3D thickness readability
  float bevelZone = (1.0 - smoothstep(0.36, 0.92, flatness)) * smoothstep(0.02, 0.14, hSmooth);
  float bevelLit = pow(max(0.0, dot(N, L1)), 1.5);
  spec += C1 * bevelZone * bevelLit * mix(0.06, 0.16, wetMask) * (1.0 - smoothstep(0.75, 0.95, effCook));

  // Silky-smooth antialiased outer edge (fwidth-adapted on 5-tap hSmooth)
  float edgeFw = max(0.008, fwidth(hSmooth) * 1.35);
  float edgeAlpha = uOnPlate > 0.5 ? 1.0 : smoothstep(0.015, 0.015 + edgeFw + 0.014, hSmooth);
  vec3 color = diffuse + spec;

  gl_FragColor = vec4(color, edgeAlpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// ============================================================
// 2. SEASONED IRON FRYING PAN SHADER
// ============================================================
export const PAN_VERT = /* glsl */ `
varying vec3 vWorldPos;
varying vec3 vLocalPos;
varying vec3 vWorldNormal;

void main() {
  vLocalPos = position;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const PAN_FRAG = /* glsl */ `
precision highp float;

uniform float uTemp;
uniform float uHeatLevel;
uniform float uTime;
uniform vec4 uShadow0;
uniform vec4 uShadow1;
uniform vec4 uShadow2;
uniform vec4 uShadow3;

varying vec3 vWorldPos;
varying vec3 vLocalPos;
varying vec3 vWorldNormal;

${GLSL_NOISE}

float evalShadow(vec2 p, vec4 s) {
  if (s.z <= 0.001) return 1.0;
  float lift = clamp(s.w, 0.0, 1.5);
  float airT = smoothstep(0.015, 0.16, lift);

  // 1. Grounded contact shadow: delicate soft darkening only ~3-6px (0.020..0.036 world units) outside rim!
  float dCenter = length(p - s.xy);
  float contactAO = mix(0.46, 1.0, smoothstep(s.z - 0.006, s.z + 0.028, dCenter));

  // Very subtle grounded directional touch toward bottom-right (+1.5-2px shift, fades out by ~5-6px)
  vec2 groundShift = vec2(0.010, 0.008);
  float dGroundCast = length(p - (s.xy + groundShift));
  float groundCast = mix(0.76, 1.0, smoothstep(s.z - 0.005, s.z + 0.026, dGroundCast));
  float groundedShadow = contactAO * groundCast;

  // 2. Airborne drop shadow (separate soft displaced shadow when flipping or lifted off pan)
  vec2 airShift = vec2(0.035, 0.028) + vec2(0.22, 0.18) * lift;
  float dAirCast = length(p - (s.xy + airShift));
  float airBlur = 0.060 + lift * 0.22;
  float airRad = s.z * (1.0 - lift * 0.12);
  float airStrength = mix(0.58, 0.28, clamp(lift / 0.85, 0.0, 1.0));
  float airCast = mix(1.0 - airStrength, 1.0, smoothstep(airRad - airBlur * 0.35, airRad + airBlur, dAirCast));

  return mix(groundedShadow, airCast, airT);
}

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(cameraPosition - vWorldPos);

  float r = length(vLocalPos.xz);
  float ang = atan(vLocalPos.z, vLocalPos.x);

  // Ultra-fine concentric spun-iron machining marks, band-limited via fwidth(r) to eliminate moire!
  float dr = fwidth(r);
  float f1 = 220.0;
  float f2 = 440.0;
  float aa1 = exp(-0.5 * pow(f1 * dr * 0.90, 2.0));
  float aa2 = exp(-0.5 * pow(f2 * dr * 0.90, 2.0));
  float hairline = (sin(r * f1) * 0.65 * aa1 + sin(r * f2) * 0.35 * aa2)
                 * smoothstep(0.02, 0.12, r) * (1.0 - smoothstep(0.95, 1.12, r));

  // Clean dark iron pan floor (#2b2b2d) — NO big blotchy dark clouds!
  vec2 radialDir = r > 0.001 ? vLocalPos.xz / r : vec2(1.0, 0.0);
  vec3 nPerturb = vec3(radialDir.x, 0.0, radialDir.y) * hairline * 0.014;
  N = normalize(N + nPerturb);

  // Dark seasoned iron gray calibrated to render cleanly around #2b2b2d
  vec3 floorIron = srgbToLin(vec3(0.175, 0.178, 0.188));
  vec3 rimIron   = srgbToLin(vec3(0.242, 0.246, 0.258));

  float isRim = smoothstep(1.02, 1.15, r) * smoothstep(0.12, 0.23, vLocalPos.y);
  // Subtle uniform iron grain + faint machining groove tonal glint (< 4% variation, no dark blotches)
  float microTex = fbm3(vLocalPos.xz * 22.0);
  vec3 albedo = mix(floorIron, rimIron, isRim * 0.60);
  albedo *= (0.97 + 0.05 * microTex + hairline * 0.022);

  // Very subtle even oil sheen across the cooking interior (smooth radial falloff, NO blotches)
  float oilFilm = (1.0 - smoothstep(0.58, 0.98, r)) * smoothstep(0.08, 0.0, vLocalPos.y);

  vec3 L1 = normalize(vec3(-0.56, 0.70, -0.44));
  vec3 C1 = vec3(1.10, 1.04, 0.96);
  vec3 L2 = normalize(vec3(0.66, 0.48, 0.58));
  vec3 C2 = vec3(0.26, 0.32, 0.42);
  vec3 L3 = normalize(vec3(-0.20, 0.85, 0.48));
  vec3 C3 = vec3(0.20, 0.20, 0.22);

  float NdotL1 = max(0.0, dot(N, L1));
  float NdotL2 = max(0.0, dot(N, L2));
  float NdotL3 = max(0.0, dot(N, L3));

  float shadow = 1.0;
  if (vLocalPos.y < 0.14 && r < 1.05) {
    shadow *= evalShadow(vLocalPos.xz, uShadow0);
    shadow *= evalShadow(vLocalPos.xz, uShadow1);
    shadow *= evalShadow(vLocalPos.xz, uShadow2);
    shadow *= evalShadow(vLocalPos.xz, uShadow3);
  }

  float cornerAO = 1.0 - 0.30 * exp(-pow((r - 0.99) / 0.075, 2.0)) * smoothstep(0.12, 0.0, vLocalPos.y);

  // Soft oil sheen roughness on flat cooking floor + crisp metallic lip
  float rough = mix(0.44, 0.31, oilFilm);
  rough = mix(rough, 0.26, isRim);
  rough += hairline * 0.018;
  rough = clamp(rough, 0.22, 0.56);

  float F0 = mix(0.058, 0.095, isRim) + oilFilm * 0.018;

  vec3 H1 = normalize(L1 + V);
  vec3 H2 = normalize(L2 + V);
  vec3 H3 = normalize(L3 + V);

  float spec1 = ggxDist(max(0.0, dot(N, H1)), rough) * schlickFresnel(max(0.0, dot(H1, V)), F0) * NdotL1 * 0.48;
  float spec2 = ggxDist(max(0.0, dot(N, H2)), rough) * schlickFresnel(max(0.0, dot(H2, V)), F0) * NdotL2 * 0.32;
  float spec3 = ggxDist(max(0.0, dot(N, H3)), rough * 1.15) * schlickFresnel(max(0.0, dot(H3, V)), F0) * NdotL3 * 0.24;

  // Soft broad oil sheen across pan bottom from overhead light (gentle warm satin glow)
  float oilSheen = ggxDist(max(0.0, dot(N, H1)), 0.34) * 0.032 * oilFilm * NdotL1;

  // Crisp realistic highlight band along pan's flared inner wall & lip
  float rimBand = pow(max(0.0, dot(N, H1)), 22.0) * smoothstep(0.95, 1.14, r) * 0.22;

  vec3 amb = mix(vec3(0.045, 0.046, 0.052), vec3(0.145, 0.148, 0.158), N.y * 0.5 + 0.5);
  vec3 diff = albedo * (C1 * NdotL1 + C2 * NdotL2 + C3 * NdotL3 + amb) * cornerAO * shadow;
  vec3 spec = (C1 * (spec1 + oilSheen + rimBand) + C2 * spec2 + C3 * spec3) * shadow;

  // Very subtle blue gas reflection ONLY on the outermost exterior underside of the pan
  if (uHeatLevel > 1.5 && r > 1.14) {
    float flick = 0.88 + 0.12 * sin(uTime * 19.0 + ang * 7.0);
    float outerMask = smoothstep(1.14, 1.19, r) * (1.0 - smoothstep(0.02, 0.15, vLocalPos.y));
    float flamePow = smoothstep(1.5, 3.0, uHeatLevel) * 0.09 * flick;
    diff += vec3(0.08, 0.32, 0.95) * outerMask * flamePow;
  }

  gl_FragColor = vec4(diff + spec, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// ============================================================
// 3. WOODEN HANDLE SHADER
// ============================================================
export const WOOD_VERT = /* glsl */ `
varying vec3 vLocalPos;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;

void main() {
  vLocalPos = position;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const WOOD_FRAG = /* glsl */ `
precision highp float;

varying vec3 vLocalPos;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;

${GLSL_NOISE}

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(cameraPosition - vWorldPos);

  // Fine natural dark-walnut wood grain running straight lengthwise along the handle (local Y axis)
  float ang = atan(vLocalPos.z, vLocalPos.x);
  float warp = fbm3(vec2(vLocalPos.y * 1.2, ang * 2.5)) * 0.65;
  float grainBands = fbm3(vec2(vLocalPos.y * 1.4, (vLocalPos.x * 16.0 + vLocalPos.z * 16.0) + warp));
  float fineFibers = vnoise(vec2(vLocalPos.y * 5.0, ang * 28.0 + warp * 2.0));

  vec3 midWood  = srgbToLin(vec3(0.35, 0.205, 0.112));
  vec3 darkWood = srgbToLin(vec3(0.17, 0.096, 0.052));
  vec3 albedo = mix(darkWood, midWood, smoothstep(0.25, 0.78, grainBands));
  albedo *= (0.88 + 0.22 * fineFibers);

  vec3 L1 = normalize(vec3(-0.56, 0.70, -0.44));
  vec3 L2 = normalize(vec3(0.66, 0.48, 0.58));
  float NdotL1 = max(0.0, dot(N, L1));
  float NdotL2 = max(0.0, dot(N, L2));

  vec3 H1 = normalize(L1 + V);
  float spec = ggxDist(max(0.0, dot(N, H1)), 0.36) * schlickFresnel(max(0.0, dot(H1, V)), 0.045) * NdotL1 * 0.36;

  vec3 col = albedo * (vec3(1.12, 1.02, 0.90) * NdotL1 + vec3(0.22, 0.26, 0.34) * NdotL2 + vec3(0.10, 0.088, 0.078))
           + vec3(1.0, 0.94, 0.86) * spec;

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// ============================================================
// 4. STOVETOP SHADER (Brushed dark stainless / matte enamel)
// ============================================================
export const STOVETOP_VERT = /* glsl */ `
varying vec3 vWorldPos;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const STOVETOP_FRAG = /* glsl */ `
precision highp float;

uniform float uHeatLevel;
uniform float uTime;

varying vec3 vWorldPos;

${GLSL_NOISE}

void main() {
  vec2 p = vWorldPos.xz;
  float r = length(p);

  float brush = vnoise(vec2(p.x * 6.0, p.y * 140.0)) * 0.55
              + vnoise(vec2(p.x * 14.0, p.y * 280.0)) * 0.45;
  float patina = fbm3(p * 2.2);

  vec3 baseCol = srgbToLin(vec3(0.245, 0.252, 0.265));
  baseCol *= (0.90 + 0.14 * brush) * (0.92 + 0.14 * patina);

  float burnerWell = smoothstep(0.68, 1.15, r);
  float panShadow  = smoothstep(0.95, 1.52, r);
  baseCol *= mix(0.26, 1.0, burnerWell) * mix(0.55, 1.0, panShadow);

  float vignette = exp(-r * r * 0.12);
  vec3 lightCol = vec3(0.95, 0.88, 0.78) * (0.42 + 0.58 * vignette);
  float windowGloss = smoothstep(0.4, 2.2, p.x) * (1.0 - smoothstep(1.2, 2.8, abs(p.y))) * 0.08;

  vec3 col = baseCol * lightCol + vec3(0.18, 0.24, 0.34) * windowGloss;

  // Subtle restrained blue flame glow on stovetop beneath trivet
  if (uHeatLevel > 0.1) {
    float flick = 0.88 + 0.12 * sin(uTime * 17.3 + atan(p.y, p.x) * 6.0);
    float ringGlow = exp(-pow((r - 1.14) / 0.36, 2.0));
    float flameAmt = smoothstep(0.0, 3.0, uHeatLevel);
    col += vec3(0.06, 0.24, 0.82) * ringGlow * flameAmt * 0.26 * flick;
  }

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// ============================================================
// 5. BLUE GAS FLAME SHADER
// ============================================================
export const FLAME_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vLocalPos;
void main() {
  vUv = uv;
  vLocalPos = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const FLAME_FRAG = /* glsl */ `
precision highp float;

uniform float uTime;
uniform float uHeatLevel;

varying vec2 vUv;
varying vec3 vLocalPos;

${GLSL_NOISE}

void main() {
  if (uHeatLevel < 0.05) discard;

  vec2 p = vLocalPos.xz;
  float r = length(p);
  float ang = atan(p.y, p.x);

  float power = clamp(uHeatLevel / 3.0, 0.0, 1.0);
  float innerR = 1.04;
  float outerR = mix(1.13, 1.38, power);

  float jetAngle = ang * 26.0;
  float jetWave = pow(max(0.0, cos(jetAngle + sin(uTime * 11.0 + ang * 5.0) * 0.28)), 1.7);

  float n1 = fbm3(vec2(ang * 4.5, r * 7.0 - uTime * 7.5));
  float n2 = vnoise(vec2(ang * 14.0, r * 12.0 - uTime * 13.0));
  float flicker = 0.72 + 0.45 * n1 + 0.18 * n2;

  float tipR = mix(innerR + 0.04, outerR, (0.52 + 0.48 * jetWave) * flicker);
  float radialMask = smoothstep(innerR - 0.04, innerR + 0.04, r)
                   * (1.0 - smoothstep(tipR - 0.10, tipR, r));

  float intensity = radialMask * (0.42 + 0.58 * jetWave) * smoothstep(0.0, 0.22, power);
  if (intensity < 0.01) discard;

  float coreT = 1.0 - clamp((r - innerR) / max(0.04, tipR - innerR), 0.0, 1.0);
  vec3 colOuter = vec3(0.06, 0.28, 1.15);
  vec3 colMid   = vec3(0.14, 0.58, 1.45);
  vec3 colCore  = vec3(0.55, 0.92, 1.65);

  vec3 col = mix(colOuter, colMid, smoothstep(0.15, 0.55, coreT));
  col = mix(col, colCore, smoothstep(0.58, 0.92, coreT));

  // Occasional warm orange tips on High heat
  float orangeTip = smoothstep(0.68, 1.0, power) * (1.0 - coreT) * smoothstep(0.60, 0.86, n2);
  col = mix(col, vec3(1.55, 0.62, 0.14), orangeTip * 0.78);

  float alpha = intensity * mix(0.40, 0.90, power);
  gl_FragColor = vec4(col * alpha, alpha);
}
`;

// ============================================================
// 6. STEAM & BURNT SMOKE SHADER
// ============================================================
export const STEAM_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const STEAM_FRAG = /* glsl */ `
precision highp float;

uniform float uTime;
uniform float uIntensity;
uniform float uSmokeMix;
uniform float uSeed;

varying vec2 vUv;

${GLSL_NOISE}

void main() {
  if (uIntensity < 0.005) discard;

  vec2 centered = vUv * 2.0 - 1.0;
  float dist = length(centered);
  float radial = smoothstep(1.0, 0.12, dist);

  vec2 drift = vec2(sin(uTime * 0.35 + uSeed) * 0.25, -uTime * 0.28);
  float w1 = fbm4(vUv * 3.0 + drift + vec2(uSeed, uSeed * 0.7));
  float w2 = fbm3(vUv * 6.2 + drift * 1.45 - vec2(w1 * 0.8, 0.0));

  float wisp = smoothstep(0.34, 0.82, w1 * 0.6 + w2 * 0.4) * radial;

  float alpha = wisp * uIntensity;
  if (alpha < 0.003) discard;

  vec3 steamCol = vec3(0.92, 0.91, 0.89);
  vec3 smokeCol = vec3(0.46, 0.48, 0.52);
  vec3 col = mix(steamCol, smokeCol, uSmokeMix);

  gl_FragColor = vec4(col, alpha);
}
`;

// ============================================================
// 7. SUBTLE HEAT SHIMMER SHADER
// ============================================================
export const SHIMMER_FRAG = /* glsl */ `
precision highp float;

uniform float uTime;
uniform float uHeat;

varying vec2 vUv;

${GLSL_NOISE}

void main() {
  if (uHeat < 0.05) discard;
  vec2 c = vUv * 2.0 - 1.0;
  float mask = smoothstep(1.0, 0.25, length(c));
  float wave = sin(vUv.y * 28.0 - uTime * 5.2 + fbm3(vUv * 5.0 + vec2(0.0, -uTime * 1.1)) * 6.0);
  float shimmer = smoothstep(0.4, 0.95, wave * 0.5 + 0.5) * mask * uHeat * 0.025;
  gl_FragColor = vec4(vec3(0.95, 0.90, 0.82), shimmer);
}
`;

// ============================================================
// 8. WARM OAK-WALNUT WOODEN TABLE SHADER (やわらかい木目、#6b4428前後)
// ============================================================
export const TABLE_WOOD_VERT = /* glsl */ `
varying vec3 vWorldPos;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const TABLE_WOOD_FRAG = /* glsl */ `
precision highp float;

uniform float uPlateRadius;
uniform float uShowFork;
uniform float uStackHeight;

varying vec3 vWorldPos;

${GLSL_NOISE}

void main() {
  vec2 p = vWorldPos.xz;
  vec3 V = normalize(cameraPosition - vWorldPos);
  float r = length(p);

  // Distance blur/attenuation so distant table softens smoothly like shallow-DOF cafe photo
  float distSoft = smoothstep(2.6, 11.5, r);
  float detailFade = 1.0 - distSoft * 0.85;

  // Wide warm oak-walnut planks (~2.05 units wide -> 2-3 subtle plank joints across the table)
  float plankW = 2.05;
  float plankCoord = (p.y + 7.2) / plankW;
  float plankIdx = floor(plankCoord);
  float plankFrac = fract(plankCoord);
  float plankSeed = hash12(vec2(plankIdx * 7.3, 19.1));

  // Delicate subtle plank seam (blurred gently with distance, never harsh black cuts)
  float seamW = mix(0.009, 0.024, distSoft);
  float seamEdge = smoothstep(0.0, seamW, plankFrac) * smoothstep(0.0, seamW, 1.0 - plankFrac);
  float seamShade = mix(1.0, mix(0.76, 1.0, seamEdge), detailFade);
  // Subtle micro-bevel glint on one edge of each plank
  float seamBevel = (1.0 - smoothstep(0.008, 0.028, plankFrac)) * smoothstep(0.003, 0.010, plankFrac) * detailFade;

  // Soft, low-contrast organic wood grain running gently along X (NO harsh zebra sin stripes!)
  vec2 gp = vec2(p.x * 0.36 + plankSeed * 13.7, p.y * 1.65 + plankSeed * 5.9);
  float warp = (fbm3(gp * vec2(0.55, 0.95)) - 0.5) * 1.15;
  float grainBroad = fbm4(vec2(gp.x * 0.55, gp.y * 2.1 + warp));
  float grainFine  = fbm3(vec2(p.x * 1.15 + plankSeed * 7.0, p.y * 10.5 + warp * 1.35));
  float microPores = vnoise(vec2(p.x * 9.0, p.y * 68.0));

  // Warm oak-to-walnut midpoint calibrated right around #6b4428 with gentle, natural tonal variation
  vec3 woodDark = srgbToLin(vec3(0.365, 0.224, 0.130)); // soft warm walnut
  vec3 woodMid  = srgbToLin(vec3(0.435, 0.278, 0.165)); // #6f472a warm oak-walnut
  vec3 woodLite = srgbToLin(vec3(0.495, 0.326, 0.198)); // soft honey-oak highlight

  float grainMix = mix(0.5, grainBroad * 0.62 + grainFine * 0.38, detailFade);
  vec3 albedo = mix(woodDark, woodMid, smoothstep(0.24, 0.72, grainMix));
  albedo = mix(albedo, woodLite, smoothstep(0.58, 0.88, grainFine) * 0.36 * detailFade);
  albedo *= mix(1.0, 0.96 + 0.08 * microPores, detailFade);
  albedo *= mix(0.95, 1.05, plankSeed); // Gentle per-plank tone shift
  albedo *= seamShade;
  albedo *= (1.0 + seamBevel * 0.06);

  // Very subtle satin grain normal
  float grainGrad = (vnoise(vec2(p.x * 7.0, p.y * 55.0 + 0.12)) - microPores) * 0.032 * detailFade;
  vec3 N = normalize(vec3(0.0, 1.0, grainGrad));

  vec3 L1 = normalize(vec3(-0.46, 0.78, -0.42));
  vec3 C1 = vec3(1.12, 1.03, 0.90);
  vec3 L2 = normalize(vec3(0.62, 0.52, 0.58));
  vec3 C2 = vec3(0.24, 0.28, 0.35);

  float NdotL1 = max(0.0, dot(N, L1));
  float NdotL2 = max(0.0, dot(N, L2));

  // Soft plate contact AO + directional cast shadow onto wooden table
  float plateContact = mix(0.24, 1.0, smoothstep(uPlateRadius * 0.74, uPlateRadius * 1.12, r));
  vec2 castCenter = vec2(0.18 + uStackHeight * 0.09, 0.14 + uStackHeight * 0.07);
  float castDist = length(p - castCenter);
  float castShadow = mix(0.52, 1.0, smoothstep(uPlateRadius * 0.78, uPlateRadius * 1.32 + uStackHeight * 0.14, castDist));
  float shadow = plateContact * mix(1.0, castShadow, 0.72);

  // Fork soft contact shadow when fork is present
  if (uShowFork > 0.5) {
    vec2 fp = p - vec2(uPlateRadius + 0.24, 0.10);
    float fDist = length(vec2(fp.x * 3.8, fp.y * 0.72));
    float fShad = mix(0.54, 1.0, smoothstep(0.12, 0.48, fDist));
    shadow *= fShad;
  }

  // Warm overhead cafe lamp pool + soft satin ceiling light reflection across tabletop
  float lampPool = exp(-r * r * 0.045);
  float rough = mix(0.30, 0.42, microPores * detailFade);
  float F0 = 0.044;
  vec3 H1 = normalize(L1 + V);
  vec3 H2 = normalize(L2 + V);
  float NdotV = max(0.001, dot(N, V));

  float spec1 = ggxDist(max(0.0, dot(N, H1)), rough) * schlickFresnel(max(0.0, dot(H1, V)), F0) * NdotL1 * 0.34;
  float spec2 = ggxDist(max(0.0, dot(N, H2)), rough) * schlickFresnel(max(0.0, dot(H2, V)), F0) * NdotL2 * 0.18;

  // Soft broad overhead ceiling pendant reflection sheen on the varnished wood
  vec3 R = reflect(-V, N);
  vec3 ceilLampDir = normalize(vec3(-0.18, 0.88, -0.44));
  float lampRefl = pow(max(0.0, dot(R, ceilLampDir)), 7.0);
  float lampGlaze = pow(max(0.0, dot(R, ceilLampDir)), 24.0);
  vec3 ceilSheen = vec3(1.05, 0.90, 0.70) * (lampRefl * 0.12 + lampGlaze * 0.14) * schlickFresnel(NdotV, 0.06) * (1.0 - distSoft * 0.55);

  vec3 amb = vec3(0.095, 0.082, 0.072);
  vec3 col = albedo * ((C1 * NdotL1 + C2 * NdotL2) * (0.34 + 0.66 * lampPool) + amb) * shadow
           + (C1 * spec1 + C2 * spec2 + ceilSheen) * (0.36 + 0.64 * lampPool) * shadow;

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>

  // Seamless post-tonemap fade directly into exact scene background sRGB (#120d0a) -> ZERO cut line in tower!
  float radialFade = smoothstep(5.0, 15.5, r);
  float backFade = smoothstep(-2.0, -9.8, p.y);
  float horizonFade = clamp(max(radialFade, backFade * 0.96), 0.0, 1.0);
  float hf = horizonFade * horizonFade * (3.0 - 2.0 * horizonFade);
  vec3 bgSrgb = vec3(0.0706, 0.0510, 0.0392); // Exact #120d0a
  gl_FragColor.rgb = mix(gl_FragColor.rgb, bgSrgb, hf);
}
`;

// ============================================================
// 9. WHITE CERAMIC PLATE SHADER (白い陶器・ふちに細い線一本)
// ============================================================
export const PLATE_VERT = /* glsl */ `
varying vec3 vLocalPos;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
void main() {
  vLocalPos = position;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const PLATE_FRAG = /* glsl */ `
precision highp float;

uniform float uStackRadius;
uniform float uSyrupPool;   // 0..1 translucent amber syrup pool on plate floor
uniform vec2 uStackOffset;
uniform float uRimLineR;

varying vec3 vLocalPos;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;

${GLSL_NOISE}

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float r = length(vLocalPos.xz);

  // Subtle kiln-glazed ivory porcelain variation
  float glaze = fbm3(vLocalPos.xz * 5.2);
  vec3 ceramic = srgbToLin(vec3(0.955, 0.942, 0.916)) * (0.985 + 0.024 * glaze);

  // Single refined thin painted rim line (ふちに細い線一本), fwidth-antialiased
  float rimR = uRimLineR > 0.1 ? uRimLineR : 0.815;
  float lineDist = abs(r - rimR);
  float fw = max(0.003, fwidth(r) * 1.15);
  float topMask = smoothstep(0.15, 0.55, N.y);
  float rimLine = (1.0 - smoothstep(0.0065 - fw * 0.3, 0.0095 + fw, lineDist)) * topMask;
  vec3 lineColor = srgbToLin(vec3(0.24, 0.29, 0.36));
  vec3 albedo = mix(ceramic, lineColor, rimLine * 0.88);

  // Contact AO & cast shadow from hotcake stack onto plate well (only when stack is present!)
  vec2 sp = vLocalPos.xz - uStackOffset;
  float shadow = 1.0;
  if (uStackRadius > 0.05) {
    float dStack = length(sp);
    float stackAO = mix(0.36, 1.0, smoothstep(uStackRadius * 0.86, uStackRadius + 0.13, dStack));
    vec2 castDir = vec2(0.065, 0.052);
    float dCast = length(sp - castDir);
    float stackCast = mix(0.68, 1.0, smoothstep(uStackRadius * 0.82, uStackRadius + 0.17, dCast));
    shadow = mix(1.0, stackAO * mix(1.0, stackCast, 0.58), topMask);
  }
  float underAO = mix(0.58, 1.0, smoothstep(-0.3, 0.35, N.y));

  // Translucent glowing amber maple syrup pool on white ceramic plate (Beer-Lambert transmission!)
  float plateSyrup = 0.0;
  float syrupDepth = 0.0;
  vec3 syrupN = N;
  if (uSyrupPool > 0.01 && r < rimR - 0.06 && N.y > 0.5) {
    float sAng = atan(sp.y, sp.x);
    float lobes = sin(sAng * 4.0 + 0.8) * 0.028 + cos(sAng * 3.0 - 1.2) * 0.024;
    float sWarp = (fbm3(sp * 6.5 + vec2(3.1, 1.7)) - 0.5) * 0.095;
    float poolR = uStackRadius + 0.02 + uSyrupPool * 0.175;
    float dPool = length(sp) + sWarp - lobes;
    plateSyrup = (1.0 - smoothstep(poolR - 0.014, poolR + 0.005, dPool)) * smoothstep(0.0, 0.22, uSyrupPool);

    if (plateSyrup > 0.004) {
      // Smooth thickness profile: thin golden rim -> gently deeper warm amber toward the stack
      float distFromEdge = clamp((poolR - dPool) / max(0.04, poolR * 0.42), 0.0, 1.0);
      syrupDepth = plateSyrup * (0.25 + 0.75 * pow(distFromEdge, 0.72));

      // Raised glossy liquid meniscus normal around puddle rim for crisp light-catching rim glint
      float meniscusBand = smoothstep(poolR - 0.042, poolR - 0.009, dPool)
                         * (1.0 - smoothstep(poolR - 0.009, poolR + 0.006, dPool));
      vec2 outDir = length(sp) > 0.001 ? normalize(sp) : vec2(1.0, 0.0);
      syrupN = normalize(N + vec3(outDir.x, 0.0, outDir.y) * meniscusBand * 0.42 * plateSyrup);
    }
  }

  vec3 L1 = normalize(vec3(-0.52, 0.74, -0.42));
  vec3 C1 = vec3(1.12, 1.06, 0.98);
  vec3 L2 = normalize(vec3(0.66, 0.48, 0.58));
  vec3 C2 = vec3(0.28, 0.32, 0.40);

  float NdotL1 = max(0.0, dot(syrupN, L1));
  float NdotL2 = max(0.0, dot(syrupN, L2));

  vec3 amb = mix(vec3(0.10, 0.095, 0.092), vec3(0.26, 0.255, 0.25), N.y * 0.5 + 0.5);
  vec3 litPorcelain = albedo * (C1 * max(0.0, dot(N, L1)) + C2 * max(0.0, dot(N, L2)) + amb) * underAO;

  // Apply optical amber absorption over the bright white porcelain so white plate shines through!
  // Outer bright zone renders right around #c98a3a (golden amber), inner deeper zone rich clear chestnut amber
  vec3 colDiff = litPorcelain * shadow;
  if (plateSyrup > 0.004) {
    // Soften shadow slightly inside transparent syrup where light scatters laterally through the liquid
    float syrupShadow = mix(shadow, 0.62 + 0.38 * shadow, 0.52);
    vec3 transThin = srgbToLin(vec3(0.84, 0.59, 0.25)); // Luminous #d69640 -> ~#c98a3a under lighting
    vec3 transDeep = srgbToLin(vec3(0.66, 0.35, 0.085)); // Rich clear maple amber, NEVER murky black-brown
    vec3 transmittance = mix(transThin, transDeep, smoothstep(0.18, 0.92, syrupDepth));
    // Internal golden scattering bounce from white ceramic beneath
    vec3 syrupLit = litPorcelain * transmittance * syrupShadow
                  + srgbToLin(vec3(0.88, 0.54, 0.14)) * (0.045 + 0.055 * (1.0 - syrupDepth)) * syrupShadow;
    colDiff = mix(colDiff, syrupLit, plateSyrup);
  }

  // Glossy porcelain glaze + mirror-bright liquid syrup specular & window reflection
  float rough = mix(0.14, 0.026, plateSyrup);
  float F0 = mix(0.055, 0.135, plateSyrup);
  vec3 H1 = normalize(L1 + V);
  vec3 H2 = normalize(L2 + V);
  float NdotV = max(0.001, dot(syrupN, V));

  float specGain = mix(0.34, 0.78, plateSyrup);
  float spec1 = ggxDist(max(0.0, dot(syrupN, H1)), rough) * schlickFresnel(max(0.0, dot(H1, V)), F0) * NdotL1 * specGain;
  float spec2 = ggxDist(max(0.0, dot(syrupN, H2)), rough) * schlickFresnel(max(0.0, dot(H2, V)), F0) * NdotL2 * mix(0.18, 0.36, plateSyrup);

  // Crisp soft-window reflection gleaming across the glossy maple syrup pool!
  vec3 R = reflect(-V, syrupN);
  vec3 winDir = normalize(vec3(-0.30, 0.80, -0.52));
  vec3 winRight = normalize(cross(vec3(0.0, 0.0, 1.0), winDir));
  vec3 winUp = normalize(cross(winDir, winRight));
  float rDotW = dot(R, winDir);
  float winRefl = 0.0;
  if (rDotW > 0.2) {
    vec2 winCoord = vec2(dot(R, winRight), dot(R, winUp)) / max(0.3, rDotW);
    vec2 boxD = abs(winCoord) - vec2(0.24, 0.30);
    float sdf = length(max(boxD, vec2(0.0))) + min(max(boxD.x, boxD.y), 0.0);
    winRefl = 1.0 - smoothstep(-0.04, mix(0.04, 0.22, rough), sdf);
  }

  float envSky = smoothstep(-0.1, 0.85, R.y);
  vec3 plateEnvSky = mix(vec3(0.05, 0.048, 0.045), vec3(0.32, 0.34, 0.38), envSky);
  vec3 syrupEnvSky = mix(vec3(0.03, 0.02, 0.012), vec3(0.11, 0.095, 0.082), envSky);
  vec3 envCol = mix(plateEnvSky, syrupEnvSky, plateSyrup)
              + vec3(1.65, 1.58, 1.44) * winRefl * mix(0.18, 0.52, plateSyrup);
  float envWeight = schlickFresnel(NdotV, F0) * pow(1.0 - rough, 1.5) * mix(0.55, 1.05, plateSyrup);

  float specShadow = mix(shadow, 0.72 + 0.28 * shadow, plateSyrup);
  vec3 col = colDiff + (C1 * spec1 + C2 * spec2 + envCol * envWeight) * specShadow;

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// ============================================================
// 10. MELTING BUTTER PAT SHADER (上が溶けてツヤ・角が丸く・柔らかい溶けかけ感)
// ============================================================
export const BUTTER_VERT = /* glsl */ `
uniform float uMelt;
varying vec3 vLocalPos;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying float vMeltSkirt;

void main() {
  vec3 p = position;
  float ang = atan(p.z, p.x);
  float wobble = 1.0 + 0.065 * sin(ang * 3.0 + 0.7) + 0.045 * cos(ang * 2.0 - 0.5);

  // Normalize position within bounding box (~0.24 x 0.115 x 0.24)
  vec3 nBox = vec3(p.x / 0.12, p.y / 0.0575, p.z / 0.12);
  float rHoriz = length(nBox.xz);

  // As butter melts, corners round smoothly into a soft pillowy cushion & top shoulders slump gently
  float cornerRound = smoothstep(0.55, 1.35, length(nBox));
  float m = clamp(uMelt, 0.0, 1.0);

  // Soft pillowy rounding of top edges & warm melting slump
  float topMask = smoothstep(-0.15, 0.85, nBox.y);
  float shoulderDroop = smoothstep(0.42, 1.22, rHoriz) * topMask;
  p.y -= shoulderDroop * 0.028 * (0.45 + 0.55 * m);
  // Subtle asymmetric melt sag on one corner (like real butter sliding gently on a hotcake)
  p.y -= smoothstep(0.2, 1.0, nBox.x * 0.6 + nBox.z * 0.5) * topMask * 0.010 * m;
  // Soft inward rounding of top shoulders
  p.xz *= 1.0 - shoulderDroop * (0.12 + 0.16 * m);

  // Warm melted skirt flaring smoothly outward at the base so butter visibly melts into the hotcake!
  float bottomMask = smoothstep(0.20, -0.95, nBox.y);
  float skirt = pow(bottomMask, 1.55) * (0.18 + 0.62 * m);
  p.xz *= 1.0 + skirt * wobble;
  // Slightly flatten lower rim into the pancake surface
  p.y -= bottomMask * 0.010 * m;

  // Overall organic softness
  vec3 sphereDir = normalize(nBox + vec3(0.0001));
  vec3 softP = vec3(sphereDir.x * 0.128, sphereDir.y * 0.052, sphereDir.z * 0.128);
  p = mix(p, softP, cornerRound * (0.18 + m * 0.42));

  vLocalPos = p;
  vMeltSkirt = clamp(bottomMask * 0.85 + shoulderDroop * 0.62, 0.0, 1.0);

  vec3 softN = normalize(mix(normal, normalize(vec3(nBox.x, nBox.y * 1.55, nBox.z)), 0.36 + 0.44 * m));
  // Flare bottom skirt normal smoothly upward so it gleams like a liquid melted butter fillet
  softN = normalize(mix(softN, vec3(0.0, 1.0, 0.0), bottomMask * (0.25 + m * 0.52)));

  vec4 wp = modelMatrix * vec4(p, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * softN);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const BUTTER_FRAG = /* glsl */ `
precision highp float;

uniform float uMelt;

varying vec3 vLocalPos;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying float vMeltSkirt;

${GLSL_NOISE}

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float m = clamp(uMelt, 0.0, 1.0);

  vec3 L1 = normalize(vec3(-0.52, 0.74, -0.42));
  vec3 C1 = vec3(1.14, 1.06, 0.94);
  vec3 L2 = normalize(vec3(0.66, 0.48, 0.58));
  vec3 C2 = vec3(0.24, 0.29, 0.38);

  // Subtle organic buttery surface micro-unevenness (soft knife-cut & warm melt ripples)
  float micro = fbm3(vLocalPos.xz * 26.0 + vLocalPos.y * 18.0);
  float ripple = fbm3(vLocalPos.xz * 42.0 + vec2(3.7, 1.2));
  vec3 nPerturb = vec3((micro - 0.5) * 0.06, 0.0, (ripple - 0.5) * 0.06) * (1.0 - m * 0.45);
  N = normalize(N + nPerturb);

  // Pale creamy butter core -> warm translucent golden-yellow along melted top shoulders & base skirt
  vec3 solidButter  = srgbToLin(vec3(0.992, 0.902, 0.545));
  vec3 meltedGold   = srgbToLin(vec3(0.978, 0.812, 0.275));
  vec3 edgeWarmth   = srgbToLin(vec3(0.990, 0.780, 0.180));

  float topGlossMask = smoothstep(0.35, 0.92, N.y);
  float meltZone = clamp(m * 0.55 + vMeltSkirt * (0.25 + 0.55 * m) + topGlossMask * m * 0.35, 0.0, 1.0);
  vec3 albedo = mix(solidButter, meltedGold, meltZone * 0.68) * (0.97 + 0.05 * micro);

  // Strong creamy waxy subsurface scattering (eliminates hard plastic look!)
  float wrap = 0.46;
  float NdotL1 = max(0.0, dot(N, L1));
  float wrap1 = clamp((dot(N, L1) + wrap) / (1.0 + wrap), 0.0, 1.0);
  float wrap2 = clamp((dot(N, L2) + wrap * 0.8) / (1.0 + wrap * 0.8), 0.0, 1.0);
  float NdotV = max(0.001, dot(N, V));

  // Creamy warm translucent scattering at grazing angles & melted bottom edges
  float backLight = pow(clamp(1.0 - NdotV, 0.0, 1.0), 2.1);
  vec3 sssGlow = edgeWarmth * (backLight * (0.22 + 0.24 * m) + vMeltSkirt * m * 0.16);

  // Wet melted oil sheen on top & rounded shoulders!
  float wetSheen = clamp(0.28 + 0.72 * m + topGlossMask * 0.25, 0.0, 1.0);
  float rough = mix(0.24, 0.058, wetSheen);
  float F0 = mix(0.048, 0.095, wetSheen);

  vec3 H1 = normalize(L1 + V);
  vec3 H2 = normalize(L2 + V);
  float spec1 = ggxDist(max(0.0, dot(N, H1)), rough) * schlickFresnel(max(0.0, dot(H1, V)), F0) * (0.25 + 0.75 * NdotL1) * 0.58;
  float spec2 = ggxDist(max(0.0, dot(N, H2)), rough * 1.15) * schlickFresnel(max(0.0, dot(H2, V)), F0) * max(0.0, dot(N, L2)) * 0.26;

  // Soft window reflection across the glossy melting top of the butter pat
  vec3 R = reflect(-V, N);
  vec3 winDir = normalize(vec3(-0.30, 0.80, -0.52));
  vec3 winRight = normalize(cross(vec3(0.0, 0.0, 1.0), winDir));
  vec3 winUp = normalize(cross(winDir, winRight));
  float rDotW = dot(R, winDir);
  float winRefl = 0.0;
  if (rDotW > 0.15) {
    vec2 winCoord = vec2(dot(R, winRight), dot(R, winUp)) / max(0.3, rDotW);
    vec2 boxD = abs(winCoord) - vec2(0.22, 0.26);
    float sdf = length(max(boxD, vec2(0.0))) + min(max(boxD.x, boxD.y), 0.0);
    winRefl = 1.0 - smoothstep(-0.04, mix(0.05, 0.24, rough), sdf);
  }
  vec3 envSpec = vec3(1.55, 1.48, 1.32) * winRefl * schlickFresnel(NdotV, F0) * wetSheen * 1.15;

  vec3 amb = mix(vec3(0.18, 0.15, 0.09), vec3(0.30, 0.28, 0.23), N.y * 0.5 + 0.5);
  vec3 col = albedo * (C1 * wrap1 + C2 * wrap2 + amb)
           + sssGlow
           + C1 * spec1 + C2 * spec2 + envSpec;

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// ============================================================
// 11. MAPLE SYRUP STREAM & TAPERED SIDE DRIPS SHADER (半透明の琥珀色・強いツヤ)
// ============================================================
export const SYRUP_VERT = /* glsl */ `
uniform float uTime;
uniform float uIsStream;

varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec2 vUv;

void main() {
  vUv = uv;
  vec3 p = position;
  // Subtle viscous flowing shimmer along falling syrup stream
  if (uIsStream > 0.5) {
    float ripple = sin(p.y * 14.0 + uTime * 11.0) * 0.09 + sin(p.y * 23.0 + uTime * 17.0) * 0.04;
    p.xz *= (1.0 + ripple);
  }
  vec4 wp = modelMatrix * vec4(p, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const SYRUP_FRAG = /* glsl */ `
precision highp float;

uniform float uOpacity;
uniform float uIsStream;

varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec2 vUv;

${GLSL_NOISE}

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float NdotV = max(0.001, dot(N, V));

  vec3 L1 = normalize(vec3(-0.52, 0.74, -0.42));
  vec3 C1 = vec3(1.28, 1.18, 1.05);
  vec3 L2 = normalize(vec3(0.66, 0.48, 0.58));
  vec3 C2 = vec3(0.34, 0.40, 0.50);

  // Rich luminous translucent maple amber (#984e10 body -> #e09c3a glowing golden-honey edges)
  vec3 amberCore  = srgbToLin(vec3(0.52, 0.22, 0.036));
  vec3 amberMid   = srgbToLin(vec3(0.76, 0.41, 0.095));
  vec3 amberLight = srgbToLin(vec3(0.92, 0.62, 0.200));

  // Teardrop optical caustic glow at the plump bottom droplet (vUv.y near 0.84..1.0)
  float tipBulb = (1.0 - uIsStream) * smoothstep(0.82, 0.96, vUv.y);
  // Thin neck along middle-lower rivulet transmits brighter golden honey light
  float thinNeck = (1.0 - uIsStream) * smoothstep(0.18, 0.72, vUv.y) * (1.0 - smoothstep(0.84, 0.94, vUv.y));

  float edgeGlow = pow(1.0 - NdotV, 1.65);
  vec3 bodyCol = mix(amberCore, amberMid, 0.34 + 0.44 * thinNeck + 0.26 * edgeGlow);
  bodyCol = mix(bodyCol, amberLight, clamp(edgeGlow * 0.58 + tipBulb * 0.55 * (1.0 - NdotV * 0.5), 0.0, 0.85));

  // Razor-sharp wet liquid specular (narrow crisp highlight, NEVER blown-out solid white stripe!)
  float rough = 0.042;
  float F0 = 0.095;
  vec3 H1 = normalize(L1 + V);
  vec3 H2 = normalize(L2 + V);
  float NdotL1 = max(0.0, dot(N, L1));

  float spec1 = ggxDist(max(0.0, dot(N, H1)), rough) * schlickFresnel(max(0.0, dot(H1, V)), F0) * (0.35 + 0.65 * NdotL1) * 0.52;
  float spec2 = ggxDist(max(0.0, dot(N, H2)), rough * 1.2) * schlickFresnel(max(0.0, dot(H2, V)), F0) * 0.22;

  // Narrow crisp overhead specular glint along curved liquid ridge (restrained so amber color stays rich!)
  vec3 R = reflect(-V, N);
  float narrowGlint = pow(max(0.0, dot(R, normalize(vec3(-0.35, 0.80, -0.48)))), 22.0);
  vec3 envRefl = vec3(1.55, 1.42, 1.20) * narrowGlint * (0.28 + 0.72 * schlickFresnel(NdotV, 0.08)) * 0.85;

  vec3 specTotal = C1 * spec1 + C2 * spec2 + envRefl;
  vec3 col = bodyCol * (0.58 + 0.72 * NdotL1 + 0.26 * max(0.0, dot(N, L2)))
           + amberLight * tipBulb * 0.20
           + specTotal;

  // Smoothly feather the very top root (vUv.y < 0.10) into the top puddle so it flows out organically!
  float topFeather = uIsStream > 0.5 ? 1.0 : smoothstep(0.0, 0.11, vUv.y);
  // Semi-transparent amber body with glossy highlight & plump hanging drop
  float specBoost = clamp((spec1 * 0.5 + narrowGlint * 0.35), 0.0, 0.24);
  float baseAlpha = uOpacity * (0.64 + 0.22 * (1.0 - NdotV) + 0.16 * tipBulb + specBoost);
  float alpha = clamp(baseAlpha * topFeather, 0.0, 0.92);

  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// ============================================================
// 11.5. FLOURY STEAM LANDING PUFF SHADER (裏返し着地時のふわっとした粉っぽい湯気)
// ============================================================
export const LAND_PUFF_FRAG = /* glsl */ `
precision highp float;

uniform float uProgress; // 0 -> 1
uniform float uSeed;

varying vec2 vUv;

${GLSL_NOISE}

void main() {
  if (uProgress <= 0.001 || uProgress >= 0.999) discard;
  vec2 c = vUv * 2.0 - 1.0;
  float r = length(c);
  float ang = atan(c.y, c.x);

  float n = fbm3(vec2(cos(ang) * 2.2 + uSeed, sin(ang) * 2.2 + uProgress * 1.6));
  float ringR = mix(0.28, 0.86, pow(uProgress, 0.62)) + (n - 0.5) * 0.14;
  float bandW = mix(0.18, 0.32, uProgress);
  float ring = exp(-pow((r - ringR) / bandW, 2.0));
  float softCore = smoothstep(0.95, 0.25, r) * (1.0 - uProgress) * 0.35;

  float env = sin(min(1.0, uProgress * 2.6) * 1.5708) * pow(1.0 - uProgress, 1.45);
  float wisp = (ring * 0.85 + softCore) * (0.55 + 0.55 * fbm3(vUv * 4.5 + vec2(uSeed, -uProgress * 1.4)));
  float alpha = wisp * env * 0.38;
  if (alpha < 0.004) discard;

  // Soft warm floury-cream steam color
  vec3 col = vec3(0.95, 0.92, 0.85);
  gl_FragColor = vec4(col, alpha);
}
`;

// ============================================================
// 12. MIDNIGHT KITCHEN CEILING SHADER (50枚タワーで見える天井)
// ============================================================
export const CEILING_VERT = /* glsl */ `
varying vec3 vWorldPos;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const CEILING_FRAG = /* glsl */ `
precision highp float;

varying vec3 vWorldPos;

${GLSL_NOISE}

void main() {
  vec2 p = vWorldPos.xz;
  float r = length(p);
  float plaster = fbm3(p * 1.4);
  vec3 base = srgbToLin(vec3(0.24, 0.215, 0.192)) * (0.90 + 0.18 * plaster);
  // Warm glow radiating softly from the pendant lamp at the center of the ceiling
  float lampGlow = exp(-r * r * 0.025);
  vec3 col = base * (0.42 + 1.15 * lampGlow) + vec3(0.45, 0.30, 0.14) * exp(-r * r * 0.09);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// ============================================================
// 13. POLISHED / BRUSHED STAINLESS STEEL SHADER (おたま・ステンレス用)
// ============================================================
export const STAINLESS_VERT = /* glsl */ `
varying vec3 vLocalPos;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
void main() {
  vLocalPos = position;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const STAINLESS_FRAG = /* glsl */ `
precision highp float;

varying vec3 vLocalPos;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;

${GLSL_NOISE}

void main() {
  vec3 N = normalize(vWorldNormal);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(cameraPosition - vWorldPos);
  float NdotV = max(0.001, dot(N, V));
  vec3 R = reflect(-V, N);

  // Subtle brushed metal micro-grain
  float brush = vnoise(vec2(vLocalPos.x * 70.0 + vLocalPos.z * 70.0, vLocalPos.y * 20.0));
  vec3 steelTint = srgbToLin(vec3(0.82, 0.835, 0.86)) * (0.93 + 0.14 * brush);

  // Authentic brushed/polished kitchen stainless reflections with realistic metallic dark-light contrast!
  // Uses directional reflection bands (dark ceiling/walls + crisp bright light strips) so curved steel & handle look truly metallic
  float reflAng = atan(R.z, R.x);
  float bandWave = sin(reflAng * 2.0 + R.y * 4.2) * 0.5 + 0.5;
  float darkRoom = smoothstep(-0.2, 0.55, R.y);
  vec3 envDark   = vec3(0.09, 0.095, 0.105);
  vec3 envMid    = vec3(0.32, 0.33, 0.345);
  vec3 envLight  = vec3(0.76, 0.74, 0.70);
  vec3 env = mix(envDark, envMid, darkRoom);
  env = mix(env, envLight, smoothstep(0.32, 0.86, bandWave) * (0.35 + 0.55 * darkRoom));

  // Crisp studio/kitchen highlight reflections (warm overhead lamp + soft cool window strip)
  vec3 L1 = normalize(vec3(-0.56, 0.70, -0.44));
  vec3 L2 = normalize(vec3(0.66, 0.48, 0.58));
  float lampStrip = pow(max(0.0, dot(R, normalize(vec3(-0.42, 0.80, -0.42)))), 18.0);
  float rimStrip  = pow(max(0.0, dot(R, normalize(vec3(0.45, 0.72, 0.52)))), 12.0);
  env += vec3(1.55, 1.48, 1.32) * lampStrip + vec3(0.45, 0.52, 0.62) * rimStrip;

  vec3 H1 = normalize(L1 + V);
  vec3 H2 = normalize(L2 + V);
  float spec1 = ggxDist(max(0.0, dot(N, H1)), 0.15) * 0.58 * max(0.0, dot(N, L1));
  float spec2 = ggxDist(max(0.0, dot(N, H2)), 0.22) * 0.24 * max(0.0, dot(N, L2));

  float fres = schlickFresnel(NdotV, 0.62);
  vec3 col = steelTint * env * (0.45 + 0.55 * fres)
           + vec3(1.08, 1.04, 0.96) * spec1
           + vec3(0.68, 0.75, 0.86) * spec2;

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// ============================================================
// 14. GLOSSY CREAM BATTER STREAM & LADLE FILL SHADER (おたまの生地・細い流れ)
// ============================================================
export const BATTER_STREAM_VERT = /* glsl */ `
uniform float uTime;
uniform float uIsStream;
varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;

void main() {
  vUv = uv;
  vec3 p = position;
  if (uIsStream > 0.5) {
    // Gentle viscous ribbon sway along the mid-section of the falling cream stream
    float mid = sin(clamp(uv.y, 0.0, 1.0) * 3.14159265);
    float swayX = sin(uv.y * 5.2 - uTime * 6.8) * 0.0085 * mid;
    float swayZ = cos(uv.y * 4.4 - uTime * 5.6) * 0.0065 * mid;
    p.x += swayX;
    p.z += swayZ;
  }
  vec4 wp = modelMatrix * vec4(p, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const BATTER_STREAM_FRAG = /* glsl */ `
precision highp float;

uniform float uTime;
uniform float uOpacity;
varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;

${GLSL_NOISE}

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float NdotV = max(0.001, dot(N, V));

  vec3 L1 = normalize(vec3(-0.56, 0.70, -0.44));
  vec3 C1 = vec3(1.08, 1.01, 0.92);
  vec3 L2 = normalize(vec3(0.66, 0.48, 0.58));
  vec3 C2 = vec3(0.24, 0.28, 0.36);

  // Match exact warm egg-batter cream (#ecd398 under ACES) with generous creamy wrap lighting (NEVER grey-white!)
  vec3 cream = srgbToLin(vec3(0.992, 0.796, 0.425));
  float wrap = 0.52;
  float w1 = clamp((dot(N, L1) + wrap) / (1.0 + wrap), 0.0, 1.0);
  float w2 = clamp((dot(N, L2) + wrap) / (1.0 + wrap), 0.0, 1.0);
  vec3 amb = vec3(0.28, 0.26, 0.23);

  vec3 diffuse = cream * (C1 * w1 + C2 * w2 + amb);

  // Wet glossy clearcoat highlight running along the viscous cream ribbon
  vec3 H1 = normalize(L1 + V);
  float NdotL1 = max(0.0, dot(N, L1));
  float spec1 = ggxDist(max(0.0, dot(N, H1)), 0.11) * schlickFresnel(max(0.0, dot(H1, V)), 0.065) * (0.35 + 0.65 * NdotL1) * 0.68;

  vec3 R = reflect(-V, N);
  float envGlint = pow(max(0.0, dot(R, normalize(vec3(-0.24, 0.90, -0.36)))), 14.0) * 0.55;
  vec3 spec = vec3(1.06, 1.03, 0.97) * (spec1 + envGlint * schlickFresnel(NdotV, 0.06));

  gl_FragColor = vec4(diffuse + spec, uOpacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;
