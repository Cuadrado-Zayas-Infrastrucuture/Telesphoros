
const $=id=>document.getElementById(id), ico=name=>icons[name]||'', compact=matchMedia('(max-width:880px)')
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const meds=['Clopidogrel','Simvastatin','Celecoxib','Omeprazole','Amlodipine','Aspirin','Cholecalciferol','Cyanocobalamin','Docusate','Empagliflozin','Folic acid','Furosemide','Levothyroxine','Losartan','Metformin','Paroxetine','Potassium chloride','Saline nasal spray','Sennosides','Vitamin C']
const candidates=[...meds,'Codeine','Azathioprine','Abacavir']
const uses=['Heart stent','Stroke prevention','Leg circulation']
const labels=['Follow guidance','Keep current medicine','Follow up later']
let decisions=[],drafts={}
let active='Overview',chosen=0,indication=0,opened=false,query='',filter='all',role='Clinician',expanded=false,checkDrug=null,checkUse=0
const selectedKey=()=>chosen+'-'+(chosen===0?indication:0)
const saved=()=>decisions.find(d=>d.key===selectedKey())
const draft=()=>drafts[selectedKey()]??={pick:null,note:''}
const item=(i,u=0)=>{
 if(i===0&&(u===0||u===1))return {kind:'red',icon:'OctagonAlert',title:'Avoid — may not work',why:'This patient’s body may not turn enough clopidogrel into its active form.',next:u===0?'Choose another medicine to prevent blood clots after a heart stent.':'Choose another antiplatelet medicine for stroke prevention.',ref:u}
 if(i===1)return {kind:'amber',icon:'TriangleAlert',title:'Review the dose',why:'Simvastatin may build up in this patient’s body and increase the risk of muscle injury.',next:'Consider another statin or limit the daily dose of simvastatin.',ref:2}
 if(i===20)return {kind:'amber',icon:'CirclePause',title:'Hold — another medicine may interfere',why:'Paroxetine may block the way this patient activates codeine. Pain relief may be weaker than expected.',next:'A pharmacist needs to review this combination.',interaction:true}
 if(i===2||i>=21)return {kind:'amber',icon:'CirclePause',title:'Hold — missing test',why:'The lab report does not include the test needed to check '+candidates[i]+'.',next:'A reviewer needs a confirmed result before guidance can be shown.'}
 if(i===0||i===3)return {kind:'amber',icon:'CirclePause',title:'Hold — cannot advise yet',why:i===0?'Guidance for leg circulation has not been signed off in this example.':'The guidance for this patient’s result has not been verified.',next:'A reviewer must verify the evidence before a decision can be recorded.'}
 return {kind:'neutral',icon:'CircleHelp',title:'No guidance — do not infer',why:'The loaded guidelines do not cover this drug. This does not mean it is safe.',next:'Review this medicine separately.'}
}
const search=(id,label,placeholder)=>'<label class="search">'+ico('Search')+'<input autocomplete="off" type="search" id="'+id+'" aria-label="'+label+'" placeholder="'+placeholder+'"></label>'
const sections={
 Overview:['House','Overview','Decisions and holds','Overview'],
 Followups:['CalendarDays','Follow-ups','Due dates and outcomes','Follow-ups'],
 Medications:['Pill','Medications','Search all 20 medicines','Meds'],
 Genes:['Dna','Test coverage','Which medicines have results','Coverage'],
 Lab:['FlaskConical','Lab results','Reports and missing tests','Results'],
 History:['History','History','Decisions and updates','History']
}
const keyFor=i=>i+'-'+(i===0?indication:0)
const done=i=>decisions.some(d=>d.key===keyFor(i))
function groups(){
 const review=[],held=[],other=[]
 meds.forEach((m,i)=>{const r=item(i,indication);(r.ref!=null?review:r.kind==='neutral'?other:held).push(i)})
 return {review,held,other,pending:review.filter(i=>!done(i)),completed:review.filter(done)}
}
function draw(){
 const allowed=['Clinician','Reviewer','Reader'].includes(role)
 syncAid()
 $('profile').innerHTML=ico('UserRound')+'<span></span>'+ico('ChevronDown')
 $('profile').querySelector('span').textContent=role
 $('profile').setAttribute('aria-label',role+' · Sketch settings')
 $('nav').hidden=!allowed
 $('patient').innerHTML=allowed?patientBanner():'<h1>Patient workspace</h1>'
 if(allowed)$('switchPatient').onclick=choosePatient
 if(!allowed){
 $('tabs').innerHTML='';$('content').removeAttribute('aria-labelledby');$('content').setAttribute('role','region');$('content').setAttribute('aria-label','Access')
 $('content').innerHTML='<section class="panel other"><h2>'+ (role==='Admin'?'Clinical access unavailable':'Hold — identity unavailable')+'</h2><p>'+ (role==='Admin'?'The admin view cannot open clinical records.':'This patient’s identity must be confirmed before opening this workspace.')+'</p></section>';return}
 $('check').onclick=check
 const visible=Object.keys(sections).filter(t=>(t!=='Lab'||role==='Clinician')&&(t!=='Followups'||canFollow()))
 if(!visible.includes(active)){active='Overview';opened=false}
 $('tabs').innerHTML=visible.map(t=>{
 const [icon,label,hint,short]=sections[t]
 return '<button role="tab" id="tab'+t+'" title="'+hint+'" aria-controls="content" tabindex="'+(t===active?0:-1)+'" aria-selected="'+(t===active)+'">'+ico(icon)+'<span class="wide">'+label+'</span><span class="narrow">'+short+'</span></button>'
 }).join('')
 $('content').setAttribute('role','tabpanel');$('content').removeAttribute('aria-label');$('content').setAttribute('aria-labelledby','tab'+active)
 visible.forEach((t,j)=>{
 $('tab'+t).onclick=()=>go(t)
 $('tab'+t).onkeydown=e=>{const n={ArrowLeft:j-1,ArrowUp:j-1,ArrowRight:j+1,ArrowDown:j+1,Home:0,End:visible.length-1}[e.key];if(n!=null){e.preventDefault();go(visible[(n+visible.length)%visible.length])}}
 })
 $('tabs').setAttribute('aria-orientation',compact.matches?'horizontal':'vertical')
 if(opened){$('content').innerHTML='<article id="detail" class="panel" aria-label="Medicine review"></article>';return detail()}
 if(active==='Followups')return followups()
 if(active==='Overview')return overview()
 if(active!=='Medications')return secondary()
 $('content').innerHTML='<section class="panel all" aria-label="Current medications"><div class="tools"><div class="title"><h2>Current medications</h2><span class="count" id="count"></span></div><div class="row">'+search('find','Search medications','Search medications')+'<div class="select"><select id="filter" aria-label="Filter medications"><option value="all">All medications</option><option value="review">With guidance</option><option value="hold">On hold</option><option value="none">No guidance</option></select>'+ico('ChevronDown')+'</div></div></div><div class="list" id="list" aria-label="Medication list" role="region"></div></section>'
 $('find').value=query;$('filter').value=filter
 $('find').oninput=e=>{query=e.target.value;rows()}
 $('filter').onchange=e=>{filter=e.target.value;rows()}
 rows()
}
function go(t){if(t==='Followups'&&active!==t)followFilter='open';if(t==='Medications'&&active!==t){filter='all';query=''}active=t;opened=false;draw();$('tab'+t).focus({preventScroll:true});window.scrollTo(0,0)}
function overview(){
 const {pending,held,completed,other}=groups(),write=role==='Clinician'
 if(!write)pending.push(...completed.splice(0))
 const n=pending.length
 const resume=!write?null:pending.find(i=>drafts[keyFor(i)]?.pick!=null)??pending[0]
 const title=n?(write?(n===1?'1 medicine to review':n+' medicines to review'):'Medicines with guidance'):'All available decisions recorded'
 const sub=n?(write?'Review one medicine at a time, then record what you decide.':'You can read the guidance. Only clinicians can record decisions.'):'Check the holds below before leaving this patient.'
 const task=(i,action,first=false)=>{
 const r=item(i,indication),waiting=r.ref==null,txt=waiting?(i===2?'Missing test':i===3?'Guidance needs verification':'Use not verified'):r.title
 const draft=write&&drafts[keyFor(i)]?.pick!=null&&!done(i)
 return '<div class="task"><div class="taskTitle"><span class="df '+r.kind+'">'+ico(r.icon)+'</span><div><h3>'+meds[i]+'</h3><p class="'+r.kind+'">'+txt+'</p>'+(draft?'<p class="small">Decision in progress</p>':'')+'</div></div><button class="'+(first?'primary':'icon taskOpen')+'" id="task'+i+'" aria-label="'+action+' for '+meds[i]+'" title="'+action+' for '+meds[i]+'" data-med="'+i+'">'+(first?action:'')+ico(first?'ArrowRight':'ChevronRight')+'</button></div>'
 }
 const heading=(id,label,help)=>'<div class="sectionTop"><h2>'+label+'</h2><button id="'+id+'" class="icon helpToggle" aria-expanded="false" aria-controls="'+id+'Text" aria-label="'+help+'" title="'+help+'">'+ico('CircleHelp')+'</button></div>'
 $('content').innerHTML=followSummary()+'<section class="panel todo">'+heading('reviewHelp',title,'How to review medicines')+'<p hidden id="reviewHelpText" class="note">'+(n===1&&write?'Review the guidance, then choose what to do.':sub)+'</p>'+
 pending.map((i,j)=>task(i,write&&i===resume?(drafts[keyFor(i)]?.pick!=null?'Resume review':completed.length?'Continue review':'Start review'):'Review',i===resume)).join('')+
 (completed.length?'<div class="complete"><span class="df good">'+ico('CircleCheck')+completed.length+' '+(completed.length===1?'decision':'decisions')+' recorded</span><button id="past">View history '+ico('ArrowRight')+'</button></div>':'')+'</section>'+
 '<section class="panel waiting">'+heading('holdHelp',held.length+' medicines on hold','How to resolve a hold')+'<p hidden id="holdHelpText" class="note">A reviewer must confirm the evidence before you can record a decision.</p>'+held.map(i=>task(i,'View hold')).join('')+'</section>'+
 '<section class="uncovered"><div><h3>'+other.length+' medicines without guidance</h3><p>Missing guidance does not mean a medicine is safe.</p></div><button class="icon taskOpen" id="uncovered" aria-label="View medicines without guidance" title="View medicines without guidance">'+ico('ChevronRight')+'</button></section>'
 for(const id of ['reviewHelp','holdHelp']){
   const toggle=$(id),note=$(id+'Text')
   toggle.onclick=()=>{note.hidden=!note.hidden;toggle.setAttribute('aria-expanded',String(!note.hidden))}
 }
 wireLinks()
 if($('dueLink'))$('dueLink').onclick=()=>{followFilter='open';go('Followups')}
 if($('past'))$('past').onclick=()=>go('History')
 $('uncovered').onclick=()=>{active='Medications';filter='none';query='';go('Medications');$('find').focus()}
}
function wireLinks(){document.querySelectorAll('[data-med]').forEach(b=>b.onclick=()=>openMed(+b.dataset.med))}
function openMed(i){
 chosen=i;opened=true;draw();$('medTitle').focus({preventScroll:true});window.scrollTo(0,0)
}
function returnToSection(){
 opened=false;draw()
 const prev=$('med'+chosen)||$('task'+chosen)||document.querySelector('[data-med="'+chosen+'"]')||$('tab'+active)
 prev.focus({preventScroll:true});prev.scrollIntoView({block:'nearest'})
}
function nextStep(){
 const i=groups().pending[0]
 return i!=null&&role==='Clinician'?'<button class="primary" id="next">Review '+meds[i].toLowerCase()+' '+ico('ArrowRight')+'</button>':'<button class="primary" id="home">Back to overview '+ico('ArrowRight')+'</button>'
}
function wireNext(){
 if($('next'))$('next').onclick=()=>{active='Overview';openMed(groups().pending[0])}
 if($('home'))$('home').onclick=()=>go('Overview')
}
function rows(){
 let html='',n=0
 for(const [key,label] of [['review','Guidance to review'],['hold','On hold'],['none','No guideline loaded']]){
 const group=meds.map((name,i)=>({name,i,r:item(i,indication)})).filter(({name,r})=>(filter==='all'||key===filter)&&name.toLowerCase().includes(query.trim().toLowerCase())&&(r.ref!=null?'review':r.kind==='neutral'?'none':'hold')===key)
 if(!group.length)continue
 n+=group.length
 html+='<h3 class="group">'+label+' · '+group.length+(key==='none'?'<br>This does not mean it is safe.':'')+'</h3>'
 for(const {name,i,r} of group){
 const record=role!=='Reader'&&done(i)
 html+='<button class="med" id="med'+i+'" data-id="'+i+'"><span class="'+r.kind+' df">'+ico(r.icon)+'</span><span><strong>'+name+'</strong><small class="'+r.kind+'">'+r.title+'</small>'+(record?'<small class="good">Decision recorded</small>':'')+'</span>'+ico('ChevronRight')+'</button>'
 }}
 $('count').textContent=n===20?'20 total':n+' of 20'
 $('filter').parentElement.classList.toggle('filtered',filter!=='all')
 $('list').innerHTML=html||'<div class="empty"><p>No matching medications.</p><button id="clear">Clear search and filters</button></div>'
 if(!html)$('clear').onclick=()=>{query='';filter='all';draw();$('find').focus()}
 document.querySelectorAll('.med').forEach(b=>b.onclick=()=>openMed(Number(b.dataset.id)))
}
function guidance(i,u,isCheck){
 const r=item(i,u),ev=evidence[r.ref],id=isCheck?'tryUse':'use'
 const src=r.ref===2?'https://pubmed.ncbi.nlm.nih.gov/38556976/':'https://pubmed.ncbi.nlm.nih.gov/35034351/'
 const option=i===0?'<div><label for="'+id+'">Indication</label><div class="select"><select id="'+id+'">'+uses.map((s,j)=>'<option value="'+j+'" '+(u===j?'selected':'')+'>'+s+'</option>').join('')+'</select>'+ico('ChevronDown')+'</div></div>':''
 let out='<div class="head"><div><h2 '+(isCheck?'':'tabindex="-1" id="medTitle"')+'>'+candidates[i]+'</h2><p>'+(isCheck?'Read-only check':i<4?'By mouth · Adult':'Current medication')+'</p></div>'+option+'</div>'
 out+='<div class="alert '+r.kind+'">'+ico(r.icon)+'<div><h3>'+r.title+'</h3><p><b>Why</b> &nbsp;'+r.why+'</p><p><b>What to do</b> &nbsp;'+r.next+'</p></div></div>'
 if(ev){
 out+='<details class="evidence" '+(expanded?'open':'')+'><summary>'+ico('BookOpen')+'Guideline and test details'+ico('ChevronDown')+'</summary><div class="source"><strong>Original synthetic wording · '+ev.strength+' recommendation</strong><blockquote>'+esc(ev.text)+'</blockquote><p>'+ev.table+' · Row '+ev.row+' · '+ev.version+'</p><p>'+ev.gene+' '+(r.ref===2?'*1/*5':'*2/*2')+' · '+ev.row+' · Level '+ev.level+'</p><p>Unreviewed example. No official CPIC text is loaded.</p><a target="_blank" rel="noreferrer" href="'+src+'">Background on PubMed</a> · <button class="text" data-gloss>Explain genetic terms</button></div></details>'
 }else if(r.interaction)out+='<button class="text" data-gloss>How can a medicine block another?</button><p><a target="_blank" rel="noreferrer" href="https://dailymed.nlm.nih.gov/dailymed/getFile.cfm?setid=010905f9-3bcb-4b50-9fe8-a3ad0010f14c&amp;type=pdf#page=21">Codeine label on DailyMed</a></p>'
 else out+='<div style="height:16px"></div>'
 return out
}
function detail(){
 syncAid()
 const r=item(chosen,indication),g=groups(),write=role==='Clinician'
 const progress=write&&r.ref!=null?'<span class="progress">'+g.completed.length+' of '+g.review.length+' decisions recorded</span>':''
 $('detail').innerHTML='<div class="return"><button id="back">'+ico('ArrowLeft')+sections[active][1]+'</button>'+progress+'</div><div class="detail">'+guidance(chosen,indication,false)+'</div><div id="decision" class="decision"></div>'
 $('back').onclick=returnToSection
 if(canFollow()){
 const explain=document.createElement('button');explain.className='text whyBtn';explain.id='explain';explain.innerHTML=ico('MessageCircleQuestion')+(r.ref!=null?'Explain this result':r.kind==='neutral'?'Explain missing guidance':'Explain this hold')
 explain.onclick=()=>requestAid('explain')
 $('detail').querySelector('.alert').after(explain)
 }
 if($('use'))$('use').onchange=e=>{indication=+e.target.value;detail();$('use').focus({preventScroll:true});$('announce').textContent=item(0,indication).title}
 if(r.ref==null||!write){
 $('decision').innerHTML='<div class="locked">'+ico('LockKeyhole')+(!write?'Read-only view':r.kind==='neutral'?'No recommendation to act on':'Decision on hold')+'</div><p>'+(!write?'Only a clinician can record decisions.':r.kind==='neutral'?'A decision requires a matching guideline.':'You can continue reviewing other medicines while this is on hold.')+'</p><div class="actions after">'+(chosen===2&&write?'<button class="text" id="lab">View missing test '+ico('ArrowRight')+'</button>':'<span></span>')+nextStep()+'</div>'
 if($('lab'))$('lab').onclick=()=>go('Lab')
 wireNext();return}
 if(saved()){
 const d=saved(),linked=tasks.find(t=>t.key===d.key)
 $('decision').innerHTML='<div class="saved good">'+ico('CircleCheck')+'Decision recorded in this sketch</div><p>'+labels[d.pick]+(chosen===0?' · '+uses[indication]:'')+linkStatus(d)+'</p><div class="actions after"><button class="text" id="view">View history '+ico('ArrowRight')+'</button><button class="'+(d.pick===2&&!linked?'primary':'outline')+'" id="schedule">'+ico('CalendarDays')+(linked?'View follow-up':'Schedule follow-up')+'</button>'+nextStep().replace('class="primary"',d.pick===2&&!linked?'class="outline"':'class="primary"')+'</div>'
 $('decision').insertAdjacentHTML('beforeend','<div class="docs"><button id="noteAction">'+ico('NotebookPen')+'Draft clinical note</button><button id="counselAction">'+ico('FileText')+'Patient explanation</button></div>')
 $('noteAction').onclick=()=>requestAid('note')
 $('counselAction').onclick=()=>requestAid('counsel')
 $('schedule').onclick=()=>linked?showEntry(linked):editFollow('new',null,d)
 $('view').onclick=()=>go('History');wireNext();return}
 const d=draft()
 $('decision').innerHTML='<h3 id="decLabel">What will you do?</h3><div class="choices" role="radiogroup" aria-labelledby="decLabel">'+labels.map((s,j)=>'<label class="choice"><input type="radio" name="choice" value="'+j+'" '+(d.pick===j?'checked':'')+'>'+s+'</label>').join('')+'</div><label id="rationale">Why keep this medicine? (required)<textarea id="why" maxlength="500" placeholder="Use a synthetic reason only"></textarea></label><div class="actions"><span class="small" id="hint" role="status"></span><button class="primary" id="record">Record decision</button></div>'
 const update=()=>{$('record').textContent=d.pick===2?'Record decision and continue':'Record decision';$('rationale').hidden=d.pick!==1;$('record').disabled=d.pick==null||(d.pick===1&&!d.note.trim());$('hint').textContent=d.pick==null?'Choose an option to record your decision.':d.pick===1&&!d.note.trim()?'Enter a reason to continue.':d.pick===2?'Next, choose a follow-up date and save it separately.':'Reloading clears demo decisions.'}
 $('why').value=d.note
 $('why').oninput=e=>{d.note=e.target.value;update()}
 document.querySelectorAll('[name=choice]').forEach(b=>b.onchange=()=>{d.pick=+b.value;update()})
 update()
 $('record').onclick=()=>{
 if(role!=='Clinician'||item(chosen,indication).ref==null||saved()||d.pick==null||(d.pick===1&&!d.note.trim()))return
 decisions.unshift({key:selectedKey(),subject:meds[chosen]+(chosen===0?' · '+uses[indication]:''),pick:d.pick,note:d.pick===1?d.note:''})
 detail();$('announce').textContent='Decision recorded in this sketch.';$('schedule').focus();if(d.pick===2)editFollow('new',null,saved())
 }
}
function secondary(){
 const entry=(name,sub,action='')=>'<div class="entry"><div><strong>'+esc(name)+'</strong><p>'+esc(sub)+'</p></div>'+action+'</div>'
 const link=i=>'<button class="outline" data-med="'+i+'">Review '+ico('ArrowRight')+'</button>'
 let body
 if(active==='Genes')body='<h2>What this patient’s lab covers</h2><p>A test result alone does not establish whether a medicine is appropriate.</p>'+entry('Celecoxib','Missing test · Guidance on hold',link(2))+entry('Clopidogrel','Test result available · Guidance depends on use',link(0))+entry('Simvastatin','Test result available',link(1))+entry('Omeprazole','Test result available · Guidance unverified',link(3))+'<details><summary>'+ico('Dna')+'Genetic details'+ico('ChevronDown')+'</summary><p>CYP2C19 *2/*2 · Poor Metabolizer</p><p>SLCO1B1 *1/*5 · Decreased Function</p><p>CYP2C9 · Not tested</p><button class="text" data-gloss>Explain genetic terms</button></details>'
 if(active==='Lab')body='<h2>Lab results</h2><p>Synthetic report · December 18, 2026</p>'+entry('Missing test for celecoxib','No result is available. A new test would require a separate lab order.',link(2))+entry('Two results available','These cover the tests needed to review clopidogrel, simvastatin and omeprazole.','<button class="outline" id="coverage">View coverage</button>')
 if(active==='History')body='<h2>Patient history</h2><p>Demo activity in this session</p>'+(canFollow()?reviewedNotes.map(x=>entry(x.subject,x.text)).join(''):'')+(canFollow()?activity.map(x=>entry(x.title,x.line)).join(''):'')+(role!=='Reader'?decisions.map(d=>entry(d.subject,labels[d.pick]+(d.note?' · '+d.note:'')+linkStatus(d))).join(''):'')+entry('Genetic report received','December 18, 2026 · Two test results')+entry('Medication list updated','December 17, 2026 · 20 medications')
 $('content').innerHTML='<section class="panel other">'+body+'</section>'
 if($('coverage'))$('coverage').onclick=()=>go('Genes')
 wireLinks()
}
const dialog=$('dialog')
function modal(title,html,el=dialog){
 el.innerHTML='<div class="dialogTop"><h2 id="'+(el===dialog?'dialogTitle':'glossTitle')+'">'+title+'</h2><button class="icon" aria-label="Close">'+ico('X')+'</button></div>'+html
 el.querySelector('button').onclick=()=>el.close()
 el.showModal()
}
document.addEventListener('click',e=>{if(e.target.closest('[data-gloss]'))modal('Genetic terms','<h3>Gene</h3><p>Instructions the body uses to make a protein. Some proteins help process medicines.</p><h3>Diplotype</h3><p>The two versions of a gene listed together in a report.</p><h3>Phenotype</h3><p>How the gene is expected to work based on the test result.</p><h3>Phenoconversion</h3><p>Another medicine can change how well a protein works. A genetic test alone may then give an incomplete picture.</p>',$('glossary'))})
function check(){
 checkDrug=null;checkUse=0
 modal('Check a new medicine','<p class="small">'+esc(demoPatientName)+' · Synthetic example · Nothing is saved.</p>'+search('try','Search a medicine','Search a medicine, e.g. codeine')+'<div id="matches"></div>')
 const input=$('try')
 function suggest(){
 const q=input.value.trim().toLowerCase()
 const ids=q?candidates.map((_,i)=>i).filter(i=>candidates[i].toLowerCase().includes(q)):[20,0,2,3,1,21,22]
 $('matches').innerHTML='<div class="suggestions">'+(ids.length?ids.map(i=>'<button data-try="'+i+'">'+candidates[i]+' '+ico('ChevronRight')+'</button>').join(''):'<p>No match in this sketch. No guidance available.</p>')+'</div>'
 dialog.querySelectorAll('[data-try]').forEach(b=>b.onclick=()=>{checkDrug=+b.dataset.try;checkUse=0;input.value=candidates[checkDrug];result();input.focus();input.select()})
 }
 function result(){
 $('matches').innerHTML=guidance(checkDrug,checkUse,true)
 if($('tryUse'))$('tryUse').onchange=e=>{checkUse=+e.target.value;result();$('tryUse').focus()}
 $('announce').textContent=item(checkDrug,checkUse).title
 }
 input.oninput=()=>{checkDrug=null;suggest()}
 input.onkeydown=e=>{if(e.key==='ArrowDown'){e.preventDefault();dialog.querySelector('[data-try]')?.focus()}}
 suggest();input.focus()
}
$('profile').onclick=()=>{
 modal('Sketch settings','<p class="small">Synthetic data only. Reset sketch clears chart edits and keeps saved chats and preferences.</p><label class="entry">Preview as<select id="role">'+['Clinician','Reviewer','Reader','Admin','Identity on hold'].map(s=>'<option>'+s+'</option>').join('')+'</select></label><label class="entry">Genetic details<select id="pref"><option>Collapsed</option><option>Expanded</option></select></label><div class="chatPrefs"><h3>Chat preferences</h3><p class="small" id="chatPrefInfo" role="status">'+chatPreferenceInfo()+'</p><button id="resetChat">Reset chat preferences</button></div><div class="actions"><button id="reset">'+ico('RotateCcw')+'Reset sketch</button><button id="done" class="primary">Apply</button></div>')
 $('role').value=role;$('pref').selectedIndex=+expanded
 $('resetChat').onclick=resetChatPreferences
 $('reset').onclick=()=>location.reload()
 $('done').onclick=()=>{if(role!==$('role').value)clearAidState();role=$('role').value;expanded=!!$('pref').selectedIndex;dialog.close();draw()}
}
function theme(dark){
 document.documentElement.dataset.theme=dark?'dark':'light'
 $('theme').innerHTML=ico(dark?'Sun':'Moon');$('theme').setAttribute('aria-label',dark?'Use light theme':'Use dark theme')
}
$('theme').onclick=()=>theme(document.documentElement.dataset.theme!=='dark')
compact.onchange=()=>$('tabs').setAttribute('aria-orientation',compact.matches?'horizontal':'vertical')
theme(false)
