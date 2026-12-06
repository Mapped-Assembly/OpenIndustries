/** Prove passive persistent workspace use from an extracted, offline installation. */
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {mkdtemp,mkdir,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {chromium,expect} from '@playwright/test';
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
 const specification={schema_id:'forma.solid-asset/1',operations:[{shape:'box',operation:'add',size:{x_mm:300,y_mm:180,z_mm:80},center:{x_mm:0,y_mm:0,z_mm:40}}]};
 await scene.submitAssetJob({job_id:'workspace-native',expected_scene_revision:0,scope:{kind:'insert',instance_id:'part'},request:{operation:'generate',input:{kind:'declarative',specification}}});
 let job;for(let n=0;n<600;n++){job=(await scene.assetJob('workspace-native')).job;if(!['queued','running'].includes(job.state.status))break;await pause(200);}assert.equal(job.state.status,'succeeded',JSON.stringify(job));
 const pin=job.state.result.asset;
 await scene.publishAsset({command_id:'insert',expected_scene_revision:0,source:{kind:'job',job_id:'workspace-native'},placement:{kind:'insert',instance:{id:'part',name:'Native workpiece',asset_id:pin.asset_id,asset_version:pin.version,cloud_version_id:null,parent_id:null,transform:{translation_m:[0,0,0],rotation_xyz_deg:[0,0,0]},visible:true}}});
 await page.getByRole('button',{name:'Native workpiece',exact:true}).click({timeout:15000});
 await page.getByRole('button',{name:'Edit mode',exact:true}).click();await page.getByLabel('X position',{exact:true}).fill('2.5');await page.getByRole('button',{name:'Apply',exact:true}).click();
 await expect(page.getByTestId('rust-revision')).toHaveText('Revision 2');
 await page.getByRole('button',{name:'Save scene',exact:true}).click();await expect(page.getByRole('status').filter({hasText:'Saved revision 2'})).toContainText('Saved revision 2');
 // A persisted test association must survive reopening; startup must not claim its machine.
 await scene.command('guard',2,{operation:'set_dependency',dependency:{id:'runtime-part',entity_id:'part',instance_id:'part',kind:'runtime',reference_id:null,runtime_owner:{machine_id:'unstarted',epoch:'previous-boot'}}});
 await scene.save(3);const before=(await scene.snapshot()).scene;
 await stop();await assert.rejects(raw.request('/health'));await assert.rejects(fetch(new URL(first.url).origin));
 const stopped=JSON.parse(execFileSync(executable,['status','--workspace',project],{cwd:work,env,encoding:'utf8'}));assert.equal(stopped.status,'stopped');
 await start();assert.equal(info.identity.workspace_id,first.identity.workspace_id);assert.notEqual(info.identity.session_id,first.identity.session_id);assert.equal(info.machine_runtime,null);
 const reopened=new RustSceneSession({endpoint:info.endpoint,workspaceId:info.identity.workspace_id,sceneId:info.scene_id,readOnly:false});
 assert.deepEqual((await reopened.snapshot()).scene,before);
 await page.goto(info.url);await expect(page.getByTestId('rust-revision')).toHaveText('Revision 3',{timeout:15000});
 await page.getByRole('button',{name:'Native workpiece',exact:true}).click();await expect(page.getByLabel('X position',{exact:true})).toHaveValue('2.5');
 await expect(page.getByTestId('runtime-freshness')).toContainText('Not live');
 await page.screenshot({path:path.join(evidence,'02-reopened.png'),fullPage:true});
 assert.deepEqual(errors,[]);await stop();
 const saved=path.join(project,'.forma/scenes',Buffer.from(info.scene_id).toString('hex')+'.json');await writeFile(saved,'{invalid saved scene');
 assert.throws(()=>execFileSync(executable,['start','--workspace',project,'--no-browser'],{cwd:work,env,stdio:'pipe',timeout:45000}));
 assert.equal(await readFile(saved,'utf8'),'{invalid saved scene');
 await writeFile(path.join(evidence,'result.json'),JSON.stringify({passed:true,versions:JSON.parse(await readFile(path.join(bundle,'manifest.json'),'utf8')),empty_start:true,automatic_connection:true,native_authoring:true,duplicate_start:true,exact_reopen:true,old_guard_retained:true,no_machine_started:true,corruption_preserved:true,shutdown_verified:true,scene:before},null,2));
 console.log('PASS installed workspace: passive empty start, native authoring, duplicate detection, automatic dashboard, UI edit/save, exact restart, guard retention and corruption rejection');
}catch(error){if(page){await page.screenshot({path:path.join(evidence,'failure.png'),fullPage:true}).catch(()=>{});await writeFile(path.join(evidence,'failure.txt'),await page.locator('body').innerText().catch(()=>''));}throw error;}
finally{await browser?.close();await stop();await rm(work,{recursive:true,force:true});}
