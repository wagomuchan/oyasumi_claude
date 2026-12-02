// ==========================================================
// 第1夜「47マッチ」v2 ゲーム本体（game.js）
// 昭和観光ポスター×リソグラフ調 UI・絵を主役にした全面刷新
// 登録・スワイプ（判定中＆不成立理由）・トーク・紙芝居デート・
// おみやげ袋＆飛行演出・結婚式7幕＆失恋・図鑑＆アルバム・?debug
// ==========================================================
(function () {
  "use strict";

  const SAVE_KEY = "match47_save_v1";
  const ZUKAN_KEY = "match47_zukan_v1";
  const ALBUM_KEY = "match47_album_v2";
  const MAX_DAYS = 30;
  const MAX_AP = 3;
  const MAX_MATCHES = 5;

  const FAV_TYPES = [
    { id: "海がある", label: "海がある", emoji: "🌊" },
    { id: "雪が降る", label: "雪が降る", emoji: "❄️" },
    { id: "都会", label: "都会", emoji: "🏙️" },
    { id: "田舎", label: "田舎", emoji: "🌾" },
    { id: "ご飯がおいしい", label: "ご飯がおいしい", emoji: "🍚" }
  ];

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

  // ---------- データ正規化 ----------
  const RAW_PREFS = Array.isArray(window.PREFS) ? window.PREFS : [];
  const PREFS = RAW_PREFS.map((p, idx) => ({
    id: p.id || `pref_${idx}`,
    name: p.name || `県${idx + 1}`,
    kana: p.kana || "",
    color: p.color || "#ef6a55",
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

  const EXTRAS = window.V2_EXTRAS || { prefs: {}, travelRemarks: {}, dateHappenings: [], prefHappeningChoicePairs: [], productEmoji: {} };

  function getPrefExtra(prefId) {
    return (EXTRAS.prefs && EXTRAS.prefs[prefId]) || {};
  }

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
    if (typeof rawSingle === "string") single.text = rawSingle;
    else if (Array.isArray(rawSingle)) single.quotes = rawSingle;
    else if (rawSingle && typeof rawSingle === "object") {
      if (rawSingle.title) single.title = rawSingle.title;
      if (rawSingle.subtitle) single.subtitle = rawSingle.subtitle;
      if (rawSingle.text || rawSingle.body || rawSingle.ending) single.text = rawSingle.text || rawSingle.body || rawSingle.ending;
      if (Array.isArray(rawSingle.quotes || rawSingle.lines || rawSingle.messages)) {
        single.quotes = rawSingle.quotes || rawSingle.lines || rawSingle.messages;
      }
    }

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

  function formatLikesText(pref) {
    if (!pref) return "";
    return Array.isArray(pref.likes) ? pref.likes.join("・") : String(pref.likes || "");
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

  function getRelationStage(aff) {
    if (aff >= 80) return "結婚を意識中 💍";
    if (aff >= 60) return "両想い ♥";
    if (aff >= 30) return "デートOK 🚃";
    if (aff >= 15) return "いい感じ ♪";
    return "知り合い";
  }

  function formatTodayStamp() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}.${m}.${day}`;
  }

  function isDebugMode() {
    try {
      const params = new URLSearchParams(window.location.search);
      return params.has("debug");
    } catch (_) {
      return window.location.search.includes("debug");
    }
  }

  // ---------- 永続化 ----------
  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return parsed != null ? parsed : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function saveJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (_) {}
  }

  function createFreshState() {
    return {
      registered: false,
      player: {
        name: "",
        homeId: "saitama",
        favType: "ご飯がおいしい"
      },
      day: 1,
      ap: MAX_AP,
      superLikeUsedToday: false,
      tab: "discover",
      activeChatId: null,
      selectedDatePrefId: null,
      dateSubTab: "spots",
      zukanSubTab: "collection",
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
  if (!zukan || typeof zukan !== "object" || Array.isArray(zukan)) zukan = {};
  let album = loadJson(ALBUM_KEY, []);
  if (!Array.isArray(album)) album = [];
  let state = loadState();
  let debugOpen = false;
  let debugForceOutcome = null; // null | "win" | "lose"
  let zukanFilter = "all";
  let toastTimer = null;
  let isSwipingCard = false;
  let isChatTyping = false;
  let activeSwipeOutcome = null; // { prefId, isSuper, matched, breakdown, secretNote, nopeLine }
  let regDraft = {
    name: state.player.name || "",
    homeId: state.player.homeId || "saitama",
    favType: state.player.favType || FAV_TYPES[0].id
  };

  function loadState() {
    const saved = loadJson(SAVE_KEY, null);
    if (!saved || typeof saved !== "object") return createFreshState();
    const fresh = createFreshState();
    const merged = Object.assign(fresh, saved);
    merged.deck = (Array.isArray(merged.deck) ? merged.deck : []).filter((id) => PREF_MAP[id]);
    const validMatches = {};
    if (merged.matches && typeof merged.matches === "object") {
      Object.keys(merged.matches).forEach((id) => {
        if (PREF_MAP[id]) validMatches[id] = merged.matches[id];
      });
    }
    merged.matches = validMatches;
    if (merged.activeChatId && !validMatches[merged.activeChatId]) merged.activeChatId = null;
    if (merged.selectedDatePrefId && !validMatches[merged.selectedDatePrefId]) merged.selectedDatePrefId = null;
    if (!merged.passStreak || typeof merged.passStreak !== "object") merged.passStreak = {};
    if (!Array.isArray(merged.seenSecrets)) merged.seenSecrets = [];
    if (!Array.isArray(merged.inventory)) merged.inventory = [];
    return merged;
  }

  function saveState() { saveJson(SAVE_KEY, state); }
  function saveZukan() { saveJson(ZUKAN_KEY, zukan); }
  function saveAlbum() { saveJson(ALBUM_KEY, album); }

  function addAlbumPhoto(entry) {
    album.unshift(Object.assign({
      id: `ph_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      dateLabel: `Day ${state.day} · ${formatTodayStamp()}`
    }, entry));
    if (album.length > 120) album.length = 120;
    saveAlbum();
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
    if (stats.total >= 47 && stats.married >= 47) return "日本と結婚した人";
    const counts = { met: stats.met, married: stats.married, rejected: stats.rejected, single: singleCount };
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
        <path d="M12 20.4s-6.8-4.3-8.6-8.3C1.9 8.7 3.7 5 7.2 5c2 0 3.5 1.1 4.8 2.7C13.3 6.1 14.8 5 16.8 5c3.5 0 5.3 3.7 3.8 7.1-1.8 4-8.6 8.3-8.6 8.3Z" fill="#f6ecd9"/>
        <circle cx="9.2" cy="10.8" r="1.2" fill="#2f3e6b"/>
        <circle cx="14.8" cy="10.8" r="1.2" fill="#2f3e6b"/>
        <line x1="10.4" y1="13.8" x2="13.6" y2="13.8" stroke="#2f3e6b" stroke-width="1.6" stroke-linecap="round"/>
      </svg>
    </span>
  `;

  function iconSound(muted) {
    if (muted) {
      return `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H2v6h4l5 4V5Z"/><path d="m22 9-6 6"/><path d="m16 9 6 6"/></svg>`;
    }
    return `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H2v6h4l5 4V5Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.8 5.5a9.2 9.2 0 0 1 0 13"/></svg>`;
  }

  function iconGear() {
    return `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3h.1a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8v.1a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/></svg>`;
  }

  // ---------- 演出ヘルパー ----------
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
      div.style.transition = "opacity 0.22s ease, transform 0.22s ease";
      div.style.opacity = "0";
      div.style.transform = "translateY(-8px)";
      setTimeout(() => { if (div.parentNode) div.remove(); }, 230);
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
      ? ["●", "◆", "■", "▲", "♥", "💍", "🎊"]
      : ["♥", "♡", "●", "◆"];
    const colors = ["#ef6a55", "#e3a83a", "#6f9f72", "#2f3e6b"];
    let html = `<div class="fx-layer" aria-hidden="true">`;
    for (let i = 0; i < 20; i++) {
      const left = (i * 5 + Math.random() * 4) % 96;
      const dur = (2.8 + Math.random() * 2.2).toFixed(2);
      const delay = (-Math.random() * 2.8).toFixed(2);
      const size = 14 + Math.floor(Math.random() * 12);
      const color = colors[i % colors.length];
      html += `<span class="fx-particle" style="left:${left}%;font-size:${size}px;color:${color};animation-duration:${dur}s;animation-delay:${delay}s;">${pick(items)}</span>`;
    }
    html += `</div>`;
    return html;
  }

  function buildHeartSprayHtml() {
    let html = `<div class="fx-layer" aria-hidden="true">`;
    for (let i = 0; i < 14; i++) {
      const left = 14 + (i * 5.4) % 72;
      const delay = (i * 0.05).toFixed(2);
      html += `<span class="fx-burst-heart" style="left:${left}%;animation-delay:${delay}s;">♥</span>`;
    }
    html += `</div>`;
    return html;
  }

  function openOverlay(html, closable = false, isKamishibai = false) {
    clearToasts();
    if (isDebugMode() && debugOpen) {
      debugOpen = false;
      renderDebugBar();
    }
    elOverlay.classList.toggle("is-kamishibai", Boolean(isKamishibai));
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
    elOverlay.classList.remove("is-kamishibai");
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
    // 絵が入っている香川を中央に据えつつ他2県も並べる
    const paradePrefs = [];
    const kagawa = PREF_MAP["kagawa"];
    const others = PREFS.filter((p) => p.id !== "kagawa");
    if (others[0]) paradePrefs.push(others[0]);
    if (kagawa) paradePrefs.push(kagawa);
    else if (others[1]) paradePrefs.push(others[1]);
    if (others[1] && kagawa) paradePrefs.push(others[1]);
    else if (others[2]) paradePrefs.push(others[2]);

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

      <div class="reg-hero screen-enter">
        <div class="reg-poster-kicker">日本列島お見合い案内所</div>
        <div class="reg-logo-wrap">
          ${LOGO_SVG}
          <div class="brand-title"><span>47</span>マッチ</div>
        </div>
        <p class="reg-tagline">運命の都道府県、見つけよう（30日間婚活ツアー）</p>
        <div class="reg-mini-parade">
          ${paradePrefs.map((p, i) => `
            <div class="reg-parade-item ${i === 1 ? "featured" : ""}">
              ${window.Art.renderCharaArt(p, { className: "reg-parade-art", svgSize: i === 1 ? 68 : 54, mood: i === 1 ? "love" : "happy" })}
              <span class="reg-parade-label">${esc(p.name)}</span>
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
                <span>${t.emoji}</span>
                <span>${esc(t.label)}</span>
              </button>
            `).join("")}
          </div>
        </div>

        <button type="submit" class="btn-primary">登録して運命をさがす →</button>

        ${window.__USING_SAMPLE_PREFS ? `
          <div class="reg-sample-note">テスト用データ（3県）で動作中</div>
        ` : ""}
      </form>

      ${stats.met > 0 || album.length > 0 ? `
        <div class="reg-zukan-pill">
          これまでの記録：出会った ${stats.met}県 ／ 結婚 ${stats.married}県 ／ 写真 ${album.length}枚（称号：${esc(getCurrentTitle())}）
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
        homeId: homeSelect.value || "saitama",
        favType: regDraft.favType || FAV_TYPES[0].id
      };
      activeSwipeOutcome = null;
      saveState();
      render();
      showToast(`ようこそ ${name}さん！ 30日間の婚活ツアー出発！`, "coral");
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
        <span class="day-pill ${state.day >= MAX_DAYS ? "last-day" : ""}">
          Day <span class="big-num">${state.day}</span>/${MAX_DAYS}
        </span>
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
      if (state.finished.type === "married" && PREF_MAP[state.finished.prefId]) {
        const marriedPref = PREF_MAP[state.finished.prefId];
        elDayBanner.className = "day-banner newlywed";
        elDayBanner.innerHTML = `
          <span>${esc(marriedPref.name)}と新婚生活中 💍</span>
          <button type="button" class="day-banner-btn" id="banner-ending-btn">結婚記録を見る</button>
        `;
        elDayBanner.querySelector("#banner-ending-btn").onclick = () => {
          showMarriageRecordModal(marriedPref);
        };
      } else {
        elDayBanner.className = "day-banner gold";
        elDayBanner.innerHTML = `
          <span>🌙 30日間の婚活が終了しました</span>
          <button type="button" class="day-banner-btn" id="banner-ending-btn">結果を見る</button>
        `;
        elDayBanner.querySelector("#banner-ending-btn").onclick = () => showSingleEnding();
      }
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
    const invCount = state.inventory.length;
    const tabs = [
      {
        id: "discover",
        label: "さがす",
        icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M12 15.2s-3.3-2.1-4.1-4a2.4 2.4 0 0 1 4.1-2.2 2.4 2.4 0 0 1 4.1 2.2c-.8 1.9-4.1 4-4.1 4Z"/></svg>`
      },
      {
        id: "talk",
        label: "トーク",
        badge: unreadCount,
        icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5 8.6 8.6 0 0 1-3.8-.9L3 21l1.9-5.3A8.5 8.5 0 1 1 21 11.5Z"/></svg>`
      },
      {
        id: "date",
        label: "デート",
        badge: invCount > 0 ? invCount : 0,
        icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s-7-5.4-7-11a7 7 0 1 1 14 0c0 5.6-7 11-7 11Z"/><circle cx="12" cy="10" r="2.6"/></svg>`
      },
      {
        id: "zukan",
        label: "図鑑",
        icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v18H6.5A2.5 2.5 0 0 1 4 18.5v-13Z"/><path d="M4 18.5A2.5 2.5 0 0 1 6.5 16H20"/></svg>`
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
    const isChat = state.tab === "talk" && Boolean(state.activeChatId && state.matches[state.activeChatId]);
    elTabContent.classList.toggle("is-discover", state.tab === "discover");
    elTabContent.classList.toggle("is-chat", isChat);
    if (state.tab === "discover") renderDiscoverTab();
    else if (state.tab === "talk") renderTalkTab();
    else if (state.tab === "date") renderDateTab();
    else renderZukanTab();
  }

  // ---------- 日付進行 ----------
  function advanceDay(steps = 1) {
    if (state.finished) return;
    if (state.day >= MAX_DAYS) {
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

  // ---------- 3. さがす（スワイプ＆不成立の理由） ----------
  function getAvailableDeck() {
    state.deck = state.deck.filter((id) => PREF_MAP[id] && !state.matches[id]);
    return state.deck;
  }

  function refillDeck() {
    const unmatched = PREFS.filter((p) => !state.matches[p.id]).map((p) => p.id);
    state.deck = shuffle(unmatched);
    activeSwipeOutcome = null;
    saveState();
  }

  function renderDiscoverTab() {
    const deck = getAvailableDeck();
    const matchCount = Object.keys(state.matches).length;

    if (deck.length === 0) {
      const hasUnmatched = PREFS.some((p) => !state.matches[p.id]);
      elTabContent.innerHTML = `
        <div class="discover-view screen-enter">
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
    markZukan(topPref.id, "met");

    const showingOutcome = activeSwipeOutcome && activeSwipeOutcome.prefId === topPref.id;

    elTabContent.innerHTML = `
      <div class="discover-view screen-enter">
        <div class="discover-meta">
          <span>あと <strong>${deck.length}</strong>県とすれ違い中</span>
          <span class="match-slots">マッチ中 <strong>${matchCount}</strong> / ${MAX_MATCHES}</span>
        </div>

        <div class="card-stack" id="card-stack">
          ${nextPref && !showingOutcome ? buildPrefCardHtml(nextPref, true, null) : ""}
          ${buildPrefCardHtml(topPref, false, showingOutcome ? activeSwipeOutcome : null)}
        </div>

        ${showingOutcome ? "" : `
          <div class="swipe-controls">
            <button type="button" class="ctrl-btn pass" id="btn-pass" aria-label="パス">✕</button>
            <button type="button" class="ctrl-btn super" id="btn-super" aria-label="スーパーいいね" ${state.superLikeUsedToday ? "disabled" : ""}>
              ⭐
              <span class="super-count">${state.superLikeUsedToday ? "使用済" : "残り1"}</span>
            </button>
            <button type="button" class="ctrl-btn like" id="btn-like" aria-label="いいね">♡</button>
          </div>
        `}
      </div>
    `;

    if (showingOutcome) {
      const nextBtn = elTabContent.querySelector("#btn-reason-next");
      if (nextBtn) {
        nextBtn.onclick = () => advanceAfterSwipeOutcome();
      }
      return;
    }

    const topCard = elTabContent.querySelector("#top-swipe-card");
    bindSwipeGestures(topCard, topPref);

    elTabContent.querySelector("#btn-pass").onclick = () => triggerCardDecision("pass");
    elTabContent.querySelector("#btn-like").onclick = () => triggerCardDecision("like");
    elTabContent.querySelector("#btn-super").onclick = () => {
      if (state.superLikeUsedToday) return;
      triggerCardDecision("super");
    };
  }

  function buildPrefCardHtml(pref, isBack, outcome) {
    const homeId = state.player.homeId;
    const badges = [];
    if (likesMatches(pref, state.player.favType)) {
      badges.push(`<span class="chip coral">♥ タイプ一致</span>`);
    }
    if (homeId === pref.id) {
      badges.push(`<span class="chip gold">🏠 あなたの地元</span>`);
    } else if (pref.neighbors.includes(homeId)) {
      badges.push(`<span class="chip mint">📍 隣県</span>`);
    } else if (getRivals(pref).includes(homeId)) {
      badges.push(`<span class="chip danger">⚡ ライバル県</span>`);
    }
    if (zukan[pref.id] && zukan[pref.id].married) {
      badges.push(`<span class="chip gold">💍 結婚済</span>`);
    }

    const isMiss = outcome && !outcome.matched;
    const isWin = outcome && outcome.matched;

    return `
      <article class="swipe-card ${isBack ? "back-card" : ""} ${outcome ? "has-outcome" : ""}" ${isBack ? "" : 'id="top-swipe-card"'} style="--pref-color:${esc(pref.color)};">
        ${isBack ? "" : `
          <div class="swipe-stamp like" id="stamp-like">いいね！</div>
          <div class="swipe-stamp pass" id="stamp-pass">パス</div>
          <div class="swipe-stamp super" id="stamp-super">スーパーいいね！</div>
        `}

        <div class="card-art-wrap ${isMiss ? "is-monochrome" : ""}" id="card-art-wrap">
          <div class="card-accent-bar"></div>
          ${window.Art.renderCharaArt(pref, {
            className: "card-art-hero art-contain",
            svgSize: 128,
            mood: isMiss ? "pout" : (isWin ? "love" : "normal")
          })}

          ${isMiss ? `<div class="result-stamp-badge">マッチならず</div>` : ""}
          ${isWin ? `<div class="result-stamp-badge win">マッチ成立！</div>` : ""}
        </div>

        <div class="card-station-plate">
          <div class="card-station-stripe"></div>
          <div class="card-station-inner">
            <div>
              <div class="card-kana">${esc(pref.kana)}</div>
              <h2 class="card-name">${esc(pref.name)}</h2>
            </div>
            <span class="card-home">📍 ${esc(pref.home)}</span>
          </div>
        </div>

        <div class="card-lower" id="card-lower">
        ${outcome ? buildReasonPanelHtml(pref, outcome) : `
          <div class="card-body">
            <div class="card-badges">
              ${badges.join("") || `<span class="chip">${esc(pref.motif)} ${esc(formatLikesText(pref))}好き</span>`}
            </div>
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
                <div class="spec-val">${esc(formatLikesText(pref))}</div>
              </div>
            </div>
            <div class="ng-box">
              <span>⚠️</span>
              <span>苦手なもの：${esc(pref.ng)}</span>
            </div>
          </div>
        `}
        </div>
      </article>
    `;
  }

  function buildMatchBreakdown(pref, isSuper, matched, roll) {
    const typeHit = likesMatches(pref, state.player.favType);
    const homeId = state.player.homeId;
    const isSame = homeId === pref.id;
    const isNeighbor = !isSame && pref.neighbors.includes(homeId);
    const isRival = !isSame && getRivals(pref).includes(homeId);
    const prob = calcMatchProb(pref, isSuper);
    const pct = Math.round(prob * 100);

    const typeRow = {
      title: "タイプの相性",
      detail: `あなた：${state.player.favType} × 相手：${formatLikesText(pref)}`,
      mark: typeHit ? "◎ 相性バッチリ" : "△ すこしズレ",
      tone: typeHit ? "good" : "bad",
      width: typeHit ? 92 : 34
    };

    let homeRow;
    if (isSame) {
      homeRow = {
        title: "出身地の関係",
        detail: `どちらも${pref.name}！（地元愛ボーナス）`,
        mark: "◎ 地元愛 +18%",
        tone: "good",
        width: 96
      };
    } else if (isNeighbor) {
      homeRow = {
        title: "出身地の関係",
        detail: `${getHomeLabel(homeId)}と隣の県＝ちょっと有利`,
        mark: "○ 隣県 +10%",
        tone: "good",
        width: 76
      };
    } else if (isRival) {
      homeRow = {
        title: "出身地の関係",
        detail: `${getHomeLabel(homeId)}とはライバル県＝気まずい…`,
        mark: "△ ライバル -12%",
        tone: "bad",
        width: 24
      };
    } else {
      homeRow = {
        title: "出身地の関係",
        detail: `${getHomeLabel(homeId)}出身（ふつうの距離感）`,
        mark: "○ ふつう",
        tone: "ok",
        width: 55
      };
    }

    let moodRow;
    if (matched) {
      moodRow = {
        title: "相手の気分（運）",
        detail: isSuper ? "スーパーいいねにテンション爆上がり！" : "今日はノリノリでご機嫌だった！",
        mark: "◎ ノリノリ",
        tone: "good",
        width: 90
      };
    } else if (roll - prob < 0.12) {
      moodRow = {
        title: "相手の気分（運）",
        detail: "あと一歩だったけど、今日はちょっと気まぐれ…",
        mark: "△ あと少し",
        tone: "ok",
        width: 46
      };
    } else {
      moodRow = {
        title: "相手の気分（運）",
        detail: "今日はのり気じゃなかったみたい…",
        mark: "△ のり気なし",
        tone: "bad",
        width: 22
      };
    }

    const rows = [typeRow, homeRow, moodRow];
    if (isSuper) {
      rows.push({
        title: "スーパーいいね補正",
        detail: "1日1回の熱烈アプローチが効いた！",
        mark: "◎ +48%",
        tone: "good",
        width: 98
      });
    }

    return { pct, rows, matched };
  }

  function buildReasonPanelHtml(pref, outcome) {
    const bd = outcome.breakdown;
    const isWin = outcome.matched;
    return `
      <div class="reason-panel">
        <div class="reason-quote">
          <span class="reason-quote-who">${esc(pref.name)}からのひとこと</span>
          「${esc(outcome.quoteLine)}」
        </div>

        <div class="reason-gauges">
          ${bd.rows.map((r) => `
            <div class="reason-row">
              <div class="reason-row-head">
                <span class="reason-row-title">${esc(r.title)}</span>
                <span class="reason-row-mark ${r.tone}">${esc(r.mark)}</span>
              </div>
              <div class="reason-detail">${esc(r.detail)}</div>
              <div class="reason-bar">
                <div class="reason-bar-fill ${r.tone}" style="width:${r.width}%"></div>
              </div>
            </div>
          `).join("")}
        </div>

        <div class="reason-summary-ticket">
          <span>マッチ確率：<strong>${bd.pct}%</strong></span>
          <span class="reason-verdict ${isWin ? "win" : "lose"}">判定：${isWin ? "アタリ！" : "ハズレ"}</span>
        </div>
      </div>
      <div class="reason-footer">
        <button type="button" class="btn-primary" id="btn-reason-next">
          ${isWin ? "マッチ成立へすすむ ♥" : "次の県へ →"}
        </button>
      </div>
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
      if (isSwipingCard || activeSwipeOutcome || e.button > 0) return;
      startX = e.clientX;
      startY = e.clientY;
      curX = 0;
      curY = 0;
      tracking = true;
      horizontalLocked = false;
    });

    card.addEventListener("pointermove", (e) => {
      if (!tracking || isSwipingCard || activeSwipeOutcome) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;

      if (!horizontalLocked) {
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

      if (curX > 85) triggerCardDecision("like");
      else if (curX < -85) triggerCardDecision("pass");
      else {
        card.classList.add("animating");
        card.style.transform = "translate3d(0, 0, 0) rotate(0deg)";
        if (stampLike) stampLike.style.opacity = "0";
        if (stampPass) stampPass.style.opacity = "0";
        setTimeout(() => card.classList.remove("animating"), 260);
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

  // 隠しネタ判定（いいね・スーパーいいね時）
  function checkLikeSecret(pref, isSuper) {
    const prevId = state.lastLikedPrefId;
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
    if (pref.id === "tokyo" && isSuper) {
      return {
        kicker: "🥚 隠しネタ：東京VIP優先レーン！",
        title: "12,000,000人をごぼう抜き",
        text: "スーパーいいねの力で『東京都マッチ待ち 12,000,000人』の待機列をグリーン車レーンで一気に追い抜きました！",
        mood: "happy"
      };
    }
    if ((prevId === "saitama" && pref.id === "chiba") || (prevId === "chiba" && pref.id === "saitama")) {
      return {
        kicker: "🥚 隠しネタ：埼玉vs千葉 バチバチ通知！",
        title: "関東の平和が揺らいでいます",
        text: "「ちょっと待って、埼玉と千葉を続けて♡するとか正気！？ 海があるかないかで今すぐ決着つけようか！？」",
        mood: "pout"
      };
    }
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
      <div class="modal-card">
        <div class="modal-kicker" style="background:var(--mustard);color:var(--indigo-deep);">${esc(secret.kicker)}</div>
        <h2 class="modal-title">${esc(secret.title)}</h2>
        <div class="modal-avatars">
          ${window.Art.renderCharaArt(pref, { className: "modal-chara-art", svgSize: 80, mood: secret.mood || "pout" })}
        </div>
        <div class="quote-box">${esc(secret.text)}</div>
        ${extraMissMsg ? `<p class="modal-sub">※ なおマッチ判定は不成立（${esc(extraMissMsg)}）</p>` : ""}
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
        <div class="modal-kicker" style="background:var(--coral);color:var(--paper-light);">🥚 隠しネタ：3連続✕の恨み節！</div>
        <h2 class="modal-title">${esc(pref.name)}から<br>恨み節が届きました</h2>
        <div class="modal-avatars">
          ${window.Art.renderCharaArt(pref, { className: "modal-chara-art", svgSize: 80, mood: "pout" })}
        </div>
        <div class="quote-box">${esc(buildGrudgeLine(pref))}</div>
        <p class="modal-sub">※ 同じ県を3回続けてパスすると届きます。次は優しくしてあげてね。</p>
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

  function showTokyoQueueModal(pref, card, secretNote) {
    window.Sound.message();
    openOverlay(`
      <div class="modal-card">
        <div class="modal-kicker" style="background:var(--mustard);color:var(--indigo-deep);">🥚 隠しネタ：首都の洗礼</div>
        <h2 class="modal-title">東京都 マッチング順番待ち</h2>
        <div class="modal-avatars">
          ${window.Art.renderCharaArt(pref, { className: "modal-chara-art", svgSize: 78, mood: "normal" })}
        </div>
        <div class="tokyo-queue-box">
          <div class="tokyo-queue-label">ただいま大変混み合っております</div>
          <div class="tokyo-queue-num" id="tokyo-q-num">マッチ待ち 12,000,000人</div>
          <div class="tokyo-queue-eta" id="tokyo-q-eta">予想待ち時間：約38年4ヶ月</div>
          <div class="tokyo-queue-bar"><div class="tokyo-queue-bar-fill" id="tokyo-q-fill"></div></div>
        </div>
        <p class="modal-sub" id="tokyo-q-sub">※ 東京は人気すぎて常に大行列です（⭐スーパーいいねなら優先レーン）。</p>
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
      if (fillEl) fillEl.style.width = "6%";
      if (subEl) subEl.textContent = "満員電車並みの待機列に揉まれています…";

      setTimeout(() => {
        closeOverlay();
        const tokyoNote = secretNote || {
          kicker: "🥚 隠しネタ：奇跡のキャンセル枠！",
          title: "12,000,000人待ちを突破！",
          text: "奇跡的に前の11,999,999人が全員終電を逃したため、あなたの順番が回ってきました！"
        };
        startMatchJudgement(pref, card, false, tokyoNote, "満員電車並みの待機列から押し出されました…（残り11,999,999人）");
      }, 480);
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
    if (isSwipingCard || activeSwipeOutcome) return;
    const deck = getAvailableDeck();
    if (!deck.length) return;
    const pref = PREF_MAP[deck[0]];
    const card = elTabContent.querySelector("#top-swipe-card");
    if (!card || !pref) return;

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
      card.style.transform = "translate3d(-420px, 30px, 0) rotate(-18deg)";
      card.style.opacity = "0";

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
        if (grudgePref) showPassGrudgeModal(grudgePref);
      }, 260);
      return;
    }

    const isSuper = action === "super";
    const secretNote = checkLikeSecret(pref, isSuper);
    state.passStreak[pref.id] = 0;
    state.lastLikedPrefId = pref.id;

    // 戻してから判定演出
    card.classList.remove("dragging");
    card.style.transform = "translate3d(0, 0, 0) rotate(0deg)";
    const sl = card.querySelector("#stamp-like");
    if (sl) sl.style.opacity = "0";

    if (!isSuper && pref.id === "tokyo" && debugForceOutcome === null) {
      showTokyoQueueModal(pref, card, secretNote);
      return;
    }

    startMatchJudgement(pref, card, isSuper, secretNote);
  }

  // ♡ / ⭐ 押下後：カード上で「判定中…（0.8秒）」→ 不成立理由カード OR 成立内訳→マッチモーダル
  let autoWinAdvanceTimer = null;

  function startMatchJudgement(pref, card, isSuper, secretNote = null, customRejectMsg = null) {
    if (autoWinAdvanceTimer) {
      clearTimeout(autoWinAdvanceTimer);
      autoWinAdvanceTimer = null;
    }

    if (isSuper) window.Sound.superLike();
    else window.Sound.heartbeat();

    const judgeEl = document.createElement("div");
    judgeEl.className = "judge-overlay";
    judgeEl.innerHTML = `
      <div class="judge-heart">${isSuper ? "⭐" : "♥"}</div>
      <div class="judge-label">判定中…</div>
    `;
    const judgeTarget = card.querySelector("#card-lower") || card;
    judgeTarget.appendChild(judgeEl);

    // 0.8秒のドキドキ演出
    setTimeout(() => {
      const prob = calcMatchProb(pref, isSuper);
      let roll = Math.random();
      let matched = roll <= prob;
      if (debugForceOutcome === "win") {
        matched = true;
        roll = Math.max(0.01, prob - 0.15);
      } else if (debugForceOutcome === "lose") {
        matched = false;
        roll = Math.min(0.99, prob + 0.25);
      }

      const breakdown = buildMatchBreakdown(pref, isSuper, matched, roll);
      const ex = getPrefExtra(pref.id);
      const quoteLine = matched
        ? formatHello(pref, isSuper)
        : (customRejectMsg || ex.nope || pick(COMMON.rejects));

      if (isSuper) state.superLikeUsedToday = true;

      activeSwipeOutcome = {
        prefId: pref.id,
        isSuper,
        matched,
        breakdown,
        secretNote,
        quoteLine,
        customRejectMsg
      };
      isSwipingCard = false;

      if (matched) {
        window.Sound.good();
      } else {
        window.Sound.miss();
      }

      saveState();
      renderDiscoverTab();

      // 成立のときは内訳を一瞬見せてから「マッチしました！」へ自動遷移（タップでも即遷移可）
      if (matched) {
        autoWinAdvanceTimer = setTimeout(() => {
          if (activeSwipeOutcome && activeSwipeOutcome.prefId === pref.id && activeSwipeOutcome.matched) {
            advanceAfterSwipeOutcome();
          }
        }, 1250);
      }
    }, 800);
  }

  function advanceAfterSwipeOutcome() {
    if (autoWinAdvanceTimer) {
      clearTimeout(autoWinAdvanceTimer);
      autoWinAdvanceTimer = null;
    }
    const outcome = activeSwipeOutcome;
    if (!outcome) return;
    const pref = PREF_MAP[outcome.prefId];
    activeSwipeOutcome = null;

    // デッキから先頭を進める
    state.deck = state.deck.filter((id) => id !== outcome.prefId);

    if (outcome.matched && pref) {
      createMatch(pref, outcome.isSuper);
      saveState();
      render();
      showMatchOverlay(pref, outcome.isSuper, outcome.secretNote);
    } else {
      window.Sound.tap();
      saveState();
      render();
      if (outcome.secretNote && !outcome.customRejectMsg && pref) {
        showSecretModal(outcome.secretNote, pref, outcome.quoteLine);
      }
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
      <div class="modal-card">
        <div class="modal-kicker" style="background:var(--coral);color:var(--paper-light);">${isSuper ? "⭐ スーパーマッチ成立！" : "♥ マッチ成立！"}</div>
        <h2 class="modal-title">マッチしました！<br>（${esc(pref.name)}と）</h2>
        <div class="modal-avatars">
          ${window.Avatar.renderPlayerAvatar(state.player.name, { className: "modal-chara-art" })}
          <span class="modal-heart-bridge">♥</span>
          ${window.Art.renderCharaArt(pref, { className: "modal-chara-art", svgSize: 84, mood: "love" })}
        </div>
        <div class="quote-box">「${esc(helloPreview)}」</div>
        ${secretNote ? `
          <div class="secret-banner">
            <strong>${esc(secretNote.kicker)}</strong>
            ${esc(secretNote.text)}
          </div>
        ` : ""}
        <div class="modal-actions">
          <button type="button" class="btn-primary" id="match-go-talk">すぐトークする →</button>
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

  // ---------- 4. トーク（一覧＆専用ルーム） ----------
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
        <div class="empty-state screen-enter">
          <div class="empty-emoji">💬</div>
          <h3 class="empty-title">まだマッチした県がいません</h3>
          <p class="empty-desc">「さがす」タブで気になる都道府県に「♡」を送ってみましょう。</p>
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
      <div class="list-view screen-enter">
        <div class="section-heading">
          <h2>トーク相手（マッチ中）</h2>
          <span>${list.length} / ${MAX_MATCHES}県</span>
        </div>
        ${list.map((m) => {
          const pref = PREF_MAP[m.id];
          const lastMsg = m.messages[m.messages.length - 1];
          const mood = m.moodOverride || window.Avatar.moodFromAffection(m.affection);
          return `
            <button type="button" class="match-row ${m.unread ? "has-unread" : ""}" data-id="${esc(m.id)}" style="--pref-color:${esc(pref.color)};">
              ${window.Art.renderCharaArt(pref, { className: "talk-row-art", svgSize: 54, mood })}
              <div class="match-row-body">
                <div class="match-row-top">
                  <span class="match-row-name">
                    ${esc(pref.name)}
                    ${m.unread ? `<span class="unread-dot">新着</span>` : ""}
                  </span>
                  <span class="match-row-aff">♥ <span class="big-num">${m.affection}</span></span>
                </div>
                <div class="match-row-stage">${esc(getRelationStage(m.affection))}${pref.gobi ? ` ／ 口調：${esc(pref.gobi)}` : ""}</div>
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

  function renderChatRoom(prefId, opts = {}) {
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
    const dialectHint = pref.gobi ? `口調：${pref.gobi} ／ ${pref.home}` : `${pref.home}`;

    elTabContent.innerHTML = `
      <div class="chat-room" id="chat-room" style="--pref-color:${esc(pref.color)};">
        <div class="chat-spot-backdrop" aria-hidden="true">
          ${window.Art.renderSpotArt(pref, 0)}
        </div>
        <div class="chat-tint-veil" aria-hidden="true"></div>

        <div class="chat-peer-header">
          <div class="chat-header-top">
            <button type="button" class="chat-back-btn" id="chat-back" aria-label="一覧へ戻る">←</button>
            ${window.Art.renderCharaArt(pref, { className: "chat-peer-art", svgSize: 54, mood })}
            <div class="chat-peer-meta">
              <div class="chat-peer-name-row">
                <span class="chat-peer-name">${esc(pref.name)}</span>
                <span class="chat-stage-pill">${esc(getRelationStage(m.affection))}</span>
              </div>
              <div class="chat-dialect-line">${esc(dialectHint)}</div>
            </div>
            <div class="chat-header-actions">
              ${canPropose ? `<button type="button" class="chat-propose-btn" id="chat-propose">💍プロポーズ</button>` : ""}
              <button type="button" class="chat-more-btn" id="chat-unmatch">整理</button>
            </div>
          </div>

          <div class="chat-aff-row">
            <span class="chat-aff-num">♥ <span class="big-num">${m.affection}</span></span>
            <div class="chat-aff-gauge">
              <div class="chat-aff-gauge-fill" style="width:${clamp(m.affection, 0, 100)}%"></div>
            </div>
            <span class="chat-aff-steps">${m.affection >= 80 ? "結婚OK" : (m.affection >= 30 ? "デートOK" : "あと" + (30 - m.affection) + "でデート")}</span>
          </div>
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
              ? `<span class="delta-tag ${msg.delta >= 0 ? "up" : "down"}">${msg.delta >= 0 ? `+${msg.delta}♥` : `${msg.delta}💔`}</span>`
              : "";
            return `
              <div class="msg-row them">
                ${window.Art.renderCharaArt(pref, { className: "msg-face-art", svgSize: 32, mood: msg.mood || mood })}
                <div class="msg-bubble">${esc(msg.text)}${deltaHtml}</div>
              </div>
            `;
          }).join("")}

          ${opts.typing ? `
            <div class="msg-row them" id="typing-row">
              ${window.Art.renderCharaArt(pref, { className: "msg-face-art", svgSize: 32, mood })}
              <div class="msg-bubble">
                <span class="typing-dots" aria-label="入力中"><span></span><span></span><span></span></span>
              </div>
            </div>
          ` : ""}
        </div>

        <div class="chat-composer" id="chat-composer">
          ${opts.typing
            ? `<div class="msg-sys-pill">${esc(pref.name)}が入力中…</div>`
            : renderChatComposerHtml(pref, m)}
        </div>
      </div>
    `;

    const msgBox = elTabContent.querySelector("#chat-messages");
    if (msgBox) msgBox.scrollTop = msgBox.scrollHeight;

    // 飛びハート演出の再現
    if (typeof opts.floatDelta === "number") {
      spawnChatFloatHeart(opts.floatDelta);
    }

    elTabContent.querySelector("#chat-back").onclick = () => {
      if (isChatTyping) return;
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
        if (state.finished || isChatTyping) return;
        if (state.ap < 1) {
          showToast("今日の行動ポイントがありません！次の日へ進もう");
          return;
        }
        isChatTyping = true;
        window.Sound.tap();
        renderChatRoom(prefId, { typing: true });
        setTimeout(() => {
          isChatTyping = false;
          initiateTopicForMatch(m, false);
          window.Sound.message();
          saveState();
          render();
        }, 300);
      };
    }

    elTabContent.querySelectorAll(".choice-btn").forEach((btn) => {
      btn.onclick = () => {
        if (isChatTyping) return;
        const idx = Number(btn.dataset.choice);
        handleTopicChoice(pref, m, idx);
      };
    });
  }

  function spawnChatFloatHeart(delta) {
    const room = elTabContent.querySelector("#chat-room");
    if (!room) return;
    const fx = document.createElement("div");
    fx.className = `float-heart-fx ${delta >= 0 ? "up" : "down"}`;
    fx.textContent = delta >= 0 ? `+${delta} ♥` : `${delta} 💔`;
    room.appendChild(fx);
    setTimeout(() => { if (fx.parentNode) fx.remove(); }, 1100);
  }

  function renderChatComposerHtml(pref, m) {
    if (state.finished) {
      return `<div class="msg-sys-pill">この周回の婚活は終了しています</div>`;
    }

    if (m.pendingTopic && m.pendingTopic.topic) {
      if (state.ap < 1) {
        return `<div class="msg-sys-pill">返信には行動ポイントが1必要です（上の「次の日へ」で回復）</div>`;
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
    return m.nicknameUnlocked ? `${base}っち` : `${base}さん`;
  }

  function initiateTopicForMatch(m, proactive) {
    const pref = PREF_MAP[m.id];
    if (!pref) return;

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
    if (proactive) m.unread = true;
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
    m.messages.push({ from: "me", text: choice.t });

    isChatTyping = true;
    window.Sound.tap();
    renderHeader();
    renderDayBanner();
    renderChatRoom(pref.id, { typing: true });

    setTimeout(() => {
      isChatTyping = false;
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

      if (choice.d <= -15) {
        m.messages.push({ from: "sys", text: "⚠️ 地雷を踏みました…（ブロックされかけた）", sysType: "danger" });
      }
      if (prevAff < 30 && m.affection >= 30) {
        m.messages.push({ from: "sys", text: `🚃 ${pref.name}とのデートが解禁されました！`, sysType: "good" });
      }
      if (!m.nicknameUnlocked && m.affection >= 50) {
        m.nicknameUnlocked = true;
        m.messages.push({ from: "sys", text: `♥ 距離が縮まり、${pref.name}からの呼び方が「${getCallName(m)}」に変わった！`, sysType: "good" });
      }
      if (prevAff < 80 && m.affection >= 80) {
        m.messages.push({ from: "sys", text: `💍 好感度80突破！${pref.name}にプロポーズできます！`, sysType: "good" });
      }

      saveState();
      renderHeader();
      renderDayBanner();
      renderTabBar();
      renderChatRoom(pref.id, { floatDelta: choice.d });

      if (choice.d > 0) {
        setTimeout(() => maybeTriggerJealousy(pref.id, false), 550);
      }
    }, 360);
  }

  function showUnmatchConfirmModal(pref) {
    openOverlay(`
      <div class="modal-card">
        <div class="modal-kicker">マッチ整理</div>
        <h2 class="modal-title">${esc(pref.name)}とお別れしますか？</h2>
        <p class="modal-sub">
          マッチ枠を1つ空けられます（好感度とトーク履歴はリセットされますが、図鑑とアルバムは残ります）。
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

  // ---------- 5. デート ＆ おみやげ袋 ----------
  function groupInventory() {
    const map = new Map();
    state.inventory.forEach((item) => {
      const key = `${item.fromId || "special"}::${item.name}`;
      if (!map.has(key)) {
        map.set(key, { key, sample: item, count: 0, uids: [] });
      }
      const g = map.get(key);
      g.count++;
      g.uids.push(item.uid);
    });
    return Array.from(map.values());
  }

  function renderDateTab() {
    const matches = Object.values(state.matches).sort((a, b) => b.affection - a.affection);
    const subTab = state.dateSubTab || "spots";

    if (!matches.length && subTab === "spots") {
      elTabContent.innerHTML = `
        <div class="date-view screen-enter">
          <div class="subtab-bar">
            <button type="button" class="subtab-btn active" data-sub="spots">🚃 デートへ行く</button>
            <button type="button" class="subtab-btn" data-sub="bag">🛍️ おみやげ袋 (${state.inventory.length})</button>
          </div>
          <div class="empty-state">
            <div class="empty-emoji">🚃</div>
            <h3 class="empty-title">デートする相手がいません</h3>
            <p class="empty-desc">まずは「さがす」でマッチして、トークで好感度を30以上に上げよう！</p>
            <button type="button" class="btn-primary" id="date-go-discover">都道府県をさがす</button>
          </div>
        </div>
      `;
      bindDateSubTabs();
      elTabContent.querySelector("#date-go-discover").onclick = () => {
        window.Sound.tap();
        state.tab = "discover";
        saveState();
        render();
      };
      return;
    }

    if (matches.length && (!state.selectedDatePrefId || !state.matches[state.selectedDatePrefId])) {
      state.selectedDatePrefId = matches[0].id;
    }
    const activeMatch = state.selectedDatePrefId ? state.matches[state.selectedDatePrefId] : null;
    const pref = activeMatch ? PREF_MAP[activeMatch.id] : null;
    const unlocked = activeMatch && activeMatch.affection >= 30;
    const canPropose = activeMatch && !state.finished && (activeMatch.affection >= 80 || state.day >= MAX_DAYS);

    const partnerStripHtml = matches.length ? `
      <div class="partner-strip">
        ${matches.map((m) => {
          const p = PREF_MAP[m.id];
          const isSel = pref && m.id === pref.id;
          const isLocked = m.affection < 30;
          const mood = m.moodOverride || window.Avatar.moodFromAffection(m.affection);
          return `
            <button type="button" class="partner-chip ${isSel ? "active" : ""} ${isLocked ? "locked" : ""}" data-id="${esc(m.id)}">
              ${window.Art.renderCharaArt(p, { className: "partner-chip-art", svgSize: 44, mood })}
              <span class="partner-chip-name">${esc(p.name)}</span>
              <span class="partner-chip-aff">${isLocked ? `🔒 ${m.affection}/30` : `♥ ${m.affection}`}</span>
            </button>
          `;
        }).join("")}
      </div>
    ` : "";

    if (subTab === "bag") {
      const grouped = groupInventory();
      elTabContent.innerHTML = `
        <div class="date-view screen-enter">
          <div class="subtab-bar">
            <button type="button" class="subtab-btn" data-sub="spots">🚃 デートへ行く</button>
            <button type="button" class="subtab-btn active" data-sub="bag">🛍️ おみやげ袋 (${state.inventory.length})</button>
          </div>

          ${matches.length ? `
            <div class="section-heading">
              <h2>渡す相手をえらぶ</h2>
              <span>大好物なら大喜び！</span>
            </div>
            ${partnerStripHtml}
          ` : ""}

          <div class="panel-card">
            <h3 class="panel-title">
              <span>🛍️ おみやげ棚（名産品コレクション）</span>
              <small>合計 ${state.inventory.length}個</small>
            </h3>
            ${grouped.length === 0 ? `
              <div class="empty-state" style="padding:16px 10px;">
                <div class="empty-emoji">🛍️</div>
                <p class="empty-desc" style="margin:0;">まだおみやげがありません。<br>デートに行くとその県の名産品がもらえます！</p>
              </div>
            ` : `
              <div class="shelf-grid">
                ${grouped.map((g) => {
                  const ownerPref = PREF_MAP[g.sample.fromId] || null;
                  return `
                    <div class="shelf-card">
                      <span class="shelf-count-badge">×${g.count}</span>
                      ${window.Art.renderItemArt(g.sample, ownerPref, { className: "shelf-item-art" })}
                      <div class="shelf-item-name">${esc(g.sample.name)}</div>
                      <div class="shelf-item-origin">${esc(g.sample.fromName)}の名産</div>
                      ${pref ? `
                        <button type="button" class="shelf-give-btn" data-uid="${esc(g.uids[0])}" ${state.finished ? "disabled" : ""}>
                          🎁 ${esc(pref.name)}に渡す
                        </button>
                      ` : ""}
                    </div>
                  `;
                }).join("")}
              </div>
            `}
          </div>
        </div>
      `;

      bindDateSubTabs();
      bindPartnerChips();
      elTabContent.querySelectorAll(".shelf-give-btn").forEach((btn) => {
        btn.onclick = () => {
          if (pref && activeMatch) givePresent(pref, activeMatch, btn.dataset.uid);
        };
      });
      return;
    }

    elTabContent.innerHTML = `
      <div class="date-view screen-enter">
        <div class="subtab-bar">
          <button type="button" class="subtab-btn active" data-sub="spots">🚃 デートへ行く</button>
          <button type="button" class="subtab-btn" data-sub="bag">🛍️ おみやげ袋 (${state.inventory.length})</button>
        </div>

        <div class="section-heading">
          <h2>デート相手をえらぶ</h2>
          <span>好感度30以上で解禁</span>
        </div>

        ${partnerStripHtml}

        <div class="panel-card">
          <h3 class="panel-title">
            <span>📍 ${esc(pref.name)}の名所デート</span>
            <small>行動 2・写真＆おみやげ</small>
          </h3>
          ${!unlocked ? `
            <div style="text-align:center;padding:8px 4px;">
              <p class="modal-sub" style="margin-bottom:10px;">
                ${esc(pref.name)}とのデートは<strong>好感度30以上</strong>で解禁されます！<br>
                （現在：♥ ${activeMatch.affection} / 30）
              </p>
              <button type="button" class="btn-secondary" id="date-go-talk">💬 トークで仲良くなる</button>
            </div>
          ` : `
            <div class="spot-list">
              ${pref.spots.map((spot, idx) => `
                <button type="button" class="spot-btn" data-spot="${idx}" ${state.ap < 2 || state.finished ? "disabled" : ""}>
                  ${window.Art.renderSpotArt(pref, idx, { className: "spot-thumb" })}
                  <div class="spot-btn-info">
                    <div class="spot-name">${esc(spot.name)}</div>
                    <div class="spot-sub">${esc(pref.name)}の名所へ出発！</div>
                  </div>
                  <span class="spot-cost">行動2</span>
                </button>
              `).join("")}
            </div>
            ${state.ap < 2 && !state.finished ? `
              <div style="margin-top:8px;font-size:11.5px;color:var(--indigo-sub);text-align:center;font-weight:800;">
                ※ 残り行動ポイントが足りません（現在 ${state.ap} / 必要 2）
              </div>
            ` : ""}
          `}
        </div>

        ${state.inventory.length > 0 ? `
          <button type="button" class="btn-secondary" id="open-bag-shortcut">
            🛍️ おみやげ袋をひらいて ${esc(pref.name)}に渡す（${state.inventory.length}個所持）
          </button>
        ` : ""}

        ${canPropose ? `
          <button type="button" class="btn-primary" id="date-propose-btn">
            💍 ${esc(pref.name)}にプロポーズする
          </button>
        ` : ""}
      </div>
    `;

    bindDateSubTabs();
    bindPartnerChips();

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

    const bagShortcut = elTabContent.querySelector("#open-bag-shortcut");
    if (bagShortcut) {
      bagShortcut.onclick = () => {
        window.Sound.tap();
        state.dateSubTab = "bag";
        saveState();
        renderDateTab();
      };
    }

    elTabContent.querySelectorAll(".spot-btn").forEach((btn) => {
      btn.onclick = () => {
        const idx = Number(btn.dataset.spot);
        startDateKamishibai(pref, activeMatch, idx);
      };
    });

    const propBtn = elTabContent.querySelector("#date-propose-btn");
    if (propBtn) {
      propBtn.onclick = () => {
        window.Sound.tap();
        showProposeConfirmModal(pref);
      };
    }
  }

  function bindDateSubTabs() {
    elTabContent.querySelectorAll(".subtab-btn").forEach((btn) => {
      btn.onclick = () => {
        window.Sound.tap();
        state.dateSubTab = btn.dataset.sub;
        saveState();
        renderDateTab();
      };
    });
  }

  function bindPartnerChips() {
    elTabContent.querySelectorAll(".partner-chip").forEach((chip) => {
      chip.onclick = () => {
        window.Sound.tap();
        state.selectedDatePrefId = chip.dataset.id;
        saveState();
        renderDateTab();
      };
    });
  }

  // ---------- 6. デート全画面紙芝居（出発→到着→出来事→ハプニング→写真→おみやげ→まとめ） ----------
  function buildTravelRemark(homeId, pref) {
    const key = `${homeId}->${pref.id}`;
    if (EXTRAS.travelRemarks && EXTRAS.travelRemarks[key]) {
      return EXTRAS.travelRemarks[key];
    }
    const homeName = getHomeLabel(homeId);
    if (homeId === pref.id) {
      return `${homeName}から${pref.name}へ。地元どうしの気楽な電車の旅！`;
    }
    if (getRivals(pref).includes(homeId)) {
      return `${homeName}から${pref.name}へ。ライバル県へ乗り込む、ちょっと気まずい電車旅…`;
    }
    if (pref.neighbors.includes(homeId)) {
      return `${homeName}から隣県・${pref.name}へ。県境を越えた瞬間、ちょっと空気が変わった気がする！`;
    }
    return `${homeName}から${pref.name}へ。駅弁を片手にガタンゴトン、わくわく旅気分！`;
  }

  // spot.text から「セリフ」と地の文を分けて見せる
  function splitSpotStory(text, pref) {
    const raw = String(text || "");
    const match = raw.match(/「([^」]+)」/);
    if (match) {
      const speech = match[1];
      const narration = raw.replace(match[0], "").replace(/^[、。\s]+/, "").trim() || raw;
      return { narration, speech };
    }
    const ex = getPrefExtra(pref.id);
    return {
      narration: raw,
      speech: ex.arrive || `${pref.name}のいいところ、たっぷり楽しんでいってね！`
    };
  }

  function pickDateHappening(pref) {
    const hasPrefHapp = pref.happenings && pref.happenings.length > 0 && Math.random() < 0.5;
    if (hasPrefHapp && EXTRAS.prefHappeningChoicePairs && EXTRAS.prefHappeningChoicePairs.length) {
      const hRaw = pick(pref.happenings);
      const text = typeof hRaw === "string" ? hRaw : (hRaw.text || hRaw.msg || "小さなハプニングがあった！");
      return {
        text,
        choices: pick(EXTRAS.prefHappeningChoicePairs)
      };
    }
    if (EXTRAS.dateHappenings && EXTRAS.dateHappenings.length) {
      return pick(EXTRAS.dateHappenings);
    }
    return {
      text: "突然の通り雨が降ってきた！ 傘は1本しかない…",
      choices: [
        { label: "相合傘しよう！", delta: 8, reaction: "「えっ、嬉しい！ 濡れないようにくっつこっか！」" },
        { label: "お土産屋さんに駆け込もう！", delta: 4, reaction: "「ナイス判断！ 試食めぐりしちゃおう！」" }
      ]
    };
  }

  function buildKamiStepsHtml(total, currentIdx) {
    return `<div class="kami-step-dots">${Array.from({ length: total }, (_, i) =>
      `<span class="kami-step-dot ${i < currentIdx ? "done" : (i === currentIdx ? "active" : "")}"></span>`
    ).join("")}</div>`;
  }

  function startDateKamishibai(pref, m, spotIdx) {
    if (state.ap < 2 || state.finished) return;
    const spot = pref.spots[spotIdx] || pref.spots[0];
    state.ap = Math.max(0, state.ap - 2);

    const ex = getPrefExtra(pref.id);
    const baseDelta = 10;
    const happening = pickDateHappening(pref);
    const productIdx = Math.floor(Math.random() * pref.products.length);
    const giftName = pref.products[productIdx] || pref.products[0];
    const newItem = {
      uid: `g_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: giftName,
      fromId: pref.id,
      fromName: pref.name,
      itemIdx: productIdx
    };
    const dateStamp = `Day ${state.day} · ${formatTodayStamp()}`;
    const storyParts = splitSpotStory(spot.text, pref);

    let happChoice = null;
    let totalDelta = baseDelta;
    let photoSaved = false;
    let bagOpened = false;
    let itemSaved = false;

    function renderDateStep(step) {
      const stepsTotal = 7;

      // Step 0: 出発（電車ガタンゴトン）
      if (step === 0) {
        window.Sound.train();
        const remark = buildTravelRemark(state.player.homeId, pref);
        openOverlay(`
          <div class="kami-stage">
            <div class="kami-topbar">
              <span>🚃 デート出発</span>
              ${buildKamiStepsHtml(stepsTotal, 0)}
            </div>
            <div class="kami-visual train-rock">
              ${window.Art.renderSceneArt("train", { className: "kami-visual-bg" })}
              <div class="kami-telop">
                <div class="kami-telop-sub">急行 47マッチ号</div>
                <h2 class="kami-telop-title">${esc(pref.name)}へ向かっています…</h2>
              </div>
            </div>
            <div class="kami-body">
              <div class="kami-narration">
                ガタンゴトン、ガタンゴトン……。<br>
                <strong>${esc(remark)}</strong>
              </div>
              <div class="kami-narration" style="border-style:dashed;">
                目的地：<strong>${esc(pref.name)}「${esc(spot.name)}」</strong>
              </div>
            </div>
            <div class="kami-footer">
              <button type="button" class="btn-primary" id="kami-next">到着する →</button>
            </div>
          </div>
        `, false, true);
        elOverlay.querySelector("#kami-next").onclick = () => {
          window.Sound.tap();
          renderDateStep(1);
        };
        return;
      }

      // Step 1: 到着（名所絵全幅＋キャラ下から登場＋旅番組テロップ）
      if (step === 1) {
        window.Sound.date();
        openOverlay(`
          <div class="kami-stage">
            <div class="kami-topbar">
              <span>📍 名所に到着！</span>
              ${buildKamiStepsHtml(stepsTotal, 1)}
            </div>
            <div class="kami-visual">
              ${window.Art.renderSpotArt(pref, spotIdx, { className: "kami-visual-bg" })}
              <div class="kami-telop">
                <div class="kami-telop-sub">${esc(pref.name)} 観光名所</div>
                <h2 class="kami-telop-title">${esc(spot.name)}</h2>
              </div>
              ${window.Art.renderCharaArt(pref, { className: "kami-chara-rise", svgSize: 132, mood: "happy" })}
            </div>
            <div class="kami-body">
              <div class="kami-speech">
                <span class="kami-speech-name">${esc(pref.name)}</span>
                <div>「${esc(ex.arrive || `よく来たね！ ここが自慢の${spot.name}だよ！`)}」</div>
              </div>
            </div>
            <div class="kami-footer">
              <button type="button" class="btn-primary" id="kami-next">いっしょに巡る →</button>
            </div>
          </div>
        `, false, true);
        elOverlay.querySelector("#kami-next").onclick = () => {
          window.Sound.tap();
          renderDateStep(2);
        };
        return;
      }

      // Step 2: デートの出来事（セリフと地の文を分けて見せる）
      if (step === 2) {
        openOverlay(`
          <div class="kami-stage">
            <div class="kami-topbar">
              <span>📖 デートの出来事</span>
              ${buildKamiStepsHtml(stepsTotal, 2)}
            </div>
            <div class="kami-visual">
              ${window.Art.renderSpotArt(pref, spotIdx, { className: "kami-visual-bg" })}
              ${window.Art.renderCharaArt(pref, { className: "kami-chara-rise", svgSize: 128, mood: "happy" })}
            </div>
            <div class="kami-body">
              <div class="kami-narration">${esc(storyParts.narration)}</div>
              <div class="kami-speech">
                <span class="kami-speech-name">${esc(pref.name)}</span>
                <div>「${esc(storyParts.speech)}」</div>
              </div>
            </div>
            <div class="kami-footer">
              <button type="button" class="btn-primary" id="kami-next">つぎへ →</button>
            </div>
          </div>
        `, false, true);
        elOverlay.querySelector("#kami-next").onclick = () => {
          window.Sound.tap();
          renderDateStep(3);
        };
        return;
      }

      // Step 3: ハプニング（2択）
      if (step === 3) {
        openOverlay(`
          <div class="kami-stage">
            <div class="kami-topbar">
              <span>🌀 ハプニング発生！</span>
              ${buildKamiStepsHtml(stepsTotal, 3)}
            </div>
            <div class="kami-visual">
              ${window.Art.renderSpotArt(pref, spotIdx, { className: "kami-visual-bg" })}
              ${window.Art.renderCharaArt(pref, { className: "kami-chara-rise", svgSize: 128, mood: happChoice ? "love" : "normal" })}
            </div>
            <div class="kami-body">
              <div class="kami-narration">
                <strong>🌀 ${esc(happening.text)}</strong>
              </div>
              ${happChoice ? `
                <div class="kami-speech">
                  <span class="kami-speech-name">${esc(pref.name)}（好感度 +${happChoice.delta}♥）</span>
                  <div>${esc(happChoice.reaction)}</div>
                </div>
              ` : `
                <div class="choice-list">
                  ${happening.choices.map((c, idx) => `
                    <button type="button" class="choice-btn" data-hchoice="${idx}">
                      ${esc(c.label)}
                    </button>
                  `).join("")}
                </div>
              `}
            </div>
            ${happChoice ? `
              <div class="kami-footer">
                <button type="button" class="btn-primary" id="kami-next">記念写真をとる 📷</button>
              </div>
            ` : ""}
          </div>
        `, false, true);

        if (!happChoice) {
          elOverlay.querySelectorAll("[data-hchoice]").forEach((btn) => {
            btn.onclick = () => {
              const idx = Number(btn.dataset.hchoice);
              happChoice = happening.choices[idx];
              totalDelta = baseDelta + (happChoice ? happChoice.delta : 5);
              window.Sound.good();
              renderDateStep(3);
            };
          });
        } else {
          elOverlay.querySelector("#kami-next").onclick = () => renderDateStep(4);
        }
        return;
      }

      // Step 4: 記念写真（フラッシュ＋シャッター音＋ポラロイド＋アルバム保存）
      if (step === 4) {
        window.Sound.shutter();
        if (!photoSaved) {
          photoSaved = true;
          addAlbumPhoto({
            type: "date",
            prefId: pref.id,
            prefName: pref.name,
            spotIdx,
            spotName: spot.name,
            dateLabel: dateStamp,
            caption: `${pref.name}・${spot.name}にて`
          });
        }
        openOverlay(`
          <div class="kami-stage">
            <div class="camera-flash"></div>
            <div class="kami-topbar">
              <span>📷 パシャ！ 記念写真</span>
              ${buildKamiStepsHtml(stepsTotal, 4)}
            </div>
            <div class="kami-body" style="justify-content:center;">
              <div class="polaroid-card">
                <div class="polaroid-photo">
                  ${window.Art.renderSpotArt(pref, spotIdx, { className: "polaroid-bg" })}
                  ${window.Art.renderCharaArt(pref, { className: "polaroid-chara", svgSize: 78, mood: "love" })}
                </div>
                <div class="polaroid-caption">
                  <span class="polaroid-place">${esc(spot.name)}</span>
                  <span class="polaroid-date">${esc(dateStamp)}</span>
                </div>
              </div>
              <div class="msg-sys-pill good">📷 アルバムに記念写真を保存しました！</div>
            </div>
            <div class="kami-footer">
              <button type="button" class="btn-primary" id="kami-next">おみやげをもらう 🛍️</button>
            </div>
          </div>
        `, false, true);
        elOverlay.querySelector("#kami-next").onclick = () => {
          window.Sound.tap();
          renderDateStep(5);
        };
        return;
      }

      // Step 5: おみやげ（紙袋ガサゴソ→ポン！）
      if (step === 5) {
        if (!bagOpened) {
          window.Sound.rustle();
        } else {
          window.Sound.pop();
          if (!itemSaved) {
            itemSaved = true;
            state.inventory.push(newItem);
          }
        }

        openOverlay(`
          <div class="kami-stage">
            <div class="kami-topbar">
              <span>🛍️ おみやげをもらった！</span>
              ${buildKamiStepsHtml(stepsTotal, 5)}
            </div>
            <div class="souvenir-stage">
              ${!bagOpened ? `
                <div class="kami-speech" style="width:100%;">
                  <span class="kami-speech-name">${esc(pref.name)}</span>
                  <div>「今日は楽しかったよ！ これ、うちの名産なんだけど持っていって！」</div>
                </div>
                <button type="button" class="paper-bag-btn" id="open-bag-btn" aria-label="紙袋をあける">
                  <svg viewBox="0 0 140 150" width="136" height="146">
                    <path d="M46 42 C46 18 94 18 94 42" fill="none" stroke="#2f3e6b" stroke-width="5" stroke-linecap="round"/>
                    <rect x="24" y="40" width="96" height="98" rx="4" fill="#e3a83a" stroke="#2f3e6b" stroke-width="4"/>
                    <rect x="20" y="36" width="96" height="98" rx="4" fill="#f6ecd9" stroke="#2f3e6b" stroke-width="4"/>
                    <rect x="20" y="64" width="96" height="24" fill="#ef6a55"/>
                    <text x="68" y="81" font-size="14" font-weight="900" fill="#f6ecd9" text-anchor="middle">ご当地土産</text>
                    <circle cx="48" cy="50" r="4" fill="#2f3e6b"/>
                    <circle cx="88" cy="50" r="4" fill="#2f3e6b"/>
                  </svg>
                </button>
                <div class="msg-sys-pill">紙袋がガサゴソ揺れている…タップして開けよう！</div>
              ` : `
                <span class="chip gold">${esc(pref.name)}の名産品 GET！</span>
                ${window.Art.renderItemArt(newItem, pref, { className: "souvenir-pop-box" })}
                <h2 class="modal-title" style="margin:2px 0;">${esc(newItem.name)}</h2>
                <div class="kami-speech" style="width:100%;text-align:left;">
                  <span class="kami-speech-name">${esc(pref.name)}</span>
                  <div>「${esc(ex.itemLine || `これおいしいよ！ 帰ってから食べてみてね！`)}」</div>
                </div>
              `}
            </div>
            <div class="kami-footer">
              ${!bagOpened
                ? `<button type="button" class="btn-primary" id="open-bag-cta">紙袋をあける 🛍️</button>`
                : `<button type="button" class="btn-primary" id="kami-next">今日のデートまとめ →</button>`}
            </div>
          </div>
        `, false, true);

        if (!bagOpened) {
          const openIt = () => {
            bagOpened = true;
            renderDateStep(5);
          };
          elOverlay.querySelector("#open-bag-btn").onclick = openIt;
          elOverlay.querySelector("#open-bag-cta").onclick = openIt;
        } else {
          elOverlay.querySelector("#kami-next").onclick = () => {
            window.Sound.tap();
            renderDateStep(6);
          };
        }
        return;
      }

      // Step 6: 今日のデートまとめ
      const prevAff = m.affection;
      m.affection = clamp(m.affection + totalDelta, 0, 100);
      m.moodOverride = null;
      m.messages.push({
        from: "sys",
        text: `🚃 「${spot.name}」でデートした！（好感度 +${totalDelta} ／ ${newItem.name}を入手）`,
        sysType: "good"
      });
      if (prevAff < 80 && m.affection >= 80) {
        m.messages.push({
          from: "sys",
          text: `💍 好感度80突破！${pref.name}にプロポーズできます！`,
          sysType: "good"
        });
      }
      saveState();

      openOverlay(`
        <div class="kami-stage">
          <div class="kami-topbar">
            <span>📒 今日のデートまとめ</span>
            ${buildKamiStepsHtml(stepsTotal, 6)}
          </div>
          <div class="kami-body">
            <div class="polaroid-card" style="max-width:240px;">
              <div class="polaroid-photo">
                ${window.Art.renderSpotArt(pref, spotIdx, { className: "polaroid-bg" })}
                ${window.Art.renderCharaArt(pref, { className: "polaroid-chara", svgSize: 68, mood: "love" })}
              </div>
              <div class="polaroid-caption">
                <span class="polaroid-place">${esc(spot.name)}</span>
                <span class="polaroid-date">${esc(dateStamp)}</span>
              </div>
            </div>

            <div class="panel-card" style="display:flex;align-items:center;justify-content:space-between;gap:10px;">
              <div>
                <div style="font-size:11px;font-weight:900;color:var(--indigo-sub);">好感度の変化</div>
                <div style="font-size:18px;font-weight:900;color:var(--coral);">♥ +${totalDelta}（現在 ${m.affection}）</div>
              </div>
              <span class="chip coral">${esc(getRelationStage(m.affection))}</span>
            </div>

            <div class="panel-card" style="display:flex;align-items:center;gap:10px;">
              ${window.Art.renderItemArt(newItem, pref, { className: "shelf-item-art" })}
              <div>
                <span class="chip gold">おみやげ袋に追加</span>
                <div style="font-size:15px;font-weight:900;margin-top:4px;">${esc(newItem.name)}</div>
                <div style="font-size:11px;font-weight:800;color:var(--indigo-sub);">${esc(pref.name)}の名産品</div>
              </div>
            </div>
          </div>
          <div class="kami-footer">
            <button type="button" class="btn-primary" id="date-finish-btn">楽しかった！（デート終了）</button>
          </div>
        </div>
      `, false, true);

      elOverlay.querySelector("#date-finish-btn").onclick = () => {
        window.Sound.tap();
        closeOverlay();
        render();
        maybeTriggerJealousy(pref.id, false);
      };
    }

    renderDateStep(0);
  }

  // ---------- おみやげを渡す演出（飛んでいく → リアクション） ----------
  function givePresent(pref, m, uid) {
    const idx = state.inventory.findIndex((it) => it.uid === uid);
    if (idx < 0) return;
    const item = state.inventory.splice(idx, 1)[0];
    const ownerPref = PREF_MAP[item.fromId] || null;

    const rivals = getRivals(pref);
    const isRivalGift = rivals.includes(item.fromId) || rivals.some((rid) => PREF_MAP[rid] && PREF_MAP[rid].products.includes(item.name));
    const isOwnGift = item.fromId === pref.id || pref.products.includes(item.name);
    const isFavGift = isFavoriteGift(pref, item.name);

    let title = "";
    let reaction = "";
    let delta = 8;
    let mood = "happy";
    let stageClass = "";
    let fxHtml = "";

    if (isRivalGift) {
      title = "大炎上！！ 🔥";
      reaction = `「……ちょっと待って。よりによって${item.fromName}の『${item.name}』を私に渡すの！？ 信じられない！」`;
      delta = -20;
      mood = "pout";
      stageClass = "flame-mode";
      m.moodOverride = "pout";
    } else if (isOwnGift) {
      title = "……それ、うちのやつ";
      reaction = `「えっと、ありがとう…でも『${item.name}』って、思いっきりうちの名産なんだけどな…」`;
      delta = 2;
      mood = "normal";
    } else if (isFavGift) {
      title = "大好物で大喜び！ ♥";
      reaction = `「うそっ、${item.name}！？ 私の大好物なの覚えててくれたの！？ めっちゃ嬉しい！！」`;
      delta = 18;
      mood = "love";
      m.moodOverride = null;
      fxHtml = buildHeartSprayHtml();
    } else {
      title = "プレゼント大成功！ 🎁";
      reaction = `「わあ、${item.fromName}の『${item.name}』だ！ わざわざありがとう、大切に食べるね！」`;
      delta = 8;
      mood = "happy";
      m.moodOverride = null;
    }

    m.affection = clamp(m.affection + delta, 0, 100);
    m.messages.push({
      from: "sys",
      text: `🎁 「${item.name}」をプレゼント → ${title}（好感度 ${delta >= 0 ? `+${delta}` : delta}）`,
      sysType: delta < 0 ? "danger" : "good"
    });
    saveState();

    // Phase 1: 飛んでいく演出
    window.Sound.pop();
    openOverlay(`
      <div class="kami-stage">
        <div class="kami-topbar">
          <span>🎁 おみやげを渡す</span>
          <span>${esc(item.name)} → ${esc(pref.name)}</span>
        </div>
        <div class="kami-body" style="justify-content:center;">
          <div class="gift-fly-arena">
            ${window.Art.renderItemArt(item, ownerPref, { className: "gift-fly-item" })}
            ${window.Art.renderCharaArt(pref, { className: "gift-target-chara", svgSize: 102, mood: "normal" })}
          </div>
          <div class="msg-sys-pill">「${esc(item.name)}」が ${esc(pref.name)} のもとへ飛んでいく…！</div>
        </div>
      </div>
    `, false, true);

    // Phase 2: 相手のリアクション
    setTimeout(() => {
      if (isRivalGift) {
        window.Sound.bad();
        triggerShake();
      } else if (isFavGift) {
        window.Sound.match();
      } else if (isOwnGift) {
        window.Sound.miss();
      } else {
        window.Sound.good();
      }

      openOverlay(`
        <div class="kami-stage ${stageClass}">
          ${fxHtml}
          <div class="kami-topbar">
            <span>🎁 プレゼントの反応</span>
            <span>♥ ${delta >= 0 ? `+${delta}` : delta}（現在 ${m.affection}）</span>
          </div>
          <div class="souvenir-stage">
            <span class="chip ${delta >= 0 ? "gold" : "danger"}">${esc(title)}</span>
            ${window.Art.renderCharaArt(pref, { className: "modal-chara-art", svgSize: 96, mood })}
            <div class="kami-speech" style="width:100%;text-align:left;">
              <span class="kami-speech-name">${esc(pref.name)}</span>
              <div>${esc(reaction)}</div>
            </div>
            <div class="chip ${delta >= 0 ? "coral" : "danger"}">
              ♥ 好感度 ${delta >= 0 ? `+${delta}` : delta}（現在 ${m.affection}）
            </div>
          </div>
          <div class="kami-footer">
            <button type="button" class="btn-primary" id="gift-done-btn">とじる</button>
          </div>
        </div>
      `, false, true);

      elOverlay.querySelector("#gift-done-btn").onclick = () => {
        window.Sound.tap();
        closeOverlay();
        render();
      };
    }, 640);
  }

  // ---------- やきもちイベント ----------
  function maybeTriggerJealousy(targetPrefId, force) {
    if (state.finished) return false;
    const targetPref = PREF_MAP[targetPrefId];
    if (!targetPref) return false;

    const allOtherMatches = Object.values(state.matches).filter((m) => m.id !== targetPrefId);
    if (!allOtherMatches.length) return false;

    let neighborMatches = allOtherMatches.filter((m) => {
      const p = PREF_MAP[m.id];
      const isNeighbor = p.neighbors.includes(targetPrefId) || targetPref.neighbors.includes(p.id);
      return isNeighbor && (force || m.affection >= 25);
    });

    if (force && !neighborMatches.length) neighborMatches = allOtherMatches;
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
        <div class="modal-kicker" style="background:var(--coral);color:var(--paper-light);">⚡ 隣県やきもちイベント！</div>
        <h2 class="modal-title">${esc(jealousPref.name)}が気づいた！</h2>
        <div class="modal-avatars">
          ${window.Art.renderCharaArt(jealousPref, { className: "modal-chara-art", svgSize: 82, mood: "pout" })}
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
      if (targetMatch && dTarget) targetMatch.affection = clamp(targetMatch.affection + dTarget, 0, 100);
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

  // ---------- 7. プロポーズ・全画面結婚式7ステップ・失敗演出 ----------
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
    const hint = rate >= 0.8 ? "かなり脈あり！" : (rate >= 0.55 ? "いい勝負かも…！" : "大逆転にかけてみる？");

    openOverlay(`
      <div class="modal-card marriage-modal">
        <div class="modal-kicker" style="background:var(--coral);color:var(--paper-light);">💍 プロポーズ</div>
        <h2 class="modal-title">${esc(pref.name)}に<br>プロポーズしますか？</h2>
        <div class="modal-avatars">
          ${window.Avatar.renderPlayerAvatar(state.player.name, { className: "modal-chara-art" })}
          <span class="modal-heart-bridge">💍</span>
          ${window.Art.renderCharaArt(pref, { className: "modal-chara-art", svgSize: 80, mood: window.Avatar.moodFromAffection(m.affection) })}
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
    let success = Math.random() <= rate;
    if (debugForceOutcome === "win") success = true;
    else if (debugForceOutcome === "lose") success = false;

    if (success) {
      const weddingDate = `Day ${state.day} · ${formatTodayStamp()}`;
      markZukan(pref.id, "married", {
        met: true,
        partnerName: state.player.name,
        marriedDay: state.day,
        weddingDate
      });
      state.finished = { type: "married", prefId: pref.id };
      saveState();
      render();
      startWeddingSequence(pref, weddingDate);
    } else {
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
      showProposalRejectionSequence(pref);
    }
  }

  function pickOtherPrefecturesForGuests(excludeId, count) {
    const matchedIds = Object.keys(state.matches).filter((id) => id !== excludeId);
    const targetPref = PREF_MAP[excludeId];
    const neighborIds = targetPref ? targetPref.neighbors.filter((id) => id !== excludeId && PREF_MAP[id]) : [];
    const seen = new Set();
    const list = [];
    matchedIds.concat(neighborIds).forEach((id) => {
      if (!seen.has(id) && PREF_MAP[id]) {
        seen.add(id);
        list.push(PREF_MAP[id]);
      }
    });
    const rest = shuffle(PREFS.filter((p) => p.id !== excludeId && !seen.has(p.id)));
    return list.concat(rest).slice(0, count);
  }

  // 全画面の結婚式シーケンス（7ステップ）
  function startWeddingSequence(pref, weddingDate) {
    const partnerName = state.player.name || "あなた";
    const ex = getPrefExtra(pref.id);
    const venueType = ex.wedding === "shrine" ? "shrine" : "chapel";
    const venueLabel = venueType === "shrine" ? `${pref.name} 伝統の神前式` : `${pref.name} 丘の上のチャペル`;
    const telegramGuests = pickOtherPrefecturesForGuests(pref.id, 3);
    let ringFitted = false;
    let photoSaved = false;

    window.Sound.fanfare();

    function renderWeddingStep(step) {
      const total = 7;

      // 1. 招待状
      if (step === 0) {
        openOverlay(`
          <div class="kami-stage">
            <div class="kami-topbar">
              <span>💌 結婚式 招待状</span>
              ${buildKamiStepsHtml(total, 0)}
            </div>
            <div class="kami-visual">
              ${window.Art.renderSceneArt("letter", { className: "kami-visual-bg" })}
            </div>
            <div class="kami-body">
              <div class="invite-card">
                <div class="invite-seal">💍</div>
                <div style="font-size:11px;font-weight:900;letter-spacing:0.14em;color:var(--coral);">WEDDING INVITATION</div>
                <h2 class="modal-title" style="margin:6px 0;">${esc(partnerName)} ＆ ${esc(pref.name)}</h2>
                <p class="modal-sub" style="margin:4px 0 8px;">
                  このたび私どもは結婚する運びとなりました。<br>
                  ささやかではございますが挙式を執り行います。
                </p>
                <div class="chip gold">挙式日：${esc(weddingDate)}</div>
                <div style="font-size:11.5px;font-weight:900;margin-top:6px;">式場：${esc(venueLabel)}</div>
              </div>
            </div>
            <div class="kami-footer">
              <button type="button" class="btn-primary" id="wed-next">式場へむかう →</button>
            </div>
          </div>
        `, false, true);
        elOverlay.querySelector("#wed-next").onclick = () => {
          window.Sound.tap();
          renderWeddingStep(1);
        };
        return;
      }

      // 2. 式場（チャペル or 神前式）
      if (step === 1) {
        openOverlay(`
          <div class="kami-stage">
            <div class="kami-topbar">
              <span>${venueType === "shrine" ? "⛩️ 神前式" : "⛪ チャペル挙式"}</span>
              ${buildKamiStepsHtml(total, 1)}
            </div>
            <div class="kami-visual">
              ${window.Art.renderSceneArt(venueType, { className: "kami-visual-bg" })}
              <div class="kami-telop">
                <div class="kami-telop-sub">挙式会場</div>
                <h2 class="kami-telop-title">${esc(venueLabel)}</h2>
              </div>
              <div class="wedding-couple-row">
                ${window.Avatar.renderPlayerAvatar(partnerName, { className: "wedding-couple-art" })}
                <span class="wedding-ring-bridge">♥</span>
                ${window.Art.renderCharaArt(pref, { className: "wedding-couple-art", svgSize: 96, mood: "love" })}
              </div>
            </div>
            <div class="kami-body">
              <div class="kami-narration">
                ${venueType === "shrine"
                  ? `厳かな雅楽の音色が響く境内。${partnerName}と${pref.name}は肩を並べて神前に進み出た。`
                  : `やわらかな光が差し込むチャペル。${partnerName}と${pref.name}は祝福の拍手の中、祭壇の前に並んだ。`}
              </div>
            </div>
            <div class="kami-footer">
              <button type="button" class="btn-primary" id="wed-next">誓いの言葉をきく →</button>
            </div>
          </div>
        `, false, true);
        elOverlay.querySelector("#wed-next").onclick = () => {
          window.Sound.tap();
          renderWeddingStep(2);
        };
        return;
      }

      // 3. 誓いの言葉（yes セリフ）
      if (step === 2) {
        openOverlay(`
          <div class="kami-stage">
            <div class="kami-topbar">
              <span>💐 誓いの言葉</span>
              ${buildKamiStepsHtml(total, 2)}
            </div>
            <div class="kami-visual">
              ${window.Art.renderSceneArt(venueType, { className: "kami-visual-bg" })}
              ${window.Art.renderCharaArt(pref, { className: "kami-chara-rise", svgSize: 138, mood: "love" })}
            </div>
            <div class="kami-body">
              <div class="kami-speech">
                <span class="kami-speech-name">${esc(pref.name)}の誓い</span>
                <div>「${esc(pref.yes)}」</div>
              </div>
            </div>
            <div class="kami-footer">
              <button type="button" class="btn-primary" id="wed-next">指輪の交換へ 💍</button>
            </div>
          </div>
        `, false, true);
        elOverlay.querySelector("#wed-next").onclick = () => {
          window.Sound.tap();
          renderWeddingStep(3);
        };
        return;
      }

      // 4. 指輪の交換（タップまたはドラッグではめる）
      if (step === 3) {
        openOverlay(`
          <div class="kami-stage">
            ${ringFitted ? buildParticlesHtml("confetti") : ""}
            <div class="kami-topbar">
              <span>💍 指輪の交換</span>
              ${buildKamiStepsHtml(total, 3)}
            </div>
            <div class="kami-visual">
              ${window.Art.renderSceneArt(venueType, { className: "kami-visual-bg" })}
              <div class="wedding-couple-row">
                ${window.Avatar.renderPlayerAvatar(partnerName, { className: "wedding-couple-art" })}
                <span class="wedding-ring-bridge">${ringFitted ? "💍" : "♥"}</span>
                ${window.Art.renderCharaArt(pref, { className: "wedding-couple-art", svgSize: 96, mood: "love" })}
              </div>
            </div>
            <div class="kami-body">
              <div class="ring-exchange-box">
                <div style="font-size:13px;font-weight:900;color:var(--indigo);">
                  ${ringFitted
                    ? `${esc(pref.name)}の薬指に指輪がぴったりはまった！`
                    : `指輪をタップ（または右の指へなぞって）はめよう！`}
                </div>
                <div class="ring-track" id="ring-track">
                  ${ringFitted
                    ? `<div style="font-size:12px;font-weight:900;color:var(--green-dark);">誓い成立 ●</div>`
                    : `<button type="button" class="ring-draggable" id="ring-btn" aria-label="指輪をはめる">💍</button>`}
                  <div style="font-size:13px;font-weight:900;color:var(--indigo-sub);">→ → →</div>
                  <button type="button" class="ring-target-slot ${ringFitted ? "fitted" : ""}" id="ring-slot" aria-label="薬指">
                    ${ringFitted ? "💍" : "薬指"}
                  </button>
                </div>
                ${ringFitted
                  ? `<div class="ring-stamped-banner">◎ 指輪交換 完了！ ◎</div>`
                  : `<div style="font-size:11px;font-weight:800;color:var(--indigo-sub);">※ 💍ボタンをタップでも装着できます</div>`}
              </div>
            </div>
            <div class="kami-footer">
              <button type="button" class="btn-primary" id="wed-next" ${ringFitted ? "" : "disabled"}>披露宴へすすむ →</button>
            </div>
          </div>
        `, false, true);

        const completeRing = () => {
          if (ringFitted) return;
          ringFitted = true;
          window.Sound.ring();
          renderWeddingStep(3);
        };

        if (!ringFitted) {
          const ringBtn = elOverlay.querySelector("#ring-btn");
          const slotBtn = elOverlay.querySelector("#ring-slot");
          const track = elOverlay.querySelector("#ring-track");
          let startX = 0;
          let dragged = false;

          ringBtn.addEventListener("pointerdown", (e) => {
            startX = e.clientX;
            dragged = false;
            try { ringBtn.setPointerCapture(e.pointerId); } catch (_) {}
          });
          ringBtn.addEventListener("pointermove", (e) => {
            if (!startX) return;
            const dx = clamp(e.clientX - startX, 0, 190);
            if (dx > 8) dragged = true;
            ringBtn.style.transform = `translateX(${dx}px)`;
            if (dx > 120) {
              startX = 0;
              completeRing();
            }
          });
          ringBtn.addEventListener("pointerup", () => {
            if (!dragged) completeRing();
            else ringBtn.style.transform = "";
            startX = 0;
          });
          slotBtn.onclick = completeRing;
          track.onclick = (e) => {
            if (e.target === track) completeRing();
          };
        } else {
          elOverlay.querySelector("#wed-next").onclick = () => {
            window.Sound.tap();
            renderWeddingStep(4);
          };
        }
        return;
      }

      // 5. 披露宴（ほかの県からの祝電3通）
      if (step === 4) {
        openOverlay(`
          <div class="kami-stage">
            <div class="kami-topbar">
              <span>🥂 披露宴・祝電披露</span>
              ${buildKamiStepsHtml(total, 4)}
            </div>
            <div class="kami-visual">
              ${window.Art.renderSceneArt("reception", { className: "kami-visual-bg" })}
              <div class="kami-telop">
                <div class="kami-telop-sub">全国から届いたお祝いメッセージ</div>
                <h2 class="kami-telop-title">祝電のご披露</h2>
              </div>
            </div>
            <div class="kami-body">
              <div class="telegram-list">
                ${telegramGuests.map((gp) => {
                  const gex = getPrefExtra(gp.id);
                  return `
                    <div class="telegram-slip">
                      ${window.Art.renderCharaArt(gp, { className: "telegram-art", svgSize: 42, mood: "happy" })}
                      <div>
                        <div class="telegram-from">【祝電】${esc(gp.name)}より</div>
                        <div class="telegram-text">「${esc(gex.telegram || "ご結婚おめでとう！ 末永くお幸せに！")}」</div>
                      </div>
                    </div>
                  `;
                }).join("")}
              </div>
            </div>
            <div class="kami-footer">
              <button type="button" class="btn-primary" id="wed-next">結婚写真をとる 📷</button>
            </div>
          </div>
        `, false, true);
        elOverlay.querySelector("#wed-next").onclick = () => renderWeddingStep(5);
        return;
      }

      // 6. 結婚写真（額入り・アルバムと図鑑に保存）
      if (step === 5) {
        window.Sound.shutter();
        if (!photoSaved) {
          photoSaved = true;
          addAlbumPhoto({
            type: "wedding",
            prefId: pref.id,
            prefName: pref.name,
            partnerName,
            dateLabel: weddingDate,
            caption: `${partnerName} ＆ ${pref.name} 結婚記念`
          });
        }
        openOverlay(`
          <div class="kami-stage">
            <div class="camera-flash"></div>
            ${buildParticlesHtml("confetti")}
            <div class="kami-topbar">
              <span>🖼️ 額入り結婚写真</span>
              ${buildKamiStepsHtml(total, 5)}
            </div>
            <div class="kami-body" style="justify-content:center;">
              <div class="wedding-frame">
                <div class="wedding-frame-banner">HAPPY WEDDING</div>
                <div class="wedding-frame-portraits">
                  ${window.Avatar.renderPlayerAvatar(partnerName, { className: "wedding-frame-art" })}
                  <span class="modal-heart-bridge">💍</span>
                  ${window.Art.renderCharaArt(pref, { className: "wedding-frame-art", svgSize: 84, mood: "love" })}
                </div>
                <div class="wedding-frame-names">${esc(partnerName)} ＆ ${esc(pref.name)}</div>
                <div class="wedding-frame-date">${esc(weddingDate)}</div>
              </div>
              <div class="msg-sys-pill good">🖼️ 図鑑とアルバムに結婚写真を保存しました！</div>
            </div>
            <div class="kami-footer">
              <button type="button" class="btn-primary" id="wed-next">新婚生活の日記を読む →</button>
            </div>
          </div>
        `, false, true);
        elOverlay.querySelector("#wed-next").onclick = () => {
          window.Sound.tap();
          renderWeddingStep(6);
        };
        return;
      }

      // 7. 新婚生活（scene/home の上で日記風）
      openOverlay(`
        <div class="kami-stage">
          <div class="kami-topbar">
            <span>🏡 新婚生活の記録</span>
            ${buildKamiStepsHtml(total, 6)}
          </div>
          <div class="kami-visual">
            ${window.Art.renderSceneArt("home", { className: "kami-visual-bg" })}
            <div class="kami-telop">
              <div class="kami-telop-sub">末永くお幸せに</div>
              <h2 class="kami-telop-title">${esc(partnerName)} ＆ ${esc(pref.name)}の新生活</h2>
            </div>
          </div>
          <div class="kami-body">
            <div class="diary-page">
              <h3 class="diary-heading">新婚日記 — ${esc(weddingDate)}</h3>
              <p class="diary-text">${esc(pref.ending)}</p>
            </div>
          </div>
          <div class="kami-footer">
            <button type="button" class="btn-primary" id="end-zukan">📖 図鑑・アルバムを見る</button>
            <button type="button" class="btn-secondary" id="end-home">🏠 ホームに戻る（新婚バナー）</button>
            <button type="button" class="btn-ghost" id="end-newlife">🌱 新しい人生をはじめる</button>
          </div>
        </div>
      `, false, true);

      elOverlay.querySelector("#end-zukan").onclick = () => {
        window.Sound.tap();
        closeOverlay();
        state.tab = "zukan";
        state.zukanSubTab = "album";
        saveState();
        render();
      };
      elOverlay.querySelector("#end-home").onclick = () => {
        window.Sound.tap();
        closeOverlay();
        render();
      };
      elOverlay.querySelector("#end-newlife").onclick = () => {
        window.Sound.tap();
        closeOverlay();
        resetPlaythrough();
      };
    }

    renderWeddingStep(0);
  }

  // プロポーズ断られたときの全画面演出（暗転・背を向けて去る・他県からの慰め）
  function showProposalRejectionSequence(pref) {
    window.Sound.sad();
    const comforters = pickOtherPrefecturesForGuests(pref.id, 3);

    openOverlay(`
      <div class="kami-stage dark-mode">
        <div class="kami-topbar" style="background:var(--indigo-deep);border-bottom-color:var(--coral);">
          <span>💔 プロポーズ失敗…</span>
          <span>図鑑に記録</span>
        </div>
        <div class="kami-visual" style="border-bottom-color:var(--paper);">
          ${window.Art.renderSceneArt("night", { className: "kami-visual-bg" })}
          ${window.Art.renderCharaArt(pref, { className: "reject-stage-chara", svgSize: 112, mood: "pout" })}
        </div>
        <div class="kami-body">
          <div class="kami-speech" style="border-left-color:var(--indigo);">
            <span class="kami-speech-name">${esc(pref.name)}</span>
            <div>「${esc(pref.no)}」</div>
          </div>

          <div style="font-size:11.5px;font-weight:900;color:var(--mustard);margin-top:2px;">
            📩 ほかの都道府県から慰めのメッセージが届いた…
          </div>

          ${comforters.map((cp) => {
            const cex = getPrefExtra(cp.id);
            return `
              <div class="comfort-card">
                ${window.Art.renderCharaArt(cp, { className: "telegram-art", svgSize: 40, mood: "happy" })}
                <div>
                  <div class="telegram-from">${esc(cp.name)}より</div>
                  <div class="telegram-text">「${esc(cex.comfort || "どんまい！ またきっと良いご縁があるよ！")}」</div>
                </div>
              </div>
            `;
          }).join("")}
        </div>
        <div class="kami-footer">
          <button type="button" class="btn-primary" id="reject-ok-btn">前を向いて続ける</button>
        </div>
      </div>
    `, false, true);

    elOverlay.querySelector("#reject-ok-btn").onclick = () => {
      window.Sound.tap();
      closeOverlay();
    };
  }

  // 図鑑・新婚バナーから結婚写真と日記を再読するモーダル
  function showMarriageRecordModal(pref) {
    const rec = zukan[pref.id] || {};
    const partnerName = rec.partnerName || state.player.name || "あなた";
    const dateStr = rec.weddingDate || (rec.marriedDay ? `Day ${rec.marriedDay}` : "結婚記念");

    openOverlay(`
      <div class="modal-card marriage-modal">
        <div class="modal-kicker" style="background:var(--coral);color:var(--paper-light);">💍 結婚記録</div>
        <div class="wedding-frame" style="margin:6px auto 10px;">
          <div class="wedding-frame-banner">HAPPY WEDDING</div>
          <div class="wedding-frame-portraits">
            ${window.Avatar.renderPlayerAvatar(partnerName, { className: "wedding-frame-art" })}
            <span class="modal-heart-bridge">💍</span>
            ${window.Art.renderCharaArt(pref, { className: "wedding-frame-art", svgSize: 74, mood: "love" })}
          </div>
          <div class="wedding-frame-names">${esc(partnerName)} ＆ ${esc(pref.name)}</div>
          <div class="wedding-frame-date">${esc(dateStr)}</div>
        </div>
        <div class="quote-box">「${esc(pref.yes)}」</div>
        <div class="story-box">${esc(pref.ending)}</div>
        <div class="modal-actions">
          <button type="button" class="btn-primary" id="mar-rec-close">とじる</button>
        </div>
      </div>
    `, true);

    elOverlay.querySelector("#mar-rec-close").onclick = () => closeOverlay();
  }

  function showSingleEnding() {
    window.Sound.sad();
    zukan.__singleEndings = Number(zukan.__singleEndings || 0) + 1;
    saveZukan();
    const se = COMMON.singleEnding;
    const pool = PREFS.filter((p) => state.matches[p.id] || (zukan[p.id] && zukan[p.id].met));
    const speakers = shuffle(pool.length ? pool : PREFS).slice(0, Math.min(4, PREFS.length));

    openOverlay(`
      <div class="modal-card">
        <div class="modal-kicker">🌙 30日経過 — 独身エンディング</div>
        <h2 class="modal-title">${esc(se.title)}</h2>
        <p class="modal-sub">${esc(se.subtitle || "")}</p>
        <div class="story-box">${esc(se.text)}</div>
        <div class="single-quotes">
          ${speakers.map((p, i) => `
            <div class="single-quote-item">
              ${window.Art.renderCharaArt(p, { className: "msg-face-art", svgSize: 34, mood: "normal" })}
              <div><strong>${esc(p.name)}</strong>：${esc(se.quotes[i % se.quotes.length])}</div>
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

  // ---------- 8. 図鑑 ＆ アルバム ----------
  function renderZukanTab() {
    const stats = getZukanStats();
    const title = getCurrentTitle();
    const goalTotal = stats.total >= 47 ? 47 : stats.total;
    const subTab = state.zukanSubTab || "collection";

    const subTabHtml = `
      <div class="subtab-bar">
        <button type="button" class="subtab-btn ${subTab === "collection" ? "active" : ""}" data-zsub="collection">📖 都道府県図鑑</button>
        <button type="button" class="subtab-btn ${subTab === "album" ? "active" : ""}" data-zsub="album">📷 アルバム (${album.length})</button>
      </div>
    `;

    if (subTab === "album") {
      elTabContent.innerHTML = `
        <div class="zukan-view screen-enter">
          ${subTabHtml}
          <div class="section-heading">
            <h2>思い出アルバム</h2>
            <span>周回をこえて保存（${album.length}枚）</span>
          </div>
          ${album.length === 0 ? `
            <div class="empty-state">
              <div class="empty-emoji">📷</div>
              <h3 class="empty-title">まだ写真がありません</h3>
              <p class="empty-desc">デートで記念写真を撮ったり、結婚式を挙げるとここに並びます！</p>
            </div>
          ` : `
            <div class="album-grid">
              ${album.map((ph, idx) => {
                const p = PREF_MAP[ph.prefId];
                if (!p) return "";
                const isWed = ph.type === "wedding";
                return `
                  <button type="button" class="album-item ${isWed ? "wedding" : ""}" data-aidx="${idx}">
                    <div class="album-thumb">
                      ${isWed ? `
                        <div class="album-wedding-pair">
                          ${window.Avatar.renderPlayerAvatar(ph.partnerName || state.player.name, { className: "album-player-art" })}
                          ${window.Art.renderCharaArt(p, { svgSize: 48, mood: "love" })}
                        </div>
                      ` : `
                        ${window.Art.renderSpotArt(p, ph.spotIdx || 0, { className: "polaroid-bg" })}
                        ${window.Art.renderCharaArt(p, { className: "album-thumb-chara", svgSize: 40, mood: "love" })}
                      `}
                    </div>
                    <div class="album-title">${isWed ? "💍 " : "📷 "}${esc(ph.spotName || ph.caption || p.name)}</div>
                    <div class="album-meta">${esc(p.name)} · ${esc(ph.dateLabel || "")}</div>
                  </button>
                `;
              }).join("")}
            </div>
          `}
        </div>
      `;

      bindZukanSubTabs();
      elTabContent.querySelectorAll(".album-item").forEach((btn) => {
        btn.onclick = () => {
          window.Sound.tap();
          const ph = album[Number(btn.dataset.aidx)];
          if (ph) showAlbumPhotoModal(ph);
        };
      });
      return;
    }

    const filteredPrefs = PREFS.filter((p) => {
      const rec = zukan[p.id];
      if (zukanFilter === "met") return Boolean(rec && rec.met);
      if (zukanFilter === "married") return Boolean(rec && rec.married);
      return true;
    });

    elTabContent.innerHTML = `
      <div class="zukan-view screen-enter">
        ${subTabHtml}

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
          <span>結婚済タップで写真と日記</span>
        </div>

        <div class="zukan-filters">
          <button type="button" class="filter-pill ${zukanFilter === "all" ? "active" : ""}" data-filter="all">すべて (${stats.total})</button>
          <button type="button" class="filter-pill ${zukanFilter === "met" ? "active" : ""}" data-filter="met">出会った (${stats.met})</button>
          <button type="button" class="filter-pill ${zukanFilter === "married" ? "active" : ""}" data-filter="married">💍結婚 (${stats.married})</button>
        </div>

        ${filteredPrefs.length === 0 ? `
          <div class="empty-state" style="padding:18px 10px;">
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
                  ${rec.married ? `
                    <div class="zukan-married-frame" title="結婚写真">
                      ${window.Avatar.renderPlayerAvatar(rec.partnerName || state.player.name, { className: "zukan-player-art" })}
                      ${window.Art.renderCharaArt(p, { svgSize: 28, mood: "love" })}
                    </div>
                  ` : window.Art.renderCharaArt(p, { className: "zukan-tile-art", svgSize: 52, mood, silhouette: !rec.met })}
                  <div class="zukan-tile-name">${rec.met ? esc(p.name) : "？？？"}</div>
                  <div class="zukan-tile-stamps">
                    ${rec.married ? `<span class="stamp-mini married">💍結婚写真</span>` : ""}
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

    bindZukanSubTabs();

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
          showMarriageRecordModal(pref);
        } else {
          openOverlay(`
            <div class="modal-card">
              <div class="modal-kicker">📖 図鑑プロフィール</div>
              <h2 class="modal-title">${esc(pref.name)}（${esc(pref.kana)}）</h2>
              <div class="modal-avatars">
                ${window.Art.renderCharaArt(pref, { className: "modal-chara-art", svgSize: 84, mood: rec.rejected ? "pout" : "happy" })}
              </div>
              <div class="story-box">${esc(pref.bio)}</div>
              <p class="modal-sub">
                ${rec.rejected ? "💔 一度ふられた記録あり。<br>" : ""}
                結婚すると、ここに額入りの結婚写真と新生活の日記が保存されます！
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

  function bindZukanSubTabs() {
    elTabContent.querySelectorAll("[data-zsub]").forEach((btn) => {
      btn.onclick = () => {
        window.Sound.tap();
        state.zukanSubTab = btn.dataset.zsub;
        saveState();
        renderZukanTab();
      };
    });
  }

  function showAlbumPhotoModal(ph) {
    const pref = PREF_MAP[ph.prefId];
    if (!pref) return;
    if (ph.type === "wedding") {
      openOverlay(`
        <div class="modal-card marriage-modal">
          <div class="modal-kicker" style="background:var(--coral);color:var(--paper-light);">💍 アルバム：結婚写真</div>
          <div class="wedding-frame" style="margin:6px auto 10px;">
            <div class="wedding-frame-banner">HAPPY WEDDING</div>
            <div class="wedding-frame-portraits">
              ${window.Avatar.renderPlayerAvatar(ph.partnerName || state.player.name, { className: "wedding-frame-art" })}
              <span class="modal-heart-bridge">💍</span>
              ${window.Art.renderCharaArt(pref, { className: "wedding-frame-art", svgSize: 78, mood: "love" })}
            </div>
            <div class="wedding-frame-names">${esc(ph.partnerName || state.player.name)} ＆ ${esc(pref.name)}</div>
            <div class="wedding-frame-date">${esc(ph.dateLabel || "")}</div>
          </div>
          <div class="modal-actions">
            <button type="button" class="btn-primary" id="photo-close">とじる</button>
          </div>
        </div>
      `, true);
    } else {
      openOverlay(`
        <div class="modal-card">
          <div class="modal-kicker">📷 アルバム：デート写真</div>
          <div class="polaroid-card" style="margin:8px auto 12px;">
            <div class="polaroid-photo">
              ${window.Art.renderSpotArt(pref, ph.spotIdx || 0, { className: "polaroid-bg" })}
              ${window.Art.renderCharaArt(pref, { className: "polaroid-chara", svgSize: 78, mood: "love" })}
            </div>
            <div class="polaroid-caption">
              <span class="polaroid-place">${esc(ph.spotName || pref.name)}</span>
              <span class="polaroid-date">${esc(ph.dateLabel || "")}</span>
            </div>
          </div>
          <p class="modal-sub">${esc(ph.caption || `${pref.name}での思い出`)}</p>
          <div class="modal-actions">
            <button type="button" class="btn-primary" id="photo-close">とじる</button>
          </div>
        </div>
      `, true);
    }
    elOverlay.querySelector("#photo-close").onclick = () => closeOverlay();
  }

  // ---------- 9. 設定・リセット ----------
  function showSettingsModal() {
    openOverlay(`
      <div class="modal-card">
        <div class="modal-kicker">⚙️ 設定・プロフィール</div>
        <h2 class="modal-title">${esc(state.player.name)}さんの記録</h2>
        <div class="story-box">
          <div>出身：<strong>${esc(getHomeLabel(state.player.homeId))}</strong></div>
          <div>好きなタイプ：<strong>${esc(state.player.favType)}</strong></div>
          <div>現在：<strong>Day ${state.day} / ${MAX_DAYS}</strong>（行動 ${state.ap}/${MAX_AP}）</div>
          <div>所持おみやげ：<strong>${state.inventory.length}個</strong> ／ アルバム：<strong>${album.length}枚</strong></div>
        </div>
        <div class="modal-actions">
          ${!state.finished && state.day < MAX_DAYS ? `
            <button type="button" class="btn-secondary" id="set-sleep-btn">🌙 今日は寝て次の日へ進む</button>
          ` : ""}
          <button type="button" class="btn-primary" id="set-reset-btn">🌱 新しい人生をはじめる（図鑑・アルバムは残す）</button>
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
    const prevName = state.player.name;
    const prevHome = state.player.homeId;
    const prevFav = state.player.favType;
    state = createFreshState();
    activeSwipeOutcome = null;
    regDraft = { name: prevName, homeId: prevHome, favType: prevFav };
    saveState();
    render();
    showToast("新しい人生をスタートします（図鑑・アルバムはそのまま！）");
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
      elDebugBar.innerHTML = `<button type="button" id="dbg-open" style="color:inherit;font-weight:900;">🛠️ DEBUG</button>`;
      elDebugBar.querySelector("#dbg-open").onclick = () => {
        debugOpen = true;
        renderDebugBar();
      };
      return;
    }

    const forceLabel = debugForceOutcome === "win" ? "判定:必中" : (debugForceOutcome === "lose" ? "判定:必敗" : "判定:通常");

    elDebugBar.className = "debug-bar";
    elDebugBar.innerHTML = `
      <div class="debug-head">
        <span>🛠️ DEBUG Day ${state.day}/${MAX_DAYS} AP:${state.ap}</span>
        <button type="button" id="dbg-close" style="color:var(--paper);font-size:11px;font-weight:900;">たたむ</button>
      </div>
      <div class="debug-btns">
        <button type="button" class="debug-btn" data-dbg="kagawa">香川先頭</button>
        <button type="button" class="debug-btn ${debugForceOutcome ? "active" : ""}" data-dbg="force">${forceLabel}</button>
        <button type="button" class="debug-btn" data-dbg="day1">+1日</button>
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
    if (cmd === "kagawa") {
      if (PREF_MAP["kagawa"]) {
        delete state.matches["kagawa"];
        state.deck = ["kagawa"].concat(state.deck.filter((id) => id !== "kagawa"));
        activeSwipeOutcome = null;
        state.tab = "discover";
        saveState();
        render();
        showToast("DEBUG: 香川県を先頭に配置しました", "gold");
      }
      return;
    }
    if (cmd === "force") {
      debugForceOutcome = debugForceOutcome === null ? "lose" : (debugForceOutcome === "lose" ? "win" : null);
      renderDebugBar();
      showToast(`DEBUG: 判定モード → ${debugForceOutcome || "通常"}`);
      return;
    }
    if (cmd === "day1") { advanceDay(1); return; }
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
      // 香川が未マッチなら優先してマッチさせる（絵のテストがしやすい）
      const next = (!state.matches["kagawa"] && PREF_MAP["kagawa"]) || PREFS.find((p) => !state.matches[p.id]);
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
      showToast("DEBUG: 全マッチの好感度を更新しました");
      return;
    }
    if (cmd === "gifts") {
      const sampleIds = ["kagawa", "okayama", "hokkaido"].filter((id) => PREF_MAP[id]);
      const targets = sampleIds.length ? sampleIds.map((id) => PREF_MAP[id]) : PREFS.slice(0, 3);
      targets.forEach((p) => {
        const idx = p.id === "okayama" ? 1 : 0;
        state.inventory.push({
          uid: `dbg_${p.id}_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          name: p.products[idx] || p.products[0],
          fromId: p.id,
          fromName: p.name,
          itemIdx: idx
        });
      });
      // 現在選択中の相手の大好物も1つ入れる
      const activeId = state.selectedDatePrefId || Object.keys(state.matches)[0];
      const activeP = activeId && PREF_MAP[activeId];
      if (activeP && activeP.favorite) {
        const favName = Array.isArray(activeP.favorite) ? activeP.favorite[0] : activeP.favorite;
        const resolved = window.Art.resolveItemMeta({ name: favName, fromId: "special" });
        state.inventory.push({
          uid: `dbg_fav_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          name: favName,
          fromId: resolved.fromId || "special",
          fromName: (resolved.ownerPref && resolved.ownerPref.name) || "ご当地市場",
          itemIdx: resolved.idx
        });
      }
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
