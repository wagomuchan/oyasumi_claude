// タイプライターの上半分を描く（紙・プラテン・活字・レバー）
import { CELL, LH, BASE, ML, MT, PW, PH, COLS, RES } from './paper.js?v=6';

const GOLD='#c9a457';

function chromeGrad(ctx, y0, y1)
{
    const g=ctx.createLinearGradient(0,y0,0,y1);
    g.addColorStop(0,'#f4f4f2');
    g.addColorStop(0.35,'#9c9c9a');
    g.addColorStop(0.55,'#e6e6e3');
    g.addColorStop(1,'#5c5c5a');
    return g;
}

// v: 画面の寸法, st: 動いている値
export function drawMachine(ctx, v, st, paper)
{
    const s=v.s;
    const W=v.W, H=v.H, cx=v.cx, py=v.printY;

    ctx.save();
    //部屋（夜、机のライト）
    const bg=ctx.createLinearGradient(0,0,0,H);
    bg.addColorStop(0,'#141a17');
    bg.addColorStop(1,'#0b0e0d');
    ctx.fillStyle=bg;
    ctx.fillRect(0,0,W,H);
    const lamp=ctx.createRadialGradient(W*0.22,-H*0.15,0,W*0.22,-H*0.15,H*1.25);
    lamp.addColorStop(0,'rgba(255,205,140,0.22)');
    lamp.addColorStop(0.5,'rgba(255,190,120,0.07)');
    lamp.addColorStop(1,'rgba(255,190,120,0)');
    ctx.fillStyle=lamp;
    ctx.fillRect(0,0,W,H);

    ctx.translate(st.shake,0);
    const pl=cx-(ML+st.carCol*CELL+CELL/2)*s;  //紙の左はし
    const pt=py-(MT+st.carLine*LH+BASE)*s;      //紙の上はし
    const pw=PW*s;
    const cl=pl-70*s, cr=pl+pw+70*s;            //キャリッジ

    //紙受け（うしろの板）
    ctx.fillStyle='#0d0c0c';
    roundTop(ctx, pl-26*s, py-210*s, pw+52*s, 190*s, 16*s);
    ctx.fill();
    ctx.strokeStyle='rgba(201,164,87,0.35)';
    ctx.lineWidth=1*s;
    roundTop(ctx, pl-20*s, py-204*s, pw+40*s, 184*s, 12*s);
    ctx.stroke();

    //プラテン
    const pg=ctx.createLinearGradient(0,py-24*s,0,py+24*s);
    pg.addColorStop(0,'#090909');
    pg.addColorStop(0.25,'#3a3a3a');
    pg.addColorStop(0.42,'#1c1c1c');
    pg.addColorStop(1,'#050505');
    ctx.fillStyle=pg;
    ctx.fillRect(cl, py-24*s, cr-cl, 48*s);
    drawKnob(ctx, cl-26*s, py, s);
    drawKnob(ctx, cr, py, s);

    //紙
    ctx.save();
    ctx.beginPath();
    ctx.rect(pl-4*s, -10, pw+8*s, py+23*s+10);
    ctx.clip();
    ctx.fillStyle='rgba(0,0,0,0.5)';
    ctx.fillRect(pl+3*s, pt+4*s, pw, PH*s);
    ctx.imageSmoothingEnabled=true;
    ctx.drawImage(paper.canvas, pl, pt, pw, PH*s);
    //上のほうは暗い
    const sh=ctx.createLinearGradient(0,0,0,py);
    sh.addColorStop(0,'rgba(10,12,14,0.55)');
    sh.addColorStop(0.55,'rgba(10,12,14,0.06)');
    sh.addColorStop(1,'rgba(10,12,14,0)');
    ctx.fillStyle=sh;
    ctx.fillRect(pl, 0, pw, py);
    //プラテンに巻きつく所
    const cg=ctx.createLinearGradient(0,py-24*s,0,py+24*s);
    cg.addColorStop(0,'rgba(0,0,0,0.18)');
    cg.addColorStop(0.2,'rgba(0,0,0,0)');
    cg.addColorStop(0.55,'rgba(0,0,0,0)');
    cg.addColorStop(1,'rgba(0,0,0,0.6)');
    ctx.fillStyle=cg;
    ctx.fillRect(pl, py-24*s, pw, 48*s);
    ctx.restore();

    //紙押さえ（行のすきまにいる）
    const by=py-(LH+17.5)*s;
    ctx.fillStyle=chromeGrad(ctx, by-1.4*s, by+1.4*s);
    ctx.fillRect(cl+10*s, by-1.4*s, cr-cl-20*s, 2.8*s);
    for(let i=0;i<2;i++){
        const rx=pl+pw*(i==0 ? 0.22 : 0.78);
        ctx.fillStyle='#161616';
        ctx.fillRect(rx-8*s, by-3.2*s, 16*s, 6.4*s);
        ctx.fillStyle='rgba(255,255,255,0.18)';
        ctx.fillRect(rx-8*s, by-2.6*s, 16*s, 1*s);
    }
    //ベアリングの横棒（紙押さえのうで）
    ctx.fillStyle='#1a1a1a';
    ctx.fillRect(cl+4*s, by-3*s, 8*s, 30*s);
    ctx.fillRect(cr-12*s, by-3*s, 8*s, 30*s);

    //目盛り
    const sy=py+25*s;
    ctx.fillStyle=chromeGrad(ctx, sy, sy+13*s);
    ctx.fillRect(cl, sy, cr-cl, 13*s);
    ctx.fillStyle='#2a2a28';
    ctx.font=(7*s)+'px "Courier New", Courier, monospace';
    ctx.textAlign='center';
    ctx.textBaseline='alphabetic';
    for(let i=0;i<=COLS;i++){
        const x=pl+(ML+i*CELL+CELL/2)*s;
        let h=2.5*s;
        if(i%5==0){ h=4.5*s; }
        ctx.fillRect(x-0.4*s, sy, 0.8*s, h);
        if(i%10==0){
            ctx.fillText(String(i), x, sy+11.5*s);
        }
    }
    //針
    ctx.fillStyle='#b3261e';
    ctx.beginPath();
    ctx.moveTo(cx-3.5*s, sy+13*s);
    ctx.lineTo(cx+3.5*s, sy+13*s);
    ctx.lineTo(cx, sy+5*s);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
    ctx.save();

    //活字のかご
    const bodyY=py+64*s;
    const segY=bodyY+34*s;
    ctx.fillStyle='#050505';
    ctx.fillRect(0, sy+13*s, W, bodyY-sy);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, sy+13*s, W, bodyY-sy-13*s+2);
    ctx.clip();
    for(let i=0;i<44;i++){
        const a=-1.45+i*(2.9/43);
        const x1=cx+Math.sin(a)*46*s, y1=segY-Math.cos(a)*46*s*0.42;
        const x2=cx+Math.sin(a)*170*s, y2=segY-Math.cos(a)*170*s*0.42;
        ctx.strokeStyle= i%2==0 ? '#3c3c3a' : '#2a2a29';
        ctx.lineWidth=2*s;
        ctx.beginPath();
        ctx.moveTo(x1,y1);
        ctx.lineTo(x2,y2);
        ctx.stroke();
        ctx.fillStyle='#6d6d6a';
        ctx.fillRect(x2-1.5*s, y2-1.5*s, 3*s, 3*s);
    }
    ctx.restore();

    //リボン
    const tx=cx+(st.barW-1)*CELL*s/2;
    if(st.ribbon>0){
        const ry=py+10*s-st.ribbon*22*s;
        ctx.fillStyle='#121014';
        ctx.fillRect(cx-26*s, ry, 52*s, 6*s);
        ctx.fillStyle='#8f1d24';
        ctx.fillRect(cx-26*s, ry+6*s, 52*s, 6*s);
        ctx.fillStyle='rgba(255,255,255,0.05)';
        for(let i=0;i<6;i++){
            ctx.fillRect(cx-26*s, ry+i*2*s, 52*s, 0.6*s);
        }
    }

    //カードガイド（ここに打たれる）
    ctx.fillStyle='rgba(225,225,220,0.22)';
    ctx.fillRect(cx-13*s, py+3*s, 26*s, 16*s);
    ctx.strokeStyle='rgba(245,245,240,0.85)';
    ctx.lineWidth=1*s;
    ctx.beginPath();
    ctx.moveTo(cx-13*s, py-7*s);
    ctx.lineTo(cx-13*s, py+19*s);
    ctx.lineTo(cx+13*s, py+19*s);
    ctx.lineTo(cx+13*s, py-7*s);
    ctx.stroke();
    ctx.fillStyle='#b3261e';
    ctx.fillRect(cx-0.5*s, py+3*s, 1*s, 5*s);

    //活字棒
    if(st.bar>0){
        const a0=st.barAngle;
        const rx=cx+Math.sin(a0)*170*s, ry=segY-Math.cos(a0)*170*s*0.42;
        const hx=tx, hy=py-6*s;
        const k=st.bar;
        const ex=rx+(hx-rx)*k, ey=ry+(hy-ry)*k;
        ctx.strokeStyle='#4a4a48';
        ctx.lineWidth=2.6*s;
        ctx.beginPath();
        ctx.moveTo(cx+Math.sin(a0)*46*s, segY-Math.cos(a0)*46*s*0.42);
        ctx.lineTo(ex, ey);
        ctx.stroke();
        ctx.fillStyle='#8a8a86';
        ctx.fillRect(ex-3.5*s, ey-5*s, 7*s, 10*s);
        ctx.fillStyle='rgba(255,255,255,0.35)';
        ctx.fillRect(ex-3.5*s, ey-5*s, 7*s, 1.4*s);
    }

    //本体の前
    ctx.fillStyle=bodyGrad(ctx, bodyY, H);
    ctx.beginPath();
    ctx.moveTo(0, bodyY+22*s);
    ctx.quadraticCurveTo(cx, bodyY-22*s, W, bodyY+22*s);
    ctx.lineTo(W, H+2);
    ctx.lineTo(0, H+2);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle='rgba(255,255,255,0.12)';
    ctx.lineWidth=1.2*s;
    ctx.beginPath();
    ctx.moveTo(0, bodyY+22*s);
    ctx.quadraticCurveTo(cx, bodyY-22*s, W, bodyY+22*s);
    ctx.stroke();
    ctx.strokeStyle=GOLD;
    ctx.lineWidth=1*s;
    ctx.beginPath();
    ctx.moveTo(0, bodyY+31*s);
    ctx.quadraticCurveTo(cx, bodyY-13*s, W, bodyY+31*s);
    ctx.stroke();
    //名前
    const ny=bodyY+38*s;
    if(ny+8*s<H){
        ctx.fillStyle=GOLD;
        ctx.textAlign='center';
        ctx.font='italic '+(19*s)+'px "Didot", "Bodoni 72", "Times New Roman", serif';
        ctx.fillText('Oyasumi', cx, ny);
        ctx.font=(7.5*s)+'px "Courier New", Courier, monospace';
        ctx.fillText('N o . 7', cx, ny+12*s);
    }

    //レバー
    drawLever(ctx, v, st);
    ctx.restore();
}//finished

function bodyGrad(ctx, y0, y1)
{
    const g=ctx.createLinearGradient(0,y0-20,0,y1);
    g.addColorStop(0,'#2b2a29');
    g.addColorStop(0.18,'#121111');
    g.addColorStop(1,'#0a0909');
    return g;
}

function roundTop(ctx, x, y, w, h, r)
{
    ctx.beginPath();
    ctx.moveTo(x, y+h);
    ctx.lineTo(x, y+r);
    ctx.quadraticCurveTo(x, y, x+r, y);
    ctx.lineTo(x+w-r, y);
    ctx.quadraticCurveTo(x+w, y, x+w, y+r);
    ctx.lineTo(x+w, y+h);
    ctx.closePath();
}

function drawKnob(ctx, x, py, s)
{
    const w=26*s, h=58*s;
    ctx.fillStyle=chromeGrad(ctx, py-h/2, py+h/2);
    ctx.fillRect(x, py-h/2, w, h);
    ctx.fillStyle='rgba(0,0,0,0.25)';
    for(let i=0;i<9;i++){
        ctx.fillRect(x+1.5*s+i*2.7*s, py-h/2, 1*s, h);
    }
}

// レバーは画面の左にいる
export function leverPos(v)
{
    const s=v.s;
    return { x:16*s+6, y:v.printY-36*s, len:86*s };
}

function drawLever(ctx, v, st)
{
    const s=v.s;
    const p=leverPos(v);
    //引くと右に倒れる
    const ang=-1.15+st.lever*0.95;
    const ex=p.x+Math.cos(ang)*p.len, ey=p.y+Math.sin(ang)*p.len;
    //台
    ctx.fillStyle='#1c1b1a';
    ctx.fillRect(p.x-12*s, p.y-8*s, 24*s, 26*s);
    ctx.fillStyle=chromeGrad(ctx, p.y-8*s, p.y+18*s);
    ctx.fillRect(p.x-12*s, p.y-8*s, 24*s, 3*s);
    //棒
    ctx.strokeStyle='#5a5a58';
    ctx.lineWidth=6*s;
    ctx.lineCap='round';
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    ctx.strokeStyle='#dcdcd8';
    ctx.lineWidth=2.4*s;
    ctx.beginPath();
    ctx.moveTo(p.x-1*s, p.y-1*s);
    ctx.lineTo(ex-1*s, ey-1*s);
    ctx.stroke();
    //にぎり
    const g=ctx.createRadialGradient(ex-4*s, ey-4*s, 1*s, ex, ey, 12*s);
    g.addColorStop(0,'#555');
    g.addColorStop(0.5,'#151515');
    g.addColorStop(1,'#000');
    ctx.fillStyle=g;
    ctx.beginPath();
    ctx.ellipse(ex, ey, 13*s, 9*s, ang, 0, Math.PI*2);
    ctx.fill();
    ctx.strokeStyle='rgba(255,255,255,0.25)';
    ctx.lineWidth=1*s;
    ctx.stroke();
    //ねじ
    ctx.fillStyle=chromeGrad(ctx, p.y-4*s, p.y+4*s);
    ctx.beginPath();
    ctx.arc(p.x, p.y, 4.5*s, 0, Math.PI*2);
    ctx.fill();

    if(st.hint){
        const a=0.55+0.35*Math.sin(st.time*0.004);
        ctx.fillStyle='rgba(201,164,87,'+a+')';
        ctx.font=(11*s)+'px "Hiragino Mincho ProN", "Yu Mincho", serif';
        ctx.textAlign='left';
        ctx.fillText('← 引くと改行', p.x+42*s, p.y-100*s);
    }
}
