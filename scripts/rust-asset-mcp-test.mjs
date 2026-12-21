/** Real installed OpenForma, Rust authority, built SDK and stdio MCP asset loop. */
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {mkdtemp,readFile,rm,rename} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import Ajv from 'ajv';
import {rustTools} from '../server/mcp-rust-contract.mjs';
import {RustClient,RustSceneSession} from '../dist-sdk/rust.js';
const validators=new Map(rustTools.map(t=>[t.name,new Ajv({strict:false}).compile(t.outputSchema)]));
const binary=process.env.FORMA_SERVICE_BIN,python=process.env.FORMA_OPENFORMA_PYTHON;
if(!binary||!python)throw new Error('Set FORMA_SERVICE_BIN and FORMA_OPENFORMA_PYTHON; build SDK first.');
const root=await mkdtemp(path.join(tmpdir(),'oi-asset-mcp-'));
const origin='http://127.0.0.1:'+Number(process.env.OI_TEST_PORT??5190);
let service,port=0,browser,page;const children=[];
/** Start the real installed author without importing a checkout in the worker. */
async function start(){
  service=spawn(binary,['serve','--port',String(port),'--allow-origin',origin,'--data-dir',path.join(root,'store'),'--asset-workspace',path.join(root,'workspace'),'--openforma-python',python],{stdio:['ignore','pipe','pipe']});
  let logs='';service.stderr.on('data',s=>logs+=s);const lines=createInterface({input:service.stdout});let timer;
  try{const [line]=await Promise.race([once(lines,'line'),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Startup timeout '+logs)),15000);service.once('error',reject);})]);const endpoint=JSON.parse(line).endpoint;port=Number(new URL(endpoint).port);return endpoint;}
  finally{clearTimeout(timer);lines.close();}
}
/** Reap a child and release its socket. */
async function stop(child){if(child?.exitCode===null){const exited=once(child,'exit');child.kill('SIGTERM');await exited;}}
/** Bind an actual MCP process to one reviewed scene. */
function connect(env){
  const clean=Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('OI_')&&!k.startsWith('ASTRA_')));
  const child=spawn(process.execPath,['server/openindustries-mcp.mjs'],{env:{...clean,...env},stdio:['pipe','pipe','pipe']});children.push(child);
  const pending=new Map();let id=0,logs='';child.stderr.on('data',s=>logs+=s);
  createInterface({input:child.stdout}).on('line',line=>{const r=JSON.parse(line);pending.get(r.id)?.resolve(r);pending.delete(r.id);});
  child.on('exit',()=>{for(const p of pending.values())p.reject(new Error('MCP exited '+logs));pending.clear();});
  return async(name,args={})=>{let timer;const key=++id;try{
    const reply=await new Promise((resolve,reject)=>{timer=setTimeout(()=>{pending.delete(key);reject(new Error('MCP timeout '+logs));},30000);pending.set(key,{resolve,reject});child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:key,method:'tools/call',params:{name:'openindustries.rust_asset_'+name,arguments:args}})+'\n');});
    assert.equal(reply.error,undefined);const result=reply.result;
    if(!result.isError){const validate=validators.get('astra.rust_asset_'+name);assert(validate(result.structuredContent),JSON.stringify(validate.errors));}
    return result;
  }finally{clearTimeout(timer);}};
}
/** Read successful tool data, retaining diagnostics on failures. */
async function ok(agent,name,args){const r=await agent(name,args);assert(!r.isError,JSON.stringify(r));return r.structuredContent;}
/** Assert a structured rejection. */
async function bad(agent,name,args,code){const r=await agent(name,args);assert.equal(r.isError,true,JSON.stringify(r));assert.equal(r.structuredContent.error.code,code,JSON.stringify(r));return r.structuredContent.error;}
/** Poll explicit job lifecycle, never use scene changes as evidence of authoring success. */
async function terminal(agent,id){const end=Date.now()+90000;while(Date.now()<end){const {job}=await ok(agent,'job_read',{job_id:id});if(!['queued','running'].includes(job.state.status))return job;await new Promise(r=>setTimeout(r,200));}throw new Error('Authoring timed out');}
try{
  const endpoint=await start();const raw=new RustClient(endpoint);const identity=(await raw.request('/health')).identity;
  await raw.request('/v1/scenes',{format:'native',document:{schema_version:'0.1.0',id:'assets',revision:0,coordinates:{units:'m',up_axis:'Y',handedness:'right'},room_width_depth_height_m:[6,5,3],assets:[],instances:[],regions:[],source_oi:null}});
  const settings={endpoint,workspaceId:identity.workspace_id,sceneId:'assets'};
  const sdk=new RustSceneSession({...settings,readOnly:false}),reader=new RustSceneSession(settings);
  const env={OI_RUST_ENDPOINT:endpoint,OI_RUST_WORKSPACE_ID:identity.workspace_id,OI_RUST_SCENE_ID:'assets',OI_RUST_WRITES_ENABLED:'true'};
  const agent=connect(env),readonly=connect({...env,OI_RUST_WRITES_ENABLED:'false'}),foreign=connect({...env,OI_RUST_SCENE_ID:'elsewhere'});
  const spec=JSON.parse(await readFile('src/lib/rust-table-example.json','utf8'));
  const generate={job_id:'agent-generate',expected_scene_revision:0,scope:{kind:'insert',instance_id:'table'},request:{operation:'generate',input:{kind:'declarative',specification:spec}}};
  assert.equal((await ok(agent,'capabilities')).asset_jobs.executor_available,true);
  await bad(readonly,'job_submit',generate,'READ_ONLY');await assert.rejects(reader.submitAssetJob(generate),e=>e.code==='READ_ONLY');
  await bad(agent,'job_submit',{...generate,scene_id:'elsewhere'},'INVALID_REQUEST');
  await ok(agent,'job_submit',generate);assert.deepEqual((await ok(agent,'job_submit',generate)).job.request,(await sdk.assetJob(generate.job_id)).job.request);
  await bad(agent,'job_submit',{...generate,scope:{kind:'insert',instance_id:'changed'}},'JOB_ID_REUSED');
  await bad(foreign,'job_read',{job_id:generate.job_id},'SCENE_SCOPE');await bad(foreign,'job_cancel',{job_id:generate.job_id},'SCENE_SCOPE');
  const generated=await terminal(agent,generate.job_id);assert.equal(generated.state.status,'succeeded',JSON.stringify(generated));assert.equal(generated.state.application.status,'pending');
  assert.equal((await sdk.snapshot()).scene.revision,0);
  const pin=generated.state.result.asset;
  const instance={id:'table',name:'Agent table',asset_id:pin.asset_id,asset_version:pin.version,cloud_version_id:null,parent_id:null,transform:{translation_m:[1,0,1],rotation_xyz_deg:[0,30,0]},visible:true};
  const publish={command_id:'publish-v0',expected_scene_revision:0,source:{kind:'job',job_id:generate.job_id},placement:{kind:'insert',instance}};
  await bad(readonly,'publish',publish,'READ_ONLY');await assert.rejects(reader.publishAsset(publish),e=>e.code==='READ_ONLY');
  await bad(foreign,'publish',publish,'SCENE_SCOPE');
  await ok(readonly,'publication_check',publish);assert.equal((await sdk.snapshot()).scene.revision,0);assert.equal((await sdk.assetJob(generate.job_id)).job.state.application.status,'pending');
  if(process.argv.includes('--browser')){
    const ui=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port',new URL(origin).port,'--strictPort'],{stdio:'ignore'});children.push(ui);
    for(let n=0;n<100;n++){try{if((await fetch(origin)).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
    const {chromium,expect}=await import('@playwright/test');browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||undefined,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});page=await browser.newPage();
    await page.goto(origin+'/?runtime=rust&endpoint='+encodeURIComponent(endpoint)+'&scene=assets');await page.getByRole('button',{name:'Connect',exact:true}).click();await expect(page.getByTestId('rust-revision')).toHaveText('Revision 0');
  }
  const receipt=await ok(agent,'publish',publish);assert.deepEqual(await ok(agent,'publish',publish),receipt);
  assert.equal((await sdk.snapshot()).scene.revision,1);
  const original=await ok(agent,'specification',pin);assert.deepEqual(original,{...spec,operations:spec.operations.map(operation=>({...operation,axis_labels:false}))});
  if(page){const {expect}=await import('@playwright/test');await expect(page.getByTestId('rust-revision')).toHaveText('Revision 1',{timeout:15000});await page.getByRole('button',{name:'Agent table',exact:true}).click();await expect(page.getByTestId('selected-asset-version')).toContainText('Agent table · v0');}
  await sdk.publishAsset({command_id:'copy',expected_scene_revision:1,source:{kind:'registered',asset:pin},placement:{kind:'insert',instance:{...instance,id:'other',name:'Other table'}}});
  const changed=structuredClone(original);changed.operations[0].size.x_mm=1600;
  const edit={job_id:'agent-edit',expected_scene_revision:2,scope:{kind:'replace',instance_ids:['table']},request:{operation:'edit',base:pin,input:{kind:'declarative',specification:changed}}};
  await sdk.submitAssetJob(edit);const edited=await terminal(agent,edit.job_id);assert.equal(edited.state.status,'succeeded',JSON.stringify(edited));assert.equal((await sdk.snapshot()).scene.revision,2);
  const editPublication={command_id:'publish-edit',expected_scene_revision:2,source:{kind:'job',job_id:edit.job_id},placement:{kind:'replace',instance_ids:['table'],base:pin}};
  await sdk.command('competing-placement',2,{operation:'set_instance_transform',instance_id:'other',transform:{...instance.transform,translation_m:[3,0,1]}});
  await bad(agent,'publish',editPublication,'REVISION_CONFLICT');assert.equal((await sdk.assetJob(edit.job_id)).job.state.application.status,'blocked');
  const reapply={...editPublication,command_id:'reviewed-edit',expected_scene_revision:3};
  await sdk.checkAssetPublication(reapply);await ok(agent,'publish',reapply);
  const after=(await sdk.snapshot()).scene;assert.equal(after.revision,4);assert.equal(after.instances.find(i=>i.id==='table').asset_version,1);assert.equal(after.instances.find(i=>i.id==='other').asset_version,0);assert.deepEqual(after.instances.find(i=>i.id==='table').transform,instance.transform);
  assert.deepEqual(await sdk.assetSpecification(pin),original);assert.equal((await ok(agent,'specification',edited.state.result.asset)).operations[0].size.x_mm,1600);
  if(page){const {expect}=await import('@playwright/test');await expect(page.getByTestId('rust-revision')).toHaveText('Revision 4',{timeout:15000});await expect(page.getByTestId('selected-asset-version')).toContainText('v1');await browser.close();browser=undefined;}
  // The real artifact verifier rejects a missing immutable file, without scene mutation.
  const model=path.join(root,'workspace',path.dirname(edited.state.result.manifest_path),'model.stl');await rename(model,model+'.held');
  const copy={command_id:'missing-file',expected_scene_revision:4,source:{kind:'registered',asset:edited.state.result.asset},placement:{kind:'insert',instance:{...instance,id:'missing',asset_version:1}}};
  try{const result=await agent('publish',copy);assert.equal(result.isError,true);assert.equal((await sdk.snapshot()).scene.revision,4);}finally{await rename(model+'.held',model);}
  // Live runtime bindings remain a service-owned publication barrier with remediation.
  await sdk.command('runtime-binding',4,{operation:'set_dependency',dependency:{id:'collision',entity_id:'table',instance_id:'table',kind:'collision',reference_id:null}});
  const revert={command_id:'blocked-revert',expected_scene_revision:5,source:{kind:'registered',asset:pin},placement:{kind:'replace',instance_ids:['table'],base:edited.state.result.asset}};
  const blocked=await bad(agent,'publish',revert,'DEPENDENCY_BLOCKED');assert(blocked.details.unresolved.length);assert.equal((await sdk.snapshot()).scene.revision,5);
  const cancel={...generate,job_id:'cancel-me',expected_scene_revision:5,scope:{kind:'insert',instance_id:'cancelled'}};
  await ok(agent,'job_submit',cancel);await bad(readonly,'job_cancel',{job_id:cancel.job_id},'READ_ONLY');await ok(agent,'job_cancel',{job_id:cancel.job_id});assert.equal((await terminal(agent,cancel.job_id)).state.status,'cancelled');
  await ok(agent,'job_submit',{...generate,job_id:'invalid-design',expected_scene_revision:5,request:{operation:'generate',input:{kind:'declarative',specification:{schema_id:'unsupported'}}}});assert.equal((await terminal(agent,'invalid-design')).state.status,'failed');assert.equal((await sdk.snapshot()).scene.revision,5);
  await stop(service);await start();const fresh=new RustClient(endpoint,identity.workspace_id);await fresh.request('/v1/saved-scenes/assets/open',{});
  await bad(agent,'job_read',{job_id:generate.job_id},'IDENTITY_MISMATCH');await assert.rejects(sdk.publishAsset(publish),e=>e.code==='IDENTITY_MISMATCH');
  const reopened=connect(env);assert.equal((await ok(reopened,'job_read',{job_id:edit.job_id})).job.state.application.status,'applied');const retried=await ok(reopened,'publish',publish);assert.deepEqual(retried.receipt,receipt.receipt);assert.equal(retried.scene_revision,4);
  console.log('PASS real agent asset loop: declarative CAD, explicit publication/preflight, selected v1 edit, unchanged v0, conflict/reapply, missing artifact, dependency block, cancellation, failure, read-only/scope, restart and durable receipt');
}finally{await browser?.close();await Promise.all(children.map(stop));await stop(service);await rm(root,{recursive:true,force:true});}
