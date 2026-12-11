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
    fillInner: 'rgba(72, 174, 240, 0.28)',
    fillOuter: 'rgba(42, 142, 222, 0.36)',
    rim: 'rgba(92, 190, 252, 0.78)',
    shiver: 'rgba(110, 205, 255, 0.9)',
  },
  green: {
    fillInner: 'rgba(78, 198, 110, 0.28)',
    fillOuter: 'rgba(46, 166, 78, 0.36)',
    rim: 'rgba(98, 214, 128, 0.78)',
    shiver: 'rgba(120, 232, 148, 0.9)',
  },
  // 朱（あたたかい朱色）
  red: {
    fillInner: 'rgba(232, 74, 42, 0.30)',
    fillOuter: 'rgba(212, 52, 26, 0.38)',
    rim: 'rgba(238, 86, 52, 0.84)',
    shiver: 'rgba(255, 114, 78, 0.92)',
  },
  // 金（からし色）
  gold: {
    fillInner: 'rgba(222, 176, 40, 0.30)',
    fillOuter: 'rgba(196, 146, 22, 0.38)',
    rim: 'rgba(224, 178, 44, 0.86)',
    shiver: 'rgba(246, 204, 72, 0.94)',
  },
  // キリン柄（黄色地に茶色の不規則なまだら模様）
  kirin: {
    fillInner: 'rgba(240, 200, 56, 0.32)',
    fillOuter: 'rgba(216, 170, 34, 0.38)',
    rim: 'rgba(218, 170, 38, 0.86)',
    shiver: 'rgba(248, 208, 66, 0.95)',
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
    this.isNewMachine = false;
    this.newMachinePhase = 0;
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
    const topSafe = isMobile ? 84 : 66;
    const bottomSafe = isMobile ? 166 : 144;
    const availH = Math.max(240, this.vh - topSafe - bottomSafe);

    let w;
    let h;
    if (isMobile) {
      w = Math.round(this.vw * 0.88);
      h = Math.round(Math.min(availH * 0.95, this.vh * 0.70));
    } else {
      h = Math.round(Math.min(availH * 0.94, this.vh * 0.82));
      w = Math.round(Math.min(this.vw * 0.74, h * 1.18));
    }

    const x = Math.round((this.vw - w) * 0.5);
    const y = Math.round(topSafe + (availH - h) * 0.48);

    this.sheetRect = { x, y, w, h };
    this.bubbleDiameter = isMobile ? 44 : 52;
    this.spriteRadius = this.bubbleDiameter * 0.48;
  }

  // 段ボール箱を開けた真上からの背景をオフスクリーン描画（箱の内側を見下ろす構図）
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
    const isMobile = vw < 640;
    const rand = mulberry32(4206);

    // 1. ベースクラフト色 (#b98c5a 前後) と箱底のやさしい奥行き
    const grad = ctx.createRadialGradient(
      vw * 0.5,
      vh * 0.46,
      Math.min(vw, vh) * 0.14,
      vw * 0.5,
      vh * 0.5,
      Math.max(vw, vh) * 0.76
    );
    grad.addColorStop(0, '#c39765');
    grad.addColorStop(0.62, '#b98c5a');
    grad.addColorStop(1, '#9f7446');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, vw, vh);

    // 2. 段ボール内部のわずかなフルート（中芯のうっすらした筋）
    ctx.save();
    ctx.fillStyle = 'rgba(84, 55, 26, 0.04)';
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
        ? `rgba(92, 61, 31, ${0.07 + rand() * 0.13})`
        : `rgba(229, 198, 152, ${0.07 + rand() * 0.12})`;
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
          ? `rgba(72, 46, 20, ${0.05 + rand() * 0.1})`
          : `rgba(238, 212, 174, ${0.05 + rand() * 0.09})`;
      ctx.fillRect(sx, sy, 1.4, 1.4);
    }

    // 4. 箱の底のフラップ合わせ目（うっすら中央の折り線）
    const rimT = isMobile ? 7 : 10;
    const wallX = isMobile ? 16 : 38;
    const wallY = isMobile ? 16 : 30;
    const floorL = rimT + wallX;
    const floorR = vw - rimT - wallX;
    const floorT = rimT + wallY;
    const floorB = vh - rimT - wallY;

    ctx.save();
    ctx.strokeStyle = 'rgba(72, 45, 18, 0.15)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(floorL, vh * 0.5);
    ctx.lineTo(floorR, vh * 0.5);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(232, 204, 162, 0.12)';
    ctx.beginPath();
    ctx.moveTo(floorL, vh * 0.5 + 1.5);
    ctx.lineTo(floorR, vh * 0.5 + 1.5);
    ctx.stroke();
    ctx.restore();

    // 5. 段ボール箱の内壁（上下左右の少し暗い帯＋四隅の折り目＋底面への落ち影）
    // 上壁
    ctx.fillStyle = 'rgba(70, 44, 18, 0.24)';
    ctx.beginPath();
    ctx.moveTo(rimT, rimT);
    ctx.lineTo(vw - rimT, rimT);
    ctx.lineTo(floorR, floorT);
    ctx.lineTo(floorL, floorT);
    ctx.closePath();
    ctx.fill();

    // 左壁
    ctx.fillStyle = 'rgba(70, 44, 18, 0.20)';
    ctx.beginPath();
    ctx.moveTo(rimT, rimT);
    ctx.lineTo(floorL, floorT);
    ctx.lineTo(floorL, floorB);
    ctx.lineTo(rimT, vh - rimT);
    ctx.closePath();
    ctx.fill();

    // 右壁
    ctx.fillStyle = 'rgba(58, 36, 14, 0.14)';
    ctx.beginPath();
    ctx.moveTo(vw - rimT, rimT);
    ctx.lineTo(vw - rimT, vh - rimT);
    ctx.lineTo(floorR, floorB);
    ctx.lineTo(floorR, floorT);
    ctx.closePath();
    ctx.fill();

    // 下壁
    ctx.fillStyle = 'rgba(54, 33, 13, 0.18)';
    ctx.beginPath();
    ctx.moveTo(rimT, vh - rimT);
    ctx.lineTo(floorL, floorB);
    ctx.lineTo(floorR, floorB);
    ctx.lineTo(vw - rimT, vh - rimT);
    ctx.closePath();
    ctx.fill();

    // 内壁から箱の底へ落ちるやわらかい影（奥行き感）
    const shDepth = isMobile ? 18 : 28;
    const gTop = ctx.createLinearGradient(0, floorT, 0, floorT + shDepth);
    gTop.addColorStop(0, 'rgba(58, 35, 14, 0.22)');
    gTop.addColorStop(1, 'rgba(58, 35, 14, 0)');
    ctx.fillStyle = gTop;
    ctx.fillRect(floorL, floorT, floorR - floorL, shDepth);

    const gLeft = ctx.createLinearGradient(floorL, 0, floorL + shDepth, 0);
    gLeft.addColorStop(0, 'rgba(58, 35, 14, 0.18)');
    gLeft.addColorStop(1, 'rgba(58, 35, 14, 0)');
    ctx.fillStyle = gLeft;
    ctx.fillRect(floorL, floorT, shDepth, floorB - floorT);

    const gRight = ctx.createLinearGradient(floorR, 0, floorR - shDepth * 0.8, 0);
    gRight.addColorStop(0, 'rgba(58, 35, 14, 0.12)');
    gRight.addColorStop(1, 'rgba(58, 35, 14, 0)');
    ctx.fillStyle = gRight;
    ctx.fillRect(floorR - shDepth * 0.8, floorT, shDepth * 0.8, floorB - floorT);

    const gBot = ctx.createLinearGradient(0, floorB, 0, floorB - shDepth * 0.8);
    gBot.addColorStop(0, 'rgba(58, 35, 14, 0.14)');
    gBot.addColorStop(1, 'rgba(58, 35, 14, 0)');
    ctx.fillStyle = gBot;
    ctx.fillRect(floorL, floorB - shDepth * 0.8, floorR - floorL, shDepth * 0.8);

    // 内壁の四隅の継ぎ目線と底面の折り目枠
    ctx.save();
    ctx.strokeStyle = 'rgba(66, 40, 16, 0.34)';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(floorL, floorT, floorR - floorL, floorB - floorT);
    ctx.beginPath();
    ctx.moveTo(rimT, rimT);
    ctx.lineTo(floorL, floorT);
    ctx.moveTo(vw - rimT, rimT);
    ctx.lineTo(floorR, floorT);
    ctx.moveTo(rimT, vh - rimT);
    ctx.lineTo(floorL, floorB);
    ctx.moveTo(vw - rimT, vh - rimT);
    ctx.lineTo(floorR, floorB);
    ctx.stroke();
    ctx.restore();

    // 6. 段ボールのふちの「波状の断面」（上下左右の4辺すべて）
    this._drawCorrugatedEdge(ctx, 0, 0, vw, rimT, 'horizontal');
    this._drawCorrugatedEdge(ctx, 0, vh - rimT, vw, rimT, 'horizontal');
    this._drawCorrugatedEdge(ctx, 0, rimT, rimT, vh - rimT * 2, 'vertical');
    this._drawCorrugatedEdge(ctx, vw - rimT, rimT, rimT, vh - rimT * 2, 'vertical');

    // 7. 右下の「↑↑」（天地無用）と「ワレモノ」赤いスタンプ風マーク
    const markBaseX = isMobile ? vw - 44 : Math.min(vw - 82, this.sheetRect.x + this.sheetRect.w + 76);
    const markBaseY = isMobile ? vh - 144 : vh - 178;

    // 天地無用 ↑↑
    ctx.save();
    ctx.translate(markBaseX, markBaseY);
    if (isMobile) ctx.scale(0.82, 0.82);
    ctx.strokeStyle = 'rgba(72, 44, 18, 0.24)';
    ctx.lineWidth = 2.1;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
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

    // ワレモノ赤いスタンプ（天地無用のすぐ上／左）
    const stampX = isMobile ? markBaseX - 50 : markBaseX;
    const stampY = isMobile ? markBaseY + 2 : markBaseY - 78;
    this._drawFragileStamp(ctx, stampX, stampY, isMobile ? 0.68 : 1.0, rand);

    // 8. 平たい半透明のガムテープの切れ端（端がぎざぎざにちぎれている）
    if (isMobile) {
      this._drawPackingTape(ctx, vw * 0.22, floorT + 6, 86, 26, 0.08, rand);
      this._drawPackingTape(ctx, floorL + 10, vh * 0.68, 76, 24, 1.48, rand);
    } else {
      this._drawPackingTape(ctx, vw * 0.14, floorT + 14, 118, 34, 0.11, rand);
      this._drawPackingTape(ctx, vw - floorL - 12, vh * 0.26, 98, 32, -1.48, rand);
      this._drawPackingTape(ctx, floorL + 20, vh * 0.72, 92, 30, 1.44, rand);
    }
  }

  _drawFragileStamp(ctx, cx, cy, scale, rand) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-0.07);
    ctx.scale(scale, scale);

    const w = 54;
    const h = 66;
    const hw = w * 0.5;
    const hh = h * 0.5;
    const ink = 'rgba(162, 46, 36, 0.54)';

    // 四角い外枠（スタンプの二重っぽい味）
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2.2;
    ctx.strokeRect(-hw, -hh, w, h);

    // 割れたワイングラスの絵（上部）
    ctx.strokeStyle = ink;
    ctx.fillStyle = ink;
    ctx.lineWidth = 1.9;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // グラスのカップ輪郭
    ctx.beginPath();
    ctx.moveTo(-11, -24);
    ctx.lineTo(-10, -10);
    ctx.quadraticCurveTo(-9, -1, 0, -1);
    ctx.quadraticCurveTo(9, -1, 10, -10);
    ctx.lineTo(11, -24);
    ctx.closePath();
    ctx.stroke();

    // 割れ目のギザギザ
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(2, -24);
    ctx.lineTo(-2, -18);
    ctx.lineTo(3, -13);
    ctx.lineTo(-1, -7);
    ctx.stroke();

    // 脚と台座
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(0, -1);
    ctx.lineTo(0, 10);
    ctx.moveTo(-9, 10);
    ctx.lineTo(9, 10);
    ctx.stroke();

    // 「ワレモノ」文字のみ
    ctx.font = '900 10.5px "Hiragino Sans", "Yu Gothic", "Noto Sans JP", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('ワレモノ', 0, 22);

    // スタンプのかすれ（段ボール色の微細な抜け点をランダムに散らす）
    ctx.fillStyle = 'rgba(185, 140, 90, 0.58)';
    for (let i = 0; i < 68; i++) {
      const rx = (rand() - 0.5) * (w + 4);
      const ry = (rand() - 0.5) * (h + 4);
      const rw = 1 + rand() * 2.4;
      const rh = 0.9 + rand() * 1.8;
      ctx.fillRect(rx, ry, rw, rh);
    }

    ctx.restore();
  }

  _drawCorrugatedEdge(ctx, x, y, w, h, orientation) {
    ctx.save();
    if (orientation === 'horizontal') {
      const thickness = h;
      ctx.fillStyle = '#8b6238';
      ctx.fillRect(x, y, w, thickness);
      ctx.fillStyle = '#c89e6d';
      ctx.fillRect(x, y, w, 1.5);
      ctx.fillRect(x, y + thickness - 1.5, w, 1.5);

      const waveLen = 11;
      const midY = y + thickness * 0.5;
      const amp = thickness * 0.28;
      ctx.fillStyle = 'rgba(42, 24, 10, 0.52)';
      for (let px = x + 3; px < x + w; px += waveLen) {
        ctx.beginPath();
        ctx.ellipse(px, midY + 0.4, 2.5, amp * 0.85, 0, 0, Math.PI * 2);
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
    } else {
      const thickness = w;
      ctx.fillStyle = '#8b6238';
      ctx.fillRect(x, y, thickness, h);
      ctx.fillStyle = '#c89e6d';
      ctx.fillRect(x, y, 1.5, h);
      ctx.fillRect(x + thickness - 1.5, y, 1.5, h);

      const waveLen = 11;
      const midX = x + thickness * 0.5;
      const amp = thickness * 0.28;
      ctx.fillStyle = 'rgba(42, 24, 10, 0.52)';
      for (let py = y + 3; py < y + h; py += waveLen) {
        ctx.beginPath();
        ctx.ellipse(midX + 0.4, py, amp * 0.85, 2.5, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = '#b98d5c';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let py = y; py <= y + h; py += 2) {
        const wx = midX + Math.sin((py / waveLen) * Math.PI * 2) * amp;
        if (py === y) ctx.moveTo(wx, py);
        else ctx.lineTo(wx, py);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawPackingTape(ctx, cx, cy, len, width, angle, rand) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);

    // 平たい帯＋両端のぎざぎざちぎれ
    const hw = len * 0.5;
    const hh = width * 0.5;
    const toothStep = 4.2;

    ctx.beginPath();
    ctx.moveTo(-hw, -hh);
    ctx.lineTo(hw, -hh);
    // 右端のぎざぎざちぎれ
    let zig = 1;
    for (let y = -hh + toothStep; y < hh; y += toothStep) {
      ctx.lineTo(hw + zig * (2.2 + rand() * 3.4), y);
      zig *= -1;
    }
    ctx.lineTo(hw - 1, hh);
    ctx.lineTo(-hw + 1, hh);
    // 左端のぎざぎざちぎれ
    zig = 1;
    for (let y = hh - toothStep; y > -hh; y -= toothStep) {
      ctx.lineTo(-hw - zig * (2.2 + rand() * 3.4), y);
      zig *= -1;
    }
    ctx.closePath();

    // 平たい半透明の茶色いクラフトガムテープ（立体丸みを出さない均一な塗り）
    ctx.fillStyle = 'rgba(148, 98, 46, 0.42)';
    ctx.fill();

    // テープ長手方向のわずかなクラフト紙の筋（ごく薄く）
    ctx.save();
    ctx.clip();
    ctx.strokeStyle = 'rgba(235, 206, 162, 0.10)';
    ctx.lineWidth = 0.8;
    for (let y = -hh + 3; y < hh; y += 4.5) {
      ctx.beginPath();
      ctx.moveTo(-hw - 6, y);
      ctx.lineTo(hw + 6, y + (rand() - 0.5) * 1.2);
      ctx.stroke();
    }
    ctx.restore();

    // ごく薄い縁の段差
    ctx.strokeStyle = 'rgba(92, 58, 24, 0.24)';
    ctx.lineWidth = 0.7;
    ctx.stroke();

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
    const rand = mulberry32(3100 + variant * 71);
    const tilt = (rand() - 0.5) * 0.18; // 光の向きの小さなゆらぎ

    ctx.save();
    // 1. 段ボールに落ちる、ごく淡い影（右下）
    ctx.beginPath();
    traceOrganicBubblePath(ctx, cx + r * 0.12, cy + r * 0.14, r * 0.96, seed);
    ctx.fillStyle = 'rgba(58, 34, 12, 0.10)';
    ctx.fill();

    // 2. 集光：影の中に、粒がレンズになって集めた明るい三日月（右下の段ボールの上）
    ctx.save();
    ctx.beginPath();
    traceOrganicBubblePath(ctx, cx + r * 0.1, cy + r * 0.12, r * 0.9, seed);
    ctx.clip();
    ctx.beginPath();
    ctx.ellipse(cx + r * 0.36, cy + r * 0.42, r * 0.42, r * 0.2, -0.75 + tilt, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 236, 196, 0.22)';
    ctx.fill();
    ctx.restore();

    // 3. ドームの中（クリップ）
    ctx.save();
    ctx.beginPath();
    traceOrganicBubblePath(ctx, cx, cy, r, seed);
    ctx.clip();

    if (style) {
      const tintGrad = ctx.createRadialGradient(cx - r * 0.12, cy - r * 0.14, r * 0.06, cx, cy, r);
      tintGrad.addColorStop(0, style.fillInner);
      tintGrad.addColorStop(1, style.fillOuter);
      ctx.fillStyle = tintGrad;
      ctx.fillRect(cx - r - 2, cy - r - 2, r * 2 + 4, r * 2 + 4);
      if (reserveKey === 'kirin') {
        const kRand = mulberry32(900 + variant * 37);
        ctx.fillStyle = 'rgba(92, 46, 14, 0.58)';
        const spots = [[-0.46,-0.34,0.28],[0.18,-0.44,0.26],[-0.08,0.02,0.31],[0.48,0.08,0.27],[-0.45,0.38,0.26],[0.14,0.52,0.24],[0.54,-0.42,0.2]];
        for (const [ox, oy, sr] of spots) {
          ctx.beginPath();
          const sx = cx + ox * r, sy = cy + oy * r, rad = sr * r;
          const sides = 5 + Math.floor(kRand() * 3);
          for (let i = 0; i < sides; i++) {
            const an = (i / sides) * Math.PI * 2 + kRand() * 0.35;
            const d = rad * (0.72 + kRand() * 0.38);
            const px = sx + Math.cos(an) * d, py = sy + Math.sin(an) * d;
            if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.fill();
        }
      }
    }

    // 3a. 壁が光る：ふちに近いほど白っぽい（斜めから見たフィルム）
    const wall = ctx.createRadialGradient(cx - r * 0.08, cy - r * 0.1, r * 0.55, cx, cy, r * 1.02);
    wall.addColorStop(0, 'rgba(255,255,255,0)');
    wall.addColorStop(0.7, 'rgba(255,255,255,0.07)');
    wall.addColorStop(1, 'rgba(255,255,255,0.30)');
    ctx.fillStyle = wall;
    ctx.fillRect(cx - r - 2, cy - r - 2, r * 2 + 4, r * 2 + 4);

    // 3b. 右下の内側に、屈折で暗くなる帯
    ctx.beginPath();
    ctx.arc(cx - r * 0.12, cy - r * 0.14, r * 1.0, 0, Math.PI * 2);
    ctx.arc(cx, cy, r * 1.2, 0, Math.PI * 2, true);
    ctx.fillStyle = 'rgba(70, 42, 16, 0.16)';
    ctx.fill('evenodd');

    // 3c. 窓の映りこみ：左上のやわらかい四角い光（2枚のガラスの窓）
    ctx.save();
    ctx.translate(cx - r * 0.34, cy - r * 0.36);
    ctx.rotate(-0.6 + tilt);
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    const ww = r * 0.34, wh = r * 0.16;
    ctx.beginPath();
    ctx.ellipse(0, 0, ww, wh, 0, Math.PI * 1.02, Math.PI * 1.98);
    ctx.ellipse(0, wh * 0.35, ww * 0.82, wh * 0.45, 0, Math.PI * 1.98, Math.PI * 1.02, true);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.restore(); // clip

    // 4. 輪郭：上側は明るく、下側はほんの少し暗い
    ctx.beginPath();
    traceOrganicBubblePath(ctx, cx, cy, r, seed);
    ctx.strokeStyle = style ? style.rim : 'rgba(255, 255, 255, 0.42)';
    ctx.lineWidth = style ? 1.4 : 1.0;
    ctx.stroke();
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.97, Math.PI * 0.05, Math.PI * 0.6);
    ctx.strokeStyle = 'rgba(70, 42, 16, 0.22)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // 5. 小さく鋭い白い点（いちばん強い反射）
    const dotA = -Math.PI * 0.72 + tilt;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
    ctx.beginPath();
    ctx.arc(cx + Math.cos(dotA) * r * 0.55, cy + Math.sin(dotA) * r * 0.55, Math.max(1.3, r * 0.07), 0, Math.PI * 2);
    ctx.fill();

    // 6. 右下の内側の、細い照り返し
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.78, Math.PI * 0.12 + tilt, Math.PI * 0.34 + tilt);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.lineWidth = Math.max(1.2, r * 0.05);
    ctx.stroke();
    ctx.restore();
  }

  _drawPoppedBubbleSprite(ctx, cx, cy, r, variant) {
    const rand = mulberry32(7700 + variant * 137);
    const seed = (variant + 1) * 0.371;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // 1. もとのドームの跡（うすい輪郭）
    ctx.beginPath();
    traceOrganicBubblePath(ctx, cx, cy, r * 0.97, seed);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 0.9;
    ctx.stroke();

    // 2. くしゃっとつぶれたフィルム：ふぞろいな多角形。のびたビニールは少し白く濁る
    const n = 9 + Math.floor(rand() * 4);
    const pts = [];
    for (let i = 0; i < n; i++) {
      const an = (i / n) * Math.PI * 2 + (rand() - 0.5) * 0.4;
      const d = r * (0.55 + rand() * 0.38);
      pts.push([cx + Math.cos(an) * d, cy + Math.sin(an) * d]);
    }
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
    ctx.closePath();
    ctx.fillStyle = 'rgba(255, 252, 244, 0.08)';
    ctx.fill();

    // 3. 折れ目の面：多角形を中心から三角形に分けて、面ごとに明暗をつける
    const px0 = cx + (rand() - 0.5) * r * 0.35;
    const py0 = cy + (rand() - 0.5) * r * 0.35;
    for (let i = 0; i < n; i++) {
      const p = pts[i], q = pts[(i + 1) % n];
      const k = rand();
      ctx.beginPath();
      ctx.moveTo(px0, py0);
      ctx.lineTo(p[0], p[1]);
      ctx.lineTo(q[0], q[1]);
      ctx.closePath();
      ctx.fillStyle = k < 0.35 ? 'rgba(255,255,255,0.10)' : k < 0.6 ? 'rgba(70,42,16,0.09)' : 'rgba(255,255,255,0.04)';
      ctx.fill();
    }

    // 4. 折れ目の線：中心から外へ。まっすぐではなく、途中で曲がる。明るい線と影の線を並べる
    for (let i = 0; i < n; i++) {
      if (rand() < 0.3) continue;
      const p = pts[i];
      const mx = (px0 + p[0]) / 2 + (rand() - 0.5) * r * 0.22;
      const my = (py0 + p[1]) / 2 + (rand() - 0.5) * r * 0.22;
      ctx.strokeStyle = 'rgba(70, 42, 16, 0.18)';
      ctx.lineWidth = 1.1;
      ctx.beginPath(); ctx.moveTo(px0 + 0.9, py0 + 0.9); ctx.lineTo(mx + 0.9, my + 0.9); ctx.lineTo(p[0] + 0.9, p[1] + 0.9); ctx.stroke();
      ctx.strokeStyle = `rgba(255, 255, 255, ${0.3 + rand() * 0.25})`;
      ctx.lineWidth = 0.9 + rand() * 0.6;
      ctx.beginPath(); ctx.moveTo(px0, py0); ctx.lineTo(mx, my); ctx.lineTo(p[0], p[1]); ctx.stroke();
    }

    // 5. ふぞろいな縁（ところどころ光る）
    for (let i = 0; i < n; i++) {
      if (rand() < 0.45) continue;
      const p = pts[i], q = pts[(i + 1) % n];
      ctx.strokeStyle = 'rgba(255,255,255,0.32)';
      ctx.lineWidth = 0.9;
      ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); ctx.stroke();
    }

    // 6. 小さな短いしわ（ランダムな向き）
    for (let i = 0; i < 4; i++) {
      const an = rand() * Math.PI * 2, d = r * (0.2 + rand() * 0.5);
      const x = cx + Math.cos(an) * d, y = cy + Math.sin(an) * d;
      const b = rand() * Math.PI, l = r * (0.1 + rand() * 0.14);
      ctx.strokeStyle = 'rgba(255,255,255,0.4)';
      ctx.lineWidth = 0.8;
      ctx.beginPath(); ctx.moveTo(x - Math.cos(b) * l, y - Math.sin(b) * l); ctx.lineTo(x + Math.cos(b) * l * 0.3, y + Math.sin(b) * l * 0.6); ctx.lineTo(x + Math.cos(b) * l, y + Math.sin(b) * l); ctx.stroke();
    }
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

    // シート全体の柔らかい落ち影（白い塗りを二重にしないようごく薄い影のみ）
    ctx.save();
    ctx.shadowColor = 'rgba(62, 38, 16, 0.18)';
    ctx.shadowBlur = 12;
    ctx.shadowOffsetX = 2;
    ctx.shadowOffsetY = 5;
    ctx.beginPath();
    pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.01)';
    ctx.fill();
    ctx.restore();

    // 半透明フィルム本体（白の不透明度 0.10〜0.14）
    ctx.save();
    ctx.beginPath();
    pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
    ctx.clip();

    const filmGrad = ctx.createLinearGradient(0, 0, w, h);
    filmGrad.addColorStop(0, 'rgba(255, 255, 255, 0.14)');
    filmGrad.addColorStop(0.38, 'rgba(255, 255, 255, 0.10)');
    filmGrad.addColorStop(0.72, 'rgba(255, 255, 255, 0.13)');
    filmGrad.addColorStop(1, 'rgba(255, 255, 255, 0.10)');
    ctx.fillStyle = filmGrad;
    ctx.fillRect(-10, -10, w + 20, h + 20);

    // 粒と粒の間の平らな部分の、ゆるいしわの光の筋（斜めの薄いビニール光沢帯）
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
      g.addColorStop(0.5, `rgba(255, 255, 255, ${0.09 + rand() * 0.08})`);
      g.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.strokeStyle = g;
      ctx.lineWidth = 4 + rand() * 8;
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
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
    ctx.lineWidth = 1.15;
    ctx.stroke();

    ctx.restore();
  }

  createNewSheet({ animateIn = true, isNewMachine = false } = {}) {
    this.sheetSeed += 1;
    this.isNewMachine = !!isNewMachine;
    this.newMachinePhase = 0;
    this.sheetAngle = -0.026 + (Math.random() - 0.5) * 0.012;
    this._buildSheetFilm();

    const { w, h } = this.sheetRect;
    const d = this.bubbleDiameter;
    const r = this.spriteRadius;
    const dx = d * 0.99;
    const dy = d * 0.86;
    const marginX = r + 10;
    const marginY = r + 10;

    const cols = Math.max(4, Math.floor((w - marginX * 2) / dx) + 1);
    const rows = Math.max(5, Math.floor((h - marginY * 2) / dy) + 1);
    const gridW = (cols - 1) * dx;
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
        const bx = startX + col * dx + offsetX + (Math.random() - 0.5) * 1.4;
        const by = startY + row * dy + (Math.random() - 0.5) * 1.4;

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
    const dx = d * 0.99;
    const dy = d * 0.86;
    const marginX = r + 10;
    const marginY = r + 10;

    const cols = Math.max(4, Math.floor((w - marginX * 2) / dx) + 1);
    const rows = Math.max(5, Math.floor((h - marginY * 2) / dy) + 1);

    // 大きく縦横比が変わったら今のシートの粒をきれいに再構築
    if (Math.abs(cols - this.cols) > 2 || Math.abs(rows - this.rows) > 2) {
      this.createNewSheet({ animateIn: false });
      return;
    }

    const gridW = (this.cols - 1) * dx;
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
      this.addFloatText(screenPos.x, screenPos.y - b.r * 0.55, 'かたい', '#fff7df', 11, 0.52);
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

  setNewMachine(active) {
    this.isNewMachine = !!active;
    if (active) {
      this.newMachinePhase = 0;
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
        color: st ? st.shiver || st.rim : '#fff',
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

  addFloatText(x, y, text, color = '#ffe57f', size = 14, dur = 0.72) {
    this.floatTexts.push({
      x,
      y,
      text,
      color,
      age: 0,
      dur,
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
    if (this.isNewMachine) {
      this.newMachinePhase += dt * 3.2;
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

    // 新台入替シート：金色のふち
    if (this.isNewMachine && this.sheetEdgePoints.length > 0) {
      this._drawNewMachineBorder(ctx, w, h);
    }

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

    // 新台入替シート：「新台！」の札（粒の手前に貼る）
    if (this.isNewMachine) {
      this._drawNewMachineTag(ctx, w);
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

  _drawNewMachineBorder(ctx, w, h) {
    const pts = this.sheetEdgePoints;
    const shimmer = 0.5 + 0.5 * Math.sin(this.newMachinePhase * 2.2);

    ctx.save();
    ctx.beginPath();
    pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();

    ctx.save();
    ctx.shadowColor = `rgba(255, 206, 62, ${0.45 + shimmer * 0.3})`;
    ctx.shadowBlur = 14;
    const borderGrad = ctx.createLinearGradient(0, 0, w, h);
    borderGrad.addColorStop(0, '#fff2a4');
    borderGrad.addColorStop(0.28, '#e8ae26');
    borderGrad.addColorStop(0.54, '#fff7c4');
    borderGrad.addColorStop(0.8, '#d49218');
    borderGrad.addColorStop(1, '#ffea86');
    ctx.strokeStyle = borderGrad;
    ctx.lineWidth = 5;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.restore();

    ctx.strokeStyle = `rgba(255, 250, 218, ${0.72 + shimmer * 0.25})`;
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.restore();
  }

  _drawNewMachineTag(ctx, w) {
    ctx.save();
    const tagW = this.vw < 640 ? 64 : 78;
    const tagH = this.vw < 640 ? 28 : 34;
    ctx.translate(tagW * 0.46, 8);
    ctx.rotate(-0.14);

    // 落ち影
    ctx.fillStyle = 'rgba(38, 18, 4, 0.38)';
    ctx.fillRect(-tagW * 0.5 + 2, -tagH * 0.5 + 3, tagW, tagH);

    // 金の台紙
    const tagGrad = ctx.createLinearGradient(-tagW * 0.5, -tagH * 0.5, tagW * 0.5, tagH * 0.5);
    tagGrad.addColorStop(0, '#fff2a6');
    tagGrad.addColorStop(0.5, '#e8ae22');
    tagGrad.addColorStop(1, '#b8760d');
    ctx.fillStyle = tagGrad;
    ctx.fillRect(-tagW * 0.5, -tagH * 0.5, tagW, tagH);

    // 赤い中面
    ctx.fillStyle = '#c42218';
    ctx.fillRect(-tagW * 0.5 + 2.5, -tagH * 0.5 + 2.5, tagW - 5, tagH - 5);

    ctx.strokeStyle = 'rgba(255, 245, 194, 0.85)';
    ctx.lineWidth = 1;
    ctx.strokeRect(-tagW * 0.5 + 3.5, -tagH * 0.5 + 3.5, tagW - 7, tagH - 7);

    // 白い太い明朝で「新台！」
    ctx.font = `900 ${this.vw < 640 ? 14 : 17}px "Hiragino Mincho ProN", "Yu Mincho", "Noto Serif JP", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#3d0804';
    ctx.strokeText('新台！', 1, 1);
    ctx.fillStyle = '#ffffff';
    ctx.fillText('新台！', 1, 1);
    ctx.restore();
  }
}
