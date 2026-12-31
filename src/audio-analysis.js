/*
 * Song analysis: tempo, beat phase, first downbeat, loudness per beat and repeated
 * parts. Ported from the sister project PowerBeats Layout Workshop (same author),
 * unchanged except for the choice of the tempo (detectTempo, halfBeat), barEdges(), soundAccents(),
 * soundStops()
 * and the wrapper at the end. Browser only (uses Web Audio).
 */
(function (root) {
'use strict';
const SR=22050, N1=1024, H1=256, N2=4096, H2=2048;
const tick=()=>new Promise(r=>setTimeout(r,0));
const clamp=(v,a,b)=>v<a?a:v>b?b:v;
function makeFFT(n){
  const lv=Math.log2(n)|0, cs=new Float64Array(n/2), sn=new Float64Array(n/2), rev=new Uint32Array(n);
  for(let i=0;i<n/2;i++){cs[i]=Math.cos(2*Math.PI*i/n);sn[i]=Math.sin(2*Math.PI*i/n)}
  for(let i=0;i<n;i++){let r=0,x=i;for(let j=0;j<lv;j++){r=(r<<1)|(x&1);x>>=1}rev[i]=r}
  return (re,im)=>{
    for(let i=0;i<n;i++){const j=rev[i];if(j>i){let t=re[i];re[i]=re[j];re[j]=t;t=im[i];im[i]=im[j];im[j]=t}}
    for(let size=2;size<=n;size<<=1){const h=size>>1,st=n/size;
      for(let i=0;i<n;i+=size){for(let j=i,k=0;j<i+h;j++,k+=st){const l=j+h,c=cs[k],s=sn[k];
        const tr=re[l]*c+im[l]*s, ti=im[l]*c-re[l]*s; re[l]=re[j]-tr; im[l]=im[j]-ti; re[j]+=tr; im[j]+=ti}}}
  };
}
const hann=n=>{const w=new Float64Array(n);for(let i=0;i<n;i++)w[i]=0.5-0.5*Math.cos(2*Math.PI*i/n);return w};
/* ================= Audio analysis ================= */
async function decodeToMono(arrayBuf){
  const tmp=new OfflineAudioContext(1,1,44100);
  const buf=await tmp.decodeAudioData(arrayBuf).catch(()=>{throw new Error('対応していない形式か、ファイルが壊れています');});
  return buf;
}
async function resampleMono(buf){
  const len=Math.ceil(buf.duration*SR);
  const oc=new OfflineAudioContext(1,len,SR);
  const s=oc.createBufferSource(); s.buffer=buf; s.connect(oc.destination); s.start();
  const r=await oc.startRendering(); return r.getChannelData(0);
}
function movAvgSub(e,w){ // high-pass by moving average, half-wave
  const n=e.length,ps=new Float64Array(n+1),o=new Float32Array(n);
  for(let i=0;i<n;i++)ps[i+1]=ps[i]+e[i];
  for(let i=0;i<n;i++){const a=Math.max(0,i-w),b=Math.min(n,i+w+1);o[i]=Math.max(0,e[i]-(ps[b]-ps[a])/(b-a))}
  let s=0;for(let i=0;i<n;i++)s+=o[i]*o[i]; s=Math.sqrt(s/n)||1;
  for(let i=0;i<n;i++)o[i]/=s; return o;
}
function gaussSmooth(e,sig){
  const r=Math.ceil(sig*3),k=[];let ks=0;for(let i=-r;i<=r;i++){const v=Math.exp(-0.5*i*i/(sig*sig));k.push(v);ks+=v}
  const n=e.length,o=new Float32Array(n);
  for(let i=0;i<n;i++){let s=0;for(let j=-r;j<=r;j++){const q=i+j;if(q>=0&&q<n)s+=e[q]*k[j+r]}o[i]=s/ks}return o;
}
async function analyze(x,progress){
  const fps=SR/H1, T=Math.max(2,Math.floor((x.length-N1)/H1)+1);
  const fft=makeFFT(N1), win=hann(N1), re=new Float64Array(N1), im=new Float64Array(N1);
  const binHz=SR/N1, lowMax=Math.round(150/binHz), hiMin=Math.round(2000/binHz), hiMax=Math.round(8000/binHz), fMax=Math.round(9000/binHz);
  let prev=new Float32Array(N1/2+1), cur=new Float32Array(N1/2+1);
  const full=new Float32Array(T), low=new Float32Array(T), hi=new Float32Array(T), rmsDb=new Float32Array(T);
  for(let t=0;t<T;t++){
    const o=t*H1; let e=0;
    for(let i=0;i<N1;i++){re[i]=(x[o+i]||0)*win[i];im[i]=0}
    for(let i=o+(N1-H1)/2;i<o+(N1+H1)/2;i++){const v=x[i]||0;e+=v*v}
    rmsDb[t]=10*Math.log10(e/H1+1e-12);
    fft(re,im);
    let f=0,l=0,h=0;
    for(let k=1;k<=fMax;k++){const m=Math.log1p(10*Math.sqrt(re[k]*re[k]+im[k]*im[k]));cur[k]=m;const d=m-prev[k];
      if(d>0){f+=d;if(k<=lowMax)l+=d;else if(k>=hiMin&&k<=hiMax)h+=d}}
    full[t]=f;low[t]=l;hi[t]=h; const sw=prev;prev=cur;cur=sw;
    if((t&2047)===0){progress(0.05+0.55*t/T);await tick()}
  }
  // chroma + timbre pass
  const T2=Math.max(1,Math.floor((x.length-N2)/H2)+1), fft2=makeFFT(N2), win2=hann(N2), re2=new Float64Array(N2), im2=new Float64Array(N2);
  const pc=new Int8Array(N2/2+1).fill(-1), band=new Int8Array(N2/2+1).fill(-1);
  for(let k=1;k<=N2/2;k++){const f=k*SR/N2;
    if(f>=60&&f<=2100)pc[k]=((Math.round(12*Math.log2(f/440))+69)%12+12)%12;
    if(f>=80&&f<10000)band[k]=Math.min(11,Math.floor(12*Math.log(f/80)/Math.log(10000/80)))}
  const chroma=new Float32Array(T2*12), timbre=new Float32Array(T2*12);
  for(let t=0;t<T2;t++){
    const o=t*H2;for(let i=0;i<N2;i++){re2[i]=(x[o+i]||0)*win2[i];im2[i]=0}
    fft2(re2,im2);
    for(let k=1;k<=N2/2;k++){const p2=re2[k]*re2[k]+im2[k]*im2[k];
      if(pc[k]>=0)chroma[t*12+pc[k]]+=Math.sqrt(p2); if(band[k]>=0)timbre[t*12+band[k]]+=p2}
    for(let b=0;b<12;b++)timbre[t*12+b]=Math.log10(timbre[t*12+b]+1e-9);
    if((t&255)===0){progress(0.6+0.3*t/T2);await tick()}
  }
  const wHP=Math.round(0.25*fps);
  const env={full:movAvgSub(full,wHP),low:movAvgSub(low,wHP),hi:movAvgSub(hi,wHP)};
  env.drum=new Float32Array(T);for(let i=0;i<T;i++)env.drum[i]=env.low[i]+env.hi[i];
  env.comb=new Float32Array(T);for(let i=0;i<T;i++)env.comb[i]=env.full[i]+0.5*env.drum[i];
  env.combS=gaussSmooth(env.comb,1.5); env.lowS=gaussSmooth(env.low,2);
  return {dur:x.length/SR,fps,T,T2,env,rmsDb,chroma,timbre,tc:ONSET_TC,
          f2t:t=>(t*H2+N2/2)/SR, rmsT:t=>(t*H1+N1/2)/SR};
}
const ONSET_TC=0.03; // onset-frame → time calibration (s), measured on synthetic clicks

/* ---------- tempo ---------- */
function acfPeaks(e,fps,minB=55,maxB=230){
  const T=e.length, lagMin=Math.floor(60*fps/maxB), lagMax=Math.ceil(60*fps/minB), L=2*lagMax+2;
  const acf=new Float64Array(L+1);
  for(let lag=lagMin;lag<=L;lag++){let s=0;for(let t=0;t+lag<T;t++)s+=e[t]*e[t+lag];acf[lag]=s/Math.max(1,T-lag)}
  const sc=new Float64Array(lagMax+2);
  for(let lag=lagMin;lag<=lagMax;lag++){const b=60*fps/lag;const pr=Math.exp(-0.5*Math.pow(Math.log2(b/120)/0.9,2));
    sc[lag]=(acf[lag]+0.5*acf[2*lag])*pr}
  const pk=[];
  for(let lag=lagMin+1;lag<lagMax;lag++){if(sc[lag]>sc[lag-1]&&sc[lag]>=sc[lag+1]){
    const a=sc[lag-1],b=sc[lag],c=sc[lag+1],den=a-2*b+c,d=den?0.5*(a-c)/den:0;pk.push({bpm:60*fps/(lag+d),s:b})}}
  pk.sort((p,q)=>q.s-p.s); const mx=pk.length?pk[0].s:1;
  return pk.slice(0,4).map(p=>({bpm:p.bpm,s:p.s/mx}));
}
function combBest(e,fps,bpm,phStep=1){
  const P=60*fps/bpm,T=e.length;let best=-1,bp=0;
  for(let ph=0;ph<P;ph+=phStep){let s=0,n=0;for(let p=ph;p<T-1;p+=P){const i=p|0,fr=p-i;s+=e[i]*(1-fr)+e[i+1]*fr;n++}s/=Math.max(1,n);if(s>best){best=s;bp=ph}}
  return {score:best,phase:bp};
}
function refineBpm(A,bpm,range=0.015){
  const e=A.env.combS,fps=A.fps;let best={bpm,...combBest(e,fps,bpm)};
  const lo=bpm*(1-range),hi=bpm*(1+range),st=(hi-lo)/40;
  for(let b=lo;b<=hi;b+=st){const r=combBest(e,fps,b);if(r.score>best.score)best={bpm:b,...r}}
  const c=best.bpm;
  for(let b=c-st;b<=c+st;b+=st/12){const r=combBest(e,fps,b,0.5);if(r.score>best.score)best={bpm:b,...r}}
  const bi=Math.round(best.bpm);
  if(Math.abs(bi-best.bpm)<Math.max(0.6,st*2)){const r=combBest(e,fps,bi,0.25);if(r.score>=0.985*best.score)best={bpm:bi,...r,snapped:true}}
  best.bpm=Math.round(best.bpm*100)/100;
  const f=combBest(e,fps,best.bpm,0.1);best.phase=f.phase;best.score=f.score;
  return best;
}
function phaseToSec(A,phase,bpm){const p=60/bpm;const t=phase/A.fps+A.tc;return ((t%p)+p)%p}
// First guesses, from how strongly the onsets repeat after 1 and 2 beats. Songs were often taken at
// 2/3 or 3/4 of their tempo this way, so detectTempo() below only starts from these.
function roughTempos(A){
  const srcs=[['full','full'],['drum','drum'],['low','low']];const m=[];
  for(const [k,lab] of srcs){for(const p of acfPeaks(A.env[k],A.fps)){
    const h=m.find(q=>Math.abs(q.bpm-p.bpm)/p.bpm<0.02);
    if(h){h.s+=p.s;if(!h.src.includes(lab))h.src.push(lab)}else m.push({bpm:p.bpm,s:p.s,src:[lab]})}}
  m.sort((a,b)=>b.s-a.s);
  const out=[];
  for(const c of m.slice(0,5)){const r=refineBpm(A,c.bpm);
    if(out.some(o=>Math.abs(o.bpm-r.bpm)<0.3))continue;
    out.push({bpm:r.bpm,phase:r.phase,score:c.s,src:c.src})}
  return out;
}
// How well onsets match themselves shifted by a lag (frames): 1 = the same, 0 = unrelated.
function repeatOf(e){
  const n=e.length,o=new Float32Array(n),memo=new Map();let m=0,v=0;
  for(let i=2;i<n-2;i++){o[i]=(e[i-2]+2*e[i-1]+3*e[i]+2*e[i+1]+e[i+2])/9;m+=o[i]}
  m/=n;for(let i=0;i<n;i++){o[i]-=m;v+=o[i]*o[i]} v=v/n||1;
  const at=l=>{if(!memo.has(l)){let s=0;for(let t=0;t+l<n;t++)s+=o[t]*o[t+l];memo.set(l,s/(n-l)/v)}return memo.get(l)};
  return lag=>{let b=-1;for(let l=Math.max(1,Math.floor(lag-1));l<=Math.ceil(lag+1)&&l<n*0.8;l++)b=Math.max(b,at(l));return b};
}
// How much a beat of P frames at this tempo is like the beat of the song (rep: repeatOf of its onsets).
function tempoScore(rep,P,bpm){
  let s=0;for(const [n,w] of [[1,0.15],[2,0.15],[4,0.35],[8,0.35]])for(const f of rep)s+=w*f(P*n)/3;
  return s*Math.exp(-0.5*Math.pow(Math.log2(bpm/140)/0.9,2));
}
// The tempos the song may have, the most likely first: { bpm, phase (frames), score, half, unsure }.
// The first guesses and their simple ratios are compared by how well the low, high and all onsets
// repeat after 1, 2, 4 and 8 beats: a wrong tempo (2:3, 3:4) does not repeat after whole bars.
// Double and half tempo repeat alike; the weight around 140 BPM decides between them.
function detectTempo(A){
  const rep=['low','hi','full'].map(k=>repeatOf(A.env[k])),out=[];
  for(const c of roughTempos(A).slice(0,4))for(const k of [1,2,1/2,3/2,2/3,4/3,3/4]){
    const b=c.bpm*k;if(b<65||b>200||out.some(o=>Math.abs(o.bpm-b)/b<0.01))continue;
    const r=refineBpm(A,b,0.006);
    out.push({bpm:r.bpm,phase:r.phase,score:tempoScore(rep,60/r.bpm*A.fps,r.bpm)});
  }
  out.sort((a,b)=>b.score-a.score);
  return out.map(c=>Object.assign(c,settleHalf(A,c.bpm,c.phase)));
}
// The phase is where the onsets are strongest, which is half a beat off in songs with strong
// off-beats (open hi-hats, snares). The kick and bass tell the two apart: how much stronger the low
// onsets are on the beat than between the beats, in standard deviations (< 0: stronger between).
function lowOnBeat(A,bpm,phase){
  const p=60/bpm,t0=phaseToSec(A,phase,bpm),n=Math.floor((A.dur-t0)/p*2)-2,v=[[],[]];
  for(let i=2;i<n;i++){const f=(t0+i*p/2-A.tc)*A.fps;let m=0;
    for(let j=Math.floor(f-3);j<=Math.ceil(f+3);j++)m=Math.max(m,A.env.low[j]||0);
    v[i%2].push(m)}
  if(v[1].length<8)return 0;
  const mu=a=>a.reduce((s,x)=>s+x,0)/a.length,a=mu(v[0]),b=mu(v[1]);
  return (a-b)/(Math.sqrt((mu(v[0].map(x=>(x-a)**2))+mu(v[1].map(x=>(x-b)**2)))/2)||1);
}
// Whether the song's first sound falls on the beat: 1 = on it, -1 = between two beats. 0 (cannot
// tell) when it fades in, or when the file starts in the middle of the music.
function firstSound(A){
  if(A.first===undefined){
    const s=soundRange(A,-32).start,i=Math.round((s-A.rmsT(0))*A.fps),top=(a,b)=>Math.max(-120,...A.rmsDb.subarray(Math.max(0,a),b));
    A.first=i>8&&top(i,i+7)-top(i-8,i-2)>=12?s+0.02:null;       // 0.02 s: heard a little before its peak
  }
  return A.first;
}
function startOnBeat(A,bpm,phase){const f=firstSound(A);return f==null?0:Math.cos(2*Math.PI*(f-phaseToSec(A,phase,bpm))*bpm/60)}
function halfOff(A,bpm,phase){const P=60*A.fps/bpm;return (phase+P/2)%P}
// Moves the phase half a beat when the first sound and the low onsets say so. The first sound counts
// most: in six songs checked by ear it was right every time, the low onsets alone in three of them.
// half: moved; unsure: the two disagree or say little, so the user should listen.
function halfSigns(low,start){
  const sum=low+start,half=start?sum<0:low<-0.25;
  return {half,low,start,unsure:start?Math.abs(sum)<0.5||(low*start<0&&Math.abs(low)>0.25):low>-0.5&&low<0.25};
}
function settleHalf(A,bpm,phase){
  const s=halfSigns(lowOnBeat(A,bpm,phase),startOnBeat(A,bpm,phase));
  return Object.assign({phase:s.half?halfOff(A,bpm,phase):phase},s);
}
// The share of the song (0..1) that one steady tempo does not fit, 0 when it fits (one odd part, such
// as a slowing end, is let pass). In parts of 20 s: a part does not fit when a tempo up to a fifth away
// finds clearly stronger beats there. Songs played by hand and songs that change tempo come out high.
function tempoMisfit(A,bpm){
  const snd=soundRange(A,-32),L=Math.round(20*A.fps),end=Math.min(A.T,snd.end*A.fps);let n=0,bad=0;
  for(let a=Math.max(0,Math.round(snd.start*A.fps));a+L<=end;a+=L){
    const e=A.env.combS.subarray(a,a+L),own=combBest(e,A.fps,bpm).score;let best=own;
    for(let k=-72;k<=88;k++)best=Math.max(best,combBest(e,A.fps,bpm*(1+k*0.0025)).score);
    n++;if(own<0.9*best)bad++}
  return bad>=2&&bad>=0.2*n?bad/n:beatSlip(A,bpm);
}
// The tempo can stay the same while the beat does not: with half a beat too many (or too few) in the
// song, one steady tempo is on the off-beat from there on. The share (0..1) of the beats, followed
// one by one, on the lesser of the two sides of the steady beat; 0 when below SLIP_SHARE. In 26 songs
// with a steady beat it was 0.04 at most, in the one with such a slip 0.17.
const SLIP_SHARE=0.1;
function beatSlip(A,bpm){
  const p=60/bpm,t0=phaseToSec(A,combBest(A.env.combS,A.fps,bpm).phase,bpm),tr=trackBeats(A,bpm),times=tr?tr.times:[];let on=0,off=0;
  for(const t of times){const o=Math.abs((((t-t0)/p)%1+1.5)%1-0.5);if(o<0.15)on++;else if(o>0.35)off++}
  const v=times.length?Math.min(on,off)/times.length:0;
  return v>=SLIP_SHARE?v:0;
}

/* ---------- the beats of a song whose tempo changes ---------- */
// Follows the beat one by one: each beat comes about as long after the last as that one did
// (TRACK_STIFF: what a change costs; TRACK_JUMP: what a sudden new tempo costs, once), where the
// onsets are strong. On the beat and half way to the next count alike: a chain that only looked for
// the strongest onsets hopped between the beats and the off-beats when a new part began. Which of
// the two is the beat is settled at the end for the whole song, as settleHalf() does. The tempo
// stays within TRACK_RANGE of bpm.
// Returns { times: [s, ...], half, unsure, sure }. sure (0..1): the share of the beats found again
// when it starts from a tempo 7% lower and higher; in songs with a vague beat they come out apart.
const TRACK_STIFF=1500,TRACK_JUMP=6,TRACK_RANGE=0.22,TRACK_UP=3;
function trackOnce(x,f,bpm){
  const P0=60*f/bpm,lo=Math.round(P0*(1-TRACK_RANGE)),m=Math.round(P0*(1+TRACK_RANGE))-lo+1,T=x.length;
  const S=new Float32Array(T*m),B=new Int16Array(T*m).fill(-1),top=new Float32Array(T),topAt=new Int16Array(T);
  const D=Math.max(3,Math.round(P0*0.05)),cost=Array.from({length:D+1},(_,d)=>TRACK_STIFF*Math.log(1+d/P0)**2);
  for(let t=0;t<T;t++){
    let best=-1e9,at=0;
    for(let k=0;k<m;k++){
      const P=lo+k,s=t-P,h=P>>1;let v=0,from=-1;
      if(s>=0){
        const r=s*m;v=-1e9;
        for(let j=Math.max(0,k-D);j<=Math.min(m-1,k+D);j++){const c=S[r+j]-cost[Math.abs(j-k)];if(c>v){v=c;from=j}}
        if(top[s]-TRACK_JUMP>v){v=top[s]-TRACK_JUMP;from=topAt[s]}
      }
      v+=t>=h?(x[t]+x[t-h])/2:x[t];
      S[t*m+k]=v;B[t*m+k]=from;if(v>best){best=v;at=k}
    }
    top[t]=best;topAt[t]=at;
  }
  let t=0,k=0,v=-1e9;
  for(let i=Math.max(0,T-lo-m);i<T;i++)if(top[i]>v){v=top[i];t=i;k=topAt[i]}
  const beats=[];
  for(;;){beats.push(t/f);const j=B[t*m+k];if(j<0)break;t-=lo+k;k=j}
  beats.reverse();
  // each beat on a line through the three before and after it: single onsets are early or late
  return beats.map((_,i)=>{let s=0,sx=0,sy=0,sxx=0,sxy=0;
    for(let j=Math.max(0,i-3);j<=Math.min(beats.length-1,i+3);j++){const g=1-Math.abs(j-i)/4,X=j-i,y=beats[j];s+=g;sx+=g*X;sy+=g*y;sxx+=g*X*X;sxy+=g*X*y}
    const den=s*sxx-sx*sx;return den?(sy*sxx-sx*sxy)/den:beats[i]});
}
// Where the tempo changes, the chain can come out half a beat off: the beat before, the off-beat
// after. The low, high and all onsets on the beat against those between the beats show it, since a
// song keeps much the same mix of them on its beats: the sides are chosen beat by beat so that the
// mix stays the same, and changing sides costs SIDE_STEADY where the tempo is steady (another part
// of the song, not a slip) and SIDE_TURN where it changes. The beat at a change of sides is 1.5 long.
// The low ones count SIDE_LOW times as much, as they tell the beat from the off-beat best.
const SIDE_STEADY=60,SIDE_TURN=28,SIDE_CHANGE=0.015,SIDE_LOW=1.6;
function keepSide(A,times){
  const n=times.length-1,envs=[A.env.low,A.env.hi,A.env.combS];
  const at=(env,t)=>{const f=(t-A.tc)*A.fps;let m=0;for(let j=Math.floor(f-3);j<=Math.ceil(f+3);j++)m=Math.max(m,env[j]||0);return m};
  const d=envs.map((env,c)=>{const v=[];for(let i=0;i<n;i++)v.push(at(env,times[i])-at(env,(times[i]+times[i+1])/2));
    const r=Math.sqrt(v.reduce((s,x)=>s+x*x,0)/n)||1;return v.map(x=>Math.max(-2,Math.min(2,x/r))*(c?1:SIDE_LOW))});
  // the mix that tells the sides apart best: the main axis of the 8-beat means
  const avg=d.map(v=>v.map((_,i)=>{let s=0,m=0;for(let j=Math.max(0,i-4);j<Math.min(n,i+4);j++){s+=v[j];m++}return s/m}));
  let u=[1,1,1];
  for(let r=0;r<30;r++){const w=[0,0,0];for(let i=0;i<n;i++){const p=u[0]*avg[0][i]+u[1]*avg[1][i]+u[2]*avg[2][i];for(let c=0;c<3;c++)w[c]+=p*avg[c][i]}
    const l=Math.hypot(...w)||1;u=w.map(x=>x/l)}
  let a=0,b=-1e9;const from=[];
  for(let i=0;i<n;i++){
    const e=u[0]*d[0][i]+u[1]*d[1][i]+u[2]*d[2][i],w=Math.min(8,i,n-i);
    const turn=w>=4&&Math.abs(Math.log((times[i+w]-times[i])/(times[i]-times[i-w])))>SIDE_CHANGE,c=turn?SIDE_TURN:SIDE_STEADY;
    if(i===0){b=-e;a=e;from.push([0,1]);continue}
    const fa=b-c>a?1:0,fb=a-c>b?0:1,na=(fa?b-c:a)+e,nb=(fb?b:a-c)-e;from.push([fa,fb]);a=na;b=nb;
  }
  const side=new Uint8Array(n);let s=b>a?1:0;
  for(let i=n-1;i>=0;i--){side[i]=s;s=from[i][s]}
  if(side.every(x=>x===side[0]))return times;
  const out=[];
  for(let i=0;i<n;i++){const t=side[i]?(times[i]+times[i+1])/2:times[i];
    if(!out.length||t-out[out.length-1]>0.75*(times[i+1]-times[i]))out.push(t)}
  return out;
}
// The onsets against the 6 s around them (quiet parts count too), in steps of a third of a frame.
function trackInput(A){
  if(A.trackIn)return A.trackIn;
  const e=A.env.combS,n=e.length,w=Math.round(3*A.fps),q=new Float64Array(n+1),c=new Float64Array(n+1),o=new Float32Array(n);
  for(let i=0;i<n;i++){q[i+1]=q[i]+e[i]*e[i];c[i+1]=c[i]+e[i]}
  const all=Math.sqrt(q[n]/n)||1;
  for(let i=0;i<n;i++){const a=Math.max(0,i-w),b=Math.min(n,i+w+1),r=Math.sqrt((q[b]-q[a])/(b-a));o[i]=Math.min(4,(e[i]-(c[b]-c[a])/(b-a))/Math.max(r,0.25*all))}
  const x=new Float32Array((n-1)*TRACK_UP+1);
  for(let i=0;i<x.length;i++){const k=i/TRACK_UP|0,f=i/TRACK_UP-k;x[i]=o[k]*(1-f)+(o[k+1]||0)*f}
  return A.trackIn=x;
}
function follow(A,bpm){return trackOnce(trackInput(A),A.fps*TRACK_UP,bpm).map(t=>t+A.tc)}
// Which of the tempos to start following from, in a song whose tempo changes: there detectTempo()
// can take a wrong one (2:3), as the song does not repeat after an even time. So each is followed,
// and the onsets are compared again on the clock of the beats found. Tempos that lead to the same
// beats score alike: the first of them stays, and so it does against its own double or half, which
// detectTempo() has weighed already. Returns the candidates with that one first.
const FOLLOW_TRY=6,FOLLOW_SAME=0.97;
function pickFollowed(A,cands,snd){
  const found=[],score=cands.slice(0,FOLLOW_TRY).map((c,ci)=>{
    const t=follow(A,c.bpm).filter(x=>x>=snd.start-0.3&&x<=snd.end+0.3),n=t.length-1;
    if(n<32)return -1;
    const bpm=found[ci]=60*n/(t[n]-t[0]),N=Math.round(60/bpm*A.fps);
    const rep=['low','hi','full'].map(k=>{const e=A.env[k],v=new Float32Array(n*N);
      for(let i=0;i<n;i++)for(let j=0;j<N;j++){const x=(t[i]+(t[i+1]-t[i])*j/N-A.tc)*A.fps,a=Math.floor(x),f=x-a;v[i*N+j]=(e[a]||0)*(1-f)+(e[a+1]||0)*f}
      return repeatOf(v)});
    return tempoScore(rep,N,bpm)});
  const top=Math.max(...score),i=score.findIndex(s=>s>=FOLLOW_SAME*top);
  const octave=i>0&&Math.abs(Math.abs(Math.log2(found[i]/found[0]))-1)<0.06;
  return top>0&&i>0&&!octave?[cands[i],...cands.filter((_,j)=>j!==i)]:cands;
}
// follow() stays within a fifth of one tempo, so where a song falls to half of it, it counts two beats
// for one. There only half as many onsets come to a beat as in the rest of the song (its fullest
// tenth). In blocks of 16 beats; to change over is dear, so that a short quiet part stays as it is.
const THIN_BLOCK=16,THIN_TURN=1.5,THIN_BIAS=0.3,THIN_MIN=140;
function thinBeats(A,times){
  const e=A.env.combS,snd=soundRange(A,-32),B=THIN_BLOCK,bl=[];
  let i0=0;while(i0<times.length&&times[i0]<snd.start-0.3)i0++;
  for(let i=i0;i+B<times.length&&times[i+B]<=snd.end+0.3;i+=B){
    const a=Math.max(1,Math.round((times[i]-A.tc)*A.fps)),b=Math.min(e.length-1,Math.round((times[i+B]-A.tc)*A.fps));let mean=0,n=0;
    for(let j=a;j<b;j++)mean+=e[j];mean/=Math.max(1,b-a);
    for(let j=a;j<b;j++)if(e[j]>1.8*mean&&e[j]>=e[j-1]&&e[j]>e[j+1])n++;
    bl.push({i,bpm:60*B/(times[i+B]-times[i]),n:Math.max(0.2,n/B)})}
  if(bl.length<4)return times;
  const full=bl.map(b=>b.n).sort((x,y)=>x-y)[Math.floor(0.9*(bl.length-1))];
  let a=0,b=0;const from=[];
  bl.forEach((x,k)=>{const ca=Math.abs(Math.log(x.n/full)),cb=x.bpm<THIN_MIN?9:Math.abs(Math.log(2*x.n/full))+THIN_BIAS;
    if(!k){a=ca;b=cb;from.push([0,1]);return}
    const fa=b+THIN_TURN<a?1:0,fb=a+THIN_TURN<b?0:1,na=(fa?b+THIN_TURN:a)+ca,nb=(fb?b:a+THIN_TURN)+cb;from.push([fa,fb]);a=na;b=nb});
  const thin=[];let s=b<a?1:0;for(let k=bl.length-1;k>=0;k--){thin[k]=s;s=from[k][s]}
  if(!thin.includes(1))return times;
  const at=t=>{const f=(t-A.tc)*A.fps;let m=0;for(let j=Math.floor(f-3);j<=Math.ceil(f+3);j++)m=Math.max(m,A.env.low[j]||0);return m};
  const out=times.slice(0,i0);let end=i0;
  for(let k=0;k<bl.length;k++){
    if(!thin[k])continue;
    const i=bl[k].i;out.push(...times.slice(end,i));
    while(thin[k+1])k++;
    end=k===bl.length-1?times.length:bl[k].i+B;
    // every other beat: the side with the more low onsets
    let v=keepSide(A,times.slice(i,end).filter((_,j)=>j%2===0)),d=0;
    for(let j=0;j+1<v.length;j++)d+=at(v[j])-at((v[j]+v[j+1])/2);
    if(d<0)v=halfBeats(v);
    out.push(...v)}
  out.push(...times.slice(end));
  return out;
}
function trackBeats(A,bpm){
  const go=b=>follow(A,b);
  let times=go(bpm);
  if(times.length<8)return null;
  // found again from another tempo to start from (the off-beats count: they are settled below)
  const again=b=>{const v=go(b);let j=0,m=0;
    for(let i=0;i<times.length;i++){const t=times[i],p=(times[Math.min(i+1,times.length-1)]-times[Math.max(0,i-1)])/2;
      while(j+1<v.length&&Math.abs(v[j+1]-t)<=Math.abs(v[j]-t))j++;
      const d=Math.abs(v[j]-t);if(d<0.035||Math.abs(d-p/2)<0.035)m++}
    return m/times.length};
  const sure=Math.min(again(bpm*0.93),again(bpm*1.07));
  times=keepSide(A,times);
  // the beat or the off-beat: the low onsets and the first sound
  const v=[[],[]],at=t=>{const f=(t-A.tc)*A.fps;let m=0;for(let j=Math.floor(f-3);j<=Math.ceil(f+3);j++)m=Math.max(m,A.env.low[j]||0);return m};
  for(let i=1;i<times.length-2;i++){v[0].push(at(times[i]));v[1].push(at((times[i]+times[i+1])/2))}
  const mu=a=>a.reduce((s,x)=>s+x,0)/a.length,a=mu(v[0]),b=mu(v[1]);
  const low=(a-b)/(Math.sqrt((mu(v[0].map(x=>(x-a)**2))+mu(v[1].map(x=>(x-b)**2)))/2)||1),first=firstSound(A);
  let start=0;
  if(first!=null){let i=0;while(i+2<times.length&&times[i+1]<=first)i++;start=Math.cos(2*Math.PI*(first-times[i])/(times[i+1]-times[i]))}
  const s=halfSigns(low,start);
  if(s.half)times=halfBeats(times);
  times=thinBeats(A,times);
  // on to both ends of the file at the tempo there
  const p0=(times[4]-times[0])/4,n1=times.length-1,p1=(times[n1]-times[n1-4])/4;
  while(times[0]-p0>=0)times.unshift(times[0]-p0);
  while(times[times.length-1]+p1<=A.dur)times.push(times[times.length-1]+p1);
  return {times,half:s.half,unsure:s.unsure,sure};
}
// Beats half way between these.
function halfBeats(times){return times.slice(0,-1).map((t,i)=>(t+times[i+1])/2)}

// The beats from the first downbeat on, as the functions below take them: K beats, beat k starts at
// at(k) and is len(k) long (s). k can be a half.
function evenLine(A,bpm,offset){const p=60/bpm;return {K:Math.max(0,Math.floor((A.dur-offset)/p)),at:k=>offset+k*p,len:()=>p}}
function timesLine(times){
  const len=k=>{const i=Math.min(times.length-2,Math.floor(k));return times[i+1]-times[i]};
  return {K:times.length-1,at:k=>{const i=Math.min(times.length-2,Math.floor(k));return times[i]+(k-i)*len(k)},len};
}
function estimateDownbeat(A,line){
  const K=line.K,lo=[],ch=[];
  const chAt=(t0,t1)=>{const v=new Float64Array(12);const f0=Math.max(0,Math.ceil((t0*SR-N2/2)/H2)),f1=Math.min(A.T2,Math.ceil((t1*SR-N2/2)/H2));
    for(let f=f0;f<Math.max(f1,f0+1)&&f<A.T2;f++)for(let b=0;b<12;b++)v[b]+=A.chroma[f*12+b];let n=0;for(let b=0;b<12;b++)n+=v[b]*v[b];n=Math.sqrt(n)||1;for(let b=0;b<12;b++)v[b]/=n;return v};
  let prevC=null;
  for(let k=0;k<K;k++){const t=line.at(k);const fi=Math.round((t-A.tc)*A.fps);lo.push(fi>=0&&fi<A.T?A.env.lowS[fi]:0);
    const c=chAt(t,t+line.len(k));let d=0;if(prevC){let s=0;for(let b=0;b<12;b++)s+=c[b]*prevC[b];d=1-s}ch.push(d);prevC=c}
  const z=a=>{const n=a.length||1,mu=a.reduce((s,v)=>s+v,0)/n,sd=Math.sqrt(a.reduce((s,v)=>s+(v-mu)*(v-mu),0)/n)||1;return a.map(v=>(v-mu)/sd)};
  const zl=z(lo),zc=z(ch),sc=[0,0,0,0];
  for(let k=0;k<K;k++)sc[k%4]+=zl[k]+zc[k];
  return sc.indexOf(Math.max(...sc));
}

/* ---------- beat features, silence, energy, repeats ---------- */
function soundRange(A,rel){
  const v=Array.from(A.rmsDb).filter(x=>x>-100).sort((a,b)=>a-b);
  const p95=v.length?v[Math.floor(v.length*0.95)]:-20, thr=Math.max(p95+rel,-75);
  let s=0,e=A.T-1;
  for(let i=0;i+4<A.T;i++){let ok=true;for(let j=0;j<5;j++)if(A.rmsDb[i+j]<thr){ok=false;break}if(ok){s=i;break}}
  for(let i=A.T-1;i>=4;i--){let ok=true;for(let j=0;j<5;j++)if(A.rmsDb[i-j]<thr){ok=false;break}if(ok){e=i;break}}
  return {thr,start:A.rmsT(s),end:A.rmsT(e)};
}
function beatFeatures(A,line,snd){
  const K=line.K;
  const loud=new Float32Array(K),onset=new Float32Array(K),silent=new Uint8Array(K),ch=new Float32Array(K*12),tb=new Float32Array(K*12);
  for(let k=0;k<K;k++){
    const p=line.len(k),t0=line.at(k),t1=t0+p;
    const f0=Math.max(0,Math.ceil((t0*SR-N1/2)/H1)),f1=Math.min(A.T,Math.ceil((t1*SR-N1/2)/H1));
    let pw=0,mx=-200,on=0,n=0;
    for(let f=f0;f<f1;f++){pw+=Math.pow(10,A.rmsDb[f]/10);if(A.rmsDb[f]>mx)mx=A.rmsDb[f];on+=A.env.full[f];n++}
    loud[k]=n?10*Math.log10(pw/n+1e-12):-120; onset[k]=n?on/n:0;
    silent[k]=(mx<snd.thr||t0<snd.start-p*0.5||t0>snd.end)?1:0;
    const g0=Math.max(0,Math.ceil((t0*SR-N2/2)/H2)),g1=Math.min(A.T2,Math.ceil((t1*SR-N2/2)/H2));
    const ga=g0<g1?g0:Math.min(A.T2-1,Math.max(0,Math.round((t0*SR-N2/2)/H2))),gb=g0<g1?g1:ga+1;
    for(let g=ga;g<gb;g++)for(let b=0;b<12;b++){ch[k*12+b]+=A.chroma[g*12+b];tb[k*12+b]+=A.timbre[g*12+b]/(gb-ga)}
  }
  // energy
  const idx=[];for(let k=0;k<K;k++)if(!silent[k])idx.push(k);
  const q=(arr,f)=>{const v=idx.map(k=>arr[k]).sort((a,b)=>a-b);return v.length?v[Math.min(v.length-1,Math.floor(v.length*f))]:0};
  const l10=q(loud,0.1),l95=q(loud,0.95),o95=q(onset,0.95)||1;
  const raw=new Float32Array(K);
  for(let k=0;k<K;k++)raw[k]=silent[k]?0:0.7*clamp((loud[k]-l10)/Math.max(1,l95-l10),0,1)+0.3*clamp(onset[k]/o95,0,1);
  const energy=new Float32Array(K);
  for(let k=0;k<K;k++){let s=0,n=0;for(let j=k-4;j<=k+3;j++)if(j>=0&&j<K){s+=raw[j];n++}energy[k]=s/n}
  // centered, normalized chroma/timbre for similarity
  const nrm=(arr,k)=>{let s=0;for(let b=0;b<12;b++)s+=arr[k*12+b]**2;s=Math.sqrt(s)||1;for(let b=0;b<12;b++)arr[k*12+b]/=s};
  for(let k=0;k<K;k++)nrm(ch,k);
  const mc=new Float64Array(12),mt=new Float64Array(12),st=new Float64Array(12);
  for(const k of idx)for(let b=0;b<12;b++){mc[b]+=ch[k*12+b]/idx.length;mt[b]+=tb[k*12+b]/idx.length}
  for(const k of idx)for(let b=0;b<12;b++)st[b]+=(tb[k*12+b]-mt[b])**2/idx.length;
  for(let k=0;k<K;k++)for(let b=0;b<12;b++){ch[k*12+b]-=mc[b];tb[k*12+b]=(tb[k*12+b]-mt[b])/(Math.sqrt(st[b])||1)}
  for(let k=0;k<K;k++){nrm(ch,k);nrm(tb,k)}
  return {K,loud,energy,silent,ch,tb};
}
function computeLag(F,thr,minLag){
  const nb=Math.floor(F.K/4),bs=(a,b)=>{let s=0;for(let i=0;i<4;i++){const x=(4*a+i)*12,y=(4*b+i)*12;let c=0,t=0;
      for(let j=0;j<12;j++){c+=F.ch[x+j]*F.ch[y+j];t+=F.tb[x+j]*F.tb[y+j]}s+=0.65*c+0.35*t}return s/4};
  const bE=new Float32Array(nb),bSil=new Uint8Array(nb);
  for(let a=0;a<nb;a++){let e=0,s=0;for(let i=0;i<4;i++){e+=F.energy[4*a+i];s+=F.silent[4*a+i]}bE[a]=e/4;bSil[a]=s>=2?1:0}
  const S=new Float32Array(nb*nb);for(let a=0;a<nb;a++)for(let b=0;b<a;b++)S[a*nb+b]=bs(a,b);
  const win=(a,L,j0,j1)=>{let s=0,n=0;for(let j=j0;j<=j1;j++){const x=a+j,y=x-L;if(x>=0&&x<nb&&y>=0&&!bSil[x]&&!bSil[y]){s+=S[x*nb+y];n++}}return n>=3?s/n:-1};
  // centered, forward and backward windows so section boundaries are matched too
  const sm=(a,L)=>Math.max(win(a,L,-2,2),win(a,L,0,4),win(a,L,-4,0))-0.6*Math.abs(bE[a]-bE[a-L]);
  const lag=new Int32Array(nb);
  for(let a=0;a<nb;a++){if(bSil[a])continue;const pl=a>0?lag[a-1]:0;
    if(pl>0&&a-pl>=0&&sm(a,pl)>=thr-0.06){lag[a]=pl;continue}
    let best=-1,bl=0;for(let L=minLag;L<=a;L++){const v=sm(a,L);if(v>best){best=v;bl=L}}
    if(best>=thr)lag[a]=bl}
  for(let a=0;a<nb;){if(!lag[a]){a++;continue}let e=a;while(e+1<nb&&lag[e+1]===lag[a])e++;if(e-a+1<2)for(let i=a;i<=e;i++)lag[i]=0;a=e+1}
  return {lag,nb,bE};
}

/* ---------- the places like a part marked by hand ---------- */
// Where else in the song the bars from..to (to not included) come: [{ from, to, score, key }] in
// bars, in the order of the song; none overlap each other or the part itself. As computeLag it
// compares the harmony and the tone beat by beat, but over the whole part: unrelated places score
// around 0, the same music mostly 0.6 and more. key: how many semitones higher the place is (a last
// chorus often is); a turned harmony fits by chance more often, so it has to fit better.
// A place may run past the end of the song by a quarter of its length (a chorus that fades out).
// Each half of a long part is also looked for by itself: a last chorus can be cut short, or go up
// in the middle.
const LIKE_BARS=4,LIKE_HALF=8,LIKE_MIN=0.45,LIKE_KEY=0.15,LIKE_NOT=0.25;
function likeParts(F,from,to){
  const nb=Math.floor(F.K/4);
  if(to-from<LIKE_BARS||from<0||to>nb)return [];
  const quiet=Array.from({length:nb},(_,a)=>{let s=0;for(let i=0;i<4;i++)s+=F.silent[4*a+i];return s>=2});
  const apart=(p,q)=>p.to<=q.from||p.from>=q.to,part={from,to};
  // the best places first; what overlaps a better one goes
  const pick=(list)=>{const out=[];for(const p of list)if(out.every(q=>apart(p,q)))out.push(p);return out};
  const find=(a0,a1)=>{
    const n=a1-a0,all=[];
    for(let s=0;s+n<=nb+Math.floor(n/4);s++){
      const p={from:s,to:Math.min(nb,s+n),score:-1,key:0};
      if(!apart(p,part))continue;
      let m=0,tone=0;const harm=new Float64Array(12);
      for(let i=0;i<n&&s+i<nb;i++){
        if(quiet[a0+i]||quiet[s+i])continue;
        m++;
        for(let k=0;k<4;k++){const x=(4*(a0+i)+k)*12,y=(4*(s+i)+k)*12;
          for(let j=0;j<12;j++){tone+=F.tb[x+j]*F.tb[y+j];for(let r=0;r<12;r++)harm[r]+=F.ch[x+j]*F.ch[y+(j+r)%12]}}
      }
      if(m<n*0.6)continue;
      for(let r=0;r<12;r++){const v=(0.65*harm[r]+0.35*tone)/(4*m);if(v-(r?LIKE_KEY:0)>p.score-(p.key?LIKE_KEY:0)){p.score=v;p.key=r}}
      if(p.score>=LIKE_MIN+(p.key?LIKE_KEY/2:0))all.push(p);
    }
    return pick(all.sort((p,q)=>q.score-p.score));
  };
  let out=find(from,to);
  if(to-from>=2*LIKE_HALF){
    const mid=from+Math.floor((to-from)/2),one=find(from,mid),two=find(mid,to),both=[];
    for(const p of one){const q=two.find(x=>x.from===p.to);if(q)both.push({from:p.from,to:q.to,score:(p.score+q.score)/2,key:p.key||q.key})}
    // only one half is there and the other is something else (LIKE_NOT): that half, not the whole
    const there=(list,at)=>(list.find(x=>x.from===at)||{score:0}).score;
    out=out.filter(p=>{const a=there(one,p.from),b=there(two,p.from+mid-from);return (a>0)===(b>0)||2*p.score-Math.max(a,b)>=LIKE_NOT});
    out=pick(out.concat(both.sort((p,q)=>q.score-p.score),one.concat(two).sort((p,q)=>q.score-p.score)));
  }
  return out.sort((p,q)=>p.from-q.from);
}

/* ---------- where the parts of the song change ---------- */
// For every bar line, how clearly the song changes there, 0 (not at all) .. 1 (as clear as a
// change every 16 bars or so): the tone, the harmony and the loudness of the 4 and 8 bars after
// it against those before it. Shorter spans saw every turn of a chord loop as a change.
// Only the peaks count (the clearest bar line within 2 bars): the bar lines next to a real
// change look like changes too, and together they pulled the phrases a bar off.
function barEdges(F){
  const nb=Math.floor(F.K/4),raw=new Float32Array(nb+1),edges=new Float32Array(nb+1);
  const mean=(arr,a,b)=>{const v=new Float64Array(12);let n=0;
    for(let k=Math.max(0,4*a);k<Math.min(4*nb,4*b);k++){n++;for(let j=0;j<12;j++)v[j]+=arr[k*12+j]}
    for(let j=0;j<12;j++)v[j]/=n||1;return v};
  const dist=(x,y)=>{let s=0;for(let j=0;j<12;j++)s+=(x[j]-y[j])**2;return Math.sqrt(s)};
  const db=(a,b)=>{let p=0,n=0;for(let k=Math.max(0,4*a);k<Math.min(4*nb,4*b);k++){p+=Math.pow(10,F.loud[k]/10);n++}return 10*Math.log10(p/(n||1)+1e-12)};
  for(let b=1;b<nb;b++)for(const w of [4,8])
    raw[b]+=0.3*dist(mean(F.tb,b-w,b),mean(F.tb,b,b+w))+0.2*dist(mean(F.ch,b-w,b),mean(F.ch,b,b+w))+0.025*Math.min(8,Math.abs(db(b-w,b)-db(b,b+w)));
  const near=(b,w)=>Array.from(raw.subarray(Math.max(1,b-w),Math.min(nb,b+w+1)));
  for(let b=1;b<nb;b++)if(raw[b]>=Math.max(...near(b,2))&&!(b>1&&raw[b]===raw[b-1]))edges[b]=raw[b]-Math.min(...near(b,4));
  const top=Array.from(edges).sort((a,b)=>b-a)[Math.floor(nb/16)]||0;
  for(let b=0;b<=nb;b++)edges[b]=top>1e-6?Math.min(1,edges[b]/top):0;
  return edges;
}

/* ---------- low and high sounds, per half beat ---------- */
// How strongly a sound starts at every half beat (2 per beat, from the first downbeat on),
// 0 .. 1 (1 = the song's strong ones, its 95th percentile): low (up to 150 Hz: kick, bass) and
// hi (2-8 kHz: snare, hi-hat). The onsets are the ones the tempo is found with. A sound counts
// when it starts within 50 ms of the half beat (less at high tempo); silent beats have none.
function soundAccents(A,line,F){
  const n=F.K*2;
  const at=env=>{const v=new Float32Array(n);
    for(let i=0;i<n;i++){if(F.silent[i>>1])continue;
      const f=(line.at(i/2)-A.tc)*A.fps,r=Math.min(0.05,line.len(i/2)/8)*A.fps;
      for(let j=Math.max(0,Math.ceil(f-r));j<=Math.min(A.T-1,Math.floor(f+r));j++)if(env[j]>v[i])v[i]=env[j]}
    const s=Array.from(v).filter((_,i)=>!F.silent[i>>1]).sort((a,b)=>a-b),top=s[Math.floor(s.length*0.95)]||0;
    for(let i=0;i<n;i++)v[i]=top>1e-6?Math.min(1,v[i]/top):0;
    return v};
  return {low:at(A.env.low),hi:at(A.env.hi)};
}

/* ---------- where the sound drops out ---------- */
// 1 for every half beat (as soundAccents) in which the music all but stops and then comes back:
// STOP_DB below the two beats before it, until it is back to within STOP_BACK of them, for 1 to
// 4 beats (a half beat is just a short note). Not unless it is STOP_BAR quieter than the same
// place in the bar before: a gap in every bar is the groove.
const STOP_DB=8,STOP_BACK=5,STOP_BAR=6,STOP_MIN=2,STOP_MAX=8;
function soundStops(A,line,F){
  const n=F.K*2,stop=new Uint8Array(n),pw=new Float64Array(n);
  for(let i=0;i<n;i++){
    const p=line.len(i/2),t=line.at(i/2),edge=Math.min(0.03,p/10),f0=Math.max(0,Math.ceil(((t+edge)*SR-N1/2)/H1)),f1=Math.min(A.T,Math.ceil(((t+p/2-edge)*SR-N1/2)/H1));
    let s=0,m=0;for(let f=f0;f<f1;f++){s+=Math.pow(10,A.rmsDb[f]/10);m++}
    pw[i]=m?s/m:0;
  }
  const db=v=>10*Math.log10(v+1e-12);
  for(let i=4;i<n;i++){
    const ref=db((pw[i-1]+pw[i-2]+pw[i-3]+pw[i-4])/4);
    if(F.silent[(i-1)>>1]||ref-db(pw[i])<STOP_DB||(i>=8&&db(pw[i-8])-db(pw[i])<STOP_BAR))continue;
    let e=i+1;while(e<n&&ref-db(pw[e])>=STOP_BACK)e++;
    if(e<n&&e-i>=STOP_MIN&&e-i<=STOP_MAX)stop.fill(1,i,e);
    i=e;                                // the next half beat is the one it comes back on
  }
  return stop;
}

/* ================= Wrapper for SynthRiders Dance Workshop ================= */
// Decodes and analyses a file. Returns { buffer, A, candidates, snd }.
async function analyzeFile(arrayBuf, progress = () => {}) {
  const buffer = await decodeToMono(arrayBuf.slice(0));
  progress(0.03);
  const x = await resampleMono(buffer);
  const A = await analyze(x, progress);
  progress(0.92);
  let candidates = detectTempo(A);
  const snd = soundRange(A, -32);
  if (candidates.length > 1 && tempoMisfit(A, candidates[0].bpm)) candidates = pickFollowed(A, candidates, snd);
  progress(1);
  return { buffer, A, candidates, snd };
}
// Beat grid for a tempo: the first downbeat (s), per-beat features, repeats and, per bar line,
// how clearly the song changes there (edges), the low / high sounds per half beat (accents)
// and where the sound drops out (stops).
// With beats (the times of trackBeats) they are the beats, and the grid has their times from the
// first downbeat on; bpm is then only the map file's.
function beatGrid(A, snd, bpm, phaseFrames, nudgeMs = 0, db = null, beats = null) {
  const p = 60 / bpm;
  const phase0 = phaseToSec(A, phaseFrames, bpm);
  const downbeat = db == null ? estimateDownbeat(A, beats ? timesLine(beats) : evenLine(A, bpm, phase0)) : db;
  let offset, times = null, line, endBeat;
  if (beats) {
    times = beats.slice(downbeat).map((t) => t + nudgeMs / 1000);
    while (times[0] < 0) times.splice(0, 4);
    offset = times[0]; line = timesLine(times);
    endBeat = 0; while (endBeat + 1 < line.K && times[endBeat + 1] <= snd.end) endBeat++;
  } else {
    offset = phase0 + downbeat * p + nudgeMs / 1000;
    while (offset < 0) offset += 4 * p;
    line = evenLine(A, bpm, offset);
    endBeat = Math.min(line.K - 1, Math.floor((snd.end - offset) / p));
  }
  const F = beatFeatures(A, line, snd);
  const LG = computeLag(F, 0.7, 8);
  return { bpm, offset, times, downbeat, F, LG, endBeat, edges: barEdges(F), accents: soundAccents(A, line, F), stops: soundStops(A, line, F) };
}
// beat phase for a tempo typed by hand: { phase (in analysis frames), half, unsure }
function phaseFor(A, bpm) { return settleHalf(A, bpm, combBest(A.env.combS, A.fps, bpm, 0.1).phase); }
root.SongAnalysis = { analyzeFile, beatGrid, soundRange, detectTempo, roughTempos, refineBpm, phaseToSec, phaseFor, halfOff, tempoMisfit, trackBeats, pickFollowed, halfBeats, likeParts, SR };
})(typeof self !== 'undefined' ? self : this);
