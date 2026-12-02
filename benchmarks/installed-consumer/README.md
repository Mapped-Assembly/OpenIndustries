# Independent installed consumer benchmark (SDK 7)

This is a standalone consumer application, with its own pinned npm dependencies and
no workspace links. Run a copy outside both source checkouts. It imports only public
`open-industries` subpaths and installed OpenForma modules. `prepare.py` exports
hash-pinned native machine packages and box geometry; it does not execute tasks.
`serve.py` combines the installed control host and built static files on a single
loopback origin. No Supabase, cloud storage, LLM provider, credentials or proxy is
required.

Two declarations exercise the **same** application code:

| Case | Native topology | Declared task |
| --- | --- | --- |
| `linear-scan` | One constrained prismatic probe | Scan −50 mm → +50 mm → neutral |
| `radial-position` | Rotary parent with a prismatic child | Position (30°, 20 mm) → (−30°, −20 mm) → neutral |

These are joint-positioning tasks, not manufacturing or manipulation benchmarks.
MuJoCo owns gravity, inertial integration, joint constraints and native actuators.
Contacts and the declared penetration/joint-limit guards stay enabled. Fixed bases
and joint constraints supply support. No loose payload, grasp, transfer, sensor
accuracy, collision-free planner or physical hardware result is claimed.

## Reproduce outside the repositories

Requirements: Node ≥22.16, Python 3.12 (tested), a browser with WebGL, and network
access for dependency installation. Linux commands below also work in WSL2.

**Released combination:** `open-industries@0.2.0` from npm and
`openforma[control,robot-sim]==0.4.3` from PyPI. The released wheel contains the
control HTTP host and synchronization support; no OpenForma checkout or locally
built wheel is required. The earlier 0.4.2 release lacked the host.

From this OI checkout, copy only the consumer application:

```bash
consumer_dir=$(mktemp -d -t oi-consumer-XXXXXX)
cp -R benchmarks/installed-consumer/. "$consumer_dir/"
cd "$consumer_dir"
python3 -m venv .venv
. .venv/bin/activate
python -m pip install "openforma[control,robot-sim]==0.4.3" --report install-report.json
python -m pip download --no-deps openforma==0.4.3 --dest wheels
export OPENFORMA_INSTALL_REPORT="$consumer_dir/install-report.json"
export OPENFORMA_WHEEL="$consumer_dir/wheels/openforma-0.4.3-py3-none-any.whl"
npm ci --ignore-scripts
python prepare.py
npm run build
python serve.py --port 8766
```

Open `http://127.0.0.1:8766`. Loading a case only observes it. **Run declared task**
explicitly claims, arms, dispatches registered actions, waits for runtime receipts,
and disarms/releases. The host accepts a different port, including `--port 0` for
an OS-assigned port printed as JSON. The server runs from installed packages; it
never adds either source tree to `PYTHONPATH`. The downloaded wheel records the artifact hash; installation comes from PyPI.

For automated browser validation, stop the interactive host, then:

```bash
npx playwright install chromium
PYTHON="$consumer_dir/.venv/bin/python" npm test
```

On a minimal Linux image, Playwright may additionally require its documented system
browser dependencies (`npx playwright install --with-deps chromium`). You can supply
`CHROMIUM_EXECUTABLE_PATH` to use an existing compatible browser. The harness starts
and stops its own host on a free port, including a restart on the same port.

`results/report.json` records checks, environment and measured timings;
`results/evidence.json` retains sampled feedback, exact displayed body transforms,
full receipts and the expected interrupted-task error. Screenshots are secondary
visual evidence. `results/pip-freeze.txt` records installed Python dependencies.
The npm lockfile pins the JS dependency tree. Preserve these files for comparison.

## What the checks establish

- Public npm imports, a production browser bundle, portable scene roundtrip and
  installed-wheel host startup outside source checkouts.
- Live rendered pixels change during execution, with multiple intermediate
  simulated joint values and runtime-authoritative completion receipts.
- World transforms come from hash-identified native body observations. The consumer
  converts Z-up millimetres to Y-up metres and rotation matrices to **degrees**;
  it does not calculate a second forward-kinematics model. The nested case has an
  independent analytic test oracle for parent/child motion and angle conversion.
- Unknown actions, out-of-range parameters, disarmed actions, missing/duplicate
  scene mappings and wrong configuration identities are rejected.
- The read-only observer cannot keep the control watchdog alive. An interrupted
  task fails; reconnect adopts a new host epoch without claim, arm or action replay.
- Browser requests stay on the local origin. No cloud services are used.

`renderSubmitMs` includes validation, world replacement and WebGL submission;
it does **not** measure GPU completion. `receivedToRenderMs` starts after snapshot
receipt, not at the simulator or sensor. Update intervals are measured observations,
not a promised frame rate. Software-rendered browser timings are machine-specific.
The SDK currently rebuilds the render world on every `setFrame`; this benchmark
exposes that cost rather than replacing the renderer.

The asset exporter deliberately supports named box geometry only and rejects other
shapes. It excludes the native static ground plane from the moving-body assets;
the viewport supplies its display floor. It is benchmark asset authoring, not a
new general MJCF importer. Geometry and physics are explicit simplified models,
not calibrated CAD or hardware. The application is a declared sequence runner,
not an autonomous planner or a demonstration of language-agent generalization.

See [the released-package run](evidence/pypi-0.4.3/README.md) for current results,
and [the original staged-wheel run](evidence/README.md) for historical evidence.
