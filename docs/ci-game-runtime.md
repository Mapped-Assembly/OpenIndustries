# Game runtime CI performance (#68)

Game runtime owns Node/TypeScript coverage; Python FIELD-LAB and other workflows remain separate. The [test inventory](ci-game-runtime-inventory.md) lists every command, simulation file, platform requirement, shared resource and overlap with other workflows.

## Why consolidation regressed feedback

PR #70 replaced five parallel groups per OS with one sequential job per OS. In its completed run, Ubuntu spent 2,013 seconds testing and Windows 2,553 seconds testing. Checkout, Node setup and npm installation across the two jobs cost only 48 seconds, versus 209 seconds across the previous ten jobs. Saving setup did not compensate for serializing the critical path.

The long tests use injected clocks and real file-backed SQLite. They are predominantly CPU-heavy validation, projection and history replay, not arbitrary sleeps. Manufacturing, units, combat and victory repeat the same recovered-stock preparation, but then take distinct branches. None was removed as redundant. The harness now reuses a freshly read projection within a block with no action/clock change, instead of repeatedly issuing the same expensive read transaction. Every assertion remains; fresh reads still follow actions, ticks and restarts. There is no cross-operation cache, mocked persistence or product-code change.

A local V8 CPU profile of the original manufacturing scenario attributed about 82.5% of self samples to resource balance checks, JSON validation/copying and command/game canonicalization; idle samples totaled only 0.138 seconds. In one Node 24.22.1 profiled pair on this shared host, the original scenario took **679.35 seconds elapsed / 726.30 seconds child CPU**, versus **509.64 / 546.02 seconds** after the harness edit (about 25% less each). Both passed with byte-identical PASS output. This is diagnostic evidence, not a repeatable Actions speedup claim: host load, instrumentation and Node version differ from CI. No product validation was bypassed.

One baseline cannot establish runner-cost causality: four pre-consolidation runs ranged from 91.42 to 101.90 runner-minutes, while two consolidated samples took 95.50 and 99.78. The wall-time regression is clear: those four runs took 20.32–24.85 minutes, versus 43.25 and 43.82 after serialization.

## Implemented check topology

| Stable check | Coverage and execution |
| --- | --- |
| `Browser change detection` | Stdlib classifier/accounting regressions; complete Git history; conservative classification |
| `Ubuntu suite` | Material build and committed-output verification, CI orchestration regressions, **all eight original suites**, at most two top-level suite processes |
| `Windows compatibility` | Material build/output verification, orchestration regressions, materials, all simulation, game/robot MCP, MCP rooms, and full manufacturing chain; at most two top-level suite processes |
| `downstream-browser` | Pinned integration and results entrypoints in a two-process pool, with desktop/mobile results evidence; runs unless successful classification explicitly says docs-only |
| `Game runtime browser full` (separate workflow) | Full desktop/mobile match including its gesture precheck and evidence upload; manual only via **Actions → Game runtime browser full → Run workflow** |
| `Windows full regression` (separate workflow) | All eight suites on Windows, every Monday at 07:23 UTC and via **Actions → Game runtime Windows full → Run workflow** |

`concurrently` was already a locked development dependency. The three npm CI profiles use its bounded process pool, explicit `--success all`, suite-name prefixes and `--timings`. A failed suite fails the check; the remaining suites continue so one failure does not hide another. No npm/Python dependency or orchestration framework was added. Regression tests execute the actual installed CLI with short fixtures to verify failure propagation, completion, labels and the concurrency bound, as well as protecting the suite inventory.

Independent scripts own unique temporary directories/databases; services use ephemeral ports or stdio. Material output builds before the pool starts. Only simulation builds the local viewer output. Concurrency is capped at two because these scenarios consume CPU; the simulation command also uses Node's existing file-level test concurrency. Within-job concurrency avoids duplicate checkout/install and extra required-check names, but provides less CPU isolation than separate runner jobs. Actual Actions results, rather than local CPU count, decide whether this is sufficient.

npm download caching remains enabled. Superseded PR runs cancel; main pushes retain validation. Job timeouts are reduced from 65/80 to 35 minutes, not raised to mask slow/failing tests. Full Windows has a separate 45-minute guard.

## Manual full browser match

The full real-time two-browser match no longer runs on pull requests or main pushes.
Run **Actions → Game runtime browser full → Run workflow**, select the branch, and
start the workflow when full recovery-through-victory browser coverage is needed.
The workflow becomes available in the Actions menu after merge to the default branch.
It uses the same pinned downstream commit, Playwright image, package version check,
35-minute timeout and evidence upload as the automatic browser job. The downstream
`test:browser:full` command is unchanged, including its gesture precheck.

Routine browser checks retain `test:browser:results` and `test:integration`.
Ubuntu and Windows backend suite coverage is unchanged. Full-match browser failures
can now remain undetected until a manual run; the shorter checks do not replace that
scenario. Historical measurements below describe the former automatic full-match setup.

## Windows coverage ownership

All original Ubuntu commands remain on every PR: `test:materials`, `test:simulation`, `test:mcp-game`, `test:mcp`, `test:manufacturing`, `test:units`, `test:combat`, `test:victory`.

The default Windows profile retains native SQLite transactions, migrations, competing processes/connections, SQL-fault rollback, immutable receipts, filesystem paths/symlink handling, stdio, kill/restart, persistence and the complete recovered-stock manufacturing chain. It also retains the cheap platform-independent tests within materials and simulation; maintaining fine-grained test-name exclusions would save little and risk drift.

| Windows command moved out of default PR checks | Coverage retained |
| --- | --- |
| `test:units` | Entire unique manufactured turret/launcher, repair, destruction and salvage chain runs every PR on Ubuntu and weekly/manual on Windows. Windows PR simulation retains unit policy tests; manufacturing/native suites retain database/process compatibility. |
| `test:combat` | Entire manufactured combat/capture/retreat/timed-salvage chain runs every PR on Ubuntu and weekly/manual on Windows. Windows PR simulation retains combat policies plus native persistence/concurrency regressions. |
| `test:victory` | Entire manufactured tower-destruction/victory/frozen-resource chain runs every PR on Ubuntu and weekly/manual on Windows. Windows PR simulation retains file-backed finalization, simultaneous writers, rollback, restart and untrusted-winner rejection. |

These three scenarios are **deferred on Windows, not equivalent to the remaining tests**. Risk: a Windows-only interaction unique to these chains may be discovered by the weekly run rather than before merge. Run the full Windows workflow manually before releases and when changing native runtime or these chains. The schedule becomes active only after merge. This new weekly workflow has been linted and its full-profile wiring regression-tested; the deferred Windows chains await its first scheduled/manual execution. Do not make its weekly-only check required on PRs.

Counts before and after should remain 16 material TAP cases plus the authority script, and 113 simulation cases on Ubuntu / 110 passes plus 3 existing POSIX skips on Windows. Script scenarios contain assertions rather than individually enumerated TAP cases; their PASS log lines are not advertised as test counts. Unrelated workflows retain their distinct browser, systemd, Caddy, vision, scene and FIELD-LAB coverage; no similar-looking suite was deleted.

## Browser selection and failure behavior

Only recognized root prose, Markdown/media under `docs/`, license text and issue templates skip browser integration. Unknown paths, source Markdown, executable MDX, UI, API, shared runtime, tests, fixtures, configuration, dependency and workflow changes run it. Missing/invalid base history and empty diffs fail open. Rename detection is disabled so both old and new paths are classified. Real temporary-Git regression cases cover renames and missing objects.

A failed change-detection job or absent output also runs browser integration, while leaving the detector failure visible. Cancellation still stops superseded work. Conditional skipping is at job level, so the check reports a skipped result rather than vanishing through a workflow path filter.

## FIELD-LAB initialization failure found during validation

The documentation-only repeat also exposed a failure in the separate FIELD-LAB browser harness: its initial `window.ready` wait timed out before fixture import, on both the original attempt and one targeted rerun. Those jobs consumed 168 and 249 seconds respectively, outside the Game runtime totals below. The old harness collected page errors but printed them only after later assertions, so the logs cannot identify the precise initialization error. The unchanged Game runtime checks continued independently.

Inspection found a concrete shared-resource hazard: the import-page Vite server and the child live station used the same `node_modules/.vite` optimizer cache despite different plugin configurations and optimizer hashes. Either could replace dependencies while the other served a page. This is consistent with the failure, but the old logs do not prove that an outdated dependency response caused these two timeouts.

The harness now puts the import-page server's cache in its unique temporary directory, leaving the live station and product behavior unchanged. Startup failures print bounded page, console, HTTP/request and station diagnostics and save JSON plus a screenshot through the existing evidence upload. The original readiness limit and all assertions remain. Cleanup also handles browser-launch failure and drains both child output pipes. Node 22 playback and TypeScript validation passed locally; local real-browser validation was unavailable because the locked browser downloads returned invalid ZIPs. Actual Actions validation and the final check state are recorded in PR #72 and issue #68.

## Measurements

All times below are whole-job start→completion sums or first-job-start→last-job-completion envelopes, including setup/cleanup. Queueing before the first job starts is excluded; gaps and staggered starts inside the envelope are included. These are **elapsed runner-minutes, not billed cost**. The table measures the Game runtime PR workflow; separate repository workflows and the weekly/manual full Windows run incur additional allocations and are not included in these per-PR totals. Windows rates/multipliers, public-repository allowances, billing rounding and plan details are not supplied by this API, so no dollar saving is claimed.

| Architecture / run | Executed jobs | Runner min | Wall min |
| --- | ---: | ---: | ---: |
| [Requested baseline 41231502401](https://github.com/Mapped-Assembly/OpenIndustries/actions/runs/41231502401) | 11 | 91.42 | 24.85 |
| [Additional baseline 41236666779](https://github.com/Mapped-Assembly/OpenIndustries/actions/runs/41236666779) | 11 | 98.83 | 21.65 |
| [Additional baseline 41239187367](https://github.com/Mapped-Assembly/OpenIndustries/actions/runs/41239187367) | 11 | 97.85 | 20.60 |
| [Immediately before #70, 41243311718](https://github.com/Mapped-Assembly/OpenIndustries/actions/runs/41243311718) | 11 | 101.90 | 20.32 |
| [Serialized #70, 41243871762](https://github.com/Mapped-Assembly/OpenIndustries/actions/runs/41243871762) | 4 | 95.50 | 43.25 |
| [Serialized #70 repeat, 41247889417](https://github.com/Mapped-Assembly/OpenIndustries/actions/runs/41247889417) | 4 | 99.78 | 43.82 |
| [Native-installer prototype, 41248769031](https://github.com/Mapped-Assembly/OpenIndustries/actions/runs/41248769031) | 4 | **47.43** | **21.67** |
| [Identical prototype repeat, 41250492156](https://github.com/Mapped-Assembly/OpenIndustries/actions/runs/41250492156) | 4 | **52.32** | **29.30 — wall target missed** |
| [Final pinned-image architecture, 41253156660](https://github.com/Mapped-Assembly/OpenIndustries/actions/runs/41253156660) | 4 | **40.58** | **17.58** |
| [Same Game implementation, 41254463758](https://github.com/Mapped-Assembly/OpenIndustries/actions/runs/41254463758) | 4 | **48.95** | **19.55** |
| [Game architecture with FIELD-LAB repair, 41256057813](https://github.com/Mapped-Assembly/OpenIndustries/actions/runs/41256057813) | 4 | **40.45** | **17.55** |

The earliest baseline precedes embodied changes; the immediately pre-#70 main run shares product state with #70. The eight suite entrypoints and 16/113 case counts match across the compared runs. Both prototype runs completed successfully with all eight repository workflows green. The second commit changed only documentation/evidence, so its implementation is identical. It missed the wall target and is retained in the comparison. Their means are **49.88 runner-minutes and 25.48 wall minutes**; those prototype samples alone did not establish a repeatable latency win against the requested baseline. The target remains **below 91.42 runner-minutes and 24.85 wall minutes** with accounted coverage. All three completed final-image runs meet both targets; subsequent check status and timings are tracked in [PR #72](https://github.com/Mapped-Assembly/OpenIndustries/pull/72) and [issue #68](https://github.com/Mapped-Assembly/OpenIndustries/issues/68). Three final-image samples do not establish long-term variability.

The first new run beats the requested baseline by **48.1% runner time and 12.8% wall time**. Job allocations were Ubuntu **18.57 min**, Windows **7.25 min**, filter **0.10 min**, browser **21.52 min**. Linux allocations total **40.18 min**; Windows **7.25 min**. All eight Ubuntu suite commands passed, with **113 simulation and 16 material TAP cases**; Windows retained **110 simulation passes / 3 existing skips and 16 material passes**. All five orchestration regression methods passed on both OSes, and all 26 classifier/accounting tests passed. Browser integration, results, gesture and full desktop/mobile match passed and uploaded evidence. [Machine-readable job timestamps and per-OS totals](evidence/ci-runtime/measurements.json) preserve the calculation inputs.

The browser set the critical path in both prototype samples. The first began 9 seconds after the first job started, versus 3.92 minutes in the requested baseline; its own duration varies (18.30 minutes in #70, 21.52 in the first prototype and 29.17 in the repeat). The first Ubuntu pool used 18.17 minutes with 2,004.86 seconds summed across overlapping commands: per-command elapsed time is not CPU time or runner billing. Its late MCP-game tail leaves some capacity idle, but an additional Ubuntu job would not shorten either observed browser-bound workflow and would add setup/maintenance. This supports keeping bounded within-job concurrency. The older matrix's four-run wall range starts at 20.32 minutes.

The repeat allocated **11.38 min Ubuntu**, **11.68 min Windows**, **0.08 min filter** and **29.17 min browser**, retaining the same 16 material cases, 113 Ubuntu simulation passes and 110 Windows passes / 3 existing skips. Ubuntu improved while Windows slowed on the same implementation, demonstrating substantial host variation. Both native profiles still finished comfortably before the browser.

The repeat exposed the remaining external setup cost: `playwright install --with-deps chromium` took **479 seconds versus 18 seconds**. APT reported downloading **17.9 MB of font packages in 7 min 41 sec (461 seconds)**, with retries against `azure.archive.ubuntu.com` and a fallback to `archive.ubuntu.com`; native libraries were already installed. The full Chromium download took only **3.73 seconds**, FFmpeg **0.54 seconds**, and headless shell **2.81 seconds**. Browser execution stayed effectively unchanged: integration **51 vs 50 seconds**, results **107 vs 105**, full match **1,093 vs 1,098**. The 461-second installer increase explains almost all of the 458-second wall-time increase. Neither subtracting it nor discarding the slow sample would be a valid measured improvement. `--only-shell` alone would save approximately four seconds and would not fix this bottleneck.

The pinned downstream source was also audited: its full desktop/mobile match performs real recovery, recharge, inspection, processing, manufacture and combat against the production wall clock and one-second scheduler. It has no unconditional full-match sleeps or repeated application build. The two crews deliberately serialize revision-sensitive operations. The browser refinement starts that existing full entrypoint first and overlaps the independent results/integration entrypoints with at most two processes. Their serial work cost 95 seconds historically and 155 seconds in the first new run. Each owns a temporary database and service/app ports; screenshots use distinct result-*, gesture-* and full-match/world/manufacturing names. The full match still runs its gesture precheck and revision-sensitive two-client sequence internally. No test is patched, accelerated, or omitted. The first final-image Actions run passed all three entrypoints together; further samples remain useful for assessing CPU contention and host variation.

The final browser job uses the official **Playwright 1.63.0 Noble image**, pinned as `mcr.microsoft.com/playwright:v1.63.0-noble@sha256:eff16c30e6f3f4af0a03fa4b706120d5e9b0891c344a27d64559aff5900a4a27`, matching the immutable downstream client's Playwright package. A version guard fails if that package changes without a matching image update. The image supplies browsers, native libraries and fonts, so the job no longer performs APT/browser installation on every run. Node remains version 22; the workspace path is obtained inside the container. The same headless browser entrypoints and assertions run, with no executable override. The first final-image run pulled and initialized the container in **32 seconds**, passed the version guard and all three browser entrypoints, and included that startup cost in the reported allocation. Registry throughput can still vary; a pinned image removes repeated APT font installation, not all network dependence.

Local validation passed under **Node 22**: all eight Ubuntu suite commands, the application build, and material package build/committed-output verification. All **32 CI regression methods** passed, including classifier/accounting, suite inventory, real concurrency/failure behavior and browser profile wiring. `actionlint` passed for the changed workflows. The first final-image Actions run additionally verified container startup, image pull, the version guard, browser execution and measured performance. The weekly/manual full Windows workflow still awaits its first scheduled/manual execution after merge.

The **first final-architecture sample** completed all **18 checks across eight workflows** successfully. Game runtime allocated **40.58 runner-minutes** and finished in **17.58 wall minutes**, including container initialization and cleanup: **55.6% less runner time and 29.2% less wall time** than the requested 91.42 / 24.85 baseline. Ubuntu used **11.25 min**, Windows **11.78 min**, detection **0.08 min**, and browser **17.47 min**; all Linux jobs together used **28.80 min**. This is a completed measurement, not an estimate or a subtraction of setup overhead.

The final browser pool took **994 seconds**. Its overlapping processes reported **993.468 seconds full**, **71.056 results**, and **41.075 integration**, all exit zero. The independent results/integration work overlapped the full match for **112.131 summed seconds**. The full match itself was faster than the prototype's 1,093/1,098-second samples, but these unmatched hosts do not establish that the architecture caused that reduction; retain it as observed run variation. Logs confirm the full entrypoint's gesture precheck, real desktop/mobile recovery/manufacturing/combat, authoritative victory and restart/reconnect; results and HTTP/MCP integration also passed. All eight Ubuntu and five selected Windows suites passed, with unchanged **16 material cases**, **113 Ubuntu simulation passes**, and **110 Windows passes / 3 existing POSIX skips**. The 26 classifier/accounting methods and six orchestration methods passed; both OSes ran the six orchestration methods. Named process timings and complete job/step timestamp inputs are retained in the measurement JSON.

The documentation-only repeat completed all four Game runtime jobs successfully in **48.95 runner-minutes / 19.55 wall minutes**. Ubuntu used **18.55 min**, Windows **10.90 min**, detection **0.10 min**, and browser **19.40 min**. Container initialization took **27 seconds**; the browser pool took **1,117 seconds**, with full/results/integration all passing in **1,116.959 / 141.764 / 59.788 seconds**. All original suite and case counts remained intact. The two final-architecture samples therefore average **44.77 runner-minutes / 18.57 wall minutes**, about **51.0% / 25.3% below** the requested baseline. Both meet both targets, while their different native and browser timings demonstrate material host variation. Two samples are evidence of improvement, not a long-term latency guarantee.

The second head had **17 of 18 overall checks successful**: the separate FIELD-LAB browser initialization failed twice as documented above. Thus its Game runtime performance result must not be described as an all-green repository run. The subsequent harness-fix commit preserves the Game runtime architecture; its complete check state and further timings are tracked in PR #72 and issue #68 without triggering an endless documentation-only CI cycle. The subsequent Game run passed in **40.45 runner-minutes / 17.55 wall minutes**, with all eight Ubuntu and five Windows suites, unchanged case counts, and all browser entrypoints passing. Ubuntu used **12.65 min**, Windows **10.28 min**, detection **0.10 min**, and browser **17.42 min**. Image initialization took **30 seconds**. Across the three final-architecture runs, runner time is **40.45–48.95 min** and wall time **17.55–19.55 min**, averaging **43.33 / 18.23 min**. All three beat both requested targets; variation remains visible. On that head, the repaired FIELD-LAB native/render job passed twice on fresh runners (322 and 248 seconds), with the formerly failing browser step passing in 8 and 7 seconds. The remaining overall check was the separate native installer timeout described below, so this was still **17/18 overall checks successful**, not an all-green repository head.

The earlier **29.30-minute native-installer miss remains in the evidence**; host variation, registry throughput and deferred full Windows coverage remain explicit limitations.

Reproduce metrics from a completed run (WSL2 or any shell with GitHub CLI and Python):

```bash
gh api 'repos/Mapped-Assembly/OpenIndustries/actions/runs/RUN_ID/jobs?per_page=100' | python3 scripts/ci_run_metrics.py
```

The script rejects unfinished, empty or truncated responses instead of reporting misleading partial totals; it excludes skipped jobs even when they have timestamps and reports unsuccessful job counts. Use one completed attempt consistently. Per-OS times and suite timings must be retained alongside aggregate values. Failed/cancelled attempts do not establish a performance win.

## Native browser dependency setup

A later validation head exhausted the unchanged Local persistent runtime job's 15-minute limit inside Playwright's APT dependency setup, before any runtime/browser/systemd assertions ran. Its allocation was **914 seconds**, approximately **901 seconds** in the installer. Logs showed Azure Ubuntu mirror retries for release metadata and package indexes, partial HTTPS archive fallback, and then no completion. That failure is recorded separately from Game runtime measurements.

This job must remain on native `ubuntu-24.04` because it verifies actual systemd deployment and recovery. A small setup step now removes only the regional Azure mirror from the exact known hosted-runner mirror list, retaining the existing official HTTPS archive/security mirrors. An unknown, missing or symlinked mirror-list layout is left untouched with a notice, and the full installer continues. Repository suites, components, signing configuration and package/font requirements are unchanged. The step prints the retained mirrors; it does not raise retries or timeouts. The original `playwright install --with-deps chromium`, `OI_TEST_BROWSER=true`, runtime test, systemd unit validation, smoke test, diagnostics and 15-minute guard remain. Six temporary-file shell fixtures and actionlint validated the guard before actual Actions validation. Network availability is still an external dependency; the final native-job and repository results are recorded in PR #72 and issue #68.

## Required checks and completion gate

Available branch metadata reports `main` unprotected, enforcement off and no required contexts. The rulesets list is empty. Detailed `GET /repos/Mapped-Assembly/OpenIndustries/branches/main/protection` returns **403: Resource not accessible by integration**. Thus current accessible metadata shows no enforced check list, but detailed administration could not be inspected.

An administrator should verify **Settings → Branches** and **Settings → Rules → Rulesets**. If enforcing PR gates, select `Ubuntu suite`, `Windows compatibility`, `Browser change detection`, and `downstream-browser`; remove obsolete `mcp (ubuntu-latest)`, `mcp (windows-latest)` and equivalent manufacturing/units/combat/victory matrix names if still configured. Keep unrelated required checks. Confirm a documentation-only PR reports browser skipped successfully. Do not require the scheduled-only `Windows full regression` check.

Keep #68 open until the implementation is merged with passing checks, actual performance evidence and acknowledged Windows coverage policy. No automatic merge is configured by this change.
