# OpenIndustries

A viewport and command client for **FormaRust**. OpenForma produces versioned CAD assets; Rust owns committed scenes, simulation, task execution and completion receipts. OI displays those states and submits explicit commands.

## Run

```sh
npm ci
npm run dev
```

Open the printed Vite address. The default page is the Forma state viewer. Import a static OI scene into the bundled Rust WASM core, create an empty Rust scene, or connect to the loopback endpoint printed by `forma start`. For a native service, include this UI's origin in `forma-service --allow-origin`.

Native snapshots and OI scene files can be imported through the file picker. Versioned native CAD references must be resolvable under the native service's configured asset workspace; an import never fabricates missing geometry. Save through Rust when the connected service supports durable saves. Browser WASM scenes are transient and do not claim disk persistence.

`/?runtime=wasm` displays a machine package executed by `@forma/runtime` in a worker. Run, Pause and Cancel go to that runtime. The UI draws observed native body poses and displays completion receipts; it does not advance a physics clock or compute task success.

## Ownership

| Concern | Owner |
| --- | --- |
| CAD generation, STEP/STL and immutable asset versions | OpenForma |
| Scene placement, edits, history and durable saves | FormaRust |
| Physics, action progress and task completion | FormaRust runtime |
| Viewport, selection, camera, inspector and uncommitted edit preview | OI |

The viewer retains its last confirmed display on connection failure, labels it stale and disables new edits. A lost command response remains uncertain until the same command receipt is resolved; OI never applies a local fallback. Draft poses are labeled previews and change the authoritative scene only after Rust accepts Apply.

## Agents and SDK

```sh
node server/openindustries-mcp.mjs
openindustries snapshot
openindustries command request.json
openindustries save 17
```

Set `OI_RUST_ENDPOINT`, `OI_RUST_WORKSPACE_ID`, and `OI_RUST_SCENE_ID` from the active native workspace. Writes additionally require `OI_RUST_WRITES_ENABLED=true`. MCP advertises only `openindustries.rust_*` tools; all use the same Rust session as the SDK. Missing configuration fails closed.

The npm package exports `open-industries/rust`, `/runtime`, `/renderer`, `/sensors`, `/assets`, `/scene`, and `/space-ir`. The scene module reads and serializes snapshots; renderer frames are supplied by the host. It does not provide an independent scene editor or keyframe execution engine. SpaceIR geometry compilation remains a read-only projection of its input declaration.

## Breaking removal

The old React workspace, local/cloud scene mutation backends, SQLite simulation scheduler, game/manufacturing engines, embodied controller, native Python execution/render appliance, and their deployment launchers have been deleted. No compatibility engine is kept behind the Rust client. The former `/api` routes return HTTP 410.

Existing files and databases on users' machines are not touched. Export static OI scenes from the previous release and import them into Rust; database migration and old authored-animation execution are not supplied. `editScene`, `appendAssets`, and `writeKeyframe` SDK helpers and the old scene/room CLI writes are removed. Send scene commands through `RustSceneSession` instead. Old animation tracks are explicitly rejected by the display projection; use observed runtime frames.

## Validation

```sh
npm run build
npm test
npm run test:sdk
npm run test:wasm-runtime
# Native integration tests require a built compatible FormaRust service:
FORMA_SERVICE_BIN=/path/to/forma-service npm run test:rust-mcp
FORMA_SERVICE_BIN=/path/to/forma-service npm run test:rust-scene-browser
```

See [the migration and verification notes](docs/state-viewer.md).
