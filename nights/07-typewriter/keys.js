// キーの並び（半角と、ひらがな）

// [ふつう, シフト]
export const ABC_ROWS=[
    ['1!','2"','3#','4$','5%','6&',"7'",'8(','9)','0-'],
    ['qQ','wW','eE','rR','tT','yY','uU','iI','oO','pP'],
    ['aA','sS','dD','fF','gG','hH','jJ','kK','lL',';:'],
    ['zZ','xX','cC','vV','bB','nN','mM',',?','.!','/=']
];

export const KANA_ROWS=[
    ['ああ','かか','ささ','たた','なな','はは','まま','やや','らら','わわ'],
    ['いぃ','きき','しし','ちち','にに','ひひ','みみ','゛゛','りり','をを'],
    ['うぅ','くく','すす','つっ','ぬぬ','ふふ','むむ','ゆゅ','るる','んん'],
    ['えぇ','けけ','せせ','てて','ねね','へへ','めめ','゜゜','れれ','ー～'],
    ['おぉ','ここ','そそ','とと','のの','ほほ','もも','よょ','ろろ','。」']
];
//小さい字（シフト）がある所は「ぁ」みたいに書きかえた
const KANA_SHIFT={'あ':'ぁ','い':'ぃ','う':'ぅ','え':'ぇ','お':'ぉ','つ':'っ','や':'ゃ','ゆ':'ゅ','よ':'ょ','わ':'ゎ','ー':'～','。':'」'};
for(let i=0;i<KANA_ROWS.length;i++){
    for(let k=0;k<KANA_ROWS[i].length;k++){
        const c=KANA_ROWS[i][k][0];
        KANA_ROWS[i][k]= c+(KANA_SHIFT[c] || c);
    }
}

export const DAKU={
    'か':'が','き':'ぎ','く':'ぐ','け':'げ','こ':'ご',
    'さ':'ざ','し':'じ','す':'ず','せ':'ぜ','そ':'ぞ',
    'た':'だ','ち':'ぢ','つ':'づ','て':'で','と':'ど',
    'は':'ば','ひ':'び','ふ':'ぶ','へ':'べ','ほ':'ぼ','う':'ゔ'
};
export const HANDAKU={'は':'ぱ','ひ':'ぴ','ふ':'ぷ','へ':'ぺ','ほ':'ぽ'};

// パソコンのかなキー（JIS配列）
export const JIS_KANA={
    Digit1:'ぬ',Digit2:'ふ',Digit3:'あ',Digit4:'う',Digit5:'え',Digit6:'お',Digit7:'や',Digit8:'ゆ',Digit9:'よ',Digit0:'わ',Minus:'ほ',Equal:'へ',IntlYen:'ー',
    KeyQ:'た',KeyW:'て',KeyE:'い',KeyR:'す',KeyT:'か',KeyY:'ん',KeyU:'な',KeyI:'に',KeyO:'ら',KeyP:'せ',BracketLeft:'゛',BracketRight:'゜',
    KeyA:'ち',KeyS:'と',KeyD:'し',KeyF:'は',KeyG:'き',KeyH:'く',KeyJ:'ま',KeyK:'の',KeyL:'り',Semicolon:'れ',Quote:'け',Backslash:'む',
    KeyZ:'つ',KeyX:'さ',KeyC:'そ',KeyV:'ひ',KeyB:'こ',KeyN:'み',KeyM:'も',Comma:'ね',Period:'る',Slash:'め',IntlRo:'ろ'
};
export const JIS_KANA_SHIFT={
    Digit3:'ぁ',Digit4:'ぅ',Digit5:'ぇ',Digit6:'ぉ',Digit7:'ゃ',Digit8:'ゅ',Digit9:'ょ',Digit0:'を',KeyE:'ぃ',KeyZ:'っ',
    BracketRight:'「',Backslash:'」',Comma:'、',Period:'。',Slash:'・'
};

// 下の段 [種類, 幅, ふつう, シフト]
export const ABC_BOTTOM=[
    ['shift',1.5],
    ['mode',1.5],
    ['space',4.2],
    ['back',1.5]
];
export const KANA_BOTTOM=[
    ['shift',1.3],
    ['mode',1.3],
    ['char',1,'、','「'],
    ['space',3.0],
    ['char',1,'？','！'],
    ['back',1.3]
];
