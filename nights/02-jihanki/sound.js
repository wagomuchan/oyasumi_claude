// 自販機サウンドエンジン（WebAudio API のみ・音声ファイルなし）
// グローバルに window.Sound を公開する
(function () {
  "use strict";

  const MUTE_KEY = "jihanki.muted";
  const MASTER_GAIN = 0.62;

  let ctx = null;
  let busInput = null;
  let masterGain = null;
  let whiteNoiseBuf = null;
  let pinkNoiseBuf = null;

  let muted = false;
  try {
    const saved = localStorage.getItem(MUTE_KEY);
    muted = saved === "1" || saved === "true";
  } catch (_) {
    muted = false;
  }

  // コンプレッサーうなり（hum）の状態
  let humWanted = false;
  let humState = null; // { nodes, humGain, baseOsc1, baseOsc2, timer, paused }

  // ユーティリティ
  function rand(min, max) {
    return min + Math.random() * (max - min);
  }

  function clamp(v, min, max) {
    return Math.min(max, Math.max(min, v));
  }

  function createNoiseBuffers(audioCtx) {
    const sr = audioCtx.sampleRate;
    const len = sr * 2; // 2秒ぶんを使い回す

    // ホワイトノイズ
    const white = audioCtx.createBuffer(1, len, sr);
    const wd = white.getChannelData(0);
    for (let i = 0; i < len; i++) {
      wd[i] = Math.random() * 2 - 1;
    }

    // ピンク寄りノイズ（Paul Kellet 近似）
    const pink = audioCtx.createBuffer(1, len, sr);
    const pd = pink.getChannelData(0);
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

    whiteNoiseBuf = white;
    pinkNoiseBuf = pink;
  }

  function canPlay() {
    if (muted || !ctx || !busInput) return false;
    if (ctx.state === "suspended") {
      try {
        ctx.resume().catch(() => {});
      } catch (_) {}
    }
    return true;
  }

  function updateMasterGain() {
    if (!ctx || !masterGain) return;
    const now = ctx.currentTime;
    try {
      masterGain.gain.cancelScheduledValues(now);
      masterGain.gain.setValueAtTime(masterGain.gain.value, now);
      masterGain.gain.linearRampToValueAtTime(muted ? 0 : MASTER_GAIN, now + 0.04);
    } catch (_) {}
  }

  // ノイズバースト生成ヘルパー
  function playNoise(opts) {
    if (!ctx || !busInput || !whiteNoiseBuf) return;
    const startTime = opts.time != null ? opts.time : ctx.currentTime;
    const duration = Math.max(0.005, opts.duration || 0.05);
    const vol = opts.vol != null ? opts.vol : 0.1;
    const attack = opts.attack != null ? opts.attack : 0.002;
    const buf = opts.pink && pinkNoiseBuf ? pinkNoiseBuf : whiteNoiseBuf;

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    let head = src;
    if (opts.filterType) {
      const flt = ctx.createBiquadFilter();
      flt.type = opts.filterType;
      flt.frequency.setValueAtTime(opts.freq || 1000, startTime);
      if (opts.freqEnd && opts.freqEnd > 10) {
        flt.frequency.exponentialRampToValueAtTime(opts.freqEnd, startTime + duration);
      }
      if (opts.q != null) flt.Q.setValueAtTime(opts.q, startTime);
      head.connect(flt);
      head = flt;
    }

    const attackEnd = startTime + Math.min(attack, duration * 0.4);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(Math.max(0.0001, vol), attackEnd);
    if (opts.hold && opts.hold > 0) {
      const holdEnd = Math.max(attackEnd, startTime + Math.min(opts.hold, duration * 0.8));
      gain.gain.setValueAtTime(Math.max(0.0001, vol), holdEnd);
    }
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    head.connect(gain);
    gain.connect(opts.dest || busInput);

    const offset = Math.random() * Math.max(0.01, buf.duration - 0.1);
    src.start(startTime, offset);
    src.stop(startTime + duration + 0.02);
  }

  // 単音オシレーター生成ヘルパー
  function playTone(opts) {
    if (!ctx || !busInput) return;
    const startTime = opts.time != null ? opts.time : ctx.currentTime;
    const duration = Math.max(0.008, opts.duration || 0.1);
    const vol = opts.vol != null ? opts.vol : 0.1;
    const attack = opts.attack != null ? opts.attack : 0.003;

    const osc = ctx.createOscillator();
    osc.type = opts.type || "sine";
    osc.frequency.setValueAtTime(Math.max(20, opts.freq || 440), startTime);
    if (opts.freqEnd && opts.freqEnd > 10) {
      osc.frequency.exponentialRampToValueAtTime(opts.freqEnd, startTime + duration);
    }

    let head = osc;
    if (opts.lowpass) {
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(opts.lowpass, startTime);
      if (opts.q != null) lp.Q.setValueAtTime(opts.q, startTime);
      head.connect(lp);
      head = lp;
    } else if (opts.bandpass) {
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.setValueAtTime(opts.bandpass, startTime);
      bp.Q.setValueAtTime(opts.q != null ? opts.q : 1.5, startTime);
      head.connect(bp);
      head = bp;
    }

    const attackEnd = startTime + Math.min(attack, duration * 0.4);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(Math.max(0.0001, vol), attackEnd);
    if (opts.sustain) {
      const rel = Math.min(opts.release || 0.015, duration * 0.5);
      const holdEnd = Math.max(attackEnd, startTime + duration - rel);
      gain.gain.setValueAtTime(Math.max(0.0001, vol), holdEnd);
      gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
    } else {
      gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
    }

    head.connect(gain);
    gain.connect(opts.dest || busInput);

    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  // 金属の非整数倍音リング（硬貨共通部品）
  function playCoinRing(time, baseFreq, decay, vol) {
    // 円盤の振動モードに近い非整数倍音列
    const ratios = [1.0, 1.48, 2.13, 2.79, 3.44];
    const amps = [1.0, 0.72, 0.52, 0.3, 0.16];
    const decays = [1.0, 0.84, 0.66, 0.48, 0.34];

    for (let i = 0; i < ratios.length; i++) {
      const f = baseFreq * ratios[i] * rand(0.992, 1.008);
      if (f > 9500) continue; // 耳に刺さる超高域を抑制
      playTone({
        time,
        type: "sine",
        freq: f,
        duration: decay * decays[i],
        attack: 0.0015,
        vol: vol * amps[i]
      });
    }
  }

  // コンプレッサー用サーモスタットリレーの「カチッ」
  function playRelayClick(time) {
    playNoise({
      time,
      filterType: "bandpass",
      freq: 2600,
      q: 3.2,
      duration: 0.016,
      attack: 0.001,
      vol: 0.09
    });
    playNoise({
      time: time + 0.004,
      filterType: "bandpass",
      freq: 4800,
      q: 2.5,
      duration: 0.012,
      attack: 0.001,
      vol: 0.055
    });
    playTone({
      time,
      type: "triangle",
      freq: 420,
      freqEnd: 210,
      duration: 0.018,
      attack: 0.001,
      vol: 0.045
    });
  }

  // コンプレッサーの低いうなり開始
  function startHumNodes() {
    if (!ctx || !busInput || humState) return;

    const now = ctx.currentTime;
    const baseFreq = 55.5; // 東日本の50Hzと西日本の60Hzの間・実機のモーター唸り

    const humGain = ctx.createGain();
    humGain.gain.setValueAtTime(0.0001, now);
    humGain.gain.linearRampToValueAtTime(0.036, now + 0.65);

    // LFO による音量揺らぎは humGain の手前に置き、停止中（humGain=0）に音漏れしないようにする
    const lfoModGain = ctx.createGain();
    lfoModGain.gain.setValueAtTime(1.0, now);

    // 筐体こもり感を出すローパス
    const cabinetLp = ctx.createBiquadFilter();
    cabinetLp.type = "lowpass";
    cabinetLp.frequency.setValueAtTime(165, now);
    cabinetLp.Q.setValueAtTime(1.1, now);

    // わずかにうねる2基の低周波（モーター基音＋倍音）
    const baseOsc1 = ctx.createOscillator();
    baseOsc1.type = "sawtooth";
    baseOsc1.frequency.setValueAtTime(baseFreq, now);
    const osc1Gain = ctx.createGain();
    osc1Gain.gain.setValueAtTime(0.55, now);

    const baseOsc2 = ctx.createOscillator();
    baseOsc2.type = "triangle";
    baseOsc2.frequency.setValueAtTime(baseFreq * 2.004, now); // わずかなデチューンで自然な揺らぎ
    const osc2Gain = ctx.createGain();
    osc2Gain.gain.setValueAtTime(0.32, now);

    // ゆっくり揺らぐLFO（周波数と音量をごく小さく変調）
    const lfo = ctx.createOscillator();
    lfo.type = "sine";
    lfo.frequency.setValueAtTime(0.19, now);

    const lfoFreqGain = ctx.createGain();
    lfoFreqGain.gain.setValueAtTime(0.35, now);
    lfo.connect(lfoFreqGain);
    lfoFreqGain.connect(baseOsc1.frequency);

    const lfoAmpGain = ctx.createGain();
    lfoAmpGain.gain.setValueAtTime(0.14, now);
    lfo.connect(lfoAmpGain);
    lfoAmpGain.connect(lfoModGain.gain);

    // 冷却ファンと蛍光灯安定器のごく小さな雑音
    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = pinkNoiseBuf || whiteNoiseBuf;
    noiseSrc.loop = true;

    const noiseBp = ctx.createBiquadFilter();
    noiseBp.type = "bandpass";
    noiseBp.frequency.setValueAtTime(240, now);
    noiseBp.Q.setValueAtTime(0.9, now);

    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.28, now);

    // 配線
    baseOsc1.connect(osc1Gain);
    osc1Gain.connect(cabinetLp);
    baseOsc2.connect(osc2Gain);
    osc2Gain.connect(cabinetLp);
    cabinetLp.connect(lfoModGain);

    noiseSrc.connect(noiseBp);
    noiseBp.connect(noiseGain);
    noiseGain.connect(lfoModGain);

    lfoModGain.connect(humGain);
    humGain.connect(busInput);

    baseOsc1.start(now);
    baseOsc2.start(now);
    lfo.start(now);
    noiseSrc.start(now);

    const state = {
      nodes: [baseOsc1, baseOsc2, lfo, noiseSrc],
      disconnectables: [humGain, lfoModGain, cabinetLp, osc1Gain, osc2Gain, lfoFreqGain, lfoAmpGain, noiseBp, noiseGain],
      humGain,
      baseOsc1,
      baseOsc2,
      baseFreq,
      timer: null,
      paused: false
    };
    humState = state;

    scheduleHumCycle(state);
  }

  function scheduleHumCycle(state) {
    if (humState !== state || !humWanted) return;
    // 22〜46秒ごとにコンプレッサーが「カチッ」と止まり、数秒後に再開する
    const waitMs = Math.round(rand(22000, 46000));
    state.timer = setTimeout(() => {
      if (humState !== state || !humWanted || !ctx) return;

      if (muted || ctx.state !== "running") {
        // ミュート中やタブ非表示時はスキップして次を予約
        scheduleHumCycle(state);
        return;
      }

      const now = ctx.currentTime;
      state.paused = true;

      // 停止時のリレー音「カチッ」＋回転が落ちて止まる
      playRelayClick(now);
      try {
        state.baseOsc1.frequency.cancelScheduledValues(now);
        state.baseOsc1.frequency.setValueAtTime(state.baseFreq, now);
        state.baseOsc1.frequency.exponentialRampToValueAtTime(34, now + 0.42);

        state.baseOsc2.frequency.cancelScheduledValues(now);
        state.baseOsc2.frequency.setValueAtTime(state.baseFreq * 2.004, now);
        state.baseOsc2.frequency.exponentialRampToValueAtTime(68, now + 0.42);

        state.humGain.gain.cancelScheduledValues(now);
        state.humGain.gain.setValueAtTime(Math.max(0.0001, state.humGain.gain.value), now);
        state.humGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);
      } catch (_) {}

      // 3.5〜7.5秒後に再起動
      const pauseMs = Math.round(rand(3500, 7500));
      state.timer = setTimeout(() => {
        if (humState !== state || !humWanted || !ctx) return;
        state.paused = false;

        const t = ctx.currentTime;
        if (!muted && ctx.state === "running") {
          playRelayClick(t);
          // 起動時の小さな振動「ブッ…」
          playTone({
            time: t + 0.02,
            type: "sine",
            freq: 46,
            freqEnd: 58,
            duration: 0.22,
            attack: 0.02,
            vol: 0.045
          });
        }

        try {
          state.baseOsc1.frequency.cancelScheduledValues(t);
          state.baseOsc1.frequency.setValueAtTime(41, t + 0.02);
          state.baseOsc1.frequency.exponentialRampToValueAtTime(state.baseFreq, t + 0.48);

          state.baseOsc2.frequency.cancelScheduledValues(t);
          state.baseOsc2.frequency.setValueAtTime(82, t + 0.02);
          state.baseOsc2.frequency.exponentialRampToValueAtTime(state.baseFreq * 2.004, t + 0.48);

          state.humGain.gain.cancelScheduledValues(t);
          state.humGain.gain.setValueAtTime(0.0001, t + 0.02);
          state.humGain.gain.linearRampToValueAtTime(0.048, t + 0.22);
          state.humGain.gain.linearRampToValueAtTime(0.036, t + 0.75);
        } catch (_) {}

        scheduleHumCycle(state);
      }, pauseMs);
    }, waitMs);
  }

  function stopHumNodes() {
    if (!humState) return;
    const state = humState;
    humState = null;

    if (state.timer != null) {
      clearTimeout(state.timer);
      state.timer = null;
    }

    if (ctx) {
      const now = ctx.currentTime;
      try {
        state.humGain.gain.cancelScheduledValues(now);
        state.humGain.gain.setValueAtTime(Math.max(0.0001, state.humGain.gain.value), now);
        state.humGain.gain.linearRampToValueAtTime(0.0001, now + 0.25);
      } catch (_) {}

      setTimeout(() => {
        for (let i = 0; i < state.nodes.length; i++) {
          try { state.nodes[i].stop(); } catch (_) {}
          try { state.nodes[i].disconnect(); } catch (_) {}
        }
        for (let i = 0; i < state.disconnectables.length; i++) {
          try { state.disconnectables[i].disconnect(); } catch (_) {}
        }
      }, 300);
    }
  }

  // 日本語音声の取得（使えれば）
  function pickJaVoice() {
    try {
      const voices = window.speechSynthesis.getVoices();
      if (!voices || !voices.length) return null;
      return (
        voices.find((v) => v.lang && v.lang.toLowerCase() === "ja-jp") ||
        voices.find((v) => v.lang && v.lang.toLowerCase().startsWith("ja")) ||
        null
      );
    } catch (_) {
      return null;
    }
  }

  const Sound = {
    // 最初のユーザー操作で呼ばれる。AudioContext を作って resume
    init() {
      const AudioCtx =
        typeof window !== "undefined" &&
        (window.AudioContext || window.webkitAudioContext);
      if (!AudioCtx) return false;

      if (!ctx) {
        try {
          ctx = new AudioCtx();
          createNoiseBuffers(ctx);

          // 音圧・耳当たりを安全に整えるマスターチェーン:
          // [各音] -> busInput -> toneGuard(LP 10.5kHz) -> compressor -> masterGain -> destination
          busInput = ctx.createGain();
          busInput.gain.setValueAtTime(0.88, ctx.currentTime);

          const toneGuard = ctx.createBiquadFilter();
          toneGuard.type = "lowpass";
          toneGuard.frequency.setValueAtTime(10500, ctx.currentTime);
          toneGuard.Q.setValueAtTime(0.7, ctx.currentTime);

          const compressor = ctx.createDynamicsCompressor();
          compressor.threshold.setValueAtTime(-14, ctx.currentTime);
          compressor.knee.setValueAtTime(12, ctx.currentTime);
          compressor.ratio.setValueAtTime(10, ctx.currentTime);
          compressor.attack.setValueAtTime(0.003, ctx.currentTime);
          compressor.release.setValueAtTime(0.15, ctx.currentTime);

          masterGain = ctx.createGain();
          masterGain.gain.setValueAtTime(muted ? 0 : MASTER_GAIN, ctx.currentTime);

          busInput.connect(toneGuard);
          toneGuard.connect(compressor);
          compressor.connect(masterGain);
          masterGain.connect(ctx.destination);
        } catch (_) {
          ctx = null;
          busInput = null;
          masterGain = null;
          return false;
        }
      }

      if (ctx.state === "suspended") {
        try {
          ctx.resume().catch(() => {});
        } catch (_) {}
      }

      if (humWanted && !humState) {
        startHumNodes();
      }

      return true;
    },

    setMuted(bool) {
      muted = Boolean(bool);
      try {
        localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
      } catch (_) {}

      updateMasterGain();

      if (muted) {
        try {
          if (typeof window !== "undefined" && window.speechSynthesis) {
            window.speechSynthesis.cancel();
          }
        } catch (_) {}
      } else if (humWanted && ctx && !humState) {
        startHumNodes();
      }

      return muted;
    },

    isMuted() {
      return muted;
    },

    // コンプレッサーの低いうなり（オン/オフ）
    hum(on) {
      humWanted = Boolean(on);
      if (humWanted) {
        if (ctx && !humState) {
          startHumNodes();
        }
      } else {
        stopHumNodes();
      }
    },

    // 硬貨投入：「チャリン」＋内部を転がる「カラカラ」（500円は低め重め、10円は軽め）
    coin(value) {
      if (!canPlay()) return;
      const now = ctx.currentTime;

      const v = Number(value) || 100;
      let pitchScale = 1.0;
      let weight = 1.0;
      let rollSlow = 1.0;

      if (v >= 500) {
        pitchScale = 0.74;
        weight = 1.32;
        rollSlow = 1.18;
      } else if (v >= 100) {
        pitchScale = 1.0;
        weight = 1.0;
        rollSlow = 1.0;
      } else if (v >= 50) {
        pitchScale = 1.12;
        weight = 0.88;
        rollSlow = 0.94;
      } else {
        // 10円など軽めの硬貨
        pitchScale = 1.24;
        weight = 0.76;
        rollSlow = 0.88;
      }

      const jitter = rand(0.97, 1.03);
      const baseFreq = 2150 * pitchScale * jitter;

      // 1) スロット入口に当たる金属の擦れ・当たり音
      playNoise({
        time: now,
        filterType: "bandpass",
        freq: 3200 * pitchScale,
        q: 2.2,
        duration: 0.018,
        attack: 0.001,
        vol: 0.065 * weight
      });

      // 500円などの重い硬貨は投入口の低いコツンを足す
      if (weight > 1.05) {
        playTone({
          time: now,
          type: "triangle",
          freq: 540 * pitchScale,
          freqEnd: 310 * pitchScale,
          duration: 0.035,
          attack: 0.001,
          vol: 0.065
        });
      }

      // 2) 金属の高い「チャ・リン」（2回ごく短くずらして金属レール接触を表現）
      playCoinRing(now + 0.004, baseFreq, 0.14 * weight, 0.068 * Math.min(1.15, weight));
      playCoinRing(now + 0.032, baseFreq * 1.055, 0.21 * weight, 0.056 * Math.min(1.15, weight));

      // 3) 内部メックを転がる「カラカラ…」小刻みなクリックが減速しながら続く
      const clicks = v >= 500 ? 7 : 8;
      let t = now + 0.085;
      let gap = 0.025 * rollSlow;

      for (let i = 0; i < clicks; i++) {
        const progress = i / (clicks - 1);
        const clickVol = (0.055 - progress * 0.026) * Math.min(1.2, weight);
        const clickFreq = (2500 - progress * 700) * pitchScale * rand(0.92, 1.08);

        // レールの乾いたクリック
        playNoise({
          time: t,
          filterType: "bandpass",
          freq: clickFreq,
          q: 3.4,
          duration: 0.014,
          attack: 0.001,
          vol: clickVol
        });

        // 小さな金属余韻
        playTone({
          time: t,
          type: "sine",
          freq: baseFreq * rand(0.92, 1.12),
          duration: 0.028 + (1 - progress) * 0.015,
          attack: 0.001,
          vol: clickVol * 0.42
        });

        // 後半ほどゆっくり減速
        t += gap * rand(0.9, 1.12);
        gap *= 1.19;
      }

      // 最後にコインボックスへ落ちる小さな「コトッ」
      playTone({
        time: t + 0.01,
        type: "triangle",
        freq: 520 * pitchScale,
        freqEnd: 290 * pitchScale,
        duration: 0.03,
        attack: 0.002,
        vol: 0.038 * weight
      });
    },

    // ボタン押下：「ピッ」短い矩形波 2kHz前後＋マイクロスイッチ感
    button() {
      if (!canPlay()) return;
      const now = ctx.currentTime;

      // プラスチックボタンの小さな物理クリック
      playNoise({
        time: now,
        filterType: "bandpass",
        freq: 1650,
        q: 2.0,
        duration: 0.012,
        attack: 0.001,
        vol: 0.055
      });

      // 電子音「ピッ」（圧電ブザー風に高域を少し丸める）
      playTone({
        time: now + 0.003,
        type: "square",
        freq: 2048 * rand(0.99, 1.01),
        duration: 0.062,
        attack: 0.003,
        sustain: true,
        release: 0.012,
        lowpass: 4600,
        vol: 0.075
      });
    },

    // 缶の落下：「ゴトン…ガコン！」
    drop() {
      if (!canPlay()) return;
      const now = ctx.currentTime;

      // 1) 内部ストッパー解放と最初の小さな衝突「ゴトッ」
      playNoise({
        time: now,
        filterType: "bandpass",
        freq: 1150,
        q: 2.2,
        duration: 0.024,
        attack: 0.001,
        vol: 0.08
      });
      playTone({
        time: now + 0.008,
        type: "triangle",
        freq: 155,
        freqEnd: 88,
        duration: 0.075,
        attack: 0.003,
        vol: 0.14
      });
      // アルミ缶の空洞的な小さな当たり
      playTone({
        time: now + 0.012,
        type: "sine",
        freq: 460,
        freqEnd: 340,
        duration: 0.055,
        attack: 0.002,
        vol: 0.045
      });

      // 内部シュートを転がるかすかな音（0.08s〜0.18s）
      playNoise({
        time: now + 0.08,
        pink: true,
        filterType: "bandpass",
        freq: 420,
        freqEnd: 620,
        q: 1.4,
        duration: 0.095,
        attack: 0.015,
        vol: 0.055
      });
      playTone({
        time: now + 0.14,
        type: "triangle",
        freq: 130,
        freqEnd: 82,
        duration: 0.055,
        attack: 0.003,
        vol: 0.075
      });

      // 約0.3秒の間を置いて、取り出し口への重い落下衝撃「ガコン！」
      const hit = now + 0.36;

      // 重い低音ボディ（80Hz前後の共振＋ピッチドロップ）
      playTone({
        time: hit,
        type: "sine",
        freq: 118,
        freqEnd: 54,
        duration: 0.16,
        attack: 0.002,
        vol: 0.34
      });
      playTone({
        time: hit + 0.006,
        type: "triangle",
        freq: 82,
        freqEnd: 66,
        duration: 0.24,
        attack: 0.004,
        vol: 0.24
      });

      // 衝撃ノイズバースト（低域のドスン＋金属シュートのガッ）
      playNoise({
        time: hit,
        pink: true,
        filterType: "bandpass",
        freq: 85,
        q: 3.2,
        duration: 0.19,
        attack: 0.002,
        vol: 0.32
      });
      playNoise({
        time: hit,
        filterType: "lowpass",
        freq: 1900,
        freqEnd: 260,
        q: 1.0,
        duration: 0.11,
        attack: 0.001,
        vol: 0.26
      });
      // 缶と鉄板がぶつかる乾いた「ガッ」
      playNoise({
        time: hit + 0.004,
        filterType: "bandpass",
        freq: 980,
        q: 2.6,
        duration: 0.075,
        attack: 0.001,
        vol: 0.14
      });

      // 小さな跳ね返り（缶が奥で落ち着く「ゴン」）
      const bounce = hit + 0.095;
      playTone({
        time: bounce,
        type: "sine",
        freq: 92,
        freqEnd: 58,
        duration: 0.1,
        attack: 0.002,
        vol: 0.14
      });
      playNoise({
        time: bounce,
        filterType: "bandpass",
        freq: 620,
        q: 2.2,
        duration: 0.05,
        attack: 0.002,
        vol: 0.085
      });

      // プラスチックフラップの余韻「カタッ…カッ」
      const flap1 = hit + 0.145;
      playNoise({
        time: flap1,
        filterType: "bandpass",
        freq: 1450,
        q: 3.6,
        duration: 0.032,
        attack: 0.001,
        vol: 0.095
      });
      playTone({
        time: flap1,
        type: "triangle",
        freq: 410,
        freqEnd: 240,
        duration: 0.028,
        attack: 0.001,
        vol: 0.06
      });

      const flap2 = hit + 0.24;
      playNoise({
        time: flap2,
        filterType: "bandpass",
        freq: 1650,
        q: 4.0,
        duration: 0.022,
        attack: 0.001,
        vol: 0.05
      });
      playTone({
        time: flap2,
        type: "triangle",
        freq: 450,
        freqEnd: 290,
        duration: 0.02,
        attack: 0.001,
        vol: 0.032
      });
    },

    // おつり：「ジャラジャラ」硬貨n枚ぶんの金属音が少しずつずれて重なる
    change(n) {
      if (!canPlay()) return;
      if (n !== undefined && Number(n) <= 0) return;

      const count = clamp(n == null ? 3 : Math.round(Number(n) || 3), 1, 16);
      const now = ctx.currentTime;
      // 枚数が増えても音が割れすぎないようスケーリング
      const scale = 1 / Math.sqrt(Math.max(1, count * 0.55));

      let cursor = now + 0.01;
      for (let i = 0; i < count; i++) {
        // 10円〜100円が混ざった自然なピッチばらつき
        const baseFreq = rand(1850, 2750);
        const vol = 0.062 * scale * rand(0.85, 1.15);

        // 返却口金属トレーに落ちる音
        playNoise({
          time: cursor,
          filterType: "bandpass",
          freq: rand(1600, 3200),
          q: 2.8,
          duration: 0.016,
          attack: 0.001,
          vol: 0.052 * scale
        });
        playCoinRing(cursor, baseFreq, rand(0.11, 0.17), vol);

        // わずかな跳ね返り（トレー内で重なり合うチャリッ）
        const bounceTime = cursor + rand(0.035, 0.075);
        playCoinRing(bounceTime, baseFreq * rand(1.02, 1.12), rand(0.07, 0.11), vol * 0.42);

        // 少し固まって落ちるランダム間隔
        cursor += rand(0.024, 0.062);
      }
    },

    // 取り出し口のフラップを押すプラスチック音
    flap() {
      if (!canPlay()) return;
      const now = ctx.currentTime;

      // 押し始めの中空プラスチック音「パコッ」
      playTone({
        time: now,
        type: "triangle",
        freq: 330 * rand(0.95, 1.05),
        freqEnd: 175,
        duration: 0.042,
        attack: 0.002,
        vol: 0.1
      });
      playNoise({
        time: now,
        filterType: "bandpass",
        freq: 1050,
        q: 2.6,
        duration: 0.036,
        attack: 0.002,
        vol: 0.1
      });
      playNoise({
        time: now + 0.003,
        filterType: "bandpass",
        freq: 2300,
        q: 3.2,
        duration: 0.022,
        attack: 0.001,
        vol: 0.065
      });

      // プラスチックが揺れるわずかな空気・擦れ音
      playNoise({
        time: now + 0.02,
        pink: true,
        filterType: "bandpass",
        freq: 520,
        freqEnd: 820,
        q: 1.5,
        duration: 0.065,
        attack: 0.01,
        vol: 0.035
      });

      // 少し遅れてストッパーに当たる・戻る「カパッ」
      const t2 = now + 0.11;
      playTone({
        time: t2,
        type: "triangle",
        freq: 430 * rand(0.95, 1.05),
        freqEnd: 265,
        duration: 0.028,
        attack: 0.001,
        vol: 0.055
      });
      playNoise({
        time: t2,
        filterType: "bandpass",
        freq: 1480,
        q: 3.4,
        duration: 0.025,
        attack: 0.001,
        vol: 0.07
      });
    },

    // 当たりルーレット：ピピピピと速い電子音が ms ミリ秒続き最後に1音長く
    roulette(ms) {
      if (!canPlay()) return;
      const totalMs = clamp(Number(ms) || 1800, 180, 10000);
      const totalSec = totalMs / 1000;
      const now = ctx.currentTime;

      const freqs = [1318.5, 1480.0, 1568.0, 1480.0]; // E6付近の軽快な電子音パターン
      let elapsed = 0;
      let idx = 0;

      while (elapsed < totalSec - 0.055) {
        // 終盤20%だけほんの少し減速してルーレットの止まり際っぽくする
        const ratio = elapsed / totalSec;
        const step = ratio > 0.8 ? 0.068 + (ratio - 0.8) * 0.16 : 0.068;
        const beepLen = Math.min(0.034, step * 0.55);

        playTone({
          time: now + elapsed,
          type: "square",
          freq: freqs[idx % freqs.length],
          duration: beepLen,
          attack: 0.002,
          sustain: true,
          release: 0.006,
          lowpass: 4200,
          vol: 0.06
        });

        elapsed += step;
        idx++;
      }

      // 最後に1音長く「ピーッ」
      playTone({
        time: now + totalSec,
        type: "square",
        freq: 1760.0,
        duration: 0.25,
        attack: 0.003,
        sustain: true,
        release: 0.025,
        lowpass: 4400,
        vol: 0.075
      });
    },

    // チープな電子音のファンファーレ（矩形波で6音）
    fanfare() {
      if (!canPlay()) return;
      const now = ctx.currentTime;

      // 自販機の小型スピーカーらしいチープな単音ファンファーレ（C5〜C6）
      const notes = [
        [523.25, 0.00, 0.095], // C5
        [659.25, 0.105, 0.095], // E5
        [783.99, 0.21, 0.095], // G5
        [1046.5, 0.315, 0.18], // C6
        [783.99, 0.52, 0.10],  // G5
        [1046.5, 0.64, 0.44]   // C6（伸びる）
      ];

      for (let i = 0; i < notes.length; i++) {
        const [freq, delay, dur] = notes[i];
        playTone({
          time: now + delay,
          type: "square",
          freq,
          duration: dur,
          attack: 0.004,
          sustain: true,
          release: i === notes.length - 1 ? 0.045 : 0.015,
          lowpass: 3600,
          vol: 0.08
        });
      }
    },

    // 自販機の下をこする「ザリザリ」1回分の短いノイズ
    rub() {
      if (!canPlay()) return;
      const now = ctx.currentTime;
      const shift = rand(0.88, 1.14);

      // アスファルトとホコリをこするメインの擦過ノイズ
      playNoise({
        time: now,
        pink: true,
        filterType: "bandpass",
        freq: 1350 * shift,
        freqEnd: 2100 * shift,
        q: 1.3,
        duration: 0.135,
        attack: 0.018,
        hold: 0.055,
        vol: 0.12
      });

      // 砂粒が転がる細かい「ザリッ」の粒感（3粒ほどランダム配置）
      const grains = 3;
      for (let i = 0; i < grains; i++) {
        const gt = now + 0.015 + i * 0.032 + rand(0, 0.012);
        playNoise({
          time: gt,
          filterType: "bandpass",
          freq: rand(2600, 4400) * shift,
          q: 3.0,
          duration: rand(0.016, 0.028),
          attack: 0.002,
          vol: rand(0.045, 0.075)
        });
      }
    },

    // 見つけた音：'coin' ならチャリ、それ以外は小さくコトッ
    find(kind) {
      if (!canPlay()) return;
      const now = ctx.currentTime;

      if (kind === "coin") {
        const baseFreq = rand(2350, 2650);
        playNoise({
          time: now,
          filterType: "bandpass",
          freq: 3600,
          q: 2.5,
          duration: 0.012,
          attack: 0.001,
          vol: 0.048
        });
        playCoinRing(now, baseFreq, 0.13, 0.068);
        playCoinRing(now + 0.045, baseFreq * 1.07, 0.11, 0.042);
      } else {
        // 小さく「コトッ」
        playTone({
          time: now,
          type: "triangle",
          freq: 360 * rand(0.94, 1.06),
          freqEnd: 195,
          duration: 0.045,
          attack: 0.002,
          vol: 0.085
        });
        playNoise({
          time: now,
          filterType: "bandpass",
          freq: 920,
          q: 2.4,
          duration: 0.022,
          attack: 0.001,
          vol: 0.055
        });
      }
    },

    // 本体をたたく「ドン」「ガタン」低い鈍い音
    knock() {
      if (!canPlay()) return;
      const now = ctx.currentTime;
      const pitch = rand(0.93, 1.07);

      // 重く鈍いボディの打撃「ドン」
      playTone({
        time: now,
        type: "sine",
        freq: 132 * pitch,
        freqEnd: 52 * pitch,
        duration: 0.13,
        attack: 0.002,
        vol: 0.34
      });
      playTone({
        time: now + 0.004,
        type: "triangle",
        freq: 95 * pitch,
        freqEnd: 58 * pitch,
        duration: 0.16,
        attack: 0.003,
        vol: 0.2
      });
      playNoise({
        time: now,
        pink: true,
        filterType: "lowpass",
        freq: 420 * pitch,
        freqEnd: 140,
        q: 1.2,
        duration: 0.11,
        attack: 0.002,
        vol: 0.26
      });

      // 筐体板金のこもった共鳴＋内部部品が少し揺れる「ガタン」
      playNoise({
        time: now + 0.015,
        pink: true,
        filterType: "bandpass",
        freq: 185 * pitch,
        q: 3.5,
        duration: 0.17,
        attack: 0.004,
        vol: 0.15
      });

      const rattle = now + rand(0.055, 0.085);
      playNoise({
        time: rattle,
        filterType: "bandpass",
        freq: 820 * pitch,
        q: 2.8,
        duration: 0.045,
        attack: 0.002,
        vol: 0.085
      });
      playTone({
        time: rattle,
        type: "triangle",
        freq: 210 * pitch,
        freqEnd: 120 * pitch,
        duration: 0.048,
        attack: 0.002,
        vol: 0.07
      });
    },

    // 自販機がしゃべる（speechSynthesis 日本語、機械っぽく rate 1.05 pitch 1.1）
    speak(text) {
      if (muted || !text) return;
      if (
        typeof window === "undefined" ||
        !("speechSynthesis" in window) ||
        typeof SpeechSynthesisUtterance === "undefined"
      ) {
        return;
      }
      try {
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(String(text));
        u.lang = "ja-JP";
        u.rate = 1.05;
        u.pitch = 1.1;
        u.volume = 0.75;
        const voice = pickJaVoice();
        if (voice) u.voice = voice;
        window.speechSynthesis.speak(u);
      } catch (_) {}
    }
  };

  if (typeof window !== "undefined") {
    window.Sound = Sound;
  }
})();
