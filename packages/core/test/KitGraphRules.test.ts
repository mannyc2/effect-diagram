/**
 * What rules do in `kit/Graph`: an author's, handed to the engine on part keys; the stacked form's own, in the order its
 * lines say; where a part was in the picture before; and nudges, in em of 14 px once the engine has placed everything. A
 * box round one character is 35 by 40, and the engine's 0, 0 is drawn at 20, 60 (`graphs.ts`).
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Kit from "@effect-diagram/core/kit/Graph"
import * as Layout from "@effect-diagram/layout/Layout"
import type * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { measured } from "./fixtures.ts"
import {
  type Asks,
  drawn,
  edge,
  graph,
  group,
  middleOf,
  node,
  type Places,
  prepared,
  putting,
  routeOf,
  X,
  Y
} from "./graphs.ts"
import { boxOf } from "./sheets.ts"
import { Model as ToyModel, options } from "./toy.ts"

describe("an author's rules, as the engine is given them", () => {
  const nodes = [
    node("a", { element: { id: "a", kind: "store", class: "old big" } }),
    node("b", { element: { id: "b", kind: "shop" } }),
    node("c", { element: { id: "c", kind: "store" } })
  ]
  const parts = { nodes, edges: [edge("a", "b"), edge("b", "c")], groups: [group("g")] }
  const ruled = (rules: ReadonlyArray<Layout.Rule>, own: Partial<Kit.Spec> = {}) =>
    prepared({ ...parts, ...own }, { settings: { rules } })
  const pointer = "/layout/rules/0"

  const cases: ReadonlyArray<readonly [string, given: Layout.Rule, expected: Layout.Asked]> = [
    ["parts by id or by key", { _tag: "Align", targets: ["c", "nodes/a"], axis: "y" }, {
      _tag: "Align",
      targets: ["nodes/c", "nodes/a"],
      axis: "y",
      pointer
    }],
    ["parts by a field", {
      _tag: "Rank",
      targets: { collection: "nodes", where: { kind: { is: "store" } } },
      rank: "last"
    }, { _tag: "Rank", targets: ["nodes/a", "nodes/c"], rank: "last", pointer }],
    ["parts by class", { _tag: "Rank", targets: { class: "big" }, rank: "first" }, {
      _tag: "Rank",
      targets: ["nodes/a"],
      rank: "first",
      pointer
    }],
    ["all parts of this type, lines and groups with them", { _tag: "Near", targets: { type: "toy" } }, {
      _tag: "Near",
      targets: ["nodes/a", "nodes/b", "nodes/c", "edges/a-b", "edges/b-c", "groups/g"],
      pointer
    }],
    ["no part of another type", { _tag: "Near", targets: { type: "other" } }, { _tag: "Near", targets: [], pointer }],
    ["a pin's part", { _tag: "Pin", part: "b", x: 30, y: 40 }, { _tag: "Pin", part: "nodes/b", x: 30, y: 40, pointer }],
    ["a gap's two parts", { _tag: "Gap", from: "b", to: "c", axis: "x", min: 9 }, {
      _tag: "Gap",
      from: "nodes/b",
      to: "nodes/c",
      axis: "x",
      min: 9,
      pointer
    }],
    ["a port's lines", { _tag: "Port", lines: ["b-c"], end: "to", side: "left" }, {
      _tag: "Port",
      lines: ["edges/b-c"],
      end: "to",
      side: "left",
      pointer
    }],
    ["a group", { _tag: "Group", group: "g", direction: "LR" }, {
      _tag: "Group",
      group: "groups/g",
      direction: "LR",
      pointer
    }]
  ]
  for (const [name, given, expected] of cases) {
    it(`name ${name}`, () => {
      expect(ruled([given]).graph.rules).toEqual([expected])
    })
  }

  it("keep where each was written", () => {
    const rules: ReadonlyArray<Layout.Rule> = [{ _tag: "Near", targets: ["a"] }, { _tag: "Pin", part: "c", y: 1 }]
    expect(Array.map(ruled(rules).graph.rules, (r) => r.pointer)).toEqual(["/layout/rules/0", "/layout/rules/1"])
  })

  it("say a name that is no part beside one that is, unless it is one the type leaves out", () => {
    const rules: ReadonlyArray<Layout.Rule> = [{ _tag: "Align", targets: ["a", "b", "gone"], axis: "x" }]
    const saidOf = (own: Partial<Kit.Spec>) => Array.map(ruled(rules, own).picked.problems, (p) => [p.code, p.at])
    expect(saidOf({})).toEqual([["dangling-ref", "/layout/rules/0"]])
    expect(saidOf({ leaves: (id) => id === "gone" })).toEqual([])
    expect(saidOf({ leaves: (id) => id === "else" })).toHaveLength(1)
  })

  it("size a node as they say, before layout", () => {
    const sizeOf = (rule: Omit<Extract<Layout.Rule, { readonly _tag: "Size" }>, "_tag" | "targets">) => {
      const p = ruled([{ _tag: "Size", targets: ["a"], ...rule }])
      return Array.map(p.graph.nodes.slice(0, 2), (n) => [n.width, n.height])
    }
    expect([sizeOf({ width: 90 }), sizeOf({ height: 70 }), sizeOf({ minWidth: 60 }), sizeOf({ minWidth: 20 })]).toEqual(
      [
        [[90, 40], [35, 40]],
        [[35, 70], [35, 40]],
        [[60, 40], [35, 40]],
        [[35, 40], [35, 40]]
      ]
    )
  })
})

describe("the rules of the stacked form", () => {
  const stacked = Kit.forms.at(-1)?.settings?.({}, 0).rules ?? []
  const rulesOf = (parts: Partial<Kit.Spec>, more: ReadonlyArray<Layout.Rule> = [], asks: Asks = {}) =>
    prepared(parts, { ...asks, settings: { rules: [...stacked, ...more] } }).graph.rules
  const own = { pointer: Layout.OWN }

  it("put every part under those its lines come from, in one column", () => {
    // Written c, a, b, and drawn a, b, c.
    const parts = { nodes: [node("c"), node("a"), node("b")], edges: [edge("a", "b"), edge("b", "c")] }
    expect(rulesOf(parts)).toEqual([
      { _tag: "Order", targets: ["nodes/a", "nodes/b", "nodes/c"], axis: "flow", ...own },
      { _tag: "Align", targets: ["nodes/c", "nodes/a", "nodes/b"], axis: "x", ...own }
    ])
  })

  it("put a group before its own parts, where its lines or theirs have it", () => {
    // `b` is in `h`, in `g`: a line into it is a line into `g` outside, and into `h` inside `g`.
    const parts = {
      nodes: [node("d"), node("b", { group: "groups/h" }), node("c", { group: "groups/g" }), node("a")],
      edges: [edge("a", "b"), edge("c", "groups/h"), edge("groups/g", "d")],
      groups: [group("h", { parent: "groups/g" }), group("g")]
    }
    expect(Array.map(rulesOf(parts), (r) => Layout.namesOf(r))[0]).toEqual([
      "nodes/a",
      "groups/g",
      "nodes/c",
      "groups/h",
      "nodes/b",
      "nodes/d"
    ])
  })

  it("leave a part pinned across where its author put it, but not one pinned down", () => {
    const nodes = [node("a"), node("b"), node("c")]
    const [pinned, tied, ...ours] = rulesOf({ nodes }, [
      { _tag: "Pin", part: "a", x: 5 },
      { _tag: "Pin", part: "b", y: 5 }
    ])
    // An author's are first, each still where it was written.
    expect([pinned?.pointer, tied?.pointer]).toEqual(["/layout/rules/0", "/layout/rules/1"])
    expect(Array.map(ours, (r) => Layout.namesOf(r))).toEqual([
      ["nodes/a", "nodes/b", "nodes/c"],
      ["nodes/b", "nodes/c"]
    ])
  })

  it("are none for an engine other than the layered one", () => {
    expect(rulesOf({ nodes: [node("a"), node("b")] }, [], { engines: [Layout.manual] })).toEqual([])
  })
})

describe("where an engine is told the parts were", () => {
  const places: Places = { nodes: { a: [100, 80], b: [210, 170] }, groups: { g: [150, 120, 130, 110] } }
  const spec = graph({ nodes: [node("a"), node("b", { group: "groups/g" })], groups: [group("g")] })
  /** What the engine is told of a second drawing, after a first with the parts at `places`. */
  const recalled = (rules: ReadonlyArray<Layout.Rule>) => {
    const seen: Array<Layout.Graph["previous"]> = []
    const { run, ...info } = putting(places)
    const engine: Layout.Engine = { ...info, run: (g) => (seen.push(g.previous), run(g)) }
    const type = Diagram.make(ToyModel, {
      ...options,
      forms: [],
      engines: [engine],
      drawing: (_, asked) => Kit.draw(spec, asked)
    })
    const model = { nodes: [], edges: [], layout: { rules } }
    return Effect.gen(function*() {
      const first = yield* Diagram.draw(type, model)
      yield* Diagram.draw(type, model, { previous: first.scene })
      return Array.map(seen, (at) => at === undefined ? undefined : Array.fromIterable(at))
    }).pipe(Effect.provide(measured))
  }

  it.effect("is where it put them: a node's middle and a group's box's", () =>
    Effect.gen(function*() {
      expect(yield* recalled([])).toEqual([undefined, [
        ["nodes/a", { x: 100, y: 80 }],
        ["nodes/b", { x: 210, y: 170 }],
        ["groups/g", { x: 215, y: 175 }]
      ]])
    }))

  it.effect("is not said of a part that is nudged, which it did not put there", () =>
    Effect.gen(function*() {
      const [, again] = yield* recalled([{ _tag: "Nudge", targets: ["a"], dx: 2 }])
      expect(Array.map(again ?? [], ([key]) => key)).toEqual(["nodes/b", "groups/g"])
    }))
})

describe("a nudge", () => {
  const bc = [260, 120, 260, 150, 200, 200, 180, 220]
  const draw = (...rules: ReadonlyArray<Layout.Rule>) =>
    drawn({
      nodes: [node("a"), node("b"), node("c")],
      edges: [edge("a", "b", { label: "x" }), edge("b", "c", { label: "y" })]
    }, {
      nodes: { a: [60, 80], b: [260, 100], c: [160, 220] },
      lines: { "a-b": [80, 80, 130, 80, 190, 100, 240, 100], "b-c": bc },
      labels: { "a-b": [160, 90], "b-c": [230, 170] }
    }, { settings: { rules } })
  const middlesOf = (scene: Scene.Scene) => Array.map(["a", "b", "c"], (id) => middleOf(boxOf(scene, `nodes/${id}`)))
  const labelsOf = (scene: Scene.Scene) =>
    Array.map(["a-b", "b-c"], (id) => middleOf(boxOf(scene, `edges/${id}`, "label")))

  it.effect("moves a node by em of 14, and the ends of its lines with it, not their other ends", () =>
    Effect.gen(function*() {
      const scene = yield* draw({ _tag: "Nudge", targets: ["b"], dx: 2, dy: -1 })
      expect(middlesOf(scene)).toEqual([[60, 80], [288, 86], [160, 220]])
      expect(scene.points["nodes/b"]).toEqual({ x: X + 288, y: Y + 86 })
      // The line into it moves its end and that end's handle; the line out of it its start and that one's.
      expect(routeOf(scene, "a-b")).toEqual([80, 80, 130, 80, 190 + 28, 100 - 14, 240 + 28, 100 - 14])
      expect(routeOf(scene, "b-c")).toEqual([260 + 28, 120 - 14, 260 + 28, 150 - 14, 200, 200, 180, 220])
      expect(labelsOf(scene)).toEqual([[160, 90], [230, 170]])
    }))

  it.effect("moves a node's loop with it, both its ends", () =>
    Effect.gen(function*() {
      const loop = [280, 95, 320, 95, 320, 105, 280, 105]
      const scene = yield* drawn({ nodes: [node("b")], edges: [edge("b", "b")] }, {
        nodes: { b: [260, 100] },
        lines: { "b-b": loop }
      }, { settings: { rules: [{ _tag: "Nudge", targets: ["b"], dx: 1, dy: 2 }] } })
      expect(routeOf(scene, "b-b")).toEqual(Array.map(loop, (at, i) => at + (i % 2 === 0 ? 14 : 28)))
    }))

  it.effect("moves a line's label alone", () =>
    Effect.gen(function*() {
      const scene = yield* draw({ _tag: "Nudge", targets: ["b-c"], dx: 3, dy: 1 })
      expect(labelsOf(scene)).toEqual([[160, 90], [230 + 42, 170 + 14]])
      expect(routeOf(scene, "b-c")).toEqual(bc)
    }))

  it.effect("along one axis leaves the other, and two of them add up", () =>
    Effect.gen(function*() {
      const scene = yield* draw(
        { _tag: "Nudge", targets: ["a", "c"], dx: 1 },
        { _tag: "Nudge", targets: ["c"], dy: 2 }
      )
      expect(middlesOf(scene)).toEqual([[74, 80], [260, 100], [174, 248]])
    }))

  it.effect("of a group leaves it where it is, said", () =>
    Effect.gen(function*() {
      const scene = yield* drawn({ groups: [group("g")], nodes: [node("a")] }, {
        nodes: { a: [60, 80] },
        groups: { g: [10, 20, 100, 110] }
      }, { settings: { rules: [{ _tag: "Nudge", targets: ["g", "a"], dx: 1 }] } })
      expect([middleOf(boxOf(scene, "nodes/a")), boxOf(scene, "groups/g", "group").x]).toEqual([[74, 80], X + 10])
      expect(Array.map(scene.layout, (p) => [p.code, p.at, p.message])).toEqual([
        ["unmet", "/layout/rules/0", "a nudge moves no group"]
      ])
    }))
})
