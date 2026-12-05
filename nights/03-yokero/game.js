// 避けろ - メイン進行（一人称投影・ドラッグ操作・7種投げキッス・60秒進行・演出・診断書）
(function () {
  'use strict';

  const D = window.YDraw;
  const S = window.YSound;
  const A = window.YAteru;

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');

  const STORAGE_KEY = 'oyasumi_yokero_best_v1';
  const GOAL_TIME = 60.0;
  const MAX_X = 1.6;
  const MAX_Y = 1.0;
  const MAX_TILT = (4 * Math.PI) / 180; // 首かしげ最大 ±4°
  const OSSAN_BASE_Y = -0.36; // 顔の中心が画面高さ38〜42%に来るワールドY基準

  // 駅アナウンス文言
  const ANNOUNCE_LIST = [
    'まもなく 2番線に 電車がまいります',
    '黄色い線の内側で 投げキッスを お避けください',
    'ホーム上での 投げキッスは ご遠慮ください',
    '次の電車は 約30秒 遅れております（投げキッスの影響）'
  ];

  // ビューポート・紙キャッシュ
  let viewW = 390;
  let viewH = 844;
  let dpr = 1;
  let baseUnit = 390;
  let F = 860; // 焦点距離
  let paperCanvas = null;

  // 全体状態
  let mode = 'yokero'; // 'yokero' | 'ateru'
  let scene = 'title'; // 'title' | 'play' | 'over' | 'clear' | 'result'
  let globalTime = 0;
  let lastFrameTs = 0;
  let bestTime = loadBestTime();
  let ateruUnlocked = A ? A.isUnlocked() : false;
  let unlockAnimTimer = -1; // >=0 でタイトルの解放スタンプ演出を再生

  // 一人称プレイヤー＆カメラ
  let px = 0;
  let py = 0;
  let prevPx = 0;
  let prevPy = 0;
  let playerVx = 0;
  let playerVy = 0;
  let camX = 0;
  let camY = 0;
  let camTilt = 0;
  let shakeTime = 0;
  let shakeMag = 0;

  // 入力状態（トラックパッド方式・キーボード）
  let dragActive = false;
  let dragPointerId = null;
  let lastPtrX = 0;
  let lastPtrY = 0;
  let downX = 0;
  let downY = 0;
  let downTime = 0;
  let movedPx = 0;
  let pressingOssan = false;
  let keys = {};

  // プレイ進行状態
  let elapsed = 0;
  let hits = 0;
  let dodgedCount = 0;
  let hitParts = [];
  let lostToFinal = false;
  let totalMoveDist = 0;
  let idleTimer = 0;
  let invincibleTimer = 0;
  let hintTimer = 0;
  let hintAlpha = 1.0;
  let chime50Played = false;
  let finalTriggered = false;
  let clearedRun = false;
  let isNewBest = false;

  // アナウンス電光掲示板
  let tickerIdx = 0;
  let tickerOffset = 0;
  let tickerText = ANNOUNCE_LIST[0];

  // キスマーク・飛翔体・スカッ文字
  let kissMarks = [];
  let projectiles = [];
  let missTexts = [];
  let nextEntityId = 1;

  // おっさん状態
  let ossan = {
    x: 0,
    y: OSSAN_BASE_Y,
    z: 10,
    pose: 'idle', // idle | charge | throw | fistPump | coverFace | lunge | roll
    poseTimer: 0,
    nextAttackTimer: 1.0,
    chargeDuration: 0.8,
    chargeElapsed: 0,
    kissType: 'straight',
    rapidRemaining: 0,
    rapidDelay: 0,
    isWinking: false,
    isBlinking: false,
    blinkTimer: 2.5,
    shyAmount: 0,
    isConfused: false,
    puckered: false,
    lickPhase: 0,
    lickSoundTimer: 0,
    bubbleText: '',
    bubbleTimer: 0,
    humHandle: null,
    // 最終形態の突撃・転がり戻り用
    lungeTx: 0,
    lungeTy: 0,
    lungeStartX: 0,
    lungeStartY: 0,
    lungeAge: 0,
    lungeDur: 1.75,
    lungeJudged: false,
    rollAngle: 0,
    rollStartX: 0,
    // タイトル画面の練習アニメ用
    titlePracticeTimer: 2.6,
    titlePracticing: false
  };

  // ゲームオーバー演出状態
  let overTimer = 0;
  let overStampTimer = 0;
  let overBlackout = 0;

  // クリア演出状態（約7.3秒・a〜fの6段構成）
  let clearTimer = 0;
  let trainX = 0;
  let trainStarted = false;
  let trainPeekP = 0;
  let trainThrowP = 0;
  let trainSpeedAlpha = 0.4;
  let ossanGone = false;
  let towelOnBench = false;
  let finalKiss = null;
  let finalKissSpawned = false;
  let finalKissWhooshed = false;
  let hyuAge = -1;
  let chuAge = -1;
  let finalKissHitPlayed = false;
  let attendantPeek = 0;
  let dokiP = 0;
  let tunkuShown = false;
  let tunkuSoundPlayed = false;
  let loveAlpha = 0;
  let clearHudAlpha = 1;

  // 結果画面データ
  let resultData = null;

  // UIボタン矩形キャッシュ
  let uiRects = {
    muteBtn: { x: 0, y: 0, w: 42, h: 42 },
    backLink: { x: 10, y: 12, w: 132, h: 34 },
    titleLink: { x: 10, y: 14, w: 112, h: 34 },
    titleCx: 0,
    startBtn: { x: 0, y: 0, w: 220, h: 64 },
    ateruBtn: { x: 0, y: 0, w: 220, h: 64 },
    retryBtn: { x: 0, y: 0, w: 180, h: 52 },
    homeBtn: { x: 0, y: 0, w: 140, h: 52 }
  };

  // =========================================================================
  // ユーティリティ
  // =========================================================================
  function clamp(v, min, max) {
    return v < min ? min : (v > max ? max : v);
  }

  function hitRect(r, x, y) {
    return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
  }

  function loadBestTime() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const n = parseFloat(raw);
      return Number.isFinite(n) && n > 0 ? Math.min(GOAL_TIME, n) : 0;
    } catch (e) {
      return 0;
    }
  }

  function saveBestTime(t) {
    const clamped = Math.min(GOAL_TIME, Math.max(0, t));
    if (clamped > bestTime + 0.001) {
      bestTime = clamped;
      isNewBest = true;
      try {
        localStorage.setItem(STORAGE_KEY, clamped.toFixed(2));
      } catch (e) {}
    } else {
      isNewBest = false;
    }
  }

  function formatTimeDecimal(sec) {
    const s = Math.max(0, Math.min(GOAL_TIME, sec));
    const m = Math.floor(s / 60);
    const rem = s - m * 60;
    const whole = Math.floor(rem);
    const tenth = Math.floor((rem - whole) * 10);
    return String(m).padStart(2, '0') + ':' + String(whole).padStart(2, '0') + '.' + tenth;
  }

  function formatClock(sec) {
    const s = Math.max(0, Math.min(GOAL_TIME, Math.floor(sec)));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return String(m).padStart(2, '0') + ':' + String(rem).padStart(2, '0');
  }

  function getStage(sec) {
    if (sec < 10) return 0;
    if (sec < 25) return 1;
    if (sec < 40) return 2;
    if (sec < 50) return 3;
    return 4;
  }

  // 一人称投影（仕様の式そのまま）
  function project(x, y, z) {
    const safeZ = Math.max(0.08, z);
    const s = F / safeZ;
    return {
      x: viewW * 0.5 + (x - camX) * s,
      y: viewH * 0.5 + (y - camY) * s,
      scale: s
    };
  }

  // =========================================================================
  // リサイズ・UI配置
  // =========================================================================
  function isLandscapeTitle() {
    return viewW > viewH * 1.05;
  }

  function isMobileInput() {
    if (window.matchMedia) {
      if (window.matchMedia('(pointer: coarse)').matches) return true;
      if (window.matchMedia('(any-pointer: fine)').matches && viewW >= 600) return false;
    }
    if ('ontouchstart' in window || (navigator.maxTouchPoints && navigator.maxTouchPoints > 0)) {
      return true;
    }
    return viewW < 600 && viewW < viewH;
  }

  function getTitleCamX() {
    return isLandscapeTitle() ? -1.65 : 0;
  }

  function getKissMarkSize(isFinal) {
    // キスマーク幅を画面幅の35〜45%に収める（PC横長では高さ比でも過大にならないよう調整）
    const targetW = Math.min(viewW * (isFinal ? 0.44 : 0.39), viewH * 0.56);
    return targetW * 0.5;
  }

  function resize() {
    viewW = window.innerWidth || 390;
    viewH = window.innerHeight || 844;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(viewW * dpr);
    canvas.height = Math.round(viewH * dpr);
    canvas.style.width = viewW + 'px';
    canvas.style.height = viewH + 'px';

    // スマホ縦(390x844)：おっさんの胴幅が画面幅の60〜65%
    // PC横長(1280x800)：顔の直径が画面高さの22%程度
    const scale10 = Math.min(viewW * 0.285, viewH * 0.158);
    F = scale10 * 10;
    baseUnit = Math.min(viewW, viewH * 0.56);

    paperCanvas = D.createPaperTexture(viewW, viewH);
    updateUIRects();
    if (scene === 'title') {
      camX = getTitleCamX();
    }
  }

  function updateUIRects() {
    uiRects.muteBtn = { x: viewW - 54, y: 12, w: 42, h: 42 };
    uiRects.backLink = { x: 10, y: 14, w: 128, h: 34 };
    uiRects.titleLink = { x: 10, y: 14, w: 112, h: 34 };

    if (isLandscapeTitle()) {
      const leftCx = viewW * 0.27;
      uiRects.titleCx = leftCx;
      const gap = 14;
      const btnW = Math.min(176, viewW * 0.175);
      const btnH = 58;
      const totalW = btnW * 2 + gap;
      const btnY = Math.min(viewH - 96, Math.max(viewH * 0.77, 556));
      uiRects.startBtn = {
        x: leftCx - totalW * 0.5,
        y: btnY,
        w: btnW,
        h: btnH
      };
      uiRects.ateruBtn = {
        x: leftCx + gap * 0.5,
        y: btnY,
        w: btnW,
        h: btnH
      };
    } else {
      uiRects.titleCx = viewW * 0.5;
      const btnW = Math.min(230, viewW * 0.62);
      const btnH = 54;
      const gap = 12;
      const ateruY = Math.min(viewH - 84, viewH * 0.875);
      const startY = ateruY - btnH - gap;
      uiRects.startBtn = {
        x: viewW * 0.5 - btnW * 0.5,
        y: startY,
        w: btnW,
        h: btnH
      };
      uiRects.ateruBtn = {
        x: viewW * 0.5 - btnW * 0.5,
        y: ateruY,
        w: btnW,
        h: btnH
      };
    }

    const totalBtnW = Math.min(viewW - 32, 400);
    const gap = 12;
    const retryW = Math.round(totalBtnW * 0.56);
    const homeW = totalBtnW - retryW - gap;
    const bx = viewW * 0.5 - totalBtnW * 0.5;
    const by = viewH - 68;
    uiRects.retryBtn = { x: bx, y: by, w: retryW, h: 52 };
    uiRects.homeBtn = { x: bx + retryW + gap, y: by, w: homeW, h: 52 };
  }

  // =========================================================================
  // ゲームリセット・シーン遷移
  // =========================================================================
  function stopOssanHum() {
    if (ossan.humHandle) {
      ossan.humHandle.stop();
      ossan.humHandle = null;
    }
  }

  function resetPlayState(startT) {
    stopOssanHum();
    elapsed = clamp(startT || 0, 0, 59.5);
    hits = 0;
    dodgedCount = 0;
    hitParts = [];
    lostToFinal = false;
    totalMoveDist = 0;
    idleTimer = 0;
    invincibleTimer = 0;
    hintTimer = elapsed > 1 ? 99 : 0;
    hintAlpha = elapsed > 1 ? 0 : 1.0;
    chime50Played = elapsed >= 50;
    finalTriggered = false;
    clearedRun = false;
    isNewBest = false;

    px = 0;
    py = 0;
    prevPx = 0;
    prevPy = 0;
    playerVx = 0;
    playerVy = 0;
    camX = 0;
    camY = 0;
    camTilt = 0;
    shakeTime = 0;

    kissMarks = [];
    projectiles = [];
    missTexts = [];

    ossan.x = 0;
    ossan.y = OSSAN_BASE_Y;
    ossan.z = 10;
    ossan.pose = 'idle';
    ossan.poseTimer = 0;
    ossan.nextAttackTimer = elapsed >= 50 ? 0.35 : 0.85;
    ossan.chargeElapsed = 0;
    ossan.rapidRemaining = 0;
    ossan.isWinking = false;
    ossan.shyAmount = 0;
    ossan.isConfused = false;
    ossan.puckered = false;
    ossan.lickPhase = 0;
    ossan.bubbleText = '';
    ossan.bubbleTimer = 0;
    ossan.rollAngle = 0;

    tickerIdx = 0;
    tickerOffset = 0;
    tickerText = elapsed >= 50 ? '電車がまいります　電車がまいります' : ANNOUNCE_LIST[0];

    ossanGone = false;
    towelOnBench = false;
  }

  function startGame(startT) {
    mode = 'yokero';
    S.unlock();
    S.startAmbient();
    S.playStamp();
    resetPlayState(startT || 0);
    scene = 'play';
  }

  function startAteru(startT) {
    if (!A) return;
    stopOssanHum();
    mode = 'ateru';
    A.start(startT || 0);
  }

  function returnToTitle() {
    stopOssanHum();
    mode = 'yokero';
    scene = 'title';
    camX = getTitleCamX();
    camY = 0;
    camTilt = 0;
    ossanGone = false;
    towelOnBench = false;
    ossan.x = 0;
    ossan.y = OSSAN_BASE_Y;
    ossan.z = 10;
    ossan.pose = 'idle';
    ossan.puckered = false;
    ossan.bubbleText = '';
    ossan.rollAngle = 0;
    kissMarks = [];
    projectiles = [];

    if (A) {
      ateruUnlocked = A.isUnlocked();
      if (ateruUnlocked && !A.hasSeenUnlockAnim()) {
        unlockAnimTimer = 0;
        A.markUnlockAnimSeen();
        S.playStamp();
        shakeTime = 0.25;
        shakeMag = 10;
      }
    }
  }

  function enterGameOver() {
    stopOssanHum();
    scene = 'over';
    overTimer = 0;
    overStampTimer = 0;
    overBlackout = 0;
    clearedRun = false;
    saveBestTime(elapsed);
  }

  function enterClearScene() {
    stopOssanHum();
    scene = 'clear';
    clearedRun = true;
    elapsed = GOAL_TIME;
    saveBestTime(GOAL_TIME);
    if (A) {
      A.setUnlocked();
      ateruUnlocked = true;
    }

    projectiles = [];
    ossan.pose = 'idle';
    ossan.puckered = false;
    ossan.bubbleText = '';
    ossan.x = 0;
    ossan.y = OSSAN_BASE_Y;
    ossan.z = 10;
    ossan.rollAngle = 0;

    clearTimer = 0;
    const m = D.getTailWindowRect(viewW, viewH, 0);
    trainX = -m.totalLen - 60;
    trainStarted = false;
    trainPeekP = 0;
    trainThrowP = 0;
    trainSpeedAlpha = 0.4;
    ossanGone = false;
    towelOnBench = false;
    finalKiss = null;
    finalKissSpawned = false;
    finalKissWhooshed = false;
    hyuAge = -1;
    chuAge = -1;
    finalKissHitPlayed = false;
    attendantPeek = 0;
    dokiP = 0;
    tunkuShown = false;
    tunkuSoundPlayed = false;
    loveAlpha = 0;
    clearHudAlpha = 1;

    tickerText = '電車がまいります　電車がまいります';
    S.playChime();
  }

  function enterResultScene() {
    stopOssanHum();
    scene = 'result';
    resultData = buildDiagnosis();
    S.playStamp();
  }

  // =========================================================================
  // 診断書「被キッス診断書」データ生成（所見14種以上）
  // =========================================================================
  function buildDiagnosis() {
    const now = new Date();
    const dateStr = now.getFullYear() + '年' + (now.getMonth() + 1) + '月' + now.getDate() + '日';

    // 受傷部位
    const partsStr = hitParts.length > 0 ? hitParts.join('、') : 'なし（無傷）';

    // おっさんの必死さ（言葉で）
    let intensityStr = '余裕';
    if (elapsed >= 50) intensityStr = '人生をかけていた';
    else if (elapsed >= 40) intensityStr = 'なりふりかまわず';
    else if (elapsed >= 25) intensityStr = '本気';
    else if (elapsed >= 10) intensityStr = 'ちょっと本気';

    // 判子
    let stampText = '要経過観察';
    if (clearedRun && hits === 0) stampText = '免疫';
    else if (clearedRun) stampText = '完治';

    // 重複部位チェック
    const partCounts = {};
    let maxSamePart = 0;
    let lipHit = false;
    for (let i = 0; i < hitParts.length; i++) {
      const p = hitParts[i];
      if (p.indexOf('くちびる') >= 0) lipHit = true;
      partCounts[p] = (partCounts[p] || 0) + 1;
      if (partCounts[p] > maxSamePart) maxSamePart = partCounts[p];
    }

    // 所見（14パターンから条件で選定）
    let remark = '';
    if (clearedRun && hits === 0) {
      remark = 'キスを受けた形跡なし。おっさんの心のほうに軽度の打撲。';
    } else if (lipHit && clearedRun) {
      remark = 'ファーストキスの可能性あり。ご家族への説明は慎重に。なお電車には間に合った。';
    } else if (lipHit) {
      remark = 'ファーストキスの可能性あり。ご家族への説明は慎重に。';
    } else if (!clearedRun && elapsed <= 10.0) {
      remark = '受け止める覚悟があったものと思われる。';
    } else if (totalMoveDist < 1.35) {
      remark = 'ほぼ動いていない。避ける気はあったのか。';
    } else if (clearedRun && hits === 1) {
      remark = 'かすり傷。ただし記憶には残る。';
    } else if (clearedRun && hits >= 2) {
      remark = '満身創痍の帰還。あと1発で新しい扉が開くところだった。';
    } else if (!clearedRun && lostToFinal) {
      remark = 'おっさん本人と正面衝突。投げキッスとは一体何だったのか。';
    } else if (!clearedRun && elapsed >= 50.0) {
      remark = '電車はもう見えていた。おっさんの執念がわずかに上回った。';
    } else if (maxSamePart >= 2) {
      remark = '同じ部位ばかり狙われている。相性の良さが疑われる。';
    } else if (dodgedCount >= 20) {
      remark = '20発以上かわした末の被弾。回避能力は高いが、おっさんも頑固だった。';
    } else if (elapsed >= 40.0) {
      remark = '終盤の猛攻に屈した。おっさんは涙目で全力を出していた模様。';
    } else if (elapsed >= 25.0) {
      remark = '両手投げや変化球に翻弄された。向かいのホームは思いのほか危険。';
    } else {
      remark = '軽度〜中度の被キッス。しばらく各駅停車のご利用を推奨。';
    }

    return {
      dateStr: dateStr,
      timeStr: formatTimeDecimal(elapsed),
      dodged: dodgedCount,
      hits: hits,
      partsStr: partsStr,
      hitParts: hitParts.slice(),
      intensityStr: intensityStr,
      remark: remark,
      stampText: stampText,
      isNewBest: isNewBest,
      ateruUnlockedNote: clearedRun
    };
  }

  // =========================================================================
  // おっさんの攻撃AI（7種類の投げキッス＋60秒進行＋小ネタ）
  // =========================================================================
  function pickNextKissType() {
    const stage = getStage(elapsed);
    if (stage === 0) {
      return 'straight';
    }
    if (stage === 1) {
      const pool = ['straight', 'wink', 'wet', 'wink'];
      return pool[Math.floor(Math.random() * pool.length)];
    }
    if (stage === 2) {
      const pool = ['both', 'boomerang', 'rapid', 'wink', 'wet', 'both', 'boomerang'];
      return pool[Math.floor(Math.random() * pool.length)];
    }
    if (stage === 3) {
      const pool = ['straight', 'wink', 'wet', 'both', 'boomerang', 'rapid', 'rapid'];
      return pool[Math.floor(Math.random() * pool.length)];
    }
    // 50〜60秒：最終形態1回 → 残りは連投ラッシュ
    if (!finalTriggered) {
      finalTriggered = true;
      return 'final';
    }
    return 'rapid';
  }

  function startCharge(type) {
    stopOssanHum();
    ossan.kissType = type;
    ossan.pose = 'charge';
    ossan.chargeElapsed = 0;
    ossan.puckered = true;
    ossan.isWinking = false;
    ossan.lickPhase = 0;
    ossan.lickSoundTimer = 0.08;

    const stage = getStage(elapsed);
    let dur = 0.78;
    if (type === 'straight') dur = 0.76;
    else if (type === 'wink') dur = 0.94;
    else if (type === 'wet') dur = 1.18;
    else if (type === 'both') dur = 1.06;
    else if (type === 'boomerang') dur = 0.88;
    else if (type === 'rapid') dur = 0.66;
    else if (type === 'final') dur = 1.42;

    // 40〜50秒はためが短く、50秒以降の連投ラッシュもテンポ良く
    if (stage === 3 && type !== 'final') dur *= 0.74;
    else if (stage === 4 && type !== 'final') dur *= 0.68;

    // 小ネタ：5秒以上無操作なら首をかしげてためが長くなる（拍子抜け）
    if (idleTimer >= 5.0 && type !== 'final') {
      ossan.isConfused = true;
      dur *= 1.55;
      ossan.bubbleText = '？';
    } else {
      ossan.isConfused = false;
      ossan.bubbleText = type === 'final' ? 'ん゛〜' : (type === 'wet' ? 'ぺろっ' : 'ん〜');
    }

    ossan.chargeDuration = dur;
    ossan.bubbleTimer = dur + 0.1;

    if (type !== 'wet') {
      ossan.humHandle = S.playHum(dur, type === 'final' ? 4 : stage);
    } else {
      S.playLick();
    }
  }

  function fireKiss(type, rapidIdx) {
    // drawOssan の口の中心は (ossan.x, ossan.y) と一致
    const mouthX = ossan.x;
    const mouthY = ossan.y;

    if (type === 'final') {
      // 最終形態：本人ごと飛んでくる！
      stopOssanHum();
      ossan.pose = 'lunge';
      ossan.lungeStartX = ossan.x;
      ossan.lungeStartY = ossan.y;
      ossan.lungeTx = clamp(px * 0.85, -1.25, 1.25);
      ossan.lungeTy = clamp(py * 0.75, -0.7, 0.7);
      ossan.lungeAge = 0;
      ossan.lungeDur = 1.72;
      ossan.lungeJudged = false;
      ossan.puckered = true;
      ossan.bubbleText = 'ん゛〜〜〜〜〜！';
      ossan.bubbleTimer = 1.4;
      S.playHum(1.5, 4);
      return;
    }

    // 通常の投げキッス群
    const idx = rapidIdx || 0;
    if (type === 'rapid') {
      const label = idx === 0 ? 'まっ♡' : (idx === 1 ? 'まっ♡まっ♡' : 'まっ♡まっ♡まっ♡');
      ossan.bubbleText = label;
    } else {
      ossan.bubbleText = 'まっ♡';
    }
    ossan.bubbleTimer = 0.55;
    S.playKissThrow(1.0 + idx * 0.1);

    if (type === 'straight') {
      spawnProjectile({
        type: 'straight',
        sx: mouthX, sy: mouthY,
        tx: px, ty: py,
        dur: 1.4,
        hitR: 0.38,
        sizeMul: 1.0
      });
    } else if (type === 'wink') {
      spawnProjectile({
        type: 'wink',
        sx: mouthX, sy: mouthY,
        tx: px, ty: py,
        dur: 2.0,
        hitR: 0.38,
        sizeMul: 1.04,
        curveRate: 0.72
      });
    } else if (type === 'wet') {
      spawnProjectile({
        type: 'wet',
        sx: mouthX, sy: mouthY,
        tx: px, ty: py,
        dur: 2.6,
        hitR: 0.76, // 当たり半径 2倍
        sizeMul: 1.45
      });
    } else if (type === 'both') {
      // 扇形に5発（自分の位置中心に左右上下へ散らす）
      const offsets = [
        [0, 0],
        [-0.96, 0.04],
        [0.96, -0.04],
        [0.05, -0.74],
        [-0.05, 0.74]
      ];
      for (let i = 0; i < offsets.length; i++) {
        spawnProjectile({
          type: 'both',
          sx: mouthX + (i % 2 === 0 ? 0.14 : -0.14),
          sy: mouthY,
          tx: clamp(px + offsets[i][0], -2.0, 2.0),
          ty: clamp(py + offsets[i][1], -1.35, 1.35),
          dur: 1.72,
          hitR: 0.34,
          sizeMul: 0.92
        });
      }
    } else if (type === 'boomerang') {
      // 明後日の方向へ飛んでからUターン
      const dir = Math.random() < 0.5 ? -1 : 1;
      spawnProjectile({
        type: 'boomerang',
        sx: mouthX, sy: mouthY,
        tx: px, ty: py,
        wayX: dir * 2.35,
        wayY: -0.65 + (Math.random() - 0.5) * 0.45,
        dur: 2.42,
        hitR: 0.40,
        sizeMul: 1.04
      });
    } else if (type === 'rapid') {
      // 移動先を少しずつ予測して狙う
      const lead = 0.25 + idx * 0.12;
      spawnProjectile({
        type: 'rapid',
        sx: mouthX, sy: mouthY,
        tx: clamp(px + playerVx * lead, -1.55, 1.55),
        ty: clamp(py + playerVy * lead * 0.8, -0.95, 0.95),
        dur: 1.32,
        hitR: 0.36,
        sizeMul: 0.96
      });
    }
  }

  function spawnProjectile(cfg) {
    projectiles.push({
      id: nextEntityId++,
      type: cfg.type,
      sx: cfg.sx,
      sy: cfg.sy,
      x: cfg.sx,
      y: cfg.sy,
      z: 10.0,
      tx: cfg.tx,
      ty: cfg.ty,
      wayX: cfg.wayX || 0,
      wayY: cfg.wayY || 0,
      dur: cfg.dur,
      age: 0,
      hitR: cfg.hitR,
      sizeMul: cfg.sizeMul || 1.0,
      curveRate: cfg.curveRate || 0,
      judged: false,
      passed: false,
      passVx: 0,
      passVy: 0,
      tilt: (Math.random() - 0.5) * 0.26,
      rot: Math.random() * Math.PI * 2
    });
  }

  // =========================================================================
  // 命中・回避判定
  // =========================================================================
  function classifyHitPart(dx, dy, hitR) {
    const nx = dx / hitR;
    const ny = dy / hitR;
    const nd = Math.hypot(nx, ny);
    if (nd < 0.28) return 'くちびる（重症）';
    if (ny < -0.34) return 'おでこ';
    if (ny > 0.36) return 'あご';
    if (Math.abs(nx) < 0.24) return '鼻';
    return nx < 0 ? '左頬' : '右頬';
  }

  function placePeripheralKissMark(part, dx, dy, isFinal) {
    const size = getKissMarkSize(isFinal);
    const padX = Math.min(viewW * 0.16, size * 0.72);
    const slots = [
      { key: '左頬', x: Math.max(padX, viewW * 0.17), y: viewH * 0.72, rot: -0.26 },
      { key: '右頬', x: Math.min(viewW - padX, viewW * 0.83), y: viewH * 0.72, rot: 0.26 },
      { key: 'あご', x: viewW * 0.50, y: viewH * 0.84, rot: dx >= 0 ? 0.18 : -0.18 },
      { key: 'おでこ', x: viewW * (0.50 + clamp(dx, -0.8, 0.8) * 0.18), y: Math.max(82, viewH * 0.13), rot: dx >= 0 ? -0.20 : 0.20 },
      { key: '左上', x: Math.max(padX, viewW * 0.18), y: Math.max(96, viewH * 0.17), rot: 0.24 },
      { key: '右上', x: Math.min(viewW - padX, viewW * 0.82), y: Math.max(96, viewH * 0.17), rot: -0.24 }
    ];

    // 当たった部位に応じた周辺位置を選択（おっさんの顔とため動作は常に隠さない）
    let primaryIdx = 0;
    if (part === '左頬') primaryIdx = 0;
    else if (part === '右頬') primaryIdx = 1;
    else if (part === 'あご') primaryIdx = 2;
    else if (part === 'おでこ') primaryIdx = 3;
    else {
      // 鼻・くちびる等の中央命中も、自分の頬・あご側の周辺部に貼って視界中央を塞がない
      if (dy > 0.08) primaryIdx = 2;
      else primaryIdx = dx < 0 ? 0 : 1;
    }

    let chosen = slots[primaryIdx];
    // すでに近くにマークがあれば空いている周辺スロットを優先
    function isCrowded(sx, sy) {
      for (let i = 0; i < kissMarks.length; i++) {
        if (Math.hypot(kissMarks[i].x - sx, kissMarks[i].y - sy) < size * 0.85) {
          return true;
        }
      }
      return false;
    }
    if (isCrowded(chosen.x, chosen.y)) {
      for (let i = 0; i < slots.length; i++) {
        const idx = (primaryIdx + i) % slots.length;
        if (!isCrowded(slots[idx].x, slots[idx].y)) {
          chosen = slots[idx];
          break;
        }
      }
    }

    const jitterX = (Math.random() - 0.5) * Math.min(22, viewW * 0.045);
    const jitterY = (Math.random() - 0.5) * Math.min(18, viewH * 0.025);
    let rot = chosen.rot + (Math.random() - 0.5) * 0.16;
    if (Math.abs(rot) < 0.14) rot = (rot >= 0 ? 1 : -1) * 0.18;

    return {
      id: nextEntityId++,
      x: clamp(chosen.x + jitterX, size * 0.55, viewW - size * 0.55),
      y: clamp(chosen.y + jitterY, size * 0.45, viewH - 54 - size * 0.35),
      size: size,
      rot: rot,
      alpha: 0.75
    };
  }

  function registerHit(kx, ky, hitR, isFinal) {
    hits++;
    const dx = kx - px;
    const dy = ky - py;
    const part = classifyHitPart(dx, dy, hitR);
    hitParts.push(part);
    if (isFinal) lostToFinal = true;

    const pan = clamp(dx / 1.2, -0.8, 0.8);
    S.playHit(pan);

    shakeTime = 0.3;
    shakeMag = isFinal ? 18 : 11;
    invincibleTimer = 1.0;

    // 自分の頬・あご・おでこに相当する画面の周辺部に口紅のキスマークを残す（おっさんの顔は隠さない）
    kissMarks.push(placePeripheralKissMark(part, dx, dy, isFinal));

    // おっさんが嬉しそうに小さくガッツポーズ（すぐ真顔に戻る）
    if (!isFinal) {
      stopOssanHum();
      ossan.pose = 'fistPump';
      ossan.poseTimer = 0.62;
      ossan.puckered = false;
      ossan.isWinking = false;
      ossan.rapidRemaining = 0;
    }

    if (hits >= 3) {
      enterGameOver();
    }
  }

  function registerDodge(kx, ky) {
    dodgedCount++;
    const dx = kx - px;
    const dy = ky - py;
    const pan = clamp(dx / 1.15, -0.95, 0.95);
    S.playWhoosh(pan);

    // 抜けた側の端近くに小さな「スカッ」を表示
    const sideX = dx >= 0 ? viewW * 0.80 : viewW * 0.20;
    const sideY = clamp(viewH * 0.5 + dy * baseUnit * 0.35, viewH * 0.22, viewH * 0.74);
    missTexts.push({
      id: nextEntityId++,
      text: 'スカッ',
      x: sideX + (Math.random() - 0.5) * 26,
      y: sideY + (Math.random() - 0.5) * 26,
      rot: (dx >= 0 ? 1 : -1) * (0.08 + Math.random() * 0.12),
      age: 0,
      maxAge: 0.72
    });
  }

  // =========================================================================
  // 毎フレーム更新
  // =========================================================================
  function update(dt) {
    globalTime += dt;

    if (mode === 'ateru' && A) {
      A.update(dt);
      return;
    }

    // 共通まばたき
    ossan.blinkTimer -= dt;
    if (ossan.blinkTimer <= 0) {
      if (ossan.isBlinking) {
        ossan.isBlinking = false;
        ossan.blinkTimer = 2.4 + Math.random() * 2.6;
      } else {
        ossan.isBlinking = true;
        ossan.blinkTimer = 0.13;
      }
    }

    if (scene === 'title') {
      updateTitle(dt);
    } else if (scene === 'play') {
      updatePlay(dt);
    } else if (scene === 'over') {
      updateOver(dt);
    } else if (scene === 'clear') {
      updateClear(dt);
    }
  }

  function updateTitle(dt) {
    if (shakeTime > 0) shakeTime = Math.max(0, shakeTime - dt);
    if (unlockAnimTimer >= 0) {
      unlockAnimTimer += dt;
      if (unlockAnimTimer > 4.2) unlockAnimTimer = -1;
    }

    // PC横長では右におっさん、スマホ縦では中央へゆっくりカメラを戻す
    const targetCamX = getTitleCamX();
    camX += (targetCamX - camX) * Math.min(1, dt * 6);
    camY += (0 - camY) * Math.min(1, dt * 6);
    camTilt += (0 - camTilt) * Math.min(1, dt * 6);

    // 小ネタ：おっさんを長押しすると照れて横を向く
    const isLongPress = pressingOssan && (globalTime - downTime) >= 0.52;
    const targetShy = isLongPress ? 1 : 0;
    ossan.shyAmount += (targetShy - ossan.shyAmount) * Math.min(1, dt * 7);

    if (isLongPress) {
      ossan.puckered = false;
      ossan.bubbleText = '…っ';
      ossan.bubbleTimer = 0.25;
      return;
    }

    // ときどき唇をすぼめて「ん〜」と練習している
    ossan.titlePracticeTimer -= dt;
    if (ossan.titlePracticeTimer <= 0) {
      ossan.titlePracticing = !ossan.titlePracticing;
      if (ossan.titlePracticing) {
        ossan.puckered = true;
        ossan.bubbleText = 'ん〜';
        ossan.bubbleTimer = 1.25;
        ossan.titlePracticeTimer = 1.25;
      } else {
        ossan.puckered = false;
        ossan.bubbleText = '';
        ossan.bubbleTimer = 0;
        ossan.titlePracticeTimer = 2.6 + Math.random() * 2.4;
      }
    }
    if (ossan.bubbleTimer > 0) ossan.bubbleTimer -= dt;
  }

  function updatePlay(dt) {
    // キーボード入力（WASD / 矢印）
    let kx = 0;
    let ky = 0;
    if (keys['ArrowLeft'] || keys['KeyA']) kx -= 1;
    if (keys['ArrowRight'] || keys['KeyD']) kx += 1;
    if (keys['ArrowUp'] || keys['KeyW']) ky -= 1;
    if (keys['ArrowDown'] || keys['KeyS']) ky += 1;
    if (kx !== 0 || ky !== 0) {
      const len = Math.hypot(kx, ky);
      const stepX = (kx / len) * 3.1 * dt;
      const stepY = (ky / len) * 2.35 * dt;
      const nx = clamp(px + stepX, -MAX_X, MAX_X);
      const ny = clamp(py + stepY, -MAX_Y, MAX_Y);
      const moved = Math.hypot(nx - px, ny - py);
      px = nx;
      py = ny;
      if (moved > 0.001) {
        totalMoveDist += moved;
        idleTimer = 0;
      }
    }

    // プレイヤー速度＆無操作タイマー
    const frameMove = Math.hypot(px - prevPx, py - prevPy);
    playerVx = (px - prevPx) / Math.max(dt, 0.001);
    playerVy = (py - prevPy) / Math.max(dt, 0.001);
    prevPx = px;
    prevPy = py;

    if (frameMove < 0.004) {
      idleTimer += dt;
    } else {
      idleTimer = 0;
    }

    // 操作ヒント：プレイ開始から3秒間表示し、2.3〜3.0秒でふわっと消す
    if (hintTimer < 4.0) {
      hintTimer += dt;
      if (hintTimer <= 2.3) {
        hintAlpha = Math.min(1, hintTimer / 0.18);
      } else if (hintTimer < 3.0) {
        const f = (hintTimer - 2.3) / 0.7;
        hintAlpha = (1 - f) * (1 - f);
      } else {
        hintAlpha = 0;
      }
    }

    // カメラ追従（少し遅れてなめらか）＋首かしげ傾き（最大±4°）
    const follow = 1 - Math.exp(-10.5 * dt);
    camX += (px - camX) * follow;
    camY += (py - camY) * follow;
    const targetTilt = clamp(px * 0.036 + clamp(playerVx, -3, 3) * 0.009, -MAX_TILT, MAX_TILT);
    camTilt += (targetTilt - camTilt) * (1 - Math.exp(-9 * dt));

    if (shakeTime > 0) shakeTime = Math.max(0, shakeTime - dt);
    if (invincibleTimer > 0) invincibleTimer = Math.max(0, invincibleTimer - dt);

    // 経過時間と60秒クリア
    elapsed += dt;
    if (elapsed >= 50 && !chime50Played) {
      chime50Played = true;
      S.playChime();
      tickerText = '電車がまいります　電車がまいります';
      tickerOffset = 0;
    }
    if (elapsed >= GOAL_TIME) {
      enterClearScene();
      return;
    }

    // アナウンス電光掲示板スクロール
    tickerOffset += dt * 78;
    const estWidth = tickerText.length * 16 + viewW + 40;
    if (tickerOffset > estWidth) {
      tickerOffset = 0;
      if (elapsed >= 50) {
        tickerText = '電車がまいります　電車がまいります';
      } else {
        tickerIdx = (tickerIdx + 1) % ANNOUNCE_LIST.length;
        tickerText = ANNOUNCE_LIST[tickerIdx];
      }
    }

    // おっさんAI更新
    updateOssanAI(dt);

    // 飛んでくる投げキッス更新
    updateProjectiles(dt);

    // 「スカッ」文字更新
    for (let i = missTexts.length - 1; i >= 0; i--) {
      missTexts[i].age += dt;
      if (missTexts[i].age >= missTexts[i].maxAge) {
        missTexts.splice(i, 1);
      }
    }
  }

  function updateOssanAI(dt) {
    if (ossan.bubbleTimer > 0) {
      ossan.bubbleTimer -= dt;
      if (ossan.bubbleTimer <= 0) ossan.bubbleText = '';
    }

    const stage = getStage(elapsed);

    if (ossan.pose === 'idle') {
      ossan.puckered = false;
      ossan.isWinking = false;
      ossan.lickPhase = 0;
      ossan.isConfused = idleTimer >= 5.0;
      if (ossan.isConfused && !ossan.bubbleText) {
        ossan.bubbleText = '？';
        ossan.bubbleTimer = 0.5;
      }
      ossan.nextAttackTimer -= dt;
      // 50秒到達で未発動なら即座に最終形態へ
      if (elapsed >= 50.2 && !finalTriggered) {
        startCharge(pickNextKissType());
        return;
      }
      if (ossan.nextAttackTimer <= 0) {
        startCharge(pickNextKissType());
      }
      return;
    }

    if (ossan.pose === 'charge') {
      ossan.chargeElapsed += dt;
      const p = clamp(ossan.chargeElapsed / ossan.chargeDuration, 0, 1);

      if (ossan.kissType === 'wet') {
        ossan.lickPhase = (ossan.chargeElapsed * 2.1) % 1;
        ossan.lickSoundTimer -= dt;
        if (ossan.lickSoundTimer <= 0 && p < 0.85) {
          S.playLick();
          ossan.lickSoundTimer = 0.34;
        }
        ossan.bubbleText = p < 0.72 ? 'ぺろっ' : 'ん〜〜';
      } else if (ossan.kissType === 'wink') {
        ossan.isWinking = p > 0.58;
        const waves = '〜'.repeat(1 + Math.floor(p * 4));
        ossan.bubbleText = ossan.isConfused ? '？…ん' + waves : 'ん' + waves;
      } else if (ossan.kissType === 'final') {
        const waves = '〜'.repeat(2 + Math.floor(p * 5));
        ossan.bubbleText = 'ん゛' + waves + '！';
      } else {
        const waves = '〜'.repeat(1 + Math.floor(p * 4));
        ossan.bubbleText = ossan.isConfused ? '？…ん' + waves : 'ん' + waves;
      }

      if (ossan.chargeElapsed >= ossan.chargeDuration) {
        if (ossan.kissType === 'final') {
          fireKiss('final', 0);
        } else if (ossan.kissType === 'rapid') {
          ossan.pose = 'throw';
          ossan.poseTimer = 0.26;
          ossan.rapidRemaining = 2;
          ossan.rapidDelay = 0.27;
          fireKiss('rapid', 0);
        } else {
          ossan.pose = 'throw';
          ossan.poseTimer = 0.34;
          ossan.puckered = false;
          fireKiss(ossan.kissType, 0);
        }
      }
      return;
    }

    if (ossan.pose === 'throw') {
      ossan.poseTimer -= dt;
      if (ossan.rapidRemaining > 0) {
        ossan.rapidDelay -= dt;
        if (ossan.rapidDelay <= 0) {
          const idx = 3 - ossan.rapidRemaining;
          ossan.rapidRemaining--;
          ossan.rapidDelay = 0.27;
          ossan.poseTimer = 0.3;
          fireKiss('rapid', idx);
        }
        return;
      }
      if (ossan.poseTimer <= 0) {
        ossan.isWinking = false;
        // 小ネタ：たまに投げたあと自分の投げキッスに照れて顔を手で覆う
        if (elapsed < 47 && Math.random() < 0.18) {
          ossan.pose = 'coverFace';
          ossan.poseTimer = 0.85;
          ossan.bubbleText = '…っ';
          ossan.bubbleTimer = 0.8;
        } else {
          enterIdleCooldown(stage);
        }
      }
      return;
    }

    if (ossan.pose === 'fistPump' || ossan.pose === 'coverFace') {
      ossan.poseTimer -= dt;
      if (ossan.poseTimer <= 0) {
        enterIdleCooldown(stage);
      }
      return;
    }

    // 最終形態：本人ごと飛んでくる
    if (ossan.pose === 'lunge') {
      ossan.lungeAge += dt;
      const u = clamp(ossan.lungeAge / ossan.lungeDur, 0, 1);
      // 緩やかに加速しつつ急接近
      ossan.z = 10.0 * (1 - u) + 0.12 * u;
      // 前半だけわずかに追尾
      if (u < 0.45) {
        ossan.lungeTx += (clamp(px, -1.3, 1.3) - ossan.lungeTx) * Math.min(1, dt * 1.4);
        ossan.lungeTy += (clamp(py, -0.75, 0.75) - ossan.lungeTy) * Math.min(1, dt * 1.4);
      }
      ossan.x = ossan.lungeStartX + (ossan.lungeTx - ossan.lungeStartX) * u;
      ossan.y = ossan.lungeStartY + (ossan.lungeTy - ossan.lungeStartY) * u;

      if (!ossan.lungeJudged && ossan.z < 0.35) {
        ossan.lungeJudged = true;
        const dist = Math.hypot(ossan.x - px, ossan.y - py);
        if (dist < 0.85 && invincibleTimer <= 0) {
          registerHit(ossan.x, ossan.y, 0.85, true);
        } else {
          registerDodge(ossan.x, ossan.y);
        }
      }

      if (u >= 1) {
        // 避けられたらホームの向こうへ転がって戻っていく（で、また立つ）
        ossan.pose = 'roll';
        ossan.poseTimer = 1.45;
        ossan.rollStartX = ossan.x >= 0 ? 2.6 : -2.6;
        ossan.x = ossan.rollStartX;
        ossan.y = OSSAN_BASE_Y + 0.56;
        ossan.z = 10;
        ossan.puckered = false;
        ossan.bubbleText = 'おわっ';
        ossan.bubbleTimer = 0.75;
      }
      return;
    }

    if (ossan.pose === 'roll') {
      ossan.poseTimer -= dt;
      const p = clamp(1 - ossan.poseTimer / 1.45, 0, 1);
      const rollBaseY = OSSAN_BASE_Y + 0.56;
      if (p < 0.72) {
        const rp = p / 0.72;
        ossan.x = ossan.rollStartX * (1 - rp);
        ossan.y = rollBaseY - Math.abs(Math.sin(rp * Math.PI * 3)) * 0.32;
        ossan.rollAngle = (ossan.rollStartX > 0 ? -1 : 1) * rp * Math.PI * 4;
      } else {
        // 立ち上がる
        const sp = (p - 0.72) / 0.28;
        ossan.x = 0;
        ossan.y = rollBaseY * (1 - sp) + OSSAN_BASE_Y * sp;
        ossan.rollAngle = 0;
      }
      if (ossan.poseTimer <= 0) {
        ossan.x = 0;
        ossan.y = OSSAN_BASE_Y;
        ossan.rollAngle = 0;
        ossan.pose = 'idle';
        ossan.nextAttackTimer = 0.22; // 残りは連投ラッシュ
      }
    }
  }

  function enterIdleCooldown(stage) {
    ossan.pose = 'idle';
    ossan.puckered = false;
    ossan.isWinking = false;
    ossan.lickPhase = 0;
    if (stage === 0) ossan.nextAttackTimer = 1.75 + Math.random() * 0.45;
    else if (stage === 1) ossan.nextAttackTimer = 1.25 + Math.random() * 0.4;
    else if (stage === 2) ossan.nextAttackTimer = 0.95 + Math.random() * 0.35;
    else if (stage === 3) ossan.nextAttackTimer = 0.52 + Math.random() * 0.25;
    else ossan.nextAttackTimer = 0.38 + Math.random() * 0.18;
  }

  function updateProjectiles(dt) {
    for (let i = projectiles.length - 1; i >= 0; i--) {
      const k = projectiles[i];
      k.age += dt;

      if (k.passed) {
        // 外れたキッスが耳元をびゅっと抜けて画面外へ
        k.z -= dt * 3.6;
        k.x += k.passVx * dt;
        k.y += k.passVy * dt;
        if (k.z < 0.08) {
          projectiles.splice(i, 1);
        }
        continue;
      }

      const u = clamp(k.age / k.dur, 0, 1);
      k.z = 10.0 * (1 - u) + 0.28 * u;

      if (k.type === 'wink') {
        // ウインク付き：飛行中に自分の方へじわじわ曲がる（上限あり）
        if (k.z > 1.35) {
          const dx = px - k.tx;
          const dy = py - k.ty;
          const dist = Math.hypot(dx, dy);
          if (dist > 0.01) {
            const step = Math.min(dist, k.curveRate * dt);
            k.tx += (dx / dist) * step;
            k.ty += (dy / dist) * step;
          }
        }
        k.x = k.sx + (k.tx - k.sx) * u;
        k.y = k.sy + (k.ty - k.sy) * u;
      } else if (k.type === 'boomerang') {
        // 投げそこね：明後日の方向へ飛んでからUターン（2次ベジェ軌道）
        const inv = 1 - u;
        k.x = inv * inv * k.sx + 2 * inv * u * k.wayX + u * u * k.tx;
        k.y = inv * inv * k.sy + 2 * inv * u * k.wayY + u * u * k.ty;
        k.tilt = (u < 0.5 ? 0.45 : -0.35) * (k.wayX >= 0 ? 1 : -1);
      } else {
        k.x = k.sx + (k.tx - k.sx) * u;
        k.y = k.sy + (k.ty - k.sy) * u;
      }

      // 判定：z が 0.35 を切った瞬間
      if (!k.judged && k.z < 0.35) {
        k.judged = true;
        const dist = Math.hypot(k.x - px, k.y - py);
        if (dist < k.hitR && invincibleTimer <= 0) {
          registerHit(k.x, k.y, k.hitR, false);
          projectiles.splice(i, 1);
          continue;
        } else {
          registerDodge(k.x, k.y);
          k.passed = true;
          const dirX = (k.x - px) >= 0 ? 1 : -1;
          k.passVx = dirX * 2.8;
          k.passVy = (k.y - py) * 1.4;
        }
      }
    }
  }

  // ゲームオーバー演出：画面がキスマークだらけになって暗転
  function updateOver(dt) {
    overTimer += dt;
    if (shakeTime > 0) shakeTime = Math.max(0, shakeTime - dt);

    if (overTimer < 1.55) {
      overStampTimer -= dt;
      if (overStampTimer <= 0) {
        overStampTimer = 0.095;
        const baseSz = getKissMarkSize(false);
        kissMarks.push({
          id: nextEntityId++,
          x: viewW * (0.08 + Math.random() * 0.84),
          y: viewH * (0.08 + Math.random() * 0.84),
          size: baseSz * (0.72 + Math.random() * 0.55),
          rot: (Math.random() - 0.5) * 1.1,
          alpha: 0.78
        });
        S.playHit((Math.random() - 0.5) * 1.4);
        shakeTime = 0.1;
        shakeMag = 6;
      }
    } else {
      overBlackout = clamp((overTimer - 1.55) / 0.85, 0, 1);
      if (overTimer >= 2.55) {
        enterResultScene();
      }
    }
  }

  // 逃げ切り演出（約7.3秒）：
  // a. 電車が右へ去り、最後尾が右端に見えている状態で窓からおっさんの手と唇がのぞく
  // b. その窓から最後の投げキッスが1発、ひょろひょろ飛んできてカメラへ向かって大きくなる
  // c. 顔のすぐ横を画面いっぱいの大きさで左下へ抜ける（「ひゅっ」）
  // d. 0.5秒後、背後で「ちゅっ」。左下端から駅員の帽子のつばと赤くなった頬の一部がにゅっとのぞく
  // e. 駅員の頬のそばに「……トゥンク」の吹き出しと墨のドキドキ効果線
  // f. 画面中央に明朝で大きく「恋が、始まった。」をゆっくり出し、1.5秒置いて結果画面へ
  function updateClear(dt) {
    clearTimer += dt;

    // カメラをゆっくり正面へ
    camX += (0 - camX) * Math.min(1, dt * 4);
    camY += (0 - camY) * Math.min(1, dt * 4);
    camTilt += (0 - camTilt) * Math.min(1, dt * 4);

    // 電光掲示板のスクロール（電車通過後にHUDをふわっと消してオチの視界を広くする）
    tickerOffset += dt * 78;
    const estWidth = tickerText.length * 16 + viewW + 40;
    if (tickerOffset > estWidth) tickerOffset = 0;
    if (clearTimer > 1.35) {
      clearHudAlpha = clamp(1 - (clearTimer - 1.35) / 0.45, 0, 1);
    }

    // a. 0.10s〜2.80s: 電車が左から右へ去っていく
    const m0 = D.getTailWindowRect(viewW, viewH, 0);
    const startTrainX = -m0.totalLen - 40;
    const holdTrainX = viewW - m0.peekShowW;
    const driftTrainX = holdTrainX + 24;
    const exitTrainX = viewW + 120;

    if (clearTimer >= 0.10 && !trainStarted) {
      trainStarted = true;
      S.playTrainPass(2.55);
    }
    if (trainStarted) {
      if (clearTimer < 1.40) {
        // 画面を横切りながら右端へ減速
        const u = clamp((clearTimer - 0.10) / 1.30, 0, 1);
        const ease = 1 - Math.pow(1 - u, 2.0);
        trainX = startTrainX + (holdTrainX - startTrainX) * ease;
        trainSpeedAlpha = 0.42 * (1 - u * 0.85);
      } else if (clearTimer < 2.15) {
        // 最後尾が画面右端に見えている状態（ゆっくり右へ漂いながらおっさんがのぞく）
        const u = clamp((clearTimer - 1.40) / 0.75, 0, 1);
        trainX = holdTrainX + (driftTrainX - holdTrainX) * u;
        trainSpeedAlpha = 0;
      } else {
        // 投げ終わったらそのまま右へ去っていく
        const u = clamp((clearTimer - 2.15) / 0.65, 0, 1);
        const ease = u * u;
        trainX = driftTrainX + (exitTrainX - driftTrainX) * ease;
        trainSpeedAlpha = 0.25 * u;
      }

      // 電車が画面中央のおっさんを完全に隠したタイミングでおっさんが消え、ベンチにタオルだけ残る
      if (!ossanGone && trainX + m0.totalLen > viewW * 0.68 && trainX < viewW * 0.35) {
        ossanGone = true;
        towelOnBench = true;
      }

      // 最後尾の窓からおっさんの手と唇がのぞく（1.35s〜2.80s）
      if (clearTimer >= 1.35) {
        trainPeekP = clamp((clearTimer - 1.35) / 0.30, 0, 1);
      }
      if (clearTimer >= 1.95) {
        trainThrowP = clamp((clearTimer - 1.95) / 0.28, 0, 1);
      }
    }

    // b. 1.95s: 最後尾の窓から最後の投げキッスが1発、ひょろひょろ飛んでくる
    if (clearTimer >= 1.95 && !finalKissSpawned) {
      finalKissSpawned = true;
      const win = D.getTailWindowRect(viewW, viewH, trainX);
      S.playKissThrow(0.92);
      finalKiss = {
        id: nextEntityId++,
        type: 'straight',
        sx: win.lipX,
        sy: win.lipY,
        screenX: win.lipX,
        screenY: win.lipY,
        radius: Math.max(18, Math.min(28, win.w * 0.26)),
        age: 0,
        dur: 1.50,
        tilt: 0.1,
        rot: 0
      };
    }

    // b〜c. ひょろひょろ上下に揺れながら大きく迫り、顔のすぐ横を画面いっぱいの大きさで左下へ抜ける
    if (finalKiss) {
      finalKiss.age += dt;
      const u = clamp(finalKiss.age / finalKiss.dur, 0, 1);
      const maxR = Math.max(viewW, viewH) * 0.44;
      const startR = 22;

      if (u < 0.70) {
        const p1 = u / 0.70;
        const midX = viewW * 0.30;
        const midY = viewH * 0.52;
        const wobbleFade = 1 - clamp((u - 0.54) / 0.16, 0, 1);
        const ampY = Math.min(viewH * 0.085, 56) * (0.45 + 0.55 * p1) * wobbleFade;
        const ampX = Math.min(viewW * 0.032, 18) * wobbleFade;
        finalKiss.screenX = finalKiss.sx + (midX - finalKiss.sx) * (p1 * 0.65 + p1 * p1 * 0.35) + Math.cos(finalKiss.age * 4.4) * ampX;
        finalKiss.screenY = finalKiss.sy + (midY - finalKiss.sy) * p1 + Math.sin(finalKiss.age * 7.2) * ampY;
        // カメラへ近づくにつれ 1/z っぽく大きくなる
        const zFake = 7.8 * (1 - p1) + 1.10 * p1;
        finalKiss.radius = startR + (Math.min(viewW, viewH) * 0.40 - startR) * clamp((1 / zFake - 1 / 7.8) / (1 / 1.10 - 1 / 7.8), 0, 1);
        finalKiss.tilt = Math.sin(finalKiss.age * 6.8) * 0.28;
      } else {
        // c. 顔のすぐ横をかすめて画面いっぱいの大きさで左下へ抜ける
        const p2 = (u - 0.70) / 0.30;
        const ease = p2 * p2;
        const midX = viewW * 0.30;
        const midY = viewH * 0.52;
        const rMid = Math.min(viewW, viewH) * 0.40;
        finalKiss.radius = rMid + (maxR - rMid) * p2;
        finalKiss.screenX = midX + (-maxR * 1.45 - midX) * ease;
        finalKiss.screenY = midY + (viewH + maxR * 0.52 - midY) * ease;
        finalKiss.tilt = -0.35 * p2;
      }

      if (u >= 0.70 && !finalKissWhooshed) {
        finalKissWhooshed = true;
        hyuAge = 0;
        S.playWhoosh(-0.78);
      }
      if (u >= 1) {
        finalKiss = null;
      }
    }

    if (hyuAge >= 0) hyuAge += dt;
    if (chuAge >= 0) chuAge += dt;

    // d. 0.5秒後（3.45s + 0.50s = 3.95s）: 背後で「ちゅっ」
    if (clearTimer >= 3.95 && !finalKissHitPlayed) {
      finalKissHitPlayed = true;
      chuAge = 0;
      S.playHit(-0.72);
    }

    // d. 4.00s〜4.45s: 左下の端から駅員の帽子のつばと赤くなった頬の一部がにゅっとのぞく
    if (clearTimer >= 4.00) {
      attendantPeek = clamp((clearTimer - 4.00) / 0.45, 0, 1);
    }

    // e. 4.55s: 駅員の頬のそばに「……トゥンク」の吹き出しとドキドキの効果線（墨の短い線）
    if (clearTimer >= 4.55) {
      if (!tunkuShown) {
        tunkuShown = true;
        if (!tunkuSoundPlayed) {
          tunkuSoundPlayed = true;
          S.playTunku();
        }
      }
      dokiP = clamp((clearTimer - 4.55) / 0.35, 0, 1);
    }

    // f. 5.25s〜5.80s: 画面中央に明朝で大きく「恋が、始まった。」をゆっくり出す
    if (clearTimer >= 5.25) {
      loveAlpha = clamp((clearTimer - 5.25) / 0.55, 0, 1);
    }

    // f. 1.5秒置いて（5.80s + 1.50s = 7.30s）結果画面へ
    if (clearTimer >= 7.30) {
      enterResultScene();
    }
  }

  // =========================================================================
  // 描画メイン
  // =========================================================================
  function render() {
    if (mode === 'ateru' && A) {
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      A.render(ctx, globalTime, paperCanvas);
      ctx.restore();
      return;
    }

    const boil = D.getBoilFrame(globalTime);

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 1. 紙の質感背景（オフスクリーンから1回コピー）
    if (paperCanvas) {
      ctx.drawImage(paperCanvas, 0, 0, viewW, viewH);
    } else {
      ctx.fillStyle = D.COL.PAPER;
      ctx.fillRect(0, 0, viewW, viewH);
    }

    // 2. ワールド描画（カメラ傾き＋被弾シェイク適用）
    ctx.save();
    const shX = shakeTime > 0 ? (Math.random() - 0.5) * shakeMag * (shakeTime / 0.3) : 0;
    const shY = shakeTime > 0 ? (Math.random() - 0.5) * shakeMag * (shakeTime / 0.3) : 0;
    ctx.translate(viewW * 0.5 + shX, viewH * 0.5 + shY);
    ctx.rotate(camTilt);
    ctx.translate(-viewW * 0.5, -viewH * 0.5);

    // 背景：向かいのホーム＆手前の線路（縦長タイトル画面のみ駅名標を非表示）
    D.drawBackground(ctx, viewW, viewH, camX, camY, F, boil, {
      towelOnBench: towelOnBench,
      hideStationSign: scene === 'title' && !isLandscapeTitle()
    });

    // おっさん（クリアで電車に隠れて去った後と、結果画面は薄く／非表示）
    let ossanProj = null;
    if (!ossanGone && scene !== 'result') {
      const op = project(ossan.x, ossan.y, ossan.z);
      ossanProj = op;
      const stage = scene === 'title' ? 0 : getStage(elapsed);
      D.drawOssan(ctx, op.x, op.y, op.scale, boil, {
        stage: stage,
        time: globalTime,
        pose: ossan.pose,
        chargeProgress: ossan.chargeDuration > 0 ? clamp(ossan.chargeElapsed / ossan.chargeDuration, 0, 1) : 0,
        kissType: ossan.kissType,
        isWinking: ossan.isWinking,
        isBlinking: ossan.isBlinking,
        shyAmount: ossan.shyAmount,
        isConfused: ossan.isConfused,
        puckered: ossan.puckered,
        lickPhase: ossan.lickPhase,
        rollAngle: ossan.rollAngle
      });
    }

    // 飛んでくる投げキッス（奥から手前の順にソート）
    if (projectiles.length > 0 && scene !== 'result') {
      const sorted = projectiles.slice().sort(function (a, b) { return b.z - a.z; });
      for (let i = 0; i < sorted.length; i++) {
        const k = sorted[i];
        const p = project(k.x, k.y, k.z);
        const radius = p.scale * 0.24 * k.sizeMul;
        D.drawFlyingKiss(ctx, p.x, p.y, radius, boil, k);
      }
    }

    // クリア演出の電車（左から右へ去る・最後尾の窓からおっさんの手と唇）
    if (scene === 'clear' && trainStarted && clearTimer < 2.95) {
      D.drawTrain(ctx, viewW, viewH, trainX, boil, {
        peekP: trainPeekP,
        throwP: trainThrowP,
        speedAlpha: trainSpeedAlpha,
        time: globalTime
      });
    }

    ctx.restore(); // ワールド回転・シェイク解除

    // 2.5. おっさんの吹き出し（画面内に必ず収める・はみ出すなら左側へ自動切替）
    if (ossanProj && ossan.bubbleText && ossan.z > 2.2) {
      const dx = ossanProj.x - viewW * 0.5;
      const dy = ossanProj.y - viewH * 0.5;
      const cosT = Math.cos(camTilt);
      const sinT = Math.sin(camTilt);
      const sx = viewW * 0.5 + shX + dx * cosT - dy * sinT;
      const sy = viewH * 0.5 + shY + dx * sinT + dy * cosT;
      const bubbleY = sy - ossanProj.scale * 1.10;
      D.drawSpeechBubble(ctx, sx, bubbleY, ossan.bubbleText, boil, {
        fontSize: ossan.kissType === 'final' ? 23 : 20,
        color: ossan.bubbleText.indexOf('♡') >= 0 ? D.COL.LIP : D.COL.INK,
        anchorX: sx,
        offsetX: ossanProj.scale * 0.78,
        clampW: viewW,
        clampH: viewH,
        edgeMargin: 14,
        topMargin: 66,
        botMargin: 96,
        id: 840
      });
    }

    // 3. 画面に残るキスマーク（常に視界の手前に張り付く）
    if (scene === 'play' || scene === 'over' || scene === 'clear') {
      for (let i = 0; i < kissMarks.length; i++) {
        D.drawKissMark(ctx, kissMarks[i], boil);
      }
    }

    // 4. 外れたときの「スカッ」文字
    if (scene === 'play') {
      for (let i = 0; i < missTexts.length; i++) {
        D.drawMissText(ctx, missTexts[i], boil);
      }
    }

    // 5. クリア演出の前面レイヤー（最後の1発・「ひゅっ」・「ちゅっ」・駅員のぞき・トゥンク・「恋が、始まった。」）
    if (scene === 'clear') {
      if (finalKiss) {
        D.drawFlyingKiss(ctx, finalKiss.screenX, finalKiss.screenY, finalKiss.radius, boil, finalKiss);
      }
      if (hyuAge >= 0 && hyuAge < 0.72) {
        D.drawClearOnomatopoeia(ctx, viewW * 0.22, viewH * 0.56, 'ひゅっ', hyuAge, 0.72, boil, {
          fontSize: 28, color: D.COL.INK, rot: -0.18, swoosh: true, driftX: -24, driftY: 16, id: 862
        });
      }
      if (chuAge >= 0 && chuAge < 0.85) {
        D.drawClearOnomatopoeia(
          ctx,
          Math.min(126, viewW * 0.26),
          viewH - Math.min(205, viewH * 0.27),
          'ちゅっ',
          chuAge,
          0.85,
          boil,
          { fontSize: 30, color: D.COL.LIP, rot: -0.12, burst: true, driftX: 6, driftY: -12, id: 866 }
        );
      }
      if (attendantPeek > 0.01) {
        D.drawStationAttendantPeek(ctx, viewW, viewH, attendantPeek, dokiP, boil, globalTime);
      }
      if (loveAlpha > 0.01) {
        D.drawLoveBanner(ctx, viewW, viewH, loveAlpha, boil);
      }
    }

    // 6. ゲームオーバー暗転
    if (scene === 'over' && overBlackout > 0) {
      ctx.save();
      ctx.fillStyle = D.COL.INK;
      ctx.globalAlpha = overBlackout;
      ctx.fillRect(0, 0, viewW, viewH);
      ctx.restore();
    }

    // 7. シーン別UI
    if (scene === 'title') {
      const bestText = bestTime > 0 ? ('自己ベスト ' + formatTimeDecimal(bestTime)) : '';
      const ateruBest = A ? A.getBestWinTime() : 0;
      const ateruBestText = ateruBest > 0 ? ('最速 ' + A.formatTimeDecimal(ateruBest)) : '';
      const unlockAnimP = unlockAnimTimer >= 0 ? clamp(unlockAnimTimer / 0.45, 0, 1) : 1;
      let unlockBannerAlpha = 0;
      if (unlockAnimTimer >= 0.15) {
        if (unlockAnimTimer < 0.55) unlockBannerAlpha = (unlockAnimTimer - 0.15) / 0.40;
        else if (unlockAnimTimer < 3.1) unlockBannerAlpha = 1;
        else unlockBannerAlpha = clamp(1 - (unlockAnimTimer - 3.1) / 0.7, 0, 1);
      }
      const headTopY = ossanProj ? (ossanProj.y - ossanProj.scale * 1.12) : viewH * 0.30;
      D.drawTitleUI(ctx, viewW, viewH, boil, {
        titleCx: uiRects.titleCx,
        startBtn: uiRects.startBtn,
        ateruBtn: uiRects.ateruBtn,
        ateruUnlocked: ateruUnlocked,
        ateruBestText: ateruBestText,
        unlockAnimP: unlockAnimP,
        unlockBannerAlpha: unlockBannerAlpha,
        backLink: uiRects.backLink,
        muteBtn: uiRects.muteBtn,
        muted: S.isMuted(),
        isLandscape: isLandscapeTitle(),
        ossanHeadTopY: headTopY
      }, bestText);
    } else if (scene === 'play' || scene === 'clear') {
      D.drawGameHUD(ctx, viewW, viewH, boil, {
        clockText: formatClock(elapsed),
        hits: hits,
        invincible: scene === 'play' ? invincibleTimer : 0,
        hintAlpha: scene === 'play' ? hintAlpha : 0,
        isMobile: isMobileInput(),
        hudAlpha: scene === 'clear' ? clearHudAlpha : 1,
        tickerText: tickerText,
        tickerOffset: tickerOffset,
        urgentAnnounce: elapsed >= 50 || scene === 'clear',
        time: globalTime,
        muteBtn: uiRects.muteBtn,
        muted: S.isMuted()
      });
    } else if (scene === 'result' && resultData) {
      D.drawResultCert(ctx, viewW, viewH, boil, resultData, {
        titleLink: uiRects.titleLink,
        retryBtn: uiRects.retryBtn,
        homeBtn: uiRects.homeBtn,
        muteBtn: uiRects.muteBtn,
        muted: S.isMuted()
      });
    }

    ctx.restore();
  }

  // =========================================================================
  // 入力ハンドラ（Pointer Events + Keyboard + ズーム/長押しメニュー抑止）
  // =========================================================================
  function getCanvasPos(e) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top
    };
  }

  canvas.addEventListener('pointerdown', function (e) {
    e.preventDefault();
    const pos = getCanvasPos(e);

    // ミュートボタンは全画面で最優先
    if (hitRect(uiRects.muteBtn, pos.x, pos.y)) {
      S.unlock();
      S.toggleMute();
      S.playStamp();
      return;
    }

    if (mode === 'ateru' && A) {
      if (A.getScene() === 'ateru-play' && canvas.setPointerCapture) {
        try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
      }
      A.onPointerDown(pos, e.pointerId);
      return;
    }

    if (scene === 'title') {
      if (hitRect(uiRects.backLink, pos.x, pos.y)) {
        window.location.href = '../../';
        return;
      }
      if (hitRect(uiRects.startBtn, pos.x, pos.y)) {
        startGame(0);
        return;
      }
      if (ateruUnlocked && hitRect(uiRects.ateruBtn, pos.x, pos.y)) {
        startAteru(0);
        return;
      }
      // タイトル画面：おっさん長押し判定開始
      downX = pos.x;
      downY = pos.y;
      downTime = globalTime;
      const op = project(ossan.x, ossan.y, ossan.z);
      const dist = Math.hypot(pos.x - op.x, pos.y - op.y);
      pressingOssan = dist < op.scale * 2.1;
      return;
    }

    if (scene === 'play') {
      // ?t= 直接起動時でも最初のドラッグでAudioContextを解放
      S.unlock();
      S.startAmbient();
      dragActive = true;
      dragPointerId = e.pointerId;
      lastPtrX = pos.x;
      lastPtrY = pos.y;
      movedPx = 0;
      if (canvas.setPointerCapture) {
        try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
      }
      return;
    }

    if (scene === 'clear' && clearTimer >= 6.2) {
      enterResultScene();
      return;
    }

    if (scene === 'result') {
      if (hitRect(uiRects.titleLink, pos.x, pos.y)) {
        S.playStamp();
        returnToTitle();
        return;
      }
      if (hitRect(uiRects.retryBtn, pos.x, pos.y)) {
        startGame(0);
        return;
      }
      if (hitRect(uiRects.homeBtn, pos.x, pos.y)) {
        window.location.href = '../../';
        return;
      }
    }
  }, { passive: false });

  canvas.addEventListener('pointermove', function (e) {
    if (mode === 'ateru' && A) {
      e.preventDefault();
      A.onPointerMove(getCanvasPos(e), e.pointerId);
      return;
    }

    if (scene === 'title' && pressingOssan) {
      const pos = getCanvasPos(e);
      if (Math.hypot(pos.x - downX, pos.y - downY) > 28) {
        pressingOssan = false;
      }
      return;
    }

    if (scene !== 'play' || !dragActive) return;
    if (dragPointerId !== null && e.pointerId !== dragPointerId) return;
    e.preventDefault();

    const pos = getCanvasPos(e);
    const dx = pos.x - lastPtrX;
    const dy = pos.y - lastPtrY;
    lastPtrX = pos.x;
    lastPtrY = pos.y;
    movedPx += Math.hypot(dx, dy);

    // トラックパッド方式：指の移動量ぶんだけ動く（ワープしない）
    const sensX = Math.max(92, baseUnit * 0.31);
    const sensY = Math.max(92, baseUnit * 0.34);
    const nx = clamp(px + dx / sensX, -MAX_X, MAX_X);
    const ny = clamp(py + dy / sensY, -MAX_Y, MAX_Y);
    const dWorld = Math.hypot(nx - px, ny - py);
    px = nx;
    py = ny;
    if (dWorld > 0.001) {
      totalMoveDist += dWorld;
      idleTimer = 0;
    }
  }, { passive: false });

  function endPointer(e) {
    if (mode === 'ateru' && A) {
      A.onPointerUp(e.pointerId);
      return;
    }
    pressingOssan = false;
    if (dragPointerId === null || e.pointerId === dragPointerId) {
      dragActive = false;
      dragPointerId = null;
    }
  }

  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
  canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  document.addEventListener('gesturestart', function (e) { e.preventDefault(); });

  window.addEventListener('keydown', function (e) {
    keys[e.code] = true;
    if (e.code === 'KeyM') {
      S.unlock();
      S.toggleMute();
      return;
    }
    if (mode === 'ateru' && A) {
      A.onKeyDown(e);
      return;
    }
    if (e.code === 'Space' || e.code === 'Enter') {
      if (scene === 'title') {
        e.preventDefault();
        startGame(0);
      } else if (scene === 'result') {
        e.preventDefault();
        startGame(0);
      } else if (scene === 'clear' && clearTimer >= 6.2) {
        e.preventDefault();
        enterResultScene();
      }
    }
    if (scene === 'play' && (e.code.indexOf('Arrow') === 0)) {
      e.preventDefault();
    }
  });

  window.addEventListener('keyup', function (e) {
    keys[e.code] = false;
    if (mode === 'ateru' && A) {
      A.onKeyUp(e);
    }
  });

  window.addEventListener('resize', resize);

  // =========================================================================
  // 開発用URLパラメータ（?t=50 / ?scene=clear|over|result|ateru-win|ateru-lose|ateru-result / ?mode=ateru / ?unlock=1）
  // =========================================================================
  function applyDevParams() {
    const params = new URLSearchParams(window.location.search);
    const sc = params.get('scene');
    const tParam = params.get('t');
    const modeParam = params.get('mode');
    const unlockParam = params.get('unlock');

    if (unlockParam === '1') {
      ateruUnlocked = true;
      if (A) {
        A.setUnlocked();
        A.markUnlockAnimSeen();
      }
    } else if (unlockParam === 'anim') {
      ateruUnlocked = true;
      unlockAnimTimer = 0;
      if (A) {
        A.setUnlocked();
        A.markUnlockAnimSeen();
      }
    }

    if (A && (sc === 'ateru-win' || sc === 'ateru-lose' || sc === 'ateru-result')) {
      mode = 'ateru';
      A.openDevScene(sc, params);
      return;
    }

    if (A && modeParam === 'ateru') {
      const tVal = tParam !== null ? parseFloat(tParam) : 0;
      mode = 'ateru';
      A.start(Number.isFinite(tVal) && tVal >= 0 && tVal < GOAL_TIME ? tVal : 0);
      return;
    }

    if (sc === 'clear') {
      resetPlayState(GOAL_TIME);
      dodgedCount = 24;
      hits = 0;
      totalMoveDist = 18.4;
      enterClearScene();
      return;
    }

    if (sc === 'over') {
      resetPlayState(34.6);
      dodgedCount = 14;
      hits = 3;
      hitParts = ['左頬', 'おでこ', '右頬'];
      totalMoveDist = 12.2;
      kissMarks = [];
      kissMarks.push(placePeripheralKissMark('左頬', -0.4, 0.1, false));
      kissMarks.push(placePeripheralKissMark('おでこ', 0.1, -0.5, false));
      kissMarks.push(placePeripheralKissMark('右頬', 0.4, 0.1, false));
      enterGameOver();
      return;
    }

    if (sc === 'result') {
      const hParam = params.get('hits');
      const sampleHits = hParam !== null ? clamp(parseInt(hParam, 10) || 0, 0, 3) : 2;
      resetPlayState(sampleHits >= 3 ? 42.3 : GOAL_TIME);
      if (sampleHits < 3) elapsed = GOAL_TIME;
      dodgedCount = 17;
      hits = sampleHits;
      clearedRun = sampleHits < 3;
      totalMoveDist = 16.5;
      if (params.get('newbest') === '1') isNewBest = true;
      if (sampleHits === 0) hitParts = [];
      else if (sampleHits === 1) hitParts = ['右頬'];
      else if (sampleHits === 2) hitParts = ['左頬', 'くちびる（重症）'];
      else hitParts = ['左頬', 'おでこ', 'くちびる（重症）'];
      enterResultScene();
      return;
    }

    if (tParam !== null) {
      const tVal = parseFloat(tParam);
      if (Number.isFinite(tVal) && tVal >= 0 && tVal < GOAL_TIME) {
        resetPlayState(tVal);
        scene = 'play';
      }
    }
  }

  // =========================================================================
  // ループ起動（requestAnimationFrame・dt上限 1/30）
  // =========================================================================
  function loop(ts) {
    if (!lastFrameTs) lastFrameTs = ts;
    const rawDt = (ts - lastFrameTs) / 1000;
    lastFrameTs = ts;
    const dt = Math.min(rawDt, 1 / 30);

    update(dt);
    render();
    requestAnimationFrame(loop);
  }

  if (A) {
    A.init({
      getView: function () { return { w: viewW, h: viewH, F: F, baseUnit: baseUnit }; },
      isMobile: isMobileInput,
      onReturnTitle: returnToTitle,
      getUIRects: function () { return uiRects; }
    });
  }

  resize();
  applyDevParams();
  requestAnimationFrame(loop);
  // 動作確認用（テストから状態をのぞく）
  window.__yokero = function () {
    if (mode === 'ateru' && A) {
      return A.getDebugState();
    }
    return { scene: scene, elapsed: elapsed, hits: hits, dodged: dodgedCount, px: px, py: py, ks: projectiles.filter(function (k) { return !k.passed; }).map(function (k) { return { tx: k.tx, ty: k.ty, x: k.x, y: k.y, z: k.z, r: k.hitR, type: k.type }; }), lunge: ossan.pose === 'lunge' ? { tx: ossan.lungeTx, ty: ossan.lungeTy, z: ossan.z } : null };
  };
})();
