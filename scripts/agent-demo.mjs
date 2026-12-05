/** Installed demonstration agent. Execution and binding decisions use the public OI SDK. */
import {createServer} from 'node:http';
import {createInterface} from 'node:readline';
import {readFile,writeFile,rename,mkdir} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {RustClient,RustSceneSession} from '../dist-sdk/rust.js';
import {bindSceneAssembly,BoundMachineSession} from '../dist-sdk/rust-runtime.js';
import {runtimeObserver} from '../server/runtime-observer.mjs';

const bundle=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const runDir=path.resolve(process.argv[2]),uiPort=Number(process.argv[3]??0);
const workflow=JSON.parse(await readFile(path.join(bundle,'samples/articulated-agent/workflow.json'),'utf8'));
await mkdir(runDir,{recursive:true});
let view={version:1,phase:'starting',scene_id:workflow.scene_id,scene_revision:0,binding:null,run_id:''};
let observer=runtimeObserver(),bound,stopping=false;
const lines=createInterface({input:process.stdin});
const inbox=[],waiters=[];
lines.on('line',line=>{try{const value=JSON.parse(line);if(waiters.length)waiters.shift()(value);else inbox.push(value);}catch{process.exitCode=1;void shutdown();}});
const receive=()=>inbox.length?Promise.resolve(inbox.shift()):new Promise(resolve=>waiters.push(resolve));
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const emit=value=>process.stdout.write(JSON.stringify(value)+'\n');
/** Atomically publish non-secret progress for the browser and retained evidence. */
async function progress(phase,extra={}){
 view={...view,...extra,phase};
 await writeFile(path.join(runDir,'demo.json.tmp'),JSON.stringify(view,null,2)+'\n');
 await rename(path.join(runDir,'demo.json.tmp'),path.join(runDir,'demo.json'));
 emit({event:'progress',phase});
}
const server=createServer(async(req,res)=>{
 const json=(code,value)=>{res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(value));};
 if(req.url?.startsWith('/api/runtime-observer/')){req.url=req.url.slice('/api/runtime-observer'.length);return observer(req,res);}
 if(req.method!=='GET'&&req.method!=='HEAD')return json(405,{reason:'read_only'});
 if(req.url==='/api/demo')return json(200,view);
 try{
  const url=new URL(req.url,'http://localhost'),name=decodeURIComponent(url.pathname);
  const file=path.resolve(bundle,'ui','.'+(name==='/'?'/index.html':name));
  if(!file.startsWith(path.join(bundle,'ui')+path.sep))return json(404,{reason:'not_found'});
  const bytes=await readFile(file),type={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.wasm':'application/wasm'}[path.extname(file)]??'application/octet-stream';
  res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(req.method==='HEAD'?undefined:bytes);
 }catch{json(404,{reason:'not_found'});}
});
await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(uiPort,'127.0.0.1',resolve);});
emit({event:'listening',origin:'http://127.0.0.1:'+server.address().port});
/** Release this agent's virtual lease and close its observer server. */
async function shutdown(){
 if(stopping)return;stopping=true;
 await bound?.cancel().catch(()=>{});await bound?.release().catch(()=>{});bound?.dispose();
 server.closeAllConnections();server.close();lines.close();
 process.exit(process.exitCode??0);
}
process.on('SIGTERM',()=>void shutdown());process.on('SIGINT',()=>void shutdown());
lines.on('close',()=>{if(!stopping)void shutdown();});
/** Poll durable native authoring receipts; never synthesize geometry. */
async function authored(scene,id){
 for(let n=0;n<600;n++){
  const job=(await scene.assetJob(id)).job;
  if(job.state.status==='succeeded')return job.state.result.asset;
  if(!['queued','running'].includes(job.state.status))throw new Error('Authoring failed: '+job.state.status);
  await pause(250);
 }
 throw new Error('Native authoring timed out');
}
try{
 const config=await receive();if(config.event!=='configure')throw new Error('Missing service configuration');
 observer=runtimeObserver(config.control_endpoint);
 const raw=new RustClient(config.endpoint),identity=(await raw.request('/health')).identity;
 const id=workflow.scene_id;
 await raw.request('/v1/scenes',{format:'native',document:{schema_version:'0.1.0',id,revision:0,coordinates:{units:'m',up_axis:'Y',handedness:'right'},room_width_depth_height_m:workflow.room,assets:[],instances:[],regions:[],source_oi:null}});
 const scene=new RustSceneSession({endpoint:config.endpoint,workspaceId:identity.workspace_id,sceneId:id,readOnly:false});
 await progress('generating',{endpoint:config.endpoint});
 const pins={};let revision=0;
 for(const body of workflow.bodies){
  await scene.submitAssetJob({job_id:body.id,expected_scene_revision:revision,scope:{kind:'insert',instance_id:body.id},request:{operation:'generate',input:{kind:'declarative',specification:body.specification}}});
  const pin=await authored(scene,body.id);pins[body.id]=pin;
  await scene.publishAsset({command_id:'insert-'+body.id,expected_scene_revision:revision,source:{kind:'job',job_id:body.id},placement:{kind:'insert',instance:{id:body.id,name:body.id,asset_id:pin.asset_id,asset_version:pin.version,cloud_version_id:null,parent_id:body.parent_id,transform:{translation_m:body.translation_m,rotation_xyz_deg:[0,0,0]},visible:true}}});
  revision++;
 }
 const machine={endpoint:config.control_endpoint,machineId:workflow.machine_id};
 const declarations=workflow.bodies.map(body=>({instanceId:body.id,dependencyId:'runtime-'+body.id,joint:{axis_id:body.axis_id,body_id:body.id,source_up_axis:'Y'}}));
 const binding=await bindSceneAssembly(scene,machine,{commandId:'bind',expectedRevision:revision,jointFrame:'parent_zero',bodies:declarations});revision++;
 bound=new BoundMachineSession(scene,machine,binding);await bound.connect();
 await progress('bound',{binding,scene_revision:revision});
 /** Explicit agent owns heartbeat cadence and uses upstream receipts for completion. */
 async function execute(parameters,phase,holdForObservation=false){
  const authored=(await scene.snapshot()).scene;
  await bound.claim('installed demonstration agent');await bound.command({op:'arm'});
  const ack=await bound.command({op:'action',action_id:workflow.action_id,parameters});
  await progress(phase,{run_id:ack.run_id});
  const samples=[];let receipt;
  for(let n=0;n<300;n++){
   await bound.command({op:'heartbeat'});samples.push(await bound.stateFrame());receipt=await bound.actionStatus(ack.run_id);
   if(receipt.status!=='running')break;await pause(50);
  }
  if(receipt?.status!=='completed')throw new Error('Action did not complete: '+receipt?.status);
  if(!holdForObservation)await bound.release();
  const saved=(await scene.snapshot()).scene;if(saved.revision!==revision)throw new Error('Scene changed during execution');
  if(JSON.stringify(saved.instances)!==JSON.stringify(authored.instances))throw new Error('Authored component transforms changed during motion');
  if(samples.length<2||new Set(samples.map(frame=>JSON.stringify(frame.telemetry.axes))).size<2)throw new Error('Missing changing native feedback');
  if(samples.some(frame=>Object.values(frame.telemetry.axes).some(axis=>axis.measured!==null)))throw new Error('Virtual example must not claim measured feedback');
  return {receipt,samples,authoredTransformsUnchanged:true};
 }
 // Let a newly opened browser observe the initial association before movement.
 await pause(2000);
 const first=await execute(workflow.first_parameters,'executing-first');
 await progress('first-completed');await pause(2000);
 await bound.claim('installed demonstration detach owner');
 await bound.detach(revision);revision++;
 await progress('editing',{binding:null,run_id:'',scene_revision:revision});
 const edit=workflow.edit;
 await scene.submitAssetJob({job_id:'edit',expected_scene_revision:revision,scope:{kind:'replace',instance_ids:[edit.instance_id]},request:{operation:'edit',base:pins[edit.instance_id],input:{kind:'declarative',specification:edit.specification}}});
 await authored(scene,'edit');
 await scene.publishAsset({command_id:'publish-edit',expected_scene_revision:revision,source:{kind:'job',job_id:'edit'},placement:{kind:'replace',instance_ids:[edit.instance_id],base:pins[edit.instance_id]}});revision++;
 await progress('restarting',{scene_revision:revision});
 emit({event:'restart-runtime'});
 const restarted=await receive();if(restarted.event!=='runtime-restarted')throw new Error('Missing runtime restart acknowledgement');
 bound.dispose();
 const rebound=await bindSceneAssembly(scene,machine,{commandId:'rebind',expectedRevision:revision,jointFrame:'parent_zero',bodies:declarations});revision++;
 if(rebound.runtime_epoch===binding.runtime_epoch)throw new Error('Runtime epoch did not change');
 bound=new BoundMachineSession(scene,machine,rebound);await bound.connect();
 await progress('rebound',{binding:rebound,scene_revision:revision});await pause(2000);
 const second=await execute(workflow.second_parameters,'executing-second',true);
 const result={binding,rebound,first,second,scene:(await scene.snapshot()).scene};
 await writeFile(path.join(runDir,'execution.json'),JSON.stringify(result,null,2)+'\n');
 await progress('completed',{evidence:'execution.json'});emit({event:'completed'});
 // This explicit virtual demo agent holds the completed pose for live observation.
 // SIGTERM cancels/releases; neither the SDK nor the browser runs a control timer.
 while(!stopping){await bound.command({op:'heartbeat'});await pause(100);}
}catch(error){
 if(!stopping){await progress('failed',{error:String(error.message)}).catch(()=>{});emit({event:'failed',message:String(error.message)});process.exitCode=1;}
 await shutdown();
}
