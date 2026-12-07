// 先生の添削（64×88 低解像度判定・朱筆アニメーション・一言コメント・かすれはんこ）

import { BrushEngine, PAPER_W, PAPER_H } from './brush.js';
import { MINCHO_STACK } from './paper.js';

const EVAL_W = 64;
const EVAL_H = 88;

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

// Safari でも確実に動く手動ボックスブラー（お手本マスクを太めにぼかす用）
function boxBlurAlpha(src, w, h, radius) {
  const tmp = new Float32Array(w * h);
  const dst = new Float32Array(w * h);
  const diam = radius * 2 + 1;

  // 横方向
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let k = -radius; k <= radius; k++) {
        const sx = clamp(x + k, 0, w - 1);
        sum += src[row + sx];
      }
      tmp[row + x] = sum / diam;
    }
  }
  // 縦方向
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let k = -radius; k <= radius; k++) {
        const sy = clamp(y + k, 0, h - 1);
        sum += tmp[sy * w + x];
      }
      dst[y * w + x] = sum / diam;
    }
  }
  return dst;
}

// 先生の朱筆・コメント・はんこを管理するクラス
export class SenseiCritique {
  constructor() {
    // 先生も同じ筆エンジン（朱墨 #d23a1f）を使う
    this.brush = new BrushEngine({
      paperW: PAPER_W,
      paperH: PAPER_H,
      color: [210, 58, 31],
      isSensei: true,
      seed: 909,
    });

    // 一言コメント・はんこ用の高解像度オーバーレイキャンバス
    const scale = Math.min(2, Math.max(window.devicePixelRatio || 1, 1.5));
    this.overlayScale = scale;
    this.overlayCanvas = document.createElement('canvas');
    this.overlayCanvas.width = Math.round(PAPER_W * scale);
    this.overlayCanvas.height = Math.round(PAPER_H * scale);
    this.overlayCtx = this.overlayCanvas.getContext('2d');
    this.overlayCtx.scale(scale, scale);

    this.reset();
  }

  reset() {
    this.brush.clear();
    this.overlayCtx.clearRect(0, 0, PAPER_W, PAPER_H);
    this.active = false;
    this.phase = 'idle'; // 'idle' | 'pause' | 'drawing' | 'comment' | 'stamp' | 'done'
    this.timer = 0;
    this.result = null;
    this.strokeQueue = [];
    this.currentStroke = null;
    this.currentStrokeTime = 0;
    this.commentFade = 0;
    this.stampDone = false;
    this.onStampCallback = null;
    this.onDoneCallback = null;
  }

  // お手本マスクとプレイヤーの墨を 64×88 で解析し、評価・添削プランを生成
  evaluate(playerBrush, odai) {
    const evalCanvas = document.createElement('canvas');
    evalCanvas.width = EVAL_W;
    evalCanvas.height = EVAL_H;
    const ectx = evalCanvas.getContext('2d');

    // 1. プレイヤーの墨を 64×88 に縮小してアルファ抽出
    ectx.clearRect(0, 0, EVAL_W, EVAL_H);
    ectx.drawImage(playerBrush.inkCanvas, 0, 0, EVAL_W, EVAL_H);
    const inkImg = ectx.getImageData(0, 0, EVAL_W, EVAL_H).data;
    const inkMask = new Float32Array(EVAL_W * EVAL_H);

    let totalInkMass = 0;
    let mainAreaInk = 0;
    let nameAreaInk = 0;
    let borderInk = 0;
    let minY = EVAL_H;
    let maxY = 0;
    let minX = EVAL_W;
    let maxX = 0;
    let borderHotspot = null;

    for (let y = 0; y < EVAL_H; y++) {
      for (let x = 0; x < EVAL_W; x++) {
        const idx = y * EVAL_W + x;
        const a = inkImg[idx * 4 + 3] / 255;
        inkMask[idx] = a;
        if (a > 0.14) {
          totalInkMass += a;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;

          // 中央の本文領域
          if (x >= EVAL_W * 0.24 && x <= EVAL_W * 0.84 && y >= EVAL_H * 0.08 && y <= EVAL_H * 0.94) {
            mainAreaInk += a;
          }
          // 左下の名前欄
          if (x >= EVAL_W * 0.04 && x <= EVAL_W * 0.25 && y >= EVAL_H * 0.52 && y <= EVAL_H * 0.95) {
            nameAreaInk += a;
          }
          // ふち近くのはみ出し領域
          if (x <= 2 || x >= EVAL_W - 3 || y <= 2 || y >= EVAL_H - 3) {
            borderInk += a;
            if (!borderHotspot) {
              borderHotspot = {
                x: (x / EVAL_W) * PAPER_W,
                y: (y / EVAL_H) * PAPER_H,
              };
            }
          }
        }
      }
    }

    const inkRatio = totalInkMass / (EVAL_W * EVAL_H);
    const hasName = nameAreaInk > 7.5;

    // 2. お手本の字を半紙上の書く位置に描いてぼかしたマスクと重なり（IoU寄り）を計算
    let shapeScore = 0.5;
    let bestCharPos = { x: PAPER_W * 0.52, y: PAPER_H * 0.45 };
    const charSlots = [];

    if (!odai.isFree) {
      const chars = Array.from(odai.text);
      ectx.clearRect(0, 0, EVAL_W, EVAL_H);
      ectx.fillStyle = '#000';
      ectx.textAlign = 'center';
      ectx.textBaseline = 'middle';

      const topY = EVAL_H * 0.14;
      const bottomY = EVAL_H * 0.9;
      const availH = bottomY - topY;
      const step = availH / chars.length;
      const fSize = Math.floor(Math.min(EVAL_W * 0.44, step * 0.86));
      ectx.font = `500 ${fSize}px ${MINCHO_STACK}`;

      const cx = EVAL_W * 0.52;
      chars.forEach((ch, idx) => {
        const cy = topY + step * (idx + 0.5);
        ectx.fillText(ch, cx, cy);
        charSlots.push({
          idx,
          yStart: Math.max(0, Math.floor(topY + step * idx)),
          yEnd: Math.min(EVAL_H - 1, Math.ceil(topY + step * (idx + 1))),
          paperX: (cx / EVAL_W) * PAPER_W,
          paperY: (cy / EVAL_H) * PAPER_H,
          radius: Math.min(PAPER_W * 0.21, ((step * 0.48) / EVAL_H) * PAPER_H),
        });
      });

      const refImg = ectx.getImageData(0, 0, EVAL_W, EVAL_H).data;
      const refRaw = new Float32Array(EVAL_W * EVAL_H);
      for (let i = 0; i < EVAL_W * EVAL_H; i++) {
        refRaw[i] = refImg[i * 4 + 3] / 255;
      }
      // 手書きの揺らぎを許すため太めにぼかす（2回ボックスブラー）
      const refBlur1 = boxBlurAlpha(refRaw, EVAL_W, EVAL_H, 2);
      const refBlur = boxBlurAlpha(refBlur1, EVAL_W, EVAL_H, 2);

      // 全体の重なり（ソフト F1 / IoU に近い指標）
      let inter = 0;
      let union = 0;
      for (let i = 0; i < EVAL_W * EVAL_H; i++) {
        const p = inkMask[i] > 0.14 ? 1 : 0;
        const r = clamp(refBlur[i] * 2.1, 0, 1);
        inter += Math.min(p, r);
        union += Math.max(p, r * 0.72);
      }
      const rawIou = union > 1 ? inter / union : 0;
      // ゆるく気持ちよく評価する（0.18〜0.55 の重なりを 0.4〜0.96 に伸ばす）
      shapeScore = clamp(rawIou * 2.1, 0, 1);

      // 各文字枠ごとの出来を測り、一番よい字に ◎ / 花丸 を置く
      let bestSlotScore = -1;
      const scoredSlots = [];
      for (const slot of charSlots) {
        let sInter = 0;
        let sInk = 0;
        for (let y = slot.yStart; y < slot.yEnd; y++) {
          for (let x = Math.floor(EVAL_W * 0.2); x < Math.floor(EVAL_W * 0.85); x++) {
            const idx = y * EVAL_W + x;
            const p = inkMask[idx] > 0.14 ? 1 : 0;
            const r = clamp(refBlur[idx] * 2.1, 0, 1);
            sInter += Math.min(p, r);
            sInk += p;
          }
        }
        const slotScore = sInk > 8 ? sInter / Math.sqrt(sInk + 12) : 0;
        scoredSlots.push({ slot, slotScore, sInk });
        if (slotScore > bestSlotScore) {
          bestSlotScore = slotScore;
          bestCharPos = { x: slot.paperX, y: slot.paperY, radius: slot.radius };
        }
      }

      // 2番目に墨が入っている文字枠（添削の賑やかさ用に小さな〇を添えられる位置）
      scoredSlots.sort((a, b) => b.slotScore - a.slotScore);
      if (scoredSlots.length >= 2 && scoredSlots[1].sInk > 22) {
        bestCharPos.secondaryPos = {
          x: scoredSlots[1].slot.paperX,
          y: scoredSlots[1].slot.paperY,
          radius: scoredSlots[1].slot.radius * 0.72,
        };
      }
    } else {
      // 「自由に書く」：書いた領域の中心付近を高く評価
      shapeScore = clamp(0.42 + inkRatio * 3.8 + Math.min(0.25, playerBrush.analytics.strokeCount * 0.03), 0, 0.94);
      if (maxY > minY) {
        bestCharPos = {
          x: (((minX + maxX) * 0.5) / EVAL_W) * PAPER_W,
          y: (((minY + maxY) * 0.5) / EVAL_H) * PAPER_H,
          radius: 76,
        };
      }
    }

    // 3. 各種特徴の集計
    const a = playerBrush.analytics;
    const elapsedSec =
      a.firstStrokeTime !== null && a.lastStrokeTime !== null
        ? (a.lastStrokeTime - a.firstStrokeTime) / 1000
        : 99;
    const avgSpeed = playerBrush.getAverageSpeed();
    const dryRatio = playerBrush.getDryRatio();
    const bigPools = a.pools.filter((p) => p.radius > 16);
    const hasOverflow = a.overflowPoints.length > 0 || borderInk > 4.5;
    const overflowPoint =
      a.overflowPoints.length > 0 ? a.overflowPoints[0] : borderHotspot;

    const hour = new Date().getHours();
    const isLateNight = hour >= 0 && hour <= 4;

    const spanH = maxY > minY ? (maxY - minY) / EVAL_H : 0;
    const isTiny = inkRatio > 0.004 && (inkRatio < 0.025 || spanH < 0.24);
    const isEmpty = inkRatio < 0.004 || a.strokeCount === 0;
    const isSuperFast = a.strokeCount >= 2 && elapsedSec < 10;

    // はんこの押印位置：右下周辺の候補から墨の重なりが最も少ない余白を選ぶ（文字が読めるように）
    const stampCandidates = [
      { x: PAPER_W - 80, y: PAPER_H - 86 },
      { x: PAPER_W - 80, y: PAPER_H - 184 },
      { x: PAPER_W - 166, y: PAPER_H - 86 },
      { x: 96, y: PAPER_H - 86 },
    ];
    let stampPos = stampCandidates[0];
    let minStampInk = Infinity;
    for (const cand of stampCandidates) {
      const ex = (cand.x / PAPER_W) * EVAL_W;
      const ey = (cand.y / PAPER_H) * EVAL_H;
      const radE = (58 / PAPER_W) * EVAL_W;
      let inkOverlap = 0;
      for (let yy = Math.max(0, Math.floor(ey - radE)); yy <= Math.min(EVAL_H - 1, Math.ceil(ey + radE)); yy++) {
        for (let xx = Math.max(0, Math.floor(ex - radE)); xx <= Math.min(EVAL_W - 1, Math.ceil(ex + radE)); xx++) {
          if (Math.hypot(xx - ex, yy - ey) <= radE) {
            inkOverlap += inkMask[yy * EVAL_W + xx];
          }
        }
      }
      if (inkOverlap < minStampInk) {
        minStampInk = inkOverlap;
        stampPos = cand;
      }
    }

    // 4. はんこ・コメント・花丸ランクを決定（ゆるくて、くすっとする判定）
    let stamp = 'よくできました';
    let markKind = 'maru'; // 'hanamaru' | 'nijumaru' | 'maru' | 'none'
    let mainComment = '';
    let isGold = false;

    if (isEmpty) {
      stamp = 'もうすこし';
      markKind = 'maru'; // 白紙でも励ましの〇を1つ
      mainComment = 'まだ白紙ですよ';
    } else if (isLateNight && Math.random() < 0.48) {
      stamp = 'ねむそう';
      markKind = shapeScore > 0.55 ? 'hanamaru' : 'maru';
      mainComment = odai.comments && Math.random() < 0.6
        ? pick(odai.comments)
        : '夜ふかししないで寝ましょう';
    } else if (!odai.isFree && shapeScore < 0.18 && inkRatio > 0.04) {
      // 自由奔放すぎる場合：くすっとする「読めません」か「天才」
      if (avgSpeed > 260 || a.strokeCount >= 7) {
        stamp = Math.random() < 0.4 ? '天才' : '読めません';
        markKind = stamp === '天才' ? 'hanamaru' : 'maru';
        mainComment = stamp === '天才'
          ? '先生には真似できません'
          : '先生には読めません';
        if (stamp === '天才' && hasName) isGold = true;
      } else {
        stamp = '読めません';
        markKind = 'maru';
        mainComment = '先生には読めません';
      }
    } else {
      // 総合スコア（形＋バランス＋名前＋かすれの味）
      let score = shapeScore * 0.66;
      if (inkRatio >= 0.035 && inkRatio <= 0.28) score += 0.18;
      if (hasName) score += 0.12;
      if (dryRatio >= 0.08 && dryRatio <= 0.38) score += 0.08; // 味のあるかすれ
      if (bigPools.length >= 2) score -= 0.07;
      if (isTiny) score -= 0.15;

      if (score >= 0.72 && !isTiny) {
        stamp = Math.random() < 0.22 ? '天才' : 'たいへんよくできました';
        markKind = 'hanamaru';
        isGold = true;
      } else if (score >= 0.54) {
        stamp = 'よくできました';
        markKind = score >= 0.62 ? 'hanamaru' : 'nijumaru';
        if (score >= 0.68 && hasName) isGold = true;
      } else if (avgSpeed > 310) {
        stamp = '勢いはある';
        markKind = 'nijumaru';
      } else if (score >= 0.34) {
        stamp = 'がんばりました';
        markKind = 'maru';
      } else {
        stamp = 'もうすこし';
        markKind = 'maru';
      }

      // 一言コメント選択（お題専用コメントをほどよく混ぜる）
      const candidates = [];
      if (odai.comments && odai.comments.length > 0 && Math.random() < 0.55) {
        candidates.push(pick(odai.comments));
      }
      if (hasOverflow) {
        candidates.push('紙からはみ出す気概、買います');
      }
      if (bigPools.length >= 1) {
        candidates.push('墨、つけすぎ');
      }
      if (dryRatio > 0.44) {
        candidates.push('墨をつけましょう');
      } else if (dryRatio >= 0.12 && dryRatio <= 0.36) {
        candidates.push('かすれに味があります');
      }
      if (isTiny) {
        candidates.push('もう少し大きく書きましょう');
      }
      if (isSuperFast) {
        candidates.push('書くのが早いですね');
      }
      if (avgSpeed > 310) {
        candidates.push('はらいに勢いがあります。ありすぎます');
      } else if (avgSpeed < 130 && a.tomeCount >= 2) {
        candidates.push('とめがきれいです');
        candidates.push('心が落ち着いていますね');
      }

      if (candidates.length > 0) {
        mainComment = candidates[0];
      } else if (odai.comments && odai.comments.length > 0) {
        mainComment = pick(odai.comments);
      } else {
        mainComment = pick([
          'とめがきれいです',
          '心が落ち着いていますね',
          'のびのび書けました',
        ]);
      }
    }

    // 名前欄に墨がない場合は、必ず「名前を書きましょう」を添える（仕様必須）
    const nameMissing = !hasName && !isEmpty;

    return {
      stamp,
      markKind,
      mainComment,
      nameMissing,
      isGold,
      bestCharPos,
      stampPos,
      bigPool: bigPools.length > 0 ? bigPools[0] : null,
      overflowPoint: hasOverflow ? overflowPoint : null,
      isEmpty,
    };
  }

  // 添削アニメーションを開始
  start(playerBrush, odai, { reducedMotion = false, onStamp = null, onDone = null } = {}) {
    this.reset();
    this.result = this.evaluate(playerBrush, odai);
    this.reducedMotion = reducedMotion;
    this.onStampCallback = onStamp;
    this.onDoneCallback = onDone;

    this._buildBrushStrokes(this.result);

    this.active = true;
    this.phase = 'pause';
    this.timer = 0;

    // reducedMotion 時は間と描画をすばやく完了させる
    if (reducedMotion) {
      this._finishInstantly();
    }
    return this.result;
  }

  // 先生の朱筆で描く軌道（花丸・◎・〇・囲み丸＋矢印）を生成
  _buildBrushStrokes(res) {
    const strokes = [];

    // 1. 評価マーク（花丸 / ◎ / 〇）— 評価がよくなくても必ず1つは〇をつける
    const cx = clamp(res.bestCharPos.x, 128, PAPER_W - 118);
    const cy = clamp(res.bestCharPos.y, 132, PAPER_H - 138);
    const r = clamp(res.bestCharPos.radius || 76, 60, 88);

    if (res.markKind === 'hanamaru') {
      // とてもよい時の「花丸」：内から外へ勢いよくぐるぐる巻く渦巻き（2.6回転）
      const spiral = [];
      const steps = 84;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const a = -0.6 + t * Math.PI * 5.3;
        const rad = 5 + Math.pow(t, 0.92) * (r * 0.66);
        spiral.push({
          x: cx + Math.cos(a) * rad * 1.05,
          y: cy + Math.sin(a) * rad * 0.96,
          pressure: 0.46 + Math.sin(t * Math.PI) * 0.38,
        });
      }
      strokes.push({ points: spiral, duration: 0.58 });

      // まわりの花びら（6枚のふっくらした花弁をぐるりと一筆で描く）
      const petals = [];
      const petalCount = 6;
      const pSteps = 120;
      for (let i = 0; i <= pSteps; i++) {
        const t = i / pSteps;
        const a = -Math.PI * 0.45 + t * Math.PI * 2.04;
        const lobe = Math.abs(Math.sin(t * petalCount * Math.PI));
        // 谷（0.68r）と花びらの山（1.20r）をはっきりさせて花丸らしく
        const rad = r * (0.68 + 0.52 * Math.pow(lobe, 0.58));
        petals.push({
          x: cx + Math.cos(a) * rad,
          y: cy + Math.sin(a) * rad,
          pressure: 0.38 + Math.pow(lobe, 0.6) * 0.42,
        });
      }
      strokes.push({ points: petals, duration: 0.72 });
    } else if (res.markKind === 'nijumaru') {
      strokes.push({ points: this._makeCirclePoints(cx, cy, r * 0.92, 48), duration: 0.42 });
      strokes.push({ points: this._makeCirclePoints(cx + 2, cy - 1, r * 0.58, 40), duration: 0.34 });
    } else {
      // 評価がよくなくても必ず1つは「〇」をつける
      strokes.push({ points: this._makeCirclePoints(cx, cy, r * 0.78, 44), duration: 0.4 });
    }

    // もう1文字きれいに書けていれば、ささやかな「〇」を添える
    if (res.bestCharPos.secondaryPos && !res.isEmpty) {
      const sp = res.bestCharPos.secondaryPos;
      if (Math.hypot(sp.x - cx, sp.y - cy) > r * 1.35) {
        const sx = clamp(sp.x, 90, PAPER_W - 90);
        const sy = clamp(sp.y, 100, PAPER_H - 110);
        const sr = clamp(sp.radius || 46, 36, 54);
        strokes.push({ points: this._makeCirclePoints(sx, sy, sr, 36), duration: 0.32 });
      }
    }

    // 2. はみ出し or 墨だまりへの小さな囲み丸＋矢印（メインの花丸・◎と丸かぶりしない時のみ）
    const issuePoint = res.bigPool || res.overflowPoint;
    if (issuePoint && !res.isEmpty && Math.hypot(issuePoint.x - cx, issuePoint.y - cy) > r * 0.72) {
      const ix = clamp(issuePoint.x, 32, PAPER_W - 32);
      const iy = clamp(issuePoint.y, 38, PAPER_H - 38);
      const ir = clamp((issuePoint.radius || 22) * 1.05, 18, 34);

      // 小さな囲み丸
      strokes.push({ points: this._makeCirclePoints(ix, iy, ir, 30), duration: 0.28 });

      // 少し離れた場所から指す矢印
      const dirX = ix > PAPER_W * 0.5 ? -1 : 1;
      const dirY = iy > PAPER_H * 0.5 ? -1 : 1;
      const ax1 = clamp(ix + dirX * (ir + 44), 24, PAPER_W - 24);
      const ay1 = clamp(iy + dirY * (ir + 28), 24, PAPER_H - 24);
      const ax2 = ix + dirX * (ir + 6);
      const ay2 = iy + dirY * (ir + 6);

      // 矢印の軸
      const shaft = [];
      for (let i = 0; i <= 14; i++) {
        const t = i / 14;
        shaft.push({
          x: ax1 + (ax2 - ax1) * t,
          y: ay1 + (ay2 - ay1) * t,
          pressure: 0.42 - t * 0.1,
        });
      }
      strokes.push({ points: shaft, duration: 0.2 });

      // 矢じり（V字）
      const ang = Math.atan2(ay2 - ay1, ax2 - ax1);
      const barbLen = 14;
      const b1x = ax2 - Math.cos(ang - 0.52) * barbLen;
      const b1y = ay2 - Math.sin(ang - 0.52) * barbLen;
      const b2x = ax2 - Math.cos(ang + 0.52) * barbLen;
      const b2y = ay2 - Math.sin(ang + 0.52) * barbLen;
      strokes.push({
        points: [
          { x: b1x, y: b1y, pressure: 0.35 },
          { x: ax2, y: ay2, pressure: 0.48 },
          { x: b2x, y: b2y, pressure: 0.32 },
        ],
        duration: 0.16,
      });
    }

    this.strokeQueue = strokes;
  }

  _makeCirclePoints(cx, cy, r, steps) {
    const pts = [];
    const tilt = (Math.random() - 0.5) * 0.24;
    const rx = r * (0.95 + Math.random() * 0.12);
    const ry = r * (0.92 + Math.random() * 0.12);
    const startA = -Math.PI * 0.35;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const a = startA - t * Math.PI * 2.12;
      const wobble = 1 + Math.sin(a * 3 + 1.2) * 0.04;
      const lx = Math.cos(a) * rx * wobble;
      const ly = Math.sin(a) * ry * wobble;
      pts.push({
        x: cx + lx * Math.cos(tilt) - ly * Math.sin(tilt),
        y: cy + lx * Math.sin(tilt) + ly * Math.cos(tilt),
        pressure: 0.46 + Math.sin(t * Math.PI) * 0.3,
      });
    }
    return pts;
  }

  // reducedMotion 時の即時描画
  _finishInstantly() {
    while (this.strokeQueue.length > 0) {
      const st = this.strokeQueue.shift();
      const pts = st.points;
      if (pts.length < 2) continue;
      this.brush.beginStroke(pts[0].x, pts[0].y, { pressure: pts[0].pressure });
      for (let i = 1; i < pts.length; i++) {
        this.brush.moveStroke(pts[i].x, pts[i].y, { pressure: pts[i].pressure });
        this.brush.update(0.016);
      }
      this.brush.endStroke();
      for (let k = 0; k < 8; k++) this.brush.update(0.016);
    }
    this._drawComments(1.0);
    this._drawHanko(this.result.stamp);
    this.stampDone = true;
    this.phase = 'done';
    if (this.onStampCallback) this.onStampCallback();
    if (this.onDoneCallback) this.onDoneCallback(this.result);
  }

  // 毎フレームの添削アニメ更新
  update(dt) {
    if (!this.active || this.phase === 'done') return false;

    if (this.phase === 'pause') {
      // 仕様: 半紙が上へすっと動き、0.6秒の間
      this.timer += dt;
      if (this.timer >= 0.62) {
        this.phase = 'drawing';
        this.timer = 0;
      }
      return true;
    }

    if (this.phase === 'drawing') {
      if (!this.currentStroke) {
        if (this.strokeQueue.length === 0) {
          // 朱筆の余韻が終わったらコメント表示へ
          const still = this.brush.update(dt);
          if (!still) {
            this.phase = 'comment';
            this.timer = 0;
          }
          return true;
        }
        this.currentStroke = this.strokeQueue.shift();
        this.currentStrokeTime = 0;
        const p0 = this.currentStroke.points[0];
        this.brush.beginStroke(p0.x, p0.y, { pressure: p0.pressure });
      }

      // ヘッドレスや低FPSでも滑らかな曲線になるよう細かくサブステップ補間して運筆
      const prevTime = this.currentStrokeTime;
      this.currentStrokeTime += dt;
      const dur = this.currentStroke.duration;
      const pts = this.currentStroke.points;
      const subSteps = Math.max(1, Math.ceil(dt / 0.008));
      const subDt = dt / subSteps;

      for (let s = 1; s <= subSteps; s++) {
        const curT = clamp((prevTime + subDt * s) / dur, 0, 1);
        const fIdx = curT * (pts.length - 1);
        const i0 = Math.floor(fIdx);
        const i1 = Math.min(pts.length - 1, i0 + 1);
        const frac = fIdx - i0;

        const tx = pts[i0].x + (pts[i1].x - pts[i0].x) * frac;
        const ty = pts[i0].y + (pts[i1].y - pts[i0].y) * frac;
        const tp = pts[i0].pressure + (pts[i1].pressure - pts[i0].pressure) * frac;

        this.brush.moveStroke(tx, ty, { pressure: tp });
        this.brush.update(subDt);
      }

      if (this.currentStrokeTime >= dur) {
        this.brush.endStroke();
        this.currentStroke = null;
      }
      return true;
    }

    if (this.phase === 'comment') {
      this.timer += dt;
      this.commentFade = clamp(this.timer / 0.35, 0, 1);
      this.overlayCtx.clearRect(0, 0, PAPER_W, PAPER_H);
      this._drawComments(this.commentFade);

      if (this.timer >= 0.55) {
        this.phase = 'stamp';
        this.timer = 0;
      }
      return true;
    }

    if (this.phase === 'stamp') {
      if (!this.stampDone) {
        this.overlayCtx.clearRect(0, 0, PAPER_W, PAPER_H);
        this._drawComments(1.0);
        this._drawHanko(this.result.stamp);
        this.stampDone = true;
        if (this.onStampCallback) this.onStampCallback();
      }
      this.timer += dt;
      if (this.timer >= 0.32) {
        this.phase = 'done';
        if (this.onDoneCallback) this.onDoneCallback(this.result);
      }
      return true;
    }

    return false;
  }

  // 右上の余白に朱色の一言コメント（縦書き・少し傾ける）＋名前忘れ注記
  _drawComments(alpha) {
    const ctx = this.overlayCtx;
    const res = this.result;
    if (!res) return;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#cc371d';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // 縦書きで1列ずつ描画するヘルパー
    const drawVerticalNote = (text, startX, startY, fontSize, tiltRad) => {
      ctx.save();
      ctx.translate(startX, startY);
      ctx.rotate(tiltRad);
      ctx.font = `500 ${fontSize}px ${MINCHO_STACK}`;
      const chars = Array.from(text);
      const step = fontSize * 1.14;
      const maxPerCol = 15;
      let col = 0;
      let row = 0;
      for (const ch of chars) {
        const cx = -col * (fontSize * 1.32);
        const cy = row * step;
        // 句読点は少し右上寄せに
        if (ch === '、' || ch === '。') {
          ctx.fillText(ch, cx + fontSize * 0.28, cy - fontSize * 0.22);
        } else {
          ctx.fillText(ch, cx, cy);
        }
        row += 1;
        if (row >= maxPerCol) {
          row = 0;
          col += 1;
        }
      }
      ctx.restore();
    };

    // 右上の余白にメインコメント
    drawVerticalNote(res.mainComment, PAPER_W - 36, 70, 18.5, -0.042);

    // 名前欄に墨がない場合、必ず「名前を書きましょう」を朱記
    if (res.nameMissing) {
      drawVerticalNote('名前を書きましょう', 46, PAPER_H * 0.56, 17, 0.04);
    }

    ctx.restore();
  }

  // 丸い朱色のはんこ（中央ぞろえ横書き1〜3段で正しく読める＋自然な朱肉のかすれ・わずかに傾く）
  _drawHanko(text) {
    // 高精細な一時キャンバスにはんこを描き、朱肉のかすれを抜いてからオーバーレイへ転写
    const size = 148;
    const sc = 2;
    const tmp = document.createElement('canvas');
    tmp.width = size * sc;
    tmp.height = size * sc;
    const tctx = tmp.getContext('2d');
    tctx.scale(sc, sc);

    const cx = size * 0.5;
    const cy = size * 0.5;
    const R = 53;

    tctx.strokeStyle = '#cf351b';
    tctx.fillStyle = '#cf351b';

    // 外枠の二重丸
    tctx.lineWidth = 3.4;
    tctx.beginPath();
    tctx.arc(cx, cy, R, 0, Math.PI * 2);
    tctx.stroke();

    tctx.lineWidth = 1.2;
    tctx.beginPath();
    tctx.arc(cx, cy, R - 5.2, 0, Math.PI * 2);
    tctx.stroke();

    // はんこの文言を横書き中央ぞろえ（1〜3段）で読みやすく配置
    const rows = this._splitHankoRows(text);
    tctx.textAlign = 'center';
    tctx.textBaseline = 'middle';

    const maxChars = Math.max(...rows.map((r) => Array.from(r).length));
    let fontSize;
    let lineStep;
    if (rows.length === 1) {
      fontSize = maxChars <= 2 ? 31 : 22;
      lineStep = fontSize * 1.1;
    } else if (rows.length === 2) {
      fontSize = maxChars <= 3 ? 21 : 18.5;
      lineStep = fontSize * 1.32;
    } else {
      // 3段（「たいへん／よくでき／ました」）
      fontSize = 16.5;
      lineStep = fontSize * 1.26;
    }

    tctx.font = `700 ${fontSize}px ${MINCHO_STACK}`;
    const totalH = (rows.length - 1) * lineStep;
    rows.forEach((rowText, rIdx) => {
      const yPos = cy - totalH * 0.5 + rIdx * lineStep;
      tctx.fillText(rowText, cx, yPos);
    });

    // 朱肉の自然な微細かすれ（文字が欠けて読めなくならないよう細かく控えめに）
    tctx.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 280; i++) {
      const a = Math.random() * Math.PI * 2;
      const dist = Math.sqrt(Math.random()) * (R + 3);
      const nx = cx + Math.cos(a) * dist;
      const ny = cy + Math.sin(a) * dist;
      const rw = 0.5 + Math.random() * 1.35;
      const rh = 0.5 + Math.random() * 1.15;
      tctx.fillStyle = `rgba(0,0,0,${(0.16 + Math.random() * 0.34).toFixed(2)})`;
      tctx.fillRect(nx, ny, rw, rh);
    }
    // 外縁の片隅だけごくわずかに押印ムラ
    const edgeA = Math.random() * Math.PI * 2;
    const grad = tctx.createRadialGradient(
      cx + Math.cos(edgeA) * (R + 4),
      cy + Math.sin(edgeA) * (R + 4),
      2,
      cx + Math.cos(edgeA) * (R + 4),
      cy + Math.sin(edgeA) * (R + 4),
      30
    );
    grad.addColorStop(0, 'rgba(0,0,0,0.28)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    tctx.fillStyle = grad;
    tctx.fillRect(0, 0, size, size);

    // 墨と重なりにくい右下余白へ、ほんの少し傾けて押印
    const pos = (this.result && this.result.stampPos) || { x: PAPER_W - 80, y: PAPER_H - 86 };
    const tilt = (Math.random() - 0.5) * 0.16 - 0.04;

    const ctx = this.overlayCtx;
    ctx.save();
    ctx.translate(pos.x, pos.y);
    ctx.rotate(tilt);
    ctx.drawImage(tmp, -size * 0.5, -size * 0.5, size, size);
    ctx.restore();
  }

  _splitHankoRows(text) {
    const map = {
      たいへんよくできました: ['たいへん', 'よくでき', 'ました'],
      よくできました: ['よくでき', 'ました'],
      がんばりました: ['がんばり', 'ました'],
      もうすこし: ['もう', 'すこし'],
      勢いはある: ['勢いは', 'ある'],
      ねむそう: ['ねむ', 'そう'],
      読めません: ['読め', 'ません'],
      天才: ['天才'],
    };
    if (map[text]) return map[text];
    const chars = Array.from(text);
    if (chars.length <= 3) return [text];
    const mid = Math.ceil(chars.length / 2);
    return [chars.slice(0, mid).join(''), chars.slice(mid).join('')];
  }
}
