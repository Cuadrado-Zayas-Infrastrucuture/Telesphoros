// Both demo profiles use the same approved synthetic medication fixtures.
// Keep edits, follow-ups and drafts in separate in-memory workspaces.
const patients=[
  {id:"DEMO-0042",name:"Elena Rivera",initials:"ER",meta:["64 years","Female","Born May 8, 1962"]},
  {id:"DEMO-0081",name:"Mateo Cruz",initials:"MC",meta:["57 years","Male","Born Apr 4, 1969"]}
];
let patient=patients[0],demoPatientName=patient.name;
const charts=new Map();
const originalTasks=structuredClone(tasks);
function patientBanner(){
  return '<div class="avatar" aria-hidden="true">'+patient.initials+'</div><div><h1><button id="switchPatient" title="Switch patient" aria-haspopup="dialog" aria-label="'+patient.name+', switch patient">'+patient.name+ico("ChevronDown")+'</button></h1><div class="meta">'+[...patient.meta,patient.id].map(s=>'<span>'+s+'</span>').join('')+'</div></div><div class="spacer"></div><button class="outline" id="check">'+ico("Search")+'Check a new medicine</button>';
}
function choosePatient(){
  modal("Switch patient",'<p class="small">Synthetic patient workspaces</p>'+patients.map((p,i)=>'<button class="selectPatient" data-patient="'+i+'"><span>'+p.name+'<small>'+p.id+'</small></span>'+ico(patient===p?"Check":"ChevronRight")+'</button>').join(""));
  dialog.querySelectorAll(".selectPatient").forEach((b,i)=>b.onclick=()=>{
    dialog.close();
    if(patient===patients[i])return;
    charts.set(patient.id,{decisions,drafts,activity,tasks,reviewedNotes,indication});
    clearAidState();
    patient=patients[i];demoPatientName=patient.name;
    const fresh=structuredClone(originalTasks);
    fresh[0].due=datePlus(4);
    ({decisions,drafts,activity,tasks,reviewedNotes,indication}=charts.get(patient.id) ||
      {decisions:[],drafts:{},activity:[],tasks:fresh,reviewedNotes:[],indication:0});
    active="Overview";opened=false;chosen=0;query="";filter="all";followFilter="open";
    checkDrug=null;checkUse=0;
    draw();$("switchPatient").focus();
  });
}
