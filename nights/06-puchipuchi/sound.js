// 第6夜「プチプチ」Web Audio API 手続き的効果音（外部音声ファイルなし）

export class PuchiSound {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.whiteBuffer = null;
    this.pinkBuffer = null;
    this.rushTimer = null;
    this.rushStep = 0;
    this.lastPopTime = 0;
  }

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return false;
      this.ctx = new AudioCtx();
      this._buildNoiseBuffers();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return true;
  }

  setMuted(muted) {
    this.muted = !!muted;
    if (this.muted) {
      this.stopRushLoop();
    }
  }

  _buildNoiseBuffers() {
    const sr = this.ctx.sampleRate;
    const len = sr * 1.5;

    // 鋭いクリック・破裂用のホワイトノイズ
    const wBuf = this.ctx.createBuffer(1, len, sr);
    const wData = wBuf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      wData[i] = Math.random() * 2 - 1;
    }
    this.whiteBuffer = wBuf;

    // こすれ・空気抜け・紙用のやわらかいピンク寄りノイズ
    const pBuf = this.ctx.createBuffer(1, len, sr);
    const pData = pBuf.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.996 * b0 + w * 0.03;
      b1 = 0.982 * b1 + w * 0.035;
      b2 = 0.94 * b2 + w * 0.055;
      pData[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + w * 0.16) * 1.45));
    }
    this.pinkBuffer = pBuf;
  }

  // 指で押しつぶす瞬間の微かなビニールの「きゅ」
  playSqueeze(seed = Math.random()) {
    if (this.muted || !this.unlock() || !this.pinkBuffer) return;
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.pinkBuffer;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    const baseFreq = 520 + seed * 320;
    bp.frequency.setValueAtTime(baseFreq, now);
    bp.frequency.exponentialRampToValueAtTime(baseFreq * 1.38, now + 0.032);
    bp.Q.value = 3.2;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.038, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.038);

    src.connect(bp);
    bp.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(now, Math.random() * 0.8, 0.045);
  }

  // 主役の「プチッ」：極短の「きゅ」＋3〜6msの鋭い高域ノイズクリック＋空気腔の小さな破裂共鳴
  playPop(seed = Math.random(), boost = 1) {
    if (this.muted || !this.unlock() || !this.whiteBuffer) return;
    const now = this.ctx.currentTime;
    // 同時多発時の音割れ防止のため、わずかに時間をずらす
    const t = Math.max(now, this.lastPopTime + 0.006);
    this.lastPopTime = t;

    const vol = (0.85 + Math.random() * 0.3) * boost;

    // 1. 直前のごく短い低めこすれ（きゅ）
    if (this.pinkBuffer) {
      const rub = this.ctx.createBufferSource();
      rub.buffer = this.pinkBuffer;
      const rBp = this.ctx.createBiquadFilter();
      rBp.type = 'bandpass';
      rBp.frequency.setValueAtTime(640 + seed * 280, t);
      rBp.Q.value = 2.6;
      const rGain = this.ctx.createGain();
      rGain.gain.setValueAtTime(0.0001, t);
      rGain.gain.linearRampToValueAtTime(0.042 * vol, t + 0.004);
      rGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.015);
      rub.connect(rBp);
      rBp.connect(rGain);
      rGain.connect(this.ctx.destination);
      rub.start(t, Math.random() * 0.8, 0.02);
    }

    const burstT = t + 0.004;
    const envDur = 0.0032 + Math.random() * 0.0032; // 3.2〜6.4ms

    // 2. 鋭いノイズ破裂（2〜5kHz のバンドパス）
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.whiteBuffer;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2150 + seed * 2750, burstT);
    bp.Q.value = 2.0 + Math.random() * 1.6;

    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(1100, burstT);

    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.0001, burstT);
    nGain.gain.linearRampToValueAtTime(0.55 * vol, burstT + 0.0008);
    nGain.gain.exponentialRampToValueAtTime(0.0001, burstT + envDur + 0.009);

    noise.connect(bp);
    bp.connect(hp);
    hp.connect(nGain);
    nGain.connect(this.ctx.destination);
    noise.start(burstT, Math.random() * 0.9, 0.03);

    // 3. 空気の粒がはじける中空の「ぽちっ」共鳴（プチプチ特有の気持ちよさ）
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    const startF = 1150 + seed * 780;
    const endF = 230 + seed * 140;
    osc.frequency.setValueAtTime(startF, burstT);
    osc.frequency.exponentialRampToValueAtTime(endF, burstT + 0.014);

    const oGain = this.ctx.createGain();
    oGain.gain.setValueAtTime(0.0001, burstT);
    oGain.gain.linearRampToValueAtTime(0.26 * vol, burstT + 0.0012);
    oGain.gain.exponentialRampToValueAtTime(0.0001, burstT + 0.017);

    osc.connect(oGain);
    oGain.connect(this.ctx.destination);
    osc.start(burstT);
    osc.stop(burstT + 0.022);
  }

  // 固い粒を押したけどまだ潰れないときの「ぐにゅっ」
  playHardResist() {
    if (this.muted || !this.unlock()) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.045);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  // 固い粒がやっと潰れたときの「バチン！」
  playHardPop() {
    if (this.muted || !this.unlock() || !this.whiteBuffer) return;
    const now = this.ctx.currentTime;

    // 低め・大きめのインパクトクリック＋少し長い余韻
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.whiteBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1650, now);
    bp.frequency.exponentialRampToValueAtTime(900, now + 0.045);
    bp.Q.value = 1.1;

    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.0001, now);
    nGain.gain.linearRampToValueAtTime(0.68, now + 0.0012);
    nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.052);

    noise.connect(bp);
    bp.connect(nGain);
    nGain.connect(this.ctx.destination);
    noise.start(now, Math.random() * 0.8, 0.065);

    // しっかりした低い胴鳴りスナップ
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(840, now);
    osc.frequency.exponentialRampToValueAtTime(105, now + 0.038);

    const oGain = this.ctx.createGain();
    oGain.gain.setValueAtTime(0.0001, now);
    oGain.gain.linearRampToValueAtTime(0.38, now + 0.002);
    oGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.048);

    osc.connect(oGain);
    oGain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.055);
  }

  // 不発の「ぷしゅ…」：やわらかいノイズが150msで抜ける
  playDud() {
    if (this.muted || !this.unlock() || !this.pinkBuffer) return;
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.pinkBuffer;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1750, now);
    bp.frequency.exponentialRampToValueAtTime(620, now + 0.15);
    bp.Q.value = 1.6;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.095, now + 0.018);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.165);

    src.connect(bp);
    bp.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(now, Math.random() * 0.8, 0.18);
  }

  // コイン「チャリン」：非整数倍サイン波の金属音、複数枚は少しずつずらす
  playCoin(count = 1) {
    if (this.muted || !this.unlock()) return;
    const now = this.ctx.currentTime;
    const playCount = Math.min(count, 10);

    for (let i = 0; i < playCount; i++) {
      const t = now + i * 0.055 + Math.random() * 0.018;
      const pitchMul = 0.94 + Math.random() * 0.14;
      const partials = [
        { f: 2540 * pitchMul, a: 0.085, d: 0.19 },
        { f: 4035 * pitchMul, a: 0.055, d: 0.16 },
        { f: 5710 * pitchMul, a: 0.035, d: 0.12 },
        { f: 7490 * pitchMul, a: 0.02, d: 0.09 },
      ];
      for (const p of partials) {
        const osc = this.ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(p.f, t);

        const gain = this.ctx.createGain();
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.linearRampToValueAtTime(p.a, t + 0.0025);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + p.d);

        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(t);
        osc.stop(t + p.d + 0.02);
      }
    }
  }

  // 保留の色が上がる「キュイン」
  playKyuin(tier = 1) {
    if (this.muted || !this.unlock()) return;
    const now = this.ctx.currentTime;
    const base = 780 + tier * 140;

    // 上昇スイープ
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 2.55, now + 0.13);
    osc.frequency.exponentialRampToValueAtTime(base * 2.35, now + 0.24);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.26);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.28);

    // キラッとした倍音
    const osc2 = this.ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(base * 1.5, now + 0.05);
    osc2.frequency.exponentialRampToValueAtTime(base * 3.1, now + 0.2);

    const g2 = this.ctx.createGain();
    g2.gain.setValueAtTime(0.0001, now + 0.05);
    g2.gain.linearRampToValueAtTime(0.055, now + 0.08);
    g2.gain.exponentialRampToValueAtTime(0.0001, now + 0.25);

    osc2.connect(g2);
    g2.connect(this.ctx.destination);
    osc2.start(now + 0.05);
    osc2.stop(now + 0.27);
  }

  // カットイン「ドン！」（低いキック＋ノイズ）
  playCutin() {
    if (this.muted || !this.unlock()) return;
    const now = this.ctx.currentTime;

    // 重低音キック
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(150, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.24);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.42, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.36);

    // 衝撃のノイズスラム
    if (this.whiteBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.whiteBuffer;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(2200, now);
      lp.frequency.exponentialRampToValueAtTime(280, now + 0.22);

      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.0001, now);
      ng.gain.linearRampToValueAtTime(0.24, now + 0.006);
      ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.25);

      src.connect(lp);
      lp.connect(ng);
      ng.connect(this.ctx.destination);
      src.start(now, Math.random() * 0.5, 0.27);
    }
  }

  // ガセ演出のしょんぼり音
  playGase() {
    if (this.muted || !this.unlock()) return;
    const now = this.ctx.currentTime;
    const notes = [
      { f1: 370, f2: 350, t: 0, dur: 0.17 },
      { f1: 345, f2: 265, t: 0.19, dur: 0.36 },
    ];
    for (const n of notes) {
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(n.f1, now + n.t);
      osc.frequency.exponentialRampToValueAtTime(n.f2, now + n.t + n.dur);

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now + n.t);
      gain.gain.linearRampToValueAtTime(0.11, now + n.t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + n.t + n.dur);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now + n.t);
      osc.stop(now + n.t + n.dur + 0.02);
    }
  }

  // リーチ点灯音
  playReachStep(step = 0) {
    if (this.muted || !this.unlock()) return;
    const now = this.ctx.currentTime;
    const freqs = [587.3, 659.3, 880];
    const f = freqs[Math.min(step, 2)];

    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(f, now);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.085, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.24);
  }

  // RUSH 中のテンポの速い小さな電子音ループ（うるさすぎない）
  startRushLoop() {
    this.stopRushLoop();
    if (this.muted || !this.unlock()) return;

    // 軽快なパチンコ確変風アルペジオ（16分音符・150BPM = 100ms刻み）
    const melody = [
      523.25, 659.25, 783.99, 1046.5,
      783.99, 659.25, 880.0, 1046.5,
      587.33, 739.99, 880.0, 1174.66,
      987.77, 880.0, 783.99, 659.25,
    ];
    this.rushStep = 0;

    const tick = () => {
      if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
      const now = this.ctx.currentTime;
      const idx = this.rushStep % melody.length;
      const f = melody[idx];

      // 控えめなリード電子音
      const osc = this.ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.setValueAtTime(f, now);

      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1800, now);

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.024, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.082);

      osc.connect(lp);
      lp.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.09);

      // 4拍ごとの軽いベースパルス
      if (idx % 4 === 0) {
        const bass = this.ctx.createOscillator();
        bass.type = 'triangle';
        bass.frequency.setValueAtTime(idx < 8 ? 130.8 : 146.8, now);
        const bg = this.ctx.createGain();
        bg.gain.setValueAtTime(0.0001, now);
        bg.gain.linearRampToValueAtTime(0.045, now + 0.01);
        bg.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
        bass.connect(bg);
        bg.connect(this.ctx.destination);
        bass.start(now);
        bass.stop(now + 0.16);
      }

      this.rushStep++;
    };

    tick();
    this.rushTimer = window.setInterval(tick, 108);
  }

  stopRushLoop() {
    if (this.rushTimer !== null) {
      window.clearInterval(this.rushTimer);
      this.rushTimer = null;
    }
  }

  // RUSH 終了のパチンコ屋風チャイム（ピンポンパンポーン）
  playRushEnd() {
    if (this.muted || !this.unlock()) return;
    const now = this.ctx.currentTime;
    const notes = [659.25, 523.25, 587.33, 392.0];
    notes.forEach((f, i) => {
      const t = now + i * 0.22;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.075, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.36);
    });
  }

  // シートおかわり（くるくる丸まって新しいシートが入る）
  playSheetSwap() {
    if (this.muted || !this.unlock() || !this.pinkBuffer) return;
    const now = this.ctx.currentTime;

    [0, 0.32].forEach((offset, idx) => {
      const src = this.ctx.createBufferSource();
      src.buffer = this.pinkBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(idx === 0 ? 1500 : 1100, now + offset);
      bp.frequency.exponentialRampToValueAtTime(idx === 0 ? 2400 : 800, now + offset + 0.22);
      bp.Q.value = 1.1;

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, now + offset);
      g.gain.linearRampToValueAtTime(0.075, now + offset + 0.05);
      g.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.25);

      src.connect(bp);
      bp.connect(g);
      g.connect(this.ctx.destination);
      src.start(now + offset, Math.random() * 0.7, 0.27);
    });
  }

  // レジ「チーン」
  playRegister() {
    if (this.muted || !this.unlock()) return;
    const now = this.ctx.currentTime;

    // 引き出しの「カシャッ」
    if (this.whiteBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.whiteBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1600;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.08, now + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);
      src.connect(bp);
      bp.connect(g);
      g.connect(this.ctx.destination);
      src.start(now, 0.1, 0.07);
    }

    // ベル「チーン」
    const bellT = now + 0.065;
    const partials = [
      { f: 2093, a: 0.14, d: 0.95 },
      { f: 4195, a: 0.07, d: 0.65 },
      { f: 6260, a: 0.035, d: 0.4 },
    ];
    for (const p of partials) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(p.f, bellT);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, bellT);
      g.gain.linearRampToValueAtTime(p.a, bellT + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, bellT + p.d);
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(bellT);
      osc.stop(bellT + p.d + 0.03);
    }
  }

  // 戸棚のガラス戸「キィ…」
  playCabinetDoor(opening = true) {
    if (this.muted || !this.unlock() || !this.pinkBuffer) return;
    const now = this.ctx.currentTime;

    // 木の溝をすべる音
    const src = this.ctx.createBufferSource();
    src.buffer = this.pinkBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(opening ? 720 : 880, now);
    bp.frequency.linearRampToValueAtTime(opening ? 960 : 620, now + 0.34);
    bp.Q.value = 2.4;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.055, now + 0.06);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.38);

    src.connect(bp);
    bp.connect(g);
    g.connect(this.ctx.destination);
    src.start(now, Math.random() * 0.6, 0.4);

    // 細い「キィ」のきしみ
    const creak = this.ctx.createOscillator();
    creak.type = 'sine';
    creak.frequency.setValueAtTime(opening ? 1420 : 1280, now + 0.05);
    creak.frequency.exponentialRampToValueAtTime(opening ? 1860 : 1020, now + 0.27);
    const cg = this.ctx.createGain();
    cg.gain.setValueAtTime(0.0001, now + 0.05);
    cg.gain.linearRampToValueAtTime(0.028, now + 0.13);
    cg.gain.exponentialRampToValueAtTime(0.0001, now + 0.31);
    creak.connect(cg);
    cg.connect(this.ctx.destination);
    creak.start(now + 0.05);
    creak.stop(now + 0.33);
  }

  // 戸棚の物が勝手に「かたっ」と動く音
  playCabinetWiggle() {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(160, now + 0.04);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.04, now + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  // ボタンの小さな紙札タップ音
  playUiClick() {
    if (this.muted || !this.unlock()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(480, now);
    osc.frequency.exponentialRampToValueAtTime(210, now + 0.03);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.045, now + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.035);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.04);
  }
}
