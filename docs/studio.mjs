import {config} from "./config.mjs";
import {tasks,diagnostic} from "./tasks.mjs";
const $=id=>document.getElementById(id);
const local="studio-v2-demo";
let session=null,records=[],recorder=null,stream=null,blob=null,playUrl="",active=0,isTest=false,busy=false;
function readLocal(){try{return JSON.parse(localStorage.getItem(local)||"[]")}catch{return []}}
function button(parent,label,fn){const b=document.createElement("button");b.textContent=label;b.onclick=async()=>{if(busy)return;busy=true;try{await fn()}catch(e){$("result").textContent=e.message}finally{busy=false}};parent.append(b);return b}
function clear(){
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
const tutor=body=>api("/functions/v1/tutor",body);
function home(section){
 clear();isTest=false;const done=new Set(records.filter(r=>r.diagnostic).map(r=>r.task));const pending=diagnostic.find(i=>!done.has(i));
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
 $("material").textContent=spoken?(kind==="repeat"?"문장을 듣고 그대로 따라 말하세요.":kind==="speak"?"인터뷰 질문을 듣고 영어로 답하세요.":"듣고 알맞은 답을 고르세요."):q.prompt;
 if(spoken)button($("media"),"▶ 듣기",()=>{if(!window.speechSynthesis)throw Error("음성 합성을 지원하는 브라우저를 사용하세요.");speechSynthesis.cancel();const u=new SpeechSynthesisUtterance(q.prompt);u.lang="en-US";speechSynthesis.speak(u)});
 let getAnswer;let textInput;
 if(["listen","mc"].includes(kind)){let selected="";for(const value of shuffle(q.options)){const b=button($("choices"),value,()=>{selected=value;for(const x of $("choices").children)x.setAttribute("aria-pressed",String(x===b))});}getAnswer=()=>selected}
 else if(kind==="order"){let order=[];const line=document.createElement("p");$("choices").append(line);for(const token of shuffle(q.answer.split(/\s+/))){const b=button($("choices"),token,()=>{order.push(token);b.disabled=true;line.textContent=order.join(" ")})}button($("choices"),"다시 배열",()=>{order=[];line.textContent="";$("choices").querySelectorAll("button").forEach(b=>b.disabled=false)});getAnswer=()=>order.join(" ")}
 else{textInput=document.createElement("textarea");textInput.rows=kind==="write"?8:3;textInput.placeholder=kind==="words"?"빠진 철자를 순서대로 / 로 구분":"영어 답안 또는 녹음 전사";textInput.setAttribute("aria-label","영어 답안");$("choices").append(textInput);getAnswer=()=>textInput.value.trim()}
 if(["speak","repeat"].includes(kind)){
 const mic=button($("media"),"● 녹음 시작",async()=>{
 if(recorder?.state==="recording"){recorder.stop();mic.textContent="● 다시 녹음";return}
 stream=await navigator.mediaDevices.getUserMedia({audio:true});const current=new MediaRecorder(stream),chunks=[];recorder=current;const tracks=stream.getTracks();current.ondataavailable=e=>chunks.push(e.data);
 current.onstop=()=>{tracks.forEach(t=>t.stop());if(recorder!==current)return;blob=new Blob(chunks,{type:current.mimeType});if(playUrl)URL.revokeObjectURL(playUrl);playUrl=URL.createObjectURL(blob);player.src=playUrl;player.hidden=false};current.start();mic.textContent="■ 녹음 종료"});
 const player=document.createElement("audio");player.controls=true;player.hidden=true;$("media").append(player);
 }
 if(!test)button($("actions"),"학습실",()=>home(section));
 button($("actions"),"답안 제출",async()=>{
 if(recorder?.state==="recording")throw Error("먼저 녹음을 종료하세요.");
 let response=getAnswer();if(blob&&session){const form=new FormData();form.set("audio",blob,blob.type.includes("mp4")?"answer.mp4":"answer.webm");response=(await tutor(form)).text;textInput.value=response}
 if(!response&&!blob)throw Error("답안을 입력하거나 녹음하세요.");
 let score,feedback;
 if(["write","speak","repeat"].includes(kind)&&session){const r=await tutor({action:"grade",task:name,prompt:q.prompt,criteria:q.answer,response});if(!Number.isFinite(r.score)||typeof r.feedback!=="string")throw Error("첨삭 결과를 다시 요청하세요.");score=Math.max(0,Math.min(100,Math.round(r.score)));feedback=r.feedback}
 else if(["write","speak","repeat"].includes(kind)){const target=kind==="repeat"?q.prompt:q.answer;$("material").textContent+="\n\n자기 평가 기준\n"+target;$("actions").replaceChildren();for(const [label,n] of [["연습 필요",25],["부분 달성",60],["달성",100]])button($("actions"),label,()=>finish(n,"자기 평가 · "+target));return}
 else{const actual=kind==="words"?response.split("/").map(norm):[norm(response)],expected=kind==="words"?q.answer.split("/").map(norm):[norm(q.answer)];score=Math.round(100*expected.filter((v,j)=>v===actual[j]).length/Math.max(expected.length,actual.length));feedback="정답 · "+q.answer+"\n내 답 · "+response}
 await finish(score,feedback);
 });
 async function finish(score,feedback){const row={id:crypto.randomUUID(),task:i,score,feedback,diagnostic:test};if(session)await api("/rest/v1/studio_progress",row);records.push(row);if(!session)localStorage.setItem(local,JSON.stringify(records));$("choices").replaceChildren();$("actions").replaceChildren();$("result").textContent=score+"%\n"+feedback;button($("actions"),test?"진단 계속":"같은 유형 다시 연습",()=>test?home():practice(i,false));if(!test)button($("actions"),"영역 선택",()=>home())}
}
async function sync(){records=(await api("/rest/v1/studio_progress?select=*&order=created_at.desc&limit=1000",null,"GET")).reverse();$("identity").textContent=session.user.email;home()}
async function connect(){if(!session)throw Error("로그인이 필요합니다.");await tutor({action:"connect",key:$("key").value.trim()});$("key").value="";$("notice").textContent="개인 키를 연결했습니다."}
$("auth").onsubmit=async e=>{e.preventDefault();if(busy)return;busy=true;try{const signup=e.submitter?.value==="signup";if(signup&&!$("key").value.trim())throw Error("가입할 때 본인 API 키를 입력하세요.");const s=await api(signup?"/auth/v1/signup":"/auth/v1/token?grant_type=password",{email:$("email").value.trim(),password:$("pass").value});$("pass").value="";if(!s.access_token){$("notice").textContent="이메일 확인 후 개인 키와 함께 로그인하세요.";return}session=s;await sync();if($("key").value)await connect();else $("notice").textContent="로그인했습니다."}catch(e){$("notice").textContent=e.message}finally{busy=false}};
$("save").onclick=()=>connect().catch(e=>$("notice").textContent=e.message);
$("logout").onclick=()=>{if(busy)return;session=null;$("key").value="";$("pass").value="";$("identity").textContent="체험 모드";$("notice").textContent="로그아웃했습니다.";records=readLocal();home()};
records=readLocal();home();
