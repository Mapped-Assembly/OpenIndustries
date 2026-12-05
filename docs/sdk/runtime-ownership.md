# Current execution ownership

Open `/?runtime=wasm`, choose a package folder, and select the package and task filenames.
The worker instantiates one FormaRust Execution and one MuJoCo model/data pair.
OI renders model geometry and full body poses and sends start/pause/cancel commands.
No OF server, polling synchronizer, OI control loop or scene-specific controller is used.

`open-industries/runtime` exports `openRuntime`, `openWorkerRuntime`, and `openScene`
from the bundled `@forma/runtime` artifact. The old `openforma` and `rust-runtime`
entry points are removed. Their installed consumer demonstrations are historical.

Native execution uses `forma-service execute PACKAGE.json TASK.json` with the same
Rust core and a native MuJoCo ABI binding. See FormaRust `docs/browser-runtime.md`
for build and physical collision acceptance instructions.

The default layout viewer also delegates edits to Rust. OI's legacy editor, simulation/game services, embodied controller and authored-animation evaluator have been deleted. These deleted domains have not been automatically ported to the shared runtime. See [migration](../state-viewer.md).
