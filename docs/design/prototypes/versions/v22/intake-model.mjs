// Session-only UI simulation. No chart edits, clinical processing or outbound transport.
export const modes={incoming:'Incoming referral',outgoing:'Outgoing referral',report:'Report only',register:'Registration'}
export const titles={patient:'Patient',referral:'Referral',report:'PGx report',review:'Review'}
export const steps=kind=>Object.keys(titles).filter(s=>s==='referral'?['incoming','outgoing'].includes(kind):s!=='report'||kind!=='register')
export const blank=kind=>({kind,step:'patient',person:null,newPerson:kind==='register',search:'',first:'',last:'',dob:'',sex:'Not recorded',provider:'',question:'',medicine:'',priority:'Routine',support:null,report:null,confirmed:false,sharing:false,distinct:false})
export const normalize=s=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
export const clean=s=>s.trim().replace(/\s+/g,' ')
export const dateLabel=dob=>new Date(dob+'T12:00:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'})
export function identify(d,people,today){
 if(!d.newPerson)return {person:people.find(p=>p.id===d.person?.id)}
 const name=clean(d.first+' '+d.last),dob=d.dob
 const valid=!!normalize(d.first)&&!!normalize(d.last)&&/^\d{4}-\d{2}-\d{2}$/.test(dob)&&dob>='1900-01-01'&&dob<=today&&Number.isFinite(Date.parse(dob))&&new Date(dob+'T00:00:00Z').toISOString().slice(0,10)===dob
 const same=people.filter(p=>normalize(p.name)===normalize(name))
 const exact=same.find(p=>p.dob===dob)
 const possible=exact||same[0]||people.find(p=>dob===p.dob&&normalize(p.name).endsWith(normalize(d.last))&&normalize(d.last))
 return {person:valid&&!exact&&(!possible||d.distinct)?{name,dob,sex:d.sex}:null,exact,possible}
}
export function checkReport(person,report){
 if(!report)return 'Absent'
 if(!report.subject)return 'Unverified'
 const p=report.subject
 return person&&p.dob===person.dob&&normalize(p.name)===normalize(person.name)&&(!p.id||p.id===person.id)?'Matched':'Mismatch'
}
export function destination(d){
 if(d.kind==='register')return 'Patient registry'
 if(d.kind==='outgoing')return 'Outbox'
 if(d.kind==='report'||d.report)return 'PGx review'
 return 'Incoming referrals'
}
export function ready(d,person){
 const check=checkReport(person,d.report)
 const result={patient:!!person,referral:!!clean(d.provider)&&!!clean(d.question),
  report:check!=='Mismatch'&&(check!=='Absent'||d.kind!=='report')&&(check!=='Unverified'||d.kind!=='outgoing'),
  review:d.confirmed&&(d.kind!=='outgoing'||d.sharing)}
 return {...result,all:steps(d.kind).every(s=>result[s])}
}
export async function inspect(file,support=false){
 if(!file||!file.size||file.size>10*1024*1024)throw Error('Choose a nonempty file up to 10 MiB.')
 if(!/^[a-zA-Z0-9_.-]{1,100}$/.test(file.name))throw Error('Use a short filename with letters, numbers, dashes or underscores.')
 const name=file.name,ext=name.toLowerCase().split('.').pop()
 if(ext==='pdf'){
  const header=await file.slice(0,5).text(),end=await file.slice(-1024).text()
  if(header!=='%PDF-'||!end.includes('%%EOF'))throw Error('This file has an invalid PDF header or ending. Choose another file.')
  return {name,format:'PDF',size:file.size}
 }
 if(!support&&ext==='json'){
  let data
  try{data=JSON.parse(await file.text())}catch{throw Error('Invalid JSON. Choose a valid synthetic report.')}
  if(!data||Array.isArray(data)||typeof data!=='object'||!Object.keys(data).length)throw Error('Choose a nonempty JSON report object.')
  return {name,format:'JSON',size:file.size}
 }
 throw Error(support?'Choose a synthetic PDF.':'Choose a synthetic PDF or JSON report.')
}

export function resumeDraft(row,people,today){
 const refreshed={...row,confirmed:false,sharing:false,distinct:false}
 if(!identify(refreshed,people,today).person)refreshed.step='patient'
 return refreshed
}
