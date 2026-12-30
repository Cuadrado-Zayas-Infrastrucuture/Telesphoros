// Only structured synthetic observations enter the reporting demo. No note text or patient identifiers.
const observations=[]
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
