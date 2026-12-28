/**
 * How the manual engine's lines go round the parts in their way. Such a line leaves a part by one side, runs along a
 * lane 10 px past the parts (under 24 px of spacing between lines) and enters the other part by the same side. Every
 * part is 60 by 30 unless its case says otherwise, and pinned where its table says.
 */
import * as Layout from "@effect-diagram/layout/Layout"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Record from "effect/Record"
import * as String from "effect/String"
import { SPACING } from "./fixtures.ts"
import { bends, handles, labelOf, pins, type Places } from "./placing.ts"

type Size = readonly [width: number, height: number]

/** Parts pinned by a table, the lines `a-b` between them, and what a line or a part has of its own. */
const drawn = (at: Places, lines: ReadonlyArray<string>, more: {
  readonly sizes?: Readonly<Record<string, Size>>
  /** The size of every line's label. */
  readonly label?: Size
  readonly edge?: number
} = {}) => {
  const graph: Layout.Graph = {
    direction: "TB",
    nodes: Array.map(Record.keys(at), (id) => {
      const [width, height] = more.sizes?.[id] ?? [60, 30]
      return { id, width, height }
    }),
    edges: Array.map(lines, (id) => {
      const [from, to = ""] = String.split(id, "-")
      return {
        id,
        from,
        to,
        ...(more.label === undefined ? {} : { label: { width: more.label[0], height: more.label[1] } })
      }
    }),
    groups: [],
    rules: pins(at)
  }
  return Effect.map(Layout.manual.run(graph, { ...SPACING, edge: more.edge ?? SPACING.edge }), (placed) => ({
    /** A line's start, the two corners of its lane, before they are rounded, and its end; or just its two ends. */
    legs: (line: string) => {
      const at = bends(graph, placed, line)
      const [start = [], a = [], b = [], c = [], d = [], end = []] = at
      if (at.length !== 6) return at
      // The first leg runs across the page or down it, and the lane the other way.
      return start[1] === a[1] ? [start, [b[0], a[1]], [c[0], d[1]], end] : [start, [a[0], b[1]], [d[0], c[1]], end]
    },
    bends: (line: string) => bends(graph, placed, line),
    handles: (line: string) => handles(graph, placed, line),
    label: (line: string) => labelOf(graph, placed, line),
    size: [placed.width, placed.height]
  }))
}

/** a over m over b, in a column whose middle is at `x`. */
const column = (x: number): Places => ({ a: [x, 15], m: [x, 100], b: [x, 185] })
/** a, m and b in a row whose middle is at `y`. */
const row = (y: number): Places => ({ a: [30, y], m: [150, y], b: [270, y] })

describe("a line through a part goes round it", () => {
  type Case = readonly [
    name: string,
    at: Places,
    sizes: Readonly<Record<string, Size>>,
    legs: ReadonlyArray<ReadonlyArray<number>>
  ]
  const cases: ReadonlyArray<Case> = [
    // a's and b's left sides are at 70, their right sides at 130.
    ["on the left, of two ways as long", column(100), {}, [[70, 15], [60, 15], [60, 185], [70, 185]]],
    ["on the right where the left is off the page", column(35), {}, [[65, 15], [75, 15], [75, 185], [65, 185]]],
    // m is from 50 to 110: a lane on the left is at 40, 30 px from a, and one on the right 10 px from it.
    ["on the side where it sticks out least", { ...column(100), m: [80, 100] }, {}, [
      [130, 15],
      [140, 15],
      [140, 185],
      [130, 185]
    ]],
    // m is from 50 to 150 and n from 30 to 170: 20 is past both.
    ["and past every other on the lane", { ...column(100), n: [100, 200], b: [100, 300] }, {
      m: [100, 30],
      n: [140, 30]
    }, [
      [70, 15],
      [20, 15],
      [20, 300],
      [70, 300]
    ]],
    // On the right, with the left off the page: m reaches 85, and n 95.
    ["and past every other on the lane, to the right", { ...column(35), n: [35, 200], b: [35, 300] }, {
      m: [100, 30],
      n: [120, 30]
    }, [
      [65, 15],
      [105, 15],
      [105, 300],
      [65, 300]
    ]],
    ["over it, in a row", row(100), {}, [[30, 85], [30, 75], [270, 75], [270, 85]]],
    ["under it, in a row at the page's top", row(20), {}, [[30, 35], [30, 45], [270, 45], [270, 35]]],
    // Between a and b, one lower to the right, the ways are as long, but for the parts l and r on the upright lanes.
    [
      "over it, where the upright lanes are taken",
      { a: [100, 100], m: [200, 150], b: [300, 200], l: [60, 150], r: [340, 150] },
      { l: [40, 30], r: [40, 30] },
      [[100, 85], [100, 75], [300, 75], [300, 185]]
    ],
    ["by an upright lane, of two ways as long", { a: [100, 100], m: [200, 150], b: [300, 200] }, {}, [
      [70, 100],
      [60, 100],
      [60, 200],
      [270, 200]
    ]],
    // l, from 28 to 68 across and 40 to 60 down, is before the middle of a's left side, at 50; a line may touch it by
    // 2 px, so 58 is clear, and so is 42, as far: the lower is taken.
    [
      "from the nearest clear place of a side",
      { a: [100, 50], m: [100, 200], b: [100, 300], l: [48, 50] },
      { a: [60, 100], l: [40, 20] },
      [[70, 58], [60, 58], [60, 300], [70, 300]]
    ],
    // l covers all that a line may leave a's left side by, 35 px either way of its middle.
    [
      "on the other side, where a side has no clear place",
      { a: [100, 50], m: [100, 200], b: [100, 300], l: [48, 50] },
      { a: [60, 100], l: [40, 80] },
      [[130, 50], [140, 50], [140, 300], [130, 300]]
    ]
  ]
  for (const [name, at, sizes, legs] of cases) {
    it.effect(name, () =>
      Effect.gen(function*() {
        expect((yield* drawn(at, ["a-b"], { sizes })).legs("a-b")).toEqual(legs)
      }))
  }

  it.effect("the same way back", () =>
    Effect.gen(function*() {
      const back = yield* drawn(column(100), ["b-a"])
      expect(back.legs("b-a")).toEqual([[70, 185], [60, 185], [60, 15], [70, 15]])
    }))

  it.effect("as far out as half the spacing between lines, once that is more than 10 px", () =>
    Effect.gen(function*() {
      const at = column(100)
      expect((yield* drawn(at, ["a-b"], { edge: 20 })).legs("a-b")[1]).toEqual([60, 15])
      expect((yield* drawn(at, ["a-b"], { edge: 50 })).legs("a-b")[1]).toEqual([45, 15])
    }))

  it.effect("with corners as round as half its shorter leg, and 12 px at most", () =>
    Effect.gen(function*() {
      // A leg 10 px long, so a corner of 5; then legs of 50.
      expect((yield* drawn(column(100), ["a-b"])).bends("a-b")).toEqual([
        [70, 15],
        [65, 15],
        [60, 20],
        [60, 180],
        [65, 185],
        [70, 185]
      ])
      const far = yield* drawn({ ...column(100), m: [100, 100] }, ["a-b"], { sizes: { m: [140, 30] } })
      expect(far.bends("a-b")).toEqual([[70, 15], [32, 15], [20, 27], [20, 173], [32, 185], [70, 185]])
    }))
})

describe("a line that meets no part", () => {
  it.effect("keeps its curve, though it touches one by 2 px", () =>
    Effect.gen(function*() {
      // The line runs down at 100. m's left side is at 98, then at 97.
      const touched = yield* drawn({ ...column(100), m: [128, 100] }, ["a-b"])
      expect(touched.legs("a-b")).toEqual([[100, 30], [100, 170]])
      const through = yield* drawn({ ...column(100), m: [127, 100] }, ["a-b"])
      expect(through.legs("a-b")).toEqual([[70, 15], [60, 15], [60, 185], [70, 185]])
    }))

  it.effect("keeps its curve past a part beside it", () =>
    Effect.gen(function*() {
      const { bends: at } = yield* drawn({ ...column(100), m: [200, 100] }, ["a-b"])
      expect(at("a-b")).toEqual([[100, 30], [100, 170]])
    }))

  it.effect("keeps its loop, from a part to itself, under another part", () =>
    Effect.gen(function*() {
      // From a's right side, a quarter of its height above the middle, and back below it.
      const { handles: at } = yield* drawn({ a: [100, 100], m: [140, 100] }, ["a-a"])
      expect(at("a-a")).toEqual([[130, 92.5], [145, 85], [145, 115], [130, 107.5]])
    }))
})

describe("lines that go round the same parts", () => {
  // The left is off the page, so every lane is on the right, past 65.
  const at: Places = { a: [35, 15], m: [35, 100], b: [35, 185], n: [35, 270], c: [35, 355] }

  it.effect("run beside each other, the shorter one inside, and leave a side apart without crossing", () =>
    Effect.gen(function*() {
      const { legs } = yield* drawn(at, ["a-c", "a-b"])
      // Two legs on a side 30 px high are 16 px apart about its middle, the outer lane's above, as both run down.
      expect(legs("a-b")).toEqual([[65, 23], [75, 23], [75, 185], [65, 185]])
      expect(legs("a-c")).toEqual([[65, 7], [85, 7], [85, 355], [65, 355]])
    }))

  it.effect("enter a side apart without crossing", () =>
    Effect.gen(function*() {
      const { legs } = yield* drawn(at, ["a-c", "b-c"])
      // Both come from above, so the inner lane's leg is the upper one.
      expect(legs("b-c")).toEqual([[65, 185], [75, 185], [75, 347], [65, 347]])
      expect(legs("a-c")).toEqual([[65, 15], [85, 15], [85, 363], [65, 363]])
    }))

  it.effect("share one lane where one ends before the other starts", () =>
    Effect.gen(function*() {
      const { legs } = yield* drawn({ ...at, o: [35, 440], d: [35, 525] }, ["a-b", "n-d"])
      expect(Array.map([legs("a-b")[1], legs("n-d")[1]], (corner) => corner?.[0])).toEqual([75, 75])
    }))

  it.effect("go on the other side of the parts where that is nearer than past the first", () =>
    Effect.gen(function*() {
      const { legs } = yield* drawn(Record.map(at, ([, y]) => [100, y] as const), ["a-b", "a-c"])
      expect(legs("a-b")).toEqual([[70, 15], [60, 15], [60, 185], [70, 185]])
      expect(legs("a-c")).toEqual([[130, 15], [140, 15], [140, 355], [130, 355]])
    }))

  it.effect("leave a low side less apart, by no more than 0.6 of it", () =>
    Effect.gen(function*() {
      const { legs } = yield* drawn(at, ["a-c", "a-b"], { sizes: { a: [60, 20] } })
      // 12 px of 20.
      expect([legs("a-c")[0], legs("a-b")[0]]).toEqual([[65, 9], [65, 21]])
    }))

  it.effect("leave a side where both their legs are clear", () =>
    Effect.gen(function*() {
      // a, 60 by 100, has its middle at 50, so its legs would be at 42 and 58. l is before its right side from 52 to 64
      // down, and a line may touch it by 2 px: 58 is clear 4 px lower, at 62, and the leg at 42 moves with it.
      const high: Places = { a: [35, 50], m: [35, 200], b: [35, 285], n: [35, 370], c: [35, 455], l: [80, 58] }
      const { legs } = yield* drawn(high, ["a-c", "a-b"], { sizes: { a: [60, 100], l: [20, 12] } })
      expect([legs("a-c")[0], legs("a-b")[0]]).toEqual([[65, 46], [65, 62]])
    }))

  it.effect("leave a side where neither runs its lane over a part", () =>
    Effect.gen(function*() {
      // l keeps both legs out of 38 to 64 down: they are clear 20 px up, at 22 and 38, and 24 px down, at 66 and 82.
      // But u, from 24 to 34, is on the outer lane, which would run over it from 22.
      const high: Places = { a: [35, 50], m: [35, 200], b: [35, 285], n: [35, 370], c: [35, 455] }
      const sizes = { a: [60, 100], l: [6, 30], u: [10, 10] } as const
      const free = yield* drawn({ ...high, l: [69, 51] }, ["a-c", "a-b"], { sizes })
      expect([free.legs("a-c")[0], free.legs("a-b")[0]]).toEqual([[65, 22], [65, 38]])
      const { legs } = yield* drawn({ ...high, l: [69, 51], u: [85, 29] }, ["a-c", "a-b"], { sizes })
      expect([legs("a-c")[0], legs("a-b")[0]]).toEqual([[65, 66], [65, 82]])
    }))

  it.effect("leave a side by one place where there is no room for two", () =>
    Effect.gen(function*() {
      // Apart, they would leave a's 30 px at 7 and 23, or up to 7 px off; l keeps the lower one out of 18 to 28.
      const { legs } = yield* drawn({ ...at, l: [69, 23] }, ["a-c", "a-b"], { sizes: { l: [6, 14] } })
      expect([legs("a-c")[0], legs("a-b")[0]]).toEqual([[65, 15], [65, 15]])
    }))

  it.effect("leave a side one over the other, those that go up over those that go down, and none crosses another", () =>
    Effect.gen(function*() {
      const long: Places = {
        w: [35, 15],
        z: [35, 100],
        y: [35, 185],
        a: [35, 320],
        m: [35, 455],
        b: [35, 540],
        c: [35, 625]
      }
      const { legs } = yield* drawn(long, ["a-z", "a-w", "a-b", "a-c"], { sizes: { a: [60, 100] } })
      // The shorter ones are laid first: lanes at 75 and 85, then 95 and 105. Their legs are 16 px apart about 320, the
      // inner lane's outermost.
      expect(Array.map(["a-z", "a-w", "a-c", "a-b"], (line) => legs(line).slice(0, 2))).toEqual([
        [[65, 296], [75, 296]],
        [[65, 312], [95, 312]],
        [[65, 328], [105, 328]],
        [[65, 344], [85, 344]]
      ])
    }))

  it.effect("run beside each other from end to end, both ways between two parts", () =>
    Effect.gen(function*() {
      const { legs } = yield* drawn(at, ["a-b", "b-a"])
      expect(legs("a-b")).toEqual([[65, 23], [75, 23], [75, 177], [65, 177]])
      expect(legs("b-a")).toEqual([[65, 193], [85, 193], [85, 7], [65, 7]])
    }))
})

describe("a label on a line that goes round", () => {
  const label: Size = [40, 14]

  it.effect("is at the middle of its lane, where nothing is", () =>
    Effect.gen(function*() {
      // 7 px of label and 4 more over the row, whose top is at 85.
      const { label: at, legs } = yield* drawn(row(100), ["a-b"], { label })
      expect(legs("a-b")).toEqual([[30, 85], [30, 74], [270, 74], [270, 85]])
      expect(at("a-b")).toEqual([150, 74])
    }))

  it.effect("is at the nearest place of its lane clear of the parts", () =>
    Effect.gen(function*() {
      // On the lane at 60 it reaches to 80, over m, from 85 to 115: clear from 122 down, by steps of 4 from 100.
      const { label: at } = yield* drawn(column(100), ["a-b"], { label })
      expect(at("a-b")).toEqual([60, 124])
    }))

  it.effect("keeps the lane as far from the page's edge as half of it", () =>
    Effect.gen(function*() {
      // With a's left side at 25, a lane at 15 holds no label 40 px wide; the right one is at 95.
      const { legs: plain } = yield* drawn(column(55), ["a-b"])
      expect(plain("a-b")[1]).toEqual([15, 15])
      const { legs } = yield* drawn(column(55), ["a-b"], { label })
      expect(legs("a-b")[1]).toEqual([95, 15])
    }))

  // A row of four over a floor that no line can pass: both lines go over it.
  const over: Places = { a: [30, 100], m: [150, 100], b: [270, 100], c: [390, 100], floor: [210, 145] }
  const sizes = { floor: [480, 50] } as const

  it.effect("has a lane as far from the next one as it is high", () =>
    Effect.gen(function*() {
      const { label: at, legs } = yield* drawn(over, ["a-b", "a-c"], { label: [40, 30], sizes })
      // Half of 30 and 4 more: 85 - 19, and 19 px on. The legs at a's top are 16 px apart about 30.
      expect(legs("a-b")).toEqual([[38, 85], [38, 66], [270, 66], [270, 85]])
      expect(legs("a-c")).toEqual([[22, 85], [22, 47], [390, 47], [390, 85]])
      // Each at the middle of its lane: half way from 38 to 270, and from 22 to 390.
      expect([at("a-b"), at("a-c")]).toEqual([[154, 66], [206, 47]])
    }))

  it.effect("is clear of another label", () =>
    Effect.gen(function*() {
      const { label: at } = yield* drawn(over, ["a-b", "a-c"], { label: [120, 30], sizes })
      // a-b's is from 94 to 214: the middle of a-c's, 60 px from its ends, is at 274, 68 px to the right of 206.
      expect([at("a-b"), at("a-c")]).toEqual([[154, 66], [274, 47]])
    }))

  it.effect("is clear of the label of a line that goes straight", () =>
    Effect.gen(function*() {
      // c's line comes down to m's top, 85, from 45: its label, half way at 65, is from 58 to 72 down and from 130 to
      // 170 across. On a lane at 74, a-b's reaches up to 67, so its middle is 20 px past the other's end.
      const { label: at } = yield* drawn({ ...row(100), c: [150, 30] }, ["a-b", "c-m"], { label })
      expect(at("a-b")).toEqual([190, 74])
    }))

  // The line from a to b goes over m, at 174, and the one from c to d right of k, at 230: each crosses the other.
  const crossed: Places = { a: [30, 200], m: [150, 200], b: [270, 200], c: [190, 30], k: [190, 100], d: [190, 300] }

  it.effect("is clear of the lane of another line", () =>
    Effect.gen(function*() {
      const { label: at, legs } = yield* drawn(crossed, ["a-b", "c-d"], { label: [170, 14] })
      expect([legs("a-b")[1], legs("c-d")[1]]).toEqual([[30, 174], [230, 30]])
      // From 150 it moves left until its right end is short of 229: by 8 px, in steps of 4. The other, 7 px either way
      // of its middle, moves up from 165 until it is short of the first, whose top is at 167.
      expect([at("a-b"), at("c-d")]).toEqual([[142, 174], [230, 157]])
    }))

  it.effect("is over that lane where every place is, still clear of the parts and the labels", () =>
    Effect.gen(function*() {
      const { label: at } = yield* drawn(crossed, ["a-b", "c-d"], { label: [400, 14] })
      expect([at("a-b"), at("c-d")]).toEqual([[150, 174], [230, 157]])
    }))

  it.effect("is at the middle of its lane where a part is in every place", () =>
    Effect.gen(function*() {
      // 60 px high, it meets a down to 60, m from 55 to 145, and b from 140.
      const { label: at } = yield* drawn(column(100), ["a-b"], { label: [40, 60] })
      expect(at("a-b")).toEqual([60, 100])
    }))
})

describe("a line round a part among many", () => {
  /** Sixty more parts, far to the right, ten to a row. */
  const field: Places = Record.fromEntries(
    Array.map(Array.range(0, 59), (i) => [`f${i}`, [2000 + (i % 10) * 100, 100 + Math.floor(i / 10) * 100]] as const)
  )

  it.effect("goes as it would alone", () =>
    Effect.gen(function*() {
      const { legs } = yield* drawn({ ...column(100), ...field }, ["a-b"])
      expect(legs("a-b")).toEqual([[70, 15], [60, 15], [60, 185], [70, 185]])
    }))

  it.effect("goes as it would among the parts near it alone", () =>
    Effect.gen(function*() {
      // Twelve to a row, 100 px apart and 90 px down, each a little off its place and of a size of its own.
      const parts = Array.makeBy(120, (i) => {
        const across = i % 12
        const down = Math.floor(i / 12)
        const at = [100 + across * 100 + ((i * 37) % 40), 100 + down * 90 + ((i * 53) % 35)] as const
        const size: Size = [20 + ((i * 29) % 26), 15 + ((i * 17) % 31)]
        return { id: `p${i}`, across, down, at, size }
      })
      const among = (some: ReadonlyArray<(typeof parts)[number]>, line: string) =>
        Effect.map(
          drawn(Record.fromEntries(Array.map(some, ({ at, id }) => [id, at])), [line], {
            sizes: Record.fromEntries(Array.map(some, ({ id, size }) => [id, size]))
          }),
          ({ bends }) => bends(line)
        )
      let round = 0
      for (const { across, down, id } of Array.filter(parts, (p) => p.across < 10 && p.down < 9)) {
        const line = `${id}-p${(down + 1) * 12 + across + 2}`
        const near = Array.filter(
          parts,
          (p) => Math.abs(p.across - across - 1) < 4 && Math.abs(p.down - down - 0.5) < 3
        )
        const all = yield* among(parts, line)
        expect(all, line).toEqual(yield* among(near, line))
        if (all.length > 2) round++
      }
      // Some of the 90 lines do go round a part.
      expect(round).toBeGreaterThan(9)
    }))

  it.effect("finds a part larger than the others by far", () =>
    Effect.gen(function*() {
      // m is from 400 to 1600 across, and from 100 to 1300 down.
      const at: Places = { ...field, a: [1000, 15], m: [1000, 700], b: [1000, 1400] }
      const { legs } = yield* drawn(at, ["a-b"], { sizes: { m: [1200, 1200] } })
      expect(legs("a-b")).toEqual([[970, 15], [390, 15], [390, 1400], [970, 1400]])
    }))

  it.effect("finds a part half way along a long line across the page, and none beside it", () =>
    Effect.gen(function*() {
      // Down from a's foot, 100, 115, to b's top, 1100, 885, and through 600, 500, its middle.
      const at: Places = { ...field, a: [100, 100], b: [1100, 900] }
      const clear = yield* drawn({ ...at, m: [700, 400] }, ["a-b"])
      expect(clear.legs("a-b")).toEqual([[100, 115], [1100, 885]])
      const round = yield* drawn({ ...at, m: [600, 500] }, ["a-b"])
      expect(round.legs("a-b")).toEqual([[70, 100], [60, 100], [60, 900], [1070, 900]])
    }))
})

it.effect("the manual engine's drawing holds what is past its parts, a lane and a label too", () =>
  Effect.gen(function*() {
    // On the right of parts that end at 65 the lane is at 75; with a label of 40 px on it, its right side at 95.
    expect((yield* drawn(column(35), ["a-b"])).size).toEqual([75, 200])
    expect((yield* drawn(column(35), ["a-b"], { label: [40, 14] })).size).toEqual([95, 200])
  }))
