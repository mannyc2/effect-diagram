/**
 * Groups and lines once the levels of a graph are put together: a line from a part to one in a group runs between the
 * two parts, round what is in its way, one that ends at a group ends on its border, and an engine that lays no group
 * out has them boxed round their parts. Parts are 60 by 30, and each is where a table says.
 */
import * as Layout from "@effect-diagram/layout/Layout"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Order from "effect/Order"
import * as Record from "effect/Record"
import { edge, node, SPACING } from "./fixtures.ts"
import { bends, frames, handles, labelOf, middles, pins, placedBy, type Places, placing } from "./placing.ts"

type Group = Layout.Graph["groups"][number]

const graphOf = (
  nodes: Layout.Graph["nodes"],
  lines: ReadonlyArray<readonly [string, string]>,
  groups: ReadonlyArray<Partial<Group> & { readonly id: string }> = [{ id: "g" }],
  direction: Layout.Direction = "TB"
): Layout.Graph => ({
  direction,
  nodes,
  edges: Array.map(lines, ([from, to]) => edge(from, to)),
  groups: Array.map(groups, (g) => ({ padding: 16, ...g })),
  rules: []
})

/** Each level placed by a table, in the frame of the root's places; `more` is what the engine says of the level with lines. */
const drawn = (graph: Layout.Graph, at: Places, more: Partial<Layout.Placed> = {}) =>
  placing(at, {
    honors: ["Group", "Pin"],
    meta: { ownsRoutes: more.routes !== undefined },
    run: (level) => Effect.succeed(placedBy(at, level.edges.length === 0 ? {} : more)(level))
  }).run(graph, SPACING)

// x alone in g makes it 92 by 62, and has its middle where g has its own.
const one = [node("s"), node("x", "g")]

describe("a line from a part to one in a group", () => {
  const cases: ReadonlyArray<readonly [Layout.Direction, Places, ReadonlyArray<ReadonlyArray<number>>]> = [
    ["TB", { s: [100, 15], g: [200, 131] }, [[100, 30], [200, 116]]],
    ["BT", { s: [100, 300], g: [200, 131] }, [[100, 285], [200, 146]]],
    ["LR", { s: [30, 15], g: [200, 131] }, [[60, 15], [170, 131]]],
    ["RL", { s: [400, 15], g: [200, 131] }, [[370, 15], [230, 131]]]
  ]
  for (const [direction, at, ends] of cases) {
    it.effect(`runs along the flow, from side to side, in ${direction}`, () =>
      Effect.gen(function*() {
        const graph = graphOf(one, [["s", "x"]], undefined, direction)
        const placed = yield* drawn(graph, at)
        expect(bends(graph, placed, "sx")).toEqual(ends)
        // Square to both sides: each handle is level with its end across the flow.
        const across = direction === "TB" || direction === "BT" ? 0 : 1
        const [start, leaves, enters, last] = handles(graph, placed, "sx")
        expect([leaves?.[across], enters?.[across]]).toEqual([start?.[across], last?.[across]])
      }))
  }

  it.effect("runs between the sides that face each other, where neither is past the other along the flow", () =>
    Effect.gen(function*() {
      const graph = graphOf(one, [["s", "x"], ["x", "s"]])
      const beside = yield* drawn(graph, { s: [30, 131], g: [200, 131] })
      expect(bends(graph, beside, "sx")).toEqual([[60, 131], [170, 131]])
      expect(bends(graph, beside, "xs")).toEqual([[170, 131], [60, 131]])
      // One under the other, in a flow to the right.
      const right = graphOf(one, [["s", "x"], ["x", "s"]], undefined, "LR")
      const under = yield* drawn(right, { s: [200, 15], g: [220, 131] })
      expect(bends(right, under, "sx")).toEqual([[200, 30], [220, 116]])
      expect(bends(right, under, "xs")).toEqual([[220, 116], [200, 30]])
    }))

  it.effect("runs along the flow from where the one ends on, and not a pixel before", () =>
    Effect.gen(function*() {
      // s's foot is at 30, and x's top there, or 1 px over it; to the right they are 170 px apart, 110 of them between.
      const graph = graphOf(one, [["s", "x"]])
      const past = yield* drawn(graph, { s: [30, 15], g: [200, 45] })
      expect(bends(graph, past, "sx")).toEqual([[30, 30], [200, 30]])
      const before = yield* drawn(graph, { s: [30, 15], g: [200, 44] })
      expect(bends(graph, before, "sx")).toEqual([[60, 15], [170, 44]])
    }))

  it.effect("runs as the group round both runs", () =>
    Effect.gen(function*() {
      const graph: Layout.Graph = {
        ...graphOf([node("s", "o"), node("x", "g")], [["s", "x"]], [{ id: "o" }, { id: "g", parent: "o" }]),
        rules: [{ _tag: "Group", group: "o", direction: "LR" }]
      }
      // In o, from s's top left corner, 0, 0: g is from 154 to 246 and 100 to 162. Its 246 by 162, and 16 round them.
      const placed = yield* drawn(graph, { s: [30, 15], g: [200, 131], o: [139, 97] })
      expect(frames(graph, placed)).toEqual({ o: [0, 0, 278, 194], g: [170, 116, 92, 62] })
      expect(bends(graph, placed, "sx")).toEqual([[76, 31], [186, 147]])
    }))

  it.effect("goes round the caption of that group", () =>
    Effect.gen(function*() {
      // g is 92 by 62 and the caption's 18, from 154 to 246 and 100 to 180. Its caption, with a little room, is from 166
      // to 216 and 114 to 132: over x, whose middle is at 200, 149, and in the way from above.
      const captioned = (width: number) => graphOf(one, [["s", "x"]], [{ id: "g", label: { width, height: 14 } }])
      const at: Places = { s: [200, 15], g: [200, 140] }
      const placed = yield* drawn(captioned(40), at)
      const corners = [[170, 15], [160, 15], [160, 149], [170, 149]]
      const [start, a, b, c, d, end] = bends(captioned(40), placed, "sx")
      expect([start, [b?.[0], a?.[1]], [c?.[0], d?.[1]], end]).toEqual(corners)
      // One 26 px wide ends at 202, and a line may touch it by 2 px.
      expect(bends(captioned(26), yield* drawn(captioned(26), at), "sx")).toEqual([[200, 30], [200, 134]])
      expect(bends(captioned(27), yield* drawn(captioned(27), at), "sx")).toHaveLength(6)
    }))

  const between = graphOf([node("s"), node("m", "k"), node("x", "g")], [["s", "x"]], [{ id: "k" }, { id: "g" }])

  it.effect("goes round a whole group, where a part of it is in the way", () =>
    Effect.gen(function*() {
      // k, with m in it, is from 154 to 246 across: 144 is 10 px past it, and 254 as far on the other side.
      const placed = yield* drawn(between, { s: [200, 15], k: [200, 131], g: [200, 260] })
      const [start, , b, c, , end] = bends(between, placed, "sx")
      expect([start, b?.[0], c?.[0], end]).toEqual([[170, 15], 144, 144, [170, 260]])
    }))

  it.effect("goes round past the edge of the page, which moves to hold it", () =>
    Effect.gen(function*() {
      // k is from 0 to 92 across, so the lane to its left is at -10: all is 10 px further right for it.
      const placed = yield* placing({ s: [46, 15], k: [46, 131], g: [46, 260] }).run(between, SPACING)
      const [start, , b, c, , end] = bends(between, placed, "sx")
      expect([start, b?.[0], c?.[0], end]).toEqual([[26, 15], 0, 0, [26, 260]])
      expect(middles(between, placed)["s"]).toEqual([56, 15])
      expect([placed.width, placed.height]).toEqual([102, 291])
    }))

  it.effect("crosses a group's border where no part of it is in the way", () =>
    Effect.gen(function*() {
      // At 240 it is inside k, whose m ends at 230.
      const placed = yield* drawn(between, { s: [240, 15], k: [200, 131], g: [240, 260] })
      expect(bends(between, placed, "sx")).toEqual([[240, 30], [240, 245]])
    }))

  it.effect("has the label that its engine placed at its own middle, and none where the engine placed none", () =>
    Effect.gen(function*() {
      const labels = Float64Array.of(1, 1)
      const straight = yield* drawn(between, { s: [240, 15], k: [200, 131], g: [240, 260] }, { labels })
      // Half way from 30 to 245.
      expect(labelOf(between, straight, "sx")).toEqual([240, 137.5])
      const round = yield* drawn(between, { s: [200, 15], k: [200, 131], g: [200, 260] }, { labels })
      // On its lane, half way from 15 to 260.
      expect(labelOf(between, round, "sx")).toEqual([144, 137.5])
      const none = yield* drawn(between, { s: [200, 15], k: [200, 131], g: [200, 260] })
      expect(labelOf(between, none, "sx")).toEqual([NaN, NaN])
    }))
})

describe("a line between a part and the group round it", () => {
  // x over y, 30 px between them, so g is 92 by 122: from 154 to 246 and 139 to 261 with its middle at 200, 200.
  const two = [node("x", "g"), node("y", "g")]
  const at: Places = { x: [30, 15], y: [30, 75], g: [200, 200] }

  it.effect("goes straight to the nearest border, and from it", () =>
    Effect.gen(function*() {
      const graph = graphOf(two, [["x", "g"], ["y", "g"], ["g", "x"]])
      const placed = yield* drawn(graph, at)
      expect(bends(graph, placed, "xg")).toEqual([[200, 155], [200, 139]])
      expect(bends(graph, placed, "yg")).toEqual([[200, 245], [200, 261]])
      expect(bends(graph, placed, "gx")).toEqual([[200, 139], [200, 155]])
    }))

  it.effect("goes to a side when the caption makes the way up longer", () =>
    Effect.gen(function*() {
      const graph = graphOf(two, [["x", "g"]], [{ id: "g", label: { width: 40, height: 14 } }])
      const placed = yield* drawn(graph, { ...at, g: [200, 209] })
      expect(bends(graph, placed, "xg")).toEqual([[230, 188], [246, 188]])
    }))

  it.effect("passes no other part, if there is a way", () =>
    Effect.gen(function*() {
      // From x to the right it is 36 px, through p, and each other way 216 px: down is the first of those.
      const small = { ...node("p", "g"), width: 10, height: 10 }
      const graph = graphOf([node("x", "g"), small, node("u", "g"), node("v", "g")], [["x", "g"]])
      const placed = yield* drawn(graph, { x: [30, 100], p: [75, 100], u: [-170, 300], v: [-170, -100], g: [156, 231] })
      expect(frames(graph, placed)).toEqual({ g: [0, 0, 312, 462] })
      expect(bends(graph, placed, "xg")).toEqual([[246, 246], [246, 462]])
    }))

  it.effect("passes no other group, if there is a way", () =>
    Effect.gen(function*() {
      // As above, with h, 42 px square, 4 px to the right of x, and its part q under the way out.
      const graph = graphOf(
        [node("x", "g"), { ...node("q", "h"), width: 10, height: 10 }, node("u", "g"), node("v", "g")],
        [["x", "g"]],
        [{ id: "g" }, { id: "h", parent: "g" }]
      )
      const at: Places = { x: [30, 100], h: [85, 115], u: [-170, 300], v: [-170, -100], g: [169, 231] }
      const placed = yield* drawn(graph, at)
      expect(frames(graph, placed)).toEqual({ g: [0, 0, 338, 462], h: [280, 225, 42, 42] })
      expect(bends(graph, placed, "xg")).toEqual([[246, 246], [246, 462]])
    }))

  it.effect("goes the shortest way where a part is in every one", () =>
    Effect.gen(function*() {
      const small = (id: string) => ({ ...node(id, "g"), width: 10, height: 10 })
      const graph = graphOf([node("x", "g"), small("l"), small("r"), small("o"), small("u")], [["x", "g"]])
      // Up it is 5 px to o, the 10 of o and the padding, 31 in all; the other ways are 36 px.
      const placed = yield* drawn(graph, {
        x: [30, 15],
        l: [-15, 15],
        r: [75, 15],
        o: [30, -10],
        u: [30, 45],
        g: [66, 48.5]
      })
      expect(bends(graph, placed, "xg")).toEqual([[66, 31], [66, 0]])
    }))

  it.effect("runs so between a part and a group round the group it is in", () =>
    Effect.gen(function*() {
      const graph = graphOf([node("x", "h")], [["x", "g"]], [{ id: "g" }, { id: "h", parent: "g", padding: 8 }])
      // 8 and 16 px from x on every side, down first.
      const placed = yield* drawn(graph, { g: [100, 100] })
      expect(bends(graph, placed, "xg")).toEqual([[100, 115], [100, 139]])
    }))
})

describe("a line whose end is a group", () => {
  // g, 92 by 62, is from 154 to 246 and 100 to 162.
  const at: Places = { s: [200, 15], g: [200, 131] }
  const to = graphOf(one, [["s", "g"]])
  const from = graphOf(one, [["g", "s"]])
  const ended = (graph: Layout.Graph, line: string, route: ReadonlyArray<number>) =>
    Effect.map(
      drawn(graph, at, { routes: [Float64Array.from(route)] }),
      (placed) => handles(graph, placed, line)
    )

  it.effect("is carried on to its border when it stops short, by half the gap at a time", () =>
    Effect.gen(function*() {
      // 40 px short.
      expect(yield* ended(to, "sg", [200, 30, 200, 40, 200, 50, 200, 60])).toEqual([
        ...[[200, 30], [200, 40], [200, 50], [200, 60]],
        ...[[200, 80], [200, 80], [200, 100]]
      ])
      expect(yield* ended(from, "gs", [200, 60, 200, 50, 200, 40, 200, 30])).toEqual([
        ...[[200, 100], [200, 80], [200, 80]],
        ...[[200, 60], [200, 50], [200, 40], [200, 30]]
      ])
    }))

  it.effect("leaves its own end as it ran, and meets the border square, its handles 10 px at least", () =>
    Effect.gen(function*() {
      // It ran down to 124, 131, which is 30 px left of g; then to 144, 131, 10 px left of it.
      expect((yield* ended(to, "sg", [124, 30, 124, 60, 124, 111, 124, 131])).slice(4)).toEqual([
        [124, 146],
        [139, 131],
        [154, 131]
      ])
      expect((yield* ended(to, "sg", [144, 30, 144, 60, 144, 111, 144, 131])).slice(4)).toEqual([
        [144, 141],
        [144, 131],
        [154, 131]
      ])
    }))

  it.effect("is carried on where it stops short in line with one of its sides", () =>
    Effect.gen(function*() {
      // 50 px over g, by its left side and its right; then 30 px left of it, by its top and its foot.
      const cases: ReadonlyArray<readonly [x: number, y: number, side: ReadonlyArray<number>]> = [
        [154, 50, [200, 100]],
        [246, 50, [200, 100]],
        [124, 100, [154, 131]],
        [124, 162, [154, 131]]
      ]
      for (const [x, y, side] of cases) {
        const forth = yield* ended(to, "sg", [200, 30, 200, 40, x, y, x, y])
        expect([forth[3], forth.at(-1)]).toEqual([[x, y], side])
        const back = yield* ended(from, "gs", [x, y, x, y, 200, 40, 200, 30])
        expect([back[0], back[3]]).toEqual([side, [x, y]])
      }
    }))

  it.effect("goes straight to the middle of the side it comes to when it ends inside, from its last curve on", () =>
    Effect.gen(function*() {
      // From 170, 55 to 200, 100, in thirds.
      expect(yield* ended(to, "sg", [200, 30, 200, 40, 170, 50, 170, 55, 170, 60, 190, 90, 190, 120])).toEqual([
        ...[[200, 30], [200, 40], [170, 50], [170, 55]],
        ...[[180, 70], [190, 85], [200, 100]]
      ])
      expect(yield* ended(from, "gs", [190, 120, 190, 90, 170, 60, 170, 55, 170, 50, 200, 40, 200, 30])).toEqual([
        ...[[200, 100], [190, 85], [180, 70], [170, 55]],
        ...[[170, 50], [200, 40], [200, 30]]
      ])
      // The same from any place inside: here 1 px from g's right side, or its foot.
      for (const [x, y] of [[245, 110], [160, 161]] as const) {
        const [start, , , end] = yield* ended(to, "sg", [200, 30, 200, 40, x, y, x, y])
        expect([start, end]).toEqual([[200, 30], [200, 100]])
      }
    }))

  it.effect("stays as it is on the border, or within 0.75 px of it", () =>
    Effect.gen(function*() {
      for (const y of [100, 99.4, 100.4]) {
        expect(yield* ended(to, "sg", [200, 30, 200, 40, 200, 50, 200, y])).toEqual([
          [200, 30],
          [200, 40],
          [200, 50],
          [200, y]
        ])
      }
    }))
})

describe("many groups and lines at once", () => {
  // h, with y in it, is in g under x; s, k with z in it, and a group of nothing are beside g.
  const nodes = [node("s"), node("x", "g"), node("y", "h"), node("z", "k")]
  const groups = [
    { id: "g" },
    { id: "h", parent: "g", padding: 8, label: { width: 40, height: 14 } },
    { id: "k", padding: 20 },
    { id: "none", padding: 5 }
  ]
  const lines = [["s", "x"], ["s", "k"], ["y", "z"], ["x", "h"], ["x", "g"], ["h", "k"]] as const
  const at: Places = { s: [-300, 40], x: [30, 15], h: [40, 120], g: [0, 0], k: [300, 120], none: [0, 400] }

  /** The whole, with a label on each line: the engine puts that of the nth by its id at 7n, 5n in the line's level. */
  const whole = (list: typeof groups, edges: ReadonlyArray<readonly [string, string]>) => {
    const labelled = Array.map(graphOf(nodes, edges).edges, (e) => ({ ...e, label: { width: 10, height: 6 } }))
    const graph: Layout.Graph = { ...graphOf(nodes, edges, list), edges: labelled }
    const place = Array.sort(Array.map(lines, ([from, to]) => from + to), Order.String)
    const engine = placing(at, {
      run: (level) =>
        Effect.succeed(
          placedBy(at, {
            labels: Float64Array.from(Array.flatMap(level.edges, ({ id }) => {
              const n = place.indexOf(id) + 1
              return [n * 7, n * 5]
            }))
          })(level)
        )
    })
    return Effect.map(engine.run(graph, SPACING), (placed) => ({
      frames: frames(graph, placed),
      middles: middles(graph, placed),
      size: [placed.width, placed.height],
      lines: Record.fromEntries(Array.map(place, (id) => [id, handles(graph, placed, id)])),
      labels: Record.fromEntries(Array.map(place, (id) => [id, labelOf(graph, placed, id)]))
    }))
  }

  it.effect("are each at their own place", () =>
    Effect.gen(function*() {
      const { frames, labels, lines: ways, middles, size } = yield* whole(groups, lines)
      // h is 76 by 64: 60 by 30, with 8 px round it and 18 for its caption. g holds what is from 0, 0 to 78, 152. s's left
      // is at -330, and g's top at -92: all is moved by as much.
      expect(frames).toEqual({
        g: [275, 0, 110, 184],
        h: [293, 104, 76, 64],
        k: [580, 177, 100, 70],
        none: [301, 475, 58, 34]
      })
      expect(middles).toEqual({ s: [30, 132], x: [321, 31], y: [331, 145], z: [630, 212] })
      expect(size).toEqual([680, 509])
      const ends = Record.map(ways, (points) => [points[0], points.at(-1)])
      expect(ends).toEqual({
        // From side to side, as neither is under the other; but down to z, y's foot being at 160 and z's top at 197.
        sx: [[60, 132], [291, 31]],
        yz: [[331, 160], [630, 197]],
        // The engine's own: s and k as they are, and in g, x and h.
        sk: [[60, 132], [580, 212]],
        xh: [[321, 46], [331, 104]],
        // 16 px up to g's border; and h is from 293 across, with k right of it and its top 9 px under h's foot.
        xg: [[321, 16], [321, 0]],
        hk: [[331, 168], [630, 177]]
      })
      // sk is second by its id, its label at 14, 10, moved 330 and 92 px as s is; xh is fifth, its label at 35, 25 in g,
      // whose content starts at 291, 16.
      expect([labels["sk"], labels["xh"]]).toEqual([[344, 102], [326, 41]])
    }))

  it.effect("are the same in whatever order they are listed", () =>
    Effect.gen(function*() {
      const first = yield* whole(groups, lines)
      const turn = <A>(all: ReadonlyArray<A>, by: number) => [...all.slice(by), ...all.slice(0, by)]
      for (const by of [0, 1, 2, 3]) {
        for (const list of [turn(groups, by), Array.reverse(turn(groups, by))]) {
          for (const edges of [turn(lines, by), Array.reverse(turn(lines, by + 2))]) {
            const name = Array.join(
              [...Array.map(list, (g) => g.id), ...Array.map(edges, ([from, to]) => from + to)],
              " "
            )
            expect(yield* whole(list, edges), name).toEqual(first)
          }
        }
      }
    }))
})

describe("the groups of an engine that lays none out", () => {
  const manual = (graph: Layout.Graph, at: Places) => Layout.manual.run({ ...graph, rules: pins(at) }, SPACING)

  it.effect("are boxed round their parts, inner first, with their padding and caption", () =>
    Effect.gen(function*() {
      const graph = graphOf([node("s"), node("y", "g"), node("z", "h")], [], [
        { id: "g", label: { width: 40, height: 14 } },
        { id: "h", parent: "g", padding: 8 }
      ])
      const placed = yield* manual(graph, { s: [500, 500], y: [100, 100], z: [200, 100] })
      // z is from 170 to 230 and 85 to 115, and h 8 px round it. g is round y and h, from 70 to 238 and 77 to 123, with
      // 16 px and, over them, the caption's 14 and 4.
      expect(frames(graph, placed)).toEqual({ h: [162, 77, 76, 46], g: [54, 43, 200, 96] })
    }))

  it.effect("are as wide as a wider caption, and none for a group of nothing", () =>
    Effect.gen(function*() {
      const graph = graphOf([node("y", "g")], [], [{ id: "g", label: { width: 100, height: 14 } }, { id: "none" }])
      const placed = yield* manual(graph, { y: [200, 100] })
      expect(frames(graph, placed)).toEqual({ g: [154, 51, 132, 80], none: [0, 0, 0, 0] })
    }))

  it.effect("have a line end at the middle of the side that faces the other part, and none to no group", () =>
    Effect.gen(function*() {
      const graph = graphOf([node("s"), node("x", "g"), node("y", "g")], [["s", "g"], ["g", "s"], ["s", "gone"]])
      const placed = yield* manual(graph, { s: [30, 100], x: [200, 100], y: [200, 200] })
      // g is from 154 across, and from 69 to 231 down.
      expect(bends(graph, placed, "sg")).toEqual([[60, 100], [154, 150]])
      expect(bends(graph, placed, "gs")).toEqual([[154, 150], [60, 100]])
      expect(bends(graph, placed, "sgone")).toEqual([])
    }))

  it.effect("are where an engine for the whole graph put them, moved with everything else", () =>
    Effect.gen(function*() {
      const graph = graphOf([node("x", "g")], [])
      const whole = placing({}, {
        meta: { wholeGraph: true },
        run: (level) =>
          Effect.succeed(placedBy({ x: [100, 100] }, { groups: Float64Array.of(10, 20, 300, 200) })(level))
      })
      const placed = yield* whole.run(graph, SPACING)
      expect(frames(graph, placed)).toEqual({ g: [0, 0, 300, 200] })
      expect(middles(graph, placed)).toEqual({ x: [90, 80] })
      expect([placed.width, placed.height]).toEqual([300, 200])
    }))
})
