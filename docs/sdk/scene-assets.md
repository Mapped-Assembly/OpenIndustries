# Scene, assets and SpaceIR SDK

Part 2 of #119, tracked in #124. These APIs are available from a locally packed
artifact; this change does not publish or establish ownership of an npm release.

```sh
# Maintainer checkout: build JS, declarations and the private material engine.
npm ci
npm pack
# In a separate consumer directory (no OI source checkout required):
npm install /absolute/path/to/open-industries-0.1.1.tgz
```

The package retains its existing name/version pending the release decision in
part 6. Use the local tarball, not an assumption that registry v0.1.1 has this API.
Node >=22.16 and ESM are supported. Browser consumers use a bundler. Declarations
resolve in strict TypeScript NodeNext and bundler mode. Three.js remains external
to the SDK bundles. React and server dependencies are still installed with the
legacy application package, but the SDK entrypoints do not import them. Supabase
is an optional peer and is not installed by the default consumer install.

| Entry | Public operations |
| --- | --- |
| `open-industries/scene` | `parseScene`, `loadScene`, `serializeScene`, `editScene`; existing manifest, workspace and keyframe functions/types |
| `open-industries/assets` | `parseAsset`, `finalizeAsset`, `digestBytes`, `scrubPortableData`; Asset/Part/frame types |
| `open-industries/space-ir` | Existing SpaceIR validation, topology, coordinates, canonical JSON and provider metadata; `compileSpaceIR` and typed diagnostics |
| `open-industries/renderer` | Part 3 viewport API |
| `open-industries/sensors` | Part 3 synthetic camera API |

## Load and edit a portable scene

```js
import { loadScene, serializeScene, editScene } from 'open-industries/scene';

export async function moveAuthoredInstance(sceneJson, instanceId, position) {
  const edited = editScene(sceneJson, draft => {
    const instance = draft.instances.find(item => item.id === instanceId);
    if (!instance) throw new Error('Unknown instance');
    instance.position = position;
  });
  const workspace = await loadScene(edited);
  return serializeScene(workspace);
}
```

This changes **authored scene state**. It does not execute a machine command,
teleport a runtime entity, validate physical support or establish a successful
action. Runtime commands and authoritative state belong to parts 4/5.

`parseScene` accepts a JSON string or object, sanitizes portable data using the
existing policy, validates the native `astra.scene` v1 contract and any bundled
geometry, and returns a copy. `editScene` edits a copy then validates the result;
an invalid edit does not mutate its input. `serializeScene(workspace)` includes
geometry by default. Pass `false` for a reference-only manifest.

`loadScene` resolves embedded geometry first. For reference-only scenes, inject
an explicit resolver returning a compiled `Asset` object:

```js
import { loadScene } from 'open-industries/scene';

export async function loadFromCatalog(manifest, readExactAsset) {
  return loadScene(manifest, async (reference, versionId) => {
    return readExactAsset(reference.id, reference.source.digest, versionId);
  });
}
```

The SDK never infers filesystem paths, services, ports or credentials. Each
asset/version is resolved once per load. Source identity/revision mismatches,
invalid triangles, missing geometry and resolver failures reject the load.
Version bindings remain exact; unversioned geometry cannot satisfy a versioned
instance. Legacy workbench placeholder behavior is preserved internally, but
`loadScene` does not return fabricated placeholder geometry.

`parseAsset` validates already compiled JSON geometry, preserves its coordinate
frame and returns a defensive copy. It shares the parser now used by the cloud
storage wrapper and workspace hydration. `finalizeAsset` is the existing
geometry authoring helper and **normalizes coordinates/mutates part vertex
arrays**; use `parseAsset` to validate stored assets. Source digests retain
producer provenance; they are not automatically a digest of serialized mesh
JSON. STEP/WASM conversion is not part of this compiled-geometry API.

## Compile SpaceIR

```js
import { compileSpaceIR } from 'open-industries/space-ir';
import { serializeScene } from 'open-industries/scene';

export async function compileSpatialDocument(document) {
  const result = await compileSpaceIR(document);
  return {
    scene: serializeScene(result.workspace),
    sourceSha256: result.source_sha256,
    bindings: result.bindings,
    diagnostics: result.diagnostics,
  };
}
```

Compilation reuses the existing deterministic compiler. Uncalibrated pixel
frames and invalid references fail explicitly. Generated planning geometry is
not surveyed or code-certified. Stable IDs, source revision bindings, metre
units, Y-up geometry and unresolved evidence retain their existing semantics.
Scene room dimensions are width/depth/height; pose rotations use degrees.

## Packaging and validation

`npm pack` builds SDK JS/declarations and the private material-science package.
`bundledDependencies` places the compiled private material engine and its
transitive dependencies in the tarball, so installation does not reach a sibling
checkout or a private registry. The `file:` dependency remains a development
link only. The OCCT preparation script resolves hoisted dependencies through
Node rather than assuming repository-shaped node_modules directories.

The initial package allowlist preserves application/CLI sources and resources.
It is not a minimal headless distribution. The final release workflow, optional
app dependency policy, registry authorization and version bump remain part 6.
The optional [runtime/OpenForma adapter](runtime-openforma.md) is a separate public subpath. No Python physics is bundled.

See [WASM distribution profiles](wasm-profiles.md) for the packed runtime checks.

Run `npm run test:sdk` for SDK fixtures plus a fresh temporary tarball consumer.
The consumer runs normal install scripts, imports all five subpaths without DOM
globals, roundtrips a compiled SpaceIR scene, checks strict NodeNext declarations,
bundles browser imports with no checkout/cloud/Node-only dependencies, loads the
private material engine, checks installed OCCT WASM and invokes CLI help.
`npm run test:sdk:viewport` runs the standalone browser lifecycle tests.

Local evidence (2026-12-02): four SDK scene tests, two standalone browser tests,
strict external TypeScript check, isolated browser bundle, normal packed install,
full application build, existing SpaceIR and portable-scene regressions, and
16 material-engine tests plus the material authority integration test passed.
The preserved application/resources tarball measured approximately 26.1 MB
compressed / 45.8 MB unpacked (1,568 files before this evidence paragraph).
The private material package and Zod were present in the tarball. Live Supabase
storage smoke verification was unavailable because test credentials were not
configured; portable/cloud bundle parsing is covered locally. The tsx CLI hit
an environment IPC restriction, so the smoke was retried via `node --import tsx`
and reached the explicit missing-credentials check. Browser validation used the
same separately installed Chromium binary documented in the viewport evidence.


## Optional cloud integration

Default SDK installation, scene files, the local asset library, the viewport,
and the local persistent scene backend do not require Supabase, an account,
network storage or cloud environment variables. Persistent MCP scene tools still
require the existing explicit `OI_SCENE_TOOLS_ENABLED=true` opt-in, and now default
to SQLite/local files. A configured cloud backend never silently falls back to local.

To opt into cloud features, install `@supabase/supabase-js`, configure
`VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`, and select
`OI_SCENE_BACKEND=supabase` for MCP. Browser object storage additionally requires
`VITE_CLOUD_STORAGE_ENABLED=true`; authentication configuration alone does not
enable object uploads. These browser variables are build-time configuration.
The source checkout has Supabase as a development dependency for building and
testing the optional integration; packed SDK consumers do not install it unless
requested. Cloud clients are loaded only when configured/requested, with a clear
installation error if a selected integration is missing.

The isolated consumer test asserts Supabase is absent, exercises SDK imports,
CLI help and default local scene discovery, then explicitly installs the peer
and checks cloud client creation. Mock cloud behavior is covered by the existing
MCP fixture tests; no live account is required for those checks.

Optional-cloud validation also passed: the packed consumer had no Supabase
package, SDK/CLI/local scene discovery worked, explicit peer installation enabled
cloud client construction, and local/cloud MCP integration suites passed. A
production browser test imported geometry and restored its local draft with all
external HTTP services blocked and zero auth/database/object-storage requests.
Live hosted cloud testing remains separate from these fixture/local checks.

For independent installed-browser coverage and the expanded branch regression
results, see [E2E evidence v1](e2e-v1.md). Run `npm run test:sdk:e2e` after installing
Playwright Chromium to exercise the complete packed SDK browser flow.

## Scene colors

Rust asset references may provide `color_rgb: [r, g, b]` in linear RGB (finite channels from 0 to 1). This overrides imported part colors for that reference. Missing colors preserve imported part colors, or use white for uncolored geometry. Appearance changes invalidate mesh and thumbnail display caches. Native services must support the optional field (FormaRust PR #45).
