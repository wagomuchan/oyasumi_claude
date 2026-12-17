// もちもちの音。全部 Web Audio で合成する。
(function () {
  let ac = null, master = null, on = true;
  let stretchOsc = null, stretchGain = null, stretchFilter = null;

  function ensure() {
    if (!ac) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ac = new AC();
      master = ac.createGain();
      master.gain.value = 0.9;
      master.connect(ac.destination);
    }
    if (ac.state === "suspended") ac.resume();
    return ac;
  }

  function noiseBuf(sec) {
    const b = ac.createBuffer(1, Math.floor(ac.sampleRate * sec), ac.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }

  // むにゅ：低い音がぐにっと下がって、湿った小さなノイズ
  function squish(strength) {
    if (!on || !ensure()) return;
    const t = ac.currentTime, s = Math.min(1, strength || 0.6);
    const o = ac.createOscillator(), g = ac.createGain(), f = ac.createBiquadFilter();
    o.type = "sine";
    const base = 150 + Math.random() * 40;
    o.frequency.setValueAtTime(base * 1.6, t);
    o.frequency.exponentialRampToValueAtTime(base * 0.7, t + 0.16);
    f.type = "lowpass"; f.frequency.value = 900;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.5 * s, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    o.connect(f).connect(g).connect(master);
    o.start(t); o.stop(t + 0.25);

    const n = ac.createBufferSource(), ng = ac.createGain(), nf = ac.createBiquadFilter();
    n.buffer = noiseBuf(0.15);
    nf.type = "bandpass"; nf.frequency.setValueAtTime(700, t); nf.frequency.exponentialRampToValueAtTime(260, t + 0.12); nf.Q.value = 2.5;
    ng.gain.setValueAtTime(0.18 * s, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
    n.connect(nf).connect(ng).connect(master);
    n.start(t);
  }

  // ぽよん：離したときの、ゆれる高い音
  function boing(amount) {
    if (!on || !ensure()) return;
    const t = ac.currentTime, a = Math.min(1, amount);
    const o = ac.createOscillator(), g = ac.createGain(), lfo = ac.createOscillator(), lg = ac.createGain();
    o.type = "triangle";
    const f0 = 260 + a * 160;
    o.frequency.setValueAtTime(f0 * 0.6, t);
    o.frequency.exponentialRampToValueAtTime(f0, t + 0.06);
    o.frequency.exponentialRampToValueAtTime(f0 * 0.82, t + 0.45);
    lfo.frequency.value = 11; lg.gain.value = f0 * 0.06;
    lfo.connect(lg).connect(o.frequency);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.22 * (0.4 + a), t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
    o.connect(g).connect(master);
    o.start(t); lfo.start(t); o.stop(t + 0.55); lfo.stop(t + 0.55);
  }

  // むにーっ：のばしている間ずっと鳴る、のびに合わせて上がる音
  function stretch(amount) {
    if (!on || !ensure()) return;
    if (!stretchOsc) {
      stretchOsc = ac.createOscillator(); stretchGain = ac.createGain(); stretchFilter = ac.createBiquadFilter();
      stretchOsc.type = "sawtooth";
      stretchFilter.type = "lowpass"; stretchFilter.Q.value = 6;
      stretchGain.gain.value = 0;
      stretchOsc.connect(stretchFilter).connect(stretchGain).connect(master);
      stretchOsc.start();
    }
    const t = ac.currentTime, a = Math.max(0, Math.min(1.4, amount));
    stretchOsc.frequency.setTargetAtTime(70 + a * 120, t, 0.05);
    stretchFilter.frequency.setTargetAtTime(220 + a * 700, t, 0.05);
    stretchGain.gain.setTargetAtTime(a > 0.08 ? 0.05 + a * 0.05 : 0, t, 0.06);
  }
  function stretchStop() {
    if (stretchGain) stretchGain.gain.setTargetAtTime(0, ac.currentTime, 0.04);
  }

  // ぷしゅー：焼きもちがしぼむ
  function pshh() {
    if (!on || !ensure()) return;
    const t = ac.currentTime;
    const n = ac.createBufferSource(), g = ac.createGain(), f = ac.createBiquadFilter();
    n.buffer = noiseBuf(0.6);
    f.type = "highpass"; f.frequency.setValueAtTime(3000, t); f.frequency.exponentialRampToValueAtTime(900, t + 0.5);
    g.gain.setValueAtTime(0.12, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
    n.connect(f).connect(g).connect(master); n.start(t);
  }

  // ちぎれそう！のときのビヨーン
  function snap() {
    if (!on || !ensure()) return;
    const t = ac.currentTime;
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = "square";
    o.frequency.setValueAtTime(520, t);
    o.frequency.exponentialRampToValueAtTime(90, t + 0.35);
    g.gain.setValueAtTime(0.08, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
    const f = ac.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = 1500;
    o.connect(f).connect(g).connect(master); o.start(t); o.stop(t + 0.42);
    boing(1);
  }

  // ランクアップのちいさなファンファーレ（木琴っぽく）
  function chime() {
    if (!on || !ensure()) return;
    const notes = [523, 659, 784, 1046];
    notes.forEach((fr, i) => {
      const t = ac.currentTime + i * 0.09;
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = "sine"; o.frequency.value = fr;
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.14, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      o.connect(g).connect(master); o.start(t); o.stop(t + 0.4);
    });
  }

  // しゃかしゃか（きなこの缶）
  function shake() {
    if (!on || !ensure()) return;
    for (let i = 0; i < 6; i++) {
      const t = ac.currentTime + i * 0.16;
      const n = ac.createBufferSource(), g = ac.createGain(), f = ac.createBiquadFilter();
      n.buffer = noiseBuf(0.08);
      f.type = "bandpass"; f.frequency.value = 5000 + Math.random() * 2000; f.Q.value = 1.5;
      g.gain.setValueAtTime(0.09, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
      n.connect(f).connect(g).connect(master); n.start(t);
    }
  }
  // へっくち
  function sneeze() {
    if (!on || !ensure()) return;
    const t = ac.currentTime;
    const n = ac.createBufferSource(), g = ac.createGain(), f = ac.createBiquadFilter();
    n.buffer = noiseBuf(0.3);
    f.type = "bandpass"; f.frequency.setValueAtTime(2400, t); f.frequency.exponentialRampToValueAtTime(900, t + 0.2); f.Q.value = 1.2;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.35, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
    n.connect(f).connect(g).connect(master); n.start(t);
    const o = ac.createOscillator(), og = ac.createGain();
    o.type = "triangle"; o.frequency.setValueAtTime(700, t); o.frequency.exponentialRampToValueAtTime(380, t + 0.12);
    og.gain.setValueAtTime(0.08, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    o.connect(og).connect(master); o.start(t); o.stop(t + 0.16);
    setTimeout(() => boing(0.8), 120);
  }

  function buzz(ms) { try { navigator.vibrate && navigator.vibrate(ms); } catch (e) {} }

  window.Snd = {
    unlock: ensure, shake, sneeze, squish, boing, stretch, stretchStop, pshh, snap, chime, buzz,
    get on() { return on; },
    set on(v) { on = v; if (!v) stretchStop(); }
  };
})();
