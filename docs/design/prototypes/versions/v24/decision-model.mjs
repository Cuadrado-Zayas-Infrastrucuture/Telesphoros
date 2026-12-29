// Closed, synthetic comparisons only. Neither extracted text nor assistant answers enter these gates.
import {canGuide,savePlan} from './review-model.mjs'
const yesNo=[['yes','Yes'],['no','No']]
const review=[['clear','Checked, no concerns'],['flag','Needs review']]
const q=(key,label,options,tip,only)=>({key,label,options,tip,only})
export const questions=[
 [
  q('acs','Acute coronary syndrome within 12 months?',yesNo,'This example covers maintenance treatment after PCI for acute coronary syndrome (ACS). Confirm the event date and indication.'),
  q('bleed','Active pathological bleeding?',yesNo,'Active bleeding, such as a bleeding ulcer, rules out both options.'),
  q('history','Stroke, TIA or brain bleed?',[['none','None'],['tia','Ischemic stroke or TIA only'],['bleed','Any brain bleed']],'TIA means transient ischemic attack. A history of bleeding inside the skull matters even if it was years ago.'),
  q('risk','Bleeding risk and procedure plan',review,'Review bleeding risk, anticoagulants, recent procedures, upcoming surgery including urgent bypass, and the aspirin plan. Resolve concerns with cardiology.'),
  q('weight','Body weight',[['adult','60 kg or more'],['low','Under 60 kg']],'Weight below 60 kg increases bleeding risk with prasugrel. The example withholds its standard dose.','pra'),
  q('ticCheck','Ticagrelor safety review',review,'Check allergy, severe liver impairment and strong CYP3A inhibitors or inducers. Confirm aspirin strategy and simvastatin dose. Review breathlessness and slow heart rate.','tic'),
  q('praCheck','Prasugrel safety review',review,'Check allergy, bleeding risks, aspirin regimen and interactions, including anticoagulants and regular NSAID use.','pra')
 ],[
  q('intensity','Statin intensity needed',[['moderate','Moderate'],['high','High'],['other','Other or unresolved']],'Confirm the cholesterol goal and required LDL reduction. Moderate intensity generally lowers LDL by 30–49%, high by at least 50%.'),
  q('liver','Acute liver failure or decompensated cirrhosis?',yesNo,'These liver conditions are contraindications for both examples.'),
  q('muscle','Unexplained muscle pain or weakness?',yesNo,'Evaluate active symptoms before selecting another statin. A gene result alone cannot diagnose muscle injury.'),
  q('kidney','Kidney function',[['normal','Normal to moderate'],['severe','Severe impairment']],'Verify renal function. Severe impairment changes pravastatin starting doses. Renal impairment raises muscle injury risk.'),
  q('atoCheck','Atorvastatin safety review',review,'Review allergy, pregnancy or lactation, thyroid status, liver tests, interactions including CYP3A4 inhibitors and other lipid medicines, and prior intolerance.','ato'),
  q('pravCheck','Pravastatin safety review',review,'Review allergy, pregnancy or lactation, thyroid status, liver tests and prior intolerance. Check interactions including cyclosporine, gemfibrozil and macrolides.','prav')
 ]
]
export const guides=[
 {current:'Clopidogrel',reason:'This patient may activate too little clopidogrel to prevent clots after a coronary stent.',context:'Coronary stent',headline:'Consider another antiplatelet if appropriate.',source:'https://files.cpicpgx.org/data/guideline/publication/clopidogrel/2022/35034351.pdf#page=4',
 note:'Confirm switching, loading and aspirin instructions with cardiology before changing therapy. Avoid gaps in protection.',
 options:[
 {id:'tic',name:'Ticagrelor',benefit:'Works without activation by CYP2C19.',trade:'Twice daily. Watch for bleeding and shortness of breath.',check:'Review strong CYP3A interactions and liver function. Simvastatin above 40 mg daily can raise statin-related risk with ticagrelor.',
 dose:'90 mg twice daily',detail:'Maintenance during the first year after ACS. Check the aspirin plan, usually 75–100 mg daily when used together.',monitor:'Check for bleeding, breathlessness and missed doses.',ref:'https://www.dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=4f9bd52a-99a7-4606-92b4-456a917aabef'},
 {id:'pra',name:'Prasugrel',benefit:'Once daily. This gene result does not require dose adjustment.',trade:'Bleeding risk increases at lower weight. Prior stroke or TIA rules it out.',check:'Check bleeding risk, planned surgery and concurrent anticoagulants. Generally avoided at age 75 or older except in selected high-risk patients.',
 dose:'10 mg once daily',detail:'Maintenance after ACS treated with PCI, weight at least 60 kg, age under 75 in this example. Confirm concomitant aspirin.',monitor:'Review bleeding, bruising and procedure plans.',ref:'https://www.dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=f51e64e0-f556-65d0-a876-fb709aaeefea'}
 ]},
 {current:'Simvastatin',context:'Adult use',reason:'This result can increase simvastatin exposure and muscle injury risk.',headline:'Match an alternative statin to the LDL goal.',source:'https://files.cpicpgx.org/data/guideline/publication/statins/2022/publication.pdf#page=7',
 note:'Confirm the current dose and tolerance. The gene result alone does not establish the cause of muscle symptoms.',
 options:[
 {id:'ato',name:'Atorvastatin',benefit:'Can provide moderate or high intensity LDL lowering.',trade:'Higher exposure is possible, especially relevant at 40 mg.',check:'Check interactions that can raise drug levels, including CYP3A4 inhibitors. CPIC recommends starting at 40 mg or less for this result.',
 monitor:'Review muscle pain or weakness. Reassess LDL as early as 4 weeks after starting.',ref:'https://www.dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=5b9a5a36-7814-4d19-b146-01e819676ae2'},
 {id:'prav',name:'Pravastatin',benefit:'An option for moderate intensity LDL lowering.',trade:'Not a high-intensity statin. Kidney function affects the starting dose.',check:'Muscle injury risk may rise above 40 mg with this result. Check interactions including cyclosporine and gemfibrozil.',
 monitor:'Check muscle symptoms and renal function. Reassess LDL as early as 4 weeks after starting.',ref:'https://www.dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=3686a2df-51c4-4f1c-9d1e-d69207915144'}
 ]}
]
export const validAnswer=(q,v)=>q.options.some(([key])=>key===v)
export const active=r=>canGuide(r)&&!r.plans[r.med]&&Number.isInteger(r.patient.age)&&r.patient.age>=18
export const answersFor=r=>r.checks?.[r.med]||{}
export function updateAnswer(r,key,value){
 if(!active(r))return false
 const item=questions[r.med].find(q=>q.key===key)
 if(!item||!['','unknown'].includes(value)&&!validAnswer(item,value))return false
 const answers=answersFor(r)
 if(answers[key]!==value){
  ;(r.checks??={})[r.med]={...answers,[key]:value}
  delete r.choiceDraft
 }
 return true
}
function limits(r,id,a){
 const issues=[]
 const add=(condition,text,hard=false)=>{if(condition)issues.push({text,hard})}
 if(r.med===0){
  add(a.bleed==='yes','Active bleeding rules out both options. Seek immediate clinical assessment.',true)
  add(a.acs==='no','Outside this first-year ACS example. Confirm the indication and timing.')
  add(a.risk==='flag','Resolve bleeding or procedure concerns with cardiology.')
  if(id==='tic'){
   add(a.history==='bleed','Prior intracranial bleeding rules out ticagrelor.',true)
   add(a.ticCheck==='flag','Resolve ticagrelor safety concerns.')
  }else{
   add(a.history==='tia','Prior stroke or TIA rules out prasugrel.',true)
   add(a.history==='bleed','Clarify brain bleed history. Prior stroke rules out prasugrel.')
   add(r.patient.age>=75,'Generally avoided from age 75. Review exceptions with cardiology.')
   add(a.weight==='low','Under 60 kg. Review dose and bleeding risk separately.')
   add(a.praCheck==='flag','Resolve prasugrel safety concerns.')
  }
 }else{
  add(a.liver==='yes','This liver condition rules out both statins.',true)
  add(a.muscle==='yes','Evaluate muscle symptoms first.')
  add(a.intensity==='other','Confirm the LDL goal and treatment intensity.')
  add(a.intensity==='high'&&id==='prav','Pravastatin cannot provide high-intensity therapy.')
  add(a[id+'Check']==='flag','Resolve drug-specific safety concerns.')
 }
 return issues.sort((x,y)=>Number(y.hard)-Number(x.hard))
}
export function evaluateOption(r,id){
 const med=guides[r.med]?.options.find(x=>x.id===id)
 if(!med||!active(r))return {status:'held',reason:'Verify the report, patient and clinical context.'}
 const a=answersFor(r),issues=limits(r,id,a)
 const needs=questions[r.med].filter(q=>(!q.only||q.only===id)&&!validAnswer(q,a[q.key]))
 if(issues.length)return {status:issues[0].hard?'excluded':'held',reason:issues[0].text,issues}
 if(needs.length)return {status:'pending',reason:needs.length+(needs.length===1?' check left':' checks left'),needs}
 let {dose,detail}=med
 if(id==='ato'){
  dose=a.intensity==='high'?'40 mg once daily':'10–20 mg once daily'
  detail=a.intensity==='high'?'High-intensity example. CPIC limits the starting dose to 40 mg. Review muscle risk carefully.':'Moderate-intensity starting range. Review interactions and tolerance.'
 }
 if(id==='prav'){
  dose=a.kidney==='severe'?'10 mg once daily':'40 mg once daily'
  detail=a.kidney==='severe'?'Renal starting dose only. This is below moderate intensity. Reassess response before titration. Maximum 40 mg daily.':'Moderate-intensity example. Review muscle risk before considering higher doses.'
 }
 return {status:'consider',dose,detail,reason:'Listed checks complete'}
}
const decisionKey=(r,id)=>JSON.stringify([r.key,r.id,r.patient.id,r.patient.dob,r.patient.age,r.med,id,answersFor(r)])
export function beginChoice(r,id){
 if(evaluateOption(r,id).status!=='consider')return false
 const key=decisionKey(r,id)
 r.choiceDraft={id,key,note:r.choiceDraft?.key===key?r.choiceDraft.note:'',confirmed:false}
 return true
}
export function documentChoice(r,entry,today){
 if(!entry||entry!==r.choiceDraft||entry.key!==decisionKey(r,entry.id))return false
 if(entry.confirmed!==true||typeof entry.note!=='string'||!entry.note.trim())return false
 const result=evaluateOption(r,entry.id)
 if(result.status!=='consider')return false
 const med=guides[r.med].options.find(o=>o.id===entry.id)
 const plan={med:r.med,action:'record',note:entry.note.trim(),option:med.name,monitor:med.monitor,checks:{...answersFor(r)},source:r.id,reference:result.dose,detail:result.detail}
 if(!savePlan(r,plan,today))return false
 delete r.choiceDraft
 return true
}
