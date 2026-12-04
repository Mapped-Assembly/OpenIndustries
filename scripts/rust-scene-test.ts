import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Vector3} from 'three';
import {renderScene,worldMatrix,moveInPlan,resizeHandle,resizeInPlan,type RustScene} from '../src/lib/rust-scene';
const source=JSON.parse(readFileSync('scripts/fixtures/rust-scene/room-table.oi.json','utf8'));
const scene:RustScene={schema_version:'0.1.0',id:'fixture',revision:0,coordinates:{units:'m',up_axis:'Y',handedness:'right'},
  room_width_depth_height_m:source.room,assets:source.assets.map((a:any)=>({id:a.id,source_digest:a.source.digest,project_revision:a.projectRevision??null,dimensions_xyz_m:a.dimensions})),
  instances:source.instances.map((i:any)=>({id:i.id,name:i.name,asset_id:i.assetId,cloud_version_id:null,parent_id:null,
    transform:{translation_m:i.position,rotation_xyz_deg:i.rotation},visible:i.visible})),
  regions:[{id:'zone',name:'Attached region',parent_id:'table-01',transform:{translation_m:[1,.9,0],rotation_xyz_deg:[0,0,0]},size_xz_m:[.6,.4]}],source_oi:source};
const original=JSON.stringify(scene);
const projection=renderScene(scene);
assert.equal(projection.workspace.items.length,2);
assert.deepEqual(projection.targets,[{kind:'instance',id:'table-01'},{kind:'region',id:'zone'}]);
const regionWorld=new Vector3().setFromMatrixPosition(worldMatrix(scene,'zone'));
assert.ok(Math.abs(regionWorld.x-(2+Math.cos(Math.PI/6)))<1e-10);
assert.ok(Math.abs(regionWorld.y-.9)<1e-10);
assert.ok(Math.abs(regionWorld.z-.5)<1e-10);
const corner=resizeHandle(scene,'zone')!;
assert.deepEqual(resizeInPlan(scene,'zone',...corner),[.6,.4]);
const moved=moveInPlan(scene,{kind:'region',id:'zone'},3,2);
const point=new Vector3(...moved.translation_m).applyMatrix4(worldMatrix(scene,'table-01'));
assert.ok(point.distanceTo(new Vector3(3,.9,2))<1e-10);
assert.equal(JSON.stringify(scene),original,'render adapter never mutates authoritative snapshot');
const invalid=structuredClone(scene);invalid.assets[0].source_digest='different';
assert.throws(()=>renderScene(invalid),/does not match/);
const cycle=structuredClone(scene);cycle.instances[0].parent_id='zone';
assert.throws(()=>renderScene(cycle),/cycle/);
const missing=structuredClone(scene);(missing.source_oi as any).bundledAssets=[];
assert.throws(()=>renderScene(missing),/unavailable/);
const updated=structuredClone(scene);updated.instances[0].transform.translation_m=[4,0,2];
assert.deepEqual(renderScene(updated).workspace.items[0].position,[4,0,2],'current state overrides source archive placement');
const edge=structuredClone(scene);edge.regions[0].transform.rotation_xyz_deg=[90,0,0];
assert.equal(resizeHandle(edge,'zone'),null);
assert.throws(()=>resizeInPlan(edge,'zone',0,0),/edge-on/);
console.log('PASS Rust renderer adapter, authoritative poses, parent frames, resize inversion, missing geometry and cycle rejection.');
