import type * as Observe from "@effect-diagram/doc/Observe"
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import * as BunServices from "@effect/platform-bun/BunServices"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Command from "effect/cli/Command"
import * as ConfigProvider from "effect/ConfigProvider"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as FileSystem from "effect/FileSystem"
import * as HttpClient from "effect/http/HttpClient"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Path from "effect/Path"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as TestConsole from "effect/testing/TestConsole"
import * as Bundle from "../../src/dev/bundle.ts"
import * as Dev from "../../src/dev/command.ts"
import * as Flame from "../../src/dev/flamegraph.ts"
import * as Questions from "../../src/dev/questions.ts"

/** Files and paths, and a client that refuses: no question here may reach the network. */
const Services = Layer.mergeAll(
  BunFileSystem.layer,
  Path.layer,
  Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request) => Effect.die(new Error(`no network in a test: ${request.url}`)))
  )
)

const T0 = 1_700_000_000_000
const LAW = { law: "fitSound", type: "packet" }

const span = (
  id: string,
  name: string,
  start: number,
  ms: number,
  more: Partial<Observe.SpanData> = {}
): Observe.SpanData => ({ name, trace: "t1", id, start: T0 + start, ms, ok: true, attrs: LAW, ...more })

/**
 * A law checking one model: six draws (one slow), each with a layout under it, and a paint that failed; `scale` makes
 * every draw slower, for a second run to compare with.
 */
const spansOf = (scale: number): ReadonlyArray<Observe.SpanData> => [
  span("law", "effect-diagram/law", 0, 200),
  span("model", "effect-diagram/law/model", 1, 190, { parent: "law" }),
  ...Array.flatMap([5, 5.5, 6, 5.2, 5.8, 30], (ms, i) => [
    span(`d${i}`, "effect-diagram/draw", 2 + i * 32, ms * scale, {
      parent: "model",
      attrs: { ...LAW, marks: 12 }
    }),
    span(`l${i}`, "effect-diagram/layout", 2.5 + i * 32, ms * scale * 0.4, { parent: `d${i}` })
  ]),
  span("paint", "effect-diagram/paint", 195, 1, { parent: "model", ok: false })
]

const event = (seq: number, e: Observe.Event, at: string | undefined = "d0"): Observe.Entry => ({
  seq,
  at: T0 + 3 + seq * 0.1,
  ...(at === undefined ? {} : { trace: "t1", span: at }),
  event: e
})

/** Two layout passes (box `a` moved by (5, 3)), a detour's rays, a look rule's work, a cache's answers, fibers. */
const ENTRIES: ReadonlyArray<Observe.Entry> = [
  event(0, {
    _tag: "PassSnapshot",
    stage: "layered",
    pass: 1,
    boxes: [{ id: "a", x: 0, y: 0, w: 10, h: 10 }, { id: "b", x: 20, y: 0, w: 10, h: 10 }],
    routes: [{ id: "e1", points: [10, 5, 20, 5] }]
  }),
  event(1, {
    _tag: "PassSnapshot",
    stage: "layered",
    pass: 2,
    boxes: [{ id: "a", x: 5, y: 3, w: 10, h: 10 }, { id: "b", x: 20, y: 0, w: 10, h: 10 }]
  }),
  event(2, { _tag: "DetourStep", edge: "e1", tries: 3, exhausted: false, obstacles: 1, rays: [0, 0, 10, 10] }),
  event(3, { _tag: "MatchStat", subsystem: "look", rule: "fill-node", matched: 2, missed: 1, overridden: 0, ns: 1200 }),
  event(4, { _tag: "RuleEval", rule: "fill-node", target: "a", property: "fill", outcome: "applied" }),
  event(5, { _tag: "CacheOp", cache: "visual", op: "hit", key: "k" }),
  event(6, { _tag: "CacheOp", cache: "visual", op: "miss", key: "j" }),
  event(7, { _tag: "CacheOp", cache: "visual", op: "hit", key: "k" }),
  event(8, { _tag: "FiberEvent", fiber: "#1", op: "start" }, undefined),
  event(9, { _tag: "FiberEvent", fiber: "#2", op: "start", parent: "#1" }, undefined),
  event(10, { _tag: "FiberEvent", fiber: "#1", op: "block", on: "fiber:#2" }, undefined),
  event(11, { _tag: "FiberEvent", fiber: "#2", op: "end", exit: "Success" }, undefined),
  event(12, { _tag: "FiberEvent", fiber: "#1", op: "unblock" }, undefined),
  event(13, { _tag: "FiberEvent", fiber: "#1", op: "end", exit: "Success" }, undefined),
  event(14, { _tag: "WideEvent", unit: "draw", ms: 5, ok: true, fields: { type: "packet", width: 390 } }),
  event(15, { _tag: "WideEvent", unit: "draw", ms: 9, ok: false, fields: { type: "flow" } }),
  event(16, { _tag: "WideEvent", unit: "commit", ok: true, fields: {} })
]

const runOf = (run: string, scale: number): Observe.TraceBundle => ({
  version: 1,
  service: "effect-diagram-test",
  run,
  started: T0,
  spans: spansOf(scale),
  entries: ENTRIES,
  dropped: 0
})

/** JSON text read, any shape; and any value written as JSON. */
const parsed = Schema.decodeEffect(Schema.fromJsonString(Schema.Any))
const encoded = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))

const BEFORE = runOf("before", 1)
const AFTER = runOf("after", 2)

/** The first run with each span's name not ASCII: `effect-diagram/draw → µ`. */
const UNICODE: Observe.TraceBundle = {
  ...BEFORE,
  spans: Array.map(BEFORE.spans, (s) => ({ ...s, name: `${s.name} → µ` }))
}

/**
 * The first run with its clock anchor: its spans' clock read 150 ms after its start at the moment the CPU profiler's
 * clock read 5 s.
 */
const ANCHORED: Observe.TraceBundle = {
  ...BEFORE,
  meta: { [Flame.CLOCK_WALL_MS]: T0 + 150, [Flame.CLOCK_MONOTONIC_US]: 5_000_000 }
}

/** The first run as a soak drew it, under the seed its meta names. */
const SEEDED: Observe.TraceBundle = { ...BEFORE, meta: { seed: 42 } }

/** The first run after a change: box `a` ends 10 further right and wider, `b` is gone and `c` is new. */
const MOVED: Observe.TraceBundle = {
  ...BEFORE,
  run: "moved",
  entries: [event(0, {
    _tag: "PassSnapshot",
    stage: "layered",
    pass: 1,
    boxes: [{ id: "a", part: "/nodes/a", x: 15, y: 3, w: 12, h: 10 }, { id: "c", x: 40, y: 0, w: 10, h: 10 }]
  })]
}

/** A reader of the runs by name, and of nothing else: a question's source without a file. */
const RUNS: Questions.Read = (source) =>
  source === "before"
    ? Effect.succeed(BEFORE)
    : source === "anchored"
    ? Effect.succeed(ANCHORED)
    : source === "after"
    ? Effect.succeed(AFTER)
    : source === "unicode"
    ? Effect.succeed(UNICODE)
    : source === "seeded"
    ? Effect.succeed(SEEDED)
    : source === "moved"
    ? Effect.succeed(MOVED)
    : Effect.fail(new Questions.Unanswered({ message: `no run ${source}`, reason: "source" }))

/** A question's answer, asked as the command, MCP and the workbench ask it: input none has checked. */
const ask = (name: string, input: Readonly<Record<string, unknown>>) =>
  Effect.gen(function*() {
    const q = Questions.questionNamed(name)
    if (q === undefined) return yield* Effect.die(new Error(`no question ${name}`))
    const answer = yield* q.answer(input)
    expect(String.isNonEmpty(answer.shown)).toBe(true)
    // What an answer holds is plain JSON: it goes to MCP and over HTTP as is.
    expect(yield* parsed(yield* encoded(answer.json))).toEqual(answer.json)
    return answer.json as any
  }).pipe(Effect.provideService(Questions.Reader, RUNS))

const temp = FileSystem.FileSystem.use((fs) => fs.makeTempDirectoryScoped())

describe("the questions (src/dev/questions.ts)", () => {
  it("are nineteen, each named once, with its fields' JSON Schema and its MCP tools", () => {
    const names = Array.map(Questions.QUESTIONS, (q) => q.name)
    expect(names).toEqual([
      "logs",
      "laws",
      "count",
      "list",
      "get",
      "diff",
      "slice",
      "match-stats",
      "critical-path",
      "fibers",
      "wide",
      "anomalies",
      "passes",
      "geometry-diff",
      "store",
      "perfetto",
      "flamegraph",
      "repro",
      "repro-run"
    ])
    for (const q of Questions.QUESTIONS) {
      expect(q.parameters).toMatchObject({ type: "object" })
      expect(Questions.toolNames(q)[0]).toBe(`ed_obs_${String.replaceAll(q.name, "-", "_")}`)
      expect(Questions.toolNames(q).length).toBe(q.legacy ? 2 : 1)
    }
    expect(Questions.toolNames(Questions.questionNamed("count")!)).toEqual(["ed_obs_count", "ed_spans_count"])
    expect(Questions.fieldsOf(Questions.questionNamed("wide")!)).toEqual([
      expect.objectContaining({ key: "from", kind: "text", optional: true }),
      expect.objectContaining({ key: "unit", kind: "text" }),
      expect.objectContaining({ key: "failed", kind: "boolean" }),
      expect.objectContaining({ key: "where", kind: "record" }),
      expect.objectContaining({ key: "limit", kind: "number" })
    ])
    expect(Questions.fieldsOf(Questions.questionNamed("anomalies")!)[1]).toMatchObject({
      key: "severity",
      choices: ["info", "warning", "error"]
    })
  })

  it.effect("logs: the runs under a folder, the bundles each a source", () =>
    Effect.gen(function*() {
      const folder = yield* temp
      yield* Bundle.writeBundle(`${folder}/one.ndjson`, BEFORE)
      yield* Bundle.writeBundle(`${folder}/deep/two.bin`, AFTER)
      const { runs } = yield* ask("logs", { folder })
      expect(runs.map((r: { folder: string }) => r.folder).sort()).toEqual([
        `${folder}/deep/two.bin`,
        `${folder}/one.ndjson`
      ])
      expect(runs[0]).toMatchObject({ kind: "bundle", files: 1 })
      expect(yield* ask("logs", { folder: `${folder}/none` })).toEqual({ runs: [] })
    }).pipe(Effect.scoped, Effect.provide(Services)))

  it.effect("laws, count, list and get: the span log's questions, of a bundle's spans", () =>
    Effect.gen(function*() {
      const { laws } = yield* ask("laws", { from: "before" })
      expect(laws).toHaveLength(1)
      expect(laws[0]).toMatchObject({ law: "fitSound", type: "packet", models: 1, draws: 6, max: 30 })

      const count = yield* ask("count", { from: "before", name: "draw" })
      expect(count.groups).toEqual([expect.objectContaining({ key: { name: "effect-diagram/draw" }, count: 6 })])

      // `log` is `from` by the name the ed_spans_* tools gave it.
      const slowest = yield* ask("list", { log: "before", name: "draw", sort: "slowest", limit: 1 })
      expect(slowest.spans).toEqual([expect.objectContaining({ name: "effect-diagram/draw", ms: 30 })])
      expect(slowest).toMatchObject({ matched: 6, total: BEFORE.spans.length })

      const tree = yield* ask("get", { from: "before", index: slowest.spans[0].index, depth: 1 })
      expect(tree).toMatchObject({ name: "effect-diagram/draw", ms: 30 })
      expect(tree.children).toEqual([expect.objectContaining({ name: "effect-diagram/layout" })])
    }).pipe(Effect.provide(Services)))

  it.effect("diff: two runs' totals, and each group's distributions compared", () =>
    Effect.gen(function*() {
      const { changes, comparisons } = yield* ask("diff", { before: "before", after: "after", seed: 7 })
      const draws = changes.find((c: { key: { name: string } }) => c.key.name === "effect-diagram/draw")
      expect(draws).toMatchObject({ before: { count: 6 }, after: { count: 6 }, ratio: 2 })
      const compared = comparisons.find((c: { name: string }) => c.name === "effect-diagram/draw")
      expect(compared).toMatchObject({ verdict: "slower", a: { n: 6 }, b: { n: 6 } })
      expect(compared.deltaPct).toBeCloseTo(100)
      // A group of one span in each run is too few to compare.
      expect(comparisons.some((c: { name: string }) => c.name === "effect-diagram/law")).toBe(false)
    }).pipe(Effect.provide(Services)))
})

describe("the questions of a run's events, and its exports (src/dev/questions.ts)", () => {
  it.effect("slice: a mark's causes, back to the passes and rules", () =>
    Effect.gen(function*() {
      const slice = yield* ask("slice", { from: "before", target: "a" })
      expect(slice.found).toBe(true)
      expect(slice.steps.length).toBeGreaterThan(1)
      expect(slice.steps.map((s: { kind: string }) => s.kind)).toContain("pass")
      expect(String.startsWith("flowchart")(slice.mermaid)).toBe(true)
      expect(yield* ask("slice", { from: "before", target: "nothing" })).toMatchObject({ found: false, steps: [] })
    }).pipe(Effect.provide(Services)))

  it.effect("slice: back to the seed the run was drawn under, which its meta alone says", () =>
    Effect.gen(function*() {
      const kinds = (slice: { steps: ReadonlyArray<{ kind: string }> }) => Array.map(slice.steps, (s) => s.kind)
      expect(kinds(yield* ask("slice", { from: "seeded", target: "a" }))).toContain("seed")
      expect(kinds(yield* ask("slice", { from: "before", target: "a" }))).not.toContain("seed")
    }).pipe(Effect.provide(Services)))

  it.effect("geometry-diff: what moved between two runs, the last pass both recorded unless one is named", () =>
    Effect.gen(function*() {
      const diff = yield* ask("geometry-diff", { before: "before", after: "moved" })
      expect(diff).toMatchObject({
        moved: [{ id: "a", part: "/nodes/a", dx: 10, dy: 0, dw: 2, dh: 0, distance: 10 }],
        added: ["c"],
        removed: ["b"],
        unchangedCount: 0,
        maxDeltaPx: 10,
        before: { stage: "layered", pass: 2 },
        after: { stage: "layered", pass: 1 },
        more: 0
      })
      expect(diff.patch).toBeUndefined()
      const first = yield* ask("geometry-diff", { before: "before", after: "before", nth: 0, limit: 0, patch: true })
      expect(first).toMatchObject({ moved: [], more: 0, unchangedCount: 2, patch: [] })
      const bounded = yield* ask("geometry-diff", { before: "before", after: "moved", limit: 0, patch: true })
      expect(bounded).toMatchObject({ moved: [], more: 1 })
      expect(bounded.patch.length).toBeGreaterThan(0)
      const none = yield* unanswered("geometry-diff", { before: "before", after: "moved", stage: "fit" })
      expect(none).toMatchObject({ reason: "input" })
      expect(none.message).toContain("no such pass of fit in before")
    }).pipe(Effect.provide(Services)))

  it.effect("match-stats: the rules' and caches' leaderboards", () =>
    Effect.gen(function*() {
      const stats = yield* ask("match-stats", { from: "before" })
      expect(stats.rules).toEqual([
        expect.objectContaining({ subsystem: "look", rule: "fill-node", matched: 2, missed: 1, applied: 1 })
      ])
      expect(stats.caches).toEqual([expect.objectContaining({ cache: "visual", hit: 2, miss: 1 })])
      expect(stats.caches[0].hitRate).toBeCloseTo(2 / 3)
      expect(yield* ask("match-stats", { from: "before", subsystem: "route", cache: "x" })).toMatchObject({
        rules: [],
        caches: [],
        moreRules: 0,
        moreCaches: 0
      })
    }).pipe(Effect.provide(Services)))

  it.effect("critical-path: the chain that ends last", () =>
    Effect.gen(function*() {
      const path = yield* ask("critical-path", { from: "before" })
      expect(path.ms).toBeGreaterThan(0)
      expect(path.steps[0]).toMatchObject({ id: "law" })
      expect(path.steps.map((s: { id: string }) => s.id)).toContain("model")
      expect(yield* ask("critical-path", { from: "before", trace: "none" })).toEqual({ ms: 0, steps: [] })
    }).pipe(Effect.provide(Services)))

  it.effect("fibers: their lives and waits", () =>
    Effect.gen(function*() {
      const report = yield* ask("fibers", { from: "before" })
      expect(report.fibers.map((f: { fiber: string }) => f.fiber).sort()).toEqual(["#1", "#2"])
      expect(report.fibers[0]).toMatchObject({ fiber: "#1", blocks: 1 })
      expect(report.waits).toEqual([expect.objectContaining({ kind: "fiber", waits: 1 })])
      expect(report).toMatchObject({ deadlocks: [], leaked: [], more: 0 })
    }).pipe(Effect.provide(Services)))

  it.effect("wide: the wide events, by unit, failure and fields", () =>
    Effect.gen(function*() {
      expect(yield* ask("wide", { from: "before" })).toMatchObject({ matched: 3, total: 3 })
      const draws = yield* ask("wide", { from: "before", unit: "draw", where: { type: "packet" } })
      expect(draws).toMatchObject({ matched: 1, events: [{ seq: 14, unit: "draw", fields: { width: 390 } }] })
      const failed = yield* ask("wide", { from: "before", failed: true })
      expect(failed.events.map((e: { seq: number }) => e.seq)).toEqual([15])
    }).pipe(Effect.provide(Services)))

  it.effect("anomalies: the failed paint and the slow draw, the worst first", () =>
    Effect.gen(function*() {
      const { anomalies } = yield* ask("anomalies", { from: "before" })
      const kinds = anomalies.map((a: { kind: string }) => a.kind)
      expect(kinds).toContain("failed-span")
      const scores = anomalies.map((a: { score: number }) => a.score)
      expect(scores).toEqual(Array.sort(scores, Order.flip(Order.Number)))
      const failed = yield* ask("anomalies", { from: "before", kind: "failed-span" })
      expect(failed.anomalies).toEqual([expect.objectContaining({ kind: "failed-span", span: "paint" })])
      const errors = yield* ask("anomalies", { from: "before", severity: "error" })
      expect(errors.anomalies.every((a: { severity: string }) => a.severity === "error")).toBe(true)
    }).pipe(Effect.provide(Services)))

  it.effect("passes: each pass, and how far it moved its boxes", () =>
    Effect.gen(function*() {
      const { passes } = yield* ask("passes", { from: "before" })
      expect(passes).toEqual([
        { seq: 0, stage: "layered", pass: 1, span: "d0", boxes: 2, routes: 1, moved: 0, maxMove: 0 },
        expect.objectContaining({ seq: 1, pass: 2, boxes: 2, routes: 0, moved: 1 })
      ])
      expect(passes[1].maxMove).toBeCloseTo(Math.hypot(5, 3))
      const boxes = yield* ask("passes", { from: "before", stage: "layered", boxes: true, limit: 1 })
      expect(boxes).toMatchObject({ more: 1, frames: [{ seq: 0, boxes: [{ id: "a" }, { id: "b" }] }] })
      expect(yield* ask("passes", { from: "before", stage: "fit" })).toEqual({ passes: [], more: 0 })
    }).pipe(Effect.provide(Services)))

  it.effect("perfetto: the run as a Chrome trace, answered or written", () =>
    Effect.gen(function*() {
      const answered = yield* ask("perfetto", { from: "before" })
      const trace = yield* parsed(answered.text)
      expect(trace.traceEvents.length).toBe(answered.count)
      expect(trace.traceEvents.some((e: { name: string }) => e.name === "effect-diagram/draw")).toBe(true)

      const folder = yield* temp
      const written = yield* ask("perfetto", { from: "before", skip: ["CacheOp"], out: `${folder}/run.json` })
      expect(written).toMatchObject({ file: `${folder}/run.json` })
      expect(written.text).toBeUndefined()
      expect(written.count).toBeLessThan(answered.count)
      // What it says it wrote is the file's size in bytes: UTF-8's, more than the text's length where a span's name
      // is not ASCII.
      const wide = yield* ask("perfetto", { from: "unicode", out: `${folder}/wide.json` })
      const bytes = yield* FileSystem.FileSystem.use((fs) => fs.readFile(`${folder}/wide.json`))
      const text = yield* FileSystem.FileSystem.use((fs) => fs.readFileString(`${folder}/wide.json`))
      expect(wide.bytes).toBe(bytes.length)
      expect(wide.bytes).toBeGreaterThan(text.length)
    }).pipe(Effect.scoped, Effect.provide(Services)))

  it.effect("flamegraph: a tree, folded stacks, a speedscope file, and a differential SVG", () =>
    Effect.gen(function*() {
      const tree = yield* ask("flamegraph", { from: "before" })
      expect(tree.format).toBe("tree")
      expect(tree.root.children[0]).toMatchObject({ name: "effect-diagram/law", count: 1 })
      expect(tree.text).toContain("effect-diagram/draw")

      const folded = yield* ask("flamegraph", { from: "before", folded: true, mode: "inclusive" })
      expect(folded.format).toBe("folded")
      expect(folded.text).toContain("effect-diagram/law;effect-diagram/law/model;effect-diagram/draw ")

      const speedscope = yield* ask("flamegraph", { from: "before", speedscope: true })
      expect((yield* parsed(speedscope.text)).$schema).toContain("speedscope")

      const folder = yield* temp
      const svg = yield* ask("flamegraph", { from: "before", diff: "after", svg: true, out: `${folder}/flame.svg` })
      expect(svg).toMatchObject({ format: "svg", file: `${folder}/flame.svg` })
      const text = yield* FileSystem.FileSystem.use((fs) => fs.readFileString(`${folder}/flame.svg`))
      expect(String.startsWith("<svg")(String.trim(text))).toBe(true)
      expect(text).not.toContain("<script")
    }).pipe(Effect.scoped, Effect.provide(Services)))

  it.effect("repro: one zip of the run's forms, its report and its anomalies", () =>
    Effect.gen(function*() {
      const folder = yield* temp
      const repro = yield* ask("repro", { from: "before", out: `${folder}/repro.zip` })
      expect(repro.file).toBe(`${folder}/repro.zip`)
      expect(repro.files).toEqual(expect.arrayContaining([
        "bundle.ndjson",
        "perfetto.json",
        "speedscope.json",
        "jaeger.json",
        "match-stats.csv",
        "caches.csv",
        "README.md",
        "report.html",
        "anomalies.md"
      ]))
      const zip = yield* FileSystem.FileSystem.use((fs) => fs.readFile(`${folder}/repro.zip`))
      expect(zip.length).toBe(repro.bytes)
      const unzipped = yield* Bundle.unzip(zip)
      // The files it says the zip holds are the zip's, in its order.
      expect(repro.files).toEqual(Array.map(unzipped, (u) => u.path))
      const report = Option.getOrUndefined(Array.findFirst(unzipped, (u) => u.path === "report.html"))
      expect(new TextDecoder().decode(report?.content)).toContain(`<script type="application/json" id="ed-data">`)
    }).pipe(Effect.scoped, Effect.provide(Services)))

  it.effect("a source is a bundle's file, read through the bundle reader", () =>
    Effect.gen(function*() {
      const folder = yield* temp
      yield* Bundle.writeBundle(`${folder}/run.ndjson`, BEFORE)
      const q = Questions.questionNamed("count")!
      const answer = yield* q.answer({ from: `${folder}/run.ndjson`, name: "draw" })
      expect(answer.json).toMatchObject({ groups: [{ count: 6 }], total: BEFORE.spans.length })
      expect(answer.shown).toContain("effect-diagram/draw")
    }).pipe(Effect.scoped, Effect.provide(Services)))

  it.effect("an input that does not read, or a source there is none of, is unanswered, and says why", () =>
    Effect.gen(function*() {
      const count = Questions.questionNamed("count")!
      const wrong = yield* Effect.flip(count.answer({ from: "before", limit: "many" }))
      expect(wrong).toMatchObject({ _tag: "Unanswered", reason: "input" })
      expect(wrong.message).toContain("count")

      const folder = yield* temp
      const none = yield* Effect.flip(count.answer({ from: `${folder}/none.ndjson` }))
      expect(none).toMatchObject({ _tag: "Unanswered", reason: "source" })
      expect(none.message).toContain(`${folder}/none.ndjson`)

      const get = Questions.questionNamed("get")!
      const far = yield* Effect.flip(
        get.answer({ from: "before", index: 999 }).pipe(
          Effect.provideService(Questions.Reader, RUNS)
        )
      )
      expect(far).toMatchObject({ reason: "input", message: `no span 999: the run has ${BEFORE.spans.length}` })
    }).pipe(Effect.scoped, Effect.provide(Services)))
})

/** A file of `value` as JSON in `folder`. */
const jsonFile = (folder: string, name: string, value: unknown) =>
  Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    yield* fs.writeFileString(`${folder}/${name}`, yield* encoded(value))
    return `${folder}/${name}`
  })

/** Why a question was not answered: an input that does not read, a source there is none of. */
const unanswered = (name: string, input: Readonly<Record<string, unknown>>) =>
  Effect.flip(Questions.questionNamed(name)!.answer(input)).pipe(Effect.provideService(Questions.Reader, RUNS))

describe("what the questions take and what they write (src/dev/questions.ts)", () => {
  it("say which write a file: perfetto and flamegraph to their `out`, repro and repro-run always", () => {
    const writes = Record.fromEntries(Array.map(Questions.QUESTIONS, (q) => [q.name, q.writes] as const))
    expect(Record.filter(writes, (w) => w !== "never")).toEqual({
      perfetto: "out",
      flamegraph: "out",
      repro: "always",
      "repro-run": "always"
    })
  })

  it("say which of their numbers are whole, as the command's flags read them", () => {
    const kinds = Array.map(Questions.fieldsOf(Questions.questionNamed("list")!), (f) => [f.key, f.kind, f.integer])
    expect(kinds).toContainEqual(["limit", "number", true])
    expect(kinds).toContainEqual(["minMs", "number", false])
  })

  it.effect("a limit below 0 does not read; a limit of 0 answers with none and counts them all as more", () =>
    Effect.gen(function*() {
      for (const name of ["laws", "count", "list", "match-stats", "fibers", "anomalies", "passes", "wide"]) {
        expect(yield* unanswered(name, { from: "before", limit: -1 })).toMatchObject({ reason: "input" })
      }
      expect(yield* unanswered("get", { from: "before", index: 0, depth: -1 })).toMatchObject({ reason: "input" })
      expect(yield* unanswered("flamegraph", { from: "before", width: -5 })).toMatchObject({ reason: "input" })
      expect(yield* ask("anomalies", { from: "before", limit: 0 })).toMatchObject({ anomalies: [] })
      const all = (yield* ask("anomalies", { from: "before" })).anomalies.length
      expect((yield* ask("anomalies", { from: "before", limit: 0 })).more).toBe(all)
    }).pipe(Effect.provide(Services)))

  it.effect("a `by` that names no field is `name`, a field named empty does not read, nor a `where` that is empty", () =>
    Effect.gen(function*() {
      expect(yield* ask("count", { from: "before", by: [] })).toEqual(yield* ask("count", { from: "before" }))
      expect(yield* unanswered("count", { from: "before", by: [""] })).toMatchObject({ reason: "input" })
      expect(yield* unanswered("list", { from: "before", where: { type: "" } })).toMatchObject({ reason: "input" })
      expect(yield* unanswered("wide", { from: "before", where: { "": "packet" } })).toMatchObject({ reason: "input" })
    }).pipe(Effect.provide(Services)))

  it.effect("logs: a folder that does not list is a source that is wrong, not a defect", () =>
    Effect.gen(function*() {
      const folder = yield* temp
      const file = yield* jsonFile(folder, "not-a-folder", {})
      const error = yield* unanswered("logs", { folder: file })
      expect(error).toMatchObject({ _tag: "Unanswered", reason: "source" })
      expect(error.message).toContain(file)
    }).pipe(Effect.scoped, Effect.provide(Services)))

  it.effect("flamegraph: a CPU profile laid over the run's spans, each sample to the innermost span open", () =>
    Effect.gen(function*() {
      const folder = yield* temp
      // Three samples a millisecond apart, all in `work`: the profile's start lines up with the run's first span, so
      // they fall in the law alone, then the model, then the first draw.
      const file = yield* jsonFile(folder, "run.cpuprofile", {
        nodes: [
          { id: 1, callFrame: { functionName: "(root)", url: "", lineNumber: -1 }, children: [2] },
          { id: 2, callFrame: { functionName: "work", url: "file:///x/a.ts", lineNumber: 9 } }
        ],
        startTime: 0,
        endTime: 3000,
        samples: [2, 2, 2],
        timeDeltas: [0, 1000, 1000]
      })
      const cpu = yield* ask("flamegraph", { from: "before", cpuProfile: file })
      expect(cpu).toMatchObject({ format: "cpu", count: 3, more: 0 })
      const sample = (span: string) => ({ span, samples: 1, ms: 1, top: [{ fn: "work a.ts:10", samples: 1 }] })
      expect(Array.sort(cpu.samples, Order.mapInput(Order.String, (r: { span: string }) => r.span))).toEqual([
        expect.objectContaining(sample("d0")),
        expect.objectContaining(sample("law")),
        expect.objectContaining(sample("model"))
      ])
      expect(cpu.text).toContain("work a.ts:10")
    }).pipe(Effect.scoped, Effect.provide(Services)))

  it.effect("flamegraph: a run's clock anchor lines the CPU profile up with its spans", () =>
    Effect.gen(function*() {
      const folder = yield* temp
      // The profile starts at 5 s on the profiler's clock, which the anchor puts at 150 ms into the run: its three
      // samples fall at 150, 151 and 152 ms, where only the model is open (d4 ends at 135.8, d5 starts at 162). Lined
      // up by the earliest span instead, they would fall in the law, the model and d0.
      const file = yield* jsonFile(folder, "late.cpuprofile", {
        nodes: [
          { id: 1, callFrame: { functionName: "(root)", url: "", lineNumber: -1 }, children: [2] },
          { id: 2, callFrame: { functionName: "work", url: "file:///x/a.ts", lineNumber: 9 } }
        ],
        startTime: 5_000_000,
        endTime: 5_003_000,
        samples: [2, 2, 2],
        timeDeltas: [0, 1000, 1000]
      })
      const cpu = yield* ask("flamegraph", { from: "anchored", cpuProfile: file })
      expect(cpu).toMatchObject({ format: "cpu", count: 1, more: 0 })
      expect(cpu.samples).toEqual([expect.objectContaining({ span: "model", samples: 3, ms: 3 })])
    }).pipe(Effect.scoped, Effect.provide(Services)))

  it.effect("flamegraph: a sampling heap profile's functions by the bytes allocated in them", () =>
    Effect.gen(function*() {
      const folder = yield* temp
      const frame = (functionName: string, lineNumber: number) => ({ functionName, url: "file:///a.js", lineNumber })
      const file = yield* jsonFile(folder, "run.heapprofile", {
        head: {
          callFrame: { functionName: "(root)", url: "", lineNumber: -1 },
          selfSize: 0,
          children: [{
            callFrame: frame("make", 3),
            selfSize: 100,
            children: [{ callFrame: frame("fill", 9), selfSize: 50, children: [] }]
          }]
        }
      })
      expect(yield* ask("flamegraph", { heapProfile: file, limit: 1 })).toMatchObject({
        format: "heap",
        heap: [{ fn: "make", url: "file:///a.js", selfBytes: 100, totalBytes: 150 }],
        more: 1,
        count: 2
      })
      // A heap snapshot (Bun's `.heapprofile`) has no call tree; a CPU profile is not a heap profile; one at a time.
      const snapshot = yield* jsonFile(folder, "bun.heapprofile", {
        snapshot: { meta: { node_fields: ["type", "name"], node_types: [["hidden", "object"]] } },
        nodes: [],
        strings: []
      })
      expect(yield* unanswered("flamegraph", { heapProfile: snapshot })).toMatchObject({ reason: "input" })
      expect(yield* unanswered("flamegraph", { from: "before", cpuProfile: file })).toMatchObject({ reason: "input" })
      expect(yield* unanswered("flamegraph", { cpuProfile: file, heapProfile: file })).toMatchObject({
        reason: "input"
      })
      const none = yield* unanswered("flamegraph", { heapProfile: `${folder}/none.heapprofile` })
      expect(none).toMatchObject({ reason: "source" })
      expect(none.message).toContain(`${folder}/none.heapprofile`)
    }).pipe(Effect.scoped, Effect.provide(Services)))

  it.effect("flamegraph: a CPU or heap profile as a flamegraph of the run's spans, as a tree, stacks or an SVG", () =>
    Effect.gen(function*() {
      const folder = yield* temp
      // JavaScriptCore's samples, as `bun:jsc` gives them: lined up by the run's first span, in the law then the model.
      const frames = [{ name: "work", sourceURL: "/x/a.ts", line: 10, location: "#abc:DFG:bc#1" }]
      const cpuProfile = yield* jsonFile(folder, "jsc.json", {
        interval: 0.001,
        traces: [{ timestamp: 9, frames }, { timestamp: 9.001, frames }]
      })
      const cpu = yield* ask("flamegraph", { from: "before", cpuProfile, folded: true })
      expect(cpu).toMatchObject({ format: "folded", unit: "ms", count: 2 })
      expect(cpu.text).toBe(
        "effect-diagram/law;effect-diagram/law/model;work a.ts:10 1000\neffect-diagram/law;work a.ts:10 1000"
      )

      const heapProfile = yield* jsonFile(folder, "run.heapprofile", {
        head: {
          callFrame: { functionName: "(root)", url: "", lineNumber: -1 },
          selfSize: 500,
          children: [{
            callFrame: { functionName: "layout", url: "file:///x/b.ts", lineNumber: 3 },
            selfSize: 1500,
            children: []
          }]
        }
      })
      const heap = yield* ask("flamegraph", { from: "before", heapProfile, stitch: true })
      expect(heap).toMatchObject({
        format: "tree",
        unit: "bytes",
        root: { name: "all", total: 2000 },
        attribution: { by: "name", attributed: 1500, bytes: 2000 }
      })
      expect(heap.text).toContain("75.0%")
      expect(heap.text).toContain("layout b.ts:4  1.5 kB")
      const out = `${folder}/heap.svg`
      expect(yield* ask("flamegraph", { from: "before", heapProfile, svg: true, out })).toMatchObject({
        format: "svg",
        unit: "bytes",
        file: out
      })
      const svg = yield* FileSystem.FileSystem.use((fs) => fs.readFileString(out))
      expect(svg).toContain("Bytes allocated, before")
      expect(svg).toContain("1.5 kB (75%), self 0 B, 1 sample(s)")
    }).pipe(Effect.scoped, Effect.provide(Services)))
})

/** The `effect-diagram dev` command run in this process: what it printed, and how it exited. */
const dev = (args: ReadonlyArray<string>, env: Readonly<Record<string, string>> = {}) =>
  Effect.gen(function*() {
    const exit = yield* Effect.exit(Command.runWith(Dev.command, { version: "0" })(args))
    const said = (lines: ReadonlyArray<unknown>) => Array.join(Array.map(lines, (l) => globalThis.String(l)), "\n")
    return { exit, out: said(yield* TestConsole.logLines), err: said(yield* TestConsole.errorLines) }
  }).pipe(
    Effect.provideServiceEffect(Console.Console, TestConsole.make),
    Effect.provide(Layer.merge(ConfigProvider.layer(ConfigProvider.fromEnv({ env })), BunServices.layer))
  )

/** The JSON the command printed under `--json`. */
const answered = (args: ReadonlyArray<string>) =>
  Effect.gen(function*() {
    const run = yield* dev([...args, "--json"])
    expect(Exit.isSuccess(run.exit)).toBe(true)
    return yield* parsed(run.out)
  })

describe("the questions as subcommands (src/dev/command.ts)", () => {
  it.effect("a switch's --no-<flag> asks for false; --by \"\" names no field, as leaving it out does", () =>
    Effect.gen(function*() {
      const folder = yield* temp
      const from = `${folder}/run.ndjson`
      yield* Bundle.writeBundle(from, BEFORE)
      expect(yield* answered(["list", "--from", from, "--failed"])).toMatchObject({ matched: 1 })
      expect(yield* answered(["list", "--from", from, "--no-failed"])).toMatchObject({ matched: 14 })
      expect(yield* answered(["list", "--from", from])).toMatchObject({ matched: 15 })
      expect(yield* answered(["count", "--from", from, "--by", ""])).toEqual(yield* answered(["count", "--from", from]))
    }).pipe(Effect.scoped, Effect.provide(Services)))

  it.effect("a whole number's flag takes whole numbers", () =>
    Effect.gen(function*() {
      const help = yield* dev(["list", "--help"])
      expect(help.out).toMatch(/--limit integer/)
      expect(help.out).toMatch(/--min-ms number/)
    }))

  it.effect("ED_SCHEMA_JIT: the codecs compiled before the first read; a value that is no boolean is said", () =>
    Effect.gen(function*() {
      const folder = yield* temp
      const from = `${folder}/run.ndjson`
      yield* Bundle.writeBundle(from, BEFORE)
      const bogus = yield* dev(["list", "--from", from], { ED_SCHEMA_JIT: "bogus" })
      expect(Exit.isFailure(bogus.exit)).toBe(true)
      expect(`${bogus.err}${globalThis.String(bogus.exit)}`).toContain("ED_SCHEMA_JIT")
      // Last in the file: the JIT is the process's from here on.
      const jit = yield* dev(["count", "--from", from, "--json"], { ED_SCHEMA_JIT: "1" })
      expect(Exit.isSuccess(jit.exit)).toBe(true)
      expect(yield* parsed(jit.out)).toMatchObject({ total: 15 })
    }).pipe(Effect.scoped, Effect.provide(Services)))
})
