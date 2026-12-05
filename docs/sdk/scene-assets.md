# Read-only scene and asset SDK

Build with `npm ci && npm pack`. Install the resulting tarball in a Node >=22.16 ESM project. Three.js is external to SDK bundles; `@forma/runtime` is bundled for shared Rust scene/execution authority.

- `/scene`: parseScene, loadScene, serializeScene and static pose projection.
- `/assets`: parseAsset, finalizeAsset, digestBytes, and scrubPortableData.
- `/space-ir`: declaration validation and read-only geometry projection.
- `/renderer`: createViewport accepts already-observed ViewportFrame values.
- `/sensors`: explicitly synthetic camera captures.
- `/rust`: RustSceneSession sends scene, asset-publication and save requests to the selected authority.
- `/runtime`: shared @forma/runtime worker and scene bindings.

No local editScene, appendAssets, writeKeyframe, physical execution engine, SQLite scene authority or cloud mutation fallback is exported. SerializeScene exports supplied data; it does not commit a scene or imply persistence. Unsupported authored motion is rejected. Changes go through RustSceneSession commands.

The parser preserves source geometry identity/version checks. Missing assets fail; no placeholders are returned as complete SDK scenes.
