import {Euler, Matrix4, Quaternion, Vector3} from 'three';
import type {RustScene} from '../sdk/rust';
import {validateBindingJoints, bindingBodies, type MachineBinding} from '../sdk/rust-runtime';
import {mapJointObservations,type RuntimeFrame,type Capabilities} from '../sdk/runtime';

export type RuntimeObservation = {binding:MachineBinding;frame:RuntimeFrame;capabilities:Capabilities;fresh:boolean};

/** Project sampled joint feedback onto an explicit CAD body; never mutate saved scene/layout. */
export function observedJointScene(scene:RustScene, observation:RuntimeObservation):RustScene {
  const {binding,frame,capabilities}=observation;
  validateBindingJoints(scene,binding,capabilities);
  if(frame.epoch!==binding.runtime_epoch)throw new Error('Runtime epoch differs');
  const result=structuredClone(scene);
  for(const body of bindingBodies(binding)){
  if(!body.joint)continue;
  const joint=body.joint;
  const axis=frame.telemetry.axes[joint.axis_id];
  const limit=capabilities.definition.axes.find(a=>a.axis_id===joint.axis_id)!;
  const value=frame.telemetry.backend==='virtual'?axis?.simulated:axis?.measured;
  if(value==null||!Number.isFinite(value)||axis.unit!==limit.unit||value<limit.minimum||value>limit.maximum)
    throw new Error('Joint feedback is unknown, incompatible or outside declared limits');
  const mapped=mapJointObservations(capabilities,frame.telemetry,[{axisId:joint.axis_id,entityId:body.instance_id}],
    {source:frame.telemetry.backend==='virtual'?'simulated':'measured',sourceUpAxis:joint.source_up_axis})[0];
  const instance=result.instances.find(i=>i.id===body.instance_id)!;
  const pose=instance.transform;
  const matrix=new Matrix4().compose(new Vector3(...pose.translation_m),new Quaternion().setFromEuler(new Euler(...pose.rotation_xyz_deg.map(v=>v*Math.PI/180) as [number,number,number],'XYZ')),new Vector3(1,1,1));
  const motion=new Matrix4();
  const direction=new Vector3(...mapped.axis),pivot=new Vector3(...mapped.originM);
  if(mapped.kind==='prismatic')motion.multiply(new Matrix4().makeTranslation(direction.multiplyScalar(mapped.value!)));
  else motion.multiply(new Matrix4().makeTranslation(pivot)).multiply(new Matrix4().makeRotationAxis(direction,mapped.value!)).multiply(new Matrix4().makeTranslation(pivot.negate()));
  // Assembly metadata is in the parent zero frame; legacy single-body mappings stay body-local.
  if(binding.version===2)matrix.premultiply(motion);else matrix.multiply(motion);
  const position=new Vector3(),quaternion=new Quaternion(),scale=new Vector3();matrix.decompose(position,quaternion,scale);
  const rotation=new Euler().setFromQuaternion(quaternion,'XYZ');
  instance.transform={translation_m:position.toArray(),rotation_xyz_deg:[rotation.x,rotation.y,rotation.z].map(v=>v*180/Math.PI) as [number,number,number]};
  }
  return result;
}
