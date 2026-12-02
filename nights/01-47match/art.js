// ==========================================================
// 47マッチ v2 — 昭和観光ポスター×リソグラフ アート描画＆フォールバック（art.js）
// img/ の生成画像があれば優先表示し、未生成・読み込み失敗時は
// 5色（紙 #f6ecd9 / コーラル #ef6a55 / 藍 #2f3e6b / からし #e3a83a / 若草 #6f9f72）
// のフラットなリソグラフ風 SVG / アバターへさりげなく切り替える。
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

  function hexToRgba(hex, alpha) {
    const clean = String(hex || "#ef6a55").replace("#", "");
    const full = clean.length === 3
      ? clean.split("").map((c) => c + c).join("")
      : clean.padEnd(6, "8");
    const r = parseInt(full.slice(0, 2), 16) || 239;
    const g = parseInt(full.slice(2, 4), 16) || 106;
    const b = parseInt(full.slice(4, 6), 16) || 85;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  // 画像読み込み完了 / エラー共通ハンドラ（壊れた画像アイコンを出さない）
  const IMG_HANDLERS =
    `onload="this.classList.add('loaded');if(this.parentElement){this.parentElement.classList.add('has-art');}" ` +
    `onerror="this.remove()"`;

  /**
   * キャラクターの絵（正方形・丸枠・カード上部・紙芝居立ち絵など）
   * - img/chara/{id}.webp を読み込み、なければリソグラフ調 SVG アバターへフォールバック
   */
  function renderCharaArt(pref, options = {}) {
    const cls = options.className || "";
    const mood = options.mood || window.Avatar.moodFromAffection(options.affection != null ? options.affection : 10);
    const svgSize = options.svgSize || 96;
    const silhouette = Boolean(options.silhouette);
    const accent = silhouette ? "#c4baaa" : (pref && pref.color ? pref.color : "#ef6a55");
    const showImg = !silhouette && pref && pref.id;
    const alt = pref ? `${pref.name}のイラスト` : "キャラクター";

    return `
      <div class="art-box art-chara ${esc(cls)} ${silhouette ? "is-silhouette" : ""}" style="--pref-color:${esc(accent)};--pref-soft:${hexToRgba(accent, 0.16)};--pref-tint:${hexToRgba(accent, 0.08)};">
        <div class="art-fallback art-chara-fallback">
          ${window.Avatar.renderPrefAvatar(pref, { size: svgSize, mood, silhouette })}
        </div>
        ${showImg ? `<img class="art-img" src="img/chara/${esc(pref.id)}.webp" alt="${esc(alt)}" loading="eager" ${IMG_HANDLERS}>` : ""}
      </div>
    `;
  }

  /**
   * デートスポット背景（960×540）
   * - img/spot/{id}-{spotIdx}.webp を読み込み、なければ昭和観光ポスター風の5色SVG風景
   */
  function renderSpotArt(pref, spotIdx = 0, options = {}) {
    const cls = options.className || "";
    const accent = (pref && pref.color) || "#ef6a55";
    const motif = (pref && pref.motif) || "🗾";
    const spot = pref && pref.spots && pref.spots[spotIdx];
    const spotName = spot ? spot.name : (pref ? pref.name : "名所");

    // 県ごとに太陽の位置や山の形を少しずつ変える
    let hash = Number(spotIdx) * 17;
    const idStr = (pref && pref.id) || "jp";
    for (let i = 0; i < idStr.length; i++) hash = (hash * 31 + idStr.charCodeAt(i)) | 0;
    const sunX = 110 + (Math.abs(hash) % 260);
    const sunY = 66 + (Math.abs(hash >> 3) % 34);

    return `
      <div class="art-box art-spot ${esc(cls)}" style="--pref-color:${esc(accent)};">
        <div class="art-fallback art-spot-fallback" aria-hidden="true">
          <svg class="spot-poster-svg" viewBox="0 0 480 270" preserveAspectRatio="xMidYMid slice">
            <rect width="480" height="270" fill="#f6ecd9"/>
            <!-- 網点風の雲シルエット -->
            <rect x="30" y="34" width="110" height="22" rx="11" fill="#e3a83a" opacity="0.85"/>
            <rect x="52" y="24" width="66" height="18" rx="9" fill="#ef6a55" opacity="0.45"/>
            <rect x="330" y="42" width="118" height="22" rx="11" fill="#ef6a55" opacity="0.72"/>
            <rect x="352" y="30" width="70" height="16" rx="8" fill="#2f3e6b" opacity="0.16"/>
            <!-- 太陽（コーラル） -->
            <circle cx="${sunX}" cy="${sunY}" r="34" fill="#ef6a55"/>
            <circle cx="${sunX + 3}" cy="${sunY + 2}" r="34" fill="#e3a83a" opacity="0.28"/>
            <!-- 三角の山・島（藍と若草の版重ね） -->
            <polygon points="0,152 68,94 142,152" fill="#2f3e6b"/>
            <polygon points="88,152 162,108 230,152" fill="#6f9f72"/>
            <polygon points="295,152 368,112 430,152" fill="#6f9f72"/>
            <polygon points="390,152 460,96 480,152" fill="#2f3e6b"/>
            <!-- 昭和ポスター風の横じまの海・水平線 -->
            <rect x="0" y="152" width="480" height="4" fill="#2f3e6b"/>
            <rect x="0" y="162" width="480" height="3" fill="#2f3e6b"/>
            <rect x="0" y="172" width="480" height="3" fill="#2f3e6b"/>
            <rect x="0" y="184" width="480" height="3" fill="#2f3e6b"/>
            <!-- 手前の海岸線カーブ（藍＋若草＋県アクセント細線） -->
            <path d="M0 198 Q130 186 210 218 T480 232 L480 270 L0 270 Z" fill="#2f3e6b"/>
            <path d="M0 206 Q130 194 210 226 T480 240 L480 247 Q290 232 206 232 Q125 202 0 214 Z" fill="#6f9f72"/>
            <rect x="0" y="262" width="480" height="8" fill="${esc(accent)}"/>
          </svg>
          <span class="spot-motif-stamp">${esc(motif)}</span>
        </div>
        ${pref && pref.id ? `<img class="art-img" src="img/spot/${esc(pref.id)}-${Number(spotIdx) || 0}.webp" alt="${esc(spotName)}" loading="eager" ${IMG_HANDLERS}>` : ""}
      </div>
    `;
  }

  /**
   * 名産品名から元の県IDとproducts配列インデックスを解決する
   */
  function resolveItemMeta(item, prefHint) {
    const allPrefs = Array.isArray(window.PREFS) ? window.PREFS : [];
    let fromId = (item && item.fromId) || (prefHint && prefHint.id) || "";
    let ownerPref = prefHint || allPrefs.find((p) => p.id === fromId) || null;
    let idx = item && typeof item.itemIdx === "number" ? item.itemIdx : -1;

    if (ownerPref && Array.isArray(ownerPref.products) && item && item.name && idx < 0) {
      idx = ownerPref.products.indexOf(item.name);
    }

    // special 等の場合、全県から該当の名産品を探す
    if ((idx < 0 || !fromId || fromId === "special") && item && item.name) {
      for (let i = 0; i < allPrefs.length; i++) {
        const p = allPrefs[i];
        if (Array.isArray(p.products)) {
          const found = p.products.indexOf(item.name);
          if (found >= 0) {
            fromId = p.id;
            ownerPref = p;
            idx = found;
            break;
          }
        }
      }
    }

    return { fromId, ownerPref, idx };
  }

  /**
   * 名産品イラスト（320×320 正方形）
   * - img/item/{fromId}-{idx}.webp を読み込み、なければ荷札・化粧箱風リソグラフフォールバック
   */
  function renderItemArt(item, pref, options = {}) {
    const cls = options.className || "";
    const extras = window.V2_EXTRAS || {};
    const emojiMap = extras.productEmoji || {};
    const resolved = resolveItemMeta(item, pref);
    const ownerPref = resolved.ownerPref || pref;
    const emoji = emojiMap[item && item.name] || (ownerPref && ownerPref.motif) || "🎁";
    const accent = (ownerPref && ownerPref.color) || "#ef6a55";
    const canLoadImg = Boolean(resolved.fromId && resolved.fromId !== "special" && resolved.idx >= 0);
    const shortPref = ownerPref
      ? ownerPref.name.replace(/[都府県]$/, "")
      : ((item && item.fromName) ? item.fromName.replace(/[都府県]$/, "") : "名産");

    return `
      <div class="art-box art-item ${esc(cls)}" style="--pref-color:${esc(accent)};">
        <div class="art-fallback art-item-fallback" aria-hidden="true">
          <div class="item-stamp-frame">
            <span class="item-emoji">${esc(emoji)}</span>
          </div>
          <span class="item-tag-ribbon">${esc(shortPref)}名産</span>
        </div>
        ${canLoadImg ? `<img class="art-img" src="img/item/${esc(resolved.fromId)}-${resolved.idx}.webp" alt="${esc((item && item.name) || "名産品")}" loading="eager" ${IMG_HANDLERS}>` : ""}
      </div>
    `;
  }

  /**
   * 共通シーン背景（960×540）
   * sceneKey: 'train' | 'chapel' | 'shrine' | 'reception' | 'home' | 'night' | 'letter'
   * 未生成時は昭和観光ポスター×リソグラフ5色のフラットSVG風景を表示
   */
  function renderSceneArt(sceneKey, options = {}) {
    const cls = options.className || "";
    const svgs = {
      train: `
        <svg class="scene-poster-svg" viewBox="0 0 480 270" preserveAspectRatio="xMidYMid slice">
          <rect width="480" height="270" fill="#f6ecd9"/>
          <!-- 雲と太陽 -->
          <circle cx="388" cy="56" r="28" fill="#ef6a55"/>
          <rect x="44" y="34" width="96" height="18" rx="9" fill="#e3a83a" opacity="0.78"/>
          <rect x="190" y="50" width="76" height="14" rx="7" fill="#2f3e6b" opacity="0.14"/>
          <!-- 遠くの山々 -->
          <polygon points="0,158 84,96 174,158" fill="#6f9f72"/>
          <polygon points="122,158 214,88 308,158" fill="#2f3e6b" opacity="0.86"/>
          <polygon points="274,158 370,104 480,158" fill="#6f9f72"/>
          <!-- 田畑のベタ面 -->
          <rect x="0" y="158" width="480" height="112" fill="#e3a83a" opacity="0.34"/>
          <rect x="0" y="158" width="480" height="5" fill="#2f3e6b"/>
          <!-- 線路と枕木 -->
          <rect x="0" y="216" width="480" height="54" fill="#2f3e6b"/>
          <rect x="0" y="220" width="480" height="5" fill="#f6ecd9"/>
          <rect x="0" y="236" width="480" height="4" fill="#e3a83a"/>
          <!-- 昭和レトロ列車 -->
          <g class="svg-train-car">
            <rect x="78" y="138" width="324" height="74" rx="8" fill="#f6ecd9" stroke="#2f3e6b" stroke-width="4"/>
            <rect x="78" y="176" width="324" height="18" fill="#ef6a55"/>
            <rect x="78" y="194" width="324" height="18" fill="#2f3e6b"/>
            <rect x="98" y="150" width="44" height="22" rx="3" fill="#2f3e6b"/>
            <rect x="156" y="150" width="44" height="22" rx="3" fill="#2f3e6b"/>
            <rect x="214" y="150" width="44" height="22" rx="3" fill="#2f3e6b"/>
            <rect x="272" y="150" width="44" height="22" rx="3" fill="#2f3e6b"/>
            <rect x="330" y="150" width="52" height="22" rx="3" fill="#e3a83a"/>
            <circle cx="122" cy="214" r="9" fill="#e3a83a" stroke="#2f3e6b" stroke-width="3"/>
            <circle cx="152" cy="214" r="9" fill="#e3a83a" stroke="#2f3e6b" stroke-width="3"/>
            <circle cx="328" cy="214" r="9" fill="#e3a83a" stroke="#2f3e6b" stroke-width="3"/>
            <circle cx="358" cy="214" r="9" fill="#e3a83a" stroke="#2f3e6b" stroke-width="3"/>
          </g>
        </svg>
      `,
      chapel: `
        <svg class="scene-poster-svg" viewBox="0 0 480 270" preserveAspectRatio="xMidYMid slice">
          <rect width="480" height="270" fill="#f6ecd9"/>
          <!-- 教会アーチ -->
          <path d="M96 270 L96 105 A144 92 0 0 1 384 105 L384 270 Z" fill="#2f3e6b" opacity="0.1"/>
          <path d="M126 270 L126 112 A114 78 0 0 1 354 112 L354 270 Z" fill="#f6ecd9" stroke="#2f3e6b" stroke-width="4"/>
          <!-- ステンドグラス幾何学丸窓 -->
          <circle cx="240" cy="84" r="34" fill="#e3a83a" stroke="#2f3e6b" stroke-width="3.5"/>
          <circle cx="240" cy="84" r="20" fill="#ef6a55"/>
          <circle cx="240" cy="84" r="8" fill="#f6ecd9"/>
          <line x1="240" y1="50" x2="240" y2="118" stroke="#2f3e6b" stroke-width="2.5"/>
          <line x1="206" y1="84" x2="274" y2="84" stroke="#2f3e6b" stroke-width="2.5"/>
          <!-- バージンロード -->
          <polygon points="194,164 286,164 344,270 136,270" fill="#ef6a55"/>
          <polygon points="204,164 276,164 326,270 154,270" fill="#ef6a55" stroke="#f6ecd9" stroke-width="2"/>
          <!-- 若草の装花 -->
          <circle cx="152" cy="192" r="18" fill="#6f9f72"/>
          <circle cx="328" cy="192" r="18" fill="#6f9f72"/>
          <circle cx="146" cy="186" r="7" fill="#e3a83a"/>
          <circle cx="334" cy="186" r="7" fill="#e3a83a"/>
        </svg>
      `,
      shrine: `
        <svg class="scene-poster-svg" viewBox="0 0 480 270" preserveAspectRatio="xMidYMid slice">
          <rect width="480" height="270" fill="#f6ecd9"/>
          <!-- 太陽と松 -->
          <circle cx="240" cy="94" r="46" fill="#e3a83a" opacity="0.65"/>
          <polygon points="18,225 68,124 118,225" fill="#6f9f72"/>
          <polygon points="362,225 412,124 462,225" fill="#6f9f72"/>
          <!-- 鳥居（コーラル＋藍笠木） -->
          <rect x="92" y="54" width="296" height="14" rx="4" fill="#2f3e6b"/>
          <rect x="106" y="68" width="268" height="16" fill="#ef6a55"/>
          <rect x="128" y="102" width="224" height="13" fill="#ef6a55"/>
          <rect x="150" y="84" width="22" height="162" fill="#ef6a55" stroke="#2f3e6b" stroke-width="2.5"/>
          <rect x="308" y="84" width="22" height="162" fill="#ef6a55" stroke="#2f3e6b" stroke-width="2.5"/>
          <rect x="228" y="84" width="24" height="24" fill="#2f3e6b"/>
          <!-- 参道 -->
          <polygon points="168,244 312,244 358,270 122,270" fill="#2f3e6b" opacity="0.22"/>
          <rect x="0" y="242" width="480" height="6" fill="#2f3e6b"/>
        </svg>
      `,
      reception: `
        <svg class="scene-poster-svg" viewBox="0 0 480 270" preserveAspectRatio="xMidYMid slice">
          <rect width="480" height="270" fill="#f6ecd9"/>
          <!-- 紅白幕風の縦じま上飾り -->
          <rect x="0" y="0" width="60" height="54" fill="#ef6a55"/>
          <rect x="120" y="0" width="60" height="54" fill="#ef6a55"/>
          <rect x="240" y="0" width="60" height="54" fill="#ef6a55"/>
          <rect x="360" y="0" width="60" height="54" fill="#ef6a55"/>
          <rect x="0" y="52" width="480" height="5" fill="#2f3e6b"/>
          <!-- ガーランド三角旗 -->
          <polygon points="36,57 60,96 84,57" fill="#e3a83a"/>
          <polygon points="102,57 126,96 150,57" fill="#6f9f72"/>
          <polygon points="168,57 192,96 216,57" fill="#2f3e6b"/>
          <polygon points="264,57 288,96 312,57" fill="#2f3e6b"/>
          <polygon points="330,57 354,96 378,57" fill="#6f9f72"/>
          <polygon points="396,57 420,96 444,57" fill="#e3a83a"/>
          <!-- 祝宴テーブル -->
          <rect x="64" y="196" width="352" height="74" fill="#2f3e6b"/>
          <rect x="54" y="186" width="372" height="18" rx="4" fill="#e3a83a" stroke="#2f3e6b" stroke-width="3"/>
          <circle cx="240" cy="148" r="28" fill="#ef6a55" opacity="0.22"/>
        </svg>
      `,
      home: `
        <svg class="scene-poster-svg" viewBox="0 0 480 270" preserveAspectRatio="xMidYMid slice">
          <rect width="480" height="270" fill="#f6ecd9"/>
          <!-- 和洋レトロな居間の窓 -->
          <rect x="150" y="34" width="180" height="122" fill="#e3a83a" opacity="0.34" stroke="#2f3e6b" stroke-width="4"/>
          <line x1="240" y1="34" x2="240" y2="156" stroke="#2f3e6b" stroke-width="3.5"/>
          <line x1="150" y1="95" x2="330" y2="95" stroke="#2f3e6b" stroke-width="3.5"/>
          <circle cx="288" cy="64" r="18" fill="#ef6a55"/>
          <!-- 観葉植物 -->
          <rect x="52" y="176" width="44" height="36" fill="#ef6a55" stroke="#2f3e6b" stroke-width="3"/>
          <circle cx="64" cy="158" r="18" fill="#6f9f72"/>
          <circle cx="88" cy="162" r="16" fill="#6f9f72"/>
          <!-- ちゃぶ台 -->
          <rect x="148" y="206" width="184" height="18" rx="4" fill="#2f3e6b"/>
          <rect x="172" y="224" width="14" height="40" fill="#2f3e6b"/>
          <rect x="294" y="224" width="14" height="40" fill="#2f3e6b"/>
          <rect x="218" y="188" width="22" height="18" rx="3" fill="#6f9f72" stroke="#2f3e6b" stroke-width="2"/>
          <rect x="246" y="190" width="18" height="16" rx="3" fill="#ef6a55" stroke="#2f3e6b" stroke-width="2"/>
          <rect x="0" y="246" width="480" height="24" fill="#e3a83a" opacity="0.4"/>
        </svg>
      `,
      night: `
        <svg class="scene-poster-svg" viewBox="0 0 480 270" preserveAspectRatio="xMidYMid slice">
          <rect width="480" height="270" fill="#2f3e6b"/>
          <!-- 三日月と幾何学星 -->
          <circle cx="366" cy="68" r="28" fill="#e3a83a"/>
          <circle cx="378" cy="60" r="24" fill="#2f3e6b"/>
          <circle cx="92" cy="54" r="4" fill="#f6ecd9"/>
          <circle cx="164" cy="84" r="3" fill="#e3a83a"/>
          <circle cx="252" cy="48" r="4" fill="#f6ecd9"/>
          <circle cx="424" cy="112" r="3" fill="#ef6a55"/>
          <!-- 夜の街並みシルエット -->
          <rect x="0" y="186" width="480" height="84" fill="#1e2948"/>
          <rect x="34" y="152" width="54" height="60" fill="#1e2948"/>
          <rect x="110" y="166" width="70" height="46" fill="#1e2948"/>
          <rect x="312" y="148" width="64" height="64" fill="#1e2948"/>
          <rect x="46" y="166" width="10" height="10" fill="#e3a83a"/>
          <rect x="330" y="164" width="12" height="12" fill="#e3a83a"/>
        </svg>
      `,
      letter: `
        <svg class="scene-poster-svg" viewBox="0 0 380 280" preserveAspectRatio="xMidYMid meet">
          <!-- 版ずれ影と背景の若草アクセント -->
          <g transform="rotate(-2.2 190 144)">
            <rect x="44" y="38" width="302" height="214" rx="5" fill="#6f9f72" opacity="0.48"/>
            <rect x="38" y="34" width="302" height="214" rx="5" fill="#2f3e6b"/>
            <!-- レトロ招待状カード本体（封筒仕立て） -->
            <rect x="30" y="26" width="302" height="214" rx="5" fill="#f6ecd9" stroke="#2f3e6b" stroke-width="3.2"/>
            <!-- 内側の装飾罫線 -->
            <rect x="40" y="36" width="282" height="194" rx="2" fill="none" stroke="#ef6a55" stroke-width="1.8" stroke-dasharray="6 4"/>
            <!-- 封筒フラップの折れ面（うっすらからし＋藍の折り線） -->
            <polygon points="32,28 181,134 330,28" fill="#e3a83a" opacity="0.22"/>
            <polyline points="32,28 181,134 330,28" fill="none" stroke="#2f3e6b" stroke-width="2.4" stroke-linejoin="round"/>
            <line x1="32" y1="238" x2="128" y2="146" stroke="#2f3e6b" stroke-width="1.8" opacity="0.45"/>
            <line x1="330" y1="238" x2="234" y2="146" stroke="#2f3e6b" stroke-width="1.8" opacity="0.45"/>

            <!-- 四隅の若草リーフ飾り -->
            <circle cx="52" cy="48" r="5.5" fill="#6f9f72"/>
            <circle cx="52" cy="218" r="5.5" fill="#6f9f72"/>
            <circle cx="310" cy="218" r="5.5" fill="#6f9f72"/>

            <!-- 宛名風のレトロ罫線（左下） -->
            <line x1="56" y1="184" x2="136" y2="184" stroke="#2f3e6b" stroke-width="2.4" stroke-linecap="round"/>
            <line x1="56" y1="198" x2="122" y2="198" stroke="#2f3e6b" stroke-width="2" stroke-linecap="round" opacity="0.7"/>
            <line x1="56" y1="212" x2="104" y2="212" stroke="#ef6a55" stroke-width="2" stroke-linecap="round" opacity="0.8"/>

            <!-- 右上のレトロ切手（目打ち風＋富士山・太陽・松のミニ図案） -->
            <g transform="translate(254, 44)">
              <!-- 切手の版ずれ影 -->
              <rect x="2.5" y="2.5" width="54" height="64" rx="2" fill="#e3a83a" opacity="0.55"/>
              <!-- 目打ち台紙 -->
              <rect x="0" y="0" width="54" height="64" fill="#f6ecd9" stroke="#2f3e6b" stroke-width="2.2" stroke-dasharray="4 2.5"/>
              <!-- 切手の印刷面 -->
              <rect x="6" y="6" width="42" height="52" fill="#e3a83a" opacity="0.35" stroke="#2f3e6b" stroke-width="1.6"/>
              <!-- 太陽（コーラル） -->
              <circle cx="34" cy="20" r="8" fill="#ef6a55"/>
              <!-- 富士山（藍＋雪冠） -->
              <polygon points="8,48 27,24 46,48" fill="#2f3e6b"/>
              <polygon points="21,32 27,24 33,32 29,30 27,33 25,30" fill="#f6ecd9"/>
              <!-- 手前の松（若草） -->
              <polygon points="8,56 17,41 26,56" fill="#6f9f72"/>
              <rect x="6" y="52" width="42" height="6" fill="#ef6a55"/>
            </g>

            <!-- 消印（二重丸スタンプ＋波線・切手の左下にかける） -->
            <g opacity="0.86">
              <!-- 波線の消印ライン -->
              <path d="M168 84 Q182 78 196 84 T224 84" fill="none" stroke="#2f3e6b" stroke-width="2" stroke-linecap="round"/>
              <path d="M164 94 Q178 88 192 94 T220 94" fill="none" stroke="#2f3e6b" stroke-width="2" stroke-linecap="round"/>
              <path d="M168 104 Q182 98 196 104 T224 104" fill="none" stroke="#2f3e6b" stroke-width="2" stroke-linecap="round"/>
              <!-- 丸い消印スタンプ -->
              <circle cx="246" cy="96" r="24" fill="none" stroke="#2f3e6b" stroke-width="2.4"/>
              <circle cx="246" cy="96" r="17" fill="none" stroke="#2f3e6b" stroke-width="1.4" stroke-dasharray="3 2"/>
              <line x1="224" y1="90" x2="268" y2="90" stroke="#2f3e6b" stroke-width="1.6"/>
              <line x1="224" y1="102" x2="268" y2="102" stroke="#2f3e6b" stroke-width="1.6"/>
              <!-- 中央の小さな星・ハート印 -->
              <circle cx="246" cy="96" r="3.4" fill="#ef6a55"/>
              <circle cx="236" cy="96" r="1.8" fill="#2f3e6b"/>
              <circle cx="256" cy="96" r="1.8" fill="#2f3e6b"/>
            </g>

            <!-- 十字に結んだレトロなひも（版ずれ＋リボン結び＋封蝋） -->
            <g>
              <!-- 版ずれライン -->
              <rect x="176" y="26" width="12" height="214" fill="#e3a83a" opacity="0.55"/>
              <rect x="30" y="136" width="302" height="12" fill="#e3a83a" opacity="0.55"/>
              <!-- メインのひも（コーラル＋藍の縁線） -->
              <rect x="174" y="26" width="10" height="214" fill="#ef6a55"/>
              <line x1="174" y1="26" x2="174" y2="240" stroke="#2f3e6b" stroke-width="1.8"/>
              <line x1="184" y1="26" x2="184" y2="240" stroke="#2f3e6b" stroke-width="1.8"/>
              <rect x="30" y="134" width="302" height="10" fill="#ef6a55"/>
              <line x1="30" y1="134" x2="332" y2="134" stroke="#2f3e6b" stroke-width="1.8"/>
              <line x1="30" y1="144" x2="332" y2="144" stroke="#2f3e6b" stroke-width="1.8"/>

              <!-- 結び目のリボン垂れ（左右） -->
              <path d="M176 146 L146 196 L160 198 L179 154 Z" fill="#ef6a55" stroke="#2f3e6b" stroke-width="2.2" stroke-linejoin="round"/>
              <path d="M182 146 L216 194 L201 198 L179 154 Z" fill="#e3a83a" stroke="#2f3e6b" stroke-width="2.2" stroke-linejoin="round"/>

              <!-- リボン結びの輪っか（左右非対称の素朴な形） -->
              <path d="M178 139 C156 112 126 118 132 138 C136 150 160 148 178 140 Z" fill="#e3a83a" stroke="#2f3e6b" stroke-width="2.4" stroke-linejoin="round"/>
              <path d="M180 139 C202 110 234 118 226 138 C220 151 198 148 180 140 Z" fill="#e3a83a" stroke="#2f3e6b" stroke-width="2.4" stroke-linejoin="round"/>
              <path d="M172 138 C156 124 142 128 146 137" fill="none" stroke="#2f3e6b" stroke-width="1.8" stroke-linecap="round"/>
              <path d="M186 138 C202 124 216 128 212 137" fill="none" stroke="#2f3e6b" stroke-width="1.8" stroke-linecap="round"/>

              <!-- 結び目中央の封蝋スタンプ（版ずれ＋コーラル） -->
              <circle cx="182" cy="142" r="20" fill="#2f3e6b" opacity="0.28"/>
              <circle cx="179" cy="139" r="20" fill="#ef6a55" stroke="#2f3e6b" stroke-width="2.8"/>
              <circle cx="179" cy="139" r="13.5" fill="none" stroke="#f6ecd9" stroke-width="1.8" stroke-dasharray="3 2"/>
              <path d="M179 147 C179 147 170 141.5 170 136.5 C170 133.5 172.5 131.5 175 131.5 C176.8 131.5 178.2 132.5 179 134 C179.8 132.5 181.2 131.5 183 131.5 C185.5 131.5 188 133.5 188 136.5 C188 141.5 179 147 179 147 Z" fill="#f6ecd9"/>
            </g>
          </g>
        </svg>
      `
    };

    const svgHtml = svgs[sceneKey] || svgs.letter;

    return `
      <div class="art-box art-scene scene-${esc(sceneKey)} ${esc(cls)}">
        <div class="art-fallback art-scene-fallback" aria-hidden="true">
          ${svgHtml}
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
    resolveItemMeta,
    hexToRgba
  };
})();
