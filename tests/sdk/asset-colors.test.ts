import assert from 'node:assert/strict';
import { test } from 'node:test';
import { authoredMesh, assetKey } from '../../src/lib/rust-scene';
import { createWorld } from '../../src/lib/world';
import { Mesh, MeshStandardMaterial } from 'three';

test('authored colors reach actual materials; omitted color is white and appearance invalidates cache', () => {
  const stl=new ArrayBuffer(134), view=new DataView(stl);
  view.setUint32(80,1,true);
  [0,0,0,1000,0,0,0,1000,0].forEach((n,i)=>view.setFloat32(96+i*4,n,true));
  const reference={id:'color-proof',filesystem_version:0,source_digest:'fixed',project_revision:null,dimensions_xyz_m:[1,1,0] as [number,number,number]};
  const red={...reference,color_rgb:[0.8,0.02,0.01] as [number,number,number]};
  const white=authoredMesh(reference,stl), colored=authoredMesh(red,stl);
  assert.deepEqual(white.parts[0].color,[1,1,1]);
  assert.deepEqual(colored.parts[0].color,red.color_rgb);
  assert.notEqual(assetKey(reference),assetKey(red));
  assert.throws(()=>authoredMesh({...red,color_rgb:[2,0,0]},stl),/Invalid asset color/);
  const uncolored={...white,parts:white.parts.map(({color,...part})=>part)};
  const world=createWorld([colored,white,uncolored],[4,4,3]);
  for(const [index,expected] of [[0,red.color_rgb],[1,[1,1,1]],[2,[1,1,1]]] as const) {
    const mesh=world.groups[index].children[0] as Mesh;
    assert.deepEqual((mesh.material as MeshStandardMaterial).color.toArray(),expected);
  }
  world.dispose();
});
