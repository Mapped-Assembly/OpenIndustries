# Historical staged-wheel run — 2026-12-02

Superseded by the [PyPI 0.4.3 verification](pypi-0.4.3/README.md). The release-gap
statements below describe the original run, before 0.4.3 was published.

The isolated consumer passed **38 checks**, with six completed native-physics
receipts across two different topologies. An additional task was deliberately
interrupted by terminating its host. The retained browser recovered to a new
epoch and remained disarmed without replaying any action.

The npm install came from `open-industries@0.2.0`. Python imported OpenForma from
`/tmp/sdk7-venv/lib/python3.12/site-packages`, not its checkout. The consumer ran
in `/tmp/sdk7-consumer`. OpenForma was an installed wheel built from merged commit
`5cd7ed9853bfa9cea8c7952910c8c7fd5cd737b3`; its full wheel hash is in `report.json`.
The wheel's version metadata remains 0.4.2, so version alone is insufficient.

The separate downloaded PyPI 0.4.2 wheel was inspected directly: it lacks both the
packaged host and launcher (`registry-openforma.json`). **A new OpenForma release
is still required for registry-only installation.** Nothing was published by this
benchmark. The source build is an explicit staging workaround.

## Evidence

- `report.json`: complete assertions, hardware/software environment, actual timings.
- `receipts.json`: all six completed receipts, simulated feedback provenance,
  configuration hashes, and measured submission-to-observed-completion durations.
- `evidence.json.gz`: full sampled telemetry/body transforms, displayed poses,
  lifecycle transitions, command attempts, receipts, expected interruption error.
- `pip-freeze.txt`: the Python dependency environment used for this run.
- `npm-package.json`: published artifact size and integrity; `npm-pack.json.gz`
  contains the complete 1,584-entry package inventory (29,265,267 compressed bytes;
  53,598,125 unpacked bytes).
- `initial-timeout.json`: an earlier failed rotary receipt. Euler integration with
  these servo gains stalled the second target around −26° instead of −30°; the
  runtime correctly timed out. Switching the declarations to MuJoCo `implicitfast`
  resolved it without changing targets, force limits, completion tolerance,
  timeout or physical guards. A direct runtime reproduction also exhibited the
  original failure without a browser.

Measurements use Chromium 140 with software rendering at 1280×800 on a Linux
Xeon Platinum 8573C environment (9 logical CPUs exposed). They include world
replacement and WebGL submission, not GPU completion. This is live observation,
not a 60 FPS claim. See `report.json` for the final sample counts and percentiles.
The current viewport rebuilds its world for each update, so larger scenes need
separate benchmarking. Six successful joint actions do not establish general
robot planning, hardware safety, grasping or material transfer.

Decompress the full trace with `gzip -dc evidence.json.gz > evidence.json`.
The executable test and fixtures remain the source of the benchmark; screenshots
only illustrate its UI.
