# Installed shared execution

The installed Rust dashboard links to `?runtime=wasm`. Select a complete declared
machine package folder, then Run, Pause or Cancel. The worker executes the existing
FormaRust binding; the viewport displays native model geometry and observed body
frames. Rust owns task validation, physical guards, action completion and receipts.
This does not attach a second simulation to the authoritative edited scene.

The viewer, geometry projection and projection tests are reused from
`codex/oi-state-viewer`, without taking that branch's unrelated application rewrite.
The private vendored `@forma/runtime` archive is a development snapshot. OpenForma
distribution builds **replace** it after `npm ci` with the binding built alongside
the native executable; the packager checks byte equality of the Rust WASM input
before building the dashboard. No npm publication or runtime npm install is needed.

`installed-workspace-test.mjs` accepts `FORMA_EXECUTION_TEST`, pointing at FormaRust's
existing `scripts/test-execution.mjs`. It passes the extracted bundle and actual
launcher URL to that regression. Chromium loads only same-origin packaged assets;
slide completion, collision rejection, multi-axis indexing and impossible feedback
are compared to the extracted native executable and headless WASM. The test writes
receipts and screenshots alongside the existing installed workspace evidence.

The native scene editor continues using the workspace's one Rust service.
Task execution requires explicit package selection and Run; opening the workspace
does not start a machine.
