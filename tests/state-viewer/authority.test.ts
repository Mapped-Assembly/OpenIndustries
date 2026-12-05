import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { renderScene, assetKey } from '../../src/lib/rust-scene';
import type { RustScene } from '../../src/sdk/rust';
import { loadScene } from '../../src/sdk/scene';
import { evaluateWorkspace } from '../../src/lib/workspace';

const source = JSON.parse(await readFile('scripts/fixtures/rust-scene/room-table.oi.json', 'utf8'));

test('warehouse-sized authoritative snapshots render without changing poses or inventing state', async () => {
  const workspace = await loadScene(source);
  const geometry = workspace.items[0].asset;
  const asset = {id:geometry.id, filesystem_version:0, source_digest:geometry.source.digest, project_revision:null, dimensions_xyz_m:geometry.dimensions};
  const scene: RustScene = {
    schema_version:'0.2.0', id:'warehouse', revision:17,
    coordinates:{units:'m',up_axis:'Y',handedness:'right'}, room_width_depth_height_m:[24,18,6],
    assets:[asset], source_oi:null, regions:[],
    instances:Array.from({length:1200}, (_,i)=>({id:'pallet-'+i,name:'Pallet '+i,asset_id:asset.id,asset_version:0,
      cloud_version_id:null,parent_id:null,visible:i%5!==0,
      transform:{translation_m:[i%24,0,-Math.floor(i/24)] as [number,number,number],rotation_xyz_deg:[0,0,0]}})),
  };
  const before=structuredClone(scene);
  const projected=renderScene(scene,new Map([[assetKey(asset),geometry]]));
  assert.equal(projected.workspace.items.length,1200);
  for(const [i,item] of projected.workspace.items.entries()) {
    assert.deepEqual(item.position,scene.instances[i].transform.translation_m);
    assert.equal(item.visible,scene.instances[i].visible);
  }
  assert.deepEqual(scene,before);
  const legacy:RustScene={...scene,schema_version:'0.1.0',source_oi:source,
    assets:[{...asset,filesystem_version:undefined}],
    instances:scene.instances.map(instance=>({...instance,asset_version:undefined}))};
  assert.equal(renderScene(legacy).workspace.items.length,1200);
  assert.throws(()=>renderScene(scene),/Exact geometry not loaded/);
});

test('OI rejects authored motion instead of manufacturing physical progress', async () => {
  const workspace=await loadScene(source);
  const animation={duration:3,loop:false,tracks:[{id:'motion',instanceId:workspace.items[0].id,keys:[{id:'key',time:0,position:[9,9,9] as [number,number,number],rotation:[0,0,0] as [number,number,number]}]}]};
  assert.throws(()=>evaluateWorkspace(workspace.items,animation,1),/FormaRust runtime/);
  assert.deepEqual(evaluateWorkspace(workspace.items,workspace.animation,999)[0].position,workspace.items[0].position);
});

test('MCP exposes only Rust forwarding and fails closed without an authority', async () => {
  const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>!key.startsWith('OI_')&&!key.startsWith('ASTRA_')));
  const child=spawn(process.execPath,['server/openindustries-mcp.mjs'],{env,stdio:['pipe','pipe','pipe']});
  const lines=createInterface({input:child.stdout});
  let sequence=0;
  const call=(method:string,params?:unknown):Promise<any>=>new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error('MCP timed out')),10000);
    lines.once('line',line=>{clearTimeout(timer);resolve(JSON.parse(line).result);});
    child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:++sequence,method,params})+'\n');
  });
  try {
    const listed=await call('tools/list');
    assert(listed.tools.length>0);
    assert(listed.tools.every((t:{name:string})=>t.name.startsWith('openindustries.rust_')));
    const retired=await call('tools/call',{name:'openindustries.game_start',arguments:{}});
    assert.equal(retired.isError,true);assert.equal(retired.structuredContent.error.code,'UNKNOWN_TOOL');
    const snapshot=await call('tools/call',{name:'openindustries.rust_scene_snapshot',arguments:{}});
    assert.equal(snapshot.isError,true);assert.equal(snapshot.structuredContent.error.code,'NOT_CONFIGURED');
  } finally {lines.close();child.kill();}
});
