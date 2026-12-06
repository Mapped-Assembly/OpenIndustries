# State viewer migration

The root URL now mounts RustWorkbench. `runtime=rust` remains an alias; `runtime=wasm` and the old `runtime=openforma` alias mount the shared Rust execution display. No legacy workspace or local scene writer mounts on any route.

Deleted ownership: server/simulation, game services, field-lab services, local/cloud scene mutations and history, services/embodied, tools/native-runtime, legacy React workspace, keyframe evaluation/writes and synthetic object-motion GIF generation. Their packages, launch scripts, deployment definitions and CI jobs were removed. Prior runtime assets and databases are not migrated or modified by this code change.

The static server deliberately rejects all old /api requests with 410. MCP publishes only the existing Rust tools. The CLI uses the same callRustTool transport. Neither creates a local fallback scene or database when Rust is unavailable. Pure import/validation, geometry projection, camera controls and rendering remain OI responsibilities.

Connection failures retain confirmed geometry, cancel uncommitted previews, mark the connection stale and disable edits/saves. Retries of an uncertain command keep the exact original command identity. Independent-client changes invalidate stale drafts. Native identity changes require explicit reconnect.

The viewer's unrelated 128-entity cap was removed. Versioned native assets can repeat across warehouse-sized scenes without an arbitrary editor limit. Geometry integrity checks remain. Thumbnail rendering reuses identical isolated assets instead of rendering the entire warehouse for every card.

Tests cover 1,200 placed instances, exact observed poses and visibility, input immutability, missing-geometry rejection, refused authored motion, Rust-only MCP discovery and missing-authority rejection. Existing native integration exercises edits, conflicts, revision ordering, receipts, restart identity and connection loss. The Rust/MuJoCo worker acceptance test checks genuine execution separately from display.

This intentionally removes prior simulation/game products from OI. It does not port their domain-specific rules into Rust or claim their scenarios still execute. OpenForma authoring and the already shared Rust native/WASM execution path remain the supported owners.

The companion FormaRust capacity change raises the native HTTP entity budget to 4,096 and separately retains the 128 asset-version budget. Older services still enforce their advertised 128-entity limit; OI does not bypass it. The 1,074-instance OpenForma warehouse was checked against the updated native service.

### Asset colors

Native scene asset references accept optional `color_rgb: [r, g, b]` in linear RGB,
with finite channels between 0 and 1. For example, `[0.7, 0.15, 0.03]` gives a brown-orange
asset. Omitted colors leave uncolored geometry white; existing imported part colors
are preserved unless the scene supplies an override. The scene owns this appearance,
separate from immutable CAD geometry. Save/reopen retains it, and replacement CAD
versions inherit the selected base appearance. OI uses the same colors for viewport
geometry and thumbnails.

The warehouse example preserves the original GIF palette. See
[evidence/warehouse-palette.json](evidence/warehouse-palette.json) for the source
RGB values, converted linear scene colors, and source preview digest. Explicit
warehouse colors take precedence over the white fallback. The screenshot shows
the native service rendering that palette; camera and lighting differ from the GIF.

## Authored coordinate fidelity

The viewer does not synthesize a floor, wall outline, or centered room from room dimensions. The 3D viewport and 2D plan frame visible authored geometry, including translated, elevated, and rotated instances. Reference grids are explicitly labeled, off by default, and display-only; asset provenance never toggles them. The plan grid spans the current view, not an inferred property boundary.

First-person navigation is a free inspection camera. Its initial viewpoint is chosen from observed geometry bounds and checked for obvious overlap; the viewer does not enforce an invented room boundary or claim collision safety. Camera framing resets when changing scenes.

STEP and Form geometry retains its authored local origin. `finalizeAsset` and STEP import options allow explicit `origin: 'ground-center'` for callers that intentionally want normalization. The SpaceIR wall compiler selects that option because it defines its segment placement relative to a grounded wall; raw imports do not. Existing portable asset coordinates remain unchanged.

Legacy automatic asset placement and local pose animation are removed by this branch. Placement remains an explicit Rust command. Regression coverage includes nonzero local origins, translated/rotated/elevated scenes, hidden outliers, free navigation, generated-vs-imported provenance, and browser framing after switching between scenes with identical dimensions.
