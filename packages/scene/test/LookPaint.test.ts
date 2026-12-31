/**
 * What `Look.paint` does to each kind of mark, by its docs: words take a rule's `color`, shapes and lines its `fill` and
 * `stroke` where they have one, every mark its `opacity`; and what is said of a rule the drawing cannot honour. Each
 * test paints a few marks and names the paint each should have after.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { box, line, sceneOf, words } from "./paintedMarks.ts"

const keyings = [{ key: "nodes", id: "id" }]
const model = { nodes: [{ id: "a" }, { id: "b" }] }
const A = { part: "nodes/a" }
const B = { part: "nodes/b" }

/** The standard look with one rule for all of a part, and marks painted by it. */
const lookOf = (...rules: ReadonlyArray<Look.Rule>) => Look.merge(Look.standard, { rules })
const every = (set: Look.Style) => lookOf(Look.rule({ ids: ["a"] }, set))
const paintBy = (
  look: Look.Look,
  marks: ReadonlyArray<Scene.Mark>,
  draws: ReadonlyArray<keyof Look.Style> = []
): ReadonlyArray<Scene.Mark> =>
  Look.paint(sceneOf(marks), Look.stylesOf(look, "toy", keyings, model), look, draws).marks
const paints = (set: Look.Style, marks: ReadonlyArray<Scene.Mark>, draws?: ReadonlyArray<keyof Look.Style>) =>
  Array.map(paintBy(every(set), marks, draws), (m) => m.paint)

const FULL = {
  fill: "danger",
  stroke: "accent",
  strokeWidth: 3,
  dash: [2, 1],
  effect: "sticker",
  blend: "multiply"
} as const
const drawn = { fill: "surface", stroke: "border", strokeWidth: 1 }

describe("what a mark is made of", () => {
  const made = (set: Look.Style, mark: Scene.Mark) => paintBy(every(set), [mark])[0]?.made
  const of = { of: "categorical.0" }

  it("is what its type says until a rule gives it a colour, which says more", () => {
    const card = { ...box("a", [0, 0, 9, 9], { ...A, paint: drawn }), made: of }
    expect(made({ stroke: "danger", strokeWidth: 3 }, card)).toEqual(of)
    expect(made({ fill: "danger" }, card)).toBeUndefined()
    const edge = { ...line("a", [0, 5], [9, 5], { ...A, paint: { stroke: "edge" } }), made: of }
    expect(made({ fill: "danger", strokeWidth: 3 }, edge)).toEqual(of)
    expect(made({ stroke: "danger" }, edge)).toBeUndefined()
    const ring = { ...box("a", [0, 0, 9, 9], { ...A, paint: { fill: "none", stroke: "edge" } }), made: of }
    expect(made({ fill: "danger" }, ring)).toEqual(of)
    expect(made({ stroke: "danger" }, ring)).toBeUndefined()
  })
})

describe("a shape a rule picks", () => {
  it("takes its fill, outline, width, dash, effect, blend and opacity, and keeps the rest of its paint", () => {
    const mark = box("a", [0, 0, 9, 9], { ...A, paint: { ...drawn, cap: "round" } })
    expect(paints({ ...FULL, opacity: 0.5 }, [mark])).toEqual([{ ...FULL, opacity: 0.5, cap: "round" }])
    expect(paints({ strokeWidth: "emphasis" }, [mark])).toEqual([{ ...mark.paint, strokeWidth: 2 }])
  })

  it("keeps its own colours when a rule colours the words of its part, or fills another shape of it", () => {
    const body = box("a", [0, 0, 9, 9], { ...A, paint: drawn })
    const outlined = box("outlined", [0, 0, 9, 9], { ...A, paint: { stroke: "border" } })
    const inside = line("inside", [0, 5], [9, 5], { ...A, paint: { stroke: "edge" } })
    const rest = [outlined.paint, inside.paint]
    expect(paints({ color: "danger" }, [body, outlined, inside])).toEqual([drawn, ...rest])
    expect(paints({ fill: "danger" }, [body, outlined, inside])).toEqual([{ ...drawn, fill: "danger" }, ...rest])
  })

  const kinds: ReadonlyArray<readonly [name: string, before: Scene.Paint, after: Scene.Paint]> = [
    ["is not filled when it is drawn without a fill", { stroke: "border" }, { ...FULL, fill: undefined }],
    ["is not filled when its fill is none", { fill: "none", stroke: "border" }, { ...FULL, fill: "none" }],
    [
      "is not outlined when it is drawn without an outline",
      { fill: "surface" },
      { fill: "danger", effect: "sticker", blend: "multiply" }
    ],
    [
      "keeps an outline that is a gap in the canvas's colour",
      { fill: "surface", stroke: "canvas", strokeWidth: 4 },
      { fill: "danger", stroke: "canvas", strokeWidth: 4, effect: "sticker", blend: "multiply" }
    ]
  ]
  for (const [name, before, after] of kinds) {
    it(name, () => {
      expect(paints(FULL, [box("a", [0, 0, 9, 9], { ...A, paint: before })])).toEqual([after])
    })
  }

  it("stays as it is when nothing shows it: no fill and no outline, or opacity 0", () => {
    const marks = [
      box("room", [0, 0, 9, 9], A),
      box("press", [0, 0, 9, 9], { ...A, paint: { fill: "none", stroke: "none" } }),
      box("gone", [0, 0, 9, 9], { ...A, paint: { ...drawn, opacity: 0 } })
    ]
    expect(paintBy(every({ ...FULL, opacity: 1 }), marks)).toEqual(marks)
  })

  it("takes only the opacity when it is a halo, an ornament or a grip, or a picture", () => {
    const icon: Scene.Icon = {
      _tag: "Icon",
      id: "i",
      role: "node",
      x: 0,
      y: 0,
      size: 9,
      name: "a:b",
      ...A,
      paint: drawn
    }
    const image: Scene.Image = {
      _tag: "Image",
      id: "p",
      role: "node",
      x: 0,
      y: 0,
      width: 9,
      height: 9,
      href: "p",
      ...A
    }
    const roles = Array.map(
      ["label", "decoration", "handle"] as const,
      (role) => box(role, [0, 0, 9, 9], { ...A, role, paint: drawn })
    )
    const after = Array.map([...roles, icon, image], (m) => ({ ...m.paint, opacity: 0.5 }))
    expect(paints({ ...FULL, opacity: 0.5 }, [...roles, icon, image])).toEqual(after)
  })
})

describe("a line a rule picks", () => {
  const E = { part: "nodes/a", paint: { stroke: "edge", strokeWidth: 1 } }
  const own = line("nodes/a", [0, 0], [50, 0], E)

  it("takes its colour, width and dash, and no fill", () => {
    expect(paints(FULL, [own])).toEqual([{ ...FULL, fill: undefined }])
    // Drawn without a colour of its own it is a line all the same.
    expect(paints(FULL, [{ ...own, paint: {} }])).toEqual([{ ...FULL, fill: undefined }])
  })

  it("gives its colour to its ends: as their fill, unless they are hollow, and as their outline", () => {
    const head = (id: string, paint: Scene.Paint) => box(id, [50, 0, 6, 6], { ...A, role: "edge", paint })
    const found = paints(FULL, [
      own,
      head("solid", { fill: "edge" }),
      head("hollow", { fill: "canvas", stroke: "edge", strokeWidth: 1 }),
      head("both", { fill: "edge", stroke: "edge", strokeWidth: 1 })
    ])
    const effects = { effect: "sticker", blend: "multiply" }
    expect(Array.drop(found, 1)).toEqual([
      { fill: "accent", ...effects },
      { fill: "canvas", stroke: "accent", strokeWidth: 1, ...effects },
      { fill: "accent", stroke: "accent", strokeWidth: 1, ...effects }
    ])
  })

  it("leaves the words beside it as they are, whatever it gives its ends", () => {
    const head = box("head", [50, 0, 6, 6], { ...A, role: "edge", paint: { fill: "edge" } })
    const label = words("label", [20, 0], "abc", { ...A, paint: { fill: "text" } })
    expect(paints(FULL, [own, head, label])[2]).toEqual({ fill: "text" })
  })

  it("that is a shape itself (a bar, a ribbon) is painted as a shape", () => {
    expect(paints(FULL, [box("nodes/a", [0, 0, 50, 6], { ...A, role: "edge", paint: drawn })])).toEqual([FULL])
  })
})

describe("words a rule picks", () => {
  const label = (id: string, more?: Partial<Scene.Text>) =>
    words(id, [20, 30], "abc", { ...A, paint: { fill: "text" }, ...more })
  const body = box("a", [0, 0, 100, 60], { ...A, paint: drawn })
  const textPaint = (set: Look.Style, text: Scene.Text) => paints(set, [body, text])[1]

  it("take its colour, and neither its fill nor its outline", () => {
    expect(textPaint({ color: "danger" }, label("t"))).toEqual({ fill: "danger" })
    expect(textPaint({ stroke: "accent", opacity: 0.5 }, label("t"))).toEqual({ fill: "text", opacity: 0.5 })
    expect(textPaint({ fill: "danger", color: "accent" }, label("t"))).toEqual({ fill: "accent" })
  })

  it("read on a shape of their part the rule fills, unless they are drawn in a colour of their own", () => {
    expect(textPaint({ fill: "danger" }, label("t"))).toEqual({ fill: "ink" })
    expect(textPaint({ fill: "danger" }, label("t", { paint: {} }))).toEqual({ fill: "ink" })
    expect(textPaint({ fill: "danger" }, label("t", { paint: { fill: "text2" } }))).toEqual({ fill: "text2" })
  })

  it("are left alone when the rule fills no shape of theirs", () => {
    const other = label("t", B)
    expect(paints({ fill: "danger" }, [body, other])[1]).toEqual({ fill: "text" })
    const outlined = { ...body, paint: { stroke: "border" } }
    expect(paints({ fill: "danger" }, [outlined, label("t")])[1]).toEqual({ fill: "text" })
  })

  it("beside that shape take the rule's colour only where it reads on the canvas in every scheme", () => {
    const outside = label("t", { x: 120, y: 80 })
    // White on the fill is meant; on the white canvas it would be gone. Black is, on the dark one.
    for (const color of ["#ffffff", "#000000"]) {
      expect(textPaint({ fill: "danger", color }, outside), color).toEqual({ fill: "ink" })
      expect(textPaint({ fill: "danger", color }, label("t")), color).toEqual({ fill: color })
      expect(textPaint({ color }, outside), `${color} with no fill`).toEqual({ fill: color })
    }
    // The accent is at 3:1 or more on both canvases.
    expect(textPaint({ fill: "danger", color: "accent" }, outside)).toEqual({ fill: "accent" })
  })
})

describe("Look.paint", () => {
  const scene = sceneOf([
    box("a", [0, 0, 9, 9], { ...A, paint: drawn }),
    box("b", [9, 0, 9, 9], { ...B, paint: drawn })
  ])

  it("gives the same scene back when no rule and no style of the type's own is there", () => {
    const { standard } = Look
    expect(Look.paint(scene, Look.stylesOf(standard, "toy", keyings, model), standard, [])).toBe(scene)
    const own = Look.stylesOf(standard, "toy", keyings, model, [["nodes/b", { fill: "danger" }]])
    const [a, b] = Look.paint(scene, own, standard, []).marks
    expect(a).toBe(scene.marks[0])
    expect(b?.paint).toEqual({ ...drawn, fill: "danger" })
  })

  it("leaves out every mark of a part a rule hides, and only those", () => {
    const marks = [...scene.marks, words("t", [0, 0], "a", A)]
    expect(paintBy(every({ hidden: true }), marks)).toEqual([scene.marks[1]])
    expect(paintBy(every({ hidden: false }), marks).length).toBe(3)
  })

  it("does not paint what the type draws itself, and paints the rest", () => {
    expect(paints(FULL, [scene.marks[0] ?? box("", [0, 0, 0, 0])], ["fill", "dash", "shape"])).toEqual([
      { ...FULL, fill: "surface", dash: undefined }
    ])
    const kept = paintBy(every({ fill: "danger" }), scene.marks, ["fill"])
    expect(kept).toEqual(scene.marks)
  })

  it.effect("tells a sink which rule each mark kept a field from, by its place in the look or in the cascade", () =>
    Effect.gen(function*() {
      const look = lookOf(
        Look.rule({ ids: ["a"] }, { fill: "danger" }),
        Look.rule({ role: "node" }, { fill: "accent" })
      )
      const styles = Look.stylesOf(look, "toy", keyings, model)
      const told = Effect.fn(function*(by: Look.Look) {
        const kept = yield* Observe.make({ mask: Observe.ALL })
        Look.paint(scene, styles, by, [], kept)
        return Array.map(kept.snapshot(), (e) => e.event)
      })
      // Least telling first, whatever their order in the look: the rule for nodes, then the one for `a`.
      const say = { _tag: "RuleEval", property: "fill" }
      const stat = { _tag: "MatchStat", subsystem: "look" }
      const expected = (nodes: string, a: string) => [
        { ...say, rule: nodes, target: "a", outcome: "overridden", by: a },
        { ...say, rule: a, target: "a", outcome: "applied" },
        { ...say, rule: nodes, target: "b", outcome: "applied" },
        { ...stat, rule: nodes, matched: 2, missed: 0, overridden: 1 },
        { ...stat, rule: a, matched: 1, missed: 1, overridden: 0 }
      ]
      expect(yield* told(look)).toEqual(expected("/rules/1", "/rules/0"))
      expect(yield* told(Look.standard)).toEqual(expected("cascade/0", "cascade/1"))
    }))
})

describe("Look.unhonored", () => {
  const rule = Look.rule({ ids: ["a"] }, { shape: "box", icon: "a:b", fill: "accent" })
  const said = (
    rules: ReadonlyArray<Look.Rule>,
    options: {
      readonly keyed?: boolean
      readonly draws?: ReadonlyArray<keyof Look.Style>
      readonly own?: ReadonlyArray<readonly [Look.Rule, string]>
      readonly scoped?: ReadonlyArray<Look.Rule>
      readonly marks?: ReadonlyArray<Scene.Mark>
    } = {}
  ) => {
    const { draws = [], keyed = true, marks, own = [], scoped } = options
    const styles = Look.stylesOf(lookOf(...rules), "toy", keyed ? keyings : [], model)
    return Array.map(Look.unhonored(styles, "toy", draws, own, scoped, marks), (p) => [p.code, p.at, p.message, p.fix])
  }
  const undrawn = (field: string, at = "") => [
    "unhonored",
    at === "" ? "" : `${at}/set/${field}`,
    `toy does not draw a look rule's ${field}`,
    at === "" ? undefined : [{ op: "remove", path: `${at}/set/${field}` }]
  ]

  it("names each field that shapes a part and the type does not draw, and no field that only paints", () => {
    expect(said([rule])).toEqual([undrawn("shape"), undrawn("icon")])
    expect(said([rule], { draws: ["icon"] })).toEqual([undrawn("shape")])
    expect(said([rule], { draws: ["shape", "icon"] })).toEqual([])
    const all = {
      size: "title",
      weight: 700,
      font: "mono",
      shape: "box",
      icon: "i",
      head: "none",
      tail: "none"
    } as const
    expect(said([Look.rule({ ids: ["a"] }, all)]).length).toBe(7)
  })

  it("points at the rule in the model's own look, with its removal as the fix", () => {
    const at = "/look/rules/2"
    expect(said([rule], { own: [[rule, at]] })).toEqual([undrawn("shape", at), undrawn("icon", at)])
    expect(said([rule], { own: [[{ ...rule }, at]] })).toEqual([undrawn("shape"), undrawn("icon")])
  })

  it("says nothing of a rule that picks no part", () => {
    expect(said([Look.rule({ ids: ["none"] }, { shape: "box" })])).toEqual([])
    expect(said([Look.rule({ ids: ["none"] }, { shape: "box" }), rule])).toEqual([undrawn("shape"), undrawn("icon")])
  })

  it("asks a rule for marks that draw no part by their role", () => {
    const title = Look.rule({ role: "title" }, { size: "title" })
    const marks = [words("t", [0, 0], "Title", { role: "title" })]
    // A selector's role narrows marks, not parts, so without such a mark the rule picks every part.
    expect(said([title], { keyed: false, marks })).toEqual([undrawn("size")])
    expect(said([title], { keyed: false, marks, draws: ["size"] })).toEqual([])
  })

  it("says of a type with no parts that a rule for it sets nothing, and nothing of a rule for any type", () => {
    const nothing = (at: string) => [
      "unhonored",
      at,
      "a toy diagram has no parts, so a look rule for it sets nothing",
      at === "" ? undefined : [{ op: "remove", path: at }]
    ]
    const forToy = Look.rule({ type: "toy" }, { fill: "accent" })
    const forPie = Look.rule({ type: "pie" }, { fill: "accent" })
    const anyType = Look.rule({ role: "node" }, { fill: "accent" })
    expect(said([forToy, forPie, anyType], { keyed: false })).toEqual([nothing("")])
    // A rule from the model's own look, or from this type's refinements, is for this type.
    expect(said([anyType], { keyed: false, own: [[anyType, "/look/rules/0"]] })).toEqual([nothing("/look/rules/0")])
    expect(said([anyType], { keyed: false, scoped: [anyType] })).toEqual([nothing("")])
    expect(said([forPie], { keyed: false, scoped: [forPie] })).toEqual([])
  })
})
