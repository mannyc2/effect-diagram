# Notes

What a lane chose where plan/PLAN.md, plan/API.md and SYNTHESIS.md are silent: the smallest thing consistent with
them, one line each, newest step last. A choice the user owns (plan/DECISIONS.md) is built as the lead's default and
named that way; it is not the user's pick.

## Step 1: Ground

- DECISIONS 1, the lead's default as re-checked on 2026-12-02 (still the user's call): one package,
  `effect-diagram` (Effect `~4.2.0` peer), its Effect UI views in `src/ui/` behind `effect-diagram/ui` and
  `effect-diagram/ui/testing` (step 12 builds them). The reason is DECISIONS 1's own "what would change it": Effect
  4.2.0 ships Effect UI inside `effect` (effect/ui, effect/ui/html, effect/ui/testing, effect/ui/html/testing), tagged
  `@stability unstable` and not experimental, which PLAN's "Unstable Effect modules are fine" admits to the
  published package. Step 1 first built the earlier default, two packages with a private `effect-diagram-ui`;
  c6a5989c removed that package.
- DECISIONS 10, the lead's default: Node hosts vitest (`bun run test` and `ready` run `node_modules/.bin/vitest`,
  whose shebang is node) and runs the bench's measured consumer rows (firstDraw, firstBoard, hot on node); every
  other command runs through bun. Without the user's confirmation the node rows go and tests run under
  `bun --bun vitest`.
- Pins: bun 1.4.2, TypeScript 7.1.0-beta patched by @effect/tsgo 0.74.1 (`tsc --version`:
  7.1.0-beta+effect-tsgo.0.74.1; r7b's pin, and one of the two versions tsgo 0.74.1 supports), which type-checks
  the workspace and every check-packed consumer: TypeScript 7 is the TypeScript effect-diagram supports for its
  consumers (the user's ruling, "lets use typescript 7"; the package README says so). Effect 4.2.0 and
  @effect/vitest 4.2.0 (the user's ruling, "4.2.0"; the peer is `~4.2.0`, not wider), vitest 5.1.2, dprint 0.66.1
  with Effect's settings, oxlint 1.96.0, API Extractor 7.60.2 (it analyses with its bundled TypeScript 6.0.3),
  puppeteer-core 26.0.0, and typescript-5.9 (TypeScript 5.9.3) as a parser library only (next line).
- `typescript-5.9`, the lead's default (the TypeScript 7 ruling does not cover it): TypeScript 5.9.3 kept as a
  JS-API library, because TypeScript 7 ships no JS API. It parses source and lists export names; it never
  type-checks the package or its consumers (no diagnostics are read). Its users: bench/lib/ts.ts loads it (the
  only import); bench/lib/pure.ts parses package sources for PURE marks, for bench/gates/pure.ts (`ready`'s pure
  stage) and bench/test/pure.test.ts (`ready`'s tests stage); bench/measure.ts parses example sources (the
  `examples` measure, `parseFile`) and lists each entry's exports with the checker's getExportsOfModule (the
  `exports` measure, `measureExports`). The root package.json carries the alias, `npm:typescript@5.9.3`.
- The package keeps version 0.1.0-beta.0 (the published beta is today's code); the release that ships the rewrite
  sets its own.
- The Geist fonts moved to `packages/effect-diagram/fonts` (only OFL.txt ships until step 3 makes
  `fonts/geist`); the package has its own README.md and a copy of LICENSE, since npm ships them from its folder.
- RELEASING.md moved to the root, since docs/ is a removed path; it and publish.yml pack with `bun pm pack` and
  check the archive with `bench/gates/packed.ts --tarball`. Publishing keeps `npm publish` for provenance.
- Every gate and harness lives under bench/ (today's scripts/ is a removed path): `ready.ts`, `gates/`, `build.ts`,
  `plant.ts`, `ab.ts`, `effect-main.ts`, `audit/`, `measure.ts`. Machine paths come from flags or the gitignored
  `bench/local.json` (`pinned`, `chrome`; see `bench/local.example.json`).
- The root package depends on the package (`workspace:*`), so tests and bench page fixtures import it by name.
- Package sources compile with lib ES2023 and DOM; check-packed's no-DOM consumer (lib ES2023 only) holds the
  core's declarations to need no DOM, counting only errors in the package's own files.
- The tsgo severity map raises 30 rules to error; experimental APIs are errors except `effect/TextDiff` in the core
  (Patch.diff); unstable APIs are allowed (the core lists the modules the declared API imports, and src/ui adds
  effect/ui); `apiStabilityLeak` is an error on public modules (not `internal/`, not the barrel), src/ui included:
  the allow-list does not quiet it (tsgo 0.74.1), and it reports a parameter typed `Html.H` as well as a property or
  a result, so a view export that exposes an effect/ui type is tagged `@stability unstable` itself, as the declared
  ui/BoardView.ts and ui/testing.ts are (a tagged one passes); tests, bench and bins relax the platform and global
  rules. Per-file overrides replace the base allow-list, as tsgo
  documents; a planted `effect/Glob` call in the core fails and `effect/TextDiff` passes.
- `ready` runs `effect-tsgo diagnostics --strict` after tsc, so Effect's default warnings fail too; a lane that
  finds one noisy turns it off in tsconfig.base.json with its reason here.
- oxlint bans the `effect` barrel everywhere, and in package sources `node:*`, `bun:*`, `@effect/platform-*`,
  `@effect/ui*` (Effect UI ships inside effect) and `effect/ui*` outside `src/ui/`, the boundary the second package
  gave; src/ui's override restates the list without effect/ui, since an override's rule replaces the one before it.
  `ready` denies warnings.
- vitest runs with `--passWithNoTests` only while a project's folder holds no test (ready.ts decides), so a broken
  glob can't pass silently later. Code vitest loads uses `import.meta.dirname`, not Bun's `import.meta.dir`.
- Lines gate: the package is packages/effect-diagram/src (src/ui included) and its bin/; type
  folders are the lowercase names (quadrantChart is `quadrant`); a step's lines are the net code-line change of
  its `Step:` commits since 9fed63dc (merges skipped) plus the working tree for the current step (`--step`, `$STEP`,
  or the branch `lane/<id>-...`); steps with no row (1, 13, 14, 15) may add no package code; a commit that changes
  package code without a trailer fails.
- Bytes gate: an export with no row fails, a row with no export or fixture is pending; `./fonts/geist` is held by
  `fontModule`; a page is its fixture, keyed by the hash locked in `bench/pages.lock.json` (`bun run bytes --lock`,
  with the reason in the commit); draw-only pages are those named "draw only" and the morph page; Effect-inside
  builds give `effectBundled` and `effectBundledFromMermaid`, and Schema modules are counted in them. Effect is
  outside as `effect` and `effect/*`, effect/ui with it; the Effect-inside builds bundle all of it, Effect UI
  included now that it ships inside effect (no page measured so far imports it).
- PURE gate: package sources, not bin/; besides s1's rule it flags top-level statements, static initializers and
  blocks, and tagged templates at module level. Since 2026-12-02 it also flags two shapes Bun 1.4.2 keeps however
  they are marked: a read of a call's result (`make().fields`, `make()[0]`; a chain that calls the member,
  `make().annotate({})`, is dropped and passes) and a spread (`{ ...x }`, even of a literal, which Bun keeps too;
  `[...x]` and `f(...x)` unless x is an array literal). It flags a module-level read off the module's own bindings
  too, which Bun 1.4.2 keeps: a local (`base.fields`), an imported binding other than a namespace import (`g.x`, a
  default import's `d.x`), and a read two or more levels into a namespace (`Ns.a.b`, `Ns.a[0]`; one finding per
  chain). A single-level namespace read (`Schema.String`, `Ns["a"]`) passes, as does a call on any member
  (`base.pipe(...)`, `Ns.a.pipe(...)`, marked), which Bun drops. Reads off globals (`Number.MAX_SAFE_INTEGER`,
  `Math.PI`, any name the module neither declares nor imports) are exempt, the lead's default: Bun keeps them too,
  but they keep no package code, so `const WIDE = Number.MAX_SAFE_INTEGER` in internal/scene.ts stays.
- API report: one API Extractor run per package over a generated `dist/__api__.d.ts` that re-exports each entry as
  a namespace (API Extractor takes one entry point); the report is `packages/<name>/etc/<name>.api.md`.
- check-packed: the tarball's file list is held in `etc/files.txt`; bun imports each entry; TypeScript 7 alone
  type-checks consumers of the installed tarball, with skipLibCheck false: bundler resolution and nodenext, each
  over every entry with DOM (so the views, `./ui` and `./ui/testing`, are checked with DOM as soon as they exist),
  and the core entries without DOM (lib ES2023; only errors in the package's own declarations count). The
  TypeScript 5.9 consumers went with the TypeScript 7 ruling; Effect 4.2.0's effect/ui declarations fail 5.9 with
  skipLibCheck false anyway (8 errors, TS2589 and TS2636 in ui/Component.d.ts) and pass 7. A trial view in a
  scratch clone ran all three checks green. Node imports nothing there (PLAN's rule on node).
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
- L-effect-main ended by its own condition ("Until Effect 4.2.0 ships"): with the pin at 4.2.0 and one package,
  nothing runs on two copies of effect, so CI dropped the job. bench/effect-main.ts stays a manual check,
  `--commit <sha>`, defaulting to 14218bb: main's newest commit with a pkg.pr.new build on 2026-12-02, after
  b16fde2 (4.2.0's Version Packages commit). Its build says 4.2.0, inside `~4.2.0`.
- The render audit is one bun script (bench/audit/audit.ts) with r11's harness.js; CI uses the runner image's
  Chrome. loss.py's split-word count is not ported (lost words and numbers are). It reports `unsupported` until a
  type draws.

## Step 2: Model

- Placeholders until their steps: `Text` exports only the subset the model half needs (Font, Run, Box, Measure,
  FontError, TextMetrics; step 3 adds the tables and `measure`), and `Look.Look`, `Layout.Settings` and `Engine`,
  `Fit.Form` and `Scene.Scene` are interfaces only, so `Diagram`'s declared signatures type-check (20 B each).
- `Part.Id` takes letters, digits, `_`, `.` and `-` (not first); random ids are ASCII, at most 8 characters
  (`arbitraryConstraint`), because Effect's generator cannot draw from `\p{...}` classes.
- `Kernel.Limits.maxUnits`, absent, is `maxParts × (5,000 + 10 × maxParts)` (50,000,000 at the default 2,000): work
  linear in the parts plus a pairwise term, the reading this step chose for "derived from maxParts, so a model within
  maxParts never fails on units" (step 4's layout measures it).
- `Part.acyclic` walks the field's links keyed by each element's `id`, not `Graph.findCycle`: that gives one witness
  per graph, and a parent field can close one loop per component; each loop is reported once, at the part that
  closes it (test/Part.test.ts, "reports every loop once").
- Ids win: a pointer token resolves as a key first, so a number is an index only when no part has it as key. Every
  path the library writes (diff, invert, rename, remove, salvage, problems and their fixes) names an element by its
  key where the key names it, else by its index, against the document as it stands when the operation applies
  (`internal/patch.ts` `writer`, `Keys.tokenPath`). Ids never hold `#` or `>`, so `#index` and `from->to#n` keys
  cannot meet one.
- A deep remove unsets each optional reference to the removed part, and removes whole an element that the unset
  would break under its own union member's Schema (`Check.elementTests`, `Check.breaks`: a link note whose `on` is
  required); `Keys.descending` is a total order, so one sort serves removals across collections.
- `Patch.invert` is the diff back from what the patch leaves (applied with no check), so an inverse matches parts
  by key the way `diff` does; a patch that does not apply inverts to `[]`.
- `Diagram.salvage`: input that is no JSON record starts from the guide example, encoded, with every collection
  emptied; the first `maxParts` parts in document order stay; duplicate ids are renamed by their fixes; what must
  name a missing part goes and optional references to it are unset, until none dangle; then, while the document does
  not decode, the first error's smallest array element goes (a loop breaks at its own field) or a top-level field is
  reset from the emptied example. It falls back to the emptied example, then the example; a type whose guide
  example is no model of it throws (a defect in the type, not in the input).
- `testing.arbitrary`: Effect's `Arbitrary.schema` draws a model, the checker's own error fixes connect its
  references (up to 100 rounds), and `Arbitrary.filterMap` keeps the models that check.
- The laws sample 50 models (seed 1, size 8) and run one at a time; `roundTrip` in `laws` runs on
  `Schema.fromJsonString(diagram)` until the type's text codecs land (step 6).
- `drawTotal` calls the type's `drawing` with a provisional context until `Diagram.draw` lands (step 5): look
  `{ name: "standard" }`, settings `{}`, the type's engines, no previous scene, at no width, 390 and 1440, and
  salvaged broken inputs and prefixes at 390. A run past `maxUnits` counts as handled: its door reports `too-large`.
- test/laws/mutants.test.ts plants one mutation per law (a drawing that reads an optional label, a label trimmed
  on decode, a writer that drops the last edge); each fails its law, and `bun run laws` prints the counterexample
  (`globalConsoleInEffect` off on that line: it.effect silences Effect's logger).
- The declared Schema classes (`Problem.Invalid`, `Unreadable`, `TooLarge`, `DiagramError`, `Text.FontError`) carry
  `@effect-diagnostics-next-line schemaClassMissingBrand:off`, since the declarations have no brand; the declared
  `any` in `Diagram.Any` and `make`'s overloads carries an oxlint disable comment with the reason.
- Problem.ts keeps `Code` and `CodeSchema` in the declared grouping and the codes table one row per code under
  `// dprint-ignore`.
- Part sits at its byte row (2,800 of 2,800 B gzip by `bun bench/gates/bytes.ts`); the next change to Part or the
  parts of `internal/keys.ts` it loads needs a cut or a FRICTION entry.
- bench/probes/rewrite.ts reports `hot` textWraps unsupported until `Text.measure` exists, as the other rows do.
- PLAN's step-2 target "heap steady ≤ 100 kB per 1000 diagrams" is measured once its workload can run: the probe's
  three heap workloads (diagrams, measures, drags) are built on Board sessions, so step 10's gate measures all three
  against BUDGETS `heap`. No model-only proxy row is added before then (the lead's choice).

## Step 3: Paint

- Fonts: looks name `Geist ED` with no `src`; its data (the Geist subset, weights 400 to 600, the characters the
  library draws) reaches a page only through `effect-diagram/fonts/geist`. `Svg.write` links a font whose `src` is a
  URL and inlines nothing unless given faces; `writeWithFonts` inlines each family once with the weights drawn.
- `--ed-face` is the first text mark's family; text in another family carries an inline `font-family`. The fallback
  stacks are `system-ui, sans-serif`, and `ui-monospace, monospace` for a family named mono, code or courier.
- Svg classes: a token's rule names only its variable (FRICTION, the Svg module doc); a literal colour's class is
  `ed-f`/`ed-s` and a hash of its rule; a value outside `[\w#%(),./ +-]` gets no class and no variable.
- Svg ids: every character outside `[A-Za-z0-9.-]` (classes: `[A-Za-z0-9-]`) becomes `_<hex>_`, so distinct mark
  ids stay distinct; the default `idPrefix` is `ed` and a hash of the written drawing; a given prefix is escaped too.
- Svg text: characters XML 1.0 forbids are dropped and `& < > "` written as numeric references. `stroke-linejoin:
  round` and the halo's `paint-order: stroke` live in the rule every drawing shares, not on each element. A cubic
  whose handles lie on its chord is written as `L`.
- Not drawn by Svg yet: an `Icon` is its `name` as text in `text2` until an icon set lands; `Paint.head` and `tail`
  (the kits draw line ends, step 5); `Look.sketch` strokes (step 5).
- `toCss`'s prefix is the selector the properties go on (default `.ed-root`). `responsive` names each range's class
  by a hash of its container query; the first range is open below (max-width only); a given `idPrefix` becomes
  `<prefix><i>-` per drawing.
- Looks: `print` tells series apart by tone (eight greys) and hatching (`sketch.fill: "hachure"`, roughness 0);
  `mermaid` is light only, with Okabe-Ito categories and diamonds as rhombi; `contrast` has no tints (they are the
  canvas) and lines a step heavier; every look's `readingWidth` is 816. Shapes keep s2's `!` prefix for an outline
  that is stroked and never filled.
- Audit: series closer than 0.05 in OKLab are too close (r11's dark pair is 0.0596 apart); the text floor is an
  absolute 11 px, and a `minText` under it gets a fix to 12; an unknown colour gets a fix to the nearest token by
  name; problems only a type's refinement has are reported, fixes included, under `/types/<type>`.
- `derive`: neutrals at fixed OKLCH lightness steps from the canvas, tinted toward the accent; eight categorical hues
  45° apart at L 0.62 (0.74 on a dark canvas), C 0.14; the dark palette over L 0.18; then each failing pair's
  foreground moves in lightness (lines first, then words) until `audit` passes; `textOnAccent` is the better of
  white and black. `name` defaults to "derived".
- `tint` is cached per look and colour; a colour's own alpha below 1 is its starting strength, else 0.3.
- `Text.measure` reads ASCII advances from an array per weight and the rest from the tables (`hot` textWraps on bun
  3.10 -> 1.99 ms, node 3.34 -> 3.33 ms, by `bun bench/measure.ts --worktree . --probe bench/probes/rewrite.ts --only hot`,
  load 2.4); widths are unchanged over the 4,402 wraps at three weights.
- `Look.schema` takes an explicit `undefined` where the interface allows one (`dark` in print and mermaid);
  override fields inside a part stay optional keys, as `Partial` has them.
- Scene lint: duplicate mark ids are errors; a mark more than 1 px outside the scene is `wrong-value` (warning); a
  node or handle mark with a part under 24 px at `fit.scale` is `small-target` (info); text over a line counts only
  where no filled shape drawn after the line covers the text's centre; contrast is checked in each scheme the palette
  has, against the topmost filled shape under the text's centre, else `canvas`.
- `Scene.empty` sets `smallestText` 0 and engine "none"; `Scene.schema` numbers take non-finite values (lint reports
  them); `fit.given` decodes a missing key as undefined.
- `Scene.hit`: shapes within `slop`, open paths within `slop + 2`, decorations and marks with no part skipped; the
  grid is 64 px cells built once per scene, and a box over 1,024 cells goes in one wide bucket. Rect corners are
  cubics (K 0.5523); flattening follows Wang's bound, at most 256 points a segment; arc length samples 16 points a
  segment.
- testing: `drawTotal`'s look is now `Look.standard` (was `{ name: "standard" }`); `contrast(look)` tints the 148
  CSS colour names; `laws` runs it on `options.look`, else standard.
- New page row "scene page, draw only" at 5,700 B (measured 5,112 + 10%; not a raise): bench/fixtures/scene-page.ts.
- Bun keeps a module-level object spread and a member read of a call's result, marked or not; the PURE gate passed
  both until step 1's follow-up of 2026-12-02 made them findings. The lead's figures (bun 1.4.2,
  `bun build e.ts --minify`, the entry importing only `One` from the module): `/*#__PURE__*/ Schema.Struct({ b:
  Schema.String }).fields` keeps 72,989 B with Effect bundled, and `e.Struct({b:e.String}).fields` with Effect
  external; `{ ...base.fields }` keeps 73,000 B bundled, and stays with Effect external. A plain `.annotate()` chain
  after a marked call is not kept (corrected 2026-12-02): `/*#__PURE__*/ Schema.Struct({...}).annotate({...})`
  leaves 24 B bundled and only the bare import with Effect external, and so does a double-marked chain. The derived
  looks, `Look.Style`, `Look.Rule` and the look codecs are built in marked functions for it. `Part.Select` and
  `Problem.Span`/`Problem.Problem` are plain chains, so a page that does not use them drops them.

## Step 4: Layout

- The built-in engines are flat: `src/engines/` (layered, grid, manual, rail) each place one level, plain code over
  typed arrays, and `internal/compose.ts` wraps each one (`withGroups`) into `Layout.layered`, `grid`, `manual` and
  `rail`. Groups are laid out on their own, deepest first, each in its `Group` rule's direction and engine (else its
  parent's), then placed in its parent as one sized part; lines between groups are routed to the parts inside, with
  a bracket round other parts when the direct curve would cross one.
- `Layout.engine` wraps a custom engine: an `Engine` through `withGroups` (its groups get the same treatment, and
  the lines it leaves unrouted get curves between facing sides or their ports); an `EffectEngine`'s effect is mapped
  through `settle` (lines routed, the rules it says it honours checked into `unmet`, groups boxed round members).
- A `Group` rule may name a built-in engine or the engine itself, unless `compose`'s `available` (the kit's
  `Diagram.Options.engines`, step 5) offers others. An unknown name falls back to the parent's engine, reported as
  `unknown-engine` with a replace fix to the nearest name.
- Who reports what: `pick` reports the settings (an unknown engine at `/layout/engine`, an unknown group engine at
  `/layout/rules/<i>/engine`, `unhonored` at `/layout/rules/<i>` for each rule the engine does not honour, never
  Size or Nudge); `compose` reports per level (`unhonored` for a group's own engine, `unknown-engine`, `omitted` for
  a line from a part to its own group). The kit (step 7) dedupes them by code and `at`.
- Size is applied before layout by every engine. Nudge is applied after layout by the kit (step 7), so the composer
  passes it over and never reports it; Track applies Nudge itself. Near is `unhonored` by every engine, no fix.
- layered: Rank `same` and Align along the flow share a rank; Rank `first` and `last` go to the ends and are unmet
  for a node with predecessors (first) or successors (last); Align across the flow re-places each layer with the
  targets' start, centre or end pinned; Order across sets the members' slots after every sweep; Order along adds
  precedence. Edge `minlen` multiplies the rank span; a label rides the middle dummy and halves the rank unit (s0).
- Pins along the flow are exact in TB and LR; in BT and RL they follow s0 (internal v = -y). A pin the layer
  before does not allow (against the flow) is unmet rather than breaking the ranks.
- The composed placement is shifted to non-negative coordinates, its extent taking in labels. `withRoutes` routes
  with the nodes' own sizes (no Size rules), as s0.
- grid checks Align into `unmet` without enforcing it, and sizes each column by its widest part and each row by its
  tallest, so a nested group widens its own column only (uniform cells grew the nested stress graph 12 groups deep
  to 5e7 px). manual and rail do not report Align.
- `quality` counts a crossing at a sample point once (a half-open test); s0's open interval missed a symmetric X.
- Allocation: per-run engine and composer code uses index loops, no tuple destructuring and no closures per element.
  Node's heap reading (`bun bench/measure.ts`, below) showed V8 allocating for destructuring and for-of in that code;
  removing them took Layout.layered from 1.175 / 2.370 / 8.420 to 0.278 / 1.354 / 3.371 MB per layout at 20 / 50 /
  200 nodes, with identical placements.
- The obstacle grid (128 px cells) keeps a box over more than 64 cells aside, scanned by every query, so a huge
  drawing cannot fill it.
- `tree`, `radial` and `stress` are declared but not exported until steps 8d, 8e and 8f (FRICTION).
- `Diagram.Options.engines` stays `ReadonlyArray<Layout.Engine>`; API.md declares `Engine | EffectEngine`, which
  step 5 takes with `Diagram.draw`.
- Track: `names` defaults to the ids as given (a selector's `ids`); Order without `by` reorders lines on both axes
  and is unmet when it reorders none; Gap reads `from` and `to` through `names`; Nudge moves a line with the items
  on it, and an item that is no line by itself; each rule keeps its index in `rules`. Track sits at 1,488 of 1,500 B.
- Scale: at most ten automatic ticks (d3's count); a narrower room takes a coarser step first (the count times 0.7,
  up to 8 tries), then every kth. Calendar steps come from plain day arithmetic (`internal/time.ts`, Hinnant's
  civil-from-days, checked against Date over 200,000 random times): no Date in the package.
- bench: the layout measure reads node MB per layout (BUDGETS `time.allocMB`) in one node process on full runs,
  r5's window reading as the hot draw row has it; node runs there as the measured consumer runtime allocMB names.
- The probe's layout measure sizes labels with `Testing.fixedMeasure` until step 3's `Text.measure` lands, so this
  step's layout times and MB are measured that way; they are re-measured once `Text.measure` exists.

## Step 5: Fit

- The ladder's rungs per form: plain, then tight (spacing node 16, rank 24, a step under the engines' 24 and 48)
  unless `tight: false` or the author set spacing; scaling is tried on a form's last rung only, never past the scale
  that puts its smallest text on `minText`. A drawing with no text scales freely.
- Form order: the author's `forms` names first, in their order, then the type's; a name the type lacks is passed over
  without a problem. A form's `settings` get width 0 when no width is given.
- An authored direction is held through every form; if none fits, each form whose direction differs runs again with
  it turned (`replace` in `fit.changes`, a `form-changed` saying "turned"). If those fail too, the last form with the
  direction held (the rail) is drawn with its smallest text on the floor.
- `form-changed` (info, `expected` the form's name) when the form drawn is not the first or was turned. A form's
  restatement is reported at each op's path: `omitted` (info) for a removal, `form-changed` for any other op.
  Restatement tokens name array elements by `id`, else by index; a token naming no element skips its op.
- Scrolling reports `scrolls` (warning, at ""), `text-floor` (info), and `too-narrow` (warning, a remove fix) for each
  authored key a form wanted changed, direction aside (it turns). Under `forms: ["as-written"]` the key is `forms`:
  removing the direction alone would leave the ladder off.
- The room is `width ?? look.metrics.readingWidth` (816), capped by the type's `maxWidth`.
- `draw` offers the type's engines, then `Layout.Engines`' (a name the type uses is its own). It runs an
  `EffectEngine` by drawing in rounds: a pass records each graph it is asked to place (placed blank), the engine's
  effect places it, and the drawing runs again, at most 32 rounds.
- Spans: `effect-diagram/draw` (attribute `type`), `/measure`, `/layout` (Kernel.run, sliced), `/engine`, `/paint`,
  and `/check` in `drawUnknown`. `draw` measures with `TextMetrics.prepare` on the look's font, falling back to the
  bundled tables if that fails. `responsive` bisects at 8 px and draws each range at its `from` width, one at a time.
- No door throws: a drawing that throws gives an empty scene and an `omitted` error, one past its units `too-large`;
  `drawTotal` and `corpus` read those. Every `overlap` Scene.lint finds in the painted scene is in `problems`.
- `fitSound` draws at 390, 768 and 320 to 1440 every 80 px with a floor of max(11, the look's minText); a part is
  drawn when a mark's `part` or `parts` names its key, and omitted when an `omitted` problem is at `/collection/id`.
- The toy's drawing moved to test/toy-draw.ts, with no Schema, so the draw-only page loads none. Labels wrap to
  max(96, width / 4), and a group caption moves to its frame's end when a line crosses its start (s0-16).
- r11's overlap rule finds 382 label pairs on 780 fitted toy scenes, all reported: mostly labels of parallel edges
  and self-loops, which layered gives one label place, and nested group captions.

U-effect-only (lane/5-effect-only; the API change and the effectBundled raise are in FRICTION.md):

- `draw`'s slices run in `internal/sliced.ts`, which fails with plain numbers past `maxUnits`; `draw` turns them into
  `too-large` ("ran past its units of work: <the cap>", as the plain door said), and `Kernel.run` alone makes
  `Problem.DiagramError`, so the draw path holds no Schema.
- `responsive` bisects with `Layout.Engines`' plain engines. An `EffectEngine` its settings name is left out of the
  bisection (the type's default places), while each range's drawing goes through `draw`, which awaits it.
- `corpus` draws with `fixedText`'s service, provided inside, since its declared type requires nothing; the other laws
  draw through `draw` with the `TextMetrics` they are given.
- The bench measures what an Effect program pays: `Text.layerBuiltin` built once with `Layer.build` and provided
  with `Effect.provideContext` to each `Effect.runSync(Diagram.draw(...))` (typeDraw, hot draw, drawAt, drag); the
  layout row times `Effect.runSync(Kernel.run(Layout.layered.run(...)))` with labels sized by the Measure
  `layerBuiltin` prepares, prepared once outside the timed call, as textWraps uses it. firstDraw's fresh process
  builds the layer.

## Step 6: Read

- Effect 4.2.0: `effect/encoding/Yaml` exports `parse`, `parseAll`, `stringify` and `stringifyAll`; `parse` returns
  `Result<unknown, EncodingError>` (`{ module, kind: "Decode", input, message }`), `stringify` a `Result` whose text
  ends in a newline, quotes `n` and `yes` and writes multi-line strings as `|-`. `Json5`, `Jsonc` and `Toml` export
  only `parse`, each a `Result`: there is no TOML, JSON5 or JSONC writer, so Data writes JSON5 and JSONC as JSON and
  TOML with its own writer.
- Effect 4.2.0's `Toml.parse` refuses integers past 2^53 ("Integer out of range") and reads `inf`, `nan` and `-inf`;
  Data's TOML writer writes such an integer in exponent form (it reads back as the same number), Infinity and NaN as
  `inf` and `nan`, and refuses a null ("TOML has no null (at <pointer>)"). `Jsonc.parse` refuses trailing commas
  (`detect` calls such text JSON5). An empty YAML document reads as null.
- Every Data format codes the model's encoded side (`Schema.decodeTo(diagram)` from String), so the Schema checks
  what was read; a parse failure is an `InvalidValue` issue with `"diagram/code": "syntax"`.
- `detect`: the file extension first (`yml` is YAML); else `{` with a JSON5 feature (a single quote, a bare key, a
  trailing comma) is JSON5, `{` with a comment line JSONC, `{` otherwise JSON; `---` or `key:` YAML; `[table]` or
  `key =` TOML; anything else the line form.
- `csv`: the type's `table` when it has one; else the first collection, by header or `columns`, with numbers in every
  column but the collection's id and label (thousands commas dropped). A quote never closed is `Unreadable` syntax
  at its line; the rows end in `Check.check`.
- The line form: a header line (the type's name, a quoted title, other top-level fields as `key=value`, `key=[]` for
  an empty collection), then one line per part in catalog order: the first collection without ends by its bare id,
  the first with ends as `from -> to`, any other collection by its key first; a quoted label, then `key=value`
  fields, a value bare when it reads back as the same string, else JSON. No indentation containment: a group is a
  field. It reads back exactly on the encoded side (200 arbitrary models), and `laws` round-trips it instead of JSON.
- A grammar builds the model as its Schema encodes it (for every built-in type, the model itself); `Mermaid.read`
  checks it with `Check.inspect` and builds the fixes there, on the reading path, so no draw page loads JsonPatch
  through Mermaid (s4-9d).
- `Mermaid.read` fails `Unreadable` when the text has any error (the grammar's, the front matter's or a directive's),
  with the check's problems after it, else `Invalid` on check errors. A check problem takes the span of the line that
  added its part (`spans` from the plain Grammar read, by collection and index).
- Front matter: the core takes `title` (only when the text has none), `description`, `layout:` and `look:` when the
  type's Schema has that field, else the key is lossy; front `layout:`/`look:` go under the text's own, their `rules`
  joined, the front's first. Every other leaf (an array or an empty record is one) goes to `readFront` by dotted
  path; what no reader takes is lossy, one problem per highest unread branch, at the front matter's span.
- `%%{init}%%`, `%%{initialize}%%` (YAML) and `%%{wrap}%%` merge into `config` leaf by leaf, later over earlier;
  another directive is lossy and one that does not parse is syntax, at its line. The s3-5 retry folds a refused
  front matter's multi-line double-quoted values onto one line and reads it once more.
- `maxSource` fails before anything is parsed (`Mermaid.read`, and the codec's decode at the default budget);
  `maxParts` after the grammar and the front matter, before the check.
- `Mermaid.write` reads its own text back with the grammar: an error is `unsupported` ("Mermaid would not read this
  back: ..."), with the front matter's lines counted so line numbers are the written text's.
- The corpus law reads with `Mermaid.read([codec])`, writes, reads back, compares the encoded models (`Keys.same`)
  and draws with `fixedMeasure` through `Run.toEnd` in drawTotal's provisional context (step 5 replaces it); it
  returns `held` of `total` and the first failure. test/toy-mermaid.ts is its test-only toy grammar (groups as
  nested blocks, statements read from `Rest` slots that throw, a writer reporting lossy and unsupported); its 8
  examples hold.
- BUDGETS `parse` is timed from step 7, when a type reads Mermaid: bench/probes/rewrite.ts's `parse` now needs only
  ./Mermaid and the types' readers. Early figure, bench/probes/toy-read.ts (the toy grammar over 522 toy texts with
  the corpus's 5,109 lines): 7.06 ms on bun, 7.00 on node, 1.38 us a line (load 2.03), against `corpusMs` 20.
- `effectBundledFromMermaid` stays pending until a "from Mermaid" page fixture exists (step 7's types).
- Grammar is at 2,291 of its 2,300 B row; the next change to internal/grammar.ts needs a cut or a FRICTION entry.
  `./Mermaid` and `./Data` rose through FRICTION.md (9,359 and 8,035 B).
