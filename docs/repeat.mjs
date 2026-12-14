// One attempt owns its microphone, reference player, worker and recording URLs.
export function repeatAttempt({panel, sample, sentence, assess, finish, preparedWorker}) {
  let closed = false, stream, recorder, worker, timeout, timer, referenceUrl, recordingUrl;
  let phase = "prepare";
  const reference = new Audio();
  const mine = new Audio();
  const card = document.createElement("div");
  card.className = "repeat-card";
  const status = document.createElement("strong");
  status.setAttribute("role","status");
  const hint = document.createElement("p");
  const action = document.createElement("button");
  const replay = document.createElement("button");
  replay.textContent = "기준 음성 다시 듣기";
  replay.disabled = true;
  const controls = document.createElement("div");
  controls.className = "repeat-controls";
  const clock = document.createElement("span");
  clock.className = "repeat-time";
  let tick;
  controls.append(action, replay);
  card.append(status, clock, hint, controls);
  panel.append(card);
  function show(title, detail, label, handler) {
    clearInterval(tick);
    clock.textContent = "";
    status.textContent = title;
    hint.textContent = detail;
    replay.hidden = phase !== "review";
    action.hidden = !label;
    action.textContent = label || "";
    action.onclick = handler || null;
    card.dataset.phase = phase;
  }
  function releaseMic() {
    stream?.getTracks().forEach(track => track.stop());
    stream = null;
  }
  function stopWorker() {
    clearTimeout(timeout);
    worker?.terminate();
    worker = null;
  }
  function fail(detail, retry) {
    phase = "error";
    releaseMic();
    show("연습을 계속하려면", detail, "다시 시도", retry);
  }
  async function playOnce() {
    if(closed || phase === "playing") return;
    phase = "playing";
    show("한 번 듣기", "음성이 끝나는 순간 녹음이 시작됩니다.");
    try { await reference.play(); }
    catch(error) {
      if(closed) return;
      if(error.name !== "NotAllowedError") { fail("음성을 재생할 수 없습니다.", prepare); return; }
      phase = "ready";
      show("들을 준비가 됐어요", "시작을 누르고 문장을 한 번 들으세요.", "듣기 시작", playOnce);
    }
  }
  async function authorize() {
    phase = "permission";
    show("마이크 준비", "마이크 사용을 허용하면 바로 문장을 들려드립니다.");
    try {
      if(!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) throw Error("unsupported");
      const acquired = await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true}});
      if(closed){acquired.getTracks().forEach(track => track.stop());return;}
      stream = acquired;
      await playOnce();
    } catch(error) {
      if(!closed) fail(error.message==="unsupported"?"녹음을 지원하는 브라우저에서 열어 주세요.":"마이크 권한과 연결 상태를 확인해 주세요.", authorize);
    }
  }
  function prepare() {
    phase = "prepare";
    show("기준 음성 준비 중", sample?"잠시 후 문장을 한 번 들려드립니다.":"첫 사용 시 음성 모델을 내려받습니다. 준비되면 자동으로 들려드립니다.");
    reference.oncanplay = () => {
      reference.oncanplay = null;
      if(!closed && phase==="prepare") authorize();
    };
    reference.onerror = () => {if(!closed && ["prepare","ready","playing"].includes(phase)) fail("기준 음성을 불러오지 못했습니다.", prepare);};
    if(sample){reference.src=sample;reference.load();return;}
    stopWorker();
    try {
      worker = preparedWorker || new Worker(new URL("./voice.mjs",import.meta.url),{type:"module"});
      preparedWorker = null;
      const failed = () => {stopWorker();if(!closed)fail("음성 생성에 실패했습니다. 연결 상태를 확인해 주세요.",prepare);};
      timeout = setTimeout(failed,180000);
      worker.onerror = failed;
      worker.onmessage = ({data}) => {
        if(!data.audio){failed();return;}
        stopWorker();
        if(closed)return;
        if(referenceUrl)URL.revokeObjectURL(referenceUrl);
        referenceUrl = URL.createObjectURL(data.audio);
        reference.src = referenceUrl;
        reference.load();
      };
      worker.postMessage(sentence);
    } catch {stopWorker();fail("음성 모델을 시작할 수 없습니다.",prepare);}
  }
  function stopRecording(){
    if(recorder?.state==="recording") recorder.stop();
  }
  reference.onended = () => {
    if(closed||phase!=="playing")return;
    phase="recording";
    try{
      const chunks=[];
      recorder=new MediaRecorder(stream);
      recorder.ondataavailable = event => {if(event.data.size)chunks.push(event.data);};
      recorder.onerror = () => {
        recorder.onstop=null;clearTimeout(timer);
        fail("녹음 장치를 다시 확인해 주세요.",authorize);
      };
      recorder.onstop=async()=>{
        clearTimeout(timer);releaseMic();
        if(closed)return;
        phase="scoring";
        show("발화 비교 중", "기준 음성과 녹음의 억양과 리듬을 비교하고 있어요.");
        const recording=new Blob(chunks,{type:recorder.mimeType});
        try {
          const result=await assess(reference.src,recording);
          if(closed)return;
          phase="review";
          recordingUrl=URL.createObjectURL(recording);mine.src=recordingUrl;
          show("연습 결과","두 음성을 번갈아 들으며 피드백을 확인하세요.","내 녹음 듣기",()=>{reference.pause();mine.currentTime=0;mine.play().catch(()=>{hint.textContent="녹음을 재생할 수 없습니다.";});});
          replay.disabled=false;
          replay.onclick=()=>{mine.pause();reference.currentTime=0;reference.play().catch(()=>{hint.textContent="기준 음성을 재생할 수 없습니다.";});};
          await finish(result.score,result.feedback,result.metrics);
        }catch(error){
          if(closed)return;
          if(phase==="review"){hint.textContent="결과를 학습 기록에 저장하지 못했습니다.";return;}
          fail(error.message,authorize);
        }
      };
      recorder.start();
      show("녹음 중", "방금 들은 문장을 말하고, 끝나면 녹음 완료를 누르세요.","녹음 완료",stopRecording);
      const start = performance.now();
      const updateTime = () => {
        const seconds = Math.min(38, Math.floor((performance.now()-start)/1000));
        clock.textContent="0:"+String(seconds).padStart(2,"0")+" / 0:38";
      };
      updateTime();
      tick=setInterval(updateTime,250);
      timer=setTimeout(stopRecording,38000);
    }catch{fail("녹음을 시작할 수 없습니다.",authorize);}
  };
  prepare();
  return ()=>{
    closed=true;clearInterval(tick);clearTimeout(timer);stopWorker();
    reference.onended=reference.onerror=reference.oncanplay=null;
    if(recorder){recorder.onstop=null;recorder.onerror=null;stopRecording();}
    releaseMic();reference.pause();mine.pause();
    if(referenceUrl)URL.revokeObjectURL(referenceUrl);
    if(recordingUrl)URL.revokeObjectURL(recordingUrl);
  };
}
