// 第7夜 タイプライター
import { COLS, ROWS, BELL_COL, PW, PH, RES, createPaper, drawPaperBase, makeStrike, drawStrike, makeRand, isWide } from './paper.js?v=8';
import { drawMachine, leverPos } from './machine.js?v=8';
import { TypeSound } from './sound.js?v=8';
import { ABC_ROWS, KANA_ROWS, ABC_BOTTOM, KANA_BOTTOM, DAKU, HANDAKU, JIS_KANA, JIS_KANA_SHIFT } from './keys.js?v=8';

const SAVE_KEY='oyasumi07-typewriter';
const HINT_KEY='oyasumi07-lever-done';

const stage=document.getElementById('stage');
const sctx=stage.getContext('2d');
const deck=document.getElementById('deck');
const soundBtn=document.getElementById('sound-btn');
const pullBtn=document.getElementById('pull-btn');
const toastEl=document.getElementById('toast');
const sheetView=document.getElementById('sheet-view');
const sheetImg=document.getElementById('sheet-img');

const sound=new TypeSound();
const paper=createPaper();
let rand=makeRand(Date.now()>>>0);

const doc={
    seed:0,
    line:0,
    col:0,
    mode:'abc',
    strikes:[]
};

let shift=false;
let shiftLock=false;
let lastShiftAt=0;

// 動いている値
const st={
    carCol:0,
    carLine:0,
    bar:0,
    barW:1,
    barAngle:0,
    ribbon:0,
    lever:0,
    shake:0,
    jolt:0,
    hint:true,
    time:0
};
const view={ W:0, H:0, s:1, cx:0, printY:0, dpr:1 };
let dirty=true;

// ---------- 保存 ----------

function saveDoc()
{
    try{
        const list=[];
        for(let i=0;i<doc.strikes.length;i++){
            const s=doc.strikes[i];
            list.push([s.ch, s.line, s.col, s.w, +s.dx.toFixed(3), +s.dy.toFixed(3), +s.rot.toFixed(4), +s.a.toFixed(3), s.seed, s.p || 0, s.ink || 0]);
        }
        localStorage.setItem(SAVE_KEY, JSON.stringify({v:1, seed:doc.seed, line:doc.line, col:doc.col, mode:doc.mode, strikes:list}));
    }catch(e){
        //console.log('保存できない', e);
    }
}

let saveTimer=0;
function saveLater()
{
    clearTimeout(saveTimer);
    saveTimer=setTimeout(saveDoc, 400);
}

function loadDoc()
{
    let data=null;
    try{
        data=JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
    }catch(e){
        data=null;
    }
    if(!data || data.v!=1){
        newDoc();
        return;
    }
    doc.seed=data.seed>>>0;
    doc.line=Math.min(ROWS-1, data.line|0);
    doc.col=Math.min(COLS, data.col|0);
    doc.mode= data.mode=='kana' ? 'kana' : 'abc';
    doc.strikes=[];
    drawPaperBase(paper, doc.seed);
    const list=data.strikes || [];
    for(let i=0;i<list.length;i++){
        const a=list[i];
        const s={ch:String(a[0]), line:a[1]|0, col:a[2]|0, w:a[3]==2 ? 2 : 1, dx:+a[4]||0, dy:+a[5]||0, rot:+a[6]||0, a:+a[7]||0.9, seed:a[8]>>>0, p:+a[9]||0, ink:+a[10]||0};
        doc.strikes.push(s);
        drawStrike(paper, s);
    }
    st.carCol=doc.col;
    st.carLine=doc.line;
}

function newDoc()
{
    doc.seed=Math.floor(rand()*4294967296);
    doc.line=0;
    doc.col=0;
    doc.strikes=[];
    drawPaperBase(paper, doc.seed);
    st.carCol=0;
    st.carLine=0;
}

// ---------- うごき ----------

const anims={};
function animate(name, to, dur, ease)
{
    anims[name]={ from:st[name], to, t0:performance.now(), dur, ease:ease || easeOut };
    dirty=true;
}
function easeOut(t){ return 1-Math.pow(1-t,3); }
function easeIn(t){ return t*t; }
function easeInOut(t){ return t<0.5 ? 4*t*t*t : 1-Math.pow(-2*t+2,3)/2; }

// 活字棒がはね上がって戻る
const HIT=26;   //キーを押してから活字が紙に届くまで(ms)

function barAngle(ch)
{
    //同じ字はいつも同じ活字棒
    let h=0;
    for(let i=0;i<ch.length;i++){
        h=(h*31+ch.charCodeAt(i))>>>0;
    }
    return -1.4+(h%44)*(2.8/43);
}

function swingBar(w, ch, onHit)
{
    st.barW=w;
    st.barAngle=barAngle(ch);
    //かごから飛び出す
    animate('bar', 1, HIT, easeIn);
    animate('ribbon', 1, HIT-8, easeOut);
    setTimeout(()=>{
        if(onHit){
            onHit();
        }
        //ガツンと当たって本体がゆれる
        st.jolt=1;
        animate('jolt', 0, 110, function(t){ return t+Math.sin(t*20)*(1-t)*0.5; });
        animate('bar', 0, 140, easeOut);
        setTimeout(()=>animate('ribbon', 0, 90, easeOut), 40);
        dirty=true;
    }, HIT);
}

function shakeCarriage(n)
{
    st.shake=n || 3;
    animate('shake', 0, 160+(n || 3)*25, function(t){ return t+Math.sin(t*28)*(1-t)*0.6; });
}

// 押した感じ（iPhone はスイッチの仕掛けでコツッとさせる）
let hapLabel=null;
function buzz(ms)
{
    if(navigator.vibrate){
        try{ navigator.vibrate(ms); }catch(e){}
        return;
    }
    if(!hapLabel){
        hapLabel=document.createElement('label');
        hapLabel.setAttribute('aria-hidden','true');
        hapLabel.style.display='none';
        const inp=document.createElement('input');
        inp.type='checkbox';
        inp.setAttribute('switch','');
        hapLabel.appendChild(inp);
        document.head.appendChild(hapLabel);
    }
    try{ hapLabel.click(); }catch(e){}
}

let lastTypeAt=0;
function typeForce()
{
    //速く連打するとちょっと弱くなる
    const now=performance.now();
    const dt=now-lastTypeAt;
    lastTypeAt=now;
    if(dt<110){
        return 0.85;
    }else{
        return 1;
    }
}

// ---------- 打つ ----------

function isLocked(w)
{
    if(doc.col+w>COLS){
        return true;
    }else{
        return false;
    }
}

function typeChar(ch)
{
    const w= isWide(ch) ? 2 : 1;
    if(isLocked(w)){
        sound.thud();
        shakeCarriage();
        return;
    }
    const s=makeStrike(ch, doc.line, doc.col, rand, typeForce());
    doc.strikes.push(s);
    sound.strike(s.p*s.ink);
    swingBar(w, ch, ()=>{
        drawStrike(paper, s);
    });
    const before=doc.col;
    doc.col+=w;
    ringBell(before);
    //当たってからキャリッジが進む
    setTimeout(()=>{
        animate('carCol', doc.col, 60, easeOut);
    }, HIT+28);
    saveLater();
}//finished

function ringBell(before)
{
    if(before<BELL_COL && doc.col>=BELL_COL){
        setTimeout(()=>sound.bell(), 30);
    }
}

// 濁点：ひとつ前の字に重ねて打つ
function typeMark(mark)
{
    const table= mark=='゛' ? DAKU : HANDAKU;
    const last=doc.strikes[doc.strikes.length-1];
    if(last && last.line==doc.line && last.w==2 && last.col==doc.col-2 && table[last.ch]){
        const s=makeStrike(table[last.ch], doc.line, last.col, rand, typeForce());
        s.dx=last.dx+(rand()-0.5)*0.12;
        s.dy=last.dy+(rand()-0.5)*0.12;
        s.rot=last.rot;
        //いったん戻って重ね打ち
        animate('carCol', last.col, 40, easeOut);
        setTimeout(()=>{
            doc.strikes.push(s);
            sound.strike(s.p*s.ink);
            swingBar(2, mark, ()=>{
                drawStrike(paper, s);
            });
            setTimeout(()=>{
                animate('carCol', doc.col, 70, easeOut);
            }, HIT+30);
            saveLater();
        }, 45);
        return;
    }
    typeChar(mark);
}

function typeSpace()
{
    if(isLocked(1)){
        sound.thud();
        shakeCarriage();
        return;
    }
    sound.space();
    const before=doc.col;
    doc.col+=1;
    ringBell(before);
    animate('carCol', doc.col, 55, easeOut);
    saveLater();
}

function backSpace()
{
    if(doc.col<=0){
        sound.thud();
        return;
    }
    doc.col-=1;
    sound.back();
    animate('carCol', doc.col, 60, easeOut);
    saveLater();
}

// レバー：一行送って行頭へ
function pullLever()
{
    if(st.hint){
        st.hint=false;
        try{ localStorage.setItem(HINT_KEY,'1'); }catch(e){}
    }
    if(doc.line>=ROWS-1){
        sound.thud();
        shakeCarriage();
        showToast('紙の終わりです。上の「紙を抜く」で抜いてください');
        return;
    }
    const dist=doc.col;
    const slide=sound.lever(dist);
    buzz(12);
    doc.line+=1;
    doc.col=0;
    //まずガチッと一行まわる
    st.jolt=0.6;
    animate('jolt', 0, 90, easeOut);
    animate('carLine', doc.line, 110, easeOut);
    if(dist>0){
        setTimeout(()=>{
            //だんだん速くなって、止め金にぶつかる
            animate('carCol', 0, slide*1000, easeIn);
        }, 90);
        setTimeout(()=>{
            shakeCarriage(5+Math.min(4, dist/8));
            st.jolt=1.6;
            animate('jolt', 0, 200, function(t){ return t+Math.sin(t*24)*(1-t)*0.6; });
            buzz(25);
        }, 90+slide*1000);
    }
    saveLater();
}//finished

// ---------- シフトとモード ----------

function pressShift()
{
    const now=performance.now();
    if(shiftLock){
        shiftLock=false;
        shift=false;
    }else if(shift && now-lastShiftAt<350){
        shiftLock=true;
    }else{
        shift=!shift;
    }
    lastShiftAt=now;
    sound.shift();
    refreshLabels();
}

function useShift()
{
    if(shift && !shiftLock){
        shift=false;
        refreshLabels();
    }
}

function switchMode()
{
    doc.mode= doc.mode=='abc' ? 'kana' : 'abc';
    shift=false;
    shiftLock=false;
    sound.swap();
    deck.classList.add('is-swapping');
    setTimeout(()=>{
        buildKeys();
        void deck.offsetWidth;
        deck.classList.remove('is-swapping');
    }, 130);
    saveLater();
}

// ---------- キーボード ----------

let keyEls=[];
let charKeyMap=new Map();

function buildKeys()
{
    deck.innerHTML='';
    keyEls=[];
    const rows= doc.mode=='abc' ? ABC_ROWS : KANA_ROWS;
    const bottom= doc.mode=='abc' ? ABC_BOTTOM : KANA_BOTTOM;
    deck.dataset.mode=doc.mode;
    deck.dataset.rows=String(rows.length+1);
    for(let i=0;i<rows.length;i++){
        const row=document.createElement('div');
        row.className='key-row';
        row.style.setProperty('--off', String(i*0.15-(rows.length-1)*0.075));
        for(let k=0;k<rows[i].length;k++){
            const pair=rows[i][k];
            const el=makeKey('char', 1, pair[0], pair[1] || pair[0]);
            row.appendChild(el);
        }
        deck.appendChild(row);
    }
    const row=document.createElement('div');
    row.className='key-row key-row-bottom';
    for(let i=0;i<bottom.length;i++){
        const b=bottom[i];
        row.appendChild(makeKey(b[0], b[1], b[2], b[3]));
    }
    deck.appendChild(row);
    refreshLabels();
}

//前の持ち主がよく打ったキー
const WORN='eatonisrあいうのしたなて';

function makeKey(kind, wide, ch, sch)
{
    const el=document.createElement('button');
    el.type='button';
    el.className='key key-'+kind;
    el.style.setProperty('--w', String(wide));
    const cap=document.createElement('span');
    cap.className='cap';
    const label=document.createElement('span');
    label.className='label';
    cap.appendChild(label);
    el.appendChild(cap);
    el.dataset.kind=kind;
    if(kind=='char'){
        el.dataset.ch=ch;
        el.dataset.sch=sch;
        if(WORN.indexOf(ch)>=0){
            el.classList.add('is-worn');
        }
    }
    if(kind=='space'){
        label.textContent='';
        el.setAttribute('aria-label','スペース');
    }
    keyEls.push(el);

    el.addEventListener('pointerdown', (e)=>{
        e.preventDefault();
        sound.unlock();
        el.classList.add('is-down');
        try{ el.setPointerCapture(e.pointerId); }catch(err){}
        pressKey(el);
    });
    const up=()=>{
        el.classList.remove('is-down');
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('lostpointercapture', up);
    el.addEventListener('contextmenu', (e)=>e.preventDefault());
    return el;
}

function pressKey(el)
{
    const kind=el.dataset.kind;
    buzz(8);
    if(kind=='char'){
        const ch= shift ? el.dataset.sch : el.dataset.ch;
        if(ch=='゛' || ch=='゜'){
            typeMark(ch);
        }else{
            typeChar(ch);
        }
        useShift();
    }else if(kind=='space'){
        typeSpace();
    }else if(kind=='back'){
        backSpace();
    }else if(kind=='shift'){
        pressShift();
    }else if(kind=='mode'){
        switchMode();
    }
}

function refreshLabels()
{
    charKeyMap=new Map();
    for(let i=0;i<keyEls.length;i++){
        const el=keyEls[i];
        const label=el.querySelector('.label');
        const kind=el.dataset.kind;
        if(kind=='char'){
            const ch= shift ? el.dataset.sch : el.dataset.ch;
            label.textContent=ch;
            charKeyMap.set(ch, el);
        }else if(kind=='shift'){
            label.textContent= shiftLock ? '⇪' : '⇧';
            el.classList.toggle('is-on', shift);
            el.classList.toggle('is-lock', shiftLock);
            el.setAttribute('aria-label','シフト');
        }else if(kind=='mode'){
            label.textContent= doc.mode=='abc' ? 'かな' : 'ABC';
            el.setAttribute('aria-label', doc.mode=='abc' ? 'ひらがなに切りかえ' : '半角に切りかえ');
        }else if(kind=='back'){
            label.textContent='◁';
            el.setAttribute('aria-label','一文字もどる');
        }
    }
}

function flashKey(el)
{
    if(!el){ return; }
    el.classList.add('is-down');
    setTimeout(()=>el.classList.remove('is-down'), 90);
}

// パソコンのキーボード
window.addEventListener('keydown', (e)=>{
    if(!sheetView.classList.contains('is-hidden')){
        return;
    }
    if(e.isComposing || e.key=='Process' || e.ctrlKey || e.metaKey || e.altKey){
        return;
    }
    sound.unlock();
    if(e.repeat){
        e.preventDefault();
        return; //タイプライターは連打しない
    }
    if(e.key=='Enter'){
        e.preventDefault();
        animateLeverTap();
        pullLever();
        return;
    }
    if(e.key=='Backspace'){
        e.preventDefault();
        backSpace();
        return;
    }
    if(e.key==' '){
        e.preventDefault();
        typeSpace();
        return;
    }
    if(e.key=='Tab'){
        e.preventDefault();
        switchMode();
        return;
    }
    let ch='';
    if(doc.mode=='kana'){
        if(e.shiftKey && JIS_KANA_SHIFT[e.code]){
            ch=JIS_KANA_SHIFT[e.code];
        }else if(JIS_KANA[e.code]){
            ch=JIS_KANA[e.code];
        }
    }else if(e.key.length==1 && e.key.charCodeAt(0)>=0x21 && e.key.charCodeAt(0)<0x7f){
        ch=e.key;
    }
    if(ch==''){
        return;
    }
    e.preventDefault();
    flashKey(charKeyMap.get(ch));
    if(ch=='゛' || ch=='゜'){
        typeMark(ch);
    }else{
        typeChar(ch);
    }
});

// ---------- レバーをさわる ----------

let leverDrag=null;

function hitLever(x, y)
{
    const p=leverPos(view);
    const s=view.s;
    if(x<p.x+100*s && y>p.y-120*s && y<p.y+40*s){
        return true;
    }
    return false;
}

function animateLeverTap()
{
    st.lever=1;
    animate('lever', 0, 260, easeOut);
}

stage.addEventListener('pointerdown', (e)=>{
    sound.unlock();
    const r=stage.getBoundingClientRect();
    const x=e.clientX-r.left, y=e.clientY-r.top;
    if(hitLever(x,y)){
        e.preventDefault();
        leverDrag={ id:e.pointerId, x0:x, t0:performance.now(), fired:false };
        try{ stage.setPointerCapture(e.pointerId); }catch(err){}
    }
});

stage.addEventListener('pointermove', (e)=>{
    if(!leverDrag || leverDrag.id!=e.pointerId){
        return;
    }
    const r=stage.getBoundingClientRect();
    const dx=e.clientX-r.left-leverDrag.x0;
    delete anims.lever;
    st.lever=Math.max(0, Math.min(1, dx/(70*view.s)));
    dirty=true;
    if(!leverDrag.fired && st.lever>0.8){
        leverDrag.fired=true;
        pullLever();
    }
});

function endLever(e)
{
    if(!leverDrag || leverDrag.id!=e.pointerId){
        return;
    }
    //ちょんと触っただけでも改行
    if(!leverDrag.fired){
        if(st.lever<0.15 && performance.now()-leverDrag.t0<400){
            st.lever=1;
            pullLever();
        }
    }
    leverDrag=null;
    animate('lever', 0, 240, easeOut);
}
stage.addEventListener('pointerup', endLever);
stage.addEventListener('pointercancel', endLever);

// ---------- 紙を抜く・保存 ----------

let sheetUrl='';

function openSheet()
{
    sound.unlock();
    sound.paperOut();
    paper.canvas.toBlob((blob)=>{
        if(!blob){ return; }
        if(sheetUrl){ URL.revokeObjectURL(sheetUrl); }
        sheetUrl=URL.createObjectURL(blob);
        sheetImg.src=sheetUrl;
        sheetView.classList.remove('is-hidden');
        sheetView.dataset.blob='1';
        lastBlob=blob;
    }, 'image/png');
}
let lastBlob=null;

function closeSheet()
{
    sheetView.classList.add('is-hidden');
    sound.paperIn();
}

function fileName()
{
    const d=new Date();
    const pad=(n)=>String(n).padStart(2,'0');
    return 'タイプライター_'+d.getFullYear()+pad(d.getMonth()+1)+pad(d.getDate())+'_'+pad(d.getHours())+pad(d.getMinutes())+'.png';
}

async function savePicture()
{
    if(!lastBlob){ return; }
    const name=fileName();
    const file=new File([lastBlob], name, {type:'image/png'});
    if(navigator.canShare && navigator.share){
        let can=false;
        try{ can=navigator.canShare({files:[file]}); }catch(e){ can=false; }
        if(can){
            try{
                await navigator.share({files:[file]});
                return;
            }catch(e){
                if(e && e.name=='AbortError'){
                    return;
                }
                //だめならダウンロード
            }
        }
    }
    const a=document.createElement('a');
    a.href=sheetUrl;
    a.download=name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    showToast('画像を保存しました（だめなときは紙を長押し）');
}

function askNewPaper()
{
    document.getElementById('confirm').classList.remove('is-hidden');
}

function insertNewPaper()
{
    document.getElementById('confirm').classList.add('is-hidden');
    sheetView.classList.add('is-hidden');
    rand=makeRand((Date.now()^Math.floor(Math.random()*4294967296))>>>0);
    newDoc();
    st.carLine=-8;
    animate('carLine', 0, 700, easeInOut);
    sound.paperIn();
    saveDoc();
}

pullBtn.addEventListener('click', openSheet);
document.getElementById('btn-save').addEventListener('click', savePicture);
document.getElementById('btn-new').addEventListener('click', askNewPaper);
document.getElementById('btn-back').addEventListener('click', closeSheet);
document.getElementById('btn-yes').addEventListener('click', insertNewPaper);
document.getElementById('btn-no').addEventListener('click', ()=>{
    document.getElementById('confirm').classList.add('is-hidden');
});

soundBtn.addEventListener('click', ()=>{
    sound.unlock();
    const on= soundBtn.getAttribute('aria-pressed')!='true';
    soundBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    sound.setMuted(!on);
});

let toastTimer=0;
function showToast(msg)
{
    toastEl.textContent=msg;
    toastEl.classList.add('is-show');
    clearTimeout(toastTimer);
    toastTimer=setTimeout(()=>toastEl.classList.remove('is-show'), 2600);
}

// ---------- 画面の大きさ ----------

function layout()
{
    const W=window.innerWidth;
    const H=window.innerHeight;
    //キーの大きさ
    let pitch=(W-16)/10.7;
    pitch=Math.min(pitch, 58, (H*0.44)/6.4);
    pitch=Math.max(pitch, 26);
    document.documentElement.style.setProperty('--pitch', pitch+'px');
    const deckH=deck.getBoundingClientRect().height;
    const sh=Math.max(160, H-deckH);
    const dpr=Math.min(window.devicePixelRatio || 1, 2.5);
    stage.style.height=sh+'px';
    stage.width=Math.round(W*dpr);
    stage.height=Math.round(sh*dpr);
    view.W=W;
    view.H=sh;
    view.dpr=dpr;
    view.s=Math.max(0.7, Math.min(1.8, W/410, sh/420));
    view.cx=W/2;
    view.printY=Math.round(sh*0.64);
    dirty=true;
}

window.addEventListener('resize', ()=>{
    layout();
});

// ---------- ループ ----------

function tick(rafnow)
{
    //rAFの時刻だと遅れて止まる時があった
    const now=performance.now();
    st.time=now;
    const names=Object.keys(anims);
    for(let i=0;i<names.length;i++){
        const a=anims[names[i]];
        let t=(now-a.t0)/a.dur;
        if(t<0){
            t=0; //rAFの時刻はちょっと前のことがある
        }
        if(t>=1){
            t=1;
            delete anims[names[i]];
        }
        st[names[i]]=a.from+(a.to-a.from)*a.ease(t);
        dirty=true;
    }
    if(st.hint){
        dirty=true;
    }
    if(dirty){
        dirty=false;
        sctx.setTransform(view.dpr,0,0,view.dpr,0,0);
        drawMachine(sctx, view, st, paper);
    }
    requestAnimationFrame(tick);
}

// ---------- はじめ ----------

try{
    st.hint= localStorage.getItem(HINT_KEY)!='1';
}catch(e){
    st.hint=true;
}
loadDoc();
buildKeys();
layout();
//レイアウトが落ちついてからもう一回
setTimeout(layout, 60);
requestAnimationFrame(tick);
//console.log('あたま！', PW, PH, RES);
