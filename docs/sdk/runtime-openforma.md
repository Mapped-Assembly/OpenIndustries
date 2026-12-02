# Runtime and OpenForma adapter

Part 4 of [#119](https://github.com/Mapped-Assembly/OpenIndustries/issues/119),
tracked in [#126](https://github.com/Mapped-Assembly/OpenIndustries/issues/126).
The `open-industries/runtime` and `open-industries/openforma` ESM exports work in
Node and browser bundles without React, a DOM, Supabase, or a Python import.
Install the built npm tarball as described in [scene-assets.md](scene-assets.md).
These APIs are not yet claimed to exist in the registry release.

## Compatibility and ownership

The adapter speaks OpenForma **control protocol v2**, control-definition v1 and
machine-package v1. Tested against OpenForma commit
[`20dc944`](https://github.com/Mapped-Assembly/OpenForma/tree/20dc9442725a91a5a3479b98437052651be81641).
It reuses the existing `/api/control/v2/machines/{machine_id}` HTTP routes and
MachineRuntime. It does not implement motion, physics, action completion or agent
planning. A successful command acknowledgement is not an execution receipt.
Only an upstream receipt can report `completed`; its evidence and provenance
remain attached. Failed, timed-out and interrupted receipts remain distinct.

**Packaged host:** [OpenForma #99](https://github.com/Mapped-Assembly/OpenForma/pull/99)
extracted the existing host into `forma_core.control.host` and added the configurable
`openforma-control` CLI. Install a wheel/release containing that change with its
`[control]` extra; the original 0.4.2 registry artifact predates it. The step-5
observer additionally requires [OpenForma #101](https://github.com/Mapped-Assembly/OpenForma/pull/101).
OI-only scene use still requires no OpenForma server.

## Explicit lifecycle

```ts
import { OpenFormaClient } from 'open-industries/openforma';

const runtime = new OpenFormaClient({
  endpoint: configuredServerURL, // Required origin/base prefix; no default port.
  machineId: selectedMachineId,
  timeoutMs: 3000,
});
const capabilities = await runtime.connect(); // Read-only; validate before ownership.
// Choose exact registered action IDs and parameters from capabilities.machine_package.
await runtime.claim('My application'); // Does not arm or take over another owner.
try {
  await runtime.command({ op: 'arm' }); // Explicit authorization by the host application.
  const accepted = await runtime.command({
    op: 'action', action_id: selectedActionId, parameters: declaredParameters,
  });
  // While controlling a machine, the application must call heartbeat at an interval
  // below capabilities.definition.timing.heartbeat_ms, including while thinking.
  await runtime.command({ op: 'heartbeat' });
  const state = await runtime.snapshot();
  const receipt = await runtime.actionStatus(accepted.run_id!);
  // A running receipt requires more observation; no fabricated completion or fallback.
  console.log(state, receipt.status, receipt.evidence);
} finally {
  try { await runtime.release(); } finally { runtime.dispose(); }
}
```

The snippet shows individual operations, not a long-lived heartbeat scheduler.
Applications must serialize control calls and maintain heartbeat cadence. Concurrent
control calls fail with `control_request_in_progress`; there is no hidden queue.
The upstream lease and watchdog rules remain authoritative. Read-only reconnect, ordered
subscriptions, resync and bounded event queues are described in [runtime-sync.md](runtime-sync.md).

- `connect()` validates protocol, identity, axis units/joint graph, declared actions
  and timing. Returns an isolated copy. It never claims, arms or executes.
- `claim(name, {takeover: true})` is the only explicit takeover path.
- `command()` supports arm, disarm, heartbeat, whole-machine hold and declared
  actions. Action parameter keys and finite bounds are checked before transport;
  the runtime still performs its own authorization/readiness validation.
- Each command obtains a current lease and consumes a monotonic sequence number.
  Network errors are never automatically retried: delivery may be unknown. Read
  authoritative state and decide recovery explicitly.
- `snapshot()` preserves commanded, target, simulated and measured values, including
  null (unknown). Virtual feedback cannot claim measured positions.
- `actionStatus(runId)` preserves the upstream receipt. Unknown runs and HTTP
  rejections become errors with the server reason and status.
- `cancel()` issues **whole-machine hold**, affecting the active action/coordinated
  group. There is no run-scoped cancellation in this contract. Inspect its receipt
  afterward; hold is not a promise of a physical emergency stop.
- `release()` disarms/releases upstream. A failed response retains local session
  state for explicit recovery. An ambiguous lost response may mean it already released.
- An AbortSignal or request timeout cancels local waiting, not remote execution.
  `dispose()` aborts local I/O and forgets the session; it does not promise a remote
  stop. Prefer an acknowledged release before disposal; otherwise surface the failure.

Default HTTP uses fetch without cookies or redirects. Supply a `RuntimeTransport`
for host-managed authentication or proxying. Browser use requires a trusted
same-origin proxy or upstream CORS configuration; the SDK does not bypass browser
security or add wildcard CORS. Never publish the local control host unprotected.
Transport receives a bounded-lifetime AbortSignal and must honor it. A transport
that ignores abort may still deliver a request after local waiting ends.

## Joint mapping and units

`mapJointObservations(capabilities, snapshot, bindings, options)` requires explicit
`{axisId, entityId}` bindings, a `source` (`commanded`, `simulated`, `measured`) and
`sourceUpAxis` (`Y` or `Z`, right-handed). It converts mm to m, degrees to radians,
and Z-up vectors `(x,y,z)` to OI Y-up `(x,z,-y)`. Joint origin, axis, sign, stable
joint ID and parent axis are retained. Unknown feedback stays null. Missing or
duplicate bindings are rejected. Commanded observations remain labelled commanded.

The output contains **joint coordinates**, not observed world body transforms.
No forward kinematics or body-pose solver is invented here. The consumer must bind
entity IDs to its own scene and use a compatible declared joint hierarchy, or await
upstream observed body poses. Render interpolation cannot update runtime truth or
complete an action. Unsupported bindings never silently teleport geometry.

## Evidence and reproduction

```bash
npm ci
npm run test:sdk:runtime
npm run prepack
OPENFORMA_CHECKOUT=/absolute/path/to/pinned/OpenForma node scripts/sdk-consumer-test.mjs
```

The integration launcher imports the unchanged upstream HTTP host; it only loads
two JSON machine packages and binds an ephemeral loopback port. A fresh npm
consumer uses the installed SDK against that server. Fixtures are a one-axis
slide and a two-axis rotary/linear parent chain, both explicitly **ideal virtual
kinematics**, with declared parameterized actions. Checks cover disarmed rejection,
explicit claim/arm, leases/heartbeats, observed completion receipts, simulated
feedback, hold interruption and release. They establish protocol integration, not
collision, grasp, material transfer, physical measurement, or the independent
consumer benchmark of part 7.

Unit tests additionally cover invalid versions, identities, units and provenance;
unknown/out-of-range actions; malformed acknowledgements; transport loss without
retries; request abort/timeout; concurrent command rejection; disposal; and SI/frame
mapping. Packed checks verify both entrypoints, TypeScript NodeNext declarations,
headless imports, and browser bundles. See `.github/workflows/sdk-openforma.yml`.
