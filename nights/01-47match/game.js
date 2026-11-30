// ==========================================================
// 第1夜「47マッチ」ゲーム本体（game.js）
// 登録・スワイプ・トーク・デート・プレゼント・やきもち・
// プロポーズ・結婚/独身エンディング・図鑑・リセット・?debug
// ==========================================================
(function () {
  "use strict";

  const SAVE_KEY = "match47_save_v1";
  const ZUKAN_KEY = "match47_zukan_v1";
  const MAX_DAYS = 30;
  const MAX_AP = 3;
  const MAX_MATCHES = 5;

  // 登録画面で選ぶ5つの好きなタイプ
  const FAV_TYPES = [
    { id: "海がある", label: "海がある", emoji: "🌊" },
    { id: "雪が降る", label: "雪が降る", emoji: "❄️" },
    { id: "都会", label: "都会", emoji: "🏙️" },
    { id: "田舎", label: "田舎", emoji: "🌾" },
    { id: "ご飯がおいしい", label: "ご飯がおいしい", emoji: "🍚" }
  ];

  // 登録画面の出身地セレクト用（本番47県がないサンプル動作時でも47県すべて選べる）
  const ALL_47_LIST = [
    ["hokkaido", "北海道"], ["aomori", "青森県"], ["iwate", "岩手県"], ["miyagi", "宮城県"],
    ["akita", "秋田県"], ["yamagata", "山形県"], ["fukushima", "福島県"], ["ibaraki", "茨城県"],
    ["tochigi", "栃木県"], ["gunma", "群馬県"], ["saitama", "埼玉県"], ["chiba", "千葉県"],
    ["tokyo", "東京都"], ["kanagawa", "神奈川県"], ["niigata", "新潟県"], ["toyama", "富山県"],
    ["ishikawa", "石川県"], ["fukui", "福井県"], ["yamanashi", "山梨県"], ["nagano", "長野県"],
    ["gifu", "岐阜県"], ["shizuoka", "静岡県"], ["aichi", "愛知県"], ["mie", "三重県"],
    ["shiga", "滋賀県"], ["kyoto", "京都府"], ["osaka", "大阪府"], ["hyogo", "兵庫県"],
    ["nara", "奈良県"], ["wakayama", "和歌山県"], ["tottori", "鳥取県"], ["shimane", "島根県"],
    ["okayama", "岡山県"], ["hiroshima", "広島県"], ["yamaguchi", "山口県"], ["tokushima", "徳島県"],
    ["kagawa", "香川県"], ["ehime", "愛媛県"], ["kochi", "高知県"], ["fukuoka", "福岡県"],
    ["saga", "佐賀県"], ["nagasaki", "長崎県"], ["kumamoto", "熊本県"], ["oita", "大分県"],
    ["miyazaki", "宮崎県"], ["kagoshima", "鹿児島県"], ["okinawa", "沖縄県"]
  ];

  // ---------- データ正規化（外部 data/prefs-*.js・data/common.js と安全に連携） ----------
  const RAW_PREFS = Array.isArray(window.PREFS) ? window.PREFS : [];
  const PREFS = RAW_PREFS.map((p, idx) => ({
    id: p.id || `pref_${idx}`,
    name: p.name || `県${idx + 1}`,
    kana: p.kana || "",
    color: p.color || "#ff8b7b",
    motif: p.motif || "🗾",
    age: p.age || "秘密",
    height: p.height || "秘密",
    weight: p.weight || "秘密",
    home: p.home || "県庁所在地",
    hobby: p.hobby || "ご当地めぐり",
    bio: p.bio || "よろしくね！",
    likes: p.likes || "ご飯がおいしい",
    ng: p.ng || "無関心",
    gobi: p.gobi || "",
    hello: p.hello || "",
    baseLike: typeof p.baseLike === "number" ? p.baseLike : 0.33,
    neighbors: Array.isArray(p.neighbors) ? p.neighbors : [],
    rival: p.rival || null,
    products: Array.isArray(p.products) && p.products.length ? p.products : ["ご当地名産品"],
    favorite: p.favorite || "",
    spots: normalizeSpots(p.spots),
    topics: normalizeTopics(p.topics),
    happenings: Array.isArray(p.happenings) ? p.happenings : [],
    yes: p.yes || "はい！ 末永くよろしくお願いします！",
    no: p.no || "ごめんね、まだ心の準備ができてないみたい…",
    ending: p.ending || "二人は笑顔の絶えない新生活をスタートさせた。"
  }));

  const PREF_MAP = Object.create(null);
  PREFS.forEach((p) => { PREF_MAP[p.id] = p; });

  function normalizeSpots(spots) {
    if (!Array.isArray(spots) || !spots.length) {
      return [
        { name: "地元の展望台", text: "街を一望しながらゆっくり語り合った。" },
        { name: "名物グルメ通り", text: "おいしい匂いにつられて食べ歩きを満喫した。" },
        { name: "夕暮れの公園", text: "オレンジ色の空の下、距離がぐっと近づいた。" }
      ];
    }
    return spots.map((s) =>
      typeof s === "string"
        ? { name: s, text: `${s}をのんびり巡って、とても楽しい時間を過ごした。` }
        : { name: s.name || "おすすめスポット", text: s.text || s.desc || "素敵なひとときを過ごした。" }
    );
  }

  function normalizeTopics(list) {
    if (!Array.isArray(list)) return [];
    return list
      .filter((t) => t && (t.q || t.question) && Array.isArray(t.choices))
      .map((t) => ({
        q: t.q || t.question,
        choices: t.choices.map((c) => ({
          t: c.t != null ? c.t : (c.text || "なるほど！"),
          d: typeof c.d === "number" ? c.d : (typeof c.delta === "number" ? c.delta : 5),
          r: c.r != null ? c.r : (c.reply || "そうなんだ！")
        }))
      }));
  }

  function buildCommon() {
    const raw = window.COMMON || {};
    const fallbackTopics = [
      {
        q: "休みの日って、インドア派？ それともお出かけ派？",
        choices: [
          { t: "君の地元を案内してほしいな！", d: 12, r: "えっ嬉しい！穴場スポットぜんぶ連れていくね！" },
          { t: "おうちで名産品を食べながらゴロゴロ", d: 8, r: "それ最高！こたつとみかん的な幸せだよね。" },
          { t: "そもそも休みは一人になりたい", d: -12, r: "あ、そっか…じゃあそっとしておくね。" }
        ]
      }
    ];
    const fallbackHappenings = [
      "急に通り雨が降ってきて、相合い傘で軒下に駆け込んだ。",
      "ご当地グルメを食べすぎて、二人ともベンチで動けなくなった。",
      "地元のおばちゃんに「お似合いだね」と褒められて照れた。"
    ];
    const fallbackRejects = [
      "既読スルーされました…（たぶん圏外）",
      "「ちょっと距離が遠いかも…」とそっと閉じられた",
      "「ごめん、今は観光PRで忙しくて！」と流された"
    ];

    const topics = normalizeTopics(raw.topics || raw.commonTopics || []);
    const rawHapp = raw.happenings || raw.dateHappenings || [];
    const happenings = Array.isArray(rawHapp) && rawHapp.length ? rawHapp : fallbackHappenings;
    const rawRej = raw.noMatchMessages || raw.rejects || raw.noMatch || raw.missMessages || raw.swipeMiss || raw.swipeRejects || raw.unmatched || [];
    const rejects = Array.isArray(rawRej) && rawRej.length ? rawRej : fallbackRejects;

    // 独身エンディングの柔軟な取り込み
    let single = {
      title: "全国みんなの「いい人」",
      subtitle: "30日間、誰も選ばずフィニッシュ！",
      text: "30日間の婚活が終わった。通知欄にはたくさんの都道府県から『いい人だったよ！』『また観光に来てね！』という温かいメッセージが届いていた。",
      quotes: [
        "「また観光で遊びに来てね！」",
        "「いい人なんだけど、今は県政に集中したくて…」",
        "「ふるさと納税ならいつでも歓迎だよ！」",
        "「友達としては100点満点！」"
      ]
    };
    const rawSingle = raw.singleEnding || raw.bachelorEnding || raw.aloneEnding;
    if (typeof rawSingle === "string") {
      single.text = rawSingle;
    } else if (Array.isArray(rawSingle)) {
      single.quotes = rawSingle;
    } else if (rawSingle && typeof rawSingle === "object") {
      if (rawSingle.title) single.title = rawSingle.title;
      if (rawSingle.subtitle) single.subtitle = rawSingle.subtitle;
      if (rawSingle.text || rawSingle.body || rawSingle.ending) {
        single.text = rawSingle.text || rawSingle.body || rawSingle.ending;
      }
      if (Array.isArray(rawSingle.quotes || rawSingle.lines || rawSingle.messages)) {
        single.quotes = rawSingle.quotes || rawSingle.lines || rawSingle.messages;
      }
    }

    // 称号の取り込み（type/need 形式と min/name 形式の両対応）
    const fallbackTitles = [
      { type: "met", need: 0, name: "県境の旅人" },
      { type: "married", need: 1, name: "県民の伴侶" },
      { type: "married", need: 5, name: "広域連合の恋人" },
      { type: "married", need: 15, name: "列島横断モテマスター" },
      { type: "married", need: 30, name: "ご当地ウエディング職人" },
      { type: "married", need: 47, name: "日本と結婚した人" }
    ];
    let titles = fallbackTitles;
    const rawTitles = raw.titles || raw.ranks;
    if (Array.isArray(rawTitles) && rawTitles.length) {
      const parsed = rawTitles
        .map((it) => {
          if (typeof it === "string") return null;
          const type = it.type || "married";
          const need = typeof it.need === "number" ? it.need : (typeof it.min === "number" ? it.min : (typeof it.count === "number" ? it.count : 0));
          const name = it.name || it.title || it.label || "";
          return name ? { type, need, name, cond: it.cond || "" } : null;
        })
        .filter(Boolean);
      if (parsed.length) titles = parsed;
    }

    return {
      topics: topics.length ? topics : fallbackTopics,
      happenings,
      rejects,
      singleEnding: single,
      titles
    };
  }

  const COMMON = buildCommon();

  // ---------- ユーティリティ ----------
  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function pick(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
  }

  function shuffle(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  function getRivals(pref) {
    if (!pref || !pref.rival) return [];
    return Array.isArray(pref.rival) ? pref.rival : [pref.rival];
  }

  function likesMatches(pref, favType) {
    if (!pref || !favType) return false;
    if (Array.isArray(pref.likes)) return pref.likes.includes(favType);
    return String(pref.likes).includes(favType);
  }

  function isFavoriteGift(pref, itemName) {
    if (!pref || !pref.favorite || !itemName) return false;
    const favs = Array.isArray(pref.favorite) ? pref.favorite : [pref.favorite];
    return favs.some((f) => f && (itemName === f || itemName.includes(f) || f.includes(itemName)));
  }

  function getHomeLabel(homeId) {
    if (PREF_MAP[homeId]) return PREF_MAP[homeId].name;
    const found = ALL_47_LIST.find(([id]) => id === homeId);
    return found ? found[1] : "日本";
  }

  function getAffectionLabel(aff) {
    if (aff >= 80) return "結婚を意識中💍";
    if (aff >= 60) return "ベタ惚れ💕";
    if (aff >= 30) return "デートOK✨";
    if (aff >= 15) return "いい感じ♪";
    return "知り合ったばかり";
  }

  function isDebugMode() {
    try {
      const params = new URLSearchParams(window.location.search);
      return params.has("debug");
    } catch (_) {
      return window.location.search.includes("debug");
    }
  }

  // ---------- 永続化（localStorage を try/catch で保護） ----------
  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function saveJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (_) {
      // localStorageが使えない環境でもそのまま続行する
    }
  }

  function createFreshState() {
    return {
      registered: false,
      player: {
        name: "",
        homeId: "tokyo",
        favType: "ご飯がおいしい"
      },
      day: 1,
      ap: MAX_AP,
      superLikeUsedToday: false,
      tab: "discover",
      activeChatId: null,
      selectedDatePrefId: null,
      deck: shuffle(PREFS.map((p) => p.id)),
      matches: {},
      inventory: [],
      jealousyCountToday: 0,
      lastLikedPrefId: null,
      passStreak: {},
      seenSecrets: [],
      finished: null
    };
  }

  let zukan = loadJson(ZUKAN_KEY, {});
  let state = loadState();
  let debugOpen = true;
  let zukanFilter = "all";
  let toastTimer = null;
  let isSwipingCard = false;
  let regDraft = {
    name: state.player.name || "",
    homeId: state.player.homeId || (PREFS[0] ? PREFS[0].id : "tokyo"),
    favType: state.player.favType || FAV_TYPES[0].id
  };

  function loadState() {
    const saved = loadJson(SAVE_KEY, null);
    if (!saved || typeof saved !== "object") return createFreshState();
    const fresh = createFreshState();
    const merged = Object.assign(fresh, saved);
    // 現在のPREFSに存在しないIDをクリーンアップ
    merged.deck = (Array.isArray(merged.deck) ? merged.deck : []).filter((id) => PREF_MAP[id]);
    const validMatches = {};
    if (merged.matches && typeof merged.matches === "object") {
      Object.keys(merged.matches).forEach((id) => {
        if (PREF_MAP[id]) validMatches[id] = merged.matches[id];
      });
    }
    merged.matches = validMatches;
    if (merged.activeChatId && !validMatches[merged.activeChatId]) {
      merged.activeChatId = null;
    }
    if (merged.selectedDatePrefId && !validMatches[merged.selectedDatePrefId]) {
      merged.selectedDatePrefId = null;
    }
    if (!merged.passStreak || typeof merged.passStreak !== "object") {
      merged.passStreak = {};
    }
    if (!Array.isArray(merged.seenSecrets)) {
      merged.seenSecrets = [];
    }
    return merged;
  }

  function saveState() {
    saveJson(SAVE_KEY, state);
  }

  function saveZukan() {
    saveJson(ZUKAN_KEY, zukan);
  }

  function markZukan(prefId, field, extra) {
    if (!prefId || !PREF_MAP[prefId]) return;
    if (!zukan[prefId]) {
      zukan[prefId] = { met: false, married: false, rejected: false };
    }
    zukan[prefId][field] = true;
    if (extra && typeof extra === "object") {
      Object.assign(zukan[prefId], extra);
    }
    saveZukan();
  }

  function getZukanStats() {
    let met = 0;
    let married = 0;
    let rejected = 0;
    PREFS.forEach((p) => {
      const rec = zukan[p.id];
      if (!rec) return;
      if (rec.met) met++;
      if (rec.married) married++;
      if (rec.rejected) rejected++;
    });
    return { met, married, rejected, total: PREFS.length };
  }

  function getCurrentTitle() {
    const stats = getZukanStats();
    const singleCount = Number(zukan.__singleEndings || 0);
    // 47県すべてと結婚したら最上位称号
    if (stats.total >= 47 && stats.married >= 47) {
      return "日本と結婚した人";
    }
    const counts = {
      met: stats.met,
      married: stats.married,
      rejected: stats.rejected,
      single: singleCount
    };
    const priority = { married: 4, single: 3, met: 2, rejected: 1 };
    const unlocked = COMMON.titles.filter((t) => (counts[t.type] || 0) >= t.need);
    if (!unlocked.length) return "県境の旅人";
    unlocked.sort((a, b) => {
      const pa = priority[a.type] || 0;
      const pb = priority[b.type] || 0;
      if (pa !== pb) return pb - pa;
      return b.need - a.need;
    });
    return unlocked[0].name;
  }

  // ---------- DOM参照 ----------
  const elApp = document.getElementById("app");
  const elReg = document.getElementById("screen-register");
  const elMain = document.getElementById("screen-main");
  const elHeader = document.getElementById("app-header");
  const elDayBanner = document.getElementById("day-banner");
  const elTabContent = document.getElementById("tab-content");
  const elTabBar = document.getElementById("tab-bar");
  const elOverlay = document.getElementById("overlay-layer");
  const elToastLayer = document.getElementById("toast-layer");
  const elDebugBar = document.getElementById("debug-bar");

  // ---------- 共通SVGアイコン ----------
  const LOGO_SVG = `
    <span class="brand-icon" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none">
        <path d="M12 20.4s-6.8-4.3-8.6-8.3C1.9 8.7 3.7 5 7.2 5c2 0 3.5 1.1 4.8 2.7C13.3 6.1 14.8 5 16.8 5c3.5 0 5.3 3.7 3.8 7.1-1.8 4-8.6 8.3-8.6 8.3Z" fill="#fff8ef"/>
        <circle cx="9.2" cy="10.8" r="1.2" fill="#ff5a4d"/>
        <circle cx="14.8" cy="10.8" r="1.2" fill="#ff5a4d"/>
        <path d="M10.2 13.6 Q12 15.2 13.8 13.6" stroke="#ff5a4d" stroke-width="1.5" stroke-linecap="round" fill="none"/>
      </svg>
    </span>
  `;

  function iconSound(muted) {
    if (muted) {
      return `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H2v6h4l5 4V5Z"/><path d="m22 9-6 6"/><path d="m16 9 6 6"/></svg>`;
    }
    return `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H2v6h4l5 4V5Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.8 5.5a9.2 9.2 0 0 1 0 13"/></svg>`;
  }

  function iconGear() {
    return `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3h.1a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8v.1a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/></svg>`;
  }

  // ---------- 演出ヘルパー（トースト・揺れ・降るパーティクル） ----------
  function clearToasts() {
    if (toastTimer) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
    elToastLayer.innerHTML = "";
  }

  function showToast(text, tone = "", duration = 2400) {
    clearToasts();
    const div = document.createElement("div");
    div.className = `toast ${tone}`;
    div.textContent = text;
    elToastLayer.appendChild(div);
    toastTimer = setTimeout(() => {
      div.style.transition = "opacity 0.25s ease, transform 0.25s ease";
      div.style.opacity = "0";
      div.style.transform = "translateY(-8px)";
      setTimeout(() => {
        if (div.parentNode) div.remove();
      }, 260);
    }, duration);
  }

  function triggerShake() {
    elApp.classList.remove("shake");
    void elApp.offsetWidth;
    elApp.classList.add("shake");
    setTimeout(() => elApp.classList.remove("shake"), 420);
  }

  function buildParticlesHtml(type) {
    const items = type === "confetti"
      ? ["🎊", "✨", "💐", "💍", "❤️", "💛", "🌸"]
      : ["❤️", "💕", "💗", "💖", "💘"];
    let html = `<div class="fx-layer" aria-hidden="true">`;
    for (let i = 0; i < 24; i++) {
      const left = (i * 4.3 + Math.random() * 4) % 98;
      const dur = (2.8 + Math.random() * 2.4).toFixed(2);
      const delay = (-Math.random() * 3).toFixed(2);
      const size = 14 + Math.floor(Math.random() * 14);
      html += `<span class="fx-particle" style="left:${left}%;font-size:${size}px;animation-duration:${dur}s;animation-delay:${delay}s;">${pick(items)}</span>`;
    }
    html += `</div>`;
    return html;
  }

  function openOverlay(html, closable = false) {
    clearToasts();
    if (isDebugMode() && debugOpen) {
      debugOpen = false;
      renderDebugBar();
    }
    elOverlay.innerHTML = html;
    elOverlay.hidden = false;
    elOverlay.onclick = (e) => {
      if (closable && e.target === elOverlay) {
        closeOverlay();
      }
    };
  }

  function closeOverlay() {
    elOverlay.hidden = true;
    elOverlay.innerHTML = "";
    elOverlay.onclick = null;
  }

  // ---------- 全体描画 ----------
  function render() {
    if (!state.registered) {
      elReg.hidden = false;
      elMain.hidden = true;
      elToastLayer.classList.remove("below-banner");
      renderRegisterScreen();
    } else {
      elReg.hidden = true;
      elMain.hidden = false;
      renderHeader();
      renderDayBanner();
      renderTabContent();
      renderTabBar();
    }
    renderDebugBar();
  }

  // ---------- 1. 登録画面 ----------
  function renderRegisterScreen() {
    const stats = getZukanStats();
    const previewPrefs = PREFS.slice(0, 3);
    const optionsList = PREFS.length >= 47
      ? PREFS.map((p) => [p.id, p.name])
      : ALL_47_LIST;

    elReg.innerHTML = `
      <div class="reg-topbar">
        <a class="top-back-link" href="../../">← おやすみ一覧へ</a>
        <button type="button" class="icon-btn ${window.Sound.isMuted() ? "muted" : ""}" id="reg-mute-btn" aria-label="効果音のオン・オフ">
          ${iconSound(window.Sound.isMuted())}
        </button>
      </div>

      <div class="reg-hero">
        <div class="reg-logo-wrap">
          ${LOGO_SVG}
          <div class="brand-title"><span>47</span>マッチ</div>
        </div>
        <p class="reg-tagline">運命の都道府県、見つけよう</p>
        <div class="reg-mini-parade">
          ${previewPrefs.map((p, i) => `
            <div class="mini-bubble">
              ${window.Avatar.renderPrefAvatar(p, { size: i === 1 ? 68 : 56, mood: i === 1 ? "love" : "happy" })}
            </div>
          `).join("")}
        </div>
      </div>

      <form id="register-form" class="reg-card">
        <div class="form-group">
          <label class="form-label" for="reg-name">
            ニックネーム <small>相手から呼ばれる名前</small>
          </label>
          <input id="reg-name" class="form-input" type="text" maxlength="12" placeholder="例：ゆうき / 旅人" value="${esc(regDraft.name)}" required>
        </div>

        <div class="form-group">
          <label class="form-label" for="reg-home">
            出身都道府県 <small>隣県・ライバル相性に影響</small>
          </label>
          <select id="reg-home" class="form-select">
            ${optionsList.map(([id, label]) => `
              <option value="${esc(id)}" ${regDraft.homeId === id ? "selected" : ""}>${esc(label)}</option>
            `).join("")}
          </select>
        </div>

        <div class="form-group">
          <div class="form-label">
            好きなタイプ <small>1つえらんでね</small>
          </div>
          <div class="type-grid">
            ${FAV_TYPES.map((t) => `
              <button type="button" class="type-pill ${regDraft.favType === t.id ? "selected" : ""}" data-type="${esc(t.id)}">
                <span class="tp-emoji">${t.emoji}</span>
                <span>${esc(t.label)}</span>
              </button>
            `).join("")}
          </div>
        </div>

        <button type="submit" class="btn-primary">登録して運命をさがす</button>

        ${window.__USING_SAMPLE_PREFS ? `
          <div class="reg-sample-note">
            テスト用データ（3県）で動作中 — 本番47県データ配置後に自動で切り替わります
          </div>
        ` : ""}
      </form>

      ${stats.met > 0 ? `
        <div class="reg-zukan-pill">
          これまでの図鑑記録：出会った ${stats.met}県 ／ 結婚 ${stats.married}県（称号：${esc(getCurrentTitle())}）
        </div>
      ` : ""}
    `;

    elReg.querySelector("#reg-mute-btn").onclick = () => {
      window.Sound.toggleMute();
      renderRegisterScreen();
    };

    const nameInput = elReg.querySelector("#reg-name");
    nameInput.oninput = () => { regDraft.name = nameInput.value; };

    const homeSelect = elReg.querySelector("#reg-home");
    homeSelect.onchange = () => { regDraft.homeId = homeSelect.value; };

    elReg.querySelectorAll(".type-pill").forEach((btn) => {
      btn.onclick = () => {
        window.Sound.tap();
        regDraft.favType = btn.dataset.type;
        elReg.querySelectorAll(".type-pill").forEach((b) => b.classList.toggle("selected", b === btn));
      };
    });

    elReg.querySelector("#register-form").onsubmit = (e) => {
      e.preventDefault();
      const name = (nameInput.value || "").trim() || "旅人";
      window.Sound.match();
      state = createFreshState();
      state.registered = true;
      state.player = {
        name,
        homeId: homeSelect.value || "tokyo",
        favType: regDraft.favType || FAV_TYPES[0].id
      };
      saveState();
      render();
      showToast(`ようこそ ${name}さん！ 30日間の婚活スタート！`, "coral");
    };
  }

  // ---------- 2. ヘッダー・バナー・下部タブ ----------
  function renderHeader() {
    const apDots = Array.from({ length: MAX_AP }, (_, i) =>
      `<span class="ap-dot ${i < state.ap ? "" : "empty"}" title="残り行動ポイント"></span>`
    ).join("");

    elHeader.innerHTML = `
      <div class="header-left">
        ${LOGO_SVG}
        <div class="brand-title"><span>47</span>マッチ</div>
      </div>

      <div class="header-status" title="現在の日数と残り行動ポイント（1日3回）">
        <span class="day-pill ${state.day >= MAX_DAYS ? "last-day" : ""}">Day ${state.day} / ${MAX_DAYS}</span>
        <span class="ap-dots" aria-label="残り行動ポイント ${state.ap} / ${MAX_AP}">${apDots}</span>
      </div>

      <div class="header-actions">
        <button type="button" class="icon-btn ${window.Sound.isMuted() ? "muted" : ""}" id="hdr-mute-btn" aria-label="ミュート切替">
          ${iconSound(window.Sound.isMuted())}
        </button>
        <button type="button" class="icon-btn" id="hdr-settings-btn" aria-label="設定">
          ${iconGear()}
        </button>
      </div>
    `;

    elHeader.querySelector("#hdr-mute-btn").onclick = () => {
      window.Sound.toggleMute();
      renderHeader();
    };
    elHeader.querySelector("#hdr-settings-btn").onclick = () => {
      window.Sound.tap();
      showSettingsModal();
    };
  }

  function renderDayBanner() {
    if (state.finished) {
      elDayBanner.hidden = false;
      elToastLayer.classList.add("below-banner");
      elDayBanner.className = "day-banner gold";
      elDayBanner.innerHTML = `
        <span>${state.finished.type === "married" ? "💍 結婚エンディング達成！" : "🌙 30日間の婚活が終了しました"}</span>
        <button type="button" class="day-banner-btn" id="banner-ending-btn">結果を見る</button>
      `;
      elDayBanner.querySelector("#banner-ending-btn").onclick = () => {
        if (state.finished.type === "married" && PREF_MAP[state.finished.prefId]) {
          showMarriageEnding(PREF_MAP[state.finished.prefId]);
        } else {
          showSingleEnding();
        }
      };
      return;
    }

    if (state.day >= MAX_DAYS) {
      elDayBanner.hidden = false;
      elToastLayer.classList.add("below-banner");
      elDayBanner.className = "day-banner gold";
      elDayBanner.innerHTML = `
        <span>💍 最終日！好感度に関係なくプロポーズOK</span>
        <button type="button" class="day-banner-btn" id="banner-nextday-btn">30日目を終える</button>
      `;
      elDayBanner.querySelector("#banner-nextday-btn").onclick = () => advanceDay();
      return;
    }

    if (state.ap <= 0) {
      elDayBanner.hidden = false;
      elToastLayer.classList.add("below-banner");
      elDayBanner.className = "day-banner";
      elDayBanner.innerHTML = `
        <span>🌙 今日の行動（3/3）完了！</span>
        <button type="button" class="day-banner-btn" id="banner-nextday-btn">次の日へ進む →</button>
      `;
      elDayBanner.querySelector("#banner-nextday-btn").onclick = () => advanceDay();
      return;
    }

    elDayBanner.hidden = true;
    elToastLayer.classList.remove("below-banner");
    elDayBanner.innerHTML = "";
  }

  function renderTabBar() {
    const unreadCount = Object.values(state.matches).filter((m) => m.unread).length;
    const tabs = [
      {
        id: "discover",
        label: "さがす",
        icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="18" rx="3"/><path d="M12 15.2s-3.3-2.1-4.1-4a2.4 2.4 0 0 1 4.1-2.2 2.4 2.4 0 0 1 4.1 2.2c-.8 1.9-4.1 4-4.1 4Z"/></svg>`
      },
      {
        id: "talk",
        label: "トーク",
        badge: unreadCount,
        icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5 8.6 8.6 0 0 1-3.8-.9L3 21l1.9-5.3A8.5 8.5 0 1 1 21 11.5Z"/></svg>`
      },
      {
        id: "date",
        label: "デート",
        icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s-7-5.4-7-11a7 7 0 1 1 14 0c0 5.6-7 11-7 11Z"/><circle cx="12" cy="10" r="2.6"/></svg>`
      },
      {
        id: "zukan",
        label: "図鑑",
        icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v18H6.5A2.5 2.5 0 0 1 4 18.5v-13Z"/><path d="M4 18.5A2.5 2.5 0 0 1 6.5 16H20"/></svg>`
      }
    ];

    elTabBar.innerHTML = tabs.map((t) => `
      <button type="button" class="tab-btn ${state.tab === t.id ? "active" : ""}" data-tab="${t.id}">
        ${t.icon}
        <span>${t.label}</span>
        ${t.badge ? `<span class="tab-badge">${t.badge}</span>` : ""}
      </button>
    `).join("");

    elTabBar.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.onclick = () => {
        window.Sound.tap();
        const nextTab = btn.dataset.tab;
        if (nextTab === "talk" && state.tab === "talk") {
          state.activeChatId = null;
        }
        state.tab = nextTab;
        saveState();
        render();
      };
    });
  }

  function renderTabContent() {
    elTabContent.scrollTop = 0;
    elTabContent.classList.toggle("is-discover", state.tab === "discover");
    if (state.tab === "discover") renderDiscoverTab();
    else if (state.tab === "talk") renderTalkTab();
    else if (state.tab === "date") renderDateTab();
    else renderZukanTab();
  }

  // ---------- 日付進行ロジック ----------
  function advanceDay(steps = 1) {
    if (state.finished) return;
    if (state.day >= MAX_DAYS) {
      // 30日目が終わったら独身エンディングへ
      state.finished = { type: "single" };
      saveState();
      render();
      showSingleEnding();
      return;
    }

    state.day = Math.min(MAX_DAYS, state.day + steps);
    state.ap = MAX_AP;
    state.superLikeUsedToday = false;
    state.jealousyCountToday = 0;

    // 好感度35以上の相手から自発的に話題が届く演出
    const candidates = Object.values(state.matches).filter((m) => m.affection >= 35 && !m.pendingTopic);
    if (candidates.length > 0 && Math.random() < 0.7) {
      const m = pick(candidates);
      initiateTopicForMatch(m, true);
    }

    window.Sound.good();
    saveState();
    render();
    if (state.day === MAX_DAYS) {
      showToast("💍 運命の最終日（Day 30）！誰にでもプロポーズできます", "gold");
    } else {
      showToast(`☀️ Day ${state.day} の朝！行動ポイント回復（${MAX_AP}/${MAX_AP}）`);
    }
  }

  // ---------- 3. さがす（スワイプ） ----------
  function getAvailableDeck() {
    // すでにマッチ済みの県はデッキから除く
    state.deck = state.deck.filter((id) => PREF_MAP[id] && !state.matches[id]);
    return state.deck;
  }

  function refillDeck() {
    const unmatched = PREFS.filter((p) => !state.matches[p.id]).map((p) => p.id);
    state.deck = shuffle(unmatched);
    saveState();
  }

  function renderDiscoverTab() {
    const deck = getAvailableDeck();
    const matchCount = Object.keys(state.matches).length;

    if (deck.length === 0) {
      const hasUnmatched = PREFS.some((p) => !state.matches[p.id]);
      elTabContent.innerHTML = `
        <div class="discover-view">
          <div class="discover-meta">
            <span>残り 0県</span>
            <span class="match-slots">マッチ中 <strong>${matchCount}</strong> / ${MAX_MATCHES}</span>
          </div>
          <div class="empty-state">
            <div class="empty-emoji">🗾</div>
            <h3 class="empty-title">${hasUnmatched ? "ひととおり巡り終わりました！" : "すべての県とマッチ中！"}</h3>
            <p class="empty-desc">
              ${hasUnmatched
                ? "すれ違った都道府県にもう一度アプローチできます。"
                : "トークやデートで仲良くなってプロポーズを目指しましょう！"}
            </p>
            ${hasUnmatched ? `<button type="button" class="btn-primary" id="refill-deck-btn">もう一度さがす</button>` : ""}
          </div>
        </div>
      `;
      const refillBtn = elTabContent.querySelector("#refill-deck-btn");
      if (refillBtn) {
        refillBtn.onclick = () => {
          window.Sound.tap();
          refillDeck();
          renderDiscoverTab();
        };
      }
      return;
    }

    const topPref = PREF_MAP[deck[0]];
    const nextPref = deck[1] ? PREF_MAP[deck[1]] : null;

    // 画面に表示された県を図鑑に「出会った」記録
    markZukan(topPref.id, "met");

    elTabContent.innerHTML = `
      <div class="discover-view">
        <div class="discover-meta">
          <span>あと ${deck.length}県とすれ違い中</span>
          <span class="match-slots">マッチ中 <strong>${matchCount}</strong> / ${MAX_MATCHES}</span>
        </div>

        <div class="card-stack" id="card-stack">
          ${nextPref ? buildPrefCardHtml(nextPref, true) : ""}
          ${buildPrefCardHtml(topPref, false)}
        </div>

        <div class="swipe-controls">
          <button type="button" class="ctrl-btn pass" id="btn-pass" aria-label="パス">✕</button>
          <button type="button" class="ctrl-btn super" id="btn-super" aria-label="スーパーいいね" ${state.superLikeUsedToday ? "disabled" : ""}>
            ⭐
            <span class="super-count">${state.superLikeUsedToday ? "使用済" : "残り1"}</span>
          </button>
          <button type="button" class="ctrl-btn like" id="btn-like" aria-label="いいね">♡</button>
        </div>
      </div>
    `;

    const topCard = elTabContent.querySelector("#top-swipe-card");
    bindSwipeGestures(topCard, topPref);

    elTabContent.querySelector("#btn-pass").onclick = () => triggerCardDecision("pass");
    elTabContent.querySelector("#btn-like").onclick = () => triggerCardDecision("like");
    elTabContent.querySelector("#btn-super").onclick = () => {
      if (state.superLikeUsedToday) return;
      triggerCardDecision("super");
    };
  }

  function buildPrefCardHtml(pref, isBack) {
    const homeId = state.player.homeId;
    const badges = [];
    if (likesMatches(pref, state.player.favType)) {
      badges.push(`<span class="chip coral">♡ タイプ一致</span>`);
    }
    if (homeId === pref.id) {
      badges.push(`<span class="chip gold">🏠 あなたの地元</span>`);
    } else if (pref.neighbors.includes(homeId)) {
      badges.push(`<span class="chip mint">📍 隣県</span>`);
    } else if (getRivals(pref).includes(homeId)) {
      badges.push(`<span class="chip danger">⚡ ライバル関係</span>`);
    }
    if (zukan[pref.id] && zukan[pref.id].married) {
      badges.push(`<span class="chip gold">💍 結婚済</span>`);
    }

    return `
      <article class="swipe-card ${isBack ? "back-card" : ""}" ${isBack ? "" : 'id="top-swipe-card"'}>
        ${isBack ? "" : `
          <div class="swipe-stamp like" id="stamp-like">いいね！</div>
          <div class="swipe-stamp pass" id="stamp-pass">パス</div>
          <div class="swipe-stamp super" id="stamp-super">スーパーいいね！</div>
          <div class="swipe-stamp miss" id="stamp-miss">既読スルー…</div>
        `}
        <div class="card-hero">
          <div class="card-hero-bg" style="background: linear-gradient(135deg, ${esc(pref.color)} 0%, transparent 90%);"></div>
          ${window.Avatar.renderPrefAvatar(pref, { size: 84, mood: "normal" })}
          <div class="card-hero-info">
            <div class="card-kana">${esc(pref.kana)}</div>
            <div class="card-name-row">
              <h2 class="card-name">${esc(pref.name)}</h2>
              <span class="card-home">📍 ${esc(pref.home)}</span>
            </div>
            <div class="card-badges">
              ${badges.join("") || `<span class="chip">${esc(pref.motif)} ${esc(pref.likes)}好き</span>`}
            </div>
          </div>
        </div>

        <div class="card-body">
          <p class="card-bio">${esc(pref.bio)}</p>
          <div class="spec-grid">
            <div class="spec-item">
              <div class="spec-label">年齢</div>
              <div class="spec-val">${esc(pref.age)}</div>
            </div>
            <div class="spec-item">
              <div class="spec-label">居住地</div>
              <div class="spec-val">${esc(pref.home)}</div>
            </div>
            <div class="spec-item">
              <div class="spec-label">身長</div>
              <div class="spec-val">${esc(pref.height)}</div>
            </div>
            <div class="spec-item">
              <div class="spec-label">体重</div>
              <div class="spec-val">${esc(pref.weight)}</div>
            </div>
            <div class="spec-item full">
              <div class="spec-label">趣味</div>
              <div class="spec-val">${esc(pref.hobby)}</div>
            </div>
            <div class="spec-item full">
              <div class="spec-label">好きなタイプ</div>
              <div class="spec-val">${esc(Array.isArray(pref.likes) ? pref.likes.join("・") : pref.likes)}</div>
            </div>
          </div>
          <div class="ng-box">
            <span>⚠️</span>
            <span>苦手なもの：${esc(pref.ng)}</span>
          </div>
        </div>
      </article>
    `;
  }

  function bindSwipeGestures(card, pref) {
    if (!card) return;
    let startX = 0;
    let startY = 0;
    let curX = 0;
    let curY = 0;
    let tracking = false;
    let horizontalLocked = false;

    const stampLike = card.querySelector("#stamp-like");
    const stampPass = card.querySelector("#stamp-pass");

    card.addEventListener("pointerdown", (e) => {
      if (isSwipingCard || e.button > 0) return;
      startX = e.clientX;
      startY = e.clientY;
      curX = 0;
      curY = 0;
      tracking = true;
      horizontalLocked = false;
    });

    card.addEventListener("pointermove", (e) => {
      if (!tracking || isSwipingCard) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;

      if (!horizontalLocked) {
        // 縦スクロールを優先し、横ドラッグが明確なときだけスワイプ開始
        if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) {
          tracking = false;
          return;
        }
        if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) {
          horizontalLocked = true;
          card.classList.add("dragging");
          try { card.setPointerCapture(e.pointerId); } catch (_) {}
        } else {
          return;
        }
      }

      curX = dx;
      curY = dy * 0.2;
      const rot = dx * 0.055;
      card.style.transform = `translate3d(${curX}px, ${curY}px, 0) rotate(${rot}deg)`;

      const ratio = clamp(Math.abs(dx) / 95, 0, 1);
      if (dx > 0) {
        if (stampLike) stampLike.style.opacity = String(ratio);
        if (stampPass) stampPass.style.opacity = "0";
      } else {
        if (stampPass) stampPass.style.opacity = String(ratio);
        if (stampLike) stampLike.style.opacity = "0";
      }
    });

    function finishDrag() {
      if (!tracking) return;
      tracking = false;
      card.classList.remove("dragging");
      if (!horizontalLocked) return;

      if (curX > 85) {
        triggerCardDecision("like");
      } else if (curX < -85) {
        triggerCardDecision("pass");
      } else {
        // しきい値未満ならバネのように元へ戻る
        card.classList.add("animating");
        card.style.transform = "translate3d(0, 0, 0) rotate(0deg)";
        if (stampLike) stampLike.style.opacity = "0";
        if (stampPass) stampPass.style.opacity = "0";
        setTimeout(() => card.classList.remove("animating"), 300);
      }
    }

    card.addEventListener("pointerup", finishDrag);
    card.addEventListener("pointercancel", finishDrag);
  }

  function formatHello(pref, isSuper = false) {
    const playerName = state.player.name || "旅人";
    const raw = pref.hello
      ? pref.hello.replace(/\{name\}/g, playerName)
      : `マッチありがとう！${playerName}さん、これからよろしくね！`;
    return isSuper ? `⭐スーパーいいねありがとう！ ${raw}` : raw;
  }

  function calcMatchProb(pref, isSuper) {
    let prob = pref.baseLike;
    if (likesMatches(pref, state.player.favType)) prob += 0.14;
    if (state.player.homeId === pref.id) prob += 0.18;
    else if (pref.neighbors.includes(state.player.homeId)) prob += 0.10;
    else if (getRivals(pref).includes(state.player.homeId)) prob -= 0.12;
    if (isSuper) prob += 0.48;
    return clamp(prob, 0.10, 0.95);
  }

  function getRejectStampLabel(msg) {
    if (msg.includes("検問")) return "🚧 検問中…";
    if (msg.includes("通過")) return "🚅 通過されました";
    if (msg.includes("書類")) return "📄 書類不備…";
    if (msg.includes("保留")) return "⏳ 無期限保留…";
    if (msg.includes("ふるさと納税")) return "📦 まず納税から";
    if (msg.includes("祭り")) return "🏮 祭り準備中…";
    return "💬 既読スルー…";
  }

  // 隠しネタ判定（いいね・スーパーいいね時）
  function checkLikeSecret(pref, isSuper) {
    const prevId = state.lastLikedPrefId;
    // ① 鳥取＆島根を続けて♡すると名前を取り違えた通知
    if (prevId === "tottori" && pref.id === "shimane") {
      return {
        kicker: "🥚 隠しネタ：鳥取⇔島根 取り違え通知！",
        title: "島根県（？）から緊急確認",
        text: "「ちょっと待って、さっき鳥取と間違えて♡押してない！？ 砂丘がある右が鳥取、出雲大社がある左が島根だわね！ 地図で確認して！」",
        mood: "pout"
      };
    }
    if (prevId === "shimane" && pref.id === "tottori") {
      return {
        kicker: "🥚 隠しネタ：島根⇔鳥取 取り違え通知！",
        title: "鳥取県（？）から緊急確認",
        text: "「今『島根とまとめて♡しとこ』って思ったでしょ！？ こっちは砂丘の鳥取だで！ 似てるけど別の県なんだからねっ！」",
        mood: "pout"
      };
    }
    // ② 東京にスーパーいいね → 1200万人行列をVIPごぼう抜き
    if (pref.id === "tokyo" && isSuper) {
      return {
        kicker: "🥚 隠しネタ：東京VIP優先レーン！",
        title: "12,000,000人をごぼう抜き",
        text: "スーパーいいねの力で『東京都マッチ待ち 12,000,000人』の待機列をグリーン車レーンで一気に追い抜きました！",
        mood: "happy"
      };
    }
    // ③ 埼玉と千葉を続けて♡ → 関東仁義なき戦い
    if ((prevId === "saitama" && pref.id === "chiba") || (prevId === "chiba" && pref.id === "saitama")) {
      return {
        kicker: "🥚 隠しネタ：埼玉vs千葉 バチバチ通知！",
        title: "関東の平和が揺らいでいます",
        text: "「ちょっと待って、埼玉と千葉を続けて♡するとか正気！？ 海があるかないかで今すぐ決着つけようか！？」",
        mood: "pout"
      };
    }
    // ④ 自分の出身県に♡ → 実家にプロポーズツッコミ（周回1回）
    if (pref.id === state.player.homeId && !state.seenSecrets.includes("own_home")) {
      state.seenSecrets.push("own_home");
      return {
        kicker: "🥚 隠しネタ：地元愛が重すぎる！",
        title: "実家にアプローチ！？",
        text: `「えっ、${pref.name}って${state.player.name}さんの出身地じゃん！？ 実家と結婚する気なの？ 親御さんもびっくりだわ！」`,
        mood: "happy"
      };
    }
    return null;
  }

  function showSecretModal(secret, pref, extraMissMsg = "") {
    window.Sound.jealousy();
    openOverlay(`
      <div class="modal-card secret-modal">
        <div class="modal-kicker" style="background:var(--gold-soft);color:#8a5600;">${esc(secret.kicker)}</div>
        <h2 class="modal-title">${esc(secret.title)}</h2>
        <div class="modal-avatars">
          ${window.Avatar.renderPrefAvatar(pref, { size: 82, mood: secret.mood || "pout" })}
        </div>
        <div class="quote-box">${esc(secret.text)}</div>
        ${extraMissMsg ? `<p class="modal-sub" style="margin-bottom:8px;font-size:12px;">※ なおマッチ判定は不成立（${esc(extraMissMsg)}）</p>` : ""}
        <div class="modal-actions">
          <button type="button" class="btn-primary" id="secret-ok-btn">くすっと笑って閉じる</button>
        </div>
      </div>
    `, true);
    elOverlay.querySelector("#secret-ok-btn").onclick = () => {
      window.Sound.tap();
      closeOverlay();
    };
  }

  // 隠しネタ：同じ県に3回連続✕すると恨み節が届く
  function buildGrudgeLine(pref) {
    const name = state.player.name || "きみ";
    const special = {
      kyoto: `「3回も素通りしはるなんて、${name}はんはずいぶんお忙しいんどすなぁ…（もうぶぶ漬けも出しませんえ）」`,
      osaka: `「おい${name}！ 3連続✕ってどういうこっちゃねん！ こっちは渾身のボケ待機しとったんやぞ！」`,
      tokyo: `「へぇ、東京を3回連続でスルーするんだ？ なかなか見る目ある…いや、ちょっと悔しいかな。」`,
      saitama: `「また✕かよ！『どうせ何もないんでしょ』って顔に書いてあったぞ、${name}さん…！」`,
      tottori: `「ただでさえ人口少ないのに、${name}さんまで3回連続で✕するなんて…砂丘で体育座りしとくわ…」`,
      shimane: `「3回も✕されただわね…出雲の神様にこっそり言いつけておこうかな…」`,
      hokkaido: `「3連続パスとは度胸あるっしょ、${name}さん！ 広い心で許すけど、次はないべさ！」`,
      kagawa: `「3回もスルーするなんて、うどんのコシが抜けるくらいショックやけん…」`,
      okinawa: `「3回連続✕はさすがにうちなータイムでも傷つくさぁ〜、${name}さん…」`
    };
    if (special[pref.id]) return special[pref.id];
    const gobiHint = pref.gobi ? `（${pref.gobi.split("／")[0]}）` : "";
    return `「ねえ${name}さん、私に3回連続で✕したよね？ 画面の向こうでちゃんと数えてるんだからね…！${gobiHint}」`;
  }

  function showPassGrudgeModal(pref) {
    window.Sound.jealousy();
    triggerShake();
    openOverlay(`
      <div class="modal-card jealousy-modal">
        <div class="modal-kicker" style="background:var(--danger-soft);color:#b72838;">🥚 隠しネタ：3連続✕の恨み節！</div>
        <h2 class="modal-title">${esc(pref.name)}から<br>恨み節が届きました</h2>
        <div class="modal-avatars">
          ${window.Avatar.renderPrefAvatar(pref, { size: 84, mood: "pout" })}
        </div>
        <div class="quote-box">${esc(buildGrudgeLine(pref))}</div>
        <p class="modal-sub" style="margin-bottom:8px;">
          ※ ${esc(pref.name)}のプロフィールを3回続けてスルーすると届きます。次は優しくしてあげてね。
        </p>
        <div class="modal-actions">
          <button type="button" class="btn-primary" id="grudge-ok-btn">ごめんなさい…</button>
        </div>
      </div>
    `, true);
    elOverlay.querySelector("#grudge-ok-btn").onclick = () => {
      window.Sound.tap();
      closeOverlay();
    };
  }

  // 隠しネタ：東京にいいねすると「マッチ待ち 12,000,000人」の順番待ちになる
  function showTokyoQueueModal(pref, card, secretNote) {
    window.Sound.message();
    openOverlay(`
      <div class="modal-card secret-modal">
        <div class="modal-kicker" style="background:var(--gold-soft);color:#8a5600;">🥚 隠しネタ：首都の洗礼</div>
        <h2 class="modal-title">東京都 マッチング順番待ち</h2>
        <div class="modal-avatars">
          ${window.Avatar.renderPrefAvatar(pref, { size: 78, mood: "normal" })}
        </div>
        <div class="tokyo-queue-box">
          <div class="tokyo-queue-label">ただいま大変混み合っております</div>
          <div class="tokyo-queue-num" id="tokyo-q-num">マッチ待ち 12,000,000人</div>
          <div class="tokyo-queue-eta" id="tokyo-q-eta">予想待ち時間：約38年4ヶ月</div>
          <div class="tokyo-queue-bar"><div class="tokyo-queue-bar-fill" id="tokyo-q-fill"></div></div>
        </div>
        <p class="modal-sub" id="tokyo-q-sub" style="margin-bottom:8px;">
          ※ 東京は人気すぎて常に大行列です（⭐スーパーいいねなら優先レーンで並ばず突撃できます）。
        </p>
        <div class="modal-actions">
          <button type="button" class="btn-primary" id="tokyo-q-wait">このまま並んで待つ（気合）</button>
          <button type="button" class="btn-secondary" id="tokyo-q-leave">諦めて列を離れる</button>
        </div>
      </div>
    `);

    const waitBtn = elOverlay.querySelector("#tokyo-q-wait");
    const leaveBtn = elOverlay.querySelector("#tokyo-q-leave");

    waitBtn.onclick = () => {
      waitBtn.disabled = true;
      leaveBtn.disabled = true;
      window.Sound.tap();
      const numEl = elOverlay.querySelector("#tokyo-q-num");
      const etaEl = elOverlay.querySelector("#tokyo-q-eta");
      const fillEl = elOverlay.querySelector("#tokyo-q-fill");
      const subEl = elOverlay.querySelector("#tokyo-q-sub");
      if (numEl) numEl.textContent = "マッチ待ち 11,999,999人";
      if (etaEl) etaEl.textContent = "1人進んだ！（残り 約38年4ヶ月）";
      if (fillEl) fillEl.style.width = "4%";
      if (subEl) subEl.textContent = "満員電車並みの待機列に揉まれています…";

      setTimeout(() => {
        closeOverlay();
        const tokyoNote = secretNote || {
          kicker: "🥚 隠しネタ：奇跡のキャンセル枠！",
          title: "12,000,000人待ちを突破！",
          text: "奇跡的に前の11,999,999人が全員終電を逃したため、あなたの順番が回ってきました！"
        };
        finishLikeOutcome(pref, card, false, tokyoNote, "満員電車並みの待機列から押し出されました…（残り11,999,999人）");
      }, 520);
    };

    leaveBtn.onclick = () => {
      window.Sound.miss();
      closeOverlay();
      state.deck.shift();
      isSwipingCard = false;
      saveState();
      render();
      showToast("🏙️ 東京都：12,000,000人の行列からそっと離脱しました…", "miss", 2600);
    };
  }

  function triggerCardDecision(action) {
    if (isSwipingCard) return;
    const deck = getAvailableDeck();
    if (!deck.length) return;
    const pref = PREF_MAP[deck[0]];
    const card = elTabContent.querySelector("#top-swipe-card");
    if (!card || !pref) return;

    // いいね系は同時マッチ上限チェック
    if ((action === "like" || action === "super") && Object.keys(state.matches).length >= MAX_MATCHES) {
      window.Sound.miss();
      card.classList.add("animating");
      card.style.transform = "translate3d(0, 0, 0) rotate(0deg)";
      const sl = card.querySelector("#stamp-like");
      if (sl) sl.style.opacity = "0";
      showToast(`同時マッチは最大${MAX_MATCHES}県まで！トーク画面から今の相手と仲良くしてね`, "coral");
      return;
    }

    isSwipingCard = true;

    if (action === "pass") {
      card.classList.add("animating");
      window.Sound.swipePass();
      const sp = card.querySelector("#stamp-pass");
      if (sp) sp.style.opacity = "1";
      card.style.transform = "translate3d(-440px, 34px, 0) rotate(-22deg)";
      card.style.opacity = "0";

      // 同じ県に3回連続✕で恨み節（隠しネタ）
      state.passStreak[pref.id] = (state.passStreak[pref.id] || 0) + 1;
      let grudgePref = null;
      if (state.passStreak[pref.id] >= 3) {
        state.passStreak[pref.id] = 0;
        grudgePref = pref;
      }

      setTimeout(() => {
        state.deck.shift();
        isSwipingCard = false;
        saveState();
        render();
        if (grudgePref) {
          showPassGrudgeModal(grudgePref);
        }
      }, 280);
      return;
    }

    const isSuper = action === "super";
    const secretNote = checkLikeSecret(pref, isSuper);
    state.passStreak[pref.id] = 0;
    state.lastLikedPrefId = pref.id;

    // 隠しネタ：東京に通常いいねすると「マッチ待ち 12,000,000人」の順番待ち
    if (!isSuper && pref.id === "tokyo") {
      card.classList.remove("dragging");
      card.style.transform = "translate3d(0, 0, 0) rotate(0deg)";
      const sl = card.querySelector("#stamp-like");
      if (sl) sl.style.opacity = "0";
      showTokyoQueueModal(pref, card, secretNote);
      return;
    }

    finishLikeOutcome(pref, card, isSuper, secretNote);
  }

  function finishLikeOutcome(pref, card, isSuper, secretNote = null, customRejectMsg = null) {
    const prob = calcMatchProb(pref, isSuper);
    const matched = Math.random() <= prob;

    if (matched) {
      card.classList.add("animating");
      if (isSuper) {
        window.Sound.superLike();
        const ss = card.querySelector("#stamp-super");
        if (ss) ss.style.opacity = "1";
        card.style.transform = "translate3d(0, -460px, 0) scale(1.04)";
        card.style.opacity = "0";
      } else {
        window.Sound.swipeLike();
        const sl = card.querySelector("#stamp-like");
        if (sl) sl.style.opacity = "1";
        card.style.transform = "translate3d(440px, 34px, 0) rotate(22deg)";
        card.style.opacity = "0";
      }

      setTimeout(() => {
        state.deck.shift();
        if (isSuper) state.superLikeUsedToday = true;
        createMatch(pref, isSuper);
        isSwipingCard = false;
        saveState();
        render();
        showMatchOverlay(pref, isSuper, secretNote);
      }, 280);
    } else {
      // 断られたときの「既読スルーされました」しょんぼり演出
      const msg = customRejectMsg || pick(COMMON.rejects);
      window.Sound.miss();

      card.classList.remove("dragging", "animating");
      card.style.transform = "";
      card.style.opacity = "";

      const sl = card.querySelector("#stamp-like");
      const sp = card.querySelector("#stamp-pass");
      const ss = card.querySelector("#stamp-super");
      const sm = card.querySelector("#stamp-miss");
      if (sl) sl.style.opacity = "0";
      if (sp) sp.style.opacity = "0";
      if (ss) ss.style.opacity = "0";
      if (sm) {
        sm.textContent = getRejectStampLabel(msg);
        sm.style.opacity = "1";
      }

      // カード上のアバターをむっ顔にし、しょんぼり字幕を付けて下に沈んでいく
      const heroAvatar = card.querySelector(".card-hero .pref-avatar");
      if (heroAvatar) {
        heroAvatar.outerHTML = window.Avatar.renderPrefAvatar(pref, { size: 84, mood: "pout" });
      }
      const cap = document.createElement("div");
      cap.className = "reject-caption";
      cap.textContent = `${pref.name}：${msg}`;
      card.appendChild(cap);

      void card.offsetWidth;
      card.classList.add("rejected-droop");

      setTimeout(() => {
        state.deck.shift();
        if (isSuper) state.superLikeUsedToday = true;
        isSwipingCard = false;
        saveState();
        render();
        if (secretNote && !customRejectMsg) {
          showSecretModal(secretNote, pref, msg);
        } else {
          showToast(`💔 ${pref.name}：${msg}`, "miss", 2800);
        }
      }, 640);
    }
  }

  function createMatch(pref, isSuper = false) {
    if (state.matches[pref.id]) return state.matches[pref.id];
    const startAff = isSuper ? 22 : 10;
    const greeting = formatHello(pref, isSuper);

    state.matches[pref.id] = {
      id: pref.id,
      affection: startAff,
      moodOverride: null,
      nicknameUnlocked: false,
      messages: [
        { from: "sys", text: `Day ${state.day} — ${pref.name}とマッチしました！`, sysType: "good" },
        { from: "them", text: greeting }
      ],
      usedPrefTopics: [],
      usedCommonTopics: [],
      pendingTopic: null,
      unread: false,
      matchedDay: state.day
    };
    markZukan(pref.id, "met");
    saveState();
    return state.matches[pref.id];
  }

  function showMatchOverlay(pref, isSuper, secretNote = null) {
    window.Sound.match();
    const helloPreview = formatHello(pref, isSuper);
    openOverlay(`
      ${buildParticlesHtml("hearts")}
      <div class="modal-card match-modal">
        <div class="modal-kicker">${isSuper ? "⭐ スーパーマッチ成立！" : "💘 マッチ成立！"}</div>
        <h2 class="modal-title">マッチしました！<br>（${esc(pref.name)}と）</h2>
        <div class="modal-avatars">
          ${window.Avatar.renderPlayerAvatar(state.player.name, 78)}
          <span class="modal-heart-bridge">♥</span>
          ${window.Avatar.renderPrefAvatar(pref, { size: 84, mood: "love" })}
        </div>
        <div class="quote-box" style="font-size:12.5px;">「${esc(helloPreview)}」</div>
        ${secretNote ? `
          <div class="secret-banner">
            <strong>${esc(secretNote.kicker)}</strong>
            ${esc(secretNote.text)}
          </div>
        ` : ""}
        <div class="modal-actions">
          <button type="button" class="btn-primary" id="match-go-talk">すぐトークする</button>
          <button type="button" class="btn-secondary" id="match-keep-swipe">さがすを続ける</button>
        </div>
      </div>
    `);

    elOverlay.querySelector("#match-go-talk").onclick = () => {
      window.Sound.tap();
      closeOverlay();
      state.tab = "talk";
      state.activeChatId = pref.id;
      saveState();
      render();
    };
    elOverlay.querySelector("#match-keep-swipe").onclick = () => {
      window.Sound.tap();
      closeOverlay();
    };
  }

  // ---------- 4. トーク（マッチ一覧・チャット） ----------
  function renderTalkTab() {
    if (state.activeChatId && state.matches[state.activeChatId]) {
      renderChatRoom(state.activeChatId);
      return;
    }

    const list = Object.values(state.matches).sort((a, b) => {
      if (a.unread !== b.unread) return a.unread ? -1 : 1;
      return b.affection - a.affection;
    });

    if (!list.length) {
      elTabContent.innerHTML = `
        <div class="empty-state">
          <div class="empty-emoji">💬</div>
          <h3 class="empty-title">まだマッチした県がいません</h3>
          <p class="empty-desc">「さがす」タブで気になる都道府県に「いいね！」を送ってみましょう。</p>
          <button type="button" class="btn-primary" id="talk-go-discover">都道府県をさがす</button>
        </div>
      `;
      elTabContent.querySelector("#talk-go-discover").onclick = () => {
        window.Sound.tap();
        state.tab = "discover";
        saveState();
        render();
      };
      return;
    }

    elTabContent.innerHTML = `
      <div class="list-view">
        <div class="section-heading">
          <h2>マッチ中の都道府県</h2>
          <span>${list.length} / ${MAX_MATCHES}県</span>
        </div>
        ${list.map((m) => {
          const pref = PREF_MAP[m.id];
          const lastMsg = m.messages[m.messages.length - 1];
          const mood = m.moodOverride || window.Avatar.moodFromAffection(m.affection);
          return `
            <button type="button" class="match-row ${m.unread ? "has-unread" : ""}" data-id="${esc(m.id)}">
              ${window.Avatar.renderPrefAvatar(pref, { size: 58, mood })}
              <div class="match-row-body">
                <div class="match-row-top">
                  <span class="match-row-name">
                    ${esc(pref.name)}
                    ${m.unread ? `<span class="unread-dot">新着</span>` : ""}
                  </span>
                  <span class="match-row-aff">♥ ${m.affection}</span>
                </div>
                <div class="match-row-preview">${esc(lastMsg ? lastMsg.text : "")}</div>
                <div class="aff-bar"><div class="aff-bar-fill" style="width:${clamp(m.affection, 0, 100)}%"></div></div>
              </div>
            </button>
          `;
        }).join("")}
      </div>
    `;

    elTabContent.querySelectorAll(".match-row").forEach((row) => {
      row.onclick = () => {
        window.Sound.tap();
        state.activeChatId = row.dataset.id;
        saveState();
        render();
      };
    });
  }

  function renderChatRoom(prefId) {
    const pref = PREF_MAP[prefId];
    const m = state.matches[prefId];
    if (!pref || !m) {
      state.activeChatId = null;
      renderTalkTab();
      return;
    }

    if (m.unread) {
      m.unread = false;
      saveState();
      renderTabBar();
    }

    const canPropose = !state.finished && (m.affection >= 80 || state.day >= MAX_DAYS);
    const mood = m.moodOverride || window.Avatar.moodFromAffection(m.affection);

    elTabContent.innerHTML = `
      <div class="chat-room">
        <div class="chat-topbar">
          <button type="button" class="chat-back-btn" id="chat-back" aria-label="一覧へ戻る">←</button>
          ${window.Avatar.renderPrefAvatar(pref, { size: 42, mood })}
          <div class="chat-peer-info">
            <div class="chat-peer-name">
              <span>${esc(pref.name)}</span>
            </div>
            <div class="chat-peer-sub">
              <span>♥ ${m.affection}</span>
              <span class="chat-peer-bar"><span style="width:${clamp(m.affection, 0, 100)}%"></span></span>
              <span>${esc(getAffectionLabel(m.affection))}</span>
            </div>
          </div>
          ${canPropose ? `<button type="button" class="chat-propose-btn" id="chat-propose">💍プロポーズ</button>` : ""}
          <button type="button" class="chat-more-btn" id="chat-unmatch" title="マッチ解除">整理</button>
        </div>

        <div class="chat-messages" id="chat-messages">
          ${m.messages.map((msg) => {
            if (msg.from === "sys") {
              return `
                <div class="msg-row sys">
                  <div class="msg-sys-pill ${esc(msg.sysType || "")}">${esc(msg.text)}</div>
                </div>
              `;
            }
            if (msg.from === "me") {
              return `
                <div class="msg-row me">
                  <div class="msg-bubble">${esc(msg.text)}</div>
                </div>
              `;
            }
            const deltaHtml = typeof msg.delta === "number"
              ? `<span class="delta-tag ${msg.delta >= 0 ? "up" : "down"}">${msg.delta >= 0 ? `+${msg.delta}` : msg.delta}</span>`
              : "";
            return `
              <div class="msg-row them">
                ${window.Avatar.renderPrefAvatar(pref, { size: 32, mood: msg.mood || mood })}
                <div class="msg-bubble">${esc(msg.text)}${deltaHtml}</div>
              </div>
            `;
          }).join("")}
        </div>

        <div class="chat-composer" id="chat-composer">
          ${renderChatComposerHtml(pref, m)}
        </div>
      </div>
    `;

    // 最下部へスクロール
    const msgBox = elTabContent.querySelector("#chat-messages");
    msgBox.scrollTop = msgBox.scrollHeight;

    elTabContent.querySelector("#chat-back").onclick = () => {
      window.Sound.tap();
      state.activeChatId = null;
      saveState();
      render();
    };

    const proposeBtn = elTabContent.querySelector("#chat-propose");
    if (proposeBtn) {
      proposeBtn.onclick = () => {
        window.Sound.tap();
        showProposeConfirmModal(pref);
      };
    }

    elTabContent.querySelector("#chat-unmatch").onclick = () => {
      window.Sound.tap();
      showUnmatchConfirmModal(pref);
    };

    const startBtn = elTabContent.querySelector("#btn-start-topic");
    if (startBtn) {
      startBtn.onclick = () => {
        if (state.finished) return;
        if (state.ap < 1) {
          showToast("今日の行動ポイントがありません！次の日へ進もう");
          return;
        }
        initiateTopicForMatch(m, false);
        window.Sound.message();
        saveState();
        render();
      };
    }

    elTabContent.querySelectorAll(".choice-btn").forEach((btn) => {
      btn.onclick = () => {
        const idx = Number(btn.dataset.choice);
        handleTopicChoice(pref, m, idx);
      };
    });
  }

  function renderChatComposerHtml(pref, m) {
    if (state.finished) {
      return `<div class="msg-sys-pill">この周回の婚活は終了しています</div>`;
    }

    if (m.pendingTopic && m.pendingTopic.topic) {
      if (state.ap < 1) {
        return `
          <div style="text-align:center;">
            <div class="msg-sys-pill" style="margin-bottom:8px;">返信には行動ポイントが1必要です（上の「次の日へ」で回復）</div>
          </div>
        `;
      }
      return `
        <div class="choice-list">
          ${m.pendingTopic.topic.choices.map((c, idx) => `
            <button type="button" class="choice-btn" data-choice="${idx}">
              ${esc(c.t)}
            </button>
          `).join("")}
        </div>
      `;
    }

    return `
      <button type="button" class="btn-primary" id="btn-start-topic" ${state.ap < 1 ? "disabled" : ""}>
        💬 ${esc(pref.name)}に話題をふる（行動 1）
      </button>
    `;
  }

  function getCallName(m) {
    const base = state.player.name || "きみ";
    if (m.nicknameUnlocked) {
      return `${base}っち`;
    }
    return `${base}さん`;
  }

  function initiateTopicForMatch(m, proactive) {
    const pref = PREF_MAP[m.id];
    if (!pref) return;

    // 県固有の未使用話題を優先し、なくなったら共通話題を使用
    let chosen = null;
    const availPref = pref.topics
      .map((t, i) => ({ t, i }))
      .filter(({ i }) => !m.usedPrefTopics.includes(i));

    if (availPref.length > 0) {
      const picked = pick(availPref);
      m.usedPrefTopics.push(picked.i);
      chosen = picked.t;
    } else {
      let availCommon = COMMON.topics
        .map((t, i) => ({ t, i }))
        .filter(({ i }) => !m.usedCommonTopics.includes(i));
      if (!availCommon.length) {
        m.usedCommonTopics = [];
        availCommon = COMMON.topics.map((t, i) => ({ t, i }));
      }
      const picked = pick(availCommon);
      m.usedCommonTopics.push(picked.i);
      chosen = picked.t;
    }

    const prefix = proactive ? `ねえ${getCallName(m)}！ ` : "";
    m.pendingTopic = { topic: chosen };
    m.messages.push({
      from: "them",
      text: `${prefix}${chosen.q}`,
      mood: window.Avatar.moodFromAffection(m.affection)
    });
    if (proactive) {
      m.unread = true;
    }
  }

  function handleTopicChoice(pref, m, choiceIdx) {
    if (!m.pendingTopic || !m.pendingTopic.topic) return;
    if (state.ap < 1) {
      showToast("行動ポイントが足りません！");
      return;
    }

    const choice = m.pendingTopic.topic.choices[choiceIdx];
    if (!choice) return;

    state.ap = Math.max(0, state.ap - 1);
    m.pendingTopic = null;

    // 自分の返答を追加
    m.messages.push({ from: "me", text: choice.t });

    // 好感度計算と表情決定
    const prevAff = m.affection;
    m.affection = clamp(m.affection + choice.d, 0, 100);
    let reactMood = window.Avatar.moodFromAffection(m.affection);

    if (choice.d <= -15) {
      reactMood = "pout";
      m.moodOverride = "pout";
      window.Sound.bad();
      triggerShake();
    } else if (choice.d < 0) {
      reactMood = "pout";
      m.moodOverride = "pout";
      window.Sound.miss();
    } else if (choice.d >= 12) {
      reactMood = m.affection >= 55 ? "love" : "happy";
      m.moodOverride = null;
      window.Sound.good();
    } else {
      m.moodOverride = null;
      window.Sound.message();
    }

    m.messages.push({
      from: "them",
      text: choice.r,
      delta: choice.d,
      mood: reactMood
    });

    // 地雷メッセージ
    if (choice.d <= -15) {
      m.messages.push({
        from: "sys",
        text: "⚠️ 地雷を踏みました…（ブロックされかけた）",
        sysType: "danger"
      });
    }

    // 好感度30達成でデート解禁のお知らせ
    if (prevAff < 30 && m.affection >= 30) {
      m.messages.push({
        from: "sys",
        text: `✨ ${pref.name}とのデートが解禁されました！`,
        sysType: "good"
      });
    }

    // 好感度50達成で呼び方が変わる演出
    if (!m.nicknameUnlocked && m.affection >= 50) {
      m.nicknameUnlocked = true;
      m.messages.push({
        from: "sys",
        text: `💕 距離が縮まり、${pref.name}からの呼び方が「${getCallName(m)}」に変わった！`,
        sysType: "good"
      });
    }

    // 好感度80達成でプロポーズ解禁のお知らせ
    if (prevAff < 80 && m.affection >= 80) {
      m.messages.push({
        from: "sys",
        text: `💍 好感度80突破！${pref.name}にプロポーズできるようになりました！`,
        sysType: "good"
      });
    }

    saveState();
    render();

    // 隣県やきもち判定（良い反応のあと）
    if (choice.d > 0) {
      maybeTriggerJealousy(pref.id, false);
    }
  }

  function showUnmatchConfirmModal(pref) {
    openOverlay(`
      <div class="modal-card">
        <div class="modal-kicker">マッチ整理</div>
        <h2 class="modal-title">${esc(pref.name)}とお別れしますか？</h2>
        <p class="modal-sub">
          マッチ枠を1つ空けられます（好感度とトーク履歴はリセットされますが、図鑑の記録は残ります）。
        </p>
        <div class="modal-actions">
          <button type="button" class="btn-primary" id="confirm-unmatch-yes">お別れする</button>
          <button type="button" class="btn-secondary" id="confirm-unmatch-no">やっぱりやめる</button>
        </div>
      </div>
    `, true);

    elOverlay.querySelector("#confirm-unmatch-yes").onclick = () => {
      window.Sound.swipePass();
      delete state.matches[pref.id];
      if (state.activeChatId === pref.id) state.activeChatId = null;
      if (state.selectedDatePrefId === pref.id) state.selectedDatePrefId = null;
      closeOverlay();
      saveState();
      render();
      showToast(`${pref.name}とのマッチを解除しました`);
    };
    elOverlay.querySelector("#confirm-unmatch-no").onclick = () => closeOverlay();
  }

  // ---------- 5. デート＆プレゼント ----------
  function renderDateTab() {
    const matches = Object.values(state.matches).sort((a, b) => b.affection - a.affection);

    if (!matches.length) {
      elTabContent.innerHTML = `
        <div class="empty-state">
          <div class="empty-emoji">🎡</div>
          <h3 class="empty-title">デートする相手がいません</h3>
          <p class="empty-desc">まずは「さがす」でマッチして、トークで好感度を30以上に上げよう！</p>
          <button type="button" class="btn-primary" id="date-go-discover">都道府県をさがす</button>
        </div>
      `;
      elTabContent.querySelector("#date-go-discover").onclick = () => {
        window.Sound.tap();
        state.tab = "discover";
        saveState();
        render();
      };
      return;
    }

    if (!state.selectedDatePrefId || !state.matches[state.selectedDatePrefId]) {
      state.selectedDatePrefId = matches[0].id;
    }
    const activeMatch = state.matches[state.selectedDatePrefId];
    const pref = PREF_MAP[activeMatch.id];
    const unlocked = activeMatch.affection >= 30;
    const canPropose = !state.finished && (activeMatch.affection >= 80 || state.day >= MAX_DAYS);

    elTabContent.innerHTML = `
      <div class="date-view">
        <div class="section-heading">
          <h2>デート相手をえらぶ</h2>
          <span>好感度30以上で解禁</span>
        </div>

        <div class="partner-strip">
          ${matches.map((m) => {
            const p = PREF_MAP[m.id];
            const isSel = m.id === pref.id;
            const isLocked = m.affection < 30;
            const mood = m.moodOverride || window.Avatar.moodFromAffection(m.affection);
            return `
              <button type="button" class="partner-chip ${isSel ? "active" : ""} ${isLocked ? "locked" : ""}" data-id="${esc(m.id)}">
                ${window.Avatar.renderPrefAvatar(p, { size: 46, mood })}
                <span class="partner-chip-name">${esc(p.name)}</span>
                <span class="partner-chip-aff">${isLocked ? `🔒 ${m.affection}/30` : `♥ ${m.affection}`}</span>
              </button>
            `;
          }).join("")}
        </div>

        <div class="panel-card">
          <h3 class="panel-title">
            <span>📍 ${esc(pref.name)}の名所デート</span>
            <small>行動 2 消費・名産品ゲット</small>
          </h3>
          ${!unlocked ? `
            <div style="text-align:center;padding:10px 4px;">
              <p class="modal-sub" style="margin-bottom:12px;">
                ${esc(pref.name)}とのデートは<strong>好感度30以上</strong>で解禁されます！<br>
                （現在：♥ ${activeMatch.affection} / 30）
              </p>
              <button type="button" class="btn-secondary" id="date-go-talk">💬 トークで仲良くなる</button>
            </div>
          ` : `
            <div class="spot-list">
              ${pref.spots.map((spot, idx) => `
                <button type="button" class="spot-btn" data-spot="${idx}" ${state.ap < 2 || state.finished ? "disabled" : ""}>
                  <div>
                    <div class="spot-name">${esc(spot.name)}</div>
                    <div class="spot-sub">${esc(pref.name)}の名所へお出かけ</div>
                  </div>
                  <span class="spot-cost">行動2</span>
                </button>
              `).join("")}
            </div>
            ${state.ap < 2 && !state.finished ? `
              <div style="margin-top:8px;font-size:11.5px;color:var(--ink-muted);text-align:center;font-weight:700;">
                ※ 残り行動ポイントが足りません（現在 ${state.ap} / 必要 2）
              </div>
            ` : ""}
          `}
        </div>

        <div class="panel-card">
          <h3 class="panel-title">
            <span>🎁 ${esc(pref.name)}にプレゼントを渡す</span>
            <small>所持品 ${state.inventory.length}個</small>
          </h3>
          ${state.inventory.length === 0 ? `
            <div style="font-size:12px;color:var(--ink-sub);line-height:1.5;text-align:center;padding:8px 4px;">
              まだ名産品を持っていません。<br>
              デートに行くと、その県の名産品が手に入ります！
            </div>
          ` : `
            <div class="gift-grid">
              ${state.inventory.map((item) => `
                <button type="button" class="gift-item" data-uid="${esc(item.uid)}" ${state.finished ? "disabled" : ""}>
                  <span class="gift-name">🎁 ${esc(item.name)}</span>
                  <span class="gift-origin">${esc(item.fromName)}の名産</span>
                </button>
              `).join("")}
            </div>
          `}
        </div>

        ${canPropose ? `
          <button type="button" class="btn-primary" id="date-propose-btn">
            💍 ${esc(pref.name)}にプロポーズする
          </button>
        ` : ""}
      </div>
    `;

    elTabContent.querySelectorAll(".partner-chip").forEach((chip) => {
      chip.onclick = () => {
        window.Sound.tap();
        state.selectedDatePrefId = chip.dataset.id;
        saveState();
        renderDateTab();
      };
    });

    const goTalk = elTabContent.querySelector("#date-go-talk");
    if (goTalk) {
      goTalk.onclick = () => {
        window.Sound.tap();
        state.tab = "talk";
        state.activeChatId = pref.id;
        saveState();
        render();
      };
    }

    elTabContent.querySelectorAll(".spot-btn").forEach((btn) => {
      btn.onclick = () => {
        const idx = Number(btn.dataset.spot);
        goOnDate(pref, activeMatch, idx);
      };
    });

    elTabContent.querySelectorAll(".gift-item").forEach((btn) => {
      btn.onclick = () => givePresent(pref, activeMatch, btn.dataset.uid);
    });

    const propBtn = elTabContent.querySelector("#date-propose-btn");
    if (propBtn) {
      propBtn.onclick = () => {
        window.Sound.tap();
        showProposeConfirmModal(pref);
      };
    }
  }

  function goOnDate(pref, m, spotIdx) {
    if (state.ap < 2 || state.finished) return;
    const spot = pref.spots[spotIdx] || pref.spots[0];
    state.ap = Math.max(0, state.ap - 2);

    // ハプニング（県固有50% / 汎用50%）
    const usePrefHapp = pref.happenings.length > 0 && Math.random() < 0.55;
    const rawHapp = usePrefHapp ? pick(pref.happenings) : pick(COMMON.happenings);
    const happText = typeof rawHapp === "string" ? rawHapp : (rawHapp.text || rawHapp.msg || "小さなハプニングがあった！");

    const delta = 14 + Math.floor(Math.random() * 6);
    const prevAff = m.affection;
    m.affection = clamp(m.affection + delta, 0, 100);
    m.moodOverride = null;

    // その県の名産品を1つ獲得
    const giftName = pick(pref.products);
    state.inventory.push({
      uid: `g_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: giftName,
      fromId: pref.id,
      fromName: pref.name
    });

    m.messages.push({
      from: "sys",
      text: `📍 「${spot.name}」でデートした！（好感度 +${delta} ／ ${giftName}を入手）`,
      sysType: "good"
    });
    if (prevAff < 80 && m.affection >= 80) {
      m.messages.push({
        from: "sys",
        text: `💍 好感度80突破！${pref.name}にプロポーズできます！`,
        sysType: "good"
      });
    }

    window.Sound.date();
    saveState();
    render();

    openOverlay(`
      <div class="modal-card match-modal">
        <div class="modal-kicker">📍 デート記録（${esc(pref.name)}）</div>
        <h2 class="modal-title">${esc(spot.name)}</h2>
        <div class="modal-avatars">
          ${window.Avatar.renderPrefAvatar(pref, { size: 84, mood: m.affection >= 70 ? "love" : "happy" })}
        </div>
        <div class="story-box">${esc(spot.text)}</div>
        <div class="quote-box" style="text-align:left;font-size:12px;">
          🌀 ハプニング：${esc(happText)}
        </div>
        <div style="display:flex;justify-content:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
          <span class="chip coral">♥ 好感度 +${delta}（現在 ${m.affection}）</span>
          <span class="chip gold">🎁 名産品「${esc(giftName)}」GET！</span>
        </div>
        <div class="modal-actions">
          <button type="button" class="btn-primary" id="date-modal-ok">楽しかった！</button>
        </div>
      </div>
    `);

    elOverlay.querySelector("#date-modal-ok").onclick = () => {
      window.Sound.tap();
      closeOverlay();
      maybeTriggerJealousy(pref.id, false);
    };
  }

  function givePresent(pref, m, uid) {
    const idx = state.inventory.findIndex((it) => it.uid === uid);
    if (idx < 0) return;
    const item = state.inventory.splice(idx, 1)[0];

    const rivals = getRivals(pref);
    const isRivalGift = rivals.includes(item.fromId) || rivals.some((rid) => PREF_MAP[rid] && PREF_MAP[rid].products.includes(item.name));
    const isOwnGift = item.fromId === pref.id || pref.products.includes(item.name);
    const isFavGift = isFavoriteGift(pref, item.name);

    let title = "";
    let reaction = "";
    let delta = 8;
    let mood = "happy";
    let cardClass = "match-modal";

    if (isRivalGift) {
      title = "大炎上！！🔥";
      reaction = `「……ちょっと待って。よりによって${item.fromName}の『${item.name}』を私に渡すの！？ 信じられない！」`;
      delta = -20;
      mood = "pout";
      cardClass = "jealousy-modal";
      m.moodOverride = "pout";
      window.Sound.bad();
      triggerShake();
    } else if (isOwnGift) {
      title = "……それ、うちのやつ";
      reaction = `「えっと、ありがとう…でも『${item.name}』って、思いっきりうちの名産なんだけどな…」`;
      delta = 2;
      mood = "normal";
      cardClass = "";
      window.Sound.miss();
    } else if (isFavGift) {
      title = "大好物で大喜び！💖";
      reaction = `「うそっ、${item.name}！？ 私の大好物なの覚えててくれたの！？ めっちゃ嬉しい！！」`;
      delta = 18;
      mood = "love";
      m.moodOverride = null;
      window.Sound.match();
    } else {
      title = "プレゼント大成功！🎁";
      reaction = `「わあ、${item.fromName}の『${item.name}』だ！ わざわざありがとう、大切に食べるね！」`;
      delta = 8;
      mood = "happy";
      m.moodOverride = null;
      window.Sound.good();
    }

    m.affection = clamp(m.affection + delta, 0, 100);
    m.messages.push({
      from: "sys",
      text: `🎁 「${item.name}」をプレゼント → ${title}（好感度 ${delta >= 0 ? `+${delta}` : delta}）`,
      sysType: delta < 0 ? "danger" : "good"
    });

    saveState();
    render();

    openOverlay(`
      <div class="modal-card ${cardClass}">
        <div class="modal-kicker">🎁 プレゼント結果</div>
        <h2 class="modal-title">${esc(title)}</h2>
        <div class="modal-avatars">
          ${window.Avatar.renderPrefAvatar(pref, { size: 84, mood })}
        </div>
        <div class="quote-box">${esc(reaction)}</div>
        <div style="margin-bottom:6px;">
          <span class="chip ${delta >= 0 ? "coral" : "danger"}">
            ♥ 好感度 ${delta >= 0 ? `+${delta}` : delta}（現在 ${m.affection}）
          </span>
        </div>
        <div class="modal-actions">
          <button type="button" class="btn-primary" id="gift-ok-btn">とじる</button>
        </div>
      </div>
    `);
    elOverlay.querySelector("#gift-ok-btn").onclick = () => {
      window.Sound.tap();
      closeOverlay();
    };
  }

  // ---------- 6. やきもちイベント ----------
  function maybeTriggerJealousy(targetPrefId, force) {
    if (state.finished) return false;
    const targetPref = PREF_MAP[targetPrefId];
    if (!targetPref) return false;

    const allOtherMatches = Object.values(state.matches).filter((m) => m.id !== targetPrefId);
    if (!allOtherMatches.length) return false;

    // 隣県同士で、かつ向こうも好感度25以上ならやきもち発動候補
    let neighborMatches = allOtherMatches.filter((m) => {
      const p = PREF_MAP[m.id];
      const isNeighbor = p.neighbors.includes(targetPrefId) || targetPref.neighbors.includes(p.id);
      return isNeighbor && (force || m.affection >= 25);
    });

    // デバッグ強制発生時は隣県がいなくても別のマッチ相手で発火できるようにする
    if (force && !neighborMatches.length) {
      neighborMatches = allOtherMatches;
    }

    if (!neighborMatches.length) return false;
    if (!force && (state.jealousyCountToday >= 1 || Math.random() > 0.42)) return false;

    const jealousMatch = pick(neighborMatches);
    const jealousPref = PREF_MAP[jealousMatch.id];
    const targetMatch = state.matches[targetPrefId];
    state.jealousyCountToday++;
    jealousMatch.moodOverride = "pout";

    window.Sound.jealousy();
    triggerShake();

    openOverlay(`
      <div class="modal-card jealousy-modal">
        <div class="modal-kicker" style="background:var(--danger-soft);color:#b72838;">⚡ 隣県やきもちイベント！</div>
        <h2 class="modal-title">${esc(jealousPref.name)}が気づいた！</h2>
        <div class="modal-avatars">
          ${window.Avatar.renderPrefAvatar(jealousPref, { size: 84, mood: "pout" })}
        </div>
        <div class="quote-box">
          「ねえ${esc(getCallName(jealousMatch))}、さっき${esc(targetPref.name)}と仲良くしてたでしょ？ 隣県なんだから丸見えなんだけど！」
        </div>
        <div class="modal-actions">
          <button type="button" class="choice-btn" id="jeal-1">「${esc(jealousPref.name)}が一番だよ！」</button>
          <button type="button" class="choice-btn" id="jeal-2">「ただの隣県づきあいだって！」</button>
          <button type="button" class="choice-btn" id="jeal-3">「二股じゃない、広域連携です」</button>
        </div>
      </div>
    `);

    const resolve = (dSelf, dTarget, msg) => {
      jealousMatch.affection = clamp(jealousMatch.affection + dSelf, 0, 100);
      if (targetMatch && dTarget) {
        targetMatch.affection = clamp(targetMatch.affection + dTarget, 0, 100);
      }
      if (dSelf > 0) {
        jealousMatch.moodOverride = null;
        window.Sound.good();
      } else {
        window.Sound.bad();
      }
      jealousMatch.messages.push({
        from: "sys",
        text: `⚡ やきもちイベント：${msg}`,
        sysType: dSelf < 0 ? "danger" : "good"
      });
      closeOverlay();
      saveState();
      render();
      showToast(msg, dSelf < 0 ? "coral" : "");
    };

    elOverlay.querySelector("#jeal-1").onclick = () =>
      resolve(10, -4, `${jealousPref.name}は照れて許してくれた（♥+10 / ${targetPref.name} -4）`);
    elOverlay.querySelector("#jeal-2").onclick = () =>
      resolve(2, 0, `${jealousPref.name}「ふーん…まあ、ほどほどにしてよね」（♥+2）`);
    elOverlay.querySelector("#jeal-3").onclick = () =>
      resolve(-12, 0, `${jealousPref.name}「政治家みたいな言い訳しないで！」（♥-12）`);

    return true;
  }

  // ---------- 7. プロポーズ・結婚・独身エンディング ----------
  function calcProposeRate(pref, m) {
    let compat = 0;
    if (likesMatches(pref, state.player.favType)) compat += 0.12;
    if (state.player.homeId === pref.id || pref.neighbors.includes(state.player.homeId)) compat += 0.08;
    if (getRivals(pref).includes(state.player.homeId)) compat -= 0.08;

    let rate;
    if (m.affection >= 80) {
      rate = 0.62 + ((m.affection - 80) / 20) * 0.30 + compat;
    } else {
      rate = (m.affection / 100) * 0.52 + compat;
    }
    return clamp(rate, 0.05, 0.98);
  }

  function showProposeConfirmModal(pref) {
    const m = state.matches[pref.id];
    if (!m) return;
    const rate = calcProposeRate(pref, m);
    const hint = rate >= 0.8 ? "かなり脈あり！✨" : (rate >= 0.55 ? "いい勝負かも…！" : "大逆転にかけてみる？");

    openOverlay(`
      <div class="modal-card marriage-modal">
        <div class="modal-kicker">💍 プロポーズ</div>
        <h2 class="modal-title">${esc(pref.name)}に<br>プロポーズしますか？</h2>
        <div class="modal-avatars">
          ${window.Avatar.renderPlayerAvatar(state.player.name, 70)}
          <span class="modal-heart-bridge">💍</span>
          ${window.Avatar.renderPrefAvatar(pref, { size: 78, mood: window.Avatar.moodFromAffection(m.affection) })}
        </div>
        <p class="modal-sub">
          現在の好感度：<strong>♥ ${m.affection}</strong> ／ 雰囲気：<strong>${hint}</strong><br>
          断られても他の都道府県と続けることができます。
        </p>
        <div class="modal-actions">
          <button type="button" class="btn-primary" id="propose-go">💍 「結婚してください！」</button>
          <button type="button" class="btn-secondary" id="propose-cancel">もう少し仲良くなってから</button>
        </div>
      </div>
    `, true);

    elOverlay.querySelector("#propose-go").onclick = () => executePropose(pref, m, rate);
    elOverlay.querySelector("#propose-cancel").onclick = () => {
      window.Sound.tap();
      closeOverlay();
    };
  }

  function executePropose(pref, m, rate) {
    const success = Math.random() <= rate;
    if (success) {
      markZukan(pref.id, "married", {
        met: true,
        partnerName: state.player.name,
        marriedDay: state.day
      });
      state.finished = { type: "married", prefId: pref.id };
      saveState();
      render();
      showMarriageEnding(pref);
    } else {
      window.Sound.sad();
      markZukan(pref.id, "rejected", { met: true });
      m.affection = clamp(m.affection - 10, 0, 100);
      m.moodOverride = "pout";
      m.messages.push({
        from: "sys",
        text: `💔 プロポーズを断られてしまった…（好感度 -10）`,
        sysType: "danger"
      });
      saveState();
      render();

      openOverlay(`
        <div class="modal-card single-modal">
          <div class="modal-kicker" style="background:#ece8f0;color:#5a5263;">💔 プロポーズ失敗…</div>
          <h2 class="modal-title">${esc(pref.name)}に<br>ふられてしまった</h2>
          <div class="modal-avatars">
            ${window.Avatar.renderPrefAvatar(pref, { size: 84, mood: "pout" })}
          </div>
          <div class="quote-box">「${esc(pref.no)}」</div>
          <p class="modal-sub">
            図鑑に「ふられた」が記録されました。<br>
            まだ諦めずに好感度を上げるか、他県とのご縁を探そう！
          </p>
          <div class="modal-actions">
            <button type="button" class="btn-primary" id="reject-ok">前を向いて続ける</button>
          </div>
        </div>
      `);
      elOverlay.querySelector("#reject-ok").onclick = () => {
        window.Sound.tap();
        closeOverlay();
      };
    }
  }

  function showMarriageEnding(pref, fromZukan = false) {
    if (!fromZukan) window.Sound.fanfare();
    const rec = zukan[pref.id] || {};
    const partnerName = fromZukan ? (rec.partnerName || state.player.name || "あなた") : state.player.name;

    openOverlay(`
      ${buildParticlesHtml("confetti")}
      <div class="modal-card marriage-modal">
        <div class="modal-kicker" style="background:var(--gold-soft);color:#936200;">🎊 HAPPY WEDDING 🎊</div>
        <h2 class="modal-title">${esc(partnerName)} ＆ ${esc(pref.name)}<br>結婚しました！</h2>
        <div class="modal-avatars">
          ${window.Avatar.renderPlayerAvatar(partnerName, 74)}
          <span class="modal-heart-bridge">💍</span>
          ${window.Avatar.renderPrefAvatar(pref, { size: 82, mood: "love" })}
        </div>
        <div class="quote-box">「${esc(pref.yes)}」</div>
        <div class="story-box">${esc(pref.ending)}</div>
        <div style="font-size:15px;font-weight:900;color:var(--coral-deep);margin:4px 0 10px;">
          ✨ 末永くお幸せに ✨
        </div>
        <div class="modal-actions">
          ${fromZukan ? `
            <button type="button" class="btn-primary" id="end-close">図鑑にもどる</button>
          ` : `
            <button type="button" class="btn-primary" id="end-zukan">📖 図鑑を見る</button>
            <button type="button" class="btn-secondary" id="end-newlife">🌱 新しい人生をはじめる</button>
          `}
        </div>
      </div>
    `, fromZukan);

    if (fromZukan) {
      elOverlay.querySelector("#end-close").onclick = () => closeOverlay();
    } else {
      elOverlay.querySelector("#end-zukan").onclick = () => {
        window.Sound.tap();
        closeOverlay();
        state.tab = "zukan";
        saveState();
        render();
      };
      elOverlay.querySelector("#end-newlife").onclick = () => {
        window.Sound.tap();
        closeOverlay();
        resetPlaythrough();
      };
    }
  }

  function showSingleEnding() {
    window.Sound.sad();
    zukan.__singleEndings = Number(zukan.__singleEndings || 0) + 1;
    saveZukan();
    const se = COMMON.singleEnding;
    // 出会った県・マッチした県から最大4県選んで「いい人止まり」コメントを並べる
    const pool = PREFS.filter((p) => state.matches[p.id] || (zukan[p.id] && zukan[p.id].met));
    const speakers = shuffle(pool.length ? pool : PREFS).slice(0, Math.min(4, PREFS.length));

    openOverlay(`
      <div class="modal-card single-modal">
        <div class="modal-kicker" style="background:#ece8f0;color:#5a5263;">🌙 30日経過 — 独身エンディング</div>
        <h2 class="modal-title">${esc(se.title)}</h2>
        <p class="modal-sub" style="margin-bottom:8px;">${esc(se.subtitle || "")}</p>
        <div class="story-box">${esc(se.text)}</div>
        <div class="single-quotes">
          ${speakers.map((p, i) => `
            <div class="single-quote-item">
              ${window.Avatar.renderPrefAvatar(p, { size: 36, mood: "normal" })}
              <div>
                <strong>${esc(p.name)}</strong>：${esc(se.quotes[i % se.quotes.length])}
              </div>
            </div>
          `).join("")}
        </div>
        <div class="modal-actions">
          <button type="button" class="btn-primary" id="single-newlife">🌱 新しい人生をはじめる</button>
          <button type="button" class="btn-secondary" id="single-zukan">📖 図鑑を見る</button>
        </div>
      </div>
    `);

    elOverlay.querySelector("#single-newlife").onclick = () => {
      window.Sound.tap();
      closeOverlay();
      resetPlaythrough();
    };
    elOverlay.querySelector("#single-zukan").onclick = () => {
      window.Sound.tap();
      closeOverlay();
      state.tab = "zukan";
      saveState();
      render();
    };
  }

  // ---------- 8. 図鑑 ----------
  function renderZukanTab() {
    const stats = getZukanStats();
    const title = getCurrentTitle();
    const goalTotal = stats.total >= 47 ? 47 : stats.total;

    const filteredPrefs = PREFS.filter((p) => {
      const rec = zukan[p.id];
      if (zukanFilter === "met") return Boolean(rec && rec.met);
      if (zukanFilter === "married") return Boolean(rec && rec.married);
      return true;
    });

    elTabContent.innerHTML = `
      <div class="zukan-view">
        <div class="zukan-hero">
          <div class="zukan-title-badge">🏆 現在の称号</div>
          <h2 class="zukan-rank-name">${esc(title)}</h2>
          <div class="zukan-stats">
            <div class="zukan-stat">
              <strong>${stats.met} / ${goalTotal}</strong>
              <span>出会った</span>
            </div>
            <div class="zukan-stat">
              <strong>${stats.married} / ${goalTotal}</strong>
              <span>結婚した</span>
            </div>
            <div class="zukan-stat">
              <strong>${stats.rejected}</strong>
              <span>ふられた</span>
            </div>
          </div>
        </div>

        <div class="section-heading">
          <h2>都道府県コレクション</h2>
          <span>結婚済タップで文章を再読</span>
        </div>

        <div class="zukan-filters">
          <button type="button" class="filter-pill ${zukanFilter === "all" ? "active" : ""}" data-filter="all">すべて (${stats.total})</button>
          <button type="button" class="filter-pill ${zukanFilter === "met" ? "active" : ""}" data-filter="met">出会った (${stats.met})</button>
          <button type="button" class="filter-pill ${zukanFilter === "married" ? "active" : ""}" data-filter="married">💍結婚 (${stats.married})</button>
        </div>

        ${filteredPrefs.length === 0 ? `
          <div class="empty-state" style="padding:20px 10px;">
            <p class="empty-desc" style="margin:0;">この条件に一致する都道府県はまだありません。</p>
          </div>
        ` : `
          <div class="zukan-grid">
            ${filteredPrefs.map((p) => {
              const rec = zukan[p.id] || { met: false, married: false, rejected: false };
              const cls = rec.married ? "married" : (rec.met ? "" : "unmet");
              const mood = rec.married ? "love" : (rec.rejected ? "pout" : "normal");
              return `
                <button type="button" class="zukan-tile ${cls}" data-id="${esc(p.id)}">
                  ${window.Avatar.renderPrefAvatar(p, { size: 54, mood, silhouette: !rec.met })}
                  <div class="zukan-tile-name">${rec.met ? esc(p.name) : "？？？"}</div>
                  <div class="zukan-tile-stamps">
                    ${rec.married ? `<span class="stamp-mini married">💍結婚</span>` : ""}
                    ${!rec.married && rec.met ? `<span class="stamp-mini met">済</span>` : ""}
                    ${rec.rejected ? `<span class="stamp-mini rejected">💔</span>` : ""}
                  </div>
                </button>
              `;
            }).join("")}
          </div>
        `}
      </div>
    `;

    elTabContent.querySelectorAll(".filter-pill").forEach((pill) => {
      pill.onclick = () => {
        window.Sound.tap();
        zukanFilter = pill.dataset.filter;
        renderZukanTab();
      };
    });

    elTabContent.querySelectorAll(".zukan-tile").forEach((tile) => {
      tile.onclick = () => {
        const pref = PREF_MAP[tile.dataset.id];
        const rec = zukan[pref.id];
        if (!rec || !rec.met) {
          window.Sound.tap();
          showToast("まだ出会っていない都道府県です！");
          return;
        }
        window.Sound.tap();
        if (rec.married) {
          showMarriageEnding(pref, true);
        } else {
          openOverlay(`
            <div class="modal-card">
              <div class="modal-kicker">📖 図鑑プロフィール</div>
              <h2 class="modal-title">${esc(pref.name)}（${esc(pref.kana)}）</h2>
              <div class="modal-avatars">
                ${window.Avatar.renderPrefAvatar(pref, { size: 84, mood: rec.rejected ? "pout" : "happy" })}
              </div>
              <div class="story-box">${esc(pref.bio)}</div>
              <p class="modal-sub" style="margin-bottom:8px;">
                ${rec.rejected ? "💔 一度ふられた記録あり。<br>" : ""}
                結婚エンディングを見ると、ここで新生活エピソードを読み返せます！
              </p>
              <div class="modal-actions">
                <button type="button" class="btn-primary" id="zukan-close">とじる</button>
              </div>
            </div>
          `, true);
          elOverlay.querySelector("#zukan-close").onclick = () => closeOverlay();
        }
      };
    });
  }

  // ---------- 9. 設定・リセット ----------
  function showSettingsModal() {
    openOverlay(`
      <div class="modal-card">
        <div class="modal-kicker">⚙️ 設定・プロフィール</div>
        <h2 class="modal-title">${esc(state.player.name)}さんの記録</h2>
        <div class="story-box" style="margin-bottom:10px;">
          <div>出身：<strong>${esc(getHomeLabel(state.player.homeId))}</strong></div>
          <div>好きなタイプ：<strong>${esc(state.player.favType)}</strong></div>
          <div>現在：<strong>Day ${state.day} / ${MAX_DAYS}</strong>（行動 ${state.ap}/${MAX_AP}）</div>
          <div>所持名産品：<strong>${state.inventory.length}個</strong></div>
        </div>
        <div class="modal-actions">
          ${!state.finished && state.day < MAX_DAYS ? `
            <button type="button" class="btn-secondary" id="set-sleep-btn">🌙 今日は寝て次の日へ進む</button>
          ` : ""}
          <button type="button" class="btn-primary" id="set-reset-btn">🌱 新しい人生をはじめる（図鑑は残す）</button>
          <a class="top-back-link" href="../../" style="justify-content:center;padding:8px;">← おやすみコーディングのトップへ戻る</a>
          <button type="button" class="btn-ghost" id="set-close-btn">とじる</button>
        </div>
      </div>
    `, true);

    const sleepBtn = elOverlay.querySelector("#set-sleep-btn");
    if (sleepBtn) {
      sleepBtn.onclick = () => {
        closeOverlay();
        advanceDay();
      };
    }

    elOverlay.querySelector("#set-reset-btn").onclick = () => {
      window.Sound.tap();
      closeOverlay();
      resetPlaythrough();
    };

    elOverlay.querySelector("#set-close-btn").onclick = () => closeOverlay();
  }

  function resetPlaythrough() {
    // 図鑑（ZUKAN_KEY）は残したまま現在の周回をリセット
    const prevName = state.player.name;
    const prevHome = state.player.homeId;
    const prevFav = state.player.favType;
    state = createFreshState();
    regDraft = { name: prevName, homeId: prevHome, favType: prevFav };
    saveState();
    render();
    showToast("新しい人生をスタートします（図鑑の記録はそのまま！）");
  }

  // ---------- 10. ?debug デバッグモード ----------
  function renderDebugBar() {
    if (!isDebugMode()) {
      elDebugBar.hidden = true;
      return;
    }

    elDebugBar.hidden = false;
    if (!debugOpen) {
      elDebugBar.className = "debug-toggle-pill";
      elDebugBar.innerHTML = `<button type="button" id="dbg-open" style="color:inherit;font-weight:800;">🛠️ DEBUG</button>`;
      elDebugBar.querySelector("#dbg-open").onclick = () => {
        debugOpen = true;
        renderDebugBar();
      };
      return;
    }

    elDebugBar.className = "debug-bar";
    elDebugBar.innerHTML = `
      <div class="debug-head">
        <span>🛠️ DEBUG（?debug） Day ${state.day}/${MAX_DAYS} AP:${state.ap}</span>
        <button type="button" id="dbg-close" style="color:#fff8ef;font-size:11px;">たたむ</button>
      </div>
      <div class="debug-btns">
        <button type="button" class="debug-btn" data-dbg="day1">+1日</button>
        <button type="button" class="debug-btn" data-dbg="day5">+5日</button>
        <button type="button" class="debug-btn" data-dbg="day30">Day30へ</button>
        <button type="button" class="debug-btn" data-dbg="ap">AP全回復</button>
        <button type="button" class="debug-btn" data-dbg="match">強制マッチ</button>
        <button type="button" class="debug-btn" data-dbg="aff30">好感度+30</button>
        <button type="button" class="debug-btn" data-dbg="aff90">好感度95</button>
        <button type="button" class="debug-btn" data-dbg="gifts">名産品GET</button>
        <button type="button" class="debug-btn" data-dbg="jealous">やきもち</button>
        <button type="button" class="debug-btn" data-dbg="single">独身END</button>
      </div>
    `;

    elDebugBar.querySelector("#dbg-close").onclick = () => {
      debugOpen = false;
      renderDebugBar();
    };

    elDebugBar.querySelectorAll(".debug-btn").forEach((btn) => {
      btn.onclick = () => runDebugAction(btn.dataset.dbg);
    });
  }

  function runDebugAction(cmd) {
    if (!state.registered) {
      state.registered = true;
      state.player = { name: regDraft.name || "デバッグ太郎", homeId: regDraft.homeId || "saitama", favType: regDraft.favType };
    }
    if (cmd === "day1") {
      advanceDay(1);
      return;
    }
    if (cmd === "day5") {
      advanceDay(5);
      return;
    }
    if (cmd === "day30") {
      state.finished = null;
      state.day = MAX_DAYS;
      state.ap = MAX_AP;
      saveState();
      render();
      showToast("DEBUG: Day 30 に移動しました", "gold");
      return;
    }
    if (cmd === "ap") {
      state.ap = MAX_AP;
      state.superLikeUsedToday = false;
      saveState();
      render();
      showToast("DEBUG: 行動ポイント全回復");
      return;
    }
    if (cmd === "match") {
      const next = PREFS.find((p) => !state.matches[p.id]);
      if (next && Object.keys(state.matches).length < MAX_MATCHES) {
        createMatch(next, false);
        state.deck = state.deck.filter((id) => id !== next.id);
        saveState();
        render();
        showToast(`DEBUG: ${next.name}と強制マッチ！`, "coral");
      } else {
        showToast("DEBUG: これ以上マッチできません");
      }
      return;
    }
    if (cmd === "aff30" || cmd === "aff90") {
      Object.values(state.matches).forEach((m) => {
        m.affection = cmd === "aff90" ? 95 : clamp(m.affection + 30, 0, 100);
        if (m.affection >= 50) m.nicknameUnlocked = true;
      });
      saveState();
      render();
      showToast(`DEBUG: 全マッチの好感度を更新しました`);
      return;
    }
    if (cmd === "gifts") {
      PREFS.slice(0, 3).forEach((p) => {
        state.inventory.push({
          uid: `dbg_${p.id}_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          name: p.products[0],
          fromId: p.id,
          fromName: p.name
        });
        if (p.favorite) {
          state.inventory.push({
            uid: `dbg_fav_${p.id}_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
            name: Array.isArray(p.favorite) ? p.favorite[0] : p.favorite,
            fromId: "special",
            fromName: "ご当地市場"
          });
        }
      });
      saveState();
      render();
      showToast("DEBUG: 名産品・大好物を追加しました");
      return;
    }
    if (cmd === "jealous") {
      const ids = Object.keys(state.matches);
      if (ids.length < 2) {
        showToast("DEBUG: 先に2県以上とマッチしてください");
        return;
      }
      maybeTriggerJealousy(ids[0], true);
      return;
    }
    if (cmd === "single") {
      state.day = MAX_DAYS;
      state.finished = { type: "single" };
      saveState();
      render();
      showSingleEnding();
    }
  }

  // ---------- 起動 ----------
  render();
})();
