import {useState,useRef} from 'react'
import {ideas,interpret} from './describe.mjs'
import {Strip} from './visuals'
export function Describe({cancel,review,initial}){
 const [text,setText]=useState(initial)
 const [error,setError]=useState('')
 const input=useRef(null)
 const change=value=>{setText(value);setError('')}
 return <div className="cBuilder">
  <form className="panel studyPanel describePanel" onSubmit={e=>{
   e.preventDefault()
   const result=interpret(text)
   if(result.error){setError(result.error);input.current.focus();return}
   review(result.rules,text)
  }}>
   <h2>Describe a cohort</h2>
   <Strip items={['Offline AI preview','Simulated rules','Synthetic data only']}/>
   <label htmlFor="describeQuery">Who should be included?</label>
   <textarea id="describeQuery" autoFocus autoComplete="off" spellCheck={false} maxLength={400} ref={input} value={text} aria-invalid={!!error} aria-describedby={error?'describeError':'describeHelp'} placeholder="Clopidogrel patients with at least 4 visits" onChange={e=>change(e.target.value)}/>
   <div className="adHint" id="describeHelp">Local preview / Request text stays out of the library</div>
   {error&&<div className="red" role="alert" id="describeError">{error}</div>}
   <div className="saveTools"><button type="button" onClick={cancel}>Cancel</button><button className="primary" id="draftRules">Draft rules</button></div>
   <details><summary>Supported criteria</summary>
    <ul><li>Clopidogrel or simvastatin</li><li>PGx plan implemented, not implemented or unknown</li><li>Baseline score from 0 to 10</li><li>Minimum visits attended</li><li>Response, symptoms or medication taking at one even week from 2 to 12</li></ul>
   </details>
  </form>
  <aside className="panel studyPanel promptIdeas">
   <h2>Try an example</h2>
   {ideas.map((idea,k)=><button key={k} onClick={()=>{change(idea);input.current.focus()}}>{idea}<span aria-hidden="true">↖</span></button>)}
  </aside>
 </div>
}
