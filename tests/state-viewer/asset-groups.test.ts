import assert from 'node:assert/strict';
import {test} from 'node:test';
import {sceneAssetCards} from '../../src/lib/rust-items';
import type {RustScene,RustInstance} from '../../src/sdk/rust';

/** Create an observed instance with an exact version pin. */
function instance(id:string,version=1):RustInstance {
  return {id,name:id,asset_id:'pallet',asset_version:version,cloud_version_id:null,parent_id:null,
    transform:{translation_m:[0,0,0],rotation_xyz_deg:[0,0,0]},visible:true};
}
test('asset cards group repeated references without merging versions or inventing assemblies',()=>{
  const scene:RustScene={schema_version:'0.1.0',id:'groups',revision:0,
    coordinates:{units:'m',up_axis:'Y',handedness:'right'},room_width_depth_height_m:[10,10,3],
    assets:[],regions:[],source_oi:null,instances:[instance('a'),instance('b'),instance('c',2),instance('d')],
    items:[{id:'assembly',name:'Authored assembly',instance_ids:['d']}]};
  const before=JSON.stringify(scene);
  const cards=sceneAssetCards(scene,new Map([['a','Pallet']]));
  assert.equal(cards.length,3);
  assert.equal(cards[0].assembly,true);
  assert.deepEqual(cards[1].instanceIds,['a','b']);
  assert.equal(cards[1].name,'Pallet');
  assert.equal(cards[1].assembly,false);
  assert.deepEqual(cards[2].instanceIds,['c']);
  assert.equal(JSON.stringify(scene),before);
});
