# Shared Rust scene: SDK and MCP

Use this adapter when an agent must inspect and edit the exact scene shown by
OI's `?runtime=rust` dashboard. FormaRust remains the sole owner of revisions,
command receipts and saved scenes. The adapter never falls back to local JSON
or Supabase when the service is unavailable.

This is a new source/package entry point; use a package built from this change
until a release containing it is published. It requires the FormaRust identity
protocol (workspace/session version 1). The Rust service must already be running
and the scene loaded/opened, for example through the dashboard.

## Configure the authority

Use the explicit loopback endpoint printed by `forma-service`. Read its `/health`
response and select `identity.workspace_id`. Review this workspace ID and the
scene ID once in operator configuration; do not discover and silently replace
them on each agent request. Point the dashboard to that same endpoint and scene:

```text
http://127.0.0.1:5173/?runtime=rust&endpoint=http%3A%2F%2F127.0.0.1%3A8787&scene=shared
```

Ports and scene IDs above are examples. The client pins the service session on
first contact. A restart or replacement yields `IDENTITY_MISMATCH`; restart the
MCP process or create a new SDK session explicitly, inspect the snapshot again,
and review the next command. Workspace/session IDs are concurrency checks, not
credentials. Keep the service on loopback.

## TypeScript SDK

```ts
import { RustSceneSession } from 'open-industries/rust';

const scene = new RustSceneSession({
  endpoint: 'http://127.0.0.1:8787',
  workspaceId: process.env.FORMA_WORKSPACE_ID!,
  sceneId: 'shared',
  readOnly: false, // Defaults to true; writes require explicit opt-in.
});
const { scene: before } = await scene.snapshot();
const { capabilities } = await scene.capabilities();
if (!capabilities.operations.includes('set_instance_transform')) {
  throw new Error('This scene does not support placement edits.');
}
const instance = before.instances[0];
if (!instance) throw new Error('Load a scene with an instance first.');
const commandId = crypto.randomUUID();
await scene.command(commandId, before.revision, {
  operation: 'set_instance_transform',
  instance_id: instance.id,
  transform: { ...instance.transform, translation_m: [2, 0, 1] },
});
const { scene: after } = await scene.snapshot();
await scene.save(after.revision);
```

`RustClient` and `RustError` are also exported for low-level protocol integrations.
`RustSceneSession` provides the scoped, read-only-by-default agent interface. The
low-level client is the same transport used by the editor; it is not a read-only
sandbox. Scene units are meters, Y-up, right-handed; rotations are XYZ degrees.

## MCP configuration

Launch the existing `server/openindustries-mcp.mjs` entry point from the installed
package or checkout with these environment variables:

```json
{
  "OI_RUST_ENDPOINT": "http://127.0.0.1:8787",
  "OI_RUST_WORKSPACE_ID": "<reviewed workspace UUID from health>",
  "OI_RUST_SCENE_ID": "shared",
  "OI_RUST_WRITES_ENABLED": "true"
}
```

Omit the last setting for a read-only adapter. These tools deliberately have no
endpoint, workspace or scene argument: agents cannot retarget the configured
session through a tool call.

| Tool | Arguments | Result |
| --- | --- | --- |
| `openindustries.rust_scene_snapshot` | `{}` | Authoritative scene and revision |
| `openindustries.rust_scene_capabilities` | `{}` | Allowed operations/edit permissions |
| `openindustries.rust_scene_command` | `command_id`, `expected_scene_revision`, `action` | Rust command receipt |
| `openindustries.rust_scene_save` | `expected_scene_revision` | Service persistence result |

The legacy `astra.` namespace works through the compatibility entry point.
Existing standalone scene tools keep their local/Supabase semantics; they do not
edit the connected Rust scene. Use the `rust_scene_*` tools for this workflow.

## Conflicts and uncertain responses

- Preserve command ID, revision and action together. Within the same service
  session, retry that exact request after a lost response to recover its receipt.
- `REVISION_CONFLICT`: read current state and reconsider the edit. Do not blindly
  change the expected revision and resend.
- `IDENTITY_MISMATCH`: stop. Reconnect explicitly and review the reopened state.
  Command receipts are session-scoped, so never automatically replay across restart.
- `UNAVAILABLE`: report failure. There is no local save or cached-scene fallback.
- MCP returns `isError: true` plus structured error code, message, status and details.

The adapter covers scene observation, layout/dependency commands, explicit save,
and the asset-job/publication workflow below. Scene creation, physical machine
control and automatic planning remain separate interfaces.

## Verification

`npm run build:sdk`, then set `FORMA_SERVICE_BIN` and run `npm run test:rust-mcp`.
The test uses the built SDK and a real stdio MCP process against a real service:
shared revisions, idempotent retries, conflicts, read-only policy, save/reopen,
wrong-workspace rejection, restart rejection and absence of fallback files.

## Agent asset authoring and publication

Start FormaRust with its installed OpenForma worker, durable store and asset
workspace (`--openforma-python`, `--data-dir`, `--asset-workspace`). Read
`rust_asset_capabilities` first: `executor_available` means the worker is
configured, not that all native dependencies are healthy. Without a worker,
accepted jobs can remain queued. Polling is explicit and should be bounded by
your application; the SDK never waits or generates a replacement automatically.

| MCP tool | SDK method | Purpose |
| --- | --- | --- |
| `rust_asset_capabilities` | `assetCapabilities()` | Executor, supported declarations and publication capabilities |
| `rust_asset_job_submit` | `submitAssetJob(request)` | Generate or edit using a full declaration |
| `rust_asset_job_read` | `assetJob(jobId)` | Authoring status and separate application status |
| `rust_asset_job_cancel` | `cancelAssetJob(jobId)` | Cancel queued/running work |
| `rust_asset_specification` | `assetSpecification({asset_id, version})` | Verified exact-version declaration for editing |
| `rust_asset_publication_check` | `checkAssetPublication(request)` | Advisory validation with no scene/job/receipt mutation |
| `rust_asset_publish` | `publishAsset(request)` | Explicit insert, selected replacement, copy or revert |

All MCP tool names use the `openindustries.` prefix. They share the configured
workspace and scene with `rust_scene_*`. Reads/cancellation/publication of jobs
belonging to another scene return `SCENE_SCOPE`. Submit accepts no scene override.
Read-only configuration permits polling, specification reads and publication
preflight; it rejects job submission, cancellation and actual publication.

### Generate, then publish

Submit this structure to `openindustries.rust_asset_job_submit` (replace the IDs
and revision with your own reviewed values). The declaration below is a real
OpenForma solid input, with source dimensions in millimeters and Z up:

```json
{
  "job_id": "generate-block-001",
  "expected_scene_revision": 0,
  "scope": {"kind": "insert", "instance_id": "block-1"},
  "request": {
    "operation": "generate",
    "input": {
      "kind": "declarative",
      "specification": {
        "schema_id": "forma.solid-asset/1",
        "operations": [{
          "shape": "box", "operation": "add",
          "size": {"x_mm": 300, "y_mm": 200, "z_mm": 100},
          "center": {"x_mm": 0, "y_mm": 0, "z_mm": 50}
        }]
      }
    }
  }
}
```

Poll `rust_asset_job_read` with `{"job_id":"generate-block-001"}`. Stop on
`failed` or `cancelled` and report the service diagnostic. `succeeded` only means
immutable files were authored. The scene is unchanged until publication succeeds.
Read the returned `job.state.result.asset` to obtain the exact asset ID and version.

Submit `rust_asset_publication_check`, then `rust_asset_publish`, with this shape:

```json
{
  "command_id": "publish-block-001",
  "expected_scene_revision": 0,
  "source": {"kind": "job", "job_id": "generate-block-001"},
  "placement": {
    "kind": "insert",
    "instance": {
      "id": "block-1", "name": "Authored block",
      "asset_id": "<asset_id returned by job>", "asset_version": 0,
      "cloud_version_id": null, "parent_id": null, "visible": true,
      "transform": {"translation_m": [1, 0, 1], "rotation_xyz_deg": [0, 0, 0]}
    }
  }
}
```

Use the actual returned version instead of assuming zero. Preflight is advisory:
publication rechecks current revision, scope, exact artifact bytes and dependency
compatibility atomically. Publication automatically checkpoints the scene. The
same scene snapshot then reaches the dashboard through its normal refresh path.

### Edit a pinned version

Read the selected instance from `rust_scene_snapshot`, then fetch its exact
`asset_id`/`asset_version` through `rust_asset_specification`. Modify that full
returned declaration and submit a **new** job ID with:

```json
{
  "scope": {"kind": "replace", "instance_ids": ["block-1"]},
  "request": {
    "operation": "edit",
    "base": {"asset_id": "<selected asset>", "version": 0},
    "input": {"kind": "declarative", "specification": {"<full edited declaration>": "..."}}
  }
}
```

This fragment replaces scope/request in the job envelope; it is not a runnable
specification. Publication uses `source: {kind: "job", job_id: ...}` and
`placement: {kind: "replace", instance_ids: [...], base: {asset_id, version}}`.
The scope/base must match the job. Placement is preserved and unselected instances
retain their old version. There is no implicit replacement of all matching assets.

A `registered` publication source with an exact asset pin supports copying an
existing version or explicitly reverting to it. Runtime-bound or incompatible
replacements remain blocked; expose `details.unresolved` to the agent/user and
resolve the dependency instead of bypassing it.

### Retry and recovery

Retain job ID and full input together. Identical submission retries recover the
existing job; changed payloads under that ID fail. Retain publication command ID
and payload separately. A scene conflict does not discard the authored result:
inspect the current scene, review the intended replacement, then explicitly issue
a publication at that revision. Do not rerun CAD just because publication failed.

Publication receipts are durable. After an explicit reconnect and reopening the
saved scene, an identical publication can recover its original receipt. The
response's current `scene_revision` may be newer than `receipt.scene_revision`;
receipt recovery must not be mistaken for another application. No adapter call
reconnects or replays automatically. Cancellation is a logical fence, not an undo
or a guarantee every staged file has been removed.

This interface accepts declarative specifications, not arbitrary Python, shell,
file paths or a hidden natural-language generator. Agents must author valid
OpenForma declarations. Physical machine execution remains a separate interface.

`npm run test:rust-asset-mcp` uses the real installed author and actual stdio MCP.
Set `FORMA_SERVICE_BIN` and `FORMA_OPENFORMA_PYTHON`; add `-- --browser` to verify
generated v0 and selected v1 publication in the dashboard. Coverage includes
preflight nonmutation, immutable old versions, exact retries, conflicts/reapply,
read-only/scope rejection, missing files, dependency remediation, cancellation,
authoring failure and restart recovery.
