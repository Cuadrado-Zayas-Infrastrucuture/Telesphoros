export const tx=(pair,lang)=>pair[lang==='es'?1:0]
const o=(key,en,es)=>({key,text:[en,es]})
const unsure=o('unknown','I’m not sure','No lo sé')
const no=o('no','No','No'),yes=o('yes','Yes','Sí')
export const drugES={Metformin:'Metformina',Atorvastatin:'Atorvastatina',Pravastatin:'Pravastatina',Simvastatin:'Simvastatina',Amlodipine:'Amlodipino',Levothyroxine:'Levotiroxina',Losartan:'Losartán',Omeprazole:'Omeprazol',Aspirin:'Aspirina',Cholecalciferol:'Colecalciferol',Cyanocobalamin:'Cianocobalamina',Docusate:'Docusato',Empagliflozin:'Empagliflozina','Folic acid':'Ácido fólico',Furosemide:'Furosemida',Paroxetine:'Paroxetina','Potassium chloride':'Cloruro de potasio','Saline nasal spray':'Solución salina nasal',Sennosides:'Senósidos','Vitamin C':'Vitamina C'}
export function optionsFor(ctx,k){
 const opts=questions[k]?.choices||[]
 if(k!=='symptom')return opts
 const first=['Ticagrelor','Prasugrel','Clopidogrel'].includes(ctx.drug)?['Bleeding','Bruising','Breathlessness']:ctx.drug.endsWith('statin')?['Muscle pain','Fatigue']:[]
 return [...opts.filter(c=>first.includes(c.key)),...opts.filter(c=>!first.includes(c.key))]
}
const measures={
 a1c:['A1c','A1c'],ldl:['LDL cholesterol','Colesterol LDL'],tsh:['TSH','TSH'],systolic:['Top number','Número de arriba'],diastolic:['Bottom number','Número de abajo']
}
export const metricLabel=(key,lang)=>tx(measures[key],lang)
export const questions={
 safety:{group:0,title:['Do you have any of these symptoms right now?','¿Tiene alguno de estos síntomas ahora?'],label:['Emergency signs','Señales de emergencia'],choices:[o('no','No, none of these','No, ninguno'),o('yes','Yes, at least one','Sí, al menos uno'),unsure]},
 response:{group:1,title:['How do you feel since your last visit?','¿Cómo se siente desde su última cita?'],label:['How you feel','Cómo se siente'],choices:[o('improved','Better','Mejor'),o('unchanged','About the same','Más o menos igual'),o('worsened','Worse','Peor'),unsure]},
 symptoms:{group:2,title:['Any new or worsening symptoms?','¿Tiene síntomas nuevos o que han empeorado?'],label:['New or worse symptoms','Síntomas nuevos o peores'],hint:['Include anything you think could be a side effect.','Incluya cualquier posible efecto secundario.'],choices:[yes,no,unsure]},
 symptom:{group:2,title:['Which symptoms have you noticed?','¿Qué síntomas ha notado?'],label:['Symptoms','Síntomas'],multi:true,choices:[
 o('Nausea','Nausea','Náuseas'),o('Diarrhea','Diarrhea','Diarrea'),o('Muscle pain','Muscle pain','Dolor muscular'),o('Dizziness','Dizziness','Mareos'),o('Fatigue','Tiredness','Cansancio'),o('Bruising','Bruising','Moretones'),o('Breathlessness','Earlier shortness of breath, now gone','Falta de aire que ya pasó'),o('Bleeding','Bleeding that stopped','Sangrado que ya paró'),o('Other','Something else','Otro síntoma')]},
 onset:{group:2,title:['When did you first notice these symptoms?','¿Cuándo notó estos síntomas por primera vez?'],label:['Started','Inicio'],choices:[o('today','Today','Hoy'),o('week','1 to 7 days ago','Hace 1 a 7 días'),o('earlier','Over a week ago','Hace más de una semana'),unsure]},
 severity:{group:2,title:['How severe were your symptoms at their worst?','¿Qué tan intensos fueron en su peor momento?'],label:['Worst intensity','Intensidad máxima'],choices:[o('Mild','Mild','Leve'),o('Moderate','Moderate','Moderada'),o('Severe','Severe','Intensa'),unsure]},
 impact:{group:2,title:['How much did symptoms affect your day?','¿Cuánto afectaron sus actividades diarias?'],label:['Daily activities','Actividades diarias'],choices:[o('none','I did my usual activities','Hice mis actividades habituales'),o('some','I did less than usual','Hice menos de lo habitual'),o('unable','I couldn’t do my usual activities','No pude hacer mis actividades habituales'),unsure]},
 score:{group:2,title:['How strong is your main symptom today?','¿Qué intensidad tiene su síntoma principal hoy?'],label:['Symptom today','Síntoma de hoy'],hint:['0 means none and 10 means the worst you can imagine.','0 significa que no tiene síntomas y 10 es lo peor que puede imaginar.'],choices:[...Array.from({length:11},(_,i)=>o(String(i),String(i),String(i))),unsure]},
 adherence:{group:3,title:['How have you taken this medicine in the last 7 days?','¿Cómo ha tomado este medicamento en los últimos 7 días?'],label:['Medication use','Uso del medicamento'],choices:[o('all','I took all my prescribed doses','Tomé todas las dosis indicadas'),o('missed','I’m taking it but missed doses','Lo tomo, pero omití algunas dosis'),o('stopped','I stopped taking it','Dejé de tomarlo'),o('never','I haven’t started it','Todavía no lo he empezado'),unsure]},
 missed:{group:3,title:['How many doses did you miss in the last 7 days?','¿Cuántas dosis omitió en los últimos 7 días?'],label:['Missed doses','Dosis omitidas'],choices:[o('1','1 dose','1 dosis'),o('2','2 doses','2 dosis'),o('3+','3 or more','3 o más'),unsure]},
 barriers:{group:3,title:['What got in the way?','¿Qué se lo dificultó?'],label:['Reasons','Motivos'],multi:true,choices:[o('Forgot','I forgot','Se me olvidó'),o('Symptoms','Side effects','Efectos secundarios'),o('Cost','Cost','Costo'),o('Access','Couldn’t get the medicine','No pude conseguirlo'),o('Clinician instruction','My care team told me to stop','Mi equipo me indicó que lo dejara'),o('Other','Another reason','Otro motivo')]},
 measurement:{group:1,title:['Do you have a recent result?','¿Tiene un resultado reciente?'],label:['Latest result','Resultado reciente'],choices:[o('yes','Add my result','Agregar mi resultado'),o('no','I don’t have it handy','No lo tengo a mano')]}
}
export const stages=[['Safety','Seguridad'],['Progress','Progreso'],['Symptoms','Síntomas'],['Medication','Medicamento'],['Review','Revisión']]
export function pathFor(ctx,a){
 const keys=['safety']
 if(a.safety&&a.safety!=='no')return keys
 keys.push('response')
 if(ctx.metrics.length)keys.push('measurement')
 keys.push('symptoms')
 if(a.symptoms==='yes')keys.push('symptom','onset','severity','impact')
 if(a.symptoms==='yes'||ctx.baseline!=null)keys.push('score')
 keys.push('adherence')
 if(a.adherence==='missed')keys.push('missed')
 if(['missed','stopped','never'].includes(a.adherence))keys.push('barriers')
 return keys
}
export function update(ctx,a,key,value){
 const next={...a,[key]:value}
 if(key==='measurement'&&value!=='yes'){delete next.values;delete next.date}
 if(key==='symptom'&&(!Array.isArray(value)||!value.includes('Other')))delete next.other
 if(key==='adherence'&&value!==a.adherence){delete next.missed;delete next.barriers}
 if(key==='symptoms'&&value!==a.symptoms){delete next.other;delete next.score}
 if(key==='safety'&&value!=='no')return {safety:value}
 for(const k of Object.keys(questions))if(!pathFor(ctx,next).includes(k))delete next[k]
 return next
}
export function valid(ctx,a,key){
 const q=questions[key],v=a[key],known=x=>q.choices.some(c=>c.key===x)
 if(q.multi)return Array.isArray(v)&&v.length>0&&new Set(v).size===v.length&&v.every(known)&&
  (key!=='symptom'||!v.includes('Other')||typeof a.other==='string'&&a.other.trim().length>0&&a.other.length<=100)
 if(!known(v))return false
 if(key==='safety')return v==='no'
 if(key!=='measurement'||v!=='yes')return true
 const date=a.date
 return Array.isArray(a.values)&&a.values.length===ctx.metrics.length&&ctx.metrics.every(([code],i)=>{
  const n=a.values[i]
  return typeof n==='string'&&/^\d{1,5}([.,]\d{1,3})?$/.test(n)&&Number(n.replace(',','.'))<=(code==='a1c'?100:99999)
 })&&typeof date==='string'&&/^\d{4}-\d\d-\d\d$/.test(date)&&date<=ctx.today&&date>='1900-01-01'&&Number.isFinite(Date.parse(date))&&new Date(date).toISOString().slice(0,10)===date
}
export function formatAnswer(ctx,a,k,lang){
 const q=questions[k]
 if(k==='measurement'&&a[k]==='yes')return ctx.metrics.map(([code,,unit],i)=>metricLabel(code,lang)+' '+a.values[i]+' '+unit).join(' / ')+' — '+a.date
 const keys=q.multi?a[k]:[a[k]]
 let text=keys.map(v=>tx(q.choices.find(c=>c.key===v).text,lang)).join(', ')
 if(k==='symptom'&&keys.includes('Other'))text+=' — '+a.other.trim()
 return k==='score'&&a[k]!=='unknown'?text+'/10':text
}
const freeze=obj=>{if(obj&&typeof obj==='object'){Object.values(obj).forEach(freeze);Object.freeze(obj)}return obj}
export function submission(ctx,a,lang){
 const path=pathFor(ctx,a)
 if(!['en','es'].includes(lang)||a.safety!=='no'||!path.every(k=>valid(ctx,a,k)))return null
 const answer=k=>a[k]==='unknown'?'not-assessed':a[k]
 const answers={response:answer('response'),symptoms:answer('symptoms')==='not-assessed'?'not-assessed':a.symptoms==='yes'?'reported':'none-reported',
  adherence:answer('adherence')==='not-assessed'?'not-assessed':['all','missed'].includes(a.adherence)?'taking-reported':'not-taking-reported'}
 const details=Object.fromEntries(path.map(k=>[k,structuredClone(a[k])]))
 if(details.symptom?.includes('Other'))details.other=a.other.trim()
 if(details.measurement==='yes'){
  details.date=a.date;details.values=[...a.values]
  details.measurements=ctx.metrics.map(([code,,unit],i)=>({code,unit,value:Number(a.values[i].replace(',','.')),observedOn:a.date,source:'patient-reported'}))
 }
 return freeze({date:ctx.today,template:'patient-check-in',version:2,language:lang,drug:ctx.drug,answers,details,
 responses:path.map(k=>({code:k,label:tx(questions[k].label,lang),text:formatAnswer(ctx,a,k,lang),english:formatAnswer(ctx,a,k,'en')}))})
}
