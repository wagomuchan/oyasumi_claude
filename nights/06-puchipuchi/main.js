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

const shopScreenEl = document.getElementById('shop-screen');
const cabinetScreenEl = document.getElementById('cabinet-screen');

const pachiDom = {
  trayEl: document.getElementById('lower-tray'),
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

// アプリ状態
const state = loadState();
let currentView = 'main'; // 'main' | 'shop' | 'cabinet'
let toastTimer = null;
let coinBumpTimer = null;

// サウンド初期化
const sound = new PuchiSound();
sound.setMuted(!state.soundOn);

function syncSoundUI() {
  soundBtn.setAttribute('aria-pressed', state.soundOn ? 'true' : 'false');
}
syncSoundUI();

function syncHud({ bumpCoin = false } = {}) {
  const clamped = Math.min(99999, Math.max(0, state.coins));
  coinDigitsEl.textContent = String(clamped).padStart(5, '0');
  statPoppedEl.textContent = `通算 ${state.popped.toLocaleString('ja-JP')} プチ`;
  statSheetsEl.textContent = `${state.sheets.toLocaleString('ja-JP')}枚目`;

  const ownedCount = ITEMS.reduce((acc, it) => acc + (state.owned[it.id] ? 1 : 0), 0);
  cabinetBtnBadgeEl.textContent = `${ownedCount} / ${ITEMS.length} 点`;

  if (bumpCoin && segCounterEl) {
    segCounterEl.classList.add('is-bump');
    window.clearTimeout(coinBumpTimer);
    coinBumpTimer = window.setTimeout(() => {
      segCounterEl.classList.remove('is-bump');
    }, 180);
  }
}
syncHud();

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
    showSheetToast(`おかわり！（${state.sheets}枚目）`);
    if (pachi) {
      pachi.seedSheet();
      if (Math.random() < 0.45) {
        pachi.showAnnouncement('本日は新台入替（新しいシート）でございます');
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
  wrap.resize(window.innerWidth, window.innerHeight);
}
handleResize();
pachi.seedSheet();
window.addEventListener('resize', handleResize);

// 60fps メインループ
let lastTime = performance.now();
function loop(now) {
  const dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
  lastTime = now;

  if (currentView === 'main') {
    wrap.update(dt);
    pachi.update(dt);
    wrap.render((ctx) => {
      pachi.renderCoins(ctx);
    });
  }

  window.requestAnimationFrame(loop);
}
window.requestAnimationFrame(loop);
