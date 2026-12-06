// CPU simulation for Pan thermal dynamics, Bingham-fluid hotcake batter,
// cooking/browning/bubbles/craters, 3D flip physics, and Leidenfrost water droplets.

export const GRID = 160;
export const BUBBLE_GRID = 512; // High-res 512x512 map for crisp circular bubble domes & sharp pinhole craters
export const GRID_SPAN = 1.96; // Local world span per pancake (pan inner radius = 0.96, diameter = 1.92)
export const PAN_INNER_RADIUS = 0.96;

// Deterministic PRNG (Mulberry32)
export function createRng(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

// Lightweight seeded 2D value noise + fbm for per-pancake contact mottling
function hash2(ix, iy, seed) {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function valueNoise2D(x, y, seed) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm2D(x, y, seed, octaves = 4) {
  let val = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    val += amp * valueNoise2D(x * freq, y * freq, seed + o * 1013);
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return val / norm;
}

let nextPancakeId = 1;

export class PancakeSim {
  constructor(cx, cz, seed = Math.floor(Math.random() * 1e9)) {
    this.id = nextPancakeId++;
    this.seed = seed >>> 0;
    this.rng = createRng(this.seed);

    this.cx = cx;
    this.cz = cz;
    this.flipped = false; // false: Side A up (Side B on pan), true: Side B up (Side A on pan)
    this.flipCount = 0;
    this.cookedOnPan = true;

    this.puffScale = 1.0;
    this.targetPuff = 1.0;
    this.rimTiltX = 0;
    this.rimTiltZ = 0;
    this.secondSideCookTime = 0;
    this.drag = { active: false, lift: 0, dx: 0, dz: 0 };

    // 3D Flip & landing bounce state
    this.flip = {
      active: false,
      t: 0,
      duration: 0.62,
      startRotX: 0,
      targetRotX: Math.PI,
      rotX: 0,
      wobbleZ: 0,
      startX: cx,
      startZ: cz,
      targetX: cx,
      targetZ: cz,
      y: 0,
      peakY: 0.72,
      halfTurns: 1,
      overFlipped: false,
      bounceT: 0,
      bounceActive: false,
    };

    const N = GRID;
    const len = N * N;
    const BN = BUBBLE_GRID;
    const bLen = BN * BN;

    this.h = new Float32Array(len);
    this.hNext = new Float32Array(len);
    this.mob = new Float32Array(len);
    this.cookA = new Float32Array(len);
    this.cookB = new Float32Array(len);
    this.set = new Float32Array(len);
    this.wetA = new Float32Array(len);
    this.wetB = new Float32Array(len);
    this.domeA = new Float32Array(bLen);
    this.domeB = new Float32Array(bLen);
    this.craterA = new Float32Array(bLen);
    this.craterB = new Float32Array(bLen);
    this.mottle = new Float32Array(len);
    this.edgeVar = new Float32Array(len);

    this.wetA.fill(1.0);
    this.wetB.fill(1.0);

    // Precompute per-pancake smooth large-scale cloud-like browning mottle + subtle organic edge-yield variation
    for (let j = 0; j < N; j++) {
      const v = j / N;
      for (let i = 0; i < N; i++) {
        const u = i / N;
        const idx = j * N + i;
        const macro = fbm2D(u * 1.45 + 1.2, v * 1.45 + 2.7, this.seed, 3);
        const cloud = fbm2D(u * 2.8 + 6.1, v * 2.8 + 3.4, this.seed + 77, 2);
        // Smooth gentle large-scale cloud-like variation ~0.87..1.13
        this.mottle[idx] = 0.87 + 0.17 * macro + 0.09 * cloud;
        // Very low-frequency smooth yield variation (~0.93..1.07) -> gently organic round outline, zero jaggedness
        const ev = fbm2D(u * 2.6 + 3.1, v * 2.6 + 5.4, this.seed + 313, 2);
        this.edgeVar[idx] = 0.92 + 0.16 * ev;
      }
    }

    this.bubbles = [];
    this.bubbleSpawnAcc = 0;
    this.totalPoppedA = 0;
    this.totalPoppedB = 0;

    this.area = 0;
    this.volume = 0;
    this.maxH = 0;
    this.meanSet = 0;
    this.meanCookDown = 0;
    this.meanCookUp = 0;
    this.maxCookAny = 0;
    this.boundsRadius = 0.15;
    this.centerLx = 0;
    this.centerLz = 0;
    this.shadowRadius = 0.14;
    this.bboxMinI = (N >> 1) - 16;
    this.bboxMaxI = (N >> 1) + 16;
    this.bboxMinJ = (N >> 1) - 16;
    this.bboxMaxJ = (N >> 1) + 16;
    this.isFlowing = true;
    this.dirtyMain = true;
    this.dirtyBubble = true;
    this.hasDomes = false;
    this.domeMinX = BN;
    this.domeMaxX = 0;
    this.domeMinY = BN;
    this.domeMaxY = 0;
    this.texMainVersion = 0;
    this.texBubbleVersion = 0;
    this.cookDtAcc = 0;
    this.frameCounter = 0;

    this.texMainData = new Uint8Array(len * 4);
    this.texSurfData = new Uint8Array(len * 4);
    this.texBubbleData = new Uint8Array(bLen * 4);
    this.packTextures(true);
  }

  worldToGrid(wx, wz) {
    const lx = wx - this.cx;
    const lz = this.flipped ? -(wz - this.cz) : (wz - this.cz);
    const gx = (lx / GRID_SPAN + 0.5) * GRID - 0.5;
    const gz = (lz / GRID_SPAN + 0.5) * GRID - 0.5;
    return { gx, gz };
  }

  gridToWorld(i, j) {
    const lx = ((i + 0.5) / GRID - 0.5) * GRID_SPAN;
    const lz = ((j + 0.5) / GRID - 0.5) * GRID_SPAN;
    return {
      wx: this.cx + lx,
      wz: this.cz + (this.flipped ? -lz : lz),
    };
  }

  containsWorldPoint(wx, wz, margin = 0.06) {
    const dx = wx - this.cx;
    const dz = wz - this.cz;
    if (dx * dx + dz * dz > (this.boundsRadius + margin + 0.16) ** 2) return false;
    const { gx, gz } = this.worldToGrid(wx, wz);
    const ix = Math.round(gx);
    const iz = Math.round(gz);
    if (ix < 0 || ix >= GRID || iz < 0 || iz >= GRID) return false;
    if (this.h[iz * GRID + ix] > 0.025) return true;
    const r = Math.max(1, Math.round((margin / GRID_SPAN) * GRID));
    const step = Math.max(1, Math.floor(r / 2));
    for (let dj = -r; dj <= r; dj += step) {
      const jj = iz + dj;
      if (jj < 0 || jj >= GRID) continue;
      for (let di = -r; di <= r; di += step) {
        const ii = ix + di;
        if (ii < 0 || ii >= GRID) continue;
        if (this.h[jj * GRID + ii] > 0.03) return true;
      }
    }
    return false;
  }

  // Pour fresh batter at world coordinates (wx, wz) with strictly circular C1-smooth Gaussian distribution
  pourAt(wx, wz, amount) {
    const { gx, gz } = this.worldToGrid(wx, wz);
    const ix = clamp(Math.round(gx), 2, GRID - 3);
    const iz = clamp(Math.round(gz), 2, GRID - 3);
    const localH = this.h[iz * GRID + ix];

    // Adaptive circular nozzle: crisp small round puddle at start (sigma=4.6), widens gently inside the
    // existing puddle as mound fills (incompressible displacement) so center stays plump ~0.88-1.05 (NO volcano peak!)
    const puddleCells = (this.boundsRadius / GRID_SPAN) * GRID;
    const growBoost = smoothstep(0.42, 1.05, localH) * Math.min(26.0, Math.max(1.6, puddleCells * 0.36));
    const nozzleR = 4.6 + growBoost;
    const rMax = nozzleR * 3.1; // Strictly circular cutoff -> ZERO square box clipping!
    const rMax2 = rMax * rMax;
    const rCeil = Math.ceil(rMax);
    const i0 = Math.max(2, Math.floor(gx - rCeil));
    const i1 = Math.min(GRID - 3, Math.ceil(gx + rCeil));
    const j0 = Math.max(2, Math.floor(gz - rCeil));
    const j1 = Math.min(GRID - 3, Math.ceil(gz + rCeil));
    const inv2Sigma = 1 / (2 * nozzleR * nozzleR);
    const maxPanR2 = (PAN_INNER_RADIUS - 0.02) ** 2;

    // Preserve exact mass-per-second pour rate regardless of adaptive nozzleR
    const normScale = (4.6 * 4.6) / (nozzleR * nozzleR);

    for (let j = j0; j <= j1; j++) {
      const dz = j - gz;
      const dz2 = dz * dz;
      for (let i = i0; i <= i1; i++) {
        const dx = i - gx;
        const d2 = dx * dx + dz2;
        if (d2 >= rMax2) continue; // Strictly circular support!

        // Smooth radial taper to exact 0 at rMax
        const rFrac = Math.sqrt(d2) / rMax;
        const taper = rFrac > 0.72 ? smoothstep(1.0, 0.72, rFrac) : 1.0;
        const w = Math.exp(-d2 * inv2Sigma) * taper;
        if (w < 0.0005) continue;

        const { wx: cwX, wz: cwZ } = this.gridToWorld(i, j);
        if (cwX * cwX + cwZ * cwZ > maxPanR2) continue;

        const idx = j * GRID + i;
        const add = amount * normScale * w;
        const prevH = this.h[idx];
        const nextH = Math.min(1.42, prevH + add);
        this.h[idx] = nextH;

        if (nextH > 0.01) {
          const freshFrac = add / nextH;
          this.set[idx] *= (1 - freshFrac * 0.88);
          if (!this.flipped) {
            this.wetA[idx] = Math.min(1, this.wetA[idx] + freshFrac * 0.95);
            // Fresh cool batter arriving at pan interface briefly cools/wets underside so pour center doesn't over-sear early
            this.wetB[idx] = Math.min(1, this.wetB[idx] + freshFrac * 0.72);
          } else {
            this.wetB[idx] = Math.min(1, this.wetB[idx] + freshFrac * 0.95);
            this.wetA[idx] = Math.min(1, this.wetA[idx] + freshFrac * 0.72);
          }
        }
      }
    }

    if (i0 - 4 < this.bboxMinI) this.bboxMinI = Math.max(2, i0 - 4);
    if (i1 + 4 > this.bboxMaxI) this.bboxMaxI = Math.min(GRID - 3, i1 + 4);
    if (j0 - 4 < this.bboxMinJ) this.bboxMinJ = Math.max(2, j0 - 4);
    if (j1 + 4 > this.bboxMaxJ) this.bboxMaxJ = Math.min(GRID - 3, j1 + 4);

    this.isFlowing = true;
    this.dirtyMain = true;
  }

  // Truly isotropic 4th-order 9-point Bingham-fluid lubrication PDE: dh/dt = div(D(|grad h|, h, set) * grad h)
  // Runs inside the pancake's active bounding box so circles stay genuinely round & settle smoothly into plump pillows!
  stepFluid(dt) {
    if (!this.isFlowing || this.flip.active) return;

    const N = GRID;
    const h = this.h;
    const hNext = this.hNext;
    const mob = this.mob;
    const set = this.set;
    const wetA = this.wetA;
    const wetB = this.wetB;
    const edgeVar = this.edgeVar;

    const substeps = 8;
    const subDt = Math.min(dt, 1 / 30) / substeps;
    const rateScale = 64.0 * subDt;
    const maxPanR2 = (PAN_INNER_RADIUS - 0.018) ** 2;

    // 4 undirected forward edge offsets covering all 8 neighbors symmetrically:
    // Cardinal (+1, 0), (0, +1) weight = 2/3; Diagonal (+1, +1), (-1, +1) weight = 1/6 (exact 4:1 isotropic Laplacian!)
    const fOffsets = [1, N, N + 1, N - 1];
    const fWeights = [2 / 3, 2 / 3, 1 / 6, 1 / 6];

    let minI = Math.max(2, this.bboxMinI - 2);
    let maxI = Math.min(N - 3, this.bboxMaxI + 2);
    let minJ = Math.max(2, this.bboxMinJ - 2);
    let maxJ = Math.min(N - 3, this.bboxMaxJ + 2);

    let maxDelta = 0;

    for (let s = 0; s < substeps; s++) {
      let nextMinI = N - 3;
      let nextMaxI = 2;
      let nextMinJ = N - 3;
      let nextMaxJ = 2;

      // Pass 1: Compute rotationally invariant scalar mobility D from 3x3 isotropic Sobel gradient |grad h|
      for (let j = minJ; j <= maxJ; j++) {
        const row = j * N;
        const rowM = row - N;
        const rowP = row + N;
        for (let i = minI; i <= maxI; i++) {
          const idx = row + i;
          const hc = h[idx];
          // Check ALL 8 neighbors (including diagonals!) so 0 deg and 45 deg activation is 100% symmetric!
          const hMax = Math.max(
            hc,
            h[idx - 1], h[idx + 1], h[rowM + i], h[rowP + i],
            h[rowM + i - 1], h[rowM + i + 1], h[rowP + i - 1], h[rowP + i + 1]
          );
          if (hMax < 0.002) {
            mob[idx] = 0;
            continue;
          }

          if (i < nextMinI) nextMinI = i;
          if (i > nextMaxI) nextMaxI = i;
          if (j < nextMinJ) nextMinJ = j;
          if (j > nextMaxJ) nextMaxJ = j;

          const sc = set[idx];
          if (sc > 0.88) {
            mob[idx] = 0;
            continue;
          }

          // Isotropic 3x3 Sobel gradient (weights 1, 2, 1) -> true Euclidean L2 slope!
          const gx = ((h[idx + 1] - h[idx - 1]) * 2.0
                    + (h[rowP + i + 1] - h[rowP + i - 1])
                    + (h[rowM + i + 1] - h[rowM + i - 1])) * 0.125;
          const gz = ((h[rowP + i] - h[rowM + i]) * 2.0
                    + (h[rowP + i + 1] - h[rowM + i + 1])
                    + (h[rowP + i - 1] - h[rowM + i - 1])) * 0.125;
          const grad = Math.hypot(gx, gz);

          // Low interior yield so top levels smoothly into a plump ~0.88-1.02 pillow (ZERO central hump!),
          // with smooth surface-tension rim pinning for a plump rounded shoulder with silky anti-aliased edge.
          const edgePin = hc < 0.22 ? 0.036 * (1.0 - hc / 0.22) : 0.0;
          const tau = (0.0040 + edgePin + 0.30 * sc * sc * sc) * edgeVar[idx];

          let D = 0;
          if (grad > tau) {
            const excess = grad - tau;
            // Lubrication mobility: taller batter mound spreads briskly outward, leveling smoothly
            const hEff = Math.max(hc, hMax * 0.55);
            const hBoost = 0.55 + 1.65 * Math.min(2.4, hEff * hEff);
            D = (excess / (grad + 0.0015)) * hBoost * rateScale;
          }

          // Smooth isotropic surface-tension rounding near wet rim eliminates 1-texel diagonal stair-stepping!
          if (hc < 0.15 && sc < 0.50) {
            D += 0.011 * (1.0 - sc / 0.50) * Math.min(1.0, subDt * 60.0);
          }

          // Stability clamp: 0.140 * (10/3) = 0.467 < 0.5 -> strictly positive & unconditionally stable
          mob[idx] = D > 0.140 ? 0.140 : D;
        }
      }

      if (nextMinI > nextMaxI) break;

      // Pass 2: Mass-conserving isotropic 9-point flux exchange over 4 symmetric edge pairs inside active bbox
      const pMinI = Math.max(2, nextMinI - 1);
      const pMaxI = Math.min(N - 3, nextMaxI + 1);
      const pMinJ = Math.max(2, nextMinJ - 1);
      const pMaxJ = Math.min(N - 3, nextMaxJ + 1);

      for (let j = pMinJ - 1; j <= pMaxJ + 1; j++) {
        const row = j * N;
        for (let i = pMinI - 1; i <= pMaxI + 1; i++) {
          hNext[row + i] = h[row + i];
        }
      }

      for (let j = pMinJ; j <= pMaxJ; j++) {
        const row = j * N;
        const lz = ((j + 0.5) / N - 0.5) * GRID_SPAN;
        const wz = this.cz + (this.flipped ? -lz : lz);
        const wz2 = wz * wz;

        for (let i = pMinI; i <= pMaxI; i++) {
          const idx = row + i;
          const hc = h[idx];
          const dc = mob[idx];
          if (hc < 0.001 && dc === 0) continue;

          const lx = ((i + 0.5) / N - 0.5) * GRID_SPAN;
          const wx = this.cx + lx;
          if (wx * wx + wz2 > maxPanR2) continue;

          for (let k = 0; k < 4; k++) {
            const nIdx = idx + fOffsets[k];
            const hn = h[nIdx];
            const dh = hc - hn;
            if (dh > -0.00012 && dh < 0.00012) continue;

            const dFace = 0.5 * (dc + mob[nIdx]);
            if (dFace <= 0) continue;

            // Pan circular wall containment on neighbor cell
            const ni = nIdx % N;
            const nj = (nIdx - ni) / N;
            const nlx = ((ni + 0.5) / N - 0.5) * GRID_SPAN;
            const nlz = ((nj + 0.5) / N - 0.5) * GRID_SPAN;
            const nwx = this.cx + nlx;
            const nwz = this.cz + (this.flipped ? -nlz : nlz);
            if (nwx * nwx + nwz * nwz > maxPanR2) continue;

            const flux = dFace * fWeights[k] * dh;
            hNext[idx] -= flux;
            hNext[nIdx] += flux;

            const absF = flux >= 0 ? flux : -flux;
            if (absF > maxDelta) maxDelta = absF;

            // Advect freshness/wetness smoothly into newly wetted rim cells
            if (flux > 0 && hn < 0.04) {
              wetA[nIdx] = Math.max(wetA[nIdx], wetA[idx]);
              wetB[nIdx] = Math.max(wetB[nIdx], wetB[idx]);
              set[nIdx] = Math.min(set[nIdx], set[idx]);
            } else if (flux < 0 && hc < 0.04) {
              wetA[idx] = Math.max(wetA[idx], wetA[nIdx]);
              wetB[idx] = Math.max(wetB[idx], wetB[nIdx]);
              set[idx] = Math.min(set[idx], set[nIdx]);
            }
          }
        }
      }

      for (let j = pMinJ - 1; j <= pMaxJ + 1; j++) {
        const row = j * N;
        for (let i = pMinI - 1; i <= pMaxI + 1; i++) {
          h[row + i] = hNext[row + i];
        }
      }

      minI = Math.max(2, pMinI - 1);
      maxI = Math.min(N - 3, pMaxI + 1);
      minJ = Math.max(2, pMinJ - 1);
      maxJ = Math.min(N - 3, pMaxJ + 1);
    }

    this.bboxMinI = minI;
    this.bboxMaxI = maxI;
    this.bboxMinJ = minJ;
    this.bboxMaxJ = maxJ;

    if (maxDelta < 0.00004) {
      this.isFlowing = false;
    }
    this.dirtyMain = true;
  }

  // Thermal cooking, browning, drying, and realistic bubble/crater lifecycle
  stepCook(dt, panSim, onBubblePop) {
    if (!this.cookedOnPan || this.flip.active) return;

    // Skip expensive grid walk completely when pan is cool, batter has settled, and no live bubbles remain
    if (panSim.temp < 80 && !this.isFlowing && this.bubbles.length === 0 && !this.hasDomes && this.area > 0) {
      return;
    }

    const N = GRID;
    const h = this.h;
    const set = this.set;
    const mottle = this.mottle;

    const cookDown = this.flipped ? this.cookA : this.cookB;
    const cookUp = this.flipped ? this.cookB : this.cookA;
    const wetDown = this.flipped ? this.wetA : this.wetB;
    const wetUp = this.flipped ? this.wetB : this.wetA;
    const craterUp = this.flipped ? this.craterB : this.craterA;

    if (this.puffScale < this.targetPuff) {
      this.puffScale = Math.min(this.targetPuff, this.puffScale + dt * 0.05);
    }

    let activeCells = 0;
    let volSum = 0;
    let maxH = 0;
    let setSum = 0;
    let cookDownSum = 0;
    let cookUpSum = 0;
    let maxCook = 0;
    let maxR2 = 0.02;
    let minLx = 1e9;
    let maxLx = -1e9;
    let minLz = 1e9;
    let maxLz = -1e9;

    const bubbleCandidates = [];

    const jMin = Math.max(1, this.bboxMinJ - 1);
    const jMax = Math.min(N - 2, this.bboxMaxJ + 1);
    const iMin = Math.max(1, this.bboxMinI - 1);
    const iMax = Math.min(N - 2, this.bboxMaxI + 1);
    const prevCenterLx = this.centerLx;
    const prevCenterLz = this.centerLz;
    const invBoundsR = 1.0 / Math.max(0.22, this.shadowRadius);

    for (let j = jMin; j <= jMax; j++) {
      const row = j * N;
      const lz = ((j + 0.5) / N - 0.5) * GRID_SPAN;
      const wz = this.cz + (this.flipped ? -lz : lz);
      const dlz = lz - prevCenterLz;
      const dlz2 = dlz * dlz;

      for (let i = iMin; i <= iMax; i++) {
        const idx = row + i;
        const hc = h[idx];
        if (hc < 0.018) continue;

        const lx = ((i + 0.5) / N - 0.5) * GRID_SPAN;
        const wx = this.cx + lx;
        const r2 = lx * lx + lz * lz;
        if (r2 > maxR2) maxR2 = r2;
        if (hc >= 0.020) {
          if (lx < minLx) minLx = lx;
          if (lx > maxLx) maxLx = lx;
          if (lz < minLz) minLz = lz;
          if (lz > maxLz) maxLz = lz;
        }

        activeCells++;
        volSum += hc;
        if (hc > maxH) maxH = hc;

        const T = panSim.getTempAt(wx, wz);

        // Thin outer band heats and dries noticeably faster -> crisp matte dry ring moves inward!
        const dlx = lx - prevCenterLx;
        const rNorm = Math.sqrt(dlx * dlx + dlz2) * invBoundsR;
        const edgeProx = smoothstep(0.55, 0.98, rNorm);
        const thinBoost = 1.0 + 1.85 * edgeProx;

        if (T > 80) {
          const setRate = ((T - 80) / 92) * 0.0185 * thinBoost;
          set[idx] = Math.min(1.0, set[idx] + setRate * dt);
        }

        const sc = set[idx];

        if (T > 90) {
          wetDown[idx] = Math.max(0.0, wetDown[idx] - ((T - 85) / 85) * 0.22 * dt);
        }

        // Upward surface dries progressively from the edge inward with unmistakable matte-vs-glossy contrast
        const organicWave = (mottle[idx] - 1.0) * 0.24;
        const dryLo = 0.22 + 0.44 * (1.0 - edgeProx) + organicWave;
        const dryHi = dryLo + 0.12;
        const targetWetUp = 1.0 - smoothstep(dryLo, dryHi, sc);
        if (wetUp[idx] > targetWetUp) {
          wetUp[idx] = Math.max(targetWetUp, wetUp[idx] - 0.30 * dt);
        }

        // Pan contact: flat contact almost right to the very edge (only thin 2-3% rounded side rim stays pale cream!)
        // Brief bottom moisture flash-off before Maillard browning ramps up prevents central pour-point dark bullseye!
        const contact = smoothstep(0.015, 0.042, hc);
        const bottomReady = smoothstep(0.95, 0.48, wetDown[idx]);
        if (T > 105 && contact > 0.01 && bottomReady > 0.005) {
          const normT = Math.max(0, (T - 100) / 100);
          const maillard = Math.pow(normT, 2.35) * 0.040;
          // Very gentle radial warmth so browning varies in broad soft clouds, never a dark central spot
          const centerBias = 1.02 - 0.04 * clamp(rNorm * rNorm, 0, 1);
          const rate = maillard * contact * bottomReady * centerBias * mottle[idx];
          const curC = cookDown[idx];
          const damp = curC > 0.78 ? 0.56 : 1.0;
          cookDown[idx] = Math.min(1.0, curC + rate * damp * dt);
        }

        setSum += sc;
        cookDownSum += cookDown[idx];
        cookUpSum += cookUp[idx];
        if (cookDown[idx] > maxCook) maxCook = cookDown[idx];
        if (cookUp[idx] > maxCook) maxCook = cookUp[idx];

        // Bubble candidate region on upward uncooked face (stay cleanly inside outer bevel)
        if (hc > 0.18 && sc > 0.14 && sc < 0.80 && wetUp[idx] > 0.03 && cookUp[idx] < 0.16) {
          if (((i * 5 + j * 3) & 3) === 0) {
            bubbleCandidates.push(idx);
          }
        }
      }
    }

    this.area = activeCells / (N * N);
    this.volume = volSum;
    this.maxH = maxH;
    this.boundsRadius = Math.sqrt(maxR2);
    if (maxLx >= minLx && maxLz >= minLz) {
      this.centerLx = 0.5 * (minLx + maxLx);
      this.centerLz = 0.5 * (minLz + maxLz);
      this.shadowRadius = Math.max(0.08, 0.25 * ((maxLx - minLx) + (maxLz - minLz)));
    }
    if (activeCells > 0) {
      this.meanSet = setSum / activeCells;
      this.meanCookDown = cookDownSum / activeCells;
      this.meanCookUp = cookUpSum / activeCells;
    }
    this.maxCookAny = maxCook;
    if (this.flipCount >= 1 && panSim.temp > 95) {
      this.secondSideCookTime += dt;
    }

    // Spawn realistic small 1.5-3mm bubbles (low glossy cream domes that burst into crisp small round holes on 512x512 map)
    const maxBubbles = 175;
    const tempDrive = clamp((panSim.temp - 108) / 68, 0, 1.5);
    if (bubbleCandidates.length > 0 && tempDrive > 0.05 && this.bubbles.length < maxBubbles) {
      const spawnRate = Math.min(13, (bubbleCandidates.length / 260) * 4.6 * tempDrive);
      this.bubbleSpawnAcc += spawnRate * dt;
      const scaleToB = BUBBLE_GRID / N;

      while (this.bubbleSpawnAcc >= 1.0 && this.bubbles.length < maxBubbles) {
        this.bubbleSpawnAcc -= 1.0;
        const pick = bubbleCandidates[Math.floor(this.rng() * bubbleCandidates.length)];
        const gi = pick % N;
        const gj = (pick - gi) / N;
        const bi = Math.min(BUBBLE_GRID - 5, Math.max(4, Math.round((gi + this.rng() - 0.5) * scaleToB)));
        const bj = Math.min(BUBBLE_GRID - 5, Math.max(4, Math.round((gj + this.rng() - 0.5) * scaleToB)));

        if (craterUp[bj * BUBBLE_GRID + bi] > 0.15) continue;
        let tooClose = false;
        for (let b = 0; b < this.bubbles.length; b++) {
          const ob = this.bubbles[b];
          if (ob.side !== this.flipped) continue;
          const dx = ob.bi - bi;
          const dy = ob.bj - bj;
          if (dx * dx + dy * dy < 96.0) {
            tooClose = true;
            break;
          }
        }
        if (tooClose) continue;

        // Tightly uniform 1.5-3.2mm bubbles on 512x512 grid (~215px across 120mm pancake):
        // Unpopped domes: radius 2.5..4.3px (~2.5..3.8mm subtle low domes), popped holes: 0.72x -> 1.8..3.0mm crisp holes!
        const sizeRoll = this.rng();
        const radius = sizeRoll > 0.76
          ? 3.55 + this.rng() * 0.75
          : 2.45 + this.rng() * 1.10;

        this.bubbles.push({
          gi,
          gj,
          bi,
          bj,
          side: this.flipped,
          radius,
          age: 0,
          popAge: 2.5 + this.rng() * 4.4,
          popped: false,
          collapseT: 0,
        });
      }
    }

    this.updateBubbles(dt, onBubblePop);
    if (panSim.temp >= 80 || this.isFlowing) {
      this.dirtyMain = true;
    }
  }

  updateBubbles(dt, onBubblePop) {
    if (this.bubbles.length === 0 && !this.hasDomes) return;

    const N = GRID;
    const BN = BUBBLE_GRID;
    const set = this.set;

    // Clear ONLY the dirty bounding box from previous frame's domes (saves ~200k+ writes/frame on mobile!)
    if (this.hasDomes && this.domeMinX <= this.domeMaxX && this.domeMinY <= this.domeMaxY) {
      const y0 = Math.max(0, this.domeMinY);
      const y1 = Math.min(BN - 1, this.domeMaxY);
      const x0 = Math.max(0, this.domeMinX);
      const x1 = Math.min(BN - 1, this.domeMaxX);
      for (let y = y0; y <= y1; y++) {
        const base = y * BN;
        this.domeA.fill(0, base + x0, base + x1 + 1);
        this.domeB.fill(0, base + x0, base + x1 + 1);
      }
    }

    let nextMinX = BN;
    let nextMaxX = 0;
    let nextMinY = BN;
    let nextMaxY = 0;
    let wroteAnyDome = false;

    for (let b = this.bubbles.length - 1; b >= 0; b--) {
      const bub = this.bubbles[b];
      const dMap = bub.side ? this.domeB : this.domeA;
      const cMap = bub.side ? this.craterB : this.craterA;
      const centerIdx = bub.gj * N + bub.gi;

      if (!bub.popped) {
        bub.age += dt;
        const growP = smoothstep(0, bub.popAge, bub.age);

        // Low smooth paraboloid surface-tension dome (no vertical infinite-slope wall -> zero white halo!)
        const r = bub.radius * (0.50 + 0.50 * Math.pow(growP, 0.52));
        const rCeil = Math.ceil(r + 1);
        const domeAmp = 0.86 * Math.sin(growP * Math.PI * 0.5);

        const minY = Math.max(1, bub.bj - rCeil);
        const maxY = Math.min(BN - 2, bub.bj + rCeil);
        const minX = Math.max(1, bub.bi - rCeil);
        const maxX = Math.min(BN - 2, bub.bi + rCeil);
        if (minX < nextMinX) nextMinX = minX;
        if (maxX > nextMaxX) nextMaxX = maxX;
        if (minY < nextMinY) nextMinY = minY;
        if (maxY > nextMaxY) nextMaxY = maxY;
        wroteAnyDome = true;

        for (let yy = minY; yy <= maxY; yy++) {
          const dy = yy - bub.bj;
          const dy2 = dy * dy;
          const row = yy * BN;
          for (let xx = minX; xx <= maxX; xx++) {
            const dx = xx - bub.bi;
            const d2 = dx * dx + dy2;
            if (d2 >= r * r) continue;
            const norm2 = d2 / (r * r);
            const t = 1.0 - norm2;
            const dome = t * (0.72 + 0.28 * t) * domeAmp;
            const idx = row + xx;
            if (dome > dMap[idx]) dMap[idx] = dome;
          }
        }

        if (bub.age >= bub.popAge) {
          bub.popped = true;
          bub.collapseT = 0;

          if (bub.side) this.totalPoppedB++;
          else this.totalPoppedA++;

          if (onBubblePop) onBubblePop(bub.radius * 0.35);

          // Imprint crisp small circular hole on 512x512 map (diameter ~1.6..3.0mm)
          const localSet = set[centerIdx];
          if (localSet >= 0.16) {
            const strength = clamp((localSet - 0.12) / 0.34, 0.62, 1.0);
            const cr = clamp(bub.radius * 0.72, 1.9, 3.25);
            const cCeil = Math.ceil(cr + 1.5);
            for (let dy = -cCeil; dy <= cCeil; dy++) {
              const yy = bub.bj + dy;
              if (yy < 1 || yy >= BN - 1) continue;
              for (let dx = -cCeil; dx <= cCeil; dx++) {
                const xx = bub.bi + dx;
                if (xx < 1 || xx >= BN - 1) continue;
                const dist = Math.sqrt(dx * dx + dy * dy);
                if (dist >= cr) continue;
                const norm = dist / cr;
                // Crisp steep circular pinhole (deep floor inside norm < 0.58, sharp clean rim 0.58..1.0)
                const depth = smoothstep(1.0, 0.46, norm) * strength;
                const idx = yy * BN + xx;
                if (depth > cMap[idx]) cMap[idx] = depth;
              }
            }
          }
        }
      } else {
        bub.collapseT += dt;
        if (bub.collapseT > 0.25) {
          this.bubbles.splice(b, 1);
        }
      }
    }

    this.hasDomes = wroteAnyDome;
    this.domeMinX = nextMinX;
    this.domeMaxX = nextMaxX;
    this.domeMinY = nextMinY;
    this.domeMaxY = nextMaxY;
    this.dirtyBubble = true;
  }

  startFlip(swipeSpeed, dirX = 0, dirZ = -1) {
    if (this.flip.active) return false;
    if (this.volume < 4) return false;

    const f = this.flip;
    f.active = true;
    f.t = 0;

    let halfTurns = 1;
    let overFlipped = false;
    if (swipeSpeed > 1.78) {
      halfTurns = 3;
      overFlipped = true;
    } else if (swipeSpeed > 1.38) {
      halfTurns = 2;
    }

    f.halfTurns = halfTurns;
    f.overFlipped = overFlipped;
    f.duration = halfTurns === 1 ? 0.62 : halfTurns === 2 ? 0.78 : 0.88;
    f.peakY = halfTurns === 1 ? 0.74 : halfTurns === 2 ? 0.95 : 1.12;

    f.startRotX = this.flipped ? Math.PI : 0;
    f.targetRotX = f.startRotX - Math.PI * halfTurns;
    f.rotX = f.startRotX;
    f.wobbleZ = (this.rng() - 0.5) * 0.24;

    f.startX = this.cx;
    f.startZ = this.cz;

    const shiftMag = overFlipped
      ? 0.22 + this.rng() * 0.14
      : 0.03 + clamp(swipeSpeed, 0.3, 1.4) * 0.045;
    let tx = this.cx + dirX * shiftMag + (this.rng() - 0.5) * 0.05;
    let tz = this.cz + dirZ * shiftMag + (this.rng() - 0.5) * 0.04;

    const maxAllowedR = overFlipped
      ? Math.max(0.2, PAN_INNER_RADIUS - this.boundsRadius * 0.48)
      : Math.max(0.08, PAN_INNER_RADIUS - this.boundsRadius * 0.86);
    const dist = Math.hypot(tx, tz);
    if (dist > maxAllowedR) {
      tx = (tx / dist) * maxAllowedR;
      tz = (tz / dist) * maxAllowedR;
    }

    f.targetX = tx;
    f.targetZ = tz;
    f.y = 0;
    return true;
  }

  stepFlip(dt, onLand) {
    const f = this.flip;
    if (f.active) {
      f.t += dt;
      const p = clamp(f.t / f.duration, 0, 1);

      f.y = 4 * f.peakY * p * (1 - p);
      const rotEase = p < 0.5
        ? 2 * p * p
        : 1 - Math.pow(-2 * p + 2, 2) / 2;
      f.rotX = f.startRotX + (f.targetRotX - f.startRotX) * rotEase;

      this.cx = f.startX + (f.targetX - f.startX) * p;
      this.cz = f.startZ + (f.targetZ - f.startZ) * p;

      if (p >= 1) {
        f.active = false;
        f.y = 0;
        if (f.halfTurns % 2 === 1) {
          this.flipped = !this.flipped;
        }
        f.rotX = this.flipped ? Math.PI : 0;
        this.flipCount++;

        if (this.meanSet > 0.25) {
          this.targetPuff = Math.min(1.34, 1.0 + 0.32 * clamp(this.meanSet * 1.15, 0.3, 1.0));
        }

        const edgeOverflow = Math.hypot(this.cx, this.cz) + this.boundsRadius - PAN_INNER_RADIUS;
        if (edgeOverflow > 0.04) {
          const ang = Math.atan2(this.cz, this.cx);
          const tilt = Math.min(0.24, edgeOverflow * 0.55);
          this.rimTiltX = -Math.sin(ang) * tilt;
          this.rimTiltZ = Math.cos(ang) * tilt;
        } else {
          this.rimTiltX = 0;
          this.rimTiltZ = 0;
        }

        f.bounceActive = true;
        f.bounceT = 0;

        if (onLand) onLand(this, f.overFlipped);
      }
    } else if (f.bounceActive) {
      f.bounceT += dt;
      if (f.bounceT > 0.52) {
        f.bounceActive = false;
      }
    }
  }

  isReadyToFlip() {
    if (this.flipCount > 0 || this.area < 0.04) return false;
    return this.meanSet > 0.42 && this.totalPoppedA >= 12;
  }

  canPlate() {
    return this.cookedOnPan && !this.flip.active && this.volume > 4;
  }

  // Both sides cooked: flipped at least once and 2nd side has developed browning
  isReadyForPlate() {
    if (!this.canPlate() || this.flipCount < 1) return false;
    return this.meanCookDown > 0.12 || this.secondSideCookTime > 12;
  }

  // World-space thickness matching HOTCAKE_VERT profileHalfThick
  getWorldThickness() {
    const h = clamp(this.maxH, 0.2, 1.45);
    const domeCenter = smoothstep(0.15, 1.05, h);
    const halfT = (0.042 + 0.046 * h + 0.014 * domeCenter) * this.puffScale;
    return halfT * 2.0;
  }

  evaluateBrowning() {
    const N = GRID;
    const cookFace = this.flipped ? this.cookB : this.cookA;
    let sum = 0;
    let sumSq = 0;
    let maxCook = 0;
    let count = 0;
    let cxSum = 0;
    let cySum = 0;
    let shapeCount = 0;

    for (let j = 0; j < N; j++) {
      const row = j * N;
      for (let i = 0; i < N; i++) {
        const k = row + i;
        const hk = this.h[k];
        if (hk > 0.08) {
          cxSum += i;
          cySum += j;
          shapeCount++;
        }
        if (hk > 0.18) {
          const c = cookFace[k];
          sum += c;
          sumSq += c * c;
          if (c > maxCook) maxCook = c;
          count++;
        }
      }
    }

    if (count === 0) {
      return { mean: 0, std: 0, maxCook: 0, area: this.area, roundness: 1, isTooBig: false, boundsRadius: this.boundsRadius };
    }

    const mean = sum / count;
    const std = Math.sqrt(Math.max(0, sumSq / count - mean * mean));

    // Measure roundness from boundary radial consistency around centroid
    const centX = cxSum / Math.max(1, shapeCount);
    const centY = cySum / Math.max(1, shapeCount);
    let rSum = 0;
    let rSqSum = 0;
    let rimCount = 0;
    for (let j = 1; j < N - 1; j++) {
      const row = j * N;
      for (let i = 1; i < N - 1; i++) {
        const k = row + i;
        if (this.h[k] > 0.08) {
          // Boundary cell if any cardinal neighbor is outside
          if (this.h[k - 1] <= 0.08 || this.h[k + 1] <= 0.08 || this.h[k - N] <= 0.08 || this.h[k + N] <= 0.08) {
            const dist = Math.hypot(i - centX, j - centY);
            rSum += dist;
            rSqSum += dist * dist;
            rimCount++;
          }
        }
      }
    }
    let roundness = 1.0;
    if (rimCount > 8) {
      const rMean = rSum / rimCount;
      const rStd = Math.sqrt(Math.max(0, rSqSum / rimCount - rMean * rMean));
      const cv = rMean > 1 ? rStd / rMean : 0;
      roundness = clamp(1.0 - cv * 2.6, 0, 1);
    }

    // Pan inner area on the GRID_SPAN x GRID_SPAN grid
    const panAreaFrac = (Math.PI * PAN_INNER_RADIUS * PAN_INNER_RADIUS) / (GRID_SPAN * GRID_SPAN);
    const panFillRatio = this.area / panAreaFrac;
    const isTooBig = panFillRatio > 0.66 || (this.boundsRadius > 0.78 && panFillRatio > 0.56);

    return { mean, std, maxCook, area: this.area, roundness, isTooBig, boundsRadius: this.boundsRadius };
  }

  packTextures(forceAll = false) {
    const N = GRID;
    if (forceAll || this.dirtyMain) {
      const main = this.texMainData;
      const surf = this.texSurfData;
      const h = this.h;
      const cA = this.cookA;
      const cB = this.cookB;
      const st = this.set;
      const wA = this.wetA;
      const wB = this.wetB;

      const j0 = forceAll ? 0 : Math.max(0, this.bboxMinJ - 2);
      const j1 = forceAll ? N - 1 : Math.min(N - 1, this.bboxMaxJ + 2);
      const i0 = forceAll ? 0 : Math.max(0, this.bboxMinI - 2);
      const i1 = forceAll ? N - 1 : Math.min(N - 1, this.bboxMaxI + 2);

      for (let j = j0; j <= j1; j++) {
        const row = j * N;
        for (let i = i0; i <= i1; i++) {
          const k = row + i;
          const o = k * 4;
          // Softly compress transient pour peaks above 1.20 so texture NEVER hard-clips into a flat central mesa!
          const rawH = h[k];
          const effH = rawH > 1.20 ? 1.20 + 0.24 * Math.tanh((rawH - 1.20) / 0.35) : rawH;
          // Non-linear sqrt packing of height gives ~8x more precision near the pancake edge (eliminates stair-stepping!)
          const hNorm = Math.min(1.0, Math.max(0.0, effH / 1.45));
          main[o]     = Math.min(255, Math.max(0, Math.sqrt(hNorm) * 255 + 0.5) | 0);
          main[o + 1] = Math.min(255, Math.max(0, cA[k] * 255 + 0.5) | 0);
          main[o + 2] = Math.min(255, Math.max(0, cB[k] * 255 + 0.5) | 0);
          main[o + 3] = Math.min(255, Math.max(0, st[k] * 255 + 0.5) | 0);

          surf[o]     = 128;
          surf[o + 1] = 128;
          surf[o + 2] = Math.min(255, Math.max(0, wA[k] * 255 + 0.5) | 0);
          surf[o + 3] = Math.min(255, Math.max(0, wB[k] * 255 + 0.5) | 0);
        }
      }
      this.dirtyMain = false;
      this.texMainVersion++;
    }

    if (forceAll || this.dirtyBubble) {
      const BN = BUBBLE_GRID;
      const bub = this.texBubbleData;
      const dA = this.domeA;
      const cA2 = this.craterA;
      const dB = this.domeB;
      const cB2 = this.craterB;

      const scale = BN / N;
      const bj0 = forceAll ? 0 : Math.max(0, Math.floor((this.bboxMinJ - 2) * scale));
      const bj1 = forceAll ? BN - 1 : Math.min(BN - 1, Math.ceil((this.bboxMaxJ + 2) * scale));
      const bi0 = forceAll ? 0 : Math.max(0, Math.floor((this.bboxMinI - 2) * scale));
      const bi1 = forceAll ? BN - 1 : Math.min(BN - 1, Math.ceil((this.bboxMaxI + 2) * scale));

      for (let j = bj0; j <= bj1; j++) {
        const row = j * BN;
        for (let i = bi0; i <= bi1; i++) {
          const k = row + i;
          const o = k * 4;
          bub[o]     = Math.min(255, Math.max(0, dA[k] * 255 + 0.5) | 0);
          bub[o + 1] = Math.min(255, Math.max(0, cA2[k] * 255 + 0.5) | 0);
          bub[o + 2] = Math.min(255, Math.max(0, dB[k] * 255 + 0.5) | 0);
          bub[o + 3] = Math.min(255, Math.max(0, cB2[k] * 255 + 0.5) | 0);
        }
      }
      this.dirtyBubble = false;
      this.texBubbleVersion++;
    }
  }
}

export class PanSim {
  constructor() {
    this.heatLevel = 0;
    this.temp = 26;
    this.unevenness = 0.24;
    this.clothAnim = 0;
    this.clothSteamBurst = 0;
    this.speedMultiplier = 1.0;

    this.pancakes = [];
    this.droplets = [];
    this.time = 0;
    this.hotAngle = 0.65;
  }

  getTargetTemp() {
    switch (this.heatLevel) {
      case 1: return 145;
      case 2: return 174;
      case 3: return 228;
      default: return 26;
    }
  }

  setHeatLevel(level) {
    this.heatLevel = clamp(level | 0, 0, 3);
  }

  getTempAt(wx, wz) {
    const r = Math.hypot(wx, wz);
    // Broad gentle gas burner thermal distribution (large cloud-like warmth, NO tight central bullseye!)
    const hotX = Math.cos(this.hotAngle) * 0.34;
    const hotZ = Math.sin(this.hotAngle) * 0.34;
    const distHot = Math.hypot(wx - hotX, wz - hotZ);
    const hotSpot = Math.exp(-(distHot * distHot) / 0.52) - 0.42;
    const dirBias = (wx * Math.cos(this.hotAngle) + wz * Math.sin(this.hotAngle)) * 0.56;
    const edgeCool = -smoothstep(0.66, 1.0, r) * 0.26;
    const delta = (hotSpot * 26 + dirBias * 24 + edgeCool * 16) * this.unevenness;
    return Math.max(24, this.temp + delta);
  }

  applyWetCloth() {
    this.clothAnim = 1.0;
    const steamPower = clamp((this.temp - 80) / 110, 0.15, 1.0);
    this.clothSteamBurst = Math.max(this.clothSteamBurst, steamPower);

    if (this.temp > 165) {
      this.temp = Math.max(148, this.temp - 46);
    } else if (this.temp > 110) {
      this.temp = Math.max(105, this.temp - 24);
    }
    this.unevenness = 0.05;
    return steamPower;
  }

  spawnWaterDrop(wx, wz) {
    const T = this.getTempAt(wx, wz);
    if (T < 120) {
      this.droplets.push({
        mode: 'cold',
        x: wx,
        z: wz,
        y: 0.008,
        vx: 0,
        vz: 0,
        vy: 0,
        radius: 0.036,
        spread: 1.0,
        life: 0,
        maxLife: 1.35 + Math.random() * 0.4,
      });
      return 'cold';
    } else if (T <= 195) {
      const count = 2 + Math.floor(Math.random() * 2);
      for (let i = 0; i < count; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 0.28 + Math.random() * 0.42;
        this.droplets.push({
          mode: 'leidenfrost',
          x: wx + Math.cos(ang) * (i === 0 ? 0 : 0.025),
          z: wz + Math.sin(ang) * (i === 0 ? 0 : 0.025),
          y: 0.018,
          vx: Math.cos(ang) * spd,
          vz: Math.sin(ang) * spd,
          vy: 0,
          radius: i === 0 ? 0.034 : 0.016 + Math.random() * 0.011,
          spread: 1.0,
          life: 0,
          maxLife: 2.3 + Math.random() * 1.5,
          jitterPhase: Math.random() * 100,
        });
      }
      return 'leidenfrost';
    } else {
      const count = 11;
      for (let i = 0; i < count; i++) {
        const ang = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.45;
        const spd = 0.55 + Math.random() * 0.85;
        this.droplets.push({
          mode: 'burst',
          x: wx,
          z: wz,
          y: 0.02,
          vx: Math.cos(ang) * spd,
          vz: Math.sin(ang) * spd,
          vy: 0.45 + Math.random() * 0.72,
          radius: 0.012 + Math.random() * 0.014,
          spread: 1.0,
          life: 0,
          maxLife: 0.36 + Math.random() * 0.28,
        });
      }
      return 'burst';
    }
  }

  pourBatter(wx, wz, dt) {
    const r = Math.hypot(wx, wz);
    if (r > PAN_INNER_RADIUS - 0.08) {
      const s = (PAN_INNER_RADIUS - 0.08) / r;
      wx *= s;
      wz *= s;
    }

    let target = null;
    const maxLocalOffset = GRID_SPAN * 0.34;
    for (let i = this.pancakes.length - 1; i >= 0; i--) {
      const p = this.pancakes[i];
      if (!p.cookedOnPan || p.flip.active) continue;
      if (Math.abs(wx - p.cx) > maxLocalOffset || Math.abs(wz - p.cz) > maxLocalOffset) continue;
      if (p.containsWorldPoint(wx, wz, 0.14)) {
        target = p;
        break;
      }
    }

    if (!target) {
      if (this.pancakes.length >= 4) {
        target = this.pancakes[this.pancakes.length - 1];
      } else {
        target = new PancakeSim(wx, wz);
        this.pancakes.push(target);
      }
    }

    // ~2 seconds of holding pours a generous ~40-42% pan-diameter hotcake; holding longer fills up to full pan
    target.pourAt(wx, wz, 7.6 * dt);
    return target;
  }

  findPancakeAt(wx, wz, margin = 0.14) {
    for (let i = this.pancakes.length - 1; i >= 0; i--) {
      const p = this.pancakes[i];
      if (!p.cookedOnPan) continue;
      if (p.containsWorldPoint(wx, wz, margin)) return p;
    }
    return null;
  }

  removePancake(pancake) {
    const idx = this.pancakes.indexOf(pancake);
    if (idx >= 0) {
      this.pancakes.splice(idx, 1);
      pancake.cookedOnPan = false;
      return true;
    }
    return false;
  }

  step(dt, callbacks = {}) {
    this.time += dt;

    const targetTemp = this.getTargetTemp();
    const heatTau = this.heatLevel === 3 ? 6.5 : this.heatLevel > 0 ? 10.5 : 22.0;
    this.temp += (targetTemp - this.temp) * Math.min(1, (dt * this.speedMultiplier) / heatTau);

    const targetUneven = this.heatLevel === 3 ? 0.65 : this.heatLevel === 2 ? 0.26 : 0.14;
    this.unevenness += (targetUneven - this.unevenness) * Math.min(1, dt * 0.018);

    if (this.clothAnim > 0) {
      this.clothAnim = Math.max(0, this.clothAnim - dt * 0.72);
    }
    if (this.clothSteamBurst > 0) {
      this.clothSteamBurst = Math.max(0, this.clothSteamBurst - dt * 0.42);
    }

    const cookDt = dt * this.speedMultiplier;
    const skipTexturePack = !!callbacks.inPlateMode;
    for (let i = 0; i < this.pancakes.length; i++) {
      const p = this.pancakes[i];
      p.stepFlip(dt, callbacks.onLand);
      p.stepFluid(dt);

      // Run thermal grid cooking every 2 frames (accumulating dt) to halve mobile CPU + DataTexture upload load
      p.cookDtAcc += cookDt;
      p.frameCounter++;
      if ((p.frameCounter & 1) === 0 || p.area === 0) {
        p.stepCook(p.cookDtAcc, this, callbacks.onBubblePop);
        p.cookDtAcc = 0;
      }

      if (!skipTexturePack && (p.dirtyMain || p.dirtyBubble)) {
        if (p.isFlowing || (p.frameCounter & 1) === 0) {
          p.packTextures();
        }
      }
    }

    for (let i = this.droplets.length - 1; i >= 0; i--) {
      const d = this.droplets[i];
      d.life += dt;
      if (d.life >= d.maxLife) {
        this.droplets.splice(i, 1);
        continue;
      }

      if (d.mode === 'cold') {
        const p = d.life / d.maxLife;
        d.spread = 1.0 + p * 1.35;
        d.y = 0.005 * (1 - p);
      } else if (d.mode === 'leidenfrost') {
        const jx = Math.sin(this.time * 13.7 + d.jitterPhase) * 0.9;
        const jz = Math.cos(this.time * 15.3 + d.jitterPhase * 1.3) * 0.9;
        d.vx += jx * dt;
        d.vz += jz * dt;
        d.vx *= 1 - 0.35 * dt;
        d.vz *= 1 - 0.35 * dt;
        d.x += d.vx * dt;
        d.z += d.vz * dt;
        const r = Math.hypot(d.x, d.z);
        if (r > PAN_INNER_RADIUS - 0.05) {
          const nx = d.x / r;
          const nz = d.z / r;
          const dot = d.vx * nx + d.vz * nz;
          if (dot > 0) {
            d.vx -= 1.85 * dot * nx;
            d.vz -= 1.85 * dot * nz;
          }
          d.x = nx * (PAN_INNER_RADIUS - 0.05);
          d.z = nz * (PAN_INNER_RADIUS - 0.05);
        }
        d.y = 0.015 + Math.abs(Math.sin(this.time * 22 + d.jitterPhase)) * 0.008;
      } else if (d.mode === 'burst') {
        d.vy -= 3.6 * dt;
        d.x += d.vx * dt;
        d.z += d.vz * dt;
        d.y += d.vy * dt;
        if (d.y < 0.008) {
          d.y = 0.008;
          d.vy = Math.abs(d.vy) * 0.35;
        }
      }
    }
  }

  getSizzleLevel() {
    if (this.temp < 92) return 0;
    const tempFactor = clamp((this.temp - 90) / 110, 0, 1.25);
    let activeLoad = 0;
    for (let i = 0; i < this.pancakes.length; i++) {
      const p = this.pancakes[i];
      if (!p.cookedOnPan || p.flip.active) continue;
      const freshness = 0.35 + 0.65 * (1 - p.meanSet * 0.72);
      activeLoad += p.area * 3.8 * freshness;
    }
    return clamp(tempFactor * activeLoad, 0, 1);
  }

  getBurntSmokeLevel() {
    let worst = 0;
    for (let i = 0; i < this.pancakes.length; i++) {
      const p = this.pancakes[i];
      if (!p.cookedOnPan) continue;
      if (p.maxCookAny > worst) worst = p.maxCookAny;
    }
    return smoothstep(0.76, 0.96, worst);
  }

  // Helper to pour a generous, plump, ~43% pan-diameter cafe hotcake for demos (matching ~2s real pour!)
  _pourDemoHotcake(p, steps = 46) {
    const dt = 1 / 30;
    for (let s = 0; s < steps; s++) {
      const a = s * 0.29;
      const rad = 0.012 + 0.028 * (s / steps);
      p.pourAt(p.cx + Math.cos(a) * rad, p.cz + Math.sin(a) * rad, 7.6 * dt);
      p.stepFluid(dt);
    }
    for (let s = 0; s < 100; s++) {
      p.stepFluid(dt);
    }
  }

  setupDemo(mode) {
    this.pancakes = [];
    this.droplets = [];
    this.clothAnim = 0;
    this.clothSteamBurst = 0;

    if (mode === 'pour') {
      this.heatLevel = 2;
      this.temp = 172;
      this.unevenness = 0.08;
      const p = new PancakeSim(0.0, 0.01, 4201);
      this.pancakes.push(p);
      this._pourDemoHotcake(p, 46);
      for (let s = 0; s < 10; s++) {
        p.stepCook(0.05, this, null);
      }
      p.packTextures(true);
    } else if (mode === 'bubbles') {
      this.heatLevel = 2;
      this.temp = 174;
      this.unevenness = 0.10;
      const p = new PancakeSim(0.0, 0.01, 7713);
      this.pancakes.push(p);
      this._pourDemoHotcake(p, 47);
      // Cook ~34s: clear matte outer band + glossy uniform cream center with crisp 1.5-3mm domes & holes
      for (let s = 0; s < 34 * 10; s++) {
        p.stepFluid(0.1);
        p.stepCook(0.1, this, null);
      }
      p.packTextures(true);
    } else if (mode === 'flip' || mode === 'card') {
      this.heatLevel = 2;
      this.temp = 172;
      this.unevenness = 0.07; // Wet-cloth tempered -> warm rich kissaten kitsune-iro
      const p = new PancakeSim(0.0, 0.01, 9104);
      this.pancakes.push(p);
      this._pourDemoHotcake(p, 47);
      // Cook first side ~32s to warm reddish-brown kitsune-iro (#9a5823 center, #b97a3c outer)
      for (let s = 0; s < 32 * 10; s++) {
        p.stepFluid(0.1);
        p.stepCook(0.1, this, null);
      }
      p.flipped = true;
      p.flip.rotX = Math.PI;
      p.flipCount = 1;
      p.puffScale = 1.24;
      p.targetPuff = 1.30;
      for (let s = 0; s < 24; s++) {
        p.stepCook(0.1, this, null);
      }
      p.packTextures(true);
    } else if (mode === 'burnt') {
      this.heatLevel = 3;
      this.temp = 218;
      this.unevenness = 1.15; // Strongly uneven high-flame burner scorch -> organic charred mottling
      this.hotAngle = -0.65;
      const p = new PancakeSim(0.02, 0.01, 5509);
      this.pancakes.push(p);
      this._pourDemoHotcake(p, 47);
      // Overcook ~19s on uneven high heat -> organic charred patches + dark mahogany + toasted edge
      for (let s = 0; s < 19 * 10; s++) {
        p.stepFluid(0.1);
        p.stepCook(0.1, this, null);
      }
      p.flipped = true;
      p.flip.rotX = Math.PI;
      p.flipCount = 1;
      p.puffScale = 1.16;
      p.targetPuff = 1.20;
      for (let s = 0; s < 22; s++) {
        p.stepCook(0.1, this, null);
      }
      p.packTextures(true);
    }
  }
}

// ============================================================
// Browning Swatch Grading ("焼き色見本帳")
// ============================================================
export const SWATCH_GRADES = [
  { id: 'raw',           color: '#ecd69b', name: '生',                 note: 'まだ液体です' },
  { id: 'pale',          color: '#d9b073', name: '月の裏側',           note: '遠慮がちな朝' },
  { id: 'ideal',         color: '#a35d27', name: '喫茶店のモーニング', note: '絵本のやつ' },
  { id: 'slightly_dark', color: '#7b4319', name: '日曜の昼',           note: '母の味' },
  { id: 'dark',          color: '#522910', name: 'たくましい',         note: 'キャンプ' },
  { id: 'burnt',         color: '#251812', name: '炭',                 note: '反省' },
  { id: 'mottled',       color: 'radial-gradient(circle at 22% 45%, #5c2e11 0%, transparent 38%), radial-gradient(circle at 64% 62%, #683413 0%, transparent 42%), radial-gradient(circle at 82% 30%, #4d250d 0%, transparent 32%), radial-gradient(circle at 42% 28%, #dfb272 0%, transparent 38%), #b97d3f', name: '月面', note: 'ヒョウ柄' },
];

export function isMidnightHour(date = new Date()) {
  const h = date.getHours();
  return h >= 0 && h < 5; // 午前0時〜4時台
}

export function gradePancake(stats, { isFirstPancake = false, isMidnight = isMidnightHour() } = {}) {
  const { mean = 0, std = 0, maxCook = 0, roundness = 1, isTooBig = false } = stats || {};

  let gradeId = 'ideal';
  if (mean < 0.14) {
    gradeId = 'raw';
  } else if (mean >= 0.78 || (maxCook >= 0.91 && mean >= 0.65)) {
    gradeId = 'burnt';
  } else if (std >= 0.132) {
    gradeId = 'mottled';
  } else if (mean < 0.34) {
    gradeId = 'pale';
  } else if (mean <= 0.63) {
    if (std < 0.112 && roundness >= 0.68) {
      gradeId = 'ideal';
    } else if (std >= 0.112) {
      gradeId = 'mottled';
    } else {
      gradeId = 'slightly_dark';
    }
  } else if (mean < 0.72) {
    gradeId = 'slightly_dark';
  } else {
    gradeId = 'dark';
  }

  const base = SWATCH_GRADES.find((g) => g.id === gradeId) || SWATCH_GRADES[2];
  const goldSeal = gradeId === 'ideal' && std < 0.105 && roundness >= 0.74 && !isTooBig;

  // Numeric score (0..100) for tracking personal best in localStorage
  const meanErr = Math.abs(mean - 0.50);
  const scoreColor = clamp(1 - meanErr / 0.38, 0, 1);
  const scoreEven = clamp(1 - std / 0.18, 0, 1);
  const scoreRound = clamp(roundness, 0, 1);
  let score = Math.round((scoreColor * 0.56 + scoreEven * 0.28 + scoreRound * 0.16) * 100);
  if (gradeId === 'burnt') score = Math.min(score, 15);
  if (gradeId === 'raw') score = Math.min(score, 12);
  if (goldSeal) score = Math.max(score, 90);

  let note = isTooBig ? 'お好み焼きではない' : base.note;
  if (isMidnight) {
    note += '（夜中）';
  }

  return {
    id: base.id,
    name: base.name,
    note,
    color: base.color,
    goldSeal,
    firstPractice: !!isFirstPancake,
    isTooBig: !!isTooBig,
    isMidnight: !!isMidnight,
    score,
    stats,
  };
}

// ============================================================
// Plate & Stack Simulation (お皿・積み上げ・バター・メープルシロップ)
// ============================================================
export const PLATE_WELL_Y = 0.056; // Top surface of ceramic plate floor

let nextPlatedId = 10000;

function downsampleBubbleTo64(src512) {
  const dstN = 64;
  const dst = new Uint8Array(dstN * dstN * 4);
  const step = BUBBLE_GRID / dstN;
  for (let j = 0; j < dstN; j++) {
    const sj = Math.floor((j + 0.5) * step);
    for (let i = 0; i < dstN; i++) {
      const si = Math.floor((i + 0.5) * step);
      const so = (sj * BUBBLE_GRID + si) * 4;
      const doff = (j * dstN + i) * 4;
      dst[doff] = src512[so];
      dst[doff + 1] = src512[so + 1];
      dst[doff + 2] = src512[so + 2];
      dst[doff + 3] = src512[so + 3];
    }
  }
  return dst;
}

// Fast procedural realistic hotcake snapshot for demo stacks (plate / tower / tower50)
function createProceduralPlatedCake(seed, opts = {}) {
  const rng = createRng(seed);
  const N = GRID;
  const len = N * N;

  const targetRadius = opts.radius ?? (0.43 + (rng() - 0.5) * 0.075);
  const targetCook   = opts.cook ?? (0.49 + (rng() - 0.5) * 0.14);
  const mottleAmp    = opts.mottleAmp ?? (0.06 + rng() * 0.055);
  const puffScale    = opts.puffScale ?? (1.22 + (rng() - 0.5) * 0.14);
  const maxH         = opts.maxH ?? (0.86 + (rng() - 0.5) * 0.16);
  const ovalX        = 1.0 + (rng() - 0.5) * 0.09;
  const ovalZ        = 1.0 / ovalX;
  const burntPatch   = !!opts.burnt;

  const texMainData = new Uint8Array(len * 4);
  const texSurfData = new Uint8Array(len * 4);
  const bubbleN = 64;
  const texBubbleData = new Uint8Array(bubbleN * bubbleN * 4);

  let maxR2 = 0.04;
  for (let j = 0; j < N; j++) {
    const lz = ((j + 0.5) / N - 0.5) * GRID_SPAN;
    const v = j / N;
    for (let i = 0; i < N; i++) {
      const lx = ((i + 0.5) / N - 0.5) * GRID_SPAN;
      const u = i / N;

      // Subtle organic hand-poured silhouette wobble
      const ang = Math.atan2(lz, lx);
      const edgeWobble = 1.0
        + 0.032 * Math.sin(ang * 2.0 + seed * 0.13)
        + 0.022 * Math.cos(ang * 3.0 + seed * 0.27)
        + (fbm2D(u * 3.2, v * 3.2, seed + 17, 2) - 0.5) * 0.045;
      const r = Math.hypot(lx * ovalX, lz * ovalZ);
      const effR = targetRadius * edgeWobble;
      const rNorm = r / Math.max(0.1, effR);

      // Plump smooth Bingham-fluid pillow profile matching real poured hotcake
      let h = 0;
      if (rNorm < 1.04) {
        const edgeFall = smoothstep(1.03, 0.72, rNorm);
        const dome = 1.0 - 0.16 * clamp(rNorm * rNorm, 0, 1);
        h = maxH * edgeFall * dome;
        if (h > 0.02 && (lx * lx + lz * lz) > maxR2) {
          maxR2 = lx * lx + lz * lz;
        }
      }

      const cloud = fbm2D(u * 2.2 + 1.3, v * 2.2 + 2.1, seed + 51, 3);
      const detail = fbm2D(u * 4.4 + 4.1, v * 4.4 + 1.9, seed + 93, 2);
      const contact = smoothstep(0.015, 0.042, h);
      const radialBias = 1.03 - 0.06 * clamp(rNorm * rNorm, 0, 1);
      let cookTop = targetCook * radialBias + (cloud - 0.5) * mottleAmp * 2.1 + (detail - 0.5) * mottleAmp;
      if (burntPatch) {
        const hotSpot = fbm2D(u * 3.0 + 0.8, v * 3.0 + 1.7, seed + 211, 3);
        cookTop = clamp(0.76 + (hotSpot - 0.38) * 0.55, 0.45, 0.99);
      }
      cookTop = clamp(cookTop, 0, 1) * contact;
      const cookBot = clamp(cookTop * 0.92 + 0.04, 0, 1) * contact;
      const setVal = h > 0.015 ? 1.0 : 0.0;

      const o = (j * N + i) * 4;
      const hNorm = Math.min(1.0, Math.max(0.0, h / 1.45));
      texMainData[o]     = Math.min(255, Math.max(0, Math.sqrt(hNorm) * 255 + 0.5) | 0);
      texMainData[o + 1] = Math.min(255, Math.max(0, cookBot * 255 + 0.5) | 0);
      texMainData[o + 2] = Math.min(255, Math.max(0, cookTop * 255 + 0.5) | 0);
      texMainData[o + 3] = Math.min(255, Math.max(0, setVal * 255 + 0.5) | 0);

      texSurfData[o]     = 128;
      texSurfData[o + 1] = 128;
      texSurfData[o + 2] = 0; // Dry matte/seared
      texSurfData[o + 3] = 0;
    }
  }

  const domeCenter = smoothstep(0.15, 1.05, maxH);
  const halfT = (0.042 + 0.046 * clamp(maxH, 0.2, 1.45) + 0.014 * domeCenter) * puffScale;

  return {
    id: nextPlatedId++,
    seed,
    texMainData,
    texSurfData,
    texBubbleData,
    bubbleGridSize: bubbleN,
    flipped: true, // Side B (cookB) facing up
    puffScale,
    maxH,
    boundsRadius: Math.sqrt(maxR2),
    halfThickness: halfT,
    thickness: halfT * 2.0,
    offsetX: 0,
    offsetZ: 0,
    rotY: (rng() - 0.5) * Math.PI * 2,
    y: PLATE_WELL_Y + halfT,
    dropT: 1.0,
    dropStartY: 0,
    dropBounceT: 1.0,
  };
}

export class PlateSim {
  constructor() {
    this.stack = [];
    this.butters = [];
    this.syrup = this._createEmptySyrup();
    this.time = 0;
  }

  _createEmptySyrup() {
    // 5 natural drip channels (3-6 varied slim rivulets with distinct lengths & thresholds)
    const configs = [
      { angle: 1.96, threshold: 0.16, maxLength: 0.56, width: 0.0115, speed: 0.34 }, // Front-left long drip reaching plate
      { angle: 1.18, threshold: 0.22, maxLength: 0.36, width: 0.0102, speed: 0.30 }, // Front-right medium-long teardrop
      { angle: 0.48, threshold: 0.28, maxLength: 0.22, width: 0.0090, speed: 0.26 }, // Right side medium-short drip
      { angle: 2.58, threshold: 0.33, maxLength: 0.16, width: 0.0085, speed: 0.24 }, // Left side short delicate drop
      { angle: 5.25, threshold: 0.25, maxLength: 0.44, width: 0.0105, speed: 0.28 }, // Back-right drip (seen on orbit)
    ];
    const drips = configs.map((c) => ({
      angle: c.angle,
      threshold: c.threshold,
      length: 0,
      maxLength: c.maxLength,
      width: c.width,
      speed: c.speed,
    }));
    return {
      pouring: false,
      streamStrength: 0,
      amount: 0,
      pourX: 0,
      pourZ: 0,
      centerX: 0,
      centerZ: 0,
      puddleR: 0,
      platePool: 0,
      drips,
    };
  }

  clearToppings() {
    this.butters = [];
    this.syrup = this._createEmptySyrup();
  }

  // Freeze a real cooked PancakeSim from the pan and add it to the top of the plate stack!
  addCookedPancake(pancakeSim) {
    pancakeSim.packTextures(true);

    // Downsample older pancakes' 512x512 bubble textures to 64x64 to stay fast at 20-50 stack
    if (this.stack.length >= 2) {
      const old = this.stack[this.stack.length - 2];
      if (old.bubbleGridSize > 64) {
        old.texBubbleData = downsampleBubbleTo64(old.texBubbleData);
        old.bubbleGridSize = 64;
        old.needsBubbleResize = true;
      }
    }

    const rng = createRng((pancakeSim.seed ^ (this.stack.length * 2654435761)) >>> 0);
    const halfT = pancakeSim.getWorldThickness() * 0.5;
    const idx = this.stack.length;

    // Gentle organic stacking offset: bottom stays centered, higher layers shift subtly
    let offsetX = 0;
    let offsetZ = 0;
    if (idx > 0) {
      const prev = this.stack[idx - 1];
      offsetX = clamp(prev.offsetX * 0.55 + (rng() - 0.5) * 0.075, -0.095, 0.095);
      offsetZ = clamp(prev.offsetZ * 0.55 + (rng() - 0.5) * 0.075, -0.095, 0.095);
    }

    const baseTopY = this.getStackTopY();
    // Natural cozy stack spacing; lift bottom cake cleanly above plate well so zero z-fighting
    const restY = idx === 0
      ? PLATE_WELL_Y + halfT * 0.99 + 0.007
      : baseTopY + halfT * 0.90;

    const item = {
      id: nextPlatedId++,
      seed: pancakeSim.seed,
      texMainData: new Uint8Array(pancakeSim.texMainData),
      texSurfData: new Uint8Array(pancakeSim.texSurfData),
      texBubbleData: new Uint8Array(pancakeSim.texBubbleData),
      bubbleGridSize: BUBBLE_GRID,
      flipped: pancakeSim.flipped,
      puffScale: pancakeSim.puffScale,
      maxH: pancakeSim.maxH,
      boundsRadius: pancakeSim.boundsRadius,
      halfThickness: halfT,
      thickness: halfT * 2.0,
      offsetX,
      offsetZ,
      rotY: (rng() - 0.5) * 0.65,
      y: restY,
      dropT: 0.0,
      dropStartY: restY + 0.55,
      dropBounceT: 0.0,
      landed: false,
      warmth: 1.0,
    };

    // Previous butter/syrup stay covered underneath (reset active top toppings for the fresh top cake)
    this.clearToppings();
    this.stack.push(item);
    return item;
  }

  getTopCake() {
    return this.stack.length > 0 ? this.stack[this.stack.length - 1] : null;
  }

  getStackTopY() {
    if (this.stack.length === 0) return PLATE_WELL_Y;
    const top = this.stack[this.stack.length - 1];
    return top.y + top.halfThickness * 0.92;
  }

  getStackHeight() {
    return Math.max(0, this.getStackTopY() - PLATE_WELL_Y);
  }

  dropButter() {
    const top = this.getTopCake();
    if (!top) return false;
    // Keep up to 3 butter pats on top
    if (this.butters.length >= 3) {
      this.butters.shift();
    }
    const spread = this.butters.length === 0 ? 0.045 : 0.13;
    const angle = Math.random() * Math.PI * 2;
    const dist = Math.random() * spread;
    const lx = Math.cos(angle) * dist;
    const lz = Math.sin(angle) * dist;

    this.butters.push({
      lx,
      lz,
      rotY: (Math.random() - 0.5) * 0.85,
      fallT: 0,
      fallDuration: 0.34,
      landed: false,
      bounceT: 0,
      melt: 0,
      puddleR: 0.02,
      puddleStrength: 0,
    });
    return true;
  }

  setSyrupPouring(active) {
    this.syrup.pouring = !!active && this.stack.length > 0;
  }

  step(dt, callbacks = {}) {
    this.time += dt;

    // 1. Animate newly plated pancake settling onto stack
    for (let i = 0; i < this.stack.length; i++) {
      const c = this.stack[i];
      if (c.dropT < 1.0) {
        c.dropT = Math.min(1.0, c.dropT + dt / 0.34);
        if (c.dropT >= 1.0 && !c.landed) {
          c.landed = true;
          c.dropBounceT = 0.001;
          if (callbacks.onPlateLand) callbacks.onPlateLand();
        }
      } else if (c.dropBounceT > 0 && c.dropBounceT < 0.55) {
        c.dropBounceT += dt;
      }
    }

    const top = this.getTopCake();
    if (!top) return;

    // 2. Step butter pats falling & melting
    for (let i = 0; i < this.butters.length; i++) {
      const b = this.butters[i];
      if (!b.landed) {
        b.fallT = Math.min(1, b.fallT + dt / b.fallDuration);
        if (b.fallT >= 1) {
          b.landed = true;
          b.bounceT = 0.001;
          if (callbacks.onButterLand) callbacks.onButterLand();
        }
      } else {
        if (b.bounceT > 0 && b.bounceT < 0.45) {
          b.bounceT += dt;
        }
        // Slowly melt over ~16-20 seconds, spreading rich translucent golden sheen
        b.melt = Math.min(1.0, b.melt + dt * 0.052);
        const maxPool = Math.min(top.boundsRadius * 0.78, 0.36);
        b.puddleR = 0.055 + Math.pow(b.melt, 0.68) * (maxPool - 0.055);
        b.puddleStrength = smoothstep(0.02, 0.36, b.melt) * 0.94;
      }
    }

    // 3. Step maple syrup stream, expanding top puddle, and side drips
    const sy = this.syrup;
    const targetStream = sy.pouring ? 1.0 : 0.0;
    sy.streamStrength += (targetStream - sy.streamStrength) * Math.min(1, dt * 12);

    if (sy.pouring) {
      sy.amount = Math.min(1.0, sy.amount + dt * 0.44);
      // Gentle slow swirl around center of top hotcake
      const swirlR = 0.065 * Math.min(1, sy.amount * 1.8);
      sy.pourX = Math.cos(this.time * 1.9) * swirlR;
      sy.pourZ = Math.sin(this.time * 1.5) * swirlR;
      sy.centerX += (sy.pourX * 0.35 - sy.centerX) * Math.min(1, dt * 2.5);
      sy.centerZ += (sy.pourZ * 0.35 - sy.centerZ) * Math.min(1, dt * 2.5);
    }

    const maxPuddleR = top.boundsRadius * 1.04;
    const targetPuddleR = sy.amount > 0.005 ? (0.06 + Math.pow(sy.amount, 0.58) * (maxPuddleR - 0.06)) : 0;
    sy.puddleR += (targetPuddleR - sy.puddleR) * Math.min(1, dt * 5.2);

    // Once puddle reaches near the edge, individual glossy amber drips run down the sides!
    const stackH = Math.max(0.14, this.getStackHeight());
    let bottomHits = 0;
    for (let i = 0; i < sy.drips.length; i++) {
      const d = sy.drips[i];
      if (sy.amount > d.threshold) {
        const excess = clamp((sy.amount - d.threshold) / (1.0 - d.threshold), 0, 1);
        const goalLen = Math.min(stackH * 0.98, d.maxLength * (0.48 + 1.35 * excess));
        if (d.length < goalLen) {
          d.length = Math.min(goalLen, d.length + d.speed * dt * (sy.pouring ? 1.45 : 0.65));
        }
        if (d.length >= stackH * 0.78) bottomHits++;
      }
    }
    if (bottomHits > 0) {
      const targetPlatePool = Math.min(1.0, (bottomHits / sy.drips.length) * sy.amount * 1.35);
      sy.platePool += (targetPlatePool - sy.platePool) * Math.min(1, dt * 1.6);
    }
  }

  // Build demo plate scenes: 'plate' (3 stacked + butter + syrup), 'tower' (20 stacked), 'tower50' (50 stacked)
  setupDemo(mode) {
    this.stack = [];
    this.clearToppings();

    const count = mode === 'tower50' ? 50 : mode === 'tower' ? 20 : 3;
    const rng = createRng(mode === 'tower' ? 202620 : mode === 'tower50' ? 505050 : 30303);

    let prevX = 0;
    let prevZ = 0;
    for (let i = 0; i < count; i++) {
      const isBurntEaster = (count >= 20 && i === 11); // One cheeky charred hotcake tucked in the 20-stack!
      const isLighter = (count >= 20 && (i === 4 || i === 15));
      const cake = createProceduralPlatedCake(8100 + i * 371 + count * 17, {
        radius: 0.44 + (rng() - 0.5) * 0.055,
        cook: isLighter ? 0.34 : 0.47 + (rng() - 0.5) * 0.13,
        maxH: 0.88 + (rng() - 0.5) * 0.14,
        puffScale: 1.24 + (rng() - 0.5) * 0.10,
        burnt: isBurntEaster,
      });

      if (i === 0) {
        cake.offsetX = 0;
        cake.offsetZ = 0;
        cake.y = PLATE_WELL_Y + cake.halfThickness * 0.99 + 0.007;
      } else {
        const prev = this.stack[i - 1];
        const driftLimit = count > 10 ? 0.070 : 0.052;
        prevX = clamp(prevX * 0.52 + (rng() - 0.5) * 0.062, -driftLimit, driftLimit);
        prevZ = clamp(prevZ * 0.52 + (rng() - 0.5) * 0.062, -driftLimit, driftLimit);
        cake.offsetX = prevX;
        cake.offsetZ = prevZ;
        cake.y = prev.y + prev.halfThickness * 0.93 + cake.halfThickness * 0.90;
      }
      cake.dropT = 1.0;
      cake.landed = true;
      cake.dropBounceT = 1.0;
      this.stack.push(cake);
    }

    // Top with nicely melting butter pat & glistening amber maple syrup puddle + side drips!
    const top = this.getTopCake();
    if (top) {
      const butterMelt = mode === 'plate' ? 0.62 : 0.52;
      this.butters.push({
        lx: 0.02,
        lz: -0.015,
        rotY: 0.34,
        fallT: 1.0,
        fallDuration: 0.34,
        landed: true,
        bounceT: 1.0,
        melt: butterMelt,
        puddleR: 0.065 + Math.pow(butterMelt, 0.62) * (Math.min(top.boundsRadius * 0.80, 0.35) - 0.065),
        puddleStrength: 0.96,
      });

      const sy = this.syrup;
      sy.amount = mode === 'plate' ? 0.80 : 0.68;
      sy.puddleR = top.boundsRadius * 0.84;
      sy.centerX = -0.01;
      sy.centerZ = 0.015;
      const stackH = Math.max(0.2, this.getStackHeight());
      for (let i = 0; i < sy.drips.length; i++) {
        const d = sy.drips[i];
        const excess = clamp((sy.amount - d.threshold) / (1.0 - d.threshold), 0, 1);
        // Preserve distinct varied lengths across drips (long reaching plate, medium, and short tears)
        const scale = i === 0 ? 1.05 : (0.55 + 0.58 * excess);
        d.length = Math.min(stackH * 0.96, d.maxLength * scale);
      }
      sy.platePool = mode === 'plate' ? 0.62 : 0.25;
    }
  }
}
