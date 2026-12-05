# Generate, edit and observe assets in OI

Implements the OI portion of [FormaRust #13](https://github.com/Mapped-Assembly/FormaRust/issues/13), extending the existing Rust workbench and selection/hierarchy. Requires FormaRust's verified artifact endpoint and the installed OpenForma adapter from Epic 2. No new chat service or second scene store is introduced.

## Start and use

Follow FormaRust's `docs/openforma-adapter.md` for the pinned Python package environment, then start the service with the UI's exact origin:

```sh
forma-service serve --port 0 --data-dir ./scene-state \
  --asset-workspace ./forma-workspace \
  --openforma-python /absolute/path/to/venv/bin/python \
  --allow-origin http://127.0.0.1:5173
```

Start this OI build with `npm run dev` and open `http://127.0.0.1:5173/?runtime=rust`. Enter the printed service endpoint and a scene ID. Use **New empty scene**, **Connect**, **Open saved scene**, or the existing OI file import. The full installed one-command launcher is #14; this does not claim to ship it.

1. Turn on **Edit mode**. The inspector's **Generate / edit assets** section starts with an explicitly labeled table declaration example. Change the name/declaration or use the first-box width control; the actual installed author executes the declaration.
2. Click **Generate asset**. Observe queued/running/progress and terminal success, failure or cancellation. Authoring success leaves the scene unchanged.
3. Click **Apply authored version**. Rust validates and commits it. OI loads the exact registered geometry automatically, then installs the complete new snapshot. The generated instance becomes selected.
4. **Add another instance** explicitly creates a second instance pinned to the same immutable version, offset in its current parent frame. It does not regenerate the asset.
5. Select the original in the viewport or hierarchy and click **Edit selected asset**. OI reads that exact version's verified source declaration. Change the width or other declaration fields and click **Submit asset edit**, then **Apply authored version**.
6. Only the captured selected instance changes version. The inspector and hierarchy show its pin. Camera, instance placement and valid instance selection remain intact; raw triangle/part-index selection is cleared on geometry replacement because it is not semantic mapping evidence.

Placement and work-zone controls continue to issue normal Rust layout commands. Design authoring uses `/v1/jobs`; publication uses `/publications`. Read-only mode, layout drafts, disabled service capabilities and an out-of-date display disable new asset mutations.

## Versions, rendering and failures

OI accepts Rust snapshots 0.1.0–0.4.0. Legacy bundled assets use the existing OI hydration path. Authored versions are cached separately by asset ID, filesystem version and manifest digest, so two instances can show different versions of one asset.

`GET /v1/scenes/{scene}/assets/{asset}/versions/{version}/preview` returns verified binary STL. `/specification` returns the verified declaration. Rust exposes only versions registered in that scene, verifies all manifest/artifact hashes, and returns the bytes it actually verified. The endpoints share the existing loopback Host/Origin policy. There is no arbitrary filesystem fetch or implicit latest version.

STL positions are converted from Z-up millimeters to Y-up meters with `[x,z,-y]/1000`; they are never recentered. The viewport displays derived STL geometry from the authoritative STEP asset, not a screenshot or invented dimensions-only placeholder.

All required meshes must load before a displayed snapshot changes. If loading fails after publication, the old display stays intact and OI separately reports its displayed revision and the newer service revision, with **Retry geometry loading**. A display failure never rolls back the already committed server scene. Automatic polling can also recover once the exact files become available.

A stale publication shows **Reapply to current revision** after refreshing from Rust. Reapplication reuses the authored result and creates a new publication attempt; it does not regenerate CAD. Transport-uncertain authoring/publication/copy requests retain their original payload and ID for **Retry exact request**. Cancel authoring is available for queued/running work; failed and cancelled jobs never enter the scene.

Unresolved dependencies show affected entity IDs, stable reasons and remediation from #12. Runtime-bound replacement remains blocked without a refresh adapter. Semantic mapping is not inferred in the browser. There is no free-form LLM provider in this build: structured declarations work independently of a chat framework.

The panel tracks its current request in this UI session. Reconnecting/reloading does not enumerate or resume all historical jobs; workspace job recovery/navigation remains part of #15. Geometry files and authoritative job states stay owned by the service and configured workspace.

## Verification

```sh
npm run build
npm run test:rust-scene
FORMA_SERVICE_BIN=/absolute/path/forma-service npm run test:rust-scene-browser
FORMA_SERVICE_BIN=/absolute/path/forma-service \
FORMA_OPENFORMA_PYTHON=/absolute/path/venv/bin/python \
npm run test:rust-authoring-browser
```

Install Playwright Chromium (`npx playwright install chromium`) or set `CHROME_PATH` to a compatible executable. The browser acceptance test starts isolated real services and a temporary asset workspace. It generates native table CAD, inserts two instances, edits one, forces an actual competing scene write, removes an actual STL to exercise display recovery, retries a lost publication response, cancels a real job, submits invalid input, and checks runtime-blocking diagnostics and camera preservation. It writes actual browser screenshots to `test-results/rust-authoring` (override `OI_EVIDENCE_DIR`). Tests use real service/author responses; network interception injects failures/races rather than fabricated success data.
