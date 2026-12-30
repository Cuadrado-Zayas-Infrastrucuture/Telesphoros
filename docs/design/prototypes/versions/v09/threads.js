// The offline demo has no identity provider. Keep each synthetic patient and role
// in a separate namespace. A stored transcript is inert text, never a chart input.
const threadCache = new Map();
const historyPrefix = () => "telesphoros.sketch.threads.v1."+patient.id+"."+role+".";
let historyUnavailable = false;
const newThread = () => ({
  id: crypto.randomUUID(), section:active, med:opened ? chosen : null,
  use:opened && chosen===0 ? indication : null, turns:[], mode:"start", target:null
});
function validThread(r,key) {
  return r && typeof r.id==="string" && /^[a-f0-9-]{36}$/.test(r.id) &&
    key===historyPrefix()+r.id && Number.isSafeInteger(r.updated) && r.updated>0 && r.updated<=8640000000000000 &&
    typeof r.section==="string" && Object.hasOwn(sections,r.section) &&
    (r.section!=="Lab" || role==="Clinician") &&
    (r.med===null || (Number.isInteger(r.med) && !!meds[r.med])) &&
    (r.med===0 ? Number.isInteger(r.use) && !!uses[r.use] : r.use===null) &&
    Array.isArray(r.turns) && r.turns.length && r.turns.every(t=>t &&
      typeof t.question==="string" && t.question.length<=240 &&
      typeof t.answer==="string" && t.answer.length<=50000 &&
      demoModels.some(m=>m.name===t.model));
}
function historyRows() {
  if (!canFollow()) return [];
  const prefix=historyPrefix(), records=new Map();
  try {
    for(let i=0;i<localStorage.length;i++){
      const key=localStorage.key(i);
      if(!key?.startsWith(prefix))continue;
      const raw=localStorage.getItem(key);
      let r;
      try { r=JSON.parse(raw); } catch { continue; }
      if(validThread(r,key))records.set(key,r);
    }
  } catch {historyUnavailable=true}
  for(const [key,r] of threadCache)if(key.startsWith(prefix))records.set(key,r);
  return [...records.values()].sort((a,b)=>b.updated-a.updated);
}
function storeTurn(chat) {
  if (!canFollow()) return;
  const {id,section,med,use}=chat;
  const row={id,section,med,use,updated:Date.now(),
    turns:chat.turns.map(({question,answer,model})=>({question,answer,model}))};
  const key=historyPrefix()+id;
  try {
    localStorage.setItem(key,JSON.stringify(row));
    threadCache.delete(key);
  } catch {
    historyUnavailable=true;
    threadCache.set(key,row);
  }
}
function startChat(){
  if(!canFollow())return;
  conversations.delete(scopeForChat());
  aidMode="start";target=null;
  renderAid();
  $("askInput")?.focus({preventScroll:true});
}
function eraseThread(id){
  if(!canFollow())return false;
  const key=historyPrefix()+id;
  try {localStorage.removeItem(key);}
  catch {
    if(!threadCache.has(key) || !sessionOnly) return false;
  }
  threadCache.delete(key);
  const current=conversations.get(scopeForChat())?.id===id;
  for(const [scope,c] of conversations)if(c.id===id)conversations.delete(scope);
  if(current)startChat();
  return true;
}
function threadTopic(r){
  return r.med===null ? sections[r.section][1] : meds[r.med]+(r.med===0?' · '+uses[r.use]:'');
}
function resumeThread(r) {
  if(!canFollow())return;
  r=historyRows().find(t=>t.id===r.id);
  if(!r){renderRows();return}
  // Never change the selected indication or a clinical decision from a transcript.
  if(r.med===0 && r.use!==indication){
    const box=$("historyResults");
    box.innerHTML='<h3>'+esc(threadTopic(r))+'</h3><p role="status">This chat is for a different use. To continue, review the selected use in the medication workspace first.</p><button id="returnList">'+ico("ArrowLeft")+'Back to chats</button>';
    $("returnList").onclick=()=>renderRows();
    $("returnList").focus();
    for(const t of r.turns){
      const q=document.createElement("strong"),a=document.createElement("p");
      q.textContent=t.question;a.textContent=t.answer;box.append(q,a);
    }
    return;
  }
  dialog.close();
  active=r.section;opened=r.med!==null;
  if(opened)chosen=r.med;
  for(const [scope,c] of conversations)if(c.id===r.id)conversations.delete(scope);
  conversations.set(scopeForChat(),{id:r.id,section:r.section,med:r.med,use:r.use,
    turns:r.turns.map(({question,answer,model})=>({question,answer,model})),mode:"resume",target:null});
  draw();
  window.scrollTo(0,0);
  $("askInput")?.focus({preventScroll:true});
}
const stamp = new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",year:"numeric",hour:"numeric",minute:"2-digit"});
function renderRows() {
  const box=$("historyResults"),filter=$("findChat").value.trim().toLowerCase();
  const rows=historyRows().filter(r=>!filter || threadTopic(r).toLowerCase().includes(filter) ||
    r.turns.some(t=>(t.question+" "+t.answer).toLowerCase().includes(filter)));
  box.replaceChildren();
  if(!rows.length) {
    box.innerHTML=filter?'<p role="status">No matching conversations.</p>':'<h3>No conversations yet</h3><p>Send a question in this patient’s workspace to start a conversation.</p>';
    return;
  }
  for(const r of rows){
    const line=document.createElement("div");
    line.className="threadRow";
    line.innerHTML='<button class="resumeThread"><span class="threadTopic"></span><strong></strong><small></small></button><button class="icon deleteThread" title="Delete conversation">'+ico("Trash2")+'</button>';
    const [resume,remove]=line.querySelectorAll("button");
    const title=r.turns[0].question, n=r.turns.length;
    resume.querySelector(".threadTopic").textContent=threadTopic(r)+(conversations.get(scopeForChat())?.id===r.id?" · Current":"");
    resume.querySelector("strong").textContent=title;
    resume.querySelector("small").textContent=stamp.format(r.updated)+" · "+n+(n===1?" question":" questions");
    resume.onclick=()=>resumeThread(r);
    remove.setAttribute("aria-label","Delete conversation about "+title);
    remove.onclick=()=>{
      if($("confirmErase")) { $("cancelErase").focus(); return; }
      line.innerHTML='<div class="confirmErase"><strong></strong><p>Delete this conversation from this browser?</p><button id="cancelErase">Cancel</button><button id="confirmErase">Delete conversation</button></div>';
      line.querySelector("strong").textContent=title;
      const cancel=line.querySelector("#cancelErase");
      cancel.onclick=()=>{renderRows();$("findChat").focus()};
      cancel.focus();
      line.querySelector("#confirmErase").onclick=()=>{
        if(!eraseThread(r.id)){line.querySelector("p").textContent="Could not delete this conversation. Check browser storage.";return}
        renderRows();$("findChat").focus();$("historyInfo").textContent="Conversation deleted.";
      };
    };
    box.append(line);
  }
}
function openChatHistory(){
  if(!canFollow())return;
  modal("Chat history",'<div class="historyIntro"><strong>'+esc(demoPatientName)+'</strong><button id="startThread">'+ico("Plus")+'New chat</button></div><div class="historySearch">'+ico("Search")+'<input id="findChat" type="search" autocomplete="off" aria-label="Search this patient’s chats" placeholder="Search conversations"></div><div id="historyResults" aria-label="Conversations" role="region" tabindex="0"></div><p class="small" id="historyInfo" role="status"></p>');
  $("findChat").oninput=renderRows;
  $("startThread").onclick=()=>{dialog.close();startChat()};
  renderRows();
  $("historyInfo").textContent=historyUnavailable||sessionOnly?"Browser storage unavailable. New chats may only last this session.":"Synthetic chats are saved in this browser profile. Anyone using it can reopen them.";
  dialog.addEventListener("close",()=>{if(!dialog.open)dialog.replaceChildren()},{once:true});
}

// Discard the active copy if another window deletes this thread.
window.addEventListener("storage", e=>{
  if(!canFollow())return;
  const prefix=historyPrefix();
  if(e.key!==null&&!e.key.startsWith(prefix))return;
  if(e.newValue===null){
    let reset=false;
    for(const [scope,chat] of conversations){
      if(e.key!==null && e.key!==prefix+chat.id)continue;
      conversations.delete(scope);
      if(scope===scopeForChat())reset=true;
    }
    if(reset && !aid.hidden && !$("draftBody"))startChat();
  }
  if(dialog.open && $("historyResults"))renderRows();
});
