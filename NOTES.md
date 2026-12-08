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
  c6a5989c removed that package. Step 16 splits the command out, at the user's word (2026-12-06): the bin is
  `effect-diagram-cli`, the one package with a platform dependency ("Step 16", below).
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
- `Diagram.draw`'s spans (the draw, measure, layout, paint and engine spans) capture no stack
  (`captureStackTrace: false`): each span cost an `Error` a draw and pointed only into this library. The core speed
  lane's scratch loop over the 18 built types' typeDraw: Errors 0.85% -> 0.18% of the path's samples.
- The laws sample models with a `look` of their own (lane follow-ups; until then they dropped it, as an arbitrary
  `Look.Override` drew an 0.2 px floor and 5e-324 px type). `Look.override`'s numbers keep the ranges a real look
  keeps, and the overrides `Testing.arbitrary` draws keep their floor at or under 12 px and their steps and fonts from
  12, so the look they make with a built-in one keeps its text over its floor (FRICTION.md, 2026-12-03, Look's
  ranges). fitSound's floor reads the look merged with the model's own, at least 11 px; a part that look hides (a rule
  on the whole part, in no state) needs no mark, as a hidden series or slice is a choice, not a loss.
- A look whose floor is above its own steps draws text under its floor: the pipeline draws a look's steps as they are,
  and only `Look.audit` says so (`small-text`). With floors drawn up to 32 px, 14 types failed fitSound that way, each
  for the look and none for itself; the arbitrary's bounds keep it out of the laws, and whether the pipeline should
  raise the steps to the floor is the lead's call. A rule's `Style` keeps any finite number, as Mermaid's CSS reaches
  it through three Schema-free readers that keep `stroke-width:200px`; the styles the arbitrary draws keep strokes to
  8 px, dashes to 16 and opacity 0 to 1. A stroke of any finite width draws or is said: a mark it puts past SVG's range
  (±3.4028235e38) is left out and said `omitted`, and under a 1.6e227 px stroke the graph types' layouts lie past
  it, their scenes empty with every part said (Step 5). The architecture service once put on a 1.6e227 px stroke was
  lost to a look's shape that draws nothing, drawn as a box now (Step 7).
- An override's fields are `optionalKey` (FRICTION.md, 2026-12-03, Look.Override): a model's look holds no
  undefined value, so Patch writes op values by `Keys.toJson` again, and `combine` builds no undefined keys. A look's
  markers and shapes are looked up as its own entries (the graph kit), so a line end named `toString` is unknown.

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
  (the kits draw line ends, step 5). `Look.sketch`, which nothing drew, is gone (step 16).
- `toCss`'s prefix is the selector the properties go on (default `.ed-root`). `responsive` names each range's class
  by a hash of its container query; the first range is open below (max-width only); a given `idPrefix` becomes
  `<prefix><i>-` per drawing.
- Looks: `print` tells series apart by tone (eight greys);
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
- Scene.lint's contrast weighs opacity: what a label sits on is each filled shape under its centre, behind it in
  paint order, laid over the last by its paint's opacity (and its colour's own alpha) from the canvas up, and the
  label's own fill over that by its opacity, all in sRGB (`Color.over`); then the ratio. A band at 0.2 over the
  canvas passes, a navy cover over that band fails, text at 0.3 fails.
- The builtin text's break-after rule breaks a word after `-`, `/`, `–`, `—`, `_`, `:`, `,`, `;` and `|`, never at a
  full stop: `Britain.Some` and `Format.read` stay whole (timeline-docs #3 at 390 audits clean).
- Svg.write's cost: about a quarter of it was the FNV-1a hash of the whole text for the default id prefix, which is
  latency-bound (one multiply a character, 1.25 ns); the rest is per mark. Each colour's class is found once a drawing,
  attributes are written one by one (no object), markup is escaped only in a string that has some, and ids are escaped
  by one loop with a table. The output is byte for byte what it was (the lane's scratch `wbench.ts` and `svgdump.ts`).
  Lane speed-2 then hashed the prefix by `digest` (internal/hash.ts): four FNV-1a lanes of two units each, whose
  multiplies overlap, the last few units by FNV-1a from the lanes mixed; 265 against 48 us over the 30 built types'
  fixtures. Every default id changed with it and nothing else in a drawing did; class names keep `hash`.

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
- Every number in a drawn scene is one SVG draws (`Diagram.Drawn`): SVG promises single precision only, so
  `finish` checks each mark's numbers by field against ±3.4028235e38 (NaN and the infinities fail): its paint's
  stroke width, opacity and dash, its transform and row, then its kind's own, by a switch over `_tag` that a new
  kind fails to compile without. A mark with one past the range is left out before painting and said `omitted`
  (warning) at each part it draws or shows, naming the mark and the field, paint first ("nodes/a is not drawn: its
  stroke width is out of SVG's range"); a named point past it is dropped, and a width or height past it is the kept
  marks' extent (0 with none). A look's style keeps any finite number: a stroke, dash or opacity of
  Number.MAX_VALUE leaves out each mark carrying it, and under a 1.6e227 px stroke the graph types' layouts grow past
  the range, their scenes empty with every part said; the fit's numbers still tell what the drawing needed.
  test/Extremes.test.ts draws the 33 types in ten extreme looks that decode and puts each number of each mark kind
  past the range in turn; the check costs under 1 µs a draw on the graph fixtures (FRICTION.md, 2026-12-03,
  Diagram.Drawn).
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

- After U-effect-only, a page that only draws provides the text service as a value,
  `Effect.provideService(Text.TextMetrics, Text.metricsBuiltin)`, rather than `Effect.provide(Text.layerBuiltin)`:
  the same tables without Layer's machinery, 3.2 KB less Effect on each such page (FRICTION.md). The page fixtures
  and the examples do so; new types' draw-only pages should too (the lead's choice).
- `Pipeline.prepare` merges a model's own `look` (`Looks.merge(options.look ?? Look.standard, model.look)`), as
  `Diagram.Context` says: flowchart's `classDef`, `class` and `style` lines draw (test/Flowchart.test.ts), and
  treemap's own merge went.
- `Fit.Form.needs`: a form may say before layout what it needs, a lower bound on its width and an upper bound on its
  smallest text, measured through the attempt's own context (`Fit.Options.context`, which the pipeline gives). The
  ladder passes an attempt by unlaid only when it could not be accepted: its width is known, neither it nor the next
  attempt is turned, the need's width is over the room (by more than 0.5 px), and it is not the last rung of its
  form, or it is but `room / need.width < minText / need.smallestText` (it could not scale within the floor). The
  estimate goes in `fit.tried`. So a drawing is the same with the hook as without; mindmap's two-sided form uses it
  (1,703 corpus drawings the same, 83 attempts passed by; test/Mindmap.test.ts).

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
- Grammar: a pattern's leading ASCII word (before any slot or space) rules a line out before its expression runs,
  case folded when the grammar ignores case (a head past ASCII is left to the expression). The compiled patterns are
  kept per pattern and per (ignoreCase, semi). A line that opens no quote or brace skips the open count. Every
  corpus text reads the same (299 reads, the lane's scratch `readdump.ts`).
- Grammar is at 2,417 of its 2,500 B row and ./Mermaid at 9,511 of 9,600, raised through FRICTION.md for the
  leading-word check (the core speed lane).

## Step 7: Flowchart

- types/flowchart is four modules: model.ts (47 code lines), draw.ts (99), index.ts (22) and mermaid.ts (664, the
  reader and writer), on the graph kit internal/graph.ts (656), which the graph family shares. The step's lines are
  +1,517 of 1,540 (`bun bench/gates/lines.ts`). The type and reader, complete, are 832 against PLAN's 1,394-line
  point (s0's 170 and 752 scaled by its coverage, 0.5625 and 0.6889); the kit is 656 against s0's graph.ts at 704.
- The scripts and outputs below are in the lane's scratch folder, `$S`:
  /private/tmp/claude-501/-Users-cjpher-Documents-effect-diagram/3ac98837-bea6-4086-bc6f-dac56a85d932/scratchpad/lane7.
- extrapolate.py, read-only, with research/work/extrapolation/measured.json copied and flowchart set to 168 and 664
  with no coverage scaling and the graph kit's graph.ts to 656 (`$S/extrap`):
  the plan's own input reproduces final.json exactly; step 7's moves graphs' pooled ratios from 0.30 to 0.17 (type)
  and 0.80 to 0.49 (reader), types and readers from 22,522 to 19,672 lines (band 10,825-33,878), and the package
  point from 36,311 to 33,413 (band 22,664-50,799; simulated p50 35,874 and 37,365). Graphs' ratio still rests on
  flowchart alone, whose type is thin because its drawing is the kit and its reader leans on step 6's Grammar;
  step 8a re-runs it with usecase or class.
- Reader: every bracket shape, `@{ shape, label }`, Mermaid's aliases and the seven shapes Mermaid draws beyond its
  documented table (folder, bucket, console, browser, person, bang, cloud; FRICTION, `Flowchart.Shape`); `a & b`
  chains; edge ids (`e1@-->`); labels in pipes or inline; heads, tails and `~~~`; extra dashes as `length`; lines
  that end at a group; `classDef`, `class`, `style` and `linkStyle` as look rules; a subgraph's `direction` as a
  `Group` rule; `click ... href` as a link; `accTitle` and `accDescr` as title and description. Lossy: icons and
  images, callbacks, tooltips and targets, animation, one line's own curve, a collapsed group, and `flowchart-elk`
  (drawn with layered).
- Mermaid's rules kept: a node belongs to the first subgraph, in closing order, whose body names it; a node whose
  id names a subgraph is that subgraph; labels keep their markdown and the drawing shows the words (`**`, `*` and
  `_` dropped). Two differences from today's reader, on purpose: a group's id drops a markdown title's markers
  (`subgraph **Two**` is id `Two`, label `**Two**`; #102, the one reader difference in s0 RESULTS 6.1), and a link
  stays as written (today's adds a `/`: #103, #104). By `bun $S/parity.ts $S` from packages/effect-diagram: read 116
  of 116, read back equal 116, parts equal to today's 113, the three above (the same after the merge).
- Curves: front matter `config.flowchart.curve` and `linkStyle default interpolate` set `layout.routes`. No engine
  reads `routes`; the kit restyles each route (straight segments between its joints, or right angles).
- The writer puts in the text what Mermaid reads (direction, subgraph directions, classes, styles, links) and in
  front matter only the rest of `layout:` and `look:`; `Mermaid.write` now keeps what `writeFront` returns
  (FRICTION, `Grammar.writeFront`).
- Engines: layered (the default), grid, manual and rail. `stress` and `tree` arrive with steps 8f and 8d; a model
  naming one is drawn with layered and reported `unknown-engine`. Forms, for every model: wide (LR), tall (TB,
  wrap narrower), narrow (TB, edge labels as numbered notes, `moved-label`) and rail (`form-changed`).
- `Nudge` is the drawing's to apply: no engine moves a part after placement (compose's `ALWAYS` only keeps it from
  being reported `unhonored`). The kit moves a node with its lines' ends and a line's label alone; the forms test
  checks a 1 em nudge.
- Shapes: the look's outline in a unit box. The label box is the largest by area that the outline holds at 7
  sampled rows over 24 heights, kept off the stroked details; an outline that narrows to a point puts the text at
  its centroid's height. Outlines are parsed, flattened and fitted once per path and cached. sm-circ, f-circ,
  fr-circ, cross-circ, hourglass and bolt are small marks with the label underneath. Lines end on non-rectangular
  outlines. The standard look draws `diamond` with hexagon's outline (look.ts, from step 3); the mermaid look draws
  a rhombus.
- A look's shape whose path has no subpath (`9`, an empty path, a lone `M0 0`) draws nothing: the node is drawn as a
  box and said `unknown-shape` ("the shape x draws nothing"), as for a shape the look lacks. A part with no words
  drawn by such a shape alone (an unlabelled architecture service, a junction, a state's fork) had no mark at all.
- Repeated pairs: only a line the engine laid over an earlier one of its pair (midpoints within 6 px, as the
  straight-line engines do) bows aside, 14 px a step, and gets its own label place. A label tries the engine's
  place, then t = 0.5, 0.35, 0.65, 0.2 and 0.8 along the line and beside it, then up to 8 steps across and below
  the first place, clear of nodes and other labels; the rail's crowded segments take the same ladder. A test holds
  parallel lines and self loops at 0 `overlap` with layered, grid, the rail form and the tall form, at 390 and 1440.
- Invisible lines draw nothing; `fitSound` takes a `drawn` option so the law expects no marks for them. An empty
  group and a line the engine gave no route are reported `omitted`; a `length` outside 1-16 ranks is drawn at the
  nearest and reported `unhonored`.
- Found by the laws, outside the type: the scene's lint grid looped on a box more than 2^20 cells from the origin
  (huge spacing; "Invalid array length"), and now counts it as wide; Patch drops an object's undefined values
  (`Look.override`'s optional fields; FRICTION, `./Patch`).
- Width, by `bun $S/draw-all.ts <out> 390,768,1440` through `Diagram.draw` under `Text.layerBuiltin`: 348
  drawings, none wider than its room; problems besides `lossy` and `wrapped`: `form-changed` 6 and `unhonored` 1
  (#114 at 390: the rail engine does not honour a `Group` rule). After merging rewrite at 30c7c013 the 348 SVGs are
  byte for byte the ones before, with the same problems.
- r11's render audit (`bun bench/audit/audit.ts --out <dir> --corpus flowchart`, and `--inputs` with the two real
  texts; at d83ad0c7): clean at 390 for 115 of 116, 116 at 768 and 1440. The miss, #111, loses no word: the default
  drawing breaks "A fa:fa-camera-retro perhaps?" at the hyphen and the 390 drawing keeps it on one line, so the
  audit's count against the default finds "fa:fa-camera-" and "retro" missing. 0 text under 4.5:1 and 0 lines under
  3:1 in light, dark, a light page on a dark OS and the auto schemes; Verdana, Arial, system-ui and Times: 0
  overflowing labels, 0 overlapping pairs; Geist: 0 overflow, overlap or clipping. Run again after the merge (load
  2.25-4.45): the same results for both runs, apart from load and duration.
- Speed: early calls were mostly flattening every mark for bounds and lint. A box-shaped mark now gives its bounds
  without flattening, flatten and boxOf allocate nothing per point, the drawing paints from the margin (the frame
  shifts marks only when one lies past it), markers parse once per path, and the lint asks a rectangle whether it
  covers a point by its box. Same SVG for all 348 drawings at each step.
- Timing after the merge, through the probe on `Diagram.draw` (services built once outside the timing; firstDraw's
  fresh process builds the layer), at 06adaf41: `bun bench/measure.ts --worktree . --probe bench/probes/rewrite.ts
  --out <file> --only typeDraw,firstDraw,hot --types flowchart` (load 1.79-1.82): typeDraw 0.586 ms (gate 0.66),
  warm 0.234; firstDraw 57.4 ms on bun (gate 90) and 146.2 on node (gate 250); hot check 0.479 and 0.543, draw 4.668
  and 6.941, paint 1.651 and 2.422, textWraps 1.698 and 3.269, parse 2.591 and 3.445 (bun and node), all under their
  targets. Through drawSync at eed78569 (load 1.68-2.17): typeDraw 0.537, warm 0.223, firstDraw 45.2 and 114.4, hot
  draw 3.822 and 4.992. The hot targets stand: their rule lowers each to its measurement plus 10%, but the probe
  covers flowchart alone, and the later types add to the corpus it draws.
- `ab` against pinned main after the merge (`bun bench/ab.ts --rounds 5 --only typeDraw,firstDraw,layout --types
  flowchart`, load 1.55-2.50): every pair under its limit; typeDraw early 0.891, first call 0.753, warm 0.929 (0.238
  against 0.257 ms); firstDraw 0.655 on bun (59.8 against 91.3 ms) and 0.331 on node; layered layout at 8, 20, 50,
  100 and 200 nodes 0.645, 0.554, 0.375, 0.282 and 0.454. Through drawSync before the merge (load 3.46-3.93):
  typeDraw early 0.806, first call 0.730, warm 0.883; firstDraw 0.511 and 0.258.
- `Diagram.draw` against drawSync before the merge, interleaved, with the text metrics built once outside the timing
  (6 pairs, load 2.34-2.52): early calls +4.3% (0.603 against 0.579 ms), warm +4.7% (0.239 against 0.228).
- Bytes (`bun bench/gates/bytes.ts` after merging rewrite at 30c7c013, load 1.52): ./types/flowchart 33,896 of
  63,200, /draw 29,999 of 50,400, /mermaid 48,059 of 52,700 and /model 3,131 of 18,500 (the last two rows added as
  estimated, from the family rule; research/tools/budgets.py has no rows for a type's /mermaid and /model entries
  and needs them). Pages through `Diagram.draw`: draw only 41,379 of 53,100, Effect inside +17,593 of the shared
  19,500 with 0 Schema modules (+34,091 with 12 before the effect-only lane's fix); from Mermaid 59,405 of 72,000,
  Effect inside +45,814. Risen through FRICTION: ./Patch to 6,900 (6,833), and effectBundledFromMermaid to 45,900,
  of which 39,397 through drawSync before the ruling (step 6's Mermaid core and `Diagram.fields`) and the rest
  `Diagram.draw`'s runtime (U-effect-only). Against rewrite at 30c7c013, step 7 adds 175 B to ./Scene, 45 to
  ./Patch, 8 to ./Mermaid and 622 to the barrel (lines under their FRICTION entries), and 366 to every draw-only
  page: the toy page is 34,484 of 36,800 against 34,118, of which the look's seven new outlines are 287 and
  scene.ts's box path 79 (each put back to rewrite's in a scratch copy, the same command; `Diagram.fields` 0).
- `bun run ready` after the merge, at 06adaf41 (load 1.05-1.42): ok in 16.5 s (types 2.1, lint 0.1, tests 2.5, laws
  1.2, gone 0.3, lines 2.7, bytes 0.1, pure 0.1, api 6.5, packed 1.0). Before it, ready failed on bytes alone and
  `bun bench/plant.ts` ran from a throwaway branch with those rows green (8387a380, deleted, never merged): 17 of 17.
  After it, `bun bench/plant.ts` at dd866a89 (load 2.69-3.45): baseline ready ok in 20.1 s, 17 of 17 plants failed
  their gate, ready ok again in 17.7 s after the reset.

## Step 8d: Trees

- The scripts and outputs below are in the lane's scratch folder, `$S`:
  /private/tmp/claude-501/-Users-cjpher-Documents-effect-diagram/3ac98837-bea6-4086-bc6f-dac56a85d932/scratchpad/lane8d.
- `Layout.tree` (engines/tree.ts, 142 code lines; FRICTION for ./Layout and the barrel): parents from the first line
  into each node that closes no loop, roots in `Order`; LR and RL a tidy tree, each parent centred on its children,
  a `Port` rule's `from` side on a line growing that branch against the flow (a mind map's two sides); TB and BT an
  indented outline in preorder with trunk-and-elbow routes (a tree view's rows). Not in `Compose.builtins` or the
  trusted set, so a graph page that does not ask for it never loads it (flowchart's draw page +1 B).
- extrapolate.py, read-only, on step 7's input (`$S/extrap/measured-step7.json`, reproducing step 7's output) with
  mindmap set to 165 and 160 (complete, no coverage scaling) and the engines estimate's tree measured at 142
  (`$S/extrap/step8d.md`): the trees family's pooled ratios are 0.45 (type) and 1.68 (reader); types and readers
  move from 19,672 to 20,425 lines (band 11,060-44,899) and the package point from 33,413 to 34,158 (band
  22,941-61,712). It estimates treeView at 116 + 504, ishikawa 155 + 254 and treemap 192 + 406, against rows of 370,
  350 and 460. The reader ratio rests on mindmap alone, whose reader today is 95 lines on the shared Outline and
  Tokenizer readers the map counts apart, while the new one holds its writer too; the rows are not raised on it.
  Each type's row is reset by its measurement (the lower of the row and the measurement plus 10%): treeView 370 ->
  300 (267 lines); mindmap 325, ishikawa 349 and treemap 483 keep 340, 350 and 460, the family 1,424 of 1,450.
- Mind map: nodes are a flat collection with `parent` (acyclic), so every idea is a part; shapes are Mermaid's six,
  and no shape draws a branch as a pill and a leaf as its words. Two forms: `two-sided` (LR, each root's branches
  split between its sides by their leaves, the later half on the `before` side by `Port` rules on their lines,
  which an author's own rule on a line overrides; spacing 10 and 28, laid out once) and `down` (TB, an outline). The
  look is neutral: the root in the accent tint at heading size, no categorical branch colours (today's are
  per-branch); a node's `depth` is in the element, so `where: { depth: { is: 1 } }` styles the first branches. An
  icon is kept and written back, not drawn (`omitted`, info). Lines are keyed `lines/<id>` (the child's id) so a
  `Port` or look rule can name one; their marks report as the child node's part.
- Mind map, reading: ids are Mermaid's id or the words made a part id (letters, digits, `_`, `.`, `-`; a repeat
  `_2`), the words kept as the label when they differ, where today keys a node by its place; `#quot;` is read as a
  quote; a markdown string keeps its lines; `config.mindmap.maxNodeWidth` sets where words wrap; a second root is
  refused, as Mermaid refuses it. The corpus 13/13 reads, writes and reads back equal, with parts equal to today's
  (`$S/parity-mindmap.ts`). Widths 390/768/1440 (`$S/draw-all.ts`): 0 wider than room, 0 overlaps; `down` at 390
  and 768 on the docs example (two-sided needs 1,013 px), `two-sided` at 1440. `bun bench/audit/audit.ts --corpus
  mindmap`: clean 13/13 at each width, 0 contrast failures, 0 overflow.
- Tree view: entries are a flat collection with `parent` (acyclic), `kind` (absent, a file), `icon`, `class` and
  `note`. One form, `rows`: the kit on the tree engine's outline (spacing 3 and 20, laid out once), each entry its
  words with no outline, a guide from each directory down to its entries, directories at weight 600 and a
  `highlight` entry in the accent tint by built-in look rules (a pill, where today tints the whole row), notes muted
  in a column after the widest name. Guides are keyed `lines/<id>` and report as the entry they lead to. Icons are
  kept, not drawn (`omitted`, info), where today draws a folder or file glyph or the page's icon.
- Tree view, reading: the indented form and the box-drawing form (`├──`, `└──`, `│`, as Mermaid rewrites it: four
  spaces a level, the level by the first branch's column); a name bare or quoted, a closing slash for a directory,
  `:::class`, `icon(...)` (`icon(none)` is none) and `## note`; `title`, `accTitle:` and `accDescr:` before the first
  entry, which today reads and drops. Ids are the name made a part id, a repeat `_2`, the name kept when it
  differs, where today keys an entry by its path of names. The front matter's icon settings (`showIcons`,
  `defaultIconPack`, `filenameIcons`, `extensionIcons`) are said `lossy`: today works them into each entry's icon,
  which nothing here draws; the corpus's three such inputs (#5, #6, #8) are its only part differences from today's
  (10 of 13 equal, `$S/parity-treeview.ts`). An `icon(...)` is kept as written, where today prefixes a bare name
  with the default pack. The corpus 13/13 reads, writes and reads back equal. Widths (`$S/draw-all.ts`): every input
  in `rows` at 390, 768 and 1440 with no scaling, 0 wider than room, 0 overlaps; the audit clean at each width, 0
  contrast failures.
- Ishikawa: the effect a field, its causes a flat collection with `parent` (acyclic); a cause with no parent is a
  category. Two forms: `fish`, Pele's geometry as today draws it (the spine to the effect's head, the categories on
  bones slanted 1 in 2 in pairs leftward, above and below by turns, a cause a twig off its parent's, the twigs
  turning at each level, causes below the first level muted; categories boxed, the head a pill in the accent tint),
  and `list`, the kit on the tree engine's outline with the effect first and categories bold. A model that names an
  engine (`layout.engine`) is drawn as the list on it. The fish draws its own marks (Rect, Path, Text) and honours no
  layout rule. Today's list form is the same outline.
- Ishikawa, reading: `ishikawa` or `ishikawa-beta` (any case), the effect on the first line, every later line a
  cause nested by its indent from the first cause; ids are the words made a part id, a repeat `_2`, the words kept
  as the label when they differ. The corpus 1/1 reads, writes and reads back equal, parts equal to today's
  (`$S/parity-ishikawa.ts`). Widths: `fish` at 768 and 1440 (724 px), `list` at 390; 0 wider than room, 0 overlaps;
  the audit clean at each width, 0 contrast failures.
- Treemap: nodes a flat collection with `parent` (acyclic) and `value`; a node with nodes in it is a section, as
  large as they are together (its own value unused, and the writer says so `lossy`); `showValues`, `valueFormat`
  (today's subset of d3's specifier) and `width` and `height` (integers, 10 to 4000) beside them. One form,
  `squarified`: the type draws its own marks, no engine and no kit, so its entries weigh a third of the other
  three's (index 10,821 B). Today's squarify and insets (headers 28 and 18 px, gap and inset by crowding), a
  section headed by its name (caption, 600) and value (muted), a leaf's name wrapped in its box at body size, else
  caption size, then cut (`overflow`), its value under it where it fits. Each top-level branch takes a categorical
  colour as `Look.tint`'s wash under a `tint-<hash>` token in the scene's palette, so text and text2 keep 4.5:1 on
  it; sections are subtle or muted by depth with a border. Today fills leaves with the full series colour and
  picks white or dark words on it. A class's own colours are drawn as given, its words in its `color:` or by
  contrast. A node with no area and a name with no room are `omitted` (info).
- Treemap, reading: `treemap-beta` or `treemap`, a node a line in the nearest section above it indented less,
  quoted in `"` or `'`, `: n` or `, n` (commas dropped, as today), `:::class`; `classDef` as a look rule on the
  class (fill, stroke, stroke-width, color, stroke-dasharray, opacity, font-weight; the rest `lossy`, where today
  keeps every declaration and draws `font-size`); `title`, `accTitle:` and `accDescr:` (a line or a block); front
  matter's `config.treemap` `valueFormat`, `showValues`, `nodeWidth` and `nodeHeight` (ten times, as today), the rest
  `lossy` where today drops it unsaid (#4's theme, #5's diagramPadding). Ids are the name made a part id, a repeat
  `_2`, where today keys a node by its place. The writer puts a rule as a `classDef` line when its CSS reads back
  as the same style and every rule after it does too, the rest in front matter's `look:`. The corpus 8/8 reads,
  writes and reads back equal, parts equal to today's 8 of 8 (`$S/parity-treemap.ts`). Widths 390/768/1440: 0
  wider than room, 0 overlaps, no problem; the audit clean 8/8 at each width, 4 texts under 4.5:1, all #2's
  author's own `color:blue` on `fill:red` (2.15:1), which today draws the same.
- Found on the way, not changed (shared; the lead's): `Diagram.Context.look` says the model's `look` is merged, but
  `Pipeline.prepare` passes `options.look` alone, so rules a model carries are not drawn: flowchart's `classDef`
  and `style` read into the model draw nothing (`classDef hot fill:#f96` with `class a hot` draws `nodes/a` in
  surface). Treemap merges `model.look` itself in one line, to draw its classes as today does; the line goes when
  the pipeline merges. And `Mermaid.write` writes an empty front matter (`---`, `{}`, `---`) when a grammar's
  `writeFront` returns only undefined values, as flowchart's and treemap's do for a look all in `classDef` lines.
- Writers of the tree view and Ishikawa say `lossy` for each id the text cannot carry (Mermaid's syntax for them has
  no ids, and the reader makes ids from words): `Mermaid.write`'s check re-reads for errors, not for the model.

## Step 8e: Charts

- The chart kit: internal/chart.ts (347 code lines: fonts and room, numbers, colours by contrast job, the rules a
  chart honours, marks, legends, the scene record), internal/chartText.ts (43: title, accTitle, accDescr, quoting,
  front matter) and internal/chartModel.ts (8: `range`, the models' number check; FRICTION.md). Lines by
  `bun bench/gates/lines.ts`: pie 454 of 550 (model 30, draw 342, index 18, mermaid 64; its `arc` moved to the kit
  for venn), xychart 1,085 of 1,020
  (+25%: 1,275; model 65, layout 512, draw 262, index 39, mermaid 207; its `warn` and `fitted` moved to the kit with
  radar), radar 472 of 780 (model 46, draw 230, index 41, mermaid 155), quadrantChart 424 of 750 (model 59, draw 214,
  index 21, mermaid 130), sankey 642 of 1,390 (model 44, layout 179, draw 255, index 39, mermaid 125), venn 841 of
  1,500 (model 51, layout 246, draw 320, index 19, mermaid 205); the charts family 3,918 of the present rows' 5,990.
- The scripts and outputs below are in the lane's scratch folder, `$S`:
  /private/tmp/claude-501/-Users-cjpher-Documents-effect-diagram/3ac98837-bea6-4086-bc6f-dac56a85d932/scratchpad/lane8e.
- Pie: two forms, beside and below (`tight: false`); past eight slices the shares sit outside with leaders; Order,
  Size, Nudge and Gap rules; `ring` and `labelAt` as shares of the radius; `showData`; the legend's side. The corpus
  law holds on Mermaid's two examples and the two real pies (4 of 4); `$S/parity.ts` finds the docs' parts equal to
  today's. lines.ts writes a part labelled by its id once, as its id (95f7bd2f), so a slice reads back equal.
- XY chart, model: rows-major. A row per category holds one value per series (null for a gap) and a series holds
  its kind and title, so a bar and a pie slice of one row share the key `rows/<label>` and the morph pairs them.
  Today's model is series-major; `$S/parity.ts` compares through `$S/norm-xychart.ts`: 8 of 8 read, read back equal,
  and parts equal to today's.
- XY chart, forms: columns (categories across; horizontal puts them down beside a label column of at most a third of
  the width, on two lines), then compact (bars across, each label on one line beside a plot of at least 30 grid
  units), then rows (each bar under its label, labels and values on halos): the compact rows form before the full
  one (L-tall-rails). No category label is dropped at any width: a label wraps to its band on at most two lines, and
  a word wider than that widens the band or moves the chart to compact or rows. Heights at 390 (the width gate, the
  corpus): #0 compact 468, #1 columns 472, #2 columns 472, #3 compact 328, #4 compact 328, #5 columns 548, #6 columns
  448, #7 compact 468. Every input is drawn in columns at 768 and 1440.
- XY chart, reading: `xychart` and `xychart-beta` with an orientation; `title`, `x-axis` (categories, or
  `min --> max`), `y-axis`, `bar` and `line` with titles and point labels, `accTitle` and `accDescr`; front matter
  `config.xyChart` width, height, showDataLabel, showLegend and chartOrientation (showDataLabelOutsideBar: true is
  accepted). Said `lossy` where today drops them silently: values past the categories, point labels on bars, and
  theme palettes (looks set colours). Writing: Mermaid has no gap, so a gap before a value is written 0 and said
  `lossy`, and trailing gaps are left off.
- XY chart, drawing: point labels that would collide move under the chart as footnotes (`moved-label`); fewer ticks
  at a narrow width are said (`thinned-ticks`); a line under 3:1 on the canvas is `low-contrast`; a series or row
  with nothing to draw is `omitted`. Numbers past 1e300 either way are held there and said (`xychart/range`):
  `Scale.values` loops forever when a step underflows its numbers' precision, which is shared core, for the lead.
- Audit (`bun bench/audit/audit.ts --corpus <type> --out $S/audit-<type>`): pie, 2 diagrams clean at 390, 768 and
  1440 (load 4.05); xychart, 8 diagrams with 0 overflow, 0 text under 11 px and 0 Geist overflow, overlap or clip,
  clean at 768 and 1440 and 5 of 8 at 390 (load 1.5-2.6). The three lose no label: in two the value axis steps by
  2,000 at 390 where it steps by 1,000 at full width, and in one a point label moved to a footnote, where the audit's
  word split keeps a colon ("7B:"). The lines under 3:1 are the grid's (65 of 85 on xychart, 2 of 2 on pie).
- typeDraw (`bun bench/measure.ts --worktree . --probe bench/probes/rewrite.ts --out <file> --only typeDraw --types
  pie,xychart`, load 2.19): pie 0.244 ms (gate 0.26), warm 0.0801; xychart 0.165 (gate 0.30), warm 0.105; xychart
  alone in its process 0.292 (load 2.5).
- ab (`bun bench/ab.ts --rounds 5 --only typeDraw,firstDraw --types pie,xychart`, load 2.03-2.29): pie early calls
  0.939, first call 1.187 (accepted 1.25), warm 1.118; xychart 0.853, 1.011 and 0.952. With `--types xychart` its
  first call is 1.197, mostly the core's first run. Both are accepted through FRICTION.md (xychart's first call 1.25,
  pie's warm 1.15, which ranged 0.985-1.128 over six runs).
- The bars-to-pie morph page (bench/fixtures/morph.ts; step 9 left it to the second of 9 and 8e to land): both charts
  through `Diagram.draw`, then `Motion.timeline` with a transition and `Svg.write` per frame. 37,417 B of 42,500
  (s4: 38,613); Effect inside +14,449 of 16,000, 0 Schema modules. A bar pairs with its slice by the row's key, and
  the category label with the slice's name; a line's dots fade out. Frame costs: the motion measure gains the case
  (bench/lib/runner.ts; the probe reads pie and xychart when they are exported): xychart-docs #0's bars to a pie of
  the same rows at 768 px, 57 -> 53 marks (109 mid-way). By `bun bench/measure.ts --worktree . --probe
  bench/probes/rewrite.ts --out <file> --only motion`, three runs (load 1.74-1.76): setup 0.397-0.412 ms, at(t)
  7.9-8.5 us, with Svg.write 234-256 us. All inside BUDGETS `motion` (1.5 ms, 0.05 and 0.5); s4 measured
  0.446-0.625 ms, 12.5-16.2 us and 158-249 us.
- extrapolate.py, read-only, on step 7's input (`$S/extrap/measured-step7.json`, which reproduces step 7's output)
  with pie set to 400 and 64, xychart to 895 and 207 (complete, so no coverage scaling; today's kit shares kept) and
  the chart kit to 655 (internal/chart 325, chartText 43, chartModel 8, Scale 159, Data 120; s4's 551), in
  `$S/extrap`: the charts' pooled ratios move from 1.58 to 1.89 (type) and 0.69 to 0.56 (reader); types and readers
  from 19,672 to 20,463 lines (band 10,977-36,675); the package point from 33,413 to 34,308 (band 22,920-53,700;
  simulated P50 36,843 and 38,152, P90 40,410 and 43,621) against the 39,880 budget. The rest of the family is
  estimated at radar 538 + 211, quadrantChart 559 + 168, sankey 1,329 + 123 and venn 1,320 + 210 against rows of
  780, 750, 1,390 and 1,500: the ratio rests on xychart's three forms and pie's leaders, which the four may not need.
- Speed kept: Scene's overlap check run alone (8 against 17 us on a pie), Svg's attributes by a loop (31 against 41
  us), pie's drawing 14.9 -> 10.4 us, xychart's 22-26 -> 16.3 us (`$S/drawonly.ts`). Left for later: a cached box
  per mark in `boxed` for every caller; text.ts's `wrap`, a fifth of xychart's drawing; object spreads in the chart
  marks (`copyDataProperties`, a tenth).
- Radar: axes and curves are keyed collections, a curve's values in the axes' order; `ticks` (0 to 32), `min`,
  `max`, `graticule`, `legend`, and Mermaid's front-matter width and height. Two forms, the legend beside then below
  (`tight: false`); Size, Gap and Nudge rules. Names wrap to a quarter of the room (or their widest word) and the
  radius shrinks by today's reach until they fit, so none is dropped. Heights by `$S/heights.ts` (run from the worktree's
  bench/fixtures): at 390 the docs' #0 and #1 take below (445 and 435 high) and #2 stays beside (347);
  at 768 and 1440, 549x500, 636x500 and 475x432. Checks: `radar/empty`, `radar/axes` (fewer than 3 axes),
  `radar/range` (a top at or under the min, values past the scale); values that miss the axes are `omitted` with a fix
  that pads them with the min; a curve under 3:1 is `low-contrast`. CSV: the header names the axes, each row a curve.
- Radar, reading: `radar-beta`, `title`, `accTitle`, `accDescr`, `axis` (ids, labels), `curve` (values in order or
  by axis) and the options showLegend, ticks, min, max and graticule, comma-separated; front matter `config.radar`
  width and height. Said `lossy`: other config keys (curveTension, axisScaleFactor and the rest), a value for an axis
  that is not there (a warning), and ticks that are not a whole number from 0 to 32 (Mermaid draws a ring for each
  step it begins, so 2.5 is 3). A curve by axis that misses an axis fails, as Mermaid's does. Writing: a negative
  number or an id Mermaid cannot read is an `unsupported` error. `$S/parity.ts` through `$S/norm-radar.ts`: 3 of 3
  read, read back equal, parts equal to today's. Audit: 3 diagrams clean at 390, 768 and 1440, 0 lost words (load
  2.76); 17 of 39 lines under 3:1, the rings and spokes. typeDraw (`--types radar`, load 2.80-2.97): 0.271 ms (gate
  0.30), warm 0.083, alone in its process. ab (`--types radar`, load 2.97-4.79): early calls 0.844, first call 1.192,
  warm 0.918; with `--types pie,radar` (load 3.57-3.69) radar's first call is 0.999, so alone it is the core's first
  run, accepted at 1.25 through FRICTION.md. Bytes: ./types/radar 12,714 B (draw 8,964, mermaid 22,599, model
  2,723), the estimated rows lowered to the measurement plus 10%: 32,300 -> 14,000, 28,000 -> 9,900, 40,900 ->
  24,900, 18,500 -> 3,000. A page that reads pie, xychart and radar (`$S/charts3.ts`, not a row; the charts page
  stays s4's pie and xychart) is 52,728 B, Effect inside +43,893 of 44,000.
- Quadrant chart (folder `quadrant`, type `quadrantChart`): today's model (axes' ends, the four names, points keyed
  by label with their radius and colours, `classes`, width and height). A point's style stays in the model, not look
  rules: Mermaid's classDef carries a radius, which a look rule cannot. One form (`square`, `tight: false`): the
  chart is width by height (500 by 500) plus a column for the y axis's ends, written across and wrapped, since a
  scene has no turned text; it shrinks to its room keeping the plot's shape, and dots shrink with it (as Mermaid's
  whole chart does in a narrow column) while words keep their size. A label takes the first of 16 spots (below,
  above, right, left, the corners; near, then a line away) that covers the fewest names and labels, then dots; labels
  draw over the dots, on a halo where they cover one. Sizes (`$S/heights.ts`): at 390, 390x348, 390x308 and 390x348;
  at 768 and 1440, 610x500, 489x400 and 610x500. Size and Nudge rules; checks `quadrantChart/empty`,
  `quadrantChart/class` (with the nearest class as a fix) and `quadrantChart/color`. A point named twice is the
  core's `duplicate-id` error with its rename fix, as an xychart category is (today numbers the second).
- Quadrant chart, reading: Mermaid's lines, with points quoted or bare and styles checked as Mermaid checks them (a
  bad style fails the read); front matter `config.quadrantChart` chartWidth and chartHeight. Said `lossy`: the rest
  of the quadrant config and theme variables, which today drops silently. Writing quotes words that are not plain
  words or that hold one of Mermaid's keywords (its lexer takes `title` wherever a word starts), and refuses with
  `unsupported` what Mermaid cannot read back. `$S/parity.ts` through `$S/norm-quadrant.ts`: 3 of 3 read, read back
  equal, parts equal to today's. Audit: 3 diagrams clean at 390, 768 and 1440, 0 lost words, 0 lines under 3:1 (load
  7.6). Bytes: ./types/quadrant 13,264 B (draw 9,610, mermaid 23,136, model 2,746), the estimated rows lowered to
  the measurement plus 10%: 32,300 -> 14,600, 28,000 -> 10,600, 40,900 -> 25,500, 18,500 -> 3,100. A page reading the
  four charts so far (`$S/charts4.ts`) is 57,249 B, Effect inside +43,904 of 44,000. typeDraw (`--types
  quadrantChart`, load 5.12-5.27, another lane measuring alongside): 0.337 ms alone in its process, warm 0.116;
  in ab its 30 calls after 5 are 0.328 against today's 0.382. ab (load 4.98-6.54): early calls 0.791, first call
  1.173, warm 0.838; after pie's first draw (load 6.8) the first call is 0.799, so alone it is the core's first run,
  accepted at 1.25 through FRICTION.md.
- Sankey: nodes are keyed by name and links `source->target` (`#2` for a repeat) through the refs' `end`
  annotations, so look and layout rules address both; a name used twice is the core's `duplicate-id` and a flow to
  no node its `dangling-ref`. Today's placer (columns by distance from a source, `alignment`, six settling passes each
  way) is ported plain in layout.ts; its flows are summed in units of the largest, so a value near the largest double
  or the least no longer runs a size to NaN (the drawTotal law found both). One form (`flow`, `tight: false`): the
  chart is width by height (600 by 400). A label (the name, and the flow with `prefix` and `suffix` unless
  `showValues` is false) sits beside its bar towards the middle and takes the first of 18 spots (up or down by half
  a line to two lines, either side) that covers no label and no bar, else the one that covers least. In a narrow
  room labels past the chart's sides take width from it, to half the room at the least, and the chart grows taller
  by as much (three times at the most). Sizes (`$S/ov.ts`, built-in metrics): Mermaid's 48-node example 384x808 at
  390, 766x576 at 768, 955x471 at 1440; the seven small ones 390x432, then 664x464. Bands take their source's colour
  (`linkColor`: target, or one CSS colour); `gradient` draws as source and reads as `lossy`. Checks: `sankey/empty`,
  `sankey/zero`, `sankey/self` (at the link) or `sankey/cycle` (bands into a loop drawn thin), `sankey/color`. CSV:
  a row per flow, the nodes in first use. Size and Nudge rules.
- Sankey, reading: `sankey` or `sankey-beta` (an alias), then CSV rows (quoted fields hold commas, line breaks and
  `""`; names trimmed; a value's leading number, as Mermaid's `parseFloat`). Front matter `config.sankey`: width,
  height, nodeWidth, nodePadding, showValues, prefix, suffix, labelStyle outlined, nodeAlignment, linkColor and
  nodeColors (kept on the nodes, where today keeps a map by name). Writing refuses with `unsupported` nodes in an order
  other than the rows' first use (so a node no flow names) and a name that is empty or has spaces at its ends.
  `$S/parity.ts` through `$S/norm-sankey.ts`: 8 of 8 read, read back equal, parts equal to today's. Audit (load
  3.5-4.0): 8 diagrams clean at 390, 768 and 1440, 0 lost words, 0 text under 4.5:1 (the least 6.92); Chrome finds one
  pair of labels overlapping on the 48-node example at 390 (Solar Thermal, Hydro) and at 768 and the reading width
  (UK land based bioenergy, Coal imports), each said by the drawing as `overlap`, so 0 unsaid. `Scene.lint`'s contrast
  check takes a band's colour without its 0.4 opacity, so a label on a band reads 3.02:1 there against the audit's
  6.92:1 on the drawn page; the test leaves `low-contrast` to the audit. Bytes: ./types/sankey 13,524 B (draw 9,716,
  mermaid 22,818, model 2,796), the estimated rows lowered 32,300 -> 14,900, 28,000 -> 10,700, 40,900 -> 25,100,
  18,500 -> 3,100. A page reading the five charts (`$S/charts5.ts`) is 62,738 B, Effect inside +43,842 of 44,000.
  typeDraw (`--types sankey`, load 3.73-3.91): 0.240 ms (gate 0.30), warm 0.066. ab (load 3.91-5.60): early calls
  0.768, first call 1.184, warm 0.893; after pie's first draw (load 3.91-4.54) the first call is 0.566, so alone it
  is the core's first run, accepted at 1.25 through FRICTION.md.
- Venn: sets (an id, a label, a size), overlaps (two or more sets, keyed `#i`), texts (an id, a label, the sets
  they sit in) and style rules. Today's placer is ported plain in layout.ts: areas in proportion to the sizes (10 for
  a set with none, 10/n² for an overlap of n), one to three sets exactly, more on a ring (a grid past 64) relaxed for
  300 rounds; a region's outline is arcs from the kit's `arc` (moved there from pie). Words sit at their region's
  roomiest point, as today (the smallest circle sampled on a 21-by-21 grid, then a walk uphill); the search now
  takes square roots for `Math.hypot` and allocates nothing, which takes typeDraw from 0.607 to 0.420 ms with the
  same drawings. One form (`circles`, `tight: false`): the largest circle's radius is 100 px, grown up to 1.6 times
  for its words and shrunk to the room, to 220 px wide at the least. Styles: a set's `fill`, `fill-opacity` (0.2),
  `stroke` and `stroke-width` (a circle and its outline as two marks), an overlap's (no fill unless styled), a
  text's `color` and `font-weight`; a colour under 4.5:1 is said as `low-contrast` at its part. Left out and said as
  `omitted`: an overlap of fewer than two sets, of a set not there, or stated again (the earlier); a text in no set
  or in a region nothing states. Checks: `venn/empty`, `venn/size`, `venn/big` (an overlap larger than a set of it),
  `venn/style` (a rule that names nothing), `venn/color`. CSV: a row per set. Nudge rules.
- Venn, reading (`$S/law-venn.ts`, `$S/parity.ts`): as Mermaid's lexer reads a line, so `stroke-width:2px` is
  `2 px`; a text indented under a set or union is in it, else its sets come first; a set or union stated twice keeps
  the later statement where the first stood; `title "Team overlap"` keeps its quotes, as today. Writing puts texts
  after the sets and unions, naming their sets, and refuses with `unsupported` a quote or line break in an id, label
  or style and an overlap or text in fewer sets than Mermaid takes. Mermaid lets two texts share an id; the model
  keys texts by id, so that is the core's `duplicate-id`. Parity: 8 of 8 read, read back equal, parts equal to
  today's. Audit (load 5): 8 diagrams clean at 390, 768 and 1440, 0 lost words, 0 overlapping pairs in the four
  faces; 1 text of 42 under 4.5:1 (3.27), #7's own `color`, which the drawing says as `low-contrast`. Sizes (built-in
  metrics): 333-390 wide at 390, 365-549 past it. Bytes: ./types/venn 13,736 B (draw 10,320, mermaid 23,599, model
  2,558), the estimated rows lowered 32,300 -> 15,200, 28,000 -> 11,400, 40,900 -> 26,000, 18,500 -> 2,900. typeDraw
  (`--types venn`, load 6.2-6.5): 0.420 ms alone in its process, warm 0.191; after pie and xychart in one process
  (load 5.0) 0.285-0.293, with pie at 0.258-0.274 against its quiet 0.127 (gate 0.30). ab (load 4.4-6.1, before the
  search change): early calls 1.268, first call 1.260, warm 1.583, the first call 1.132 after pie's; the family's
  ratios go to one FRICTION.md entry at the end, as the lead asked.
- The radial engine, `Layout.radial` (engines/radial.ts, 110 code lines; test/RadialEngine.test.ts): the first node,
  or those a `Rank` first names, in the middle; the rest on rings by how many lines away they are (breadth first in
  node order), what no line reaches on a ring outside the rest; `Rank` last puts parts on the outermost ring and
  `Rank` same puts them on the outermost of theirs. Each part's first line from the ring inside makes it a child
  there; a child's wedge of the circle is cut from its parent's in proportion to what it holds (its own diagonal and
  the node spacing, or its children's wedges, whichever is more), and a part whose parent is not inside it takes a
  wedge of its own after the rest. A ring is as far out as its largest parts need from the one inside it (the rank
  spacing between) and as the chord between neighbours needs; the first part on the first ring out sits at twelve
  o'clock, and the rest go clockwise in node order (so `Order` rules hold among siblings). The first version gave
  each ring an even share by size, turned toward the parents, which put siblings on opposite sides of a small ring.
  Not in `Compose.builtins` or the trusted set, as the tree engine is not; no chart uses it, and flowchart lists its
  engines, so no page loads it unasked: ./Layout 20,694 -> 21,640 and the barrel 85,119 -> 86,086 B, raised through
  FRICTION.md. `$S/radial-svg.ts` draws four placements (a fan, a 16-leaf star with two parts alone, a 30-node tree,
  a group) for a look: no boxes overlap.
- The step's gate at d33f5d15: `bun run ready` ok in 164 s; `bun bench/plant.ts` 17 of 17; laws on every type and
  the corpus law on pie 4/4, xychart 8/8, radar 3/3, quadrantChart 3/3, sankey 8/8, venn 8/8; every category
  labelled at 390, 768 and 1440 (XyChart and Radar tests); XY's compact rows form before the full one; a pie past
  eight slices labelled at its slices with leaders; pages inside their rows (charts page from Mermaid 48,047 of
  53,900, Effect inside +43,955 of 44,000; pie draw 22,511 of 29,800; xychart draw 28,434 of 35,100; morph 37,400 of
  42,500, Effect inside +14,439). typeDraw (`--types pie,xychart,radar,quadrantChart,sankey,venn`, load 5.3-5.6):
  pie 0.260, xychart 0.167, radar 0.118, quadrantChart 0.198, sankey 0.096, venn 0.269 ms. The family's ab is in
  FRICTION.md ("ab, the charts family's typeDraw"): venn over 1, the rest at or under their limits.
- Bytes (`bun bench/gates/bytes.ts`, load 1.6): ./types/pie 13,455 of 26,500 (draw 10,167, mermaid 22,438, model
  2,453); ./types/xychart 20,160 of 32,300 (draw 16,180, mermaid 30,345, model 2,958); the draw-only pages, pie
  22,519 of 29,800 and xychart 28,401 of 35,100, each with Effect inside under 16,000 (+14,486, +14,527) and 0 Schema
  modules. The charts page from Mermaid is 48,017 of 53,900; Effect inside adds 43,925, which is over 43,800, so the
  row is raised to 44,000 (FRICTION.md) once `range` took it down from 44,472. The barrel is 83,705, raised 83,600 ->
  83,800 (FRICTION.md).

## Step 8f: Maps, strips, info

- The scripts and outputs below are in the lane's scratch folder, `$S`:
  /private/tmp/claude-501/-Users-cjpher-Documents-effect-diagram/3ac98837-bea6-4086-bc6f-dac56a85d932/scratchpad/lane8f.
- extrapolate.py, read-only, after the first type: step 8d's input (`measured-8d.json`) with wardley set to 473 and
  357 (complete, no coverage scaling), `uv run --no-project python -I research/tools/extrapolate.py
  research/baseline/baseline.json $S/extrap/measured-8f.json $S/extrap/step8f.md $S/extrap/step8f.json` from the
  plan folder. The maps family's pooled ratios are 0.53 (type) and 0.56 (reader); strips and info have no measured
  type and take the pool of all measured types (0.64 and 0.45). Types and readers move from 20,425 to 20,342 lines
  (band 11,550-43,246) and the package point from 34,158 to 34,075 (band 23,431-60,059; simulated P50 35,582 and
  37,278, P90 38,455 and 42,013). It estimates cynefin at 273 + 87 (row 490), railroad 466 + 301 (row 940), packet
  225 + 67 (row 360) and info 31 + 34 (row 90). The rows are not lowered on it; each is reset by its measurement.
- Wardley map: `nodes` (an anchor or a component, `kind` absent for a component) with `visibility` and `evolution` in
  percent, 0 to 100; `links` with `flow` (forward, backward, bidirectional), `dashed` and `label`. Today's trends
  (`evolve X 0.8`) are the node's `evolve`; a pipeline is its components' `pipeline` ref to their parent (acyclic);
  accelerators and deaccelerators are one `forces` collection with `slows`; notes, annotations and forces have
  optional ids and are keyed by place. `stages` (Mermaid's `evolution` line, a boundary each when every stage has
  one), `size`, `showGrid` (`config.wardley-beta.showGrid`) and `annotationsAt` complete the model.
- Wardley, reading: a node's id is its name made a part id (letters, digits, `_`, `.`, `-`; anything else `_`), the
  name kept as the label when they differ; a name written twice is one node, the later line merging into the first,
  as today's map does; a pipeline's component is `<parent>_<name>`, with its parent's visibility. A place up to 1 is
  a fraction, above it a percentage; past 100 is refused (a read error on the line), as Mermaid refuses it; the writer
  writes fractions. A link or `evolve` naming no node is dropped and reported `omitted` (warning), where today keeps
  it and draws nothing; `size` outside 200-10000 is kept within it, reported `lossy`. Corpus 19/19 reads, writes and
  reads back equal, with parts equal to today's under the mapping above (`$S/parity-wardley.ts`).
- Wardley, drawing: one form, `map`. The plot is the map's size less 96 (900 by 600 absent); where the room is
  narrower, the plot gives up the width the drawing lacks (by the share of the drawing that moves with it, at most
  six passes, not under 160), its height down to 75%, and words wrap at half the plot (64-120 px) but never in a word.
  A component is a dot with a transparent 24 px press target (role node; the dot is decoration), an anchor its words
  in bold padded to 24 px, a pipeline's component a square on the top edge of the box round its parts (the parts'
  link to it is the box, reported `omitted`, info). Sourcing rings are tokens (build `subtle`, buy `accentTint`,
  outsource `muted`, market `canvas` with a triangle of three dots), where today paints fixed greys. Heads for flows
  and the evolve arrow (dashed, `accent`, to a ring) are filled marks, as the graph kit draws them: the SVG writer
  paints no `Paint.head`. The y axis's title is level above the plot's top left, where today turns it.
- Wardley, words: every label, link label, note and force name sits on a canvas halo painted after every line, as the
  graph kit's labels do, so a line under words is hidden there; a component's words take the first corner (up and
  right, down and right, up and left, down and left) that no line leaves by and no placed words cover; a note stays
  where its author put it, and one whose halo lies over a component reports `overlap` (warning; corpus #14 at 390,
  #18 at each width).
- Wardley, widths (`bun $S/draw-all.ts wardley wardley <dir>`): 19 texts at 390, 768 and 1440, 0 wider than the
  room, 0 lint overlaps, 4 reported overlaps (the notes above). `bun bench/audit/audit.ts --out <dir> --corpus
  wardley`: clean 18/19 at 390, 19 at 768 and 1440; the miss, #18, loses no word: its notes "Build mobile-first
  experience" and "Migrate to cloud-native database" break after their hyphens at 390, so the count against the
  default finds "mobile-first" and "cloud-native" missing, as with flowchart's #111. 0 text under 4.5:1 in every scheme; the 57 lines under 3:1 are all the `grid` token's (stage and
  grid lines, 1.29:1), as every grid; four faces 0 overflow, 0 overlapping pairs; Geist 0 overflow, overlap or clip.

- Packet: `fields` in order from bit 0, each `id`, `label` and `bits` (at least 1), so a field's place is where the one
  before it ends and no gap or overlap can be written; `bitsPerRow` (1-4096, 32 absent), `bitWidth` (1-1024, 32
  absent), `showBits` and `bitOrder` are optional; a model past 10,000 rows is refused by a check, as today's
  `packet-too-long`. Today's `unit` (bits or digits, for the words of a field's title) has no Mermaid syntax and is
  not kept. Ids are the label made a part id, a repeat `_2`, as treemap's.
- Packet, reading: `packet` or `packet-beta`; `0-15: "Label"`, `106: "Label"` and `+16: "Label"`, each starting where the
  one before ends (a gap, an overlap or an end before its start is a read error on the line, as today); labels in
  `"` or `'` with backslash escapes; `title`, `accTitle` (the title) and `accDescr` (the description), where today
  drops the last two; `config.packet`'s four keys. Other front matter (corpus #3's `themeVariables.packet`) is
  reported `lossy` (info), where today ignores it. Corpus 4/4 reads, writes and reads back equal, with parts equal to
  today's (`bun $S/parity.ts packet Packet $S`, normalised by `$S/norm-packet.ts`).
- Packet, drawing: two forms, `grid` and `list` (direction TB, as ishikawa's list is its form by a setting). The grid
  narrows a bit to the room down to 14 px; a field is a box in `surface`, its label inside at the body size or the
  caption size on two lines at most and never cut in a word, else under its row on the first line with room
  (`moved-label`, info); bit numbers above are caption size in `text2` (today 10 px), left out where one would touch
  the one before (`thinned-ticks`, info). The list writes each field's label and its bits (`0-15`) over a bar of its
  row with its place in the accent tint; the whole entry is the field's press target. Widths: 0 wider than the room,
  0 overlaps; the grid at 768 and 1440, the list at 390 (#2, 16 bits a row, a grid at 390).
- Packet, audit (`--corpus packet`): clean 1/4 at 390, 3/4 at 768, 4/4 at 1440; 0 text under 4.5:1 and 0 lines under
  3:1 in every scheme, 0 overflow or overlap in every face. No word is lost: the misses are the list's ranges (`0-15`
  where the grid writes 0 and 15), a field split over two rows named once in the list where the grid names each
  piece, and two bit numbers thinned at 768 (106 and 108, reported `thinned-ticks`).

- Railroad: one tree whatever the notation: a rule is `id`, `name` and a `definition` of terminals, nonterminals and
  specials joined in sequences and choices, made optional or repeated (`min`, and `max` when there is one), as today's
  IR; `notation` keeps the one it was read in (railroad, ebnf, abnf or peg; ebnf when absent), so a model writes back
  as it came. Ids are the rule's name made a part id, a repeat `_2`, as the text has none.
- Railroad, reading: `railroad-beta` (the constructor calls), `railroad-ebnf-beta`, `railroad-abnf-beta` and
  `railroad-peg-beta`, any case; each notation's tokens, comments and operators as today's scanners (EBNF's exception
  `a - b` a sequence with the `-` as a terminal between, ABNF's counts and `0*1` an optional, PEG's `&` and `!` a
  special); a rule may run over lines and ends at its `;`; an unknown character or a rule that does not end is a read
  error on its line. `title`, `accTitle:` and `accDescr` (one line or a block) come before the rules: `title` and
  `accTitle:` both set the title, the later winning, and `accDescr` is the description, where today keeps accTitle
  and accDescr apart from the title and draws neither. Writing back: today's writers, with what a notation cannot hold
  written as the nearest it can and reported `lossy` (warning): a count other than optional, one or more and none or
  more outside ABNF, a special in ABNF (a terminal), a terminal ABNF cannot quote, a name that is not one, an id that
  will not read back. Corpus 14/14 reads, writes and reads back equal, with parts equal to today's (`bun $S/parity.ts
  railroad Railroad $S`, normalised by `$S/norm-railroad.ts`: today's accTitle is the title when there is none, its
  accDescr the description).
- Railroad, drawing: each rule is its name (label size, 600) over its track from a start dot to an end dot; a
  terminal is a pill in the accent tint with its text in mono, a nonterminal a box in `surface`, a special a dashed
  box in `subtle` with its text in italics; a sequence runs side by side, a choice stacks its alternatives under the
  first, an optional has a bypass over it, a repetition a loop back under it and a bypass when it may be skipped, and
  a count other than one or more is written under the loop at the caption size (`2 to 5 times`, `3 or more`). One
  form, `tracks`, as wardley's map: in a room, a rule's top sequence wider than it breaks into rows joined by a line
  back, and a box's words wrap inside it, never in a word; a choice or loop is never broken, so one wider than the
  room would leave its rule wider, for the ladder to scale (none in the corpus). Two forms (a wide one and a stacked
  one) did not work: the ladder scales the first form to the floor before it tries the second, so the stacked form
  was never reached at 390.
- Railroad, widths (`bun $S/draw-all.ts railroad railroad <dir>`): 14 texts at 390, 768 and 1440, 0 wider than the
  room, 0 overlaps, no problem reported, every drawing at scale 1. `bun bench/audit/audit.ts --out <dir> --corpus
  railroad`: clean 14/14 at each width, no word lost; 0 text under 4.5:1 and 0 lines under 3:1 in every scheme; four
  faces 0 overflow, 0 overlapping pairs; Geist 0 overflow, overlap or clip.

- Cynefin: `domains` (each `id` and `name`, one of the five; the reader gives a domain its name as its id), `items`
  (each in its domain by a parent ref, so a drag drops an item into another domain, as kanban's cards), `moves`
  (edges whose ends are domains), `seed` and `showDescriptions`. A domain need not be named to be drawn: all five are,
  a region of no part where none names it. Ids: an item's are its words made a part id, a move's `from-to`, a repeat
  `_2`.
- Cynefin, reading: `cynefin-beta`; `title`, `accTitle:` (the title) and `accDescr` (the description), where today
  keeps accTitle and accDescr apart; a domain's name with its items quoted under it or after it on its line;
  `from --> to : "why"`; `config.cynefin`'s `seed` and `showDomainDescriptions`, read as given (today drops a seed of
  0 and a `true`, which draw the same). Intended differences, none in the corpus: a domain a move names with no block
  of its own joins `domains`, empty (the refs need it; written back as a bare block, which draws the same); a later
  block for a domain drops the earlier block's items as today does, but reported `lossy` (warning), where today is
  silent; a move from a domain to itself is kept, where today drops it silently, and the drawing reports it `omitted`.
  Corpus 3/3 reads, writes and reads back equal, with parts equal to today's (`bun $S/parity.ts cynefin Cynefin $S`,
  normalised by `$S/norm-cynefin.ts`: today's accTitle is the title when there is none, its accDescr the description).
- Cynefin, drawing: today's picture on the new tokens. Four quarters tinted `categorical.0` to `.3` at 0.14 and the
  oval `categorical.4` at 0.18, split by dashed wavy boundaries in `edge` (seeded, a fixed seed when none or 0 is
  given) and the cliff in `text2` at the emphasis stroke; a domain's name (heading, 600), its way of deciding and kind
  of practice (caption, italic, `text2`), its items as boxes (body, never cut in a word). Confusion shows three items
  and a dashed `+N more`, each item past three reported `omitted` (warning), where today counts them silently. A move
  is today's curve, its head a filled mark (the SVG writer paints no `Paint.head`), its words on a pill painted after
  every line: the pill takes the first spot along the curve and then further out from it that covers no words or item,
  else the least covered, reported `overlap` (warning). One form, `quarters`: in a room a quarter is at most half of
  it and grows taller, not wider, to keep its words off the oval, as today.
- Cynefin, widths (`bun $S/draw-all.ts cynefin cynefin <dir>`): 3 texts at 390, 768 and 1440, 0 wider than the room,
  0 overlaps, no problem reported, each at scale 1; at 390 two of #1's move pills sit out past their curves, where
  between two quarters 179 px wide there is no room. `bun bench/audit/audit.ts --out <dir> --corpus cynefin`: clean 3/3 at each width, no word
  lost; 0 text under 4.5:1 and 0 lines under 3:1 in every scheme; four faces 0 overflow, 0 overlapping pairs; Geist 0
  overflow, overlap or clip.
- Cynefin, lines: 609 at the first cut, 490 after it (the row 490): the quarters' and the oval's boxes from one layout
  value, the text boxes kept as they are placed, today's helpers folded.

- Info: `showInfo` (absent where the text does not ask, where today writes false), `title` and `description`; no
  parts. `VERSION` lives in the Schema-free draw module (so a page that only draws loads no Schema), the index
  re-exports it, and a test holds it to package.json, as today.
- Info, reading: `info`, then `showInfo` on its line or a later one (today only straight after `info`), `title`,
  `accTitle:` (the title) and `accDescr` (the description, a line or a block), where today keeps accTitle and
  accDescr apart. The writer puts the title and description in front matter, as packet's and cynefin's do. Corpus
  2/2 reads, writes and reads back equal, with parts equal to today's (`bun $S/parity.ts info Info $S`, normalised by
  `$S/norm-info.ts`: showInfo as a boolean).
- Info, drawing: the title (title size) and `effect-diagram v0.1.0-beta.0` (body, `text2`) under it, from the left
  margin, where today centres the version; one form, `card`, whose words wrap in a narrow room. Widths (`bun
  $S/draw-all.ts info info <dir>`): 2 texts at 390, 768 and 1440, 219 by 52 px each, 0 wider than the room, 0
  overlaps. `bun bench/audit/audit.ts --out <dir> --corpus info`: clean 2/2 at each width; 0 text under 4.5:1 in
  every scheme; four faces and Geist 0 overflow, overlap or clip.
- Info, lines: 95 at the first cut, 86 after it (the row 90; the info family is info alone, so the row is the gate).

- The stress engine, `Layout.stress` (engines/stress.ts, 170 code lines; test/StressEngine.test.ts, 5 tests):
  stress majorization (Gansner, Koren and North, 2004) on one flat level. Each pair wants to sit the fewest lines
  between them apart, a line being the mean of the parts' larger sides plus the rank spacing (a pair no path joins,
  one line past the longest path), weighted 1/d². From a golden-angle spiral in node order (`ordered`), so a graph
  draws the same each run, each round (one Run slice, n² units) moves each free part to the weighted average of where
  its pairs want it, then projects Align (to a pinned target's line or the targets' mean, by centre, start or end
  edge), Distribute (evenly between the outermost) and Gap (the shortfall split between the free ends). It stops when
  no part moves 0.1 px, the stress falls by under 1e-4 of itself, or at 300 rounds. Near shortens the wanted distance
  between its targets to their half sizes plus its gap (or the node spacing), weighted 4/d²; a pin sets its axis,
  which never moves. Then overlapping parts are pushed apart, each pair along the axis it overlaps least that a pin
  leaves free, a pixel past half the node spacing (each pass sweeps the parts by left edge; at most 400 passes), the
  rules are projected once more, and each axis no pin holds starts at 0. A rule the pins leave no room for comes back
  unmet (an Align over two parts pinned apart, a Gap between two pinned parts).
- Stress and the composer: `Compose.stress` is `withGroups(stressFlat)`, untrusted as tree and radial are (lane
  follow-ups; at 8f it was `withGroups(stressFlat, true)`, trusted through `own`, since the check read an Align by
  centres only). The composer's check (`verify`) reads an Align by centres, starts or ends through place.ts's
  `misaligned`, grid's own check, at the sizes the level's rules give, so an Align at start or end over parts of
  different widths comes back met (StressEngine.test's `b` and `c` at start; Layout.test's custom engine `lefts`).
  Its lines are not routed twice: the engine routes every line (`finishPlaced`), so `withRoutes` hands its placement
  back as it is (763 of 763 stress levels in the 372 drawings of flowchart's and architecture's corpora and fixtures
  with `engine: "stress"` at 390, 768 and 1440, counted in a scratch copy); the composer copies its routes before
  moving them, as for any engine it does not trust. Those 372 drawings and their problems are the same before and
  after, and flowchart's draw page went 49,836 -> 49,813 B (it holds grid, so `misaligned` was there; the tree pages
  gain it, +60 to +74 B). `bun bench/measure.ts` before and after (load 4): firstDraw net 60.3 -> 60.4 ms on bun,
  165.5 -> 162.0 on node; typeDraw flowchart 0.390 -> 0.377 ms, architecture 0.334 -> 0.349 (neither runs the
  check). `own` stays for layered, grid, manual and rail. Pins are exact in the engine's frame; the composer's
  `normalise` moves a level whose parts reach below 0 (as it does for manual), so in a composed drawing pins hold
  relative to each other, as the test checks. Not in `Compose.builtins`; flowchart's and architecture's engines
  list it (step 8b).
- Stress, timings (`bun $S/stress/time.ts`, load 5.92; random connected graphs, a spanning tree plus n/4 more lines,
  parts 60-140 by 36 px, the median of five runs): 10 parts 0.4 ms, 30 1.0, 100 12.4, 200 66.3, 400 189.9, with 0
  overlapping parts at each; rounds (`bun $S/stress/rounds.ts`) 54, 77, 238, 300 and 199. The first overlap pass,
  over every pair with no tolerance and at most 50 passes, left 29 overlapping parts at 400; with a half-pixel
  tolerance, a pixel's overshoot and the sweep, 100 parts settle in 5 passes, 200 in 139, and 400 stop at the 400th
  with only gaps narrower than the spacing left. At 1,000 parts (`$S/stress/time1000.ts`, the same graphs, three
  runs, load 15.9) it takes 1,676 ms and leaves 99 overlapping parts at the 400th pass: every round and the distances
  are n², so the engine is for graphs of a few hundred parts; a larger one wants sparse stress (pivots), not built.

- Railroad, speed: a track that starts where another ends goes on in that one's path (a module-level `tracker`), so
  typeDraw's fixture (#13, the expression grammar) draws in 112 marks where it drew 140, the same lines; a label of
  one word, or any label when no room is given, is measured once. Warm by stages (`bun $S/gate/stages.ts
  railroad:13`, 2,000 calls after 200, load 17, before and after twice): Svg.write 0.146 -> 0.126 ms, the draw 0.125
  -> 0.111-0.125. Its scanner stops at the first token that matches (it tried every pattern at each place): warm read
  0.064 -> 0.047 ms. Audit clean 14/14 at each width after both.
- The step's gate at 6ea821b5: `bun run ready` at b52da26e passed every stage but tests (types, lint, laws, gone,
  lines, bytes, pure, api, packed ok; 359 s), where Packet's and Sequence's law tests ran past vitest's 30 s with
  the machine on battery at 1% and load 11-20; `bun bench/ready.ts --only tests` on AC power at load 5: ok in 32 s,
  421 tests. Packet's laws are the slowest of the five (18 s alone at load 15-26, Sequence's 16.7, Wardley's 9.9,
  Railroad's 5.4): arbitrary packets up to today's 10,000 rows draw 20,000 to 40,000 marks (80-120 ms each). `bun
  run ready` at a983a020 on AC power (load 18.5 -> 14.2): ok in 196.2 s (types 3.4, lint 0.1, tests 13.4, laws 1.5,
  gone 0.3, lines 6.8, bytes 0.7, pure 0.2, api 167.9, packed 1.9); `bun bench/plant.ts` at a983a020: 17 of 17.
- Laws on each type and the stress engine (29 tests in six files); the corpus law with parity against today's reader
  (`bun $S/parity-wardley.ts $S`; `bun $S/parity.ts <type> <Module> $S`), read, read back equal and parts equal to
  today's: wardley 19/19/19, packet 4/4/4, railroad 14/14/14, cynefin 3/3/3, info 2/2/2, the intended differences
  in the entries above. Widths (`bun $S/draw-all.ts <type> <type> <dir>`, 390, 768 and 1440): 0 drawings wider than
  the room and 0 lint overlaps in any type; reported: wardley's 4 `overlap` (notes their author put over a
  component), packet's 3 `form-changed`, 3 `moved-label` and 1 `thinned-ticks`. Audit (`bun bench/audit/audit.ts
  --out <dir> --corpus <type>`): railroad, cynefin and info clean at each width; wardley 18/19 at 390, packet 1/4 at
  390 and 3/4 at 768, no word lost (the entries above); 0 text under 4.5:1 in every scheme; four faces and Geist 0
  overflow, overlap or clip.
- Bytes (`bun bench/gates/bytes.ts`), entry, /draw, /mermaid and /model: wardley 10,966 of 60,500, 7,022 of 48,200,
  22,220 of 52,700, 3,141 of 18,500; cynefin 8,588, 5,155, 18,086, 2,506 (maps rows); railroad 6,815, 3,383, 18,097,
  2,485 at b52da26e (6,907, 3,482, 18,196, 2,485 at 6ea821b5); packet 7,645, 4,192, 16,745, 2,571 (strips rows, as
  maps'); info 3,896 of 26,500, 1,108 of 22,700, 12,424 of
  33,300, 1,946 of 18,300. No page row names these types. ./Layout 23,321 of 23,400 and the barrel 87,880 of 87,900
  (raised, FRICTION.md). Lines (`bun bench/gates/lines.ts`): wardley 896 of 1,040, cynefin 490 of 490, railroad 811
  of 940, packet 331 of 360, info 86 of 90; maps 1,386 of 1,530, strips 1,142 of 1,300; step 8f +2,788 of 3,180;
  package 24,133 of 41,640.
- typeDraw (`bun bench/measure.ts --worktree . --probe bench/probes/rewrite.ts --out <f> --only typeDraw,firstDraw
  --types wardley,cynefin,railroad,packet,info` at bf7bc8c9, AC power, load 7.7): medians wardley 0.415, cynefin
  0.379, railroad 0.496, packet 0.409 ms, each under the maps' and strips' 2 x 0.33, and info 0.020 under 2 x 0.13;
  warm 0.208, 0.167, 0.403, 0.217 and 0.015; firstDraw bun 78.9 ms, node 182.1. The same at 61d2a90f (before
  railroad's tracker), on battery at 2% and load 14.7: 0.703, 0.592, 1.143, 0.682 and 0.033, over 2 x 0.33 for
  three; at load 19.4 on AC: 0.251, 0.875, 0.947, 0.488 and 0.049. The family's ab is in FRICTION.md ("ab, the maps, strips
  and info families' typeDraw").

## Step 9: Motion

- Motion.ts (the declared module, plus `lerp`) on internal/motion.ts, the plain core; internal/scene.ts exports
  `move` for Along. Step 9's lines are +565 of 580 (`bun bench/gates/lines.ts`). test/Motion.test.ts, 16 tests.
- Gate: a settled transition returns its target scene itself (`at(duration) === to`, also later), a settled timeline
  its last scene; `lerp(a, b, 1) === b` over 10,000 pairs, 0 misses (today's form misses).
- The bars-to-pie page row ("morph page, bars to pie") stays pending, the lead's choice: it needs pie and xychart
  (lane 8e), so whichever of 9 and 8e lands second measures it. Motion is built and gated on flowchart and the toy.
- Frame costs: the yardstick's new `motion` measure (s4's morph bench: setup the median of 30 transitions; at(t)
  and with Svg.write the median of 15 passes of 120 frames over 600 ms), by `bun bench/measure.ts --worktree .
  --probe bench/probes/rewrite.ts --out <file> --only motion`, three runs at e135b2d1 (load 2.45-2.78): the
  flowchart fixture re-formed 1440 -> 390 (37 -> 35 marks): setup 0.210-0.236 ms, at(t) 4.7-4.8 µs, with write
  114-125 µs; the fixture edited at 768 (37 -> 39): 0.182-0.193 ms, 3.5-3.8 µs, 125-136 µs; graphs.json's 20-node
  graph re-formed (112 marks, 132 mid-way): 0.710-0.791 ms, 12.5-13.5 µs, 442-484 µs. All inside BUDGETS `motion`
  (0.05, 0.5 and 1.5 ms); the last is near its limit: at 390 every node becomes a dot of another paint, so each
  morphs as a 24-segment outline written twice for the cross-fade (98 paths, 55 KB of the frame's 61 KB, 379 µs in
  Svg.write, mostly formatting numbers).
- Choices made where the declaration is silent: between's defaults (200 ms, ease-in-out) are the standard look's
  `motion`; marks pair by the splits given, then id, part, key (same words first), row, near, and only alike marks
  (shapes with shapes) pair; paint and words cross-fade. A camera with no frame shows the whole scene (padding 24).
  Along moves the mark's centre at even speed. A reveal hides its parts until it starts; open lines grow by trim.
  reduced keeps every end state and step length, moving within the first `fade` ms. `build` is plain over a drawn
  scene (the lead's call, FRICTION.md); its `step` is each part's reveal in ms (default 400). live: pulling `frames`
  plays it at 60 fps on the Clock; event times count from the first frame; `interrupt` drops queued steps not begun
  and restarts from the scene on screen. For steps 10 and 12: a live `interrupt` does not keep a step's velocity,
  since steps are transitions, not springs; only `Motion.spring` carries velocity on a retarget.
- Bytes (`bun bench/gates/bytes.ts` at c42d4e9e, load 2.93): ./Motion 8,030 B, risen 4,300 -> 8,100, and the barrel
  83,562, risen 82,500 -> 83,600, each rounded up to 100 B (FRICTION.md, with the declared-API entries for `build`
  over a drawn scene and for `lerp`).

## Step 8a: Graphs

- The scripts and outputs below are in the lane's scratch folder, `$S`:
  /private/tmp/claude-501/-Users-cjpher-Documents-effect-diagram/3ac98837-bea6-4086-bc6f-dac56a85d932/scratchpad/lane8a.
- The graph kit (internal/graph.ts, 656 to 731 code lines) gained what the family needs beyond flowchart, each
  general: compartments (a node's sections of rows, cells in columns), labels at a line's two ends (placed first, the
  half rank given room for them), a type's own shapes and line ends merged under the look's, a node's own style
  under the look's rules, and hollow ends backed by the canvas. internal/reader.ts (107) holds the helpers the
  graph readers share (directions, `classDef`/`style`/`cssClass` lines as look rules, `accTitle`/`accDescr`).
  Flowchart's reader keeps its own copies: moving them out moved the flowchart page from Mermaid's Effect-inside
  count over its row (43,826 against 43,800). `Mermaid.write` writes no front matter when every key `writeFront`
  returns is undefined.
- Kit cost to flowchart's pages: draw only 41,380 to 42,242 B outside (Effect inside +14,460 of 16,000); from Mermaid
  60,332 (Effect inside +43,760 of 43,800). Backing a group's caption only where a line passes (4 fewer marks on the
  class fixture) was reverted: it moved that count to 43,806-43,827 B in three formulations.

### class

- Four modules: model.ts 48, draw.ts 115, index.ts 25, mermaid.ts 423 (reader and writer): 611 of the type's 700.
  A class keeps its members as written (`+deposit(amount) bool`; one with `(` is a method), its generic and its
  annotations; a relation names its two ends (`head` at `to`, `tail` at `from`: none, arrow, triangle, diamond,
  filled-diamond), its line, its label and the counts at its ends; a lollipop is a class of kind `lollipop`;
  namespaces nest by `parent` (acyclic); a note may be `for` a class. `classDef`, `style` and `cssClass` lines are
  look rules; `direction` is `layout.direction`.
- Reader: both member forms, generics (`~T~`), both annotation forms, every relation arrow both ways with labels
  and counts, lollipops (`()--`, `--()`), namespaces nested and dotted (`A.B` is B in A), labels (`class A["x"]`),
  backticked names, notes, `click`/`link` hrefs, `:::`, accTitle/accDescr, comments. Lossy: callbacks, tooltips,
  front matter the type doesn't take (`class.hierarchicalNamespaces`). The writer writes what it reads; a member
  holding a brace is reported unsupported.
- Not drawn (the type's coverage, 15 of 17): a member's classifier (`*` italic, `$` underlined) shows as written;
  `hideEmptyMembersBox`.
- Parity, `bun $S/parity.ts $S class` from packages/effect-diagram: read 38 of 38, read back equal 38, parts equal to
  today's 35. On purpose: #6, a backticked name's id keeps what `Part.Id` holds (`Odd Name!` is id `Odd_Name`, label
  `Odd Name!`); #29 and #31, a link stays as written (today's adds a `/`, as flowchart's #103 and #104).
- Width, `bun $S/draw-all.ts class class <out> 390,768,1440`: 114 drawings, none wider than its room; problems
  besides `lossy` and `wrapped`: `form-changed` 3 (#0, #11, #12 at 390, the wide form). No `overlap`.
- r11's render audit (`bun bench/audit/audit.ts --out <dir> --corpus class`, load 4.9): clean at 390, 768 and 1440
  for 38 of 38; 0 text under 4.5:1 and 0 lines under 3:1 in every scheme; Verdana, Arial, system-ui and Times: 0
  overflowing labels, 0 overlapping pairs; Geist: 0 overflow, overlap or clipping.
- Lines: extrapolate.py, read-only (`$S/extrap`), with lane 7's measured-step7.json, class at 188 and 423 with
  coverage 0.8824 (type) and 1.0 (reader), and the graph kit at 2,866 (graph.ts 749 and reader.ts 107 at f4c4cb7f):
  graphs' pooled ratios move from 0.17 to 0.27 (type) and 0.49 to 0.52 (reader); types and readers 20,305 lines
  (band 12,502-33,383). The family's rows, reset by plan_targets' rule (each type's point plus 10%, rounded up to
  10, and 47 lines a type for core growth over the six estimated): class 700, swimlane 150, state 410, er 380,
  requirement 310, usecase 840, agentflow 490, allowance 320; the step row 4,780 to 3,600 (`$S/reset8a.py`).
- Bytes (`bun bench/gates/bytes.ts` at 62f1625e): index 34,903 of 38,400, /draw 31,140 of 34,300, /mermaid 47,280 of
  52,100, /model 3,003 of 3,400 (each row its measurement plus 10%).
- Speed: the reader scanned every line for braces and ran its comment test per character; now a line without a
  brace isn't scanned (read 0.025 to 0.021 ms warm on the fixture). typeDraw through the probe (load 2.48-2.52):
  0.462 ms (gate 0.66), warm 0.162.
- `ab`, `bun bench/ab.ts --rounds 5 --only typeDraw --types class`: over by a little in three runs. First call 1.028,
  1.046, 1.029; warm 1.044, 1.028, 1.009 (loads 2.4-4.4, 2.3-4.1, 3.1); early calls 0.963, 0.840, 0.987. firstDraw
  0.668 (bun) and 0.337 (node). In a fresh process after a flowchart, the class fixture's first read still takes
  2.5 ms against 0.23 warm: its patterns, its reader's first run and `\p{L}` expressions (0.06 ms each to compile),
  and the class model's Schema compiled by `Check.inspect`; warm, Svg.write is 35% of a call and the scene lint 17%.
- Later in the step (0458aa0b) class took the shared reader and kit helpers below: 526 code lines (mermaid.ts 349,
  draw.ts 104), parity unchanged.

### Kit changes after class

- 3d24960c: an author's `spacing` is held between 0 and 1,000 px. State's generated models (the laws' seed 1) gave
  `spacing.node` -1.8e308 and the layered sums went NaN (drawTotal). Flowchart and class never drew such a model.
- 8ef64f5c: a title widens the scene to hold it. State #19 and #20 put accTitle's title over a 126 px chain, past the
  canvas: r11's dark contrast 1.08 and 3 clipped texts.
- 0458aa0b: graph.ts `Spec.problems` (a type's own, listed first; each type wrapped `Run.map` for them), `forms` (tall,
  wide, narrow) and `engines` (layered, grid, manual); reader.ts `fail`, `header`, `direction`, `looks` (`classDef`
  and `style` as look rules on a collection) and `front` (the front matter a graph's lines don't carry).
- Bytes over the three: no barrel change (83,583); the flowchart page from Mermaid's Effect inside 43,760 to 43,770
  of 43,800 (43,787 between), draw only 42,242 to 42,284.

### state

- Four modules: model.ts 35, draw.ts 64, index.ts 18, mermaid.ts 292: 409 of the type's 410. A state has a `kind`
  (start, end, choice, fork, join, region; none for a plain state), a `parent` (acyclic), a label and details, a
  class and a link; a transition `from` and `to` with a label; a note `for` a state on a `side`, or alone. A
  composite's direction is a `Group` layout rule.
- Reader: what the module's doc lists. A state belongs to the last composite whose lines name it; `[*]` is its
  scope's `<id>_start` or `<id>_end`; regions are `divider-id-<n>`, numbered as Mermaid numbers them, the trailing
  ones in the order their composites open, an empty one dropped. A composite reads top to bottom unless its lines
  say otherwise and keeps a direction only where it differs from what holds it (today's rule). `class` and `click`
  lines change states other lines name; `%%` ends a line. Lossy: `hide empty description`, `scale`, click
  callbacks, tooltips and targets.
- The step gate, linear reading: `bun $S/linear.ts` (Mermaid.read with the part budget raised; the 1,903-transition
  text holds 3,807 parts, over the default 2,000, so by default it fails at once `TooLarge`), median of 3, load 1.9:
  flat chains of 112, 212, 412, 812, 1,903, 3,806 and 7,612 transitions read in 0.6, 0.8, 1.4, 2.2, 5.1, 9.3 and
  17.8 ms (2.3-2.8 µs a transition from 812 on); nested composites, 73 to 2,800 deep, in 0.5, 0.7, 1.7, 3.8, 9.9
  and 21.1 ms. Today's reader on the same texts (`bun $S/linear.ts today`): 13.4, 59.0, 401 and 3,719 ms to 812
  transitions, 36.5, 216 and 1,253 ms to 278 composites; r4's figure for 1,903 is 45.5 s. State.test.ts reads the
  1,903 under 2 s.
- Parity, `bun $S/parity.ts state state`: read 22 of 22, read back equal 22, parts equal to today's 20. On purpose:
  #19 and #20, accTitle is the title (as flowchart's). Ten more texts (`bun $S/cmp.ts State state state
  $S/state-cases.json`: nested regions, an empty trailing region, directions at three depths, comments, notes,
  kinds) read as today's does and read back.
- Width, `bun $S/draw-all.ts state state <out> 390,768,1440`: 66 drawings; one wider than its room: #16 at 390
  (three concurrent regions side by side, the narrow form, 59 px over), reported `form-changed` and `scrolls`.
  Today's draws it 1,044 px wide at every width, with no warning.
- r11's audit (`bun bench/audit/audit.ts --out <dir> --corpus state`, load 2.6-2.9): clean at 390 for 21 of 22 (#16),
  at 768 and 1440 for 22; 0 text under 4.5:1 and 0 lines under 3:1 in every scheme; the four faces 0 overflow and 0
  overlap; Geist 0 overflow, overlap or clipping (3 clipped and dark text at 1.08 before 8ef64f5c).
- Laws pass (after 3d24960c); the corpus law holds on 22.
- Bytes (`bun bench/gates/bytes.ts` at 0458aa0b): index 34,750 of 38,300, /draw 31,049 of 34,200, /mermaid 47,442 of
  52,100, /model 2,918 of 3,300 (the estimated rows lowered to their measurement plus 10%; /mermaid stays at its
  ceiling).
- typeDraw through the probe (fixture state-docs.json#19; load 2.6): 0.387 ms (gate 0.66). `ab`, `bun bench/ab.ts
  --rounds 5 --only typeDraw,firstDraw --types state` (loads 2.3-2.7): first call 1.001, warm 1.053, both over;
  early calls 0.908; firstDraw 0.656 (bun) and 0.332 (node). Open, as class's.

### er

- Four modules: model.ts 47, draw.ts 69, index.ts 18, mermaid.ts 225: 359 of the type's 380. An entity has a label,
  attributes (type, name, keys PK/FK/UK, comment), a `frame` and a class; a relationship ends `from` and `to` at
  entities or frames, a cardinality at each end (only-one, zero-or-one, zero-or-more, one-or-more, parent) and a
  label, dashed when `identifying: false`; frames nest by `parent` (acyclic) and carry a direction as a `Group`
  layout rule.
- Reader: what the module's doc lists. An entity or a frame belongs to the first frame to close whose lines name it;
  a quoted name an id cannot hold keeps its text as the label (`R.idOf`, shared with requirement since 19fe4993).
  Cardinality words and symbols in any case; `{` and `}` in `o{`, `}|` are not braces.
- Drawing: crow's-foot ends in a 24 px box, the most at the entity; each open end is one stroke that runs back along
  the line between its pieces, so an end is one path (two with a ring), not one a piece: 15 paths on #11, not 21,
  and 14,130 B of SVG, not 15,139. On a dashed line the stretches between two bars show solid.
- Parity, `bun $S/parity.ts er er`: read 25 of 25, read back equal 25, parts equal to today's 25 (the map compares
  a sanitized id's label with today's id). On purpose: a quoted name an id cannot hold has a sanitized id and the
  label (#4, #16); `stroke-dasharray: 5 5` is the dash [5, 5] (today's keeps "55"); frames' styles and classes are
  not kept; `accTitle` and `accDescr` are the title and description; some malformed lines read leniently.
- Width, `bun $S/draw-all.ts er er <out> 390,768,1440`: 75 drawings; one wider than its room: #11 at 390 (the
  attribute tables side by side, the narrow form, 251 px over at scale 0.86), reported `form-changed` and
  `scrolls`; today's draws it 691 px wide with no warning. `form-changed` also at #13, #14 and #21 at 390.
- r11's audit (`bun bench/audit/audit.ts --out <dir> --corpus er`, load 2.1-3.1): 0 overflow, 0 overlap, Geist 0
  overflow, overlap or clipping.
- Laws pass; the corpus law holds on 25.
- Bytes (`bun $S/entry.ts`, as the gate builds, at 19fe4993): index 34,858 of 38,400, /draw 31,066 of 34,200,
  /mermaid 46,915 of 51,700, /model 3,035 of 3,400.
- typeDraw through the probe (fixture er-docs.json#11): 0.628 ms at load 3 (gate 0.66), 0.741 ms at load 3.2-4.0.
  ab at the end, for the family, in FRICTION.md.

### requirement

- Four modules: model.ts 42, draw.ts 77, index.ts 19, mermaid.ts 171: 309 of the type's 310. A requirement has a
  `kind` (functional, interface, performance, physical, design-constraint; none for a plain one), a label, a
  `number`, `text`, `risk` and `verification`, and a class; an element a label, `type`, `reference` and a class; a
  relation `from` and `to` (requirements or elements) and its `type`.
- Reader: what the module's doc lists. As Mermaid has it, of a field given twice the first counts, and `class`, `:::`
  and `style` lines style the parts named before them, a `style` line up to its first name that is none;
  `b <- type - a` is `a - type -> b`. Risk and verify method in any case; an unknown one fails the line.
- Drawing: a box, «kind» over the name, then a row per field. `contains` is solid with a circled cross at the
  container and nothing at the part, as Mermaid draws it; the rest dotted with an arrow. The cross is one stroke.
- Parity, `bun $S/parity.ts requirement requirement`: read 9 of 9, read back equal 9, parts equal to today's 9. On
  purpose: `accTitle` and `accDescr` are the title and description (today's drops them); a quoted name an id cannot
  hold has a sanitized id and the label.
- Width, `bun $S/draw-all.ts requirement requirement <out> 390,768,1440`: 27 drawings; three wider than their room,
  all at 390 in the narrow form (two boxes side by side): #1 and #2 52 px over, #4 311 px over (scale 0.86),
  reported `form-changed` and `scrolls`. Today's draws them 505, 505 and 549 px wide with no warning.
  `form-changed` also at #5 at 390.
- r11's audit (`bun bench/audit/audit.ts --out <dir> --corpus requirement`, load 3.5-4.1): 0 overflow, 0 overlap,
  Geist 0 overflow, overlap or clipping.
- Laws pass; the corpus law holds on 9.
- Bytes (`bun bench/gates/bytes.ts`, the type's tree on 95b17609): index 34,580 of 38,100, /draw 31,164 of 34,300,
  /mermaid 46,112 of 50,800, /model 2,522 of 2,800 (the estimated rows lowered to their measurement plus 10%).
- typeDraw through the probe (fixture requirement-docs.json#2, load 3.2-4.0): 0.433 ms (gate 0.66). ab (loads
  4.5-6.5): early calls 0.739, first call 0.959, warm 0.844; the family's figures at the end, in FRICTION.md.

### usecase

- Four modules: model.ts 68, draw.ts 123, index.ts 20, mermaid.ts 276: 487 of the type's 840. Actors (a `kind`,
  hollow or awesome, an `icon`, `business`, a stereotype), use cases (`shape: "rect"`, `business`, a stereotype),
  boundaries (`kind: "package"`), data (a `json` object) and notes (`for` a part); a part sits in a boundary by
  `boundary`, and a relationship ends `from` and `to` at actors, use cases, boundaries or data, with a `type`
  (include, extend, generalization), a label, `head` and `tail` ends (arrow, none, circle, cross) and a `length`.
- Reader: what the module's doc lists. A name first met in a line is a use case, in the boundary open at the time
  (an actor only by `actor`); `Id@{...}` dresses a part already met; `json`'s text is read by
  `Schema.fromJsonString`, not `JSON.parse`, which the language service refuses.
- Drawing: an actor is a figure over its label, the kit's `figure` (f661e9de: a node's shape drawn at a fixed size
  above its label, not round it, so a long name widens the node and not the figure): a stick figure in two paths
  (the head, then the limbs in one stroke), the hollow and awesome silhouettes, a business actor's slash. A use case
  is an ellipse (a business one slashed; `rect` a rounded box), a boundary a group, data a box with a row a key, a
  note a note with a dotted line to its part; generalization ends in a hollow triangle, include and extend are
  dotted with «include» and «extend».
- Parity, `bun $S/parity.ts usecase usecase`: read 24 of 24, read back equal 24, parts equal to today's 22. #21 and
  #22 differ in `accTitle` alone, the title here (today's drops it). On purpose too: an icon is kept by name and
  drawn as the stick figure; a data part's JSON is an object in its own key order; a line's `@{ animation }` is
  reported `lossy`.
- Width, `bun $S/draw-all.ts usecase usecase <out> 390,768,1440`: 72 drawings; four wider than their room, all at
  390 in the narrow form at scale 0.86: #1 and #2 57 px over, #7 163 px, #22 526 px (1,068 px wide), reported
  `form-changed` and `scrolls`; today's draws them 735, 735, 729 and 1,262 px wide with no warning. `form-changed`
  also at ten more at 390 and at #22 at 768 (the tall form, turned). With `Testing.fixedText()` #22 at 768 also
  reports an `overlap`: the "starts" line crosses Staff's label (test/UseCase.test.ts).
- r11's audit (`bun bench/audit/audit.ts --out <dir> --corpus usecase`, load 5.1-7.2): 0 overflow, 0 overlap, 0
  contrast under 4.5, 0 lines under 3, Geist 0 overflow, overlap or clipping.
- Laws pass; the corpus law holds on 24.
- Bytes (`bun bench/gates/bytes.ts`, load 7.6): index 35,202 of 38,800, /draw 31,631 of 34,800, /mermaid 47,512 of
  52,300, /model 2,657 of 3,000 (the estimated rows lowered to their measurement plus 10%). The figure adds about
  60 B to each graph type's /draw; the barrel is unchanged (85,016).
- typeDraw through the probe (fixture usecase-docs.json#2, load 7.1-7.2): 0.521 ms (gate 0.66).

### swimlane

- Four modules: model.ts 4, draw.ts 98, index.ts 23, mermaid.ts 18: 143 of the type's 150. The model is flowchart's
  under the identifier `Swimlane`: its top-level groups are the lanes (`groups`, a node's `group`), a group inside a
  lane is a group in it, and a node in no group sits in a band of its own after the lanes. Today's names them `lanes`
  and a node's `lane`; keeping those names would take a reader of its own, about a hundred lines more (the lead kept
  flowchart's).
- Reader: flowchart's grammar under the `swimlane-beta` header (its first pattern, and the first row it writes, take
  the word), so it reads, keeps and reports what flowchart's does.
- Drawing: flowchart's under its own name (`drawingOf("swimlane")` from flowchart's drawing.ts, a module the package
  does not export, the lead's call; 373cf8ae), with lanes from its engines: layered,
  grid and manual each run with lanes. The engine places the flow with the lanes taken out; each lane's parts then
  move across into its band, in the groups' order 8 px apart, keeping their places along the flow and among
  themselves, and the titles take the start of the flow (a column left of rows, a row above columns). The engine
  then runs again with every node pinned where its lane put it and an `Order` across, so it routes the lines and
  places their labels between the nodes' final places. Routing again with the straight router instead
  (internal/place.ts `routeAll`) drew lines through boxes (#10's back edge across "Review request"). A line to a lane
  goes to its first node. No kit change.
- Parity, `bun $S/parity.ts swimlane swimlane`: read 13 of 13, read back equal 13, parts equal to today's 13 (the map
  compares today's `lanes` and `lane` with `groups` and `group`, a lane with no title labelled by its id).
- Width, `bun $S/draw-all.ts swimlane swimlane <out> 390,768,1440`: 39 drawings; seven wider than their room, all at
  390, whose author holds the direction (`LR`, #10 `TB`): #0 and #1 161 px over, #2 512, #8 466, #9 601, #10 127 and
  #12 366, at scale 0.86 in the narrow form, reported `form-changed` and `scrolls`; today's draws them 750, 750,
  1,377, 1,181, 1,595, 640 and 1,016 px wide with no warning. `form-changed` also at #4 to #7 and #11 at 390 (the
  tall form turned, the lanes as columns) and at #2, #8, #9 (turned) and #12 (narrow) at 768.
- r11's audit (`bun bench/audit/audit.ts --out <dir> --corpus swimlane`, load 4.5-5.0): 13 drawings, 0 errors, clean
  at 768 and 1440 and 7 wider at 390 (the scrolls above); 0 contrast under 4.5 and 0 lines under 3 in every scheme;
  0 overflow or overlap in four faces; Geist 0 overflow, overlap or clipping.
- Laws pass (fitSound told that an invisible line draws nothing, as flowchart's test tells it); the corpus law
  holds on 13.
- Bytes (`bun bench/gates/bytes.ts`, load 5.1): index 35,962 of 39,600, /draw 31,999 of 35,200, /mermaid 50,321 of
  52,700 (the family's ceiling, under the measurement plus 10%), /model 3,150 of 3,500.
- typeDraw through the probe (fixture swimlane-docs.json#1, load 4.6): 0.444 ms (gate 0.66).

### agentflow

- Four modules: model.ts 43, draw.ts 69, index.ts 23, mermaid.ts 303: 438 of the type's 490. Steps (a `kind`: task,
  the default, tool, input, decision, refdoc, action or connector; `meta`, the other keys of Mermaid's `@{ ... }` as
  written), flows (an agent: a `parent`, `shared` for Mermaid's `global`, `collapsed`, `meta`) and lines (`from` and
  `to` a step or a flow, a `kind`: sequence, the default, reference or failure; a label; an optional id). A step sits
  in a flow by `flow`.
- Reader: what the module's doc lists. A step is in the first flow to close that names it, the innermost, as
  Mermaid's flowchart does with subgraphs: #9 declares `city` in Coffee Team and names it in Researcher's chain, and
  both readers put it in Researcher. A name a flow has is that flow wherever it was met first; the `global` blocks
  are one flow, `global`, `shared`; `config.agentflow`'s `nodeSpacing` and `rankSpacing` are the layout's spacing,
  and the writer writes them back there. The writer declares every step first and names it in its flow's block
  after, so a read keeps the steps in the order written.
- Drawing: the graph kit's. A step's kind is its shape (a task rounded, a tool a subroutine, an input a
  parallelogram, a decision a diamond, a refdoc a lined document, an action a hexagon, a connector a cylinder); a
  flow is a group; a collapsed flow is one box that counts its steps, the lines to what it hides drawn to it, and
  the steps, flows and lines inside it reported `omitted` (info). A line that follows is solid with an arrow, one
  that reads dotted with no ends, one that fails solid with a cross. No kit change.
- Parity, `bun $S/parity.ts agentflow agentflow`: read 12 of 12, read back equal 12, parts equal to today's 12. On
  purpose, and filled in by the map: today's gives every step a label (its id) and a kind (task) and every flow a
  label, the shared one `global`, a title of "Agent flow", a line's kind as `semantic`, and lists a flow after the
  flows inside it; here what the text leaves out stays out, and flows are in the order opened. Kept here and
  dropped by today's: classes, `style` lines and a line's id; `click` and `linkStyle` are `lossy`.
- Width, `bun $S/draw-all.ts agentflow agentflow <out> 390,768,1440`: 36 drawings, none wider than its room;
  `form-changed` at #3 at 390 (its `LR` turned), and #7 reports what its collapsed flow hides at every width.
- r11's audit (`bun bench/audit/audit.ts --out <dir> --corpus agentflow`, load 7.3-7.5): 12 drawings, 0 errors,
  clean at 390, 768 and 1440; 0 contrast under 4.5 and 0 lines under 3 in every scheme; 0 overflow or overlap in
  four faces; Geist 0 overflow, overlap or clipping.
- Laws pass; the corpus law holds on 12.
- Bytes (`bun $S/entry.ts`, the bytes gate's build, at load 7): index 34,998 of 38,500, /draw 31,229 of 34,400,
  /mermaid 47,160 of 51,900, /model 2,959 of 3,300 (the estimated rows lowered to their measurement plus 10%).
- typeDraw through the probe (fixture agentflow-docs.json#2, load 7.0-7.1): 0.624 to 0.650 ms in three runs (gate
  0.66).

### The step's gate, after merging rewrite 205a441d

- Laws and the corpus law per type: the eight graph test files (the seven and flowchart's), 48 tests, pass.
  Parity with today's reader, `bun $S/parity.ts <type> <type>`, as each section records: state 20 of 22, class 35 of
  38, er 25, requirement 9, usecase 22 of 24, swimlane 13, agentflow 12, each difference one its section lists.
- The state reader, linear (`bun $S/linear.ts`, load 17): flat chains of 112 to 7,612 transitions in 2.5 to 41.8 ms,
  the 1,903-transition text in 15.6 ms (8.2 µs a transition, falling as the chains grow); nested composites 73 to
  2,800 deep in 1.2 to 53.2 ms.
- Widths, `bun $S/draw-all.ts <type> <type> <out> 390,768,1440`: the drawings wider than their room are the ones
  each section records (state 1, er 1, requirement 3, usecase 4, swimlane 7, class and agentflow none; all at 390,
  reported `scrolls`). Rewrite's pipeline now adds `text-floor` (info) to each of those and `moved-label` (info, the
  line labels as numbered notes) to the narrow form's.
- r11's audit on the seven corpora (load 11.8-30.3): 0 errors, 0 lost words, 0 contrast under 4.5 or lines under 3
  in every scheme, 0 overflow or overlap in four faces, Geist 0; wider only at 390, the scrolls above.
- The PURE gate's rules from rewrite (b3dabad1, 09c38027) found module-level calls, spreads, reads and tagged
  templates in five of the readers; 34f2ea1c makes them droppable (requirement 308 of its 310 lines after).
- Lines: the step +2,958 of 3,600, the graphs family 3,513 of 4,820. Pages and bytes: the bytes gate holds (142
  weighed).
- ab for the family, in one run (FRICTION.md, "ab, the graphs family's typeDraw against today's"): every pair under
  1, class's and state's (over 1 by a little before the merge) now 0.599 to 0.903; typeDraw through the probe 0.171
  to 0.488 ms.

## Step 8b: Grid

- The scripts and outputs below are in the lane's scratch folder, `$S`:
  /private/tmp/claude-501/-Users-cjpher-Documents-effect-diagram/3ac98837-bea6-4086-bc6f-dac56a85d932/scratchpad/lane8b.
- Flowchart's engines (38349677, `Step: 7`): layered (the default), stress, grid, tree, manual and rail, as
  plan/API.md declares; Flowchart.test draws one flowchart under each.
- The grid engine (engines/grid.ts, 79 to 337 code lines) is today's Architecture placer ported, as plan/API.md
  declares `Layout.grid`. Every part takes a cell and every group a solid rectangle of cells, laid out innermost
  first and placed in its parent whole. A line whose two ends have sides (`Port` rules) puts its far end, or the
  block holding it, in the next cell that way: facing sides in line, a bend one cell along and one back, like sides
  side by side. `Align` rules join parts the same way and are followed first. A taken place moves the block on, or
  aside to the nearer free place when its line runs straight; a part several placed parts reach through the same
  sides lines up with the middle one. Each joined set, and each part joined to none, is packed in rows about as long
  as they are deep (today's square root of the area). A pin takes the nearest cell when it is free and inside the
  part's own groups only; else it is unmet. Columns are as wide as their widest part and rows as tall as their
  tallest, the same across groups, so `align column` holds across groups as today's does; a group's padding and
  caption take room at its edge columns and rows.
- The composer hands an engine that boxes its groups itself (grid) the whole graph, unless a `Group` rule asks for
  another engine or a gap; then it lays groups out on their own as before.
- `misaligned` (internal/place.ts) takes the parts' sizes and an Align's `at`: start checks tops (or left edges), end
  bottoms, centre middles. Part sizes are clamped to 0..65,536: the drawTotal law drew Infinity when a selector,
  which ignores `role`, picked a Size rule with an unbounded minimum (flowchart did the same before).
- The graph kit (internal/graph.ts, 749 to 795): a group's icon before its caption (`GroupSpec.icon`); on orthogonal
  routes, a line into a part drawn as a figure with words under it (an icon) ends at the figure's side, level with
  its middle, and a restyled route keeps the direction its end handles leave in; a group's caption moves along its
  top edge past the lines that cross it (to the left edge when there is no room after them).
- Bytes: the grid engine alone is 3,777 B gzip (the placeholder was 827; dropping its large-block list and slide
  cache saved 151). The composer named grid in its built-ins and its trusted and whole sets, so every page that
  composes a layout carried it: the toy page went to 38,762 of 36,800 B, mindmap, ishikawa and treeview over their
  rows. Each built-in wrapper now lists itself where it is made (`withGroups(engine, own, as)`), so a page that
  never names grid never loads it: the toy page is 34,922 (762 under the lane's start), mindmap, ishikawa and
  treeview 1,700 under. `Compose.builtins` holds the built-ins the page holds, and swimlane names its three engines
  instead of slicing it. Tests load every module, so nothing changes there; in a page without grid, a `Group` rule
  naming grid falls back to its parent's engine with unknown-engine, which `pick` already reported. The graph types
  that offer grid (Kit.engines: layered, grid, manual) grew 1,800 B, inside their rows.

### architecture

- Four modules: model.ts 49, draw.ts 135, index.ts 26, mermaid.ts 134 (reader and writer): 344 of the type's
  1,210.
- The model: services (label, icon or words, group), junctions, groups (label, icon, parent; acyclic), edges (two
  ends with their sides, label, arrowheads to, from or both, and `{group}` at either end), title, description, layout
  and look. `align row a b c` is an Align rule on axis y at start (a row lines up tops, so the icons sit in line),
  `align column a b` one on axis x (middles); other Align rules go to the front matter.
- The drawing: icons in 48 px squares (database, server, disk, internet, cloud, and a card), named `icon-*` so the
  look's own `cloud` shape does not replace them; an icon the look lacks (`logos:aws-ec2`) is a card, reported
  (unknown-shape, info). A junction is a 10 px dot in the line colour that lines meet at. The sides go to an engine
  as `Port` rules only when it honours Port (grid, layered), so stress and manual do not report them. Forms: grid
  (orthogonal lines), compact (tighter, line labels as notes), narrow (layered, top to bottom, notes). Engines: grid
  (the default), layered, stress, manual.
- Parity, `bun $S/parity.ts architecture architecture`: read 6 of 6, read back equal 6, parts equal to today's 6 of 6.
- Widths, `bun $S/draw-all.ts architecture architecture $S/w-arch 390,768,1440`: 18 drawn, none wider than its room;
  problems: #5's five icon-pack icons, unknown-shape at each width.
- Lines cross no labels: the test samples every line at 97 points against every other part's text, the six
  examples at 390, 768 and 1440; none crosses, and the drawings report no problem but unknown-shape.
- r11's audit, `bun bench/audit/audit.ts --out $S/audit-arch --corpus architecture` (load 15.4): 6 clean at 390, 768
  and 1440, 0 lost words, contrast 0 under (36 texts, 181 lines, least 6.33), 0 overflow or overlap in four faces,
  Geist 0.
- typeDraw, `bun bench/measure.ts --worktree . --probe bench/probes/rewrite.ts --out $S/m-arch.json --only
  typeDraw,firstDraw --types architecture` (load 13.2 to 12.5): 0.343 ms (the gate 0.66, the grid family's 0.33 at
  ratio 2), first call 7.83, warm 0.134; firstDraw bun 61.8 ms, node 163.6 ms. After merging rewrite 8a208388
  (abf292c4, load 10.2 to 9.7): 0.335 ms, first call 7.70, warm 0.111, the module's load 95.6 ms; firstDraw bun 62.7,
  node 162.0.
- extrapolate.py, read-only: step 8f's input with 8a's class and graph kit, 8e's pie and xychart, the graph kit
  3,170 (grid 79 to 337, graph.ts 749 to 795) and architecture at 205 and 132 (complete, no coverage scaling), `uv run
  --no-project python -I research/tools/extrapolate.py research/baseline/baseline.json $S/extrap/measured-8b.json
  $S/extrap/step8b.md $S/extrap/step8b.json` from the plan folder. The grid family's pooled ratios are 0.15 (type)
  and 0.40 (reader); it estimates block at 69 + 502 and c4 at 85 + 463. Types and readers 20,197 lines (band
  11,924-43,055), the package point 34,434 (band 24,309-60,372; simulated P50 35,023 and 35,476, P90 36,395 and
  39,818). The rows are not lowered on it; each is reset by its measurement.

### block

- Four modules: model.ts 40, draw.ts 109, index.ts 26, mermaid.ts 268 (reader and writer): 443 of the type's 1,040.
  The rows and columns are internal/cells.ts (93 lines, in the step's row, not the type's), which c4 shares.
- The model: one ordered collection of cells, `blocks` (a block, a space with `kind: "space"` and no id, or a group
  with `kind: "group"` holding a grid of its own), each with its words, shape (the look's names: `round`, `stadium`,
  `subroutine`, `cylinder`, `circle`, `dbl-circ`, `odd`, `diamond`, `hexagon`, `parallelogram`, `lean-l`, `trap-b`,
  `trap-t`; absent a box), an arrow block's `points`, `span`, a group's `columns`, `parent` (acyclic) and `class`;
  the top grid's `columns`; edges with words, line (solid, dotted, thick), head and tail. Today's model nests items
  in groups; the order of the cells is the grid, so one list with parents keeps it.
- Reading: a block takes its place where a line names it first, unless an edge named it first and a later line
  places it (today's rule); a group without an id is `group-1`, `group-2`, ... in the order written. The header
  `block` is the same word as a group's open line, so the grammar's lines write it `block-beta`. Intended differences
  from today's reader: `&nbsp;` and the other entities are decoded (`&nbsp;&nbsp;&nbsp;` is three spaces), and a
  line with an arrowhead only at its start (`<---`) keeps its ends with a tail, where today's swaps them.
- The drawing: the manual engine (the default) gets each block's cell as a pin and its size when it fills its cell;
  the kit's `draw` takes an `arrange` step that sees the measured parts before layout (internal/graph.ts, 21 lines),
  so the type sizes its cells from what the kit measured (`Cells.arrange`, columns stretched to the group's room).
  Columns are as wide as the widest block's share, rows as tall as their tallest; blocks grow to fill their cells,
  circles, diamonds and arrows keep their size. A group's padding and caption are the composer's, so its box is its
  cell. Arrow blocks are the type's own shapes (a bar on each axis it points on, a head at each end), an upright one
  broader. layered and grid lay the blocks out as a graph. A space is empty cells: the laws are told it is not drawn
  (as flowchart's invisible lines).
- The kit's text on an author's fill takes black where white reads better but under 4.5:1 and black reaches it:
  Mermaid's `#969` fill (white 4.45, black 4.71).
- Parity, `bun $S/parity.ts block block`: read 30 of 30, read back equal 30, parts equal to today's 30 of 30 (the
  map decodes today's `&nbsp;`).
- Widths, `bun $S/draw-all.ts block block $S/w-block 390,768,1440`: the wider ones scroll, reported: #0, #15, #17,
  #22 and #26 at 390, #15 at 768 (a row of four long labels, 127 px over).
- r11's audit, `bun bench/audit/audit.ts --out $S/audit-block --corpus block` (load 26.8): 0 errors, 0 lost words,
  0 overflow or overlap in four faces, Geist 0; wider at 390 the five above, at 768 #15. Contrast: 2 texts of 94
  under 4.5 (#23 and #24 write white text on `#bbf` themselves, 1.8) and 1 line of 15 under 3 (#25's `#333` stroke
  on its `#969` cylinder), as the author wrote them; nothing reports an author's colours (`low-contrast` is not
  raised for them).
- typeDraw, `bun bench/measure.ts --worktree . --probe bench/probes/rewrite.ts --out $S/m3-block.json --only
  typeDraw,firstDraw --types block` at abf292c4 (load 9.7 to 9.1): 0.305 ms (the gate 0.66), first call 8.40, warm
  0.079, the module's load 75.3 ms; firstDraw bun 61.0 ms, node 160.1. Before the merge (f83e66b9, load 9.5): 0.302.

### c4

- Four modules: model.ts 54, draw.ts 97, index.ts 30, mermaid.ts 376 (reader and writer): 557 of the type's 1,060.
- The model: `elements` (person, system, container or component; a `database` or `queue` variant; `external`;
  technology, description, tags, link; the boundary it is in), `boundaries` (enterprise, system, container, node,
  node-left or node-right, absent for a plain `Boundary`; technology, description, tags, link, parent; acyclic),
  `relations` (from and to an element or a boundary, label, technology, description, `way`: up, down, left, right,
  back or both), the `level` (context, the default, container, component, dynamic, deployment), and
  `elementsInRow` and `boundariesInRow` (UpdateLayoutConfig's `c4ShapeInRow` and `c4BoundaryInRow`).
- Reading: each element keyword (Person, System, Container, Component, with Db, Queue and `_Ext`) and each boundary
  keyword (Enterprise_Boundary, System_Boundary, Container_Boundary, Boundary, Node, Deployment_Node, Node_L,
  Node_R) by its places, positional then `$name="value"`; a boundary opens with `{` on its line or the next. Rel,
  BiRel, Rel_U/Up, Rel_D/Down, Rel_L/Left, Rel_R/Right, Rel_Back and RelIndex (its index dropped). A second
  relation between the same two ends changes the first, as Mermaid's `addRel` does. UpdateElementStyle and
  UpdateRelStyle are look rules (fill, text colour, stroke) by part key; what the model has no room for (tags,
  sprites, shapes, legend words, offsets) is said (`lossy`), not dropped silently.
- Intended differences from today's reader, in the parity map ($S/maps.ts): a label of `""` is absent, `<br>` is a
  new line, a plain boundary has no kind, a node's side is its kind (node-left, node-right), BiRel is `way: both`,
  and the row counts are absent where today's holds Mermaid's defaults (4 and 2). The writer writes `Node` as
  `Deployment_Node`, a person's or system's technology as `$techn`, and an empty boundary with a placeholder`UpdateElementStyle(id)` line inside its braces so that it reads back.
- The drawing: an element is a card with its kind in guillemets, its name, its technology in brackets and its
  description; a person or a system in the accent, a container tinted, a component plain, an external one grey; a
  database a cylinder, a queue a tube. A boundary is a frame with its name and technology. The manual engine (the
  default) places each frame's elements in rows (four, or `elementsInRow`), then its boundaries in rows (two, or
  `boundariesInRow`), by `Cells.arrange` (internal/cells.ts, block's, without stretching: columns as wide as their
  widest card, as Mermaid's). The room between cards is the widest line label plus 24 px across and the tallest plus
  32 down (at least 48 and 56), so a line's words sit between the cards it joins. Forms: `rows`, then `column` (one
  to a row), then `notes` (the column with its line labels as numbered notes). Engines: manual, layered, grid.
- The notes form came after the column late: with the column drawing its labels as notes, the default drawing (816
  px) took it, and the rooms at 1440 lost its note numbers (r11's audit counted 66 lost words, all numbers).
- Known: the manual engine draws a line between cards not side by side as a direct curve, so it can cross the cards
  between (Mermaid's and today's do too); the composer reroutes only lines between groups. Not changed here.
- Parity, `bun $S/parity.ts c4 c4`: read 6 of 6, read back equal 6, parts equal to today's 6 of 6.
- Widths, `bun $S/draw-all.ts c4 c4 $S/w-c4 390,768,1440`: 18 drawn, none wider than its room; problems only
  form-changed and moved-label (info).
- r11's audit, `bun bench/audit/audit.ts --out $S/audit-c4 --corpus c4` (load 14.3): 0 errors, 6 clean at 390, 768
  and 1440, 0 lost words, 0 overflow or overlap in four faces, Geist 0. Contrast: 2 texts of 114 under 4.5 and 4
  lines of 49 under 3, all in #0 and #1, whose authors write red text on grey (`UpdateElementStyle(customerA,
  $fontColor="red", $bgColor="grey", $borderColor="red")`, 1.01) and colour their lines; as block's, an author's
  colours are not reported.
- typeDraw, `bun bench/measure.ts --worktree . --probe bench/probes/rewrite.ts --out $S/m3-c4.json --only
  typeDraw,firstDraw --types c4` at abf292c4 (load 9.1 to 8.5): 0.382 ms (the gate 0.66), first call 9.39, warm
  0.121, the module's load 75.5 ms; firstDraw bun 60.9 ms, node 160.4. Before the merge (f83e66b9, load 9.5): 0.373.
- The family against today's: FRICTION.md, "ab, the grid family's typeDraw".

## Step 8c: Order

- The order kit, internal/order.ts (217 code lines): fonts from the type scale, mark builders, straight runs and
  quarter ellipses, problems, author colours as the look's tints, `namer` (a rule's targets, ids or a selector, as
  track names) and `solve` (`Track.solve` with `names` and `em`, each unhonoured or unmet rule a problem with a fix
  that removes it), and the scene a drawing returns. Sequence and gantt hand their rules to it as written.
- Sequence (2,006 of its 2,070 row): every law, the corpus law 38 of 38. Against today's reader
  (`~/Documents/effect-diagram-pinned-main`, normalised from its nested items by the lane's `parity-seq.ts`), 36 of
  38 examples give the same parts; #23 and #24 differ only by intent: a `<br/>` in a message or note is a line
  break (`\n`) in the model, where today's reader keeps the markup.
- Gantt (1,008 of its 1,180 row): every law, the corpus law 11 of 11, and the same parts as today's reader on 11 of
  11 (`parity-gantt.ts`, from its nested sections), with three differences by intent: `config.gantt`'s sizes other
  than `barHeight` and `barGap` (Mermaid's look) are reported lossy rather than kept as options, `accTitle` is the
  title when there is none, and `weekend saturday` is kept when written. `barHeight` becomes a `Size` rule on the
  tasks and `barGap` the row spacing, so they are written back as `layout:`. In the narrow form `compact` does not
  pack rows: each label has the room's width above its own bar.
- L-ticks: gantt's ticks pass through `Scale.ticks` and `Scale.thin`, so a coarser step and an authored tick that
  drops are `thinned-ticks` at severity info (the authored ones at `/tickInterval`); no tick label is cut.
- GitGraph (568 of its 620 row): every law, the corpus law 35 of 35, and the same graph as today's reader on 34 of
  35 (`parity-git.ts`: lanes in order, each commit's branch, id, message, kind, tags and parents, from today's
  `resolve`). #14 differs by intent: a commit id written twice (`Boston`) is a second commit with the same label
  (`id: Boston-2, label: Boston`), where Mermaid's map, and so today's reader, keeps only the later one; a merge
  or cherry-pick by that id names the later, as in Mermaid. The model is flat: `branches` (each starts `from` a
  branch after its first `at` commits, `at` written only where it is not the default) and `commits` in order (a
  merge names the branch it takes in, a cherry-pick the commit it copies). A checkout of a name no branch has is
  the main branch under `mainBranchName`, which front matter gives only after the lines are read. `rotateCommitLabel:
  true` is lossy (labels are drawn level). A commit with no id has no label, where Mermaid draws a random hash.
  The narrow form is a rail, as `git log --graph` prints it: a row per commit, branch names at their tips, and
  `parallelCommits` shares columns in the wide form only.
- The kit gained `titles`: Mermaid's `title`, `accTitle` and `accDescr` lines, for the order types still to come.
- Timeline (254 of its 300 row): every law, the corpus law 14 of 14, and the same parts as today's reader on 14 of
  14 (`parity-timeline.ts`: each period with its section's name and events, the title, the direction). By intent a
  `<br>` is a line break (`\n`) in the model with the spaces around it dropped, and `disableMulticolor` is read
  and not kept: colours are the look's, a section's categorical colour on it and its periods, each period its own
  when there are no sections. The model is flat: `sections` (groups) and `periods` in order, each naming its
  section. Periods are track lines; every period and event box takes one width (the widest words, from 10 em to
  the look's label wrap), so a long event wraps rather than widening its period. The narrow form runs down with a
  section's name across the row before its periods. A section with no periods is `omitted` (the lint) and not
  drawn. The audit (`bun bench/audit/audit.ts --corpus timeline`) is clean at 768 and 1440 and 13 of 14 at 390:
  #3's `Britain.Some` breaks at its full stop (the builtin text's break-after rule), which the audit counts as a
  lost word.
- The kit gained `measurer`, `heading` (the title and the y under it) and `front` (a writer's title, description,
  `config` and the layout less a direction the header holds), shared by gitGraph and timeline.
- Journey (244 of its 320 row): every law, the corpus law 1 of 1, and the same parts as today's reader on 1 of 1
  (`parity-journey.ts`: each task with its section's name, score and actors). The model is flat: `sections` and
  `tasks` in order, each with its score and its actors by name. A task is a card with its actors under its name;
  its score is a chip on a band of five steps (higher across, further right down), the chips joined by one line, a
  chip ringed in the accent from 4 up and in danger from 2 down. Mermaid draws faces and an actor legend; this
  draws the score's number and the actors on each card. A score outside 1 to 5 is drawn at the nearer end and
  linted `wrong-value` with the fix; a section with no tasks is `omitted`. `config.journey`'s sizes are lossy.
- The kit gained the section helpers timeline and journey share: `section` (the `section` line, slug ids),
  `inSection`, `sectioned` (a writer's sections where they start), `brs` and `cleaner` (`<br>` in and out, and
  what Mermaid cannot hold reported lossy), `runs` (neighbouring items in one section) and `unused`.
- Kanban (257 of its 260 row): every law, the corpus law 3 of 3, and the same board as today's reader on 3 of 3
  (`parity-kanban.ts`: columns by name, each card with its column, ticket, assignee and priority). The model is flat:
  `columns` and `cards` in order, each card naming its column. By intent an id used twice is numbered (#2's second
  `id3` is `id3-2`), where today's reader keeps both under one id; a node with no id keeps none (a card) or takes a
  slug of its words (a column, which cards name); `icon`, `shape`, `::icon` and `:::class` are lossy. Every column
  is 12 em (the room's width in the narrow form, down the page); a word wider than a column is broken with a hyphen
  by the text service and reported `wrapped` at the card's name (info). Under `Testing.fixedText()`, which wraps
  only at spaces, nothing is broken, so the test draws with the builtin metrics. The ticket, assignee and priority
  share a line under the words, or take a line each, so a name is not broken at its dot (the audit counted
  `K.Sveidqvist` lost); a stripe at the card's left is danger for a high priority and the accent for a low one.
  The audit is clean at 390, 768 and 1440.
- Event modeling (451 of its 500 row): every law, the corpus law 12 of 12, and the same parts as today's reader on
  13 of 13 (`parity-eventmodeling.ts`: the docs examples and one with a data block, a note, a specification, an
  `entity` line and data types; each frame's kind, entity, reset, sources, block and data, and the blocks, notes,
  specifications and entities). By intent a `title` line is read, which today's reader refuses after the header, and
  a source, a block or a note's frame that names nothing is dropped and reported (`dangling-ref`, a warning) where
  today's keeps it and lints it: they are Part refs, and a model holding a dangling one does not decode. A frame
  number used twice is refused at its line, as today. The model is flat: `frames` keyed by their numbers, `data`
  blocks, and `notes` and `specifications` naming frames. Lanes and arrows are today's (`resolve`): UI and
  automation, command and read model, then events, each group's own lane before one per namespace (`Cart.ItemAdded`)
  in the order met; a frame is fed by the frames it names, or else by the last frame before it in another lane,
  unless it resets. The wide form runs time across and lanes down, each named at its left, a card per frame as wide
  as its words (6 to 12 em) with a stripe in its kind's colour, and notes and specifications as cards in a row under
  the lanes; an arrow runs along the lane it leaves and turns into the card it feeds, or the other way where a card
  stands in that lane, behind the cards. The narrow form runs down, a card per row stepped in by its lane under the
  lanes' names stepped the same way (the audit counted the names lost at 390 until they were drawn); neighbours are
  joined straight and the other arrows run on rails at the left. A source after its frame draws no arrow and is
  `omitted` (a warning), as is a data block no frame shows (info). The audit is clean at 390, 768 and 1440.
- The kit gained `arrow`: a run of straight lines with quarter turns at its corners and the look's arrowhead,
  shared by event modeling's arrows and timeline's arrow of time.

## Design: drag algebra (U-drag-algebra)

- The brief is the user's ruling U-drag-algebra (research/ledger.md): dragology's whole approach comes back, one
  composable algebra over how drop zones and distance are derived, the possible states rendered optimistically
  behind the pointer, and a foundation correct enough that feel is checked with no browser. It supersedes the
  declared Drag's zones read from the scene on screen (`probe`) and its rule against rendering candidates behind
  the pointer (`preview`), and L-board-parity and j1's "never lay out every candidate" in part. This design lane
  (10a) wrote the declarations, the feel laws with a drag fuzzer, and a spike on step 7's flowchart plus nested
  groups: spike/s5-drag-algebra at ee50f9d7 (local, never merged). Step 10 builds it.
- The scripts and outputs below are in the lane's scratch folder, `$S`:
  /private/tmp/claude-501/-Users-cjpher-Documents-effect-diagram/3ac98837-bea6-4086-bc6f-dac56a85d932/scratchpad/lane10a.
  The spike is `$K`: ~/Documents/effect-diagram-spikes/s5-drag-algebra.
- Declarations: `$S/drag-algebra-declarations.diff` against research/synthesis, applied in `$S/synthesis` (both
  type checks clean), with `$S/API.md` regenerated from it (FRICTION.md, "Drag, Board, Part, Diagram and testing").
  - Drag: a spec is plain data. Its leaves are states (`Choice`, keyed): `fixed` (one state, with an optional
    `guess` of its target), `dropTarget` (a state whose zone is a mark in its own render or in the scene on
    screen), `vary` (numbers solved so the grabbed point sits under the pointer). Combinators: `closest` (with
    stickiness), `between` (a blend of its specs' renders), `whenFar` (a background past a gap) and
    `switchToStateAndFollow` (a new drag from a state, mid-drag). Modifiers, the paper's names: `withFloating`,
    `withSnapRadius`, `withChaining`, `onDrop`, `during`. `reach` lists every state a spec reaches, in the
    keyboard's order. `generate` writes the catalog's drags as specs (into, order, move, value, end; every type
    through its catalog), each `fixed` with a guess read from the scene on screen; `Draggable.drag` (a type),
    `Board.Options.drag` (a page) or an agent overrides them with `Override`, and free drawings and widgets write
    theirs from the same primitives. `start` is the engine; its `Session` holds the frame in a `SubscriptionRef`,
    its `frames` as a Stream, and `move`, `drop`, `cancel`.
  - Board: `State.drag` (the drag in progress), `Options.drag` (the page's override); the keyboard walks `reach`.
    Part: `value` on a collection (the field a value drag sets). Diagram: `drag` on a type's members and options.
    testing: `dragFeel(diagram, options)`, the laws below. examples/07-drag-algebra.ts uses all three levels.
- Distance is read from rendered states. A state's target is where its render puts the grabbed point; until the
  render lands the drag uses the state's guess. On a layered flowchart guesses are poor: a state's render puts the grabbed point a median 1,563 px from its guess for a node of a 100-node chain (198 moves), 820 px for a line's end (99 ends) and 376 px for a grouped node's way into another group (9) (`bun
  $S/tools/meetable.ts <nodes> <chain|nested> [node|line]` from `$K`). A move reflows the whole graph, and the
  layered engine leaves many generated moves unmet (a node pulled into a rank its edges forbid renders in place):
  a chain's moves are met by reflowing the whole chain (2 of 198 render the node where it was), while all 10 of a grouped node's moves render it where it was. On the rail guesses are near (into 95 px, moves 24 px; none unmet, 500 nodes in groups). So s1's zones are guesses for the first frames only, as U-drag-algebra says.
- Why the paper's start is quadratic: a dragology draggable is a function from state to SVG, and its drag start
  renders every state the spec reaches in full to know its targets (`dropTarget` renders at construction, `closest`
  compares rendered positions, `vary`'s COBYLA spends about 200 evaluations each rendering). A render costs O(n)
  for n parts and a catalog drag reaches k states with k growing with n (a node of an n-node chain: 2n - 1), so the
  start is O(k·n), quadratic: over 1,500 ms at 512 states in the paper. Here the press renders nothing: it reads
  every guess from the scene on screen in one pass, O(k + marks), and matches the pointer against them (first feedback 0.227 ms at 199 states, 1.023 ms at 999).
  The k·n render work remains but runs behind the pointer, nearest first, one render at a time, each interrupted
  when stale, and the drag uses whatever has landed.
- The engine (internal/drag.ts in the spike, plain; Drag.ts's `start` is its Effect shell):
  - Nothing is drawn on the pointer's path: a frame glides landed targets in, matches the pointer and composes what
    it shows from renders already made (a test holds the count of renders at a move).
  - Behind the pointer one fiber renders the nearest state not yet drawn (by its guess, or by its target once one
    lands), checks it (`Patch.apply` with the type's Schema, before it can be shown), reads its target, keeps its
    scene in a cache of the 32 nearest (every target is kept), and goes on. A render whose state has fallen far
    behind the pointer (more than twice the nearest gap plus 48 px) is interrupted; a drop or an escape interrupts
    the fiber. Effect only where it adds value (U-effect-value): the fiber, interruption, the `SubscriptionRef` and
    its Stream; matching, distance, the solve and the composition are plain (L-plain).
  - No jump when a render lands: its target is adopted at once when the match at the pointer stays the same (the
    state shown, `whenFar`'s branch, the snap), else it glides from its guess at the pointer's pace (a target moves
    at most as far as the pointer has); a state with no guess enters owing 64 px, paid off as the pointer travels;
    a blend's targets only glide and its new weights fade in over 64 px of travel.
  - `closest` keeps the state shown until another is nearer by its stickiness (8 px in the generated drags); two
    zones the pointer is inside tie to the smaller. `whenFar` compares the nearest gap of its subtree with its own.
  - `vary`: Gauss-Newton on `guess`, corrected by the offset the last landed render showed, with a step that
    breaks the constraint cut at its boundary. The spike built this path only; with no `guess` the declared solve
    reads the slope from landed renders (Broyden), which is step 10's.
  - `withFloating` shifts the part's marks so the grabbed point sits at the pointer; `between` blends marks by id
    with inverse-distance weights; a switch re-presses from the state, composing the patches.
  - The drop is the state shown, checked; escape restores the start frame exactly (the same scene object) and
    stops the renders. The drop's settle is the page's: `Motion.between` from the last frame to the drop's render
    (step 9: `Motion.build` is pure over a drawn scene, and a live `interrupt` restarts from the scene on screen
    without the step's velocity; `Motion.spring` where a settle must carry it).
- The generated moves follow the engine that drew the scene (`honors`): a layered engine's places in a rank and
  other ranks (Order, Rank), a free engine's place anywhere (a `vary` over Pin), and the rail's places in reading
  order (Order). Found at 500 nodes in groups, which step 7's fit draws on the rail: the first generator gave the
  rail a Pin it does not honour. Grid pins to a cell, so its moves are a state per free cell: step 10's.
- The feel laws (`dragFeel`, testing/drag.ts in the spike): a seeded fuzzer walks the pointer in steps of at most
  2 px with pauses, aiming at guesses and random points, while renders land in a seeded order at a rate per step;
  each run ends in a drop. The laws:
  - reach: a drop is a state the spec reaches (or a `vary` state), and it passes the check;
  - still: while the pointer pauses nothing moves: the state shown, the grabbed point, the match at the pointer,
    a blend's targets;
  - small: a small move never jumps except across a spec boundary: outside a blend the state shown changes only
    where `whenFar` crosses its gap or where the new state was nearer by the stickiness at decision time; a blend's
    targets move no farther than the pointer;
  - follow: under `vary`, rendering the solved numbers puts the grabbed point within 1 px of the pointer when the
    constraint allows;
  - blend: `between` changes continuously: over 8 sub-steps of a move no eighth holds more than 3/8 of it (plus
    0.5 px); IDW over big reflows is steep (13.4 px per px at most), so a Lipschitz bound is not the law;
  - order: two arrival orders of the same renders, settled, with a clear final point, drop the same state;
  - escape (Drag.test.ts, on the Effect engine): escape gives the start frame back, the same scene, and no render
    lands after it.
    Results at ee50f9d7: every law holds, by `bun spike/feel.ts 40 <seed> <landRate>` on seeds 1-6 with a render landing every step and seeds 1-3 at a tenth of that, over branching(14) and (25), nested(14) and (27), the same two on the rail, a free engine (manual) and a `between` override: 1,800 drops (reach), 89,107 paused frames (still), 501,293 moves (small), 15,285 solves (follow), 71,897 blended moves (blend) and 484 replays (order), no counterexample (`$S/laws/`); test/laws/drag-feel.test.ts (6 tests) and test/Drag.test.ts (3, escape among them) pass with the spike's other tests (193). The fuzzer caught, while the engine was built: `whenFar` reading the sticky winner's
    gap (now its subtree's nearest), the margin check firing inside a blend, a glide that had not finished at a
    drop, an adoption that flipped `whenFar` silently, and an engine that adopted every landed target at once (seen
    only when renders land slowly, so a regime at a tenth of the rate runs too).
- Figures, one sitting at ee50f9d7 on the Apple M5 (load 3.00-3.86, a shared machine), by
  `DRAG_MODEL=<chain|nested> DRAG_NODES=<n> bun bench/measure.ts --worktree . --probe bench/probes/drag-algebra.ts
  --config bench/configs/rewrite.json --only drag|heap --out <file>` and `bun spike/background.ts <nodes>
  <chain|nested> [node|line]` from the spike (`$S/final2/run-final2.sh`, outputs beside it; a first sitting at
  7cbf2f91, `$S/final/`, agrees). A node / a line:
  - 100 nodes (the yardstick's chain): 199 / 100 states; first feedback 0.227 / 0.127 ms (p95 0.194 / 0.115); a
    step 0.0138 / 0.0066 ms; a frame p95 0.0246 / 0.0197 ms, worst 2.55 / 0.05. s1's zones on the same rows: 0.081
    / 0.107 ms, frame p95 0.689 / 0.541; today 8.386 / 25.679 ms.
  - 200 to 500 nodes, a node: 399 to 999 states; first feedback 0.444, 0.579, 0.723, 1.023 ms; frame p95 0.039 to
    0.095 ms. A line at 500: 500 states, 0.447 ms. Groups in groups: 20 / 109 states at 100 nodes, 56 / 545 at 500
    (drawn on the rail), first feedback at most 0.507 ms.
  - Behind the pointer, 100 nodes: a render p50 1.66 / 1.72 ms; every state drawn after 428 / 206 ms of render
    work, the 8 nearest after 362 / 176 (in groups 47 of 126); the longest wait between frames 5.57 / 3.93 ms; one
    drag with every state drawn holds 12,886 / 10,230 kB.
  - Behind, 500 nodes: a render p50 5.7 ms (max 27.1); every state after 6,929 / 3,467 ms, the 8 nearest after
    5,662 / 2,862; the longest wait 28.5 / 29.8 ms (11.7 at 200 nodes, 19.3 at 300); held 115,114 / 80,403 kB. In
    groups, on the rail, a render takes 31.1 ms (p50): the fit tries wide, tall and narrow, plain and tight, before
    the rail, for every candidate (Fit.run tries its forms in order; `previous` reaches only the drawing).
  - Heap, a hundred drags through `Drag.start`: 1,920.3 kB first pass (load 3.58); in three passes in one process
    (`bun $S/tools/heap-passes.ts`) 1,992.1, 470.9 and -11.8 kB, so nothing is kept once warm.
  - Bytes (`bun bench/gates/bytes.ts` in the spike): the ./Drag entry weighs 27,035 B against its 10,800 row (s1
    9,783), since the engine renders through `Diagram.draw` and checks through `Patch.apply`, so the entry holds
    the draw pipeline. On a page, by `bun $S/tools/weigh.ts` over spike/pages: the flowchart draw-only page 41,380
    B, with the full type and a checked patch 49,067, with a drag 57,831: dragging adds 8,764 B to a page that
    draws and checks. The board page row (50,900; s1 46,216) waits for step 10's page; neither row is changed here.
- Budgets (FRICTION.md, three entries citing U-drag-algebra): lines step 10 1,240 -> 3,000 and the package 39,880 ->
  41,640; the drag rows keep their numbers as first feedback and a frame that draws nothing (1 / 2 ms, 0.05, 1 and
  5 ms at 100 nodes), `at500` (2 / 2 ms, 0.1, 1, 16), and `behind`: no frame waits more than 16 ms while states
  render (met at 100 nodes; a target at 500), the 8 nearest drawn within 100 ms of render work (a target), every
  state within 500 ms, one drag holding at most 14,180 kB; heap drags 1,200 -> 2,120.
- Of the 17 page-written drag specs (s1 RESULTS section 6: 10, 23-25, 28-39, 80) the algebra covers 12: 10
  (`Draggable.drag`, `Board.Options.drag`), 24 `fixed`, 25 `vary`, 28 stickiness, 30 `between`, 31 `whenFar`, 32
  `switchToStateAndFollow`, 33 `withFloating`, 34 `withSnapRadius`, 35 `withChaining`, 36 `onDrop`, 37 `during`;
  23 in part (the drag's memory is plain data but holds scenes and the spec's functions); not 29 (`lockPast`), 38
  (a spec as JSON: specs hold functions, and generated ones are rebuilt from the catalog), 39 (extra goals in the
  `vary` solve) and 80 (`trace`, `tree`). Those four would go in MIGRATING.md with a page's own board kind (2).
- Open, the user's call (through the lead):
  - The states near the pointer on a layered drawing: no guess read from the scene foresees a move's reflow. (a)
    Offer on a layered drawing only the moves it meets in place (places in the part's own rank, and ranks its lines
    allow): guesses near exact and a handful of states, but no move to a far rank. (b) Keep every move, and accept
    that a far move's true place is known after about 0.4 s of render work at 100 nodes and seconds at 500. (c) Keep
    them, and treat a move that reflows as unguessed: it enters once drawn, owing 64 px. This lane recommends (a).
  - The four specs the algebra leaves out (29, 38, 39, 80): MIGRATING.md, or step 10 builds them.
  - The harnesses beyond the feel laws' own (TestMotion, TestAgent, random edits, scene snapshots): not built.
- For the lead: from 300 nodes one render is longer than a frame (waits of 19 to 41 ms), so the no-dropped-frame
  target needs finer slices in the layered engine and in Fit's attempts (a Worker would put a platform runtime
  inside the library); a drag holds 115 MB at 500 nodes (each state's checked model is kept after its render lands,
  and 32 scenes); a candidate's render could start at the form on screen.

## Step 10: Drag and Board

- The drag algebra is the design lane's spike written afresh, lint-clean and as declared (Drag.ts on
  internal/drag.ts, the plain engine; internal/dragGen.ts, `generate`; internal/dragStart.ts, `start`'s fiber),
  with what the spike did not build: `vary` with no `guess` (Broyden, from landed renders), the value gesture (a
  collection names its `value` field), grid moves by cell, the keyboard by direction. Generated drags take
  U-recommended's option (a): on a layered drawing only the moves the engine makes in place, so a node of the
  yardstick's chain has none (each would reflow the chain); an author adds re-layout moves through `Options.drag`.
  The yardstick's "move a node" rows therefore measure a drag with only its start state.
- A line's end keeps every reattachment on a layered drawing (100 states at 100 nodes, 500 at 500). Each reflows
  the chain, so its guess is poor and many rendered targets tie: at 100 nodes 41 of 99 lie within 8 px of the 8th
  nearest, at 500 nodes 101. Whether option (a) covers line ends too is the lead's call (the report).
- The levers for the targets, all behind the pointer, none reading zones from the scene on screen or dropping a
  render: the renderer yields after each job and after each check (`Effect.yieldNow`); painting is a slice of its
  own after the layout's (Diagram.draw, one line); a landed state's checked model is let go (a switch or a chain
  keeps it); 8 scenes are kept, not 32 (`StartOptions.keep`). Fit and engines/layered.ts are unchanged: with paint
  and the check yielding, the longest slices left at 500 nodes are Fit's last attempt (about 10 ms) and the check
  (up to 8.7 ms), by `bun $S/slices.ts`. Both go to a follow-up after the core speed lane merges (the lead's call).
- The targets at 100 and 500 nodes (budgets.json `drag.step10` has every figure and command): the first feedback,
  the step and the frames inside their rows at both sizes, and no frame draws. While every state of a line's end
  renders, the longest wait for a frame is 5.18 ms at 100 nodes and 11.68 at 500 (17.87 in a sitting at load 7.3);
  one drag holds 3,150 and 11,731 kB. The 8 states whose rendered targets are nearest are drawn after 82 of 99
  renders at 100 nodes (134.6 ms of render work, against 100) and 410 of 499 at 500, since the engine draws nearest
  by guess and a reflowed chain's guesses are poor; any 8 within 8 px of the 8th nearest, which the pointer cannot
  tell apart, after 16 renders at both sizes (25.5 and 109.9 ms). The user's ruling U-near8-open (option 3, "stick
  with opt 3"): step 10 merges with that miss recorded, a line's end at 134.6 ms (82 of 99 renders) at 100 nodes and
  3,003.4 ms (410 of 499) at 500, and the target keeps its wording, open (`drag.behind.nearReadyMs` 100, kind
  "target"); options 1 (line ends to in-place moves) and 2 (any 8 within 8 px) are not taken, and later work takes
  the target up.
- The heap row (2,120 kB per 100 drags) read 2,030 to 2,208 over eight runs, over it in the four at load 10 and
  above. The probe ran each drag in `runSync`, where the drag's renderer fiber never runs (a forked fiber's first
  task waits for a microtask, and the synchronous run flushes only its own fiber's), so no render landed in those
  readings and each drop went by guesses. The probe now runs each drag on the event loop (the runner waits for a
  drag's promise) and, after each move, until every render has landed: every state is drawn at every drop (5 of 5,
  4 of 4 or 1 of 1), the drops are the same at any load (88 keep the model, 22 add or move an Order rule), and the
  row reads 1,516.6 to 1,781.8 kB over ten runs at load 4.4 to 10.7, under its 2,120 (budgets.json `heap.step10`);
  the old workload read 2,043.8 to 2,097.1 beside three of them. The spread left is the reading's: the runs do the
  same work.
- A pointer step is O(states) by design (the glide, the match, adopting landed targets). It reads each gap once, by
  a square root (Math.hypot cost 10 ns a call); a closest reads its states straight and its winner by a plain loop;
  adopting sorts nothing (the 8 nearest in one pass). On the yardstick's line drag the match fell from 3.4 to 1.5 µs
  a step (`bun $S/stepcost.ts`). The render order is the same either way (bench/behind.ts's `readyRenders`).
- Board (Board.ts declares, internal/board.ts runs): one mailbox fiber takes the inputs in order; edits, restyles,
  undo and redo land through `accept`; a change plays from the scene on screen for 200 ms (a drag's change of branch
  for 120 ms, the held part kept at the pointer) on the Clock, a frame every 16 ms; `reduced` plays
  `Motion.reduced`'s form (internal/motion.ts's `reducedTransition`, so the board bundles no timeline) and
  `animate: false` none. Hover is an input while nothing is held: `State.hover`, and a `Hovered` event once per
  change. The keys walk the parts that move (nodes and groups before lines), Home and End to the ends, stopping
  there; Space or Enter picks up; the arrows go to the next target their way (a `vary` nudged by its step, 8 px where
  it has none, five steps with Shift); Space or Enter drops and Escape cancels.
- A key with nothing held built every part's drag to list the parts that move (an outside audit's find: about 200
  drags a press at 100 nodes, 1,000 at 500). The walk now tests a part when it reaches it, from the selection in the
  key's direction or from an end (Home, End, or a selection that does not move), in the same order and with the
  same stops, and keeps each part's answer per scene; a part's drag reads the scene's boxes once per scene
  (internal/dragGen.ts `boxesOf`). By `bun bench/press.ts <n> <rounds>` (the yardstick chain, each round a fresh
  board), the median press, ArrowDown with nothing selected / ArrowDown with a line selected / ArrowUp with nothing
  selected / End: at 09a65a19, 12.71 / 11.03 / 11.56 / 11.55 ms at 100 nodes (load 1.74) and 251.8 / 228.9 / 244.5 /
  243.0 at 500 (load 1.85); at b3d97973, 3.66 / 0.14 / 0.18 / 0.11 and 41.4 / 0.46 / 0.55 / 0.38 (load 7.35). The
  first is what is left: on a layered chain no node moves, so it passes every node, and a node's drag still reads
  the whole drawing (internal/dragGen.ts: `contextOf` keys every element, `layeredNodes` sorts every sibling), about
  70 µs at 500 nodes; keeping those per scene is the speed pass's.
- A press built its drag twice: `movable` on Down (with the centre's grab), then `Engine.start` past the slop (with
  the pointer's). Down now tests with the pointer's grab (`Engine.grabAt`, as the drag takes it) and hands that drag
  to `Engine.start` while the scene is the press's; Space or Enter does the same. Internal, no declared change.
- `edit` and `restyle` read `base` as Board.ts declares (it was never read): a base newer than the board's version is
  refused with a problem; none, or the version, applies as before; an older one is rebased through the changes
  landed since, kept as many as the history (each path as a position against the document its operation found): a
  path naming a part by its id stays as written, a position on an array shifts past the later adds and removes on
  it, and a path whose target a later change removed is refused, its problem at that path. Two limits, both rare: an
  id-pointer's own inner positions (`/nodes/n3/tags/1`) are kept as written, and a patch's id-pointer operations do
  not move the positions of its later operations. 76 code lines (internal/board.ts), inside step 10's row; Patch's
  API is unchanged.
- `resize(width, sizes)`: a page's measured card sizes become `Size` rules, each card at least as big as drawn. The
  layered engine's graph (internal/graph.ts) ignored `Size`; it now sizes a node's box from the rule before placing
  it (9 lines; not slicing, so the core speed lane should know).
- TestSession (testing/session.ts) drives a board as a hand does, with no Effect UI: each input settles (every input
  handled, the drag's renders landed, a transition waiting for its next frame), and time moves only by `frame` on
  the TestClock. test/Board.test.ts holds the kept features' tests through it: 1, 5, 7, 8, 9, 11, 12, 13, 16, 17,
  41, 42, 44, 47, 51 and 67. Not built, by the lead's call: 52 (the description as HTML for a board allowed
  nothing) and 68 (hidden copies of the cards, to measure) are the views' markup and go to step 12 (68's headless
  half, measured sizes to `Size` rules, is 67); 71 (ways at forks on the rail) is in MIGRATING.md, since step 7's
  rail draws every branch indented under its stop and has no fork to choose at.
- Feature 51 follows the declaration, not today's words: a reader who asks for less motion sees the change's reduced
  form (a cut, or a cross-fade where the part was and where it lands), not the change at once.
- MIGRATING.md: the specs 29, 38, 39 and 80, a page's own board kind (2) and the ways at forks on the rail (71).
- The lead's calls on the risen rows: the board page stays at 67,600 B on the lane, reported to the user, and ab's
  `drag step p95, a line` is accepted at 2.35 (FRICTION.md). Merged with rewrite d9bdffb0 the board page is 77,893 B
  and its row 77,900, with six more bytes rows (FRICTION.md, 2026-12-03): the flowchart's drawing grew in rewrite.
- The merged tree (step 10 with rewrite d9bdffb0, at 3618668b), by the commands in budgets.json `drag.step10`: a
  node / a line at 100 nodes start 0.063 / 0.082 ms, p95 0.042 / 0.072, step 0.0006 / 0.0043, frame p95 0.0052 /
  0.0136, worst 1.34 / 0.041 (load 5.2-5.3); at 500 start 0.146 / 0.319, p95 0.117 / 0.281, step 0.0007 / 0.0175,
  frame p95 0.0147 / 0.0489, worst 0.222 / 0.099 (load 5.3-4.8). Behind (load 4.8-4.2): stretch 3.33 and 12.54 ms,
  the 8 nearest after 121.6 ms (82 of 99 renders) and 3,188.2 (410 of 499), all after 148.7 and 3,922, held 891 and
  11,404 kB (891 in this worktree; scratch copies of the commit read about 3,000, as the lane did alone, 3,150).
  Heap 1,643.5, 1,641.4 and 1,762.7 kB per 100 drags (load 4.2). `bun bench/ab.ts --rounds 5 --only drag
  --report-only`: every pair inside (a line's step p95 1.753 against 2.35, frame p95 5.07 against 150).
- typeDraw on the merged tree (`bun bench/ab.ts --rounds 5 --only typeDraw --report-only`, all 33 types, load 7.3 to
  4.3): 25 of 99 pairs over their limits, all in 16 small types (cynefin, eventmodeling, gantt, info, ishikawa,
  mindmap, packet, radar, railroad, sequence, timeline, treeView, treemap, venn, wardley, xychart); the graph types
  are far inside. In later sittings (load 2.9 to 5.7) rewrite d9bdffb0 alone has 8 over, the merged tree again 18.
  Diagram.draw's yield before paint (step 10's, so a drag's renders paint in a slice of their own) runs on every draw:
  on those 16 types (`--types`, scratch copies of 3618668b with `--a <tree> --a-probe bench/probes/rewrite.ts`), with
  it against without, the median pair is 1.054 warm, 1.042 early calls and 0.962 first call; step 10 whole against
  rewrite alone, 1.091, 1.082 and 1.029. A yield only after a layout that ran past half a slice (`performance.now()`
  against the round's start, 3 lines) measures 1.000, 1.008 and 1.025 against none, and the full run with it has 6
  over, rewrite alone's level. The stretch no longer needs the yield on the merged tree: at 500 nodes 14.89 and 12.53
  ms with it, 13.37 and 14.45 with the cheaper one, 12.57 and 13.56 without (load 4.1-3.0; at 100 nodes 3.50 to 5.58).
  No ab row raised.
- Diagram.draw yields before paint only when the round's prepare and layout ran past half a slice (2 ms; the lead's
  call): the yield on every draw cost small types about 5%, and a big drawing still paints in a slice of its own.
  Against no yield 1.000 / 1.008 / 1.025 (warm / early calls / first call); at 500 nodes waits of 14.45 and 13.37 ms,
  against 12.57 and 13.56 without.
- The yardstick: bench/probes/drag-algebra.ts measures the drag and heap rows; bench/probes/rewrite.ts's drag
  delegates to it, so ab compares the engine that runs; bench/behind.ts (s5's background.ts on the step's engine)
  measures what runs behind the pointer, with `readyRenders` (the renders until the nearest are drawn) beside the
  milliseconds, since the machine's load changes the second and not the first; bench/fixtures/board-page.ts is the
  board page before its view. `$S` is this lane's scratch folder,
  /private/tmp/claude-501/-Users-cjpher-Documents-effect-diagram/3ac98837-bea6-4086-bc6f-dac56a85d932/scratchpad/lane10.

## Test kits: geometry, random edits, TestMotion, scene snapshots (U-recommended)

- Built in lane/test-kits, each kit's lines committed under the step it tests (TestMotion 9, random edits 2, scene
  snapshots 3) with its own row through FRICTION.md. The PLAN calls each kit "a test service plus a driver, as
  Effect's TestClock is"; under U-effect-value only TestMotion is one (the TestClock is its service, `advance` its
  driver). Random edits are an `effect/Arbitrary`, driven by its `sampleEffect` and `checkEffect`, and snapshots a
  plain function: neither has state or time for a service to hold. The lead's call.
- `geometry`, step 2's declared testing name (plan_targets.py puts it in step 2's estimate), is built as declared,
  since TestMotion's mid-animation check needs it; it fits step 2's row as it stood. A name is a mark id first, else
  a part key: a part's key is also its main mark's id, so `nodes/a` is the node's box (and a label inside it checks
  against the box, not against itself), while a part with no mark of its key's id (an xychart row) picks all its
  marks. Outlines are measured as drawn (`Scene.distance`, transforms applied) at points a quarter pixel apart, at
  most 4,096 a mark. `near` a part is the gap between the outlines, 0 where they touch or overlap; `inside` is how
  far any point of the outline lies outside the target's shapes (a box counts as a rect); `apart` is how deep any
  point of either outline lies inside the other's closed shapes (its distance to the rim), so touching shapes are
  apart and a line, having no inside, never overlaps another line. A miss rounds the distance to 0.1 px; a name
  that draws nothing fails "is not drawn"; the counterexample is the part with its expectation.
- `edits(diagram, model, { count })` (default 8): each edit reads four choices from 0 to 255 counted round, as
  today's TestStates.Edit does: its kind (add, remove, move, rename, change, set), a part, a donor's part and a
  place. One model `arbitrary` draws per run is the donor: an add inserts any of its parts under an unused id (its
  own, else `_2`, `_3`, characters `Part.Id` refuses becoming `_`); a change gives a part the fields of a donor part
  of its collection, keeping its id; a set takes one of the model's own fields as the donor has it (absent: gone).
  Documents become patches by `Patch.diff` once the checker's fixes connect their references and `Check.check`
  accepts them; removes and renames are `Patch.remove` and `Patch.rename`. A pick that fails or changes nothing
  tries the next part and donor part, eight times (today: the next list), then the edit is left out, so a run may
  hold fewer than its choices. On 40 runs a type (seed 1): a flowchart, a pie and a sequence each get adds, removes
  and replaces, every edit applying and checking.
- TestMotion (testing/motion.ts, `Testing.TestMotion`): `play(motion, { fps })` forks the motion's frames on the
  scope, a timeline or transition through `Motion.frames` at 60 fps by default (a transition as a timeline of no
  steps), any other stream as it is (a live timeline's `frames`), and yields until the first frame shows (64
  yields at most: a stream that waits shows none yet, and `scene` dies until one does, rather than guess).
  `advance(ms)` is `TestClock.adjust`, which under `TestClock.layer` (what `it.effect` provides) runs each woken
  frame until its fiber sleeps again, so every frame due shows, in order; `ms` has no default, since a default
  frame of 1000 / 60 ms added up drifts off the frames. `frames()` keeps every frame shown, as TestSession does.
- Motion.frames, paced: frame i shows time i·1000/fps (no longer i·(1000/fps), which at 60 fps put the 18th frame
  at 300.00000000000006 ms) and is due at that time rounded to the whole ms, a clock's own grain. A fractional
  sleep becomes whole nanoseconds (Duration), so a frame due at 100 ms after one at 83.33 woke at 100.0000003 and
  `advance(100)` showed the 83 ms frame; whole-ms sleeps land exactly, so at 60 fps every 50 ms shows its own
  frame. What each frame shows, and how many there are, is as before; unpaced frames are untouched. A live
  timeline's frames still sleep 1000/60 ms each, so on the TestClock a live frame can fall a hair after a round
  time: the sequence test checks its live scene between the two ends, not at an exact time.
- `snapshot(scene)` writes what `Svg.write` draws, one line a mark in drawing order, so a test reads its diff by
  id: a header (the type, the size, the fit's scale when it is not 1), each colour token painted with and its light
  and dark values (the canvas always, since its background rect is drawn), then each mark's id, kind, geometry,
  words and paint. Numbers go to 0.1 px (0.01 for widths of strokes, dashes, opacity and transforms): half pixels
  and thirds are common in layouts and sit clear of the rounding's edges, where whole pixels would put every half
  on one. Defaults are written as drawn, so naming one or leaving it unset gives the same text: a fill left unset is
  `none` for shapes and the `text` (words) or `text2` (icons) token when the palette has it; a stroke of `none` is
  none, and a stroke's width shows only with a stroke (1 when unset); opacity 1 and an empty dash are none; a
  corner is no rounder than half the box; weight 400 is the default; line height shows only on words of more than
  one line (as the leading `Svg.write` draws, 1.25 when unset); text widths show, since `Svg.write` draws each line
  to its width with `textLength`. Left out: parts, keys, rows, roles, classes, layers, a mark's label (for screen
  readers), the paint's arrowhead names (the head is a mark of its own), the title and description, the rest of the
  fit report, the look's name, the engine, the layout reports and `points`. Ids stay: they name the lines, and a
  renamed part is a change a test should see. Strings are quoted with `\"`, `\\` and `\n` escaped (the Effect
  language service refuses `JSON.stringify`).

## Follow-up speed pass (lane speed-2)

- A form's `needs` gives the form's exact width and smallest text where it can (kanban's and eventmodeling's wide
  forms: the drawing's own track solve without the cards' heights, the title, and the fonts of the texts drawn),
  not merely a bound, so `fit.tried` reads the same as when the form was laid out. Under layout rules or an authored
  direction down the page it says nothing (0), and the form is laid out as before.
- Railroad keys a track's open end by its two numbers in nested Maps rather than by their text: a Map's keys equate 0
  and -0 as the text does, and every other number keys as its text would.
- The overlap check's crossing test returns at the first parameter off its segment; it computes the same two
  parameters in the same order, so it says the same.

## Step 11: Png, Agent, Cli

- Png: resvg compiled to WASM (`@resvg/resvg-wasm` 2.6.2), read on the first PNG, once per layer (`Effect.cached`),
  through FileSystem and Path; `initWasm` runs once per process (a second layer finds it loaded). A host without the
  optional peer fails only its PNGs (a warning in the verb's answer; the CLI's `--png` exits 1), and a command that
  draws none never loads it: `check` 126 -> 120 ms, `draw --png` 156 -> 154 ms (the median of 15 runs after a warm-up
  of `bun packages/effect-diagram/bin/effect-diagram.ts check` on a three-line flowchart, from dist, eager then lazy,
  load average 26). resvg reads no WOFF2, no font variations and no face without a PostScript name, so bench/fonts.py
  also writes the default face as three static TrueType instances (`Geist ED`, weights 400, 500 and 600, 16.5 kB each,
  packed in `fonts/`), handed to resvg as the default, sans and mono family. It reads no CSS custom properties either:
  each `var(--ed-x)` becomes the value the drawing's palette class gives it. Faces the SVG embeds as TrueType or
  OpenType data URLs are handed over too.
- Png.write lays a full-size rect in the look's canvas colour (the scene's own palette without a look) under the
  drawing; a colour that could leave its attribute is drawn as `#fff`. The scale is 2 by default, and a PNG's longer
  side stays within 8,000 px (re-drawn at a smaller zoom), the most a vision model takes.
- FontFiles reads TrueType and OpenType only (a WOFF or WOFF2 file is a FontError naming it), cmap format 12 else
  4, no kerning; the data URL's MIME type comes from the extension. Families the files do not name measure and
  embed as the bundled default face.
- GraphView: the vertices are the parts of every collection some ref site targets, the edges the parts of every
  collection with ends, their ends resolved through the ref sites' target collections; one graph per model object
  (a WeakMap).
- Agent, reading: a text whose first word names a served type is read as the line form first, then as Mermaid
  through the served codecs; when both fail, the line form's error is the problem if the first word named a type.
  `{type, model}` and `{ref}` name their type. An unknown type is `unsupported`, a lost ref `dangling-ref`.
  Every reader gives the model's JSON form (Mermaid's model is encoded), as patches and refs take it.
- Agent, refs: an LRU of 64 per layer, keyed by the hash (internal/hash) of `[type, the encoded model]`; the CLI's
  refs last one call.
- Agent, edit: one patch, applied whole or refused. `lines` become the patch: each line upserts one part by its key
  (`replace` when the key is known, else an append), and `-key`, `-collection key` or `-a -> b` removes one. A patch
  that leaves errors changes nothing: the answer is the old diagram, `ok: false` and the problems with their fixes.
  `undo` is Patch.invert. The changes name the part an append adds (`added nodes/c`).
- Agent, draw and diff: `widths` keeps its first six; `look` merges over Look.standard; `parts` gives `/collection/id`
  pointers. diff salvages both sides, diffs them by key, and draws them side by side 24 px apart for `png`, as the
  contact sheet does. A PNG or SVG that fails is a warning in `problems`, not a failure.
- Agent, guide by need: each type scores the need's words (three letters or more) found in its `use`, less those in
  its `avoid`, plus 3 for its own name; the best three answer, and none means no diagram (prose or a table).
- Agent, Toolkit: each tool decodes its arguments with the verb's JSON codec, so arguments it refuses are a
  `wrong-value` problem in the verb's own answer (MCP `isError: false`). A tool handler has no requirements of its
  own, so `toolkitLayer` captures the context it is built in (types, fonts, rasterizer) and runs each verb in it.
- Agent, MCP: protocols 2025-11-25, 2025-06-18, 2025-03-26 and 2024-11-05 (not the stateless 2026-07-28). draw and
  diff answer with an image block (the PNG) and a text block with the rest of the answer as JSON; the other tools
  with McpServer's default (structured content and its text).
- Agent, Schemas: an optional field carries its description on the optional (`about(opt(X), d)`), so a tool's JSON
  Schema shows it at the property, beside `anyOf [X, null]`; a model's `null` decodes as absent.
- Cli: a verb's `Input` fields are positional file arguments; its other fields are flags read off the Schema AST:
  strings, numbers and literal unions (`choice`) as they are, anything else `json`: inline JSON, a list of numbers
  (`300,600`), else a file's path. A JSON file is `{type, model}`, or a model of `--type`, else of the served type
  it fits with the fewest errors; other text is Mermaid or the line form, told apart as the verbs do.
- Cli, output: the answer is printed as JSON, without `png` (it goes to `--png`'s file) and without `svg` when
  `--svg` wrote it. `check --fix` and `edit --write` write the diagram back in the file's own form: JSON as given
  (bare or `{type, model}`), the line form, or Mermaid through Mermaid.write (refused when Mermaid cannot hold it).
  A check with errors exits 1, unless `--fix` wrote the salvaged diagram; a refused edit exits 1 and writes nothing.
  A `--png` or `--svg` that was not drawn exits 1, the answer's warning saying why.
  `types` lists the served types and `--skill <dir>` writes the Agent Skill.
- bin: `bin/effect-diagram.ts`, run by bun (`#!/usr/bin/env bun`; package.json `bin` names the TypeScript file),
  provides BunServices, Text.layerTables over layerFontsBuiltin (the Geist subset measured and embedded in its SVG
  files and PNGs, DECISIONS 2), Png.layerWasm and every type's Mermaid codec (bin/types.ts, 23 today: a type that
  lands adds its line). `--devtools[=url]` is taken off argv by the bin, which adds DevTools.layer (the global
  WebSocket, ws://localhost:34437 by default); the root command's description names it, as it is not a parsed flag.
  The package publishes the bin's two modules, not its tsconfig.
- package.json: `@effect/platform-bun` ~4.2.0 and `@resvg/resvg-wasm` ^2.6.2 are optional peer dependencies (the
  bins need them; a page or a library user does not), and root devDependencies for the tests.
- Agent, moves: the part is an id-pointer (Part.fromPointer, either form), a part key, or a bare id matched against
  the drawn scene's parts; none is `dangling-ref`. A line (a part whose collection has ends) is pressed at each end,
  as the board grabs it there (`Engine.grabAt` at the end's point), and the answer is both ends' states, whose keys and
  labels name the end (`end:from:nodes/b`, "Connect a->b from Mid"); any other part is pressed at its centre, as the
  board tests whether a part moves. Each press is the engine's spec (internal/dragStart.ts `specFor`, the type's drags
  over the generated ones, no page drags) on the salvaged model and its scene, and its states by `Core.reach`, each as
  its key, label and patch (the start, where a drop changes nothing, is not among them); a state reached from both
  ends is listed once. MCP serves `moves` when asked (`--verbs`).
- Cli: a field the Schema requires is a flag the command requires (`moves --part`); the others stay optional.
- testing.TestAgent (U-recommended): `verbs` is an RpcTest client made in the caller's scope and served by the
  handlers in context, so it shares their Refs; `look` puts the board's model there (encoded by the diagram's
  Schema) and answers its ref and version; `propose` sends a patch through `Board.edit` as `agent:<name>` (`test` by
  default) against the version last looked at, settles the session, and answers `ok`, the board's version and the
  problems (a page's refusal is the board's own `wrong-value`, "the page refused the change"). It is its own entry,
  `effect-diagram/testing/agent` (the lead's call), so the testing barrel does not load the verbs; the entry weighs
  5,201 B (the verbs' Schemas and Refs; the handlers come from the test's context).
- Diagram.Types and Diagram.types are defined in internal/served.ts and re-exported: Bun keeps an external import a
  module makes in every bundle that includes the module, so Diagram's own imports of Context and Layer cost every
  drawing page (FRICTION.md, bytes ./types/requirement/model).
- Decision for the lead: whether `bunx effect-diagram` should work with nothing else installed (the user's call is
  open; the lead's default, optional peers, stands). Optional peers are not installed with the package, so today the
  CLI needs `bun add effect-diagram @effect/platform-bun @resvg/resvg-wasm`; as dependencies they would come with
  every library install (resvg's WASM is 2.5 MB).

## Step 12: UI

- ui/BoardView.ts holds DiagramView, Responsive, BoardView and Figure as declared, with BoardView's `build`,
  `cards` and `copy` options (FRICTION.md); ui/testing.ts holds TestBoard. The kept features' tests:
  test/ui/BoardView.test.ts (15, through TestBoard, no DOM) has 20, 21 and 59, 53 and 54, 56, 57, 58 and 77, 62, 65,
  68's sizes, 75 and 78, and the gate's drive (a kanban card pressed, dragged to Done, Escape); test/ui/server.test.ts
  (9, happy-dom) has the server render and hydration, 52, 61 and 68's copies, 64, 74, Responsive and Figure.
- Hydration: the session rides in BoardView's props through `Schema.declare`, and the board component's model is a
  change counter with the zoom, the pan, the walk and the words said. The state shipped is 128 B for a flowchart of
  12 or 100 nodes, with a width or none (`HtmlServer.serializeState` of `renderToHtml`'s state, a scratch script);
  the tests hold it under 400 B through `ssr`, which adopts `/Page/DiagramBoard[]` and finds no `<script`.
- Every form: given no width, the server writes each form of `Diagram.responsive` (320 to 1440 px) under container
  queries in the board's own box (`container-type: inline-size`). The view draws them itself through the board's
  registry (`viewOf(board).drawing`: the type, the model, the look and the text metrics the session measures with),
  kept per look and model, so ./Board carries no forms code. The live board's first measure takes the form for its
  box at once, with no transition (TestBoard: `resize(400)` shows one frame, the next frame none).
- Server and browser measure with `Text.layerBuiltin` (the board page fixture and the tests). Figure, which takes no
  layer as declared, draws with `Text.metricsBuiltin` itself, so a page's own font tables do not reach it.
- Paints stay inline (s1 F7): a token is `style="fill:var(--ed-accent, light-dark(#l, #d))"` on its mark and a literal
  colour an attribute. Checked in Chrome 158.0.8127.89 (puppeteer-core, `$S/f7/run.ts`): a `<style>` inside the
  `svg` hydrates there (adopted, nothing replaced, the markers gone, the rule applied), so the browser does not force
  inline paints; happy-dom 21.0.4 under `ssr` still fails it ("Server rendering and hydration disagree") and the
  inline form hydrates in both. Kept inline so the hydration tests run; classes would shorten a big board's HTML (the
  lead's call; upstream list below).
- Press plates (20): in the board's press (internal/board.ts `pressedAt`), after `Scene.hit` misses: a mark under 24
  CSS px either way is pressed within 24 px about its middle, an open line within 12 px of its curve; a side of 24 px
  or more gets no margin. `Scene.hit` stays exact, as declared. The plate is 24 px at the fit's scale, so zoomed in it
  grows with the drawing.
- Zoom and pan (21, 59): the view's own placement, a transform on `g.ed-plane`, scale 1 to 8, off unless `zoom`.
  Ctrl or Cmd with the wheel zooms about the pointer, by e^(-deltaY/200) a wheel event; two pointers pinch, the second
  cancelling the first's press; `+` or `=` zooms 1.25 about the middle, `0` resets; dragging the ground pans, the
  offset held within [room/4 - room·scale, 0.75·room], so a quarter of the room always shows the drawing. A board
  without `zoom` passes those keys and the ground to the session.
- The brief's zoom hands in TestBoard: `wheel(at, deltaY)` and `pinch(at, by)` answer the gesture mount with the
  `Zoomed` message it sends once it has turned the browser's wheel or two pointers into a factor at a point of the
  drawing's box; `zoomKey("+" | "0")` fires the key at the board's box. Effect UI has no wheel event, so the mount
  listens on its element (`passive: false`, only with Ctrl or Cmd, so a plain wheel scrolls the page).
- Pin (53, 54, 76) is `Board.Options.pin`, off by default (FRICTION.md): a press on any part pins it as the
  selection, a second press, Escape or the ground lets it go, and a part that moves selects and drags as before.
  Told by the state and in words: a selection, pinned or walked to with the keys, marks its part `data-state=
  "selected"` and fades every mark not tied to it to 0.2 (not during a drag); the live region says "Draw, pinned."
  and "Draw, unpinned.". Tied: the part's own marks, its lines and their other ends, the lanes and groups holding it,
  marks naming it among their `parts`.
- Builds (56, 57, 58, 77): `build: { order, step, hold }` plays `Motion.build` on the board's scene with a hold of
  `hold` ms after each reveal from the second on, frame by frame on `HtmlSubscription.onAnimationFrame` while it
  walks; a press or a key ends it. Today's `Board.next` (57) is not a session command here: the walk is the view's.
- Cards (61, 68): `cards(part, h)` is generic in its message, so a card holds no handler that reaches the board; the
  overlay (`.ed-cards`, `pointer-events: none`) places each card over its part in percentages of the drawing, and
  `.ed-measure` (`aria-hidden`, `inert`) holds a copy of each at its part's drawn width, whose sizes the
  ResizeObserver sends with the width into `Board.resize`.
- Draggable markup (62): a draggable mark has `data-drag`, `cursor: grab` (`grabbing` while held) and
  `touch-action: none`, and only those marks do; the box takes `user-select: none` during a drag, the held part's
  marks `data-state="dragging"`. No `aria-roledescription` on marks, which take no focus: the box is
  `role="application"` with `aria-roledescription="diagram board"`, and the live region says what is selected and
  held.
- 65, copy as an image, through `Png`: Png reached rewrite while the lane ran, and rewrite (41628b88) is merged into
  the lane (237a3a2e) as the lead asked. BoardView's `copy` option is the page's PNG maker, such as `Png.write` with
  its `Rasterizer` and `Text.Fonts` provided, so a page that never copies loads no rasterizer (Png has no page
  rasterizer yet: only resvg in WASM, for the bins). Control or Command with C on the board starts the clipboard's
  write inside the key's listener, while it has the user's activation, with the image as a promise the PNG settles,
  at the screen's scale (`devicePixelRatio`, else 2), in the scheme shown (`auto` and `attribute` read
  `prefers-color-scheme`), on the board's look's canvas; the live region says "Picture copied." or why not. With
  Control or Command any other key is left to the browser. The test copies through `Png.write` with resvg in WASM
  (test/host.ts) onto a stubbed clipboard and reads the PNG back: 2x the drawing.
- 74: today's `Board.create(figure)` is `Board.make(diagram)(model)` on server and browser, presented by
  `BoardView(h, board)`; server.test.ts and the board page fixture make their boards so.
- 75 and 78, TestBoard's `cost()`: the draws, frames and states since the last action, from the session's counters
  (`Live.cost`: internal/board.ts's draws, dragStart's renders through its `drew` hook, `Core.reach` at a press) and
  TestSession's frames. 75: a page's edit plays frame by frame; 78: a press on a 100-node flowchart costs no draw and
  no frame.
- The r11 audit on DiagramView's server output, in Chrome 158 (`bun bench/audit/audit.ts --out $S/audit/view --inputs
  $S/audit/inputs --probe $S/audit/ui-probe.ts`, 23 inputs, 12 types in two sizes), against the same run on
  `Svg.write` (`--out $S/audit/svg`): the same on every count (clean at 390 px 21, lost words at 390 px 15, clean at
  768 and 1440 px 23, text under 4.5:1 none, lines under 3:1 34 of 145, faces 0); the view's lowest text contrast is
  7.06 against 5.19, its paints following the scheme.
- bench/probes/rewrite.ts `boardHtml` had never run on rewrite (no ./ui before this step). Its page now has a model
  Schema (`Schema.Null`; Effect UI's server serializer fails on a component without one) and it provides
  `Text.metricsBuiltin`, which `Board.make` needs as declared. firstBoard by `bun bench/measure.ts --worktree <lane>
  --probe bench/probes/rewrite.ts --only firstBoard` at f4cacd6b, merged with rewrite 41628b88 (load 5.0 to 5.2):
  bun 104.9 ms net, node 245.3, against 140 and 340 (at 4f2b9c4b, before the merge: 106.2 and 279.4, load 2.5).
- Upstream, for the user to file (none filed): Effect UI has no wheel event (the mount listens itself); an element
  takes one `onMount`, so the gestures and the ResizeObserver share one mount (s1 F6; a ResizeObserver subscription
  in `HtmlSubscription` would split them); happy-dom 21.0.4 fails Effect UI's hydration of a `<style>` inside an
  `svg` that Chrome 158 hydrates (s1 F7); Effect UI's server render of a component with no model Schema fails inside
  `stateCodecOf` ("schema.ast" undefined) instead of naming the missing Schema.
- `$S` is this lane's scratch folder,
  /private/tmp/claude-501/-Users-cjpher-Documents-effect-diagram/3ac98837-bea6-4086-bc6f-dac56a85d932/scratchpad/lane12.
- The lead's calls at the merge (61dd384d), on the lane's five. The `./ui` and board page raises stand as FRICTION.md
  records them: the 4,700 was s1's view of one form with no Figure, and the declared `Figure` draws, so the entry
  carries a drawing pipeline. The lines row 980 stands: feature 65 came with the step 11 merge, after the row was set.
  `copy` stays the page's PNG maker, so a page loads a rasterizer only if it copies. Paints stay inline while
  happy-dom fails a `<style>` inside an `svg`; classes would shorten a big board's HTML (a flowchart of 100 nodes
  ships 85,040 characters of HTML at 640 px and 166,433 given no width, every form; its state 128 B in all four
  cases, 12 nodes too: the lead's scratch script over `renderToHtml` and `HtmlServer.serializeState`). The fix to
  bench/probes/rewrite.ts's `boardHtml` stands.
- The lead's change at the merge: `TestBoard.copy` is an Effect, not a function returning one, as `TestAgent.look`
  is (Effect's language service, lazyEffect).
- The press plates grow with the view's zoom (the lane's note above): in the drawing's units they stay as unzoomed,
  so they cover the same share of the ground at every zoom, and the ground pans as well zoomed in as out.

## The install (lane install, U-aligned)

- The user's ruling U-aligned (2026-12-03): `@effect/platform-bun` is a regular dependency, `~4.2.0` (the range of the
  `effect` peer, so a 4.2 install never pulls a platform-bun that wants 4.3); `@resvg/resvg-wasm` stays an optional
  peer. Checked against Effect's convention and the industry's, by `bun pm view` on 2026-12-03: `@effect/docgen`
  4.2.0, Effect's own command-line tool, lists its runtime `@effect/platform-node` (`^4.2.0`) under `dependencies`;
  Vite lists the engines every build needs (rolldown, postcss, lightningcss) under `dependencies` and the ones only
  some projects use (sass, less, stylus, terser, esbuild) as optional peers, as resvg is here (only PNGs need it).
- Png: when resvg does not load, `layerWasm`'s error names the package and the command: "PNGs need
  @resvg/resvg-wasm, an optional peer dependency that did not load (<cause>): install it beside effect-diagram, as
  `bun add @resvg/resvg-wasm`". Resolving its WASM file is inside the same error now (it threw outside any Effect
  before). test/PngMissing.test.ts mocks the package away.
- check-packed runs the installed bin in its consumer, which holds only the tarball and `effect` (a bare `bunx`):
  `types` must list 33 types and `draw --png` must exit 1 naming `bun add @resvg/resvg-wasm`. Planted once with the
  old manifest (platform-bun an optional peer): both checks fail with "Cannot find module
  '@effect/platform-bun/BunRuntime'", the crash the ruling names.
- bin/types.ts served 23 types: the graph and grid families (agentflow, architecture, block, c4, class, er,
  requirement, state, swimlane, usecase) landed after step 11 wrote the list, and no lane added their lines. The bin
  and the MCP server now serve all 33; test/Bin.test.ts holds the list to the type folders. `class` is imported as
  `classDiagram`, a reserved word.

## Step 13: Docs

- The app: apps/docs, a private workspace (`apps/*`), on the public API only; oxlint fails an import of
  `effect-diagram/internal/*` or of the package's files there (a scratch file with one, removed, showed it failing).
  `bun run docs:build` prerenders 79 pages with `HtmlServer.renderToHtml` (43 sheets, 33 type pages, the plain guide,
  the gallery, the playground), each with its `.md` twin, plus `/llms.txt`, in about 1 s. `bun apps/docs/src/serve.ts`
  serves dist as a static host would; nothing is deployed.
- The examples: 43, each a file under apps/docs/examples whose default export is `Example.make` (its metadata a
  Schema value the gallery, the search and the tests read): the level-1 one-liner of each of the 33 types, with
  catalog §A's six flowchart and six sequence rows (their one-liners among them). Every one is a catalog row. Own rows
  draw this repository's facts, which `bun apps/docs/scripts/facts.ts` writes to examples/data with the commit it
  read (7501d5c2, rewrite with lane/install); the sheet shows a data file's first 40 lines and serves it whole at
  `/data/<file>`. Two declare a problem they mean to show (`problems: ["overlap"]`): the quadrant, whose point labels
  meet the quadrant names at 390 px, and Effect's own module graph.
- The snapshot form: `Testing.snapshot(scene)`'s text, one file per example per width
  (apps/docs/test/snapshots/<id>.<width>.txt, 86 files, 704 KB), written with `toMatchFileSnapshot`. The text lists
  each colour token in light and in dark before the marks, so one file covers both schemes; beside it each scheme's
  `Svg.write` must paint that scheme's canvas and hold no script. Not SVG files: 172 of them would carry ids and
  classes that churn, where the snapshot is the library's own stable form (the U-recommended test kits).
- What each example test asserts: it reads; reading, salvage and drawing at 390 and 1440 px raise exactly its
  declared `problems` (errors and warnings; `info` such as `form-changed` is the narrow form at work); its two
  snapshots match. The set: every type has a level-1 example, flowchart and sequence six each, 43 in all, no example
  declares `scrolls` (so each re-forms at 390 px), and data comes only from committed files. The docs project has 248
  tests: the examples' 132, the plain guide's 7 (its files run, and its prose matches what they return: the path
  `/edges/write->chek/to`, the fix "retargets chek to check, the nearest id", salvage's one `remove`, the custom
  type's `dangling-ref`), 104 over the page documents (each decodes, also from its JSON; every anchor is on the
  rendered page, no id is used twice, and no script; the `.md` twin holds its headings and code; a sheet's SVG has no
  script and links its type and guide, a dragging example leaves its board's place) and the search's 5.
- What a page's bytes are: its HTML, assets/site.css and the closure of its entry scripts over their static imports,
  each gzipped at level 6 and summed (bench/lib/docs.ts reads apps/docs/dist/pages.json and weighs the files
  itself). Fonts and thumbnails, which load after the page, aren't counted. Rows in bench/budgets.json `docs.pages`,
  first measurement plus 10% rounded up to 100 B, at 2a3150dc: sheets 4,992 to 22,428 B (median 7,256), the two board
  sheets 197,115 and 198,722; the guide 10,516; type pages 189,196 to 232,710 (median 207,886); the gallery 158,949;
  the playground 462,745 (all 33 types).
- The island cost: Effect UI's runtime is 99.6 KB gzip before any component, so a page that hydrates anything weighs
  about 100 KB more than one that doesn't. The copy buttons were islands and cost every sheet that; a sheet's text is
  now a `pre` that selects whole on a click, with a Download link (`/e/<id>.<ext>`), and sheets weigh 5 to 22 KB. A
  Copy button would need that island or a script outside Effect UI: the lead's call.
- Islands, the lead's call: the brief's list is the playground, a room slider and boards; the gallery's search
  hydrates too (Effect UI being the only presenter, a static site has no other way to search as you type). Its page
  is 158,949 B. A plain-DOM filter over the server's cards would be a few KB, outside Effect UI.
- A type page's room renders the type's one-liner with Responsive at a width the slider sets, so it ships the type's
  drawing code (the room-<type> entry). Drawing every form at build time and shipping only the scenes would leave the
  type's code out; not done (a budget falls freely).
- The playground: Effect UI's hydration empties a server-rendered textarea (upstream, below). Play.ts serves the text
  with a newline after it, which the browser's first render takes away, so the value differs and is written; checked
  in Chrome by typing (the URL, the drawing and the problems follow).
- The playground reads a text whose first word is both a Mermaid keyword and a type key as Mermaid when it reads as
  Mermaid, as the line form when it reads only as that, and as Mermaid when it reads as neither, so a broken Mermaid
  text gets Mermaid's problems, not the line form's.
- A type's page draws its one-liner: its first level-1 example in the catalog's order, which is the author's. Every
  sheet links its type page and its guide: the one it names (`guide`), else the plain guide, the only one so far.
- Planned rows (the gallery's dashed cards) keep the catalog's sources; own rows say "The library's own repository",
  as their paths are main's, which the rewrite moved.
- Fonts: the docs vendor the library's Geist (geist-sub, `font-display: block`, the drawings' face, and geist-latin
  for the prose); the display face is the system serif, Fraunces not being vendored. Thumbnails are the sheet's SVG
  at 390 px in an `img`, which can't reach the page's fonts: they draw in the system sans.
- The favicon is an inline SVG, so no page asks for /favicon.ico.
- dprint skips apps/docs/examples/data and apps/docs/src/catalog.json, the generated data, as it skips
  bench/fixtures.
- Anchors: a drawing's marks carry `data-mark`; five types name some marks apart from their part (FRICTION.md), so
  `marksOf` (draw.ts) maps a part to its marks from the scene, and the pages test finds every anchor's marks that way.
- Where lane/exports would help a page: `Diagram.scenes` would let the playground draw every form, as a sheet does,
  instead of one at its column; `describe` would give each thumbnail an alt text that says what it draws; the
  network prefixes would key the playground's parts; `testing.layoutHonest` would join each example's test.
- The render audit (r11): `bun bench/audit/audit.ts --out $S/audit --inputs $S/audit-inputs`, the 43 examples as
  Mermaid (a data example written back with `Mermaid.write`), Chrome 158, at fd5e7750: 43 drawings, 0 errors, 473
  page runs. Clean at 390 px 37 of 43, at 768 and 1440 all 43; none wider than its room and no text under 11 px at
  any width. Words lost at 390 against the plain drawing, 55 in six: the packet's 37 (drawn in its list form, which
  has no bit numbers), gantt's 6 (thinned ticks), the treemap's 6 (below), the WebAuthn sequence's 4 and the
  sankey's 1 (long words wrapped inside, which the audit counts as lost), the pie's 1 (a share moved to the legend).
  Contrast, the same in each of light, dark, a light page on a dark OS, explicit dark, dark auto and auto on a dark
  OS: text under 4.5:1, 0 of 798 (the least 5.19); lines under 3:1, 26 of 619 (gantt's 8 grid lines, the xychart's
  7, the radar's 5, the Wardley map's 3, the pie's 2, the module graph's 1). With Verdana, Arial, system-ui and Times
  forced, no label overflows its shape and none overlaps; with Geist, nothing overflows, overlaps or is clipped.
- Findings for the lead, from drawing real data at 390 px: a quadrant's point labels meet the quadrant names (the
  library reports `overlap`); an architecture of a dozen services with dense imports overlaps; a requirement diagram
  of two or more requirements scrolls; a block diagram of three columns with a nested block scrolls. The examples
  draw what fits: one requirement and two elements, two columns, a star of imports. A treemap at 390 px draws small
  cells without their labels and reports nothing (treemap-src-by-folder: `testing`, 1,229 lines, and `Wardley`,
  1,040, labelled at 1440; only `omitted` for `fonts`, at both widths). The type pages can't list a type's own
  codes, and a page can't find a part's marks in five types (FRICTION.md, both).
- Upstream, for the user to file (none filed): Effect UI's hydration empties a server-rendered `<textarea>` whose
  view gives `.value(text)` equal to the served text. The host skips the write as a no-op (the field shows the text),
  then hydration removes the served text node, and since the value was never set, the field's value follows its now
  empty content (Chrome 158, effect 4.2.0: HtmlHydrate's `complete` after `made`).
- `$S` is this lane's scratch folder, /private/tmp/claude-501/s/371415631647/scratchpad/lane13.
- The lead's calls at the merge (68a3bd97), on the lane's five. The gallery's search stays an Effect UI island: a
  plain-DOM filter would be a second presenter; the docs-weight lane makes it hydrate on first use, so a first load
  doesn't carry it. A sheet's copy stays the pre that selects whole on one click plus a Download link: a button
  would put the 100 KB island on every sheet. A type's own codes: taken, built in lane/exports (`Diagram.codes`,
  `Problem.TypeCodeInfo`, and a law that a type raises only the 31 and its own). `data-part` on every element:
  declined for now, since `Scene.ofPart` maps a part to its marks, the docs resolve anchors from the scene at build
  time, and the attribute would add bytes to every SVG the library writes for one consumer. The findings at 390 px go
  to the example lanes that own the families: the treemap's silent loss (8d), requirement and block scrolling and the
  dense architecture (8a, 8b), the quadrant's labels (8e). The type pages' and /play's weight go to the docs-weight
  lane (forms built at build time; a type's code loaded when the text names it).
- The lead's change at the merge: vitest's testTimeout from 30 s to 120 s (vitest.config.ts). The law tests take
  about 5 s on a quiet Mac (Sequence's 4.9 s alone) and passed 30 s on the shared one: Sequence's at load 14.7 in this
  lane's run, State's, UseCase's and XyChart's at load 34 to 46 in lane migrating's first plant run. A timeout only
  guards against a hang; how fast a draw is belongs to the bench's rows.

## Release preparation (lane migrating)

### The one run: bench/release.ts

- `bun bench/release.ts [--only <stage,...>] [--skip <stage,...>] [--dry-run] [--budgets <file>] [--quick]` runs
  the stages ready, plant, yardstick, drag, behind, ab, audit and hydration, each through its existing script
  (bench/ready.ts, plant.ts, measure.ts, behind.ts, ab.ts, audit/audit.ts, hydration.ts), and writes
  `bench/runs/release-<time>.json` and `.md` with each stage's rows, figures and commands, the commit, the load and
  the power source. It exits 1 when a stage fails. `--budgets` judges against a scratch copy of budgets.json (only the
  rows this script judges move; ready and its gates read the repository's).
- How a row is judged (the plan's rule): a time row whose kind is measured or estimated passes at its row's `ratio`
  (2 where it names none) times its quiet figure; a frame's limit (drag's worst frame, behind's stretch) and the kB,
  byte, count and ratio rows pass at their figure; a `target` row passes at its figure, and a miss is open, listed but
  not failed (hot draw and boardFirstHtml, behind's 8 nearest by U-near8-open, the stretch at 500 nodes). A row no
  script measures is unheld and listed: heap's diagrams and measures (the drag-algebra probe measures drags only),
  the steady second-pass rows (the yardstick has no second pass) and `types` (no script times tsc). The rest of
  budgets.json is held inside the stages' own scripts: bytes (with `docs.pages`, each docs page, since the docs lane)
  and lines by ready's gates, corpus by its laws, the looks row's lookAudit, class collisions and duplicate ids by its
  tests (Look.test.ts, Svg.test.ts), `ab` by ab.ts.
- typeDraw rows: each type's call median (calls 7 to 36) against its own quiet figure, else its family's (the
  families of budgets.json `typeDraw.families`).
- The audit stage writes all 522 corpus inputs as .mmd files and runs bench/audit/audit.ts over them in Chrome at
  390, 768 and 1440 px. Width: a drawing with words lost at a width where it reports none of `omitted`, `overflow`,
  `moved-label`, `thinned-ticks`, `form-changed` or `lossy` is a silent loss; wider than its room with no `scrolls`
  is unsaid; natural text under 12 px fails; clean at 390 is held against the `clean390AtLeast` rows as the next
  section says.
  Looks: texts under 4.5:1 and lines under 3:1 at 1440 px in each run (light, dark, mismatch, dark explicit, dark
  auto, mismatch auto), gridlines exempt (their paint class names the grid), and a pair in a drawing that reports
  `low-contrast` is not silent. Texts are measured rows; lines are a target by the looks row's own kind ("a target
  for lines"), so a line miss is open: the harness measures a stroke against the paint under it, so a shape's own
  border, a casing and a slice's rim are measured against the fill they bound, not against what they separate (the
  row's `boundaryAgainstWhatItSeparates`), and they are listed for a reader to judge.
- Hydration: bench/hydration.ts prints the board's serialized state for 12 and 100 nodes, at 640 px and with no
  width (every form); the gate itself stays packages/effect-diagram/test/ui/server.test.ts in ready.
- plant.ts takes a `command` in place of ready's stage, and its 18th plant sets `drag.behind.allReadyMs` to 1 ms in the
  scratch clone's budgets.json and expects `bench/release.ts --only behind` to fail on it.

### The full run, and the planted failure

- `STEP=15 bun bench/release.ts --out $S/runs/full`, in a clone of the lane at 03066dd5 (the script's first commit;
  the judging changed after, below): FAIL in 35.2 minutes (2,114 s: ready 373, plant 898 with 17 plants, yardstick
  103, drag 41, behind 15, ab 387, audit 296, hydration 1), 1-minute load 4.17 to 19.86, on battery. 228 rows pass,
  13 fail, 10 open, 6 unheld, 41 info; ready's 10 gates pass and plant holds 17 of 17. The 18th plant came after
  (66f69801); the last bullet of this section runs `bun bench/plant.ts` with it.
- Three time rows fail at that load: typeDraw venn 0.303 ms against 0.300 (2 x the charts family's 0.150, an estimated
  row); drag a line at 500 nodes, the worst frame 19.2 ms against a frame's 16; ab's firstBoard on bun 1.045 against
  1 (today 126 ms, new 132, medians of 5 rounds, 1-minute load 3.98 to 5.13 across ab's runs). Open: hot draw on bun
  44.8 ms (target 28), boardFirstHtml 270 ms on bun and 305 on node (targets 12.5 and 15.5), behind's 8 nearest at
  100 nodes 136 ms (target 100, open by U-near8-open), and the looks rows' lines.
- The audit's fails: the looks rows' texts, 16 texts under 4.5:1 that their drawing does not report, the same 16 in
  all six schemes, every one on an author's colours (the finding below; venn-007's red text is reported). The width
  fails were the judging's, corrected after the run (b606cddc): wardley-018 at 390 breaks "mobile-first" and
  "cloud-native" after their hyphens (as the wardley notes say); gantt-006 (no task) and git-013 (`showBranches` and
  `showCommitLabel` false) draw no text, and a missing smallest size counted as under 12 px; gantt (5 of 11) and pie
  and xychart (7 of 10) were held at the row's counts, which the spikes took over 16 and 14 inputs. Now a word broken
  after its hyphen or differing only in its outer punctuation is not lost; a count is held at the row's share of the
  corpus's drawings (flowchart 113 of 116, so 111.05 of 114); where the row says what it leaves out, that form is held
  for every drawing (gantt "with generated tick labels left out, each thinning reported": a lost word that labels an
  axis tick, in a drawing that reports `thinned-ticks`; pie and xychart "with punctuation left out"), with r11's own
  count in the note.
- Rows the first run missed, judged since: the hot draw pass's allocation (9fcfa4fb; the script read the wrong field
  of the yardstick's node reading), layout's `time.allocMB` (9fcfa4fb) and `worst` (8e0d1b30). `types` (what a
  50-node Diagram.make adds to tsc's time) has no measure on the rewrite and is listed unheld, with heap's diagrams
  and measures (the drag probe runs drags only) and the steady second-pass rows (the yardstick has no second pass).
- `bun bench/release.ts --only audit` at b606cddc (230.7 s, 1-minute load 20.75 to 15.13): the width rows pass (0
  silent losses, wardley-018 listed as broken after its hyphens; 0 wider than the room without `scrolls`; 0 text
  under 12 px, gantt-006 and git-013 listed as having none; flowchart 113 of 114 against 111.05; sequence 38 of 38;
  gantt 11 of 11 with generated tick labels left out, r11's rule 5; pie and xychart 10 of 10 with punctuation left
  out, r11's rule 7), the looks texts fail as above, the lines are open (27 under 3:1 in each scheme, 209 gridlines
  exempt: authored strokes, the look's border on an author's fill, pie's slice rims, radar's series outlines, c4's
  accent lines and xychart's canvas casing, each measured against the fill it bounds), 0 drawings Chrome could not
  measure.
- `bun bench/release.ts --only yardstick` at 8e0d1b30 (127.5 s, 1-minute load 12.51 to 9.34): layout's allocation
  at 20, 50 and 200 nodes 0.621, 1.022 and 2.388 MB (rows 0.83, 1.98 and 7.55); the worst case, the dense stress
  graph, 1.248 ms (row 1,000 ms, estimated, held at ratio 2); the hot draw pass's allocation 153.9 MB (a target of 86:
  open); at that load typeDraw venn 0.814 ms and firstBoard on node 407 ms fail (0.300 and 340).
- The planted failure, outside ready: `bun bench/release.ts --only behind --budgets $S/budgets-planted.json --out
  $S/runs/planted`, the copy with `drag.behind.allReadyMs` set to 1 ms (at 380d5863): FAIL in 0.286 minutes, "behind
  a line's end, 100 nodes: render work until every state is drawn: 176 ms <= 2.000 (2 x 1.000)". plant.ts's 18th plant
  does the same in its scratch clone.
- Before the report: `bun run ready` at 1cd85737, ok in 497.0 s (types 6.4, lint 0.2, tests 56.4, laws 5.5, gone
  0.4, lines 18.7 (package 34,363 of 40,890, current step 15), bytes 1.4, pure 0.4, api 397.3, packed 10.2).
  `bun bench/plant.ts` at ea9cb1d0 (RELEASING.md alone changed since): 18 of 18 in 19.2 minutes, 1-minute load 5.8
  to 18.6; its baseline and reset `ready` ok in 360.1 and 400.7 s; the 18th plant's row read 171 ms against 2. Its
  first attempt, at load 34 to 46, stopped at the baseline: State's, UseCase's and XyChart's "passes every law" timed
  out at vitest's 30 s.

### MIGRATING.md

- Problem codes: bench/codes.ts collects 0.1.0-beta.0's codes from 9fed63dc's source, read from git's objects (any
  clone that shares them reads the same), with TypeScript 5.9's parser: every `code:` given a string, the literals of
  a `code` property's type, the code argument of the helpers that take one (`duplicateIds`, `missing`, GitGraph's
  `fail` and `stop`, `new Failure`, the Tokenizer's `invalid`, `stopped` and `unread`), and the codes built from a
  word (`unknown-<what>` at `unknownIds`, `<chart>-syntax` and `-unrecognized` at `readResult`). 324 codes; the
  blueprint's 270 counted `code: "..."` literals alone. The rewrite's: Problem.ts's 31, and 46 types' own (the
  `<type>/<name>` literals under src/types whose prefix is a type's name, `gitGraph/refused` among them). MAP maps 227
  to a code and gives 97 none with what happens instead. bench/test/codes.test.ts holds every code mapped, every
  target real, the 14 `code:` sites the collector does not read (values passed along), and MIGRATING.md's table equal
  to the script's with its padding folded (`bun run fmt` aligns the table).
- Since the lead's call (d) (c8bd1a72): `bun bench/codes.ts --fixture` writes 0.1.0-beta.0's codes, with the files
  that make them and the unread sites, to bench/fixtures/codes-0.1.0-beta.0.json; the table, `--list` and the test
  read that file and no git, so the test holds in any checkout. `--check` also compares the fixture with 9fed63dc's
  source where git has that commit, and says so where it does not. In a depth-1 clone of c8bd1a72 (9fed63dc not
  there), codes.test.ts passes and `--check` reports the table matching and the fixture not checked.
- MAP is by meaning, read in both trees. Where Mermaid can write the condition, `effect-diagram check` was run on it
  (about 60 inputs): the gantt codes, `inactive-participant`, `pie-duplicate` (lossy), `sankey-self`, `radar-axes`,
  the empty diagrams (kanban, mindmap, packet, gitGraph, eventmodeling: `missing-field`; journey, timeline,
  ishikawa, treemap, treeView, railroad: drawn empty), `align-*`, `edge-to-group`, `element-is-requirement`,
  `self-edge`, `orphan-node`, `empty-group`, `direction-unused` (nothing said), the readers' refusals (`syntax`), and
  the flowchart link and image cases.
- Mermaid: the corpus law (testing.corpus) holds on all 522 corpus inputs, by type, as each type's test holds it.
- Moving stored models: run with the pinned worktree: `Schema.encodeSync(Mermaid.codec(Mermaid.Pie, Pie.Model))`
  wrote a stored pie as Mermaid, and `effect-diagram check pets.mmd --reply json` read it as the new JSON, which
  `check` reads back (`{type, model}`, or the bare model with `--type`).
- The blueprint's CLI list, corrected: `look` is `draw --png <file>` (a PNG is `draw`'s default), not
  `draw --look <file>`: `--look` is a look override (JSON, or a file of it); `marks` is `draw --as parts` (each part's
  pointer, role, label and box), or `--as scene` for every mark; `schema <type>` is `guide --type <type>` (a flag);
  `choices --pick` is `moves --part` and then `edit --ops <patch> --write`; `fix`, `describe`, `sheet` are as the
  blueprint says (`check --fix`, `draw --as words`, `draw --widths`). Not in the list: `check` takes one file (no
  folders, `--strict`, `--room` or `--format`); `--theme` is `--scheme light|dark`; `-o` is `--png`/`--svg`, and
  nothing is written without one; `--font`, `--height`, `--scale`, `--step`, `--walk`, `--pin` and `--around` have
  none; `effect-diagram-mcp` is `effect-diagram mcp`; new: `guide --need`, `types --skill`, `--devtools`.

### Package findings, for the lead

- Agent.read reports the line form's failure, not Mermaid's, when a text's first line is a type's name and both
  readers refuse it (Agent.ts 324-326): `quadrantChart` with a point at x = 1.5 says "the line form does not read:
  line 2: T is not a quoted label ..."; so do a gitGraph `branch a` made twice, a pie value of -1 and a timeline
  period with no label. The Mermaid reader's own message is lost.
- An architecture `align row a zz` naming no part says nothing (0.1.0-beta.0: `align-unknown`, an error).
- A gitGraph `checkout zz` of a branch not made yet reads and says nothing (Mermaid refuses it); so does a commit id
  written twice.
- Text on an author's colours under 4.5:1 is drawn without `low-contrast` in seven types, while venn, radar and
  xychart report theirs. The release audit finds 16 such texts in 11 corpus drawings, the same in all six schemes:
  #fff on #bbf (1.8:1) in block-023, block-024, class-032, er-020 and flowchart-107 (`style id2
  fill:#bbf,...,color:#fff`); red on grey (1.01:1) in c4-000 and c4-001 (`UpdateElementStyle(customerA,
  $fontColor="red", $bgColor="grey")`); class-035's `classDef default fill:#f96,color:red` and `classDef pink
  color:#f9f` (1.9 and 1.13:1); white on #f00 (4.0:1) in state-019 and state-020; blue on red (2.15:1) in
  treemap-002, two labels and their values. In flowchart-110 the author set only the fill (`classDef myStyle
  fill:#ff0000`) and the drawing keeps the look's text colour, #1a2028 at 4.1:1, where black reads 5.25:1.
  `effect-diagram check` and `draw` report no problem on class-032 or flowchart-110. The looks row (`labelsUnder4.5`:
  0; a pair the drawing reports is not silent) fails on these in every scheme: either the types report an author's
  pair as venn does, or the lead rules authored pairs out of the row.
- `guide --type <type>` lists the 31 built-in codes and never the type's own (`pie/empty`, `pie/no-slices`): Agent's
  `Codes` Schema is Problem.codes.
- `clash` and `pin-against-flow` are in Problem.ts's table, and no code makes them.
- `draw <file>` with its default `--as png` and no `--png` writes nothing and says nothing (0.1.0-beta.0 wrote the
  drawing beside the file).
- A file that does not exist ends the bin with a PlatformError and its stack (NotFound: FileSystem.readFile).
- .github/workflows/ci.yml's `ready` job checked out at depth 1, and the lines gate runs `git rev-list 9fed63dc..HEAD`
  (bench/lib/workspace.ts's `git` throws when it fails), so `ready` could not pass there; publish.yml checks out with
  `fetch-depth: 0`. bench/test/codes.test.ts read 9fed63dc's objects too. Fixed by the lead's call (d): ci.yml's
  ready job checks out with `fetch-depth: 0` (cbf56954), and the test reads a fixture (c8bd1a72).

### The lead's calls (after the report)

- (a) The looks row on authored colours is fixed, not ruled out: a fixes lane does it once in the shared paint path.
  When the author sets only the fill, the look picks a text colour that reads at 4.5:1 or better; when the author
  sets both, the author's pair is kept and reported as `low-contrast`, as venn does. This lane changes nothing for it.
- (b) The three time fails: the lead re-measures them quiet, when no lanes run, on mains power, before step 15's one
  run.
- (c) This lane's readings of the budgets rows are accepted, as the rows' own words support them: lines held as a
  target (the looks row calls lines "a target"); clean at 390 held at the row's share of the current corpus, or in
  the row's "left out" form; a word broken at a hyphen, or differing only in punctuation (r11's rule 7), not counted
  as lost.
- (d) CI: `fetch-depth: 0` on ci.yml's ready job, and codes.test.ts on a committed fixture (both done, above).
- (e) `draw` with no `--png`: the fixes lane writes the PNG beside the file (a.mmd to a.png), as 0.1.0-beta.0 did,
  prints the path, and corrects MIGRATING.md's draw row; this lane leaves that row as it is.
- The other findings go to lanes: Agent.read's message, `guide --type`'s codes, `clash` and `pin-against-flow`, and
  the missing-file error to the fixes lane; architecture's `align` and gitGraph's `checkout` and duplicate commit id
  to the example lanes for their families.

### After the merge of rewrite (b8d4defd)

- The merge (24dec7fb) brought the docs lane (apps/docs, bench/lib/docs.ts, `docs.pages` in budgets.json, ready's
  scan of apps/*) and the lead's testTimeout of 120 s. NOTES keeps both sections, the docs first. bench/plant.ts
  merged without a conflict: 21 plants, the docs lane's 3 and this lane's 18th with its `command`. release.ts reads
  plant's lines and summary as they come, with no count, so the merge changed only its header: `docs.pages` is held
  by ready's bytes gate.

## The five declared exports (lane exports)

plan/API.md declared five exports that no step built: Diagram's `describe`, `network`, `scenes` and `prefixes`, and
testing's `layoutHonest`. Each is built at its declaration (the API report's signatures are the declared ones), in the
step its code belongs to: `describe` and `network` step 2 (Diagram), `layoutHonest` step 2 (testing), `scenes` and
`prefixes` step 5 (the pipeline's streaming forms, beside `atWidths`); the type fixes `layoutHonest` asked for carry
their families' trailers. None was cut.

- `describe`: the model's own `description`, else the type's hook, else words from the catalog (the title, each
  collection's count, the labels of the first four parts of its first node collection, "and 2 more"). Fifteen types
  passed `describe: undefined` while their drawings already wrote their own alt text into the scene, saying more than
  the catalog can: a mind map's root and branches ("A mind map of 5 ideas around Launch plan, branching into People;
  Budget; Dates." against "A mindmap diagram of 5 nodes: ..."), a treemap's total ("Budget: 3 leaves, $1,300,000 in
  all."), a swimlane's lanes, a flowchart's start. Their hook is now that same function (agentflow, architecture,
  block, c4, class, er, flowchart, ishikawa, mindmap, requirement, state, swimlane, treemap, treeview, usecase; the
  other 18 had hooks), so the scene and `describe` say one thing: test/Describe.test.ts holds all 33 guide examples
  to `describe(type)(example) === scene.description`, and a model's own description to both. Each new hook is
  exported from its type's `/draw` module, as the 18 are, but flowchart's: its declared `/draw` has four exports and
  its declared index `describe: undefined`, so the hook is the index's value alone (no signature changes).
- Where the library writes a description, and what each takes (the declarations are silent):
  - `Svg.write`'s `<title>` and `<desc>`, and BoardView's `<desc>` and its screen-reader description (feature 52):
    unchanged, the scene's `description`. Each built-in drawing writes `describe`'s words there, so a draw-only page
    says them without loading `describe`, the catalog or a Schema.
  - Board's snapshot: was the type's hook alone (`diagram.describe?.(model) ?? ""`), which dropped an author's
    description and said nothing for a type with no hook; now the scene's description, as the view and the
    snapshot's own SVG say it (3631fd1f, step 10).
  - The Agent's `draw` words: the scene's description, else `Diagram.describe` of the salvaged model, for a served
    type whose drawing writes none (7f4f4b0b, step 11).
  - `network`'s scene: what `describe` says of a type named `network`; the catalog words are one helper (`said`).
- `network`: drawn by the graph kit (internal/graph.ts), as the graph types are and s0's was, the lead's call: what a
  Schema's parts draw with no draw function wears the designed look, with the type's engines and the author's layout
  rules. internal/network.ts maps the catalog onto the kit's spec: every part of an edge collection with both ends
  (`end: "from"` and `"to"`, one field each) is a line with a head and its label; every other part a box with its
  label (the collection's `label` field, else its id); a part whose `parent` ref names another sits inside it, which
  becomes a group with a caption. The kit picks the engine (the type's first, or the one its settings name,
  `Layout.layered` when it lists none), expands the rules' selectors and honours them as for a flowchart. What
  network leaves out is `omitted`: a line whose end names no part, a parent that names none or would hold the part
  inside itself (cut where the loop closes, as compose cuts group loops). The first build was a plain drawing of its
  own (131 lines, every rule `unhonored`, no look's cards); on the kit it is 70 lines and 6,293 B more on `.`, which
  re-exports Diagram whole (b8ada3d4). `./Diagram` measures 48,828 B, within its 57,500 (22,702 at rewrite); a page
  that never calls `network` loads none of it. test/Network.test.ts draws the toy (boxes, lines, nesting, labels, the
  description), a model with every kind of loss, six built-in types' guide examples with every part a mark or
  `omitted`, and a type that is a Schema alone (`Part.collection` and `Part.ref`, no draw function), the docs' "a
  schema alone already draws": every word of its model drawn, no problem above info, `drawTotal` and every law hold.
- `scenes`: each model's drawing runs in a `Stream.callback` and `Stream.switchMap` interrupts the stale one. Kernel's
  slices yield between slices, so a new model cancels the old layout within one slice: test/Streams.test.ts counts
  the slices a slow toy's stale drawing steps after the new model arrives (at most 1) and sees the stale model never
  drawn. In between, after each slice that leaves a run unfinished, the run's `peek` scene, repainted with the look
  and `provisional`, when it differs from the last. The watch wraps the type's drawing inside the stream, so `draw`,
  Fit and the pipeline are unchanged. No built-in drawing or engine peeks today (`Run.flatMap`'s peek asks only the
  next run, and Fit's attempts are flatMapped), so a built-in type gives its drawing alone; a run that peeks gets
  provisional scenes (the slow toy's "so far"). Both streams live in internal/streams.ts, which Diagram re-exports as
  it does `Types`: Bun keeps an external import of every module it bundles, used or not, so Diagram's own
  `effect/Queue` sat on every page that draws (+19 B on the timeline page, draw only); a page that never streams now
  drops the module.
- `prefixes`: internal/json.ts reads the text chunk by chunk, each character once, from its first `{`: strings,
  numbers and literals whole, an object inside a list only when it closes (a part half written waits for the next
  chunk), and the lists and objects still open closed. The value is read with Schema's JSON decode (effect-tsgo
  forbids `JSON.parse` in the library). It answers only when the value or what it says changes: a `syntax` warning
  while any text lies outside the value (before the `{`, after the close, a part half written), a `syntax` error with
  the last value once the text does not read, then nothing. Each value is salvaged within `Kernel.Budget` and drawn
  as `scenes` draws (a newer value cancels the stale drawing). Streaming found a salvage bug, fixed (9c24bf28, step
  2): a required field the input lacks (a prefix with `nodes` and no `edges` yet) was filled by `replace`, which
  failed on the missing key and reset the writer, losing every part; it is `add` now. `drawTotal` streams each
  model's JSON through `prefixes` cut at its quarters and holds each drawing to the law (d80af0fb).
- `layoutHonest` (in `laws`, so test/laws runs it on all 33 types, the toy and its mutants): each sample's own rules,
  then, on the sample without its own rules (through its Schema), rules of each kind it measures given two parts of
  its first node collection that share a frame, one kind at a time, through the draw's `layout` layer so the law's
  rules keep their pointers: two pins, an Align on y, a Gap of 160 px on x, a Nudge. Honoured is measured on the
  parts' boxes (a type's named points first): pins in one frame keep the distances they ask for, aligned parts share
  their centre, start or end, a gap holds between centres or starts, a nudge moves the part's marks from where the
  plain drawing put them; the other kinds count as honoured unless reported. Reported means `unhonored`, `unmet` or
  `clash` at `/layout/rules/<i>` or under it. A mutant that drops every rule silently fails it
  (test/laws/mutants.test.ts).
- What `layoutHonest` found, each fixed under its family's trailer: the graph kit said every unmet rule at
  `/layout/rules`, so no one could tell which (now at its index among the author's rules), and a nudge on a group
  neither moved it nor said so (unmet now, "a nudge moves no group"); architecture's sides and mindmap's ports were kit
  rules ahead of the author's, so they now go through `arrange` and the author's keep their pointers; the grid engine
  snapped a pin to its cell silently (a pin more than 1 px from its cell is unmet); cynefin, ishikawa, packet, railroad,
  treemap and wardley place their parts themselves and said nothing of rules (each rule `unhonored` now,
  internal/unhonored.ts's `honorsNone`); xychart's nudge moved only the marks whose `part` it named, so a bar series
  (its bars name it among their `parts`) stayed put, unsaid; swimlane's lanes are its own bands, so a rule that places a
  lane, or relates parts of two lanes across the flow, is unmet; and compose lays each group out alone, so a rule over
  parts inside and outside a group was dropped (two nodes aligned across a group's edge drew 14 px apart, no problem):
  such a rule comes back unmet when the engine honours its kind. The law itself learned that an event model draws the
  arrow into a frame as the frame's part, so a part's box leaves out its edge marks when it has others.
- `honorsNone` moved from compose to internal/unhonored.ts (a472ee95, step 4): once Diagram reached compose through
  `network`, the docs pages of cynefin, packet, railroad, treemap and wardley, which took only `honorsNone` from
  compose, came out 23.5 KB heavier each, over their rows; from its own module they are 134 to 193 B over rewrite's
  figures. ishikawa keeps compose for its engines.
- For the lead, not changed: Layout.ts says of `Nudge` "every type honours it", and the six types above report it
  unhonored. `withGroups`'s run returns compose's placement and drops compose's own problems (`Composed.problems`):
  pick reports what the main engine does not honour and the drawings report a line with no route, but a rule that a
  group's own engine (by a `Group` rule) does not honour is reported only there and so is lost (read in the code,
  not tested; no law gives a `Group` rule).
- An engine bug, worked around in `laws` only: V8 13.6.233.17 in Node 24.14.1 (vitest's host) misreads object keys.
  After `JSON.parse('{"p":"x","\\\\":2}')`, `JSON.parse('{"p":"x","\\u0000":1}')` has the keys `p` and a backslash,
  not `p` and NUL (an escaped key whose decoded length and first raw characters match a key the same place already
  had; Bun's engine reads it right, and a garbage collection between the two can clear it). Agentflow's sample 36
  has a record whose keys begin `""` and a backslash (a look rule's `where`), sample 29 a `meta` whose keys begin `""`
  and NUL: `roundTrip` reads 29 before 36, but once `drawTotal` parsed all 50 samples' JSON through `prefixes`, the
  line form (which reads values with `Jsonc.parse`) read 29's NUL as a backslash, three runs in four. `laws` now runs
  `roundTrip` first (the six tests that pin the order with it). On that Node, the line form, the JSON formats and
  `prefixes` can misread such keys: each reads its values with `JSON.parse`, directly or through Schema's JSON
  decode, and no fix of ours is short of a JSON reader that does not call it. The repro, for an issue to Node or V8
  (not filed), run in a fresh vitest worker on the Node below; Bun 1.4.2 prints `[ 112, 0 ]`:

  <!-- dprint-ignore -->
  ```js
  // Node v24.14.1, V8 13.6.233.17-node.44, macOS arm64
  JSON.parse('{"p":"x","\\\\":2}') // an object with the keys "p" and "\" (one backslash)
  const o = JSON.parse('{"p":"x","\\u0000":1}') // the keys "p" and U+0000
  console.log(Object.keys(o).map((k) => k.charCodeAt(0)))
  // expected: [ 112, 0 ]   (without the first call, it prints this)
  // actual:   [ 112, 92 ]  (the second key read as a backslash)
  ```
- `Diagram.codes`, the lead's addition for the docs' type pages (FRICTION.md, "a type's own problem codes"):
  `Options.codes` takes the type's own rows of the codes table (`Problem.TypeCodeInfo`: a namespaced code, its
  severity, a summary and what its fix does) and `make` attaches them, empty when none. Nine types list 46 codes:
  gantt 10, sequence 10, xychart 7, sankey 5, venn 5, radar 3, quadrantChart 3, pie 2, gitGraph 1. The docs' count,
  42 in seven types, missed quadrantChart's three (its camel-case name) and gitGraph's `refused` (a template
  literal): the list is every raise site read, by grep for `<type>/<word>` in quotes and backticks. The rows sit in
  each type's index, beside the Schema, so no draw-only page loads them (0 B on each; +45 to +458 B on the types'
  own rows and their Mermaid pages). The law holds the list: `drawTotal` checks every problem of its draws, of
  salvage on broken input and of the streamed prefixes, and `corpus` every problem of the read, the write, the read
  back and the draw, against the 31 and the type's `codes`. Before the types listed theirs it failed in ten types'
  tests (the nine and the test toy's `toy/unconnected`), each on its first unlisted code; its mutant raises
  `toy/unlisted` and fails, then passes once the code is listed (test/laws/mutants.test.ts). A code raised only on a
  path no sample or example reaches passes unseen; the grep above is what lists those.
- Lines and bytes, by the gates at 6e99d1dc against b6c68a2b (rewrite's b8d4defd measures the same): step 2 +281
  (`layoutHonest` 137, `network` 76, `describe` 28, `drawTotal`'s prefixes 11, `codes` 29), step 5 +129 (the streams
  118, their module 11), the type fixes and codes within their steps' rows but the trees family's (+17); `.` +9,410
  (`network` 7,838, 6,293 of it the graph kit; the streams 921, `describe` 472, the layout fixes 192), `./Diagram`
  +26,126 (within its row), `./testing` +3,628 (outside the gate), flowchart's and swimlane's readers +183 and +411 (the
  kit's and compose's fixes), and every draw-only page within its row, none raised: the flowchart page +408 (143 of it
  the bundle's module order once `network` imports the kit: its minified code is 126,391 B either way, the same
  statements in another order), the toy page +185, the others 26 B or less. The rows rise through this lane's
  FRICTION.md entries.

## Speed pass (lane speed-3)

- The board's features are values a page passes by name (`zoom`, `build(options)`, `cards(card)`, `copy(png)` from
  `effect-diagram/ui`, each a `BoardFeature`): each carries its own code (the zoom's placement and gestures, the build's
  walk, the cards' overlay and hidden copies, copy's key and live region), and `BoardView` reaches it only through the
  option, so a board loads none it is not given. The board page 87,489 -> 84,323 B at eea80010 (84,791 with the
  flowchart's needs below); `./ui`, which exports all four, 27,553 -> 27,828. FRICTION has the declaration diff. The docs
  pages with a board fall by up to 1,206 B (`/e/eventmodeling-board-drag` 198,739 -> 197,535, `/t/class` 224,607 ->
  223,584, against b8d4defd).
- What else the board page carries, by Bun.build's metafile: flowchart's engines asked for by name (stress, grid,
  tree, manual: 6,676 B minified; rail 2,031) are the largest piece a page pays without naming one; Effect's Markdown
  under the agent's said line (feature 52) is 108 B with Effect outside, as the gate builds, and 23,292 B gzip once a
  page bundles Effect (211,933 -> 188,641 with it stubbed), which no row shows.
- No bytes row is lowered: "the measurement plus 10%" lies above each row the brief names (the board page 84,791 +
  10% = 93,270 against 87,500; `./ui` 30,611 against 29,800; `./Board` 47,476 against 43,200; `.` 118,011 against
  107,300). The lead's call: lowered to the measurement rounded up to 100 B, the board page would be 84,800 and `./ui`
  27,900.
- Fit's ladder skips a form whose needs pass the room before laying it out, and flowchart's wide, tall and narrow
  forms now say what they need (internal/needs.ts): drawn left to right by the layered engine with no groups and no rules,
  at least the widest node of each rank plus the gaps between ranks (half gaps when lines carry labels, which ride
  half ranks), or the title, plus the margins; anything else needs nothing (0), and is laid out as before. The bound
  is the frame's own floor, never above the drawn width, so the same form is drawn and every drawing is
  byte-identical; a skipped attempt's `fit.tried` reads the bound (equal to the laid-out width in the chains
  checked). Its ranks come from the engine's own `acyclic` and `ranks` (`Layered.flowExtent`); laying the graph out
  in `needs` was tried first and dropped: the layout ran outside the kernel's slices.
- The attempt's draw takes the parts its needs measured (`Kit.draw`'s `prepared`): flowchart keeps them by the
  attempt's settings object (Fit builds one per attempt and hands it to both) and takes them only when the spec and
  every member of the context are the same, so a caller that reuses a settings object at another width or look
  measures again. Its spec is built once per model (the last kept: a draw's forms, needs and draws take the same
  model). Swimlane shares the drawing but not the cache, and has its own three forms without needs (lanes are
  groups, which the bound leaves out).
- The line end's drag (U-near8-open), interleaved base (eea80010) and lane runs of `bun bench/behind.ts <n> chain
  line`: at 100 nodes, near8 148.1-169.5 -> 84.8-98.8 ms (load 38-41; 149.7 -> 71.4 at load 11-13), a render's p50
  1.51 -> 0.79 ms, all 99 renders 183-205 -> 100-112 ms, stretch 4.6-10.8 -> 4.3-7.4 ms, held 3,001-3,008 ->
  2,532-2,560 kB; at 500 nodes, near8 3,911.8-4,005.3 -> 1,680.4-1,749.7 ms (load 21-36), p50 7.8-8.0 -> 3.3 ms,
  stretch 15.0-19.1 -> 10.5-12.1 ms, held 9,054-12,200 -> 11,241-12,950 kB. readyRenders do not move (82 of 99, 410 of
  499): the order is the screen's guess (the target node's centre on screen), and a reattachment re-ranks the chain,
  so a state's grabbed point lands far from its guess. 100 nodes now closes under 100 ms; 500 stays open for step
  15's report. The order lever (each state's grabbed point estimated from its own ranks before its render; a perfect
  order needs 8 renders) needs a hook from the type, since the drag core reads no type's layout: not built here.
- The graph kit finds repeated node pairs in one pass with two Sets (it was `indexOf` over every line's pair, the
  audit's quadratic parallel-edge scan); the same pairs, so the same middles.
- Drawings checked as speed-2 did: every built type's corpus and the bench fixtures through `Diagram.draw` and
  `Svg.write` at no width, 390, 768 and 1440 px under `Text.layerBuiltin`, before (eea80010) and after each change:
  4,380 drawings of 1,081 texts and 10 graphs, every SVG and every problem the same.
- Where a line end's render goes now, at 500 nodes (`bun --cpu-prof bench/behind.ts 500 chain line`, load 8.6): no
  function passes 3.2% self but gc (11.5%). The kit's `prepare` is 18% of the run in total, three a render (the wide,
  wide tight and tall forms' needs; tall's draw takes its own); the overlap check about 9% self (flatten, flat,
  cellsOf, candidates, check); the drag's model check on each state 15%, outside the renders (Schema's checks). The
  audit's other items are left: none is a large share at the plan's sizes. The next lever is one `prepare` for a
  form's plain and tight attempts, which differ only in spacing; it needs prepare's problems kept per draw, since
  place and paint add to them.
- firstBoard does not reach its quiet rows. `bun bench/measure.ts --worktree <w> --probe <w>/bench/probes/rewrite.ts
  --only firstBoard`, base (eea80010) and lane interleaved, load 16-21: bun 207.5 and 143.3 -> 202.0 and 139.4 ms,
  node 517.3 and 322.9 -> 397.6 and 356.4 (eea80010 alone at load 2.3: bun 109.5, node 250.4). In process (the
  lane's second run): bun 80.7 ms importing and 54.8 drawing, node 261.9 and 68.9. Effect's own modules, the probe's
  Effect imports alone, take bun 52-60 and node 118-124 ms (load about 6), which leaves the quiet rows (70, 170) about
  10 and 50 ms for the package's modules from source and the first board. The board is 76 full draws: Board.make's,
  Fit.boundaries' bisection (60 over 14 widths) and `Diagram.responsive`'s redraw of each cut, which boundaries drew
  already. The fixture's subgraphs leave the needs out (groups), and boundaries passes no context, so nothing is
  skipped there. Levers, none built: responsive keeping boundaries' scenes for its cuts (Diagram.ts, lane/exports'
  file), a bound for grouped graphs, the page from dist.
- The ab rows raised at steps 10, 11 and 12, by `bun bench/ab.ts --rounds 5 --only typeDraw --types
  agentflow,cynefin,eventmodeling,gitGraph,packet,radar,railroad,timeline,treeView,wardley --report-only` twice at
  0766995f (loads 16.7-11.8 and 8.2-11.7), the higher rounded up to the next 0.05 strictly above: wardley early calls
  1.45 -> 1.2, cynefin early calls 1.45 -> 1.3 and first call 1.25 -> 1.2, packet early calls 1.3 -> 1.1, timeline
  warm 1.1 -> 1.05, treeView early calls 1.15 -> 1.05; timeline's and gitGraph's early calls come out (at or under 1
  in both). Kept: eventmodeling's, gitGraph's and radar's first calls (1.936, 1.629 and 1.621 in one run), agentflow's
  first call and railroad's early calls, over their rows in both (1.171 and 1.498 against 1.15; 2.164 and 2.280
  against 2.15), which the lane leaves as they were (eea80010 against the lane, `--a <eea80010> --a-probe <its bench/probes/rewrite.ts> --types agentflow,railroad`, load 19-21: agentflow first call 1.021, early calls 0.958; railroad early calls 0.963, first call 0.955). A first run at load 22-48, on a8537579 with the needs' move uncommitted,
  read higher (wardley early calls 1.612, packet early calls 1.326, timeline warm 1.330).
- Upstream issues: none found.

## Step 13: examples (ex-features)

Lane ex-features built catalog §B's feature rows, "The character" aside: 42 examples, at least three in every group
whose rows the library can draw, W5 to W11 among them. Choices the guide and the catalog leave open:

- **The example format grew four fields** (apps/docs/src/Example.ts, README.md): `look` (a `Look.override`, used by
  every drawing of the example), `code` (a file under `examples/code`, shown whole on the sheet and run by
  `test/code.test.ts`, where each example with code has a check that its story holds), `diagram` (the example's own
  type when its first type is `custom`; the sheet calls it "A type of its own" and links `/g/plain#custom`) and
  `also` (more drawings under the first: another type, another `text` in the same format, one `scheme`, or one
  `width`). `draw.ts`'s `alsoOf` prepares them; `build.ts` and `views.ts` draw them. Data files may be CSV or text
  as well as JSON. tsconfig.base.json lets `examples/code` run bins and Node APIs, as `scripts` already could.
- **Shared tests made to grow:** pages.test.ts picks a type's one-liner by catalog order, examples.test.ts checks
  that every example is a catalog row instead of counting examples, and search.test.ts compares each query with the
  entries its facets pick, so a new example breaks none of them.
- **Own data is written by apps/docs/scripts/features.ts** (catalog §D), each file with the commit it read: the
  lanes (git), the ready gate's stages (bench/ready.ts on `rewrite` and at two commits), bytes per entry (the bytes
  gate's measured column in bench/budgets.json), commits per day (`git log --all`), the catalog's coverage, and three
  recorded agent sessions. Replaying a session in its test must answer what was recorded; no model is called.
- **Generative UI rows replay hand-written answers** (examples/data/genui-answers.json: chunks as a model would
  stream them, cut mid-token on purpose) through `Diagram.prefixes`. No recording of a real model exists.
- **Sources replaced:** gantt-node-releases became Node's own release schedule JSON; er-gtfs-schedule became
  er-osm-elements (format-five-languages, effect-schema-problems: the corpus has no GTFS ER); docs/cli.md does not
  exist, so mcp-client-config cites the package README; genui-paste-text draws RFC 9293's Figure 5 (§3.3.2), not
  §3.5; perf-bytes-per-import reads bench/budgets.json's measured column (bench/bytes.ts is the gate, not a data
  file); the CLI rows use JSON where the catalog says YAML, since the CLI reads no YAML; kanban-repo-issues has no
  issues to read, so the kanban rows draw the rewrite's lanes from git; layout-zoom-large draws the 66 modules of
  flowchart-effect-module-graph (effect-modules.json holds 149 modules, not the catalog's 462).
- **Custom types:** custom-route-strip (W5) and one grid type (examples/code/custom-grid.ts) for
  custom-commit-calendar and custom-coverage-matrix, all through `Part.collection` and `Part.ref` and the public
  entries only. The grid numbers its columns and writes a key below when their names don't fit above them.
- **The CLI examples run the bin from the repository's node_modules** (`node_modules/effect-diagram/bin`), not the
  docs app's: bench/plant.ts's scratch clone copies only the root node_modules, and with the docs app's path four
  code checks failed in its baseline.

Findings, each kept as an example (id, type, width):

- check-misspelt-node and cli-fix-yaml (flowchart, 390): the drawing fits at scale 0.87, text at 12.1 px.
- room-phone-desktop (flowchart, 395 px and up): the wide form is chosen from 395 px with text at 12.13 px.
- The rail form (flowchart, 390) keeps an author style's text colour but drops its fill: `style a
  fill:#005ea2,color:#ffffff` puts white words on the white canvas (Scene.lint: 1.00:1), and `draw` reports
  nothing. Found while building look-uswds-tokens, which now sets its colours as a look instead.
- An XY chart with 67 categories (xychart, 1440) takes the compact form at 960×2068; format-csv-series uses a
  numeric x axis instead, which fits.
- A11y: `Diagram.describe` says "1 sections" (gantt), "1 flows" (agentflow), "1 requirements" (requirement). Tree
  view notes never wrap (treeview, 390: 1626 px wide, scrolled, text floor) and its entries are under 24 px to press;
  the grid's cells at 390 are too (custom-coverage-matrix, info). BoardView's live region (flowchart and kanban,
  390): a drop is not confirmed (it still says the card is selected), an unlabeled edge is read as its key
  ("edges/s9->s10, pinned."), Tab says nothing, and a zoom (`+`, `0`, the wheel) says nothing new.
- Mermaid gantt with a dangling `after` is unreadable rather than salvaged (check-gantt-missing-dependency); the docs'
  YAML field errors arrive as one syntax problem at "" where JSON gives pointers (effect-schema-problems).
- CLI: `check --fix` writes the salvaged model, which drops the dangling edge rather than retargeting it
  (cli-fix-yaml uses `edit --ops`); a failing `check` prints its JSON and then "ERROR (#1): DiagramError" with a
  stack trace on stdout, and stderr stays empty (cli-check-in-ci).
- `DrawOptions.previous` changes nothing in the built-in drawings: five edits drawn near the last match fresh ones
  (1517 px either way), so layout-near-edits stays planned.
- bench/budgets.json has a measured byte figure for 28 of the 33 type entries (perf-bytes-per-import draws those).

Planned rows and what each lacks: room-slide-frame (no height constraint), layout-near-edits (`previous` unused),
motion-steps-readme (no
CSS-keyframes SVG writer), png-social-cards (no box or height for a 1200×630 card), png-copy-board (HTML-in-Canvas
for the page's cards), a11y-elements-outline (no `Board.elements`), cli-describe, cli-sheet-types and
cli-types-marks-look (no such commands), genui-blanks (no `[[blank]]` markers), genui-page-edit (step 14's
patches), perf-layout-budgets (needs a docs island timing layout in the reader's browser; not built in this lane)
and perf-drag-step (needs drag times recorded from bench/drag.ts; not built). The other rows left in each group were not reached in
this lane's turns, and whether each needs something not built was not checked.

No issue for an upstream project came up.

## Step 13: examples (ex-order-trees)

The 28 catalog §A rows of gantt, gitGraph, timeline, journey, eventmodeling, kanban, mindmap, treeView, ishikawa and
treemap that the docs lane left: 22 drawn, 6 planned. Where the guide and the catalog are silent:

- **Effect 4.2.0, not 4.1.7.** The inventory rows (mindmap-effect-areas, treemap-effect-exports,
  treeview-effect-package) read the effect the repository installs, as the docs lane's effect-modules.json does:
  research/tools/inventory.ts (TypeScript 5.9's checker), run from a scratch copy over node_modules/effect, wrote
  examples/data/effect-inventory.json: 552 modules (internal/ and the 31 index barrels left out, since a barrel's
  exports are its modules'), 10,415 exports, each module's `@stability` read from its first doc comment (Effect.ts and
  ManagedRuntime.ts start with a `/// <reference>` line before it).
- **Facets are filters, so a facet stays only where the page shows it.** Gantt and ishikawa ignore look rules (see the
  findings), so `look` left gantt-node-releases, gantt-python-versions, gantt-rust-release-train and
  ishikawa-crowdstrike-2024; the gantts show phases by status flags (done before 4 December 2026, active that day)
  instead. `drag` left gantt-rust-release-train (Gantt has no moves; drag-gantt-reschedule is the row for that),
  `steps` left git-linux-cycle and `zoom` left the treemaps and mindmap-effect-areas: the docs app plays no steps
  and zooms nothing. A format facet (`mermaid`, `yaml`, `json`) joins each.
- **Sources replaced.** treeview-fhs: refspecs.linuxfoundation.org answers automated reads with an Anubis bot check,
  so the tables come from FHS 3.0 as FreeDesktop republished it in 2025 (specifications.freedesktop.org/fhs), the
  standard's maintained home, said in the file. treemap-types-bundle: the rewrite has no ./types entry (each type is
  its own), so it weighs the root entry: apps/docs/scripts/inside.ts builds `.` as bench/lib/bytes.ts does and takes
  each module's bytes from Bun's metafile; its gzipped whole, 116,694 B, is the bytes gate's `.` row. journey-ci-run:
  the rewrite has no CI runs, so it draws the 0.1.0-beta.0 release's run (main at 9fed63dc), with the score rule in
  the file (5 under 5 s, 4 under 30 s, 3 under a minute, 2 under three, else 1); the cited command drops the
  repository's owner.
- **Kept to fit 390 (each a finding below).** git-gitflow labels commits with the post's hashes, not its messages;
  treeview-fhs draws no notes; eventmodeling-github-pr puts every command in one namespace (PullRequest) so the
  narrow form has five lanes, not eight. mindmap-effect-areas counts modules per area and stability (552 module
  leaves would run some 14,000 px down a phone). timeline-unicode-versions makes a decade a period, so its four
  periods run across at 1440. The treemaps declare `overflow`: a cell too small for its name cuts it short at
  either width.
- **Structure from the source.** git-trunk-based follows trunkbaseddevelopment.com's first "Branch for release"
  figure (1.0.x's end, 1.1.x, 1.2.x's start, five releases, two cherry-picks) with `mainBranchName: trunk`;
  git-linux-cycle the kernel doc's 5.4 table; ishikawa-gitlab-2017 the postmortem's two problems and its five whys;
  ishikawa-crowdstrike-2024 the RCA's six findings; treemap-federal-agencies opens the six largest agencies into their
  three largest sub-components and the rest (USAspending, fiscal year 2026, quarter 4); kanban-effect-issues puts
  the 24 newest open issues in the column of their triage label.
- **Planned, no file:** git-history-replay (stable incremental git layout, catalog §E), kanban-wip-limits (a column
  limit the Kanban model checks; `needs` added), eventmodeling-page-edit (step 14's page edit flow; `needs` added),
  journey-agent-session (no recorded agent session in the repository; recording one is a live model run, the user's
  call), kanban-repo-issues (the repository has no GitHub issues), timeline-mermaid-types (needs each type's first
  Mermaid release: Mermaid's changelog starts at v10 and its release notes don't name every type's first version, so
  a placement would be a guess).
- **Shared tests.** examples.test.ts "the set" takes the lead's exact lines; after rewrite b4f79e19 was merged in,
  both shared tests are rewrite's (its search test counts the entries a facet picks, so kanban-effect-issues needs
  no line of its own). The merge redrew ex-features' perf-bytes-per-import with item 6's treemap fix: "Drag" whole
  at 12 px where it broke as "Dra-g" at 14, and two values drawn where they were dropped.
- **Upstream issues:** none.
- **r11's render audit**, over the 22 examples as the docs app draws them: `bun --conditions=@effect-diagram/source
  bench/audit/audit.ts --out <dir> --inputs <dir> --probe <probe.ts>`, each input an example's id and the probe
  reading it with draw.ts's `prepare`, drawing it with `Diagram.draw` and the bundled metrics, and writing it with
  `Svg.write` in the scheme asked (Chrome, at 9c4558e0, load 10.3 to 10.6). 22 drawings, 0 errors, 242 page runs.
  Clean at 390 px 18 of 22, at 768 19, at 1440 17; none wider than its room, no text under 12 px at any width. Words
  lost against the plain drawing, 150 at 390, 50 at 768 and 62 at 1440: the treemaps' names cut short or broken
  (148 at 390; they declare `overflow`), kanban-effect-issues' issue titles broken inside a long identifier
  (`SqlClient.withTransaction`, `DateTime.zoneFromString`: 2 at 390, 5 at 1440), mindmap-wcag22's hyphenated
  words broken at the hyphen at 1440 (6). Text under 4.5:1: 0 of 1,226 in light, on a dark OS and on a light page
  on a dark OS; 1 in each explicit-dark run (ishikawa-crowdstrike-2024's effect, 1.06:1, below). Lines under 3:1,
  33 of 542, all the gantts' grid lines. With Verdana, Arial, system-ui and Times forced, and with Geist: no label
  overflows, overlaps or is clipped. The first run, before treemap-federal-agencies named its text colour, found
  its six remainder labels at 1.02:1 in the dark scheme.

Findings in the types, each kept in its example (or in a draft of it) and reported:

- Ink on a palette token's fill, in the dark scheme: the graph kit (internal/graph.ts, a node's ink) and treemap
  (draw.ts, a cell's) hand the fill to `inkOn`, which reads only a hex colour; given a token (`accentTint`, `muted`)
  it returns #1a2028 in both schemes, so in the dark scheme the text sits on the token's dark value at 1.02 to
  1.06:1. Ishikawa's list form (its narrow form, at 390) fills the effect with `accentTint` by its own rule, so the
  effect's label is unreadable in the dark scheme in ishikawa-crowdstrike-2024, ishikawa-gitlab-2017 and the docs
  lane's ishikawa-problem-codes; treemap-federal-agencies' remainder cells (`fill: "muted"`) were, until its look
  rule named `color: "text"` as well.

- Look rules: of this lane's ten types only mindmap, treeView and treemap honour them. Gantt, gitGraph, timeline,
  journey, eventmodeling and kanban read only the look's metrics (the order kit, internal/order.ts, takes author
  colours as tints and never reads `look.rules`; sequence shares it, not probed), and ishikawa hands the rules to
  Kit.draw yet no cause's mark changes. A rule setting fill, colour and stroke to `danger` on each type's items
  (tasks, commits, periods, tasks, frames, cards, causes) changes no mark at 1440 and raises no problem, where a
  layout rule a type cannot honour is said `unhonored`.
- mindmap's two-sided form (1440): a line into a branch on the `before` side above or below its root ends at the
  branch's bottom or top centre and runs behind its siblings (mindmap-owasp-top10's lines to A06 and A07 cross A07's
  and A08's labels; also mindmap-wcag22, mindmap-effect-areas, and the docs lane's mindmap-library-entrypoints).
- gitGraph's narrow form doesn't wrap a commit's label: git-gitflow with the post's messages scrolled 58 px at 390.
- treeView writes notes on one line after the widest name: treeview-fhs with the standard's descriptions scrolled
  172 px at 390.
- eventmodeling's narrow form indents a frame per lane and never narrows it: eight lanes scrolled 12 px at 390.
- Gantt `displayMode: compact` overlaps neighbouring bars' labels (reported `overlap`) at 390 and 1440 (a draft of
  gantt-rust-release-train).
- Treemap cells cut names short (`overflow`) and drop them (`omitted`) at both widths with 40 to 60 cells; text's
  hyphen breaks fall at odd places in narrow cells ("networ-k.ts", "geist.-ts", "Homelan-d").
- gitGraph: a checkout of `mainBranchName`'s own name with no commit after it is said `refused` (the reader meets the
  front matter only after the lines).

## Step 13: examples (ex-graphs-grid)

The 31 §A rows of state, class, er, agentflow, swimlane, block, c4, architecture, requirement and use case that the
docs lane left: 19 drawn, 12 planned. The choices the guide and the catalog leave open:

- Features: an example lists the features it shows, as the docs lane's do. `mermaid` or `yaml` as written; `look`,
  `paint`, `room`, `contrast`, `a11y`, `mcp` and `test` where the example shows them; the catalog's `zoom`, `pin`,
  `steps`, `stress`, `effect` and `toml` dropped where nothing shows them.
- Own rows cite the rewrite at aa05223d (rewrite when the lane merged it), with the file and the names they draw.
- Sources replaced, each said in its file: Docker's engine overview redirects, so architecture-docker reads the
  Docker Engine page and the guide's "What is a container?" registry section; the catalog's `--fonts` for
  c4-mcp-containers is gone from the rewrite's bin; RFC 1122's protocol suite is §1.1.3, not §1.3; the catalog's
  src/internal/picture/Contrast.ts for requirement-wcag-contrast is Look.audit, Look.tint and Scene.lint; its
  test/cli/mcp.test.ts for requirement-mcp-tools is test/Mcp.test.ts.
- Drawn so that 390 px holds them, each in its file's comment or story: swimlane-rfc-publication puts RFC 2026's
  author in the working group's lane (§6.1.1 has the working group recommend; four lanes need more than 390 px)
  with `<br>` breaks in its steps; usecase-gtfs-realtime draws the three adopted feed entities, the experimental
  shape, stop and trip modifications aside; er-musicbrainz draws release_label and artist_credit as the lines they
  make, a few columns a table; class-dom-interfaces lists a few members a box, methods without their parameters;
  requirement-mcp-tools traces each rule to the one test that verifies it (the server satisfying all three made six
  lines that scrolled at 390).
- Planned, with what each lacks. No stacked form in the graph kit's types (three boxes in a rank, or flows side by
  side, scroll at 390; item 6 does not cover it): class-activitystreams (IntransitiveActivity, OrderedCollection and
  CollectionPage need 412 px at the 12 px floor), class-effect-schema-ast (some twenty classes under one base),
  er-gtfs-schedule (a star of tables round trips), er-postgres-catalogs, agentflow-effective-agents (five flows side
  by side need 998 px), agentflow-planning-session (the lead and thirteen briefs' flows), state-html-tokenizer
  (scrolls at 1440 too). A reader the package lacks: class-library-figure-look (TypeScript declarations),
  er-picture-marks (an Effect Schema as ER). The docs character, step 14's, is not in rewrite:
  swimlane-character-edit, agentflow-character-turn. c4-wikimedia: a C4 that large meets the first finding below
  whatever its layout config.
- Findings, silent unless said (example, type, width):
  1. c4, 390: the column and notes forms run every relation down the column, through the cards between
     (c4-library-context, c4-mcp-containers, c4-kubernetes); at 1440 Mermaid's placement can send a diagonal
     relation through a neighbouring card (both of this lane's were arranged with `UpdateLayoutConfig` until none
     did).
  2. architecture, 390: the narrow form keeps left and right ports, so a line runs back through its service's own
     icon and title, and services with no edge share one rank and scroll (the first drafts of architecture-docker
     and architecture-effect-platform).
  3. architecture, every width: the grid router sends lines through services they do not join; the line-through
     check now says so, and architecture-board-imports declares `overlap`.
  4. The layered engine: `alignAcross` overwrites `pinU`, so a Pin an Align moves is never reported unmet.
     Requirement's stacked form now yields to a pin (8a); the engine keeps the bug.
  5. block, every width: a block filled `transparent` draws white words on its parent's colour (block-css-box-model's
     first draft; its name blocks take their area's fill instead).
  6. PNG: the built-in Geist subset has no `«`, `»` or `×`, so every C4, requirement and use case PNG shows tofu for
     its guillemets (`«Element»`, `«include»`); the SVG and the page, with the web font, do not.
  7. The graph kit's types (class, er, state, agentflow): no stacked form, as above.
  8. Layout rules that name no part are silent in every type but architecture (item 6 gave architecture its
     `dangling-ref`; FRICTION.md, "bytes ./types/architecture/model", says what a shared check would take).
  9. class, 390 and 1440: a class name longer than the box's measure is hyphenated, `OrderedCollectionP-age`, with
     room to spare at 1440 (class-activitystreams' draft).
  10. swimlane, 390: the narrow and tall forms keep lanes as columns sized by the unlaned layout's spread, so a
      branch or a step two lanes share widens every lane (swimlane-drag-roles' drafts), and four lanes of real words
      scroll (swimlane-rfc-publication's draft); at 1440, swimlane-drag-roles' Escape line runs below the lanes'
      band.
- Issues for upstream projects: none from this lane.
- The lead's calls (2026-12-03): the stacked form goes into the graph kit once (internal/graph.ts, Kit.forms;
  Step: 7), replacing requirement's own, in this worktree after these rows merge, with c4's column and notes forms
  routing beside the column (finding 1), architecture's narrow form (finding 2), then the planned rows that fit,
  c4-wikimedia among them. Findings 4 to 6 go to the fixes lane. The character rows wait for step 14's character.

### The follow-up (2026-12-04): the layout work the findings opened, then the held rows

- Done, each with a test that failed before: the kit's stacked form, last (a76dd7e7, 8a8224b2; groups one under
  another in it, 34479dca); c4's column and notes forms route a relation beside the cards it would cross, nested,
  its label with its line, and no 1440 diagonal through a card (6738e29c, in the composer: the manual engine's
  detours); architecture's narrow form hands the layered engine only the sides along its flow and gives services
  joined to nothing a rank each (f9157903), and the grid engine routes a line the square way would run through a
  part round it by the gaps, so architecture-board-imports declares no `overlap` (6d097709); `alignAcross` no longer
  overwrites a pin (89891232); withGroups passes the composer's problems on (`Layout.Placed.problems`, FRICTION.md);
  swimlane's lanes are as wide as their rows, four fit 390 px in the narrow form, and a line the engine ran past the
  outer lane widens it (9a7535bf, df7e559c); a box with compartments wraps its name no narrower than its rows
  (50692449, class-activitystreams' finding 9). Requirement's test of the stacked form (2b1a3e04) passes at 068eca16
  too: its own copy, gone in 8a8224b2, did the same. The stacked form states no `needs`: it is the ladder's last, as
  flowchart's rail is, which states none; only its own tight attempt follows it unturned, so needs would spare one
  layout, and only where the drawing scrolls anyway.
- Clash and pin against the flow: both raised, nothing cut. A clash is a later rule owning the same dimension of one
  of an earlier rule's parts (a Pin's x and an Align along x, two Pins): the two are met together where they agree,
  else the later wins and the earlier is said `clash` (a warning) with the later as related. A pin against the flow
  is a Pin along the layered engine's flow that its ranks place further along than asked. testing.layoutHonest takes
  both as a rule reported at its pointer (6800dd0f; Flowchart's test of it, 3ca74e54, needs two pins: the law
  measures pins against each other).
- Rules naming no part: the composer says each once, `unmet` with a fix that removes it, for every type that lays out
  through it (flowchart's and class's tests); the chart kit the same for a rule a chart honours (pie's test,
  6e855b8b). Architecture keeps its own `dangling-ref`, which names the missing id: it says each name of an align
  that is no part, beside others that are, with a fix to the nearest id, where the shared check says a rule only when
  it names no part at all.
- Held rows: drawn, each fitting 390 with every word kept and no problem but info: er-gtfs-schedule (the files in
  reading order, so the column runs agency to stop_times with short lines), class-activitystreams (one note says
  Link and Object are disjoint; IntransitiveActivity's "every property but object" and OrderedCollection's order
  would put notes in the column's way), agentflow-effective-agents (the article's five figures, read from its
  images: the page gives them no text). Planned, each with what it lacks (the catalog's `needs` where a capability
  is missing): class-effect-schema-ast (21 variants under ASTNode need 1,898 px at 390, each inheritance line its
  own channel beside the column: lines to one parent sharing a trunk; effect 4.2.0's SchemaAST, which the library
  pins, declares the same shapes as 4.1.7's); er-postgres-catalogs (six catalogs, 18 references between them: 405
  px at the 12 px floor, 15 px over, with the six self references left as FK columns: lines beside a column sharing
  channels); state-html-tokenizer, my call (84 states and 167 switches: 1,278 px at 390, and at 1440 only the stacked
  form fits, one column 8,916 px tall that no reader follows; a subset would be another row's story: a near form for
  a dense graph at phone width); c4-wikimedia (the Wikitech page is a list of links and infographics: its containers
  and relations are in pictures, not text; a source that states them); agentflow-planning-session (the lead's call:
  its briefs are in the private planning folder, and the example would copy them into the docs; its catalog row's
  `needs` says so, bbee882c).
- Findings, new (example, type, width):
  11. er, 1440: a self loop's label sat a label's width past the loop (er-gtfs-schedule's parent_station, 56 px):
  the kit's tries for a loop ran off the line's end tangent, back into the box, and the crowded fallback took it.
  Fixed in the kit (c4030dc2, Step: 7, +1 code line): out from the loop's middle along its normal.
  12. Every graph type: a word longer than the tall form's 10 em is broken inside (snapshots hold "architect-ure",
  "sequ-ence", "Wardl-ey", "RejectPromise(reas-on)"); only boxes with compartments wrap at their rows now. The
  lead's call: the shared word breaker's, which lane fixes-b takes.
  13. swimlane-rfc-publication's comment and its moved author lane and `<br>` breaks predated four lanes fitting 390
  px. Done (45514a49): RFC 2026's own four lanes, no breaks, 12.6 px text at 390 with every word.
  14. The stacked form gives each long line its own channel: a parent with many children, or a dense graph, needs
  more than 390 px (the three rows above). A planned capability: lines beside a column sharing channels.
  15. requirement, 390: a field row does not wrap. WCAG 1.4.10's text, "Content reflows without scrolling in two
  dimensions", makes a box 350 px; four criteria with their texts, satisfied by one page, draw 610 px stacked (523 at
  the 12 px floor), the three lines that pass a box each in its own channel and the label notes beside the column.
  By the criteria's names they fit (352 px; 2b1a3e04's test). Left here, not small: a cell wraps at 20 em at the
  least (internal/graph.ts, for every type with compartments), so a narrower floor in the narrow forms moves class
  and er as well, or requirement's Text row loses its name column, which changes every requirement drawing.
- Budgets: FRICTION.md, "lines, step 7 Flowchart, 1,560 -> 1,640, and type swimlane, 150 -> 180", "the graph kit's
  engines, layered, grid and manual -> layered and manual, grid offered by the host" and "bytes, the types that run
  grid, ./Layout, ., and the pages that hold them". The lead's call: grid left the kit's engines (12167b1d), so a
  class, er, state, requirement, use case or agentflow model that names grid gets it where the host offers it
  (`Layout.provide([Layout.grid])`) and is said `unknown-engine` and drawn by layered elsewhere
  (test/KitEngines.test.ts). Those six fell about 5.2 KB gzip each and their 18 rows fall to their measurement; the
  types that run grid, `.`, ./Layout and the pages that hold them rise by about 4.3 KB. 26ab7d78 sets every row from
  bytes.ts at c1d3f712 (24 raised, 18 lowered; step 7's lines 1,640 and swimlane's 180 stand), with FRICTION.md's
  entry for the merge of rewrite eaa52ad3: no row rises from it (`.`: rewrite +0, this lane +5,141).

## Step 14: Character

- The character: docs-app code under apps/docs/src/character, on the package's public exports (the import check
  below). Code lines by bench/lib/loc.ts: Rig 125, Shapes 284, Script 202, Verbs 630, Performer 214, Offers 73,
  Document 79, Stage 40 (r10 §13's modules: 1,647, inside its estimate); the presenter View 718, Dom 191 and main 42
  (951, which r10's table does not list); pages.ts 340, which only the build and the tests run. 2,938 in all, over
  the brief's 1,500 to 2,400 by the presenter and the build's side. The tests: 904 lines in six files.
- The tours: 17 in 11 files under apps/docs/tours, the home page (2), the playground (1), the plain guide (3), the
  flowchart and sequence type pages (2 each) and the six character sheets (1 each, 2 for draws-diagram), every step
  kind used. The plain guide's "Add a step to this page" uses `edit`: it adds a flowchart with a check before Draw it
  to the reader's copy, draws it part by part on the layout as it now stands, says so in the live region, and leaves
  "Undo the edit" in the dock. Two tours follow scroll (the home page's and the guide's custom type).
- The catalog rows, each an example with its snapshots: character-draws-diagram (W12, a flowchart of the format
  render), character-points-at-part (TLS 1.3 from RFC 8446), character-morph-split-merge (a mindmap of the rig, its
  numbers read from Rig.ts), character-on-the-page (a treeview of a sheet's anchors), character-tour (a timeline of
  the home tour, read from tours/index.json) and character-reduced-motion (a timeline of the reduced forms). The rows
  that named "any", "picture" or no type got those types. character-live-edit stays a planned row ("Not drawn yet").
  character-recast is out of the gallery and its search, neither drawn nor planned: the user ruled out "save as cast
  member" ("We shouldn't do the save as cast member stuff").
- Choices the declarations leave open:
  - Anchors: a part key holds `/`, `>` and `#` (`nodes/read`, `edges/read->draw`, `steps/c->s#4`), so an anchor is
    `[a-z0-9-]+` with any non-space run after a `#`, or `ui:<name>`; r10 §5's pattern is narrower.
  - A tour that follows scroll starts only when pressed (DECISIONS 9: offers only, nothing plays unasked); from then
    the page's scroll through its section is its time, backwards too. An edit only plays when pressed: a tour on the
    scroll clock with an `edit` is the problem `scroll-edit`.
  - Split, the character is its pieces: they can wait and speak, nothing else plays until a merge, and a script ends
    whole (`split-open`, with the fix "merge first"). A `point` from too close backs off to its shortest reach first,
    so the arrow's tip lands on the part.
  - The 30 s bound needs no layout: each verb caps its own length (`Script.longest`), and the check sums the caps.
  - The look: ink on the published page; pencil once the reader's copy has an edit (their copy is the draft).
  - Reduced motion plays the same steps to the same end: each verb's reduced form fades out and in where it lands
    (no travel, hops or squash), a point shows a still arrow, a press pulses, and an edit's build shows its parts in
    turn without the travel. So an edit tour ends in the same place in both, which the test checks.
  - The page scrolls once per step that starts off screen (smooth, or at once in reduced motion), from the boxes read
    at scroll end; never on a tour that follows scroll. A class a step put on stays until the next tour, a step cut
    short shows the rest of its parts at the cut, and seeking back takes classes off.
  - Boxes are read on load, resize end, scroll end and page change; steps already placed keep their geometry until
    the next tour (a resize mid-tour can leave one off by the change).
  - Edits: the build checks each edit (the policy; the patched page decodes; each diagram it adds is read, salvaged
    and checked by the library with no error) and renders each block it adds or changes with the page's own view
    (`BlockView`), giving its form classes the block's id (below). The browser accepts a patched page only if every
    diagram on it is one the build checked. Undo is each operation's inverse, read from the page as it stood, in
    reverse order: as small as the edit, so it passes the same policy (a JSON diff of the pages was 145 operations
    for one added block). The same edit pressed twice says the copy has it already.
  - The ask box matches the words of the page's tours and offers those tours. `listening` and `thinking` are states
    of the machine for live mode, which this step does not build; nothing calls a model.
  - The character loads only on pages with tours (11): an inline script imports the chunk after the load event and
    idle, and the chunk fetches the page's cast (`/c/<page>.json`, 0.6 to 30 KB before gzip, the guide's the
    largest with its document and the edit's markup). The cast is not in any byte row; the chunk has its own.
  - The chunk's row counts what bench/lib/docs.ts counts for a page's scripts: character.js and the closure of its
    static imports. The build bundles the character on its own (a second `Bun.build`, no splitting), so the chunk is
    one file with its own copy of Effect, Effect UI and the library's parts it uses, and the character's CSS. Built
    with the pages' entries, as it first was, it shared their chunks and split them: every island page's first load
    grew by about 4 KB gzip (the 33 type pages 4,000 to 4,115 B, /play 4,662 B, the home page 3,374 B; /t/pie
    200,463 -> 204,465 B, its two big chunks of 98,235 and 84,231 B cut into four of 93,187, 58,537, 26,968 and
    7,770), against r10 §10's rule 6 (nothing added to a first load), and its own chunk weighed 147,821 B with the
    shared files. On its own every page is back within 100 B of its step 13 measurement (the pages with tours by the
    loader's tag), but the home page, 624 B more with the six character cards, and the chunk weighs 123,482 B
    (row 135,900, first measured at 163b2e59), smaller since nothing it leaves out is kept for another entry.
    The price: on a page with an island the character fetches its own Effect after idle instead of reusing the
    page's, and the page runs two copies.
  - step 13's search test counts its results on the examples other than the character's; the examples test's set
    check is the shared count-free one (every example a catalog row), and the six character rows are checked in
    test/character.test.ts.
  - apps/docs/src/files.ts takes `appDir` from the module's URL as a string: under happy-dom (the frame test) `URL`
    is the DOM's, which node's `fileURLToPath` refuses.
- The gate, each check in `bun run ready` (the tests stage, but the chunk's row in bytes), each failing once on a
  plant in bench/plant.ts (`bun bench/plant.ts --only character`):
  - apps/docs/test/imports.test.ts: every `effect-diagram` import in the docs app is an export of the package, none
    reaches into `internal/` or by a relative path into packages/, the character's files never name the
    `@effect-diagram/source` condition, no model SDK is imported or depended on, and no file names a model provider's
    API host. Plants: an import of the package's internals; `@anthropic-ai/sdk`.
  - apps/docs/test/frames.test.ts: every tour, in full and in reduced motion, in the character as it mounts
    (`BrowserHost.mount` on the page's markup in happy-dom), frame by frame: a struck page element changes its class
    at most once per touch, no other attribute or style on the page changes, the page's markup changes only when an
    edit lands, and no layout is read in a frame (in the frame callback, or in the painter, which runs on Effect UI's
    scheduler right after it). `BrowserHost.mount` takes its frames from the document's window and ignores a provided
    `AnimationFrames`, so `TestAnimationFrames` cannot reach it: the test fires frames through the window's
    `requestAnimationFrame` on its own clock. Reduced motion is the visible setting, remembered. Plants: an attribute
    written on `main` each frame; a `getBoundingClientRect` in the painter.
  - apps/docs/test/tours.test.ts (r10 §12): every tour decodes and the anchors it names are on its page's markup
    (the build checks the built page too, and fails); at each step's arrival the drawn body is within 2 px of its
    anchor's point, its arrow's tip on the part, or its outline touching the part it presses, measured on the marks
    the overlay draws against the page's targets; stills every 250 ms are byte-identical across two runs; in reduced
    motion each step leaves the character within 2 px of the step's end state, the state the next step starts from
    in either form (body, or each piece while split; breathing moves it up to 1.3 px), and full and reduced end in
    the same page state. Plants: a tour naming a missing part; the body drawn 3 px off; a random breath; reduced
    motion landing 10 px off. The first full plant run found that last plant planting nothing: the check then
    compared the two forms at the tour's end, where the rest after the last step draws the end state in both.
  - apps/docs/test/cost.test.ts (R-CHAR-41): a frame as the painter computes it (the marks, each element's path data
    and opacity, the touches due), each frame timed three times and its least kept, each figure the least of 5
    passes, over 11,407 frames of the 17 tours: median 0.0159 to 0.0161 ms and p95 0.0227 to 0.0229 ms in three runs
    alone at load 7 to 17 (`./node_modules/.bin/vitest run --project docs apps/docs/test/cost.test.ts`), 0.0196 and
    0.0380 ms with three vitest projects beside it as in `ready`; the row `character.frame` passes at twice the quiet
    figures. A first form (one timing a frame, the median of passes) read p95 0.0510 ms inside `ready` against 0.0253
    alone, past twice, which is why each frame keeps its least of three. Plant: the row's figure made 0.000001 ms.
  - The chunk's row in bench/gates/bytes.ts (`docs.chunks`, written by `--docs-rows`), and the chunk checked for
    Effect UI's development code as a page is (it is bundled apart from the pages). Plants: the chunk over its row;
    the chunk with no row; the chunk bundled without the `production` condition; the character imported by the home
    page's entry instead of after idle (the home page over its row). The chunk plant first appended 40,000 letters
    of bench/plant.ts's `noise`, which gzip to 10.6 KB (the generator's products pass 2^53, so its letters fall
    into a cycle), under the row's headroom: it planted nothing. 200,000 of them gzip to 13 KB, which put the chunk
    at 136,756 B against 135,900, too close; it appends 40,000 letters of a 32-bit xorshift (30 KB gzip).
- What the public API lacks, built in the docs app instead (none added to the package; each is an API change through
  FRICTION.md in its own step's lane, the lead's call):
  - R-CHAR-13, a variable-width stroke: the body is a stroke along its spine that thins toward the tail past a set
    length; Shapes.bodyOutline builds that outline itself from `Scene.pointAt` samples.
  - R-CHAR-22 and 23, a live timeline driven by an outside clock: `Motion.live` paces itself on the `Clock`, so it
    can follow neither a frame subscription's deltas nor scroll. Performer.ts gives the same contract (append,
    interrupt keeping velocity, started/arrived/finished events) over a seekable `Motion.timeline` with
    `Motion.reduced`.
  - A path-data writer for one outline: `Svg.write` writes whole scenes, so the overlay formats its own `d`
    (Shapes.pathD, one decimal).
- A bug in the package (not fixed here: step 14 adds no package code): `Responsive`'s form classes,
  `ed-r<i>-<from>` (packages/effect-diagram/src/ui/BoardView.ts:227), are the same on every drawing, and their
  container rules are page-global, so two drawings with different breakpoints on one page show each other's forms.
  It showed when an edit put a second flowchart on the guide; the build renames the classes of a block it renders
  for an edit (`-<block id>`). A per-drawing prefix in the package would fix it.
- For upstream, the user's to file (not filed): Effect UI, `BrowserHost.mount` takes `AnimationFrames` and
  `MediaQueries` from the document's window and ignores ones provided in the context, so a test of a DOM mount cannot
  use `TestAnimationFrames` or `TestMediaQueries` (they reach `TestHost` and `HtmlScene` mounts only).
- The in-browser trace (r10 §10): headless Chrome 4x CPU-throttled, the plain guide's "Watch that text being drawn"
  (a build of the drawing part by part, then a point, a trace and a cheer), 709 frames over 12 s at a 16.7 ms median
  frame gap (scratch script: puppeteer-core's tracing, the renderer main thread's script events against its
  UpdateLayoutTree, Layout, PrePaint, Paint, Layerize and Commit, per interval between animation frames). On the
  character's own bundle (163b2e59), two runs: script a frame median 0.45 and 0.48 ms, p95 1.17 and 1.24, most 3.6
  and 4.6 (the heaviest: the first frame, as the tour starts and the page scrolls to it, then frames with a minor GC
  or a long Effect UI scheduler task); style, layout and paint a frame median 0.84 ms, p95 1.44, most 2.1 and 6.3.
  The flowchart type page's "Build this flowchart step by step", its island running its own Effect beside the
  character's (834 frames): script median 0.29 ms, p95 1.08, most 3.5; style, layout and paint median 0.82, p95
  1.43, most 2.1. No forced layout in any (no Layout with a script stack). r10's target is 1 ms and 1 ms: the medians
  meet it, the p95s are past it by 0.1 to 0.4 ms. Most of the script is Effect UI's update and render of the
  component each frame (the model's time changes every frame); the character's own frame is 0.016 ms unthrottled
  (the bench above). Earlier traces of the guide's tour: 1.03 ms of script a frame while the view built its
  stylesheet and the dock's resting character every render (now once); then 0.68 ms (p95 1.73; style, layout and
  paint 0.99 and 1.82) while the character shared the pages' chunks, a difference the shared Mac's load may share in.
  The layout each frame is the overlay's (SVG geometry); the page is not laid out again by the character.
- rewrite merged into the lane twice: b4f79e19 (ca254d8e; conflicts in NOTES.md, bench/budgets.json,
  examples.test.ts and build.ts's imports, each the two sides kept, then examples.test.ts made rewrite's own, the
  lead's shared lines) and 638ecb0c (d61432c7; NOTES.md and bench/budgets.json). After them, by
  `bun bench/gates/bytes.ts`: the 149 pages within their rows, the home page the tightest at 169,144 of 174,900 B
  (96.7%, with the two example lanes' 64 cards and the six character cards), the chunk 123,482 B as before. The
  tests' form of a type page now draws the example the build draws (its type's first level-1 row in the catalog; it
  had taken the first file by name, now a feature example), and the tests load only the examples their pages draw:
  in happy-dom an example that makes a file URL at load (`fileURLToPath(new URL(...))`, drag-choices-sheet's code)
  gets the DOM's `URL` and fails.
- Not built here, left planned: swimlane-character-edit and agentflow-character-turn, which ex-graphs-grid left for
  the character, draw its live, model-written turn (an agent endpoint, a model's score validated with one retry),
  which this step does not build: nothing calls a model. genui-page-edit, which ex-features left for "step 14's
  patches": the reader's-copy half is the plain guide's edit tour, the author's draft is not built. The brief's rows
  are the six above (character-live-edit stays "Not drawn yet", character-recast out). The check that the six are
  drawn and those two are not lives in test/character.test.ts; examples.test.ts's set test is the shared one.

## Step 13: examples (ex-charts-maps)

The 26 §A rows of pie, xychart, radar, quadrantChart, sankey, venn, wardley, cynefin, railroad and packet that the
docs lane left: 23 drawn, 3 planned, and item 6's quadrant fix (family 8e). The lane merged rewrite at eaa52ad3
(the graph and grid examples and step 14's character) before its own-data rows. The choices the guide and the
catalog leave open:

- Features: as the lanes before, a format facet (`mermaid`, `yaml`, `json`) joins each, and a catalog facet stays
  only where the page shows it: `pin` left pie-effect-versions-in-use and radar-energy-mix, `drag` left
  quadrant-languages-admired-desired (quadrantChart's points have no value drag: Drag.generate offers only "Put it
  back"), `zoom` left sankey-entry-bytes, and `look` left packet-tcp-header, venn-types-three-tools,
  wardley-effect-ecosystem and cynefin-hbr-2007 (packet, venn, wardley and cynefin take no look rules). The sheet
  does not show the `look` field, so a look these examples use is in the text, as Mermaid front matter
  (`look: rules:`), which the reader takes.
- Own rows cite the commit they were read at. Their facts come from apps/docs/scripts/charts.ts (one script, as
  features.ts is for ex-features): layout time by bench/measure.ts against the time rows, each of five entries'
  bytes by module (bench/lib/bytes.ts's build and Bun's metafile), every module export and who names it, six counts
  per type from its public members, the checks that failed in rewrite's history, and the character's dependencies,
  imports and tours. The catalog's "own:" sources named main (src/draw/Format.ts, the 2/5/15 ms layout budget,
  bench/bytes.ts); each is refreshed to rewrite's: the time gate's quiet figures at ratio 2, bench/gates/bytes.ts,
  `Diagram` members for the "registry".
- The rules the own rows place by, each in its file: radar-types-capabilities draws radar-types-two-files' five
  types and xychart (the type with the most lint checks of its own), and its look gives XY chart a colour of its
  own, since radar's palette has five and draws a sixth curve in the first colour dashed (finding 7);
  venn-exports-used counts a name as used where a file imports it or reads it off a namespace import, type-only
  imports left out, over the module entries (the root, the 132 type entries and internal/ left out);
  cynefin-ci-failures takes each sentence of a rewrite commit message that says a check "failed" or names a finding
  of r11's audit, plants left out (a plant's baseline kept), and places it by cynefin-library-problems' rule read
  off the sentence: a named fix (tsc's TS6133, the pure gate) clear, a law with its failing sample complicated, the
  render audit complex, nothing ran (a module or function that would not load, a render that threw) chaotic;
  wardley-docs-character keeps wardley-diagram-on-page's rule and adds a stage for what has no release (0.1: the
  docs app is private and unversioned), so its docs page sits at genesis where the docs lane's sits at 0.3 with the
  library; sankey-entry-bytes shares each entry's gzipped bytes out by its modules' minified bytes (gzip does not add
  up by module), a module a tenth or more of some entry its own node.
- The character's facet: wardley-docs-character has a tour of its own (tours/e-wardley-docs-character.json: it
  points at itself on the map, traces the score's line to the library and points at the browser), so the page
  shows the character; tours.test.ts and frames.test.ts play it with the others.
- Sources replaced or read by hand, each said in its file: Snowden and Boone's HBR article is behind a paywall, so
  cynefin-hbr-2007 takes its examples from Wikipedia's "Cynefin framework" at revision 1384074521 (CC BY-SA 4.0);
  LLNL publishes its 2024 energy flow chart as an image only, so sankey-us-energy-flow's flows are transcribed from
  its labels (the one unlabelled band left out); America's Finance Guide draws on the Monthly Treasury Statement,
  so sankey-federal-budget reads Table 9 through the Fiscal Data API (its headings' amounts come as the string
  "null" and are summed from their lines); EIA's FAQ table (pie-us-electricity) and Stack Overflow's 2025 results
  (quadrant-languages-admired-desired) are transcribed from their pages; the rest are files as published (NOAA,
  NASA GISS, OWID's CSVs, npm's APIs, the RFC figures, Mermaid's docs, pele's tarball).
- apps/docs/src/figure.ts reads an RFC's header figure (RFC 791's `+-+` style) into fields, so the three packet
  headers' widths are the figures' own; RFC 9000's figure, in its own notation, is read in its example.
- xychart-effect-downloads is an Effect program (examples/code): HttpClient asks npm for a year of daily
  downloads, the weeks are summed and drawn; the code test runs it on a client layer that serves the committed
  answer, so nothing is fetched.
- Planned, with what each lacks: railroad-json, railroad-uri-abnf and railroad-semver need a railroad that breaks a
  sequence inside a choice, an optional or a repetition into rows (at 390 px they need 458, 563 and 575 px); the
  catalog's `needs` says so.
- Item 6 (quadrantChart, `Step: 8e`; 3eedc739, 89779a80): a quadrant's name may sit at its tile's top, foot or
  middle (only the middle when no points are drawn); the placement chosen leaves the fewest names under a point's
  label (weighed twice) or dot, then moves the fewest names. QuadrantChart.test.ts holds the docs' model at 390 and
  1440 px and the twelve most populous countries with titles at 390. quadrant-types-lines-examples declares no
  overlap now (bc29c9ab). typeDraw for quadrantChart 0.191 -> 0.221 ms against the charts row's 0.15 x 2 (bun
  bench/measure.ts --only typeDraw --types quadrantChart,pie; pie, unchanged, moved 0.223 -> 0.303 between those
  runs at load 20 to 30). With fixedText metrics at 390, quadrant-life-gdp still has a label on a name.
- The gallery grows: the home page weighs 179,867 B against its 174,900 row (bun bench/gates/bytes.ts after bun run
  docs:build), raised to 179,900 through FRICTION.md. Every gallery entry carries title, story, cite, url and
  `head`, the text's first six lines; xychart-keeling-curve's six held both 824-value series lines (5,627 B gzip),
  and with its accessible description and axis titles one (3,205 B). The 23 new pages have rows (`--docs-rows`).
- r11's render audit over the 23 examples and quadrant-types-lines-examples (bench/audit/audit.ts --inputs, a probe
  drawing each as its sheet does, apps/docs/src/draw.ts prepareExample, in its look): 0 errors; clean at 390 px 21
  of 24, at 768 23, at 1440 24; no text under 11 px and none wider than its room at any width; no text under 4.5:1
  in any scheme (lowest 5.06:1); 55 of 129 lines under 3:1 in light, 54 in dark (gridlines, graticules and
  separators; every series line passes its type's own 3:1 check); no overflow or overlap in Verdana, Arial,
  system-ui or Times, none clipped in Geist. The three not clean at 390 are the packets: the audit counts words
  against the plain drawing, whose grid repeats a field's name on each row it spans and writes bit numbers, where
  the 390 px list writes each field once with its range (2-3, 8-39); no field is lost. At 768, packet-tcp-header
  drops three flag bit numbers (104, 106, 108).
- Findings, silent unless said (example, type, width):
  1. sankey-federal-budget, sankey, 390: the outlays' labels sit over the bands, and "Veterans Benefits and
     Services" meets "12 other functions, net" (reported `overlap`, declared); the middle column's "Fiscal year
     2026" sits partly under its own bar, unreported.
  2. sankey-us-energy-flow, sankey, 390: the inner columns' labels run across other columns' bars, unreported.
  3. pie-src-by-area, pie, 390 and 1440: a slice under half a percent (fonts) is written "0%".
  4. xychart-gistemp, xychart: the Mermaid writer drops series ids and writes a gap (null) as 0, silently; the
     example is YAML for that reason.
  5. xychart-keeling-curve, xychart, both widths: a line draws a dot at every point, so 824 points bury the
     seasonal cycle under dots.
  6. xychart, numeric axis: years are written with a thousands separator ("1,960"), in xychart-gistemp,
     xychart-keeling-curve and format-csv-series; xychart-effect-downloads' axis line sits at its lowest value
     (about 4.1), above the 0 tick.
  7. radar-types-capabilities, radar, both widths: a sixth curve takes the first curve's colour, dashed, and the
     legend's swatch shows no dash, so the two read alike there (the example's look works round it). Look rules
     set a curve's colour and dash but not its stroke width or opacity.
  8. wardley-effect-ecosystem and wardley-docs-character, wardley, 390: a link crosses a label ("Effect UI";
     "Score" and "effect-diagram"), and wardley-docs-character's "Character" label sits across the visibility axis,
     unreported.
  9. quadrant-languages-admired-desired, drag-quadrant-guess: quadrantChart has no value drag for a point.
  10. The gallery's `head` (apps/docs/src/build.ts) takes six lines whatever their length: 17 entries' heads pass
      300 characters, and capping them there gives the home page back 3,777 B (FRICTION.md).
- pie-src-by-area and the docs lane's own rows read examples/data's src-lines.json at 7501d5c2; facts.ts rewrites
  every such file at once (and the snapshots of the examples that read them), so it is not run here: the lead's
  call.
- Upstream issues: none found for an upstream project.

## Step 13: docs weight

Lane docs-weight, from rewrite eaa52ad3. A page's bytes are weighed as bench/lib/docs.ts weighs them: its HTML,
site.css, and each entry script with its static imports, gzipped at level 6. The "before" figures are rewrite
eaa52ad3's build. The "after" figures are the lane's at 669ce205, by `bun bench/gates/bytes.ts --docs-rows`.

- Pages, before -> after: the gallery 172,592 -> 25,504 B; the playground 467,052 -> 7,998; the 33 type pages
  188,012-232,233 -> 5,984-14,773 each (6,944,952 -> 314,571 in all); the six boards' pages 195,949-208,080 ->
  162,692-174,823; the plain guide 10,731 -> 10,768. The other 126 sheets are unchanged, except two custom-type sheets,
  custom-commit-calendar (10,450 -> 10,577) and custom-coverage-matrix (20,124 -> 20,274), whose drawings now carry a
  description. All 168 pages together: 9,974,286 -> 2,538,612 B.
- Islands that start on first use (src/islands/load.ts). The brief asked this for the gallery's search. The room and
  the playground use the same loader, because their first load otherwise carried Effect, Effect UI and their state.
  On first use the room fetches 89,940 B of code and 117 of state, the playground 146,952 and 4,976, the gallery
  112,071 and 43,330. The page itself loads the server's HTML and a loader, gzipped: 851 B for the gallery, 757 for the
  room, 2,044 for the playground (which holds the addresses of its 33 readers). The island's code and its state (a JSON file
  named by the place's `data-state`, with a content hash) load the first time a reader focuses or presses one of its
  controls. They load at once when the address asks for what the island shows (`?q=`, `?text=`, `?format=`,
  `?type=`, and the gallery's facets). Effect UI's HtmlHydrate keeps what was typed or slid in the meantime. It drops a
  click, so the loader presses that button again once the island has adopted the page. To start an island at once,
  call `onFirstUse(name, true, ...)`.
- What the gate weighs is a page's first load. Code and state that load on first use are not weighed (budgets.json's
  docs note, the README). dist/pages.json lists those scripts as the page's `later`, and the gate searches them for
  Effect UI's development code (bd062364). A plant shows the search catching a marker in the gallery's island.
- The room (item 1) draws its forms at build time: the scenes Diagram.responsive makes between 320 and 1440 px, in
  Responsive's container queries (views.ts `room`). The island (islands/Room.ts) is only the slider, which sets the
  box's width. For all 33 types the forms are the same scenes as before (a scratch comparison of the two builds). One
  thing a reader sees changed: forms now cut from one to the next where they used to morph. The Figure's morph needed
  Diagram, Layout and Motion in the browser. Bringing it back on first use is the lead's call.
- The playground (item 2) splits its reading by type. src/readers.ts names the types a text can reach (a Mermaid
  keyword, a line form's header, JSON's `type`, the type picked for JSON or YAML). Each type's codec is a chunk of its
  own, and islands/PlayRead.ts (reading, salvage and Figure) loads with the first text read. The first text, the
  flowchart's guide example, is read and drawn at build time (src/playStart.ts), and its forms travel in the props.
  On first use the island loads the flowchart's reader as well, so the reader's first edit does not wait a second
  time. test/readers.test.ts holds that reading with only the named readers gives the same outcome as reading with
  all 33: every example, each type's guide example, and the edge cases.
- Bundles by group. Each group of entries is built on its own: the boards together, each first-use island alone,
  the character alone. Bun.build splits a build by module across all its entries. With the islands' dynamic chunks
  in the boards' build, the boards' shared chunks split further, about 5 KB more on each board's page. The cost: each
  group carries its own copy of Effect and Effect UI, so a reader who goes from a board to the gallery's search
  downloads them again.
- Alt text (item 4). A gallery thumbnail's alt is the first line of Diagram.describe, written into the search entry
  at build time. That line is the drawing's summary; the lines after it list parts. The home page grew by 5,772 B for
  it: 132 alts, a median of 114 characters, at most 561. A drawing's scene already carries Diagram.describe's text,
  since every built-in type writes it there. draw.ts `described` fills it in for a type of an example's own, as the
  three custom-type examples write none.
- A type's codes (item 4b). The page lists what its type declares beyond the library's own (`Diagram.codes`: 46
  codes in nine types), with each code's severity, summary and fix, in place of the codes its examples raised. A type
  that declares none says so. Both forms link the plain guide's list of the library's 31.
- BoardView's description (item 5b, Step: 12). The renderer writes the Markdown blocks the library's descriptions use
  (paragraphs, headings, nested lists, tables) without Effect UI's parser. Marks inside a line stay literal text.
  Effect UI's parser made www.example.com in sequence-dns-recursive's description a link; it is now plain text. Two
  FRICTION.md entries raise step 12's lines row (980 -> 1,050) and the bytes rows `./ui` (27,900 -> 28,600) and the
  board page (84,900 -> 85,600). Those bytes rows weigh with Effect outside, so the parser never counted in them and
  the renderer counts in full. As the docs ship the pages, with Effect inside, each board's page is 22.9 KB lighter.
- YAML errors (item 5c). A YAML text that does not parse reports its line and column. The line is the one Effect's
  YAML names (`at line N`), spanned from its text to its end. Inside a flow collection the error gives an offset
  (`at flow offset K`), and the span is the character it counts to. That character lies on the line where the fewest
  lines that fail with the same message end, counted from the bracket whose collection, read alone, fails with the
  same message. An error with no place gets that line. The message leaves the place to the span, and the playground
  shows "(line N)" as it does for Mermaid. YAML that parses into a model that does not decode keeps the decoder's
  message, with no span.
- plant.ts (item 5d, Step: 15). Its incompressible text comes from a 32-bit xorshift, and `firstRow` takes its step
  from the caller.
- Rows (item 5). `--docs-rows` lowered 42 docs rows to their measurement plus 10% at 669ce205 (3c4fa7f3): the
  gallery, the playground, the 33 type pages, the six boards' pages and custom-route-strip. No docs row rose.
- For upstream, the user's to file (none filed): Effect's `effect/encoding/Yaml` gives an error's place only inside
  the message text. Inside a flow collection the place is an offset from the collection's bracket that skips
  indentation and comments. A caller that wants a line and column has to parse again (reading.ts `yamlAt`). A
  structured line and column on the error would remove that.
- The character's frame time is judged in the release run (Step: 15, after the lane merged). bench/release.ts has a
  `character` stage that runs apps/docs/scripts/frame.ts and judges its median and 95th percentile frame against
  `character.frame`, as `behind` judges drag.behind. The script computes the same frames the same way as before
  (test/frame.ts, shared): every frame of every tour, each timed three times with its least kept, each figure the
  least of 5 passes after a warm one. test/cost.test.ts now only plays those frames, untimed, in `bun run ready`. The
  script runs under bun, as the other release scripts do. PLAN.md keeps node to vitest's host and the bench's
  consumer rows, and the row was first measured under vitest, that is, node. The figures come out alike: at load 12,
  bun gives a median of 0.0158 ms and a p95 of 0.0200 against the row's 0.016 and 0.0228. At loads 40 to 51 both
  runtimes varied, bun from 0.0159 to 0.0370 (median) and 0.0207 to 0.0499 (p95), vitest from 0.0173 to 0.0337 and
  0.0415 to 0.0478. So the row's quiet figures stand. The plant "character: a frame over its budget" now fails
  `bun bench/release.ts --only character`. release.ts's plant stage reads a two-word stage (`release.ts behind`),
  which it used to skip.
- The room's morph is back as code that loads on first use. When a type page's slider first moves, the room loads
  `islands/RoomMorph.ts`, bundled on its own as `assets/room-morph.js` (7,563 B gzip), and the page's forms. The forms
  are a JSON file the build writes, each scene without its description: 17 files, from 1,872 B gzip (journey) to 7,354
  (architecture). The 16 types whose one-liner has one form get no file and load no morph, since nothing would play.
  From then on, each change of form plays for 200 ms: `Motion.between` the scene on screen and the form due, each frame
  written by `Svg.write`. Until it loads, the box cuts as before.
- Why Svg.write and plain DOM, not DiagramView in an Effect UI root, which I built first. That morph, bundled with
  the room's island, made a 10,454 B chunk. Splitting the island's code with it also put a bigger preload map in
  room.js, the loader every type page loads up front: 45 B more on each type page's first load. Bundled on its own,
  it would carry a copy of Effect UI. Svg.write with `Motion.between` bundles alone at 7.6 KB and leaves the room's
  chunks as they were. A type page's first load is the same files, differing only in two content hashes (the room
  chunk's name in room.js, the state file's name in the HTML). Their digits gzip 3 to 5 B differently.
- The trigger is a plain `input` listener (Room.ts's `morphOnFirstMove`), which the island adds before it hydrates,
  so the move hydration replays counts too. An Effect UI command from `update` (`Command.make`, `Command.asNoop` and a
  flag in the model) added 2,127 B to the island's chunk. The listener adds 209 B.
- Reduced motion keeps the cut, and the morph does not load. `Motion.reduced` of a change of form would cut every move
  and cross-fade what enters and leaves over 150 ms, and it adds 2,371 B, because it brings the timeline's code. The
  preference is read at each move: a reader who stops asking loads the morph at the next move, and one who starts
  asking while it is loaded gets cuts.
- The frame stands in the forms' place, in flow, so the box's height follows it. The forms are hidden (not their
  description), and the frame's layer is hidden from assistive technology. Frames are drawn in animation frames,
  never in the ResizeObserver's callback, so a frame's height never resizes what the observer is reporting on.
- A frame never scrolls. A scene between two forms carries the second form's fit, which says nothing of its own
  width. Sized by it, as the board's old `Figure` sized its frames, a frame came out 627 px wide in a 302 px box: the
  Chrome check caught it. Requirement's narrowest form, the one form that keeps its width past the box's (357 px,
  laid out for 320), is drawn to the box's width while a change plays.
- In Chrome, a change plays at 60 frames a second: 12 frames, each 16.7 ms apart, and no long animation frame.
  Setting a form's SVG as the layer's markup takes 0.3 to 0.5 ms (flowchart, architecture, swimlane).
- A gallery card's alt text is now `Diagram.describe`'s first sentence, at most 125 characters (draw.ts `altOf`). It
  was describe's whole first line: 27,935 characters over the 158 cards, a median of 126 and as many as 1,551
  (sankey-us-energy-flow, which lists every flow). Now it is 14,684, a median of 96 and at most 125: 79 cards are cut,
  and none needs the ellipsis. The gallery's first load went from 28,268 to 23,559 B gzip (`bun bench/gates/bytes.ts`
  and dist/pages.json, at ffafef5b and with the cut), as its HTML went from 103,595 to 90,334 characters. The gallery's
  state, fetched when it hydrates, went from 54,985 to 51,096 B. No other page moved by more than 10 B: the commit each
  page's footer names and the chunks' names changed. The example's page keeps the whole description.
- How the cut reads describe's sentence, which the declarations leave open. The first sentence ends at a `.` `!` or
  `?` that a space and a capital follow, but not at a `.` after a number or in an abbreviation (`1. Determine`,
  `U.S. citizen`). A first sentence over 125 characters is cut at a clause boundary. Describe's sentence is a head
  (`<title>: a <type> of <counts>`), often with a list after a colon, its items split by `;`, or by `,` when no `;`
  is. The cut keeps the most whole items that fit (`starting: A request arrives; Target URI matches? §4; Forward the
  request.`), else the most of the head, before a bracket if need be (`a git graph of 11 commits on 5 branches.`), and
  closes with a full stop. It never ends inside an item (`starting: c to s`, of `c to s: ClientHello + key_share`) or
  on a lone word before a colon (`starting:`). With no boundary that fits, it would end at a word, with an ellipsis. A
  sentence that fits is kept as describe writes it, so two alts end with no stop (block-css-box-model,
  xychart-keeling-curve).
- Two things in the library's describes, left as they are. A label's line break goes into describe's text as it is,
  so usecase-gtfs-realtime's first line ended at `Trip`, of `Trip\nupdates`. The alt runs a line that ends inside its
  sentence on into the next, up to the list of parts after it, and reads `...: Trip updates; Service alerts.` And
  sankey's describe, for a diagram with no title, starts `a Sankey diagram`, where the other types write
  `A flowchart`, so sankey-us-energy-flow's alt starts with a small letter.
- With rewrite d0d457b6's 184 cards (merged at 1e2ace1f), the alts hold 17,242 characters where they held 33,580, a
  median of 97 and at most 125, and `/` measures 23,763 B gzip against d0d457b6's 28,820. Its row is lowered from
  28,900 to 26,200, with the win-back in ex-features-2's FRICTION entry. One new card's alt says little:
  testing-property-models draws a generated flowchart, and describe gives that model's own generated description,
  `~+F$t_>9`, which is also all its page says. drag-quadrant-guess's page says the description of the board's start,
  with Rust moved to the middle for the reader's guess, not the example's model's, which the card draws.

## Fixes (lane fixes)

Choices where the declarations are silent, by the brief's item.

- 2, `Agent.read`: when both readers refuse, the Mermaid reader's problems come first only where a Mermaid codec served
  takes the first line's word (`codecs.some((c) => c.keyword === word)`); text whose first word names a type with no
  Mermaid codec (the line form's own types) says the line form's message alone, as before.
- 3, `guide --type`: `GuideResult.codes[].code` is `Problem.CodeSchema` (a built-in code or a type's namespaced one),
  the shape `Problem.Problem.code` already has; the 31 literals could not hold `pie/empty`. bench/codes.ts reads each
  type's `Diagram.codes` by importing its folder's index and taking every export that carries the Diagram brand; the
  MIGRATING.md table it writes did not change (the same 46 type codes were mapped before, by their source).
- 4, `draw <file>`: the PNG goes beside the diagram when `--as` is png (given or by default) and neither `--png` nor
  `--svg` names a file: the file's last extension, if any, becomes `.png` (`a.mmd` to `a.png`, `dir.x/a` to
  `dir.x/a.png`). `--as svg` with no `--svg` still prints the SVG in the answer, as before. A PNG asked for this way
  and not drawn exits 1 like one asked for with `--png`. Every command that writes a file prints its path as `wrote`
  in the answer, after the write; a write that fails prints no answer, only its line on stderr.
- 5, failures: every subcommand's handler (the verbs, `mcp` and `types`) says a failure or a defect in one line on
  stderr, `effect-diagram: <what>`, marks it reported (`Runtime.errorReported`) so `runMain` logs no stack, and the bin
  exits 1. A file that can't be read or written names its path and the reason (`no such file or folder`,
  `permission denied`, else the system's description); a failing check names the diagram file and its first error,
  with the count; a flag's JSON that doesn't parse names the flag; anything else is its message with newlines folded.
  An invalid invocation (a missing argument, a bad flag value) is one line too, through a presenter in the bin, and no
  help is printed on stdout, where the answer goes; `--help` prints help as before. Problems stay on stdout as the
  answer: stdout holds only the answer's JSON, stderr only the line, and the exit code says whether the command did
  what was asked.
- 5b, `check --fix`: each round applies, in order, every fix `Diagram.problems` offers for the diagram's JSON form
  (internal/patch.ts's plain apply, against the document as each fix leaves it), until a round changes nothing (at most
  20). Salvage's removals are never written: a `dangling-ref` whose fix removes (no other id to retarget to, so its fix
  is salvage's own removal) is left in the file and in the answer's problems. Every other fix a problem offers is
  applied, removals a rule itself offers included (a code whose catalog `fix` says "removes it"), as ESLint and ruff
  apply the fixes their rules offer. The file is written only when a fix changed it, in its own form: JSON as it was (wrapped
  or bare), the line form through `Lines.print`, Mermaid through the type's writer; where that form can't hold the
  fixed diagram, nothing is written (the follow-up's item 2, below; it first got JSON `{type, model}`). The answer is
  the check of the fixed diagram, so it lists what no fix changed and carries its salvage in the `--reply` form asked
  (lines by default; `--fix` no longer forces JSON), and errors left exit 1. `edit --write` writes through the same
  function.
- 5b, superseded lines: "## Step 11: Png, Agent, Cli"'s output item ("A check with errors exits 1, unless `--fix`
  wrote the salvaged diagram"; Mermaid "refused when Mermaid cannot hold it") and "## Step 13: examples
  (ex-features)"'s finding "CLI: `check --fix` writes the salvaged model" say what `check --fix` did before this lane;
  the item above supersedes them, and they stay as history. `check --fix` and `edit --ops fix.json --write` now write
  the same file: the docs' cli-fix-yaml asserts it (apps/docs/test/code.test.ts), and the plain guide says so.
- 5b, for the lead (done by the follow-up's item 3, below): `dangling-ref` retargeted to `Keys.nearest` however far,
  so `check --fix` retargeted a far name too (`write -> qqqqqqqqqqqq` became `write -> check` on the docs' flow).
- 6, the face: bench/fonts.py writes fonts/geist-sub.woff2 itself when given Geist's whole variable face (Geist 1.800
  from google/fonts, `ofl/geist/Geist[wght].ttf`, which is not committed: 165 KB). The subset it writes for r11's
  characters equals the committed one in glyph order, outlines (all but `.notdef`, which is drawn only for a missing
  glyph), variations, kerning and widths at 400, 500 and 600, so the five glyphs added change no other measure.
  Geist has no glyph for ✓ ☆ ♥ ⟶ ␣ ⚙ ❤ or emoji. Railroad's `␣` and quadrant's `⟶` are characters the face has now
  (the follow-up's item 5, below); what authors write outside it still draws tofu in a PNG (a browser draws it from
  its own fonts), and test/Face.test.ts lists it by the input that first draws it.
- 1, text on authors' colours: `Scenes.legible` runs in the pipeline's finish after the repaint, on every draw. It
  judges a label only where an author's colour is involved, as its own colour or under it (a fill the palette doesn't
  name); a label on the look's colours alone is the look's (the looks audit holds it). What a label sits on is every
  filled shape drawn before it under its centre, each composited by its opacity and alpha over the last, from the
  canvas up, as `Scene.lint` measures. A label the look paints that reads under 4.5:1 in a scheme takes, in that
  scheme, the first that reads of its own colour, the look's `text`, `textOnAccent`, black and white; when the light
  and dark picks differ it gets a swatch of its own, `ink-<light><dark>` (`ink-00000003060d` for black in light and
  the look's dark textOnAccent in dark), and black or white in both schemes is written as itself. An author's text
  colour is never changed: under 4.5:1 it is said `low-contrast`, a warning at the part, once a part, naming the colour
  as written, the ground and the ratio in the first scheme it fails (`nodes/a#label (#ff8888) on #ff0000 in light is
  1.74:1, under 4.5:1`); a drawing that says its own contrast (venn, radar, xychart) is not said again.
- 1, the rail form (flowchart at 390): it draws no fill behind its label, so a label whose author set a fill takes the
  look's `text` there, the author's text colour too (that colour was chosen for the fill: `style hub
  fill:#005ea2,color:#ffffff` drew white on the white canvas). A text colour set with no fill is kept and judged on the
  canvas.
- 1, its cost: legible runs on every draw; a scene with no colour the palette doesn't name returns at once. Otherwise a
  label on the look's colours costs a scan of the authored shapes drawn before it, and one over an author's fill
  composites what is under it once a scheme. Whether a shape covers a label's centre is told by geometry where it can
  be: a rectangle's box, an ellipse's equation (exactly, where the flattened outline was within half a pixel), a closed
  path's outline flattened only near the point (a cubic whose control points' box is clear of the point crosses a ray
  from it as often, oddly or evenly, as its chord), then the even-odd test (`inside`, not `distance`). `bun bench/ab.ts
  --a <the lane at 6aede847, before legible> --a-probe <its bench/probes/rewrite.ts> --only typeDraw --types
  sankey,pie,block,state,quadrantChart,flowchart,sequence --rounds 9 --report-only` (load 20-25), warm: block 1.032,
  pie 1.051, quadrantChart 0.991, sankey 1.229, state 1.105, flowchart 0.966, sequence 0.983 (legible's first
  version: block 1.318, state 1.219, quadrantChart 1.141 at 3 rounds, load 15-18; after the first speed commit,
  e85d0fab, sankey 1.291 and pie 1.104 at 9, load 27-31). Against today's main, `bun bench/ab.ts --only typeDraw --types sankey,pie,block,state,quadrantChart --rounds
  9 --report-only` (load 19-22): every pair under 1, pie's warm draw the nearest (0.982), but block's first call,
  1.162, which the lane's base shows too (1.123, `--b <the lane at 6aede847>`, load 31-33). The types whose bench
  fixture has no colour the palette doesn't name (28 of the 33, by scratch all.ts) pay the early return alone.
- 1, for the lead (done by the follow-up's item 4, below): pie wrote its share labels' colour as a literal (#000000
  on a light slice) and treemap its own, so legible took them for an author's and judged them on every draw.
- 1, superseded: treemap's own `inkOn` read only hex colours, so on a palette name (an author's `fill: muted`) it wrote
  #1a2028 in both schemes, 1.02:1 in dark (the lead's finding, with the ishikawa head at 390 on accentTint). By the
  lead's call it is gone (0c8e2ee8, below).
- 1, `ink`: an author may fill a part with a palette name (`fill: accent`, Look.Style: "palette names or CSS
  colours"), which the scene carries as a token like the look's own, so legible could not tell it from one: the look's
  text on `fill: accent` read 3.02:1 in light and 1.74:1 in dark, unjudged. A type that draws words on a fill the
  author chose and no text colour now paints them `ink` (the graph kit's node labels and compartment rows; treemap's
  names and values), and legible gives an `ink` label, wherever it lies, the first of the look's text colours, then
  black and white, that reads 4.5:1 on its ground in each scheme, the ground's tokens read as their colours in light
  and in dark (textOnAccent on accent; the look's text on muted and accentTint; an `ink-` swatch where the two
  schemes' picks differ). `ink` never leaves the pipeline: every draw runs legible in the finish, and the scene's
  palette has no such token. A scene with `ink` in it doesn't return at once, so a type's own fill rule with no text
  colour (ishikawa's effect, which the list form at 390 draws through the graph kit) now pays legible's walk for its
  labels. Group captions keep `text2` and are judged only over a colour the palette doesn't name: an author's
  palette name under a caption is still the look's to legible. Bytes: FRICTION.md's entry for ./ui and the gitgraph
  page.
- 3b, both forms (the lead's call): `Keys.counted(n, one, many)` takes the word for one and the word for many, as
  ICU plural messages do, and makes no plural itself; the 25 types that count, and treemap ("1 leaves" until c12d53ef,
  which the test's cut to each list's last part shows), pass both. The test holds every count word to a table of its
  two forms (no English rule) and lists any count word the table lacks. pie, sankey, quadrantChart, venn and radar
  still write theirs inline (`n === 1 ? "" : "s"`, radar's `ax${k === 1 ? "is" : "es"}`); they agree, the test holds
  them, and moving them to counted is the lead's call (quadrant's folder is an example lane's). The item below is the
  first version.
- 3b, count words: `Keys.counted(n, one, many = one + "s")` (internal/keys.ts) says a count with the word that agrees
  with it, and every type's `describe` hook counts with it, as Diagram's catalog words now do. The count words were in
  the hooks, not the catalog's words (which already said "1 group"): 25 of the 33 hooks wrote fixed plurals, so the
  fix is one line in each, in folders other lanes own too (architecture, block, gitgraph and requirement, the example
  lanes'; gantt and treeview, fixes-b's), committed one family at a time. Words the hooks already wrote right (pie's
  slices, quadrant's points, sankey's flows, venn's sets, radar's) are left as they were, and "series" is the same
  for one and many. gitGraph's merges read "1 of them a merge". The test cuts each list of the guide example to its
  first element, which can leave a line naming a part that is gone; describe only counts, so that is enough.
- The follow-up, 1, the merge of rewrite eaa52ad3: the trees family measured 1,474 code lines at the merge against its
  rows' 1,470 (rewrite's share +7, in treemap; the lane's +4, count words) and the gitgraph page, draw only, 23,928 B
  against 23,900 (rewrite's +32 B, the lane's +599 B, legible). By the lead's call each row is set from the merge,
  rounded up: treemap's lines row 480 -> 490 (the family's rows 1,480), the page 24,000; FRICTION.md's merge entry has
  both sides' shares. The lane's own commits since hold the trees family at 1,470, under its old rows.
- The follow-up, 2, a file's form: `check --fix` and `edit --write` write a file only in its own form. Where that form
  can't hold the diagram (Mermaid's writer fails or reports an error, or no Mermaid writer for the type is served; the
  line form's printer, which cannot fail, likewise), nothing is written, the answer is printed as ever with the fixed
  or edited diagram, and the command exits 1 with one line on stderr in the form every refusal takes:
  `<file>: 1 error, the first unsupported at /: not written: the file is Mermaid, which can't hold the fixed diagram:
  <the writer's message>`. For `check --fix` the refusal comes first, before the errors no fix changed, so the line
  names it. A Mermaid file reads only when it has no errors, so `check --fix` changes a Mermaid file only through
  fixes to warnings (quadrantChart/class, xychart/axis, gantt/no-end and the like); the test's case is quadrant's,
  whose reader takes a bare point name holding a quote that its writer can't quote.
- The follow-up, 3, the reach: a dangling name retargets only to the nearest id within max(1, floor(len/3)) edits
  (`Keys.inReach`), counted as the optimal string alignment distance: an insertion, a deletion, a substitution or a
  swap of two neighbours is one edit, so `dnoe` is one edit from `done` (two by Levenshtein, past its reach of one).
  Past it, the fix is salvage's removal, which `check --fix` never writes. architecture's align check, which makes its
  own `dangling-ref`, takes the same reach. Testing's arbitrary models connect their random references with no reach
  (`Check.problems`'s `reach`, Infinity): a random name is rarely within reach, and removing the rest would leave the
  laws few references. The other nearest-name fixes keep no reach: wrong-value's choice (one of the Schema's own
  literals, and the value must change to one), unknown-field's field, unknown-engine's engine and quadrantChart/class's
  class; for the lead, if a far guess there should go unmade too. The docs' check-gantt-missing-dependency
  (`v24curent`, five edits from v24c, reach three) now shows the removal; its story says why. The reach costs 69 to
  144 B in the ten byte rows that check references, each raised 100 B (FRICTION.md, with the swap's share, 14 to 22 B).
- For the lead (found with the follow-up, 3): `effect-diagram check far.json --fix` with no `--type` on a JSON
  `{nodes, edges}` with no `type` field reads it as `info`, whose fields are all optional: exit 0, `"ok": true`, two
  unknown-field warnings (nodes, edges), and `--fix` writes nothing; before the follow-up too (81b8dc1f). Cli's
  readFile takes the served type whose problems hold the fewest errors, ties to the first served: as an info the file
  has none, and as the flowchart it is it has one, the dangling name `--fix` is for. Counting unknown fields with the
  errors, or refusing a JSON with no `type` when no type takes it without errors, would choose the flowchart or say
  so; not changed here (`--type flowchart` reads it as one).
- The follow-up, 4, pie and treemap: pie's share colour is the first text token that reads 4.5:1 on its slice in every
  scheme, else a swatch the pie makes of the first of the look's text, textOnAccent, black and white that reads in each
  scheme, named as legible names its own (`ink-<light><dark>`) and handed to the scene's palette (Chart.finish's
  `palette`), so a pie with no author's colour is all palette tokens and legible returns at once. A swatch is the
  look's at the draw: a board's paint-only restyle repaints the scene and keeps it, as it keeps legible's own.
  Treemap's words were already tokens (0c8e2ee8): `text` and `text2` on its own fills and `ink` on an author's.
  The lead's `s.color ?? "text"` would leave the look's text on an author's palette-name fill unjudged (3.02:1 on
  accent in light: own on own, which legible passes by); `ink` is judged there, and is a token legible resolves.
  `onFill` keeps its answer per look and fill (a WeakMap by look, as the ratios are kept): made afresh each draw, the
  swatches cost pie's warm typeDraw 1.040 against the lane before the change (b405117b, 0.0783 -> 0.0815 ms, 11
  rounds, load 3.3-26.7); kept, 0.958 (0.0875 -> 0.0839, 15 rounds, load 14-24), and against today's main 0.880
  (0.0787 -> 0.0693, 11 rounds, load 16-17.5; early calls 0.957, the first 0.978). Command: `bun bench/ab.ts --a
  <the lane at b405117b> --a-probe <its bench/probes/rewrite.ts> --only typeDraw --types pie --rounds 15
  --report-only`, and without `--a` for main.
- The follow-up, 5, glyphs: railroad's terminal of spaces shows a middle dot for each (`·`, in the face), as editors
  show spaces; quadrant's one-ended axis reads as `Low →`. Face.test's second test reads every string, template and
  regular expression literal under src with TypeScript 5.9's parser and lists each character outside the face by
  module; only what the code reads or says may be there (xychart's `±10³⁰⁰` message, treeView's box lines, sequence's
  entities, the ER reader's placeholders), and every type's describe words for its guide example are checked too.
  Sequence's entities (`#check;`, `#star;`, `#hearts;`, and `#copy;` and the rest the face has) are the author's
  characters: a PNG draws ✓, ☆ and ♥ as missing glyphs, as it does any character outside Geist an author writes.
- The follow-up, 6, `--look`: its JSON decodes as `Look.override` with excess properties as errors before the verb
  runs, so a misspelt token at any depth (`light.acent`) fails as a field of the wrong type does, in one line naming
  the file (`--look` when the JSON is inline) and the Schema's message. Any JSON flag given as a file is named by its
  file when it can't be read or parsed (the flag's name before).

## Fixes (lane fixes-c)

Six bugs the example lanes found in the order family (ex-order-trees' findings), fixed in step 8c's code, each with a
test that failed before the fix.

- gantt, an `after` or `until` naming no task (98c5deb8). The reader reads it: each such id is `dangling-ref`, a
  warning, at `/tasks/<key>/after/<n>` with its line's span, and the read drops it as salvage would, so the rest
  draws. The fix adds the list back with that id pointed at the nearest other task within `Keys.inReach` (a third of
  the name's length); past it there is none, since the read has already unset it, as Check's removal would.
  check-gantt-missing-dependency's code, story and test say so: v24curent is five edits from v24c, so its problem
  offers no fix (the merge with lane fixes, whose version of the example stopped the read and offered the removal).
- gantt, `displayMode: compact` (66de1b1a). A task joins the first row where its bar meets no bar and every label of
  the row still has a place right, left or inside its bar, placed as the drawing places them (all bars, then each
  label in turn); else it takes a row of its own, and an unscheduled task's row shares nothing. A label the drawing
  still cannot place clear (a Nudge or Size rule moved a bar after the packing) is said `overlap` at
  `/tasks/<key>/label`. gantt-python-versions' snapshots changed: at 1440 py36's bugfix label had lain over its
  security bar, unsaid, and that row is now two (884 to 920 px tall); at 390 the wide form now fits and is drawn,
  1,032 px tall where the narrow one was 1,556. The overlap lint sees text over text or over a line, not over a
  filled rect, which is why this was silent; the lint is left as it is.
- gitGraph, the rail's labels (861661bc). A label wraps to what the room leaves right of the lanes (a dot and a gap
  each) and of its row's chips, six em at least. The text track's x is reckoned before the solve, so rules that widen
  the lanes can still push a label out; that scrolls and is said.
- gitGraph, `checkout <mainBranchName>` (c778d732). Mermaid reads its config first and throws on any checkout of a
  branch not made, renamed main or not. The internal grammar read takes the state it starts from and `Mermaid.read`
  gives it `mermaid/front`, the front matter with the init directives merged in; gitGraph reads `mainBranchName` from
  it. A grammar of one's own read through `Mermaid.make` sees that state key, so `Grammar.read`'s doc declares it
  (the lead's call; FRICTION.md); its signature is unchanged. Every checkout of a name no branch has, the main
  branch's aside, is now `gitGraph/refused` at its line, a commit made after it or not (before, such a name was
  taken for the renamed main, silently); `checkout main` under a renamed main is refused too, and its commits go on
  `main-2`, which is no branch (`dangling-ref`). The writer's read-back check still reads the body without its front
  matter: it keeps only errors, and refused is a warning.
- eventmodeling, the narrow form (c2ec8a6a). The lane names' block counted the steps in once in its own width and
  again in the drawing's; now once. The names wrap to the cards' width. The steps take three grid steps each, a
  third of the room at most in all, and none when that leaves them under a grid step apart: 40 lanes at 390 have no
  indent, and the names list still says which lane is which.
- Look rules in the order family (49ea8941). The kit's `styled` paints the marks a type drew: each mark of a part
  gets `Look.styler`'s style for the mark's own role (so `when.role` picks bars by `series`, cards by `node`, words
  by `label`). The part's shape takes fill, stroke, strokeWidth, dash and opacity; its lines take all but fill; an
  arrowhead takes the stroke as its fill; its words take `color`; `hidden` leaves out every mark of the part. A type
  names its shapes by what follows the part's name: `box`, `bar`, `dot` or `lane`, and for sequence the head itself,
  its figure's `face`, its drum's `lid`, its stack's `back`, and the same on its feet. What a rule that picks a part
  sets and no mark takes comes back `unhonored`, a warning: size, weight and font (the order types measure words
  before the rules apply), shape, head, tail and icon. It is at `/look/rules/<i>/set/<field>` with a fix that
  removes it when the model's look holds the rule, and at "" when the draw's options gave it. A rule that picks no
  part of the type says nothing, since looks are shared across types. Kanban's cards and eventmodeling's notes and
  specifications became parts a rule can pick; the layout rules still name columns and frames only. Applying the
  text fields would mean measuring each type's words with the rule's font first, a follow-up per type.
- Bytes (6f0def39, f31f700a). Painting by rules cost every order type's draw entry about 1.3 KB gzip, about 40% of it
  `merge`: `Look.styler` took its rules from `forType`, which merges the whole look. `Looks.rulesOf` gives the
  rules one type sees (`forType`'s, in its order) with nothing else merged, and the styler and the kit read them
  through it: about 530 B off each order entry and off every other entry whose drawing paints by rules (the graph
  kit's, the charts', treemap's). What is left, about 0.77 KB an entry and page (the kit's `styled` 1,286 B minified,
  the styler 467), rose through FRICTION.md; pages hold `merge` for the pipeline anyway. Fix 4's read state cost every
  /mermaid entry 27 B minified, which put agentflow's and requirement's over by 32 and 5 B; the read now takes its
  state as given (20 B), and both are back under their rows.
- tsc caught three types the fixes left loose (06a5d005): two fallback spans as tuples, the reader's span always
  given, and the new tests' models.
- git-gitflow's comment says the post's messages make the narrow form scroll; they no longer do (the example
  lanes' call whether to put them back).
- Upstream issues: none found.

## Step 13: examples (ex-features-2)

Lane ex-features-2 built the second pass of catalog §B's feature rows: 25 examples (perf and cli rows first, then
catalog order). Choices the guide and the catalog leave open:

- **A board of a page's own** (`island` with `drag`): apps/docs/src/islands/Board.ts takes an optional `drag`
  (`Drag.Override`) and an `Own` (props in, props and drag out), and build.ts's `boardIslands` (Guess) renders and
  hydrates the board through the island's module in the board's place, its entry `board-<island>` in the boards
  group. drag-quadrant-guess is the one: the quadrant offers no drag for a point, so the page writes a `Drag.vary`
  over the point's x and y and `Drag.onDrop` turns the drop into the reveal. Example.ts and README.md say so.
- **The `drag` feature makes the page a live board** in the drawing's place (about 166 KB), so an example that
  measures drags without being one (perf-drag-step, an xychart of bench/measure.ts's figures) does not list it.
- **Byte rows: this lane's alone.** `bun run bytes --docs-rows` writes first rows for this lane's 25 new pages and
  lowers other lanes' rows by a few hundred bytes (architecture-effect-platform, c4-library-context, c4-kubernetes,
  effect-layers-fonts, ishikawa-gitlab-2017, effect-stream-earthquakes, /t/c4); those are put back by their text, and
  bench/budgets.json is edited as text throughout (its mixed indentation does not survive `JSON.stringify`). The
  gallery's row rises through FRICTION.md: the head cap trims only the deferred state. testing-property-models'
  first row is written again by `--docs-rows` after its drawing changed from an empty model to one with nodes (the
  row was never on rewrite).
- **The search after the head cap:** search.ts's `hay` reads title, types, features, story and cite, never `head`,
  so capping the head at 300 characters leaves every query's results as they were (search.test.ts unchanged).
- **The docs app imports no AI module**, so format-markdown-readme reads `Agent.skill(types).files` (the skill's
  pages as plain strings) instead of effect/ai/Skill's `toFiles`.
- **Code that writes files** (effect-render-repo's PNGs) writes, in its check, into a folder of the test's own from
  `mkdtempSync` and removes that exact path in `finally`.
- **Stories that follow the library rather than the catalog's words:** check-overlapping-words ("found, located,
  fixed by wrapping"): the sequence never draws colliding words at 390 px; its narrow form wraps the ClientHello and
  reports `wrapped` at the step's path, so the example shows that report and, pinned to the form as written, the
  scroll. motion-streaming-model replays a prefix per chunk (`replay`), since `Diagram.prefixes` over a stream
  cancels a drawing a newer prefix overtakes and shows only the last.
- **A format of one's own is the library's codec** (format-own-arrows): `Mermaid.make(type, grammar)` pairs a
  `Grammar` with a type; the grammar's keyword is its name, `Mermaid.read` detects it by the text's first word
  beside Mermaid's readers, and the codec reads and writes. A table of file extensions is the page's own: the
  library reads text, never a file's name.
- **Sources replaced:** perf-drag-step reads bench/measure.ts (bench/drag.ts is gone); perf-layout-budgets the
  fixture graphs; look-one-theme-all-types each type's guide example (the cli facet dropped); drag-flowchart-reconnect
  has a page veto; motion-video-frames draws git-library-merges (git-history-replay is planned); format-markdown-readme
  reads the Agent Skill's pages (README.md has no diagrams and docs/GUIDE.md is gone); mcp-choices and
  testing-drag-states use kanban-effect-issues (kanban-repo-issues has no example); effect-render-repo renders the
  Mermaid corpus (docs/*.md is gone); effect-devtools-spans draws a sequence (pkce) for "any";
  testing-property-models and testing-every-example draw a flowchart for "all" (property models sample all 33 types).
- **Planned, with what each lacks** (catalog.json `needs`): drag-xychart-draw-guess, drag-gantt-reschedule,
  drag-dragology-set, morph-across-types, format-svg-reader, check-every-problem-code, custom-flowchart-kinds,
  a11y-elements-outline, cli-sheet-types, the look rows (look-critical-path-rule, look-contrast-report, look-paints,
  look-forced-colors), and item 4's rows (room-slide-frame, png-social-cards, layout-near-edits, motion-steps-readme,
  png-copy-board, genui-blanks). motion-streaming-model's `needs` is gone: it is built.
- **Left for turns, buildable:** format-lazy-grammars, genui-ghost-diagram (Agent.guide ranks types by a need's
  words; the docs keep no record of real questions to type), genui-page-edit, effect-board-component,
  custom-periodic-table (PubChem's table as data).
- **Upstream issues:** none.

## Near: previous drawings (lane near)

`DrawOptions.previous` and `Layout.Graph.previous` are honoured: the graph kit builds `Graph.previous` from the last
scene, the layered and stress engines start from it, a board's edit draws from the scene before it, and the
`nearStill` law holds every type to "a drawing given its own scene is drawn the same". Choices where the declarations
are silent:

- Which attempt gets the last scene (`Fit.run`): the one that drew it, the attempt with the scene's form and the same
  settings changes (the form's wants, the tight push, the turn) and no further `/layout/` change, so the plain attempt
  never starts from a tight scene. Every other attempt, and so a re-form, draws fresh. `Fit.Options.previous` carries
  the scene, and `draw` and `context` take it as a last argument; the pipeline puts it in that attempt's
  `Context.previous` and nowhere else.
- The kit's `Graph.previous` (internal/graph.ts `recalled`): each node's named point and each group's box centre in
  the last scene, less the margin and the title's height, which is the engine's coordinates when the frame did not
  shift. A part nudged now is left out (its place is the nudge's, not the engine's); a frame shift is not undone,
  since both engines read the old places up to one shift. A scene of another type is not checked: its parts' keys
  simply miss. `Graph.form` stays unset (Fit's match already picks the attempt).
- What ignores it: every engine but layered and stress (rail, manual, grid, tree, radial and the rest), so a flowchart
  on the rail at 390 px draws the same either way (layout-near-edits: median 0.0 px, largest 132.0, both ways).
  Swimlane's `laned` hands its inner engine no `previous`: the lanes move parts after the engine, so the last scene's
  places are the lanes' and the guard below never holds (nearStill failed on it by 3e-14 px). A follow-up could
  translate the scene's places back through the lanes. None of these says so with a problem: `previous` is where to
  start, not a rule, so a drawing that starts fresh drops nothing the model or the settings asked for.
- The layered engine (engines/layered.ts), fresh first, so a drawing given its own scene is the fresh drawing to the
  bit (nearStill): the fresh sweeps' order is kept when, in every layer, it keeps the old nodes in the last scene's
  order; else the sweeps start again from the last scene's order (a new node at the mean of its known neighbours,
  twice; a dummy between its line's ends by rank; the rest just after the node before them in the fresh order) and
  keep a sweep only when it crosses less. After the fresh passes, a placement that holds every old node at its old
  place plus one shift (within 1e-6 px, after the aligns) is kept as it is; else each node is pulled toward its old
  place plus the mean shift of the free old nodes, at `NEAR` = 256 (a neighbour pulls 1 to 8), for 8 passes more,
  below pins (1e9) and the aligns, which still run after. Ranks stay the graph's: a step added above a node moves it
  down a rank, which is every large move in layout-near-edits (108 to 112 px at 1440). The shift comes from free nodes
  only: with a pinned node in it, the free nodes were pushed past the left edge and the composer moved the pin.
- The stress engine (engines/stress.ts): seeds from the last scene (a pinned axis keeps its pin), a new node at the
  mean of its placed neighbours (twice), else in a column beside the drawing. When every part was in the last scene it
  runs fresh first and keeps that when it holds the old places up to a shift per axis, else seeds and runs again: an
  edit that only relabels costs both runs (layout-near-edits' fifth edit, 87 + 12 rounds against 87 fresh).
- The composer gives each level's graph the whole `previous`, in the drawing's coordinates: the guard and the pull
  read places up to a shift, so a level's own origin does not matter.
- A board (internal/board.ts): an edit draws from the scene before it; a re-form (a resize, or the sizes of the
  page's cards) draws fresh, as a fresh board at that width does (Feature 9).
- The docs: an `also` drawing may be drawn `near`, from the last scene at its width (apps/docs/src/draw.ts
  `drawAlso`); layout-near-edits, planned in step 13 for want of this (above, "`DrawOptions.previous` changes
  nothing"), is drawn.
- Upstream issues: none.
- Measured (layout-near-edits, `apps/docs/examples/code/layout-near-edits.ts`, which test/code.test.ts holds to the
  story): the nodes each of the five edits leaves alone (11 to 14 an edit, 64 moves) move on screen at 1440 px a
  median 0.8 px and at most 112.3 px drawn near the drawing before, against 31.5 px and 127.4 px drawn fresh; at 390
  px 0.0 and 132.0 both ways (the rail).
- Stress rounds, by a scratch script, as no gate counts them (a round costs n² units, so a run's rounds are its units
  over n²; the plain engine on the graph each near draw of the five edits gave it, the flowchart on the stress engine
  at 1440 px): 121 -> 52, 112 -> 18, 102 -> 51 and 87 -> 56 for the four edits that add a part, 87 -> 99 for the
  relabel (both runs, above); Near.test's ring of six and a seventh node 37 -> 23; the ring given its own placement 34
  either way.
- Timing, the ab rows: against today's main over the 14 types the graph kit draws (`bun bench/ab.ts --only
  layout,firstDraw,typeDraw,drag,firstBoard --types agentflow,architecture,block,c4,class,er,flowchart,ishikawa,
  mindmap,requirement,state,swimlane,treeView,usecase --rounds 5 --report-only`, load 9-25 on the shared Mac's 10
  cores), every pair holds but three: architecture's warm draw, 1.871 (accepted 1.7), and the first calls of c4,
  1.074, and swimlane, 1.016 (ab.max 1). The layered layout at 8 to 200 nodes is 0.24 to 0.65 of today's, the drag's
  line step 1.821 (accepted 2.35) and its frame 5.69 (150). None of the three is the lane's. Architecture draws on the
  grid engine and c4 on manual, which never read `previous`; in a fresh draw the lane adds only Fit's match and the
  kit's empty recall. Rewrite e9d0c7a4 alone fails architecture's rows: today against its extract (`--b <extract>
  --only typeDraw --types architecture,c4,swimlane --rounds 9`, load 38-61) gives architecture's warm 1.941, first
  call 1.558 (accepted 1.3) and early calls 1.436 (accepted 1.4), and c4's warm 1.040; today against the lane the
  same way (load 20-30) architecture's warm 2.043 and early calls 1.524 and c4's first call 1.377. Rewrite against
  the lane, both extracted under the scratch folder with the same links (`--a <rewrite> --a-probe
  bench/probes/rewrite.ts --b <lane> --only typeDraw`, 15 rounds, load 51-75): first calls 0.519, 0.896 and 1.004,
  warm 0.950, 1.016 and 1.094, early calls 1.297, 1.330 and 0.937 (architecture, c4, swimlane), noise either way.
  The same run against the lane's worktree in ~/Documents instead of its extract (load 19-52) read first calls of
  1.252, 1.231 and 1.239, architecture's and c4's too, which run nothing the lane changed, so the folder more likely
  than the code. A first call is one sample a process, so its median over 5 to 15 runs at these loads moves by a
  quarter.
- Timing, a draw with and without `previous` on the drag kit's chains (bench/probes/drag-algebra.ts
  `modelOf(undefined, n, "chain")`, drawn at the width its own scene was fitted to): bench/measure.ts's hot `draw`
  path (12 runs after 3 warm, a fresh copy of the model each, the median of 3 processes) with a scratch probe that
  offers only it, `NEAR_NODES=<n> NEAR_EDIT=itself|added|moved NEAR_WAY=fresh|near bun bench/measure.ts --worktree .
  --probe <scratch>/near-probe.ts --config <scratch>/near-probe.json --only hot`, fresh then near, twice, load
  14-15.5. Fresh against near, and near over fresh in each pair: at 100 nodes the chain itself 2.4-2.5 against
  2.6-2.8 ms (1.14, 1.02), a step added 41% down 2.5-3.3 against 2.7-3.2 (0.80, 1.29), a line's end moved two nodes
  on 2.8-3.2 against 3.7-4.5 (1.39, 1.30); at 500 nodes 8.9-9.7 against 10.4 (1.07, 1.17), 8.1-8.8 against 9.4-9.6
  (1.08, 1.18), and 9.6 against 17.6-18.2 (1.89, 1.84). Drawn near, an edit of nothing or a step added costs about
  what a fresh drawing costs, a tenth more at 500 nodes (the fresh order and places are checked and kept); a moved
  line costs a third more at 100 nodes and nearly twice at 500, the restart and the pull, and the overlap check's
  share below. A first run at load 48-91 read figures up to ten times these, and pairs too scattered to use.
- For the lead, the drag: bench/behind.ts and the drag core already draw each candidate state with the scene on
  screen as `previous`, which now takes effect. Interleaved `bun bench/behind.ts <n> chain line`, rewrite e9d0c7a4
  (extracted) against the lane, three rounds each, load 15-17: at 100 nodes the 8 nearest are ready after 70.8-85.4 ->
  19.9-23.0 ms (82 -> 18 renders: a render now lands where the screen guessed it), every state after 83.5-104.5 ->
  109.1-122.6 ms (row 500), a render's p50 0.73-0.81 -> 0.91-1.01 ms, the longest wait 3.5-3.9 -> 3.4-5.4 ms (row
  16); at 500 nodes the 8 nearest after 1,863-2,020 -> 130-185 ms (410 -> 18 renders), every state after 2,243-2,409
  -> 2,915-3,513 ms, p50 3.6-3.9 -> 4.7-5.5 ms, and the longest wait 8.4-10.6 -> 14.1-26.9 ms (the target is 16).
  Where the renders' time goes (`bun --cpu-prof bench/behind.ts 500 chain line`, self time by module): the overlap
  check, internal/scene.ts, 10.9 s of the lane's 30.1 s against 1.7 of rewrite's 10.7 (`crosses` alone 5.9 s), the
  kit 4.1 against 1.9, gc 2.7 against 0.4, the layered engine 1.2 against 0.5. Drawn near, the chain keeps its column
  and a moved line's long run sits beside it, in the cells of the column's labels, and `crosses` walks every segment
  of a candidate line for each label box: 6.1 ms against 0.8 for one such state drawn fresh at 500 nodes. Skipping a
  segment whose box misses the label's would cut that without changing a result; internal/scene.ts is outside this
  lane's modules, so that is the lead's call, as is whether the drag keeps drawing near at this cost (U-near8-open's
  8 nearest come 10 to 15 times sooner at 500 nodes).

## Speed, firstBoard (lane speed-4)

- The first board's drawing calls (`Flowchart.drawing` counted through Board.make and BoardView's server render of the
  bench's flowchart fixture, every HTML byte the same): 76 at rewrite e9d0c7a4, 61 once `Diagram.responsive` takes each
  range's drawing from its bisection (05efd2b3), 29 with the kit's bound for groups and rows (0fb70580), 24 once an
  attempt with an earlier one's settings takes its scene (25d5df4c). Board.make draws 2 at 816 px; the bisection asks 14
  widths (320 to 1,440, to within 8 px) and lays out 22 attempts there, where it laid out 74.
- `Diagram.responsive` runs the bisection itself (internal/cuts.ts, which `Fit.boundaries` shares, as declared, with no
  context), giving each width's ladder the context `draw` gives the forms' `needs`, and keeps the scene it fitted there.
  A range's drawing is that scene, painted by `Pipeline.finish` (a defect reported `omitted`, as `draw` does), where
  `draw` at the range's first width would fit the same way: no engine that waits is offered (`draw` waits for one and
  lays out again), the floor is 12 px (the bisection fits at the look's default; an author's `minText` moves it), the
  type's cap (`maxWidth`: gantt 1,200, xychart 960) is not under the width (`draw` caps it), and the units are the
  default's or more (`draw` slices with the context's budget). Otherwise the range is drawn again, as before.
- The kit's bound (internal/needs.ts) for a layered graph with groups, and with no rules but its groups' (a Group rule's
  direction, engine or gap): the composer's levels, deepest first, each at its least width with each group in it at its
  own (`Compose.leastWidth`), a group as wide as that, its caption or 48 px when empty, with its padding. A level's
  least width by the layered engine with no rules is `Layered.leastExtent`: its ranks along the flow left to right (as
  speed-3's), its widest rank's nodes side by side a node gap apart top to bottom (a line's gap where a part has no
  size, as the engine's `gap` keeps them); by another engine (a Group rule's), its widest part. A graph with any other
  rule needs nothing, as before. Its smallest text counts the groups' captions with the nodes' labels. Checked against
  the layout over 526 models (the flowchart corpora and the bench's graphs), 5 directions, its 3 bounded forms, plain
  and tight, held and turned, at 5 widths (157,800 attempts): no bound over the laid-out width, no smallest text under
  the drawn; 157,500 attempts bounded, 23,820 at rewrite.
- An attempt passed by now records its bound in `fit.tried` (`needed`, `smallestText`) where it recorded its layout: 76
  flowchart fit records of the identity check differ from rewrite's in `tried` alone (the speed-3 rule, Form.needs).
- Fit.run keeps each attempt's scene with its settings and restatement (`Keys.same`) and takes it for a later attempt
  that has the same: a form whose wants the author's settings block (flowchart's tall, its TB held by an authored LR)
  has the settings of the form before it. The attempt is recorded in `fit.tried` as drawn. It costs every page and entry
  that draws 32 to 76 B and ./Fit 178 B, six rows over their headroom (FRICTION.md, 2026-12-04, "lane speed-4: the first
  board's draws"); leaving it out (25d5df4c) keeps those six inside at five more drawing calls on the first board, and a
  flowchart whose authored direction holds lays its tall form out again wherever wide does not fit. The lead's call.
- With lane near merged (rewrite d0d457b6), an attempt's drawing also depends on the last scene, which Fit gives only to
  the attempt that drew it (its form, with the same settings changed): the memo keys an attempt by its last scene too
  (the same object or none), so the attempt the last scene goes to is drawn from it although an earlier one had its
  settings. `Diagram.responsive`'s bisection fits with no last scene, as `Fit.boundaries` does, and its ranges are drawn
  by `draw`, which hands the options' last scene on: given one, each range is drawn again, as at rewrite. Both have a
  test that failed on the merge without them (6a97d70e).
- Identity, every drawing compared with rewrite (bun tools as speed-3's: every built type's corpus and the bench's
  fixtures through `Diagram.draw` and `Svg.write` at no width, 390, 768 and 1,440 px, `Diagram.responsive` 320 to 1,440
  with each range's SVG, and the board's HTML, under `Text.layerBuiltin`): 6,974 of 6,974 the same SVG and problems
  after each commit, and 6,972 of 6,972 on the tree merged with rewrite d0d457b6 (lanes near, fixes-c and ex-features-2)
  against d0d457b6, after each commit since; every drag state's render, as bench/behind.ts draws it with the last scene,
  the same there too (a chain's line at 100 nodes, 99 states, and at 500, 499; nested groups' node at 100, 19).
- The first board's profile, besides its draws (`bun --cpu-prof` over the probe's first board in one process, as
  bench/lib/first.ts runs it, a marker between its imports and its operation; ten profiles each of rewrite and the lane
  interleaved, load 17-18, the operation's samples summed): the range bisection with its redraws 47.8% of the operation
  at rewrite, 40.5% now (47.5 -> 28.8 ms sampled a run, the profiler's own slowing in both); paintGroupsAndLines 11.1 ->
  11.9% (11.0 -> 8.4 ms); compose's finish 10.5 -> 6.7%; the kit's prepare 9.7 -> 9.2%; the layered engine's step 9.6 ->
  8.3%; the frame 8.1 -> 5.8%; the forms' needs 8.5% now (6.1 ms; at rewrite a grouped graph's returned at once);
  `Mermaid.read` 6.3 -> 8.6% (6.3 -> 6.1 ms: the probe reads the text, and the read checks the model by its Schema, as
  declared); BoardView's markup of each range 5.8 -> 8.4% (5.8 -> 5.9 ms). Each is the drawing's or the view's declared
  work at a width the board asks for; none is free to drop, and what is left of the bisection is 14 widths' ladders, 22
  layouts. The imports: the first board's 428 modules imported one at a time in their evaluation order (six runs,
  medians, load about 12) take 165 ms summed, Effect's 372 modules 141 (Effect UI's 42), the package's 56 modules 24,
  the largest internal/network.ts, the first to load the composer and the six engines, 4.5 ms with them; no package
  module is 5% of the first board, and Effect's are the probe's own imports (`effect`, `effect/ui/html`), which reach
  352 of the modules alone; the package adds two of Effect's (Yaml, `effect/ui`'s index, 1 ms).
- firstBoard, the lane at a4388171 against rewrite fc927082, interleaved (five rounds of `bun bench/measure.ts
  --worktree <w> --probe <w>/bench/probes/rewrite.ts --only firstBoard`, rewrite then the lane each round, `sh
  measure-ab.sh`). In a quiet stretch (1-minute load 6.1 to 9.9, the last round 9.9 to 22.0): bun, rewrite 123.3 ms
  median (111.7 to 220.4), the lane 112.1 (106.6 to 193.2); node, rewrite 295.8 (268.1 to 604.1), the lane 280.2 (258.5
  to 472.8); against 140 and 340 (70 and 170 at twice), both pass, rewrite's too. In process, the operation (Board.make
  and the server render) took bun 45.5 -> 33.9 ms median and node 61.2 -> 49.6; the rest is the imports, which the lane
  does not change (bun 69 to 74 ms, node 195 to 221 at load 6 to 7): the row's quiet 70 and 170 are about the imports
  alone on bun and under them on node. Earlier, at load 28.9 to 72.9: bun 1,290.1 -> 1,200.2 ms median, node 2,976.3 ->
  2,203.7, both sides failing at that load.
- The hot draw pass (bench/measure.ts's `hot`: r5's draw of the corpus, fresh models, at the look's reading width, so
  through the ladder): what one pass allocates on node, 168.8 and 171.5 MB at rewrite fc927082, 166.3 and 166.4 MB in
  the lane at a4388171 (two rounds of `bun bench/measure.ts --worktree <w> --probe <w>/bench/probes/rewrite.ts --only
  hot`, rewrite then the lane each round, 1-minute load 69.4 falling to 9.8), against the target of 86: still open, the
  lane's share 2 to 3% of it. In the quieter round (load 18.1 to 9.8) the pass took bun 83.3 -> 62.6 ms and node 79.1 ->
  81.5 (the row's bun 28, today's 27.7; r5's hot rows are the release run's), and the board's first HTML
  (`boardFirstHtml`) bun 380.5 -> 147.4 ms and node 417.5 -> 147.6.
- The board page at rewrite (bench/lib/bytes.ts's `build` of bench/fixtures/board-page.ts, Effect outside: 90,756 B
  gzip, 229,392 minified, 47 modules), each module's share of the minified output (the metafile's `bytesInOutput`) times
  the page's gzip ratio (0.396); those over 1 KB gzip: the composer (internal/compose.ts: groups on their own, rules,
  routes) 9,556; the graph kit (internal/graph.ts: the flowchart's measuring and painting) 9,165; the layered engine
  6,735; BoardView (the live view: marks, gestures, keys, every form's markup, the description) 5,986; the drag algebra
  (internal/drag.ts) 5,821; the grid engine 4,850; the session (internal/board.ts) 4,733; the look (internal/look.ts)
  4,705; the scene's helpers (hits, paths, the overlap check, legible) 4,570; generated drags (internal/dragGen.ts)
  3,560; transitions (internal/motion.ts) 2,391; the model's checks (internal/check.ts) 2,366; colours
  (internal/color.ts) 2,090; the rail engine 2,024; the SVG writer (Svg.ts, for `Board.snapshot`'s `svg`) 2,002; the
  stress engine 1,625; keys and pointers (internal/keys.ts) 1,549; Fit 1,474; placement (internal/place.ts) 1,343; Part
  1,331; Look 1,230; the pipeline 1,186; the tree engine 1,092: 84,384 of the 90,756.
- No lever found that takes code off the board page and keeps its declarations: every piece over 1 KB is a feature the
  page's declarations reach (the flowchart's drawing and its six engines, Board's session with its drags, transitions,
  checks and snapshot, BoardView). A dynamic import moves no bytes, since the gate builds a page unsplit, which inlines
  it (Bun.build, tried on a two-file page). What the rest would take, toward the plan's 50,900: the flowchart's declared
  engines on a page that draws with layered (grid, stress, tree and manual, about 8 KB; draw.ts's `engines`, step 8b's
  declaration); `Board.snapshot` carrying `svg` (Svg.write, 2 KB; the Board declaration); and the page weighed as it
  loads (bench/lib/bytes.ts's `first` in the gate's page rule, a plan row), which would leave drags, the snapshot and
  copy to later chunks once the code split them. The lane adds 676 B to the page on the tree merged with d0d457b6
  (92,163 -> 92,839, the spans 165 of it; the row 92,200 -> 92,900, FRICTION.md).
- The overlap check's chords (the lead's lever for item 5, from lane near's trace: `crosses` 6.1 ms of a 500-node state
  drawn near, against 0.8 for the rest): every draw's finish asks `overlapsOf` whether each label lies over a line, and
  `crosses` walked every chord of the line's flattened outline; a chord whose own box misses the label's box can neither
  have a point inside it nor cross a diagonal, so it is now passed by before measuring (175cbaa6). Every drawing of the
  identity check and every drag state's render (SVG and problems: a chain's line at 100 nodes, 99 states, and at 500,
  499; nested groups' node at 100, 19) is the same as at rewrite; Scene.test's case for it passes at rewrite's check
  too. On the tree merged with rewrite d0d457b6 (lane near: drags draw near), `bun bench/behind.ts 500 chain line` three
  rounds interleaved with d0d457b6 (`sh behind-ab.sh`, load 6.4 to 9.7): the 8 nearest after 18 renders of 499 on both;
  render work until then 152.5 -> 117.2 ms median (144.1 to 190.2 -> 108.3 to 121.6), until all 2,939.9 -> 2,285.8; a
  render's p50 4.61 -> 3.67 ms; the longest wait between frames 26.29 -> 22.79 ms median (12.32 to 27.45 -> 13.59 to
  26.2), against the frame's 16.
- The overlap check's spans (0a0f8ee7). With the chord skip, the profile of that drag on the merged tree (`bun
  --cpu-prof bench/behind.ts 500 chain line`, load 26 to 29) still had `crosses` first, 13.2% of the samples self (gc
  6.5% next), about 29% of the renders' samples: counted by hand over 60 states, a render asks it about one line, the
  reconnected end's, of 1,400 to 1,600 chords, for each of the 170 to 200 labels that line's box reaches, 240,000 to
  330,000 chords a render. Each span of 16 chords now keeps its least and greatest x and y, once a line, and a span
  whose box misses the label's is passed by, as no chord in it can reach the label (a NaN keeps a span in). Every
  drawing of the identity check and every drag state the same as at d0d457b6; Scene.test's long-line cases pass at
  rewrite's check too. After it (the profile at load 19) `crosses` is 0.7%, and no function is above 5% self but gc
  (10.8%). Interleaved with d0d457b6 (`sh behind-ab.sh`, eight rounds a side, 1-minute load 13.5 rising to 60.2 as other
  lanes ran), the least of the rounds: 127.4 -> 72.2 ms until the 8 nearest, 18.62 -> 8.65 ms the longest wait between
  frames (the frame's 16), 4.45 -> 3.62 ms a render's p50, 2,883.6 -> 2,146.5 ms until all; the medians, as loaded as
  the machine was: 254.9 -> 290.2, 97.62 -> 66.82, 8.45 -> 5.64 and 6,664.5 -> 4,316.3. It costs every page that draws
  160 to 200 B (FRICTION.md): the lead's call.
- U-near8-open at 500 nodes. Before lane near the 8 nearest came after 410 renders of 499 (the profile then, load 50 to
  65: gc 14%, the kit's prepare 15%, the overlap check 13%, the drag's model check of each state 13%, the frame 10%,
  paintGroupsAndLines 8%); with near they come after 18. The work's shares after the spans (the profile's totals, load
  19): the kit's prepare 18.3%, the drag's model check of each state 13.8% (Check.inspect; refProblems 7.6%), the
  pipeline's finish 12.2% (the overlap check 10.4%), the frame 9.9%, paintGroupsAndLines 6.9%, the layered engine's step
  5.0%, gc 10.8% self; each is declared work of a state's drawing or its check (the problems are part of every state,
  byte for byte). What would close it: 18 renders in 100 ms is 5.5 ms a render. The lane's renders take 3.6 to 3.8 ms at
  the median in its quieter rounds, which draw the 8 nearest in 72.2 to 100.8 ms (four of its eight rounds; the other
  four, at the load's peaks, 290.2 to 497.6, as rewrite's 254.9 to 1,021.7): it holds the figure in a quiet stretch, and
  twice it (200 ms, PLAN's rule on the shared Mac) in half the loaded rounds. Margin at any load would come from the
  shares above, each in a module another lane holds: the kit's prepare measures every label of every state again (a
  measure keeps no cache; a memo of label sizes across a drag's states, by text, font and width, would take most of its
  share), the drag's model check checks each state's whole model (checking only what a patch touched would change what
  Check declares), and the frame and paintGroupsAndLines paint every part again.
- Upstream issues: none found.

## Fixes (lane fixes-b)

Choices the declarations leave open, fix by fix (the brief's numbers).

- 5, the shared breaker (internal/text.ts): a word too wide for its line breaks first at a natural boundary, the last
  that fits: before a full stop or an opening bracket (`network` `.ts`, `RejectPromise` `(reason)`), or before a
  capital after a small letter (`Ordered` `Collection`); else with a hyphen after as many characters as fit. No cut
  leaves a line one or two of the word's characters: a word no cut keeps three a side of stays whole and overflows.
  A full stop still never breaks between words (`Britain.Some` stays one). A line cut short with an ellipsis drops
  its trailing hyphen first.
- 5, treemap: a name tries, at the body size and then the caption size, whole words, then natural breaks, then cuts.
  A name that fits only cut short on one line ends in an ellipsis after its longest prefix of three characters or
  more, trailing dots and dashes off (as CSS's `text-overflow`); else it is said `omitted`. No name is wider than its
  cell.
- 2, treeView: a note wraps in the room right of the widest name's right edge (each level indented a rank), at
  least 8 em wide, and its row grows to hold it; every row is 24 px tall, so each is a target a finger can press.
  Fix 7's example, treeview-fhs, draws each directory's description as its note.
- 4, mindmap: a branch drawn before the root meets its line on its side facing the root (a `Port` rule, the lines'
  `to` end on side `after`), as the branches after it do.
- 1, `Nudge`, type by type (offsets in the look's em, `metrics.font.size`, as the engines take them):
  - ishikawa, the fish: honoured. A cause moves with its box and words; its bone bends from where it leaves its
    parent's bone to its moved end; a category's arrowhead stays on the spine. The list form is the tree engine's,
    which honours the rules as every engine does.
  - cynefin: honoured on items and on the words of domains and moves. The regions and the moves' lines stay: the
    quarters, the cliff and the oval are what a cynefin says, so a nudge on only those is `unmet`.
  - wardley: honoured on components, notes, annotations and forces, with their words and points; a link bends with
    its ends, its heads and words coming along; a pipeline's box stays round its parts; a nudge on a link alone is
    `unmet`. A component's place is its evolution and visibility, so a nudge moves it as far as its author asks,
    as a pin would.
  - treemap, packet, railroad: kept unhonored, saying why (cells tile the room by value; a field sits at its bits;
    the track is the grammar); Layout's declarations say so (FRICTION.md).
- 6, look rules: ishikawa's fish and cynefin apply the look's rules through the order kit's `styled`, as the order
  types do: a box, a region or an item takes fill and stroke, a line its stroke, words their colour; what they don't
  draw (weight, size, font, shape, icon, head, tail) comes back `unhonored` with a fix that removes it. A cynefin
  region's mark id (`region.complex`) is shorter than its part's key (`domains/complex`), so it is taken as the part's
  own shape by an empty name after the key.
- 3, the board's live region: a drag that ends says "<part> dropped." when it lands on a place, and "<part> put
  back." when Escape, a cancelled pointer or no place to land ends it (the "Put it back" choice counts as none); the
  words stand while the part stays selected, so the frames after a drop don't overwrite them. A line with no words
  of its own is "the line from <one end's words> to <the other's>", its ends read from its key (`from->to`, a `#n`
  suffix dropped), and "The line" at the start of a sentence. Focus from the keyboard (Effect UI's `focus`, with
  `focusVisible`) says "Arrow keys choose a part. Space picks it up."; Tab itself stays the browser's. Each zoom says
  "Zoomed to <n>%.", by a key, the wheel or a pinch alike.
- 3b, Responsive's form names: `ed-r<i>-<a hash of the drawing's breakpoints>`. Two drawings with other breakpoints
  have other names; two with the same share names and rules, which is harmless, since each container query reads its
  own drawing's box. The docs build's renaming on edited blocks (apps/docs/src/character/pages.ts, `renderBlocks`)
  is gone; pages.test.ts puts two drawings with other breakpoints on one page and finds each form class with one
  rule.
- The typeDraw ab's first and early calls depend on the types drawn before them in the runner's process: `--types`
  moves mindmap from 16th to 3rd, and its first call from about 1.9 ms to 5 ms on rewrite and the lane alike (11 ms
  drawn alone). The accepted rows were set by full runs, so a run with `--types` reads high on them. Against
  rewrite 8b513f70 at load 6-8 (`bun bench/ab.ts --a <a clone of 8b513f70> --b . --only typeDraw --types
  cynefin,ishikawa,mindmap,packet,railroad,wardley`), the lane cost only cynefin's warm call (1.164): the marks'
  bounds, now taken only when a nudge moved a mark. Mindmap's fixture draws the same SVG with and without fix 4.
- Upstream issues: none found.

## Step 13: examples (ex-features-3)

Lane ex-features-3 built the five rows ex-features-2 left buildable, the three stale `needs` the brief named, and
testing-property-models' description: eight examples (format-lazy-grammars, genui-ghost-diagram, genui-page-edit,
effect-board-component, custom-periodic-table, look-critical-path-rule, eventmodeling-page-edit,
check-every-problem-code). Choices the guide and the catalog leave open:

- **The playground's chunks, measured** (format-lazy-grammars): apps/docs/scripts/lazy.ts bundles .build/play.ts as
  the docs build does (minified, split, gzip level 6) in a folder of its own and writes
  examples/data/playground-readers.json: the first script, the playground's own code, the reading code, and each
  type's reader as it loads after the reading (a chunk two readers share counted once, by static imports). Its total
  for the later chunks is within 35 B of dist's. The catalog's "typed LoadError" is `Problem.DiagramError` with reason
  `Unreadable` ("no reader here takes ..."): the library has no LoadError; the playground's failed load says "Nothing
  drawn: its reader did not load."
- **A ghost from the docs' own words** (genui-ghost-diagram): the docs keep no record of real questions, so the
  question is written from flowchart-format-render and the plain guide's "My text has a mistake", and its source says
  so. The ghost is the best type's guide example while `Agent.guide({ need })` ranks at most three; no model is called.
- **The page edit is the plain guide's own** (genui-page-edit, eventmodeling-page-edit): edit e1 of
  tours/g-plain.json on the guide's page through `Document.apply`, with the checked set the build makes (the page's
  own source keys, and the edit's new diagrams that check clean). The docs have no authors, so the catalog's
  DraftSaved and PageShown are the reader's copy and its undo (the inverse patch); the event model's paths and block
  counts come from the edit itself.
- **A board in a component** (effect-board-component): the component's model holds the pin and the step; Back and
  Next run a `Command` over `board.select`, and a `Subscription` over the board's state brings every pin back, the
  reader's arrow keys included. Its live line is a paragraph of its own with `aria-live`, found by class: BoardView
  holds a `role="status"` region already, and a second would make the role query ambiguous.
- **A type from PubChem** (custom-periodic-table): PUG REST's table, committed as fetched on 4 December 2026 with
  its source file, gives no period or group, so both come from the electron configuration: one period past the
  noble-gas core's (`[Kr]4d10`, palladium, is period 5); the group counts the period's s and p electrons (p-block 10
  more) and the d electrons of the shell below; noble gases 18; the lanthanides and actinides rows 8 and 9 under
  groups 3 to 17. Each category's colour is a look rule the type washes with `Look.tint`; ten hues set apart, since
  the Okabe-Ito eight washed into two greys and two blues. The type's `describe` is its drawing's description, so the
  card's alt reads the table rather than the generic "a periodic diagram of ...".
- **The critical path is the next release** (look-critical-path-rule): 1.101 (24 December 2026), the first release
  after this lane's day in rust-release-trains.json; one rule keeps its tasks whole by their name, another fades every
  bar (opacity 0.3) and greys its words.
- **Every code's model** (check-every-problem-code): a kanban board under the plain guide's severities (Errors,
  Warnings, Notes) for the catalog's "all": a card per code with its model in a few words and its problem's fix. The
  code raises each through the public API (`Diagram.problems`, `Mermaid.read`, `Diagram.draw`, `Scene.lint`,
  `Look.audit`) in 55 ms, and the board's text is made from what it raised as the page builds: a code no model raises
  stops the build. All 31 rise at the table's severity, with a fix on exactly the 8 the table names. small-target
  and small-text come only from `Scene.lint` and `Look.audit` (a draw reports overlaps alone). The catalog's "180"
  was main's count: the rewrite has 31 built-in codes, and its types 46 of their own (gantt 10, sequence 10, xychart
  7, sankey 5, venn 5, quadrant 3, radar 3, pie 2, gitgraph 1), which the row does not ask for.
- **testing-property-models' description** was the seed's random string (`~+F$t_>9`), which its card's alt and its
  drawing's description read out; the page now writes that one field. Every card's alt in dist's gallery state reads
  as words (192 checked; the only symbols left are real: "$ billions", "v<version>").
- **Byte rows:** `--docs-rows` wrote the eight new pages' first rows and lowered two rows that are not this lane's
  (`/` 26,200 -> 26,000, /e/sankey-entry-bytes 10,200 -> 10,100); both are put back by their text. The gallery `/`
  measures 23,630 B with the eight new cards, under its 26,200 B row: no row rises.
- **Findings for the lead** (package code; this lane adds none):
  - wrong-value's fix ("replaces a misspelt choice with the nearest one") comes for a tagged union's `_tag` (a layout
    rule `Pinn` -> Pin) but not for a `Schema.Literals` field: a flowchart shape `diamnd`, an edge line `dashd`, a
    layout direction `LRR` and a pie legend `lft` each get "matches none of the N kinds here", no choices and no fix
    (internal/check.ts's AnyOf case: `memberOf` finds no member in a plain literal union).
  - omitted is a warning in `Problem.codes`; the treemap ("has no room to be drawn", "its box is too small") and a
    form's restatement (Fit.ts) raise it as info, cynefin as a warning. unknown-shape is a warning; architecture's
    unknown icon raises it as info.
  - unknown-engine draws with layered but its fix names grid ("no engine named elk is available; drawn with
    layered"): applying the fix changes the drawing.
  - Messages: unsupported's for a shape has two spaces after the shape's name (`shape blob··is drawn`); the treemap's
    overflow names the part id, not the name ("A_section_whose_name_runs_on_and_on…'s name is cut short"); lossy
    for a `%%{init}%%` directive says "front matter config is not kept" though the text has no front matter.
  - `Agent.guide({ need })` counts words of three letters and more, stop words included: "Messages between the
    client and the token endpoint: where the code verifier travels" ranks block and cynefin above sequence after
    "and".
- **Planned, with what each lacks:** drag-xychart-draw-guess, railroad-json, railroad-uri-abnf and railroad-semver
  wait for the lead's word that rewrite has fixes-d's work (not on rewrite at 8b513f70).
- **Sources replaced:** genui-ghost-diagram's "questions about the library's own docs": the docs keep no record of
  questions, so its one question is written from the docs' pages, as the brief says, and its source says so.
- **Titles and types refined:** check-every-problem-code draws a kanban for "all" and shows models, so its title says
  "a model"; genui-page-edit draws the edit's flowchart for "any"; genui-ghost-diagram adds sankey, its first ghost.
- **Upstream issues:** none.

## Fixes (lane fixes-d)

Lane fixes-d took ex-charts-maps' findings (its items 1 to 9 above), fixed in step 8e's and 8f's code, with value
drags, look rules for the types that took none, and xychart's data labels at 390. Each fix has a test that failed
before it. Choices the declarations leave open:

- sankey, labels (4fcd5b68, 8c5a91cd). The scene lint sees text over text, never text over a filled shape, so a
  label over a band was silent. A label tries spots in order and takes the first that covers no band (its cubic,
  sampled), no other bar and no label: the outer columns' outside, wrapped to the room there; else beside its bar
  towards the middle, anywhere along the bar in half lines, then the other side, then above and below. A label with
  no clear spot takes the one that costs least (off the chart 1e6, a label 1e4, another bar 100, a band 1) and the
  drawing says `overlap` at /nodes/<name>; sankey-us-energy-flow, format-csv-flows and sankey-entry-bytes declare it.
- pie, shares (e0dd2706): a slice that is there never reads 0%: under 0.05% it is "<0.1%", under 10% one decimal.
- xychart, the Mermaid writer (95fe36ac). Mermaid's xychart holds no gap and no series id. A series is written up to
  its first gap (a gap after the last value reads back as one); one that starts with a gap is not written. The
  values left off and an unwritten series are `lossy` warnings, an id and a bar's point label `lossy` info: the
  data changes in the first two, only names in the others.
- xychart, axes (dfbcac0f): a tick that is a whole number under 10,000 is written plain (years); the axis line lies
  at 0 where the drawn axis holds 0, else at the plot's low edge.
- xychart, line dots (dad57536). Where a line's points sit closer than a press target (24 px, the board's plate) the
  dots are bare: still each row's part and press target, so nothing goes unsaid and a point can still be pressed.
  Vega-Lite draws no points on a line unless asked.
- xychart, data labels (946c4818): with two or more bar series a value is no wider than its bar's slot (bars side by
  side have no gap to hang into); a wider one asks for a wider chart, and the fit takes the compact form.
- radar, the legend (f79cd737): a swatch draws its curve's dash. The API question, whether look rules should set a
  curve's stroke width and opacity: Look.Style already declares both (Look.ts), and the order kit's `styled` paints
  them; radar takes only a rule's colour and dash and drops the rest unsaid, as pie, xychart, quadrant and sankey
  do. They should be honoured, the way the order types are: strokeWidth on the curve's outline (now
  `m.stroke.edge`), opacity on its area (now 0.2), and every field a chart cannot draw (size, weight, font, shape,
  head, tail, icon) said `unhonored` at /look/rules/<i>/set/<field>, which `styled`'s report gives as it does for
  venn. No declaration changes; each chart's drawing takes a few lines, and a look that sets a width or an opacity
  today draws differently after (none of the docs examples does). Not built (the brief); the lead's call.
- wardley, labels (1ed137fc). Lines are every link, the evolve arrows and the pipelines' boxes; marks the dots,
  rings and inertia bars; the axes the plot's left and bottom edges. A component's label takes the first of its four
  corners, two sides, above and below whose halo covers none and whose words meet no other words (words compared by
  their bare boxes, as a halo a pixel over a halo hides nothing); a link's label either side of its middle or a third
  of the way along. Anchors' words are blocked first; links' labels are placed once every line and mark is down. A
  label `labelOffset` places, or one under its pipeline's box, stays, and is said `overlap` when it covers something.
- packet, bit numbers (51472faa): a row's numbers take the lowest line where each clears the one before by 4 px.
- Look rules (d18133bd, 4abdf123, 8acf2415). wardley, packet and railroad paint with the order kit's `styled`
  (unchanged): a part's shape (wardley's dot, packet's box in the grid and bar in the list, railroad's pieces and
  ends) takes fill, stroke, strokeWidth, dash and opacity, its lines all but fill, wardley's arrowheads the stroke as
  their fill, words `color`; `hidden` leaves the part's marks out and keeps its place; press targets and halos stay.
  venn paints its circles and overlaps the same way itself, under Mermaid's styles (the model's own CSS on an id),
  which win where both set a field, as the text's own words are its author's last say; what else a rule sets is said
  by unhonored.ts's `looksUndrawn`, the report `styled` gives without its painting (the kit's painting cost venn's
  entry 384 B gzip). info has no parts: `looksNone`, beside `honorsNone`, says every rule for it (by
  `type: "info"`, in the look's rules or its own look) `unhonored` at /look/rules/<i>, with a fix that removes it.
- Value drags (d62254b2, fd25d0c4, a54aecbf, 1e652439, 3e47c3f, b425ca8, 941dd4f). Pie's slices and Sankey's links
  declare `value: "value"`; a press on a closed outline (a Sankey band) holds the shape, not an end, so the band is a
  value drag. A quadrant point's two numbers are a `Drag.vary` of the type's own (quadrant/drag.ts), no declaration
  added: x and y kept to 0..1, the keyboard's nudge 0.05, the renders drawing the solved numbers to a billionth so the
  slope the vary reads off them is exact, the drop rounded to thousandths by `Drag.onDrop` (under a pixel). A page's
  `Drag.onDrop` around it maps the drop first (an outer map runs before an inner one, and Drag.onDrop's doc names no
  order), so drag-quadrant-guess rounds its guess itself. On a single-series xychart (`model.series.length === 1`), a
  row's bar or line point (including dense bare dots) takes a `Drag.vary` of the type's own (xychart/drag.ts, no
  `Part.collection` change, 0 B added to the board page) varying `/rows/<label>/values/0`, constrained to
  `y.min..y.max` when both ends are authored (else ±10³⁰⁰), with drops rounded to hundredths (or millionths on
  sub-unit scales); `internal/drag.ts`'s `mainMark` delegates to `mainMarks` and matches a part's first `series` mark
  when no mark carries its key (`rows/<label>.#0`), saving 15 B on the board page (93,466 -> 93,451 B). The feel laws
  pass for Pie, QuadrantChart, Sankey and XyChart, and found four faults in the engine (internal/drag.ts), each fixed
  and said in Drag.vary's doc (FRICTION.md):
  - A vary with no constraint is kept to what the check accepts, as a discrete state is: a solve whose state the
    model refuses (a slice below 0, a value not finite) keeps the numbers it had. That is one whole-model check per
    solve for such a vary (the value drags); a vary with a constraint (pins, the quadrant, xychart) checks nothing more.
  - A solution that is not finite keeps the numbers before it (a slope read off renders that saturate, a slice near
    the whole pie, sends a step past any number), and the value node rounds to hundredths only below 1e15.
  - Within a constraint, after the farthest point on the way, each number alone goes as far on as it allows, so a
    point held at one edge slides along it; the bisection runs to the doubles' precision (52 halvings).
  - With no guess, each slope is read nudged by its step, back where on leaves the constraint (a point at the edge
    read nothing off a nudge its state clamped).
    The follow law holds for varies of two numbers or more: one number moves the point along one curve, which the
    pointer leaves as it pleases. drag-quadrant-guess now keeps the quadrant's drag for the language and adds the
    reveal; every other part stays.
- Still not wired, the lead's call: multi-series xychart rows (`model.series.length > 1`) and radar's points hold
  their numbers in a `values` array, one per series (xychart) or per axis (radar), and a drag holds one part: a bar's
  part is its row, its series only among the mark's `parts`, and an Override sees the part, not the press. `value`
  names one number field, so neither can be declared. A declaration that would: `value?: string | { readonly field:
  string; readonly by: string }` in Part.collection's options, `by` naming the collection whose part among the pressed
  mark's `parts` picks the entry (xychart rows `{ field: "values", by: "series" }`, radar curves `{ field: "values",
  by: "axes" }`), with the press's mark carried in the grab (internal) for the value node to read; radar would also
  draw a mark per vertex tagged with its axis. drag-xychart-draw-guess keeps its `needs` (a drawn series is many
  values in one drag).
- For the lead: quadrant-languages-admired-desired could list `drag` again, and packet-tcp-header,
  venn-types-three-tools and wardley-effect-ecosystem `look` (ex-charts-maps took them off because the types had
  neither); `drag` makes the page a live board (about 166 KB), so it is left as it is.
- Item 12, railroad nested sequences (5b4d9c5). A sequence inside a `choice`, `optional` or `repetition` now breaks
  into stacked rows joined by return tracks when it does not fit at the drawn width (flattening nested non-empty
  sequences; re-laying out any child wider than the inner row width; subtracting `8 * R` inside a `min === 0`
  repetition for both loop and bypass). `Box.out` records the drop from a stacked sequence's entry row to its last
  row's exit; `choice` and `around` collect that exit cleanly back up to the enclosing track's line (and `around`'s
  under-loop leaves from the last row's exit and returns to the first row's entry). Single-row diagrams are unchanged
  (railroad-mermaid-pie snapshots hold). At 390 px: RFC 8259 JSON drops 458 -> 334 px, RFC 3986 URI ABNF 562 -> 366 px,
  SemVer 2.0.0 BNF 582 -> 378 px, each with 0 overlaps, 0 scrolls and every word kept. Building the three docs example
  pages (`railroad-json`, `railroad-uri-abnf`, `railroad-semver`) and clearing their `needs` in `catalog.json` is left
  for lane `fixes-f` item 7.
- Upstream issues: none found.

## Fixes (lane fixes-e)

Twelve items from `research/work/lead/13-15/briefs/fixes-e/brief-spawn.md`, merged with `rewrite` (`70efc56a`) at
`82a2039c`, plus byte reclamation holding the board page under the `U-board-93` 93,500 B ceiling:

- **1, lines and borders at 3:1 (`3e7b73c8`, `e6157be0`, `f63b446d`, `af3ba9ce`, `9964898c`, `7891b63c`, `50a9decf`):**
  `Scenes.legible` now judges both words (4.5:1, WCAG 1.4.3) and non-grid lines and borders (3:1, WCAG 1.4.11) where
  an author's colour appears, picking the first readable look token (`edge`, `strong`, `textOnAccent`, `#000000`,
  `#ffffff`) for look-painted strokes and reporting `low-contrast` once per part for author-painted strokes. Lines
  are sampled at the midpoints of segments in their first, middle and last thirds; strokes matching `canvas` or their
  own fill are exempt; a border on a filled shape skips its own fill by probing `covers()` around the stroke point
  rather than pulling `Scene.distance` into draw-only bundles. `bench/audit/audit.ts` renders dark looks in dark mode
  and checks boundaries against the ground beneath them. Corpus tests updated for author outlines under 3:1
  (`d206c5d4`, `3ea68d97`); `Legible.test.ts` covers lines, borders, casings and dark schemes.
- **2, rail lanes and 50/200-node graphs at 1440 px (`737a82b9`, `9a59dd87`):**
  - _Rail lanes:_ `engines/rail.ts` routes lines that cannot run straight down out the foot of their stop, left into
    a shared lane per target stop clear of every stop passed (stops' dots, words and labels above them), packing
    overlapping lanes 6 px apart shortest-innermost and sharing `rounded()` in `internal/place.ts` with `compose.ts`.
    `perf-layout-budgets` (390) and `flowchart-effect-module-graph` / `check-limits` (390, 960) drop to 0 overlaps.
  - _Why 50- and 200-node graphs take `rail` at 1440 px (investigated; no ladder bug):_ at 1440 px with a 12 px text
    floor and 14 px body text (`minScale = 12/14 = 0.857`), the widest natural drawing that fits without breaching
    the floor is **1,680 px**. Measured on `bench/fixtures/graphs.json` / `layout-budgets.json`:
    - 20-node graph: `wide` (LR) plain 1,959.9 / tight 1,743.9 px (> 1,680); `tall` (TB) plain **728.9 px** (fits
      1440 at scale 1); 390 takes `rail` (288 px, 0 overlaps).
    - 50-node graph (50 nodes, 68 edges, 4 groups): `wide` plain 2,956.6 / tight 2,644.6 px; `tall` plain 1,911.2 /
      tight **1,830.9 px** (9 nodes in widest rank, 4 groups 475–798 px wide; 1,994.2 px without groups); `narrow`
      tight **1,831.5 px**. The ladder lays out `tall` (tight) and `narrow` (tight), sees `1440 / 1830.9 = 0.786`
      (11.01 px text < 12 px floor), and legitimately falls through to `rail` (423 px, scale 1, 0 overlaps).
    - 200-node graph (200 nodes, 265 edges, 8 groups): `wide` plain 6,266.6 / tight 5,666.6 px; `tall` plain 4,346.1 /
      tight **4,174.5 px** (16 nodes in widest rank, 8 groups 1,300–1,470 px wide; `Needs.needs` lower bound 2,839 px
      > 1,680); `narrow` tight **4,150.8 px**. Legitimately takes `rail` (818 px, scale 1, 0 overlaps).
    - `check-limits` (effect module graph): 0 overlaps at 390 (rail, 259 px), 960 (rail, 259 px; tight TB is 1,135.3
      px > 1,120 px ceiling at 960), and 1440 (wide, 1,176.8 px).
- **3, widths at 390 px (`f846a85a`, `1eef765a`, `c1429aed`, `686e134a`):**
  - _Flowchart rounding:_ `internal/graph.ts`'s `frame()` absorbs up to 2 px of pixel-rounding excess from its margins
    (shifting marks with `Scenes.move`), so a drawing whose parts round up to 391 px never scales (`flowchart-format-render`,
    `genui-ghost-diagram`, `effect-board-component` now draw at 390 px, scale 1; tested in `Flowchart.test.ts`).
  - _Sequence narrow box:_ `types/sequence/layout.ts` extends a `box` around narrow's outer participant heads as far as
    those heads reach (`sequence-oauth-pkce` fits 390 px without scaling; tested in `Sequence.test.ts`).
  - _State narrow padding:_ `types/state/draw.ts` passes `narrow: 10 * font.size` to `Kit.draw` when `edgeLabels === "notes"`,
    giving 6 px side padding in narrow forms so `motion-scroll-score` and `state-tcp-connection` drop from 414.3 px
    (scale 0.94) to **387.6 px** (scale 1, 0 `moved-label`; tested in `State.test.ts`).
- **4, sequence `describe` names (`ca31d0e6`, `2ca69c6e`):**
  `types/sequence/draw.ts`'s `describe` names each message's ends by participant display names rather than ids; updated
  `Sequence.test.ts` and `mcp-look-png`'s recorded transcript.
- **5, block group id fallback (`5aa6c74f`, `3387da4d`, `af4f723c`):**
  `internal/graph.ts` names a group with no caption by its `id`, as nodes with no label already do, covering block and
  all graph-kit types (`Block.test.ts`).
- **6, `Diagram.draw` `maxParts` doc (`03b60ef9`):**
  Documented in `Diagram.ts` (and `FRICTION.md`) that `Kernel.Budget.maxParts` is enforced by the unknown-input doors
  (`check`, `problems`, `salvage`, `drawUnknown`, `Patch.applyUnknown`), while `Diagram.draw` draws any model within
  `maxUnits`; pinned in `Diagram.test.ts`.
- **7, `Testing.arbitrary` well-formed UTF-16 (`2a6c8b17`, `54f41e29`, `27b8d713`):**
  `testing/index.ts` replaces lone UTF-16 surrogates with `?` (avoiding both ill-formed XML/UTF-16 and empty-string
  collapses from dropping them); tested in `Testing.test.ts`.
- **8, duplicate lines (`e52dc00c`):**
  Verified Mermaid allows duplicate edges between the same endpoints; `internal/dragGen.ts` skips reconnect drop choices
  that would duplicate an edge already present (`Drag.test.ts`).
- **9, words-over-shape overlap check (`18de96ec`, `50a9decf`):**
  `internal/scene.ts`'s `shapesUnder` (run in `overlapsOf` and `lint`) flags a label whose ink box overlaps another
  part's filled non-ground shape (`group`, `lane`, `grid`, `axis`, `edge` exempt) unless that shape encloses the label's
  own part or is hidden by a later non-halo shape (`Scene.test.ts`).
- **10, Arabic text width (`c0c545ec`):**
  Geist has no Arabic glyphs (`U+0600..U+06FF`), so `internal/text.ts` previously fell back to Latin `'n'` (581 units
  at weight 400), over-measuring Arabic by ~1.69x. Arabic combining marks (`0x064b..0x065f`, `0x0670`) now measure `0`
  and base Arabic letters scale to `0.68 * n` (~395/402/409 units at weights 400/500/600). Measured against Chrome
  canvas at 14 px across six system fonts (`system-ui`/SF Arabic, `sans-serif`/Geeza Pro, `Arial`, `Verdana`, `Times`,
  `Helvetica Neue`) on eight Arabic phrases:
  - `"الأمم المتحدة"`: builtin **101.1 -> 69.9 px** vs Chrome `sans-serif`/Geeza Pro 59.9, `Verdana` 60.9, `Times` 59.5,
    `Arial` 55.5, `system-ui`/SF Arabic 74.9 px.
  - `"العربية"` (`layout-scripts`): builtin **56.9 -> 38.7 px** vs Chrome `sans-serif` 31.8, `Arial` 30.2, `system-ui`
    36.0 px (38.7 at weight 600 — no overflow risk in any font).
  - `"السَّلَامُ عَلَيْكُمْ"` (with harakat): builtin **166.2 -> 64.3 px** vs `system-ui` 70.4, `sans-serif` 61.4 px.
    Tested in `Text.test.ts`; updated `layout-scripts.{390,1440}.txt`.
- **11, `Data.parse` (`0d712eea`):**
  Exported `Data.parse(diagram, format)` in `Data.ts` (and `FRICTION.md`, `etc/effect-diagram.api.md`) to parse any
  format (`json`, `json5`, `jsonc`, `yaml`, `toml`, `lines`) to an unchecked document so `Diagram.problems` reports
  per-field JSON pointers rather than one `syntax` error at `""`; tested in `Data.test.ts`.
- **12, swimlane honouring `previous` (`72276150`, `1a34bc81`):**
  `types/swimlane/draw.ts`'s `laned` runs fresh first and returns it bit-identically whenever `isStill` holds every
  recalled node and group up to one uniform shift (`<= 1e-6`, guaranteeing `testing.nearStill` on the guide example,
  all 13 corpus models, and arbitrary models). On edits, `layout(prev)` forwards nested-group members' previous places
  to the inner engine (they move rigidly with their lane) and uses `orderRow` to preserve each lane row's previous
  across-flow order when fresh layout flips previously drawn units. Tested in `Swimlane.test.ts`.
- **Byte reclamation under `U-board-93` (93,500 B ceiling):**
  After merging `70efc56a`, `bench/fixtures/board-page.ts` rose to 95,564 B (+2,279 B over `70efc56a`'s 93,285 B).
  Six commits (`abd9d72d`, `6a7f67ae`, `9a59dd87`, `8a79f142`, `686e134a`, `7891b63c`, `50a9decf`, `278ff7a5` —
  dropping dead `Look.audit().filter(Problem.isError)` in `board.ts`, compacting `color.ts` + `look.ts`, sharing
  `rounded` across `compose`/`rail`, using `Scenes.move` in `graph.ts`, probing `covers` instead of `distance` in
  `legible`, splitting `overlapsOf` from `lint` so draw/UI/board bundles tree-shake `Scene.lint`, and scoping
  `BoardView` classes by breakpoints instead of hashing) reclaimed **-2,571 B** on the board page, landing at
  **92,993 / 93,300 B** (507 B below ceiling, 292 B smaller than `70efc56a`).
- **Verification (commit `10c96934`, load 8.90–44.94):**
  - `bun run ready`: ok in 350.0 s (`types` 14.8, `lint` 0.4, `tests` 45.4, `laws` 5.6, `gone` 0.4, `lines` 23.4 [36,774 / 40,900], `bytes` 4.2 [415 weighed, 0 pending; board page 92,993 / 93,300 B], `pure` 0.4 [218 modules], `api` 252.3, `packed` 3.1).
  - `bun bench/plant.ts`: 35 of 35 plants failed their gate as expected; reset `ready` ok in 303.6 s.
  - `bun bench/release.ts --only audit` (Chrome, 522 drawings, 5,742 page runs, 154.1 s, load 3.59–8.90): **17 pass, 3 open, 1 info** (all width rows pass: 0 words lost, 0 wider than room, 0 text < 12 px, flowchart 113/114, sequence 38/38, gantt 11/11, pie+xychart 10/10; all 6 text-contrast rows pass at 0 unreported; `looks darkExplicit`, `looks darkAuto`, `looks mismatchAuto` lines under 3:1 pass at **0** [down from 17]; `looks light`, `looks dark`, `looks mismatch` drop from **17 -> 1**). The single remaining open line across all 2,887 lines is `radar-002`'s `curves/c3.outline` (`ed-s-categorical_2e_5`, `#d55e00` at 2.92:1 over the double-stacked `opacity: 0.2` palette fills of `c1` `#3764cd` and `c2` `#202730` -> `#b2bbc9`). `radar-002` uses only palette tokens (no author colours), so `legible` rightly leaves it alone (replacing its series stroke with `edge` would break legend matching, and `types/radar/draw.ts` belongs to charts/lane `fixes-d`, where lower fill opacity or a canvas casing fixes it cleanly).
- **Upstream issues:** none.

## Fixes (lane fixes-f)

What `ex-features-3` found in the check, problem severities, layout fix, messages, agent guide and docs, plus `check-every-problem-code`'s coverage of the types' own codes.

- **Item 1 (`wrong-value` for misspelt `Schema.Literals`, c208bce7, Step 2):** `internal/check.ts`'s `AnyOf` case now checks `literals(issue.ast)` when `memberOf` finds no tagged-union member, and routes plain literal unions through `choice`, which names every allowed choice and offers a replace fix only when `Keys.nearest` lies within `Keys.inReach` (past reach: choices named, no fix).
- **Item 2 (Strict problem severities across the library, ac9b8951..f5fe38a4, 90aa50cb, cf906403):** One code keeps one severity everywhere, the way diagnostic systems work (TypeScript, Rust, ESLint), so an agent or caller reading `Problem.codes` or `Diagram.codes` can trust a code's severity without branching on context.
  - **Group A (aligned to `Problem.codes`):** `omitted` raised from `info` to `warning` in `Fit.ts`, `agentflow`, `gantt` (×2), `eventmodeling`, `sequence` (×7), `treemap`, `treeview`, `mindmap` and `wardley`; `lossy` lowered from `warning` to `info` in `treemap`, `treeview`, `ishikawa`, `xychart` (reader and, after merging `fixes-d`, writer in `8ea3848e`), `radar`, `cynefin` (×2), `packet` and `railroad`; `unknown-shape` raised from `info` to `warning` in `architecture`; `unmet` and `unhonored` raised from `info` to `warning` in `gantt`. All other new raises from `fixes-d` (`sankey/draw.ts`, `wardley/draw.ts`, `venn/draw.ts`, `packet/draw.ts`, `railroad/draw.ts`, `info/draw.ts`, `internal/unhonored.ts`) already matched `Problem.codes`.
  - **Group B (namespaced warning codes, errors on broken scenes/looks, `Diagram.prefixes`):**
    - Four places that continued after an error code now declare and raise their own `warning` codes in `Diagram.codes` (FRICTION.md): `gantt/dropped-ref` (with retarget fix), `eventmodeling/dropped-ref`, `gitGraph/same-id` (with label-removal fix) and `journey/score` (with clamp fix). `bench/codes.ts` and `MIGRATING.md` map `gitgraph-duplicate-id`, `id-unknown`, `journey-score-range` and the `eventmodeling-*` notes to them.
    - `Scene.lint` (mark outside scene) and `Look.audit` (×2) / `Look.tint` (shared `problem` helper, used by `Sequence` via `K.tinter`) raise `wrong-value` at `error`.
    - `Diagram.prefixes` raises `omitted` at `warning` (instead of `syntax` at `warning`) while streamed JSON bytes remain outside what is drawn, with its JSDoc in `internal/streams.ts` updated (FRICTION.md).
  - **Group C (declared refusal contracts kept):** `unsupported` at `error` when `Mermaid.write` (or `Data`/`Cli`/`Agent`) refuses to write, and `omitted` at `error` in `internal/pipeline.ts` when a type's draw throws.
  - **Strict codes law (`testing/index.ts`, f5fe38a4):** `undeclared` now verifies every problem's severity against `Problem.codes` / `diagram.codes`, exempting only those exact two declared refusals (documented on `laws` and `corpus`). A `WrongSeverity` mutant in `test/laws/mutants.test.ts` proves the law catches an off-row severity; all 33 types pass `bun run laws`, and a source scan across `packages/effect-diagram/src/` finds zero remaining off-row raises across all 81 declared codes (31 built-in + 50 type codes). Five treemap docs examples (`perf-bytes-per-import`, `treemap-src-by-folder`, `treemap-types-bundle`, `treemap-effect-exports`, `treemap-federal-agencies`) now declare `omitted` in `problems` since `omitted` is a warning rather than info.
- **Item 3 (`unknown-engine` fix keeps the drawing as drawn, 265daf1f, Step 4):** `internal/compose.ts` `pick` and `engineOf` now emit the fix pointing to the engine that actually drew the diagram or group (`fallback.name` or the enclosing engine) rather than `nearest(...)`, dropping the unused `nearest` import; applying the fix redraws identically.
- **Item 4 (Three message fixes, 8cfba23e, e38d4f4c, 88f0a017, 023fd8a4):** Flowchart `unsupported` trims the shape name (`v.trim()`) so `shape blob is drawn` has no double space (Step 7); treemap overflow and omitted messages name `n.name ?? n.id` instead of the id alone (Step 8d); `Mermaid.ts` records the first config directive's type and span and names `the <type> directive` (or `the <type> directive's <subpath>`) when no front matter is present (Step 6).
- **Item 5 (`Agent.guide({ need })`, 39900095, Step 11):** `Agent.ts` adds a `/*#__PURE__*/` English stop-word set (deliberately keeping `"where"`, which is `sankey`'s core word and drives `genui-ghost-diagram` word 1) and weights matching words by inverse document frequency (`Math.log((N + 1) / (df + 1)) + 1`) computed over `types`' `guide.use` words only. Computing `df` over `use + avoid` penalised `sequence` because seven other types name `"messages"` and `"between"` in their `avoid` prose pointing to `sequence`. `"Messages between the client and the token endpoint: where the code verifier travels"` now ranks `sequence` first, stop-word-only queries return no match, and `genui-ghost-diagram` still produces `[[1, "Where", "sankey"], [9, "decision", "flowchart"]]`.
- **Item 6 (Docs catalog, 89e6d0d0, Step 15):** Updated `format-lazy-grammars` from the nonexistent `LoadError` to `Problem.DiagramError` (`Unreadable`). Audited all four built examples carrying `needs` and dropped all four as stale: `xychart-keeling-curve` and `format-csv-series` already run on built `Data.csv`; `custom-route-strip` already runs on built `Diagram.make`, `Part` and `Diagram.network`; `effect-stream-earthquakes` already runs on `Stream`, `Diagram.draw` and `Motion.between`.
- **Item 7 (Four new examples after merging `fixes-d`, d0b2f62a, Step 13):** Built all four examples and dropped their `needs` in `apps/docs/src/catalog.json`, with 390 px and 1440 px snapshots and `apps/docs/test/code.test.ts` checks:
  - `railroad-json` (RFC 8259 §2–7 JSON grammar in ABNF, `look` rule accenting `object`, `member`, `array`; 363.7 px at 390, 0 overlaps, 0 scrolls).
  - `railroad-uri-abnf` (RFC 3986 Appendix A URI syntax in ABNF including counted IPv6 repetitions, with `zoom` board session proving `+`, wheel zoom and `0` reset run 0 redraws; 365.7 px at 390).
  - `railroad-semver` (SemVer 2.0.0 BNF in EBNF, with `check` code proving clean 0 problems, `duplicate-id` with rename fix on a repeated rule, and `syntax` with exact span on an unclosed group; 378.3 px at 390).
  - `drag-xychart-draw-guess` (NOAA Mauna Loa annual means 1995–2025 every 2 years from `co2-mm-mlo.csv`; `CurveGuess` board island starts flat after 2015 so the reader drags 2017–2025 vertically using `fixes-d`'s single-series `xychart/drag.ts`, while historical years stay fixed, and dropping 2025 keeps `"Your guess"` and reveals `"Measured at Mauna Loa"` over a 900 ms `Drag.withDropTransition`). `--docs-rows` added the four first rows and kept four genuine lowerings (`/`, `xychart-keeling-curve`, `xychart-gistemp`, `xychart-effect-downloads`).
- **Item 8 (`check-every-problem-code`, dfb18331, Step 13):** Extended `apps/docs/examples/code/check-every-problem-code.ts` and `apps/docs/examples/check-every-problem-code.ts` so every built-in code (31, main board) and every type's own code (`Diagram.codes`: 50 across 11 types — gantt 11, sequence 10, xychart 7, sankey 5, venn 5, quadrantChart 3, radar 3, pie 2, gitGraph 2, eventmodeling 1, journey 1 — `also` board) is raised through the public API and verified for expected severity and fix presence. `gantt/too-much-work` is triggered in ~4.5 ms via padded `today` text (`work += text.length + template.length`) instead of iterating four million excluded days.
- **Upstream issues:** none found.

## Cleanup (step 15)

Baseline measured at `rewrite` `de9cf41a` (after merging `fixes-b` follow-up, `fixes-d`, `fixes-e`, and `fixes-f`), before any cleanup changes. Target: at least 10% fewer package code lines against `70efc56a`'s 36,552 (32,900 or fewer; ~4,335+ lines to remove from `de9cf41a`'s 37,235).

### 1. Code lines per step and per area (`bun run lines`, `bench/lib/loc.ts`)

Package total: **37,235 code lines** across 222 files (budget 40,900; today's `main`: 62,310).

- **By step (`bun run lines`):** 1 Ground `+0/0`, 2 Model `+2,258/2,260`, 3 Paint `+2,172/2,180`, 4 Layout `+4,012/4,030`, 5 Fit `+506/510`, 6 Read `+787/810`, 7 Flowchart `+1,660/1,660`, 8a Graphs `+3,111/3,600`, 8b Grid `+1,894/3,470`, 8c Order `+5,509/5,510`, 8d Trees `+1,649/1,730`, 8e Charts `+4,775/6,610`, 8f Maps/strips/info `+3,047/3,180`, 9 Motion `+601/620`, 10 Drag & Board `+2,785/3,100`, 11 Png/Agent/Cli `+1,401/1,450`, 12 UI `+1,070/1,080`.
- **By package area:** `src/types/*` 19,734 (33 types: `sequence` 2,038, `xychart` 1,160, `gantt` 1,080, `wardley` 1,021, `railroad` 889, `flowchart` 872, `venn` 866, `sankey` 709, `gitgraph` 592, `c4` 560, `class` 528, `quadrant` 515, `eventmodeling` 513, `usecase` 504, `cynefin` 502, `treemap` 502, `radar` 480, `block` 469, `pie` 462, `agentflow` 440, `architecture` 431, `state` 413, `ishikawa` 365, `er` 361, `packet` 352, `mindmap` 351, `requirement` 311, `kanban` 292, `treeview` 285, `swimlane` 275, `timeline` 263, `journey` 250, `info` 88), `src/internal/` 9,309 (37 files), `src/` public 4,365 (25 files), `src/engines/` 2,422 (7 files), `src/testing/` 1,286 (5 files), `src/ui/` 1,001 (2 files), `bin/` 105 (2 files), `src/fonts/` 8 (1 file).
- **Largest modules (code lines):** `internal/compose.ts` 1,279, `engines/layered.ts` 1,096, `internal/graph.ts` 942, `internal/drag.ts` 894, `ui/BoardView.ts` 859, `testing/index.ts` 743, `internal/scene.ts` 731, `types/flowchart/mermaid.ts` 664, `Agent.ts` 650, `types/sequence/layout.ts` 633, `internal/board.ts` 606, `types/sequence/draw.ts` 584, `types/wardley/draw.ts` 578, `types/sequence/mermaid.ts` 527, `engines/grid.ts` 523, `types/xychart/layout.ts` 519, `types/railroad/draw.ts` 467, `internal/dragGen.ts` 449, `internal/look.ts` 424, `internal/motion.ts` 422, `types/gantt/draw.ts` 417, `internal/order.ts` 404, `internal/chart.ts` 385, `types/c4/mermaid.ts` 376, `testing/drag.ts` 364, `types/wardley/mermaid.ts` 357, `types/class/mermaid.ts` 350, `Cli.ts` 347, `types/pie/draw.ts` 346, `types/venn/draw.ts` 338.
- **Outside the package:** `apps/docs/src` 5,888 (43 files), `apps/docs/scripts` 821 (8 files), `apps/docs/examples` 10,932 (269 files), `bench/` 8,432 (39 files).

### 2. Unreferenced exports and internal symbols (TS 5.9 LanguageService `findReferences` across workspace)

- **Unused locals:** 0 (`noUnusedLocals: true` already enforces this).
- **Truly dead internal exports (0 references even inside own file):** 0.
- **Over-exported internal symbols (used only inside their own file; 72 symbols):** largest are `internal/compose.ts` `compose` (50L), `unhonored` (28L), `Composed`, `Options`; `internal/check.ts` `refProblems` (49L), `invalid`; `internal/text.ts` `measureWith` (30L), `widthOf` (20L); `internal/grammar.ts` `match` (16L), `format`; `internal/drag.ts` `VaryMemory` (13L), `Shown` (11L), `shift`; `internal/look.ts` `nudge` (12L), `LINES`, `TEXT`; `internal/color.ts` `oklab` (11L); `internal/reader.ts` `cssOf` (11L); `internal/chart.ts` `Paints` (10L), `targetsOf`, `At`; `internal/patch.ts` `Indexed`, `Failed`; `internal/keys.ts` `reach`, `Test`; `internal/place.ts` `loop`; `internal/run.ts` `slice`; `internal/time.ts` `isoWeek`; `internal/json.ts` `Read`; `internal/motion.ts` `Placed`; `internal/pipeline.ts` `Options`; `internal/unhonored.ts` `Drawn`; plus 38 helper types/functions in `types/*/{dates,plan,layout}.ts` and `testing/{drag,motion}.ts`. Drop redundant `export` keywords so module boundaries stay tight.
- **Tests-only internal export (1):** `testing/motion.ts` `play` (22L, re-exported/used by tests).
- **Unreferenced public exports (72 non-type + 96 type subpath exports):** all are declared public API surface (type aliases such as `Layout.Rule`, `Look.Style`, `Agent.*Params/*Result`, combinators such as `Drag.whenFar`, `Drag.withSnapRadius`, `Drag.during`, `Drag.withChaining`, `Agent.mcpHttp`, `Text.layerCanvas`, `Text.fromTables`). Keep declared public API intact unless an explicit API cleanup entry in `FRICTION.md` removes one.

### 3. Duplicated logic (token-sequence clone detection, >= 50 normalized tokens, >= 6 lines)

**209 clone pairs** detected across `packages/effect-diagram/src` (excluding `fonts/geist.ts` and imports):

- **Mermaid readers (`types/*/mermaid.ts`, 8,041 lines total):**
  - `internal/reader.ts` duplicated in `flowchart/mermaid.ts` (161 tokens, 139 tokens), `treemap/mermaid.ts` (172 tokens), and `wardley/mermaid.ts` (124 tokens).
  - Four tree readers (`treemap`, `treeview`, `ishikawa`, `mindmap`) repeat the same indent-stack parser (100–148 token clones across all four).
  - Graph/grid readers (`agentflow`, `c4`, `class`, `usecase`, `er`, `state`, `requirement`, `block`, `architecture`) repeat header, direction, quoted-label, edge, and style-class parsing (82–96 token clones).
  - Strips/maps (`cynefin`, `packet`, `railroad`) share 111-token header/block scaffolding.
- **Models & type indices (`types/*/model.ts` 2,115L, `types/*/index.ts` 1,406L):**
  - `quadrant`, `radar`, `xychart` repeat chart dimension/legend/axis Schema fields (109–128 token clones).
  - `journey`, `timeline`, `kanban` repeat section/item model blocks (79–132 tokens).
  - `class`, `state`, `er`, `requirement`, `agentflow`, `flowchart`, `usecase`, `architecture` repeat node/edge/group Schema patterns and `said` wrappers (75–118 tokens).
  - `index.ts` files across 33 types repeat `Diagram.make` / `guide` / `describe` / `codes` scaffolding (74–100 tokens).
- **Type drawings & layout kits (`types/*/draw.ts` 8,671L):**
  - `journey/draw.ts:40-114` <-> `timeline/draw.ts:40-104` (75 lines of parallel section/card layout).
  - `gantt/draw.ts:469-483` <-> `journey/draw.ts:180-193` (104 tokens).
  - `eventmodeling/draw.ts:301-313` <-> `kanban/draw.ts:140-150` (89 tokens).
  - `class/draw.ts:42-54` <-> `er/draw.ts:49-57` (123 tokens, compartment box measuring/painting).
  - `c4/draw.ts:49-60` <-> `requirement/draw.ts:45-56` (94 tokens, card badges).
  - `architecture/draw.ts:64-72` <-> `block/draw.ts:61-67` (83 tokens).
- **Render & engines:**
  - `engines/radial.ts:22-28` <-> `engines/stress.ts:30-36` (97 tokens, placement init).
  - `internal/compose.ts:69-74` <-> `internal/scene.ts:37-42` (85 tokens, box overlap helper).
  - `engines/layered.ts:678-685` <-> `686-693` (73 tokens, symmetric sweep logic).

### 4. Cyclomatic complexity (`./node_modules/.bin/oxlint -c .oxlintrc.json -W eslint/complexity packages/effect-diagram/src`)

**132 functions exceed complexity 20** (213 functions >= 15 by TS AST). Highest hotspots:

- `engines/layered.ts`: `ranks` **CC=86**, `ports` **CC=60**, `alignAcross` **CC=49**, `restart` **CC=44**, `along` **CC=42**, `chains` **CC=38**, `routeOf` **CC=36** (13 functions > 20).
- `types/treemap/draw.ts:149` **CC=66**; `types/xychart/layout.ts:147` **CC=65** and `:400` **CC=36**; `internal/scene.ts:767` `legible` **CC=58**; `types/eventmodeling/draw.ts:117` **CC=54**; `types/radar/draw.ts:81` **CC=49**; `types/gitgraph/draw.ts:52` **CC=49**; `types/venn/draw.ts:217` **CC=44** and `layout.ts:150` **CC=35**; `types/sequence/layout.ts:403` **CC=44**; `types/sankey/layout.ts:29` **CC=43**; `internal/lines.ts:94` **CC=41**; `Fit.ts:148` **CC=41**; `types/railroad/mermaid.ts:306` **CC=40**; `types/wardley/mermaid.ts:314` **CC=39**; `ui/BoardView.ts:215` **CC=38**; `internal/time.ts:196` **CC=38**; `internal/compose.ts:721` **CC=38** (9 functions > 20); `types/quadrant/draw.ts:120` **CC=37**; `types/flowchart/mermaid.ts:234` **CC=37**; `engines/tree.ts:27` **CC=37**; `internal/graph.ts:402,849` **CC=36**; `internal/board.ts:455` **CC=35**; `internal/check.ts:91,346` **CC=33/32**.

### 5. Functions within 20% of the 200-line cap (>= 160 lines) and parameter lists > 4

- **12 functions >= 160 lines:** `types/sankey/draw.ts:153` `drawing` (200L), `internal/graph.ts:402` `prepare` (197L), `types/xychart/draw.ts:80` `drawing` (193L), `types/quadrant/draw.ts:120` `drawing` (188L), `types/railroad/draw.ts:207` `ruleOf` (181L), `engines/grid.ts:414` `place` (180L), `types/eventmodeling/draw.ts:117` `drawing` (178L), `types/radar/draw.ts:81` `drawing` (175L), `types/sankey/layout.ts:29` `layout` (169L), `types/gitgraph/draw.ts:52` `drawing` (164L), `types/swimlane/draw.ts:67` `laned` (162L), `types/venn/draw.ts:217` `drawing` (160L).
- **122 functions with > 4 parameters:** peaked at 9 params (`types/wardley/draw.ts:113` `text`, `:359` `arrow`), 8 params (`engines/rail.ts:125` `column`, `internal/dragStart.ts:57` `start`). Group non-hot-path parameter lists into readonly option records during cleanup.

### 6. Options fields never set and single-value flags

- **14 options fields never set by any caller in workspace:** all 13 on public interfaces (`Agent.McpOptions.name/version`, `Board.Options.look/history`, `Drag.StartOptions.draw/keep`, `Fit.Options.minText/previous`, `Testing.FeelOptions.steps/seed/width`, `Testing.LawOptions.look`, `BoardView.Options.state`) are documented public options read by the library (keep); **1 internal field** `internal/compose.ts:335 Options.available` is never passed (check and remove if dead).
- **7 single-value public option fields** (`Board.Options.animate/reduced/pin`, `Diagram.DrawOptions.minText`, `Motion.TransitionOptions.stagger`, `BoardView.Options.desc/fill`): public API options that tests happen to exercise with one non-default value (keep).
- **1 single-value internal boolean parameter:** `internal/graph.ts:171 crossings(vertical)` is only ever called with `vertical = false` — dead branch, delete!

### 7. Assertions (`as T`), non-null assertions (`!`), `any`, and suppressions

Because `.oxlintrc.json` already enforces `consistent-type-assertions: never`, `no-explicit-any`, and `no-non-null-assertion` on `packages/effect-diagram/src/**`, the package source has **0 `as T`**, **0 `as any`/`as unknown`**, **0 `!`**, **262 `as const`**, **13 `explicit any`**, and **21 suppressions** (the prompt's baseline regex of 1,200 counted `import * as`, `as const`, and prose):

- **Group 1 — Removable by narrowing / refactoring (6 `explicit any` + 6 suppressions in `src/`, plus docs/bench):**
  - `Agent.ts:266,316`, `Cli.ts:95,146`, `internal/served.ts:12,18`: 6 repeated `Mermaid.Codec<any>` annotations and their 6 `oxlint-disable` comments can share one internal alias in `internal/served.ts` (reducing 6 suppressions to 1, or 0 if `Mermaid.Codec<unknown>` suffices).
  - Outside `src/`: `apps/docs/src` (33 `as T`, 5 `as any/unknown`, 61 `!`, 20 suppressions), `apps/docs/scripts` (18 `as T`, 9 `!`), `bench/` (67 `as T`, 18 `as any/unknown`, 79 `!`, 5 suppressions) — clean up removable casts and `!` where narrowing replaces them cleanly.
- **Group 2 — Needed by Schema, Effect, or Web/XML APIs (7 `explicit any` + 15 suppressions in `src/`):**
  - `Diagram.ts:126,178,180` (`Diagram<any, any>`, `Schema.Codec<M, any>`, `Schema.Codec<any, any>`) and `Mermaid.ts:39,283` (`Diagram.Diagram<M, any>`, `Codec<any>`): invariant `M`/`E` variance in `Schema.Codec` requires `any` for heterogeneous diagram/codec collections (5 suppressions).
  - `Problem.ts:140,146,152,163`, `Text.ts:81`, `Png.ts:29` (`schemaClassMissingBrand:off`): 6 declared unbranded `Schema.Class`/`Schema.TaggedError` classes.
  - `Svg.ts:67,90`, `internal/scene.ts:882` (`no-control-regex`): 3 XML 1.0 forbidden control-character filters (`\u0000-\u0008`).
  - `ui/BoardView.ts:471` (`newPromise:off`): Web Clipboard API `ClipboardItem` requires a `Promise<Blob>` synchronously inside user activation.
- **Group 3 — Hiding a real type error:** **0** in `packages/effect-diagram/src/**`.

### 8. Effect ~4.2.0 alignment & industry standards audit

- **Effect ~4.2.0:** Hot paths (engines, `scene.ts`, `text.ts`, `graph.ts`, `drag.ts` frame loop, `motion.ts` `at(t)`) are already free of Effect/Option/Match/HashMap/Data/Duration. Edge improvements to apply:
  - `Data.ts:52,61`: replace `throw new Error` + `try/catch` in TOML encoding with `Result.Result` directly.
  - `FontFiles.ts:57`: replace bare `try/catch` with `Effect.try` + `FontError`, and name public effectful functions in `FontFiles.ts`, `Png.ts`, `Agent.ts`, `Cli.ts` (all `outside` the bytes gate) with `Effect.fn` where tracing adds value.
  - Audit `dual` declarations vs implementations across `Patch.ts`, `Diagram.ts`, `Drag.ts`, `Kernel.ts`, `Scene.ts`, `Look.ts`, `Layout.ts`, `Motion.ts`.
  - Audit Schema-vs-interface derivations in public modules while keeping 0 `effect/Schema` modules on draw-only pages.
- **Industry standards:**
  - Extra strict tsconfig flags tested across all 6 tsconfigs: `noUncheckedSideEffectImports: true`, `allowUnreachableCode: false`, `allowUnusedLabels: false` have **0 errors** workspace-wide; `noPropertyAccessFromIndexSignature: true` has **0 errors** in `packages/effect-diagram`, `test`, `bin`, and root, and only **8 errors** in `apps/docs` and **76** in `bench` (all fixable with bracket notation without casts). Turn all four on in `tsconfig.base.json`.
  - `packages/effect-diagram/package.json`: ESM-only, `sideEffects: false`, `files` allow-list, `./internal/*: null` blocking deep imports. Check `publishConfig` (`provenance: true`, matching `node_modules/effect/package.json`) and verify `exports` condition ordering (`@effect-diagram/source` dev condition vs `types` first).
  - SVG 2: `Svg.ts` emits `role="img"`, `<title>`, `<desc>`, and unique escaped ids; `BoardView.ts` emits `role="img"` / `aria-label`, `<title>`, and screen-reader `.ed-said` HTML description.
  - WCAG 2.2 AA: 1.4.3 (text >= 4.5:1) passes 0/3,891 across all 6 schemes; 2.5.8 (>= 24 px targets) enforced by `Scene.lint` and press plates; **1.4.11 (non-text >= 3:1)** has 1 remaining open line across 2,887 lines (`radar-002` `curves/c3.outline` at `2.92:1` over stacked 0.2 fills) — fix in its own commit with its reason so all 6 looks audit rows pass at 0/2,887.
  - `RELEASING.md`: align `publishConfig` and trusted-publishing steps with Effect 4.2.0 (`node_modules/effect/package.json`).

### 9. Ranked cleanup plan (lines saved per unit of risk)

1. **Rank 1 — Shared Mermaid reader & indent-tree helpers (`clean-types`, ~700–1,000 lines saved, low risk):** deduplicate `flowchart`/`treemap`/`treeview`/`ishikawa`/`mindmap`/`agentflow`/`c4`/`class`/`usecase`/`er`/`state`/`wardley` readers into `internal/reader.ts` and `internal/treeReader.ts` (all `/*#__PURE__*/`, 0 bytes on draw-only pages).
2. **Rank 2 — Shared type drawings, kits, and giant `draw.ts`/`layout.ts` simplification (`clean-types`, ~1,500–2,200 lines saved, low–medium risk):** merge `journey`/`timeline` parallel draws and `gantt`/`eventmodeling`/`kanban` helpers in `internal/order.ts`; share `class`/`er`, `c4`/`requirement`, `architecture`/`block` card helpers in a dedicated internal module (keeping `board-page` untouched); remove dead `crossings(vertical)` branch and simplify `internal/graph.ts` (`prepare` 197L); slim `sequence` (2,038L), `xychart` (1,160L), `gantt` (1,080L), `wardley` (1,021L), `railroad` (889L), `venn` (866L), `sankey` (709L), `quadrant`, `radar`, `pie`, `treemap`, `gitgraph`, `swimlane`, fixing all 10 type functions >= 160 lines and breaking `radar-002`'s 2.92:1 line contrast in its own commit.
3. **Rank 3 — Shared model & index Schema factories (`clean-types`, ~350–550 lines saved, low risk):** factor common `/*#__PURE__*/` Schema helpers (`said`, chart dimensions/legend, common node/edge fields) across the 33 `model.ts` / `index.ts` files.
4. **Rank 4 — Render & layout engines simplification (`clean-render`, ~1,100–1,500 lines saved, medium risk):** refactor `internal/compose.ts` (1,279L, 9 functions CC > 20, drop unused `available` and over-exports), `engines/layered.ts` (1,096L, CC=86 `ranks`, CC=60 `ports`), `engines/grid.ts` (523L, 180L `place`), `engines/rail.ts`/`radial.ts`/`stress.ts`/`tree.ts` (share init/normalise in `internal/place.ts`), `internal/scene.ts` (731L, CC=58 `legible`), `internal/look.ts`, `Fit.ts`, `Svg.ts`, `internal/time.ts`; align `FontFiles.ts` with `Effect.fn` and `Effect.try`.
5. **Rank 5 — Edges simplification & Effect alignment (`clean-edges`, ~600–950 lines saved, low–medium risk):** simplify `internal/drag.ts` (894L), `internal/dragGen.ts` (449L), `internal/dragStart.ts` (8 params), `internal/board.ts` (606L), `ui/BoardView.ts` (859L, `blocks` CC=38), `Agent.ts` (650L), `Cli.ts` (347L), `internal/motion.ts` (422L), `testing/index.ts` (743L) & `testing/drag.ts` (364L); apply `Effect.fn` on `Agent`/`Cli`/`Png` and centralize `AnyCodec` to drop 5 `explicit-any` suppressions.
6. **Rank 6 — Core simplification & Effect alignment (`clean-core`, ~400–650 lines saved, low–medium risk):** simplify `internal/check.ts` (CC=33/32), `internal/lines.ts` (CC=41), `internal/json.ts` (CC=34), `internal/grammar.ts`, `Mermaid.ts`, `Data.ts` (replace TOML `throw`/`try` with `Result`), `Part.ts`, `Patch.ts`, `Diagram.ts`; drop 12 unnecessary internal `export`s; verify `dual` and `Schema.Type` consistency.
7. **Rank 7 — Docs, bench, and strict tsconfig / standards pass (`clean-docs-bench`, after package lanes merge, low risk):** enable `noPropertyAccessFromIndexSignature`, `noUncheckedSideEffectImports`, `allowUnreachableCode: false`, `allowUnusedLabels: false` in `tsconfig.base.json`; clean removable casts/non-null assertions/suppressions in `apps/docs` and `bench/`; verify `package.json` `exports`/`publishConfig` and `RELEASING.md` against Effect 4.2.0.

### 10. Cleanup pass results (merged at `1a3dcfa3`, plus strict tsconfig & standards polish)

All four disjoint cleanup lanes (`clean-core`, `clean-render`, `clean-types`, `clean-edges`) wrapped up cleanly with zero conflicts and zero public API changes (`packages/effect-diagram/etc/effect-diagram.api.md` unchanged):

- **Package code lines (`bun run lines`):** `37,235 -> 36,492` (**-743 code lines** across 224 files, below `70efc56a`'s 36,552 even after absorbing `fixes-b`/`d`/`e`/`f`; goal of 32,900 was not pursued further per user call to wrap up for review rather than code-golf).
  - `clean-core` (`d91618a0`): **-122 code lines** (`internal/check.ts` -23, `Part.ts` -20, `keys.ts` -12, `patch.ts` -10, `run.ts` -9, `Patch.ts` -8, `streams.ts`/`grammar.ts` -7 each); `Data.ts` TOML writer aligned with `effect/Result` (no `throw`/`try`); exhaustive `never` switch in `internal/check.ts`; 13 internal over-exports removed.
  - `clean-render` (`bf817b90`): **-321 code lines** (`internal/compose.ts` -130, `engines/layered.ts` -86, `internal/time.ts` -31, `engines/{tree,stress,rail,radial}` -61, `internal/look.ts` -10, `internal/scene.ts` -7, `unhonored.ts` -7, `Scale.ts` -7, `text.ts`/`color.ts` -6 each); `FontFiles.ts` aligned with `Effect.try` + `Effect.fn`; exhaustive `never` checks on `Scene.Mark`; 200-node layered layout ~18% faster on quick sanity check (`1.808 -> 1.483 ms`).
  - `clean-edges` (`d8aec655`): **-165 code lines** (`testing/drag.ts` -69, `internal/board.ts` -38, `testing/index.ts` -20, `ui/testing.ts` -16, `Cli.ts`/`Drag.ts` -9 each, `Agent.ts` -8); centralized `AnyCodec` in `internal/served.ts` (removing 4 `explicit any` suppressions from `Agent.ts` and `Cli.ts`); `Effect.fn` tracing on `Png.write` and all 6 `Agent` verbs; Effect 4.2 UI idioms (`UiStruct.evolve`, `Schema.Finite`) clearing all 7 `effect-tsgo` messages in owned files.
  - `clean-types` (`1a3dcfa3`): **-135 net code lines** (`flowchart/mermaid.ts` -92, unified `internal/treeReader.ts` -82 net across 4 tree readers, maps/strips readers -53, dropped dead `crossings(vertical)` branch in `internal/graph.ts`, shared `internal/graphCards.ts`, updated `etc/files.txt`); dedicated WCAG 2.2 AA 1.4.11 commit (`4994cfe4`) lowering radar curve fill opacity `0.2 -> 0.1` so `radar-002` clears 3:1 across all schemes (only the 6 radar docs snapshots changed).
- **Cyclomatic complexity (`./node_modules/.bin/oxlint -c .oxlintrc.json -W eslint/complexity packages/effect-diagram/src`):** **132 -> 39 warnings (-70%)** — 0 warnings in `core`, `edges`, and all render/layout engines (only `Fit.ts:148` and untouched order/charts/maps types remain).
- **Bytes (`bun bench/gates/bytes.ts` at `1a3dcfa3` vs `d98db616`):** 0 package/page regressions; **`board page` `93,150 -> 92,020 B` (-1,130 B, 1,480 B under the 93,500 B ceiling)**, `.` `127,981 -> 126,418 B` (-1,563 B), `./Layout` `31,472 -> 30,574 B` (-898 B), `flowchart page, draw only` `59,572 -> 58,636 B` (-936 B, 0 Schema modules), `./Board` -203 B, `./Drag` -166 B, `./ui` -141 B, `./Mermaid` -93 B, `./Part` -62 B, `./Scene` -59 B.
- **Industry standards checked against standards and Effect 4.2.0 (`node_modules/effect/package.json`, ledger `U-aligned`):**
  - Enabled four stricter TypeScript flags in `tsconfig.base.json` with zero casts added: `noPropertyAccessFromIndexSignature: true` (enforced across package, tests, bin, root and docs; disabled in `bench/tsconfig.json` for loose probe JSON), `noUncheckedSideEffectImports: true`, `allowUnreachableCode: false`, and `allowUnusedLabels: false`.
  - `packages/effect-diagram/package.json`: ESM-only (`"type": "module"`), `"sideEffects": false` (`bun run pure`), explicit `"files"` allow-list (`bun run check-packed`), `"./internal/*": null` preventing deep imports, `"types"` condition before `"default"` on every export (preceded only by the workspace dev condition `"@effect-diagram/source"`), and `"publishConfig": { "access": "public", "provenance": true, "tag": "beta" }` matching `node_modules/effect/package.json`'s `publishConfig.provenance: true`.
  - `RELEASING.md`: aligned with Effect's trusted-publishing / provenance release flow (`bun pm pack`, `check-packed`, npm OIDC trusted publisher, `~4.2.0` peer range).
  - SVG 2 & WCAG 2.2 AA: `Svg.ts` emits `role="img"`, `<title>`, `<desc>`, `aria-labelledby`, and injective escaped unique ids; 1.4.3 (text >= 4.5:1), 1.4.11 (non-text >= 3:1, `radar-002` fixed in `4994cfe4`), and 2.5.8 (24 px press targets/plates) verified in the release audit.

## Step 16: one style pass, internal/ by domain, the command's own package (lane internal-style-cli)

The user's three asks (2026-12-06): look rules applied once, centrally, with no kit or type styling on its own;
`internal/` grouped by what it is for; and the command split out of the library, now that the library's users never
need its platform. Branch `refactor/internal-style-cli` from `7cc81b6e`.

### internal/ by domain

`internal/` was 40 flat modules plus `engines/` beside it. Now each folder is one concern, and `src/engines/` moved
under `layout/`: `board/` (board, drag, dragGen, dragStart), `formats/` (grammar, json, lines, `mermaid/`), `kits/`
(the drawing kits: cells, chart, dodge, draw, graph, graphCards, needs, order, time, tree, unhonored), `layout/`
(combine, compose, detour, graphOps, place, quality, `engines/`), `look/` (color, look, style), `model/` (check, hash,
keys, model, patch, problem, schemas), `motion/`, `run/` (cuts, network, pipeline, run, served, sliced, streams) and `scene/`
(geist, geom, scene, svg, text). Only the paths changed; the move changes each page's gzip by a few bytes, from the
order Bun now emits the modules in.

### One style pass

- **Where:** `internal/look/style.ts`. `Style.make` resolves a type's rules for one model once per draw (each part's
  element found by its key, memoized per part and role) and is `Diagram.Context.style`; after `Fit.run`,
  `Style.paint` sets every rule's paint on every mark by its part and role, before the range check (a width a rule
  sets can be past SVG's range too), and `Style.unhonored` says each shaping field a type does not draw. The kits
  and types lost their own rule painting (`order.ts`'s `styled`, the kits' `unhonored` for look rules, chart's
  styler calls); a drawing reads only what it measures or places (`Look.Shaping`) and `hidden`.
- **What paint does:** text takes `color`, or `ink` (legible picks it) on a part whose shape a rule fills; a shape
  its `fill` if it has one and its `stroke`, width and dash if it has an outline; a line its `stroke`, width and
  dash; a line end (an edge's shape that is not the part's own mark: a head, a rail's dot) its line's colour, as its
  fill unless hollow; every mark `opacity`. Labels' halos, decorations and handles keep their paint. A mark no paint
  shows (opacity 0, or neither fill nor stroke: a press target) is left as it is, and `hidden` drops every mark of
  the part, its press target too. A colour chosen with a fill stays off words beside the fill when it does not read
  3:1 on the canvas (a rail's label beside its dot).
- **Keying:** a diagram keys parts by its catalog (`Keys.collsOf`, set on the type by `Diagram.make`); a page with no
  Schema (`Diagram.draw(drawable)`) keys each list in the model as `Part.collection` does by default (`id`, else
  `from->to`, else index, `Keys.listsOf`), and the six types whose parts that would miss or over-collect say theirs in
  `Drawable.collections` (pie by `label`, sankey nodes by `name` and links by `source`/`target`, xychart, quadrant,
  venn without `styles`, wardley without `stages`). `test/Style.test.ts` holds every type's draw-only keys to its
  catalog's.
- **`draws`:** the rule fields a drawing honours itself (or a function of the fitted scene when forms differ, as
  ishikawa's `list` honours the graph kit's while its `fish` does not). A shaping field it reads (the graph kit's
  `DRAWS`: size, weight, font, shape, head, tail; architecture adds `icon`; treemap's weight) is never `unhonored`; a
  paint field it derives (the periodic table example washes a rule's fill with `Look.tint`; radar scales its 0.1 wash
  and venn applies `opacity` to fills and overlaps without fading outlines or labels) is left as drawn. Knockout
  `stroke: "canvas"` halos and separators stay `"canvas"`.
- **A type's own emphasis** is no longer a rule the type prepends (mindmap's root, treeview's directories and
  highlights, ishikawa's head and categories): it is the node's own style, under every author rule. `derive` gives
  rules fields or implicit parts the drawing adds (mindmap's `depth`, ishikawa's `category`, gitGraph's implicit
  lanes).
- **Roles fixed so the pass paints the right marks:** sequence's actor shapes, packet's bars and wardley's dots are
  `node` (`Scene.lint` checks `small-target` per node part when a part already has a 24 px press target); kanban's
  priority, journey's score box and eventmodeling's kind badge are `decoration`; railroad's dots are `edge` (they take
  their rails' colour).
- **Behaviour changes, deliberate:** every type honours fill, stroke, width, dash, opacity and colour rules alike; a
  shaping field a type does not draw is `unhonored` (graph types now draw `shape` — except sectioned nodes, which stay
  boxes and report `unhonored` — and architecture draws `icon`); a rule with no role sets
  every mark of its parts, words too (the critical-path example now names `role: series` to fade only bars); venn's
  `styles` and a type's emphasis sit under author rules; C4's `textColor` reaches relation labels (new
  `low-contrast` rows in its test); railroad's dots are their rails' colour, not a tint with an outline.
- **Kept:** the graph kit still merges a node's rule style into the paint it draws from its spec (its spec styles,
  Mermaid's `style` and `classDef`, are the model's own paint, and the pass repaints the rule's over them, so the
  merge costs one spread). Chart types derive a series colour from the rule (one colour for a curve, its wash and its
  swatch); the pass paints over the marks the same way.
- **Cost:** `style.ts` is 3.1 KB minified and every page loads it; with the keying it needs (`Keys.listsOf`, `picks`,
  `same`) and the pipeline's part, a draw-only page grows by about 3.6 KB minified, 1.4 KB gzip. FRICTION.md has the
  rows raised.

### The command's own package (DECISIONS 1, revisited)

- **The split:** `packages/effect-diagram-cli` (npm `effect-diagram-cli`, bin `effect-diagram`) holds the bin and its
  registry of the 33 types, and alone depends on `@effect/platform-bun`; `effect-diagram` has no dependency but its
  peers. `effect-diagram/Cli` stays in the library (it is the command as data, platform-free, and reads internal
  modules); only the Bun entry moved. The library stays one package with subpaths, as Effect ships its own: the
  views need nothing installed, so splitting them out buys no install the user can skip.
- **The registry** was the bin's at first (`bin/types.ts`, "every type the bin serves", with the library's tests
  reading the folders through `test/every.ts`); it is now the library's, `effect-diagram/Types` (item 7 below).
- **Gates:** `packages()` lists both; the lines gate counts `packages/effect-diagram-cli/bin` and keeps the old bin
  folder in `SOURCE_DIRS`, so the commits before the move still count toward their steps and the move nets 0;
  check-packed packs every package first and installs the command with the library's tarball (`overrides`), so it
  runs the bin against the library as packed, not npm's; vitest has a `cli` project, run with the tests.
- **Release:** both are published at one version (`bun pm pack` pins the library at it), the library first.
  `effect-diagram-cli` is a new npm name, so its first version is published by hand and then trusted, as RELEASING.md
  says.

### Resolved once: the seven that followed (2026-12-06)

The style pass asked of the other APIs: what is worked out in more than one place? Seven answers, each now done once.

1. **Rule targets.** `Keys.named` and `Keys.targetsOf` turn a rule's `targets` (ids or a selector) into part keys;
   the chart kit, the order kit (`K.namer`), `kits/unhonored` and the graph kit's `expandRules` call them, not their
   own. An id names the first collection that has it, every part of that collection it names (a timeline or journey
   section id names each run of the section); an id no part has is kept as written, so a type's own line (xychart's
   `plot`) can be nudged by name; a selector picks gitgraph's implicit lanes too, and architecture's selector rules
   leave out only the services they pick. A rule not honoured or not met is said by `P.removable`, with the fix that
   removes it (`/layout/rules/<i>`): chart's now carry that fix as the other types' do.
2. **Series colours.** `Chart.colourOf(kind, style, own, fallback)` is the one precedence: a bar's fill, else its
   stroke; a line's stroke, else its fill; then the model's own CSS colour; then the palette's. Radar, pie, xychart,
   quadrant and sankey call it, so pie, sankey, quadrant and xychart's bars take a rule's stroke when it sets no fill.
3. **A type's own styles.** `Drawable.styles(model)` gives some parts a style of the type's own, by key: state's fork
   and join bars, a class lollipop, C4's tones, architecture's junctions, mindmap's root, an awesome use-case actor,
   treeview's directories and highlights, ishikawa's head and categories. `Style.make` merges it under the look's
   rules, `Context.style` returns the merge and the pass paints it as it paints rules; the graph kit's
   `NodeSpec.style` is gone. Kept: venn's `styles` are Mermaid's CSS (`fill-opacity`, a circle's 0.2 wash, a label's
   contrast check), which `Look.Style` cannot say; venn draws them and the pass paints rules over them, so they sit
   under the rules as the others do.
4. **Keying.** `Diagram.collections` (required) is how a diagram keys its parts, read from the catalog once; Agent,
   Cli, GraphView, Patch, Part, Mermaid, the board and testing read it instead of `Keys.collsOf(catalog)` each call.
   `Keys.list(key)` is the default keying (id, else `from->to`, else index) that the hand-written ones in flowchart,
   sequence, state, agentflow, requirement, class, er, usecase, wardley, architecture, c4 and block now are.
5. **Problems and fonts.** `internal/model/problem.ts` holds each code's severity (the 7 errors and 7 infos; every other
   code, a type's own too, is a warning; `Problem.ts` lists the 31 codes for the docs and the Schema) and one
   constructor, `problem(code, at, message, more)`, with `removable` for a fix that removes what it is at.
   `Problem.make`, the kits' `problem`, `look.ts`'s, `compose.ts`'s `warn`, gantt's and gitgraph's `drop`, the scene
   check's `report`, `check.ts`'s `error`, the board's `issue`, `graphCards.omit` and about forty literals in the types,
   Fit, Scale, the readers and the testing kit build with it; a severity is written only where it differs from the
   code's (xychart's `info` code, Mermaid's refusals as errors). `D.fontOf(metrics, step, { size, weight, font, italic })`
   replaced five copies.
6. **Options nothing applied.** `Look.sketch` and `Sketch` (print's `hachure` with them) are gone: nothing drew them.
   A rule's presenter state (`Part.Select.state`) is gone: the style filtered such rules out and nothing styled a
   state; the live board still writes `data-state` for a page's CSS. `Style.shape` is drawn by the graph types and
   `Style.icon` by architecture's services and groups, so neither is `unhonored` there.
7. **The registry.** `effect-diagram/Types` holds every built-in type by folder: `byFolder` (each type's Mermaid
   module, typed by its model), `folders`, `isFolder`, and `all` (the codecs, for `Diagram.types` and
   `Mermaid.read`). The bin serves `Types.all` (`bin/types.ts` is gone, and `test/Bin.test.ts` reads what
   `effect-diagram types` lists); the docs build `codecs` and `grammars` from it, while `keys.ts` stays a list that
   loads no type, typed as `Folder` and held to `Types.folders` by a test; the library's tests read it
   (`test/every.ts` is gone), and `test/Types.test.ts` holds it to the folders under `src/types`. It stays out of the
   root barrel, which would load every type with it.
