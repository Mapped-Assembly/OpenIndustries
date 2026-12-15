# OpenIndustries 0.3.0

## Install

```sh
npm install open-industries@0.3.0
```

Requires Node.js >=22.16.0. The existing typed ESM subpaths remain compatible:
`open-industries/scene`, `/assets`, `/space-ir`, `/renderer`, `/sensors`,
`/runtime`, `/openforma`, `/rust`, and `/rust-runtime`.
The `openindustries` CLI and `astra` compatibility alias are included.
`@forma/runtime`, its WASM assets, and `@openindustries/material-science`
remain bundled. Supabase is optional.

## Changes since 0.2.0

- Rust-backed scene editing and persistence, shared-service and offline WASM
  storage, revision/session checks, native work zones, logical item hierarchy,
  material colors and selection thumbnails.
- Typed `/rust` and `/rust-runtime` integration, scoped MCP editing and asset
  authoring/publication, immutable asset versions, native machine bindings and
  measured articulated runtime views.
- Native scene package transfer with pinned files and hierarchy, shared editor
  behavior across storage destinations, and fresh installed Linux/Windows
  workspace acceptance.
- Installed workspace discovery and automatic connection, sharing the scene and
  agent client rather than requiring a manual service connection.
- A fixed viewport with independently scrolling panels and a responsive unified
  workspace toolbar. The inspector sidebar and GIF studio UI have been removed.
- A single **Export…** menu for workspace backup, portable scene sharing, and
  selected Forma equipment export.
- WASD POV movement, arrow-key camera look, heading-relative walking and an
  actual-render FPS overlay. Lite rendering can idle when the scene is still.
- SO-101 session controls, measured runtime feedback, host-provider selection,
  read-only archived history and primary physical-fault reporting. The SO-101
  launcher is opt-in and passive startup does not initiate inference.
- Installed-workspace acceptance now edits through the current plan UI and
  verifies asset versions and runtime status without the removed sidebar.

## Coordinated workspace release

OpenForma 0.4.8 bundles this dashboard source with the reviewed FormaRust revision
`712536433b0045e5f837f501deaa314634ec2d73`. OpenForma's release workflow records
the final immutable OpenIndustries revision and validates Linux and Windows.
Installing the npm SDK alone does not install a native service or start an agent.

FormaRust owns committed scene state; OpenForma owns CAD and machine execution;
OI displays and consumes their state. Authored animation and synthetic imagery
are not physical execution evidence. This release does not claim general-purpose
machine execution or change the documented native MuJoCo limitations.

## Release validation

The `npm-v0.3.0` GitHub Release runs `.github/workflows/publish-sdk.yml`:
`npm ci`, Playwright Chromium installation, production build, SDK E2E/runtime/
viewport tests, tarball packing, and npm publication with provenance.
SDK E2E installs the tarball in an independent temporary consumer and checks
typed imports, CLI, browser rendering and bundled resources without source-tree
module resolution.
