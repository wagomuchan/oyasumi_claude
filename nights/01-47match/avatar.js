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

  // プレイヤー自身のシンプルなリソグラフ丸アイコンSVG
  function renderPlayerAvatar(name, size = 76) {
    const initial = (name || "旅").trim().slice(0, 1) || "旅";
    return `
      <svg class="pref-avatar player-avatar" viewBox="0 0 120 124" width="${size}" height="${size}" aria-hidden="true" focusable="false">
        <circle cx="62" cy="68" r="48" fill="#6f9f72" opacity="0.5"/>
        <circle cx="60" cy="66" r="48" fill="#f6ecd9" stroke="#2f3e6b" stroke-width="3"/>
        <path d="M22 94 A48 48 0 0 0 98 94 Z" fill="#ef6a55"/>
        <polygon points="48,92 60,104 72,92" fill="#e3a83a"/>
        <path d="M29 70 C29 45 43 37 60 37 C77 37 91 45 91 70 L92 84 L28 84 Z" fill="#2f3e6b"/>
        <ellipse cx="60" cy="69" rx="28" ry="25" fill="#f6ecd9" stroke="#2f3e6b" stroke-width="1.6"/>
        <path d="M33 59 Q50 54 63 48 Q75 56 87 59 L87 46 Q60 35 33 46 Z" fill="#2f3e6b"/>
        <circle cx="38" cy="74" r="6.2" fill="#ef6a55" opacity="0.82"/>
        <circle cx="82" cy="74" r="6.2" fill="#ef6a55" opacity="0.82"/>
        <path d="M41 65 Q47 59 53 65" stroke="#2f3e6b" stroke-width="3.2" stroke-linecap="round" fill="none"/>
        <path d="M67 65 Q73 59 79 65" stroke="#2f3e6b" stroke-width="3.2" stroke-linecap="round" fill="none"/>
        <path d="M53 76 Q60 82 67 76" stroke="#2f3e6b" stroke-width="3" stroke-linecap="round" fill="none"/>
        <circle cx="62" cy="24" r="16.5" fill="#e3a83a" opacity="0.55"/>
        <circle cx="60" cy="22" r="16.5" fill="#ef6a55" stroke="#2f3e6b" stroke-width="2.6"/>
        <text x="60" y="23" font-size="16" font-weight="900" fill="#f6ecd9" text-anchor="middle" dominant-baseline="central">${esc(initial)}</text>
      </svg>
    `;
  }

  window.Avatar = {
    renderPrefAvatar,
    renderPlayerAvatar,
    moodFromAffection
  };
})();
