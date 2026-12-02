import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// The installed-consumer test supplies its installed entrypoint, not the source checkout.
const entry = process.env.OI_OPENFORMA_ENTRY ?? new URL('../dist-sdk/openforma.js', import.meta.url).pathname;
const { OpenFormaClient } = await import(pathToFileURL(entry).href);
const { mapJointObservations } = await import(pathToFileURL(entry.replace(/openforma\.js$/, 'runtime.js')).href);
const root = new URL('../', import.meta.url).pathname;
assert.ok(process.env.OPENFORMA_CHECKOUT, 'Set OPENFORMA_CHECKOUT to the pinned upstream host checkout.');
const temporary = await mkdtemp(join(tmpdir(), 'oi-openforma-'));
const fixtures = join(root, 'tests/sdk/fixtures/openforma-machines.json');
const host = spawn(process.env.PYTHON ?? 'python', [join(root, 'scripts/sdk-openforma-host.py'), fixtures, temporary], { stdio: ['ignore','pipe','pipe'] });
let errors = ''; host.stderr.on('data', data => { errors += data; });
const clients = [];
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
try {
  const endpoint = await new Promise((resolve, reject) => {
    let output = ''; const timer = setTimeout(() => reject(new Error('Host startup timeout: ' + errors)), 15000);
    host.once('error', error => { clearTimeout(timer); reject(error); });
    host.once('exit', () => { clearTimeout(timer); reject(new Error('Host exited: ' + errors)); });
    host.stdout.on('data', data => { output += data; if (output.includes('\n')) { clearTimeout(timer); resolve(JSON.parse(output.split('\n')[0]).endpoint); } });
  });
  for (const document of JSON.parse(await readFile(fixtures))) {
    const client = new OpenFormaClient({ endpoint, machineId: document.definition.machine_id }); clients.push(client);
    let connected = false, capabilities;
    for (let i = 0; i < 100; i++) {
      try { capabilities = await client.connect(); connected = true; break; } catch (error) { if (i === 99) throw error; await delay(50); }
    }
    assert.ok(connected);
    assert.equal((await client.snapshot()).state, 'DISARMED');
    await client.claim('OI integration');
    await assert.rejects(client.command({ op: 'action', action_id: 'position', parameters: Object.fromEntries(document.definition.axes.map(a => [a.axis_id, 5])) }));
    await client.command({ op: 'arm' });
    const parameters = Object.fromEntries(document.definition.axes.map((a, i) => [a.axis_id, 10 + i * 5]));
    const ack = await client.command({ op: 'action', action_id: 'position', parameters });
    let receipt;
    for (let i = 0; i < 80; i++) {
      await client.command({ op: 'heartbeat' }); receipt = await client.actionStatus(ack.run_id);
      if (receipt.status !== 'running') break; await delay(50);
    }
    assert.equal(receipt.status, 'completed'); assert.equal(receipt.provenance, 'ideal-kinematics');
    const snapshot = await client.snapshot();
    for (const [axis, target] of Object.entries(parameters)) {
      assert.ok(Math.abs(snapshot.axes[axis].simulated - target) < .01);
      assert.equal(snapshot.axes[axis].measured, null);
    }
    const mapped = mapJointObservations(capabilities, snapshot, document.definition.axes.map(a => ({axisId:a.axis_id,entityId:a.axis_id+'-body'})), {source:'simulated',sourceUpAxis:'Z'});
    assert.equal(mapped.length, document.definition.axes.length);
    for (const observation of mapped) {
      assert.ok(Math.abs(observation.value - parameters[observation.axisId] * (observation.unit === 'm' ? .001 : Math.PI/180)) < 1e-6);
    }
    const next = await client.command({ op: 'action', action_id: 'position', parameters: Object.fromEntries(document.definition.axes.map(a => [a.axis_id, -80])) });
    await client.cancel(); assert.equal((await client.actionStatus(next.run_id)).status, 'interrupted');
    await delay(capabilities.definition.timing.link_loss_ms + 100);
    assert.equal((await client.snapshot()).state, 'LINK_LOST');
    await assert.rejects(client.command({op:'action',action_id:'position',parameters}));
    await client.release(); assert.equal((await client.snapshot()).state, 'DISARMED');
    client.dispose(); console.log('PASS upstream HTTP runtime:', document.definition.machine_id, 'completed receipt, simulated feedback, hold interruption, release');
  }
} finally {
  for (const client of clients) client.dispose();
  if (host.exitCode === null && host.signalCode === null) { const exited = once(host, 'exit'); host.kill('SIGTERM'); await exited; }
  await rm(temporary, { recursive: true, force: true });
}
