/**
 * `DragTarget.moves` on the small type of `parts.ts`: which moves a part has, each with its words, and the model it
 * leaves. An order is given as the names of the steps after the move, worked out from the words alone; a layout move as
 * the rules it writes. Where the nodes stand is `AT`'s to say.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as DragTarget from "@effect-diagram/core/DragTarget"
import * as Part from "@effect-diagram/doc/Part"
import * as Drag from "@effect-diagram/drag/Drag"
import * as Layout from "@effect-diagram/layout/Layout"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import { type Model, Parts, partsWith, picture, type Way } from "./parts.ts"

const ref = (key: string): Part.Ref => Option.getOrThrow(Part.fromKey(key))
/** The moves of the part keyed `key` on the drawing of `model`, by the engine named. */
const movesOf = (
  model: Model,
  key: string,
  { drawn = {}, type = Parts, way }: {
    readonly drawn?: Partial<ReturnType<typeof picture>>
    readonly type?: typeof Parts
    readonly way?: Way | undefined
  } = {}
) => DragTarget.moves(type, model, { ...picture(model, way), ...drawn }, ref(key))
const after = (model: Model, choice: Diagram.Choice): Model =>
  Option.getOrThrow(DragTarget.make(Parts).apply(model, choice))

describe("a part in an order", () => {
  const one = { id: "one", name: "One" }
  const two = { id: "two", size: 30 }
  const three = { id: "three", name: "Three", size: 50 }
  const names = (model: Model) =>
    Array.map(model.steps ?? [], (s) => `${s.id ?? s.name}${s.in === undefined ? "" : `<${s.in}`}`)
  /** Each order move's words, and the steps after it. */
  const orders = (model: Model, key: string, way?: Way) =>
    Array.map(
      Array.filter(movesOf(model, key, { way }), (c) => c.gesture === "order"),
      (c) => [c.key, c.label, Array.join(names(after(model, c)), " ")]
    )

  it("goes before each of the others or after the last, but not where it is", () => {
    const steps = { steps: [one, two, three] }
    expect(orders(steps, "steps/one")).toEqual([
      ["order:1", "Put One before Three", "two one three"],
      ["order:2", "Put One after Three", "two three one"]
    ])
    expect(orders(steps, "steps/two")).toEqual([
      ["order:0", "Put two before One", "two one three"],
      ["order:2", "Put two after Three", "one three two"]
    ])
    expect(orders(steps, "steps/three")).toEqual([
      ["order:0", "Put Three before One", "three one two"],
      ["order:1", "Put Three before two", "one three two"]
    ])
  })

  it("has the same places from left to right", () => {
    const steps = { steps: [one, two, three] }
    expect(orders(steps, "steps/two", "right")).toEqual(orders(steps, "steps/two"))
  })

  it("has no place to go alone, nor on a drawing that shows no other", () => {
    expect(movesOf({ steps: [one] }, "steps/one")).toEqual([])
    const both = { steps: [one, two] }
    const scene = picture(both)
    const alone = { ...scene, marks: Array.filter(scene.marks, (m) => m.part !== "steps/two") }
    const keys = (more: object) => Array.map(movesOf(both, "steps/one", more), (c) => c.key)
    expect(keys({})).toEqual(["into:in:steps/two", "order:1"])
    expect(keys({ drawn: alone })).toEqual(["into:in:steps/two"])
  })

  it("is taken out and put back whole, by its place: what a drop writes", () => {
    const first = Array.findFirst(movesOf({ steps: [one, two, three] }, "steps/one"), (c) => c.gesture === "order")
    expect(Option.getOrUndefined(first)).toEqual({
      key: "order:1",
      gesture: "order",
      label: "Put One before Three",
      patch: [{ op: "remove", path: "/steps/0" }, { op: "add", path: "/steps/1", value: one }],
      layout: []
    })
  })

  it("goes by its place where two have the same words and no id, and where an id is a number", () => {
    const twins: Model = { steps: [{ name: "A" }, { name: "A", size: 40 }, { name: "B" }] }
    const sizes = Array.map(
      movesOf(twins, "steps/#1"),
      (c) => Array.map(after(twins, c).steps ?? [], (s) => s.size ?? s.name)
    )
    expect(sizes).toEqual([[40, "A", "B"], ["A", "B", 40]])
    // A step called 0 stands at place 2, and one called #0 at 1: neither is what a place 0 or 2 names.
    const numbered: Model = { steps: [{ id: "x" }, { id: "2" }, { id: "0", size: 30 }] }
    expect(orders(numbered, "steps/0")).toEqual([
      ["order:0", "Put 0 before x", "0 x 2"],
      ["order:1", "Put 0 before 2", "x 0 2"]
    ])
  })

  /** Steps that hold others, each right before those it holds: `loop` holds `l1`, which holds `l2`. */
  const held: Model = {
    steps: [{ id: "x" }, { id: "loop" }, { id: "l1", in: "loop" }, { id: "l2", in: "l1" }, { id: "y" }]
  }
  it("takes those it holds with it, and goes past those the others hold", () => {
    expect(orders(held, "steps/loop")).toEqual([
      ["order:0", "Put loop before x", "loop l1<loop l2<l1 x y"],
      ["order:2", "Put loop after y", "x y loop l1<loop l2<l1"]
    ])
    expect(orders(held, "steps/x")).toEqual([
      ["order:1", "Put x before y", "loop l1<loop l2<l1 x y"],
      ["order:2", "Put x after y", "loop l1<loop l2<l1 y x"]
    ])
    const last: Model = { steps: [{ id: "x" }, { id: "loop" }, { id: "l1", in: "loop" }] }
    expect(orders(last, "steps/x")).toEqual([["order:1", "Put x after loop", "loop l1<loop x"]])
  })

  it("stands among those that share its holder alone", () => {
    expect(orders(held, "steps/l1")).toEqual([])
    const two: Model = { steps: [...(held.steps ?? []).slice(0, 4), { id: "l3", in: "loop" }, { id: "y" }] }
    expect(orders(two, "steps/l3")).toEqual([["order:0", "Put l3 before l1", "x loop l3<loop l1<loop l2<l1 y"]])
  })

  /** Each move into another step or out of one: its words and the steps after it. */
  const intos = (model: Model, key: string) =>
    Array.map(
      Array.filter(movesOf(model, key), (c) => c.gesture === "into"),
      (c) => [c.key, c.label, Array.join(names(after(model, c)), " ")]
    )

  it("goes into another where that holds it nearest, with all it holds, and never into what it holds", () => {
    expect(intos(held, "steps/loop")).toEqual([
      ["into:in:steps/x", "Move loop into x", "x loop<x l1<loop l2<l1 y"],
      ["into:in:steps/y", "Move loop into y", "x y loop<y l1<loop l2<l1"]
    ])
    expect(intos(held, "steps/x")).toEqual([
      ["into:in:steps/loop", "Move x into loop", "loop x<loop l1<loop l2<l1 y"],
      ["into:in:steps/l1", "Move x into l1", "loop l1<loop x<l1 l2<l1 y"],
      ["into:in:steps/l2", "Move x into l2", "loop l1<loop l2<l1 x<l2 y"],
      ["into:in:steps/y", "Move x into y", "loop l1<loop l2<l1 y x<y"]
    ])
    expect(intos(held, "steps/y")).toEqual([
      ["into:in:steps/x", "Move y into x", "x y<x loop l1<loop l2<l1"],
      ["into:in:steps/loop", "Move y into loop", "x loop l1<loop l2<l1 y<loop"],
      ["into:in:steps/l1", "Move y into l1", "x loop l1<loop l2<l1 y<l1"],
      ["into:in:steps/l2", "Move y into l2", "x loop l1<loop l2<l1 y<l2"]
    ])
  })

  it("goes out of the step that holds it, past those that step still holds", () => {
    expect(intos(held, "steps/l1").slice(-1)).toEqual([["into:in:-", "Move l1 out of loop", "x loop l1 l2<l1 y"]])
    const first: Model = { steps: [{ id: "p" }, { id: "p1", in: "p" }, { id: "p2", in: "p" }, { id: "q" }] }
    // Out of p, p1 stands before p or after p2, one place off either way: the later.
    expect(intos(first, "steps/p1").slice(-1)).toEqual([["into:in:-", "Move p1 out of p", "p p2<p p1 q"]])
  })

  it("keeps its place in a list whose steps don't follow those that hold them", () => {
    const loose: Model = { steps: [{ id: "p" }, { id: "q" }, { id: "p1", in: "p" }, { id: "z" }] }
    expect(intos(loose, "steps/z")).toContainEqual(["into:in:steps/p", "Move z into p", "p q p1<p z<p"])
  })
})

describe("a node and its groups", () => {
  const model: Model = {
    nodes: [{ id: "a", label: "A" }, { id: "c", label: "C", group: "g" }],
    groups: [{ id: "g", label: "Gee" }, { id: "h", label: "" }, { id: "k", parent: "g" }]
  }
  const move = (key: string, part: string, label: string, patch: Diagram.Choice["patch"]): Diagram.Choice => ({
    key,
    gesture: "into",
    label: `Move ${part} ${label}`,
    patch,
    layout: []
  })

  it("goes into each group but its own, and out of its own", () => {
    const path = "/nodes/a/group"
    expect(movesOf(model, "nodes/a")).toEqual([
      move("into:group:groups/g", "A", "into Gee", [{ op: "add", path, value: "g" }]),
      move("into:group:groups/h", "A", "into h", [{ op: "add", path, value: "h" }]),
      move("into:group:groups/k", "A", "into k", [{ op: "add", path, value: "k" }])
    ])
    expect(movesOf(model, "nodes/c")).toEqual([
      move("into:group:groups/h", "C", "into h", [{ op: "replace", path: "/nodes/c/group", value: "h" }]),
      move("into:group:groups/k", "C", "into k", [{ op: "replace", path: "/nodes/c/group", value: "k" }]),
      move("into:group:-", "C", "out of Gee", [{ op: "remove", path: "/nodes/c/group" }])
    ])
  })

  it("is a group's own way too, but never into itself or a group it holds, however deep", () => {
    const deep: Model = { groups: [{ id: "g" }, { id: "k", parent: "g" }, { id: "h", parent: "k" }, { id: "d" }] }
    const keys = (key: string) => Array.map(movesOf(deep, key), (c) => c.key)
    expect(keys("groups/g")).toEqual(["into:parent:groups/d"])
    expect(keys("groups/k")).toEqual(["into:parent:groups/d", "into:parent:-"])
    expect(keys("groups/h")).toEqual(["into:parent:groups/g", "into:parent:groups/d", "into:parent:-"])
    expect(keys("groups/d")).toEqual(["into:parent:groups/g", "into:parent:groups/k", "into:parent:groups/h"])
  })

  it("is out of a group that is not there by its id, and ends in a ring of groups", () => {
    expect(Array.map(movesOf({ nodes: [{ id: "a", group: "gone" }] }, "nodes/a"), (c) => c.label)).toEqual([
      "Move a out of gone"
    ])
    const ring: Model = { groups: [{ id: "g", parent: "h" }, { id: "h", parent: "g" }, { id: "k" }] }
    expect(Array.map(movesOf(ring, "groups/k"), (c) => c.key)).toEqual(["into:parent:groups/g", "into:parent:groups/h"])
  })
})

describe("a line's end", () => {
  const nodes = [{ id: "a", label: "A" }, { id: "b", label: "B" }, { id: "c" }, { id: "d" }]
  const labels = (model: Model, key: string) => Array.map(movesOf(model, key), (c) => c.label)

  it("goes to each other part it may name, the first end's before the other's", () => {
    const model: Model = { nodes, groups: [{ id: "g" }], lines: [{ from: "a", to: "b" }] }
    expect(labels(model, "lines/a->b")).toEqual([
      "Connect a->b from B",
      "Connect a->b from c",
      "Connect a->b from d",
      "Connect a->b from g",
      "Connect a->b to A",
      "Connect a->b to c",
      "Connect a->b to d",
      "Connect a->b to g"
    ])
    expect(movesOf(model, "lines/a->b")[1]).toEqual({
      key: "end:from:nodes/c",
      gesture: "end",
      label: "Connect a->b from c",
      patch: [{ op: "replace", path: "/lines/a->b/from", value: "c" }],
      layout: []
    })
  })

  it("does not go where the line would be another's double: the same other end and words, whatever their ids", () => {
    const model: Model = {
      nodes,
      lines: [
        { id: "l", from: "a", to: "b", label: "x" },
        { id: "m", from: "a", to: "c", label: "x" },
        { from: "a", to: "d", label: "y" },
        { from: "c", to: "b", label: "x" }
      ]
    }
    expect(labels(model, "lines/l")).toEqual([
      "Connect x from B",
      "Connect x from d",
      "Connect x to A",
      "Connect x to d"
    ])
  })

  it("is a step's too, which a step with no end has not; one that stands among others moves in their order as well", () => {
    const model: Model = {
      nodes: nodes.slice(0, 3),
      steps: [{ id: "m", from: "a", to: "b" }, { id: "n", name: "Note" }]
    }
    const keys = (of: Model, key: string) => Array.map(movesOf(of, key), (c) => c.key)
    expect(keys(model, "steps/m")).toEqual([
      "end:from:nodes/b",
      "end:from:nodes/c",
      "end:to:nodes/a",
      "end:to:nodes/c",
      "into:in:steps/n",
      "order:1"
    ])
    expect(keys(model, "steps/n")).toEqual(["into:in:steps/m", "order:0"])
    expect(keys({ ...model, steps: Array.take(model.steps ?? [], 1) }, "steps/m")).toHaveLength(4)
  })

  it("and its body are told by the model: a part has ends where it has both fields, a body where it has a place as well", () => {
    const { hasBody, hasEnds } = DragTarget.make(Parts)
    const model: Model = {
      nodes,
      lines: [{ id: "l", from: "a", to: "b" }, { from: "c", to: "d" }],
      steps: [{ id: "m", from: "a", to: "b" }, { id: "n" }, { id: "half", from: "a" }]
    }
    const has = Array.map([
      "lines/l",
      "lines/c->d",
      "steps/m",
      "steps/n",
      "steps/half",
      "nodes/a",
      "lines/gone",
      "none"
    ], (key) => [
      key,
      hasEnds?.(key, model),
      hasBody?.(key, model)
    ])
    expect(has).toEqual([
      ["lines/l", true, false],
      ["lines/c->d", true, false],
      ["steps/m", true, true],
      ["steps/n", false, false],
      ["steps/half", false, false],
      ["nodes/a", false, false],
      ["lines/gone", false, false],
      ["none", false, false]
    ])
    expect(hasBody?.("steps/m", { ...model, steps: Array.take(model.steps ?? [], 1) })).toBe(false)
  })
})

describe("a value", () => {
  const keys = (model: Model, key: string) => Array.map(movesOf(model, key), (c) => c.key)

  it("goes a tenth of itself each way, or 1 where that is more, and not where the Schema has none", () => {
    const bars = { bars: [{ id: "p", name: "Pea", value: 24 }, { id: "q", value: 5 }, { id: "r", value: 0.5 }] }
    expect(movesOf(bars, "bars/p")).toEqual([
      {
        key: "value:21.6",
        gesture: "value",
        label: "Set Pea to 21.6",
        patch: [{ op: "replace", path: "/bars/p/value", value: 21.6 }],
        layout: []
      },
      {
        key: "value:26.4",
        gesture: "value",
        label: "Set Pea to 26.4",
        patch: [{ op: "replace", path: "/bars/p/value", value: 26.4 }],
        layout: []
      }
    ])
    expect(keys(bars, "bars/q")).toEqual(["value:4", "value:6"])
    expect(keys(bars, "bars/r")).toEqual(["value:1.5"])
  })

  it("is written to hundredths", () => {
    const { bars } = { bars: [{ id: "p", value: 12.345 }] }
    // A tenth of it is 1.2345: 11.1105 and 13.5795.
    expect(keys({ bars }, "bars/p")).toEqual(["value:11.11", "value:13.58"])
    expect(Array.map(movesOf({ bars }, "bars/p"), (c) => after({ bars }, c).bars?.[0]?.value)).toEqual([11.11, 13.58])
  })

  it("is a pair's, one at a time, where a part has both; a list's by its place in it; and none where there is none", () => {
    const model: Model = {
      spots: [{ id: "s", x: 4, y: -30 }, { id: "half", x: 4 }],
      rows: [{ name: "R/1", values: [50, 7] }, { name: "S", values: [] }]
    }
    expect(keys(model, "spots/s")).toEqual(["value:3,-30", "value:5,-30", "value:4,-33", "value:4,-27"])
    expect(movesOf(model, "spots/s")[0]).toMatchObject({
      label: "Set s to 3, -30",
      patch: [{ op: "replace", path: "/spots/s/x", value: 3 }, { op: "replace", path: "/spots/s/y", value: -30 }]
    })
    expect(keys(model, "spots/half")).toEqual([])
    expect(Array.map(movesOf(model, "rows/R/1"), (c) => after(model, c).rows?.[0]?.values)).toEqual([[45, 7], [55, 7]])
    expect(keys(model, "rows/S")).toEqual([])
  })
})

/** A rule in one line: its kind, then its fields' values. */
const written = ({ _tag, ...rule }: Layout.Rule): string => {
  const fields: Readonly<Record<string, unknown>> = rule
  return Array.join([_tag, ...Array.flatMap(Record.values(fields), (v) => Array.map(Array.ensure(v), String))], " ")
}

/** What each move writes as a layout: the rules of the model after it, and those it says it wrote. */
const layouts = (model: Model, key: string, given: Parameters<typeof movesOf>[2]) =>
  Array.map(
    Array.filter(movesOf(model, key, given), (c) => c.gesture === "move"),
    (c) => {
      expect(after(model, c).layout?.rules?.slice(-c.layout.length)).toEqual(c.layout)
      return [c.key, c.label, ...Array.map(c.layout, written)]
    }
  )

describe("a node of a layered drawing", () => {
  // a and b stand in one row (their middles at 35), c and d in the next (130).
  const nodes = [{ id: "a", label: "A" }, { id: "b" }, { id: "c" }, { id: "d", label: "D" }]
  const layered = { drawn: { engine: "layered" } }
  const turned = (direction: Layout.Direction) => ({ layout: { direction } })

  it("goes to another place in its row, or in a later row with a rule that puts it there", () => {
    expect(layouts({ nodes }, "nodes/b", layered)).toEqual([
      ["move:35.0:0", "Move b before A", "Order b a across"],
      ["move:130.0:0", "Move b to the rank of c, before c", "Rank b c same", "Order b c d across"],
      ["move:130.0:1", "Move b to the rank of c, before D", "Rank b c same", "Order c b d across"],
      ["move:130.0:2", "Move b to the rank of c, after D", "Rank b c same", "Order c d b across"]
    ])
    expect(layouts({ nodes }, "nodes/c", layered)).toEqual([["move:130.0:1", "Move c after D", "Order d c across"]])
  })

  it("does not go as far as a part its lines lead to, in whatever collection; lines that lead to it hold nothing", () => {
    const keys = (more: Model) => Array.map(layouts({ nodes, ...more }, "nodes/a", layered), ([key]) => key)
    const all = ["move:35.0:1", "move:130.0:0", "move:130.0:1", "move:130.0:2"]
    expect(keys({ lines: [{ from: "c", to: "a" }, { from: "b", to: "d" }] })).toEqual(all)
    expect(keys({ lines: [{ from: "a", to: "d" }] })).toEqual(all.slice(0, 1))
    expect(keys({ steps: [{ from: "a", to: "c" }] })).toEqual(all.slice(0, 1))
    // g stands lower than both rows; where it is not drawn, nothing says how far down it is.
    const toGroup: Model = { nodes, groups: [{ id: "g" }], lines: [{ from: "a", to: "g" }] }
    const marks = Array.filter(picture(toGroup).marks, (m) => m.part !== "groups/g")
    const drawn = (more: object) =>
      Array.map(layouts(toGroup, "nodes/a", { drawn: { ...layered.drawn, ...more } }), ([k]) => k)
    expect(drawn({})).toEqual(all)
    expect(drawn({ marks })).toEqual(all.slice(0, 1))
  })

  it.each<readonly [string, Layout.Direction, string, ReadonlyArray<string>]>([
    ["up: the row above is the later", "BT", "nodes/c", ["35.0:0", "35.0:1", "35.0:2", "130.0:1"]],
    ["up: nothing is later than the row above", "BT", "nodes/a", ["35.0:1"]],
    // From left to right the middles are a 220, c 225, b 330, d 415.
    ["right: each place further right", "LR", "nodes/c", ["330.0:0", "330.0:1", "415.0:0", "415.0:1"]],
    ["left: each place further left", "RL", "nodes/b", ["220.0:0", "220.0:1", "225.0:0", "225.0:1"]]
  ])("has later rows the way the layout runs, %s", (_, direction, key, keys) => {
    const said = (model: Model, more: object = {}) =>
      Array.map(layouts(model, key, { drawn: { ...layered.drawn, ...more } }), ([k]) => k)
    const expected = Array.map(keys, (k) => `move:${k}`)
    expect(said({ nodes, ...turned(direction) })).toEqual(expected)
    // The form's direction, where the author gave none; the author's over it.
    const { fit } = picture({})
    const formed = (value: string) => ({ fit: { ...fit, changes: [{ op: "add", path: "/layout/direction", value }] } })
    expect(said({ nodes }, formed(direction))).toEqual(expected)
    expect(said({ nodes, ...turned(direction) }, formed("TB"))).toEqual(expected)
  })

  it("takes parts within 2 px of the first as one row", () => {
    const scene = picture({ nodes })
    const lower = (by: number) => ({
      engine: "layered",
      marks: Array.map(scene.marks, (m) => (m.part === "nodes/b" && "y" in m ? { ...m, y: m.y + by } : m))
    })
    const keys = (by: number) =>
      Array.map(movesOf({ nodes: nodes.slice(0, 2) }, "nodes/a", { drawn: lower(by) }), (c) => c.key)
    expect(keys(2)).toEqual(["move:35.0:1"])
    expect(keys(2.5)).toEqual(["move:37.5:0", "move:37.5:1"])
  })

  it("replaces the rules that placed it, in the same axis, and leaves every other's", () => {
    const kept: ReadonlyArray<Layout.Rule> = [
      { _tag: "Pin", part: "a", x: 1, y: 2 },
      { _tag: "Rank", targets: ["a", "c"], rank: "same" },
      { _tag: "Order", targets: ["b", "a"], axis: "flow" },
      { _tag: "Order", targets: ["a", "z"], axis: "across" },
      { _tag: "Near", targets: ["b", "a"] },
      { _tag: "Order", targets: [], axis: "across" }
    ]
    const stale: ReadonlyArray<Layout.Rule> = [
      { _tag: "Pin", part: "b", x: 1, y: 2 },
      { _tag: "Rank", targets: ["a", "b"], rank: "first" },
      { _tag: "Order", targets: ["z", "b"], axis: "across" },
      { _tag: "Order", targets: ["a"], axis: "across" }
    ]
    const rules = Array.flatMap(kept, (k, i) => [...Array.fromNullishOr(stale[i]), k])
    const model: Model = { nodes: nodes.slice(0, 2), layout: { routes: "straight", rules } }
    const [choice, ...others] = movesOf(model, "nodes/b", layered)
    expect(others).toEqual([])
    expect(choice && after(model, choice).layout).toEqual({
      routes: "straight",
      rules: [...kept, { _tag: "Order", targets: ["b", "a"], axis: "across" }]
    })
  })

  it("writes the layout, or its rules, where the model has none", () => {
    const paths = (model: Model) =>
      Array.map(movesOf(model, "nodes/a", layered)[0]?.patch ?? [], (op) => [op.op, op.path])
    expect(paths({ nodes })).toEqual([["add", "/layout"]])
    expect(paths({ nodes, layout: { routes: "straight" } })).toEqual([["add", "/layout/rules"]])
    expect(paths({ nodes, layout: { rules: [] } })).toEqual([["add", "/layout/rules/-"]])
  })
})

describe("a node of a drawing by another engine", () => {
  const nodes = [{ id: "d" }, { id: "b" }, { id: "a", label: "A" }, { id: "c" }]
  const seq = [
    ["move:seq:1", "Move A before c", "Order b a c d flow"],
    ["move:seq:2", "Move A before d", "Order b c a d flow"],
    ["move:seq:3", "Move A after d", "Order b c d a flow"]
  ]
  /** An engine of the type's own by its name, with what it says of itself. */
  const own = (more: Partial<Layout.Engine>) => ({
    type: partsWith({ engines: [{ ...Layout.layered, name: "own", meta: undefined, honors: [], ...more }] }),
    drawn: { engine: "own" }
  })

  it.each<readonly [string, NonNullable<Parameters<typeof movesOf>[2]>, ReadonlyArray<unknown>]>([
    ["a grid: another place in reading order, row by row", { drawn: { engine: "grid" } }, seq],
    ["one that says it moves in a sequence", own({ meta: { moves: "sequence" } }), seq],
    ["one that honours an order", own({ honors: ["Order"] }), seq],
    ["one that honours an order and a pin", own({ honors: ["Order", "Pin"] }), []],
    ["one that says nothing", own({}), []],
    ["one no one knows", { drawn: { engine: "elsewhere" } }, []]
  ])("%s", (_, given, moves) => {
    expect(layouts({ nodes }, "nodes/a", given)).toEqual(moves)
  })

  it("by one whose parts stand where they are put: a pin 8 px each way, from the engine's own 0, 0", () => {
    // A's middle is at 220, 35 and is half of 40 by 30: it can't be left of 20 or above 15.
    const free = { drawn: { engine: "manual" } }
    expect(layouts({ nodes }, "nodes/a", free)).toEqual([
      ["move:pin:212:35", "Move A to 212, 35", "Pin a 212 35"],
      ["move:pin:228:35", "Move A to 228, 35", "Pin a 228 35"],
      ["move:pin:220:27", "Move A to 220, 27", "Pin a 220 27"],
      ["move:pin:220:43", "Move A to 220, 43", "Pin a 220 43"]
    ])
    const from = (x: number, y: number) =>
      Array.map(
        layouts({ nodes }, "nodes/a", { drawn: { ...free.drawn, points: { origin: { x, y } } } }),
        ([key]) => key
      )
    expect(from(195, 11.04)).toEqual(["move:pin:33:24", "move:pin:25:16", "move:pin:25:32"])
    expect(from(190, 15)).toEqual(["move:pin:22:20", "move:pin:38:20", "move:pin:30:28"])
    expect(layouts({ nodes }, "nodes/a", own({ meta: { moves: "free" } }))).toHaveLength(4)
  })

  it("is for nodes alone: a group and a step stand where the layout has them", () => {
    const model: Model = { groups: [{ id: "g" }, { id: "h" }], steps: [{ id: "s" }, { id: "t" }] }
    for (const key of ["groups/g", "steps/s"]) expect(layouts(model, key, { drawn: { engine: "manual" } })).toEqual([])
  })
})

describe("the moves offered", () => {
  const model: Model = { nodes: [{ id: "a" }, { id: "b" }], groups: [{ id: "g" }], lines: [{ from: "a", to: "b" }] }

  it("are none for a part that is not there", () => {
    expect(movesOf(model, "nodes/z")).toEqual([])
    expect(movesOf(model, "notes/a")).toEqual([])
  })

  it("leave out what the type's drawing gives no place, but a place in an order, which it is not asked about", () => {
    const asked: Array<string> = []
    const type = partsWith({
      placeless: (_, part, choice) => {
        asked.push(`${Part.key(part)} ${choice.key}`)
        return /\/[bg]$/.test(choice.key)
      }
    })
    const keys = (of: Model, key: string) => Array.map(movesOf(of, key, { type }), (c) => c.key)
    expect(keys(model, "lines/a->b")).toEqual(["end:to:nodes/a"])
    expect(keys(model, "nodes/a")).toEqual([])
    expect(asked).toContain("nodes/a into:group:groups/g")
    expect(keys({ steps: [{ id: "a" }, { id: "b" }] }, "steps/a")).toEqual(["order:1"])
    expect(asked).not.toContain("steps/a order:1")
  })

  it("are the type's own drags, and the page's over those, each told the part and what is under it", () => {
    const only = (key: string): Diagram.Override<Model> => (generated, _, part) =>
      Drag.closest([generated.all, Drag.fixed({ ...custom, key: `${key} ${part.id}` })])
    const custom: Diagram.Choice = {
      key: "",
      gesture: "custom",
      label: "Call it x",
      patch: [{ op: "add", path: "/title", value: "x" }],
      layout: []
    }
    const type = partsWith({ drag: only("type") })
    const said = (drag?: Diagram.Override<Model>) =>
      Array.map(DragTarget.moves(type, model, picture(model), ref("nodes/a"), { drag }), (c) => c.key)
    expect(said()).toEqual(["into:group:groups/g", "type a"])
    expect(said(only("page"))).toEqual(["into:group:groups/g", "type a", "page a"])
    expect(said((generated) => generated.stay)).toEqual([])
  })

  it("leave out one the model refuses, one that edits nothing and a second of one key", () => {
    const choice = (key: string, value: number | undefined): Diagram.Choice => ({
      key,
      gesture: "custom",
      label: key,
      patch: value === undefined ? [] : [{ op: "add", path: "/cap", value }],
      layout: []
    })
    const drag: Diagram.Override<Model> = () =>
      Drag.closest(
        Array.map([choice("a", 3), choice("b", 99), choice("c", undefined), choice("a", 4)], (c) => Drag.fixed(c))
      )
    const said = Parts.pipe(DragTarget.moves(model, picture(model), ref("nodes/a"), { drag }))
    expect(Array.map(said, (c) => [c.key, c.patch])).toEqual([["a", [{ op: "add", path: "/cap", value: 3 }]]])
  })
})
