import * as THREE from 'three';
import {toCreasedNormals} from 'three/examples/jsm/utils/BufferGeometryUtils.js';

import type {PhysicsModel} from '@forma/runtime';
export type NativeModel = PhysicsModel;
export type NativeView = {root:THREE.Group;bodies:Map<number,THREE.Group>;dispose:()=>void};
const finite=(v:unknown,n:number):v is number[]=>Array.isArray(v)&&v.length===n&&v.every(Number.isFinite);
const check=(ok:unknown,message:string):void=>{if(!ok)throw new Error(message);};

/** Preserve OF geometry in its native millimetre/Z-up frame; never generate CAD substitutes. */
export function createNativeView(model:NativeModel):NativeView {
 check(model.format==='forma.physics-scene'&&model.units==='mm'&&model.up_axis==='Z'&&model.handedness==='right','Unsupported native frame');
 check(typeof model.configuration_sha256==='string'&&/^[a-f0-9]{64}$/.test(model.configuration_sha256),'Missing native configuration pin');
 const root=new THREE.Group(),bodies=new Map<number,THREE.Group>(),geometries=new Set<THREE.BufferGeometry>(),materials=new Set<THREE.Material>();
 const dispose=()=>{geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());};
 try {
  for(const body of model.bodies){
   check(Number.isSafeInteger(body.index)&&body.index>0&&!bodies.has(body.index),'Duplicate or invalid native body');
   const group=new THREE.Group();group.name=body.name;group.matrixAutoUpdate=false;bodies.set(body.index,group);root.add(group);
  }
  for(const body of model.bodies)check(body.parent===0||bodies.has(body.parent),'Missing native parent');
  const meshes=new Map<string,THREE.BufferGeometry>();
  for(const [id,mesh] of Object.entries(model.meshes)){
   check(mesh.positions.length%3===0&&mesh.positions.every(Number.isFinite)&&mesh.indices.length%3===0&&mesh.indices.every(i=>Number.isSafeInteger(i)&&i>=0&&i<mesh.positions.length/3),'Invalid native mesh');
   let g=new THREE.BufferGeometry();geometries.add(g);g.setAttribute('position',new THREE.Float32BufferAttribute(mesh.positions,3));g.setIndex(mesh.indices);
   // Smooth curved walls without averaging normals across cap/side hard edges.
   const shaded=toCreasedNormals(g,Math.PI/4);geometries.add(shaded);g=shaded;
   meshes.set(id,g);
  }
  const ids=new Set<string>();
  for(const geom of model.geoms){
   check(!ids.has(geom.id)&&finite(geom.position_mm,3)&&finite(geom.quaternion,4)&&finite(geom.size_mm,3)&&finite(geom.color,4),'Invalid native geometry');ids.add(geom.id);
   check(Math.abs(geom.quaternion.reduce((s,v)=>s+v*v,0)-1)<1e-5,'Invalid geometry rotation');
   const s=geom.size_mm;let g:THREE.BufferGeometry|undefined;
   if(geom.type===7)g=meshes.get(geom.mesh_id);
   else if(geom.type===6)g=new THREE.BoxGeometry(s[0]*2,s[1]*2,s[2]*2);
   else if(geom.type===5){g=new THREE.CylinderGeometry(s[0],s[0],s[1]*2,48);g.rotateX(Math.PI/2);}
   else if(geom.type===3){g=new THREE.CapsuleGeometry(s[0],s[1]*2,12,32);g.rotateX(Math.PI/2);}
   else if(geom.type===2)g=new THREE.SphereGeometry(s[0],32,24);
   else if(geom.type===4){g=new THREE.SphereGeometry(1,32,24);g.scale(...s as [number,number,number]);}
   else if(geom.type===0){check(s[0]>0&&s[1]>0,'Infinite native planes require explicit display extents');g=new THREE.PlaneGeometry(s[0]*2,s[1]*2);}
   check(g,`Unsupported or missing native geometry ${geom.id} (${geom.type})`);geometries.add(g!);
   const parent=geom.body===0?root:bodies.get(geom.body);check(parent,'Missing geometry body');
   const color=new THREE.Color().setRGB(geom.color[0],geom.color[1],geom.color[2],THREE.SRGBColorSpace);
   const material=new THREE.MeshStandardMaterial({color,roughness:.65,metalness:.1,transparent:geom.color[3]<1,opacity:geom.color[3],side:THREE.DoubleSide});materials.add(material);
   const mesh=new THREE.Mesh(g,material);mesh.name=geom.id;mesh.position.fromArray(geom.position_mm);const q=geom.quaternion;mesh.quaternion.set(q[1],q[2],q[3],q[0]);parent!.add(mesh);
  }
  return {root,bodies,dispose};
 } catch(error){dispose();throw error;}
}

/** Apply a complete observed native snapshot atomically, including unactuated payloads. */
export function applyNativeFrame(view:NativeView,model:NativeModel,details:any):void {
 check(details?.provenance==='simulated-ground-truth'&&details.configuration_sha256===model.configuration_sha256,'Native model/observation pin differs');
 check(Array.isArray(details.bodies),'Missing native body observations');
 const matrices=new Map<number,THREE.Matrix4>();
 for(const body of details.bodies){
  check(view.bodies.has(body.index)&&!matrices.has(body.index)&&finite(body.position_mm,3)&&finite(body.rotation,9),'Invalid or duplicate observed body');
  const p=body.position_mm,r=body.rotation;
  const m=new THREE.Matrix4().set(r[0],r[1],r[2],p[0],r[3],r[4],r[5],p[1],r[6],r[7],r[8],p[2],0,0,0,1);
  const rotation=new THREE.Matrix3().setFromMatrix4(m),identity=rotation.clone().transpose().multiply(rotation);
  check(Math.abs(rotation.determinant()-1)<1e-5&&identity.elements.every((v,i)=>Math.abs(v-(i%4===0?1:0))<1e-5),'Observed rotation is not rigid');
  matrices.set(body.index,m);
 }
 check(matrices.size===view.bodies.size,'Incomplete native snapshot');
 for(const [index,m] of matrices)view.bodies.get(index)!.matrix.copy(m);
 view.root.updateMatrixWorld(true);
}
