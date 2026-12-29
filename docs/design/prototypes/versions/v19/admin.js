// Offline role preview. Administration state is synthetic and lives for this page only.
let adminPage='dashboard'
const adminLinks=[
 ['dashboard','Dashboard','LayoutDashboard'],['users','Users & roles','UsersRound'],
 ['outcomes','Patient outcomes','HeartPulse'],['pgx','PGx decisions','Dna'],
 ['economics','Health economics','Wallet'],['quality','Data quality','ClipboardCheck'],['cohorts','Research cohorts','Database'],
 ['governance','Consent & use','ShieldCheck'],['audit','Audit history','FileClock'],['health','System health','Activity']
]
const workRoles=['Clinician','Reviewer','Reader','Admin']
const members=workRoles.map((r,i)=>({id:i+1,name:['Demo clinician A','Demo reviewer','Demo reader','Demo administrator'][i],email:r.toLowerCase()+'@example.test',role:r,enabled:true}))
const changes=[]
const logAdmin=(event,detail)=>changes.unshift({event,detail,at:new Date().toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',second:'2-digit'})})
let userQuery='',userStatus='all',period='all',drug='all',gene='all',outcome='all',cohortUse='all'
function resetAdminFilters(){period=drug=gene=outcome=cohortUse=userStatus='all';userQuery=''}
function adSelect(id,label,choices,current){
 return '<label class="adSelect">'+label+'<select id="'+id+'">'+choices.map(c=>{
  const [v,name]=Array.isArray(c)?c:[c,c]
  return '<option value="'+esc(v)+'" '+(v===current?'selected':'')+'>'+esc(name)+'</option>'
 }).join('')+'</select></label>'
}
const adPanel=(title,body)=>'<section class="panel adPanel"><h2>'+title+'</h2>'+body+'</section>'
const adPair=(a,b)=>'<div class="adPair">'+a+b+'</div>'
const adHint=t=>'<div class="adHint">'+t+'</div>'
const adLine=(a,b)=>'<div class="adLine"><span>'+a+'</span><strong>'+b+'</strong></div>'
const statStrip=stats=>'<dl class="adStats panel">'+stats.map(([name,val,detail])=>'<div><dt>'+name+'</dt><dd>'+val+'</dd><dd class="adHint">'+detail+'</dd></div>').join('')+'</dl>'
const adJump=(tab,text)=>'<button class="adJump" data-jump="'+tab+'">'+text+ico('ArrowRight')+'</button>'
function navigateAdmin(key){
 if(role!=='Admin'||!adminLinks.some(([k])=>k===key))return
 adminPage=key;showAdmin()
 window.scrollTo(0,0);$('adHeading').focus({preventScroll:true})
}
function showAdmin(){
 window.clearOutcomes()
 if(role!=='Admin')return
 const title=adminLinks.find(([id])=>id===adminPage)[1]
 const tabs=adminLinks.map(([k,t,icon],i)=>(i===2?'<h3>Analytics</h3>':i===7?'<h3>Oversight</h3>':'')+
 '<button id="ad-'+k+'" data-jump="'+k+'" '+(adminPage===k?'aria-current="page"':'')+'>'+ico(icon)+t+'</button>').join('')
 $('admin').innerHTML='<nav class="adminNav" aria-label="Administration"><h2>Administration</h2>'+tabs+'</nav>'+
 '<div class="adMain"><div class="adMobile">'+adSelect('adminSection','Administration',adminLinks,adminPage)+'</div>'+
 '<div class="adTitle"><h1 id="adHeading" tabindex="-1">'+title+'</h1>'+
 (adminPage==='users'?'<button id="addUser" class="primary">'+ico('UserPlus')+'Add user</button>':'<span class="adHint">Demo date '+fmt(today)+'</span>')+'</div>'+
 '<div id="report"></div><footer class="adFoot figureStrip"><span>Synthetic only</span><span>Local cohort rules</span><span>Exports disabled</span></footer></div>'
 $('adminSection').onchange=e=>navigateAdmin(e.target.value)
 $('admin').onclick=e=>{const btn=e.target.closest('[data-jump]');if(btn)navigateAdmin(btn.dataset.jump)}
 if(adminPage==='users')return showUsers()
 if(adminPage==='dashboard')return showDashboard()
 if(adminPage==='audit'){
  $('report').innerHTML=adPanel('Administrator actions',adHint('Current session in local time. Most recent first.')+(changes.length?changes.map(c=>adLine('<strong>'+esc(c.event)+'</strong><br>'+esc(c.detail),esc(c.at))).join(''):adHint('No changes yet. Add or edit a demo user to see an entry here.'))+adJump('users','Manage users'));return
 }
 if(adminPage==='health'){
  $('report').innerHTML=adPanel('Local checks','<div id="localChecks"></div><button id="recheck" class="outline">'+ico('RotateCcw')+'Run checks</button>')+
    adPanel('Connections',adLine('EHR, laboratory and claims feeds','Not connected')+adLine('Identity provider','Simulated roles')+adLine('External data sharing','Disabled')+adHint('Only the offline sketch is checked. No production services are contacted.'))
  $('recheck').onclick=()=>{
   const valid=allEvents().every(e=>e.drug&&e.day&&e.response)
   $('localChecks').innerHTML=adLine('Synthetic assessment fields',valid?'Present':'Check missing fields')+
    adLine('Demo administrator access',members.some(m=>m.enabled&&m.role==='Admin')?'Active':'Missing')+
    adLine('Browser connectivity',navigator.onLine?'Online':'Offline')+adHint('Checked at '+new Date().toLocaleTimeString())
  };$('recheck').click();return
 }
 if(adminPage==='cohorts')return window.renderLibrary($('report'),showReport)
 if(adminPage==='outcomes')return window.renderOutcomes($('report'),showReport)
 showReport()
}
function showUsers(){
 $('report').innerHTML='<section class="panel adPanel"><div class="userFilters">'+search('findUser','Find a demo user','Search name or email')+
 adSelect('userStatus','Status',[['all','All users'],['yes','Active'],['no','Inactive']],userStatus)+'</div><div id="userRows"></div></section>'+
 adPanel('Role permissions','<div class="rolesMatrix">'+[
   ['Clinician','Review charts, record decisions, schedule visits and document outcomes.'],
   ['Reviewer','Read charts and follow-ups, and use simulated chat. No clinical edits or Lab results tab.'],
   ['Reader','Read the overview, medications, test coverage and limited history. No clinical edits or chat.'],
   ['Admin','Manage users and view aggregate analytics. No patient workspace.']
 ].map(([r,d])=>'<div><h3>'+r+'</h3>'+adHint(d)+'</div>').join('')+'</div>')+
 adHint('Accounts are examples. Switch the preview role in the top bar to explore permissions.')
 $('findUser').value=userQuery
 $('findUser').oninput=e=>{userQuery=e.target.value;drawUsers()}
 $('userStatus').onchange=e=>{userStatus=e.target.value;drawUsers()}
 $('addUser').onclick=()=>userEditor()
 drawUsers()
}
function drawUsers(){
 const list=members.filter(m=>[m.name,m.email,m.role].join(' ').toLowerCase().includes(userQuery.toLowerCase().trim())&&(userStatus==='all'||m.enabled===(userStatus==='yes')))
 $('userRows').innerHTML=list.map(m=>'<div class="userRow" data-user="'+m.id+'"><div><strong>'+esc(m.name)+'</strong>'+adHint(esc(m.email))+'</div><span>'+m.role+'</span><span class="'+(m.enabled?'good':'neutral')+'">'+(m.enabled?'Active':'Inactive')+'</span>'+
 (m.id===4?'<span class="adHint">Current admin</span>':'<div class="userControls"><button data-edit="'+m.id+'" aria-label="Edit '+esc(m.name)+'">Edit</button><button data-state="'+m.id+'" aria-label="'+(m.enabled?'Deactivate':'Reactivate')+' '+esc(m.name)+'">'+(m.enabled?'Deactivate':'Reactivate')+'</button></div>')+'</div>').join('')||adHint('No matching users.')
 $('userRows').querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>userEditor(members.find(m=>m.id===Number(b.dataset.edit))))
 $('userRows').querySelectorAll('[data-state]').forEach(b=>b.onclick=()=>{
  const m=members.find(x=>x.id===Number(b.dataset.state))
  if(role!=='Admin'||!m||m.id===4)return
  const label=m.enabled?'Deactivate':'Reactivate'
  modal(label+' user','<p>'+label+' '+esc(m.name)+' in this demo? Their assigned role will be retained.</p><div class="actions"><button id="cancelState">Cancel</button><button class="primary" id="confirmState">'+label+'</button></div>')
  $('cancelState').onclick=()=>dialog.close()
  $('confirmState').onclick=()=>{
   if(role!=='Admin')return
   m.enabled=!m.enabled
   logAdmin(label+'d user',m.name+' ('+m.role+')')
   dialog.close();userStatus='all';showUsers()
   $('admin').querySelector('[data-state="'+m.id+'"]').focus()
  }
 })
}
function userEditor(m){
 if(role!=='Admin'||m?.id===4)return
 modal(m?'Edit user':'Add user','<form id="userForm" autocomplete="off">'+adHint('Use a fictional name and email. No invitation is sent.')+
 '<label>Display name<input id="userName" required maxlength="60" value="'+esc(m?.name||'')+'"></label>'+
 '<label>Email<input id="userEmail" type="email" maxlength="120" placeholder="name@example.test" required value="'+esc(m?.email||'')+'"></label>'+
 adSelect('userRole','Role',workRoles,m?.role||'Reader')+'<p id="duplicate" role="alert"></p><div class="actions"><button type="button" id="cancelUser">Cancel</button><button id="saveUser" class="primary">'+(m?'Save changes':'Add user')+'</button></div></form>')
 $('cancelUser').onclick=()=>dialog.close()
 $('userName').focus()
 $('userForm').onsubmit=e=>{
  e.preventDefault()
  if(role!=='Admin')return
  const name=$('userName').value.trim(),email=$('userEmail').value.trim().toLowerCase(),next=$('userRole').value
  if(!name||!workRoles.includes(next)){$('duplicate').textContent='Enter a display name and choose a role.';return}
  if(members.some(other=>other!==m&&other.email===email)){$('duplicate').textContent='That email already belongs to a demo user.';return}
  const row=m||{id:members.length+1,enabled:true}
  logAdmin(m?'Updated user':'Added user',name+' ('+(m&&next!==m.role?m.role+' to ':'')+next+')')
  Object.assign(row,{name,email,role:next})
  if(!m)members.push(row)
  dialog.close();userQuery='';userStatus='all';showUsers()
  $('admin').querySelector('[data-edit="'+row.id+'"]').focus()
 }
}
