# SDK branch end-to-end evidence v1

Date: 2026-12-02. Product baseline: `c095323282876d3c22b5ca0e1a577fff64b64a92`
on PR #125 (`feat/sdk-2-scene-assets`). Tested from a fresh worktree and normal
`npm ci`, rather than reusing the implementation checkout's node_modules.
The accompanying changes add E2E coverage and repair a test timing assumption;
they do not change the product implementation tested below.

Environment: Linux, Node 24.22.3, Vite 6.4.3, separately installed Chromium at
`/tmp/chromium`, software WebGL. Browser tests used `CHROMIUM_EXECUTABLE_PATH`
or the existing `OI_CHROME_PATH` override. CI uses Playwright-installed Chromium.

| Check | Result and coverage |
| --- | --- |
| Fresh install / full application build | Passed; lifecycle vendor preparation, application/server TypeScript checks and production Vite build |
| `test:sdk:e2e` | Passed: packed install in an independent temporary directory; no Supabase installed; all public imports; strict NodeNext types; browser dependency boundary; local persistence; explicit cloud opt-in |
| Installed SDK browser flow | Passed: production-build a separate app importing only installed public subpaths; SpaceIR compilation → portable scene loading → viewport → authored edit → synthetic PNG → export → reload/import → disposal/remount |
| Pixel and data checks | PNG signature/nontrivial bytes; changed pixels after edit; unchanged pixels after rejected scene; exact exported JSON and PNG equality after reopening and remounting |
| `test:optional-cloud-browser` | Passed: local Forma JSON import, actual OCCT STEP conversion, exported STEP geometry with positive dimensions, invalid JSON rejection retaining both assets, IndexedDB draft recovery; external services blocked and zero cloud requests |
| `test:sdk:viewport` | Passed 2/2: headless imports and standalone camera/render/capture/resize/isolation/disposal lifecycle |
| `test:local-scene-sync` | Passed: independent MCP and browser, 9→10 displayed/persisted entities, pinned revisions, dirty conflicts, API restart/reconnect, lost-response retry, concurrent edits, exact geometry/version replacement and HTTP origin/host checks |
| `test:project-files-browser` | Passed desktop/mobile: fixture-generated Forma project → Forma export → OI export → fresh browser import, layout/animation/BOM retention and rejection cases |
| `test:scene-conflicts` | Passed local and mock-cloud stores: concurrent revisions, disjoint recovery, overlapping edits, lost responses, durable retries and immutable history |
| `test:mcp-scenes` | Passed: protocol/schema, local SQL/RLS-backed cloud fixture, asset/scene CRUD, retries, interruptions, auth/account switching and sanitized output |
| Final checks | TypeScript and whitespace checks passed |

The tarball measured 29,244,124 bytes compressed / 53,529,808 unpacked (1,574
files before final test/docs edits). This fresh checkout runs vendor preparation,
so the artifact includes the generated OCCT vendor files as well as legacy
resources. Package minimization and reproducible release contents remain part 6.

## Failure found and corrected

The first optional-cloud browser run failed under parallel load because the test
set the hidden file input before initialization finished. The visible import
button was still disabled and the application correctly ignored an import while
busy. This was a test-harness race, not evidence of an accepted import being lost.

The test now clicks the visible import button (waiting for it to become enabled),
uses the browser file chooser, and waits for the observable `Local draft saved`
status instead of sleeping 1.2 seconds before reload. The corrected test passed,
including the additional STEP and invalid-input cases. No product code change
was required by this run.

## Reproduction

```sh
npm ci
npx playwright install --with-deps chromium
npm run test:sdk:e2e
npm run test:optional-cloud-browser
npm run test:sdk:viewport
npm run test:local-scene-sync
npm run test:project-files-browser
npm run test:scene-conflicts
npm run test:mcp-scenes
```

`test:sdk:e2e` includes the independent installed-browser flow; `test:sdk` remains
the browser-free packed-consumer check. The SDK CI workflow now also runs the
installed-browser, local synchronization, desktop/mobile and conflict checks.

## Limits

Hosted Supabase credentials were not available; cloud E2E uses the existing
local service/SQL fixture. Project generation uses recorded test output, not a
live model or Python OpenForma execution. These checks validate package, scene,
rendering, persistence and interface behavior, not physical correctness, arbitrary
robot tasks, hardware control or NYCRoboGarden integration. No claim of zero
bugs, latency guarantees or complete epic coverage is made.
