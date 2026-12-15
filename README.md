<h1 align="center">OpenIndustries</h1>

<p align="center"><strong>Spaces for agents. Machines that execute. Evidence you can inspect.</strong></p>

<p align="center">
  <a href="https://www.npmjs.com/package/open-industries"><img src="https://img.shields.io/npm/v/open-industries?style=flat-square&amp;color=1683b8" alt="npm version"></a>
  <a href="package.json"><img src="https://img.shields.io/badge/Node.js-22.16%2B-1683b8?style=flat-square" alt="Node.js 22.16+"></a>
  <a href="https://github.com/Mapped-Assembly/OpenForma"><img src="https://img.shields.io/badge/Runtime-OpenForma-1683b8?style=flat-square" alt="OpenForma runtime"></a>
  <a href="https://github.com/Mapped-Assembly/OpenIndustries/stargazers"><img src="https://img.shields.io/github/stars/Mapped-Assembly/OpenIndustries?style=flat-square" alt="GitHub stars"></a>
</p>

<p align="center">
  <a href="#installation-and-quickstart">Quickstart</a> ·
  <a href="#agent-machine-workflow">Agent workflow</a> ·
  <a href="#examples">Examples</a> ·
  <a href="#evidence-driven-execution">Evidence</a> ·
  <a href="#documentation">Documentation</a>
</p>

OpenIndustries (OI) is an embeddable spatial SDK and local browser workbench for fabrication shops, manufacturing spaces, laboratories, and embodied-agent applications. OI represents the space and renders live state; [OpenForma](https://github.com/Mapped-Assembly/OpenForma) executes supported machine actions; your agent chooses what to do next from observations and execution receipts.

**Release line:** [open-industries 0.3.0](https://www.npmjs.com/package/open-industries/v/0.3.0) and [OpenForma 0.4.8](https://pypi.org/project/openforma/0.4.8/). Local rendering and execution need no Supabase account or cloud storage. [Release notes](docs/releases/npm-0.3.0.md) · [Historical released-package benchmark](benchmarks/installed-consumer/README.md)

The [Rust scene editor](docs/rust-edit-mode.md) opens at `/`. Choose offline Rust/WASM or a shared FormaRust service. Both support timeline editing and portable project changes. Choose **Saved rooms and project files** for draft recovery, local revisions and cloud links in the same editor.

## Examples

Explore a complete workspace and an articulated robot using OI's native rendering path.

| 01 / Field-lab workspace | 02 / SO-101 contact pick-and-place |
| :---: | :---: |
| [![Orbit around the field-lab workspace](benchmarks/native-render/field-lab-orbit.gif)](benchmarks/native-render/field-lab-orbit.gif) | [![Articulated SO-101 picking and placing a can](benchmarks/native-render/so101/pick-and-place.gif)](benchmarks/native-render/so101/pick-and-place.gif) |
| Lab equipment, utilities and operator layout | Detailed robot meshes with MuJoCo contact, lift and settling checks |
| [Scene declaration](benchmarks/field-lab/fixtures/field-lab.oi.json) · [Render it locally](docs/native-render.md) | [Run the demo and inspect evidence](benchmarks/native-render/so101/README.md) |

<p align="center"><sub>Actual native OI renders. The lab orbit shows a static layout. The robot demo uses a scripted feedback controller and recorded MuJoCo poses; it does not demonstrate autonomous AI planning or hardware operation.</sub></p>

<details>
<summary><strong>Installed SDK benchmark — declarations, captures and execution evidence</strong></summary>

The separate installed-consumer benchmark exercises two independent machine declarations: a constrained linear probe and a rotary parent with a prismatic child. Its minimal geometry isolates runtime binding and execution behavior.

- **Linear scan:** [machine and task declarations](benchmarks/installed-consumer/cases/linear-scan) · [browser capture](benchmarks/installed-consumer/evidence/linear-scan.png).
- **Rotary and linear positioning:** [machine and task declarations](benchmarks/installed-consumer/cases/radial-position) · [browser capture](benchmarks/installed-consumer/evidence/radial-position.png).

[Run the benchmark](benchmarks/installed-consumer/README.md) · [Released-package evidence](benchmarks/installed-consumer/evidence/pypi-0.4.3/README.md) · [Original captures and trace](benchmarks/installed-consumer/evidence/README.md)

</details>

<details>
<summary><strong>Explore the local cleanroom and layout demo</strong></summary>

Follow [Workbench setup](#run-locally) to install the project and start `npm run dev`, then open the [cleanroom demo](http://127.0.0.1:5173/?scene=cleanroom). It includes four rooms, stainless workbenches, and a Form-authored swab-sampling robot. The animation visits Rooms A and C and skips occupied Room B, showing how equipment, space, and a schedule fit together. The demo opens without replacing your saved workspace. It is an authored animation for layout review; use the agent–machine workflow above for runtime-controlled execution.

To make your own layout, open the [saved rooms](http://127.0.0.1:5173/?storage=rooms):

1. Choose **Space brief / local demo**, select a maker, manufacturing, or biofab space, and click **Build space layout**. This creates a preset layout with labeled equipment placeholders and a material-flow animation.
2. Or choose **Import project** / **Drop files or browse** to open your own Form JSON, STEP model, or saved OpenIndustries scene.
3. Adjust the room and equipment, then use **Animate** or **Export scene JSON** to inspect and share the result.

You can import, edit, animate, and export locally without signing in. Optional cloud features use GitHub sign-in and a configured Supabase backend; the workbench itself runs on your machine.

</details>

## Evidence-driven execution

A scene can look correct while the task has failed. For runtime-connected applications, use fresh observations and OpenForma's execution receipts to establish what happened.

| Evidence layer | What to inspect |
| :--- | :--- |
| **01 / Declared system** | Geometry and entity IDs, machine capabilities, registered actions, units, limits, and readiness findings. |
| **02 / Observed execution** | Simulated or measured feedback, intermediate motion, action receipts, and task-specific completion conditions. |
| **03 / Reproducible delivery** | Package versions and hashes, traces, environment details, timings, and unresolved limitations. |

**A command acknowledgement is not task completion. Rendering cannot turn missing or failed evidence into success.**

### Check failures as well as successes

| Failure case | Expected behavior |
| --- | --- |
| Unknown action or out-of-range parameter | Reject the request; retain the error. |
| Missing, duplicate, or mismatched entity binding | Reject the binding rather than display an invented pose. |
| Stale state or disconnected host | Mark retained state stale; reconnect as an observer. |
| Interrupted execution or restarted host | Inspect current state and recover explicitly; never replay commands or re-arm automatically. |
| Target command without observed completion | Wait for the upstream receipt; preserve failed, interrupted, or timed-out outcomes. |

### Recorded validation

| **38** behavioral checks | **1** artifact-provenance check | **2** native machine topologies |
| :---: | :---: | :---: |
| Execution, rendering, invalid inputs and restart recovery | Installed PyPI artifact matched to its recorded wheel hash | Six completed MuJoCo actions |

These are results from the [released-package benchmark](benchmarks/installed-consumer/evidence/pypi-0.4.3/README.md), not a general success-rate claim. Software-rendered Chromium measured median update intervals of 92.1 / 92.7 ms and render submission times of 20.7 / 20.0 ms. Render submission does not measure GPU completion or promise a frame rate.

## Agent–machine workflow

<a id="agent-machine-workflow"></a>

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

## Supported capabilities

| Capability | What it does |
| --- | --- |
| Import equipment | Open Form project JSON and `.step` / `.stp` CAD files, with geometry normalized to meters. |
| Arrange a room | Set width, depth, and height; move, rotate, rename, duplicate, hide, or remove equipment instances; undo and redo edits. |
| Walk through a space | Switch to [POV mode](docs/pov.md) for first-person visual inspection with keyboard/mouse or touch controls; not validated collision clearance. |
| Inspect a design | View available components, bill of materials (BOM), validation findings, and source/project metadata. |
| Author motion | Add position and rotation keyframes for equipment or components, then play or scrub the timeline. |
| Export a visual review | Render GIFs of a room, a floor section, or a selected asset, with companion JSON recording spatial and animation context. |
| Reuse equipment | Import equipment from Forma, STEP, or portable OI projects. |
| Save and reopen | Export portable scene JSON, restore local drafts, or save named cloud scenes with revision history, comparison, and restore. |
| Work with agents locally | Use optional Form/MCP workflows to author equipment, create or [atomically mutate saved scene objects](docs/scene-mutations.md) from an external agent, and return animation feedback to Form. |

The public SDK exposes typed ESM `scene`, `assets`, `space-ir`, `renderer`, `sensors`, `runtime`, `openforma`, and `rust` entry points. Scene-only use does not require a Python runtime. Use the [Rust-backed SDK/MCP adapter](docs/sdk/rust-scene.md) to let agents edit the same authoritative scene as the Rust dashboard, including declarative asset generation, pinned edits and explicit publication. The [runtime ownership guide](docs/sdk/runtime-ownership.md) connects a pinned scene instance to OpenForma execution and the read-only live dashboard.

<details>
<summary><strong>Equipment authoring, project transfer and robot geometry</strong></summary>

### Generate and transfer projects in OpenIndustries

The native workbench groups downloads under **Export…**: **Back up workspace** (`.forma.zip`, or `.rust.json` for browser storage), **Share scene** (`.oi.json` for flat imported layouts), and **Export selected equipment** (`.forma.json`). Each option describes its contents. See [workspace backups](docs/native-scene-packages.md).

The saved-room editor retains these project-file actions:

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

</details>

## Scope and capability boundaries

OpenIndustries supports spatial authoring and runtime visualization. Evaluate each workflow according to its evidence:

- **Animation is visual.** Keyframes illustrate movement; they do not provide physics simulation, collision guarantees, electrical revalidation, or manufacturing approval.
- **Space briefs use presets and planning envelopes.** These placeholders represent equipment positions and sizes. Replace them with Form-authored projects or CAD for detailed review.
- **The cleanroom route is illustrative.** Its access schedule is example data, and the mostly fused robot CAD uses whole-robot approach/retract motion to approximate sampling. See the [example notes](public/examples/cleanroom/README.md).
- **Imports have practical limits.** Equipment imports are capped at 25 MiB per file, 75 MiB per batch, and 2 million vertices per asset. Large assemblies and STEP variants still need broader validation.
- **Companion CAD must be selected explicitly.** OpenIndustries does not automatically fetch remote CAD URLs or server-local paths. Missing CAD uses labeled envelopes when the project provides them, or reports an error.
- **Agent decisions are supplied by the consuming application.** The SDK exposes runtime control and observation interfaces; an AI planning loop must be connected explicitly. The local Form generation/feedback bridge is a separate design-authoring workflow, with review and reimport of changes.

The agent decision loop is supplied by your application. A fixed task sequence validates execution interfaces; it does not establish autonomous planning or generalization. Grasping, material transfer, force, and process outcomes require support and evidence from the selected runtime.

## Installation and quickstart

### SDK and OpenForma runtime

Use Node.js 22.16 or newer. The released-package benchmark used Python 3.12.

```bash
npm install open-industries@0.3.0
python -m pip install "openforma[control,robot-sim]==0.4.8"
```

Follow the [independent consumer quickstart](benchmarks/installed-consumer/README.md) to load the machine declarations, start the host, build the browser viewer, and run the E2E checks. Add your agent's decision loop using the [control API](docs/sdk/runtime-openforma.md) and [read-only synchronization](docs/sdk/runtime-sync.md). The control guide retains historical pre-release evidence; the consumer quickstart documents the verified released-package setup.

<details>
<summary><strong>SDK entry points, optional cloud integration and synchronization</strong></summary>

Install [`open-industries` from npm](https://www.npmjs.com/package/open-industries)
in your application (Node.js 22.16 or newer):

```bash
npm install open-industries
```

The SDK exposes typed ESM `scene`, `assets`, `space-ir`, `renderer`,
`sensors`, `runtime`, and `openforma` subpaths. See the
[0.3.0 release notes](docs/releases/npm-0.3.0.md),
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

</details>

<a id="run-locally"></a>

<details>
<summary><strong>Browser workbench — local setup and optional services</strong></summary>

### Browser workbench

Install **Node.js 22.16 or newer** and Git, then run:

```bash
git clone https://github.com/Mapped-Assembly/OpenIndustries.git
cd OpenIndustries
npm ci
npm run dev
```

Open <http://127.0.0.1:5173>. The development command starts both Vite and the local API server. To view the bundled example, open <http://127.0.0.1:5173/?scene=cleanroom>.

The SO-101 launcher is hidden by default while [workspace agent integration](https://github.com/Mapped-Assembly/OpenIndustries/issues/176) is in progress. To show it, append `?agent=so101` to the installed workspace URL or `&agent=so101` to a URL that already has a query string. The launcher requires a connected FormaRust service with the SO-101 example configured. Showing it does not start a session.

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

</details>

<details>
<summary><strong>Saving, reopening and sharing your work</strong></summary>

| Option | Where it lives | Best for |
| --- | --- | --- |
| Automatic local draft | The current browser/device | Returning to work after a refresh. This is separate from a cloud save. |
| Existing device asset library | The current browser/device | Stored geometry and previews are retained; the studio/library UI has been removed. |
| Portable scene JSON | A file you export | Reopening or transferring a scene with its geometry and animation, without cloud services. |
| Local persistent scenes (MCP) | SQLite metadata/revisions and local geometry files | Local is the default; set `OI_SCENE_TOOLS_ENABLED=true` to enable scene tools; [setup](docs/mcp-scenes.md#local-persistence-without-supabase) and [live browser synchronization](docs/local-scene-sync.md) with explicit commits and [revision conflict recovery](docs/scene-conflicts.md). No cloud credentials needed. |
| Cloud scene | Your signed-in Supabase account | Saving named scenes across devices. Enable **Include cloud geometry** when saving if the other device needs the models. |
| Cloud files | Optional private Supabase Storage | Explicitly uploading geometry bundles, GIF previews, and supported source attachments. |

Browser storage is subject to quota and eviction, so export a scene file for a portable copy. Signing in does not automatically upload your imported files. A metadata-only cloud scene may show missing-geometry placeholders on another device until you provide the source assets. See [cloud storage setup](docs/cloud-storage.md) for enabling geometry transfers.

</details>

## Integration guide

| Application | Start here |
| --- | --- |
| Agent-selected machine actions | [OpenForma adapter](docs/sdk/runtime-openforma.md) · [Runtime synchronization](docs/sdk/runtime-sync.md) |
| Portable scenes and assets | [Scene/assets SDK](docs/sdk/scene-assets.md) · [Viewport and synthetic cameras](docs/sdk/viewport.md) |
| External agent scene authoring | [MCP scene tools](docs/mcp-scenes.md) · [Mutation contracts](docs/scene-mutations.md) |
| Camera-assisted inspection | [Vision service](docs/vision-service.md) · [Inspection agent](docs/vision-agent.md) |
| Chat and robot fixtures | [Embodied workbench](docs/embodied-chat.md) · [CABINET-01](docs/cabinet-fixtures.md) |
| Persistent local simulation | [Local runtime](docs/persistent-runtime.md) · [FIELD-LAB](docs/architecture/field-lab-runtime.md) |

<details>
<summary><strong>Camera observations and machine-agent integrations</strong></summary>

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

</details>

<details>
<summary><strong>Chat with a simulated robot and cabinet fixtures</strong></summary>

The [local embodied workbench](docs/embodied-chat.md) adds chat, grounded block
selection, live SO-101 approach motion, Stop/Resume and same-run reconnect. It reuses
the pinned robot model and keeps the agent/controller on your computer. Manual test
mode works without a model; a configurable local model endpoint enables language
proposals. Contact-based pick/place and live-model evidence remain under #54.

[CABINET-01 fixtures](docs/cabinet-fixtures.md) load a two-panel joint or the full
packaged printed kit into that same workbench. They add machine/load preflight,
component and actuator state traces, and read-only replay. Unpacking and fastening
remain separate implementation milestones.

</details>

<details>
<summary><strong>Persistent local, remote and FIELD-LAB runtimes</strong></summary>

Run the [local FIELD-LAB service](docs/persistent-runtime.md) on your own Linux computer.
It keeps simulated work running after you close the browser, terminal or MCP client,
with a built viewer, shared MCP instance, private SQLite state and backup/restore.
No AWS account, public domain, HTTPS certificate or model-provider credentials are needed.
The computer must remain awake; startup after sleep follows modeled catch-up semantics.
[Remote hosting](docs/remote-runtime.md) is optional.

### Durable FIELD-LAB runtime

The [FIELD-LAB-01 service](docs/architecture/field-lab-runtime.md) runs a modeled one-operator
lab day with SQLite jobs, finite supplies/deliveries and exact water/energy accounting.
Run `npm run test:field-lab` for durable evidence matching all six frozen scenarios, or
`npm run field-lab:server` for the local authenticated API. Run `npm run field-lab:viewer` for the [event-driven lab scene](docs/architecture/field-lab-scene.md),
recorded replay and OpenCAD motion handoff. Scientific validation and physical instrument
control remain separate boundaries.

Browser-independent live simulation: [WASM/native JSON runtime](docs/wasm-live-runtime.md)
with MuJoCo physics, native window/offscreen rendering and lifecycle controls.

</details>

## Frequently asked questions

<details>
<summary><strong>Does installing OI start an AI agent?</strong></summary>

No. OI supplies spatial, rendering, control-adapter and observation interfaces. The consuming application connects its chosen agent or model and manages authority and lifecycle. The agent chooses actions from discovered capabilities and decides what to do next from runtime observations.

</details>

<details>
<summary><strong>Are Supabase, cloud storage or OpenForma required?</strong></summary>

Supabase and object storage are optional. Local scene authoring and rendering need no account. OpenForma is needed for the connected machine-execution workflow described here; OI-only scene use works independently. See the [consumer quickstart](benchmarks/installed-consumer/README.md) and [cloud storage guide](docs/cloud-storage.md).

</details>

<details>
<summary><strong>Does a moving robot prove the task succeeded?</strong></summary>

No. Authored keyframes illustrate motion. A runtime-connected viewer displays observed state, but the task still needs explicit completion conditions and evidence. Imported robot geometry alone is a neutral, unvalidated pose; supported execution depends on the machine definition and adapter.

</details>

## Development and contribution

Report reproducible problems through [GitHub Issues](https://github.com/Mapped-Assembly/OpenIndustries/issues), including package versions, declarations, observed behavior, and relevant receipts or logs.

<details>
<summary><strong>Technology and repository map</strong></summary>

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

</details>

<details>
<summary><strong>Build, contract and browser checks</strong></summary>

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

</details>

<details>
<summary><strong>Package publishing</strong></summary>

The repository publishes two distributions from a GitHub Release:

- [`open-industries`](https://www.npmjs.com/package/open-industries) is the npm package for the browser workbench and local CLI.
- [`open-industries`](https://pypi.org/project/open-industries/) is the Python package for local native rendering and live runtime tools. Its CLIs include `oi-render-scene` and `oi-live`.

The `Publish packages` workflow validates both builds before publishing. Add a current npm automation token as the repository `NPM_TOKEN` secret, and configure a PyPI trusted publisher for the `pypi` environment, before creating the first release. Package versions are taken from `package.json` and `pyproject.toml`; update both together, then publish a GitHub Release for that version.

</details>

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

<details>
<summary><strong>Cite OpenIndustries</strong></summary>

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

</details>

---

<p align="center"><strong>OpenIndustries · Declare / Execute / Observe</strong></p>
<p align="center"><a href="https://www.npmjs.com/package/open-industries">npm</a> · <a href="https://github.com/Mapped-Assembly/OpenIndustries/issues">Issues</a> · <a href="https://github.com/Mapped-Assembly/OpenIndustries/releases">Releases</a> · <a href="https://github.com/Mapped-Assembly/OpenForma">OpenForma</a></p>
