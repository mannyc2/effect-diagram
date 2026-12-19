import type * as Observe from "@effect-diagram/doc/Observe"
import { describe, expect, it } from "@effect/vitest"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Flame from "../../src/dev/flamegraph.ts"

const span = (
  name: string,
  id: string,
  start: number,
  ms: number,
  extra?: Partial<Observe.SpanData>
): Observe.SpanData => ({
  name,
  trace: "t",
  id,
  start,
  ms,
  ok: true,
  attrs: {},
  ...extra
})

/** Each node as `[name, total, self, count]`, depth first. */
const rows = (node: Flame.FlameNode): ReadonlyArray<readonly [string, number, number, number]> => [
  [node.name, node.total, node.self, node.count],
  ...Array.flatMap(node.children, rows)
]

/**
 * Two runs of `A`. The first, 0..100 ms, runs B (0..40) and C (50..90), and C runs D (60..70). The second,
 * 200..250, runs B (200..220). Merged: A totals 100 + 50 = 150 ms and its own time is (100 − 40 − 40) + (50 − 20) = 50.
 * B totals 40 + 20 = 60, all its own. C totals 40, 30 its own. D is 10.
 */
const spans = [
  span("A", "a1", 0, 100),
  span("B", "b1", 0, 40, { parent: "a1" }),
  span("C", "c1", 50, 40, { parent: "a1" }),
  span("D", "d1", 60, 10, { parent: "c1" }),
  span("A", "a2", 200, 50),
  span("B", "b2", 200, 20, { parent: "a2" })
]

describe("flamegraph", () => {
  it("merges same-name spans along each stack, totals summing the spans' times", () => {
    expect(rows(Flame.flamegraph(spans))).toEqual([
      ["all", 150, 0, 6],
      ["A", 150, 50, 2],
      ["B", 60, 60, 2],
      ["C", 40, 30, 1],
      ["D", 10, 10, 1]
    ])
  })

  it("counts the time children ran at once once, against their parent's own", () => {
    // X runs 10..60 and Y 40..90 inside P (0..100): together they cover 10..90, so P's own time is 20, not 100 − 100.
    const graph = Flame.flamegraph([
      span("P", "p", 0, 100),
      span("X", "x", 10, 50, { parent: "p" }),
      span("Y", "y", 40, 50, { parent: "p" })
    ])
    expect(rows(graph)[1]).toEqual(["P", 100, 20, 1])
  })

  it("makes a root of a span whose parent it does not hold, and survives a parent cycle", () => {
    const graph = Flame.flamegraph([
      span("orphan", "o", 0, 5, { parent: "elsewhere" }),
      span("x", "x", 0, 3, { parent: "y" }),
      span("y", "y", 0, 3, { parent: "x" })
    ])
    expect(graph.total).toBe(Number.sumAll(Array.map(graph.children, (c) => c.total)))
    expect(Number.sumAll(Array.map(rows(graph), (r) => r[3])) - graph.count).toBe(3)
    expect(Flame.flamegraph([])).toEqual({ name: "all", total: 0, self: 0, count: 0, children: [] })
  })

  it("counts a span of negative time, which a clock that stepped back records, as none", () => {
    // B (2 ms, −5 ms) totalled −5 under A and took the root down with it.
    expect(rows(Flame.flamegraph([span("A", "a", 0, 10), span("B", "b", 2, -5, { parent: "a" })]))).toEqual([
      ["all", 10, 0, 2],
      ["A", 10, 10, 1],
      ["B", 0, 0, 1]
    ])
  })

  const forest = Arbitrary.array(
    Arbitrary.all([
      Arbitrary.schema(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 30 }))),
      Arbitrary.schema(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 1000 }))),
      Arbitrary.schema(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 200 }))),
      Arbitrary.schema(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 3 })))
    ]),
    { maxLength: 30 }
  )

  it.effect("sums each node's spans: the root's total is the root spans' times, every span counted once", () =>
    Effect.gen(function*() {
      const result = yield* Arbitrary.checkEffect(forest, (specs) => {
        // Each span's parent is an earlier span, or none when the draw lands on itself.
        const made = Array.map(specs, ([up, start, ms, name], i) => {
          const parent = up % (i + 1)
          return span(`n${name}`, `s${i}`, start, ms, parent === i ? {} : { parent: `s${parent}` })
        })
        const graph = Flame.flamegraph(made)
        const roots = Array.filter(made, (s) => s.parent === undefined)
        const nodes = Array.drop(rows(graph), 1)
        const all = (f: (r: readonly [string, number, number, number]) => number) => Number.sumAll(Array.map(nodes, f))
        return graph.total === Number.sumAll(Array.map(roots, (s) => s.ms)) &&
          all((r) => r[1]) === Number.sumAll(Array.map(made, (s) => s.ms)) &&
          all((r) => r[3]) === made.length &&
          Array.every(nodes, (r) => Number.between(r[2], { minimum: 0, maximum: r[1] + 1e-9 }))
      }, { seed: 17, runs: 200 })
      expect(result._tag).toBe("Passed")
    }))
})

describe("folded", () => {
  it("writes one sorted line a stack in microseconds, its own time or its total", () => {
    expect(String.split(Flame.folded(spans), "\n")).toEqual(["A 50000", "A;B 60000", "A;C 30000", "A;C;D 10000"])
    expect(String.split(Flame.folded(spans, "inclusive"), "\n")).toEqual([
      "A 150000",
      "A;B 60000",
      "A;C 40000",
      "A;C;D 10000"
    ])
  })

  it("keeps a frame's name from splitting the stack, and leaves out what rounds to nothing", () => {
    const text = Flame.folded([
      span("a;b\nc", "x", 0, 2),
      span("tiny", "y", 0, 0.0001, { parent: "x" })
    ])
    expect(text).toBe("a,b c 2000")
  })
})

describe("criticalPath", () => {
  it("goes through a link from the span that caused another, across traces", () => {
    // A pointer batch (trace t1, 0..30, decoding 5..25) causes a render in trace t2 (35..80, painting 40..75). Walking
    // back from the latest end, 80: the render's own 75..80, the paint, the render's own 35..40, then the link back to
    // the batch at its end, 30: its own 25..30, the decode, its own 0..5. The wait 30..35 belongs to no span.
    const path = Flame.criticalPath([
      span("idle", "u", 0, 50, { trace: "t3" }),
      span("pointer", "p", 0, 30, { trace: "t1" }),
      span("decode", "q", 5, 20, { trace: "t1", parent: "p" }),
      span("render", "r", 35, 45, { trace: "t2", links: [{ trace: "t1", span: "p" }] }),
      span("paint", "s", 40, 35, { trace: "t2", parent: "r" })
    ])
    expect(path).toEqual({
      ms: 80,
      steps: [
        { id: "p", name: "pointer", start: 0, ms: 30, self: 10 },
        { id: "q", name: "decode", start: 5, ms: 20, self: 20 },
        { id: "r", name: "render", start: 35, ms: 45, self: 10 },
        { id: "s", name: "paint", start: 40, ms: 35, self: 35 }
      ]
    })
  })

  it("stays in the parent when a link points at the sibling before, so the parent's time between counts", () => {
    // R (0..70) runs T (10..45) and then L (50..60), and L links to T. The parent's timeline reaches T as well, and
    // so R keeps 45..50, which a jump along the link would have left out: R 0..10, 45..50 and 60..70.
    const path = Flame.criticalPath([
      span("R", "r", 0, 70),
      span("T", "t", 10, 35, { parent: "r" }),
      span("L", "l", 50, 10, { parent: "r", links: [{ trace: "t", span: "t" }] })
    ])
    expect(path.ms).toBe(70)
    expect(Array.map(path.steps, (s) => [s.id, s.self])).toEqual([["r", 25], ["t", 35], ["l", 10]])
  })

  it("follows the child that ends last when children run at once", () => {
    // A (0..90) and B (10..100) run at once under P (0..100): B ends last, so the path is P's 0..10 and B.
    const path = Flame.criticalPath([
      span("P", "p", 0, 100),
      span("A", "a", 0, 90, { parent: "p" }),
      span("B", "b", 10, 90, { parent: "p" })
    ])
    expect(Array.map(path.steps, (s) => [s.id, s.self])).toEqual([["p", 10], ["b", 90]])
    expect(Flame.criticalPath([])).toEqual({ ms: 0, steps: [] })
  })

  it("stays in the parent when the link's cause ended before the parent began", () => {
    // P (100..200) starts C at 150, and C links to L (0..50, another trace). L ended 50 ms before P began, so P's own
    // 100..150 held C up, not L: the path is P's 50 and C's 50, 100 ms. It jumped to L, 200 ms with a 50..100 gap.
    const path = Flame.criticalPath([
      span("P", "p", 100, 100),
      span("C", "c", 150, 50, { parent: "p", links: [{ trace: "u", span: "l" }] }),
      span("L", "l", 0, 50, { trace: "u" })
    ])
    expect(path).toEqual({
      ms: 100,
      steps: [
        { id: "p", name: "P", start: 100, ms: 100, self: 50 },
        { id: "c", name: "C", start: 150, ms: 50, self: 50 }
      ]
    })
  })
})

const frame = (functionName: string, url: string, lineNumber: number) => ({ functionName, url, lineNumber })

describe("stitchCpu", () => {
  // R runs 1000..1010 ms and S, inside it, 1002..1006.
  const stitched = [span("R", "r", 1000, 10), span("S", "s", 1002, 4, { parent: "r" })]
  // Samples at 0.5, 3, 4, 5 and 9 ms of the profile, each lasting until the next, the last until its end at 10 ms:
  // 2.5, 1, 1, 4 and 1 ms.
  const profile: Flame.CpuProfile = {
    nodes: [
      { id: 1, callFrame: frame("(root)", "", -1), children: [2, 3] },
      { id: 2, callFrame: frame("work", "file:///repo/src/a.js", 4) },
      { id: 3, callFrame: frame("helper", "file:///repo/src/b.js", 9) }
    ],
    startTime: 0,
    endTime: 10_000,
    samples: [2, 3, 3, 2, 2],
    timeDeltas: [500, 2500, 1000, 1000, 4000]
  }

  it("gives each sample to the innermost span open when it was taken, up to the span's end", () => {
    // Lined up with R's start: 1000.5 is R's (S has not begun), 1003, 1004 and 1005 are S's, and 1009 is R's again.
    // The sample at 1005 lasts 4 ms, but S ends at 1006: it counts 1 ms to S (it counted all 4), so S has 1 + 1 + 1.
    expect(Flame.stitchCpu(stitched, profile)).toEqual([
      { span: "r", name: "R", samples: 2, ms: 3.5, top: [{ fn: "work a.js:5", samples: 2 }] },
      {
        span: "s",
        name: "S",
        samples: 3,
        ms: 3,
        top: [{ fn: "helper b.js:10", samples: 2 }, { fn: "work a.js:5", samples: 1 }]
      }
    ])
  })

  it("places the profile by the offset asked, and leaves out samples outside every span", () => {
    // 6 ms later: samples at 1006.5 (work, 2.5 ms) and 1009 (helper, 1 ms) fall in R alone, as S ended at 1006, and
    // those at 1010, 1011 and 1015 in nothing, as R ended at 1010.
    expect(Flame.stitchCpu(stitched, profile, { offsetMs: 1006 })).toEqual([
      {
        span: "r",
        name: "R",
        samples: 2,
        ms: 3.5,
        top: [{ fn: "helper b.js:10", samples: 1 }, { fn: "work a.js:5", samples: 1 }]
      }
    ])
  })

  /** The profile on the profiler's own clock, 50 ms in, and a frame V8 knows no line of. */
  const later: Flame.CpuProfile = {
    ...profile,
    nodes: [...profile.nodes, { id: 4, callFrame: frame("eval", "file:///repo/src/c.js", -1) }],
    startTime: 50_000,
    endTime: 60_000,
    samples: [2, 3, 3, 4, 2]
  }

  it("places the profile by the clock anchor the bundle's meta holds", () => {
    // The run read 1003 ms on the spans' clock when the profiler's read 50 000 µs: the offset is 1003 − 50 = 953 ms.
    // The samples fall at 1003.5 (work, 2.5 ms, all in S, which ends at 1006), 1006 (helper, R's: S has ended),
    // 1007 (helper), 1008 (eval, 4 ms, of which R, ending at 1010, has 2) and 1012 (after R). eval's frame has no
    // line, so it is named by its file alone (it read `c.js:0`).
    const meta = { pid: 7, [Flame.CLOCK_WALL_MS]: 1003, [Flame.CLOCK_MONOTONIC_US]: 50_000 }
    expect(Flame.clockOffsetMs(meta)).toBe(953)
    expect(Flame.stitchCpu(stitched, later, { meta })).toEqual([
      {
        span: "r",
        name: "R",
        samples: 3,
        ms: 4,
        top: [{ fn: "helper b.js:10", samples: 2 }, { fn: "eval c.js", samples: 1 }]
      },
      { span: "s", name: "S", samples: 1, ms: 2.5, top: [{ fn: "work a.js:5", samples: 1 }] }
    ])
    // An offset given wins over the anchor.
    expect(Flame.stitchCpu(stitched, later, { meta, offsetMs: 1006 - 50 }))
      .toEqual(Flame.stitchCpu(stitched, profile, { offsetMs: 1006 }))
  })

  it("lines the profile up with the earliest span when the meta holds no anchor, or half of one", () => {
    const lined = Flame.stitchCpu(stitched, later)
    expect(Flame.stitchCpu(stitched, later, { meta: { pid: 7 } })).toEqual(lined)
    expect(Flame.stitchCpu(stitched, later, { meta: { [Flame.CLOCK_WALL_MS]: 1003 } })).toEqual(lined)
    expect(Flame.clockOffsetMs({ [Flame.CLOCK_WALL_MS]: "1003", [Flame.CLOCK_MONOTONIC_US]: 50_000 })).toBeUndefined()
    expect(Flame.clockOffsetMs(undefined)).toBeUndefined()
  })

  it("takes a profile that took no samples, and gives no rows", () => {
    // `samples` and `timeDeltas` left out, as a profile of nothing has them: reading their length threw.
    const empty: Flame.CpuProfile = { nodes: profile.nodes, startTime: 0, endTime: 0 }
    expect(Flame.stitchCpu(stitched, empty)).toEqual([])
  })
})

describe("heapTop", () => {
  it("ranks functions by their own bytes, a recursive one's subtree counted once", () => {
    const alloc = frame("alloc", "file:///repo/x.js", 0)
    const make = frame("make", "file:///repo/y.js", 2)
    const profile: Flame.HeapProfile = {
      head: {
        callFrame: frame("(root)", "", -1),
        selfSize: 0,
        children: [
          {
            callFrame: alloc,
            selfSize: 100,
            children: [
              { callFrame: alloc, selfSize: 50, children: [] },
              { callFrame: make, selfSize: 30, children: [] }
            ]
          },
          { callFrame: make, selfSize: 20, children: [] }
        ]
      }
    }
    // alloc: 100 + 50 of its own, and its outer call's subtree 180 in all. make: 30 + 20, each call outermost.
    expect(Flame.heapTop(profile)).toEqual([
      { fn: "alloc", url: "file:///repo/x.js", selfBytes: 150, totalBytes: 180 },
      { fn: "make", url: "file:///repo/y.js", selfBytes: 50, totalBytes: 50 }
    ])
    expect(Array.map(Flame.heapTop(profile, 1), (r) => r.fn)).toEqual(["alloc"])
  })
})

const node = (name: string, total: number, children: ReadonlyArray<Flame.FlameNode> = []): Flame.FlameNode => ({
  name,
  total,
  self: total - Number.sumAll(Array.map(children, (c) => c.total)),
  count: 1,
  children
})

describe("differential", () => {
  it("takes the union of stacks, with b's times and b − a as the delta", () => {
    const a = node("all", 100, [node("X", 60, [node("Y", 20)]), node("Z", 40)])
    const b = node("all", 130, [node("X", 90, [node("Y", 50)]), node("W", 40)])
    const diff = Flame.differential(a, b)
    const deltas = (n: Flame.FlameNode): ReadonlyArray<readonly [string, number, number | undefined]> => [
      [n.name, n.total, n.delta],
      ...Array.flatMap(n.children, deltas)
    ]
    expect(deltas(diff)).toEqual([
      ["all", 130, 30],
      ["X", 90, 30],
      ["Y", 50, 30],
      ["W", 40, 40],
      ["Z", 0, -40]
    ])
  })
})

describe("flameSvg", () => {
  it("draws a self-contained icicle, a tooltip on each bar, every name escaped", () => {
    const graph = Flame.flamegraph([...spans, span("<b>&\"x'", "e", 300, 30)])
    const svg = Flame.flameSvg(graph, { width: 600, title: "run <1>" })
    expect(String.startsWith(svg, "<svg xmlns=\"http://www.w3.org/2000/svg\" class=\"ed-flame\" width=\"600\"")).toBe(
      true
    )
    expect(String.endsWith(svg, "</svg>")).toBe(true)
    // The root, A, B, C, D and the escaped one: a bar and a tooltip each, and the background.
    expect(String.split(svg, "<title>").length - 1).toBe(6)
    expect(String.split(svg, "<rect").length - 1).toBe(7)
    expect(svg).toContain("&lt;b&gt;&amp;&quot;x&#39;")
    expect(svg).toContain("run &lt;1&gt;")
    expect(svg).not.toContain("<b>")
    expect(svg).not.toContain("<script")
    expect(String.split(svg, "http").length - 1).toBe(1)
    expect(Flame.flameSvg(graph, { width: 600, title: "run <1>" })).toBe(svg)
  })

  it("colours a differential red where b got slower and blue where it got faster", () => {
    const a = node("all", 100, [node("X", 60), node("Z", 40)])
    const b = node("all", 100, [node("X", 30), node("Z", 70)])
    const svg = Flame.flameSvg(Flame.differential(a, b), { differential: true })
    // Z grew by 30 and X shrank by 30, the greatest change either way: the deepest colours.
    expect(svg).toContain("fill=\"rgb(255,45,45)\"")
    expect(svg).toContain("fill=\"rgb(45,45,255)\"")
    expect(svg).toContain("+30 ms")
  })

  it("scales a differential's colours by the changes below the root, which sums them", () => {
    // X and Z each grew by 30, the root by 60. By the root's change they were half as deep, rgb(255,140,140).
    const a = node("all", 100, [node("X", 50), node("Z", 50)])
    const b = node("all", 160, [node("X", 80), node("Z", 80)])
    const svg = Flame.flameSvg(Flame.differential(a, b), { differential: true })
    expect(String.split(svg, "fill=\"rgb(255,45,45)\"").length - 1).toBe(3)
    expect(svg).not.toContain("rgb(255,140,140)")
  })

  it("scopes its stylesheet to its own class, so an inline SVG styles nothing else on the page", () => {
    const svg = Flame.flameSvg(Flame.flamegraph(spans), { title: "t" })
    const sheet = /<style>(.*)<\/style>/.exec(svg)?.[1] ?? ""
    const selectors = Array.map(
      Array.filter(String.split(sheet, "}"), (rule) => rule !== ""),
      (rule) => String.split(rule, "{")[0]
    )
    expect(selectors).toEqual([".ed-flame text", ".ed-flame .title", ".ed-flame rect"])
  })

  it("gives a child of no time, or less, no width and moves nothing along", () => {
    // "neg" (−50) came first and moved Y 290 px left of its parent, off the drawing.
    const svg = Flame.flameSvg(node("all", 100, [node("neg", -50), node("Y", 100)]), { width: 600 })
    expect(svg).not.toContain("x=\"-")
    expect(String.split(svg, "<rect x=\"10\" y=\"28\" width=\"580\"").length - 1).toBe(1)
    expect(svg).not.toContain("neg")
  })

  it("leaves out the characters XML does not allow", () => {
    // A name with a NUL, a bell, U+FFFE and a lone surrogate: an XML parser rejects the whole SVG for any of them.
    const svg = Flame.flameSvg(Flame.flamegraph([span("a\u0000b\u0007c\uFFFEd\uD800e", "x", 0, 10)]), { width: 600 })
    expect(svg).toContain("<text x=\"13\" y=\"41\">abcde</text>")
    expect(Array.filter(["\u0000", "\u0007", "\uFFFE", "\uD800"], (c) => String.includes(c)(svg))).toEqual([])
  })
})

describe("profiles as flame graphs of the spans (cpuFlame, stitchAlloc)", () => {
  const at = (id: string, name: string, start: number, ms: number, parent?: string): Observe.SpanData => ({
    name,
    trace: "t",
    id,
    start: 1000 + start,
    ms,
    ok: true,
    attrs: {},
    ...(parent === undefined ? {} : { parent })
  })
  /** A draw of 10 ms with a layout in its first 4, and a paint from 6 to 9. */
  const SPANS = [
    at("d", "effect-diagram/draw", 0, 10),
    at("l", "effect-diagram/layout", 0, 4, "d"),
    at("p", "effect-diagram/paint", 6, 3, "d")
  ]
  const frame = (functionName: string, url = "", lineNumber = 0) => ({ functionName, url, lineNumber })
  const pathsOf = (root: Flame.FlameNode, unit: Flame.Unit) => String.split(Flame.foldedFlame(root, { unit }), "\n")

  it("cpuFlame: each sample under its span's stack and its function, those in no span apart", () => {
    const profile: Flame.CpuProfile = {
      nodes: [{ id: 1, callFrame: frame("rank") }, { id: 2, callFrame: frame("fill") }],
      startTime: 0,
      endTime: 14_000,
      samples: [1, 1, 2, 2],
      timeDeltas: [0, 2000, 5000, 5000]
    }
    const root = Flame.cpuFlame(SPANS, profile, { offsetMs: 1000 })
    // The samples are at 0, 2, 7 and 12 ms; each lasts to the next or to its span's end.
    expect(pathsOf(root, "ms")).toEqual([
      "(outside spans);fill 2000",
      "effect-diagram/draw;effect-diagram/layout;rank 4000",
      "effect-diagram/draw;effect-diagram/paint;fill 2000"
    ])
    expect(root).toMatchObject({ total: 8, count: 4 })
  })

  it("a JSC profile's clock is not the anchor's: one the anchor puts outside every span is lined up by its start", () => {
    const profile = {
      nodes: [{ id: 1, callFrame: frame("rank") }],
      startTime: 5e11,
      endTime: 5e11 + 2000,
      samples: [1],
      timeDeltas: [0]
    }
    const meta = { [Flame.CLOCK_WALL_MS]: 1000, [Flame.CLOCK_MONOTONIC_US]: 10 }
    expect(Flame.stitchCpu(SPANS, { ...profile, engine: "jsc" }, { meta })).toMatchObject([{ span: "l", ms: 2 }])
    // V8's is the anchor's own clock: outside every span, it is in none.
    expect(Flame.stitchCpu(SPANS, profile, { meta })).toEqual([])
  })

  /** V8's tree: no times. `rank` is called by `layout`, `fill` by a file of `paint`'s, and a module loads `Look.ts`. */
  const HEAP: Flame.HeapProfile = {
    head: {
      callFrame: frame("(root)", "", -1),
      selfSize: 0,
      children: [
        {
          callFrame: frame("run", "/app/main.ts", 4),
          selfSize: 10,
          children: [
            {
              callFrame: frame("layout", "/app/other.ts", 8),
              selfSize: 100,
              children: [{ callFrame: frame("rank", "/app/rank.ts", 2), selfSize: 2000, children: [] }]
            },
            { callFrame: frame("draw", "/app/draw.ts", 2), selfSize: 30, children: [] }
          ]
        },
        {
          callFrame: frame("", "/repo/packages/layout/src/Layout.ts", 0),
          selfSize: 5,
          children: [{ callFrame: frame("table", "/repo/packages/layout/src/Layout.ts", 9), selfSize: 7, children: [] }]
        },
        { callFrame: frame("orders", "/repo/packages/layout/src/order.ts", 3), selfSize: 400, children: [] }
      ]
    }
  }

  it("stitchAlloc: V8's bytes by the functions on their stacks, a span's name or its part of the library", () => {
    const { attributed, by, bytes, root } = Flame.stitchAlloc(SPANS, HEAP)
    expect([by, bytes, attributed]).toEqual(["name", 2552, 2530])
    expect(pathsOf(root, "bytes")).toEqual([
      // A module's own body, and what it calls, load it: they are no span's.
      "(outside spans);(anonymous) Layout.ts:1 5",
      "(outside spans);run main.ts:5 10",
      "(outside spans);table Layout.ts:10 7",
      "effect-diagram/draw;draw draw.ts:3 30",
      "effect-diagram/draw;effect-diagram/layout;layout other.ts:9 100",
      "effect-diagram/draw;effect-diagram/layout;orders order.ts:4 400",
      "effect-diagram/draw;effect-diagram/layout;rank rank.ts:3 2000"
    ])
  })

  it("stitchAlloc: allocations with times each in the span open then", () => {
    const made = (ms: number, bytes: number) => ({ at: ms * 1000, bytes, callFrame: frame("make") })
    const { attributed, by, bytes, root } = Flame.stitchAlloc(
      SPANS,
      { head: HEAP.head, allocations: [made(12, 8), made(1, 64), made(7, 32), made(5, 16)] },
      { offsetMs: 1000 }
    )
    expect([by, bytes, attributed]).toEqual(["time", 120, 112])
    expect(pathsOf(root, "bytes")).toEqual([
      "(outside spans);make 8",
      "effect-diagram/draw;effect-diagram/layout;make 64",
      "effect-diagram/draw;effect-diagram/paint;make 32",
      "effect-diagram/draw;make 16"
    ])
  })

  it("a profile with nothing in it, and a run of no spans, draw an empty graph", () => {
    const empty = { head: { callFrame: frame("(root)"), selfSize: 0, children: [] } }
    expect(Flame.stitchAlloc(SPANS, empty)).toMatchObject({ bytes: 0, attributed: 0, root: { children: [] } })
    expect(Flame.stitchAlloc([], HEAP)).toMatchObject({ bytes: 2552, attributed: 0 })
  })

  it("flameSvg prints bytes in B, kB and MB where the graph counts them", () => {
    expect(Array.map([0, 999, 1500, 2_500_000, 3e9, -1500], (n) => Flame.amountText(n, "bytes"))).toEqual([
      "0 B",
      "999 B",
      "1.5 kB",
      "2.5 MB",
      "3 GB",
      "-1.5 kB"
    ])
    const svg = Flame.flameSvg(Flame.stitchAlloc(SPANS, HEAP).root, { unit: "bytes", counts: "sample", title: "Bytes" })
    expect(svg).toContain("2.55 kB (100%), self 0 B, 7 sample(s)")
    expect(svg).not.toMatch(/ ms\b/)
  })
})
