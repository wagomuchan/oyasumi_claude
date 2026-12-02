// 効果音エンジン（WebAudio API のみ・外部ファイル不要）
// ユーザー操作後に AudioContext を自動起動し、ミュート状態は localStorage に保存する
(function () {
  const MUTE_KEY = "match47_muted_v1";
  let ctx = null;
  let muted = false;

  // 保存されたミュート設定を読み込む
  try {
    muted = localStorage.getItem(MUTE_KEY) === "1";
  } catch (_) {
    muted = false;
  }

  function ensureCtx() {
    if (muted) return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!ctx) {
      try {
        ctx = new AudioCtx();
      } catch (_) {
        return null;
      }
    }
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  // 単音トーンを鳴らすヘルパー
  function playTone(freq, duration, opts = {}) {
    const c = ensureCtx();
    if (!c) return;
    const now = c.currentTime + (opts.delay || 0);
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = opts.type || "sine";
    osc.frequency.setValueAtTime(freq, now);
    if (opts.freqEnd) {
      osc.frequency.exponentialRampToValueAtTime(opts.freqEnd, now + duration);
    }

    const vol = opts.vol != null ? opts.vol : 0.12;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(c.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  const Sound = {
    isMuted() {
      return muted;
    },
    setMuted(val) {
      muted = Boolean(val);
      try {
        localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
      } catch (_) {}
      return muted;
    },
    toggleMute() {
      const next = this.setMuted(!muted);
      if (!next) this.tap();
      return next;
    },

    // 軽いタップ音
    tap() {
      playTone(540, 0.06, { type: "triangle", freqEnd: 620, vol: 0.08 });
    },

    // 左スワイプ（パス）
    swipePass() {
      playTone(320, 0.14, { type: "sine", freqEnd: 170, vol: 0.1 });
    },

    // 右スワイプ（いいね）
    swipeLike() {
      playTone(440, 0.09, { type: "triangle", freqEnd: 660, vol: 0.11 });
      playTone(660, 0.11, { type: "sine", delay: 0.06, freqEnd: 880, vol: 0.09 });
    },

    // スーパーいいね（キラキラ音）
    superLike() {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((n, i) => {
        playTone(n, 0.16, { type: "triangle", delay: i * 0.055, vol: 0.11 });
      });
    },

    // マッチ成立！（華やかな和音アルペジオ）
    match() {
      const notes = [523.25, 659.25, 783.99, 987.77, 1046.5];
      notes.forEach((n, i) => {
        playTone(n, 0.28, { type: "triangle", delay: i * 0.07, vol: 0.13 });
      });
      playTone(523.25, 0.5, { type: "sine", delay: 0.28, vol: 0.08 });
      playTone(783.99, 0.5, { type: "sine", delay: 0.28, vol: 0.08 });
    },

    // スワイプ不成立（すれ違い）
    miss() {
      playTone(300, 0.12, { type: "sine", freqEnd: 240, vol: 0.09 });
      playTone(230, 0.18, { type: "sine", delay: 0.1, freqEnd: 185, vol: 0.08 });
    },

    // メッセージ着信
    message() {
      playTone(720, 0.08, { type: "sine", vol: 0.09 });
      playTone(960, 0.11, { type: "sine", delay: 0.07, vol: 0.08 });
    },

    // 好感度アップ
    good() {
      playTone(587.33, 0.11, { type: "triangle", vol: 0.1 });
      playTone(880, 0.16, { type: "triangle", delay: 0.08, vol: 0.1 });
    },

    // 好感度ダウン・地雷・炎上
    bad() {
      playTone(210, 0.16, { type: "sawtooth", freqEnd: 150, vol: 0.09 });
      playTone(155, 0.24, { type: "sawtooth", delay: 0.13, freqEnd: 110, vol: 0.09 });
    },

    // やきもちイベント警告
    jealousy() {
      playTone(440, 0.11, { type: "square", vol: 0.06 });
      playTone(415.3, 0.11, { type: "square", delay: 0.12, vol: 0.06 });
      playTone(392, 0.22, { type: "square", delay: 0.24, vol: 0.06 });
    },

    // デート出発・おみやげ獲得
    date() {
      const notes = [440, 554.37, 659.25, 880];
      notes.forEach((n, i) => {
        playTone(n, 0.18, { type: "sine", delay: i * 0.07, vol: 0.1 });
      });
    },

    // プロポーズ成功ファンファーレ！
    fanfare() {
      const seq = [
        [523.25, 0.0, 0.14],
        [523.25, 0.15, 0.14],
        [523.25, 0.3, 0.14],
        [659.25, 0.46, 0.22],
        [783.99, 0.68, 0.22],
        [1046.5, 0.92, 0.65]
      ];
      seq.forEach(([f, d, len]) => {
        playTone(f, len, { type: "triangle", delay: d, vol: 0.14 });
      });
      // 和音支え
      playTone(523.25, 0.65, { type: "sine", delay: 0.92, vol: 0.09 });
      playTone(659.25, 0.65, { type: "sine", delay: 0.92, vol: 0.09 });
      playTone(783.99, 0.65, { type: "sine", delay: 0.92, vol: 0.09 });
    },

    // プロポーズ失敗・独身エンディングの切ない音
    sad() {
      const seq = [
        [392.0, 0.0, 0.22],
        [369.99, 0.22, 0.22],
        [349.23, 0.44, 0.24],
        [311.13, 0.7, 0.5]
      ];
      seq.forEach(([f, d, len]) => {
        playTone(f, len, { type: "sine", delay: d, vol: 0.1 });
      });
    },

    // ドキドキ判定中の鼓動音（ドクン・ドクン）
    heartbeat() {
      playTone(95, 0.09, { type: "sine", freqEnd: 62, delay: 0.0, vol: 0.14 });
      playTone(120, 0.08, { type: "sine", freqEnd: 75, delay: 0.12, vol: 0.10 });
      playTone(95, 0.09, { type: "sine", freqEnd: 62, delay: 0.42, vol: 0.14 });
      playTone(120, 0.08, { type: "sine", freqEnd: 75, delay: 0.54, vol: 0.10 });
    },

    // 電車のガタンゴトン音
    train() {
      [0, 0.55].forEach((offset) => {
        playTone(130, 0.07, { type: "triangle", freqEnd: 88, delay: offset + 0.0, vol: 0.10 });
        playTone(165, 0.06, { type: "triangle", freqEnd: 110, delay: offset + 0.11, vol: 0.08 });
        playTone(125, 0.07, { type: "triangle", freqEnd: 82, delay: offset + 0.24, vol: 0.10 });
        playTone(155, 0.06, { type: "triangle", freqEnd: 105, delay: offset + 0.35, vol: 0.08 });
      });
    },

    // 記念写真のシャッター音（パシャ！）
    shutter() {
      const c = ensureCtx();
      if (!c) return;
      // 短いホワイトノイズバーストでシャッター感を出す
      const bufferSize = Math.floor(c.sampleRate * 0.08);
      const buffer = c.createBuffer(1, bufferSize, c.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.28));
      }
      const src = c.createBufferSource();
      src.buffer = buffer;
      const filter = c.createBiquadFilter();
      filter.type = "highpass";
      filter.frequency.value = 1400;
      const gain = c.createGain();
      gain.gain.value = 0.18;
      src.connect(filter);
      filter.connect(gain);
      gain.connect(c.destination);
      src.start(c.currentTime);
      playTone(1100, 0.04, { type: "triangle", freqEnd: 720, delay: 0.02, vol: 0.07 });
    },

    // 紙袋ガサゴソ音
    rustle() {
      playTone(260, 0.05, { type: "triangle", freqEnd: 340, delay: 0.0, vol: 0.07 });
      playTone(320, 0.05, { type: "triangle", freqEnd: 240, delay: 0.11, vol: 0.07 });
      playTone(290, 0.05, { type: "triangle", freqEnd: 390, delay: 0.22, vol: 0.07 });
    },

    // おみやげがポンと出る音
    pop() {
      playTone(480, 0.09, { type: "sine", freqEnd: 880, delay: 0.0, vol: 0.12 });
      playTone(880, 0.16, { type: "triangle", freqEnd: 1174, delay: 0.08, vol: 0.11 });
    },

    // 指輪がキラッと光る音
    ring() {
      const notes = [880, 1174.66, 1567.98, 2093.0];
      notes.forEach((n, i) => {
        playTone(n, 0.26, { type: "sine", delay: i * 0.06, vol: 0.11 });
      });
    }
  };

  window.Sound = Sound;
})();
