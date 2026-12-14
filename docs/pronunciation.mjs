// Acoustic imitation practice: spectral shape, relative pitch and timing.
// The result measures similarity to one reference, not phoneme correctness.
const rate = 8000, size = 256, hop = 160;
const clip = (x,min,max) => Math.max(min,Math.min(max,x));
const median = a => [...a].sort((x,y)=>x-y)[Math.floor(a.length/2)];
const invalid = () => {throw Error("목소리를 충분히 구분할 수 없어요. 조용한 곳에서 문장 전체를 다시 녹음하세요.")};
const centers = Array.from({length:19},(_,i)=>700*(Math.exp(Math.log(1+3800/700)*i/18)-1));
const bands = Array.from({length:17},(_,i)=>Array.from({length:129},(_,k)=>{
 const hz=k*rate/size;
 return Math.max(0,Math.min((hz-centers[i])/(centers[i+1]-centers[i]),(centers[i+2]-hz)/(centers[i+2]-centers[i+1])));
}));
const windowing=Array.from({length:size},(_,j)=>0.54-0.46*Math.cos(2*Math.PI*j/(size-1)));
function spectrum(frame){
 const re=Float64Array.from(frame,(v,i)=>v*windowing[i]), im=new Float64Array(size);
 for(let i=1,j=0;i<size;i++){let bit=size>>1;for(;j&bit;bit>>=1)j^=bit;j^=bit;if(i<j)[re[i],re[j]]=[re[j],re[i]]}
 for(let n=2;n<=size;n*=2){for(let k=0;k<n/2;k++){const theta=-2*Math.PI*k/n,c=Math.cos(theta),s=Math.sin(theta);
 for(let i=k;i<size;i+=n){const j=i+n/2,r=re[j]*c-im[j]*s,t=re[j]*s+im[j]*c;re[j]=re[i]-r;im[j]=im[i]-t;re[i]+=r;im[i]+=t}}}
 const power=re.slice(0,129).map((v,i)=>v*v+im[i]*im[i]);
 const logs=bands.map(weights=>Math.log(1e-10+weights.reduce((n,w,k)=>n+w*power[k],0)));
 return Array.from({length:10},(_,i)=>logs.reduce((n,v,k)=>n+v*Math.cos(Math.PI*(i+1)*(k+.5)/17),0)/17);
}
function pitch(frame){
 let best=0,lag=0;
 for(let p=18;p<=105;p++){let cross=0,left=0,right=0;for(let i=p;i<size;i++){const a=frame[i],b=frame[i-p];cross+=a*b;left+=a*a;right+=b*b}
 const corr=cross/Math.sqrt(left*right+1e-18);
 if(corr>best+.018){best=corr;lag=p}}
 return best>.72?12*Math.log2(rate/lag):null;
}
function features(samples){
 if(samples.length>rate*40)throw Error("녹음은 40초 이내로 제출하세요.");
 const frames=[];let peak=0;
 for(let i=0;i+size<=samples.length;i+=hop){const raw=samples.subarray(i,i+size),mean=raw.reduce((a,b)=>a+b,0)/size;
 const f=raw.map(x=>x-mean),rms=Math.sqrt(f.reduce((a,v)=>a+v*v,0)/size);peak=Math.max(peak,rms);frames.push({f,rms})}
 if(peak<.002)invalid();
 const threshold=Math.max(.001,peak*.045),start=frames.findIndex(f=>f.rms>threshold);
 let end=frames.length-1;while(end>start&&frames[end].rms<threshold)end--;
 const seq=frames.slice(start,end+1).map(({f,rms})=>({s:spectrum(f),p:rms>threshold?pitch(f):null,e:Math.log(Math.max(rms,threshold)/peak)}));
 const voiced=seq.filter(f=>f.p!==null).map(f=>f.p);
 if(seq.length<15||voiced.length<8)invalid();
 const mid=median(voiced);for(const f of seq)if(f.p!==null)f.p-=mid;
 return seq;
}
function align(a,b){
 const n=a.length,m=b.length,dir=new Uint8Array(n*m);let prev=new Float64Array(m+1).fill(Infinity);prev[0]=0;
 for(let i=1;i<=n;i++){const cur=new Float64Array(m+1).fill(Infinity);
 for(let j=Math.max(1,Math.floor(m*(i/n-.17)));j<=Math.min(m,Math.ceil(m*(i/n+.17)));j++){
 const x=a[i-1],y=b[j-1],d=Math.sqrt(x.s.reduce((t,v,k)=>t+(v-y.s[k])**2,0)/10);
 const choices=[prev[j-1],prev[j]+.08,cur[j-1]+.08],k=choices.indexOf(Math.min(...choices));
 cur[j]=choices[k]+d+.12*Math.abs(x.e-y.e);dir[(i-1)*m+j-1]=k;
 }prev=cur}
 let i=n-1,j=m-1;const pairs=[];while(i>=0&&j>=0){pairs.push([i,j]);const k=dir[i*m+j];if(k!==2)i--;if(k!==1)j--}return pairs;
}
export function compare(reference,recording){
 const a=features(reference),b=features(recording);const ratio=b.length/a.length;
 if(ratio<.32||ratio>3)throw Error("기준 문장과 녹음 길이가 크게 달라요. 문장을 처음부터 끝까지 다시 말해 보세요.");
 const pairs=align(a,b);let spectral=0,delta=0,timing=0,count=0;
 for(const [i,j] of pairs){const x=a[i],y=b[j];spectral+=Math.sqrt(x.s.reduce((n,v,k)=>n+(v-y.s[k])**2,0)/10);
 if(x.p!==null&&y.p!==null){delta+=Math.min(12,Math.abs(x.p-y.p));count++}timing+=Math.abs(i/a.length-j/b.length)}
 if(count<6)invalid();
 const pct=x=>Math.round(100*clip(x,0,1)),sound=pct(Math.exp(-spectral/pairs.length)),tone=pct(Math.exp(-delta/count/7)),rhythm=pct(Math.exp(-Math.abs(Math.log(ratio))-3*timing/pairs.length));
 const tip=sound<=tone&&sound<=rhythm?"기준 음성을 짧게 끊어 듣고 모음의 길이와 끝 자음을 따라 말해 보세요.":tone<=rhythm?"문장에서 목소리가 올라갔다 내려오는 부분을 먼저 흥얼거린 뒤 단어를 붙여 보세요.":ratio>1?"길게 늘어진 부분과 중간 쉼을 줄여 다시 말해 보세요.":"단어를 서두르지 말고 기준 음성의 쉼과 박자를 따라가 보세요.";
 const feedback="발음 유사도(소리 패턴) "+sound+" · 억양 "+tone+" · 리듬 "+rhythm+"\n기준 "+(a.length*.02).toFixed(1)+"초 / 내 발화 "+(b.length*.02).toFixed(1)+"초\n"+tip+"\nAI 기준 음성과 비교한 연습 지표입니다. 단어별 정오나 공식 TOEFL 점수를 나타내지 않습니다.";
 return {
  score:Math.round(.45*sound+.30*tone+.25*rhythm),
  feedback,
  metrics:{values:{"발음 유사도":sound,"억양":tone,"리듬":rhythm},detail:feedback.slice(feedback.indexOf("\n")+1)}
 };
}
export async function assess(url,blob){
 const r=await fetch(url);if(!r.ok)throw Error("기준 음성을 불러올 수 없습니다.");
 const ctx=new AudioContext();
 async function mono(bytes){const buffer=await ctx.decodeAudioData(bytes);
 if(buffer.duration>40)throw Error("40초 이내로 다시 녹음하세요.");
 const offline=new OfflineAudioContext(1,Math.max(1,Math.ceil(buffer.duration*rate)),rate),src=offline.createBufferSource();src.buffer=buffer;src.connect(offline.destination);src.start();return (await offline.startRendering()).getChannelData(0)}
 try{const data=await Promise.all([r.arrayBuffer(),blob.arrayBuffer()]);const [a,b]=await Promise.all(data.map(mono));return compare(a,b)}finally{await ctx.close()}
}