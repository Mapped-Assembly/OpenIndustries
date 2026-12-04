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

/** Check the stored scene guard and immutable asset pin without deriving runtime state. */
export function validateMachineBinding(scene: RustScene, binding: SceneMachineBinding): void {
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
export function validateJoint(joint: NonNullable<SceneMachineBinding['joint']>, caps: Capabilities): void {
  const axis = caps.definition.axes.find(a=>a.axis_id===joint.axis_id);
  if (!axis?.joint || !axis.joint.body_ids.includes(joint.body_id) || axis.joint.parent_axis!==null
      || !['Y','Z'].includes(joint.source_up_axis))
    throw new RustError('Map one declared root joint/body with an explicit source up-axis.', 'JOINT_BINDING');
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
  private readonly binding: SceneMachineBinding;
  constructor(private readonly scene: RustSceneSession, machine: OpenFormaOptions, binding: SceneMachineBinding) {
    if (machine.machineId !== binding.machine_id) throw new RuntimeError('machine_mismatch');
    this.control = new OpenFormaClient(machine);
    this.binding = structuredClone(binding);
  }
  /** Negotiate without claiming, arming or moving the machine. */
  async connect(): Promise<Capabilities> {
    this.connected = false;
    const caps = await this.control.connect();
    if (caps.state_sync?.epoch !== this.binding.runtime_epoch) throw new RuntimeError('runtime_epoch_changed');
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
    return this.control.detachScene({...context,expected_scene_revision:expectedRevision,
      dependency_id:this.binding.dependency_id,instance_id:this.binding.instance_id,
      asset_id:this.binding.asset_id,asset_version:this.binding.asset_version,runtime_epoch:this.binding.runtime_epoch});
  }
  /** Dispose local I/O only; explicitly release before disposal. */
  dispose(): void { this.control.dispose(); }
  /** Fail closed on scene disconnect, replacement, or changed immutable pin. */
  private async checkScene(): Promise<void> { validateMachineBinding((await this.scene.snapshot()).scene, this.binding); }
}
