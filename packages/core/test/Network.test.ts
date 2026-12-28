/** `Diagram.network`: a model drawn from its catalog alone. The type is a house, whose rooms stand on floors and are joined by
 * doors, and an engine puts each part where the test says. */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Part from "@effect-diagram/doc/Part"
import type * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { isRect, isText, measured } from "./fixtures.ts"
import { linesOf, middleOf, type Places, pointsOf, putting, roundOf, X, Y } from "./graphs.ts"
import { boxOf, drawnBy, look, wordsOf } from "./sheets.ts"

const named = { id: Part.Id, name: Schema.optionalKey(Schema.String) }
const House = Schema.Struct({
  title: Schema.optionalKey(Schema.String),
  doors: Schema.optionalKey(Part.collection(
    Schema.Struct({
      name: Schema.optionalKey(Schema.String),
      from: Part.ref(["rooms", "floors"], { end: "from" }),
      to: Part.ref(["rooms", "floors"], { end: "to" })
    }),
    { role: "edge", label: "name" }
  )),
  floors: Schema.optionalKey(Part.collection(
    Schema.Struct({ ...named, within: Schema.optionalKey(Part.ref("floors", { parent: true })) }),
    { role: "group", label: "name" }
  )),
  rooms: Schema.optionalKey(Part.collection(
    Schema.Struct({
      ...named,
      near: Schema.optionalKey(Part.ref("rooms")),
      floor: Schema.optionalKey(Part.ref("floors", { parent: true }))
    }),
    { role: "node", label: "name" }
  )),
  // Lines by their role, with no ends to draw them between.
  wires: Schema.optionalKey(Part.collection(Schema.Struct(named), { role: "edge", label: "name" }))
})
type House = typeof House.Type

const draw = (model: House, places: Places = {}) =>
  Effect.provide(
    Diagram.draw(
      Diagram.make(House, {
        name: "house",
        drawing: Diagram.network(Part.catalog(House)),
        engines: [putting(places)],
        guide: { use: "Rooms.", avoid: "Gardens.", example: {} }
      }),
      model,
      { look }
    ),
    measured
  )
/** The parts drawn as boxes in a role, in turn. */
const boxes = (scene: Scene.Scene, role: Scene.Role) =>
  Array.dedupe(Array.flatMap(scene.marks, (m) => (isRect(m) && m.role === role && m.part ? [m.part] : [])))

describe("a part of a network", () => {
  it.effect("is a box where the engine puts it, with its label, or its id where it has none", () =>
    Effect.gen(function*() {
      const rooms = [{ id: "hall", name: "Great hall" }, { id: "bath", name: "" }, { id: "attic" }]
      const { problems, scene } = yield* draw({ title: "T", rooms }, {
        nodes: { hall: [60, 40], bath: [200, 90], attic: [330, 70] }
      })
      expect(boxes(scene, "node")).toEqual(["rooms/hall", "rooms/bath", "rooms/attic"])
      expect(Array.map(rooms, ({ id }) => middleOf(boxOf(scene, `rooms/${id}`)))).toEqual([[60, 40], [200, 90], [
        330,
        70
      ]])
      expect(Array.map(rooms, ({ id }) => wordsOf(scene, `rooms/${id}`).lines)).toEqual([["Great hall"], ["bath"], [
        "attic"
      ]])
      expect(problems).toEqual([])
    }))

  it.effect("is a frame round the parts that name it as their parent, with its label as the caption", () =>
    Effect.gen(function*() {
      const { problems, scene } = yield* draw({
        title: "T",
        floors: [{ id: "low", name: "Ground" }, { id: "up", within: "low" }, { id: "roof" }],
        rooms: [{ id: "hall", floor: "low" }, { id: "bath", floor: "up", near: "hall" }, { id: "shed", near: "hall" }]
      }, {
        groups: { low: [0, 0, 300, 200], up: [20, 60, 150, 120] },
        nodes: { hall: [240, 100], bath: [90, 130], shed: [360, 40], roof: [360, 120] }
      })
      expect([boxes(scene, "group"), boxes(scene, "node")])
        .toEqual([["floors/low", "floors/up"], ["floors/roof", "rooms/hall", "rooms/bath", "rooms/shed"]])
      expect(boxOf(scene, "floors/up", "group")).toMatchObject({ x: X + 20, y: Y + 60, width: 150, height: 120 })
      const captions = Array.flatMap(
        ["low", "up"],
        (id) => Array.flatMap(scene.marks, (m) => (isText(m) && m.part === `floors/${id}` ? m.lines : []))
      )
      expect(captions).toEqual(["Ground", "up"])
      expect(problems).toEqual([])
    }))

  it.effect("is a line with an arrow at its end and its label on it, where it names both its ends", () =>
    Effect.gen(function*() {
      const model: House = {
        title: "T",
        rooms: [{ id: "hall" }, { id: "low" }],
        floors: [{ id: "low" }],
        doors: [{ from: "hall", to: "low", name: "oak" }, { from: "low", to: "hall" }]
      }
      const { scene } = yield* draw(model, {
        nodes: { hall: [50, 40], low: [250, 90] },
        lines: { "hall->low": [50, 60, 50, 90, 90, 90, 220, 90] }
      })
      const [line, head, ...more] = linesOf(scene, "doors/hall->low")
      expect(pointsOf(line).slice(0, 2)).toEqual([X + 50, Y + 60])
      // Its arrow points right, at the box it ends at: the tip is the head's rightmost point.
      expect([roundOf(head)[0] ?? 0, more.length]).toEqual([expect.closeTo(X + 220 - (roundOf(head)[2] ?? 0), 3), 0])
      expect(wordsOf(scene, "doors/hall->low").lines).toEqual(["oak"])
      expect(drawnBy(scene, "doors/low->hall", "label")).toEqual([])
    }))

  it.effect("is a box where its list is of lines that have no ends", () =>
    Effect.gen(function*() {
      const { problems, scene } = yield* draw({ wires: [{ id: "red", name: "Live" }] })
      expect([boxes(scene, "node"), wordsOf(scene, "wires/red").lines, problems]).toEqual([["wires/red"], ["Live"], []])
    }))
})

describe("a network", () => {
  it.effect("is titled as its model is, and says it is one", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw({ title: "Home", rooms: [{ id: "hall" }] })
      expect([scene.type, scene.title, scene.engine]).toEqual(["network", "Home", "put"])
      expect(Array.flatMap(scene.marks, (m) => (isText(m) && m.role === "title" ? m.lines : []))).toEqual([
        "Home"
      ])
    }))

  const rooms = [{ id: "hall" }]
  const left: ReadonlyArray<readonly [string, House, at: string, message: string]> = [
    [
      "a line that names no part where it ends",
      { rooms, doors: [{ from: "hall", to: "moon" }] },
      "/doors/hall->moon",
      "the line doors/hall->moon names no part at one end"
    ],
    [
      "a line that names no part where it starts",
      { rooms, doors: [{ from: "moon", to: "hall" }] },
      "/doors/moon->hall",
      "the line doors/moon->hall names no part at one end"
    ],
    [
      "a parent that is no part",
      { rooms: [{ id: "hall", floor: "moon" }] },
      "/rooms/hall/floor",
      "rooms/hall sits in moon, which names no part: drawn outside"
    ],
    [
      "a parent that is the part",
      { floors: [{ id: "low", within: "low" }] },
      "/floors/low/within",
      "floors/low would sit inside itself: drawn outside"
    ],
    [
      "a parent that the part holds, two floors up",
      {
        floors: [{ id: "low", within: "up" }, { id: "up", within: "roof" }, { id: "roof", within: "low" }]
      },
      "/floors/roof/within",
      "floors/roof would sit inside itself: drawn outside"
    ]
  ]
  for (const [name, model, at, message] of left) {
    it.effect(`leaves out and says ${name}`, () =>
      Effect.gen(function*() {
        const { problems } = yield* draw(model, { groups: { up: [0, 0, 90, 80], roof: [0, 0, 99, 95] } })
        expect(Array.filter(problems, (p) => p.code === "omitted")).toMatchObject([{ at, message }])
      }))
  }
})
