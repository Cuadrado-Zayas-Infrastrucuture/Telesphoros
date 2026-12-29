import {Review,reportState,reopenPlan} from './review'
import {useState,useRef,useEffect,useLayoutEffect} from 'react'
import {createRoot} from 'react-dom/client'
import {ArrowLeft,ArrowRight,ArrowDownLeft,ArrowUpRight,UserPlus,FileText,Search,ChevronRight,Check,ChevronDown,FileUp,ClipboardList,Inbox,Clock3,X,Paperclip} from 'lucide-react'
import {blank,normalize,clean,identify,dateLabel,checkReport,steps,titles,modes,destination,ready,inspect,resumeDraft} from './intake-model.mjs'

const icon={size:18,strokeWidth:1.8,'aria-hidden':true}
const icons={incoming:ArrowDownLeft,outgoing:ArrowUpRight,report:FileUp,register:UserPlus}
const registry=[],cases=[],drafts=new Map()
let root,live=null,screen='',selected=null,serial=0
const newDraft=kind=>({...blank(kind),key:++serial})
const dirty=d=>d&&!(d.kind==='register'&&d.person)&&(d.person||d.first||d.last||d.dob||d.search||d.provider||d.question||d.report||d.medicine)
const save=()=>{if(dirty(live)){drafts.delete(live.key);drafts.set(live.key,live)}}
const byDate=()=>Array.from(drafts.values()).reverse()
const label=p=>p?dateLabel(p.dob)+(p.id?' / '+p.id:' / New patient'):''
const localDate=raw=>new Date(raw+' 12:00:00 UTC').toISOString().slice(0,10)
const modeForHash={'#intake':'incoming','#outgoing':'outgoing','#upload':'report','#registration':'register'}
if(modeForHash[location.hash]){live=newDraft(modeForHash[location.hash]);screen='edit'}
if(location.hash==='#referrals')screen='list'
if(['#review','#physician','#conflict','#decision','#lipids','#plan','#plan-es'].includes(location.hash))screen='pgx'

function Uploader({support=false,onFile,onBusy,onError}){
 const [error,setError]=useState(''),[drag,setDrag]=useState(false),[loading,load]=useState(false)
 const id=support?'supportFile':'reportFile',token=useRef(0)
 useEffect(()=>()=>{token.current++},[])
 async function pick(files){
  if(loading||!files?.length)return
  if(files.length!==1){onError(true);setError('Choose one file at a time.');return}
  const file=files[0],n=++token.current
  setError('');onError(false);load(true);onBusy(true)
  try{
   const result=await inspect(file,support)
   if(n===token.current)onFile(result)
  }catch(e){if(n===token.current){setError(e instanceof Error?e.message:'Choose another file.');onError(true)}}
  finally{if(n===token.current){onBusy(false);load(false)}}
 }
 return <div className="fileField">
  <input type="file" id={id} hidden aria-label={support?'Supporting PDF':'PGx report file'} accept={support?'.pdf':'.pdf,.json'} onChange={e=>{pick(e.target.files);e.target.value=''}}/>
  <button type="button" className={support?'supportButton':'dropReport'} data-drag={drag} disabled={loading}
   onDragOver={e=>{e.preventDefault();setDrag(true)}} onDragLeave={()=>setDrag(false)}
   onDrop={e=>{e.preventDefault();setDrag(false);pick(e.dataTransfer.files)}} onClick={()=>document.getElementById(id).click()}>
   {support?<><Paperclip {...icon}/>Attach supporting PDF</>:<><FileUp {...icon} size={30}/><strong>{loading?'Checking file…':'Drop a PGx report here'}</strong><span>Browse files</span><small>PDF or JSON / Up to 10 MiB</small></>}
  </button>
  {error&&<div role="alert" className="red">{error}<button type="button" onClick={()=>{setError('');onError(false)}}>Dismiss</button></div>}
 </div>
}

function Facts({pairs}){
 return <dl className="inFacts">{pairs.filter(([,v])=>v).map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
}
function Summary({d,person,edit=null}){
 const referral=steps(d.kind).includes('referral')
 const row=(step,title,content)=><section className="inReview"><div className="inLine"><h3>{title}</h3>{edit&&<button onClick={()=>edit(step)}>Edit {step==='report'?'report':titles[step].toLowerCase()}</button>}</div>{content}</section>
 return <>
 {row('patient','Patient',<Facts pairs={[[person?.name,label(person)],['Sex',person?.sex]]}/>)}
 {referral&&row('referral',modes[d.kind],<Facts pairs={[[d.kind==='incoming'?'From':'To',d.provider],['Priority',d.priority],['Question',d.question],['Medications',d.medicine],['Supporting file',d.support?.name]]}/>)}
 {d.kind!=='register'&&row('report','PGx report',<Facts pairs={d.report?[
  ['File',d.report.name],['Identity',checkReport(person,d.report)],['Lab',d.report.lab],['Panel',d.report.genes],['Review',d.kind==='outgoing'?'Sample attachment only':'Independent review required']
 ]:[['Attachment','No report attached']]}/>)}
 </>
}
function Intake({people,today,home,openChart}){
 const [invalidFile,setInvalid]=useState(false)
 const [d,replace]=useState(live),[page,show]=useState(screen),[busy,setBusy]=useState(false),[category,filter]=useState('All')
 useEffect(()=>{
  const block=e=>{if(e.dataTransfer?.types.includes('Files'))e.preventDefault()}
  window.addEventListener('dragover',block);window.addEventListener('drop',block)
  return ()=>{window.removeEventListener('dragover',block);window.removeEventListener('drop',block)}
 },[])
 const [switchTo,promptSwitch]=useState(''),[toChange,setChange]=useState(false)
 const title=useRef(null)
 const update=next=>{live=next;replace(next)}
 const navigate=next=>{setInvalid(false);screen=next;show(next);promptSwitch('');setChange(false)}
 const start=(kind='incoming',person=null)=>{update({...newDraft(kind),person,newPerson:!person&&kind==='register'});navigate('edit')}
 const close=()=>{if(page==='edit')save();live=null;screen='';home()}
 const goList=()=>{if(page==='edit')save();live=null;filter('All');navigate('list')}
 const resume=row=>{update(resumeDraft(row,people,today));navigate('edit')}
 const open=row=>{selected=row;navigate('detail')}
 const personState=d?identify(d,people,today):{},person=personState.person
 const kind=d?.kind,step=d?.step,flow=kind?steps(kind):[],index=flow.indexOf(step)
 const patch=fields=>update({...d,confirmed:false,sharing:false,...fields})
 const go=s=>{if(step===s)return;setInvalid(false);patch({step:s});setChange(false);promptSwitch('')}
 const selectedMode=next=>{
  if(kind===next)return
  if(dirty(d))promptSwitch(next)
  else start(next)
 }
 const pick=p=>{
  if(d.kind==='register'){
   drafts.delete(d.key)
   update({...blank('register'),person:p,key:d.key,newPerson:false})
  }else patch({newPerson:false,person:p,search:'',distinct:false})
  setChange(false)
 }
 const changePatient=()=>{update({...blank(kind),newPerson:false,key:d.key});drafts.delete(d.key);setChange(false)}
 const valid=d&&ready(d,person)
 const bound=d&&(d.report||d.provider||d.medicine||d.question||d.support)
 const locked=d?.newPerson&&bound&&person
 const registered=kind==='register'&&person?.id
 const check=checkReport(person,d?.report)
 const sample=wrong=>{
  setInvalid(false)
  const subject=wrong?people.find(p=>p.id!==person.id&&normalize(p.name)!==normalize(person.name)):person
  patch({report:{name:wrong?'different-patient.pdf':'sample-pgx.pdf',format:'PDF',sample:true,subject,lab:'Demo Genetics Lab',genes:'CYP2C19 / SLCO1B1',date:'Dec 18, 2026'}})
 }
 function submit(){
  if(live!==d||busy||!valid.all||cases.some(c=>c.key===d.key))return
  let linked=person
  if(!person.id){
   linked={...person,id:'DEMO-'+(7001+registry.length)}
   registry.push(linked);people.unshift(linked)
  }
  selected={...d,person:linked,route:destination(d),id:'IN-'+String(d.key).padStart(4,'0')}
  cases.unshift(selected);drafts.delete(d.key)
  live=null;navigate('receipt')
 }
 useLayoutEffect(()=>{window.scrollTo(0,0);title.current?.focus({preventScroll:true})},[page,step,kind,d?.newPerson])
 const action=(id,text,fn,disabled=false)=><button id={id} className="primary" disabled={disabled||busy} onClick={fn}>{text}<ArrowRight {...icon}/></button>
 const mainTitle=page==='list'?'Intake queue':page==='receipt'?'Intake saved':page==='detail'?'Intake details':'Patient intake'
 const header=<><div className="inLine inNav">
  <button id="queueBack" onClick={close} disabled={busy}><ArrowLeft {...icon}/>Work queue</button>
  {page==='edit'?<button id="pauseIntake" disabled={busy||!dirty(d)} onClick={close}>Save &amp; exit</button>:action('startAnother','New intake',()=>start())}
 </div>
 <div className="inLine inTitle"><h1 id="deskTitle" ref={title} tabIndex={-1}>{mainTitle}</h1>
 {page!=='list'&&<button id="intakeQueue" onClick={goList} disabled={busy}><Inbox {...icon}/>Intake queue{cases.length+drafts.size?' ('+(cases.length+drafts.size)+')':''}</button>}</div></>
 const draftName=c=>c.person?.name||clean(c.first+' '+c.last)||'Patient not selected'
 const draftLink=c=><button className="intakeRow" key={c.key} onClick={()=>resume(c)}><Clock3 {...icon}/><span><strong>{draftName(c)}</strong><small>{modes[c.kind]} / {titles[c.step]}</small></span><span>Resume</span><ChevronRight {...icon}/></button>
 if(page==='pgx')return <Review record={selected} people={people} today={today} home={()=>{
   if(selected?.returnPlan){selected=null;close()}
   else if(selected?.labEntry){screen='';openChart(selected.person.chart,'Lab')}
   else if(selected)navigate('detail')
   else close()
  }}/>
 if(page==='list'){
  const list=cases.filter(c=>category==='All'||c.route===category)
  return <div className="intakeUI">{header}
   <section id="intakeList" className="panel inPane">
   <div className="inLine"><h2>Saved work</h2><label className="inSelect"><select aria-label="Filter intake queue" value={category} onChange={e=>filter(e.target.value)}>{['All','Drafts','Incoming referrals','PGx review','Outbox','Patient registry'].map(s=><option key={s}>{s}</option>)}</select><ChevronDown {...icon}/></label></div>
   {['All','Drafts'].includes(category)&&byDate().map(draftLink)}
   {list.map(c=><button className="intakeRow" key={c.key} onClick={()=>open(c)}><FileText {...icon}/><span><strong>{c.person.name}</strong><small>{modes[c.kind]} / {c.priority==='High'?'High priority / ':''}{c.id}</small></span><span>{c.route}</span><ChevronRight {...icon}/></button>)}
   {!list.length&&(!drafts.size||!['All','Drafts'].includes(category))&&<div className="inEmpty">No intake records in this view</div>}
   </section><small className="inHint">This session only / Nothing sent externally</small></div>
 }
 if(page==='receipt'||page==='detail'){
  const c=selected
  return <div className="intakeUI">{header}<div className="inGrid"><section className="panel inPane" id="receipt">
   <div className="inLine"><h2>{c.route}</h2><strong>{c.id}</strong></div>
   <div className="inStatus">{c.kind==='outgoing'?'Prepared locally / Nothing sent':c.kind==='register'?'Registered in this session':c.report?reportState(c)||'On hold for independent report review':'Awaiting intake review'}</div>
   <Summary d={c} person={c.person}/>
  </section><aside className="panel inPane inAside"><h2>Next action</h2>
   {c.route==='PGx review'&&<button className="primary" id="reviewIntake" onClick={()=>navigate('pgx')}>Review PGx report<ChevronRight {...icon}/></button>}
   <button className={c.route==='PGx review'?'':'primary'} onClick={goList}>View intake queue<ChevronRight {...icon}/></button>
   <button onClick={()=>start('outgoing',c.person)}>Prepare outgoing referral<ArrowUpRight {...icon}/></button>
   <button onClick={()=>start('report',c.person)}>Add another report<FileUp {...icon}/></button>
   {c.person.chart&&<button onClick={()=>{live=null;screen='';openChart(c.person.chart)}}>Open existing chart<ChevronRight {...icon}/></button>}
   <small>Session only / No chart changes</small></aside></div></div>
 }
 const found=people.filter(p=>normalize(p.name+' '+p.id).includes(normalize(d.search)))
 const text=(field,id,caption,options={})=><label>{caption}<input id={id} disabled={!!(busy||(step==='patient'&&bound))} value={d[field]} maxLength={90} autoComplete="off" onChange={e=>patch({[field]:e.target.value,distinct:false})} {...options}/></label>
 const select=(field,caption,values)=><label>{caption}<span className="inSelect"><select id={field} disabled={!!(busy||(step==='patient'&&bound))} value={d[field]} onChange={e=>patch({[field]:e.target.value})}>{values.map(v=><option key={v}>{v}</option>)}</select><ChevronDown {...icon}/></span></label>
 const choose=p=><button key={p.id} className="intakeRow pickPerson" onClick={()=>pick(p)}><span><strong>{p.name}</strong><small>{label(p)}</small></span><ChevronRight {...icon}/></button>
 const sampleReferral=()=>update({...d,person:people.find(p=>p.id==='DEMO-0042'),step:'referral',provider:'Demo Cardiology',question:'Review the medication list alongside the PGx report.',medicine:'Clopidogrel, simvastatin'})
 const issue=personState.possible
 const referral=kind==='incoming'||kind==='outgoing'
 return <div className="intakeUI">{header}
  <div className="inModes" role="group" aria-label="Intake type">{Object.entries(modes).map(([key,name])=>{
   const Symbol=icons[key]
   return <button key={key} id={'mode-'+key} aria-pressed={kind===key} disabled={busy} onClick={()=>selectedMode(key)}><Symbol {...icon}/>{name}</button>
  })}</div>
  {switchTo&&<div className="inPrompt"><strong>Save this draft and switch?</strong><button onClick={()=>promptSwitch('')}>Stay here</button><button className="primary" onClick={()=>{save();start(switchTo)}}>Save and switch</button></div>}
  <div className="inGrid"><section className="panel inPane">
   <nav className="inSteps" aria-label="Intake steps">{flow.map((s,i)=><button key={s} data-step={s} aria-current={step===s?'step':undefined} disabled={i>index||busy} onClick={()=>go(s)}>{i<index?<Check {...icon}/>:i+1+' '}{titles[s]}</button>)}</nav>
   {step==='patient'&&<>
    {d.newPerson&&!locked?<><div className="inLine"><h2>Register a patient</h2><button onClick={()=>{if(bound)setChange(true);else update({...blank(kind),newPerson:false,key:d.key})}}>Search instead</button></div>
     <div className="inFields">{text('first','firstName','First name',{maxLength:45})}{text('last','lastName','Last name',{maxLength:55})}
     {text('dob','dob','Date of birth',{type:'date',min:'1900-01-01',max:today})}{select('sex','Sex',['Not recorded','Female','Male','Unknown'])}</div>
     {issue&&<div className="inWarning"><strong>{personState.exact?'Matching patient found':'Possible duplicate'}</strong><div>{issue.name} / {label(issue)}</div><button id="useMatch" onClick={()=>{if(bound&&!personState.exact)setChange(true);else pick(issue)}}>Use existing patient<ChevronRight {...icon}/></button>
     {!personState.exact&&<label className="inCheck"><input type="checkbox" checked={d.distinct} onChange={e=>patch({distinct:e.target.checked})}/>I verified this is a different patient</label>}</div>}
    </>:person?<><h2>{registered?'Already registered':'Confirm patient'}</h2><div className="inIdentity"><strong>{person.name}</strong><small>{label(person)}</small><button id="changePerson" onClick={()=>{if(bound)setChange(true);else changePatient()}}>Change patient</button></div></>:
    <><div className="inLine"><h2>Find a patient</h2><button id="newPerson" onClick={()=>patch({newPerson:true})}><UserPlus {...icon}/>Register new</button></div>
     <label className="inSearch"><Search {...icon}/><input type="search" id="patientLookup" value={d.search} onChange={e=>patch({search:e.target.value})} placeholder="Search by name or patient ID" aria-label="Find a patient by name or ID" autoComplete="off"/></label>
     <div className="inChoices">{found.map(choose)}{!found.length&&<div className="inEmpty">No match found<button onClick={()=>patch({newPerson:true})}>Register new patient<ChevronRight {...icon}/></button></div>}</div></>}
    {toChange&&<div className="inPrompt"><strong>Clear patient-specific details and files?</strong><button onClick={()=>setChange(false)}>Cancel</button><button id="clearPatient" onClick={changePatient}>Clear and change</button></div>}
   </>}
   {step==='referral'&&<>
    <h2>{kind==='incoming'?'Referral details':'Prepare a referral'}</h2>
    <div className="inFields">
     {text('provider','provider',kind==='incoming'?'Referring clinician or clinic':'Receiving clinician or clinic',{placeholder:'Enter name',list:'clinicChoices'})}
     <datalist id="clinicChoices"><option>Demo Cardiology</option><option>Demo Genetics</option><option>Demo Primary Care</option></datalist>
     {select('priority','Priority',['Routine','High'])}
     <label className="inFull">Clinical question<textarea id="question" disabled={busy} value={d.question} maxLength={600} placeholder="What should the reviewer address?" onChange={e=>patch({question:e.target.value})}/></label>
     <div className="inFull">{text('medicine','medicine','Relevant medications (optional)',{placeholder:'Medication names',maxLength:240})}</div>
    </div>
    {d.support?<div className="inLine"><span>{d.support.name}</span><button onClick={()=>patch({support:null})}>Remove file<X {...icon}/></button></div>:<Uploader support onFile={support=>patch({support})} onBusy={setBusy} onError={setInvalid}/>}
   </>}
   {step==='report'&&<>
    <div className="inLine"><h2>PGx report</h2><small>{referral?'Optional':'Required'}</small></div>
    {!d.report?<><Uploader onFile={report=>patch({report})} onBusy={setBusy} onError={setInvalid}/>
      <div className="inSamples"><strong>Try a synthetic report</strong><button id="sampleReport" className="outline" disabled={busy} onClick={()=>sample(false)}>Matching report</button><button id="wrongReport" disabled={busy} onClick={()=>sample(true)}>Different patient</button></div>
      <small>Offline AI extraction preview uses sample reports only.</small>
     </>:<div id="reportCheck">
      <div className="inLine"><strong>{d.report.name}</strong><button id="removeReport" onClick={()=>patch({report:null})}>Remove report<X {...icon}/></button></div>
      <div className={check==='Matched'?'inStatus':'inWarning'}>
       <strong>{check==='Mismatch'?'Mismatch / Patient identity differs':check==='Matched'?'Patient matched / Verify before routing':'Unverified / Manual review required'}</strong>
       {d.report.sample?<><Facts pairs={[[ 'Report patient',d.report.subject.name],['Birth date',dateLabel(d.report.subject.dob)],['Patient ID',d.report.subject.id],['Lab',d.report.lab],['Report date',d.report.date],['Genes',d.report.genes]]}/>
        <small>{check==='Mismatch'?'Remove this report and select the correct one.':'Simulated AI extraction / No clinical interpretation'}</small></>:
        <div>{kind==='outgoing'?'Remove this unverified attachment to continue.':'File details only. Hold for independent identity and content review.'}</div>}
      </div>
     </div>}
   </>}
   {step==='review'&&<>
    <h2>Review before saving</h2><Summary d={d} person={person} edit={go}/>
    <label className="inCheck"><input type="checkbox" id="confirmIntake" checked={d.confirmed} onChange={e=>update({...d,confirmed:e.target.checked})}/>{check==='Unverified'?'I confirm the intended patient and the hold for manual review.':'I checked the patient and intake details.'}</label>
    {kind==='outgoing'&&<label className="inCheck"><input type="checkbox" id="sharingCheck" checked={d.sharing} onChange={e=>update({...d,sharing:e.target.checked})}/>I verified the recipient and permission to share in this demo.</label>}
   </>}
   <div className="inActions">{index>0&&<button disabled={busy} onClick={()=>go(flow[index-1])}><ArrowLeft {...icon}/>Back</button>}
    {registered?action('reusePerson','Start incoming referral',()=>start('incoming',person)):step==='review'?action('submitIntake',kind==='outgoing'?'Save to outbox':kind==='register'&&!person.id?'Register patient':'Confirm intake',submit,!valid.all):
     action('advance',step==='report'&&!d.report&&referral?'Continue without report':flow[index+1]==='review'?'Review intake':'Continue',()=>go(flow[index+1]),!valid[step]||toChange||invalidFile)}
   </div>
  </section>
  <aside className="inSide">
   <section className="panel inPane inAside">
    <h2>{person?'Selected patient':'Intake overview'}</h2>
    {person?<div className="inPerson"><strong>{person.name}</strong><small>{label(person)}</small></div>:
     <small>{kind==='incoming'?'Choose an existing patient or register a new one.':kind==='outgoing'?'Prepare a referral for another clinician.':kind==='register'?'Check for matches before adding a patient.':'Attach a report for independent review.'}</small>}
    <div className="inDestination"><span>{kind==='outgoing'?'Save to':'Route to'}</span><strong>{destination(d)}</strong></div>
    {d.provider&&<small>{kind==='incoming'?'From':'To'} / {d.provider}</small>}
    {kind==='incoming'&&step==='patient'&&!dirty(d)&&<button id="tryIntake" className="outline" onClick={sampleReferral}><ClipboardList {...icon}/>Try a sample referral</button>}
    {kind==='outgoing'&&<small>Local outbox only / Nothing sent</small>}
    {d.report&&<small>Report / {check}</small>}
   </section>
   <div className="inHint"><strong>Synthetic data only</strong><small>Drafts and file details last until reload. Files stay on this device.</small></div>
  </aside></div>
 </div>
}
window.intakeUI={
 plan(t,chart){
  const saved=reopenPlan(t,chart)
  if(!saved)return false
  selected=saved;live=null;screen='pgx'
  return true
 },
 lab(chart){
  const person={...chart,chart,dob:localDate(chart.birth)}
  selected={id:'LAB-'+chart.id.slice(-4),labEntry:true,person,report:{subject:person,sample:true,name:'sample-pgx.pdf'}}
  live=null;screen='pgx'
 },
 refer(chart){
  live={...newDraft('outgoing'),person:{...chart,chart,dob:localDate(chart.birth)},step:'referral'}
  screen='edit'
 },
 unmount(){if(root){root.unmount();root=null}},
 leave(){save();live=null;screen=''},
 render(target,patients,today,home,openChart){
  if(!screen)return false
  const people=[...registry,...patients.map(p=>({...p,chart:p,dob:localDate(p.birth)}))]
  if(screen==='edit'&&live?.resume)live=resumeDraft({...live,resume:false},people,today)
  root=createRoot(target)
  root.render(<Intake {...{people,today,home,openChart}}/>)
  return true
 },
 connect(desk,rerender){
  const make=(id,fn)=>{document.getElementById(id).onclick=()=>{fn();rerender()}}
  make('openReview23',()=>{live=null;selected=null;screen='pgx'})
  make('newIntake',()=>{live=newDraft('incoming');screen='edit'})
  if(!drafts.size&&!cases.length)return
  const host=document.createElement('div')
  host.className='intakeShortcut panel'
  host.innerHTML='<strong>Patient intake</strong><span>'+drafts.size+(drafts.size===1?' draft / ':' drafts / ')+cases.length+' saved</span>'+
   (drafts.size?'<button id="resumeDraft">Resume draft</button>':'')+'<button id="openInbox">Intake queue</button>'
  desk.querySelector('.dayGrid').before(host)
  make('openInbox',()=>{screen='list';live=null})
  if(drafts.size)make('resumeDraft',()=>{live={...byDate()[0],resume:true};screen='edit'})
 }
}
