// 第6夜「プチプチ」画面2：変なもの屋

import { ITEMS, createItemVisual } from './items.js';

const SHOP_GREETINGS = [
  'いらっしゃい。',
  'ゆっくり見ていきな。',
  '返品は受け付けてないよ。',
  'お目が高いといいんだけどね。',
];

export class CurioShop {
  constructor({ rootEl, sound, getState, onBuyItem, onClose }) {
    this.rootEl = rootEl;
    this.sound = sound;
    this.getState = getState;
    this.onBuyItem = onBuyItem;
    this.onClose = onClose;

    this.shelfEl = rootEl.querySelector('#shop-shelves');
    this.speechEl = rootEl.querySelector('#shop-keeper-speech');
    this.backBtn = rootEl.querySelector('#shop-back-btn');

    // 商品詳細モーダル
    this.modalEl = rootEl.querySelector('#shop-detail-modal');
    this.modalVisualEl = rootEl.querySelector('#shop-detail-visual');
    this.modalNameEl = rootEl.querySelector('#shop-detail-name');
    this.modalDescEl = rootEl.querySelector('#shop-detail-desc');
    this.modalPriceEl = rootEl.querySelector('#shop-detail-price');
    this.modalKeeperEl = rootEl.querySelector('#shop-detail-keeper');
    this.modalBuyBtn = rootEl.querySelector('#shop-buy-btn');
    this.modalCloseBtn = rootEl.querySelector('#shop-detail-close');
    this.modalNoteEl = rootEl.querySelector('#shop-detail-note');

    // 紙袋アニメオーバーレイ
    this.bagOverlayEl = rootEl.querySelector('#shop-bag-overlay');
    this.bagItemSlotEl = rootEl.querySelector('#shop-bag-item');

    this.selectedItem = null;
    this.isWrapping = false;
    this.wrapTimer = null;
    this.lastCols = null;

    this._bindEvents();
  }

  _getShelfCols() {
    return window.innerWidth <= 680 ? 3 : 6;
  }

  _bindEvents() {
    this.backBtn.addEventListener('click', () => {
      this.sound.playUiClick();
      this.close();
      if (this.onClose) this.onClose();
    });

    this.modalCloseBtn.addEventListener('click', () => {
      if (this.isWrapping) return;
      this.sound.playUiClick();
      this._closeDetail();
    });

    this.modalEl.addEventListener('click', (e) => {
      if (e.target === this.modalEl && !this.isWrapping) {
        this.sound.playUiClick();
        this._closeDetail();
      }
    });

    this.modalBuyBtn.addEventListener('click', () => {
      if (!this.selectedItem || this.isWrapping) return;
      this._purchaseSelected();
    });

    window.addEventListener('resize', () => {
      if (this.rootEl.classList.contains('is-hidden')) return;
      const cols = this._getShelfCols();
      if (cols !== this.lastCols) {
        this.renderShelves();
      }
    });
  }

  open() {
    this.rootEl.classList.remove('is-hidden');
    this._closeDetail();
    this._setSpeech(SHOP_GREETINGS[Math.floor(Math.random() * SHOP_GREETINGS.length)]);
    this.renderShelves();
  }

  close() {
    window.clearTimeout(this.wrapTimer);
    this.isWrapping = false;
    this.bagOverlayEl.classList.add('is-hidden');
    this.bagOverlayEl.classList.remove('is-animating');
    this._closeDetail();
    this.rootEl.classList.add('is-hidden');
  }

  _setSpeech(text) {
    this.speechEl.textContent = text;
    this.speechEl.classList.remove('is-pop');
    void this.speechEl.offsetWidth;
    this.speechEl.classList.add('is-pop');
  }

  renderShelves() {
    const state = this.getState();
    const cols = this._getShelfCols();
    this.lastCols = cols;
    this.shelfEl.innerHTML = '';

    // 木の棚板を横に並べる（PC 6個 / スマホ 3個）
    const fragment = document.createDocumentFragment();
    for (let i = 0; i < ITEMS.length; i += cols) {
      const rowItems = ITEMS.slice(i, i + cols);
      const rowEl = document.createElement('div');
      rowEl.className = 'shop-shelf-row';

      const itemsRow = document.createElement('div');
      itemsRow.className = 'shop-shelf-items';
      itemsRow.style.setProperty('--shelf-cols', String(cols));

      for (const item of rowItems) {
        const owned = !!state.owned[item.id];
        const spot = document.createElement('button');
        spot.type = 'button';
        spot.className = 'shop-shelf-spot';
        if (owned) spot.classList.add('is-sold');
        spot.setAttribute(
          'aria-label',
          `${item.name} ${owned ? '売り切れ' : `${item.price}コイン`}`
        );

        const stage = document.createElement('span');
        stage.className = 'shop-spot-stage';

        if (owned) {
          // 売り切れ：商品は棚から消えて、ほこりの跡だけが残る
          const dust = document.createElement('span');
          dust.className = 'shop-dust-mark';
          dust.setAttribute('aria-hidden', 'true');
          stage.appendChild(dust);
        } else {
          // 棚板の上に直接置かれた商品＋下の小さな影の楕円
          const shadow = document.createElement('span');
          shadow.className = 'shop-item-shadow';
          shadow.setAttribute('aria-hidden', 'true');
          stage.appendChild(shadow);

          const visual = createItemVisual(item, 'shop');
          stage.appendChild(visual);
        }

        // 値札（商品の横にひもで垂れ下がったクラフト紙の札 / 売り切れは赤い札）
        const tag = document.createElement('span');
        tag.className = owned ? 'price-tag price-tag--sold' : 'price-tag';
        tag.innerHTML = owned
          ? '<span class="price-tag-string" aria-hidden="true"></span><span class="price-tag-text">売り切れ</span>'
          : `<span class="price-tag-string" aria-hidden="true"></span><span class="price-tag-text">${item.price}<small>枚</small></span>`;
        stage.appendChild(tag);

        spot.appendChild(stage);

        spot.addEventListener('click', () => {
          this.sound.playUiClick();
          this._openDetail(item);
        });

        itemsRow.appendChild(spot);
      }

      rowEl.appendChild(itemsRow);

      // 棚板（横1本の木の板＋左右の受け金具）
      const plank = document.createElement('div');
      plank.className = 'shop-shelf-plank';
      plank.setAttribute('aria-hidden', 'true');
      plank.innerHTML =
        '<span class="shop-plank-top"></span><span class="shop-plank-front"></span><span class="shop-plank-bracket shop-plank-bracket--l"></span><span class="shop-plank-bracket shop-plank-bracket--r"></span>';
      rowEl.appendChild(plank);

      fragment.appendChild(rowEl);
    }

    this.shelfEl.appendChild(fragment);
  }

  _openDetail(item) {
    const state = this.getState();
    const owned = !!state.owned[item.id];
    const canAfford = state.coins >= item.price;

    this.selectedItem = item;
    this.modalVisualEl.innerHTML = '';
    this.modalVisualEl.appendChild(createItemVisual(item, 'lg'));

    this.modalNameEl.textContent = item.name;
    this.modalDescEl.textContent = item.desc;
    this.modalPriceEl.textContent = `${item.price} コイン`;
    this.modalKeeperEl.textContent = `「${item.shopkeeper}」`;

    if (owned) {
      this.modalBuyBtn.disabled = true;
      this.modalBuyBtn.textContent = '売り切れ';
      this.modalNoteEl.textContent = 'すでに戸棚に飾ってあります。';
      this._setSpeech('それはもうあんたのもんだよ。');
    } else if (!canAfford) {
      this.modalBuyBtn.disabled = true;
      this.modalBuyBtn.textContent = '買う';
      this.modalNoteEl.textContent = `あと ${item.price - state.coins} 枚足りません`;
      this._setSpeech('…コインが足りないね');
    } else {
      this.modalBuyBtn.disabled = false;
      this.modalBuyBtn.textContent = '買う';
      this.modalNoteEl.textContent = '※ 返品不可・戸棚へ直送';
      this._setSpeech(item.shopkeeper);
    }

    this.modalEl.classList.remove('is-hidden');
  }

  _closeDetail() {
    this.selectedItem = null;
    this.modalEl.classList.add('is-hidden');
  }

  _purchaseSelected() {
    const item = this.selectedItem;
    const state = this.getState();
    if (!item || state.owned[item.id] || state.coins < item.price) return;

    this.isWrapping = true;
    this.sound.playRegister();

    // 状態更新（コイン減算・戸棚に送る）
    if (this.onBuyItem) {
      this.onBuyItem(item);
    }

    // 詳細カードを閉じて紙袋に入れるアニメーションを見やすくする
    this._closeDetail();
    this._setSpeech('まいど。');
    this.bagItemSlotEl.innerHTML = '';
    this.bagItemSlotEl.appendChild(createItemVisual(item, 'md'));
    this.bagOverlayEl.classList.remove('is-hidden', 'is-animating');
    void this.bagOverlayEl.offsetWidth;
    this.bagOverlayEl.classList.add('is-animating');

    this.wrapTimer = window.setTimeout(() => {
      this.isWrapping = false;
      this.bagOverlayEl.classList.add('is-hidden');
      this.bagOverlayEl.classList.remove('is-animating');
      this.renderShelves();
    }, 1250);
  }
}
