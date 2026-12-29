import {guides,beginChoice,updateAnswer,documentChoice} from './decision-model.mjs'
export const addDays=(today,n)=>new Date(Date.parse(today)+n*86400000).toISOString().slice(0,10)
export const dateOK=(value,today)=>typeof value==='string'&&/^\d{4}-\d\d-\d\d$/.test(value)&&value>=today&&Number.isFinite(Date.parse(value))&&addDays(value,0)===value
export const displayDate=(v,lang='en')=>new Date(v+'T12:00:00Z').toLocaleDateString(lang==='es'?'es-PR':'en-US',{dateStyle:'long',timeZone:'UTC'})
const common=['Medication use','Cómo toma el medicamento']
const bleeding=['Bleeding','Sangrado']
const lipids=[['Muscle symptoms','Dolor o debilidad muscular'],['LDL cholesterol','Colesterol LDL'],common]
export const goals={
 tic:[bleeding,['Breathlessness','Falta de aire'],common],
 pra:[bleeding,['Bruising','Moretones'],common],
 ato:lipids,prav:lipids
}
export const names={tic:'ticagrelor',pra:'prasugrel',ato:'atorvastatina',prav:'pravastatina'}
export const languageOK=lang=>['en','es'].includes(lang)
export function newCare(r,today){
 const d=r.choiceDraft,g=guides[r.med],o=g.options.find(x=>x.id===d.id)
 return {lang:'en',date:addDays(today,r.med?28:7),targets:goals[d.id].map((_,i)=>i),
 note:r.source[r.med].gene+' '+r.source[r.med].function.toLowerCase()+'. '+(r.med?'Higher muscle risk with simvastatin.':'Reduced clopidogrel activation after stenting.')+' Propose '+o.name.toLowerCase()+'. '+(r.med?'Review tolerance and LDL goal.':'Confirm transition and aspirin with cardiology.')}
}
export const readyCare=(care,id,today)=>!!care&&languageOK(care.lang)&&dateOK(care.date,today)&&typeof care.note==='string'&&!!care.note.trim()&&care.note.length<=650&&
 Array.isArray(care.targets)&&care.targets.length>0&&new Set(care.targets).size===care.targets.length&&care.targets.every(i=>Number.isInteger(i)&&!!goals[id]?.[i])
export function openSample(r,lang){
 if(r.med!==0||r.checks||Object.keys(r.contexts).length||r.key!=='verified')return
 r.contexts[0]='yes'
 for(const [key,value] of Object.entries({acs:'yes',bleed:'no',history:'tia',risk:'clear',weight:'adult',ticCheck:'clear',praCheck:'clear'}))updateAnswer(r,key,value)
 if(beginChoice(r,'tic')){
  r.step='choice'
  r.choiceDraft.example=lang
  r.choiceDraft.note='Prior TIA rules out prasugrel.'
 }
}
export function finalize(r,d,today,attach){
 if(!d||d!==r.choiceDraft||!readyCare(d.care,d.id,today)||!d.confirmed||typeof d.note!=='string'||!d.note.trim()||d.note.length>500)return false
 // Stage the existing decision guard before changing either the chart or the report.
 const staged={...r,plans:{...r.plans},drafts:{...r.drafts}}
 if(!documentChoice(staged,d,today))return false
 const plan=staged.plans[r.med],care=structuredClone(d.care)
 plan.care=care
 plan.drugId=d.id
 const record={i:r.med,due:care.date,owner:'You',goal:care.targets.map(i=>goals[d.id][i][0]).join(' / '),
  care:{lang:care.lang,targets:care.targets.map(i=>[...goals[d.id][i]]),source:r.id,drug:plan.option,original:guides[r.med].current,gene:r.source[r.med].gene,clinical:care.note.trim(),rationale:plan.note}}
 if(!attach(r.patient,record))return false
 plan.reminder=record
 r.plans=staged.plans
 r.drafts=staged.drafts
 delete r.choiceDraft
 return true
}
