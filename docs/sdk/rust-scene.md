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

This slice covers scene observation, layout/dependency commands supported by Rust,
and explicit save. It does not expose asset-job publication, scene creation,
physical machine control or automatic planning. Those remain separate interfaces.

## Verification

`npm run build:sdk`, then set `FORMA_SERVICE_BIN` and run `npm run test:rust-mcp`.
The test uses the built SDK and a real stdio MCP process against a real service:
shared revisions, idempotent retries, conflicts, read-only policy, save/reopen,
wrong-workspace rejection, restart rejection and absence of fallback files.
