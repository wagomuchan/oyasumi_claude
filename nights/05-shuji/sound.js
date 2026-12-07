// Web Audio API による手続き的効果音（外部音声ファイルなし）

export class ShujiSound {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.noiseBuffer = null;

    // 筆が紙をこする連続音用ノード
    this.rubSource = null;
    this.rubFilter = null;
    this.rubDryFilter = null;
    this.rubGain = null;
    this.rubDryGain = null;
    this.rubActive = false;

    // 墨をする音の連続制限
    this.lastGrindTime = 0;
  }

  // 初回ユーザー操作で AudioContext を起動
  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return false;
      this.ctx = new AudioCtx();
      this._createNoiseBuffer();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return true;
  }

  setMuted(muted) {
    this.muted = !!muted;
    if (this.muted) {
      this.stopBrushRub();
    }
  }

  _createNoiseBuffer() {
    const sampleRate = this.ctx.sampleRate;
    const length = sampleRate * 2.5;
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    // ピンク寄りの自然な紙ノイズ
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.18) * 1.4));
    }
    this.noiseBuffer = buffer;
  }

  _ensureRubNodes() {
    if (!this.ctx || !this.noiseBuffer || this.rubSource) return;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    // しっとりとした筆のすべり音（中低域の帯域ノイズ）
    const wetFilter = this.ctx.createBiquadFilter();
    wetFilter.type = 'bandpass';
    wetFilter.frequency.value = 900;
    wetFilter.Q.value = 1.4;

    const wetGain = this.ctx.createGain();
    wetGain.gain.value = 0.0001;

    // かすれ時のざらっとした高域ノイズ
    const dryFilter = this.ctx.createBiquadFilter();
    dryFilter.type = 'bandpass';
    dryFilter.frequency.value = 2800;
    dryFilter.Q.value = 1.8;

    const dryGain = this.ctx.createGain();
    dryGain.gain.value = 0.0001;

    src.connect(wetFilter);
    wetFilter.connect(wetGain);
    wetGain.connect(this.ctx.destination);

    src.connect(dryFilter);
    dryFilter.connect(dryGain);
    dryGain.connect(this.ctx.destination);

    src.start();

    this.rubSource = src;
    this.rubFilter = wetFilter;
    this.rubGain = wetGain;
    this.rubDryFilter = dryFilter;
    this.rubDryGain = dryGain;
  }

  // 筆が紙をこする音を速度とかすれ具合に応じて更新
  updateBrushRub(speedPxPerSec, pressure, dryness) {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    this._ensureRubNodes();
    if (!this.rubGain) return;

    const now = this.ctx.currentTime;
    const speedNorm = Math.min(1, speedPxPerSec / 750);
    const active = speedPxPerSec > 8 ? 1 : 0;

    // ごく控えめで心地よい音量
    const baseVol = active * (0.004 + speedNorm * 0.022) * (0.45 + 0.55 * pressure);
    const wetVol = Math.max(0.0001, baseVol * (1 - dryness * 0.35));
    const dryVol = Math.max(0.0001, baseVol * (0.18 + dryness * 1.15));

    const wetFreq = 650 + speedNorm * 700;
    const dryFreq = 2100 + speedNorm * 1400 + dryness * 600;

    this.rubFilter.frequency.setTargetAtTime(wetFreq, now, 0.04);
    this.rubDryFilter.frequency.setTargetAtTime(dryFreq, now, 0.04);
    this.rubGain.gain.setTargetAtTime(wetVol, now, 0.035);
    this.rubDryGain.gain.setTargetAtTime(dryVol, now, 0.035);
    this.rubActive = true;
  }

  stopBrushRub() {
    if (!this.ctx || !this.rubGain || !this.rubActive) return;
    const now = this.ctx.currentTime;
    this.rubGain.gain.setTargetAtTime(0.0001, now, 0.03);
    this.rubDryGain.gain.setTargetAtTime(0.0001, now, 0.03);
    this.rubActive = false;
  }

  // 硯の海に墨をつける「ちゃぷ」
  playDip() {
    if (this.muted || !this.unlock()) return;
    const now = this.ctx.currentTime;

    // 水面の柔らかい波紋音（低いピッチがすっと上がる）
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(210, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.085);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.14);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.085, now + 0.018);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.17);

    // 穂先が墨を含む微かなしぶき
    if (this.noiseBuffer) {
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1400, now);
      filter.Q.value = 2.2;
      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.0001, now);
      nGain.gain.linearRampToValueAtTime(0.03, now + 0.02);
      nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);

      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(this.ctx.destination);
      noise.start(now, Math.random() * 1.2, 0.13);
    }
  }

  // 硯の陸で墨をする「しゅっ、しゅっ」
  playGrind(speedNorm = 0.5) {
    if (this.muted || !this.unlock() || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    if (now - this.lastGrindTime < 0.095) return;
    this.lastGrindTime = now;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    // 石と墨のこすれ音
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1250 + speedNorm * 550, now);
    bp.frequency.linearRampToValueAtTime(980 + speedNorm * 350, now + 0.09);
    bp.Q.value = 2.4;

    const gain = this.ctx.createGain();
    const peak = 0.032 + speedNorm * 0.028;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.022);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);

    src.connect(bp);
    bp.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(now, Math.random() * 1.4, 0.13);
  }

  // 文鎮が置かれる「ことっ」
  playWeight() {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    // 真鍮の鈍い響き＋下敷きに落ちる音
    const freqs = [280, 740, 1480];
    const amps = [0.075, 0.028, 0.012];
    const decays = [0.09, 0.055, 0.035];

    freqs.forEach((f, idx) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = idx === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.exponentialRampToValueAtTime(f * 0.86, now + decays[idx]);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(amps[idx], now + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + decays[idx]);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + decays[idx] + 0.02);
    });
  }

  // はんこを押す「ぽん」
  playStamp() {
    if (this.muted || !this.unlock()) return;
    const now = this.ctx.currentTime;

    // 柔らかい太鼓のような押印音
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(165, now);
    osc.frequency.exponentialRampToValueAtTime(68, now + 0.12);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.24, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.17);

    // 紙を叩く乾いたアタック
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1100, now);
      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.0001, now);
      nGain.gain.linearRampToValueAtTime(0.08, now + 0.005);
      nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);

      src.connect(lp);
      lp.connect(nGain);
      nGain.connect(this.ctx.destination);
      src.start(now, Math.random() * 1.2, 0.06);
    }
  }

  // 半紙を取り替える「ぱさっ」
  playPaper() {
    if (this.muted || !this.unlock() || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    // 紙を払って新しく置く2段の衣擦れ音
    [0, 0.13].forEach((offset, idx) => {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(idx === 0 ? 1800 : 1350, now + offset);
      bp.frequency.exponentialRampToValueAtTime(750, now + offset + 0.16);
      bp.Q.value = 0.9;

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now + offset);
      gain.gain.linearRampToValueAtTime(idx === 0 ? 0.075 : 0.055, now + offset + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.19);

      src.connect(bp);
      bp.connect(gain);
      gain.connect(this.ctx.destination);
      src.start(now + offset, Math.random() * 1.0, 0.22);
    });
  }

  // 木札ボタンの小さな「かっ」
  playWoodClick() {
    if (this.muted || !this.unlock()) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(240, now + 0.035);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.045, now + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.04);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.05);
  }
}
