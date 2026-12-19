/**
 * The workbench's report (`src/dev/workbench/report.ts`) and the text its tables are written in
 * (`src/dev/workbench/text.ts`): the marks counted over every pass, not only those the report holds; the slices cut
 * from one causal graph, as each would be alone; an A/B of two runs with no spans, no flamegraph; and milliseconds
 * written alike either side of zero. And what the page draws beside them: the seed that ends a slice, the passes' bounds
 * and diffs, the pins and the lint stage, the swimlanes and the curves, each bounded.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Order from "effect/Order"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as Curves from "../../src/dev/workbench/curves.ts"
import * as Geometry from "../../src/dev/workbench/geometry.ts"
import * as Lanes from "../../src/dev/workbench/lanes.ts"
import * as Report from "../../src/dev/workbench/report.ts"
import * as Text from "../../src/dev/workbench/text.ts"

const T0 = 1_700_000_000_000

const runOf = (entries: ReadonlyArray<Observe.Entry>, spans: ReadonlyArray<Observe.SpanData> = []) => ({
  version: 1 as const,
  service: "test",
  run: "r1",
  started: T0,
  spans,
  entries,
  dropped: 0
})

const pass = (seq: number, ids: ReadonlyArray<string>): Observe.Entry => ({
  seq,
  at: T0 + seq,
  span: "d0",
  event: {
    _tag: "PassSnapshot",
    stage: "layout/x",
    pass: seq,
    boxes: Array.map(ids, (id, i) => ({ id, x: 20 * i + seq, y: 0, w: 10, h: 10 }))
  }
})

describe("the workbench's report (src/dev/workbench/report.ts)", () => {
  it("counts the marks of every pass, beyond the passes it holds, and slices only those it shows", () => {
    // FRAMES passes of `a`, then one more that adds `late`: the report holds the first FRAMES, which never place it.
    const entries = [
      ...Array.makeBy(Report.FRAMES, (i) => pass(i, ["a"])),
      pass(Report.FRAMES, ["a", "late"])
    ]
    const report = Report.make(runOf(entries), { source: "run.ndjson" })
    expect(report.frames).toHaveLength(Report.FRAMES)
    expect(report.counts).toMatchObject({ frames: Report.FRAMES + 1, marks: 2 })
    expect(Record.keys(report.slices)).toEqual(["a"])
  })

  it("cuts each mark's slice from one causal graph, as the mark's own slice would be", () => {
    const entries: ReadonlyArray<Observe.Entry> = [
      pass(0, ["a", "b"]),
      {
        seq: 1,
        at: T0 + 1,
        span: "d0",
        event: { _tag: "RuleEval", rule: "fill", target: "a", property: "fill", outcome: "applied" }
      },
      pass(2, ["a", "b", "c"]),
      {
        seq: 3,
        at: T0 + 3,
        span: "d0",
        event: { _tag: "RuleEval", rule: "gap", target: "c", property: "gap", outcome: "missed" }
      }
    ]
    const report = Report.make(runOf(entries), { source: "run.ndjson" })
    expect(Record.keys(report.slices)).toEqual(["a", "b", "c"])
    for (const id of ["a", "b", "c"]) {
      expect(report.slices[id]).toEqual(Observe.slice(runOf(entries), id, Report.SLICE_STEPS))
    }
    expect(report.slices["a"]?.found).toBe(true)
    // Served, the page asks for slices: none is cut.
    expect(Report.make(runOf(entries), { source: "run.ndjson", served: true }).slices).toEqual({})
  })

  it("holds no differential flamegraph for two runs with no spans, and one when either has them", () => {
    const empty = Report.make(runOf([]), { source: "a.ndjson", against: { source: "b.ndjson", bundle: runOf([]) } })
    expect(empty.ab?.flame).toBe("")
    expect(empty.flame).toBe("")
    const span = { name: "draw", trace: "t1", id: "s1", start: T0, ms: 4, ok: true, attrs: {} }
    const one = Report.make(runOf([]), {
      source: "a.ndjson",
      against: { source: "b.ndjson", bundle: runOf([], [span]) }
    })
    expect(one.ab?.flame).toMatch(/^<svg /)
  })
})

// ── What the page draws beside them ───────────────────────────────────────────────────────────────────────────────────

const box = (id: string, x: number, y: number, w = 10, h = 10): Observe.Box => ({ id, x, y, w, h })

const entry = (seq: number, event: Observe.Event, span?: string): Observe.Entry => ({
  seq,
  at: T0 + seq,
  ...(span === undefined ? {} : { trace: "t1", span }),
  event
})

const snapshot = (
  seq: number,
  stage: string,
  boxes: ReadonlyArray<Observe.Box>,
  span = "d0",
  routes: ReadonlyArray<Observe.Route> = []
) => entry(seq, { _tag: "PassSnapshot", stage, pass: seq, boxes, routes }, span)

const wide = (seq: number, unit: string, fields: Observe.Attrs, span?: string) =>
  entry(seq, { _tag: "WideEvent", unit, ms: 0.5, ok: fields["findings"] === 0, fields }, span)

const spanned = (id: string, name: string, start: number, ms: number, more: Partial<Observe.SpanData> = {}) => ({
  name: `effect-diagram/${name}`,
  trace: "t1",
  id,
  start: T0 + start,
  ms,
  ok: true,
  attrs: {},
  ...more
})

const reportOf = (bundle: Observe.TraceBundle, options: Partial<Report.Options> = {}) =>
  Report.make(bundle, { source: "run.ndjson", ...options })

describe("the workbench's report: the seed of a slice", () => {
  it("ends a mark's slice at the seed its draw's span says, which the entries alone do not", () => {
    const entries = [
      snapshot(0, "draw/pass", [box("a", 0, 0)]),
      wide(1, "draw", { type: "packet" }, "d0")
    ]
    const spans = [
      spanned("law", "law", 0, 50, { attrs: { law: "stable", seed: 910001, type: "packet" } }),
      spanned("d0", "draw", 1, 10, { parent: "law" })
    ]
    const steps = reportOf(runOf(entries, spans)).slices["a"]?.steps ?? []
    expect(steps[steps.length - 1]).toMatchObject({
      kind: "seed",
      label: "seed 910001",
      detail: { seed: 910001, law: "stable", type: "packet" }
    })
    expect(Array.some(Observe.slice(entries, "a").steps, (s) => s.kind === "seed")).toBe(false)
  })
})

describe("the workbench's report: bounds (src/dev/workbench/geometry.ts)", () => {
  const grid = (n: number) => Array.makeBy(n, (i) => box(`b${i}`, 20 * (i % 10), 20 * Math.floor(i / 10)))

  it("packs a pass's boxes into a tree: every box in one leaf, every bound inside the root", () => {
    const [tree] = reportOf(runOf([snapshot(0, "layout/x", grid(100))])).rtreeBounds
    expect(tree?.seq).toBe(0)
    const bounds = tree?.bounds ?? []
    const [root] = bounds
    expect(root).toMatchObject({ level: 0, leaf: false, x: 0, y: 0, w: 190, h: 190 })
    const leaves = Array.filter(bounds, (b) => b.leaf)
    expect(Array.reduce(leaves, 0, (n, b) => n + b.count)).toBe(100)
    expect(Array.every(bounds, (b) => b.count <= Geometry.FANOUT)).toBe(true)
    expect(Array.every(bounds, (b) => b.x >= 0 && b.y >= 0 && b.x + b.w <= 190 && b.y + b.h <= 190)).toBe(true)
    expect(new Set(Array.map(bounds, (b) => b.level)).size).toBe(tree?.levels)
  })

  it("gives one box one bound, a pass of none no tree, and holds at most BOUNDS of them", () => {
    const { rtreeBounds } = reportOf(runOf([snapshot(0, "x", []), snapshot(1, "x", [box("a", 3, 4)])]))
    expect(rtreeBounds).toEqual([{
      seq: 1,
      levels: 1,
      bounds: [{ level: 0, leaf: true, count: 1, x: 3, y: 4, w: 10, h: 10 }]
    }])
    const many = reportOf(runOf(Array.makeBy(200, (i) => snapshot(i, "x", grid(1000))))).rtreeBounds
    expect(many.length).toBeLessThan(200)
    expect(Array.reduce(many, 0, (n, t) => n + t.bounds.length)).toBeLessThanOrEqual(Geometry.BOUNDS)
  })
})

describe("the workbench's report: geometry diffs", () => {
  it("compares each pass with the last of its stage, or the one before it when they share a box", () => {
    const { geometryDiffs } = reportOf(runOf([
      snapshot(0, "layout/x", [box("n", 0, 0)]),
      snapshot(1, "layout/x", [box("n", 3, 4)]),
      snapshot(2, "draw/pass", [box("nodes/n", 0, 0), box("gone", 0, 0)]),
      snapshot(3, "draw/paint", [box("nodes/n", 6, 8, 12, 10), box("new", 5, 5)])
    ]))
    // #2 places nothing #1 does: it is compared with none.
    expect(Array.map(geometryDiffs.passes, (d) => [d.from, d.to])).toEqual([[0, 1], [2, 3]])
    expect(geometryDiffs.passes[1]?.diff).toEqual({
      moved: [{
        id: "nodes/n",
        dx: 6,
        dy: 8,
        dw: 2,
        dh: 0,
        distance: 10,
        before: box("nodes/n", 0, 0),
        after: box("nodes/n", 6, 8, 12, 10)
      }],
      added: [box("new", 5, 5)],
      removed: [box("gone", 0, 0)],
      unchangedCount: 0,
      maxDeltaPx: 8,
      summary: "1 moved (up to 8 px), 1 added, 1 removed, 0 unchanged",
      more: 0
    })
    expect(geometryDiffs.against).toBeUndefined()
  })

  it("compares the last scene of two runs, and not those of a run that drew none", () => {
    const a = runOf([snapshot(0, "draw/paint", [box("a", 0, 0)]), snapshot(1, "layout/x", [box("z", 9, 9)])])
    const b = { ...runOf([snapshot(4, "draw/paint", [box("a", 5, 0)])]), run: "r2" }
    const { against } = reportOf(a, { against: { source: "b", bundle: b } }).geometryDiffs
    expect(against?.before).toEqual({ run: "r1", seq: 0, stage: "draw/paint", pass: 0 })
    expect(against?.after).toEqual({ run: "r2", seq: 4, stage: "draw/paint", pass: 4 })
    expect(against?.boxes).toEqual([box("a", 5, 0)])
    expect(against?.diff.moved).toMatchObject([{ id: "a", dx: 5, distance: 5 }])
    expect(reportOf(a, { against: { source: "c", bundle: runOf([]) } }).geometryDiffs.against).toBeUndefined()
  })

  it("keeps the farthest moved of a large diff and counts the rest", () => {
    const n = Geometry.DIFF_BOXES + 50
    const { passes } = reportOf(runOf([
      snapshot(0, "x", Array.makeBy(n, (i) => box(`b${i}`, 0, 0))),
      snapshot(1, "x", Array.makeBy(n, (i) => box(`b${i}`, i + 1, 0)))
    ])).geometryDiffs
    const diff = passes[0]?.diff
    expect(diff?.moved).toHaveLength(Geometry.DIFF_BOXES)
    expect(diff?.moved[0]?.id).toBe(`b${n - 1}`)
    expect(diff).toMatchObject({ more: 50, maxDeltaPx: n })
  })
})

describe("the workbench's report: problem pins and the lint stage (src/dev/workbench/problems.ts)", () => {
  const scene = [
    { ...box("nodes/a", 1, 2), part: "nodes/a" },
    { ...box("nodes/a#label", 3, 4, 5, 6), part: "nodes/a" },
    { ...box("x#0", 50, 60), part: "nodes/x/y" }
  ]
  const drawn = snapshot(0, "draw/paint", scene, "d0", [{ id: "e1", points: [0, 0, 30, 5, 30, 40] }])

  it("puts a problem on the mark the run names, by its id, its part, a JSON Pointer or its line", () => {
    const { counts, problemPins } = reportOf(runOf([
      drawn,
      entry(1, { _tag: "RuleEval", rule: "r", target: "nodes/a#label", property: "fill", outcome: "unhonored" }, "p"),
      entry(2, { _tag: "DetourStep", edge: "e1", tries: 9, exhausted: true, obstacles: 3 }, "d0"),
      wide(3, "scene/lint", { code: "overlap", at: "/nodes/x~1y", message: "x lies over a", findings: 1 }, "d0"),
      wide(4, "scene/lint", { code: "duplicate-id", mark: "nowhere", findings: 1 }, "d0"),
      entry(5, { _tag: "RuleEval", rule: "r", target: "nodes/a", property: "fill", outcome: "applied" }, "p"),
      entry(6, { _tag: "DetourStep", edge: "e1", tries: 1, exhausted: false, obstacles: 3 }, "d0")
    ]))
    expect(counts.pins).toBe(4)
    expect(Array.map(problemPins, (p) => [p.code, p.severity, p.target, p.part, p.box, p.frame])).toEqual([
      ["duplicate-id", "error", "nowhere", undefined, undefined, undefined],
      ["unhonored", "warning", "nodes/a#label", "nodes/a", { x: 3, y: 4, w: 5, h: 6 }, 0],
      ["exhausted-detour", "warning", "e1", undefined, { x: 0, y: 0, w: 30, h: 40 }, 0],
      ["overlap", "warning", "x#0", "nodes/x/y", { x: 50, y: 60, w: 10, h: 10 }, 0]
    ])
    expect(problemPins[3]?.message).toBe("x lies over a")
  })

  it("tells a check's counted codes with no place, as the library's checks do not say where", () => {
    const { lintStage, problemPins } = reportOf(runOf([
      drawn,
      wide(1, "scene/overlaps", { marks: 3, texts: 1, pairs: 2, findings: 2, "code.overlap": 2 }, "d0"),
      wide(2, "scene/legible", { marks: 3, findings: 0 }, "d0"),
      wide(3, "scene/lint", { findings: 4, "code.overlap": 4 }, "other")
    ]))
    expect(Array.map(problemPins, (p) => [p.code, p.count, p.target, p.box])).toEqual([
      ["overlap", 2, undefined, undefined],
      ["overlap", 4, undefined, undefined]
    ])
    expect(lintStage).toMatchObject({
      stage: "lint",
      seq: 0,
      span: "d0",
      boxes: scene,
      error: 0,
      warning: 2,
      info: 0,
      elsewhere: 4,
      summary: "0 errors, 2 warnings, 0 notes; 0 located on a mark"
    })
    expect(Array.map(lintStage?.checks ?? [], (c) => [c.unit, c.ok, c.findings, c.codes])).toEqual([
      ["scene/overlaps", false, 2, { overlap: 2 }],
      ["scene/legible", true, 0, {}]
    ])
  })

  it("pins a problem told again of a mark once, on the pass of its own draw", () => {
    const unhonored = (seq: number, span: string) =>
      entry(seq, { _tag: "RuleEval", rule: "r", target: "a", property: "fill", outcome: "unhonored" }, span)
    const { problemPins } = reportOf(runOf([
      snapshot(0, "draw/paint", [box("a", 0, 0)], "d0"),
      unhonored(1, "d0"),
      unhonored(2, "d0"),
      snapshot(3, "draw/paint", [box("a", 70, 0)], "d1"),
      unhonored(4, "d0"),
      unhonored(5, "d1")
    ]))
    expect(Array.map(problemPins, (p) => [p.seq, p.frame, p.box?.x])).toEqual([[1, 0, 0], [5, 3, 70]])
  })

  it("has a lint stage only when the run tells of a check or a problem, with or without a pass", () => {
    expect(reportOf(runOf([drawn])).lintStage).toBeUndefined()
    const alone = reportOf(runOf([wide(7, "scene/lint", { findings: 0 })])).lintStage
    expect(alone).toMatchObject({ seq: 7, boxes: [], summary: "no problems in 1 checks" })
  })
})

describe("the workbench's report: swimlanes (src/dev/workbench/lanes.ts)", () => {
  it("groups the spans by part and fiber, a child under its parent, times from the first", () => {
    const { swimlanes } = reportOf(runOf([], [
      spanned("l", "Solver/solve", 12, 5, { parent: "d", fiber: "#1" }),
      spanned("d", "draw", 10, 20, { fiber: "#1" }),
      spanned("d2", "draw", 15, 5, { parent: "d", fiber: "#1" }),
      spanned("w", "Png/worker", 20, 8, {
        fiber: "#2",
        links: [{ trace: "t1", span: "d", attrs: { "ed.link": "render.worker" } }, { trace: "t1", span: "gone" }]
      }),
      spanned("r", "drag/render", 25, 2, {
        parent: "d",
        links: [{ trace: "t1", span: "w", attrs: { "drag.link": "pointer" } }]
      })
    ]))
    expect(swimlanes).toMatchObject({ origin: T0 + 10, ms: 20, more: 0 })
    expect(Array.map(swimlanes.lanes, (l) => [l.subsystem, l.fiber, l.rows])).toEqual([
      ["drag", "main", 1],
      ["draw", "#1", 2],
      ["layout", "#1", 1],
      ["render", "#2", 1]
    ])
    expect(Array.map(swimlanes.lanes[1]?.spans ?? [], (s) => [s.id, s.startMs, s.endMs, s.row])).toEqual([
      ["d", 0, 20, 0],
      ["d2", 5, 10, 1]
    ])
    const named = (at: { readonly lane: number; readonly span: number }) => swimlanes.lanes[at.lane]?.spans[at.span]?.id
    expect(Array.map(swimlanes.flows, (f) => [named(f.from), named(f.to), f.label])).toEqual([
      ["d", "w", "render.worker"],
      ["w", "r", "drag.pointer"],
      ["d", "r", "fork"]
    ])
  })

  it("marks a span that began and never ended, open to the run's end, and not one that did end", () => {
    const crumb = (spanId: string, name: string, at: number): Observe.BreadcrumbRecord => ({
      traceId: "t1",
      spanId,
      name: `effect-diagram/${name}`,
      startMs: T0 + at,
      attributes: {}
    })
    const bundle = {
      ...runOf([entry(90, { _tag: "CacheOp", cache: "c", op: "hit" })], [spanned("d", "draw", 0, 4)]),
      breadcrumbs: [crumb("d", "draw", 0), crumb("hung", "layout", 5)]
    }
    const { swimlanes } = reportOf(bundle)
    expect(Array.flatMap(swimlanes.lanes, (l) => Array.map(l.spans, (s) => [s.id, s.open, s.startMs, s.endMs])))
      .toEqual([
        ["d", false, 0, 4],
        ["hung", true, 5, 90]
      ])
  })

  it("keeps the linked and the failed spans of a large run, then the longest, and counts the rest", () => {
    const many = Array.makeBy(Lanes.LANE_SPANS + 100, (i) => spanned(`s${i}`, "draw", i * 10, 5 + (i % 3)))
    const { swimlanes } = reportOf(runOf([], [
      ...many,
      spanned("from", "draw", 1, 0.1),
      spanned("to", "Png/worker", 2, 0.1, { links: [{ trace: "t1", span: "from" }] }),
      spanned("bad", "draw", 3, 0.1, { ok: false })
    ]))
    const ids = new Set(Array.flatMap(swimlanes.lanes, (l) => Array.map(l.spans, (s) => s.id)))
    expect(ids.size).toBe(Lanes.LANE_SPANS)
    expect(Array.map(["from", "to", "bad"], (id) => ids.has(id))).toEqual([true, true, true])
    expect(swimlanes.more).toBe(103)
    expect(swimlanes.flows).toMatchObject([{ label: "link" }])
  })
})

describe("the workbench's report: convergence (src/dev/workbench/curves.ts)", () => {
  const round = (seq: number, value: number, phase = "stress", span = "s1") =>
    entry(seq, { _tag: "EngineRound", engine: "layout/stress", phase, round: seq, value, moved: 1 }, span)

  it("draws a curve of each engine's rounds, the detours, the passes, the kernel's slices and a drag's frames", () => {
    const { convergence } = reportOf(runOf([
      round(0, 90),
      round(1, 30),
      round(2, 12),
      round(3, 7, "rank"),
      round(4, 7, "rank"),
      entry(5, { _tag: "DetourStep", edge: "e1", tries: 2, exhausted: false, obstacles: 1 }, "s1"),
      entry(6, { _tag: "DetourStep", edge: "e2", tries: 8, exhausted: true, obstacles: 1 }, "s1"),
      snapshot(7, "layout/x", [box("a", 0, 0)]),
      snapshot(10, "layout/x", [box("a", 3, 4)]),
      snapshot(12, "layout/x", [box("a", 3, 5)]),
      ...Array.makeBy(2, (slice) =>
        entry(20 + slice, {
          _tag: "KernelSlice",
          run: "draw",
          slice,
          units: 10,
          ms: 4 + slice * 5,
          budgetMs: 8,
          per: 1,
          overrun: slice === 1,
          done: slice === 1
        })),
      ...Array.makeBy(
        2,
        (i) => entry(30 + i, { _tag: "DragFrame", session: "g", phase: "move", x: 0, y: 0, ewmaMs: 3 - i, budgetMs: 8 })
      )
    ]))
    const named = Record.fromEntries(Array.map(convergence.series, (c) => [c.name, c] as const))
    expect(named["layout/stress stress"]).toEqual({
      name: "layout/stress stress",
      unit: "stress",
      span: "s1",
      n: 3,
      min: 12,
      max: 90,
      final: 12,
      points: [
        { step: 0, value: 90, label: "round 0, 1 moved" },
        { step: 1, value: 30, label: "round 1, 1 moved" },
        { step: 2, value: 12, label: "round 2, 1 moved" }
      ]
    })
    expect(Record.map(named, (c) => [c.unit, Array.map(c.points, (p) => p.value)])).toMatchObject({
      "detour tries": ["tries", [2, 8]],
      "layout/x largest move": ["px", [5, 1]],
      "layout/x time a pass": ["ms", [3, 2]],
      "kernel slice draw": ["ms", [4, 9]],
      "drag frame cost g": ["ms", [3, 2]]
    })
    expect(named["kernel slice draw"]?.points[1]?.label).toBe("slice 1, 10 units, over its 8 ms")
    expect(convergence.series).toHaveLength(6)
  })

  it("thins a long curve without losing its spikes, and leaves out one of a single point", () => {
    const n = Curves.CURVE_POINTS * 5
    const { convergence } = reportOf(runOf([
      ...Array.makeBy(n, (i) => round(i, i === 777 ? 1e6 : i === 1234 ? -5 : 100)),
      round(n, 1, "separate")
    ]))
    expect(convergence.series).toHaveLength(1)
    const [curve] = convergence.series
    expect(curve?.points.length).toBeLessThanOrEqual(Curves.CURVE_POINTS)
    expect(curve).toMatchObject({ n, min: -5, max: 1e6, final: 100 })
    expect(curve?.points).toContainEqual({ step: 777, value: 1e6, label: "round 777, 1 moved" })
    expect(curve?.points).toContainEqual({ step: 1234, value: -5, label: "round 1234, 1 moved" })
    const steps = Array.map(curve?.points ?? [], (p) => p.step)
    expect(steps).toEqual(Array.sort(steps, Order.Number))
    const spans = Array.flatMap(Array.makeBy(Curves.SERIES + 3, (i) => `s${i}`), (span, i) => [
      round(2 * i, 1, "stress", span),
      round(2 * i + 1, 2, "stress", span)
    ])
    expect(reportOf(runOf(spans)).convergence).toMatchObject({ more: 3 })
  })
})

const ReportJson = Schema.fromJsonString(Report.Report)
const toJson = Schema.encodeEffect(ReportJson)
const fromJson = Schema.decodeEffect(ReportJson)

describe("the workbench's report as JSON", () => {
  it.effect("is what its Schema says, of a run with everything and of an empty one", () =>
    Effect.gen(function*() {
      const full = runOf([
        snapshot(0, "draw/paint", [box("a", 0, 0)]),
        snapshot(1, "draw/paint", [box("a", 5, 0)]),
        entry(2, { _tag: "RuleEval", rule: "r", target: "a", property: "fill", outcome: "unhonored" }, "d0"),
        wide(3, "scene/lint", { findings: 1, "code.overlap": 1 }, "d0")
      ], [spanned("d0", "draw", 0, 5)])
      for (const bundle of [full, runOf([])]) {
        const report = reportOf(bundle, { against: { source: "b", bundle: full } })
        expect(yield* fromJson(yield* toJson(report))).toEqual(report)
      }
    }))
})

describe("the workbench's text (src/dev/workbench/text.ts)", () => {
  it("writes milliseconds to the microsecond within 10 of zero either way, and to a tenth beyond", () => {
    expect(Array.map([0.1234, 9.5, -9.5, 12.34, -50, -12.34], (n) => Text.ms(n))).toEqual([
      "0.123",
      "9.500",
      "-9.500",
      "12.3",
      "-50.0",
      "-12.3"
    ])
  })
})

describe("the workbench's report: located lint findings", () => {
  it("pins check wide events that carry finding.<i>.{code,at,msg} onto the matching part box", () => {
    const bundle = runOf([
      snapshot(0, "draw/paint", [{ id: "nodes/a#label", part: "nodes/a", x: 10, y: 20, w: 60, h: 16 }]),
      wide(
        1,
        "scene/overlaps",
        {
          findings: 2,
          "code.overlap": 2,
          "finding.0.code": "overlap",
          "finding.0.at": "/nodes/a",
          "finding.0.msg": "label overlaps sibling"
        },
        "d0"
      )
    ], [spanned("d0", "draw", 0, 5)])
    const report = reportOf(bundle)
    const located = Array.filter(report.problemPins, (pin) => pin.box !== undefined)
    const unlocated = Array.filter(report.problemPins, (pin) => pin.box === undefined)
    expect(located).toHaveLength(1)
    expect(located[0]).toMatchObject({
      code: "overlap",
      source: "scene/overlaps",
      target: "nodes/a#label",
      part: "nodes/a",
      message: "label overlaps sibling",
      box: { x: 10, y: 20, w: 60, h: 16 }
    })
    expect(unlocated).toHaveLength(1)
    expect(unlocated[0]?.count).toBe(1)
  })
})
