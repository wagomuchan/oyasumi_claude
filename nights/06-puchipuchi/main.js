// 第6夜「プチプチ」メイン制御（流れ・状態・localStorage保存）

import { ITEMS } from './items.js';
import { PuchiSound } from './sound.js';
import { WrapStage } from './wrap.js';
import { PachiEngine } from './pachi.js';
import { CurioShop } from './shop.js';
import { CurioCabinet } from './cabinet.js';

const STORAGE_KEY = 'oyasumi-puchi-v1';

// デフォルト状態
function defaultState() {
  return {
    coins: 0,
    owned: {}, // id -> 'YYYY-MM-DD'
    sheets: 1,
    popped: 0,
    soundOn: true,
    goldHits: 0,
  };
}

function loadState() {
  const base = defaultState();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return base;
    return {
      coins: Number.isFinite(parsed.coins) && parsed.coins >= 0 ? Math.floor(parsed.coins) : 0,
      owned: parsed.owned && typeof parsed.owned === 'object' ? parsed.owned : {},
      sheets: Number.isFinite(parsed.sheets) && parsed.sheets >= 1 ? Math.floor(parsed.sheets) : 1,
      popped: Number.isFinite(parsed.popped) && parsed.popped >= 0 ? Math.floor(parsed.popped) : 0,
      soundOn: typeof parsed.soundOn === 'boolean' ? parsed.soundOn : true,
      goldHits: Number.isFinite(parsed.goldHits) && parsed.goldHits >= 0 ? Math.floor(parsed.goldHits) : 0,
    };
  } catch {
    return base;
  }
}

function saveState(state) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // プライベートブラウジング等での保存失敗は無視
  }
}

function todayIsoDate() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// DOM 参照
const stageCanvas = document.getElementById('stage');
const fxCanvas = document.getElementById('fx-stage');
const fxCtx = fxCanvas ? fxCanvas.getContext('2d') : null;
const soundBtn = document.getElementById('sound-btn');
const coinDigitsEl = document.getElementById('coin-digits');
const segCounterEl = coinDigitsEl.closest('.seg-counter');
const statPoppedEl = document.getElementById('stat-popped');
const statSheetsEl = document.getElementById('stat-sheets');
const cabinetBtnBadgeEl = document.getElementById('cabinet-btn-badge');
const sheetToastEl = document.getElementById('sheet-toast');

const btnOpenShop = document.getElementById('btn-open-shop');
const btnOpenCabinet = document.getElementById('btn-open-cabinet');
const mainBottomDock = document.getElementById('main-bottom-dock');
const machinePlateEl = document.getElementById('machine-plate');
const firstMemoEl = document.getElementById('first-memo');
const comboBadgeEl = document.getElementById('combo-badge');
const comboCountEl = document.getElementById('combo-count');

const shopScreenEl = document.getElementById('shop-screen');
const cabinetScreenEl = document.getElementById('cabinet-screen');

const pachiDom = {
  trayEl: document.getElementById('lower-tray'),
  trayDishEl: document.getElementById('lower-tray-dish'),
  coinTargetEl: document.getElementById('coin-digits'),
  cutinOverlay: document.getElementById('cutin-overlay'),
  cutinText: document.getElementById('cutin-text'),
  cutinSub: document.getElementById('cutin-sub'),
  announceBubble: document.getElementById('announce-bubble'),
  announceText: document.getElementById('announce-text'),
  rushBar: document.getElementById('rush-bar'),
  rushFill: document.getElementById('rush-fill'),
  rushSec: document.getElementById('rush-sec'),
  rushEndBanner: document.getElementById('rush-end-banner'),
  rushEndSub: document.getElementById('rush-end-sub'),
};

const IS_DEBUG = new URLSearchParams(window.location.search).get('debug') === '1';

// アプリ状態
const state = loadState();
let currentView = 'main'; // 'main' | 'shop' | 'cabinet'
let toastTimer = null;
let coinBumpTimer = null;

// 初回メモ用紙（popped が 0 のときに表示、最初の1粒でひらっと落ちる）
let memoActive = state.popped === 0;
let memoFallTimer = null;
if (firstMemoEl && memoActive) {
  firstMemoEl.classList.remove('is-hidden');
}

function dismissFirstMemo() {
  if (!memoActive || !firstMemoEl) return;
  memoActive = false;
  firstMemoEl.classList.remove('is-hidden');
  firstMemoEl.classList.add('is-falling');
  window.clearTimeout(memoFallTimer);
  memoFallTimer = window.setTimeout(() => {
    firstMemoEl.classList.add('is-hidden');
    firstMemoEl.classList.remove('is-falling');
  }, 980);
}

// 連打コンボ管理（1秒に5粒以上で画面右下に「連打中」「○プチ」）
const recentPopTimes = [];
let comboActive = false;
let comboCount = 0;
let comboStopTimer = null;
let comboFadeTimer = null;

function registerPopForCombo() {
  const now = performance.now();
  recentPopTimes.push(now);
  while (recentPopTimes.length > 0 && now - recentPopTimes[0] > 1000) {
    recentPopTimes.shift();
  }

  if (!comboActive && recentPopTimes.length >= 5) {
    comboActive = true;
    comboCount = recentPopTimes.length;
  } else if (comboActive) {
    comboCount += 1;
  }

  if (comboActive && comboBadgeEl && comboCountEl) {
    window.clearTimeout(comboStopTimer);
    window.clearTimeout(comboFadeTimer);
    comboCountEl.textContent = `${comboCount}プチ`;
    comboBadgeEl.classList.remove('is-hidden', 'is-fading', 'is-pop');
    void comboBadgeEl.offsetWidth;
    comboBadgeEl.classList.add('is-pop');

    comboStopTimer = window.setTimeout(() => {
      comboActive = false;
      comboCount = 0;
      recentPopTimes.length = 0;
      comboBadgeEl.classList.add('is-fading');
      comboFadeTimer = window.setTimeout(() => {
        if (!comboActive) {
          comboBadgeEl.classList.add('is-hidden');
          comboBadgeEl.classList.remove('is-fading');
        }
      }, 240);
    }, 850);
  }
}

function resetComboUI() {
  window.clearTimeout(comboStopTimer);
  window.clearTimeout(comboFadeTimer);
  comboActive = false;
  comboCount = 0;
  recentPopTimes.length = 0;
  if (comboBadgeEl) {
    comboBadgeEl.classList.add('is-hidden');
    comboBadgeEl.classList.remove('is-fading', 'is-pop');
  }
}

// 7セグ持ち玉のパラパラ回転アニメーション管理
let displayedCoins = Math.min(99999, Math.max(0, state.coins));
let coinRoll = null; // { from, to, elapsed, duration }

function renderCoinDigits(val) {
  const clamped = Math.min(99999, Math.max(0, Math.floor(val)));
  coinDigitsEl.textContent = String(clamped).padStart(5, '0');
}

function updateCoinRoll(dt) {
  if (!coinRoll) return;
  coinRoll.elapsed += dt;
  const t = Math.min(1, coinRoll.elapsed / coinRoll.duration);

  if (t >= 1) {
    displayedCoins = coinRoll.to;
    renderCoinDigits(displayedCoins);
    coinRoll = null;
    return;
  }

  const ease = 1 - Math.pow(1 - t, 2);
  const diff = coinRoll.to - coinRoll.from;
  const interp = Math.floor(coinRoll.from + diff * ease);
  displayedCoins = interp;

  const step = Math.floor(coinRoll.elapsed / 0.032);
  let shown = interp;
  if (t < 0.88) {
    if (diff <= 4) {
      // 少額増加でも下1桁がパラパラと回って増える感触を出す
      const baseTens = Math.floor(coinRoll.to / 10) * 10;
      const rollingOnes = (coinRoll.from + step * 3 + 1) % 10;
      shown = baseTens + rollingOnes;
    } else {
      const baseTens = Math.floor(interp / 10) * 10;
      shown = baseTens + ((interp + step * 3) % 10);
    }
  }
  renderCoinDigits(shown);
}

// サウンド初期化
const sound = new PuchiSound();
sound.setMuted(!state.soundOn);

function syncSoundUI() {
  soundBtn.setAttribute('aria-pressed', state.soundOn ? 'true' : 'false');
}
syncSoundUI();

function syncHud({ bumpCoin = false, immediateCoin = false } = {}) {
  const clamped = Math.min(99999, Math.max(0, state.coins));
  if (immediateCoin || clamped < displayedCoins) {
    coinRoll = null;
    displayedCoins = clamped;
    renderCoinDigits(displayedCoins);
  } else if (clamped > displayedCoins) {
    const startVal = displayedCoins;
    const diff = clamped - startVal;
    coinRoll = {
      from: startVal,
      to: clamped,
      elapsed: 0,
      duration: Math.min(0.75, Math.max(0.24, 0.2 + Math.sqrt(diff) * 0.085)),
    };
  }
  statPoppedEl.textContent = `通算 ${state.popped.toLocaleString('ja-JP')} プチ`;
  statSheetsEl.textContent = `${state.sheets.toLocaleString('ja-JP')}枚目`;

  const ownedCount = ITEMS.reduce((acc, it) => acc + (state.owned[it.id] ? 1 : 0), 0);
  cabinetBtnBadgeEl.textContent = `${ownedCount} / ${ITEMS.length} 点`;

  if (bumpCoin && segCounterEl) {
    segCounterEl.classList.add('is-bump');
    window.clearTimeout(coinBumpTimer);
    coinBumpTimer = window.setTimeout(() => {
      segCounterEl.classList.remove('is-bump');
    }, 240);
  }
}
syncHud({ immediateCoin: true });

function showSheetToast(text) {
  sheetToastEl.textContent = text;
  sheetToastEl.classList.remove('is-hidden');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    sheetToastEl.classList.add('is-hidden');
  }, 1500);
}

// プチプチステージ＆パチンコ演出の初期化
let pachi = null;

const wrap = new WrapStage(stageCanvas, {
  onSqueeze(bubble) {
    sound.unlock();
    sound.playSqueeze(bubble.pitchSeed);
  },
  onHardResist() {
    sound.playHardResist();
  },
  onPop(bubble, screenPos) {
    if (bubble.isDud) {
      sound.playDud();
    } else if (bubble.isHard) {
      sound.playHardPop();
    } else {
      sound.playPop(bubble.pitchSeed);
    }

    state.popped += 1;
    dismissFirstMemo();
    registerPopForCombo();
    syncHud();
    saveState(state);

    if (pachi) {
      pachi.handleBubblePop(bubble, screenPos);
    }
  },
  onSheetComplete() {
    sound.playSheetSwap();
    state.sheets += 1;
    syncHud();
    saveState(state);
    // たまに（1/8）「新台入替」演出：金色のふち＋「新台！」の札＋最初の10秒は保留色が出やすい
    const isNewMachine = Math.random() < 1 / 8;
    if (isNewMachine) {
      wrap.setNewMachine(true);
      sound.playKyuin(3);
      showSheetToast(`新台入替！（${state.sheets}枚目）`);
      if (pachi) {
        pachi.seedSheet({ isNewMachine: true });
        pachi.activateNewMachine();
        pachi.showAnnouncement('本日は新台入替でございます！');
      }
    } else {
      wrap.setNewMachine(false);
      showSheetToast(`おかわり！（${state.sheets}枚目）`);
      if (pachi) {
        pachi.seedSheet();
        if (Math.random() < 0.35) {
          pachi.showAnnouncement('本日は新台入替（新しいシート）でございます');
        }
      }
    }
  },
});

pachi = new PachiEngine({
  wrap,
  sound,
  dom: pachiDom,
  getGoldHits: () => state.goldHits,
  setGoldHits: (n) => {
    state.goldHits = n;
  },
  onCoinAwarded: (delta) => {
    state.coins += delta;
    syncHud({ bumpCoin: true });
    saveState(state);
  },
  onStateDirty: () => {
    saveState(state);
  },
});

// 画面2：変なもの屋
const shop = new CurioShop({
  rootEl: shopScreenEl,
  sound,
  getState: () => state,
  onBuyItem: (item) => {
    if (state.coins < item.price || state.owned[item.id]) return;
    state.coins -= item.price;
    state.owned[item.id] = todayIsoDate();
    syncHud({ bumpCoin: true });
    saveState(state);
  },
  onClose: () => {
    setView('main');
  },
});

// 画面3：自分の戸棚
const cabinet = new CurioCabinet({
  rootEl: cabinetScreenEl,
  sound,
  getState: () => state,
  onClose: () => {
    setView('main');
  },
});

function setView(view) {
  currentView = view;
  const isMain = view === 'main';
  wrap.inputEnabled = isMain;
  pachi.setPaused(!isMain);
  mainBottomDock.classList.toggle('is-hidden', !isMain);
  if (machinePlateEl) {
    machinePlateEl.classList.toggle('is-hidden', !isMain);
  }
  if (firstMemoEl) {
    firstMemoEl.classList.toggle('is-hidden', !isMain || !memoActive);
  }
  if (!isMain) {
    resetComboUI();
  }
  if (fxCanvas) {
    fxCanvas.classList.toggle('is-hidden', !isMain);
    if (!isMain && fxCtx) {
      fxCtx.setTransform(1, 0, 0, 1, 0, 0);
      fxCtx.clearRect(0, 0, fxCanvas.width, fxCanvas.height);
    }
  }

  if (view === 'shop') {
    cabinet.close();
    shop.open();
  } else if (view === 'cabinet') {
    shop.close();
    cabinet.open();
  } else {
    shop.close();
    cabinet.close();
  }
}

// ボタン操作
btnOpenShop.addEventListener('click', () => {
  sound.unlock();
  sound.playUiClick();
  setView('shop');
});

btnOpenCabinet.addEventListener('click', () => {
  sound.unlock();
  sound.playUiClick();
  setView('cabinet');
});

soundBtn.addEventListener('click', () => {
  sound.unlock();
  state.soundOn = !state.soundOn;
  sound.setMuted(!state.soundOn);
  syncSoundUI();
  saveState(state);
  if (state.soundOn) {
    sound.playUiClick();
    if (currentView === 'main' && pachi.rushRemaining > 0) {
      sound.startRushLoop();
    }
  }
});

// 初回タップで AudioContext をアンロック
window.addEventListener(
  'pointerdown',
  () => {
    sound.unlock();
  },
  { passive: true }
);

// ダブルタップズーム抑止
let lastTouchEnd = 0;
document.addEventListener(
  'touchend',
  (e) => {
    const now = Date.now();
    if (now - lastTouchEnd <= 300) {
      e.preventDefault();
    }
    lastTouchEnd = now;
  },
  { passive: false }
);

// リサイズ＆初回シート生成
function handleResize() {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  wrap.resize(vw, vh);
  if (fxCanvas) {
    fxCanvas.width = Math.round(vw * dpr);
    fxCanvas.height = Math.round(vh * dpr);
    fxCanvas.style.width = `${vw}px`;
    fxCanvas.style.height = `${vh}px`;
  }
}
handleResize();
pachi.seedSheet();
window.addEventListener('resize', handleResize);

// デバッグ機能（?debug=1 時のみキーボード 1:カットイン 2:リーチ 3:RUSH 4:キリン柄 5:ガセ 6:新台入替）
if (IS_DEBUG) {
  window.addEventListener('keydown', (e) => {
    if (currentView !== 'main') return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === '1') {
      sound.unlock();
      pachi.debugTriggerCutin();
    } else if (e.key === '2') {
      sound.unlock();
      pachi.debugTriggerReach();
    } else if (e.key === '3') {
      sound.unlock();
      pachi.debugTriggerRush();
    } else if (e.key === '4') {
      sound.unlock();
      pachi.debugTriggerKirin();
    } else if (e.key === '5') {
      sound.unlock();
      pachi.debugTriggerGase();
    } else if (e.key === '6') {
      sound.unlock();
      wrap.setNewMachine(true);
      pachi.seedSheet({ isNewMachine: true });
      pachi.activateNewMachine();
      pachi.showAnnouncement('本日は新台入替でございます！');
    }
  });
}

// 60fps メインループ
let lastTime = performance.now();
function loop(now) {
  const dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
  lastTime = now;

  updateCoinRoll(dt);

  if (currentView === 'main') {
    wrap.update(dt);
    pachi.update(dt);
    wrap.render();
    if (fxCtx && fxCanvas) {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      fxCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      fxCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      pachi.renderCoins(fxCtx);
    }
  }

  window.requestAnimationFrame(loop);
}
window.requestAnimationFrame(loop);
