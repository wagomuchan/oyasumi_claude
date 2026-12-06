// Pure Web Audio API procedural sound synthesis for Hotcake.
// Zero audio files. Unlocked on first user gesture.

export class HotcakeSound {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.initialized = false;

    this.masterGain = null;
    this.sizzleGain = null;
    this.sizzleFilter = null;
    this.flameGain = null;
    this.pourGain = null;
    this.pourFilter = null;
    this.syrupGain = null;
    this.syrupFilter = null;
    this.syrupGlugTimer = 0;

    this.pinkBuf = null;
    this.whiteBuf = null;

    this.sizzleBurst = 0;
    this.crackleTimer = 0;
  }

  unlock() {
    if (!this.initialized) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.buildBuffers();
      this.buildContinuousLoops();
      this.initialized = true;
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  setEnabled(on) {
    this.enabled = !!on;
    if (this.masterGain && this.ctx) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(this.enabled ? 0.85 : 0.0, now, 0.04);
    }
  }

  buildBuffers() {
    const sr = this.ctx.sampleRate;
    const len = sr * 3;

    // White noise buffer
    this.whiteBuf = this.ctx.createBuffer(1, len, sr);
    const wd = this.whiteBuf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      wd[i] = Math.random() * 2 - 1;
    }

    // Pink noise buffer (Paul Kellet's filter)
    this.pinkBuf = this.ctx.createBuffer(1, len, sr);
    const pd = this.pinkBuf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.96900 * b2 + w * 0.1538520;
      b3 = 0.86650 * b3 + w * 0.3104856;
      b4 = 0.55000 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.0168980;
      pd[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
      b6 = w * 0.115926;
    }
  }

  buildContinuousLoops() {
    const ctx = this.ctx;
    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = this.enabled ? 0.85 : 0.0;
    this.masterGain.connect(ctx.destination);

    // 1. Continuous cooking sizzle ("ジュー"): pink noise -> highpass + warm shelf
    const sizzleSrc = ctx.createBufferSource();
    sizzleSrc.buffer = this.pinkBuf;
    sizzleSrc.loop = true;

    const sizzleHP = ctx.createBiquadFilter();
    sizzleHP.type = 'highpass';
    sizzleHP.frequency.value = 1850;
    sizzleHP.Q.value = 0.6;

    this.sizzleFilter = ctx.createBiquadFilter();
    this.sizzleFilter.type = 'bandpass';
    this.sizzleFilter.frequency.value = 3900;
    this.sizzleFilter.Q.value = 0.55;

    this.sizzleGain = ctx.createGain();
    this.sizzleGain.gain.value = 0;

    sizzleSrc.connect(sizzleHP);
    sizzleHP.connect(this.sizzleFilter);
    this.sizzleFilter.connect(this.sizzleGain);
    this.sizzleGain.connect(this.masterGain);
    sizzleSrc.start();

    // 2. Gas burner gentle roar ("ゴー")
    const flameSrc = ctx.createBufferSource();
    flameSrc.buffer = this.pinkBuf;
    flameSrc.loop = true;

    const flameLP = ctx.createBiquadFilter();
    flameLP.type = 'bandpass';
    flameLP.frequency.value = 260;
    flameLP.Q.value = 0.7;

    this.flameGain = ctx.createGain();
    this.flameGain.gain.value = 0;

    flameSrc.connect(flameLP);
    flameLP.connect(this.flameGain);
    this.flameGain.connect(this.masterGain);
    flameSrc.start();

    // 3. Batter pouring viscous stream ("とろーっ")
    const pourSrc = ctx.createBufferSource();
    pourSrc.buffer = this.pinkBuf;
    pourSrc.loop = true;

    this.pourFilter = ctx.createBiquadFilter();
    this.pourFilter.type = 'lowpass';
    this.pourFilter.frequency.value = 410;
    this.pourFilter.Q.value = 2.4;

    this.pourGain = ctx.createGain();
    this.pourGain.gain.value = 0;

    pourSrc.connect(this.pourFilter);
    this.pourFilter.connect(this.pourGain);
    this.pourGain.connect(this.masterGain);
    pourSrc.start();

    // 4. Maple syrup viscous trickle ("とろとろ")
    const syrupSrc = ctx.createBufferSource();
    syrupSrc.buffer = this.pinkBuf;
    syrupSrc.loop = true;

    this.syrupFilter = ctx.createBiquadFilter();
    this.syrupFilter.type = 'bandpass';
    this.syrupFilter.frequency.value = 320;
    this.syrupFilter.Q.value = 2.8;

    this.syrupGain = ctx.createGain();
    this.syrupGain.gain.value = 0;

    syrupSrc.connect(this.syrupFilter);
    this.syrupFilter.connect(this.syrupGain);
    this.syrupGain.connect(this.masterGain);
    syrupSrc.start();
  }

  update(dt, { sizzleLevel, heatLevel, isPouring, panTemp, isPouringSyrup = false, inPlateMode = false }) {
    if (!this.initialized || !this.ctx || !this.enabled) return;
    const now = this.ctx.currentTime;

    // Decay transient sizzle surge (from pouring fresh batter or flip landing)
    if (this.sizzleBurst > 0) {
      this.sizzleBurst = Math.max(0, this.sizzleBurst - dt * 1.4);
    }

    // Mute/dampen stove & pan loops gently while admiring the plate
    const panAudible = inPlateMode ? 0.16 : 1.0;

    const totalSizzle = Math.min(1.45, sizzleLevel + this.sizzleBurst * 0.68);
    const targetSizzleGain = totalSizzle * 0.25 * panAudible;
    this.sizzleGain.gain.setTargetAtTime(targetSizzleGain, now, 0.055);
    this.sizzleFilter.frequency.setTargetAtTime(2900 + Math.min(1.2, totalSizzle) * 2300, now, 0.09);

    // Random fine crackle pops ("パチパチ") proportional to active sizzle
    if (!inPlateMode && totalSizzle > 0.08) {
      this.crackleTimer -= dt;
      if (this.crackleTimer <= 0) {
        this.playMicroCrackle(totalSizzle);
        this.crackleTimer = (0.04 + Math.random() * 0.16) / Math.max(0.25, totalSizzle);
      }
    }

    // Subtle gas burner flame hum
    const flameAmp = (heatLevel === 0 ? 0 : heatLevel === 1 ? 0.024 : heatLevel === 2 ? 0.048 : 0.095) * panAudible;
    this.flameGain.gain.setTargetAtTime(flameAmp, now, 0.1);

    // Viscous batter pour sound
    const pourAmp = !inPlateMode && isPouring ? 0.16 : 0;
    this.pourGain.gain.setTargetAtTime(pourAmp, now, 0.06);
    if (!inPlateMode && isPouring) {
      const wobble = 350 + Math.sin(now * 9.2) * 75 + Math.sin(now * 4.7) * 40;
      this.pourFilter.frequency.setTargetAtTime(wobble, now, 0.04);
      if (panTemp > 110) {
        this.sizzleBurst = Math.max(this.sizzleBurst, Math.min(0.65, (panTemp - 105) / 115));
      }
    }

    // Maple syrup viscous "とろとろ" stream
    const syrupAmp = inPlateMode && isPouringSyrup ? 0.19 : 0;
    this.syrupGain.gain.setTargetAtTime(syrupAmp, now, 0.07);
    if (inPlateMode && isPouringSyrup) {
      const sway = 290 + Math.sin(now * 6.8) * 65 + Math.sin(now * 3.1) * 35;
      this.syrupFilter.frequency.setTargetAtTime(sway, now, 0.05);
      this.syrupGlugTimer -= dt;
      if (this.syrupGlugTimer <= 0) {
        this._playSyrupDroplet();
        this.syrupGlugTimer = 0.14 + Math.random() * 0.14;
      }
    }
  }

  playMicroCrackle(intensity) {
    if (!this.initialized || !this.enabled) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.whiteBuf;
    const offset = Math.random() * 2.5;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 3200 + Math.random() * 4800;
    bp.Q.value = 3.5;

    const g = ctx.createGain();
    const peak = (0.015 + Math.random() * 0.032) * intensity;
    g.gain.setValueAtTime(peak, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.012 + Math.random() * 0.012);

    src.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    src.start(now, offset, 0.03);
  }

  // Stove knob turn: mechanical click, plus piezo "カチカチ…ボッ" when igniting from 0
  playStoveChange(prevLevel, nextLevel) {
    this.unlock();
    if (!this.initialized || !this.enabled) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    if (prevLevel === 0 && nextLevel > 0) {
      // Classic piezo sparks "カチカチ" then warm gas ignition "ボッ"
      this._triggerClick(now, 2400, 0.16);
      this._triggerClick(now + 0.11, 2650, 0.18);
      this._triggerIgnitionWoosh(now + 0.21);
    } else {
      // Crisp mechanical dial detent click
      this._triggerClick(now, nextLevel === 0 ? 1400 : 1950, 0.15);
    }
  }

  _triggerClick(when, freq, amp) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.whiteBuf;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = freq;
    bp.Q.value = 4.2;

    const g = ctx.createGain();
    g.gain.setValueAtTime(amp, when);
    g.gain.exponentialRampToValueAtTime(0.0001, when + 0.022);

    src.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    src.start(when, Math.random() * 2, 0.03);
  }

  _triggerIgnitionWoosh(when) {
    const ctx = this.ctx;
    // Soft low gas "ボッ" thump
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115, when);
    osc.frequency.exponentialRampToValueAtTime(42, when + 0.18);

    const og = ctx.createGain();
    og.gain.setValueAtTime(0.001, when);
    og.gain.linearRampToValueAtTime(0.24, when + 0.025);
    og.gain.exponentialRampToValueAtTime(0.0001, when + 0.22);

    osc.connect(og);
    og.connect(this.masterGain);
    osc.start(when);
    osc.stop(when + 0.24);

    // Warm flame puff noise
    const src = ctx.createBufferSource();
    src.buffer = this.pinkBuf;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(680, when);
    lp.frequency.exponentialRampToValueAtTime(190, when + 0.28);

    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.001, when);
    ng.gain.linearRampToValueAtTime(0.26, when + 0.03);
    ng.gain.exponentialRampToValueAtTime(0.0001, when + 0.30);

    src.connect(lp);
    lp.connect(ng);
    ng.connect(this.masterGain);
    src.start(when, Math.random() * 2, 0.34);
  }

  // Tiny delicate bubble pop ("ぷつ")
  playBubblePop(radius = 1.6) {
    if (!this.initialized || !this.enabled) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const baseFreq = 1480 - Math.min(600, radius * 180) + (Math.random() - 0.5) * 320;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.42, now + 0.024);

    const g = ctx.createGain();
    const amp = 0.028 + Math.random() * 0.024;
    g.gain.setValueAtTime(amp, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.028);

    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.032);
  }

  // Spatula sliding underneath ("シャッ")
  playSpatulaSlide() {
    this.unlock();
    if (!this.initialized || !this.enabled) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.whiteBuf;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2200, now);
    bp.frequency.exponentialRampToValueAtTime(4800, now + 0.14);
    bp.Q.value = 2.6;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.14, now + 0.035);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);

    src.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    src.start(now, Math.random() * 2, 0.18);
  }

  // Crisp transient "ジュッ!!" sizzle swell when fresh batter hits hot pan or pancake lands after flip
  playSizzleSurge(strength = 1.0) {
    if (!this.initialized || !this.enabled || strength <= 0.05) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const s = Math.min(1.35, Math.max(0.1, strength));

    const src = ctx.createBufferSource();
    src.buffer = this.pinkBuf;

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1750;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(4800, now);
    bp.frequency.exponentialRampToValueAtTime(2900, now + 0.42);
    bp.Q.value = 0.65;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.24 * s, now + 0.028);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.46);

    src.connect(hp);
    hp.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    src.start(now, Math.random() * 2, 0.52);

    // Burst of fine crisp micro-crackles right on impact
    for (let i = 0; i < 4; i++) {
      setTimeout(() => {
        this.playMicroCrackle(0.95 * s);
      }, 15 + i * 38 + Math.random() * 25);
    }

    this.sizzleBurst = Math.max(this.sizzleBurst, 1.15 * s);
  }

  // Triggered the moment batter starts pouring onto a warm/hot pan
  playPourSizzleStart(panTemp) {
    this.unlock();
    if (panTemp < 88) return;
    const power = Math.min(1.25, Math.max(0.25, (panTemp - 85) / 88));
    this.playSizzleSurge(power);
  }

  // Pancake landing after flip ("パフッ" + unmistakable sizzle surge)
  playFlipLand() {
    if (!this.initialized || !this.enabled) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Soft pillowy low thud
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(118, now);
    osc.frequency.exponentialRampToValueAtTime(46, now + 0.12);

    const og = ctx.createGain();
    og.gain.setValueAtTime(0.28, now);
    og.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);

    osc.connect(og);
    og.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.16);

    // Muffled air-puff ("パフッ")
    const src = ctx.createBufferSource();
    src.buffer = this.pinkBuf;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(920, now);
    lp.frequency.exponentialRampToValueAtTime(240, now + 0.14);

    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.22, now);
    ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);

    src.connect(lp);
    lp.connect(ng);
    ng.connect(this.masterGain);
    src.start(now, Math.random() * 2, 0.18);

    // Unmistakable brief sizzle swell as fresh surface hits hot pan!
    this.playSizzleSurge(1.1);
  }

  // Water droplet test audio: 'cold' (シュッ) | 'leidenfrost' (チリチリ) | 'burst' (バチッ)
  playWaterDrop(mode) {
    this.unlock();
    if (!this.initialized || !this.enabled) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    if (mode === 'cold') {
      const src = ctx.createBufferSource();
      src.buffer = this.pinkBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 2600;
      bp.Q.value = 1.1;

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.09, now + 0.04);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.58);

      src.connect(bp);
      bp.connect(g);
      g.connect(this.masterGain);
      src.start(now, Math.random() * 2, 0.65);
    } else if (mode === 'leidenfrost') {
      // Sparkling dancing "チリチリ" micro-sizzles!
      for (let i = 0; i < 16; i++) {
        const delay = i * 0.075 + Math.random() * 0.045;
        const when = now + delay;
        const src = ctx.createBufferSource();
        src.buffer = this.whiteBuf;

        const hp = ctx.createBiquadFilter();
        hp.type = 'bandpass';
        hp.frequency.value = 4600 + Math.random() * 3400;
        hp.Q.value = 2.4;

        const g = ctx.createGain();
        const decay = 1 - i / 18;
        g.gain.setValueAtTime(0.095 * decay, when);
        g.gain.exponentialRampToValueAtTime(0.0001, when + 0.045 + Math.random() * 0.03);

        src.connect(hp);
        hp.connect(g);
        g.connect(this.masterGain);
        src.start(when, Math.random() * 2, 0.09);
      }
    } else {
      // Explosive too-hot "バチッ!" snap + hiss
      this._triggerClick(now, 3800, 0.36);
      this._triggerClick(now + 0.025, 5200, 0.24);
      this._triggerClick(now + 0.06, 4400, 0.16);

      const src = ctx.createBufferSource();
      src.buffer = this.whiteBuf;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 3000;

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.24, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.32);

      src.connect(hp);
      hp.connect(g);
      g.connect(this.masterGain);
      src.start(now, Math.random() * 2, 0.35);
    }
  }

  // Wet cloth steam burst ("ジュワーーッ" 1.5s)
  playWetCloth(power = 0.8) {
    this.unlock();
    if (!this.initialized || !this.enabled) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.pinkBuf;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(3400, now);
    bp.frequency.exponentialRampToValueAtTime(1550, now + 1.55);
    bp.Q.value = 0.65;

    const g = ctx.createGain();
    const peak = 0.16 + 0.34 * power;
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(peak, now + 0.09);
    g.gain.setTargetAtTime(peak * 0.55, now + 0.25, 0.28);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 1.62);

    src.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    src.start(now, Math.random() * 2, 1.7);
  }

  // Pancake landing gently onto ceramic plate ("とん")
  playPlateLand() {
    this.unlock();
    if (!this.initialized || !this.enabled) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Warm pillowy low thud ("と-")
    const thud = ctx.createOscillator();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(145, now);
    thud.frequency.exponentialRampToValueAtTime(64, now + 0.11);

    const tg = ctx.createGain();
    tg.gain.setValueAtTime(0.26, now);
    tg.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
    thud.connect(tg);
    tg.connect(this.masterGain);
    thud.start(now);
    thud.stop(now + 0.15);

    // Subtle glazed-porcelain plate resonance ("ん")
    const clink = ctx.createOscillator();
    clink.type = 'triangle';
    clink.frequency.setValueAtTime(590, now);
    clink.frequency.exponentialRampToValueAtTime(545, now + 0.14);

    const cg = ctx.createGain();
    cg.gain.setValueAtTime(0.001, now);
    cg.gain.linearRampToValueAtTime(0.065, now + 0.008);
    cg.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
    clink.connect(cg);
    cg.connect(this.masterGain);
    clink.start(now);
    clink.stop(now + 0.18);
  }

  // Soft butter pat landing on hotcake ("ぽと")
  playButterDrop() {
    this.unlock();
    if (!this.initialized || !this.enabled) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(245, now);
    osc.frequency.exponentialRampToValueAtTime(118, now + 0.075);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.22, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.095);

    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.11);

    // Tiny soft cushion puff
    const src = ctx.createBufferSource();
    src.buffer = this.pinkBuf;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 480;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.09, now);
    ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);
    src.connect(lp);
    lp.connect(ng);
    ng.connect(this.masterGain);
    src.start(now, Math.random() * 2, 0.08);
  }

  _playSyrupDroplet() {
    if (!this.initialized || !this.enabled) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    const f0 = 220 + Math.random() * 140;
    osc.frequency.setValueAtTime(f0, now);
    osc.frequency.exponentialRampToValueAtTime(f0 * 1.38, now + 0.045);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.032, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);

    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.065);
  }
}
