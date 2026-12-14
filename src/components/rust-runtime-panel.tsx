import { useEffect, useState } from 'react';
import { OpenFormaClient } from '../sdk/openforma';
import { validateMachineBinding, validateBindingJoints, bindingBodies, type MachineBinding } from '../sdk/rust-runtime';
import { RuntimeSynchronizer, type RuntimeFrame, type ActionReceipt } from '../sdk/runtime';
import type {RuntimeObservation} from '../lib/rust-runtime-view';
import type {Capabilities} from '../sdk/runtime';
import type { RustScene } from '../sdk/rust';

export type DemoObservation = {version:1;phase:string;scene_revision:number;binding:MachineBinding|null;run_id:string;endpoint?:string;error?:string};

/** Passive runtime view. Never claims ownership, sends commands or advances a scene. */
export function RustRuntimePanel({scene, connected, onObservation, demo, controls=true}: {scene: RustScene; connected: boolean; onObservation:(value:RuntimeObservation|null)=>void;demo?:DemoObservation|null;controls?:boolean}) {
  const [capabilities,setCapabilities]=useState<Capabilities|null>(null);
  const [endpoint,setEndpoint]=useState(location.origin+'/api/runtime-observer');
  const [declaration,setDeclaration]=useState('');
  const [config,setConfig]=useState<{endpoint:string;binding:MachineBinding}|null>(null);
  const [frame,setFrame]=useState<RuntimeFrame|null>(null),[receipt,setReceipt]=useState<ActionReceipt|null>(null);
  const [limits,setLimits]=useState<Record<string,{minimum:number;maximum:number}>>({});
  const [error,setError]=useState(''),[fresh,setFresh]=useState(false),[runId,setRunId]=useState('');
  let bindingError='';
  if(config){try{validateMachineBinding(scene,config.binding);}catch(e){bindingError=(e as Error).message;}}
  const valid=connected&&!bindingError;
  useEffect(()=>{
    setFresh(false);setFrame(null);setReceipt(null);
    if(!config||!valid)return;
    let stopped=false;
    const client=new OpenFormaClient({endpoint:config.endpoint,machineId:config.binding.machine_id,timeoutMs:1500});
    const observer=new RuntimeSynchronizer({
      async connect(signal){
        const caps=await client.connect(signal);
        if(caps.state_sync?.epoch!==config.binding.runtime_epoch)throw new Error('Runtime restarted or changed. Review and reconnect explicitly.');
        validateBindingJoints(scene,config.binding,caps);
        if(!stopped)setCapabilities(caps);
        if(!stopped)setLimits(Object.fromEntries(caps.definition.axes.map(a=>[a.axis_id,{minimum:a.minimum,maximum:a.maximum}])));
        return {epoch:config.binding.runtime_epoch};
      },
      async read(signal){
        const next=await client.stateFrame(signal);
        if(next.epoch!==config.binding.runtime_epoch)throw new Error('Runtime restarted or changed. Review and reconnect explicitly.');
        return next;
      },
      dispose(){client.dispose();},
    },{pollIntervalMs:250,staleAfterMs:1500,requestTimeoutMs:2000,maxReconnectAttempts:0});
    observer.start();
    void (async()=>{
      for await (const update of observer){
        if(stopped)break;
        setFresh(update.fresh);setError(update.lastError?.message??'');
        if(update.telemetry&&update.epoch&&update.revision)setFrame({telemetry:update.telemetry,epoch:update.epoch,revision:update.revision,events:update.events});
        if(update.fresh&&runId){
          try{const result=await client.actionStatus(runId);if(!stopped){setReceipt(result);setFresh(observer.view().fresh);}}
          catch(e){if(!stopped){setFresh(false);setError((e as Error).message);}}
        }
      }
    })();
    return()=>{stopped=true;observer.dispose();};
  },[config,valid,runId]);
  function observe(){try{const binding=JSON.parse(declaration) as MachineBinding;validateMachineBinding(scene,binding);const url=new URL(endpoint);if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw new Error('Use the explicit OpenForma endpoint.');setConfig({endpoint:url.href,binding});setError('');}catch(e){setError((e as Error).message);}}
  // Only the explicitly selected installed-demo page consumes local launcher metadata.
  // It subscribes to feedback; all execution remains in the separate SDK agent.
  const demoBinding=demo?.binding?JSON.stringify(demo.binding):'';
  useEffect(()=>{
    if(!demo)return;
    if(!demo.binding){setConfig(null);setRunId('');return;}
    if(!connected||scene.revision<demo.scene_revision)return;
    try{
      validateMachineBinding(scene,demo.binding);
      setDeclaration(JSON.stringify(demo.binding));setEndpoint(location.origin+'/api/runtime-observer');
      setConfig({endpoint:location.origin+'/api/runtime-observer',binding:demo.binding});
      setRunId(demo.run_id);setError('');
    }catch(e){setError((e as Error).message);}
  },[demoBinding,demo?.run_id,connected,scene.revision]);
  const live=valid&&fresh;
  useEffect(()=>{onObservation(config&&frame&&capabilities&&valid?{binding:config.binding,frame,capabilities,fresh:live}:null);},[config,frame,capabilities,valid,live,onObservation]);
  // Installed scenes still consume observed motion when the inspector UI is absent.
  if(!controls)return null;
  return <section aria-label="Machine runtime" className="rust-runtime-panel">
    <h2>Machine runtime</h2><p>OpenForma owns execution. This panel only observes.</p>
    <label>OpenForma endpoint<input aria-label="Runtime endpoint" value={endpoint} onChange={e=>setEndpoint(e.target.value)}/></label>
    <label>Reviewed binding<textarea aria-label="Runtime binding" rows={4} value={declaration} onChange={e=>setDeclaration(e.target.value)}/></label>
    <button disabled={!connected} onClick={observe}>Observe machine</button>
    <button disabled={!config} onClick={()=>{setConfig(null);setError('');}}>Stop observing</button>
    <label>Action receipt ID<input aria-label="Runtime run ID" value={runId} onChange={e=>setRunId(e.target.value)}/></label>
    <p data-testid="runtime-freshness">{live?'Live observation':'Not live — do not infer completion'}</p>
    {(error||bindingError)&&<p role="alert">{bindingError||error}</p>}
    {config&&<p>{bindingBodies(config.binding).map(b=>b.instance_id+' v'+b.asset_version).join(', ')} · epoch {config.binding.runtime_epoch}</p>}
    {frame&&<><p data-testid="runtime-state">{frame.telemetry.machine_id}: {frame.telemetry.state} · {frame.telemetry.backend} · observation {frame.revision}</p>
      <table><thead><tr><th>Axis</th><th>Commanded</th><th>Simulated</th><th>Measured</th></tr></thead><tbody>
        {Object.entries(frame.telemetry.axes).map(([axis,value])=><tr key={axis}><th>{axis} ({value.unit})</th>{(['commanded','simulated','measured'] as const).map(source=><td key={source} data-testid={'runtime-'+axis+'-'+source}>{value[source]??'unknown'}</td>)}</tr>)}
      </tbody></table>
      {Object.entries(frame.telemetry.axes).map(([axis,value])=>{const source=frame.telemetry.backend==='virtual'?'simulated':'measured';const observed=value[source],limit=limits[axis];return observed!==null&&limit?<label key={axis}>{axis}: {observed} {value.unit} ({source}) <meter aria-label={axis+' observed travel'} min={limit.minimum} max={limit.maximum} value={observed}/></label>:null;})}
      <p>{config&&bindingBodies(config.binding).some(b=>b.joint)?'CAD motion uses observed joint feedback; saved layout stays unchanged.':'No joint mapping declared; CAD stays at its authored pose.'}</p>
      <details><summary>Runtime events</summary><pre>{JSON.stringify(frame.events,null,2)}</pre></details>
    </>}
    {receipt&&<p data-testid="runtime-receipt">{receipt.action_id}: {receipt.status} · {receipt.feedback_source} · {receipt.reason??'no failure reported'}{!live?' (last observation; stale)':''}</p>}
  </section>;
}
