# Rust-backed scene editing

For generated asset versions, design edits, job status and automatic geometry refresh, see [Generate/edit assets](rust-asset-authoring.md).

Open `/` and choose a storage destination. The root defaults to offline editing. Existing `/?runtime=rust` service links still work. The browser package includes the [matching Rust core](https://github.com/Mapped-Assembly/FormaRust/commit/d57ec44d467427e143d0e11a548becfd64c5455e). For shared editing, build the service from that revision or a compatible successor. Older services cannot commit timeline or portable document edits.

## Offline editing

Open `/?runtime=rust&storage=browser` or select **Offline Rust/WASM** under **Scene storage**. Serve the OI app locally to work without internet access. The bundled WASM editor handles commands, validation and undo. No FormaRust service is required. Create a scene or import a project. Reopen it by ID on the same browser origin.

IndexedDB stores each committed snapshot. Another tab can read the new revision. Reopening or accepting a revision from another tab starts a new undo history. Download an offline snapshot before clearing site data. Load it under its original ID on a fresh origin. Browser scenes and service scenes are independent. Choosing a destination takes effect when you open or create a scene. Service-backed asset jobs and machine observations require the service.

## Start and connect

In the matching FormaRust checkout, run the service with the OI origin allowed.

```bash
cargo run --locked -p forma-service -- serve --port 0 --allow-origin http://127.0.0.1:5173
```

Start OI using `npm install` and `npm run dev`, then open
`http://127.0.0.1:5173/?runtime=rust`. Enter the exact endpoint reported by Rust.
The allowed origin must match the actual OI URL, including hostname and port.

Use an already loaded scene ID and **Connect**, or select a new scene ID and
**Load OI scene file**. The checked-in portable example is
`scripts/fixtures/rust-scene/room-table.oi.json`, produced by OI's own Form importer
and also used by FormaRust's core tests. Loading is create-only: an existing ID
must be connected to rather than overwritten.

## Editing flow

1. Select an instance or work zone through the 3D viewport, 2D plan, or hierarchy.
2. Enable **Edit mode**. Numeric fields show parent-relative meters and XYZ degrees.
3. Drag an object in **2D Plan**, or edit its numeric position/rotation. These are
   local previews. Use **Apply** to submit the versioned command to Rust.
4. **New work zone** previews a scene-relative rectangular region. Change dimensions
   numerically or drag the yellow corner handle in plan view, then Apply.
5. **Cancel** or Escape discards a preview; pointer cancellation discards a resize.
6. **Undo** and **Redo** submit Rust commands and display the resulting revision.

Existing parent-relative regions remain attached to their parent; rendering resolves
the whole frame chain. Plan drags convert back to parent coordinates, and resize
handles invert the projected region plane. Edge-on regions require numeric editing.
Creating/reparenting surface attachments and physical CAD changes are unsupported.
The CAD/surface button is explicitly disabled. Planning regions are labeled render
overlays, not physical assets or collision geometry.

Scene snapshots and capabilities are polled every 1.5 seconds. Python/service edits
appear without reopening the UI. An external revision change cancels stale previews
with a message; a command conflict refreshes the scene for deliberate reapplication.
If a command response is lost, **Retry exact command** retains its ID, payload and
expected revision rather than inventing another edit. Reconnecting explicitly starts
a new UI session and discards an uncertain pending request; inspect the scene first.

The **Read-only session** switch disables local editing. Server capability flags are
also respected; this UI switch is not server-side authorization. On disconnection or
invalid/unavailable geometry, the last good view remains and edits are disabled.
Exact bundled geometry is required: the source archive supplies geometry only,
while current Rust transforms/regions are authoritative. No source placement replay
or silent missing-geometry substitution occurs.

Offline snapshots persist in IndexedDB. A shared service needs durable storage and an explicit save to survive a restart.

## Verification

```bash
npm run build
npm run test:plan
npm run test:rust-scene
# Build FormaRust's service first; the browser test starts/stops its own service and Vite.
FORMA_SERVICE_BIN=/absolute/path/FormaRust/target/debug/forma-service npm run test:rust-scene-browser
```

Install Playwright Chromium with `npx playwright install chromium` or supply
`CHROME_PATH=/absolute/path/to/chromium`. Python 3 is required for the independent
client check. `OI_TEST_PORT` overrides the default test UI port 5178.

The browser test exercises real TCP requests, Python observation and writes, 3D/plan
selection, numeric edits, drag cancellation, work-zone creation/resizing, undo/redo,
read-only controls, real revision conflicts, a lost-response retry, malformed snapshot
handling, disconnection and legacy OI import. It asserts the Rust revisions and data,
not just rendered labels. The adapter test checks parent transforms and inverse
resize projection as well as immutable source data and missing geometry rejection.

Adapter regressions run in OI's scene-authoring CI. The cross-repository browser test
requires an explicitly supplied real FormaRust binary; it does not substitute a fake
server when the private repository's artifact is unavailable.

Actual browser evidence (illustrative table geometry from the OI import fixture):

![Rust-backed OI editing session](evidence/rust-edit-mode.png)

## Save and reopen

With `forma-service serve --data-dir ./scene-data`, use **Save scene** after Apply. Saves require the displayed revision and are disabled for previews, uncertain commands and read-only sessions. After restarting the service, enter the same scene ID and choose **Open saved scene**. Opening does not replace an existing live scene; use Connect for one already loaded. Undo/redo history clears on reopen. Save failures are displayed; no autosave is implied.

The FormaRust installed demo bundles a pinned build of this UI, the service, fixture and Python wheel. Its launcher reopens the saved demo automatically. Validate the extracted archive with `FORMA_DEMO_ARCHIVE=/absolute/demo.tar.gz node scripts/installed-demo-test.mjs` (Playwright browser required; optional `CHROME_PATH`). This test creates a fresh venv outside the repositories, installs offline, edits/saves through the built UI, restarts both servers and compares the entire scene using the installed Python client.

## Workspace and session identity

Use the matching identity-aware FormaRust service. RustClient negotiates identity
version 1 from health, retains the workspace and service-session IDs, and sends both
on every subsequent request. A restart or different workspace at the same address
fails closed. Polling and retry never auto-rebind. Explicitly reconnect, inspect the
scene and submit a new edit; do not blindly replay a pre-restart uncertain command.
A fresh RustClient may receive an expected workspace ID as its second constructor
argument. Legacy services without identity support are rejected before writes.

The service-level client integration test needs no browser:

```bash
FORMA_SERVICE_BIN=/absolute/path/forma-service node --import tsx scripts/rust-identity-test.mjs
```

It reuses the same port for restart and replacement, asserts stale writes cannot
commit, and verifies explicit reconnection and expected-workspace checks.

## Moving an existing workspace into FormaRust

Open **Import equipment or copy a workspace**. Check the destination endpoint and choose an unused scene ID. The service receives the geometry and project data. Choose a service you trust.

- Select Forma JSON and STEP files together to create a scene. Set the STEP axis and scale before selecting files.
- **Copy active browser draft** reads the current account's active draft on this browser origin. Open the desired room under **Saved rooms and project files** first.
- **Copy cloud scene** resolves an OI link using the configured cloud project. Sign in under **Saved rooms and project files** first for private scenes. A pinned link copies that revision. The copy has independent history.
- Use **Save scene** on a durable service to keep the result across restarts. Copying leaves the source untouched. Reusing an existing ID fails.

Open **Export…** for three choices:

- **Back up workspace** — a native `.forma.zip` with hierarchy, pinned assets and attached files, or an offline `.rust.json` snapshot in browser storage.
- **Share scene** — a portable `.oi.json` with the committed placement and geometry of flat imported scenes. Use workspace backup for native hierarchy, versioned assets, dependencies and regions.
- **Export selected equipment** — the selected equipment's Forma source design and BOM (`.forma.json`), when available. Referenced CAD files remain separate.

The GIF studio button and panel have been removed. Live runtime motion is separate from the saved layout.

## Timeline, room tools and cloud revisions

Enable **Edit mode**. In the inspector, open **Animation timeline** to scrub, play, or edit instance and component keys. Rust validates tracks, stores them in snapshots and handles undo and redo. OI samples the authored poses for display and GIF export. Reset playback to see the base layout. Machine execution uses its own physical observations.

For flat portable projects, **Room and equipment** supports dimensions, instance changes, additional imports, inspection files, Forma generation and preset spaces. **Cloud scenes and revision history** uses explicit saves, revision comparisons, sharing, conflict checks and restore. A restore adds a new cloud revision. Switching storage destinations does not synchronize independent scenes. Native hierarchy, dependency bindings and versioned assets require native storage.

**Saved rooms and project files** opens `/?storage=rooms`. Old project bookmarks resolve here. Draft recovery, authenticated rooms, local revisions and share links use the shared viewport, timeline and inspector. Room drafts and named Rust snapshots keep their separate storage and revision histories. Use **Copy active browser draft** or a portable export to transfer a project.

To regenerate the vendored package, run `scripts/build-browser.sh` in the matching FormaRust checkout, then run `npm pack` in `bindings/browser`. Replace the archive in OI's `vendor/` directory and refresh its lockfile integrity before running `npm ci`.
