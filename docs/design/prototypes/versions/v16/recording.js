// Only structured synthetic observations enter the reporting demo. No note text or patient identifiers.
const observations=[]
const requestedFields=select=>'<details id="additional"><summary>Adherence, source and utilization '+ico('ChevronDown')+'</summary><div class="pair">'+
 select('adherence','Medication taking',['Not assessed','Reported taking','Reported not taking'])+
 select('source','Source',['Not recorded','Clinician assessed','Patient reported'])+
 select('implementation','Plan implemented',['Not assessed','Implemented','Not implemented'])+
 select('visit','Healthcare use',['Not assessed','No visit','Emergency visit','Hospital admission','Outpatient visit'])+
 '</div><label>Documented cost in USD (optional)<input type="number" step="0.01" min="0" max="9999999" id="cost" placeholder="Unknown"></label><p class="small">Use one follow-up interval per assessment. Leave unknown costs blank.</p></details>'
function saveObservation(t){
 const value=id=>$(id).value
 const decision=decisions.find(d=>d.key===t.key)
 const r={baseline:t.baseline??null,score:optionalScore('repeatScore'),baselineDay:t.baselineDay??null,day:today,drug:meds[t.i],gene:decision?evidence[item(t.i,Number(t.key.split('-')[1])).ref]?.gene||'Unlinked':'Unlinked',
 response:value('response'),symptoms:value('symptoms'),adherence:value('adherence'),source:value('source'),implementation:value('implementation'),visit:value('visit'),
 cost:value('cost')===''?null:Number(value('cost')),choice:decision?labels[decision.pick]:'Unlinked',permission:'Care only'}
 observations.push(r)
 return ['Response '+r.response,'Symptoms '+r.symptoms,'Medication taking '+r.adherence,'Source '+r.source,'Plan '+r.implementation,'Utilization '+r.visit,r.cost===null?'Cost unknown':money(r.cost),r.score===null?null:'Symptom score '+r.score+'/10'].filter(Boolean).join('. ')
}

// A case keeps its original optional baseline across repeat visits.
// Report only paired scores. Unknown responses are never interpreted as a zero.
function severityInput(id,label){
 return '<label>'+label+'<input id="'+id+'" type="number" min="0" max="10" step="1" placeholder="Not assessed"></label>'
}
function baselineForm(){
 return '<details class="comparisonMeasure"><summary>Baseline symptom score (optional) '+ico('ChevronDown')+'</summary>'+severityInput('baseline','At scheduling, from 0 (none) to 10 (worst)')+'</details>'
}
function repeatForm(t){
 const baseline=t.baseline
 if(baseline==null)return ''
 return '<details class="comparisonMeasure"><summary>Compare with baseline '+ico('ChevronDown')+'</summary><p>Baseline '+baseline+'/10 on '+fmt(t.baselineDay)+'. Rate the same symptom using the same scale.</p>'+severityInput('repeatScore','Today, from 0 (none) to 10 (worst)')+'</details>'
}
function optionalScore(id){const v=$(id)?.value;return v?Number(v):null}
