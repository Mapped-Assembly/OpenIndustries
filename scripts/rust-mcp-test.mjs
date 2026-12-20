/** Built SDK and actual stdio MCP share a real Rust scene; no mocked authority. */
import assert from 'node:assert/strict';
import Ajv from 'ajv';
import {rustTools} from '../server/mcp-rust-contract.mjs';
const outputValidators=new Map(rustTools.map(tool=>[tool.name,new Ajv().compile(tool.outputSchema)]));
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {mkdtemp,readFile,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {RustClient,RustSceneSession} from '../dist-sdk/rust.js';
const binary=process.env.FORMA_SERVICE_BIN;
if(!binary)throw new Error('Set FORMA_SERVICE_BIN and run npm run build:sdk first.');
const root=await mkdtemp(path.join(tmpdir(),'oi-rust-mcp-'));
let service,port=0,browser,page;const processes=[];
const browserMode=process.argv.includes('--browser');
const uiPort=Number(process.env.OI_TEST_PORT??5188),origin=`http://127.0.0.1:${uiPort}`;
/** Start the actual authority at the same address across restarts. */
async function start(folder='store'){
  service=spawn(binary,['serve','--port',String(port),'--allow-origin',origin,'--data-dir',path.join(root,folder)],{stdio:['ignore','pipe','pipe']});
  let logs='';service.stderr.on('data',s=>logs+=s);
  const lines=createInterface({input:service.stdout});let timer;
  try{const [line]=await Promise.race([once(lines,'line'),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Rust readiness timeout '+logs)),10000);service.once('error',reject);})]);const endpoint=JSON.parse(line).endpoint;port=Number(new URL(endpoint).port);return endpoint;}
  finally{clearTimeout(timer);lines.close();}
}
/** Release a test child without leaving an occupied port behind. */
async function stop(child){if(child?.exitCode===null){const done=once(child,'exit');child.kill('SIGTERM');await done;}}
/** Keep a real MCP process alive so session identity is tested across service restarts. */
function mcp(settings){
  const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>!key.startsWith('OI_')&&!key.startsWith('ASTRA_')));
  const child=spawn(process.execPath,['server/openindustries-mcp.mjs'],{env:{...env,OI_ROOT:root,...settings},stdio:['pipe','pipe','pipe']});processes.push(child);
  let id=0,logs='';const pending=new Map();child.stderr.on('data',s=>logs+=s);
  const lines=createInterface({input:child.stdout});lines.on('line',line=>{const reply=JSON.parse(line);const waiter=pending.get(reply.id);if(waiter){pending.delete(reply.id);waiter.resolve(reply);}});
  child.on('exit',()=>{for(const waiter of pending.values())waiter.reject(new Error('MCP exited '+logs));pending.clear();});
  return async(method,params)=>{const key=++id;let timer;try{return await new Promise((resolve,reject)=>{timer=setTimeout(()=>{pending.delete(key);reject(new Error('MCP timeout '+logs));},20000);pending.set(key,{resolve,reject});child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:key,method,params})+'\n');});}finally{clearTimeout(timer);}};
}
/** Invoke the public namespaced tool and keep structured errors intact. */
async function call(rpc,name,args={}){const reply=await rpc('tools/call',{name:'openindustries.rust_scene_'+name,arguments:args});assert.equal(reply.error,undefined);if(!reply.result.isError){const validate=outputValidators.get('astra.rust_scene_'+name);assert(validate(reply.result.structuredContent),JSON.stringify(validate.errors));}return reply.result;}
/** Assert a tool failure does not masquerade as a successful local operation. */
function failure(result,code){assert.equal(result.isError,true,JSON.stringify(result));assert.equal(result.structuredContent.error.code,code,JSON.stringify(result));}
try{
  const endpoint=await start();const setup=new RustClient(endpoint);
  const health=await setup.request('/health');const workspaceId=health.identity.workspace_id;
  const fixture=JSON.parse(await readFile('scripts/fixtures/rust-scene/room-table.oi.json','utf8'));
  await setup.request('/v1/scenes',{format:'oi',scene_id:'shared',document:fixture});
  if(browserMode){
    const ui=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port',String(uiPort),'--strictPort'],{stdio:'ignore'});processes.push(ui);
    for(let n=0;n<100;n++){try{if((await fetch(origin)).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
    const {chromium,expect}=await import('@playwright/test');
    browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||undefined,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
    page=await browser.newPage();
    await page.goto(origin+'/?runtime=rust&endpoint='+encodeURIComponent(endpoint)+'&scene=shared');
    await page.getByRole('button',{name:'Connect',exact:true}).click();
    await page.getByRole('button',{name:'Lab workbench',exact:true}).click();
    await page.getByRole('button',{name:'2D Plan',exact:true}).click();
    await expect(page.getByTestId('rust-revision')).toHaveText('Revision 0');
  }
  const options={endpoint,workspaceId,sceneId:'shared'};
  const sdk=new RustSceneSession({...options,readOnly:false});
  const readonly=new RustSceneSession(options);
  const env={OI_RUST_ENDPOINT:endpoint,OI_RUST_WORKSPACE_ID:workspaceId,OI_RUST_SCENE_ID:'shared',OI_RUST_WRITES_ENABLED:'true'};
  const agent=mcp(env),reader=mcp({...env,OI_RUST_WRITES_ENABLED:'false'});
  const listed=await agent('tools/list');assert(listed.result.tools.some(t=>t.name==='openindustries.rust_scene_command'));
  assert.equal((await call(agent,'snapshot')).structuredContent.scene.revision,0);
  assert.equal((await call(agent,'capabilities')).structuredContent.capabilities.edits_enabled,true);
  assert(listed.result.tools.some(t=>t.name==='openindustries.rust_motion_discover'));
  const motion=await reader('tools/call',{name:'openindustries.rust_motion_discover',arguments:{}});
  assert.equal(motion.result.structuredContent.native_motion.owner,'OpenForma MachineRuntime');
  assert.equal((await call(agent,'snapshot')).structuredContent.scene.revision,0);
  const action={operation:'set_instance_transform',instance_id:'table-01',transform:{translation_m:[4,0,1],rotation_xyz_deg:[0,30,0]}};
  const command={command_id:'agent-move',expected_scene_revision:0,action};
  failure(await call(reader,'command',command),'READ_ONLY');
  failure(await call(reader,'save',{expected_scene_revision:0}),'READ_ONLY');
  await assert.rejects(readonly.command('disabled',0,action),e=>e.code==='READ_ONLY');
  failure(await call(agent,'command',{...command,expected_scene_revision:-1}),'INVALID_REQUEST');
  failure(await call(agent,'snapshot',{scene_id:'other'}),'INVALID_REQUEST');
  failure(await call(mcp({}),'snapshot'),'NOT_CONFIGURED');
  failure(await call(mcp({...env,OI_RUST_WORKSPACE_ID:'wrong'}),'snapshot'),'IDENTITY_MISMATCH');
  const receipt=await call(agent,'command',command);assert.equal(receipt.isError,undefined,JSON.stringify(receipt));
  assert.deepEqual(await call(agent,'command',command),receipt);
  async function checkPlacement(revision,x){
    const {expect}=await import('@playwright/test');
    await expect(page.getByTestId('rust-revision')).toHaveText('Revision '+revision,{timeout:10000});
    const footprint=page.locator('[data-instance-id="table-01"].selected polygon');
    await expect(footprint).toBeVisible();
    const center=await footprint.evaluate(p=>{const b=p.getBBox();return b.x+b.width/2;});
    expect(center).toBeCloseTo(x,5);
  }
  if(page)await checkPlacement(1,4);
  const seen=await sdk.snapshot();assert.equal(seen.scene.revision,1);assert.deepEqual(seen.scene.instances[0].transform,action.transform);
  failure(await call(agent,'command',{...command,command_id:'stale'}),'REVISION_CONFLICT');
  await sdk.command('sdk-move',1,{...action,transform:{...action.transform,translation_m:[3,0,1]}});
  assert.equal((await call(agent,'snapshot')).structuredContent.scene.revision,2);
  if(page){await checkPlacement(2,3);await browser.close();browser=undefined;}
  failure(await call(agent,'save',{expected_scene_revision:1}),'REVISION_CONFLICT');
  assert.equal((await call(agent,'save',{expected_scene_revision:2})).isError,undefined);
  await stop(service);
  failure(await call(agent,'snapshot'),'UNAVAILABLE');
  await start();const reopened=new RustClient(endpoint,workspaceId);await reopened.request('/v1/saved-scenes/shared/open',{});
  failure(await call(agent,'snapshot'),'IDENTITY_MISMATCH');
  failure(await call(agent,'command',{...command,command_id:'after-restart',expected_scene_revision:2}),'IDENTITY_MISMATCH');
  await assert.rejects(sdk.snapshot(),e=>e.code==='IDENTITY_MISMATCH');
  const fresh=mcp(env);assert.equal((await call(fresh,'snapshot')).structuredContent.scene.revision,2);
  await stop(service);await start('replacement');
  failure(await call(mcp(env),'snapshot'),'IDENTITY_MISMATCH');
  assert.deepEqual((await readdir(root)).sort(),['replacement','store']);
  console.log('PASS built SDK + stdio MCP: shared edits, receipts, conflicts, save/reopen, read-only, scope, unavailable service, restart/replacement identity and no local fallback');
}finally{await browser?.close();await Promise.all(processes.map(stop));await stop(service);await rm(root,{recursive:true,force:true});}
