// 筆のエンジン
// 考え方：
//  ・線の本体は「傾いただ円の穂先」を 0.6px きざみで押していって塗る（筆圧で大きさが変わる）
//  ・毛（bristle）は本体の質感だけを担当。墨が減ると毛の筋にそって白く彫る（かすれ）
//  ・1画ぶんは strokeCanvas に描き、離したら下地（baseCanvas）へ重ねる。重なった所は少し濃くなる
//  ・とめ／はらいは、離したあとも少しだけ筆を動かして描く（coast）

const PAPER_W = 484; // 半紙の内部の幅（242:333 の 2倍）
const PAPER_H = 666;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;

function mulberry32(seed) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// なめらかな 1次元ノイズ（毛の筋がしばらく続くように）
function makeNoise1D(rng) {
  const N = 256;
  const v = new Float32Array(N);
  for (let i = 0; i < N; i++) v[i] = rng() * 2 - 1;
  return (x) => {
    const i = Math.floor(x);
    const f = x - i;
    const a = v[i & 255];
    const b = v[(i + 1) & 255];
    const t = f * f * (3 - 2 * f);
    return a + (b - a) * t;
  };
}

// 穂先の傾き（筆先が左上、腹が右下。縦画が横画より少し太くなる角度）
const TIP_ANGLE = 1.0;

export class BrushEngine {
  constructor(options = {}) {
    this.paperW = options.paperW || PAPER_W;
    this.paperH = options.paperH || PAPER_H;
    this.color = options.color || [18, 16, 15];
    this.isSensei = !!options.isSensei;
    this.seed = options.seed || 505;
    this.rng = mulberry32(this.seed);

    const dpr = Math.min(2, Math.max(window.devicePixelRatio || 1, 1.5));
    this.bufferScale = dpr;
    const mk = (w, h, s) => {
      const c = document.createElement('canvas');
      c.width = Math.round(w * s);
      c.height = Math.round(h * s);
      const ctx = c.getContext('2d');
      ctx.scale(s, s);
      return [c, ctx];
    };
    // 表示用（下地＋書いている画）
    [this.inkCanvas, this.inkCtx] = mk(this.paperW, this.paperH, dpr);
    // 書き終えた画がたまる下地
    [this.baseCanvas, this.baseCtx] = mk(this.paperW, this.paperH, dpr);
    // いま書いている1画
    [this.strokeCanvas, this.strokeCtx] = mk(this.paperW, this.paperH, dpr);
    // いま書いている画の「かすれ・濃淡の筋」（あとで本体から引く）
    [this.dryCanvas, this.dryCtx] = mk(this.paperW, this.paperH, dpr);
    // 本体−筋 を合わせた1画（表示と下地への重ね用）
    [this.mixCanvas, this.mixCtx] = mk(this.paperW, this.paperH, dpr);
    // にじみ（低解像度。拡大するとぼけて、線のまわりに薄い輪ができる）
    this.bleedScale = 1 / 3;
    [this.bleedCanvas, this.bleedCtx] = mk(this.paperW, this.paperH, this.bleedScale);

    this.mode = 'large';
    this.ink = this.isSensei ? 1 : 0.9; // 筆が含んでいる墨（0〜1）
    this.darkness = this.isSensei ? 0.96 : 0.84; // 墨の濃さ（すると上がる）

    this.isDown = false;
    this.isCoasting = false;
    this.coastKind = 'none';
    this.pressure = 0;
    this.speed = 0;
    this.lastDryness = 0;
    this.pointerPressure = null;
    this.isPen = false;

    this.queue = []; // まだ筆が通っていないポインタの点
    this.analytics = this._emptyAnalytics();
    this._rebuildBristles();
    this._dirty = true;
  }

  _emptyAnalytics() {
    return {
      strokeCount: 0,
      totalDistance: 0,
      firstStrokeTime: null,
      lastStrokeTime: null,
      speedSum: 0,
      speedSamples: 0,
      maxSpeed: 0,
      bristleTotalSegments: 0,
      bristleSkippedSegments: 0,
      pools: [],
      overflowPoints: [],
      haraiCount: 0,
      tomeCount: 0,
    };
  }

  _rebuildBristles() {
    const rng = mulberry32(this.seed + (this.mode === 'large' ? 11 : 73));
    const n = this.mode === 'large' ? 56 : 26;
    this.bristles = [];
    for (let i = 0; i < n; i++) {
      this.bristles.push({
        o: (rng() * 2 - 1) * 0.85, // 穂先の幅の中での位置（-1〜1）
        cap: 0.55 + rng() * 0.65, // 墨の持ちやすさ
        w: 0.6 + rng() * 1.3, // 毛の太さ
        tone: 0.03 + rng() * 0.05, // 薄い筋の濃さ（墨の濃淡）
        toneOn: rng() < 0.12,
        rank: 0,
        segs: [],
        phase: rng() * 200,
        noise: makeNoise1D(rng),
        px: 0,
        py: 0,
        has: false,
      });
    }
    // かすれやすさの順位（ふちの毛ほど先に乾く）
    for (const b of this.bristles) b.rank = clamp(rng() - (Math.abs(b.o) > 0.6 ? 0.18 : 0), 0, 1);
    this.edgeNoise = makeNoise1D(rng);
  }

  _radiusBounds() {
    if (this.isSensei) return { minR: this.paperW * 0.003, maxR: this.paperW * 0.02 };
    if (this.mode === 'small') return { minR: this.paperW * 0.0018, maxR: this.paperW * 0.011 };
    return { minR: this.paperW * 0.0035, maxR: this.paperW * 0.036 };
  }

  setMode(mode) {
    if ((mode !== 'large' && mode !== 'small') || mode === this.mode) return;
    this.mode = mode;
    this._rebuildBristles();
  }

  dipInk() {
    this.ink = 1;
  }

  grindInk(amount) {
    this.darkness = clamp(this.darkness + amount, 0.5, 1);
    return this.darkness;
  }

  clear() {
    for (const ctx of [this.inkCtx, this.baseCtx, this.strokeCtx, this.dryCtx, this.mixCtx, this.bleedCtx]) {
      ctx.clearRect(0, 0, this.paperW, this.paperH);
    }
    this.isDown = false;
    this.isCoasting = false;
    this.queue = [];
    this.analytics = this._emptyAnalytics();
    this._dirty = true;
  }

  // ---------- 入力 ----------
  beginStroke(x, y, opts = {}) {
    if (this.isDown || this.isCoasting) this._commitStroke();
    this.isDown = true;
    this.isCoasting = false;
    this.coastKind = 'none';
    this.isPen = opts.pointerType === 'pen';
    this.pointerPressure =
      typeof opts.pressure === 'number' && (this.isPen || this.isSensei) && opts.pressure > 0
        ? clamp(opts.pressure, 0.04, 1)
        : null;

    this.bx = x;
    this.by = y;
    this.tx = x;
    this.ty = y;
    this.queue = [];
    this.hist = [{ x, y, t: performance.now() }];
    this.vx = 0;
    this.vy = 0;
    this.speed = 0;
    this.age = 0;
    this.dist = 0;
    this.carveDir = undefined;
    this.dwell = 0;
    this.pool = null;
    this.pressure = this.pointerPressure !== null ? this.pointerPressure * 0.6 : 0.35;
    // 入筆の「とん」：最初に少しだけ右下へ押し込む
    this.entryOff = 0;
    this.strokeWet = this.ink; // この画を書き始めたときの墨の多さ（にじみの量）
    this.strokeCtx.clearRect(0, 0, this.paperW, this.paperH);
    this.dryCtx.clearRect(0, 0, this.paperW, this.paperH);
    for (const b of this.bristles) b.segs = [];

    const now = performance.now();
    const a = this.analytics;
    a.strokeCount++;
    if (a.firstStrokeTime === null) a.firstStrokeTime = now;
    a.lastStrokeTime = now;

    this._stampRun(x, y, x, y, this.pressure, this.pressure, 0);
    this._dirty = true;
  }

  moveStroke(x, y, opts = {}) {
    if (!this.isDown) return;
    if (typeof opts.pressure === 'number' && opts.pressure > 0 && (opts.pointerType === 'pen' || this.isSensei)) {
      this.isPen = opts.pointerType === 'pen';
      this.pointerPressure = clamp(opts.pressure, 0.04, 1);
    }
    const now = performance.now();
    this.hist.push({ x, y, t: now });
    while (this.hist.length > 4 && now - this.hist[0].t > 90) this.hist.shift();
    const last = this.queue.length ? this.queue[this.queue.length - 1] : { x: this.tx, y: this.ty };
    if (Math.hypot(x - last.x, y - last.y) > 0.15) this.queue.push({ x, y });
  }

  endStroke() {
    if (!this.isDown) return;
    // 残っている点まで目標を進めておく
    if (this.queue.length) {
      const q = this.queue[this.queue.length - 1];
      this.tx = q.x;
      this.ty = q.y;
      this.queue = [];
    }
    this.isDown = false;
    this.isCoasting = true;
    this.coastT = 0;
    this.coastP0 = this.pressure;
    // 離す直前のポインタの速さ（人の手の勢い）。先生の自動筆は筆の速さを使う
    let sp = Math.hypot(this.vx, this.vy);
    let ex = this.vx;
    let ey = this.vy;
    if (!this.isSensei && this.hist.length >= 2) {
      const now = performance.now();
      const h0 = this.hist[0];
      const h1 = this.hist[this.hist.length - 1];
      const span = Math.max(16, now - h0.t);
      ex = (h1.x - h0.x) / (span / 1000);
      ey = (h1.y - h0.y) / (span / 1000);
      sp = Math.hypot(ex, ey);
      // 止まってから離した＝とめ（重い端末でもイベントの間隔を基準に判定）
      const avgGap = (h1.t - h0.t) / Math.max(1, this.hist.length - 1);
      if (now - h1.t > Math.max(70, avgGap * 1.6)) sp = 0;
      else {
        const sp2 = Math.hypot(h1.x - h0.x, h1.y - h0.y) / (Math.max(16, h1.t - h0.t) / 1000);
        ex *= sp2 / Math.max(1, sp);
        ey *= sp2 / Math.max(1, sp);
        sp = sp2;
      }
    }
    const a = this.analytics;
    a.lastStrokeTime = performance.now();
    if (sp > 200 && this.age > 0.06) {
      // はらい・はね：筆は勢いのまま進みながら、ふっと持ち上がる
      this.coastKind = 'harai';
      this.coastDur = clamp(0.09 + sp / 9000, 0.09, 0.17);
      // 筆は手より少し遅れているので、その分も進ませる
      const k = clamp(sp / Math.max(1, Math.hypot(this.vx, this.vy) || sp), 0.6, 1.6);
      this.cvx = ex;
      this.cvy = ey;
      this.coastDur *= k > 1.3 ? 1.1 : 1;
      a.haraiCount++;
    } else {
      // とめ：ぐっと押さえてから、その場で持ち上げる
      this.coastKind = 'tome';
      this.coastDur = 0.12;
      this.cvx = 0;
      this.cvy = 0;
      a.tomeCount++;
    }
  }

  // ---------- 毎フレーム ----------
  update(dt) {
    dt = clamp(dt, 0.001, 0.05);
    let active = false;
    if (this.isDown) {
      this._simulate(dt);
      active = true;
    } else if (this.isCoasting) {
      this._coast(dt);
      active = true;
    }
    if (this._dirty) this._compose();
    return active;
  }

  // ポインタの点の列を、小さな時間きざみで追いかける
  _simulate(dt) {
    const n = Math.max(1, Math.ceil(dt / 0.004));
    const h = dt / n;
    // キューの点を n 等分の距離で配る
    const pts = [{ x: this.tx, y: this.ty }, ...this.queue];
    let total = 0;
    const seg = [];
    for (let i = 1; i < pts.length; i++) {
      const d = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
      seg.push(d);
      total += d;
    }
    this.queue = [];
    let si = 0;
    let acc = 0;
    for (let k = 1; k <= n; k++) {
      // 目標点（ポインタの通り道の上）
      if (total > 0) {
        const want = (total * k) / n;
        while (si < seg.length - 1 && acc + seg[si] < want) acc += seg[si++];
        const f = seg[si] > 0 ? clamp((want - acc) / seg[si], 0, 1) : 1;
        this.tx = lerp(pts[si].x, pts[si + 1].x, f);
        this.ty = lerp(pts[si].y, pts[si + 1].y, f);
      }
      this._step(h);
    }
  }

  // 筆を 1 きざみ動かして描く
  _step(h) {
    this.age += h;
    const ox = this.bx;
    const oy = this.by;
    // 筆はポインタに少し遅れてついてくる（筆の重さ）
    const k = 1 - Math.exp(-h / (this.isSensei ? 0.012 : 0.022));
    let nx = ox + (this.tx - ox) * k;
    let ny = oy + (this.ty - oy) * k;

    // 速さ（なめらかに）
    const ivx = (nx - ox) / h;
    const ivy = (ny - oy) / h;
    const sk = 1 - Math.exp(-h / 0.05);
    this.vx += (ivx - this.vx) * sk;
    this.vy += (ivy - this.vy) * sk;
    this.speed = Math.hypot(this.vx, this.vy);

    // 筆圧の目標
    let target;
    if (this.pointerPressure !== null) {
      target = this.pointerPressure;
    } else {
      target = clamp(1.0 - this.speed / 1000, 0.36, 0.9);
      if (this.age < 0.09) target = Math.max(target, 1.0); // 入筆でぐっと押す
    }
    // 止まって押し続けると、少しずつ穂先が開く
    if (this.speed < 12 && Math.hypot(this.tx - this.bx, this.ty - this.by) < 1.5) this.dwell += h;
    else this.dwell = Math.max(0, this.dwell - h * 3);
    if (!this.isSensei) target += Math.min(0.12, this.dwell * 0.1);
    const pk = 1 - Math.exp(-h / (this.pointerPressure !== null ? 0.03 : 0.075));
    const p0 = this.pressure;
    this.pressure += (target - this.pressure) * pk;

    // 入筆の押し込み（穂先の向きにずれる）
    if (this.age < 0.09 && this.pointerPressure === null) {
      const { maxR } = this._radiusBounds();
      const want = maxR * 0.35 * (this.age / 0.09);
      const d = want - this.entryOff;
      if (d > 0) {
        this.entryOff = want;
        nx += Math.cos(TIP_ANGLE) * d;
        ny += Math.sin(TIP_ANGLE) * d;
        this.tx += Math.cos(TIP_ANGLE) * d;
        this.ty += Math.sin(TIP_ANGLE) * d;
      }
    }

    this.bx = nx;
    this.by = ny;
    this._stampRun(ox, oy, nx, ny, p0, this.pressure, 0);
    this._consumeInk(Math.hypot(nx - ox, ny - oy));
    this._updatePool(h);

    const a = this.analytics;
    a.speedSum += this.speed;
    a.speedSamples++;
    if (this.speed > a.maxSpeed) a.maxSpeed = this.speed;
  }

  // 離したあとの余韻（とめ・はらい）
  _coast(dt) {
    const n = Math.max(1, Math.ceil(dt / 0.004));
    const h = dt / n;
    const { maxR } = this._radiusBounds();
    for (let i = 0; i < n; i++) {
      this.coastT += h;
      const t = clamp(this.coastT / this.coastDur, 0, 1);
      const ox = this.bx;
      const oy = this.by;
      const p0 = this.pressure;
      let fade = 0;
      if (this.coastKind === 'harai') {
        // 勢いのまま進み、筆圧が 0 まで抜けていく
        const k = 1 - Math.exp(-h / 0.022);
        this.tx += this.cvx * h;
        this.ty += this.cvy * h;
        this.bx += (this.tx - this.bx) * k;
        this.by += (this.ty - this.by) * k;
        this.pressure = this.coastP0 * Math.pow(1 - t, 1.25);
        fade = t;
      } else {
        // とめ：目標に追いついて、右下へ少し押さえ、最後にすっと上げる
        const k = 1 - Math.exp(-h / 0.016);
        const press = t < 0.6 ? t / 0.6 : 1;
        const tx = this.tx + Math.cos(TIP_ANGLE) * maxR * 0.22 * press;
        const ty = this.ty + Math.sin(TIP_ANGLE) * maxR * 0.22 * press;
        this.bx += (tx - this.bx) * k;
        this.by += (ty - this.by) * k;
        if (t < 0.6) this.pressure = lerp(this.coastP0, Math.min(0.95, this.coastP0 + 0.08), press);
        else this.pressure *= 0.8; // 持ち上げ（本体の内側で小さくなるので見えない）
      }
      this._stampRun(ox, oy, this.bx, this.by, p0, this.pressure, fade);
      this._consumeInk(Math.hypot(this.bx - ox, this.by - oy));
      if (t >= 1) {
        this._commitStroke();
        return;
      }
    }
  }

  _consumeInk(d) {
    if (this.isSensei) return;
    const { maxR } = this._radiusBounds();
    const r = this._radius(this.pressure);
    const use = this.mode === 'large' ? 0.0005 : 0.00025;
    this.ink = clamp(this.ink - d * (r / maxR) * use, 0, 1);
    this.analytics.totalDistance += d;
  }

  _radius(p) {
    const { minR, maxR } = this._radiusBounds();
    const q = clamp(p, 0, 1.25);
    return minR * Math.min(1, q * 3) + (maxR - minR) * Math.pow(q, 1.1);
  }

  // A→B を、穂先のだ円で塗りつぶしながら進む
  _stampRun(ax, ay, bx, by, pa, pb, fade) {
    const ctx = this.strokeCtx;
    const d = Math.hypot(bx - ax, by - ay);
    const steps = Math.max(1, Math.ceil(d / 0.6));
    const [cr, cg, cb] = this.color;
    ctx.fillStyle = `rgb(${cr},${cg},${cb})`;
    const dirx = d > 0.01 ? (bx - ax) / d : Math.cos(this.lastDir || 0);
    const diry = d > 0.01 ? (by - ay) / d : Math.sin(this.lastDir || 0);
    if (d > 0.01) this.lastDir = Math.atan2(diry, dirx);

    for (let i = d > 0.01 ? 1 : 0; i <= steps; i++) {
      const t = i / steps;
      const x = lerp(ax, bx, t);
      const y = lerp(ay, by, t);
      const p = lerp(pa, pb, t);
      this.dist += d / steps;
      let r = this._radius(p);
      if (r < 0.3) continue;
      // ふちのゆらぎ（和紙の繊維でわずかにぎざぎざ）
      r *= 1 + this.edgeNoise(this.dist * 0.09) * 0.035 + (this.rng() - 0.5) * 0.05;
      // 筆圧が低いと穂先だけ（細く丸く）、高いと腹まで（太く長く）
      const ratio = lerp(0.82, 0.5, clamp(p, 0, 1));
      // 穂先の向きは、進む向きに少しだけ引っぱられる
      const ang = TIP_ANGLE + Math.sin((this.lastDir || 0) - TIP_ANGLE) * 0.18;
      ctx.beginPath();
      ctx.ellipse(x, y, r, r * ratio, ang, 0, Math.PI * 2);
      ctx.fill();
      this._trackOverflow(x, y, r);
    }
    this._carve(ax, ay, bx, by, pa, pb, dirx, diry, fade);
    this._dirty = true;
  }

  // 毛の筋にそって、白く彫る（かすれ）と、薄い筋（濃淡）
  _carve(ax, ay, bx, by, pa, pb, dirx, diry, fade) {
    const ctx = this.dryCtx;
    const d = Math.hypot(bx - ax, by - ay);
    if (d < 0.05) return;
    const p = (pa + pb) / 2;
    const r = this._radius(p);
    const ratio = lerp(0.82, 0.5, clamp(p, 0, 1));
    // 進む向きに直角な方向での、穂先の半分の幅
    const nx = -diry;
    const ny = dirx;
    const ang = TIP_ANGLE;
    const c = Math.cos(ang);
    const s = Math.sin(ang);
    const u = nx * c + ny * s;
    const v = -nx * s + ny * c;
    const half = Math.sqrt((r * u) ** 2 + (r * ratio * v) ** 2) * 0.96;

    const speedDry = clamp(this.speed / 1400, 0, 0.6) * 0.35;
    const dryFrac = clamp((0.55 - this.ink) * 1.1 + speedDry * (1.2 - this.ink) + fade * 0.7, 0, 0.7);
    // 向きが急に変わる所（入筆・とめ・はね）では筋を切る
    const dirNow = Math.atan2(diry, dirx);
    let turn = Math.abs(dirNow - (this.carveDir ?? dirNow));
    if (turn > Math.PI) turn = Math.PI * 2 - turn;
    this.carveDir = dirNow;
    const moving = d / Math.max(1e-3, 0.004) > 40 && turn < 0.35;
    const a = this.analytics;
    let dryCount = 0;
    for (const b of this.bristles) {
      const x0 = ax + nx * b.o * half;
      const y0 = ay + ny * b.o * half;
      const x1 = bx + nx * b.o * half;
      const y1 = by + ny * b.o * half;
      // この毛がいま含んでいる墨
      // 乾いている毛の割合（墨が減るほど・速いほど・抜けるほど増える。最大でも 7割）
      const score = 0.08 + b.rank * 0.9 + b.noise(this.dist / 30 + b.phase) * 0.1;
      // 濃淡の筋は一部の毛だけ（全部だと灰色になる）
      let level = b.toneOn && moving && b.noise(this.dist / 22 + b.phase * 3) > 0.15 ? 1 : 0; // 0:なし 1:薄い筋 2〜4:かすれ
      if (moving && dryFrac > 0.02 && score < dryFrac) {
        const dry = clamp((dryFrac - score) / 0.25, 0, 1);
        level = 2 + Math.min(2, Math.floor(dry * 3));
        dryCount++;
      }
      // 同じ状態が続くあいだは1本の線にまとめる（つなぎ目の筋を出さない）
      const segs = b.segs;
      const last = segs.length ? segs[segs.length - 1] : null;
      if (level === 0) {
        if (last && !last.closed) last.closed = true;
        continue;
      }
      if (last && !last.closed && last.level === level && Math.hypot(last.pts[last.pts.length - 2] - x0, last.pts[last.pts.length - 1] - y0) < 2.5) {
        last.pts.push(x1, y1);
      } else {
        if (last) last.closed = true;
        segs.push({ level, pts: [x0, y0, x1, y1], closed: false });
      }
    }
    a.bristleTotalSegments += this.bristles.length;
    a.bristleSkippedSegments += dryCount;
    this.lastDryness = dryCount / this.bristles.length;
  }

  // 墨だまり：止まって押し続けると、繊維にそってじわっと広がる
  _updatePool(h) {
    if (this.isSensei) return;
    if (this.dwell < 0.55 || this.ink < 0.35) return;
    const r = this._radius(this.pressure);
    if (!this.pool) {
      this.pool = { x: this.bx, y: this.by, radius: r, seed: this.rng() * 100 };
      this.analytics.pools.push(this.pool);
    }
    const grow = (this.dwell - 0.55) * 0.7 * (0.3 + this.ink);
    const newR = r * (1 + Math.min(1.1, grow));
    if (newR - this.pool.radius < 0.4 && this.pool.drawn) return;
    this.pool.radius = newR;
    this.pool.drawn = true;
    this.ink = clamp(this.ink - h * 0.05, 0, 1);
    this._drawPool(this.pool);
  }

  _drawPool(pool) {
    const ctx = this.strokeCtx;
    const [cr, cg, cb] = this.color;
    ctx.fillStyle = `rgb(${cr},${cg},${cb})`;
    const n = 120;
    ctx.beginPath();
    for (let i = 0; i <= n; i++) {
      const th = (i / n) * Math.PI * 2;
      const j =
        1 +
        0.06 * Math.sin(th * 3 + pool.seed) +
        0.035 * Math.sin(th * 7 + pool.seed * 2) +
        0.02 * Math.sin(th * 17 + pool.seed * 3) +
        (this.rng() - 0.5) * 0.025;
      const rr = pool.radius * j;
      const x = pool.x + Math.cos(th) * rr;
      const y = pool.y + Math.sin(th) * rr;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.fill();
    // 繊維にそって、細いしみが外へのびる
    ctx.save();
    ctx.strokeStyle = `rgba(${cr},${cg},${cb},0.12)`;
    ctx.lineWidth = 0.5;
    for (let i = 0; i < 2; i++) {
      const th = this.rng() * Math.PI * 2;
      const r0 = pool.radius * 0.9;
      const r1 = pool.radius * (1.05 + this.rng() * 0.25);
      ctx.beginPath();
      ctx.moveTo(pool.x + Math.cos(th) * r0, pool.y + Math.sin(th) * r0);
      ctx.lineTo(pool.x + Math.cos(th + 0.08) * r1, pool.y + Math.sin(th + 0.08) * r1);
      ctx.stroke();
    }
    ctx.restore();
  }

  _trackOverflow(x, y, r) {
    if (this.isSensei) return;
    const m = 4;
    if (x - r < m || y - r < m || x + r > this.paperW - m || y + r > this.paperH - m) {
      const o = this.analytics.overflowPoints;
      if (o.length < 40 && (!o.length || Math.hypot(o[o.length - 1].x - x, o[o.length - 1].y - y) > 20)) {
        o.push({ x, y });
      }
    }
  }

  // 毛の筋を描き直す（各毛のひと続きの線を1本ずつ）
  _drawDry() {
    const ctx = this.dryCtx;
    ctx.clearRect(0, 0, this.paperW, this.paperH);
    ctx.save();
    ctx.strokeStyle = '#000';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const b of this.bristles) {
      for (const sg of b.segs) {
        if (sg.level === 1) {
          ctx.globalAlpha = b.tone;
          ctx.lineWidth = b.w;
        } else {
          ctx.globalAlpha = 0.75 + (sg.level - 2) * 0.12;
          ctx.lineWidth = b.w * (1 + (sg.level - 2) * 0.35);
        }
        const q = sg.pts;
        ctx.beginPath();
        ctx.moveTo(q[0], q[1]);
        for (let i = 2; i < q.length; i += 2) ctx.lineTo(q[i], q[i + 1]);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // 本体から筋を引いた1画を mixCanvas に作る
  _mix() {
    this._drawDry();
    const m = this.mixCtx;
    m.save();
    m.setTransform(1, 0, 0, 1, 0, 0);
    m.globalCompositeOperation = 'copy';
    m.drawImage(this.strokeCanvas, 0, 0);
    m.globalCompositeOperation = 'destination-out';
    m.drawImage(this.dryCanvas, 0, 0);
    m.restore();
    return this.mixCanvas;
  }

  // 1画を下地へ重ねる
  _commitStroke() {
    this.isCoasting = false;
    this.isDown = false;
    const alpha = this._strokeAlpha();
    const mixed = this._mix();
    // にじみ：画を低解像度へ写す（拡大するとぼけて薄い輪になる）
    const bctx = this.bleedCtx;
    bctx.save();
    bctx.globalAlpha = (this.isSensei ? 0.3 : 0.22) * (0.35 + this.strokeWet * 0.65);
    bctx.drawImage(mixed, 0, 0, this.paperW, this.paperH);
    bctx.restore();

    const ctx = this.baseCtx;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = alpha;
    ctx.drawImage(mixed, 0, 0);
    ctx.restore();
    this.strokeCtx.clearRect(0, 0, this.paperW, this.paperH);
    this.dryCtx.clearRect(0, 0, this.paperW, this.paperH);
    this._dirty = true;
    this._compose();
  }

  _strokeAlpha() {
    // 濃い墨ほど不透明。重なると少し濃くなる
    return this.isSensei ? 0.92 : clamp(0.5 + this.darkness * 0.46, 0.5, 0.96);
  }

  _compose() {
    const ctx = this.inkCtx;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.inkCanvas.width, this.inkCanvas.height);
    ctx.drawImage(this.baseCanvas, 0, 0);
    if (this.isDown || this.isCoasting) {
      ctx.globalAlpha = this._strokeAlpha();
      ctx.drawImage(this._mix(), 0, 0);
    }
    ctx.restore();
    this._dirty = false;
  }

  getDryRatio() {
    const a = this.analytics;
    return a.bristleTotalSegments ? a.bristleSkippedSegments / a.bristleTotalSegments : 0;
  }

  getAverageSpeed() {
    const a = this.analytics;
    return a.speedSamples ? a.speedSum / a.speedSamples : 0;
  }
}

export { PAPER_W, PAPER_H };
