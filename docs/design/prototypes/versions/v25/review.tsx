import {SavedCare} from './care'
import {openSample} from './care-model.mjs'
import {Comparison,ChoiceSummary} from './decision'
import {useState,useLayoutEffect,useRef} from 'react'
import {ArrowLeft,ArrowRight,Check,ChevronRight,ChevronDown,ClipboardCheck,BookOpen,MessagesSquare,FileText,FileSearch,ShieldCheck,TriangleAlert,CalendarDays} from 'lucide-react'
import {dateLabel} from './intake-model.mjs'
import {accept,approved,canGuide,choices,makeRecord,matches,medicines,samples,savePlan} from './review-model.mjs'

const records=new Map()
const ico={size:18,strokeWidth:1.8,'aria-hidden':true}
const names=['Patient identity','CYP2C19','SLCO1B1']
const planName={record:'Decision recorded',consult:'PGx specialist review requested',follow:'Follow-up scheduled'}
const get=(key,person,c)=>{
 if(!records.has(key))records.set(key,makeRecord(key,person,c))
 return records.get(key)
}
export function reopenPlan(t,chart){
 const r=[...records.values()].find(r=>r.patient.chart===chart&&r.plans[t.i]?.reminder===t)
 if(!r||!approved(r))return null
 r.mode='physician';r.med=t.i;r.step='saved'
 return {id:r.key,person:r.patient,returnPlan:true}
}
export const reportState=c=>{
 const r=records.get(c.id)
 return r?.hold||r&&!r.source.length?'Review on hold':r&&approved(r)?'Source verified / Physician review':null
}
function Fields({items}){
 return <dl className="rFields">{items.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v||'Unavailable'}</dd></div>)}</dl>
}
function Source({r,index}){
 const p=r.subject
 return <section className="labPaper panel">
  <div className="rLine"><h2><FileText {...ico}/>Source report</h2><small>Page 1 of 1</small></div>
  <div className="paperBody">
   <div className="labTop"><strong>{r.lab}</strong><small>{r.date}</small></div>
   <div className="labPatient" data-highlight={index===0}><strong>{p.name}</strong><span>{dateLabel(p.dob)}{p.id&&' / '+p.id}</span></div>
   <h3>Genetic findings</h3>
   {r.source.map((f,k)=><div key={k} className="labRow" data-highlight={index===k+1}><strong>{f.gene}</strong><span>{f.result}</span><span>{f.function}</span></div>)}
  </div>
  <small>Synthetic source / {r.filename}</small>
 </section>
}
function NoSource({r}){
 return <section id="locked23" className="panel reviewBox">
  <h2><TriangleAlert {...ico}/>Report on hold</h2>
  <p>{r.hold||'The original file and extracted findings are unavailable in this preview.'}</p>
  <strong>Next step</strong>
  <p>Request the original report or a corrected copy. A separate reviewer must check it before clinical evaluation.</p>
  <small>{r.id} / No medication guidance released</small>
 </section>
}
function Verify({r,refresh,switchMode}){
 const [holding,setHolding]=useState(false)
 const [reason,choose]=useState('')
 const i=r.verified.length,f=r.capture[i-1],p=r.patient,conflict=!matches(r,i)
 if(!r.source.length||r.hold)return <NoSource r={r}/>
 if(approved(r))return <div className="checkGrid">
  <section className="panel reviewBox"><h2><ShieldCheck {...ico}/>Source verification complete</h2>
   <p>Patient identity and both genetic findings match the sample report.</p>
   <Fields items={names.map(n=>[n,'Verified'])}/>
   <small>Verification confirms the transcription only. The physician reviews treatment separately.</small>
   <button className="primary" id="handoff23" onClick={()=>switchMode('physician')}>Continue to physician view<ArrowRight {...ico}/></button>
  </section>
  <Source r={r} index={-1}/>
 </div>
 const reasons=['Patient details differ','Result differs from the source','Source is incomplete or unclear','Independent confirmation needed']
 return <div className="checkGrid">
  <section className="panel reviewBox" id="check23">
   <div className="rLine"><strong>Check {i+1} of 3</strong><small>Independent reviewer preview</small></div>
   <div className="rMeter" aria-hidden="true">{names.map((n,k)=><i data-state={k===i?'now':k<i?'done':'later'} key={n}/>)}</div>
   <h2>{i?'Verify '+f.gene:'Confirm the patient'}</h2>
   <p>{i?'Compare the extracted result with the highlighted line.':'Compare the chart details with the highlighted patient on the report.'}</p>
   <Fields items={i?[['Gene',f.gene],['Extracted result',f.result],['Predicted function',f.function]]:[['Name',p.name],['Date of birth',dateLabel(p.dob)],['Chart ID',p.id]]}/>
   {conflict&&<div className="rWarn" role="alert">{i?'The extracted result differs from the source.':'The patient details differ.'} Verification blocked.</div>}
   {holding?<><label>Reason for hold<span className="rSelect"><select id="holdReason" value={reason} onChange={e=>choose(e.target.value)}>{reasons.map(v=><option key={v}>{v}</option>)}</select><ChevronDown {...ico}/></span></label>
    <div className="rActions"><button onClick={()=>setHolding(false)}>Cancel</button><button className="primary" id="saveHold23" onClick={()=>{r.hold=reason;refresh()}}>Save hold</button></div></>:
    <div className="rActions"><button id="hold23" onClick={()=>{choose(reasons[conflict&&i?1:i?2:0]);setHolding(true)}}>Flag a problem</button>
     <button className="primary" id="accept23" disabled={conflict} onClick={()=>{if(accept(r))refresh()}}>{i===2?'Verify final finding':'Matches, continue'}<ArrowRight {...ico}/></button></div>}
  </section>
  <Source r={r} index={i}/>
 </div>
}
function Explain({med}){
 const [open,toggle]=useState(false),[answer,ask]=useState(0)
 return <section className="explainBox">
  <button id="explain23" aria-expanded={open} onClick={()=>toggle(!open)}><MessagesSquare {...ico}/>Ask about this result<ChevronDown {...ico}/></button>
  {open&&<div className="answerBox"><small>Offline AI preview / Guided questions</small>
   <div className="rActions">{med.ask.map((q,i)=><button data-ask={i} key={q} aria-pressed={answer===i} onClick={()=>ask(i)}>{q}</button>)}</div>
   <p role="status">{med.replies[answer]}</p></div>}
 </section>
}
function Evidence({r,med}){
 const f=r.source[r.med]
 return <details id="evidence23">
  <summary><BookOpen {...ico}/>Lab result and guideline<ChevronDown {...ico}/></summary>
  <Fields items={[[f.gene,f.result+' / '+f.function],['What this means',med.plain],['Source',r.lab+' / Page 1'],['Guideline',med.cite]]}/>
  <a href={'https://pubmed.ncbi.nlm.nih.gov/'+med.pmid+'/'} target="_blank" rel="noreferrer">Read the guideline on PubMed / {med.pmid}</a>
 </details>
}
function Plan({r,today,refresh}){
 const allowed=canGuide(r)
 const draft=r.drafts[r.med]??={action:allowed?'record':'consult',note:'',date:''}
 const {action,note,date}=draft
 const setField=(k,v)=>{draft[k]=v;refresh()}
 const invalid=action==='follow'?(!date||date<today):action==='record'&&!note.trim()
 return <>
  <h3>Choose a next step</h3>
  <div className="planOptions">{Object.entries(choices).filter(([k])=>allowed||k==='consult').map(([k,name])=>
   <button key={k} data-action23={k} aria-pressed={action===k} onClick={()=>setField('action',k)}>{name}{action===k&&<Check {...ico}/>}</button>)}</div>
  {action==='follow'&&<label>Follow-up date<input id="followDate23" type="date" min={today} value={date} onChange={e=>setField('date',e.target.value)}/></label>}
  <label>{action==='record'?'Decision and rationale':action==='consult'?'Question for the specialist (optional)':'Follow-up goal (optional)'}<textarea id="planNote23" placeholder="Synthetic details only" maxLength={500} value={note} onChange={e=>setField('note',e.target.value)}/></label>
  <small>Saved in this report until reload. No prescription, message or appointment is sent.</small>
  <div className="rActions planButtons"><button onClick={()=>{r.step=allowed?'guidance':'context';refresh()}}>Back</button><button id="save23" className="primary" disabled={invalid} onClick={()=>{if(savePlan(r,{action,note:note.trim(),date:action==='follow'?date:''},today)){r.step='saved';refresh()}}}>Save plan<Check {...ico}/></button></div>
 </>
}
function Saved({plan}){
 return <div className="planSaved"><strong>{planName[plan.action]}</strong><ChoiceSummary plan={plan}/>{plan.care&&<><p>{plan.care.note}</p><strong>{plan.reminder.due?'Follow-up / '+dateLabel(plan.reminder.due):'Follow-up completed'}</strong></>}{plan.date&&<span>{dateLabel(plan.date)}</span>}{plan.note&&<p>{plan.note}</p>}</div>
}
function Physician({r,refresh,switchMode,today}){
 if(!r.source.length||r.hold)return <NoSource r={r}/>
 if(!approved(r))return <section className="panel reviewBox" id="locked23">
  <h2>Waiting for independent review</h2><p>{r.verified.length} of 3 checks complete. Medication guidance is on hold.</p>
  <button className="primary" onClick={()=>switchMode('reviewer')}>Preview independent review<ArrowRight {...ico}/></button>
 </section>
 if(!r.linked)return <section className="panel reviewBox" id="locked23"><h2>No confirmed medication list</h2><p>Reconcile active medications and treatment reasons before applying these results.</p><small>Clinical guidance on hold</small></section>
 const i=r.med,m=medicines[i],ctx=r.contexts[i],plan=r.plans[i],guide=canGuide(r)
 const summary=r.step==='summary',missing=i===2,unresolved=missing||ctx==='no'
 const select=j=>{r.med=j;r.step=r.plans[j]?'saved':r.drafts[j]?'plan':r.contexts[j]==='yes'?'guidance':'context';refresh()}
 const next=medicines.findIndex((_,j)=>!r.plans[j])
 const stage=s=>{r.step=s;refresh()}
 const choose=v=>{if(r.checks)delete r.checks[i];delete r.choiceDraft;if(r.drafts[i])r.drafts[i].action='consult';r.contexts[i]=v;stage(v==='yes'?'guidance':'context')}
 if(guide&&!plan&&['compare','choice'].includes(r.step))return <Comparison {...{r,refresh,stage,today}} onSwitch={()=>select(1-i)}/>
 return <div className="medGrid">
  <aside className="panel medRail"><div className="rLine"><h2>Medication review</h2><small>{Object.keys(r.plans).length} of 3 planned</small></div>
   {medicines.map((med,k)=><button key={k} data-medicine={k} aria-pressed={!summary&&k===i} onClick={()=>select(k)}>
    <span><strong>{med.name}</strong><small className={k===2&&!r.plans[k]?'amber':''}>{r.plans[k]?'Plan saved':r.contexts[k]==='no'?'Needs clarification':med.short}</small></span>{r.plans[k]?<Check {...ico}/>:<ChevronRight {...ico}/>}</button>)}
   <button id="summary23" aria-pressed={summary} onClick={()=>stage('summary')}><ClipboardCheck {...ico}/>Review plans<ChevronRight {...ico}/></button>
  </aside>
  {summary?<section id="plans23" className="panel reviewBox">
   <h2>Review plans</h2><small>Session only / No orders sent</small>
   {medicines.map((med,k)=><section key={k} className="planItem"><div className="rLine"><h3>{med.name}</h3><button onClick={()=>select(k)}>{r.plans[k]?'View':'Review'}<ChevronRight {...ico}/></button></div>
    {r.plans[k]?<Saved plan={r.plans[k]}/>:<span>{k===2?'On hold / Missing result':'No plan recorded'}</span>}</section>)}
  </section>:<section id="med23" className="panel reviewBox" key={i}>
   <div className="rLine"><h2>{m.name}{plan?.care?' → '+plan.option:''}</h2><small>{plan?'Plan saved':unresolved?'Guidance on hold':r.step==='plan'?'3 / Next step':guide?'2 / Recommendation':'1 / Clinical relevance'}</small></div>
   {plan?<>{plan.care?<SavedCare plan={plan} today={today}/>:<Saved plan={plan}/>}<small>Recorded in this preview only. No order was sent.</small>
    {next>=0?<button className="primary" id="next23" onClick={()=>select(next)}>Review {medicines[next].name.toLowerCase()}<ArrowRight {...ico}/></button>:<button className="primary" onClick={()=>stage('summary')}>Review all plans<ArrowRight {...ico}/></button>}</>:
   r.step==='plan'?<Plan {...{r,today,refresh}}/>:
   missing?<><div className="rWarn">The report has no CYP2C9 result for celecoxib.</div><p>Check for a separate result or ask a specialist to review the evidence. No gene-based recommendation is available here.</p>
    <button className="primary" onClick={()=>stage('plan')}>Request specialist review<ArrowRight {...ico}/></button></>:
   <><div className="rMeaning"><h3>{m.headline}</h3><p>{m.why}</p></div>
    {guide?<div id="guidance23">
     <div className="rLine"><small>{i===0?'Coronary stent confirmed':'Adult use confirmed'}</small><button id="change24" onClick={()=>choose(null)}>Change</button></div>
     <h3>What the guideline recommends</h3><p>{m.advice}</p>
     <p>{m.options}</p><div className="rWarn">{m.next}</div>
     <div className="rActions"><button className="primary" id="compare24" onClick={()=>stage('compare')}>Compare alternatives<ArrowRight {...ico}/></button><button id="plan23" onClick={()=>stage('plan')}>Other next steps</button></div>
    </div>:<><h3>{m.context}</h3>
     <div className="rActions contextOptions"><button className="primary" id="context23" onClick={()=>choose('yes')}>{m.yes}<ArrowRight {...ico}/></button>
      <button id="unsure23" onClick={()=>choose('no')}>{m.no}</button></div>
     {unresolved&&<><div className="rWarn">Confirm the treatment context before using this guideline.</div><button onClick={()=>stage('plan')}>Request specialist review<ChevronRight {...ico}/></button></>}
    </>}
   </>}
   {(plan||r.step==='plan')&&guide&&<details className="rRecap"><summary>Reviewed guidance<ChevronDown {...ico}/></summary><p>{m.advice}</p><p>{m.options}</p><p>{m.next}</p></details>}
   {!missing&&<><Evidence r={r} med={m}/><Explain med={m}/></>}
  </section>}
 </div>
}

export function Review({record,people,home,today}){
 const sample=people.find(p=>p.id==='DEMO-0042')
 const [r,set]=useState(()=>{
  if(record)return get(record.id,record.person,record)
  if(['#plan','#plan-es'].includes(location.hash)){
   const example=get('verified',sample)
   openSample(example,location.hash==='#plan-es'?'es':'en')
   return example
  }
  if(['#decision','#lipids'].includes(location.hash)){
   const example=get('verified',sample)
   if(!example.checks&&!Object.keys(example.contexts).length){
    example.med=location.hash==='#lipids'?1:0
    example.contexts[example.med]='yes'
    example.step='compare'
   }
   return example
  }
  return get(location.hash==='#physician'?'verified':location.hash==='#conflict'?'conflict':'pending',sample)
 })
 const [,refresh]=useState(0),top=useRef(null),lastReport=useRef(null)
 const renew=()=>refresh(n=>n+1)
 const switchMode=mode=>{r.mode=mode;renew()}
 const verifying=r.mode==='reviewer'
 useLayoutEffect(()=>{
  const same=lastReport.current===r.key
  lastReport.current=r.key
  const panel=same&&document.querySelector('#review23 .reviewBox')
  if(panel){
   panel.tabIndex=-1
   panel.focus({preventScroll:true})
   document.querySelector('#review23 .rPatient')?.scrollIntoView({block:'nearest'})
   if(window.matchMedia('(max-width:760px)').matches)document.querySelector('#review23 .rPatient')?.scrollIntoView({block:'start'})
   else window.scrollTo(0,0)
  }else{
   window.scrollTo(0,0)
   top.current?.focus({preventScroll:true})
  }
 },[r.key,r.med,r.step,r.mode,r.verified.length,r.hold])
 return <div id="review23">
  <div className="rLine rNav">
   <button id="exit23" onClick={home}><ArrowLeft {...ico}/>{record?.returnPlan?'Work queue':record?.labEntry?'Lab results':record?'Intake details':'Work queue'}</button>
   {!record?<span className="rSelect"><select id="example23" aria-label="Synthetic report example" value={r.key} onChange={e=>set(get(e.target.value,sample))}>{Object.entries(samples).map(([v,name])=><option key={v} value={v}>{name}</option>)}</select><ChevronDown {...ico}/></span>:<small>{record.id} / {record.returnPlan?'Care plan':record.labEntry?'Lab':'Intake'}</small>}
  </div>
  <div className="rLine rHead"><h1 id="deskTitle" ref={top} tabIndex={-1}>{!verifying&&r.step==='choice'?'Care plan':!verifying&&r.step==='compare'?'Compare alternatives':'PGx report review'}</h1>
   <div className="rModes" role="group" aria-label="Preview role">
    <button id="reviewerMode" aria-pressed={verifying} onClick={()=>switchMode('reviewer')}><FileSearch {...ico}/>Reviewer</button>
    <button id="physicianMode" aria-pressed={!verifying} onClick={()=>switchMode('physician')}><ClipboardCheck {...ico}/>Physician</button>
   </div>
  </div>
  <div className="rPatient"><strong>{r.patient.name}</strong><span>{r.patient.id}</span><span>{dateLabel(r.patient.dob)}</span><span>{r.id}</span>
   <strong className={approved(r)?'good':r.hold||!r.source.length?'amber':''}>{approved(r)?'Source verified':r.hold||!r.source.length?'On hold':'Verification pending'}</strong>
  </div>
  {verifying?<Verify key={r.key} r={r} refresh={renew} switchMode={switchMode}/>:<Physician key={r.key} r={r} refresh={renew} switchMode={switchMode} today={today}/>}
  <div className="rFooter">Simulated roles / Synthetic examples / Session only</div>
 </div>
}
