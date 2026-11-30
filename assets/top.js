/* ==========================================================================
   おやすみコーディング — トップページ インタラクション制御
   ・時間帯による部屋の切り替え（隠しボタンで順送り可能）
   ・プレゼント箱の生成、開封アニメーション、星紙吹雪、localStorage保存
   ・寝言の吹き出し、流れ星、モーダル（フォーカス管理・Esc対応）
   ========================================================================== */

(function () {
  "use strict";

  // 開封状態の保存キー
  var STORAGE_KEY = "oyasumi_coding_opened_nights";

  // シーン上の箱の山に表示する最大個数（増えても天井にあふれないように）
  var MAX_STACK_BOXES = 5;

  // 時間帯の順番と表示ラベル
  var TIME_MODES = [
    { id: "night", label: "夜" },
    { id: "dawn", label: "明け方" },
    { id: "day", label: "昼" },
    { id: "dusk", label: "夕方" }
  ];

  // wrap 未指定時に番号から自動選択するくすみパステル包装紙プリセット
  var WRAP_PRESETS = [
    { paper: "#e98a7b", pattern: "stripe", ribbon: "#fff4c8" }, // コーラル
    { paper: "#8ec5b4", pattern: "dots", ribbon: "#faf5ea" },   // ミント
    { paper: "#b3a4cc", pattern: "stars", ribbon: "#fff4c8" },  // ラベンダー
    { paper: "#dfbe6f", pattern: "check", ribbon: "#faf4e6" },  // マスタード
    { paper: "#8aa8c7", pattern: "dots", ribbon: "#fff4c8" },   // くすみブルー
    { paper: "#e3a88d", pattern: "stripe", ribbon: "#f8f1e4" }  // ピーチ
  ];

  var ALLOWED_PATTERNS = { stripe: true, dots: true, stars: true, check: true };

  // 寝ている人をタップしたときの寝言（10種類）
  var SLEEP_TALKS = [
    "むにゃ…あと5分…",
    "そのバグ…明日なおす…",
    "モカ…おかわり…",
    "git push…しといて…",
    "ひつじが…1024匹…",
    "CSS…中央ぞろえ…できた…",
    "セミコロン…どこいった…",
    "あした…リリース…すやぁ…",
    "Ctrl+Z…夢をやりなおす…",
    "枕元の箱…なんだろ…"
  ];

  // 状態管理
  var nights = Array.isArray(window.NIGHTS) ? window.NIGHTS : [];
  var openedSet = loadOpenedSet();
  var currentTimeId = detectTimeMode(new Date().getHours());
  var lastSleepTalkIndex = -1;
  var speechTimer = null;
  var isBoxAnimating = false;
  var lastFocusedEl = null;
  var modalHideTimer = null;

  // DOM 参照
  var rootEl = document.documentElement;
  var timeToggleBtn = document.getElementById("timeToggle");
  var timeBadgeText = document.getElementById("timeBadgeText");
  var moonBtn = document.getElementById("moonBtn");
  var shootingStarEl = document.getElementById("shootingStar");
  var bedBtn = document.getElementById("bedBtn");
  var speechBubble = document.getElementById("speechBubble");
  var speechText = document.getElementById("speechText");
  var giftStackEl = document.getElementById("giftStack");
  var archiveListEl = document.getElementById("archiveList");
  var confettiLayer = document.getElementById("confettiLayer");
  var wallClockEl = document.getElementById("wallClock");
  var clockHourHand = document.getElementById("clockHourHand");
  var clockMinuteHand = document.getElementById("clockMinuteHand");
  var clockSecondHand = document.getElementById("clockSecondHand");

  // モーダル関連 DOM
  var modalBackdrop = document.getElementById("nightModal");
  var modalCard = document.getElementById("modalCard");
  var modalRibbon = document.getElementById("modalRibbon");
  var modalCloseBtn = document.getElementById("modalClose");
  var modalNightNo = document.getElementById("modalNightNo");
  var modalDate = document.getElementById("modalDate");
  var modalTitle = document.getElementById("modalTitle");
  var modalDesc = document.getElementById("modalDesc");
  var modalSleepRange = document.getElementById("modalSleepRange");
  var modalOvertime = document.getElementById("modalOvertime");
  var modalLogList = document.getElementById("modalLogList");
  var modalCta = document.getElementById("modalCta");

  // prefers-reduced-motion の判定
  function prefersReducedMotion() {
    return (
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  }

  // localStorage から開封済みの夜番号を読み込む（try/catch必須）
  function loadOpenedSet() {
    var result = {};
    try {
      var raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          for (var i = 0; i < parsed.length; i++) {
            result[String(parsed[i])] = true;
          }
        }
      }
    } catch (_err) {
      // プライベートブラウズや file:// 制限時はメモリ内状態のみで動作
    }
    return result;
  }

  // 開封済みの夜番号を localStorage に保存する（try/catch必須）
  function saveOpenedSet() {
    try {
      var list = Object.keys(openedSet).map(function (k) {
        return Number(k);
      });
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    } catch (_err) {
      // 保存できない環境でもエラーにしない
    }
  }

  function isNightOpened(no) {
    return Boolean(openedSet[String(no)]);
  }

  function markNightOpened(no) {
    openedSet[String(no)] = true;
    saveOpenedSet();
    syncOpenedStates();
  }

  // 時刻から時間帯を判定
  // 夜 20:00-3:59 / 明け方 4:00-6:59 / 昼 7:00-16:59 / 夕方 17:00-19:59
  function detectTimeMode(hour) {
    if (hour >= 4 && hour <= 6) return "dawn";
    if (hour >= 7 && hour <= 16) return "day";
    if (hour >= 17 && hour <= 19) return "dusk";
    return "night";
  }

  // 部屋の時間帯を反映
  function applyTimeMode(modeId) {
    currentTimeId = modeId;
    rootEl.setAttribute("data-time", modeId);

    var label = "夜";
    for (var i = 0; i < TIME_MODES.length; i++) {
      if (TIME_MODES[i].id === modeId) {
        label = TIME_MODES[i].label;
        break;
      }
    }

    if (timeBadgeText) {
      timeBadgeText.textContent = "いまの部屋：" + label;
    }

    clearSpeechTimer();

    if (modeId === "day") {
      // 昼は空っぽのふとん＋「かみは もう起きてます」の吹き出し
      if (bedBtn) {
        bedBtn.setAttribute("aria-label", "空っぽのベッドをタップする");
      }
      showSpeech("かみは もう起きてます", 0);
    } else {
      if (bedBtn) {
        bedBtn.setAttribute("aria-label", "ベッドで寝ている人をタップして寝言を聞く");
      }
      hideSpeech();
    }
  }

  // 右下の隠しボタン：時間帯を順に切り替え
  function cycleTimeMode() {
    var idx = 0;
    for (var i = 0; i < TIME_MODES.length; i++) {
      if (TIME_MODES[i].id === currentTimeId) {
        idx = i;
        break;
      }
    }
    var nextMode = TIME_MODES[(idx + 1) % TIME_MODES.length];
    applyTimeMode(nextMode.id);
  }

  // 吹き出しの表示制御
  function clearSpeechTimer() {
    if (speechTimer !== null) {
      window.clearTimeout(speechTimer);
      speechTimer = null;
    }
  }

  function showSpeech(message, durationMs, onDone) {
    if (!speechBubble || !speechText) return;
    clearSpeechTimer();
    speechText.textContent = message;
    speechBubble.classList.add("is-visible");

    if (durationMs > 0) {
      speechTimer = window.setTimeout(function () {
        if (typeof onDone === "function") {
          onDone();
        } else {
          hideSpeech();
        }
      }, durationMs);
    }
  }

  function hideSpeech() {
    if (!speechBubble) return;
    clearSpeechTimer();
    speechBubble.classList.remove("is-visible");
  }

  // ベッドタップ時の反応（夜などはランダム寝言、昼は「（いない）」）
  function handleBedTap() {
    if (currentTimeId === "day") {
      showSpeech("（いない）", 2600, function () {
        if (currentTimeId === "day") {
          showSpeech("かみは もう起きてます", 0);
        }
      });
      return;
    }

    var nextIndex = Math.floor(Math.random() * SLEEP_TALKS.length);
    if (SLEEP_TALKS.length > 1 && nextIndex === lastSleepTalkIndex) {
      nextIndex = (nextIndex + 1) % SLEEP_TALKS.length;
    }
    lastSleepTalkIndex = nextIndex;
    showSpeech(SLEEP_TALKS[nextIndex], 3800);
  }

  // 窓の月タップ時：流れ星を1つ流す
  function triggerShootingStar() {
    if (!shootingStarEl) return;

    if (prefersReducedMotion()) {
      shootingStarEl.style.opacity = "1";
      window.setTimeout(function () {
        shootingStarEl.style.opacity = "";
      }, 450);
      return;
    }

    shootingStarEl.classList.remove("is-shooting");
    // 再描画を強制して連続タップでも毎回流れるようにする
    void shootingStarEl.getBoundingClientRect();
    shootingStarEl.classList.add("is-shooting");
  }

  // 包装紙スタイルを解決（指定がなければ番号から自動決定）
  function resolveWrap(night) {
    var num = typeof night.no === "number" && night.no > 0 ? night.no : 1;
    var fallback = WRAP_PRESETS[(num - 1) % WRAP_PRESETS.length];
    var w = night.wrap || {};
    var pattern = ALLOWED_PATTERNS[w.pattern] ? w.pattern : fallback.pattern;
    return {
      paper: w.paper || fallback.paper,
      pattern: pattern,
      ribbon: w.ribbon || fallback.ribbon
    };
  }

  // 日付 "2026-11-30" を荷札用の "11/30" に変換
  function formatShortDate(dateStr) {
    if (typeof dateStr !== "string") return "";
    var parts = dateStr.split("-");
    if (parts.length === 3) {
      return Number(parts[1]) + "/" + Number(parts[2]);
    }
    return dateStr;
  }

  // 日付 "2026-11-30" を表示用の "2026.11.30" に変換
  function formatFullDate(dateStr) {
    if (typeof dateStr !== "string") return "";
    return dateStr.replace(/-/g, ".");
  }

  // リボンの蝶結びSVG要素を作成
  function createBowSvg() {
    var svgNS = "http://www.w3.org/2000/svg";
    var svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("viewBox", "0 0 56 24");
    svg.setAttribute("class", "gift-bow");
    svg.setAttribute("aria-hidden", "true");

    var leftLoop = document.createElementNS(svgNS, "path");
    leftLoop.setAttribute("d", "M28 19 C15 21 5 11 11 5 C16 0 24 8 28 16 Z");
    leftLoop.setAttribute("fill", "currentColor");

    var rightLoop = document.createElementNS(svgNS, "path");
    rightLoop.setAttribute("d", "M28 19 C41 21 51 11 45 5 C40 0 32 8 28 16 Z");
    rightLoop.setAttribute("fill", "currentColor");

    var knot = document.createElementNS(svgNS, "circle");
    knot.setAttribute("cx", "28");
    knot.setAttribute("cy", "17");
    knot.setAttribute("r", "4.5");
    knot.setAttribute("fill", "currentColor");

    svg.appendChild(leftLoop);
    svg.appendChild(rightLoop);
    svg.appendChild(knot);
    return svg;
  }

  // 枕元のプレゼント箱の山を描画（新しい夜ほど上）
  function renderGiftStack() {
    if (!giftStackEl) return;
    giftStackEl.textContent = "";

    var visibleNights = nights.slice(0, MAX_STACK_BOXES);
    var offsets = [0, -4, 5, -3, 4];

    visibleNights.forEach(function (night, idx) {
      var wrap = resolveWrap(night);
      var opened = isNightOpened(night.no);

      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "gift-box pattern-" + wrap.pattern + (opened ? " is-opened" : "");
      btn.dataset.nightNo = String(night.no);
      btn.style.setProperty("--paper", wrap.paper);
      btn.style.setProperty("--ribbon", wrap.ribbon);

      // 複数箱が積まれたときに手積み感のあるわずかなズレをつける
      if (visibleNights.length > 1) {
        btn.style.marginLeft = offsets[idx % offsets.length] + "px";
      }

      btn.setAttribute(
        "aria-label",
        "第" + night.no + "夜「" + night.title + "」のプレゼント箱をあける（" + (opened ? "開封済み" : "未開封") + "）"
      );

      // ふた＋リボン結び＋NEWバッジ
      var lid = document.createElement("span");
      lid.className = "gift-lid";
      lid.appendChild(createBowSvg());

      var newBadge = document.createElement("span");
      newBadge.className = "gift-new-badge";
      newBadge.textContent = "NEW";
      lid.appendChild(newBadge);

      // ふたが開いたときに見える内側のフチ
      var innerLip = document.createElement("span");
      innerLip.className = "gift-inner-lip";

      // 箱本体＋十字リボン
      var body = document.createElement("span");
      body.className = "gift-body";

      var ribbonV = document.createElement("span");
      ribbonV.className = "gift-ribbon-v";
      var ribbonH = document.createElement("span");
      ribbonH.className = "gift-ribbon-h";
      body.appendChild(ribbonV);
      body.appendChild(ribbonH);

      // 小さな荷札：「第1夜」「11/30」
      var tag = document.createElement("span");
      tag.className = "gift-tag";
      var tagNo = document.createElement("span");
      tagNo.className = "gift-tag-no";
      tagNo.textContent = "第" + night.no + "夜";
      var tagDate = document.createElement("span");
      tagDate.className = "gift-tag-date";
      tagDate.textContent = formatShortDate(night.date);
      tag.appendChild(tagNo);
      tag.appendChild(tagDate);

      // 開封済みスタンプ
      var stamp = document.createElement("span");
      stamp.className = "gift-opened-stamp";
      stamp.textContent = "あけた";

      btn.appendChild(lid);
      btn.appendChild(innerLip);
      btn.appendChild(body);
      btn.appendChild(tag);
      btn.appendChild(stamp);

      btn.addEventListener("click", function () {
        handleGiftBoxTap(btn, night);
      });

      giftStackEl.appendChild(btn);
    });

    // シーンに収まりきらない古い夜がある場合、下の一覧へ誘導
    if (nights.length > MAX_STACK_BOXES) {
      var moreLink = document.createElement("a");
      moreLink.className = "stack-more-link";
      moreLink.href = "#archive";
      moreLink.textContent = "ほか " + (nights.length - MAX_STACK_BOXES) + " 夜をみる ↓";
      giftStackEl.appendChild(moreLink);
    }
  }

  // 小さな星の紙吹雪を箱のフタ付近から散らす
  function spawnStarConfetti(boxEl, wrap) {
    if (!confettiLayer || prefersReducedMotion()) return;

    var rect = boxEl.getBoundingClientRect();
    var originX = rect.left + rect.width / 2;
    var originY = rect.top + 26;

    var colors = ["#fff4c8", "#ffc27a", wrap.paper, wrap.ribbon, "#ffffff"];
    var svgNS = "http://www.w3.org/2000/svg";
    var count = 14;

    for (var i = 0; i < count; i++) {
      var angle = (-155 + (130 / (count - 1)) * i + (Math.random() * 14 - 7)) * (Math.PI / 180);
      var distance = 58 + Math.random() * 72;
      var dx = Math.cos(angle) * distance;
      var dy = Math.sin(angle) * distance - 12;
      var rot = Math.round(Math.random() * 260 - 130) + "deg";
      var size = 10 + Math.round(Math.random() * 7);

      var star = document.createElementNS(svgNS, "svg");
      star.setAttribute("viewBox", "0 0 20 20");
      star.setAttribute("class", "confetti-star");
      star.style.left = originX + "px";
      star.style.top = originY + "px";
      star.style.width = size + "px";
      star.style.height = size + "px";
      star.style.setProperty("--dx", dx.toFixed(1) + "px");
      star.style.setProperty("--dy", dy.toFixed(1) + "px");
      star.style.setProperty("--rot", rot);
      star.style.animationDelay = (Math.random() * 0.08).toFixed(2) + "s";

      var path = document.createElementNS(svgNS, "path");
      path.setAttribute("d", "M10 1.5 L12.4 7.3 L18.5 7.8 L13.8 11.9 L15.2 18 L10 14.7 L4.8 18 L6.2 11.9 L1.5 7.8 L7.6 7.3 Z");
      path.setAttribute("fill", colors[i % colors.length]);
      star.appendChild(path);

      confettiLayer.appendChild(star);

      (function (el) {
        window.setTimeout(function () {
          if (el.parentNode) el.parentNode.removeChild(el);
        }, 1050);
      })(star);
    }
  }

  // プレゼント箱タップ時：ぷるぷる震える → ふたがポンと飛ぶ → 星の紙吹雪 → モーダル表示
  function handleGiftBoxTap(boxEl, night) {
    if (isBoxAnimating) return;

    if (prefersReducedMotion()) {
      markNightOpened(night.no);
      openModal(night, boxEl);
      return;
    }

    isBoxAnimating = true;
    var wrap = resolveWrap(night);

    // 1. 箱がぷるぷる震える
    boxEl.classList.add("is-shaking");

    window.setTimeout(function () {
      boxEl.classList.remove("is-shaking");
      // 2. ふたがポンと飛ぶ ＋ 星の紙吹雪
      boxEl.classList.add("is-popping");
      spawnStarConfetti(boxEl, wrap);
      markNightOpened(night.no);

      // 3. 少し間をおいてモーダルカードを表示
      window.setTimeout(function () {
        boxEl.classList.remove("is-popping");
        isBoxAnimating = false;
        openModal(night, boxEl);
      }, 340);
    }, 320);
  }

  // 「これまでの夜」一覧カードを描画
  function renderArchiveList() {
    if (!archiveListEl) return;
    archiveListEl.textContent = "";
    archiveListEl.classList.toggle("is-single", nights.length === 1);

    nights.forEach(function (night) {
      var wrap = resolveWrap(night);
      var opened = isNightOpened(night.no);

      var article = document.createElement("article");
      article.className = "archive-card";
      article.dataset.nightNo = String(night.no);
      article.style.setProperty("--paper", wrap.paper);
      article.style.setProperty("--ribbon", wrap.ribbon);

      var strip = document.createElement("div");
      strip.className = "archive-card-strip";
      strip.setAttribute("aria-hidden", "true");

      var inner = document.createElement("div");
      inner.className = "archive-card-inner";

      // メタ情報（第N夜・日付・NEW/あけた）
      var meta = document.createElement("div");
      meta.className = "archive-card-meta";

      var noBadge = document.createElement("span");
      noBadge.className = "archive-no";
      noBadge.textContent = "第" + night.no + "夜";

      var timeEl = document.createElement("time");
      timeEl.setAttribute("datetime", night.date || "");
      timeEl.textContent = formatFullDate(night.date);

      var statusEl = document.createElement("span");
      statusEl.className = "archive-status " + (opened ? "is-opened" : "is-new");
      statusEl.textContent = opened ? "あけた" : "NEW";

      meta.appendChild(noBadge);
      meta.appendChild(timeEl);
      meta.appendChild(statusEl);

      // タイトルと説明
      var heading = document.createElement("h3");
      heading.className = "archive-card-title";
      heading.textContent = night.title;

      var desc = document.createElement("p");
      desc.className = "archive-card-desc";
      desc.textContent = night.desc;

      // 就寝・夜なべ時間
      var timeInfo = document.createElement("p");
      timeInfo.className = "archive-card-time";
      timeInfo.textContent =
        "🛏 " + night.slept + " おやすみ → ☀ " + night.done + " 完成（夜なべ：" + night.overtime + "）";

      // ボタン類
      var actions = document.createElement("div");
      actions.className = "archive-card-actions";

      var logBtn = document.createElement("button");
      logBtn.type = "button";
      logBtn.className = "archive-btn-log";
      logBtn.textContent = "実況ログを見る";
      logBtn.addEventListener("click", function () {
        markNightOpened(night.no);
        openModal(night, logBtn);
      });

      var openLink = document.createElement("a");
      openLink.className = "archive-btn-open";
      openLink.href = night.url;
      openLink.textContent = "あけてみる →";
      openLink.addEventListener("click", function () {
        markNightOpened(night.no);
      });

      actions.appendChild(logBtn);
      actions.appendChild(openLink);

      inner.appendChild(meta);
      inner.appendChild(heading);
      inner.appendChild(desc);
      inner.appendChild(timeInfo);
      inner.appendChild(actions);

      article.appendChild(strip);
      article.appendChild(inner);
      archiveListEl.appendChild(article);
    });
  }

  // シーン上の箱と一覧カードの開封済み表示を同期
  function syncOpenedStates() {
    if (giftStackEl) {
      var boxes = giftStackEl.querySelectorAll(".gift-box");
      boxes.forEach(function (box) {
        var no = box.dataset.nightNo;
        var opened = isNightOpened(no);
        box.classList.toggle("is-opened", opened);
        var night = findNightByNo(no);
        if (night) {
          box.setAttribute(
            "aria-label",
            "第" + night.no + "夜「" + night.title + "」のプレゼント箱をあける（" + (opened ? "開封済み" : "未開封") + "）"
          );
        }
      });
    }

    if (archiveListEl) {
      var cards = archiveListEl.querySelectorAll(".archive-card");
      cards.forEach(function (card) {
        var no = card.dataset.nightNo;
        var opened = isNightOpened(no);
        var badge = card.querySelector(".archive-status");
        if (badge) {
          badge.className = "archive-status " + (opened ? "is-opened" : "is-new");
          badge.textContent = opened ? "あけた" : "NEW";
        }
      });
    }
  }

  function findNightByNo(no) {
    for (var i = 0; i < nights.length; i++) {
      if (String(nights[i].no) === String(no)) return nights[i];
    }
    return null;
  }

  // ==========================================================================
  // モーダル制御（Esc・背景クリック・フォーカストラップ対応）
  // ==========================================================================
  function getFocusableElements(container) {
    return Array.prototype.slice.call(
      container.querySelectorAll(
        'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )
    );
  }

  function openModal(night, triggerEl) {
    if (!modalBackdrop || !modalCard) return;

    if (modalHideTimer !== null) {
      window.clearTimeout(modalHideTimer);
      modalHideTimer = null;
    }

    lastFocusedEl = triggerEl || document.activeElement;
    var wrap = resolveWrap(night);

    modalRibbon.style.setProperty("--paper", wrap.paper);
    modalRibbon.style.setProperty("--ribbon", wrap.ribbon);

    modalNightNo.textContent = "第" + night.no + "夜";
    modalDate.setAttribute("datetime", night.date || "");
    modalDate.textContent = formatFullDate(night.date);
    modalTitle.textContent = night.title;
    modalDesc.textContent = night.desc;
    modalSleepRange.textContent = "🛏 " + night.slept + " おやすみ → ☀ " + night.done + " 完成";
    modalOvertime.textContent = "Claude の夜なべ：" + night.overtime;
    modalCta.setAttribute("href", night.url);

    // 夜中の実況ログを描画
    modalLogList.textContent = "";
    var logs = Array.isArray(night.log) ? night.log : [];
    logs.forEach(function (entry) {
      var li = document.createElement("li");
      li.className = "modal-log-item";

      var t = document.createElement("span");
      t.className = "modal-log-time";
      t.textContent = entry[0] || "";

      var text = document.createElement("span");
      text.className = "modal-log-text";
      text.textContent = entry[1] || "";

      li.appendChild(t);
      li.appendChild(text);
      modalLogList.appendChild(li);
    });

    modalBackdrop.hidden = false;
    document.body.classList.add("modal-open");
    modalCard.scrollTop = 0;

    window.requestAnimationFrame(function () {
      modalBackdrop.classList.add("is-open");
      modalCard.focus();
    });

    document.addEventListener("keydown", handleModalKeydown);
  }

  function closeModal() {
    if (!modalBackdrop || modalBackdrop.hidden) return;

    modalBackdrop.classList.remove("is-open");
    document.body.classList.remove("modal-open");
    document.removeEventListener("keydown", handleModalKeydown);

    var finishHide = function () {
      modalBackdrop.hidden = true;
      if (lastFocusedEl && typeof lastFocusedEl.focus === "function") {
        lastFocusedEl.focus();
      }
      lastFocusedEl = null;
    };

    if (prefersReducedMotion()) {
      finishHide();
    } else {
      modalHideTimer = window.setTimeout(finishHide, 280);
    }
  }

  function handleModalKeydown(e) {
    if (e.key === "Escape") {
      e.preventDefault();
      closeModal();
      return;
    }

    // Tab キーでモーダル内にフォーカスを閉じ込める
    if (e.key === "Tab") {
      var focusables = getFocusableElements(modalCard);
      if (focusables.length === 0) {
        e.preventDefault();
        modalCard.focus();
        return;
      }

      var first = focusables[0];
      var last = focusables[focusables.length - 1];

      if (e.shiftKey) {
        if (document.activeElement === first || document.activeElement === modalCard) {
          e.preventDefault();
          last.focus();
        }
      } else if (document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  }

  // 壁かけ時計：本物の現在時刻を指して1秒ごとに針を進める
  function updateWallClock() {
    if (!clockHourHand || !clockMinuteHand || !clockSecondHand) return;

    var now = new Date();
    var hours = now.getHours();
    var minutes = now.getMinutes();
    var seconds = now.getSeconds();

    var secDeg = seconds * 6;
    var minDeg = minutes * 6 + seconds * 0.1;
    var hourDeg = (hours % 12) * 30 + minutes * 0.5 + seconds * (0.5 / 60);

    clockHourHand.setAttribute("transform", "rotate(" + hourDeg.toFixed(2) + " 60 64)");
    clockMinuteHand.setAttribute("transform", "rotate(" + minDeg.toFixed(2) + " 60 64)");
    clockSecondHand.setAttribute("transform", "rotate(" + secDeg.toFixed(2) + " 60 64)");

    if (wallClockEl) {
      var hh = String(hours).padStart(2, "0");
      var mm = String(minutes).padStart(2, "0");
      wallClockEl.setAttribute("aria-label", "壁かけ時計（現在 " + hh + ":" + mm + "）");
    }
  }

  function startWallClock() {
    updateWallClock();
    window.setInterval(updateWallClock, 1000);
  }

  // イベント登録と初期化
  function init() {
    applyTimeMode(currentTimeId);
    startWallClock();
    renderGiftStack();
    renderArchiveList();

    if (timeToggleBtn) {
      timeToggleBtn.addEventListener("click", cycleTimeMode);
    }

    if (bedBtn) {
      bedBtn.addEventListener("click", handleBedTap);
    }

    if (moonBtn) {
      moonBtn.addEventListener("click", triggerShootingStar);
    }

    if (modalCloseBtn) {
      modalCloseBtn.addEventListener("click", closeModal);
    }

    if (modalBackdrop) {
      modalBackdrop.addEventListener("click", function (e) {
        if (e.target === modalBackdrop) {
          closeModal();
        }
      });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
