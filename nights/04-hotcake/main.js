import { PanSim, PAN_INNER_RADIUS } from './sim.js';
import { HotcakeRenderer } from './render.js';
import { HotcakeSound } from './sound.js';
import { HotcakeUI, loadProgress } from './ui.js';

const canvas = document.getElementById('stage');
const panSim = new PanSim();
const renderer = new HotcakeRenderer(canvas);
const sound = new HotcakeSound();

// Parse URL query parameters (?demo=pour|bubbles|flip|burnt, ?speed=4)
const params = new URLSearchParams(window.location.search);
const demoMode = params.get('demo');
const speedParam = parseFloat(params.get('speed'));
if (Number.isFinite(speedParam) && speedParam > 0) {
  panSim.speedMultiplier = Math.min(20, speedParam);
}

// Progress hook (extended in Phase 2)
const progress = loadProgress();
let flippedOnce = progress.totalBaked > 0;

const ui = new HotcakeUI({
  onHeatChange(nextLevel) {
    const prev = panSim.heatLevel;
    if (prev === nextLevel) return;
    panSim.setHeatLevel(nextLevel);
    ui.setHeatLevel(nextLevel);
    sound.playStoveChange(prev, nextLevel);
  },
  onWetCloth() {
    const power = panSim.applyWetCloth();
    sound.playWetCloth(power);
  },
  onSoundToggle(enabled) {
    sound.unlock();
    sound.setEnabled(enabled);
  },
});

// Initialize default or demo state
if (demoMode && ['pour', 'bubbles', 'flip', 'burnt'].includes(demoMode)) {
  panSim.setupDemo(demoMode);
  ui.setHeatLevel(panSim.heatLevel);
  if (demoMode !== 'bubbles') {
    ui.dismissFlipHint();
  }
} else {
  // Start calmly with stove turned off (or ready for player to ignite!)
  // Actually let's start at Medium off? Spec says:
  // "0. 火をつける・温める: 画面下にコンロのつまみ（弱・中・強）"
  panSim.setHeatLevel(0);
  ui.setHeatLevel(0);
}

// ============================================================
// Pointer Interaction: Pour batter, Double-tap water test, Swipe-up flip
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
  mode: 'pending', // 'pending' | 'pour' | 'flipped'
  lastTapTime: 0,
  lastTapX: 0,
  lastTapY: 0,
  // Track recent vertical velocity for snappy swipe-up flip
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
  const now = performance.now();
  gesture.lastX = e.clientX;
  gesture.lastY = e.clientY;
  recordVelSample(e.clientX, e.clientY, now);

  const hit = renderer.screenToPan(e.clientX, e.clientY);
  if (hit) gesture.panHit = hit;

  // Check for upward flick to flip a pancake!
  // Also catch a pancake encountered along the upward swipe (like sliding a spatula under from the front edge!)
  if (gesture.mode !== 'flipped') {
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
      // Upward swipe: moved up >= 28px and predominantly upward
      if (dy < -28 && Math.abs(dy) > Math.abs(dx) * 0.85 && elapsed < 1200 && vy < -70) {
        const normSpeed = Math.min(2.4, Math.abs(vy) / 860);
        const len = Math.max(1, Math.hypot(vx, vy));
        const dirX = vx / len;
        const dirZ = vy / len; // screen up (-Y) maps to pan -Z (away from viewer)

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
  const now = performance.now();
  const heldMs = now - gesture.startTime;
  const movedDist = Math.hypot(e.clientX - gesture.startX, e.clientY - gesture.startY);

  // Quick tap -> save for potential double-tap water test
  if (gesture.mode === 'pending' && heldMs < 240 && movedDist < 22) {
    gesture.lastTapTime = now;
    gesture.lastTapX = e.clientX;
    gesture.lastTapY = e.clientY;
  }

  gesture.active = false;
  gesture.pointerId = null;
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

  // Handle press-and-hold batter pouring
  let isPouring = false;
  if (gesture.active && gesture.mode !== 'flipped' && gesture.panHit) {
    const heldMs = now - gesture.startTime;
    const dyFromStart = gesture.lastY - gesture.startY;
    const movedDist = Math.hypot(gesture.lastX - gesture.startX, dyFromStart);
    // Slight disambiguation delay: 115ms on empty pan (allows double-tap water test),
    // 550ms & holding still when starting directly over an existing cooked pancake (so swipe-up flip NEVER drips batter!)
    const isSwipingUpOnCake = gesture.startPancake && dyFromStart < -10;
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
  if (!isPouring) {
    renderer.setPourState(false);
  }

  // Step physics & cooking simulation
  panSim.step(dt, {
    onBubblePop(radius) {
      sound.playBubblePop(radius);
    },
    onLand() {
      sound.playFlipLand();
    },
  });

  // Update first-time subtle flip hint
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

  // Update Web Audio continuous synthesis
  sound.update(dt, {
    sizzleLevel: panSim.getSizzleLevel(),
    heatLevel: panSim.heatLevel,
    isPouring,
    panTemp: panSim.temp,
  });

  // Render 3D scene
  renderer.render(panSim, dt);

  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
