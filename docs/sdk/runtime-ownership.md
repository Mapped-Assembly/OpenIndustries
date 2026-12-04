# Scene and machine runtime ownership

| Concern | Authority |
| --- | --- |
| Scene revision, placement, immutable asset pin and saved layout | FormaRust |
| CAD construction and immutable asset versions | OpenForma authoring |
| Leases, watchdogs, feedback, action completion | OpenForma MachineRuntime |
| Process topology, materials and step evidence | OpenForma ProcessRuntime |
| Dashboard freshness | OI RuntimeSynchronizer |

## Explicit binding and control

```ts
import {RustSceneSession} from 'open-industries/rust';
import {bindSceneMachine, BoundMachineSession} from 'open-industries/rust-runtime';

const scene = new RustSceneSession({endpoint:'http://127.0.0.1:8788',
  workspaceId:process.env.FORMA_WORKSPACE_ID!, sceneId:'runtime',readOnly:false});
const machine = {endpoint:'http://127.0.0.1:8001',machineId:'slide'};
const before = (await scene.snapshot()).scene;
const binding = await bindSceneMachine(scene,machine,{
  instanceId:'stage',dependencyId:'runtime-stage',commandId:crypto.randomUUID(),
  expectedRevision:before.revision,
  joint:{axis_id:'x',body_id:'x-body',source_up_axis:'Y'},
});
const control = new BoundMachineSession(scene,machine,binding);
const capabilities = await control.connect(); // Observation only.
await control.claim('my-agent');
await control.command({op:'arm'});
const ack = await control.command({op:'action',action_id:'position',parameters:{x:60}});
// Supply heartbeats at the declared cadence and poll actionStatus(ack.run_id).
// An acknowledgement is not completion. This is not an unattended controller.
```

Binding validates an explicit registered asset version, records its runtime owner
and saves the guard before returning. Arm/action recheck that association through
the identity-pinned Rust client. `cancel()` holds the machine; `release()` disarms
and releases its lease; `dispose()` aborts local I/O. None detaches the guard.
There are no implicit claims, arm calls, heartbeat timers, takeovers or retries.

## Observed CAD motion

The optional `joint` maps one exact CAD instance to a named body of a registered
root joint. Direction, pivot, sign and units come from the existing machine
package and `mapJointObservations`. The operator explicitly supplies the source
up-axis. The viewer composes observed motion with the authored local placement,
without changing Rust's saved transform or revision. It never uses commanded
targets as feedback or infers completion from animation.

Unknown/out-of-range feedback and invalid mappings block projection. Last stale
observations are labeled stale and do not advance. The v1 mapping supports one whole-instance prismatic or revolute root body.
The v2 assembly mapping below supports a complete declared joint hierarchy.
Multipart selections within a single CAD instance remain unsupported. The declaration is an operator-reviewed
association, not proof that CAD matches the physical machine or is ready to operate.
The acceptance fixture uses declared virtual ideal kinematics, not contact physics.

## Articulated assemblies

Use `bindSceneAssembly` to register 1–32 whole CAD bodies in one Rust revision:

```ts
import {bindSceneAssembly} from 'open-industries/rust-runtime';
const binding = await bindSceneAssembly(scene, machine, {
  commandId: crypto.randomUUID(), expectedRevision: (await scene.snapshot()).scene.revision,
  jointFrame: 'parent_zero',
  bodies: [
    {instanceId:'upper', dependencyId:'runtime-upper',
      joint:{axis_id:'shoulder',body_id:'upper',source_up_axis:'Y'}},
    {instanceId:'forearm', dependencyId:'runtime-forearm',
      joint:{axis_id:'elbow',body_id:'forearm',source_up_axis:'Y'}},
  ],
});
```

The returned v2 binding pins every asset and one machine/epoch. Each joint axis
maps to one unique CAD instance; every declared ancestor must be included.
A child's CAD `parent_id` must match its joint's `parent_axis` mapping.
A root can have a static scene parent. Parent/child source up-axes must agree.

`parent_zero` explicitly means that joint axes and pivots are expressed in the
parent body's zero frame. Local observed pose is `jointDelta × authoredRestPose`;
world poses compose through the CAD parent hierarchy. Legacy v1 keeps its
body-local `authoredRestPose × jointDelta` convention. The declaration must match
the actual native package: the adapter does not infer or migrate frames.

All bodies use one complete RuntimeFrame. A missing, out-of-range or mismatched
sibling rejects the entire projection. This is an observation projection, not
another executor, feedback store or physics solver.

## Passive dashboard

Configure `OI_RUNTIME_OBSERVER_ENDPOINT=http://127.0.0.1:8001` on OI, connect the Rust
scene, paste the binding into Machine runtime and click Observe machine. Enter an
action run ID for its upstream receipt. The panel separates commanded, simulated
and measured values; missing measurements stay unknown. Stop observing does not
stop a machine. A changed epoch requires an explicitly reviewed new binding.

The same-origin `/api/runtime-observer` bridge is available in Vite and the OI
backend. It only forwards allowlisted GET capabilities/state/action reads to one
operator-selected loopback host. It rejects claim, command and detach requests,
forwards no browser credentials and uses bounded, uncached responses and timeouts.

## Owner-authorized detach

Rust blocks incompatible asset replacement and generic guard removal. Configure
one trusted OpenForma control host per Rust service: generate a random 32+ character
`FORMA_RUNTIME_ADAPTER_TOKEN` and pass it privately to both server processes. Give
only the control host `FORMA_SCENE_ENDPOINT=http://127.0.0.1:<rust-port>`. Never expose
the token to the frontend, an agent prompt or browser. The target is loopback-only,
operator-selected and redirect-free.

While owning the machine, explicitly call `await control.detach(expectedRevision)`.
OpenForma validates the exact scene pin, stops/disarms and permanently retires that
runtime object, then asks Rust to remove all its exact guards in this scene.
Both services require the complete machine/epoch guard set and validate every
asset pin before removal. A bad sibling preserves the whole group. Retirement rejects claims,
takeovers and old leases. Rust saves removal before acknowledging and clears
undo/redo across the detach. A new CAD version can then be published. Start a new
runtime and explicitly rebind before further execution.

Partial failure is conservative: a failed Rust commit leaves the runtime retired
and guard retained. The original owner may explicitly retry the same association
after reviewing the current revision. Lost responses are uncertain outcomes: read
the saved scene. Disk-write ambiguity requires Rust restart/recovery. No retry,
rearming, automatic migration or old-epoch detach is provided. Legacy guards
without runtime-owner metadata cannot use this endpoint.

Physical hardware detach fails with `detach_physical_stop_unverified`: disabling
outputs alone does not prove a real machine has stopped. A physical stop-confirmation
contract remains necessary. This bridge does not supply a distributed transaction
or prevent independent direct use of OpenForma.

## Evidence

Build the SDK and set `FORMA_SERVICE_BIN`, `FORMA_OPENFORMA_PYTHON` (installed native
author) and `OPENFORMA_CONTROL` (installed control CLI), then run:

```sh
npm run build:sdk
npm run test:rust-runtime -- --browser
```

The real-service test authors CAD, binds and executes, observes 60 mm feedback and
3D projection, blocks replacement, interrupts/releases, explicitly retires/detaches,
publishes v1 and checks restart rejection. Browser traffic stays GET-only and motion
never increments the scene revision. Screenshots and sampled evidence are uploaded
from `test-results/rust-runtime/`.

Run `npm run test:rust-articulated -- --browser` with the same environment to
exercise native two-link CAD → declared shoulder/elbow action → atomic detach →
forearm v1 publication → fresh-epoch rebind → second action completion.
`test-results/rust-articulated/` contains screenshots, both receipts and sampled
feedback. The dashboard's world coordinates are checked against analytic link
kinematics, and saved poses/revisions cannot change during either execution.
This virtual ideal-kinematics fixture does not establish collision or contact fidelity.

## One-command installed demonstration

The FormaRust agent archive bundles this SDK, the dashboard, native authoring
and the declarative `samples/articulated-agent/` fixture. Run
`python3.12 forma-demo/run-agent-demo.py` after extracting the archive. The Python
launcher owns the services; `scripts/agent-demo.mjs` uses this public SDK to
generate, execute, detach, edit, rebind and execute again. The dashboard opens and
observes automatically in explicit `demo=1` mode using same-origin, non-secret
launcher metadata. Normal pages retain explicit connect/observe behavior.

No browser control commands or additional runtime state machine are introduced.
The launcher preserves each run and both action receipts. See the FormaRust
[installed agent guide](https://github.com/Mapped-Assembly/FormaRust/blob/main/docs/agent-demo.md).
