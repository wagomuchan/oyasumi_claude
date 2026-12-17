// もちくま：くまの絵を細かいメッシュに貼って、頂点をばねでつないでゆらす。
// 押すとつぶれて横にむにっと広がり、引っぱるとのびて、離すとぽよんと戻る。
(function () {
  const $ = (id) => document.getElementById(id);
  const glCanvas = $("gl"), fx = $("fx"), fxc = fx.getContext("2d");
  const plateEl = $("plate"), teaEl = $("tea"), bubble = $("bubble");
  const IMG_W = 800, IMG_H = 718;
  const NX = 27, NY = 25; // 頂点の数

  // ---------- 状態 ----------
  let W = 0, H = 0, DPR = 1, teaPos = null;
  let kinakoLv = 0, sneezeAt = 0, sneezePre = 0;
  const kfall = [];
  let Bw = 300, Bh = 270, bx = 0, by = 0, x0 = 0, y0 = 0; // くまの大きさと置き場所（bx,by＝底のまんなか）
  const N = NX * NY;
  const restX = new Float32Array(N), restY = new Float32Array(N);
  const dx = new Float32Array(N), dy = new Float32Array(N), vx = new Float32Array(N), vy = new Float32Array(N);
  const px = new Float32Array(N), py = new Float32Array(N); // いまの位置
  const inside = new Float32Array(N);
  const jac = new Float32Array(N);
  let sq = 0, sqv = 0; // つぶれ具合（全体）
  let puff = 0, puffT = 0; // 焼きもちのふくらみ
  const pointers = new Map();
  let lastTouch = performance.now();
  let mood = "normal", faceDirty = true, blinkUntil = 0, nextBlink = 0;
  let surpriseUntil = 0, happyUntil = 0;
  let idleState = "awake"; // awake / puff / sleep
  let count = +(localStorage.getItem("mochikuma-count") || 0);
  const tapTimes = [];

  // ---------- 画像 ----------
  const bearImg = new Image(); bearImg.src = "img/bear.webp";
  const faceCanvas = document.createElement("canvas");
  faceCanvas.width = IMG_W; faceCanvas.height = IMG_H;
  const faceCtx = faceCanvas.getContext("2d");

  // ---------- WebGL ----------
  const gl = glCanvas.getContext("webgl", { premultipliedAlpha: true, alpha: true, antialias: true });
  const VS = `
    attribute vec2 aPos; attribute vec2 aUV; attribute float aJ;
    uniform vec2 uRes;
    varying vec2 vUV; varying float vJ; varying vec2 vPos;
    void main() {
      vUV = aUV; vJ = aJ; vPos = aPos;
      vec2 c = aPos / uRes * 2.0 - 1.0;
      gl_Position = vec4(c.x, -c.y, 0.0, 1.0);
    }`;
  const FS = `
    precision mediump float;
    uniform sampler2D uTex; uniform sampler2D uFace;
    uniform vec4 uPress[4]; // x, y, 深さ, 半径
    varying vec2 vUV; varying float vJ; varying vec2 vPos;
    void main() {
      vec4 b = texture2D(uTex, vUV);
      if (b.a < 0.01) discard;
      vec4 f = texture2D(uFace, vUV);
      vec3 col = mix(b.rgb, f.rgb, f.a * smoothstep(0.3, 0.9, b.a));
      // つぶれたところは少し濃く、のびたところは薄く白っぽく
      float j = vJ;
      if (j < 1.0) col *= 1.0 - (1.0 - j) * 0.28;
      else col = mix(col, vec3(1.0, 0.985, 0.95), clamp((j - 1.0) * 0.12, 0.0, 0.12));
      float a = b.a;
      // 指で押したへこみの影
      for (int i = 0; i < 4; i++) {
        vec4 p = uPress[i];
        if (p.z > 0.0) {
          float d = distance(vPos, p.xy) / p.w;
          float sh = p.z * exp(-d * d * 2.2);
          col = mix(col, col * vec3(0.92, 0.87, 0.82), sh * 0.6);
          col += p.z * 0.03 * exp(-pow((d - 1.1) * 3.0, 2.0));
        }
      }
      gl_FragColor = vec4(col * a, a);
    }`;
  function sh(type, src) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s));
    return s;
  }
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(prog); gl.useProgram(prog);
  const loc = {
    aPos: gl.getAttribLocation(prog, "aPos"), aUV: gl.getAttribLocation(prog, "aUV"), aJ: gl.getAttribLocation(prog, "aJ"),
    uRes: gl.getUniformLocation(prog, "uRes"), uTex: gl.getUniformLocation(prog, "uTex"),
    uFace: gl.getUniformLocation(prog, "uFace"), uPress: gl.getUniformLocation(prog, "uPress")
  };
  const posBuf = gl.createBuffer(), uvBuf = gl.createBuffer(), jBuf = gl.createBuffer(), idxBuf = gl.createBuffer();
  const posArr = new Float32Array(N * 2), uvArr = new Float32Array(N * 2);
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
    const k = j * NX + i; uvArr[k * 2] = i / (NX - 1); uvArr[k * 2 + 1] = j / (NY - 1);
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf); gl.bufferData(gl.ARRAY_BUFFER, uvArr, gl.STATIC_DRAW);
  const idx = [];
  for (let j = 0; j < NY - 1; j++) for (let i = 0; i < NX - 1; i++) {
    const a = j * NX + i, b = a + 1, c = a + NX, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
  function makeTex(unit) {
    const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }
  const bodyTex = makeTex(0), faceTex = makeTex(1);
  gl.uniform1i(loc.uTex, 0); gl.uniform1i(loc.uFace, 1);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  let ready = false;

  bearImg.onload = () => {
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, bodyTex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bearImg);
    // 頂点ごとに「くまの中か」を調べておく（当たり判定用）
    const c = document.createElement("canvas"); c.width = 160; c.height = Math.round(160 * IMG_H / IMG_W);
    const cx = c.getContext("2d"); cx.drawImage(bearImg, 0, 0, c.width, c.height);
    const d = cx.getImageData(0, 0, c.width, c.height).data;
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
      const sx = Math.min(c.width - 1, Math.round(i / (NX - 1) * (c.width - 1)));
      const sy = Math.min(c.height - 1, Math.round(j / (NY - 1) * (c.height - 1)));
      inside[j * NX + i] = d[(sy * c.width + sx) * 4 + 3] / 255;
    }
    ready = true;
  };

  // ---------- 置き場所 ----------
  function layout() {
    DPR = Math.min(2, window.devicePixelRatio || 1);
    W = innerWidth; H = innerHeight;
    for (const c of [glCanvas, fx]) { c.width = W * DPR; c.height = H * DPR; }
    gl.viewport(0, 0, W * DPR, H * DPR);
    Bw = Math.min(W * 0.68, H * 0.44 * IMG_W / IMG_H, 460);
    Bh = Bw * IMG_H / IMG_W;
    bx = W / 2;
    const titleBottom = W > 900 ? 120 : 140, floor = H - 118;
    by = Math.min((titleBottom + floor) / 2 + 0.26 * Bw, floor - 0.42 * Bw);
    x0 = bx - Bw / 2; y0 = by - Bh;
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
      const k = j * NX + i;
      restX[k] = x0 + i / (NX - 1) * Bw; restY[k] = y0 + j / (NY - 1) * Bh;
    }
    const pw = Bw * 1.42, ph = pw * 476 / 900;
    plateEl.style.width = pw + "px";
    plateEl.style.left = bx + "px";
    plateEl.style.top = (by - Bh * 0.06 + ph * 0.02) + "px";
    // 湯のみは広い画面だけ、お皿の右奥に
    const wide = W > 720;
    teaEl.style.display = wide ? "" : "none";
    teaEl.style.width = Bw * 0.4 + "px";
    teaEl.style.left = (bx + pw * 0.62 + Bw * 0.12) + "px";
    teaEl.style.top = (by - Bh * 0.02) + "px";
    teaPos = wide ? { x: bx + pw * 0.62 + Bw * 0.12, y: by - Bh * 0.02 - Bw * 0.4 * 351 / 320 * 0.78 } : null;
  }
  addEventListener("resize", layout);
  layout();

  // ---------- 顔 ----------
  function setMood(m) { if (m !== mood) { mood = m; faceDirty = true; } }
  function uploadFace() {
    Face.draw(faceCtx, IMG_W, IMG_H, mood, { kinako: kinakoLv });
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, faceTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, faceCanvas);
    faceDirty = false;
  }

  // ---------- ふきだし ----------
  let bubbleTimer = 0;
  function say(text, ms, small) {
    bubble.textContent = text;
    bubble.classList.toggle("small", !!small);
    bubble.classList.remove("on"); void bubble.offsetWidth; bubble.classList.add("on");
    clearTimeout(bubbleTimer);
    bubbleTimer = setTimeout(() => bubble.classList.remove("on"), ms || 1300);
  }
  const pick = (a) => a[Math.random() * a.length | 0];

  // ---------- 回数とランク ----------
  const RANKS = [
    [0, "もちもち 見習い"], [10, "もちもち 初段"], [30, "もちもち 二段"], [60, "もちもち 三段"],
    [100, "もち職人"], [200, "もちもち名人"], [400, "もちもち師範"], [700, "もちもち仙人"],
    [1000, "人間国宝（もち部門）"], [2000, "もちの神"], [5000, "くまのほうから もちもちしてくる"]
  ];
  function rankOf(n) { let r = RANKS[0][1]; for (const [t, name] of RANKS) if (n >= t) r = name; return r; }
  const countEl = $("count"), rankEl = $("rank");
  countEl.textContent = count; rankEl.textContent = rankOf(count);
  function addCount() {
    const before = rankOf(count);
    count++;
    localStorage.setItem("mochikuma-count", count);
    countEl.textContent = count;
    countEl.classList.remove("bump"); void countEl.offsetWidth; countEl.classList.add("bump");
    const after = rankOf(count);
    if (after !== before) {
      rankEl.textContent = after;
      rankEl.classList.remove("up"); void rankEl.offsetWidth; rankEl.classList.add("up");
      Snd.chime();
      setTimeout(() => say(after + " に なった！", 2200), 250);
      happyUntil = performance.now() + 1800;
      return true;
    }
    return false;
  }

  // ---------- 粉（片栗粉）----------
  const dust = [];
  function puffDust(x, y, n, spread) {
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * (spread || 2.6);
      const s = 20 + Math.random() * 70;
      dust.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 1, r: 0.8 + Math.random() * 1.8, d: 0.5 + Math.random() * 0.8 });
    }
  }
  const zs = [];
  function drawFx(dt) {
    fxc.setTransform(DPR, 0, 0, DPR, 0, 0);
    fxc.clearRect(0, 0, W, H);
    for (let i = dust.length - 1; i >= 0; i--) {
      const p = dust[i];
      p.vx *= 1 - dt * 2.5; p.vy = p.vy * (1 - dt * 2.5) + 14 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
      p.life -= dt * p.d;
      if (p.life <= 0) { dust.splice(i, 1); continue; }
      fxc.fillStyle = p.kinako ? `rgba(217,176,113,${p.life * 0.9})` : `rgba(255,252,244,${p.life * 0.85})`;
      fxc.beginPath(); fxc.arc(p.x, p.y, p.r, 0, 7); fxc.fill();
    }
    // 湯気
    if (teaPos) {
      const t = performance.now() / 1000;
      fxc.strokeStyle = "rgba(255,252,244,.55)"; fxc.lineWidth = 2.2; fxc.lineCap = "round";
      for (let s = 0; s < 2; s++) {
        fxc.beginPath();
        for (let i = 0; i <= 20; i++) {
          const k = i / 20, ph = t * 1.3 + s * 2.1;
          const x = teaPos.x + (s - 0.5) * Bw * 0.08 + Math.sin(k * 6 + ph) * Bw * 0.025 * (0.4 + k);
          const y = teaPos.y - k * Bw * 0.32 - ((t * 12 + s * 9) % 6);
          i ? fxc.lineTo(x, y) : fxc.moveTo(x, y);
        }
        fxc.globalAlpha = 0.5 + 0.3 * Math.sin(t * 0.9 + s);
        fxc.stroke();
      }
      fxc.globalAlpha = 1;
    }
    // ふってくるきなこ
    for (let i = kfall.length - 1; i >= 0; i--) {
      const p = kfall[i];
      p.vy += 420 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.y > p.land) { kfall.splice(i, 1); continue; }
      fxc.fillStyle = p.c;
      fxc.fillRect(p.x, p.y, p.s, p.s);
    }
    // 寝てるときの z
    for (let i = zs.length - 1; i >= 0; i--) {
      const z = zs[i];
      z.t += dt; const k = z.t / 2.6;
      if (k >= 1) { zs.splice(i, 1); continue; }
      fxc.save();
      fxc.translate(z.x + Math.sin(z.t * 2.4) * 8 + k * 26, z.y - k * 70);
      fxc.rotate(-0.2 + Math.sin(z.t * 1.7) * 0.15);
      fxc.globalAlpha = Math.sin(k * Math.PI);
      fxc.fillStyle = "#3e4a63";
      fxc.font = `800 ${14 + k * 14}px "Hiragino Maru Gothic ProN", system-ui, sans-serif`;
      fxc.fillText("z", 0, 0);
      fxc.restore();
    }
  }

  // ---------- 当たり判定 ----------
  function hit(x, y) {
    let best = -1, bd = 1e9;
    for (let k = 0; k < N; k++) {
      if (inside[k] < 0.45) continue;
      const ddx = px[k] - x, ddy = py[k] - y, d = ddx * ddx + ddy * ddy;
      if (d < bd) { bd = d; best = k; }
    }
    const cell = Bw / (NX - 1);
    return Math.sqrt(bd) < cell * 1.6 ? best : -1;
  }

  // ---------- 指 ----------
  const stage = $("stage");
  stage.addEventListener("pointerdown", (e) => {
    Snd.unlock();
    e.preventDefault();
    const k = hit(e.clientX, e.clientY);
    $("hint").classList.add("off");
    if (k < 0) { puffDust(e.clientX, e.clientY, 8, 6); return; }
    try { stage.setPointerCapture(e.pointerId); } catch (_) {}
    const now = performance.now();
    // 押したところの「もとの位置」（体のどこを押したか）
    const gx = restX[k] + (e.clientX - px[k]), gy = restY[k] + (e.clientY - py[k]);
    const w = new Float32Array(N), sig = Bw * 0.24;
    for (let i = 0; i < N; i++) {
      const ddx = restX[i] - gx, ddy = restY[i] - gy;
      w[i] = Math.exp(-(ddx * ddx + ddy * ddy) / (2 * sig * sig));
    }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, gx, gy, w, mode: "press", depth: 0, t0: now, dead: false, maxL: 0, said: 0 });
    wake(now);
    lastTouch = now;
    Snd.squish(0.7); Snd.buzz(8);
    puffDust(bx - Bw * 0.42 + Math.random() * 10, by - 2, 5, 1.4);
    puffDust(bx + Bw * 0.42 - Math.random() * 10, by - 2, 5, 1.4);
    const ranked = addCount();
    tapTimes.push(now); while (tapTimes.length && now - tapTimes[0] > 2500) tapTimes.shift();
    if (!ranked) {
      if (tapTimes.length >= 7 && Math.random() < 0.5) { say(pick(["くすぐったい", "もちもちしすぎ", "あわわわ", "はやい はやい", "こねてる？"])); happyUntil = now + 900; }
      else if (pointers.size >= 2 && Math.random() < 0.6) say(pick(["ほっぺが…", "りょうほうから！？", "むにー"]));
      else if (Math.random() < 0.22) say(pick(["もち", "むに", "むにゅ", "もちっ", "ふにゃ", "もちもち", "ぷに"]), 900, true);
    }
  });
  stage.addEventListener("pointermove", (e) => {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    p.x = e.clientX; p.y = e.clientY;
    if (p.mode === "press" && Math.hypot(p.x - p.sx, p.y - p.sy) > 10) p.mode = "grab";
  });
  function up(e) {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    pointers.delete(e.pointerId);
    const L = Math.hypot(p.x - p.sx, p.y - p.sy) / Bw;
    if (!p.dead) {
      if (p.mode === "grab" && L > 0.12) {
        Snd.boing(Math.min(1, L)); Snd.buzz(12);
        if (L > 0.6) { say(pick(["ぽよん", "びよーん", "もどった"]), 1000); happyUntil = performance.now() + 1100; }
      } else {
        Snd.boing(0.15);
        if (Math.random() < 0.3) happyUntil = performance.now() + 600;
      }
    }
    if (![...pointers.values()].some((q) => q.mode === "grab" && !q.dead)) Snd.stretchStop();
    lastTouch = performance.now();
  }
  stage.addEventListener("pointerup", up);
  stage.addEventListener("pointercancel", up);

  function wake(now) {
    if (idleState === "puff") { idleState = "awake"; puffT = 0; Snd.pshh(); say("ぷしゅー", 1100); }
    else if (idleState === "sleep") { idleState = "awake"; say(pick(["むにゃ…", "ねてた", "はっ"]), 1300); }
  }

  // ---------- 物理 ----------
  const KH = 85, KL = 2600, C = 7.5, KG = 2600, KP = 1800;
  const ax = new Float32Array(N), ay = new Float32Array(N);
  let stretchMax = 0;

  function step(dt, t) {
    // 全体のつぶれ（ばね）
    let sqT = (idleState === "sleep" ? 0.03 * Math.sin(t * 1.1) : 0.014 * Math.sin(t * 2.3));
    stretchMax = 0;
    for (const p of pointers.values()) {
      if (p.dead) continue;
      if (p.mode === "press") p.depth = Math.min(1, p.depth + dt * 7);
      else p.depth = Math.max(0, p.depth - dt * 6);
      sqT += 0.2 * p.depth;
      if (p.mode === "grab") {
        const L = Math.hypot(p.x - p.sx, p.y - p.sy) / Bw;
        stretchMax = Math.max(stretchMax, L);
      }
    }
    sqT = Math.min(sqT, 0.34);
    sqv += (260 * (sqT - sq) - 9 * sqv) * dt; sq += sqv * dt;
    puff += (puffT - puff) * Math.min(1, dt * 3);

    for (let k = 0; k < N; k++) { ax[k] = -KH * dx[k] - C * vx[k]; ay[k] = -KH * dy[k] - C * vy[k]; }
    // となりとそろえる（もちの粘り）
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
      const k = j * NX + i;
      let sx = 0, sy = 0, n = 0;
      if (i > 0) { sx += dx[k - 1]; sy += dy[k - 1]; n++; }
      if (i < NX - 1) { sx += dx[k + 1]; sy += dy[k + 1]; n++; }
      if (j > 0) { sx += dx[k - NX]; sy += dy[k - NX]; n++; }
      if (j < NY - 1) { sx += dx[k + NX]; sy += dy[k + NX]; n++; }
      ax[k] += KL * (sx / n - dx[k]); ay[k] += KL * (sy / n - dy[k]);
    }
    // 指の力
    for (const p of pointers.values()) {
      if (p.dead) continue;
      const w = p.w;
      if (p.mode === "grab") {
        let Dx = p.x - p.sx, Dy = p.y - p.sy;
        const L = Math.hypot(Dx, Dy);
        const s = 1 / (1 + L / (Bw * 1.5)); // のびるほど重くなる
        Dx *= s; Dy *= s;
        for (let k = 0; k < N; k++) {
          const wk = w[k]; if (wk < 0.01) continue;
          ax[k] += KG * wk * (Dx * wk - dx[k]); ay[k] += KG * wk * (Dy * wk - dy[k]);
        }
      }
      if (p.depth > 0.01) {
        // 押したまわりが外へむにっと逃げる。まんなかは少し下へ
        const R = Bw * 0.34;
        for (let k = 0; k < N; k++) {
          const rx = restX[k] - p.gx, ry = restY[k] - p.gy, r = Math.hypot(rx, ry);
          if (r >= R) continue;
          const q = r / R, ring = Math.sin(Math.PI * q) * p.depth * Bw * 0.06;
          const tx = r > 0.001 ? rx / r * ring : 0, ty = (r > 0.001 ? ry / r * ring : 0) + p.depth * Bw * 0.035 * (1 - q) * (1 - q);
          const f = (1 - q);
          ax[k] += KP * f * (tx - dx[k]); ay[k] += KP * f * (ty - dy[k]);
        }
      }
    }
    for (let k = 0; k < N; k++) {
      vx[k] += ax[k] * dt; vy[k] += ay[k] * dt;
      dx[k] += vx[k] * dt; dy[k] += vy[k] * dt;
    }
  }

  function positions() {
    // 底のまんなかを中心に、つぶれ（sq）とふくらみ（puff）をかける
    const sx = 1 + 0.62 * sq + puff, syk = 1 - sq + puff * 0.8;
    const cheek = puff * Bw * 0.9;
    for (let k = 0; k < N; k++) {
      let x = bx + (restX[k] - bx) * sx + dx[k];
      if (cheek > 0.2) { // ほっぺをぷくー
        const u = (restX[k] - x0) / Bw - 0.5, v = (restY[k] - y0) / Bh - 0.56;
        x += Math.sign(u) * cheek * Math.exp(-((Math.abs(u) - 0.42) ** 2) / 0.02 - v * v / 0.03);
      }
      let y = by + (restY[k] - by) * syk + dy[k];
      if (y > by + 2) { y = by + 2; if (vy[k] > 0) vy[k] *= 0.3; }
      px[k] = x; py[k] = y;
    }
    // のび具合（面積の比）
    const cw = Bw / (NX - 1), ch = Bh / (NY - 1);
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
      const k = j * NX + i;
      const l = i > 0 ? k - 1 : k, r = i < NX - 1 ? k + 1 : k, u = j > 0 ? k - NX : k, d = j < NY - 1 ? k + NX : k;
      const gx = Math.hypot(px[r] - px[l], py[r] - py[l]) / (cw * (r - l));
      const gy = Math.hypot(px[d] - px[u], py[d] - py[u]) / (ch * ((d - u) / NX));
      jac[k] = Math.max(0.5, Math.min(2.2, gx * gy));
    }
  }

  // ---------- まいフレーム ----------
  let last = performance.now();
  const press4 = new Float32Array(16);
  function frame(now) {
    requestAnimationFrame(frame);
    let dt = Math.min(0.05, (now - last) / 1000); last = now;
    const t = now / 1000;
    const sub = Math.ceil(dt / (1 / 240));
    for (let s = 0; s < sub; s++) step(dt / sub, t);
    positions();

    // ちぎれそうになったら手をはなす
    for (const p of pointers.values()) {
      if (p.dead || p.mode !== "grab") continue;
      const L = Math.hypot(p.x - p.sx, p.y - p.sy) / Bw;
      if (L > 1.55) {
        p.dead = true; Snd.snap(); Snd.buzz([20, 30, 20]); Snd.stretchStop();
        say(pick(["ちぎれちゃう！", "のびすぎ！", "げんかい！"]), 1500);
        surpriseUntil = now + 900;
      } else if (L > 0.75 && p.said < 1) { p.said = 1; say(pick(["のびる〜", "のびのび", "どこまでも〜"]), 1100); }
      else if (L > 1.15 && p.said < 2) { p.said = 2; say(pick(["もう むり", "ちょっと！", "のびすぎでは"]), 1100); }
    }
    const grabbing = [...pointers.values()].some((p) => p.mode === "grab" && !p.dead);
    if (grabbing) Snd.stretch(stretchMax);

    // 放っておかれたとき
    const idle = now - lastTouch;
    if (pointers.size === 0) {
      if (idleState === "awake" && idle > 15000) { idleState = "puff"; puffT = 0.07; say("…（焼きもち）", 2600); }
      else if (idleState === "puff" && idle > 42000) { idleState = "sleep"; puffT = 0; say("もう ねる", 1800, true); }
    }
    if (idleState === "sleep" && Math.random() < dt * 0.7 && zs.length < 3) zs.push({ x: bx + Bw * 0.28, y: by - Bh * 0.78, t: 0 });

    sneezeTick(now);
    // 表情
    let m = "normal";
    const anyPress = [...pointers.values()].some((p) => !p.dead);
    if (sneezePre && now > sneezePre) m = "sneeze";
    else if (now < surpriseUntil || (grabbing && stretchMax > 0.5)) m = "stretch";
    else if (anyPress) m = "squish";
    else if (now < happyUntil) m = "happy";
    else if (idleState === "puff") m = "puff";
    else if (idleState === "sleep") m = "sleep";
    else {
      if (now > nextBlink) { blinkUntil = now + 130; nextBlink = now + 2200 + Math.random() * 3200; }
      if (now < blinkUntil) m = "blink";
    }
    setMood(m);

    if (!ready) return;
    if (faceDirty) uploadFace();

    // ふきだしをくまの頭の上に
    const top = Math.round(NY * 0.1) * NX + (NX >> 1);
    bubble.style.left = px[top] + "px";
    bubble.style.top = (py[top] - 16) + "px";

    // 描く
    for (let k = 0; k < N; k++) { posArr[k * 2] = px[k]; posArr[k * 2 + 1] = py[k]; }
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(loc.uRes, W, H);
    press4.fill(0);
    let pi = 0;
    for (const p of pointers.values()) {
      if (pi >= 4 || p.dead) continue;
      press4[pi * 4] = p.x; press4[pi * 4 + 1] = p.y; press4[pi * 4 + 2] = p.depth; press4[pi * 4 + 3] = Bw * 0.13; pi++;
    }
    gl.uniform4fv(loc.uPress, press4);
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuf); gl.bufferData(gl.ARRAY_BUFFER, posArr, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(loc.aPos); gl.vertexAttribPointer(loc.aPos, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf);
    gl.enableVertexAttribArray(loc.aUV); gl.vertexAttribPointer(loc.aUV, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, jBuf); gl.bufferData(gl.ARRAY_BUFFER, jac, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(loc.aJ); gl.vertexAttribPointer(loc.aJ, 1, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
    gl.drawElements(gl.TRIANGLES, idx.length, gl.UNSIGNED_SHORT, 0);

    drawFx(dt);
  }
  // 位置を一度計算しておく（最初のタップの当たり判定のため）
  positions();
  requestAnimationFrame(frame);

  // ---------- きなこ ----------
  const kb = $("kinako-btn");
  kb.addEventListener("click", () => {
    Snd.unlock();
    const now = performance.now();
    wake(now); lastTouch = now;
    $("hint").classList.add("off");
    kb.classList.remove("shake"); void kb.offsetWidth; kb.classList.add("shake");
    Snd.shake && Snd.shake();
    const top = by - Bh * (1 - sq);
    for (let i = 0; i < 260; i++) {
      const delay = Math.random() * 0.9;
      const x = bx + (Math.random() - 0.5) * Bw * 0.9;
      const c = Math.random() < 0.7 ? "rgba(217,176,113,.95)" : "rgba(196,150,86,.9)";
      kfall.push({ x, y: -20 - delay * 420, vx: (Math.random() - 0.5) * 18, vy: 60, s: 1.5 + Math.random() * 2.5, c,
        land: top + Bh * 0.08 + Math.abs(x - bx) / Bw * Bh * 0.4 + Math.random() * Bh * 0.25 });
    }
    setTimeout(() => {
      kinakoLv = Math.min(3, kinakoLv + 1); faceDirty = true;
      if (kinakoLv === 1) say("きなこもち", 1300);
      else if (kinakoLv === 2) say(pick(["…むずむず", "はなが…"]), 1300);
      else say("かけすぎ", 1300);
      if (kinakoLv >= 2 || Math.random() < 0.35) { sneezePre = performance.now() + 900; sneezeAt = sneezePre + 450; }
    }, 1100);
  });
  function sneezeTick(now) {
    if (sneezeAt && now > sneezeAt) {
      sneezeAt = 0; sneezePre = 0;
      sqv -= 6.5; // ぴょんとのびる
      Snd.sneeze && Snd.sneeze(); Snd.buzz(25);
      say(pick(["へっくち！", "くしゅん！", "ぶぇっくしょい"]), 1400);
      for (let i = 0; i < 60; i++) {
        const a = Math.random() * Math.PI * 2, s = 80 + Math.random() * 200;
        dust.push({ x: bx + Math.cos(a) * Bw * 0.3, y: by - Bh * 0.55 + Math.sin(a) * Bh * 0.3, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 40, life: 1, r: 1 + Math.random() * 2, d: 0.7 + Math.random() * 0.6, kinako: true });
      }
      kinakoLv = Math.max(0, kinakoLv - 2); faceDirty = true;
      happyUntil = 0; surpriseUntil = now + 500;
    }
  }

  // ---------- 音ボタン ----------
  const sb = $("sound-btn");
  sb.addEventListener("click", () => {
    Snd.on = !Snd.on;
    sb.textContent = Snd.on ? "おと：あり" : "おと：なし";
    sb.setAttribute("aria-pressed", Snd.on);
  });

  // テスト用（スクリーンショット）
  window.__mochi = { setMood: (m) => { mood = m; faceDirty = true; }, get state() { return { sq, mood, idleState, bx, by, Bw }; }, idle: (ms) => { lastTouch = performance.now() - ms; } };
})();
