// 音（全部 Web Audio で作る）

export class TypeSound
{
    constructor(){
        this.ctx=null;
        this.muted=false;
        this.noise=null;
        this.out=null;
    }

    unlock(){
        if(!this.ctx){
            const AC=window.AudioContext || window.webkitAudioContext;
            if(!AC){
                return false;
            }
            try{
                //iPhone のマナーモードでも鳴るように
                if(navigator.audioSession){
                    navigator.audioSession.type='playback';
                }
            }catch(e){}
            this.ctx=new AC();
            const comp=this.ctx.createDynamicsCompressor();
            comp.threshold.value=-10;
            comp.ratio.value=4;
            this.out=this.ctx.createGain();
            this.out.gain.value=0.9;
            this.out.connect(comp);
            comp.connect(this.ctx.destination);
            const len=this.ctx.sampleRate*2;
            const buf=this.ctx.createBuffer(1,len,this.ctx.sampleRate);
            const d=buf.getChannelData(0);
            for(let i=0;i<len;i++){
                d[i]=Math.random()*2-1;
            }
            this.noise=buf;
        }
        if(this.ctx.state=='suspended'){
            this.ctx.resume().catch(()=>{});
        }
        return true;
    }

    setMuted(m){
        this.muted=!!m;
    }

    ok(){
        if(this.muted || !this.ctx || this.ctx.state!='running'){
            return false;
        }
        return true;
    }

    // ノイズをフィルタに通して減衰させる
    hiss(t, o){
        const ctx=this.ctx;
        const src=ctx.createBufferSource();
        src.buffer=this.noise;
        src.loop=true;
        const f=ctx.createBiquadFilter();
        f.type=o.type || 'bandpass';
        f.frequency.setValueAtTime(o.freq, t);
        if(o.freq2){
            f.frequency.exponentialRampToValueAtTime(o.freq2, t+(o.sweep || o.decay));
        }
        f.Q.value=o.q || 1;
        const g=ctx.createGain();
        const atk=o.attack || 0.001;
        const hold=o.hold || 0;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(o.gain, t+atk);
        g.gain.setValueAtTime(o.gain, t+atk+hold);
        g.gain.exponentialRampToValueAtTime(0.0001, t+atk+hold+o.decay);
        src.connect(f);
        f.connect(g);
        g.connect(this.out);
        src.start(t, Math.random()*1.5);
        src.stop(t+atk+hold+o.decay+0.05);
    }

    tone(t, o){
        const ctx=this.ctx;
        const osc=ctx.createOscillator();
        osc.type=o.type || 'sine';
        osc.frequency.setValueAtTime(o.freq, t);
        if(o.freq2){
            osc.frequency.exponentialRampToValueAtTime(o.freq2, t+o.decay);
        }
        const g=ctx.createGain();
        const atk=o.attack || 0.001;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(o.gain, t+atk);
        g.gain.exponentialRampToValueAtTime(0.0001, t+atk+o.decay);
        osc.connect(g);
        g.connect(this.out);
        osc.start(t);
        osc.stop(t+atk+o.decay+0.05);
    }

    // 活字が紙をたたく「タッ」
    // k: たたく強さ（だいたい0.3〜1.5）
    strike(k){
        if(!this.ok()){ return; }
        const t=this.ctx.currentTime+0.004;
        let v=k || 1;
        if(v<0.4){ v=0.4; }
        if(v>1.4){ v=1.4; }
        v=v*(0.9+Math.random()*0.2);
        //キーが底まで沈む（コトッ）
        this.hiss(t, {type:'bandpass', freq:2600, q:2, gain:0.12, decay:0.012});
        this.tone(t+0.004, {freq:210, freq2:120, gain:0.16, decay:0.025});
        //活字がプラテンをたたく（ガツッ）
        const h=t+0.022;
        this.hiss(h, {type:'bandpass', freq:1300+Math.random()*600, q:0.8, gain:0.62*v, decay:0.045});
        this.hiss(h, {type:'bandpass', freq:3400, q:1.5, gain:0.28*v, decay:0.018});
        this.hiss(h, {type:'highpass', freq:5500, gain:0.2*v, decay:0.008});
        //本体ごと響く
        this.tone(h, {freq:140, freq2:62, gain:0.55*v, decay:0.08});
        this.hiss(h+0.003, {type:'lowpass', freq:420, gain:0.25*v, decay:0.06});
        //活字棒の金属
        this.tone(h, {type:'triangle', freq:1900+Math.random()*300, gain:0.025*v, decay:0.05});
        //エスケープメントのカチ
        this.escape(h+0.05);
        //活字棒がかごのフェルトに戻る（トッ）
        this.hiss(h+0.12, {type:'lowpass', freq:700, gain:0.1, decay:0.025});
        this.tone(h+0.12, {freq:120, freq2:90, gain:0.08, decay:0.02});
    }

    escape(t){
        this.hiss(t, {type:'bandpass', freq:4300, q:3, gain:0.15, decay:0.01});
        this.tone(t, {type:'triangle', freq:2650, gain:0.03, decay:0.008});
    }

    space(){
        if(!this.ok()){ return; }
        const t=this.ctx.currentTime+0.005;
        this.hiss(t, {type:'lowpass', freq:900, gain:0.22, decay:0.03});
        this.tone(t, {freq:95, freq2:60, gain:0.3, decay:0.05});
        this.escape(t+0.04);
    }

    back(){
        if(!this.ok()){ return; }
        const t=this.ctx.currentTime+0.005;
        this.hiss(t, {type:'lowpass', freq:800, gain:0.18, decay:0.03});
        this.hiss(t+0.03, {type:'bandpass', freq:3600, q:2.5, gain:0.16, decay:0.012});
        this.tone(t+0.03, {freq:180, freq2:120, gain:0.14, decay:0.03});
    }

    // 行の終わりで止まっている
    thud(){
        if(!this.ok()){ return; }
        const t=this.ctx.currentTime+0.005;
        this.tone(t, {freq:80, freq2:55, gain:0.4, decay:0.07});
        this.hiss(t, {type:'lowpass', freq:600, gain:0.3, decay:0.05});
    }

    // チン
    bell(){
        if(!this.ok()){ return; }
        const t=this.ctx.currentTime+0.02;
        const f=2380;
        const parts=[[1,0.30,1.7],[2.76,0.11,0.8],[5.40,0.05,0.4],[8.93,0.025,0.22]];
        for(let i=0;i<parts.length;i++){
            this.tone(t, {freq:f*parts[i][0], gain:parts[i][1], decay:parts[i][2], attack:0.002});
        }
        this.hiss(t, {type:'highpass', freq:6500, gain:0.08, decay:0.005});
    }

    // レバー：ガチッ（一行まわる）→ ジジジッ（走る）→ ガッチャン
    // 走る時間（秒）を返す。音を消してても絵を合わせるため
    lever(dist){
        let d=0.12+dist*0.006;
        if(d>0.36){ d=0.36; }
        if(!this.ok()){ return d; }
        let t=this.ctx.currentTime+0.005;
        //行送りのつめ
        this.linefeed(t);
        t+=0.09;
        if(dist>0){
            //ラックの歯をつめがはじいていく
            const n=Math.floor(d*90);
            for(let i=0;i<n;i++){
                const x=d*Math.sqrt(i/n);   //だんだん速く
                this.hiss(t+x, {type:'bandpass', freq:2800+Math.random()*1800, q:5, gain:0.05+0.07*(i/n), decay:0.006});
            }
            this.hiss(t, {type:'lowpass', freq:260, gain:0.14, attack:0.04, hold:d-0.05, decay:0.02});
            this.hiss(t, {type:'bandpass', freq:900, freq2:1500, sweep:d, q:2, gain:0.05, attack:0.05, hold:d-0.06, decay:0.02});
            this.slam(t+d, 0.75+Math.min(0.25, dist/80));
        }
        return d;
    }

    linefeed(t){
        this.hiss(t, {type:'bandpass', freq:2200, q:2, gain:0.42, decay:0.018});
        this.tone(t, {freq:320, freq2:170, gain:0.32, decay:0.04});
        this.hiss(t+0.004, {type:'lowpass', freq:600, gain:0.22, decay:0.04});
        //つめが落ちる
        this.hiss(t+0.038, {type:'bandpass', freq:3600, q:3, gain:0.22, decay:0.01});
        this.tone(t+0.038, {freq:240, freq2:160, gain:0.14, decay:0.025});
    }

    // 止め金にぶつかる
    slam(t, v){
        //本体の低いドン
        this.tone(t, {freq:120, freq2:46, gain:1.0*v, decay:0.24});
        this.tone(t, {freq:63, gain:0.5*v, decay:0.3});
        this.hiss(t, {type:'lowpass', freq:500, gain:0.7*v, decay:0.12});
        //鉄と鉄のガシャ
        this.hiss(t, {type:'bandpass', freq:950, q:0.7, gain:0.85*v, decay:0.14});
        this.hiss(t, {type:'bandpass', freq:2500, q:1.1, gain:0.5*v, decay:0.08});
        this.hiss(t, {type:'highpass', freq:5200, gain:0.3*v, decay:0.035});
        //鉄の鳴り
        const parts=[[523,0.06,0.3],[1247,0.045,0.25],[1987,0.03,0.2],[3121,0.02,0.15]];
        for(let i=0;i<parts.length;i++){
            this.tone(t, {type:'triangle', freq:parts[i][0]*(0.98+Math.random()*0.04), gain:parts[i][1]*v, decay:parts[i][2]});
        }
        //はね返ってもう一回（チャン）
        const b=t+0.06;
        this.hiss(b, {type:'bandpass', freq:1600, q:1, gain:0.35*v, decay:0.05});
        this.tone(b, {freq:150, freq2:80, gain:0.32*v, decay:0.06});
        //ベルがちょっと共鳴
        this.tone(t+0.01, {freq:2380, gain:0.018, decay:0.6});
    }

    ratchet(t){
        this.hiss(t, {type:'bandpass', freq:3000, q:4, gain:0.3, decay:0.012});
        this.tone(t, {type:'triangle', freq:1800, gain:0.05, decay:0.01});
        this.tone(t, {freq:220, freq2:140, gain:0.12, decay:0.02});
    }

    shift(){
        if(!this.ok()){ return; }
        const t=this.ctx.currentTime+0.005;
        this.tone(t, {freq:75, freq2:52, gain:0.4, decay:0.09});
        this.hiss(t, {type:'lowpass', freq:900, gain:0.22, decay:0.05});
    }

    // 活字かごを入れかえる
    swap(){
        if(!this.ok()){ return; }
        const t=this.ctx.currentTime+0.005;
        this.tone(t, {freq:70, freq2:45, gain:0.5, decay:0.12});
        this.hiss(t, {type:'bandpass', freq:900, q:0.9, gain:0.35, decay:0.08});
        for(let i=0;i<7;i++){
            this.hiss(t+0.06+Math.random()*0.16, {type:'bandpass', freq:2500+Math.random()*2500, q:5, gain:0.06+Math.random()*0.06, decay:0.01});
        }
        this.tone(t+0.2, {freq:110, freq2:70, gain:0.3, decay:0.06});
    }

    // 紙を巻きこむ
    paperIn(){
        if(!this.ok()){ return; }
        const t=this.ctx.currentTime+0.01;
        let x=0;
        for(let i=0;i<16;i++){
            this.ratchet(t+x);
            x+=0.07-i*0.0025;
        }
        this.hiss(t, {type:'bandpass', freq:1800, q:0.6, gain:0.06, attack:0.1, hold:x-0.1, decay:0.1});
    }

    // 紙を抜く
    paperOut(){
        if(!this.ok()){ return; }
        const t=this.ctx.currentTime+0.01;
        this.hiss(t, {type:'bandpass', freq:2600, freq2:700, sweep:0.5, q:0.7, gain:0.22, attack:0.04, hold:0.35, decay:0.15});
        for(let i=0;i<5;i++){
            this.ratchet(t+i*0.03);
        }
    }
}//finished
