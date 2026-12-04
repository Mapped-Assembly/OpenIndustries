# Integrated scene entry-point audit

Audit baseline: OpenIndustries 688dd2c, FormaRust a33fe22c, OpenForma f96cd0c.
Tracks [OI #139](https://github.com/Mapped-Assembly/OpenIndustries/issues/139),
[FormaRust #26](https://github.com/Mapped-Assembly/FormaRust/issues/26), and
[OpenForma #104](https://github.com/Mapped-Assembly/OpenForma/issues/104).

For a Rust session, FormaRust owns scene revisions, layout commands, publication,
and persistence. OI owns interaction drafts and rendering; OpenForma owns asset
construction and its versioned artifacts. A draft or cached projection must never
become an alternative saved scene during disconnection.

| Entry point | State owner and boundary | Audit result |
| --- | --- | --- |
| `src/main.tsx`, Rust mode | Mounts `RustWorkbench`, bypassing the standalone App bootstrap | Standalone stores are not mounted as integrated scene writers |
| `src/components/rust-workbench.tsx` | Drafts are local; commands and save go through RustClient | Fixed pending-command retry ignoring read-only mode and edit capabilities |
| `src/components/rust-asset-jobs.tsx` | Jobs and publication use the connected Rust client | OpenForma output becomes scene state only through host publication |
| `src/lib/rust-scene.ts` | Snapshot projection and immutable geometry cache | Removed separate geometry fetch path; binary reads now carry the same pinned workspace/session identity as JSON commands |
| `src/sdk/scene.ts` | Parsing, serialization and in-memory manifest editing | Standalone document operations, not writes to a connected Rust scene |
| `server/mcp-scenes.ts` | Explicit local/Supabase backend | Separate standalone scene stores; unsupported backend names fail rather than silently selecting Rust |
| `server/mcp-rooms.mjs` | Local room JSON creation | Explicit local output, not an edit to an open Rust session |
| OpenForma `forma_core/assets/local_authoring.py` | Immutable asset construction/version output | Does not commit the host scene |
| OpenForma `apps/api/opencode_mcp.py` | Scoped project authoring and process-runtime commands | Separate project/process state, not a Rust scene writer |

## Regression evidence

- Renderer tests retain immutable asset-version cache and exact geometry conversion checks.
- Real-service identity test attempts geometry loading with a stale client after a
  same-port restart: it must reject with `IDENTITY_MISMATCH` and leave the cache empty.
  A fresh client can read binary response bytes.
- Browser test loses a committed command response, toggles read-only, verifies
  retry is disabled, then explicitly leaves read-only and retries the same command.
  The existing receipt assertion checks that it does not apply twice.
- The production build checks the shared transport and editor changes together.

The read-only checkbox is a UI policy, not authentication. Identity headers are
concurrency preconditions, not credentials. An already submitted command may
finish after the checkbox changes; read-only prevents new retries.

## Remaining work

This audit does not close the epics. Standalone SDK/MCP scene creation has not been
migrated into the Rust service. A future connected MCP/SDK adapter must use the
same explicit workspace/session client and authoritative commands, with no local
fallback on failure. Runtime/process ownership and package/schema conformance
still need their broader cross-repository acceptance matrix. Layout retry receipts
remain session-scoped; durable retries require a separate service design.
