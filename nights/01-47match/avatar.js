// 都道府県アバターSVG生成モジュール
// 丸いアイコンにイメージカラーの背景＋ゆるい顔（目・口・ほっぺ）＋モチーフ絵文字を頭に載せる。
// 表情は好感度や状態に応じて normal（普通）／happy（にこ）／love（ハート目）／pout（むっ）の4種類。
(function () {
  let gradSeq = 0;

  // HTMLエスケープ
  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // 好感度から標準の表情を返す
  function moodFromAffection(affection) {
    if (affection >= 70) return "love";
    if (affection >= 30) return "happy";
    if (affection < 0) return "pout";
    return "normal";
  }

  // 都道府県アバターSVG文字列を返す
  function renderPrefAvatar(pref, options = {}) {
    const size = options.size || 96;
    const mood = options.mood || moodFromAffection(options.affection != null ? options.affection : 10);
    const silhouette = Boolean(options.silhouette);
    const bg = silhouette ? "#d8d0c8" : (pref && pref.color ? pref.color : "#ff8b7b");
    const motif = silhouette ? "？" : (pref && pref.motif ? pref.motif : "🗾");

    // 表情パーツを組み立てる
    let eyesSvg = "";
    let mouthSvg = "";
    let cheeksSvg = `
      <ellipse cx="32" cy="70" rx="6.5" ry="3.8" fill="#ff6f61" opacity="0.34"/>
      <ellipse cx="88" cy="70" rx="6.5" ry="3.8" fill="#ff6f61" opacity="0.34"/>
    `;
    let extraSvg = "";

    if (silhouette) {
      eyesSvg = `
        <circle cx="44" cy="61" r="4" fill="#9a9088"/>
        <circle cx="76" cy="61" r="4" fill="#9a9088"/>
      `;
      mouthSvg = `<path d="M54 75 Q60 77 66 75" stroke="#9a9088" stroke-width="3.2" stroke-linecap="round" fill="none"/>`;
      cheeksSvg = "";
    } else if (mood === "love") {
      // ハート目
      eyesSvg = `
        <path d="M44 65 C44 65 36 59 36 54.5 C36 51.8 38.2 50 40.5 50 C42.1 50 43.4 51 44 52.3 C44.6 51 45.9 50 47.5 50 C49.8 50 52 51.8 52 54.5 C52 59 44 65 44 65 Z" fill="#ff4d5a"/>
        <path d="M76 65 C76 65 68 59 68 54.5 C68 51.8 70.2 50 72.5 50 C74.1 50 75.4 51 76 52.3 C76.6 51 77.9 50 79.5 50 C81.8 50 84 51.8 84 54.5 C84 59 76 65 76 65 Z" fill="#ff4d5a"/>
      `;
      mouthSvg = `<path d="M51 73 Q60 84 69 73" stroke="#2d2a32" stroke-width="3.4" stroke-linecap="round" fill="#ff8f84"/>`;
      cheeksSvg = `
        <ellipse cx="30" cy="70" rx="8" ry="4.6" fill="#ff5e6c" opacity="0.48"/>
        <ellipse cx="90" cy="70" rx="8" ry="4.6" fill="#ff5e6c" opacity="0.48"/>
      `;
      extraSvg = `
        <text x="95" y="47" font-size="14" text-anchor="middle">✨</text>
      `;
    } else if (mood === "happy") {
      // にこにこ
      eyesSvg = `
        <path d="M37 61 Q44 53 51 61" stroke="#2d2a32" stroke-width="3.6" stroke-linecap="round" fill="none"/>
        <path d="M69 61 Q76 53 83 61" stroke="#2d2a32" stroke-width="3.6" stroke-linecap="round" fill="none"/>
      `;
      mouthSvg = `<path d="M51 72 Q60 82 69 72" stroke="#2d2a32" stroke-width="3.4" stroke-linecap="round" fill="none"/>`;
      cheeksSvg = `
        <ellipse cx="31" cy="70" rx="7.5" ry="4.2" fill="#ff6f61" opacity="0.44"/>
        <ellipse cx="89" cy="70" rx="7.5" ry="4.2" fill="#ff6f61" opacity="0.44"/>
      `;
    } else if (mood === "pout") {
      // むっ（怒り・やきもち・地雷）
      eyesSvg = `
        <path d="M37 54 L50 58" stroke="#2d2a32" stroke-width="3.4" stroke-linecap="round"/>
        <path d="M83 54 L70 58" stroke="#2d2a32" stroke-width="3.4" stroke-linecap="round"/>
        <circle cx="44" cy="63" r="4" fill="#2d2a32"/>
        <circle cx="76" cy="63" r="4" fill="#2d2a32"/>
      `;
      mouthSvg = `<path d="M52 79 Q60 72 68 79" stroke="#2d2a32" stroke-width="3.4" stroke-linecap="round" fill="none"/>`;
      cheeksSvg = `
        <ellipse cx="32" cy="71" rx="7" ry="4" fill="#e84855" opacity="0.45"/>
        <ellipse cx="88" cy="71" rx="7" ry="4" fill="#e84855" opacity="0.45"/>
      `;
      extraSvg = `
        <path d="M90 38 L95 43 M95 38 L90 43" stroke="#ff4d5a" stroke-width="3" stroke-linecap="round"/>
      `;
    } else {
      // 普通（ゆるくて可愛い丸目）
      eyesSvg = `
        <circle cx="44" cy="60" r="4.6" fill="#2d2a32"/>
        <circle cx="42.4" cy="58.4" r="1.5" fill="#ffffff"/>
        <circle cx="76" cy="60" r="4.6" fill="#2d2a32"/>
        <circle cx="74.4" cy="58.4" r="1.5" fill="#ffffff"/>
      `;
      mouthSvg = `<path d="M53 74 Q60 79 67 74" stroke="#2d2a32" stroke-width="3.2" stroke-linecap="round" fill="none"/>`;
    }

    const gradId = `avGloss_${++gradSeq}`;
    return `
      <svg class="pref-avatar mood-${esc(mood)}" viewBox="0 0 120 124" width="${size}" height="${size}" aria-hidden="true" focusable="false">
        <defs>
          <radialGradient id="${gradId}" cx="32%" cy="24%" r="72%">
            <stop offset="0%" stop-color="#ffffff" stop-opacity="0.42"/>
            <stop offset="55%" stop-color="#ffffff" stop-opacity="0.06"/>
            <stop offset="100%" stop-color="#2d2a32" stop-opacity="0.10"/>
          </radialGradient>
        </defs>
        <!-- 外枠リング -->
        <circle cx="60" cy="66" r="51" fill="#ffffff" stroke="rgba(45,42,50,0.08)" stroke-width="2"/>
        <!-- イメージカラー背景 -->
        <circle cx="60" cy="66" r="46" fill="${esc(bg)}"/>
        <circle cx="60" cy="66" r="46" fill="url(#${gradId})"/>
        <!-- ゆるい白フェイスクリーム -->
        <ellipse cx="60" cy="68" rx="35" ry="31" fill="#fffaf3" opacity="${silhouette ? "0.65" : "0.92"}"/>
        ${cheeksSvg}
        ${eyesSvg}
        ${mouthSvg}
        ${extraSvg}
        <!-- 頭に載せるご当地モチーフバッジ -->
        <circle cx="60" cy="22" r="17" fill="#fff8ef" stroke="${esc(bg)}" stroke-width="3"/>
        <text x="60" y="23" font-size="21" text-anchor="middle" dominant-baseline="central">${esc(motif)}</text>
      </svg>
    `;
  }

  // プレイヤー自身のシンプルな丸アイコンSVG
  function renderPlayerAvatar(name, size = 76) {
    const initial = (name || "あ").trim().slice(0, 1) || "あ";
    return `
      <svg class="pref-avatar player-avatar" viewBox="0 0 120 124" width="${size}" height="${size}" aria-hidden="true" focusable="false">
        <circle cx="60" cy="66" r="51" fill="#ffffff" stroke="rgba(255,111,97,0.28)" stroke-width="2.5"/>
        <circle cx="60" cy="66" r="46" fill="#ff6f61"/>
        <ellipse cx="60" cy="68" rx="35" ry="31" fill="#fff8ef" opacity="0.94"/>
        <ellipse cx="32" cy="70" rx="6.5" ry="3.8" fill="#ff6f61" opacity="0.34"/>
        <ellipse cx="88" cy="70" rx="6.5" ry="3.8" fill="#ff6f61" opacity="0.34"/>
        <path d="M38 60 Q44 53 50 60" stroke="#2d2a32" stroke-width="3.4" stroke-linecap="round" fill="none"/>
        <path d="M70 60 Q76 53 82 60" stroke="#2d2a32" stroke-width="3.4" stroke-linecap="round" fill="none"/>
        <path d="M52 73 Q60 81 68 73" stroke="#2d2a32" stroke-width="3.2" stroke-linecap="round" fill="none"/>
        <circle cx="60" cy="22" r="16" fill="#fff8ef" stroke="#ff6f61" stroke-width="3"/>
        <text x="60" y="22.5" font-size="16" font-weight="700" fill="#ff6f61" text-anchor="middle" dominant-baseline="central">${esc(initial)}</text>
      </svg>
    `;
  }

  window.Avatar = {
    renderPrefAvatar,
    renderPlayerAvatar,
    moodFromAffection
  };
})();
