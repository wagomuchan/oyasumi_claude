// 第6夜「プチプチ」段ボール背景・半透明プチプチシート描画・当たり判定・手ざわり操作

const VARIANT_COUNT = 8;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 粒のわずかに歪んだ有機的な輪郭パス（完全な円にしない）
function traceOrganicBubblePath(ctx, cx, cy, r, randSeed) {
  const steps = 28;
  const p1 = randSeed * 6.28;
  const p2 = randSeed * 13.7 + 1.4;
  const p3 = randSeed * 21.3 + 2.9;

  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const wobble =
      1 +
      0.026 * Math.sin(2 * a + p1) +
      0.018 * Math.cos(3 * a + p2) +
      0.011 * Math.sin(5 * a + p3);
    const px = cx + Math.cos(a) * r * wobble;
    const py = cy + Math.sin(a) * r * wobble;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

const RESERVE_STYLES = {
  blue: {
    fillInner: 'rgba(95, 195, 255, 0.34)',
    fillOuter: 'rgba(35, 130, 225, 0.24)',
    rim: 'rgba(145, 220, 255, 0.88)',
    glow: 'rgba(70, 175, 255, 0.45)',
  },
  green: {
    fillInner: 'rgba(115, 232, 145, 0.36)',
    fillOuter: 'rgba(42, 168, 76, 0.25)',
    rim: 'rgba(165, 245, 185, 0.9)',
    glow: 'rgba(75, 212, 108, 0.48)',
  },
  red: {
    fillInner: 'rgba(255, 115, 98, 0.40)',
    fillOuter: 'rgba(218, 42, 34, 0.28)',
    rim: 'rgba(255, 170, 155, 0.94)',
    glow: 'rgba(240, 68, 52, 0.56)',
  },
  gold: {
    fillInner: 'rgba(255, 234, 130, 0.46)',
    fillOuter: 'rgba(218, 158, 28, 0.32)',
    rim: 'rgba(255, 244, 178, 0.96)',
    glow: 'rgba(246, 192, 48, 0.64)',
  },
  kirin: {
    fillInner: 'rgba(245, 195, 76, 0.48)',
    fillOuter: 'rgba(196, 136, 30, 0.36)',
    rim: 'rgba(255, 236, 145, 0.98)',
    glow: 'rgba(245, 184, 42, 0.72)',
  },
};

export class WrapStage {
  constructor(canvas, { onPop, onHardResist, onSqueeze, onSheetComplete }) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onPop = onPop;
    this.onHardResist = onHardResist;
    this.onSqueeze = onSqueeze;
    this.onSheetComplete = onSheetComplete;

    this.vw = window.innerWidth;
    this.vh = window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    // オフスクリーンキャッシュ
    this.bgCanvas = document.createElement('canvas');
    this.sheetFilmCanvas = document.createElement('canvas');
    this.intactSprites = {}; // key -> canvas[]
    this.poppedSprites = [];
    this.spriteRadius = 26;

    // シート状態
    this.sheetRect = { x: 0, y: 0, w: 300, h: 420 };
    this.sheetAngle = -0.026; // 約 -1.5度
    this.sheetSeed = 101;
    this.sheetEdgePoints = [];
    this.bubbles = [];
    this.rows = 0;
    this.cols = 0;

    // シート交換アニメ ('idle' | 'rollout' | 'slidein')
    this.swapState = 'idle';
    this.swapTimer = 0;

    // 演出エフェクト
    this.airRings = []; // { x, y, r, age, dur, strong }
    this.floatTexts = []; // { x, y, text, color, age, dur, size }
    this.shiverRings = []; // { x, y, r, color, age, dur }
    this.shakeTime = 0;
    this.shakeAmp = 1;

    // パチンコ連携用の見た目状態
    this.rushActive = false;
    this.rushPhase = 0;
    this.reachBubbles = []; // [b0, b1, b2]
    this.reachStep = 0; // 0..3

    // ポインタ操作
    this.activePointers = new Map(); // pointerId -> { bubble, dragging, startX, startY }
    this.inputEnabled = true;

    this._bindEvents();
  }

  _bindEvents() {
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => this._handlePointerDown(e));
    c.addEventListener('pointermove', (e) => this._handlePointerMove(e));
    c.addEventListener('pointerup', (e) => this._handlePointerUp(e));
    c.addEventListener('pointercancel', (e) => this._handlePointerUp(e));
    c.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  resize(vw, vh) {
    const prevBubbleCount = this.bubbles.length;
    this.vw = vw;
    this.vh = vh;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.canvas.width = Math.round(vw * this.dpr);
    this.canvas.height = Math.round(vh * this.dpr);
    this.canvas.style.width = `${vw}px`;
    this.canvas.style.height = `${vh}px`;

    this._computeSheetRect();
    this._renderCardboardBg();
    this._buildBubbleSprites();

    if (prevBubbleCount === 0) {
      this.createNewSheet({ animateIn: false });
    } else {
      // 既存シートの粒位置を現在の画面サイズに再配置（潰れ状態を維持）
      this._relayoutExistingSheet();
    }
  }

  _computeSheetRect() {
    const isMobile = this.vw < 640;
    const topSafe = isMobile ? 64 : 62;
    const bottomSafe = isMobile ? 168 : 138;
    const availH = Math.max(240, this.vh - topSafe - bottomSafe);

    let w;
    let h;
    if (isMobile) {
      w = Math.round(this.vw * 0.92);
      h = Math.round(Math.min(availH * 0.97, this.vh * 0.72));
    } else {
      h = Math.round(Math.min(availH * 0.96, this.vh * 0.84));
      w = Math.round(Math.min(this.vw * 0.78, h * 1.18));
    }

    const x = Math.round((this.vw - w) * 0.5);
    const y = Math.round(topSafe + (availH - h) * 0.48);

    this.sheetRect = { x, y, w, h };
    this.bubbleDiameter = isMobile ? 44 : 52;
    this.spriteRadius = this.bubbleDiameter * 0.46;
  }

  // 段ボール箱を開けた真上からの背景をオフスクリーン描画
  _renderCardboardBg() {
    const dpr = this.dpr;
    const w = Math.round(this.vw * dpr);
    const h = Math.round(this.vh * dpr);
    this.bgCanvas.width = w;
    this.bgCanvas.height = h;
    const ctx = this.bgCanvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const vw = this.vw;
    const vh = this.vh;
    const rand = mulberry32(4206);

    // 1. ベースクラフト色 (#b98c5a 前後) と箱の奥行きビネット
    const grad = ctx.createRadialGradient(
      vw * 0.5,
      vh * 0.46,
      Math.min(vw, vh) * 0.12,
      vw * 0.5,
      vh * 0.5,
      Math.max(vw, vh) * 0.78
    );
    grad.addColorStop(0, '#c49866');
    grad.addColorStop(0.55, '#b88b59');
    grad.addColorStop(1, '#966d41');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, vw, vh);

    // 2. 段ボール内部のわずかなフルート（中芯のうっすらした筋）
    ctx.save();
    ctx.fillStyle = 'rgba(84, 55, 26, 0.045)';
    for (let y = 0; y < vh; y += 7) {
      ctx.fillRect(0, y, vw, 2.2);
    }
    ctx.restore();

    // 3. 手続き的ノイズ：紙の繊維とパルプの斑点
    const fiberCount = Math.min(2600, Math.round((vw * vh) / 260));
    ctx.lineCap = 'round';
    for (let i = 0; i < fiberCount; i++) {
      const fx = rand() * vw;
      const fy = rand() * vh;
      const len = 3 + rand() * 11;
      const ang = (rand() - 0.5) * Math.PI;
      const dark = rand() > 0.38;
      ctx.strokeStyle = dark
        ? `rgba(92, 61, 31, ${0.07 + rand() * 0.14})`
        : `rgba(229, 198, 152, ${0.08 + rand() * 0.13})`;
      ctx.lineWidth = 0.6 + rand() * 0.85;
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.quadraticCurveTo(
        fx + Math.cos(ang) * len * 0.5 + (rand() - 0.5) * 2,
        fy + Math.sin(ang) * len * 0.5 + (rand() - 0.5) * 2,
        fx + Math.cos(ang) * len,
        fy + Math.sin(ang) * len
      );
      ctx.stroke();
    }

    // 細かい紙の粒ノイズ
    const speckCount = Math.min(1800, Math.round((vw * vh) / 360));
    for (let i = 0; i < speckCount; i++) {
      const sx = rand() * vw;
      const sy = rand() * vh;
      ctx.fillStyle =
        rand() > 0.5
          ? `rgba(72, 46, 20, ${0.05 + rand() * 0.11})`
          : `rgba(238, 212, 174, ${0.05 + rand() * 0.09})`;
      ctx.fillRect(sx, sy, 1.4, 1.4);
    }

    // 4. 箱の折り目・内壁の影
    const marginX = Math.max(12, vw * 0.025);
    const marginY = Math.max(10, vh * 0.02);
    ctx.strokeStyle = 'rgba(72, 46, 22, 0.25)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(marginX, marginY, vw - marginX * 2, vh - marginY * 2);

    // 内側へのやわらかい落ち影（開いたフラップの影）
    const topShadow = ctx.createLinearGradient(0, 0, 0, 38);
    topShadow.addColorStop(0, 'rgba(60, 36, 15, 0.34)');
    topShadow.addColorStop(1, 'rgba(60, 36, 15, 0)');
    ctx.fillStyle = topShadow;
    ctx.fillRect(0, 0, vw, 38);

    // 5. 段ボールのふちの「波状の断面」（上端・左右端の切断面）
    this._drawCorrugatedEdge(ctx, 0, 0, vw, 9, 'horizontal');
    this._drawCorrugatedEdge(ctx, 0, vh - 8, vw, 8, 'horizontal');

    // 6. 箱の底にうっすら印刷されたマーク（半透明のプチプチ越しに透けて見える演出！）
    ctx.save();
    ctx.translate(vw * 0.5, vh * 0.49);
    ctx.rotate(-0.04);
    ctx.strokeStyle = 'rgba(78, 50, 24, 0.12)';
    ctx.fillStyle = 'rgba(78, 50, 24, 0.11)';
    ctx.lineWidth = 2;
    ctx.strokeRect(-72, -26, 144, 52);
    ctx.font = 'bold 20px "Hiragino Sans", "Yu Gothic", "Noto Sans JP", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('ワレモノ注意', 0, 0);
    ctx.restore();

    // 右下に小さな天地無用矢印
    ctx.save();
    ctx.translate(vw - Math.max(46, vw * 0.09), vh - 160);
    ctx.strokeStyle = 'rgba(78, 50, 24, 0.14)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-10, 14);
    ctx.lineTo(-10, -10);
    ctx.moveTo(-15, -4);
    ctx.lineTo(-10, -11);
    ctx.lineTo(-5, -4);
    ctx.moveTo(10, 14);
    ctx.lineTo(10, -10);
    ctx.moveTo(5, -4);
    ctx.lineTo(10, -11);
    ctx.lineTo(15, -4);
    ctx.moveTo(-18, 20);
    ctx.lineTo(18, 20);
    ctx.stroke();
    ctx.restore();

    // 7. ガムテープの切れ端（茶色の半透明、少しよれてる）
    this._drawPackingTape(ctx, vw * 0.14, 18, 96, 34, 0.16, rand);
    this._drawPackingTape(ctx, vw * 0.87, vh * 0.22, 82, 32, -1.42, rand);
    this._drawPackingTape(ctx, vw * 0.1, vh * 0.74, 78, 30, 1.38, rand);
  }

  _drawCorrugatedEdge(ctx, x, y, w, thickness, orientation) {
    if (orientation !== 'horizontal') return;
    ctx.save();
    // 断面ベース
    ctx.fillStyle = '#8b6238';
    ctx.fillRect(x, y, w, thickness);
    // 上下のライナー線
    ctx.fillStyle = '#c89e6d';
    ctx.fillRect(x, y, w, 1.6);
    ctx.fillRect(x, y + thickness - 1.6, w, 1.6);
    // 波状の中芯（フルート）
    const waveLen = 11;
    const midY = y + thickness * 0.5;
    const amp = thickness * 0.28;
    // 波の空洞（暗い穴）
    ctx.fillStyle = 'rgba(42, 24, 10, 0.52)';
    for (let px = x + 3; px < x + w; px += waveLen) {
      ctx.beginPath();
      ctx.ellipse(px, midY + 0.5, 2.6, amp * 0.85, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = '#b98d5c';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let px = x; px <= x + w; px += 2) {
      const wy = midY + Math.sin((px / waveLen) * Math.PI * 2) * amp;
      if (px === x) ctx.moveTo(px, wy);
      else ctx.lineTo(px, wy);
    }
    ctx.stroke();
    ctx.restore();
  }

  _drawPackingTape(ctx, cx, cy, len, width, angle, rand) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);

    // わずかにちぎれた両端パス
    const hw = len * 0.5;
    const hh = width * 0.5;
    ctx.beginPath();
    ctx.moveTo(-hw, -hh);
    ctx.lineTo(hw, -hh + (rand() - 0.5) * 2);
    // 右端のぎざぎざちぎれ
    for (let y = -hh; y <= hh; y += 5) {
      ctx.lineTo(hw + (rand() - 0.5) * 6, y);
    }
    ctx.lineTo(-hw + (rand() - 0.5) * 3, hh);
    // 左端のぎざぎざちぎれ
    for (let y = hh; y >= -hh; y -= 5) {
      ctx.lineTo(-hw + (rand() - 0.5) * 6, y);
    }
    ctx.closePath();

    // 茶色の半透明クラフトテープ
    const g = ctx.createLinearGradient(0, -hh, 0, hh);
    g.addColorStop(0, 'rgba(155, 108, 56, 0.52)');
    g.addColorStop(0.45, 'rgba(176, 126, 68, 0.44)');
    g.addColorStop(1, 'rgba(136, 91, 44, 0.54)');
    ctx.fillStyle = g;
    ctx.fill();

    ctx.strokeStyle = 'rgba(105, 68, 30, 0.32)';
    ctx.lineWidth = 0.8;
    ctx.stroke();

    // テープのよれ・斜めのしわハイライト
    ctx.strokeStyle = 'rgba(255, 240, 214, 0.24)';
    ctx.lineWidth = 1.1;
    for (let i = 0; i < 4; i++) {
      const sx = -hw * 0.7 + i * (len * 0.22);
      ctx.beginPath();
      ctx.moveTo(sx, -hh + 2);
      ctx.quadraticCurveTo(sx + 6, 0, sx - 3 + rand() * 8, hh - 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 粒のオフスクリーンスプライトをキャッシュ（60fps維持）
  _buildBubbleSprites() {
    const r = this.spriteRadius;
    const pad = Math.ceil(r * 0.45);
    const size = Math.ceil((r + pad) * 2);
    const dpr = this.dpr;
    this.spriteBoxSize = size;

    const reserveKeys = ['normal', 'blue', 'green', 'red', 'gold', 'kirin'];
    this.intactSprites = {};

    for (const key of reserveKeys) {
      this.intactSprites[key] = [];
      for (let v = 0; v < VARIANT_COUNT; v++) {
        const c = document.createElement('canvas');
        c.width = Math.round(size * dpr);
        c.height = Math.round(size * dpr);
        const ctx = c.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        this._drawIntactBubbleSprite(ctx, size * 0.5, size * 0.5, r, v, key);
        this.intactSprites[key].push(c);
      }
    }

    // 潰れた粒のオフスクリーンスプライト
    this.poppedSprites = [];
    for (let v = 0; v < VARIANT_COUNT; v++) {
      const c = document.createElement('canvas');
      c.width = Math.round(size * dpr);
      c.height = Math.round(size * dpr);
      const ctx = c.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this._drawPoppedBubbleSprite(ctx, size * 0.5, size * 0.5, r, v);
      this.poppedSprites.push(c);
    }
  }

  _drawIntactBubbleSprite(ctx, cx, cy, r, variant, reserveKey) {
    const seed = (variant + 1) * 0.371;
    const style = reserveKey === 'normal' ? null : RESERVE_STYLES[reserveKey];

    // 1. 左下にうすい落ち影（ドームが浮いている感じ）
    ctx.save();
    ctx.beginPath();
    traceOrganicBubblePath(ctx, cx - r * 0.1, cy + r * 0.13, r * 0.99, seed);
    ctx.fillStyle = 'rgba(72, 46, 20, 0.21)';
    ctx.fill();
    ctx.restore();

    // 2. 保留色があるときのほのかな縁の光（ぎらぎらさせない）
    if (style) {
      ctx.save();
      ctx.shadowColor = style.glow;
      ctx.shadowBlur = 7;
      ctx.beginPath();
      traceOrganicBubblePath(ctx, cx, cy, r * 0.97, seed);
      ctx.strokeStyle = style.rim;
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.restore();
    }

    // 3. 半透明のドーム本体（段ボールがわずかに拡大されて明るく見える感じ）
    ctx.save();
    ctx.beginPath();
    traceOrganicBubblePath(ctx, cx, cy, r, seed);
    ctx.clip();

    const domeGrad = ctx.createRadialGradient(
      cx + r * 0.18,
      cy - r * 0.22,
      r * 0.08,
      cx,
      cy,
      r * 1.05
    );
    domeGrad.addColorStop(0, 'rgba(255, 250, 238, 0.30)');
    domeGrad.addColorStop(0.58, 'rgba(255, 252, 245, 0.14)');
    domeGrad.addColorStop(0.86, 'rgba(255, 255, 255, 0.05)');
    domeGrad.addColorStop(1, 'rgba(85, 58, 28, 0.14)');
    ctx.fillStyle = domeGrad;
    ctx.fillRect(cx - r - 2, cy - r - 2, r * 2 + 4, r * 2 + 4);

    // 色ガラスのような保留色の色づき
    if (style) {
      const tintGrad = ctx.createRadialGradient(
        cx + r * 0.12,
        cy - r * 0.16,
        r * 0.05,
        cx,
        cy,
        r
      );
      tintGrad.addColorStop(0, style.fillInner);
      tintGrad.addColorStop(1, style.fillOuter);
      ctx.fillStyle = tintGrad;
      ctx.fillRect(cx - r - 2, cy - r - 2, r * 2 + 4, r * 2 + 4);

      // キリン柄：半透明ドームの中に茶色の斑点模様
      if (reserveKey === 'kirin') {
        const kRand = mulberry32(900 + variant * 31);
        ctx.fillStyle = 'rgba(72, 36, 10, 0.62)';
        const spots = [
          [-0.45, -0.35, 0.3],
          [0.2, -0.42, 0.26],
          [-0.12, 0.06, 0.33],
          [0.46, 0.12, 0.28],
          [-0.44, 0.42, 0.25],
          [0.14, 0.5, 0.24],
        ];
        for (const [ox, oy, sr] of spots) {
          ctx.beginPath();
          const sx = cx + ox * r;
          const sy = cy + oy * r;
          const rad = sr * r;
          // 角の丸い不規則なキリン斑
          for (let i = 0; i < 6; i++) {
            const a = (i / 6) * Math.PI * 2 + kRand() * 0.4;
            const d = rad * (0.72 + kRand() * 0.42);
            const px = sx + Math.cos(a) * d;
            const py = sy + Math.sin(a) * d;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.fill();
        }
      }
    }

    // 左下内側のうすい影（ドームの厚み）
    ctx.beginPath();
    ctx.arc(cx + r * 0.14, cy - r * 0.14, r * 0.94, Math.PI * 0.55, Math.PI * 1.12);
    ctx.strokeStyle = 'rgba(84, 56, 26, 0.16)';
    ctx.lineWidth = r * 0.14;
    ctx.stroke();

    ctx.restore();

    // 4. ふちの細い明るい線（ポリエチレンの輪郭）
    ctx.beginPath();
    traceOrganicBubblePath(ctx, cx, cy, r, seed);
    ctx.strokeStyle = style ? style.rim : 'rgba(255, 255, 255, 0.56)';
    ctx.lineWidth = style ? 1.55 : 1.2;
    ctx.stroke();

    // 内側のほんのりとした二重のふち
    ctx.beginPath();
    traceOrganicBubblePath(ctx, cx, cy, r * 0.88, seed + 0.5);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.lineWidth = 0.8;
    ctx.stroke();

    // 5. 右上の小さなハイライト（白、ぼかさない短い弧＋小さな点）
    const hAngleOffset = ((variant % 3) - 1) * 0.06;
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
    ctx.lineWidth = Math.max(1.8, r * 0.1);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(
      cx,
      cy,
      r * 0.63,
      -Math.PI * 0.38 + hAngleOffset,
      -Math.PI * 0.11 + hAngleOffset
    );
    ctx.stroke();

    // すぐ横に小さな点のハイライト
    const dotA = -Math.PI * 0.03 + hAngleOffset;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
    ctx.beginPath();
    ctx.arc(
      cx + Math.cos(dotA) * r * 0.62,
      cy + Math.sin(dotA) * r * 0.62,
      Math.max(1.1, r * 0.055),
      0,
      Math.PI * 2
    );
    ctx.fill();

    // 左下のほのかな反射光
    ctx.strokeStyle = 'rgba(255, 252, 242, 0.30)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.74, Math.PI * 0.66, Math.PI * 0.88);
    ctx.stroke();
    ctx.restore();
  }

  _drawPoppedBubbleSprite(ctx, cx, cy, r, variant) {
    const rand = mulberry32(7700 + variant * 137);
    const seed = (variant + 1) * 0.371;

    // 1. 周りのフィルムが少し引っぱられた筋（放射状の薄い線）
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
    ctx.lineWidth = 0.8;
    const pullCount = 5 + Math.floor(rand() * 3);
    for (let i = 0; i < pullCount; i++) {
      const a = (i / pullCount) * Math.PI * 2 + (rand() - 0.5) * 0.4;
      const r1 = r * 0.96;
      const r2 = r * (1.14 + rand() * 0.16);
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
      ctx.stroke();
    }

    // 2. 平たくなった跡のうすい輪郭
    ctx.beginPath();
    traceOrganicBubblePath(ctx, cx, cy, r * 0.96, seed);
    ctx.fillStyle = 'rgba(84, 56, 26, 0.09)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.29)';
    ctx.lineWidth = 0.95;
    ctx.stroke();

    // 3. くしゃっとした放射状のしわ（短い白い折れ線 4〜7本、ランダム・ハイライトなし）
    const pinchX = cx + (rand() - 0.5) * r * 0.32;
    const pinchY = cy + (rand() - 0.5) * r * 0.32;
    const creaseCount = 4 + Math.floor(rand() * 4); // 4〜7本

    for (let i = 0; i < creaseCount; i++) {
      const baseA = (i / creaseCount) * Math.PI * 2 + (rand() - 0.5) * 0.48;
      const len1 = r * (0.28 + rand() * 0.24);
      const len2 = r * (0.58 + rand() * 0.28);
      const bend = (rand() - 0.5) * 0.52;

      const x0 = pinchX + Math.cos(baseA) * r * 0.06;
      const y0 = pinchY + Math.sin(baseA) * r * 0.06;
      const x1 = pinchX + Math.cos(baseA + bend * 0.5) * len1;
      const y1 = pinchY + Math.sin(baseA + bend * 0.5) * len1;
      const x2 = pinchX + Math.cos(baseA + bend) * len2;
      const y2 = pinchY + Math.sin(baseA + bend) * len2;

      // しわの影側
      ctx.strokeStyle = 'rgba(72, 46, 20, 0.22)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(x0 + 0.8, y0 + 0.9);
      ctx.lineTo(x1 + 0.8, y1 + 0.9);
      ctx.lineTo(x2 + 0.8, y2 + 0.9);
      ctx.stroke();

      // しわの白い折り目
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.66)';
      ctx.lineWidth = 1.05;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }

    // 中心のくしゃっとした小さなつぶれ跡
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(pinchX - 3, pinchY - 1);
    ctx.lineTo(pinchX + 1, pinchY + 2);
    ctx.lineTo(pinchX + 4, pinchY - 2);
    ctx.stroke();

    ctx.restore();
  }

  // シートのぎざぎざ外周（はさみで切った跡）と半透明フィルムをオフスクリーン描画
  _buildSheetFilm() {
    const { w, h } = this.sheetRect;
    const pad = 24;
    const dpr = this.dpr;
    this.sheetFilmPad = pad;
    this.sheetFilmCanvas.width = Math.round((w + pad * 2) * dpr);
    this.sheetFilmCanvas.height = Math.round((h + pad * 2) * dpr);

    const ctx = this.sheetFilmCanvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const rand = mulberry32(this.sheetSeed * 19 + 7);
    const pts = [];
    const step = 16;

    // 上辺（左→右）
    for (let x = 0; x <= w; x += step) {
      pts.push({ x, y: (rand() - 0.5) * 4.2 });
    }
    // 右辺（上→下）
    for (let y = step; y <= h; y += step) {
      pts.push({ x: w + (rand() - 0.5) * 4.2, y });
    }
    // 下辺（右→左）
    for (let x = w - step; x >= 0; x -= step) {
      pts.push({ x, y: h + (rand() - 0.5) * 4.2 });
    }
    // 左辺（下→上）
    for (let y = h - step; y >= step; y -= step) {
      pts.push({ x: (rand() - 0.5) * 4.2, y });
    }
    this.sheetEdgePoints = pts;

    ctx.save();
    ctx.translate(pad, pad);

    // シート全体の柔らかい影（段ボールの上に置かれている感）
    ctx.save();
    ctx.shadowColor = 'rgba(62, 38, 16, 0.28)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetX = -3;
    ctx.shadowOffsetY = 6;
    ctx.beginPath();
    pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.fill();
    ctx.restore();

    // 半透明フィルム本体
    ctx.save();
    ctx.beginPath();
    pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
    ctx.clip();

    const filmGrad = ctx.createLinearGradient(0, 0, w, h);
    filmGrad.addColorStop(0, 'rgba(255, 255, 255, 0.21)');
    filmGrad.addColorStop(0.35, 'rgba(255, 255, 255, 0.09)');
    filmGrad.addColorStop(0.68, 'rgba(255, 255, 255, 0.16)');
    filmGrad.addColorStop(1, 'rgba(255, 255, 255, 0.11)');
    ctx.fillStyle = filmGrad;
    ctx.fillRect(-10, -10, w + 20, h + 20);

    // ところどころしわの光（斜めの薄いビニール光沢帯）
    for (let i = 0; i < 6; i++) {
      const sx = rand() * w;
      const sy = rand() * h;
      const len = 70 + rand() * 140;
      const ang = -0.6 + (rand() - 0.5) * 0.5;
      const g = ctx.createLinearGradient(
        sx,
        sy,
        sx + Math.cos(ang) * len,
        sy + Math.sin(ang) * len
      );
      g.addColorStop(0, 'rgba(255, 255, 255, 0)');
      g.addColorStop(0.5, `rgba(255, 255, 255, ${0.11 + rand() * 0.1})`);
      g.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.strokeStyle = g;
      ctx.lineWidth = 5 + rand() * 9;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(
        sx + Math.cos(ang) * len * 0.5 + (rand() - 0.5) * 18,
        sy + Math.sin(ang) * len * 0.5 + (rand() - 0.5) * 18,
        sx + Math.cos(ang) * len,
        sy + Math.sin(ang) * len
      );
      ctx.stroke();
    }
    ctx.restore();

    // はさみで切ったふちの白い切り口ライン
    ctx.beginPath();
    pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.48)';
    ctx.lineWidth = 1.25;
    ctx.stroke();

    ctx.restore();
  }

  createNewSheet({ animateIn = true } = {}) {
    this.sheetSeed += 1;
    this.sheetAngle = -0.026 + (Math.random() - 0.5) * 0.012;
    this._buildSheetFilm();

    const { w, h } = this.sheetRect;
    const d = this.bubbleDiameter;
    const r = this.spriteRadius;
    const dx = d * 1.02;
    const dy = d * 0.885;
    const marginX = r + 13;
    const marginY = r + 13;

    const cols = Math.max(4, Math.floor((w - marginX * 2) / dx) + 1);
    const rows = Math.max(5, Math.floor((h - marginY * 2) / dy) + 1);
    const gridW = (cols - 1) * dx + dx * 0.5;
    const gridH = (rows - 1) * dy;
    const startX = (w - gridW) * 0.5;
    const startY = (h - gridH) * 0.5;

    this.rows = rows;
    this.cols = cols;
    this.bubbles = [];
    this.reachBubbles = [];
    this.reachStep = 0;

    let id = 0;
    for (let row = 0; row < rows; row++) {
      const offsetX = row % 2 === 1 ? dx * 0.5 : 0;
      const rowCols = row % 2 === 1 ? cols - 1 : cols;
      for (let col = 0; col < rowCols; col++) {
        const bx = startX + col * dx + offsetX + (Math.random() - 0.5) * 1.6;
        const by = startY + row * dy + (Math.random() - 0.5) * 1.6;
        if (bx < r + 6 || bx > w - r - 6 || by < r + 6 || by > h - r - 6) continue;

        const roll = Math.random();
        const isHard = roll < 0.05; // 5% 固い粒
        const isDud = !isHard && roll < 0.07; // 2% 不発
        const maxHp = isHard ? (Math.random() < 0.55 ? 2 : 3) : 1;

        this.bubbles.push({
          id: id++,
          row,
          col,
          x: bx,
          y: by,
          r: r * (0.97 + Math.random() * 0.06),
          variant: Math.floor(Math.random() * VARIANT_COUNT),
          crinkleVariant: Math.floor(Math.random() * VARIANT_COUNT),
          crinkleAngle: Math.random() * Math.PI * 2,
          holdMs: 60 + Math.random() * 60, // 60〜120ms
          isHard,
          isDud,
          hp: maxHp,
          maxHp,
          pitchSeed: Math.random(),
          state: 'intact', // 'intact' | 'pressing' | 'popped'
          pressElapsed: 0,
          autoFinish: false,
          reboundTime: 0,
          popAnim: 0,
          reserve: null,
          shiverTime: 0,
        });
      }
    }

    if (animateIn) {
      this.swapState = 'slidein';
      this.swapTimer = 0;
    } else {
      this.swapState = 'idle';
      this.swapTimer = 0;
    }
  }

  _relayoutExistingSheet() {
    this._buildSheetFilm();
    const { w, h } = this.sheetRect;
    const d = this.bubbleDiameter;
    const r = this.spriteRadius;
    const dx = d * 1.02;
    const dy = d * 0.885;
    const marginX = r + 13;
    const marginY = r + 13;

    const cols = Math.max(4, Math.floor((w - marginX * 2) / dx) + 1);
    const rows = Math.max(5, Math.floor((h - marginY * 2) / dy) + 1);

    // 大きく縦横比が変わったら今のシートの粒をきれいに再構築
    if (Math.abs(cols - this.cols) > 2 || Math.abs(rows - this.rows) > 2) {
      this.createNewSheet({ animateIn: false });
      return;
    }

    const gridW = (this.cols - 1) * dx + dx * 0.5;
    const gridH = (this.rows - 1) * dy;
    const startX = (w - gridW) * 0.5;
    const startY = (h - gridH) * 0.5;

    for (const b of this.bubbles) {
      const offsetX = b.row % 2 === 1 ? dx * 0.5 : 0;
      b.x = Math.max(r + 6, Math.min(w - r - 6, startX + b.col * dx + offsetX));
      b.y = Math.max(r + 6, Math.min(h - r - 6, startY + b.row * dy));
      b.r = r * (0.97 + (b.variant / VARIANT_COUNT) * 0.06);
    }
  }

  // 画面座標 → シート内ローカル座標
  _clientToSheet(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const cx = this.sheetRect.x + this.sheetRect.w * 0.5;
    const cy = this.sheetRect.y + this.sheetRect.h * 0.5;
    const dx = sx - cx;
    const dy = sy - cy;
    const cos = Math.cos(-this.sheetAngle);
    const sin = Math.sin(-this.sheetAngle);
    return {
      x: dx * cos - dy * sin + this.sheetRect.w * 0.5,
      y: dx * sin + dy * cos + this.sheetRect.h * 0.5,
    };
  }

  // シート内ローカル座標 → 画面座標
  sheetToScreen(bx, by) {
    const cx = this.sheetRect.x + this.sheetRect.w * 0.5;
    const cy = this.sheetRect.y + this.sheetRect.h * 0.5;
    const lx = bx - this.sheetRect.w * 0.5;
    const ly = by - this.sheetRect.h * 0.5;
    const cos = Math.cos(this.sheetAngle);
    const sin = Math.sin(this.sheetAngle);
    return {
      x: cx + lx * cos - ly * sin,
      y: cy + lx * sin + ly * cos,
    };
  }

  _hitBubble(lx, ly) {
    let closest = null;
    let bestD2 = Infinity;
    for (const b of this.bubbles) {
      if (b.state === 'popped') continue;
      const dx = lx - b.x;
      const dy = ly - b.y;
      const d2 = dx * dx + dy * dy;
      const hitR = b.r * 1.08;
      if (d2 <= hitR * hitR && d2 < bestD2) {
        bestD2 = d2;
        closest = b;
      }
    }
    return closest;
  }

  _startPressing(b, isDrag = false) {
    if (!b || b.state !== 'intact') return;
    b.state = 'pressing';
    b.pressElapsed = 0;
    // なぞり潰しやタップでも必ず60〜120msの溜めを経て潰れる
    b.autoFinish = isDrag;
    if (this.onSqueeze) this.onSqueeze(b);
  }

  _handlePointerDown(e) {
    if (!this.inputEnabled || this.swapState !== 'idle') return;
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    const pt = this._clientToSheet(e.clientX, e.clientY);
    const b = this._hitBubble(pt.x, pt.y);
    this.activePointers.set(e.pointerId, {
      bubble: b,
      dragging: false,
      startX: e.clientX,
      startY: e.clientY,
    });
    if (b) {
      this._startPressing(b, false);
    }
  }

  _handlePointerMove(e) {
    if (!this.inputEnabled || this.swapState !== 'idle') return;
    const info = this.activePointers.get(e.pointerId);
    if (!info) return;
    e.preventDefault();

    const dist = Math.hypot(e.clientX - info.startX, e.clientY - info.startY);
    if (dist > 6) info.dragging = true;

    const pt = this._clientToSheet(e.clientX, e.clientY);
    const b = this._hitBubble(pt.x, pt.y);

    if (b && b !== info.bubble) {
      // 前の粒がなぞり途中なら、そのまま気持ちよく潰れ切るようにする
      if (info.bubble && info.bubble.state === 'pressing') {
        info.bubble.autoFinish = true;
      }
      info.bubble = b;
      this._startPressing(b, true);
    }
  }

  _handlePointerUp(e) {
    const info = this.activePointers.get(e.pointerId);
    if (!info) return;
    this.activePointers.delete(e.pointerId);

    // 短いタップやクリックでも 60〜120ms のへこみ後に「プチッ」と潰れる
    if (info.bubble && info.bubble.state === 'pressing') {
      info.bubble.autoFinish = true;
    }
  }

  _resolveBubblePress(b) {
    const screenPos = this.sheetToScreen(b.x, b.y);

    // 固い粒：まだHPが残っていれば跳ね返る
    if (b.isHard && b.hp > 1) {
      b.hp -= 1;
      b.state = 'intact';
      b.pressElapsed = 0;
      b.autoFinish = false;
      b.reboundTime = 0.22;
      this.triggerShake(0.8, 0.06);
      this.addFloatText(screenPos.x, screenPos.y - b.r * 0.6, 'かたい', '#fff7df', 12);
      if (this.onHardResist) this.onHardResist(b, screenPos);
      return;
    }

    // 潰れる！
    b.state = 'popped';
    b.pressElapsed = 0;
    b.autoFinish = false;
    b.popAnim = 0.22;

    if (b.isDud) {
      this.addAirRing(screenPos.x, screenPos.y, b.r * 0.85, false);
      this.addFloatText(screenPos.x, screenPos.y - b.r * 0.5, 'ぷしゅ…', 'rgba(255,248,236,0.85)', 12);
    } else if (b.isHard) {
      this.addAirRing(screenPos.x, screenPos.y, b.r * 1.15, true);
      this.triggerShake(1.8, 0.09);
      this.addFloatText(screenPos.x, screenPos.y - b.r * 0.6, 'バチン！', '#ffe68c', 14);
    } else {
      this.addAirRing(screenPos.x, screenPos.y, b.r, false);
      this.triggerShake(1.0, 0.055);
    }

    if (this.onPop) {
      this.onPop(b, screenPos);
    }

    // 全粒潰れたか確認
    const remaining = this.bubbles.some((item) => item.state !== 'popped');
    if (!remaining && this.swapState === 'idle') {
      this.swapState = 'rollout';
      this.swapTimer = 0;
    }
  }

  getUnpoppedBubbles() {
    return this.bubbles.filter((b) => b.state !== 'popped');
  }

  getRemainingCount() {
    let n = 0;
    for (const b of this.bubbles) {
      if (b.state !== 'popped') n++;
    }
    return n;
  }

  setBubbleReserve(bubble, color, withShiver = false) {
    if (!bubble || bubble.state === 'popped') return;
    bubble.reserve = color;
    if (withShiver) {
      bubble.shiverTime = 0.46;
      const pos = this.sheetToScreen(bubble.x, bubble.y);
      const st = RESERVE_STYLES[color];
      this.shiverRings.push({
        x: pos.x,
        y: pos.y,
        r: bubble.r,
        color: st ? st.rim : '#fff',
        age: 0,
        dur: 0.42,
      });
    }
  }

  addAirRing(x, y, r, strong = false) {
    this.airRings.push({
      x,
      y,
      r,
      age: 0,
      dur: strong ? 0.24 : 0.2,
      strong,
    });
  }

  addFloatText(x, y, text, color = '#ffe57f', size = 14) {
    this.floatTexts.push({
      x,
      y,
      text,
      color,
      age: 0,
      dur: 0.72,
      size,
    });
  }

  triggerShake(amp = 1, dur = 0.06) {
    this.shakeAmp = Math.max(this.shakeAmp, amp);
    this.shakeTime = Math.max(this.shakeTime, dur);
  }

  update(dt) {
    const dtMs = dt * 1000;

    if (this.rushActive) {
      this.rushPhase += dt * 3.8;
    }

    // 粒ごとの押し込み・跳ね返り・ぷるぷる更新
    for (const b of this.bubbles) {
      if (b.state === 'pressing') {
        b.pressElapsed += dtMs;
        if (b.pressElapsed >= b.holdMs) {
          this._resolveBubblePress(b);
        }
      }
      if (b.reboundTime > 0) {
        b.reboundTime = Math.max(0, b.reboundTime - dt);
      }
      if (b.popAnim > 0) {
        b.popAnim = Math.max(0, b.popAnim - dt);
      }
      if (b.shiverTime > 0) {
        b.shiverTime = Math.max(0, b.shiverTime - dt);
      }
    }

    // シートおかわりアニメ
    if (this.swapState === 'rollout') {
      this.swapTimer += dt;
      if (this.swapTimer >= 0.68) {
        this.createNewSheet({ animateIn: true });
        if (this.onSheetComplete) this.onSheetComplete();
      }
    } else if (this.swapState === 'slidein') {
      this.swapTimer += dt;
      if (this.swapTimer >= 0.52) {
        this.swapState = 'idle';
        this.swapTimer = 0;
      }
    }

    // 空気の輪更新
    for (let i = this.airRings.length - 1; i >= 0; i--) {
      this.airRings[i].age += dt;
      if (this.airRings[i].age >= this.airRings[i].dur) {
        this.airRings.splice(i, 1);
      }
    }

    // 保留変化リング更新
    for (let i = this.shiverRings.length - 1; i >= 0; i--) {
      this.shiverRings[i].age += dt;
      if (this.shiverRings[i].age >= this.shiverRings[i].dur) {
        this.shiverRings.splice(i, 1);
      }
    }

    // 浮遊テキスト更新
    for (let i = this.floatTexts.length - 1; i >= 0; i--) {
      this.floatTexts[i].age += dt;
      if (this.floatTexts[i].age >= this.floatTexts[i].dur) {
        this.floatTexts.splice(i, 1);
      }
    }

    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
      if (this.shakeTime === 0) this.shakeAmp = 1;
    }
  }

  render(extraDrawFn) {
    const ctx = this.ctx;
    const dpr = this.dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 微小な画面揺れ（1px 前後）
    let sx = 0;
    let sy = 0;
    if (this.shakeTime > 0) {
      sx = (Math.random() - 0.5) * 2 * this.shakeAmp;
      sy = (Math.random() - 0.5) * 2 * this.shakeAmp;
    }

    ctx.save();
    ctx.translate(sx, sy);

    // 1. 段ボール背景
    ctx.drawImage(this.bgCanvas, 0, 0, this.vw, this.vh);

    // 2. プチプチ RUSH 中のパチンコ屋風照明（やりすぎないあたたかい点滅）
    if (this.rushActive) {
      const pulse = 0.5 + 0.5 * Math.sin(this.rushPhase * 2.2);
      const pulse2 = 0.5 + 0.5 * Math.cos(this.rushPhase * 1.5);
      const gTop = ctx.createRadialGradient(
        this.vw * (0.25 + 0.5 * pulse2),
        0,
        10,
        this.vw * 0.5,
        this.vh * 0.25,
        Math.max(this.vw, this.vh) * 0.72
      );
      gTop.addColorStop(0, `rgba(255, 224, 102, ${0.14 + pulse * 0.14})`);
      gTop.addColorStop(0.55, `rgba(255, 118, 68, ${0.06 + pulse * 0.08})`);
      gTop.addColorStop(1, 'rgba(255, 190, 60, 0)');
      ctx.fillStyle = gTop;
      ctx.fillRect(0, 0, this.vw, this.vh);

      // 左右の縁の照明ランプ
      const edgeAlpha = 0.1 + pulse * 0.12;
      ctx.fillStyle = `rgba(255, 210, 82, ${edgeAlpha})`;
      ctx.fillRect(0, 0, 8, this.vh);
      ctx.fillRect(this.vw - 8, 0, 8, this.vh);
    }

    // 3. プチプチシート本体＋粒
    this._renderSheet(ctx);

    // 4. 空気の輪（0.2秒で広がって消える）
    for (const ring of this.airRings) {
      const t = ring.age / ring.dur;
      const ease = 1 - Math.pow(1 - t, 2);
      const rad = ring.r * (0.88 + ease * (ring.strong ? 0.9 : 0.62));
      ctx.save();
      ctx.strokeStyle = `rgba(255, 255, 255, ${(1 - t) * (ring.strong ? 0.85 : 0.62)})`;
      ctx.lineWidth = ring.strong ? 2.2 * (1 - t * 0.5) : 1.4;
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, rad, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 5. 保留昇格リング
    for (const sr of this.shiverRings) {
      const t = sr.age / sr.dur;
      const rad = sr.r * (0.95 + t * 0.95);
      ctx.save();
      ctx.strokeStyle = sr.color;
      ctx.globalAlpha = (1 - t) * 0.85;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(sr.x, sr.y, rad, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 6. パチンコのコイン落下・下皿オーバーレイ描画フック
    if (extraDrawFn) {
      extraDrawFn(ctx, this.vw, this.vh);
    }

    // 7. 浮遊テキスト（ぷしゅ… / バチン！ / +3 など）
    for (const ft of this.floatTexts) {
      const t = ft.age / ft.dur;
      const y = ft.y - t * 28;
      const alpha = t < 0.7 ? 1 : (1 - t) / 0.3;
      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.font = `700 ${ft.size}px "Hiragino Sans", "Yu Gothic", "Noto Sans JP", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(42, 24, 10, 0.75)';
      ctx.strokeText(ft.text, ft.x, y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, y);
      ctx.restore();
    }

    ctx.restore();
  }

  _renderSheet(ctx) {
    const { x, y, w, h } = this.sheetRect;
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;

    let offsetY = 0;
    let scaleY = 1;
    let scaleX = 1;
    let alpha = 1;
    let rollProgress = 0;

    if (this.swapState === 'rollout') {
      const t = Math.min(1, this.swapTimer / 0.68);
      if (t < 0.55) {
        // くるくる丸まる
        rollProgress = t / 0.55;
        scaleY = 1 - rollProgress * 0.76;
        offsetY = -rollProgress * h * 0.25;
      } else {
        // 上へ飛んでいく
        const fly = (t - 0.55) / 0.45;
        rollProgress = 1;
        scaleY = 0.24;
        scaleX = 1 - fly * 0.12;
        offsetY = -h * 0.25 - fly * fly * (this.vh * 0.85);
        alpha = 1 - fly * 0.9;
      }
    } else if (this.swapState === 'slidein') {
      const t = Math.min(1, this.swapTimer / 0.52);
      const easeOut = 1 - Math.pow(1 - t, 3);
      offsetY = (1 - easeOut) * (this.vh * 0.85);
    }

    ctx.save();
    ctx.globalAlpha = Math.max(0, alpha);
    ctx.translate(cx, cy + offsetY);
    ctx.rotate(this.sheetAngle);
    ctx.scale(scaleX, scaleY);
    ctx.translate(-w * 0.5, -h * 0.5);

    // シート本体フィルム
    ctx.drawImage(
      this.sheetFilmCanvas,
      -this.sheetFilmPad,
      -this.sheetFilmPad,
      w + this.sheetFilmPad * 2,
      h + this.sheetFilmPad * 2
    );

    // 粒を描画
    const halfBox = this.spriteBoxSize * 0.5;
    for (const b of this.bubbles) {
      ctx.save();
      let dx = 0;
      let dy = 0;
      let bScaleX = 1;
      let bScaleY = 1;

      // 保留昇格時のぷるぷる震え
      if (b.shiverTime > 0) {
        const amp = (b.shiverTime / 0.46) * 2.6;
        dx = Math.sin(b.shiverTime * 85) * amp;
        dy = Math.cos(b.shiverTime * 72) * amp * 0.6;
      }

      // 押している間のへこみ（つぶれかけ、横に広がる）
      if (b.state === 'pressing') {
        const p = Math.min(1, b.pressElapsed / b.holdMs);
        bScaleX = 1 + p * 0.13;
        bScaleY = 1 - p * 0.11;
        dy += p * 1.6;
      } else if (b.reboundTime > 0) {
        const p = b.reboundTime / 0.22;
        const wob = Math.sin(p * Math.PI * 3) * p * 0.09;
        bScaleX = 1 + wob;
        bScaleY = 1 - wob;
      }

      ctx.translate(b.x + dx, b.y + dy);

      if (b.state === 'popped') {
        ctx.rotate(b.crinkleAngle);
        const popSprite = this.poppedSprites[b.crinkleVariant];
        ctx.drawImage(popSprite, -halfBox, -halfBox, this.spriteBoxSize, this.spriteBoxSize);
      } else {
        const sizeRatio = b.r / this.spriteRadius;
        ctx.scale(bScaleX * sizeRatio, bScaleY * sizeRatio);

        // リーチ対象の光輪
        const reachIdx = this.reachBubbles.indexOf(b);
        if (reachIdx !== -1 && reachIdx <= this.reachStep) {
          const pulse = 0.55 + 0.45 * Math.sin(performance.now() * 0.01);
          ctx.save();
          ctx.beginPath();
          ctx.arc(0, 0, this.spriteRadius * 1.13, 0, Math.PI * 2);
          ctx.strokeStyle =
            reachIdx === 2 && this.reachStep >= 2
              ? `rgba(255, 76, 58, ${0.65 + pulse * 0.35})`
              : `rgba(255, 224, 92, ${0.55 + pulse * 0.4})`;
          ctx.lineWidth = reachIdx === 2 && this.reachStep >= 2 ? 3 : 2.2;
          ctx.stroke();
          ctx.restore();
        }

        const key = b.reserve && this.intactSprites[b.reserve] ? b.reserve : 'normal';
        const sprite = this.intactSprites[key][b.variant];
        ctx.drawImage(sprite, -halfBox, -halfBox, this.spriteBoxSize, this.spriteBoxSize);

        // RUSH 中：シート全体の粒がほんのり虹色の保留色に
        if (this.rushActive) {
          const hue = (this.rushPhase * 65 + b.row * 26 + b.col * 22) % 360;
          ctx.beginPath();
          ctx.arc(0, 0, this.spriteRadius * 0.94, 0, Math.PI * 2);
          ctx.fillStyle = `hsla(${hue}, 82%, 68%, 0.24)`;
          ctx.fill();
          ctx.strokeStyle = `hsla(${hue}, 90%, 78%, 0.55)`;
          ctx.lineWidth = 1.2;
          ctx.stroke();
        }

        // 押している間のわずかな緊張ツヤ
        if (b.state === 'pressing') {
          ctx.beginPath();
          ctx.arc(0, 0, this.spriteRadius * 0.94, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }

        // リーチ最後の1粒の上の「…」ため表示
        if (reachIdx === 2 && this.reachStep >= 2) {
          ctx.save();
          ctx.font = 'bold 13px "Hiragino Mincho ProN", "Yu Mincho", serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.lineWidth = 3;
          ctx.strokeStyle = 'rgba(30, 14, 6, 0.85)';
          ctx.strokeText('…', 0, -this.spriteRadius * 1.05);
          ctx.fillStyle = '#ffe97d';
          ctx.fillText('…', 0, -this.spriteRadius * 1.05);
          ctx.restore();
        }
      }

      ctx.restore();
    }

    // 丸まり中のロール光沢（くるくる巻いたビニール筒の質感）
    if (rollProgress > 0.08) {
      const rollGrad = ctx.createLinearGradient(0, 0, 0, h);
      rollGrad.addColorStop(0, `rgba(255, 255, 255, ${rollProgress * 0.42})`);
      rollGrad.addColorStop(0.5, `rgba(255, 255, 255, ${rollProgress * 0.08})`);
      rollGrad.addColorStop(1, `rgba(92, 62, 30, ${rollProgress * 0.35})`);
      ctx.fillStyle = rollGrad;
      ctx.fillRect(0, 0, w, h);
    }

    ctx.restore();
  }
}
