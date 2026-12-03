// 第2夜「自販機」ゲーム本体（状態・操作・保存・下をさぐる・図鑑・リサイクル・隠しネタ）
(function () {
  "use strict";

  const COINS = [500, 100, 50, 10];
  const MAX_STAMINA = 3;
  const STAMINA_REGEN_MS = 10 * 60 * 1000; // 10分
  const FORGOTTEN_CHANGE_MS = 30 * 60 * 1000; // 30分
  const SELL_PRICES = { 1: 10, 2: 30, 3: 60, 4: 150 };
  const RARITY_LABELS = { 1: "ふつう", 2: "ちょいレア", 3: "レア", 4: "激レア" };

  // --- 安全な Sound ラッパー（sound.js 未配置でも落ちない） ---
  let soundBooted = false;
  function safeSound(fnName) {
    try {
      if (window.Sound && typeof window.Sound[fnName] === "function") {
        const args = Array.prototype.slice.call(arguments, 1);
        return window.Sound[fnName].apply(window.Sound, args);
      }
    } catch (_) {
      // 音声失敗は無視して続行
    }
    return undefined;
  }

  function ensureSoundInit() {
    if (soundBooted) return;
    soundBooted = true;
    safeSound("init");
    safeSound("setMuted", state.muted);
    if (!state.muted) {
      safeSound("hum", true);
    }
  }

  // --- 安全な localStorage（キーはすべて jihanki. 始まり・try/catch） ---
  function storageGet(key, fallback) {
    try {
      const raw = window.localStorage.getItem("jihanki." + key);
      if (raw === null || raw === undefined) return fallback;
      return JSON.parse(raw);
    } catch (_) {
      return fallback;
    }
  }

  function storageSet(key, value) {
    try {
      window.localStorage.setItem("jihanki." + key, JSON.stringify(value));
    } catch (_) {
      // 保存できなくても遊べる
    }
  }

  function storageClearAll() {
    try {
      const keys = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (k && k.startsWith("jihanki.")) keys.push(k);
      }
      keys.forEach((k) => window.localStorage.removeItem(k));
    } catch (_) {}
  }

  // --- ハッシュ & 決定論的乱数 ---
  function fnv1a(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
  }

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

  // --- 硬貨ユーティリティ ---
  function emptyCoins() {
    return { 500: 0, 100: 0, 50: 0, 10: 0 };
  }

  function sumCoins(obj) {
    if (!obj) return 0;
    return (obj[500] || 0) * 500 + (obj[100] || 0) * 100 + (obj[50] || 0) * 50 + (obj[10] || 0) * 10;
  }

  function amountToCoins(amount) {
    let rem = Math.max(0, Math.floor(amount / 10) * 10);
    const out = emptyCoins();
    for (const d of COINS) {
      out[d] = Math.floor(rem / d);
      rem %= d;
    }
    return out;
  }

  function addCoins(target, delta) {
    for (const d of COINS) {
      target[d] = (target[d] || 0) + (delta[d] || 0);
    }
  }

  function getItemsList() {
    return Array.isArray(window.ITEMS) ? window.ITEMS : [];
  }

  function getItemById(id) {
    return getItemsList().find((it) => it && it.id === id) || null;
  }

  // --- ゲーム状態 ---
  function createDefaultState() {
    return {
      wallet: { 500: 0, 100: 1, 50: 0, 10: 3 }, // 初期130円
      inserted: 0,
      changeTray: emptyCoins(),
      forgottenChange: false,
      collection: {},
      inventory: [],
      pending: null, // { itemId, isNew }
      freePick: false,
      stats: { bought: 0, searches: 0, wins: 0, knocks: 0, recycled: 0 },
      stamina: { count: MAX_STAMINA, lastTick: Date.now() },
      lastCell: "cell-default",
      visitedCells: ["cell-default"],
      geoAllowed: false,
      lastVisit: Date.now(),
      muted: false
    };
  }

  function loadState() {
    const def = createDefaultState();
    const wallet = storageGet("wallet", null);
    const inserted = storageGet("inserted", 0);
    const changeTray = storageGet("changeTray", null);
    const forgottenChange = storageGet("forgottenChange", false);
    const collection = storageGet("collection", {});
    const inventory = storageGet("inventory", []);
    const pending = storageGet("pending", null);
    const freePick = storageGet("freePick", false);
    const stats = storageGet("stats", def.stats);
    const stamina = storageGet("stamina", def.stamina);
    const lastCell = storageGet("lastCell", def.lastCell);
    const visitedCells = storageGet("visitedCells", def.visitedCells);
    const geoAllowed = storageGet("geoAllowed", false);
    const lastVisit = storageGet("lastVisit", Date.now());
    const muted = storageGet("muted", false);

    return {
      wallet: wallet && typeof wallet === "object" ? Object.assign(emptyCoins(), wallet) : def.wallet,
      inserted: typeof inserted === "number" && inserted >= 0 ? inserted : 0,
      changeTray: changeTray && typeof changeTray === "object" ? Object.assign(emptyCoins(), changeTray) : emptyCoins(),
      forgottenChange: Boolean(forgottenChange),
      collection: collection && typeof collection === "object" ? collection : {},
      inventory: Array.isArray(inventory) ? inventory : [],
      pending: pending && pending.itemId ? pending : null,
      freePick: Boolean(freePick),
      stats: Object.assign({}, def.stats, stats || {}),
      stamina: stamina && typeof stamina.count === "number" ? stamina : def.stamina,
      lastCell: typeof lastCell === "string" ? lastCell : def.lastCell,
      visitedCells: Array.isArray(visitedCells) && visitedCells.length ? visitedCells : def.visitedCells,
      geoAllowed: Boolean(geoAllowed),
      lastVisit: typeof lastVisit === "number" ? lastVisit : Date.now(),
      muted: Boolean(muted)
    };
  }

  function saveState() {
    storageSet("wallet", state.wallet);
    storageSet("inserted", state.inserted);
    storageSet("changeTray", state.changeTray);
    storageSet("forgottenChange", state.forgottenChange);
    storageSet("collection", state.collection);
    storageSet("inventory", state.inventory);
    storageSet("pending", state.pending);
    storageSet("freePick", state.freePick);
    storageSet("stats", state.stats);
    storageSet("stamina", state.stamina);
    storageSet("lastCell", state.lastCell);
    storageSet("visitedCells", state.visitedCells);
    storageSet("geoAllowed", state.geoAllowed);
    storageSet("lastVisit", Date.now());
    storageSet("muted", state.muted);
  }

  let state = loadState();
  let machineRefs = null;
  let lineup = [];
  let ledDisplayValue = state.inserted;
  let ledTimer = null;
  let rouletteRunning = false;
  let purchaseBusy = false;
  let debugForceWin = false;
  let debugForceNearMiss = false;
  let debugForceReceipt = false;
  let rouletteTimers = [];

  // 隠しネタ用ランタイム状態
  let emptyLeverStreak = 0;
  let emptyLeverResetTimer = null;
  let emptyLeverRestoreTimer = null;
  let knockTimestamps = [];
  let cameraLockedUntil = 0;
  let cameraUnlockTimer = null;
  let catHideTimer = null;
  let toastTimer = null;

  // --- DOM参照 ---
  const dom = {
    scene: document.getElementById("scene"),
    dawnWhisper: document.getElementById("dawn-whisper"),
    btnMute: document.getElementById("btn-mute"),
    iconSoundOn: document.querySelector(".icon-sound-on"),
    iconSoundOff: document.querySelector(".icon-sound-off"),
    mothLayer: document.getElementById("moth-layer"),
    machineMount: document.getElementById("machine-mount"),
    recycleBox: document.getElementById("recycle-box"),
    recycleBadge: document.getElementById("recycle-badge"),
    catWalker: document.getElementById("cat-walker"),
    btnCrouch: document.getElementById("btn-crouch"),
    crouchDots: document.getElementById("crouch-stamina-dots"),
    walletPanel: document.getElementById("wallet-panel"),
    walletTotal: document.getElementById("wallet-total"),
    walletCoins: document.getElementById("wallet-coins"),
    dragCoin: document.getElementById("drag-coin"),
    btnZukan: document.getElementById("btn-zukan"),
    zukanCount: document.getElementById("zukan-count"),
    btnBag: document.getElementById("btn-bag"),
    bagCount: document.getElementById("bag-count"),
    toast: document.getElementById("toast"),
    // 商品カード（商品規格書）
    modalCard: document.getElementById("modal-card"),
    cardDocCode: document.getElementById("card-doc-code"),
    cardNewBadge: document.getElementById("card-new-badge"),
    cardDrinkMount: document.getElementById("card-drink-mount"),
    cardTemp: document.getElementById("card-temp"),
    cardRarity: document.getElementById("card-rarity"),
    cardRarityText: document.getElementById("card-rarity-text"),
    cardGenre: document.getElementById("card-genre"),
    cardTitle: document.getElementById("card-title"),
    cardCopy: document.getElementById("card-copy"),
    cardSpecName: document.getElementById("card-spec-name"),
    cardVolume: document.getElementById("card-volume"),
    cardPrice: document.getElementById("card-price"),
    cardStorage: document.getElementById("card-storage"),
    cardNutritionBody: document.getElementById("card-nutrition-body"),
    cardDesc: document.getElementById("card-desc"),
    cardIngredients: document.getElementById("card-ingredients-text"),
    cardActions: document.getElementById("card-actions"),
    btnCardRecycle: document.getElementById("btn-card-recycle"),
    btnCardKeep: document.getElementById("btn-card-keep"),
    // 下をさぐる（全画面没入ビュー）
    modalUnder: document.getElementById("modal-under"),
    btnUnderClose: document.getElementById("btn-under-close"),
    underStaminaSlots: document.getElementById("under-stamina-slots"),
    underStaminaTimer: document.getElementById("under-stamina-timer"),
    underGap: document.getElementById("under-gap"),
    underGlints: document.getElementById("under-glints"),
    underDustCanvas: document.getElementById("under-dust-canvas"),
    underDustLayer: document.getElementById("under-dust-layer"),
    underFlashlight: document.getElementById("under-flashlight"),
    underProgressFill: document.getElementById("under-progress-fill"),
    underPrompt: document.getElementById("under-prompt"),
    underResult: document.getElementById("under-result"),
    underResultVisual: document.getElementById("under-result-visual"),
    underResultCard: document.getElementById("under-result-card"),
    underResultKind: document.getElementById("under-result-kind"),
    underResultText: document.getElementById("under-result-text"),
    underResultSub: document.getElementById("under-result-sub"),
    btnGeoSearch: document.getElementById("btn-geo-search"),
    geoStatus: document.getElementById("geo-status"),
    // 図鑑
    modalZukan: document.getElementById("modal-zukan"),
    btnZukanClose: document.getElementById("btn-zukan-close"),
    zukanTitleBadge: document.getElementById("zukan-title-badge"),
    statCollected: document.getElementById("stat-collected"),
    statMachines: document.getElementById("stat-machines"),
    statSearches: document.getElementById("stat-searches"),
    statWins: document.getElementById("stat-wins"),
    zukanSort: document.getElementById("zukan-sort"),
    zukanFilter: document.getElementById("zukan-filter"),
    zukanGrid: document.getElementById("zukan-grid"),
    // リサイクル
    modalRecycle: document.getElementById("modal-recycle"),
    btnRecycleClose: document.getElementById("btn-recycle-close"),
    recycleList: document.getElementById("recycle-list"),
    btnRecycleAll: document.getElementById("btn-recycle-all"),
    // デバッグ
    debugBar: document.getElementById("debug-bar")
  };

  // --- トースト通知 ---
  function showToast(message, duration) {
    if (!dom.toast) return;
    dom.toast.textContent = message;
    dom.toast.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      dom.toast.hidden = true;
    }, duration || 2400);
  }

  // --- 時間帯の雰囲気と蛾の数を設定 ---
  function applyTimeAtmosphere() {
    const h = new Date().getHours();
    let mode = "night";
    let mothCount = 3;
    if (h >= 0 && h <= 4) {
      mode = "late";
      mothCount = 5;
    } else if (h >= 5 && h <= 7) {
      mode = "dawn";
      mothCount = 2;
    }
    dom.scene.setAttribute("data-time", mode);
    dom.dawnWhisper.hidden = mode !== "dawn";
    if (window.Machine) {
      window.Machine.startMoths(dom.mothLayer, mothCount);
    }
  }

  // --- ラインナップ生成（6時間ごと × 場所マス目IDで決定論的） ---
  function buildLineup() {
    const items = getItemsList();
    if (items.length === 0) return [];

    const now = new Date();
    const dateKey = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
    const slot6h = Math.floor(now.getHours() / 6);
    const seed = fnv1a(`${dateKey}|${slot6h}|${state.lastCell}`);
    const rand = mulberry32(seed);

    const weights = { 1: 45, 2: 30, 3: 14, 4: 3 };
    const picked = [];
    const usedIds = new Set();
    let r4Count = 0;

    // まず130円以下で買える商品を最低3本確保（初期130円で必ず買えるように）
    const affordable = items.filter((it) => (it.price || 120) <= 130);
    const affCopy = affordable.slice();
    while (picked.length < 3 && affCopy.length > 0) {
      const idx = Math.floor(rand() * affCopy.length);
      const chosen = affCopy.splice(idx, 1)[0];
      if (!usedIds.has(chosen.id)) {
        usedIds.add(chosen.id);
        picked.push(chosen);
        if (chosen.rarity === 4) r4Count++;
      }
    }

    // 残り14本をレア度重み付きで選ぶ（17本 + なにが出るかな缶1本 = 18本）
    let guard = 0;
    while (picked.length < 17 && guard < 300) {
      guard++;
      const pool = items.filter((it) => {
        if (usedIds.has(it.id) && usedIds.size < items.length) return false;
        if (it.rarity === 4 && r4Count >= 1) return false;
        return true;
      });
      const activePool = pool.length > 0 ? pool : items;
      let totalW = 0;
      for (const it of activePool) totalW += weights[it.rarity] || 20;
      let roll = rand() * totalW;
      let chosen = activePool[0];
      for (const it of activePool) {
        roll -= weights[it.rarity] || 20;
        if (roll <= 0) {
          chosen = it;
          break;
        }
      }
      usedIds.add(chosen.id);
      if (chosen.rarity === 4) r4Count++;
      picked.push(chosen);
    }

    // 冷たいを上段〜中段、温かいを下段寄りに自然整列（日本の自販機らしさ）
    const coldItems = picked.filter((it) => it.temp !== "hot");
    const hotItems = picked.filter((it) => it.temp === "hot");
    const ordered = coldItems.concat(hotItems).slice(0, 17);

    const slots = ordered.map((item) => ({
      item,
      price: item.price || 120,
      isMystery: false,
      soldOut: false
    }));

    // 18本のうち1本を「？」なにが出るかな缶にする（2段目右端付近に配置）
    const mysteryPos = Math.min(11, slots.length);
    slots.splice(mysteryPos, 0, {
      item: {
        id: "__mystery__",
        name: "なにが出るかな缶",
        type: "can",
        temp: "cold",
        price: 120,
        colors: ["#27222b", "#f7d66d", "#ffe27a"],
        pattern: "stripe"
      },
      price: 120,
      isMystery: true,
      soldOut: false
    });

    // 売切を1〜2本つける（ただし130円以下の買える本数が2本以上残るようにする）
    const soldOutCount = rand() < 0.5 ? 1 : 2;
    let marked = 0;
    let tries = 0;
    while (marked < soldOutCount && tries < 40) {
      tries++;
      const idx = Math.floor(rand() * slots.length);
      const s = slots[idx];
      if (!s || s.isMystery || s.soldOut) continue;
      const affordableLeft = slots.filter((x, i) => i !== idx && !x.soldOut && !x.isMystery && x.price <= 130).length;
      if (s.price <= 130 && affordableLeft < 2) continue;
      s.soldOut = true;
      marked++;
    }

    return slots;
  }

  // --- 自販機の描画＆更新 ---
  function mountMachine() {
    lineup = buildLineup();
    machineRefs = window.Machine.renderMachine(dom.machineMount, lineup, {
      onBuy: handleBuySlot,
      onReturnLever: handleReturnLever,
      onTapCoinSlot: handleInsertLargestCoin,
      onOpenChute: handleOpenChute,
      onCollectChange: handleCollectChange,
      onKnockMachine: handleKnockMachine
    });
    ledDisplayValue = state.inserted;
    window.Machine.setSevenSeg(machineRefs.amountSeg, formatAmount(state.inserted));
    window.Machine.setSevenSeg(machineRefs.rouletteSeg, state.freePick ? "7777" : "----");
    if (state.freePick) {
      machineRefs.rouletteBox.classList.add("is-win");
      machineRefs.cabinet.classList.add("is-jackpot");
    }
    if (Date.now() < cameraLockedUntil) {
      machineRefs.cameraPlate.classList.add("is-alert");
    }
    refreshAllUI();
  }

  function formatAmount(val) {
    return String(Math.max(0, Math.min(9999, Math.floor(val)))).padStart(4, " ");
  }

  function animateAmountLED(target) {
    if (!machineRefs) return;
    if (ledTimer) {
      clearInterval(ledTimer);
      ledTimer = null;
    }
    const goal = Math.max(0, Math.min(9999, Math.floor(target)));
    if (ledDisplayValue === goal) {
      window.Machine.setSevenSeg(machineRefs.amountSeg, formatAmount(goal));
      return;
    }
    const diff = goal - ledDisplayValue;
    const stepSize = Math.abs(diff) >= 200 ? 50 : 10;
    const dir = diff > 0 ? 1 : -1;

    ledTimer = setInterval(() => {
      ledDisplayValue += dir * stepSize;
      if ((dir > 0 && ledDisplayValue >= goal) || (dir < 0 && ledDisplayValue <= goal)) {
        ledDisplayValue = goal;
        clearInterval(ledTimer);
        ledTimer = null;
      }
      window.Machine.setSevenSeg(machineRefs.amountSeg, formatAmount(ledDisplayValue));
    }, 24);
  }

  // --- 全UI同期 ---
  function refreshAllUI() {
    syncStamina();

    if (machineRefs) {
      window.Machine.updateButtons(machineRefs, state.inserted, state.freePick, Boolean(state.pending));
      const pendingItem = state.pending ? getItemById(state.pending.itemId) : null;
      window.Machine.updateChute(machineRefs, pendingItem);
      window.Machine.updateReturnCup(machineRefs, state.changeTray, state.forgottenChange);
    }

    renderWallet();
    renderCrouchDots();
    renderBadges();
    renderMuteUI();
  }

  function renderMuteUI() {
    dom.btnMute.setAttribute("aria-pressed", String(state.muted));
    dom.iconSoundOn.hidden = state.muted;
    dom.iconSoundOff.hidden = !state.muted;
  }

  function renderBadges() {
    const ownedCount = Object.keys(state.collection).length;
    const totalCount = getItemsList().length;
    dom.zukanCount.textContent = `${ownedCount}/${totalCount}`;

    const invCount = state.inventory.length;
    dom.bagCount.textContent = String(invCount);
    dom.recycleBadge.textContent = String(invCount);
    dom.recycleBadge.hidden = invCount === 0;
  }

  function renderCrouchDots() {
    dom.crouchDots.innerHTML = "";
    for (let i = 0; i < MAX_STAMINA; i++) {
      const dot = document.createElement("span");
      dot.className = "crouch-dot" + (i < state.stamina.count ? " is-full" : "");
      dom.crouchDots.appendChild(dot);
    }
  }

  // --- 本物に近い日本の硬貨 SVG マークアップ生成 ---
  function createCoinSvg(denom) {
    if (denom === 10) {
      // 10円玉：赤銅色・縁にギザなし・控えめな月桂樹レリーフと小さめの硬貨書体
      return (
        `<svg class="coin-svg" viewBox="0 0 64 64" aria-hidden="true">` +
          `<circle cx="32" cy="32" r="30.5" fill="url(#coin-10-rim)"/>` +
          `<circle cx="32" cy="32" r="28" fill="url(#coin-10-face)" stroke="#4c200d" stroke-width="0.9"/>` +
          `<circle cx="32" cy="32" r="25.2" fill="none" stroke="#e5a77e" stroke-width="0.7" opacity="0.42"/>` +
          `<circle cx="32" cy="32" r="23.5" fill="none" stroke="#53230e" stroke-width="0.8" opacity="0.45"/>` +
          `<path d="M13,34 C12,24 18,15 26,13 M51,34 C52,24 46,15 38,13" fill="none" stroke="#4f220e" stroke-width="1.3" stroke-dasharray="2.4 2.2" opacity="0.42"/>` +
          `<path d="M18,47 C24,52 40,52 46,47" fill="none" stroke="#e4a67c" stroke-width="0.9" stroke-dasharray="2 2.2" opacity="0.35"/>` +
          `<text x="32" y="38.5" text-anchor="middle" class="coin-svg-num c10-num">10</text>` +
          `<text x="32" y="19.5" text-anchor="middle" class="coin-svg-sub c10-sub">日本国</text>` +
        `</svg>`
      );
    }
    if (denom === 50) {
      // 50円玉：穴あき銀・細かいギザ縁・中央は透過マスクで背景が見える
      return (
        `<svg class="coin-svg" viewBox="0 0 64 64" aria-hidden="true">` +
          `<g mask="url(#coin-50-hole-mask)">` +
            `<circle cx="32" cy="32" r="30.5" fill="#707782"/>` +
            `<circle cx="32" cy="32" r="30.1" fill="none" stroke="#e4e8ee" stroke-width="1.4" stroke-dasharray="1.5 1.65" opacity="0.78"/>` +
            `<circle cx="32" cy="32" r="28.2" fill="url(#coin-50-face)" stroke="#4f555f" stroke-width="0.8"/>` +
            `<circle cx="32" cy="32" r="25.4" fill="none" stroke="#ffffff" stroke-width="0.7" opacity="0.48"/>` +
            `<path d="M11,32 C11,22 17,15 22,13 M53,32 C53,22 47,15 42,13" fill="none" stroke="#5d646f" stroke-width="1.1" stroke-dasharray="1.8 2" opacity="0.4"/>` +
            `<text x="32" y="19.5" text-anchor="middle" class="coin-svg-num c50-num">50</text>` +
            `<text x="32" y="51.5" text-anchor="middle" class="coin-svg-sub c50-sub">五十円</text>` +
          `</g>` +
          `<circle cx="32" cy="32" r="9.6" fill="none" stroke="#585e68" stroke-width="1.6"/>` +
          `<circle cx="32" cy="32" r="10.8" fill="none" stroke="#f0f3f7" stroke-width="0.7" opacity="0.55"/>` +
        `</svg>`
      );
    }
    if (denom === 100) {
      // 100円玉：銀・はっきりしたギザ縁・控えめな桜輪レリーフ
      return (
        `<svg class="coin-svg" viewBox="0 0 64 64" aria-hidden="true">` +
          `<circle cx="32" cy="32" r="30.8" fill="#676e78"/>` +
          `<circle cx="32" cy="32" r="30.2" fill="none" stroke="#eef2f6" stroke-width="1.7" stroke-dasharray="1.45 1.55" opacity="0.88"/>` +
          `<circle cx="32" cy="32" r="28.2" fill="url(#coin-100-face)" stroke="#525862" stroke-width="0.9"/>` +
          `<circle cx="32" cy="32" r="25.5" fill="none" stroke="#ffffff" stroke-width="0.75" opacity="0.52"/>` +
          `<circle cx="32" cy="32" r="23.4" fill="none" stroke="#5c636e" stroke-width="0.7" stroke-dasharray="3.2 2.4" opacity="0.38"/>` +
          `<text x="32" y="38.2" text-anchor="middle" class="coin-svg-num c100-num">100</text>` +
          `<text x="32" y="19" text-anchor="middle" class="coin-svg-sub c100-sub">日本国</text>` +
        `</svg>`
      );
    }
    // 500円玉：バイカラー（外周は淡い金色・内周は銀白色の2色）＋ギザ縁
    return (
      `<svg class="coin-svg" viewBox="0 0 64 64" aria-hidden="true">` +
        `<circle cx="32" cy="32" r="30.8" fill="#705d28"/>` +
        `<circle cx="32" cy="32" r="30.2" fill="none" stroke="#f3e5b2" stroke-width="1.7" stroke-dasharray="1.4 1.5" opacity="0.86"/>` +
        `<circle cx="32" cy="32" r="28.4" fill="url(#coin-500-outer)" stroke="#5c4c20" stroke-width="0.8"/>` +
        `<circle cx="32" cy="32" r="25.8" fill="none" stroke="#fff3c9" stroke-width="0.65" opacity="0.48"/>` +
        `<circle cx="32" cy="32" r="20.4" fill="url(#coin-500-inner)" stroke="#6d6449" stroke-width="1.15"/>` +
        `<circle cx="32" cy="32" r="19.2" fill="none" stroke="#ffffff" stroke-width="0.6" opacity="0.52"/>` +
        `<text x="32" y="37.8" text-anchor="middle" class="coin-svg-num c500-num">500</text>` +
        `<text x="32" y="18.2" text-anchor="middle" class="coin-svg-sub c500-sub">日本国</text>` +
        `<text x="32" y="50.8" text-anchor="middle" class="coin-svg-sub c500-sub">五百円</text>` +
      `</svg>`
    );
  }

  // --- 財布描画 & 硬貨ドラッグ/タップ（Pointer Events） ---
  function renderWallet() {
    const total = sumCoins(state.wallet);
    dom.walletTotal.textContent = `${total}円`;
    dom.walletCoins.innerHTML = "";

    if (total === 0) {
      const empty = document.createElement("div");
      empty.className = "wallet-empty-msg";
      empty.textContent = "小銭がない……自販機の下をさぐるか、あきかんを売ろう";
      dom.walletCoins.appendChild(empty);
      return;
    }

    for (const denom of COINS) {
      const count = state.wallet[denom] || 0;
      const stack = document.createElement("div");
      stack.className = "coin-stack" + (count <= 0 ? " is-empty" : "");

      const coinBtn = document.createElement("button");
      coinBtn.type = "button";
      coinBtn.className = `jp-coin coin-${denom}`;
      coinBtn.disabled = count <= 0;
      coinBtn.setAttribute("aria-label", `${denom}円玉（残り${count}枚）`);
      coinBtn.innerHTML = createCoinSvg(denom);

      if (count > 0) {
        bindCoinPointer(coinBtn, denom);
      }

      const cnt = document.createElement("span");
      cnt.className = "coin-count";
      cnt.textContent = `×${count}`;

      stack.appendChild(coinBtn);
      stack.appendChild(cnt);
      dom.walletCoins.appendChild(stack);
    }
  }

  function bindCoinPointer(coinEl, denom) {
    coinEl.addEventListener("pointerdown", (e) => {
      if (e.button && e.button !== 0) return;
      ensureSoundInit();
      e.preventDefault();
      coinEl.setPointerCapture(e.pointerId);

      const startX = e.clientX;
      const startY = e.clientY;
      let isDragging = false;
      let overSlot = false;

      function getSlotRect() {
        return machineRefs && machineRefs.coinSlot
          ? machineRefs.coinSlot.getBoundingClientRect()
          : null;
      }

      function isNearCoinSlot(x, y) {
        const r = getSlotRect();
        if (!r) return false;
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        const dist = Math.hypot(x - cx, y - cy);
        return dist < 74;
      }

      function onMove(ev) {
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        if (!isDragging && Math.hypot(dx, dy) > 8) {
          isDragging = true;
          dom.dragCoin.hidden = false;
          dom.dragCoin.className = "drag-coin";
          dom.dragCoin.innerHTML = `<div class="jp-coin coin-${denom}">${createCoinSvg(denom)}</div>`;
        }
        if (isDragging) {
          dom.dragCoin.style.left = ev.clientX + "px";
          dom.dragCoin.style.top = ev.clientY + "px";
          overSlot = isNearCoinSlot(ev.clientX, ev.clientY);
          if (machineRefs && machineRefs.coinSlot) {
            machineRefs.coinSlot.classList.toggle("is-drop-target", overSlot);
          }
        }
      }

      function cleanup() {
        coinEl.removeEventListener("pointermove", onMove);
        coinEl.removeEventListener("pointerup", onUp);
        coinEl.removeEventListener("pointercancel", onCancel);
        if (machineRefs && machineRefs.coinSlot) {
          machineRefs.coinSlot.classList.remove("is-drop-target");
        }
      }

      function onUp(ev) {
        cleanup();
        if (!isDragging) {
          // タップ投入
          insertCoinFromPoint(denom, ev.clientX, ev.clientY);
          return;
        }
        if (overSlot) {
          suckCoinIntoSlot(denom);
        } else {
          dom.dragCoin.hidden = true;
        }
      }

      function onCancel() {
        cleanup();
        dom.dragCoin.hidden = true;
      }

      coinEl.addEventListener("pointermove", onMove);
      coinEl.addEventListener("pointerup", onUp);
      coinEl.addEventListener("pointercancel", onCancel);
    });
  }

  function handleInsertLargestCoin() {
    ensureSoundInit();
    for (const d of COINS) {
      if ((state.wallet[d] || 0) > 0) {
        const r = dom.walletPanel.getBoundingClientRect();
        insertCoinFromPoint(d, r.left + r.width / 2, r.top + 30);
        return;
      }
    }
    showToast("財布に小銭が入っていません");
  }

  function insertCoinFromPoint(denom, x, y) {
    if ((state.wallet[denom] || 0) <= 0) return;
    if (state.inserted + denom > 9990) {
      showToast("これ以上は入りません");
      return;
    }
    dom.dragCoin.hidden = false;
    dom.dragCoin.className = "drag-coin";
    dom.dragCoin.innerHTML = `<div class="jp-coin coin-${denom}">${createCoinSvg(denom)}</div>`;
    dom.dragCoin.style.left = x + "px";
    dom.dragCoin.style.top = y + "px";
    // 次フレームで投入口へ吸い込み
    requestAnimationFrame(() => {
      suckCoinIntoSlot(denom);
    });
  }

  function suckCoinIntoSlot(denom) {
    if ((state.wallet[denom] || 0) <= 0) {
      dom.dragCoin.hidden = true;
      return;
    }
    if (state.inserted + denom > 9990) {
      dom.dragCoin.hidden = true;
      showToast("これ以上は入りません");
      return;
    }

    const r = machineRefs && machineRefs.coinSlot
      ? machineRefs.coinSlot.getBoundingClientRect()
      : { left: window.innerWidth / 2, top: 200, width: 34, height: 34 };

    dom.dragCoin.classList.add("is-sucking");
    dom.dragCoin.style.left = (r.left + r.width / 2) + "px";
    dom.dragCoin.style.top = (r.top + r.height / 2) + "px";

    if (machineRefs && machineRefs.coinSlot) {
      machineRefs.coinSlot.classList.add("is-swallow");
      setTimeout(() => machineRefs.coinSlot.classList.remove("is-swallow"), 240);
    }

    state.wallet[denom] -= 1;
    state.inserted += denom;
    emptyLeverStreak = 0;
    if (emptyLeverRestoreTimer) {
      clearTimeout(emptyLeverRestoreTimer);
      emptyLeverRestoreTimer = null;
    }
    safeSound("coin", denom);
    saveState();

    setTimeout(() => {
      dom.dragCoin.hidden = true;
      dom.dragCoin.classList.remove("is-sucking");
    }, 200);

    animateAmountLED(state.inserted);
    refreshAllUI();
  }

  // --- 商品購入フロー ---
  function handleBuySlot(slotIdx) {
    ensureSoundInit();
    if (purchaseBusy) return;
    const slot = lineup[slotIdx];
    if (!slot) return;

    if (slot.soldOut) {
      safeSound("button");
      showToast("売り切れです");
      return;
    }

    if (state.pending) {
      showToast("先に取り出し口の商品を取ってください");
      if (machineRefs) {
        machineRefs.chuteBtn.classList.add("has-item");
      }
      return;
    }

    const isFree = state.freePick;
    if (!isFree && state.inserted < slot.price) {
      safeSound("button");
      showToast(`あと ${slot.price - state.inserted}円 足りません`);
      return;
    }

    purchaseBusy = true;
    safeSound("button");

    // 実際に落ちる商品を決定（なにが出るかな缶なら未入手優先で全商品から抽選）
    let actualItem = slot.item;
    if (slot.isMystery) {
      actualItem = pickMysteryItem();
    }
    if (!actualItem) {
      purchaseBusy = false;
      return;
    }

    if (isFree) {
      state.freePick = false;
      if (machineRefs) {
        machineRefs.rouletteBox.classList.remove("is-win", "is-win-blink", "is-reach", "is-near-miss");
        machineRefs.cabinet.classList.remove("is-jackpot");
        window.Machine.setSevenSeg(machineRefs.rouletteSeg, "----");
      }
    } else {
      const changeAmount = state.inserted - slot.price;
      state.inserted = 0;
      animateAmountLED(0);
      if (changeAmount > 0) {
        setTimeout(() => {
          addCoins(state.changeTray, amountToCoins(changeAmount));
          state.forgottenChange = false;
          safeSound("change");
          saveState();
          if (machineRefs) window.Machine.updateReturnCup(machineRefs, state.changeTray);
        }, 260);
      }
    }

    const isNew = !state.collection[actualItem.id];
    state.collection[actualItem.id] = (state.collection[actualItem.id] || 0) + 1;
    state.stats.bought = (state.stats.bought || 0) + 1;

    if (machineRefs) {
      window.Machine.updateButtons(machineRefs, state.inserted, state.freePick, true);
    }

    // 落下までのリアルな間（ゴトン…ガコン！）
    setTimeout(() => {
      safeSound("drop");
      if (machineRefs) {
        machineRefs.cabinet.classList.remove("shake-drop");
        void machineRefs.cabinet.offsetWidth;
        machineRefs.cabinet.classList.add("shake-drop");
      }

      state.pending = { itemId: actualItem.id, isNew };
      saveState();
      refreshAllUI();

      safeSound("speak", "ありがとうございました");
      purchaseBusy = false;

      // 通常購入なら当たりルーレットを回す
      if (!isFree) {
        runRoulette();
      }
    }, 380);
  }

  function pickMysteryItem() {
    const items = getItemsList();
    if (items.length === 0) return null;
    const unowned = items.filter((it) => !state.collection[it.id]);
    // 75%の確率で未入手から抽選
    const pool = (unowned.length > 0 && Math.random() < 0.75) ? unowned : items;
    return pool[Math.floor(Math.random() * pool.length)];
  }

  // --- 当たりルーレット（7セグ4桁・確率1/20・外れの1/3で惜しい演出） ---
  function clearRouletteTimers() {
    while (rouletteTimers.length) {
      clearTimeout(rouletteTimers.pop());
    }
  }

  function runRoulette() {
    if (!machineRefs || rouletteRunning) return;
    clearRouletteTimers();
    rouletteRunning = true;
    const refs = machineRefs;
    refs.rouletteBox.classList.remove("is-win", "is-win-blink", "is-reach", "is-near-miss");
    refs.cabinet.classList.remove("is-jackpot");

    const isWin = debugForceWin || (!debugForceNearMiss && Math.random() < 0.05);
    const isNearMiss = !isWin && (debugForceNearMiss || Math.random() < (1 / 3));
    debugForceWin = false;
    debugForceNearMiss = false;

    const baseNum = Math.floor(Math.random() * 9) + 1; // 1〜9
    const baseDigit = String(baseNum);
    let finalDigits;

    if (isWin) {
      finalDigits = [baseDigit, baseDigit, baseDigit, baseDigit];
    } else if (isNearMiss) {
      // 最後の1桁だけ惜しく ±1〜±2 ずらす（例：7779, 7778, 3334）
      const offsets = [-2, -1, 1, 2];
      const delta = offsets[Math.floor(Math.random() * offsets.length)];
      const nearNum = (baseNum + delta + 10) % 10;
      const missDigit = nearNum === baseNum ? String((baseNum + 1) % 10) : String(nearNum);
      finalDigits = [baseDigit, baseDigit, baseDigit, missDigit];
    } else {
      finalDigits = [
        String(Math.floor(Math.random() * 10)),
        String(Math.floor(Math.random() * 10)),
        String(Math.floor(Math.random() * 10)),
        String(Math.floor(Math.random() * 10))
      ];
      // 通常外れでは先頭3桁が偶然そろわないようにする
      if (finalDigits[0] === finalDigits[1] && finalDigits[1] === finalDigits[2]) {
        finalDigits[2] = String((Number(finalDigits[2]) + 1 + Math.floor(Math.random() * 8)) % 10);
      }
      if (finalDigits[0] === finalDigits[1] && finalDigits[1] === finalDigits[2] && finalDigits[2] === finalDigits[3]) {
        finalDigits[3] = String((Number(finalDigits[3]) + 1) % 10);
      }
    }

    const isReach = isWin || isNearMiss;
    const lockDelays = isReach ? [420, 740, 1080, 1740] : [420, 740, 1060, 1380];
    const totalSpinMs = lockDelays[3];

    let locked = 0;
    let spinTick = 0;
    safeSound("roulette", totalSpinMs);

    const spinInterval = setInterval(() => {
      spinTick++;
      // リーチ中の最後の1桁は少しゆっくり回して焦らす
      if (isReach && locked === 3 && spinTick % 2 === 1) return;
      let disp = "";
      for (let i = 0; i < 4; i++) {
        disp += i < locked ? finalDigits[i] : String(Math.floor(Math.random() * 10));
      }
      window.Machine.setSevenSeg(refs.rouletteSeg, disp);
    }, 64);

    lockDelays.forEach((delay, idx) => {
      const tid = setTimeout(() => {
        locked = idx + 1;

        if (locked === 3 && isReach) {
          refs.rouletteBox.classList.add("is-reach");
          window.Machine.setSevenSeg(
            refs.rouletteSeg,
            finalDigits[0] + finalDigits[1] + finalDigits[2] + String(Math.floor(Math.random() * 10))
          );
        }

        if (locked === 4) {
          clearInterval(spinInterval);
          refs.rouletteBox.classList.remove("is-reach");
          window.Machine.setSevenSeg(refs.rouletteSeg, finalDigits.join(""));

          if (isWin) {
            // 1) 4桁そろって7セグ点滅
            refs.rouletteBox.classList.add("is-win-blink");

            // 2) 全ボタン点灯（ウェーブ点灯）
            const tButtons = setTimeout(() => {
              state.freePick = true;
              state.stats.wins = (state.stats.wins || 0) + 1;
              refs.rouletteBox.classList.remove("is-win-blink");
              refs.rouletteBox.classList.add("is-win");
              refs.cabinet.classList.add("is-jackpot");
              saveState();
              window.Machine.updateButtons(refs, state.inserted, state.freePick, Boolean(state.pending), { winWave: true });
              renderBadges();
            }, 520);
            rouletteTimers.push(tButtons);

            // 3) ファンファーレ＆お知らせ
            const tFanfare = setTimeout(() => {
              safeSound("fanfare");
              showToast("当たり！ もう1本えらべます", 3800);
              rouletteRunning = false;
            }, 840);
            rouletteTimers.push(tFanfare);

            // ファンファーレの後に音声アナウンス
            const tSpeak = setTimeout(() => {
              safeSound("speak", "当たりが出たらもう1本！");
            }, 1980);
            rouletteTimers.push(tSpeak);
          } else {
            rouletteRunning = false;
            if (isNearMiss) {
              refs.rouletteBox.classList.add("is-near-miss");
              const tClear = setTimeout(() => {
                refs.rouletteBox.classList.remove("is-near-miss");
              }, 1100);
              rouletteTimers.push(tClear);
            }
          }
        }
      }, delay);
      rouletteTimers.push(tid);
    });
  }

  // --- 取り出し口フラップを開けて商品カードを見る ---
  let currentCardItem = null;
  let currentCardReadOnly = false;

  function handleOpenChute() {
    ensureSoundInit();
    if (!state.pending) {
      safeSound("flap");
      showToast("取り出し口は空です");
      return;
    }

    const pending = state.pending;
    const item = getItemById(pending.itemId);
    safeSound("flap");

    if (machineRefs) {
      machineRefs.chuteBtn.classList.add("is-open");
    }

    setTimeout(() => {
      state.pending = null;
      if (item) {
        state.inventory.push(item.id);
      }
      saveState();
      refreshAllUI();
      if (item) {
        openItemCard(item, { isNew: pending.isNew, readOnly: false });
      }
    }, 200);
  }

  // --- 商品規格書：保存方法・名称・栄養成分表示（id決定論的） ---
  const STORAGE_METHODS = [
    "直射日光と月曜日を避けて常温で保存してください。",
    "高温多湿および正論を避けて保存してください。",
    "直射日光・湿気・急な予定変更を避けて保存。",
    "開栓後は気持ちが冷めないうちにお早めにお飲みください。",
    "暗所にて、誰にも見られないよう静かに保存してください。",
    "冷凍禁止。深夜2時の思いつきでの再加熱はお控えください。",
    "高温および締切直前の焦りを避けて保存してください。",
    "直射日光と「まあいいか」の積み重ねを避けて常温保存。",
    "凍らせないでください。缶のまま過去を振り返らないでください。",
    "涼しい場所で保存し、よく振ってから諦めずにお飲みください。",
    "湿気・直射日光・既読のつかない夜を避けて保存。",
    "開封後は冷蔵庫に入れず、心の隅でそっと保管してください。",
    "高温多湿を避け、できれば休日の前夜に開栓してください。",
    "直射日光を避け、目覚まし時計の近くには置かないでください。"
  ];

  const COMMON_INGREDIENTS = new Set([
    "砂糖", "食塩", "牛乳", "生乳", "乳製品", "果糖ぶどう糖液糖", "ぶどう糖果糖液糖",
    "はちみつ", "大豆", "米", "米麹", "紅茶", "烏龍茶", "玄米茶", "緑茶", "ほうじ茶",
    "麦茶", "コーヒー", "珈琲", "小豆", "ジャスミン茶葉", "茶葉", "焙煎大麦", "黒豆",
    "海塩", "りんご果汁", "みかん果汁", "レモン果汁", "ライチ果汁", "グレープフルーツ果汁",
    "ぶどう果汁", "もも果汁", "オレンジ果汁", "ゆず果汁", "デキストリン", "水", "炭酸水",
    "ココアパウダー", "脱脂粉乳", "クリーム", "植物油脂", "オリゴ糖", "黒糖", "抹茶",
    "生姜", "しょうが", "昆布", "かつお節", "味噌", "醤油", "トマト果汁", "にんじん",
    "乳酸菌飲料", "発酵乳", "はっ酵乳", "乳等を主要原料とする食品", "ぶどう糖", "食酢",
    "コーンスープ", "とうもろこし", "たまねぎ", "酵母エキス", "麦芽", "ホップ", "カカオマス"
  ]);

  function getSpecCategoryName(item) {
    if (item.type === "pack") return "清涼飲料水（紙パック詰）";
    if (item.type === "bottle") return "清涼飲料水（瓶詰）";
    if (item.type === "pet") return "清涼飲料水（PET）";
    return item.temp === "hot" ? "コーヒー・嗜好飲料（加温）" : "清涼飲料水（缶詰）";
  }

  function buildStorageMethod(item) {
    const h = fnv1a(String(item.id || item.name) + "|storage");
    return STORAGE_METHODS[h % STORAGE_METHODS.length];
  }

  function buildNutritionRows(item) {
    const rand = mulberry32(fnv1a(String(item.id || item.name) + "|nutr"));
    const kcal = Math.floor(rand() * 201); // 0〜200kcal
    const rows = [{ label: "エネルギー", value: `${kcal}kcal` }];

    // 原材料名から「／」より前のメイン成分を切り出し、産地括弧を外す
    const rawIng = String(item.ingredients || "");
    const beforeSlash = rawIng.split(/[／/]/)[0] || "";
    const parts = beforeSlash
      .split(/[、,・]/)
      .map((s) => s.replace(/（[^）]*）|\([^)]*\)/g, "").trim())
      .filter((s) => s.length >= 2);

    const quirky = parts.filter((p) => !COMMON_INGREDIENTS.has(p));
    const derivedName = item.name ? item.name.replace(/[（(][^）)]*[）)]/g, "").trim() : "";
    const derivedExtras = [];
    if (derivedName) {
      derivedExtras.push(derivedName.length <= 6 ? `${derivedName}エキス` : derivedName);
      derivedExtras.push(item.temp === "hot" ? "じんわり余韻" : "ひんやり後味");
    }
    const fallback = parts.filter((p) => COMMON_INGREDIENTS.has(p));

    // 謎成分を最優先に2〜3行選ぶ
    const desired = quirky.length >= 3 ? (rand() < 0.5 ? 2 : 3) : Math.max(2, Math.min(3, quirky.length + 1));
    const pool = quirky.concat(derivedExtras).concat(fallback);
    const picked = [];
    for (const p of pool) {
      if (picked.length >= desired) break;
      if (!picked.includes(p)) picked.push(p);
    }

    for (const name of picked) {
      const roll = rand();
      let valStr;
      if (roll < 0.52) {
        const g = (0.5 + rand() * 19.5).toFixed(rand() < 0.5 ? 1 : 0);
        valStr = `${g}g`;
      } else if (roll < 0.85) {
        const mg = Math.floor(15 + rand() * 480);
        valStr = `${mg}mg`;
      } else {
        const g = (20 + Math.floor(rand() * 160));
        valStr = `${g}g`;
      }
      rows.push({ label: name, value: valStr });
    }

    return rows;
  }

  function openItemCard(item, opts) {
    const options = opts || {};
    currentCardItem = item;
    currentCardReadOnly = Boolean(options.readOnly);

    if (dom.cardDocCode) {
      dom.cardDocCode.textContent = `No. N02-${String(item.id || "00").toUpperCase()}`;
    }
    dom.cardNewBadge.hidden = !options.isNew;
    dom.cardDrinkMount.innerHTML = "";
    dom.cardDrinkMount.appendChild(window.Machine.createDrinkElement(item, { size: "card" }));

    dom.cardTemp.className = "spec-temp " + (item.temp === "hot" ? "hot" : "cold");
    dom.cardTemp.textContent = item.temp === "hot" ? "温・あったか〜い" : "冷・つめた〜い";

    const r = item.rarity || 1;
    dom.cardRarity.className = `spec-hanko r${r}`;
    if (dom.cardRarityText) {
      dom.cardRarityText.textContent = RARITY_LABELS[r] || "ふつう";
    } else {
      dom.cardRarity.textContent = RARITY_LABELS[r] || "ふつう";
    }

    dom.cardGenre.textContent = item.genre || "";
    dom.cardGenre.hidden = !item.genre;

    dom.cardTitle.textContent = item.name || "";
    dom.cardCopy.textContent = item.copy ? `── ${item.copy}` : "";

    if (dom.cardSpecName) {
      dom.cardSpecName.textContent = `${item.name || ""}（${getSpecCategoryName(item)}）`;
    }
    dom.cardVolume.textContent = item.volume || "不明";
    dom.cardPrice.textContent = `${item.price || 120}円（税込）`;
    if (dom.cardStorage) {
      dom.cardStorage.textContent = buildStorageMethod(item);
    }
    dom.cardDesc.textContent = item.desc || "";
    dom.cardIngredients.textContent = item.ingredients || "ひみつ";

    if (dom.cardNutritionBody) {
      dom.cardNutritionBody.innerHTML = "";
      const nutrRows = buildNutritionRows(item);
      for (const row of nutrRows) {
        const tr = document.createElement("tr");
        const th = document.createElement("th");
        th.scope = "row";
        th.textContent = row.label;
        const td = document.createElement("td");
        td.textContent = row.value;
        tr.appendChild(th);
        tr.appendChild(td);
        dom.cardNutritionBody.appendChild(tr);
      }
    }

    if (currentCardReadOnly) {
      dom.btnCardRecycle.hidden = true;
      dom.btnCardKeep.textContent = "閉じる";
    } else {
      const sellVal = SELL_PRICES[r] || 10;
      dom.btnCardRecycle.hidden = false;
      dom.btnCardRecycle.textContent = `あきかん箱で売る（+${sellVal}円）`;
      dom.btnCardKeep.textContent = "ポケットにしまっておく";
    }

    dom.modalCard.hidden = false;
  }

  function closeItemCard() {
    dom.modalCard.hidden = true;
    currentCardItem = null;
  }

  // --- 返却レバー（＋空連打の隠しネタ） ---
  function handleReturnLever(btn) {
    ensureSoundInit();
    btn.classList.add("is-pulled");
    setTimeout(() => btn.classList.remove("is-pulled"), 180);

    if (state.inserted > 0) {
      const amt = state.inserted;
      state.inserted = 0;
      addCoins(state.changeTray, amountToCoins(amt));
      state.forgottenChange = false;
      emptyLeverStreak = 0;
      safeSound("change");
      saveState();
      animateAmountLED(0);
      refreshAllUI();
      showToast(`${amt}円 が返却口に戻りました`);
      return;
    }

    // 隠しネタ：空のまま連打すると「----」→「なにも入ってないよ」
    safeSound("find", "junk");
    emptyLeverStreak++;
    if (emptyLeverResetTimer) clearTimeout(emptyLeverResetTimer);
    emptyLeverResetTimer = setTimeout(() => {
      emptyLeverStreak = 0;
    }, 3200);

    if (emptyLeverStreak >= 3) {
      emptyLeverStreak = 0;
      if (emptyLeverRestoreTimer) {
        clearTimeout(emptyLeverRestoreTimer);
        emptyLeverRestoreTimer = null;
      }
      if (machineRefs) {
        window.Machine.setSevenSeg(machineRefs.amountSeg, "----");
        emptyLeverRestoreTimer = setTimeout(() => {
          emptyLeverRestoreTimer = null;
          if (state.inserted === 0 && machineRefs) {
            window.Machine.setSevenSeg(machineRefs.amountSeg, "   0");
          }
        }, 1300);
      }
      showToast("なにも入ってないよ");
    }
  }

  // --- 返却口の小銭を回収 ---
  function handleCollectChange() {
    ensureSoundInit();
    const total = sumCoins(state.changeTray);
    if (total <= 0) {
      showToast("返却口には何もない");
      return;
    }

    const wasForgotten = state.forgottenChange;
    addCoins(state.wallet, state.changeTray);
    state.changeTray = emptyCoins();
    state.forgottenChange = false;
    safeSound("find", "coin");
    saveState();
    refreshAllUI();

    if (wasForgotten) {
      showToast(`誰かの取り忘れ（${total}円）を財布に入れた`);
    } else {
      showToast(`${total}円 を財布に戻した`);
    }
  }

  // --- 30分以上ぶりで誰かの取り忘れチェック ---
  function checkForgottenChange(force) {
    const elapsed = Date.now() - (state.lastVisit || Date.now());
    let spawned = false;
    if (elapsed >= FORGOTTEN_CHANGE_MS && sumCoins(state.changeTray) === 0) {
      if (force || Math.random() < 0.45) {
        const table = [10, 10, 20, 50, 100];
        const amt = table[Math.floor(Math.random() * table.length)];
        addCoins(state.changeTray, amountToCoins(amt));
        state.forgottenChange = true;
        spawned = true;
      }
    }
    state.lastVisit = Date.now();
    saveState();
    return spawned;
  }

  // --- 隠しネタ：自販機をたたく ---
  function handleKnockMachine() {
    ensureSoundInit();
    const now = Date.now();
    if (now < cameraLockedUntil) {
      showToast("防犯カメラが作動中だ……そっとしておこう");
      return;
    }

    safeSound("knock");
    if (machineRefs) {
      machineRefs.cabinet.classList.remove("shake-knock");
      void machineRefs.cabinet.offsetWidth;
      machineRefs.cabinet.classList.add("shake-knock");
    }

    state.stats.knocks = (state.stats.knocks || 0) + 1;
    knockTimestamps = knockTimestamps.filter((t) => now - t < 10000);
    knockTimestamps.push(now);

    if (knockTimestamps.length >= 6) {
      knockTimestamps = [];
      cameraLockedUntil = now + 30000;
      if (machineRefs) machineRefs.cameraPlate.classList.add("is-alert");
      showToast("防犯カメラ作動中ランプが点いた！（30秒たたけません）", 3200);
      if (cameraUnlockTimer) clearTimeout(cameraUnlockTimer);
      cameraUnlockTimer = setTimeout(() => {
        if (machineRefs) machineRefs.cameraPlate.classList.remove("is-alert");
      }, 30000);
      saveState();
      return;
    }

    // 5%の確率で100円が返却口に落ちる
    if (Math.random() < 0.05) {
      addCoins(state.changeTray, { 100: 1 });
      safeSound("change");
      saveState();
      refreshAllUI();
      showToast("ガタン……返却口に100円が落ちてきた！");
    } else {
      saveState();
    }
  }

  // --- 隠しネタ：小銭ゼロのとき迷い猫が横切る ---
  function triggerStrayCat(force) {
    if (!dom.catWalker) return;
    if (!force) {
      const allMoney = sumCoins(state.wallet) + state.inserted + sumCoins(state.changeTray);
      if (allMoney > 0) return;
      if (!dom.modalCard.hidden || !dom.modalUnder.hidden || !dom.modalZukan.hidden || !dom.modalRecycle.hidden) return;
    }
    if (catHideTimer) {
      clearTimeout(catHideTimer);
      catHideTimer = null;
    }
    dom.catWalker.hidden = false;
    dom.catWalker.classList.remove("is-walking");
    void dom.catWalker.offsetWidth;
    dom.catWalker.classList.add("is-walking");
    catHideTimer = setTimeout(() => {
      catHideTimer = null;
      dom.catWalker.hidden = true;
      dom.catWalker.classList.remove("is-walking");
    }, 6700);
  }

  // --- 腕のホコリゲージ回復計算 ---
  function syncStamina() {
    const now = Date.now();
    if (state.stamina.count >= MAX_STAMINA) {
      state.stamina.count = MAX_STAMINA;
      state.stamina.lastTick = now;
      return;
    }
    const elapsed = now - (state.stamina.lastTick || now);
    if (elapsed >= STAMINA_REGEN_MS) {
      const gained = Math.floor(elapsed / STAMINA_REGEN_MS);
      state.stamina.count = Math.min(MAX_STAMINA, state.stamina.count + gained);
      if (state.stamina.count >= MAX_STAMINA) {
        state.stamina.lastTick = now;
      } else {
        state.stamina.lastTick += gained * STAMINA_REGEN_MS;
      }
      saveState();
    }
  }

  // --- 自販機の下をさぐる（全画面没入ビュー・Canvasほこり層・スマホライト） ---
  let underRubProgress = 0;
  let underLastRubSound = 0;
  let underTimerInterval = null;
  let underDustCtx = null;

  function setUnderFlashlight(clientX, clientY) {
    if (!dom.underFlashlight || !dom.underGap) return;
    const r = dom.underGap.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return;
    const x = Math.max(0, Math.min(r.width, clientX - r.left));
    const y = Math.max(0, Math.min(r.height, clientY - r.top));
    dom.underFlashlight.style.setProperty("--lx", x.toFixed(1) + "px");
    dom.underFlashlight.style.setProperty("--ly", y.toFixed(1) + "px");
  }

  function initUnderDustCanvas() {
    const canvas = dom.underDustCanvas;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(320, Math.floor(rect.width || window.innerWidth));
    const h = Math.max(240, Math.floor(rect.height || window.innerHeight * 0.78));
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    underDustCtx = ctx;

    ctx.globalCompositeOperation = "source-over";
    ctx.clearRect(0, 0, w, h);

    // ベースほこり膜（奥ほど濃く暗く、手前はうっすら灰茶のホコリ層）
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, "rgba(14, 13, 12, 0.78)");
    grad.addColorStop(0.28, "rgba(38, 35, 31, 0.62)");
    grad.addColorStop(0.68, "rgba(62, 58, 52, 0.38)");
    grad.addColorStop(1, "rgba(42, 40, 36, 0.22)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // 細かなホコリ粒・砂埃（高密度の極小粒で自然な埃のベールを作る）
    const count = Math.min(2600, Math.floor((w * h) / 260));
    for (let i = 0; i < count; i++) {
      const px = Math.random() * w;
      const py = Math.random() * h;
      const rw = 0.7 + Math.random() * 2.0;
      const rh = 0.6 + Math.random() * 1.6;
      const alpha = 0.06 + Math.random() * 0.18;
      const tone = 118 + Math.floor(Math.random() * 64);
      ctx.fillStyle = `rgba(${tone}, ${tone - 5}, ${tone - 12}, ${alpha.toFixed(2)})`;
      ctx.fillRect(px, py, rw, rh);
    }

    // 柔らかい不規則なほこりの溜まり（楕円っぽさを消すため極低不透明度の重なりで表現）
    for (let i = 0; i < 90; i++) {
      const cx = Math.random() * w;
      const cy = Math.random() * h * 0.88;
      const r = 14 + Math.random() * 34;
      const rg = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      rg.addColorStop(0, "rgba(136, 130, 118, 0.085)");
      rg.addColorStop(0.55, "rgba(128, 122, 110, 0.035)");
      rg.addColorStop(1, "rgba(128, 122, 110, 0)");
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // 細いほこり繊維のすじ
    ctx.strokeStyle = "rgba(168, 162, 150, 0.14)";
    ctx.lineWidth = 0.75;
    for (let i = 0; i < 85; i++) {
      const sx = Math.random() * w;
      const sy = Math.random() * h * 0.8;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(sx + (Math.random() - 0.5) * 24, sy + (Math.random() - 0.5) * 12, sx + (Math.random() - 0.5) * 34, sy + (Math.random() - 0.5) * 16);
      ctx.stroke();
    }
  }

  function eraseUnderDust(clientX, clientY, prevClientX, prevClientY) {
    const canvas = dom.underDustCanvas;
    if (!canvas || !underDustCtx) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const x1 = (clientX - rect.left) * scaleX;
    const y1 = (clientY - rect.top) * scaleY;
    const x0 = (prevClientX - rect.left) * scaleX;
    const y0 = (prevClientY - rect.top) * scaleY;

    const dist = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(1, Math.ceil(dist / 10));
    const brushR = Math.max(26, Math.min(46, Math.min(canvas.width, canvas.height) * 0.065));

    underDustCtx.save();
    underDustCtx.globalCompositeOperation = "destination-out";
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const bx = x0 + (x1 - x0) * t;
      const by = y0 + (y1 - y0) * t;
      const rg = underDustCtx.createRadialGradient(bx, by, brushR * 0.15, bx, by, brushR);
      rg.addColorStop(0, "rgba(0, 0, 0, 0.42)");
      rg.addColorStop(0.65, "rgba(0, 0, 0, 0.18)");
      rg.addColorStop(1, "rgba(0, 0, 0, 0)");
      underDustCtx.fillStyle = rg;
      underDustCtx.beginPath();
      underDustCtx.arc(bx, by, brushR, 0, Math.PI * 2);
      underDustCtx.fill();
    }
    underDustCtx.restore();
  }

  function openUnderModal() {
    ensureSoundInit();
    syncStamina();
    underRubProgress = 0;
    dom.underProgressFill.style.width = "0%";
    dom.underResult.hidden = true;
    dom.underResult.classList.remove("is-revealed");
    renderUnderGlints();
    renderUnderStamina();
    dom.modalUnder.hidden = false;

    requestAnimationFrame(() => {
      initUnderDustCanvas();
      if (dom.underGap) {
        const r = dom.underGap.getBoundingClientRect();
        setUnderFlashlight(r.left + r.width * 0.5, r.top + r.height * 0.56);
      }
    });

    if (underTimerInterval) clearInterval(underTimerInterval);
    underTimerInterval = setInterval(() => {
      syncStamina();
      renderUnderStamina();
      renderCrouchDots();
    }, 1000);
  }

  function closeUnderModal() {
    dom.modalUnder.hidden = true;
    if (underTimerInterval) {
      clearInterval(underTimerInterval);
      underTimerInterval = null;
    }
  }

  function renderUnderGlints() {
    dom.underGlints.innerHTML = "";
    const count = 3 + Math.floor(Math.random() * 2);
    for (let i = 0; i < count; i++) {
      const g = document.createElement("span");
      g.className = "under-glint";
      g.style.left = (16 + Math.random() * 68) + "%";
      g.style.top = (14 + Math.random() * 52) + "%";
      g.style.animationDelay = (Math.random() * 3.2).toFixed(2) + "s";
      dom.underGlints.appendChild(g);
    }
  }

  function renderUnderStamina() {
    dom.underStaminaSlots.innerHTML = "";
    for (let i = 0; i < MAX_STAMINA; i++) {
      const slot = document.createElement("span");
      slot.className = "stamina-slot" + (i < state.stamina.count ? " is-full" : "");
      dom.underStaminaSlots.appendChild(slot);
    }

    if (state.stamina.count >= MAX_STAMINA) {
      dom.underStaminaTimer.textContent = "3/3";
      dom.underPrompt.textContent = "すき間をこすってほこりを払う";
    } else {
      const remainMs = Math.max(0, STAMINA_REGEN_MS - (Date.now() - state.stamina.lastTick));
      const m = Math.floor(remainMs / 60000);
      const s = Math.floor((remainMs % 60000) / 1000);
      dom.underStaminaTimer.textContent = `${state.stamina.count}/3（+${m}:${String(s).padStart(2, "0")}）`;
      dom.underPrompt.textContent = state.stamina.count > 0
        ? "すき間をこすってほこりを払う"
        : "腕がホコリだらけ……時間回復か別地点へ";
    }
  }

  function bindUnderRubbing() {
    let dragging = false;
    let lastX = 0;
    let lastY = 0;

    dom.underGap.addEventListener("pointerdown", (e) => {
      ensureSoundInit();
      setUnderFlashlight(e.clientX, e.clientY);

      if (!dom.underResult.hidden) {
        dom.underResult.hidden = true;
        dom.underResult.classList.remove("is-revealed");
        underRubProgress = 0;
        dom.underProgressFill.style.width = "0%";
        renderUnderGlints();
        initUnderDustCanvas();
        return;
      }
      syncStamina();
      if (state.stamina.count <= 0) {
        showToast("腕のホコリゲージが空です（10分で1回復）");
        return;
      }
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      eraseUnderDust(e.clientX, e.clientY, e.clientX, e.clientY);
      dom.underGap.setPointerCapture(e.pointerId);
    });

    dom.underGap.addEventListener("pointermove", (e) => {
      setUnderFlashlight(e.clientX, e.clientY);
      if (!dragging) return;
      const dist = Math.hypot(e.clientX - lastX, e.clientY - lastY);
      if (dist < 2) return;

      eraseUnderDust(e.clientX, e.clientY, lastX, lastY);
      lastX = e.clientX;
      lastY = e.clientY;

      underRubProgress = Math.min(100, underRubProgress + dist * 0.22);
      dom.underProgressFill.style.width = underRubProgress.toFixed(1) + "%";

      const now = performance.now();
      if (now - underLastRubSound > 170) {
        underLastRubSound = now;
        safeSound("rub");
        spawnDustPuff(e.clientX, e.clientY);
      }

      if (underRubProgress >= 100) {
        dragging = false;
        completeUnderSearch();
      }
    });

    function endDrag() {
      dragging = false;
    }
    dom.underGap.addEventListener("pointerup", endDrag);
    dom.underGap.addEventListener("pointercancel", endDrag);

    window.addEventListener("resize", () => {
      if (!dom.modalUnder.hidden && dom.underResult.hidden) {
        initUnderDustCanvas();
      }
    });
  }

  function spawnDustPuff(clientX, clientY) {
    const r = dom.underGap.getBoundingClientRect();
    const puff = document.createElement("span");
    puff.className = "dust-puff";
    puff.style.left = (clientX - r.left) + "px";
    puff.style.top = (clientY - r.top) + "px";
    dom.underDustLayer.appendChild(puff);
    setTimeout(() => puff.remove(), 580);
  }

  function createJunkSvg(junkKey) {
    if (junkKey === "lint") {
      return (
        `<svg class="found-junk-svg" viewBox="0 0 110 84" aria-hidden="true">` +
          `<ellipse cx="55" cy="70" rx="34" ry="8" fill="rgba(0,0,0,0.55)"/>` +
          `<g fill="#9e998c">` +
            `<ellipse cx="54" cy="46" rx="28" ry="18"/>` +
            `<circle cx="36" cy="44" r="14" fill="#b3ae9f"/>` +
            `<circle cx="68" cy="42" r="15" fill="#898478"/>` +
            `<circle cx="52" cy="34" r="13" fill="#aba698"/>` +
            `<circle cx="62" cy="52" r="11" fill="#7c786d"/>` +
          `</g>` +
          `<path d="M22,42 Q40,26 58,34 M32,56 Q56,42 84,48 M42,26 Q60,36 74,28" fill="none" stroke="#c5c0b3" stroke-width="1.4" opacity="0.7"/>` +
        `</svg>`
      );
    }
    if (junkKey === "receipt") {
      return (
        `<svg class="found-junk-svg" viewBox="0 0 110 92" aria-hidden="true">` +
          `<ellipse cx="55" cy="80" rx="34" ry="7" fill="rgba(0,0,0,0.52)"/>` +
          `<g transform="rotate(-7 55 46)">` +
            `<polygon points="28,12 36,16 44,11 52,15 61,11 70,15 78,12 82,74 74,70 65,75 56,70 47,75 38,71 29,75" fill="#ebe4d2" stroke="#9b927d" stroke-width="1.2"/>` +
            `<polygon points="56,13 78,12 82,74 56,70" fill="#dcd4be" opacity="0.55"/>` +
            `<g stroke="#6c6659" stroke-width="1.4" opacity="0.55">` +
              `<line x1="36" y1="26" x2="72" y2="26"/>` +
              `<line x1="36" y1="35" x2="62" y2="35"/>` +
              `<line x1="36" y1="43" x2="68" y2="43"/>` +
              `<line x1="36" y1="53" x2="73" y2="53" stroke-dasharray="3 2"/>` +
              `<line x1="48" y1="62" x2="73" y2="62" stroke-width="2"/>` +
            `</g>` +
          `</g>` +
        `</svg>`
      );
    }
    if (junkKey === "button") {
      return (
        `<svg class="found-junk-svg" viewBox="0 0 96 96" aria-hidden="true">` +
          `<ellipse cx="48" cy="82" rx="28" ry="7" fill="rgba(0,0,0,0.55)"/>` +
          `<circle cx="48" cy="46" r="30" fill="#e6e1d3" stroke="#9e9785" stroke-width="2"/>` +
          `<circle cx="48" cy="46" r="24" fill="#f3efe4" stroke="#c8c1b0" stroke-width="1.4"/>` +
          `<circle cx="42" cy="40" r="3.2" fill="#2c2924"/>` +
          `<circle cx="54" cy="40" r="3.2" fill="#2c2924"/>` +
          `<circle cx="42" cy="52" r="3.2" fill="#2c2924"/>` +
          `<circle cx="54" cy="52" r="3.2" fill="#2c2924"/>` +
          `<path d="M42,40 L54,52 M54,40 L42,52 M54,52 Q66,60 72,54" fill="none" stroke="#c9c2b2" stroke-width="1.6" stroke-linecap="round"/>` +
        `</svg>`
      );
    }
    if (junkKey === "acorn") {
      return (
        `<svg class="found-junk-svg" viewBox="0 0 96 96" aria-hidden="true">` +
          `<ellipse cx="48" cy="80" rx="24" ry="6" fill="rgba(0,0,0,0.55)"/>` +
          `<g transform="rotate(18 48 48)">` +
            `<path d="M32,42 C30,66 40,76 48,79 C56,76 66,66 64,42 Z" fill="#8b5528" stroke="#4d2c12" stroke-width="1.4"/>` +
            `<path d="M41,45 C40,58 43,68 47,74" fill="none" stroke="#b97d49" stroke-width="3" opacity="0.45" stroke-linecap="round"/>` +
            `<path d="M27,42 C28,26 68,26 69,42 C60,46 36,46 27,42 Z" fill="#5b3e24" stroke="#362211" stroke-width="1.4"/>` +
            `<path d="M32,36 L64,36 M36,31 L60,31 M42,27 L42,43 M54,27 L54,43" stroke="#3e2815" stroke-width="1" opacity="0.65"/>` +
            `<path d="M48,28 C48,20 52,17 55,15" fill="none" stroke="#472f1a" stroke-width="3.2" stroke-linecap="round"/>` +
          `</g>` +
        `</svg>`
      );
    }
    if (junkKey === "hairpin") {
      return (
        `<svg class="found-junk-svg" viewBox="0 0 110 80" aria-hidden="true">` +
          `<ellipse cx="55" cy="64" rx="38" ry="6" fill="rgba(0,0,0,0.52)"/>` +
          `<g transform="rotate(-14 55 40)">` +
            `<path d="M18,34 L82,34 C91,34 91,46 82,46 L68,46 L61,41 L53,47 L45,42 L36,47 L22,45" fill="none" stroke="#3b3634" stroke-width="4.2" stroke-linecap="round" stroke-linejoin="round"/>` +
            `<path d="M18,34 L82,34 C91,34 91,46 82,46 L68,46 L61,41 L53,47 L45,42 L36,47 L22,45" fill="none" stroke="#855a3c" stroke-width="1.4" stroke-dasharray="6 9" opacity="0.7"/>` +
          `</g>` +
        `</svg>`
      );
    }
    if (junkKey === "ticket") {
      return (
        `<svg class="found-junk-svg" viewBox="0 0 124 80" aria-hidden="true">` +
          `<ellipse cx="62" cy="70" rx="46" ry="6" fill="rgba(0,0,0,0.55)"/>` +
          `<g transform="rotate(-5 62 40)">` +
            `<path d="M14,16 L110,16 L110,33 A6,6 0 0,0 110,45 L110,62 L14,62 L14,45 A6,6 0 0,0 14,33 Z" fill="#cfc2a4" stroke="#7d7055" stroke-width="1.4"/>` +
            `<rect x="19" y="21" width="86" height="36" fill="none" stroke="#8a7c5f" stroke-width="0.9"/>` +
            `<line x1="82" y1="21" x2="82" y2="57" stroke="#8a7c5f" stroke-width="0.9" stroke-dasharray="2 2"/>` +
            `<text x="50" y="34" text-anchor="middle" font-size="8.5" font-weight="700" fill="#524938" opacity="0.72" letter-spacing="1.5">深夜 ⇄ ？？</text>` +
            `<text x="50" y="49" text-anchor="middle" font-size="7" fill="#635845" opacity="0.58">普通 ・ 140円区間</text>` +
            `<text x="94" y="42" text-anchor="middle" font-size="6.5" fill="#6b5e49" opacity="0.55">0412</text>` +
          `</g>` +
        `</svg>`
      );
    }
    // 知らない国の硬貨
    return (
      `<svg class="found-junk-svg" viewBox="0 0 96 96" aria-hidden="true">` +
        `<ellipse cx="48" cy="82" rx="28" ry="6.5" fill="rgba(0,0,0,0.55)"/>` +
        `<polygon points="48,14 70,22 79,44 70,66 48,74 26,66 17,44 26,22" fill="#8f866a" stroke="#4d4736" stroke-width="2"/>` +
        `<polygon points="48,19 66,26 73,44 66,62 48,69 30,62 23,44 30,26" fill="none" stroke="#d1c7a3" stroke-width="1.1" opacity="0.6"/>` +
        `<circle cx="48" cy="44" r="11" fill="none" stroke="#4c4635" stroke-width="1.6"/>` +
        `<path d="M48,33 L51,42 L60,44 L51,46 L48,55 L45,46 L36,44 L45,42 Z" fill="#59523e" opacity="0.72"/>` +
      `</svg>`
    );
  }

  // --- 感熱紙レシート生成（itemsからランダム2〜4品・合計・またのお越しを） ---
  const RECEIPT_FOOTNOTES = [
    "※このレシートは自販機からは出ません",
    "※自販機の下に落とさないでください",
    "※深夜の飲みすぎにご注意ください",
    "※お釣りの取り忘れにご注意ください",
    "※冷たいもの・熱いものにご注意ください"
  ];

  function buildThermalReceiptData() {
    const items = getItemsList();
    const count = 2 + Math.floor(Math.random() * 3); // 2〜4品
    const chosen = [];
    const used = new Set();

    if (items.length > 0) {
      let guard = 0;
      while (chosen.length < count && chosen.length < items.length && guard < 100) {
        guard++;
        const it = items[Math.floor(Math.random() * items.length)];
        if (!it || used.has(it.id)) continue;
        used.add(it.id);
        chosen.push(it);
      }
    } else {
      chosen.push(
        { name: "ぬるいやる気", price: 120 },
        { name: "月曜日の予備", price: 140 },
        { name: "言いそびれたありがとう", price: 130 }
      );
    }

    const lines = chosen.map((it) => {
      const qty = 1 + Math.floor(Math.random() * 3); // 1〜3
      const unit = it.price || 120;
      return { name: it.name, qty, unit, subtotal: unit * qty };
    });
    // 変な買い物感が出るよう、最低1品は ×2〜×4 にする
    if (lines.length > 0 && lines.every((l) => l.qty === 1)) {
      const idx = Math.floor(Math.random() * lines.length);
      lines[idx].qty = 2 + Math.floor(Math.random() * 3);
      lines[idx].subtotal = lines[idx].unit * lines[idx].qty;
    }

    const total = lines.reduce((acc, l) => acc + l.subtotal, 0);
    const tax = Math.floor((total * 8) / 108);
    const paidCandidates = [
      Math.ceil(total / 100) * 100,
      Math.ceil(total / 500) * 500,
      Math.ceil(total / 1000) * 1000
    ].filter((v) => v >= total);
    const paid = paidCandidates[Math.floor(Math.random() * paidCandidates.length)] || total;
    const change = paid - total;

    const daysAgo = 1 + Math.floor(Math.random() * 19);
    const dt = new Date(Date.now() - daysAgo * 86400000);
    const week = ["日", "月", "火", "水", "木", "金", "土"][dt.getDay()];
    const hh = String(Math.floor(Math.random() * 4)).padStart(2, "0"); // 00〜03時台
    const mm = String(Math.floor(Math.random() * 60)).padStart(2, "0");
    const dateStr = `${dt.getFullYear()}/${String(dt.getMonth() + 1).padStart(2, "0")}/${String(dt.getDate()).padStart(2, "0")}(${week}) ${hh}:${mm}`;
    const slipNo = String(100 + Math.floor(Math.random() * 8900)).padStart(4, "0");
    const footnote = RECEIPT_FOOTNOTES[Math.floor(Math.random() * RECEIPT_FOOTNOTES.length)];

    return { lines, total, tax, paid, change, dateStr, slipNo, footnote };
  }

  function createThermalReceiptHtml(data) {
    const zigPointsTop = "0,6 5,1 10,6 15,1 20,6 25,1 30,6 35,1 40,6 45,1 50,6 55,1 60,6 65,1 70,6 75,1 80,6 85,1 90,6 95,1 100,6 105,1 110,6 115,1 120,6 125,1 130,6 135,1 140,6 145,1 150,6 155,1 160,6 165,1 170,6 175,1 180,6 185,1 190,6 195,1 200,6 205,1 210,6 215,1 220,6 225,1 230,6 235,1 240,6 245,1 250,6 255,1 260,6 260,8 0,8";
    const zigPointsBot = "0,0 260,0 260,2 255,7 250,2 245,7 240,2 235,7 230,2 225,7 220,2 215,7 210,2 205,7 200,2 195,7 190,2 185,7 180,2 175,7 170,2 165,7 160,2 155,7 150,2 145,7 140,2 135,7 130,2 125,7 120,2 115,7 110,2 105,7 100,2 95,7 90,2 85,7 80,2 75,7 70,2 65,7 60,2 55,7 50,2 45,7 40,2 35,7 30,2 25,7 20,2 15,7 10,2 5,7 0,2";

    const rowsHtml = data.lines.map((l) => (
      `<div class="tr-item-row">` +
        `<span class="tr-item-name">${escapeHtml(l.name)}<span class="tr-item-qty"> ×${l.qty}</span></span>` +
        `<span class="tr-item-price">¥${l.subtotal}</span>` +
      `</div>`
    )).join("");

    return (
      `<div class="thermal-receipt-wrap">` +
        `<div class="thermal-receipt" aria-label="落ちていたレシート">` +
          `<svg class="tr-edge tr-edge-top" viewBox="0 0 260 8" preserveAspectRatio="none" aria-hidden="true"><polygon points="${zigPointsTop}" fill="#e9e6dc"/></svg>` +
          `<div class="tr-paper">` +
            `<div class="tr-crease" aria-hidden="true"></div>` +
            `<div class="tr-shop">` +
              `<div class="tr-shop-name">深夜飲料サービス(株)</div>` +
              `<div class="tr-shop-sub">路地裏自販機 N-02号機</div>` +
            `</div>` +
            `<div class="tr-rule"></div>` +
            `<div class="tr-meta">` +
              `<span>${escapeHtml(data.dateStr)}</span>` +
              `<span>#${escapeHtml(data.slipNo)}</span>` +
            `</div>` +
            `<div class="tr-doc-label">領 収 証（再発行不可）</div>` +
            `<div class="tr-rule"></div>` +
            `<div class="tr-items">${rowsHtml}</div>` +
            `<div class="tr-rule"></div>` +
            `<div class="tr-summary-row"><span>小計</span><span>¥${data.total}</span></div>` +
            `<div class="tr-summary-row tr-tax"><span>(内消費税等 8%)</span><span>¥${data.tax}</span></div>` +
            `<div class="tr-total-row"><span>合　計</span><span>¥${data.total}</span></div>` +
            `<div class="tr-rule"></div>` +
            `<div class="tr-summary-row"><span>お預り</span><span>¥${data.paid}</span></div>` +
            `<div class="tr-summary-row"><span>お釣り</span><span>¥${data.change}</span></div>` +
            `<div class="tr-rule"></div>` +
            `<div class="tr-closing">` +
              `<div class="tr-thanks">またのお越しを</div>` +
              `<div class="tr-note">${escapeHtml(data.footnote)}</div>` +
            `</div>` +
            `<div class="tr-barcode" aria-hidden="true"></div>` +
          `</div>` +
          `<svg class="tr-edge tr-edge-bot" viewBox="0 0 260 8" preserveAspectRatio="none" aria-hidden="true"><polygon points="${zigPointsBot}" fill="#d8d4c8"/></svg>` +
        `</div>` +
      `</div>`
    );
  }

  function rollUnderFind() {
    if (debugForceReceipt) {
      debugForceReceipt = false;
      return {
        kind: "junk",
        key: "receipt",
        title: "くしゃくしゃのレシート",
        sub: "うすい感熱紙がすこし丸まっていた。",
        receipt: buildThermalReceiptData()
      };
    }

    const r = Math.random();
    if (r < 0.31) return { kind: "coin", denom: 10, title: "10円玉を見つけた！", sub: "少し黒ずんでいるが、問題なく使える。" };
    if (r < 0.46) return { kind: "coin", denom: 50, title: "50円玉を見つけた！", sub: "穴のまわりにホコリが少し詰まっていた。" };
    if (r < 0.58) return { kind: "coin", denom: 100, title: "100円玉を見つけた！", sub: "暗がりでキラッと光っていた。ありがたい。" };
    if (r < 0.61) return { kind: "coin", denom: 500, title: "500円玉を見つけた！！", sub: "こんなところに落ちていたとは。今夜は運がいい。" };
    if (r < 0.72) {
      return {
        kind: "junk",
        key: "receipt",
        title: "くしゃくしゃのレシート",
        sub: "うすい感熱紙がすこし丸まっていた。",
        receipt: buildThermalReceiptData()
      };
    }

    // 変なゴミ・小物たち
    const junks = [
      { key: "lint", title: "ホコリのかたまり", sub: "ふわふわしている。そっと元に戻した。" },
      { key: "button", title: "シャツの白いボタン", sub: "糸が少しだけついたまま落ちていた。" },
      { key: "acorn", title: "乾いたドングリ", sub: "振るとかすかにカラカラ鳴る。" },
      { key: "hairpin", title: "曲がったヘアピン", sub: "少し錆びている。深夜の落とし物。" },
      { key: "ticket", title: "昔の硬券切符", sub: "駅名も日付もかすれて読めない。" },
      { key: "foreign", title: "知らない国の硬貨", sub: "自販機には入らなさそうな不思議な模様だ。" }
    ];
    const picked = junks[Math.floor(Math.random() * junks.length)];
    return Object.assign({ kind: "junk" }, picked);
  }

  function completeUnderSearch() {
    syncStamina();
    if (state.stamina.count <= 0) return;

    if (state.stamina.count === MAX_STAMINA) {
      state.stamina.lastTick = Date.now();
    }
    state.stamina.count = Math.max(0, state.stamina.count - 1);
    state.stats.searches = (state.stats.searches || 0) + 1;

    const found = rollUnderFind();
    safeSound("find", found.kind);

    dom.underResultVisual.innerHTML = "";
    const isReceipt = found.kind === "junk" && found.key === "receipt" && found.receipt;
    dom.underResult.classList.toggle("is-receipt", Boolean(isReceipt));

    if (isReceipt) {
      dom.underResultVisual.innerHTML = createThermalReceiptHtml(found.receipt);
      if (dom.underResultCard) dom.underResultCard.hidden = true;
    } else {
      if (dom.underResultCard) dom.underResultCard.hidden = false;
      if (found.kind === "coin") {
        addCoins(state.wallet, { [found.denom]: 1 });
        const coinEl = document.createElement("div");
        coinEl.className = `jp-coin coin-${found.denom} coin-found-large`;
        coinEl.innerHTML = createCoinSvg(found.denom);
        dom.underResultVisual.appendChild(coinEl);
        if (dom.underResultKind) dom.underResultKind.textContent = `拾得硬貨 +${found.denom}円`;
      } else {
        dom.underResultVisual.innerHTML = createJunkSvg(found.key);
        if (dom.underResultKind) dom.underResultKind.textContent = "足元拾得物";
      }
      dom.underResultText.textContent = found.title;
      dom.underResultSub.textContent = found.sub;
    }

    dom.underResult.hidden = false;
    dom.underResult.classList.remove("is-revealed");
    void dom.underResult.offsetWidth;
    dom.underResult.classList.add("is-revealed");

    saveState();
    renderUnderStamina();
    refreshAllUI();
  }

  // --- あいまいな位置情報（約500m四方に丸めてハッシュのみ保存・生座標は残さない） ---
  function requestFuzzyLocation(silent) {
    if (!navigator.geolocation) {
      if (!silent) dom.geoStatus.textContent = "この環境では位置情報が使えません。時間回復（10分）で普通に遊べます。";
      return;
    }

    if (!silent) {
      dom.geoStatus.textContent = "おおまかな場所を確認しています…";
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        // 取得直後に約500m四方（0.005度単位）へ切り捨て→ハッシュ化。元の緯度経度は一切保持しない。
        const cellId = "cell-" + fnv1a(
          Math.floor(pos.coords.latitude / 0.005) + ":" + Math.floor(pos.coords.longitude / 0.005)
        ).toString(16);

        state.geoAllowed = true;
        if (cellId !== state.lastCell) {
          state.lastCell = cellId;
          if (!state.visitedCells.includes(cellId)) {
            state.visitedCells.push(cellId);
          }
          state.stamina.count = MAX_STAMINA;
          state.stamina.lastTick = Date.now();
          saveState();
          mountMachine();
          renderUnderStamina();
          const msg = "ここは知らない自販機だ… 腕のホコリゲージが全回復し、品ぞろえも変わった！";
          dom.geoStatus.textContent = msg;
          showToast("ここは知らない自販機だ…（全回復）", 3200);
        } else {
          saveState();
          if (!silent) {
            dom.geoStatus.textContent = "さっきと同じ自販機みたいだ（約500m以上移動すると別の自販機になります）。";
          }
        }
      },
      () => {
        if (!silent) {
          dom.geoStatus.textContent = "位置情報は許可されませんでした。10分ごとの時間回復でそのまま遊べます。";
        }
      },
      {
        enableHighAccuracy: false,
        maximumAge: 10 * 60 * 1000,
        timeout: 10000
      }
    );
  }

  // --- あきかんリサイクルボックス（売却） ---
  function sellInventoryAt(invIndex) {
    const itemId = state.inventory[invIndex];
    const item = getItemById(itemId);
    if (!item) return 0;
    const reward = SELL_PRICES[item.rarity || 1] || 10;
    state.inventory.splice(invIndex, 1);
    addCoins(state.wallet, amountToCoins(reward));
    state.stats.recycled = (state.stats.recycled || 0) + 1;
    return reward;
  }

  function bumpRecycleBox() {
    dom.recycleBox.classList.remove("is-bump");
    void dom.recycleBox.offsetWidth;
    dom.recycleBox.classList.add("is-bump");
  }

  function openRecycleModal() {
    ensureSoundInit();
    renderRecycleList();
    dom.modalRecycle.hidden = false;
  }

  function closeRecycleModal() {
    dom.modalRecycle.hidden = true;
  }

  function renderRecycleList() {
    dom.recycleList.innerHTML = "";
    if (state.inventory.length === 0) {
      const empty = document.createElement("div");
      empty.className = "recycle-empty";
      empty.textContent = "いま持っている空き缶はありません。自販機で買ってからここへ入れよう。";
      dom.recycleList.appendChild(empty);
      dom.btnRecycleAll.hidden = true;
      return;
    }

    let totalReward = 0;
    state.inventory.forEach((itemId, idx) => {
      const item = getItemById(itemId);
      if (!item) return;
      const r = item.rarity || 1;
      const reward = SELL_PRICES[r] || 10;
      totalReward += reward;

      const row = document.createElement("div");
      row.className = "recycle-row";

      const thumb = document.createElement("div");
      thumb.className = "recycle-thumb";
      thumb.appendChild(window.Machine.createDrinkElement(item, { size: "mini" }));

      const info = document.createElement("div");
      info.className = "recycle-row-info";
      const code = String(item.id || "").toUpperCase();
      info.innerHTML =
        `<div class="recycle-row-name">${escapeHtml(item.name)}</div>` +
        `<div class="recycle-row-meta">` +
          `<span class="recycle-rarity-tag r${r}">${RARITY_LABELS[r] || "ふつう"}</span>` +
          `<span class="recycle-code">No.${escapeHtml(code)}</span>` +
        `</div>`;

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "recycle-sell-btn";
      btn.textContent = `換金 +${reward}円`;
      btn.addEventListener("click", () => {
        const gained = sellInventoryAt(idx);
        safeSound("coin", gained);
        bumpRecycleBox();
        saveState();
        refreshAllUI();
        renderRecycleList();
        showToast(`あきかんを入れて +${gained}円`);
      });

      row.appendChild(thumb);
      row.appendChild(info);
      row.appendChild(btn);
      dom.recycleList.appendChild(row);
    });

    dom.btnRecycleAll.hidden = false;
    dom.btnRecycleAll.textContent = `まとめて全部売る（+${totalReward}円）`;
  }

  // --- 図鑑 ---
  function getTitleForCount(owned, total) {
    if (total > 0 && owned >= total && total >= 20) return "自販機の神様";
    if (owned >= 100) return "深夜の収集家";
    if (owned >= 60) return "小銭の達人";
    if (owned >= 30) return "夜の目利き";
    if (owned >= 10) return "自販機の常連";
    return "通りすがり";
  }

  function populateZukanGenres() {
    const genres = Array.from(new Set(getItemsList().map((it) => it.genre).filter(Boolean)));
    dom.zukanFilter.innerHTML = `<option value="all">すべてのジャンル</option>`;
    genres.forEach((g) => {
      const opt = document.createElement("option");
      opt.value = g;
      opt.textContent = g;
      dom.zukanFilter.appendChild(opt);
    });
  }

  function openZukanModal() {
    ensureSoundInit();
    populateZukanGenres();
    renderZukan();
    dom.modalZukan.hidden = false;
  }

  function closeZukanModal() {
    dom.modalZukan.hidden = true;
  }

  function renderZukan() {
    const items = getItemsList();
    const ownedCount = items.filter((it) => Boolean(state.collection[it.id])).length;

    dom.statCollected.textContent = `${ownedCount}/${items.length}`;
    dom.statMachines.textContent = String(Math.max(1, state.visitedCells.length));
    dom.statSearches.textContent = String(state.stats.searches || 0);
    dom.statWins.textContent = String(state.stats.wins || 0);
    dom.zukanTitleBadge.textContent = `称号：${getTitleForCount(ownedCount, items.length)}`;

    const genre = dom.zukanFilter.value || "all";
    const sort = dom.zukanSort.value || "id";

    let list = items.slice();
    if (genre !== "all") {
      list = list.filter((it) => it.genre === genre);
    }

    if (sort === "rarity-desc") {
      list.sort((a, b) => (b.rarity || 1) - (a.rarity || 1));
    } else if (sort === "rarity-asc") {
      list.sort((a, b) => (a.rarity || 1) - (b.rarity || 1));
    } else if (sort === "genre") {
      list.sort((a, b) => String(a.genre || "").localeCompare(String(b.genre || ""), "ja"));
    } else if (sort === "owned") {
      list.sort((a, b) => (state.collection[b.id] ? 1 : 0) - (state.collection[a.id] ? 1 : 0));
    }

    dom.zukanGrid.innerHTML = "";
    if (list.length === 0) {
      dom.zukanGrid.innerHTML = `<div class="recycle-empty" style="grid-column:1/-1">まだ商品データがありません</div>`;
      return;
    }

    for (const item of list) {
      const owned = Boolean(state.collection[item.id]);
      const cell = document.createElement("button");
      cell.type = "button";
      cell.className = "zukan-cell" + (owned ? " is-owned" : "");

      const code = document.createElement("span");
      code.className = "zukan-cell-code";
      code.textContent = String(item.id || "").toUpperCase();
      cell.appendChild(code);

      if (owned) {
        const tilt = ((fnv1a(String(item.id)) % 15) - 7);
        const check = document.createElement("span");
        check.className = "ledger-check";
        check.setAttribute("aria-hidden", "true");
        check.style.transform = `rotate(${tilt}deg)`;
        check.innerHTML =
          `<svg viewBox="0 0 22 20" width="16" height="15">` +
            `<path d="M3.2,10.8 C5.5,13.6 7.4,15.8 8.8,17.2 C11.4,12.2 15.2,6.4 19.4,2.8" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>` +
          `</svg>`;
        cell.appendChild(check);
      }

      const drinkBox = document.createElement("div");
      drinkBox.className = "zukan-cell-drink";
      drinkBox.appendChild(window.Machine.createDrinkElement(item, { size: "mini", silhouette: !owned }));
      if (!owned) {
        const q = document.createElement("span");
        q.className = "zukan-q";
        q.textContent = "？";
        drinkBox.appendChild(q);
      }

      const name = document.createElement("div");
      name.className = "zukan-cell-name";
      name.textContent = owned ? item.name : "？？？";

      cell.appendChild(drinkBox);
      cell.appendChild(name);

      if (owned) {
        cell.addEventListener("click", () => {
          openItemCard(item, { isNew: false, readOnly: true });
        });
      }

      dom.zukanGrid.appendChild(cell);
    }
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // --- ?debug デバッグモード ---
  function initDebugBar() {
    const params = new URLSearchParams(window.location.search);
    if (!params.has("debug")) return;

    dom.debugBar.hidden = false;
    dom.debugBar.addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-debug]");
      if (!btn) return;
      ensureSoundInit();
      const act = btn.dataset.debug;

      if (act === "money") {
        addCoins(state.wallet, { 500: 1, 100: 2, 10: 3 });
        saveState();
        refreshAllUI();
        showToast("[DEBUG] 所持金を増やしました");
      } else if (act === "zero") {
        state.wallet = emptyCoins();
        state.inserted = 0;
        state.changeTray = emptyCoins();
        state.forgottenChange = false;
        animateAmountLED(0);
        saveState();
        refreshAllUI();
        showToast("[DEBUG] 小銭を0円にしました");
      } else if (act === "stamina") {
        state.stamina.count = MAX_STAMINA;
        state.stamina.lastTick = Date.now();
        saveState();
        refreshAllUI();
        if (!dom.modalUnder.hidden) renderUnderStamina();
        showToast("[DEBUG] ゲージ全回復");
      } else if (act === "zukan") {
        getItemsList().forEach((it) => {
          state.collection[it.id] = (state.collection[it.id] || 0) + 1;
        });
        saveState();
        refreshAllUI();
        if (!dom.modalZukan.hidden) renderZukan();
        showToast("[DEBUG] 図鑑を全開放しました");
      } else if (act === "win") {
        debugForceWin = true;
        debugForceNearMiss = false;
        showToast("[DEBUG] 次の購入でルーレットが当たります");
      } else if (act === "nearmiss") {
        debugForceNearMiss = true;
        debugForceWin = false;
        showToast("[DEBUG] 次の購入でルーレットが惜しく外れます");
      } else if (act === "receipt") {
        debugForceReceipt = true;
        state.stamina.count = Math.max(1, state.stamina.count);
        saveState();
        refreshAllUI();
        if (!dom.modalUnder.hidden) renderUnderStamina();
        showToast("[DEBUG] 次の探索で感熱紙レシートが出ます");
      } else if (act === "forgotten") {
        state.changeTray = emptyCoins();
        state.lastVisit = Date.now() - FORGOTTEN_CHANGE_MS - 60000;
        checkForgottenChange(true);
        refreshAllUI();
        showToast("[DEBUG] 30分ぶりの取り忘れ小銭を出現させました");
      } else if (act === "cat") {
        triggerStrayCat(true);
      } else if (act === "reset") {
        storageClearAll();
        state = createDefaultState();
        mountMachine();
        showToast("[DEBUG] セーブデータを初期化しました");
      }
    });
  }

  // --- イベントバインド ---
  function bindEvents() {
    // ミュート切替
    dom.btnMute.addEventListener("click", () => {
      ensureSoundInit();
      state.muted = !state.muted;
      safeSound("setMuted", state.muted);
      if (!state.muted) {
        safeSound("hum", true);
      } else {
        safeSound("hum", false);
      }
      saveState();
      renderMuteUI();
    });

    // 財布の空白部分タップでも一番大きい硬貨を投入
    dom.walletPanel.addEventListener("click", (e) => {
      if (e.target.closest(".jp-coin")) return;
      handleInsertLargestCoin();
    });

    // しゃがむ（下をさぐる）
    dom.btnCrouch.addEventListener("click", openUnderModal);
    dom.btnUnderClose.addEventListener("click", closeUnderModal);
    dom.modalUnder.addEventListener("click", (e) => {
      if (e.target === dom.modalUnder) closeUnderModal();
    });
    dom.btnGeoSearch.addEventListener("click", () => {
      ensureSoundInit();
      requestFuzzyLocation(false);
    });
    bindUnderRubbing();

    // 商品カード
    dom.btnCardRecycle.addEventListener("click", () => {
      if (!currentCardItem) return;
      const idx = state.inventory.lastIndexOf(currentCardItem.id);
      let gained = 0;
      if (idx !== -1) {
        gained = sellInventoryAt(idx);
      } else {
        gained = SELL_PRICES[currentCardItem.rarity || 1] || 10;
        addCoins(state.wallet, amountToCoins(gained));
      }
      safeSound("coin", gained);
      bumpRecycleBox();
      saveState();
      refreshAllUI();
      closeItemCard();
      showToast(`あきかん箱に入れて +${gained}円`);
    });

    dom.btnCardKeep.addEventListener("click", closeItemCard);
    dom.modalCard.addEventListener("click", (e) => {
      if (e.target === dom.modalCard) closeItemCard();
    });

    // 図鑑
    dom.btnZukan.addEventListener("click", openZukanModal);
    dom.btnZukanClose.addEventListener("click", closeZukanModal);
    dom.zukanSort.addEventListener("change", renderZukan);
    dom.zukanFilter.addEventListener("change", renderZukan);
    dom.modalZukan.addEventListener("click", (e) => {
      if (e.target === dom.modalZukan) closeZukanModal();
    });

    // あきかんリサイクルボックス
    dom.recycleBox.addEventListener("click", openRecycleModal);
    dom.btnBag.addEventListener("click", openRecycleModal);
    dom.btnRecycleClose.addEventListener("click", closeRecycleModal);
    dom.modalRecycle.addEventListener("click", (e) => {
      if (e.target === dom.modalRecycle) closeRecycleModal();
    });
    dom.btnRecycleAll.addEventListener("click", () => {
      let total = 0;
      while (state.inventory.length > 0) {
        total += sellInventoryAt(0);
      }
      if (total > 0) {
        safeSound("change");
        bumpRecycleBox();
        saveState();
        refreshAllUI();
        renderRecycleList();
        showToast(`まとめて売って +${total}円！`);
      }
    });

    // Escキーでモーダルを閉じる
    window.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      if (!dom.modalCard.hidden) closeItemCard();
      else if (!dom.modalUnder.hidden) closeUnderModal();
      else if (!dom.modalZukan.hidden) closeZukanModal();
      else if (!dom.modalRecycle.hidden) closeRecycleModal();
    });
  }

  // --- 初期化 ---
  function init() {
    applyTimeAtmosphere();
    const hadForgottenSpawn = checkForgottenChange(false);
    mountMachine();
    bindEvents();
    initDebugBar();
    if (hadForgottenSpawn) {
      setTimeout(() => {
        showToast("返却口に、誰かの取り忘れが光っている……", 3200);
      }, 450);
    }

    // 以前に位置情報を許可済みなら、ページを開いたときに静かに確認
    if (state.geoAllowed) {
      requestFuzzyLocation(true);
    }

    // 定期チェック（スタミナ回復＆小銭ゼロ時の迷い猫）
    setInterval(() => {
      syncStamina();
      renderCrouchDots();
    }, 15000);

    setInterval(() => {
      if (Math.random() < 0.35) {
        triggerStrayCat(false);
      }
    }, 18000);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
