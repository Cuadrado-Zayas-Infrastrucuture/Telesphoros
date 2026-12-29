import {useEffect,useLayoutEffect,useRef,useState} from "react";
import {ChevronDown,Check} from "lucide-react";

export type PickerProps = {
  models: {name:string; provider:string}[];
  selected:string;
  choose:(name:string)=>void;
}

export function ModelPicker({models,selected,choose}:PickerProps) {
  const trigger=useRef<HTMLButtonElement>(null)
  const group=useRef<HTMLDivElement>(null)
  const [index,focusAt]=useState<number|null>(null)
  const open=index!==null
  const current=models.findIndex(m=>m.name===selected)
  const close=()=>{focusAt(null);trigger.current?.focus({preventScroll:true})}
  useLayoutEffect(()=>{
    if(index!==null)group.current?.querySelectorAll<HTMLButtonElement>('[role=option]')[index]?.focus({preventScroll:true})
  },[index])
  useEffect(()=>{
    if(!open)return
    const outside=(event:PointerEvent)=>{
      if(!group.current?.contains(event.target as Node))focusAt(null)
    }
    document.addEventListener("pointerdown",outside)
    return ()=>document.removeEventListener("pointerdown",outside)
  },[open])
  return (
    <div className="modelPicker" ref={group} onClick={e=>e.stopPropagation()}
      onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))focusAt(null)}}
      onKeyDown={e=>{
        if(e.key==='Escape'&&open){e.preventDefault();e.stopPropagation();close();return}
        if(e.key==='Tab'){focusAt(null);return}
        const next:Record<string,number>={ArrowDown:index===null?current:index+1,ArrowUp:index===null?current:index-1,Home:0,End:models.length-1}
        if(Object.hasOwn(next,e.key)){e.preventDefault();focusAt((next[e.key]+models.length)%models.length)}
        else if(open&&e.key.length===1&&/^[a-z]$/i.test(e.key)){
          const hit=models.findIndex(m=>m.name.toLowerCase().startsWith(e.key.toLowerCase()))
          if(hit>=0){e.preventDefault();focusAt(hit)}
        }
      }}>
      <button type="button" ref={trigger} id="chooseModel" aria-haspopup="listbox" aria-expanded={open}
        aria-controls={open?'modelChoices':undefined} title="Change model for the next message"
        onClick={()=>focusAt(open?null:current)}>
        <span>Model</span>{" "}<strong>{selected}</strong><ChevronDown size={16} aria-hidden/>
      </button>
      {open&&<div className="modelMenu">
        <div className="modelIntro" id="modelPrompt">Choose a model</div>
        <div role="listbox" aria-labelledby="modelPrompt" aria-describedby="modelHint" id="modelChoices">
          {models.map(({name,provider},i)=>
            <button type="button" role="option" key={name} aria-selected={name===selected}
              tabIndex={-1} onClick={()=>{choose(name);close()}}>
              <span><strong>{name}</strong><small>{provider}</small></span>
              {name===selected&&<Check size={18} aria-hidden/>}
            </button>)}
        </div>
        <div id="modelHint">Applies to the next message. All replies are simulated.</div>
      </div>}
    </div>
  )
}
