import {useLayoutEffect,useMemo,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {LineChart, Line,BarChart,Bar,BarXAxis,Grid,YAxis} from '@bklit/ui'
import {curveLinear} from 'd3-shape'
import {weeks,endpoints,analyze,sample} from './cohorts.mjs'

const colors=['var(--primary)','var(--signal)']
const pct=n=>n==null?'Unavailable':n.toFixed(1)+'%'
const gap=(a,b)=>a==null||b==null?null:Math.round((a-b)*10)/10
const signed=n=>n===null?'Unavailable':(n>0?'+':'')+n.toFixed(1)+' pp'
const axis=v=>v+'%'
const labels=weeks.map(w=>'W'+w)
const lineMargin={left:48,right:18,top:12,bottom:12}
const barMargin={left:36,right:6,top:8,bottom:32}
function Filter({name,label,options,value,onChange}){
 return <label className="adSelect">{label}<select id={name} value={value} onChange={e=>onChange(e.target.value)}>
 {options.map(([key,text])=><option key={key} value={key}>{text}</option>)}</select></label>
}
function Series({groups,index,select,metric}){
 const rows=useMemo(()=>weeks.map((w,i)=>({date:new Date(Date.UTC(2026,0,1+7*w)),a:groups[0].visits[i].rate,b:groups[1].visits[i].rate})),[groups])
 const [hover,setHover]=useState(null)
 const current=hover??index
 const locate=e=>Math.max(0,Math.min(5,Math.round(5*(e.clientX-e.currentTarget.getBoundingClientRect().left)/e.currentTarget.clientWidth)))
 return <div className="weekPlot">
  <div className="trendCanvas" role="img" aria-label={endpoints[metric][0]+' by week. See exact values for counts and percentages.'}>
   <div aria-hidden="true" className="lineArt">
    <LineChart data={rows} aspectRatio="" style={{height:'100%'}} margin={lineMargin} animationDuration={0} yDomainTween={false} yScaleDomainMax={100/1.1}>
     <Grid horizontal vertical={false} stroke="var(--divider)" rowTickValues={[0,20,40,60,80,100]} fadeHorizontal={false} hideHorizontalEdgeLines={false}/>
     <YAxis orientation="left" numTicks={5} formatValue={axis}/>
     <Line dataKey="a" stroke={colors[0]} strokeWidth={3} curve={curveLinear} animate={false} showMarkers={false} fadeEdges={false} showHighlight={false}/>
     <Line dataKey="b" stroke={colors[1]} strokeWidth={3} strokeDasharray="7 4" curve={curveLinear} animate={false} showMarkers={false} fadeEdges={false} showHighlight={false}/>
    </LineChart>
   </div>
   <div className="trace" aria-hidden="true" onPointerMove={e=>{if(e.pointerType==='mouse')setHover(locate(e))}} onPointerLeave={()=>setHover(null)} onClick={e=>{select(locate(e));setHover(null)}}>
    <div className="cursorLine" style={{left:(current*20)+'%'}}/>
    {hover!==null&&<div className="traceTip" style={{[hover>2?'right':'left']:((hover>2?5-hover:hover)*20)+'%'}}>
      <strong>Week {weeks[hover]}</strong>{groups.map((g,k)=><div key={k}>{g.name} <b>{pct(g.visits[hover].rate)}</b></div>)}</div>}
   </div>
  </div>
  <div className="weekKeys" role="group" aria-label="Select follow-up week">
   {weeks.map((w,i)=><button key={w} aria-pressed={i===index} aria-label={'W'+w+', Week '+w} onClick={()=>select(i)}>{labels[i]}</button>)}
  </div>
 </div>
}
function Coverage({groups}){
 const data=useMemo(()=>weeks.map((w,i)=>({name:labels[i],a:groups[0].visits[i].count,b:groups[1].visits[i].count})),[groups])
 return <div className="barArt" role="img" aria-label="Number assessed by week and cohort. See exact values for counts.">
  <div aria-hidden="true">
  <BarChart className="bars18" data={data} aspectRatio="auto" margin={barMargin} barGap={.26} animationDuration={0} yDomainTween={false}>
   <Grid horizontal vertical={false} stroke="var(--divider)" numTicksRows={4} fadeHorizontal={false}/>
   <YAxis orientation="left" numTicks={4}/>
   <Bar dataKey="a" fill={colors[0]} lineCap={2} animate={false} groupGap={3}/>
   <Bar dataKey="b" fill={colors[1]} lineCap={2} animate={false} groupGap={3}/>
   <BarXAxis showAllLabels/>
  </BarChart></div></div>
}
function Legend({groups}){
 return <div className="traceKey">{groups.map((g,k)=><span key={k}><i className={'series'+k}/>{g.name} ({g.n})</span>)}</div>
}
function Compare(){
 const [filters,setFilters]=useState(false)
 const [brief,setBrief]=useState('study')
 const [by,setBy]=useState('plan'),[drug,setDrug]=useState('all'),[metric,setMetric]=useState('response'),[week,setWeek]=useState(5),[mode,setMode]=useState('available')
 const complete=mode==='fixed'
 const {groups,total,enrolled,unknown,scope}=useMemo(()=>analyze(sample,by,drug,metric,complete),[by,drug,metric,complete])
 const chosen=groups.map(g=>g.visits[week]),[a,b]=chosen
 const diff=gap(a.rate,b.rate),known=a.count+b.count
 const coverage=total?100*known/total:null
 const loss=chosen.map((v,i)=>groups[i].n-v.count)
 const check=analyze(sample,by,drug,metric,!complete)
 const alternate=gap(check.groups[0].visits[week].rate,check.groups[1].visits[week].rate)
 const splitGap=(key,med)=>{
  const g=analyze(sample,key,med,metric,complete).groups
  return signed(gap(g[0].visits[week].rate,g[1].visits[week].rate))
 }
 const productText={
  study:['Research feasibility','For study teams',known+' of '+total+' patients have a known answer at week '+weeks[week]+'. Assess whether missing outcomes differ by group before designing a study.'],
  network:['Clinic benchmark','For quality teams',loss[0]+' missing in '+groups[0].name+' and '+loss[1]+' in '+groups[1].name+'. Validate site-level definitions and a common follow-up window before comparing clinics.'],
  evidence:['Evidence brief','For research partners','The observed difference is '+signed(diff)+' at week '+weeks[week]+'. Verify source records, comparability, sample size and uncertainty before proposing an aggregate report.']
 }
 const reset=()=>{setBy('plan');setDrug('all');setMetric('response');setMode('available');setWeek(5);setBrief('study')}
 return <div className="research">
 <button id="toggleStudy" className="outline" aria-expanded={filters} aria-controls="studyControls" onClick={()=>setFilters(!filters)}>{filters?'Hide filters':'Change filters'}<span>{by==='plan'?'PGx status':by==='drug'?'Medication':'Baseline'} / {complete?'All six':'Available'}</span></button>
 <div className={'filters studyFilters '+(filters?'expanded':'')} id="studyControls">
  <Filter name="split" label="Compare by" value={by} onChange={key=>{setBy(key);if(key==='drug')setDrug('all')}} options={[[ 'plan','PGx plan status'],['burden','Baseline symptoms'],['drug','Medication']]}/>
  {by!=='drug'&&<Filter name="studyDrug" label="Medication and gene" value={drug} onChange={setDrug} options={[[ 'all','Both medications'],['0','Clopidogrel / CYP2C19'],['1','Simvastatin / SLCO1B1']]}/>}
  <Filter name="measure" label="Outcome" value={metric} onChange={setMetric} options={Object.keys(endpoints).map(k=>[k,endpoints[k][0]])}/>
  <Filter name="measureSet" label="Include" value={mode} onChange={setMode} options={[[ 'available','Available answers'],['fixed','All six answers']]}/>
  <button id="studyReset" onClick={reset}>Reset</button>
 </div>
 <section className="panel studyPanel">
  <div className="studyTitle"><h2>{endpoints[metric][0]} over time</h2><span>{total} synthetic patients</span></div>
  <Legend groups={groups}/>
  <div className="studySplit">
   <Series groups={groups} index={week} select={setWeek} metric={metric}/>
   <aside className="readout" aria-live="polite" aria-atomic="true">
    <h3>Week {weeks[week]} comparison</h3>
    {groups.map((g,k)=><div className="rateRow" key={k}><div><span>{g.name}</span><small>{chosen[k].yes} of {chosen[k].count} assessed</small></div><strong>{pct(chosen[k].rate)}</strong></div>)}
    <div className="gapRow"><span>Difference</span><b>{signed(diff)}</b></div>
    <small>First group minus second, in percentage points.</small>
   </aside>
  </div>
  <div className="studyFoot"><span>Weeks since the PGx decision. Select a week to compare.</span><details id="exact">
   <summary>Exact values</summary>
   <div className="tables">{groups.map((g,k)=><table key={k}><caption>{g.name} / {g.n} patients</caption>
   <thead><tr><th>Week</th><th>Yes / known</th><th>Rate</th><th>Missed</th><th>Blank</th></tr></thead>
   <tbody>{g.visits.map(v=><tr key={v.week}><th scope="row">{v.week}</th><td>{v.yes} / {v.count}</td><td>{pct(v.rate)}</td><td>{v.missed}</td><td>{v.missing}</td></tr>)}</tbody></table>)}</div>
   <p>Missed means no visit. Blank means the visit occurred but the outcome was unknown. Both are excluded from the rate.</p>
  </details></div>
 </section>
 <div className="studyPair">
  <section className="panel studyPanel">
   <div className="studyTitle"><h2>Follow-up coverage</h2><strong>{pct(coverage)}</strong></div>
   <p className="adHint">{known} of {total} patients assessed at week {weeks[week]}.</p>
   <Coverage groups={groups}/><Legend groups={groups}/>
  </section>
  <section className="panel studyPanel findings">
   <h2>Research questions</h2>
   <h3>Does missing data change the comparison?</h3>
   <p>At week {weeks[week]}, the difference is <strong>{signed(diff)}</strong>. With {complete?'all available responses':'only patients assessed at all six visits'}, it is <strong>{signed(alternate)}</strong> ({check.total} patients in scope).</p>
   <button className="adJump" id="sensitivity" onClick={()=>setMode(complete?'available':'fixed')}>{complete?'Use available responses':'Compare complete visits'} <span aria-hidden="true">→</span></button>
   <h3>{by==='drug'?'Could the indication explain the gap?':by==='plan'?'Is the pattern consistent by drug?':'Does baseline severity affect follow-up?'}</h3>
   <p>{by==='drug'?'These medications have different uses. Compare plan status within each medication before interpreting any difference.':by==='plan'?'Week '+weeks[week]+' gaps by medication are '+splitGap('plan','0')+' for clopidogrel and '+splitGap('plan','1')+' for simvastatin. Treatment selection may differ.':'Missing answers at week '+weeks[week]+' total '+loss[0]+' of '+groups[0].n+' in the lower group and '+loss[1]+' of '+groups[1].n+' in the higher group.'}</p>
  </section>
 </div>
 <section className="panel studyPanel product">
  <div><h2>Aggregate report opportunities</h2>
   <div className="briefTabs" role="group" aria-label="Potential report">
   {Object.entries(productText).map(([k,v])=><button key={k} aria-pressed={brief===k} onClick={()=>setBrief(k)}>{v[0]}</button>)}</div>
   <p aria-live="polite"><strong>{productText[brief][1]}</strong> / {productText[brief][2]}</p>
   <p className="adHint">Synthetic associations only. No treatment effect, savings or market value has been established.</p>
  </div><div><strong>Release blocked</strong><button className="adJump" data-jump="governance">Review consent &amp; use <span aria-hidden="true">→</span></button></div>
 </section>
 <details className="panel definitions"><summary>How these cohorts are defined</summary>
  <p>Independent sample of 480 simulated patients. Each has one index decision and six planned visits two weeks apart. Session visits stay in Visit summary.</p>
  <p>{scope} in medication scope. {unknown} excluded for unknown group membership. {enrolled-total} excluded by the visit rule. {total} patients remain.</p>
  <p>Plan groups use implementation recorded at the index decision. Medication groups use the index drug. Symptom groups use simulated baseline scores from 0 to 10. The 0–4 and 5–10 split is illustrative.</p>
  <p>{endpoints[metric][2]} The rate is the share meeting this definition among patients with a known answer that week. Complete visits require this particular answer at every visit. A complete sample may also be biased.</p>
  <p>No patient records, grant or release rights are attached to this sample. Results are deliberately simulated and unsuitable for clinical conclusions or licensing.</p>
 </details>
 </div>
}
function Visits({show}){
 const node=useRef(null)
 useLayoutEffect(()=>{show(node.current)},[show])
 return <div className="visitSummary" ref={node}/>
}
function Dashboard({show}){
 const [view,setView]=useState('trends')
 return <>
 <div className="outcomeSwitch"><div role="group" aria-label="Outcome dataset">
 <button id="trendView" aria-pressed={view==='trends'} onClick={()=>setView('trends')}>Cohort trends</button>
 <button id="visitView" aria-pressed={view==='visits'} onClick={()=>setView('visits')}>Visit summary</button></div>
 <span className="adHint">{view==='trends'?'Separate 12-week study sample':'Sample visits and this session'}</span></div>
 <div hidden={view!=='trends'}><Compare/></div>
 {view==='visits'&&<Visits show={show}/>}
 </>
}
let root
window.clearOutcomes=()=>{if(root){root.unmount();root=null}}
window.renderOutcomes=(target,show)=>{
 root=createRoot(target)
 root.render(<Dashboard show={show}/>)
}
