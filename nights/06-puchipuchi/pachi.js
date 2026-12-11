// 第6夜「プチプチ」パチンコ抽選・カットイン・ガセ・コイン落下

const CUTIN_LINES = [
  '激アツ',
  'プチプチ チャンス',
  'この粒、ただものではない',
  '空気圧、最高潮',
  '梱包の神、降臨',
  '緑保留より熱い',
  '店長おすすめ',
  'ここで潰さないと後悔する（かもしれない）',
];

const HOT_CUTIN_LINES = [
  '激アツ',
  '激アツ',
  '激アツ',
  '緑保留より熱い',
  '店長おすすめ',
  'ここで潰さないと後悔する（かもしれない）',
];

function pickHotCutinLine() {
  return HOT_CUTIN_LINES[Math.floor(Math.random() * HOT_CUTIN_LINES.length)];
}

const ANNOUNCE_TEMPLATES = [
  (n) => `${n}番台、大当たりでございます`,
  (n) => `${n}番台、箱をお持ちいたします`,
  (n) => `${n}番台、お見事な一粒でございます`,
  (n) => `${n}番台、ただいま絶好調でございます`,
  (n) => `${n}番台、梱包材が喜んでおります`,
];

export class PachiEngine {
  constructor({ wrap, sound, dom, onCoinAwarded }) {
    this.wrap = wrap;
    this.sound = sound;
    this.dom = dom;
    this.onCoinAwarded = onCoinAwarded;

    this.seatNumber = 1 + Math.floor(Math.random() * 18);

    // 飛び出しコイン & 下皿コイン & 持玉への吸い込みコイン
    this.flyingCoins = []; // { x, y, startX, startY, ctrlX, ctrlY, targetX, targetY, age, dur, rot, spin, value }
    this.trayCoins = []; // 最大20枚重なって表示 { relX, relY, rot, age, collectAt, value }
    this.suckingCoins = []; // 下皿から持玉へ吸い込まれる演出 { startX, startY, ctrlX, ctrlY, targetX, targetY, age, dur, rot, value }

    // カットイン / アナウンスタイマー
    this.cutinTimeout = null;
    this.gaseTimeout = null;
    this.announceTimeout = null;

    this.paused = false;
  }

  setPaused(paused) {
    this.paused = paused;
    if (paused) {
      this.flushPendingCoins();
    }
  }

  // 画面切替時など、宙に浮いているコインや下皿コインを取りこぼさず即時加算
  flushPendingCoins() {
    let total = 0;
    for (const c of this.flyingCoins) total += c.value;
    for (const c of this.trayCoins) total += c.value;
    for (const c of this.suckingCoins) total += c.value;
    this.flyingCoins.length = 0;
    this.trayCoins.length = 0;
    this.suckingCoins.length = 0;
    if (total > 0 && this.onCoinAwarded) {
      this.onCoinAwarded(total);
    }
  }

  // 粒が潰れたときの抽選・演出
  handleBubblePop(screenPos) {
    // 通常の当たり（1粒ごとに 1/28 でコイン1〜3枚）
    if (Math.random() < 1 / 28) {
      const coins = 1 + Math.floor(Math.random() * 3);
      if (Math.random() < 0.15) {
        const line = CUTIN_LINES[Math.floor(Math.random() * CUTIN_LINES.length)];
        this.showCutin(line);
      }
      this._spawnWin(coins, screenPos, {
        announce: Math.random() < 0.32,
      });
    } else if (Math.random() < 0.006) {
      // ハズレ時のガセカットイン（0.6%）
      this.showCutin(pickHotCutinLine(), { gase: true });
    }
  }

  _spawnWin(count, origin, { announce = false } = {}) {
    this.wrap.addFloatText(origin.x, origin.y - 16, `+${count}枚`, '#ffe36e', 15);

    const trayTarget = this._getTrayCenter();
    const visualCount = Math.min(count, 16);
    const baseVal = Math.floor(count / visualCount);
    let rem = count - baseVal * visualCount;

    for (let i = 0; i < visualCount; i++) {
      const val = baseVal + (rem > 0 ? 1 : 0);
      if (rem > 0) rem--;
      const spreadX = (Math.random() - 0.5) * 90;
      const toTrayX = (trayTarget.x - origin.x) * (0.65 + Math.random() * 0.35);
      const flightTime = 0.52 + Math.random() * 0.28 + i * 0.032;

      this.flyingCoins.push({
        x: origin.x + (Math.random() - 0.5) * 14,
        y: origin.y - 4,
        startX: origin.x + (Math.random() - 0.5) * 14,
        startY: origin.y - 4,
        ctrlX: origin.x + toTrayX * 0.45 + spreadX,
        ctrlY: Math.min(origin.y, trayTarget.y) - (95 + Math.random() * 90),
        targetX: trayTarget.x + (Math.random() - 0.5) * (trayTarget.w * 0.56),
        targetY: trayTarget.y + (Math.random() - 0.5) * 6,
        age: -i * 0.035,
        dur: flightTime,
        spin: 8 + Math.random() * 7,
        rot: Math.random() * Math.PI * 2,
        value: val,
      });
    }

    if (announce) {
      this.showAnnouncement();
    }
  }

  _getTrayCenter() {
    const dishEl = this.dom.trayDishEl || this.dom.trayEl;
    if (dishEl) {
      const r = dishEl.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        return {
          x: r.left + r.width * 0.5,
          y: r.top + r.height * 0.54,
          left: r.left,
          top: r.top,
          w: r.width,
          h: r.height,
        };
      }
    }
    return {
      x: this.wrap.vw * 0.5,
      y: this.wrap.vh - 68,
      left: this.wrap.vw * 0.5 - 65,
      top: this.wrap.vh - 85,
      w: 130,
      h: 34,
    };
  }

  _getCoinCounterTarget() {
    const el = this.dom.coinTargetEl;
    if (el) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        return { x: r.left + r.width * 0.5, y: r.top + r.height * 0.5 };
      }
    }
    return { x: this.wrap.vw - 70, y: 26 };
  }

  _addCoinToTray(value) {
    const MAX_VISIBLE = 20;
    if (this.trayCoins.length >= MAX_VISIBLE) {
      // すでに20枚たまっているときは既存の皿内コインに価値を合算
      const target = this.trayCoins[Math.floor(Math.random() * this.trayCoins.length)];
      target.value += value;
      return;
    }

    // 皿の中に自然に重なって溜まる位置（左右に広がりつつ中央にやや厚く）
    const idx = this.trayCoins.length;
    const relX = (Math.random() - 0.5) * 0.72;
    const relY = (Math.random() - 0.5) * 0.34 + 0.04;
    // 数秒（2.2〜4.2秒）かけて順番に持ち玉へ吸い込まれるようずらす
    const baseWait = 2.0 + Math.min(idx, 12) * 0.18 + Math.random() * 0.55;
    this.trayCoins.push({
      relX,
      relY,
      rot: (Math.random() - 0.5) * 0.45,
      age: 0,
      collectAt: baseWait,
      value,
    });
  }

  // デバッグ用トリガー（?debug=1 時のみ main.js から呼び出し）
  debugTriggerCutin(customText = '激アツ') {
    this.showCutin(customText, { gold: true, duration: 2200 });
  }

  debugTriggerGase() {
    this.showCutin('激アツ', { gase: true });
  }

  // カットイン表示（ガセ対応）
  showCutin(text, { gold = false, gase = false, duration = 1100 } = {}) {
    const el = this.dom.cutinOverlay;
    const textEl = this.dom.cutinText;
    const subEl = this.dom.cutinSub;
    if (!el || !textEl || !subEl) return;

    window.clearTimeout(this.cutinTimeout);
    window.clearTimeout(this.gaseTimeout);

    this.sound.playCutin();
    this.wrap.triggerShake(2.6, 0.14);

    textEl.textContent = text;
    subEl.textContent = '';
    subEl.classList.add('is-hidden');
    el.classList.remove('is-hidden', 'is-gold', 'is-gase');
    if (gold) el.classList.add('is-gold');

    // アニメーション再発火
    void el.offsetWidth;
    el.classList.add('is-active');

    if (gase) {
      this.gaseTimeout = window.setTimeout(() => {
        el.classList.add('is-gase');
        subEl.textContent = '（気のせいでした）';
        subEl.classList.remove('is-hidden');
        this.sound.playGase();
      }, 740);

      this.cutinTimeout = window.setTimeout(() => {
        el.classList.remove('is-active', 'is-gase');
        el.classList.add('is-hidden');
      }, 2150);
    } else {
      this.cutinTimeout = window.setTimeout(() => {
        el.classList.remove('is-active', 'is-gold');
        el.classList.add('is-hidden');
      }, duration);
    }
  }

  // 店内アナウンス吹き出し
  showAnnouncement(customText = null) {
    const el = this.dom.announceBubble;
    const textEl = this.dom.announceText;
    if (!el || !textEl) return;

    window.clearTimeout(this.announceTimeout);
    const msg =
      customText ||
      ANNOUNCE_TEMPLATES[Math.floor(Math.random() * ANNOUNCE_TEMPLATES.length)](this.seatNumber);
    textEl.textContent = msg;
    el.classList.remove('is-hidden');
    void el.offsetWidth;
    el.classList.add('is-show');

    this.announceTimeout = window.setTimeout(() => {
      el.classList.remove('is-show');
      window.setTimeout(() => {
        if (!el.classList.contains('is-show')) {
          el.classList.add('is-hidden');
        }
      }, 260);
    }, 2800);
  }

  update(dt) {
    if (this.paused) return;

    // 飛び出しコイン更新
    let landedThisFrame = 0;
    for (let i = this.flyingCoins.length - 1; i >= 0; i--) {
      const c = this.flyingCoins[i];
      c.age += dt;
      if (c.age < 0) continue;

      const t = Math.min(1, c.age / c.dur);
      const inv = 1 - t;
      c.x = inv * inv * c.startX + 2 * inv * t * c.ctrlX + t * t * c.targetX;
      c.y = inv * inv * c.startY + 2 * inv * t * c.ctrlY + t * t * c.targetY;
      c.rot += c.spin * dt;

      if (t >= 1) {
        this.flyingCoins.splice(i, 1);
        landedThisFrame++;
        this._addCoinToTray(c.value);
      }
    }

    if (landedThisFrame > 0) {
      this.sound.playCoin(landedThisFrame);
      if (this.dom.trayEl) {
        this.dom.trayEl.classList.remove('is-clink');
        void this.dom.trayEl.offsetWidth;
        this.dom.trayEl.classList.add('is-clink');
      }
    }

    // 下皿にたまったコインを数秒かけて持ち玉へ吸い上げて加算
    const tray = this._getTrayCenter();
    const counterTarget = this._getCoinCounterTarget();
    for (let i = this.trayCoins.length - 1; i >= 0; i--) {
      const tc = this.trayCoins[i];
      tc.age += dt;
      if (tc.age >= tc.collectAt) {
        this.trayCoins.splice(i, 1);
        const sx = tray.x + tc.relX * tray.w;
        const sy = tray.y + tc.relY * tray.h;
        this.suckingCoins.push({
          startX: sx,
          startY: sy,
          ctrlX: sx + (counterTarget.x - sx) * 0.35 + (Math.random() - 0.5) * 40,
          ctrlY: Math.min(sy, counterTarget.y) + (sy - counterTarget.y) * 0.32,
          targetX: counterTarget.x,
          targetY: counterTarget.y,
          age: 0,
          dur: 0.42,
          rot: tc.rot,
          value: tc.value,
        });
      }
    }

    // 持ち玉へ吸い込まれ中のコイン更新
    for (let i = this.suckingCoins.length - 1; i >= 0; i--) {
      const sc = this.suckingCoins[i];
      sc.age += dt;
      if (sc.age >= sc.dur) {
        const val = sc.value;
        this.suckingCoins.splice(i, 1);
        if (this.onCoinAwarded) this.onCoinAwarded(val);
      }
    }
  }

  // キャンバス上に飛び出すコイン＆下皿内のコイン＆吸い込みコインを描画
  renderCoins(ctx) {
    // 1. 下皿の中にたまったコイン（最大20枚くらいが重なって見える）
    if (this.trayCoins.length > 0) {
      const tray = this._getTrayCenter();
      ctx.save();
      // 皿の内側丸角にクリップ
      const rx = tray.left + 3;
      const ry = tray.top + 2;
      const rw = Math.max(10, tray.w - 6);
      const rh = Math.max(10, tray.h - 4);
      const rad = Math.min(rh * 0.48, 16);
      ctx.beginPath();
      ctx.roundRect(rx, ry, rw, rh, rad);
      ctx.clip();

      for (const tc of this.trayCoins) {
        const cx = tray.x + tc.relX * (tray.w - 20);
        const cy = tray.y + tc.relY * (tray.h - 12);
        // 吸い込まれる直前にわずかに浮き上がる
        const liftT = tc.age > tc.collectAt - 0.25 ? (tc.age - (tc.collectAt - 0.25)) / 0.25 : 0;
        const lift = Math.max(0, Math.min(1, liftT)) * 3;
        ctx.save();
        ctx.translate(cx, cy - lift);
        ctx.rotate(tc.rot);
        this._drawTrayCoin(ctx, 8.2);
        ctx.restore();
      }
      ctx.restore();
    }

    // 2. 下皿から持ち玉へ吸い込まれていくコイン
    for (const sc of this.suckingCoins) {
      const t = Math.min(1, sc.age / sc.dur);
      const ease = t * t * (3 - 2 * t);
      const inv = 1 - ease;
      const x = inv * inv * sc.startX + 2 * inv * ease * sc.ctrlX + ease * ease * sc.targetX;
      const y = inv * inv * sc.startY + 2 * inv * ease * sc.ctrlY + ease * ease * sc.targetY;
      const scale = 1 - ease * 0.48;
      ctx.save();
      ctx.globalAlpha = 1 - Math.max(0, (t - 0.72) / 0.28);
      ctx.translate(x, y);
      ctx.scale(scale, scale);
      this._drawGoldCoin(ctx, 8.5, 0.45 + 0.55 * Math.abs(Math.cos(t * 9)));
      ctx.restore();
    }

    // 3. 粒から飛び出してくるくる回転するコイン
    for (const c of this.flyingCoins) {
      if (c.age < 0) continue;
      ctx.save();
      ctx.translate(c.x, c.y);
      const squash = 0.25 + 0.75 * Math.abs(Math.cos(c.rot));
      ctx.rotate(Math.sin(c.rot * 0.5) * 0.3);
      this._drawGoldCoin(ctx, 10, squash);
      ctx.restore();
    }
  }

  // 下皿に平たく重なって置かれたメダル描画（上から斜めに見た楕円）
  _drawTrayCoin(ctx, r) {
    ctx.save();
    ctx.scale(1, 0.68);

    // 落ち影
    ctx.fillStyle = 'rgba(20, 14, 8, 0.34)';
    ctx.beginPath();
    ctx.arc(1, 2.2, r, 0, Math.PI * 2);
    ctx.fill();

    // メダルの厚み側面
    ctx.fillStyle = '#996412';
    ctx.beginPath();
    ctx.arc(0, 1.5, r, 0, Math.PI * 2);
    ctx.fill();

    // メダル表面
    const g = ctx.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.1, 0, 0, r);
    g.addColorStop(0, '#fff4b6');
    g.addColorStop(0.5, '#f0be36');
    g.addColorStop(1, '#b37b16');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#7c4e0a';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 248, 206, 0.72)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.68, 0, Math.PI * 2);
    ctx.stroke();

    ctx.restore();
  }

  _drawGoldCoin(ctx, r, scaleX) {
    ctx.save();
    ctx.scale(scaleX, 1);

    // 影
    ctx.fillStyle = 'rgba(60, 34, 10, 0.32)';
    ctx.beginPath();
    ctx.arc(1.2, 2, r, 0, Math.PI * 2);
    ctx.fill();

    // コイン本体（温かみのあるパチンコメダル金色）
    const g = ctx.createRadialGradient(-r * 0.3, -r * 0.3, r * 0.1, 0, 0, r);
    g.addColorStop(0, '#fff4b0');
    g.addColorStop(0.45, '#f2c138');
    g.addColorStop(1, '#a97214');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#7c4f0a';
    ctx.lineWidth = 1.1;
    ctx.stroke();

    // 内側リングと「ぷ」刻印
    ctx.strokeStyle = 'rgba(255, 248, 200, 0.7)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#8b570c';
    ctx.font = `bold ${Math.round(r * 0.95)}px "Hiragino Mincho ProN", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('ぷ', 0, 0.5);

    ctx.restore();
  }
}
