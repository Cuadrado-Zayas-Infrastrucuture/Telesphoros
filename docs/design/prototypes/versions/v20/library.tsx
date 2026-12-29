import {Analysis} from './analysis'
import {ChartNoAxesCombined} from 'lucide-react'
import {Describe} from './describe'
import {Measures,Rate,Strip,Weekly} from './visuals'
import {useState,useRef,useMemo,useLayoutEffect} from 'react'
import {sample,weeks,endpoints} from './cohorts.mjs'
import {base,examples,options,makeLibrary,matches,hasOutcome,explain,partition} from './library.mjs'

const shelf=makeLibrary()
const count=rules=>sample.filter(p=>matches(p,rules)).length
const caption=n=>n===1?'1 patient':n+' patients'
const temporaryNote='Browser storage is unavailable or unreadable. Changes will last only in this tab.'
const inScope=(n,d)=>d?Math.round(n*100/d)+'%':'Unavailable'
const weekOptions=weeks.map((w,i)=>[i,'Week '+w])
const scores=Array.from({length:11},(_,v)=>[v,String(v)])
const minVisits=Array.from({length:7},(_,v)=>[v,v?'At least '+v:'Any number'])
const blank={id:'',name:'',rules:base}
function Builder({initial,slot,all,save,cancel,Filter,request,revise}){
 const [name,setName]=useState(initial.name),[r,update]=useState(initial.rules)
 const [destination,setDestination]=useState(slot)
 const [error,setError]=useState('')
 const [checked,review]=useState(false)
 const n=count(r),invalid=r.low>r.high
 const change=(k,v)=>{review(false);update({...r,[k]:typeof base[k]==='number'?Number(v):v});setError('')}
 const field=(k,label,values=options[k])=><Filter name={'rule-'+k} label={label} value={r[k]} options={values} onChange={v=>change(k,v)}/>
 function submit(e){
  e.preventDefault()
  const title=name.trim()
  if(!title||all.some(c=>c.id!==initial.id&&c.name.toLowerCase()===title.toLowerCase())){
   setError(!title?'Enter a cohort name.':'That name is in use. Choose a different name.')
   document.getElementById('cohortName').focus()
   return
  }
  if(invalid||request&&!checked)return
  const id=initial.id||'u-'+crypto.randomUUID()
  const message=save({id,name:title,rules:r},destination)
  if(message)setError(message)
 }
 return <form className="cBuilder" onSubmit={submit} autoComplete="off">
  <section className="panel studyPanel">
   <div className="studyTitle"><h2>{request?'Review AI draft':initial.id?'Edit cohort':'Create cohort'}</h2><button type="button" id="clearRules" onClick={()=>{update(base);review(false);setError('')}}>Clear rules</button></div>
   {request&&<div className="draftSource"><span>Simulated AI / Unsaved</span><button type="button" id="revisePrompt" onClick={()=>revise(request)}>Edit request</button></div>}
   <label className="adSelect">Cohort name<input id="cohortName" maxLength={56} value={name} placeholder="Use a synthetic label" onChange={e=>{setName(e.target.value);setError('')}}/></label>
   <fieldset><legend>At the PGx decision</legend>
    <div className="ruleGrid">{field('drug','Medication and gene')}{field('plan','Plan status')}
      {field('low','Minimum symptom score',scores)}{field('high','Maximum symptom score',scores)}
    </div>
    {invalid&&<div className="red" role="alert">The minimum score must be at or below the maximum.</div>}
   </fieldset>
   <fieldset><legend>Follow-up</legend>
    <div className="ruleGrid">{field('min','Visits attended',minVisits)}{field('week','Week for outcome rules',weekOptions)}
     {field('response','Treatment response')}{field('symptoms','Symptoms')}{field('adherence','Medication taking')}
    </div>
    <div className="adHint">12-week visit count / Unknown answers require attendance</div>
   </fieldset>
  </section>
  <aside className="panel studyPanel rulePreview">
   <h2>Matching patients</h2>
   <div role="status" aria-live="polite" id="matchCount"><strong>{invalid?'Check scores':n+' of '+sample.length}</strong><span>{invalid?'':inScope(n,sample.length)}</span></div>
   <div className="track"><div style={{width:100*n/sample.length+'%'}}/></div>
   <div>{invalid?'Correct the range to see the preview.':explain(r)}</div>
   {!invalid&&n===0&&<div className="adHint">No matches. You can save these rules or broaden them.</div>}
   <div className="adHint">All rules required / Saved definitions visible to this browser profile</div>
   <Filter name="placeCohort" label="After saving" options={[[0,'Use as cohort A'],[1,'Use as cohort B'],[2,'Open saved cohorts']]} value={destination} onChange={v=>setDestination(Number(v))}/>
   {error&&<div role="alert" className="red">{error}</div>}
   {request&&<label className="reviewAI"><input type="checkbox" id="reviewAI" checked={checked} onChange={e=>review(e.target.checked)}/>I reviewed the draft rules</label>}
   <div className="saveTools"><button type="button" id="cancelCohort" onClick={cancel}>Cancel</button><button id="saveCohort" className="primary" disabled={invalid||!!request&&!checked}>Save cohort</button></div>
  </aside>
 </form>
}
function Saved({items,edit,remove,assign,pair}){
 const [confirm,setConfirm]=useState(''),[error,setError]=useState('')
 const row=(c,example=false)=><div className="shelfRow" key={c.id}>
  <div><h3>{c.name}</h3><div className="adHint">{explain(c.rules)}</div><strong>{caption(count(c.rules))}</strong></div>
  {confirm===c.id?<div className="confirmRemove"><span>Delete this saved definition?</span>
    <button onClick={()=>{setConfirm('');setError('')}}>Keep</button>
    <button className="outline red" id="confirmRemove" onClick={()=>setError(remove(c)||'')}>Confirm delete</button></div>:
   <div className="shelfTools">{[0,1].map(k=><button key={k} className="outline" onClick={()=>assign(k,c.id)}>{pair[k]===c.id?'View as ':'Use as '}{'AB'[k]}</button>)}
   {!example&&<button onClick={()=>edit(c)}>Edit</button>}
   <button onClick={()=>edit({...c,id:'',name:(c.name.slice(0,48)+' copy')})}>Duplicate</button>
   {!example&&<button onClick={()=>setConfirm(c.id)}>Delete</button>}
   </div>}
 </div>
 return <div className="cohortShelf">
  <section className="panel studyPanel"><h2>Saved cohorts</h2>
  <div className="adHint">{items.length?'Live counts / Synthetic study sample':'Create a cohort or duplicate an example to get started.'}</div>
  {error&&<div role="alert" className="red">{error}</div>}
  {items.map(c=>row(c))}</section>
  <section className="panel studyPanel"><h2>Examples</h2>{examples.map(c=>row(c,true))}</section>
 </div>
}
function Opportunity({groups,metric,index,defs,diff,known,union,signed}){
 const [lens,setLens]=useState(0)
 const label=endpoints[metric][0]
 const conditioned=defs.some(d=>d.rules[metric]!=='all')
 const selected=defs.some(d=>hasOutcome(d.rules)||d.rules.min>0)
 const missing=groups.map(g=>g.n-g.visits[index].count)
 const firstCoverage=groups.reduce((n,g)=>n+g.visits[0].count,0)
 const assessed=groups.reduce((n,g)=>n+g.visits[index].count,0)
 return <section className="panel studyPanel opportunities">
  <div className="studyTitle"><h2>Research and commercial opportunities</h2><strong className="amber">Release blocked</strong></div>
  <div className="briefTabs" role="group" aria-label="Opportunity type">
   {['Research feasibility','Quality benchmark','Partner brief'].map((name,i)=><button key={i} onClick={()=>setLens(i)} aria-pressed={lens===i}>{name}</button>)}
  </div>
  <div className="opportunityBody" aria-live="polite">
   <Strip items={[label,'Week '+weeks[index],['Study design','Clinic comparison','Aggregate evidence brief'][lens]]}/>
   {lens===0&&<Measures items={[
    ['Exclusive groups',known+' assessed',known+' of '+(groups[0].n+groups[1].n)+' patients'],
    ['Outcome gap',signed(diff),'A only − B only'],
    ['Shared patients',groups[2].n,'Excluded from gap']
   ]}/>}
   {lens===1&&<><Measures items={[
    ['Week 2 coverage',inScope(firstCoverage,union),firstCoverage+' of '+union],
    ['Week '+weeks[index]+' coverage',inScope(assessed,union),assessed+' of '+union],
    ['Missing outcomes',union-assessed,'Across all groups']
   ]}/><div className="lossBars">{groups.map((g,i)=><div key={i}><span>{g.name}</span><strong>{missing[i]} of {g.n} missing</strong><div className="track"><div style={{width:(g.n?100*missing[i]/g.n:0)+'%'}}/></div></div>)}</div></>}
   {lens===2&&<><Measures items={[
    ['Unique sample',union,'Synthetic patients'],
    ['Known outcome',assessed,'Including '+groups[2].visits[index].count+' shared'],
    ['Data rights','Unverified','External use blocked']
   ]}/><button className="adJump" data-jump="governance">Review consent &amp; use <span aria-hidden="true">→</span></button></>}
   <Strip items={[!union?'No matching patients':diff===null?'No exclusive comparison':conditioned?'Outcome selection bias':selected?'Retrospective selection':'Unadjusted comparison',lens===0?'Check baseline balance':lens===1?'Align follow-up windows':'Disclosure review required','Synthetic only']}/>
  </div>
 </section>
}
function Comparison({pair,all,assign,edit,ui,metric,setMetric,index,select,analyze}){
 const {Filter,Series,Legend,pct,signed,gap}=ui
 const defs=pair.map(id=>all.find(c=>c.id===id))
 const [a,b]=defs
 const {groups,union,neither}=useMemo(()=>partition(sample,a.rules,b.rules,metric),[a,b,metric])
 const values=groups.map(g=>g.visits[index])
 const diff=gap(values[0].rate,values[1].rate)
 const same=defs.some(c=>c.rules[metric]!=='all')
 const compared=groups[0].n>0&&groups[1].n>0
 return <>
  <section className="panel studyPanel pairPanel" aria-label="Cohort definitions">
   <div className="cohortSelectors">
   {defs.map((c,k)=><div key={k} className="definition">
    <div className="selectorTitle"><label htmlFor={'cohort'+'AB'[k]}>Cohort {'AB'[k]}</label><strong>{caption(groups[k].n+groups[2].n)}</strong></div>
    <div className="cohortSelect"><select id={'cohort'+'AB'[k]} title={c.name} value={c.id} onChange={e=>assign(k,e.target.value)}>
      {all.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}
    </select>
    <button aria-label={'Customize cohort '+'AB'[k]} title="Customize rules" onClick={()=>edit(c.id.startsWith('u-')?c:{...c,id:'',name:c.name+' copy'},k)}>
     <svg width="19" height="19" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 5 4 4M4 20l4-1L21 6l-4-4L4 15z"/></svg>
    </button></div>
    <div className="adHint">{explain(c.rules)}</div>
   </div>)}
   </div>
   <div className="partition" aria-live="polite">
    <div className="parts">{[0,2,1].map(k=><div key={k}><span>{groups[k].name}</span> <strong>{groups[k].n}</strong></div>)}</div>
    <div className="partBar" aria-hidden="true">{[0,2,1].map(k=><div key={k} className={'strip'+k} style={{width:(union?100*groups[k].n/union:0)+'%'}}/>)}</div>
    <div className="runAnalysis"><div id="union"><Strip items={[union+' distinct patients',neither+' outside cohorts','Shared patients counted once']}/></div><button id="analyzeCohorts" className="primary" onClick={analyze}><ChartNoAxesCombined size={18} aria-hidden="true"/>Analyze cohorts</button></div>
   </div>
  </section>
  <section className="panel studyPanel comparisonChart">
   <div className="studyTitle"><h2>Outcome trends</h2><Filter name="cohortMetric" label="Outcome" options={Object.keys(endpoints).map(k=>[k,endpoints[k][0]])} value={metric} onChange={setMetric}/></div>
   {same&&<div className="selectionHold">Outcome used as a selection rule / Descriptive only</div>}
   {!compared&&<div className="selectionHold">{!union?'No matching patients':groups[0].n===0&&groups[1].n===0?'Identical membership':'No exclusive comparison'}</div>}
   <Legend groups={groups}/>
   <div className="studySplit">
    {union?<Series groups={groups} index={index} select={select} metric={metric}/>:<div className="adHint">No observations</div>}
    <aside className="readout" aria-live="polite" aria-atomic="true">
     <h3>Week {weeks[index]} comparison</h3>
     {groups.map((g,k)=><Rate key={k} name={g.name} visit={values[k]} pct={pct}/>)}
     <div className="gapRow"><span>A only − B only</span><b>{signed(diff)}</b></div>
     <small>Difference in percentage points</small>
    </aside>
   </div>
   <Weekly groups={groups} index={index} select={select}/>
  </section>
  <Opportunity {...{groups,metric,index,defs,diff,union,signed}} known={values[0].count+values[1].count}/>
 </>
}
export function Library({show,ui}){
 const [analyzing,setAnalyzing]=useState(location.hash==='#analysis')
 const [items,setItems]=useState(shelf.items),[view,setView]=useState('compare'),[pair,setPair]=useState(['plan','score'])
 const [prompt,setPrompt]=useState(null)
 const [editor,setEditor]=useState(null),[note,setNote]=useState(''),[metric,setMetric]=useState('response'),[index,select]=useState(5)
 const all=useMemo(()=>[...items,...examples],[items])
 const {Visits,Filter}=ui
 const top=useRef(null)
 const move=()=>requestAnimationFrame(()=>{top.current?.focus({preventScroll:true});window.scrollTo(0,0)})
 const changeView=v=>{setView(v);setNote('');setEditor(null)}
 const edit=(c=blank,slot=0,request='')=>{setPrompt(null);setEditor({initial:c,slot,request});setNote('');requestAnimationFrame(()=>{document.getElementById('cohortName')?.focus({preventScroll:true});window.scrollTo(0,0)})}
 function assign(k,id){
  setPair(prev=>prev.map((v,i)=>i===k?id:v))
  if(view!=='compare'){changeView('compare');move()}
 }
 function persist(next){
  if(shelf.save(next)==='changed')return 'Saved cohorts changed in another window. Reload to see the latest definitions before saving.'
  setItems(shelf.items)
 }
 function save(c,k){
  const err=persist([c,...items.filter(d=>d.id!==c.id)])
  if(err)return err
  changeView(k===2?'saved':'compare')
  if(k!==2)setPair(prev=>prev.map((v,i)=>i===k?c.id:v))
  setNote(c.name+(shelf.temporary?' saved for this tab.':' saved in this browser.'))
  move()
 }
 function remove(c){
  const err=persist(items.filter(d=>d.id!==c.id))
  if(err)return err
  setPair(prev=>prev.map((id,i)=>id===c.id?examples[i].id:id))
  setNote('Cohort definition deleted.')
 }
 return <div className="research cohortLab" ref={top} tabIndex={-1}>
  {!analyzing&&!editor&&prompt===null&&<div className="outcomeSwitch">
   <div role="group" aria-label="Research cohort views">{[['compare','Compare'],['saved','Saved ('+items.length+')'],['visits','Visit filters']].map(([key,title])=><button key={key} id={key==='visits'?'visitFilters':'tab-'+key} aria-pressed={view===key} onClick={()=>changeView(key)}>{title}</button>)}</div>
   <div className="createActions"><button className="outline" id="describeCohort" onClick={()=>{setNote('');setPrompt('')}}>Describe with AI</button><button className="primary" id="newCohort" onClick={()=>edit()}>Create cohort</button></div>
  </div>}
  {shelf.temporary&&<div role="status" className="selectionHold">{temporaryNote}</div>}
  {note&&!analyzing&&<div role="status" id="libraryNotice">{note}</div>}
  {analyzing?<Analysis defs={pair.map(id=>all.find(c=>c.id===id))} {...{ui,metric,index}} onClose={(outcome,week)=>{select(week);setMetric(outcome);setAnalyzing(false);move()}}/>:
   prompt!==null?<Describe initial={prompt} cancel={()=>{setPrompt(null);move()}} review={(rules,text)=>edit({...blank,rules},0,text)}/>:
   editor?<Builder {...editor} revise={value=>{setEditor(null);setPrompt(value)}} {...{all,save,Filter}} cancel={()=>{setEditor(null);move()}}/>:
   view==='compare'?<Comparison analyze={()=>setAnalyzing(true)} {...{pair,all,assign,edit,ui,metric,setMetric,index,select}}/>:
   view==='saved'?<Saved {...{items,edit,remove,assign,pair}}/>:<><div className="adHint">Assessment sample and session visits / Repeat visits included</div><Visits show={show}/></>}
 </div>
}
