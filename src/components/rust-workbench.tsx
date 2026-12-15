import {AgentSession} from "./agent-session";
import {rememberServiceConnection, storageURL, validServiceEndpoint, type InstalledWorkspace} from '../lib/service-connection';
import {ItemMembership} from "./item-membership";
import {SceneEditor,SceneStorage,usePlayback} from './scene-editor';
import {Check, Ellipsis, FilePlus2, FolderOpen, Layers, Maximize, Pencil, Plug, Redo2, RefreshCw, Save, SquareDashed, Undo2, Upload, X} from 'lucide-react';
import {ToolbarPopover,useNarrowToolbar} from './toolbar-popover';
import './workspace-toolbar.css';
import {ExportMenu} from './export-menu';
import { useEffect, useMemo, useRef, useState } from 'react';
import { RustClient, RustError, renderScene, loadSceneGeometry, moveInPlan, resizeHandle, resizeInPlan,
  type Command, type Pose, type RustScene, type RustCapabilities, type Target } from '../lib/rust-scene';

import type { Asset } from '../lib/scene';
import {bindingBodies} from '../sdk/rust-runtime';
import {worldMatrix} from '../lib/rust-scene';
import {observedJointScene,type RuntimeObservation} from '../lib/rust-runtime-view';
import { RustRuntimePanel, type DemoObservation } from './rust-runtime-panel';
import { RustItemHierarchy } from './rust-item-hierarchy';
import { RustAssetJobs } from './rust-asset-jobs';

import { RustWorkspaceImport } from './rust-workspace-import';
import { downloadProject, formaProjectJSON, oiProjectJSON, projectFilename } from '../lib/project-files';

import type { CameraSession } from '../lib/pov-camera';
import type { PovCameraPreset } from '../lib/pov-capture';

import { OfflineRustScene, offlineSceneIds } from '../lib/offline-rust-scene';

import { RustProjectTools } from './rust-project-tools';
import { RustCloudScenes } from './rust-cloud-scenes';
import { initializeSupabase } from '../lib/supabase';
import type { Workspace } from '../lib/workspace';
import { portableDocument } from '../lib/rust-workspace-import';

type Draft = {scene:RustScene;action:Record<string,unknown>;revision:number};
/** Connect the shared editor to offline snapshots or a FormaRust service. */
export function RustWorkbench({installed}: {installed?: InstalledWorkspace}) {
  const query=new URLSearchParams(location.search);
  const demoEnabled=query.get('demo')==='1';
  // Temporary opt-in while workspace agent controls are integrated in #176.
  const showAgent=query.get('agent')==='so101';
  const [demo,setDemo]=useState<DemoObservation|null>(null);
  const [offline,setOffline]=useState(query.get('storage')==='browser'||(!installed&&!location.search&&!demoEnabled));
  const [savedIds,setSavedIds]=useState<string[]>([]);
  const [endpoint,setEndpoint]=useState(installed?.endpoint??query.get('endpoint')??'');
  const [sceneId,setSceneId]=useState(installed?.scene_id??query.get('scene')??'room-table');
  const serviceClient=useMemo(()=>validServiceEndpoint(endpoint)?new RustClient(endpoint,installed?.workspace_id):undefined,[endpoint,installed?.workspace_id]);
  const [scene,setScene]=useState<RustScene|null>(null),[caps,setCaps]=useState<RustCapabilities|null>(null);
  useEffect(()=>{
    if(!offline)return;
    let active=true;
    void offlineSceneIds().then(ids=>{if(active)setSavedIds(ids);}).catch(e=>{if(active)setError(e.message);});
    return()=>{active=false;};
  },[offline,scene?.id]);
  const [draft,setDraft]=useState<Draft|null>(null),[selection,setSelection]=useState<Target|null>(null);
  const [selectedItem,setSelectedItem]=useState<string|null>(null);
  const [mode,setMode]=useState<'3d'|'plan'|'pov'|'mounted'>('3d'),[edit,setEdit]=useState(false),[readOnly,setReadOnly]=useState(demoEnabled);
  const [durable,setDurable]=useState(false);
  const geometry=useRef(new Map<string,Asset>());
  const [geometryError,setGeometryError]=useState(''),[headRevision,setHeadRevision]=useState<number|null>(null);
  const refreshTicket=useRef(0);
  const [busy,setBusy]=useState(false),[connected,setConnected]=useState(false);
  const [error,setError]=useState(''),[status,setStatus]=useState('Choose a scene to open, create or import.');
  const [pending,setPending]=useState<Command|null>(null),[selectedPart,setSelectedPart]=useState(-1);
  const session=useRef<{client:RustClient|OfflineRustScene;id:string}|null>(null);
  const sequence=useRef(0),locked=useRef(false),latest=useRef(scene),draftRef=useRef(draft);
  latest.current=scene;draftRef.current=draft;
  const [observation,setObservation]=useState<RuntimeObservation|null>(null);
  const shown=draft?.scene??scene;
  let visual=shown, motionError='';
  if(shown&&observation&&connected&&!geometryError&&!draft){try{visual=observedJointScene(shown,observation);}catch(e){motionError=(e as Error).message;}}
  const projection=useMemo(()=>shown?renderScene(shown,geometry.current):null,[shown]);
  const visualProjection=visual===shown?projection:visual?renderScene(visual,geometry.current):null;
  const [time,setTime]=useState<number|null>(null),[playing,setPlaying]=useState(false);
  const [cloud,setCloud]=useState(false);
  const [profile,setProfile]=useState<'lite'|'detailed'>('lite');
  const duration=projection?.workspace.animation.duration??3,loop=projection?.workspace.animation.loop??false;
  usePlayback(time,setTime,playing,setPlaying,duration,loop);
  const item=shown?.items?.find(item=>item.id===selectedItem);
  const selectedInstances=item?.instance_ids.map(id=>projection?.targets.findIndex(t=>t.kind==='instance'&&t.id===id)??-1);
  const selected=projection?.targets.findIndex(t=>t.kind===selection?.kind&&t.id===selection.id)??-1;
  const node=shown&&selection?[...shown.instances,...shown.regions].find(n=>n.id===selection.id):undefined;
  const writable=connected&&!!caps?.edits_enabled&&edit&&!readOnly&&!busy&&!pending&&!geometryError;
  function install(next:RustScene,reset=false) {
    if(!reset&&latest.current?.id===next.id&&next.revision<latest.current.revision)return false;
    renderScene(next,geometry.current); // Validate all geometry/frame references before replacing the last good display.
    if(draftRef.current&&draftRef.current.revision!==next.revision){
      setDraft(null);draftRef.current=null;setError('Scene changed in another client. Preview cancelled; review the refreshed state.');
    }
    const previous=latest.current;
    if(previous&&next.instances.some(i=>{const old=previous.instances.find(n=>n.id===i.id);return old&&old.asset_version!==i.asset_version;}))setSelectedPart(-1);
    if(!reset&&previous?.revision===next.revision)return true;
    latest.current=next;setScene(next);
    setSelectedItem(old=>next.items?.some(item=>item.id===old)?old:null);
    const selectionScene=draftRef.current?.revision===next.revision?draftRef.current.scene:next;
    setSelection(old=>old&&[...selectionScene.instances,...selectionScene.regions].some(n=>n.id===old.id)?old:null);
    return true;
  }
  async function refresh(report=false,force=false) {
    if(!session.current||locked.current&&!force)return;
    const token=sequence.current,ticket=++refreshTicket.current,{client,id}=session.current;
    try {
      const [snapshot,capabilities]=await Promise.all([client.snapshot(id),client.capabilities(id)]);
      if(token!==sequence.current||ticket!==refreshTicket.current)return;
      setHeadRevision(snapshot.scene.revision);
      if(client instanceof RustClient)await loadSceneGeometry(client,snapshot.scene,geometry.current);
      if(token!==sequence.current||ticket!==refreshTicket.current)return;
      if(!install(snapshot.scene))return;
      setGeometryError('');setCaps(capabilities.capabilities);setConnected(true);
      if(report)setStatus('Refreshed revision '+snapshot.scene.revision);
    }catch(e){if(token===sequence.current&&ticket===refreshTicket.current){setGeometryError('Display is behind the service. Last good geometry retained. '+(e as Error).message);}}
  }
  useEffect(()=>{const timer=setInterval(()=>void refresh(),1500);return()=>{clearInterval(timer);sequence.current++;if(session.current?.client instanceof OfflineRustScene)session.current.client.close();};},[]);
  useEffect(()=>{const cancel=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!document.querySelector(':popover-open')){setDraft(null);draftRef.current=null;}};window.addEventListener('keydown',cancel);return()=>window.removeEventListener('keydown',cancel);},[]);
  const camera=useRef<CameraSession>({});
  const [rig,setRig]=useState<PovCameraPreset|null>(null);
  const sceneKey=JSON.stringify([session.current?.client.endpoint,scene?.id]);
  const returnUrl=new URL('/',location.origin);
  returnUrl.searchParams.set('runtime','rust');
  returnUrl.searchParams.set('scene',scene?.id??sceneId);
  returnUrl.searchParams.set('connect','1');
  if(session.current?.client instanceof OfflineRustScene)returnUrl.searchParams.set('storage','browser');
  else returnUrl.searchParams.set('endpoint',session.current?.client.endpoint??endpoint);
  const portable=scene && !scene.regions.length && !scene.items?.length && !scene.dependencies?.length &&
    !scene.instances.some(i=>i.parent_id||i.asset_version!==undefined);
  async function connect(file?:File,openSaved=false,newScene=false,load?:()=>Promise<unknown>,nativePackage?:File) {
    if(locked.current)return;locked.current=true;setBusy(true);setError('');setStatus('');
    const token=++sequence.current;
    let opening:OfflineRustScene|undefined;
    let openingId=sceneId;
    let packageDocuments:number|undefined;
    try {
      const document=newScene?{schema_version:'0.1.0',id:sceneId,revision:0,coordinates:{units:'m',up_axis:'Y',handedness:'right'},room_width_depth_height_m:[6,5,3],assets:[],instances:[],regions:[],source_oi:null}
        :load?await load():file?JSON.parse(await file.text()):undefined;
      let client:RustClient|OfflineRustScene;
      let canSave=false;
      if(offline){
        opening=await OfflineRustScene.open(sceneId,document);client=opening;
      }else{
        if(!serviceClient)throw Error('Enter a valid local service endpoint, including its port.');
        client=serviceClient;
        if(nativePackage){const imported=await client.importPackage(nativePackage);openingId=imported.scene_id;packageDocuments=imported.manufacturing_files;setSceneId(openingId);}
        const health=await client.request<{protocol_version:string;schema_version:string;durable:boolean}>('/health');
        if(health.protocol_version!=='1'||health.schema_version!=='0.1.0')throw new Error('Unsupported FormaRust protocol version');
        canSave=health.durable;
        if(openSaved)await client.request('/v1/saved-scenes/'+encodeURIComponent(sceneId)+'/open',{});
        if(document!==undefined)await client.request('/v1/scenes',newScene?{format:'native',document}:{format:'oi',scene_id:sceneId,document});
      }
      const [snapshot,capabilities]=await Promise.all([client.snapshot(openingId),client.capabilities(openingId)]);
      if(token!==sequence.current)return;
      const nextGeometry=new Map<string,Asset>();
      if(client instanceof RustClient)await loadSceneGeometry(client,snapshot.scene,nextGeometry);
      if(token!==sequence.current)return;
      renderScene(snapshot.scene,nextGeometry);
      geometry.current=nextGeometry;camera.current={};setTime(null);setPlaying(false);setRig(null);setMode('3d');
      if(session.current?.client instanceof OfflineRustScene)session.current.client.close();
      setDurable(canSave);setSelectedItem(null);setSelection(null);setSelectedPart(-1);
      setDraft(null);draftRef.current=null;setPending(null);setGeometryError('');setObservation(null);
      setHeadRevision(snapshot.scene.revision);
      install(snapshot.scene,true);setCaps(capabilities.capabilities);session.current={client,id:openingId};opening=undefined;
      setConnected(true);setStatus(packageDocuments===undefined?'':`Imported native scene and ${packageDocuments} manufacturing files.`);
      if(!installed&&client instanceof RustClient)rememberServiceConnection(client.endpoint,openingId);
    }catch(e){if(token===sequence.current){setStatus(session.current?'Still viewing '+session.current.id:'');setError((e as Error).message);}}
    finally{opening?.close();locked.current=false;setBusy(false);}
  }
  // The installed launcher owns connection discovery; opening the scene never starts inference.
  useEffect(()=>{const query=new URLSearchParams(location.search);
    if(query.has('code')||query.has('error'))void initializeSupabase().then(()=>setCloud(true));
    if((installed&&!offline)||query.get('connect')==='1')void connect();},[]);
  useEffect(()=>{
    if(!demoEnabled)return;
    let stopped=false;
    const poll=async()=>{try{
      const response=await fetch('/api/demo',{cache:'no-store'});
      if(!response.ok)return;
      const value=await response.json() as DemoObservation;
      if(value.version===1&&!stopped)setDemo(value);
    }catch{/* Existing runtime freshness remains authoritative on disconnect. */}};
    void poll();const timer=setInterval(()=>void poll(),500);
    return()=>{stopped=true;clearInterval(timer);};
  },[]);
  useEffect(()=>{
    if(demoEnabled&&demo?.endpoint===endpoint&&!session.current&&!locked.current)void connect();
  },[demo?.endpoint]);
  async function exportNativePackage() {
    const client=session.current?.client;
    if(!(client instanceof RustClient)||!scene||locked.current||draft||pending||geometryError)return;
    locked.current=true;setBusy(true);setError('');
    try {
      const blob=await client.exportPackage(scene.id,scene.revision);
      const url=URL.createObjectURL(blob),link=document.createElement('a');
      link.href=url;link.download=projectFilename(scene.id,'oi').replace(/\.oi\.json$/,'.forma.zip');link.click();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
      setStatus('Exported native scene, exact asset versions and registered manufacturing files.');
    }catch(e){setError((e as Error).message);}finally{locked.current=false;setBusy(false);}
  }
  async function save() {
    if(!session.current||!(session.current.client instanceof RustClient)||!scene||locked.current||draft||pending||readOnly)return;
    locked.current=true;setBusy(true);setError('');
    try {
      const result=await session.current.client.request<{saved_revision:number}>('/v1/scenes/'+encodeURIComponent(session.current.id)+'/save',{expected_scene_revision:scene.revision});
      setStatus('Saved revision '+result.saved_revision+' to disk.');
    }catch(e){setError((e as Error).message);}
    finally{locked.current=false;setBusy(false);}
  }
  async function submit(action:Record<string,unknown>,revision:number,retry?:Command) {
    if(!session.current||locked.current||readOnly||!caps?.edits_enabled||!caps.operations.includes(String(action.operation)))return;
    if(!retry&&(!writable||!caps?.operations.includes(String(action.operation))))return;
    const command=retry??{schema_version:'0.1.0' as const,command_id:crypto.randomUUID(),scene_id:session.current.id,expected_scene_revision:revision,action};
    locked.current=true;setBusy(true);setError('');
    const token=sequence.current;
    try {
      await session.current.client.submit(command);
      if(token!==sequence.current)return;
      setPending(null);setDraft(null);draftRef.current=null;
      setStatus('Command accepted. Refreshing authoritative scene…');
      await refresh(true,true);
      return true;
    }catch(e){
      if(token!==sequence.current)return;
      if(e instanceof RustError&&e.status>0) {
        setPending(null);setDraft(null);draftRef.current=null;
        await refresh(false,true);
        setError(e.code==='REVISION_CONFLICT'?'Scene changed. Refreshed from Rust; review and reapply your edit.':e.message);
      }else {
        setPending(command);setConnected(false);setError('Command result is uncertain. Refresh or retry the exact command; it will not apply twice.');
      }
    }finally{locked.current=false;setBusy(false);}
  }
  const canReplace=Boolean(portable&&writable&&!draft&&caps?.operations.includes('replace_oi')&&!scene?.assets.some(a=>a.color_rgb));
  async function commitWorkspace(next:Workspace){
    if(!canReplace||!scene||latest.current!==scene)throw new Error('Enable Edit mode and refresh the current portable scene before applying changes.');
    const document=portableDocument(next);
    if(!await submit({operation:'replace_oi',document},scene.revision))throw new Error('The workspace was not confirmed by Rust. Review the scene before retrying.');
    setPlaying(false);setTime(null);
  }
  const changeWorkspace=(next:Workspace)=>{void commitWorkspace(next).catch(e=>setError(e.message));};
  function select(index:number,part=-1) {
    setSelectedItem(null);
    if(!projection)return;
    const target=projection.targets[index];
    if(target?.id!==selection?.id){setDraft(null);draftRef.current=null;}
    setSelection(target??null);setSelectedPart(part);
  }
  function stageTarget(target:Target,pose:Pose,size?:[number,number]) {
    if(!writable||!shown||!scene)return;
    const operation=target.kind==='instance'?'set_instance_transform':scene.regions.some(r=>r.id===target.id)?'set_region_bounds':'create_region';
    if(!caps?.operations.includes(operation)){setError('This edit operation is not supported by the service.');return;}
    if(![...pose.translation_m,...pose.rotation_xyz_deg,...size??[]].every(Number.isFinite))return;
    const next=structuredClone(shown);
    let action:Record<string,unknown>;
    if(target.kind==='instance'){
      const item=next.instances.find(i=>i.id===target.id)!;item.transform=pose;
      action={operation:'set_instance_transform',instance_id:item.id,transform:pose};
    }else{
      const region=next.regions.find(i=>i.id===target.id)!;region.transform=pose;if(size)region.size_xz_m=size;
      action=scene.regions.some(r=>r.id===region.id)?{operation:'set_region_bounds',region_id:region.id,transform:pose,size_xz_m:region.size_xz_m}:{operation:'create_region',region};
    }
    try {renderScene(next,geometry.current);const value={scene:next,action,revision:scene.revision};setDraft(value);draftRef.current=value;}
    catch(e){setError((e as Error).message);}
  }
  function createRegion() {
    if(!writable||!scene||!caps?.operations.includes('create_region'))return;
    setSelectedItem(null);
    const next=structuredClone(scene),id=crypto.randomUUID();
    // Scene-relative initially; parent-relative regions received from Rust remain supported.
    const region={id,name:'Work zone',parent_id:null,transform:{translation_m:[0,.01,0] as [number,number,number],rotation_xyz_deg:[0,0,0] as [number,number,number]},size_xz_m:[1,1] as [number,number]};
    next.regions.push(region);
    const value={scene:next,action:{operation:'create_region',region},revision:scene.revision};
    setDraft(value);draftRef.current=value;setSelection({kind:'region',id});setSelectedPart(-1);setMode('plan');
  }
  const selectedAsset=selection?.kind==='instance'?shown?.instances.find(i=>i.id===selection.id):undefined;
  const region=shown?.regions.find(r=>r.id===selection?.id);
  const handle=shown&&region?resizeHandle(shown,region.id):null;
  const move=(i:number,x:number,z:number)=>{const target=projection!.targets[i];stageTarget(target,moveInPlan(shown!,target,x,z));};
  const compact=useNarrowToolbar('(max-width: 1159px)');
  const mobile=useNarrowToolbar('(max-width: 659px)');
  const fields=(
    <form className="scene-fields" onSubmit={e=>{e.preventDefault();void connect();}}>
      <SceneStorage disabled={busy||demoEnabled||!!draft||!!pending} value={offline?'browser':'service'} select={next=>{
        if(next==='rooms')location.assign(storageURL('rooms'));
        else if(installed)location.assign(storageURL(next));
        else setOffline(next==='browser');
      }}/>
      {!installed&&!offline&&<label><span>Service endpoint</span><input title="Service endpoint" aria-label="Rust endpoint" placeholder="http://127.0.0.1:PORT" value={endpoint} onChange={e=>setEndpoint(e.target.value)} disabled={busy}/></label>}
      {offline&&savedIds.length>0&&<label><span>Saved offline scenes</span><select title="Saved offline scenes" value={savedIds.includes(sceneId)?sceneId:''} disabled={busy} onChange={e=>setSceneId(e.target.value)}>
        <option value="" disabled>Choose a scene</option>{savedIds.map(id=><option key={id} value={id}>{id}</option>)}
      </select></label>}
      <label><span>Scene ID</span><input title="Scene ID" aria-label="Rust scene ID" value={sceneId} onChange={e=>setSceneId(e.target.value)} disabled={busy}/></label>
      {(!installed||offline)&&<button disabled={busy} title={offline?'Open offline scene':'Connect'} aria-label={offline?'Open offline scene':'Connect'}>
        {offline?<FolderOpen size={17}/>:<Plug size={17}/>}<span className="tool-text">{offline?'Open':'Connect'}</span>
      </button>}
      <button type="button" disabled={busy} title="New empty scene" aria-label="New empty scene" onClick={()=>void connect(undefined,false,true)}><FilePlus2 size={17}/><span className="tool-text">New</span></button>
      {!offline&&<button type="button" disabled={busy} title="Open saved scene" aria-label="Open saved scene" onClick={()=>void connect(undefined,true)}><FolderOpen size={17}/><span className="tool-text">Open</span></button>}
    </form>
  );
  const editing=<>
    <button title="New work zone" aria-label="New work zone" disabled={!writable||!caps?.operations.includes('create_region')||!!draft} onClick={createRegion}><SquareDashed size={17}/><span className="tool-text">New work zone</span></button>
    <button title="Undo" aria-label="Undo" disabled={!writable||!!draft||!caps?.operations.includes('undo')} onClick={()=>void submit({operation:'undo'},scene!.revision)}><Undo2 size={17}/><span className="menu-text">Undo</span></button>
    <button title="Redo" aria-label="Redo" disabled={!writable||!!draft||!caps?.operations.includes('redo')} onClick={()=>void submit({operation:'redo'},scene!.revision)}><Redo2 size={17}/><span className="menu-text">Redo</span></button>
  </>;
  const view=<>
    <label className="read-only" title="Read-only session"><input aria-label="Read-only session" type="checkbox" checked={readOnly} onChange={e=>{setReadOnly(e.target.checked);setDraft(null);setEdit(false);}}/>Read-only</label>
    <button title="Refresh" aria-label="Refresh" disabled={(!installed&&!session.current)||busy} onClick={()=>void(session.current?refresh(true):connect())}><RefreshCw size={17}/><span className="menu-text">Refresh</span></button>
    <button title="Fullscreen" aria-label="Fullscreen" onClick={()=>void (document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen()).catch(e=>setError(e.message))}><Maximize size={17}/><span className="menu-text">Fullscreen</span></button>
  </>;
  return <SceneEditor
    header={showAgent&&!offline&&<AgentSession key={endpoint} client={serviceClient}/>}
    mode={mode} setMode={setMode} profile={profile} setProfile={setProfile}
    controls={<>
    <div className="rust-toolbar" role="group" aria-label="Workspace controls">
      {compact?<ToolbarPopover label="Scene settings" icon={Layers} caption={scene?.id||'Scene'} group="Scene settings">{fields}</ToolbarPopover>:fields}
      {session.current?.client instanceof OfflineRustScene
        ?<span className="autosave" title="Saved automatically in this browser"><Check size={15}/>Autosaved</span>
        :!offline&&<button title="Save scene" aria-label="Save scene" disabled={!connected||!durable||busy||!!draft||!!pending||readOnly} onClick={()=>void save()}><Save size={17}/><span className="tool-text">Save</span></button>}
      <div className="tool-group">
        <ToolbarPopover label="Import…" icon={Upload} group="Import options" className="import-menu">
          <label>{offline?'Load OI file or offline snapshot':'Load OI scene file'}<input aria-label="Load OI scene file" type="file" accept=".json" disabled={busy} onChange={e=>{const file=e.target.files?.[0];if(file)void connect(file);e.target.value='';}}/></label>
          <label title="Import into an empty shared service workspace. The scene ID, revisions and pinned assets are preserved.">Import native package<input aria-label="Import native package" type="file" accept=".forma.zip,.zip" disabled={offline||busy||readOnly} onChange={e=>{
            const file=e.target.files?.[0];e.target.value='';if(file)void connect(undefined,false,false,undefined,file);
          }}/></label>
          <RustWorkspaceImport offline={offline} disabled={busy||readOnly||!!draft||!!pending} create={load=>void connect(undefined,false,false,load)} progress={setStatus}/>
        </ToolbarPopover>
        <ExportMenu actions={[
          session.current?.client instanceof OfflineRustScene?{
            label:'Back up workspace',format:'.rust.json',
            description:'Save this browser workspace as an offline snapshot, including hierarchy and work zones.',
            disabled:!scene||!!draft||!!pending||!!geometryError,
            run:()=>downloadProject(JSON.stringify(scene),scene!.id+'.rust.json'),
          }:{
            label:'Back up workspace',format:'.forma.zip',
            description:'Native scene with hierarchy, work zones, exact asset versions and attached files. Restore into an empty service workspace.',
            disabled:!(session.current?.client instanceof RustClient)||!connected||busy||!!draft||!!pending||!!geometryError,
            run:()=>void exportNativePackage(),
          },
          {
            label:'Share scene',format:'.oi.json',
            description:portable?'Portable room layout and displayed geometry. Opens in OI without signing in.':'Available for flat imported scenes. Use a workspace backup for hierarchy, work zones or versioned assets.',
            disabled:!portable||!!draft||!!pending||!!geometryError,
            run:()=>{try{downloadProject(oiProjectJSON(projection!.workspace),projectFilename(scene!.id,'oi'));}catch(e){setError((e as Error).message);}},
          },
          {
            label:'Export selected equipment',format:'.forma.json',
            description:projection?.workspace.items[selected]?.asset.formProject?'Selected equipment design and BOM for Forma. Referenced CAD files stay separate.':'Select equipment with a Forma source design to export its design and BOM.',
            disabled:!projection?.workspace.items[selected]?.asset.formProject,
            run:()=>{
              const asset=projection!.workspace.items[selected].asset;
              try{downloadProject(formaProjectJSON(asset),projectFilename(asset.name,'forma'));}catch(e){setError((e as Error).message);}
            },
          },
        ]}/>
      </div>
      <div className="tool-group">
        <button title="Edit mode" aria-label="Edit mode" disabled={!connected||readOnly||busy||!!pending} aria-pressed={edit} onClick={()=>{setEdit(v=>!v);setDraft(null);}}><Pencil size={16}/><span className="tool-text">Edit mode</span></button>
        {!mobile&&editing}
        {draft&&<>
          <button className="apply-edit" title="Apply" aria-label="Apply" disabled={!writable} onClick={()=>void submit(draft.action,draft.revision)}><Check size={17}/><span className="tool-text">Apply</span></button>
          <button title="Cancel" aria-label="Cancel" disabled={busy} onClick={()=>{setDraft(null);draftRef.current=null;}}><X size={17}/><span className="tool-text">Cancel</span></button>
        </>}
      </div>
      {mobile?<ToolbarPopover label="More actions" icon={Ellipsis} group="More actions" className="more-tools">{editing}{view}</ToolbarPopover>:<div className="tool-group view-tools">{view}</div>}
    </div>
      {showAgent&&!installed&&!offline&&!validServiceEndpoint(endpoint)&&<small className="endpoint-hint" role="status">Enter the service endpoint, including its port, from the workspace launcher to enable the SO-101 agent.</small>}
    {geometryError&&<div role="alert" className="rust-alert">{geometryError}<button disabled={busy} onClick={()=>void refresh(true)}>Retry geometry loading</button></div>}
    {error&&<div role="alert" className="rust-alert">{error}</div>}
    {pending&&<div className="rust-alert"><button disabled={busy||readOnly||!caps?.edits_enabled||!caps.operations.includes(String(pending.action.operation))} onClick={()=>void submit(pending.action,pending.expected_scene_revision,pending)}>Retry exact command</button></div>}
    </>}
    overlay={<>
        {session.current?.client instanceof RustClient&&scene&&<RustRuntimePanel controls={false} demo={demo} key={'runtime/'+session.current.client.endpoint+'/'+scene.id} scene={scene} connected={connected&&!geometryError} onObservation={setObservation}/>}
        <div className="rust-viewport-status" role="status" aria-live="polite" aria-atomic="true">
          <div className="scene-status">
            <span className={connected&&!geometryError?'online':''}>{geometryError?'Connection interrupted':connected?'Connected':'Disconnected'}</span>
            <span data-testid="rust-revision">Revision {scene?.revision??'—'}</span>
            {selectedAsset?.asset_version!==undefined&&<span data-testid="selected-asset-version">
              {selectedAsset.name} · v{selectedAsset.asset_version}
            </span>}
            {scene?.dependencies?.some(d=>d.kind==='runtime')&&<span data-testid="runtime-freshness">
              {connected&&!geometryError&&!motionError&&observation?.fresh?'Live observation':'Not live'}
            </span>}
            <span hidden={headRevision===(scene?.revision??null)} data-testid="rust-service-revision">{session.current?.client instanceof OfflineRustScene?'Stored':'Service'} revision {headRevision??'—'}</span>
            {demoEnabled&&<span data-testid="demo-phase">Demo: {demo?.phase??'starting'}</span>}
          </div>
          {scene&&<span>Active scene · {scene.id} at {session.current?.client.endpoint}</span>}
          {status&&<span>{status}</span>}
        </div>
        {observation&&bindingBodies(observation.binding).some(b=>b.joint)&&<div data-testid="runtime-motion" data-position={JSON.stringify(visual?.instances.find(i=>i.id===bindingBodies(observation.binding)[0].instance_id)?.transform.translation_m)} data-world-positions={JSON.stringify(visual&&Object.fromEntries(bindingBodies(observation.binding).map(b=>[b.instance_id,worldMatrix(visual,b.instance_id).elements.slice(12,15)])))}>{motionError||(!observation.fresh||!connected||geometryError?'Last observation is stale — no live motion':'CAD driven by one observed joint snapshot')}</div>}
        <div className="rust-preview">{draft?'Preview only — Apply to commit, Cancel or Escape to discard.':'Select in the viewport or hierarchy. Use 2D Plan to drag or resize.'}</div>
    </>}
    empty={<p>{offline?'Create or open a scene by ID. Each accepted edit is saved in this browser.':installed?(error?'The workspace could not be loaded. Use Refresh to retry.':scene?'The workspace is empty. Create or import a scene.':'Opening workspace…'):<>Connect to a scene or load an OI scene file. Allow this UI origin when starting forma-service: <code>--allow-origin {location.origin}</code></>}</p>}
    hierarchy={<>
      {shown&&projection&&<RustItemHierarchy scene={shown} workspace={projection.workspace} selection={selection} selectedItem={selectedItem}
        onItem={id=>{setSelectedItem(id);setSelection(null);setSelectedPart(-1);setDraft(null);draftRef.current=null;}}
        onComponent={target=>{setSelectedItem(null);select(projection.targets.findIndex(t=>t.kind===target.kind&&t.id===target.id));}}/>}
    </>}
    inspector={<>
      {scene&&caps?.operations.includes('set_items')&&<ItemMembership scene={scene} disabled={!writable||!!draft} commit={items=>void submit({operation:'set_items',items},scene.revision)}/>}
        {scene&&projection&&<>
          {portable&&<>
            <RustProjectTools workspace={projection.workspace} selected={selected} disabled={!canReplace} commit={changeWorkspace} report={setStatus} fail={setError}/>
            <details onToggle={e=>{if(e.currentTarget.open)void initializeSupabase().then(()=>setCloud(true));}}>
              <summary>Cloud scenes and revision history</summary>
              {cloud&&<RustCloudScenes key={sceneKey} identity={sceneKey} returnTo={returnUrl.href} workspace={projection.workspace} disabled={!canReplace} commit={commitWorkspace}/>}
            </details>
          </>}
        </>}
        <h2>{item?.name??node?.name??'Inspector'}</h2>
        {item&&<p>{item.instance_ids.length} components selected. Expand Components to inspect or edit an individual part.</p>}
        {session.current?.client instanceof RustClient&&scene&&<RustAssetJobs key={'assets/'+session.current.client.endpoint+'/'+scene.id} client={session.current.client} scene={scene} selected={scene.instances.find(i=>selection?.kind==='instance'&&i.id===selection.id)} enabled={writable&&!draft} onApplied={async id=>{await refresh(true,true);if(id&&latest.current?.instances.some(i=>i.id===id))setSelection({kind:'instance',id});}}/>}
        {node&&<><p>{selection?.kind==='region'?'Planning zone; not physical geometry.':'Asset instance · parent-relative pose'}</p>
          {(['translation_m','rotation_xyz_deg'] as const).map(kind=><fieldset key={kind} disabled={!writable||!caps?.operations.includes(selection?.kind==='instance'?'set_instance_transform':scene?.regions.some(r=>r.id===selection?.id)?'set_region_bounds':'create_region')}>
            <legend>{kind==='translation_m'?'Position (m)':'Rotation (degrees)'}</legend>
            {['X','Y','Z'].map((axis,i)=><label key={axis}>{axis}<input aria-label={axis+(kind==='translation_m'?' position':' rotation')} type="number" step={kind==='translation_m'?'.1':'5'} value={node.transform[kind][i]}
              onChange={e=>{const pose=structuredClone(node.transform);pose[kind][i]=e.target.valueAsNumber;stageTarget(selection!,pose);}}/></label>)}
          </fieldset>)}
          {region&&<fieldset disabled={!writable}><legend>Region dimensions (m)</legend>{['Width','Depth'].map((label,i)=><label key={label}>{label}<input aria-label={'Region '+label.toLowerCase()} type="number" min=".1" step=".1" value={region.size_xz_m[i]}
            onChange={e=>{const size=[...region.size_xz_m] as [number,number];size[i]=e.target.valueAsNumber;if(size[i]>0)stageTarget(selection!,node.transform,size);}}/></label>)}</fieldset>}

        </>}
    </>}
    viewer={projection?{
      mode: mode==='3d'||mode==='plan'?'orbit':mode,
      cameraSession: camera,
      sceneKey: sceneKey,
      mountedCamera: rig,
      rigStale: !!rig&&(!!draft||!!geometryError||rig.sceneRevision!==scene?.revision),
      workspace: visualProjection!.workspace,
      selected: selected,
      selectedPart: selectedPart,
      time: observation?null:time,
      focus: 0,
      focusSelection: false,
      region: null,
      onSelect: select,
      selectedInstances: selectedInstances,
      profile: profile,
      cameraDamping: false,
      overview: {position:[shown!.room_width_depth_height_m[0]*.9,Math.max(...shown!.room_width_depth_height_m)*.75,shown!.room_width_depth_height_m[1]*.9],target:[0,0,0]},
      sessionKey: sceneKey,
      sceneRevision: scene!.revision
    }:undefined}
    plan={projection?{
      workspace: projection.workspace,
      selected: selected,
      selectedInstances: selectedInstances,
      time: time,
      readOnly: !writable||!!item||time!==null,
      onSelect: i=>select(i),
      onMove: move,
      onRotate: (i,angle)=>{const target=projection.targets[i];const item=[...shown!.instances,...shown!.regions].find(n=>n.id===target.id)!;stageTarget(target,{...item.transform,rotation_xyz_deg:[item.transform.rotation_xyz_deg[0],item.transform.rotation_xyz_deg[1]+angle,item.transform.rotation_xyz_deg[2]]});},
      onCancelGesture: ()=>setDraft(null),
      resizeHandle: handle&&selection?{point:handle,onResize:(x,z)=>stageTarget(selection,node!.transform,resizeInPlan(shown!,selection.id,x,z))}:undefined
    }:undefined}
    mounted={projection&&scene?{
      workspace: projection.workspace,
      rig: rig,
      onRigChange: setRig,
      sceneKey: sceneKey,
      sceneRevision: scene.revision
    }:undefined}
    timeline={scene&&projection?{
      workspace: projection.workspace,
      selected: selection?.kind==='instance'?selected:-1,
      selectedPart: selectedPart,
      setPart: setSelectedPart,
      change: next=>void submit({operation:'set_animation',animation:next.animation},scene.revision),
      time: time,
      setTime: setTime,
      playing: playing,
      setPlaying: setPlaying,
      disabled: busy||!!observation,
      readOnly: !writable||!!draft||!caps?.operations.includes('set_animation')
    }:undefined}
    system={projection?.workspace.inspection?{
      selectionVersion: selected,
      workspace: projection.workspace,
      selected: selected,
      selectedPart: selectedPart,
      onSelect: select
    }:undefined}
    part={selection?.kind==='instance'&&projection?{
      item: projection.workspace.items[selected],
      selectedPart: selectedPart,
      selectPart: setSelectedPart
    }:undefined}
  />;
}
