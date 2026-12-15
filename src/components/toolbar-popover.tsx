import {useEffect,useLayoutEffect,useId,useRef,useState,type ReactNode} from 'react';
import {ChevronDown,type LucideIcon} from 'lucide-react';

/** Collapse groups by available width without mounting duplicate controls. */
export function useNarrowToolbar(query:string){
  const [matches,setMatches]=useState(()=>matchMedia(query).matches);
  useEffect(()=>{
    const media=matchMedia(query);
    const update=()=>setMatches(media.matches);
    update();
    media.addEventListener('change',update);
    return ()=>media.removeEventListener('change',update);
  },[query]);
  return matches;
}

/** Keep file actions and compact toolbar groups inside the visible viewport. */
export function ToolbarPopover({label,icon:Icon,group,children,className='',caption}:{
  label:string;icon:LucideIcon;group:string;children:ReactNode;className?:string;caption?:string;
}){
  const id=useId(),trigger=useRef<HTMLButtonElement>(null),panel=useRef<HTMLDivElement>(null);
  const [open,setOpen]=useState(false);
  useLayoutEffect(()=>{
    if(!open)return;
    function position(){
      const button=trigger.current,popover=panel.current;
      if(!button||!popover)return;
      const rect=button.getBoundingClientRect();
      popover.style.left=Math.max(8,Math.min(rect.left,window.innerWidth-popover.offsetWidth-8))+'px';
      popover.style.top=rect.bottom+6+'px';
      popover.style.maxHeight=Math.max(60,window.innerHeight-rect.bottom-14)+'px';
    }
    position();
    const popover=panel.current;
    popover?.querySelector<HTMLElement>('button:enabled, select:enabled, input:enabled')?.focus({preventScroll:true});
    window.addEventListener('resize',position);
    window.addEventListener('scroll',position,true);
    return ()=>{
      window.removeEventListener('resize',position);
      window.removeEventListener('scroll',position,true);
    };
  },[open]);
  return <>
    <button ref={trigger} type="button" popoverTarget={id} aria-expanded={open} aria-controls={id}
      aria-label={label} title={label} className={caption?'scene-trigger':''}>
      <Icon aria-hidden size={17}/><span className={caption?'scene-caption':'tool-text'}>{caption??label.replace(/…$/,'')}</span>
      <ChevronDown className="tool-chevron" aria-hidden size={13}/>
    </button>
    <div ref={panel} id={id} popover="auto" role="group" aria-label={group} className={'toolbar-popover '+className}
      onToggle={e=>setOpen(e.newState==='open')}
      onClick={e=>{
        if((e.target as Element).closest('button:enabled')){
          panel.current?.hidePopover();
          trigger.current?.focus();
        }
      }}
      onChange={e=>{if((e.target as HTMLInputElement).type==='file')panel.current?.hidePopover();}}>
      {children}
    </div>
  </>;
}
