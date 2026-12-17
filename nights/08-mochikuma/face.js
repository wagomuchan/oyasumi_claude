// くまの顔。体の絵と同じ大きさの透明なキャンバスに色鉛筆っぽく描く。
// 体と一緒にメッシュでゆがむので、押すと顔もむにっとなる。
(function () {
  const INK = "#5a4030";
  const MOMO = "234,150,140";

  // いつも同じゆれ（顔が毎回ちがうと落ち着かないので）
  let seed = 7;
  function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }

  function pencil(ctx, pts, w, alpha) {
    // 同じ線を少しずらして3回なぞる → 色鉛筆のかすれ
    for (let k = 0; k < 3; k++) {
      ctx.beginPath();
      ctx.lineWidth = w * (0.75 + k * 0.18);
      ctx.globalAlpha = (alpha || 1) * (k === 1 ? 0.9 : 0.45);
      const jx = (rnd() - 0.5) * w * 0.5, jy = (rnd() - 0.5) * w * 0.5;
      pts.forEach((p, i) => {
        const x = p[0] + jx + (rnd() - 0.5) * w * 0.25;
        const y = p[1] + jy + (rnd() - 0.5) * w * 0.25;
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      });
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  function arc(cx, cy, rx, ry, a0, a1, n) {
    const pts = [];
    n = n || 14;
    for (let i = 0; i <= n; i++) {
      const a = a0 + (a1 - a0) * i / n;
      pts.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
    }
    return pts;
  }
  function dot(ctx, x, y, rx, ry) {
    // 塗りつぶした目。ふちを少しざらつかせる
    ctx.fillStyle = INK;
    for (let k = 0; k < 3; k++) {
      ctx.globalAlpha = k === 0 ? 1 : 0.35;
      ctx.beginPath();
      ctx.ellipse(x + (rnd() - .5) * 2, y + (rnd() - .5) * 2, rx + k * 0.8, ry + k * 0.6, (rnd() - .5) * .2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    // 目の光は小さく1つだけ
    ctx.fillStyle = "rgba(255,250,240,.9)";
    ctx.beginPath(); ctx.arc(x - rx * .3, y - ry * .38, rx * .28, 0, 7); ctx.fill();
  }
  function blush(ctx, x, y, r, strength) {
    // ほっぺ：パステルを指でこすったような、点々の集まり
    for (let i = 0; i < 260 * strength; i++) {
      const a = rnd() * 7, d = Math.sqrt(rnd()) * r;
      ctx.fillStyle = `rgba(${MOMO},${0.08 + rnd() * 0.14})`;
      ctx.fillRect(x + Math.cos(a) * d * 1.25, y + Math.sin(a) * d * 0.8, 2 + rnd() * 3, 1.5 + rnd() * 2);
    }
  }
  function burn(ctx, x, y, r) {
    // 焼きもちの焦げ目
    for (let i = 0; i < 120; i++) {
      const a = rnd() * 7, d = Math.sqrt(rnd()) * r;
      ctx.fillStyle = `rgba(${150 + rnd() * 30 | 0},${95 + rnd() * 20 | 0},50,${0.1 + rnd() * 0.22})`;
      ctx.fillRect(x + Math.cos(a) * d * 1.3, y + Math.sin(a) * d * 0.7, 3 + rnd() * 4, 2 + rnd() * 3);
    }
  }

  // 顔の位置（体の絵 800x718 での座標）
  const F = { lx: 322, rx: 478, ey: 330, my: 382, cx: 400, bl: 246, br: 554, by: 394 };

  function draw(ctx, W, H, mood, opt) {
    seed = 7 + (opt && opt.jitter || 0);
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    ctx.scale(W / 800, H / 718);
    ctx.strokeStyle = INK; ctx.lineCap = "round"; ctx.lineJoin = "round";
    const { lx, rx, ey, my, cx, bl, br, by } = F;

    let blushK = 1;
    if (mood === "squish" || mood === "puff" || mood === "warm") blushK = 1.7;
    if (mood === "sleep") blushK = 0.8;
    blush(ctx, bl, by, 34, blushK);
    blush(ctx, br, by, 34, blushK);

    switch (mood) {
      case "blink":
        pencil(ctx, arc(lx, ey - 2, 15, 7, 0.15 * Math.PI, 0.85 * Math.PI), 6);
        pencil(ctx, arc(rx, ey - 2, 15, 7, 0.15 * Math.PI, 0.85 * Math.PI), 6);
        mouth(ctx, "w");
        break;
      case "sneeze": // はっ…くしゅ
        pencil(ctx, [[lx - 16, ey - 10], [lx + 10, ey + 2], [lx - 16, ey + 10]], 6);
        pencil(ctx, [[rx + 16, ey - 10], [rx - 10, ey + 2], [rx + 16, ey + 10]], 6);
        ctx.fillStyle = "#b5605a";
        ctx.beginPath(); ctx.ellipse(cx, my + 16, 11, 13, 0, 0, 7); ctx.fill();
        pencil(ctx, arc(cx, my + 16, 11, 13, 0, Math.PI * 2, 16), 4.5);
        break;
      case "squish": // > <
        pencil(ctx, [[lx - 16, ey - 13], [lx + 10, ey], [lx - 16, ey + 13]], 7);
        pencil(ctx, [[rx + 16, ey - 13], [rx - 10, ey], [rx + 16, ey + 13]], 7);
        mouth(ctx, "wave");
        break;
      case "stretch": // おどろき
        pencil(ctx, arc(lx, ey, 15, 17, 0, Math.PI * 2, 20), 5);
        pencil(ctx, arc(rx, ey, 15, 17, 0, Math.PI * 2, 20), 5);
        dot(ctx, lx, ey + 1, 5, 6); dot(ctx, rx, ey + 1, 5, 6);
        pencil(ctx, arc(cx, my + 12, 10, 13, 0, Math.PI * 2, 16), 5);
        break;
      case "happy": // ^ ^
        pencil(ctx, arc(lx, ey + 6, 16, 14, 1.1 * Math.PI, 1.9 * Math.PI), 7);
        pencil(ctx, arc(rx, ey + 6, 16, 14, 1.1 * Math.PI, 1.9 * Math.PI), 7);
        mouth(ctx, "open");
        break;
      case "puff": // 焼きもち：ほっぺぷくー、じとっとした目
        pencil(ctx, [[lx - 16, ey], [lx + 14, ey + 2]], 7);
        pencil(ctx, [[rx - 14, ey + 2], [rx + 16, ey]], 7);
        dot(ctx, lx + 4, ey + 7, 6, 5); dot(ctx, rx - 4, ey + 7, 6, 5);
        pencil(ctx, [[cx - 14, my + 8], [cx - 4, my + 4], [cx + 6, my + 8], [cx + 14, my + 5]], 5);
        burn(ctx, 250, 230, 40); burn(ctx, 560, 190, 30); burn(ctx, 470, 560, 46);
        break;
      case "sleep":
        pencil(ctx, arc(lx, ey - 2, 15, 6, 0.1 * Math.PI, 0.9 * Math.PI), 6);
        pencil(ctx, arc(rx, ey - 2, 15, 6, 0.1 * Math.PI, 0.9 * Math.PI), 6);
        pencil(ctx, arc(cx, my + 8, 7, 8, 0, Math.PI * 2, 12), 4.5);
        break;
      case "warm": // なでなで
        pencil(ctx, arc(lx, ey - 4, 15, 9, 0.1 * Math.PI, 0.9 * Math.PI), 6.5);
        pencil(ctx, arc(rx, ey - 4, 15, 9, 0.1 * Math.PI, 0.9 * Math.PI), 6.5);
        mouth(ctx, "w");
        break;
      default: // ふつう
        dot(ctx, lx, ey, 9, 11); dot(ctx, rx, ey, 9, 11);
        mouth(ctx, "w");
    }
    if (opt && opt.kinako) kinako(ctx, opt.kinako);
    ctx.restore();
  }

  // きなこ。頭のてっぺんにいちばん多くつもる
  function kinako(ctx, level) {
    let ks = 99;
    const r2 = () => { ks = (ks * 16807) % 2147483647; return ks / 2147483647; };
    const n = Math.round(level * 1600);
    for (let i = 0; i < n; i++) {
      const x = 90 + r2() * 620;
      const y = 40 + Math.pow(r2(), 1.8) * 560;
      const c = r2();
      ctx.fillStyle = c < 0.6 ? `rgba(217,176,113,${0.55 + r2() * 0.4})` : c < 0.9 ? `rgba(196,150,86,${0.5 + r2() * 0.4})` : "rgba(240,214,160,.8)";
      const s = 2.5 + r2() * 4.5;
      ctx.fillRect(x, y, s, s * (0.6 + r2() * 0.6));
    }
  }

  function mouth(ctx, kind) {
    const { cx, my } = F;
    // 鼻：小さな逆三角
    ctx.fillStyle = INK; ctx.globalAlpha = .9;
    ctx.beginPath();
    ctx.moveTo(cx - 9, my - 9); ctx.quadraticCurveTo(cx, my - 12, cx + 9, my - 9);
    ctx.quadraticCurveTo(cx + 2, my + 2, cx, my + 1); ctx.quadraticCurveTo(cx - 2, my + 2, cx - 9, my - 9);
    ctx.fill(); ctx.globalAlpha = 1;
    if (kind === "w") {
      pencil(ctx, arc(cx - 9, my + 3, 9, 9, 0.05 * Math.PI, 0.95 * Math.PI, 10), 4.5);
      pencil(ctx, arc(cx + 9, my + 3, 9, 9, 0.05 * Math.PI, 0.95 * Math.PI, 10), 4.5);
    } else if (kind === "wave") {
      pencil(ctx, [[cx - 20, my + 13], [cx - 10, my + 7], [cx, my + 13], [cx + 10, my + 7], [cx + 20, my + 13]], 4.5);
    } else if (kind === "open") {
      ctx.fillStyle = "#b5605a";
      ctx.beginPath(); ctx.moveTo(cx - 15, my + 6); ctx.quadraticCurveTo(cx, my + 32, cx + 15, my + 6); ctx.closePath(); ctx.fill();
      pencil(ctx, [[cx - 15, my + 6], [cx - 6, my + 22], [cx, my + 24], [cx + 6, my + 22], [cx + 15, my + 6], [cx - 15, my + 6]], 4.5);
    }
  }

  window.Face = { draw };
})();
