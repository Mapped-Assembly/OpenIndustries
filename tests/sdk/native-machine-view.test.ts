import test from 'node:test';
import assert from 'node:assert/strict';
import {Box3,Vector3} from 'three';
import {createNativeView,applyNativeFrame,type NativeModel} from '../../src/lib/native-machine-view';
function fixture(count=128):{model:NativeModel;details:any}{
 const model:NativeModel={format:'forma.physics-scene',units:'mm',up_axis:'Z',handedness:'right',configuration_sha256:'a'.repeat(64),meshes:{},bodies:[],geoms:[]};
 const details:any={provenance:'simulated-ground-truth',configuration_sha256:model.configuration_sha256,bodies:[]};
 for(let i=1;i<=count;i++){
  model.bodies.push({index:i,parent:0,name:`body-${i}`});
  model.geoms.push({id:`geom-${i}`,body:i,type:6,mesh_id:'-1',position_mm:[0,0,0],quaternion:[1,0,0,0],size_mm:[457,76,16],color:[.3,.4,.5,1]});
  details.bodies.push({index:i,position_mm:[i*1000,0,900],rotation:[1,0,0,0,1,0,0,0,1]});
 }
 return {model,details};
}
test('native view preserves 128 full-size bodies including bodies without joints',()=>{
 const {model,details}=fixture(),before=JSON.stringify(model),view=createNativeView(model);applyNativeFrame(view,model,details);
 assert.equal(view.bodies.size,128);
 for(let i=1;i<=128;i++){
  const box=new Box3().setFromObject(view.bodies.get(i)!);
  assert.deepEqual(box.getSize(new Vector3()).toArray(),[914,152,32]);
  assert.deepEqual(box.getCenter(new Vector3()).toArray(),[i*1000,0,900]);
 }
 assert.equal(JSON.stringify(model),before);view.dispose();
});
test('missing late body, pin mismatch and nonrigid poses reject the entire frame',()=>{
 const {model,details}=fixture(),view=createNativeView(model);applyNativeFrame(view,model,details);
 const before=view.root.children.map(c=>c.matrix.toArray());
 for(const change of [(d:any)=>d.bodies.pop(),(d:any)=>d.configuration_sha256='b'.repeat(64),(d:any)=>d.bodies[127].rotation[0]=2]){
  const bad=structuredClone(details);bad.bodies[0].position_mm[0]=99999;change(bad);
  assert.throws(()=>applyNativeFrame(view,model,bad));assert.deepEqual(view.root.children.map(c=>c.matrix.toArray()),before);
 }
 view.dispose();
});

test('creased shading preserves hard edges and original triangle positions',()=>{
 const {model}=fixture(1);
 model.meshes.test={positions:[0,0,0,1,0,0,0,1,0,0,0,1],indices:[0,1,2,0,3,1]};
 model.geoms[0].type=7;model.geoms[0].mesh_id='test';
 const view=createNativeView(model),mesh=view.bodies.get(1)!.children[0] as import('three').Mesh;
 assert.equal(mesh.geometry.index,null);
 assert.deepEqual(Array.from(mesh.geometry.getAttribute('normal').array),[0,0,1,0,0,1,0,0,1,0,1,0,0,1,0,0,1,0]);
 assert.deepEqual(Array.from(mesh.geometry.getAttribute('position').array),[0,0,0,1,0,0,0,1,0,0,0,0,0,0,1,1,0,0]);
 view.dispose();

});
