import {KokoroTTS} from "https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/dist/kokoro.web.js";
let enginePromise;
function loadVoice(){
 return enginePromise ||= KokoroTTS.from_pretrained("onnx-community/Kokoro-82M-v1.0-ONNX",{dtype:"q8",device:"wasm"}).catch(error=>{enginePromise=null;throw error});
}
self.onmessage=async({data})=>{
 try{
 if(data?.warm){await loadVoice().catch(()=>{});return;}
 const engine=await loadVoice();
 const turns=String(data).split(/(?=(?:Maya|Ben):)|\n/).filter(t=>t.trim());
 const clips=[];
 for(const turn of turns){const voice=turn.startsWith("Ben:")?"am_michael":"af_heart";const audio=await engine.generate(turn.replace(/^(Maya|Ben):\s*/,""),{voice});clips.push(audio.audio,new Float32Array(5400));}
 const size=clips.reduce((n,a)=>n+a.length,0),buffer=new ArrayBuffer(44+size*2),v=new DataView(buffer);
 function tag(i,s){for(const c of s)v.setUint8(i++,c.charCodeAt(0))}
 tag(0,"RIFF");v.setUint32(4,36+size*2,true);tag(8,"WAVE");tag(12,"fmt ");v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,24000,true);v.setUint32(28,48000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);tag(36,"data");v.setUint32(40,size*2,true);
 let pos=44;for(const clip of clips)for(const sample of clip){v.setInt16(pos,Math.max(-1,Math.min(1,sample))*32767,true);pos+=2}
 self.postMessage({audio:new Blob([buffer],{type:"audio/wav"})});
 }catch{self.postMessage({error:"음성 모델 다운로드 또는 생성 실패 · 기기 음성을 이용하세요."})}
};