/**
 * The causal slicer read against recordings shaped as the library makes them: a primary mark tied to its part, parts
 * named as JSON Pointers (RFC 6901) or part keys, a fitting rung said after the passes it laid out, concurrent draws
 * sharing one sink, an edge's reasons, Mermaid's quoting; and the pass diff, the open scopes and the causal index.
 * Every expectation is worked out by hand from the entries.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Observe from "effect-diagram/Observe"
import * as Array from "effect/Array"
import * as String from "effect/String"

/** A recorder on a clock that stands still, every category taken. */
const recorder = () => Observe.ringBuffer({ mask: Observe.ALL, capacity: 1000, now: () => 0 })

const box = (id: string, x: number, part?: string): Observe.Box => ({
  id,
  x,
  y: 0,
  w: 10,
  h: 5,
  ...(part === undefined ? {} : { part })
})

const draw: Observe.Event = { _tag: "WideEvent", unit: "draw", ms: 1, ok: true, fields: { type: "flowchart" } }

/** A slice's steps as `kind label`, its edges as `from -> to: why` by label. */
const read = (s: Observe.CausalSlice) => {
  const label = new Map(Array.map(s.steps, (step) => [step.node, `${step.kind} ${step.label}`] as const))
  return {
    steps: Array.map(s.steps, (step) => `${step.kind} ${step.label}`),
    edges: Array.map(s.edges, (e) => `${label.get(e.from)} -> ${label.get(e.to)}: ${e.why}`)
  }
}

describe("a mark's part and its pointer", () => {
  const link = { trace: "t", span: "d" }
  /** A flowchart's draw as `Fit` and the draw say it: rung 0's layout, the rung, the drawn and painted passes. */
  const flowchart = () => {
    const r = recorder()
    r.emit({ _tag: "PassSnapshot", stage: "layout/layered", pass: 0, boxes: [box("nodes/a", 0, "nodes/a")] }, link)
    r.emit({ _tag: "FitRung", rung: 0, form: "wide", width: 800, outcome: "fits" }, link)
    r.emit({
      _tag: "FitRung",
      rung: 0,
      form: "wide",
      width: 800,
      outcome: "chosen",
      patch: [{ op: "replace", path: "/nodes/a/label", value: "A" }]
    }, link)
    r.emit({
      _tag: "PassSnapshot",
      stage: "draw/pass",
      pass: 1,
      boxes: [box("nodes/a", 0, "nodes/a"), box("nodes/a#label", 2, "nodes/a"), box("nodes/b", 40, "nodes/b")]
    }, link)
    r.emit({ _tag: "RuleEval", rule: "node", target: "nodes/a", property: "fill", outcome: "applied" }, link)
    r.emit(draw, link)
    return r.snapshot()
  }

  it("slicing a node's part, as a pointer or a key, reaches its marks, their passes, rules, rungs and draw", () => {
    const entries = flowchart()
    for (const target of ["/nodes/a", "nodes/a"]) {
      const s = Observe.slice(entries, target)
      expect(s.found).toBe(true)
      const { edges, steps } = read(s)
      // The part, both its marks, both passes, the rule, both rungs, the draw, and the collection holding the part.
      expect(new Set(steps)).toEqual(
        new Set([
          "part /nodes/a",
          "mark nodes/a",
          "mark nodes/a#label",
          "pass layout/layered #0",
          "pass draw/pass #1",
          "rule node",
          "fit rung 0 wide @800 fits",
          "fit rung 0 wide @800 chosen",
          "draw draw flowchart",
          "part /nodes"
        ])
      )
      expect(edges).toContain("part /nodes/a -> mark nodes/a: drawn as")
      expect(edges).toContain("part /nodes/a -> mark nodes/a#label: drawn as")
      expect(edges).toContain("rule node -> mark nodes/a: fill applied")
    }
  })

  it("an unlabeled node's part is found, and slices to its mark and pass", () => {
    const { steps } = read(Observe.slice(flowchart(), "/nodes/b"))
    expect(steps).toContain("part /nodes/b")
    expect(steps).toContain("mark nodes/b")
    expect(steps).toContain("pass draw/pass #1")
    expect(steps).toContain("draw draw flowchart")
  })

  it("a part's id holding a `/` is one token, unescaped from `~1`, never a part inside another", () => {
    const r = recorder()
    r.emit({
      _tag: "PassSnapshot",
      stage: "draw/pass",
      pass: 1,
      boxes: [
        box("nodes/a/b", 0, "nodes/a/b"),
        box("nodes/a/b#label", 1, "nodes/a/b"),
        box("nodes/c~d", 2, "nodes/c~d")
      ]
    }, link)
    r.emit({
      _tag: "FitRung",
      rung: 0,
      form: "wide",
      width: 800,
      outcome: "chosen",
      patch: [{ op: "remove", path: "/nodes/a~1b/label" }]
    }, link)
    r.emit(draw, link)
    const entries = r.snapshot()
    const ab = Observe.slice(entries, "/nodes/a~1b")
    expect(ab.found).toBe(true)
    expect(read(ab).steps).toEqual(
      expect.arrayContaining(["part /nodes/a~1b", "mark nodes/a/b", "mark nodes/a/b#label"])
    )
    // The rung's path names the same node, and its label is held by it.
    const label = read(Observe.slice(entries, "/nodes/a~1b/label"))
    expect(label.edges).toContain("part /nodes/a~1b -> part /nodes/a~1b/label: holds")
    expect(label.edges).toContain("fit rung 0 wide @800 chosen -> part /nodes/a~1b/label: restated (remove)")
    // `a/b` is no part inside a part `a`: there is none.
    expect(Observe.slice(entries, "/nodes/a").found).toBe(false)
    // `~0` is a tilde.
    expect(read(Observe.slice(entries, "/nodes/c~0d")).steps).toContain("mark nodes/c~d")
  })
})

describe("the rungs, in the order Fit says them", () => {
  const link = { trace: "t", span: "d" }
  /**
   * A ladder as `Fit.attempt` says it: rung 0 laid out (seq 0, 1) then said over (2); rung 1 laid out (3) then said to
   * fit (4) and chosen (5); then the draw's own pass (6) and painted one (7), and the draw (8).
   */
  const ladder = () => {
    const r = recorder()
    r.emit({ _tag: "EngineRound", engine: "layered", phase: "order", round: 0, value: 3 }, link)
    r.emit({ _tag: "PassSnapshot", stage: "layout/layered", pass: 0, boxes: [box("m", 0)] }, link)
    r.emit({ _tag: "FitRung", rung: 0, form: "wide", width: 100, outcome: "over" }, link)
    r.emit({ _tag: "PassSnapshot", stage: "layout/layered", pass: 0, boxes: [box("m", 5)] }, link)
    r.emit({ _tag: "FitRung", rung: 1, form: "tall", width: 100, outcome: "fits" }, link)
    r.emit({ _tag: "FitRung", rung: 1, form: "tall", width: 100, outcome: "chosen" }, link)
    r.emit({ _tag: "PassSnapshot", stage: "draw/pass", pass: 1, boxes: [box("m", 5)] }, link)
    r.emit({ _tag: "PassSnapshot", stage: "draw/paint", pass: 1, boxes: [box("m", 5)] }, link)
    r.emit(draw, link)
    return r.snapshot()
  }

  it("each rung lays out the passes before it; the chosen one those and the draw's own after it", () => {
    const s = Observe.slice(ladder(), "m")
    const seq = new Map(Array.map(s.steps, (step) => [step.node, step.seq] as const))
    const laidOut = Array.map(
      Array.filter(s.edges, (e) => e.why === "laid out"),
      (e) => `${seq.get(e.from)}>${seq.get(e.to)}`
    )
    expect(new Set(laidOut)).toEqual(new Set(["2>1", "4>3", "5>3", "5>6", "5>7"]))
    expect(laidOut.length).toBe(5)
  })
})

describe("draws sharing one sink", () => {
  it("concurrent draws keep their own passes, engines and rungs", () => {
    const one = { trace: "t1", span: "d1" }
    const two = { trace: "t2", span: "d2" }
    const r = recorder()
    r.emit({ _tag: "EngineRound", engine: "stress", phase: "major", round: 0, value: 9 }, one)
    r.emit({ _tag: "PassSnapshot", stage: "layout/stress", pass: 0, boxes: [box("x", 0)] }, two)
    r.emit({ _tag: "FitRung", rung: 0, form: "wide", width: 100, outcome: "chosen" }, two)
    r.emit({ _tag: "PassSnapshot", stage: "layout/stress", pass: 0, boxes: [box("y", 0)] }, one)
    r.emit(draw, two)
    r.emit(draw, one)
    const entries = r.snapshot()
    const x = read(Observe.slice(entries, "x"))
    expect(new Set(x.steps)).toEqual(
      new Set(["mark x", "pass layout/stress #0", "fit rung 0 wide @100 chosen", "draw draw flowchart"])
    )
    const y = Observe.slice(entries, "y")
    // y's pass refines nothing of the other draw's, and its own engine's round converged to it.
    expect(Array.map(y.steps, (s) => s.seq)).toEqual([undefined, 3, 0, 5])
    expect(read(y).edges).toContain("engine stress/major round 0 = 9 -> pass layout/stress #0: converged to")
  })

  it("an engine's rounds after a draw's last pass do not converge to the next draw's", () => {
    const d = { trace: "t", span: "d" }
    const r = recorder()
    r.emit({ _tag: "PassSnapshot", stage: "layout/stress", pass: 0, boxes: [box("a", 0)] }, d)
    r.emit({ _tag: "EngineRound", engine: "stress", phase: "major", round: 0, value: 1 }, d)
    r.emit(draw, d)
    r.emit({ _tag: "PassSnapshot", stage: "layout/stress", pass: 0, boxes: [box("z", 0)] }, d)
    r.emit(draw, d)
    expect(read(Observe.slice(r.snapshot(), "z")).steps).toEqual([
      "mark z",
      "pass layout/stress #0",
      "draw draw flowchart"
    ])
  })
})

describe("an edge's reasons, and Mermaid", () => {
  it("keeps each reason once, though one reads inside another", () => {
    const r = recorder()
    r.emit({ _tag: "RuleEval", rule: "r", target: "m", property: "stroke-width", outcome: "applied" })
    r.emit({ _tag: "RuleEval", rule: "r", target: "m", property: "width", outcome: "applied" })
    r.emit({ _tag: "RuleEval", rule: "r", target: "m", property: "width", outcome: "applied" })
    expect(Array.map(Observe.slice(r.snapshot(), "m").edges, (e) => e.why)).toEqual([
      "stroke-width applied; width applied"
    ])
  })

  it("quotes a label with line breaks, bars and quotes as one Mermaid statement", () => {
    const r = recorder()
    const id = "a\nb|c\"d\r\ne"
    r.emit({ _tag: "RuleEval", rule: "x|y", target: id, property: "fill", outcome: "applied" })
    const s = Observe.slice(r.snapshot(), id)
    expect(s.found).toBe(true)
    const lines = String.split(s.mermaid, "\n")
    expect(lines).toEqual([
      "flowchart RL",
      `  n${s.steps[0]?.node}["mark: a b#124;c'd e"]`,
      `  n${s.steps[1]?.node}["rule: x#124;y"]`,
      `  n${s.steps[1]?.node} -->|"fill applied"| n${s.steps[0]?.node}`
    ])
  })
})

describe("the causal index", () => {
  it("slices from one graph as from the entries", () => {
    const link = { trace: "t", span: "d" }
    const r = recorder()
    r.emit({ _tag: "PassSnapshot", stage: "draw/pass", pass: 1, boxes: [box("nodes/a", 0, "nodes/a")] }, link)
    r.emit(draw, link)
    const entries = r.snapshot()
    const index = Observe.causalIndex(entries)
    for (const target of ["nodes/a", "/nodes/a", "zzz"]) {
      expect(Observe.slice(index, target)).toEqual(Observe.slice(entries, target))
    }
    // The mark, its part, the collection, the pass and the draw: one shown, four more.
    expect(Observe.slice(index, "nodes/a", 1)).toMatchObject({ found: true, more: 4 })
  })
})

describe("geometryDiff", () => {
  it("reads ids an object holds already (`toString`, `constructor`, `__proto__`) as any other", () => {
    const diff = Observe.geometryDiff(
      [box("__proto__", 0), box("a", 0)],
      [box("a", 0), box("toString", 1), box("constructor", 2)]
    )
    expect(diff.moved).toEqual([])
    expect(diff.added).toEqual(["toString", "constructor"])
    expect(diff.removed).toEqual(["__proto__"])
    expect(Array.map(diff.patch, (op) => JSON.stringify(op))).toEqual([
      JSON.stringify({ op: "remove", path: "/__proto__" }),
      JSON.stringify({ op: "add", path: "/constructor", value: box("constructor", 2) }),
      JSON.stringify({ op: "add", path: "/toString", value: box("toString", 1) })
    ])
  })
})

describe("openScopes", () => {
  const open = (seq: number, at: number, span: string): Observe.Entry => ({
    seq,
    at,
    trace: "t",
    span,
    event: { _tag: "ScopeEvent", scope: "render", op: "open" }
  })
  const close = (seq: number, at: number, ms: number, span: string): Observe.Entry => ({
    seq,
    at,
    trace: "t",
    span,
    event: { _tag: "ScopeEvent", scope: "render", op: "close", ms, finalizers: 0, exit: "Success" }
  })

  it("a close in one span closes that span's scope of its name, not another span's", () => {
    const left = Observe.openScopes([open(0, 0, "s1"), open(1, 1, "s2"), close(2, 2, 2, "s1")])
    expect(left).toEqual([{ scope: "render", seq: 1, at: 1, span: "s2" }])
  })

  it("in one span, a close closes the scope opened when it says it was", () => {
    // Opened at 0 and at 5; the close at 10 was open 10 ms: the first.
    const left = Observe.openScopes([open(0, 0, "s"), open(1, 5, "s"), close(2, 10, 10, "s")])
    expect(left).toEqual([{ scope: "render", seq: 1, at: 5, span: "s" }])
  })

  it("a close with an id closes the scope of that id, though its time points at the other", () => {
    // Both opened in span s; the close (id 2) says it was open 10 ms at 10, the time scope 1 opened. By time alone it
    // would close scope 1; by id it closes scope 2, so scope 1 is the one left open.
    const withId = (e: Observe.Entry, id: string): Observe.Entry =>
      e.event._tag === "ScopeEvent" ? { ...e, event: { ...e.event, id } } : e
    const left = Observe.openScopes([
      withId(open(0, 0, "s"), "1"),
      withId(open(1, 5, "s"), "2"),
      withId(close(2, 10, 10, "s"), "2")
    ])
    expect(left).toEqual([{ scope: "render", id: "1", seq: 0, at: 0, span: "s" }])
  })
})
