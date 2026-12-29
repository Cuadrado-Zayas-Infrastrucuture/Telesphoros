// Both demo profiles use the same approved synthetic medication fixtures.
// Keep edits, follow-ups and drafts in separate in-memory workspaces.
const patients=[
  {id:"DEMO-0042",name:"Elena Rivera",initials:"ER",age:64,sex:"Female",birth:"May 8, 1962"},
  {id:"DEMO-0081",name:"Mateo Cruz",initials:"MC",age:57,sex:"Male",birth:"Apr 4, 1969"}
];
let patient=patients[0],demoPatientName=patient.name;
const charts=new Map();
const originalTasks=structuredClone(tasks);
function patientBanner(){
  const {name,initials,age,sex,birth,id}=patient;
  const field=(label,value)=>'<div><dt>'+label+'</dt><dd>'+esc(value)+'</dd></div>';
  return '<div class="identity"><div class="avatar" aria-hidden="true">'+initials+'</div>'+
    '<h1><button id="switchPatient" title="Switch patient" aria-haspopup="dialog" aria-label="'+name+', switch patient">'+name+ico("ChevronDown")+'</button></h1></div>'+
    '<dl class="demographics">'+field('Age',age+' years')+field('Sex',sex)+field('Date of birth',birth)+field('Patient ID',id)+'</dl>'+
    '<button class="outline" id="check">'+ico("Search")+'Check medicine</button>';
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
