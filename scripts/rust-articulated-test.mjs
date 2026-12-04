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
import {bindSceneAssembly,BoundMachineSession,validateMachineBinding} from '../dist-sdk/rust-runtime.js';
const binary=process.env.FORMA_SERVICE_BIN,python=process.env.FORMA_OPENFORMA_PYTHON,controlBin=process.env.OPENFORMA_CONTROL;
if(!binary||!python||!controlBin)throw new Error('Set FORMA_SERVICE_BIN, FORMA_OPENFORMA_PYTHON and OPENFORMA_CONTROL. Build SDK first.');
process.env.FORMA_RUNTIME_ADAPTER_TOKEN=randomBytes(32).toString('hex');
const root=await mkdtemp(path.join(tmpdir(),'oi-articulated-')),evidence=process.env.OI_EVIDENCE_DIR??'test-results/rust-articulated';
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

/** Await actual native authoring completion. */
async function authored(scene,id){
 for(let n=0;n<450;n++){const job=(await scene.assetJob(id)).job;if(!['queued','running'].includes(job.state.status)){assert.equal(job.state.status,'succeeded',JSON.stringify(job));return job.state.result.asset;}await pause(200);}
 throw new Error('Native authoring timed out');
}
/** Declarative geometry extends from the joint origin in positive X. */
function link(length,width){return {schema_id:'forma.solid-asset/1',operations:[{shape:'box',operation:'add',size:{x_mm:length,y_mm:width,z_mm:40},center:{x_mm:length/2,y_mm:0,z_mm:0}}]};}
try{
 const machineFile=path.join(root,'machine.json');await writeFile(machineFile,await readFile('tests/sdk/fixtures/articulated-machine.json'));
 const service=await launch(binary,['serve','--port','0','--allow-origin',origin,'--data-dir',path.join(root,'store'),'--asset-workspace',path.join(root,'assets'),'--openforma-python',python]);rust=service.child;
 process.env.FORMA_SCENE_ENDPOINT=service.endpoint;
 const started=await launch(controlBin,['--host','127.0.0.1','--port','0','--machine-package',machineFile]);host=started.child;const endpoint=started.endpoint;port=Number(new URL(endpoint).port);
 const raw=new RustClient(service.endpoint),identity=(await raw.request('/health')).identity;
 await raw.request('/v1/scenes',{format:'native',document:{schema_version:'0.1.0',id:'articulated',revision:0,coordinates:{units:'m',up_axis:'Y',handedness:'right'},room_width_depth_height_m:[1.2,1.2,1],assets:[],instances:[],regions:[],source_oi:null}});
 const scene=new RustSceneSession({endpoint:service.endpoint,workspaceId:identity.workspace_id,sceneId:'articulated',readOnly:false});
 const pins={};let revision=0;
 for(const [id,length,width,parent,translation] of [['upper',250,70,null,[-.15,.15,0]],['forearm',200,45,'upper',[.25,0,0]]]){
  await scene.submitAssetJob({job_id:id,expected_scene_revision:revision,scope:{kind:'insert',instance_id:id},request:{operation:'generate',input:{kind:'declarative',specification:link(length,width)}}});
  const pin=await authored(scene,id);pins[id]=pin;
  await scene.publishAsset({command_id:'insert-'+id,expected_scene_revision:revision,source:{kind:'job',job_id:id},placement:{kind:'insert',instance:{id,name:id,asset_id:pin.asset_id,asset_version:pin.version,cloud_version_id:null,parent_id:parent,transform:{translation_m:translation,rotation_xyz_deg:[0,0,0]},visible:true}}});revision++;
 }
 const rest=structuredClone((await scene.snapshot()).scene.instances.map(i=>i.transform));
 const machine={endpoint,machineId:'arm'},declarations=[['upper','shoulder'],['forearm','elbow']].map(([id,axis])=>({instanceId:id,dependencyId:'runtime-'+id,joint:{axis_id:axis,body_id:id,source_up_axis:'Y'}}));
 const binding=await bindSceneAssembly(scene,machine,{commandId:'bind',expectedRevision:2,jointFrame:'parent_zero',bodies:declarations});
 bound=new BoundMachineSession(scene,machine,binding);await bound.connect();
 assert.equal((await scene.snapshot()).scene.revision,3);
 const observed=[];
 if(process.argv.includes('--browser')){
  const ui=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port',new URL(origin).port,'--strictPort'],{env:{...process.env,OI_RUNTIME_OBSERVER_ENDPOINT:endpoint},stdio:'ignore'});children.push(ui);
  for(let n=0;n<100;n++){try{if((await fetch(origin)).ok)break;}catch{}await pause(100);}
  const {chromium,expect}=await import('@playwright/test');browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||undefined,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});page=await browser.newPage({viewport:{width:1700,height:1200}});
  page.on('request',r=>{if(r.url().includes('/api/runtime-observer/'))observed.push({method:r.method(),url:r.url()});});
  await page.goto(origin+'/?runtime=rust&endpoint='+encodeURIComponent(service.endpoint)+'&scene=articulated');await page.getByRole('button',{name:'Connect',exact:true}).click();
  await page.getByRole('button',{name:'forearm · v0',exact:true}).click();
  await page.getByLabel('Runtime endpoint',{exact:true}).fill(origin+'/api/runtime-observer');await page.getByLabel('Runtime binding',{exact:true}).fill(JSON.stringify(binding));await page.getByRole('button',{name:'Observe machine',exact:true}).click();await expect(page.getByTestId('runtime-freshness')).toHaveText('Live observation',{timeout:15000});
  await expect(page.getByTestId('runtime-motion')).toBeVisible();await page.screenshot({path:path.join(evidence,'01-articulated-bound.png'),fullPage:true});
 }
 /** Execute through the declared action and check an independent world-coordinate oracle. */
 async function execute(parameters,expectedRevision,image){
  await bound.claim('articulated test agent');await bound.command({op:'arm'});
  const ack=await bound.command({op:'action',action_id:'position',parameters});keepAlive();
  const samples=[];let receipt;
  for(let n=0;n<150;n++){samples.push(await bound.stateFrame());receipt=await bound.actionStatus(ack.run_id);if(receipt.status!=='running')break;await pause(40);}
  assert.equal(receipt.status,'completed');assert.equal(receipt.feedback_source,'simulated');
  assert(samples.every(f=>Object.values(f.telemetry.axes).every(a=>a.measured===null)));
  const saved=(await scene.snapshot()).scene;assert.equal(saved.revision,expectedRevision);assert.deepEqual(saved.instances.map(i=>i.transform),rest);
  if(page){const {expect}=await import('@playwright/test');await page.getByLabel('Runtime run ID',{exact:true}).fill(ack.run_id);await expect(page.getByTestId('runtime-receipt')).toContainText('completed');
   for(const [axis,value] of Object.entries(parameters))await expect(page.getByTestId('runtime-'+axis+'-simulated')).toHaveText(String(value));
   const angle=parameters.shoulder*Math.PI/180,expected=[-.15+.25*Math.cos(angle),.15,-.25*Math.sin(angle)];
   await expect.poll(async()=>{const actual=JSON.parse(await page.getByTestId('runtime-motion').getAttribute('data-world-positions'));return Math.max(...actual.forearm.map((v,i)=>Math.abs(v-expected[i])));}).toBeLessThan(1e-8);
   await page.getByTestId('runtime-receipt').scrollIntoViewIfNeeded();await page.screenshot({path:path.join(evidence,image),fullPage:true});
  }
  await stopHeartbeats();return {receipt,samples};
 }
 const first=await execute({shoulder:60,elbow:-30},3,'02-first-execution.png');
 await bound.release();
 // Produce the edit while guarded, but Rust must reject publication until retirement.
 await scene.submitAssetJob({job_id:'edit-forearm',expected_scene_revision:3,scope:{kind:'replace',instance_ids:['forearm']},request:{operation:'edit',base:pins.forearm,input:{kind:'declarative',specification:link(280,60)}}});
 const editedPin=await authored(scene,'edit-forearm');
 const replacement={command_id:'blocked-replace',expected_scene_revision:3,source:{kind:'job',job_id:'edit-forearm'},placement:{kind:'replace',instance_ids:['forearm'],base:pins.forearm}};
 await assert.rejects(scene.publishAsset(replacement),e=>e.code==='DEPENDENCY_BLOCKED');
 // Authoring may outlast a lease: explicitly acquire a new owner before retirement.
 const partial=new BoundMachineSession(scene,machine,binding.bodies[0]);await partial.connect();await partial.claim('partial detach test');
 await assert.rejects(partial.detach(3),e=>e.code==='scene_binding_changed');
 assert.equal((await partial.stateFrame()).telemetry.state,'DISARMED');await partial.release();partial.dispose();
 await bound.claim('assembly detach owner');
 await assert.rejects(bound.detach(999),e=>e.code==='scene_binding_changed');
 assert.equal((await scene.snapshot()).scene.dependencies.length,2);
 const detached=await bound.detach(3);assert.equal(detached.detached,true);assert.equal((await scene.snapshot()).scene.revision,4);assert.equal(((await scene.snapshot()).scene.dependencies??[]).length,0);
 await assert.rejects(scene.command('undo-retirement',4,{operation:'undo'}),e=>e.code==='NOTHING_TO_UNDO');
 await scene.publishAsset({...replacement,command_id:'publish-edited',expected_scene_revision:4});
 let snapshot=(await scene.snapshot()).scene;assert.equal(snapshot.instances.find(i=>i.id==='forearm').asset_version,1);assert.equal(snapshot.instances.find(i=>i.id==='upper').asset_version,0);
 if(page){const {expect}=await import('@playwright/test');await expect(page.getByRole('button',{name:'forearm · v1',exact:true})).toBeVisible({timeout:10000});await expect(page.getByTestId('runtime-motion')).toHaveCount(0);await page.screenshot({path:path.join(evidence,'03-detached-edited.png'),fullPage:true});await page.getByRole('button',{name:'Stop observing',exact:true}).click();await page.getByLabel('Runtime run ID',{exact:true}).fill('');}
 await stop(host);
 const restarted=await launch(controlBin,['--host','127.0.0.1','--port',String(port),'--machine-package',machineFile]);host=restarted.child;
 for(let n=0;n<100;n++){const check=new OpenFormaClient(machine);try{await check.connect();break;}catch(error){if(n===99)throw error;await pause(50);}finally{check.dispose();}}
 await assert.rejects(bound.stateFrame(),e=>e.code==='runtime_epoch_changed');bound.dispose();
 const rebound=await bindSceneAssembly(scene,machine,{commandId:'rebind',expectedRevision:5,jointFrame:'parent_zero',bodies:declarations});
 assert.notEqual(rebound.runtime_epoch,binding.runtime_epoch);assert.equal(rebound.bodies[1].asset_version,editedPin.version);
 bound=new BoundMachineSession(scene,machine,rebound);await bound.connect();assert.equal((await bound.stateFrame()).telemetry.state,'DISARMED');
 if(page){const {expect}=await import('@playwright/test');await expect(page.getByTestId('rust-revision')).toHaveText('Revision 6',{timeout:10000});await page.getByLabel('Runtime binding',{exact:true}).fill(JSON.stringify(rebound));await page.getByRole('button',{name:'Observe machine',exact:true}).click();await expect(page.getByTestId('runtime-freshness')).toHaveText('Live observation',{timeout:15000});}
 const second=await execute({shoulder:-30,elbow:60},6,'04-edited-rebound-executed.png');
 await bound.release();snapshot=(await scene.snapshot()).scene;
 if(page){assert(observed.length>0);assert(observed.every(r=>r.method==='GET'));}
 await writeFile(path.join(evidence,'execution.json'),JSON.stringify({binding,rebound,first,second,detached,scene:snapshot,dashboardRequests:observed},null,2));
 console.log('PASS articulated loop: native CAD, two declared joints, one feedback frame, atomic detach, selected edit v1, fresh-epoch rebind, second completion, no scene pose writes');
}catch(error){if(page){await page.screenshot({path:path.join(evidence,'failure.png'),fullPage:true}).catch(()=>{});await writeFile(path.join(evidence,'failure.txt'),await page.locator('body').innerText().catch(()=>''));}throw error;}finally{pumping=false;await pump?.catch(()=>{});await bound?.release().catch(()=>{});bound?.dispose();await browser?.close();await Promise.all(children.map(stop));await rm(root,{recursive:true,force:true});}
