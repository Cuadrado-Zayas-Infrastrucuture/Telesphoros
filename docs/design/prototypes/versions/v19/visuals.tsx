import {weeks} from './cohorts.mjs'

export function Measures({items}){
 return <dl className="measures">{items.map(([label,value,hint],i)=><div key={i}>
  <dt>{label}</dt><dd>{value}</dd>{hint!=null&&<dd className="adHint">{hint}</dd>}
 </div>)}</dl>
}
export function Strip({items}){
 return <div className="figureStrip">{items.map((item,i)=><span key={i}>{item}</span>)}</div>
}
export function Rate({name,visit,pct}){
 return <div className="rateUnit">
  <div className="rateRow"><div><span>{name}</span><small>{visit.yes} of {visit.count} assessed</small></div><strong>{pct(visit.rate)}</strong></div>
  <div className="track" aria-hidden="true"><div style={{width:(visit.rate??0)+'%'}}/></div>
 </div>
}
export function Weekly({groups,index,select}){
 return <div className="studyFoot visualFoot"><span>Weeks since PGx decision</span>
 <details id="exact"><summary>Visit coverage</summary>
 <div className="weekHeading">
  <button aria-label="Previous week" disabled={!index} onClick={()=>select(index-1)}>←</button>
  <strong>Week {weeks[index]}</strong>
  <button aria-label="Next week" disabled={index===5} onClick={()=>select(index+1)}>→</button>
 </div>
 <div className="gaugeGrid" aria-live="polite">
 {groups.map((g,k)=>{
  const v=g.visits[index],rate=g.n?100*v.count/g.n:0
  return <figure className="coverageGauge" key={k}>
    <figcaption>{g.name}</figcaption>
    <div className="coverageBody">
     <div className="gauge">
      <svg viewBox="0 0 86 86" aria-hidden="true">
       <circle cx="43" cy="43" r="36" stroke="var(--surface)" strokeWidth="9" fill="none"/>
       <circle cx="43" cy="43" r="36" pathLength="100" strokeDasharray={rate+' 100'} transform="rotate(-90 43 43)" stroke="currentColor" strokeWidth="9" fill="none"/>
      </svg>
      <strong>{g.n?Math.round(rate)+'%':'N/A'}</strong>
     </div>
     <div className="gaugeKey">
       <span><strong>{v.count} / {g.n}</strong> assessed</span>
       <span><strong>{v.missed}</strong> missed visits</span>
       <span><strong>{v.missing}</strong> unanswered</span>
     </div>
    </div>
    <div role="group" aria-label={g.name+' coverage by week'} className="miniColumns">
     {g.visits.map((w,i)=><button type="button" key={i} onClick={()=>select(i)} aria-pressed={index===i} aria-label={'W'+w.week+', '+w.count+' of '+g.n+' assessed, '+w.missed+' missed visits, '+w.missing+' unanswered'}>
      <span className="barWell"><i style={{height:(g.n?w.count*100/g.n:0)+'%'}}/></span>W{w.week}
     </button>)}
    </div>
  </figure>
 })}
 </div>
 </details></div>
}
