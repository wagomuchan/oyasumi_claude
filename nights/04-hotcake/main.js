import { PanSim, PlateSim, PAN_INNER_RADIUS, gradePancake, isMidnightHour } from './sim.js';
import { HotcakeRenderer } from './render.js';
import { HotcakeSound } from './sound.js';
import { HotcakeUI, loadProgress, saveProgress } from './ui.js';

const canvas = document.getElementById('stage');
const panSim = new PanSim();
const plateSim = new PlateSim();
const renderer = new HotcakeRenderer(canvas);
const sound = new HotcakeSound();

// Parse URL query parameters (?demo=pour|bubbles|flip|burnt|card|plate|tower|tower50, ?speed=4)
const params = new URLSearchParams(window.location.search);
const demoMode = params.get('demo');
const speedParam = parseFloat(params.get('speed'));
if (Number.isFinite(speedParam) && speedParam > 0) {
  panSim.speedMultiplier = Math.min(20, speedParam);
}

// Persistent progress (localStorage: oyasumi_hotcake_v1)
const progress = loadProgress();
let flippedOnce = progress.totalBaked > 0;
let hasIgnitedOnce = false;
let hasPouredOnce = false;
let wasPouring = false;
let sessionFlips = 0; // Tracks 1st-pancake "1枚目は練習" when totalBaked === 0
let appMode = 'pan';  // 'pan' | 'plate'
let activePlateButtonTarget = null;
let pendingCardTimers = [];

function clearPendingCards() {
  for (const id of pendingCardTimers) clearTimeout(id);
  pendingCardTimers = [];
}

function enterPlateMode(snapCamera = true) {
  appMode = 'plate';
  clearPendingCards();
  renderer.setPourState(false);
  renderer.setMode('plate', snapCamera);
  ui.setMode('plate');

  const displayTotal = (demoMode === 'plate')
    ? Math.max(progress.totalBaked, 12)
    : (demoMode === 'tower')
      ? Math.max(progress.totalBaked, 20)
      : (demoMode === 'tower50')
        ? Math.max(progress.totalBaked, 50)
        : Math.max(progress.totalBaked, plateSim.stack.length);
  ui.setPlateMeta(displayTotal, plateSim.stack.length);
}

function enterPanMode() {
  appMode = 'pan';
  plateSim.setSyrupPouring(false);
  for (let i = 0; i < panSim.pancakes.length; i++) {
    const p = panSim.pancakes[i];
    if (p.dirtyMain || p.dirtyBubble) p.packTextures();
  }
  renderer.setMode('pan', false);
  ui.setMode('pan');
}

function platePancake(pancake) {
  if (!pancake || !pancake.canPlate()) return;
  sound.unlock();

  // Evaluate final grade for personal best tracking
  const stats = pancake.evaluateBrowning();
  const grade = gradePancake(stats, {
    isFirstPancake: progress.totalBaked === 0,
    isMidnight: isMidnightHour(),
  });

  pancake.drag.active = false;
  pancake.drag.dx = 0;
  pancake.drag.dz = 0;
  pancake.drag.lift = 0;

  panSim.removePancake(pancake);
  plateSim.addCookedPancake(pancake);

  // Persist total baked count & best browning score to localStorage
  progress.totalBaked += 1;
  if (grade.score >= progress.bestScore) {
    progress.bestScore = grade.score;
    progress.bestGradeId = grade.id;
    progress.bestGradeName = grade.name;
  }
  saveProgress(progress);

  enterPlateMode(true);
}

const ui = new HotcakeUI({
  onHeatChange(nextLevel) {
    const prev = panSim.heatLevel;
    if (prev === nextLevel) return;
    panSim.setHeatLevel(nextLevel);
    ui.setHeatLevel(nextLevel);
    sound.playStoveChange(prev, nextLevel);
    if (nextLevel > 0) {
      hasIgnitedOnce = true;
      ui.dismissIntro();
    }
  },
  onWetCloth() {
    const power = panSim.applyWetCloth();
    sound.playWetCloth(power);
  },
  onSoundToggle(enabled) {
    sound.unlock();
    sound.setEnabled(enabled);
  },
  onPlateButton() {
    if (activePlateButtonTarget && activePlateButtonTarget.canPlate()) {
      platePancake(activePlateButtonTarget);
    }
  },
  onDropButter() {
    sound.unlock();
    plateSim.dropButter();
  },
  onSyrupPourChange(pouring) {
    if (pouring) sound.unlock();
    plateSim.setSyrupPouring(pouring);
  },
  onBakeMore() {
    sound.unlock();
    enterPanMode();
  },
});

// Initialize default or demo state
if (demoMode && ['pour', 'bubbles', 'flip', 'burnt', 'card'].includes(demoMode)) {
  panSim.setupDemo(demoMode);
  ui.setHeatLevel(panSim.heatLevel);
  hasIgnitedOnce = true;
  hasPouredOnce = true;
  ui.dismissIntro();
  ui.dismissPourHint();
  if (demoMode !== 'bubbles') {
    ui.dismissFlipHint();
  }
  if (demoMode === 'card' && panSim.pancakes.length > 0) {
    const p = panSim.pancakes[0];
    const stats = p.evaluateBrowning();
    const grade = gradePancake(stats, {
      isFirstPancake: false,
      isMidnight: isMidnightHour(),
    });
    // Ensure demo=card cleanly showcases the swatch card with gold seal on ideal kitsune-iro
    ui.showSwatchCard(grade, { persistent: true });
  }
} else if (demoMode && ['plate', 'tower', 'tower50'].includes(demoMode)) {
  panSim.setHeatLevel(2);
  panSim.temp = 172;
  ui.setHeatLevel(2);
  hasIgnitedOnce = true;
  hasPouredOnce = true;
  ui.dismissIntro();
  ui.dismissPourHint();
  ui.dismissFlipHint();
  plateSim.setupDemo(demoMode);
  enterPlateMode(true);
} else {
  panSim.setHeatLevel(0);
  ui.setHeatLevel(0);
  // First 3 seconds: show kissaten title slip + "まず、火をつける" cue beside stove knob
  ui.setIntroVisible(true);
}

// ============================================================
// Pointer Interaction
// - Pan mode: Pour batter, Double-tap water test, Swipe-up flip, Long-press drag to plate
// - Plate mode: Subtle horizontal orbit to admire stacked hotcakes
// ============================================================
const gesture = {
  active: false,
  pointerId: null,
  startX: 0,
  startY: 0,
  lastX: 0,
  lastY: 0,
  startTime: 0,
  panHit: null,
  startPancake: null,
  dragOffsetX: 0,
  dragOffsetZ: 0,
  mode: 'pending', // 'pending' | 'pour' | 'flipped' | 'drag-plate' | 'plate-orbit'
  lastTapTime: 0,
  lastTapX: 0,
  lastTapY: 0,
  velSamples: [],
};

function recordVelSample(x, y, t) {
  gesture.velSamples.push({ x, y, t });
  while (gesture.velSamples.length > 6) gesture.velSamples.shift();
}

function computeSwipeVelocity() {
  const arr = gesture.velSamples;
  if (arr.length < 2) return { vx: 0, vy: 0 };
  const first = arr[0];
  const last = arr[arr.length - 1];
  const dt = Math.max(0.016, (last.t - first.t) / 1000);
  return {
    vx: (last.x - first.x) / dt,
    vy: (last.y - first.y) / dt,
  };
}

canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
  sound.unlock();

  if (appMode === 'plate') {
    canvas.setPointerCapture(e.pointerId);
    gesture.active = true;
    gesture.pointerId = e.pointerId;
    gesture.mode = 'plate-orbit';
    gesture.lastX = e.clientX;
    gesture.lastY = e.clientY;
    return;
  }

  const hit = renderer.screenToPan(e.clientX, e.clientY);
  if (!hit || hit.r > PAN_INNER_RADIUS + 0.08) return;

  canvas.setPointerCapture(e.pointerId);

  const now = performance.now();
  const dtTap = now - gesture.lastTapTime;
  const distTap = Math.hypot(e.clientX - gesture.lastTapX, e.clientY - gesture.lastTapY);

  // Double-tap on pan -> Water droplet test!
  if (dtTap < 310 && distTap < 38) {
    gesture.lastTapTime = 0;
    const mode = panSim.spawnWaterDrop(hit.wx, hit.wz);
    sound.playWaterDrop(mode);
    gesture.active = false;
    return;
  }

  gesture.active = true;
  gesture.pointerId = e.pointerId;
  gesture.startX = e.clientX;
  gesture.startY = e.clientY;
  gesture.lastX = e.clientX;
  gesture.lastY = e.clientY;
  gesture.startTime = now;
  gesture.panHit = hit;
  gesture.startPancake = panSim.findPancakeAt(hit.wx, hit.wz);
  gesture.mode = 'pending';
  gesture.velSamples = [{ x: e.clientX, y: e.clientY, t: now }];
});

canvas.addEventListener('pointermove', (e) => {
  if (!gesture.active || e.pointerId !== gesture.pointerId) return;

  if (gesture.mode === 'plate-orbit') {
    const dx = e.clientX - gesture.lastX;
    gesture.lastX = e.clientX;
    gesture.lastY = e.clientY;
    renderer.adjustPlateYaw(-dx * 0.006);
    return;
  }

  const now = performance.now();
  gesture.lastX = e.clientX;
  gesture.lastY = e.clientY;
  recordVelSample(e.clientX, e.clientY, now);

  const hit = renderer.screenToPan(e.clientX, e.clientY);
  if (hit) gesture.panHit = hit;

  // Handle active drag-to-plate
  if (gesture.mode === 'drag-plate' && gesture.startPancake) {
    if (hit) {
      const targetDx = (hit.wx - gesture.dragOffsetX) - gesture.startPancake.cx;
      const targetDz = (hit.wz - gesture.dragOffsetZ) - gesture.startPancake.cz;
      gesture.startPancake.drag.dx = Math.max(-1.6, Math.min(1.6, targetDx));
      gesture.startPancake.drag.dz = Math.max(-1.6, Math.min(1.6, targetDz));
    }
    const overDrop = ui.isPointInDropZone(e.clientX, e.clientY);
    ui.setPlateDropZone(true, overDrop);
    return;
  }

  // Check for upward flick to flip a pancake!
  if (gesture.mode !== 'flipped' && gesture.mode !== 'pour') {
    const dy = e.clientY - gesture.startY;
    const dx = e.clientX - gesture.startX;
    const elapsed = now - gesture.startTime;
    const { vx, vy } = computeSwipeVelocity();

    let flipTarget = gesture.startPancake;
    if (!flipTarget && hit && dy < -18) {
      flipTarget = panSim.findPancakeAt(hit.wx, hit.wz, 0.14);
      if (flipTarget) gesture.startPancake = flipTarget;
    }

    if (flipTarget && !flipTarget.flip.active) {
      if (dy < -26 && Math.abs(dy) > Math.abs(dx) * 0.85 && elapsed < 1800 && vy < -45) {
        const normSpeed = Math.min(2.4, Math.abs(vy) / 860);
        const len = Math.max(1, Math.hypot(vx, vy));
        const dirX = vx / len;
        const dirZ = vy / len;

        if (flipTarget.startFlip(normSpeed, dirX, dirZ)) {
          gesture.mode = 'flipped';
          renderer.setPourState(false);
          renderer.triggerSpatulaFlip(flipTarget.cx, flipTarget.cz);
          sound.playSpatulaSlide();
          flippedOnce = true;
          ui.dismissFlipHint();
        }
      }
    }
  }
});

function endPointer(e) {
  if (!gesture.active || e.pointerId !== gesture.pointerId) return;

  if (gesture.mode === 'plate-orbit') {
    gesture.active = false;
    gesture.pointerId = null;
    gesture.mode = 'pending';
    return;
  }

  const now = performance.now();
  const heldMs = now - gesture.startTime;
  const dx = e.clientX - gesture.startX;
  const dy = e.clientY - gesture.startY;
  const movedDist = Math.hypot(dx, dy);

  if (gesture.mode === 'drag-plate' && gesture.startPancake) {
    const p = gesture.startPancake;
    const overDrop = ui.isPointInDropZone(e.clientX, e.clientY);
    const draggedRightOrUpRight = (window.innerWidth >= 720)
      ? (dx > 120)
      : (dx > 70 && dy < -70);

    ui.setPlateDropZone(false, false);
    if (overDrop || draggedRightOrUpRight) {
      platePancake(p);
    } else {
      p.drag.active = false;
    }
  } else if (gesture.mode === 'pending' && heldMs < 240 && movedDist < 22) {
    // Quick tap -> save for potential double-tap water test
    gesture.lastTapTime = now;
    gesture.lastTapX = e.clientX;
    gesture.lastTapY = e.clientY;
  }

  gesture.active = false;
  gesture.pointerId = null;
  gesture.startPancake = null;
  gesture.mode = 'pending';
  renderer.setPourState(false);
}

canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);

// Suppress context menu & multi-touch scroll/zoom
window.addEventListener('contextmenu', (e) => e.preventDefault());
window.addEventListener('resize', () => {
  renderer.resize(window.innerWidth, window.innerHeight);
});

// ============================================================
// Main Animation Loop (requestAnimationFrame, dt capped at 1/30)
// ============================================================
let lastTime = performance.now();

function frame(now) {
  const dt = Math.min(1 / 30, Math.max(0.001, (now - lastTime) / 1000));
  lastTime = now;

  // Handle press-and-hold batter pouring OR long-press lift to drag to plate
  let isPouring = false;
  if (appMode === 'pan' && gesture.active && gesture.mode !== 'flipped' && gesture.mode !== 'drag-plate' && gesture.panHit) {
    const heldMs = now - gesture.startTime;
    const dyFromStart = gesture.lastY - gesture.startY;
    const movedDist = Math.hypot(gesture.lastX - gesture.startX, dyFromStart);
    const isSwipingUpOnCake = gesture.startPancake && dyFromStart < -10;

    // Long-press on a flipped pancake (~420ms) picks it up so you can drag it to the plate!
    // Unflipped set pancakes require a deliberate 850ms hold so swipe-up flipping is never hijacked.
    const canDragToPlate = gesture.startPancake
      && gesture.startPancake.canPlate()
      && (gesture.startPancake.flipCount >= 1 || gesture.startPancake.meanSet > 0.55);
    const dragHoldMs = (gesture.startPancake && gesture.startPancake.flipCount >= 1) ? 420 : 850;

    if (gesture.mode === 'pending' && canDragToPlate && heldMs >= dragHoldMs && !isSwipingUpOnCake && movedDist < 18) {
      gesture.mode = 'drag-plate';
      gesture.startPancake.drag.active = true;
      gesture.dragOffsetX = gesture.panHit.wx - gesture.startPancake.cx;
      gesture.dragOffsetZ = gesture.panHit.wz - gesture.startPancake.cz;
      ui.setPlateDropZone(true, false);
    } else if (!canDragToPlate) {
      const pourDelay = gesture.startPancake ? 550 : 115;
      if (gesture.mode === 'pending' && heldMs >= pourDelay && !isSwipingUpOnCake && (!gesture.startPancake || movedDist < 14)) {
        gesture.mode = 'pour';
      }
      if (gesture.mode === 'pour' && gesture.panHit.r <= PAN_INNER_RADIUS + 0.04) {
        isPouring = true;
        panSim.pourBatter(gesture.panHit.wx, gesture.panHit.wz, dt);
        renderer.setPourState(true, gesture.panHit.wx, gesture.panHit.wz);
      }
    }
  }
  if (!isPouring) {
    renderer.setPourState(false);
  } else if (!wasPouring) {
    hasPouredOnce = true;
    ui.dismissPourHint();
    sound.playPourSizzleStart(panSim.temp);
  }
  wasPouring = isPouring;

  // Always step pan simulation (frying pan temp & cooking continue when checking plate!)
  panSim.step(dt, {
    inPlateMode: appMode === 'plate',
    onBubblePop(radius) {
      if (appMode === 'pan') sound.playBubblePop(radius);
    },
    onLand(pancake) {
      if (appMode === 'pan') {
        renderer.triggerPanLandRecoil(pancake ? pancake.cx : 0, pancake ? pancake.cz : 0);
        sound.playFlipLand();
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          try { navigator.vibrate(10); } catch {}
        }
      }

      // 0.3s after flip lands, slide in the Paint-Swatch Card ("焼き色見本帳")!
      if (appMode === 'pan' && pancake) {
        const isFirstEver = progress.totalBaked === 0 && sessionFlips === 0;
        sessionFlips += 1;
        const timerId = setTimeout(() => {
          if (appMode !== 'pan' || !pancake.cookedOnPan) return;
          const stats = pancake.evaluateBrowning();
          const grade = gradePancake(stats, {
            isFirstPancake: isFirstEver,
            isMidnight: isMidnightHour(),
          });
          ui.showSwatchCard(grade, { persistent: false });

          if (grade.score > progress.bestScore) {
            progress.bestScore = grade.score;
            progress.bestGradeId = grade.id;
            progress.bestGradeName = grade.name;
            saveProgress(progress);
          }
        }, 300);
        pendingCardTimers.push(timerId);
      }
    },
  });

  // Step plate simulation (butter melt, maple syrup puddle & drips, landing bounce)
  if (appMode === 'plate') {
    plateSim.step(dt, {
      onPlateLand() {
        sound.playPlateLand();
      },
      onButterLand() {
        sound.playButterDrop();
      },
    });
  }

  // Update pan-mode hints & small "お皿へ" button near cooked pancake
  if (appMode === 'pan') {
    if (!hasPouredOnce) {
      if (panSim.pancakes.length > 0) {
        hasPouredOnce = true;
        ui.dismissPourHint();
      } else {
        ui.setPourHintVisible(hasIgnitedOnce && panSim.temp >= 112);
      }
    }

    if (!flippedOnce) {
      let anyReady = false;
      for (let i = 0; i < panSim.pancakes.length; i++) {
        if (panSim.pancakes[i].isReadyToFlip()) {
          anyReady = true;
          break;
        }
      }
      ui.setFlipHintVisible(anyReady);
    }

    // Show subtle "お皿へ" button near the most-ready pancake (when not dragging/flipping)
    let readyCake = null;
    if (gesture.mode !== 'drag-plate' && demoMode !== 'card') {
      for (let i = panSim.pancakes.length - 1; i >= 0; i--) {
        const p = panSim.pancakes[i];
        if (p.isReadyForPlate()) {
          readyCake = p;
          break;
        }
      }
    }
    activePlateButtonTarget = readyCake;
    if (readyCake) {
      const pos = renderer.panWorldToScreen(readyCake.cx, readyCake.cz + readyCake.boundsRadius + 0.16, 0.08);
      ui.setToPlateButton(true, pos.x, pos.y);
    } else {
      ui.setToPlateButton(false);
    }
  } else {
    activePlateButtonTarget = null;
  }

  // Update Web Audio continuous synthesis
  sound.update(dt, {
    sizzleLevel: panSim.getSizzleLevel(),
    heatLevel: panSim.heatLevel,
    isPouring,
    panTemp: panSim.temp,
    isPouringSyrup: plateSim.syrup.pouring,
    inPlateMode: appMode === 'plate',
  });

  // Render active 3D scene
  renderer.render(panSim, plateSim, dt);

  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
