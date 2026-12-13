import { describe, expect, it } from "@effect/vitest"
import * as Scene from "effect-diagram/Scene"
import * as Solver from "effect-diagram/Solver"
import * as Testing from "effect-diagram/testing"
import * as Text from "effect-diagram/Text"
import * as Visual from "effect-diagram/Visual"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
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
})
