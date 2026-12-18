/**
 * The workbench's report (`src/dev/workbench/report.ts`) and the text its tables are written in
 * (`src/dev/workbench/text.ts`): the marks counted over every pass, not only those the report holds; the slices cut
 * from one causal graph, as each would be alone; an A/B of two runs with no spans, no flamegraph; and milliseconds
 * written alike either side of zero.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Record from "effect/Record"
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
      expect(report.slices[id]).toEqual(Observe.slice(entries, id, Report.SLICE_STEPS))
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
