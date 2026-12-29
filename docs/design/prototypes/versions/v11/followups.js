// All dates are relative to the synthetic encounter, not the computer clock.
const today='2026-12-28'
const datePlus=n=>new Date(Date.parse(today)+86400000*n).toISOString().slice(0,10)
const fmt=d=>new Date(d+'T12:00:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'})
const canFollow=()=>['Clinician','Reviewer'].includes(role)
let activity=[]
let followFilter='open'
let tasks=[
 {i:14,due:datePlus(-2),goal:'Check how the patient is tolerating treatment.',owner:'You'},
 {i:4,due:today,goal:'Review the home blood pressure log.',owner:'You'},
 {i:12,due:datePlus(7),goal:'Confirm the next lab appointment.',owner:'Demo clinician B'},
 {i:7,due:null,closed:datePlus(-6),goal:'Confirm the medication list.',owner:'You',result:'Patient confirmed the medication list.'}
]
function unscheduled(){return decisions.filter(d=>d.pick===2&&!tasks.some(t=>t.key===d.key))}
function linkStatus(d){
 const t=tasks.find(t=>t.key===d.key)
 return t?(t.due?' · Follow-up due '+fmt(t.due):' · Follow-up completed'):d.pick===2?' · No reminder scheduled':''
}
const dueState=t=>!t.due?'Completed':t.due<today?'Overdue':t.due===today?'Due today':'Upcoming'
const colorState=t=>!t.due?'good':t.due<today?'red':t.due===today?'amber':'neutral'
function followSummary(){
 if(!canFollow())return ''
 const texts=[['Overdue','overdue'],['Due today','due today'],['Upcoming','upcoming']].map(([k,label])=>[tasks.filter(t=>dueState(t)===k).length,label])
 const un=unscheduled().length
 if(un)texts.push([un,'without a date'])
 return '<section class="panel summaryBar"><div class="df">'+ico('CalendarDays')+'<div><h2>Follow-ups</h2><p>'+ (texts.filter(([n])=>n).map(([n,label])=>label==='overdue'?'<strong class="red">'+n+' '+label+'</strong>':n+' '+label).join(' · ')||'No open follow-ups')+'</p></div></div><button class="icon" id="dueLink" title="View follow-ups" aria-label="View follow-ups">'+ico('ArrowRight')+'</button></section>'
}
function followups(message=''){
 syncAid()
 if(!canFollow())return
 const pending=unscheduled(),writer=role==='Clinician'
 const open=tasks.filter(t=>t.due).sort((a,b)=>a.due.localeCompare(b.due))
 const finished=tasks.filter(t=>!t.due).sort((a,b)=>b.closed.localeCompare(a.closed))
 const list=followFilter==='open'?open:finished
 const row=t=>{
 const k=tasks.indexOf(t),name=meds[t.i],section=dueState(t)
 return '<div class="frow"><div class="when"><strong class="'+colorState(t)+'">'+section+'</strong><span>'+fmt(t.due||t.closed)+'</span></div><div class="fbody"><h3>'+name+'</h3><p>'+esc(t.goal)+'</p><small>Assigned to '+(t.owner==='You'?'you':t.owner)+'</small></div><button class="outline" id="open'+k+'" data-entry="'+k+'" aria-label="Open '+name+' follow-up">Open '+ico('ChevronRight')+'</button></div>'
 }
 const unrows=pending.map(d=>'<div class="frow"><div class="when amber"><strong>Needs a date</strong></div><div class="fbody"><h3>'+esc(d.subject)+'</h3><p>Decision recorded. No reminder scheduled.</p></div>'+(writer?'<button class="outline" data-pending="'+decisions.indexOf(d)+'">Schedule</button>':'')+'</div>').join('')
 $('content').innerHTML='<section class="panel follow"><div class="fhead"><div><h2>Follow-ups</h2><p>Demo date · '+fmt(today)+' · Puerto Rico time</p></div>'+(writer?'<button class="primary" id="addFollow">'+ico('CalendarPlus')+'Schedule follow-up</button>':'<span>Read-only view</span>')+'</div>'+
 (message?'<p class="notice good" role="status">'+esc(message)+'</p>':'')+
 '<div class="fnav" role="group" aria-label="Follow-up status"><button id="openFilter" aria-pressed="'+(followFilter==='open')+'">Open ('+(open.length+pending.length)+')</button><button id="closedFilter" aria-pressed="'+(followFilter==='closed')+'">Completed ('+finished.length+')</button></div>'+
 (followFilter==='open'?unrows:'')+list.map(row).join('')+
 (!list.length&&!(followFilter==='open'&&pending.length)?'<p class="empty">No '+(followFilter==='open'?'open':'completed')+' follow-ups.</p>':'')+
 '</section><p class="fhelp">'+ico('Info')+'<span>Reminders stay in this sketch. Reloading resets the demo. No messages are sent.</span></p>'
 for(const [btn,name] of [['openFilter','open'],['closedFilter','closed']])$(btn).onclick=()=>{followFilter=name;followups();$(btn).focus()}
 if(writer)$('addFollow').onclick=()=>editFollow('new')
 document.querySelectorAll('[data-pending]').forEach(b=>b.onclick=()=>editFollow('new',null,decisions[+b.dataset.pending]))
 document.querySelectorAll('[data-entry]').forEach(b=>b.onclick=()=>showEntry(tasks[+b.dataset.entry]))
}
function showEntry(t){
 if(!canFollow())return
 const d=decisions.find(d=>d.key===t.key),write=t.due&&role==='Clinician'
 modal(meds[t.i]+' follow-up','<div class="finfo"><strong class="'+colorState(t)+'">'+dueState(t)+'</strong> · '+fmt(t.due||t.closed)+' · '+t.owner+
 '<h3>Reason for follow-up</h3><p>'+esc(t.goal)+'</p>'+(d?'<p>Linked decision · '+esc(d.subject)+' · '+labels[d.pick]+'</p>':'')+
 (t.result?'<h3>Last assessment</h3><p>'+esc(t.result)+'</p>':'')+(t.changes?.length?'<details><summary>Follow-up history '+ico('ChevronDown')+'</summary>'+t.changes.map(s=>'<p>'+esc(s)+'</p>').join('')+'</details>':'')+
 (t.due?'<button class="text" id="prep">'+ico('MessageCircleQuestion')+'Prepare questions</button> &nbsp; ':'')+'<button class="text" id="toMed">View medication '+ico('ArrowRight')+'</button></div>'+
 (write?'<div class="actions after"><button class="outline" id="move">Reschedule</button><button class="primary" id="document">Document follow-up</button></div>':''))
 if($('prep'))$('prep').onclick=()=>{dialog.close();requestAid('prepare',t)}
 $('toMed').onclick=()=>{dialog.close();active='Followups';openMed(t.i)}
 if(write){
 $('move').onclick=()=>{dialog.close();editFollow('move',t)}
 $('document').onclick=()=>{dialog.close();editFollow('document',t)}
 }
}
function editFollow(mode,t=null,d=null){
 if(role!=='Clinician')return
 const documenting=mode==='document',moving=mode==='move',title=documenting?'Document follow-up':moving?'Reschedule follow-up':'Schedule follow-up'
 const select=(id,label,values,required=false)=>'<label>'+label+'<span class="select"><select id="'+id+'" '+(required?'required':'')+'>'+values.map(v=>'<option value="'+esc(v)+'">'+esc(v||'Choose a plan')+'</option>').join('')+'</select>'+ico('ChevronDown')+'</span></label>'
 const options=meds.map((m,i)=>!d||i===Number(d.key.split('-')[0])?'<option value="'+i+'">'+m+'</option>':'').join('')
 const med=t?'<strong>'+meds[t.i]+' · '+esc(t.goal)+'</strong>':'<label>Recorded medication<span class="select"><select required id="fmed"><option value="">Choose a medication</option>'+options+'</select>'+ico('ChevronDown')+'</span></label>'
 const assessment='<div class="pair">'+select('response','Treatment response',['Not assessed','Improved','Unchanged','Worsened'])+select('symptoms','Adverse symptoms',['Not assessed','Symptoms reported','No symptoms reported'])+'</div><details><summary>Adherence and source '+ico('ChevronDown')+'</summary><div class="pair">'+select('adherence','Medication taking',['Not assessed','Reported taking','Reported not taking'])+select('source','Source',['Clinician assessed','Patient reported'])+'</div></details>'
 modal(title,'<form id="followForm" autocomplete="off"><p class="small">'+esc(demoPatientName)+' · Demo date '+fmt(today)+' · Puerto Rico time</p>'+
 (d?'<div class="linked">Decision recorded · '+esc(d.subject)+'<br>Save this step to create the reminder.</div>':'')+med+(documenting?assessment:'')+
 '<label>'+(documenting?'Follow-up note':moving?'Reason for rescheduling':'Reason or treatment goal')+'<textarea id="fnote" required maxlength="1000" placeholder="Use synthetic details only"></textarea></label>'+
 (documenting?select('plan','Next step',['','Schedule next follow-up','No further follow-up needed'],true):'')+
 '<div id="dateBlock"><div class="pair"><label>Follow-up date<input type="date" id="fdate" min="'+today+'" required></label>'+select('owner','Responsible clinician',['You','Demo clinician B'])+'</div>'+
 '<div class="quick">'+[7,14,30].map(n=>'<button type="button" data-days="'+n+'">In '+n+' days</button>').join('')+'</div></div>'+
 '<p class="small">This is a demo. No reminders leave this page.</p><div class="actions"><button type="button" id="cancelFollow">Cancel</button><button type="submit" class="primary" id="saveFollow">'+(documenting?'Save follow-up':moving?'Save new date':'Save reminder')+'</button></div></form>')
 if(t)$('owner').value=t.owner
 if(moving&&t.due>=today)$('fdate').value=t.due
 if(documenting){
 const sync=()=>{$('dateBlock').hidden=$('plan').selectedIndex!==1;$('fdate').disabled=$('dateBlock').hidden}
 $('plan').onchange=sync;sync()
 }
 $('cancelFollow').onclick=()=>dialog.close()
 $('fnote').oninput=()=>{$('fnote').setCustomValidity($('fnote').value.trim()?'':'Enter a reason or note.')}
 document.querySelectorAll('[data-days]').forEach(b=>b.onclick=()=>{$('fdate').value=datePlus(Number(b.dataset.days));$('fdate').focus()})
 $('followForm').onsubmit=e=>{
 e.preventDefault()
 if(role!=='Clinician'||!$('fnote').value.trim()||!$('followForm').reportValidity())return
 const note=$('fnote').value.trim(),due=$('fdate').disabled?null:$('fdate').value
 const record=t||{i:Number($('fmed').value),key:d?.key,goal:note}
 if(d&&(record.i!==Number(d.key.split('-')[0])||tasks.some(x=>x.key===d.key)))return
 if(!t)tasks.push(record)
 const previous=record.due
 if(due)record.owner=$('owner').value
 record.due=due
 if(!due)record.closed=today
 if(documenting)record.result=note+' · Response: '+$('response').value+' · Symptoms: '+$('symptoms').value+' · Medication taking: '+$('adherence').value+' · '+$('source').value
 const title=meds[record.i]+' · '+(documenting?'Follow-up documented':moving?'Follow-up rescheduled':'Follow-up scheduled')
 const line=fmt(today)+' · '+(documenting?record.result:note)+(moving?' · Previously '+fmt(previous):'')+(due?' · Due '+fmt(due)+' · '+record.owner:' · No further follow-up')
 activity.unshift({title,line})
 ;(record.changes??=[]).unshift(line)
 dialog.close()
 active='Followups';opened=false;followFilter=due?'open':'closed';draw()
 followups(title+(due?' for '+fmt(due):'')+'.')
 $('open'+tasks.indexOf(record)).focus({preventScroll:true});window.scrollTo(0,0)
 }
}
