// 筆のシミュレーションエンジン（毛の束・しずく形穂先・かすれ・にじみ・墨だまり・とめ・はね・はらい）

const PAPER_W = 484; // 半紙の内部論理幅（242:333 の 2倍）
const PAPER_H = 666; // 半紙の内部論理高さ

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function normalizeAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

// 決定的な擬似乱数（毛の配置を再現しやすくする）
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

export class BrushEngine {
  /**
   * @param {object} options
   * @param {number} [options.paperW=484]
   * @param {number} [options.paperH=666]
   * @param {number[]} [options.color=[18, 16, 15]] RGB（墨は [18,16,15]、朱墨は [210,58,31]）
   * @param {boolean} [options.isSensei=false] 先生の添削用か
   * @param {number} [options.seed=505]
   */
  constructor(options = {}) {
    this.paperW = options.paperW || PAPER_W;
    this.paperH = options.paperH || PAPER_H;
    this.color = options.color || [18, 16, 15];
    this.isSensei = !!options.isSensei;
    this.seed = options.seed || 505;

    // 高解像度キャンバス（dpr上限2、1x画面でも毛先が荒れないよう最低1.5倍）
    const dpr = Math.min(2, Math.max(window.devicePixelRatio || 1, 1.5));
    this.bufferScale = dpr;

    this.inkCanvas = document.createElement('canvas');
    this.inkCanvas.width = Math.round(this.paperW * dpr);
    this.inkCanvas.height = Math.round(this.paperH * dpr);
    this.inkCtx = this.inkCanvas.getContext('2d');
    this.inkCtx.scale(dpr, dpr);

    // にじみ専用低解像度キャンバス（縮小→拡大で Safari 対応のにじみ輪を作る）
    this.bleedScale = 1 / 3.4;
    this.bleedCanvas = document.createElement('canvas');
    this.bleedCanvas.width = Math.max(64, Math.round(this.paperW * this.bleedScale));
    this.bleedCanvas.height = Math.max(64, Math.round(this.paperH * this.bleedScale));
    this.bleedCtx = this.bleedCanvas.getContext('2d');
    this.bleedCtx.scale(this.bleedScale, this.bleedScale);

    // 筆の種類（large: 大筆 / small: 小筆）
    this.mode = 'large';
    this.ink = 0.88; // 筆に含んだ墨量（0〜1）
    this.darkness = this.isSensei ? 0.96 : 0.76; // 墨の濃さ（すると 1.0 に近づく）

    // 筆の物理状態
    this.isDown = false;
    this.isCoasting = false; // はらい・はね・とめの余韻中
    this.coastKind = 'none'; // 'harai' | 'hane' | 'tome'
    this.coastElapsed = 0;
    this.coastDuration = 0;
    this.coastVx = 0;
    this.coastVy = 0;
    this.coastStartPressure = 0;

    this.targetX = 0;
    this.targetY = 0;
    this.lastMoveX = 0;
    this.lastMoveY = 0;
    this.lastMoveTime = 0;
    this.pointerSpeed = 0;
    this.bx = 0;
    this.by = 0;
    this.dirAngle = 0.72; // 穂先の進行向き（入筆は右下45度気味）
    this.pressure = 0;
    this.targetPressure = 0;
    this.pointerPressure = null;
    this.isPen = false;

    this.strokeAge = 0; // 入筆からの経過秒数
    this.strokeDist = 0; // 現在の画の長さ
    this.speed = 0; // 紙座標 px/s
    this.vx = 0;
    this.vy = 0;
    this.velocityHistory = []; // 直近の速度履歴（はね・はらい判定用）

    // 墨だまり（滞留）管理
    this.dwellTime = 0;
    this.poolTimer = 0;
    this.currentPool = null;
    this.poolSeed = 1;

    // 添削・分析用のメトリクス
    this.analytics = this._createEmptyAnalytics();

    // 毛の束（bristles）を構築
    this.bristles = [];
    this._rebuildBristles();

    // 効果音用の直近かすれ値
    this.lastDryness = 0;
  }

  _createEmptyAnalytics() {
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
      pools: [], // { x, y, radius }
      overflowPoints: [], // 紙のはし近く・外へはみ出した箇所
      haraiCount: 0,
      tomeCount: 0,
    };
  }

  // 大筆・小筆に応じた毛束を生成（80〜140本）
  _rebuildBristles() {
    const rng = mulberry32(this.seed + (this.mode === 'large' ? 11 : 73));
    const count = this.mode === 'large' ? 116 : 84;
    const bristles = [];

    // 穂先内の毛束の「割れ筋（クラスタ）」を18個ほど作って自然な飛白（かすれ）を出す
    const clumpCount = this.mode === 'large' ? 20 : 14;
    const clumpBiases = [];
    const clumpPhases = [];
    const clumpFreqs = [];
    for (let c = 0; c < clumpCount; c++) {
      clumpBiases.push((rng() - 0.5) * 0.42);
      clumpPhases.push(rng() * Math.PI * 2);
      clumpFreqs.push(0.028 + rng() * 0.045);
    }

    for (let i = 0; i < count; i++) {
      // しずく形の中に偏りなく＋中心ほど密に配置
      // u: -1.35（穂先の細い先端）〜 +0.52（筆の腹の前縁）
      const t = (i + rng() * 0.85) / count;
      // 腹から尾までバランスよく
      const uRaw = rng();
      let u;
      if (uRaw < 0.34) {
        // 前腹（楕円状、丸みのある起筆・とめを作る）
        u = Math.pow(rng(), 0.72) * 0.52;
      } else {
        // 後ろのしずくの尾（進行方向の反対側に細く伸びる）
        u = -Math.pow(rng(), 0.92) * 1.35;
      }

      // u に応じたしずく形の最大半幅
      let halfW;
      if (u >= 0) {
        halfW = Math.sqrt(Math.max(0.01, 1 - (u / 0.52) ** 2));
      } else {
        const tailT = -u / 1.35;
        halfW = Math.pow(1 - tailT, 1.32) * (1 + 0.1 * Math.sin(tailT * Math.PI));
      }

      // 横位置 v：片側（v < 0）は少し締めてシャープに、反対側（v > 0）は柔らかく広げる
      const sym = (t * 2 - 1) * 0.88 + (rng() * 2 - 1) * 0.16;
      const clampedSym = clamp(sym, -1, 1);
      const sideScale = clampedSym < 0 ? 0.86 : 1.08;
      const radialBias = Math.pow(Math.abs(clampedSym), 0.82) * Math.sign(clampedSym);
      const v = radialBias * halfW * sideScale;

      // 中心からの距離（外側の毛ほど乾きやすく、かすれやすい）
      const edgeDist = clamp(Math.abs(clampedSym) * 0.85 + Math.max(0, -u / 1.35) * 0.35, 0, 1);

      // 横方向 v に基づいてクラスタに所属させる（隣り合う毛が一緒に割れて白い筋になる）
      const clumpIdx = clamp(
        Math.floor(((clampedSym + 1) * 0.5) * clumpCount),
        0,
        clumpCount - 1
      );

      // 毛の太さ（仕様: 0.6〜1.8px 相当）
      const widthTier = rng();
      const baseWidth = this.mode === 'large'
        ? 0.72 + widthTier * 1.08
        : 0.58 + widthTier * 0.76;

      // 外側の毛ほど少し柔らかく遅れて動く
      const lag = 0.85 + edgeDist * 0.25 + (rng() - 0.5) * 0.12;

      bristles.push({
        u,
        v,
        edgeDist,
        baseWidth,
        widthBucket: widthTier < 0.34 ? 0 : widthTier < 0.72 ? 1 : 2,
        clumpBias: clumpBiases[clumpIdx] + (rng() - 0.5) * 0.12,
        clumpPhase: clumpPhases[clumpIdx] + (rng() - 0.5) * 0.6,
        clumpFreq: clumpFreqs[clumpIdx],
        ink: this.ink,
        inkCapacity: 0.82 + (1 - edgeDist) * 0.3 + (rng() - 0.5) * 0.14,
        lag,
        px: 0,
        py: 0,
        hasPrev: false,
      });
    }

    this.bristles = bristles;
  }

  setMode(mode) {
    if (mode !== 'large' && mode !== 'small') return;
    if (this.mode === mode) return;
    this.mode = mode;
    this._rebuildBristles();
  }

  // 硯の海で墨を含ませる
  dipInk() {
    this.ink = 1.0;
    for (let i = 0; i < this.bristles.length; i++) {
      this.bristles[i].ink = clamp(0.9 + Math.random() * 0.15, 0, 1);
    }
  }

  // 硯の陸で墨をすって濃さを上げる（0.5〜1.0）
  grindInk(amount) {
    this.darkness = clamp(this.darkness + amount, 0.5, 1.0);
    return this.darkness;
  }

  clear() {
    this.inkCtx.clearRect(0, 0, this.paperW, this.paperH);
    this.bleedCtx.clearRect(0, 0, this.paperW, this.paperH);
    this.isDown = false;
    this.isCoasting = false;
    this.coastKind = 'none';
    this.dwellTime = 0;
    this.currentPool = null;
    this.analytics = this._createEmptyAnalytics();
    for (let i = 0; i < this.bristles.length; i++) {
      this.bristles[i].hasPrev = false;
    }
  }

  // 筆の最大・最小半径（半紙の幅に対する比率：大筆 max幅≒7%, min≒0.6%）
  _getRadiusBounds() {
    if (this.isSensei) {
      // 先生の朱筆（少し細めでキレがある）
      return {
        minR: this.paperW * 0.0028,
        maxR: this.paperW * 0.022,
      };
    }
    if (this.mode === 'small') {
      // 小筆（名前用）
      return {
        minR: this.paperW * 0.0019,
        maxR: this.paperW * 0.0135,
      };
    }
    // 大筆：最大直径 ≒ 半紙幅の 7.0%（半径 3.5%）、最小直径 ≒ 0.6%（半径 0.3%）
    return {
      minR: this.paperW * 0.003,
      maxR: this.paperW * 0.036,
    };
  }

  // 書き始め（入筆）
  beginStroke(x, y, opts = {}) {
    // もし余韻中なら止める
    this.isCoasting = false;
    this.coastKind = 'none';

    this.isDown = true;
    this.targetX = x;
    this.targetY = y;
    this.lastMoveX = x;
    this.lastMoveY = y;
    this.lastMoveTime = performance.now();
    this.pointerSpeed = 0;
    this.bx = x;
    this.by = y;

    // 楷書の入筆角（筆先が左上を向き、腹が右下へ入る角度）
    this.dirAngle = opts.initialAngle !== undefined ? opts.initialAngle : 0.74;

    this.isPen = opts.pointerType === 'pen';
    this.pointerPressure =
      this.isPen && typeof opts.pressure === 'number' && opts.pressure > 0
        ? clamp(opts.pressure, 0.05, 1)
        : null;

    // 入筆時は少し軽めから入り、最初の 80ms で「とん」と押し込む
    this.pressure = this.pointerPressure !== null ? this.pointerPressure * 0.7 : 0.28;
    this.targetPressure = this.pointerPressure !== null ? this.pointerPressure : 0.82;

    this.strokeAge = 0;
    this.strokeDist = 0;
    this.speed = 0;
    this.vx = 0;
    this.vy = 0;
    this.velocityHistory = [];
    this.dwellTime = 0;
    this.poolTimer = 0;
    this.currentPool = null;
    this.poolSeed = (this.poolSeed * 1664525 + 1013904223) >>> 0;

    // 統計記録
    const now = performance.now();
    this.analytics.strokeCount += 1;
    if (this.analytics.firstStrokeTime === null) {
      this.analytics.firstStrokeTime = now;
    }
    this.analytics.lastStrokeTime = now;

    // 各毛の墨量を筆全体の墨量とわずかに同期（毛ごとの乾きムラを維持）
    for (let i = 0; i < this.bristles.length; i++) {
      const b = this.bristles[i];
      b.ink = clamp(this.ink * b.inkCapacity + b.clumpBias * 0.25, 0, 1);
      b.hasPrev = false;
    }

    // 入筆の瞬間：「とん」と穂先を置いた最初の跡を刻む
    const { minR, maxR } = this._getRadiusBounds();
    const r0 = minR + (maxR - minR) * Math.pow(this.pressure, 0.85);
    this._syncBristlePositions(this.bx, this.by, r0, this.dirAngle, 1.0, false);

    // ほんのわずかに穂先を押し込んだ初動を描く（起筆「とん」の角と丸み）
    const nx = this.bx + Math.cos(this.dirAngle) * 2.2;
    const ny = this.by + Math.sin(this.dirAngle) * 2.2;
    const r1 = minR + (maxR - minR) * Math.pow(Math.min(1, this.pressure + 0.24), 0.85);
    this._renderStep(nx, ny, r1, this.dirAngle, 1.0, 16, 0.016);
  }

  // ポインタ移動
  moveStroke(x, y, opts = {}) {
    if (!this.isDown) return;
    const now = performance.now();
    const dtMove = Math.max(0.004, Math.min(0.12, (now - this.lastMoveTime) / 1000));
    const moveDist = Math.hypot(x - this.lastMoveX, y - this.lastMoveY);
    if (moveDist > 0.2) {
      const rawSpeed = moveDist / dtMove;
      this.pointerSpeed = this.pointerSpeed * 0.62 + rawSpeed * 0.38;
      this.lastMoveX = x;
      this.lastMoveY = y;
      this.lastMoveTime = now;
    }
    this.targetX = x;
    this.targetY = y;
    if (opts.pointerType === 'pen' && typeof opts.pressure === 'number' && opts.pressure > 0) {
      this.isPen = true;
      this.pointerPressure = clamp(opts.pressure, 0.04, 1);
    } else if (typeof opts.pressure === 'number' && this.isSensei) {
      // 先生の自動描画では筆圧を直接指定可能
      this.pointerPressure = clamp(opts.pressure, 0.04, 1);
    }
  }

  // 筆を離す（とめ・はね・はらいを速度と向き変化から判定）
  endStroke() {
    if (!this.isDown) return;
    this.isDown = false;
    this.analytics.lastStrokeTime = performance.now();

    // 直近 ~55ms の平均速度を算出
    const now = performance.now();
    const recent = this.velocityHistory.filter((h) => now - h.t <= 65);
    let avgVx = this.vx;
    let avgVy = this.vy;
    if (recent.length > 0) {
      avgVx = 0;
      avgVy = 0;
      for (const h of recent) {
        avgVx += h.vx;
        avgVy += h.vy;
      }
      avgVx /= recent.length;
      avgVy /= recent.length;
    }
    const exitSpeed = Math.hypot(avgVx, avgVy);

    // はね検出：直前 130ms 以内に急な方向転換があったか
    let sharpTurn = false;
    const older = this.velocityHistory.filter((h) => now - h.t > 55 && now - h.t <= 150);
    if (older.length > 0 && exitSpeed > 85) {
      let oldVx = 0;
      let oldVy = 0;
      for (const h of older) {
        oldVx += h.vx;
        oldVy += h.vy;
      }
      if (Math.hypot(oldVx, oldVy) > 45) {
        const aOld = Math.atan2(oldVy, oldVx);
        const aNew = Math.atan2(avgVy, avgVx);
        const diff = Math.abs(normalizeAngle(aNew - aOld));
        if (diff > 0.78) {
          sharpTurn = true;
        }
      }
    }

    // 速度しきい値（半紙幅 484px 基準）
    const haraiThreshold = this.mode === 'small' ? 110 : 128;

    if (sharpTurn && exitSpeed >= 82) {
      // はね：短く鋭く抜ける
      this.isCoasting = true;
      this.coastKind = 'hane';
      this.coastElapsed = 0;
      this.coastDuration = clamp(0.075 + (exitSpeed / 850) * 0.04, 0.075, 0.115);
      this.coastVx = avgVx * 0.88;
      this.coastVy = avgVy * 0.88;
      this.coastStartPressure = Math.max(0.32, this.pressure);
      this.analytics.haraiCount += 1;
    } else if (exitSpeed >= haraiThreshold) {
      // はらい：離したあとも 80〜160ms 進みながら細くかすれて抜ける
      this.isCoasting = true;
      this.coastKind = 'harai';
      this.coastElapsed = 0;
      this.coastDuration = clamp(0.105 + ((exitSpeed - haraiThreshold) / 650) * 0.055, 0.105, 0.16);
      this.coastVx = avgVx * 0.9;
      this.coastVy = avgVy * 0.9;
      this.coastStartPressure = Math.max(0.28, this.pressure);
      this.analytics.haraiCount += 1;
    } else {
      // とめ：その場で筆先の丸みを残して静かに終わる
      this.isCoasting = true;
      this.coastKind = 'tome';
      this.coastElapsed = 0;
      this.coastDuration = 0.045;
      this.coastVx = avgVx * 0.08;
      this.coastVy = avgVy * 0.08;
      this.coastStartPressure = Math.min(1.0, this.pressure * 1.06);
      this.analytics.tomeCount += 1;
    }
  }

  // 毎フレームの物理更新と描画（dt: 秒）
  update(dt) {
    const safeDt = clamp(dt, 0.001, 0.05);

    if (this.isDown) {
      this._updateActiveStroke(safeDt);
      return true;
    }
    if (this.isCoasting) {
      this._updateCoasting(safeDt);
      return true;
    }
    return false;
  }

  _updateActiveStroke(dt) {
    this.strokeAge += dt;

    // ばね追従（仕様: brush += (pointer - brush) * 0.45 程度、60fps換算）
    const follow = 1 - Math.pow(1 - 0.45, dt * 60);
    const nextX = this.bx + (this.targetX - this.bx) * follow;
    const nextY = this.by + (this.targetY - this.by) * follow;

    const dx = nextX - this.bx;
    const dy = nextY - this.by;
    const dist = Math.hypot(dx, dy);

    const instVx = dx / dt;
    const instVy = dy / dt;
    const smoothV = 1 - Math.pow(1 - 0.26, dt * 60);
    this.vx += (instVx - this.vx) * smoothV;
    this.vy += (instVy - this.vy) * smoothV;

    // ポインタ入力の間隔による速度の波打ち（ぷくぷく）を防ぐためポインタ速度と滑らかに融合
    const now = performance.now();
    if (now - this.lastMoveTime > 42) {
      this.pointerSpeed *= Math.exp(-10 * dt);
    }
    const springSpeed = Math.hypot(this.vx, this.vy);
    this.speed = this.pointerSpeed > 15 ? springSpeed * 0.45 + this.pointerSpeed * 0.55 : springSpeed;

    this.velocityHistory.push({ t: now, vx: this.vx, vy: this.vy });
    if (this.velocityHistory.length > 24) {
      this.velocityHistory.shift();
    }

    // 筆圧推定
    if (this.pointerPressure !== null) {
      // ペンまたは先生制御の筆圧
      this.targetPressure = this.pointerPressure;
    } else {
      // マウス・指：速いほど軽く、遅いほど押し込む
      const speedNorm = clamp(this.speed / 620, 0, 1);
      const speedTarget = 0.90 - speedNorm * 0.62; // 遅い:0.90, 速い:0.28

      if (this.strokeAge < 0.08) {
        // 最初の 80ms（入筆）：「とん」とぐっと押し込む
        const entryT = this.strokeAge / 0.08;
        const easeOut = 1 - (1 - entryT) * (1 - entryT);
        this.targetPressure = 0.32 + easeOut * 0.56;
      } else if (this.speed < 24) {
        // 止めている間は時間とともにじわっと押し込む
        this.targetPressure = Math.min(1.0, Math.max(this.pressure, speedTarget) + dt * 0.32);
      } else {
        this.targetPressure = speedTarget;
      }
    }

    // 急に変わらないよう平滑化（入筆80msは素早く追従）
    const pSmooth = this.strokeAge < 0.08
      ? 1 - Math.pow(1 - 0.42, dt * 60)
      : 1 - Math.pow(1 - 0.16, dt * 60);
    this.pressure += (this.targetPressure - this.pressure) * pSmooth;
    this.pressure = clamp(this.pressure, 0.04, 1.0);

    // 穂先の向き：進行方向にゆっくり追従（急に回らず、はね・折れでねじれる）
    if (dist > 0.45) {
      const moveAngle = Math.atan2(dy, dx);
      const diff = normalizeAngle(moveAngle - this.dirAngle);
      // 距離と速度に応じてゆっくり回転
      const turnRate = clamp(dist * 0.032, 0.03, 0.24);
      this.dirAngle = normalizeAngle(this.dirAngle + diff * turnRate);
    }

    // はみ出し判定（半紙のふちギリギリ・外側）
    const edgeMargin = 14;
    if (
      nextX < edgeMargin ||
      nextX > this.paperW - edgeMargin ||
      nextY < edgeMargin ||
      nextY > this.paperH - edgeMargin
    ) {
      if (
        this.analytics.overflowPoints.length < 40 &&
        (this.analytics.overflowPoints.length === 0 ||
          Math.hypot(
            nextX - this.analytics.overflowPoints[this.analytics.overflowPoints.length - 1].x,
            nextY - this.analytics.overflowPoints[this.analytics.overflowPoints.length - 1].y
          ) > 28)
      ) {
        this.analytics.overflowPoints.push({
          x: clamp(nextX, 12, this.paperW - 12),
          y: clamp(nextY, 12, this.paperH - 12),
        });
      }
    }

    // 1〜2px 刻みで補間しながら毛束を描画
    const { minR, maxR } = this._getRadiusBounds();
    const startX = this.bx;
    const startY = this.by;
    const stepLen = 1.45;
    const steps = Math.max(1, Math.ceil(dist / stepLen));
    const subDt = dt / steps;

    const subDist = dist / steps;
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const sx = startX + dx * t;
      const sy = startY + dy * t;
      const r = minR + (maxR - minR) * Math.pow(this.pressure, 0.85);
      this.strokeDist += subDist;
      this._renderStep(sx, sy, r, this.dirAngle, 1.0, this.speed, subDt);
    }

    this.bx = nextX;
    this.by = nextY;
    this.analytics.totalDistance += dist;

    if (dist > 0.3) {
      this.analytics.speedSum += this.speed;
      this.analytics.speedSamples += 1;
      if (this.speed > this.analytics.maxSpeed) {
        this.analytics.maxSpeed = this.speed;
      }
    }

    // 墨の消費（距離 × 筆圧に比例：大字2〜3字でかなりかすれてくる調整）
    if (!this.isSensei && dist > 0.05) {
      const modeFactor = this.mode === 'small' ? 0.32 : 1.0;
      const drain = dist * (0.000085 + this.pressure * 0.000165) * modeFactor;
      this.ink = Math.max(0.05, this.ink - drain);
    }

    // 墨だまり：筆を止めたまま押していると和紙の繊維に沿ってぎざぎざににじみ広がる
    if (!this.isSensei && this.speed < 22 && this.ink > 0.14) {
      this.dwellTime += dt;
      if (this.dwellTime > 0.11) {
        this.poolTimer += dt;
        if (this.poolTimer >= 0.038) {
          this.poolTimer = 0;
          this._depositInkPool(this.bx, this.by);
        }
      }
    } else {
      this.dwellTime = Math.max(0, this.dwellTime - dt * 3);
      if (this.dwellTime <= 0.02) {
        this.currentPool = null;
      }
    }
  }

  // 筆を離したあとの余韻（とめ・はね・はらい：低FPSでも段差が出ないよう細かくサブステップ）
  _updateCoasting(dt) {
    const subFrames = Math.max(1, Math.ceil(dt / 0.008));
    const frameDt = dt / subFrames;
    for (let f = 0; f < subFrames; f++) {
      if (!this.isCoasting) break;
      this._stepCoast(frameDt);
    }
  }

  _stepCoast(dt) {
    this.coastElapsed += dt;
    const progress = clamp(this.coastElapsed / this.coastDuration, 0, 1);
    const { minR, maxR } = this._getRadiusBounds();

    if (this.coastKind === 'tome') {
      // とめ：その場でわずかに押し戻して丸い筆先を残す
      const settleP = this.coastStartPressure * (1 - progress * 0.28);
      const r = minR + (maxR - minR) * Math.pow(settleP, 0.85);
      const nx = this.bx + this.coastVx * dt;
      const ny = this.by + this.coastVy * dt;
      this._renderStep(nx, ny, r, this.dirAngle, 1.0, 18, dt);
      this.bx = nx;
      this.by = ny;
    } else {
      // はらい・はね：段差（肩）を作らず滑らかに先細りし、終盤はかすれて抜ける
      const drag = this.coastKind === 'hane' ? 5.2 : 3.2;
      const decay = Math.exp(-drag * dt);
      this.coastVx *= decay;
      this.coastVy *= decay;

      const dx = this.coastVx * dt;
      const dy = this.coastVy * dt;
      const dist = Math.hypot(dx, dy);
      const curSpeed = Math.hypot(this.coastVx, this.coastVy);

      // なめらかなS字気味の抜き曲線（始端で急落しない）
      const easeOut = 1 - Math.pow(progress, 1.35);
      const curP = this.coastStartPressure * easeOut;
      this.pressure = curP;

      // ピンチも progress=0 で傾き0 から始め、終盤にかけて穂先を針のようにすぼめる
      const pinch = Math.max(0.08, 1 - 0.92 * progress * progress);

      if (dist > 0.15) {
        const moveAngle = Math.atan2(dy, dx);
        const diff = normalizeAngle(moveAngle - this.dirAngle);
        this.dirAngle = normalizeAngle(this.dirAngle + diff * 0.24);
      }

      const steps = Math.max(1, Math.ceil(dist / 1.15));
      const subDt = dt / steps;
      const startX = this.bx;
      const startY = this.by;

      // 抜けの終盤はかすれを強めて毛の先まで途切れさせる
      const extraDry = progress > 0.55 ? (progress - 0.55) * 1.25 : 0;

      const subDist = dist / steps;
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const sx = startX + dx * t;
        const sy = startY + dy * t;
        const r = minR * Math.max(0.22, 1 - progress * 0.78) + (maxR - minR) * Math.pow(curP, 0.88);
        this.strokeDist += subDist;
        this._renderStep(sx, sy, r, this.dirAngle, pinch, curSpeed + extraDry * 420, subDt, extraDry);
      }

      this.bx += dx;
      this.by += dy;
    }

    if (progress >= 1) {
      this.isCoasting = false;
      this.coastKind = 'none';
      this.pressure = 0;
      this.speed = 0;
    }
  }

  // 全毛の現在位置を初期化
  _syncBristlePositions(cx, cy, radius, angle, pinch, draw) {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    for (let i = 0; i < this.bristles.length; i++) {
      const b = this.bristles[i];
      const lu = b.u * radius * (0.7 + 0.3 * pinch);
      const lv = b.v * radius * pinch;
      b.px = cx + lu * cos - lv * sin;
      b.py = cy + lu * sin + lv * cos;
      b.hasPrev = true;
    }
  }

  // 1 補間ステップ分の毛束を描画（幅・濃さバケットでまとめて高速描画）
  _renderStep(cx, cy, radius, angle, pinch, speed, dt, extraDry = 0) {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);

    // 速度と墨量からかすれやすさを算出（仕様: 速さ × (1 - ink) でかすれ確率アップ）
    // ゆっくり押し込む「とめ」ではかすれにくく、速く払うほどかすれやすい
    const speedNorm = clamp(speed / 560, 0, 1.35);
    const slowGrip = clamp((speed - 35) / 140, 0.28, 1.0);
    const dryPressure = clamp(
      speedNorm * (0.95 - this.ink * 0.82) + (1 - this.ink) * 0.36 * slowGrip + extraDry,
      0,
      1.18
    );
    this.lastDryness = clamp(dryPressure, 0, 1);

    // 圧が高いとき・急カーブのときにわずかに穂先が広がる
    const splay = 1 + Math.max(0, this.pressure - 0.7) * 0.14;

    // 3段階の太さ × 4段階の濃さ（最大12パスで全116本を描画）
    const buckets = Array.from({ length: 12 }, () => []);
    const s = this.strokeDist;

    let drawnCount = 0;
    let skippedCount = 0;

    for (let i = 0; i < this.bristles.length; i++) {
      const b = this.bristles[i];

      // 局所座標 → 紙座標
      const lu = b.u * radius * (0.72 + 0.28 * pinch);
      const lv = b.v * radius * pinch * splay;
      const tx = cx + lu * cos - lv * sin;
      const ty = cy + lu * sin + lv * cos;

      // 外側の毛ほど少し遅れてたわむ
      let nx = tx;
      let ny = ty;
      if (b.hasPrev) {
        const follow = clamp(0.74 / b.lag, 0.48, 0.92);
        nx = b.px + (tx - b.px) * follow;
        ny = b.py + (ty - b.py) * follow;
      }

      // 各毛の墨量をわずかに消費・追従
      const targetBristleInk = clamp(this.ink * b.inkCapacity + b.clumpBias * 0.28, 0, 1);
      b.ink += (targetBristleInk - b.ink) * 0.12;

      // 飛白（かすれ）の判定：ストローク長 s に沿った連続波で「長い白い筋」を作る
      const fiberWave =
        0.5 +
        0.34 * Math.sin(s * b.clumpFreq + b.clumpPhase) +
        0.16 * Math.sin(s * b.clumpFreq * 2.7 + b.clumpPhase * 1.9);

      // 外側の毛・穂先の毛ほど早くかすれる（中心芯の毛は乾いても細い掠れ筋を残す）
      const coreKeep = (1 - b.edgeDist) * 0.22;
      const bristleWetness = b.ink * (1.06 - b.edgeDist * 0.3) + coreKeep + b.clumpBias * 0.24;
      const threshold = dryPressure * (0.44 + fiberWave * 0.56) + b.edgeDist * dryPressure * 0.28;

      const shouldDraw = this.isSensei
        ? bristleWetness > threshold * 0.42
        : bristleWetness > threshold;

      if (b.hasPrev) {
        if (shouldDraw) {
          // 墨の余力に応じて濃さバケット（0:薄かすれ 〜 3:漆黒）を決定
          const margin = clamp((bristleWetness - threshold) * 2.1, 0, 1);
          const alphaLevel = clamp(Math.floor(margin * 3.99), 0, 3);
          const bucketIdx = b.widthBucket * 4 + alphaLevel;
          buckets[bucketIdx].push(b.px, b.py, nx, ny);
          drawnCount += 1;
        } else {
          skippedCount += 1;
        }
      }

      b.px = nx;
      b.py = ny;
      b.hasPrev = true;
    }

    if (!this.isSensei) {
      this.analytics.bristleTotalSegments += drawnCount + skippedCount;
      this.analytics.bristleSkippedSegments += skippedCount;
    }

    // 墨の色（青み・茶色みのない純黒、朱墨はオレンジ寄りの朱）
    const [rCol, gCol, bCol] = this.color;
    const ctx = this.inkCtx;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const widthScale = this.isSensei
      ? 0.85
      : this.mode === 'small'
        ? 0.72
        : 1.0;
    const widths = [0.78 * widthScale, 1.24 * widthScale, 1.72 * widthScale];

    // 墨が少ないときは灰色っぽく・乾いた印象に、多いときは濃く黒く
    const wetDensity = this.isSensei
      ? 0.92
      : (0.42 + 0.58 * this.darkness) * (0.36 + 0.64 * Math.min(1, this.ink * 1.25));
    const alphas = [
      clamp(0.13 * wetDensity, 0.04, 0.24),
      clamp(0.28 * wetDensity, 0.09, 0.46),
      clamp(0.48 * wetDensity, 0.16, 0.68),
      clamp(0.72 * wetDensity, 0.25, 0.88),
    ];

    for (let w = 0; w < 3; w++) {
      ctx.lineWidth = widths[w];
      for (let a = 0; a < 4; a++) {
        const segs = buckets[w * 4 + a];
        if (segs.length === 0) continue;
        ctx.strokeStyle = `rgba(${rCol},${gCol},${bCol},${alphas[a].toFixed(3)})`;
        ctx.beginPath();
        for (let k = 0; k < segs.length; k += 4) {
          ctx.moveTo(segs[k], segs[k + 1]);
          ctx.lineTo(segs[k + 2], segs[k + 3]);
        }
        ctx.stroke();
      }
    }

    // にじみの輪（低解像度キャンバスへ薄く転写 → 拡大合成でふち外 1〜3px に淡いハロー）
    if (this.ink > 0.22 && drawnCount > 16) {
      const wetFactor = clamp((this.ink - 0.22) / 0.78, 0, 1);
      const speedFactor = clamp(1 - speedNorm * 0.55, 0.25, 1);
      const bleedAlpha = (this.isSensei ? 0.045 : 0.052) * wetFactor * speedFactor * this.darkness;
      if (bleedAlpha > 0.006) {
        const bCtx = this.bleedCtx;
        bCtx.fillStyle = `rgba(${rCol},${gCol},${bCol},${bleedAlpha.toFixed(4)})`;
        bCtx.beginPath();
        // 穂先よりほんの一回り大きい楕円を低解像度で打つ
        bCtx.ellipse(
          cx - Math.cos(angle) * radius * 0.2,
          cy - Math.sin(angle) * radius * 0.2,
          Math.max(1.2, radius * 1.14),
          Math.max(1.0, radius * 0.92 * pinch),
          angle,
          0,
          Math.PI * 2
        );
        bCtx.fill();
      }
    }
  }

  // 筆を止めたまま押したときの「墨だまり」（和紙の繊維に沿ってぎざぎざに広がる）
  _depositInkPool(cx, cy) {
    const { maxR } = this._getRadiusBounds();
    const inkFactor = clamp(this.ink, 0.12, 1.0);
    // 滞留時間とともにじわっと広がる（最大で穂先の約2倍）
    const growth = clamp((this.dwellTime - 0.11) / 1.4, 0, 1);
    const baseRadius = maxR * (0.62 + growth * 1.15 * inkFactor);

    const [rCol, gCol, bCol] = this.color;

    // 同じ墨だまり内で一貫したぎざぎざ形状を育てる
    const rng = mulberry32(this.poolSeed);
    const p1 = rng() * Math.PI * 2;
    const p2 = rng() * Math.PI * 2;
    const p3 = rng() * Math.PI * 2;
    const fiberAxis = (rng() - 0.5) * 0.6; // 和紙繊維の優勢方向

    const drawJaggedBlob = (ctx, radScale, alpha) => {
      const verts = 40;
      ctx.beginPath();
      for (let i = 0; i <= verts; i++) {
        const a = (i / verts) * Math.PI * 2;
        // 複数周波数の揺らぎ＋和紙繊維方向の細かなギザギザ
        const n1 = Math.sin(a * 3 + p1) * 0.12;
        const n2 = Math.sin(a * 7 + p2) * 0.08;
        const n3 = Math.sin(a * 13 + p3) * 0.055;
        const n4 = Math.sin(a * 23 + p1 * 1.7) * 0.04;
        const fiberSpike = Math.pow(Math.abs(Math.cos(a - fiberAxis)), 4) * 0.14;
        const r = baseRadius * radScale * (0.9 + n1 + n2 + n3 + n4 + fiberSpike);
        const px = cx + Math.cos(a) * r;
        const py = cy + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = `rgba(${rCol},${gCol},${bCol},${alpha.toFixed(4)})`;
      ctx.fill();
    };

    // 内側は濃く、外側は和紙繊維に沿って淡くしみ出す
    drawJaggedBlob(this.inkCtx, 0.72, 0.055 * inkFactor * this.darkness);
    drawJaggedBlob(this.inkCtx, 1.0, 0.028 * inkFactor * this.darkness);
    drawJaggedBlob(this.bleedCtx, 1.14, 0.065 * inkFactor * this.darkness);

    // 墨だまりで墨を消費
    this.ink = Math.max(0.05, this.ink - 0.012);

    // 添削用に大きな墨だまりを記録
    if (baseRadius > maxR * 0.95) {
      if (!this.currentPool) {
        this.currentPool = { x: cx, y: cy, radius: baseRadius };
        this.analytics.pools.push(this.currentPool);
      } else {
        this.currentPool.radius = Math.max(this.currentPool.radius, baseRadius);
      }
    }
  }

  // かすれの割合（0〜1）
  getDryRatio() {
    if (this.analytics.bristleTotalSegments < 100) return 0;
    return this.analytics.bristleSkippedSegments / this.analytics.bristleTotalSegments;
  }

  // 平均速度（px/s）
  getAverageSpeed() {
    if (this.analytics.speedSamples === 0) return 0;
    return this.analytics.speedSum / this.analytics.speedSamples;
  }
}

export { PAPER_W, PAPER_H };
