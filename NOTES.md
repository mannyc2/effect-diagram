# Notes

What a lane chose where plan/PLAN.md, plan/API.md and SYNTHESIS.md are silent: the smallest thing consistent with
them, one line each, newest step last. A choice the user owns (plan/DECISIONS.md) is built as the lead's default and
named that way; it is not the user's pick.

## Step 1: Ground

- DECISIONS 1, the lead's default: two packages, `effect-diagram` (published, Effect `~4.1.7` peer) and
  `effect-diagram-ui` (private, version 0.0.0, until Effect UI is released).
- DECISIONS 10, the lead's default: Node hosts vitest (`bun run test` and `ready` run `node_modules/.bin/vitest`,
  whose shebang is node) and runs the bench's measured consumer rows (firstDraw, firstBoard, hot on node); every
  other command runs through bun. Without the user's confirmation the node rows go and tests run under
  `bun --bun vitest`.
- Pins: bun 1.4.2, TypeScript 7.1.0-beta patched by @effect/tsgo 0.74.1 (`tsc --version`:
  7.1.0-beta+effect-tsgo.0.74.1; r7b's pin, and one of the two versions tsgo 0.74.1 supports), Effect 4.1.7 and
  @effect/vitest 4.1.7, vitest 5.1.2, dprint 0.66.1 with Effect's settings, oxlint 1.96.0, API Extractor 7.60.2
  (it analyses with its bundled TypeScript 6.0.3), puppeteer-core 26.0.0.
- TypeScript 5.9.3 is installed as `typescript-5.9` for its JS API, which TypeScript 7 lacks: the PURE-mark parser,
  measure.ts's exports and examples, and check-packed's consumers.
- The package keeps version 0.1.0-beta.0 (the published beta is today's code); the release that ships the rewrite
  sets its own.
- The Geist fonts moved to `packages/effect-diagram/fonts` (only OFL.txt ships until step 3 makes
  `fonts/geist`); the package has its own README.md and a copy of LICENSE, since npm ships them from its folder.
- RELEASING.md moved to the root, since docs/ is a removed path; it and publish.yml pack with `bun pm pack` and
  check the archive with `bench/gates/packed.ts --tarball`. Publishing keeps `npm publish` for provenance.
- Every gate and harness lives under bench/ (today's scripts/ is a removed path): `ready.ts`, `gates/`, `build.ts`,
  `plant.ts`, `ab.ts`, `effect-main.ts`, `audit/`, `measure.ts`. Machine paths come from flags or the gitignored
  `bench/local.json` (`pinned`, `chrome`; see `bench/local.example.json`).
- The root package depends on both packages (`workspace:*`), so tests and bench page fixtures import them by name.
- Package sources compile with lib ES2023 and DOM; check-packed's no-DOM consumer (lib ES2023 only) holds the
  core's declarations to need no DOM, counting only errors in the package's own files.
- The tsgo severity map raises 30 rules to error; experimental APIs are errors except `effect/TextDiff` in the core
  (Patch.diff) and Effect UI in effect-diagram-ui; unstable APIs are allowed (the core lists the modules the
  declared API imports); `apiStabilityLeak` is an error on public modules (not `internal/`, not the barrel); tests,
  bench and bins relax the platform and global rules. Per-file overrides replace the base allow-list, as tsgo
  documents; a planted `effect/Glob` call in the core fails and `effect/TextDiff` passes.
- `ready` runs `effect-tsgo diagnostics --strict` after tsc, so Effect's default warnings fail too; a lane that
  finds one noisy turns it off in tsconfig.base.json with its reason here.
- oxlint bans the `effect` barrel everywhere, and in package sources `node:*`, `bun:*`, `@effect/platform-*` and
  Effect UI outside effect-diagram-ui; `ready` denies warnings.
- vitest runs with `--passWithNoTests` only while a project's folder holds no test (ready.ts decides), so a broken
  glob can't pass silently later. Code vitest loads uses `import.meta.dirname`, not Bun's `import.meta.dir`.
- Lines gate: the package is packages/effect-diagram/src, its bin/ and packages/effect-diagram-ui/src; type
  folders are the lowercase names (quadrantChart is `quadrant`); a step's lines are the net code-line change of
  its `Step:` commits since 9fed63dc (merges skipped) plus the working tree for the current step (`--step`, `$STEP`,
  or the branch `lane/<id>-...`); steps with no row (1, 13, 14, 15) may add no package code; a commit that changes
  package code without a trailer fails.
- Bytes gate: an export with no row fails, a row with no export or fixture is pending; `./fonts/geist` is held by
  `fontModule`; a page is its fixture, keyed by the hash locked in `bench/pages.lock.json` (`bun run bytes --lock`,
  with the reason in the commit); draw-only pages are those named "draw only" and the morph page; Effect-inside
  builds give `effectBundled` and `effectBundledFromMermaid`, and Schema modules are counted in them.
- PURE gate: package sources, not bin/; besides s1's rule it flags top-level statements, static initializers and
  blocks, and tagged templates at module level.
- API report: one API Extractor run per package over a generated `dist/__api__.d.ts` that re-exports each entry as
  a namespace (API Extractor takes one entry point); the report is `packages/<name>/etc/<name>.api.md`.
- check-packed: the tarball's file list is held in `etc/files.txt`; bun imports each entry; TypeScript 5.9 checks
  a consumer three ways. Node imports nothing there (PLAN's rule on node).
- measure.ts: lines by the bun port of loc.py, equal to loc.py on today's 637 files (src, test, bench, scripts,
  examples, lint: 159,300 lines, 116,812 code, 0 differences per file). today.json measures first runs from source
  only, so no run builds into the pinned worktree.
- Hot rows (BUDGETS `hot`, `parse`): each process takes r5's upper median; a row is the median of 3 process
  medians, bun and node interleaved. textWraps times the 4,402 wraps of today's corpus drawings, kept as
  `bench/fixtures/wraps.json` (by `bench/fixtures/make-wraps.ts`), so both probes time the same input.
- typeDraw figures depend on which types ran earlier in the process: today's flowchart, calls 7-36, took 0.499 ms
  after the eight types before it and 1.028 ms alone. An A/B gives both sides the same `--types`.
- A/B: rounds run A then B; a pair is the median of B's run medians over A's. The gated layout pair uses fresh
  graphs (BUDGETS `time`); the prepared-graph figure s0 compared is reported beside it, not gated.
- Effect main is pinned at b65551a (s1's commit). A pkg.pr.new build carries its commit's package.json version
  (4.1.7 at b65551a), so the peer-range check reads that string until main's version moves; Effect UI's views
  (step 12) need 9e39a91 or later.
- The render audit is one bun script (bench/audit/audit.ts) with r11's harness.js; CI uses the runner image's
  Chrome. loss.py's split-word count is not ported (lost words and numbers are). It reports `unsupported` until a
  type draws.
