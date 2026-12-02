# OpenIndustries npm SDK 0.2.0

First npm release of the embeddable SDK surfaces developed under #119.

## Included

- Typed scene parsing, validation, mutation and serialization.
- Portable assets and deterministic SpaceIR compilation.
- Standalone viewport lifecycle and synthetic camera observations.
- OpenForma control-v2 adapter and versioned runtime contracts.
- Ordered runtime observations, bounded synchronization and restart recovery.
- Optional Supabase integration; standalone scene use needs no cloud account.
- Existing CLI and workbench, with bundled material-science dependency.

## Install

```sh
npm install open-industries@0.2.0
```

Requires Node >=22.16. Use the documented ESM subpaths:
`open-industries/scene`, `/assets`, `/space-ir`, `/renderer`, `/sensors`,
`/runtime`, and `/openforma`. React bindings are not included.

Synthetic imagery and authored playback are visualization, not proof of physical
execution. Connected execution requires a compatible, explicitly configured
OpenForma runtime. This release does not complete every acceptance criterion in
#119 or claim general-purpose robot execution.

The npm-only release tag is `npm-v0.2.0`; it runs the SDK validation and npm
provenance workflow without publishing the separately versioned Python package.
