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
// Older transcripts may have neither field. Never interpret the title as markup.
const titleLimit=100;
function threadMeta(row) {
  const title=typeof row?.title==="string" && row.title.length<=titleLimit
    ? row.title.replace(/[\r\n\t]/g," ").trim() : "";
  return {title,pinned:row?.pinned===true};
}
function readRow(key) {
  if(threadCache.has(key))return threadCache.get(key);
  let raw;
  try { raw=localStorage.getItem(key); }
  catch {historyUnavailable=true;return null}
  try {
    const r=JSON.parse(raw);
    return validThread(r,key) ? {...r,...threadMeta(r)} : null;
  } catch {return null}
}
function historyRows() {
  if (!canFollow()) return [];
  const prefix=historyPrefix(), records=new Map();
  try {
    for(let i=0;i<localStorage.length;i++){
      const key=localStorage.key(i);
      if(!key?.startsWith(prefix))continue;
      const r=readRow(key);
      if(r)records.set(key,r);
    }
  } catch {historyUnavailable=true}
  for(const [key,r] of threadCache)if(key.startsWith(prefix))records.set(key,r);
  return [...records.values()].sort((a,b)=>b.updated-a.updated);
}
function storeTurn(chat) {
  if (!canFollow()) return;
  const {id,section,med,use}=chat;
  const key=historyPrefix()+id;
  writeThread(key,{id,section,med,use,updated:Date.now(),...threadMeta(readRow(key)),
    turns:chat.turns.map(({question,answer,model})=>({question,answer,model}))});
}
function writeThread(key,row) {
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
  return r.med===null ? sections[r.section][1] : meds[r.med]+(r.med===0?' — '+uses[r.use]:'');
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
function focusRow(id,selector) {
  const row=$("historyResults").querySelector('[data-thread="'+id+'"]');
  const el=row?.querySelector(selector) || $("findChat");
  el.focus({preventScroll:true});
  el.scrollIntoView({block:"nearest"});
}
function changeThread(id,patch,selector,message) {
  if(!canFollow())return;
  const key=historyPrefix()+id;
  const current=readRow(key);
  if(!current) {
    renderRows();
    $("historyInfo").textContent="This chat is no longer available.";
    $("findChat").focus();
    return;
  }
  const {section,med,use,updated,turns}=current;
  writeThread(key,{id,section,med,use,updated,turns,...threadMeta({...current,...patch})});
  renderRows();
  focusRow(id,selector);
  $("historyInfo").textContent=threadCache.has(key)
    ? "This change only lasts for this session. Browser storage is unavailable."
    : message;
}
function renameChat(line,r) {
  if($("threadTitle") || $("cancelErase")){
    ($("threadTitle")||$("cancelErase")).focus();
    return;
  }
  line.innerHTML='<form class="renameForm"><label for="threadTitle">Conversation name</label><input id="threadTitle" type="text" autocomplete="off" required><div class="nameActions"><button type="button" id="originalName">Use original title</button><button type="button" id="cancelName">Cancel</button><button type="submit" class="primary" id="saveName">Save</button></div></form>';
  const input=$("threadTitle"),form=line.querySelector("form");
  const cancel=()=>{renderRows();focusRow(r.id,".renameThread")};
  input.maxLength=titleLimit;
  input.value=r.title || r.turns[0].question.slice(0,titleLimit);
  input.oninput=()=>{$("saveName").disabled=!input.value.trim()};
  input.oninput();
  $("originalName").hidden=!r.title;
  $("originalName").onclick=()=>changeThread(r.id,{title:""},".renameThread","Original title restored.");
  $("cancelName").onclick=cancel;
  form.onkeydown=e=>{
    if(e.key==="Escape"&&!e.isComposing){e.preventDefault();e.stopPropagation();cancel()}
  };
  form.onsubmit=e=>{
    e.preventDefault();
    const title=input.value.trim();
    if(title)changeThread(r.id,{title},".renameThread","Conversation renamed.");
  };
  input.focus();
  input.select();
  form.scrollIntoView({block:"nearest"});
}
function renderRows() {
  const box=$("historyResults"),filter=$("findChat").value.trim().toLowerCase();
  const rows=historyRows().filter(r=>!filter || r.title.toLowerCase().includes(filter) || threadTopic(r).toLowerCase().includes(filter) ||
    r.turns.some(t=>(t.question+" "+t.answer).toLowerCase().includes(filter)));
  box.replaceChildren();
  if(!rows.length) {
    box.innerHTML=filter?'<p role="status">No matching conversations.</p>':'<h3>No conversations yet</h3><p>Send a question in this patient’s workspace to start a conversation.</p>';
    return;
  }
  for(const pinned of [true,false]){
    const subset=rows.filter(r=>r.pinned===pinned);
    if(!subset.length)continue;
    const group=document.createElement("section");
    group.className=pinned?"pinnedThreads":"recentThreads";
    group.innerHTML=pinned?'<h3>Pinned</h3>':'<h3>Recent</h3>';
    box.append(group);
    for(const r of subset)group.append(threadLine(r));
  }
}
function threadLine(r) {
    const line=document.createElement("div");
    line.className="threadRow";
    line.dataset.thread=r.id;
    line.innerHTML='<button class="resumeThread"><span class="threadTopic"></span><strong></strong><small></small></button><div class="threadActions"><button class="icon pinThread">'+ico("Pin")+'</button><button class="icon renameThread" title="Rename conversation">'+ico("Pencil")+'</button><button class="icon deleteThread" title="Delete conversation">'+ico("Trash2")+'</button></div>';
    const [resume,pin,rename,remove]=line.querySelectorAll("button");
    const title=r.title || r.turns[0].question, n=r.turns.length;
    pin.title=r.pinned?"Unpin conversation":"Pin conversation";
    pin.setAttribute("aria-label",pin.title+" "+title);
    pin.setAttribute("aria-pressed",String(r.pinned));
    pin.onclick=()=>changeThread(r.id,{pinned:!r.pinned},".pinThread",r.pinned?"Conversation unpinned.":"Conversation pinned.");
    rename.setAttribute("aria-label","Rename conversation "+title);
    rename.onclick=()=>renameChat(line,r);
    resume.title=title;
    resume.querySelector(".threadTopic").textContent=threadTopic(r)+(conversations.get(scopeForChat())?.id===r.id?" — Current":"");
    resume.querySelector("strong").textContent=title;
    const date=document.createElement("time");
    date.dateTime=new Date(r.updated).toISOString();
    date.textContent=stamp.format(r.updated);
    const sep=document.createElement("span");
    sep.className="timeSep";
    sep.textContent=" ";sep.style.marginInline="4px";
    resume.querySelector("small").append(date,sep,n+(n===1?" question":" questions"));
    resume.onclick=()=>resumeThread(r);
    remove.setAttribute("aria-label","Delete conversation about "+title);
    remove.onclick=()=>{
      if($("confirmErase")||$("threadTitle")) { ($("cancelErase")||$("threadTitle")).focus(); return; }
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
    return line;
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
  if(dialog.open && $("historyResults") && (!$("threadTitle") || e.newValue===null))renderRows();
});
