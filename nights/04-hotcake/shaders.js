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
  // Plump 8-10mm cushion: smooth rounded outer shoulder + gentle central dome (zero silhouette jag)
  float edgeT = clamp((h - 0.015) / 0.17, 0.0, 1.0);
  float roundProf = sqrt(max(0.0, 1.0 - (1.0 - edgeT) * (1.0 - edgeT)));
  float domeCenter = smoothstep(0.15, 1.05, h);
  return (0.028 + 0.048 * clamp(h, 0.0, 1.45) + 0.016 * domeCenter) * uPuff * roundProf;
}

void main() {
  vUv = uv;
  vec4 m = texture2D(uTexMain, uv);
  vec4 b = texture2D(uTexBubble, uv);

  float h = m.r * 1.45;
  float halfT = profileHalfThick(h);

  float domeVal   = uSide > 0.0 ? b.r : b.b;
  float craterVal = uSide > 0.0 ? b.g : b.a;
  float interiorMask = smoothstep(0.04, 0.14, h);
  float bubLift = (domeVal * 0.016 - craterVal * 0.012) * interiorMask;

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

varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vLocalPos;
varying vec3 vBasisX;
varying vec3 vBasisY;
varying vec3 vBasisZ;

${GLSL_NOISE}

float profileHalfThick(float h) {
  float edgeT = clamp((h - 0.015) / 0.17, 0.0, 1.0);
  float roundProf = sqrt(max(0.0, 1.0 - (1.0 - edgeT) * (1.0 - edgeT)));
  float domeCenter = smoothstep(0.15, 1.05, h);
  return (0.028 + 0.048 * clamp(h, 0.0, 1.45) + 0.016 * domeCenter) * uPuff * roundProf;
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

// Photographic hotcake Maillard-to-charcoal color ramp (calm brownish kitsune-iro, restrained saturation)
vec3 browningColor(float cook, float dryAmt, float variation) {
  // Raw wet egg-milk batter -> renders right near #ecd398 warm egg cream
  vec3 cRaw     = srgbToLin(vec3(0.992, 0.798, 0.392));
  // Dried matte batter & thin pale side wall -> subtly paler, drier powdery matte cream
  vec3 cDry     = srgbToLin(vec3(0.955, 0.805, 0.485));
  // Barely toasted pale biscuit tan
  vec3 cLight   = srgbToLin(vec3(0.848, 0.675, 0.422));
  // Outer ideal kitsune-iro -> renders right near #c48a4c (calm warm tan, NOT orange)
  vec3 cGold1   = srgbToLin(vec3(0.768, 0.558, 0.322));
  // Center ideal kitsune-iro -> renders right near #a8652a (calm brownish toasted kitsune-iro, low saturation)
  vec3 cKitsune = srgbToLin(vec3(0.602, 0.370, 0.180));
  // Deep toasted umber brown
  vec3 cDeep    = srgbToLin(vec3(0.405, 0.228, 0.112));
  // Heavy scorch dark umber
  vec3 cScorch  = srgbToLin(vec3(0.195, 0.105, 0.056));
  // Burnt matte charcoal
  vec3 cChar    = srgbToLin(vec3(0.068, 0.052, 0.044));

  vec3 baseUncooked = mix(cRaw, cDry, dryAmt);
  float c = clamp(cook + variation, 0.0, 1.0);

  vec3 col = baseUncooked;
  col = mix(col, cLight,   smoothstep(0.04, 0.18, c));
  col = mix(col, cGold1,   smoothstep(0.16, 0.37, c));
  col = mix(col, cKitsune, smoothstep(0.35, 0.59, c));
  col = mix(col, cDeep,    smoothstep(0.57, 0.76, c));
  col = mix(col, cScorch,  smoothstep(0.74, 0.89, c));
  col = mix(col, cChar,    smoothstep(0.87, 0.97, c));
  return col;
}

void main() {
  vec4 mainC = texture2D(uTexMain, vUv);
  float h = mainC.r * 1.45;
  if (h < 0.017) discard;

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

  // 1. Heightmap (160x160) + high-res 512x512 bubble dome & crisp crater normals
  float texel = 1.0 / 160.0;
  float bTexel = 1.0 / 512.0;
  float worldStep = (uGridSpan / 160.0) * 2.0;
  float bWorldStep = (uGridSpan / 512.0) * 2.0;

  float hL = texture2D(uTexMain, vUv - vec2(texel, 0.0)).r * 1.45;
  float hR = texture2D(uTexMain, vUv + vec2(texel, 0.0)).r * 1.45;
  float hD = texture2D(uTexMain, vUv - vec2(0.0, texel)).r * 1.45;
  float hU = texture2D(uTexMain, vUv + vec2(0.0, texel)).r * 1.45;

  float yL = profileHalfThick(hL);
  float yR = profileHalfThick(hR);
  float yD = profileHalfThick(hD);
  float yU = profileHalfThick(hU);

  // Smooth wider height gradient for subtle central dome readability
  float wStep = texel * 3.0;
  float hWL = texture2D(uTexMain, vUv - vec2(wStep, 0.0)).r * 1.45;
  float hWR = texture2D(uTexMain, vUv + vec2(wStep, 0.0)).r * 1.45;
  float hWD = texture2D(uTexMain, vUv - vec2(0.0, wStep)).r * 1.45;
  float hWU = texture2D(uTexMain, vUv + vec2(0.0, wStep)).r * 1.45;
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

  // Raised circular lip right around each popped hole via wider neighborhood blur
  float lipTap = bTexel * 2.6;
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
  float holeMask = smoothstep(0.20, 0.48, craterVal);
  float lipRing  = clamp((cBlur - craterVal) * 2.6, 0.0, 1.0) * (1.0 - holeMask);

  // Subtle lip normal (ring pushes outward from hole center)
  float lipDx = ( (uSide > 0.0 ? cN1.g : cN1.a) - (uSide > 0.0 ? cN2.g : cN2.a) );
  float lipDz = ( (uSide > 0.0 ? cN3.g : cN3.a) - (uSide > 0.0 ? cN4.g : cN4.a) );

  float interiorMask = smoothstep(0.04, 0.14, h);
  float domeScale   = 0.028 * interiorMask;
  float craterScale = 0.019 * interiorMask;

  float dYdX = (yR - yL) / worldStep + macroDx * 0.85
             + ((dR - dL) * domeScale - (cR - cL) * craterScale) / bWorldStep
             + lipDx * lipRing * 0.48;
  float dYdZ = (yU - yD) / worldStep + macroDz * 0.85
             + ((dU - dD) * domeScale - (cU - cD) * craterScale) / bWorldStep
             + lipDz * lipRing * 0.48;

  vec3 nLocal = normalize(vec3(-dYdX, uSide, dYdZ));
  float flatness = clamp(abs(nLocal.y), 0.0, 1.0);

  // 2. Smooth large-scale cloud mottling (NO high-frequency sparkly noise!)
  vec2 pUv = vUv * 8.0 + vec2(uSeed * 0.017, uSeed * 0.031);
  float cloudLarge = fbm4(pUv * 0.85);
  float cloudMed   = fbm3(pUv * 2.0);
  float softVelvet = fbm3(pUv * 6.0);

  float dryAmt = clamp(1.0 - wetVal, 0.0, 1.0);
  float domeMask = smoothstep(0.05, 0.26, domeVal);

  // Very subtle organic liquid ripples ("さざなみ") on raw wet batter
  vec2 fromCenter = vUv - vec2(0.5);
  float radDist = length(fromCenter);
  float ripPhase = radDist * 56.0 + (cloudMed - 0.5) * 6.0;
  float ripGrad = cos(ripPhase) * 0.022 * wetVal * (1.0 - smoothstep(0.06, 0.25, cookRaw)) * (1.0 - domeMask);
  vec2 radDir = radDist > 0.001 ? fromCenter / radDist : vec2(0.0);
  vec3 ripplePerturb = vec3(-radDir.x * ripGrad, 0.0, radDir.y * ripGrad);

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

  // 3. Clean thin 2-3% pale cream rounded side rim, smoothly transitioning from browning!
  float rimFeather = (cloudMed - 0.5) * 0.020;
  float rimMask = smoothstep(0.034, 0.125, h + rimFeather)
                * smoothstep(0.18, 0.56, flatness + rimFeather * 0.55);
  float effCook = cookRaw * rimMask;

  // Smooth large cloud-like mottling + sparse subtle 1-2mm pale bubble-print spots
  float searMask = smoothstep(0.08, 0.30, effCook);
  float cloudMottle = (cloudLarge - 0.5) * 0.18 + (cloudMed - 0.5) * 0.075 + (softVelvet - 0.5) * 0.018;
  float paleSpots = searPaleSpots(vUv, uSeed) * searMask * (1.0 - smoothstep(0.76, 0.94, effCook) * 0.78);
  float cookJitter = cloudMottle * searMask - paleSpots * 0.125;

  // Gentle lightening toward the rounded rim for smooth transition from #a8652a -> #c48a4c -> pale rim
  float edgeLighten = (1.0 - smoothstep(0.12, 0.56, h)) * 0.095 * searMask;
  vec3 albedo = browningColor(effCook - edgeLighten, dryAmt, cookJitter);

  // Subtle pale cake tone on the thin rounded vertical side wall
  float sideWall = 1.0 - rimMask;
  if (sideWall > 0.01) {
    vec3 sideTint = srgbToLin(vec3(0.915, 0.802, 0.545));
    albedo = mix(albedo, sideTint, sideWall * 0.45 * dryAmt);
  }

  // 4. Crisp popped holes (shadowed cream batter color, NEVER brown!) & gleaming cream bubble domes
  if (holeMask > 0.005) {
    // Clean neutral-cool shadowed cream interior (zero brownish/olive tint!)
    vec3 holeInterior = albedo * vec3(0.58, 0.58, 0.62);
    albedo = mix(albedo, holeInterior, holeMask * 0.85);
  }
  // Subtle creamy translucency on taut inflated domes (same cream batter color!)
  if (domeMask > 0.01) {
    albedo = mix(albedo, albedo * vec3(1.03, 1.028, 1.02), domeMask * 0.55);
  }

  // Soft cast shadow just underneath/lower-right of unpopped bubble domes (opposite upper-left light L1)
  vec2 lightDirUv = normalize(vec2(dot(L1, vBasisX), -dot(L1, vBasisZ)));
  float domeTowardLight = 0.0;
  {
    vec4 bS1 = texture2D(uTexBubble, vUv + lightDirUv * (bTexel * 3.5));
    vec4 bS2 = texture2D(uTexBubble, vUv + lightDirUv * (bTexel * 6.0));
    float dS1 = uSide > 0.0 ? bS1.r : bS1.b;
    float dS2 = uSide > 0.0 ? bS2.r : bS2.b;
    domeTowardLight = max(dS1, dS2 * 0.78);
  }
  float domeCastShadow = clamp((domeTowardLight - domeVal) * 1.65, 0.0, 1.0) * (1.0 - holeMask);

  // 5. Photographic Kitchen Lighting
  float wrap = mix(0.16, 0.04, smoothstep(0.65, 0.95, effCook));
  float NdotL1 = max(0.0, dot(N, L1));
  float wrap1  = clamp((dot(N, L1) + wrap) / (1.0 + wrap), 0.0, 1.0);
  float wrap2  = clamp((dot(N, L2) + wrap * 0.7) / (1.0 + wrap * 0.7), 0.0, 1.0);
  float wrap3  = max(0.0, dot(N, L3));

  vec3 hemiAmb = mix(vec3(0.055, 0.052, 0.050), vec3(0.20, 0.195, 0.19), N.y * 0.5 + 0.5);

  float craterAO = 1.0 - holeMask * 0.36;
  float domeAO   = 1.0 - domeCastShadow * 0.28;
  float panContactAO = mix(1.0, mix(0.42, 1.0, smoothstep(0.0, 0.044, vWorldPos.y)), 1.0 - uIsAirborne);
  float ao = craterAO * domeAO * panContactAO;

  vec3 diffuse = albedo * (C1 * wrap1 + C2 * wrap2 + C3 * wrap3 + hemiAmb) * ao;

  // Subtle warm creamy subsurface scatter in wet batter
  float sss = pow(clamp(1.0 - NdotL1, 0.0, 1.0), 2.2) * wetVal * (1.0 - effCook) * 0.05;
  diffuse += srgbToLin(vec3(0.95, 0.78, 0.42)) * sss * wrap1;

  // 6. Microfacet Specular + Soft Rectangular Window Reflection on Wet Batter
  float roughWet   = 0.13;
  float roughDry   = 0.95;
  float roughSear  = 0.56 + (cloudMed - 0.5) * 0.05; // Smooth semi-matte slight sheen on seared crust
  float roughChar  = 0.96;

  float wetMask = smoothstep(0.16, 0.78, wetVal);
  float rough = mix(roughDry, roughWet, wetMask);
  // Taut unpopped bubbles always catch crisp white specular pinpoint glints
  rough = mix(rough, 0.070, domeMask * (1.0 - searMask));
  rough = mix(rough, roughSear, searMask * (1.0 - wetMask * 0.85));
  rough = mix(rough, roughChar, smoothstep(0.76, 0.94, effCook));
  rough = clamp(rough, 0.065, 0.97);

  float F0 = mix(0.010, 0.062, wetMask);
  F0 = mix(F0, 0.072, domeMask * (1.0 - searMask));
  F0 = mix(F0, 0.030, searMask * (1.0 - wetMask));
  F0 = mix(F0, 0.008, smoothstep(0.78, 0.94, effCook));

  vec3 H1 = normalize(L1 + V);
  vec3 H2 = normalize(L2 + V);
  float NdotV = max(0.001, dot(N, V));

  float spec1 = ggxDist(max(0.0, dot(N, H1)), rough) * schlickFresnel(max(0.0, dot(H1, V)), F0) * NdotL1 * 0.25;
  float spec2 = ggxDist(max(0.0, dot(N, H2)), rough) * schlickFresnel(max(0.0, dot(H2, V)), F0) * max(0.0, dot(N, L2)) * 0.15;

  // Crisp small white specular dot on upper-left of unpopped cream bubble domes
  float domeGlint = ggxDist(max(0.0, dot(N, H1)), 0.060) * 0.062 * domeMask * (1.0 - searMask) * NdotL1;

  // Soft blurred rectangular window reflection positioned cleanly across the wet domed batter
  vec3 R = reflect(-V, N);
  vec3 winDir = normalize(vec3(-0.16, 0.93, -0.32));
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
    // Soft diffused photographic blur around the rectangular window pane
    float blurW = mix(0.115, 0.28, rough);
    float rect = 1.0 - smoothstep(-0.04, blurW, sdf);
    // Very soft, barely-there blurred window sash divider
    float sashV = 1.0 - 0.13 * (1.0 - smoothstep(0.0, 0.055, abs(wc.x)));
    float sashH = 1.0 - 0.11 * (1.0 - smoothstep(0.0, 0.055, abs(wc.y + 0.01)));
    winReflection = rect * sashV * sashH;
  }

  // Distinct wet sheen vs dry matte contrast (dry outer band has zero window reflection)
  float wetEnvGain = wetMask * (1.0 - searMask);
  float envSky = smoothstep(-0.1, 0.85, R.y);
  vec3 envCol = mix(vec3(0.04, 0.04, 0.045), vec3(0.28, 0.30, 0.34), envSky);
  envCol += vec3(1.65, 1.64, 1.58) * winReflection * (0.26 + 0.74 * wetEnvGain);
  float envWeight = schlickFresnel(NdotV, F0) * pow(clamp(1.0 - rough, 0.0, 1.0), 1.45) * mix(0.36, 1.48, wetEnvGain) * ao;

  // Suppress specular inside popped holes
  float specMask = 1.0 - holeMask * 0.90;
  vec3 spec = ((C1 * spec1 + C2 * spec2 + vec3(1.0, 0.99, 0.97) * domeGlint) * ao + envCol * envWeight) * specMask;

  // Directional upper-left bevel highlight for plump 8-10mm 3D thickness readability
  float bevelZone = (1.0 - smoothstep(0.36, 0.92, flatness)) * smoothstep(0.02, 0.14, h);
  float bevelLit = pow(max(0.0, dot(N, L1)), 1.5);
  spec += C1 * bevelZone * bevelLit * mix(0.08, 0.18, wetMask) * (1.0 - smoothstep(0.75, 0.95, effCook));

  float edgeAlpha = smoothstep(0.018, 0.056, h);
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
  float airT = smoothstep(0.01, 0.14, lift);

  // 1. Soft contact Ambient Occlusion halo (3-6mm outside pancake perimeter, ~0.035..0.072 world units)
  float dCenter = length(p - s.xy);
  float contactAO = mix(0.11, 1.0, smoothstep(s.z - 0.010, s.z + 0.074, dCenter));

  // 2. Soft directional cast shadow toward bottom-right (+X, +Z) opposite upper-left light L1
  vec2 dirShift = vec2(0.042, 0.032) + vec2(0.22, 0.18) * lift;
  float dCast = length(p - (s.xy + dirShift));
  float castBlur = 0.066 + lift * 0.22;
  float castRad = s.z * (1.0 - lift * 0.12);
  float castStrength = mix(0.66, 0.30, clamp(lift / 0.85, 0.0, 1.0));
  float castSh = mix(1.0 - castStrength, 1.0, smoothstep(castRad - castBlur * 0.35, castRad + castBlur, dCast));

  float groundedShadow = contactAO * mix(1.0, castSh, 0.76);
  return mix(groundedShadow, castSh, airT);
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
