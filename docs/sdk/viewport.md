# Embeddable viewport and synthetic cameras

Part 3 of #119, tracked by #122. This is an unpublished SDK build, not a claim
that these entry points are available on npm. Run `npm run build:sdk:viewport`.
The ES modules are `dist-sdk/renderer.js` and `dist-sdk/sensors.js`; declarations
are under `dist-sdk/types/src/sdk/`. Keep the complete declaration directory when
copying the build. Three.js is an external dependency. Part 2 adds package exports, an initial allowlist and clean tarball installation
tests; final release packaging and publishing remain part 6.

The renderer uses the same `createWorld`, `applyWorldPoses`, disposal and camera
depth calculations as the workbench. It imports no React, authentication,
cloud-storage or server code. Node may import either entry without browser
globals; mounting, rendering and PNG encoding require a browser. Type-only
references reuse existing Asset and EvaluatedPose contracts; part 2 owns the
scene/asset loader extraction.

## Browser usage

Use a bundler that resolves Three.js, and a container with explicit CSS width
and height. A complete empty-room example using the built modules:

```js
import { createViewport } from './dist-sdk/renderer.js';
import { observationToPng } from './dist-sdk/sensors.js';

const host = document.createElement('div');
host.style.cssText = 'width:640px;height:480px';
document.body.appendChild(host);
const view = createViewport(host, {
  sceneId: 'my-workcell', revision: '1', room: [6, 5, 3], instances: [],
});
view.setCamera([6, 5, 6], [0, 1, 0]);
const observation = view.capture(640, 480);
const png = await observationToPng(observation);
// Store png and observation metadata in your application's evidence store.
// rgba is a Uint8Array; choose an explicit binary encoding when serializing it.
view.dispose();
host.remove();
```

`ViewportFrame.instances` contains stable IDs, validated metre/Y-up `Asset`
geometry and evaluated poses. Positions use metres; rotations use the existing
OI XYZ degree convention. `pose.parts` maps part IDs to local position/rotation.
Room dimensions are width, depth, height. Supply poses from your scene evaluator
or execution adapter. This renderer performs no physics, command execution,
keyframe scheduling or runtime interpolation.

`setFrame` defensively copies input and replaces GPU geometry after validation.
This first implementation rebuilds the world on replacement; it does not claim
high-frequency streaming performance. Invalid frames preserve the last world.
Revision labels are caller-supplied provenance, not proof of runtime authority;
ordering/reconnect/validation of authoritative updates belongs to parts 4/5.

OrbitControls enables mouse/touch orbit, pan and zoom. Rendering occurs on camera
changes, resize, replacement or explicit `render()`, with no idle animation loop.
A ResizeObserver follows positive container sizes; explicit `resize(w, h)` is
also available. Dimensions are bounded to 4096 px per axis and pixel ratio is 1.
Hidden containers retain their last size. Give the host fixed dimensions to
avoid canvas-driven resize feedback.

`capture` returns top-to-bottom RGBA8 pixels, dimensions, exact camera pose and
clipping, scene ID/revision and capture timestamp. It uses a temporary GPU target
and a cloned camera, and restores/disposes the target even on failure. Every
observation is labeled `synthetic_scene_render` and physical validation
`not_performed`. It is not a calibrated physical camera, measured depth, or
proof that a machine executed an action. Depth sensing, device ingestion and
calibration are not implemented by this camera API.

`dispose()` is idempotent and disconnects resize/input handlers, releases shared
geometry/materials once, disposes the renderer, loses its owned WebGL context
and removes only its own canvas. Other operations then throw. Viewports can
coexist and remount. WebGL context loss makes explicit render/capture fail;
automatic recovery/resynchronization is not provided. Dispose and remount.

## Verification

`npm run test:sdk:viewport` builds JS/declarations and exercises headless imports,
bounded capture allocations and browser rendering, frame isolation/replacement,
PNG encoding, resize, two independent viewports, disposal and repeated remounts.
Set `CHROMIUM_EXECUTABLE_PATH` only when using a locally installed browser.
The GitHub workflow installs Playwright Chromium and runs these tests plus
existing camera-depth and Lite resource regressions.

Local evidence (2026-12-02): build and declaration emission, full application
TypeScript check, SDK tests (2/2), existing camera-depth and Lite resource tests
passed. The Playwright CDN returned HTTP 403 and the system Chromium launcher
had no binary; browser tests passed with an independently installed
`@sparticuz/chromium` binary at `/tmp/chromium`. That test-only package is not an
OI dependency. Emitted JS was approximately 10.8 kB excluding external Three.js.
No npm release, physical sensor validation or throughput benchmark was performed.
