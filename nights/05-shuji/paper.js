// 机・下敷き・半紙・文鎮・硯・墨・筆・お手本の描画とレイアウト管理

import { PAPER_W, PAPER_H } from './brush.js';

export const MINCHO_STACK =
  '"Yu Kyokasho", "YuKyokasho", "Klee One", "Hiragino Mincho ProN", "Yu Mincho", "YuMincho", "Noto Serif JP", "Noto Serif CJK JP", serif';

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

// 決定的な擬似乱数
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// なめらかな2次元バリューノイズ（控えめな木目・和紙の雲状ムラ用）
function makeValueNoise(seed) {
  const rng = mulberry32(seed);
  const perm = new Uint8Array(512);
  const vals = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    vals[i] = rng();
    perm[i] = i;
  }
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = perm[i];
    perm[i] = perm[j];
    perm[j] = tmp;
  }
  for (let i = 0; i < 256; i++) perm[i + 256] = perm[i];

  return function noise2D(x, y) {
    const xi = Math.floor(x) & 255;
    const yi = Math.floor(y) & 255;
    const xf = x - Math.floor(x);
    const yf = y - Math.floor(y);
    const u = xf * xf * (3 - 2 * xf);
    const v = yf * yf * (3 - 2 * yf);

    const aa = vals[perm[perm[xi] + yi]];
    const ab = vals[perm[perm[xi] + yi + 1]];
    const ba = vals[perm[perm[xi + 1] + yi]];
    const bb = vals[perm[perm[xi + 1] + yi + 1]];

    const x1 = aa + (ba - aa) * u;
    const x2 = ab + (bb - ab) * u;
    return x1 + (x2 - x1) * v;
  };
}

// 半紙のわずかにけば立った外周パスを生成
export function traceDeckleRect(ctx, x, y, w, h, seed = 42) {
  const rng = mulberry32(seed);
  const step = 6;
  ctx.beginPath();
  ctx.moveTo(x, y);
  // 上辺
  for (let px = x + step; px < x + w; px += step) {
    ctx.lineTo(px, y + (rng() - 0.5) * 1.15);
  }
  ctx.lineTo(x + w, y);
  // 右辺
  for (let py = y + step; py < y + h; py += step) {
    ctx.lineTo(x + w + (rng() - 0.5) * 1.2, py);
  }
  ctx.lineTo(x + w, y + h);
  // 下辺
  for (let px = x + w - step; px > x; px -= step) {
    ctx.lineTo(px, y + h + (rng() - 0.5) * 1.15);
  }
  ctx.lineTo(x, y + h);
  // 左辺
  for (let py = y + h - step; py > y; py -= step) {
    ctx.lineTo(x + (rng() - 0.5) * 1.2, py);
  }
  ctx.closePath();
}

export class DeskRenderer {
  constructor() {
    this.vw = 1280;
    this.vh = 800;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.isMobile = false;

    this.layout = null;

    // キャッシュ済みキャンバス
    this.deskCanvas = document.createElement('canvas');
    this.deskCtx = this.deskCanvas.getContext('2d');

    this.paperCanvas = document.createElement('canvas');
    this.paperScale = Math.min(2, Math.max(window.devicePixelRatio || 1, 1.5));
    this.paperCanvas.width = Math.round(PAPER_W * this.paperScale);
    this.paperCanvas.height = Math.round(PAPER_H * this.paperScale);
    this.paperCtx = this.paperCanvas.getContext('2d');
    this._bakePaperTexture(101);

    // 硯の石目テクスチャキャッシュ
    this.stoneGrainCanvas = this._createStoneGrainCanvas();

    // 動的エフェクト状態
    this.dipRipples = []; // { t: 0..1 }
    this.grindWetness = 0.25; // 陸の濡れ広がり（0〜1）
    this.grindStickPos = null; // 墨すり中の墨棒位置 { x, y }
    this.weightDropProgress = 0; // 文鎮の落下アニメ（0〜1）
    this.paperShiftY = 0; // 先生に見せるときの半紙の上昇オフセット
    this.hintAlpha = 1; // 初回ヒント「筆で、なぞって書く」の透明度
    this.paperSwapAlpha = 0; // 半紙取り替えの軽い演出
  }

  // 和紙テクスチャ（生成り＋雲状ムラ＋数百本の繊維＋うっすら折り目）を焼き込む
  _bakePaperTexture(seed) {
    const ctx = this.paperCtx;
    const sc = this.paperScale;
    ctx.save();
    ctx.setTransform(sc, 0, 0, sc, 0, 0);
    ctx.clearRect(0, 0, PAPER_W, PAPER_H);

    // ふちがわずかにけば立つ半紙の輪郭
    traceDeckleRect(ctx, 1.5, 1.5, PAPER_W - 3, PAPER_H - 3, seed);
    ctx.save();
    ctx.clip();

    // 生成りの白（#f4f0e6）ベース
    ctx.fillStyle = '#f4f0e6';
    ctx.fillRect(0, 0, PAPER_W, PAPER_H);

    // ごく淡い雲状の紙漉きムラ（低解像度ノイズをなめらかに引き伸ばして格子感ゼロに）
    const noise = makeValueNoise(seed + 17);
    const cw = 64;
    const ch = 88;
    const cloudCanvas = document.createElement('canvas');
    cloudCanvas.width = cw;
    cloudCanvas.height = ch;
    const cctx = cloudCanvas.getContext('2d');
    const cImg = cctx.createImageData(cw, ch);
    const cData = cImg.data;
    for (let y = 0; y < ch; y++) {
      for (let x = 0; x < cw; x++) {
        const n1 = noise(x * 0.12, y * 0.12);
        const n2 = noise(x * 0.32 + 40, y * 0.32 + 40);
        const v = n1 * 0.68 + n2 * 0.32;
        const idx = (y * cw + x) * 4;
        if (v > 0.52) {
          cData[idx] = 255;
          cData[idx + 1] = 252;
          cData[idx + 2] = 244;
          cData[idx + 3] = Math.round(clamp((v - 0.52) * 110, 0, 58));
        } else {
          cData[idx] = 204;
          cData[idx + 1] = 193;
          cData[idx + 2] = 172;
          cData[idx + 3] = Math.round(clamp((0.52 - v) * 85, 0, 44));
        }
      }
    }
    cctx.putImageData(cImg, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(cloudCanvas, 0, 0, PAPER_W, PAPER_H);

    // 和紙の繊維（細く短い不規則な繊維線を薄く 620 本）
    const rng = mulberry32(seed + 99);
    ctx.lineCap = 'round';
    for (let i = 0; i < 620; i++) {
      const fx = rng() * PAPER_W;
      const fy = rng() * PAPER_H;
      const len = 5 + rng() * 17;
      // わずかに横方向が多めの自然な繊維向き
      const angle = (rng() - 0.5) * Math.PI * 1.65;
      const bend = (rng() - 0.5) * 4.5;
      const ex = fx + Math.cos(angle) * len;
      const ey = fy + Math.sin(angle) * len;
      const mx = (fx + ex) * 0.5 - Math.sin(angle) * bend;
      const my = (fy + ey) * 0.5 + Math.cos(angle) * bend;

      const isLight = rng() > 0.45;
      ctx.strokeStyle = isLight
        ? `rgba(255, 253, 247, ${(0.18 + rng() * 0.22).toFixed(3)})`
        : `rgba(182, 170, 148, ${(0.07 + rng() * 0.11).toFixed(3)})`;
      ctx.lineWidth = 0.45 + rng() * 0.55;
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.quadraticCurveTo(mx, my, ex, ey);
      ctx.stroke();
    }

    // ごく微細な楮の塵（ちり）を少しだけ
    for (let i = 0; i < 48; i++) {
      const cx = rng() * PAPER_W;
      const cy = rng() * PAPER_H;
      ctx.fillStyle = `rgba(148, 134, 112, ${(0.08 + rng() * 0.1).toFixed(3)})`;
      ctx.fillRect(cx, cy, 0.8 + rng() * 1.1, 0.7 + rng() * 0.9);
    }

    // 半紙のうっすらとした折り目（縦の中心線＋字の位置目安の横の折り目＋名前欄の目安）
    const drawFoldLine = (x1, y1, x2, y2, strength = 1) => {
      // ほんの少しの影と光
      ctx.save();
      ctx.strokeStyle = `rgba(128, 118, 100, ${(0.095 * strength).toFixed(3)})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      ctx.strokeStyle = `rgba(255, 253, 248, ${(0.34 * strength).toFixed(3)})`;
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.moveTo(x1 + (x1 === x2 ? 1.2 : 0), y1 + (y1 === y2 ? 1.2 : 0));
      ctx.lineTo(x2 + (x1 === x2 ? 1.2 : 0), y2 + (y1 === y2 ? 1.2 : 0));
      ctx.stroke();
      ctx.restore();
    };

    // 縦の中心折り目
    drawFoldLine(PAPER_W * 0.5, 4, PAPER_W * 0.5, PAPER_H - 4, 1.0);
    // 横の折り目（3等分の目安）
    drawFoldLine(4, PAPER_H * 0.345, PAPER_W - 4, PAPER_H * 0.345, 0.82);
    drawFoldLine(4, PAPER_H * 0.665, PAPER_W - 4, PAPER_H * 0.665, 0.82);
    // 左下の名前欄のうっすら目安（ごく控えめ）
    drawFoldLine(PAPER_W * 0.22, PAPER_H * 0.52, PAPER_W * 0.22, PAPER_H - 12, 0.45);

    // 紙の縁にほんのわずかな陰影
    const edgeGrad = ctx.createLinearGradient(0, 0, 0, 10);
    edgeGrad.addColorStop(0, 'rgba(130, 118, 98, 0.09)');
    edgeGrad.addColorStop(1, 'rgba(130, 118, 98, 0)');
    ctx.fillStyle = edgeGrad;
    ctx.fillRect(0, 0, PAPER_W, 10);

    ctx.restore();
    ctx.restore();
  }

  regeneratePaper() {
    this._bakePaperTexture(Math.floor(Math.random() * 10000));
  }

  _createStoneGrainCanvas() {
    const c = document.createElement('canvas');
    c.width = 160;
    c.height = 240;
    const ctx = c.getContext('2d');
    const rng = mulberry32(777);
    for (let i = 0; i < 1800; i++) {
      const x = rng() * c.width;
      const y = rng() * c.height;
      const light = rng() > 0.5;
      ctx.fillStyle = light ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.09)';
      ctx.fillRect(x, y, 1 + rng() * 1.6, 1 + rng() * 1.4);
    }
    return c;
  }

  // 画面サイズに応じたレイアウト計算（PC 1280×800 / スマホ 390×844・375×700 対応）
  resize(vw, vh) {
    this.vw = vw;
    this.vh = vh;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.isMobile = vw < 760 || vh > vw * 1.12;

    const aspect = PAPER_W / PAPER_H; // 242 / 333 ≈ 0.7267

    let paperRect;
    let feltRect;
    let suzuriRect;
    let umiRect;
    let okaRect;
    let sumiRect;
    let brushRest;
    let otehonRect;

    if (!this.isMobile) {
      // PC：半紙は画面高さの 87〜88% 程度
      const targetH = Math.min(vh * 0.875, (vw * 0.44) / aspect);
      const paperH = Math.round(targetH);
      const paperW = Math.round(paperH * aspect);
      const paperX = Math.round((vw - paperW) * 0.5);
      const paperY = Math.round((vh - paperH) * 0.5 + 4);
      paperRect = { x: paperX, y: paperY, w: paperW, h: paperH };

      const feltPadX = Math.round(paperW * 0.055);
      const feltPadY = Math.round(paperH * 0.036);
      feltRect = {
        x: paperX - feltPadX,
        y: paperY - feltPadY,
        w: paperW + feltPadX * 2,
        h: paperH + feltPadY * 2,
      };

      // 左側：お手本
      const leftSpace = feltRect.x;
      const oteW = clamp(Math.round(leftSpace * 0.38), 108, 152);
      const oteH = clamp(Math.round(oteW * 2.55), 270, Math.min(410, vh * 0.56));
      const oteX = Math.round(Math.max(24, feltRect.x - oteW - Math.min(58, leftSpace * 0.17)));
      const oteY = Math.round(Math.max(76, paperY + paperH * 0.14));
      otehonRect = { x: oteX, y: oteY, w: oteW, h: oteH, compact: false };

      // 右側：硯・墨・筆（下部右の木札ボタン群と重ならない上部〜中部に配置）
      const rightStart = feltRect.x + feltRect.w;
      const rightSpace = vw - rightStart;
      const suzW = clamp(Math.round(rightSpace * 0.34), 98, 134);
      const suzH = Math.round(suzW * 1.66);
      const suzX = Math.round(rightStart + Math.min(54, rightSpace * 0.14));
      const suzY = Math.round(Math.max(76, paperY + paperH * 0.11));
      suzuriRect = { x: suzX, y: suzY, w: suzW, h: suzH, horizontal: false };

      // 硯の上＝海（墨池）、下＝陸（丘）
      umiRect = {
        x: suzX + suzW * 0.14,
        y: suzY + suzH * 0.08,
        w: suzW * 0.72,
        h: suzH * 0.31,
      };
      okaRect = {
        x: suzX + suzW * 0.14,
        y: suzY + suzH * 0.41,
        w: suzW * 0.72,
        h: suzH * 0.50,
      };

      // 墨（硯の右横）
      const sumiW = Math.round(suzW * 0.21);
      const sumiH = Math.round(suzH * 0.46);
      sumiRect = {
        x: suzX + suzW + Math.round(suzW * 0.16),
        y: suzY + suzH - sumiH - 6,
        w: sumiW,
        h: sumiH,
      };

      // 筆（さらに右横の筆置きの上）
      brushRest = {
        x: sumiRect.x + sumiW + Math.round(suzW * 0.24),
        y: suzY + suzH * 0.52,
        length: Math.round(suzH * 1.08),
        angle: -Math.PI * 0.49,
      };
    } else {
      // スマホ縦：半紙を画面幅の 88〜90% 近くにし、下に硯＋木札ボタン、右上にお手本小札
      const topSafe = 44;
      const bottomButtonsH = 56;
      const suzuriBandH = vh < 730 ? 88 : 108;
      const availH = vh - topSafe - bottomButtonsH - suzuriBandH - 18;

      let paperW = Math.round(vw * 0.89);
      let paperH = Math.round(paperW / aspect);
      if (paperH > availH) {
        paperH = Math.round(availH);
        paperW = Math.round(paperH * aspect);
      }

      const paperX = Math.round((vw - paperW) * 0.5);
      const paperY = Math.round(topSafe + Math.max(6, (availH - paperH) * 0.44));
      paperRect = { x: paperX, y: paperY, w: paperW, h: paperH };

      const feltPadX = Math.max(8, Math.round((vw - paperW) * 0.34));
      const feltPadY = Math.max(8, Math.round(paperH * 0.024));
      feltRect = {
        x: paperX - feltPadX,
        y: paperY - feltPadY,
        w: paperW + feltPadX * 2,
        h: paperH + feltPadY * 2,
      };

      // 右上の小さなお手本（タップで拡大）
      const oteW = 54;
      const oteH = 108;
      otehonRect = {
        x: vw - oteW - 8,
        y: topSafe + 4,
        w: oteW,
        h: oteH,
        compact: true,
      };

      // 下側：横向きコンパクトな硯＋墨＋筆
      const bandTop = feltRect.y + feltRect.h + 8;
      const suzH = clamp(suzuriBandH - 14, 66, 86);
      const suzW = Math.round(suzH * 1.72);
      const totalToolsW = suzW + 136;
      const suzX = Math.round(Math.max(14, (vw - totalToolsW) * 0.5));
      const suzY = Math.round(bandTop + (suzuriBandH - suzH) * 0.35);
      suzuriRect = { x: suzX, y: suzY, w: suzW, h: suzH, horizontal: true };

      // 横置き硯：左側＝海、右側＝陸
      umiRect = {
        x: suzX + suzW * 0.08,
        y: suzY + suzH * 0.14,
        w: suzW * 0.34,
        h: suzH * 0.72,
      };
      okaRect = {
        x: suzX + suzW * 0.44,
        y: suzY + suzH * 0.14,
        w: suzW * 0.48,
        h: suzH * 0.72,
      };

      // 墨（硯の右）
      const sumiW = 18;
      const sumiH = Math.round(suzH * 0.74);
      sumiRect = {
        x: suzX + suzW + 14,
        y: suzY + Math.round((suzH - sumiH) * 0.5),
        w: sumiW,
        h: sumiH,
      };

      // 筆（墨の右、横向きに置く）
      brushRest = {
        x: sumiRect.x + sumiW + 64,
        y: suzY + suzH * 0.54,
        length: 118,
        angle: -Math.PI * 0.07,
        compact: true,
      };
    }

    // 文鎮（半紙の上端に真鍮の細い棒）
    const weightW = Math.round(paperRect.w * 0.62);
    const weightH = clamp(Math.round(paperRect.w * 0.038), 12, 18);
    const weightRect = {
      x: Math.round(paperRect.x + (paperRect.w - weightW) * 0.5),
      y: Math.round(paperRect.y + paperRect.h * 0.022),
      w: weightW,
      h: weightH,
    };

    this.layout = {
      isMobile: this.isMobile,
      paperRect,
      feltRect,
      weightRect,
      suzuriRect,
      umiRect,
      okaRect,
      sumiRect,
      brushRest,
      otehonRect,
    };

    this._bakeDeskAndFelt();
    return this.layout;
  }

  // 木の机（くすんだ栗色・控えめな木目）と黒いフェルト下敷きをキャッシュ描画
  _bakeDeskAndFelt() {
    const { vw, vh, dpr, layout } = this;
    this.deskCanvas.width = Math.round(vw * dpr);
    this.deskCanvas.height = Math.round(vh * dpr);
    const ctx = this.deskCtx;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 1. くすんだ栗色の木の机（しま馬のような強い縞は禁止・ごく控えめな手続きノイズ）
    const woodCanvas = document.createElement('canvas');
    // 低解像度で手続き木目を作って自然になじませる
    const tw = Math.min(640, Math.max(240, Math.round(vw * 0.5)));
    const th = Math.min(480, Math.max(200, Math.round(vh * 0.5)));
    woodCanvas.width = tw;
    woodCanvas.height = th;
    const wctx = woodCanvas.getContext('2d');
    const img = wctx.createImageData(tw, th);
    const data = img.data;

    const nLow = makeValueNoise(303);
    const nMid = makeValueNoise(809);
    const nFine = makeValueNoise(1427);

    // くすんだ栗色の基準色（#5c412e 前後を落ち着かせる）
    const baseR = 92;
    const baseG = 66;
    const baseB = 47;

    for (let y = 0; y < th; y++) {
      for (let x = 0; x < tw; x++) {
        // 横方向にゆったり伸びる、ごく控えめな木目
        const warp = (nLow(x * 0.012, y * 0.022) - 0.5) * 2.2;
        const grain = nMid(x * 0.018, y * 0.14 + warp);
        const subtleWave = Math.sin((y * 0.09 + warp * 1.4) * Math.PI) * 0.5 + 0.5;
        const fine = nFine(x * 0.18, y * 0.45);

        // 振れ幅をごく小さく抑えて、落ち着いた古机の質感にする
        const shade = (grain - 0.5) * 14 + (subtleWave - 0.5) * 6 + (fine - 0.5) * 5;

        // 周囲をわずかに落として中央に自然な明るさ
        const nx = (x / tw - 0.5) * 2;
        const ny = (y / th - 0.5) * 2;
        const vig = 1 - (nx * nx * 0.12 + ny * ny * 0.14);

        const idx = (y * tw + x) * 4;
        data[idx] = clamp(Math.round((baseR + shade) * vig), 0, 255);
        data[idx + 1] = clamp(Math.round((baseG + shade * 0.78) * vig), 0, 255);
        data[idx + 2] = clamp(Math.round((baseB + shade * 0.58) * vig), 0, 255);
        data[idx + 3] = 255;
      }
    }
    wctx.putImageData(img, 0, 0);

    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(woodCanvas, 0, 0, vw, vh);

    // 机の板の合わせ目をごくうっすら1本
    ctx.strokeStyle = 'rgba(26, 16, 10, 0.14)';
    ctx.lineWidth = 1;
    const seamY = Math.round(vh * 0.62);
    ctx.beginPath();
    ctx.moveTo(0, seamY);
    ctx.lineTo(vw, seamY);
    ctx.stroke();

    // 2. 黒い下敷き（フェルト #1d1c1f 前後、細かい毛羽のノイズ）
    const f = layout.feltRect;
    ctx.save();
    ctx.shadowColor = 'rgba(12, 8, 5, 0.42)';
    ctx.shadowBlur = 12;
    ctx.shadowOffsetX = 2;
    ctx.shadowOffsetY = 4;
    ctx.fillStyle = '#1d1c1f';
    ctx.fillRect(f.x, f.y, f.w, f.h);
    ctx.restore();

    // 下敷きのフェルトの毛羽ノイズ
    const rng = mulberry32(4141);
    const fleckCount = Math.min(5200, Math.round((f.w * f.h) / 55));
    for (let i = 0; i < fleckCount; i++) {
      const fx = f.x + rng() * f.w;
      const fy = f.y + rng() * f.h;
      const light = rng() > 0.45;
      ctx.fillStyle = light
        ? `rgba(230, 224, 214, ${(0.018 + rng() * 0.032).toFixed(3)})`
        : `rgba(6, 6, 8, ${(0.08 + rng() * 0.12).toFixed(3)})`;
      const len = 1 + rng() * 2.4;
      ctx.fillRect(fx, fy, len, 1);
    }

    // 下敷きの縁のかすかなステッチ感（ごく控えめ）
    ctx.strokeStyle = 'rgba(255, 250, 240, 0.05)';
    ctx.lineWidth = 1;
    ctx.strokeRect(f.x + 1.5, f.y + 1.5, f.w - 3, f.h - 3);

    ctx.restore();
  }

  // 画面座標 → 半紙の内部論理座標へ変換
  screenToPaper(sx, sy) {
    const p = this.layout.paperRect;
    const py = p.y + this.paperShiftY;
    return {
      x: ((sx - p.x) / p.w) * PAPER_W,
      y: ((sy - py) / p.h) * PAPER_H,
    };
  }

  // 点が半紙の中（または極近傍）にあるか
  isOverPaper(sx, sy, pad = 16) {
    const p = this.layout.paperRect;
    const py = p.y + this.paperShiftY;
    return sx >= p.x - pad && sx <= p.x + p.w + pad && sy >= py - pad && sy <= py + p.h + pad;
  }

  isOverUmi(sx, sy) {
    const u = this.layout.umiRect;
    const pad = 8;
    return sx >= u.x - pad && sx <= u.x + u.w + pad && sy >= u.y - pad && sy <= u.y + u.h + pad;
  }

  isOverOka(sx, sy) {
    const o = this.layout.okaRect;
    const pad = 6;
    return sx >= o.x - pad && sx <= o.x + o.w + pad && sy >= o.y - pad && sy <= o.y + o.h + pad;
  }

  isOverOtehon(sx, sy) {
    const o = this.layout.otehonRect;
    return sx >= o.x && sx <= o.x + o.w && sy >= o.y && sy <= o.y + o.h;
  }

  triggerDipRipple() {
    this.dipRipples.push({ t: 0 });
  }

  addGrindWetness(amount) {
    this.grindWetness = clamp(this.grindWetness + amount, 0.2, 1.0);
  }

  // 毎フレームのアニメーション更新
  updateEffects(dt, reducedMotion) {
    // 文鎮がことっと置かれるアニメ（0.4秒）
    if (this.weightDropProgress < 1) {
      this.weightDropProgress = reducedMotion
        ? 1
        : Math.min(1, this.weightDropProgress + dt / 0.4);
    }

    // 硯の海の波紋
    for (let i = this.dipRipples.length - 1; i >= 0; i--) {
      this.dipRipples[i].t += dt * 1.8;
      if (this.dipRipples[i].t >= 1) {
        this.dipRipples.splice(i, 1);
      }
    }

    // 紙交換のフェード
    if (this.paperSwapAlpha > 0) {
      this.paperSwapAlpha = Math.max(0, this.paperSwapAlpha - dt * 3.2);
    }
  }

  // メインステージ描画
  render(ctx, state) {
    const { vw, vh, dpr, layout } = this;
    const {
      brush,
      senseiBrush,
      senseiOverlayCanvas,
      odai,
      isWriting,
      showHint,
      shakeX = 0,
      shakeY = 0,
      hideTools = false,
    } = state;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (shakeX || shakeY) {
      ctx.translate(shakeX, shakeY);
    }

    // 1. 木の机と下敷き（キャッシュ）
    ctx.drawImage(this.deskCanvas, 0, 0, vw, vh);

    // 2. 半紙（生成り和紙＋墨レイヤーを multiply で合成）
    const p = layout.paperRect;
    const py = p.y + this.paperShiftY;

    // 半紙の薄い影
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
    ctx.shadowBlur = 7;
    ctx.shadowOffsetX = 1;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = '#f4f0e6';
    ctx.fillRect(p.x + 1, py + 1, p.w - 2, p.h - 2);
    ctx.restore();

    // 和紙本体
    ctx.drawImage(this.paperCanvas, p.x, py, p.w, p.h);

    // 初回の淡いヒント「筆で、なぞって書く」（書き始めたらフェードアウト）
    if (this.hintAlpha > 0.01) {
      this._drawWritingHint(ctx, p.x, py, p.w, p.h, this.hintAlpha);
    }

    // 墨のにじみ輪＋墨の毛束レイヤーを multiply で重ねる（和紙の繊維が墨の中にうっすら見える）
    ctx.save();
    ctx.beginPath();
    ctx.rect(p.x, py, p.w, p.h);
    ctx.clip();

    ctx.imageSmoothingEnabled = true;
    ctx.globalCompositeOperation = 'multiply';

    // プレイヤーのにじみ輪
    ctx.globalAlpha = 0.56;
    ctx.drawImage(brush.bleedCanvas, p.x, py, p.w, p.h);

    // プレイヤーの墨本体
    ctx.globalAlpha = 1.0;
    ctx.drawImage(brush.inkCanvas, p.x, py, p.w, p.h);

    // 先生の朱墨（同じ筆エンジン＋コメント・はんこ）
    if (senseiBrush) {
      ctx.globalAlpha = 0.45;
      ctx.drawImage(senseiBrush.bleedCanvas, p.x, py, p.w, p.h);
      ctx.globalAlpha = 0.94;
      ctx.drawImage(senseiBrush.inkCanvas, p.x, py, p.w, p.h);
    }
    if (senseiOverlayCanvas) {
      ctx.globalAlpha = 0.96;
      ctx.drawImage(senseiOverlayCanvas, p.x, py, p.w, p.h);
    }

    ctx.restore();

    // 半紙取り替えの軽い白い衣擦れ演出
    if (this.paperSwapAlpha > 0.01) {
      ctx.save();
      ctx.fillStyle = `rgba(244, 240, 230, ${(this.paperSwapAlpha * 0.55).toFixed(3)})`;
      ctx.fillRect(p.x, py, p.w, p.h);
      ctx.restore();
    }

    // 3. 文鎮（半紙の上端に置く真鍮棒）
    this._drawPaperweight(ctx, layout.weightRect, py - p.y);

    if (!hideTools) {
      // 4. お手本（PC は左側、スマホは右上に小さく）
      this._drawOtehon(ctx, layout.otehonRect, odai);

      // 5. 硯（すずり：海と陸）
      this._drawSuzuri(ctx, layout.suzuriRect, layout.umiRect, layout.okaRect, brush.darkness);

      // 6. 墨（黒い固形の棒。金の文字は描かない）
      this._drawSumiStick(ctx, layout.sumiRect);

      // 7. 筆（竹の軸＋白〜黒の穂先。含んだ墨量で黒さが変わる）
      this._drawRestingBrush(ctx, layout.brushRest, brush, isWriting);
    }

    ctx.restore();
  }

  // 初回3秒の淡い薄墨ヒント「筆で、なぞって書く」
  _drawWritingHint(ctx, x, y, w, h, alpha) {
    ctx.save();
    ctx.fillStyle = `rgba(38, 35, 32, ${(0.24 * alpha).toFixed(3)})`;
    const fontSize = Math.round(clamp(w * 0.056, 15, 26));
    ctx.font = `400 ${fontSize}px ${MINCHO_STACK}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const text = '筆で、なぞって書く';
    const chars = Array.from(text);
    const lineStep = fontSize * 1.24;
    const startY = y + h * 0.5 - ((chars.length - 1) * lineStep) * 0.5;
    const cx = x + w * 0.5;

    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i];
      // 手書き風のわずかな揺らぎ（縦書き句読点は右上寄せ）
      const jx = Math.sin(i * 2.1) * 1.1;
      if (ch === '、' || ch === '。') {
        ctx.fillText(ch, cx + fontSize * 0.28, startY + i * lineStep - fontSize * 0.26);
      } else {
        ctx.fillText(ch, cx + jx, startY + i * lineStep);
      }
    }
    ctx.restore();
  }

  // 真鍮の文鎮（すり減ったツヤと細い影・着地アニメ）
  _drawPaperweight(ctx, rect, shiftY) {
    const t = this.weightDropProgress;
    // easeOutCubic でことっと着地
    const ease = 1 - Math.pow(1 - t, 3);
    const liftY = (1 - ease) * -14;
    const shadowSpread = 3 + (1 - ease) * 9;

    const x = rect.x;
    const y = rect.y + shiftY + liftY;
    const { w, h } = rect;

    ctx.save();
    // 細い影
    ctx.shadowColor = `rgba(18, 14, 10, ${(0.34 - (1 - ease) * 0.14).toFixed(3)})`;
    ctx.shadowBlur = shadowSpread;
    ctx.shadowOffsetX = 1;
    ctx.shadowOffsetY = 2 + (1 - ease) * 6;

    // くすんだ真鍮（#a8884a ベース）
    const grad = ctx.createLinearGradient(x, y, x, y + h);
    grad.addColorStop(0, '#be9e5e');
    grad.addColorStop(0.28, '#a8884a');
    grad.addColorStop(0.72, '#8e7139');
    grad.addColorStop(1, '#70582a');

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 2.5);
    ctx.fill();
    ctx.restore();

    // すり減った真鍮の控えめなツヤと小傷
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 2.5);
    ctx.clip();

    // 端の面取りの陰影
    ctx.fillStyle = 'rgba(255, 245, 215, 0.18)';
    ctx.fillRect(x + 2, y + 1.5, w - 4, 2);

    // 使い込まれた細かな横筋
    ctx.strokeStyle = 'rgba(255, 244, 210, 0.12)';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(x + w * 0.12, y + h * 0.38);
    ctx.lineTo(x + w * 0.84, y + h * 0.36);
    ctx.moveTo(x + w * 0.25, y + h * 0.65);
    ctx.lineTo(x + w * 0.72, y + h * 0.68);
    ctx.stroke();

    // 中央のつまみ溝（ごく控えめな凹み）
    ctx.strokeStyle = 'rgba(42, 31, 14, 0.22)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    ctx.restore();
  }

  // お手本（小さな半紙＋朱の「お手本」札＋縦書き楷書）
  _drawOtehon(ctx, rect, odai) {
    const { x, y, w, h, compact } = rect;
    ctx.save();

    // ほんのわずかに自然に傾ける
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;
    ctx.translate(cx, cy);
    ctx.rotate(compact ? 0.015 : -0.022);
    ctx.translate(-cx, -cy);

    // 紙の影
    ctx.save();
    ctx.shadowColor = 'rgba(15, 10, 6, 0.36)';
    ctx.shadowBlur = compact ? 8 : 11;
    ctx.shadowOffsetX = 1;
    ctx.shadowOffsetY = 3;
    ctx.fillStyle = '#efe9dc';
    ctx.fillRect(x, y, w, h);
    ctx.restore();

    // わずかな紙の質感と罫
    ctx.strokeStyle = 'rgba(130, 118, 96, 0.25)';
    ctx.lineWidth = 0.8;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);

    // 朱で「お手本」と書かれた小さな札
    const tagH = compact ? 16 : 24;
    const tagW = compact ? Math.round(w * 0.78) : Math.round(w * 0.56);
    const tagX = x + (w - tagW) * 0.5;
    const tagY = y - (compact ? 4 : 6);

    ctx.fillStyle = '#f5ede0';
    ctx.fillRect(tagX, tagY, tagW, tagH);
    ctx.strokeStyle = 'rgba(210, 58, 31, 0.72)';
    ctx.lineWidth = 1;
    ctx.strokeRect(tagX + 0.5, tagY + 0.5, tagW - 1, tagH - 1);

    ctx.fillStyle = '#c8371e';
    ctx.font = `500 ${compact ? 9 : 12}px ${MINCHO_STACK}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('お手本', tagX + tagW * 0.5, tagY + tagH * 0.54);

    // お題の文字を縦書きで描く
    const isFree = odai && odai.isFree;
    const text = odai ? odai.text : '二度寝';
    const chars = Array.from(text);

    const innerTop = y + tagH + (compact ? 4 : 16);
    const innerBottom = y + h - (compact ? 14 : 18);
    const availH = innerBottom - innerTop;

    ctx.fillStyle = isFree ? 'rgba(60, 54, 48, 0.55)' : '#1c1a19';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (isFree) {
      const fSize = compact ? 11 : 22;
      ctx.font = `400 ${fSize}px ${MINCHO_STACK}`;
      const step = Math.min(fSize * 1.25, availH / chars.length);
      const startY = innerTop + (availH - step * (chars.length - 1)) * 0.5;
      chars.forEach((ch, idx) => {
        ctx.fillText(ch, cx, startY + idx * step);
      });
    } else {
      const maxSize = compact ? w * 0.62 : w * 0.58;
      const fSize = Math.floor(Math.min(maxSize, (availH / chars.length) * 0.88));
      ctx.font = `500 ${fSize}px ${MINCHO_STACK}`;
      const step = availH / chars.length;
      chars.forEach((ch, idx) => {
        ctx.fillText(ch, cx, innerTop + step * (idx + 0.5));
      });
    }

    // スマホのコンパクト札にはごく小さく拡大の合図（隅の小さな＋印）
    if (compact) {
      ctx.fillStyle = 'rgba(130, 118, 98, 0.55)';
      ctx.font = `400 8px ${MINCHO_STACK}`;
      ctx.fillText('拡大', x + w - 12, y + h - 6);
    }

    ctx.restore();
  }

  // 硯（すずり）：黒灰色の石。海（墨池）と陸（丘）
  _drawSuzuri(ctx, sRect, uRect, oRect, darkness) {
    ctx.save();

    // 硯の外影
    ctx.save();
    ctx.shadowColor = 'rgba(10, 6, 4, 0.48)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetX = 2;
    ctx.shadowOffsetY = 4;

    // 硯の石の輪郭（わずかに丸みのある長方形）
    const bodyGrad = ctx.createLinearGradient(sRect.x, sRect.y, sRect.x + sRect.w, sRect.y + sRect.h);
    bodyGrad.addColorStop(0, '#36363b');
    bodyGrad.addColorStop(0.5, '#28282d');
    bodyGrad.addColorStop(1, '#1d1d21');
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.roundRect(sRect.x, sRect.y, sRect.w, sRect.h, 8);
    ctx.fill();
    ctx.restore();

    // 石の縁の面取り
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(sRect.x + 1, sRect.y + 1, sRect.w - 2, sRect.h - 2, 7.5);
    ctx.stroke();

    // 石のきめ（ノイズ重ね）
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(sRect.x, sRect.y, sRect.w, sRect.h, 8);
    ctx.clip();
    ctx.drawImage(this.stoneGrainCanvas, sRect.x, sRect.y, sRect.w, sRect.h);
    ctx.restore();

    // 内側の彫り込み枠
    const innerPad = Math.min(sRect.w, sRect.h) * 0.1;
    const inX = sRect.x + innerPad;
    const inY = sRect.y + innerPad * 0.8;
    const inW = sRect.w - innerPad * 2;
    const inH = sRect.h - innerPad * 1.6;

    ctx.fillStyle = '#222226';
    ctx.beginPath();
    ctx.roundRect(inX, inY, inW, inH, 5);
    ctx.fill();

    // 陸（平らな所）：墨をするたびにツヤっと濡れて広がる
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(oRect.x, oRect.y, oRect.w, oRect.h, 4);
    ctx.clip();

    const okaGrad = ctx.createLinearGradient(oRect.x, oRect.y, oRect.x, oRect.y + oRect.h);
    okaGrad.addColorStop(0, '#202024');
    okaGrad.addColorStop(1, '#2d2d33');
    ctx.fillStyle = okaGrad;
    ctx.fillRect(oRect.x, oRect.y, oRect.w, oRect.h);

    // すった墨の濡れツヤ
    const wetRad = Math.max(oRect.w, oRect.h) * (0.34 + this.grindWetness * 0.42);
    const wetCx = oRect.x + oRect.w * 0.5;
    const wetCy = oRect.y + oRect.h * 0.48;
    const wetGrad = ctx.createRadialGradient(wetCx, wetCy, 2, wetCx, wetCy, wetRad);
    const wetAlpha = clamp(0.28 + this.grindWetness * 0.52 * darkness, 0.25, 0.86);
    wetGrad.addColorStop(0, `rgba(10, 10, 11, ${wetAlpha.toFixed(3)})`);
    wetGrad.addColorStop(0.68, `rgba(14, 14, 16, ${(wetAlpha * 0.65).toFixed(3)})`);
    wetGrad.addColorStop(1, 'rgba(20, 20, 24, 0)');
    ctx.fillStyle = wetGrad;
    ctx.fillRect(oRect.x, oRect.y, oRect.w, oRect.h);

    // 濡れた陸のほのかな光沢
    if (this.grindWetness > 0.3) {
      ctx.fillStyle = `rgba(245, 240, 232, ${((this.grindWetness - 0.25) * 0.11).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(
        wetCx - oRect.w * 0.12,
        wetCy - oRect.h * 0.1,
        oRect.w * 0.22 * this.grindWetness,
        oRect.h * 0.11 * this.grindWetness,
        -0.3,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }
    ctx.restore();

    // 海（墨がたまっている深い所、黒くてツヤ）
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(uRect.x, uRect.y, uRect.w, uRect.h, 5);
    ctx.clip();

    const inkTone = Math.round(18 - darkness * 10); // するほど真っ黒に
    ctx.fillStyle = `rgb(${inkTone}, ${inkTone}, ${inkTone + 1})`;
    ctx.fillRect(uRect.x, uRect.y, uRect.w, uRect.h);

    // 墨液面の落ち着いたツヤ（メニスカス反射）
    const sheenGrad = ctx.createLinearGradient(uRect.x, uRect.y, uRect.x + uRect.w, uRect.y + uRect.h);
    sheenGrad.addColorStop(0, 'rgba(255, 250, 240, 0.13)');
    sheenGrad.addColorStop(0.35, 'rgba(255, 250, 240, 0.03)');
    sheenGrad.addColorStop(0.7, 'rgba(0, 0, 0, 0.12)');
    sheenGrad.addColorStop(1, 'rgba(255, 250, 240, 0.07)');
    ctx.fillStyle = sheenGrad;
    ctx.fillRect(uRect.x, uRect.y, uRect.w, uRect.h);

    // 墨をつけたときの波紋
    for (const r of this.dipRipples) {
      const rx = uRect.x + uRect.w * 0.5;
      const ry = uRect.y + uRect.h * 0.5;
      const maxRad = Math.min(uRect.w, uRect.h) * 0.48;
      ctx.strokeStyle = `rgba(235, 228, 215, ${((1 - r.t) * 0.28).toFixed(3)})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(rx, ry, maxRad * r.t * 1.15, maxRad * r.t * 0.85, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    // 海の縁の内影
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.5)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(uRect.x, uRect.y, uRect.w, uRect.h, 5);
    ctx.stroke();

    // 硯の下に控えめな案内文字（「墨をつける／する」が直感的に分かる程度）
    if (!sRect.horizontal) {
      ctx.fillStyle = 'rgba(244, 236, 224, 0.34)';
      ctx.font = `400 10px ${MINCHO_STACK}`;
      ctx.textAlign = 'center';
      ctx.fillText('海でつける・陸でする', sRect.x + sRect.w * 0.5, sRect.y + sRect.h + 15);
    }

    ctx.restore();
  }

  // 墨（黒い固形の棒。金の文字は描かない）
  _drawSumiStick(ctx, rect) {
    ctx.save();

    let x = rect.x;
    let y = rect.y;
    const { w, h } = rect;
    let angle = 0.04;

    if (this.grindStickPos) {
      // 墨すり中：ポインタの位置へ移動して少し傾ける
      x = this.grindStickPos.x - w * 0.5;
      y = this.grindStickPos.y - h * 0.72;
      angle = 0.24;
    }

    const cx = x + w * 0.5;
    const cy = y + h * 0.5;
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    ctx.translate(-cx, -cy);

    ctx.save();
    ctx.shadowColor = 'rgba(10, 6, 4, 0.45)';
    ctx.shadowBlur = this.grindStickPos ? 10 : 6;
    ctx.shadowOffsetX = 2;
    ctx.shadowOffsetY = this.grindStickPos ? 6 : 3;

    const grad = ctx.createLinearGradient(x, y, x + w, y);
    grad.addColorStop(0, '#141315');
    grad.addColorStop(0.35, '#252427');
    grad.addColorStop(0.75, '#1a191b');
    grad.addColorStop(1, '#100f11');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 2);
    ctx.fill();
    ctx.restore();

    // 固形墨の縁のわずかな立体感（装飾文字なし）
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.07)';
    ctx.lineWidth = 0.8;
    ctx.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3);

    // すり減った先端のほのかなツヤ
    ctx.fillStyle = 'rgba(255, 252, 245, 0.07)';
    ctx.fillRect(x + 2, y + h - 5, w - 4, 3);

    ctx.restore();
  }

  // 筆（竹の軸＋白〜黒の穂先。含んだ墨量で穂先の黒さが変わる）
  _drawRestingBrush(ctx, rest, brush, isWriting) {
    ctx.save();

    // 筆置き（小さな竹片）
    ctx.save();
    ctx.translate(rest.x, rest.y);
    ctx.rotate(rest.angle + Math.PI * 0.5);
    ctx.fillStyle = '#8b6f47';
    ctx.shadowColor = 'rgba(10, 6, 4, 0.35)';
    ctx.shadowBlur = 4;
    ctx.shadowOffsetY = 2;
    ctx.beginPath();
    ctx.roundRect(-14, -3.5, 28, 7, 2.5);
    ctx.fill();
    ctx.restore();

    // 書いている間は筆を持ち上げている状態（筆置きが空になる）
    if (isWriting) {
      ctx.restore();
      return;
    }

    const isSmall = brush.mode === 'small';
    const compactScale = rest.compact ? 0.78 : 1.0;
    const shaftLen = rest.length * 0.76;
    const tuftLen = rest.length * (isSmall ? 0.17 : 0.23);
    const shaftR = (isSmall ? 3.2 : 5.0) * compactScale;
    const tuftR = (isSmall ? 3.4 : 6.0) * compactScale;

    ctx.translate(rest.x, rest.y);
    ctx.rotate(rest.angle);

    // 影
    ctx.save();
    ctx.shadowColor = 'rgba(10, 6, 4, 0.42)';
    ctx.shadowBlur = 6;
    ctx.shadowOffsetX = 2;
    ctx.shadowOffsetY = 3;

    // 竹の軸（-shaftLen*0.58 〜 +shaftLen*0.42）
    const xStart = -shaftLen * 0.58;
    const xEnd = shaftLen * 0.42;
    const bambooGrad = ctx.createLinearGradient(0, -shaftR, 0, shaftR);
    bambooGrad.addColorStop(0, '#c8ae7a');
    bambooGrad.addColorStop(0.42, '#b09158');
    bambooGrad.addColorStop(0.85, '#85693a');
    bambooGrad.addColorStop(1, '#6b532c');
    ctx.fillStyle = bambooGrad;
    ctx.beginPath();
    ctx.roundRect(xStart, -shaftR, xEnd - xStart, shaftR * 2, shaftR * 0.6);
    ctx.fill();
    ctx.restore();

    // 竹の節（2か所）
    ctx.strokeStyle = 'rgba(58, 42, 18, 0.45)';
    ctx.lineWidth = 1.4;
    [xStart + (xEnd - xStart) * 0.28, xStart + (xEnd - xStart) * 0.68].forEach((nx) => {
      ctx.beginPath();
      ctx.moveTo(nx, -shaftR);
      ctx.lineTo(nx, shaftR);
      ctx.stroke();
    });

    // 口金（黒い綴じ部）
    const ferruleW = isSmall ? 8 : 11;
    ctx.fillStyle = '#242120';
    ctx.fillRect(xEnd - 1, -shaftR * 1.04, ferruleW, shaftR * 2.08);

    // 穂先（根元は生成りの白毛、先端に向かって墨の含み具合で黒く染まる）
    const tx0 = xEnd + ferruleW - 1;
    const txTip = tx0 + tuftLen;
    const inkLevel = clamp(brush.ink, 0, 1);

    const tuftGrad = ctx.createLinearGradient(tx0, 0, txTip, 0);
    // 墨が多いほど根元近くまで黒く、少ないほど白〜薄灰が残る
    const whiteStop = clamp(0.55 - inkLevel * 0.42, 0.12, 0.58);
    const tipGrey = Math.round(145 - inkLevel * 128);
    tuftGrad.addColorStop(0, '#e5dcc9');
    tuftGrad.addColorStop(whiteStop, inkLevel > 0.35 ? '#8e8679' : '#c9c0af');
    tuftGrad.addColorStop(1, `rgb(${tipGrey}, ${tipGrey - 1}, ${tipGrey - 2})`);

    ctx.fillStyle = tuftGrad;
    ctx.beginPath();
    ctx.moveTo(tx0, -tuftR * 0.85);
    ctx.bezierCurveTo(
      tx0 + tuftLen * 0.36,
      -tuftR * 1.15,
      tx0 + tuftLen * 0.74,
      -tuftR * 0.42,
      txTip,
      0
    );
    ctx.bezierCurveTo(
      tx0 + tuftLen * 0.74,
      tuftR * 0.42,
      tx0 + tuftLen * 0.36,
      tuftR * 1.15,
      tx0,
      tuftR * 0.85
    );
    ctx.closePath();
    ctx.fill();

    // 穂先の毛筋をごく細く
    ctx.strokeStyle = 'rgba(20, 18, 17, 0.25)';
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.moveTo(tx0 + 2, -tuftR * 0.35);
    ctx.quadraticCurveTo(tx0 + tuftLen * 0.55, -tuftR * 0.2, txTip - 1, 0);
    ctx.moveTo(tx0 + 2, tuftR * 0.35);
    ctx.quadraticCurveTo(tx0 + tuftLen * 0.55, tuftR * 0.2, txTip - 1, 0);
    ctx.stroke();

    ctx.restore();
  }

  // 半紙＋墨＋先生添削を1枚のキャンバスに合成（持ち帰り PNG / 貼り出し JPEG 用）
  composeFinishedSheet(brush, senseiBrush, senseiOverlayCanvas, width = PAPER_W * 2, height = PAPER_H * 2) {
    const out = document.createElement('canvas');
    out.width = width;
    out.height = height;
    const ctx = out.getContext('2d');

    ctx.fillStyle = '#f4f0e6';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(this.paperCanvas, 0, 0, width, height);

    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.globalAlpha = 0.56;
    ctx.drawImage(brush.bleedCanvas, 0, 0, width, height);
    ctx.globalAlpha = 1.0;
    ctx.drawImage(brush.inkCanvas, 0, 0, width, height);

    if (senseiBrush) {
      ctx.globalAlpha = 0.45;
      ctx.drawImage(senseiBrush.bleedCanvas, 0, 0, width, height);
      ctx.globalAlpha = 0.94;
      ctx.drawImage(senseiBrush.inkCanvas, 0, 0, width, height);
    }
    if (senseiOverlayCanvas) {
      ctx.globalAlpha = 0.96;
      ctx.drawImage(senseiOverlayCanvas, 0, 0, width, height);
    }
    ctx.restore();

    return out;
  }
}
