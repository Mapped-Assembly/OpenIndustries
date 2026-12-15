import {useId} from 'react';
import {Download} from 'lucide-react';
import {ToolbarPopover} from './toolbar-popover';
import './export-menu.css';

type ExportAction={label:string;format:string;description:string;disabled?:boolean;run:()=>void};

/** Offer only exports supported by the active scene and selection. */
export function ExportMenu({actions}:{actions:ExportAction[]}){
  const id=useId();
  return <ToolbarPopover label="Export…" icon={Download} group="Export options" className="export-menu">
    {actions.map(action=><div className="export-menu-option" key={action.label}>
      <button type="button" disabled={action.disabled} aria-describedby={id+action.format} onClick={action.run}>
        {action.label}<small aria-hidden="true">{action.format}</small>
      </button>
      <p id={id+action.format}>{action.description}</p>
    </div>)}
  </ToolbarPopover>;
}
