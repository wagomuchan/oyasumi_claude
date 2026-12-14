// 紙とインク

export const CELL=11;   //半角1マス
export const LH=26;     //行の高さ
export const BASE=19;   //行の上から文字の足もとまで
export const ML=33;
export const MR=33;
export const MT=52;
export const MB=56;
export const COLS=40;
export const ROWS=30;
export const BELL_COL=COLS-7;
export const RES=3;     //紙のきめ（保存画像の大きさ）
export const PW=ML+COLS*CELL+MR;
export const PH=MT+ROWS*LH+MB;

const FONT_HALF='"Courier New", Courier, "Nimbus Mono PS", "Liberation Mono", monospace';
const FONT_KANA='"Hiragino Mincho ProN", "Yu Mincho", "YuMincho", "Noto Serif JP", "Noto Serif CJK JP", serif';
const INK='#1b1a1f';

export function makeRand(seed)
{
    let a=seed>>>0;
    return function(){
        a=(a+0x6D2B79F5)>>>0;
        let t=a;
        t=Math.imul(t^(t>>>15), t|1);
        t^=t+Math.imul(t^(t>>>7), t|61);
        return ((t^(t>>>14))>>>0)/4294967296;
    };
}//finished

function hashChar(ch)
{
    let h=2166136261;
    for(let i=0;i<ch.length;i++){
        h^=ch.charCodeAt(i);
        h=Math.imul(h, 16777619);
    }
    return h>>>0;
}

export function isWide(ch)
{
    const c=ch.charCodeAt(0);
    if(c<0x7f){
        return false;
    }else{
        return true;
    }
}

export function createPaper()
{
    const canvas=document.createElement('canvas');
    canvas.width=PW*RES;
    canvas.height=PH*RES;
    const ctx=canvas.getContext('2d');
    return { canvas, ctx };
}

// 紙の地
export function drawPaperBase(paper, seed)
{
    const ctx=paper.ctx;
    const r=makeRand(seed);
    ctx.save();
    ctx.setTransform(RES,0,0,RES,0,0);
    ctx.globalCompositeOperation='source-over';
    ctx.globalAlpha=1;
    ctx.fillStyle='#f3eee2';
    ctx.fillRect(0,0,PW,PH);

    //ムラ
    for(let i=0;i<26;i++){
        const x=r()*PW, y=r()*PH, rad=40+r()*120;
        const g=ctx.createRadialGradient(x,y,0,x,y,rad);
        const warm=r()<0.5;
        g.addColorStop(0, warm ? 'rgba(214,196,160,0.10)' : 'rgba(255,255,250,0.16)');
        //g.addColorStop(1, 'rgba(0,0,0,0)');
        //↑黒に向かって輪っかが出た
        g.addColorStop(1, warm ? 'rgba(214,196,160,0)' : 'rgba(255,255,250,0)');
        ctx.fillStyle=g;
        ctx.fillRect(x-rad,y-rad,rad*2,rad*2);
    }
    //繊維
    ctx.lineCap='round';
    for(let i=0;i<520;i++){
        const x=r()*PW, y=r()*PH;
        const len=2+r()*7;
        const ang=r()*Math.PI*2;
        ctx.strokeStyle= r()<0.6 ? 'rgba(150,130,100,0.10)' : 'rgba(255,255,255,0.35)';
        ctx.lineWidth=0.18+r()*0.25;
        ctx.beginPath();
        ctx.moveTo(x,y);
        ctx.quadraticCurveTo(x+Math.cos(ang+0.6)*len*0.5, y+Math.sin(ang+0.6)*len*0.5, x+Math.cos(ang)*len, y+Math.sin(ang)*len);
        ctx.stroke();
    }
    //点々
    for(let i=0;i<900;i++){
        ctx.fillStyle= r()<0.7 ? 'rgba(120,100,80,0.07)' : 'rgba(80,70,60,0.12)';
        const rr=0.12+r()*0.35;
        ctx.beginPath();
        ctx.arc(r()*PW, r()*PH, rr, 0, Math.PI*2);
        ctx.fill();
    }
    //ふちを少し焼けさせる
    const edge=ctx.createLinearGradient(0,0,PW,0);
    edge.addColorStop(0,'rgba(190,160,110,0.10)');
    edge.addColorStop(0.06,'rgba(190,160,110,0)');
    edge.addColorStop(0.94,'rgba(190,160,110,0)');
    edge.addColorStop(1,'rgba(190,160,110,0.10)');
    ctx.fillStyle=edge;
    ctx.fillRect(0,0,PW,PH);
    const edge2=ctx.createLinearGradient(0,0,0,PH);
    edge2.addColorStop(0,'rgba(190,160,110,0.09)');
    edge2.addColorStop(0.04,'rgba(190,160,110,0)');
    edge2.addColorStop(0.97,'rgba(190,160,110,0)');
    edge2.addColorStop(1,'rgba(190,160,110,0.09)');
    ctx.fillStyle=edge2;
    ctx.fillRect(0,0,PW,PH);
    ctx.restore();
}//finished

// 1打ぶんのずれと濃さを決める
export function makeStrike(ch, line, col, rand)
{
    const w= isWide(ch) ? 2 : 1;
    const hr=makeRand(hashChar(ch));
    //活字ごとのくせ（いつも同じ）
    const kuseY=(hr()-0.5)*1.0;
    const kuseR=(hr()-0.5)*0.018;
    return {
        ch, line, col, w,
        dx:(rand()-0.5)*0.5,
        dy:kuseY+(rand()-0.5)*0.5,
        rot:kuseR+(rand()-0.5)*0.012,
        a:0.74+rand()*0.26,
        seed:Math.floor(rand()*4294967296)
    };
}

const glyph=document.createElement('canvas');
const gctx=glyph.getContext('2d');

export function drawStrike(paper, s)
{
    const r=makeRand(s.seed);
    const gw=(s.w*CELL+10)*RES;
    const gh=(LH+10)*RES;
    if(glyph.width<gw || glyph.height<gh){
        glyph.width=Math.max(glyph.width,gw);
        glyph.height=Math.max(glyph.height,gh);
    }
    gctx.setTransform(1,0,0,1,0,0);
    gctx.globalCompositeOperation='source-over';
    gctx.globalAlpha=1;
    gctx.clearRect(0,0,glyph.width,glyph.height);
    gctx.setTransform(RES,0,0,RES,0,0);
    gctx.translate(5,5);

    const cx=s.w*CELL/2;
    gctx.fillStyle=INK;
    gctx.strokeStyle=INK;
    gctx.textAlign='center';
    gctx.textBaseline='alphabetic';
    if(s.w==2){
        gctx.font='19px '+FONT_KANA;
        gctx.lineWidth=0.35;
    }else{
        gctx.font='18.5px '+FONT_HALF;
        gctx.lineWidth=0.75;
    }
    gctx.fillText(s.ch, cx, BASE);
    gctx.strokeText(s.ch, cx, BASE);

    //リボンの布目とかすれ
    gctx.globalCompositeOperation='destination-out';
    const n=Math.floor(46*s.w);
    for(let i=0;i<n;i++){
        gctx.globalAlpha=0.25+r()*0.7;
        gctx.beginPath();
        gctx.arc(r()*s.w*CELL, 2+r()*(LH-2), 0.12+r()*0.38, 0, Math.PI*2);
        gctx.fill();
    }
    gctx.globalAlpha=0.10;
    for(let y=0;y<LH;y+=0.9){
        gctx.fillRect(0,y,s.w*CELL,0.28);
    }
    //片当たり（上か下か、左か右が薄い）
    const side=r();
    let g;
    if(side<0.25){
        g=gctx.createLinearGradient(0,BASE-15,0,BASE+3);
    }else if(side<0.5){
        g=gctx.createLinearGradient(0,BASE+3,0,BASE-15);
    }else if(side<0.75){
        g=gctx.createLinearGradient(0,0,s.w*CELL,0);
    }else{
        g=gctx.createLinearGradient(s.w*CELL,0,0,0);
    }
    const weak=0.15+r()*0.4;
    g.addColorStop(0,'rgba(0,0,0,'+weak+')');
    g.addColorStop(0.55,'rgba(0,0,0,0)');
    gctx.globalAlpha=1;
    gctx.fillStyle=g;
    gctx.fillRect(-2,-2,s.w*CELL+4,LH+4);

    //紙にのせる
    const ctx=paper.ctx;
    ctx.save();
    ctx.setTransform(RES,0,0,RES,0,0);
    const x=ML+s.col*CELL+s.dx;
    const y=MT+s.line*LH+s.dy;
    ctx.translate(x+cx, y+BASE-6);
    ctx.rotate(s.rot);
    ctx.translate(-cx, -(BASE-6));
    ctx.globalCompositeOperation='multiply';
    //にじみ
    ctx.globalAlpha=s.a*0.16;
    ctx.drawImage(glyph, 0,0,gw,gh, -5-0.3,-5, gw/RES, gh/RES);
    ctx.drawImage(glyph, 0,0,gw,gh, -5+0.3,-5+0.2, gw/RES, gh/RES);
    ctx.globalAlpha=s.a;
    ctx.drawImage(glyph, 0,0,gw,gh, -5,-5, gw/RES, gh/RES);
    ctx.restore();
}//!!
