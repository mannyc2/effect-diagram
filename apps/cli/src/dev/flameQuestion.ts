/**
 * The `flamegraph` question (`./questions.ts`): where a run's time went span by span, as a tree, folded stacks, an SVG
 * or a speedscope file; and a CPU or heap profile, V8's or JavaScriptCore's, as tables or laid over the run's spans
 * as a flamegraph of its own.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Array from "effect/Array"
import * as ByteSize from "effect/ByteSize"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Order from "effect/Order"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { from, out, showWritten, Source, unreadable, Written, written } from "./asking.ts"
import * as Flame from "./flamegraph.ts"
import * as Profiles from "./profiles.ts"
import { question } from "./question.ts"
import * as Answers from "./workbench/schemas.ts"
import { load, type Services, Unanswered } from "./workbench/source.ts"
import * as Text from "./workbench/text.ts"

const speedscopeJson = Schema.encodeEffect(Schema.fromJsonString(Observe.SpeedscopeFile))

/** The most children of one node a flamegraph's tree answers with. */
const FLAME_WIDE = 12

/** A flamegraph `depth` levels deep, each node's widest `FLAME_WIDE` children. */
const pruned = (node: Flame.FlameNode, depth: number): Flame.FlameNode => ({
  ...node,
  children: depth <= 0 ? [] : Array.map(
    Array.take(
      Array.sort(node.children, Order.flip(Order.mapInput(Order.Number, (n: Flame.FlameNode) => n.total))),
      FLAME_WIDE
    ),
    (child) => pruned(child, depth - 1)
  )
})

/** A span's CPU samples, as a CPU profile laid over the run's spans gives them (`Flame.stitchCpu`). */
const SpanSamples = Schema.Struct({
  span: Schema.String,
  name: Schema.String,
  samples: Schema.Int,
  ms: Schema.Finite,
  top: Schema.Array(Schema.Struct({ fn: Schema.String, samples: Schema.Int }))
})

/** A function of a heap profile: the bytes allocated in it, and in it or under it (`Flame.heapTop`). */
const HeapRow = Schema.Struct({
  fn: Schema.String,
  url: Schema.String,
  selfBytes: Schema.Finite,
  totalBytes: Schema.Finite
})

const FlameAnswer = Schema.Struct({
  format: Schema.Literals(["tree", "folded", "svg", "speedscope", "cpu", "heap"]),
  root: Schema.optionalKey(Answers.FlameNode),
  samples: Schema.optionalKey(Schema.Array(SpanSamples)),
  heap: Schema.optionalKey(Schema.Array(HeapRow)),
  more: Schema.optionalKey(Schema.Int),
  /** What a profile's flamegraph counts; a run's own counts milliseconds. */
  unit: Schema.optionalKey(Schema.Literals(["ms", "bytes"])),
  attribution: Schema.optionalKey(
    Schema.Struct({ by: Schema.Literals(["time", "name"]), attributed: Schema.Finite, bytes: Schema.Finite })
  ),
  ...Written.fields
})
type FlameAnswer = typeof FlameAnswer.Type

const FlameInput = Schema.Struct({
  from,
  diff: Schema.optionalKey(Source.annotate({
    description: "A second run: the tree or SVG is then differential, from `from` to it (red slower, blue faster)."
  })),
  folded: Schema.optionalKey(Schema.Boolean.annotate({
    description: "Folded stacks (`a;b;c <µs>`, one a line), for flamegraph.pl, inferno or speedscope."
  })),
  mode: Schema.optionalKey(
    Schema.Literals(["inclusive", "exclusive"]).annotate({
      description: "Folded stacks' time: each frame's own (exclusive) or with its children's (inclusive)."
    })
  ),
  svg: Schema.optionalKey(
    Schema.Boolean.annotate({ description: "A self-contained SVG icicle, tooltips on each frame." })
  ),
  speedscope: Schema.optionalKey(Schema.Boolean.annotate({ description: "speedscope's JSON, one profile a lane." })),
  cpuProfile: Schema.optionalKey(Schema.String.annotate({
    description: "A CPU profile (.cpuprofile, `dev profile run`; or JavaScriptCore's, from bun:jsc or Safari) laid " +
      "over the run's spans: each span's samples and the functions they were taken in, the most time first. With " +
      "`stitch`, `svg` or `folded`, as a flamegraph of the spans and the functions under them."
  })),
  heapProfile: Schema.optionalKey(Schema.String.annotate({
    description: "A sampling heap profile (.heapprofile from `node --heap-prof`, `dev profile vitest --heap`): the " +
      "functions that allocated the most bytes, which needs no run. With `stitch`, `svg` or `folded`, the bytes as a " +
      "flamegraph of the run's spans, each function under the spans it allocated in."
  })),
  stitch: Schema.optionalKey(Schema.Boolean.annotate({
    description: "The profile named as a flamegraph of the run's spans, in place of its table."
  })),
  depth: Schema.optionalKey(Schema.Natural.annotate({ description: "How deep the tree goes (6)." })),
  width: Schema.optionalKey(Schema.Natural.annotate({ description: "The SVG's width in pixels." })),
  limit: Schema.optionalKey(
    Schema.Natural.annotate({ description: "The most spans or functions a profile's answer holds (40)." })
  ),
  out
})
type FlameInput = typeof FlameInput.Type

/** The most rows a profile's answer holds unless `limit` says. */
const PROFILE_ROWS = 40

/** The profile in `file` (`Profiles.decode`): one that is not there, or is no profile, an answer that says so. */
const profileAt = Effect.fn("effect-diagram/dev/profileAt")(function*(file: string) {
  const fs = yield* FileSystem.FileSystem
  const text = yield* Effect.mapError(fs.readFileString(file), unreadable(`no profile to read at ${file}`))
  return yield* Effect.mapError(Profiles.decode(text), unreadable(`${file} is no profile`))
})

/** A profile that is not of the kind a field takes, as the answer that says so. */
const wrongKind = (field: string, file: string, wanted: string) =>
  new Unanswered({ message: `flamegraph: ${field} takes ${wanted}, and ${file} is not one`, reason: "input" })

/** Whether a profile is asked for as a flamegraph, and not as its table. */
const isStitched = (input: FlameInput): boolean => input.stitch === true || input.svg === true || input.folded === true

/** A flamegraph of a profile's as a person reads it: each frame's share of the whole and its amount. */
const showProfile = (node: Flame.FlameNode, unit: Flame.Unit, whole: number, depth = 0): ReadonlyArray<string> => [
  `${String.padStart(6)((whole > 0 ? (100 * node.total) / whole : 0).toFixed(1))}%  ${
    String.repeat(depth)("  ")
  }${node.name}  ${Flame.amountText(node.total, unit)}`,
  ...Array.flatMap(node.children, (child) => showProfile(child, unit, whole, depth + 1))
]

/** A profile's flamegraph in the form asked: folded stacks, an SVG, or its tree. */
const flameAs = Effect.fnUntraced(
  function*(input: FlameInput, root: Flame.FlameNode, unit: Flame.Unit, title: string) {
    if (input.folded === true) {
      const text = Flame.foldedFlame(root, { mode: input.mode, unit })
      const lines = Array.filter(String.split(text, "\n"), String.isNonEmpty).length
      return { format: "folded" as const, unit, ...yield* written(input.out, text, lines) }
    }
    if (input.svg === true) {
      const text = Flame.flameSvg(root, {
        title,
        unit,
        counts: "sample",
        ...(input.width === undefined ? {} : { width: input.width })
      })
      return { format: "svg" as const, unit, ...yield* written(input.out, text, root.count) }
    }
    const tree = pruned(root, input.depth ?? 6)
    const text = Array.join(showProfile(tree, unit, tree.total), "\n")
    return { format: "tree" as const, unit, root: tree, ...yield* written(input.out, text, root.count) }
  }
)

/** A CPU profile laid over the run's spans: each span's samples, the most time first (`Flame.stitchCpu`). */
const cpuOf = Effect.fn("effect-diagram/dev/cpuOf")(function*(input: FlameInput, file: string) {
  const profile = yield* profileAt(file)
  if ("head" in profile || "snapshot" in profile) {
    return yield* wrongKind("cpuProfile", file, "a CPU profile (.cpuprofile)")
  }
  const run = yield* load(input.from)
  if (isStitched(input)) {
    return yield* flameAs(input, Flame.cpuFlame(run.spans, profile, { meta: run.meta }), "ms", `CPU time, ${run.run}`)
  }
  // The run's clock anchor (`Flame.CLOCK_WALL_MS`, `Flame.CLOCK_MONOTONIC_US` in its meta) lines the profile up with
  // its spans; a run without one is lined up by its earliest span.
  const rows = Flame.stitchCpu(run.spans, profile, { meta: run.meta })
  const shown = Array.take(rows, input.limit ?? PROFILE_ROWS)
  const text = Text.table(
    ["span", "name", "samples", "ms", "functions"],
    Array.map(shown, (r) => [
      r.span,
      r.name,
      `${r.samples}`,
      Text.ms(r.ms),
      Array.join(Array.map(Array.take(r.top, 3), (f) => `${f.fn} (${f.samples})`), ", ")
    ]),
    ["l", "l", "r", "r", "l"]
  )
  return {
    format: "cpu" as const,
    samples: shown,
    more: rows.length - shown.length,
    ...yield* written(input.out, text, rows.length)
  }
})

/** A sampling heap profile's functions by the bytes allocated in them (`Flame.heapTop`); a heap snapshot has none. */
const heapOf = Effect.fn("effect-diagram/dev/heapOf")(function*(input: FlameInput, file: string) {
  const profile = yield* profileAt(file)
  if (!("head" in profile)) {
    return yield* wrongKind("heapProfile", file, "a sampling heap profile (node --heap-prof; Bun's is a snapshot)")
  }
  if (isStitched(input)) {
    const run = yield* load(input.from)
    const { root, ...attribution } = Flame.stitchAlloc(run.spans, profile, { meta: run.meta })
    const drawn = yield* flameAs(input, root, "bytes", `Bytes allocated, ${run.run}`)
    return { ...drawn, attribution }
  }
  const all = Flame.heapTop(profile, globalThis.Number.MAX_SAFE_INTEGER)
  const shown = Array.take(all, input.limit ?? PROFILE_ROWS)
  const bytes = (n: number) => ByteSize.format(ByteSize.bytes(n))
  const text = Text.table(
    ["function", "file", "self", "total"],
    Array.map(shown, (r) => [r.fn, r.url, bytes(r.selfBytes), bytes(r.totalBytes)]),
    ["l", "l"]
  )
  return {
    format: "heap" as const,
    heap: shown,
    more: all.length - shown.length,
    ...yield* written(input.out, text, all.length)
  }
})

/** The flamegraph a question asks for: its tree, folded stacks, an SVG or a speedscope file. */
const spanFlame = Effect.fn("effect-diagram/dev/spanFlame")(function*(input: FlameInput) {
  const bundle = yield* load(input.from)
  if (input.folded === true) {
    const text = Flame.folded(bundle.spans, input.mode)
    const lines = Array.filter(String.split(text, "\n"), String.isNonEmpty).length
    return { format: "folded" as const, ...yield* written(input.out, text, lines) }
  }
  if (input.speedscope === true) {
    const file = Observe.toSpeedscope(bundle)
    const text = yield* Effect.orDie(speedscopeJson(file))
    return { format: "speedscope" as const, ...yield* written(input.out, text, file.profiles.length) }
  }
  const mine = Flame.flamegraph(bundle.spans)
  const root = input.diff === undefined
    ? mine
    : Flame.differential(mine, Flame.flamegraph((yield* load(input.diff)).spans))
  if (input.svg === true) {
    const text = Flame.flameSvg(root, {
      title: input.diff === undefined ? `${bundle.service} ${bundle.run}` : `${bundle.run} to ${input.diff}`,
      differential: input.diff !== undefined,
      ...(input.width === undefined ? {} : { width: input.width })
    })
    return { format: "svg" as const, ...yield* written(input.out, text, root.count) }
  }
  const tree = pruned(root, input.depth ?? 6)
  const text = Array.join(Text.showFlame(tree, input.depth ?? 6), "\n")
  return { format: "tree" as const, root: tree, ...yield* written(input.out, text, root.count) }
})

/** The flamegraph a question asks for, or the CPU or heap profile it names: one of them. */
const flameOf = (input: FlameInput): Effect.Effect<FlameAnswer, Unanswered, Services> => {
  if (input.cpuProfile !== undefined && input.heapProfile !== undefined) {
    return Effect.fail(
      new Unanswered({ message: "flamegraph: name a cpuProfile or a heapProfile, not both", reason: "input" })
    )
  }
  if (input.cpuProfile !== undefined) return cpuOf(input, input.cpuProfile)
  if (input.heapProfile !== undefined) return heapOf(input, input.heapProfile)
  return spanFlame(input)
}

/** Where a run's time went, as a flamegraph; or a profile's samples. */
export const flamegraph = question({
  name: "flamegraph",
  writes: "out",
  description: "Where the run's time went, span by span: a flamegraph whose frames are span names, same-name " +
    "siblings merged along each stack. A tree by default; folded stacks, an SVG or a speedscope file when asked. " +
    "`diff` makes it differential, from this run to another. `cpuProfile` lays a CPU profile, V8's or " +
    "JavaScriptCore's, over the spans (each span's samples and the functions they were taken in); `heapProfile` says " +
    "which functions allocated the most of a sampling heap profile's bytes; `stitch` makes either a flamegraph of " +
    "the spans.",
  input: FlameInput,
  output: FlameAnswer,
  run: flameOf,
  show: showWritten
})
