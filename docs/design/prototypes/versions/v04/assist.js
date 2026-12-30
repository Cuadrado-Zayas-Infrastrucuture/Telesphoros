// Simulated responses only. No model, chart, message or network integration.
const wide=matchMedia('(min-width:1160px)'),aid=$('aid'),sheet=$('sheet'),ask=$('ask')
const reviewedNotes=[],noteBuffers=new Map()
let docked=wide.matches,aidMode='start',target=null
const canDraft=()=>role==='Clinician'&&opened&&item(chosen,indication).ref!=null&&!!saved()
const openTasks=()=>tasks.filter(t=>t.due).sort((a,b)=>a.due.localeCompare(b.due))
const subject=()=>meds[chosen]+(chosen===0?' · '+uses[indication]:'')
const listNames=ids=>new Intl.ListFormat('en').format(ids.map(i=>meds[i]))
const aidButton=(mode,label,icon='ChevronRight')=>'<button class="aLink" data-action="'+mode+'">'+label+ico(icon)+'</button>'
const showSource=(name,text)=>'<details class="aSource"><summary>'+ico('BookOpen')+esc(name)+ico('ChevronDown')+'</summary><div>'+text+'</div></details>'
function clearAidState(){
 aidMode='start';target=null;noteBuffers.clear();aid.replaceChildren()
}
function syncAid(){
 aidMode='start';target=null
 ask.hidden=!canFollow()
 ask.innerHTML=ico('MessagesSquare')+'Ask Telesphoros'
 const visible=canFollow()&&(wide.matches?docked:sheet.open)
 ask.setAttribute('aria-expanded',String(visible));aid.hidden=!visible
 document.body.classList.toggle('assisted',visible&&wide.matches)
 if(visible)renderAid()
 else aid.replaceChildren()
}
function closeAid(focus=true){
 if(wide.matches)docked=false
 if(sheet.open)sheet.close()
 $('dock').append(aid);syncAid()
 if(focus)ask.focus({preventScroll:true})
}
function requestAid(mode='start',task=null){
 if(!canFollow())return
 if(wide.matches)docked=true
 else if(!sheet.open){sheet.append(aid);sheet.showModal()}
 syncAid()
 target=task;aidMode=mode;renderAid()
 $('aidTitle').focus({preventScroll:true})
 if(wide.matches&&aid.getBoundingClientRect().top<0)aid.scrollIntoView({block:'start'})
}
function leaveAid(action){
 if(sheet.open)closeAid(false)
 action()
}
sheet.addEventListener('cancel',e=>{e.preventDefault();closeAid()})
wide.onchange=()=>{if(sheet.open)sheet.close();$('dock').append(aid);docked=wide.matches;syncAid()}
ask.onclick=()=>aid.hidden?requestAid():closeAid()
function briefing(){
 const g=groups(),over=openTasks().filter(t=>t.due<today),due=openTasks().filter(t=>t.due===today)
 const waiting=unscheduled()
 return '<h3>Patient briefing</h3><p class="aLead">Based on 20 medicines and the follow-up list.</p>'+
 '<div class="aBlock"><b>Decisions</b><p>'+(g.pending.length?listNames(g.pending)+(g.pending.length===1?' needs':' need')+' review.':'No more decisions are available for the selected uses.')+'</p></div>'+
 '<div class="aBlock"><b>Follow-ups</b><p>'+[over.length?over.map(t=>meds[t.i]).join(', ')+' overdue.':'',due.length?due.map(t=>meds[t.i]).join(', ')+' due today.':'',waiting.length?waiting.length+(waiting.length===1?' still needs a date.':' still need a date.'):''].filter(Boolean).join(' ').concat(!over.length&&!due.length&&!waiting.length?'None due today or overdue.':'')+'</p></div>'+
 '<div class="aBlock"><b>On hold</b><p>'+g.held.map(i=>meds[i]+(i===2?' needs a test.':i===0?' lacks guidance for this use.':' needs verification.')).join(' ')+'</p></div>'+
 '<p class="aMeta">No guideline loaded for '+g.other.length+' medicines. This does not mean it is safe.</p>'+
 (g.pending.length?aidButton('review','Review '+meds[g.pending[0]].toLowerCase(),'ArrowRight'):'')+
 aidButton('follow','See follow-ups','ArrowRight')
}
function medicineHelp(mode){
 const r=item(chosen,indication),ev=evidence[r.ref]
 const held=r.ref==null
 if(held)return '<h3>'+r.title+'</h3><p>'+esc(r.why)+'</p><div class="aBlock"><b>What happens next</b><p>'+esc(r.next)+'</p></div><p class="aMeta">Clinical drafts are unavailable for this result.</p>'+(chosen===2?aidButton('coverage','See test coverage'):'')+aidButton('all','View all medicines')
 const citation=ev.table+' · '+ev.row+' · '+ev.version
 const basis='<blockquote>'+esc(ev.text)+'</blockquote><p class="aMeta">'+esc(citation)+' · '+esc(ev.strength)+' recommendation. Synthetic example only.</p>'
 if(mode==='evidence')return '<h3>Supporting evidence</h3><p>'+ev.gene+' · '+ev.row+'</p><p>Original synthetic wording</p>'+basis+aidButton('explain','Explain this result')
 if(mode==='note'||mode==='counsel'){
 if(!canDraft())return '<h3>Decision needed</h3><p>Record a clinician decision for this use before starting a draft.</p>'+aidButton('explain','Explain this result')
 const d=saved(),note=mode==='note',key=selectedKey()+mode
 const example=note?'Reviewed '+subject()+'. '+r.why+' Decision recorded: '+labels[d.pick]+'.':(chosen===0?'Your test suggests your body may not activate enough clopidogrel for it to work as expected.':'Your test suggests simvastatin may build up in your body, which can increase the risk of muscle injury.')+' Ask your care team what this result means for you.'
 const prior=reviewedNotes.find(x=>x.key===key)
 if(prior)return '<h3>Reviewed draft</h3><p>'+esc(prior.text)+'</p>'+aidButton('history','View in history')
 return '<h3>'+(note?'Clinical note':'Patient explanation')+'</h3><p class="aMeta">AI-assisted draft — review before saving. Not approved for clinical use.</p><div class="aBlock"><b>Recorded decision</b><p>'+labels[d.pick]+(d.note?' · '+esc(d.note):'')+'</p></div>'+showSource('Check source wording',basis)+
 '<label class="aDraft">Edit draft<textarea id="draftBody" maxlength="1500" rows="5">'+esc(noteBuffers.get(key)??example)+'</textarea></label>'+
 '<label class="aConfirm"><input type="checkbox" id="reviewed">I checked this draft against the record.</label><button class="primary" id="saveDraft" disabled>Save to demo history</button><p class="aMeta">No message will be sent.</p>'
 }
 const explanation=chosen===0?'Clopidogrel needs to be activated by the body to work. This test suggests the patient may make very little of the active form.':'The test suggests this patient may clear less simvastatin from the blood. Higher levels can increase the risk of muscle injury.'
 const context=chosen===0?'The selected use is '+uses[indication].toLowerCase()+'. It determines which guideline table applies. The table for another use may give different guidance.':'The test result points to increased exposure. It does not tell us whether the patient has muscle symptoms.'
 const answer=mode==='explain'?
 '<h3>Why this result?</h3><p>'+esc(explanation)+'</p><div class="aBlock"><b>'+(chosen===0?'Why the use matters':'What the test tells us')+'</b><p>'+esc(context)+'</p></div>':
 '<h3>Reviewing '+meds[chosen].toLowerCase()+'</h3><p>'+(saved()?'A decision is recorded for this use.':'Check the result and its source before recording a decision.')+'</p>'+aidButton('explain','Explain this result')
 return answer+aidButton('evidence','Show supporting evidence')+
 (canDraft()?aidButton('note','Draft clinical note','NotebookPen')+aidButton('counsel','Draft patient explanation','FileText'):role==='Clinician'?'<p class="aMeta">After you record a decision, you can draft a note or patient explanation here.</p>':'<p class="aMeta">Read-only review.</p>')
}
function followHelp(){
 if(target&&target.due){
 const prompts=new Map([[tasks[0],'How have you been feeling since taking this medicine?'],[tasks[1],'Were you able to keep a home blood pressure log?'],[tasks[2],'Has the next lab appointment been confirmed?']])
 return '<h3>Prepare for follow-up</h3><p><b>'+meds[target.i]+'</b> · '+fmt(target.due)+'</p><div class="aBlock"><b>Recorded goal</b><p>'+esc(target.goal)+'</p></div><h4>Questions to consider</h4><ol><li>'+ (prompts.get(target)||'What has changed since your last visit?')+'</li><li>Have you had any difficulty taking this medicine?</li><li>What would you like to discuss with your care team?</li></ol><p class="aMeta">Example questions only. No response has been recorded.</p>'+aidButton('entry','Open follow-up','ArrowRight')
 }
 const items=openTasks()
 return '<h3>Prepare a follow-up</h3><p>Choose a scheduled review to see its goal and suggested questions.</p>'+items.map(t=>aidButton('task'+tasks.indexOf(t),meds[t.i]+' · '+fmt(t.due))).join('')+(!items.length?'<p>No open reminders.</p>':'')+(unscheduled().length?aidButton('follow','Find decisions without a date'):'')
}
function contentForAid(){
 if(aidMode==='unsupported')return '<h3>Outside this preview</h3><p>This demo can explain a displayed result or help you find a section. It cannot choose a treatment, suggest a dose or change a decision.</p>'+aidButton('start','Show available help')
 if(opened&&item(chosen,indication).ref==null&&aidMode!=='prepare')return medicineHelp('start')
 if(aidMode==='prepare')return followHelp()
 if(opened)return medicineHelp(aidMode)
 if(aidMode==='brief'||active==='Overview'&&aidMode==='start')return briefing()
 if(active==='Followups')return followHelp()
 if(active==='History')return '<h3>What changed?</h3><p>Decisions recorded: '+decisions.length+'<br>Follow-up updates: '+activity.length+'<br>Reviewed drafts: '+reviewedNotes.length+'</p>'+ (decisions.length?'<div class="aBlock"><b>Latest decision</b><p>'+esc(decisions[0].subject)+' · '+labels[decisions[0].pick]+'</p></div>':'')+decisions.filter(d=>d.key===keyFor(Number(d.key.split('-')[0]))).map(d=>aidButton('revisit'+d.key.split('-')[0],'Open '+d.subject)).join('')+aidButton('brief','Show patient briefing')
 if(active==='Lab'||active==='Genes')return '<h3>What’s missing?</h3><p>The lab report has no test result for celecoxib. Omeprazole has a result, but the guidance still needs verification.</p><p>Both decisions remain on hold.</p>'+aidButton('test','View celecoxib hold')+aidButton('verification','View omeprazole hold')
 return '<h3>Find a medication</h3><p>Search the list by name. Open a medicine to see its guidance and ask about the result.</p>'+aidButton('brief','Show patient briefing')+aidButton('coverage','See test coverage')
}
function renderAid(){
 if(!canFollow()||aid.hidden)return
 const context=target?meds[target.i]+' · Follow-up':aidMode==='prepare'?'Follow-ups':opened?subject():sections[active][1]
 const draftMode=['note','counsel'].includes(aidMode)&&canDraft()&&!reviewedNotes.some(x=>x.key===selectedKey()+aidMode)
 aid.innerHTML='<div class="aTop"><h2 id="aidTitle" tabindex="-1">'+ico('MessagesSquare')+'Ask Telesphoros</h2><button class="icon" id="closeAid" aria-label="Close assistant">'+ico('X')+'</button></div>'+
 '<div class="aScope">Simulated AI · '+esc(context)+'</div><section id="aBody" aria-label="Assistant response">'+
 (aidMode!=='start'&&aidMode!=='unsupported'?'<button class="aBack" data-action="start">'+ico('ArrowLeft')+'Back to suggestions</button>':'')+contentForAid()+'</section>'+
 (draftMode?'':'<form id="askForm"><div><input id="askInput" autocomplete="off" aria-label="Ask about this page" placeholder="Ask about this page" maxlength="160"><button class="icon" aria-label="Ask question">'+ico('ArrowUp')+'</button></div><p class="aMeta">Preset answers only. Use synthetic data.</p></form>')
 $('closeAid').onclick=()=>closeAid()
 aid.querySelectorAll('[data-action]').forEach(b=>b.onclick=()=>actAid(b.dataset.action))
 if($('askForm'))$('askForm').onsubmit=e=>{
 e.preventDefault()
 const q=$('askInput').value.trim().toLowerCase()
 if(!q)return
 const type=/dose|prescri|switch|change|recommend|should|safe|diagnos|treat|stop|start|ignore|override/.test(q)?'unsupported':
 /follow|reminder|overdue/.test(q)?'prepare':
 /history|past decision/.test(q)?'history':
 /lab|test coverage/.test(q)?'coverage':
 opened&&/note|draft|document/.test(q)?'note':
 opened&&/evidence|source|guideline/.test(q)?'evidence':
 opened&&/why|explain|hold|result/.test(q)?'explain':
 !opened&&/brief|summary|summar|overview/.test(q)?'brief':'unsupported'
 actAid(type)
 }
 if($('saveDraft')){
 const key=selectedKey()+aidMode,body=$('draftBody'),confirm=$('reviewed'),save=$('saveDraft')
 const validate=()=>{save.disabled=!confirm.checked||!body.value.trim()}
 body.oninput=()=>{noteBuffers.set(key,body.value);confirm.checked=false;validate()}
 confirm.onchange=validate
 save.onclick=()=>{
 if(!canDraft()||key!==selectedKey()+aidMode||!confirm.checked||!body.value.trim()||reviewedNotes.some(x=>x.key===key))return
 const ev=evidence[item(chosen,indication).ref]
 reviewedNotes.unshift({key,subject:subject()+' · '+(aidMode==='note'?'Clinical note':'Patient explanation')+' · Reviewed AI draft',text:body.value.trim()+' · Source: '+ev.table+', '+ev.row+' · '+ev.version})
 noteBuffers.delete(key);renderAid();$('announce').textContent='Reviewed draft saved to demo history.';$('aidTitle').focus({preventScroll:true})
 }
 }
 $('aBody').scrollTop=0
}
function actAid(action){
 if(!canFollow())return
 const tabs={history:'History',follow:'Followups',coverage:'Genes',all:'Medications'}
 if(Object.hasOwn(tabs,action))return leaveAid(()=>go(tabs[action]))
 if(action==='entry'&&target){const t=target;return leaveAid(()=>showEntry(t))}
 if(['test','verification','review'].includes(action)){
 const i=action==='test'?2:action==='verification'?3:groups().pending[0]
 if(i!=null)leaveAid(()=>openMed(i))
 return
 }
 if(action.startsWith('revisit'))return leaveAid(()=>openMed(Number(action.slice(7))))
 if(action.startsWith('task'))return requestAid('prepare',tasks[Number(action.slice(4))])
 requestAid(action)
}
draw()
