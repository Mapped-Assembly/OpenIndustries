import assert from 'node:assert/strict';
import { test } from 'node:test';
import { OpenFormaClient, type RuntimeTransport } from '../../src/sdk/openforma';
import { parseCapabilities, parseTelemetry, mapJointObservations, type Capabilities } from '../../src/sdk/runtime';

const capabilities = {
  protocol_version: 2, definition: { format: 'forma.control-definition', version: 1, machine_id: 'fixture', backend: 'virtual',
    timing: { heartbeat_ms: 200, lease_ms: 500, link_loss_ms: 1000 },
    axes: [{ axis_id: 'x', unit: 'mm', minimum: -20, maximum: 20,
      joint: { joint_id: 'slide', kind: 'prismatic', axis: [0,0,1], origin_mm: [100,200,300], sign: 1, parent_axis: null, body_ids: ['body'] } }] },
  machine_package: { format: 'forma.machine-package', version: 1, actions: [{ action_id: 'position', parameters: { distance: { unit: 'mm', minimum: -20, maximum: 20 } } }] },
};
const telemetry = (seq: number | null = null) => ({ protocol_version: 2, machine_id: 'fixture', backend: 'virtual', state: 'ARMED',
  ack_seq: seq, uptime_ms: 10, axes: { x: { unit: 'mm', commanded: 20, target: 20, simulated: 10, measured: null } } });

/** In-memory protocol fixture records exactly what the SDK sends, without pretending to simulate motion. */
function fixture() {
  const calls: { url: string; body?: any }[] = [];
  const transport: RuntimeTransport = async request => {
    calls.push(request);
    if (request.url.endsWith('/capabilities')) return structuredClone(capabilities);
    if (request.url.endsWith('/state')) return { telemetry: telemetry() };
    if (request.url.endsWith('/claim')) return { session_id: 'private-session' };
    if (request.url.endsWith('/lease')) return { lease_id: 'private-lease', valid_for_ms: 500 };
    if (request.url.endsWith('/release')) return { released: true };
    if (request.url.includes('/actions/')) return { run_id: 'r1', action_id: 'position', status: 'interrupted', reason: 'hold', feedback_source: 'simulated', evidence: null };
    const body = request.body as any;
    return { accepted: true, ack_seq: body.seq, telemetry: telemetry(body.seq), ...(body.op === 'action' ? { run_id: 'r1' } : {}) };
  };
  return { calls, transport, client: new OpenFormaClient({ endpoint: 'http://localhost:9911/prefix', machineId: 'fixture', transport }) };
}

test('explicit negotiation, claim, lease/sequence, action receipt, cancellation and release', async () => {
  const { client, calls } = fixture();
  await assert.rejects(client.command({ op: 'arm' }), /negotiate_first/);
  const caps = await client.connect(); caps.definition.axes[0].minimum = -999;
  assert.equal(calls.length, 1);
  await assert.rejects(client.command({ op: 'arm' }), /claim_first/);
  await client.claim('SDK test');
  assert.equal(calls.at(-1)!.body.takeover, false);
  await client.command({ op: 'arm' });
  const action = await client.command({ op: 'action', action_id: 'position', parameters: { distance: 12 } });
  assert.equal(action.run_id, 'r1');
  assert.equal((await client.actionStatus('r1')).status, 'interrupted');
  await client.cancel(); await client.release(); client.dispose();
  const commands = calls.filter(c => c.url.endsWith('/command')).map(c => c.body);
  assert.deepEqual(commands.map(c => c.seq), [0,1,2]);
  assert.deepEqual(commands.map(c => c.op), ['arm','action','hold']);
  assert.ok(commands.every(c => c.protocol_version === 2 && c.lease_id === 'private-lease' && c.session_id === 'private-session'));
  assert.ok(calls.every(c => c.url.startsWith('http://localhost:9911/prefix/api/control/v2/machines/fixture/')));
  await assert.rejects(client.connect(), /client_disposed/);
});

test('invalid actions never reach transport, failed dispatch is not retried', async () => {
  const { client, calls } = fixture(); await client.connect(); await client.claim('test');
  const invalidActions: {action_id: string; parameters?: Record<string, number>}[] = [ { action_id: 'unknown' }, { action_id: 'position', parameters: { distance: Infinity } },
    { action_id: 'position', parameters: { distance: -100 } }, { action_id: 'position', parameters: { missing: 2 } } ];
  for (const action of invalidActions) {
    await assert.rejects(client.command({ op: 'action', ...action }));
  }
  assert.equal(calls.length, 2);
  const raw = fixture();
  const failed = new OpenFormaClient({ endpoint: 'http://localhost:1', machineId: 'fixture', transport: async r => {
    if (r.url.endsWith('/command')) { raw.calls.push(r); throw new Error('connection_lost'); }
    return raw.transport(r);
  } });
  await failed.connect(); await failed.claim('test');
  await assert.rejects(failed.command({ op: 'arm' }), /connection_lost/);
  await assert.rejects(failed.command({ op: 'heartbeat' }), /connection_lost/);
  assert.deepEqual(raw.calls.filter(r => r.url.endsWith('/command')).map(r => r.body.seq), [0,1]);
});

test('protocol, identity, provenance, units, mappings and feedback remain strict', () => {
  const caps = parseCapabilities(capabilities, 'fixture');
  assert.throws(() => parseCapabilities({ ...capabilities, protocol_version: 3 }, 'fixture'), /unsupported_protocol/);
  assert.throws(() => parseCapabilities(capabilities, 'different'), /machine_mismatch/);
  const invalid = structuredClone(capabilities); invalid.definition.axes.push(invalid.definition.axes[0]);
  assert.throws(() => parseCapabilities(invalid, 'fixture'), /invalid_axes/);
  const state = parseTelemetry(telemetry(), caps);
  const mapped = mapJointObservations(caps, state, [{ axisId: 'x', entityId: 'scene-slide' }], { source: 'simulated', sourceUpAxis: 'Z' });
  assert.deepEqual(mapped[0].originM, [.1,.3,-.2]); assert.deepEqual(mapped[0].axis, [0,1,-0]);
  assert.equal(mapped[0].value, .01); assert.equal(mapped[0].unit, 'm');
  assert.equal(mapJointObservations(caps, state, [{ axisId: 'x', entityId: 'slide' }], { source: 'measured', sourceUpAxis: 'Y' })[0].value, null);
  state.axes.x.measured = 10; assert.throws(() => parseTelemetry(state, caps), /invalid_provenance/);
  state.axes.x.measured = null; state.axes.x.unit = 'degree'; assert.throws(() => parseTelemetry(state, caps), /units_mismatch/);
  assert.throws(() => mapJointObservations(caps, parseTelemetry(telemetry(), caps), [{ axisId: 'missing', entityId: 'x' }], { source: 'simulated', sourceUpAxis: 'Y' }), /binding/);
  const rotary = structuredClone(capabilities) as unknown as Capabilities;
  rotary.definition.axes[0].unit = 'degree'; rotary.definition.axes[0].joint!.kind = 'revolute';
  const rotation = telemetry(); rotation.axes.x.unit = 'degree'; rotation.axes.x.simulated = 180;
  assert.equal(mapJointObservations(rotary, rotation as any, [{axisId:'x',entityId:'r'}], {source:'simulated',sourceUpAxis:'Y'})[0].value, Math.PI);
});

test('abort, timeout, disposal, malformed acknowledgement and concurrent commands are observable', async () => {
  const stalled = new OpenFormaClient({ endpoint: 'http://localhost:1', machineId: 'fixture', timeoutMs: 20, transport: async () => new Promise(() => {}) });
  await assert.rejects(stalled.connect(), /request_timeout/);
  const pending = stalled.connect(); stalled.dispose(); await assert.rejects(pending, /client_disposed/);
  const { client, calls } = fixture(); await client.connect(); await client.claim('test');
  const controller = new AbortController(); controller.abort(new Error('caller_cancelled'));
  await assert.rejects(client.command({ op: 'arm' }, controller.signal), /caller_cancelled/);
  assert.equal(calls.length, 2);
  const command = client.command({ op: 'arm' });
  await assert.rejects(client.cancel(), /control_request_in_progress/); await command;
  const raw = fixture();
  const malformed = new OpenFormaClient({ endpoint:'http://localhost:1', machineId:'fixture', transport:async r =>
    r.url.endsWith('/command') ? { accepted: true, ack_seq: 999 } : raw.transport(r) });
  await malformed.connect(); await malformed.claim('test'); await assert.rejects(malformed.command({op:'arm'}), /invalid_acknowledgement/);
});

test('failed and malformed receipts never become completed execution', async () => {
  const raw = fixture();
  let receipt: any = { run_id:'r1', action_id:'position', status:'failed', reason:'adapter_fault', feedback_source:'simulated', evidence:null };
  const client = new OpenFormaClient({endpoint:'http://localhost:1',machineId:'fixture',transport:async r =>
    r.url.includes('/actions/') ? structuredClone(receipt) : raw.transport(r)});
  await client.connect();
  assert.equal((await client.actionStatus('r1')).status, 'failed');
  receipt.status = 'completed'; await assert.rejects(client.actionStatus('r1'), /missing_completion_evidence/);
  receipt.evidence = {}; receipt.feedback_source = 'measured'; await assert.rejects(client.actionStatus('r1'), /invalid_provenance/);
  receipt.feedback_source = 'simulated'; receipt.run_id = 'other'; await assert.rejects(client.actionStatus('r1'), /invalid_receipt/);
});

test('failed release is observable and retains ownership for explicit recovery', async () => {
  const raw = fixture(); let releases = 0;
  const client = new OpenFormaClient({endpoint:'http://localhost:1',machineId:'fixture',transport:async r => {
    if (r.url.endsWith('/release') && ++releases === 1) throw new Error('offline');
    return raw.transport(r);
  }});
  await client.connect(); await client.claim('test'); await assert.rejects(client.release(), /offline/);
  await assert.rejects(client.claim('replacement'), /already_claimed/);
  await client.release(); assert.equal(releases,2);
  await assert.rejects(client.command({op:'arm'}), /claim_first/);
});
