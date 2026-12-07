import {useRef,useState} from 'react';
import {appendAssets,type Workspace} from '../lib/workspace';
import {ImportService} from '../lib/imports';
import {generateFormProject} from '../lib/form-generation';
import {buildSpace,SPACE_BRIEFS,type SpaceBriefKey} from '../lib/space-builder';
import {readSystemInspection} from '../lib/system-inspection';
import {FormGeneration} from './form-generation';

/** Collect portable edits. The parent submits each change at the displayed Rust revision. */
export function RustProjectTools({workspace,selected,disabled,commit,report,fail}:{
  workspace:Workspace;selected:number;disabled:boolean;commit:(next:Workspace)=>void;
  report:(message:string)=>void;fail:(message:string)=>void;
}){
  const [working,setWorking]=useState(false);
  const [brief,setBrief]=useState<SpaceBriefKey>('maker');
  const [requirements,setRequirements]=useState(SPACE_BRIEFS.maker.description);
  const [upAxis,setAxis]=useState<'Z'|'Y'>('Z');
  const [scale,setScale]=useState(1);
  const folder=useRef<HTMLInputElement>(null);
  const item=workspace.items[selected];
  async function run(load:()=>Promise<Workspace|undefined>){
    setWorking(true);
    try{const next=await load();if(next)commit(next);}
    catch(error){fail((error as Error).message);}
    finally{setWorking(false);}
  }
  async function append(files:File[]){
    if(files.length===1&&files[0].name.endsWith('.json')){
      const value=JSON.parse(await files[0].text());
      if(value?.format==='oi.system-inspection')return {...workspace,inspection:readSystemInspection(value)};
    }
    if(!Number.isFinite(scale)||scale<=0)throw new Error('Enter a positive STEP scale.');
    return appendAssets(workspace,await new ImportService().files(files,{upAxis,scale},report));
  }
  return <details><summary>Room and equipment</summary>
    <fieldset disabled={disabled||working}>
      <form key={workspace.room.join('/')} onSubmit={event=>{
        event.preventDefault();const fields=new FormData(event.currentTarget);
        commit({...workspace,room:[Number(fields.get('Width')),Number(fields.get('Depth')),Number(fields.get('Height'))]});
      }}>
        {['Width','Depth','Height'].map((name,i)=><label key={name}>{name} (m)<input name={name} aria-label={name} type="number" min="1" max="100" required step="any" defaultValue={workspace.room[i]}/></label>)}
        <button>Update room</button>
      </form>
      {item&&<form key={item.id+item.name+item.visible} onSubmit={event=>{
        event.preventDefault();const fields=new FormData(event.currentTarget);
        commit({...workspace,items:workspace.items.map((v,i)=>i===selected?{...v,name:String(fields.get('name')).trim(),visible:fields.has('visible')}:v)});
      }}>
        <label>Instance name<input required maxLength={200} name="name" defaultValue={item.name}/></label>
        <label>Visible<input type="checkbox" name="visible" defaultChecked={item.visible}/></label>
        <button>Update instance</button>
        <button type="button" onClick={()=>commit({...workspace,items:workspace.items.map(v=>v===item?{...v,position:[0,0,0],rotation:[0,0,0]}:v)})}>Reset position</button>
        <button type="button" onClick={()=>commit({...workspace,items:[...workspace.items,{...item,id:crypto.randomUUID(),name:item.name+' copy',position:[item.position[0]+item.asset.dimensions[0]+.25,item.position[1],item.position[2]]}]})}>Duplicate</button>
        <button type="button" onClick={()=>commit({...workspace,items:workspace.items.filter(v=>v!==item),animation:{...workspace.animation,tracks:workspace.animation.tracks.filter(t=>t.instanceId!==item.id)}})}>Delete instance</button>
      </form>}
      <label>STEP up axis<select value={upAxis} onChange={e=>setAxis(e.target.value==='Y'?'Y':'Z')}><option>Z</option><option>Y</option></select></label>
      <label>STEP scale<input type="number" step="any" value={scale} onChange={e=>setScale(Number(e.target.value))}/></label>
      <label>Add equipment or inspection data<input type="file" multiple accept=".json,.step,.stp" onChange={e=>{const files=Array.from(e.target.files??[]);e.target.value='';if(files.length)void run(()=>append(files));}}/></label>
      <input hidden multiple type="file" ref={node=>{folder.current=node;node?.setAttribute('webkitdirectory','');}} onChange={e=>{const files=Array.from(e.target.files??[]);e.target.value='';if(files.length)void run(()=>append(files));}}/>
      <button onClick={()=>folder.current?.click()}>Import project folder</button>
      <FormGeneration busy={disabled||working} generate={request=>run(async()=>{
        const project=await generateFormProject(request,report,()=>true);
        return project?append([new File([JSON.stringify(project)],'form-generated.json')]):undefined;
      })}/>
      <label>Space type<select value={brief} onChange={e=>{const key=e.target.value as SpaceBriefKey;setBrief(key);setRequirements(SPACE_BRIEFS[key].description);}}>
        {Object.values(SPACE_BRIEFS).map(b=><option key={b.key} value={b.key}>{b.label}</option>)}
      </select></label>
      <label>Space requirements<textarea value={requirements} onChange={e=>setRequirements(e.target.value)}/></label>
      <button onClick={()=>{if(!workspace.items.length||confirm('Replace this layout with the generated space?'))commit(buildSpace(brief,requirements).workspace);}}>Build space layout</button>
    </fieldset>
  </details>;
}
