// Test-only oracle for FormaRust #114 / #115. All transitions come from existing OI code.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { advanceJobSchedule, controlJob, enqueueJob } from '../server/simulation/jobs.ts';
import {
  applyResourceOperation, resourceTotals, validateResourceLedger,
} from '../server/simulation/resources.mjs';
import {
  feedItems, resourceContext, ResourceFixture, resourceSetup,
} from '../tests/simulation/resource-fixture.ts';
import { jobDefinition, jobPolicy, jobSetup } from '../tests/simulation/job-fixture.ts';

const initial = resourceSetup();
const totals = resourceTotals(initial.balances);

/** Compact, lossless projection for these declarations. IDs cannot contain a slash. */
function inventory(ledger) {
  assert.deepEqual(resourceTotals(ledger.balances), totals);
  assert.equal(new Set(ledger.entries.map(e => e.id)).size, ledger.entries.length);
  return {
    balances: Object.fromEntries(ledger.balances.map(b => [
      [b.account_id, b.lot_id, b.resource_id].join('/'), b.quantity,
    ])),
    reservations: ledger.reservations,
  };
}

/** Check all persisted rows, including private fields excluded from the trace. */
function checkpoint(fixture) {
  return {
    instance: fixture.read(),
    receipts: fixture.db.prepare('SELECT * FROM command_receipts ORDER BY rowid').all(),
    events: fixture.db.prepare('SELECT * FROM test_events ORDER BY rowid').all(),
  };
}

/** Serialize one allowed ordering of the existing two-writer last-kit race. */
function lastKit() {
  const dir = mkdtempSync(join(tmpdir(), 'oi-trace-'));
  const path = join(dir, 'cell.sqlite');
  let fixture = new ResourceFixture(path);
  try {
    fixture.seedResources();
    const snapshot = () => {
      const { revision, simulation_time_ms } = fixture.read();
      return { revision, simulation_time_ms, ...inventory(fixture.ledger()) };
    };
    const opening = { ...snapshot(), principal_id: 'alice', command_time_ms: 2000 };
    const steps = [];
    const command = (command_id, expected_revision, payload) => ({
      command_id, instance_id: initial.instance_id, expected_revision, action: 'resource', payload,
    });
    const reserve = n => ({
      id: 'reserve-' + n, kind: 'reserve', reservation_id: 'kit-hold-' + n,
      source: 'stock', holding: 'hold-' + n,
      items: [{ lot_id: 'kit-1', resource_id: 'kit', unit: 'count', quantity: 1 }],
    });
    const first = command('pick-1', 1, reserve(1));
    const second = command('pick-2', 1, reserve(2));
    const cancel = command('release-1', 2, {
      id: 'release', kind: 'cancel', reservation_id: 'kit-hold-1',
    });

    /** Capture the real public error or exact response plus only newly committed events. */
    function run(request, { reject, replay, interrupt = false } = {}) {
      const before = checkpoint(fixture);
      let result;
      if (reject) {
        const expected = interrupt ? { code: 'ERR_SQLITE_ERROR', message: 'interrupted' } : { code: reject };
        assert.throws(() => fixture.run(request), expected);
        result = { error: reject };
      } else {
        result = fixture.run(request);
        if (replay) assert.deepEqual(result, replay);
      }
      const after = checkpoint(fixture);
      if (reject || replay) assert.deepEqual(after, before);
      const events = after.events.slice(before.events.length).map(row => ({
        command_id: row.command_id, position: row.position, ...JSON.parse(row.event),
      }));
      assert.equal(events.length, reject || replay ? 0 : 1);
      steps.push({
        command: interrupt ? { interrupt_before_receipt: request } : request,
        receipt: { ...result, events },
        state: snapshot(),
      });
      return result;
    }

    const accepted = run(first);
    run(second, { reject: 'CONFLICT' });
    run({ ...second, expected_revision: 2 }, { reject: 'INVALID_TRANSITION' });
    fixture.db.exec(`CREATE TEMP TRIGGER interrupt BEFORE INSERT ON command_receipts
      BEGIN SELECT RAISE(ABORT,'interrupted'); END;`);
    run(cancel, { reject: 'INTERRUPTED', interrupt: true });
    const persisted = checkpoint(fixture);
    fixture.db.close();
    fixture = new ResourceFixture(path);
    assert.deepEqual(checkpoint(fixture), persisted);
    steps.push({ command: { action: 'reopen' }, receipt: { reopened: true }, state: snapshot() });
    run(cancel);
    run(first, { replay: accepted });
    run({ ...first, payload: reserve(2) }, { reject: 'COMMAND_ID_REUSED' });
    return { id: 'last-kit-restart', opening, steps };
  } finally {
    fixture.db.close();
    rmSync(dir, { force: true, recursive: true });
  }
}

/** Exercise the resource API directly to preserve the detailed capacity failure. */
function capacity() {
  let ledger = resourceSetup();
  const cargo = ledger.accounts.find(a => a.id === 'cargo');
  cargo.capacities[0].quantity = 9999;
  const opening = { ...inventory(ledger), cargo_capacities: cargo.capacities };
  const steps = [];
  const transfer = {
    id: 'load', kind: 'transfer', source: 'stock', destination: 'cargo', items: feedItems(),
  };
  const smaller = { ...transfer, items: transfer.items.slice(0, 2) };

  function run(operation, simulation_time_ms, error) {
    const context = { ...resourceContext('haul'), simulation_time_ms };
    const before = structuredClone(ledger);
    const apply = () => applyResourceOperation(ledger, context, operation);
    if (error) assert.throws(apply, { code: error });
    else ledger = apply();
    const effects = ledger.entries.slice(before.entries.length).map(e => e.id);
    if (error || !effects.length) assert.deepEqual(ledger, before);
    steps.push({
      command: { context, operation },
      receipt: error ? { error } : { effects },
      state: inventory(ledger),
    });
  }

  run(transfer, 2000, 'CAPACITY_EXCEEDED');
  run(smaller, 2100);
  assert.equal(ledger.entries.length, 1);
  run(smaller, 2200);
  assert.equal(ledger.entries.length, 1);
  run(transfer, 2300, 'OPERATION_ID_REUSED');
  return { id: 'cargo-capacity', opening, steps };
}

/** The existing job driver invokes advanceEventClock with one-second quanta. */
function recovery() {
  const start = enqueueJob(jobSetup(), jobDefinition('job-2', 10));
  let schedule = start;
  const ledger = () => validateResourceLedger(schedule.domain.resources);
  const snapshot = () => ({
    cursor_ms: schedule.cursor_ms,
    observed_at_ms: schedule.observed_at_ms,
    jobs: schedule.jobs.map(({ id, state, reason, phase_index, phase_work_ms, completed_steps }) =>
      ({ id, state, reason, phase_index, phase_work_ms, completed_steps })),
    ...inventory(ledger()),
  });
  const opening = {
    ...snapshot(), definitions: [jobDefinition(), jobDefinition('job-2', 10)],
    quantum_ms: start.quantum_ms,
  };
  const steps = [];
  function record(command, next) {
    const offset = ledger().entries.length;
    schedule = next;
    const effects = ledger().entries.slice(offset).map(({ context, request }) => ({
      command_id: context.command_id, job_id: context.job_id, at_ms: context.simulation_time_ms,
      operation: JSON.parse(request).operation,
    }));
    steps.push({ command, receipt: { effects }, state: snapshot() });
  }
  function advance(wall_ms, budget) {
    record({ action: 'advance', wall_ms, budget }, advanceJobSchedule(schedule, wall_ms, budget, jobPolicy));
  }
  advance(3000, 1);
  assert.equal(schedule.cursor_ms, 2000);
  assert.equal(schedule.jobs.find(j => j.id === 'job-1').state, 'waiting-for-resource');
  advance(1500, 1); // Even after rollback the worker still owes the second quantum.
  assert.deepEqual(schedule, advanceJobSchedule(start, 3000, 2, jobPolicy));
  const caughtUp = structuredClone(schedule);
  advance(3000, 1);
  assert.deepEqual(schedule, caughtUp);
  record({ action: 'cancel', job_id: 'job-2', principal_id: 'alice', at_ms: schedule.cursor_ms },
    controlJob(schedule, 'job-2', 'alice', 'cancel', jobPolicy));
  const { balances } = snapshot();
  assert.equal(balances['stock/feed-1/copper'], 3000);
  assert.equal(balances['product/job-2:product/copper'], 3000);
  assert.equal(balances['spent/charge-1/energy'], 2000000);
  assert.equal(ledger().reservations[0].state, 'cancelled');
  return { id: 'copper-recovery', opening, steps };
}

const trace = {
  schema_version: 1,
  source: {
    repository: 'Mapped-Assembly/OpenIndustries',
    revision: 'ee3de7e2a4d39637fb2b2335144ca1bef8faca97',
    command: 'node --import tsx scripts/export-resource-events.mjs --write',
  },
  instance_id: initial.instance_id,
  rule: initial.rule,
  resources: initial.resources,
  lots: initial.opening_lots,
  accounts: initial.accounts.map(({ id, kind, owner_id, job_id, capacities, requirements }) =>
    ({ id, kind, owner_id, job_id, capacities, requirements })),
  cases: [lastKit(), capacity(), recovery()],
};
const bytes = JSON.stringify(trace, null, 2) + '\n';
if (process.argv.includes('--write')) {
  writeFileSync(new URL('../fixtures/portability/resource-events.json', import.meta.url), bytes);
} else {
  process.stdout.write(bytes);
}
