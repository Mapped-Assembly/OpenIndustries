/** Prove passive persistent workspace use from an extracted, offline installation. */
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {mkdtemp,mkdir,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {chromium,expect} from '@playwright/test';
import {movePlan} from './rust-plan-editing.mjs';
import {RustClient,RustSceneSession} from '../dist-sdk/rust.js';
const archive=process.env.FORMA_WORKSPACE_ARCHIVE;
if(!archive)throw new Error('Set FORMA_WORKSPACE_ARCHIVE');
const work=await mkdtemp(path.join(tmpdir(),'forma-installed-workspace-'));
const project=path.join(work,'project with spaces'),bundle=path.join(work,'forma-demo');
const windows=process.platform==='win32';
const executable=path.join(bundle,windows?'.forma-venv/Scripts/forma.exe':'.forma-venv/bin/forma');
const evidence=path.resolve('test-results/installed-workspace');await mkdir(evidence,{recursive:true});
const env={...process.env,PYTHONPATH:'',PIP_NO_INDEX:'1'};
let child,browser,page,info;
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
/** Invoke the public bootstrap once; subsequent starts use the installed forma command. */
async function start(first=false){
 child=spawn(first?(process.env.FORMA_PYTHON||'python'):executable,first?[path.join(bundle,'run-forma.py'),'start','--workspace',project,'--no-browser']:['start','--workspace',project,'--no-browser'],{cwd:work,env,stdio:['ignore','pipe','pipe']});
 let logs='',timer;child.stderr.on('data',s=>logs=(logs+s).slice(-12000));
 const lines=createInterface({input:child.stdout});
 try{
  const [line]=await Promise.race([once(lines,'line'),new Promise((_,reject)=>{timer=setTimeout(()=>{child.kill('SIGTERM');reject(new Error('Startup timed out '+logs));},first?600000:60000);child.once('error',reject);child.once('exit',code=>reject(new Error('Startup exit '+code+' '+logs)));})]);
  info=JSON.parse(line);assert.equal(info.status,'ready');
 }finally{clearTimeout(timer);lines.close();}
}
/** Stop the launcher without separately managing any service. */
async function stop(){if(child?.exitCode===null){const done=once(child,'exit');execFileSync(executable,['stop','--workspace',project],{cwd:work,env,timeout:60000});const [code]=await done;assert.equal(code,0);}}
try{
 execFileSync(process.env.FORMA_PYTHON||'python',['-c',"import sys,tarfile; tarfile.open(sys.argv[1]).extractall(sys.argv[2],filter='data')",path.resolve(archive),work]);
 await start(true);
 const first=info,raw=new RustClient(info.endpoint);
 const scene=new RustSceneSession({endpoint:info.endpoint,workspaceId:info.identity.workspace_id,sceneId:info.scene_id,readOnly:false});
 const empty=(await scene.snapshot()).scene;assert.deepEqual(empty.instances,[]);assert.deepEqual(empty.regions,[]);assert.equal(empty.revision,0);assert.equal(info.machine_runtime,null);
 const duplicate=JSON.parse(execFileSync(executable,['start','--workspace',project,'--no-browser'],{cwd:work,env,encoding:'utf8'}));
 assert.equal(duplicate.status,'already_running');assert.deepEqual(duplicate.identity,info.identity);
 const status=JSON.parse(execFileSync(executable,['status','--workspace',project],{cwd:work,env,encoding:'utf8'}));assert.equal(status.status,'ready');
 browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||undefined,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 page=await browser.newPage({viewport:{width:1500,height:1050}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(info.url);
 await expect(page.getByTestId('rust-revision')).toHaveText('Revision 0',{timeout:15000});
 await page.screenshot({path:path.join(evidence,'01-empty.png'),fullPage:true});
 if(process.env.FORMA_EXECUTION_TEST){
  const result=execFileSync(process.execPath,[path.resolve(process.env.FORMA_EXECUTION_TEST)],{cwd:work,env:{...env,
   FORMA_INSTALLED_BUNDLE:bundle,FORMA_BROWSER_URL:info.url,FORMA_PLAYWRIGHT_MODULE:import.meta.resolve('@playwright/test'),
   FORMA_EXECUTION_EVIDENCE:evidence},encoding:'utf8',timeout:240000});
  await writeFile(path.join(evidence,'physical-execution.json'),result);
 }
 // Use the distribution's real declarative fixture, not a test-specific geometry implementation.
 const specification=JSON.parse(await readFile(path.join(bundle,'fixtures/authoring/table.json'),'utf8'));
 const snapshot=async()=>(await scene.snapshot()).scene;
 const revision=async(n)=>expect(page.getByTestId('rust-revision')).toHaveText('Revision '+n,{timeout:30000});
 const waitJob=async(id)=>{
  for(let n=0;n<600;n++){
   const job=(await scene.assetJob(id)).job;
   if(!['queued','running'].includes(job.state.status))return job;
   await pause(200);
  }
  throw new Error('Authoring deadline exceeded: '+id);
 };
 const generate={job_id:'workspace-native',expected_scene_revision:0,scope:{kind:'insert',instance_id:'part'},request:{operation:'generate',input:{kind:'declarative',specification}}};
 await scene.submitAssetJob(generate);
 const job=await waitJob(generate.job_id);assert.equal(job.state.status,'succeeded',JSON.stringify(job));
 assert.deepEqual(await snapshot(),empty);
 assert.deepEqual((await scene.submitAssetJob(generate)).job,job);
 const pin=job.state.result.asset;
 assert.equal(pin.version,0);
 const instance={id:'part',name:'Edited table',asset_id:pin.asset_id,asset_version:0,cloud_version_id:null,parent_id:null,transform:{translation_m:[0,0,0],rotation_xyz_deg:[0,0,0]},visible:true};
 const insert={command_id:'insert',expected_scene_revision:0,source:{kind:'job',job_id:generate.job_id},placement:{kind:'insert',instance}};
 const receipt=await scene.publishAsset(insert);
 assert.deepEqual(await scene.publishAsset(insert),receipt);
 await revision(1);
 await page.getByRole('button',{name:'Edited table',exact:true}).click({timeout:15000});
 await expect(page.getByTestId('selected-asset-version')).toContainText('v0');
 await page.screenshot({path:path.join(evidence,'02-generated.png'),fullPage:true});
 const second={...instance,id:'reference',name:'Reference table',transform:{translation_m:[-2,0,0],rotation_xyz_deg:[0,0,0]}};
 const copy={command_id:'copy',expected_scene_revision:1,source:{kind:'registered',asset:pin},placement:{kind:'insert',instance:second}};
 const copyReceipt=await scene.publishAsset(copy);
 assert.deepEqual(await scene.publishAsset(copy),copyReceipt);
 await revision(2);
 assert.equal((await snapshot()).assets.length,1);
 await page.screenshot({path:path.join(evidence,'03-shared-v0.png'),fullPage:true});
 // Attach a planning zone to the unchanged reference instance. No semantic mapping
 // is invented for the generated geometry; editing the other instance is supported.
 const zone={id:'reference-zone',name:'Reference work zone',parent_id:'reference',transform:{translation_m:[0,.75,0],rotation_xyz_deg:[0,0,0]},size_xz_m:[.6,.4]};
 await scene.command('attach-reference',2,{operation:'create_region',region:zone});
 await revision(3);
 await page.getByRole('button',{name:'Edited table',exact:true}).click();
 await page.getByRole('button',{name:'Edit mode',exact:true}).click();
 await movePlan(page,instance.id,2.5,0);
 await expect(page.getByRole('button',{name:'Apply',exact:true})).toBeEnabled();
 await revision(3);
 assert.deepEqual((await snapshot()).instances.find(i=>i.id===instance.id).transform,instance.transform);
 await page.getByRole('button',{name:'Apply',exact:true}).click();
 await revision(4);
 const changed=structuredClone(specification);changed.operations[0].size.x_mm=1600;
 const edit={job_id:'edit-selected',expected_scene_revision:4,scope:{kind:'replace',instance_ids:['part']},request:{operation:'edit',base:pin,input:{kind:'declarative',specification:changed}}};
 const preEdit=await snapshot();
 await scene.submitAssetJob(edit);
 const edited=await waitJob(edit.job_id);assert.equal(edited.state.status,'succeeded',JSON.stringify(edited));
 assert.deepEqual(await snapshot(),preEdit);
 assert.equal(edited.state.result.asset.version,1);
 const replace={command_id:'replace-selected',expected_scene_revision:4,source:{kind:'job',job_id:edit.job_id},placement:{kind:'replace',instance_ids:['part'],base:pin}};
 // A competing edit advances the scene after generation, before application.
 await scene.command('competing-zone-edit',4,{operation:'set_region_bounds',region_id:zone.id,transform:zone.transform,size_xz_m:[.7,.4]});
 const conflictState=await snapshot();
 await assert.rejects(scene.publishAsset(replace),e=>e.code==='REVISION_CONFLICT');
 assert.deepEqual(await snapshot(),conflictState);
 const retry={...replace,expected_scene_revision:5};
 const applied=await scene.publishAsset(retry);
 assert.deepEqual(await scene.publishAsset(retry),applied);
 await revision(6);
 const after=await snapshot(),byId=id=>after.instances.find(i=>i.id===id);
 assert.equal(byId('part').asset_version,1);assert.equal(byId('reference').asset_version,0);
 assert.deepEqual(byId('reference'),second);
 assert.deepEqual(byId('part').transform,preEdit.instances.find(i=>i.id==='part').transform);
 assert.deepEqual(byId('part').transform.translation_m,[2.5,0,0]);
 assert.deepEqual(after.regions,conflictState.regions);
 const widths=Object.fromEntries(after.assets.map(a=>[a.filesystem_version,a.dimensions_xyz_m[0]]));
 assert.ok(Math.abs(widths[0]-1.2)<1e-8);assert.ok(Math.abs(widths[1]-1.6)<1e-8);
 // Verify native preview bytes really differ and the registered declarations retain both widths.
 const assetRoute='/v1/scenes/'+encodeURIComponent(info.scene_id)+'/assets/'+encodeURIComponent(pin.asset_id)+'/versions/';
 const oldPreview=Buffer.from(await raw.binary(assetRoute+'0/preview'));
 const newPreview=Buffer.from(await raw.binary(assetRoute+'1/preview'));
 assert.notDeepEqual(oldPreview,newPreview);
 function stlWidth(bytes){
  const triangles=bytes.readUInt32LE(80);assert.equal(bytes.length,84+50*triangles);
  let min=Infinity,max=-Infinity;
  for(let t=0;t<triangles;t++)for(let v=0;v<3;v++){
   const x=bytes.readFloatLE(84+50*t+12+12*v);min=Math.min(min,x);max=Math.max(max,x);
  }
  return max-min;
 }
 assert.ok(Math.abs(stlWidth(oldPreview)-1200)<.01);
 assert.ok(Math.abs(stlWidth(newPreview)-1600)<.01);
 await page.getByRole('button',{name:'Edited table',exact:true}).click();
 await expect(page.getByTestId('selected-asset-version')).toContainText('v1');
 await page.screenshot({path:path.join(evidence,'04-selected-v1.png'),fullPage:true});
 await page.getByRole('button',{name:'Reference table',exact:true}).click();
 await expect(page.getByTestId('selected-asset-version')).toContainText('v0');
 // Failed and cancelled jobs never publish or mutate the scene.
 const failedRequest={...generate,job_id:'invalid-declaration',expected_scene_revision:6,scope:{kind:'insert',instance_id:'invalid'},request:{operation:'generate',input:{kind:'declarative',specification:{schema_id:'unsupported',operations:[]}}}};
 await scene.submitAssetJob(failedRequest);
 const failed=await waitJob(failedRequest.job_id);assert.equal(failed.state.status,'failed');
 assert.deepEqual(await snapshot(),after);
 const cancelledRequest={...generate,job_id:'cancelled-generation',expected_scene_revision:6,scope:{kind:'insert',instance_id:'cancelled'}};
 await scene.submitAssetJob(cancelledRequest);
 const cancelled=(await scene.cancelAssetJob(cancelledRequest.job_id)).job;
 assert.equal(cancelled.state.status,'cancelled');
 assert.deepEqual((await scene.submitAssetJob(cancelledRequest)).job,cancelled);
 assert.deepEqual(await snapshot(),after);
 // The reference instance still has a child zone without semantic author mapping.
 // Attempting to replace it must fail atomically, with an actionable reason.
 const blockedRequest={...edit,job_id:'blocked-reference-edit',expected_scene_revision:6,scope:{kind:'replace',instance_ids:['reference']}};
 await scene.submitAssetJob(blockedRequest);
 const blocked=await waitJob(blockedRequest.job_id);assert.equal(blocked.state.status,'succeeded',JSON.stringify(blocked));
 const blockedPublish={command_id:'blocked-attachment',expected_scene_revision:6,source:{kind:'job',job_id:blockedRequest.job_id},placement:{kind:'replace',instance_ids:['reference'],base:pin}};
 await assert.rejects(scene.publishAsset(blockedPublish),e=>e.code==='DEPENDENCY_BLOCKED'&&e.details?.unresolved?.some(d=>d.reason==='UNDECLARED_ATTACHMENT'&&d.entity_id===zone.id));
 assert.deepEqual(await snapshot(),after);
 // Preserve the pre-existing runtime guard test without starting a machine.
 await scene.command('guard',6,{operation:'set_dependency',dependency:{id:'runtime-part',entity_id:'part',instance_id:'part',kind:'runtime',reference_id:null,runtime_owner:{machine_id:'unstarted',epoch:'previous-boot'}}});
 await revision(7);
 await page.getByRole('button',{name:'Save scene',exact:true}).click();
 await expect(page.getByRole('status').filter({hasText:'Saved revision 7'})).toContainText('Saved revision 7');
 const before=await snapshot();
 await page.screenshot({path:path.join(evidence,'05-saved.png'),fullPage:true});
 await stop();await assert.rejects(raw.request('/health'));await assert.rejects(fetch(new URL(first.url).origin));
 const stopped=JSON.parse(execFileSync(executable,['status','--workspace',project],{cwd:work,env,encoding:'utf8'}));assert.equal(stopped.status,'stopped');
 await start();assert.equal(info.identity.workspace_id,first.identity.workspace_id);assert.notEqual(info.identity.session_id,first.identity.session_id);assert.equal(info.machine_runtime,null);
 const reopened=new RustSceneSession({endpoint:info.endpoint,workspaceId:info.identity.workspace_id,sceneId:info.scene_id,readOnly:false});
 assert.deepEqual((await reopened.snapshot()).scene,before);
 const reopenedRaw=new RustClient(info.endpoint);
 // #15 diagnostics are required on the full Epic 2 acceptance path.
 if(process.env.FORMA_EPIC2_ACCEPTANCE==='1'){
  const report=await reopenedRaw.request('/v1/scenes/'+encodeURIComponent(info.scene_id)+'/artifact-status');
  assert.equal(report.scene_revision,7);
  assert.deepEqual(Object.fromEntries(report.assets.map(a=>[a.asset.version,a.status])),{0:'resolved',1:'resolved'});
  const pending=await reopenedRaw.request('/v1/jobs/'+blockedRequest.job_id+'/artifact-status');
  assert.equal(pending.artifact.status,'resolved');assert.equal(pending.job.state.application.status,'blocked');
 }
 assert.deepEqual((await reopened.submitAssetJob(cancelledRequest)).job,cancelled);
 assert.deepEqual((await reopened.publishAsset(retry)).receipt,applied.receipt);
 assert.deepEqual((await reopened.snapshot()).scene,before);
 const python=path.join(bundle,windows?'.forma-venv/Scripts/python.exe':'.forma-venv/bin/python');
 const pythonScene=JSON.parse(execFileSync(python,['-I','-c','import json,sys;from forma_client import Client;print(json.dumps(Client(sys.argv[1]).snapshot(sys.argv[2])))',info.endpoint,info.scene_id],{cwd:work,env,encoding:'utf8'}));
 assert.deepEqual(pythonScene,before);
 await page.goto(info.url);await revision(7);
 await page.getByRole('button',{name:'Edited table',exact:true}).click();
 await expect(page.getByTestId('selected-asset-version')).toContainText('v1');
 // Read the selected geometry in the metric plan after a full workspace restart.
 await page.getByRole('button',{name:'2D Plan',exact:true}).click();
 const selectedBounds=async id=>{
  const shape=page.locator(`[data-instance-id="${id}"].selected polygon`);
  await expect(shape).toBeVisible();
  return shape.evaluate(polygon=>{
   const box=polygon.getBBox();
   return {centerX:box.x+box.width/2,width:box.width};
  });
 };
 const tableBounds=await selectedBounds(instance.id);
 assert.ok(Math.abs(tableBounds.centerX-2.5)<1e-5,JSON.stringify(tableBounds));
 assert.ok(Math.abs(tableBounds.width-1.6)<1e-5,JSON.stringify(tableBounds));
 await page.getByRole('button',{name:'Reference table',exact:true}).click();
 await expect(page.getByTestId('selected-asset-version')).toContainText('v0');
 await page.getByRole('button',{name:'Zone · Reference work zone',exact:true}).click();
 const zoneBounds=await selectedBounds(zone.id);
 assert.ok(Math.abs(zoneBounds.width-.7)<1e-5,JSON.stringify(zoneBounds));
 await expect(page.getByTestId('runtime-freshness')).toContainText('Not live');
 await page.screenshot({path:path.join(evidence,'06-reopened.png'),fullPage:true});
 assert.deepEqual(errors,[]);await stop();
 const saved=path.join(project,'.forma/scenes',Buffer.from(info.scene_id).toString('hex')+'.json');await writeFile(saved,'{invalid saved scene');
 assert.throws(()=>execFileSync(executable,['start','--workspace',project,'--no-browser'],{cwd:work,env,stdio:'pipe',timeout:45000}));
 assert.equal(await readFile(saved,'utf8'),'{invalid saved scene');
 await writeFile(path.join(evidence,'result.json'),JSON.stringify({passed:true,versions:JSON.parse(await readFile(path.join(bundle,'manifest.json'),'utf8')),empty_start:true,automatic_connection:true,native_authoring:true,selected_edit:true,geometry_widths_mm:[stlWidth(oldPreview),stlWidth(newPreview)],stale_conflict:true,failed_generation:true,cancelled_generation:true,attachment_blocked:true,python_reopen:true,artifact_diagnostics:process.env.FORMA_EPIC2_ACCEPTANCE==='1',duplicate_start:true,exact_reopen:true,old_guard_retained:true,no_machine_started:true,corruption_preserved:true,shutdown_verified:true,scene:before},null,2));
 console.log('PASS installed workspace: real table, two pins, selected edit, STL dimensions, stale conflict, cancellation, attachment rejection, UI/Python restart and corruption rejection');
}catch(error){if(page){await page.screenshot({path:path.join(evidence,'failure.png'),fullPage:true}).catch(()=>{});await writeFile(path.join(evidence,'failure.txt'),await page.locator('body').innerText().catch(()=>''));}throw error;}
finally{await browser?.close();await stop();await rm(work,{recursive:true,force:true});}
