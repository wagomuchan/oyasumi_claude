// 都道府県アバターSVG生成モジュール（昭和観光ポスター×リソグラフ5色調）
// 基本5色：紙 #f6ecd9 / コーラル #ef6a55 / 藍 #2f3e6b / からし #e3a83a / 若草 #6f9f72
// グラデーション・ぼかしなし。版ずれ風のベタ色面で表現する。
(function () {
  "use strict";

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function moodFromAffection(affection) {
    if (affection >= 70) return "love";
    if (affection >= 30) return "happy";
    if (affection < 0) return "pout";
    return "normal";
  }

  // 都道府県アバターSVG（画像がない場合のフォールバック）
  function renderPrefAvatar(pref, options = {}) {
    const size = options.size || 96;
    const mood = options.mood || moodFromAffection(options.affection != null ? options.affection : 10);
    const silhouette = Boolean(options.silhouette);
    const accent = silhouette ? "#c4baaa" : (pref && pref.color ? pref.color : "#ef6a55");
    const motif = silhouette ? "？" : (pref && pref.motif ? pref.motif : "🗾");

    // 5色パレットから県ごとの安定したサブ色を選ぶ
    const palette = ["#2f3e6b", "#6f9f72", "#e3a83a", "#ef6a55"];
    let hash = 0;
    const idStr = (pref && pref.id) || "jp";
    for (let i = 0; i < idStr.length; i++) hash = (hash * 31 + idStr.charCodeAt(i)) | 0;
    const outfitColor = silhouette ? "#b9af9f" : palette[Math.abs(hash) % palette.length];
    const collarColor = silhouette ? "#cfc6b7" : palette[(Math.abs(hash) + 2) % palette.length];

    let eyesSvg = "";
    let mouthSvg = "";
    let cheeksSvg = silhouette ? "" : `
      <circle cx="38" cy="74" r="6.5" fill="#ef6a55" opacity="0.82"/>
      <circle cx="82" cy="74" r="6.5" fill="#ef6a55" opacity="0.82"/>
    `;
    let extraSvg = "";

    if (silhouette) {
      eyesSvg = `
        <circle cx="47" cy="66" r="3.6" fill="#7c756b"/>
        <circle cx="73" cy="66" r="3.6" fill="#7c756b"/>
      `;
      mouthSvg = `<line x1="55" y1="78" x2="65" y2="78" stroke="#7c756b" stroke-width="3" stroke-linecap="round"/>`;
    } else if (mood === "love") {
      eyesSvg = `
        <path d="M47 71 C47 71 40 66 40 61.5 C40 59 42 57.5 44 57.5 C45.4 57.5 46.4 58.3 47 59.5 C47.6 58.3 48.6 57.5 50 57.5 C52 57.5 54 59 54 61.5 C54 66 47 71 47 71 Z" fill="#ef6a55"/>
        <path d="M73 71 C73 71 66 66 66 61.5 C66 59 68 57.5 70 57.5 C71.4 57.5 72.4 58.3 73 59.5 C73.6 58.3 74.6 57.5 76 57.5 C78 57.5 80 59 80 61.5 C80 66 73 71 73 71 Z" fill="#ef6a55"/>
      `;
      mouthSvg = `<path d="M53 77 Q60 85 67 77" stroke="#2f3e6b" stroke-width="3.2" stroke-linecap="round" fill="#ef6a55"/>`;
      cheeksSvg = `
        <circle cx="37" cy="74" r="7.5" fill="#ef6a55"/>
        <circle cx="83" cy="74" r="7.5" fill="#ef6a55"/>
      `;
    } else if (mood === "happy") {
      eyesSvg = `
        <path d="M41 66 Q47 59 53 66" stroke="#2f3e6b" stroke-width="3.4" stroke-linecap="round" fill="none"/>
        <path d="M67 66 Q73 59 79 66" stroke="#2f3e6b" stroke-width="3.4" stroke-linecap="round" fill="none"/>
      `;
      mouthSvg = `<path d="M53 76 Q60 83 67 76" stroke="#2f3e6b" stroke-width="3.2" stroke-linecap="round" fill="none"/>`;
    } else if (mood === "pout") {
      eyesSvg = `
        <line x1="41" y1="59" x2="52" y2="62.5" stroke="#2f3e6b" stroke-width="3.2" stroke-linecap="round"/>
        <line x1="79" y1="59" x2="68" y2="62.5" stroke="#2f3e6b" stroke-width="3.2" stroke-linecap="round"/>
        <circle cx="47" cy="67.5" r="3.6" fill="#2f3e6b"/>
        <circle cx="73" cy="67.5" r="3.6" fill="#2f3e6b"/>
      `;
      mouthSvg = `<path d="M54 81 Q60 76 66 81" stroke="#2f3e6b" stroke-width="3.2" stroke-linecap="round" fill="none"/>`;
      extraSvg = `
        <path d="M90 47 L96 53 M96 47 L90 53" stroke="#ef6a55" stroke-width="3.2" stroke-linecap="round"/>
      `;
    } else {
      // 基準絵に合わせた点目＋短い線の口＋小さな鼻
      eyesSvg = `
        <circle cx="47" cy="65.5" r="3.8" fill="#2f3e6b"/>
        <circle cx="73" cy="65.5" r="3.8" fill="#2f3e6b"/>
        <polygon points="60,67 57.8,72.2 62.2,72.2" fill="#ef6a55"/>
      `;
      mouthSvg = `<line x1="54.5" y1="78" x2="65.5" y2="78" stroke="#2f3e6b" stroke-width="3.2" stroke-linecap="round"/>`;
    }

    return `
      <svg class="pref-avatar mood-${esc(mood)}" viewBox="0 0 120 124" width="${size}" height="${size}" aria-hidden="true" focusable="false">
        <!-- 版ずれ風の背景円（コーラル／からしを2pxずらす） -->
        <circle cx="62" cy="68" r="48" fill="${silhouette ? "#d4cbbd" : "#e3a83a"}" opacity="0.55"/>
        <!-- 紙ベースの外枠 -->
        <circle cx="60" cy="66" r="48" fill="#f6ecd9" stroke="#2f3e6b" stroke-width="3"/>
        <!-- 県イメージカラーの細いアクセント帯（上部リング内） -->
        <path d="M22 94 A48 48 0 0 0 98 94 Z" fill="${esc(outfitColor)}"/>
        <polygon points="48,92 60,104 72,92" fill="${esc(collarColor)}"/>
        <rect x="20" y="92" width="80" height="4" fill="${esc(accent)}" opacity="0.85"/>
        <!-- 髪シルエット（藍ベタ） -->
        <path d="M27 72 C27 46 42 36 60 36 C78 36 93 46 93 72 L95 85 L25 85 Z" fill="${silhouette ? "#9d9488" : "#2f3e6b"}"/>
        <!-- 顔（生成りの紙色） -->
        <ellipse cx="60" cy="69" rx="28" ry="25" fill="#f6ecd9" stroke="${silhouette ? "#8a8277" : "#ef6a55"}" stroke-width="1.6"/>
        <!-- 前髪カット -->
        <path d="M32 61 Q49 56 61 48 Q73 57 88 61 L88 46 Q60 34 32 46 Z" fill="${silhouette ? "#9d9488" : "#2f3e6b"}"/>
        ${cheeksSvg}
        ${eyesSvg}
        ${mouthSvg}
        ${extraSvg}
        <!-- 頭に載せるご当地モチーフ（切手風丸バッジ・版ずれ） -->
        <circle cx="62" cy="24" r="17" fill="#ef6a55" opacity="0.45"/>
        <circle cx="60" cy="22" r="17" fill="#f6ecd9" stroke="#2f3e6b" stroke-width="2.8"/>
        <circle cx="60" cy="22" r="13.5" fill="none" stroke="${esc(accent)}" stroke-width="1.6" stroke-dasharray="3 2"/>
        <text x="60" y="23" font-size="19" text-anchor="middle" dominant-baseline="central">${esc(motif)}</text>
      </svg>
    `;
  }

  // プレイヤー自身のリソグラフ調アバターSVG（img/chara/*.webp と並んでも違和感のない絵柄）
  // 点の目・コーラルのほっぺ＆輪郭・藍の髪・からしの服・版ずれ・紙色背景（#f3e7cb）
  function renderPlayerAvatar(name, sizeOrOpts = 76) {
    const opts = typeof sizeOrOpts === "object" && sizeOrOpts !== null
      ? sizeOrOpts
      : { size: Number(sizeOrOpts) || 76 };
    const cls = opts.className || "";
    const inlineSize = !cls && opts.size ? `style="width:${opts.size}px;height:${opts.size}px;border-radius:50%;border:2.5px solid var(--indigo);"` : "";
    const altLabel = `${(name || "あなた").trim() || "あなた"}のアバター`;

    return `
      <div class="art-box art-chara art-player ${esc(cls)}" ${inlineSize} role="img" aria-label="${esc(altLabel)}">
        <svg class="art-player-svg" viewBox="0 0 120 120" aria-hidden="true" focusable="false">
          <!-- キャラ絵と同じ紙色背景 -->
          <rect width="120" height="120" fill="#f3e7cb"/>
          <g transform="translate(60, 118) scale(0.9) translate(-60, -118)">

          <!-- 版ずれ層（1〜2pxずらした別色プレート） -->
          <g transform="translate(2, 1.6)" opacity="0.24">
            <path d="M27 65 C25 36 39 20 60 20 C82 20 95 35 93 65 C94 74 91 81 86 83 L34 83 C29 81 26 74 27 65 Z" fill="#6f9f72"/>
            <path d="M18 116 C22 93 36 88 50 88 L70 88 C84 88 98 93 102 116 Z" fill="#ef6a55"/>
          </g>

          <!-- 藍の後ろ髪（わずかに左右非対称な素朴シルエット） -->
          <path d="M26 65 C24 35 38 19 60 19 C83 19 96 34 94 64 C95 73 92 80 87 82 L33 82 C28 80 25 73 26 65 Z" fill="#2f3e6b"/>

          <!-- からしの服（肩まで・水平カット） -->
          <path d="M18 116 C22 93 36 88 50 88 L70 88 C84 88 98 93 102 116 Z" fill="#e3a83a"/>
          <!-- 服の版ずれ影（左袖側） -->
          <path d="M20 116 C24 96 36 90 48 89 L42 116 Z" fill="#ef6a55" opacity="0.16"/>
          <!-- 袖のシンプルな区切り線 -->
          <line x1="33" y1="103" x2="31" y2="116" stroke="#c96b45" stroke-width="2.2" stroke-linecap="round"/>
          <line x1="87" y1="103" x2="89" y2="116" stroke="#c96b45" stroke-width="2.2" stroke-linecap="round"/>

          <!-- 若草の襟＆コーラルの前立て（版ずれつき） -->
          <g transform="translate(1.5, 1.2)" opacity="0.22">
            <polygon points="45,87 60,101 51,105 39,93" fill="#2f3e6b"/>
            <polygon points="75,87 60,101 69,105 81,93" fill="#2f3e6b"/>
          </g>
          <polygon points="45,87 60,100 50,104 39,92" fill="#6f9f72" stroke="#2f3e6b" stroke-width="1.4" stroke-linejoin="round"/>
          <polygon points="75,87 60,100 70,104 81,92" fill="#6f9f72" stroke="#2f3e6b" stroke-width="1.4" stroke-linejoin="round"/>
          <rect x="56.5" y="97" width="7" height="19" rx="1.5" fill="#ef6a55"/>
          <circle cx="60" cy="105" r="1.5" fill="#2f3e6b"/>
          <circle cx="60" cy="112" r="1.5" fill="#2f3e6b"/>

          <!-- 顔・耳・首（紙色＋コーラルの輪郭線） -->
          <circle cx="31.5" cy="62" r="6.8" fill="#f6ecd9" stroke="#ef6a55" stroke-width="2.6"/>
          <circle cx="88.5" cy="62" r="6.8" fill="#f6ecd9" stroke="#ef6a55" stroke-width="2.6"/>
          <path d="M51 81 L51 90 C54 94 66 94 69 90 L69 81 Z" fill="#f6ecd9" stroke="#ef6a55" stroke-width="2.6" stroke-linejoin="round"/>
          <path d="M33 45 L33 61 C33 78 44 86 60 86 C76 86 87 78 87 61 L87 45 Z" fill="#f6ecd9" stroke="#ef6a55" stroke-width="2.6" stroke-linejoin="round"/>
          <!-- 輪郭と首のつなぎ目を紙色で整える -->
          <rect x="52.4" y="80" width="15.2" height="7" fill="#f6ecd9"/>

          <!-- 藍の前髪（左右非対称の素朴な切り抜き感） -->
          <path d="M30 49 C31 28 44 21 60 21 C76 21 89 28 90 49 L85 52 L82 43 L74 47 L67 41 L55 48 L48 42 L39 48 L35 53 Z" fill="#2f3e6b"/>
          <!-- 頭のてっぺんの小さな寝ぐせ（素朴さ） -->
          <path d="M57 21 Q61 13 66 19" fill="none" stroke="#2f3e6b" stroke-width="3" stroke-linecap="round"/>

          <!-- コーラルのほっぺ（かすかな版ずれ） -->
          <circle cx="42" cy="69" r="6.6" fill="#e3a83a" opacity="0.26"/>
          <circle cx="81" cy="69" r="6.6" fill="#e3a83a" opacity="0.26"/>
          <circle cx="40.5" cy="68" r="6.8" fill="#ef6a55"/>
          <circle cx="79.5" cy="68" r="6.8" fill="#ef6a55"/>

          <!-- 点の目・コーラルの小さな鼻・短い線の口 -->
          <circle cx="48.5" cy="58" r="3.4" fill="#2f3e6b"/>
          <circle cx="71.5" cy="58" r="3.4" fill="#2f3e6b"/>
          <polygon points="58.7,60.5 61.3,60.5 62.6,66.2 57.4,66.2" fill="#ef6a55"/>
          <path d="M53 73.5 Q60 78.2 67 73.5" fill="none" stroke="#2f3e6b" stroke-width="2.8" stroke-linecap="round"/>

          <!-- リソグラフ風の微細な紙抜けドット（インクのかすれ感） -->
          <circle cx="42" cy="31" r="1.0" fill="#f3e7cb" opacity="0.75"/>
          <circle cx="73" cy="28" r="0.9" fill="#f3e7cb" opacity="0.7"/>
          <circle cx="84" cy="40" r="0.8" fill="#f3e7cb" opacity="0.7"/>
          <circle cx="34" cy="39" r="0.8" fill="#f3e7cb" opacity="0.65"/>
          <circle cx="29" cy="107" r="1.0" fill="#f3e7cb" opacity="0.6"/>
          <circle cx="84" cy="102" r="0.9" fill="#f3e7cb" opacity="0.6"/>
          <circle cx="76" cy="111" r="0.8" fill="#f3e7cb" opacity="0.55"/>
          </g>
        </svg>
      </div>
    `;
  }

  window.Avatar = {
    renderPrefAvatar,
    renderPlayerAvatar,
    moodFromAffection
  };
})();
