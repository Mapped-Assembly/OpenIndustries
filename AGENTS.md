# OpenIndustries ownership

OI renders authoritative state and forwards user or agent intent. FormaRust owns committed scenes, edits, history, physics, clocks, task progress and completion receipts. OpenForma owns supported CAD authoring and immutable geometry exports.

Do not add an OI simulation, controller, scheduler, inventory ledger, keyframe evaluator, scene mutation store or offline execution fallback. Use the existing Rust SDK/MCP transport. Display caches and labeled uncommitted UI drafts are not authoritative state.

Keep the last confirmed display on transport failure, mark it stale, and block new writes. Preserve exact command identities for uncertain-result retries. Do not advance physical state or pause a runtime merely because rendering fails.

Use real Rust service/worker integration tests for ownership changes. Test static projection separately; a screenshot or camera orbit is not physical execution evidence. If an authority lacks a capability, fix the owning runtime or report it; do not implement a second version in the viewer.
