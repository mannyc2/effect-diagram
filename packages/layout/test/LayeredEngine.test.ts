/**
 * The layered engine: which rank each part takes, its order there, where that puts it, the lines and labels between, the
 * four directions, and what it keeps of the last scene.
 *
 * Parts are 60 by 20 unless a test says so, 20 px apart in a rank, and ranks 40: from one rank's middle to the next it
 * is 60 px, and from one part's to the next 80.
 */
import * as Layout from "@effect-diagram/layout/Layout"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Order from "effect/Order"
import * as Random from "effect/Random"
import * as Record from "effect/Record"
import {
  crossed,
  graph,
  labelAt,
  middles,
  type More,
  type Pair,
  places,
  placesFrom,
  points,
  ROUND,
  run,
  stops
} from "./smallGraphs.ts"

type By<A> = Record.ReadonlyRecord<string, A>

const { layered } = Layout
const down = (parts: string, lines = "", more: More = {}) => graph("TB", parts, lines, more)
const rank = (targets: ReadonlyArray<string>, rank: "same" | "first" | "last"): Layout.Rule => ({
  _tag: "Rank",
  targets,
  rank
})
const order = (targets: ReadonlyArray<string>, axis: "flow" | "across"): Layout.Rule => ({
  _tag: "Order",
  targets,
  axis
})

describe("the rank a part takes", () => {
  const cases: ReadonlyArray<readonly [string, Layout.Graph, By<number>]> = [
    ["one after another in a chain", down("a b c", "a>b b>c"), { a: 0, b: 1, c: 2 }],
    ["after the last of the parts before it", down("a b c d", "a>b b>c a>d c>d"), { a: 0, b: 1, c: 2, d: 3 }],
    ["just before what it leads to, with no line in", down("a b c x", "a>b b>c x>c"), { a: 0, b: 1, c: 2, x: 1 }],
    [
      "as near to what it leads to as it can be, with more lines out than in",
      down("a p q r y z m", "a>p p>q q>r r>y r>z a>m m>y m>z"),
      { a: 0, p: 1, q: 2, r: 3, y: 4, z: 4, m: 3 }
    ],
    ["as early as it can be, with as many lines out as in", down("a p q z m", "a>p p>q q>z a>m m>z"), {
      a: 0,
      p: 1,
      q: 2,
      z: 3,
      m: 1
    }],
    ["the first, with no line at all", down("a b c", "a>b"), { a: 0, b: 1, c: 0 }],
    ["one after another round a loop, whose last line runs back", down("a b c", "a>b b>c c>a"), { a: 0, b: 1, c: 2 }],
    ["from where a loop is entered", down("s a b c", "s>b a>b b>c c>a"), { s: 0, a: 3, b: 1, c: 2 }],
    ["one after the other, with a line each way", down("a b", "a>b b>a"), { a: 0, b: 1 }],
    [
      "in the order a rule asks for along the flow, with no lines",
      down("a b c", "", {
        rules: [order(["c", "a", "b"], "flow")]
      }),
      { a: 1, b: 2, c: 0 }
    ],
    [
      "after what a rule puts before it, and what follows it after that",
      down("a b c d", "a>b c>d", {
        rules: [order(["b", "c"], "flow")]
      }),
      { a: 0, b: 1, c: 2, d: 3 }
    ],
    [
      "the later one of those asked to share it, and what follows it after that",
      down("a b c d", "a>b c>d", {
        rules: [rank(["c", "b"], "same")]
      }),
      { a: 0, b: 1, c: 1, d: 2 }
    ],
    [
      "the one it shares with the part it is aligned with along the flow",
      down("a b c", "a>b b>c", {
        rules: [{ _tag: "Align", targets: ["a", "c"], axis: "x" }]
      }),
      { a: 0, b: 1, c: 2 }
    ],
    [
      "the first when asked, though what it leads to is further on",
      down("a b c x", "a>b b>c x>c", {
        rules: [rank(["x"], "first")]
      }),
      { a: 0, b: 1, c: 2, x: 0 }
    ],
    [
      "one of its own after all the others when asked last",
      down("a b c d", "a>b b>c a>d", {
        rules: [rank(["d"], "last")]
      }),
      { a: 0, b: 1, c: 2, d: 3 }
    ],
    [
      "the last it already has when it ends the longest chain",
      down("a b c", "a>b b>c", {
        rules: [rank(["c"], "last")]
      }),
      { a: 0, b: 1, c: 2 }
    ],
    ["a rank on, though the line to it asks for no gap", down("a b", "a>b", { minlen: { "a>b": 0 } }), { a: 0, b: 1 }],
    [
      "its own, asked first with a line that leads to it, or last with one that leads on",
      down("a b c d", "a>b b>c c>d", {
        rules: [rank(["c"], "first"), rank(["b"], "last")]
      }),
      { a: 0, b: 1, c: 2, d: 3 }
    ],
    [
      "the first and the last when two alone are asked for each",
      down("a b c", "", {
        rules: [rank(["b"], "first"), rank(["a"], "last")]
      }),
      { a: 1, b: 0, c: 0 }
    ]
  ]
  for (const [name, graph, want] of cases) {
    it.effect(`is ${name}`, () =>
      Effect.map(places(layered, graph), (at) => {
        expect(Record.map(at, ([, y]) => (y - 10) / 60)).toEqual(want)
      }))
  }

  it.effect("is further on by as many gaps as a line asks for, with nothing in the ranks between", () =>
    Effect.gen(function*() {
      // Three gaps of 40 between a's edge, at 20, and b's; the line is straight, with a stop at each.
      const far = down("a b", "a>b", { minlen: { "a>b": 3 } })
      const placed = yield* run(layered, far)
      expect(middles(far, placed)).toEqual({ a: [30, 10], b: [30, 150] })
      expect(stops(far, placed, "a>b")).toEqual([[30, 20], [30, 60], [30, 100], [30, 140]])
    }))
})

/** How many pairs of lines cross, all from one rank to the next, by the order of their ends. */
const crossings = (graph: Layout.Graph, at: By<Pair>): number => {
  const ends = Array.map(graph.edges, ({ from, to }) => {
    const [x0, y0] = at[from] ?? [NaN, NaN]
    const [x1, y1] = at[to] ?? [NaN, NaN]
    return { x0, y0, x1, y1 }
  })
  return Array.filter(
    Array.flatMap(ends, (p, i) => Array.map(Array.drop(ends, i + 1), (q) => ({ p, q }))),
    ({ p, q }) => p.y0 === q.y0 && p.y1 === q.y1 && (p.x0 - q.x0) * (p.x1 - q.x1) < 0
  ).length
}

describe("the order within a rank", () => {
  const ring = (n: number): Layout.Graph => {
    const at = Array.makeBy(n, (i) => i)
    return down(
      Array.join([...Array.map(at, (i) => `u${i}`), ...Array.map(at, (i) => `v${i}`)], " "),
      Array.join(Array.flatMap(at, (i) => [`u${i}>v${i}`, `u${i}>v${(i + 1) % n}`]), " ")
    )
  }
  const cases: ReadonlyArray<readonly [string, Layout.Graph, number]> = [
    ["none where two parts change places", down("a b c d", "a>d b>c"), 0],
    ["none where the lower parts sort by the upper ones", down("a b x y z", "a>x a>y b>x b>z"), 0],
    ["none where the upper parts sort by the lower ones", down("a b c x y", "a>x c>x b>y"), 0],
    [
      "none where a rank in the middle decides both others",
      down("a b c p q r x y z", "a>p b>q c>p p>z q>x r>y a>r"),
      0
    ],
    ["one between two parts and two they both lead to", down("a b x y", "a>x a>y b>x b>y"), 1],
    // A ring of 2n lines between two ranks crosses itself n - 1 times at the least.
    ["two in a ring of six lines", ring(3), 2],
    ["three in a ring of eight lines", ring(4), 3]
  ]
  for (const [name, graph, want] of cases) {
    it.effect(`leaves as few crossings as can be: ${name}`, () =>
      Effect.map(places(layered, graph), (at) => {
        expect(crossings(graph, at)).toBe(want)
      }))
  }

  it.effect("leaves no crossing in a rank of 300 parts, two to each of the rank below", () =>
    Effect.gen(function*() {
      // As they are written, the lines of the first 150 cross those of the last 150.
      const upper = Array.makeBy(300, (i) => i)
      const wide = down(
        Array.join([...Array.map(upper, (i) => `u${i}`), ...Array.makeBy(150, (i) => `v${i}`)], " "),
        Array.join(Array.map(upper, (i) => `u${i}>v${i % 150}`), " ")
      )
      expect(crossings(wide, yield* places(layered, wide))).toBe(0)
    }))

  it.effect("leaves no crossing in a wood of trees, in whatever order their parts are written", () =>
    Effect.gen(function*() {
      /** Trees of ten to thirty parts, each part after its parent, then all of them shuffled. */
      const wood = Effect.gen(function*() {
        const count = yield* Random.nextIntBetween(10, 30)
        const parents = yield* Effect.forEach(Array.range(1, count), (i) => Random.nextIntBetween(-1, i), {
          concurrency: 1
        })
        const lines = Array.flatMap(parents, (p, i) => (p < 0 ? [] : [`n${p}>n${i + 1}`]))
        const ids = yield* Random.shuffle(Array.map(Array.range(0, count), (i) => `n${i}`))
        return down(Array.join(ids, " "), Array.join(yield* Random.shuffle(lines), " "))
      })
      let lines = 0
      for (const seed of Array.range(1, 40)) {
        const trees = yield* Random.withSeed(wood, seed)
        lines += trees.edges.length
        expect(crossings(trees, yield* places(layered, trees)), `wood ${seed}`).toBe(0)
      }
      expect(lines).toBeGreaterThan(400)
    }))
})

describe("where a part is across its rank", () => {
  const cases: ReadonlyArray<readonly [string, Layout.Graph, By<Pair>]> = [
    ["a part midway over the two it leads to, which are a gap apart", down("a b c", "a>b a>c"), {
      a: [70, 10],
      b: [30, 70],
      c: [110, 70]
    }],
    ["a part midway under the two that lead to it", down("a b c", "a>c b>c"), {
      a: [30, 10],
      b: [110, 10],
      c: [70, 70]
    }],
    ["the middle one of three straight under the part they come from", down("a b c d", "a>b a>c a>d"), {
      a: [110, 10],
      b: [30, 70],
      c: [110, 70],
      d: [190, 70]
    }],
    [
      "parts of two widths a gap apart, and midway between their middles what leads to them",
      down("a b c", "a>b a>c", {
        sizes: { b: [100, 20] }
      }),
      { a: [100, 10], b: [50, 70], c: [150, 70] }
    ],
    ["a chain straight down the middle of its widest part", down("a b c", "a>b b>c", { sizes: { b: [100, 20] } }), {
      a: [50, 10],
      b: [50, 70],
      c: [50, 130]
    }],
    ["two chains beside each other, each straight", down("a b c d", "a>b c>d"), {
      a: [30, 10],
      b: [30, 70],
      c: [110, 10],
      d: [110, 70]
    }],
    // A part without a size, such as a junction, takes the room of a line: half of 20 and half of 10 from the next box.
    ["parts without a size as near as lines", down("a j k", "", { sizes: { j: [0, 0], k: [0, 0] } }), {
      a: [30, 10],
      j: [75, 10],
      k: [85, 10]
    }],
    [
      "parts of two heights in the middle of their rank, which is as high as the higher",
      down("a b c", "a>c", {
        sizes: { a: [60, 60] }
      }),
      { a: [30, 30], b: [110, 30], c: [30, 110] }
    ]
  ]
  for (const [name, graph, want] of cases) {
    it.effect(`puts ${name}`, () =>
      Effect.map(places(layered, graph), (got) => {
        expect(got).toEqual(want)
      }))
  }

  // b is 80 px left of c's middle, and c, 100 wide, is from 80 to 180.
  const lined: ReadonlyArray<readonly [string, "start" | "center" | "end" | undefined, number]> = [
    ["starts", "start", 110],
    ["middles", "center", 130],
    ["middles when it does not say", undefined, 130],
    ["ends", "end", 150]
  ]
  for (const [name, at, a] of lined) {
    it.effect(`lines parts of two ranks up by their ${name}`, () =>
      Effect.gen(function*() {
        const align: Layout.Rule = { _tag: "Align", targets: ["a", "c"], axis: "x", ...(at && { at }) }
        expect(yield* places(layered, down("a b c", "a>b a>c", { sizes: { c: [100, 20] }, rules: [align] })))
          .toEqual({ a: [a, 10], b: [30, 70], c: [130, 70] })
      }))
  }

  // a over b, and c over d 80 px to the right; e, under both, is midway, and stays where it is.
  const moved: ReadonlyArray<readonly [string, "start" | "center" | "end", By<number>]> = [
    ["the leftmost of them, by their starts", "start", { a: -40, b: -120, c: 40, d: -40, e: 0 }],
    ["the mean of them, by their middles", "center", { a: 0, b: -80, c: 80, d: 0, e: 0 }],
    ["the rightmost of them, by their ends", "end", { a: 40, b: -40, c: 120, d: 40, e: 0 }]
  ]
  for (const [name, at, want] of moved) {
    it.effect(`lines parts up on ${name}, and moves out of the way what is beside them`, () =>
      Effect.gen(function*() {
        const align: Layout.Rule = { _tag: "Align", targets: ["a", "d"], axis: "x", at }
        const got = yield* placesFrom(layered, down("a b c d e", "a>b c>d b>e d>e", { rules: [align] }), "e")
        expect(Record.map(got, ([x]) => x)).toEqual(want)
      }))
  }

  it.effect("puts a part where a pin asks, the next a gap past it, and what leads to both midway", () =>
    Effect.gen(function*() {
      const pin: Layout.Rule = { _tag: "Pin", part: "b", x: 200 }
      const got = yield* places(layered, down("a b c", "a>b a>c", { rules: [pin] }))
      expect(Record.map(got, ([x]) => Math.round(x))).toEqual({ a: 240, b: 200, c: 280 })
    }))

  it.effect("keeps a line past two ranks nearly straight: the part beside it gives way eight times as far", () =>
    Effect.gen(function*() {
      // b, 100 px wide, needs the line 65 px from its middle, and c only 45: 20 px more, of which b gives eight ninths.
      const past = down("a b c d", "a>b b>c c>d a>d", { sizes: { b: [100, 20] } })
      const placed = yield* run(layered, past)
      const at = middles(past, placed)
      const [, beside, , below] = Array.map(stops(past, placed, "a>d"), ([x]) => x)
      expect((at["c"]?.[0] ?? NaN) - (at["b"]?.[0] ?? NaN)).toBeCloseTo(160 / 9, 4)
      expect((beside ?? NaN) - (below ?? NaN)).toBeCloseTo(20 / 9, 4)
    }))
})

describe("the lines of the layered engine", () => {
  it.effect("leave and enter down the flow, bent by half the way, or by 12 px where that is more", () =>
    Effect.gen(function*() {
      const two = down("a b", "a>b")
      expect(points(two, yield* run(layered, two), "a>b")).toEqual([[30, 20], [30, 40], [30, 40], [30, 60]])
      expect(points(two, yield* run(layered, two, { ...ROUND, rank: 10 }), "a>b")).toEqual([[30, 20], [30, 32], [
        30,
        18
      ], [30, 30]])
    }))

  const spread: ReadonlyArray<readonly [string, number, ReadonlyArray<number>]> = [
    ["in the middle, one", 1, [0]],
    ["16 px apart, two", 2, [-8, 8]],
    ["16 px apart, three", 3, [-16, 0, 16]],
    // Three fifths of 60 are 36.
    ["over three fifths of the side, five", 5, [-18, -9, 0, 9, 18]]
  ]
  for (const [name, n, want] of spread) {
    it.effect(`leave a side ${name}, in the order of the parts they lead to`, () =>
      Effect.gen(function*() {
        const ids = Array.makeBy(n, (i) => `n${i}`)
        // Written from the last to the first, and put in order by a rule.
        const fan = down(
          Array.join(["a", ...ids], " "),
          Array.join(Array.map(Array.reverse(ids), (id) => `a>${id}`), " "),
          { rules: [order(ids, "across")] }
        )
        const placed = yield* run(layered, fan)
        const [ax] = middles(fan, placed)["a"] ?? [NaN]
        expect(Array.map(ids, (id) => (stops(fan, placed, `a>${id}`)[0]?.[0] ?? NaN) - ax)).toEqual(want)
      }))
  }

  it.effect("run side by side between the same two parts, one of them back up", () =>
    Effect.gen(function*() {
      const two = down("a b", "a>b b>a")
      const placed = yield* run(layered, two)
      expect([stops(two, placed, "a>b"), stops(two, placed, "b>a")]).toEqual([[[22, 20], [22, 60]], [[38, 60], [
        38,
        20
      ]]])
    }))

  it.effect("pass a part 15 px clear of it, straight through its rank", () =>
    Effect.gen(function*() {
      const past = down("a b c", "a>b b>c a>c")
      const placed = yield* run(layered, past)
      const at = middles(past, placed)
      const [start, top, bottom, end] = stops(past, placed, "a>c")
      const side = (at["b"]?.[0] ?? NaN) + 30 + 15
      expect([top, bottom]).toEqual([[side, 60], [side, 80]])
      // From a's bottom to c's top, beside the lines to and from b.
      expect([start, end]).toEqual([[(at["a"]?.[0] ?? NaN) + 8, 20], [(at["c"]?.[0] ?? NaN) + 8, 120]])
      expect(at["a"]?.[0]).toBe(at["c"]?.[0])
      // The line pulls twice as hard as the part: of the 45 px between them it gives 15, and b 30.
      expect((at["a"]?.[0] ?? NaN) - (at["b"]?.[0] ?? NaN)).toBeCloseTo(30, 6)
    }))

  it.effect("cross no part on their way, down three ranks or back up them", () =>
    Effect.gen(function*() {
      const past = down("a b c d e f", "a>b b>c c>d a>d a>e e>d a>f f>d d>a b>d a>c")
      const placed = yield* run(layered, past)
      expect(Array.map(past.edges, ({ id }) => [id, crossed(past, placed, id)])).toEqual(
        Array.map(past.edges, ({ id }) => [id, []])
      )
    }))

  it.effect("leave the right side for a line from a part to itself, and come back below", () =>
    Effect.gen(function*() {
      const loop = down("a b", "a>b a>a")
      const placed = yield* run(layered, loop)
      const [x, y] = middles(loop, placed)["a"] ?? [NaN, NaN]
      expect(stops(loop, placed, "a>a")).toEqual([[x + 30, y - 5], [x + 30, y + 5]])
      // The rest is as without it.
      expect(yield* placesFrom(layered, loop, "a")).toEqual({ a: [0, 0], b: [0, 60] })
    }))

  it.effect("are not there for a line to a part that is not", () =>
    Effect.gen(function*() {
      const odd = down("a b", "a>b a>nobody nobody>b")
      const placed = yield* run(layered, odd)
      expect(Array.map(placed.routes, (r) => r.length)).toEqual([8, 0, 0])
      expect(middles(odd, placed)).toEqual({ a: [30, 10], b: [30, 70] })
    }))

  /** A line's points, from the middle of a. */
  const fromA = (graph: Layout.Graph, id: string) =>
    Effect.map(run(layered, graph), (placed) => {
      const [x0, y0] = middles(graph, placed)["a"] ?? [NaN, NaN]
      return Array.map(points(graph, placed, id), ([x, y]): Pair => [x - x0, y - y0])
    })

  // b is 40 px left of a and c 40 px right of it, both a rank down. A handle goes straight out of its side, by half of
  // how far the other end is that way, or by 12 px.
  const sides: ReadonlyArray<readonly [string, "from" | "to", Layout.Side, ReadonlyArray<Pair>]> = [
    ["a>b", "from", "start", [[-30, 0], [-42, 0], [-40, 25], [-40, 50]]],
    ["a>c", "from", "end", [[30, 0], [42, 0], [40, 25], [40, 50]]],
    ["a>b", "from", "before", [[0, -10], [0, -40], [-40, 20], [-40, 50]]],
    ["a>b", "to", "start", [[-8, 10], [-8, 35], [-101, 60], [-70, 60]]],
    ["a>c", "to", "end", [[8, 10], [8, 35], [101, 60], [70, 60]]],
    ["a>b", "to", "after", [[-8, 10], [-8, 40], [-40, 100], [-40, 70]]]
  ]
  for (const [line, end, side, want] of sides) {
    it.effect(`go straight out of the side asked for: ${line} ${end === "from" ? "from" : "to"} the ${side}`, () =>
      Effect.gen(function*() {
        const rule: Layout.Rule = { _tag: "Port", lines: [line], end, side }
        expect(yield* fromA(down("a b c", "a>b a>c", { rules: [rule] }), line)).toEqual(want)
      }))
  }

  it.effect("run from their first part to their second also where they go up, by the sides asked for", () =>
    Effect.gen(function*() {
      const rule: Layout.Rule = { _tag: "Port", lines: ["b>a"], end: "both", side: "end" }
      expect(yield* fromA(down("a b", "a>b b>a", { rules: [rule] }), "b>a")).toEqual([[30, 60], [42, 60], [42, 0], [
        30,
        0
      ]])
    }))

  it.effect("are in order down a side by how far down they lead", () =>
    Effect.gen(function*() {
      const port = (line: string, end: "from" | "to"): Layout.Rule => ({
        _tag: "Port",
        lines: [line],
        end,
        side: "end"
      })
      // Three fifths of a side 20 high are 12 px: the line from above 6 px over the middle, the one down 6 px under it.
      const chain = down("s a b", "a>b s>a", { rules: [port("a>b", "from"), port("s>a", "to")] })
      expect([(yield* fromA(chain, "s>a")).at(-1), (yield* fromA(chain, "a>b"))[0]]).toEqual([[30, -6], [30, 6]])
    }))

  it.effect("end on the middle of the side a Port asks for, or down it by the order asked", () =>
    Effect.gen(function*() {
      const port = (lines: ReadonlyArray<string>, side: Layout.Side, order?: number): Layout.Rule => ({
        _tag: "Port",
        lines,
        end: "from",
        side,
        ...(order !== undefined && { order })
      })
      const fan = down("a b c", "a>b a>c")
      const starts = (rules: ReadonlyArray<Layout.Rule>) =>
        Effect.map(run(layered, { ...fan, rules }), (placed) => {
          const [x, y] = middles(fan, placed)["a"] ?? [NaN, NaN]
          return Array.map(["a>b", "a>c"], (id): Pair => {
            const [sx, sy] = stops(fan, placed, id)[0] ?? [NaN, NaN]
            return [sx - x, sy - y]
          })
        })
      expect(yield* starts([port(["a>b"], "start"), port(["a>c"], "end")])).toEqual([[-30, 0], [30, 0]])
      expect(yield* starts([port(["a>b"], "before")])).toEqual([[0, -10], [0, 10]])
      // Three fifths of a side 20 high are 12 px; down one 100 high they are 16 px apart, as along a top.
      const turned = [port(["a>b"], "end", 2), port(["a>c"], "end", 1)]
      expect(yield* starts(turned)).toEqual([[30, 6], [30, -6]])
      const high = down("a b c", "a>b a>c", { sizes: { a: [60, 100] }, rules: turned })
      expect([(yield* fromA(high, "a>b"))[0], (yield* fromA(high, "a>c"))[0]]).toEqual([[30, 8], [30, -8]])
    }))
})

describe("the labels of the layered engine", () => {
  const placedWith = (graph: Layout.Graph) =>
    Effect.map(
      run(layered, graph),
      (placed) => ({ at: middles(graph, placed), placed, label: (id: string) => labelAt(graph, placed, id) })
    )

  it.effect("each have half a rank before and after them, down the flow or along it", () =>
    Effect.gen(function*() {
      // Down: a to 20, the label from 40 to 54, b from 74. To the right: a to 60, the label from 80 to 120, b from 140.
      const labels: By<Pair> = { "a>b": [40, 14] }
      const tb = yield* placedWith(graph("TB", "a b", "a>b", { labels }))
      expect([tb.at, tb.label("a>b"), tb.placed.height]).toEqual([{ a: [30, 10], b: [30, 84] }, [30, 47], 94])
      const lr = yield* placedWith(graph("LR", "a b", "a>b", { labels }))
      expect([lr.at, lr.label("a>b"), lr.placed.width]).toEqual([{ a: [30, 10], b: [170, 10] }, [100, 10], 200])
    }))

  it.effect("sit half way down a line of more than one rank", () =>
    Effect.gen(function*() {
      const { at, label } = yield* placedWith(down("a b c", "a>b b>c a>c", { labels: { "a>c": [40, 14] } }))
      expect(label("a>c")[1]).toBe(at["b"]?.[1])
      // Beside b: half of each, half a gap and half a line's room.
      expect(label("a>c")[0] - (at["b"]?.[0] ?? NaN)).toBeCloseTo(30 + 20 + 10 + 5, 6)
      // Two gaps asked for, each of two halves of 20: a ends at 20, the label is from 60 to 74, and b starts at 114.
      const far = yield* placedWith(down("a b", "a>b", { labels: { "a>b": [40, 14] }, minlen: { "a>b": 2 } }))
      expect([far.at, far.label("a>b")]).toEqual([{ a: [30, 10], b: [30, 124] }, [30, 67]])
    }))

  it.effect("stand a line's room apart when two lines join the same two parts", () =>
    Effect.gen(function*() {
      const two: Layout.Graph = {
        ...down("a b"),
        edges: Array.map(["one", "two"], (id) => ({ id, from: "a", to: "b", label: { width: 40, height: 14 } }))
      }
      const { at, label } = yield* placedWith(two)
      expect([label("one"), label("two")]).toEqual([[20, 47], [70, 47]])
      expect(at).toEqual({ a: [45, 10], b: [45, 84] })
    }))

  it.effect("are placed for the lines that have one, and move no rank when they have no width", () =>
    Effect.gen(function*() {
      const some = yield* placedWith(down("a b c", "a>b a>c", { labels: { "a>b": [40, 14] } }))
      expect(some.label("a>c")).toEqual([NaN, NaN])
      const none = yield* placedWith(down("a b", "a>b", { labels: { "a>b": [0, 14] } }))
      expect([none.label("a>b"), none.at]).toEqual([[NaN, NaN], { a: [30, 10], b: [30, 70] }])
    }))
})

describe("the layered engine in the four directions", () => {
  /** A graph with something of everything: a loop, a line past others, two labels, a line to itself, a lone part. */
  const parts = "a b c d e z"
  const lines = "a>b b>c a>c c>d d>a a>e e>e b>e"
  const sizes: By<Pair> = { a: [60, 20], b: [100, 30], c: [60, 20], d: [40, 50], e: [60, 20], z: [0, 0] }
  const labels: By<Pair> = { "a>b": [50, 14], "a>c": [30, 10] }
  const rules = (across: "x" | "y"): ReadonlyArray<Layout.Rule> => [
    { _tag: "Port", lines: ["b>c"], end: "from", side: "end" },
    { _tag: "Port", lines: ["c>d"], end: "both", side: "start", order: 1 },
    { _tag: "Align", targets: ["a", "d"], axis: across, at: "end" }
  ]
  const swap = (by: By<Pair>): By<Pair> => Record.map(by, ([x, y]): Pair => [y, x])
  const upright = (direction: "TB" | "BT") => graph(direction, parts, lines, { sizes, labels, rules: rules("x") })
  const sideways = (direction: "LR" | "RL") =>
    graph(direction, parts, lines, { sizes: swap(sizes), labels: swap(labels), rules: rules("y") })

  /** Everything a placement says, each point through `turn`. */
  const said = (graph: Layout.Graph, placed: Layout.Placed, turn: (p: Pair) => Pair) => {
    const near = (p: Pair): Pair => {
      const [x, y] = turn(p)
      return [Number.round(x, 4) + 0, Number.round(y, 4) + 0]
    }
    return {
      parts: Record.map(middles(graph, placed), near),
      lines: Array.map(graph.edges, ({ id }) => [id, Array.map(points(graph, placed, id), near)]),
      labels: Array.map(["a>b", "a>c"], (id) => near(labelAt(graph, placed, id)))
    }
  }

  it.effect("draws LR as TB with down and across exchanged", () =>
    Effect.gen(function*() {
      const tb = upright("TB")
      const lr = sideways("LR")
      const down = yield* run(layered, tb)
      const right = yield* run(layered, lr)
      expect(said(lr, right, (p) => p)).toEqual(said(tb, down, ([x, y]) => [y, x]))
      expect([right.width, right.height]).toEqual([down.height, down.width])
    }))

  it.effect("draws BT as TB from the bottom up, and RL as LR from the right", () =>
    Effect.gen(function*() {
      const tb = upright("TB")
      const bt = upright("BT")
      const down = yield* run(layered, tb)
      const up = yield* run(layered, bt)
      expect(said(bt, up, (p) => p)).toEqual(said(tb, down, ([x, y]) => [x, down.height - y]))
      const lr = sideways("LR")
      const rl = sideways("RL")
      const right = yield* run(layered, lr)
      const left = yield* run(layered, rl)
      expect(said(rl, left, (p) => p)).toEqual(said(lr, right, ([x, y]) => [right.width - x, y]))
    }))

  // b is 60 by 20 and c 100 by 60: their rank is from 60 to 120 down the page, from 0 to 60 up it, from 100 to 200 to the
  // right and from 0 to 100 to the left. The middles of b and c along the flow:
  const lined: ReadonlyArray<readonly [string, Layout.Direction, "start" | "center" | "end", Pair]> = [
    ["tops, down the page", "TB", "start", [70, 90]],
    ["middles, down the page", "TB", "center", [90, 90]],
    ["bottoms, down the page", "TB", "end", [110, 90]],
    ["tops, up the page", "BT", "start", [10, 30]],
    ["middles, up the page", "BT", "center", [30, 30]],
    ["bottoms, up the page", "BT", "end", [50, 30]],
    ["left edges, to the right", "LR", "start", [130, 150]],
    ["middles, to the right", "LR", "center", [150, 150]],
    ["right edges, to the right", "LR", "end", [170, 150]],
    ["left edges, to the left", "RL", "start", [30, 50]],
    ["middles, to the left", "RL", "center", [50, 50]],
    ["right edges, to the left", "RL", "end", [70, 50]]
  ]
  for (const [name, direction, at, want] of lined) {
    it.effect(`lines two parts of a rank up by their ${name}`, () =>
      Effect.gen(function*() {
        const upright = direction === "TB" || direction === "BT"
        const align: Layout.Rule = { _tag: "Align", targets: ["b", "c"], axis: upright ? "y" : "x", at }
        const three = graph(direction, "a b c", "a>b a>c", { sizes: { c: [100, 60] }, rules: [align] })
        const got = yield* places(layered, three)
        expect(Array.map(["b", "c"], (id) => got[id]?.[upright ? 1 : 0])).toEqual(want)
      }))
  }

  it.effect("puts what follows a pinned part a rank past it, whichever way the flow goes", () =>
    Effect.gen(function*() {
      const pinned = (direction: Layout.Direction, pin: { readonly x?: number; readonly y?: number }) =>
        places(layered, graph(direction, "a b c", "a>b b>c", { rules: [{ _tag: "Pin", part: "b", ...pin }] }))
      expect(yield* pinned("TB", { y: 200 })).toEqual({ a: [30, 10], b: [30, 200], c: [30, 260] })
      expect(yield* pinned("LR", { x: 200 })).toEqual({ a: [30, 10], b: [200, 10], c: [300, 10] })
      // Up the page a pin is still in px from the top: c is a rank above b.
      const up = yield* pinned("BT", { y: 200 })
      expect((up["b"]?.[1] ?? NaN) - (up["c"]?.[1] ?? NaN)).toBe(60)
      expect(up["b"]?.[1]).toBe(200)
    }))

  it.effect("puts what follows a rank with two pinned parts past the further one", () =>
    Effect.gen(function*() {
      const rules: ReadonlyArray<Layout.Rule> = [
        { _tag: "Pin", part: "b", y: 200 },
        { _tag: "Pin", part: "c", y: 100 }
      ]
      const at = yield* places(layered, down("a b c d", "a>b a>c b>d c>d", { rules }))
      expect(Record.map(at, ([, y]) => y)).toEqual({ a: 10, b: 200, c: 100, d: 260 })
    }))
})

describe("a layered placement that starts from the last scene", () => {
  const xs = (at: By<Pair>) => Record.map(at, ([x]) => x)
  const across = (at: By<Pair>, ids: ReadonlyArray<string>) =>
    Array.sort(ids, Order.mapInput(Order.Number, (id: string) => at[id]?.[0] ?? NaN))

  it.effect("keeps every part where it was, though from nothing it would lie otherwise", () =>
    Effect.gen(function*() {
      const previous: By<Pair> = { a: [70, 10], b: [110, 70], c: [30, 70] }
      expect(yield* places(layered, down("a b c", "a>b a>c", { previous }))).toEqual(previous)
      expect(xs(yield* places(layered, down("a b c", "a>b a>c")))).toEqual({ a: 70, b: 30, c: 110 })
      // The same scene drawn elsewhere on the page.
      const moved = Record.map(previous, ([x, y]): Pair => [x + 500, y + 300])
      expect(yield* places(layered, down("a b c", "a>b a>c", { previous: moved }))).toEqual(previous)
      // To the right b and c are one over the other, 40 px apart, and ranks 100.
      const right = (more: More) => places(layered, graph("LR", "a b c", "a>b a>c", more))
      const turned: By<Pair> = { a: [30, 30], b: [130, 50], c: [130, 10] }
      expect(yield* right({ previous: turned })).toEqual(turned)
      expect(yield* right({})).toEqual({ a: [30, 30], b: [130, 10], c: [130, 50] })
    }))

  it.effect("keeps parts within 2 px of where they were when they were further apart than they need be", () =>
    Effect.gen(function*() {
      // A part's own last place pulls it 256 times as hard as a line does: c is 300 right of b, not 80.
      const previous: By<Pair> = { a: [70, 10], b: [30, 70], c: [330, 70] }
      const at = xs(yield* places(layered, down("a b c", "a>b a>c", { previous })))
      expect(Math.abs((at["c"] ?? NaN) - (at["b"] ?? NaN) - 300)).toBeLessThan(2)
      expect(Math.abs((at["a"] ?? NaN) - (at["b"] ?? NaN) - 40)).toBeLessThan(2)
    }))

  it.effect("puts a new part that no line joins at the free end of its rank", () =>
    Effect.gen(function*() {
      const previous: By<Pair> = { a: [30, 10], b: [110, 10] }
      expect(xs(yield* places(layered, down("n a b", "", { previous })))).toEqual({ a: 30, b: 110, n: 190 })
      expect(xs(yield* places(layered, down("n a b")))).toEqual({ n: 30, a: 110, b: 190 })
    }))

  it.effect("puts a new part, and a line past a rank, among the others by what they are joined to", () =>
    Effect.gen(function*() {
      // From nothing they are in the order written; the last scene had b and c the other way round, a between them.
      const previous: By<Pair> = { a: [70, 10], b: [110, 70], c: [30, 70] }
      const four = yield* places(layered, down("a b c d", "a>b a>c a>d", { previous }))
      expect(across(four, ["b", "c", "d"])).toEqual(["c", "d", "b"])
      const past = down("a b c x", "a>b b>c a>c a>x", {
        previous: { a: [100, 10], c: [100, 130], b: [170, 70], x: [30, 70] }
      })
      const placed = yield* run(layered, past)
      const at = xs(middles(past, placed))
      const line = stops(past, placed, "a>c")[1]?.[0] ?? NaN
      expect([(at["x"] ?? NaN) < line, line < (at["b"] ?? NaN)]).toEqual([true, true])
    }))

  it.effect("leads a line past a rank where it would cross it, straight from end to end of the last scene", () =>
    Effect.gen(function*() {
      // a was at 100 and c, two ranks down, at 400: half way down it is at 250, between p and q. Written q first.
      const past = down("r a q p c", "r>a a>q a>p p>c a>c", {
        previous: { r: [250, 10], a: [100, 70], p: [200, 130], q: [300, 130], c: [400, 190] }
      })
      const placed = yield* run(layered, past)
      const at = xs(middles(past, placed))
      const line = stops(past, placed, "a>c")[1]?.[0] ?? NaN
      expect([(at["p"] ?? NaN) < line, line < (at["q"] ?? NaN)]).toEqual([true, true])
    }))

  it.effect("gives an order up for one with fewer crossings", () =>
    Effect.gen(function*() {
      const previous: By<Pair> = { a: [30, 10], b: [110, 10], c: [110, 70], d: [30, 70] }
      const at = yield* places(layered, down("a b c d", "a>c b>d", { previous }))
      expect(across(at, ["a", "b"])).toEqual(["a", "b"])
      expect(across(at, ["c", "d"])).toEqual(["c", "d"])
    }))

  it.effect("starts from nothing when fewer than two parts were in it", () =>
    Effect.gen(function*() {
      expect(yield* places(layered, down("a b c", "a>b a>c", { previous: { c: [0, 0] } })))
        .toEqual(yield* places(layered, down("a b c", "a>b a>c")))
    }))
})

describe("Layout.leastWidth", () => {
  const least = (graph: Layout.Graph, engine = layered) => Layout.leastWidth(engine, graph, ROUND)
  const cases: ReadonlyArray<readonly [string, Layout.Graph, number]> = [
    ["the widest rank with its gaps, down the page", down("a b c d", "a>b a>c a>d", { sizes: { b: [100, 20] } }), 260],
    [
      "the widest part of each rank and the ranks between, to the right",
      graph("LR", "a b c d", "a>b a>c c>d", {
        sizes: { b: [100, 20] }
      }),
      300
    ],
    ["one part's width", down("a"), 60],
    ["nothing for no part", down(""), 0]
  ]
  for (const [name, graph, want] of cases) {
    it.effect(`is ${name}, which is what the placement takes`, () =>
      Effect.gen(function*() {
        expect(least(graph)).toBe(want)
        expect((yield* run(layered, graph)).width).toBe(want)
      }))
  }

  it.effect("is never more than the placement takes, with labels, parts without a size and lines past a rank", () =>
    Effect.gen(function*() {
      const labels: By<Pair> = { "a>b": [50, 14] }
      const sizes: By<Pair> = { z: [0, 0] }
      for (const direction of ["TB", "LR"] as const) {
        const all = graph(direction, "a b c d z y", "a>b b>c a>c c>d", { labels, sizes })
        const { width } = yield* run(layered, all)
        expect(least(all)).toBeGreaterThan(60)
        expect(least(all)).toBeLessThanOrEqual(width)
      }
    }))

  it("counts half ranks but not the labels in them, and a line's room beside a part without a size", () => {
    expect(least(graph("LR", "a b", "a>b", { labels: { "a>b": [40, 14] } }))).toBe(60 + 20 + 60)
    expect(least(down("a j k", "", { sizes: { j: [0, 0], k: [0, 0] } }))).toBe(60 + 10 + 10)
  })

  it("is the widest part alone where rules or another engine place them", () => {
    const wide: More = { sizes: { b: [100, 20] } }
    expect(least(down("a b c", "", { ...wide, rules: [rank(["a"], "last")] }))).toBe(100)
    expect(least(down("a b c", "", wide), Layout.grid)).toBe(100)
  })
})
