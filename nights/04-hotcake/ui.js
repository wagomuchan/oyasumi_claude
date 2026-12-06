// UI controller: tactile stove knob, folded wet cloth, sound toggle,
// real-time midnight clock, first-time flip hint, paint-swatch card ("焼き色見本帳"),
// plating controls, and localStorage persistence.

import { SWATCH_GRADES } from './sim.js';

const STORAGE_KEY = 'oyasumi_hotcake_v1';
const KNOB_ANGLES = [-120, -40, 40, 120]; // 切, 弱, 中, 強

export function loadProgress() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { totalBaked: 0, bestScore: 0, bestGradeId: '', bestGradeName: '' };
    const parsed = JSON.parse(raw);
    return {
      totalBaked: Math.max(0, Number(parsed.totalBaked) || 0),
      bestScore: Math.max(0, Number(parsed.bestScore) || 0),
      bestGradeId: typeof parsed.bestGradeId === 'string' ? parsed.bestGradeId : '',
      bestGradeName: typeof parsed.bestGradeName === 'string' ? parsed.bestGradeName : '',
    };
  } catch {
    return { totalBaked: 0, bestScore: 0, bestGradeId: '', bestGradeName: '' };
  }
}

export function saveProgress(data) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      totalBaked: Math.max(0, Number(data.totalBaked) || 0),
      bestScore: Math.max(0, Number(data.bestScore) || 0),
      bestGradeId: data.bestGradeId || '',
      bestGradeName: data.bestGradeName || '',
    }));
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
    this.titleCardEl = document.getElementById('title-card');
    this.fireHintEl = document.getElementById('fire-hint');
    this.pourHintEl = document.getElementById('pour-hint');

    // Phase 2 UI elements
    this.toPlateBtn = document.getElementById('to-plate-btn');
    this.plateDropZone = document.getElementById('plate-drop-zone');
    this.swatchCard = document.getElementById('swatch-card');
    this.swatchChipsEl = document.getElementById('swatch-chips');
    this.swatchNameEl = document.getElementById('swatch-name');
    this.swatchNoteEl = document.getElementById('swatch-note');
    this.plateHudEl = document.getElementById('plate-hud');
    this.totalCounterEl = document.getElementById('total-counter');
    this.milestoneTagEl = document.getElementById('milestone-tag');
    this.butterBtn = document.getElementById('butter-btn');
    this.syrupBtn = document.getElementById('syrup-btn');
    this.bakeMoreBtn = document.getElementById('bake-more-btn');

    this.currentLevel = 0;
    this.introDismissed = false;
    this.pourHintDismissed = false;
    this.pourHintShown = false;
    this.hintDismissed = false;
    this.hintShown = false;
    this.toPlateVisible = false;
    this.swatchTimer = null;
    this.swatchChipRows = new Map();

    this.buildSwatchChips();
    this.setupKnob();
    this.setupCloth();
    this.setupSound();
    this.setupPhase2Controls();
    this.startClock();
  }

  buildSwatchChips() {
    this.swatchChipsEl.innerHTML = '';
    this.swatchChipRows.clear();

    for (const g of SWATCH_GRADES) {
      const row = document.createElement('div');
      row.className = 'swatch-chip-row';
      row.dataset.grade = g.id;

      const chip = document.createElement('div');
      chip.className = 'swatch-chip';
      chip.style.background = g.color;
      row.appendChild(chip);

      // Hand-drawn oval ink circle SVG (shown only on active matched chip)
      const svgNS = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(svgNS, 'svg');
      svg.setAttribute('class', 'swatch-hand-circle');
      svg.setAttribute('viewBox', '0 0 100 30');
      svg.setAttribute('preserveAspectRatio', 'none');
      svg.style.display = 'none';

      const path = document.createElementNS(svgNS, 'path');
      // Natural slightly imperfect hand-drawn pen loop circling the chip
      path.setAttribute(
        'd',
        'M 14 5 C 38 1, 76 1, 92 7 C 99 12, 97 23, 84 26 C 60 30, 22 29, 8 22 C 1 17, 4 7, 22 4'
      );
      svg.appendChild(path);
      row.appendChild(svg);

      this.swatchChipsEl.appendChild(row);
      this.swatchChipRows.set(g.id, { row, svg });
    }
  }

  showSwatchCard(grade, { persistent = false } = {}) {
    if (!grade) return;
    if (this.swatchTimer) {
      clearTimeout(this.swatchTimer);
      this.swatchTimer = null;
    }

    for (const [id, entry] of this.swatchChipRows.entries()) {
      entry.svg.style.display = id === grade.id ? 'block' : 'none';
    }

    this.swatchNameEl.textContent = grade.name;
    this.swatchNoteEl.textContent = grade.note;
    this.swatchCard.classList.toggle('is-practice', !!grade.firstPractice);
    this.swatchCard.classList.toggle('has-seal', !!grade.goldSeal);

    // Trigger slide-in
    this.swatchCard.classList.add('visible');

    if (!persistent) {
      this.swatchTimer = setTimeout(() => {
        this.hideSwatchCard();
      }, 5600);
    }
  }

  hideSwatchCard() {
    if (this.swatchTimer) {
      clearTimeout(this.swatchTimer);
      this.swatchTimer = null;
    }
    this.swatchCard.classList.remove('visible');
  }

  setMode(mode) {
    const isPlate = mode === 'plate';
    document.body.classList.toggle('mode-plate', isPlate);
    this.plateHudEl.setAttribute('aria-hidden', String(!isPlate));
    if (isPlate) {
      this.hideSwatchCard();
      this.setPlateDropZone(false, false);
      this.setToPlateButton(false);
    }
  }

  setPlateMeta(totalBaked, stackCount) {
    this.totalCounterEl.textContent = `通算 ${totalBaked}枚`;
    if (stackCount >= 50) {
      this.milestoneTagEl.textContent = '誰が食べるの';
      this.milestoneTagEl.classList.add('visible');
    } else if (stackCount >= 20) {
      this.milestoneTagEl.textContent = 'タワー';
      this.milestoneTagEl.classList.add('visible');
    } else {
      this.milestoneTagEl.textContent = '';
      this.milestoneTagEl.classList.remove('visible');
    }
  }

  setToPlateButton(visible, screenX = 0, screenY = 0) {
    if (!visible) {
      if (this.toPlateVisible) {
        this.toPlateVisible = false;
        this.toPlateBtn.classList.remove('visible');
      }
      return;
    }
    // Clamp gently within safe viewport margins (never overlapping top bar or bottom controls)
    const w = window.innerWidth;
    const h = window.innerHeight;
    const x = Math.max(66, Math.min(w - 66, screenX));
    const y = Math.max(82, Math.min(h - 152, screenY));
    this.toPlateBtn.style.left = `${x.toFixed(1)}px`;
    this.toPlateBtn.style.top = `${y.toFixed(1)}px`;
    if (!this.toPlateVisible) {
      this.toPlateVisible = true;
      this.toPlateBtn.classList.add('visible');
    }
  }

  setPlateDropZone(visible, hover = false) {
    this.plateDropZone.classList.toggle('visible', !!visible);
    this.plateDropZone.classList.toggle('hover', !!visible && !!hover);
  }

  isPointInDropZone(clientX, clientY) {
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (w >= 720) {
      // Desktop: right side drop zone
      return clientX > w - 190 && clientY > 60 && clientY < h - 80;
    }
    // Mobile: top-right drop zone
    return clientX > w - 155 && clientY < Math.max(255, h * 0.34);
  }

  setHeatLevel(level) {
    this.currentLevel = Math.max(0, Math.min(3, level | 0));
    this.stovePanel.dataset.level = String(this.currentLevel);
    this.knobBody.style.transform = `rotate(${KNOB_ANGLES[this.currentLevel]}deg)`;
    this.ticks.forEach((el) => {
      el.classList.toggle('active', Number(el.dataset.level) === this.currentLevel);
    });
  }

  setupPhase2Controls() {
    // Tap swatch card to dismiss early
    this.swatchCard.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.swatchCard.addEventListener('click', (e) => {
      e.stopPropagation();
      this.hideSwatchCard();
    });

    // Subtle "お皿へ" button near cooked pancake
    this.toPlateBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.toPlateBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.handlers.onPlateButton) this.handlers.onPlateButton();
    });

    // Plate screen: Butter drop button (tap)
    this.butterBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.butterBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.handlers.onDropButter) this.handlers.onDropButter();
    });

    // Plate screen: Maple syrup button (press and hold)
    let syrupPointerId = null;
    const stopSyrup = (e) => {
      if (syrupPointerId === null) return;
      if (e && e.pointerId !== undefined && e.pointerId !== syrupPointerId) return;
      syrupPointerId = null;
      this.syrupBtn.classList.remove('pouring');
      if (this.handlers.onSyrupPourChange) this.handlers.onSyrupPourChange(false);
    };

    this.syrupBtn.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      e.preventDefault();
      syrupPointerId = e.pointerId;
      this.syrupBtn.setPointerCapture(e.pointerId);
      this.syrupBtn.classList.add('pouring');
      if (this.handlers.onSyrupPourChange) this.handlers.onSyrupPourChange(true);
    });
    this.syrupBtn.addEventListener('pointerup', (e) => {
      e.stopPropagation();
      stopSyrup(e);
    });
    this.syrupBtn.addEventListener('pointercancel', (e) => {
      e.stopPropagation();
      stopSyrup(e);
    });

    // Plate screen: "もう1枚焼く" return to pan
    this.bakeMoreBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.bakeMoreBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      stopSyrup();
      if (this.handlers.onBakeMore) this.handlers.onBakeMore();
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

  setIntroVisible(visible) {
    if (this.introDismissed) visible = false;
    if (this.titleCardEl) {
      this.titleCardEl.classList.toggle('visible', !!visible);
      this.titleCardEl.classList.toggle('dismissed', !visible && this.introDismissed);
    }
    if (this.fireHintEl) {
      this.fireHintEl.classList.toggle('visible', !!visible);
      this.fireHintEl.classList.toggle('dismissed', !visible && this.introDismissed);
    }
  }

  dismissIntro() {
    if (this.introDismissed) return;
    this.introDismissed = true;
    this.setIntroVisible(false);
  }

  setPourHintVisible(visible) {
    if (this.pourHintDismissed) visible = false;
    if (visible === this.pourHintShown) return;
    this.pourHintShown = visible;
    if (this.pourHintEl) {
      this.pourHintEl.classList.toggle('visible', visible);
    }
  }

  dismissPourHint() {
    if (this.pourHintDismissed) return;
    this.pourHintDismissed = true;
    this.pourHintShown = false;
    if (this.pourHintEl) {
      this.pourHintEl.classList.remove('visible');
    }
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
