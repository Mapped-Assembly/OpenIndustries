# Released-package verification — 2026-12-02

**Passed: 38 behavioral checks + 1 registry provenance check.** The same two
MuJoCo tasks completed all six declared actions using `open-industries@0.2.0`
from npm and `openforma[control,robot-sim]==0.4.3` from PyPI. The downloaded wheel
contains both `forma_core/control/host.py` and `forma_core/control/serve.py`.
No OpenForma source checkout or locally built wheel was used by the runtime.

The consumer ran outside the repositories in `/tmp/sdk7-consumer`. `npm ci`
reinstalled the locked npm tree. Pip replaced the prior staged OpenForma wheel
with PyPI 0.4.3, retaining previously registry-installed Python dependencies.
This was a published-package upgrade verification, not a fresh OS installation.
The harness checked the pip installation report's package version, official
`files.pythonhosted.org` download URL and SHA-256 against the downloaded wheel.

Wheel SHA-256: `ad1d91539f8b30b53b8e3ce77479906f1fac7075acdcea8407ffbe7dbd61ac7f`.

| Case | Median update interval | Median render submission | Completed actions |
| --- | ---: | ---: | ---: |
| Linear scan | 92.1 ms | 20.7 ms | 3 |
| Nested rotary/linear positioning | 92.7 ms | 20.0 ms | 3 |

These are software-rendered Chromium measurements, not GPU-completion timings
or a promised frame rate. Full environment and percentiles are in `report.json`.
The tests also rejected invalid actions/mappings, observed watchdog expiry,
interrupted an active task, and recovered after host restart without re-arming
or replaying actions. Browser requests remained on the local origin.

`receipts.json` retains runtime-authoritative completion evidence;
`evidence.json.gz` contains the full sampled trace and expected interruption;
`pip-freeze.txt` records the installed Python packages; `source-hashes.json`
identifies the exact consumer source exercised. The original staged-wheel run
and its initial rotary timeout are preserved in the parent directory.

The registry-only runtime installation blocker for #130 is cleared. Scope remains
simulated joint/body motion, not hardware, grasping, material transfer or general
robot planning. See the consumer README for the updated PyPI-only startup path.
