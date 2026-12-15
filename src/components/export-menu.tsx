import {useId,useRef,useState} from 'react';
import './export-menu.css';

type ExportAction={label:string;format:string;description:string;disabled?:boolean;run:()=>void};

/** A native popover keeps export choices above the scrolling workspace toolbar. */
export function ExportMenu({actions}:{actions:ExportAction[]}){
  const id=useId(),trigger=useRef<HTMLButtonElement>(null),panel=useRef<HTMLDivElement>(null);
  const [open,setOpen]=useState(false);
  function position(){
    const button=trigger.current,popover=panel.current;if(!button||!popover)return;
    const rect=button.getBoundingClientRect(),width=Math.min(360,window.innerWidth-24);
    popover.style.left=`${Math.max(12,Math.min(rect.left,window.innerWidth-width-12))}px`;
    const below=window.innerHeight-rect.bottom-20;
    const above=rect.top-20;
    const useBelow=below>=Math.min(380,above);
    popover.style.top=useBelow?`${rect.bottom+8}px`:'auto';
    popover.style.bottom=useBelow?'auto':`${window.innerHeight-rect.top+8}px`;
    popover.style.maxHeight=`${Math.max(80,useBelow?below:above)}px`;
  }
  return <>
    <button ref={trigger} type="button" popoverTarget={id} aria-expanded={open} aria-controls={id} onClick={position}>Export…</button>
    <div ref={panel} id={id} popover="auto" role="group" aria-label="Export options" className="export-menu" onToggle={e=>{
      const shown=e.newState==='open';setOpen(shown);
      if(shown)panel.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    }}>
      {actions.map(action=><div className="export-menu-option" key={action.label}>
        <button type="button" disabled={action.disabled} aria-describedby={`${id}-${action.format}`} onClick={()=>{
          panel.current?.hidePopover();trigger.current?.focus();action.run();
        }}>{action.label}<small aria-hidden="true">{action.format}</small></button>
        <p id={`${id}-${action.format}`}>{action.description}</p>
      </div>)}
    </div>
  </>;
}
