# Native scene package transfer

**Export… → Back up workspace** transfers the current authoritative Rust scene as `.forma.zip`, including its exact registered STEP/STL asset versions and attached manufacturing files. It remains available for native regions, hierarchy and filesystem-versioned assets, unlike **Export… → Share scene** (`.oi.json`). Dirty previews, unresolved geometry and pending commands block export; a concurrent revision change is rejected by the service.

In browser storage, **Back up workspace** downloads an offline `.rust.json` snapshot instead. **Export selected equipment** downloads the selected Forma design as `.forma.json`; referenced CAD files remain separate. Each export option shows its format and scope in the menu.

**Import native package** uploads the ZIP directly to FormaRust and opens the returned scene ID. It requires a fresh shared service workspace with no scenes, jobs or assets. It preserves the package ID and revisions rather than merging or renaming content. Existing workspaces are rejected; files are never substituted by a newer asset version. Offline Rust/WASM package transfer is not implemented.

The backend must advertise `forma.scene-package/1` in `/v1/capabilities`. Older services show an explicit upgrade/configuration error instead of falling back to portable JSON. This requires the companion FormaRust native-package implementation; it is not present in the unmodified OpenForma 0.4.7 distribution.

Manufacturing attachments live in the service asset root at `scene-data/<hex-encoded-scene-id>/` after import. To package existing external BOM/routing documents initially, use the service CLI with an explicit manufacturing directory:

```sh
forma-service package export scene.json ./workspace/forma-workspace factory.forma.zip ./manufacturing
forma-service package import factory.forma.zip ./restored-workspace
forma start --workspace ./restored-workspace --no-browser
```

OI does not implement ZIP extraction, artifact resolution or a second native scene validator. SDK calls preserve identity headers, send binary ZIP bytes, and pin export to the displayed revision. Native schema validation, hashes, resource limits and file installation remain in FormaRust. Import transfers scene data, not live execution state; it does not start manufacturing machinery.

Validation: SDK tests run as part of `npm run test:rust-scene`; build checks pass. A local real-browser test imported an existing manufacturing scene into a fresh service, rendered its 58 instances and nine regions, exported through OI and compared the result. All 28 registered asset versions, 168 artifact files and seven manufacturing documents were unchanged; scene values were equal. Private source CAD/data are not committed.
