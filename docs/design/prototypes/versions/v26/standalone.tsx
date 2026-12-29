import {mountPatient} from './checkin'
const initial=location.hash.includes('es')?'es':'en'
const node=document.getElementById('checkin')
const ctx={mark:node.dataset.mark,drug:'Simvastatin',metrics:[['ldl','LDL cholesterol','mg/dL']],today:'2026-12-28',baseline:4}
let response
mountPatient(node,{ctx,initial,invite:location.hash.startsWith('#invite'),onSend:data=>{response=data;return true}})
