import {repeatAttempt} from "./repeat.mjs?v=9";
import {assess} from "./pronunciation.mjs?v=9";
import {config} from "./config.mjs?v=7";
import {tasks,diagnostic} from "./tasks.mjs";
const $=id=>document.getElementById(id);
const local="studio-v2-demo";
let session=null,records=[],recorder=null,stream=null,blob=null,playUrl="",active=0,isTest=false,busy=false;
const sections = [...new Set(tasks.map(task => task[0]))];
const connected = Boolean(config.url && config.publishableKey);
let view=0, aiReady=false, refreshing=null;
const sessionSlot="studyroom-auth-v1";
function setSession(value){
 session=value;
 if(value)sessionStorage.setItem(sessionSlot,JSON.stringify(value));
 else sessionStorage.removeItem(sessionSlot);
 $("identity").textContent=value?"내 계정":"로그인 / 회원가입";
}
async function refreshSession(){
 if(!session || session.expires_at>Date.now()/1000+60)return;
 if(!refreshing){
  refreshing=api("/auth/v1/token?grant_type=refresh_token",{refresh_token:session.refresh_token})
   .then(setSession).finally(()=>{refreshing=null});
 }
 await refreshing;
}
async function enterAccount(value){
 setSession(value);records=[];aiReady=false;
 records=(await api("/rest/v1/studio_progress?select=*&order=created_at.desc&limit=1000",null,"GET")).reverse();
 if(config.tutorEnabled){
  try{aiReady=Boolean((await tutor({action:"status"})).connected)}
  catch{$("notice").textContent="AI 연결 상태를 확인할 수 없습니다. 기본 문제는 계속 이용할 수 있습니다."}
 }
 page();
}
function readLocal(){
 try {
  const data = JSON.parse(localStorage.getItem(local) || "[]");
  return Array.isArray(data) ? data.filter(row => row && tasks[row.task] && Number.isFinite(row.score)) : [];
 } catch { return []; }
}
function go(path){
 if(location.hash === "#" + path) page();
 else location.hash = path;
}
function linkAction(parent, label, path){
 return button(parent, label, () => go(path));
}
function button(parent,label,fn){const b=document.createElement("button");b.textContent=label;b.onclick=async()=>{if(busy)return;busy=true;try{await fn()}catch(e){$("result").textContent=e.message}finally{busy=false}};if(parent.id==="actions" && !["직접 유형 고르기","다른 유형 선택","유형 목록","진단 홈","학습실"].includes(label))b.classList.add("primary");parent.append(b);return b}
let referenceObjectUrl="";
let listeningPlayer=null, neuralWorker=null;
let closeRepeat;
function clear(){
 closeRepeat?.();closeRepeat=null;$("media").classList.remove("preparing-repeat");
 view++;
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
 if(!path.startsWith("/auth/v1/token")&&!path.startsWith("/auth/v1/signup"))await refreshSession();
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
function page(){
 const [root, detail] = location.hash.slice(1).split("/");
 const route = ["home","library","profile","account","practice","diagnostic"].includes(root) ? root : "home";
 const menu = route === "practice" ? "library" : route === "diagnostic" ? "home" : route;
 clear(); overview();
 document.querySelectorAll("nav a").forEach(a => {
  if(a.hash === "#" + menu) a.setAttribute("aria-current","page");
  else a.removeAttribute("aria-current");
 });
 $("where").textContent = {home:"학습 홈",library:"영역별 학습",profile:"학습 기록",account:"계정"}[menu];
 const i = Number(detail);
 if ((route === "practice" || route === "diagnostic") && /^\d+$/.test(detail) && tasks[i] && (route !== "diagnostic" || diagnostic.includes(i))){
  practice(i, route === "diagnostic"); return;
 }
 if(route === "library"){library(sections.includes(detail) ? detail : null); return}
 if(route==="account"){
  $("stage").textContent="Studyroom 계정";
  $("title").textContent=session?"내 계정":"로그인 및 회원가입";
  $("material").textContent=session?session.user.email:"이메일로 가입하면 여러 기기에서 학습 기록을 확인할 수 있어요.";
  $("settings").hidden=false;
  $("guest").hidden=Boolean(session);
  $("logout").hidden=!session;
  $("onboard").hidden=!session||!config.tutorEnabled;
  $("aiSettings").hidden=!session||!config.tutorEnabled;
  $("model").value=localStorage.getItem(modelSlot())||"gpt-4.1-mini";
  $("disconnect").hidden=!aiReady;
  $("save").textContent=aiReady?"새 키로 교체":"키 연결";
  $("aiState").textContent=aiReady?"개인 키 연결됨":"개인 키 미연결";
  if(session)linkAction($("actions"),"내 학습 기록","profile");
  return;
 }
 if(route === "profile"){
  $("stage").textContent="학습 기록"; $("title").textContent="지난 풀이 돌아보기";
  $("material").textContent=session ? session.user.email : "이 브라우저에 저장된 풀이와 피드백을 다시 볼 수 있어요.";

  if(connected) $("model").value=localStorage.getItem(modelSlot())||"gpt-4.1-mini";
  if(!records.length) $("choices").textContent="첫 문제를 풀면 이곳에 결과가 쌓여요.";
  for(const row of records.slice().reverse()){
   const item=document.createElement("details"), label=document.createElement("summary"), note=document.createElement("p");
   item.className="history"; label.textContent=tasks[row.task][1]+" · "+row.score+"%";
   note.textContent=row.feedback||"저장된 피드백이 없습니다.";
   item.append(label,note);linkAction(item,"이 유형 연습","practice/"+row.task);$("choices").append(item);
  }
  linkAction($("actions"),"영역별 학습 열기","library");return;
 }
 home();
}
function library(section){
 $("stage").textContent="연습 문제";
 $("title").textContent=section||"영역별 학습";
 $("material").textContent=section?"연습할 문제 유형을 선택하세요.":"네 영역의 12가지 문제 유형에서 골라 보세요.";
 $("choices").className="library";
 if(section){
  tasks.forEach(([group,name],i)=>{if(group===section)linkAction($("choices"),name,"practice/"+i)});
  linkAction($("actions"),"전체 영역 보기","library");return;
 }
 for(const name of sections){
  const card=linkAction($("choices"),name,"library/"+name),sub=document.createElement("small");
  sub.textContent=tasks.filter(t=>t[0]===name).length+"개 유형 · "+records.filter(r=>tasks[r.task][0]===name).length+"회 연습";
  card.append(sub);
 }
}
window.addEventListener("hashchange",()=>{page();$("title").focus()});
document.querySelector(".skip").onclick=e=>{e.preventDefault();$("main").focus()};
$("model").onchange=()=>localStorage.setItem(modelSlot(),$("model").value);
function home(){
 const done=new Set(records.filter(r=>r.diagnostic).map(r=>r.task));
 const pending=diagnostic.find(i=>!done.has(i));
 if(pending!==undefined){
  $("stage").textContent="시작 진단 · "+diagnostic.filter(i=>done.has(i)).length+" / "+diagnostic.length;
  $("title").textContent="네 영역을 한 문제씩 풀어보세요";
  $("material").textContent="읽기, 듣기, 문장 배열, 따라 말하기를 마치면 먼저 연습할 문제를 추천해요.";
  const list=document.createElement("ol");list.className="steps";
  for(const i of diagnostic){
   const li=document.createElement("li");
   li.textContent=tasks[i][0]+" · "+(done.has(i)?"완료":i===pending?"다음 문제":"예정");
   if(i===pending)li.setAttribute("aria-current","step");list.append(li);
  }
  $("choices").append(list);
  linkAction($("actions"),done.size?"진단 이어가기":"첫 진단 시작","diagnostic/"+pending);
 }else{
  const averages=sections.map(section=>{
   const rows=records.filter(r=>tasks[r.task][0]===section);
   return {section,average:rows.reduce((sum,row)=>sum+row.score,0)/rows.length};
  }).sort((a,b)=>a.average-b.average);
  const weak=averages[0];
  const recent=new Map(records.map(r=>[r.task,r.score]));
  const candidates=tasks.map((t,i)=>i).filter(i=>tasks[i][0]===weak.section);
  candidates.sort((a,b)=>(recent.get(a)??-1)-(recent.get(b)??-1));
  const next=candidates[0];
  $("stage").textContent="오늘의 추천 · "+weak.section;
  $("title").textContent=tasks[next][1];
  $("material").textContent=weak.section+"의 평균 연습 점수가 "+Math.round(weak.average)+"%로 가장 낮아요. "+(recent.has(next)?"이 유형을 다시 연습해 보세요.":"아직 풀지 않은 이 유형부터 시작해 보세요.");
  linkAction($("actions"),"추천 문제 풀기","practice/"+next);
 }
 linkAction($("actions"),"직접 유형 고르기","library");
}
async function practice(i,test){
 const started=view;isTest=test;active=i;
 const [section,name,kind,base,answer,...distractors]=tasks[i];
 $("stage").textContent=test?"실력 진단 · "+(diagnostic.indexOf(i)+1)+" / 4":section;
 if(kind==="repeat" && !test && aiReady){
  try{
   neuralWorker=new Worker(new URL("./voice.mjs?v=2",import.meta.url),{type:"module"});
   const warming = neuralWorker;
   warming.onerror = () => {
    if(neuralWorker===warming){warming.terminate();neuralWorker=null;}
   };
   warming.postMessage({warm:true});
  }catch{neuralWorker=null;}
  $("media").classList.add("preparing-repeat");
  $("media").textContent="문제와 음성 모델을 함께 준비하고 있어요.";
 }
 $("title").textContent=name;let q={prompt:base,answer,options:[answer,...distractors]};
 if(!test&&aiReady){$("material").textContent="최근 풀이에 맞춰 문제를 생성하고 있어요.";
 try{q=await tutor({action:"generate",task:name,sample:base,history:records.slice(-8).map(r=>({task:tasks[r.task]?.[1],score:r.score,feedback:r.feedback?.slice(0,350)}))});
 if(started!==view)return;
 if(typeof q.prompt!=="string"||typeof q.answer!=="string"||(["mc","listen"].includes(kind)&&(!Array.isArray(q.options)||!q.options.includes(q.answer))))throw Error("문항 형식을 확인할 수 없습니다.");
 }catch(e){if(started!==view)return;$("media").classList.remove("preparing-repeat");$("media").replaceChildren();neuralWorker?.terminate();neuralWorker=null;$("result").textContent=e.message;button($("actions"),"다시 시도",()=>go("practice/"+i));button($("actions"),"학습실",()=>go("home"));return}}
 const spoken=["listen","repeat","speak"].includes(kind);
 $("material").textContent=spoken?(kind==="repeat"?"기준 음성을 듣고 그대로 따라 말하세요. 녹음 종료를 누르면 발음·억양·리듬을 자동 비교합니다.":kind==="speak"?"인터뷰 질문을 듣고 영어로 답하세요.":"듣고 알맞은 답을 고르세요."):q.prompt;
 if(kind==="repeat"){
  $("media").classList.remove("preparing-repeat");
  $("media").replaceChildren();
  $("material").textContent="한 번 듣고 그대로 따라 말하세요.";
  const preparedWorker=neuralWorker;neuralWorker=null;
  closeRepeat=repeatAttempt({panel:$("media"),sample:test||!aiReady?"./audio/"+i+".mp3":null,sentence:q.prompt,preparedWorker,assess,finish});
  linkAction($("actions"),test?"진단 홈":"유형 목록",test?"home":"library/"+section);
  return;
 }
 if(spoken)audioControl(i,q.prompt,test||!aiReady);
 let getAnswer;let textInput;
 if(["listen","mc"].includes(kind)){let selected="";$("choices").className="answers";for(const value of shuffle(q.options)){const b=button($("choices"),value,()=>{selected=value;for(const x of $("choices").children)x.setAttribute("aria-pressed",String(x===b))});b.setAttribute("aria-pressed","false");}getAnswer=()=>selected}
 else if(kind==="order"){let order=[];const line=document.createElement("p");line.className="sentence";line.textContent="단어를 선택해 문장을 완성하세요.";$("choices").append(line);for(const token of shuffle(q.answer.split(/\s+/))){const b=button($("choices"),token,()=>{order.push(token);b.disabled=true;line.textContent=order.join(" ")})}button($("choices"),"다시 배열",()=>{order=[];line.textContent="";$("choices").querySelectorAll("button").forEach(b=>b.disabled=false)});getAnswer=()=>order.join(" ")}
 else{textInput=document.createElement("textarea");textInput.rows=kind==="write"?8:3;textInput.placeholder=kind==="words"?"빠진 철자를 순서대로 / 로 구분":"영어 답안 또는 녹음 전사";textInput.setAttribute("aria-label","영어 답안");$("choices").append(textInput);getAnswer=()=>textInput.value.trim()}
 if(kind==="speak"){
 const mic=button($("media"),"● 녹음 시작",async()=>{
 if(recorder?.state==="recording"){recorder.stop();mic.textContent="● 다시 녹음";return}
 listeningPlayer?.pause();window.speechSynthesis?.cancel();player.pause();blob=null;
 if(!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder)throw Error("녹음을 지원하는 브라우저에서 이 페이지를 열어 주세요.");
 let acquired;
 try{acquired=await navigator.mediaDevices.getUserMedia({audio:true})}catch(e){throw Error(e.name==="NotAllowedError"?"마이크 사용을 허용한 뒤 다시 녹음하세요.":"마이크 연결 상태를 확인하고 다시 시도하세요.")}
 if(started!==view){acquired.getTracks().forEach(t=>t.stop());return}
 stream=acquired;const current=new MediaRecorder(stream),chunks=[];recorder=current;const tracks=stream.getTracks();current.ondataavailable=e=>chunks.push(e.data);
 current.onstop=async()=>{tracks.forEach(t=>t.stop());if(recorder!==current)return;blob=new Blob(chunks,{type:current.mimeType});if(playUrl)URL.revokeObjectURL(playUrl);playUrl=URL.createObjectURL(blob);player.src=playUrl;player.hidden=false;
 };current.start();mic.textContent="■ 녹음 종료"});
 const player=document.createElement("audio");player.controls=true;player.hidden=true;$("media").append(player);
 }
 linkAction($("actions"),test?"진단 홈":"유형 목록",test?"home":"library/"+section);
 if(kind!=="repeat")button($("actions"),"답안 제출",async()=>{
 if(recorder?.state==="recording")throw Error("먼저 녹음을 종료하세요.");
 let response=getAnswer();if(blob&&aiReady){const form=new FormData();form.set("audio",blob,blob.type.includes("mp4")?"answer.mp4":"answer.webm");response=(await tutor(form)).text;textInput.value=response}
 if(!response&&!blob)throw Error("답안을 입력하거나 녹음하세요.");
 let score,feedback;
 if(["write","speak","repeat"].includes(kind)&&aiReady){const r=await tutor({action:"grade",task:name,prompt:q.prompt,criteria:q.answer,response});if(!Number.isFinite(r.score)||typeof r.feedback!=="string")throw Error("첨삭 결과를 다시 요청하세요.");score=Math.max(0,Math.min(100,Math.round(r.score)));feedback=r.feedback}
 else if(["write","speak","repeat"].includes(kind)){const target=kind==="repeat"?q.prompt:q.answer;$("material").textContent+="\n\n자기 평가 기준\n"+target;$("actions").replaceChildren();for(const [label,n] of [["연습 필요",25],["부분 달성",60],["달성",100]])button($("actions"),label,()=>finish(n,"자기 평가 · "+target));return}
 else{const actual=kind==="words"?response.split("/").map(norm):[norm(response)],expected=kind==="words"?q.answer.split("/").map(norm):[norm(q.answer)];score=Math.round(100*expected.filter((v,j)=>v===actual[j]).length/Math.max(expected.length,actual.length));feedback="정답 · "+q.answer+"\n내 답 · "+response}
 await finish(score,feedback);
 });
 async function finish(score,feedback,metrics){
  if(started!==view)return;
  const row={id:crypto.randomUUID(),task:i,score,feedback,diagnostic:test};
  const account=session?.user.id;
  $("choices").replaceChildren();
  $("actions").replaceChildren();
  if(metrics){
   const heading=document.createElement("strong");
   heading.textContent="종합 유사도 "+score+"%";
   const grid=document.createElement("span");
   grid.className="repeat-metrics";
   for(const [label,value] of Object.entries(metrics.values)){
    const item=document.createElement("span");
    const number=document.createElement("b");
    number.textContent=value+"%";
    item.append(label,number);
    grid.append(item);
   }
   $("result").replaceChildren(heading,grid,metrics.detail);
  }else{
   $("result").textContent=score+"%\n"+feedback;
  }
  if(spoken){
   const details=document.createElement("details");
   const label=document.createElement("summary");
   const script=document.createElement("p");
   label.textContent="영어 원문 보기";
   script.lang="en";
   script.textContent=q.prompt;
   details.append(label,script);
   $("choices").append(details);
  }
  if(!test){
   linkAction($("actions"),"같은 유형 다시 연습","practice/"+i);
   linkAction($("actions"),"다른 유형 선택","library/"+section);
  }
  async function saveResult(){
   try{
    if(account)await api("/rest/v1/studio_progress",row);
    else localStorage.setItem(local,JSON.stringify([...records,row]));
   }catch{
    if(started!==view)return;
    $("actions").querySelector(".save-retry")?.remove();
    button($("actions"),"저장 실패 · 다시 저장",saveResult).classList.add("save-retry");
    return;
   }
   if(session?.user.id!==account)return;
   records.push(row);
   overview();
   if(started!==view)return;
   $("actions").querySelector(".save-retry")?.remove();
   if(test){
    const next=diagnostic.find(n=>!records.some(r=>r.task===n&&r.diagnostic));
    linkAction($("actions"),next===undefined?"추천 학습 보기":"다음 진단 문제",next===undefined?"home":"diagnostic/"+next);
   }
  }
  await saveResult();
 }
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
 const s=await api(signup?"/auth/v1/signup?redirect_to="+encodeURIComponent(location.origin+location.pathname):"/auth/v1/token?grant_type=password",{email:$("email").value.trim(),password:$("pass").value});
 $("pass").value="";
 if(!s.access_token){if(signup)$("switchMode").click();$("notice").textContent="가입 확인 메일의 링크를 연 뒤 이메일과 비밀번호로 로그인하세요.";return}
 await enterAccount(s);$("notice").textContent="로그인했습니다.";
 }catch(e){$("notice").textContent=e.message}finally{busy=false}
};
async function updateKey(remove){
 if(busy||!session)return;
 busy=true;
 const value=$("key").value.trim();
 $("key").value="";
 $("notice").textContent=remove?"연결 해제 중…":"키 확인 중…";
 try{
  await tutor(remove?{action:"disconnect"}:{action:"connect",key:value});
  aiReady=!remove;page();
  $("notice").textContent=remove?"이 계정에 저장한 키를 삭제했습니다.":"개인 API 키를 연결했습니다.";
 }catch(e){$("notice").textContent=e.message}
 finally{busy=false}
}
$("save").onclick=()=>updateKey(false);
$("disconnect").onclick=()=>updateKey(true);
$("logout").onclick=async()=>{
 if(busy)return;busy=true;
 try{
  await api("/auth/v1/logout?scope=local");
  setSession(null);aiReady=false;records=readLocal();$("key").value="";$("onboard").hidden=true;
  $("notice").textContent="로그아웃했습니다.";page();
 }catch(e){$("notice").textContent=e.message}finally{busy=false}
};
async function start(){
 records=readLocal();
 const fragment=new URLSearchParams(location.hash.slice(1));
 if(fragment.has("access_token")||fragment.has("error_description")){
  history.replaceState(null,"",location.pathname+location.search+"#account");
  $("notice").textContent=fragment.has("error_description")?"이메일 확인 링크가 만료되었거나 유효하지 않습니다.":"이메일 확인이 완료되었습니다. 로그인하세요.";
 }
 try{
  const saved=JSON.parse(sessionStorage.getItem(sessionSlot)||"null");
  if(saved){await enterAccount(saved);return}
 }catch(e){setSession(null);aiReady=false;records=readLocal();$("notice").textContent="계정 기록을 불러오지 못했습니다. 다시 로그인하세요."}
 page();
}
start();
