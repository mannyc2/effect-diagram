import type * as Observe from "@effect-diagram/doc/Observe"
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as HttpClient from "effect/http/HttpClient"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Path from "effect/Path"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Bundle from "../../src/dev/bundle.ts"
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

/** A reader of the two runs by name, and of nothing else: a question's source without a file. */
const RUNS: Questions.Read = (source) =>
  source === "before"
    ? Effect.succeed(BEFORE)
    : source === "after"
    ? Effect.succeed(AFTER)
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
  it("are sixteen, each named once, with its fields' JSON Schema and its MCP tools", () => {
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
      "perfetto",
      "flamegraph",
      "repro"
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
      const text = yield* FileSystem.FileSystem.use((fs) => fs.readFileString(`${folder}/run.json`))
      expect(text.length).toBe(written.bytes)
      expect(written.count).toBeLessThan(answered.count)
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
