/** Portable control-v2 contracts. Runtime feedback is distinct from authored animation. */
export type Vector3 = [number, number, number];
export type FeedbackSource = 'commanded' | 'simulated' | 'measured';
export type Axis = { axis_id: string; unit: 'mm' | 'degree'; minimum: number; maximum: number;
  joint?: { joint_id: string; kind: 'prismatic' | 'revolute'; axis: Vector3; origin_mm: Vector3;
    sign: 1 | -1; parent_axis: string | null; body_ids: string[] } | null };
export type Action = { action_id: string; parameters: Record<string, { unit: string; minimum: number; maximum: number }> };
export type Capabilities = { protocol_version: 2; state_sync?: { format: 'forma.control-state'; version: 1; full_snapshot: true; epoch: string }; definition: { format: 'forma.control-definition'; version: 1; machine_id: string; backend: 'virtual' | 'physical';
  axes: Axis[]; timing: { heartbeat_ms: number; lease_ms: number; link_loss_ms: number } };
  machine_package: { format: 'forma.machine-package'; version: 1; actions: Action[] } | null };
export type Telemetry = { protocol_version: 2; machine_id: string; backend: 'virtual' | 'physical'; state: string;
  ack_seq: number | null; uptime_ms: number; axes: Record<string, { unit: 'mm' | 'degree';
    commanded: number | null; simulated: number | null; measured: number | null; target: number | null }>;
  [key: string]: unknown };
export type ActionReceipt = { run_id: string; action_id: string;
  status: 'running' | 'completed' | 'interrupted' | 'failed' | 'timed_out';
  reason: string | null; feedback_source: 'simulated' | 'measured'; evidence: unknown; [key: string]: unknown };

/** A transport or contract failure, preserving the server's reason without inventing success. */
export class RuntimeError extends Error {
  constructor(public readonly code: string, message = code, public readonly status?: number) {
    super(message); this.name = 'RuntimeError';
  }
}
/** Validate data crossing the transport boundary. */
export function requireRuntime(condition: unknown, code: string): asserts condition {
  if (!condition) throw new RuntimeError(code);
}
/** Require a non-array JSON object. */
export function object(value: unknown): Record<string, any> {
  requireRuntime(value !== null && typeof value === 'object' && !Array.isArray(value), 'invalid_response');
  return value as Record<string, any>;
}
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const text = (s: unknown): s is string => typeof s === 'string' && s.length > 0;
const vector = (v: unknown): v is Vector3 => Array.isArray(v) && v.length === 3 && v.every(finite);
/** Validate the supported subset and retain additional server metadata. */
export function parseCapabilities(value: unknown, machineId: string): Capabilities {
  const c = object(value), d = object(c.definition);
  requireRuntime(c.protocol_version === 2, 'unsupported_protocol');
  requireRuntime(d.format === 'forma.control-definition' && d.version === 1, 'unsupported_definition');
  requireRuntime(d.machine_id === machineId && ['virtual', 'physical'].includes(d.backend), 'machine_mismatch');
  requireRuntime(Array.isArray(d.axes) && d.axes.length > 0, 'invalid_axes');
  const ids = new Set<string>(), joints = new Set<string>(), bodies = new Set<string>();
  for (const a of d.axes) {
    object(a);
    requireRuntime(text(a.axis_id) && !ids.has(a.axis_id) && ['mm', 'degree'].includes(a.unit)
      && finite(a.minimum) && finite(a.maximum) && a.minimum < a.maximum, 'invalid_axes');
    ids.add(a.axis_id);
    if (a.joint != null) {
      const j = object(a.joint);
      requireRuntime(text(j.joint_id) && !joints.has(j.joint_id) && vector(j.axis) && vector(j.origin_mm)
        && Math.abs(j.axis.reduce((n: number, x: number) => n + x*x, 0) - 1) < 1e-6
        && (j.sign === 1 || j.sign === -1) && (j.parent_axis === null || text(j.parent_axis))
        && j.kind === (a.unit === 'mm' ? 'prismatic' : 'revolute')
        && Array.isArray(j.body_ids) && j.body_ids.length > 0, 'invalid_joint');
      joints.add(j.joint_id);
      for (const id of j.body_ids) { requireRuntime(text(id) && !bodies.has(id), 'invalid_joint'); bodies.add(id); }
    }
  }
  for (const a of d.axes) {
    const seen = new Set([a.axis_id]); let parent = a.joint?.parent_axis;
    while (parent != null) {
      const next = d.axes.find((v: Axis) => v.axis_id === parent);
      requireRuntime(next?.joint && !seen.has(parent), 'invalid_joint_parent');
      seen.add(parent); parent = next.joint.parent_axis;
    }
  }
  const t = object(d.timing);
  requireRuntime(finite(t.heartbeat_ms) && t.heartbeat_ms > 0 && finite(t.lease_ms)
    && finite(t.link_loss_ms) && t.heartbeat_ms < t.lease_ms && t.lease_ms < t.link_loss_ms, 'invalid_timing');
  if (c.machine_package !== null) {
    const p = object(c.machine_package);
    requireRuntime(p.format === 'forma.machine-package' && p.version === 1, 'unsupported_package');
    requireRuntime(Array.isArray(p.actions), 'invalid_actions');
    const actions = new Set<string>();
    for (const a of p.actions) {
      object(a); requireRuntime(text(a.action_id) && !actions.has(a.action_id), 'invalid_actions'); actions.add(a.action_id);
      for (const param of Object.values(object(a.parameters))) {
        const v = object(param); requireRuntime(text(v.unit) && finite(v.minimum) && finite(v.maximum) && v.minimum <= v.maximum, 'invalid_parameters');
      }
    }
  }
  return structuredClone(c) as Capabilities;
}
/** Reject changed identities/units and impossible feedback provenance before visualization. */
export function parseTelemetry(value: unknown, caps: Capabilities): Telemetry {
  const t = object(value), axes = object(t.axes);
  requireRuntime(t.protocol_version === 2 && t.machine_id === caps.definition.machine_id
    && t.backend === caps.definition.backend, 'snapshot_mismatch');
  requireRuntime(['DISARMED','ARMED','HOLD','LINK_LOST','FAULT'].includes(t.state)
    && finite(t.uptime_ms) && t.uptime_ms >= 0
    && (t.ack_seq === null || Number.isSafeInteger(t.ack_seq) && t.ack_seq >= 0), 'invalid_snapshot');
  requireRuntime(Object.keys(axes).length === caps.definition.axes.length, 'snapshot_axes_mismatch');
  for (const a of caps.definition.axes) {
    const v = object(axes[a.axis_id]); requireRuntime(v.unit === a.unit, 'snapshot_units_mismatch');
    for (const key of ['commanded','simulated','measured','target']) requireRuntime(v[key] === null || finite(v[key]), 'invalid_feedback');
    requireRuntime(t.backend === 'virtual' ? v.measured === null : v.simulated === null, 'invalid_provenance');
  }
  return structuredClone(t) as Telemetry;
}
/** Validate an action result; only the upstream runtime may mark completion. */
export function parseActionReceipt(value: unknown, runId: string): ActionReceipt {
  const r = object(value);
  requireRuntime(r.run_id === runId && text(r.action_id)
    && ['running','completed','interrupted','failed','timed_out'].includes(r.status)
    && ['simulated','measured'].includes(r.feedback_source) && (r.reason === null || text(r.reason)), 'invalid_receipt');
  requireRuntime(r.status !== 'completed' || r.evidence !== null && typeof r.evidence === 'object', 'missing_completion_evidence');
  return structuredClone(r) as ActionReceipt;
}
export type JointBinding = { axisId: string; entityId: string };
export type JointObservation = { entityId: string; axisId: string; jointId: string; parentAxis: string | null;
  kind: 'prismatic' | 'revolute'; axis: Vector3; originM: Vector3; value: number | null;
  unit: 'm' | 'rad'; source: FeedbackSource };
/** Map declared joints to SI observations in OI's right-handed Y-up frame. No FK or inferred body poses. */
export function mapJointObservations(caps: Capabilities, snapshot: Telemetry, bindings: readonly JointBinding[],
  options: { source: FeedbackSource; sourceUpAxis: 'Y' | 'Z' }): JointObservation[] {
  const telemetry = parseTelemetry(snapshot, caps);
  requireRuntime(['commanded','simulated','measured'].includes(options.source) && ['Y','Z'].includes(options.sourceUpAxis), 'invalid_mapping_options');
  const axes = new Set<string>(), entities = new Set<string>();
  const convert = ([x,y,z]: Vector3): Vector3 => options.sourceUpAxis === 'Z' ? [x,z,-y] : [x,y,z];
  return bindings.map(binding => {
    const a = caps.definition.axes.find(a => a.axis_id === binding.axisId);
    requireRuntime(a?.joint && text(binding.entityId) && !axes.has(binding.axisId) && !entities.has(binding.entityId), 'invalid_entity_binding');
    axes.add(binding.axisId); entities.add(binding.entityId);
    const j = a.joint, value = telemetry.axes[a.axis_id][options.source];
    return { entityId: binding.entityId, axisId: a.axis_id, jointId: j.joint_id, parentAxis: j.parent_axis,
      kind: j.kind, axis: convert(j.axis), originM: convert(j.origin_mm.map(n => n / 1000) as Vector3),
      value: value === null ? null : value * j.sign * (a.unit === 'mm' ? .001 : Math.PI / 180),
      unit: a.unit === 'mm' ? 'm' : 'rad', source: options.source };
  });
}

export { RuntimeSynchronizer, parseRuntimeFrame } from './runtime-sync';
export type { RuntimeSource, RuntimeFrame, RuntimeEvent, RuntimeView, SyncStatus, SyncOptions } from './runtime-sync';
