import {createRoot} from 'react-dom/client'
import {useState,useLayoutEffect,useRef} from 'react'
import {ArrowLeft,ArrowRight,Check,ChevronRight,ClipboardList,Clock3,MessageSquareText,ShieldCheck,TriangleAlert,HeartPulse,Phone,Signal,Wifi,BatteryFull,FileCheck2} from 'lucide-react'
import {tx,questions,stages,drugES,pathFor,valid,update,formatAnswer,submission,metricLabel,optionsFor} from './patient-model.mjs'
const ico={size:21,strokeWidth:1.8,'aria-hidden':true}
function Flow({ctx,invite,onSend,onLeave,initial}){
 const [lang,setLang]=useState(initial),[key,step]=useState(invite?'sms':'welcome'),[a,set]=useState({}),[bounce,edit]=useState(false),[error,warn]=useState(false)
 const top=useRef(null),L=(en,es)=>lang==='es'?es:en
 const path=pathFor(ctx,a),q=questions[key],index=path.indexOf(key),stage=q?.group??4
 const danger=a.safety==='yes'||a.safety==='unknown',drug=lang==='es'?drugES[ctx.drug]||ctx.drug:ctx.drug
 const title=key==='sms'?L('SMS invitation','Invitación por SMS'):L('Medication check-in','Seguimiento de su medicamento')
 const go=k=>{warn(false);step(k)}
 const change=(k,v)=>{warn(false);set(prev=>update(ctx,prev,k,v))}
 const missing=path.find(k=>!valid(ctx,a,k))
 const next=()=>{
  if(!valid(ctx,a,key)){warn(true);return}
  go(bounce?(missing||'review'):path[index+1]||'review')
 }
 const back=()=>{
  if(bounce&&!missing){edit(false);go('review');return}
  edit(false)
  go(key==='review'?path.at(-1):index>0?path[index-1]:'welcome')
 }
 function send(){
  const data=submission(ctx,a,lang)
  if(!data||!onSend(data)){warn(true);return}
  set({});go('done')
 }
 useLayoutEffect(()=>{
  document.documentElement.lang=lang;document.title=title+' | Telesphoros'
 },[lang,key])
 useLayoutEffect(()=>{
  window.scrollTo(0,0);top.current?.focus({preventScroll:true})
 },[key,danger])
 const head=text=><h1 ref={top} tabIndex={-1}>{text}</h1>
 const primary=(id,action,text)=><button id={id} type="button" className="primary" onClick={action}>{text}<ArrowRight {...ico}/></button>
 const emergency=L('Call 911 or your local emergency number now.','Llame ahora al 911 o al número local de emergencias.')
 const warning=L('For an emergency, call 911 or your local emergency number.','En una emergencia, llame al 911 o al número local de emergencias.')
 const preview=L('Demo only. No messages are sent.','Solo demostración. No se envían mensajes.')
 const score=key==='score'
 const choices=optionsFor(ctx,key)
 const select=v=>{
  if(q.multi){const prev=a[key]||[];change(key,prev.includes(v)?prev.filter(x=>x!==v):[...prev,v])}
  else change(key,v)
 }
 return <div className="patient26">
  <div className="top26"><div className="wrap26">
   <div className="brand"><img alt="" src={ctx.mark}/>Telesphoros</div>
   <div className="languages26" role="group" aria-label={L('Language','Idioma')}>{['en','es'].map(x=><button key={x} id={'p-'+x} lang={x} aria-pressed={x===lang} onClick={()=>setLang(x)}>{x==='en'?'English':'Español'}</button>)}</div>
  </div></div>
  {key==='sms'?<div id="sms26" className="invitation26">
   <div className="intro26"><MessageSquareText {...ico} size={36}/>{head(L('SMS invitation preview','Vista previa del SMS'))}
    <p>{L('Open the link in the sample message to try the patient check-in.','Abra el enlace del mensaje de ejemplo para probar el seguimiento del paciente.')}</p>
    <div className="info26"><ShieldCheck {...ico}/>{L('No names, medications or results in the text.','El mensaje no incluye nombres, medicamentos ni resultados.')}</div>
    <small>{preview}</small>
   </div>
   <div className="phone26" lang={lang}>
    <div className="signal26" aria-hidden="true"><b>9:41</b><Signal {...ico} size={15}/><Wifi {...ico} size={15}/><BatteryFull {...ico} size={18}/></div>
    <div className="contact26"><img src={ctx.mark} alt=""/><strong>Telesphoros</strong></div>
    <div className="message26">
     <small>{L('Text message','Mensaje de texto')} / SMS</small>
     <div>{L('Your care team has a few questions for you. Take a moment to check in.','Su equipo de salud tiene unas preguntas para usted. Complete su seguimiento cuando pueda.')}
      <button id="openSms26" onClick={()=>go('welcome')}>{L('Start check-in','Iniciar seguimiento')}<ArrowRight {...ico}/></button>
     </div>
    </div>
    <span className="home26" aria-hidden="true"/>
   </div>
  </div>:<div className="center26">
   {key==='welcome'?<section className="panel page26 welcome26">
    <div className="art26"><HeartPulse {...ico} size={44}/></div>
    <strong className="eyebrow26">{drug}</strong>
    {head(L('How are things going with your medicine?','¿Cómo le va con su medicamento?'))}
    <p>{L('Tell your care team how you feel, about any side effects and how you’re taking your medicine.','Cuéntele a su equipo de salud cómo se siente, si ha tenido efectos secundarios y cómo toma su medicamento.')}</p>
    {ctx.targets?.length>0&&<div className="focus26"><strong>{L('Your care team wants to check','Su equipo quiere revisar')}</strong><p>{ctx.targets.map(pair=>tx(pair,lang)).join(' / ')}</p></div>}
    <div className="info26"><Clock3 {...ico}/>{L('About 2 minutes','Unos 2 minutos')}</div>
    <div className="info26"><ClipboardList {...ico}/>{L('Review your answers before submitting.','Revise sus respuestas antes de enviarlas.')}</div>
    {primary('start26',()=>go('safety'),L('Start check-in','Comenzar'))}
    <small>{L('Use sample answers only. No one is monitoring this demo.','Use solo respuestas de ejemplo. Nadie supervisa esta demostración.')}</small>
   </section>:key==='done'?<section className="panel page26 welcome26" id="done26">
    <div className="art26"><FileCheck2 {...ico} size={43}/></div>
    {head(L('Check-in complete','Seguimiento completado'))}
    <p>{onLeave?L('Your sample answers are ready for review in this demo.','Sus respuestas de ejemplo están listas para revisión en esta demostración.'):L('You finished the sample check-in. Your answers stay on this page until you leave.','Terminó el seguimiento de ejemplo. Sus respuestas solo se conservan hasta que salga de esta página.')}</p>
    <p>{L('No one was notified. For questions or new symptoms, contact your care team directly.','Nadie recibió una notificación. Si tiene preguntas o síntomas nuevos, comuníquese directamente con su equipo de salud.')}</p>
    {onLeave?primary('handoff26',onLeave,L('Preview clinician review','Ver la revisión clínica')):<button id="again26" onClick={()=>{edit(false);go('welcome')}}>{L('Try again','Volver a empezar')}</button>}
   </section>:danger?<section className="panel page26 danger26" role="alert">
    <TriangleAlert {...ico} size={42}/>{head(emergency)}
    <p>{L('Do not wait for a reply here. This demo cannot call for help or alert your care team.','No espere una respuesta aquí. Esta demostración no puede llamar para pedir ayuda ni avisar a su equipo de salud.')}</p>
    <button id="correct26" onClick={()=>{set({});edit(false);go('safety')}}><ArrowLeft {...ico}/>{L('I selected the wrong answer','Me equivoqué de respuesta')}</button>
   </section>:<>
    <div className="stage26"><strong>{drug}</strong><span>{L('Step','Paso')} {stage+1} {L('of','de')} 5 / {tx(stages[stage],lang)}</span>
     <div className="meter26" aria-hidden="true">{stages.map((_,i)=><i key={i} data-filled={i<=stage}/>)}</div>
    </div>
    {key==='review'?<section className="panel page26" id="review26">
     {head(L('Review your answers','Revise sus respuestas'))}
     <p>{L('Select any answer to change it.','Seleccione una respuesta para cambiarla.')}</p>
     {a.severity==='Severe'&&<div className="attention26">{L('Contact your care team now about severe symptoms.','Comuníquese ahora con su equipo por los síntomas intensos.')} {warning}</div>}
     <div className="answers26">{path.map(k=><button key={k} id={'edit-'+k} onClick={()=>{edit(true);go(k)}}><span><small>{tx(questions[k].label,lang)}</small>{formatAnswer(ctx,a,k,lang)}</span><ChevronRight {...ico}/></button>)}</div>
     <small>{preview}</small>
     {error&&<p role="alert">{L('This follow-up has changed. Reopen the current visit.','El seguimiento cambió. Vuelva a abrir la visita actual.')}</p>}
     <div className="actions26"><button onClick={back}><ArrowLeft {...ico}/>{L('Back','Atrás')}</button>{primary('sendAnswers',send,L('Submit answers','Enviar respuestas'))}</div>
    </section>:<section className="panel page26" id="patientCheck">
     {head(tx(q.title,lang))}
     {key==='safety'&&<div className="signs26">
      <p>{L('Trouble breathing','Dificultad para respirar')}</p><p>{L('Chest pain or pressure','Dolor o presión en el pecho')}</p><p>{L('Bleeding that won’t stop','Sangrado que no se detiene')}</p>
     </div>}
     {key==='symptom'&&<small>{L('If you are having trouble breathing or bleeding that won’t stop, call 911 now.','Si le cuesta respirar o tiene un sangrado que no para, llame al 911 ahora.')}</small>}
     {key==='measurement'&&<p>{ctx.metrics.map(([code,,u])=>metricLabel(code,lang)+' ('+u+')').join(' / ')}</p>}
     {q.hint&&<p>{tx(q.hint,lang)}</p>}
     {q.multi&&<p>{L('Select all that apply.','Seleccione todas las que correspondan.')}</p>}
     <div className={'choices26 '+(score?'score26':q.multi?'multi26':'')} role="group" aria-label={tx(q.title,lang)}>
      {choices.map(({key:v,text})=>{
       const selected=q.multi?!!a[key]?.includes(v):a[key]===v
       return <button key={v} id={'a-'+v.replaceAll(' ','-')} type="button" aria-pressed={selected} onClick={()=>select(v)}>{tx(text,lang)}{!score&&(selected||q.multi)&&<span className="check26">{selected&&<Check {...ico} size={18}/>}</span>}</button>
      })}
     </div>
     {key==='symptom'&&a.symptom?.includes('Other')&&<label>{L('Other symptom (sample only)','Otro síntoma (solo un ejemplo)')}<input id="other26" autoComplete="off" maxLength={100} value={a.other||''} onChange={e=>change('other',e.target.value)}/></label>}
     {key==='measurement'&&a.measurement==='yes'&&<div className="fields26">
      {ctx.metrics.map(([code,,unit],i)=><label key={code}>{metricLabel(code,lang)} ({unit})<input id={'value26-'+i} inputMode="decimal" autoComplete="off" maxLength={9} value={a.values?.[i]||''} onChange={e=>{const vals=[...(a.values||[])];vals[i]=e.target.value;change('values',vals)}}/></label>)}
      <label>{L('Date measured','Fecha de medición')}<input id="date26" type="date" max={ctx.today} value={a.date||''} onChange={e=>change('date',e.target.value)}/></label>
      <small>{L('Demo date','Fecha de ejemplo')} / {ctx.today}</small>
     </div>}
     {a.severity==='Severe'&&<div role="alert" className="attention26">{L('Contact your care team now. Do not wait for a reply here.','Comuníquese ahora con su equipo de salud. No espere una respuesta aquí.')} {warning}</div>}
     {error&&<p role="alert" className="error26">{key==='measurement'&&a.measurement==='yes'?L('Check the result and date, or choose the option to skip.','Revise el resultado y la fecha o indique que no lo tiene a mano.'):L('Please complete this answer to continue.','Complete esta respuesta para continuar.')}</p>}
     <div className="actions26"><button onClick={back} id="back26"><ArrowLeft {...ico}/>{L('Back','Atrás')}</button>
      {primary('next26',next,bounce&&!missing?L('Review','Revisar'):L('Continue','Continuar'))}</div>
    </section>}
   </>}
   {!danger&&<div className="safety26"><Phone {...ico} size={16}/>{warning}</div>}
  </div>}
  {onLeave&&key!=='done'&&!danger&&<div className="leave26"><button id="flowBack" onClick={onLeave}>{L('Exit demo','Salir de la demostración')}</button></div>}
 </div>
}
export function mountPatient(node,props){
 const root=createRoot(node)
 root.render(<Flow {...props}/>)
 return ()=>root.unmount()
}
