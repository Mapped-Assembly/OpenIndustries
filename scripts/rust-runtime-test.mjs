/** Real Rust scene + installed OpenForma execution; dashboard is an independent observer. */
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {mkdtemp,readFile,writeFile,mkdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {RustClient,RustSceneSession} from '../dist-sdk/rust.js';
import {OpenFormaClient} from '../dist-sdk/openforma.js';
import {bindSceneMachine,BoundMachineSession,validateMachineBinding} from '../dist-sdk/rust-runtime.js';
const binary=process.env.FORMA_SERVICE_BIN,python=process.env.FORMA_OPENFORMA_PYTHON,controlBin=process.env.OPENFORMA_CONTROL;
if(!binary||!python||!controlBin)throw new Error('Set FORMA_SERVICE_BIN, FORMA_OPENFORMA_PYTHON and OPENFORMA_CONTROL. Build SDK first.');
process.env.FORMA_RUNTIME_ADAPTER_TOKEN=randomBytes(32).toString('hex');
const root=await mkdtemp(path.join(tmpdir(),'oi-runtime-authority-')),evidence=process.env.OI_EVIDENCE_DIR??'test-results/rust-runtime';
await mkdir(evidence,{recursive:true});
const origin='http://127.0.0.1:'+Number(process.env.OI_TEST_PORT??5192),children=[];
let rust,host,browser,bound,pump,page,pumping=false,port=0;
const pause=ms=>new Promise(r=>setTimeout(r,ms));
/** Launch an existing host and await its structured readiness line. */
async function launch(command,args){
  const child=spawn(command,args,{cwd:root,env:{...process.env,PYTHONPATH:''},stdio:['ignore','pipe','pipe']});children.push(child);let logs='';child.stderr.on('data',s=>logs=(logs+s).slice(-8000));
  const lines=createInterface({input:child.stdout});let timer;
  try{const [line]=await Promise.race([once(lines,'line'),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Host startup timeout '+logs)),20000);child.once('error',reject);child.once('exit',()=>reject(new Error('Host exited '+logs)));})]);return {child,endpoint:JSON.parse(line).endpoint};}finally{clearTimeout(timer);lines.close();}
}
/** Stop a test-owned process and await termination. */
async function stop(child){if(child?.exitCode===null&&child.signalCode===null){const done=once(child,'exit');child.kill('SIGTERM');await done;}}
/** Explicit test-agent heartbeats; the SDK and dashboard never start a timer for control. */
function keepAlive(){pumping=true;pump=(async()=>{while(pumping){await bound.command({op:'heartbeat'});await pause(60);}})();}
async function stopHeartbeats(){pumping=false;await pump;pump=undefined;}
try{
  const machines=JSON.parse(await readFile('tests/sdk/fixtures/openforma-machines.json','utf8'));
  machines[0].definition.axes[0].joint.axis=[1,0,0];
  const machineFile=path.join(root,'machine.json');await writeFile(machineFile,JSON.stringify(machines[0]));
  const service=await launch(binary,['serve','--port','0','--allow-origin',origin,'--data-dir',path.join(root,'store'),'--asset-workspace',path.join(root,'assets'),'--openforma-python',python]);rust=service.child;
  process.env.FORMA_SCENE_ENDPOINT=service.endpoint;
  const started=await launch(controlBin,['--host','127.0.0.1','--port','0','--machine-package',machineFile]);host=started.child;const endpoint=started.endpoint;port=Number(new URL(endpoint).port);
  const raw=new RustClient(service.endpoint),identity=(await raw.request('/health')).identity;
  await raw.request('/v1/scenes',{format:'native',document:{schema_version:'0.1.0',id:'runtime',revision:0,coordinates:{units:'m',up_axis:'Y',handedness:'right'},room_width_depth_height_m:[1.2,1.2,1],assets:[],instances:[],regions:[],source_oi:null}});
  const scene=new RustSceneSession({endpoint:service.endpoint,workspaceId:identity.workspace_id,sceneId:'runtime',readOnly:false});
  const specification={schema_id:'forma.solid-asset/1',operations:[{shape:'box',operation:'add',size:{x_mm:300,y_mm:150,z_mm:80},center:{x_mm:0,y_mm:0,z_mm:40}}]};
  await scene.submitAssetJob({job_id:'stage',expected_scene_revision:0,scope:{kind:'insert',instance_id:'stage'},request:{operation:'generate',input:{kind:'declarative',specification}}});
  let job;for(let n=0;n<450;n++){job=(await scene.assetJob('stage')).job;if(!['queued','running'].includes(job.state.status))break;await pause(200);}assert.equal(job.state.status,'succeeded',JSON.stringify(job));
  const pin=job.state.result.asset,instance={id:'stage',name:'Declared linear stage',asset_id:pin.asset_id,asset_version:pin.version,cloud_version_id:null,parent_id:null,transform:{translation_m:[0,0,0],rotation_xyz_deg:[0,0,0]},visible:true};
  await scene.publishAsset({command_id:'insert',expected_scene_revision:0,source:{kind:'job',job_id:'stage'},placement:{kind:'insert',instance}});
  const changed=structuredClone(specification);changed.operations[0].size.x_mm=400;
  await scene.submitAssetJob({job_id:'edit-stage',expected_scene_revision:1,scope:{kind:'replace',instance_ids:['stage']},request:{operation:'edit',base:pin,input:{kind:'declarative',specification:changed}}});
  let edited;for(let n=0;n<450;n++){edited=(await scene.assetJob('edit-stage')).job;if(!['queued','running'].includes(edited.state.status))break;await pause(200);}assert.equal(edited.state.status,'succeeded',JSON.stringify(edited));
  const machine={endpoint,machineId:'slide'};
  const binding=await bindSceneMachine(scene,machine,{instanceId:'stage',dependencyId:'runtime-stage',commandId:'bind',expectedRevision:1,joint:{axis_id:'x',body_id:'x-body',source_up_axis:'Y'}});
  await writeFile(path.join(evidence,'binding.json'),JSON.stringify(binding,null,2));
  assert.equal((await scene.snapshot()).scene.revision,2);
  bound=new BoundMachineSession(scene,machine,binding);await bound.connect();
  await assert.rejects(new BoundMachineSession(scene,machine,{...binding,asset_version:99}).connect(),e=>e.code==='RUNTIME_BINDING');
  const clone=structuredClone((await scene.snapshot()).scene);clone.dependencies=[];assert.throws(()=>validateMachineBinding(clone,binding),e=>e.code==='RUNTIME_BINDING');
  const observed=[];
  if(process.argv.includes('--browser')){
    const ui=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port',new URL(origin).port,'--strictPort'],{env:{...process.env,OI_RUNTIME_OBSERVER_ENDPOINT:endpoint},stdio:'ignore'});children.push(ui);
    for(let n=0;n<100;n++){try{if((await fetch(origin)).ok)break;}catch{}await pause(100);}
    const {chromium,expect}=await import('@playwright/test');browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||undefined,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});page=await browser.newPage({viewport:{width:1700,height:1200}});
    page.on('request',r=>{if(r.url().includes('/api/runtime-observer/'))observed.push({method:r.method(),url:r.url()});});
    await page.goto(origin+'/?runtime=rust&endpoint='+encodeURIComponent(service.endpoint)+'&scene=runtime');await page.getByRole('button',{name:'Connect',exact:true}).click();await page.getByRole('button',{name:'Declared linear stage · v0',exact:true}).click();
    await page.getByLabel('Runtime endpoint',{exact:true}).fill(origin+'/api/runtime-observer');await page.getByLabel('Runtime binding',{exact:true}).fill(JSON.stringify(binding));await page.getByRole('button',{name:'Observe machine',exact:true}).click();await expect(page.getByTestId('runtime-freshness')).toHaveText('Live observation',{timeout:15000});assert.equal((await fetch(origin+'/api/runtime-observer/api/control/v2/machines/slide/claim',{method:'POST'})).status,405);
    await expect(page.getByTestId('runtime-state')).toContainText('DISARMED');await expect(page.getByTestId('runtime-x-measured')).toHaveText('unknown');
    await expect(page.getByTestId('runtime-motion')).toHaveAttribute('data-position','[0,0,0]');await page.screenshot({path:path.join(evidence,'01-bound-disarmed.png'),fullPage:true});
  }
  await bound.claim('explicit test agent');await bound.command({op:'arm'});
  const ack=await bound.command({op:'action',action_id:'position',parameters:{x:60}});keepAlive();
  const samples=[];let completed;
  for(let n=0;n<100;n++){const frame=await bound.stateFrame();samples.push(frame);completed=await bound.actionStatus(ack.run_id);if(completed.status!=='running')break;await pause(40);}
  assert.equal(completed.status,'completed');assert.equal(completed.feedback_source,'simulated');assert(samples.every(f=>f.telemetry.axes.x.measured===null));assert.equal((await scene.snapshot()).scene.revision,2);
  if(page){const {expect}=await import('@playwright/test');await page.getByLabel('Runtime run ID',{exact:true}).fill(ack.run_id);await expect(page.getByTestId('runtime-receipt')).toContainText('completed');await expect(page.getByTestId('runtime-x-simulated')).toHaveText('60');await expect(page.getByTestId('runtime-motion')).toHaveAttribute('data-position','[0.06,0,0]');await page.getByTestId('runtime-receipt').scrollIntoViewIfNeeded();await page.screenshot({path:path.join(evidence,'02-task-completed.png'),fullPage:true});}
  // Replacement is rejected by Rust itself while OpenForma owns execution.
  const replacement={command_id:'blocked-replace',expected_scene_revision:2,source:{kind:'job',job_id:'edit-stage'},placement:{kind:'replace',instance_ids:['stage'],base:pin}};
  let blocked;try{await scene.publishAsset(replacement);assert.fail('Replacement must be blocked');}catch(e){assert.equal(e.code,'DEPENDENCY_BLOCKED');blocked=e.details;assert(blocked.unresolved.some(d=>d.reason==='RUNTIME_ADAPTER_REQUIRED'));}
  await assert.rejects(scene.command('remove-guard',2,{operation:'remove_dependency',dependency_id:'runtime-stage'}),e=>e.code==='RUNTIME_ADAPTER_REQUIRED');
  await stopHeartbeats();const second=await bound.command({op:'action',action_id:'position',parameters:{x:-80}});await bound.cancel();const interrupted=await bound.actionStatus(second.run_id);assert.equal(interrupted.status,'interrupted');
  await bound.release();assert.equal((await bound.stateFrame()).telemetry.state,'DISARMED');assert.equal((await scene.snapshot()).scene.revision,2);
  if(page){const {expect}=await import('@playwright/test');await page.getByLabel('Runtime run ID',{exact:true}).fill(second.run_id);await expect(page.getByTestId('runtime-receipt')).toContainText('interrupted');await expect(page.getByTestId('runtime-state')).toContainText('DISARMED');await page.getByTestId('runtime-receipt').scrollIntoViewIfNeeded();await page.screenshot({path:path.join(evidence,'03-interrupted.png'),fullPage:true});}
  // Only the runtime host has the configured adapter credential; an ordinary scene client cannot detach.
  await assert.rejects(raw.request('/v1/scenes/runtime/runtime-detach',{}),e=>e.code==='RUNTIME_OWNER_REQUIRED');
  await bound.claim('detach owner');
  await assert.rejects(bound.detach(999),e=>e.code==='scene_binding_changed');
  assert.equal((await scene.snapshot()).scene.dependencies.length,1);
  const detached=await bound.detach(2);assert.equal(detached.detached,true);
  assert.equal((await scene.snapshot()).scene.revision,3);assert.equal(((await scene.snapshot()).scene.dependencies??[]).length,0);
  await assert.rejects(scene.command('undo-detach',3,{operation:'undo'}),e=>e.code==='NOTHING_TO_UNDO');
  const retired=new OpenFormaClient(machine);await retired.connect();await assert.rejects(retired.claim('try reclaim'),e=>e.code==='runtime_retired');retired.dispose();
  await scene.publishAsset({...replacement,command_id:'replace-after-detach',expected_scene_revision:3});
  assert.equal((await scene.snapshot()).scene.instances[0].asset_version,1);
  await assert.rejects(bound.command({op:'arm'}),e=>e.code==='RUNTIME_BINDING');
  if(page){const {expect}=await import('@playwright/test');await expect(page.getByRole('button',{name:'Declared linear stage · v1',exact:true})).toBeVisible({timeout:10000});await expect(page.getByTestId('runtime-motion')).toHaveCount(0);await page.screenshot({path:path.join(evidence,'04-detached-edited.png'),fullPage:true});}
  await stop(host);await assert.rejects(bound.command({op:'action',action_id:'position',parameters:{x:0}}));
  const restarted=await launch(controlBin,['--host','127.0.0.1','--port',String(port),'--machine-package',machineFile]);host=restarted.child;
  for(let n=0;n<100;n++){try{const check=new OpenFormaClient(machine);await check.connect();check.dispose();break;}catch{await pause(50);}}
  await assert.rejects(bound.stateFrame(),e=>e.code==='runtime_epoch_changed');
  if(page){const {expect}=await import('@playwright/test');await expect(page.getByTestId('runtime-freshness')).toContainText('Not live',{timeout:10000});await expect(page.getByTestId('runtime-freshness')).toContainText('Not live');await page.screenshot({path:path.join(evidence,'05-restart-rejected.png'),fullPage:true});assert(observed.length>0);assert(observed.every(r=>r.method==='GET'),'Dashboard must never acquire a lease or control the machine');}
  const restartedControl=new OpenFormaClient(machine);await restartedControl.connect();const state=await restartedControl.snapshot();assert.equal(state.state,'DISARMED');assert.equal(state.owner,null);restartedControl.dispose();
  await writeFile(path.join(evidence,'execution.json'),JSON.stringify({binding,completed,interrupted,blocked,detached,samples,scene:(await scene.snapshot()).scene,dashboardRequests:observed},null,2));
  console.log('PASS runtime ownership: persistent Rust asset guard; OpenForma lease/action/feedback/completion; passive dashboard; interruption; stale epoch rejection; no scene pose writes or auto reclaim');
}catch(error){if(page){await page.screenshot({path:path.join(evidence,'failure.png'),fullPage:true}).catch(()=>{});await writeFile(path.join(evidence,'failure.txt'),await page.locator('body').innerText().catch(()=>''));}throw error;}finally{pumping=false;await pump?.catch(()=>{});await bound?.release().catch(()=>{});bound?.dispose();await browser?.close();await Promise.all(children.map(stop));await rm(root,{recursive:true,force:true});}
