import {useState,useRef,useLayoutEffect} from 'react'
import {createPortal} from 'react-dom'
import {Printer,FileText,CalendarDays,ArrowLeft,ArrowRight,Check,X,BookOpen,ChevronDown} from 'lucide-react'
import {guides} from './decision-model.mjs'
import {names,goals,dateOK,addDays,displayDate,readyCare,newCare,finalize} from './care-model.mjs'
const icon={size:18,strokeWidth:1.8,'aria-hidden':true}
function Language({lang,set}){
 return <div role="group" className="lang25" aria-label="Handout language">
 {['en','es'].map(v=><button type="button" key={v} id={'lang-'+v} lang={v} aria-pressed={v===lang} onClick={()=>set(v)}>{v==='es'?'Español':'English'}</button>)}</div>
}
function Paper({id,care,today,saved=false,completed=false}){
 const es=care.lang==='es',statin=id==='ato'||id==='prav',tic=id==='tic'
 const phrase=(en,sp)=>es?sp:en
 const current=statin?phrase('simvastatin','simvastatina'):'clopidogrel'
 const drug=es?names[id]:guides[Number(statin)].options.find(o=>o.id===id).name.toLowerCase()
 const title=phrase('Your medication plan','Su plan de medicamentos')
 return <article className="paper25" lang={care.lang} aria-label={title}>
  <div className="paperTop"><strong>Telesphoros</strong><span>{saved?phrase('Example only','Solo un ejemplo'):phrase('Draft example','Borrador de ejemplo')}</span></div>
  <h2>{title}</h2>
  <p>{phrase('Your care team is considering','Su equipo de salud está considerando usar')} <b>{drug}</b> {phrase('instead of','en lugar de')} <b>{current}</b>.</p>
  <section><h3>{phrase('Why consider a change?','¿Por qué considerar un cambio?')}</h3>
   <p>{statin?phrase('Your genetic test suggests that simvastatin may be more likely to cause muscle problems for you.','Según su prueba genética, la simvastatina podría aumentar su riesgo de problemas musculares.'):phrase('Your genetic test suggests that clopidogrel may give you less protection against blood clots after your stent.','Según su prueba genética, el clopidogrel podría protegerle menos contra los coágulos después de la colocación del stent.')}</p>
  </section>
  <section><h3>{phrase('What to do now','Qué hacer ahora')}</h3>
   <p>{phrase('Follow your current prescription. Before any change, ask your care team to confirm the dose and when to stop and start each medicine.','Siga su receta actual. Antes de hacer cambios, confirme con su equipo la dosis y cuándo dejar o empezar a tomar cada medicamento.')}</p>
  </section>
  <section className="warn25"><h3>{phrase('When to get help','Cuándo buscar ayuda')}</h3>
   <p>{statin?phrase('Call your doctor right away for unexplained muscle pain or weakness, especially with fever.','Llame a su médico de inmediato si tiene dolor o debilidad muscular sin explicación, especialmente si tiene fiebre.'):phrase('Get emergency help for severe bleeding or bleeding that will not stop.','Busque atención de emergencia si tiene sangrado abundante o que no se detiene.')}{tic&&phrase(' Call your doctor right away for new shortness of breath.',' Llame a su médico de inmediato si empieza a sentir falta de aire.')}</p>
  </section>
  <section className="next25"><h3>{completed?phrase('Follow-up completed','Seguimiento completado'):phrase('Follow-up','Seguimiento')}</h3>
   {!completed&&<strong>{dateOK(care.date,today)?displayDate(care.date,care.lang):phrase('Date pending','Fecha pendiente')}</strong>}
   <p>{care.targets.map(i=>goals[id][i][Number(es)]).join(' / ')}</p>
  </section>
  <footer>{phrase('For discussion only. This example is not a prescription.','Solo para conversar con su equipo. Este ejemplo no es una receta médica.')}</footer>
 </article>
}
function Preview({close,...props}){
 const ref=useRef(null)
 useLayoutEffect(()=>{const el=ref.current;el.showModal();return ()=>el.close()},[])
 return createPortal(<><dialog ref={ref} className="preview25" aria-label="Print preview" onCancel={close}>
  <div className="rLine"><h2>Print preview</h2><button id="close25" aria-label="Close preview" onClick={close}><X {...icon}/></button></div>
  <Paper {...props}/>
  {props.saved?<button className="primary" id="print25" onClick={()=>window.print()}><Printer {...icon}/>Print handout</button>:<div className="rLine"><small>Save the plan to print.</small><button onClick={close}>Back to plan</button></div>}
 </dialog></>,document.body)
}
function Handout({set, ...props}){
 const [preview,show]=useState(false)
 return <section className="panel handout25">
  <div className="rLine"><h2><BookOpen {...icon}/>Patient handout</h2><div className="tools25"><Language lang={props.care.lang} set={set}/><button id="preview25" onClick={()=>show(true)}><Printer {...icon}/>Print preview</button></div></div>
  <Paper {...props}/>

  {createPortal(<div className="printed25"><Paper {...props}/></div>,document.body)}
  {preview&&<Preview {...props} close={()=>show(false)}/>}
 </section>
}
export function SavedCare({plan,today}){
 const [lang,set]=useState(plan.care.lang),t=plan.reminder
 return <div className="saved25">
  <div className="rLine"><strong>{t.due?'Follow-up / '+displayDate(t.due):'Follow-up completed'}</strong>
  <button id="openFollow25" onClick={()=>window.careQueue.open(t)}>View follow-up<ArrowRight {...icon}/></button></div>
  <p>{t.goal}</p>
  <details><summary>Clinical note<ChevronDown {...icon}/></summary><p>{plan.care.note}</p><p>{plan.note}</p></details>
  <Handout id={plan.drugId} set={set} care={{...plan.care,date:t.due,lang}} saved completed={!t.due} today={today}/>
 </div>
}
export function CareEditor({r,today,drug,result,refresh,stage}){
 const d=r.choiceDraft
 const c=d.care??={...newCare(r,today),lang:d.example||'en'}
 const [error,fail]=useState(false)
 const edit=fields=>{Object.assign(c,fields);d.confirmed=false;refresh()}
 const validDate=dateOK(c.date,today)
 const valid=readyCare(c,d.id,today)&&!!d.note.trim()
 const pick=i=>edit({targets:c.targets.includes(i)?c.targets.filter(t=>t!==i):[...c.targets,i].sort()})
 function save(){
  if(finalize(r,d,today,window.careQueue.attach))stage('saved')
  else fail(true)
 }
 return <div id="care25">
  <div className="rLine careBar"><button id="edit24" onClick={()=>stage('compare')}><ArrowLeft {...icon}/>Edit checklist</button>
   <strong>{guides[r.med].current} → {drug.name}</strong><small>{d.example?'Sample checklist completed':'Checklist reviewed'} / {r.source[r.med].gene} / {r.source[r.med].function}</small></div>
  <div className="careGrid">
  <div className="author25">
   <section className="panel note25">
    <div className="rLine"><h2><FileText {...icon}/>Clinical note</h2><small>Chart only</small></div>
    <label>Proposed change<textarea id="note25" rows={3} maxLength={650} value={c.note} onChange={e=>edit({note:e.target.value})}/></label>
    <label>Why this option?<textarea id="rationale24" rows={2} maxLength={500} placeholder="Add patient-specific reasoning" value={d.note} onChange={e=>{d.note=e.target.value;edit({})}}/></label>
    <details><summary>{r.med?'Starting':'Maintenance'} reference / {result.dose}<ChevronDown {...icon}/></summary>
     <p>{result.detail}</p><p>{guides[r.med].note}</p><p>{drug.monitor}</p><a target="_blank" rel="noreferrer" href={drug.ref}>U.S. label / {drug.name}</a></details>
   </section>
   <section className="panel follow25">
    <div className="rLine"><h2><CalendarDays {...icon}/>Follow-up</h2><small>Assigned to you</small></div>
    <div className="dates25"><label>Review date<input id="date25" type="date" min={today} value={c.date} onChange={e=>edit({date:e.target.value})}/></label>
     <div className="quick25" role="group" aria-label="Time from demo visit">{[7,14,28].map(n=><button key={n} data-offset={n} aria-pressed={c.date===addDays(today,n)} onClick={()=>edit({date:addDays(today,n)})}>{n/7} {n===7?'week':'weeks'}</button>)}</div></div>
    <small className={validDate?'':'red'}>{validDate?'Editable example from '+displayDate(today):'Choose a date on or after '+displayDate(today)}</small>
    <fieldset><legend>What to monitor</legend>{goals[d.id].map(([label],i)=><label key={i}><input type="checkbox" checked={c.targets.includes(i)} onChange={()=>pick(i)}/>{label}</label>)}</fieldset>
    {!c.targets.length&&<small role="alert">Select at least one outcome.</small>}
   </section>
  </div>
  <Handout id={d.id} care={c} today={today} set={lang=>{if(c.lang!==lang)edit({lang})}}/>
  </div>
  <section className="panel finish25"><div><label className="confirm24"><input type="checkbox" id="confirm24" checked={d.confirmed} disabled={!valid} onChange={e=>{d.confirmed=e.target.checked;refresh()}}/>I reviewed the medication list, risks, dose, transition, handout and follow-up.</label>
  <small>{!valid?'Complete the note, rationale, date and monitoring choices.':'Session only. No order, appointment or message is sent.'}</small>
  {error&&<p role="alert">Unable to save. Check the patient and decision before trying again.</p>}</div>
  <button className="primary" id="saveChoice" disabled={!valid||!d.confirmed} onClick={save}>Save plan &amp; schedule<Check {...icon}/></button></section>
 </div>
}
