# OpenIndustries

[![npm version](https://img.shields.io/npm/v/open-industries)](https://www.npmjs.com/package/open-industries)

**Build spaces where agents operate machines, and render what the execution runtime actually does.**

OpenIndustries (OI) is an embeddable spatial SDK and local browser workbench for fabrication shops, manufacturing spaces, laboratories, and embodied-agent applications. Use OI to represent the space and render live state, [OpenForma](https://github.com/Mapped-Assembly/OpenForma) to execute supported machine actions and supply authoritative feedback, and a consumer-supplied agent to decide what to do next. The workbench also supports CAD import, room layout, authored animation, and visual review.

[npm package](https://www.npmjs.com/package/open-industries) · [Agent–machine workflow](#intended-workflow-agent-operated-machines-in-a-space) · [Run locally](#run-locally) · [Try the local demo](#try-the-local-demo) · [Documentation](#documentation)

## Why use it?

A hardware model describes an individual piece of equipment. Planning a workspace also means deciding where that equipment goes, what sits around it, and how people or materials move through the room.

OpenIndustries brings those models into one editable scene. For an agent-operated system, that scene is the spatial interface to a running task: show observed robot and machine motion, execution status, and evidence as the agent works toward its goal. Makers, manufacturing teams, and laboratories can also use the workbench independently to compare layouts and share visual reviews.

## Intended workflow: agent-operated machines in a space

Use the following loop when building an embodied-agent application:

1. **Declare the system and goal.** Supply the space, robot or other embodied agent, machines, objects, stable entity IDs, and task completion conditions. Geometry, joints, actuators, interactions, and physics must be supported by the chosen runtime.
2. **Discover capabilities and check readiness.** Connect to OpenForma, inspect the registered actions, parameter bounds, observations, and feedback provenance, and run the applicable readiness checks. A machine's appearance or name does not grant it an operation.
3. **Let the agent choose the next action.** Give the agent the goal, current observations, available actions, and previous receipts. It selects a registered action and valid parameters; the consumer application manages explicit ownership, arming, leases, and heartbeats, including while the agent is thinking.
4. **Execute through OpenForma.** Submit the action to the runtime. OpenForma owns motion, physical simulation where supported, and action completion. An acknowledgement means the command was accepted; wait for its execution receipt and task-relevant observations.
5. **Render observed state in OI.** Bind runtime entities to scene instances and display live transforms, status, and evidence. Preserve the distinction between simulated and measured feedback, and show stale or disconnected state explicitly.
6. **Observe, decide, and repeat.** Return the receipt and fresh observations to the agent. It can choose another action, revise its plan, or stop. Complete the task only when its declared outcome conditions are satisfied. After a failure or disconnect, inspect authoritative state and recover explicitly; do not automatically replay commands or re-arm.

| Component | Responsibility |
| --- | --- |
| Consumer-supplied AI agent | Interpret the task, choose actions, and revise decisions from observations. |
| Consumer application | Connect the agent to the runtime, bind scene entities, manage control authority and lifecycle, and retain evidence. |
| OpenForma | Discover machine capabilities, validate and execute registered actions, and report state and completion evidence. |
| OpenIndustries | Represent the space, load geometry, render runtime state, and expose spatial and observation interfaces. |

For example, a robot tending a press needs supported grasp, carry, release, and press operations. The agent should observe whether the payload was actually lifted, whether the machine's operation met its completion conditions, and whether the retrieved object is supported at the destination. A finished animation cannot establish those outcomes.

**The agent decision loop belongs in your application.** Installing OI does not start an AI planner or make arbitrary machines operable. The SDK provides the integration interfaces; choose and connect your agent/model separately. Supabase and cloud storage remain optional.

### Start from the installed packages

The verified package combination for the independent consumer is:

```bash
npm install open-industries@0.2.0
python -m pip install "openforma[control,robot-sim]==0.4.3"
```

See the [independent consumer quickstart](benchmarks/installed-consumer/README.md) for machine declarations, host startup, live rendering, and browser tests; the [control API guide](docs/sdk/runtime-openforma.md) for commands and receipts; and [runtime synchronization](docs/sdk/runtime-sync.md) for read-only observation and reconnect behavior. The control guide retains historical pre-release evidence; the quickstart documents the verified released-package setup.

The [released-package benchmark](benchmarks/installed-consumer/evidence/pypi-0.4.3/README.md) verifies execution and live rendering across two declared machine tasks. Its runner follows an authored sequence. It validates the foundation for this agent loop, not autonomous planning or generalization to unseen tasks.

## Try the local demo

Follow [Run locally](#run-locally) to install the project and start `npm run dev`, then open the [cleanroom demo](http://127.0.0.1:5173/?scene=cleanroom). It includes four rooms, stainless workbenches, and a Form-authored swab-sampling robot. The animation visits Rooms A and C and skips occupied Room B, showing how equipment, space, and a schedule fit together. The demo opens without replacing your saved workspace. It is an authored animation for layout review; use the agent–machine workflow above for runtime-controlled execution.

To make your own layout, open the [local workbench](http://127.0.0.1:5173):

1. Choose **Space brief / local demo**, select a maker, manufacturing, or biofab space, and click **Build space layout**. This creates a preset layout with labeled equipment placeholders and a material-flow animation.
2. Or choose **Import project** / **Drop files or browse** to open your own Form JSON, STEP model, or saved OpenIndustries scene.
3. Adjust the room and equipment, then use **Animate**, **GIF studio**, or **Export scene JSON** to inspect and share the result.

You can import, edit, animate, and export locally without signing in. Optional cloud features use GitHub sign-in and a configured Supabase backend; the workbench itself runs on your machine.

## What you can do today

| Capability | What it does |
| --- | --- |
| Import equipment | Open Form project JSON and `.step` / `.stp` CAD files, with geometry normalized to meters. |
| Arrange a room | Set width, depth, and height; move, rotate, rename, duplicate, hide, or remove equipment instances; undo and redo edits. |
| Walk through a space | Switch to [POV mode](docs/pov.md) for first-person visual inspection with keyboard/mouse or touch controls; not validated collision clearance. |
| Inspect a design | View available components, bill of materials (BOM), validation findings, and source/project metadata. |
| Author motion | Add position and rotation keyframes for equipment or components, then play or scrub the timeline. |
| Export a visual review | Render GIFs of a room, a floor section, or a selected asset, with companion JSON recording spatial and animation context. |
| Reuse equipment | Save geometry and previews in a device asset library and add them to another layout. |
| Save and reopen | Export portable scene JSON, restore local drafts, or save named cloud scenes with revision history, comparison, and restore. |
| Work with agents locally | Use optional Form/MCP workflows to author equipment, create or [atomically mutate saved scene objects](docs/scene-mutations.md) from an external agent, and return animation feedback to Form. |

For a standalone SDK application with live OpenForma feedback, see the
[independent installed consumer benchmark](benchmarks/installed-consumer/README.md).
It includes two declarative MuJoCo tasks, browser E2E checks, and explicit package-release requirements.

## Equipment authoring and visual review

### Generate and transfer projects in OpenIndustries

- **Generate Forma project → Build with Form** checks the local Forma installation before enabling generation. Choose **Deterministic demo** for a sample without credentials, or **Live generation** with your server-configured provider and model. The resulting equipment is added to the current room, with its design, BOM, and validation data retained.
- **Export selected Forma project** downloads the selected equipment as `.forma.json`, using the same Hardware IR shape as Forma's JSON export. Referenced STEP/CAD files remain separate; room placement and animation belong to the OI project.
- **Export OI project** downloads a portable `.oi.json` containing the room, available equipment geometry, instance names/transforms/visibility, retained Forma design data, and animation. **Import OI project** opens it on a fresh browser without an account. Unsaved room changes are protected by the existing save/discard/cancel prompt.
- Existing legacy scene JSON and `astra.scene` v1 files still open. The **Export scene JSON** action uses the same portable OI export. Missing geometry remains marked missing; exporting cannot restore unavailable source files.

**Hosted generation:** the current Vercel build serves only the browser app; it does not run the Node/Python generator. It supports both project file workflows. Generation controls explain how to use the local workbench instead of silently disappearing. See [local generation setup](docs/development.md#local-form-generation).

**For equipment authoring and layout review, Form authors the equipment and OpenIndustries places and reviews it in a space.** Form OSS provides hardware generation, validation, and compiled project data. OpenIndustries imports that output and adds room layout, instance placement, animation, and visual review.

1. **Create or bring equipment.** Author and compile a project in Form, or use an existing STEP file from another CAD tool.
2. **Import it into OpenIndustries.** Select the Form JSON and any referenced STEP files together. Standalone STEP files also work.
3. **Arrange and animate.** Place equipment in the room and add keyframes to illustrate its motion or a workflow.
4. **Save or share.** Export a portable scene, render a GIF plus review metadata, or save a cloud scene.
5. **Iterate when needed.** In the optional local agent workflow, send animation feedback to Form, review the revised design, and reimport its compiled artifact.

An **asset** is reusable imported equipment geometry. An **instance** is one placed copy of that asset. A **scene** combines the room, instances, and animation. Multiple instances can share one asset while keeping independent positions and motion.

See the [workspace guide](docs/workspace.md) for the full editing workflow and the [Form handoff contract](docs/form-handoff.md) for supported project formats.

### Import robot geometry from OpenCAD

OpenIndustries accepts `opencad-robot` as an explicitly identified generated
asset source. OpenCAD exports an `oi.asset.json` bundle with right-handed Y-up
meter geometry, preserved URDF link/visual IDs and separate provenance hashes.
Use the existing local asset-import CLI and scene tools to place it in a room.
Imported robot geometry is **a neutral, unvalidated pose**, not verified
kinematics or physics.

See [OpenCAD robot asset handoff](docs/opencad-robot-handoff.md) for the local
import command and scene example.

## Saving your work

| Option | Where it lives | Best for |
| --- | --- | --- |
| Automatic local draft | The current browser/device | Returning to work after a refresh. This is separate from a cloud save. |
| Device asset library | The current browser/device | Reusing equipment and its GIF previews across layouts. |
| Portable scene JSON | A file you export | Reopening or transferring a scene with its geometry and animation, without cloud services. |
| Local persistent scenes (MCP) | SQLite metadata/revisions and local geometry files | Local is the default; set `OI_SCENE_TOOLS_ENABLED=true` to enable scene tools; [setup](docs/mcp-scenes.md#local-persistence-without-supabase) and [live browser synchronization](docs/local-scene-sync.md) with explicit commits and [revision conflict recovery](docs/scene-conflicts.md). No cloud credentials needed. |
| Cloud scene | Your signed-in Supabase account | Saving named scenes across devices. Enable **Include cloud geometry** when saving if the other device needs the models. |
| Cloud files | Optional private Supabase Storage | Explicitly uploading geometry bundles, GIF previews, and supported source attachments. |

Browser storage is subject to quota and eviction, so export a scene file for a portable copy. Signing in does not automatically upload your imported files. A metadata-only cloud scene may show missing-geometry placeholders on another device until you provide the source assets. See [cloud storage setup](docs/cloud-storage.md) for enabling geometry transfers.

## Run locally

### Browser workbench

Install **Node.js 22.16 or newer** and Git, then run:

```bash
git clone https://github.com/Mapped-Assembly/Open-Industries.git
cd Open-Industries
npm ci
npm run dev
```

Open <http://127.0.0.1:5173>. The development command starts both Vite and the local API server. To view the bundled example, open <http://127.0.0.1:5173/?scene=cleanroom>.

Python, provider API keys, and Supabase configuration are optional for local imports, room editing, animation, the device library, and exports.

To serve a production build locally:

```bash
npm run build
npm start
```

Open <http://127.0.0.1:8787>.

### Optional services

Copy [`.env.example`](.env.example) to `.env` when you need configuration. Restart development or rebuild after changing browser variables.

| Feature | Setup |
| --- | --- |
| Local **Build with Form** | Install Python 3.11+ and `requirements-form.txt` into `.venv`. Follow the [local generation guide](docs/development.md#local-form-generation), then try **Deterministic demo** without provider credentials. |
| Live Form generation | Configure server-side provider credentials in `.env` and select a provider/model in the UI. Live provider calls have not yet been verified in this project. |
| GitHub sign-in and cloud scenes | Configure Supabase Auth/Postgres and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. See [Auth/database setup](supabase/README.md). |
| Private cloud geometry and GIFs | Apply the storage migrations and set `VITE_CLOUD_STORAGE_ENABLED=true`. See the [storage guide](docs/cloud-storage.md). |
| Disable local generation | Set `VITE_FORM_GENERATION_ENABLED=false` for browser-only deployments. The generation panel explains local setup; import/export stays available. |
| Local agents and CLI | See [OpenCode/MCP setup](docs/development.md#optional-form-mcp-demo), [scene authoring through MCP](docs/mcp-scenes.md), and the [OpenIndustries CLI](docs/development.md#openindustries-cli). |

Only public Supabase browser configuration belongs in `VITE_` variables. Provider credentials and Supabase service-role keys must stay out of the browser bundle.

## Camera observations for machine agents

The optional [Python OpenCV 5 service](docs/vision-service.md) captures configured file
or HTTP camera snapshots, retains image evidence and immutable observations, and exposes
machine-scoped `openindustries.vision_*` MCP tools. Agents can inspect images, measure image
quality, and detect configured color regions. It supplies perception evidence; task-specific
recognition and robot control remain consuming-application responsibilities.

The [inspection agent integration](docs/vision-agent.md) connects those observations
to existing simulated robot commands. Its MCP tools record the visual decision, durable
command, runtime job result and follow-up image; a runnable demo exercises the full loop.
The [persistent demo launcher](docs/persistent-vision-demo.md) keeps the camera, vision
service and robot runtime available for an external MCP agent, with saved state across
restarts and commands to show or hide the inspection marker.
The [AWS inspection deployment](docs/aws-inspection-station.md) provides a pinned
EC2/systemd installation, SSH stdio agent access, complete-state backup/restore and
reproducible MCP evidence capture. The [AWS evidence](docs/evidence/aws-inspection-live/README.md)
records the observed synthetic inspection loop, service restart and host reboot.
The [sample-farm adapter](docs/farm-agent-control.md) exposes the original ASTRA dog
and SO-101 arm through MCP: agent-selected moves and harvests, OpenCV pickup evidence,
pause/resume, persistent jobs and a read-only 3D viewer.

## Chat with a simulated robot

The [local embodied workbench](docs/embodied-chat.md) adds chat, grounded block
selection, live SO-101 approach motion, Stop/Resume and same-run reconnect. It reuses
the pinned robot model and keeps the agent/controller on your computer. Manual test
mode works without a model; a configurable local model endpoint enables language
proposals. Contact-based pick/place and live-model evidence remain under #54.

[CABINET-01 fixtures](docs/cabinet-fixtures.md) load a two-panel joint or the full
packaged printed kit into that same workbench. They add machine/load preflight,
component and actuator state traces, and read-only replay. Unpacking and fastening
remain separate implementation milestones.

## Persistent local runtime

Run the [local FIELD-LAB service](docs/persistent-runtime.md) on your own Linux computer.
It keeps simulated work running after you close the browser, terminal or MCP client,
with a built viewer, shared MCP instance, private SQLite state and backup/restore.
No AWS account, public domain, HTTPS certificate or model-provider credentials are needed.
The computer must remain awake; startup after sleep follows modeled catch-up semantics.
[Remote hosting](docs/remote-runtime.md) is optional.

## Technology and repository map

| Part | Technology | Location |
| --- | --- | --- |
| Browser interface | React 19, TypeScript, Vite | [`src/main.tsx`](src/main.tsx), [`src/components/`](src/components/) |
| 3D workspace and animation | Three.js | [`src/lib/`](src/lib/), [`src/components/workspace-viewer.tsx`](src/components/workspace-viewer.tsx) |
| STEP conversion | `occt-import-js` / OpenCascade WebAssembly in a worker | [`src/lib/step.ts`](src/lib/step.ts), [`public/step-worker.js`](public/step-worker.js) |
| GIF export | `gifenc`, rendered in the browser | [`src/lib/gif.ts`](src/lib/gif.ts) |
| Cloud accounts and persistence | Supabase Auth, Postgres, optional private Storage | [`supabase/`](supabase/), [`src/lib/scene-repository.ts`](src/lib/scene-repository.ts) |
| Local Form bridge and agent tools | Node.js/Express, Python Forma Core (see `requirements-form.txt`), MCP | [`server/`](server/), [`opencode.json`](opencode.json) |
| Room transfer CLI | Node.js | [`cli/openindustries.mjs`](cli/openindustries.mjs) |
| Verification and examples | Model tests, browser smoke tests, bundled scenes | [`scripts/`](scripts/), [`public/examples/cleanroom/`](public/examples/cleanroom/) |

## Current scope and limitations

OpenIndustries supports spatial authoring and runtime visualization. Evaluate each workflow according to its evidence:

- **Animation is visual.** Keyframes illustrate movement; they do not provide physics simulation, collision guarantees, electrical revalidation, or manufacturing approval.
- **Space briefs use presets and planning envelopes.** These placeholders represent equipment positions and sizes. Replace them with Form-authored projects or CAD for detailed review.
- **The cleanroom route is illustrative.** Its access schedule is example data, and the mostly fused robot CAD uses whole-robot approach/retract motion to approximate sampling. See the [example notes](public/examples/cleanroom/README.md).
- **Imports have practical limits.** Equipment imports are capped at 25 MiB per file, 75 MiB per batch, and 2 million vertices per asset. Large assemblies and STEP variants still need broader validation.
- **Companion CAD must be selected explicitly.** OpenIndustries does not automatically fetch remote CAD URLs or server-local paths. Missing CAD uses labeled envelopes when the project provides them, or reports an error.
- **Agent decisions are supplied by the consuming application.** The SDK exposes runtime control and observation interfaces; an AI planning loop must be connected explicitly. The local Form generation/feedback bridge is a separate design-authoring workflow, with review and reimport of changes.

## Development checks

For the TypeScript build and model/contract checks:

```bash
npm run build
npm run test:cad
npm run test:scene
npm run test:workspace
npm run test:mcp
npm run test:mcp-scenes
npm run test:local-scenes
npm run test:scene-history
npm run test:mcp-agent-workflows
```

For browser smoke tests, run `npm start` in another terminal after building, then run `npm test`, `npm run test:gif`, or `npm run test:fullscreen`. These need Chrome. The main `npm test` suite also needs the Python Form installation and network access for a STEP fixture; the GIF suite does not need those two dependencies. Screenshots go to `test-results/`.

Live cloud tests need a dedicated Supabase test project and test-only credentials; follow the [workspace](docs/workspace.md#verification) and [storage](docs/cloud-storage.md#verification) guides.

## Publishing packages

The repository publishes two distributions from a GitHub Release:

- [`open-industries`](https://www.npmjs.com/package/open-industries) is the npm package for the browser workbench and local CLI.
- [`open-industries`](https://pypi.org/project/open-industries/) is the Python package for local native rendering and live runtime tools. Its CLIs include `oi-render-scene` and `oi-live`.

The `Publish packages` workflow validates both builds before publishing. Add a current npm automation token as the repository `NPM_TOKEN` secret, and configure a PyPI trusted publisher for the `pypi` environment, before creating the first release. Package versions are taken from `package.json` and `pyproject.toml`; update both together, then publish a GitHub Release for that version.

## Documentation

- [Native rendering PoC](docs/native-render.md) — render portable scenes to PNG/GIF with native WebGPU and optional MuJoCo physics, without Chromium.

- [OpenIndustries naming migration](docs/naming-migration.md) — current MCP/CLI names, local OpenCode setup, and compatibility with existing installations.

- [Workspace guide](docs/workspace.md) — editing, animation, persistence, missing-geometry recovery, and the inspector.
- [Form handoff contract](docs/form-handoff.md) — compiled artifacts, supported formats, provenance, and CAD resolution.
- [Revision history and restore](docs/scene-history.md) — compare saved versions, restore a new head, and preserve exact geometry bindings.
- [Cross-agent walkthrough](docs/mcp-agent-workflows.md) — deterministic Grok/ChatGPT/Codex fixtures, local agent setup, and create/update/reopen commands.
- [Backend scene rendering](docs/backend-rendering.md) — independent GIF worker, durable HTTP/MCP jobs, deployment, and reproducible room demo.
- [External-agent scene authoring](docs/mcp-scenes.md) — MCP setup, typed tools, revision URLs, and the deterministic cleanroom fixture.
- [Camera and OpenCV observations](docs/vision-service.md) — reusable camera sources, persistent evidence, machine-scoped agent tools and an executable fixture demo.
- [Finite resource accounting](docs/architecture/simulation-resources.md) — shared reservation lifecycle, exact units and conserved inventories.
- [Durable job scheduling](docs/architecture/simulation-jobs.md) — server-time checkpoints, bounded catch-up, resource waits and interruption controls.
- [Simulation event history](docs/architecture/simulation-events.md) — atomic private history, authorized snapshots and bounded replay/cursor semantics.
- [Shared runtime adoption](docs/architecture/shared-runtime-adoption.md) — versioned game compatibility and a real one-operator work-cell HTTP/MCP service; remaining #33 integration is explicit.
- [Simulation domain boundary](docs/architecture/simulation-domain-boundary.md) — typed contracts, trusted domain modules and [transactional commands](docs/architecture/transactional-simulation-commands.md); runtime extraction remains incremental.
- [Authoritative city-dump runtime](docs/mcp-game-runtime.md) — authenticated two-player matches, private material inspection, durable processing and database scheduler setup.
- [Development and integration guide](docs/development.md) — local generation, MCP, CLI, import contracts, and GIF details.
- [Scene links](docs/scene-links.md) — private scene/revision URLs, expiring shared links, and deployment steps.
- [Cloud storage guide](docs/cloud-storage.md) — private asset transfers, setup, limits, and lifecycle.
- [Supabase Auth and database setup](supabase/README.md) — schema, GitHub login, migrations, and ownership checks.
- [Cleanroom example](public/examples/cleanroom/README.md) — scene behavior, source models, and CAD licensing.

## Third-party software

Form OSS / Form Core is used under **MPL-2.0**; preserve applicable notices and obligations when reusing upstream code. STEP conversion uses `occt-import-js` and its OpenCascade/WebAssembly distribution; retain their bundled license notices. GIF encoding uses `gifenc` (MIT), and the test decoder is `omggif` (MIT).

The cleanroom robot and workbench source projects declare their mechanical CAD under **CERN-OHL-S-2.0**; see the [example provenance notes](public/examples/cleanroom/README.md). Upstream STEP test geometry is fetched by the smoke test rather than bundled in this repository.

## Citation

If you use OpenIndustries in research, publications, or other academic work, please cite the project:

```bibtex
@software{mapped_assembly_open_industries_2026,
  author = {{Mapped Assembly}},
  title = {OpenIndustries: Spatial workbench for hardware and manufacturing-system planning},
  year = {2026},
  url = {https://github.com/Mapped-Assembly/Open-Industries},
  note = {Open-source software}
}
```


### Durable FIELD-LAB runtime

The [FIELD-LAB-01 service](docs/architecture/field-lab-runtime.md) runs a modeled one-operator
lab day with SQLite jobs, finite supplies/deliveries and exact water/energy accounting.
Run `npm run test:field-lab` for durable evidence matching all six frozen scenarios, or
`npm run field-lab:server` for the local authenticated API. Run `npm run field-lab:viewer` for the [event-driven lab scene](docs/architecture/field-lab-scene.md),
recorded replay and OpenCAD motion handoff. Scientific validation and physical instrument
control remain separate boundaries.

Browser-independent live simulation: [WASM/native JSON runtime](docs/wasm-live-runtime.md)
with MuJoCo physics, native window/offscreen rendering and lifecycle controls.

### Embeddable SDK

Install [`open-industries` from npm](https://www.npmjs.com/package/open-industries)
in your application (Node.js 22.16 or newer):

```bash
npm install open-industries
```

The SDK exposes typed ESM `scene`, `assets`, `space-ir`, `renderer`,
`sensors`, `runtime`, and `openforma` subpaths. See the
[0.2.0 release notes](docs/releases/npm-0.2.0.md),
[scene/assets SDK guide](docs/sdk/scene-assets.md), and
[viewport lifecycle and synthetic camera captures](docs/sdk/viewport.md).
The [OpenForma adapter guide](docs/sdk/runtime-openforma.md) covers ownership,
leases, action receipts, cancellation and joint mapping. For the released OpenForma 0.4.3 host setup, follow the [independent consumer quickstart](benchmarks/installed-consumer/README.md).


Supabase and object storage are **optional**. The SDK consumer install does not
install Supabase. Local files, local persistence and rendering need no account.
To opt into cloud integration, install `@supabase/supabase-js` and configure its
public URL/key; MCP cloud operations require `OI_SCENE_BACKEND=supabase`.
Browser object storage is separately enabled with `VITE_CLOUD_STORAGE_ENABLED=true`.

Read-only [runtime synchronization](docs/sdk/runtime-sync.md) adds ordered full
snapshots, bounded observation queues and explicit stale/reconnect state. It never
replays machine commands or automatically rearms after a disconnect.
