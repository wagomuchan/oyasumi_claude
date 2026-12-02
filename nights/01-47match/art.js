// ==========================================================
// 47マッチ v2 — 絵本アート描画＆フォールバックモジュール（art.js）
// img/ の生成画像があれば優先表示し、未生成・読み込み失敗時は
// 既存の SVG アバターや水彩風グラデーションにさりげなく切り替える。
// ==========================================================
(function () {
  "use strict";

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // 16進カラーを明るく/柔らかく混ぜるヘルパー
  function hexToRgba(hex, alpha) {
    const clean = String(hex || "#ff6f61").replace("#", "");
    const full = clean.length === 3
      ? clean.split("").map((c) => c + c).join("")
      : clean.padEnd(6, "8");
    const r = parseInt(full.slice(0, 2), 16) || 255;
    const g = parseInt(full.slice(2, 4), 16) || 111;
    const b = parseInt(full.slice(4, 6), 16) || 97;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  // 画像読み込み完了 / エラー共通イベント属性
  // onerror で要素自体を外すことで、壊れた画像アイコンを出さずフォールバックだけ見せる
  const IMG_HANDLERS =
    `onload="this.classList.add('loaded');if(this.parentElement){this.parentElement.classList.add('has-art');}" ` +
    `onerror="this.remove()"`;

  /**
   * キャラクターの絵（正方形・円形・カード上部など）
   * - img/chara/{id}.webp を読み込み、なければ SVG アバター＋水彩背景
   */
  function renderCharaArt(pref, options = {}) {
    const cls = options.className || "";
    const mood = options.mood || window.Avatar.moodFromAffection(options.affection != null ? options.affection : 10);
    const svgSize = options.svgSize || 96;
    const silhouette = Boolean(options.silhouette);
    const bgColor = silhouette ? "#d9d1c7" : (pref && pref.color ? pref.color : "#ff8b7b");
    const soft1 = hexToRgba(bgColor, 0.24);
    const soft2 = hexToRgba(bgColor, 0.08);
    const showImg = !silhouette && pref && pref.id;
    const alt = pref ? `${pref.name}のイラスト` : "キャラクター";

    return `
      <div class="art-box art-chara ${esc(cls)} ${silhouette ? "is-silhouette" : ""}" style="--pref-color:${esc(bgColor)};--pref-soft:${soft1};--pref-tint:${soft2};">
        <div class="art-fallback art-chara-fallback">
          ${window.Avatar.renderPrefAvatar(pref, { size: svgSize, mood, silhouette })}
        </div>
        ${showImg ? `<img class="art-img" src="img/chara/${esc(pref.id)}.webp" alt="${esc(alt)}" loading="eager" ${IMG_HANDLERS}>` : ""}
      </div>
    `;
  }

  /**
   * デートスポット背景（960×540）
   * - img/spot/{id}-{spotIdx}.webp を読み込み、なければ水彩風の風景グラデーション＋シルエット丘
   */
  function renderSpotArt(pref, spotIdx = 0, options = {}) {
    const cls = options.className || "";
    const color = (pref && pref.color) || "#7fb3d5";
    const motif = (pref && pref.motif) || "🗾";
    const c1 = hexToRgba(color, 0.52);
    const c2 = hexToRgba(color, 0.18);
    const c3 = hexToRgba(color, 0.72);
    const spot = pref && pref.spots && pref.spots[spotIdx];
    const spotName = spot ? spot.name : (pref ? pref.name : "名所");

    return `
      <div class="art-box art-spot ${esc(cls)}" style="--pref-color:${esc(color)};--spot-c1:${c1};--spot-c2:${c2};--spot-c3:${c3};">
        <div class="art-fallback art-spot-fallback" aria-hidden="true">
          <div class="spot-sky-sun"></div>
          <svg class="spot-hills" viewBox="0 0 400 180" preserveAspectRatio="none">
            <path d="M0 115 Q90 65 185 105 T400 92 L400 180 L0 180 Z" fill="${c2}"/>
            <path d="M0 135 Q130 95 255 128 T400 118 L400 180 L0 180 Z" fill="${c1}"/>
            <path d="M0 156 Q160 132 300 154 T400 146 L400 180 L0 180 Z" fill="${c3}"/>
          </svg>
          <span class="spot-motif-watermark">${esc(motif)}</span>
        </div>
        ${pref && pref.id ? `<img class="art-img" src="img/spot/${esc(pref.id)}-${Number(spotIdx) || 0}.webp" alt="${esc(spotName)}" loading="eager" ${IMG_HANDLERS}>` : ""}
      </div>
    `;
  }

  /**
   * 名産品イラスト（320×320 正方形）
   * - img/item/{fromId}-{itemIdx}.webp を読み込み、なければご当地スタンプ風バッジ＋絵文字
   */
  function renderItemArt(item, pref, options = {}) {
    const cls = options.className || "";
    const extras = window.V2_EXTRAS || {};
    const emojiMap = extras.productEmoji || {};
    const emoji = emojiMap[item && item.name] || (pref && pref.motif) || "🎁";
    const color = (pref && pref.color) || "#ff8b7b";
    const fromId = (item && item.fromId) || (pref && pref.id) || "";
    let idx = item && typeof item.itemIdx === "number" ? item.itemIdx : -1;
    if (idx < 0 && pref && Array.isArray(pref.products) && item && item.name) {
      idx = pref.products.indexOf(item.name);
    }
    const canLoadImg = Boolean(fromId && fromId !== "special" && idx >= 0);

    return `
      <div class="art-box art-item ${esc(cls)}" style="--pref-color:${esc(color)};--item-bg:${hexToRgba(color, 0.16)};--item-ring:${hexToRgba(color, 0.38)};">
        <div class="art-fallback art-item-fallback" aria-hidden="true">
          <div class="item-medallion">
            <span class="item-emoji">${esc(emoji)}</span>
          </div>
          <span class="item-ribbon">${esc(pref ? pref.name.replace(/[都道府県]$/, "") : "名産")}</span>
        </div>
        ${canLoadImg ? `<img class="art-img" src="img/item/${esc(fromId)}-${idx}.webp" alt="${esc(item.name || "名産品")}" loading="eager" ${IMG_HANDLERS}>` : ""}
      </div>
    `;
  }

  /**
   * 共通シーン背景（960×540）
   * sceneKey: 'train' | 'chapel' | 'shrine' | 'reception' | 'home' | 'night' | 'letter'
   */
  function renderSceneArt(sceneKey, options = {}) {
    const cls = options.className || "";
    const meta = {
      train: {
        bg: "linear-gradient(180deg, #9ecae1 0%, #dbeeff 52%, #b6d6a6 52%, #7ba86e 100%)",
        icon: "🚃",
        deco: `<div class="scene-train-tracks"></div><div class="scene-clouds">☁️　　☁️</div>`
      },
      chapel: {
        bg: "linear-gradient(180deg, #fff6ea 0%, #ffe6d9 52%, #f8d8c8 100%)",
        icon: "⛪",
        deco: `<div class="scene-rays"></div>`
      },
      shrine: {
        bg: "linear-gradient(180deg, #fde8d7 0%, #f6ccb5 48%, #d76a52 100%)",
        icon: "⛩️",
        deco: `<div class="scene-torii-bar"></div>`
      },
      reception: {
        bg: "linear-gradient(180deg, #fff2d6 0%, #ffe0b5 58%, #f2c08d 100%)",
        icon: "🥂",
        deco: `<div class="scene-garland">✨ 🎊 ✨ 💐 ✨</div>`
      },
      home: {
        bg: "linear-gradient(180deg, #fff5df 0%, #fde7c4 58%, #efd0a3 100%)",
        icon: "🏡",
        deco: `<div class="scene-window-glow"></div>`
      },
      night: {
        bg: "linear-gradient(180deg, #1d2238 0%, #2f3554 55%, #464769 100%)",
        icon: "🌙",
        deco: `<div class="scene-stars">✦　　✧　　✦</div>`
      },
      letter: {
        bg: "linear-gradient(180deg, #fffaf1 0%, #f6e7d4 100%)",
        icon: "💌",
        deco: `<div class="scene-lace"></div>`
      }
    };
    const cfg = meta[sceneKey] || meta.letter;

    return `
      <div class="art-box art-scene scene-${esc(sceneKey)} ${esc(cls)}" style="background:${cfg.bg};">
        <div class="art-fallback art-scene-fallback" aria-hidden="true">
          ${cfg.deco}
          <span class="scene-fallback-icon">${cfg.icon}</span>
        </div>
        <img class="art-img" src="img/scene/${esc(sceneKey)}.webp" alt="${esc(sceneKey)}" loading="eager" ${IMG_HANDLERS}>
      </div>
    `;
  }

  window.Art = {
    renderCharaArt,
    renderSpotArt,
    renderItemArt,
    renderSceneArt,
    hexToRgba
  };
})();
