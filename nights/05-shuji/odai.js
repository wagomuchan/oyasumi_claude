// お題データと、お題ごとの先生コメント

export const ODAI_LIST = [
  // おかしみ系（初回は必ず「二度寝」）
  {
    id: 'nidone',
    text: '二度寝',
    kind: 'funny',
    comments: [
      '先生も二度寝したいです',
      'あと五分、の筆づかい',
      '毛布のぬくもりを感じます',
    ],
  },
  {
    id: 'teiji',
    text: '定時退社',
    kind: 'funny',
    comments: [
      '先生はまだ帰れません',
      '強い意志を感じます',
      '帰り支度の気配がします',
    ],
  },
  {
    id: 'futon',
    text: '布団',
    kind: 'funny',
    comments: [
      'ふっくらした字ですね',
      '布団から出たくなくなります',
    ],
  },
  {
    id: 'kidoku',
    text: '既読',
    kind: 'funny',
    comments: [
      '既読つけました',
      '返事はゆっくりでいいですよ',
    ],
  },
  {
    id: 'okawari',
    text: 'おかわり',
    kind: 'funny',
    comments: [
      '元気があってよろしい',
      'もう一杯いけそうな勢いです',
    ],
  },
  {
    id: 'genjou',
    text: '現状維持',
    kind: 'funny',
    comments: [
      'それが一番むずかしい',
      'たいへん現実的な抱負です',
    ],
  },
  {
    id: 'neshougatsu',
    text: '寝正月',
    kind: 'funny',
    comments: [
      'こたつが見えてきます',
      'のびのびしていて良い',
    ],
  },
  {
    id: 'ikkaku',
    text: '一攫千金',
    kind: 'funny',
    comments: [
      '宝くじは夢を買うものです',
      '画数が多くてえらい',
    ],
  },
  {
    id: 'manpuku',
    text: '満腹',
    kind: 'funny',
    comments: [
      'おなかいっぱいの筆致です',
      '食後に書いた字ですね',
    ],
  },
  {
    id: 'soutai',
    text: '早退',
    kind: 'funny',
    comments: [
      '保健室に寄って帰りなさい',
      '引き際が見事です',
    ],
  },
  {
    id: 'yukyu',
    text: '有給',
    kind: 'funny',
    comments: [
      '申請は出しましたか',
      'しっかり休んでください',
    ],
  },
  {
    id: 'jiyu',
    text: '自由',
    kind: 'funny',
    comments: [
      'のびのびと自由です',
      '枠にとらわれない字ですね',
    ],
  },
  {
    id: 'suimin',
    text: '睡眠',
    kind: 'funny',
    comments: [
      '今夜は早く寝ましょう',
      'まぶたが重そうな筆さばき',
    ],
  },
  {
    id: 'nemui',
    text: 'ねむい',
    kind: 'funny',
    comments: [
      'ひらがなが眠たそうです',
      '書いたらすぐ寝てください',
    ],
  },

  // ふつう系
  {
    id: 'kibou',
    text: '希望',
    kind: 'normal',
    comments: [
      'まっすぐな気持ちが出ました',
      '明るい一年になりそうです',
    ],
  },
  {
    id: 'hatsuhinode',
    text: '初日の出',
    kind: 'normal',
    comments: [
      '早起きしてえらいですね',
      'すがすがしい筆づかいです',
    ],
  },
  {
    id: 'yujo',
    text: '友情',
    kind: 'normal',
    comments: [
      'あたたかい字になりました',
      '友だちを大切にしてください',
    ],
  },
  {
    id: 'doryoku',
    text: '努力',
    kind: 'normal',
    comments: [
      'こつこつ積み上げた字です',
      '力の入れ方がまっすぐです',
    ],
  },
  {
    id: 'yume',
    text: '夢',
    kind: 'normal',
    comments: [
      '大きな夢ですね',
      'のびやかで心地よいです',
    ],
  },
  {
    id: 'haru',
    text: '春',
    kind: 'normal',
    comments: [
      'やわらかい風が吹いています',
      '春の気配を感じる一文字',
    ],
  },
  {
    id: 'hikari',
    text: '光',
    kind: 'normal',
    comments: [
      'はらいに光が差しています',
      'すっと抜けてきれいです',
    ],
  },
  {
    id: 'hishou',
    text: '飛翔',
    kind: 'normal',
    comments: [
      '空へ羽ばたく勢いがあります',
      'むずかしい字によく挑みました',
    ],
  },

  // 自由お題（お手本なし）
  {
    id: 'free',
    text: '自由に書く',
    kind: 'free',
    isFree: true,
    comments: [
      '思いのまま、いい筆です',
      '自由な一作、見事です',
      '好きなように書くのが一番',
    ],
  },
];

// お題の順番管理（初回は必ず「二度寝」、以降は重複を避けてランダム）
export class OdaiDeck {
  constructor() {
    this.current = ODAI_LIST[0]; // 二度寝
    this.queue = [];
    this.refillQueue(this.current.id);
  }

  refillQueue(excludeId) {
    const pool = ODAI_LIST.filter((item) => item.id !== excludeId);
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    this.queue = pool;
  }

  next() {
    if (this.queue.length === 0) {
      this.refillQueue(this.current.id);
    }
    this.current = this.queue.shift();
    return this.current;
  }
}
