/** Visuals, refs, relations and prepared visuals as values: told apart, compared, hashed, written out and counted. */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Visual from "@effect-diagram/scene/Visual"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as Hash from "effect/Hash"
import * as Inspectable from "effect/Inspectable"
import { inspect } from "node:util"
import { box, prepare } from "./visuals.ts"

const a = Visual.ref("a")
const b = Visual.ref("b")
const c = Visual.ref("c")
const rect = Visual.rect({ width: 10, height: 20 })
const mark = (id: string): Scene.Mark => ({ _tag: "Rect", id, role: "node", x: 0, y: 0, width: 1, height: 1 })

describe("telling a value apart", () => {
  const others: ReadonlyArray<readonly [string, unknown]> = [
    ["nothing", undefined],
    ["null", null],
    ["a number", 1],
    ["a word", "Visual"],
    ["an empty object", {}],
    ["a function", () => rect],
    ["a relation", Visual.align("left", [a, b])],
    ["a scene", Scene.empty(1, 1)],
    ["another's brand", { [Visual.TypeId]: "x", [Visual.RefTypeId]: "x", [Visual.PreparedTypeId]: "x" }]
  ]
  for (const [name, value] of others) {
    it(`${name} is no visual, no ref and no prepared visual`, () => {
      expect([Visual.isVisual(value), Visual.isRef(value), Visual.isPreparedVisual(value)]).toEqual([
        false,
        false,
        false
      ])
    })
  }

  it.effect("a visual, a ref and a prepared visual are each what they are, and not the others", () =>
    Effect.gen(function*() {
      const values = [rect, a, yield* prepare(rect)]
      expect(Array.map(values, Visual.isVisual)).toEqual([true, false, false])
      expect(Array.map(values, Visual.isRef)).toEqual([false, true, false])
      expect(Array.map(values, Visual.isPreparedVisual)).toEqual([false, false, true])
    }))
})

describe("comparing", () => {
  const marks = (version: number, data: ReadonlyArray<number>) =>
    // A new encoder each time: the key and the version stand for it.
    Visual.marks({ key: "k", version, size: { width: 5, height: 5 }, data, encode: (d) => mark(`d${d}`) })
  const layout = (key: string, version: number, visual = rect) =>
    Visual.customLayout({
      key,
      version,
      children: [{ id: "x", visual }],
      solve: () => ({ size: { width: 1, height: 1 }, positions: new Map() })
    })
  const scene = (width: number) => Visual.fromScene({ ...Scene.empty(width, 1), marks: [mark("m")] })
  const select = () => ({ x: 0, y: 0, width: 1, height: 1 })

  const same: ReadonlyArray<readonly [string, unknown, unknown]> = [
    ["options in another order", Visual.rect({ height: 20, width: 10 }), rect],
    ["children alike", Visual.row([rect, box("a", 1, 1)], { gap: 3 }), Visual.row([rect, box("a", 1, 1)], { gap: 3 })],
    ["marks of one key, version and data", marks(1, [1, 2]), marks(1, [1, 2])],
    ["layouts of one's own of one key, version and children", layout("k", 1), layout("k", 1)],
    ["scenes alike", scene(1), scene(1)],
    ["refs of one name", Visual.ref("a"), a],
    ["refs of one name and select", Visual.ref("a", { select }), Visual.ref("a", { select })],
    ["relations alike", Visual.align("left", [a, b]), Visual.align("left", [a, b], { guide: "first" })]
  ]
  for (const [name, x, y] of same) {
    it(`${name} are equal, with one hash`, () => {
      expect(Equal.equals(x, y)).toBe(true)
      expect(Hash.hash(x)).toBe(Hash.hash(y))
    })
  }

  const distinct: ReadonlyArray<readonly [string, unknown, unknown]> = [
    ["another width", rect, Visual.rect({ width: 11, height: 20 })],
    ["another kind of the same fields", Visual.row([rect]), Visual.column([rect])],
    ["one child more", Visual.row([rect]), Visual.row([rect, rect])],
    ["children in another order", Visual.row([rect, Visual.empty]), Visual.row([Visual.empty, rect])],
    ["an id", rect, rect.pipe(Visual.withId("a"))],
    ["a name", rect, rect.pipe(Visual.bind(a))],
    ["a place", rect, rect.pipe(Visual.place({ x: 0, y: 0 }))],
    ["a visual and a ref", rect, a],
    ["marks of another version", marks(1, [1]), marks(2, [1])],
    ["marks of other data", marks(1, [1]), marks(1, [2])],
    ["layouts of one's own of another key", layout("k", 1), layout("l", 1)],
    ["layouts of one's own of another version", layout("k", 1), layout("k", 2)],
    ["layouts of one's own of other children", layout("k", 1), layout("k", 1, Visual.empty)],
    ["other scenes", scene(1), scene(2)],
    ["refs of other names", a, b],
    ["a ref with a select and one without", a, Visual.ref("a", { select })],
    [
      "relations on another axis",
      Visual.align("left", [a, b]),
      Visual.align("right", [a, b], { id: "align.left(a,b)" })
    ],
    ["relations under another id", Visual.align("left", [a, b]), Visual.align("left", [a, b], { id: "x" })],
    ["a relation and a ref", Visual.surround([a]), a]
  ]
  for (const [name, x, y] of distinct) {
    it(`${name}: not equal, whichever is asked`, () => {
      expect([Equal.equals(x, y), Equal.equals(y, x)]).toEqual([false, false])
    })
  }

  it.effect("prepared visuals are equal when they draw the same at the same size, however made", () =>
    Effect.gen(function*() {
      const one = yield* prepare(box("a", 10, 20))
      const again = yield* prepare(box("a", 10, 20), { width: 300 })
      expect(Equal.equals(one, again)).toBe(true)
      expect(Hash.hash(one)).toBe(Hash.hash(again))
      expect(Equal.equals(one, yield* prepare(box("a", 10, 21)))).toBe(false)
      expect(Equal.equals(one, yield* prepare(box("b", 10, 20)))).toBe(false)
    }))
})

describe("writing out", () => {
  const solve = () => ({ size: { width: 1, height: 1 }, positions: new Map() })
  const cases: ReadonlyArray<readonly [string, Inspectable.Inspectable, unknown]> = [
    ["a visual is its kind and its fields", rect.pipe(Visual.withId("r"), Visual.bind(a)), {
      _id: "Visual",
      _tag: "Rect",
      id: "r",
      names: ["a"],
      options: { width: 10, height: 20 }
    }],
    ["a visual's closures are named as such", Visual.customLayout({ key: "k", version: 2, children: [], solve }), {
      _id: "Visual",
      _tag: "Custom",
      key: "k",
      version: 2,
      names: [],
      children: [],
      solve: "<function>"
    }],
    ["a relation is its kind, its id and what it moves", Visual.align("top", [a, b], { id: "r" }), {
      _id: "VisualRelation",
      _tag: "Align",
      id: "r",
      claims: [{ relation: "r", node: { _id: "VisualRef", id: "b" }, dimension: "top" }]
    }]
  ]
  for (const [name, value, json] of cases) {
    it(name, () => {
      expect(JSON.parse(JSON.stringify(value))).toEqual(json)
      expect(JSON.parse(value.toString())).toEqual(json)
      expect(inspect(value)).toBe(inspect(value.toJSON()))
    })
  }

  it("a ref is its name", () => {
    expect(a.toJSON()).toEqual({ _id: "VisualRef", id: "a" })
    expect(String(a)).toBe("Ref(a)")
    expect(inspect(a)).toBe(inspect({ _id: "VisualRef", id: "a" }))
  })

  it.effect("a prepared visual is its size and how many marks it draws", () =>
    Effect.gen(function*() {
      const prepared = yield* prepare(Visual.row([rect, rect]))
      const json = { _id: "PreparedVisual", size: { width: 20, height: 20 }, marks: 2 }
      expect(prepared.toJSON()).toEqual(json)
      expect(prepared.toString()).toBe(Inspectable.toStringUnknown(json))
      expect(inspect(prepared)).toBe(inspect(json))
    }))
})

describe("how many marks are placed by what, in an audit", () => {
  const scene: Scene.Scene = { ...Scene.empty(10, 10), marks: [mark("m"), mark("n"), mark("o")] }
  const bulk = Visual.marks({
    key: "k",
    version: 1,
    size: { width: 5, height: 5 },
    data: [1, 2, 3, 4],
    encode: (d) => mark(`d${d}`)
  })
  const own = Visual.customLayout({
    key: "k",
    version: 1,
    children: [{ id: "x", visual: rect }, { id: "y", visual: Visual.row([rect, rect]) }],
    solve: () => ({ size: { width: 0, height: 0 }, positions: new Map() })
  })
  const shapes = [
    rect,
    Visual.circle({ radius: 1 }),
    Visual.ellipse({ rx: 1, ry: 1 }),
    Visual.line({ x: 0, y: 0 }, { x: 1, y: 1 }),
    Visual.path(Scene.polyline([{ x: 0, y: 0 }, { x: 1, y: 1 }])),
    Visual.polygon([{ x: 0, y: 0 }]),
    Visual.text("a"),
    Visual.image("a.png", { width: 1, height: 1 }),
    Visual.icon("star"),
    Visual.empty
  ]
  const links = [
    Visual.connect(a.right, b.left, { label: "to" }),
    Visual.connect(a.right, b.left),
    Visual.callout(a.top, rect)
  ]
  type Counts = Partial<Omit<Visual.Audit, "marks">>
  const cases: ReadonlyArray<readonly [string, Visual.Visual, Counts]> = [
    ["nothing has none", Visual.empty, {}],
    ["each shape, line, word, picture and icon is one", Visual.row(shapes), { relation: 9 }],
    ["a container's are its own", Visual.column([Visual.grid([rect, rect], { columns: 2 }), Visual.zStack([rect])]), {
      relation: 3
    }],
    [
      "both of a pair are the pair's",
      Visual.beside(Visual.withBackdrop(rect, rect), rect, { direction: { x: 1, y: 0 } }),
      {
        relation: 3
      }
    ],
    ["a canvas's are placed by hand", Visual.canvas([rect, rect]), { custom: 2 }],
    ["a canvas's are a solver's that filled it", Visual.canvas([rect, rect], { solver: "layered" }), { solver: 2 }],
    ["a row's are the row's, on a canvas too", Visual.canvas([rect, Visual.row([rect, rect])]), {
      custom: 1,
      relation: 2
    }],
    [
      "a part with a prefix or a seal is its holder's",
      Visual.canvas([Visual.qualify(rect, "p"), Visual.localize(rect)]),
      {
        custom: 2
      }
    ],
    ["a layout of one's own places by hand", own, { custom: 1, relation: 2 }],
    ["a mark a datum is placed by its datum", Visual.canvas([bulk]), { relation: 4 }],
    ["a scene's are unseen", Visual.canvas([Visual.fromScene(scene)]), { opaque: 3 }],
    ["a scene's with a name are its holder's", Visual.canvas([Visual.fromScene(scene).pipe(Visual.bind(a))]), {
      custom: 3
    }],
    ["a scene's with an id are its holder's", Visual.row([Visual.fromScene(scene, { id: "x" })]), { relation: 3 }],
    ["a line, its label, a leader and its note are placed", rect.pipe(Visual.withOverlay(links)), { relation: 6 }],
    ["what relations hold is theirs", rect.pipe(Visual.pad(2), Visual.withRelations([])), { relation: 1 }]
  ]
  for (const [name, visual, counts] of cases) {
    it(name, () => {
      const { custom = 0, opaque = 0, relation = 0, solver = 0 } = counts
      const marks = custom + opaque + relation + solver
      expect(Visual.audit(visual)).toEqual({ marks, custom, opaque, relation, solver })
    })
  }
})

describe("what a relation says it moves", () => {
  const all = [a, b, c]
  const cases: ReadonlyArray<readonly [string, Visual.Relation, id: string, moved: ReadonlyArray<string>, string]> = [
    [
      "an align to the first moves the others",
      Visual.align("centerX", all),
      "align.centerX(a,b,c)",
      ["b", "c"],
      "centerX"
    ],
    [
      "an align to the least moves any",
      Visual.align("top", all, { guide: "min" }),
      "align.top(a,b,c)",
      ["a", "b", "c"],
      "top"
    ],
    [
      "spacing across moves all but the first",
      Visual.distribute("horizontal", all, { spacing: 1 }),
      "distribute.horizontal(a,b,c)",
      ["b", "c"],
      "left"
    ],
    ["spacing down moves tops", Visual.distribute("vertical", all, { spacing: 0 }), "distribute.vertical(a,b,c)", [
      "b",
      "c"
    ], "top"],
    [
      "even spacing moves those between",
      Visual.distribute("vertical", all, { spacing: "even" }),
      "distribute.vertical(a,b,c)",
      ["b"],
      "top"
    ],
    [
      "even spacing of one moves none",
      Visual.distribute("horizontal", [a], { spacing: "even" }),
      "distribute.horizontal(a)",
      [],
      "left"
    ],
    ["a frame moves none", Visual.surround(all), "surround(a,b,c)", [], ""]
  ]
  for (const [name, relation, id, moved, dimension] of cases) {
    it(name, () => {
      expect(relation.id).toBe(id)
      expect(Array.map(relation.claims, (claim) => [claim.relation, claim.node.id, claim.dimension])).toEqual(
        Array.map(moved, (node) => [id, node, dimension])
      )
    })
  }
})
