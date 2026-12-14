import { describe, expect, it } from "@effect/vitest"
import * as Scene from "effect-diagram/Scene"
import * as Solver from "effect-diagram/Solver"
import * as Testing from "effect-diagram/testing"
import * as Text from "effect-diagram/Text"
import * as Visual from "effect-diagram/Visual"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as Hash from "effect/Hash"
import * as Option from "effect/Option"
import * as Result from "effect/Result"

const measure = Text.measureBuiltin

const card = (title: string, subtitle: string) =>
  Visual.column([Visual.text(title, { size: 15, weight: 600 }), Visual.text(subtitle, { size: 12, fill: "muted" })], {
    gap: 4
  }).pipe(
    Visual.pad({ x: 18, y: 12 }),
    Visual.withBackdrop(Visual.rect({ radius: 10, fill: "surface", stroke: "border" }))
  )

const golden = () => {
  const gateway = Visual.ref("gateway")
  const worker = Visual.ref("worker")
  const db = Visual.ref("db")
  return Visual.row([
    card("API Gateway", "Edge · TLS").pipe(Visual.bind(gateway)),
    card("Job Worker", "4× Concurrency").pipe(Visual.bind(worker)),
    card("Postgres", "Primary").pipe(Visual.bind(db))
  ], { gap: 56, align: "center" }).pipe(
    Visual.withOverlay([
      Visual.connect(gateway.right, worker.left, { label: "gRPC", arrow: "end", labelSide: "auto" }),
      Visual.connect(worker.right, db.left, { label: "SQL", arrow: "end" }),
      Visual.callout(db.top, Visual.text("Read-replica ready", { size: 11 }), {
        anchor: Visual.Anchor.offset(db.top, 0, -28)
      })
    ]),
    Visual.withRelations([Visual.surround([worker, db], { padding: 16, radius: 14, label: "Private VPC" })]),
    Visual.pad(24)
  )
}

const sync = (v: Visual.Visual<"sync">) => Result.getOrThrow(Visual.compileSync(v, { measure }))

const failure = (v: Visual.Visual<"sync">): Solver.LayoutError => {
  const out = Visual.compileSync(v, { measure })
  if (Result.isSuccess(out)) throw new Error("expected a LayoutError")
  return out.failure
}

const mark = (scene: Scene.Scene, id: string) => Option.getOrThrow(Array.findFirst(scene.marks, (m) => m.id === id))

describe("Visual", () => {
  it.effect("compiles the golden architecture card with TextMetrics", () =>
    Effect.gen(function*() {
      const scene = yield* Visual.compile(golden())
      expect(scene.width).toBeGreaterThan(400)
      const ids = Array.map(scene.marks, (m) => m.id)
      expect(new Set(ids).size).toBe(ids.length)
      const edges = Array.filter(scene.marks, (m) => m.role === "edge" && !/\.(head|tail)\d+$/.test(m.id))
      expect(edges.length).toBe(2)
      expect(Array.some(scene.marks, (m) => m._tag === "Text" && Array.join(m.lines, " ") === "Private VPC")).toBe(true)
    }).pipe(Effect.provide(Testing.fixedText())))

  it("compares and hashes by structure, whatever order the modifiers were given in", () => {
    const base = Visual.rect({ width: 10, height: 10 })
    const x = base.pipe(Visual.withId("x"), Visual.withOpacity(0.5))
    const y = base.pipe(Visual.withOpacity(0.5), Visual.withId("x"))
    expect(Equal.equals(x, y)).toBe(true)
    expect(Hash.hash(x)).toBe(Hash.hash(y))
    expect(Equal.equals(Visual.row([x]), Visual.row([y]))).toBe(true)
    expect(Hash.hash(Visual.row([x]))).toBe(Hash.hash(Visual.row([y])))
  })

  it("lays out a row with gaps and centres across", () => {
    const scene = sync(
      Visual.row([
        Visual.rect({ width: 40, height: 20 }).pipe(Visual.withId("a")),
        Visual.rect({ width: 30, height: 40 }).pipe(Visual.withId("b"))
      ], { gap: 10, align: "center" })
    )
    expect(scene.width).toBe(80)
    expect(scene.height).toBe(40)
    expect(mark(scene, "a")).toMatchObject({ x: 0, y: 10, width: 40, height: 20 })
    expect(mark(scene, "b")).toMatchObject({ x: 50, y: 0 })
  })

  it("takes in nodes placed left of and above the origin, at any depth, at the root's size", () => {
    const placed = Visual.canvas([
      Visual.canvas([
        Visual.rect({ width: 40, height: 40 }).pipe(Visual.withId("n"), Visual.place({ x: -50, y: -30 }))
      ]),
      Visual.rect({ width: 20, height: 20 }).pipe(Visual.withId("m"), Visual.place({ x: 10, y: 10 }))
    ])
    // By hand: the marks span x from -50 to 30 and y from -30 to 30, so the drawing moves by (50, 30) into 80 × 60.
    for (const v of [placed, placed.pipe(Visual.withRelations([]))]) {
      const scene = sync(v)
      expect([scene.width, scene.height]).toEqual([80, 60])
      expect(mark(scene, "n")).toMatchObject({ x: 0, y: 0, width: 40, height: 40 })
      expect(mark(scene, "m")).toMatchObject({ x: 60, y: 40, width: 20, height: 20 })
    }
  })

  it("draws no frame for a surround of nothing", () => {
    const a = Visual.ref("a")
    const scene = sync(
      Visual.row([Visual.rect({ width: 30, height: 10 }).pipe(Visual.bind(a))]).pipe(
        Visual.withRelations([Visual.surround([], { id: "none", label: "empty" })])
      )
    )
    expect([scene.width, scene.height]).toEqual([30, 10])
    expect(Array.map(scene.marks, (m) => m.id)).toEqual(["a"])
  })

  it("aligns and distributes free nodes in a canvas", () => {
    const a = Visual.ref("a")
    const b = Visual.ref("b")
    const c = Visual.ref("c")
    const scene = sync(
      Visual.canvas([
        Visual.rect({ width: 20, height: 20 }).pipe(Visual.bind(a), Visual.place({ x: 5, y: 30 })),
        Visual.rect({ width: 30, height: 10 }).pipe(Visual.bind(b)),
        Visual.rect({ width: 10, height: 40 }).pipe(Visual.bind(c))
      ]).pipe(
        Visual.withRelations([
          Visual.align("centerY", [a, b, c]),
          Visual.distribute("horizontal", [a, b, c], { spacing: 8 })
        ])
      )
    )
    expect(mark(scene, "b")).toMatchObject({ x: 33, y: 35 })
    expect(mark(scene, "c")).toMatchObject({ x: 71, y: 20 })
  })

  it("settles an align across subtrees in a centred column, which centres again what the align moves", () => {
    const c = Visual.ref("c")
    const d = Visual.ref("d")
    const v = Visual.column([
      Visual.canvas([Visual.rect({ width: 30, height: 10 }).pipe(Visual.bind(c))]),
      Visual.canvas([
        Visual.rect({ width: 20, height: 10 }),
        Visual.rect({ width: 10, height: 10 }).pipe(Visual.bind(d))
      ])
    ], { align: "center" }).pipe(Visual.withRelations([Visual.align("left", [d, c])]))
    // By hand: c moves to x in its canvas, which is then x + 30 wide and the widest, so the column is x + 30 wide and
    // centres the other canvas (20 wide) at (x + 10) / 2, where d's left is. c's left is x: x = (x + 10) / 2, x = 10.
    const scene = sync(v)
    expect(scene.width).toBeCloseTo(40, 6)
    expect(mark(scene, "c")).toMatchObject({ y: 0, width: 30, height: 10 })
    expect(mark(scene, "d")).toMatchObject({ y: 10, width: 10, height: 10 })
    const [mc, md] = [mark(scene, "c"), mark(scene, "d")]
    expect(mc._tag === "Rect" ? mc.x : NaN).toBeCloseTo(10, 6)
    expect(md._tag === "Rect" ? md.x : NaN).toBeCloseTo(10, 6)
  })

  it("fails with Overconstrained naming both owners", () => {
    const a = Visual.ref("a")
    const b = Visual.ref("b")
    const e = failure(
      Visual.canvas([
        Visual.rect({ width: 10, height: 10 }).pipe(Visual.bind(a)),
        Visual.rect({ width: 10, height: 10 }).pipe(Visual.bind(b))
      ])
        .pipe(Visual.withRelations([
          Visual.align("left", [a, b], { id: "one" }),
          Visual.align("right", [a, b], { id: "two" })
        ]))
    )
    expect(e.reason).toBe("Overconstrained")
    expect(e.owners).toEqual(["one", "two"])
  })

  it("fails two relations with no id on the same refs and axis with Overconstrained, naming each apart", () => {
    const a = Visual.ref("a")
    const b = Visual.ref("b")
    const nodes = Visual.canvas([
      Visual.rect({ width: 10, height: 10 }).pipe(Visual.bind(a)),
      Visual.rect({ width: 30, height: 10 }).pipe(Visual.bind(b))
    ])
    // Both relations write b's x and both have the id made from the axis and the refs: the second is told apart.
    const aligns = failure(nodes.pipe(Visual.withRelations([
      Visual.align("left", [a, b]),
      Visual.align("left", [a, b], { guide: "max" })
    ])))
    expect(aligns.reason).toBe("Overconstrained")
    expect(aligns.owners).toEqual(["align.left(a,b)", "align.left(a,b)#2"])
    const distributes = failure(nodes.pipe(Visual.withRelations([
      Visual.distribute("horizontal", [a, b], { spacing: 10 }),
      Visual.distribute("horizontal", [a, b], { spacing: 50 })
    ])))
    expect(distributes.reason).toBe("Overconstrained")
    expect(distributes.owners).toEqual(["distribute.horizontal(a,b)", "distribute.horizontal(a,b)#2"])
  })

  it("fails a container-owned dimension written by a relation", () => {
    const a = Visual.ref("a")
    const b = Visual.ref("b")
    const e = failure(
      Visual.row([
        Visual.rect({ width: 10, height: 10 }).pipe(Visual.bind(a)),
        Visual.rect({ width: 10, height: 10 }).pipe(Visual.bind(b))
      ])
        .pipe(Visual.withRelations([Visual.align("left", [a, b], { id: "lefts" })]))
    )
    expect(e.reason).toBe("Overconstrained")
    expect(e.owners).toEqual(["row", "lefts"])
  })

  it("fails a dependency cycle with Cycle", () => {
    const a = Visual.ref("a")
    const b = Visual.ref("b")
    const e = failure(
      Visual.canvas([
        Visual.rect({ width: 10, height: 10 }).pipe(Visual.bind(a)),
        Visual.rect({ width: 10, height: 10 }).pipe(Visual.bind(b))
      ])
        .pipe(Visual.withRelations([
          Visual.align("left", [a, b], { id: "ab" }),
          Visual.align("top", [b, a], { id: "ba-y" }),
          Visual.distribute("horizontal", [b, a], { spacing: 4, id: "ba" })
        ]))
    )
    expect(e.reason).toBe("Cycle")
    expect(e.owners).toEqual(["ab", "ba"])
  })

  it("seals localized names from outside relations", () => {
    const inner = Visual.ref("p.a")
    const v = Visual.canvas([
      Visual.canvas([Visual.rect({ width: 10, height: 10 }).pipe(Visual.bind(Visual.ref("a")))]).pipe(
        Visual.qualify("p"),
        Visual.localize
      ),
      Visual.rect({ width: 10, height: 10 }).pipe(Visual.bind(Visual.ref("b")))
    ]).pipe(Visual.withRelations([Visual.align("left", [inner, Visual.ref("b")])]))
    expect(failure(v).reason).toBe("Unresolved")
  })

  it.effect("seals a localized root: boxOf finds no name inside it, short or qualified", () =>
    Effect.gen(function*() {
      const sealed = Visual.canvas([Visual.rect({ width: 10, height: 10 }).pipe(Visual.bind(Visual.ref("a")))]).pipe(
        Visual.qualify("p"),
        Visual.localize
      )
      const prepared = yield* Visual.prepare(sealed)
      expect(prepared.boxOf("p.a")).toEqual(Option.none())
      expect(prepared.boxOf("a")).toEqual(Option.none())
    }).pipe(Effect.provide(Testing.fixedText())))

  it("keeps strokeScaling on the marks it draws", () => {
    const a = Visual.ref("a")
    const b = Visual.ref("b")
    const scene = sync(
      Visual.row([
        Visual.rect({ width: 20, height: 20, stroke: "ink", strokeScaling: "fixed" }).pipe(Visual.bind(a)),
        Visual.polygon([{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 10, y: 20 }], { strokeScaling: "fixed" }).pipe(
          Visual.bind(b)
        )
      ], { gap: 40 }).pipe(
        Visual.withOverlay([Visual.connect(a.right, b.left, { id: "e", arrow: "none", strokeScaling: "fixed" })])
      )
    )
    for (const id of ["a", "b", "e"]) expect(mark(scene, id).paint?.strokeScaling).toBe("fixed")
  })

  it("ends a connector on a concave node's outer side and on a ring's outer contour, the hole given first", () => {
    const a = Visual.ref("a")
    const b = Visual.ref("b")
    // a: 80 × 40 with a slot from (50, 0) to (60, 30); a ray from its centre (40, 20) to its right crosses the slot's
    // walls at x 50 and 60 before its right side at x 80. b: a 40 × 40 ring, its hole (10..30) the first contour.
    const slot = Visual.polygon([
      { x: 0, y: 0 },
      { x: 50, y: 0 },
      { x: 50, y: 30 },
      { x: 60, y: 30 },
      { x: 60, y: 0 },
      { x: 80, y: 0 },
      { x: 80, y: 40 },
      { x: 0, y: 40 }
    ])
    const square = (x0: number, x1: number) =>
      Scene.polyline([{ x: x0, y: x0 }, { x: x1, y: x0 }, { x: x1, y: x1 }, { x: x0, y: x1 }], { closed: true })
        .contours
    const ring = Visual.path(Scene.cubicOutline([...square(10, 30), ...square(0, 40)], "evenodd"))
    const scene = sync(
      Visual.row([slot.pipe(Visual.bind(a)), ring.pipe(Visual.bind(b))], { gap: 60 }).pipe(
        Visual.withOverlay([
          Visual.connect(a.right, b.left, { id: "e", route: "straight", arrow: "none" }),
          Visual.connect(b.right, b.bottom, { id: "f", route: "straight", arrow: "none" })
        ])
      )
    )
    // By hand: a at (0, 0), b at (140, 0). e runs from a's right side (80, 20) to b's left side (140, 20); f from b's
    // right side (180, 20) to its bottom (160, 40).
    const ends = (id: string) => {
      const m = mark(scene, id)
      const p = m._tag === "Path" ? m.outline.contours[0]?.points ?? [] : []
      return [p[0], p[1], p.at(-2), p.at(-1)]
    }
    expect(ends("e")).toEqual([80, 20, 140, 20])
    expect(ends("f")).toEqual([180, 20, 160, 40])
  })

  it.effect("rubber-bands a connector to a posed node", () =>
    Effect.gen(function*() {
      const a = Visual.ref("a")
      const b = Visual.ref("b")
      const v = Visual.row([
        Visual.rect({ width: 40, height: 40 }).pipe(Visual.bind(a)),
        Visual.rect({ width: 40, height: 40 }).pipe(Visual.bind(b))
      ], { gap: 60 }).pipe(
        Visual.withOverlay([Visual.connect(a.right, b.left, { route: "straight", arrow: "none", id: "e" })])
      )
      const prepared = yield* Visual.prepare(v)
      const end = (m: Scene.Mark) => (m._tag === "Path" ? Array.takeRight(m.outline.contours[0]?.points ?? [], 2) : [])
      expect(end(mark(prepared.scene, "e"))).toEqual([100, 20])
      expect(end(mark(Visual.evaluate(prepared, { poses: new Map([["b", { y: 30 }]]) }), "e"))).toEqual([100, 50])
    }).pipe(Effect.provide(Testing.fixedText())))

  it("keeps a scene's groups once under a visual drawn behind it, and taken apart in front of itself emptied", () => {
    const s: Scene.Scene = {
      ...Scene.empty(100, 60),
      marks: [
        { _tag: "Rect", id: "a", role: "node", x: 10, y: 10, width: 30, height: 20, group: "g" },
        { _tag: "Rect", id: "b", role: "node", x: 50, y: 10, width: 30, height: 20, group: "h" }
      ],
      groups: [{ id: "g", opacity: 0.5 }, { id: "h", parent: "g" }]
    }
    // The scene's own two groups, each once: the visual behind it draws none.
    const behind = sync(Visual.withBackdrop(Visual.fromScene(s), Visual.rect({ width: 100, height: 60 })))
    expect(behind.groups).toEqual([{ id: "g", opacity: 0.5 }, { id: "h", parent: "g" }])
    expect(Array.map(behind.marks, (m) => m.id)).toEqual(["v.0", "a", "b"])
    // A drawing taken apart: its marks in front of the scene emptied of them, which keeps the groups.
    const apart = Visual.withBackdrop(
      Visual.fromScene({ ...s, marks: [] }),
      Visual.fromScene({ ...Scene.empty(100, 60), marks: s.marks })
    )
    expect(sync(apart).groups).toEqual([{ id: "g", opacity: 0.5 }, { id: "h", parent: "g" }])
  })

  it("draws a connector and a callout in a posed group where the group's cards are, posed once", () => {
    const a = Visual.ref("a")
    const b = Visual.ref("b")
    const v = Visual.row([
      Visual.rect({ width: 40, height: 30 }).pipe(Visual.bind(a)),
      Visual.rect({ width: 40, height: 30 }).pipe(Visual.bind(b))
    ], { gap: 60 }).pipe(
      Visual.withOverlay([
        Visual.connect(a.right, b.left, { route: "straight", arrow: "none", id: "e" }),
        Visual.callout(a.top, Visual.rect({ width: 10, height: 6 }), { id: "c" })
      ]),
      Visual.withId("g"),
      Visual.withPose({ x: 200, y: 50, rotate: 90 })
    )
    const scene = sync(v)
    // By hand: a at (0, 0), b at (100, 0), both 40 × 30, so the group's box is 140 × 30 and the pose turns it 90°
    // clockwise about its centre (70, 15), then moves it by (200, 50): p ↦ (270 - (p.y - 15), 65 + (p.x - 70)).
    // a's right (40, 15) goes to (270, 35), b's left (100, 15) to (270, 95), a's top (20, 0) to (285, 15).
    const ends = (id: string) => {
      const m = mark(scene, id)
      const points = m._tag === "Path" ? m.outline.contours[0]?.points ?? [] : []
      const world = Scene.worldTransform(scene, m)
      const at = (x: number, y: number) => ({
        x: world[0] * x + world[2] * y + world[4],
        y: world[1] * x + world[3] * y + world[5]
      })
      return [at(points[0] ?? NaN, points[1] ?? NaN), at(points.at(-2) ?? NaN, points.at(-1) ?? NaN)] as const
    }
    const near = (p: { readonly x: number; readonly y: number }, x: number, y: number) =>
      expect(Math.hypot(p.x - x, p.y - y), `(${p.x}, ${p.y}) is not (${x}, ${y})`).toBeLessThanOrEqual(0.5)
    const [from, to] = ends("e")
    near(from, 270, 35)
    near(to, 270, 95)
    near(ends("c")[1], 285, 15)
  })
})

describe("Visual: the parts a press and a drag read (spec 08 §2's G3: withId tags marks for hit-testing and Drag part identity)", () => {
  /** A card as G3 draws one: the letter b padded 14 × 10 on a rounded rect, named `card:b`. */
  const cardB = Visual.text("b", { size: 14 }).pipe(
    Visual.pad({ x: 14, y: 10 }),
    Visual.withBackdrop(Visual.rect({ radius: 8 })),
    Visual.withId("card:b")
  )

  /** The card and a note in a column inset 12 on a rounded rect, named `col:1`. */
  const column = Visual.column([cardB, Visual.text("note", { size: 12 })], { gap: 10 }).pipe(
    Visual.pad(12),
    Visual.withBackdrop(Visual.rect({ radius: 12 })),
    Visual.withId("col:1")
  )

  it("withId names the part every mark it holds draws, the innermost id first; a leaf's id is its part", () => {
    const scene = sync(column)
    // In drawing order: the column's backdrop, the card's backdrop and letter, the note.
    expect(Array.map(scene.marks, (m) => [m._tag, m.part])).toEqual([
      ["Rect", "col:1"],
      ["Rect", "card:b"],
      ["Text", "card:b"],
      ["Text", "col:1"]
    ])
    const leaf = sync(Visual.rect({ width: 10, height: 10 }).pipe(Visual.withId("r")))
    expect(Array.map(leaf.marks, (m) => [m.id, m.part])).toEqual([["r", "r"]])
    // With no id, no part: as before.
    expect(Array.map(sync(Visual.text("b", { size: 14 })).marks, (m) => m.part)).toEqual([undefined])
  })

  /**
   * The card starts at (12, 12) in the column's inset, 40 tall: (20, 30) is on it, clear of its rounded corners and of
   * its letter (from x 26); (6, 40) is in the inset beside it, clear of the column's corners.
   */
  it("a press finds the part named: the card on the card, the column in its inset", () => {
    const scene = sync(column)
    const partAt = (x: number, y: number) => Option.map(Scene.hit(scene, { x, y }, 0), (m) => m.part)
    expect([partAt(20, 30), partAt(6, 40)]).toEqual([Option.some("card:b"), Option.some("col:1")])
  })
})

describe("Visual: ids (a mark numbered under the id above it, no id drawn twice)", () => {
  const box = () => Visual.rect({ width: 20, height: 10, fill: "surface" })
  const named = (id: string) => box().pipe(Visual.withId(id))
  /** A card: two boxes in a column, given an id. */
  const card = (id: string) => Visual.column([box(), box()], { gap: 4 }).pipe(Visual.withId(id))
  const ids = (scene: Scene.Scene) => [Array.map(scene.marks, (m) => m.id), Array.map(scene.groups ?? [], (g) => g.id)]

  it("numbers a node's marks under its id, so cards reordered keep their marks' ids; with no id above, the root's", () => {
    expect(ids(sync(Visual.row([card("a"), card("b")], { gap: 8 })))).toEqual([["a.0", "a.1", "b.0", "b.1"], [
      "a",
      "b"
    ]])
    expect(ids(sync(Visual.row([card("b"), card("a")], { gap: 8 })))).toEqual([["b.0", "b.1", "a.0", "a.1"], [
      "b",
      "a"
    ]])
    expect(ids(sync(Visual.row([box(), box()], { gap: 8 })))).toEqual([["v.0", "v.1"], []])
  })

  it("draws an id given twice, and a number an id given spells, apart: each the first #n nothing holds", () => {
    expect(ids(sync(Visual.row([card("a"), card("a")], { gap: 8 })))).toEqual([
      ["a.0", "a.1", "a#2.0", "a#2.1"],
      ["a", "a#2"]
    ])
    // The second box is numbered v.1 under the root, which the first box was given.
    expect(ids(sync(Visual.row([named("v.1"), box()], { gap: 8 })))).toEqual([["v.1", "v.1#2"], []])
  })

  it.effect("a live pose or paint given by an id given twice reaches both; by the id one is drawn with, that one", () =>
    Effect.gen(function*() {
      const cards = yield* Visual.prepare(Visual.row([card("a"), card("a")], { gap: 8 }))
      const posed = (key: string) =>
        Array.map(
          Visual.evaluate(cards, { poses: new Map([[key, { x: 5 }]]) }).groups ?? [],
          (g) => [g.id, g.pose !== undefined]
        )
      expect([posed("a"), posed("a#2")]).toEqual([[["a", true], ["a#2", true]], [["a", false], ["a#2", true]]])
      const boxes = yield* Visual.prepare(Visual.row([named("a"), named("a")], { gap: 8 }))
      const painted = (key: string) =>
        Array.map(
          Visual.evaluate(boxes, { paints: new Map([[key, { fill: "accent" }]]) }).marks,
          (m) => [m.id, m.paint?.fill]
        )
      expect([painted("a"), painted("a#2")]).toEqual([
        [["a", "accent"], ["a#2", "accent"]],
        [["a", "surface"], ["a#2", "accent"]]
      ])
      // Two connectors given one id, between three boxes in a row.
      const [p, q, r] = [Visual.ref("p"), Visual.ref("q"), Visual.ref("r")]
      const lines = yield* Visual.prepare(
        Visual.row([box().pipe(Visual.bind(p)), box().pipe(Visual.bind(q)), box().pipe(Visual.bind(r))], { gap: 30 })
          .pipe(Visual.withOverlay([
            Visual.connect(p.right, q.left, { id: "c", stroke: "border", arrow: "none" }),
            Visual.connect(q.right, r.left, { id: "c", stroke: "border", arrow: "none" })
          ]))
      )
      const stroked = (key: string) =>
        Array.flatMap(
          Visual.evaluate(lines, { paints: new Map([[key, { stroke: "accent" }]]) }).marks,
          (m) => (m._tag === "Path" ? [[m.id, m.paint?.stroke]] : [])
        )
      expect([stroked("c"), stroked("c#2")]).toEqual([
        [["c", "accent"], ["c#2", "accent"]],
        [["c", "border"], ["c#2", "accent"]]
      ])
    }).pipe(Effect.provide(Testing.fixedText())))
})

describe("Visual: a backdrop's own size (curation/01's RectOptions: a width inside withBackdrop is the rect's own)", () => {
  /** G3's card: the letter b on the standard look's 20 px line, padded 14 × 10 (so 40 tall), on a rect 160 wide. */
  const card = Visual.text("b", { size: 14 }).pipe(
    Visual.pad({ x: 14, y: 10 }),
    Visual.withBackdrop(Visual.rect({ width: 160, radius: 8 }))
  )

  const rects = (scene: Scene.Scene) =>
    Array.flatMap(scene.marks, (m) => (m._tag === "Rect" ? [[m.x, m.y, m.width, m.height]] : []))

  it("a backdrop rectangle's width and least height size the pair, the visual at its top left", () => {
    const one = sync(card)
    expect([one.width, one.height, rects(one)]).toEqual([160, 40, [[0, 0, 160, 40]]])
    expect(Array.map(one.marks, (m) => (m._tag === "Text" ? m.x : undefined))).toEqual([undefined, 14])
    // G3's column: one card inset 12 (184 × 64 by its content) on a rect 184 wide and at least 240 tall.
    const column = sync(
      Visual.column([card], { gap: 10 }).pipe(
        Visual.pad(12),
        Visual.withBackdrop(Visual.rect({ width: 184, minHeight: 240, radius: 12 }))
      )
    )
    expect([column.width, column.height, rects(column)]).toEqual([184, 240, [[0, 0, 184, 240], [12, 12, 160, 40]]])
  })

  it("a visual larger than its backdrop's own size keeps its size, the backdrop stretched to it; a bare rect, the host's", () => {
    const wide = sync(Visual.rect({ width: 200, height: 10 }).pipe(Visual.withBackdrop(Visual.rect({ width: 160 }))))
    expect([wide.width, wide.height, rects(wide)]).toEqual([200, 10, [[0, 0, 200, 10], [0, 0, 200, 10]]])
    const bare = sync(Visual.rect({ width: 30, height: 20 }).pipe(Visual.withBackdrop(Visual.rect({ radius: 4 }))))
    expect([bare.width, bare.height, rects(bare)]).toEqual([30, 20, [[0, 0, 30, 20], [0, 0, 30, 20]]])
  })
})
