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

    this.lastMainComment = '';
    this.reset();
  }

  reset() {
    this.brush.clear();
    // 先生の朱筆は豊かな墨量にしつつ、速い運筆やはらい先でわずかに筆筋が出る程度に
    this.brush.ink = 0.78;
    this.brush.darkness = 0.96;
    this.overlayCtx.clearRect(0, 0, PAPER_W, PAPER_H);
    this.active = false;
    this.phase = 'idle'; // 'idle' | 'pause' | 'drawing' | 'comment' | 'stamp' | 'done'
    this.timer = 0;
    this.strokeGapTimer = 0;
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
    let minY = EVAL_H;
    let maxY = 0;
    let minX = EVAL_W;
    let maxX = 0;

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
        }
      }
    }

    // はみ出し専用チェック（100×138 で紙の端 3% 以内にある確かな墨だけを見る）
    const edgeW = 100;
    const edgeH = 138;
    const edgeCanvas = document.createElement('canvas');
    edgeCanvas.width = edgeW;
    edgeCanvas.height = edgeH;
    const edgeCtx = edgeCanvas.getContext('2d');
    edgeCtx.drawImage(playerBrush.inkCanvas, 0, 0, edgeW, edgeH);
    const edgeImg = edgeCtx.getImageData(0, 0, edgeW, edgeH).data;
    const mx3 = Math.floor(edgeW * 0.03); // 3px (= 3.0%)
    const my3 = Math.floor(edgeH * 0.03); // 4px (= 2.9%)

    let borderInkMass = 0;
    let borderSumX = 0;
    let borderSumY = 0;
    let borderWeight = 0;
    for (let y = 0; y < edgeH; y++) {
      const nearY = y < my3 || y >= edgeH - my3;
      for (let x = 0; x < edgeW; x++) {
        if (!nearY && x >= mx3 && x < edgeW - mx3) continue;
        const a = edgeImg[(y * edgeW + x) * 4 + 3] / 255;
        // 薄いにじみや消えかけのはらい先は除外し、はっきり墨が端にある時だけ集計
        if (a > 0.26) {
          borderInkMass += a;
          borderSumX += x * a;
          borderSumY += y * a;
          borderWeight += a;
        }
      }
    }
    const borderHotspot =
      borderWeight > 0
        ? {
            x: (borderSumX / borderWeight / edgeW) * PAPER_W,
            y: (borderSumY / borderWeight / edgeH) * PAPER_H,
          }
        : null;

    const inkRatio = totalInkMass / (EVAL_W * EVAL_H);
    const hasName = nameAreaInk > 3.2;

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
    // 紙の外に実際に出た点（かつ端3%以内にもはっきり墨が届いている時だけ：はらいの消えかけ誤爆を防ぐ）
    const realOutsidePts = a.overflowPoints.filter(
      (pt) => pt.x < -1 || pt.x > PAPER_W + 1 || pt.y < -1 || pt.y > PAPER_H + 1
    );
    const hasOverflow =
      borderInkMass >= 5.0 || (realOutsidePts.length > 0 && borderInkMass >= 2.0);
    const overflowPoint =
      borderHotspot || (realOutsidePts.length > 0 ? realOutsidePts[0] : null);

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

      // 一言コメント選択（候補からランダムに選び、毎回同じにならないようにする）
      const candidates = [];
      if (odai.comments && odai.comments.length > 0) {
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
      } else if (dryRatio >= 0.11 && dryRatio <= 0.38) {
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
      } else if (avgSpeed < 145 && a.tomeCount >= 2) {
        candidates.push(pick(['とめがきれいです', '心が落ち着いていますね']));
      }
      if (shapeScore >= 0.56) {
        candidates.push(pick(['のびのび書けました', '堂々としていますね', 'とめがきれいです']));
      }
      if (candidates.length < 2) {
        candidates.push(
          pick(['とめがきれいです', '心が落ち着いていますね', 'のびのび書けました', 'よい筆づかいです'])
        );
      }

      // 重複を省き、直前と同じコメントをなるべく避けてランダムに1つ選ぶ
      const unique = [...new Set(candidates)];
      const fresh = unique.length > 1 ? unique.filter((c) => c !== this.lastMainComment) : unique;
      mainComment = pick(fresh.length > 0 ? fresh : unique);
    }

    this.lastMainComment = mainComment;

    // 名前欄に墨がない場合は、必ず「名前を書きましょう」を添える（仕様必須。全体で1〜2個まで）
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
      // とてもよい時の「花丸」：内から外へ勢いよくぐるぐる巻く渦巻き＋はずむ花びら
      strokes.push({
        points: this._makeSpiralPoints(cx, cy, r * 0.62, 92),
        duration: 0.48,
      });
      strokes.push({
        points: this._makePetalPoints(cx, cy, r, 132),
        duration: 0.68,
      });
    } else if (res.markKind === 'nijumaru') {
      strokes.push({ points: this._makeCirclePoints(cx, cy, r * 0.92, 54), duration: 0.39 });
      strokes.push({
        points: this._makeCirclePoints(cx + 3, cy - 2, r * 0.56, 44),
        duration: 0.31,
      });
    } else {
      // 評価がよくなくても必ず1つは「〇」をつける
      strokes.push({ points: this._makeCirclePoints(cx, cy, r * 0.78, 50), duration: 0.37 });
    }

    // もう1文字きれいに書けていれば、ささやかな「〇」を添える
    if (res.bestCharPos.secondaryPos && !res.isEmpty) {
      const sp = res.bestCharPos.secondaryPos;
      if (Math.hypot(sp.x - cx, sp.y - cy) > r * 1.35) {
        const sx = clamp(sp.x, 90, PAPER_W - 90);
        const sy = clamp(sp.y, 100, PAPER_H - 110);
        const sr = clamp(sp.radius || 46, 36, 54);
        strokes.push({ points: this._makeCirclePoints(sx, sy, sr, 42), duration: 0.31 });
      }
    }

    // 2. はみ出し or 墨だまりへの小さな囲み丸＋矢印（メインの花丸・◎と丸かぶりしない時のみ）
    const issuePoint = res.bigPool || res.overflowPoint;
    if (issuePoint && !res.isEmpty && Math.hypot(issuePoint.x - cx, issuePoint.y - cy) > r * 0.78) {
      const ix = clamp(issuePoint.x, 32, PAPER_W - 32);
      const iy = clamp(issuePoint.y, 38, PAPER_H - 38);
      const ir = clamp((issuePoint.radius || 22) * 1.05, 18, 34);

      // 小さな囲み丸（さっと囲んで抜く）
      strokes.push({ points: this._makeCirclePoints(ix, iy, ir, 36), duration: 0.27 });

      // メインの〇・周囲の余白を見て重なりにくい方向から指す短い矢印
      const arrowDirs = [
        { dx: ix > PAPER_W * 0.5 ? -1 : 1, dy: iy > PAPER_H * 0.5 ? -1 : 1 },
        { dx: ix > PAPER_W * 0.5 ? -1 : 1, dy: iy > PAPER_H * 0.5 ? 1 : -1 },
        { dx: 0, dy: iy > PAPER_H * 0.5 ? -1 : 1 },
        { dx: ix > PAPER_W * 0.5 ? 1 : -1, dy: iy > PAPER_H * 0.5 ? -1 : 1 },
      ];
      let bestArrow = null;
      let bestClearance = -Infinity;
      for (const d of arrowDirs) {
        const len = Math.hypot(d.dx, d.dy) || 1;
        const ux = d.dx / len;
        const uy = d.dy / len;
        const cAx1 = clamp(ix + ux * (ir + 38), 28, PAPER_W - 28);
        const cAy1 = clamp(iy + uy * (ir + 36), 30, PAPER_H - 30);
        const cAx2 = ix + ux * (ir + 7);
        const cAy2 = iy + uy * (ir + 7);
        const distStart = Math.hypot(cAx1 - cx, cAy1 - cy) - r * 1.05;
        const distMid = Math.hypot((cAx1 + cAx2) * 0.5 - cx, (cAy1 + cAy2) * 0.5 - cy) - r * 1.05;
        const actualLen = Math.hypot(cAx2 - cAx1, cAy2 - cAy1);
        const score = Math.min(distStart, distMid) + Math.min(28, actualLen) * 0.4;
        if (score > bestClearance) {
          bestClearance = score;
          bestArrow = { ax1: cAx1, ay1: cAy1, ax2: cAx2, ay2: cAy2, ux, uy };
        }
      }
      const { ax1, ay1, ax2, ay2, ux, uy } = bestArrow;

      // 少しだけ反りのある手書き矢印の軸（入り強め→すっと抜く）
      const bend = 5.5;
      const mx = (ax1 + ax2) * 0.5 - uy * bend;
      const my = (ay1 + ay2) * 0.5 + ux * bend;
      const shaft = [];
      const shaftSteps = 18;
      for (let i = 0; i <= shaftSteps; i++) {
        const u = i / shaftSteps;
        const omt = 1 - u;
        const x = omt * omt * ax1 + 2 * omt * u * mx + u * u * ax2;
        const y = omt * omt * ay1 + 2 * omt * u * my + u * u * ay2;
        const pressure = u < 0.18 ? 0.72 - u * 0.8 : clamp(0.58 - (u - 0.18) * 0.58, 0.08, 0.62);
        const speed = u < 0.15 ? 0.55 : u < 0.85 ? 1.15 : 0.85;
        shaft.push({ x, y, pressure, speed });
      }
      strokes.push({ points: this._assignSpeedTimes(shaft), duration: 0.21 });

      // 矢じり（V字）
      const ang = Math.atan2(ay2 - my, ax2 - mx);
      const barbLen = 14;
      const b1x = ax2 - Math.cos(ang - 0.54) * barbLen;
      const b1y = ay2 - Math.sin(ang - 0.54) * barbLen;
      const b2x = ax2 - Math.cos(ang + 0.54) * barbLen;
      const b2y = ay2 - Math.sin(ang + 0.54) * barbLen;
      const head = [
        { x: b1x, y: b1y, pressure: 0.56, speed: 0.8 },
        { x: (b1x + ax2) * 0.5, y: (b1y + ay2) * 0.5, pressure: 0.48, speed: 1.1 },
        { x: ax2, y: ay2, pressure: 0.64, speed: 0.55 },
        { x: (ax2 + b2x) * 0.5, y: (ay2 + b2y) * 0.5, pressure: 0.36, speed: 1.05 },
        { x: b2x, y: b2y, pressure: 0.06, speed: 0.8 },
      ];
      strokes.push({ points: this._assignSpeedTimes(head), duration: 0.18 });
    }

    this.strokeQueue = strokes;
  }

  // 各点の相対速度 speed から非線形な正規化時刻 t（0〜1）を割り振る（加速・減速の表現）
  _assignSpeedTimes(pts) {
    if (pts.length <= 1) return pts.map((p) => ({ ...p, t: 0 }));
    const acc = [0];
    let total = 0;
    for (let i = 1; i < pts.length; i++) {
      const dist = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
      const sp = Math.max(0.2, ((pts[i].speed || 1) + (pts[i - 1].speed || 1)) * 0.5);
      // 距離がほぼゼロの起筆も少しだけ時間を確保して「とん」と置く
      const dt = Math.max(0.35, dist) / sp;
      total += dt;
      acc.push(total);
    }
    return pts.map((p, i) => ({
      x: p.x,
      y: p.y,
      pressure: clamp(p.pressure, 0.04, 1),
      t: total > 0 ? acc[i] / total : i / (pts.length - 1),
    }));
  }

  // 先生のさっと書いた「〇」：書き始め強め(0.8)→途中軽め(0.45〜0.6)→書き始めを少し越えて重なり、すっと抜く（はらい）
  _makeCirclePoints(cx, cy, r, steps) {
    const pts = [];
    // 少しだけ傾けた、わずかにゆがんだ楕円
    const tilt = -0.16 + (Math.random() - 0.5) * 0.30;
    const rx = r * (0.94 + Math.random() * 0.17);
    const ry = r * (0.86 + Math.random() * 0.15);
    const phase1 = Math.random() * Math.PI * 2;
    const phase2 = Math.random() * Math.PI * 2;
    const startA = -Math.PI * (0.34 + Math.random() * 0.14);
    // 完全に閉じずに書き始めを少し越えて重なって抜ける（2.16〜2.30周）
    const totalAngle = Math.PI * (2.16 + Math.random() * 0.14);
    const exitDrift = (Math.random() < 0.65 ? 1 : -0.7) * (0.10 + Math.random() * 0.06);
    const cosT = Math.cos(tilt);
    const sinT = Math.sin(tilt);

    for (let i = 0; i <= steps; i++) {
      const s = i / steps;
      const a = startA - s * totalAngle;
      // 手書きらしいわずかなゆがみ
      const wobble =
        1 +
        Math.sin(a * 2 + phase1) * 0.048 +
        Math.cos(a * 3 + phase2) * 0.026;
      // 終わりにかけて書き始めと少しずれて重なりながら外へ抜ける
      const entryPull = s < 0.12 ? -0.045 * (1 - s / 0.12) : 0;
      const exitFlare = s > 0.78 ? exitDrift * Math.pow((s - 0.78) / 0.22, 1.45) : 0;
      const radScale = wobble + entryPull + exitFlare;

      const lx = Math.cos(a) * rx * radScale;
      const ly = Math.sin(a) * ry * radScale;

      // 筆圧：書き始め強め(0.86)→途中は軽め(0.42〜0.58)→終わりは曲線にそってすっと細く抜く
      let pressure;
      if (s < 0.11) {
        const u = s / 0.11;
        pressure = 0.88 - u * 0.20; // 0.88 -> 0.68（起筆の強さ）
      } else if (s < 0.76) {
        const u = (s - 0.11) / 0.65;
        // 下のカーブでほどよく乗り、右上がりで軽くなる抑揚
        pressure = 0.52 - 0.10 * Math.cos(u * Math.PI * 1.5) + 0.05 * Math.sin(u * Math.PI * 2.2);
        pressure = clamp(pressure, 0.42, 0.60);
      } else {
        const u = (s - 0.76) / 0.24;
        pressure = 0.46 * Math.pow(1 - u, 1.85) + 0.04;
      }

      // 速さ：書き始めはゆっくり置き、途中は勢いよく加速、抜きは曲線を描きながら自然に抜ける（直線のトゲにならない速度に）
      let speed;
      if (s < 0.10) {
        speed = 0.42 + (s / 0.10) * 0.48;
      } else if (s < 0.80) {
        const u = (s - 0.10) / 0.70;
        speed = 1.05 + 0.36 * Math.sin(u * Math.PI) - 0.12 * Math.cos(u * Math.PI * 2);
      } else {
        const u = (s - 0.80) / 0.20;
        // 抜きの前半は勢いよく、離す直前だけわずかに抑えて曲線のまま繊細に払い抜ける
        speed = 1.38 - u * 0.56;
      }

      pts.push({
        x: cx + lx * cosT - ly * sinT,
        y: cy + lx * sinT + ly * cosT,
        pressure,
        speed,
      });
    }
    return this._assignSpeedTimes(pts);
  }

  // 花丸の渦巻き：中心から強めに入って軽やかに回り、外へ勢いよく抜ける
  _makeSpiralPoints(cx, cy, maxRad, steps) {
    const pts = [];
    const tilt = -0.15 + (Math.random() - 0.5) * 0.22;
    const cosT = Math.cos(tilt);
    const sinT = Math.sin(tilt);
    const ex = 1.06 + (Math.random() - 0.5) * 0.08;
    const ey = 0.93 + (Math.random() - 0.5) * 0.08;
    const startA = -0.55 + (Math.random() - 0.5) * 0.4;
    const turns = 2.3 + Math.random() * 0.25;

    for (let i = 0; i <= steps; i++) {
      const s = i / steps;
      const a = startA - s * Math.PI * 2 * turns;
      const flare = s > 0.84 ? Math.pow((s - 0.84) / 0.16, 1.6) * maxRad * 0.18 : 0;
      const rad = 4.5 + Math.pow(s, 0.95) * maxRad + flare;
      const wobble = 1 + Math.sin(a * 2 + 0.7) * 0.04;
      const lx = Math.cos(a) * rad * ex * wobble;
      const ly = Math.sin(a) * rad * ey * wobble;

      let pressure;
      if (s < 0.09) {
        pressure = 0.82 - (s / 0.09) * 0.18;
      } else if (s < 0.78) {
        const u = (s - 0.09) / 0.69;
        pressure = 0.49 + 0.09 * Math.sin(a + 0.5) - u * 0.04;
      } else {
        const u = (s - 0.78) / 0.22;
        pressure = 0.44 * Math.pow(1 - u, 1.8) + 0.04;
      }

      // 中心は少しゆっくり、外に広がるほど勢いよく回り、離す直前だけ曲線のまま抜ける
      const speed =
        s < 0.10
          ? 0.48 + (s / 0.10) * 0.35
          : s < 0.85
            ? 0.90 + Math.pow(s, 1.1) * 0.75
            : 1.50 - ((s - 0.85) / 0.15) * 0.65;

      pts.push({
        x: cx + lx * cosT - ly * sinT,
        y: cy + lx * sinT + ly * cosT,
        pressure,
        speed,
      });
    }
    return this._assignSpeedTimes(pts);
  }

  // 花丸の花びら：一筆でぽんぽんと勢いよく描く手書きの5〜6弁（最後は少し越えてすっと抜く）
  _makePetalPoints(cx, cy, r, steps) {
    const pts = [];
    const petalCount = Math.random() < 0.45 ? 5 : 6;
    const tilt = -0.14 + (Math.random() - 0.5) * 0.22;
    const cosT = Math.cos(tilt);
    const sinT = Math.sin(tilt);
    const startA = -Math.PI * (0.42 + (Math.random() - 0.5) * 0.16);
    // 1周＋少し重なって抜ける
    const totalAngle = Math.PI * (2.06 + Math.random() * 0.08);

    // 各花びらごとの自然な大きさ・幅のゆらぎ
    const amps = [];
    const weights = [];
    let wSum = 0;
    for (let k = 0; k < petalCount; k++) {
      amps.push(0.92 + Math.random() * 0.18);
      const w = 0.92 + Math.random() * 0.16;
      weights.push(w);
      wSum += w;
    }
    const cumA = [0];
    let acc = 0;
    for (let k = 0; k < petalCount; k++) {
      acc += (weights[k] / wSum) * totalAngle;
      cumA.push(acc);
    }

    const perPetal = Math.max(16, Math.round(steps / petalCount));
    for (let k = 0; k < petalCount; k++) {
      const a0 = startA - cumA[k];
      const a1 = startA - cumA[k + 1];
      const span = a1 - a0; // 負の値（反時計回り）
      const amp = amps[k];
      const rIn = r * (0.64 + (Math.random() - 0.5) * 0.05);
      const rOut = r * (1.16 * amp);

      const jStart = k === 0 ? 0 : 1;
      for (let j = jStart; j <= perPetal; j++) {
        const u = j / perPetal; // 1枚の花びら内の進行 0..1
        const s = (k + u) / petalCount; // 全体の進行 0..1
        const lobe = Math.sin(u * Math.PI);
        // ふっくら丸い花弁（外周で少し横にも膨らむ）
        const aBulge = Math.sin(u * Math.PI * 2) * 0.055 * span;
        const a = a0 + span * u - aBulge;
        const tailFlare = s > 0.88 ? Math.pow((s - 0.88) / 0.12, 1.5) * r * 0.18 : 0;
        const rad = rIn + (rOut - rIn) * Math.pow(lobe, 0.72) + tailFlare;

        const lx = Math.cos(a) * rad * 1.03;
        const ly = Math.sin(a) * rad * 0.96;

        // 筆圧：書き始め強め(0.84)→花弁の谷は軽く(0.40)・山はほどよく(0.58)→最後は曲線のまま細く抜く
        let pressure;
        if (s < 0.06) {
          pressure = 0.84 - (s / 0.06) * 0.24;
        } else if (s > 0.84) {
          const eu = (s - 0.84) / 0.16;
          pressure = (0.46 + 0.10 * lobe) * Math.pow(1 - eu, 1.85) + 0.04;
        } else {
          pressure = 0.40 + 0.20 * Math.pow(lobe, 0.8);
        }

        // 速さ：谷でわずかに溜め、花弁の丸みで勢いよく加速、最後は曲線のまま自然に払い抜く
        let speed = 0.62 + 0.78 * lobe;
        if (s < 0.06) speed *= 0.65;
        if (s > 0.86) {
          const eu = (s - 0.86) / 0.14;
          speed = 1.32 - eu * 0.55;
        }

        pts.push({
          x: cx + lx * cosT - ly * sinT,
          y: cy + lx * sinT + ly * cosT,
          pressure,
          speed,
        });
      }
    }
    return this._assignSpeedTimes(pts);
  }

  // 正規化時刻 normT（0〜1）における位置・筆圧を補間取得
  _sampleStrokeAt(pts, normT) {
    if (normT <= 0) return pts[0];
    const last = pts[pts.length - 1];
    if (normT >= 1) return last;

    // 単調増加する t 列から該当区間を探す
    let lo = 0;
    let hi = pts.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (pts[mid].t <= normT) lo = mid;
      else hi = mid;
    }
    const p0 = pts[lo];
    const p1 = pts[hi];
    const span = p1.t - p0.t;
    const frac = span > 1e-6 ? clamp((normT - p0.t) / span, 0, 1) : 1;
    return {
      x: p0.x + (p1.x - p0.x) * frac,
      y: p0.y + (p1.y - p0.y) * frac,
      pressure: p0.pressure + (p1.pressure - p0.pressure) * frac,
    };
  }

  // reducedMotion 時の即時描画
  _finishInstantly() {
    while (this.strokeQueue.length > 0) {
      const st = this.strokeQueue.shift();
      const pts = st.points;
      if (pts.length < 2) continue;
      this.brush.beginStroke(pts[0].x, pts[0].y, { pressure: pts[0].pressure });
      const steps = Math.max(12, Math.ceil(st.duration / 0.012));
      const subDt = st.duration / steps;
      for (let s = 1; s <= steps; s++) {
        const cur = this._sampleStrokeAt(pts, s / steps);
        this.brush.moveStroke(cur.x, cur.y, { pressure: cur.pressure });
        this.brush.update(subDt);
      }
      this.brush.endStroke();
      for (let k = 0; k < 20 && this.brush.isCoasting; k++) {
        this.brush.update(0.014);
      }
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
        // 前の画のはらい余韻（coast）を最後まで描き切ってから次の画へ進む
        if (this.brush.isCoasting) {
          this.brush.update(dt);
          return true;
        }
        if (this.strokeGapTimer > 0) {
          this.strokeGapTimer = Math.max(0, this.strokeGapTimer - dt);
          this.brush.update(dt);
          return true;
        }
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
        const sample = this._sampleStrokeAt(pts, curT);
        this.brush.moveStroke(sample.x, sample.y, { pressure: sample.pressure });
        this.brush.update(subDt);
      }

      if (this.currentStrokeTime >= dur) {
        this.brush.endStroke();
        this.currentStroke = null;
        // 次の画までのごく短い筆を運ぶ間
        this.strokeGapTimer = 0.06;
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

    // 外枠の二重丸（手彫り印らしいごくわずかなゆらぎ）
    const traceStampRing = (radius, seedOff) => {
      tctx.beginPath();
      const segs = 72;
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const jitter =
          Math.sin(a * 3 + seedOff) * 0.45 +
          Math.cos(a * 7 + seedOff * 1.7) * 0.25;
        const rr = radius + jitter;
        const x = cx + Math.cos(a) * rr;
        const y = cy + Math.sin(a) * rr;
        if (i === 0) tctx.moveTo(x, y);
        else tctx.lineTo(x, y);
      }
      tctx.closePath();
      tctx.stroke();
    };
    const ringSeed = Math.random() * 6.28;
    tctx.lineWidth = 3.5;
    traceStampRing(R, ringSeed);

    tctx.lineWidth = 1.2;
    traceStampRing(R - 5.2, ringSeed + 1.4);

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
