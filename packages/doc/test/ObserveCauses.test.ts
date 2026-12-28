/**
 * What a recording says caused a mark (`Observe.slice`), told edge by edge: the recordings are a few events written by
 * hand, so every cause can be read off them. Also the seed that drew a model, and the scopes a recording leaves open.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Order from "effect/Order"

/** Events in the order told, each filed under a span of the trace `t`, one a millisecond. */
const recording = (
  ...told: ReadonlyArray<readonly [span: string, event: Observe.Event]>
): ReadonlyArray<Observe.Entry> => Array.map(told, ([span, event], seq) => ({ seq, at: seq, trace: "t", span, event }))

/** The same, all in one span. */
const inOne = (...events: ReadonlyArray<Observe.Event>) => recording(...Array.map(events, (e) => ["d", e] as const))

const pass = (stage: string, n: number, ...ids: ReadonlyArray<string>): Observe.Event => ({
  _tag: "PassSnapshot",
  stage,
  pass: n,
  boxes: Array.map(ids, (id) => ({ id, x: 0, y: 0, w: 10, h: 5 }))
})

const rung = (n: number, outcome: "fits" | "over" | "chosen"): Observe.Event => ({
  _tag: "FitRung",
  rung: n,
  form: "wide",
  width: 100,
  outcome
})

const round = (n: number, value: number): Observe.Event => ({
  _tag: "EngineRound",
  engine: "stress",
  phase: "major",
  round: n,
  value
})

const wide = (unit: string, fields: Observe.Attrs): Observe.Event => ({ _tag: "WideEvent", unit, ok: true, fields })

/** A slice's edges as sentences, sorted: all of them, or those of one reason with the reason left out. */
const edges = (slice: Observe.CausalSlice, why?: string) => {
  const names = new Map(Array.map(slice.steps, (step) => [step.node, step.label] as const))
  return Array.sort(
    Array.flatMap(slice.edges, (e) => {
      const pair = `${names.get(e.from)} > ${names.get(e.to)}`
      return why === undefined ? [`${pair}: ${e.why}`] : e.why === why ? [pair] : []
    }),
    Order.String
  )
}

describe("the passes behind a mark", () => {
  it("a rung laid out the passes told before it, the chosen one also those told after", () => {
    const slice = Observe.slice(
      inOne(
        pass("layout", 0, "a"),
        rung(0, "over"),
        pass("layout", 1, "a"),
        rung(1, "chosen"),
        pass("layout", 2, "a"),
        wide("draw", { type: "toy" })
      ),
      "a"
    )
    expect(edges(slice)).toEqual([
      "draw toy > layout #0: drew",
      "draw toy > layout #1: drew",
      "draw toy > layout #2: drew",
      "draw toy > rung 0 wide @100 over: drew",
      "draw toy > rung 1 wide @100 chosen: drew",
      "layout #0 > a: placed at 0,0 10x5",
      "layout #0 > layout #1: refined by",
      "layout #1 > a: placed at 0,0 10x5",
      "layout #1 > layout #2: refined by",
      "layout #2 > a: placed at 0,0 10x5",
      "rung 0 wide @100 over > layout #0: laid out",
      "rung 1 wide @100 chosen > layout #1: laid out",
      "rung 1 wide @100 chosen > layout #2: laid out"
    ])
  })

  it("a rung told again has the passes it had, until the next ladder begins", () => {
    const slice = Observe.slice(
      inOne(
        pass("layout", 0, "a"),
        rung(0, "fits"),
        pass("layout", 1, "a"),
        rung(1, "over"),
        rung(0, "chosen"),
        // The next ladder: its rung 0 was never laid out.
        pass("layout", 2, "a"),
        rung(1, "fits"),
        rung(0, "chosen")
      ),
      "a"
    )
    expect(edges(slice, "laid out")).toEqual([
      "rung 0 wide @100 chosen > layout #0",
      "rung 0 wide @100 fits > layout #0",
      "rung 1 wide @100 fits > layout #2",
      "rung 1 wide @100 over > layout #1"
    ])
  })

  it("an engine's last round leads to the next pass, and to no pass after that", () => {
    const slice = Observe.slice(
      inOne(round(1, 4), round(2, 2.5), pass("layout", 0, "a"), pass("layout", 1, "a")),
      "a"
    )
    expect(edges(slice, "next round")).toEqual(["stress/major round 1 = 4 > stress/major round 2 = 2.5"])
    expect(edges(slice, "converged to")).toEqual(["stress/major round 2 = 2.5 > layout #0"])
  })

  it("a draw holds what its span told since the last draw: another unit's event ends none", () => {
    const slice = Observe.slice(
      inOne(
        pass("layout", 0, "a"),
        wide("check", {}),
        pass("layout", 1, "a"),
        wide("draw", { type: "toy" }),
        pass("layout", 0, "a"),
        wide("draw", { type: "next" })
      ),
      "a"
    )
    expect(edges(slice, "drew")).toEqual(["draw next > layout #0", "draw toy > layout #0", "draw toy > layout #1"])
    expect(edges(slice, "refined by")).toEqual(["layout #0 > layout #1"])
  })

  it("draws at once in spans of their own each hold their own, and one that told no pass holds none", () => {
    const told = recording(
      ["one", pass("first", 0, "a")],
      ["two", pass("second", 0, "b")],
      ["one", pass("first", 1, "a")],
      ["two", rung(0, "chosen")],
      ["none", wide("draw", { type: "nothing" })],
      ["one", wide("draw", { type: "one" })],
      ["two", wide("draw", { type: "two" })]
    )
    expect(edges(Observe.slice(told, "a"), "drew")).toEqual(["draw one > first #0", "draw one > first #1"])
    expect(edges(Observe.slice(told, "b"), "drew")).toEqual([
      "draw two > rung 0 wide @100 chosen",
      "draw two > second #0"
    ])
    expect(edges(Observe.slice(told, "b"), "laid out")).toEqual(["rung 0 wide @100 chosen > second #0"])
  })
})

describe("the parts, rules and caches behind a mark", () => {
  /** A slice's steps, the nearest first. */
  const steps = (slice: Observe.CausalSlice) => Array.map(slice.steps, (s) => `${s.depth} ${s.kind} ${s.label}`)

  it("a part is one part, by its key or by its pointer, and starts from itself and the marks it is drawn as", () => {
    const told = inOne(
      {
        _tag: "PassSnapshot",
        stage: "layout",
        pass: 0,
        boxes: [
          { id: "box", part: "nodes/a/b", x: 1.25, y: 2, w: 10, h: 5 },
          { id: "heading", part: "title", x: 0, y: 0, w: 10, h: 5 }
        ]
      },
      {
        _tag: "FitRung",
        rung: 0,
        form: "short",
        width: 100,
        outcome: "over",
        patch: [{ op: "replace", path: "/nodes/a~1b/label", value: "A" }]
      }
    )
    const whole = [
      "0 part /nodes/a~1b",
      "0 mark box",
      "1 part /nodes",
      "1 pass layout #0",
      "2 fit rung 0 short @100 over"
    ]
    expect(steps(Observe.slice(told, "nodes/a/b"))).toEqual(whole)
    expect(steps(Observe.slice(told, "/nodes/a~1b"))).toEqual(whole)
    expect(edges(Observe.slice(told, "nodes/a/b"))).toEqual([
      "/nodes > /nodes/a~1b: holds",
      "/nodes/a~1b > box: drawn as",
      "layout #0 > box: placed at 1.3,2 10x5",
      "rung 0 short @100 over > layout #0: laid out"
    ])
    // A key of one word, and a part no mark is drawn as.
    expect(Array.take(steps(Observe.slice(told, "title")), 2)).toEqual(["0 part /title", "0 mark heading"])
    expect(edges(Observe.slice(told, "/nodes/a~1b/label"))).toEqual([
      "/nodes > /nodes/a~1b: holds",
      "/nodes/a~1b > /nodes/a~1b/label: holds",
      "rung 0 short @100 over > /nodes/a~1b/label: restated (replace)"
    ])
  })

  it("a rule says all it did to the mark in one edge, and nothing when it missed", () => {
    const rule = (name: string, property: string, outcome: "applied" | "overridden" | "missed", by?: string) => ({
      _tag: "RuleEval" as const,
      rule: name,
      target: "a",
      property,
      outcome,
      ...(by === undefined ? {} : { by })
    })
    const told = inOne(
      rule("node", "fill", "applied"),
      rule("node", "stroke", "overridden", "accent"),
      rule("node", "fill", "applied"),
      rule("other", "fill", "missed")
    )
    expect(edges(Observe.slice(told, "a"))).toEqual(["node > a: fill applied; stroke overridden by accent"])
  })

  it("a cache, a detour and the way they served the mark", () => {
    const op = (op: "hit" | "clone" | "store" | "miss", key?: string): Observe.Event => ({
      _tag: "CacheOp",
      cache: op,
      op,
      ...(key === undefined ? {} : { key })
    })
    const detour = (tries: number, exhausted: boolean): Observe.Event => ({
      _tag: "DetourStep",
      edge: "a",
      tries,
      exhausted,
      obstacles: 1
    })
    const told = inOne(
      op("hit", "a"),
      op("clone", "a"),
      op("store", "a"),
      op("miss", "a"),
      op("hit"),
      detour(1, false),
      detour(9, true)
    )
    expect(edges(Observe.slice(told, "a"))).toEqual([
      "clone clone > a: reused",
      "detour a: 1 tries > a: routed",
      "detour a: 9 tries > a: routed (tries ran out)",
      "hit hit > a: reused",
      "miss miss > a: miss",
      "store store > a: store"
    ])
  })
})

describe("how much of it a slice shows", () => {
  const told = inOne(pass("layout", 0, "a"), rung(0, "chosen"), wide("draw", { type: "toy" }))

  it("the nearest causes first, the edges between those it shows, and a count of the rest", () => {
    const near = Observe.slice(told, "a", 2)
    expect(Array.map(near.steps, (s) => [s.label, s.depth])).toEqual([["a", 0], ["layout #0", 1]])
    expect(edges(near)).toEqual(["layout #0 > a: placed at 0,0 10x5"])
    expect(near.more).toBe(2)
    // At least the mark itself.
    expect(Array.map(Observe.slice(told, "a", 0).steps, (s) => s.label)).toEqual(["a"])
    expect(Observe.slice(told, "a", 0).more).toBe(3)
  })

  it("200 steps unless told", () => {
    const long = Observe.slice(inOne(...Array.makeBy(250, (i) => pass("layout", i, "a"))), "a")
    expect([long.steps.length, long.more]).toEqual([200, 51])
  })

  it("many slices of one recording are those made one by one", () => {
    const index = Observe.causalIndex(told)
    expect(Observe.slice(index, "a")).toEqual(Observe.slice(told, "a"))
    expect(Observe.slice(index, "a", 2)).toEqual(Observe.slice(told, "a", 2))
    expect(Observe.slice(index, "nobody")).toEqual({
      target: "nobody",
      found: false,
      steps: [],
      edges: [],
      more: 0,
      mermaid: "flowchart RL"
    })
  })

  it("as a Mermaid flowchart, one line a statement, whatever a name holds", () => {
    const named: Observe.Event = {
      _tag: "RuleEval",
      rule: "r",
      target: "say \"a|b\"\r\nagain",
      property: "fill",
      outcome: "applied"
    }
    expect(Observe.slice(inOne(named), "say \"a|b\"\r\nagain").mermaid).toBe(
      Array.join([
        "flowchart RL",
        "  n1[\"mark: say 'a#124;b' again\"]",
        "  n0[\"rule: r\"]",
        "  n0 -->|\"fill applied\"| n1"
      ], "\n")
    )
  })
})

describe("the seed a model was drawn from", () => {
  const span = (id: string, attrs: Observe.Attrs, parent?: string): Observe.SpanData => ({
    name: id,
    trace: "t",
    id,
    start: 0,
    ms: 1,
    ok: true,
    attrs,
    ...(parent === undefined ? {} : { parent })
  })
  const bundle = (
    spans: ReadonlyArray<Observe.SpanData>,
    entries: ReadonlyArray<Observe.Entry>,
    more?: Partial<Observe.TraceBundle>
  ): Observe.TraceBundle => ({ version: 1, service: "test", run: "r", started: 0, spans, entries, dropped: 0, ...more })
  /** What the slice of a mark says of the seed. */
  const seeds = (from: Observe.Recording, target = "a") =>
    Array.flatMap(Observe.slice(from, target).steps, (s) => (s.kind === "seed" ? [s.detail] : []))
  const drawn = recording(["draw", pass("layout", 0, "a")], ["draw", wide("draw", { type: "toy" })])

  it("is what the nearest span above its draw says, with the law and the type", () => {
    const law = { seed: 7, law: "keeps its order", type: "toy" }
    const under = (check: Observe.Attrs) => [span("law", law), span("check", check, "law"), span("draw", {}, "check")]
    expect(seeds(bundle(under({}), drawn))).toEqual([law])
    expect(seeds(bundle(under({ seed: 8 }), drawn))).toEqual([{ seed: 8 }])
    // A soak's own word for it comes first, and a seed may be text; a yes or no is none.
    expect(seeds(bundle(under({ "soak.seed": "s-1", seed: 8 }), drawn))).toEqual([{ seed: "s-1" }])
    expect(seeds(bundle(under({ seed: true }), drawn))).toEqual([law])
    expect(edges(Observe.slice(bundle(under({}), drawn), "a"), "seeded")).toEqual(["seed 7 > draw toy"])
  })

  it("is what a wide event filed in such a span says, before the span's own word", () => {
    const told = [...drawn, { seq: 2, at: 2, trace: "t", span: "check", event: wide("check", { seed: 5 }) }]
    expect(seeds(bundle([span("check", { seed: 9 }), span("draw", {}, "check")], told))).toEqual([{ seed: 5 }])
  })

  it("is read from the spans still open when a draw hung, for the passes it got to", () => {
    const hung = bundle([], recording(["draw", pass("layout", 0, "a")]), {
      breadcrumbs: [span("root", { seed: 6 }), span("draw", {}, "root")]
    })
    expect(edges(Observe.slice(hung, "a"), "seeded")).toEqual(["seed 6 > layout #0"])
  })

  it("is the next one its trace tells of where no span does, else the only one", () => {
    const told = (second: number) =>
      recording(
        ["one", pass("layout", 0, "a")],
        ["one", wide("draw", { type: "toy" })],
        ["check", wide("check", { seed: 1 })],
        ["two", pass("layout", 0, "b")],
        ["two", wide("draw", { type: "toy" })],
        ["check", wide("check", { seed: second })],
        ["three", pass("layout", 0, "c")],
        ["three", wide("draw", { type: "toy" })]
      )
    expect(Array.map(["a", "b", "c"], (id) => seeds(told(2), id))).toEqual([[{ seed: 1 }], [{ seed: 2 }], []])
    expect(seeds(told(1), "c")).toEqual([{ seed: 1 }])
  })

  it("is what the run says of itself when nothing else does", () => {
    const elsewhere = { seq: 2, at: 2, trace: "other", span: "check", event: wide("check", { seed: 5 }) }
    expect(seeds(bundle([], [...drawn, elsewhere], { meta: { seed: 4 } }))).toEqual([{ seed: 4 }])
    expect(seeds(bundle([], [...drawn, elsewhere]))).toEqual([])
    // Two spans that each name the other as parent: the way up ends.
    expect(seeds(bundle([span("draw", {}, "loop"), span("loop", {}, "draw")], drawn, { meta: { seed: 4 } })))
      .toEqual([{ seed: 4 }])
  })
})

describe("the scopes a recording leaves open", () => {
  /** A scope of one name, told open or closed at a time, with how long it says it was open. */
  const told = (...events: ReadonlyArray<readonly [at: number, op: "open" | "close", ms?: number, span?: string]>) =>
    Array.map(events, ([at, op, ms, span = "s"], seq): Observe.Entry => ({
      seq,
      at,
      trace: "t",
      span,
      event: { _tag: "ScopeEvent", scope: "render", op, ...(ms === undefined ? {} : { ms }) }
    }))
  /** When the scopes left open were opened. */
  const left = (entries: ReadonlyArray<Observe.Entry>) => Array.map(Observe.openScopes(entries), (s) => s.at)

  it("a close with no id is of the scope opened nearest the time it says, the latest of two as near", () => {
    const three = [[0, "open"], [10, "open"], [20, "open"]] as const
    expect(left(told(...three))).toEqual([0, 10, 20])
    expect(left(told(...three, [26, "close", 15]))).toEqual([0, 20])
    expect(left(told(...three, [30, "close", 30]))).toEqual([10, 20])
    expect(left(told(...three, [30, "close", 15]))).toEqual([0, 10])
    expect(left(told(...three, [30, "close", 25]))).toEqual([0, 20])
  })

  it("one that does not say is of the latest, and one of another span closes none here", () => {
    expect(left(told([0, "open"], [10, "open"], [20, "close"]))).toEqual([0])
    expect(left(told([0, "open"], [20, "close"]))).toEqual([])
    expect(left(told([0, "open"], [20, "close", 20, "other"]))).toEqual([0])
  })
})
