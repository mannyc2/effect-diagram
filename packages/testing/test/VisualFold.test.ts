/**
 * A visual as JSON and back (`fold`, `unfold`): what is read back draws the same and writes the same, which is JSON that
 * says the same, whatever the order of its keys; and what cannot be read is refused by name. And the law that no drawing
 * gives one id to two of its marks (`idsOnce`).
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Visual from "@effect-diagram/scene/Visual"
import * as Testing from "@effect-diagram/testing/testing"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import { measured } from "./boxes.ts"

const { fold, unfold } = Testing.DiagramLaws
/** What a JSON text says. */
const readJson = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Unknown))

const box = (id: string, width: number, height: number): Scene.Scene => ({
  ...Scene.empty(width, height),
  marks: [{ _tag: "Rect", id, role: "node", part: `nodes/${id}`, x: 0, y: 0, width, height, paint: { fill: "#abc" } }]
})
const leaf = (id: string, width: number, height: number) => Visual.fromScene(box(id, width, height))

/** A layout of one's own: its first child at (7, 3), in a box 90 by 60. */
const shelf: Testing.DiagramLaws.Registered = {
  version: 4,
  solve: () => ({ size: { width: 90, height: 60 }, positions: new Map([["one", { x: 7, y: 3 }]]) })
}
const SHELF: Testing.DiagramLaws.Registry = new Map([["shelf", shelf]])
const shelved = Visual.customLayout({
  key: "shelf",
  version: 4,
  solve: shelf.solve,
  children: [{ id: "one", visual: leaf("a", 30, 10).pipe(Visual.bind(Visual.ref("nodes/a"))) }]
})

describe("a visual read back from its JSON", () => {
  const A = leaf("a", 30, 10)
  const B = leaf("b", 20, 40)
  const visuals: ReadonlyArray<readonly [string, Visual.Visual]> = [
    ["nothing", Visual.empty],
    ["a drawing", A],
    ["a drawing under an id", Visual.fromScene(box("a", 30, 10), { id: "own" })],
    [
      "a drawing with its names and its place, on a canvas",
      Visual.canvas([
        A.pipe(Visual.bind(Visual.ref("nodes/a")), Visual.bind(Visual.ref("other")), Visual.place({ x: 11, y: 5 })),
        B.pipe(Visual.bind(Visual.ref("nodes/b")), Visual.place({ x: 50, y: 9 }))
      ])
    ],
    ["a canvas of a size, by its solver", Visual.canvas([A], { width: 120, height: 70, solver: "layered" })],
    ["a drawing on a backdrop", A.pipe(Visual.withBackdrop(B))],
    [
      "a drawing on a canvas for a backdrop",
      A.pipe(Visual.withBackdrop(
        Visual.canvas([B.pipe(Visual.bind(Visual.ref("nodes/b")), Visual.place({ x: 4, y: 2 }))], { solver: "layered" })
      ))
    ],
    ["a drawing on a backdrop with one of its own", A.pipe(Visual.withBackdrop(B.pipe(Visual.withBackdrop(A))))],
    ["a layout of one's own", shelved]
  ]
  for (const [name, visual] of visuals) {
    it.effect(`draws and writes the same: ${name}`, () =>
      measured(Effect.gen(function*() {
        const back = Result.getOrThrow(unfold(fold(visual), SHELF))
        expect(yield* readJson(fold(back))).toEqual(yield* readJson(fold(visual)))
        const was = yield* Visual.prepare(visual)
        const now = yield* Visual.prepare(back)
        expect(now.scene).toEqual(was.scene)
        for (const key of ["nodes/a", "nodes/b", "other"]) expect(now.boxOf(key), key).toEqual(was.boxOf(key))
        expect(Visual.audit(back)).toEqual(Visual.audit(visual))
      })))
  }

  it.effect("has its parts under their names, where they were placed", () =>
    measured(Effect.gen(function*() {
      const back = Result.getOrThrow(unfold(fold(shelved), SHELF))
      expect((yield* Visual.prepare(back)).boxOf("nodes/a")).toEqual(Option.some({ x: 7, y: 3, width: 30, height: 10 }))
      const placed = Visual.canvas([B.pipe(Visual.bind(Visual.ref("b")), Visual.place({ x: 50, y: 9 }))])
      const canvas = Result.getOrThrow(unfold(fold(placed), new Map()))
      expect((yield* Visual.prepare(canvas)).boxOf("b")).toEqual(Option.some({ x: 50, y: 9, width: 20, height: 40 }))
    })))
})

describe("what does not read back", () => {
  const scene = box("a", 30, 10)
  const custom = { _tag: "Custom", key: "shelf", version: 4, children: [] }
  const leafOf = { _tag: "FromScene", scene }
  const cases: ReadonlyArray<readonly [string, unknown, string]> = [
    ["a list", [], "a node is no object"],
    ["a node of no kind", {}, "a nameless node does not fold yet"],
    ["a kind no diagram's visual has", { _tag: "Row", children: [] }, "a Row node does not fold yet"],
    ["a canvas with no children", { _tag: "Canvas" }, "a container has no children"],
    [
      "a canvas with a child that does not read",
      { _tag: "Canvas", children: [{ _tag: "Row" }] },
      "a Row node does not fold yet"
    ],
    [
      "a node placed at an anchor",
      { _tag: "Empty", at: { ref: "a", side: "top" } },
      "a node is placed at an anchor, which does not fold"
    ],
    ["a layout with no key", { ...custom, key: undefined }, "a layout of one's own has no key"],
    ["a layout with no version", { ...custom, version: "4" }, "a layout of one's own has no key"],
    ["a layout not registered", { ...custom, key: "rack" }, "no layout is registered as rack"],
    ["a layout of another version", { ...custom, version: 3 }, "shelf is registered at 4, not 3"],
    ["a layout with no children", { ...custom, children: 2 }, "shelf has no children"],
    ["a layout with a child of no id", { ...custom, children: [{ visual: leafOf }] }, "a child of shelf has no id"],
    [
      "a layout with a child that does not read",
      { ...custom, children: [{ id: "one", visual: { _tag: "Row" } }] },
      "a Row node does not fold yet"
    ],
    [
      "a backdrop under other than a drawing",
      { _tag: "Backdrop", child: { _tag: "Empty" }, backdrop: leafOf },
      "a backdrop over other than a scene leaf does not fold yet"
    ],
    [
      "a backdrop under a drawing with an id",
      { _tag: "Backdrop", child: { ...leafOf, id: "own" }, backdrop: leafOf },
      "a backdrop over other than a scene leaf does not fold yet"
    ],
    ["no backdrop", { _tag: "Backdrop", child: leafOf }, "a node is no object"],
    [
      "a backdrop of another kind",
      { _tag: "Backdrop", child: leafOf, backdrop: { _tag: "Row" } },
      "a Row backdrop does not fold yet"
    ],
    [
      "a backdrop of no kind",
      { _tag: "Backdrop", child: leafOf, backdrop: {} },
      "a nameless backdrop does not fold yet"
    ],
    [
      "a backdrop placed at an anchor",
      { _tag: "Backdrop", child: leafOf, backdrop: { ...leafOf, at: { x: 1, y: 2, z: 3 } } },
      "a node is placed at an anchor, which does not fold"
    ],
    [
      "a canvas for a backdrop, with no children",
      { _tag: "Backdrop", child: leafOf, backdrop: { _tag: "Canvas" } },
      "a canvas has no children"
    ]
  ]
  for (const [name, json, why] of cases) {
    it(`says why: ${name}`, () => {
      expect(unfold(JSON.stringify(json), SHELF)).toEqual(Result.fail(why))
    })
  }

  const unread: ReadonlyArray<readonly [string, unknown, RegExp]> = [
    ["a drawing", { _tag: "FromScene", scene: { width: 1 } }, /^a scene leaf's scene does not read: ./],
    [
      "a drawing for a backdrop",
      { _tag: "Backdrop", child: leafOf, backdrop: { _tag: "FromScene", scene: 1 } },
      /^a scene leaf's scene does not read: ./
    ],
    [
      "a drawing on a backdrop",
      { _tag: "Backdrop", child: { _tag: "FromScene", scene: 1 }, backdrop: leafOf },
      /^a backdrop's host scene does not read: ./
    ]
  ]
  for (const [name, json, why] of unread) {
    it(`says why: ${name} whose scene does not read`, () => {
      const read = unfold(JSON.stringify(json), SHELF)
      expect(Result.isFailure(read) ? read.failure : "").toMatch(why)
    })
  }

  it("is a text that is no JSON", () => {
    expect(Result.isFailure(unfold("{", SHELF))).toBe(true)
  })
})

describe("idsOnce", () => {
  const { idsOnce } = Testing.VisualLaws

  it.effect("holds of the visuals it draws", () => measured(idsOnce({ runs: 5 })))

  const twice = (marks: ReadonlyArray<string>, groups: ReadonlyArray<string> = []): Scene.Scene => ({
    ...Scene.empty(50, 50),
    groups: Array.map(groups, (id) => ({ id })),
    marks: Array.flatMap(marks, (id) => box(id, 5, 5).marks)
  })
  const cases: ReadonlyArray<readonly [string, Scene.Scene, string]> = [
    ["two marks", twice(["a", "b", "c", "b", "c"]), "two marks are drawn with the id b"],
    ["two groups", twice(["a", "b"], ["g", "a", "g"]), "two groups are drawn with the id g"]
  ]
  for (const [name, scene, why] of cases) {
    it.effect(`fails on ${name} of one id, naming the drawing`, () =>
      measured(Effect.gen(function*() {
        const broke = yield* Effect.flip(idsOnce({ scenes: [["fine", twice(["a"], ["a"])], ["bad", scene]] }))
        expect(broke.message).toContain(why)
        expect(broke.law).toBe("idsOnce")
      })))
  }

  it.effect("holds of a mark and a group of one id", () =>
    measured(idsOnce({ scenes: [["fine", twice(["a", "b"], ["b", "c"])]] })))
})
