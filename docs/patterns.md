# Effect patterns (PAT-01 to PAT-09, PAT-14, PAT-18 to PAT-21)

How code inside a module is written. The companion, [layout.md](layout.md), says where a module goes and what it may
import. Both are adapted from the shopify-dvr standard (its `docs/patterns`), which the user pointed to as the
reference for good Effect code; the rule numbers PAT-01, PAT-02, PAT-03, PAT-14 and PAT-18 keep that standard's
meaning.

MUST, MUST NOT, SHOULD and MAY are used as in RFC 2119. Each rule names what holds it: a check that runs today, or the
phase of the 2026-12-08 plan that turns it on. Until its check is on, a rule still applies to new code. The repo's own
oxlint rules (`effect-diagram/*`, ported from that standard's `@dvr/lint` into `bench/lint`, which is not published)
are named under the rule each holds. They hold in every file, the docs app and the tests included.

| Rule   | In short                                                                      | Held by                                                                                                    |
| ------ | ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| PAT-01 | A service is a `Context.Service` class; its layers are module-level constants | effect-tsgo diagnostics, `layer-service-of`, `no-raw-context-provide`                                      |
| PAT-02 | The command's configuration is a file of layers, checked after it is built    | the config tests (`CliConfig.test.ts`)                                                                     |
| PAT-03 | An optional capability is found with `Effect.serviceOption`, and listed       | the agent's tests (`Agent.capabilities`); the command's (`Cli.capabilities`)                               |
| PAT-04 | Effect's data modules by default; plain loops only where a benchmark says so  | effect-tsgo's `effect-native` preset; oxlint `no-raw-tag-check`                                            |
| PAT-05 | An operation with work of its own runs in one span that names it              | effect-tsgo `effect-fn-opportunity` (today); review                                                        |
| PAT-06 | Errors are `Schema.TaggedError` classes; a diagram's mistakes are `Problem`s  | oxlint `no-throw-literal`, `no-throwing-url-globals`, `no-throw-in-effect`, `tagged-error-message`; review |
| PAT-07 | Import Effect by module path, as a namespace                                  | oxlint `no-restricted-imports` (today)                                                                     |
| PAT-08 | A public function whose first argument is its subject is `dual`               | `Dual.test.ts`; the API report; review                                                                     |
| PAT-09 | Tests run their Effects through `@effect/vitest`, never `Effect.run*`         | oxlint `no-restricted-properties` on the tests and the testing modules                                     |
| PAT-14 | A registry is a `Context.Reference`; its layers merge over the outer one      | tests of each registry; `no-module-let`, `no-unbounded-module-collection`                                  |
| PAT-18 | A batch of Effects names its bound, a number sized to the work                | `bounded-concurrency`; effect-tsgo `missing-concurrency-option`                                            |
| PAT-19 | A layer builds on the public API below it; no value is told by its identity   | `layers.test.ts`; the laws (`EffectLaws.typeIdGuardLaw`); review                                           |
| PAT-20 | A capability is declared once, apart from the layers that provide it          | the laws (`ContextLaws`); review                                                                           |
| PAT-21 | A comment stands on its own, and cites only what the repository has           | review                                                                                                     |

## PAT-01: Services

A service MUST be a `Context.Service` class whose shape is written out (inline or as a named interface), with an id of
the form `effect-diagram/<Module>/<Name>`. Its layers MUST be module-level constants named `layer` or `layer<Variant>`,
each marked `/*#__PURE__*/`, never static members of the class.

The second half is measured, not taste. Bun's bundler keeps every static member of a class that a page uses, so a
static `layerBuiltin` would ship the built-in font tables to every page that names `TextMetrics`. An unused
module-level layer is dropped. (Checked on Bun 1.4 with a class holding two static layers and a module holding two
layer constants: the unused static one stayed in the bundle, the unused constant did not.)

```ts
/** SVG text to PNG bytes, `scale` device pixels per CSS pixel. */
export class Rasterizer extends /*#__PURE__*/ Context.Service<Rasterizer, {
  readonly rasterize: (svg: string, options: { readonly scale: number }) => Effect.Effect<Uint8Array, PngError>
}>()("effect-diagram/Png/Rasterizer") {}

/** resvg in WASM: the module, its WASM and the default face are read on the first PNG. */
export const layerWasm: Layer.Layer<Rasterizer, PngError, FileSystem.FileSystem | Path.Path> = /*#__PURE__*/ Layer
  .effect(
    Rasterizer,
    /*#__PURE__*/ Effect.gen(function*() {
      // ...
      return Rasterizer.of({ rasterize })
    })
  )
```

Not this: a service as a plain object passed by argument through five functions, a `static readonly layer` on the
class, or a module-level `let` holding the instance.

A service's methods return Effects whose error channel names the service's own errors (PAT-06).

A layer builds its service with the tag's `of` (`Rasterizer.of({ rasterize })`, a registry's `Engines.of(…)`), so the
object is checked against the service's shape where it is written: `effect-diagram/layer-service-of` holds it. An
Effect that runs later is given the services it needs, never the whole context captured around it, whose Scope, span
and references would leak into whatever runs it: `no-raw-context-provide` refuses `Effect.provideContext` of a raw
`yield* Effect.context()` (pin with `Context.pick`, or fork where the services are, as the drag engine's renders do),
and `scoped-innermost` puts `Effect.scoped` inside such a provide, not after it.

## PAT-02: Configuration is a file of layers (the command only)

The command loads the file `--config` names, else `./effect-diagram.config.ts` when there is one. Its default export is
a record of slots, each one layer (`Cli.Config`): `fonts`, `assets`, `rasterizer`, `engines` and `types`, built in that
order, each with the host's services and the slots before it. The loader MUST check that what a slot built holds what
the slot promises, and fail with a typed `Cli.CliFailure` that names the file and the slot: it did not import
(`not-loaded`), is no record of slots (`not-a-config`), a slot failed to build (`build-failed`), holds nothing of what
it promised (`missing`), or takes a name the host serves (`clash`, PAT-14). `Layer.isLayer` alone proves nothing about what
a layer provides. A service slot is checked with `Context.getOption`; a registry slot with `Context.getOrUndefined`,
since a `Context.Reference` reads as its default when nothing stored it. There is no slot for looks yet, as there is no
Look registry: a look is a value a verb takes (`--look`). Only the command imports a file by a computed path, through
the host's `Cli.ConfigImport`; the library never does.

```ts
// effect-diagram.config.ts
import type * as Cli from "effect-diagram/Cli"
import * as Diagram from "effect-diagram/Diagram"
import { mermaid as orgChart } from "./orgChart.ts"

export default { types: Diagram.register([orgChart]) } satisfies Cli.Config
```

## PAT-03: Optional capabilities

Where a feature works without some service (PNG output without a rasterizer, images without an asset store), the code
MUST look the service up with `Effect.serviceOption` and fall back or report, not require it in its type and not catch
a missing-service defect. Because `serviceOption` hides the requirement from the type, each host that offers optional
services (the agent, the command) MUST list which ones it found, and a test MUST fail if a capability it promises is
missing.

The agent's list is `Agent.capabilities`, which its MCP instructions put in words. The command's is `Cli.capabilities`:
the agent's two, faces beyond the default face, and ffmpeg, a program looked for on PATH and never required.
`effect-diagram types` says it on stderr after its list, and `doctor` with the types served and the config read, after
trying a rasterizer on one pixel. Render needs a rasterizer for every frame: it looks one up the same way and fails
with `no-rasterizer` without one, so the command asks its host for none. The bin's host test holds it to its rasterizer.

```ts
const rasterizer = yield * Effect.serviceOption(Png.Rasterizer)
if (Option.isNone(rasterizer)) return { svg, png: undefined, note: "no rasterizer: provide Png.layerWasm for PNGs" }
```

## PAT-04: Effect's data modules by default

Code MUST use Effect's modules for data: `effect/Array`, `Option`, `Record`, `String`, `Number`, `Predicate`, `Order`,
`Struct`, `Match`. That means `Option` for a value that may be missing (not `undefined` threaded through ten
functions), `Array.groupBy` and `Array.sortWith` over hand-written loops, `Match` over a `switch` on `_tag`.

A tagged union is told apart through Effect, never by comparing its `_tag` by hand (oxlint `no-raw-tag-check`, on in
the library, the apps and the code the docs show):

- `Option`, `Result` and `Exit` through their own guards and matchers (`Option.isSome`, `Exit.match`, `Result.isFailure`).
- A closed union of the package's own through `Data.taggedEnum`: `$match` (exhaustive) and `$is` (a guard that narrows).
  Take both from the proxy once, at module scope, and hoist a guard used in a loop: a hoisted `$match` whose cases are
  module-level functions costs about 4 ns over a `switch` and allocates nothing. Destructure them
  (`const { $match: markMatch } = /*#__PURE__*/ Data.taggedEnum<Mark>()`; the pure gate fails a read off a binding),
  and export one as a typed const off that binding
  (`export const matchMark: Data.TaggedEnum.Constructor<Mark>["$match"] = markMatch`): API Extractor (`bun run api`)
  reads no export declared in a destructuring pattern, in a module a public one imports whole.
- A union a Schema or another package owns through a hoisted `Match.typeTags<T>()` or `Match.type<T>()` with
  `Match.tag` (several tags to one case) and `Match.exhaustive`, or the same `Data.taggedEnum` matchers. Never
  `Match.valueTags` or `Match.value` inside a function called per element: each call builds the matcher again (about
  85 ns and six allocations).
- An Effect's channels through `Effect.filterOrFail`, `Effect.filterOrElse`, `Effect.catchTag` and `Effect.catchTags`.

A file whose per-element inner loop measured slower through any of these sits on the rule's fence in `.oxlintrc.json`,
named with its bench. Measure it on the release probes and the micro benches, with the whole library loaded: every
`$is` in the program runs one `Predicate.isTagged` body, every `$match` one call through its cases, and a plain guard
shared by several unions one property read, so each sees every shape of value its callers pass. A line's drag step
read level in a focused A/B of the drag package and 1.12x on the release drag probe, and the draw bench's paint 1.1x,
until their per-node checks went on the fence (2026-12-19).

The exception is a measured hot loop. Alone, one of Effect's `Array` or `String` functions costs about what the native
method costs on Bun; but each is a single function that every caller in the program shares, so the callback or native
method it calls is no longer specialized to any one caller. In a per-element loop that cost the grammar's line reader
13%, label wrapping 31% and per-character text measuring 3.1 times (2026-12-08). An `Option` chain, `Number.clamp` or
a `Match` inside a per-element loop measured 9 to 50 times slower. Layout engines (layered, stress, detour), geometry,
the scene's hit grid, the grammar's reader, text measuring and wrapping are such loops. Plain code there MUST carry an
exception comment that names the measurement:

```ts
// pattern-exception: PAT-04 — per-node inner loop of crossing reduction (bench: budgets.json time, worst)
```

A native call that Effect has no form of carries one too, naming what is missing instead of a measurement. Effect's
`String.replace` takes only a string to put in, so a replacement made by a function stays native:

```ts
// pattern-exception: PAT-04 — each `var()` is read inside its `<style>` only (no Effect form: String.replace takes no replacer function)
```

Two traps when converting a loop, both measured (2026-12-08). In a helper called once per token or element, call the
function data-first (`String.replace(s, re, to)`): through `pipe`, the data-last form builds a closure on every call,
and JSON Pointer escaping ran twice as slow. And leave the skipped elements out with `Array.filter` before `Array.map`,
not with an `Array.flatMap` that returns `[]` for most of them: that, with an `Option.match` per element, cost
`inspect` 19%.

Three more from the scene group (2026-12-08). `Array.fromIterable` over a string or an array's `keys()` walks an
iterator: a colour's short hex digits doubled that way cost `legible` 15%, and a scene's mark indices taken from
`marks.keys()` cost `overlapsOf` a tenth (`Array.map(marks, (_, i) => i)` walks none). `Predicate.hasProperty`
walks the prototype too: a palette lookup took 14% longer than with an own-key test. And `Array.reduce` wraps its
callback: over a text mark's few line widths it ran at half the native method's speed.

One more from the layout group (2026-12-08). The layered engine copies its layer orders once a sweep;
`Array.map(layers, (l) => [...l])` made the whole engine a tenth slower than the native method (1.78 ms a run on a
200-node random graph, 1.93 ms through Effect): the copy itself is cheap, but the sweeps after it slowed (the sort's
self time went from 11 ms to 510 ms over the run). A helper that wraps the native method doesn't help, being one shared
call again (157 ms against 116 ms in place): the native call sits at the site, with its exception. Time an engine change
with a steady loop of the engine alone: the runner's `layout` row, a few draws of the whole diagram, didn't show this
one. What is left is about 2% at every size (8, 50 and 200 nodes, twelve pairs each), with no site behind it in a
profile: the time inside array calls, native or Effect's, went down. It stays, recorded.

One more from the render group (2026-12-08). `String.charCodeAt` returns an `Option`, so a loop over a string's UTF-16
units allocates one per character: escaping an SVG id that way took 211 ns an id against 38 ns with the native method
(2,000 ids). The id escaper stays native, with its exception.

Two from the motion group (2026-12-08), both on a morph's frames, where every line bends into curves: a static
drawing's `paint` row showed neither. SVG path data wrote each curve's six numbers through `Array.map` and
`Array.join`, and a morph's frames wrote a tenth slower; written out one by one, with no array at all, they write a
tenth faster than the native chain did. And a morph's per-point `lerp` through `Array.map` made each frame 14 to 22%
slower: the callback is a few operations, so the shared call is most of the work. `mixMarks`, which a frame calls
once per mark, measured level when a loop called it alone, yet its `Array.filter` and `Array.some` cost the
flowchart morph's frames 4%: time a function where it runs, not only alone. What is left, 2 to 3% on the flowchart
morphs' frames in a steady loop, doesn't show in a profile, where the frames made in a fixed time are level.

Two from the drag group (2026-12-09), on a press's start, which builds every choice the press offers. A function
called once per choice (a line's key after its end moves) went through `String.indexOf`, `String.slice` and
`Option.match`, and moving a line started 14% slower; native, level. And Effect's `Array.forEach` wraps its callback
in a closure that calls it, an extra call per element: two loops over a collection on every press, with `pipe`
and data-last `Option` functions for a few lookups, cost moving a node 4.4%, and 2.2% once the loops were native and
the lookups data-first. What is left, about 2%, is spread over the wrappers. Judge a press by many presses after
warm-up (`start-windows-ab.ts`): the runner's drag rows are the first 200, where the gap reads larger.

Two from the core group (2026-12-09). On reading: Mermaid's reader found a text's type by trying each codec in turn,
`Array.some` over its keywords with a closure made per codec. Through Effect's functions that made parse 0.9% slower
than native (a steady loop, 300 runs a process). The reader now builds a keyword index once per `read(codecs)` and
finds the codec in two lookups. What is left, about 1% on parse, is spread over the helpers a text's lines and labels
go through (`clean`, `styleOf`, `flushSpans`, the document's splits into lines). In a loop of its own each of those
calls costs what the native method costs (a 30-line split, 391 ns against 387), so the cost is the sharing, with no
one site behind it. It stays, recorded.

On drawing: the group made draw 1.9% slower than native (a steady loop, 60 runs a process). 0.8 points of that were
two regex replaces in `words`, which takes markdown emphasis out of every label a graph measures: written natively,
those two alone took that much off. Most labels have no emphasis, so `words` now tests for a marker before it
replaces, and draw is 1.2% slower. The rest is spread over the run and the graph kits, as parse's is over its helpers.
It stays, recorded.

Two from the first types (2026-12-09), on shapes met before, each timed on the types' own texts: over the whole
corpus, five small types' cost is lost in the noise. A regex call through effect/String on a path that runs per item:
wardley's `strip` takes the quotes off every name it reads, and its replace made wardley's parse 3.6% slower; with
that replace native, level (Effect's `trim` beside it costs nothing). The same held for railroad's drawn terminals
(draw 1.034 against 1.017) and, four together, for the regex calls on each line railroad and cynefin read (the five
types' parse 1.027 against 1.013). And an `Option.match` on `String.indexOf` for every text mark cost packet's
drawing 2.7 points, as drag's `partAfter` did. Look at these two shapes first when a type reads slower. What is left,
under 1.5% on the five types' parse and draw (1.008 and 1.012, their A/As 1.005 and 0.988), stays, recorded.

A third shape, from the grid types (phase 5e.4): an `Array.findLast` whose callback lifts each item into an Option,
on a path that runs per statement. block's `parentOf` finds the innermost open block's id for every block, space and
group read; block's parse read 1.023 with it (A/A 1.000) and 1.002 with it native. c4's same lookup is level, each c4
statement doing more regex work: what a shape costs depends on its share of a type's work, so time each type.

From the trees (phase 5e.5), the first shape again and a fourth. Regex calls through effect/String per line or per
name: treeview's tab and box-drawing replaces on each line read (parse 1.037, 0.998 native), mindmap's quote decode on
each node read and its line breaks on each node drawn (parse 1.016, 0.991; draw 1.014, 1.005), treemap's row value's
commas on each row read (parse 1.012, 1.006), and in treemap's drawing a leaf's spaces, taken out for each fit it
tries, and each value's thousands. The fourth: Effect's `Array.map`
and `Array.reduce` where a builder runs for every node, more than once a drawing, every caller's callback passing one
shared call site: treemap's `grow` (draw 1.018, 1.011 native) and ishikawa's `withCategory` (1.020, 0.991).

From the charts (phase 5e.6), the fourth shape where it runs most: sankey's label cost runs three `Array.filter`s for
every spot it tries, 24 or more a node, for every node (draw 1.053, 1.020 native), and its layout's `fits` an
`Array.every` and an `Array.reduce` a column for each of its bisection's 40 steps (1.016, 1.009 native, 41 pairs). And
one with an Effect form: quadrant sorted its naming choices (up to 81) with a comparator that summed both through
`Array.reduce` on every comparison, four-item arrays hundreds of times (draw 1.089). Each call pays `dual`'s dispatch
and a closure, which four items never earn back. `Array.sortWith` pairs each item with its key once, before it sorts
(0.992). A sort whose key costs anything takes `sortWith`, not a comparator that works the key out again.

From the order types (phase 5e.7), the first and third shapes again, and one from a complexity split. Regex calls
through effect/String on every line or label read: sequence's line splitter and label reader, kanban's quote stripper
(parse 1.032, 0.963 native), gitgraph's word reader. And lookups lifted into an Option for every step read: sequence's
innermost block, box and arrow (with its line splitter and label reader, parse 1.049; 1.006 all native). Effect has no
lookup that returns `undefined` instead of an Option, so a lookup on such a path stays native. The new one: a helper
split out to keep a function under the complexity cap, given its arguments as tuples, builds an array on every call.
gitgraph's `take` runs for every word read; with tuple arguments its parse read 1.018 with the word reader native,
1.003 with plain arguments. A helper that runs per item takes plain arguments.

From the graphs (phase 5e.8), a trap in the conversion itself. Effect's `Array.flatMap` concatenates the arrays its
callback returns and nothing else, where the native method takes a value that is not an array as itself. So a callback
that gives an item or `[]`, as `rules.flatMap((r) => r(keys) ?? [])` did, drops every item through Effect: flowchart
lost its look rules (each `classDef`, `style` and `class` line) and usecase its form order. The type check says so (the
callback must return an array): map, or lift the item with `Option.toArray`, and never cast the complaint away.

`effect/Number` (2026-12-09), which this rule always named and no file imported until then. It is imported as
`Number`, as `Array` and `String` are, so a file that imports it reaches the global as `globalThis.Number` (its
`isFinite`, `isNaN` and the constructor, which the module does not have). Four conversions keep the native answers:

- A spread `Math.max(...xs)` is `Number.ReducerMax.combineAll(xs)`, and `Math.min` likewise, not the
  `Array.max(xs, Number.Order)` the rule suggests. The reducer answers as the spread does (an empty list is
  `-Infinity`, a NaN propagates) without its argument limit; `Number.Order` counts NaN least.
- `Number.clamp(v, { minimum, maximum })` is `Math.min(maximum, Math.max(minimum, v))` but for a NaN `v`, which it
  clamps to the minimum. Written the other way round, `Math.max(lo, Math.min(v, hi))` lets the lower bound win on an
  empty range, where `Number.clamp` lets the upper one win: those read `{ minimum: lo, maximum: Math.max(lo, hi) }`.
- A sum of mapped values is `Number.sumAll(Array.map(xs, f))` only where the reduce adds one operand a step
  (`s + f(x)`). `s + a + b` adds `a` and `b` to the total in turn, and the sum of `a + b` can differ in its last bit.
- A comparison passed as a callback is `Number.isGreaterThan(k)`, `isLessThanOrEqualTo(k)` and the rest.

`Number.clamp` and `Number.between` build the comparisons they run on every call (`Order.clamp` makes `Order.min` and
`Order.max` afresh, each a `dual`; `Order.isBetween` its two tests), about 165 and 74 ns a call against 10 and 8 native
(on a loaded machine). Once per drawing that is nothing. Per number or per element it cost corpus draw 1.110 (13 pairs,
the A/A 1.009), 811 of its 1,269 ms in SVG's range check alone (`holds` in `internal/run/range.ts`, every number of
every mark). On those paths they stay native, each with an exception: that range check, sankey's band middles, the
line ends clipped to shapes, flattened curves, node sizes, crossing segments, colours laid over colours, the chroma
search, narrow labels, quadrant's label spots, the kits' `clamp`, each slice's budget, line ends' sizes and points
along an outline. With those native, draw is 0.977 (15 pairs, the A/A 1.004): the reducers are quicker than the
spread they replace (about 10 ns a call to 39 on lists of 2 to 18).

Not adopted: `Number.remainder`, which computes through BigInt to be exact in decimal; `Number.parse` for
`parseFloat`, since it refuses `12px` and `1.2.3`, which CSS lengths and the Mermaid readers take as their leading
number; and the two-argument `Number.min` and `Number.max` for `Math.min` and `Math.max`, the same operation behind a
`dual`, with other answers for NaN, in the engines' inner loops (809 calls).

**Held by:** effect-tsgo's `effect-native` rules (`prefer-effect-array`, `prefer-effect-number`,
`prefer-effect-record`, `prefer-effect-string` and the platform globals) and Effect's `strict` preset, in the root
rules of `.oxlintrc.json` for every file of the repo (phase 5g.2c, 2026-12-09). The root turns a rule off only by a
ruling: `effecttsgo/unstable-api-usage` (the user's), and `import/namespace` and `import/default`, which the type check
holds against the source while lint reads the package's own modules through dist. The layers test fails on any other.
Until then a ratchet kept the rules with findings off at the root, and each area joined a list in the last override
once it was clean: the library's groups in phases 3 and 5 (the types a type at a time), then the bench, the docs app
and the tests in 5g.2.

Two of the repo's rules hold this one in every file. `effect-diagram/no-option-ternary`: a ternary on `Option.isSome`
or `Option.isNone` that reads `.value` by hand is an `Option.match` (or `Option.map` and `Option.getOrElse`, or
`Effect.transposeOption` for an optional Effect). `hoist-schema-codecs`: a decoder, encoder or guard built inside a
function from module-level schemas is built again on every call, so it is built once, as a module-level constant
marked `/*#__PURE__*/` (`const decodeConfig = /*#__PURE__*/ Schema.decodeEffect(ConfigSchema)`).

## PAT-05: One span names an operation

An operation with work of its own MUST run in a span named `effect-diagram/<Module>/<function>`, so traces and errors
name it: a solve, a picture or a film written, a script or a view planned, an agent's verb, a command. The span is made
where the work is: with `Effect.fn("effect-diagram/<Module>/<function>")` for a generator, with `Effect.withSpan` around
a call that is none (a draw and its stages, a solver's `solve`, a video's encoder).

An exported function that only hands on or runs others' Effects (a getter over a service, an alias, `Story.drawAll` over
its draws) makes no span: what it runs has its own. A small internal helper MAY use `Effect.fnUntraced`. Don't wrap a
plain function in `Effect.sync` to make it look effectful: if it can't fail and needs no service, it stays plain.

A dual that returns an Effect (`Diagram.draw`, `Diagram.drawTotal`, `Look.withOverride`) is built by `dual` over a
plain function, so its span is inside that function rather than an `Effect.fn` around it: `Diagram.draw` keeps the
span name traces have always had (`effect-diagram/draw`, with its stages `measure`, `layout`, `engine` and `paint`
under it), which the docs' tests read.

```ts
export const write = /*#__PURE__*/ Effect.fn("effect-diagram/Png/write")(function*(scene, options) {
  const rasterizer = yield* Effect.serviceOption(Rasterizer).pipe(
    Effect.flatMap(Effect.fromOption),
    Effect.mapError(() => new PngError({ reason: "no rasterizer: provide Png.layerWasm or Png.layerNative for PNGs" }))
  )
  // ...
})
```

## PAT-06: Errors

- A failure a caller can act on MUST be a `Schema.TaggedError` class, one family per group (`FontError`, `PngError`,
  `DiagramError`), named for what went wrong, with the fields a caller needs to react. Its `message` says the same in
  words, as a getter over those fields or a field of its own: a log, a test and an uncaught failure print that and
  nothing else (`effect-diagram/tagged-error-message`).
- A mistake in a diagram is not a failure: drawing is total. Check, draw and read return `Problem` values (codes from
  `Problem`, with a fix where one exists) and draw what they can. A type MUST NOT fail or throw on a bad model.
- `throw` is for defects only (a broken invariant, a bug), never for input. A thrown error carries a message that
  names the invariant.
- A defect is not caught in a blanket `Effect.catchDefect` to look total. `Diagram.draw` lets a drawing that throws
  die, so the bug is seen; `Diagram.drawTotal` is the one door that turns it into a scene that says `omitted`, for a
  host that must always show something (a board, the agent, the laws, the docs' islands) and draws input it does not
  trust. A new host picks one of the two by name.
- A time is parsed once where it comes in (`Units.millis`, which gives `InvalidDuration` as a value), and carried as
  a number of milliseconds inside. A plain function that used to take only a number takes a `Duration.Input` too and
  parses it with `Units.millisUnsafe`, which throws `InvalidDuration` as `Duration.fromInputUnsafe` throws on what
  does not parse, and checks a number for its kind as it checks a string (a clip is finite and at least 0, an offset
  finite, only a loop lasts `Infinity`).
- Errors cross a group boundary as that group's own error type, mapped at the boundary (`Effect.mapError`), not as
  `unknown` or a string.
- Text that may not parse is read through Effect's forms, which return the failure as a value, never through
  `decodeURIComponent`, `decodeURI`, `new URL` or `new URLSearchParams`, which throw on it: `%` escapes through
  `Schema.StringFromUriComponent`, a URL through `Url.fromString` (a `Result`), a query through `UrlParams` (both from
  `effect/http`). A file beside a module is joined to `import.meta.dirname` through `Path`, with no URL to parse.
  `effect-diagram/no-throwing-url-globals` holds it; the docs' scripts that run before Effect loads keep the
  browser's own, each with an exception.

## PAT-07: Imports

Effect MUST be imported by module path, as a namespace: `import * as Effect from "effect/Effect"`, never from the
`effect` barrel (which costs most of the root import time and hides unstable modules). Within the package, relative
imports carry the `.ts` extension.

**Held by:** oxlint `no-restricted-imports` (today).

## PAT-08: Dual where the first argument is the subject

A public function whose first parameter is the value it works on, with more parameters after it, MUST be `dual`: the
same call data-first, `Scene.translate(scene, by)`, or data-last in a pipe, `pipe(scene, Scene.translate(by))`. The
subject is a value of a type the library defines: a scene, mark, outline or placement; a look, palette or metrics; a
run; a timeline, transition or spring; a scale; a diagram. Where the parameters after it are optional,
`dual` takes a predicate, since the count cannot tell the forms apart, and the predicate MUST call the subject's
named, total guard, `is<Name>(args[0])`, exported beside it. A value the library makes and hands back carries a brand,
an own string key a spread keeps (`"~effect-diagram/scene/Scene"`), and its guard checks it: `Scene.isScene`,
`Look.isLook`, `Film.isFilm`, `Drag.isSpec`, `Curve.isCurve`, `Transition.isTransition`. A value an author writes by hand has no brand, and
its guard checks every field it must have: `Motion.isTimeline`, `Scene.isMark`, `Diagram.isDrawable`. A guard MUST NOT be `instanceof` (a copy or a second copy of the package fails
it), one stray key (`hasProperty(u, "at")`, which an options object can have) or `isObject` (which every options object
passes). The Schema of a branded value fills the brand in when it decodes and leaves it out when it encodes
(`Schema.tagDefaultOmit`), so JSON never carries it, and a value read back from JSON is branded again by its decoder.

```ts
export const hit: {
  (at: Point, slop?: number): (scene: Scene) => Option.Option<Mark>
  (scene: Scene, at: Point, slop?: number): Option.Option<Mark>
} = /*#__PURE__*/ dual(
  (args) => isScene(args[0]),
  (scene: Scene, at: Point, slop?: number): Option.Option<Mark> => Option.fromUndefinedOr(Hits.hit(scene, at, slop))
)
```

A lookup that may find nothing returns an `Option` (`Scene.hit`, `Scene.find`, `Scene.safeImageHref`,
`Look.colorOf`, `Look.widthOf`), never `undefined`.

These stay data-first only:

- constructors, and functions of several inputs none of which is the subject (`Scene.empty`, `Morph.between`,
  `Drag.closest`, `Data.codec`);
- comparisons of two values of one type (`Look.affects`, `Patch.same`);
- maths on numbers, matrices and colours (`Morph.blendTransforms`, `Scene.mixMatrix`, `Color.over`, `Time.floor`);
- the hooks a drawing calls with several of its own values (`Look.paint`, `Look.stylesOf`, `Layout.quality`,
  `Track.solve`).

A function of one parameter needs nothing: `pipe(scene, Scene.parts)` already reads. Inside the library, a helper
called once per element calls the data-first form (PAT-04's first trap).

**Held by:** `Dual.test.ts` (each dual's two forms agree, with and without its optional arguments), the laws
`EffectLaws.pipeableAndDualParityLaw` (subject first, piped and `pipe` agree) and `EffectLaws.typeIdGuardLaw` (brands
survive a spread, `Scene.modify`, a repaint and the Schema's round trip; no guard takes `{ marks: [] }`, `{ at }` or
`{ _tag: "Fixed" }`), and review (`bun run api` writes the API report).

## PAT-09: Tests run their Effects through `@effect/vitest`

A test MUST run its Effects with `it.effect` (`it.live` where it needs the real clock) and take its services from
`layer(…)`, which report a failure with its cause and give each test its own test services; it never calls
`Effect.runPromise`, `runPromiseExit`, `runSync`, `runSyncExit`, `runFork` or `runCallback`, and never builds a
`ManagedRuntime`. The testing modules (`src/testing`, `DragTesting`, `ui/testing`) and the kits beside the tests
hand back Effects and layers for the tests to run, and run none. One kit runs an Effect, with an exception: the docs'
`test/load.ts` reads what a file makes its tests of (its examples, pages and tours) as the file loads, before vitest
collects them.

**Held by:** oxlint `no-restricted-properties` on every test file, the kits beside them and the testing modules, as
in shopify-dvr.

## PAT-14: Registries

Where a host offers a set of named things (layout engines, the types it serves, motion presets), the set MUST be a
`Context.Reference` with an empty default, and the layer that offers more MUST merge over the outer value, inner names
winning. Nothing registers on import, and no module keeps a mutable map. A pure memo keyed by an object, such as a
`WeakMap` from a scene to the boxes read off it, is not such a map: what it holds follows from its key alone, and
forgetting it costs only the time to work it out again. `Layout.register` is the model (`Layout.provide` is its first
name, kept as an alias):

```ts
export class Engines extends /*#__PURE__*/ Context.Reference<Registry>("effect-diagram/Layout/Engines", {
  defaultValue: () => ({ engines: {} })
}) {}

export const register = (engines: ReadonlyArray<Engine>): Layer.Layer<never> =>
  Layer.effect(
    Engines,
    Effect.map(Engines, (outer) =>
      Engines.of({
        engines: { ...outer.engines, ...Record.fromIterableBy(engines, (e) => e.name) }
      }))
  )
```

`Diagram.register` follows it (`Diagram.types` is its first name, kept as an alias): an outer type of the same name
gives way to the inner one. A config file (PAT-02) asks first: its `types` or `engines` slot fails (`clash`) where it
would replace a type or an engine the host serves, unless the config's `override` names it, as in
`override: { types: ["flowchart"] }`, or `true` for every name. A name served as the very same thing is no clash.

Layout's composer keeps no registry of its own. The built-in engines are a fixed list (`Layout.builtins`), so importing
layout registers nothing; what the composer knows of an engine is on the engine (`Layout.EngineMeta`), where a copy keeps
it; and the engines a draw offers reach it as an argument: a drawing hands `Diagram.DrawAttempt.engines` to the engine it
runs (`Layout.RunOptions`), and every engine that runs another hands them on.

`effect-diagram/no-module-let` holds the rest: a module-level `let` is state that every diagram, board and session
loading the module shares. A table built on first use is a constant built lazily, `Function.memoize` over what it is
built from (architecture's icon shapes, from its glyphs; the timing example's Measure, from its font). A count the
whole process keeps by design (the agent's stores, the views' object numbers, resvg's one WASM start) carries an
exception, and so does a table read on a hot path (CSS colour names, flowchart's shape aliases, flowchart's last spec,
the playground's last outcome), until a measurement clears its memo. So does what one island keeps for its page (the
playground's loaders, its reading and the outcome it shows while they load), and what a test's stubs share when they
patch the window for the whole file (the docs' frames test).

## PAT-18: Bounded concurrency

A batch of Effects run at once (`Effect.forEach`, `Effect.all`, a stream's `mapEffect`) MUST name how many run at a
time, as a number sized to the work: files read (`FontFiles.layer`'s faces, `Assets`' pictures: 8), what a session
draws at once (`Frames`' sprites, `session.concurrency`), builds on the machine's cores (the bench's bytes). Never
`"unbounded"` or `"inherit"`, which leave the bound to the input's size or to the caller.

**Held by:** `effect-diagram/bounded-concurrency`, and effect-tsgo's `missing-concurrency-option`, which asks every
batch to say its concurrency (`1` where it runs one at a time).

## PAT-19: A layer builds on the public API below it

Each package MUST build on the public API of the packages below it, as anyone outside could: no import of another
package's `internal/`, no cycle between packages, and no second, hidden way in. What a value is and does MUST be on the
value, where a copy or a wrapper keeps it, never in a table kept beside it by the value's identity.

- Allowed: a cache that only saves work, where a hit and a miss give the same answer (the CSS colour names in `Color`,
  flowchart's shape aliases, a shape's flattened outline). Remove it and nothing changes but the time.
- Not allowed: a module-level `WeakMap`, `WeakSet`, array or private symbol that changes what a function does by which
  object it was handed. A codec's internals, an engine's traits, a board's view and a store's counter belong on the
  value (a branded field, `engine.meta`) or in the state of the service that owns them. The ones that
  [spec 01](../specs/01-effect-conventions.md) lists are gone.

The test is a wrapper: for a public value and a copy or forwarding proxy of it, every public function gives the same
answer for both. A brand passes it, being an own field; `instanceof` and a `WeakMap` fail it.

**Held by:** `layers.test.ts` (no `internal/` import across packages, no cycle); `EffectLaws.typeIdGuardLaw`; review.

## PAT-20: Declare a capability once, apart from what provides it

A capability that can be swapped (text metrics, fonts, a rasterizer, a layout engine, an encoder) MUST be declared
once, as a small contract in the package that uses it, apart from the layers that provide it, so a new provider is a
layer of a few lines and the code that uses the capability does not change.

- `Context.Service` where a silent default would be wrong (`Text.TextMetrics`: a wrong font draws text that does not
  fit), or where the provider does IO, needs a heavy optional package or keeps state.
- `Context.Reference` only for a pure, light default that is safe to share across the process, and for the
  registries of PAT-14: `Look.Current` (the look a draw takes when given none, `Look.standard` unless
  `Look.layer` provides another or `Look.withOverride` merges an override over it), `Kernel.Budget`,
  `Layout.Engines`. A Reference keeps its default on the Reference object itself, once per process.
- A value that changes while a long-lived board or player runs (a reader's reduced-motion setting, a theme switched
  live) is state, a `SubscriptionRef` inside a service, not a Reference pinned when the board starts. A board takes
  its first look from `Look.Current` and keeps it as state.
- An explicit argument wins over what is around it: a draw given `options.look` draws in it, whatever `Look.Current`
  holds.

Choosing between providers uses the primitive made for the case: by the input (a graph's size picks a solver), a
router service of its own; when a layer builds (native, else WASM), `Layer.catchCause`, chosen once; from
configuration, `Layer.unwrap`; and only for retrying a call that failed for a passing reason, `ExecutionPlan`
(`Effect.withExecutionPlan`, `Stream.withExecutionPlan`). `ExecutionPlan` is never a router.

**Held by:** `ContextLaws.lookOverrideCompositionLaw` (nested overrides are the two combined; `options.look` wins);
review.

## PAT-21: A comment stands on its own

A comment MUST say the rule or the reason in words. It MAY name where more is said, if a reader of the repository can
open it: a file of `docs/` or `specs/` with its section (`spec 04 §3.2`), a rule of this page (`PAT-19`), a test, a
public page or paper. It MUST NOT cite a note, a branch, a phase of a plan or a label that the repository does not have.
Where an earlier design is the reason for this one, the comment says what goes wrong with the earlier one.

**Held by:** review.

## Exceptions

A deviation needs a comment on the line, in this form, and a sentence in the commit message:

```ts
// pattern-exception: PAT-04 — <why the rule can't hold here> (bench: <the row or measurement>)
```

A PAT-04 comment names its measurement (`bench:`) or, for an operation Effect has no form of, what is missing
(`no Effect form:`); elsewhere the part is optional. The layers test
(`packages/effect-diagram/test/architecture/layers.test.ts`) checks that every such comment names a rule and gives a
reason, and that a PAT-04 one names its measurement or the missing form.
