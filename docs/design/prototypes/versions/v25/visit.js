// Offline visit drafts belong to one open dialog. Only confirmed events enter reports.
const visitItems=[
 ['response','Treatment response','How do you feel compared with your last visit?',[
  ['improved','Improved','Better'],['unchanged','Unchanged','The same'],['worsened','Worsened','Worse'],['not-assessed','Not assessed','Unsure']]],
 ['symptoms','Adverse symptoms','Have you noticed any new or worse symptoms?',[
  ['reported','Symptoms reported','Yes'],['none-reported','No symptoms reported','No'],['not-assessed','Not assessed','Unsure']]],
 ['adherence','Medication taking','Are you taking this medicine now?',[
  ['taking-reported','Reported taking','Yes'],['not-taking-reported','Reported not taking','No'],['not-assessed','Not assessed','Unsure']]]
]
const visitTemplates={
 Metformin:[['a1c','A1c','%']],
 Amlodipine:[['systolic','Systolic','mmHg'],['diastolic','Diastolic','mmHg']],
 Losartan:[['systolic','Systolic','mmHg'],['diastolic','Diastolic','mmHg']],
 Atorvastatin:[['ldl','LDL cholesterol','mg/dL']],
 Pravastatin:[['ldl','LDL cholesterol','mg/dL']],
 Simvastatin:[['ldl','LDL cholesterol','mg/dL']],
 Levothyroxine:[['tsh','TSH','mIU/L']]
}
function visitSelect(id,label,options,required=false){
 return '<label>'+label+'<span class="select"><select id="'+id+'" '+(required?'required':'')+'>'+options.map(o=>'<option value="'+esc(o)+'">'+esc(o||'Choose a plan')+'</option>').join('')+'</select>'+ico('ChevronDown')+'</span></label>'
}
const summaryLine=(name,value)=>'<div class="summaryLine"><span>'+esc(name)+'</span><strong>'+esc(value)+'</strong></div>'
const answerText=(item,code)=>item[3].find(option=>option[0]===code)?.[1]||'Not assessed'
function reviewLines(answers){
 return visitItems.map(q=>summaryLine(q[1],answerText(q,answers[q[0]]))).join('')
}
function visitFrame(t,step,body){
 const steps=['Review','Assess','Measure','Confirm']
 const bar=step<0?'':'<ol class="stepBar">'+steps.map((s,i)=>'<li '+(i===step?'aria-current="step"':i<step?'class="done"':'')+'>'+s+'</li>').join('')+'</ol>'
 modal(followName(t)+' follow-up','<div class="visitFlow"><p class="flowMeta">'+esc(patient.name)+' / '+fmt(today)+'</p>'+bar+'<div class="flowBody">'+body+'</div></div>')
 dialog.scrollTop=0
 $('dialogTitle').tabIndex=-1
 $('dialogTitle').focus({preventScroll:true})
}
function historyPanel(t){
 if(!t.events?.length)return t.result?'<h3>Last assessment</h3><p>'+esc(t.result)+'</p>':''
 const scores=t.events.map(v=>v.measurements.find(m=>m.code==='symptom-rating')?.value)
 const trend=t.baseline!=null&&scores.some(n=>n!=null)?'<div class="scoreTrend"><h3>Symptom score out of 10</h3>'+[t.baseline,...scores].map((n,i)=>'<div><span>'+(i?'Visit '+i:'Baseline')+'</span><span class="scale"><i style="width:'+(n||0)*10+'%"></i></span><strong>'+(n??'Unknown')+'</strong></div>').join('')+'</div>':''
 return '<div><h3>Last assessment</h3><p>'+esc(t.result)+'</p></div>'+trend+'<details id="timeline"><summary>'+ico('History')+'Visit history ('+t.events.length+')'+ico('ChevronDown')+'</summary>'+
 t.events.slice().reverse().map((v,i)=>'<article class="visitEvent"><h3>Visit '+v.version+' / '+fmt(v.assessment.date)+'</h3>'+
 reviewLines(v.assessment)+v.measurements.filter(m=>m.value!=null).map(m=>summaryLine(m.label,m.value+' '+m.unit)).join('')+
 (v.details?.symptom?summaryLine('Reported symptom',v.details.symptom.type+' / '+v.details.symptom.severity):'')+
 summaryLine('Next step',v.next?fmt(v.next.date):'Completed')+
 (role==='Clinician'?'<details '+(!i?'id="structured"':'')+'><summary>Structured record '+ico('ChevronDown')+'</summary><pre '+(!i?'id="eventPreview"':'')+'>'+esc(JSON.stringify(v,null,2))+'</pre></details>':'')+'</article>').join('')+'</details>'
}
function showEntry(t,draft){
 if(!canFollow())return
 const decision=t.key&&decisions.find(d=>d.key===t.key),write=t.due&&role==='Clinician'
 const pending=t.pending
 visitFrame(t,write?0:-1,'<div class="goal"><strong class="'+colorState(t)+'">'+dueState(t)+' / '+fmt(t.due||t.closed)+'</strong><h3>'+esc(t.goal)+'</h3><p>Assigned to '+(t.owner==='You'?'you':t.owner)+'</p></div>'+
 (t.care?summaryLine('Proposed change',t.care.original+' → '+t.care.drug)+summaryLine('Clinical note',t.care.clinical)+summaryLine('Rationale',t.care.rationale):'')+
 (decision?summaryLine('Linked decision',decision.subject+' / '+labels[decision.pick]):'')+
 (t.baseline!=null?summaryLine('Baseline symptom score',t.baseline+'/10 on '+fmt(t.baselineDay)):'')+
 (pending?'<section class="goal"><h3>Patient answers</h3><p>Awaiting review</p>'+reviewLines(pending.answers)+'</section>':'')+
 historyPanel(t)+(t.changes?.length?'<details><summary>Activity and notes '+ico('ChevronDown')+'</summary>'+t.changes.map(s=>'<p>'+esc(s)+'</p>').join('')+'</details>':'')+
 (t.care&&role==='Clinician'?'<button class="outline" id="reopen25">Care plan and handout '+ico('FileText')+'</button>':'')+
 (write&&!pending?'<button class="outline previewForm" id="questionnaire">'+ico('ClipboardList')+'Try patient check-in</button>':'')+
 '<div class="flowLinks">'+(t.due?'<button class="text" id="prep">'+ico('MessageCircleQuestion')+'Prepare questions</button>':'')+'<button class="text" id="toMed">'+(t.care?'View original medication':'View medication')+' '+ico('ArrowRight')+'</button></div>'+
 (write?'<div class="flowActions"><button id="move">Reschedule</button><button class="primary" id="'+(pending?'useAnswers':'document')+'">'+(pending?'Review answers':'Assess now')+ico('ArrowRight')+'</button></div>':''))
 if($('reopen25'))$('reopen25').onclick=()=>{
  if(role==='Clinician'&&tasks.includes(t)&&window.intakeUI.plan(t,patient)){dialog.close();returnHome()}
 }
 if($('prep'))$('prep').onclick=()=>{dialog.close();requestAid('prepare',t)}
 $('toMed').onclick=()=>{dialog.close();active='Followups';openMed(t.i)}
 if(!write)return
 $('move').onclick=()=>{dialog.close();editFollow('move',t)}
 if($('questionnaire'))$('questionnaire').onclick=()=>patientCheck(t)
 $(pending?'useAnswers':'document').onclick=()=>assessVisit(t,draft||{revision:t.revision||0,answers:{...pending?.answers},fields:{}})
}
function answerGroups(prefix,answers={}){
 const patientSide=prefix==='pr'
 return visitItems.map(([key,title,question,opts])=>'<fieldset class="visitChoice"><legend>'+(patientSide?question:title)+'</legend><div class="optionGrid">'+
 opts.map(([value,label,plain],i)=>'<label class="opt" id="'+prefix+'-'+key+'-'+i+'"><input type="radio" name="'+key+'" value="'+value+'" '+(patientSide?'required ':'')+(answers[key]===value?'checked':'')+'><span>'+(patientSide?plain:label)+'</span></label>').join('')+'</div></fieldset>').join('')
}
const readAnswers=()=>Object.fromEntries(visitItems.map(([key])=>[key,dialog.querySelector('input[name="'+key+'"]:checked')?.value||'not-assessed']))
function patientCheck(t){
 if(!t.due||t.pending||role!=='Clinician')return
 modal('Your '+followName(t)+' check-in','<form class="visitFlow" id="patientCheck"><p class="flowMeta">Patient preview / Synthetic answers only</p><div class="flowBody">'+answerGroups('pr')+
 '<p class="flowMeta">Your clinician reviews these answers. This demo sends nothing.</p><div class="flowActions"><button id="flowBack" type="button">Back</button><button class="primary" id="sendAnswers">Submit for review</button></div></div></form>')
 dialog.scrollTop=0
 $('flowBack').onclick=()=>showEntry(t)
 $('patientCheck').onsubmit=e=>{
  e.preventDefault()
  if(t.pending||!tasks.includes(t)||!t.due||role!=='Clinician')return
  t.pending=Object.freeze({date:today,template:'patient-check-in',version:1,answers:Object.freeze(readAnswers()),responses:visitItems.map(q=>q[3].find(o=>o[0]===readAnswers()[q[0]])[2])})
  followups();showEntry(t)
 }
}
const visitActions=(id,name)=>'<div class="flowActions"><button type="button" id="flowBack">'+ico('ChevronLeft')+'Back</button><button class="primary" id="'+id+'">'+name+(id==='saveFollow'?ico('Check'):ico('ArrowRight'))+'</button></div>'
function assessVisit(t,d){
 visitFrame(t,1,'<form id="assessForm"><p class="flowMeta">'+(t.pending?'Patient answers shown. Changes are attributed to the clinician.':'Unanswered items will be marked “Not assessed”.')+'</p>'+answerGroups('as',d.answers)+visitActions('toMeasure','Add details').replace('<button class="primary"','<button id="skipMeasure" type="button">Skip details</button><button class="primary"')+'</form>')
 $('flowBack').onclick=()=>{d.answers=readAnswers();showEntry(t,d)}
 const setQuick=()=>{
  const a=readAnswers()
  $('skipMeasure').hidden=!!d.measured||a.symptoms!=='none-reported'||a.adherence!=='taking-reported'||!['improved','unchanged'].includes(a.response)
 }
 $('assessForm').onchange=setQuick;setQuick()
 $('skipMeasure').onclick=()=>{
  d.answers=readAnswers()
  Object.assign(d.fields,{implementation:'Not assessed',visit:'Not assessed',source:'Clinician assessed'})
  d.quick=true
  confirmVisit(t,d)
 }
 $('assessForm').onsubmit=e=>{
  e.preventDefault()
  d.answers=readAnswers()
  d.quick=false;measureVisit(t,d)
 }
}
function restoreFields(form,values){
 for(const el of form.elements)if(el.id in values)el.value=values[el.id]
}
function readFields(form,d){
 for(const el of form.elements)if(el.id&&el.tagName!=='BUTTON')d.fields[el.id]=el.value
}
function measureVisit(t,d){
 const metrics=visitTemplates[followName(t)]||[],paired=metrics.length===2
 const sx=d.answers.symptoms==='reported',stopped=d.answers.adherence==='not-taking-reported'
 const metricForm=metrics.map(([key,label,unit],i)=>'<label>'+label+' ('+unit+')<input type="number" min="0" '+(key==='a1c'?'max="100" ':'')+'step="any" id="m'+i+'" placeholder="Unknown"></label>').join('')
 visitFrame(t,2,'<form id="measureForm"><h3>What else is known?</h3><p class="flowMeta">Optional details for this visit. Leave unknown values blank.</p>'+
 (sx?'<div class="pair">'+visitSelect('symptomType','Reported symptom',['Not recorded','Nausea','Diarrhea','Muscle pain','Dizziness','Fatigue','Swelling','Bleeding','Bruising','Breathlessness','Other'])+visitSelect('severity','Severity',['Not assessed','Mild','Moderate','Severe'])+'</div>':'')+
 (stopped?visitSelect('stopped','Reason for not taking',['Not recorded','Symptoms','Cost','Access','Forgot','Clinician instruction','Other']):'')+
 (t.i===12?visitSelect('appointment','Lab appointment',['Not assessed','Scheduled','Completed','Pending','Cancelled']):'')+
 (metrics.length?'<div class="pair">'+metricForm+(paired?'':'<label>Measured on<input id="observedOn" type="date" max="'+today+'"></label>')+'</div>'+
 '<div class="pair">'+(paired?'<label>Measured on<input id="observedOn" type="date" max="'+today+'"></label>':'')+
 visitSelect('metricSource','Measurement source',['Not recorded','Lab report','Home log','Patient report','Clinic record'])+
 (!paired?visitSelect('missing','If unavailable',['Not assessed','Pending result','Unavailable','Declined']):'')+'</div>':'')+
 repeatForm(t)+'<details id="additional"><summary>Source, implementation and utilization '+ico('ChevronDown')+'</summary><div class="pair">'+
 (t.pending?'':visitSelect('source','Assessment source',['Clinician assessed','Patient reported']))+
 visitSelect('implementation','Plan implemented',['Not assessed','Implemented','Not implemented'])+
 visitSelect('visit','Healthcare use',['Not assessed','No visit','Emergency visit','Hospital admission','Outpatient visit'])+
 '<label>Documented cost (USD)<input type="number" step="0.01" min="0" max="9999999" id="cost" placeholder="Unknown"></label></div></details>'+
 visitActions('toConfirm','Review visit')+'</form>')
 d.measured=true
 const f=$('measureForm')
 restoreFields(f,d.fields)
 const update=()=>{
  if(paired){$('m1').required=!!$('m0').value;$('m0').required=!!$('m1').value}
  if(metrics.length){
   const present=!!$('m0').value
   if($('missing'))$('missing').closest('label').hidden=present
   $('observedOn').closest('label').hidden=!present
   $('metricSource').closest('label').hidden=!present
   $('observedOn').disabled=!present
  }
 }
 f.oninput=update;update()
 $('flowBack').onclick=()=>{readFields(f,d);assessVisit(t,d)}
 f.onsubmit=e=>{e.preventDefault();readFields(f,d);confirmVisit(t,d)}
}
const visitNumber=v=>v==null||v===''?null:Number(v)
function makeVisit(t,d){
 const f=d.fields,drug=followName(t),submission=t.pending||null,version=(t.events?.length||0)+1
 const sources=Object.fromEntries(visitItems.map(([key])=>[key,submission?
 (submission.answers[key]===d.answers[key]?'patient-reported':'clinician-assessed'):
 f.source==='Patient reported'?'patient-reported':'clinician-assessed']))
 const source=new Set(Object.values(sources)).size>1?'mixed':sources.response
 const srcMap={'mixed':'Mixed sources','patient-reported':'Patient reported','clinician-assessed':'Clinician assessed'}
 const decision=t.key&&decisions.find(d=>d.key===t.key)
 const guideline=decision&&evidence[item(t.i,Number(t.key.split('-')[1])).ref]
 const measurements=(visitTemplates[drug]||[]).map(([code,label,unit],i)=>{
  const value=visitNumber(f['m'+i])
  return {code,label,unit,value,missing:value===null?f.missing||'Not assessed':null,
   observedOn:value===null?null:f.observedOn||null,source:value===null?null:f.metricSource}
 })
 const baseline=t.baseline??null,score=visitNumber(f.repeatScore)
 if(baseline!==null)measurements.push({code:'symptom-rating',label:'Symptom score',unit:'points',scale:[0,10],baseline,baselineDay:t.baselineDay,
  value:score,missing:score===null?'Not assessed':null,observedOn:score===null?null:today,source:score===null?null:'clinician-assessed'})
 const details={implementation:f.implementation,visit:f.visit,cost:visitNumber(f.cost),currency:'USD',labBooking:f.appointment||null,
  symptom:d.answers.symptoms==='reported'?{type:f.symptomType,severity:f.severity}:null,
  reasonNotTaking:d.answers.adherence==='not-taking-reported'?f.stopped:null}
 const assessment={date:today,timezone:'America/Puerto_Rico',...d.answers,source}
 const context=t.care?{drug,choice:'Proposed alternative',gene:t.care.gene,guidelineVersion:'CPIC 2022'}:{drug,choice:decision?labels[decision.pick]:'Unlinked',gene:guideline?.gene||'Unlinked',guidelineVersion:guideline?.version||null}
 return {template:visitTemplates[drug]?drug.toLowerCase():'medication-review',templateVersion:1,version,context,
  assessment,sourceLabel:srcMap[source],sources,patientSubmission:submission,measurements,details,permission:'Care only',
  next:f.plan==='Schedule next follow-up'?{date:f.fdate,timezone:assessment.timezone,assignee:f.owner}:null}
}
function confirmVisit(t,d){
 const v=makeVisit(t,d),details=v.details
 const extra=[['Reported symptom',details.symptom?.type],['Severity',details.symptom?.severity],['Reason',details.reasonNotTaking],['Appointment',details.labBooking],
 ['Implementation',details.implementation],['Healthcare use',details.visit],['Cost',details.cost===null?null:money(details.cost)]].filter(([,value])=>value&&value!=='Not assessed')
 visitFrame(t,3,'<form id="confirmForm"><h3>Review and save</h3>'+reviewLines(v.assessment)+summaryLine('Assessment source',v.sourceLabel)+
 v.measurements.filter(m=>m.value!==null).map(m=>summaryLine(m.label,m.value+' '+m.unit+(m.observedOn?' on '+fmt(m.observedOn):''))).join('')+
 extra.map(([name,value])=>summaryLine(name,value)).join('')+
 (v.patientSubmission?'<details><summary>Original patient answers '+ico('ChevronDown')+'</summary>'+reviewLines(v.patientSubmission.answers)+'</details>':'')+
 visitSelect('plan','Next step',['','Schedule next follow-up','No further follow-up needed'],true)+
 '<div id="dateBlock"><div class="pair"><label>Follow-up date<input type="date" id="fdate" min="'+today+'" required></label>'+visitSelect('owner','Responsible clinician',['You','Demo clinician B'])+'</div>'+
 '<div class="quick">'+[7,14,30].map(n=>'<button type="button" data-days="'+n+'">In '+n+' days</button>').join('')+'</div></div>'+
 '<label>Additional note (optional)<textarea id="fnote" rows="2" maxlength="650" placeholder="Use synthetic details only"></textarea></label>'+
 '<p class="flowMeta" id="flowMessage" role="status">Synthetic visit. Saved in this tab until reload.</p>'+visitActions('saveFollow','Save follow-up')+'</form>')
 const f=$('confirmForm')
 $('owner').value=t.owner
 restoreFields(f,d.fields)
 const sync=()=>{$('dateBlock').hidden=$('plan').selectedIndex!==1;$('fdate').disabled=$('dateBlock').hidden}
 $('plan').onchange=sync;sync()
 f.querySelectorAll('[data-days]').forEach(b=>b.onclick=()=>{$('fdate').value=datePlus(Number(b.dataset.days));$('fdate').focus()})
 $('flowBack').onclick=()=>{readFields(f,d);d.quick?assessVisit(t,d):measureVisit(t,d)}
 f.onsubmit=e=>{
  e.preventDefault()
  if(!tasks.includes(t)||!t.due||role!=='Clinician'||d.revision!==(t.revision||0)){
   $('flowMessage').textContent='This follow-up changed. Reopen it to review the current visit.'
   return
  }
  readFields(f,d)
  const event=makeVisit(t,d),r=event.assessment
  const values=Object.fromEntries(visitItems.map(q=>[q[0],answerText(q,r[q[0]])]))
  const note=[...Object.values(values),event.sourceLabel,d.fields.fnote.trim()].filter(Boolean).join('. ')
  t.threadRef??=crypto.randomUUID()
  ;(t.events??=[]).push(event)
  observations.push({...event.context,...values,day:today,thread:t.threadRef,baseline:t.baseline??null,
   baselineDay:t.baselineDay??null,score:visitNumber(d.fields.repeatScore),source:event.sourceLabel,
   implementation:event.details.implementation,visit:event.details.visit,cost:event.details.cost,permission:event.permission,
   metrics:event.measurements.map(m=>({code:m.code,label:m.label,recorded:m.value!==null,dated:!!m.observedOn,knownSource:!!m.source&&m.source!=='Not recorded'}))})
  delete t.pending
  finishReminder(t,note,event.next?.date||null,event.next?.assignee,'document')
 }
}
function sessionOutcomes(rows){
 const added=rows.filter(x=>x.thread)
 if(!added.length)return ''
 const n=new Set(added.map(x=>x.thread)).size,metrics=added.flatMap(x=>x.metrics)
 const coverage=[...new Set(metrics.map(x=>x.code))].map(code=>{
  const group=metrics.filter(x=>x.code===code)
  return dataBar(group[0].label,group.filter(x=>x.recorded).length,group.length)
 }).join('')
 return adPanel('Visit coverage this session',adHint(added.length+' '+(added.length===1?'assessment':'assessments')+' / '+n+' '+(n===1?'thread':'threads')+' / Sample excluded')+
 coverage+(metrics.length?dataBar('Value, date and source',metrics.filter(x=>x.recorded&&x.dated&&x.knownSource).length,metrics.length):''))
}
