import {useRef,useState} from 'react';
import {SceneControls} from './scene-controls';
import {AuthControls} from './auth-controls';
import {useUserId} from '../lib/use-user';
import type {SavedScene} from '../lib/scene-repository';
import {canonicalJSON,makeManifest,type Workspace} from '../lib/workspace';
import {downloadProject,oiProjectJSON,projectFilename} from '../lib/project-files';

type Props={workspace:Workspace;identity:string;returnTo:string;disabled:boolean;commit:(next:Workspace)=>Promise<void>};

/** Isolate the selected checkpoint and pending writes by account and Rust session. */
export function RustCloudScenes(props:Props){
  const owner=useUserId();
  const storageKey=JSON.stringify(['oi-cloud-binding',owner,props.identity]);
  return <>
    <AuthControls returnTo={props.returnTo} beforeSignIn={async()=>{}}/>
    <Checkpoints key={storageKey} {...props} owner={owner} storageKey={storageKey}/>
  </>;
}

/** Cloud revisions are explicit checkpoints. Only a successful Rust command changes the editor. */
function Checkpoints({workspace,owner,storageKey,disabled,commit}:Props&{owner:string|null;storageKey:string}){
  const [current,setCurrent]=useState<SavedScene|null>(()=>{
    try{
      const saved=JSON.parse(sessionStorage.getItem(storageKey)??'null');
      return saved?.owner_id===owner?saved:null;
    }catch{return null;}
  });
  const [room,setRoom]=useState(()=>current?.id??crypto.randomUUID());
  const [busy,setBusy]=useState(false);
  const generation=useRef(0);
  return <SceneControls owner={owner} workspace={workspace} roomId={room}
    current={current} busy={busy||disabled} setBusy={setBusy}
    roomOperation={generation.current} getScope={()=>storageKey+'/'+room}
    flushDraft={async()=>{if(disabled)throw new Error('Finish the current edit before switching scenes.');}}
    onExport={()=>downloadProject(oiProjectJSON(workspace),projectFilename(current?.name??'scene','oi'))}
    replace={async destination=>{
      if(canonicalJSON(makeManifest(destination.workspace,true))!==canonicalJSON(makeManifest(workspace,true)))
        await commit(destination.workspace);
      generation.current++;
      setRoom(destination.roomId);
      setCurrent(destination.scene);
      try{sessionStorage.setItem(storageKey,JSON.stringify(destination.scene));}catch{/* The checkpoint remains available by ID. */}
    }}/>;
}
