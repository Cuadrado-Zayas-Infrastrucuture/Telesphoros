// Independent fictional prospective study. Each object represents one distinct participant.
// Every planned assessment has a unique slot, including missed visits and missing items.
export const weeks=[2,4,6,8,10,12]
export const endpoints={
 response:["Improved response","Improved","Treatment response improved from the initial assessment."],
 symptoms:["Symptoms reported","Reported symptoms","Patient reported symptoms at this follow-up."],
 adherence:["Taking medication","Taking medication","Patient reported taking the medication at this follow-up."]
}
export const groupLabels={
 plan:["Implemented","Not implemented"],
 drug:["Clopidogrel","Simvastatin"],
 burden:["Score 0–4","Score 5–10"]
}
export function buildSample(){
 let seed=1819
 const draw=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
 return Array.from({length:480},(_,i)=>{
  const drug=i%2,baseline=Math.floor(draw()*11),burden=Number(baseline>=5)
  const plan=i%20===0?null:Number(draw()>.61)
  const availability=draw(),trajectory=draw(),taking=draw(),symptoms=draw()
  const visits=weeks.map((w,j)=>{
   if(availability<(.03+.023*j+.035*Number(plan===1))||draw()<.05)return null
   const observed=v=>draw()<.045?null:v
   return {
    response:observed(trajectory+draw()*.22 < .34+.073*j+(plan===0?.116:0)-.058*burden+.02*drug),
    symptoms:observed(symptoms+draw()*.12 < .37-.031*j+.09*burden-.02*drug),
    adherence:observed(taking+draw()*.1 < .97-.02*j-.09*Number(plan===1))
   }
  })
  return {drug,baseline,burden,plan,visits}
 })
}
export const sample=buildSample()
export function analyze(data,by,drug,metric,complete){
 const scoped=data.filter(p=>drug==='all'||p.drug===Number(drug))
 const groups=[0,1].map(k=>{
  const enrolled=scoped.filter(p=>p[by]===k)
  const eligible=complete?enrolled.filter(p=>weeks.every((_,i)=>typeof p.visits[i]?.[metric]==='boolean')):enrolled
  const visits=summarize(eligible,metric)
  return {name:groupLabels[by][k],n:eligible.length,enrolled:enrolled.length,visits}
 })
 const enrolled=groups[0].enrolled+groups[1].enrolled
 return {groups,total:groups[0].n+groups[1].n,unknown:scoped.length-enrolled,enrolled,scope:scoped.length}
}

export function summarize(eligible,metric){
  return weeks.map((week,i)=>{
   const known=eligible.filter(p=>typeof p.visits[i]?.[metric]==='boolean')
   const count=known.length,yes=known.filter(p=>p.visits[i][metric]).length
   const reached=eligible.filter(p=>p.visits[i]!=null).length
   return {week,count,yes,rate:count?100*yes/count:null,missing:reached-count,missed:eligible.length-reached}
  })
}
