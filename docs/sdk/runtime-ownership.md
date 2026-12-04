# Scene and machine runtime ownership

The shared scene and the live machine have different authorities. The OI adapter
checks their association; it does not create a second machine-state store.

| Concern | Owner | OI behavior |
| --- | --- | --- |
| Scene revision, placement, asset pin, saved layout | FormaRust | Submit explicit commands, render snapshots |
| CAD construction and immutable asset versions | OpenForma authoring | Submit jobs, explicitly publish through Rust |
| Machine ownership, leases, watchdog, axis feedback, action receipts | OpenForma MachineRuntime | Route control explicitly, consume observations |
| Multi-step process topology, materials and step evidence | OpenForma ProcessRuntime | Remains separate; not reimplemented here |
| Runtime/scene association | Operator-reviewed binding declaration | Validate exact scene/instance/version and runtime epoch |
| Dashboard freshness and presentation | Existing OI RuntimeSynchronizer | Retain stale readings as stale; never infer completion |

## Bind before executing

The new `open-industries/rust-runtime` SDK entry point exports
`bindSceneMachine`, `BoundMachineSession` and `SceneMachineBinding`.

```ts
import { RustSceneSession } from 'open-industries/rust';
import { bindSceneMachine, BoundMachineSession } from 'open-industries/rust-runtime';

const scene = new RustSceneSession({
  endpoint: 'http://127.0.0.1:8788',
  workspaceId: process.env.FORMA_WORKSPACE_ID!,
  sceneId: 'runtime', readOnly: false,
});
const machine = { endpoint: 'http://127.0.0.1:8001', machineId: 'slide' };
const { scene: before } = await scene.snapshot();
const binding = await bindSceneMachine(scene, machine, {
  instanceId: 'stage', dependencyId: 'runtime-stage',
  commandId: crypto.randomUUID(), expectedRevision: before.revision,
});
// Store/review this declaration; paste it into the dashboard's Runtime binding field.
console.log(JSON.stringify(binding, null, 2));
const control = new BoundMachineSession(scene, machine, binding);
await control.connect(); // Observation only; no ownership or motion.
await control.claim('my-agent');
await control.command({ op: 'arm' });
// Discover actions via connect() capabilities and provide their declared parameters.
const acknowledgement = await control.command({
  op: 'action', action_id: 'position', parameters: { x: 60 },
});
console.log(acknowledgement.run_id);
// The application must supply heartbeats at the machine's advertised cadence,
// poll actionStatus(run_id), and handle terminal failure/interruption explicitly.
// An acknowledgement is not completion. Never infer measured evidence from a command.
```

This snippet illustrates explicit dispatch, not a complete unattended controller.
Call `cancel()` to hold the machine and inspect the resulting action receipt;
call `release()` to release ownership/disarm. `dispose()` only aborts local I/O.
There are no automatic claims, arm calls, heartbeat timers, takeovers or retries.
No action is replayed after an outage or runtime epoch change.

Binding validates an explicit registered instance version, records a Rust
`runtime` dependency, validates the result and saves it **before** returning a
usable declaration. Failed persistence must be resolved before controlling.
Arm/action calls recheck that binding through the identity-pinned Rust client.
OpenForma still enforces lease ownership and action execution. Cancellation and
release remain available when scene reads fail.

The declaration is an operator-reviewed association. It is not proof that the
CAD matches the machine package, that joint bodies are mapped, or that physical
hardware is ready. The current acceptance fixture is a declared virtual linear
stage with ideal kinematics, not a physical actuator/contact simulation.

## What the dashboard shows

The Rust workbench now has a **Machine runtime** panel:

1. Configure the same-origin observer bridge below.
2. Connect to the Rust scene and paste the reviewed binding declaration.
3. Click **Observe machine**.
4. Enter the action's returned run ID to inspect its authoritative receipt.

The panel shows live/not-live status, machine state, runtime epoch/revision,
commanded/simulated/measured axis values separately, observed-travel meters,
events and action completion/interruption. Missing measured feedback stays
`unknown`. It never sends control commands or heartbeats. Stop observing does
not stop a machine. It uses the existing bounded RuntimeSynchronizer and stops
on failure; reconnect explicitly. A restarted runtime's new epoch requires a
reviewed new binding; the old declaration remains rejected.

The 3D asset retains Rust's scene pose. This slice does not invent a CAD-to-joint
mapping or animate mesh parts from commanded values. Live observed travel is
shown in the panel, and execution evidence comes from OpenForma receipts.

## Same-origin read-only bridge

OpenForma's control host rejects cross-origin browser access. Keep that policy:
configure OI with the explicit loopback host instead of enabling broad CORS.

```sh
OI_RUNTIME_OBSERVER_ENDPOINT=http://127.0.0.1:8001 npm run dev
```

The panel defaults to `<OI origin>/api/runtime-observer`. Both the Vite dev server
and OI's backend mount this bridge. Production deployments must route that prefix
to the OI backend. It only allows GET capabilities, state and individual action
receipts; claim/lease/command/release are rejected. Browser-provided headers,
credentials and target hosts are not forwarded. Upstream responses are bounded,
uncached and timed out; the bridge stores no machine state.

## Edit policy and current limits

Rust's existing dependency reconciliation blocks incompatible asset replacement
while the runtime dependency is attached, including replacement of one selected
instance. The normal layout dependency command cannot remove or overwrite a
runtime guard. Conflict/blocked errors include remediation; no bypass flag was
added. Same-version no-op publications may remain valid.

The guard deliberately remains after release, disconnection or restart. There is
not yet an owner-authenticated detach/refresh protocol, so this PR does **not**
unlock geometry edits automatically when a machine stops. That next slice needs
an explicit runtime-owner handoff and revalidation. A long-lived guard is safer
than treating a lost connection as evidence that a machine stopped.

Root scene placement and runtime axis observations remain separate. This adapter
does not drive physics from scene transforms, implement a cross-host transaction,
or prevent an independent client from using OpenForma directly. It establishes a
checked route for participating clients and preserves Rust's replacement guard.

## Evidence

Build the SDK, then set `FORMA_SERVICE_BIN`, `FORMA_OPENFORMA_PYTHON` (installed
OpenForma native author) and `OPENFORMA_CONTROL` (installed control CLI):

```sh
npm run build:sdk
npm run test:rust-runtime -- --browser
```

The test creates real CAD through the asset author, persists the binding, runs a
declared action through MachineRuntime, checks simulated feedback and completion,
blocks an incompatible CAD replacement, interrupts another action, releases,
restarts the actual control host and verifies stale-epoch rejection. It asserts
that dashboard traffic is GET-only and the scene revision does not advance with
machine motion. Screenshots, the binding and sampled execution evidence are
written to `test-results/rust-runtime/` and uploaded by CI.
