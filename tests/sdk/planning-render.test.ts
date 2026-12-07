import assert from 'node:assert/strict';
import test from 'node:test';
import { Box3, BoxGeometry, HemisphereLight, DirectionalLight, Mesh, PerspectiveCamera, Raycaster, Vector3 } from 'three';
import { renderScene, type RustScene } from '../../src/lib/rust-scene';
import { createWorld } from '../../src/lib/world';
import { fitPerspectiveBounds } from '../../src/lib/camera-fit';

test('planning regions have unit normals and can be picked from either side', () => {
  const scene: RustScene = {schema_version:'0.2.0',id:'regions',revision:0,
    coordinates:{units:'m',up_axis:'Y',handedness:'right'},room_width_depth_height_m:[30,20,6],
    assets:[],instances:[],source_oi:null,regions:[{id:'zone',name:'Zone',parent_id:null,
      transform:{translation_m:[0,0,0],rotation_xyz_deg:[0,0,0]},size_xz_m:[8,5]}]};
  const original=JSON.stringify(scene);
  const {workspace}=renderScene(scene);
  const world=createWorld(workspace.items.map(i=>i.asset),workspace.room,-1,-1,undefined,'lite');
  try {
    const mesh=world.groups[0].children[0] as Mesh;
    const geometry=mesh.geometry;
    const normals=geometry.getAttribute('normal');
    for(let i=0;i<normals.count;i++) assert.equal(new Vector3().fromBufferAttribute(normals,i).length(),1);
    mesh.updateMatrixWorld(true);
    for(const side of [-1,1]) {
      const hits=new Raycaster(new Vector3(.4,side*2,.3),new Vector3(0,-side,0)).intersectObject(mesh);
      assert.equal(hits.length,1,'one visible face from each side, without coincident front faces');
      assert.equal(hits[0].face!.normal.y,side);
    }
    const lights=world.scene.children.filter(o=>o instanceof HemisphereLight||o instanceof DirectionalLight);
    assert.equal(lights.length,2);
    for(const profile of ['detailed','lite'] as const) {
      world.setProfile(profile);
      for(const light of lights) assert.equal(light.intensity,profile==='lite'?1:3);
      assert.strictEqual(mesh.geometry,geometry);
    }
    assert.equal(JSON.stringify(scene),original);
  } finally {world.dispose();}
});

test('overview fits transformed and tall bounds in portrait and landscape viewports', () => {
  const object=new Mesh(new BoxGeometry(30,6.15,20));
  object.position.set(42,8,-17);object.rotation.set(.2,.7,.1);object.updateMatrixWorld(true);
  const boxes=[new Box3(new Vector3(-15,-.15,-10),new Vector3(15,6,10)),
    new Box3().setFromObject(object),new Box3(new Vector3(-1,-3,-2),new Vector3(2,60,3))];
  for(const bounds of boxes) for(const aspect of [.5,1,1280/620,3]) {
    const camera=new PerspectiveCamera(45,aspect,.01,1000);
    const center=fitPerspectiveBounds(camera,bounds,new Vector3(27,22.5,18));
    assert.deepEqual(center.toArray(),bounds.getCenter(new Vector3()).toArray());
    for(const x of [bounds.min.x,bounds.max.x]) for(const y of [bounds.min.y,bounds.max.y]) for(const z of [bounds.min.z,bounds.max.z]) {
      const projected=new Vector3(x,y,z).project(camera);
      assert.ok(Math.abs(projected.x)<=1/1.1+1e-9 && Math.abs(projected.y)<=1/1.1+1e-9,JSON.stringify({aspect,projected}));
      assert.ok(projected.z>-1 && projected.z<1);
    }
  }
  object.geometry.dispose();
});
