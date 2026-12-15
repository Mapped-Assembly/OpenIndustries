import {useState} from 'react';
import {equipmentDocument, storedDocument} from '../lib/rust-workspace-import';

/** Import into a new service scene without binding it to the original store. */
export function RustWorkspaceImport({offline,disabled,create,progress}:{
  offline:boolean; disabled:boolean; create:(load:()=>Promise<unknown>)=>void; progress:(message:string)=>void;
}) {
  const [axis,setAxis]=useState<'Y'|'Z'>('Z');
  const [scale,setScale]=useState('1');
  const [link,setLink]=useState('');
  return <details className="rust-transfer">
    <summary>Import equipment or copy a workspace</summary>
    <p>Choose an unused scene ID in the scene controls. {offline?'This saves a copy in this browser.':'This sends a copy and its geometry to the selected service. Use Save scene for durable storage.'} The original stays unchanged.</p>
    <fieldset disabled={disabled}>
      <label>STEP up axis<select value={axis} onChange={e=>setAxis(e.target.value==='Y'?'Y':'Z')}><option>Z</option><option>Y</option></select></label>
      <label>STEP scale<input type="number" min="0" step="any" value={scale} onChange={e=>setScale(e.target.value)}/></label>
      <label>Import Forma or STEP files<input type="file" multiple accept=".json,.step,.stp" onChange={e=>{
        const files=Array.from(e.target.files??[]);e.target.value='';
        if(files.length)create(()=>equipmentDocument(files,axis,Number(scale),progress));
      }}/></label>
      <button onClick={()=>create(()=>storedDocument())}>Copy active browser draft</button>
      <label>Cloud scene link<input type="password" autoComplete="off" value={link} onChange={e=>setLink(e.target.value)}/></label>
      <button disabled={!link.trim()} onClick={()=>{create(()=>storedDocument(link.trim()));setLink('');}}>Copy cloud scene</button>
    </fieldset>
  </details>;
}
