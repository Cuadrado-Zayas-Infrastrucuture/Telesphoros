// Illustrative observations generated locally, independent of patient charts.
// No clinical effects, cost offsets or release permissions are inferred.
const money=value=>value.toLocaleString('en-US',{style:'currency',currency:'USD',maximumFractionDigits:2})
const demoEvents=Array.from({length:120},(_,i)=>{
 const m=i%3,n=(i*37+11)%101
 return {day:datePlus(-1-i),drug:meds[m===2?14:m],gene:m===2?'Unlinked':evidence[m===0?0:2].gene,
 response:i%8===0?'Not assessed':n<54?'Improved':n<87?'Unchanged':'Worsened',
 symptoms:i%9===0?'Not assessed':n%7===0?'Symptoms reported':'No symptoms reported',
 adherence:i%7===0?'Not assessed':n%6===0?'Reported not taking':'Reported taking',
 source:i%11===0?'Not recorded':i%2?'Patient reported':'Clinician assessed',
 implementation:i%10===0?'Not assessed':n<76?'Implemented':'Not implemented',
 choice:m===2?'Unlinked':labels[n<68?0:n<91?1:2],
 visit:['Emergency visit','Hospital admission','Outpatient visit','Not assessed'][i%4],
 cost:i%4===3||i%7===0?null:[450,2500,60][i%4]+n,
 permission:['Care only','Research opt-in','Not recorded','Withdrawn','Research opt-in'][i%5]}
})
const allEvents=()=>demoEvents.concat(observations)
const countOf=(a,key,v)=>a.filter(x=>x[key]===v).length
const ratio=(n,d)=>d?Math.round(100*n/d)+'%':'No data'
const withData=(rows,key)=>rows.filter(r=>![null,undefined,'Not assessed','Not recorded'].includes(r[key]))
const tally=(a,key,v)=>countOf(a,key,v)+' of '+a.length
function bars(rows,key,labels){
 return labels.map(name=>{
  const n=countOf(rows,key,name),w=rows.length?100*n/rows.length:0
  return '<div class="metric"><div><span>'+esc(name)+'</span><strong>'+n+' of '+rows.length+'</strong></div><div class="track" aria-hidden="true"><div style="width:'+w+'%"></div></div></div>'
 }).join('')
}
function trend(rows,field='response',category='Improved'){
 const months=Array.from(new Set(rows.map(r=>r.day.slice(0,7)))).sort()
 return adHint(field==='response'?'Improved among assessed responses by month. Counts include repeat visits.':'Plans reported as implemented among linked assessments with known implementation.')+months.map(month=>{
  const data=withData(rows.filter(x=>x.day.startsWith(month)),field),n=countOf(data,field,category)
  const name=new Date(month+'-01T12:00:00Z').toLocaleDateString('en-US',{month:'short',year:'numeric',timeZone:'UTC'})
  return '<div class="trendRow"><span>'+name+'</span><div class="track" aria-hidden="true"><div style="width:'+(data.length?100*n/data.length:0)+'%"></div></div><strong>'+n+' / '+data.length+'</strong></div>'
 }).join('')
}
function showDashboard(){
 // Include each loaded synthetic workspace once, even after switching back.
 const current=new Map(charts)
 current.set(patient.id,{decisions,tasks,indication})
 const entries=[...current.values()],visits=entries.flatMap(c=>c.tasks),choices=entries.flatMap(c=>c.decisions)
 const holds=entries.reduce((sum,c)=>sum+meds.filter((_,i)=>{const r=item(i,c.indication);return r.ref==null&&r.kind!=='neutral'}).length,0)
 const now=visits.filter(x=>x.due&&x.due<today).length
 const later=choices.filter(d=>d.pick===2).length
 const sample=allEvents()
 $('report').innerHTML='<h2 class="adSub">Session activity</h2>'+
 statStrip([['Active users',members.filter(m=>m.enabled).length,'of '+members.length+' demo accounts'],['Recorded decisions',choices.length,later+' deferred'],['Medication holds',holds,'Across opened charts'],['Overdue follow-ups',now,visits.filter(v=>v.due).length+' open']])+
 adPair(adPanel('Follow-up workload',['Overdue','Due today','Upcoming','Completed'].map(s=>adLine(s,visits.filter(t=>dueState(t)===s).length)).join('')+
 adHint('Based on '+entries.length+' opened demo '+(entries.length===1?'chart':'charts')+'.')),
 adPanel('Treatment response',bars(sample,'response',['Improved','Unchanged','Worsened','Not assessed'])+adJump('outcomes','View patient outcomes')))+
 adPair(adPanel('Response trend',trend(sample)),adPanel('Assessment coverage',adLine('Sample assessments',demoEvents.length)+adLine('Added this session',observations.length)+adLine('Response recorded',withData(sample,'response').length+' of '+sample.length)+adJump('quality','Review data quality')))+
 adHint('Response charts include the synthetic sample and this session. Observations cannot establish treatment effects.')
}
const pagesWithFilters=['outcomes','pgx','quality','cohorts','economics','governance']
function showReport(target=$('report')){
 if(role!=='Admin'||!pagesWithFilters.includes(adminPage))return
 const all=allEvents(), options=key=>[...new Set(all.map(e=>e[key]))].sort()
 const cohort=adminPage==='cohorts'
 target.innerHTML='<div class="filters">'+adSelect('period','Period',[['all','All dates'],['1','Today'],['30','Last 30 days'],['90','Last 90 days']],period)+
 adSelect('drug','Medication',[['all','All medications'],...options('drug')],drug)+
 adSelect('gene','Gene',[['all','All genes'],...options('gene')],gene)+
 (cohort?adSelect('outcome','Response',[['all','Any response'],...options('response')],outcome)+adSelect('cohortUse','Permission',[['all','All statuses'],...options('permission')],cohortUse):'')+
 '<button id="resetReport">Reset</button></div><div id="reportBody"></div>'
 function update(){
  period=$('period').value;drug=$('drug').value;gene=$('gene').value
  if(cohort){outcome=$('outcome').value;cohortUse=$('cohortUse').value}
  const match=(v,filter)=>filter==='all'||v===filter
  const rows=all.filter(e=>(period==='all'||e.day>=datePlus(1-Number(period)))&&match(e.drug,drug)&&match(e.gene,gene)&&(!cohort||(match(e.response,outcome)&&match(e.permission,cohortUse))))
  const added=rows.filter(e=>observations.includes(e)).length
  $('reportBody').innerHTML='<p id="totalRecords" role="status">'+rows.length+' '+(rows.length===1?'assessment':'assessments')+' ('+(rows.length-added)+' sample, '+added+' this session)</p>'+
   (rows.length?renderAnalysis(rows):adPanel('No matching assessments','Change a filter or reset to see all observations.'))+
   adHint('Counts reflect assessments, including repeat visits. Unlinked means no linked PGx decision. Observations do not establish causality.')
 }
 target.querySelectorAll('select').forEach(s=>s.onchange=update)
 $('resetReport').onclick=()=>{resetAdminFilters();showReport(target);$('period').focus()}
 update()
}
function renderAnalysis(a){
 const resp=withData(a,'response'),sym=withData(a,'symptoms'),adherence=withData(a,'adherence')
 const choices=a.filter(r=>r.choice!=='Unlinked'),impl=withData(choices,'implementation')
 const paired=a.filter(x=>x.baseline!=null&&x.score!=null)
 const symptomsPanel=adPanel('Paired symptom scores',adHint('Same symptom rated from 0 to 10 at scheduling and follow-up.')+
 adLine('Paired assessments',paired.length+' of '+a.length)+
 (paired.length?adLine('Lower score',paired.filter(x=>x.score<x.baseline).length)+adLine('Unchanged',paired.filter(x=>x.score===x.baseline).length)+adLine('Higher score',paired.filter(x=>x.score>x.baseline).length):adHint('Add a baseline when scheduling a follow-up, then record a repeat score.')))
 const paid=withData(a,'cost'),uses=withData(a,'visit')
 const kpi=(label,rows,key,value)=>[label,ratio(countOf(rows,key,value),rows.length),tally(rows,key,value)+' assessed']
 const rates=statStrip([kpi('Improved',resp,'response','Improved'),kpi('Symptoms reported',sym,'symptoms','Symptoms reported'),kpi('Reported taking',adherence,'adherence','Reported taking'),['Missing response',a.length-resp.length,'of '+a.length+' assessments']])
 const distribution=adPanel('Treatment response',bars(a,'response',['Improved','Unchanged','Worsened','Not assessed']))
 const sources=adPanel('Assessment source',bars(a,'source',['Clinician assessed','Patient reported','Mixed sources','Not recorded']))
 const perms=adPanel('Recorded permission',bars(a,'permission',['Care only','Research opt-in','Withdrawn','Not recorded']))
 switch(adminPage){
 case 'outcomes':return rates+sessionOutcomes(a)+adPair(distribution,adPanel('Response trend',trend(a)))+
 adPair(adPanel('Adverse symptoms',bars(a,'symptoms',['Symptoms reported','No symptoms reported','Not assessed'])),adPanel('Medication taking',bars(a,'adherence',['Reported taking','Reported not taking','Not assessed'])))+adPair(sources,symptomsPanel)
 case 'pgx':return statStrip([['Linked assessments',choices.length,'of '+a.length+' assessments'],kpi('Plan implemented',impl,'implementation','Implemented'),['Not linked',a.length-choices.length,'Excluded from breakdowns']])+
 adPair(adPanel('Decision at follow-up',bars(choices,'choice',labels)),adPanel('Plan implementation',bars(choices,'implementation',['Implemented','Not implemented','Not assessed'])))+
 adPanel('Implementation trend',trend(choices,'implementation','Implemented'))+adHint('Each assessment counts once. A recorded decision does not confirm the medication was changed.')
 case 'economics':return statStrip([['Documented cost',paid.length?money(paid.reduce((s,x)=>s+x.cost,0)):'Unknown',paid.length+' of '+a.length+' with cost'],['Visits reported',uses.filter(r=>r.visit!=='No visit').length,'of '+uses.length+' assessed'],['Missing cost',a.length-paid.length,'Excluded from total']])+
 adPanel('Healthcare use',bars(a,'visit',['No visit','Outpatient visit','Emergency visit','Hospital admission','Not assessed']))+
 adHint('Illustrative amounts in USD. No claims verification or estimates of savings.')
 case 'quality':return adPair(adPanel('Fields recorded',[['response','Treatment response'],['symptoms','Adverse symptoms'],['adherence','Medication taking'],['source','Source'],['implementation','Plan implementation'],['visit','Healthcare use'],['cost','Documented cost']].map(([k,name])=>adLine(name,withData(a,k).length+' of '+a.length)).join('')),sources)+
 adPanel('Missing assessments',adLine('Response not assessed',a.length-resp.length)+adLine('No source recorded',a.length-withData(a,'source').length)+adHint('Missing values stay separate from negative findings. Entirely missed visits are tracked on the dashboard.'))
 case 'cohorts':return adPair(distribution,perms)+adPanel('Medication mix',bars(a,'drug',[...new Set(a.map(r=>r.drug))]))+adHint('Aggregate feasibility preview only. No participants are enrolled and no data is released.')
 case 'governance':return adPair(perms,adPanel('Data use controls',adLine('Research release','Blocked')+adLine('Commercial use','Blocked')+adLine('Individual records','Unavailable')+adLine('External exports','Disabled')))+
 adPanel('Review before any secondary use',adHint('These are fictional permission categories. Session assessments default to care only. Research opt-in alone does not grant commercial rights. No release is authorized by this sketch.'))
 }
}
