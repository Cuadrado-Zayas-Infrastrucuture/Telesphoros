// The demo profiles use the same approved synthetic medication fixtures.
// Keep edits, follow-ups and drafts in separate in-memory workspaces.
const patients=[
  {id:"DEMO-0042",name:"Elena Rivera",age:64,sex:"Female",birth:"May 8, 1962"},
  {id:"DEMO-0081",name:"Mateo Cruz",age:57,sex:"Male",birth:"Apr 4, 1969",time:"9:30 AM"},
  {id:"DEMO-0104",name:"Isabel Soto",age:51,sex:"Female",birth:"Feb 3, 1975",review:0},
  {id:"DEMO-0113",name:"Lucas Vega",age:46,sex:"Male",birth:"Jun 15, 1980",time:"1:00 PM",consult:true},
  {id:"DEMO-0129",name:"Ana Morales",age:60,sex:"Female",birth:"Oct 28, 1966",receipt:"8:45 AM"},
  {id:"DEMO-0158",name:"Daniel Torres",age:53,sex:"Male",birth:"Nov 7, 1973",receipt:"8:15 AM"}
];
let patient=patients[0],demoPatientName=patient.name;
const charts=new Map();
const originalTasks=structuredClone(tasks);
function patientBanner(){
  const {name,age,sex,birth,id}=patient;
  const field=(label,value)=>'<div><dt>'+label+'</dt><dd>'+esc(value)+'</dd></div>';
  return '<div class="identity">'+
    '<h1><button id="switchPatient" title="Switch patient" aria-haspopup="dialog" aria-label="'+name+', switch patient">'+name+ico("ChevronDown")+'</button></h1>'+
    '<dl class="recordId">'+field('Patient ID',id)+'</dl></div>'+
    '<dl class="demographics">'+field('Date of birth',birth)+field('Age',age+' years')+field('Sex',sex)+'</dl>'+
    '<button class="outline" id="check">'+ico("Search")+'Check medicine</button>';
}
function choosePatient(){
  modal("Switch patient",'<p class="small">Synthetic patient workspaces</p>'+patients.map((p,i)=>'<button class="selectPatient" data-patient="'+i+'"><span>'+p.name+'<small>'+p.id+'</small></span>'+ico(patient===p?"Check":"ChevronRight")+'</button>').join(""));
  dialog.querySelectorAll(".selectPatient").forEach((b,i)=>b.onclick=()=>{
    dialog.close();
    if(patient===patients[i])return;
    if(role==='Clinician'){
      rememberPlace()
      if(round)paused=round
      leaveRound()
    }
    switchChart(patients[i])
    draw();$("switchPatient").focus();
  });
}
function blankChart(person){
 const fresh=person===patients[1]?structuredClone(originalTasks):[]
 if(fresh.length)fresh[0].due=datePlus(4)
 if(person.consult)fresh.push({i:1,due:today,goal:'Medication consultation and symptom review.',owner:'You'})
 return {decisions:[],drafts:{},activity:[],tasks:fresh,reviewedNotes:[],indication:0}
}
function currentChart(){
 return {decisions,drafts,activity,tasks,reviewedNotes,indication}
}
function switchChart(person){
 if(patient!==person){
  charts.set(patient.id,currentChart())
  clearAidState()
  patient=person;demoPatientName=patient.name
  ;({decisions,drafts,activity,tasks,reviewedNotes,indication}=charts.get(patient.id)||blankChart(patient))
 }
 active="Overview";opened=false;chosen=0;query="";filter="all";followFilter="open"
 checkDrug=null;checkUse=0
}
