// UI controller: tactile stove knob, folded wet cloth, sound toggle,
// real-time midnight clock, first-time flip hint, and persistence hooks.

const STORAGE_KEY = 'oyasumi_hotcake_v1';
const KNOB_ANGLES = [-120, -40, 40, 120]; // 切, 弱, 中, 強

export function loadProgress() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { totalBaked: 0, bestScore: 0 };
    const parsed = JSON.parse(raw);
    return {
      totalBaked: Number(parsed.totalBaked) || 0,
      bestScore: Number(parsed.bestScore) || 0,
    };
  } catch {
    return { totalBaked: 0, bestScore: 0 };
  }
}

export function saveProgress(data) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore private-mode storage errors
  }
}

export class HotcakeUI {
  constructor(handlers) {
    this.handlers = handlers;
    this.stovePanel = document.getElementById('stove-panel');
    this.knobBtn = document.getElementById('knob-btn');
    this.knobBody = document.getElementById('knob-body');
    this.ticks = Array.from(document.querySelectorAll('.tick'));
    this.clothBtn = document.getElementById('cloth-btn');
    this.soundBtn = document.getElementById('sound-btn');
    this.clockEl = document.getElementById('clock');
    this.flipHintEl = document.getElementById('flip-hint');

    this.currentLevel = 0;
    this.hintDismissed = false;
    this.hintShown = false;

    this.setupKnob();
    this.setupCloth();
    this.setupSound();
    this.startClock();
  }

  setHeatLevel(level) {
    this.currentLevel = Math.max(0, Math.min(3, level | 0));
    this.stovePanel.dataset.level = String(this.currentLevel);
    this.knobBody.style.transform = `rotate(${KNOB_ANGLES[this.currentLevel]}deg)`;
    this.ticks.forEach((el) => {
      el.classList.toggle('active', Number(el.dataset.level) === this.currentLevel);
    });
  }

  setupKnob() {
    let dragging = false;
    let moved = false;
    let startX = 0;
    let startY = 0;

    const levelFromPointer = (clientX, clientY) => {
      const rect = this.knobBtn.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      // Angle in degrees where 0 = top (-Y), clockwise positive
      const deg = (Math.atan2(clientX - cx, -(clientY - cy)) * 180) / Math.PI;
      let best = 0;
      let bestDist = Infinity;
      for (let i = 0; i < KNOB_ANGLES.length; i++) {
        const d = Math.abs(deg - KNOB_ANGLES[i]);
        if (d < bestDist) {
          bestDist = d;
          best = i;
        }
      }
      return best;
    };

    this.knobBtn.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      dragging = true;
      moved = false;
      startX = e.clientX;
      startY = e.clientY;
      this.knobBtn.setPointerCapture(e.pointerId);
    });

    this.knobBtn.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      e.stopPropagation();
      if (Math.hypot(e.clientX - startX, e.clientY - startY) > 10) {
        moved = true;
        const lvl = levelFromPointer(e.clientX, e.clientY);
        if (lvl !== this.currentLevel) {
          this.handlers.onHeatChange(lvl);
        }
      }
    });

    const endDrag = (e) => {
      if (!dragging) return;
      e.stopPropagation();
      dragging = false;
      if (!moved) {
        // Simple tap cycles: 切 -> 中 -> 強 -> 弱 -> 切 (Wait: natural order 0->1->2->3->0)
        const next = (this.currentLevel + 1) % 4;
        this.handlers.onHeatChange(next);
      }
    };

    this.knobBtn.addEventListener('pointerup', endDrag);
    this.knobBtn.addEventListener('pointercancel', endDrag);
  }

  setupCloth() {
    this.clothBtn.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
    });
    this.clothBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.clothBtn.classList.add('cooling');
      setTimeout(() => this.clothBtn.classList.remove('cooling'), 420);
      this.handlers.onWetCloth();
    });
  }

  setupSound() {
    this.soundBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.soundBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const next = this.soundBtn.getAttribute('aria-pressed') !== 'true';
      this.soundBtn.setAttribute('aria-pressed', String(next));
      this.handlers.onSoundToggle(next);
    });
  }

  setFlipHintVisible(visible) {
    if (this.hintDismissed) visible = false;
    if (visible === this.hintShown) return;
    this.hintShown = visible;
    this.flipHintEl.classList.toggle('visible', visible);
  }

  dismissFlipHint() {
    this.hintDismissed = true;
    this.hintShown = false;
    this.flipHintEl.classList.remove('visible');
  }

  startClock() {
    const update = () => {
      const d = new Date();
      const hh = String(d.getHours()).padStart(2, '0');
      const mm = String(d.getMinutes()).padStart(2, '0');
      this.clockEl.textContent = `${hh}:${mm}`;
    };
    update();
    setInterval(update, 15000);
  }
}
