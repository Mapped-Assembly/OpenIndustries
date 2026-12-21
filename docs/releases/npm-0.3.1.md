# OpenIndustries 0.3.1

This maintenance candidate adds reproducible resource-event fixtures and checks
the capabilities of the published npm and workspace WASM builds separately.
It updates browser acceptance for asset versions, scene recovery and passive
observation of machine motion. The public SDK API and runtime code are unchanged.

The FormaRust 0.2.0 workspace does not enable grouped editing. Its WASM importer
rejects grouped 0.4.0 snapshots containing `items`. Keep the original backup and
use a compatible runtime to reopen it. See [WASM profiles](../sdk/wasm-profiles.md)
for the distinction between the installed and development builds.
