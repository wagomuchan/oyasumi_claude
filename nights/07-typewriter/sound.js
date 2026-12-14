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
    strike(){
        if(!this.ok()){ return; }
        const t=this.ctx.currentTime+0.005;
        const v=0.85+Math.random()*0.3;
        //キーが沈む
        this.hiss(t, {type:'bandpass', freq:3200, q:2, gain:0.10, decay:0.012});
        //活字がプラテンをたたく
        this.hiss(t+0.018, {type:'bandpass', freq:1500+Math.random()*500, q:0.9, gain:0.55*v, decay:0.04});
        this.hiss(t+0.018, {type:'highpass', freq:5200, gain:0.22*v, decay:0.009});
        this.tone(t+0.018, {freq:150, freq2:70, gain:0.42*v, decay:0.06});
        this.hiss(t+0.022, {type:'bandpass', freq:850, q:1.2, gain:0.12, decay:0.025});
        //エスケープメントのカチ
        this.escape(t+0.06);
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

    // レバー：カチカチ → ザーッ → ガシャン
    lever(dist){
        if(!this.ok()){ return; }
        let t=this.ctx.currentTime+0.005;
        this.ratchet(t);
        this.ratchet(t+0.045);
        t+=0.08;
        if(dist>0){
            const d=0.10+dist*0.006;
            this.hiss(t, {type:'bandpass', freq:650, freq2:1700, sweep:d, q:1.1, gain:0.16, attack:0.02, hold:d-0.02, decay:0.03});
            this.hiss(t, {type:'lowpass', freq:300, gain:0.12, attack:0.02, hold:d-0.02, decay:0.03});
            t+=d;
            this.tone(t, {freq:95, freq2:50, gain:0.65, decay:0.12});
            this.hiss(t, {type:'bandpass', freq:1100, q:0.8, gain:0.5, decay:0.09});
            this.hiss(t, {type:'highpass', freq:4000, gain:0.15, decay:0.02});
            this.tone(t, {type:'triangle', freq:1340, gain:0.035, decay:0.18});
        }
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
