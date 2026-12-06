// CPU simulation for Pan thermal dynamics, Bingham-fluid hotcake batter,
// cooking/browning/bubbles/craters, 3D flip physics, and Leidenfrost water droplets.

export const GRID = 160;
export const BUBBLE_GRID = 512; // High-res 512x512 map for crisp circular bubble domes & sharp pinhole craters
export const GRID_SPAN = 1.84; // Local world span per pancake (pan inner radius = 1.0)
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

    this.wetA.fill(1.0);
    this.wetB.fill(1.0);

    // Precompute per-pancake smooth large-scale cloud-like browning mottle (no grainy high-freq noise!)
    for (let j = 0; j < N; j++) {
      const v = j / N;
      for (let i = 0; i < N; i++) {
        const u = i / N;
        const idx = j * N + i;
        const macro = fbm2D(u * 2.1 + 1.2, v * 2.1 + 2.7, this.seed, 3);
        const cloud = fbm2D(u * 4.4 + 6.1, v * 4.4 + 3.4, this.seed + 77, 2);
        // Smooth gentle cloud-like variation ~0.90..1.10
        this.mottle[idx] = 0.89 + 0.14 * macro + 0.08 * cloud;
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
    this.isFlowing = true;
    this.dirtyTextures = true;
    this.frameCounter = 0;

    this.texMainData = new Uint8Array(len * 4);
    this.texSurfData = new Uint8Array(len * 4);
    this.texBubbleData = new Uint8Array(bLen * 4);
    this.packTextures();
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

  // Pour fresh batter at world coordinates (wx, wz)
  pourAt(wx, wz, amount) {
    const { gx, gz } = this.worldToGrid(wx, wz);
    const nozzleR = 7.2; // Smooth generous ladle stream on 160x160 grid
    const rCeil = Math.ceil(nozzleR * 2.0);
    const i0 = Math.max(2, Math.floor(gx - rCeil));
    const i1 = Math.min(GRID - 3, Math.ceil(gx + rCeil));
    const j0 = Math.max(2, Math.floor(gz - rCeil));
    const j1 = Math.min(GRID - 3, Math.ceil(gz + rCeil));
    const inv2Sigma = 1 / (2 * nozzleR * nozzleR);

    for (let j = j0; j <= j1; j++) {
      const dz = j - gz;
      for (let i = i0; i <= i1; i++) {
        const dx = i - gx;
        const d2 = dx * dx + dz * dz;
        const w = Math.exp(-d2 * inv2Sigma);
        if (w < 0.008) continue;

        const { wx: cwX, wz: cwZ } = this.gridToWorld(i, j);
        if (cwX * cwX + cwZ * cwZ > (PAN_INNER_RADIUS - 0.02) ** 2) continue;

        const idx = j * GRID + i;
        const add = amount * w;
        const prevH = this.h[idx];
        const nextH = Math.min(1.42, prevH + add);
        this.h[idx] = nextH;

        if (nextH > 0.01) {
          const freshFrac = add / nextH;
          this.set[idx] *= (1 - freshFrac * 0.72);
          if (!this.flipped) {
            this.wetA[idx] = Math.min(1, this.wetA[idx] + freshFrac * 0.9);
          } else {
            this.wetB[idx] = Math.min(1, this.wetB[idx] + freshFrac * 0.9);
          }
        }
      }
    }

    this.isFlowing = true;
    this.dirtyTextures = true;
  }

  // Isotropic 8-neighbor Bingham-fluid spread (distance-corrected so circles stay truly round!)
  stepFluid(dt) {
    if (!this.isFlowing || this.flip.active) return;

    const N = GRID;
    const h = this.h;
    const hNext = this.hNext;
    const set = this.set;
    const wetA = this.wetA;
    const wetB = this.wetB;

    const substeps = 2;
    const subDt = Math.min(dt, 1 / 30) / substeps;
    const flowRate = 28.0 * subDt;
    const maxPanR2 = (PAN_INNER_RADIUS - 0.015) ** 2;

    // 8-neighbor isotropic stencil: (offset, weight, dist)
    // Exact isotropic Laplacian weights: cardinal 1.0 (dist 1), diagonal 0.5 (dist sqrt(2))
    const SQRT2 = 1.41421356;
    const offsets = [-1, 1, -N, N, -N - 1, -N + 1, N - 1, N + 1];
    const weights = [1.0, 1.0, 1.0, 1.0, 0.5, 0.5, 0.5, 0.5];
    const dists   = [1.0, 1.0, 1.0, 1.0, SQRT2, SQRT2, SQRT2, SQRT2];

    let maxDelta = 0;

    for (let s = 0; s < substeps; s++) {
      hNext.set(h);

      for (let j = 2; j < N - 2; j++) {
        const row = j * N;
        const lz = ((j + 0.5) / N - 0.5) * GRID_SPAN;
        const wz = this.cz + (this.flipped ? -lz : lz);
        const wz2 = wz * wz;

        for (let i = 2; i < N - 2; i++) {
          const idx = row + i;
          const hc = h[idx];
          if (hc < 0.004) continue;

          const lx = ((i + 0.5) / N - 0.5) * GRID_SPAN;
          const wx = this.cx + lx;
          if (wx * wx + wz2 > maxPanR2) continue;

          const sc = set[idx];
          if (sc > 0.88) continue;

          let outFlux = 0;

          for (let k = 0; k < 8; k++) {
            const nIdx = idx + offsets[k];
            const hn = h[nIdx];
            const dh = hc - hn;
            if (dh <= 0.0008) continue;

            // Pan circular wall containment
            const ni = nIdx % N;
            const nj = (nIdx - ni) / N;
            const nlx = ((ni + 0.5) / N - 0.5) * GRID_SPAN;
            const nlz = ((nj + 0.5) / N - 0.5) * GRID_SPAN;
            const nwx = this.cx + nlx;
            const nwz = this.cz + (this.flipped ? -nlz : nlz);
            if (nwx * nwx + nwz * nwz > maxPanR2) continue;

            const sAvg = 0.5 * (sc + set[nIdx]);
            const dist = dists[k];
            const slope = dh / dist;

            // Plump subtly domed interior + steep rounded edge lip
            const edgePin = hn < 0.09 ? 0.068 * (1 - hn / 0.09) : 0.0;
            const tau = 0.0052 + edgePin + 0.30 * sAvg * sAvg;
            const excess = slope - tau;
            if (excess <= 0) continue;

            const flux = Math.min(dh * 0.088, excess * flowRate * weights[k]);
            hNext[nIdx] += flux;
            outFlux += flux;

            if (hn < 0.025) {
              wetA[nIdx] = Math.max(wetA[nIdx], wetA[idx]);
              wetB[nIdx] = Math.max(wetB[nIdx], wetB[idx]);
              set[nIdx] = Math.min(set[nIdx], sc);
            }
          }

          if (outFlux > 0) {
            const clampedOut = Math.min(outFlux, hc * 0.72);
            hNext[idx] -= clampedOut;
            if (clampedOut > maxDelta) maxDelta = clampedOut;
          }
        }
      }

      h.set(hNext);
    }

    if (maxDelta < 0.00014) {
      this.isFlowing = false;
    }
    this.dirtyTextures = true;
  }

  // Thermal cooking, browning, drying, and realistic bubble/crater lifecycle
  stepCook(dt, panSim, onBubblePop) {
    if (!this.cookedOnPan || this.flip.active) return;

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

    const bubbleCandidates = [];

    for (let j = 1; j < N - 1; j++) {
      const row = j * N;
      const lz = ((j + 0.5) / N - 0.5) * GRID_SPAN;
      const wz = this.cz + (this.flipped ? -lz : lz);

      for (let i = 1; i < N - 1; i++) {
        const idx = row + i;
        const hc = h[idx];
        if (hc < 0.018) continue;

        const lx = ((i + 0.5) / N - 0.5) * GRID_SPAN;
        const wx = this.cx + lx;
        const r2 = lx * lx + lz * lz;
        if (r2 > maxR2) maxR2 = r2;

        activeCells++;
        volSum += hc;
        if (hc > maxH) maxH = hc;

        const T = panSim.getTempAt(wx, wz);

        // Thin outer band heats and dries noticeably faster -> crisp matte dry ring moves inward!
        const rNorm = Math.sqrt(r2) / Math.max(0.25, this.boundsRadius);
        const edgeProx = smoothstep(0.55, 0.98, rNorm);
        const thinBoost = 1.0 + 1.85 * edgeProx;

        if (T > 80) {
          const setRate = ((T - 80) / 92) * 0.022 * thinBoost;
          set[idx] = Math.min(1.0, set[idx] + setRate * dt);
        }

        const sc = set[idx];

        if (T > 90) {
          wetDown[idx] = Math.max(0.0, wetDown[idx] - ((T - 85) / 85) * 0.16 * dt);
        }

        // Upward surface dries progressively from the edge inward with unmistakable matte-vs-glossy contrast
        const organicWave = (mottle[idx] - 1.0) * 0.28;
        const dryLo = 0.22 + 0.42 * (1.0 - edgeProx) + organicWave;
        const dryHi = dryLo + 0.12;
        const targetWetUp = 1.0 - smoothstep(dryLo, dryHi, sc);
        if (wetUp[idx] > targetWetUp) {
          wetUp[idx] = Math.max(targetWetUp, wetUp[idx] - 0.30 * dt);
        }

        // Pan contact: flat contact almost right to the very edge (only outer 2-3% curved rim stays unbrowned!)
        const contact = smoothstep(0.015, 0.064, hc);
        if (T > 105 && contact > 0.01) {
          const normT = Math.max(0, (T - 100) / 100);
          const maillard = Math.pow(normT, 2.35) * 0.024;
          // Smooth radial gradient: rich calm center (#a8652a) -> lighter warm tan periphery (#c48a4c)
          const centerBias = 1.14 - 0.34 * clamp(rNorm * rNorm, 0, 1);
          const rate = maillard * contact * centerBias * mottle[idx];
          const curC = cookDown[idx];
          const damp = curC > 0.78 ? 0.56 : 1.0;
          cookDown[idx] = Math.min(1.0, curC + rate * damp * dt);
        }

        setSum += sc;
        cookDownSum += cookDown[idx];
        cookUpSum += cookUp[idx];
        if (cookDown[idx] > maxCook) maxCook = cookDown[idx];
        if (cookUp[idx] > maxCook) maxCook = cookUp[idx];

        // Bubble candidate region on upward uncooked face
        if (hc > 0.14 && sc > 0.16 && sc < 0.78 && wetUp[idx] > 0.05 && cookUp[idx] < 0.16) {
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
    if (activeCells > 0) {
      this.meanSet = setSum / activeCells;
      this.meanCookDown = cookDownSum / activeCells;
      this.meanCookUp = cookUpSum / activeCells;
    }
    this.maxCookAny = maxCook;

    // Spawn realistic bubbles (crisp glossy cream domes that burst into sharp round holes on 512x512 map)
    const maxBubbles = 190;
    const tempDrive = clamp((panSim.temp - 110) / 70, 0, 1.5);
    if (bubbleCandidates.length > 0 && tempDrive > 0.05 && this.bubbles.length < maxBubbles) {
      const spawnRate = Math.min(9, (bubbleCandidates.length / 420) * 3.6 * tempDrive);
      this.bubbleSpawnAcc += spawnRate * dt;
      const scaleToB = BUBBLE_GRID / N;

      while (this.bubbleSpawnAcc >= 1.0 && this.bubbles.length < maxBubbles) {
        this.bubbleSpawnAcc -= 1.0;
        const pick = bubbleCandidates[Math.floor(this.rng() * bubbleCandidates.length)];
        const gi = pick % N;
        const gj = (pick - gi) / N;
        const bi = Math.min(BUBBLE_GRID - 4, Math.max(3, Math.round((gi + this.rng() - 0.5) * scaleToB)));
        const bj = Math.min(BUBBLE_GRID - 4, Math.max(3, Math.round((gj + this.rng() - 0.5) * scaleToB)));

        if (craterUp[bj * BUBBLE_GRID + bi] > 0.15) continue;
        let tooClose = false;
        for (let b = 0; b < this.bubbles.length; b++) {
          const ob = this.bubbles[b];
          if (ob.side !== this.flipped) continue;
          const dx = ob.bi - bi;
          const dy = ob.bj - bj;
          if (dx * dx + dy * dy < 180.0) {
            tooClose = true;
            break;
          }
        }
        if (tooClose) continue;

        // Radii on 512x512 grid (~330px across ~120mm pancake => 1px ~ 0.36mm):
        // Unpopped domes: radius 3.8..8.2px (2.7..5.9mm), popped holes: 0.66x -> 1.8..3.9mm diameter!
        const bigRoll = this.rng();
        const radius = bigRoll > 0.70
          ? 6.0 + this.rng() * 2.4
          : 3.6 + this.rng() * 2.4;

        this.bubbles.push({
          gi,
          gj,
          bi,
          bj,
          side: this.flipped,
          radius,
          age: 0,
          popAge: 3.2 + this.rng() * 5.8, // Keep generous gleaming cream domes alongside popped holes
          popped: false,
          collapseT: 0,
        });
      }
    }

    this.updateBubbles(dt, onBubblePop);
    this.dirtyTextures = true;
  }

  updateBubbles(dt, onBubblePop) {
    const N = GRID;
    const BN = BUBBLE_GRID;
    const set = this.set;

    this.domeA.fill(0);
    this.domeB.fill(0);

    for (let b = this.bubbles.length - 1; b >= 0; b--) {
      const bub = this.bubbles[b];
      const dMap = bub.side ? this.domeB : this.domeA;
      const cMap = bub.side ? this.craterB : this.craterA;
      const centerIdx = bub.gj * N + bub.gi;

      if (!bub.popped) {
        bub.age += dt;
        const growP = smoothstep(0, bub.popAge, bub.age);

        // Smooth taut hemispherical cream dome (0..1) on 512x512 map
        const r = bub.radius * (0.45 + 0.55 * Math.pow(growP, 0.5));
        const rCeil = Math.ceil(r + 1);
        const domeAmp = 0.95 * Math.sin(growP * Math.PI * 0.5);

        for (let dy = -rCeil; dy <= rCeil; dy++) {
          const yy = bub.bj + dy;
          if (yy < 1 || yy >= BN - 1) continue;
          for (let dx = -rCeil; dx <= rCeil; dx++) {
            const xx = bub.bi + dx;
            if (xx < 1 || xx >= BN - 1) continue;
            const dist = Math.sqrt(dx * dx + dy * dy);
            if (dist >= r) continue;
            const norm = dist / r;
            const dome = Math.sqrt(Math.max(0, 1 - norm * norm)) * domeAmp;
            const idx = yy * BN + xx;
            if (dome > dMap[idx]) dMap[idx] = dome;
          }
        }

        if (bub.age >= bub.popAge) {
          bub.popped = true;
          bub.collapseT = 0;

          if (bub.side) this.totalPoppedB++;
          else this.totalPoppedA++;

          if (onBubblePop) onBubblePop(bub.radius * 0.35);

          // Imprint crisp circular hole with steep wall on 512x512 map (diameter ~1.5..4.0mm)
          const localSet = set[centerIdx];
          if (localSet >= 0.20) {
            const strength = clamp((localSet - 0.14) / 0.36, 0.58, 1.0);
            const cr = clamp(bub.radius * 0.68, 2.2, 5.2);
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
                // Crisp steep circular pinhole (flat deep floor inside norm < 0.65, sharp wall 0.65..1.0)
                const depth = smoothstep(1.0, 0.52, norm) * strength;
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

  evaluateBrowning() {
    const N = GRID;
    const cookFace = this.flipped ? this.cookB : this.cookA;
    let sum = 0;
    let sumSq = 0;
    let count = 0;
    for (let k = 0; k < N * N; k++) {
      if (this.h[k] > 0.20) {
        const c = cookFace[k];
        sum += c;
        sumSq += c * c;
        count++;
      }
    }
    if (count === 0) return { mean: 0, std: 0, area: this.area };
    const mean = sum / count;
    const std = Math.sqrt(Math.max(0, sumSq / count - mean * mean));
    return { mean, std, area: this.area };
  }

  packTextures() {
    const N = GRID;
    const len = N * N;
    const main = this.texMainData;
    const surf = this.texSurfData;
    const h = this.h;
    const cA = this.cookA;
    const cB = this.cookB;
    const st = this.set;
    const wA = this.wetA;
    const wB = this.wetB;

    for (let k = 0; k < len; k++) {
      const o = k * 4;
      main[o]     = Math.min(255, Math.max(0, (h[k] / 1.45) * 255 + 0.5) | 0);
      main[o + 1] = Math.min(255, Math.max(0, cA[k] * 255 + 0.5) | 0);
      main[o + 2] = Math.min(255, Math.max(0, cB[k] * 255 + 0.5) | 0);
      main[o + 3] = Math.min(255, Math.max(0, st[k] * 255 + 0.5) | 0);

      surf[o]     = 128;
      surf[o + 1] = 128;
      surf[o + 2] = Math.min(255, Math.max(0, wA[k] * 255 + 0.5) | 0);
      surf[o + 3] = Math.min(255, Math.max(0, wB[k] * 255 + 0.5) | 0);
    }

    const bLen = BUBBLE_GRID * BUBBLE_GRID;
    const bub = this.texBubbleData;
    const dA = this.domeA;
    const cA2 = this.craterA;
    const dB = this.domeB;
    const cB2 = this.craterB;
    for (let k = 0; k < bLen; k++) {
      const o = k * 4;
      bub[o]     = Math.min(255, Math.max(0, dA[k] * 255 + 0.5) | 0);
      bub[o + 1] = Math.min(255, Math.max(0, cA2[k] * 255 + 0.5) | 0);
      bub[o + 2] = Math.min(255, Math.max(0, dB[k] * 255 + 0.5) | 0);
      bub[o + 3] = Math.min(255, Math.max(0, cB2[k] * 255 + 0.5) | 0);
    }

    this.dirtyTextures = false;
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
    // Natural organic gas burner heat distribution (asymmetric hot-spot + gentle radial falloff, NO bullseye hole)
    const hotX = Math.cos(this.hotAngle) * 0.24;
    const hotZ = Math.sin(this.hotAngle) * 0.24;
    const distHot = Math.hypot(wx - hotX, wz - hotZ);
    const hotSpot = Math.exp(-(distHot * distHot) / 0.28) - 0.35;
    const dirBias = (wx * Math.cos(this.hotAngle) + wz * Math.sin(this.hotAngle)) * 0.62;
    const edgeCool = -smoothstep(0.60, 1.0, r) * 0.36;
    const delta = (hotSpot * 32 + dirBias * 26 + edgeCool * 20) * this.unevenness;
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

    target.pourAt(wx, wz, 4.4 * dt);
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
    for (let i = 0; i < this.pancakes.length; i++) {
      const p = this.pancakes[i];
      p.stepFlip(dt, callbacks.onLand);
      p.stepFluid(dt);
      p.stepCook(cookDt, this, callbacks.onBubblePop);

      p.frameCounter++;
      if (p.dirtyTextures && (p.isFlowing || (p.frameCounter & 1) === 0)) {
        p.packTextures();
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

  // Helper to pour a generous, plump, ~45% pan-diameter cafe hotcake for demos
  _pourDemoHotcake(p, steps = 162) {
    const dt = 1 / 30;
    for (let s = 0; s < steps; s++) {
      const a = s * 0.27;
      // Gentle spiral so batter forms a smooth ~45% pan-diameter plump pillow
      const rad = 0.03 + 0.115 * (s / steps);
      p.pourAt(p.cx + Math.cos(a) * rad, p.cz + Math.sin(a) * rad, 4.9 * dt);
      p.stepFluid(dt);
    }
    for (let s = 0; s < 115; s++) {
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
      this._pourDemoHotcake(p, 162);
      for (let s = 0; s < 10; s++) {
        p.stepCook(0.05, this, null);
      }
      p.packTextures();
    } else if (mode === 'bubbles') {
      this.heatLevel = 2;
      this.temp = 174;
      this.unevenness = 0.10;
      const p = new PancakeSim(0.0, 0.01, 7713);
      this.pancakes.push(p);
      this._pourDemoHotcake(p, 164);
      // Cook ~30s: clear matte outer band (~30%) + wet glossy center with gleaming cream domes & crisp holes
      for (let s = 0; s < 30 * 10; s++) {
        p.stepFluid(0.1);
        p.stepCook(0.1, this, null);
      }
      p.packTextures();
    } else if (mode === 'flip') {
      this.heatLevel = 2;
      this.temp = 172;
      this.unevenness = 0.07; // Wet-cloth tempered -> calm even kissaten kitsune-iro
      const p = new PancakeSim(0.0, 0.01, 9104);
      this.pancakes.push(p);
      this._pourDemoHotcake(p, 165);
      // Cook first side ~50s to calm rich kitsune-iro (#a8652a center, #c48a4c outer)
      for (let s = 0; s < 50 * 10; s++) {
        p.stepFluid(0.1);
        p.stepCook(0.1, this, null);
      }
      p.flipped = true;
      p.flip.rotX = Math.PI;
      p.flipCount = 1;
      p.puffScale = 1.24;
      p.targetPuff = 1.30;
      for (let s = 0; s < 26; s++) {
        p.stepCook(0.1, this, null);
      }
      p.packTextures();
    } else if (mode === 'burnt') {
      this.heatLevel = 3;
      this.temp = 218;
      this.unevenness = 1.15; // Strongly uneven high-flame burner scorch -> organic charred mottling
      this.hotAngle = -0.65;
      const p = new PancakeSim(0.02, 0.01, 5509);
      this.pancakes.push(p);
      this._pourDemoHotcake(p, 164);
      // Overcook ~34s on uneven high heat -> organic charred patches + dark mahogany + toasted edge
      for (let s = 0; s < 34 * 10; s++) {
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
      p.packTextures();
    }
  }
}
