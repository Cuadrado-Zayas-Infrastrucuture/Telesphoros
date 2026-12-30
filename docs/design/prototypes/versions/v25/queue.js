// Only the assigned work in this synthetic session. The chart stays authoritative.
let atDesk=['','#home','#intake','#registration','#upload','#outgoing','#referrals','#review','#physician','#conflict','#decision','#lipids','#plan','#plan-es'].includes(location.hash), fromDesk=atDesk
let view='all',term='',briefOpen=!matchMedia("(max-width:960px)").matches,round=null,paused=null,notice='',priorDock=null
const reviewedReports=new Set()
const recent=[]
const views={all:'All patients',attention:'Needs attention',today:'Today',results:'New results'}
const chartFor=person=>person===patient?currentChart():charts.get(person.id)||blankChart(person)
function workFor(person){
 const chart=chartFor(person),out=[]
 for(const t of chart.tasks){
  if(t.owner!=='You'||!t.due||t.due>today)continue
  const late=t.due<today,days=(Date.parse(today)-Date.parse(t.due))/86400000
  const time=t.revision||t.key||!(person.consult?t.i===1:t.i===4)?'':person.time
  const consult=person.consult&&t.i===1&&!t.revision
  out.push({kind:'visit',t,view:late?'attention':'today',order:late?0:time?2:3,
   stamp:late?days+(days===1?' day overdue':' days overdue'):time||'Due today',
   label:followName(t)+(consult?' consultation':' follow-up'),action:consult?'Open visit':'Review',icon:late?'Clock3':'CalendarDays'})
 }
 for(const d of chart.decisions){
  if(d.pick===2&&!chart.tasks.some(t=>t.key===d.key))
   out.push({kind:'schedule',d,view:'attention',order:1,stamp:'No date set',label:meds[Number(d.key.split('-')[0])]+' follow-up',action:'Schedule',icon:'CalendarPlus'})
 }
 const assigned=person.review
 for(const i of [0,1]){
  const key=i+'-'+(i===0?chart.indication:0)
  const draft=chart.drafts[key]?.pick!=null
  if((assigned!==i&&!draft)||chart.decisions.some(d=>d.key===key))continue
  const held=item(i,chart.indication).ref==null
  out.push({kind:'decision',i,view:'attention',order:1,stamp:held?'On hold':draft?'In progress':'Decision pending',
   label:meds[i]+' review',action:held?'View hold':draft?'Resume':'Review',icon:'Pill'})
 }
 if(person.receipt&&!reviewedReports.has(person.id))
  out.push({kind:'report',view:'results',order:4,stamp:'Assigned '+person.receipt,label:'New PGx report',action:'View report',icon:'FlaskConical'})
 return out.sort(byPriority)
}
function byPriority(a,b){return a.order-b.order||(a.t?.due||'').localeCompare(b.t?.due||'')}
function assignedWork(){
 return patients.flatMap(person=>workFor(person).map(w=>({...w,person}))).sort(byPriority)
}
function distinctCases(items){
 const seen=new Set()
 return items.filter(w=>!seen.has(w.person.id)&&seen.add(w.person.id))
}
function caseList(items){
 const match=p=>(p.name+' '+p.id).toLowerCase().includes(term.toLowerCase().trim())
 const list=distinctCases(items.filter(w=>(view==='all'||w.view===view)&&match(w.person)))
 if(view==='all'&&term.trim())for(const person of patients){
  if(match(person)&&!list.some(w=>w.person===person))list.push({person,kind:'chart',stamp:'No work due',label:'Patient overview',action:'Open chart',icon:'NotebookText'})
 }
 return list
}
function rememberPlace(){
 if(!fromDesk||atDesk||role!=='Clinician')return
 const last=recent.findIndex(x=>x.person===patient)
 if(last>=0)recent.splice(last,1)
 recent.unshift({person:patient,tab:active,i:opened?chosen:null})
 recent.length=Math.min(3,recent.length)
}
function leaveRound(){
 if(priorDock!==null)docked=priorDock&&wide.matches
 priorDock=null
 round=null
}
function resetDeskRole(next){
 window.intakeUI.leave()
 leaveRound();paused=null;recent.length=0;view='all';term='';notice=''
 atDesk=next==='Clinician'&&fromDesk
}
function returnHome(){
 if(role!=='Clinician')return
 rememberPlace()
 if(round)paused=round
 leaveRound()
 atDesk=true;fromDesk=true
 draw();window.scrollTo(0,0);$('deskTitle')?.focus({preventScroll:true})
}
function openCase(w,focus=false){
 if(role!=='Clinician'||!w)return
 if(!atDesk)rememberPlace()
 if(!focus)leaveRound()
 atDesk=false;fromDesk=true;notice=''
 switchChart(w.person)
 if(w.kind==='visit'||w.kind==='schedule')active='Followups'
 if(w.kind==='report')active='Lab'
 if(w.tab)active=w.tab
 if(w.i!=null){chosen=w.i;opened=true}
 draw();window.scrollTo(0,0)
 $('switchPatient').focus({preventScroll:true})
 if(!focus&&w.kind==='visit'){
  const entry=tasks.find(t=>t===w.t)||tasks.find(t=>t.due===w.t.due&&t.i===w.t.i)
  if(entry)showEntry(entry)
 }
 if(!focus&&w.kind==='schedule')editFollow('new',null,w.d)
}
function startRound(list){
 const people=list.filter(w=>w.kind!=='chart').map(w=>w.person)
 if(!people.length)return
 paused=null
 round={people,index:0,view}
 enterStep()
}
function enterStep(){
 if(priorDock===null)priorDock=docked
 docked=false
 const person=round.people[round.index],work=workFor(person)
 const pick=work.find(w=>round.view==='all'||w.view===round.view)
 openCase({person,...pick},true)
}
function reportAction(){
 if(!patient.receipt||role!=='Clinician')return
 const read=reviewedReports.has(patient.id)
 $('content').firstElementChild.insertAdjacentHTML('beforeend','<div class="reportLine"><span>Assigned today at '+patient.receipt+'</span>'+
  (read?'<strong class="good">Receipt acknowledged</strong>':'<button id="markRead">Acknowledge receipt</button>')+
  '<button id="verifyLab23" class="primary">Review PGx report'+ico('ArrowRight')+'</button></div>')
 $('verifyLab23').onclick=()=>{window.intakeUI.lab(patient);returnHome()}
 if(!read)$('markRead').onclick=()=>{
  reviewedReports.add(patient.id)
  activity.unshift({title:'Report received',line:fmt(today)+' — Receipt acknowledged in this sketch'})
  secondary();updateRoute();$('announce').textContent='Receipt acknowledged.';$('tabLab').focus()
 }
}
function updateRoute(){
 const bar=$('route')
 bar.hidden=atDesk||role!=='Clinician'||!fromDesk
 bar.replaceChildren()
 if(bar.hidden)return
 const work=workFor(patient),selected=work.filter(w=>!round||round.view==='all'||w.view===round.view)
 const k=round?.index,n=round?.people.length,last=k===n-1
 const target=selected[0],label=target?target.label:'No remaining work in this view'
 const jump=target&&(target.kind==='visit'||target.kind==='schedule'||target.kind==='decision'&&(!opened||chosen!==target.i)||target.kind==='report'&&(opened||active!=='Lab'))
 bar.innerHTML='<div class="frame routeInner"><button id="toQueue">'+ico('ArrowLeft')+(round?'Pause':'Work queue')+'</button>'+
 (round?'<div class="stepCount"><strong id="progress">Focus mode / '+(k+1)+' of '+n+'</strong><div aria-hidden="true"><i style="width:'+100*(k+1)/n+'%"></i></div></div>':'')+
 '<div class="caseAim">'+(jump?'<button id="caseLink">'+esc(label)+ico('ArrowUpRight')+'</button>':'<span>'+esc(label)+'</span>')+'</div>'+
 (round?'<div class="routeBtns"><button id="previous" class="icon" aria-label="Previous patient" '+(k?'':'disabled')+'>'+ico('ChevronLeft')+'</button>'+
 '<button class="primary" id="forward">'+(last?'Finish focus':'Next patient')+ico('ArrowRight')+'</button></div>':'<button id="referCurrent">'+ico('ArrowUpRight')+'Refer patient</button>')+'</div>'
 $('toQueue').onclick=returnHome
 if($('referCurrent'))$('referCurrent').onclick=()=>{window.intakeUI.refer(patient);returnHome()}
 if(jump)$('caseLink').onclick=()=>{
  if(target.kind==='visit')showEntry(target.t)
  else if(target.kind==='schedule')editFollow('new',null,target.d)
  else if(target.kind==='decision')openMed(target.i)
  else go('Lab')
 }
 if(!round)return
 $('previous').onclick=()=>{if(round.index>0){round.index--;enterStep()}}
 $('forward').onclick=()=>{
  if(!last){round.index++;enterStep();return}
  const remaining=round.people.filter(p=>workFor(p).some(w=>round.view==='all'||round.view===w.view)).length
  notice='Focus finished / '+remaining+' of '+n+' patients still need attention in this view'
  leaveRound();returnHome()
 }
}
function renderDesk(){
 window.intakeUI.unmount()
 updateRoute()
 $('desk').hidden=!atDesk
 $('desk').replaceChildren()
 if(!atDesk)return false
 window.clearOutcomes()
 for(const id of ['admin','nav'])$(id).hidden=true
 for(const id of ['admin','tabs','patient','content','announce'])$(id).replaceChildren()
 document.querySelector('.banner').hidden=true
 document.querySelector('.layout').hidden=true
 if(window.intakeUI.render($('desk'),patients,today,returnHome,(person,tab)=>{
   const resume=tab==='Lab'&&paused?.people[paused.index]===person
   if(resume){round=paused;paused=null;priorDock=docked;docked=false}
   openCase({person,tab},resume)
 }))return true
 $('desk').innerHTML='<div class="dayTop"><div><h1 id="deskTitle" tabindex="-1">Work queue</h1><div>'+new Date(today+'T12:00:00Z').toLocaleDateString('en-US',{dateStyle:'full',timeZone:'UTC'})+'</div></div>'+
 '<div class="dayActions">'+(paused?'<button class="outline" id="resumeFocus">Resume focus</button>':'')+
 '<button class="outline" id="openReview23">'+ico('FileText')+'PGx review</button><button class="outline" id="newIntake">'+ico('UserPlus')+'Patient intake</button><button id="focusStart" class="primary">'+ico('Focus')+'Start focus mode</button></div></div>'+
 (notice?'<div class="dayNotice" role="status">'+esc(notice)+'<button class="icon" id="hideNotice" aria-label="Dismiss summary">'+ico('X')+'</button></div>':'')+
 '<div class="dayGrid"><section class="panel queuePanel" aria-label="Assigned patients">'+
 '<div class="queueTop"><h2>My patients</h2><label>'+ico('Search')+'<input type="search" id="queueSearch" autocomplete="off" placeholder="Find by name or ID" aria-label="Search patients by name or ID"></label></div>'+
 '<div class="dayViews" role="group" aria-label="Filter work queue"></div><div id="cases"></div>'+
 '<div class="queueFoot"><span id="caseCount" role="status"></span><button id="orderInfo">'+ico('Info')+'Queue order</button></div></section>'+
 '<aside class="daySide" aria-label="Shift tools"><section class="panel briefing"><h2><button id="briefToggle" aria-controls="briefBody">'+ico('NotebookText')+'AI briefing'+ico('ChevronDown')+'</button></h2><div id="briefBody"></div></section>'+
 '<section class="panel resumePanel"><h2>Continue working</h2><div id="recentCases"></div></section></aside></div>'
 window.intakeUI.connect($('desk'),draw)
 const items=assignedWork()
 function refresh(){
  const list=caseList(items)
  $('focusStart').disabled=!list.some(w=>w.kind!=='chart')
  $('focusStart').onclick=()=>startRound(list)
  const buttons=document.querySelector('.dayViews')
  buttons.innerHTML=Object.entries(views).map(([key,label])=>'<button data-view="'+key+'" aria-pressed="'+(view===key)+'">'+label+' <span>'+distinctCases(items.filter(w=>key==='all'||w.view===key)).length+'</span></button>').join('')
  buttons.querySelectorAll('button').forEach(b=>b.onclick=()=>{view=b.dataset.view;refresh();buttons.querySelector('[aria-pressed=true]').focus({preventScroll:true})})
  const total=items.filter(w=>list.some(x=>x.person===w.person)&&(view==='all'||w.view===view)).length
  $('caseCount').textContent=list.length+(list.length===1?' patient':' patients')+' / '+total+(total===1?' task':' tasks')
  $('cases').innerHTML=list.map(w=>{
   const more=items.filter(x=>x.person===w.person&&(view==='all'||view===x.view)).length-1
   const status=w.order===0?'red':w.order===1?'amber':''
   return '<button class="caseRow"><span class="rowWho"><strong>'+esc(w.person.name)+'</strong><small>'+w.person.id+'</small></span>'+
    '<span class="rowWhat">'+ico(w.icon)+'<span>'+esc(w.label)+'<small class="'+status+'">'+w.stamp+(more>0?' / '+more+' more':'')+'</small></span></span>'+
    '<span class="rowAction">'+w.action+ico('ChevronRight')+'</span></button>'
  }).join('')||'<div class="emptyDay"><h3>'+(term?'No matching patients':'No assigned work here')+'</h3><button id="resetQueue">Show all patients</button></div>'
  document.querySelectorAll('.caseRow').forEach((b,i)=>b.onclick=()=>openCase(list[i]))
  if($('resetQueue'))$('resetQueue').onclick=()=>{view='all';term='';$('queueSearch').value='';refresh();$('queueSearch').focus()}
 }
 $('queueSearch').value=term
 $('queueSearch').oninput=e=>{term=e.target.value;refresh()}
 refresh()
 if(paused)$('resumeFocus').onclick=()=>{round=paused;paused=null;view=round.view;term='';enterStep()}
 if($('hideNotice'))$('hideNotice').onclick=()=>{notice='';document.querySelector('.dayNotice').remove();$('deskTitle').focus()}
 $('orderInfo').onclick=()=>modal('Queue order','<div class="queueInfo"><h3>Assigned work only</h3><p>Overdue visits first, then unresolved reviews, today’s visits and new reports.</p><p>Each patient appears once per view. Open a chart to see other tasks.</p><h3>Focus mode</h3><p>Steps through the filtered patients. Skipping a case leaves it open. Pause to return here.</p><p>Demo priorities only. Clinical urgency is not inferred.</p></div>')
 renderDailyBrief(items)
 const recents=recent.length?recent:[{person:patients[2],tab:'Medications',i:0},{person:patients[1],tab:'Followups',i:null}]
 $('recentCases').innerHTML=recents.map(r=>'<button><span>'+esc(r.person.name)+'<small>'+(r.i!=null?meds[r.i]+' review':sections[r.tab][1])+'</small></span>'+ico('ChevronRight')+'</button>').join('')
 $('recentCases').querySelectorAll('button').forEach((b,i)=>b.onclick=()=>openCase(recents[i]))
 return true
}
function renderDailyBrief(items){
 const body=$('briefBody')
 const rows=[]
 const add=(set,title,icon)=>{if(set.length)rows.push({w:set[0],title,icon})}
 const pending=items.filter(x=>x.view==='attention'),visits=items.filter(x=>x.view==='today'),labs=items.filter(x=>x.view==='results')
 if(pending.length){
  const first=pending[0],visitsDue=items.filter(w=>w.person===first.person&&w.kind==='visit').length
  add(pending,first.order===0?'Start with the overdue visit':'Review pending work','Clock3')
  if(first.kind==='visit'&&visitsDue>1)rows[0].detail=visitsDue+' follow-ups due'
 }
 add(visits,visits.length+' visit'+(visits.length===1?'':'s')+' today','CalendarDays')
 add(labs,labs.length+' unread report'+(labs.length===1?'':'s'),'FlaskConical')
 body.innerHTML='<div class="briefMeta">Offline preview / Assigned work</div>'+
 (rows.map(({w,title,icon,detail})=>'<button>'+ico(icon)+'<span><strong>'+title+'</strong><small>'+esc(w.person.name)+' / '+(detail||(w.view==='attention'?w.label:w.stamp))+'</small></span>'+ico('ArrowUpRight')+'</button>').join('')||'<div class="briefMeta">No assigned work due</div>')
 body.querySelectorAll('button').forEach((b,i)=>b.onclick=()=>openCase(rows[i].w))
 if(items.length){
  body.insertAdjacentHTML('beforeend','<button id="allBrief">View all '+items.length+(items.length===1?' task':' tasks')+ico('ChevronRight')+'</button>')
  $('allBrief').onclick=()=>{
   modal('Assigned work',items.map(w=>'<button class="briefTask"><span><strong>'+esc(w.person.name)+'</strong><small>'+esc(w.label)+' / '+esc(w.stamp)+'</small></span>'+ico('ChevronRight')+'</button>').join(''))
   dialog.querySelectorAll('.briefTask').forEach((b,i)=>b.onclick=()=>{dialog.close();openCase(items[i])})
  }
 }
 const sync=()=>{body.hidden=!briefOpen;$('briefToggle').setAttribute('aria-expanded',String(briefOpen))}
 $('briefToggle').onclick=()=>{briefOpen=!briefOpen;sync()}
 sync()
}
