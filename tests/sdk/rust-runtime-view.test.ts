import assert from 'node:assert/strict';
import {test} from 'node:test';
import {observedJointScene,type RuntimeObservation} from '../../src/lib/rust-runtime-view';
import {parseCapabilities,parseTelemetry} from '../../src/sdk/runtime';
import type {RustScene} from '../../src/sdk/rust';

/** Independent numeric fixture uses a rotated parent and nonzero rotary pivot. */
function fixture(rotary=false):{scene:RustScene;observation:RuntimeObservation} {
  const unit=rotary?'degree':'mm';
  const caps=parseCapabilities({protocol_version:2,definition:{format:'forma.control-definition',version:1,machine_id:'machine',backend:'virtual',timing:{heartbeat_ms:100,lease_ms:300,link_loss_ms:600},axes:[{axis_id:'axis',unit,minimum:-180,maximum:180,joint:{joint_id:'joint',kind:rotary?'revolute':'prismatic',axis:rotary?[0,1,0]:[1,0,0],origin_mm:rotary?[100,0,0]:[0,0,0],sign:1,parent_axis:null,body_ids:['body']}}]},machine_package:null},'machine');
  const telemetry=parseTelemetry({protocol_version:2,machine_id:'machine',backend:'virtual',state:'ARMED',ack_seq:1,uptime_ms:1,axes:{axis:{unit,commanded:170,target:170,simulated:rotary?90:60,measured:null}}},caps);
  const scene:RustScene={schema_version:'0.3.0',id:'scene',revision:7,coordinates:{units:'m',up_axis:'Y',handedness:'right'},room_width_depth_height_m:[2,2,2],assets:[],source_oi:null,regions:[],instances:[{id:'instance',name:'body',asset_id:'asset',asset_version:0,cloud_version_id:null,parent_id:null,visible:true,transform:{translation_m:[1,0,0],rotation_xyz_deg:[0,90,0]}}],dependencies:[{id:'guard',entity_id:'instance',instance_id:'instance',kind:'runtime',reference_id:null,runtime_owner:{machine_id:'machine',epoch:'boot'}}]};
  return {scene,observation:{binding:{version:1,scene_id:'scene',dependency_id:'guard',instance_id:'instance',asset_id:'asset',asset_version:0,machine_id:'machine',runtime_epoch:'boot',joint:{axis_id:'axis',body_id:'body',source_up_axis:'Y'}},frame:{epoch:'boot',revision:1,telemetry,events:[]},capabilities:caps,fresh:true}};
}

test('observed translation composes with authored rotation; never uses commanded targets or mutates layout',()=>{
 const {scene,observation}=fixture();const before=JSON.stringify(scene),result=observedJointScene(scene,observation);
 const position=result.instances[0].transform.translation_m;assert(Math.abs(position[0]-1)<1e-12);assert(Math.abs(position[2]+.06)<1e-12);
 assert.equal(JSON.stringify(scene),before);assert.equal(result.revision,7);
});
test('rotary pivot and Z-up conversion follow the declared runtime joint',()=>{
 const {scene,observation}=fixture(true);scene.instances[0].transform.rotation_xyz_deg=[0,0,0];
 const position=observedJointScene(scene,observation).instances[0].transform.translation_m;
 assert(Math.abs(position[0]-1.1)<1e-12);assert(Math.abs(position[2]-.1)<1e-12);
 observation.binding.joint!.source_up_axis='Z';const converted=observedJointScene(scene,observation).instances[0].transform.translation_m;
 assert(Math.abs(converted[1]-.1)<1e-12);
});
test('unknown/out-of-range feedback, wrong body, changed epoch and removed guards fail closed',()=>{
 for(const mutate of [
  (o:RuntimeObservation)=>{o.frame.telemetry.axes.axis.simulated=null;},
  (o:RuntimeObservation)=>{o.frame.telemetry.axes.axis.simulated=200;},
  (o:RuntimeObservation)=>{o.binding.joint!.body_id='invented';},
  (o:RuntimeObservation)=>{o.frame.epoch='new';},
 ]){const {scene,observation}=fixture();mutate(observation);assert.throws(()=>observedJointScene(scene,observation));}
 const {scene,observation}=fixture();scene.dependencies=[];assert.throws(()=>observedJointScene(scene,observation));
});
