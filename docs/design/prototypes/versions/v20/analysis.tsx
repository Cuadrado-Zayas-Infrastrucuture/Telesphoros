import {useMemo,useState,useRef,useLayoutEffect} from 'react'
import {weeks,sample,endpoints} from './cohorts.mjs'
import {evaluate,initialState,ask,displayFloor} from './insights.mjs'
import {Measures,Rate,Strip,Weekly} from './visuals'
import {ArrowLeft,ArrowUp,ChartNoAxesCombined,ChevronRight,MessagesSquare} from 'lucide-react'

const tabs=[['findings','Findings'],['quality','Data quality'],['research','Research'],['commercial','Commercial']]
const metrics=Object.keys(endpoints)
const titles={response:'Improved response',symptoms:'Symptoms reported',adherence:'Taking medication'}
const metricOptions=metrics.map(m=>[m,titles[m]])
const modes=[['all','Available answers'],['fixed','Same patients']]
const startPrompts=['Largest gap?','Same patients only','Show missing outcomes','What could we license?']
const percent=(n,d)=>d?(n*100/d).toFixed(1)+'%':'Unavailable'
const signed=n=>n==null?'Unavailable':(n>=.05?'+':'')+(Math.abs(n)<.05?0:n).toFixed(1)+' pp'
const meanRate=(group,i)=>group.visits[i].rate
const cohortCount=g=>g.reduce((n,v)=>n+v.n,0)
const totalKnown=(g,i)=>g.reduce((n,v)=>n+v.visits[i].count,0)
const showWeek=i=>'Week '+weeks[i]
const ico={size:18,strokeWidth:1.8,'aria-hidden':true}
const focusLabel={peak:'Largest observed gap',week:'Selected visit',sensitivity:'Same-patient check',change:'Change from week 2 to 12'}
const nameOf=x=>x.tab==='findings'?focusLabel[x.focus]||focusLabel.week:tabs.find(t=>t[0]===x.tab)[1]

function TinyPlot({groups}){
 return <svg aria-hidden="true" className="tinyPlot" viewBox="0 0 100 39" preserveAspectRatio="none">
  {[0,1].map(k=>{
    const g=groups[k]
    let path='',pen=false
    for(let j=0;j<6;j++){
     const y=meanRate(g,j)
     if(y===null){pen=false;continue}
     path+=(pen?'L':'M')+(2+j*19.2)+' '+(37-y*.35)+' '
     pen=true
    }
    return <path key={k} d={path} fill="none" stroke={k?'var(--signal)':'var(--primary)'} strokeWidth="2" strokeDasharray={k?'5 3':undefined} vectorEffect="non-scaling-stroke"/>
  })}
 </svg>
}

function Peaks({model,state,go}){
 return <section className="peakGroup" aria-label="Largest observed gaps by outcome">
  {metrics.map(m=>{
   const s=model[m][state.mode]
   return <button key={m} className="panel peakChoice" data-peak={m} aria-pressed={state.metric===m} onClick={()=>go({...state,tab:'findings',metric:m,index:s.peak??state.index,focus:'peak'})}>
    <span className="peakName">{titles[m]}</span>
    <span className="peakPlot"><strong>{s.hold?'Unranked':signed(s.gaps[s.peak])}</strong><TinyPlot groups={s.groups}/></span>
    <span className="peakCaption">{s.hold||'Largest gap / '+showWeek(s.peak)}<ChevronRight {...ico}/></span>
   </button>
  })}
 </section>
}

function Questions({model,state,go}){
 const [query,setQuery]=useState(''),[issue,setIssue]=useState(''),[history,setHistory]=useState([])
 const [open,setOpen]=useState(false)
 const submit=question=>{
  const next=ask(question,state,model)
  if(next.error){setIssue(next.error);return}
  setHistory(prev=>[{q:question,answer:next},...prev].slice(0,10))
  setOpen(false);setQuery('');setIssue('');go(next)
 }
 return <section className="panel analystAsk">
  <form onSubmit={e=>{e.preventDefault();submit(query.trim())}} autoComplete="off">
   <MessagesSquare {...ico}/>
   <input id="askAnalysis" spellCheck={false} maxLength={200} aria-label="Ask a follow-up about these cohorts" placeholder="Ask about these cohorts…" value={query} onChange={e=>{setQuery(e.target.value);setIssue('')}}/>
   <button type="submit" id="askSubmit" aria-label="Ask a follow-up" className="primary"><span>Ask</span><ArrowUp {...ico}/></button>
  </form>
  {issue&&<div role="alert" className="selectionHold">{issue}</div>}
  <div className="askLinks">
   {startPrompts.map((q,i)=><button key={i} type="button" onClick={()=>submit(i===1&&state.mode==='fixed'?'Available answers':q)}>{i===1&&state.mode==='fixed'?'Available answers':q}</button>)}
   {history.length>0&&<button id="questionHistory" aria-expanded={open} onClick={()=>setOpen(!open)}>Recent ({history.length})</button>}
  </div>
  {open&&<div className="askHistory">{history.map(({q,answer},i)=><button key={i} onClick={()=>{setOpen(false);setIssue('');go(answer)}}>{q}<ChevronRight {...ico}/></button>)}</div>}
 </section>
}

function CaseMix({m}){
 return <div className="mixBlock">
  <h3>Baseline balance</h3>
  <div className="mixGrid">{[['high','Symptom score 5–10'],['drug','Clopidogrel'],['unknown','Unknown plan status']].map(([key,label])=>
   <div className="mixOne" key={key}><strong>{label}</strong>
   {m.all.groups.slice(0,2).map((g,k)=><div className="mixBar" key={k}><div><span>{g.name}</span><span>{m.mix[k][key]} / {g.n}</span></div><div className="track" aria-hidden="true"><div style={{width:g.n?percent(m.mix[k][key],g.n):0}}/></div></div>)}
   </div>)}</div>
 </div>
}

function reviewIssue(m){
 return m.all.hold||m.fixed.hold||(m.retrospective?'Follow-up selection':null)
}
function Evidence({m,state,ui,go}){
 const {index:i,metric,mode,tab,focus}=state
 const quality=tab==='quality'||(tab==='commercial'&&(focus!=='brief'||!!reviewIssue(m)))
 const active=quality||tab==='commercial'?m.all:m[mode]
 const groups=quality?active.coverage:active.groups
 const {Series,Legend,pct}=ui
 const select=index=>go({...state,index,focus:tab==='commercial'?focus:'week'},false)
 const gap=quality?ui.gap(meanRate(groups[0],i),meanRate(groups[1],i)):active.gaps[i]
 const held=active.hold
 const max=active.peak===i
 const title=quality?'Assessment coverage':focus==='change'?focusLabel.change:focus==='sensitivity'?'Same-patient check':max?'Largest observed gap':titles[metric]
 return <section className="panel studyPanel analysisEvidence">
  <div className="studyTitle"><h2>{title}</h2><span>{showWeek(i)} / {titles[metric]}</span></div>
  <Legend groups={groups}/>
  {held&&!quality&&<div className="selectionHold">{held} / Ranking withheld</div>}
  <div className="studySplit">
   <Series groups={groups} index={i} select={select} metric={metric} description={quality?'Assessment coverage':titles[metric]}/>
   <aside className="readout" aria-live="polite" aria-atomic="true">
    <h3>{showWeek(i)} {quality?'coverage':'comparison'}</h3>
    {groups.map((g,k)=><Rate key={k} name={g.name} visit={g.visits[i]} pct={pct}/>)}
    <div className="gapRow"><span>A only − B only</span><b id="activeGap">{signed(gap)}</b></div>
    <small>Difference in percentage points</small>
   </aside>
  </div>
  {!quality&&<div className="stripNote"><Strip items={['Unadjusted',active===m.fixed?'Known answers at all six visits':'Known answers each week',m.retrospective?'Follow-up used for selection':'Shared patients excluded from gap']}/></div>}
  <Weekly groups={active.groups} index={i} select={select}/>
 </section>
}

function Check({state,m,go}){
 const i=state.index,all=m.all,fixed=m.fixed
 const direction=all.gaps[i]===null||fixed.gaps[i]===null||all.hold||fixed.hold?'Interpretation on hold':
 Math.sign(all.gaps[i])===Math.sign(fixed.gaps[i])?'Same direction':'Direction differs'
 return <div className="analysisPair" data-focus={state.focus}>
  <section className="panel studyPanel">
   <div className="studyTitle"><h2>Same-patient check</h2><span>{showWeek(i)}</span></div>
   <Measures items={[[ 'Available answers',signed(all.gaps[i]),totalKnown(all.groups.slice(0,2),i)+' assessed'],['All six visits',signed(fixed.gaps[i]),totalKnown(fixed.groups.slice(0,2),i)+' assessed']]}/>
   <Strip items={[direction,'Exclusive groups']}/>
   <button className="adJump" id="swapPopulation" onClick={()=>go({...state,mode:state.mode==='all'?'fixed':'all',focus:'sensitivity'})}>{state.mode==='all'?'Show same patients':'Show available answers'}<ChevronRight {...ico}/></button>
  </section>
  <section className="panel studyPanel">
   <div className="studyTitle"><h2>Change over time</h2><span>Weeks 2–12</span></div>
   <Measures items={m[state.mode].groups.slice(0,2).map((g,k)=>[g.name,signed(m[state.mode].changes[k]),g.visits[0].count+' → '+g.visits[5].count+' assessed'])}/>
   <Strip items={[state.mode==='all'?'Membership may vary by week':'Fixed membership','Absolute change']}/>
   <button className="adJump" onClick={()=>go({...state,tab:'quality',focus:'coverage'})}>Check follow-up coverage<ChevronRight {...ico}/></button>
  </section>
 </div>
}

function Quality({state,m,go}){
 const g=m.all.groups,i=state.index,total=cohortCount(g),known=totalKnown(g,i)
 const missed=g.reduce((n,x)=>n+x.visits[i].missed,0)
 return <section className="panel studyPanel quality20">
  <div className="studyTitle"><h2>{state.focus==='overlap'?'Patient overlap':'Evidence quality'}</h2><span>{showWeek(i)} / All matching patients</span></div>
  <Measures items={[[ 'Unique patients',total,(total-g[2].n)+' exclusive'],['Shared',g[2].n,percent(g[2].n,total)+' of sample'],['Missed visits',missed,'No visit'],['Unanswered',total-known-missed,'Visit attended']]}/>
  <Strip items={[m.conditioned?'Outcome used for selection':m.retrospective?'Retrospective selection':'Baseline rules only',m.all.hold||'Unadjusted groups']}/>
  <CaseMix m={m}/>
 </section>
}

function Opportunities({state,m,go}){
 const i=state.index,g=m.all.groups,total=cohortCount(g),known=totalKnown(g,i),repeated=cohortCount(m.fixed.groups)
 const research=state.tab==='research'
 const gap=m.all.gaps[i],endpoint=titles[state.metric]
 const issue=reviewIssue(m)
 const canCompare=!issue&&gap!==null
 const sameDrug=g.slice(0,2).every((x,k)=>m.mix[k].drug>0&&m.mix[k].drug<x.n)
 const hypothesis=canCompare?(sameDrug?'Does the gap persist within each medication?':'Does the gap persist after balancing baseline symptoms?'):m.conditioned?'Does the pattern hold without outcome-based selection?':'Can follow-up coverage support a comparison?'
 const brief=canCompare&&state.focus==='brief'
 const opportunity=total===0?'No matching patients':brief?'Longitudinal outcome brief':'Follow-up quality benchmark'
 const link=(tab,mode='all')=>go({...state,mode,tab,focus:tab==='quality'?'coverage':'week'})
 return <section className="panel studyPanel proposal">
  <div className="studyTitle"><h2>{research?hypothesis:opportunity}</h2><strong className="amber">Release blocked</strong></div>
  <Strip items={[endpoint,showWeek(i),research?'Research question':'Aggregate report concept']}/>
  <Measures items={research||brief?[
   ['Available gap',signed(gap),totalKnown(g.slice(0,2),i)+' assessed'],
   ['Same-patient gap',signed(m.fixed.gaps[i]),totalKnown(m.fixed.groups.slice(0,2),i)+' assessed'],
   ['Group selection',issue?'Review needed':'Check balance',issue||'Unadjusted estimates']
  ]:[
   ['Known outcomes',percent(known,total),known+' of '+total],
   ['All six visits',repeated,'Known at every visit'],
   ['Missing outcomes',total-known,'At week '+weeks[i]]
  ]}/>
  <div className="proposalActions">
   {research?<><button className="adJump" onClick={()=>link('quality')}>Review patient mix<ChevronRight {...ico}/></button><button className="adJump" onClick={()=>link('findings','fixed')}>Inspect same patients<ChevronRight {...ico}/></button></>:<>
   {canCompare&&<button id="otherConcept" className="adJump" onClick={()=>go({...state,focus:brief?'coverage':'brief'})}>{brief?'View quality benchmark':'View outcome brief'}<ChevronRight {...ico}/></button>}
   <button className="adJump" onClick={()=>link('quality')}>Review coverage<ChevronRight {...ico}/></button>
   <button className="adJump" data-jump="governance">Check data rights<ChevronRight {...ico}/></button></>}
  </div>
  <div className="proposalNext">
   <h3>{research?'Study design':'Partner feasibility'}</h3>
   <Strip items={research?[canCompare?'Stratified follow-up study':'Feasibility study',m.conditioned?'Redefine eligibility':'Check baseline balance','Predefine the outcome window']:[!total?'Revise cohort definitions':brief?'Research partners':'Clinic quality teams',brief?'Validate with a second cohort':issue||'Audit missing visits','Rights unverified','Disclosure review required','Demand untested']}/>
  </div>
 </section>
}

export function Analysis({defs,ui,metric,index,onClose}){
 const model=useMemo(()=>evaluate(sample,defs[0].rules,defs[1].rules),[defs[0],defs[1]])
 const [state,setState]=useState(()=>initialState(model,metric,index))
 const m=model[state.metric],{Filter}=ui
 const container=useRef(null),answer=useRef(null)
 useLayoutEffect(()=>{container.current?.focus({preventScroll:true});window.scrollTo(0,0)},[])
 const go=(next,scroll=true)=>{
  setState(next)
  if(scroll)requestAnimationFrame(()=>{
   const node=answer.current
   if(node&&node.getBoundingClientRect().top>window.innerHeight*.55)node.scrollIntoView({block:'start'})
  })
 }
 const nav=tab=>go({...state,tab,focus:tab==='quality'?'coverage':'week'},false)
 const changeMetric=metric=>go({...state,metric,index:state.tab==='findings'?model[metric][state.mode].peak??state.index:state.index,focus:'week'},false)
 const finding=state.tab==='findings'
 const directCheck=finding&&['sensitivity','change'].includes(state.focus)
 return <div className="analysis20" ref={container} tabIndex={-1}>
  <div className="analysisNav"><button id="backToCohorts" onClick={()=>onClose(state.metric,state.index)}><ArrowLeft {...ico}/>Edit comparison</button><span>Offline AI preview / Synthetic only</span></div>
  <div className="analysisContext"><h2><ChartNoAxesCombined {...ico}/>Cohort analysis</h2><span><b>A</b>{defs[0].name}</span><span><b>B</b>{defs[1].name}</span></div>
  <Questions {...{state,model,go}}/>
  <div role="group" className="analysisTabs" aria-label="Analysis sections">{tabs.map(([id,title])=><button key={id} id={'analysis-'+id} aria-pressed={state.tab===id} onClick={()=>nav(id)}>{title}</button>)}</div>
  <div ref={answer} className="answer20">
   <div className="analysisTools">
    <div id="analysisStatus" role="status">{finding&&state.focus==='peak'&&m[state.mode].hold?'Ranking withheld':nameOf(state)} / {directCheck?titles[state.metric]:showWeek(state.index)}</div>
    {finding?<Filter name="population" label="Include" options={modes} value={state.mode} onChange={mode=>go({...state,mode,focus:'sensitivity'},false)}/>:<>
     <Filter name="analysisMetric" label="Outcome" options={metricOptions} value={state.metric} onChange={changeMetric}/>
     <Filter name="analysisWeek" label="Visit" options={weeks.map((w,i)=>[i,showWeek(i)])} value={state.index} onChange={v=>go({...state,index:Number(v)},false)}/>
    </>}
   </div>
   {directCheck&&<Check {...{state,m,go}}/>}
   {finding&&<Peaks {...{model,state,go}}/>}
   {state.tab==='quality'&&<Quality {...{state,m,go}}/>}
   {['research','commercial'].includes(state.tab)&&<Opportunities {...{state,m,go}}/>}
   <Evidence {...{m,state,go,ui}}/>
   {finding&&!directCheck&&<Check {...{state,m,go}}/>}
  </div>
  <details className="panel definitions"><summary>How to read the analysis</summary>
   <Strip items={['A only − B only','Shared patients counted separately','Gap in percentage points']}/>
   <Strip items={['Largest absolute gap across six visits','Earliest visit breaks ties','All six answers required for same-patient checks']}/>
   <Strip items={['No ranking below '+displayFloor+' assessed per exclusive group at any visit','Prototype threshold only','No significance test']}/>
   <Strip items={['Selection and missingness can bias results','No causal conclusions','No sale or release']}/>
  </details>
 </div>
}
