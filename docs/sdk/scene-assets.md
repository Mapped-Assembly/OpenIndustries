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
legacy application package, but the SDK entrypoints do not import them.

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
No runtime adapter or Python physics is bundled here.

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
