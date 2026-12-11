import {assess} from "./pronunciation.mjs";
import {config} from "./config.mjs";
import {tasks,diagnostic} from "./tasks.mjs";
const $=id=>document.getElementById(id);
const local="studio-v2-demo";
let session=null,records=[],recorder=null,stream=null,blob=null,playUrl="",active=0,isTest=false,busy=false;
function readLocal(){try{return JSON.parse(localStorage.getItem(local)||"[]")}catch{return []}}
function button(parent,label,fn){const b=document.createElement("button");b.textContent=label;b.onclick=async()=>{if(busy)return;busy=true;try{await fn()}catch(e){$("result").textContent=e.message}finally{busy=false}};parent.append(b);return b}
let referenceObjectUrl="";
let listeningPlayer=null, neuralWorker=null;
function clear(){
 if(referenceObjectUrl)URL.revokeObjectURL(referenceObjectUrl);referenceObjectUrl="";
 listeningPlayer?.pause();listeningPlayer=null;
 neuralWorker?.terminate();neuralWorker=null;
 $("choices").className="";$("settings").hidden=true;
 if(recorder?.state==="recording")recorder.stop();stream?.getTracks().forEach(t=>t.stop());recorder=null;stream=null;blob=null;
 if(playUrl)URL.revokeObjectURL(playUrl);playUrl="";window.speechSynthesis?.cancel();
 for(const id of ["media","choices","actions","result","material"])$(id).replaceChildren();
}
function shuffle(array){const a=[...array];for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a}
const norm=s=>s.toLowerCase().trim().replace(/[.?!]+$/,"").replace(/\s+/g," ");
async function api(path,body,method="POST"){
 if(!config.url||!config.publishableKey)throw Error("현재 체험 모드입니다. 운영자가 Supabase 프로젝트를 연결하면 계정을 사용할 수 있습니다.");
 const multipart=body instanceof FormData;
 const r=await fetch(config.url+path,{method,headers:{apikey:config.publishableKey,...(session?{Authorization:"Bearer "+session.access_token}:{}),...(!multipart?{"Content-Type":"application/json"}:{})},...(body?{body:multipart?body:JSON.stringify(body)}:{})});
 const data=await r.json().catch(()=>null);if(!r.ok)throw Error(data?.error_description||data?.msg||data?.error||"연결 실패");return data;
}
const tutor=body=>api("/functions/v1/tutor",body instanceof FormData?body:{...body,model:$("model").value});
function modelSlot(){return "studio-model-"+(session?.user?.id||"guest")}
function overview(){
 $("count").textContent=records.length;$("summary").replaceChildren();
 for(const section of ["Reading","Listening","Writing","Speaking"]){
 const rows=records.filter(r=>tasks[r.task]?.[0]===section);
 const p=document.createElement("p"),value=document.createElement("b");
 value.textContent=rows.length?Math.round(rows.reduce((n,r)=>n+r.score,0)/rows.length)+"%":"—";
 p.append(section,value);$("summary").append(p);
 }
}
function page(section){
 const path=location.hash.slice(1)||"home";
 if(section){library(section);return}
 clear();overview();const route=["home","library","profile"].includes(path)?path:"home";
 document.querySelectorAll("nav a").forEach(a=>{if(a.hash==="#"+route)a.setAttribute("aria-current","page");else a.removeAttribute("aria-current")});
 $("where").textContent={home:"학습 홈",library:"영역별 학습",profile:"마이페이지"}[route];
 if(route==="library"){library();return}
 if(route==="profile"){
 $("stage").textContent="My Studyroom";$("title").textContent="마이페이지";$("material").textContent=session?session.user.email:"이 기기에 저장한 체험 학습 기록";
 $("settings").hidden=false;$("guest").hidden=!!session;$("logout").hidden=!session;
 $("model").value=localStorage.getItem(modelSlot())||"gpt-4.1-mini";
 if(!records.length)$("choices").textContent="아직 푼 문제가 없어요.";
 for(const r of records.slice(-8).reverse()){const d=document.createElement("div");d.className="history";d.textContent=(tasks[r.task]?.[1]||"연습")+" · "+r.score+"%";$("choices").append(d)}
 return;
 }
 home();
}
function library(section){
 clear();overview();$("stage").textContent="Practice library";$("title").textContent=section||"영역별 학습";$("material").textContent=section?"연습할 문제 유형을 선택하세요.":"공부할 영역을 선택하세요.";$("choices").className="library";
 if(section){tasks.forEach((t,i)=>{if(t[0]===section)button($("choices"),t[1],()=>practice(i,false))});button($("actions"),"영역 목록",()=>library());return}
 for(const name of ["Reading","Listening","Writing","Speaking"]){const b=button($("choices"),name,()=>library(name));const sub=document.createElement("small");sub.textContent=tasks.filter(t=>t[0]===name).length+"개 유형";b.append(sub)}
}
window.addEventListener("hashchange",()=>page());
document.querySelectorAll('a[href^="#"]').forEach(a=>a.addEventListener("click",()=>{if(location.hash===a.hash)page()}));
$("model").onchange=()=>localStorage.setItem(modelSlot(),$("model").value);

function home(section){
 clear();overview();if(section){library(section);return}isTest=false;const done=new Set(records.filter(r=>r.diagnostic).map(r=>r.task));const pending=diagnostic.find(i=>!done.has(i));
 if(pending!==undefined){$("stage").textContent="첫 방문 진단 · "+done.size+" / 4";$("title").textContent="네 영역을 한 문제씩 풀어보세요";$("material").textContent="짧은 진단으로 먼저 연습할 영역을 추천합니다.";button($("actions"),"진단 이어가기",()=>practice(pending,true));return}
 $("stage").textContent="학습실";$("title").textContent=section||"오늘 공부할 영역";
 const averages=[...new Set(tasks.map(t=>t[0]))].map(s=>{const a=records.filter(r=>tasks[r.task]?.[0]===s);return [s,Math.round(a.reduce((n,r)=>n+r.score,0)/a.length)]}).sort((a,b)=>a[1]-b[1]);
 $("material").textContent="우선 연습 추천 · "+averages[0][0]+"\n"+averages.map(([s,n])=>s+" "+n+"%").join("  ·  ");
 if(section){tasks.forEach((t,i)=>{if(t[0]===section)button($("choices"),t[1],()=>practice(i,false))});button($("actions"),"전체 영역",()=>home())}
 else for(const s of ["Writing","Speaking","Listening","Reading"])button($("choices"),s,()=>home(s));
}
async function practice(i,test){
 clear();isTest=test;active=i;
 const [section,name,kind,base,answer,...distractors]=tasks[i];
 $("stage").textContent=test?"실력 진단 · "+(diagnostic.indexOf(i)+1)+" / 4":section;
 $("title").textContent=name;let q={prompt:base,answer,options:[answer,...distractors]};
 if(!test&&session){$("material").textContent="최근 풀이에 맞춰 문제를 생성하고 있어요.";
 try{q=await tutor({action:"generate",task:name,sample:base,history:records.slice(-8).map(r=>({task:tasks[r.task]?.[1],score:r.score,feedback:r.feedback?.slice(0,350)}))});
 if(typeof q.prompt!=="string"||typeof q.answer!=="string"||(["mc","listen"].includes(kind)&&(!Array.isArray(q.options)||!q.options.includes(q.answer))))throw Error("문항 형식을 확인할 수 없습니다.");
 }catch(e){$("result").textContent=e.message;button($("actions"),"다시 시도",()=>practice(i,false));button($("actions"),"학습실",()=>home());return}}
 const spoken=["listen","repeat","speak"].includes(kind);
 $("material").textContent=spoken?(kind==="repeat"?"기준 음성을 듣고 그대로 따라 말하세요. 녹음 종료를 누르면 발음·억양·리듬을 자동 비교합니다.":kind==="speak"?"인터뷰 질문을 듣고 영어로 답하세요.":"듣고 알맞은 답을 고르세요."):q.prompt;
 if(spoken)audioControl(i,q.prompt,test||!session);
 let getAnswer;let textInput;
 if(["listen","mc"].includes(kind)){let selected="";for(const value of shuffle(q.options)){const b=button($("choices"),value,()=>{selected=value;for(const x of $("choices").children)x.setAttribute("aria-pressed",String(x===b))});}getAnswer=()=>selected}
 else if(kind==="order"){let order=[];const line=document.createElement("p");$("choices").append(line);for(const token of shuffle(q.answer.split(/\s+/))){const b=button($("choices"),token,()=>{order.push(token);b.disabled=true;line.textContent=order.join(" ")})}button($("choices"),"다시 배열",()=>{order=[];line.textContent="";$("choices").querySelectorAll("button").forEach(b=>b.disabled=false)});getAnswer=()=>order.join(" ")}
 else if(kind==="repeat"){getAnswer=()=>"";}
 else{textInput=document.createElement("textarea");textInput.rows=kind==="write"?8:3;textInput.placeholder=kind==="words"?"빠진 철자를 순서대로 / 로 구분":"영어 답안 또는 녹음 전사";textInput.setAttribute("aria-label","영어 답안");$("choices").append(textInput);getAnswer=()=>textInput.value.trim()}
 if(["speak","repeat"].includes(kind)){
 const mic=button($("media"),"● 녹음 시작",async()=>{
 if(recorder?.state==="recording"){recorder.stop();mic.textContent="● 다시 녹음";return}
 if(kind==="repeat"&&!listeningPlayer?.src)throw Error("먼저 기준 음성을 생성하고 들어보세요.");listeningPlayer?.pause();window.speechSynthesis?.cancel();player.pause();blob=null;
 stream=await navigator.mediaDevices.getUserMedia({audio:true});const current=new MediaRecorder(stream),chunks=[];recorder=current;const tracks=stream.getTracks();current.ondataavailable=e=>chunks.push(e.data);
 current.onstop=async()=>{tracks.forEach(t=>t.stop());if(recorder!==current)return;blob=new Blob(chunks,{type:current.mimeType});if(playUrl)URL.revokeObjectURL(playUrl);playUrl=URL.createObjectURL(blob);player.src=playUrl;player.hidden=false;
 if(kind==="repeat"){
 const recording=blob,source=listeningPlayer.src;mic.disabled=true;$("result").textContent="기준 음성과 발음·억양·리듬을 비교하고 있어요…";
 try{const evaluation=await assess(source,recording);if(recorder!==current)return;await finish(evaluation.score,evaluation.feedback);mic.hidden=true}
 catch(e){if(recorder===current)$("result").textContent=e.message}
 finally{mic.disabled=false}
 }
 };current.start();mic.textContent="■ 녹음 종료"});
 const player=document.createElement("audio");player.controls=true;player.hidden=true;$("media").append(player);
 }
 if(!test)button($("actions"),"학습실",()=>home(section));
 if(kind!=="repeat")button($("actions"),"답안 제출",async()=>{
 if(recorder?.state==="recording")throw Error("먼저 녹음을 종료하세요.");
 let response=getAnswer();if(blob&&session){const form=new FormData();form.set("audio",blob,blob.type.includes("mp4")?"answer.mp4":"answer.webm");response=(await tutor(form)).text;textInput.value=response}
 if(!response&&!blob)throw Error("답안을 입력하거나 녹음하세요.");
 let score,feedback;
 if(["write","speak","repeat"].includes(kind)&&session){const r=await tutor({action:"grade",task:name,prompt:q.prompt,criteria:q.answer,response});if(!Number.isFinite(r.score)||typeof r.feedback!=="string")throw Error("첨삭 결과를 다시 요청하세요.");score=Math.max(0,Math.min(100,Math.round(r.score)));feedback=r.feedback}
 else if(["write","speak","repeat"].includes(kind)){const target=kind==="repeat"?q.prompt:q.answer;$("material").textContent+="\n\n자기 평가 기준\n"+target;$("actions").replaceChildren();for(const [label,n] of [["연습 필요",25],["부분 달성",60],["달성",100]])button($("actions"),label,()=>finish(n,"자기 평가 · "+target));return}
 else{const actual=kind==="words"?response.split("/").map(norm):[norm(response)],expected=kind==="words"?q.answer.split("/").map(norm):[norm(q.answer)];score=Math.round(100*expected.filter((v,j)=>v===actual[j]).length/Math.max(expected.length,actual.length));feedback="정답 · "+q.answer+"\n내 답 · "+response}
 await finish(score,feedback);
 });
 async function finish(score,feedback){const row={id:crypto.randomUUID(),task:i,score,feedback,diagnostic:test};if(session)await api("/rest/v1/studio_progress",row);records.push(row);overview();if(!session)localStorage.setItem(local,JSON.stringify(records));$("choices").replaceChildren();$("actions").replaceChildren();$("result").textContent=score+"%\n"+feedback;button($("actions"),test?"진단 계속":"같은 유형 다시 연습",()=>test?home():practice(i,false));if(!test)button($("actions"),"영역 선택",()=>home())}
}
function audioControl(index,script,isSample){
 const audio=document.createElement("audio");audio.controls=true;listeningPlayer=audio;
 const note=document.createElement("small");note.textContent="영어 AI 음성 · 재생 속도는 플레이어에서 조절하세요.";
 $("media").append(audio,note);
 if(isSample)audio.src="./audio/"+index+".mp3";
 const prepare=()=>{
 if(neuralWorker)neuralWorker.terminate();
 note.textContent="영어 음성 준비 중 · 최초 사용 시 음성 모델을 내려받습니다.";
 neuralWorker=new Worker(new URL("./voice.mjs",import.meta.url),{type:"module"});
 neuralWorker.onerror=()=>{note.textContent="음성 모델을 불러올 수 없습니다. 기기 음성을 이용하세요."};
 neuralWorker.onmessage=({data})=>{if(data.error){note.textContent=data.error;return}
 if(referenceObjectUrl)URL.revokeObjectURL(referenceObjectUrl);referenceObjectUrl=URL.createObjectURL(data.audio);audio.src=referenceObjectUrl;note.textContent="영어 AI 음성";audio.play().catch(()=>{});};
 neuralWorker.postMessage(script);
 };
 if(!isSample)button($("media"),"자연스러운 음성 생성",prepare);
 else audio.onerror=()=>{if(!$("media").querySelector("[data-recover]"))button($("media"),"고음질 음성 생성",prepare).dataset.recover="1"};
 button($("media"),"기기 음성으로 듣기",()=>{if(!window.speechSynthesis)throw Error("기기 음성을 지원하지 않습니다.");audio.pause();speechSynthesis.cancel();const voices=speechSynthesis.getVoices().filter(v=>/^en/.test(v.lang));const u=new SpeechSynthesisUtterance(script.replace(/(?:Maya|Ben): /g,""));u.voice=voices.find(v=>/Natural|Enhanced|Google US/i.test(v.name))||voices[0]||null;u.lang="en-US";speechSynthesis.speak(u)});
}
let signup=false;
$("switchMode").onclick=()=>{signup=!signup;$("authTitle").textContent=signup?"회원가입":"로그인";$("authSubmit").textContent=signup?"이메일로 가입":"로그인";$("switchMode").textContent=signup?"기존 계정 로그인":"새 계정 만들기";$("pass").autocomplete=signup?"new-password":"current-password"};
$("auth").onsubmit=async e=>{e.preventDefault();if(busy)return;busy=true;
 try{
 const s=await api(signup?"/auth/v1/signup":"/auth/v1/token?grant_type=password",{email:$("email").value.trim(),password:$("pass").value});
 $("pass").value="";
 if(!s.access_token){if(signup)$("switchMode").click();$("notice").textContent="이메일 확인 후 로그인하면 첫 설정이 이어집니다.";return}
 session=s;$("identity").textContent="회원";records=(await api("/rest/v1/studio_progress?select=*&order=created_at.desc&limit=1000",null,"GET")).reverse();
 page();const status=await tutor({action:"status"});$("onboard").hidden=status.connected;$("notice").textContent=status.connected?"로그인했습니다.":"가입 마지막 단계에서 개인 키를 한 번 연결하세요.";
 }catch(e){$("notice").textContent=e.message}finally{busy=false}
};
$("save").onclick=async()=>{try{await tutor({action:"connect",key:$("key").value.trim()});$("key").value="";$("onboard").hidden=true;$("notice").textContent="가입 설정 완료. 다음 로그인부터 저장한 키를 사용합니다."}catch(e){$("notice").textContent=e.message}};
$("logout").onclick=()=>{session=null;records=readLocal();$("key").value="";$("onboard").hidden=true;$("identity").textContent="게스트";$("notice").textContent="로그아웃했습니다.";page()};
if(!config.url||!config.publishableKey){$("auth").querySelectorAll("input,button").forEach(el=>el.disabled=true);$("switchMode").disabled=true;$("notice").textContent="현재 체험 모드입니다. 계정 서비스 연결 후 가입할 수 있습니다."}
records=readLocal();page();
