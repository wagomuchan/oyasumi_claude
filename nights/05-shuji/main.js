// 第5夜「書き初め」メイン制御（入力・流れ・添削・貼り出し・localStorage 保存）

import { BrushEngine, PAPER_W, PAPER_H } from './brush.js';
import { DeskRenderer } from './paper.js';
import { OdaiDeck } from './odai.js';
import { SenseiCritique } from './sensei.js';
import { ShujiSound } from './sound.js';

const GALLERY_KEY = 'oyasumi_shuji_gallery_v1';
const MAX_GALLERY_ITEMS = 12;

const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

// DOM 参照
const stage = document.getElementById('stage');
const stageCtx = stage.getContext('2d');
const soundBtn = document.getElementById('sound-btn');
const deskControls = document.getElementById('desk-controls');
const critiqueControls = document.getElementById('critique-controls');
const btnBrushMode = document.getElementById('btn-brush-mode');
const brushModeLabel = document.getElementById('brush-mode-label');
const brushModeSub = document.getElementById('brush-mode-sub');
const btnRewrite = document.getElementById('btn-rewrite');
const btnSensei = document.getElementById('btn-sensei');
const btnOdai = document.getElementById('btn-odai');
const btnExhibit = document.getElementById('btn-exhibit');
const btnDownload = document.getElementById('btn-download');
const btnAnother = document.getElementById('btn-another');

const otehonModal = document.getElementById('otehon-modal');
const otehonModalText = document.getElementById('otehon-modal-text');

const wallView = document.getElementById('wall-view');
const wallGrid = document.getElementById('wall-grid');
const wallNoticeNote = document.getElementById('wall-notice-note');
const wallBtnDownload = document.getElementById('wall-btn-download');
const wallBtnAnother = document.getElementById('wall-btn-another');

// 壁の掲示につけるくすっとする一言
const WALL_NOTICE_NOTES = [
  '※ 名前を忘れずに',
  '※ こたつの上で書かないこと',
  '※ 名前を忘れずに（先生より）',
  '※ 墨をこぼしたら正直に言うこと',
];

// 各モジュールの初期化
const sound = new ShujiSound();
const odaiDeck = new OdaiDeck();
const desk = new DeskRenderer();
const brush = new BrushEngine({ paperW: PAPER_W, paperH: PAPER_H, color: [18, 16, 15], seed: 505 });
const sensei = new SenseiCritique();

// 状態管理
let appPhase = 'writing'; // 'writing' | 'critique' | 'reviewed' | 'wall'
let activePointerId = null;
let pointerAction = 'none'; // 'none' | 'write' | 'grind'
let lastGrindPt = null;
let hasDippedDuringStroke = false;
let hasWrittenAnyStroke = false;
let hasWrittenThisSheet = false;
let nameHintDismissed = false; // 初回だけの「名前は小筆で」案内を閉じたか
let targetPaperShiftY = 0;

// はんこ押印時のわずかな画面揺れ
let shakeTime = 0;
let shakeDuration = 0.22;

// 最後に仕上げた作品の高解像度キャッシュ（持ち帰り PNG 用）
let lastComposedCanvas = null;
let selectedWallId = null;

// レイアウト再計算とキャンバスサイズ更新
function handleResize() {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  stage.width = Math.round(vw * dpr);
  stage.height = Math.round(vh * dpr);
  stage.style.width = `${vw}px`;
  stage.style.height = `${vh}px`;

  desk.resize(vw, vh);
}

handleResize();
window.addEventListener('resize', handleResize);

// お手本モーダルの中身を現在のお題に合わせる（1文字ずつ縦に確実に並べる）
function syncOtehonModal() {
  const odai = odaiDeck.current;
  otehonModalText.innerHTML = '';
  for (const ch of Array.from(odai.text)) {
    const span = document.createElement('span');
    span.className = 'otehon-char';
    span.textContent = ch;
    otehonModalText.appendChild(span);
  }
  otehonModalText.classList.toggle('is-free', !!odai.isFree);
}
syncOtehonModal();

// 筆モード表示の同期
function syncBrushModeUI() {
  const isLarge = brush.mode === 'large';
  btnBrushMode.dataset.mode = brush.mode;
  brushModeLabel.textContent = isLarge ? '大筆' : '小筆';
  brushModeSub.textContent = isLarge ? '小筆へ' : '大筆へ';
}
syncBrushModeUI();

// 新しい半紙に取り替える
function resetSheet({ playPaperSound = true, keepHint = false } = {}) {
  appPhase = 'writing';
  activePointerId = null;
  pointerAction = 'none';
  lastGrindPt = null;
  desk.grindStickPos = null;
  targetPaperShiftY = 0;
  lastComposedCanvas = null;

  brush.clear();
  sensei.reset();
  desk.regeneratePaper();
  desk.weightDropProgress = reducedMotionQuery.matches ? 1 : 0;
  desk.paperSwapAlpha = reducedMotionQuery.matches ? 0 : 1;

  if (!keepHint) {
    desk.hintAlpha = 0;
    desk.nameHintAlpha = 0;
    hasWrittenAnyStroke = true;
    nameHintDismissed = true;
  }
  hasWrittenThisSheet = false;
  desk.nameGuideAlpha = 1;

  deskControls.classList.remove('is-hidden');
  critiqueControls.classList.add('is-hidden');
  wallView.classList.add('is-hidden');
  document.body.classList.remove('wall-open');

  if (playPaperSound) {
    sound.playPaper();
    // 紙を置いて一拍あとに文鎮がことっ
    setTimeout(() => sound.playWeight(), 260);
  }
}

// 音のオンオフ
soundBtn.addEventListener('click', () => {
  const isPressed = soundBtn.getAttribute('aria-pressed') === 'true';
  const next = !isPressed;
  soundBtn.setAttribute('aria-pressed', String(next));
  sound.setMuted(!next);
  if (next) {
    sound.unlock();
    sound.playWoodClick();
  }
});

// 大筆 / 小筆 切り替え
btnBrushMode.addEventListener('click', () => {
  sound.unlock();
  sound.playWoodClick();
  brush.setMode(brush.mode === 'large' ? 'small' : 'large');
  if (brush.mode === 'small') {
    nameHintDismissed = true;
  }
  syncBrushModeUI();
});

// 書き直す
btnRewrite.addEventListener('click', () => {
  sound.unlock();
  resetSheet({ playPaperSound: true, keepHint: false });
});

// お題をかえる
btnOdai.addEventListener('click', () => {
  sound.unlock();
  sound.playWoodClick();
  odaiDeck.next();
  syncOtehonModal();
});

// 先生に見せる
btnSensei.addEventListener('click', () => {
  if (appPhase !== 'writing') return;
  sound.unlock();
  sound.playWoodClick();
  sound.stopBrushRub();

  if (brush.isDown) {
    brush.endStroke();
  }
  activePointerId = null;
  pointerAction = 'none';
  desk.grindStickPos = null;
  desk.hintAlpha = 0;
  desk.nameHintAlpha = 0;
  hasWrittenAnyStroke = true;
  nameHintDismissed = true;

  appPhase = 'critique';
  deskControls.classList.add('is-hidden');
  // 半紙がほんの少し先生のほうへ（上へ）すっと動く
  targetPaperShiftY = desk.isMobile ? -8 : -16;

  sensei.start(brush, odaiDeck.current, {
    reducedMotion: reducedMotionQuery.matches,
    onStamp: () => {
      sound.playStamp();
      if (!reducedMotionQuery.matches) {
        shakeTime = shakeDuration;
      }
    },
    onDone: () => {
      appPhase = 'reviewed';
      lastComposedCanvas = desk.composeFinishedSheet(
        brush,
        sensei.brush,
        sensei.overlayCanvas,
        PAPER_W * 2,
        PAPER_H * 2
      );
      critiqueControls.classList.remove('is-hidden');
    },
  });
});

// 持ち帰る（PNG ダウンロード）
function downloadCanvasAsPng(canvas, odaiText) {
  const link = document.createElement('a');
  const safeName = (odaiText || 'kakizome').replace(/[^\u3000-\u9fff\w-]/g, '');
  link.download = `書き初め_${safeName}.png`;
  link.href = canvas.toDataURL('image/png');
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

function downloadDataUrlAsPng(dataUrl, odaiText) {
  const img = new Image();
  img.onload = () => {
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    c.getContext('2d').drawImage(img, 0, 0);
    downloadCanvasAsPng(c, odaiText);
  };
  img.src = dataUrl;
}

btnDownload.addEventListener('click', () => {
  sound.unlock();
  sound.playWoodClick();
  const canvas =
    lastComposedCanvas ||
    desk.composeFinishedSheet(brush, sensei.brush, sensei.overlayCanvas, PAPER_W * 2, PAPER_H * 2);
  downloadCanvasAsPng(canvas, odaiDeck.current.text);
});

// もう一枚（机へもどる）
function returnToDesk() {
  sound.unlock();
  resetSheet({ playPaperSound: true, keepHint: false });
}

btnAnother.addEventListener('click', returnToDesk);
wallBtnAnother.addEventListener('click', returnToDesk);

// localStorage ギャラリー読み書き（縮小 JPEG dataURL、最大12枚、古いものから削除）
function loadGallery() {
  try {
    const raw = localStorage.getItem(GALLERY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveToGallery(entry) {
  const list = loadGallery();
  list.unshift(entry);
  while (list.length > MAX_GALLERY_ITEMS) {
    list.pop();
  }
  // 容量超過時は古いものから削って保存
  while (list.length > 0) {
    try {
      localStorage.setItem(GALLERY_KEY, JSON.stringify(list));
      return list;
    } catch {
      list.pop();
    }
  }
  return [];
}

// 貼り出す（教室の壁へ）
btnExhibit.addEventListener('click', () => {
  sound.unlock();
  sound.playPaper();

  const fullCanvas =
    lastComposedCanvas ||
    desk.composeFinishedSheet(brush, sensei.brush, sensei.overlayCanvas, PAPER_W * 2, PAPER_H * 2);
  lastComposedCanvas = fullCanvas;

  // 保存用に縮小した JPEG を生成（360×495 程度）
  const thumbW = 360;
  const thumbH = Math.round(thumbW * (PAPER_H / PAPER_W));
  const thumb = document.createElement('canvas');
  thumb.width = thumbW;
  thumb.height = thumbH;
  const tctx = thumb.getContext('2d');
  tctx.fillStyle = '#f4f0e6';
  tctx.fillRect(0, 0, thumbW, thumbH);
  tctx.drawImage(fullCanvas, 0, 0, thumbW, thumbH);

  const entry = {
    id: `${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    odai: odaiDeck.current.text,
    stamp: sensei.result ? sensei.result.stamp : '',
    isGold: sensei.result ? !!sensei.result.isGold : false,
    tilt: Number(((Math.random() - 0.5) * 4.2).toFixed(2)),
    dataUrl: thumb.toDataURL('image/jpeg', 0.82),
    createdAt: Date.now(),
  };

  const gallery = saveToGallery(entry);
  selectedWallId = entry.id;
  openWallView(gallery);
});

function openWallView(gallery) {
  appPhase = 'wall';
  critiqueControls.classList.add('is-hidden');
  deskControls.classList.add('is-hidden');
  wallView.classList.remove('is-hidden');
  document.body.classList.add('wall-open');

  if (wallNoticeNote) {
    // 初回は分かりやすく「※ 名前を忘れずに」、2枚目以降はくすっとする一言も混ぜる
    wallNoticeNote.textContent =
      gallery.length <= 1
        ? WALL_NOTICE_NOTES[0]
        : WALL_NOTICE_NOTES[Math.floor(Math.random() * WALL_NOTICE_NOTES.length)];
  }

  renderWallGrid(gallery);
}

// 壁の空きに置く「前に貼ってあった日焼け跡と画びょうの穴」
function createWallGhost(tiltDeg) {
  const ghost = document.createElement('div');
  ghost.className = 'wall-ghost';
  ghost.setAttribute('aria-hidden', 'true');
  ghost.style.setProperty('--tilt', `${tiltDeg}deg`);

  const holeL = document.createElement('span');
  holeL.className = 'wall-pinhole wall-pinhole-left';
  const holeR = document.createElement('span');
  holeR.className = 'wall-pinhole wall-pinhole-right';
  ghost.appendChild(holeL);
  ghost.appendChild(holeR);
  return ghost;
}

function renderWallGrid(gallery) {
  wallGrid.innerHTML = '';

  const presetTilts = [-2.1, 1.5, -1.2, 2.2, -1.7, 1.1, -2.4, 1.8, -0.9, 2.0, -1.5, 1.3];
  const makeCard = (item, idx) => {
    const card = document.createElement('article');
    card.className = 'wall-item';
    if (item.id === selectedWallId || (!selectedWallId && idx === 0)) {
      card.classList.add('is-selected');
      selectedWallId = item.id;
    }
    const tilt =
      typeof item.tilt === 'number' && Math.abs(item.tilt) > 0.35
        ? item.tilt
        : presetTilts[idx % presetTilts.length];
    card.style.setProperty('--tilt', `${tilt}deg`);

    const paper = document.createElement('div');
    paper.className = 'wall-paper';

    const pinL = document.createElement('span');
    pinL.className = 'wall-pin wall-pin-left';
    const pinR = document.createElement('span');
    pinR.className = 'wall-pin wall-pin-right';
    paper.appendChild(pinL);
    paper.appendChild(pinR);

    const img = document.createElement('img');
    img.src = item.dataUrl;
    img.alt = `書き初め作品「${item.odai}」`;
    img.draggable = false;
    paper.appendChild(img);

    if (item.isGold) {
      const gold = document.createElement('span');
      gold.className = 'gold-ribbon';
      gold.textContent = '金賞';
      paper.appendChild(gold);
    }

    const meta = document.createElement('div');
    meta.className = 'wall-meta';
    meta.textContent = item.odai;

    card.appendChild(paper);
    card.appendChild(meta);

    card.addEventListener('click', () => {
      selectedWallId = item.id;
      sound.unlock();
      sound.playWoodClick();
      for (const el of wallGrid.querySelectorAll('.wall-item')) {
        el.classList.remove('is-selected');
      }
      card.classList.add('is-selected');
    });
    return card;
  };

  // 作品数が少ないときは中央寄せの作品のまわりに日焼け跡＋画びょう穴を添える
  const isCompactWall = window.innerWidth < 760;
  if (gallery.length === 1) {
    if (!isCompactWall) {
      wallGrid.appendChild(createWallGhost(-1.6));
      wallGrid.appendChild(makeCard(gallery[0], 0));
      wallGrid.appendChild(createWallGhost(1.4));
    } else {
      wallGrid.appendChild(makeCard(gallery[0], 0));
      wallGrid.appendChild(createWallGhost(1.3));
    }
  } else {
    gallery.forEach((item, idx) => {
      wallGrid.appendChild(makeCard(item, idx));
    });
    // 2〜3枚なら右側に1枚だけ日焼け跡を残す（まだ出していない人の席）
    if (gallery.length <= 3) {
      wallGrid.appendChild(createWallGhost(gallery.length % 2 === 0 ? -1.4 : 1.7));
    }
  }
}

// 壁画面の「持ち帰る」
wallBtnDownload.addEventListener('click', () => {
  sound.unlock();
  sound.playWoodClick();
  const gallery = loadGallery();
  const selected = gallery.find((g) => g.id === selectedWallId) || gallery[0];
  if (!selected) return;

  // 直前に書いた本作品が選ばれていれば高解像度キャッシュをそのまま PNG 保存
  if (lastComposedCanvas && gallery[0] && selected.id === gallery[0].id) {
    downloadCanvasAsPng(lastComposedCanvas, selected.odai);
  } else {
    downloadDataUrlAsPng(selected.dataUrl, selected.odai);
  }
});

// お手本モーダルを閉じる
otehonModal.addEventListener('click', () => {
  otehonModal.classList.add('is-hidden');
});

// キャンバス上のポインタ操作（書く・硯の海で墨をつける・陸で墨をする・お手本拡大）
function getCanvasPoint(e) {
  const rect = stage.getBoundingClientRect();
  return {
    x: e.clientX - rect.left,
    y: e.clientY - rect.top,
  };
}

stage.addEventListener('pointerdown', (e) => {
  if (appPhase !== 'writing') return;
  if (activePointerId !== null) return;

  sound.unlock();
  const pt = getCanvasPoint(e);

  // 1. お手本タップで拡大表示
  if (desk.isOverOtehon(pt.x, pt.y)) {
    sound.playWoodClick();
    syncOtehonModal();
    otehonModal.classList.remove('is-hidden');
    return;
  }

  // 2. 硯の「海」タップで墨を含ませる（「ちゃぷ」）
  if (desk.isOverUmi(pt.x, pt.y)) {
    brush.dipInk();
    desk.triggerDipRipple();
    sound.playDip();
    return;
  }

  // 3. 硯の「陸」で墨をする（往復ドラッグで濃さアップ）
  if (desk.isOverOka(pt.x, pt.y)) {
    activePointerId = e.pointerId;
    pointerAction = 'grind';
    lastGrindPt = pt;
    desk.grindStickPos = pt;
    try {
      stage.setPointerCapture(e.pointerId);
    } catch {
      // 非対応環境は無視
    }
    return;
  }

  // 4. 半紙の上で書き始め（入筆）
  if (desk.isOverPaper(pt.x, pt.y, 20)) {
    activePointerId = e.pointerId;
    pointerAction = 'write';
    hasDippedDuringStroke = false;
    hasWrittenAnyStroke = true;
    hasWrittenThisSheet = true;

    try {
      stage.setPointerCapture(e.pointerId);
    } catch {
      // 非対応環境は無視
    }

    const p = desk.screenToPaper(pt.x, pt.y);
    // 左下の名前欄に書き始めたら「名前は小筆で」案内を静かに消す
    if (p.x < PAPER_W * 0.27 && p.y > PAPER_H * 0.5) {
      nameHintDismissed = true;
    }
    brush.beginStroke(p.x, p.y, {
      pointerType: e.pointerType,
      pressure: e.pressure,
    });
  }
});

stage.addEventListener('pointermove', (e) => {
  if (e.pointerId !== activePointerId) return;
  const pt = getCanvasPoint(e);

  if (pointerAction === 'write') {
    // 筆をそのまま硯の海へドラッグした場合も墨がつく
    if (desk.isOverUmi(pt.x, pt.y)) {
      if (!hasDippedDuringStroke) {
        hasDippedDuringStroke = true;
        brush.dipInk();
        desk.triggerDipRipple();
        sound.playDip();
      }
      return;
    }

    const p = desk.screenToPaper(pt.x, pt.y);
    brush.moveStroke(p.x, p.y, {
      pointerType: e.pointerType,
      pressure: e.pressure,
    });
  } else if (pointerAction === 'grind') {
    if (desk.isOverOka(pt.x, pt.y)) {
      desk.grindStickPos = pt;
      if (lastGrindPt) {
        const d = Math.hypot(pt.x - lastGrindPt.x, pt.y - lastGrindPt.y);
        if (d > 2.5) {
          brush.grindInk(d * 0.00075);
          desk.addGrindWetness(d * 0.0022);
          sound.playGrind(Math.min(1, d / 26));
        }
      }
      lastGrindPt = pt;
    } else {
      desk.grindStickPos = null;
    }
  }
});

function finishPointer(e) {
  if (e.pointerId !== activePointerId) return;
  if (pointerAction === 'write') {
    brush.endStroke();
    sound.stopBrushRub();
  } else if (pointerAction === 'grind') {
    desk.grindStickPos = null;
  }
  activePointerId = null;
  pointerAction = 'none';
  lastGrindPt = null;
}

stage.addEventListener('pointerup', finishPointer);
stage.addEventListener('pointercancel', finishPointer);

// ジェスチャによる誤ズーム・スクロールを抑止
document.addEventListener(
  'gesturestart',
  (e) => {
    e.preventDefault();
  },
  { passive: false }
);

// メインループ
let lastTs = performance.now();

function tick(ts) {
  const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
  lastTs = ts;

  // 初回ヒントは書き始めたら静かに消える
  if (hasWrittenAnyStroke && desk.hintAlpha > 0) {
    desk.hintAlpha = Math.max(0, desk.hintAlpha - dt * 3.2);
  }
  if (nameHintDismissed && desk.nameHintAlpha > 0) {
    desk.nameHintAlpha = Math.max(0, desk.nameHintAlpha - dt * 3.0);
  }
  // 名前欄の薄い点線枠：書き始めるとさらに控えめに、添削中は消す
  const targetGuideAlpha =
    appPhase !== 'writing' ? 0 : hasWrittenThisSheet ? 0.42 : 1.0;
  const guideStep = dt * 3.5;
  if (desk.nameGuideAlpha < targetGuideAlpha) {
    desk.nameGuideAlpha = Math.min(targetGuideAlpha, desk.nameGuideAlpha + guideStep);
  } else if (desk.nameGuideAlpha > targetGuideAlpha) {
    desk.nameGuideAlpha = Math.max(targetGuideAlpha, desk.nameGuideAlpha - guideStep);
  }

  // 半紙の先生側へのスライド補間
  const shiftSmooth = reducedMotionQuery.matches ? 1 : 1 - Math.pow(1 - 0.16, dt * 60);
  desk.paperShiftY += (targetPaperShiftY - desk.paperShiftY) * shiftSmooth;

  // プレイヤーの筆物理更新
  const brushActive = brush.update(dt);
  if (brush.isDown && appPhase === 'writing') {
    sound.updateBrushRub(brush.speed, brush.pressure, brush.lastDryness);
  } else if (!brushActive) {
    sound.stopBrushRub();
  }

  // 先生の添削アニメ更新
  if (appPhase === 'critique') {
    sensei.update(dt);
  }

  // 机・文鎮・波紋エフェクト更新
  desk.updateEffects(dt, reducedMotionQuery.matches);

  // はんこ押印の微振動
  let shakeX = 0;
  let shakeY = 0;
  if (shakeTime > 0) {
    shakeTime = Math.max(0, shakeTime - dt);
    const amp = (shakeTime / shakeDuration) * 3.8;
    shakeX = (Math.random() - 0.5) * 2 * amp;
    shakeY = (Math.random() - 0.5) * 2 * amp;
  }

  // ステージ描画（壁表示中でなければ描画）
  if (appPhase !== 'wall') {
    desk.render(stageCtx, {
      brush,
      senseiBrush: sensei.active || appPhase === 'reviewed' ? sensei.brush : null,
      senseiOverlayCanvas: sensei.active || appPhase === 'reviewed' ? sensei.overlayCanvas : null,
      odai: odaiDeck.current,
      isWriting: pointerAction === 'write' || brush.isCoasting,
      shakeX,
      shakeY,
      hideCompactOtehon: appPhase === 'critique' || appPhase === 'reviewed',
    });
  }

  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);
