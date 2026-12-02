// 第2夜「自販機」描画モジュール（自販機筐体・缶/PET/瓶/紙パック・本物の7セグメントLED・蛾）
(function () {
  "use strict";

  const SVG_NS = "http://www.w3.org/2000/svg";

  // 7セグメントLEDのセグメント座標（viewBox 0 0 28 46、フォント不使用）
  //   aaa
  //  f   b
  //   ggg
  //  e   c
  //   ddd
  const SEG_POLYGONS = {
    a: "5,2 23,2 20,6 8,6",
    b: "24,3 26,5 25,21 22,22 20,19 21,7",
    c: "22,24 25,25 24,41 22,43 19,39 20,27",
    d: "6,44 21,44 18,40 9,40",
    e: "4,25 7,24 6,39 3,43 2,41 3,26",
    f: "5,3 8,7 7,19 4,22 2,21 3,5",
    g: "6,23 9,20 19,20 22,23 19,26 9,26"
  };

  const SEG_MAP = {
    "0": ["a", "b", "c", "d", "e", "f"],
    "1": ["b", "c"],
    "2": ["a", "b", "g", "e", "d"],
    "3": ["a", "b", "g", "c", "d"],
    "4": ["f", "g", "b", "c"],
    "5": ["a", "f", "g", "c", "d"],
    "6": ["a", "f", "e", "d", "c", "g"],
    "7": ["a", "b", "c", "f"],
    "8": ["a", "b", "c", "d", "e", "f", "g"],
    "9": ["a", "b", "c", "d", "f", "g"],
    "-": ["g"],
    " ": []
  };

  const VALID_PATTERNS = new Set(["stripe", "dot", "wave", "plain", "check", "sun"]);

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  /**
   * 本物の7セグメントLED（SVGポリゴン）を生成
   */
  function createSevenSeg(digitCount, small) {
    const wrap = el("div", "seg-window" + (small ? " seg-sm" : ""));
    wrap.setAttribute("aria-live", "off");
    const digits = [];

    for (let i = 0; i < digitCount; i++) {
      const svg = document.createElementNS(SVG_NS, "svg");
      svg.setAttribute("viewBox", "0 0 28 46");
      svg.setAttribute("class", "seg-digit");
      svg.setAttribute("aria-hidden", "true");

      const segs = {};
      for (const [key, pts] of Object.entries(SEG_POLYGONS)) {
        const poly = document.createElementNS(SVG_NS, "polygon");
        poly.setAttribute("points", pts);
        poly.setAttribute("class", "seg-poly");
        svg.appendChild(poly);
        segs[key] = poly;
      }
      wrap.appendChild(svg);
      digits.push(segs);
    }

    wrap._digits = digits;
    setSevenSeg(wrap, " ".repeat(digitCount));
    return wrap;
  }

  /**
   * 7セグメントLEDに文字列（例: " 130", "7777", "----"）を表示
   */
  function setSevenSeg(wrap, rawText) {
    if (!wrap || !wrap._digits) return;
    const digits = wrap._digits;
    const str = String(rawText).slice(-digits.length).padStart(digits.length, " ");
    for (let i = 0; i < digits.length; i++) {
      const ch = str[i];
      const active = SEG_MAP[ch] || [];
      const segs = digits[i];
      for (const key in segs) {
        if (active.indexOf(key) !== -1) {
          segs[key].classList.add("on");
        } else {
          segs[key].classList.remove("on");
        }
      }
    }
  }

  /**
   * 飲料パッケージ（缶・ペットボトル・瓶・紙パック）をCSS/DOMで精密生成
   */
  function createDrinkElement(item, opts) {
    const options = opts || {};
    const size = options.size || "shelf"; // 'shelf' | 'card' | 'mini' | 'chute'
    const isMystery = Boolean(options.mystery);
    const isSilhouette = Boolean(options.silhouette);

    const type = isMystery
      ? "can"
      : (item && ["can", "pet", "bottle", "pack"].includes(item.type) ? item.type : "can");

    const colors = (item && Array.isArray(item.colors) && item.colors.length >= 3)
      ? item.colors
      : ["#355c7d", "#c0d6e4", "#ffffff"];

    const pattern = (item && VALID_PATTERNS.has(item.pattern)) ? item.pattern : "plain";
    const name = isMystery ? "？" : (item && item.name ? item.name : "なにか");
    const copy = isMystery ? "なにがでるかな" : (item && item.copy ? item.copy : "");
    const volume = isMystery ? "" : (item && item.volume ? item.volume : "");

    const root = el("div", `drink drink-${type} size-${size}` +
      (isMystery ? " is-mystery" : "") +
      (isSilhouette ? " is-silhouette" : ""));

    root.style.setProperty("--c-base", colors[0]);
    root.style.setProperty("--c-accent", colors[1]);
    root.style.setProperty("--c-text", colors[2]);

    function buildLabel(extraClass) {
      const label = el("div", `drink-label pat-${pattern} ${extraClass || ""}`);
      if (!isSilhouette) {
        if (copy && !isMystery) {
          label.appendChild(el("span", "drink-copy", copy.slice(0, 7)));
        }
        const maxLen = size === "card"
          ? 8
          : ((type === "pet" || type === "bottle") ? 5 : 6);
        const cleanName = isMystery
          ? "？"
          : name.replace(/[（(][^）)]*[）)]/g, "").trim() || name;
        const shortName = isMystery
          ? "？"
          : (cleanName.length > maxLen ? cleanName.slice(0, maxLen) : cleanName);
        const nameEl = el("span", "drink-name", shortName);
        if (!isMystery && shortName.length <= 4) {
          nameEl.classList.add("is-short");
        }
        label.appendChild(nameEl);
        if (volume && size === "card") {
          label.appendChild(el("span", "drink-vol", volume.slice(0, 6)));
        }
      }
      return label;
    }

    if (type === "can") {
      root.appendChild(el("div", "can-lid"));
      root.appendChild(el("div", "can-shoulder"));
      root.appendChild(buildLabel("can-body"));
      root.appendChild(el("div", "can-base"));
    } else if (type === "pet") {
      root.appendChild(el("div", "pet-cap"));
      root.appendChild(el("div", "pet-neck"));
      root.appendChild(el("div", "pet-shoulder"));
      root.appendChild(buildLabel("pet-label"));
      root.appendChild(el("div", "pet-bottom"));
    } else if (type === "bottle") {
      root.appendChild(el("div", "btl-cap"));
      root.appendChild(el("div", "btl-neck"));
      root.appendChild(el("div", "btl-shoulder"));
      const body = el("div", "btl-body");
      body.appendChild(buildLabel("btl-paper"));
      root.appendChild(body);
    } else if (type === "pack") {
      root.appendChild(el("div", "pack-roof"));
      root.appendChild(buildLabel("pack-body"));
    }

    return root;
  }

  /**
   * 自販機全体を描画して各UIパーツの参照を返す
   */
  function renderMachine(mountEl, lineup, handlers) {
    mountEl.innerHTML = "";

    const cabinet = el("div", "vm-cabinet");
    cabinet.setAttribute("role", "region");
    cabinet.setAttribute("aria-label", "自動販売機");

    // 庇・ドア継ぎ目・経年の汚れ傷レイヤー
    cabinet.appendChild(el("div", "vm-canopy"));
    cabinet.appendChild(el("div", "vm-door-seam"));
    cabinet.appendChild(el("div", "vm-weathering"));

    // --- 上段：商品見本ディスプレイ ---
    const showcaseFrame = el("div", "vm-showcase-frame");
    const showcase = el("div", "vm-showcase");
    showcase.appendChild(el("div", "vm-fluorescent"));

    const slotButtons = [];
    const safeLineup = Array.isArray(lineup) ? lineup : [];

    if (safeLineup.length === 0) {
      const shelf = el("div", "vm-shelf");
      shelf.appendChild(el("div", "vm-empty-showcase", "商品補充中（しばらくお待ちください）"));
      showcase.appendChild(shelf);
    } else {
      for (let row = 0; row < 3; row++) {
        const shelf = el("div", "vm-shelf");
        for (let col = 0; col < 6; col++) {
          const idx = row * 6 + col;
          const slotData = safeLineup[idx];
          const slotEl = el("div", "vm-slot");

          if (slotData) {
            const isMystery = Boolean(slotData.isMystery);
            const item = slotData.item;
            const tempClass = isMystery ? "mystery" : (item.temp === "hot" ? "hot" : "cold");
            const tempText = isMystery ? "おたのしみ" : (item.temp === "hot" ? "あったか〜い" : "つめた〜い");

            slotEl.appendChild(el("div", `temp-tag ${tempClass}`, tempText));

            const stage = el("div", "slot-stage");
            const drink = createDrinkElement(item, { size: "shelf", mystery: isMystery });
            stage.appendChild(drink);
            slotEl.appendChild(stage);

            const rail = el("div", "slot-rail");
            const priceEl = el("div", "slot-price");
            priceEl.appendChild(document.createTextNode(String(slotData.price)));
            priceEl.appendChild(el("span", "yen", "円"));
            rail.appendChild(priceEl);

            const btn = el("button", "vm-btn");
            btn.type = "button";
            btn.dataset.slotIndex = String(idx);
            const btnLabel = isMystery ? "なにが出るかな缶" : item.name;
            btn.setAttribute("aria-label", `${btnLabel} ${slotData.price}円`);
            btn.addEventListener("click", (e) => {
              e.stopPropagation();
              if (handlers && handlers.onBuy) handlers.onBuy(idx, btn);
            });
            rail.appendChild(btn);
            slotEl.appendChild(rail);
            slotButtons.push({ index: idx, btn, slotData });
          }

          shelf.appendChild(slotEl);
        }
        showcase.appendChild(shelf);
      }
    }

    showcase.appendChild(el("div", "vm-acrylic-overlay"));
    showcaseFrame.appendChild(showcase);
    cabinet.appendChild(showcaseFrame);

    // --- 中段セパレーター ---
    cabinet.appendChild(el("div", "vm-mid-divider"));

    // --- 中段：左パネル（防犯カメラ・はがし跡・連絡先）＋ 右操作パネル ---
    const mid = el("div", "vm-mid-section");

    // 左パネル（防犯カメラ・広告ステッカー・白い四角ステッカー・はがし跡・連絡先）
    const infoPanel = el("div", "vm-info-panel");
    infoPanel.appendChild(el("div", "vm-keyhole"));

    const cameraPlate = el("div", "vm-camera-plate");
    cameraPlate.appendChild(el("span", "vm-camera-led"));
    cameraPlate.appendChild(el("span", "", "防犯カメラ作動中"));
    infoPanel.appendChild(cameraPlate);

    // 広告ステッカー：『深夜に、ちょうどいい一本。』
    const adSticker = el("div", "vm-ad-sticker");
    adSticker.innerHTML =
      `<div class="vm-ad-copy">` +
        `<div class="vm-ad-lead">深夜に、</div>` +
        `<div class="vm-ad-main">ちょうどいい一本。</div>` +
      `</div>` +
      `<div class="vm-ad-moon" aria-hidden="true">` +
        `<svg viewBox="0 0 24 24" width="16" height="16">` +
          `<path d="M15.5 4.2a8 8 0 1 0 4.3 13.6 6.4 6.4 0 0 1-4.3-13.6z" fill="currentColor" opacity="0.72"/>` +
        `</svg>` +
      `</div>`;
    infoPanel.appendChild(adSticker);

    // 小さい白い四角ステッカー2枚（角が少しめくれて、日焼けで色あせ）
    const miniStickers = el("div", "vm-mini-stickers");

    const disasterSticker = el("div", "vm-sq-sticker is-disaster");
    disasterSticker.innerHTML =
      `<span class="vm-sq-tag">災害対応</span>` +
      `<span class="vm-sq-text">この自販機は<br>災害時も通常<br>営業します</span>`;
    miniStickers.appendChild(disasterSticker);

    const recycleSticker = el("div", "vm-sq-sticker is-recycle");
    recycleSticker.innerHTML =
      `<span class="vm-sq-ico" aria-hidden="true">` +
        `<svg viewBox="0 0 18 18" width="11" height="11">` +
          `<rect x="4" y="5" width="10" height="10" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.4"/>` +
          `<line x1="6" y1="3" x2="12" y2="3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>` +
          `<path d="M7 9.5l2 2 2-2" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>` +
        `</svg>` +
      `</span>` +
      `<span class="vm-sq-text">空き缶は<br>リサイクル<br>ボックスへ</span>`;
    miniStickers.appendChild(recycleSticker);

    infoPanel.appendChild(miniStickers);

    // シールのはがし跡（端っこにうっすら）
    infoPanel.appendChild(el("div", "vm-peel-mark"));

    // 故障の際はこちらシール
    const contact = el("div", "vm-contact-sticker");
    contact.appendChild(el("div", "vm-contact-head", "故障・おつり切れの際はこちら"));
    contact.appendChild(el("div", "vm-contact-tel", "0120-XXX-XXX"));
    contact.appendChild(el("div", "vm-contact-id", "管理番号 N-02 / 深夜飲料サービス"));
    infoPanel.appendChild(contact);

    mid.appendChild(infoPanel);

    // 右操作パネル
    const ctrl = el("div", "vm-control-panel");

    // 1. 当たりルーレット（7セグ4桁）
    const rouletteBox = el("div", "vm-roulette-box");
    rouletteBox.appendChild(el("div", "vm-roulette-header", "当たりが出たらもう1本！"));
    const rouletteSeg = createSevenSeg(4, true);
    setSevenSeg(rouletteSeg, "----");
    rouletteBox.appendChild(rouletteSeg);
    ctrl.appendChild(rouletteBox);

    // 2. 金額7セグ + おつり切れランプ + 硬貨投入口 + 返却レバー
    const coinRow = el("div", "vm-coin-row");
    const amountCol = el("div", "vm-amount-col");

    const amountSeg = createSevenSeg(4, false);
    setSevenSeg(amountSeg, "   0");
    amountCol.appendChild(amountSeg);

    const lampRow = el("div", "vm-lamp-row");
    const changeLamp = el("div", "vm-status-lamp");
    changeLamp.appendChild(el("span", "vm-jewel"));
    changeLamp.appendChild(el("span", "", "おつり切れ"));
    lampRow.appendChild(changeLamp);

    const returnLever = el("button", "vm-return-lever");
    returnLever.type = "button";
    returnLever.setAttribute("aria-label", "返却レバー");
    returnLever.appendChild(el("span", "", "返却"));
    returnLever.addEventListener("click", (e) => {
      e.stopPropagation();
      if (handlers && handlers.onReturnLever) handlers.onReturnLever(returnLever);
    });
    lampRow.appendChild(returnLever);
    amountCol.appendChild(lampRow);
    coinRow.appendChild(amountCol);

    // 硬貨投入口
    const coinSlotWrap = el("div", "vm-coin-slot-wrap");
    const coinSlot = el("button", "vm-coin-slot");
    coinSlot.type = "button";
    coinSlot.setAttribute("aria-label", "硬貨投入口（タップまたはドラッグで投入）");
    coinSlot.appendChild(el("span", "vm-coin-slit"));
    coinSlot.addEventListener("click", (e) => {
      e.stopPropagation();
      if (handlers && handlers.onTapCoinSlot) handlers.onTapCoinSlot();
    });
    coinSlotWrap.appendChild(coinSlot);
    coinSlotWrap.appendChild(el("span", "vm-coin-caption", "10･50･100･500"));
    coinRow.appendChild(coinSlotWrap);

    ctrl.appendChild(coinRow);

    // 3. 紙幣投入口（「千円札は使えません」手書きシール）
    const billSlot = el("div", "vm-bill-slot");
    billSlot.appendChild(el("div", "vm-bill-mouth"));
    billSlot.appendChild(el("div", "vm-bill-sticker", "千円札は使えません"));
    ctrl.appendChild(billSlot);

    mid.appendChild(ctrl);
    cabinet.appendChild(mid);

    // --- 下段：取り出し口（くもった半透明フラップ）＋ 硬貨返却口 ---
    const lower = el("div", "vm-lower-section");

    const chuteBezel = el("div", "vm-chute-bezel");
    const chuteBtn = el("button", "vm-chute-btn");
    chuteBtn.type = "button";
    chuteBtn.setAttribute("aria-label", "商品取り出し口");

    const chuteItemHost = el("div", "vm-chute-item");
    chuteItemHost.hidden = true;
    chuteBtn.appendChild(chuteItemHost);

    const chuteFlap = el("div", "vm-chute-flap");
    chuteFlap.appendChild(el("span", "vm-flap-emboss", "おす"));
    chuteFlap.appendChild(el("span", "vm-flap-sub", "PUSH"));
    chuteBtn.appendChild(chuteFlap);

    chuteBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (handlers && handlers.onOpenChute) handlers.onOpenChute(chuteBtn);
    });

    chuteBezel.appendChild(chuteBtn);
    lower.appendChild(chuteBezel);

    // 硬貨返却口
    const returnCup = el("button", "vm-return-cup");
    returnCup.type = "button";
    returnCup.setAttribute("aria-label", "おつり・返却口");
    const cupHead = el("div", "vm-cup-head");
    cupHead.appendChild(el("span", "vm-cup-label", "おつり・返却"));
    const cupAmount = el("span", "vm-cup-amount");
    cupAmount.hidden = true;
    cupHead.appendChild(cupAmount);
    returnCup.appendChild(cupHead);
    const cupWell = el("div", "vm-cup-well");
    returnCup.appendChild(cupWell);
    returnCup.addEventListener("click", (e) => {
      e.stopPropagation();
      if (handlers && handlers.onCollectChange) handlers.onCollectChange();
    });
    lower.appendChild(returnCup);

    cabinet.appendChild(lower);

    // --- 最下部：黒い鉄板スカート・通気ルーバー・脚 ---
    const skirt = el("div", "vm-base-skirt");
    skirt.appendChild(el("div", "vm-base-louvers"));
    cabinet.appendChild(skirt);

    // 本体たたき隠しネタ用イベント（ボタン等の子要素以外をクリックしたとき）
    cabinet.addEventListener("click", (e) => {
      if (e.target.closest("button")) return;
      if (handlers && handlers.onKnockMachine) handlers.onKnockMachine();
    });

    // 脚とすき間の影
    const feet = el("div", "vm-feet");
    feet.appendChild(el("div", "vm-foot"));
    feet.appendChild(el("div", "vm-foot"));
    feet.appendChild(el("div", "vm-under-shadow"));

    mountEl.appendChild(cabinet);
    mountEl.appendChild(feet);

    return {
      cabinet,
      slotButtons,
      amountSeg,
      rouletteSeg,
      rouletteBox,
      coinSlot,
      returnLever,
      chuteBtn,
      chuteItemHost,
      returnCup,
      cupWell,
      cupAmount,
      cameraPlate,
      changeLamp
    };
  }

  /**
   * 押しボタンの点灯・売切状態を反映
   */
  function updateButtons(refs, inserted, freePick, hasPending, opts) {
    if (!refs || !refs.slotButtons) return;
    const wave = Boolean(opts && opts.winWave);
    for (const entry of refs.slotButtons) {
      const { index, btn, slotData } = entry;
      btn.classList.remove("is-ready", "is-free", "is-soldout", "is-free-wave");
      if (slotData.soldOut) {
        btn.classList.add("is-soldout");
        btn.disabled = true;
        btn.textContent = "売切";
      } else if (freePick) {
        btn.classList.add("is-free");
        if (wave) {
          btn.style.setProperty("--btn-wave-delay", `${index * 22}ms`);
          void btn.offsetWidth;
          btn.classList.add("is-free-wave");
        }
        btn.disabled = false;
        btn.textContent = "もう1本";
      } else if (!hasPending && inserted >= slotData.price) {
        btn.classList.add("is-ready");
        btn.disabled = false;
        btn.textContent = "";
      } else {
        btn.disabled = false;
        btn.textContent = "";
      }
    }
  }

  /**
   * 取り出し口の中身を更新（フラップ越しに透けて見える）
   */
  function updateChute(refs, pendingItem) {
    if (!refs) return;
    refs.chuteItemHost.innerHTML = "";
    if (pendingItem) {
      refs.chuteItemHost.hidden = false;
      refs.chuteBtn.classList.add("has-item");
      refs.chuteItemHost.appendChild(createDrinkElement(pendingItem, { size: "chute" }));
    } else {
      refs.chuteItemHost.hidden = true;
      refs.chuteBtn.classList.remove("has-item", "is-open");
    }
  }

  /**
   * 返却口の小銭を描画
   */
  function updateReturnCup(refs, coinsObj, isForgotten) {
    if (!refs) return;
    const oldCoins = refs.cupWell.querySelectorAll(".cup-mini-coin");
    oldCoins.forEach((n) => n.remove());

    const total =
      (coinsObj[500] || 0) * 500 +
      (coinsObj[100] || 0) * 100 +
      (coinsObj[50] || 0) * 50 +
      (coinsObj[10] || 0) * 10;

    if (total > 0) {
      refs.returnCup.classList.add("has-change");
      refs.returnCup.classList.toggle("is-forgotten", Boolean(isForgotten));
      refs.cupAmount.hidden = false;
      refs.cupAmount.textContent = `${total}円`;

      let rendered = 0;
      for (const denom of [500, 100, 50, 10]) {
        const count = coinsObj[denom] || 0;
        for (let i = 0; i < count && rendered < 6; i++) {
          refs.cupWell.appendChild(el("span", `cup-mini-coin c${denom}`));
          rendered++;
        }
      }
    } else {
      refs.returnCup.classList.remove("has-change", "is-forgotten");
      refs.cupAmount.hidden = true;
      refs.cupAmount.textContent = "";
    }
  }

  /**
   * 自販機の光のまわりを不規則に飛ぶ蛾アニメーション
   */
  let mothRaf = null;
  function startMoths(layerEl, count) {
    if (!layerEl) return;
    if (mothRaf) {
      cancelAnimationFrame(mothRaf);
      mothRaf = null;
    }
    layerEl.innerHTML = "";

    const moths = [];
    for (let i = 0; i < count; i++) {
      const m = el("div", "moth");
      const scale = 0.72 + Math.random() * 0.45;
      m.innerHTML =
        `<svg viewBox="0 0 20 14" aria-hidden="true">` +
        `<path d="M10 7 C7 2, 1 2, 2 7 C1 11, 6 12, 10 8 C14 12, 19 11, 18 7 C19 2, 13 2, 10 7 Z" fill="#dcd3be" opacity="0.88"/>` +
        `<ellipse cx="10" cy="7.5" rx="1.2" ry="3.2" fill="#5e5342"/>` +
        `</svg>`;
      layerEl.appendChild(m);
      moths.push({
        el: m,
        scale,
        cx: 22 + Math.random() * 56,
        cy: 12 + Math.random() * 44,
        rx: 14 + Math.random() * 28,
        ry: 8 + Math.random() * 18,
        fx1: 0.45 + Math.random() * 0.65,
        fx2: 1.1 + Math.random() * 0.9,
        fy1: 0.55 + Math.random() * 0.75,
        fy2: 1.3 + Math.random() * 0.85,
        phase: Math.random() * Math.PI * 2
      });
    }

    const startTime = performance.now();
    function tick(now) {
      const t = (now - startTime) * 0.001;
      const w = layerEl.clientWidth || 360;
      const h = layerEl.clientHeight || 260;

      for (const m of moths) {
        const nx = (m.cx / 100) * w +
          Math.sin(t * m.fx1 + m.phase) * (m.rx * 0.01 * w) +
          Math.cos(t * m.fx2 + m.phase * 1.7) * (m.rx * 0.004 * w);
        const ny = (m.cy / 100) * h +
          Math.cos(t * m.fy1 + m.phase * 0.8) * (m.ry * 0.01 * h) +
          Math.sin(t * m.fy2 + m.phase * 2.1) * (m.ry * 0.005 * h);

        const dx = Math.cos(t * m.fx1 + m.phase);
        const angle = dx * 22;
        m.el.style.transform = `translate3d(${nx.toFixed(1)}px, ${ny.toFixed(1)}px, 0) rotate(${angle.toFixed(1)}deg) scale(${m.scale.toFixed(2)})`;
      }
      mothRaf = requestAnimationFrame(tick);
    }
    mothRaf = requestAnimationFrame(tick);
  }

  window.Machine = {
    createSevenSeg,
    setSevenSeg,
    createDrinkElement,
    renderMachine,
    updateButtons,
    updateChute,
    updateReturnCup,
    startMoths
  };
})();
