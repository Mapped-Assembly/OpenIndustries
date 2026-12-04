import { useEffect, useRef, useState } from 'react';
import { RustClient, RustError, artifactPath, type RustInstance, type RustScene } from '../lib/rust-scene';
import tableExample from '../lib/rust-table-example.json';

type Job = {request:JobRequest;state:{status:string;progress?:number;result?:{asset:{asset_id:string;version:number}};error?:{message:string};application?:{status:string;scene_revision?:number;error?:{message:string;details?:RustError['details']}}}};
type JobRequest = {job_version:'1';job_id:string;scene_id:string;expected_scene_revision:number;scope:Record<string,unknown>;request:Record<string,unknown>};
type Publication = {command_id:string;expected_scene_revision:number;source:Record<string,unknown>;placement:Record<string,unknown>};
type Props = {client:RustClient;scene:RustScene;selected?:RustInstance;enabled:boolean;onApplied:(id?:string)=>Promise<void>};
/** One explicit authoring request at a time; jobs and publication remain separate server authorities. */
export function RustAssetJobs({client,scene,selected,enabled,onApplied}:Props) {
  const [available,setAvailable]=useState(false),[mode,setMode]=useState<'generate'|'edit'>('generate');
  const [spec,setSpec]=useState(JSON.stringify(tableExample,null,2)),[name,setName]=useState('Generated table');
  const [job,setJob]=useState<Job|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [details,setDetails]=useState<RustError['details']>(),[uncertain,setUncertain]=useState(false),[conflict,setConflict]=useState(false);
  const [base,setBase]=useState<{asset_id:string;version:number;instance_id:string}|null>(null);
  const copyPending=useRef<{id:string;payload:Publication}|null>(null);
  const request=useRef<JobRequest|null>(null),publication=useRef<Publication|null>(null),lock=useRef(false),alive=useRef(true);
  useEffect(()=>{alive.current=true;void client.request<{asset_jobs?:{executor_available:boolean};asset_publication?:{enabled:boolean};asset_artifacts?:{registered_versions:boolean}}>('/v1/capabilities').then(c=>{if(alive.current)setAvailable(!!c.asset_jobs?.executor_available&&!!c.asset_publication?.enabled&&!!c.asset_artifacts?.registered_versions);}).catch(e=>setError(e.message));return()=>{alive.current=false;};},[client]);
  const running=job&&['queued','running'].includes(job.state.status);
  const pendingResult=job?.state.status==='succeeded'&&job.state.application?.status!=='applied';
  const hasUnfinished=!!running||!!pendingResult||uncertain;
  const canStart=enabled&&available&&!busy&&!hasUnfinished;
  function fail(e:unknown){const problem=e as RustError;setError(problem.message);setDetails(problem.details);}
  useEffect(()=>{
    if(!job||!['queued','running'].includes(job.state.status))return;
    let stopped=false,inFlight=false;
    const poll=async()=>{if(inFlight)return;inFlight=true;try{const next=await client.request<{job:Job}>('/v1/jobs/'+encodeURIComponent(job.request.job_id));if(!stopped){setJob(next.job);setError('');}}catch(e){if(!stopped)fail(e);}finally{inFlight=false;}};
    const timer=setInterval(()=>void poll(),400);void poll();return()=>{stopped=true;clearInterval(timer);};
  },[client,job?.request.job_id,job?.state.status]);
  async function chooseEdit(){
    if(!selected||selected.asset_version===undefined||!canStart)return;
    const ref=scene.assets.find(a=>a.id===selected.asset_id&&a.filesystem_version===selected.asset_version)!;
    setBusy(true);setError('');
    try{const declaration=await client.request(artifactPath(scene.id,ref,'specification'));if(!alive.current)return;
      setSpec(JSON.stringify(declaration,null,2));setMode('edit');setBase({asset_id:selected.asset_id,version:selected.asset_version,instance_id:selected.id});setJob(null);publication.current=null;
    }catch(e){fail(e);}finally{setBusy(false);}
  }
  async function submit(retry=false){
    if(lock.current||!enabled||(!retry&&!canStart))return;
    lock.current=true;setBusy(true);setError('');setDetails(undefined);
    try{
      if(!retry){if(mode==='generate'&&(!name.trim()||name.length>512))throw new Error('Use an asset name of 1–512 characters.');const input={kind:'declarative',specification:JSON.parse(spec)};
        if(mode==='edit'&&(!base||selected?.id!==base.instance_id||selected.asset_version!==base.version))throw new Error('Selection/version changed. Load Edit selected asset again.');
        request.current={job_version:'1',job_id:crypto.randomUUID(),scene_id:scene.id,expected_scene_revision:scene.revision,
          scope:mode==='generate'?{kind:'insert',instance_id:crypto.randomUUID()}:{kind:'replace',instance_ids:[base!.instance_id]},
          request:mode==='generate'?{operation:'generate',input}:{operation:'edit',base:{asset_id:base!.asset_id,version:base!.version},input}};
        publication.current=null;setConflict(false);
      }
      const result=await client.request<{job:Job}>('/v1/jobs',request.current);if(!alive.current)return;setJob(result.job);setUncertain(false);
    }catch(e){fail(e);setUncertain(e instanceof RustError&&e.status===0);}finally{lock.current=false;setBusy(false);}
  }
  async function cancel(){
    if(lock.current||!enabled||!job)return;lock.current=true;setBusy(true);
    try{const result=await client.request<{job:Job}>('/v1/jobs/'+encodeURIComponent(job.request.job_id)+'/cancel',{});setJob(result.job);setError('');}catch(e){fail(e);}finally{lock.current=false;setBusy(false);}
  }
  async function publish(reapply=false){
    if(lock.current||!enabled||!job?.state.result)return;lock.current=true;setBusy(true);setError('');setDetails(undefined);
    try{
      const asset=job.state.result.asset;
      if(!publication.current||reapply){
        publication.current={command_id:crypto.randomUUID(),expected_scene_revision:reapply?scene.revision:job.request.expected_scene_revision,source:{kind:'job',job_id:job.request.job_id},
          placement:job.request.request.operation==='generate'?{kind:'insert',instance:{id:job.request.scope.instance_id,name,asset_id:asset.asset_id,asset_version:asset.version,cloud_version_id:null,parent_id:null,transform:{translation_m:[0,0,0],rotation_xyz_deg:[0,0,0]},visible:true}}:
          {kind:'replace',instance_ids:job.request.scope.instance_ids,base:job.request.request.base}};
      }
      await client.request('/v1/scenes/'+encodeURIComponent(scene.id)+'/publications',publication.current);
      setConflict(false);setUncertain(false);
      const next=await client.request<{job:Job}>('/v1/jobs/'+encodeURIComponent(job.request.job_id));setJob(next.job);
      await onApplied(job.request.request.operation==='generate'?String(job.request.scope.instance_id):String((job.request.scope.instance_ids as string[])[0]));
    }catch(e){fail(e);if(e instanceof RustError){setConflict(e.code==='REVISION_CONFLICT'||e.code==='DEPENDENCY_BLOCKED'||e.code==='BASE_CONFLICT');setUncertain(e.status===0);if(e.status>0){try{const next=await client.request<{job:Job}>('/v1/jobs/'+encodeURIComponent(job.request.job_id));setJob(next.job);}catch{/* Preserve the original publication error. */}}}await onApplied();}
    finally{lock.current=false;setBusy(false);}
  }
  async function copyInstance(retry=false){
    if((!retry&&(!selected||selected.asset_version===undefined||!canStart))||!enabled||lock.current)return;lock.current=true;setBusy(true);setError('');
    if(!retry){
    const id=crypto.randomUUID();
    const instance={...selected!,id,name:selected!.name+' copy',transform:{...selected!.transform,translation_m:[selected!.transform.translation_m[0]+1.8,...selected!.transform.translation_m.slice(1)]}};
    // A copy is an explicit publication. Keep its exact request for ambiguous transport retries.
    const payload={command_id:crypto.randomUUID(),expected_scene_revision:scene.revision,source:{kind:'registered',asset:{asset_id:selected!.asset_id,version:selected!.asset_version}},placement:{kind:'insert',instance}};
    copyPending.current={id,payload};}
    try{await client.request('/v1/scenes/'+encodeURIComponent(scene.id)+'/publications',copyPending.current!.payload);const id=copyPending.current!.id;copyPending.current=null;setUncertain(false);await onApplied(id);}
    catch(e){fail(e);setUncertain(e instanceof RustError&&e.status===0);if(e instanceof RustError&&e.status>0)copyPending.current=null;await onApplied();}finally{lock.current=false;setBusy(false);}
  }
  let firstBoxWidth:number|undefined;
  try{const declaration=JSON.parse(spec);if(declaration.operations?.[0]?.shape==='box')firstBoxWidth=declaration.operations[0].size?.x_mm;}catch{/* Invalid declarations remain editable and are rejected on submission. */}
  return <section className="rust-asset-jobs" aria-label="Asset authoring">
    <h2>Generate / edit assets</h2>
    {!available&&<p>Start the service with the installed OpenForma adapter and asset workspace to enable authoring.</p>}
    <div className="rust-actions"><button disabled={!canStart} onClick={()=>{setMode('generate');setBase(null);setJob(null);publication.current=null;setSpec(JSON.stringify(tableExample,null,2));}}>New asset</button>
      <button disabled={!canStart||selected?.asset_version===undefined} onClick={()=>void chooseEdit()}>Edit selected asset</button></div>
    <button disabled={!canStart||selected?.asset_version===undefined} onClick={()=>void copyInstance()}>Add another instance</button>
    <p>{mode==='edit'?`Edit only instance ${base?.instance_id} from v${base?.version}. Other instances stay pinned.`:'Generate a new asset from the declaration below. Example: table.'}</p>
    {mode==='generate'&&<label>Asset name<input aria-label="Generated asset name" value={name} disabled={hasUnfinished||busy} onChange={e=>setName(e.target.value)}/></label>}
    {firstBoxWidth!==undefined&&<label>First box width (mm)<input aria-label="First box width (mm)" type="number" min="1" step="50" value={firstBoxWidth} disabled={hasUnfinished||busy} onChange={e=>{if(Number.isFinite(e.target.valueAsNumber)){const declaration=JSON.parse(spec);declaration.operations[0].size.x_mm=e.target.valueAsNumber;setSpec(JSON.stringify(declaration,null,2));}}}/></label>}
    <label>Design declaration<textarea aria-label="Asset design declaration" rows={9} value={spec} disabled={hasUnfinished||busy} onChange={e=>setSpec(e.target.value)}/></label>
    <button disabled={!canStart} onClick={()=>void submit()}>{mode==='generate'?'Generate asset':'Submit asset edit'}</button>
    <p className="rust-job-state" role="status" data-testid="asset-job-state">{job?`Authoring: ${job.state.status}${job.state.progress!==undefined?' · '+job.state.progress+'%':''}${job.state.status==='succeeded'?' · Scene application: '+job.state.application?.status:''}`:'No authoring request submitted.'}</p>
    {running&&<button disabled={busy||!enabled} onClick={()=>void cancel()}>Cancel authoring</button>}
    {job?.state.status==='failed'&&<p role="alert">{job.state.error?.message}</p>}
    {pendingResult&&<button disabled={busy||!enabled||conflict} onClick={()=>void publish()}>Apply authored version</button>}
    {conflict&&pendingResult&&<button disabled={busy||!enabled} onClick={()=>void publish(true)}>Reapply to current revision</button>}
    {uncertain&&<button disabled={busy||!enabled} onClick={()=>void(copyPending.current?copyInstance(true):publication.current?publish():submit(true))}>Retry exact request</button>}
    {error&&<div role="alert">{error}</div>}
    {details?.unresolved&&<ul aria-label="Unresolved dependencies">{details.unresolved.map((d,i)=><li key={i}><b>{d.entity_id}: {d.reason}</b><br/>{d.remediation}</li>)}</ul>}
    {job&&<small>Job {job.request.job_id}</small>}
  </section>;
}
