// Use the existing clinical group and indication logic. A saved decision never clears a warning.
function medicationList(){
 const options=[['all','All medications'],['review','Needs review'],['hold','On hold'],['none','No guidance']]
 if(role!=='Reader')options.push(['recorded','Recorded'])
 if(!options.some(([k])=>k===filter))filter='all'
 $('content').innerHTML='<section class="panel all" aria-label="Current medications"><div class="tools"><div class="title"><h2>Medications</h2><span id="count" class="count" role="status"></span></div><div class="row">'+search('find','Search medications','Search medications')+
 '<div class="select"><select id="filter" aria-label="Filter medications">'+options.map(([k,title])=>'<option value="'+k+'">'+title+'</option>').join('')+'</select>'+ico('ChevronDown')+'</div></div></div><div class="list" id="list" aria-label="Medication list" role="region"></div></section>'
 $('find').value=query;$('filter').value=filter
 $('find').oninput=e=>{query=e.target.value;rows()}
 $('filter').onchange=e=>{filter=e.target.value;rows()}
 rows()
}
function rows(){
 const g=groups(), read=role==='Reader'
 const sets=[['review',read?'With guidance':'Needs review',read?g.review:g.pending],['hold','On hold',g.held],['recorded','Recorded',read?[]:g.completed],['none','No guidance',g.other]]
 let html='',n=0
 for(const [key,label,ids] of sets){
  if(filter!=='all'&&filter!==key)continue
  const visible=ids.filter(i=>meds[i].toLowerCase().includes(query.trim().toLowerCase()))
  if(!visible.length)continue
  n+=visible.length
  html+='<h3 class="group">'+label+' <span>('+visible.length+')</span></h3>'
  if(key==='none')html+='<p class="noGuide">No guideline loaded. This does not mean it is safe.</p>'
  for(const i of visible){
   const r=item(i,indication)
   const action=key==='recorded'?'Recorded':key==='hold'?'View hold':key==='review'&&role==='Clinician'?(drafts[keyFor(i)]?.pick!=null?'Resume':'Review'):'Details'
   const finding=key==='none'?'No guidance':r.title
   html+='<button class="med" id="med'+i+'" data-id="'+i+'"><strong>'+meds[i]+'</strong><span class="finding '+r.kind+'">'+(key==='none'?'':ico(r.icon))+finding+'</span><span class="medAction">'+action+ico('ChevronRight')+'</span></button>'
  }
 }
 $('count').textContent=n===meds.length?n+' total':n+' of '+meds.length
 $('filter').parentElement.classList.toggle('filtered',filter!=='all')
 $('list').innerHTML=html?'<div class="medHead" aria-hidden="true"><span>Medication</span><span>Finding</span><span>Action</span></div>'+html:'<div class="empty"><p>No matching medications.</p><button id="clear">Clear search and filters</button></div>'
 if(!html)$('clear').onclick=()=>{query='';filter='all';draw();$('find').focus()}
 document.querySelectorAll('.med').forEach(b=>b.onclick=()=>openMed(Number(b.dataset.id)))
}
