// The clinical examples are fixed synthetic fixtures. Never derive advice from file contents.
import {checkReport} from './intake-model.mjs'
export const findings=[
 {gene:'CYP2C19',result:'*2/*2',function:'Poor metabolizer'},
 {gene:'SLCO1B1',result:'*1/*5',function:'Decreased function'}
]
export const medicines=[
 {name:'Clopidogrel',short:'May be less effective',goal:'Preventing blood clots after a coronary stent',
  headline:'Clopidogrel may not prevent clots as well as expected.',
  why:'This genetic result suggests the body activates very little clopidogrel. Platelets may still clump together and form a clot.',
  plain:'Both copies of the gene produce no working enzyme. “Poor metabolizer” describes how the body processes this drug.',
  context:'Is this for a coronary stent procedure (PCI)?',yes:'Yes, coronary stent',no:'Other use or unsure',
  advice:'Avoid clopidogrel if possible for this use. Review a different antiplatelet medicine with the prescribing team.',
  options:'Options include ticagrelor or prasugrel if appropriate. Check bleeding risk and contraindications. Prior stroke or transient ischemic attack (TIA) rules out prasugrel.',
  next:'Confirm a replacement plan with the prescriber before interrupting treatment.',
  cite:'CPIC 2022 / Clopidogrel / Table 2',pmid:'35034351',
  ask:['How does the gene matter?','What should I check?','How do I explain this?'],
  replies:['This enzyme helps turn clopidogrel into its active form. With much less enzyme activity, the drug may give less protection against clots.','Confirm the reason for treatment, bleeding risk, prior stroke or transient ischemic attack (TIA), and the current medication list.','“Your body may have trouble turning this medicine on. We’ll review your options together. Keep taking it as prescribed until your care team gives you a plan.”']},
 {name:'Simvastatin',short:'Higher risk of muscle injury',goal:'Lowering cholesterol',
  headline:'Simvastatin may be more likely to cause muscle injury.',
  why:'A liver transporter moves less medicine out of the blood. Higher exposure can raise the chance of muscle pain or injury.',
  plain:'The result predicts that a protein carrying simvastatin into the liver works less efficiently than usual.',
  context:'Is this an adult taking or starting simvastatin?',yes:'Yes, confirmed',no:'No or unsure',
  advice:'Prefer a different statin that meets the cholesterol treatment goal. If simvastatin is necessary, CPIC advises less than 20 mg per day.',
  options:'Review the current dose, other medicines, kidney and liver function, and any muscle symptoms before selecting an option.',
  next:'Discuss the plan with the prescriber. The result alone does not prove the medicine caused symptoms.',
  cite:'CPIC 2022 / Statins / SLCO1B1',pmid:'35152405',
  ask:['How does the gene matter?','What should I check?','How do I explain this?'],
  replies:['The liver usually takes up simvastatin from the blood. Reduced uptake can increase exposure and the chance of muscle problems.','Check the dose, treatment goal, interacting medicines and any muscle pain or weakness. Ask when symptoms began.','“Your body may keep more of this medicine in your blood. We’ll check your dose and symptoms together before deciding whether to change it.”']},
 {name:'Celecoxib',short:'Missing test result',gene:'CYP2C9'}
]
export const samples={pending:'Guided example',verified:'Verified example',conflict:'Extraction mismatch'}
export function makeRecord(key,patient,c){
 const builtIn=!c||c.report?.sample===true
 const linked=!!patient.chart
 const source=builtIn?findings.map(f=>({...f})):[]
 const capture=source.map(f=>({...f}))
 if(key==='conflict')capture[0].result='*1/*2'
 const subject=c?.report?.subject||(!c?patient:null)
 const r={key,patient,linked,subject,source,capture,filename:c?.report.name||'sample-pgx.pdf',
  lab:c?.report.lab||'Demo Genetics Lab',date:c?.report.date||'Dec 18, 2026',
  id:c?.id||({pending:'PGX-042',verified:'PGX-043',conflict:'PGX-044'})[key],
  verified:[],hold:null,drafts:{},plans:{},med:0,step:'context',contexts:{},mode:key==='verified'?'physician':'reviewer'}
 if(key==='verified'&&!c)r.verified=[0,1,2]
 return r
}
export function matches(r,index){
 if(!r.source.length||!r.subject||r.hold)return false
 if(index===0)return checkReport(r.patient,{subject:r.subject})==='Matched'
 const row=r.source[index-1],copy=r.capture[index-1],fixture=findings[index-1]
 return !!row&&!!copy&&!!fixture&&['gene','result','function'].every(k=>row[k]&&row[k]===copy[k]&&row[k]===fixture[k])
}
export function accept(r){
 const i=r.verified.length
 if(r.mode!=='reviewer'||!matches(r,i))return false
 r.verified.push(i);return true
}
export const approved=r=>!r.hold&&r.verified.length===3&&[0,1,2].every(i=>r.verified[i]===i&&matches(r,i))
export const canGuide=r=>approved(r)&&r.linked&&r.mode==='physician'&&[0,1].includes(r.med)&&r.contexts[r.med]==='yes'
export const choices={record:'Record a decision',consult:'Request specialist review',follow:'Schedule follow-up'}
export function savePlan(r,plan,today){
 if(!approved(r)||!r.linked||!medicines[r.med]||r.mode!=='physician'||r.plans[r.med]||!Object.hasOwn(choices,plan.action))return false
 if(plan.action!=='consult'&&!canGuide(r))return false
 if(plan.action==='record'&&!plan.note?.trim())return false
 if(plan.action==='follow'&&(!/^\d{4}-\d{2}-\d{2}$/.test(plan.date)||plan.date<today||!Number.isFinite(Date.parse(plan.date))||new Date(plan.date).toISOString().slice(0,10)!==plan.date))return false
 r.plans[r.med]={...plan};delete r.drafts[r.med];return true
}
