// 第6夜「プチプチ」パチンコ抽選・保留変化・カットイン・ガセ・RUSH・リーチ・コイン落下

const RESERVE_ORDER = ['blue', 'green', 'red', 'gold', 'kirin'];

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

const RUSH_DURATION = 30; // 30秒間

export class PachiEngine {
  constructor({
    wrap,
    sound,
    dom,
    getGoldHits,
    setGoldHits,
    onCoinAwarded,
    onStateDirty,
  }) {
    this.wrap = wrap;
    this.sound = sound;
    this.dom = dom;
    this.getGoldHits = getGoldHits;
    this.setGoldHits = setGoldHits;
    this.onCoinAwarded = onCoinAwarded;
    this.onStateDirty = onStateDirty;

    this.seatNumber = 1 + Math.floor(Math.random() * 18);

    // 保留変化タイマー
    this.reserveTimer = 3.2;

    // リーチ管理
    this.reachCooldown = 14 + Math.random() * 8;
    this.reachState = null; // { bubbles: [b0,b1,b2], lightTimer, litCount }

    // 確変 RUSH 状態
    this.rushRemaining = 0;
    this.rushCoins = 0;

    // 新台入替シートの保留色ブースト残り秒数（10秒間）
    this.newMachineBoost = 0;

    // 飛び出しコイン & 下皿コイン & 持玉への吸い込みコイン
    this.flyingCoins = []; // { x, y, startX, startY, ctrlX, ctrlY, targetX, targetY, age, dur, rot, spin, value }
    this.trayCoins = []; // 最大20枚重なって表示 { relX, relY, rot, age, collectAt, value, layer }
    this.suckingCoins = []; // 下皿から持玉へ吸い込まれる演出 { startX, startY, ctrlX, ctrlY, targetX, targetY, age, dur, rot, value }
    this.trayBounce = 0;
    this.nextTrayDrainAt = 0;

    // カットイン / アナウンス / RUSH終了タイマー
    this.cutinTimeout = null;
    this.gaseTimeout = null;
    this.announceTimeout = null;
    this.rushEndTimeout = null;

    this.paused = false;
  }

  // 新しいシートに初期保留色を配置
  seedSheet({ isNewMachine = false } = {}) {
    this.clearReach();
    const unpopped = this.wrap.getUnpoppedBubbles();
    if (unpopped.length === 0) return;

    const count = isNewMachine
      ? Math.min(unpopped.length, 6 + Math.floor(Math.random() * 4))
      : Math.min(unpopped.length, 3 + Math.floor(Math.random() * 4));
    const pool = [...unpopped];
    for (let i = 0; i < count; i++) {
      const idx = Math.floor(Math.random() * pool.length);
      const b = pool.splice(idx, 1)[0];
      const r = Math.random();
      let color = 'blue';
      if (isNewMachine) {
        if (r > 0.96) color = 'kirin';
        else if (r > 0.84) color = 'gold';
        else if (r > 0.56) color = 'red';
        else if (r > 0.24) color = 'green';
      } else {
        if (r > 0.985) color = 'kirin';
        else if (r > 0.93) color = 'gold';
        else if (r > 0.78) color = 'red';
        else if (r > 0.48) color = 'green';
      }
      this.wrap.setBubbleReserve(b, color, isNewMachine);
    }
    this.reserveTimer = isNewMachine ? 0.9 + Math.random() * 0.5 : 3.5 + Math.random() * 2.5;
  }

  // 新台入替の10秒間保留色出現ブーストを開始
  activateNewMachine() {
    this.newMachineBoost = 10;
    this.reserveTimer = 0.85;
  }

  clearReach() {
    this.reachState = null;
    this.wrap.reachBubbles = [];
    this.wrap.reachStep = 0;
  }

  setPaused(paused) {
    this.paused = paused;
    if (paused) {
      this.flushPendingCoins();
      this.sound.stopRushLoop();
    } else if (this.rushRemaining > 0) {
      this.sound.startRushLoop();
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
  handleBubblePop(bubble, screenPos) {
    // リーチ判定チェック
    let isReachFinisher = false;
    if (this.reachState) {
      const idx = this.reachState.bubbles.indexOf(bubble);
      if (idx === 0 || idx === 1) {
        // 1・2粒目が潰れた：両方潰れたら3粒目が「…」ため状態へ
        const b0Popped = this.reachState.bubbles[0].state === 'popped';
        const b1Popped = this.reachState.bubbles[1].state === 'popped';
        if (b0Popped && b1Popped) {
          this.wrap.reachStep = 2;
          this.sound.playReachStep(2);
          this.wrap.addFloatText(screenPos.x, screenPos.y - 22, 'リーチ！', '#ffe67a', 15);
        }
      } else if (idx === 2) {
        const b0Popped = this.reachState.bubbles[0].state === 'popped';
        const b1Popped = this.reachState.bubbles[1].state === 'popped';
        if (this.reachState.litCount >= 3 || (b0Popped && b1Popped)) {
          isReachFinisher = true;
        }
        this.clearReach();
      }
    }

    // リーチ最終粒の抽選（当たれば5〜20枚）
    if (isReachFinisher) {
      if (Math.random() < 0.68) {
        const coins = 5 + Math.floor(Math.random() * 16); // 5〜20枚
        this.showCutin('リーチ的中！！', { gold: true });
        this._spawnWin(coins, screenPos, { announce: true });
        return;
      }
      // リーチはずれ（ガセ）
      this.showCutin(pickHotCutinLine(), { gase: true });
      return;
    }

    // プチプチ RUSH 中（1/2で 2〜5枚）
    if (this.rushRemaining > 0) {
      if (Math.random() < 0.5) {
        const coins = 2 + Math.floor(Math.random() * 4);
        this.rushCoins += coins;
        this._spawnWin(coins, screenPos, { announce: Math.random() < 0.12 });
      }
      return;
    }

    const res = bubble.reserve;
    let won = false;
    let coins = 0;
    let triggerRush = false;

    if (res === 'kirin') {
      won = true;
      coins = 30;
      triggerRush = true;
    } else if (res === 'gold') {
      won = true;
      coins = 10;
      const nextGold = this.getGoldHits() + 1;
      if (nextGold >= 3) {
        this.setGoldHits(0);
        triggerRush = true;
      } else {
        this.setGoldHits(nextGold);
      }
      if (this.onStateDirty) this.onStateDirty();
    } else if (res === 'red') {
      if (Math.random() < 1 / 2) {
        won = true;
        coins = 5;
      }
    } else if (res === 'green') {
      if (Math.random() < 1 / 4) {
        won = true;
        coins = 3;
      }
    } else if (res === 'blue') {
      if (Math.random() < 1 / 8) {
        won = true;
        coins = 2;
      }
    } else {
      // 通常時 1/28（1〜3枚）
      if (Math.random() < 1 / 28) {
        won = true;
        coins = 1 + Math.floor(Math.random() * 3);
      }
    }

    // カットイン & ガセ演出判定
    if (triggerRush) {
      this.showCutin(res === 'kirin' ? 'キリン柄 降臨！！' : 'プチプチ RUSH 突入！！', {
        gold: true,
        duration: 1450,
      });
      this._spawnWin(coins, screenPos, { announce: true });
      this.startRush();
      return;
    }

    if (won) {
      const cutinChance =
        res === 'gold' ? 0.72 : res === 'red' ? 0.48 : res === 'green' ? 0.16 : 0.1;
      if (Math.random() < cutinChance) {
        const line = CUTIN_LINES[Math.floor(Math.random() * CUTIN_LINES.length)];
        this.showCutin(line, { gold: res === 'gold' || res === 'red' });
      }
      this._spawnWin(coins, screenPos, {
        announce: coins >= 5 || Math.random() < 0.32,
      });
    } else {
      // ハズレ時のガセカットイン（赤で高め、緑でたまに）
      const gaseChance = res === 'red' ? 0.34 : res === 'green' ? 0.1 : 0;
      if (Math.random() < gaseChance) {
        this.showCutin(pickHotCutinLine(), { gase: true });
      }
    }
  }

  _spawnWin(count, origin, { announce = false } = {}) {
    this.wrap.addFloatText(origin.x, origin.y - 16, `+${count}枚`, '#ffe36e', count >= 10 ? 18 : 15);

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
      layer: idx,
    });
  }

  // デバッグ用トリガー（?debug=1 時のみ main.js から呼び出し）
  debugTriggerCutin(customText = '激アツ') {
    this.showCutin(customText, { gold: true, duration: 2200 });
  }

  debugTriggerGase() {
    this.showCutin('激アツ', { gase: true });
  }

  debugTriggerReach() {
    if (this.rushRemaining > 0) {
      this._endRush();
    }
    this.clearReach();
    const byRow = new Map();
    for (const b of this.wrap.bubbles) {
      if (b.state === 'popped') continue;
      if (!byRow.has(b.row)) byRow.set(b.row, []);
      byRow.get(b.row).push(b);
    }

    const candidates = [];
    for (const rowList of byRow.values()) {
      rowList.sort((a, b) => a.col - b.col);
      for (let i = 0; i <= rowList.length - 3; i++) {
        if (
          rowList[i + 1].col === rowList[i].col + 1 &&
          rowList[i + 2].col === rowList[i].col + 2
        ) {
          candidates.push([rowList[i], rowList[i + 1], rowList[i + 2]]);
        }
      }
    }
    if (candidates.length === 0) return;

    // 中央付近の3粒を選んで即座にリーチ状態に
    const trio = candidates[Math.floor(candidates.length * 0.5)];
    this.reachState = {
      bubbles: trio,
      lightTimer: 1.0,
      litCount: 3,
    };
    this.wrap.reachBubbles = trio;
    this.wrap.reachStep = 2;
    this.sound.playReachStep(2);
    const pos = this.wrap.sheetToScreen(trio[2].x, trio[2].y);
    this.wrap.addFloatText(pos.x, pos.y - 24, 'リーチ！', '#ffe67a', 15, 1.4);
  }

  debugTriggerRush() {
    this.startRush();
    // 下皿にもコインがたまった様子がすぐわかるよう数枚追加
    for (let i = 0; i < 8; i++) {
      this._addCoinToTray(1);
    }
  }

  debugTriggerKirin() {
    const unpopped = this.wrap.getUnpoppedBubbles();
    if (unpopped.length === 0) return;
    const cx = this.wrap.sheetRect.w * 0.5;
    const cy = this.wrap.sheetRect.h * 0.5;
    const sorted = [...unpopped].sort((a, b) => {
      const aKirin = a.reserve === 'kirin' ? 1 : 0;
      const bKirin = b.reserve === 'kirin' ? 1 : 0;
      if (aKirin !== bKirin) return aKirin - bKirin;
      return Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy);
    });
    const target = sorted[0];
    this.wrap.setBubbleReserve(target, 'kirin', true);
    this.sound.playKyuin(4);
    const pos = this.wrap.sheetToScreen(target.x, target.y);
    this.wrap.addFloatText(pos.x, pos.y - 22, 'キリン柄！', '#ffe46a', 14, 1.1);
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

  startRush() {
    this.clearReach();
    this.rushRemaining = RUSH_DURATION;
    this.rushCoins = 0;
    this.wrap.rushActive = true;
    if (this.dom.rushBar) {
      this.dom.rushBar.classList.remove('is-hidden');
    }
    if (this.dom.rushEndBanner) {
      this.dom.rushEndBanner.classList.add('is-hidden');
    }
    if (!this.paused) {
      this.sound.startRushLoop();
    }
    this._syncRushBar();
  }

  _endRush() {
    this.rushRemaining = 0;
    this.wrap.rushActive = false;
    this.sound.stopRushLoop();
    this.sound.playRushEnd();

    if (this.dom.rushBar) {
      this.dom.rushBar.classList.add('is-hidden');
    }
    if (this.dom.rushEndBanner) {
      const sub = this.dom.rushEndSub;
      if (sub) {
        sub.textContent = `獲得 ${this.rushCoins} 枚`;
      }
      this.dom.rushEndBanner.classList.remove('is-hidden');
      window.clearTimeout(this.rushEndTimeout);
      this.rushEndTimeout = window.setTimeout(() => {
        this.dom.rushEndBanner.classList.add('is-hidden');
      }, 3300);
    }
  }

  _syncRushBar() {
    if (!this.dom.rushFill || !this.dom.rushSec) return;
    const ratio = Math.max(0, Math.min(1, this.rushRemaining / RUSH_DURATION));
    this.dom.rushFill.style.transform = `scaleX(${ratio})`;
    this.dom.rushSec.textContent = `${this.rushRemaining.toFixed(1)}s`;
  }

  // 保留昇格ロジック
  _tickReserveEvolution(dt) {
    if (this.rushRemaining > 0 || this.wrap.swapState !== 'idle') return;
    this.reserveTimer -= dt;
    if (this.reserveTimer > 0) return;

    const boosted = this.newMachineBoost > 0;
    this.reserveTimer = boosted ? 0.95 + Math.random() * 0.65 : 3.6 + Math.random() * 2.8;
    const unpopped = this.wrap.getUnpoppedBubbles();
    if (unpopped.length === 0) return;

    const colored = unpopped.filter((b) => b.reserve && b.reserve !== 'kirin');
    const plain = unpopped.filter((b) => !b.reserve);
    const maxColored = boosted ? 12 : 7;

    // 既存の色づき粒を1段階上げる（キュイン！）
    if (colored.length > 0 && (plain.length === 0 || Math.random() < (boosted ? 0.52 : 0.66))) {
      const target = colored[Math.floor(Math.random() * colored.length)];
      const curIdx = RESERVE_ORDER.indexOf(target.reserve);
      // 金→キリン柄はめったにない（約10%、新台入替ブースト時は少しアップ）
      if (target.reserve === 'gold' && Math.random() > (boosted ? 0.22 : 0.12)) {
        return;
      }
      const nextColor = RESERVE_ORDER[Math.min(RESERVE_ORDER.length - 1, curIdx + 1)];
      this.wrap.setBubbleReserve(target, nextColor, true);
      this.sound.playKyuin(curIdx + 1);
    } else if (plain.length > 0 && colored.length < maxColored) {
      // 新しく保留色が生える（新台入替の10秒間は緑・赤も直接出やすい）
      const target = plain[Math.floor(Math.random() * plain.length)];
      let initColor = 'blue';
      let tier = 0;
      if (boosted) {
        const r = Math.random();
        if (r > 0.78) {
          initColor = 'red';
          tier = 2;
        } else if (r > 0.42) {
          initColor = 'green';
          tier = 1;
        }
      }
      this.wrap.setBubbleReserve(target, initColor, true);
      this.sound.playKyuin(tier);
    }
  }

  // 横一列3粒リーチの発生
  _tickReach(dt) {
    if (this.rushRemaining > 0 || this.wrap.swapState !== 'idle') return;

    if (this.reachState) {
      // 3粒が順番に光る演出
      if (this.reachState.litCount < 3) {
        this.reachState.lightTimer += dt;
        const nextIdx = this.reachState.litCount;
        if (this.reachState.lightTimer >= nextIdx * 0.34) {
          this.wrap.reachStep = nextIdx;
          this.sound.playReachStep(nextIdx);
          this.reachState.litCount++;
        }
      }
      // 3粒目の前に全部潰れたりシートが変わったら解除
      if (this.reachState.bubbles[2].state === 'popped') {
        this.clearReach();
      }
      return;
    }

    this.reachCooldown -= dt;
    if (this.reachCooldown > 0) return;
    this.reachCooldown = 18 + Math.random() * 14;

    // 同じ行で連続3つ未潰れの粒を探す
    const byRow = new Map();
    for (const b of this.wrap.bubbles) {
      if (b.state === 'popped') continue;
      if (!byRow.has(b.row)) byRow.set(b.row, []);
      byRow.get(b.row).push(b);
    }

    const candidates = [];
    for (const rowList of byRow.values()) {
      rowList.sort((a, b) => a.col - b.col);
      for (let i = 0; i <= rowList.length - 3; i++) {
        if (
          rowList[i + 1].col === rowList[i].col + 1 &&
          rowList[i + 2].col === rowList[i].col + 2
        ) {
          candidates.push([rowList[i], rowList[i + 1], rowList[i + 2]]);
        }
      }
    }

    if (candidates.length === 0) return;
    const trio = candidates[Math.floor(Math.random() * candidates.length)];
    this.reachState = {
      bubbles: trio,
      lightTimer: 0,
      litCount: 0,
    };
    this.wrap.reachBubbles = trio;
    this.wrap.reachStep = 0;
  }

  update(dt) {
    if (this.paused) return;

    if (this.newMachineBoost > 0) {
      this.newMachineBoost = Math.max(0, this.newMachineBoost - dt);
    }

    // 確変 RUSH カウントダウン
    if (this.rushRemaining > 0) {
      this.rushRemaining -= dt;
      if (this.rushRemaining <= 0) {
        this._endRush();
      } else {
        this._syncRushBar();
      }
    }

    this._tickReserveEvolution(dt);
    this._tickReach(dt);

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
        this.trayBounce = 1;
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

    if (this.trayBounce > 0) {
      this.trayBounce = Math.max(0, this.trayBounce - dt * 5);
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
