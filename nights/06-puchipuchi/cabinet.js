// 第6夜「プチプチ」画面3：古い木の戸棚（茶だんす・ガラス戸・博物館の解説札）

import { ITEMS, FINAL_ITEM, createItemVisual } from './items.js';

function formatJapaneseDate(isoDate) {
  if (!isoDate) return '不明';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  if (!m) return isoDate;
  return `${m[1]}年${Number(m[2])}月${Number(m[3])}日`;
}

export class CurioCabinet {
  constructor({ rootEl, sound, getState, onClose }) {
    this.rootEl = rootEl;
    this.sound = sound;
    this.getState = getState;
    this.onClose = onClose;

    this.countEl = rootEl.querySelector('#cabinet-count');
    this.topFinalSlotEl = rootEl.querySelector('#cabinet-final-slot');
    this.shelvesEl = rootEl.querySelector('#cabinet-shelves');
    this.doorsEl = rootEl.querySelector('#cabinet-doors');
    this.doorToggleBtn = rootEl.querySelector('#cabinet-door-toggle');
    this.backBtn = rootEl.querySelector('#cabinet-back-btn');

    // 博物館の解説札モーダル
    this.plaqueModalEl = rootEl.querySelector('#cabinet-plaque-modal');
    this.plaqueNumEl = rootEl.querySelector('#plaque-number');
    this.plaqueVisualEl = rootEl.querySelector('#plaque-visual');
    this.plaqueNameEl = rootEl.querySelector('#plaque-name');
    this.plaqueDateEl = rootEl.querySelector('#plaque-date');
    this.plaqueDescEl = rootEl.querySelector('#plaque-desc');
    this.plaqueOriginEl = rootEl.querySelector('#plaque-origin');
    this.plaqueCloseBtn = rootEl.querySelector('#plaque-close-btn');

    this.doorsOpen = false;
    this.wiggleTimer = null;
    this.pendingPlaqueTimer = null;
    this.itemButtons = []; // 勝手に揺らす対象のボタン一覧
    this.itemEntries = []; // { btn, item, num, dateLabel }

    this._bindEvents();
  }

  _bindEvents() {
    this.backBtn.addEventListener('click', () => {
      this.sound.playUiClick();
      this.close();
      if (this.onClose) this.onClose();
    });

    this.doorsEl.addEventListener('click', (e) => {
      if (this.doorsOpen) return;
      // ガラス戸が閉まっていても品物をタップした場合は、戸を自動で開いてから解説札を出す
      const hitEntry = this._findItemEntryAtPoint(e.clientX, e.clientY);
      this.setDoorsOpen(true);
      if (hitEntry) {
        this._openPlaqueAfterDoor(hitEntry.item, hitEntry.num, hitEntry.dateLabel);
      }
    });

    this.doorsEl.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && !this.doorsOpen) {
        e.preventDefault();
        this.setDoorsOpen(true);
      }
    });

    this.doorToggleBtn.addEventListener('click', () => {
      this.setDoorsOpen(!this.doorsOpen);
    });

    this.plaqueCloseBtn.addEventListener('click', () => {
      this.sound.playUiClick();
      this._closePlaque();
    });

    this.plaqueModalEl.addEventListener('click', (e) => {
      if (e.target === this.plaqueModalEl) {
        this.sound.playUiClick();
        this._closePlaque();
      }
    });
  }

  open() {
    this.rootEl.classList.remove('is-hidden');
    this._closePlaque();
    this.doorsOpen = false;
    this._syncDoorUI();
    this.render();
    this._scheduleWiggle();
  }

  close() {
    window.clearTimeout(this.wiggleTimer);
    this.wiggleTimer = null;
    window.clearTimeout(this.pendingPlaqueTimer);
    this.pendingPlaqueTimer = null;
    this._closePlaque();
    this.rootEl.classList.add('is-hidden');
  }

  setDoorsOpen(open) {
    if (this.doorsOpen === open) return;
    if (!open) {
      window.clearTimeout(this.pendingPlaqueTimer);
      this.pendingPlaqueTimer = null;
    }
    this.doorsOpen = open;
    this.sound.playCabinetDoor(open);
    this._syncDoorUI();
  }

  _findItemEntryAtPoint(clientX, clientY) {
    for (const entry of this.itemEntries) {
      const rect = entry.btn.getBoundingClientRect();
      if (
        clientX >= rect.left &&
        clientX <= rect.right &&
        clientY >= rect.top &&
        clientY <= rect.bottom
      ) {
        return entry;
      }
    }
    return null;
  }

  _openPlaqueAfterDoor(item, num, dateLabel) {
    window.clearTimeout(this.pendingPlaqueTimer);
    this.pendingPlaqueTimer = window.setTimeout(() => {
      this.pendingPlaqueTimer = null;
      if (this.rootEl.classList.contains('is-hidden') || !this.doorsOpen) return;
      this.sound.playUiClick();
      this._openPlaque(item, num, dateLabel);
    }, 380);
  }

  _syncDoorUI() {
    this.doorsEl.classList.toggle('is-open', this.doorsOpen);
    this.doorToggleBtn.textContent = this.doorsOpen ? '戸を閉める' : '戸をあける';
  }

  render() {
    const state = this.getState();
    const owned = state.owned || {};
    const ownedCount = ITEMS.reduce((acc, it) => acc + (owned[it.id] ? 1 : 0), 0);

    this.countEl.textContent = `${ownedCount} / ${ITEMS.length} 点`;

    // 全24点そろうと戸棚の上に金のプチプチ（一粒）が現れる
    this.topFinalSlotEl.innerHTML = '';
    if (ownedCount >= ITEMS.length) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cabinet-final-btn';
      btn.setAttribute('aria-label', FINAL_ITEM.name);
      btn.appendChild(createItemVisual(FINAL_ITEM, 'sm'));

      const lbl = document.createElement('span');
      lbl.className = 'cabinet-final-label';
      lbl.textContent = FINAL_ITEM.name;
      btn.appendChild(lbl);

      btn.addEventListener('click', () => {
        this.sound.playUiClick();
        this._openPlaque(FINAL_ITEM, '特別展示', 'すべての変なものが揃った日');
      });
      this.topFinalSlotEl.appendChild(btn);
      this.topFinalSlotEl.classList.remove('is-hidden');
    } else {
      this.topFinalSlotEl.classList.add('is-hidden');
    }

    // 棚を描画
    this.shelvesEl.innerHTML = '';
    this.itemButtons = [];
    this.itemEntries = [];
    const frag = document.createDocumentFragment();

    ITEMS.forEach((item, idx) => {
      const acquiredDate = owned[item.id];
      const slot = document.createElement('div');
      slot.className = 'cabinet-slot';

      if (acquiredDate) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'cabinet-item-btn';
        btn.setAttribute('aria-label', item.name);

        const visual = createItemVisual(item, 'cabinet');
        btn.appendChild(visual);

        const shadow = document.createElement('span');
        shadow.className = 'cabinet-item-shadow';
        shadow.setAttribute('aria-hidden', 'true');
        btn.appendChild(shadow);

        const num = `所蔵品 No.${String(idx + 1).padStart(2, '0')}`;
        const dateLabel = formatJapaneseDate(acquiredDate);

        btn.addEventListener('click', () => {
          if (!this.doorsOpen) {
            this.setDoorsOpen(true);
            this._openPlaqueAfterDoor(item, num, dateLabel);
            return;
          }
          this.sound.playUiClick();
          this._openPlaque(item, num, dateLabel);
        });

        slot.appendChild(btn);

        // 棚板の手前の小さな白い名札（博物館の小さなキャプション：名前だけ、小さく）
        const tag = document.createElement('span');
        tag.className = 'cabinet-museum-tag';
        tag.textContent = item.name;
        slot.appendChild(tag);

        this.itemButtons.push(btn);
        this.itemEntries.push({ btn, item, num, dateLabel });
      } else {
        // 未所持：ほこりの跡のようなうすい楕円（棚面上）と小さな「？」（その上）
        const empty = document.createElement('div');
        empty.className = 'cabinet-empty-spot';
        empty.setAttribute('aria-hidden', 'true');
        empty.innerHTML = '<span class="cabinet-q">？</span><span class="cabinet-dust-oval"></span>';
        slot.appendChild(empty);
      }

      frag.appendChild(slot);
    });

    this.shelvesEl.appendChild(frag);
  }

  _openPlaque(item, numberLabel, dateLabel) {
    this.plaqueNumEl.textContent = numberLabel;
    this.plaqueVisualEl.innerHTML = '';
    this.plaqueVisualEl.appendChild(createItemVisual(item, 'lg'));
    this.plaqueNameEl.textContent = item.name;
    this.plaqueDateEl.textContent = dateLabel;
    this.plaqueDescEl.textContent = item.desc;
    this.plaqueOriginEl.textContent = item.origin;
    this.plaqueModalEl.classList.remove('is-hidden');
  }

  _closePlaque() {
    this.plaqueModalEl.classList.add('is-hidden');
  }

  // 10秒に1回くらい、戸棚の中のどれか1つが勝手に「かたっ」と揺れる
  _scheduleWiggle() {
    window.clearTimeout(this.wiggleTimer);
    const delay = 8500 + Math.random() * 3500;
    this.wiggleTimer = window.setTimeout(() => {
      if (this.rootEl.classList.contains('is-hidden')) return;
      if (this.doorsOpen && this.itemButtons.length > 0) {
        const target = this.itemButtons[Math.floor(Math.random() * this.itemButtons.length)];
        target.classList.remove('is-wiggling');
        void target.offsetWidth;
        target.classList.add('is-wiggling');
        this.sound.playCabinetWiggle();
      }
      this._scheduleWiggle();
    }, delay);
  }
}
