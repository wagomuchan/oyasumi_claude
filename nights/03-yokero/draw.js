// 避けろ - 描画エンジン（4色・ふるえ線・8fpsブーリング・版ずれ・斜線ハッチ）
(function (global) {
  'use strict';

  // 厳守4色パレット（グラデーション・ドロップシャドウ禁止）
  const COL = {
    PAPER: '#efe4c8',
    INK: '#2a2320',
    SKIN: '#d9ad92',
    LIP: '#c8283c'
  };

  const FONT_MINCHO = '"Hiragino Mincho ProN","Yu Mincho","YuMincho","Noto Serif JP",serif';
  const FONT_UI = '"Hiragino Kaku Gothic ProN","Noto Sans JP",sans-serif';

  // 決定論的ハッシュ（-1〜1）: ブーリング3パターンを1秒8回循環
  function hash(id, idx, boil) {
    let n = (id * 374761393 + idx * 668265263 + boil * 2147483647) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    n = n ^ (n >>> 16);
    return ((n & 0x7fffffff) / 0x3fffffff) - 1;
  }

  function getBoilFrame(time) {
    return Math.floor(time * 8) % 3;
  }

  // ふるえ線：2点間を細かく分割してノイズ＋筆圧ゆらぎ（1.5〜4px）で描く
  function wobbleLine(ctx, x1, y1, x2, y2, opts) {
    const o = opts || {};
    const boil = o.boil || 0;
    const id = o.id || 1;
    const baseW = o.width != null ? o.width : 2.3;
    const amp = o.amp != null ? o.amp : 1.5;
    const color = o.color || COL.INK;
    const alpha = o.alpha != null ? o.alpha : 1;
    const stepLen = o.stepLen || 10;

    const dx = x2 - x1;
    const dy = y2 - y1;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.5) return;

    const steps = Math.max(2, Math.min(28, Math.ceil(dist / stepLen)));
    const nx = -dy / dist;
    const ny = dx / dist;

    ctx.save();
    ctx.strokeStyle = color;
    ctx.globalAlpha = (ctx.globalAlpha || 1) * alpha;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    let px = x1 + hash(id, 0, boil) * amp * 0.45;
    let py = y1 + hash(id + 7, 0, boil) * amp * 0.45;

    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const endFade = (i === steps) ? 0.45 : 1.0;
      const jitter = hash(id, i * 3, boil) * amp * endFade;
      const along = hash(id + 13, i * 5, boil) * amp * 0.25 * endFade;
      const cx = x1 + dx * t + nx * jitter + (dx / dist) * along;
      const cy = y1 + dy * t + ny * jitter + (dy / dist) * along;

      // 筆圧ゆらぎ（基準幅の0.65〜1.55倍、通常1.5〜4px帯）
      const press = 0.72 + (hash(id + 29, i, boil) + 1) * 0.36;
      const w = Math.max(0.8, Math.min(4.8, baseW * press));
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(cx, cy);
      ctx.stroke();

      px = cx;
      py = cy;
    }
    ctx.restore();
  }

  // ふるえポリライン（開・閉）
  function wobblePoly(ctx, pts, opts) {
    if (!pts || pts.length < 2) return;
    const o = opts || {};
    const closed = !!o.closed;
    const baseId = o.id || 10;
    const count = closed ? pts.length : pts.length - 1;
    for (let i = 0; i < count; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      wobbleLine(ctx, a[0], a[1], b[0], b[1], {
        boil: o.boil,
        id: baseId + i * 17,
        width: o.width,
        amp: o.amp,
        color: o.color,
        alpha: o.alpha,
        stepLen: o.stepLen || 11
      });
    }
  }

  // いびつな楕円点列を生成（左右非対称のゆるい輪郭）
  function makeOrganicEllipsePts(cx, cy, rx, ry, segments, id, asym) {
    const pts = [];
    const n = segments || 16;
    const a = asym != null ? asym : 0.06;
    for (let i = 0; i < n; i++) {
      const th = (i / n) * Math.PI * 2;
      const rMod = 1 + Math.sin(th * 2 + id * 0.7) * a + Math.cos(th * 3 - id * 1.1) * (a * 0.65);
      pts.push([cx + Math.cos(th) * rx * rMod, cy + Math.sin(th) * ry * rMod]);
    }
    return pts;
  }

  // 版ずれ塗り（輪郭から2〜4pxずらしてはみ出し・塗り残しを作る）
  function offsetFillPoly(ctx, pts, color, alpha, dx, dy, id, boil) {
    if (!pts || pts.length < 3) return;
    const ox = dx != null ? dx : 2.8;
    const oy = dy != null ? dy : 2.2;
    const b = boil || 0;
    const sid = id || 5;
    ctx.save();
    ctx.fillStyle = color;
    ctx.globalAlpha = (ctx.globalAlpha || 1) * (alpha != null ? alpha : 1);
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const jx = hash(sid, i * 2, b) * 0.9;
      const jy = hash(sid + 11, i * 2, b) * 0.9;
      const x = pts[i][0] + ox + jx;
      const y = pts[i][1] + oy + jy;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // ふるえ矩形（版ずれ塗り＋枠線）
  function wobbleRect(ctx, x, y, w, h, opts) {
    const o = opts || {};
    const pts = [
      [x, y],
      [x + w, y],
      [x + w, y + h],
      [x, y + h]
    ];
    if (o.fill) {
      offsetFillPoly(ctx, pts, o.fill, o.fillAlpha != null ? o.fillAlpha : 1,
        o.fillDx != null ? o.fillDx : 2.5, o.fillDy != null ? o.fillDy : 2.0,
        (o.id || 1) + 900, o.boil);
    }
    if (o.stroke !== false) {
      wobblePoly(ctx, pts, {
        closed: true,
        boil: o.boil,
        id: o.id || 1,
        width: o.width != null ? o.width : 2.3,
        amp: o.amp != null ? o.amp : 1.4,
        color: o.color || COL.INK,
        alpha: o.alpha != null ? o.alpha : 1,
        stepLen: o.stepLen || 14
      });
    }
  }

  // 斜線ハッチング（影用・グラデ禁止のため影はすべてこれ）
  function hatchPoly(ctx, pts, opts) {
    if (!pts || pts.length < 3) return;
    const o = opts || {};
    const spacing = o.spacing || 6;
    const angle = o.angle != null ? o.angle : Math.PI * 0.25;
    const color = o.color || COL.INK;
    const alpha = o.alpha != null ? o.alpha : 0.35;
    const width = o.width != null ? o.width : 1.3;
    const boil = o.boil || 0;
    const id = o.id || 300;

    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < pts.length; i++) {
      if (pts[i][0] < minX) minX = pts[i][0];
      if (pts[i][0] > maxX) maxX = pts[i][0];
      if (pts[i][1] < minY) minY = pts[i][1];
      if (pts[i][1] > maxY) maxY = pts[i][1];
    }

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
    ctx.clip();

    const cx = (minX + maxX) * 0.5;
    const cy = (minY + maxY) * 0.5;
    const diag = Math.hypot(maxX - minX, maxY - minY) * 0.65 + spacing;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const px = -sin;
    const py = cos;

    ctx.strokeStyle = color;
    ctx.globalAlpha = (ctx.globalAlpha || 1) * alpha;
    ctx.lineCap = 'round';
    ctx.lineWidth = width;
    ctx.beginPath();

    const count = Math.ceil((diag * 2) / spacing);
    for (let i = -count; i <= count; i++) {
      const off = i * spacing + hash(id, i, boil) * 1.1;
      const sx = cx + px * off - cos * diag;
      const sy = cy + py * off - sin * diag;
      const ex = cx + px * off + cos * diag;
      const ey = cy + py * off + sin * diag;
      ctx.moveTo(sx, sy);
      // 中間点を少し揺らして手描きハッチに
      const mx = (sx + ex) * 0.5 + px * hash(id + 41, i, boil) * 1.2;
      const my = (sy + ey) * 0.5 + py * hash(id + 53, i, boil) * 1.2;
      ctx.lineTo(mx, my);
      ctx.lineTo(ex, ey);
    }
    ctx.stroke();
    ctx.restore();
  }

  // 紙の質感オフスクリーン生成（起動時・リサイズ時に1回だけ）
  function createPaperTexture(w, h) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.floor(w));
    c.height = Math.max(1, Math.floor(h));
    const g = c.getContext('2d');

    g.fillStyle = COL.PAPER;
    g.fillRect(0, 0, c.width, c.height);

    // 細かい紙の繊維ノイズと斑点
    const area = c.width * c.height;
    const fibers = Math.min(2600, Math.max(600, Math.floor(area / 220)));
    let seed = 1337;
    function rnd() {
      seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
      return ((seed >>> 0) / 4294967296);
    }

    for (let i = 0; i < fibers; i++) {
      const x = rnd() * c.width;
      const y = rnd() * c.height;
      const len = 2 + rnd() * 9;
      const ang = rnd() * Math.PI * 2;
      const isInk = rnd() < 0.35;
      g.strokeStyle = isInk ? COL.INK : COL.SKIN;
      g.globalAlpha = isInk ? (0.018 + rnd() * 0.032) : (0.04 + rnd() * 0.06);
      g.lineWidth = 0.6 + rnd() * 0.9;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
      g.stroke();
    }

    // 細かな紙のシミ・点
    const specks = Math.min(700, Math.floor(area / 750));
    for (let i = 0; i < specks; i++) {
      const x = rnd() * c.width;
      const y = rnd() * c.height;
      const r = 0.5 + rnd() * 1.6;
      g.fillStyle = rnd() < 0.4 ? COL.INK : COL.SKIN;
      g.globalAlpha = 0.025 + rnd() * 0.045;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }

    // 四隅のうっすらした焼け（グラデ禁止なので半透明ポリゴンと細点・ハッチの重ねで表現）
    const corners = [
      [0, 0],
      [c.width, 0],
      [0, c.height],
      [c.width, c.height]
    ];
    const maxR = Math.min(c.width, c.height) * 0.36;
    for (let k = 0; k < 4; k++) {
      const cx = corners[k][0];
      const cy = corners[k][1];
      for (let layer = 0; layer < 4; layer++) {
        const rad = maxR * (1 - layer * 0.21);
        g.fillStyle = layer < 3 ? COL.SKIN : COL.INK;
        g.globalAlpha = layer < 3 ? 0.042 : 0.022;
        g.beginPath();
        const segs = 14;
        g.moveTo(cx, cy);
        for (let s = 0; s <= segs; s++) {
          const ang = (s / segs) * Math.PI * 2;
          const rr = rad * (0.88 + rnd() * 0.24);
          g.lineTo(cx + Math.cos(ang) * rr, cy + Math.sin(ang) * rr);
        }
        g.closePath();
        g.fill();
      }
      // 隅に細い焼け点
      for (let d = 0; d < 75; d++) {
        const rr = rnd() * maxR * 0.85;
        const ang = rnd() * Math.PI * 2;
        const px = cx + Math.cos(ang) * rr;
        const py = cy + Math.sin(ang) * rr;
        if (px < 0 || px > c.width || py < 0 || py > c.height) continue;
        g.fillStyle = COL.SKIN;
        g.globalAlpha = 0.07;
        g.fillRect(px, py, 1.5 + rnd() * 2, 1.5 + rnd() * 2);
      }
    }

    g.globalAlpha = 1;
    return c;
  }

  function drawPillarAt(ctx, px, pillarW, roofY, platTopY, oy, scale10, boil, p) {
    const pPts = [
      [px, roofY],
      [px + pillarW, roofY],
      [px + pillarW, platTopY + scale10 * 0.10],
      [px, platTopY + scale10 * 0.10]
    ];
    offsetFillPoly(ctx, pPts, COL.PAPER, 1, 0, 0, 110 + p, boil);
    // 柱の右半分に斜線ハッチ影
    const shadePts = [
      [px + pillarW * 0.54, roofY],
      [px + pillarW, roofY],
      [px + pillarW, platTopY + scale10 * 0.10],
      [px + pillarW * 0.54, platTopY + scale10 * 0.10]
    ];
    hatchPoly(ctx, shadePts, { spacing: 7, angle: Math.PI * 0.25, alpha: 0.32, width: 1.2, boil: boil, id: 120 + p });
    wobblePoly(ctx, pPts, { closed: true, boil: boil, id: 130 + p * 7, width: 2.5, amp: 1.4, stepLen: 20 });

    // メイン柱に時刻表の掲示
    if (p === 0) {
      const ttX = px + pillarW * 0.08;
      const ttY = oy - scale10 * 0.72;
      const ttW = pillarW * 0.84;
      const ttH = scale10 * 0.96;
      wobbleRect(ctx, ttX, ttY, ttW, ttH, {
        fill: COL.PAPER, fillDx: 1, fillDy: 1,
        boil: boil, id: 145, width: 1.8, amp: 0.9, stepLen: 14
      });
      // 時刻表の見出し帯と細かい罫線
      const hdrPts = [
        [ttX + 2, ttY + 2],
        [ttX + ttW - 2, ttY + 2],
        [ttX + ttW - 2, ttY + ttH * 0.18],
        [ttX + 2, ttY + ttH * 0.18]
      ];
      offsetFillPoly(ctx, hdrPts, COL.INK, 0.85, 0, 0, 146, boil);
      for (let r = 1; r <= 5; r++) {
        const ly = ttY + ttH * (0.18 + r * 0.135);
        wobbleLine(ctx, ttX + 4, ly, ttX + ttW - 4, ly, {
          boil: boil, id: 150 + r, width: 1.0, amp: 0.5, alpha: 0.55, stepLen: 12
        });
      }
      wobbleLine(ctx, ttX + ttW * 0.34, ttY + ttH * 0.2, ttX + ttW * 0.34, ttY + ttH - 4, {
        boil: boil, id: 159, width: 1.0, amp: 0.5, alpha: 0.5, stepLen: 14
      });
    }
  }

  // 当てろ用：メイン柱を前面レイヤーとして描画（柱の陰に隠れた青年の手前に重ねる＋柱に貼りついたキスマーク）
  function drawMainPillarOverlay(ctx, viewW, viewH, camX, camY, F, boil, pillarMarks) {
    const cx = viewW * 0.5;
    const cy = viewH * 0.5;
    const scale10 = F / 10;
    const ox = cx - camX * scale10;
    const oy = cy - camY * scale10;
    const roofY = oy - scale10 * 2.75;
    const platTopY = oy + scale10 * 1.52;
    const pillarW = scale10 * 0.44;
    const mainPillarX = ox - scale10 * 1.68;

    drawPillarAt(ctx, mainPillarX, pillarW, roofY, platTopY, oy, scale10, boil, 0);

    if (pillarMarks && pillarMarks.length > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(mainPillarX - 6, roofY, pillarW + 12, platTopY + scale10 * 0.12 - roofY);
      ctx.clip();
      for (let i = 0; i < pillarMarks.length; i++) {
        const m = pillarMarks[i];
        drawKissMark(ctx, {
          id: m.id,
          x: ox + m.wx * scale10,
          y: oy + m.wy * scale10,
          size: scale10 * 0.22 * (m.sizeMul || 1),
          rot: m.rot,
          alpha: m.alpha != null ? m.alpha : 0.85
        }, boil);
      }
      ctx.restore();
    }
  }

  // 当てろ用：ベンチの座面と脚を青年の前面に重ねる（ベンチの下にもぐったとき）
  function drawBenchForegroundOverlay(ctx, viewW, viewH, camX, camY, F, boil) {
    const cx = viewW * 0.5;
    const cy = viewH * 0.5;
    const scale10 = F / 10;
    const ox = cx - camX * scale10;
    const oy = cy - camY * scale10;
    const platTopY = oy + scale10 * 1.52;
    const benchX = ox + scale10 * 0.30;
    const benchW = scale10 * 1.35;
    const benchSeatY = platTopY - scale10 * 0.30;

    wobbleRect(ctx, benchX - 4, benchSeatY, benchW + 8, scale10 * 0.12, {
      fill: COL.SKIN, fillAlpha: 0.78, fillDx: 2, fillDy: 2,
      boil: boil, id: 176, width: 2.3, amp: 1.1, stepLen: 16
    });
    const legs = [benchX + benchW * 0.15, benchX + benchW * 0.85];
    for (let i = 0; i < 2; i++) {
      wobbleLine(ctx, legs[i], benchSeatY + scale10 * 0.11, legs[i], platTopY + scale10 * 0.05, {
        boil: boil, id: 182 + i * 3, width: 2.6, amp: 1.0
      });
    }
  }

  // =========================================================================
  // 背景：向かいのホーム（点字ブロック・柱・駅名標「ここ」・ベンチ・時刻表・屋根・線路）
  // =========================================================================
  function drawBackground(ctx, viewW, viewH, camX, camY, F, boil, opts) {
    const o = opts || {};
    const cx = viewW * 0.5;
    const cy = viewH * 0.5;
    const scale10 = F / 10; // z=10 平面での1ワールド単位のpx
    const ox = cx - camX * scale10;
    const oy = cy - camY * scale10;

    // 画面端＋傾き・カメラ移動の余白ぶんだけ描画（PC横長でも途切れず軽量）
    const margin = Math.max(280, viewW * 0.45);
    const leftX = Math.min(-margin, ox - scale10 * 5.4);
    const rightX = Math.max(viewW + margin, ox + scale10 * 5.4);

    // 基準Y座標（z=10、おっさん基準 y=-0.36 に合わせた縮尺配置）
    const roofY = oy - scale10 * 2.75;
    const backWallY = oy + scale10 * 1.15;
    const platTopY = oy + scale10 * 1.52;
    const platEdgeY = oy + scale10 * 1.96;
    const wallBotY = oy + scale10 * 2.38;

    // 1. 屋根のはり（上部）＋その上のひさし裏
    const beamH = scale10 * 0.46;
    const ceilTopY = Math.min(-180, roofY - scale10 * 1.6);
    const ceilPts = [
      [leftX, ceilTopY],
      [rightX, ceilTopY],
      [rightX, roofY - beamH],
      [leftX, roofY - beamH]
    ];
    offsetFillPoly(ctx, ceilPts, COL.SKIN, 0.14, 0, 0, 100, boil);

    const beamPts = [
      [leftX, roofY - beamH],
      [rightX, roofY - beamH],
      [rightX, roofY],
      [leftX, roofY]
    ];
    offsetFillPoly(ctx, beamPts, COL.SKIN, 0.28, 0, 3, 101, boil);
    hatchPoly(ctx, beamPts, { spacing: 9, angle: Math.PI * 0.25, alpha: 0.26, width: 1.2, boil: boil, id: 102 });
    wobbleLine(ctx, leftX, roofY, rightX, roofY, { boil: boil, id: 103, width: 3.1, amp: 1.6, stepLen: 24 });
    wobbleLine(ctx, leftX, roofY - beamH, rightX, roofY - beamH, {
      boil: boil, id: 104, width: 1.6, amp: 1.2, alpha: 0.6, stepLen: 26
    });

    // 2. 向かいのホーム奥の壁ライン（うっすら空間を仕切る）
    wobbleLine(ctx, leftX, backWallY, rightX, backWallY, {
      boil: boil, id: 105, width: 1.5, amp: 1.2, alpha: 0.45, stepLen: 28
    });

    // 3. 柱（メイン1本＋横長画面用の遠い柱）
    const pillarW = scale10 * 0.44;
    const mainPillarX = ox - scale10 * 1.68;
    const pillarPositions = [mainPillarX];
    if (viewW > scale10 * 5.2) {
      pillarPositions.push(ox + scale10 * 3.15, ox - scale10 * 4.35);
    }
    if (viewW > scale10 * 9.0) {
      pillarPositions.push(ox + scale10 * 5.8, ox - scale10 * 6.9);
    }
    for (let p = 0; p < pillarPositions.length; p++) {
      if (p === 0 && o.hideMainPillar) continue;
      drawPillarAt(ctx, pillarPositions[p], pillarW, roofY, platTopY, oy, scale10, boil, p);
    }

    // 4. 駅名標（駅名「ここ」、隣駅 ← まえ / つぎ →：スマホ縦のタイトル画面では看板と重なるため非表示）
    if (!o.hideStationSign) {
      const signW = scale10 * 2.15;
      const signH = scale10 * 0.76;
      const signX = ox - scale10 * 0.92;
      const signY = roofY + scale10 * 0.22;
      // 吊り下げ棒
      wobbleLine(ctx, signX + signW * 0.18, roofY, signX + signW * 0.18, signY, { boil: boil, id: 161, width: 2.0, amp: 0.8 });
      wobbleLine(ctx, signX + signW * 0.82, roofY, signX + signW * 0.82, signY, { boil: boil, id: 162, width: 2.0, amp: 0.8 });
      wobbleRect(ctx, signX, signY, signW, signH, {
        fill: COL.PAPER, fillDx: 2, fillDy: 2,
        boil: boil, id: 163, width: 2.4, amp: 1.2, stepLen: 16
      });
      // 下の横帯（駅名標のライン）
      const bandY = signY + signH * 0.64;
      wobbleLine(ctx, signX + 4, bandY, signX + signW - 4, bandY, {
        boil: boil, id: 168, width: 2.8, amp: 0.9, color: COL.INK, alpha: 0.85, stepLen: 16
      });
      ctx.save();
      ctx.fillStyle = COL.INK;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '900 ' + Math.round(scale10 * 0.34) + 'px ' + FONT_MINCHO;
      ctx.fillText('ここ', signX + signW * 0.5, signY + signH * 0.34);
      ctx.font = '700 ' + Math.round(scale10 * 0.145) + 'px ' + FONT_UI;
      ctx.textAlign = 'left';
      ctx.fillText('← まえ', signX + signW * 0.07, signY + signH * 0.82);
      ctx.textAlign = 'right';
      ctx.fillText('つぎ →', signX + signW * 0.93, signY + signH * 0.82);
      ctx.restore();
    }

    // 5. ベンチ（右奥・画面内に収まりクリア後のタオルもはっきり見える）
    const benchX = ox + scale10 * 0.30;
    const benchW = scale10 * 1.35;
    const benchSeatY = platTopY - scale10 * 0.30;
    const benchBackY = benchSeatY - scale10 * 0.38;
    // ベンチの背もたれ
    wobbleRect(ctx, benchX, benchBackY, benchW, scale10 * 0.20, {
      fill: COL.SKIN, fillAlpha: 0.45, fillDx: 2.5, fillDy: 2,
      boil: boil, id: 171, width: 2.0, amp: 1.1, stepLen: 16
    });
    // 座面
    wobbleRect(ctx, benchX - 4, benchSeatY, benchW + 8, scale10 * 0.12, {
      fill: COL.SKIN, fillAlpha: 0.52, fillDx: 2, fillDy: 2,
      boil: boil, id: 176, width: 2.2, amp: 1.1, stepLen: 16
    });
    // 脚と背もたれ支柱
    const legs = [benchX + benchW * 0.15, benchX + benchW * 0.85];
    for (let i = 0; i < 2; i++) {
      wobbleLine(ctx, legs[i], benchBackY + scale10 * 0.19, legs[i], platTopY + scale10 * 0.05, {
        boil: boil, id: 182 + i * 3, width: 2.4, amp: 1.0
      });
    }
    // ベンチ下のハッチ影
    const bShade = [
      [benchX + 4, benchSeatY + scale10 * 0.12],
      [benchX + benchW - 4, benchSeatY + scale10 * 0.12],
      [benchX + benchW - 8, platTopY + scale10 * 0.04],
      [benchX + 8, platTopY + scale10 * 0.04]
    ];
    hatchPoly(ctx, bShade, { spacing: 7, angle: Math.PI * 0.25, alpha: 0.28, width: 1.1, boil: boil, id: 188 });

    // クリア後：ベンチにおっさんのタオルだけが残っている
    if (o.towelOnBench) {
      drawBenchTowel(ctx, benchX + benchW * 0.48, benchSeatY + scale10 * 0.02, scale10, boil);
    }

    // 6. ホームの床・ふち・点字ブロック（墨の点々）
    const platPts = [
      [leftX, platTopY],
      [rightX, platTopY],
      [rightX, platEdgeY],
      [leftX, platEdgeY]
    ];
    offsetFillPoly(ctx, platPts, COL.SKIN, 0.22, 0, 2, 190, boil);
    wobbleLine(ctx, leftX, platTopY, rightX, platTopY, { boil: boil, id: 191, width: 1.8, amp: 1.1, alpha: 0.5, stepLen: 26 });

    // 点字ブロック帯（肌色のうっすら版ずれ＋墨の点々）
    const tenjiY = platTopY + (platEdgeY - platTopY) * 0.42;
    const tenjiH = (platEdgeY - platTopY) * 0.34;
    const tenjiPts = [
      [leftX, tenjiY],
      [rightX, tenjiY],
      [rightX, tenjiY + tenjiH],
      [leftX, tenjiY + tenjiH]
    ];
    offsetFillPoly(ctx, tenjiPts, COL.SKIN, 0.45, 2, 2, 192, boil);
    wobbleLine(ctx, leftX, tenjiY, rightX, tenjiY, { boil: boil, id: 193, width: 1.4, amp: 0.9, alpha: 0.65, stepLen: 22 });
    wobbleLine(ctx, leftX, tenjiY + tenjiH, rightX, tenjiY + tenjiH, { boil: boil, id: 194, width: 1.4, amp: 0.9, alpha: 0.65, stepLen: 22 });

    // 墨の点々（点字の突起）
    ctx.save();
    ctx.fillStyle = COL.INK;
    ctx.globalAlpha = 0.72;
    const dotStep = Math.max(9, scale10 * 0.14);
    const startDot = Math.floor(leftX / dotStep) * dotStep;
    for (let dx = startDot; dx <= rightX; dx += dotStep) {
      const idx = Math.round(dx / dotStep);
      const jx = hash(195, idx, boil) * 0.8;
      const jy = hash(196, idx, boil) * 0.7;
      ctx.beginPath();
      ctx.arc(dx + jx, tenjiY + tenjiH * 0.33 + jy, 1.5, 0, Math.PI * 2);
      ctx.arc(dx + jx * 0.6, tenjiY + tenjiH * 0.72 - jy * 0.6, 1.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // ホーム端の太い線と、その下のホーム下影（斜線ハッチ）
    wobbleLine(ctx, leftX, platEdgeY, rightX, platEdgeY, { boil: boil, id: 198, width: 3.4, amp: 1.5, stepLen: 22 });
    const wallPts = [
      [leftX, platEdgeY],
      [rightX, platEdgeY],
      [rightX, wallBotY],
      [leftX, wallBotY]
    ];
    offsetFillPoly(ctx, wallPts, COL.INK, 0.08, 0, 0, 199, boil);
    hatchPoly(ctx, wallPts, { spacing: 8, angle: Math.PI * 0.25, alpha: 0.38, width: 1.3, boil: boil, id: 200 });
    wobbleLine(ctx, leftX, wallBotY, rightX, wallBotY, { boil: boil, id: 201, width: 2.0, amp: 1.3, alpha: 0.75, stepLen: 24 });

    // 7. 手前の下端：線路（枕木と2本のレール）
    const rail1Y = wallBotY + scale10 * 0.16;
    const rail2Y = rail1Y + scale10 * 0.44;

    // 枕木（奥から手前に少し開くパース）
    const tieStep = scale10 * 0.50;
    const minTieI = Math.floor((leftX - ox) / tieStep) - 1;
    const maxTieI = Math.ceil((rightX - ox) / tieStep) + 1;
    for (let i = minTieI; i <= maxTieI; i++) {
      const tx = ox + i * tieStep;
      if (tx < -160 || tx > viewW + 160) continue;
      const persp = (tx - ox) * 0.16;
      const topX = tx;
      const botX = tx + persp;
      const tieW = scale10 * 0.13;
      const tPts = [
        [topX - tieW * 0.5, rail1Y - scale10 * 0.07],
        [topX + tieW * 0.5, rail1Y - scale10 * 0.07],
        [botX + tieW * 0.65, rail2Y + scale10 * 0.10],
        [botX - tieW * 0.65, rail2Y + scale10 * 0.10]
      ];
      const tid = i + 50;
      offsetFillPoly(ctx, tPts, COL.SKIN, 0.34, 2, 1.5, 210 + tid, boil);
      wobblePoly(ctx, tPts, { closed: true, boil: boil, id: 240 + tid * 5, width: 1.7, amp: 1.0, alpha: 0.78, stepLen: 24 });
    }

    // 2本のレール（奥と手前）
    wobbleLine(ctx, leftX, rail1Y, rightX, rail1Y, { boil: boil, id: 290, width: 3.2, amp: 1.3, stepLen: 24 });
    wobbleLine(ctx, leftX, rail1Y + 4, rightX, rail1Y + 4, { boil: boil, id: 291, width: 1.4, amp: 1.0, alpha: 0.6, stepLen: 26 });
    wobbleLine(ctx, leftX, rail2Y, rightX, rail2Y, { boil: boil, id: 292, width: 3.8, amp: 1.4, stepLen: 24 });
    wobbleLine(ctx, leftX, rail2Y + 5, rightX, rail2Y + 5, { boil: boil, id: 293, width: 1.6, amp: 1.1, alpha: 0.65, stepLen: 26 });
  }

  // クリア演出：ベンチにぽつんと残されたおっさんのタオル
  function drawBenchTowel(ctx, cx, cy, scale10, boil) {
    const w = scale10 * 0.58;
    const h = scale10 * 0.42;
    const pts = [
      [cx - w * 0.45, cy - h * 0.25],
      [cx + w * 0.35, cy - h * 0.22],
      [cx + w * 0.52, cy + h * 0.12],
      [cx + w * 0.34, cy + h * 0.85],
      [cx - w * 0.08, cy + h * 0.78],
      [cx - w * 0.16, cy + h * 0.24],
      [cx - w * 0.48, cy + h * 0.28]
    ];
    offsetFillPoly(ctx, pts, COL.PAPER, 1, 0, 0, 811, boil);
    offsetFillPoly(ctx, pts, COL.SKIN, 0.22, 2.5, 2.5, 812, boil);
    wobblePoly(ctx, pts, { closed: true, boil: boil, id: 813, width: 2.2, amp: 1.1, stepLen: 12 });
    // タオルの2本線（端）
    wobbleLine(ctx, cx - w * 0.06, cy + h * 0.6, cx + w * 0.32, cy + h * 0.65, { boil: boil, id: 818, width: 1.8, amp: 0.7 });
    wobbleLine(ctx, cx - w * 0.07, cy + h * 0.7, cx + w * 0.31, cy + h * 0.75, { boil: boil, id: 819, width: 1.4, amp: 0.7 });
  }

  // =========================================================================
  // リアルな唇（おっさんの口 & 飛んでくる投げキッス共通・描き込み多め）
  // =========================================================================
  function drawDetailedLips(ctx, x, y, size, opts) {
    const o = opts || {};
    const boil = o.boil || 0;
    const id = o.id || 500;
    const puckered = !!o.puckered; // すぼめた「ん〜」形状か
    const lick = o.lick || 0;      // 0..1 ぺろっ舌なめ
    const rot = o.rot || 0;
    const scaleX = o.scaleX || 1;
    const scaleY = o.scaleY || 1;

    ctx.save();
    ctx.translate(x, y);
    if (rot) ctx.rotate(rot);
    ctx.scale(scaleX, scaleY);

    const lw = size * (puckered ? 0.76 : 1.0);
    const lh = size * (puckered ? 0.66 : 0.48);
    const strokeScale = Math.max(0.75, Math.min(2.2, size / 28));

    if (puckered) {
      // すぼめて前に突き出した唇（ロゼット形＋放射状の縦じわ）
      const upperPts = [
        [-lw * 0.92, 0.04 * lh],
        [-lw * 0.68, -lh * 0.68],
        [-lw * 0.26, -lh * 0.92],
        [0, -lh * 0.68],
        [lw * 0.28, -lh * 0.9],
        [lw * 0.7, -lh * 0.64],
        [lw * 0.94, 0.02 * lh],
        [lw * 0.42, lh * 0.08],
        [0, -lh * 0.04],
        [-lw * 0.42, lh * 0.09]
      ];
      const lowerPts = [
        [-lw * 0.88, 0.04 * lh],
        [-lw * 0.4, lh * 0.09],
        [0, -lh * 0.03],
        [lw * 0.4, lh * 0.08],
        [lw * 0.9, 0.02 * lh],
        [lw * 0.68, lh * 0.72],
        [lw * 0.22, lh * 0.96],
        [-lw * 0.24, lh * 0.94],
        [-lw * 0.7, lh * 0.68]
      ];

      // 版ずれ口紅塗り（少しずらしてはみ出し）
      const off = Math.min(4.5, Math.max(1.8, size * 0.075));
      offsetFillPoly(ctx, upperPts, COL.LIP, 0.92, off, off * 0.65, id + 1, boil);
      offsetFillPoly(ctx, lowerPts, COL.LIP, 0.88, off * 0.85, off * 0.9, id + 2, boil);
      // 中心付近の濃い重なり（不透明度違いの重ね）
      const innerPts = [
        [-lw * 0.56, -lh * 0.35],
        [0, -lh * 0.45],
        [lw * 0.56, -lh * 0.32],
        [lw * 0.52, lh * 0.38],
        [0, lh * 0.48],
        [-lw * 0.54, lh * 0.36]
      ];
      offsetFillPoly(ctx, innerPts, COL.LIP, 0.38, 0, 0, id + 3, boil);

      // 中心のすぼめ穴（濃い墨）
      const holePts = [
        [-lw * 0.32, lh * 0.02],
        [-lw * 0.1, -lh * 0.14],
        [lw * 0.14, -lh * 0.12],
        [lw * 0.32, lh * 0.03],
        [lw * 0.12, lh * 0.18],
        [-lw * 0.14, lh * 0.16]
      ];
      offsetFillPoly(ctx, holePts, COL.INK, 0.82, 0, 0, id + 4, boil);

      // 放射状の縦じわ（12本）
      const rayCount = 12;
      for (let i = 0; i < rayCount; i++) {
        const ang = (i / rayCount) * Math.PI * 2 + 0.18;
        const r0 = 0.24 + (hash(id + 5, i, boil) + 1) * 0.06;
        const r1 = 0.78 + (hash(id + 6, i, boil) + 1) * 0.11;
        const x1 = Math.cos(ang) * lw * r0;
        const y1 = Math.sin(ang) * lh * r0;
        const x2 = Math.cos(ang) * lw * r1;
        const y2 = Math.sin(ang) * lh * r1;
        wobbleLine(ctx, x1, y1, x2, y2, {
          boil: boil, id: id + 20 + i,
          width: Math.max(0.8, 1.05 * strokeScale),
          amp: 0.65 * strokeScale,
          color: COL.INK, alpha: 0.55, stepLen: 12
        });
      }

      // 唇の輪郭（ふるえ線）
      wobblePoly(ctx, upperPts, {
        closed: true, boil: boil, id: id + 40,
        width: Math.max(1.3, 1.85 * strokeScale), amp: 0.9 * strokeScale, stepLen: 10
      });
      wobblePoly(ctx, lowerPts, {
        closed: true, boil: boil, id: id + 60,
        width: Math.max(1.3, 1.85 * strokeScale), amp: 0.9 * strokeScale, stepLen: 10
      });

      // ツヤのハイライト（紙色で短い斜線 3本）
      const hiW = Math.max(1.4, 2.2 * strokeScale);
      wobbleLine(ctx, -lw * 0.42, lh * 0.34, -lw * 0.16, lh * 0.56, {
        boil: boil, id: id + 81, width: hiW, amp: 0.5, color: COL.PAPER, alpha: 0.92, stepLen: 10
      });
      wobbleLine(ctx, lw * 0.08, lh * 0.42, lw * 0.32, lh * 0.58, {
        boil: boil, id: id + 82, width: hiW * 0.85, amp: 0.5, color: COL.PAPER, alpha: 0.88, stepLen: 10
      });
      wobbleLine(ctx, -lw * 0.36, -lh * 0.56, -lw * 0.14, -lh * 0.42, {
        boil: boil, id: id + 83, width: hiW * 0.72, amp: 0.45, color: COL.PAPER, alpha: 0.85, stepLen: 10
      });

      // 口角の影（左右）
      wobbleLine(ctx, -lw * 1.02, -lh * 0.06, -lw * 0.82, lh * 0.12, {
        boil: boil, id: id + 90, width: 1.5 * strokeScale, amp: 0.5, alpha: 0.75
      });
      wobbleLine(ctx, lw * 1.02, -lh * 0.05, lw * 0.82, lh * 0.13, {
        boil: boil, id: id + 91, width: 1.5 * strokeScale, amp: 0.5, alpha: 0.75
      });
    } else {
      // 通常のリアル唇（上唇の山＋ぽってり下唇＋縦じわ10本＋ツヤ＋口角影）
      const upperPts = [
        [-lw, 0],
        [-lw * 0.56, -lh * 0.52],
        [-lw * 0.22, -lh * 0.82],
        [0, -lh * 0.46],
        [lw * 0.24, -lh * 0.8],
        [lw * 0.58, -lh * 0.5],
        [lw, -lh * 0.02],
        [lw * 0.45, lh * 0.08],
        [0, lh * 0.12],
        [-lw * 0.45, lh * 0.07]
      ];
      const lowerPts = [
        [-lw * 0.96, 0],
        [-lw * 0.45, lh * 0.07],
        [0, lh * 0.12],
        [lw * 0.45, lh * 0.08],
        [lw * 0.96, -lh * 0.02],
        [lw * 0.62, lh * 0.76],
        [lw * 0.18, lh * 0.98],
        [-lw * 0.2, lh * 0.96],
        [-lw * 0.64, lh * 0.72]
      ];

      const off = Math.min(3.5, Math.max(1.5, size * 0.07));
      offsetFillPoly(ctx, upperPts, COL.LIP, 0.9, off, off * 0.6, id + 1, boil);
      offsetFillPoly(ctx, lowerPts, COL.LIP, 0.85, off * 0.8, off * 0.85, id + 2, boil);

      // 縦じわ（上唇5本＋下唇6本＝11本）
      for (let i = -2; i <= 2; i++) {
        const fx = (i / 2.8) * lw;
        wobbleLine(ctx, fx * 0.92, -lh * 0.55, fx, lh * 0.04, {
          boil: boil, id: id + 10 + i, width: Math.max(0.7, 0.9 * strokeScale),
          amp: 0.45, color: COL.INK, alpha: 0.5, stepLen: 10
        });
      }
      for (let i = -2.5; i <= 2.5; i += 1) {
        const fx = (i / 3.1) * lw;
        wobbleLine(ctx, fx, lh * 0.14, fx * 0.88, lh * 0.82, {
          boil: boil, id: id + 25 + Math.round(i * 2), width: Math.max(0.7, 0.95 * strokeScale),
          amp: 0.5, color: COL.INK, alpha: 0.52, stepLen: 10
        });
      }

      // 輪郭
      wobblePoly(ctx, upperPts, {
        closed: true, boil: boil, id: id + 40,
        width: Math.max(1.2, 1.65 * strokeScale), amp: 0.75 * strokeScale, stepLen: 10
      });
      wobblePoly(ctx, lowerPts, {
        closed: true, boil: boil, id: id + 60,
        width: Math.max(1.2, 1.65 * strokeScale), amp: 0.75 * strokeScale, stepLen: 10
      });
      // 上下唇の合わせ線（濃いめ）
      wobbleLine(ctx, -lw * 0.96, 0, lw * 0.96, -lh * 0.02, {
        boil: boil, id: id + 75, width: Math.max(1.4, 2.0 * strokeScale), amp: 0.6
      });

      // ツヤ（紙色 2〜3本の短い斜線）
      const hiW = Math.max(1.3, 2.0 * strokeScale);
      wobbleLine(ctx, -lw * 0.35, lh * 0.38, -lw * 0.12, lh * 0.62, {
        boil: boil, id: id + 81, width: hiW, amp: 0.4, color: COL.PAPER, alpha: 0.9
      });
      wobbleLine(ctx, lw * 0.08, lh * 0.44, lw * 0.28, lh * 0.64, {
        boil: boil, id: id + 82, width: hiW * 0.85, amp: 0.4, color: COL.PAPER, alpha: 0.88
      });
      wobbleLine(ctx, -lw * 0.28, -lh * 0.48, -lw * 0.12, -lh * 0.3, {
        boil: boil, id: id + 83, width: hiW * 0.7, amp: 0.35, color: COL.PAPER, alpha: 0.82
      });

      // 口角の影
      wobbleLine(ctx, -lw * 1.12, -lh * 0.14, -lw * 0.92, lh * 0.18, {
        boil: boil, id: id + 90, width: 1.4 * strokeScale, amp: 0.4, alpha: 0.75
      });
      wobbleLine(ctx, lw * 1.12, -lh * 0.14, lw * 0.92, lh * 0.16, {
        boil: boil, id: id + 91, width: 1.4 * strokeScale, amp: 0.4, alpha: 0.75
      });
    }

    // 「しめり気多め」ための舌なめ（ぺろっ）
    if (lick > 0.02) {
      const sweep = Math.sin(lick * Math.PI * 2) * lw * 0.55;
      const tPts = [
        [sweep - lw * 0.24, lh * 0.05],
        [sweep + lw * 0.24, lh * 0.05],
        [sweep + lw * 0.32, lh * 0.68],
        [sweep, lh * 0.92],
        [sweep - lw * 0.3, lh * 0.66]
      ];
      offsetFillPoly(ctx, tPts, COL.SKIN, 0.95, 1.5, 1.5, id + 95, boil);
      offsetFillPoly(ctx, tPts, COL.LIP, 0.45, 1, 1, id + 96, boil);
      wobblePoly(ctx, tPts, { closed: true, boil: boil, id: id + 97, width: 1.5 * strokeScale, amp: 0.6 });
      // ぬめりハイライト
      wobbleLine(ctx, sweep - lw * 0.08, lh * 0.34, sweep + lw * 0.06, lh * 0.58, {
        boil: boil, id: id + 98, width: 1.5 * strokeScale, amp: 0.3, color: COL.PAPER, alpha: 0.9
      });
    }

    ctx.restore();
  }

  // =========================================================================
  // おっさん描画（上半身・ゆるい顔・リアルな唇・表情5段階・各種リアクション）
  // =========================================================================
  function drawOssan(ctx, sx, sy, scale, boil, st) {
    // scale は z=10 の1ワールド単位のpx（通常 80〜100px 程度）
    const stage = st.stage || 0; // 0:余裕, 1:焦り, 2:汗, 3:必死, 4:最終形態
    const time = st.time || 0;
    const pose = st.pose || 'idle'; // idle / charge / throw / fistPump / coverFace / lunge / roll
    const chargeP = st.chargeProgress || 0;
    const kissType = st.kissType || 'straight';
    const isWink = !!st.isWinking;
    const isBlink = !!st.isBlinking;
    const shy = st.shyAmount || 0; // 0..1 タイトル長押し照れ
    const confused = !!st.isConfused; // 5秒無操作で「？」
    const puckered = !!st.puckered;
    const lick = st.lickPhase || 0;
    const shake = (stage >= 3 || pose === 'lunge') ? (stage >= 4 ? 2.8 : 1.5) : 0;

    const jx = shake ? Math.sin(time * 47) * shake : 0;
    const jy = shake ? Math.cos(time * 53) * shake * 0.7 : 0;
    // 呼吸のわずかな上下
    const breathe = Math.sin(time * (2.1 + stage * 0.5)) * scale * 0.03;

    ctx.save();
    ctx.translate(sx + jx, sy + jy + breathe);
    if (st.rollAngle) {
      ctx.rotate(st.rollAngle);
    }

    const strokeW = Math.max(1.5, Math.min(3.8, scale * 0.029));

    // ---- 1. 胴体（白い肌着のランニングシャツ） ----
    const torsoTop = scale * 0.42;
    const torsoBot = scale * 2.15;
    const shW = scale * 1.32;
    const waistW = scale * 1.12;

    // 腕の奥側（ベース）
    const armCol = COL.SKIN;
    drawOssanArms(ctx, scale, strokeW, boil, pose, chargeP, kissType, 'back', time);

    // ランニングシャツ本体
    const shirtPts = [
      [-shW * 0.72, torsoTop],
      [-shW * 0.34, torsoTop - scale * 0.06],
      [-shW * 0.24, torsoTop + scale * 0.44],
      [0, torsoTop + scale * 0.52],
      [shW * 0.26, torsoTop + scale * 0.42],
      [shW * 0.36, torsoTop - scale * 0.05],
      [shW * 0.74, torsoTop + scale * 0.02],
      [shW * 0.88, torsoTop + scale * 0.62],
      [waistW * 0.88, torsoBot],
      [-waistW * 0.9, torsoBot],
      [-shW * 0.86, torsoTop + scale * 0.64]
    ];

    // 胸元の肌（ランニングの襟ぐりの奥）
    const neckChestPts = [
      [-shW * 0.44, torsoTop - scale * 0.26],
      [shW * 0.44, torsoTop - scale * 0.26],
      [shW * 0.42, torsoTop + scale * 0.62],
      [-shW * 0.42, torsoTop + scale * 0.62]
    ];
    offsetFillPoly(ctx, neckChestPts, armCol, 1, 2.8, 2.2, 301, boil);

    // 白いランニングシャツ（紙色＋右端に斜線ハッチ）
    offsetFillPoly(ctx, shirtPts, COL.PAPER, 1, 0, 0, 302, boil);
    const shirtShade = [
      [shW * 0.34, torsoTop + scale * 0.05],
      [shW * 0.86, torsoTop + scale * 0.62],
      [waistW * 0.88, torsoBot],
      [waistW * 0.42, torsoBot]
    ];
    hatchPoly(ctx, shirtShade, { spacing: Math.max(5, scale * 0.08), angle: Math.PI * 0.25, alpha: 0.24, width: 1.1, boil: boil, id: 303 });
    wobblePoly(ctx, shirtPts, { closed: true, boil: boil, id: 304, width: strokeW, amp: 1.4, stepLen: 14 });
    // ランニングのしわ線2本
    wobbleLine(ctx, -waistW * 0.52, torsoTop + scale * 1.05, -waistW * 0.12, torsoTop + scale * 1.18, {
      boil: boil, id: 318, width: strokeW * 0.65, amp: 1.0, alpha: 0.55
    });
    wobbleLine(ctx, waistW * 0.18, torsoTop + scale * 1.32, waistW * 0.56, torsoTop + scale * 1.24, {
      boil: boil, id: 319, width: strokeW * 0.65, amp: 1.0, alpha: 0.55
    });

    // 胸毛（胸元から少し短い線数本）
    const chestHairs = [
      [-0.14, 0.42, -0.09, 0.50],
      [-0.04, 0.44, -0.02, 0.54],
      [0.05, 0.43, 0.09, 0.52],
      [0.14, 0.40, 0.17, 0.48],
      [-0.08, 0.35, -0.03, 0.40],
      [0.08, 0.36, 0.12, 0.42]
    ];
    for (let i = 0; i < chestHairs.length; i++) {
      const h = chestHairs[i];
      wobbleLine(ctx, h[0] * scale, torsoTop + h[1] * scale, h[2] * scale, torsoTop + h[3] * scale, {
        boil: boil, id: 320 + i, width: Math.max(1.0, strokeW * 0.58), amp: 0.8, alpha: 0.8
      });
    }

    // ---- 2. 首に巻いたタオル ----
    const towelL = [
      [-shW * 0.48, torsoTop - scale * 0.14],
      [-shW * 0.18, torsoTop - scale * 0.02],
      [-shW * 0.22, torsoTop + scale * 0.98],
      [-shW * 0.54, torsoTop + scale * 0.94]
    ];
    const towelR = [
      [shW * 0.2, torsoTop - scale * 0.02],
      [shW * 0.52, torsoTop - scale * 0.12],
      [shW * 0.56, torsoTop + scale * 0.88],
      [shW * 0.24, torsoTop + scale * 0.92]
    ];
    const towelNeck = [
      [-shW * 0.46, torsoTop - scale * 0.18],
      [shW * 0.48, torsoTop - scale * 0.16],
      [shW * 0.42, torsoTop + scale * 0.06],
      [-shW * 0.42, torsoTop + scale * 0.06]
    ];
    offsetFillPoly(ctx, towelNeck, COL.PAPER, 1, 0, 0, 330, boil);
    offsetFillPoly(ctx, towelL, COL.PAPER, 1, 0, 0, 331, boil);
    offsetFillPoly(ctx, towelL, COL.SKIN, 0.18, 2.5, 2, 332, boil);
    offsetFillPoly(ctx, towelR, COL.PAPER, 1, 0, 0, 333, boil);
    offsetFillPoly(ctx, towelR, COL.SKIN, 0.18, 2.5, 2, 334, boil);
    wobblePoly(ctx, towelNeck, { closed: true, boil: boil, id: 335, width: strokeW * 0.9, amp: 1.1 });
    wobblePoly(ctx, towelL, { closed: true, boil: boil, id: 340, width: strokeW * 0.9, amp: 1.1 });
    wobblePoly(ctx, towelR, { closed: true, boil: boil, id: 346, width: strokeW * 0.9, amp: 1.1 });
    // タオルの端の2本ライン
    wobbleLine(ctx, -shW * 0.51, torsoTop + scale * 0.78, -shW * 0.24, torsoTop + scale * 0.80, { boil: boil, id: 352, width: strokeW * 0.7 });
    wobbleLine(ctx, -shW * 0.51, torsoTop + scale * 0.85, -shW * 0.24, torsoTop + scale * 0.87, { boil: boil, id: 353, width: strokeW * 0.55 });
    wobbleLine(ctx, shW * 0.26, torsoTop + scale * 0.74, shW * 0.53, torsoTop + scale * 0.72, { boil: boil, id: 354, width: strokeW * 0.7 });
    wobbleLine(ctx, shW * 0.26, torsoTop + scale * 0.81, shW * 0.53, torsoTop + scale * 0.79, { boil: boil, id: 355, width: strokeW * 0.55 });

    // ---- 3. 頭（ゆるい輪郭・3本のバーコード毛・点々ヒゲ・表情5段階） ----
    ctx.save();
    const headY = -scale * 0.34;
    ctx.translate(0, headY);
    // 首かしげ（無操作「？」や照れ）
    let headTilt = 0;
    if (confused) headTilt = 0.22;
    else if (shy > 0) headTilt = -0.14 * shy;
    else if (pose === 'charge') headTilt = Math.sin(time * 7) * 0.04;
    if (headTilt) ctx.rotate(headTilt);

    const headRx = scale * 0.62;
    const headRy = scale * 0.78;

    // 耳（左右少しいびつ）
    const earL = makeOrganicEllipsePts(-headRx * 0.98, scale * 0.05, scale * 0.13, scale * 0.21, 8, 360, 0.09);
    const earR = makeOrganicEllipsePts(headRx * 0.99, scale * 0.08, scale * 0.14, scale * 0.2, 8, 361, 0.11);
    offsetFillPoly(ctx, earL, COL.SKIN, 1, 2.5, 2, 362, boil);
    offsetFillPoly(ctx, earR, COL.SKIN, 1, 2.5, 2, 363, boil);
    wobblePoly(ctx, earL, { closed: true, boil: boil, id: 364, width: strokeW * 0.9, amp: 1.0 });
    wobblePoly(ctx, earR, { closed: true, boil: boil, id: 372, width: strokeW * 0.9, amp: 1.0 });

    // 顔輪郭（いびつな楕円）
    const facePts = makeOrganicEllipsePts(0, 0, headRx, headRy, 18, 380, 0.075);
    offsetFillPoly(ctx, facePts, COL.SKIN, 1, 3.2, 2.6, 381, boil);
    // 右頬〜顎に斜線ハッチ影
    const faceShade = [
      [headRx * 0.35, -headRy * 0.55],
      [headRx * 1.05, -headRy * 0.2],
      [headRx * 0.95, headRy * 0.85],
      [headRx * 0.15, headRy * 1.02],
      [headRx * 0.45, headRy * 0.22]
    ];
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(facePts[0][0], facePts[0][1]);
    for (let i = 1; i < facePts.length; i++) ctx.lineTo(facePts[i][0], facePts[i][1]);
    ctx.closePath();
    ctx.clip();
    hatchPoly(ctx, faceShade, { spacing: Math.max(5, scale * 0.075), angle: Math.PI * 0.28, alpha: 0.24, width: 1.1, boil: boil, id: 382 });
    ctx.restore();

    wobblePoly(ctx, facePts, { closed: true, boil: boil, id: 385, width: strokeW, amp: 1.4, stepLen: 12 });

    // 薄い頭頂部に横に流した3本の毛＋側頭部のちょろ毛
    const hairTopY = -headRy * 0.96;
    for (let i = 0; i < 3; i++) {
      const yOff = hairTopY + i * scale * 0.07;
      const pts = [
        [-headRx * 0.52, yOff + scale * 0.14],
        [-headRx * 0.1, yOff - scale * 0.09 - i * 2],
        [headRx * 0.35, yOff - scale * 0.02],
        [headRx * 0.68, yOff + scale * 0.18]
      ];
      wobblePoly(ctx, pts, { closed: false, boil: boil, id: 410 + i * 8, width: strokeW * 0.85, amp: 1.1, stepLen: 10 });
    }
    // サイドの短い毛
    wobbleLine(ctx, -headRx * 0.92, -scale * 0.26, -headRx * 0.98, -scale * 0.04, { boil: boil, id: 435, width: strokeW * 0.85, amp: 0.9 });
    wobbleLine(ctx, -headRx * 0.88, -scale * 0.34, -headRx * 0.94, -scale * 0.12, { boil: boil, id: 436, width: strokeW * 0.7, amp: 0.9 });
    wobbleLine(ctx, headRx * 0.92, -scale * 0.24, headRx * 0.98, -scale * 0.03, { boil: boil, id: 437, width: strokeW * 0.85, amp: 0.9 });
    wobbleLine(ctx, headRx * 0.88, -scale * 0.32, headRx * 0.94, -scale * 0.11, { boil: boil, id: 438, width: strokeW * 0.7, amp: 0.9 });

    // 照れ時の横向きオフセット（タイトル長押し）
    const fShiftX = shy * headRx * 0.34;
    ctx.save();
    ctx.translate(fShiftX, 0);

    // 照れ赤面（口紅色の斜線ハッチ）
    if (shy > 0.15 || pose === 'coverFace') {
      const blushA = pose === 'coverFace' ? 0.36 : shy * 0.4;
      const blL = makeOrganicEllipsePts(-headRx * 0.42, scale * 0.16, scale * 0.16, scale * 0.09, 8, 439, 0.05);
      const blR = makeOrganicEllipsePts(headRx * 0.34, scale * 0.16, scale * 0.16, scale * 0.09, 8, 440, 0.05);
      hatchPoly(ctx, blL, { spacing: 4, angle: Math.PI * 0.3, color: COL.LIP, alpha: blushA, width: 1.3, boil: boil, id: 441 });
      hatchPoly(ctx, blR, { spacing: 4, angle: Math.PI * 0.3, color: COL.LIP, alpha: blushA, width: 1.3, boil: boil, id: 442 });
    }

    // 眉（5段階の表情描き分け）
    const eyeY = -scale * 0.08;
    const eyeSpan = scale * 0.24;
    const browY = eyeY - scale * 0.17;
    drawOssanBrows(ctx, eyeSpan, browY, scale, strokeW, stage, confused, shy, boil);

    // 目（点か短い線・まばたき・ウインク・涙目・最終形態）
    drawOssanEyes(ctx, eyeSpan, eyeY, scale, strokeW, stage, isBlink, isWink, shy, boil);

    // 鼻（ゆるい曲線＋必死/最終形態では鼻息の線）
    const nosePts = [
      [-scale * 0.02, -scale * 0.02],
      [scale * 0.05, scale * 0.13],
      [-scale * 0.04, scale * 0.18]
    ];
    wobblePoly(ctx, nosePts, { closed: false, boil: boil, id: 465, width: strokeW * 0.85, amp: 0.8 });
    if (stage >= 3) {
      // 鼻息の線（フンッ）
      const puff = 0.7 + Math.sin(time * 16) * 0.3;
      wobbleLine(ctx, -scale * 0.07, scale * 0.2, -scale * 0.18 * puff, scale * 0.31 * puff, {
        boil: boil, id: 468, width: strokeW * 0.65, amp: 0.7, alpha: 0.75
      });
      wobbleLine(ctx, scale * 0.04, scale * 0.2, scale * 0.17 * puff, scale * 0.31 * puff, {
        boil: boil, id: 469, width: strokeW * 0.65, amp: 0.7, alpha: 0.75
      });
      if (stage >= 4) {
        wobbleLine(ctx, -scale * 0.11, scale * 0.24, -scale * 0.25 * puff, scale * 0.38 * puff, {
          boil: boil, id: 470, width: strokeW * 0.55, amp: 0.8, alpha: 0.65
        });
        wobbleLine(ctx, scale * 0.08, scale * 0.24, scale * 0.24 * puff, scale * 0.38 * puff, {
          boil: boil, id: 471, width: strokeW * 0.55, amp: 0.8, alpha: 0.65
        });
      }
    }

    // ヒゲの剃り跡（点々）
    ctx.save();
    ctx.fillStyle = COL.INK;
    ctx.globalAlpha = 0.62;
    const stubble = [
      [-0.36, 0.34], [-0.28, 0.44], [-0.18, 0.54], [-0.07, 0.60], [0.05, 0.61],
      [0.17, 0.55], [0.28, 0.46], [0.36, 0.35], [-0.30, 0.28], [0.31, 0.29],
      [-0.22, 0.49], [0.21, 0.50], [-0.11, 0.52], [0.10, 0.53], [0.0, 0.56],
      [-0.38, 0.22], [0.37, 0.23], [-0.24, 0.39], [0.25, 0.40], [-0.15, 0.24], [0.15, 0.24]
    ];
    const dotR = Math.max(1.0, scale * 0.015);
    for (let i = 0; i < stubble.length; i++) {
      const s = stubble[i];
      const jdx = hash(475, i, boil) * 0.9;
      const jdy = hash(476, i, boil) * 0.9;
      ctx.beginPath();
      ctx.arc(s[0] * scale + jdx, s[1] * scale + jdy, dotR, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 汗・青筋（表情段階に応じて増加）
    if (stage >= 1) {
      drawSweatDrop(ctx, headRx * 0.72, -headRy * 0.34 + ((time * 18) % (scale * 0.14)), scale * 0.09, boil, 480);
    }
    if (stage >= 2) {
      drawSweatDrop(ctx, -headRx * 0.76, -headRy * 0.16 + ((time * 24 + 8) % (scale * 0.18)), scale * 0.10, boil, 483);
      drawSweatDrop(ctx, headRx * 0.60, -headRy * 0.56 + ((time * 20 + 4) % (scale * 0.12)), scale * 0.075, boil, 486);
      // 額の縦線（焦り）
      for (let i = 0; i < 3; i++) {
        const lx = -headRx * 0.62 + i * scale * 0.07;
        wobbleLine(ctx, lx, -headRy * 0.64, lx, -headRy * 0.38, {
          boil: boil, id: 489 + i, width: strokeW * 0.55, amp: 0.6, alpha: 0.65
        });
      }
    }
    if (stage >= 3) {
      drawSweatDrop(ctx, -headRx * 0.58, scale * 0.08 + ((time * 28) % (scale * 0.15)), scale * 0.085, boil, 493);
      drawSweatDrop(ctx, headRx * 0.78, scale * 0.02 + ((time * 30 + 6) % (scale * 0.16)), scale * 0.095, boil, 496);
    }
    if (stage >= 4) {
      // 最終形態の力みマーク（こめかみ）
      const vx = -headRx * 0.56;
      const vy = -headRy * 0.48;
      const vr = scale * 0.085;
      wobbleLine(ctx, vx - vr, vy - vr * 0.4, vx - vr * 0.2, vy - vr * 0.2, { boil: boil, id: 498, width: strokeW * 0.75, color: COL.LIP });
      wobbleLine(ctx, vx - vr * 0.2, vy - vr * 0.2, vx - vr * 0.4, vy - vr, { boil: boil, id: 499, width: strokeW * 0.75, color: COL.LIP });
      wobbleLine(ctx, vx + vr, vy + vr * 0.4, vx + vr * 0.2, vy + vr * 0.2, { boil: boil, id: 500, width: strokeW * 0.75, color: COL.LIP });
      wobbleLine(ctx, vx + vr * 0.2, vy + vr * 0.2, vx + vr * 0.4, vy + vr, { boil: boil, id: 501, width: strokeW * 0.75, color: COL.LIP });
    }

    // ---- リアルな唇（ここだけ描き込み高密度！） ----
    const mouthY = scale * 0.34;
    const lipPulse = puckered ? (1 + Math.sin(time * 14) * 0.06 + chargeP * 0.18) : 1;
    const lipSize = scale * 0.24 * lipPulse * (pose === 'lunge' ? 1.38 : 1);
    drawDetailedLips(ctx, 0, mouthY, lipSize, {
      boil: boil,
      id: 510,
      puckered: puckered || pose === 'lunge',
      lick: lick
    });

    ctx.restore(); // fShiftX
    ctx.restore(); // head

    // ---- 4. 前面の腕・手（口元に添える・投げる・ガッツポーズ・照れ顔隠し） ----
    drawOssanArms(ctx, scale, strokeW, boil, pose, chargeP, kissType, 'front', time);

    ctx.restore();
  }

  function drawOssanBrows(ctx, span, by, scale, strokeW, stage, confused, shy, boil) {
    const bw = scale * 0.16;
    if (confused) {
      // 片眉あげ
      wobbleLine(ctx, -span - bw * 0.6, by - scale * 0.06, -span + bw * 0.6, by - scale * 0.02, { boil: boil, id: 445, width: strokeW * 0.9 });
      wobbleLine(ctx, span - bw * 0.6, by + scale * 0.03, span + bw * 0.6, by - scale * 0.01, { boil: boil, id: 446, width: strokeW * 0.9 });
      return;
    }
    if (shy > 0.35) {
      // 照れて困り眉
      wobbleLine(ctx, -span - bw * 0.6, by + scale * 0.04, -span + bw * 0.6, by - scale * 0.04, { boil: boil, id: 445, width: strokeW * 0.85 });
      wobbleLine(ctx, span - bw * 0.6, by - scale * 0.04, span + bw * 0.6, by + scale * 0.04, { boil: boil, id: 446, width: strokeW * 0.85 });
      return;
    }
    if (stage === 0) {
      // 余裕のゆるアーチ眉
      wobblePoly(ctx, [[-span - bw * 0.6, by + 2], [-span, by - 4], [-span + bw * 0.6, by + 1]], { boil: boil, id: 445, width: strokeW * 0.85, amp: 0.7 });
      wobblePoly(ctx, [[span - bw * 0.6, by + 1], [span, by - 4], [span + bw * 0.6, by + 2]], { boil: boil, id: 448, width: strokeW * 0.85, amp: 0.7 });
    } else if (stage === 1) {
      // ちょっと焦り（内側が少し上がる）
      wobbleLine(ctx, -span - bw * 0.6, by + 3, -span + bw * 0.6, by - 2, { boil: boil, id: 445, width: strokeW * 0.9 });
      wobbleLine(ctx, span - bw * 0.6, by - 2, span + bw * 0.6, by + 3, { boil: boil, id: 448, width: strokeW * 0.9 });
    } else if (stage === 2) {
      // 汗（きりっと中央寄せ）
      wobbleLine(ctx, -span - bw * 0.6, by - 3, -span + bw * 0.6, by + 4, { boil: boil, id: 445, width: strokeW * 0.95 });
      wobbleLine(ctx, span - bw * 0.6, by + 4, span + bw * 0.6, by - 3, { boil: boil, id: 448, width: strokeW * 0.95 });
    } else if (stage === 3) {
      // 必死（眉が八の字）
      wobbleLine(ctx, -span - bw * 0.7, by + scale * 0.08, -span + bw * 0.65, by - scale * 0.07, { boil: boil, id: 445, width: strokeW * 1.05 });
      wobbleLine(ctx, span - bw * 0.65, by - scale * 0.07, span + bw * 0.7, by + scale * 0.08, { boil: boil, id: 448, width: strokeW * 1.05 });
    } else {
      // 最終形態（極太の鬼気迫る眉）
      wobbleLine(ctx, -span - bw * 0.75, by - scale * 0.08, -span + bw * 0.65, by + scale * 0.09, { boil: boil, id: 445, width: strokeW * 1.25 });
      wobbleLine(ctx, span - bw * 0.65, by + scale * 0.09, span + bw * 0.75, by - scale * 0.08, { boil: boil, id: 448, width: strokeW * 1.25 });
    }
  }

  function drawOssanEyes(ctx, span, ey, scale, strokeW, stage, isBlink, isWink, shy, boil) {
    const ew = scale * 0.11;
    // 左目（画面向かって左）
    if (isBlink) {
      wobbleLine(ctx, -span - ew, ey, -span + ew, ey + 1, { boil: boil, id: 452, width: strokeW * 0.9, amp: 0.6 });
    } else if (stage === 0 && shy < 0.2) {
      // 余裕：にっこり細目 or ゆるい点
      ctx.save();
      ctx.fillStyle = COL.INK;
      ctx.beginPath();
      ctx.arc(-span, ey, Math.max(2.4, scale * 0.042), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      // 下まぶたのゆるい笑い線
      wobbleLine(ctx, -span - ew * 0.7, ey + scale * 0.07, -span + ew * 0.7, ey + scale * 0.06, { boil: boil, id: 453, width: strokeW * 0.55, alpha: 0.5 });
    } else if (stage >= 4) {
      // 最終形態：見開いた白目＋小さな黒目
      const ePts = makeOrganicEllipsePts(-span, ey, scale * 0.11, scale * 0.12, 10, 452, 0.06);
      offsetFillPoly(ctx, ePts, COL.PAPER, 1, 0, 0, 453, boil);
      wobblePoly(ctx, ePts, { closed: true, boil: boil, id: 454, width: strokeW * 0.85, amp: 0.7 });
      ctx.save();
      ctx.fillStyle = COL.INK;
      ctx.beginPath();
      ctx.arc(-span, ey, Math.max(2.2, scale * 0.036), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else {
      ctx.save();
      ctx.fillStyle = COL.INK;
      ctx.beginPath();
      ctx.arc(-span, ey, Math.max(2.5, scale * (stage >= 2 ? 0.048 : 0.043)), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      if (stage === 3) {
        // 涙目（紙色の涙のたま）
        const tPts = makeOrganicEllipsePts(-span - scale * 0.03, ey + scale * 0.075, scale * 0.055, scale * 0.04, 8, 455, 0.05);
        offsetFillPoly(ctx, tPts, COL.PAPER, 0.95, 0, 0, 456, boil);
        wobblePoly(ctx, tPts, { closed: true, boil: boil, id: 457, width: strokeW * 0.55, amp: 0.4 });
      }
    }

    // 右目（ウインク対応）
    if (isWink) {
      // ばちっとウインク（＞の形）
      wobblePoly(ctx, [
        [span + ew * 0.9, ey - scale * 0.06],
        [span - ew * 0.65, ey],
        [span + ew * 0.9, ey + scale * 0.07]
      ], { closed: false, boil: boil, id: 458, width: strokeW * 1.0, amp: 0.6 });
    } else if (isBlink) {
      wobbleLine(ctx, span - ew, ey + 1, span + ew, ey, { boil: boil, id: 458, width: strokeW * 0.9, amp: 0.6 });
    } else if (stage >= 4) {
      const ePts = makeOrganicEllipsePts(span, ey, scale * 0.11, scale * 0.12, 10, 458, 0.06);
      offsetFillPoly(ctx, ePts, COL.PAPER, 1, 0, 0, 459, boil);
      wobblePoly(ctx, ePts, { closed: true, boil: boil, id: 460, width: strokeW * 0.85, amp: 0.7 });
      ctx.save();
      ctx.fillStyle = COL.INK;
      ctx.beginPath();
      ctx.arc(span, ey, Math.max(2.2, scale * 0.036), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else {
      ctx.save();
      ctx.fillStyle = COL.INK;
      ctx.beginPath();
      ctx.arc(span, ey, Math.max(2.5, scale * (stage >= 2 ? 0.048 : 0.043)), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      if (stage === 0 && shy < 0.2) {
        wobbleLine(ctx, span - ew * 0.7, ey + scale * 0.06, span + ew * 0.7, ey + scale * 0.07, { boil: boil, id: 460, width: strokeW * 0.55, alpha: 0.5 });
      }
      if (stage === 3) {
        const tPts = makeOrganicEllipsePts(span + scale * 0.03, ey + scale * 0.075, scale * 0.055, scale * 0.04, 8, 461, 0.05);
        offsetFillPoly(ctx, tPts, COL.PAPER, 0.95, 0, 0, 462, boil);
        wobblePoly(ctx, tPts, { closed: true, boil: boil, id: 463, width: strokeW * 0.55, amp: 0.4 });
      }
    }
  }

  function drawSweatDrop(ctx, x, y, r, boil, id) {
    const pts = [
      [x, y - r * 1.4],
      [x + r * 0.75, y + r * 0.2],
      [x + r * 0.45, y + r * 0.95],
      [x, y + r * 1.15],
      [x - r * 0.45, y + r * 0.95],
      [x - r * 0.75, y + r * 0.2]
    ];
    offsetFillPoly(ctx, pts, COL.PAPER, 0.95, 0, 0, id, boil);
    wobblePoly(ctx, pts, { closed: true, boil: boil, id: id + 1, width: 1.4, amp: 0.5 });
  }

  // おっさんの腕と手
  function drawOssanArms(ctx, scale, strokeW, boil, pose, chargeP, kissType, layer, time) {
    const shY = scale * 0.58;
    const shX = scale * 0.98;

    function drawArmLimb(x1, y1, x2, y2, handR, id, openPalm) {
      const dx = x2 - x1;
      const dy = y2 - y1;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const w1 = scale * 0.19;
      const w2 = scale * 0.15;
      const pts = [
        [x1 + nx * w1, y1 + ny * w1],
        [x2 + nx * w2, y2 + ny * w2],
        [x2 - nx * w2, y2 - ny * w2],
        [x1 - nx * w1, y1 - ny * w1]
      ];
      offsetFillPoly(ctx, pts, COL.SKIN, 1, 2.5, 2, id, boil);
      wobblePoly(ctx, pts, { closed: true, boil: boil, id: id + 1, width: strokeW * 0.92, amp: 1.2 });

      // 手（ゆるいミトン／開いた掌）
      const hPts = makeOrganicEllipsePts(x2, y2, handR, handR * (openPalm ? 1.15 : 0.92), 10, id + 6, 0.08);
      offsetFillPoly(ctx, hPts, COL.SKIN, 1, 2.0, 1.8, id + 7, boil);
      wobblePoly(ctx, hPts, { closed: true, boil: boil, id: id + 8, width: strokeW * 0.9, amp: 1.0 });
    }

    if (layer === 'back') {
      // だらんとした待機腕（ポーズに応じて片側または両側）
      const rightIdle = (pose === 'idle');
      const leftIdle = (pose === 'idle' || ((pose === 'charge' || pose === 'throw') && kissType !== 'both'));
      if (leftIdle) {
        drawArmLimb(-shX, shY, -shX * 1.12, scale * 1.95, scale * 0.19, 540, false);
      }
      if (rightIdle) {
        drawArmLimb(shX, shY, shX * 1.14, scale * 1.92, scale * 0.19, 555, false);
      }
      return;
    }

    // layer === 'front'
    if (pose === 'charge') {
      // 右手を口元に当てる（両手投げなら両手）
      const wob = Math.sin(time * 12) * scale * 0.03;
      drawArmLimb(shX, shY, scale * 0.28 + wob, scale * 0.14 - chargeP * scale * 0.05, scale * 0.21, 570, true);
      if (kissType === 'both') {
        drawArmLimb(-shX, shY, -scale * 0.28 - wob, scale * 0.14 - chargeP * scale * 0.05, scale * 0.21, 585, true);
      }
    } else if (pose === 'throw') {
      // 腕を前方へ大きく振る！
      drawArmLimb(shX, shY, scale * 0.72, scale * 0.04, scale * 0.26, 600, true);
      // 振り抜き運動線
      wobbleLine(ctx, scale * 0.42, -scale * 0.12, scale * 0.95, -scale * 0.26, { boil: boil, id: 615, width: 1.8, amp: 0.9 });
      wobbleLine(ctx, scale * 0.52, scale * 0.26, scale * 1.04, scale * 0.22, { boil: boil, id: 616, width: 1.6, amp: 0.9 });
      if (kissType === 'both') {
        drawArmLimb(-shX, shY, -scale * 0.72, scale * 0.04, scale * 0.26, 620, true);
        wobbleLine(ctx, -scale * 0.42, -scale * 0.12, -scale * 0.95, -scale * 0.26, { boil: boil, id: 635, width: 1.8, amp: 0.9 });
      }
    } else if (pose === 'fistPump') {
      // 命中時：嬉しそうに小さくガッツポーズ
      drawArmLimb(-shX, shY, -shX * 1.08, scale * 1.82, scale * 0.18, 640, false);
      drawArmLimb(shX, shY, scale * 0.76, scale * 0.24, scale * 0.21, 655, false);
      // 小さな喜びマーク（ぱっ）
      wobbleLine(ctx, scale * 0.96, scale * 0.02, scale * 1.12, -scale * 0.08, { boil: boil, id: 668, width: 1.9 });
      wobbleLine(ctx, scale * 1.04, scale * 0.22, scale * 1.22, scale * 0.20, { boil: boil, id: 669, width: 1.9 });
      wobbleLine(ctx, scale * 0.96, scale * 0.42, scale * 1.12, scale * 0.50, { boil: boil, id: 670, width: 1.9 });
    } else if (pose === 'coverFace') {
      // 小ネタ：自分の投げキッスに照れて顔を手で覆う
      drawArmLimb(-shX, shY, -scale * 0.22, -scale * 0.26, scale * 0.24, 672, true);
      drawArmLimb(shX, shY, scale * 0.22, -scale * 0.26, scale * 0.24, 686, true);
    } else if (pose === 'lunge') {
      // 最終形態：両手を広げて本人ごと突撃
      drawArmLimb(-shX, shY, -shX * 1.38, -scale * 0.12, scale * 0.25, 700, true);
      drawArmLimb(shX, shY, shX * 1.38, -scale * 0.12, scale * 0.25, 715, true);
    }
  }

  // =========================================================================
  // 飛んでくる投げキッス（リアルな唇単体＋少女マンガ風効果線＋手描きハート2〜3個）
  // =========================================================================
  function drawFlyingKiss(ctx, x, y, radius, boil, k) {
    const id = (k.id || 1) * 31;
    const size = Math.max(8, radius);

    ctx.save();
    ctx.translate(x, y);

    // 1. 後ろに少女マンガ風の効果線（放射状の細い線、キラキラ/光のにじみ禁止）
    const rayCount = k.type === 'wet' ? 14 : 11;
    const innerR = size * 0.85;
    const outerR = size * (1.75 + Math.sin((k.age || 0) * 14) * 0.12);
    for (let i = 0; i < rayCount; i++) {
      const ang = (i / rayCount) * Math.PI * 2 + (k.rot || 0) * 0.4;
      const r0 = innerR * (0.9 + (hash(id + 1, i, boil) + 1) * 0.12);
      const r1 = outerR * (0.8 + (hash(id + 2, i, boil) + 1) * 0.22);
      wobbleLine(ctx, Math.cos(ang) * r0, Math.sin(ang) * r0, Math.cos(ang) * r1, Math.sin(ang) * r1, {
        boil: boil,
        id: id + 10 + i,
        width: Math.max(0.9, Math.min(2.4, size * 0.032)),
        amp: Math.max(0.6, size * 0.02),
        color: i % 3 === 0 ? COL.LIP : COL.INK,
        alpha: 0.68,
        stepLen: 16
      });
    }

    // 2. 小さな手描きハート 2〜3個
    const heartCount = (k.id % 2 === 0) ? 3 : 2;
    for (let h = 0; h < heartCount; h++) {
      const ang = -Math.PI * 0.72 + h * 1.15 + Math.sin((k.age || 0) * 6 + h) * 0.15;
      const dist = size * (1.18 + (h % 2) * 0.26);
      const hx = Math.cos(ang) * dist;
      const hy = Math.sin(ang) * dist;
      drawHandHeart(ctx, hx, hy, Math.max(5, size * 0.22), boil, id + 50 + h * 7);
    }

    // 3. しめり気多め：しずくを落としながら飛ぶ
    if (k.type === 'wet') {
      for (let d = 0; d < 4; d++) {
        const phase = ((k.age || 0) * 2.4 + d * 0.27) % 1;
        const dx = (d - 1.5) * size * 0.34;
        const dy = size * 0.45 + phase * size * 1.35;
        const dr = Math.max(2.5, size * 0.11 * (1 - phase * 0.35));
        drawSweatDrop(ctx, dx, dy, dr, boil, id + 80 + d * 3);
      }
    }

    // 4. 唇本体（リアルなすぼめ唇）
    drawDetailedLips(ctx, 0, 0, size, {
      boil: boil,
      id: id + 100,
      puckered: true,
      rot: (k.tilt || 0) + Math.sin((k.age || 0) * 9) * 0.08
    });

    ctx.restore();
  }

  function drawHandHeart(ctx, x, y, r, boil, id) {
    const pts = [
      [x, y + r * 0.95],
      [x - r * 0.95, y - r * 0.05],
      [x - r * 0.75, y - r * 0.78],
      [x - r * 0.15, y - r * 0.65],
      [x, y - r * 0.25],
      [x + r * 0.18, y - r * 0.68],
      [x + r * 0.78, y - r * 0.75],
      [x + r * 0.95, y - r * 0.02]
    ];
    offsetFillPoly(ctx, pts, COL.LIP, 0.85, 1.5, 1.2, id, boil);
    wobblePoly(ctx, pts, { closed: true, boil: boil, id: id + 1, width: Math.max(1.1, r * 0.16), amp: 0.7 });
  }

  // =========================================================================
  // 画面に残るキスマーク（本物の口紅転写風：上唇・下唇のふくらみ、横長のすき間、
  // 1〜2pxの不規則放射状縦じわ、かすれた途切れふち、塗りムラ、少し傾き）
  // =========================================================================
  const kissStampCache = new Map();

  function traceUpperLip(g, lw, lh, asym) {
    const aL = 1 + asym * 0.06;
    const aR = 1 - asym * 0.05;
    g.beginPath();
    g.moveTo(-lw * 0.98, -lh * 0.04);
    g.bezierCurveTo(
      -lw * 0.72, -lh * 0.44 * aL,
      -lw * 0.52, -lh * 0.90 * aL,
      -lw * 0.28, -lh * 0.87 * aL
    );
    g.bezierCurveTo(
      -lw * 0.13, -lh * 0.85 * aL,
      -lw * 0.06, -lh * 0.48,
      0, -lh * 0.45
    );
    g.bezierCurveTo(
      lw * 0.06, -lh * 0.48,
      lw * 0.13, -lh * 0.84 * aR,
      lw * 0.29, -lh * 0.86 * aR
    );
    g.bezierCurveTo(
      lw * 0.53, -lh * 0.88 * aR,
      lw * 0.73, -lh * 0.42 * aR,
      lw * 0.98, -lh * 0.03
    );
    // 真ん中に横長のすき間を作る上唇の内側ライン
    g.bezierCurveTo(
      lw * 0.58, -lh * 0.17,
      lw * 0.22, -lh * 0.19,
      0, -lh * 0.16
    );
    g.bezierCurveTo(
      -lw * 0.22, -lh * 0.19,
      -lw * 0.58, -lh * 0.17,
      -lw * 0.98, -lh * 0.04
    );
    g.closePath();
  }

  function traceLowerLip(g, lw, lh, asym) {
    const aL = 1 - asym * 0.04;
    const aR = 1 + asym * 0.05;
    g.beginPath();
    g.moveTo(-lw * 0.87, lh * 0.07);
    // すき間の下縁
    g.bezierCurveTo(
      -lw * 0.48, lh * 0.18,
      -lw * 0.18, lh * 0.21,
      0, lh * 0.19
    );
    g.bezierCurveTo(
      lw * 0.18, lh * 0.21,
      lw * 0.48, lh * 0.18,
      lw * 0.87, lh * 0.06
    );
    // ぽってり下唇の2つのふくらみ（中央にわずかなへこみ）
    g.bezierCurveTo(
      lw * 0.76, lh * 0.58 * aR,
      lw * 0.48, lh * 0.97 * aR,
      lw * 0.16, lh * 0.96 * aR
    );
    g.bezierCurveTo(
      lw * 0.05, lh * 0.95,
      -lw * 0.05, lh * 0.95,
      -lw * 0.16, lh * 0.97 * aL
    );
    g.bezierCurveTo(
      -lw * 0.48, lh * 0.98 * aL,
      -lw * 0.76, lh * 0.58 * aL,
      -lw * 0.87, lh * 0.07
    );
    g.closePath();
  }

  function getKissStamp(lw, lh, id) {
    const key = id + '_' + Math.round(lw * 2);
    if (kissStampCache.has(key)) return kissStampCache.get(key);

    const pad = Math.max(10, Math.ceil(lw * 0.16));
    const logicalW = Math.ceil((lw + pad) * 2);
    const logicalH = Math.ceil((lh + pad) * 2);
    const dpr = Math.min(2, (global.devicePixelRatio || 1));

    const c = document.createElement('canvas');
    c.width = Math.max(4, Math.ceil(logicalW * dpr));
    c.height = Math.max(4, Math.ceil(logicalH * dpr));
    const g = c.getContext('2d');
    g.scale(dpr, dpr);
    g.translate(logicalW * 0.5, logicalH * 0.5);

    // 決定論的乱数（マークIDごとに固有のしわ・ムラ・かすれ）
    let seed = ((id * 2654435761) ^ 0x5bd1e995) | 0;
    function rnd() {
      seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
      return (seed >>> 0) / 4294967296;
    }
    const asym = (rnd() - 0.5) * 1.4;

    function fillMottledLip(traceFn, isUpper) {
      g.save();
      traceFn(g, lw, lh, asym);
      g.clip();

      // 下地の薄い口紅層（場所によって薄いムラのベース）
      g.fillStyle = COL.LIP;
      g.globalAlpha = 0.44 + rnd() * 0.08;
      g.fillRect(-lw - pad, -lh - pad, logicalW, logicalH);

      // ふくらみ中心に濃い口紅のムラを重ねる（不規則な楕円パッチ）
      const patchCount = 8;
      for (let i = 0; i < patchCount; i++) {
        const px = (rnd() * 1.5 - 0.75) * lw;
        const py = isUpper
          ? (-lh * (0.24 + rnd() * 0.52))
          : (lh * (0.26 + rnd() * 0.58));
        const rx = lw * (0.18 + rnd() * 0.28);
        const ry = lh * (0.16 + rnd() * 0.26);
        g.save();
        g.translate(px, py);
        g.rotate((rnd() - 0.5) * 0.7);
        g.globalAlpha = 0.18 + rnd() * 0.24;
        g.beginPath();
        g.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        g.fill();
        g.restore();
      }

      // 左右のふくらみに少し濃い圧着部
      const lobes = isUpper
        ? [[-lw * 0.30, -lh * 0.48], [lw * 0.30, -lh * 0.46]]
        : [[-lw * 0.26, lh * 0.54], [lw * 0.26, lh * 0.56]];
      for (let i = 0; i < lobes.length; i++) {
        g.save();
        g.translate(lobes[i][0] + (rnd() - 0.5) * lw * 0.08, lobes[i][1] + (rnd() - 0.5) * lh * 0.08);
        g.globalAlpha = 0.26 + rnd() * 0.14;
        g.beginPath();
        g.ellipse(0, 0, lw * 0.28, lh * 0.26, 0, 0, Math.PI * 2);
        g.fill();
        g.restore();
      }
      g.restore();
    }

    // 1. 上唇・下唇のムラ塗り
    fillMottledLip(traceUpperLip, true);
    fillMottledLip(traceLowerLip, false);

    // 2. 細かい縦じわ（1〜2px、不規則な間隔と長さ、中心から外側へ少し放射状）を destination-out で抜く
    g.save();
    g.globalCompositeOperation = 'destination-out';
    g.lineCap = 'round';

    const fineScale = lw < 26 ? 0.62 : 1.0;

    function carveRadialCreases(isUpper) {
      const count = Math.round(Math.max(10, Math.min(28, lw * 0.26)));
      // 不規則間隔の u 配列を生成
      const weights = [];
      let totalW = 0;
      for (let i = 0; i <= count; i++) {
        const w = 0.42 + rnd() * 1.25;
        weights.push(w);
        totalW += w;
      }
      let acc = 0;
      for (let i = 0; i < count; i++) {
        acc += weights[i];
        const u = -0.88 + (acc / totalW) * 1.76; // -0.88 .. +0.88
        const absU = Math.abs(u);

        // 内側（口の中央寄り）から外側へ少し放射状に広がる
        const xInner = u * lw * (isUpper ? 0.78 : 0.74);
        const xOuter = u * lw * (isUpper ? 0.98 : 0.94) + u * absU * lw * 0.05;

        const yInnerBase = isUpper
          ? -lh * (0.16 * (1 - absU * absU * 0.65))
          : lh * (0.19 * (1 - absU * absU * 0.58));
        const lipSpan = isUpper
          ? lh * (0.76 * (1 - absU * absU * 0.68))
          : lh * (0.82 * (1 - absU * absU * 0.66));
        const yOuterBase = isUpper ? (yInnerBase - lipSpan) : (yInnerBase + lipSpan);

        // 不規則な開始・終了位置（途中で止まったり、外縁まで抜けたり）
        const t0 = rnd() < 0.55 ? (rnd() * 0.14) : (0.16 + rnd() * 0.28);
        const t1 = Math.min(1.12, t0 + 0.36 + rnd() * 0.68);

        const sx = xInner + (xOuter - xInner) * t0;
        const sy = yInnerBase + (yOuterBase - yInnerBase) * t0;
        const ex = xInner + (xOuter - xInner) * t1;
        const ey = yInnerBase + (yOuterBase - yInnerBase) * t1;
        const mx = (sx + ex) * 0.5 + (rnd() - 0.5) * lw * 0.04;
        const my = (sy + ey) * 0.5 + (rnd() - 0.5) * lh * 0.04;

        g.lineWidth = (0.95 + rnd() * 1.05) * fineScale; // 1〜2px
        g.globalAlpha = 0.42 + rnd() * 0.48;
        g.strokeStyle = COL.INK;
        g.beginPath();
        g.moveTo(sx, sy);
        g.quadraticCurveTo(mx, my, ex, ey);
        g.stroke();
      }
    }

    carveRadialCreases(true);
    carveRadialCreases(false);

    // 3. 塗りムラの薄い抜きパッチ（不規則な小さなむら群で自然な転写ムラを作る）
    for (let i = 0; i < 18; i++) {
      const bx = (rnd() * 1.65 - 0.825) * lw;
      const by = (rnd() < 0.5 ? -1 : 1) * lh * (0.24 + rnd() * 0.58);
      const radX = lw * (0.025 + rnd() * 0.055);
      const radY = lh * (0.035 + rnd() * 0.075);
      g.globalAlpha = 0.14 + rnd() * 0.18;
      g.fillStyle = COL.INK;
      g.beginPath();
      g.ellipse(bx, by, radX, radY, (rnd() - 0.5) * 1.2, 0, Math.PI * 2);
      g.fill();
    }

    // 4. ふちのかすれ（外縁・内縁を途切れ途切れに削る）
    function frayContour(yFn, isUpper, steps) {
      let skipRun = 0;
      for (let i = 0; i <= steps; i++) {
        if (skipRun > 0) { skipRun--; continue; }
        if (rnd() < 0.14) { skipRun = 2 + Math.floor(rnd() * 4); continue; }
        const u = -0.96 + (i / steps) * 1.92;
        const px = u * lw * (isUpper ? 0.97 : 0.86);
        const py = yFn(u);
        const rad = (1.1 + rnd() * 2.4) * Math.max(0.55, Math.min(1.5, lw / 68));
        g.globalAlpha = 0.42 + rnd() * 0.52;
        g.beginPath();
        g.ellipse(
          px + (rnd() - 0.5) * rad * 1.4,
          py + (rnd() - 0.5) * rad * 1.4,
          rad * (0.7 + rnd() * 0.9),
          rad * (0.5 + rnd() * 0.7),
          rnd() * Math.PI, 0, Math.PI * 2
        );
        g.fill();
      }
    }

    const fraySteps = Math.round(Math.max(28, Math.min(72, lw * 0.72)));
    // 上唇の外縁・内縁を途切れ途切れにかすれさせる
    frayContour(function (u) {
      const a = Math.abs(u);
      return -lh * (0.45 + 0.42 * Math.sin(Math.min(1, a * 1.38) * Math.PI * 0.78) * (1 - a * 0.25)) * (1 - a * a * 0.75);
    }, true, fraySteps);
    frayContour(function (u) {
      return -lh * (0.16 * (1 - u * u * 0.72));
    }, true, Math.round(fraySteps * 0.75));
    // 下唇の外縁・内縁
    frayContour(function (u) {
      return lh * (0.96 * Math.sqrt(Math.max(0.02, 1 - u * u * 0.96)));
    }, false, fraySteps);
    frayContour(function (u) {
      return lh * (0.19 * (1 - u * u * 0.65));
    }, false, Math.round(fraySteps * 0.75));

    // 唇内部の細かい乾き点々
    const grainCount = Math.round(Math.max(30, Math.min(140, lw * 1.3)));
    for (let i = 0; i < grainCount; i++) {
      const gx = (rnd() * 1.9 - 0.95) * lw;
      const gy = (rnd() * 1.9 - 0.95) * lh;
      const gr = (0.55 + rnd() * 1.1) * fineScale;
      g.globalAlpha = 0.20 + rnd() * 0.36;
      g.beginPath();
      g.arc(gx, gy, gr, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();

    // 5. 外縁にほんのわずかな口紅のかすれ飛び点（輪郭線は引かず、押し跡の滲み粒だけ）
    g.save();
    g.fillStyle = COL.LIP;
    const speckCount = Math.round(Math.max(18, Math.min(64, lw * 0.55)));
    for (let i = 0; i < speckCount; i++) {
      const isUp = rnd() < 0.5;
      const u = (rnd() * 1.84 - 0.92);
      const a = Math.abs(u);
      const bx = u * lw * (isUp ? 0.95 : 0.85);
      const by = isUp
        ? -lh * (0.82 * Math.sqrt(Math.max(0.04, 1 - a * a * 0.92))) - (1 + rnd() * 3.2) * fineScale
        : lh * (0.94 * Math.sqrt(Math.max(0.04, 1 - a * a * 0.94))) + (1 + rnd() * 3.2) * fineScale;
      g.globalAlpha = 0.25 + rnd() * 0.38;
      g.beginPath();
      g.arc(bx + (rnd() - 0.5) * 3, by, (0.65 + rnd() * 1.15) * fineScale, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();

    if (kissStampCache.size > 40) {
      const firstKey = kissStampCache.keys().next().value;
      kissStampCache.delete(firstKey);
    }
    const entry = { canvas: c, w: logicalW, h: logicalH };
    kissStampCache.set(key, entry);
    return entry;
  }

  function drawKissMark(ctx, mark, boil) {
    const x = mark.x;
    const y = mark.y;
    const r = mark.size;
    const rot = mark.rot;
    const id = mark.id || 900;
    const alpha = mark.alpha != null ? mark.alpha : 0.75;

    const lw = r;
    const lh = r * 0.58;
    const stamp = getKissStamp(lw, lh, id);

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.globalAlpha = alpha;
    ctx.drawImage(stamp.canvas, -stamp.w * 0.5, -stamp.h * 0.5, stamp.w, stamp.h);
    ctx.restore();
  }

  // =========================================================================
  // 電車（逃げ切り時：墨線の車両・左から右へ去っていく・最後尾の窓からおっさんの手と唇）
  // =========================================================================
  function getTailWindowRect(viewW, viewH, trainLeftX) {
    const carH = Math.min(viewH * 0.66, 520);
    const topY = viewH * 0.5 - carH * 0.50;
    const carW = Math.max(viewW * 0.80, 420);
    const carCount = 3;
    const gap = 14;
    const totalLen = carCount * carW + (carCount - 1) * gap;
    const pad = 22;
    const slotCount = 4;
    const slotW = (carW - pad * 2) / slotCount;
    const wX = trainLeftX + pad + 6;
    const wY = topY + carH * 0.16;
    const wW = slotW - 12;
    const wH = carH * 0.34;
    // 最後尾の窓が画面右端に見えている状態での露出幅
    const peekShowW = Math.min(pad + slotW + 24, Math.max(145, viewW * 0.38));
    // 最後尾の窓から突き出す唇の中心位置（横長PCでもおっさんの顔から離れないよう unit 基準で配置）
    const unit = Math.min(wW * 0.55, wH * 0.48, 66);
    const headCx = wX + Math.min(wW * 0.68, Math.max(wW * 0.44, unit * 1.18));
    const lipX = headCx - unit * 0.44;
    const lipY = wY + wH * 0.44;
    return {
      x: wX,
      y: wY,
      w: wW,
      h: wH,
      headCx: headCx,
      lipX: lipX,
      lipY: lipY,
      carW: carW,
      carH: carH,
      topY: topY,
      gap: gap,
      carCount: carCount,
      totalLen: totalLen,
      peekShowW: peekShowW
    };
  }

  function drawWindowOssanPeek(ctx, wX, wY, wW, wH, peekP, throwP, boil, time) {
    const p = Math.max(0, Math.min(1, peekP));
    if (p <= 0.01) return;
    const ease = 1 - Math.pow(1 - p, 3);
    const unit = Math.min(wW * 0.55, wH * 0.48, 66);

    // 窓枠の上半分の奥におっさんの顔の一部を少しクリップして描く
    ctx.save();
    ctx.beginPath();
    ctx.rect(wX - unit * 0.7, wY - unit * 0.3, wW + unit * 0.7, wH + unit * 0.5);
    ctx.clip();

    // 開いた窓のサッシ線（下へスライドさせた感じ）
    const sashY = wY + wH * 0.66;
    wobbleLine(ctx, wX + 2, sashY, wX + wW - 2, sashY, {
      boil: boil, id: 831, width: 2.2, amp: 0.8
    });

    const slideX = (1 - ease) * unit * 0.85;
    const baseHeadCx = wX + Math.min(wW * 0.68, Math.max(wW * 0.44, unit * 1.18));
    const headCx = baseHeadCx + slideX;
    const headCy = wY + wH * 0.44;

    // 窓の奥からのぞくおっさんの横顔の一部（輪郭・3本毛・点目）
    const facePts = makeOrganicEllipsePts(headCx, headCy, unit * 0.52, unit * 0.64, 14, 832, 0.06);
    offsetFillPoly(ctx, facePts, COL.SKIN, 1, 2.2, 1.8, 833, boil);
    wobblePoly(ctx, facePts, { closed: true, boil: boil, id: 834, width: 2.2, amp: 1.0, stepLen: 12 });
    // ちょろっと3本毛
    for (let i = 0; i < 3; i++) {
      const hy = headCy - unit * 0.58 + i * 4.5;
      wobbleLine(ctx, headCx - unit * 0.25, hy + 4, headCx + unit * 0.28, hy - 3, {
        boil: boil, id: 836 + i, width: 1.7, amp: 0.7
      });
    }
    // 細めた点目（左向き）
    ctx.fillStyle = COL.INK;
    ctx.beginPath();
    ctx.arc(headCx - unit * 0.20, headCy - unit * 0.14, Math.max(2.2, unit * 0.055), 0, Math.PI * 2);
    ctx.fill();

    // 窓から突き出したリアルな唇（すぼめ唇・顔の前方に密着）
    const lipX = headCx - unit * 0.44;
    const lipY = wY + wH * 0.44;
    const lipPulse = 1 + Math.sin((time || 0) * 12) * 0.05;
    const lipSize = Math.max(16, Math.min(34, unit * 0.44)) * lipPulse;
    drawDetailedLips(ctx, lipX, lipY, lipSize, {
      boil: boil,
      id: 842,
      puckered: true
    });

    // 窓から突き出したおっさんの手（口元に添えて投げキッスを送り出す）
    const th = Math.max(0, Math.min(1, throwP || 0));
    const handX = lipX - unit * (0.28 + th * 0.34);
    const handY = lipY + unit * (0.36 - th * 0.14);
    const wristX = headCx - unit * 0.12;
    const wristY = wY + wH * 0.76;

    // 腕〜手首
    const armPts = [
      [wristX - unit * 0.12, wristY - unit * 0.12],
      [handX + unit * 0.10, handY - unit * 0.08],
      [handX + unit * 0.14, handY + unit * 0.16],
      [wristX + unit * 0.14, wristY + unit * 0.12]
    ];
    offsetFillPoly(ctx, armPts, COL.SKIN, 1, 2, 1.5, 848, boil);
    wobblePoly(ctx, armPts, { closed: true, boil: boil, id: 849, width: 2.1, amp: 0.9 });

    // 開いた掌＋指（投げキッスの手）
    const palmPts = [
      [handX + unit * 0.12, handY + unit * 0.18],
      [handX - unit * 0.24, handY + unit * 0.06],
      [handX - unit * 0.34, handY - unit * 0.14],
      [handX - unit * 0.16, handY - unit * 0.26],
      [handX + unit * 0.06, handY - unit * 0.22],
      [handX + unit * 0.22, handY - unit * 0.06]
    ];
    offsetFillPoly(ctx, palmPts, COL.SKIN, 1, 2, 1.6, 852, boil);
    wobblePoly(ctx, palmPts, { closed: true, boil: boil, id: 853, width: 2.1, amp: 0.9, stepLen: 10 });
    // 指の区切り線2本
    wobbleLine(ctx, handX - unit * 0.16, handY - unit * 0.22, handX - unit * 0.04, handY - unit * 0.02, {
      boil: boil, id: 858, width: 1.4, amp: 0.5
    });
    wobbleLine(ctx, handX - unit * 0.28, handY - unit * 0.09, handX - unit * 0.08, handY + unit * 0.04, {
      boil: boil, id: 859, width: 1.4, amp: 0.5
    });

    // 投げた瞬間の振り払い線
    if (th > 0.05 && th < 0.95) {
      wobbleLine(ctx, handX - unit * 0.42, handY - unit * 0.20, handX - unit * 0.66, handY - unit * 0.28, {
        boil: boil, id: 860, width: 1.8, amp: 0.7, alpha: 1 - th
      });
      wobbleLine(ctx, handX - unit * 0.40, handY + unit * 0.04, handX - unit * 0.64, handY + unit * 0.08, {
        boil: boil, id: 861, width: 1.6, amp: 0.7, alpha: 1 - th
      });
    }

    ctx.restore();
  }

  function drawTrain(ctx, viewW, viewH, trainLeftX, boil, opts) {
    // trainLeftX: 最後尾（左端）のX位置（左から右へ去っていく）
    const o = opts || {};
    const m = getTailWindowRect(viewW, viewH, trainLeftX);
    const carH = m.carH;
    const topY = m.topY;
    const carW = m.carW;
    const carCount = m.carCount;
    const gap = m.gap;

    for (let c = 0; c < carCount; c++) {
      const x = trainLeftX + c * (carW + gap);
      if (x > viewW + 60 || x + carW < -60) continue;

      // 車両本体（紙色で後ろを完全に隠す）
      const bodyPts = [
        [x, topY],
        [x + carW, topY],
        [x + carW, topY + carH],
        [x, topY + carH]
      ];
      offsetFillPoly(ctx, bodyPts, COL.PAPER, 1, 0, 0, 740 + c, boil);

      // 車両下部の影（斜線ハッチ）
      const underPts = [
        [x, topY + carH * 0.84],
        [x + carW, topY + carH * 0.84],
        [x + carW, topY + carH],
        [x, topY + carH]
      ];
      hatchPoly(ctx, underPts, { spacing: 7, angle: Math.PI * 0.25, alpha: 0.35, width: 1.4, boil: boil, id: 745 + c });

      // ライン帯（肌色＋墨枠）
      const bandY = topY + carH * 0.58;
      const bandH = carH * 0.09;
      wobbleRect(ctx, x + 2, bandY, carW - 4, bandH, {
        fill: COL.SKIN, fillAlpha: 0.72, fillDx: 0, fillDy: 2,
        boil: boil, id: 750 + c * 5, width: 2.2, amp: 1.2, stepLen: 26
      });

      // 窓とドアを並べる
      const slotCount = 4;
      const pad = 22;
      const slotW = (carW - pad * 2) / slotCount;
      for (let s = 0; s < slotCount; s++) {
        const sx = x + pad + s * slotW;
        if (s === 1 || s === 3) {
          // ドア
          const dW = slotW * 0.76;
          const dX = sx + slotW * 0.12;
          const dY = topY + carH * 0.12;
          const dH = carH * 0.72;
          wobbleRect(ctx, dX, dY, dW, dH, { boil: boil, id: 760 + c * 20 + s * 4, width: 2.2, amp: 1.0, stepLen: 22 });
          wobbleLine(ctx, dX + dW * 0.5, dY, dX + dW * 0.5, dY + dH, { boil: boil, id: 762 + c * 20 + s * 4, width: 1.8, amp: 0.9, stepLen: 24 });
          // ドア窓
          const dwH = carH * 0.28;
          wobbleRect(ctx, dX + 8, dY + 14, dW * 0.5 - 12, dwH, { fill: COL.INK, fillAlpha: 0.16, fillDx: 0, fillDy: 0, boil: boil, id: 770 + s, width: 1.8, amp: 0.8 });
          wobbleRect(ctx, dX + dW * 0.5 + 4, dY + 14, dW * 0.5 - 12, dwH, { fill: COL.INK, fillAlpha: 0.16, fillDx: 0, fillDy: 0, boil: boil, id: 775 + s, width: 1.8, amp: 0.8 });
        } else {
          // 大窓
          const wX = sx + 6;
          const wY = topY + carH * 0.16;
          const wW = slotW - 12;
          const wH = carH * 0.34;
          const wPts = [[wX, wY], [wX + wW, wY], [wX + wW, wY + wH], [wX, wY + wH]];
          const isTailPeekWin = (c === 0 && s === 0 && (o.peekP || 0) > 0.01);
          offsetFillPoly(ctx, wPts, COL.INK, isTailPeekWin ? 0.24 : 0.15, 0, 0, 780 + s, boil);
          if (!isTailPeekWin) {
            hatchPoly(ctx, wPts, { spacing: 11, angle: Math.PI * 0.25, alpha: 0.18, width: 1.0, boil: boil, id: 785 + s });
          }
          wobblePoly(ctx, wPts, { closed: true, boil: boil, id: 790 + c * 15 + s * 3, width: 2.4, amp: 1.1, stepLen: 18 });
        }
      }

      // 車両外枠
      wobblePoly(ctx, bodyPts, { closed: true, boil: boil, id: 800 + c * 5, width: 3.4, amp: 1.6, stepLen: 26 });

      // 屋根の線
      wobbleLine(ctx, x, topY + 14, x + carW, topY + 14, { boil: boil, id: 805 + c, width: 2.0, amp: 1.2, stepLen: 28 });

      // 最後尾の赤い尾灯（電車の最後尾だと一目でわかる目印）
      if (c === 0) {
        const lampPts = makeOrganicEllipsePts(x + 14, topY + carH * 0.74, 6.5, 6.5, 10, 815, 0.05);
        offsetFillPoly(ctx, lampPts, COL.LIP, 0.92, 1, 1, 816, boil);
        wobblePoly(ctx, lampPts, { closed: true, boil: boil, id: 817, width: 1.8, amp: 0.6 });
      }

      // 連結器
      if (c < carCount - 1) {
        wobbleRect(ctx, x + carW, topY + carH * 0.14, gap, carH * 0.68, {
          fill: COL.INK, fillAlpha: 0.72, fillDx: 0, fillDy: 0, boil: boil, id: 808 + c, width: 1.8
        });
      }
    }

    // 最後尾の窓からおっさんの手と唇がのぞく（車体枠より前面に描く）
    if ((o.peekP || 0) > 0.01) {
      drawWindowOssanPeek(ctx, m.x, m.y, m.w, m.h, o.peekP, o.throwP, boil, o.time);
    }

    // 疾走線（右方向へ・減速時は薄く消す）
    const speedA = o.speedAlpha != null ? o.speedAlpha : 0.4;
    if (speedA > 0.02) {
      for (let i = 0; i < 6; i++) {
        const ly = topY + carH * (0.12 + i * 0.16);
        const span = viewW + 260;
        const lx = (((trainLeftX * 1.4 + i * 190) % span) + span) % span - 130;
        wobbleLine(ctx, lx, ly, lx + 110, ly, { boil: boil, id: 825 + i, width: 1.6, amp: 0.8, alpha: speedA });
      }
    }
  }

  // クリア演出のオノマトペ（「ひゅっ」「ちゅっ」）
  function drawClearOnomatopoeia(ctx, x, y, text, age, maxAge, boil, opts) {
    const o = opts || {};
    const t = Math.max(0, Math.min(1, age / maxAge));
    if (t >= 1) return;
    const fadeIn = Math.min(1, t / 0.12);
    const fadeOut = t > 0.62 ? Math.max(0, 1 - (t - 0.62) / 0.38) : 1;
    const alpha = fadeIn * fadeOut;
    if (alpha <= 0.01) return;

    const fontSize = o.fontSize || 28;
    const color = o.color || COL.INK;
    const rot = o.rot || 0;
    const id = o.id || 865;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x + (o.driftX || 0) * t, y + (o.driftY || -14) * t);
    ctx.rotate(rot);
    ctx.font = '900 ' + fontSize + 'px ' + FONT_MINCHO;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 6;
    ctx.strokeStyle = COL.PAPER;
    ctx.strokeText(text, 0, 0);
    ctx.fillStyle = color;
    ctx.fillText(text, 0, 0);

    if (o.swoosh) {
      wobbleLine(ctx, -fontSize * 1.3, fontSize * 0.52, fontSize * 1.15, fontSize * 0.18, {
        boil: boil, id: id + 1, width: 1.8, amp: 0.9, color: COL.INK, alpha: 0.72
      });
      wobbleLine(ctx, -fontSize * 1.0, fontSize * 0.82, fontSize * 0.85, fontSize * 0.56, {
        boil: boil, id: id + 2, width: 1.3, amp: 0.8, color: COL.INK, alpha: 0.55
      });
    } else if (o.burst) {
      for (let i = 0; i < 4; i++) {
        const ang = -Math.PI * 0.8 + i * 0.52;
        const r0 = fontSize * 0.85;
        const r1 = fontSize * 1.32;
        wobbleLine(ctx, Math.cos(ang) * r0, Math.sin(ang) * r0, Math.cos(ang) * r1, Math.sin(ang) * r1, {
          boil: boil, id: id + 4 + i, width: 1.8, amp: 0.6, color: color, alpha: 0.8
        });
      }
    }
    ctx.restore();
  }

  // クリア演出：画面左下の端から、駅員の帽子のつばと赤くなった頬の一部がにゅっとのぞく
  // ＋頬のそばに「……トゥンク」吹き出しと、ドキドキの効果線（墨の短い線）
  function drawStationAttendantPeek(ctx, viewW, viewH, peekP, dokiP, boil, time) {
    const p = Math.max(0, Math.min(1, peekP));
    if (p <= 0.01) return;
    const ease = 1 - Math.pow(1 - p, 3);
    const u = Math.min(viewW * 0.36, viewH * 0.23, 155);

    const offX = -(1 - ease) * u * 1.15;
    const offY = (1 - ease) * u * 0.95;

    // 駅員の帽子＋赤くなった頬の一部（左下端から斜め上にのぞく）
    ctx.save();
    ctx.translate(offX, viewH + offY);

    // 1. 頬〜あごの一部（肌色＋赤くなった頬の斜線ハッチ）
    const cheekCx = u * 0.36;
    const cheekCy = -u * 0.28;
    const facePts = makeOrganicEllipsePts(cheekCx, cheekCy, u * 0.56, u * 0.54, 16, 870, 0.05);
    offsetFillPoly(ctx, facePts, COL.SKIN, 1, 2.5, 2.0, 871, boil);

    // 赤くなった頬（口紅色の薄い塗り＋赤い斜線ハッチ＋照れ線）
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(facePts[0][0], facePts[0][1]);
    for (let i = 1; i < facePts.length; i++) ctx.lineTo(facePts[i][0], facePts[i][1]);
    ctx.closePath();
    ctx.clip();

    const blushCx = u * 0.56;
    const blushCy = -u * 0.34;
    const blushPts = makeOrganicEllipsePts(blushCx, blushCy, u * 0.30, u * 0.22, 12, 872, 0.06);
    offsetFillPoly(ctx, blushPts, COL.LIP, 0.32, 1, 1, 873, boil);
    hatchPoly(ctx, blushPts, { spacing: 5, angle: Math.PI * 0.30, color: COL.LIP, alpha: 0.62, width: 1.5, boil: boil, id: 874 });
    // 頬の照れ斜線3本
    for (let i = 0; i < 3; i++) {
      const bx = blushCx - u * 0.14 + i * u * 0.12;
      wobbleLine(ctx, bx - 4, blushCy + u * 0.09, bx + 5, blushCy - u * 0.08, {
        boil: boil, id: 875 + i, width: 1.8, amp: 0.5, color: COL.LIP, alpha: 0.85
      });
    }
    ctx.restore();

    // 頬の輪郭（ふるえ線）
    wobblePoly(ctx, facePts, { closed: true, boil: boil, id: 879, width: 2.8, amp: 1.3, stepLen: 14 });

    // 2. 駅員の制帽（少し傾けてかぶっている）
    ctx.save();
    ctx.translate(u * 0.24, -u * 0.72);
    ctx.rotate(0.18);

    // 帽子の山（クラウン）
    const crownPts = [
      [-u * 0.52, -u * 0.18],
      [-u * 0.44, -u * 0.58],
      [u * 0.06, -u * 0.66],
      [u * 0.52, -u * 0.46],
      [u * 0.46, -u * 0.04],
      [-u * 0.46, 0]
    ];
    offsetFillPoly(ctx, crownPts, COL.INK, 0.94, 0, 0, 882, boil);
    wobblePoly(ctx, crownPts, { closed: true, boil: boil, id: 883, width: 2.8, amp: 1.2, stepLen: 14 });

    // 帽子の鉢巻（紙色の細い帯）
    const bandPts = [
      [-u * 0.46, -u * 0.14],
      [u * 0.46, -u * 0.16],
      [u * 0.47, -u * 0.02],
      [-u * 0.46, 0]
    ];
    offsetFillPoly(ctx, bandPts, COL.PAPER, 0.92, 0, 0, 884, boil);
    wobblePoly(ctx, bandPts, { closed: true, boil: boil, id: 885, width: 2.0, amp: 0.8, stepLen: 14 });

    // 帽子のマーク：丸に線だけ（紙色のふるえ線）
    const markCx = u * 0.10;
    const markCy = -u * 0.36;
    const markR = u * 0.125;
    const markPts = makeOrganicEllipsePts(markCx, markCy, markR, markR, 12, 886, 0.04);
    wobblePoly(ctx, markPts, { closed: true, boil: boil, id: 887, width: 2.3, amp: 0.55, color: COL.PAPER, stepLen: 10 });
    wobbleLine(ctx, markCx - markR * 1.15, markCy, markCx + markR * 1.15, markCy, {
      boil: boil, id: 888, width: 2.3, amp: 0.5, color: COL.PAPER
    });

    // 帽子のつば（大きく前に張り出す）
    const brimPts = [
      [-u * 0.42, -u * 0.02],
      [u * 0.48, -u * 0.06],
      [u * 0.92, u * 0.08],
      [u * 0.82, u * 0.24],
      [u * 0.28, u * 0.20],
      [-u * 0.34, u * 0.10]
    ];
    offsetFillPoly(ctx, brimPts, COL.INK, 0.96, 1.5, 1.5, 890, boil);
    wobblePoly(ctx, brimPts, { closed: true, boil: boil, id: 891, width: 2.8, amp: 1.2, stepLen: 14 });
    // つばのツヤ（紙色の細い線2本）
    wobbleLine(ctx, u * 0.12, u * 0.04, u * 0.66, u * 0.09, {
      boil: boil, id: 892, width: 1.6, amp: 0.5, color: COL.PAPER, alpha: 0.78
    });
    wobbleLine(ctx, u * 0.26, u * 0.12, u * 0.68, u * 0.15, {
      boil: boil, id: 893, width: 1.1, amp: 0.4, color: COL.PAPER, alpha: 0.62
    });

    ctx.restore(); // cap
    ctx.restore(); // attendant root

    // 3. 駅員の頬のそばに「……トゥンク」の吹き出し＋ドキドキの効果線（墨の短い線）
    const dp = Math.max(0, Math.min(1, dokiP || 0));
    if (dp > 0.01) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, dp * 2.4);

      const cheekScreenX = u * 0.68;
      const cheekScreenY = viewH - u * 0.34;

      // ドキドキの効果線（墨の短い線・鼓動リズムで微振動）
      const pulse = 0.86 + Math.abs(Math.sin((time || 0) * 6.5)) * 0.26;
      const dokiLines = [
        [u * 0.92, viewH - u * 0.72, u * 1.08, viewH - u * 0.86],
        [u * 1.00, viewH - u * 0.54, u * 1.18, viewH - u * 0.60],
        [u * 0.96, viewH - u * 0.34, u * 1.14, viewH - u * 0.33],
        [u * 0.86, viewH - u * 0.16, u * 1.02, viewH - u * 0.10],
        [u * 0.64, viewH - u * 1.14, u * 0.74, viewH - u * 1.30],
        [u * 0.44, viewH - u * 1.24, u * 0.48, viewH - u * 1.41]
      ];
      for (let i = 0; i < dokiLines.length; i++) {
        const L = dokiLines[i];
        const dx = (L[2] - L[0]) * pulse;
        const dy = (L[3] - L[1]) * pulse;
        wobbleLine(ctx, L[0], L[1], L[0] + dx, L[1] + dy, {
          boil: boil, id: 894 + i, width: 2.3, amp: 0.7, color: COL.INK, alpha: 0.92
        });
      }

      // 頬のそばの「……トゥンク」吹き出し（左下に尻尾を向け、帽子のつばと重ならない位置に）
      const bx = Math.min(viewW - 110, cheekScreenX + u * 1.18);
      const by = Math.min(viewH - 58, cheekScreenY - u * 0.34);
      drawSpeechBubble(ctx, bx, by, '……トゥンク', boil, {
        fontSize: Math.round(Math.min(23, Math.max(18, viewW * 0.052))),
        color: COL.LIP,
        tailRight: false,
        clampW: viewW,
        clampH: viewH,
        edgeMargin: 14,
        topMargin: 60,
        botMargin: 28,
        id: 870
      });

      ctx.restore();
    }
  }

  // クリア演出の締め：画面中央に明朝で大きく「恋が、始まった。」（紙色の帯の上に墨）
  function drawLoveBanner(ctx, viewW, viewH, alpha, boil) {
    const a = Math.max(0, Math.min(1, alpha));
    if (a <= 0.01) return;

    const text = '恋が、始まった。';
    const fontSize = Math.round(Math.min(viewW * 0.092, 48));
    const bandW = Math.min(viewW - 24, Math.max(fontSize * 9.6, 330));
    const bandH = Math.round(fontSize * 2.15);
    const bx = viewW * 0.5 - bandW * 0.5;
    const by = viewH * 0.42 - bandH * 0.5;

    const pts = [
      [bx, by],
      [bx + bandW, by],
      [bx + bandW, by + bandH],
      [bx, by + bandH]
    ];

    ctx.save();
    ctx.globalAlpha = a;
    offsetFillPoly(ctx, pts, COL.SKIN, 0.26, 3.5, 4, 901, boil);
    offsetFillPoly(ctx, pts, COL.PAPER, 0.96, 0, 0, 902, boil);
    wobblePoly(ctx, pts, { closed: true, boil: boil, id: 903, width: 2.6, amp: 1.2, stepLen: 20 });
    wobbleLine(ctx, bx + 8, by + 6, bx + bandW - 8, by + 6, {
      boil: boil, id: 906, width: 1.1, amp: 0.6, alpha: 0.55, stepLen: 24
    });
    wobbleLine(ctx, bx + 8, by + bandH - 6, bx + bandW - 8, by + bandH - 6, {
      boil: boil, id: 907, width: 1.1, amp: 0.6, alpha: 0.55, stepLen: 24
    });

    ctx.fillStyle = COL.INK;
    ctx.font = '900 ' + fontSize + 'px ' + FONT_MINCHO;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, viewW * 0.5, by + bandH * 0.52);
    ctx.restore();
  }

  // =========================================================================
  // 吹き出し・オノマトペ（「ん〜〜〜」「まっ♡」「スカッ」「……トゥンク」）
  // 画面外にはみ出さないよう幅計測して左右自動切替＋クランプ
  // =========================================================================
  function drawSpeechBubble(ctx, x, y, text, boil, opts) {
    const o = opts || {};
    let fontSize = o.fontSize || 22;
    const isMincho = o.mincho !== false;
    let alignRight = !!o.tailRight;
    const color = o.color || COL.INK;
    const id = o.id || 840;
    const weight = o.weight || '900';
    const fontFamily = isMincho ? FONT_MINCHO : FONT_UI;

    ctx.save();
    ctx.font = weight + ' ' + fontSize + 'px ' + fontFamily;
    let tw = ctx.measureText(text).width;

    // 画面幅が狭いときに長文がはみ出さないようフォント縮小
    if (o.clampW) {
      const edgeM = o.edgeMargin != null ? o.edgeMargin : 14;
      const maxBubbleW = o.clampW - edgeM * 2;
      const estW = Math.max(fontSize * 2.8, tw + fontSize * 1.4);
      if (estW > maxBubbleW && estW > 0) {
        const shrink = maxBubbleW / estW;
        fontSize = Math.max(13, Math.floor(fontSize * shrink));
        ctx.font = weight + ' ' + fontSize + 'px ' + fontFamily;
        tw = ctx.measureText(text).width;
      }
    }

    const padX = fontSize * 0.65;
    const padY = fontSize * 0.52;
    const rx = Math.max(fontSize * 1.35, tw * 0.5 + padX);
    const ry = fontSize * 0.55 + padY;

    let bx = x;
    let by = y;
    if (o.clampW) {
      const edgeM = o.edgeMargin != null ? o.edgeMargin : 14;
      const rightEdgeM = o.rightEdgeMargin != null ? o.rightEdgeMargin : edgeM;
      if (o.anchorX != null) {
        const off = o.offsetX != null ? o.offsetX : 0;
        const candR = o.anchorX + off + rx * 0.32;
        const candL = o.anchorX - off - rx * 0.32;
        // 右側に出して画面内に収まるなら右、はみ出すなら左側に出す
        if (candR + rx <= o.clampW - rightEdgeM) {
          bx = candR;
          alignRight = false;
        } else {
          bx = candL;
          alignRight = true;
        }
      }
      bx = Math.max(rx + edgeM, Math.min(o.clampW - rx - rightEdgeM, bx));
    }
    if (o.clampH) {
      const topM = o.topMargin != null ? o.topMargin : 68;
      const botM = o.botMargin != null ? o.botMargin : 90;
      by = Math.max(ry + topM, Math.min(o.clampH - ry - botM, by));
    }

    const pts = makeOrganicEllipsePts(bx, by, rx, ry, 14, id, 0.05);
    offsetFillPoly(ctx, pts, COL.PAPER, 0.96, 0, 0, id + 1, boil);
    wobblePoly(ctx, pts, { closed: true, boil: boil, id: id + 2, width: 2.3, amp: 1.2, stepLen: 14 });

    // しっぽ
    if (o.tail !== false) {
      const dir = alignRight ? 1 : -1;
      const tx0 = bx + dir * rx * 0.52;
      const ty0 = by + ry * 0.72;
      const tPts = [
        [tx0, ty0],
        [tx0 + dir * 16, ty0 + 16],
        [tx0 - dir * 11, ty0 + 4]
      ];
      offsetFillPoly(ctx, tPts, COL.PAPER, 0.96, 0, 0, id + 18, boil);
      wobbleLine(ctx, tPts[0][0], tPts[0][1], tPts[1][0], tPts[1][1], { boil: boil, id: id + 19, width: 2.1, amp: 0.8 });
      wobbleLine(ctx, tPts[1][0], tPts[1][1], tPts[2][0], tPts[2][1], { boil: boil, id: id + 20, width: 2.1, amp: 0.8 });
    }

    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, bx, by + 1);
    ctx.restore();
    return { x: bx, y: by, rx: rx, ry: ry };
  }

  // 外れたときの小さな「スカッ」
  function drawMissText(ctx, item, boil) {
    const t = item.age / item.maxAge;
    const alpha = Math.max(0, 1 - t * t);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(item.x, item.y - t * 24);
    ctx.rotate(item.rot || 0);
    ctx.font = '900 22px ' + FONT_MINCHO;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // 読みやすさ用の紙色縁取り（ドロップシャドウではない手描き白抜き）
    ctx.lineWidth = 5;
    ctx.strokeStyle = COL.PAPER;
    ctx.strokeText(item.text, 0, 0);
    ctx.fillStyle = COL.INK;
    ctx.fillText(item.text, 0, 0);
    // かすめ線
    wobbleLine(ctx, -28, 14, 28, 10, { boil: boil, id: item.id, width: 1.5, amp: 0.8, alpha: alpha * 0.7 });
    ctx.restore();
  }

  // =========================================================================
  // 共通UI：左上の「← 枕元にもどる」、右上のスピーカー（手描きアイコン）
  // =========================================================================
  function drawSpeakerButton(ctx, rect, muted, boil) {
    const cx = rect.x + rect.w * 0.5;
    const cy = rect.y + rect.h * 0.5;
    wobbleRect(ctx, rect.x, rect.y, rect.w, rect.h, {
      fill: COL.PAPER, fillAlpha: 0.9, fillDx: 1.5, fillDy: 1.5,
      boil: boil, id: 920, width: 2.0, amp: 1.0
    });
    // スピーカー本体
    const spPts = [
      [cx - 11, cy - 5],
      [cx - 5, cy - 5],
      [cx + 2, cy - 11],
      [cx + 2, cy + 11],
      [cx - 5, cy + 5],
      [cx - 11, cy + 5]
    ];
    offsetFillPoly(ctx, spPts, COL.INK, 0.85, 0.8, 0.8, 924, boil);
    wobblePoly(ctx, spPts, { closed: true, boil: boil, id: 925, width: 1.8, amp: 0.7 });

    if (muted) {
      // バツ線（口紅色）
      wobbleLine(ctx, cx + 6, cy - 6, cx + 15, cy + 6, { boil: boil, id: 932, width: 2.4, amp: 0.6, color: COL.LIP });
      wobbleLine(ctx, cx + 15, cy - 6, cx + 6, cy + 6, { boil: boil, id: 933, width: 2.4, amp: 0.6, color: COL.LIP });
    } else {
      // 音波（手描き弧2本）
      wobblePoly(ctx, [[cx + 6, cy - 5], [cx + 9, cy], [cx + 6, cy + 5]], { boil: boil, id: 934, width: 1.8, amp: 0.5 });
      wobblePoly(ctx, [[cx + 10, cy - 9], [cx + 14, cy], [cx + 10, cy + 9]], { boil: boil, id: 937, width: 1.8, amp: 0.6 });
    }
  }

  function drawBackLink(ctx, rect, boil) {
    ctx.save();
    ctx.font = '700 13px ' + FONT_UI;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const cy = rect.y + rect.h * 0.5;
    // 背景うっすら紙色
    offsetFillPoly(ctx, [
      [rect.x, rect.y + 4],
      [rect.x + rect.w, rect.y + 4],
      [rect.x + rect.w, rect.y + rect.h - 4],
      [rect.x, rect.y + rect.h - 4]
    ], COL.PAPER, 0.78, 0, 0, 912, boil);
    ctx.fillStyle = COL.INK;
    ctx.fillText('← 枕元にもどる', rect.x + 8, cy);
    wobbleLine(ctx, rect.x + 8, cy + 10, rect.x + rect.w - 8, cy + 10, {
      boil: boil, id: 913, width: 1.1, amp: 0.5, alpha: 0.5
    });
    ctx.restore();
  }

  // 駅の切符っぽいボタン（角丸なし・紙色に墨の枠・左右に改札の切り欠き）
  function drawTicketButton(ctx, rect, label, boil, id, opts) {
    const o = opts || {};
    const x = rect.x;
    const y = rect.y;
    const w = rect.w;
    const h = rect.h;
    const notch = Math.min(7, h * 0.16);
    const midY = y + h * 0.5;

    const pts = [
      [x, y],
      [x + w, y],
      [x + w, midY - notch],
      [x + w - notch, midY],
      [x + w, midY + notch],
      [x + w, y + h],
      [x, y + h],
      [x, midY + notch],
      [x + notch, midY],
      [x, midY - notch]
    ];

    offsetFillPoly(ctx, pts, o.bg || COL.PAPER, 0.97, 0, 0, id, boil);
    if (o.accent) {
      offsetFillPoly(ctx, pts, COL.SKIN, 0.25, 3, 3, id + 1, boil);
    }
    wobblePoly(ctx, pts, { closed: true, boil: boil, id: id + 2, width: 2.8, amp: 1.2, stepLen: 16 });
    // 内枠線（切符の二重枠）
    const pad = 6;
    wobbleRect(ctx, x + pad, y + pad, w - pad * 2, h - pad * 2, {
      boil: boil, id: id + 15, width: 1.3, amp: 0.8, alpha: 0.72, stepLen: 18
    });

    ctx.save();
    ctx.fillStyle = COL.INK;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 ' + (o.fontSize || 24) + 'px ' + FONT_MINCHO;
    ctx.fillText(label, x + w * 0.5, y + h * 0.5 + 1);
    ctx.restore();
  }

  // =========================================================================
  // タイトル画面UI（スマホ：上部の紙帯に横書き「避けろ」でおっさんの顔を隠さない
  //                PC横長：左側に縦書き「避けろ」・右におっさん）
  // =========================================================================
  function drawBrushDryText(ctx, ch, x, y, size, idx, boil) {
    const jx = hash(942, idx, boil) * 0.9;
    const jy = hash(943, idx, boil) * 0.9;
    ctx.lineWidth = Math.max(4, size * 0.08);
    ctx.strokeStyle = COL.PAPER;
    ctx.strokeText(ch, x + jx, y + jy);
    ctx.fillStyle = COL.INK;
    ctx.fillText(ch, x + jx, y + jy);

    // わずかなかすれ（紙色の細線を文字上に散らす）
    ctx.save();
    ctx.strokeStyle = COL.PAPER;
    ctx.globalAlpha = 0.68;
    for (let k = 0; k < 7; k++) {
      const sx = x + hash(945 + idx, k * 2, 0) * size * 0.36;
      const sy = y + hash(955 + idx, k * 2, 0) * size * 0.38;
      ctx.lineWidth = 1.2 + (k % 2) * 0.8;
      ctx.beginPath();
      ctx.moveTo(sx - 5, sy - 2);
      ctx.lineTo(sx + 6, sy + 1);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 未解放時の点線枠（「？？？（逃げ切ると…）」）
  function drawDashedTicketSlot(ctx, rect, boil, id) {
    const x = rect.x;
    const y = rect.y;
    const w = rect.w;
    const h = rect.h;
    const pts = [
      [x, y],
      [x + w, y],
      [x + w, y + h],
      [x, y + h]
    ];
    offsetFillPoly(ctx, pts, COL.PAPER, 0.72, 0, 0, id, boil);

    // ふるえ点線枠（4辺を短い破線セグメントで手描き）
    const dashLen = 10;
    const gapLen = 8;
    function drawDashedEdge(x1, y1, x2, y2, edgeId) {
      const dx = x2 - x1;
      const dy = y2 - y1;
      const dist = Math.hypot(dx, dy);
      if (dist < 1) return;
      const ux = dx / dist;
      const uy = dy / dist;
      let d = 0;
      let seg = 0;
      while (d < dist) {
        const end = Math.min(dist, d + dashLen);
        wobbleLine(ctx, x1 + ux * d, y1 + uy * d, x1 + ux * end, y1 + uy * end, {
          boil: boil, id: edgeId + seg * 3, width: 2.0, amp: 0.9, color: COL.INK, alpha: 0.62, stepLen: 12
        });
        d += dashLen + gapLen;
        seg++;
      }
    }
    drawDashedEdge(x, y, x + w, y, id + 10);
    drawDashedEdge(x + w, y, x + w, y + h, id + 60);
    drawDashedEdge(x + w, y + h, x, y + h, id + 110);
    drawDashedEdge(x, y + h, x, y, id + 160);

    ctx.save();
    ctx.fillStyle = COL.INK;
    ctx.globalAlpha = 0.68;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const fontSz = Math.min(15, Math.max(11, Math.round(w * 0.072)));
    ctx.font = '700 ' + fontSz + 'px ' + FONT_MINCHO;
    ctx.fillText('？？？（逃げ切ると…）', x + w * 0.5, y + h * 0.5 + 1);
    ctx.restore();
  }

  function drawTitleUI(ctx, viewW, viewH, boil, ui, bestText) {
    const isLandscape = !!ui.isLandscape;
    const chars = ['避', 'け', 'ろ'];
    const subLines = ['向かいのホームのおっさんが、', '投げキッスをしてくる。'];

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (isLandscape) {
      // ---- PC横長：左側にタイトル縦書き、右におっさん ----
      const leftCx = ui.titleCx != null ? ui.titleCx : (ui.startBtn.x + ui.startBtn.w * 0.5);
      const titleSize = Math.round(Math.min(viewH * 0.132, viewW * 0.088, 104));
      const stepY = titleSize * 1.03;
      const topY = Math.max(104, viewH * 0.185);

      // 縦長の紙の帯
      const bandW = titleSize * 1.32;
      const bandH = stepY * 3.06;
      const bandTop = topY - titleSize * 0.56;
      const bandPts = [
        [leftCx - bandW * 0.5, bandTop],
        [leftCx + bandW * 0.5, bandTop],
        [leftCx + bandW * 0.5, bandTop + bandH],
        [leftCx - bandW * 0.5, bandTop + bandH]
      ];
      offsetFillPoly(ctx, bandPts, COL.SKIN, 0.24, 4, 4, 939, boil);
      offsetFillPoly(ctx, bandPts, COL.PAPER, 0.93, 0, 0, 940, boil);
      wobblePoly(ctx, bandPts, { closed: true, boil: boil, id: 941, width: 2.2, amp: 1.1, stepLen: 22 });

      ctx.font = '900 ' + titleSize + 'px ' + FONT_MINCHO;
      for (let i = 0; i < chars.length; i++) {
        drawBrushDryText(ctx, chars[i], leftCx, topY + i * stepY, titleSize, i, boil);
      }

      // サブコピー（中央寄せ2行改行）
      const subFont = Math.max(14, Math.min(16, Math.round(viewW * 0.013)));
      const lineH = subFont + 8;
      const subMidY = Math.min(ui.startBtn.y - (bestText ? 54 : 38), bandTop + bandH + 32);
      ctx.font = '700 ' + subFont + 'px ' + FONT_MINCHO;
      const maxLineW = Math.max(ctx.measureText(subLines[0]).width, ctx.measureText(subLines[1]).width) + 26;
      const subBoxH = lineH * 2 + 10;
      offsetFillPoly(ctx, [
        [leftCx - maxLineW * 0.5, subMidY - subBoxH * 0.5],
        [leftCx + maxLineW * 0.5, subMidY - subBoxH * 0.5],
        [leftCx + maxLineW * 0.5, subMidY + subBoxH * 0.5],
        [leftCx - maxLineW * 0.5, subMidY + subBoxH * 0.5]
      ], COL.PAPER, 0.88, 1.5, 1.5, 960, boil);
      ctx.fillStyle = COL.INK;
      ctx.fillText(subLines[0], leftCx, subMidY - lineH * 0.5 + 1);
      ctx.fillText(subLines[1], leftCx, subMidY + lineH * 0.5 + 1);

      if (bestText) {
        const bx = ui.startBtn.x + ui.startBtn.w * 0.5;
        const by = ui.startBtn.y - 16;
        ctx.font = '700 12px ' + FONT_UI;
        const bw = ctx.measureText(bestText).width + 16;
        offsetFillPoly(ctx, [
          [bx - bw * 0.5, by - 10],
          [bx + bw * 0.5, by - 10],
          [bx + bw * 0.5, by + 10],
          [bx - bw * 0.5, by + 10]
        ], COL.PAPER, 0.88, 1, 1, 961, boil);
        ctx.fillStyle = COL.INK;
        ctx.fillText(bestText, bx, by);
      }
    } else {
      // ---- スマホ縦：画面上部（駅名標の手前、紙の帯の上に墨で大きく横書き）でおっさんの顔を隠さない ----
      const cx = viewW * 0.5;
      const headTopY = ui.ossanHeadTopY != null ? ui.ossanHeadTopY : viewH * 0.30;
      const availTop = 60;
      const availBot = Math.max(152, headTopY - 12);
      const availH = availBot - availTop;

      const titleSize = Math.round(Math.min(viewW * 0.21, availH * 0.62, 86));
      const bandH = Math.min(availH - 6, titleSize * 1.24);
      const bandTop = availTop + (availH - bandH) * 0.48;
      const bandX = 14;
      const bandW = viewW - 28;
      const bandPts = [
        [bandX, bandTop],
        [bandX + bandW, bandTop],
        [bandX + bandW, bandTop + bandH],
        [bandX, bandTop + bandH]
      ];
      // 紙の帯（わずかな版ずれ影＋紙地＋墨の上下枠）
      offsetFillPoly(ctx, bandPts, COL.SKIN, 0.26, 3, 3.5, 939, boil);
      offsetFillPoly(ctx, bandPts, COL.PAPER, 0.94, 0, 0, 940, boil);
      wobblePoly(ctx, bandPts, { closed: true, boil: boil, id: 941, width: 2.3, amp: 1.2, stepLen: 20 });
      wobbleLine(ctx, bandX + 6, bandTop + 5, bandX + bandW - 6, bandTop + 5, {
        boil: boil, id: 944, width: 1.0, amp: 0.6, alpha: 0.55, stepLen: 24
      });
      wobbleLine(ctx, bandX + 6, bandTop + bandH - 5, bandX + bandW - 6, bandTop + bandH - 5, {
        boil: boil, id: 945, width: 1.0, amp: 0.6, alpha: 0.55, stepLen: 24
      });

      const titleCy = bandTop + bandH * 0.52;
      const charStepX = Math.min(titleSize * 1.12, (bandW - 36) / 3);
      ctx.font = '900 ' + titleSize + 'px ' + FONT_MINCHO;
      for (let i = 0; i < chars.length; i++) {
        const tx = cx + (i - 1) * charStepX;
        drawBrushDryText(ctx, chars[i], tx, titleCy, titleSize, i, boil);
      }

      // サブコピー（左端で切れないよう中央寄せで2行改行）
      const subFont = Math.max(13, Math.min(15, Math.round(viewW * 0.037)));
      const lineH = subFont + 6;
      const subMidY = ui.startBtn.y - (bestText ? 54 : 38);
      ctx.font = '700 ' + subFont + 'px ' + FONT_MINCHO;
      const maxLineW = Math.min(viewW - 24, Math.max(ctx.measureText(subLines[0]).width, ctx.measureText(subLines[1]).width) + 22);
      const subBoxH = lineH * 2 + 8;
      offsetFillPoly(ctx, [
        [cx - maxLineW * 0.5, subMidY - subBoxH * 0.5],
        [cx + maxLineW * 0.5, subMidY - subBoxH * 0.5],
        [cx + maxLineW * 0.5, subMidY + subBoxH * 0.5],
        [cx - maxLineW * 0.5, subMidY + subBoxH * 0.5]
      ], COL.PAPER, 0.88, 1.5, 1.5, 960, boil);
      ctx.fillStyle = COL.INK;
      ctx.fillText(subLines[0], cx, subMidY - lineH * 0.5 + 1);
      ctx.fillText(subLines[1], cx, subMidY + lineH * 0.5 + 1);

      // 自己ベスト表示
      if (bestText) {
        const by = ui.startBtn.y - 15;
        ctx.font = '700 12px ' + FONT_UI;
        const bw = ctx.measureText(bestText).width + 16;
        offsetFillPoly(ctx, [
          [cx - bw * 0.5, by - 10],
          [cx + bw * 0.5, by - 10],
          [cx + bw * 0.5, by + 10],
          [cx - bw * 0.5, by + 10]
        ], COL.PAPER, 0.88, 1, 1, 961, boil);
        ctx.fillStyle = COL.INK;
        ctx.fillText(bestText, cx, by);
      }
    }
    ctx.restore();

    // 切符ボタン「避ける」
    drawTicketButton(ctx, ui.startBtn, '避ける', boil, 965, { accent: true, fontSize: isLandscape ? 23 : 24 });

    // 切符ボタン「当てる」（未解放時は点線枠、解放時はスタンプ風切符＋最速ベスト）
    if (ui.ateruBtn) {
      if (ui.ateruUnlocked) {
        const stampP = ui.unlockAnimP != null ? ui.unlockAnimP : 1;
        ctx.save();
        if (stampP < 1) {
          const bCx = ui.ateruBtn.x + ui.ateruBtn.w * 0.5;
          const bCy = ui.ateruBtn.y + ui.ateruBtn.h * 0.5;
          const s = stampP < 0.55
            ? (2.1 - (stampP / 0.55) * 1.18)
            : (0.92 + ((stampP - 0.55) / 0.45) * 0.08);
          ctx.translate(bCx, bCy);
          ctx.scale(s, s);
          ctx.rotate((1 - stampP) * -0.14);
          ctx.translate(-bCx, -bCy);
        }
        drawTicketButton(ctx, ui.ateruBtn, '当てる', boil, 1210, { accent: true, fontSize: isLandscape ? 23 : 24 });
        // 当てる切符の右上に小さな口紅色の印（おっさん視点の目印）
        const dotX = ui.ateruBtn.x + ui.ateruBtn.w - 18;
        const dotY = ui.ateruBtn.y + 15;
        drawMiniLipIcon(ctx, dotX, dotY, 6.5, true, boil, 1228);
        ctx.restore();

        // 「当てる」自己ベスト（勝ちタイム最速）を切符の下に小さく表示
        if (ui.ateruBestText) {
          ctx.save();
          const abx = ui.ateruBtn.x + ui.ateruBtn.w * 0.5;
          const aby = ui.ateruBtn.y + ui.ateruBtn.h + 14;
          ctx.font = '700 12px ' + FONT_UI;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          const abw = ctx.measureText(ui.ateruBestText).width + 16;
          offsetFillPoly(ctx, [
            [abx - abw * 0.5, aby - 10],
            [abx + abw * 0.5, aby - 10],
            [abx + abw * 0.5, aby + 10],
            [abx - abw * 0.5, aby + 10]
          ], COL.PAPER, 0.88, 1, 1, 1230, boil);
          ctx.fillStyle = COL.LIP;
          ctx.fillText(ui.ateruBestText, abx, aby);
          ctx.restore();
        }
      } else {
        drawDashedTicketSlot(ctx, ui.ateruBtn, boil, 1240);
      }
    }

    // 解放直後の帯（「おっさん側の視点が 解放されました」）
    if (ui.unlockBannerAlpha > 0.01) {
      drawAteruBanner(ctx, viewW, viewH, 'おっさん側の視点が 解放されました', ui.unlockBannerAlpha, boil, {
        yRatio: isLandscape ? 0.14 : 0.61,
        fontSize: Math.round(Math.min(viewW * 0.048, 22)),
        accentColor: COL.LIP
      });
    }

    // 左上「← 枕元にもどる」・右上スピーカー
    drawBackLink(ctx, ui.backLink, boil);
    drawSpeakerButton(ctx, ui.muteBtn, ui.muted, boil);
  }

  // =========================================================================
  // プレイ中HUD（駅の時計風タイマー・電光掲示板アナウンス帯・無敵点滅・操作ヒント）
  // =========================================================================
  function drawFingerHintIcon(ctx, cx, cy, boil, time) {
    // ふるえ線の指アイコン（左右にふわっと揺れて「なぞる」動きを表す）
    const sway = Math.sin((time || 0) * 5.2) * 5.5;
    const x = cx + sway;
    const y = cy;

    // 左右の小さななぞり矢印（墨・ふるえ線）
    wobbleLine(ctx, cx - 22, y - 4, cx - 13, y - 4, { boil: boil, id: 981, width: 1.5, amp: 0.4, alpha: 0.7 });
    wobbleLine(ctx, cx - 22, y - 4, cx - 18, y - 8, { boil: boil, id: 982, width: 1.5, amp: 0.3, alpha: 0.7 });
    wobbleLine(ctx, cx - 22, y - 4, cx - 18, y, { boil: boil, id: 983, width: 1.5, amp: 0.3, alpha: 0.7 });

    wobbleLine(ctx, cx + 13, y - 4, cx + 22, y - 4, { boil: boil, id: 984, width: 1.5, amp: 0.4, alpha: 0.7 });
    wobbleLine(ctx, cx + 22, y - 4, cx + 18, y - 8, { boil: boil, id: 985, width: 1.5, amp: 0.3, alpha: 0.7 });
    wobbleLine(ctx, cx + 22, y - 4, cx + 18, y, { boil: boil, id: 986, width: 1.5, amp: 0.3, alpha: 0.7 });

    // 人差し指を立てた手（肌色の版ずれ塗り＋墨のふるえ線）
    const handPts = [
      [x - 3, y - 13], // 人差し指先
      [x + 2, y - 13],
      [x + 3, y - 2],
      [x + 7, y - 3],  // 中指〜小指側
      [x + 9, y + 1],
      [x + 8, y + 10],
      [x + 4, y + 13],
      [x - 5, y + 13],
      [x - 9, y + 7],  // 親指側
      [x - 9, y + 1],
      [x - 4, y + 2],
      [x - 4, y - 11]
    ];
    offsetFillPoly(ctx, handPts, COL.SKIN, 1, 1.5, 1.2, 987, boil);
    wobblePoly(ctx, handPts, { closed: true, boil: boil, id: 988, width: 1.8, amp: 0.55, stepLen: 8 });
  }

  function drawGameHUD(ctx, viewW, viewH, boil, hud) {
    const hudAlpha = hud.hudAlpha != null ? hud.hudAlpha : 1;

    // 1. 無敵中の赤い縁点滅
    if (hud.invincible > 0) {
      const pulse = (Math.sin(hud.time * 28) * 0.5 + 0.5) * 0.28 * Math.min(1, hud.invincible * 2);
      const border = Math.min(viewW, viewH) * 0.045;
      ctx.save();
      ctx.fillStyle = COL.LIP;
      ctx.globalAlpha = pulse;
      ctx.fillRect(0, 0, viewW, border);
      ctx.fillRect(0, viewH - border, viewW, border);
      ctx.fillRect(0, border, border, viewH - border * 2);
      ctx.fillRect(viewW - border, border, border, viewH - border * 2);
      ctx.restore();
    }

    if (hudAlpha > 0.01) {
      ctx.save();
      ctx.globalAlpha = hudAlpha;

      // 2. 上部中央：駅の時計風（「00:42」）
      const clockW = 104;
      const clockH = 38;
      const clockX = viewW * 0.5 - clockW * 0.5;
      const clockY = 14;
      wobbleRect(ctx, clockX, clockY, clockW, clockH, {
        fill: COL.INK, fillAlpha: 0.94, fillDx: 1, fillDy: 1,
        boil: boil, id: 970, width: 2.0, amp: 0.9, color: COL.INK
      });
      wobbleRect(ctx, clockX + 4, clockY + 4, clockW - 8, clockH - 8, {
        boil: boil, id: 975, width: 1.0, amp: 0.5, color: COL.PAPER, alpha: 0.55
      });

      ctx.save();
      ctx.fillStyle = COL.PAPER;
      ctx.font = '700 21px ' + FONT_UI;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(hud.clockText, clockX + clockW * 0.5, clockY + clockH * 0.5 + 1);
      ctx.restore();

      // 3. 被弾インジケータ（時計のすぐ下に小さな3つの○/唇マーク）
      const indY = clockY + clockH + 14;
      for (let i = 0; i < 3; i++) {
        const ix = viewW * 0.5 + (i - 1) * 24;
        const hit = i < hud.hits;
        const pts = makeOrganicEllipsePts(ix, indY, 7, 5, 8, 980 + i, 0.05);
        offsetFillPoly(ctx, pts, hit ? COL.LIP : COL.PAPER, hit ? 0.95 : 0.78, 0.8, 0.8, 983 + i, boil);
        wobblePoly(ctx, pts, { closed: true, boil: boil, id: 986 + i, width: 1.4, amp: 0.45, color: hit ? COL.LIP : COL.INK });
      }

      // 4. 操作ヒント（プレイ開始から3秒間、画面中央下に出してふわっと消す）
      if (hud.hintAlpha > 0.02) {
        ctx.save();
        ctx.globalAlpha = hudAlpha * hud.hintAlpha;
        const isMobile = hud.isMobile !== false;
        const txt = isMobile ? '画面をなぞって 避けろ' : 'ドラッグか矢印キーで 避けろ';
        const fontSize = Math.min(16, Math.max(13, Math.round(viewW * 0.038)));
        ctx.font = '700 ' + fontSize + 'px ' + FONT_UI;
        const textW = ctx.measureText(txt).width;
        const iconSpace = isMobile ? 52 : 0;
        const boxW = Math.min(viewW - 24, textW + iconSpace + 34);
        const boxH = isMobile ? 44 : 38;
        const bx = viewW * 0.5 - boxW * 0.5;
        const by = viewH - 54 - boxH - 12;

        wobbleRect(ctx, bx, by, boxW, boxH, {
          fill: COL.PAPER, fillAlpha: 0.93, fillDx: 2, fillDy: 2,
          boil: boil, id: 989, width: 2.0, amp: 1.0, stepLen: 16
        });

        if (isMobile) {
          drawFingerHintIcon(ctx, bx + 32, by + boxH * 0.52, boil, hud.time);
          ctx.fillStyle = COL.INK;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(txt, bx + 60, by + boxH * 0.52);
        } else {
          ctx.fillStyle = COL.INK;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(txt, viewW * 0.5, by + boxH * 0.52);
        }
        ctx.restore();
      }

      // 5. 画面下：駅の電光掲示板風アナウンス帯（墨地に紙色の文字）
      const barH = 38;
      const barY = viewH - barH - 8;
      const barX = 10;
      const barW = viewW - 20;
      wobbleRect(ctx, barX, barY, barW, barH, {
        fill: COL.INK, fillAlpha: 0.95, fillDx: 1, fillDy: 1,
        boil: boil, id: 990, width: 2.2, amp: 1.0, color: COL.INK, stepLen: 22
      });
      wobbleRect(ctx, barX + 4, barY + 4, barW - 8, barH - 8, {
        boil: boil, id: 995, width: 1.0, amp: 0.5, color: COL.PAPER, alpha: 0.4, stepLen: 26
      });

      ctx.save();
      ctx.beginPath();
      ctx.rect(barX + 8, barY + 2, barW - 16, barH - 4);
      ctx.clip();

      const urgent = hud.urgentAnnounce;
      const blink = urgent ? (Math.sin(hud.time * 12) > -0.35 ? 1 : 0.35) : 1;
      ctx.globalAlpha = hudAlpha * blink;
      ctx.fillStyle = urgent ? COL.LIP : COL.PAPER;
      ctx.font = '700 15px ' + FONT_UI;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      const textX = barX + barW - hud.tickerOffset;
      ctx.fillText(hud.tickerText, textX, barY + barH * 0.5 + 1);
      ctx.restore();

      ctx.restore();
    }

    // 右上スピーカー（常時表示）
    drawSpeakerButton(ctx, hud.muteBtn, hud.muted, boil);
  }

  // =========================================================================
  // 結果画面「被キッス診断書」（病院の書類風・罫線・所見・受傷部位図・判子・担当医）
  // =========================================================================
  function drawInjuryChart(ctx, boxX, boxY, boxW, boxH, hitParts, boil) {
    // 病院のカルテ風の薄い枠
    wobbleRect(ctx, boxX, boxY, boxW, boxH, {
      boil: boil, id: 1110, width: 1.1, amp: 0.5, alpha: 0.42, stepLen: 22
    });

    const parts = hitParts || [];
    const noHits = parts.length === 0;
    const fcx = noHits ? (boxX + boxW * 0.36) : (boxX + boxW * 0.5);
    const fcy = boxY + boxH * 0.51;
    const faceRy = Math.min(boxH * 0.44, boxW * (noHits ? 0.24 : 0.30), 74);
    const faceRx = faceRy * 0.78;

    // ゆるい線の顔の正面図（輪郭・目・鼻・口だけ）
    const facePts = makeOrganicEllipsePts(fcx, fcy, faceRx, faceRy, 18, 1115, 0.045);
    wobblePoly(ctx, facePts, { closed: true, boil: boil, id: 1116, width: 1.8, amp: 0.75, alpha: 0.82, stepLen: 12 });

    // 目（左右のゆるい短い弧線）
    const eyeSpan = faceRx * 0.37;
    const eyeY = fcy - faceRy * 0.14;
    const eyeW = faceRx * 0.15;
    wobblePoly(ctx, [
      [fcx - eyeSpan - eyeW, eyeY + 1],
      [fcx - eyeSpan, eyeY - 2],
      [fcx - eyeSpan + eyeW, eyeY + 1]
    ], { closed: false, boil: boil, id: 1122, width: 1.5, amp: 0.45, alpha: 0.78 });
    wobblePoly(ctx, [
      [fcx + eyeSpan - eyeW, eyeY + 1],
      [fcx + eyeSpan, eyeY - 2],
      [fcx + eyeSpan + eyeW, eyeY + 1]
    ], { closed: false, boil: boil, id: 1126, width: 1.5, amp: 0.45, alpha: 0.78 });

    // 鼻（シンプルな1本のゆるい線）
    wobblePoly(ctx, [
      [fcx - faceRx * 0.02, fcy - faceRy * 0.04],
      [fcx + faceRx * 0.06, fcy + faceRy * 0.14],
      [fcx - faceRx * 0.05, fcy + faceRy * 0.19]
    ], { closed: false, boil: boil, id: 1130, width: 1.4, amp: 0.45, alpha: 0.75 });

    // 口（シンプルな1本の横線）
    const mouthY = fcy + faceRy * 0.44;
    wobblePoly(ctx, [
      [fcx - faceRx * 0.24, mouthY],
      [fcx, mouthY + 2],
      [fcx + faceRx * 0.24, mouthY - 1]
    ], { closed: false, boil: boil, id: 1134, width: 1.5, amp: 0.45, alpha: 0.78 });

    if (noHits) {
      // 0発：無傷の顔のとなりに『異常なし』の手書き文字（少し傾けてカルテ風）
      ctx.save();
      ctx.translate(boxX + boxW * 0.74, fcy + faceRy * 0.02);
      ctx.rotate(-0.10);
      const fontSz = Math.max(18, Math.min(24, Math.round(faceRy * 0.36)));
      ctx.font = '900 ' + fontSz + 'px ' + FONT_MINCHO;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = COL.INK;
      ctx.globalAlpha = 0.88;
      ctx.fillText('異常なし', 0, 0);
      wobbleLine(ctx, -fontSz * 1.9, fontSz * 0.62, fontSz * 1.9, fontSz * 0.56, {
        boil: boil, id: 1140, width: 1.7, amp: 0.7, alpha: 0.75
      });
      ctx.restore();
      return;
    }

    // 当たった部位に赤いキスマーク（小）を押す
    const seenCounts = {};
    const markSize = Math.max(12, Math.min(22, faceRx * 0.36));
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      const dup = seenCounts[p] || 0;
      seenCounts[p] = dup + 1;

      let mx = fcx;
      let my = fcy;
      let rot = -0.18 + (i % 3) * 0.19;
      if (p === '左頬') {
        mx = fcx - faceRx * 0.52;
        my = fcy + faceRy * 0.16;
        rot = -0.26 + dup * 0.22;
      } else if (p === '右頬') {
        mx = fcx + faceRx * 0.52;
        my = fcy + faceRy * 0.16;
        rot = 0.24 - dup * 0.22;
      } else if (p === 'おでこ') {
        mx = fcx + (dup === 0 ? 0 : (dup === 1 ? -10 : 10));
        my = fcy - faceRy * 0.54;
        rot = -0.15 + dup * 0.25;
      } else if (p === '鼻') {
        mx = fcx;
        my = fcy + faceRy * 0.08;
        rot = 0.18 - dup * 0.25;
      } else if (p === 'あご') {
        mx = fcx;
        my = fcy + faceRy * 0.76;
        rot = -0.20 + dup * 0.28;
      } else if (p.indexOf('くちびる') >= 0) {
        mx = fcx;
        my = mouthY;
        rot = 0.14 - dup * 0.24;
      }

      if (dup > 0) {
        mx += (dup === 1 ? 6 : -6);
        my += (dup === 1 ? -5 : 5);
      }

      drawKissMark(ctx, {
        id: 7000 + i * 37,
        x: mx,
        y: my,
        size: markSize,
        rot: rot,
        alpha: 0.86
      }, boil);
    }
  }

  function drawResultCert(ctx, viewW, viewH, boil, res, ui) {
    const padX = Math.max(16, (viewW - Math.min(viewW - 28, 420)) * 0.5);
    const cardW = viewW - padX * 2;
    const btnAreaH = 82;
    const topMargin = Math.max(52, viewH * 0.06);
    const cardH = Math.min(viewH - topMargin - btnAreaH - 12, 650);
    const cardX = padX;
    const cardY = topMargin;

    // 書類本体（少し古びた紙＋墨枠）
    wobbleRect(ctx, cardX, cardY, cardW, cardH, {
      fill: COL.PAPER, fillAlpha: 0.98, fillDx: 0, fillDy: 0,
      boil: boil, id: 1010, width: 2.8, amp: 1.2, stepLen: 20
    });
    wobbleRect(ctx, cardX + 6, cardY + 6, cardW - 12, cardH - 12, {
      boil: boil, id: 1015, width: 1.2, amp: 0.7, alpha: 0.7, stepLen: 22
    });

    const innerX = cardX + 20;
    const innerW = cardW - 40;
    let y = cardY + 30;

    ctx.save();
    ctx.fillStyle = COL.INK;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const titleF = Math.min(25, Math.round(cardW * 0.07));
    ctx.font = '900 ' + titleF + 'px ' + FONT_MINCHO;
    ctx.fillText('被キッス診断書', cardX + cardW * 0.5, y);

    // 二重アンダーライン
    y += 17;
    wobbleLine(ctx, innerX, y, innerX + innerW, y, { boil: boil, id: 1020, width: 2.2, amp: 0.8, stepLen: 18 });
    wobbleLine(ctx, innerX, y + 4, innerX + innerW, y + 4, { boil: boil, id: 1021, width: 1.1, amp: 0.6, stepLen: 18 });

    // 日付（右寄せ）
    y += 16;
    ctx.font = '400 12px ' + FONT_UI;
    ctx.textAlign = 'right';
    ctx.fillText('発行日：' + res.dateStr, innerX + innerW, y);

    // 項目行
    y += 14;
    const rowH = Math.min(34, Math.max(26, (cardH - 335) / 5));
    const rows = [
      ['生存時間', res.timeStr],
      ['回避した投げキッス', res.dodged + '発'],
      ['被キッス', res.hits + '発'],
      ['受傷部位', res.partsStr],
      ['おっさんの必死さ', res.intensityStr]
    ];

    const labelW = Math.min(132, innerW * 0.42);
    for (let i = 0; i < rows.length; i++) {
      wobbleLine(ctx, innerX, y, innerX + innerW, y, { boil: boil, id: 1030 + i, width: 1.2, amp: 0.6, alpha: 0.65, stepLen: 20 });
      const midY = y + rowH * 0.52;
      ctx.textAlign = 'left';
      ctx.font = '700 13px ' + FONT_MINCHO;
      ctx.fillStyle = COL.INK;
      ctx.fillText(rows[i][0], innerX + 4, midY);

      // 縦仕切り線
      wobbleLine(ctx, innerX + labelW, y + 3, innerX + labelW, y + rowH - 3, {
        boil: boil, id: 1040 + i, width: 1.0, amp: 0.4, alpha: 0.45
      });

      const valX = innerX + labelW + 10;
      const valMaxW = innerW - labelW - 14;
      const isHeavy = (i === 3 && rows[i][1].indexOf('くちびる') >= 0);
      ctx.fillStyle = isHeavy ? COL.LIP : COL.INK;
      ctx.font = '700 ' + (rows[i][1].length > 16 ? 12 : 14) + 'px ' + FONT_UI;
      ctx.fillText(rows[i][1], valX, midY, valMaxW);

      // 自己ベスト更新：生存時間の横に赤い手書き丸で「新記録」
      if (i === 0 && res.isNewBest) {
        const tw = Math.min(ctx.measureText(rows[i][1]).width, valMaxW - 62);
        const rx = 25;
        const ry = Math.min(12.5, rowH * 0.43);
        const bCx = Math.min(innerX + innerW - rx - 4, valX + tw + rx + 12);
        const bCy = midY - 0.5;
        ctx.save();
        ctx.translate(bCx, bCy);
        ctx.rotate(-0.07);
        // 赤い手書き丸（ペンでぐるっと1周＋少し重ね描き）
        const ringPts = makeOrganicEllipsePts(0, 0, rx, ry, 16, 1052, 0.06);
        wobblePoly(ctx, ringPts, { closed: true, boil: boil, id: 1053, width: 2.0, amp: 0.65, color: COL.LIP, alpha: 0.92, stepLen: 10 });
        wobblePoly(ctx, ringPts.slice(0, 5), { closed: false, boil: boil, id: 1057, width: 1.3, amp: 0.55, color: COL.LIP, alpha: 0.72, stepLen: 10 });
        ctx.fillStyle = COL.LIP;
        ctx.font = '900 11px ' + FONT_MINCHO;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('新記録', 0, 0.5);
        ctx.restore();
      }
      y += rowH;
    }
    wobbleLine(ctx, innerX, y, innerX + innerW, y, { boil: boil, id: 1050, width: 1.6, amp: 0.7, stepLen: 20 });

    // 所見欄
    y += 16;
    ctx.textAlign = 'left';
    ctx.fillStyle = COL.INK;
    ctx.font = '700 13px ' + FONT_MINCHO;
    ctx.fillText('【所見】', innerX + 2, y);

    y += 20;
    const remarkF = Math.min(14, Math.max(12, Math.round(cardW * 0.038)));
    const remarkLineH = remarkF + 6;
    ctx.font = '700 ' + remarkF + 'px ' + FONT_MINCHO;
    const lines = wrapJapanese(ctx, res.remark, innerW - 12);
    for (let i = 0; i < lines.length; i++) {
      ctx.fillText(lines[i], innerX + 6, y + i * remarkLineH);
    }
    y += lines.length * remarkLineH + 6;

    // 担当医欄＆右下判子の位置を先に確定
    const stampSize = Math.min(70, Math.max(56, cardW * 0.18));
    const stampX = cardX + cardW - stampSize - 18;
    const stampY = cardY + cardH - stampSize - 16;
    const hasUnlockNote = !!res.ateruUnlockedNote;
    const docY = cardY + cardH - (hasUnlockNote ? 42 : 36);

    // 受傷部位図（所見の下の空白を埋めるカルテ風正面顔図）
    const chartLabelY = y + 6;
    ctx.textAlign = 'left';
    ctx.fillStyle = COL.INK;
    ctx.font = '700 13px ' + FONT_MINCHO;
    ctx.fillText('【受傷部位図】', innerX + 2, chartLabelY);

    const chartTop = chartLabelY + 14;
    const chartBot = Math.min(docY - 22, stampY - 6);
    const chartH = Math.max(66, chartBot - chartTop);
    drawInjuryChart(ctx, innerX + 2, chartTop, innerW - 4, chartH, res.hitParts, boil);

    // 担当医欄（左下）
    wobbleLine(ctx, innerX, docY - 16, innerX + innerW - stampSize - 12, docY - 16, {
      boil: boil, id: 1060, width: 1.0, amp: 0.5, alpha: 0.45
    });
    ctx.font = '400 12px ' + FONT_MINCHO;
    ctx.fillStyle = COL.INK;
    ctx.textAlign = 'left';
    ctx.fillText('担当医：となりのホームの駅員', innerX + 4, docY);

    // クリア時：おっさん側の視点解放の赤字メモ
    if (hasUnlockNote) {
      ctx.font = '700 11.5px ' + FONT_MINCHO;
      ctx.fillStyle = COL.LIP;
      ctx.textAlign = 'left';
      ctx.fillText('※おっさん側の視点が解放されました', innerX + 4, docY + 18, innerW - stampSize - 14);
    }

    // 右下：赤い四角の判子（免疫 / 完治 / 要経過観察）
    drawHankoStamp(ctx, stampX + stampSize * 0.5, stampY + stampSize * 0.5, stampSize, res.stampText, boil);

    ctx.restore();

    // 左上：タイトルへ戻る小リンク（クリア後に「当てる」へ進みやすいよう）
    if (ui.titleLink) {
      ctx.save();
      const tl = ui.titleLink;
      ctx.font = '700 13px ' + FONT_UI;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      const cy = tl.y + tl.h * 0.5;
      offsetFillPoly(ctx, [
        [tl.x, tl.y + 4],
        [tl.x + tl.w, tl.y + 4],
        [tl.x + tl.w, tl.y + tl.h - 4],
        [tl.x, tl.y + tl.h - 4]
      ], COL.PAPER, 0.82, 0, 0, 1077, boil);
      ctx.fillStyle = COL.INK;
      ctx.fillText('← タイトルへ', tl.x + 8, cy);
      wobbleLine(ctx, tl.x + 8, cy + 10, tl.x + tl.w - 8, cy + 10, {
        boil: boil, id: 1078, width: 1.1, amp: 0.5, alpha: 0.5
      });
      ctx.restore();
    }

    // 下部ボタン2つ：「もう一回避ける」「枕元にもどる」
    drawTicketButton(ctx, ui.retryBtn, 'もう一回避ける', boil, 1080, { accent: true, fontSize: 18 });
    drawTicketButton(ctx, ui.homeBtn, '枕元にもどる', boil, 1095, { accent: false, fontSize: 16 });
    drawSpeakerButton(ctx, ui.muteBtn, ui.muted, boil);
  }

  // 赤い四角の判子（わずかに傾け＋かすれ：2〜5文字対応）
  function drawHankoStamp(ctx, cx, cy, size, text, boil) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-0.11);
    const half = size * 0.5;
    wobbleRect(ctx, -half, -half, size, size, {
      boil: boil, id: 1070, width: 2.8, amp: 0.9, color: COL.LIP, alpha: 0.9
    });
    wobbleRect(ctx, -half + 4, -half + 4, size - 8, size - 8, {
      boil: boil, id: 1075, width: 1.2, amp: 0.5, color: COL.LIP, alpha: 0.72
    });

    ctx.fillStyle = COL.LIP;
    ctx.globalAlpha = 0.92;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (text.length <= 2) {
      // 2文字（免疫・完治・成就）：縦に大きく
      const f = Math.round(size * 0.38);
      ctx.font = '900 ' + f + 'px ' + FONT_MINCHO;
      ctx.fillText(text[0], 0, -size * 0.19);
      ctx.fillText(text[1], 0, size * 0.21);
    } else if (text.length === 3) {
      // 3文字（片想い）：縦3文字
      const f = Math.round(size * 0.27);
      ctx.font = '900 ' + f + 'px ' + FONT_MINCHO;
      ctx.fillText(text[0], 0, -size * 0.27);
      ctx.fillText(text[1], 0, 0);
      ctx.fillText(text[2], 0, size * 0.27);
    } else if (text.length === 4) {
      // 4文字（百発百中）：右列から2×2縦組み
      const f = Math.round(size * 0.31);
      ctx.font = '900 ' + f + 'px ' + FONT_MINCHO;
      ctx.fillText(text[0], size * 0.19, -size * 0.19);
      ctx.fillText(text[1], size * 0.19, size * 0.20);
      ctx.fillText(text[2], -size * 0.19, -size * 0.19);
      ctx.fillText(text[3], -size * 0.19, size * 0.20);
    } else {
      // 5文字（要経過観察）：2列縦組み風
      const f = Math.round(size * 0.23);
      ctx.font = '900 ' + f + 'px ' + FONT_MINCHO;
      ctx.fillText(text[0], size * 0.18, -size * 0.25);
      ctx.fillText(text[1], size * 0.18, 0);
      ctx.fillText(text[2], size * 0.18, size * 0.25);
      ctx.fillText(text[3], -size * 0.18, -size * 0.13);
      ctx.fillText(text[4], -size * 0.18, size * 0.16);
    }

    // 判子のかすれ点々（紙色）
    ctx.fillStyle = COL.PAPER;
    ctx.globalAlpha = 0.55;
    for (let i = 0; i < 14; i++) {
      const px = hash(1078, i, 0) * half * 0.85;
      const py = hash(1079, i, 0) * half * 0.85;
      ctx.fillRect(px, py, 2.2, 1.5);
    }
    ctx.restore();
  }

  function wrapJapanese(ctx, text, maxW) {
    const lines = [];
    let cur = '';
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ctx.measureText(cur + ch).width > maxW && cur.length > 0) {
        lines.push(cur);
        cur = ch;
      } else {
        cur += ch;
      }
    }
    if (cur) lines.push(cur);
    return lines;
  }

  // =========================================================================
  // モード2「当てろ」描画関数群（4色・ふるえ線・版ずれ・ハッチング厳守）
  // =========================================================================

  // 小さな唇アイコン（HUD命中インジケータ・当てる切符の目印用）
  function drawMiniLipIcon(ctx, cx, cy, r, filled, boil, id) {
    const lw = r * 1.35;
    const lh = r * 0.85;
    const upper = [
      [cx - lw, cy],
      [cx - lw * 0.48, cy - lh * 0.72],
      [cx - lw * 0.18, cy - lh * 0.92],
      [cx, cy - lh * 0.45],
      [cx + lw * 0.20, cy - lh * 0.90],
      [cx + lw * 0.50, cy - lh * 0.68],
      [cx + lw, cy],
      [cx + lw * 0.55, cy + lh * 0.76],
      [cx, cy + lh * 0.96],
      [cx - lw * 0.58, cy + lh * 0.74]
    ];
    offsetFillPoly(ctx, upper, filled ? COL.LIP : COL.PAPER, filled ? 0.94 : 0.82, 0.9, 0.8, id, boil);
    wobblePoly(ctx, upper, {
      closed: true, boil: boil, id: id + 2,
      width: 1.35, amp: 0.45, color: filled ? COL.LIP : COL.INK, stepLen: 8
    });
    wobbleLine(ctx, cx - lw * 0.88, cy, cx + lw * 0.88, cy, {
      boil: boil, id: id + 14, width: 1.1, amp: 0.35, color: COL.INK, alpha: filled ? 0.65 : 0.45
    });
  }

  // 汎用・明朝紙帯バナー（「既成事実。」「また、明日。」「おっさん側の視点が 解放されました」）
  function drawAteruBanner(ctx, viewW, viewH, text, alpha, boil, opts) {
    const o = opts || {};
    const a = Math.max(0, Math.min(1, alpha));
    if (a <= 0.01) return;

    const fontSize = o.fontSize || Math.round(Math.min(viewW * 0.092, 48));
    ctx.save();
    ctx.font = '900 ' + fontSize + 'px ' + FONT_MINCHO;
    const measured = ctx.measureText(text).width;
    const bandW = Math.min(viewW - 22, Math.max(measured + fontSize * 1.9, 260));
    const bandH = Math.round(fontSize * 2.1);
    const bx = viewW * 0.5 - bandW * 0.5;
    const by = viewH * (o.yRatio != null ? o.yRatio : 0.42) - bandH * 0.5;

    const pts = [
      [bx, by],
      [bx + bandW, by],
      [bx + bandW, by + bandH],
      [bx, by + bandH]
    ];

    ctx.globalAlpha = a;
    offsetFillPoly(ctx, pts, COL.SKIN, 0.28, 3.5, 4, 2101, boil);
    offsetFillPoly(ctx, pts, COL.PAPER, 0.96, 0, 0, 2102, boil);
    wobblePoly(ctx, pts, { closed: true, boil: boil, id: 2103, width: 2.6, amp: 1.2, stepLen: 20 });
    wobbleLine(ctx, bx + 8, by + 6, bx + bandW - 8, by + 6, {
      boil: boil, id: 2106, width: 1.1, amp: 0.6, alpha: 0.55, stepLen: 24
    });
    wobbleLine(ctx, bx + 8, by + bandH - 6, bx + bandW - 8, by + bandH - 6, {
      boil: boil, id: 2107, width: 1.1, amp: 0.6, alpha: 0.55, stepLen: 24
    });

    ctx.fillStyle = o.accentColor || COL.INK;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, viewW * 0.5, by + bandH * 0.52, bandW - 24);
    ctx.restore();
  }

  // ねらいの照準（指の位置に出るふるえ線の小さな唇型の枠）
  function drawAimReticle(ctx, x, y, chargeTime, boil, opts) {
    const o = opts || {};
    const tier = chargeTime >= 1.2 ? 2 : (chargeTime >= 0.4 ? 1 : 0);
    const baseR = tier === 2 ? 32 : (tier === 1 ? 24 : 18);
    const pulse = 1 + Math.sin((o.time || 0) * (10 + tier * 4)) * 0.05;
    const lw = baseR * pulse;
    const lh = baseR * 0.62 * pulse;

    ctx.save();
    ctx.translate(x, y);

    const upper = [
      [-lw, 0],
      [-lw * 0.52, -lh * 0.62],
      [-lw * 0.22, -lh * 0.94],
      [0, -lh * 0.48],
      [lw * 0.24, -lh * 0.92],
      [lw * 0.54, -lh * 0.60],
      [lw, 0],
      [lw * 0.62, lh * 0.78],
      [0, lh * 0.98],
      [-lw * 0.62, lh * 0.76]
    ];

    // 唇型の照準枠（口紅色、ためが強いほど太く＋しずく）
    wobblePoly(ctx, upper, {
      closed: true, boil: boil, id: 2200,
      width: tier === 2 ? 2.8 : (tier === 1 ? 2.2 : 1.8),
      amp: 0.95, color: COL.LIP, alpha: 0.9, stepLen: 10
    });
    // 中央の合わせ線と小さな十字
    wobbleLine(ctx, -lw * 0.65, 0, lw * 0.65, 0, {
      boil: boil, id: 2215, width: 1.2, amp: 0.5, color: COL.LIP, alpha: 0.65
    });
    wobbleLine(ctx, 0, -lh * 0.45, 0, lh * 0.45, {
      boil: boil, id: 2216, width: 1.2, amp: 0.5, color: COL.INK, alpha: 0.55
    });

    // しめり気多め到達（1.2秒以上）：照準のまわりにしずく
    if (tier === 2) {
      for (let i = 0; i < 3; i++) {
        const phase = ((o.time || 0) * 2.2 + i * 0.33) % 1;
        const dx = (i - 1) * lw * 0.55;
        const dy = lh * 0.85 + phase * 18;
        drawSweatDrop(ctx, dx, dy, 4.2 * (1 - phase * 0.35), boil, 2220 + i * 3);
      }
    }

    ctx.restore();
  }

  // =========================================================================
  // 青年（向かいのホームに立つ就活生・スーツ＋リュック・ゆるい顔・特技4種・青ざめ・真っ白）
  // =========================================================================
  function drawYouth(ctx, sx, sy, scale, boil, st) {
    const time = st.time || 0;
    const hits = st.hits || 0;          // 0..3
    const crouch = st.crouch || 0;      // 0..1 しゃがみ
    const lean = st.lean || 0;          // -1..1 上半身そらし
    const stun = st.stunTimer || 0;     // >0 びくっと固まる
    const hiding = st.hiding || 'none'; // 'none' | 'pillar' | 'bench'
    const shield = st.shield || 'none'; // 'none' | 'newspaper' | 'backpack'
    const paperHits = st.paperHits || 0;
    const paperMarks = st.paperMarks || [];
    const faceMarks = st.faceMarks || [];
    const desp = st.desperation || 0;   // 0..3 時間経過で必死
    const whiteOut = !!st.whiteOut;     // 3発目勝ち演出：真っ白（線画のみ）
    const sitting = !!st.sitting;       // 勝ち演出：ベンチに座りこみ
    const soulP = st.soulProgress || 0; // 0..1 魂がふわっと出る
    const isBlink = !!st.isBlinking;

    const strokeW = Math.max(1.4, Math.min(3.3, scale * 0.025));
    const tremor = (stun > 0 ? 3.2 : (hits >= 2 && !whiteOut ? 1.4 : (desp >= 3 && !whiteOut ? 0.9 : 0)));
    const jx = tremor ? Math.sin(time * 52) * tremor : 0;
    const jy = tremor ? Math.cos(time * 59) * tremor * 0.65 : 0;
    const breathe = whiteOut ? 0 : Math.sin(time * (2.6 + desp * 0.6)) * scale * 0.02;

    // しゃがみによる沈み込み量
    const crouchDrop = crouch * scale * 0.62;
    const sitDrop = sitting ? scale * 0.34 : 0;

    ctx.save();
    ctx.translate(sx + jx, sy + jy + breathe);

    // ---- 1. 下半身（スーツのズボンと革靴） ----
    const hipY = scale * 0.96 + crouchDrop * 0.65 + sitDrop;
    const footY = scale * 1.78;
    const legSpread = scale * (0.19 + crouch * 0.14);

    if (sitting) {
      // ベンチにすとんと座りこんだ脚（前に投げ出し気味）
      const legL = [
        [-scale * 0.28, hipY - scale * 0.08],
        [-scale * 0.04, hipY - scale * 0.08],
        [-scale * 0.08, footY - scale * 0.05],
        [-scale * 0.34, footY - scale * 0.05]
      ];
      const legR = [
        [scale * 0.04, hipY - scale * 0.08],
        [scale * 0.28, hipY - scale * 0.08],
        [scale * 0.34, footY - scale * 0.05],
        [scale * 0.08, footY - scale * 0.05]
      ];
      offsetFillPoly(ctx, legL, COL.PAPER, 1, 0, 0, 2300, boil);
      offsetFillPoly(ctx, legR, COL.PAPER, 1, 0, 0, 2301, boil);
      wobblePoly(ctx, legL, { closed: true, boil: boil, id: 2302, width: strokeW, amp: 1.0 });
      wobblePoly(ctx, legR, { closed: true, boil: boil, id: 2308, width: strokeW, amp: 1.0 });
    } else {
      const kneeY = hipY + (footY - hipY) * 0.52;
      const kneeOut = crouch * scale * 0.16;
      const legL = [
        [-scale * 0.30, hipY - scale * 0.06],
        [-scale * 0.03, hipY - scale * 0.06],
        [-legSpread + scale * 0.08 - kneeOut, kneeY],
        [-legSpread + scale * 0.06, footY],
        [-legSpread - scale * 0.15, footY],
        [-legSpread - scale * 0.16 - kneeOut, kneeY]
      ];
      const legR = [
        [scale * 0.03, hipY - scale * 0.06],
        [scale * 0.30, hipY - scale * 0.06],
        [legSpread + scale * 0.16 + kneeOut, kneeY],
        [legSpread + scale * 0.15, footY],
        [legSpread - scale * 0.06, footY],
        [legSpread - scale * 0.08 + kneeOut, kneeY]
      ];
      offsetFillPoly(ctx, legL, COL.PAPER, 1, 0, 0, 2310, boil);
      offsetFillPoly(ctx, legR, COL.PAPER, 1, 0, 0, 2311, boil);
      if (!whiteOut) {
        offsetFillPoly(ctx, legL, COL.INK, 0.14, 1.5, 1.5, 2312, boil);
        offsetFillPoly(ctx, legR, COL.INK, 0.14, 1.5, 1.5, 2313, boil);
        hatchPoly(ctx, legL, { spacing: Math.max(4, scale * 0.055), angle: Math.PI * 0.25, alpha: 0.52, width: 1.1, boil: boil, id: 2314 });
        hatchPoly(ctx, legR, { spacing: Math.max(4, scale * 0.055), angle: Math.PI * 0.25, alpha: 0.52, width: 1.1, boil: boil, id: 2315 });
      }
      wobblePoly(ctx, legL, { closed: true, boil: boil, id: 2316, width: strokeW, amp: 1.0, stepLen: 14 });
      wobblePoly(ctx, legR, { closed: true, boil: boil, id: 2324, width: strokeW, amp: 1.0, stepLen: 14 });

      // 黒い革靴
      const shoeL = makeOrganicEllipsePts(-legSpread - scale * 0.06, footY + scale * 0.03, scale * 0.15, scale * 0.06, 8, 2332, 0.06);
      const shoeR = makeOrganicEllipsePts(legSpread + scale * 0.06, footY + scale * 0.03, scale * 0.15, scale * 0.06, 8, 2333, 0.06);
      offsetFillPoly(ctx, shoeL, whiteOut ? COL.PAPER : COL.INK, whiteOut ? 1 : 0.85, 1, 1, 2334, boil);
      offsetFillPoly(ctx, shoeR, whiteOut ? COL.PAPER : COL.INK, whiteOut ? 1 : 0.85, 1, 1, 2335, boil);
      wobblePoly(ctx, shoeL, { closed: true, boil: boil, id: 2336, width: strokeW * 0.85, amp: 0.7 });
      wobblePoly(ctx, shoeR, { closed: true, boil: boil, id: 2342, width: strokeW * 0.85, amp: 0.7 });
    }

    // ---- 2. 上半身グループ（しゃがみ＋そらし傾き適用） ----
    ctx.save();
    const pivotY = hipY;
    ctx.translate(lean * scale * 0.18, pivotY);
    if (lean) ctx.rotate(lean * 0.34);
    ctx.translate(0, -pivotY + crouchDrop * 0.42 + (sitting ? scale * 0.30 : 0));

    const torsoTop = scale * 0.25;
    const torsoBot = scale * 1.04;
    const shW = scale * 0.56;
    const waistW = scale * 0.43;

    // 後ろに背負った黒いリュック（丸みのある肩の後ろからはみ出して見える）
    if (shield !== 'backpack') {
      const bpPts = [
        [-shW * 0.88, torsoTop - scale * 0.05],
        [shW * 0.88, torsoTop - scale * 0.05],
        [shW * 1.12, torsoTop + scale * 0.16],
        [shW * 1.08, torsoBot - scale * 0.06],
        [shW * 0.84, torsoBot + scale * 0.02],
        [-shW * 0.84, torsoBot + scale * 0.02],
        [-shW * 1.08, torsoBot - scale * 0.06],
        [-shW * 1.12, torsoTop + scale * 0.16]
      ];
      offsetFillPoly(ctx, bpPts, COL.PAPER, 1, 0, 0, 2348, boil);
      if (!whiteOut) {
        offsetFillPoly(ctx, bpPts, COL.INK, 0.32, 2, 2, 2349, boil);
        hatchPoly(ctx, bpPts, { spacing: Math.max(4, scale * 0.048), angle: -Math.PI * 0.25, alpha: 0.68, width: 1.2, boil: boil, id: 2350 });
      }
      wobblePoly(ctx, bpPts, { closed: true, boil: boil, id: 2351, width: strokeW, amp: 1.1, stepLen: 14 });
    }

    // 就活スーツ上着（墨のハッチング塗り）
    const jacketPts = [
      [-shW * 0.96, torsoTop + scale * 0.05],
      [-shW * 0.34, torsoTop - scale * 0.05],
      [0, torsoTop + scale * 0.02],
      [shW * 0.34, torsoTop - scale * 0.05],
      [shW * 0.96, torsoTop + scale * 0.05],
      [shW * 1.04, torsoTop + scale * 0.42],
      [waistW * 1.06, torsoBot],
      [-waistW * 1.06, torsoBot],
      [-shW * 1.04, torsoTop + scale * 0.42]
    ];
    offsetFillPoly(ctx, jacketPts, COL.PAPER, 1, 0, 0, 2360, boil);
    if (!whiteOut) {
      offsetFillPoly(ctx, jacketPts, COL.INK, 0.16, 2.2, 2.0, 2361, boil);
      hatchPoly(ctx, jacketPts, { spacing: Math.max(4, scale * 0.052), angle: Math.PI * 0.26, alpha: 0.54, width: 1.15, boil: boil, id: 2362 });
    }
    wobblePoly(ctx, jacketPts, { closed: true, boil: boil, id: 2363, width: strokeW, amp: 1.2, stepLen: 14 });

    // 白いワイシャツのVゾーン
    const shirtV = [
      [-shW * 0.32, torsoTop - scale * 0.03],
      [shW * 0.32, torsoTop - scale * 0.03],
      [0, torsoTop + scale * 0.56]
    ];
    offsetFillPoly(ctx, shirtV, COL.PAPER, 1, 0, 0, 2375, boil);
    wobblePoly(ctx, shirtV, { closed: true, boil: boil, id: 2376, width: strokeW * 0.85, amp: 0.8 });

    // 襟（ラペル）
    wobbleLine(ctx, -shW * 0.34, torsoTop - scale * 0.02, -shW * 0.46, torsoTop + scale * 0.24, { boil: boil, id: 2380, width: strokeW * 0.8 });
    wobbleLine(ctx, -shW * 0.46, torsoTop + scale * 0.24, 0, torsoTop + scale * 0.56, { boil: boil, id: 2381, width: strokeW * 0.8 });
    wobbleLine(ctx, shW * 0.34, torsoTop - scale * 0.02, shW * 0.46, torsoTop + scale * 0.24, { boil: boil, id: 2382, width: strokeW * 0.8 });
    wobbleLine(ctx, shW * 0.46, torsoTop + scale * 0.24, 0, torsoTop + scale * 0.56, { boil: boil, id: 2383, width: strokeW * 0.8 });

    // ネクタイ（墨色！口紅色ではない）
    const tiePts = [
      [-scale * 0.055, torsoTop + scale * 0.04],
      [scale * 0.055, torsoTop + scale * 0.04],
      [scale * 0.085, torsoTop + scale * 0.44],
      [0, torsoTop + scale * 0.55],
      [-scale * 0.085, torsoTop + scale * 0.44]
    ];
    offsetFillPoly(ctx, tiePts, whiteOut ? COL.PAPER : COL.INK, whiteOut ? 1 : 0.82, 1, 1, 2385, boil);
    wobblePoly(ctx, tiePts, { closed: true, boil: boil, id: 2386, width: strokeW * 0.75, amp: 0.6 });

    // リュックの肩ひも（背負っているとき）
    if (shield !== 'backpack') {
      const strapL = [
        [-shW * 0.74, torsoTop + scale * 0.01],
        [-shW * 0.52, torsoTop - scale * 0.01],
        [-shW * 0.56, torsoTop + scale * 0.68],
        [-shW * 0.80, torsoTop + scale * 0.66]
      ];
      const strapR = [
        [shW * 0.52, torsoTop - scale * 0.01],
        [shW * 0.74, torsoTop + scale * 0.01],
        [shW * 0.80, torsoTop + scale * 0.66],
        [shW * 0.56, torsoTop + scale * 0.68]
      ];
      offsetFillPoly(ctx, strapL, whiteOut ? COL.PAPER : COL.INK, whiteOut ? 1 : 0.72, 0.8, 0.8, 2392, boil);
      offsetFillPoly(ctx, strapR, whiteOut ? COL.PAPER : COL.INK, whiteOut ? 1 : 0.72, 0.8, 0.8, 2393, boil);
      wobblePoly(ctx, strapL, { closed: true, boil: boil, id: 2394, width: strokeW * 0.75, amp: 0.7 });
      wobblePoly(ctx, strapR, { closed: true, boil: boil, id: 2398, width: strokeW * 0.75, amp: 0.7 });
    }

    // 通常の腕（新聞やリュックを持っていないとき）
    if (shield === 'none') {
      const armRaise = stun > 0 ? -scale * 0.25 : (sitting ? scale * 0.14 : 0);
      const armL = [
        [-shW * 0.94, torsoTop + scale * 0.12],
        [-shW * 1.18, torsoTop + scale * 0.78 + armRaise],
        [-shW * 0.96, torsoTop + scale * 0.84 + armRaise],
        [-shW * 0.76, torsoTop + scale * 0.34]
      ];
      const armR = [
        [shW * 0.94, torsoTop + scale * 0.12],
        [shW * 1.18, torsoTop + scale * 0.78 + armRaise],
        [shW * 0.96, torsoTop + scale * 0.84 + armRaise],
        [shW * 0.76, torsoTop + scale * 0.34]
      ];
      offsetFillPoly(ctx, armL, COL.PAPER, 1, 0, 0, 2402, boil);
      offsetFillPoly(ctx, armR, COL.PAPER, 1, 0, 0, 2403, boil);
      if (!whiteOut) {
        offsetFillPoly(ctx, armL, COL.INK, 0.16, 1.5, 1.5, 2404, boil);
        offsetFillPoly(ctx, armR, COL.INK, 0.16, 1.5, 1.5, 2405, boil);
        hatchPoly(ctx, armL, { spacing: Math.max(4, scale * 0.055), angle: Math.PI * 0.25, alpha: 0.5, width: 1.1, boil: boil, id: 2406 });
        hatchPoly(ctx, armR, { spacing: Math.max(4, scale * 0.055), angle: Math.PI * 0.25, alpha: 0.5, width: 1.1, boil: boil, id: 2407 });
      }
      wobblePoly(ctx, armL, { closed: true, boil: boil, id: 2408, width: strokeW, amp: 1.0 });
      wobblePoly(ctx, armR, { closed: true, boil: boil, id: 2414, width: strokeW, amp: 1.0 });

      // 手先
      const hL = makeOrganicEllipsePts(-shW * 1.08, torsoTop + scale * 0.85 + armRaise, scale * 0.10, scale * 0.11, 8, 2420, 0.07);
      const hR = makeOrganicEllipsePts(shW * 1.08, torsoTop + scale * 0.85 + armRaise, scale * 0.10, scale * 0.11, 8, 2421, 0.07);
      offsetFillPoly(ctx, hL, whiteOut ? COL.PAPER : COL.SKIN, 1, 1.2, 1.2, 2422, boil);
      offsetFillPoly(ctx, hR, whiteOut ? COL.PAPER : COL.SKIN, 1, 1.2, 1.2, 2423, boil);
      wobblePoly(ctx, hL, { closed: true, boil: boil, id: 2424, width: strokeW * 0.85, amp: 0.7 });
      wobblePoly(ctx, hR, { closed: true, boil: boil, id: 2428, width: strokeW * 0.85, amp: 0.7 });
    }

    // ---- 3. 首と頭（ゆるい顔・短髪・青ざめ・頬のキスマーク） ----
    const headY = -scale * 0.22;
    const headRx = scale * 0.44;
    const headRy = scale * 0.54;

    // 首
    const neckPts = [
      [-scale * 0.14, torsoTop - scale * 0.14],
      [scale * 0.14, torsoTop - scale * 0.14],
      [scale * 0.16, torsoTop + scale * 0.08],
      [-scale * 0.16, torsoTop + scale * 0.08]
    ];
    offsetFillPoly(ctx, neckPts, COL.PAPER, 1, 0, 0, 2432, boil);
    if (!whiteOut) {
      const skinA = hits === 0 ? 1 : (hits === 1 ? 0.58 : 0.28);
      offsetFillPoly(ctx, neckPts, COL.SKIN, skinA, 1.8, 1.5, 2433, boil);
    }
    wobblePoly(ctx, neckPts, { closed: true, boil: boil, id: 2434, width: strokeW * 0.85, amp: 0.7 });

    ctx.save();
    ctx.translate(0, headY);
    if (stun > 0) ctx.rotate(Math.sin(time * 38) * 0.07);
    else if (whiteOut) ctx.rotate(0.14);

    // 耳
    const earL = makeOrganicEllipsePts(-headRx * 0.96, scale * 0.03, scale * 0.09, scale * 0.14, 8, 2438, 0.08);
    const earR = makeOrganicEllipsePts(headRx * 0.96, scale * 0.04, scale * 0.09, scale * 0.14, 8, 2439, 0.08);
    offsetFillPoly(ctx, earL, COL.PAPER, 1, 0, 0, 2440, boil);
    offsetFillPoly(ctx, earR, COL.PAPER, 1, 0, 0, 2441, boil);
    if (!whiteOut) {
      const skinA = hits === 0 ? 1 : (hits === 1 ? 0.58 : 0.28);
      offsetFillPoly(ctx, earL, COL.SKIN, skinA, 1.8, 1.4, 2442, boil);
      offsetFillPoly(ctx, earR, COL.SKIN, skinA, 1.8, 1.4, 2443, boil);
    }
    wobblePoly(ctx, earL, { closed: true, boil: boil, id: 2444, width: strokeW * 0.85, amp: 0.7 });
    wobblePoly(ctx, earR, { closed: true, boil: boil, id: 2448, width: strokeW * 0.85, amp: 0.7 });

    // 顔輪郭（ゆるいいびつ楕円）
    const facePts = makeOrganicEllipsePts(0, 0, headRx, headRy, 16, 2452, 0.055);
    offsetFillPoly(ctx, facePts, COL.PAPER, 1, 0, 0, 2453, boil);
    if (!whiteOut) {
      // 当たるたびに青ざめる（肌色を紙色寄りに薄く）
      const skinA = hits === 0 ? 1 : (hits === 1 ? 0.58 : 0.28);
      offsetFillPoly(ctx, facePts, COL.SKIN, skinA, 2.4, 2.0, 2454, boil);
    }

    // 額の青ざめ縦線（1発以上で増える）
    if (hits >= 1 && !whiteOut) {
      const gloomCount = hits >= 2 ? 7 : 4;
      for (let i = 0; i < gloomCount; i++) {
        const gx = -headRx * 0.56 + (i / Math.max(1, gloomCount - 1)) * headRx * 1.12;
        const gLen = headRy * (hits >= 2 ? 0.52 : 0.34) + (i % 2) * scale * 0.04;
        wobbleLine(ctx, gx, -headRy * 0.72, gx, -headRy * 0.72 + gLen, {
          boil: boil, id: 2456 + i, width: strokeW * 0.62, amp: 0.45, color: COL.INK, alpha: hits >= 2 ? 0.62 : 0.42
        });
      }
    }

    wobblePoly(ctx, facePts, { closed: true, boil: boil, id: 2465, width: strokeW, amp: 1.1, stepLen: 12 });

    // 短髪（就活生らしい短め前髪・墨ハッチ塗り。真っ白時は線画だけ）
    const hairPts = [
      [-headRx * 1.02, -headRy * 0.06],
      [-headRx * 1.06, -headRy * 0.52],
      [-headRx * 0.78, -headRy * 0.98],
      [-headRx * 0.22, -headRy * 1.14],
      [headRx * 0.34, -headRy * 1.10],
      [headRx * 0.86, -headRy * 0.90],
      [headRx * 1.06, -headRy * 0.44],
      [headRx * 1.00, -headRy * 0.04],
      [headRx * 0.76, -headRy * 0.36],
      [headRx * 0.42, -headRy * 0.50],
      [headRx * 0.14, -headRy * 0.34],
      [-headRx * 0.16, -headRy * 0.52],
      [-headRx * 0.54, -headRy * 0.38],
      [-headRx * 0.80, -headRy * 0.24]
    ];
    offsetFillPoly(ctx, hairPts, COL.PAPER, 1, 0, 0, 2480, boil);
    if (!whiteOut) {
      offsetFillPoly(ctx, hairPts, COL.INK, 0.28, 1.4, 1.2, 2481, boil);
      hatchPoly(ctx, hairPts, { spacing: Math.max(3.5, scale * 0.042), angle: Math.PI * 0.22, alpha: 0.78, width: 1.2, boil: boil, id: 2482 });
    }
    wobblePoly(ctx, hairPts, { closed: true, boil: boil, id: 2483, width: strokeW * 0.95, amp: 0.9, stepLen: 10 });

    // 眉（困り眉→必死眉→白目抜け）
    const eyeSpan = scale * 0.18;
    const eyeY = -scale * 0.02;
    const browY = eyeY - scale * 0.14;
    if (whiteOut) {
      // 燃え尽き水平眉
      wobbleLine(ctx, -eyeSpan - scale * 0.09, browY + 2, -eyeSpan + scale * 0.08, browY + 2, { boil: boil, id: 2500, width: strokeW * 0.7 });
      wobbleLine(ctx, eyeSpan - scale * 0.08, browY + 2, eyeSpan + scale * 0.09, browY + 2, { boil: boil, id: 2501, width: strokeW * 0.7 });
    } else if (stun > 0 || hits >= 2 || desp >= 2) {
      // 強い困り八の字眉
      wobbleLine(ctx, -eyeSpan - scale * 0.10, browY + scale * 0.05, -eyeSpan + scale * 0.08, browY - scale * 0.05, { boil: boil, id: 2500, width: strokeW * 0.85 });
      wobbleLine(ctx, eyeSpan - scale * 0.08, browY - scale * 0.05, eyeSpan + scale * 0.10, browY + scale * 0.05, { boil: boil, id: 2501, width: strokeW * 0.85 });
    } else {
      // 「え？」の困り顔眉
      wobbleLine(ctx, -eyeSpan - scale * 0.09, browY + scale * 0.02, -eyeSpan + scale * 0.08, browY - scale * 0.02, { boil: boil, id: 2500, width: strokeW * 0.8 });
      wobbleLine(ctx, eyeSpan - scale * 0.08, browY - scale * 0.02, eyeSpan + scale * 0.09, browY + scale * 0.02, { boil: boil, id: 2501, width: strokeW * 0.8 });
    }

    // 目（ゆるい点目 / びくっと見開き / 真っ白のうつろな白目）
    if (whiteOut) {
      const eL = makeOrganicEllipsePts(-eyeSpan, eyeY, scale * 0.065, scale * 0.065, 8, 2504, 0.05);
      const eR = makeOrganicEllipsePts(eyeSpan, eyeY, scale * 0.065, scale * 0.065, 8, 2505, 0.05);
      wobblePoly(ctx, eL, { closed: true, boil: boil, id: 2506, width: strokeW * 0.75, amp: 0.5 });
      wobblePoly(ctx, eR, { closed: true, boil: boil, id: 2510, width: strokeW * 0.75, amp: 0.5 });
    } else if (stun > 0) {
      // びくっと目を見開く（＞ ＜ ではなく小さな白目＋点）
      const eL = makeOrganicEllipsePts(-eyeSpan, eyeY, scale * 0.075, scale * 0.085, 8, 2504, 0.05);
      const eR = makeOrganicEllipsePts(eyeSpan, eyeY, scale * 0.075, scale * 0.085, 8, 2505, 0.05);
      offsetFillPoly(ctx, eL, COL.PAPER, 1, 0, 0, 2506, boil);
      offsetFillPoly(ctx, eR, COL.PAPER, 1, 0, 0, 2507, boil);
      wobblePoly(ctx, eL, { closed: true, boil: boil, id: 2508, width: strokeW * 0.8, amp: 0.4 });
      wobblePoly(ctx, eR, { closed: true, boil: boil, id: 2512, width: strokeW * 0.8, amp: 0.4 });
      ctx.fillStyle = COL.INK;
      ctx.beginPath();
      ctx.arc(-eyeSpan, eyeY, Math.max(1.8, scale * 0.026), 0, Math.PI * 2);
      ctx.arc(eyeSpan, eyeY, Math.max(1.8, scale * 0.026), 0, Math.PI * 2);
      ctx.fill();
    } else if (isBlink) {
      wobbleLine(ctx, -eyeSpan - scale * 0.06, eyeY, -eyeSpan + scale * 0.06, eyeY, { boil: boil, id: 2504, width: strokeW * 0.8 });
      wobbleLine(ctx, eyeSpan - scale * 0.06, eyeY, eyeSpan + scale * 0.06, eyeY, { boil: boil, id: 2505, width: strokeW * 0.8 });
    } else {
      ctx.fillStyle = COL.INK;
      const dotR = Math.max(2.2, scale * 0.036);
      ctx.beginPath();
      ctx.arc(-eyeSpan, eyeY, dotR, 0, Math.PI * 2);
      ctx.arc(eyeSpan, eyeY, dotR, 0, Math.PI * 2);
      ctx.fill();
    }

    // 鼻（小さなゆるい線）
    wobbleLine(ctx, 0, scale * 0.02, scale * 0.03, scale * 0.13, { boil: boil, id: 2518, width: strokeW * 0.72, amp: 0.45 });

    // 口
    const mouthY = scale * 0.27;
    if (whiteOut) {
      // 魂が出るぽかん口
      const mPts = makeOrganicEllipsePts(0, mouthY, scale * 0.09, scale * 0.075, 8, 2520, 0.06);
      wobblePoly(ctx, mPts, { closed: true, boil: boil, id: 2521, width: strokeW * 0.8, amp: 0.5 });
      // 口からふわっと出る小さな魂（ふるえ線のゆるい白いもや）
      if (soulP > 0.02) {
        const sLift = soulP * scale * 0.72 + scale * 0.16;
        const sSway = Math.sin(time * 3.8) * scale * 0.08;
        const sxSoul = scale * 0.34 + soulP * scale * 0.26 + sSway;
        const sySoul = mouthY - sLift;
        const sr = scale * (0.16 + Math.min(0.14, soulP * 0.16));
        const soulPts = [
          [sxSoul, sySoul - sr * 1.05],
          [sxSoul + sr * 0.85, sySoul - sr * 0.45],
          [sxSoul + sr * 0.72, sySoul + sr * 0.40],
          [sxSoul + sr * 0.14, sySoul + sr * 0.92],
          [sxSoul - sr * 0.42, sySoul + sr * 1.48],
          [sxSoul - sr * 0.32, sySoul + sr * 0.72],
          [sxSoul - sr * 0.80, sySoul + sr * 0.22],
          [sxSoul - sr * 0.76, sySoul - sr * 0.56]
        ];
        ctx.save();
        ctx.globalAlpha = Math.min(1, soulP * 2.5) * (1 - Math.max(0, soulP - 0.85) * 3.5);
        offsetFillPoly(ctx, soulPts, COL.PAPER, 0.96, 0, 0, 2524, boil);
        wobblePoly(ctx, soulPts, { closed: true, boil: boil, id: 2525, width: strokeW * 0.85, amp: 0.85, alpha: 0.88, stepLen: 10 });
        ctx.restore();
      }
    } else if (stun > 0) {
      // 驚きの小さい丸口
      const mPts = makeOrganicEllipsePts(0, mouthY, scale * 0.08, scale * 0.10, 8, 2520, 0.06);
      offsetFillPoly(ctx, mPts, COL.INK, 0.8, 0, 0, 2521, boil);
      wobblePoly(ctx, mPts, { closed: true, boil: boil, id: 2522, width: strokeW * 0.8, amp: 0.4 });
    } else if (hits >= 1 || desp >= 2) {
      // 震える波線口
      wobblePoly(ctx, [
        [-scale * 0.13, mouthY + 2],
        [-scale * 0.05, mouthY - 2],
        [scale * 0.04, mouthY + 2],
        [scale * 0.13, mouthY - 1]
      ], { closed: false, boil: boil, id: 2520, width: strokeW * 0.8, amp: 0.5 });
    } else {
      // ゆるい「え？」口
      wobbleLine(ctx, -scale * 0.09, mouthY, scale * 0.09, mouthY + 2, { boil: boil, id: 2520, width: strokeW * 0.8, amp: 0.45 });
    }

    // 汗（必死度・被弾で増える）
    if (!whiteOut) {
      if (desp >= 1 || hits >= 1) {
        drawSweatDrop(ctx, headRx * 0.74, -headRy * 0.24 + ((time * 20) % (scale * 0.12)), scale * 0.072, boil, 2530);
      }
      if (desp >= 2 || hits >= 2) {
        drawSweatDrop(ctx, -headRx * 0.78, -headRy * 0.10 + ((time * 24 + 5) % (scale * 0.14)), scale * 0.075, boil, 2534);
      }
    }

    // 頬・顔に当たったキスマーク（口紅色）
    for (let i = 0; i < faceMarks.length; i++) {
      const m = faceMarks[i];
      drawKissMark(ctx, {
        id: m.id || (6100 + i * 29),
        x: m.nx * headRx,
        y: m.ny * headRy,
        size: Math.max(8, scale * 0.18),
        rot: m.rot || ((i % 2 === 0 ? -0.22 : 0.24)),
        alpha: whiteOut ? 0.55 : 0.88
      }, boil);
    }

    ctx.restore(); // head

    // ---- 4. 特技の防御アイテム（前面レイヤー：新聞盾 / リュック前抱え） ----
    if (shield === 'newspaper' && !whiteOut) {
      const nw = scale * 1.48;
      const nh = scale * 1.12;
      const nx = -nw * 0.5;
      const ny = -scale * 0.66;
      const pPts = [
        [nx, ny],
        [nx + nw, ny - scale * 0.03],
        [nx + nw - scale * 0.04, ny + nh],
        [nx + scale * 0.03, ny + nh + scale * 0.02]
      ];
      offsetFillPoly(ctx, pPts, COL.PAPER, 0.98, 0, 0, 2550, boil);
      offsetFillPoly(ctx, pPts, COL.SKIN, 0.14, 2, 2, 2551, boil);
      wobblePoly(ctx, pPts, { closed: true, boil: boil, id: 2552, width: strokeW, amp: 1.1, stepLen: 14 });
      // 中央の折り目
      wobbleLine(ctx, 0, ny, 0, ny + nh, { boil: boil, id: 2558, width: strokeW * 0.7, amp: 0.7, alpha: 0.55 });
      // 見出しと記事の横線
      wobbleRect(ctx, nx + nw * 0.08, ny + nh * 0.10, nw * 0.36, nh * 0.16, {
        fill: COL.INK, fillAlpha: 0.75, fillDx: 0, fillDy: 0, boil: boil, id: 2560, width: 1.2
      });
      for (let r = 0; r < 5; r++) {
        const ly = ny + nh * (0.34 + r * 0.12);
        wobbleLine(ctx, nx + nw * 0.08, ly, nx + nw * 0.44, ly, { boil: boil, id: 2566 + r, width: 1.1, amp: 0.4, alpha: 0.55 });
        wobbleLine(ctx, nx + nw * 0.56, ly - nh * 0.14, nx + nw * 0.92, ly - nh * 0.14, { boil: boil, id: 2574 + r, width: 1.1, amp: 0.4, alpha: 0.55 });
      }
      // 1発受けた後の破れ目
      if (paperHits >= 1) {
        wobblePoly(ctx, [
          [nx + nw * 0.25, ny],
          [nx + nw * 0.32, ny + nh * 0.26],
          [nx + nw * 0.22, ny + nh * 0.44]
        ], { closed: false, boil: boil, id: 2582, width: strokeW * 1.1, amp: 0.9 });
      }
      // 新聞についたキスマーク
      for (let i = 0; i < paperMarks.length; i++) {
        const pm = paperMarks[i];
        drawKissMark(ctx, {
          id: pm.id || (6400 + i * 31),
          x: pm.ox * scale,
          y: pm.oy * scale,
          size: Math.max(10, scale * 0.22),
          rot: pm.rot || 0.15,
          alpha: 0.88
        }, boil);
      }
      // 新聞の左右をつかむ両手
      const nhL = makeOrganicEllipsePts(nx - scale * 0.02, ny + nh * 0.55, scale * 0.09, scale * 0.12, 8, 2588, 0.07);
      const nhR = makeOrganicEllipsePts(nx + nw + scale * 0.02, ny + nh * 0.55, scale * 0.09, scale * 0.12, 8, 2589, 0.07);
      offsetFillPoly(ctx, nhL, COL.SKIN, 1, 1, 1, 2590, boil);
      offsetFillPoly(ctx, nhR, COL.SKIN, 1, 1, 1, 2591, boil);
      wobblePoly(ctx, nhL, { closed: true, boil: boil, id: 2592, width: strokeW * 0.85, amp: 0.6 });
      wobblePoly(ctx, nhR, { closed: true, boil: boil, id: 2596, width: strokeW * 0.85, amp: 0.6 });
    } else if (shield === 'backpack' && !whiteOut) {
      // 黒いリュックを前に抱えて守る
      const bw = scale * 0.96;
      const bh = scale * 1.02;
      const bx = -bw * 0.5;
      const by = -scale * 0.10;
      const bPts = [
        [bx + bw * 0.12, by],
        [bx + bw * 0.88, by],
        [bx + bw, by + bh * 0.22],
        [bx + bw * 0.96, by + bh],
        [bx + bw * 0.04, by + bh],
        [bx, by + bh * 0.22]
      ];
      offsetFillPoly(ctx, bPts, COL.PAPER, 1, 0, 0, 2600, boil);
      offsetFillPoly(ctx, bPts, COL.INK, 0.36, 2, 2, 2601, boil);
      hatchPoly(ctx, bPts, { spacing: Math.max(3.8, scale * 0.045), angle: -Math.PI * 0.25, alpha: 0.72, width: 1.25, boil: boil, id: 2602 });
      wobblePoly(ctx, bPts, { closed: true, boil: boil, id: 2603, width: strokeW * 1.05, amp: 1.0, stepLen: 12 });
      // フロントポケットのファスナー線
      wobbleRect(ctx, bx + bw * 0.14, by + bh * 0.52, bw * 0.72, bh * 0.36, {
        boil: boil, id: 2610, width: strokeW * 0.8, amp: 0.7, color: COL.PAPER, alpha: 0.75
      });
      // 抱え込む両手
      const bhL = makeOrganicEllipsePts(bx - scale * 0.02, by + bh * 0.44, scale * 0.11, scale * 0.13, 8, 2616, 0.07);
      const bhR = makeOrganicEllipsePts(bx + bw + scale * 0.02, by + bh * 0.44, scale * 0.11, scale * 0.13, 8, 2617, 0.07);
      offsetFillPoly(ctx, bhL, COL.SKIN, 1, 1.2, 1.2, 2618, boil);
      offsetFillPoly(ctx, bhR, COL.SKIN, 1, 1.2, 1.2, 2619, boil);
      wobblePoly(ctx, bhL, { closed: true, boil: boil, id: 2620, width: strokeW * 0.9, amp: 0.6 });
      wobblePoly(ctx, bhR, { closed: true, boil: boil, id: 2624, width: strokeW * 0.9, amp: 0.6 });
    }

    ctx.restore(); // upper body
    ctx.restore(); // root
  }

  // =========================================================================
  // 画面下の自分（おっさん）の手（右手・5本指・毛付き）＋首から下がったタオルのはし
  // =========================================================================
  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function lerpPt(p0, p1, t) {
    return [lerp(p0[0], p1[0], t), lerp(p0[1], p1[1], t)];
  }

  // 4点スパイン（base -> pip -> dip -> tip）から1本の指ポリゴンを生成
  function buildFingerPoly(spine, widths) {
    const left = [];
    const right = [];
    const n = spine.length;
    for (let i = 0; i < n; i++) {
      const prev = spine[Math.max(0, i - 1)];
      const next = spine[Math.min(n - 1, i + 1)];
      const dx = next[0] - prev[0];
      const dy = next[1] - prev[1];
      const len = Math.hypot(dx, dy) || 1;
      // 進行方向に対して左法線・右法線
      const lx = dy / len;
      const ly = -dx / len;
      const hw = widths[i] * 0.5;
      left.push([spine[i][0] + lx * hw, spine[i][1] + ly * hw]);
      right.push([spine[i][0] - lx * hw, spine[i][1] - ly * hw]);
    }
    // 指先の丸みキャップ（tip の延長方向へ3点）
    const pDip = spine[n - 2];
    const pTip = spine[n - 1];
    const tdx = pTip[0] - pDip[0];
    const tdy = pTip[1] - pDip[1];
    const tlen = Math.hypot(tdx, tdy) || 1;
    const ux = tdx / tlen;
    const uy = tdy / tlen;
    const lx = uy;
    const ly = -ux;
    const tipR = widths[n - 1] * 0.48;
    const cap = [
      [pTip[0] + lx * tipR * 0.72 + ux * tipR * 0.62, pTip[1] + ly * tipR * 0.72 + uy * tipR * 0.62],
      [pTip[0] + ux * tipR * 0.94, pTip[1] + uy * tipR * 0.94],
      [pTip[0] - lx * tipR * 0.72 + ux * tipR * 0.62, pTip[1] - ly * tipR * 0.72 + uy * tipR * 0.62]
    ];
    return left.concat(cap, right.reverse());
  }

  // 1本の指を描画（版ずれ肌塗り＋影ハッチ＋ふるえ輪郭＋関節しわ2本＋紙色楕円の爪＋付け根の毛）
  function drawOssanFinger(ctx, spine, widths, opts) {
    const o = opts || {};
    const boil = o.boil || 0;
    const id = o.id || 2700;
    const u = o.u || 100;
    const poly = buildFingerPoly(spine, widths);

    // 版ずれ肌塗り
    offsetFillPoly(ctx, poly, COL.SKIN, 1, 2.3, 1.9, id, boil);

    // 右側（尺側）にうっすら斜線ハッチ影
    if (o.shade !== false) {
      const n = spine.length;
      const shadePts = [spine[0], spine[1], spine[2], spine[n - 1]];
      for (let i = n - 1; i >= 0; i--) {
        shadePts.push(poly[poly.length - 1 - i]);
      }
      hatchPoly(ctx, shadePts, {
        spacing: Math.max(4.5, u * 0.055),
        angle: Math.PI * 0.25,
        alpha: 0.17,
        width: 1.0,
        boil: boil,
        id: id + 1
      });
    }

    // ふるえ輪郭線（付け根は手の甲と自然につながるよう開いたポリライン）
    wobblePoly(ctx, poly, {
      closed: false,
      boil: boil,
      id: id + 2,
      width: o.strokeW || 2.3,
      amp: 0.85,
      stepLen: 10
    });

    // 関節のしわ（PIP関節に短い墨線2本ずつ＋DIPにうっすら1本）
    function drawJointCreases(idx, count, widthRatio, alpha, cid) {
      const pPrev = spine[Math.max(0, idx - 1)];
      const pCur = spine[idx];
      const pNext = spine[Math.min(spine.length - 1, idx + 1)];
      const dx = pNext[0] - pPrev[0];
      const dy = pNext[1] - pPrev[1];
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len;
      const uy = dy / len;
      const nx = uy;
      const ny = -ux;
      const halfSpan = widths[idx] * widthRatio;
      const gap = Math.max(2.4, u * 0.032);
      for (let k = 0; k < count; k++) {
        const along = (k - (count - 1) * 0.5) * gap;
        const cx = pCur[0] + ux * along;
        const cy = pCur[1] + uy * along;
        const span = halfSpan * (k === 0 ? 1.0 : 0.82);
        wobbleLine(ctx, cx - nx * span, cy - ny * span, cx + nx * span, cy + ny * span, {
          boil: boil,
          id: cid + k * 3,
          width: 1.35,
          amp: 0.45,
          color: COL.INK,
          alpha: alpha,
          stepLen: 8
        });
      }
    }
    drawJointCreases(1, 2, 0.30, 0.78, id + 20);
    if (o.dipCrease !== false) {
      drawJointCreases(2, 1, 0.23, 0.46, id + 28);
    }

    // 爪（紙色の小さな楕円＋墨線）
    if (o.nail !== false) {
      const pDip = spine[2];
      const pTip = spine[3];
      const dx = pTip[0] - pDip[0];
      const dy = pTip[1] - pDip[1];
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len;
      const uy = dy / len;
      const nx = uy;
      const ny = -ux;
      const nailRx = widths[3] * (o.nailWidthMul || 0.31);
      const nailRy = widths[3] * (o.nailLenMul || 0.38);
      const nailShift = o.nailShift != null ? o.nailShift : 0.08;
      const nailSide = o.nailSide != null ? o.nailSide : 0;
      const ncx = pTip[0] + ux * widths[3] * nailShift + nx * widths[3] * nailSide;
      const ncy = pTip[1] + uy * widths[3] * nailShift + ny * widths[3] * nailSide;
      const nailPts = [];
      const segs = 8;
      for (let s = 0; s < segs; s++) {
        const th = (s / segs) * Math.PI * 2;
        const localA = Math.cos(th) * nailRx;
        const localB = Math.sin(th) * nailRy;
        nailPts.push([
          ncx + nx * localA + ux * localB,
          ncy + ny * localA + uy * localB
        ]);
      }
      offsetFillPoly(ctx, nailPts, COL.PAPER, 0.96, 0.5, 0.4, id + 34, boil);
      wobblePoly(ctx, nailPts, {
        closed: true,
        boil: boil,
        id: id + 35,
        width: 1.25,
        amp: 0.35,
        color: COL.INK,
        alpha: 0.88,
        stepLen: 8
      });
    }

    // 指の付け根の毛（1〜2本の短い墨線：手の甲の毛と同じ向きにそろえて少し乱す）
    if (o.baseHairs && o.baseHairs > 0) {
      const p0 = spine[0];
      const p1 = spine[1];
      const mx = lerp(p0[0], p1[0], 0.36);
      const my = lerp(p0[1], p1[1], 0.36);
      const dx = p1[0] - p0[0];
      const dy = p1[1] - p0[1];
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len;
      const uy = dy / len;
      const nx = uy;
      const ny = -ux;
      for (let h = 0; h < o.baseHairs; h++) {
        const sideOff = (h - (o.baseHairs - 1) * 0.5) * widths[0] * 0.24;
        const alongOff = (h % 2 === 0 ? -0.02 : 0.05) * u;
        const hx1 = mx + nx * sideOff + ux * alongOff;
        const hy1 = my + ny * sideOff + uy * alongOff;
        // 手の甲の毛（右下向き約1.02rad）と同じ方向へそろえて少しだけ乱す
        const hairLen = u * (0.072 + (h % 2) * 0.016);
        const hAng = 1.02 + hash(id + 40, h, 0) * 0.22;
        const hx2 = hx1 + Math.cos(hAng) * hairLen;
        const hy2 = hy1 + Math.sin(hAng) * hairLen;
        wobbleLine(ctx, hx1, hy1, hx2, hy2, {
          boil: boil,
          id: id + 45 + h * 3,
          width: 1.4,
          amp: 0.42,
          color: COL.INK,
          alpha: 0.84,
          stepLen: 7
        });
      }
    }
  }

  // 2次ベジェ点列サンプル（手首から肘へ滑らかに曲がる素肌の腕用）
  function sampleQuadBezier(p0, pc, p1, steps) {
    const pts = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const mt = 1 - t;
      pts.push([
        mt * mt * p0[0] + 2 * mt * t * pc[0] + t * t * p1[0],
        mt * mt * p0[1] + 2 * mt * t * pc[1] + t * t * p1[1]
      ]);
    }
    return pts;
  }

  // 素肌の腕（前腕）をワールド座標で手首から画面下右端へ自然につなぐ（ランニングなし・腕毛付き）
  function drawSeamlessForearm(ctx, wL, wR, elbowL, elbowR, u, boil, idBase, opts) {
    const o = opts || {};
    // 手首からわずかに手の甲側へ重ねて塗り隙間を防ぐ
    const wVecX = wR[0] - wL[0];
    const wVecY = wR[1] - wL[1];
    const wLen = Math.hypot(wVecX, wVecY) || 1;
    // 手首から手の甲側へ向かう法線
    const upX = wVecY / wLen;
    const upY = -wVecX / wLen;
    const overlap = u * 0.11;

    const topL = [wL[0] + upX * overlap, wL[1] + upY * overlap];
    const topR = [wR[0] + upX * overlap, wR[1] + upY * overlap];

    // 制御点：指定があれば滑らかな手首カーブを使い、なければ自然な中点
    const ctrlL = o.ctrlL || [lerp(wL[0], elbowL[0], 0.45), lerp(wL[1], elbowL[1], 0.45)];
    const ctrlR = o.ctrlR || [lerp(wR[0], elbowR[0], 0.45), lerp(wR[1], elbowR[1], 0.45)];

    const segs = 4;
    const leftPts = sampleQuadBezier(wL, ctrlL, elbowL, segs);
    const rightPts = sampleQuadBezier(wR, ctrlR, elbowR, segs);

    const fillPoly = [topL, topR].concat(rightPts, leftPts.slice().reverse());
    offsetFillPoly(ctx, fillPoly, COL.SKIN, 1, 2.8, 2.2, idBase, boil);

    // 腕の右側（尺側）に斜線ハッチ影
    const centerPts = [];
    for (let i = 0; i <= segs; i++) {
      centerPts.push(lerpPt(leftPts[i], rightPts[i], 0.56));
    }
    const shadePoly = centerPts.concat(rightPts.slice().reverse());
    hatchPoly(ctx, shadePoly, {
      spacing: Math.max(5.5, u * 0.065),
      angle: Math.PI * 0.25,
      alpha: 0.24,
      width: 1.15,
      boil: boil,
      id: idBase + 1
    });

    // 左右の外郭線のみ（手首を横切る線を描かないことで手と自然につながる）
    wobblePoly(ctx, leftPts, {
      closed: false,
      boil: boil,
      id: idBase + 2,
      width: 2.7,
      amp: 1.1,
      stepLen: 14
    });
    wobblePoly(ctx, rightPts, {
      closed: false,
      boil: boil,
      id: idBase + 12,
      width: 2.7,
      amp: 1.1,
      stepLen: 14
    });

    // 素肌の腕毛（向きをそろえて少し乱した短い墨線7本）
    const armHairSpecs = [
      [0.16, 0.34, 0.11, 0.16],
      [0.24, 0.62, 0.12, 0.05],
      [0.34, 0.44, 0.12, -0.10],
      [0.44, 0.72, 0.11, 0.15],
      [0.54, 0.32, 0.12, 0.20],
      [0.64, 0.56, 0.12, -0.05],
      [0.74, 0.44, 0.11, 0.12]
    ];
    for (let i = 0; i < armHairSpecs.length; i++) {
      const sp = armHairSpecs[i];
      const tAlong = sp[0];
      const tAcross = sp[1];
      const hLen = sp[2] * u;
      const jitterAng = sp[3];
      const mt = 1 - tAlong;
      const edgeL = [
        mt * mt * wL[0] + 2 * mt * tAlong * ctrlL[0] + tAlong * tAlong * elbowL[0],
        mt * mt * wL[1] + 2 * mt * tAlong * ctrlL[1] + tAlong * tAlong * elbowL[1]
      ];
      const edgeR = [
        mt * mt * wR[0] + 2 * mt * tAlong * ctrlR[0] + tAlong * tAlong * elbowR[0],
        mt * mt * wR[1] + 2 * mt * tAlong * ctrlR[1] + tAlong * tAlong * elbowR[1]
      ];
      const pStart = lerpPt(edgeL, edgeR, tAcross);
      // 曲線接線に沿って腕毛の向きをそろえる
      const tanX = 2 * mt * (lerp(ctrlL[0], ctrlR[0], 0.5) - lerp(wL[0], wR[0], 0.5)) +
                   2 * tAlong * (lerp(elbowL[0], elbowR[0], 0.5) - lerp(ctrlL[0], ctrlR[0], 0.5));
      const tanY = 2 * mt * (lerp(ctrlL[1], ctrlR[1], 0.5) - lerp(wL[1], wR[1], 0.5)) +
                   2 * tAlong * (lerp(elbowL[1], elbowR[1], 0.5) - lerp(ctrlL[1], ctrlR[1], 0.5));
      const baseAng = Math.atan2(tanY, tanX) + 0.16 + jitterAng;
      const pEnd = [pStart[0] + Math.cos(baseAng) * hLen, pStart[1] + Math.sin(baseAng) * hLen];
      wobbleLine(ctx, pStart[0], pStart[1], pEnd[0], pEnd[1], {
        boil: boil,
        id: idBase + 24 + i * 3,
        width: 1.5,
        amp: 0.48,
        color: COL.INK,
        alpha: 0.78,
        stepLen: 8
      });
    }
  }

  // 首から下がったタオルのはし（画面左下：ゆるく曲がった形＋ふち2本線＋ほつれ糸数本）
  function drawHangingNeckTowel(ctx, viewW, viewH, u, boil, time, clipBottom) {
    const baseY = clipBottom != null ? clipBottom : (viewH - 20);
    const sway = Math.sin(time * 2.1 + 0.6) * 2.2;
    const x0 = -u * 0.14;

    // 首元（左端）から重力でゆるくS字に垂れ曲がる布の輪郭
    const upperEdge = [
      [x0, baseY - u * 1.12],
      [u * 0.18, baseY - u * 1.00],
      [u * 0.44, baseY - u * 0.84],
      [u * 0.64, baseY - u * 0.60],
      [u * 0.78 + sway * 0.6, baseY - u * 0.34 + sway * 0.4],
      [u * 0.86 + sway, baseY - u * 0.16 + sway * 0.5]
    ];
    // ゆるく波打つタオルの端（ふち）
    const hemEdge = [
      [u * 0.86 + sway, baseY - u * 0.16 + sway * 0.5],
      [u * 0.65 + sway * 0.8, baseY - u * 0.09 + sway * 0.6],
      [u * 0.42 + sway * 0.6, baseY - u * 0.07 + sway * 0.5],
      [u * 0.21 + sway * 0.4, baseY - u * 0.12 + sway * 0.3]
    ];
    const lowerEdge = [
      [u * 0.21 + sway * 0.4, baseY - u * 0.12 + sway * 0.3],
      [u * 0.14, baseY - u * 0.32],
      [u * 0.02, baseY - u * 0.52],
      [x0, baseY - u * 0.62]
    ];

    const towelPoly = upperEdge.concat(hemEdge.slice(1), lowerEdge.slice(1));

    // 版ずれ塗り（紙色＋わずかに肌色の版ずれで布の厚み・昭和感）
    offsetFillPoly(ctx, towelPoly, COL.PAPER, 0.98, 0, 0, 2640, boil);
    offsetFillPoly(ctx, towelPoly, COL.SKIN, 0.18, 2.4, 2.0, 2641, boil);

    // 垂れ下がりの内側にうっすら斜線ハッチ影
    const foldShade = [
      [x0, baseY - u * 0.82],
      [u * 0.28, baseY - u * 0.62],
      [u * 0.42 + sway * 0.5, baseY - u * 0.16 + sway * 0.3],
      [u * 0.21 + sway * 0.4, baseY - u * 0.12 + sway * 0.3],
      [u * 0.14, baseY - u * 0.32],
      [u * 0.02, baseY - u * 0.52],
      [x0, baseY - u * 0.62]
    ];
    hatchPoly(ctx, foldShade, {
      spacing: Math.max(5.5, u * 0.062),
      angle: Math.PI * 0.25,
      alpha: 0.22,
      width: 1.05,
      boil: boil,
      id: 2642
    });

    // 布のゆるい縦じわ（S字ドレープ線2本）
    wobblePoly(ctx, [
      [u * 0.04, baseY - u * 0.90],
      [u * 0.30, baseY - u * 0.68],
      [u * 0.44 + sway * 0.5, baseY - u * 0.38]
    ], { closed: false, boil: boil, id: 2643, width: 1.3, amp: 0.6, alpha: 0.45, stepLen: 12 });
    wobblePoly(ctx, [
      [u * 0.20, baseY - u * 0.86],
      [u * 0.46, baseY - u * 0.62],
      [u * 0.62 + sway * 0.7, baseY - u * 0.36]
    ], { closed: false, boil: boil, id: 2645, width: 1.15, amp: 0.55, alpha: 0.36, stepLen: 12 });

    // ふち2本線（タオルの曲がりに沿った2本の帯ライン）
    function drawHemStripe(offsetUp, width, alpha, sid) {
      const pts = [
        [u * 0.21 + sway * 0.35 - offsetUp * 0.16, baseY - u * 0.12 - offsetUp + sway * 0.3],
        [u * 0.42 + sway * 0.55 - offsetUp * 0.18, baseY - u * 0.07 - offsetUp + sway * 0.45],
        [u * 0.65 + sway * 0.75 - offsetUp * 0.20, baseY - u * 0.09 - offsetUp + sway * 0.55],
        [u * 0.84 + sway * 0.90 - offsetUp * 0.24, baseY - u * 0.17 - offsetUp + sway * 0.5]
      ];
      wobblePoly(ctx, pts, {
        closed: false,
        boil: boil,
        id: sid,
        width: width,
        amp: 0.6,
        color: COL.INK,
        alpha: alpha,
        stepLen: 10
      });
    }
    drawHemStripe(u * 0.11, 2.0, 0.85, 2648);
    drawHemStripe(u * 0.19, 1.45, 0.72, 2651);

    // ほつれ糸（タオルの端から出る細い糸6本、長さ・向きに揺らぎ）
    const frays = [
      [0.25, -0.11, -0.02, 0.09],
      [0.37, -0.08, 0.01, 0.10],
      [0.49, -0.07, 0.03, 0.08],
      [0.61, -0.08, 0.02, 0.10],
      [0.72, -0.11, 0.05, 0.09],
      [0.82, -0.15, 0.07, 0.07]
    ];
    for (let i = 0; i < frays.length; i++) {
      const f = frays[i];
      const fx1 = u * f[0] + sway * (0.4 + i * 0.1);
      const fy1 = baseY + u * f[1] + sway * 0.4;
      const fx2 = fx1 + u * f[2];
      const fy2 = Math.min(baseY - 1, fy1 + u * f[3]);
      wobbleLine(ctx, fx1, fy1, fx2, fy2, {
        boil: boil,
        id: 2655 + i * 2,
        width: 1.15,
        amp: 0.55,
        color: COL.INK,
        alpha: 0.82,
        stepLen: 6
      });
    }

    // タオル本体のふるえ輪郭
    wobblePoly(ctx, towelPoly, {
      closed: true,
      boil: boil,
      id: 2668,
      width: 2.5,
      amp: 1.1,
      stepLen: 14
    });
  }

  // 右手（手の甲がこちら側・5本指：すぼめた投げキッス前の形 <-> パッと開いた5本指）
  function drawOssanRightBackHand(ctx, u, boil, spread, opts) {
    const o = opts || {};
    const s = Math.max(0, Math.min(1, spread));

    // 手の甲ベースポリゴン（手首は下、ナックルは中央が高く小指側へ下がる自然なアーチ）
    const palmPts = [
      [-u * 0.24, u * 0.39],
      [-u * 0.36, u * 0.16],
      [-u * 0.34, -u * 0.11],
      [-u * 0.15, -u * 0.20],
      [u * 0.07, -u * 0.19],
      [u * 0.27, -u * 0.12],
      [u * 0.36, u * 0.08],
      [u * 0.25, u * 0.37]
    ];

    // 5本の指のスパイン（おっさんらしいやや肉厚な指・spread=0で1点にすぼめ / spread=1でパッと5本指を開く）
    const thumbSpine = [
      lerpPt([-u * 0.30, u * 0.14], [-u * 0.32, u * 0.12], s),
      lerpPt([-u * 0.49, -u * 0.06], [-u * 0.53, -u * 0.03], s),
      lerpPt([-u * 0.42, -u * 0.30], [-u * 0.67, -u * 0.19], s),
      lerpPt([-u * 0.22, -u * 0.48], [-u * 0.77, -u * 0.34], s)
    ];
    const thumbW = [u * 0.215, u * 0.18, u * 0.155, u * 0.128];

    const indexSpine = [
      [-u * 0.25, -u * 0.12],
      lerpPt([-u * 0.27, -u * 0.38], [-u * 0.35, -u * 0.40], s),
      lerpPt([-u * 0.19, -u * 0.58], [-u * 0.44, -u * 0.62], s),
      lerpPt([-u * 0.10, -u * 0.72], [-u * 0.51, -u * 0.80], s)
    ];
    const indexW = [u * 0.188, u * 0.162, u * 0.140, u * 0.112];

    const middleSpine = [
      [-u * 0.07, -u * 0.17],
      lerpPt([-u * 0.07, -u * 0.46], [-u * 0.08, -u * 0.49], s),
      lerpPt([-u * 0.04, -u * 0.67], [-u * 0.09, -u * 0.72], s),
      lerpPt([-u * 0.02, -u * 0.81], [-u * 0.10, -u * 0.91], s)
    ];
    const middleW = [u * 0.192, u * 0.166, u * 0.144, u * 0.116];

    const ringSpine = [
      [u * 0.11, -u * 0.14],
      lerpPt([u * 0.14, -u * 0.41], [u * 0.20, -u * 0.43], s),
      lerpPt([u * 0.10, -u * 0.60], [u * 0.27, -u * 0.65], s),
      lerpPt([u * 0.05, -u * 0.73], [u * 0.33, -u * 0.82], s)
    ];
    const ringW = [u * 0.180, u * 0.155, u * 0.135, u * 0.108];

    const pinkySpine = [
      [u * 0.27, -u * 0.06],
      lerpPt([u * 0.31, -u * 0.30], [u * 0.40, -u * 0.27], s),
      lerpPt([u * 0.24, -u * 0.48], [u * 0.52, -u * 0.43], s),
      lerpPt([u * 0.15, -u * 0.61], [u * 0.62, -u * 0.57], s)
    ];
    const pinkyW = [u * 0.158, u * 0.136, u * 0.118, u * 0.095];

    // 1. 親指（奥側に位置するので先に描く）
    drawOssanFinger(ctx, thumbSpine, thumbW, {
      boil: boil,
      id: 2700,
      u: u,
      strokeW: 2.4,
      nailWidthMul: 0.34,
      nailLenMul: 0.36,
      nailSide: -0.06,
      dipCrease: false,
      baseHairs: 0
    });

    // 2. 手の甲の肌塗り＋右側ハッチング影
    offsetFillPoly(ctx, palmPts, COL.SKIN, 1, 2.8, 2.2, 2760, boil);
    const palmShade = [
      [u * 0.04, -u * 0.18],
      [u * 0.26, -u * 0.12],
      [u * 0.35, u * 0.08],
      [u * 0.25, u * 0.37],
      [u * 0.04, u * 0.38]
    ];
    hatchPoly(ctx, palmShade, {
      spacing: Math.max(5.5, u * 0.062),
      angle: Math.PI * 0.25,
      alpha: 0.24,
      width: 1.15,
      boil: boil,
      id: 2761
    });

    // 3. 残り4本の指を重なり順（小指→薬指→人差し指→中指）に描き分け
    const nailLen = lerp(0.32, 0.42, s);
    drawOssanFinger(ctx, pinkySpine, pinkyW, {
      boil: boil, id: 2770, u: u, strokeW: 2.2, nailLenMul: nailLen, baseHairs: 1
    });
    drawOssanFinger(ctx, ringSpine, ringW, {
      boil: boil, id: 2820, u: u, strokeW: 2.25, nailLenMul: nailLen, baseHairs: 1
    });
    drawOssanFinger(ctx, indexSpine, indexW, {
      boil: boil, id: 2870, u: u, strokeW: 2.3, nailLenMul: nailLen, baseHairs: 1
    });
    drawOssanFinger(ctx, middleSpine, middleW, {
      boil: boil, id: 2920, u: u, strokeW: 2.35, nailLenMul: nailLen, baseHairs: 1
    });

    // 4. 手の甲の左右輪郭（手首から親指付け根／小指付け根へ自然につなぐ）
    wobblePoly(ctx, [
      [-u * 0.23, u * 0.39],
      [-u * 0.32, u * 0.22],
      [-u * 0.34, u * 0.12]
    ], { closed: false, boil: boil, id: 2970, width: 2.6, amp: 1.0, stepLen: 12 });
    wobblePoly(ctx, [
      [u * 0.25, u * 0.37],
      [u * 0.35, u * 0.12],
      [u * 0.32, -u * 0.04]
    ], { closed: false, boil: boil, id: 2975, width: 2.6, amp: 1.0, stepLen: 12 });

    // 親指の水かきしわ・手首と甲のうっすら腱線
    wobbleLine(ctx, -u * 0.31, -u * 0.08, -u * 0.24, u * 0.06, {
      boil: boil, id: 2980, width: 1.6, amp: 0.5, alpha: 0.72
    });
    wobbleLine(ctx, -u * 0.12, u * 0.28, -u * 0.08, u * 0.02, {
      boil: boil, id: 2982, width: 1.15, amp: 0.45, alpha: 0.32
    });
    wobbleLine(ctx, u * 0.08, u * 0.28, u * 0.11, u * 0.02, {
      boil: boil, id: 2983, width: 1.15, amp: 0.45, alpha: 0.32
    });

    // 5. 手の甲の毛（10本＋指の付け根4本＝計14本、向きをそろえて少し乱す）
    const dorsumHairs = [
      [-0.20, 0.05, 0.09, 0.96],
      [-0.08, -0.02, 0.10, 1.08],
      [0.05, -0.04, 0.11, 0.92],
      [0.18, -0.01, 0.10, 1.14],
      [-0.14, 0.15, 0.10, 1.12],
      [-0.02, 0.10, 0.11, 0.98],
      [0.11, 0.09, 0.11, 1.06],
      [0.23, 0.10, 0.09, 1.18],
      [0.03, 0.22, 0.10, 1.02],
      [0.17, 0.21, 0.10, 0.90]
    ];
    for (let i = 0; i < dorsumHairs.length; i++) {
      const h = dorsumHairs[i];
      const x1 = h[0] * u;
      const y1 = h[1] * u;
      const len = h[2] * u;
      const ang = h[3]; // ほぼ右下方向（約55〜67度）にそろえて微乱し
      wobbleLine(ctx, x1, y1, x1 + Math.cos(ang) * len, y1 + Math.sin(ang) * len, {
        boil: boil,
        id: 2990 + i * 2,
        width: 1.55,
        amp: 0.45,
        color: COL.INK,
        alpha: 0.84,
        stepLen: 7
      });
    }

    // 6. 発射時のパッと開く勢い線（投げた瞬間0.25秒）
    if (o.burstAlpha && o.burstAlpha > 0.02) {
      const ba = o.burstAlpha;
      wobbleLine(ctx, -u * 0.90, -u * 0.48, -u * 1.12, -u * 0.62, {
        boil: boil, id: 3020, width: 2.0, amp: 0.7, alpha: 0.78 * ba
      });
      wobbleLine(ctx, -u * 0.56, -u * 0.98, -u * 0.70, -u * 1.22, {
        boil: boil, id: 3021, width: 2.0, amp: 0.7, alpha: 0.80 * ba
      });
      wobbleLine(ctx, u * 0.40, -u * 1.00, u * 0.54, -u * 1.24, {
        boil: boil, id: 3022, width: 2.0, amp: 0.7, alpha: 0.80 * ba
      });
      wobbleLine(ctx, u * 0.76, -u * 0.68, u * 0.98, -u * 0.82, {
        boil: boil, id: 3023, width: 1.9, amp: 0.7, alpha: 0.74 * ba
      });
    }
  }

  // 右手のガッツポーズ（握りこぶし：4本の丸めた指＋正面を横切る親指がはっきり見える）
  function drawOssanRightFist(ctx, u, boil, poseP) {
    // 手のひら・こぶし土台（手首から滑らかにつながる）
    const fistBase = [
      [-u * 0.25, u * 0.40],
      [-u * 0.40, u * 0.14],
      [-u * 0.42, -u * 0.22],
      [-u * 0.18, -u * 0.44],
      [u * 0.22, -u * 0.42],
      [u * 0.44, -u * 0.16],
      [u * 0.42, u * 0.20],
      [u * 0.24, u * 0.40]
    ];
    offsetFillPoly(ctx, fistBase, COL.SKIN, 1, 2.8, 2.2, 3030, boil);

    // こぶし下側〜右側のハッチング影
    const baseShade = [
      [-u * 0.36, u * 0.08],
      [u * 0.42, u * 0.06],
      [u * 0.40, u * 0.24],
      [u * 0.24, u * 0.40],
      [-u * 0.25, u * 0.40]
    ];
    hatchPoly(ctx, baseShade, {
      spacing: Math.max(5.5, u * 0.062),
      angle: Math.PI * 0.25,
      alpha: 0.24,
      width: 1.15,
      boil: boil,
      id: 3031
    });

    // 握りこんだ4本指（右手の手のひら少しこちら向き：左から小指・薬指・中指・人差し指）
    const curledFingers = [
      // [xLeft, xRight, yTop, yBot, id]
      [-0.41, -0.21, -0.34, 0.02, 3034], // 小指
      [-0.22, -0.01, -0.43, 0.00, 3044], // 薬指
      [-0.02, 0.20, -0.46, -0.01, 3054], // 中指
      [0.19, 0.42, -0.41, -0.02, 3064]   // 人差し指
    ];
    for (let i = 0; i < curledFingers.length; i++) {
      const f = curledFingers[i];
      const x1 = f[0] * u;
      const x2 = f[1] * u;
      const xm = (x1 + x2) * 0.5;
      const y1 = f[2] * u;
      const y2 = f[3] * u;
      const ym = (y1 + y2) * 0.5;
      const fPts = [
        [x1, y2 - u * 0.04],
        [x1 - u * 0.01, ym],
        [x1 + u * 0.03, y1 + u * 0.03],
        [xm, y1],
        [x2 - u * 0.03, y1 + u * 0.03],
        [x2 + u * 0.01, ym],
        [x2, y2 - u * 0.03],
        [xm, y2 + u * 0.02]
      ];
      offsetFillPoly(ctx, fPts, COL.SKIN, 1, 2.0, 1.8, f[4], boil);
      // 指下側の影ハッチ
      const fShade = [
        [x1 + u * 0.02, ym + u * 0.04],
        [x2 - u * 0.01, ym + u * 0.04],
        [x2, y2],
        [x1, y2]
      ];
      hatchPoly(ctx, fShade, {
        spacing: Math.max(4.5, u * 0.052),
        angle: Math.PI * 0.25,
        alpha: 0.20,
        width: 1.0,
        boil: boil,
        id: f[4] + 1
      });
      wobblePoly(ctx, fPts, {
        closed: true,
        boil: boil,
        id: f[4] + 2,
        width: 2.35,
        amp: 0.85,
        stepLen: 10
      });
      // 各指の関節しわ（短い墨線2本ずつ）
      const crW = (x2 - x1) * 0.30;
      const crY = lerp(y1, y2, 0.38);
      wobbleLine(ctx, xm - crW, crY - u * 0.018, xm + crW, crY - u * 0.018, {
        boil: boil, id: f[4] + 7, width: 1.3, amp: 0.4, alpha: 0.72
      });
      wobbleLine(ctx, xm - crW * 0.8, crY + u * 0.020, xm + crW * 0.8, crY + u * 0.020, {
        boil: boil, id: f[4] + 8, width: 1.2, amp: 0.4, alpha: 0.65
      });
    }

    // こぶし下部の外郭線（手首と滑らかにつながる）
    wobblePoly(ctx, [
      [-u * 0.25, u * 0.40],
      [-u * 0.40, u * 0.14],
      [-u * 0.41, -u * 0.02]
    ], { closed: false, boil: boil, id: 3080, width: 2.6, amp: 1.0, stepLen: 12 });
    wobblePoly(ctx, [
      [u * 0.24, u * 0.40],
      [u * 0.42, u * 0.18],
      [u * 0.42, -u * 0.04]
    ], { closed: false, boil: boil, id: 3084, width: 2.6, amp: 1.0, stepLen: 12 });

    // 手のひら中央の食い込み影線（小指・薬指の下）
    wobbleLine(ctx, -u * 0.32, u * 0.08, -u * 0.08, u * 0.10, {
      boil: boil, id: 3088, width: 1.8, amp: 0.55, alpha: 0.72
    });

    // 親指（右側から出て、握った人差し指・中指の正面を左へしっかり押さえる）
    const thumbPoly = [
      [u * 0.36, u * 0.24],
      [u * 0.45, u * 0.05],
      [u * 0.40, -u * 0.11],
      [u * 0.16, -u * 0.15],
      [-u * 0.12, -u * 0.10],
      [-u * 0.21, -u * 0.01],
      [-u * 0.18, u * 0.10],
      [-u * 0.02, u * 0.12],
      [u * 0.18, u * 0.12],
      [u * 0.22, u * 0.26]
    ];
    offsetFillPoly(ctx, thumbPoly, COL.SKIN, 1, 2.4, 2.0, 3090, boil);
    const thumbShade = [
      [-u * 0.18, u * 0.03],
      [u * 0.36, u * 0.06],
      [u * 0.34, u * 0.22],
      [u * 0.18, u * 0.12],
      [-u * 0.18, u * 0.10]
    ];
    hatchPoly(ctx, thumbShade, {
      spacing: Math.max(4.5, u * 0.052),
      angle: Math.PI * 0.25,
      alpha: 0.20,
      width: 1.0,
      boil: boil,
      id: 3091
    });
    wobblePoly(ctx, thumbPoly, {
      closed: false,
      boil: boil,
      id: 3092,
      width: 2.5,
      amp: 0.85,
      stepLen: 10
    });

    // 親指の関節しわ（短い墨線2本）
    wobbleLine(ctx, u * 0.11, -u * 0.10, u * 0.09, u * 0.06, {
      boil: boil, id: 3102, width: 1.4, amp: 0.45, alpha: 0.78
    });
    wobbleLine(ctx, u * 0.16, -u * 0.09, u * 0.14, u * 0.05, {
      boil: boil, id: 3103, width: 1.3, amp: 0.45, alpha: 0.68
    });

    // 親指の爪（紙色の小さな楕円＋墨線）
    const thumbNail = makeOrganicEllipsePts(-u * 0.12, -u * 0.01, u * 0.058, u * 0.044, 8, 3105, 0.05);
    offsetFillPoly(ctx, thumbNail, COL.PAPER, 0.96, 0.5, 0.4, 3106, boil);
    wobblePoly(ctx, thumbNail, {
      closed: true, boil: boil, id: 3107, width: 1.3, amp: 0.35, alpha: 0.88, stepLen: 6
    });

    // こぶし外縁・親指付け根〜手首の毛（短い墨線10本）
    const fistHairs = [
      [0.28, -0.04, 0.07, 1.15],
      [0.34, 0.04, 0.08, 1.08],
      [0.31, 0.16, 0.08, 1.22],
      [0.24, 0.25, 0.09, 1.10],
      [0.14, 0.28, 0.08, 1.02],
      [0.02, 0.25, 0.08, 1.14],
      [-0.12, 0.22, 0.08, 1.06],
      [-0.24, 0.18, 0.07, 1.18],
      [-0.31, 0.08, 0.07, 1.00],
      [0.18, -0.32, 0.06, 0.96]
    ];
    for (let i = 0; i < fistHairs.length; i++) {
      const h = fistHairs[i];
      const x1 = h[0] * u;
      const y1 = h[1] * u;
      const len = h[2] * u;
      const ang = h[3];
      wobbleLine(ctx, x1, y1, x1 + Math.cos(ang) * len, y1 + Math.sin(ang) * len, {
        boil: boil, id: 3112 + i * 2, width: 1.45, amp: 0.42, alpha: 0.80, stepLen: 6
      });
    }

    // ガッツポーズの喜び強調線
    if (poseP > 0.35) {
      wobbleLine(ctx, -u * 0.54, -u * 0.50, -u * 0.74, -u * 0.68, { boil: boil, id: 3134, width: 2.2, amp: 0.7 });
      wobbleLine(ctx, 0, -u * 0.60, 0, -u * 0.84, { boil: boil, id: 3135, width: 2.2, amp: 0.7 });
      wobbleLine(ctx, u * 0.52, -u * 0.48, u * 0.72, -u * 0.66, { boil: boil, id: 3136, width: 2.2, amp: 0.7 });
    }
  }

  // 負け演出：首から下がったタオルを持ち上げて額の汗をふく（タオルと右手が一体）
  function drawOssanLoseWipe(ctx, viewW, viewH, u, boil, time, poseP) {
    const p = Math.max(0, Math.min(1, poseP));
    // 0..0.24でサッと持ち上げ、0.24..0.88で額を左右にそっとふく、最後は少し落ち着いて静止
    const liftIn = 1 - Math.pow(1 - Math.min(1, p / 0.24), 3);
    const settle = p > 0.85 ? ((p - 0.85) / 0.15) * 0.14 : 0;
    const lift = Math.max(0, liftIn - settle);
    const wipePhase = Math.max(0, (p - 0.16) / 0.74);
    const wipeOsc = Math.sin(Math.min(1, wipePhase) * Math.PI * 2.5) * (p > 0.86 ? (1 - (p - 0.86) / 0.14) : 1);

    // 額の高さ（手前の視界上部寄り・バナー「また、明日。」を隠さない位置）へ近づける
    const hx = viewW * 0.50 + wipeOsc * u * 0.42;
    const hy = viewH - u * 0.45 - lift * u * 1.48 + Math.abs(wipeOsc) * u * 0.08;
    const hRot = -0.34 + wipeOsc * 0.16;
    const hScale = 1.0 + lift * 0.14;

    const cos = Math.cos(hRot);
    const sin = Math.sin(hRot);
    function toWorld(lx, ly) {
      return [
        hx + (lx * cos - ly * sin) * hScale,
        hy + (lx * sin + ly * cos) * hScale
      ];
    }

    // 1. 首元（画面左下）から持ち上げた手の中へ伸びるタオルの布帯
    const neckTop = [-u * 0.14, viewH - u * 0.92];
    const neckBot = [-u * 0.14, viewH - u * 0.34];
    const gripTop = toWorld(-u * 0.34, -u * 0.36);
    const gripBot = toWorld(-u * 0.16, u * 0.22);
    const midTop = [lerp(neckTop[0], gripTop[0], 0.48) - u * 0.08, lerp(neckTop[1], gripTop[1], 0.48) - u * 0.10];
    const midBot = [lerp(neckBot[0], gripBot[0], 0.48) + u * 0.06, lerp(neckBot[1], gripBot[1], 0.48) + u * 0.08];

    const strapPoly = [neckTop, midTop, gripTop, gripBot, midBot, neckBot];
    offsetFillPoly(ctx, strapPoly, COL.PAPER, 0.98, 0, 0, 3140, boil);
    offsetFillPoly(ctx, strapPoly, COL.SKIN, 0.17, 2.4, 2.0, 3141, boil);
    const strapShade = [
      lerpPt(neckTop, neckBot, 0.52),
      lerpPt(midTop, midBot, 0.52),
      lerpPt(gripTop, gripBot, 0.55),
      gripBot,
      midBot,
      neckBot
    ];
    hatchPoly(ctx, strapShade, {
      spacing: Math.max(5.5, u * 0.064),
      angle: Math.PI * 0.25,
      alpha: 0.20,
      width: 1.05,
      boil: boil,
      id: 3142
    });
    wobblePoly(ctx, [neckTop, midTop, gripTop], { closed: false, boil: boil, id: 3143, width: 2.5, amp: 1.1, stepLen: 14 });
    wobblePoly(ctx, [neckBot, midBot, gripBot], { closed: false, boil: boil, id: 3147, width: 2.5, amp: 1.1, stepLen: 14 });
    // 布のたるみしわ線
    wobblePoly(ctx, [
      lerpPt(neckTop, neckBot, 0.38),
      lerpPt(midTop, midBot, 0.42),
      lerpPt(gripTop, gripBot, 0.40)
    ], { closed: false, boil: boil, id: 3151, width: 1.25, amp: 0.6, alpha: 0.42, stepLen: 14 });

    // 2. 手の上〜左側に丸めたタオルのかたまり（額に当てる部分）＋垂れたタオルのはし（2本線＋ほつれ糸）
    ctx.save();
    ctx.translate(hx, hy);
    ctx.rotate(hRot);
    ctx.scale(hScale, hScale);

    // 額に押し当てる丸まったタオル布
    const bunchedPoly = [
      [-u * 0.66, -u * 0.14],
      [-u * 0.60, -u * 0.52],
      [-u * 0.28, -u * 0.72],
      [u * 0.14, -u * 0.74],
      [u * 0.44, -u * 0.56],
      [u * 0.46, -u * 0.24],
      [u * 0.22, -u * 0.06],
      [-u * 0.36, -u * 0.02]
    ];
    offsetFillPoly(ctx, bunchedPoly, COL.PAPER, 0.99, 0, 0, 3156, boil);
    offsetFillPoly(ctx, bunchedPoly, COL.SKIN, 0.18, 2.4, 2.0, 3157, boil);
    const bunchedShade = [
      [-u * 0.58, -u * 0.24],
      [u * 0.42, -u * 0.32],
      [u * 0.44, -u * 0.20],
      [-u * 0.36, -u * 0.02],
      [-u * 0.66, -u * 0.14]
    ];
    hatchPoly(ctx, bunchedShade, {
      spacing: Math.max(5.0, u * 0.058),
      angle: Math.PI * 0.25,
      alpha: 0.20,
      width: 1.0,
      boil: boil,
      id: 3158
    });
    wobblePoly(ctx, bunchedPoly, { closed: true, boil: boil, id: 3159, width: 2.5, amp: 1.05, stepLen: 12 });
    // タオルのくしゃっとしたしわ線
    wobblePoly(ctx, [[-u * 0.42, -u * 0.44], [-u * 0.10, -u * 0.52], [u * 0.24, -u * 0.46]], {
      closed: false, boil: boil, id: 3168, width: 1.35, amp: 0.55, alpha: 0.50
    });
    wobblePoly(ctx, [[-u * 0.32, -u * 0.26], [u * 0.04, -u * 0.32], [u * 0.30, -u * 0.28]], {
      closed: false, boil: boil, id: 3171, width: 1.25, amp: 0.5, alpha: 0.42
    });

    // 手の左側から垂れるタオルの端（ふち2本線＋ほつれ糸5本）
    const flapSway = -wipeOsc * u * 0.10;
    const flapPoly = [
      [-u * 0.62, -u * 0.20],
      [-u * 0.32, -u * 0.12],
      [-u * 0.36 + flapSway * 0.5, u * 0.24],
      [-u * 0.46 + flapSway, u * 0.46],
      [-u * 0.72 + flapSway, u * 0.42],
      [-u * 0.78 + flapSway * 0.5, u * 0.14]
    ];
    offsetFillPoly(ctx, flapPoly, COL.PAPER, 0.98, 0, 0, 3174, boil);
    offsetFillPoly(ctx, flapPoly, COL.SKIN, 0.18, 2.0, 1.8, 3175, boil);
    const flapShade = [
      [-u * 0.50, -u * 0.14],
      [-u * 0.32, -u * 0.12],
      [-u * 0.36 + flapSway * 0.5, u * 0.24],
      [-u * 0.46 + flapSway, u * 0.46],
      [-u * 0.56 + flapSway * 0.8, u * 0.44]
    ];
    hatchPoly(ctx, flapShade, {
      spacing: Math.max(4.8, u * 0.056),
      angle: Math.PI * 0.25,
      alpha: 0.18,
      width: 1.0,
      boil: boil,
      id: 3173
    });
    wobblePoly(ctx, flapPoly, { closed: false, boil: boil, id: 3176, width: 2.3, amp: 0.95, stepLen: 11 });
    // 垂れ端の2本線
    wobbleLine(ctx, -u * 0.72 + flapSway * 0.85, u * 0.28, -u * 0.43 + flapSway * 0.85, u * 0.32, {
      boil: boil, id: 3183, width: 1.8, amp: 0.5, alpha: 0.84
    });
    wobbleLine(ctx, -u * 0.73 + flapSway * 0.8, u * 0.20, -u * 0.42 + flapSway * 0.8, u * 0.24, {
      boil: boil, id: 3184, width: 1.35, amp: 0.5, alpha: 0.72
    });
    // ほつれ糸5本
    for (let i = 0; i < 5; i++) {
      const t = i / 4;
      const fx = lerp(-u * 0.70, -u * 0.47, t) + flapSway;
      const fy = lerp(u * 0.42, u * 0.46, t);
      wobbleLine(ctx, fx, fy, fx + flapSway * 0.25 + (i - 2) * 1.4, fy + u * (0.08 + (i % 2) * 0.03), {
        boil: boil, id: 3186 + i * 2, width: 1.1, amp: 0.45, alpha: 0.80, stepLen: 6
      });
    }
    ctx.restore();

    // 3. 素肌の右前腕（画面右下から手首へ）
    const wristL = toWorld(-u * 0.23, u * 0.38);
    const wristR = toWorld(u * 0.24, u * 0.36);
    const elbowL = [Math.min(viewW + u * 0.2, hx + u * 0.62), viewH + u * 0.65];
    const elbowR = [Math.min(viewW + u * 0.95, hx + u * 1.32), viewH + u * 0.45];
    drawSeamlessForearm(ctx, wristL, wristR, elbowL, elbowR, u, boil, 3198);

    // 4. タオルをつかむ右手（手の甲こちら側・丸まった5本指＋関節しわ＋爪＋手の甲の毛）
    ctx.save();
    ctx.translate(hx, hy);
    ctx.rotate(hRot);
    ctx.scale(hScale, hScale);

    const gripPalm = [
      [-u * 0.23, u * 0.38],
      [-u * 0.36, u * 0.14],
      [-u * 0.34, -u * 0.14],
      [-u * 0.04, -u * 0.22],
      [u * 0.32, -u * 0.12],
      [u * 0.36, u * 0.14],
      [u * 0.24, u * 0.36]
    ];
    offsetFillPoly(ctx, gripPalm, COL.SKIN, 1, 2.6, 2.0, 3230, boil);
    const gpShade = [
      [u * 0.06, -u * 0.18],
      [u * 0.32, -u * 0.12],
      [u * 0.36, u * 0.14],
      [u * 0.24, u * 0.36],
      [u * 0.06, u * 0.37]
    ];
    hatchPoly(ctx, gpShade, {
      spacing: Math.max(5.5, u * 0.062),
      angle: Math.PI * 0.25,
      alpha: 0.23,
      width: 1.1,
      boil: boil,
      id: 3231
    });

    // タオルを軽く押さえる5本の指（少し曲げてタオルを包む）
    const wipeFingers = [
      { // 親指（左横からタオルを押さえる）
        spine: [[-u * 0.30, u * 0.12], [-u * 0.44, -u * 0.04], [-u * 0.44, -u * 0.22], [-u * 0.34, -u * 0.35]],
        w: [u * 0.195, u * 0.165, u * 0.14, u * 0.115], id: 3234, baseHairs: 0, dipCrease: false
      },
      { // 小指
        spine: [[u * 0.25, -u * 0.06], [u * 0.29, -u * 0.24], [u * 0.26, -u * 0.38], [u * 0.20, -u * 0.46]],
        w: [u * 0.15, u * 0.128, u * 0.108, u * 0.09], id: 3284, baseHairs: 1
      },
      { // 薬指
        spine: [[u * 0.10, -u * 0.13], [u * 0.12, -u * 0.34], [u * 0.10, -u * 0.48], [u * 0.06, -u * 0.56]],
        w: [u * 0.172, u * 0.148, u * 0.126, u * 0.102], id: 3334, baseHairs: 1
      },
      { // 人差し指
        spine: [[-u * 0.24, -u * 0.11], [-u * 0.26, -u * 0.33], [-u * 0.23, -u * 0.47], [-u * 0.18, -u * 0.55]],
        w: [u * 0.178, u * 0.152, u * 0.132, u * 0.105], id: 3384, baseHairs: 1
      },
      { // 中指
        spine: [[-u * 0.07, -u * 0.16], [-u * 0.07, -u * 0.38], [-u * 0.06, -u * 0.53], [-u * 0.05, -u * 0.61]],
        w: [u * 0.184, u * 0.158, u * 0.135, u * 0.108], id: 3434, baseHairs: 1
      }
    ];
    for (let i = 0; i < wipeFingers.length; i++) {
      const wf = wipeFingers[i];
      drawOssanFinger(ctx, wf.spine, wf.w, {
        boil: boil,
        id: wf.id,
        u: u,
        strokeW: 2.25,
        nailLenMul: 0.30,
        dipCrease: wf.dipCrease,
        baseHairs: wf.baseHairs
      });
    }

    // 手の甲の左右輪郭
    wobblePoly(ctx, [[-u * 0.23, u * 0.38], [-u * 0.34, u * 0.14]], {
      closed: false, boil: boil, id: 3485, width: 2.5, amp: 0.95
    });
    wobblePoly(ctx, [[u * 0.24, u * 0.36], [u * 0.35, u * 0.12], [u * 0.32, -u * 0.04]], {
      closed: false, boil: boil, id: 3488, width: 2.5, amp: 0.95
    });

    // 手の甲の毛（9本＋指付け根4本＝計13本）
    const wipeHairs = [
      [-0.18, 0.06, 0.09, 0.98], [-0.06, 0.00, 0.10, 1.06], [0.08, -0.02, 0.10, 0.94],
      [0.20, 0.02, 0.09, 1.12], [-0.12, 0.18, 0.09, 1.10], [0.02, 0.14, 0.10, 1.00],
      [0.16, 0.14, 0.10, 1.08], [0.08, 0.24, 0.09, 0.96], [0.22, 0.22, 0.09, 1.14]
    ];
    for (let i = 0; i < wipeHairs.length; i++) {
      const h = wipeHairs[i];
      const x1 = h[0] * u;
      const y1 = h[1] * u;
      wobbleLine(ctx, x1, y1, x1 + Math.cos(h[3]) * h[2] * u, y1 + Math.sin(h[3]) * h[2] * u, {
        boil: boil, id: 3492 + i * 2, width: 1.5, amp: 0.42, alpha: 0.84, stepLen: 7
      });
    }

    // 額をふく動きの弧線＋汗しずく
    if (lift > 0.45) {
      wobblePoly(ctx, [[-u * 0.34, -u * 0.84], [-u * 0.04, -u * 0.90], [u * 0.24, -u * 0.84]], {
        closed: false, boil: boil, id: 3512, width: 1.6, amp: 0.55, alpha: 0.65
      });
      wobblePoly(ctx, [[-u * 0.22, -u * 0.96], [u * 0.04, -u * 1.00], [u * 0.28, -u * 0.95]], {
        closed: false, boil: boil, id: 3516, width: 1.35, amp: 0.5, alpha: 0.48
      });
      drawSweatDrop(ctx, -u * 0.54, -u * 0.82, u * 0.072, boil, 3520);
      drawSweatDrop(ctx, u * 0.34, -u * 0.84, u * 0.060, boil, 3524);
    }

    ctx.restore();
  }

  function drawOssanFirstPerson(ctx, viewW, viewH, boil, st) {
    const time = st.time || 0;
    const pose = st.pose || 'idle'; // 'idle' | 'charge' | 'throw' | 'winFistPump' | 'loseWipe'
    const chargeT = st.chargeTime || 0;
    const throwP = st.throwProgress || 0; // 0..1 (約0.45秒。うち最初の0.25秒=0..0.556でパッと5本指を開く)
    const aimX = st.aimX != null ? st.aimX : viewW * 0.5;
    const poseP = st.poseProgress || 0;   // 0..1 (win/lose演出用)
    const u = Math.min(viewW * 0.27, viewH * 0.165, 128);

    ctx.save();
    // プレイ中の電光掲示板より下に腕やタオルがはみ出さないようクリップ
    if (st.clipBottom != null) {
      ctx.beginPath();
      ctx.rect(0, 0, viewW, st.clipBottom);
      ctx.clip();
    }

    // 負け演出：首から下がったタオルを持ち上げて額をふく（タオルと右手を一体描画）
    if (pose === 'loseWipe') {
      drawOssanLoseWipe(ctx, viewW, viewH, u, boil, time, poseP);
      ctx.restore();
      return;
    }

    // 1. 画面左下：首から下がったタオルのはし（ふち2本線＋ほつれ糸数本・ゆるく曲がった形）
    drawHangingNeckTowel(ctx, viewW, viewH, u, boil, time, st.clipBottom);

    // 2. 自分（おっさん）の右手：姿勢計算
    const aimNorm = Math.max(-1, Math.min(1, (aimX - viewW * 0.5) / (viewW * 0.5)));
    const idleX = viewW * 0.5 + u * 0.62 + aimNorm * u * 0.18;
    const idleY = viewH - 58 - u * 0.08 + Math.sin(time * 2.4) * 3.2;
    const idleRot = -0.18 + aimNorm * 0.08;

    let hx = idleX;
    let hy = idleY;
    let hRot = idleRot;
    let hScale = 1.0;
    let spread = 0.06; // 0: すぼめて1点に集める, 1: 5本指パッと開く
    let burstAlpha = 0;
    let wristBend = 0;
    let isFist = false;
    let elbowL = [idleX + u * 0.24, viewH + u * 0.85];
    let elbowR = [idleX + u * 0.92, viewH + u * 0.72];

    if (pose === 'idle') {
      // 待機中：画面右下に右手の甲・すぼめ気味の投げキッス前の形
      hx = idleX;
      hy = idleY;
      hRot = idleRot;
      spread = 0.06;
    } else if (pose === 'charge') {
      // ため中：手が口元（画面下中央寄り）へ上がり、5本の指先が画面中央下へ向く
      const rise = Math.min(1, chargeT / 0.26);
      const ease = 1 - Math.pow(1 - rise, 2);
      const vib = Math.min(3.8, 0.7 + chargeT * 2.0) * ease;
      const targetX = viewW * 0.5 + u * 0.46 + aimNorm * u * 0.12;
      const targetY = viewH - 54 - u * 0.90;
      const targetRot = -1.76 + aimNorm * 0.08; // 指先が画面中央下（口元）を向く
      hx = lerp(idleX, targetX, ease) + Math.sin(time * 42) * vib;
      hy = lerp(idleY, targetY, ease) + Math.cos(time * 47) * vib * 0.7;
      hRot = lerp(idleRot, targetRot, ease);
      hScale = 1.0 + ease * 0.04 + Math.min(0.08, chargeT * 0.05);
      spread = lerp(0.06, 0.0, ease);
      wristBend = ease;
      // 前腕は画面右下から自然な斜め角度で滑らかに手首へつながる
      elbowL = [lerp(idleX + u * 0.24, targetX + u * 1.38, ease), lerp(viewH + u * 0.85, viewH + u * 0.38, ease)];
      elbowR = [lerp(idleX + u * 0.92, targetX + u * 1.98, ease), lerp(viewH + u * 0.72, viewH - u * 0.04, ease)];
    } else if (pose === 'throw') {
      // 発射：投げた瞬間0.25秒（throwP 0..0.556）で手がパッと開いて5本指が広がる → 戻る
      const tp = Math.max(0, Math.min(1, throwP));
      const tSec = tp * 0.45;
      const openDur = 0.25;
      let thrust = 0;
      if (tSec < 0.055) {
        // 瞬時にパッと振り出して開く
        const q = tSec / 0.055;
        thrust = 1 - Math.pow(1 - q, 3);
        spread = thrust;
        burstAlpha = thrust;
      } else if (tSec < openDur) {
        // 0.25秒まで5本指を大きく開いたまま保持
        const q = (tSec - 0.055) / (openDur - 0.055);
        thrust = 1.0 - q * 0.08;
        spread = 1.0;
        burstAlpha = Math.max(0, 1.0 - q * 0.55);
      } else {
        // 0.25秒以降：すぼめ姿勢＆待機位置へ滑らかに戻る
        const q = Math.min(1, (tSec - openDur) / (0.45 - openDur));
        const easeBack = q * q * (3 - 2 * q);
        thrust = (1 - easeBack) * 0.92;
        spread = lerp(1.0, 0.06, easeBack);
        burstAlpha = 0;
      }
      const peakX = viewW * 0.5 + u * 0.22 + aimNorm * u * 0.58;
      const peakY = viewH - 64 - u * 1.18;
      const peakRot = -0.06 + aimNorm * 0.34;
      hx = lerp(idleX, peakX, thrust);
      hy = lerp(idleY, peakY, thrust);
      hRot = lerp(idleRot, peakRot, thrust);
      hScale = lerp(1.0, 0.95, thrust);
      elbowL = [hx + u * 0.16 - aimNorm * u * 0.12, viewH + u * 0.72];
      elbowR = [hx + u * 0.86 - aimNorm * u * 0.12, viewH + u * 0.58];
    } else if (pose === 'winFistPump') {
      // 勝ち：ゆっくりガッツポーズ（握りこぶし、親指が見える）
      const p = Math.max(0, Math.min(1, poseP));
      const lift = 1 - Math.pow(1 - Math.min(1, p * 1.15), 3);
      const bob = p > 0.70 ? Math.sin((p - 0.70) * 11) * 4.5 : 0;
      hx = viewW * 0.5 + u * 0.44;
      hy = viewH - 36 - lift * u * 1.24 + bob;
      hRot = -0.10 - lift * 0.12;
      hScale = 1.0 + lift * 0.05;
      isFist = true;
      elbowL = [hx + u * 0.26, viewH + u * 0.78];
      elbowR = [hx + u * 0.96, viewH + u * 0.62];
    }

    // 手首のワールド座標とベジェ制御点を計算し、素肌の腕（前腕）を継ぎ目なくつなぐ
    const cos = Math.cos(hRot);
    const sin = Math.sin(hRot);
    function handToWorld(lx, ly) {
      return [
        hx + (lx * cos - ly * sin) * hScale,
        hy + (lx * sin + ly * cos) * hScale
      ];
    }
    const wristL = handToWorld(-u * 0.24, u * 0.38);
    const wristR = handToWorld(u * 0.24, u * 0.36);
    const tanX = -sin;
    const tanY = cos;
    const straightCtrlL = lerpPt(wristL, elbowL, 0.45);
    const straightCtrlR = lerpPt(wristR, elbowR, 0.45);
    const bentCtrlL = [wristL[0] + tanX * u * 0.34, wristL[1] + u * 0.16];
    const bentCtrlR = [wristR[0] + tanX * u * 0.64, wristR[1] + tanY * u * 0.16 + u * 0.12];
    drawSeamlessForearm(ctx, wristL, wristR, elbowL, elbowR, u, boil, 2678, {
      ctrlL: lerpPt(straightCtrlL, bentCtrlL, wristBend),
      ctrlR: lerpPt(straightCtrlR, bentCtrlR, wristBend)
    });

    // 3. 右手本体を描画
    ctx.save();
    ctx.translate(hx, hy);
    ctx.rotate(hRot);
    ctx.scale(hScale, hScale);

    if (isFist) {
      drawOssanRightFist(ctx, u, boil, poseP);
    } else {
      drawOssanRightBackHand(ctx, u, boil, spread, { burstAlpha: burstAlpha });
    }

    ctx.restore();
    ctx.restore();
  }

  // =========================================================================
  // 当てろモードHUD（時計・唇アイコン3つ・操作ヒント・電光掲示板）
  // =========================================================================
  function drawAteruHUD(ctx, viewW, viewH, boil, hud) {
    const hudAlpha = hud.hudAlpha != null ? hud.hudAlpha : 1;

    if (hudAlpha > 0.01) {
      ctx.save();
      ctx.globalAlpha = hudAlpha;

      // 1. 上部中央：駅の時計風
      const clockW = 104;
      const clockH = 38;
      const clockX = viewW * 0.5 - clockW * 0.5;
      const clockY = 14;
      wobbleRect(ctx, clockX, clockY, clockW, clockH, {
        fill: COL.INK, fillAlpha: 0.94, fillDx: 1, fillDy: 1,
        boil: boil, id: 2760, width: 2.0, amp: 0.9, color: COL.INK
      });
      wobbleRect(ctx, clockX + 4, clockY + 4, clockW - 8, clockH - 8, {
        boil: boil, id: 2765, width: 1.0, amp: 0.5, color: COL.PAPER, alpha: 0.55
      });

      ctx.save();
      ctx.fillStyle = COL.PAPER;
      ctx.font = '700 21px ' + FONT_UI;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(hud.clockText, clockX + clockW * 0.5, clockY + clockH * 0.5 + 1);
      ctx.restore();

      // 2. 時計の下：命中数（唇アイコン3つ、当たると赤く塗られる）
      const indY = clockY + clockH + 16;
      for (let i = 0; i < 3; i++) {
        const ix = viewW * 0.5 + (i - 1) * 32;
        drawMiniLipIcon(ctx, ix, indY, 8.5, i < (hud.landed || 0), boil, 2770 + i * 20);
      }

      // 3. 操作ヒント（最初の3.5秒）
      if (hud.hintAlpha > 0.02) {
        ctx.save();
        ctx.globalAlpha = hudAlpha * hud.hintAlpha;
        const isMobile = hud.isMobile !== false;
        const txt = isMobile ? '長押しでためて 離して投げろ' : '長押し（スペース可）でためて離せ';
        const fontSize = Math.min(15, Math.max(12.5, Math.round(viewW * 0.036)));
        ctx.font = '700 ' + fontSize + 'px ' + FONT_UI;
        const textW = ctx.measureText(txt).width;
        const boxW = Math.min(viewW - 24, textW + 30);
        const boxH = 38;
        const bx = viewW * 0.5 - boxW * 0.5;
        const by = clockY + clockH + 34;

        wobbleRect(ctx, bx, by, boxW, boxH, {
          fill: COL.PAPER, fillAlpha: 0.93, fillDx: 2, fillDy: 2,
          boil: boil, id: 2840, width: 2.0, amp: 1.0, stepLen: 16
        });
        ctx.fillStyle = COL.INK;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(txt, viewW * 0.5, by + boxH * 0.52);
        ctx.restore();
      }

      // 4. 画面下：電光掲示板アナウンス帯
      const barH = 38;
      const barY = viewH - barH - 8;
      const barX = 10;
      const barW = viewW - 20;
      wobbleRect(ctx, barX, barY, barW, barH, {
        fill: COL.INK, fillAlpha: 0.95, fillDx: 1, fillDy: 1,
        boil: boil, id: 2850, width: 2.2, amp: 1.0, color: COL.INK, stepLen: 22
      });
      wobbleRect(ctx, barX + 4, barY + 4, barW - 8, barH - 8, {
        boil: boil, id: 2855, width: 1.0, amp: 0.5, color: COL.PAPER, alpha: 0.4, stepLen: 26
      });

      ctx.save();
      ctx.beginPath();
      ctx.rect(barX + 8, barY + 2, barW - 16, barH - 4);
      ctx.clip();

      const urgent = hud.urgentAnnounce;
      const blink = urgent ? (Math.sin(hud.time * 12) > -0.35 ? 1 : 0.35) : 1;
      ctx.globalAlpha = hudAlpha * blink;
      ctx.fillStyle = urgent ? COL.LIP : COL.PAPER;
      ctx.font = '700 15px ' + FONT_UI;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(hud.tickerText, barX + barW - hud.tickerOffset, barY + barH * 0.5 + 1);
      ctx.restore();

      ctx.restore();
    }

    drawSpeakerButton(ctx, hud.muteBtn, hud.muted, boil);
  }

  // =========================================================================
  // 当てろ負け演出の電車（青年が乗りこみ、窓の向こうでほっとした顔）
  // =========================================================================
  function drawAteruTrain(ctx, viewW, viewH, trainLeftX, boil, opts) {
    const o = opts || {};
    const m = getTailWindowRect(viewW, viewH, trainLeftX);
    const carH = m.carH;
    const topY = m.topY;
    const carW = m.carW;
    const carCount = m.carCount;
    const gap = m.gap;
    const doorOpen = Math.max(0, Math.min(1, o.doorOpen || 0));
    const showYouthInWindow = !!o.showYouthInWindow;
    const youthHits = o.youthHits || 0;

    for (let c = 0; c < carCount; c++) {
      const x = trainLeftX + c * (carW + gap);
      if (x > viewW + 60 || x + carW < -60) continue;

      const bodyPts = [
        [x, topY],
        [x + carW, topY],
        [x + carW, topY + carH],
        [x, topY + carH]
      ];
      offsetFillPoly(ctx, bodyPts, COL.PAPER, 1, 0, 0, 2900 + c, boil);

      const underPts = [
        [x, topY + carH * 0.84],
        [x + carW, topY + carH * 0.84],
        [x + carW, topY + carH],
        [x, topY + carH]
      ];
      hatchPoly(ctx, underPts, { spacing: 7, angle: Math.PI * 0.25, alpha: 0.35, width: 1.4, boil: boil, id: 2905 + c });

      const bandY = topY + carH * 0.58;
      const bandH = carH * 0.09;
      wobbleRect(ctx, x + 2, bandY, carW - 4, bandH, {
        fill: COL.SKIN, fillAlpha: 0.72, fillDx: 0, fillDy: 2,
        boil: boil, id: 2910 + c * 5, width: 2.2, amp: 1.2, stepLen: 26
      });

      const slotCount = 4;
      const pad = 22;
      const slotW = (carW - pad * 2) / slotCount;
      for (let s = 0; s < slotCount; s++) {
        const sx = x + pad + s * slotW;
        if (s === 1 || s === 3) {
          const dW = slotW * 0.76;
          const dX = sx + slotW * 0.12;
          const dY = topY + carH * 0.12;
          const dH = carH * 0.72;
          // 開いたドアの暗い車内
          if (doorOpen > 0.02) {
            const gapW = dW * 0.72 * doorOpen;
            wobbleRect(ctx, dX + (dW - gapW) * 0.5, dY, gapW, dH, {
              fill: COL.INK, fillAlpha: 0.38, fillDx: 0, fillDy: 0, boil: boil, id: 2920 + s, width: 1.2
            });
          }
          wobbleRect(ctx, dX, dY, dW, dH, { boil: boil, id: 2925 + c * 20 + s * 4, width: 2.2, amp: 1.0, stepLen: 22 });
          const slide = dW * 0.34 * doorOpen;
          wobbleLine(ctx, dX + dW * 0.5 - slide, dY, dX + dW * 0.5 - slide, dY + dH, { boil: boil, id: 2927 + c * 20 + s * 4, width: 1.8, amp: 0.9 });
          if (slide > 2) {
            wobbleLine(ctx, dX + dW * 0.5 + slide, dY, dX + dW * 0.5 + slide, dY + dH, { boil: boil, id: 2928 + c * 20 + s * 4, width: 1.8, amp: 0.9 });
          }
          // ドア窓
          const dwH = carH * 0.28;
          if (doorOpen < 0.5) {
            wobbleRect(ctx, dX + 8, dY + 14, dW * 0.5 - 12, dwH, { fill: COL.INK, fillAlpha: 0.16, fillDx: 0, fillDy: 0, boil: boil, id: 2935 + s, width: 1.8, amp: 0.8 });
            wobbleRect(ctx, dX + dW * 0.5 + 4, dY + 14, dW * 0.5 - 12, dwH, { fill: COL.INK, fillAlpha: 0.16, fillDx: 0, fillDy: 0, boil: boil, id: 2940 + s, width: 1.8, amp: 0.8 });
          }
        } else {
          const wX = sx + 6;
          const wY = topY + carH * 0.16;
          const wW = slotW - 12;
          const wH = carH * 0.34;
          const wPts = [[wX, wY], [wX + wW, wY], [wX + wW, wY + wH], [wX, wY + wH]];
          const isYouthWin = (c === 1 && s === 2 && showYouthInWindow);
          offsetFillPoly(ctx, wPts, COL.INK, isYouthWin ? 0.10 : 0.15, 0, 0, 2945 + s, boil);

          if (isYouthWin) {
            // 窓の向こうでほっとした顔の青年
            ctx.save();
            ctx.beginPath();
            ctx.rect(wX + 2, wY + 2, wW - 4, wH - 4);
            ctx.clip();
            const u = Math.min(wW * 0.44, wH * 0.42, 54);
            const yx = wX + wW * 0.5;
            const yy = wY + wH * 0.58;
            // スーツ肩
            const shPts = [[yx - u * 0.95, yy + u * 0.55], [yx + u * 0.95, yy + u * 0.55], [yx + u * 1.1, yy + u * 1.6], [yx - u * 1.1, yy + u * 1.6]];
            offsetFillPoly(ctx, shPts, COL.INK, 0.22, 1, 1, 2950, boil);
            hatchPoly(ctx, shPts, { spacing: 5, angle: Math.PI * 0.25, alpha: 0.5, width: 1.0, boil: boil, id: 2951 });
            wobblePoly(ctx, shPts, { closed: true, boil: boil, id: 2952, width: 2.0, amp: 0.8 });
            // 顔
            const fPts = makeOrganicEllipsePts(yx, yy - u * 0.06, u * 0.54, u * 0.64, 14, 2955, 0.05);
            offsetFillPoly(ctx, fPts, COL.PAPER, 1, 0, 0, 2956, boil);
            offsetFillPoly(ctx, fPts, COL.SKIN, youthHits >= 2 ? 0.45 : (youthHits === 1 ? 0.72 : 1), 1.8, 1.5, 2957, boil);
            wobblePoly(ctx, fPts, { closed: true, boil: boil, id: 2958, width: 2.1, amp: 0.9 });
            // 短髪
            const hPts = [
              [yx - u * 0.56, yy - u * 0.16], [yx - u * 0.52, yy - u * 0.66],
              [yx, yy - u * 0.78], [yx + u * 0.52, yy - u * 0.64],
              [yx + u * 0.56, yy - u * 0.14], [yx + u * 0.26, yy - u * 0.36],
              [yx - u * 0.18, yy - u * 0.38]
            ];
            offsetFillPoly(ctx, hPts, COL.INK, 0.72, 1, 1, 2962, boil);
            wobblePoly(ctx, hPts, { closed: true, boil: boil, id: 2963, width: 1.9, amp: 0.7 });
            // ほっとした閉じ目（弧線）と安堵の口
            wobblePoly(ctx, [[yx - u * 0.30, yy - u * 0.08], [yx - u * 0.20, yy - u * 0.14], [yx - u * 0.10, yy - u * 0.08]], { boil: boil, id: 2968, width: 1.8, amp: 0.4 });
            wobblePoly(ctx, [[yx + u * 0.10, yy - u * 0.08], [yx + u * 0.20, yy - u * 0.14], [yx + u * 0.30, yy - u * 0.08]], { boil: boil, id: 2971, width: 1.8, amp: 0.4 });
            wobblePoly(ctx, [[yx - u * 0.14, yy + u * 0.22], [yx, yy + u * 0.29], [yx + u * 0.14, yy + u * 0.22]], { boil: boil, id: 2974, width: 1.7, amp: 0.4 });
            // 窓ガラスの斜め反射線
            wobbleLine(ctx, wX + wW * 0.14, wY + wH * 0.20, wX + wW * 0.36, wY + wH * 0.82, { boil: boil, id: 2977, width: 1.4, color: COL.PAPER, alpha: 0.55 });
            ctx.restore();
          } else {
            hatchPoly(ctx, wPts, { spacing: 11, angle: Math.PI * 0.25, alpha: 0.18, width: 1.0, boil: boil, id: 2980 + s });
          }
          wobblePoly(ctx, wPts, { closed: true, boil: boil, id: 2985 + c * 15 + s * 3, width: 2.4, amp: 1.1, stepLen: 18 });
        }
      }

      wobblePoly(ctx, bodyPts, { closed: true, boil: boil, id: 2995 + c * 5, width: 3.4, amp: 1.6, stepLen: 26 });
      wobbleLine(ctx, x, topY + 14, x + carW, topY + 14, { boil: boil, id: 3000 + c, width: 2.0, amp: 1.2, stepLen: 28 });

      if (c < carCount - 1) {
        wobbleRect(ctx, x + carW, topY + carH * 0.14, gap, carH * 0.68, {
          fill: COL.INK, fillAlpha: 0.72, fillDx: 0, fillDy: 0, boil: boil, id: 3005 + c, width: 1.8
        });
      }
    }

    const speedA = o.speedAlpha != null ? o.speedAlpha : 0;
    if (speedA > 0.02) {
      for (let i = 0; i < 6; i++) {
        const ly = topY + carH * (0.12 + i * 0.16);
        const span = viewW + 260;
        const lx = (((trainLeftX * 1.4 + i * 190) % span) + span) % span - 130;
        wobbleLine(ctx, lx, ly, lx + 110, ly, { boil: boil, id: 3010 + i, width: 1.6, amp: 0.8, alpha: speedA });
      }
    }
  }

  // =========================================================================
  // 結果画面「投げキッス命中証明書」（診断書と同じ書類風・命中部位図・判子・発行者）
  // =========================================================================
  function drawYouthHitChart(ctx, boxX, boxY, boxW, boxH, faceMarks, boil) {
    wobbleRect(ctx, boxX, boxY, boxW, boxH, {
      boil: boil, id: 3110, width: 1.1, amp: 0.5, alpha: 0.42, stepLen: 22
    });

    const marks = faceMarks || [];
    const noHits = marks.length === 0;
    const fcx = noHits ? (boxX + boxW * 0.36) : (boxX + boxW * 0.5);
    const fcy = boxY + boxH * 0.54;
    const faceRy = Math.min(boxH * 0.39, boxW * (noHits ? 0.21 : 0.27), 62);
    const faceRx = faceRy * 0.78;

    // 襟とネクタイの輪郭（青年だとわかる目印）
    const neckY = fcy + faceRy * 0.92;
    wobblePoly(ctx, [
      [fcx - faceRx * 0.72, neckY + faceRy * 0.24],
      [fcx - faceRx * 0.28, neckY],
      [fcx, neckY + faceRy * 0.24],
      [fcx + faceRx * 0.28, neckY],
      [fcx + faceRx * 0.72, neckY + faceRy * 0.24]
    ], { closed: false, boil: boil, id: 3112, width: 1.3, amp: 0.45, alpha: 0.65 });

    // 青年の顔正面図（短髪＋ゆるい点の目＋鼻＋口）
    const facePts = makeOrganicEllipsePts(fcx, fcy, faceRx, faceRy, 18, 3115, 0.045);
    wobblePoly(ctx, facePts, { closed: true, boil: boil, id: 3116, width: 1.8, amp: 0.75, alpha: 0.85, stepLen: 12 });

    // 短髪輪郭
    const hairPts = [
      [fcx - faceRx * 1.02, fcy - faceRy * 0.08],
      [fcx - faceRx * 0.94, fcy - faceRy * 0.72],
      [fcx - faceRx * 0.32, fcy - faceRy * 1.12],
      [fcx + faceRx * 0.36, fcy - faceRy * 1.08],
      [fcx + faceRx * 0.94, fcy - faceRy * 0.68],
      [fcx + faceRx * 1.00, fcy - faceRy * 0.08],
      [fcx + faceRx * 0.56, fcy - faceRy * 0.44],
      [fcx + faceRx * 0.14, fcy - faceRy * 0.34],
      [fcx - faceRx * 0.22, fcy - faceRy * 0.48],
      [fcx - faceRx * 0.68, fcy - faceRy * 0.32]
    ];
    hatchPoly(ctx, hairPts, { spacing: 4.5, angle: Math.PI * 0.25, alpha: 0.32, width: 1.0, boil: boil, id: 3118 });
    wobblePoly(ctx, hairPts, { closed: true, boil: boil, id: 3119, width: 1.6, amp: 0.6, alpha: 0.82, stepLen: 10 });

    // 点の目
    const eyeSpan = faceRx * 0.36;
    const eyeY = fcy - faceRy * 0.08;
    ctx.save();
    ctx.fillStyle = COL.INK;
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    ctx.arc(fcx - eyeSpan, eyeY, Math.max(2, faceRx * 0.06), 0, Math.PI * 2);
    ctx.arc(fcx + eyeSpan, eyeY, Math.max(2, faceRx * 0.06), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 鼻・口
    wobbleLine(ctx, fcx, fcy - faceRy * 0.02, fcx + faceRx * 0.05, fcy + faceRy * 0.16, { boil: boil, id: 3130, width: 1.3, amp: 0.4, alpha: 0.72 });
    const mouthY = fcy + faceRy * 0.44;
    wobbleLine(ctx, fcx - faceRx * 0.20, mouthY, fcx + faceRx * 0.20, mouthY + 1, { boil: boil, id: 3134, width: 1.4, amp: 0.45, alpha: 0.76 });

    if (noHits) {
      ctx.save();
      ctx.translate(boxX + boxW * 0.74, fcy);
      ctx.rotate(-0.09);
      const fontSz = Math.max(17, Math.min(22, Math.round(faceRy * 0.38)));
      ctx.font = '900 ' + fontSz + 'px ' + FONT_MINCHO;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = COL.INK;
      ctx.globalAlpha = 0.85;
      ctx.fillText('無傷', 0, 0);
      wobbleLine(ctx, -fontSz * 1.2, fontSz * 0.62, fontSz * 1.2, fontSz * 0.56, {
        boil: boil, id: 3140, width: 1.7, amp: 0.7, alpha: 0.72
      });
      ctx.restore();
      return;
    }

    const markSize = Math.max(11, Math.min(20, faceRx * 0.36));
    for (let i = 0; i < marks.length; i++) {
      const m = marks[i];
      const mx = fcx + Math.max(-0.78, Math.min(0.78, m.nx)) * faceRx;
      const my = fcy + Math.max(-0.76, Math.min(0.78, m.ny)) * faceRy;
      drawKissMark(ctx, {
        id: m.id || (7500 + i * 37),
        x: mx,
        y: my,
        size: markSize,
        rot: m.rot || (-0.20 + i * 0.22),
        alpha: 0.88
      }, boil);
    }
  }

  function drawAteruResultCert(ctx, viewW, viewH, boil, res, ui) {
    const padX = Math.max(16, (viewW - Math.min(viewW - 28, 420)) * 0.5);
    const cardW = viewW - padX * 2;
    const btnAreaH = 82;
    const topMargin = Math.max(50, viewH * 0.055);
    const cardH = Math.min(viewH - topMargin - btnAreaH - 12, 666);
    const cardX = padX;
    const cardY = topMargin;

    wobbleRect(ctx, cardX, cardY, cardW, cardH, {
      fill: COL.PAPER, fillAlpha: 0.98, fillDx: 0, fillDy: 0,
      boil: boil, id: 3210, width: 2.8, amp: 1.2, stepLen: 20
    });
    wobbleRect(ctx, cardX + 6, cardY + 6, cardW - 12, cardH - 12, {
      boil: boil, id: 3215, width: 1.2, amp: 0.7, alpha: 0.7, stepLen: 22
    });

    const innerX = cardX + 18;
    const innerW = cardW - 36;
    let y = cardY + 28;

    ctx.save();
    ctx.fillStyle = COL.INK;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const titleF = Math.min(23, Math.round(cardW * 0.064));
    ctx.font = '900 ' + titleF + 'px ' + FONT_MINCHO;
    ctx.fillText('投げキッス命中証明書', cardX + cardW * 0.5, y);

    y += 16;
    wobbleLine(ctx, innerX, y, innerX + innerW, y, { boil: boil, id: 3220, width: 2.2, amp: 0.8, stepLen: 18 });
    wobbleLine(ctx, innerX, y + 4, innerX + innerW, y + 4, { boil: boil, id: 3221, width: 1.1, amp: 0.6, stepLen: 18 });

    y += 15;
    ctx.font = '400 11.5px ' + FONT_UI;
    ctx.textAlign = 'right';
    ctx.fillText('発行日：' + res.dateStr, innerX + innerW, y);
    if (res.winTimeStr) {
      ctx.textAlign = 'left';
      ctx.fillText('達成時間：' + res.winTimeStr, innerX + 2, y);
    }

    // 項目行（6行）
    y += 12;
    const rowH = Math.min(29, Math.max(23, (cardH - 340) / 6));
    const rows = [
      ['投げた数', res.thrown + '発'],
      ['命中数', res.landed + '発'],
      ['命中率', res.accuracyStr],
      ['平均ため時間', res.avgChargeStr],
      ['いちばん長いため', res.maxChargeStr],
      ['青年の顔色', res.complexion]
    ];

    const labelW = Math.min(130, innerW * 0.43);
    for (let i = 0; i < rows.length; i++) {
      wobbleLine(ctx, innerX, y, innerX + innerW, y, { boil: boil, id: 3230 + i, width: 1.1, amp: 0.55, alpha: 0.65, stepLen: 20 });
      const midY = y + rowH * 0.52;
      ctx.textAlign = 'left';
      ctx.font = '700 12.5px ' + FONT_MINCHO;
      ctx.fillStyle = COL.INK;
      ctx.fillText(rows[i][0], innerX + 4, midY);

      wobbleLine(ctx, innerX + labelW, y + 3, innerX + labelW, y + rowH - 3, {
        boil: boil, id: 3240 + i, width: 1.0, amp: 0.4, alpha: 0.45
      });

      const valX = innerX + labelW + 10;
      const valMaxW = innerW - labelW - 14;
      const highlight = (i === 5 && rows[i][1] === '真っ白') || (i === 1 && res.landed >= 3);
      ctx.fillStyle = highlight ? COL.LIP : COL.INK;
      ctx.font = '700 13.5px ' + FONT_UI;
      ctx.fillText(rows[i][1], valX, midY, valMaxW);

      // 自己ベスト更新マーク（最速勝ちタイム）
      if (i === 1 && res.isNewBest) {
        const tw = Math.min(ctx.measureText(rows[i][1]).width, valMaxW - 60);
        const rx = 24;
        const ry = Math.min(11.5, rowH * 0.44);
        const bCx = Math.min(innerX + innerW - rx - 4, valX + tw + rx + 12);
        const bCy = midY - 0.5;
        ctx.save();
        ctx.translate(bCx, bCy);
        ctx.rotate(-0.07);
        const ringPts = makeOrganicEllipsePts(0, 0, rx, ry, 16, 3252, 0.06);
        wobblePoly(ctx, ringPts, { closed: true, boil: boil, id: 3253, width: 1.9, amp: 0.6, color: COL.LIP, alpha: 0.92, stepLen: 10 });
        ctx.fillStyle = COL.LIP;
        ctx.font = '900 10.5px ' + FONT_MINCHO;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('最速', 0, 0.5);
        ctx.restore();
      }
      y += rowH;
    }
    wobbleLine(ctx, innerX, y, innerX + innerW, y, { boil: boil, id: 3260, width: 1.6, amp: 0.7, stepLen: 20 });

    // 所見欄
    y += 14;
    ctx.textAlign = 'left';
    ctx.fillStyle = COL.INK;
    ctx.font = '700 12.5px ' + FONT_MINCHO;
    ctx.fillText('【所見】', innerX + 2, y);

    y += 18;
    const remarkF = Math.min(13.5, Math.max(11.5, Math.round(cardW * 0.036)));
    const remarkLineH = remarkF + 5;
    ctx.font = '700 ' + remarkF + 'px ' + FONT_MINCHO;
    const lines = wrapJapanese(ctx, res.remark, innerW - 10);
    for (let i = 0; i < lines.length; i++) {
      ctx.fillText(lines[i], innerX + 6, y + i * remarkLineH);
    }
    y += lines.length * remarkLineH + 4;

    // 発行者＆判子の位置
    const stampSize = Math.min(68, Math.max(54, cardW * 0.175));
    const stampX = cardX + cardW - stampSize - 16;
    const stampY = cardY + cardH - stampSize - 14;
    const docY = cardY + cardH - 32;

    // 命中部位図
    const chartLabelY = y + 6;
    ctx.textAlign = 'left';
    ctx.fillStyle = COL.INK;
    ctx.font = '700 12.5px ' + FONT_MINCHO;
    ctx.fillText('【命中部位図】', innerX + 2, chartLabelY);

    const chartTop = chartLabelY + 13;
    const chartBot = Math.min(docY - 20, stampY - 6);
    const chartH = Math.max(70, chartBot - chartTop);
    drawYouthHitChart(ctx, innerX + 2, chartTop, innerW - 4, chartH, res.faceMarks, boil);

    // 発行者（左下）
    wobbleLine(ctx, innerX, docY - 16, innerX + innerW - stampSize - 10, docY - 16, {
      boil: boil, id: 3270, width: 1.0, amp: 0.5, alpha: 0.45
    });
    ctx.font = '400 12px ' + FONT_MINCHO;
    ctx.fillStyle = COL.INK;
    ctx.textAlign = 'left';
    ctx.fillText('発行：向かいのホームの駅員', innerX + 4, docY);

    // 右下判子（成就 / 片想い / 百発百中）
    drawHankoStamp(ctx, stampX + stampSize * 0.5, stampY + stampSize * 0.5, stampSize, res.stampText, boil);

    ctx.restore();

    // 下部ボタン2つ：「もう一回当てる」「タイトルへ」
    drawTicketButton(ctx, ui.retryBtn, 'もう一回当てる', boil, 3280, { accent: true, fontSize: 18 });
    drawTicketButton(ctx, ui.homeBtn, 'タイトルへ', boil, 3295, { accent: false, fontSize: 17 });
    drawSpeakerButton(ctx, ui.muteBtn, ui.muted, boil);
  }

  global.YDraw = {
    COL: COL,
    FONT_MINCHO: FONT_MINCHO,
    FONT_UI: FONT_UI,
    getBoilFrame: getBoilFrame,
    createPaperTexture: createPaperTexture,
    wobbleLine: wobbleLine,
    wobblePoly: wobblePoly,
    wobbleRect: wobbleRect,
    offsetFillPoly: offsetFillPoly,
    hatchPoly: hatchPoly,
    drawBackground: drawBackground,
    drawMainPillarOverlay: drawMainPillarOverlay,
    drawBenchForegroundOverlay: drawBenchForegroundOverlay,
    drawOssan: drawOssan,
    drawDetailedLips: drawDetailedLips,
    drawFlyingKiss: drawFlyingKiss,
    drawKissMark: drawKissMark,
    getTailWindowRect: getTailWindowRect,
    drawTrain: drawTrain,
    drawClearOnomatopoeia: drawClearOnomatopoeia,
    drawStationAttendantPeek: drawStationAttendantPeek,
    drawLoveBanner: drawLoveBanner,
    drawSpeechBubble: drawSpeechBubble,
    drawMissText: drawMissText,
    drawSpeakerButton: drawSpeakerButton,
    drawBackLink: drawBackLink,
    drawTicketButton: drawTicketButton,
    drawTitleUI: drawTitleUI,
    drawGameHUD: drawGameHUD,
    drawResultCert: drawResultCert,
    // モード2「当てろ」追加描画API
    drawMiniLipIcon: drawMiniLipIcon,
    drawAteruBanner: drawAteruBanner,
    drawAimReticle: drawAimReticle,
    drawYouth: drawYouth,
    drawOssanFirstPerson: drawOssanFirstPerson,
    drawAteruHUD: drawAteruHUD,
    drawAteruTrain: drawAteruTrain,
    drawAteruResultCert: drawAteruResultCert
  };
})(window);
