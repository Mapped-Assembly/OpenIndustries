# WASM distribution profiles

Treat the two historical distributions as separate profiles. Both ship the
private `@forma/runtime@0.1.0` with wasm-bindgen 0.2.108. Both require JavaScript
glue. The [npm tag](https://github.com/Mapped-Assembly/OpenIndustries/commit/c4933c321389fef23aa517520e72f164433417a5)
and the [OpenForma 0.4.8 Linux workspace](https://github.com/Mapped-Assembly/OpenForma/releases/tag/openforma-v0.4.8)
identify OpenIndustries revision `c4933c321389fef23aa517520e72f164433417a5`.
The npm vendored binary's historical FormaRust revision is unresolved. The
workspace manifest pins OpenForma `6f60a458fdba0513b0e92767318f6964031ad6ad`
and FormaRust `712536433b0045e5f837f501deaa314634ec2d73`.

| Profile | WASM bytes | Imports / exports | WASM SHA-256 |
| --- | ---: | ---: | --- |
| npm 0.3.0 | 1,059,386 | 7 / 25 | `4aca73c4846ed4208f38fce9f8c956741f81650b2c5a0900bb498744a7c33e85` |
| Workspace Linux x86_64 | 2,071,019 | 8 / 35 | `e90bb2992bea31d9fe8fe1d37a7c694a86c36bc3b18ac6aa732ff78efa456272` |

The shared JavaScript entry points are `openScene`, `sceneFactory`,
`openRuntime` and `openWorkerRuntime`. Both support scene capabilities, apply
and snapshot, and task start, pause, cancel and snapshot. Direct task handles
also expose advance. Only the workspace binding provides interactive creation,
observation, dispatch, gripper control, wait, settle, fault diagnostics and
reachability, grasp and trajectory checks. The UI worker exposes a smaller
display and control handle. These private checks confer no additional public
SDK or physics guarantees. Public imports remain covered by the [SDK consumer tests](scene-assets.md).

## Reproduce on Linux

Run from the OpenIndustries root with Node 22.16+ and GNU tar. Downloads include
a 643 MB archive. Use existing verified files in place of the acquisition steps
to repeat the comparison offline.

```bash
npm ci
npx playwright install chromium
npm run test:sdk
root="$PWD"
(
  set -eu
  cd "$(mktemp -d)"
  npm pack --silent --ignore-scripts open-industries@0.3.0
  release=https://github.com/Mapped-Assembly/OpenForma/releases/download/openforma-v0.4.8
  curl -fsSL "$release/workspace.json" -o workspace.json
  curl -fsSL "$release/forma-workspace-linux-x86_64.tar.gz" -o workspace.tar.gz
  node "$root/scripts/wasm-distribution-test.mjs" open-industries-0.3.0.tgz workspace.json workspace.tar.gz
)
```

The SDK test checks the binding in the freshly installed candidate tarball.
The separate published distribution workflow pins both archives, verifies the
UI and runtime bytes against the release manifest, and uploads a JSON report
with every import, export and digest. It tests an edit through generated glue
in Node and offline Chromium without importing MuJoCo. The negative checks
remove an advertised export and a JS method. Calling `requireOperation(report,
'dispatch')` on the inspected npm profile raises `UNSUPPORTED_CAPABILITY`
before an engine is opened. This preflight is a distribution diagnostic.
Full native parity is tracked in [FormaRust #110](https://github.com/Mapped-Assembly/FormaRust/issues/110).

For intentional changes, preserve the published profiles in
[scripts/wasm-profile.mjs](../../scripts/wasm-profile.mjs), add a candidate
profile with its source revision and verified file digests, and update the
candidate assertions after reviewing the import and operation differences.
