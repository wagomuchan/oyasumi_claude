// 避けろ - Web Audio 合成サウンド（音声ファイル不使用）
(function (global) {
  'use strict';

  let ctx = null;
  let masterGain = null;
  let muted = false;
  let noiseBuf = null;
  let brownBuf = null;
  let ambientNode = null;
  let ambientGain = null;

  function ensureContext() {
    if (!ctx) {
      const AC = global.AudioContext || global.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      masterGain = ctx.createGain();
      masterGain.gain.value = muted ? 0 : 0.85;
      masterGain.connect(ctx.destination);
      buildNoiseBuffers();
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(function () {});
    }
    return ctx;
  }

  function buildNoiseBuffers() {
    if (!ctx) return;
    const sr = ctx.sampleRate;
    // ホワイトノイズ（2秒）
    noiseBuf = ctx.createBuffer(1, sr * 2, sr);
    const w = noiseBuf.getChannelData(0);
    for (let i = 0; i < w.length; i++) {
      w[i] = Math.random() * 2 - 1;
    }
    // ブラウンノイズ（3秒・環境音と電車用）
    brownBuf = ctx.createBuffer(1, sr * 3, sr);
    const b = brownBuf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < b.length; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      b[i] = Math.max(-1, Math.min(1, last * 3.4));
    }
  }

  function createPanner(pan) {
    const p = Math.max(-0.95, Math.min(0.95, pan || 0));
    if (ctx.createStereoPanner) {
      const sp = ctx.createStereoPanner();
      sp.pan.value = p;
      return sp;
    }
    const g = ctx.createGain();
    return g;
  }

  // 環境音：かすかな駅の空気（ごく小さいブラウンノイズ）
  function startAmbient() {
    const ac = ensureContext();
    if (!ac || !brownBuf || ambientNode) return;
    const src = ac.createBufferSource();
    src.buffer = brownBuf;
    src.loop = true;

    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 155;

    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, ac.currentTime);
    g.gain.linearRampToValueAtTime(0.06, ac.currentTime + 0.8);

    src.connect(lp);
    lp.connect(g);
    g.connect(masterGain);
    src.start();
    ambientNode = src;
    ambientGain = g;
  }

  function stopAmbient() {
    if (!ambientNode || !ctx) return;
    try {
      const now = ctx.currentTime;
      ambientGain.gain.cancelScheduledValues(now);
      ambientGain.gain.linearRampToValueAtTime(0.0001, now + 0.3);
      ambientNode.stop(now + 0.35);
    } catch (e) {}
    ambientNode = null;
    ambientGain = null;
  }

  // 「ん〜〜〜」: 低めハミング（のこぎり波＋ローパス＋1帯域フォルマント＋ビブラート、音程上昇）
  function playHum(duration, intensity) {
    const ac = ensureContext();
    if (!ac || muted) return { stop: function () {} };

    const dur = Math.max(0.25, duration || 0.8);
    const lv = intensity || 0; // 0..4（4は最終形態の「ん゛〜〜！」）
    const now = ac.currentTime;

    const osc = ac.createOscillator();
    osc.type = 'sawtooth';
    const baseF = 112 + lv * 12;
    osc.frequency.setValueAtTime(baseF, now);
    osc.frequency.exponentialRampToValueAtTime(baseF * (lv >= 4 ? 1.52 : 1.24), now + dur);

    // ビブラート LFO
    const lfo = ac.createOscillator();
    const lfoG = ac.createGain();
    lfo.frequency.value = 5.4 + lv * 0.9;
    lfoG.gain.value = 3.2 + lv * 1.6;
    lfo.connect(lfoG);
    lfoG.connect(osc.frequency);

    // ローパスで丸める
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(lv >= 4 ? 620 : 420, now);

    // 口をすぼめたこもり（フォルマント1帯域）
    const formant = ac.createBiquadFilter();
    formant.type = 'bandpass';
    formant.frequency.setValueAtTime(340, now);
    formant.frequency.linearRampToValueAtTime(430 + lv * 35, now + dur);
    formant.Q.value = lv >= 4 ? 3.2 : 4.6;

    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(lv >= 4 ? 0.34 : 0.24, now + 0.08);
    g.gain.setValueAtTime(lv >= 4 ? 0.32 : 0.22, now + Math.max(0.1, dur - 0.08));
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur + 0.03);

    osc.connect(lp);
    lp.connect(formant);
    formant.connect(g);
    g.connect(masterGain);

    osc.start(now);
    lfo.start(now);
    osc.stop(now + dur + 0.06);
    lfo.stop(now + dur + 0.06);

    let stopped = false;
    return {
      stop: function () {
        if (stopped || !ctx) return;
        stopped = true;
        try {
          const t = ctx.currentTime;
          g.gain.cancelScheduledValues(t);
          g.gain.setValueAtTime(Math.max(0.001, g.gain.value), t);
          g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
          osc.stop(t + 0.06);
          lfo.stop(t + 0.06);
        } catch (e) {}
      }
    };
  }

  // 「ぺろっ」: しめり気多め用の舌なめ音
  function playLick() {
    const ac = ensureContext();
    if (!ac || muted || !noiseBuf) return;
    const now = ac.currentTime;
    const src = ac.createBufferSource();
    src.buffer = noiseBuf;
    const bp = ac.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 5.0;
    bp.frequency.setValueAtTime(550, now);
    bp.frequency.exponentialRampToValueAtTime(1450, now + 0.09);
    bp.frequency.exponentialRampToValueAtTime(700, now + 0.16);

    const g = ac.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.16, now + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.17);

    src.connect(bp);
    bp.connect(g);
    g.connect(masterGain);
    src.start(now);
    src.stop(now + 0.19);
  }

  // 「まっ♡」: 短い破裂（ノイズ＋ローパス 0.04秒）＋唇が離れる「ぽっ」（サイン波ピッチ急降下）
  function playKissThrow(pitchMul) {
    const ac = ensureContext();
    if (!ac || muted || !noiseBuf) return;
    const now = ac.currentTime;
    const mul = pitchMul || 1.0;

    // 1. 破裂ノイズ（0.04秒）
    const nSrc = ac.createBufferSource();
    nSrc.buffer = noiseBuf;
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 950;
    const ng = ac.createGain();
    ng.gain.setValueAtTime(0.001, now);
    ng.gain.linearRampToValueAtTime(0.28, now + 0.006);
    ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.042);
    nSrc.connect(lp);
    lp.connect(ng);
    ng.connect(masterGain);
    nSrc.start(now);
    nSrc.stop(now + 0.05);

    // 2. 唇が離れる「ぽっ」（サイン波ピッチ急降下）
    const osc = ac.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(540 * mul, now + 0.012);
    osc.frequency.exponentialRampToValueAtTime(145 * mul, now + 0.095);

    const og = ac.createGain();
    og.gain.setValueAtTime(0.0001, now + 0.01);
    og.gain.linearRampToValueAtTime(0.32, now + 0.02);
    og.gain.exponentialRampToValueAtTime(0.0001, now + 0.105);

    osc.connect(og);
    og.connect(masterGain);
    osc.start(now + 0.01);
    osc.stop(now + 0.12);
  }

  // 「ちゅっ」（命中）: 高めクリック＋吸い込みノイズ（バンドパス上昇スイープ 0.08秒）
  function playHit(pan) {
    const ac = ensureContext();
    if (!ac || muted || !noiseBuf) return;
    const now = ac.currentTime;
    const panner = createPanner(pan || 0);
    panner.connect(masterGain);

    // 1. 高めクリック（コミカルな口唇吸着音）
    const click = ac.createOscillator();
    click.type = 'triangle';
    click.frequency.setValueAtTime(1650, now);
    click.frequency.exponentialRampToValueAtTime(420, now + 0.028);
    const cg = ac.createGain();
    cg.gain.setValueAtTime(0.34, now);
    cg.gain.exponentialRampToValueAtTime(0.0001, now + 0.032);
    click.connect(cg);
    cg.connect(panner);
    click.start(now);
    click.stop(now + 0.038);

    // 2. 吸い込みノイズ（バンドパス 650→3400Hz 上昇 0.08秒）
    const src = ac.createBufferSource();
    src.buffer = noiseBuf;
    const bp = ac.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 4.2;
    bp.frequency.setValueAtTime(650, now + 0.01);
    bp.frequency.exponentialRampToValueAtTime(3400, now + 0.09);

    const ng = ac.createGain();
    ng.gain.setValueAtTime(0.001, now + 0.008);
    ng.gain.linearRampToValueAtTime(0.32, now + 0.035);
    ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.105);

    src.connect(bp);
    bp.connect(ng);
    ng.connect(panner);
    src.start(now + 0.008);
    src.stop(now + 0.12);

    // 3. ちょっぴり間抜けな締め「ぴゅっ」
    const pop = ac.createOscillator();
    pop.type = 'sine';
    pop.frequency.setValueAtTime(320, now + 0.055);
    pop.frequency.exponentialRampToValueAtTime(760, now + 0.11);
    const pg = ac.createGain();
    pg.gain.setValueAtTime(0.001, now + 0.055);
    pg.gain.linearRampToValueAtTime(0.18, now + 0.07);
    pg.gain.exponentialRampToValueAtTime(0.0001, now + 0.125);
    pop.connect(pg);
    pg.connect(panner);
    pop.start(now + 0.055);
    pop.stop(now + 0.14);
  }

  // 「ひゅっ」（かすめた）: ノイズ＋バンドパス急スイープ・左右定位
  function playWhoosh(pan) {
    const ac = ensureContext();
    if (!ac || muted || !noiseBuf) return;
    const now = ac.currentTime;
    const panner = createPanner(pan);
    panner.connect(masterGain);

    const src = ac.createBufferSource();
    src.buffer = noiseBuf;
    const bp = ac.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 3.2;
    bp.frequency.setValueAtTime(420, now);
    bp.frequency.exponentialRampToValueAtTime(2350, now + 0.06);
    bp.frequency.exponentialRampToValueAtTime(340, now + 0.18);

    const g = ac.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.3, now + 0.045);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.19);

    src.connect(bp);
    bp.connect(g);
    g.connect(panner);
    src.start(now);
    src.stop(now + 0.21);
  }

  // 到着チャイム：オリジナルの短い4音（既存駅メロディを真似ない）
  function playChime() {
    const ac = ensureContext();
    if (!ac || muted) return;
    const now = ac.currentTime;
    // オリジナル4音：D5 - A4 - B4 - F#5
    const notes = [587.33, 440.0, 493.88, 739.99];
    const step = 0.22;
    for (let i = 0; i < notes.length; i++) {
      const t = now + i * step;
      const osc1 = ac.createOscillator();
      const osc2 = ac.createOscillator();
      osc1.type = 'sine';
      osc2.type = 'triangle';
      osc1.frequency.value = notes[i];
      osc2.frequency.value = notes[i] * 2;

      const g = ac.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.18, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + (i === 3 ? 0.85 : 0.42));

      const g2 = ac.createGain();
      g2.gain.value = 0.06;

      osc1.connect(g);
      osc2.connect(g2);
      g2.connect(g);
      g.connect(masterGain);

      osc1.start(t);
      osc2.start(t);
      osc1.stop(t + 0.9);
      osc2.stop(t + 0.9);
    }
  }

  // 電車：低いゴーという走行音＋レールのガタンゴトン
  function playTrainPass(duration) {
    const ac = ensureContext();
    if (!ac || muted || !brownBuf) return;
    const dur = duration || 3.0;
    const now = ac.currentTime;

    // 1. 低いゴー走行音
    const src = ac.createBufferSource();
    src.buffer = brownBuf;
    src.loop = true;

    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(95, now);
    lp.frequency.linearRampToValueAtTime(240, now + dur * 0.45);
    lp.frequency.linearRampToValueAtTime(90, now + dur);

    const g = ac.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.45, now + dur * 0.25);
    g.gain.setValueAtTime(0.42, now + dur * 0.72);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    src.connect(lp);
    lp.connect(g);
    g.connect(masterGain);
    src.start(now);
    src.stop(now + dur + 0.05);

    // 2. ガタンゴトン（2拍ペア×複数車両）
    const beats = Math.floor(dur / 0.56);
    for (let i = 0; i < beats; i++) {
      const base = now + 0.22 + i * 0.56;
      const env = Math.sin(((i + 0.5) / Math.max(1, beats)) * Math.PI);
      scheduleRailClack(ac, base, 0.26 * env, 96);
      scheduleRailClack(ac, base + 0.13, 0.21 * env, 82);
    }
  }

  function scheduleRailClack(ac, t, vol, freq) {
    const osc = ac.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(38, t + 0.09);

    const g = ac.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(Math.max(0.02, vol), t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);

    osc.connect(g);
    g.connect(masterGain);
    osc.start(t);
    osc.stop(t + 0.12);
  }

  // 「……トゥンク」用のかすかな鼓動
  function playTunku() {
    const ac = ensureContext();
    if (!ac || muted) return;
    const now = ac.currentTime;
    const beats = [
      { t: 0, f0: 92, f1: 42, vol: 0.34 },
      { t: 0.21, f0: 118, f1: 48, vol: 0.25 }
    ];
    for (let i = 0; i < beats.length; i++) {
      const b = beats[i];
      const osc = ac.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(b.f0, now + b.t);
      osc.frequency.exponentialRampToValueAtTime(b.f1, now + b.t + 0.16);
      const g = ac.createGain();
      g.gain.setValueAtTime(0.001, now + b.t);
      g.gain.linearRampToValueAtTime(b.vol, now + b.t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, now + b.t + 0.2);
      osc.connect(g);
      g.connect(masterGain);
      osc.start(now + b.t);
      osc.stop(now + b.t + 0.22);
    }
  }

  // 切符ボタン / 判子クリック音
  function playStamp() {
    const ac = ensureContext();
    if (!ac || muted) return;
    const now = ac.currentTime;
    const osc = ac.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(180, now);
    osc.frequency.exponentialRampToValueAtTime(58, now + 0.07);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);
    osc.connect(g);
    g.connect(masterGain);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  // 当てろ用：長押し連動ハミング（離すまで伸び、音程がじわじわ上がる）
  function startChargeHum() {
    const ac = ensureContext();
    if (!ac || muted) return { stop: function () {} };
    const now = ac.currentTime;
    const maxDur = 12.0;

    const osc = ac.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(108, now);
    osc.frequency.exponentialRampToValueAtTime(148, now + 2.2);
    osc.frequency.exponentialRampToValueAtTime(185, now + maxDur);

    const lfo = ac.createOscillator();
    const lfoG = ac.createGain();
    lfo.frequency.value = 5.6;
    lfoG.gain.value = 3.5;
    lfo.connect(lfoG);
    lfoG.connect(osc.frequency);

    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(480, now);

    const formant = ac.createBiquadFilter();
    formant.type = 'bandpass';
    formant.frequency.setValueAtTime(340, now);
    formant.frequency.linearRampToValueAtTime(470, now + 2.5);
    formant.Q.value = 4.0;

    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.28, now + 0.09);
    g.gain.setValueAtTime(0.26, now + maxDur - 0.1);
    g.gain.exponentialRampToValueAtTime(0.0001, now + maxDur);

    osc.connect(lp);
    lp.connect(formant);
    formant.connect(g);
    g.connect(masterGain);

    osc.start(now);
    lfo.start(now);
    osc.stop(now + maxDur + 0.05);
    lfo.stop(now + maxDur + 0.05);

    let stopped = false;
    return {
      stop: function () {
        if (stopped || !ctx) return;
        stopped = true;
        try {
          const t = ctx.currentTime;
          g.gain.cancelScheduledValues(t);
          g.gain.setValueAtTime(Math.max(0.001, g.gain.value), t);
          g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
          osc.stop(t + 0.06);
          lfo.stop(t + 0.06);
        } catch (e) {}
      }
    };
  }

  // 当てろ用：「まっ♡」（投げた側なので近く大きく）
  function playCloseKissThrow(pitchMul) {
    const ac = ensureContext();
    if (!ac || muted || !noiseBuf) return;
    const now = ac.currentTime;
    const mul = pitchMul || 1.0;

    const nSrc = ac.createBufferSource();
    nSrc.buffer = noiseBuf;
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1450;
    const ng = ac.createGain();
    ng.gain.setValueAtTime(0.001, now);
    ng.gain.linearRampToValueAtTime(0.42, now + 0.006);
    ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.048);
    nSrc.connect(lp);
    lp.connect(ng);
    ng.connect(masterGain);
    nSrc.start(now);
    nSrc.stop(now + 0.055);

    const osc = ac.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(590 * mul, now + 0.01);
    osc.frequency.exponentialRampToValueAtTime(150 * mul, now + 0.105);

    const og = ac.createGain();
    og.gain.setValueAtTime(0.0001, now + 0.008);
    og.gain.linearRampToValueAtTime(0.46, now + 0.018);
    og.gain.exponentialRampToValueAtTime(0.0001, now + 0.115);

    osc.connect(og);
    og.connect(masterGain);
    osc.start(now + 0.008);
    osc.stop(now + 0.13);
  }

  // 当てろ用：「ちゅっ」（向かいのホームなので遠く小さめ・ローパスで距離感）
  function playFarHit(pan) {
    const ac = ensureContext();
    if (!ac || muted || !noiseBuf) return;
    const now = ac.currentTime;
    const panner = createPanner(pan || 0);
    const distLp = ac.createBiquadFilter();
    distLp.type = 'lowpass';
    distLp.frequency.value = 1250;
    const distGain = ac.createGain();
    distGain.gain.value = 0.54;

    distLp.connect(distGain);
    distGain.connect(panner);
    panner.connect(masterGain);

    const click = ac.createOscillator();
    click.type = 'triangle';
    click.frequency.setValueAtTime(1450, now);
    click.frequency.exponentialRampToValueAtTime(380, now + 0.03);
    const cg = ac.createGain();
    cg.gain.setValueAtTime(0.32, now);
    cg.gain.exponentialRampToValueAtTime(0.0001, now + 0.035);
    click.connect(cg);
    cg.connect(distLp);
    click.start(now);
    click.stop(now + 0.042);

    const src = ac.createBufferSource();
    src.buffer = noiseBuf;
    const bp = ac.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 3.8;
    bp.frequency.setValueAtTime(580, now + 0.01);
    bp.frequency.exponentialRampToValueAtTime(2200, now + 0.09);
    const ng = ac.createGain();
    ng.gain.setValueAtTime(0.001, now + 0.008);
    ng.gain.linearRampToValueAtTime(0.28, now + 0.035);
    ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
    src.connect(bp);
    bp.connect(ng);
    ng.connect(distLp);
    src.start(now + 0.008);
    src.stop(now + 0.125);

    const pop = ac.createOscillator();
    pop.type = 'sine';
    pop.frequency.setValueAtTime(310, now + 0.055);
    pop.frequency.exponentialRampToValueAtTime(680, now + 0.115);
    const pg = ac.createGain();
    pg.gain.setValueAtTime(0.001, now + 0.055);
    pg.gain.linearRampToValueAtTime(0.16, now + 0.072);
    pg.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
    pop.connect(pg);
    pg.connect(distLp);
    pop.start(now + 0.055);
    pop.stop(now + 0.145);
  }

  // 当てろ用：外れて壁・柱に貼りつく「ぺたっ」（低い短いポップ）
  function playWallStick(pan) {
    const ac = ensureContext();
    if (!ac || muted || !noiseBuf) return;
    const now = ac.currentTime;
    const panner = createPanner(pan || 0);
    panner.connect(masterGain);

    const osc = ac.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(230, now);
    osc.frequency.exponentialRampToValueAtTime(78, now + 0.065);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.24, now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);
    osc.connect(g);
    g.connect(panner);
    osc.start(now);
    osc.stop(now + 0.085);

    // わずかな湿った吸着ノイズ
    const src = ac.createBufferSource();
    src.buffer = noiseBuf;
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 640;
    const ng = ac.createGain();
    ng.gain.setValueAtTime(0.001, now);
    ng.gain.linearRampToValueAtTime(0.14, now + 0.006);
    ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);
    src.connect(lp);
    lp.connect(ng);
    ng.connect(panner);
    src.start(now);
    src.stop(now + 0.052);
  }

  // 当てろ用：新聞が破れる「ビリッ」（ノイズの短い2連）
  function playPaperRip(pan) {
    const ac = ensureContext();
    if (!ac || muted || !noiseBuf) return;
    const now = ac.currentTime;
    const panner = createPanner(pan || 0);
    panner.connect(masterGain);

    const bursts = [
      { t: 0, dur: 0.065, f0: 1400, f1: 3100, vol: 0.24 },
      { t: 0.075, dur: 0.095, f0: 1100, f1: 2800, vol: 0.28 }
    ];
    for (let i = 0; i < bursts.length; i++) {
      const b = bursts[i];
      const src = ac.createBufferSource();
      src.buffer = noiseBuf;
      const bp = ac.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 1.6;
      bp.frequency.setValueAtTime(b.f0, now + b.t);
      bp.frequency.exponentialRampToValueAtTime(b.f1, now + b.t + b.dur);

      const g = ac.createGain();
      g.gain.setValueAtTime(0.001, now + b.t);
      g.gain.linearRampToValueAtTime(b.vol, now + b.t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, now + b.t + b.dur);

      src.connect(bp);
      bp.connect(g);
      g.connect(panner);
      src.start(now + b.t);
      src.stop(now + b.t + b.dur + 0.015);
    }
  }

  function setMuted(m) {
    muted = !!m;
    if (masterGain && ctx) {
      masterGain.gain.setTargetAtTime(muted ? 0 : 0.85, ctx.currentTime, 0.02);
    }
  }

  function toggleMute() {
    setMuted(!muted);
    return muted;
  }

  function isMuted() {
    return muted;
  }

  global.YSound = {
    unlock: ensureContext,
    startAmbient: startAmbient,
    stopAmbient: stopAmbient,
    playHum: playHum,
    startChargeHum: startChargeHum,
    playLick: playLick,
    playKissThrow: playKissThrow,
    playCloseKissThrow: playCloseKissThrow,
    playHit: playHit,
    playFarHit: playFarHit,
    playWallStick: playWallStick,
    playPaperRip: playPaperRip,
    playWhoosh: playWhoosh,
    playChime: playChime,
    playTrainPass: playTrainPass,
    playTunku: playTunku,
    playStamp: playStamp,
    setMuted: setMuted,
    toggleMute: toggleMute,
    isMuted: isMuted
  };
})(window);
