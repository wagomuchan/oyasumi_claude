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
  // Steep plump quarter-circle side wall so pancake is thick & pillowy right to the edge
  float edgeT = clamp((h - 0.014) / 0.16, 0.0, 1.0);
  float roundProf = sqrt(max(0.0, 1.0 - (1.0 - edgeT) * (1.0 - edgeT)));
  return (0.028 + 0.052 * clamp(h, 0.0, 1.45)) * uPuff * roundProf;
}

void main() {
  vUv = uv;
  vec4 m = texture2D(uTexMain, uv);
  vec4 b = texture2D(uTexBubble, uv);

  float h = m.r * 1.45;
  float halfT = profileHalfThick(h);

  float bub = (uSide > 0.0 ? b.r : b.g) - 0.5;
  float interiorMask = smoothstep(0.04, 0.16, h);
  float bubLift = (bub > 0.0 ? bub * 0.022 : bub * 0.015) * interiorMask;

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
  float edgeT = clamp((h - 0.014) / 0.16, 0.0, 1.0);
  float roundProf = sqrt(max(0.0, 1.0 - (1.0 - edgeT) * (1.0 - edgeT)));
  return (0.028 + 0.052 * clamp(h, 0.0, 1.45)) * uPuff * roundProf;
}

// Photographic hotcake Maillard-to-charcoal color ramp (sRGB -> Linear)
vec3 browningColor(float cook, float dryAmt, float fineVariation) {
  // Raw wet egg-milk batter: warm creamy yellow-ivory (#ecd494)
  vec3 cRaw     = srgbToLin(vec3(0.922, 0.828, 0.575));
  // Cooked/dried unbrowned sponge & pale side wall (#e5ca8c)
  vec3 cDry     = srgbToLin(vec3(0.885, 0.778, 0.542));
  // Barely toasted warm pale tan (#d5a864)
  vec3 cLight   = srgbToLin(vec3(0.828, 0.652, 0.390));
  // Light honey-golden (#c4833d)
  vec3 cGold1   = srgbToLin(vec3(0.755, 0.502, 0.238));
  // Ideal Japanese kissaten kitsune-iro (#ab6124 — rich velvety chestnut-gold, NOT orange!)
  vec3 cKitsune = srgbToLin(vec3(0.658, 0.372, 0.145));
  // Deep toasted mahogany brown (#763a15)
  vec3 cDeep    = srgbToLin(vec3(0.468, 0.228, 0.086));
  // Heavy scorch dark umber (#3f1b0a)
  vec3 cScorch  = srgbToLin(vec3(0.248, 0.108, 0.042));
  // Burnt matte charcoal (#140c08)
  vec3 cChar    = srgbToLin(vec3(0.078, 0.048, 0.034));

  vec3 baseUncooked = mix(cRaw, cDry, dryAmt);
  float c = clamp(cook + fineVariation, 0.0, 1.0);

  vec3 col = baseUncooked;
  col = mix(col, cLight,   smoothstep(0.05, 0.20, c));
  col = mix(col, cGold1,   smoothstep(0.18, 0.38, c));
  col = mix(col, cKitsune, smoothstep(0.36, 0.58, c));
  col = mix(col, cDeep,    smoothstep(0.56, 0.74, c));
  col = mix(col, cScorch,  smoothstep(0.72, 0.87, c));
  col = mix(col, cChar,    smoothstep(0.85, 0.97, c));
  return col;
}

void main() {
  vec4 mainC = texture2D(uTexMain, vUv);
  float h = mainC.r * 1.45;
  if (h < 0.017) discard;

  vec4 surfC = texture2D(uTexSurf, vUv);
  vec4 bubC  = texture2D(uTexBubble, vUv);
  float cookRaw = uSide > 0.0 ? mainC.g : mainC.b;
  float setVal  = mainC.a;
  float bubVal  = (uSide > 0.0 ? bubC.r : bubC.g) - 0.5; // -0.5..+0.5 from 256x256 map!
  float wetVal  = uSide > 0.0 ? surfC.b : surfC.a;

  // 1. Heightmap (160x160) + high-res bubble/crater normals (256x256)
  float texel = 1.0 / 160.0;
  float bTexel = 1.0 / 256.0;
  float worldStep = (uGridSpan / 160.0) * 2.0;
  float bWorldStep = (uGridSpan / 256.0) * 2.0;

  float hL = texture2D(uTexMain, vUv - vec2(texel, 0.0)).r * 1.45;
  float hR = texture2D(uTexMain, vUv + vec2(texel, 0.0)).r * 1.45;
  float hD = texture2D(uTexMain, vUv - vec2(0.0, texel)).r * 1.45;
  float hU = texture2D(uTexMain, vUv + vec2(0.0, texel)).r * 1.45;

  float yL = profileHalfThick(hL);
  float yR = profileHalfThick(hR);
  float yD = profileHalfThick(hD);
  float yU = profileHalfThick(hU);

  float bL = (uSide > 0.0 ? texture2D(uTexBubble, vUv - vec2(bTexel, 0.0)).r : texture2D(uTexBubble, vUv - vec2(bTexel, 0.0)).g) - 0.5;
  float bR = (uSide > 0.0 ? texture2D(uTexBubble, vUv + vec2(bTexel, 0.0)).r : texture2D(uTexBubble, vUv + vec2(bTexel, 0.0)).g) - 0.5;
  float bD = (uSide > 0.0 ? texture2D(uTexBubble, vUv - vec2(0.0, bTexel)).r : texture2D(uTexBubble, vUv - vec2(0.0, bTexel)).g) - 0.5;
  float bU = (uSide > 0.0 ? texture2D(uTexBubble, vUv + vec2(0.0, bTexel)).r : texture2D(uTexBubble, vUv + vec2(0.0, bTexel)).g) - 0.5;

  // Strong crisp 3D relief for glossy inflated domes & recessed round pinhole craters
  float bubScale = 0.048 * smoothstep(0.04, 0.16, h);
  float dYdX = (yR - yL) / worldStep + ((bR - bL) * bubScale) / bWorldStep;
  float dYdZ = (yU - yD) / worldStep + ((bU - bD) * bubScale) / bWorldStep;

  vec3 nLocal = normalize(vec3(-dYdX, uSide, dYdZ));
  float flatness = clamp(abs(nLocal.y), 0.0, 1.0);

  // 2. Multi-scale organic procedural micro-texture
  vec2 pUv = vUv * 12.5 + vec2(uSeed * 0.017, uSeed * 0.031);
  float medLace    = fbm4(pUv * 2.8);
  float fineGrain  = fbm3(pUv * 10.5);
  float microPore  = vnoise(pUv * 32.0);
  float ultraPore  = vnoise(pUv * 62.0);

  float dryAmt = clamp(1.0 - wetVal, 0.0, 1.0);
  float domeMask = smoothstep(0.05, 0.24, bubVal);

  // Micro-bump: smooth glossy batter -> fine spongy velvety cake -> rough blistered charcoal
  float poreStrength = mix(0.014, 0.155, dryAmt) + smoothstep(0.66, 0.95, cookRaw) * 0.10;
  poreStrength *= (1.0 - domeMask * 0.72);

  float nEps = 0.010;
  float p0 = fbm3(pUv * 10.5) * 0.60 + vnoise(pUv * 36.0) * 0.40;
  float px = fbm3((pUv + vec2(nEps, 0.0)) * 10.5) * 0.60 + vnoise((pUv + vec2(nEps, 0.0)) * 36.0) * 0.40;
  float pz = fbm3((pUv + vec2(0.0, nEps)) * 10.5) * 0.60 + vnoise((pUv + vec2(0.0, nEps)) * 36.0) * 0.40;
  vec3 microPerturb = vec3((p0 - px) * 15.0, 0.0, (pz - p0) * 15.0) * poreStrength;
  nLocal = normalize(nLocal + microPerturb);

  // Transform local normal to world space (handles 3D flipping seamlessly!)
  vec3 N = normalize(vBasisX * nLocal.x + vBasisY * nLocal.y + vBasisZ * nLocal.z);
  vec3 V = normalize(cameraPosition - vWorldPos);

  // 3. Thin delicate 2-3mm pale cream rim & unbrowned vertical side wall!
  float rimFeather = (medLace - 0.5) * 0.08 + (fineGrain - 0.5) * 0.04;
  float rimMask = smoothstep(0.055, 0.145, h + rimFeather * 0.35)
                * smoothstep(0.40, 0.74, flatness + rimFeather * 0.22);
  float effCook = cookRaw * rimMask;

  // Fine velvety reticulation / mottling & micro-pinholes on seared crust ("細かいまだら・網目")
  float searMask = smoothstep(0.08, 0.32, effCook);
  float reticulation = (medLace - 0.5) * 0.13 + (fineGrain - 0.5) * 0.10;
  float pinholes = smoothstep(0.72, 0.90, microPore) * smoothstep(0.38, 0.78, ultraPore);
  float cookJitter = (reticulation - pinholes * 0.16) * searMask;

  // Subtle kissaten gradient: slightly richer center, softly lighter honey-gold right near the thin cream rim
  float edgeLighten = (1.0 - smoothstep(0.18, 0.52, h)) * 0.08 * searMask;
  vec3 albedo = browningColor(effCook - edgeLighten, dryAmt, cookJitter);

  // Spongy cake texture along the pale unbrowned vertical side wall
  float sideWall = 1.0 - rimMask;
  if (sideWall > 0.01) {
    float sidePore = smoothstep(0.55, 0.85, vnoise(pUv * 24.0 + vec2(0.0, abs(vLocalPos.y) * 95.0)));
    vec3 sideTint = srgbToLin(vec3(0.885, 0.790, 0.590));
    albedo = mix(albedo, sideTint * (1.0 - sidePore * 0.15), sideWall * 0.52 * dryAmt);
  }

  // 4. Photographic popped craters (delicate 3D shadowed batter cavities, NOT flat brown spots!) & glossy bubble domes
  float rawCrater = clamp(-bubVal * 2.18, 0.0, 1.0);
  // Smooth continuous concave depth (no hard threshold edge -> completely circular & organic!)
  float holeCore = pow(rawCrater, 1.45);
  if (holeCore > 0.005) {
    // Natural warm shadowed cream interior (deep center warm-shaded, walls shaded by 3D normal lighting!)
    vec3 cavityColor = albedo * vec3(0.56, 0.49, 0.39);
    albedo = mix(albedo, cavityColor, holeCore * 0.78);
  }
  // Soft dry batter rim catchlight right around the popped hole
  float holeLip = smoothstep(0.02, 0.16, rawCrater) * (1.0 - smoothstep(0.16, 0.42, rawCrater));
  albedo = mix(albedo, albedo * vec3(1.05, 1.03, 0.99), holeLip * 0.38);

  // Subtle creamy translucency on taut inflated bubble domes
  if (domeMask > 0.01) {
    albedo = mix(albedo, albedo * vec3(1.06, 1.04, 1.01), domeMask * (0.42 + 0.45 * wetVal));
  }

  // 5. Photographic Kitchen Lighting (Warm overhead pendant + Soft cool window fill)
  vec3 L1 = normalize(vec3(-0.36, 0.88, -0.28)); // Warm overhead pendant
  vec3 C1 = vec3(1.16, 1.03, 0.86);

  vec3 L2 = normalize(vec3(0.68, 0.46, 0.56));   // Cool midnight window fill
  vec3 C2 = vec3(0.24, 0.32, 0.46);

  vec3 L3 = normalize(vec3(0.18, 0.70, -0.68));  // Soft back rim fill
  vec3 C3 = vec3(0.20, 0.18, 0.16);

  float wrap = mix(0.22, 0.05, smoothstep(0.65, 0.95, effCook));
  float NdotL1 = max(0.0, dot(N, L1));
  float wrap1  = clamp((dot(N, L1) + wrap) / (1.0 + wrap), 0.0, 1.0);
  float wrap2  = clamp((dot(N, L2) + wrap * 0.8) / (1.0 + wrap * 0.8), 0.0, 1.0);
  float wrap3  = max(0.0, dot(N, L3));

  vec3 hemiAmb = mix(vec3(0.068, 0.058, 0.048), vec3(0.22, 0.20, 0.18), N.y * 0.5 + 0.5);

  float craterAO = 1.0 - holeCore * 0.56;
  float panContactAO = mix(1.0, mix(0.55, 1.0, smoothstep(0.0, 0.036, vWorldPos.y)), 1.0 - uIsAirborne);
  float ao = craterAO * panContactAO;

  vec3 diffuse = albedo * (C1 * wrap1 + C2 * wrap2 + C3 * wrap3 + hemiAmb) * ao;

  // Gentle warm subsurface creaminess in raw batter
  float sss = pow(clamp(1.0 - NdotL1, 0.0, 1.0), 2.0) * wetVal * (1.0 - effCook) * 0.085;
  diffuse += srgbToLin(vec3(0.95, 0.76, 0.38)) * sss * wrap1;

  // 6. Microfacet Specular (Glossy liquid batter & gleaming bubbles -> powdery matte dry -> soft velvety crust)
  float roughWet   = 0.19 - domeMask * 0.06; // Stretched bubble domes catch crisp specular glints!
  float roughDry   = 0.91;
  float roughSear  = 0.76 + (fineGrain - 0.5) * 0.10;
  float roughChar  = 0.97;

  float rough = mix(roughDry, roughWet, pow(wetVal, 0.82));
  // Even partially dried bubbles keep a glossy taut skin right before popping!
  rough = mix(rough, 0.22, domeMask * 0.65 * (1.0 - searMask));
  rough = mix(rough, roughSear, searMask * (1.0 - wetVal * 0.7));
  rough = mix(rough, roughChar, smoothstep(0.76, 0.94, effCook));
  rough = clamp(rough, 0.12, 0.97);

  float F0 = mix(0.016, 0.046, max(wetVal, domeMask * 0.75 * (1.0 - searMask)));
  F0 = mix(F0, 0.022, searMask * (1.0 - wetVal));
  F0 = mix(F0, 0.008, smoothstep(0.78, 0.94, effCook));

  vec3 H1 = normalize(L1 + V);
  vec3 H2 = normalize(L2 + V);
  float NdotV = max(0.001, dot(N, V));

  float spec1 = ggxDist(max(0.0, dot(N, H1)), rough) * schlickFresnel(max(0.0, dot(H1, V)), F0) * NdotL1 * 0.28;
  float spec2 = ggxDist(max(0.0, dot(N, H2)), rough) * schlickFresnel(max(0.0, dot(H2, V)), F0) * max(0.0, dot(N, L2)) * 0.22;

  // Soft overhead kitchen lamp + cool window reflection in glossy liquid batter
  vec3 R = reflect(-V, N);
  float envSky = smoothstep(-0.1, 0.85, R.y);
  vec3 envCol = mix(vec3(0.05, 0.045, 0.04), vec3(0.52, 0.48, 0.44), envSky);
  float lampPatch = smoothstep(0.76, 0.96, dot(R, L1));
  envCol += vec3(1.15, 1.0, 0.82) * lampPatch * (1.0 - rough) * 0.68;
  float envWeight = schlickFresnel(NdotV, F0) * (1.0 - rough) * (1.0 - rough) * 0.65 * ao;

  vec3 spec = (C1 * spec1 + C2 * spec2) * ao + envCol * envWeight;

  float edgeAlpha = smoothstep(0.017, 0.030, h);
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
  vec2 offset = vec2(0.24, 0.20) * s.w;
  float d = length(p - (s.xy + offset));
  float blur = 0.042 + s.w * 0.22;
  float rad = s.z * (1.0 - s.w * 0.14);
  float strength = mix(0.66, 0.34, clamp(s.w / 0.85, 0.0, 1.0));
  float sh = smoothstep(rad - blur * 0.4, rad + blur, d);
  return mix(1.0 - strength, 1.0, sh);
}

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(cameraPosition - vWorldPos);

  float r = length(vLocalPos.xz);
  float ang = atan(vLocalPos.z, vLocalPos.x);

  // Subtle concentric spun-iron hairline grooves
  float groove1 = sin(r * 380.0 + vnoise(vec2(r * 25.0, ang * 4.0)) * 2.2);
  float groove2 = sin(r * 820.0);
  float hairline = (groove1 * 0.55 + groove2 * 0.45) * smoothstep(0.03, 0.18, r);

  float microGrain = fbm3(vLocalPos.xz * 28.0);
  float fineSpeck  = vnoise(vLocalPos.xz * 130.0);

  // Organic thin cooking oil film in pan interior (wet sheen contrast ONLY, no rainbow)
  float oilNoise = fbm3(vLocalPos.xz * 3.0 + vec2(2.4, 5.1));
  float oilPool = smoothstep(0.38, 0.70, oilNoise + (1.0 - smoothstep(0.18, 0.86, r)) * 0.32)
                * (1.0 - smoothstep(0.84, 1.00, r));

  vec2 radialDir = r > 0.001 ? vLocalPos.xz / r : vec2(1.0, 0.0);
  vec3 nPerturb = vec3(radialDir.x, 0.0, radialDir.y) * hairline * 0.015
                + vec3(fineSpeck - 0.5, 0.0, microGrain - 0.5) * 0.025;
  N = normalize(N + nPerturb);

  // Seasoned dark iron albedo
  vec3 dryIron = srgbToLin(vec3(0.150, 0.155, 0.166));
  vec3 oilIron = srgbToLin(vec3(0.112, 0.116, 0.124));
  vec3 rimIron = srgbToLin(vec3(0.205, 0.210, 0.222));

  float isRim = smoothstep(1.04, 1.15, r) * smoothstep(0.14, 0.23, vLocalPos.y);
  vec3 albedo = mix(dryIron, oilIron, oilPool * 0.70);
  albedo = mix(albedo, rimIron, isRim * 0.60);
  albedo *= (0.94 + 0.12 * microGrain);

  float hotness = clamp((uTemp - 110.0) / 130.0, 0.0, 1.0);
  albedo *= mix(1.0, 0.94, hotness * 0.4);

  vec3 L1 = normalize(vec3(-0.36, 0.88, -0.28));
  vec3 C1 = vec3(1.22, 1.08, 0.90);
  vec3 L2 = normalize(vec3(0.68, 0.46, 0.56));
  vec3 C2 = vec3(0.30, 0.40, 0.55);
  vec3 L3 = normalize(vec3(-0.55, 0.35, 0.65));
  vec3 C3 = vec3(0.26, 0.24, 0.22);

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

  float cornerAO = 1.0 - 0.28 * exp(-pow((r - 0.99) / 0.075, 2.0)) * smoothstep(0.12, 0.0, vLocalPos.y);

  float rough = mix(0.46, 0.26, oilPool);
  rough = mix(rough, 0.28, isRim);
  rough += hairline * 0.02 + (microGrain - 0.5) * 0.05;
  rough = clamp(rough, 0.18, 0.65);

  float F0 = mix(0.065, 0.098, isRim) + oilPool * 0.02;

  vec3 H1 = normalize(L1 + V);
  vec3 H2 = normalize(L2 + V);
  vec3 H3 = normalize(L3 + V);

  float spec1 = ggxDist(max(0.0, dot(N, H1)), rough) * schlickFresnel(max(0.0, dot(H1, V)), F0) * NdotL1 * 0.44;
  float spec2 = ggxDist(max(0.0, dot(N, H2)), rough) * schlickFresnel(max(0.0, dot(H2, V)), F0) * NdotL2 * 0.36;
  float spec3 = ggxDist(max(0.0, dot(N, H3)), rough * 1.1) * schlickFresnel(max(0.0, dot(H3, V)), F0) * NdotL3 * 0.24;

  // Crisp realistic highlight band along pan's flared inner wall & lip!
  float rimBand = pow(max(0.0, dot(N, H1)), 22.0) * smoothstep(0.95, 1.14, r) * 0.22;

  vec3 amb = mix(vec3(0.04, 0.042, 0.048), vec3(0.14, 0.135, 0.13), N.y * 0.5 + 0.5);
  vec3 diff = albedo * (C1 * NdotL1 + C2 * NdotL2 + C3 * NdotL3 + amb) * cornerAO * shadow;
  vec3 spec = (C1 * (spec1 + rimBand) + C2 * spec2 + C3 * spec3) * shadow;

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

  vec2 grainCoord = vec2(vLocalPos.x * 16.0, vLocalPos.z * 16.0);
  float warp = fbm3(vec2(vLocalPos.y * 2.2, vLocalPos.x * 5.0)) * 2.4;
  float rings = sin((length(grainCoord + vec2(0.35, -0.25)) + warp) * 7.5) * 0.5 + 0.5;
  float fibers = vnoise(vec2(vLocalPos.y * 28.0, (vLocalPos.x + vLocalPos.z) * 42.0));

  vec3 lightWood = srgbToLin(vec3(0.55, 0.35, 0.19));
  vec3 darkWood  = srgbToLin(vec3(0.28, 0.16, 0.085));
  vec3 albedo = mix(darkWood, lightWood, smoothstep(0.18, 0.82, rings));
  albedo *= (0.90 + 0.18 * fibers);

  vec3 L1 = normalize(vec3(-0.36, 0.88, -0.28));
  vec3 L2 = normalize(vec3(0.68, 0.46, 0.56));
  float NdotL1 = max(0.0, dot(N, L1));
  float NdotL2 = max(0.0, dot(N, L2));

  vec3 H1 = normalize(L1 + V);
  float spec = ggxDist(max(0.0, dot(N, H1)), 0.44) * schlickFresnel(max(0.0, dot(H1, V)), 0.04) * NdotL1 * 0.28;

  vec3 col = albedo * (vec3(1.12, 1.0, 0.85) * NdotL1 + vec3(0.22, 0.28, 0.38) * NdotL2 + vec3(0.12, 0.10, 0.09))
           + vec3(1.0, 0.92, 0.80) * spec;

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

  float wisp = smoothstep(0.32, 0.80, w1 * 0.6 + w2 * 0.4) * radial;
  float smokeRing = mix(1.0, smoothstep(0.10, 0.58, dist), uSmokeMix * 0.55);

  float alpha = wisp * smokeRing * uIntensity;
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
