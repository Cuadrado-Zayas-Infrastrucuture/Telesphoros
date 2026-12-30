import {useState,useLayoutEffect,useRef} from 'react'
import {ArrowLeft,ArrowRight,BookOpen,Check,ChevronDown,ChevronRight,ClipboardCheck,MessagesSquare,UserRound} from 'lucide-react'
import {guides,questions,validAnswer,active,answersFor,updateAnswer,evaluateOption,beginChoice,documentChoice} from './decision-model.mjs'
const ico={size:17,strokeWidth:1.8,'aria-hidden':true}
const labels={pending:'Checks needed',excluded:'Contraindicated',held:'Review needed',consider:'Consider'}
function jump(id){
 const target=document.getElementById(id)
 target?.focus({preventScroll:true})
 target?.scrollIntoView({block:'center'})
}
function Checklist({r,refresh,items,answers,done}){
 const [hint,tip]=useState('')
 return <section className="panel checks24">
  <div className="rLine"><h2><ClipboardCheck {...ico}/>Patient checklist</h2><strong id="count24">{done} of {items.length}</strong></div>
  <div className="rMeter" aria-hidden="true">{items.map(q=><i key={q.key} data-state={validAnswer(q,answers[q.key])?'done':'later'}/>)}</div>
  {items.map(q=><div className="q24" key={q.key}>
   <div><label htmlFor={'q-'+q.key}>{q.label}</label>
    {!q.key.endsWith('Check')&&q.key!=='risk'&&<button aria-expanded={hint===q.key} aria-label={'Help with '+q.label} onClick={()=>tip(hint===q.key?'':q.key)}><ChevronDown {...ico}/></button>}</div>
   {(hint===q.key||q.key.endsWith('Check')||q.key==='risk')&&<small id={'tip-'+q.key}>{q.tip}</small>}
   <span className="rSelect"><select id={'q-'+q.key} value={answers[q.key]||''} aria-describedby={hint===q.key||q.key.endsWith('Check')||q.key==='risk'?'tip-'+q.key:undefined} onChange={e=>{updateAnswer(r,q.key,e.target.value);refresh()}}>
    <option value="">Select</option>{q.options.map(([v,t])=><option key={v} value={v}>{t}</option>)}<option value="unknown">Unsure</option></select><ChevronDown {...ico}/></span>
  </div>)}
  <button className="jump24" onClick={()=>jump('options24')}>View options<ArrowRight {...ico}/></button>
 </section>
}
function Details({r,drug}){
 const g=guides[r.med],f=r.source[r.med]
 return <details id={'evidence-'+drug.id} className="evidence24">
  <summary><BookOpen {...ico}/>Evidence and safety<ChevronDown {...ico}/></summary>
  <div><strong>{f.gene} {f.result}</strong><small>{f.function}</small>
   <p>{drug.check}</p>
   <p>{r.med===0?'CPIC strongly recommends an alternative after PCI if appropriate. It does not rank these two drugs.':'CPIC strongly favors an alternative to simvastatin here. Its dosing guidance for this alternative is rated moderate.'}</p>
   <a target="_blank" rel="noreferrer" href={g.source}>CPIC 2022 / Table 2</a>
   <a target="_blank" rel="noreferrer" href={drug.ref}>U.S. label / {drug.name}</a>
   {r.med===1&&<a target="_blank" rel="noreferrer" href="https://www.ncbi.nlm.nih.gov/books/NBK583664/table/ch1.tab1/">Statin intensity reference</a>}
  </div>
 </details>
}
function Option({r,drug,result,choose}){
 const ready=result.status==='consider'
 return <section className="option24 panel" id={'card-'+drug.id}>
  <div className="rLine"><h3>{drug.name}</h3><strong className={'state24 '+result.status}>{labels[result.status]}</strong></div>
  <div className="why24"><strong>Why consider it</strong><p>{drug.benefit}</p></div>
  <div><strong>Trade-off</strong><p>{drug.trade}</p></div>
  {ready?<div className="dose24"><strong>{r.med?'Starting reference':'Maintenance reference'}</strong><h3>{result.dose}</h3><p>{result.detail}</p></div>:
   <div className={'stop24 '+result.status}>{result.issues?result.issues.map(({text})=><p key={text}>{text}</p>):result.needs?<button id={'next-'+drug.id} onClick={()=>jump('q-'+result.needs[0].key)}>{result.reason}<ArrowRight {...ico}/></button>:<strong>{result.reason}</strong>}</div>}
  <div><strong>Monitor</strong><p>{drug.monitor}</p></div>
  <Details r={r} drug={drug}/>
  <button className="primary" id={'choose-'+drug.id} disabled={!ready} onClick={()=>choose(drug.id)}>{ready?'Choose '+drug.name:result.status==='pending'?'Finish checks':'Selection unavailable'}{ready&&<ArrowRight {...ico}/>}</button>
 </section>
}
function Help({g,states}){
 const [show,toggle]=useState(false),[which,set]=useState(0)
 return <section className="panel help24"><button id="ask24" aria-expanded={show} onClick={()=>toggle(!show)}><MessagesSquare {...ico}/>Explain the comparison<ChevronDown {...ico}/></button>
 {show&&<div><small>Offline AI preview / Guided questions</small>
  <div className="rActions">{['What matters most?','What is blocking a choice?','How can I explain this?'].map((x,i)=><button key={x} aria-pressed={i===which} onClick={()=>set(i)}>{x}</button>)}</div>
  <div role="status">{which===1?states.map((s,i)=><p key={i}><strong>{g.options[i].name}</strong> / {s.needs?s.needs.map(x=>x.label).join(' / '):s.reason}</p>):
  which===0?<p>{g.current==='Clopidogrel'?'Both options bypass the clopidogrel activation problem. Compare bleeding risks, stroke history and whether twice-daily treatment is practical.':'Start with how much LDL lowering is needed. Then compare muscle risk, kidney function and interacting drugs.'}</p>:
  <p>{g.current==='Clopidogrel'?'“Your body may have trouble activating this medicine. We’ll check which alternatives fit your medical history. Please follow your current plan until the prescribing team confirms a change.”':'“Your result may make muscle problems more likely with this medicine. We can review other ways to lower cholesterol and check how you feel.”'}</p>}</div></div>}
 </section>
}
export function ChoiceSummary({plan}){
 if(!plan.option)return null
 return <div className="choiceSummary"><strong>{plan.option}</strong><p>{plan.monitor}</p>
  <details><summary>Decision details<ChevronDown {...ico}/></summary>
   <p>Report {plan.source} / {plan.reference} reference only</p><p>{plan.detail}</p>
   {questions[plan.med].map(q=><div key={q.key}><strong>{q.label}</strong> / {q.options.find(([v])=>v===plan.checks[q.key])?.[1]||'Unresolved'}</div>)}
  </details></div>
}
function Decision({r,today,drug,result,refresh,stage}){
 const draft=r.choiceDraft
 const update=fields=>{Object.assign(draft,fields);refresh()}
 return <section className="panel reviewBox record24">
  <div className="rLine"><h2>Review your choice</h2><button id="edit24" onClick={()=>stage('compare')}>Edit checklist</button></div>
  <h3>{guides[r.med].current} → {drug.name}</h3>
  <p>{result.dose} / {r.med?'Starting':'Maintenance'} reference only</p>
  <p>{result.detail}</p>
  <div className="rWarn">{guides[r.med].note}</div>
  <strong>Monitoring plan</strong><p>{drug.monitor}</p>
  <label>Decision and rationale<textarea id="rationale24" maxLength={500} placeholder="Why does this option fit the synthetic patient?" value={draft.note} onChange={e=>update({note:e.target.value,confirmed:false})}/></label>
  <label className="confirm24"><input type="checkbox" id="confirm24" checked={draft.confirmed} onChange={e=>update({confirmed:e.target.checked})}/>I reviewed the full medication list, risks, dose and transition plan for this example.</label>
  <small>Records a preference in this session. No prescription or message is sent.</small>
  <div className="rActions"><button onClick={()=>stage('compare')}><ArrowLeft {...ico}/>Compare again</button>
   <button className="primary" id="saveChoice" disabled={!draft.confirmed||!draft.note.trim()} onClick={()=>{if(documentChoice(r,draft,today))stage('saved')}}>Record choice<Check {...ico}/></button></div>
 </section>
}
export function Comparison({r,refresh,stage,today,onSwitch}){
 const i=r.med,answers=answersFor(r),items=questions[i],g=guides[i]
 const top=useRef(null)
 useLayoutEffect(()=>{
  if(top.current)top.current.focus({preventScroll:true})
 },[r.step])
 if(!active(r))return <section className="panel reviewBox"><h2>Comparison on hold</h2><p>Check source verification, patient age and treatment context.</p><button onClick={()=>stage('context')}>Return to review</button></section>
 const states=g.options.map(d=>evaluateOption(r,d.id))
 const done=items.filter(q=>validAnswer(q,answers[q.key])).length
 const current=g.options.findIndex(o=>o.id===r.choiceDraft?.id)
 function choose(id){
  if(beginChoice(r,id))stage('choice')
 }
 function consult(){r.drafts[i]={...r.drafts[i],action:'consult',note:r.drafts[i]?.note||'',date:''};stage('plan')}
 if(r.step==='choice'&&current>=0&&states[current].status==='consider')return <div id="decide24"><Decision {...{r,today,refresh,stage}} drug={g.options[current]} result={states[current]}/></div>
 return <div id="decide24" ref={top} tabIndex={-1}>
  <div className="rLine decisionTitle"><button id="back24" onClick={()=>stage('guidance')}><ArrowLeft {...ico}/>{g.current} review</button>
   <span>{g.context} confirmed / Age {r.patient.age}</span>
   <button id="switch24" onClick={onSwitch}>Review {guides[1-i].current.toLowerCase()}<ChevronRight {...ico}/></button>
   <button id="consult24" onClick={consult}><UserRound {...ico}/>Request specialist review</button></div>
  <div className="decisionGrid">
   <div className="comparisonLead">
     <h2>{g.headline}</h2><p>{g.reason}</p>
     <small>{r.source[i].gene} / {r.source[i].function} / Strong CPIC recommendation to consider an alternative</small>
     <small className="live24" role="status">{g.options.map((o,j)=>o.name+' — '+labels[states[j].status]).join(' / ')}</small>
     <button id="jump24" className="jump24" onClick={()=>jump('options24')}>Compare options<ArrowRight {...ico}/></button>
    </div>
   <Checklist {...{r,refresh,items,answers,done}}/>
   <div className="options24" id="options24" tabIndex={-1}>
    <div className="cards24">{g.options.map((drug,j)=><Option key={drug.id} {...{r,drug,choose}} result={states[j]}/>)}</div>
    <div className="rWarn">{g.note}</div>
    <Help g={g} states={states}/>
    <small>Illustrative options only / Verify the full label and patient history before prescribing.</small>
   </div>
  </div>
 </div>
}
