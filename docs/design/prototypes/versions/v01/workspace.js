const $=id=>document.getElementById(id), ico=name=>icons[name]||'', mobile=matchMedia('(max-width:1023px)')
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const meds=['Clopidogrel','Simvastatin','Celecoxib','Omeprazole','Amlodipine','Aspirin','Cholecalciferol','Cyanocobalamin','Docusate','Empagliflozin','Folic acid','Furosemide','Levothyroxine','Losartan','Metformin','Paroxetine','Potassium chloride','Saline nasal spray','Sennosides','Vitamin C']
const candidates=[...meds,'Codeine','Azathioprine','Abacavir']
const uses=['Heart stent','Stroke prevention','Leg circulation']
const labels=['Follow guidance','Keep current medicine','Follow up later']
const decisions=[],drafts={}, tabs=['Medications','Genes','Lab','History']
let active='Medications',chosen=0,indication=0,opened=false,query='',filter='all',role='Clinician',expanded=false,scroll=0,checkDrug=null,checkUse=0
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
function draw(){
 const allowed=role!=='Admin'&&role!=='Identity on hold'
 $('profile').innerHTML=ico('UserRound')+'<span></span>'+ico('ChevronDown')
 $('profile').querySelector('span').textContent=role
 $('profile').setAttribute('aria-label',role+' · Sketch settings')
 $('tabs').hidden=!allowed
 $('patient').innerHTML=allowed?'<div class="avatar" aria-hidden="true">ER</div><div><h1>Elena Rivera</h1><div class="meta"><span>64 years</span><span>Female</span><span>Born May 8, 1962</span><span>DEMO-0042</span></div></div><div class="spacer"></div><button class="primary" id="check">'+ico('Search')+'Check a new medicine</button>':'<h1>Patient workspace</h1>'
 if(!allowed){
 $('tabs').innerHTML='';$('content').removeAttribute('aria-labelledby');$('content').setAttribute('role','region');$('content').setAttribute('aria-label','Access')
 $('content').innerHTML='<section class="panel other"><h2>'+ (role==='Admin'?'Clinical access unavailable':'Hold — identity unavailable')+'</h2><p>'+ (role==='Admin'?'The admin view cannot open clinical records.':'This patient’s identity must be confirmed before opening this workspace.')+'</p></section>';return}
 $('check').onclick=check
 const visible=tabs.filter(t=>t!=='Lab'||role==='Clinician')
 if(!opened)document.querySelector('.split')?.classList.remove('opened');if(!visible.includes(active))active='Medications'
 $('tabs').innerHTML=visible.map(t=>'<button role="tab" id="tab'+t+'" aria-controls="content" tabindex="'+(t===active?0:-1)+'" aria-selected="'+(t===active)+'">'+ico(['Pill','Dna','FlaskConical','History'][tabs.indexOf(t)])+t+'</button>').join('')
 $('content').setAttribute('role','tabpanel');$('content').setAttribute('aria-labelledby','tab'+active)
 visible.forEach((t,j)=>{
 $('tab'+t).onclick=()=>go(t)
 $('tab'+t).onkeydown=e=>{const n={ArrowLeft:j-1,ArrowRight:j+1,Home:0,End:visible.length-1}[e.key];if(n!=null){e.preventDefault();go(visible[(n+visible.length)%visible.length])}}
 })
 if(active!=='Medications')return secondary()
 $('content').innerHTML='<div class="split '+(opened?'opened':'')+'"><section class="panel rail" aria-label="Current medications"><div class="tools"><div class="title"><h2 style="font-size:18px">Current medications</h2><span class="count" id="count"></span></div><div class="row">'+search('find','Search medications','Search medications')+'<label class="icon outline filter df" style="justify-content:center">'+ico('SlidersHorizontal')+'<select id="filter" aria-label="Filter medications"><option value="all">All medications</option><option value="review">With guidance</option><option value="hold">On hold</option><option value="none">No guidance</option></select></label></div></div><div class="list" id="list" tabindex="0" aria-label="Medication list" role="region"></div></section><article id="detail" class="panel" aria-label="Medicine review"></article></div>'
 $('find').value=query;$('filter').value=filter
 $('find').oninput=e=>{opened=false;document.querySelector('.split').classList.remove('opened');query=e.target.value;scroll=0;rows();detail()}
 $('filter').onchange=e=>{opened=false;document.querySelector('.split').classList.remove('opened');filter=e.target.value;scroll=0;rows();detail()}
 rows();detail()
}
function go(t){active=t;draw();$('tab'+t).focus({preventScroll:true})}
function rows(){
 let html='',n=0
 for(const [key,label] of [['review','Guidance to review'],['hold','On hold'],['none','No guideline loaded']]){
 const group=meds.map((name,i)=>({name,i,r:item(i,indication)})).filter(({name,r})=>(filter==='all'||key===filter)&&name.toLowerCase().includes(query.trim().toLowerCase())&&(r.ref!=null?'review':r.kind==='neutral'?'none':'hold')===key)
 if(!group.length)continue
 n+=group.length
 html+='<h3 class="group">'+label+' · '+group.length+(key==='none'?'<br>This does not mean it is safe.':'')+'</h3>'
 for(const {name,i,r} of group){
 const record=decisions.some(d=>d.key===i+'-'+(i===0?indication:0))
 html+='<button class="med" id="med'+i+'" data-id="'+i+'" aria-current="'+(chosen===i)+'"><span class="'+r.kind+' df">'+ico(r.icon)+'</span><span><strong>'+name+'</strong><small class="'+r.kind+'">'+r.title+'</small>'+(record?'<small class="good">Decision recorded</small>':'')+'</span>'+ico('ChevronRight')+'</button>'
 }}
 $('count').textContent=n===20?'20 total':n+' of 20'
 $('filter').parentElement.classList.toggle('filtered',filter!=='all')
 $('list').innerHTML=html||'<div class="empty"><p>No matching medications.</p><button id="clear">Clear search and filters</button></div>'
 if(!html)$('clear').onclick=()=>{query='';filter='all';draw();$('find').focus()}
 $('list').scrollTop=scroll
 $('list').onscroll=()=>{if(!mobile.matches)scroll=$('list').scrollTop}
 document.querySelectorAll('.med').forEach(b=>b.onclick=()=>openMed(Number(b.dataset.id)))
}
function openMed(i){
 chosen=i;opened=true
 document.querySelector('.split').classList.add('opened')
 document.querySelectorAll('.med').forEach(b=>b.setAttribute('aria-current',String(+b.dataset.id===i)))
 detail();$('medTitle').focus({preventScroll:true})
 if(mobile.matches)window.scrollTo(0,0)
 else if($('detail').getBoundingClientRect().top<0)$('detail').scrollIntoView()
}
function guidance(i,u,isCheck){
 const r=item(i,u),ev=evidence[r.ref],id=isCheck?'tryUse':'use'
 const src=r.ref===2?'https://pubmed.ncbi.nlm.nih.gov/38556976/':'https://pubmed.ncbi.nlm.nih.gov/35034351/'
 const option=i===0?'<div><label for="'+id+'">What is this medicine for?</label><div class="select"><select id="'+id+'">'+uses.map((s,j)=>'<option value="'+j+'" '+(u===j?'selected':'')+'>'+s+'</option>').join('')+'</select>'+ico('ChevronDown')+'</div></div>':''
 let out='<div class="head"><div><h2 '+(isCheck?'':'tabindex="-1" id="medTitle"')+'>'+candidates[i]+'</h2><p>'+(isCheck?'Read-only check':i<4?'By mouth · Adult':'Current medication')+'</p></div>'+option+'</div>'
 out+='<div class="alert '+r.kind+'">'+ico(r.icon)+'<div><h3>'+r.title+'</h3><p><b>Why</b> &nbsp;'+r.why+'</p><p><b>What to do</b> &nbsp;'+r.next+'</p></div></div>'
 if(ev){
 out+='<details class="evidence" '+(expanded?'open':'')+'><summary>'+ico('BookOpen')+'Guideline &amp; genetic details'+ico('ChevronDown')+'</summary><div class="source"><strong>Original synthetic wording · '+ev.strength+' recommendation</strong><blockquote>'+esc(ev.text)+'</blockquote><p>'+ev.table+' · Row '+ev.row+' · '+ev.version+'</p><p>'+ev.gene+' '+(r.ref===2?'*1/*5':'*2/*2')+' · '+ev.row+' · Level '+ev.level+'</p><p>Unreviewed example. No official CPIC text is loaded.</p><a target="_blank" rel="noreferrer" href="'+src+'">Background on PubMed</a> · <button class="text" data-gloss>Explain genetic terms</button></div></details>'
 }else if(r.interaction)out+='<button class="text" data-gloss>How can a medicine block another?</button><p><a target="_blank" rel="noreferrer" href="https://dailymed.nlm.nih.gov/dailymed/getFile.cfm?setid=010905f9-3bcb-4b50-9fe8-a3ad0010f14c&amp;type=pdf#page=21">Codeine label on DailyMed</a></p>'
 else out+='<div style="height:16px"></div>'
 return out
}
function detail(){
 if(!$('med'+chosen)&&!opened){
 $('detail').innerHTML='<div class="empty"><h2>' + (document.querySelector('.med')?'Choose a medication':'No medications found')+'</h2><p>'+(document.querySelector('.med')?'Select a matching medication to review its guidance.':'Try a different name or clear your filters.')+'</p></div>'
 return
 }
 const r=item(chosen,indication)
 $('detail').innerHTML='<div class="detail"><button class="back" id="back">'+ico('ArrowLeft')+'All medications</button>'+guidance(chosen,indication,false)+'</div><div id="decision" class="decision"></div>'
 $('back').onclick=()=>{opened=false;document.querySelector('.split').classList.remove('opened');const prev=$('med'+chosen)||$('find');prev.focus();prev.scrollIntoView({block:'center'})}
 if($('use'))$('use').onchange=e=>{indication=+e.target.value;filter='all';$('filter').value=filter;rows();detail();$('use').focus({preventScroll:true});$('announce').textContent=item(0,indication).title}
 if(r.ref==null||role!=='Clinician'){
 $('decision').innerHTML='<div class="locked">'+ico('LockKeyhole')+(role!=='Clinician'?'Read-only view':r.ref==null&&r.kind==='neutral'?'No recommendation to act on':'Decision on hold')+'</div><p>'+(role!=='Clinician'?'Only a clinician can record decisions.':r.kind==='neutral'?'A decision requires a matching guideline.':'Decisions are unavailable until the evidence is confirmed.')+'</p>'+(chosen===2&&role==='Clinician'?'<button class="text" id="lab">View lab coverage '+ico('ArrowRight')+'</button>':'')
 if($('lab'))$('lab').onclick=()=>go('Lab')
 return}
 if(saved()){
 $('decision').innerHTML='<div class="saved good">'+ico('CircleCheck')+'Decision recorded in this sketch</div><p>'+labels[saved().pick]+(chosen===0?' · '+uses[indication]:'')+'</p><button class="text" id="view">View history '+ico('ArrowRight')+'</button>'
 $('view').onclick=()=>go('History');return}
 const d=draft()
 $('decision').innerHTML='<h3 id="decLabel">Your decision</h3><div class="choices" role="radiogroup" aria-labelledby="decLabel">'+labels.map((s,j)=>'<label class="choice"><input type="radio" name="choice" value="'+j+'" '+(d.pick===j?'checked':'')+'>'+s+'</label>').join('')+'</div><label id="rationale">Why keep this medicine? (required)<textarea id="why" maxlength="500" placeholder="Use a synthetic reason only"></textarea></label><div class="actions"><span class="small">'+ico('Info')+'Reloading clears demo decisions.</span><button class="primary" id="record">Record decision</button></div>'
 const update=()=>{$('rationale').hidden=d.pick!==1;$('record').disabled=d.pick==null||(d.pick===1&&!d.note.trim())}
 $('why').value=d.note
 $('why').oninput=e=>{d.note=e.target.value;update()}
 document.querySelectorAll('[name=choice]').forEach(b=>b.onchange=()=>{d.pick=+b.value;update()})
 update()
 $('record').onclick=()=>{
 if(role!=='Clinician'||item(chosen,indication).ref==null||saved()||d.pick==null||(d.pick===1&&!d.note.trim()))return
 decisions.unshift({key:selectedKey(),subject:meds[chosen]+(chosen===0?' · '+uses[indication]:''),pick:d.pick,note:d.pick===1?d.note:''})
 rows();detail();$('announce').textContent='Decision recorded in this sketch.';$('view').focus()
 }
}
function secondary(){
 const entry=(name,sub,action='')=>'<div class="entry"><div><strong>'+esc(name)+'</strong><p>'+esc(sub)+'</p></div>'+action+'</div>'
 const link=i=>'<button class="outline" data-med="'+i+'">Review '+ico('ArrowRight')+'</button>'
 let body
 if(active==='Genes')body='<h2>What this patient’s lab covers</h2><p>A test result alone does not establish whether a medicine is appropriate.</p>'+entry('Celecoxib','Missing test · Guidance on hold',link(2))+entry('Clopidogrel','Test result available · Guidance depends on use',link(0))+entry('Simvastatin','Test result available',link(1))+entry('Omeprazole','Test result available · Guidance unverified',link(3))+'<details><summary>'+ico('Dna')+'Genetic details'+ico('ChevronDown')+'</summary><p>CYP2C19 *2/*2 · Poor Metabolizer</p><p>SLCO1B1 *1/*5 · Decreased Function</p><p>CYP2C9 · Not tested</p><button class="text" data-gloss>Explain genetic terms</button></details>'
 if(active==='Lab')body='<h2>Lab results</h2><p>Synthetic report · December 18, 2026</p>'+entry('Missing test for celecoxib','No result is available. A new test would require a separate lab order.',link(2))+entry('Two results available','These cover the tests needed to review clopidogrel, simvastatin and omeprazole.','<button class="outline" id="coverage">View coverage</button>')
 if(active==='History')body='<h2>Patient history</h2><p>Demo activity in this session</p>'+(role!=='Reader'?decisions.map(d=>entry(d.subject,labels[d.pick]+(d.note?' · '+d.note:'')+(d.pick===2?' · No reminder scheduled':''))).join(''):'')+entry('Genetic report received','December 18, 2026 · Two test results')+entry('Medication list updated','December 17, 2026 · 20 medications')
 $('content').innerHTML='<section class="panel other">'+body+'</section>'
 if($('coverage'))$('coverage').onclick=()=>go('Genes')
 document.querySelectorAll('[data-med]').forEach(b=>b.onclick=()=>{query='';filter='all';active='Medications';draw();openMed(+b.dataset.med);$('med'+chosen).scrollIntoView({block:'nearest'})})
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
 modal('Check a new medicine','<p class="small">Elena Rivera · Synthetic example · Nothing is saved.</p>'+search('try','Search a medicine','Search a medicine, e.g. codeine')+'<div id="matches"></div>')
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
 modal('Sketch settings','<p class="small">Synthetic data only. Reload to reset this session.</p><label class="entry">Preview as<select id="role">'+['Clinician','Reviewer','Reader','Admin','Identity on hold'].map(s=>'<option>'+s+'</option>').join('')+'</select></label><label class="entry">Genetic details<select id="pref"><option>Collapsed</option><option>Expanded</option></select></label><div class="actions"><button id="reset">'+ico('RotateCcw')+'Reset sketch</button><button id="done" class="primary">Apply</button></div>')
 $('role').value=role;$('pref').selectedIndex=+expanded
 $('reset').onclick=()=>location.reload()
 $('done').onclick=()=>{role=$('role').value;expanded=!!$('pref').selectedIndex;dialog.close();draw()}
}
function theme(dark){
 document.documentElement.dataset.theme=dark?'dark':'light'
 $('theme').innerHTML=ico(dark?'Sun':'Moon');$('theme').setAttribute('aria-label',dark?'Use light theme':'Use dark theme')
}
$('theme').onclick=()=>theme(document.documentElement.dataset.theme!=='dark')
theme(false);draw()
