import { RustSceneSession, RustError, type RustScene } from './rust';
import { OpenFormaClient, type OpenFormaOptions, type Command, type CommandReply } from './openforma';
import { RuntimeError, type Capabilities, type ActionReceipt, type RuntimeFrame } from './runtime';

/** Explicit association, not a claim that CAD has physical or kinematic correspondence. */
export type SceneMachineBinding = {
  version: 1;
  scene_id: string;
  dependency_id: string;
  instance_id: string;
  asset_id: string;
  asset_version: number;
  machine_id: string;
  runtime_epoch: string;
  /** Explicit scalar joint for this exact whole-instance CAD body, in local Y-up coordinates. */
  joint?: {axis_id:string;body_id:string;source_up_axis:'Y'|'Z'};
};

/** One coherent articulated projection; native joint frames are parent-relative at zero. */
export type SceneAssemblyBinding = {
  version:2;scene_id:string;machine_id:string;runtime_epoch:string;
  joint_frame:'parent_zero';bodies:SceneMachineBinding[];
};
export type MachineBinding = SceneMachineBinding | SceneAssemblyBinding;

/** Normalize one body or a declared assembly without inventing bindings. */
export function bindingBodies(binding:MachineBinding):SceneMachineBinding[] {
  if(binding.version===1)return [binding];
  if(binding.version!==2||binding.joint_frame!=='parent_zero'||!Array.isArray(binding.bodies)||!binding.bodies.length||binding.bodies.length>32)
    throw new RustError('Declare 1–32 bodies with parent-zero joint frames.','RUNTIME_BINDING');
  return binding.bodies;
}

/** Check the stored scene guard and immutable asset pin without deriving runtime state. */
export function validateMachineBinding(scene: RustScene, binding: MachineBinding): void {
  if(binding.version===2){
    const bodies=bindingBodies(binding),instances=new Set<string>(),guards=new Set<string>(),axes=new Set<string>();
    for(const body of bodies){
      if(body.version!==1||body.scene_id!==binding.scene_id||body.machine_id!==binding.machine_id||body.runtime_epoch!==binding.runtime_epoch
        ||!body.joint||instances.has(body.instance_id)||guards.has(body.dependency_id)||axes.has(body.joint.axis_id))
        throw new RustError('Assembly body identities, axes and owner must be unique and consistent.','RUNTIME_BINDING');
      instances.add(body.instance_id);guards.add(body.dependency_id);axes.add(body.joint.axis_id);validateMachineBinding(scene,body);
    }
    return;
  }
  const instance = scene.instances.find(i => i.id === binding.instance_id);
  const dependency = scene.dependencies?.find(d => d.id === binding.dependency_id);
  if (binding.version !== 1 || scene.id !== binding.scene_id || !binding.runtime_epoch
    || instance?.asset_id !== binding.asset_id || instance?.asset_version !== binding.asset_version
    || !dependency || dependency.kind !== 'runtime' || dependency.instance_id !== binding.instance_id
    || dependency.entity_id !== binding.instance_id || dependency.reference_id !== null
    || (dependency.runtime_owner && (dependency.runtime_owner.machine_id !== binding.machine_id || dependency.runtime_owner.epoch !== binding.runtime_epoch)))
    throw new RustError('Runtime binding or pinned scene asset changed; review the association.', 'RUNTIME_BINDING');
}

/** Reject ambiguous frames/units and mappings to undeclared machine axes. */
export function validateJoint(joint: NonNullable<SceneMachineBinding['joint']>, caps: Capabilities, allowParent=false): void {
  const axis = caps.definition.axes.find(a=>a.axis_id===joint.axis_id);
  if (!axis?.joint || !axis.joint.body_ids.includes(joint.body_id) || (!allowParent&&axis.joint.parent_axis!==null)
      || !['Y','Z'].includes(joint.source_up_axis))
    throw new RustError('Map one declared root joint/body with an explicit source up-axis.', 'JOINT_BINDING');
}

/** Check complete native ancestry against CAD parent IDs before accepting any frame. */
export function validateBindingJoints(scene:RustScene,binding:MachineBinding,caps:Capabilities):void {
  validateMachineBinding(scene,binding);
  const bodies=bindingBodies(binding),byAxis=new Map(bodies.filter(b=>b.joint).map(b=>[b.joint!.axis_id,b]));
  for(const body of bodies){
    if(!body.joint)continue;
    validateJoint(body.joint,caps,binding.version===2);
    if(binding.version===1)continue;
    const joint=caps.definition.axes.find(a=>a.axis_id===body.joint!.axis_id)!.joint!;
    const parent=joint.parent_axis===null?null:byAxis.get(joint.parent_axis);
    const instance=scene.instances.find(i=>i.id===body.instance_id)!;
    if(joint.parent_axis!==null?(!parent||instance.parent_id!==parent.instance_id||parent.joint!.source_up_axis!==body.joint.source_up_axis)
      :bodies.some(b=>b.instance_id===instance.parent_id))
      throw new RustError('CAD parents must match the complete declared joint ancestry.','JOINT_BINDING');
  }
}

/** Register and save every assembly guard in one revision, before permitting execution. */
export async function bindSceneAssembly(scene:RustSceneSession,machine:OpenFormaOptions,request:{
  commandId:string;expectedRevision:number;jointFrame:'parent_zero';
  bodies:{instanceId:string;dependencyId:string;joint:NonNullable<SceneMachineBinding['joint']>}[];
}):Promise<SceneAssemblyBinding> {
  const control=new OpenFormaClient(machine);
  try{
    const caps=await control.connect();if(!caps.state_sync?.epoch)throw new RuntimeError('state_sync_unsupported');
    const before=(await scene.snapshot()).scene;
    const binding:SceneAssemblyBinding={version:2,scene_id:before.id,machine_id:machine.machineId,
      runtime_epoch:caps.state_sync.epoch,joint_frame:request.jointFrame,bodies:request.bodies.map(body=>{
        const instance=before.instances.find(i=>i.id===body.instanceId);
        if(!instance||!Number.isSafeInteger(instance.asset_version))throw new RustError('Bind registered body versions.','RUNTIME_BINDING');
        return {version:1,scene_id:before.id,machine_id:machine.machineId,runtime_epoch:caps.state_sync!.epoch,
          instance_id:body.instanceId,dependency_id:body.dependencyId,asset_id:instance.asset_id,
          asset_version:instance.asset_version!,joint:structuredClone(body.joint)};
      })};
    const dependencies=binding.bodies.map(body=>({id:body.dependency_id,entity_id:body.instance_id,instance_id:body.instance_id,
      kind:'runtime',reference_id:null,runtime_owner:{machine_id:binding.machine_id,epoch:binding.runtime_epoch}}));
    const candidate=structuredClone(before);candidate.dependencies=[...(candidate.dependencies??[]).filter(d=>!dependencies.some(n=>n.id===d.id)),...dependencies];
    validateBindingJoints(candidate,binding,caps);
    await scene.command(request.commandId,request.expectedRevision,{operation:'set_dependencies',dependencies});
    const guarded=(await scene.snapshot()).scene;validateBindingJoints(guarded,binding,caps);await scene.save(guarded.revision);
    return binding;
  }finally{control.dispose();}
}

/** Persist the Rust replacement guard before returning a usable machine association. */
export async function bindSceneMachine(scene: RustSceneSession, machine: OpenFormaOptions,
  request: {instanceId: string; dependencyId: string; commandId: string; expectedRevision: number; joint?:SceneMachineBinding['joint']}): Promise<SceneMachineBinding> {
  const control = new OpenFormaClient(machine);
  try {
    const caps = await control.connect();
    if (!caps.state_sync?.epoch) throw new RuntimeError('state_sync_unsupported');
    const before = (await scene.snapshot()).scene;
    const instance = before.instances.find(i => i.id === request.instanceId);
    if (!instance || !Number.isSafeInteger(instance.asset_version))
      throw new RustError('Bind an explicit registered asset version.', 'RUNTIME_BINDING');
    const binding: SceneMachineBinding = {version: 1, scene_id: before.id, dependency_id: request.dependencyId,
      instance_id: instance.id, asset_id: instance.asset_id, asset_version: instance.asset_version!,
      machine_id: machine.machineId, runtime_epoch: caps.state_sync.epoch, ...(request.joint?{joint:structuredClone(request.joint)}:{})};
    if(binding.joint)validateJoint(binding.joint, caps);
    await scene.command(request.commandId, request.expectedRevision, {operation: 'set_dependency',
      dependency: {id: binding.dependency_id, entity_id: instance.id, instance_id: instance.id, kind: 'runtime', reference_id: null, runtime_owner:{machine_id:binding.machine_id,epoch:binding.runtime_epoch}}});
    const guarded = (await scene.snapshot()).scene;
    validateMachineBinding(guarded, binding);
    await scene.save(guarded.revision);
    return binding;
  } finally { control.dispose(); }
}

/** Route commands to OpenForma only after checking the Rust binding and runtime epoch. */
export class BoundMachineSession {
  private readonly control: OpenFormaClient;
  private connected = false;
  private readonly binding: MachineBinding;
  private capabilities?:Capabilities;
  constructor(private readonly scene: RustSceneSession, machine: OpenFormaOptions, binding: MachineBinding) {
    if (machine.machineId !== binding.machine_id) throw new RuntimeError('machine_mismatch');
    this.control = new OpenFormaClient(machine);
    this.binding = structuredClone(binding);
  }
  /** Negotiate without claiming, arming or moving the machine. */
  async connect(): Promise<Capabilities> {
    this.connected = false;
    const caps = await this.control.connect();
    if (caps.state_sync?.epoch !== this.binding.runtime_epoch) throw new RuntimeError('runtime_epoch_changed');
    this.capabilities=caps;
    await this.checkScene();
    this.connected = true;
    return caps;
  }
  /** Acquire OpenForma ownership explicitly; no takeover or heartbeat timers. */
  async claim(owner: string): Promise<void> { await this.checkScene(); await this.stateFrame(); await this.control.claim(owner); }
  /** Only OpenForma feedback is returned; commands never synthesize observations. */
  async stateFrame(): Promise<RuntimeFrame> {
    if (!this.connected) throw new RuntimeError('negotiate_first');
    const frame = await this.control.stateFrame();
    if (frame.epoch !== this.binding.runtime_epoch) throw new RuntimeError('runtime_epoch_changed');
    return frame;
  }
  /** Arm/action require a valid live scene association. Stop/release remain available on scene failure. */
  async command(command: Command): Promise<CommandReply> {
    await this.stateFrame();
    if (command.op === 'arm' || command.op === 'action') await this.checkScene();
    return this.control.command(command);
  }
  /** Completion and interruption come solely from the upstream action receipt. */
  async actionStatus(runId: string): Promise<ActionReceipt> { await this.stateFrame(); return this.control.actionStatus(runId); }
  /** Hold the owned machine; a failed stop remains an error, never inferred success. */
  async cancel(): Promise<CommandReply> { return this.control.cancel(); }
  /** Release the runtime lease. The persistent Rust guard deliberately remains in place. */
  async release(): Promise<void> { await this.control.release(); }
  /** Fence the owned runtime before durable guard removal; failure requires explicit reconciliation. */
  async detach(expectedRevision:number): Promise<unknown> {
    await this.checkScene(); await this.stateFrame();
    const context=await this.scene.ownerContext(expectedRevision);
    const pins=bindingBodies(this.binding).map(body=>({dependency_id:body.dependency_id,instance_id:body.instance_id,asset_id:body.asset_id,asset_version:body.asset_version}));
    return this.control.detachScene({...context,expected_scene_revision:expectedRevision,...pins[0],
      ...(pins.length>1?{additional_bindings:pins.slice(1)}:{}),runtime_epoch:this.binding.runtime_epoch});
  }
  /** Dispose local I/O only; explicitly release before disposal. */
  dispose(): void { this.control.dispose(); }
  /** Fail closed on scene disconnect, replacement, or changed immutable pin. */
  private async checkScene(): Promise<void> {
    const snapshot=(await this.scene.snapshot()).scene;validateMachineBinding(snapshot,this.binding);
    if(this.capabilities)validateBindingJoints(snapshot,this.binding,this.capabilities);
  }
}
