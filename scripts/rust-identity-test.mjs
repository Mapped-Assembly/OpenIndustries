// Exercise the shipped TS client against a real Rust service; no browser is required.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {RustClient,loadSceneGeometry} from '../src/lib/rust-scene.ts';
const binary=process.env.FORMA_SERVICE_BIN;
if(!binary)throw new Error('Set FORMA_SERVICE_BIN');
const root=await mkdtemp(path.join(tmpdir(),'oi-identity-'));
let child,port=0;
async function start(folder){
  child=spawn(binary,['serve','--port',String(port),'--data-dir',path.join(root,folder)],{stdio:['ignore','pipe','pipe']});
  const lines=createInterface({input:child.stdout});
  let timer;
  try {
    const [line]=await Promise.race([once(lines,'line'),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Service startup timeout')),10000);child.once('error',reject);})]);
    const endpoint=JSON.parse(line).endpoint;port=Number(new URL(endpoint).port);return endpoint;
  } finally {clearTimeout(timer);lines.close();}
}
async function stop(){if(child?.exitCode===null){const done=once(child,'exit');child.kill('SIGTERM');await done;}}
try {
  let endpoint=await start('a');
  const stale=new RustClient(endpoint);
  const before=await stale.request('/health');
  const fixture=JSON.parse(await readFile('scripts/fixtures/rust-scene/room-table.oi.json','utf8'));
  await stale.request('/v1/scenes',{format:'oi',scene_id:'same',document:fixture});
  await stale.request('/v1/scenes/same/save',{expected_scene_revision:0});
  await stop();endpoint=await start('a');
  const fresh=new RustClient(endpoint,before.identity.workspace_id);
  const after=await fresh.request('/health');
  assert.equal(after.identity.workspace_id,before.identity.workspace_id);
  assert.notEqual(after.identity.session_id,before.identity.session_id);
  await fresh.request('/v1/saved-scenes/same/open',{});
  const command={schema_version:'0.1.0',command_id:'old',scene_id:'same',expected_scene_revision:0,action:{operation:'set_instance_transform',instance_id:'table-01',transform:{translation_m:[8,0,0],rotation_xyz_deg:[0,0,0]}}};
  await assert.rejects(stale.submit(command),e=>e.code==='IDENTITY_MISMATCH');
  await assert.rejects(stale.request('/health'),e=>e.code==='IDENTITY_MISMATCH');
  assert.equal((await fresh.snapshot('same')).scene.revision,0);
  const geometryScene={id:'same',assets:[{id:'generated',filesystem_version:0,source_digest:'old-workspace'}],instances:[{asset_id:'generated',asset_version:0}]};
  const cache=new Map();
  await assert.rejects(loadSceneGeometry(stale,geometryScene,cache),e=>e.code==='IDENTITY_MISMATCH');
  assert.equal(cache.size,0);
  assert.equal(JSON.parse(new TextDecoder().decode(await fresh.binary('/v1/scenes/same'))).scene.id,'same');
  await stop();endpoint=await start('b');
  await assert.rejects(new RustClient(endpoint,before.identity.workspace_id).request('/health'),e=>e.code==='IDENTITY_MISMATCH');
  const replacement=new RustClient(endpoint);
  await replacement.request('/v1/scenes',{format:'oi',scene_id:'same',document:fixture});
  await assert.rejects(stale.submit(command),e=>e.code==='IDENTITY_MISMATCH');
  await replacement.submit({...command,command_id:'new'});
  assert.equal((await replacement.snapshot('same')).scene.revision,1);
  console.log('PASS client pins identity across same-port restart and workspace replacement; explicit reconnection succeeds');
} finally {await stop();await rm(root,{recursive:true,force:true});}
