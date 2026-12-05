// 当てろ（モード2） - 進行・青年AI・長押し＆はらい操作・勝ち/負け演出・投げキッス命中証明書
(function (global) {
  'use strict';

  const D = global.YDraw;
  const S = global.YSound;

  const UNLOCK_KEY = 'oyasumi_yokero_ateru_v1';
  const SEEN_KEY = 'oyasumi_yokero_ateru_seen_v1';
  const BEST_KEY = 'oyasumi_yokero_ateru_best_v1';

  const GOAL_TIME = 60.0;
  const YOUTH_BASE_Y = -0.26;
  const PILLAR_MIN_X = -1.70;
  const PILLAR_MAX_X = -1.22;
  const PILLAR_CENTER_X = -1.46;
  const BENCH_CENTER_X = 0.96;

  const ATERU_ANNOUNCE = [
    '向かいのホームへの 投げキッスは ご遠慮ください',
    'お客さまに お願いいたします ためは 短めに',
    '2番線の お客さま 新聞での防御に ご協力ください',
    'ホームの壁に キスマークを 貼らないでください'
  ];

  // ホスト（game.js）から受け取る共有コンテキスト
  let host = {
    getView: function () { return { w: 390, h: 844, F: 860, baseUnit: 390 }; },
    isMobile: function () { return true; },
    onReturnTitle: function () {},
    getUIRects: function () { return {}; }
  };

  // 状態
  let subScene = 'ateru-play'; // 'ateru-play' | 'ateru-win' | 'ateru-lose' | 'ateru-result'
  let elapsed = 0;
  let winTime = 0;
  let wonRun = false;
  let isNewBest = false;
  let bestWinTime = loadBestWinTime();

  // カメラ（ねらいに合わせてほんのり動く）
  let camX = 0;
  let camY = 0;
  let shakeTime = 0;
  let shakeMag = 0;

  // 操作・ため・はらい（カーブ）
  let charging = false;
  let chargePointerId = null;
  let chargeTime = 0;
  let spaceCharging = false;
  let humHandle = null;
  let throwCooldown = 0;
  let handPose = 'idle'; // 'idle' | 'charge' | 'throw' | 'winFistPump' | 'loseWipe'
  let handThrowAge = 0;
  let aimScreenX = 195;
  let aimScreenY = 380;
  let ptrTrail = []; // [{x, y, t}] はらい速度検出用

  // おっさん（自分）の吹き出し
  let selfBubbleText = '';
  let selfBubbleTimer = 0;

  // プレイ統計（命中証明書用）
  let thrown = 0;
  let landed = 0;
  let totalChargeTime = 0;
  let maxChargeTime = 0;
  let pillarHits = 0;
  let newspaperRips = 0;
  let wetThrows = 0;
  let boomerangHits = 0;
  let hitFaceMarks = []; // 命中部位図用

  // 進行UI
  let hintTimer = 0;
  let hintAlpha = 1;
  let chime50Played = false;
  let tickerIdx = 0;
  let tickerOffset = 0;
  let tickerText = ATERU_ANNOUNCE[0];

  // エンティティ
  let projectiles = [];
  let stuckMarks = []; // 壁・柱に貼りついた外れキッス（最大10個＋フェード中）
  let popTexts = [];
  let paperScraps = [];
  let nextId = 5000;

  // 青年AI状態
  let youth = createInitialYouth();

  // 勝ち・負け演出用状態
  let cutTimer = 0;
  let trainX = 0;
  let trainStarted = false;
  let trainDoorOpen = 0;
  let youthBoarded = false;
  let showYouthInWindow = false;
  let trainSpeedAlpha = 0;
  let hudAlpha = 1;
  let bannerAlpha = 0;
  let resultData = null;

  function clamp(v, min, max) {
    return v < min ? min : (v > max ? max : v);
  }

  function createInitialYouth() {
    return {
      x: 0.05,
      y: YOUTH_BASE_Y,
      targetX: 0.05,
      crouch: 0,
      targetCrouch: 0,
      crouchTimer: 0,
      lean: 0,
      targetLean: 0,
      leanTimer: 0,
      hits: 0,
      stunTimer: 0,
      postHitGrace: 0,
      hiding: 'none', // 'none' | 'pillar' | 'bench'
      hideTimer: 0,
      shield: 'none', // 'none' | 'newspaper' | 'backpack'
      shieldTimer: 0,
      paperHits: 0,
      paperMarks: [],
      specialCooldown: 4.5,
      wanderTimer: 1.4,
      blinkTimer: 2.2,
      isBlinking: false,
      bubbleText: '',
      bubbleTimer: 0,
      faceMarks: [],
      whiteOut: false,
      sitting: false,
      soulProgress: 0
    };
  }

  // =========================================================================
  // 解放・ベスト記録（localStorage）
  // =========================================================================
  function isUnlocked() {
    try {
      return localStorage.getItem(UNLOCK_KEY) === '1';
    } catch (e) {
      return false;
    }
  }

  function setUnlocked() {
    const was = isUnlocked();
    try {
      localStorage.setItem(UNLOCK_KEY, '1');
    } catch (e) {}
    return !was;
  }

  function hasSeenUnlockAnim() {
    try {
      return localStorage.getItem(SEEN_KEY) === '1';
    } catch (e) {
      return true;
    }
  }

  function markUnlockAnimSeen() {
    try {
      localStorage.setItem(SEEN_KEY, '1');
    } catch (e) {}
  }

  function loadBestWinTime() {
    try {
      const raw = localStorage.getItem(BEST_KEY);
      const n = parseFloat(raw);
      return Number.isFinite(n) && n > 0 && n <= GOAL_TIME ? n : 0;
    } catch (e) {
      return 0;
    }
  }

  function saveBestWinTime(t) {
    const clamped = clamp(t, 0.1, GOAL_TIME);
    if (bestWinTime <= 0 || clamped < bestWinTime - 0.001) {
      bestWinTime = clamped;
      isNewBest = true;
      try {
        localStorage.setItem(BEST_KEY, clamped.toFixed(2));
      } catch (e) {}
    } else {
      isNewBest = false;
    }
  }

  function getBestWinTime() {
    return bestWinTime;
  }

  function formatTimeDecimal(sec) {
    const s = clamp(sec, 0, GOAL_TIME) + 1e-6;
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

  // =========================================================================
  // 投影ヘルパー
  // =========================================================================
  function project(x, y, z) {
    const v = host.getView();
    const safeZ = Math.max(0.12, z);
    const s = v.F / safeZ;
    return {
      x: v.w * 0.5 + (x - camX) * s,
      y: v.h * 0.5 + (y - camY) * s,
      scale: s
    };
  }

  function screenToWorldAt10(sx, sy) {
    const v = host.getView();
    const scale10 = v.F / 10;
    return {
      x: clamp(camX + (sx - v.w * 0.5) / scale10, -2.5, 2.5),
      y: clamp(camY + (sy - v.h * 0.5) / scale10, -2.2, 1.8)
    };
  }

  function getDesperation(sec) {
    if (sec < 15) return 0;
    if (sec < 32) return 1;
    if (sec < 48) return 2;
    return 3;
  }

  function stopHum() {
    if (humHandle) {
      humHandle.stop();
      humHandle = null;
    }
  }

  // =========================================================================
  // 開始・シーン遷移
  // =========================================================================
  function resetState(startT) {
    stopHum();
    const v = host.getView();
    subScene = 'ateru-play';
    elapsed = clamp(startT || 0, 0, 59.5);
    winTime = 0;
    wonRun = false;
    isNewBest = false;

    camX = 0;
    camY = 0;
    shakeTime = 0;
    shakeMag = 0;

    charging = false;
    chargePointerId = null;
    chargeTime = 0;
    spaceCharging = false;
    throwCooldown = 0;
    handPose = 'idle';
    handThrowAge = 0;
    aimScreenX = v.w * 0.5;
    aimScreenY = v.h * 0.44;
    ptrTrail = [];

    selfBubbleText = '';
    selfBubbleTimer = 0;

    thrown = 0;
    landed = 0;
    totalChargeTime = 0;
    maxChargeTime = 0;
    pillarHits = 0;
    newspaperRips = 0;
    wetThrows = 0;
    boomerangHits = 0;
    hitFaceMarks = [];

    hintTimer = elapsed > 1 ? 99 : 0;
    hintAlpha = elapsed > 1 ? 0 : 1;
    chime50Played = elapsed >= 50;
    tickerIdx = 0;
    tickerOffset = 0;
    tickerText = elapsed >= 50 ? '電車がまいります　電車がまいります' : ATERU_ANNOUNCE[0];

    projectiles = [];
    stuckMarks = [];
    popTexts = [];
    paperScraps = [];
    youth = createInitialYouth();
    youth.bubbleText = 'え？';
    youth.bubbleTimer = 1.6;

    cutTimer = 0;
    trainStarted = false;
    trainDoorOpen = 0;
    youthBoarded = false;
    showYouthInWindow = false;
    trainSpeedAlpha = 0;
    hudAlpha = 1;
    bannerAlpha = 0;
    resultData = null;
  }

  function start(startT) {
    S.unlock();
    S.startAmbient();
    S.playStamp();
    resetState(startT || 0);
  }

  function enterWinScene() {
    stopHum();
    charging = false;
    spaceCharging = false;
    subScene = 'ateru-win';
    wonRun = true;
    winTime = elapsed;
    saveBestWinTime(winTime);

    projectiles = [];
    cutTimer = 0;
    hudAlpha = 1;
    bannerAlpha = 0;
    handPose = 'winFistPump';
    selfBubbleText = '';
    selfBubbleTimer = 0;

    // 青年：真っ白になってベンチにすとんと座りこむ
    youth.whiteOut = true;
    youth.sitting = true;
    youth.shield = 'none';
    youth.hiding = 'none';
    youth.crouch = 0;
    youth.lean = 0;
    youth.stunTimer = 0;
    youth.soulProgress = 0;
    youth.bubbleText = '';
    youth.bubbleTimer = 0;
    youth.x = BENCH_CENTER_X;
    youth.targetX = BENCH_CENTER_X;
  }

  function enterLoseScene() {
    stopHum();
    charging = false;
    spaceCharging = false;
    subScene = 'ateru-lose';
    wonRun = false;
    elapsed = GOAL_TIME;

    projectiles = [];
    cutTimer = 0;
    hudAlpha = 1;
    bannerAlpha = 0;
    handPose = 'idle';
    selfBubbleText = '';
    selfBubbleTimer = 0;

    youth.shield = 'none';
    youth.hiding = 'none';
    youth.crouch = 0;
    youth.lean = 0;
    youth.stunTimer = 0;
    youth.bubbleText = '';
    youth.bubbleTimer = 0;

    const v = host.getView();
    const m = D.getTailWindowRect(v.w, v.h, 0);
    trainX = -m.totalLen - 60;
    trainStarted = false;
    trainDoorOpen = 0;
    youthBoarded = false;
    showYouthInWindow = false;
    trainSpeedAlpha = 0.4;
    tickerText = '電車がまいります　電車がまいります';
    S.playChime();
  }

  function enterResultScene() {
    stopHum();
    subScene = 'ateru-result';
    resultData = buildCertificate();
    S.playStamp();
  }

  // =========================================================================
  // 結果画面「投げキッス命中証明書」（所見14種）
  // =========================================================================
  function buildCertificate() {
    const now = new Date();
    const dateStr = now.getFullYear() + '年' + (now.getMonth() + 1) + '月' + now.getDate() + '日';
    const acc = thrown > 0 ? ((landed / thrown) * 100).toFixed(1) + '%' : '0.0%';
    const avgCharge = thrown > 0 ? (totalChargeTime / thrown).toFixed(1) + '秒' : '0.0秒';
    const maxCharge = maxChargeTime.toFixed(1) + '秒';

    let complexion = 'ふつう';
    if (landed >= 3) complexion = '真っ白';
    else if (landed >= 1) complexion = '青い';

    let stampText = '片想い';
    if (wonRun && thrown === 3 && landed === 3) stampText = '百発百中';
    else if (wonRun) stampText = '成就';

    // 所見（14パターンから条件で選定）
    let remark = '';
    if (wonRun && thrown === 3 && landed === 3) {
      remark = '無駄打ちゼロ。おっさんの本気を見た。';
    } else if (!wonRun && thrown >= 30) {
      remark = '数打てば当たる、わけではなかった。';
    } else if (maxChargeTime >= 3.0) {
      remark = 'ためが長すぎて、もはや祈りだった。';
    } else if (pillarHits >= 5) {
      remark = '柱がいちばん愛された。';
    } else if (landed === 0) {
      remark = '青年は無傷。おっさんの心は全治2週間。';
    } else if (wonRun && winTime <= 10.0) {
      remark = '電光石火の3連撃。青年に就活の余力は残っていない。';
    } else if (wonRun && newspaperRips >= 1) {
      remark = '新聞紙の壁を突き破る愛の貫通力。';
    } else if (wonRun && boomerangHits >= 1) {
      remark = '魔球のような投げそこねが青年をとらえた。';
    } else if (wetThrows >= 5) {
      remark = 'しめり気が多すぎる。向かいのホームの湿度が上がった。';
    } else if (!wonRun && landed === 2) {
      remark = 'あと1発で既成事実だった。電車が憎い。';
    } else if (!wonRun && landed === 1) {
      remark = '頬に1発の爪痕。青年はしばらく各駅停車を避ける見込み。';
    } else if (wonRun && thrown >= 20) {
      remark = '壁じゅうがキスマークだらけ。駅員の清掃が大変である。';
    } else if (wonRun && winTime >= 50.0) {
      remark = '発車ベルすれすれの執念。人生をかけた一撃だった。';
    } else if (wonRun) {
      remark = '見事な命中精度。青年はベンチでしばらく動けない模様。';
    } else {
      remark = '青年は電車へ駆け込んだ。また明日、同じホームで。';
    }

    return {
      dateStr: dateStr,
      winTimeStr: wonRun ? formatTimeDecimal(winTime) : '',
      thrown: thrown,
      landed: landed,
      accuracyStr: acc,
      avgChargeStr: avgCharge,
      maxChargeStr: maxCharge,
      complexion: complexion,
      remark: remark,
      stampText: stampText,
      faceMarks: hitFaceMarks.slice(),
      isNewBest: wonRun && isNewBest
    };
  }

  // =========================================================================
  // 開発用プリセットシーン（?scene=ateru-win / ateru-lose / ateru-result）
  // =========================================================================
  function openDevScene(sc, params) {
    resetState(0);
    if (sc === 'ateru-win') {
      elapsed = 24.6;
      thrown = 7;
      landed = 3;
      totalChargeTime = 5.4;
      maxChargeTime = 1.6;
      hitFaceMarks = [
        { id: 7601, nx: -0.42, ny: 0.16, rot: -0.22 },
        { id: 7602, nx: 0.38, ny: 0.12, rot: 0.24 },
        { id: 7603, nx: -0.05, ny: -0.44, rot: -0.12 }
      ];
      youth.hits = 3;
      youth.faceMarks = hitFaceMarks.slice();
      addStuckMark(-1.44, -0.35, true, 1.0);
      addStuckMark(-0.45, -0.55, false, 1.0);
      addStuckMark(0.35, -0.22, false, 1.2);
      enterWinScene();
      cutTimer = 1.6;
      return;
    }

    if (sc === 'ateru-lose') {
      elapsed = GOAL_TIME;
      thrown = 14;
      landed = 1;
      totalChargeTime = 11.2;
      maxChargeTime = 1.9;
      pillarHits = 3;
      hitFaceMarks = [{ id: 7610, nx: 0.44, ny: 0.18, rot: 0.22 }];
      youth.hits = 1;
      youth.faceMarks = hitFaceMarks.slice();
      addStuckMark(-1.46, -0.52, true, 1.0);
      addStuckMark(-1.40, 0.24, true, 0.9);
      addStuckMark(-0.55, -0.40, false, 1.1);
      addStuckMark(0.18, -0.68, false, 1.3);
      addStuckMark(0.85, -0.15, false, 0.95);
      addStuckMark(1.22, 0.35, false, 1.0);
      enterLoseScene();
      trainStarted = true;
      if (params && params.get('phase') === 'train') {
        cutTimer = 1.95;
        youthBoarded = true;
        showYouthInWindow = true;
      } else {
        cutTimer = 3.75;
        youthBoarded = true;
        showYouthInWindow = true;
        handPose = 'loseWipe';
      }
      return;
    }

    if (sc === 'ateru-result') {
      const winParam = params ? params.get('win') : null;
      const isLoseSample = winParam === '0';
      const perfectSample = params && params.get('thrown') === '3';
      wonRun = !isLoseSample;
      winTime = 24.8;
      elapsed = isLoseSample ? GOAL_TIME : winTime;
      thrown = perfectSample ? 3 : (isLoseSample ? 32 : 9);
      landed = isLoseSample ? 1 : 3;
      totalChargeTime = thrown * 0.85;
      maxChargeTime = isLoseSample ? 3.4 : 1.7;
      pillarHits = isLoseSample ? 5 : 2;
      if (params && params.get('newbest') === '1') isNewBest = true;
      hitFaceMarks = landed === 3 ? [
        { id: 7701, nx: -0.45, ny: 0.16, rot: -0.24 },
        { id: 7702, nx: 0.42, ny: 0.12, rot: 0.22 },
        { id: 7703, nx: 0.04, ny: -0.46, rot: -0.14 }
      ] : [
        { id: 7704, nx: -0.42, ny: 0.20, rot: -0.20 }
      ];
      enterResultScene();
    }
  }

  // =========================================================================
  // 入力・発射処理
  // =========================================================================
  function beginCharge(sx, sy, pointerId, viaSpace) {
    if (subScene !== 'ateru-play') return;
    if (charging || throwCooldown > 0) return;

    S.unlock();
    S.startAmbient();

    charging = true;
    spaceCharging = !!viaSpace;
    chargePointerId = pointerId != null ? pointerId : null;
    chargeTime = 0;
    aimScreenX = sx;
    aimScreenY = sy;
    ptrTrail = [{ x: sx, y: sy, t: performance.now() }];
    handPose = 'charge';
    selfBubbleText = 'ん〜';
    selfBubbleTimer = 99;
    humHandle = S.startChargeHum();
  }

  function updateAim(sx, sy) {
    aimScreenX = sx;
    aimScreenY = sy;
    if (charging) {
      const now = performance.now();
      ptrTrail.push({ x: sx, y: sy, t: now });
      while (ptrTrail.length > 10 || (ptrTrail.length > 2 && now - ptrTrail[0].t > 120)) {
        ptrTrail.shift();
      }
    }
  }

  function computeFlickVx() {
    if (ptrTrail.length < 2) return 0;
    const last = ptrTrail[ptrTrail.length - 1];
    let ref = ptrTrail[0];
    for (let i = ptrTrail.length - 2; i >= 0; i--) {
      if (last.t - ptrTrail[i].t >= 25) {
        ref = ptrTrail[i];
        break;
      }
    }
    const dtMs = Math.max(16, last.t - ref.t);
    return ((last.x - ref.x) / dtMs) * 1000;
  }

  function releaseCharge() {
    if (!charging || subScene !== 'ateru-play') return;
    stopHum();
    charging = false;
    spaceCharging = false;
    chargePointerId = null;

    const cTime = chargeTime;
    const flickVx = computeFlickVx();
    ptrTrail = [];

    thrown++;
    totalChargeTime += cTime;
    if (cTime > maxChargeTime) maxChargeTime = cTime;

    const target = screenToWorldAt10(aimScreenX, aimScreenY);
    const isFlick = Math.abs(flickVx) >= 480;

    let type = 'normal';
    let dur = 1.20;
    let hitR = 0.45;
    let sizeMul = 1.04;
    let wayX = target.x;
    let wayY = target.y;

    if (isFlick) {
      type = 'boomerang';
      dur = 1.48;
      hitR = 0.46;
      sizeMul = 1.05;
      const dir = flickVx >= 0 ? 1 : -1;
      wayX = target.x + dir * 2.55;
      wayY = target.y - 0.55;
    } else if (cTime < 0.4) {
      type = 'straight';
      dur = 0.90;
      hitR = 0.35;
      sizeMul = 0.84;
    } else if (cTime >= 1.2) {
      type = 'wet';
      dur = 1.80;
      hitR = 0.84;
      sizeMul = 1.48;
      wetThrows++;
    }

    const desp = getDesperation(elapsed);
    const baseDelay = 0.26 + Math.random() * 0.19 - desp * 0.025;
    const mistakeChance = Math.max(0.12, 0.28 - desp * 0.045);

    projectiles.push({
      id: nextId++,
      type: type,
      sx: camX + 0.06,
      sy: camY + 0.34,
      x: camX + 0.06,
      y: camY + 0.34,
      z: 0.30,
      tx: target.x,
      ty: target.y,
      wayX: wayX,
      wayY: wayY,
      dur: dur,
      age: 0,
      hitR: hitR,
      sizeMul: sizeMul,
      tilt: isFlick ? (flickVx >= 0 ? 0.38 : -0.38) : (Math.random() - 0.5) * 0.2,
      rot: Math.random() * Math.PI * 2,
      reacted: false,
      reactDelay: clamp(baseDelay, 0.22, 0.45),
      aiMistake: Math.random() < mistakeChance
    });

    throwCooldown = 0.50;
    handPose = 'throw';
    handThrowAge = 0;
    selfBubbleText = isFlick ? 'あっ♡' : 'まっ♡';
    selfBubbleTimer = 0.46;
    S.playCloseKissThrow(type === 'straight' ? 1.14 : (type === 'wet' ? 0.86 : 1.0));
  }

  // =========================================================================
  // 壁・柱のキスマーク＆ポップ文字・新聞紙片
  // =========================================================================
  function addStuckMark(wx, wy, onPillar, sizeMul) {
    stuckMarks.push({
      id: nextId++,
      wx: wx,
      wy: wy,
      onPillar: !!onPillar,
      sizeMul: sizeMul || 1.0,
      rot: (Math.random() - 0.5) * 0.85,
      alpha: 0.86,
      fading: false
    });
    // アクティブ（フェード中でない）が10個を超えたら古いものから薄くなって消える
    let activeCount = 0;
    for (let i = 0; i < stuckMarks.length; i++) {
      if (!stuckMarks[i].fading) activeCount++;
    }
    if (activeCount > 10) {
      for (let i = 0; i < stuckMarks.length; i++) {
        if (!stuckMarks[i].fading) {
          stuckMarks[i].fading = true;
          activeCount--;
          if (activeCount <= 10) break;
        }
      }
    }
  }

  function addPopText(wx, wy, text, color) {
    const p = project(wx, wy, 10);
    popTexts.push({
      id: nextId++,
      text: text,
      x: p.x,
      y: p.y,
      color: color || D.COL.INK,
      rot: (Math.random() - 0.5) * 0.25,
      age: 0,
      maxAge: 0.72
    });
  }

  function spawnPaperScraps(wx, wy) {
    for (let i = 0; i < 8; i++) {
      paperScraps.push({
        id: nextId++,
        wx: wx + (Math.random() - 0.5) * 0.6,
        wy: wy + (Math.random() - 0.5) * 0.5,
        vx: (Math.random() - 0.5) * 1.9,
        vy: -0.6 - Math.random() * 1.1,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 8,
        size: 0.14 + Math.random() * 0.12,
        age: 0,
        maxAge: 1.05
      });
    }
  }

  // =========================================================================
  // 青年AI（ため読み・飛翔体回避・4つの特技）
  // =========================================================================
  function getYouthFaceWorld() {
    const crouchDrop = youth.crouch * 0.62;
    return {
      x: youth.x + youth.lean * 0.24,
      y: youth.y - 0.22 + crouchDrop
    };
  }

  function triggerSpecial(preferred) {
    const desp = getDesperation(elapsed);
    const pool = preferred ? [preferred] : (
      desp === 0 ? ['pillar', 'newspaper'] :
      desp === 1 ? ['pillar', 'newspaper', 'backpack'] :
      ['pillar', 'newspaper', 'bench', 'backpack']
    );
    const choice = pool[Math.floor(Math.random() * pool.length)];

    if (choice === 'pillar') {
      youth.hiding = 'pillar';
      youth.hideTimer = 2.3 + Math.random() * 1.1;
      youth.targetX = PILLAR_CENTER_X;
      youth.shield = 'none';
      youth.targetCrouch = 0;
      youth.bubbleText = 'すっ';
      youth.bubbleTimer = 0.65;
    } else if (choice === 'bench') {
      youth.hiding = 'bench';
      youth.hideTimer = 2.0;
      youth.targetX = BENCH_CENTER_X;
      youth.targetCrouch = 1.0;
      youth.shield = 'none';
      youth.bubbleText = 'ひっ！';
      youth.bubbleTimer = 0.65;
    } else if (choice === 'newspaper') {
      youth.shield = 'newspaper';
      youth.shieldTimer = 4.6;
      youth.paperHits = 0;
      youth.paperMarks = [];
      youth.hiding = 'none';
      youth.targetCrouch = 0;
      youth.bubbleText = 'バサッ';
      youth.bubbleTimer = 0.65;
    } else if (choice === 'backpack') {
      youth.shield = 'backpack';
      youth.shieldTimer = 2.6;
      youth.hiding = 'none';
      youth.targetCrouch = 0;
      youth.bubbleText = 'ぎゅっ';
      youth.bubbleTimer = 0.65;
    }

    youth.specialCooldown = Math.max(2.6, 5.8 - desp * 0.95) + Math.random() * 1.5;
  }

  function updateYouthAI(dt) {
    // まばたき
    youth.blinkTimer -= dt;
    if (youth.blinkTimer <= 0) {
      if (youth.isBlinking) {
        youth.isBlinking = false;
        youth.blinkTimer = 2.2 + Math.random() * 2.4;
      } else {
        youth.isBlinking = true;
        youth.blinkTimer = 0.12;
      }
    }
    if (youth.bubbleTimer > 0) {
      youth.bubbleTimer -= dt;
      if (youth.bubbleTimer <= 0) youth.bubbleText = '';
    }
    if (youth.postHitGrace > 0) youth.postHitGrace = Math.max(0, youth.postHitGrace - dt);

    // 命中硬直（0.8秒びくっと固まって動けない）
    if (youth.stunTimer > 0) {
      youth.stunTimer = Math.max(0, youth.stunTimer - dt);
      youth.lean *= Math.exp(-8 * dt);
      return;
    }

    const desp = getDesperation(elapsed);
    const moveSpeed = 1.65 + desp * 0.42;

    // 隠れ状態（柱の陰 / ベンチの下）のタイマー更新
    if (youth.hiding !== 'none') {
      youth.hideTimer -= dt;
      if (youth.hiding === 'pillar') {
        youth.targetX = PILLAR_CENTER_X;
        youth.targetCrouch = 0;
      } else if (youth.hiding === 'bench') {
        youth.targetX = BENCH_CENTER_X;
        youth.targetCrouch = 1.0;
      }
      if (youth.hideTimer <= 0) {
        const prev = youth.hiding;
        youth.hiding = 'none';
        youth.targetCrouch = 0;
        youth.targetX = prev === 'pillar' ? -0.45 : 0.25;
      }
    }

    // 防御アイテム（新聞 / リュック）のタイマー更新
    if (youth.shield !== 'none') {
      youth.shieldTimer -= dt;
      if (youth.shieldTimer <= 0) {
        youth.shield = 'none';
      }
    }

    // しゃがみ・体そらしタイマー
    if (youth.hiding === 'none') {
      if (youth.crouchTimer > 0) {
        youth.crouchTimer -= dt;
        if (youth.crouchTimer <= 0) youth.targetCrouch = 0;
      }
      if (youth.leanTimer > 0) {
        youth.leanTimer -= dt;
        if (youth.leanTimer <= 0) youth.targetLean = 0;
      }
    }

    // 1. ため読み（ためが長いほど、ねらいの位置から離れる方向へ逃げはじめる）
    if (charging && youth.hiding === 'none' && chargeTime > 0.32) {
      const aimW = screenToWorldAt10(aimScreenX, aimScreenY);
      const dx = youth.x - aimW.x;
      if (Math.abs(dx) < 0.92) {
        const fleeDir = dx >= 0 ? 1 : -1;
        // 端に詰まっているなら逆側へ逃げる
        let dir = fleeDir;
        if (youth.x > 1.15 && dir > 0) dir = -1;
        if (youth.x < -1.05 && dir < 0) dir = 1;
        const urgency = clamp((chargeTime - 0.32) * (0.85 + desp * 0.25), 0.2, 1.35);
        youth.targetX = clamp(youth.targetX + dir * urgency * dt * 1.65, -1.20, 1.36);
      }
    }

    // 2. 発射されたキッスを見て避ける（反応遅れ 0.25〜0.45秒＋ミスあり）
    if (youth.hiding === 'none') {
      for (let i = 0; i < projectiles.length; i++) {
        const k = projectiles[i];
        if (k.reacted || k.age < k.reactDelay) continue;
        k.reacted = true;

        const face = getYouthFaceWorld();
        const dist = Math.hypot(k.tx - face.x, k.ty - face.y);
        const remTime = Math.max(0.05, k.dur - k.age);

        if (dist < k.hitR + 0.65 && remTime > 0.14) {
          if (k.aiMistake) {
            // ミス：反応が鈍い・逆向きに少し傾く
            youth.targetLean = (k.tx >= youth.x ? 0.35 : -0.35);
            youth.leanTimer = 0.4;
            youth.bubbleText = 'あっ';
            youth.bubbleTimer = 0.45;
            continue;
          }

          // 特技でやり過ごせるならたまに使う
          if (youth.shield === 'none' && youth.specialCooldown <= 0 && Math.random() < (0.28 + desp * 0.10)) {
            if (youth.x < -0.55 && Math.random() < 0.5) triggerSpecial('pillar');
            else if (youth.x > 0.45 && Math.random() < 0.45) triggerSpecial('bench');
            else triggerSpecial(Math.random() < 0.55 ? 'newspaper' : 'backpack');
            continue;
          }

          // 横ステップ / しゃがみ / 体そらし から選択
          const r = Math.random();
          if (k.ty < youth.y + 0.12 && r < 0.34) {
            youth.targetCrouch = 1.0;
            youth.crouchTimer = 0.68;
          } else if (r < 0.62) {
            // 体をそらす＋少し横移動
            const away = (k.tx >= youth.x) ? -1 : 1;
            youth.targetLean = away;
            youth.leanTimer = 0.62;
            youth.targetX = clamp(youth.x + away * (0.45 + desp * 0.08), -1.18, 1.36);
          } else {
            // 大きく横ステップ
            let away = (k.tx >= youth.x) ? -1 : 1;
            if (youth.x < -0.95 && away < 0) away = 1;
            if (youth.x > 1.05 && away > 0) away = -1;
            youth.targetX = clamp(youth.x + away * (0.78 + desp * 0.14), -1.18, 1.36);
          }
        }
      }
    }

    // 3. 定期的な特技発動とホーム上のうろうろ
    if (youth.hiding === 'none') {
      youth.specialCooldown -= dt;
      if (youth.specialCooldown <= 0 && youth.shield === 'none') {
        triggerSpecial(null);
      }

      youth.wanderTimer -= dt;
      if (youth.wanderTimer <= 0 && !charging) {
        youth.wanderTimer = Math.max(0.75, 1.8 - desp * 0.28) + Math.random() * 0.9;
        youth.targetX = clamp(-1.05 + Math.random() * 2.35, -1.15, 1.35);
      }
    }

    // 位置・しゃがみ・傾きのスムーズ補間
    const dx = youth.targetX - youth.x;
    const maxStep = moveSpeed * (youth.hiding !== 'none' ? 1.35 : 1.0) * dt;
    if (Math.abs(dx) <= maxStep) youth.x = youth.targetX;
    else youth.x += Math.sign(dx) * maxStep;

    youth.crouch += (youth.targetCrouch - youth.crouch) * (1 - Math.exp(-11 * dt));
    youth.lean += (youth.targetLean - youth.lean) * (1 - Math.exp(-12 * dt));
  }

  // =========================================================================
  // 飛翔体更新＆命中判定（手前 z=0.3 → 奥 z=10）
  // =========================================================================
  function updateProjectiles(dt) {
    for (let i = projectiles.length - 1; i >= 0; i--) {
      const k = projectiles[i];
      k.age += dt;
      const u = clamp(k.age / k.dur, 0, 1);

      // z が 0.3 → 10.0 へ飛んで小さくなる
      k.z = 0.30 + 9.70 * u;

      if (k.type === 'boomerang') {
        const inv = 1 - u;
        k.x = inv * inv * k.sx + 2 * inv * u * k.wayX + u * u * k.tx;
        k.y = inv * inv * k.sy + 2 * inv * u * k.wayY + u * u * k.ty;
        k.tilt = (u < 0.5 ? 0.42 : -0.34) * (k.wayX >= k.tx ? 1 : -1);
      } else {
        k.x = k.sx + (k.tx - k.sx) * u;
        // ほんのり山なり弧
        const arc = Math.sin(u * Math.PI) * (k.type === 'wet' ? -0.22 : -0.10);
        k.y = k.sy + (k.ty - k.sy) * u + arc;
      }

      if (u >= 1) {
        resolveLanding(k);
        projectiles.splice(i, 1);
      }
    }
  }

  function resolveLanding(k) {
    const pan = clamp(k.x / 1.6, -0.85, 0.85);

    // 1. メイン柱への命中（柱の陰に隠れていても柱にペタッと貼りつく）
    if (k.x >= PILLAR_MIN_X - 0.04 && k.x <= PILLAR_MAX_X + 0.04 && k.y >= -2.75 && k.y <= 1.62) {
      pillarHits++;
      addStuckMark(clamp(k.x, PILLAR_MIN_X + 0.06, PILLAR_MAX_X - 0.06), k.y, true, k.sizeMul);
      S.playWallStick(pan);
      addPopText(k.x, k.y - 0.18, 'ぺたっ', D.COL.INK);
      return;
    }

    // 柱の陰に完全に隠れている間は青年には当たらない
    const hidingBehindPillar = (youth.hiding === 'pillar' && Math.abs(youth.x - PILLAR_CENTER_X) < 0.35);

    if (!hidingBehindPillar) {
      const face = getYouthFaceWorld();

      // 2. 新聞シールド判定（新聞は2回で破れる）
      if (youth.shield === 'newspaper') {
        const nwHalf = 0.78 + k.hitR * 0.25;
        if (Math.abs(k.x - youth.x) < nwHalf && k.y >= face.y - 0.58 && k.y <= face.y + 0.72) {
          youth.paperHits++;
          youth.paperMarks.push({
            id: nextId++,
            ox: clamp(k.x - youth.x, -0.52, 0.52),
            oy: clamp(k.y - youth.y, -0.50, 0.35),
            rot: (Math.random() - 0.5) * 0.6
          });
          if (youth.paperHits >= 2) {
            newspaperRips++;
            youth.shield = 'none';
            S.playPaperRip(pan);
            spawnPaperScraps(youth.x, face.y + 0.1);
            addPopText(youth.x, face.y - 0.2, 'ビリッ！', D.COL.LIP);
            youth.bubbleText = '破れたっ！';
            youth.bubbleTimer = 0.9;
          } else {
            S.playWallStick(pan);
            addPopText(k.x, k.y - 0.16, 'ぺたっ', D.COL.INK);
          }
          return;
        }
      }

      // 3. リュック前抱え防御判定（胸〜あご下を守る）
      if (youth.shield === 'backpack') {
        if (Math.abs(k.x - youth.x) < 0.56 + k.hitR * 0.22 && k.y >= face.y + 0.14 && k.y <= face.y + 1.18) {
          S.playWallStick(pan);
          addPopText(k.x, k.y - 0.16, 'ボフッ', D.COL.INK);
          return;
        }
      }

      // 4. ベンチの下にもぐっているとき：ベンチ座面がガード
      if (youth.hiding === 'bench' && Math.abs(youth.x - BENCH_CENTER_X) < 0.45) {
        if (k.x >= 0.28 && k.x <= 1.66 && k.y >= 1.02 && k.y <= 1.56) {
          addStuckMark(k.x, k.y, false, k.sizeMul);
          S.playWallStick(pan);
          addPopText(k.x, k.y - 0.16, 'ぺたっ', D.COL.INK);
          return;
        }
      }

      // 5. 青年本体（顔＋上半身）への命中判定
      const dxFace = k.x - face.x;
      const dyFace = k.y - face.y;
      const faceDist = Math.hypot(dxFace, dyFace);
      const hitHead = faceDist < (k.hitR + 0.34);
      const hitTorso = (
        youth.hiding !== 'bench' &&
        Math.abs(k.x - youth.x) < (k.hitR * 0.65 + 0.36) &&
        k.y > face.y + 0.10 &&
        k.y < face.y + 0.95
      );

      if ((hitHead || hitTorso) && youth.postHitGrace <= 0) {
        registerYouthHit(k, dxFace, dyFace, pan);
        return;
      }
    }

    // 6. 外れ：向かいの壁にぺたっと貼りついて残る
    const wallY = clamp(k.y, -2.3, 1.48);
    addStuckMark(k.x, wallY, false, k.sizeMul);
    S.playWallStick(pan);
    addPopText(k.x, wallY - 0.16, 'ぺたっ', D.COL.INK);
  }

  function registerYouthHit(k, dxFace, dyFace, pan) {
    landed++;
    youth.hits = landed;
    youth.stunTimer = 0.80;
    youth.postHitGrace = 0.25;
    youth.shield = 'none';
    youth.hiding = 'none';
    youth.targetCrouch = 0;
    youth.targetLean = 0;
    if (k.type === 'boomerang') boomerangHits++;

    // 顔上の命中位置を正規化してキスマークを貼る
    let nx = clamp(dxFace / 0.46, -0.68, 0.68);
    let ny = clamp(dyFace / 0.56, -0.62, 0.68);
    // すでに近い位置にある場合はわずかにずらす
    for (let i = 0; i < youth.faceMarks.length; i++) {
      const m = youth.faceMarks[i];
      if (Math.hypot(m.nx - nx, m.ny - ny) < 0.28) {
        nx = clamp(-m.nx * 0.85 + (Math.random() - 0.5) * 0.2, -0.65, 0.65);
        ny = clamp(ny + (Math.random() - 0.5) * 0.3, -0.58, 0.62);
      }
    }
    const mark = {
      id: nextId++,
      nx: nx,
      ny: ny,
      rot: (nx < 0 ? -0.22 : 0.22) + (Math.random() - 0.5) * 0.18
    };
    youth.faceMarks.push(mark);
    hitFaceMarks.push(mark);

    S.playFarHit(pan);
    shakeTime = 0.22;
    shakeMag = 8;
    const face = getYouthFaceWorld();
    addPopText(face.x, face.y - 0.42, 'ちゅっ', D.COL.LIP);
    youth.bubbleText = landed === 1 ? 'うわっ！' : (landed === 2 ? 'やめて…！' : '……');
    youth.bubbleTimer = 0.95;

    if (landed >= 3) {
      enterWinScene();
    }
  }

  // =========================================================================
  // 毎フレーム更新
  // =========================================================================
  function update(dt) {
    if (shakeTime > 0) shakeTime = Math.max(0, shakeTime - dt);

    // フェードアウト中の外れキスマーク更新
    for (let i = stuckMarks.length - 1; i >= 0; i--) {
      if (stuckMarks[i].fading) {
        stuckMarks[i].alpha -= dt * 0.85;
        if (stuckMarks[i].alpha <= 0) stuckMarks.splice(i, 1);
      }
    }

    // ポップ文字更新
    for (let i = popTexts.length - 1; i >= 0; i--) {
      popTexts[i].age += dt;
      if (popTexts[i].age >= popTexts[i].maxAge) popTexts.splice(i, 1);
    }

    // 破れた新聞紙片更新
    for (let i = paperScraps.length - 1; i >= 0; i--) {
      const s = paperScraps[i];
      s.age += dt;
      s.wx += s.vx * dt;
      s.wy += s.vy * dt;
      s.vy += 3.2 * dt;
      s.rot += s.vrot * dt;
      if (s.age >= s.maxAge) paperScraps.splice(i, 1);
    }

    if (subScene === 'ateru-play') {
      updatePlay(dt);
    } else if (subScene === 'ateru-win') {
      updateWin(dt);
    } else if (subScene === 'ateru-lose') {
      updateLose(dt);
    }
  }

  function updatePlay(dt) {
    const v = host.getView();

    // カメラがねらい方向へわずかに追従（一人称の生々しさ）
    const targetCamX = clamp(((aimScreenX - v.w * 0.5) / Math.max(1, v.w)) * 0.42, -0.25, 0.25);
    const targetCamY = clamp(((aimScreenY - v.h * 0.5) / Math.max(1, v.h)) * 0.24, -0.15, 0.15);
    camX += (targetCamX - camX) * (1 - Math.exp(-7 * dt));
    camY += (targetCamY - camY) * (1 - Math.exp(-7 * dt));

    // クールダウン・手の戻り
    if (throwCooldown > 0) {
      throwCooldown = Math.max(0, throwCooldown - dt);
    }
    if (handPose === 'throw') {
      handThrowAge += dt;
      if (handThrowAge >= 0.48) {
        handPose = charging ? 'charge' : 'idle';
      }
    } else if (!charging) {
      handPose = 'idle';
    }

    // ため中の吹き出し伸ばし
    if (charging) {
      chargeTime += dt;
      const waves = Math.min(7, 1 + Math.floor(chargeTime * 2.4));
      selfBubbleText = (chargeTime >= 1.2 ? 'んっ' : 'ん') + '〜'.repeat(waves);
      selfBubbleTimer = 0.2;
    } else if (selfBubbleTimer > 0) {
      selfBubbleTimer -= dt;
      if (selfBubbleTimer <= 0) selfBubbleText = '';
    }

    // 操作ヒント（最初の3.5秒）
    if (hintTimer < 4.5) {
      hintTimer += dt;
      if (hintTimer <= 2.7) hintAlpha = Math.min(1, hintTimer / 0.2);
      else if (hintTimer < 3.5) {
        const f = (hintTimer - 2.7) / 0.8;
        hintAlpha = (1 - f) * (1 - f);
      } else {
        hintAlpha = 0;
      }
    }

    // 経過時間＆60秒タイムアップ負け
    elapsed += dt;
    if (elapsed >= 50 && !chime50Played) {
      chime50Played = true;
      S.playChime();
      tickerText = '電車がまいります　電車がまいります';
      tickerOffset = 0;
    }
    if (elapsed >= GOAL_TIME) {
      enterLoseScene();
      return;
    }

    // 電光掲示板スクロール
    tickerOffset += dt * 78;
    const estWidth = tickerText.length * 16 + v.w + 40;
    if (tickerOffset > estWidth) {
      tickerOffset = 0;
      if (elapsed >= 50) {
        tickerText = '電車がまいります　電車がまいります';
      } else {
        tickerIdx = (tickerIdx + 1) % ATERU_ANNOUNCE.length;
        tickerText = ATERU_ANNOUNCE[tickerIdx];
      }
    }

    updateYouthAI(dt);
    updateProjectiles(dt);
  }

  // 勝ち演出（約3.8秒）：真っ白でベンチ座りこみ＋魂＋ガッツポーズ＋「既成事実。」
  function updateWin(dt) {
    cutTimer += dt;
    camX += (0.22 - camX) * Math.min(1, dt * 3.5);
    camY += (0 - camY) * Math.min(1, dt * 3.5);
    hudAlpha = clamp(1 - cutTimer / 0.45, 0, 1);

    if (cutTimer >= 0.35) {
      youth.soulProgress = clamp((cutTimer - 0.35) / 2.2, 0, 1);
    }
    if (cutTimer >= 1.55) {
      bannerAlpha = clamp((cutTimer - 1.55) / 0.48, 0, 1);
    }
    if (cutTimer >= 3.85) {
      enterResultScene();
    }
  }

  // 負け演出（約5.4秒）：電車到着→青年乗り込み＆窓でほっとした顔→出発→外れキッスだけ残る→汗拭き→「また、明日。」
  function updateLose(dt) {
    cutTimer += dt;
    camX += (0 - camX) * Math.min(1, dt * 3.5);
    camY += (0 - camY) * Math.min(1, dt * 3.5);
    if (cutTimer > 0.6) hudAlpha = clamp(1 - (cutTimer - 0.6) / 0.45, 0, 1);

    const v = host.getView();
    const m0 = D.getTailWindowRect(v.w, v.h, 0);
    const startX = -m0.totalLen - 40;
    // 2両目（c=1）の窓（s=2）がちょうど画面中央に停まる位置
    const slotW = (m0.carW - 44) / 4;
    const winCenterInTrain = (m0.carW + m0.gap) + 22 + slotW * 2.5;
    const stopX = v.w * 0.52 - winCenterInTrain;
    const exitX = v.w + 120;

    if (cutTimer >= 0.1 && !trainStarted) {
      trainStarted = true;
      S.playTrainPass(3.2);
    }

    if (trainStarted) {
      if (cutTimer < 1.15) {
        const u = clamp((cutTimer - 0.1) / 1.05, 0, 1);
        const ease = 1 - Math.pow(1 - u, 2.2);
        trainX = startX + (stopX - startX) * ease;
        trainSpeedAlpha = 0.42 * (1 - u);
      } else if (cutTimer < 2.55) {
        // 停車中：ドアが開き、青年が乗りこんで窓の向こうでほっとした顔→ドア閉まる
        trainX = stopX;
        trainSpeedAlpha = 0;
        const p = (cutTimer - 1.15) / 1.40;
        if (p < 0.25) trainDoorOpen = p / 0.25;
        else if (p < 0.72) {
          trainDoorOpen = 1;
          youthBoarded = true;
          showYouthInWindow = true;
        } else {
          trainDoorOpen = Math.max(0, 1 - (p - 0.72) / 0.28);
          showYouthInWindow = true;
        }
      } else {
        // 発車して右へ去る
        youthBoarded = true;
        showYouthInWindow = true;
        trainDoorOpen = 0;
        const u = clamp((cutTimer - 2.55) / 1.05, 0, 1);
        trainX = stopX + (exitX - stopX) * (u * u);
        trainSpeedAlpha = 0.36 * u;
      }
    }

    // 電車が去ったあと：画面下でそっとタオルで汗をふく＋「また、明日。」
    if (cutTimer >= 3.35) {
      handPose = 'loseWipe';
    }
    if (cutTimer >= 3.70) {
      bannerAlpha = clamp((cutTimer - 3.70) / 0.50, 0, 1);
    }
    if (cutTimer >= 5.55) {
      enterResultScene();
    }
  }

  // =========================================================================
  // 描画
  // =========================================================================
  function render(ctx, globalTime, paperCanvas) {
    const v = host.getView();
    const boil = D.getBoilFrame(globalTime);
    const ui = host.getUIRects();

    // 1. 紙背景
    if (paperCanvas) {
      ctx.drawImage(paperCanvas, 0, 0, v.w, v.h);
    } else {
      ctx.fillStyle = D.COL.PAPER;
      ctx.fillRect(0, 0, v.w, v.h);
    }

    // 2. ワールドレイヤー（シェイク適用）
    ctx.save();
    const shX = shakeTime > 0 ? (Math.random() - 0.5) * shakeMag * (shakeTime / 0.22) : 0;
    const shY = shakeTime > 0 ? (Math.random() - 0.5) * shakeMag * (shakeTime / 0.22) : 0;
    ctx.translate(shX, shY);

    // 2a. 背景（メイン柱は後で重ねるため hideMainPillar: true）
    D.drawBackground(ctx, v.w, v.h, camX, camY, v.F, boil, {
      towelOnBench: false,
      hideMainPillar: true
    });

    // 2b. 壁に貼りついた外れキスマーク（柱以外）
    const scale10 = v.F / 10;
    const ox = v.w * 0.5 - camX * scale10;
    const oy = v.h * 0.5 - camY * scale10;
    const pillarMarks = [];
    for (let i = 0; i < stuckMarks.length; i++) {
      const m = stuckMarks[i];
      if (m.onPillar) {
        pillarMarks.push(m);
      } else {
        D.drawKissMark(ctx, {
          id: m.id,
          x: ox + m.wx * scale10,
          y: oy + m.wy * scale10,
          size: scale10 * 0.22 * (m.sizeMul || 1),
          rot: m.rot,
          alpha: m.alpha
        }, boil);
      }
    }

    const showYouth = (subScene !== 'ateru-result') && !(subScene === 'ateru-lose' && youthBoarded);
    const youthBehindPillar = youth.hiding === 'pillar';

    function renderYouthEntity() {
      const yp = project(youth.x, youth.y, 10);
      D.drawYouth(ctx, yp.x, yp.y, yp.scale, boil, {
        time: globalTime,
        hits: youth.hits,
        crouch: youth.crouch,
        lean: youth.lean,
        stunTimer: youth.stunTimer,
        hiding: youth.hiding,
        shield: youth.shield,
        paperHits: youth.paperHits,
        paperMarks: youth.paperMarks,
        faceMarks: youth.faceMarks,
        desperation: getDesperation(elapsed),
        whiteOut: youth.whiteOut,
        sitting: youth.sitting,
        soulProgress: youth.soulProgress,
        isBlinking: youth.isBlinking
      });
    }

    // 2c. 柱の陰にいるときは青年を柱の後ろに描く
    if (showYouth && youthBehindPillar) {
      renderYouthEntity();
    }

    // 2d. メイン柱前面レイヤー（＋柱に貼りついたキスマーク）
    D.drawMainPillarOverlay(ctx, v.w, v.h, camX, camY, v.F, boil, pillarMarks);

    // 2e. 通常時・ベンチ隠れ時の青年
    if (showYouth && !youthBehindPillar) {
      renderYouthEntity();
      if (youth.hiding === 'bench' && Math.abs(youth.x - BENCH_CENTER_X) < 0.48) {
        D.drawBenchForegroundOverlay(ctx, v.w, v.h, camX, camY, v.F, boil);
      }
    }

    // 2f. 破れた新聞の紙片
    for (let i = 0; i < paperScraps.length; i++) {
      const s = paperScraps[i];
      const sp = project(s.wx, s.wy, 10);
      const sz = sp.scale * s.size;
      ctx.save();
      ctx.globalAlpha = clamp(1 - s.age / s.maxAge, 0, 1);
      ctx.translate(sp.x, sp.y);
      ctx.rotate(s.rot);
      D.wobbleRect(ctx, -sz * 0.6, -sz * 0.4, sz * 1.2, sz * 0.8, {
        fill: D.COL.PAPER, fillDx: 0, fillDy: 0, boil: boil, id: s.id, width: 1.4, amp: 0.6
      });
      ctx.restore();
    }

    // 2g. 青年の吹き出し
    if (showYouth && youth.bubbleText && subScene === 'ateru-play') {
      const face = getYouthFaceWorld();
      const fp = project(face.x, face.y - 0.65, 10);
      D.drawSpeechBubble(ctx, fp.x, fp.y, youth.bubbleText, boil, {
        fontSize: 16,
        color: D.COL.INK,
        anchorX: fp.x,
        offsetX: fp.scale * 0.45,
        clampW: v.w,
        clampH: v.h,
        edgeMargin: 12,
        topMargin: 76,
        botMargin: 120,
        id: 2880
      });
    }

    // 2h. 飛んでいく投げキッス（手前 z=0.3 → 奥 z=10、奥から手前の順に描画）
    if (projectiles.length > 0 && subScene === 'ateru-play') {
      const sorted = projectiles.slice().sort(function (a, b) { return b.z - a.z; });
      const maxVisualR = Math.min(v.w, v.h) * 0.24;
      for (let i = 0; i < sorted.length; i++) {
        const k = sorted[i];
        const p = project(k.x, k.y, k.z);
        const radius = Math.min(maxVisualR, p.scale * 0.22 * k.sizeMul);
        D.drawFlyingKiss(ctx, p.x, p.y, radius, boil, k);
      }
    }

    // 2i. 負け演出の電車（青年が乗りこむ）
    if (subScene === 'ateru-lose' && trainStarted && cutTimer < 3.65) {
      D.drawAteruTrain(ctx, v.w, v.h, trainX, boil, {
        doorOpen: trainDoorOpen,
        showYouthInWindow: showYouthInWindow,
        youthHits: youth.hits,
        speedAlpha: trainSpeedAlpha
      });
    }

    ctx.restore(); // ワールドシェイク解除

    // 3. オノマトペ（「ちゅっ」「ぺたっ」「ビリッ！」「ボフッ」）
    if (subScene !== 'ateru-result') {
      for (let i = 0; i < popTexts.length; i++) {
        const pt = popTexts[i];
        D.drawClearOnomatopoeia(ctx, pt.x, pt.y, pt.text, pt.age, pt.maxAge, boil, {
          fontSize: pt.text === 'ちゅっ' ? 26 : 20,
          color: pt.color,
          rot: pt.rot,
          burst: pt.text === 'ちゅっ',
          driftY: -20,
          id: pt.id
        });
      }
    }

    // 4. ねらいの照準（長押し中・ふるえ線の小さな唇型の枠）
    if (subScene === 'ateru-play' && charging) {
      D.drawAimReticle(ctx, aimScreenX, aimScreenY, chargeTime, boil, { time: globalTime });
    }

    // 5. 画面下の自分（おっさん）の手＋タオルのはしっこ
    if (subScene !== 'ateru-result') {
      const poseP = subScene === 'ateru-win'
        ? clamp(cutTimer / 1.5, 0, 1)
        : (subScene === 'ateru-lose' ? clamp((cutTimer - 3.35) / 1.35, 0, 1) : 0);
      D.drawOssanFirstPerson(ctx, v.w, v.h, boil, {
        time: globalTime,
        pose: handPose,
        chargeTime: chargeTime,
        throwProgress: clamp(handThrowAge / 0.45, 0, 1),
        aimX: aimScreenX,
        poseProgress: poseP,
        clipBottom: subScene === 'ateru-play' ? (v.h - 46) : null
      });
    }

    // 6. 画面下の自分の吹き出し（「ん〜〜〜」「まっ♡」）
    if (subScene === 'ateru-play' && selfBubbleText) {
      D.drawSpeechBubble(ctx, v.w * 0.34, v.h - 134, selfBubbleText, boil, {
        fontSize: 21,
        color: selfBubbleText.indexOf('♡') >= 0 ? D.COL.LIP : D.COL.INK,
        tailRight: true,
        clampW: v.w,
        clampH: v.h,
        edgeMargin: 12,
        topMargin: 80,
        botMargin: 70,
        id: 2890
      });
    }

    // 7. 勝ち・負けの明朝帯（「既成事実。」「また、明日。」）
    if (subScene === 'ateru-win' && bannerAlpha > 0.01) {
      D.drawAteruBanner(ctx, v.w, v.h, '既成事実。', bannerAlpha, boil, { yRatio: 0.28 });
    } else if (subScene === 'ateru-lose' && bannerAlpha > 0.01) {
      D.drawAteruBanner(ctx, v.w, v.h, 'また、明日。', bannerAlpha, boil, { yRatio: 0.36 });
    }

    // 8. HUD / 結果画面
    if (subScene === 'ateru-play' || subScene === 'ateru-win' || subScene === 'ateru-lose') {
      D.drawAteruHUD(ctx, v.w, v.h, boil, {
        clockText: formatClock(elapsed),
        landed: landed,
        hintAlpha: subScene === 'ateru-play' ? hintAlpha : 0,
        isMobile: host.isMobile(),
        hudAlpha: hudAlpha,
        tickerText: tickerText,
        tickerOffset: tickerOffset,
        urgentAnnounce: elapsed >= 50 || subScene === 'ateru-lose',
        time: globalTime,
        muteBtn: ui.muteBtn,
        muted: S.isMuted()
      });
    } else if (subScene === 'ateru-result' && resultData) {
      D.drawAteruResultCert(ctx, v.w, v.h, boil, resultData, {
        retryBtn: ui.retryBtn,
        homeBtn: ui.homeBtn,
        muteBtn: ui.muteBtn,
        muted: S.isMuted()
      });
    }
  }

  // =========================================================================
  // 入力ハンドラ
  // =========================================================================
  function hitRect(r, x, y) {
    return r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
  }

  function onPointerDown(pos, pointerId) {
    const ui = host.getUIRects();

    if (subScene === 'ateru-play') {
      beginCharge(pos.x, pos.y, pointerId, false);
      return;
    }

    if (subScene === 'ateru-win' && cutTimer >= 2.2) {
      enterResultScene();
      return;
    }

    if (subScene === 'ateru-lose' && cutTimer >= 4.2) {
      enterResultScene();
      return;
    }

    if (subScene === 'ateru-result') {
      if (hitRect(ui.retryBtn, pos.x, pos.y)) {
        start(0);
        return;
      }
      if (hitRect(ui.homeBtn, pos.x, pos.y)) {
        S.playStamp();
        host.onReturnTitle();
        return;
      }
    }
  }

  function onPointerMove(pos, pointerId) {
    if (subScene !== 'ateru-play') return;
    // マウス移動は常にねらい位置を更新（PCスペース長押し用）
    if (!charging || chargePointerId === null || pointerId === chargePointerId) {
      updateAim(pos.x, pos.y);
    }
  }

  function onPointerUp(pointerId) {
    if (charging && !spaceCharging && (chargePointerId === null || pointerId === chargePointerId)) {
      releaseCharge();
    }
  }

  function onKeyDown(e) {
    if (e.code === 'Space') {
      if (subScene === 'ateru-play') {
        e.preventDefault();
        if (!e.repeat && !charging) {
          beginCharge(aimScreenX, aimScreenY, null, true);
        }
      } else if (subScene === 'ateru-win' && cutTimer >= 2.2) {
        e.preventDefault();
        enterResultScene();
      } else if (subScene === 'ateru-lose' && cutTimer >= 4.2) {
        e.preventDefault();
        enterResultScene();
      } else if (subScene === 'ateru-result') {
        e.preventDefault();
        start(0);
      }
    } else if (e.code === 'Enter') {
      if (subScene === 'ateru-result') {
        e.preventDefault();
        start(0);
      } else if ((subScene === 'ateru-win' && cutTimer >= 2.2) || (subScene === 'ateru-lose' && cutTimer >= 4.2)) {
        e.preventDefault();
        enterResultScene();
      }
    }
  }

  function onKeyUp(e) {
    if (e.code === 'Space' && charging && spaceCharging) {
      e.preventDefault();
      releaseCharge();
    }
  }

  function getDebugState() {
    return {
      mode: 'ateru',
      scene: subScene,
      elapsed: elapsed,
      thrown: thrown,
      landed: landed,
      youth: {
        x: youth.x,
        y: youth.y,
        crouch: youth.crouch,
        hiding: youth.hiding
      },
      shield: youth.shield,
      charging: charging,
      chargeTime: chargeTime,
      stuckCount: stuckMarks.length,
      ks: projectiles.map(function (k) {
        return { x: k.x, y: k.y, z: k.z, tx: k.tx, ty: k.ty, type: k.type };
      })
    };
  }

  global.YAteru = {
    init: function (h) { host = h; },
    start: start,
    openDevScene: openDevScene,
    update: update,
    render: render,
    onPointerDown: onPointerDown,
    onPointerMove: onPointerMove,
    onPointerUp: onPointerUp,
    onKeyDown: onKeyDown,
    onKeyUp: onKeyUp,
    getScene: function () { return subScene; },
    getDebugState: getDebugState,
    isUnlocked: isUnlocked,
    setUnlocked: setUnlocked,
    hasSeenUnlockAnim: hasSeenUnlockAnim,
    markUnlockAnimSeen: markUnlockAnimSeen,
    getBestWinTime: getBestWinTime,
    formatTimeDecimal: formatTimeDecimal
  };
})(window);
