/**
 * What motion reads ahead of its frames: a state's guard compiled from its Schema, which must say what `Schema.is`
 * says; the turns a target's reveals and hides take; and the contacts and holds a film finds by halving.
 */
import { expect, it } from "@effect/vitest"
import * as Film from "@effect-diagram/motion/Film"
import * as Mix from "@effect-diagram/motion/Mix"
import * as Motion from "@effect-diagram/motion/Motion"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Script from "@effect-diagram/motion/Script"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"

const Point = Schema.Struct({ x: Schema.Finite, y: Schema.Finite })

it("a state's guard says what Schema.is says, of kinds it compiles and kinds it asks", () => {
  const schemas: ReadonlyArray<Schema.Codec<unknown, unknown>> = [
    Schema.Finite,
    Schema.Int,
    Schema.NonEmptyString,
    Schema.Boolean,
    Schema.Literals(["a", "b"]),
    Schema.Struct({}),
    Point,
    Point.check(Schema.makeFilter((p) => p.x <= p.y)),
    Schema.Struct({ a: Schema.optionalKey(Schema.Finite), at: Point }),
    Schema.Struct({ a: Schema.optional(Schema.Finite), b: Schema.Boolean }),
    Schema.Struct({ x: Schema.Finite.check(Schema.isGreaterThan(0), Schema.isLessThan(10)) }),
    Schema.Struct({ toString: Schema.Finite }),
    Schema.Struct({ x: Schema.NullOr(Schema.Finite) }),
    Schema.Array(Schema.Finite),
    Schema.Record(Schema.String, Schema.Finite)
  ]
  const values: ReadonlyArray<unknown> = [
    0,
    5,
    1.5,
    NaN,
    Infinity,
    "",
    "a",
    true,
    null,
    undefined,
    [],
    [1],
    {},
    { x: 1, y: 2 },
    { x: 2, y: 1, z: 3 },
    { x: 50 },
    { x: NaN, y: 1 },
    { x: 1, y: undefined },
    { x: null },
    { at: { x: 1, y: 2 } },
    { a: undefined, at: { x: 1, y: 2 } },
    { a: 1, at: { x: 1, y: "2" } },
    { a: undefined, b: true },
    { toString: 1 }
  ]
  for (const schema of schemas) {
    const mixer = Mix.fromSchema(schema)
    expect(Array.map(values, mixer.is)).toEqual(Array.map(values, Schema.is(schema)))
  }
})

it("a blend that leaves the state's checks is one of its ends", () => {
  // Off the circle's rim, as any blend of two points of it is.
  const Rim = Point.check(Schema.makeFilter((p) => Math.abs(Math.hypot(p.x, p.y) - 1) < 1e-9))
  const mixer = Mix.fromSchema(Rim)
  const a = { x: 1, y: 0 }
  const b = { x: 0, y: 1 }
  expect([mixer.mix(a, b, 0.3), mixer.mix(a, b, 0.7)]).toEqual([a, b])
})

const box: Scene.Scene = {
  ...Scene.empty(100, 100),
  marks: [{ _tag: "Ellipse", id: "a", role: "node", cx: 50, cy: 50, rx: 10, ry: 10 }]
}

it("a target turns on the reveals and hides that change it, each from its own start", () => {
  const act = (_tag: "Reveal" | "Hide", time: number): Motion.Step => ({
    _tag,
    targets: ["a"],
    duration: 100,
    preset: "fade",
    start: { _tag: "At", time }
  })
  const m = Motion.timeline([
    { _tag: "Show", scene: box },
    act("Reveal", 100),
    act("Reveal", 150),
    act("Hide", 300),
    act("Hide", 350),
    act("Reveal", 350)
  ])
  const opacity = (time: number) =>
    Option.match(Array.head(m.sample(time).marks), {
      onNone: () => undefined,
      onSome: (mark) => mark.paint?.opacity ?? 1
    })
  expect([opacity(99), opacity(200), opacity(299)]).toEqual([undefined, 1, 1])
  // The reveal at 150 finds it on its way in, and the hide at 350 on its way out: neither starts it again.
  expect(opacity(175)).toBeGreaterThan(0.5)
  expect(opacity(340)).toBeLessThan(1)
  // The reveal at 350 takes over from the hide at its own start.
  expect(opacity(350)).toBe(0)
  expect(opacity(450)).toBe(1)
})

it("shows at one time: the last given shows, from that time on", () => {
  const show = (id: string, time: number): Motion.Step => ({
    _tag: "Show",
    scene: { ...box, marks: Array.map(box.marks, (m) => ({ ...m, id })) },
    transition: { duration: 0 },
    start: { _tag: "At", time }
  })
  const m = Motion.timeline([show("a", 0), show("b", 100), show("c", 100)])
  const shown = (time: number) => Array.map(m.sample(time).marks, (mark) => mark.id)
  expect([shown(-1), shown(99.9), shown(100), shown(5000)]).toEqual([["a"], ["a"], ["c"], ["c"]])
})

it.effect("a film's frame has every contact due on it, in order, and what an earlier frame gripped", () =>
  Effect.gen(function*() {
    const contact = (frame: number, fact: Script.ContactFact) => ({
      fact,
      index: 0,
      time: Duration.zero,
      frame: Script.Frame.make(frame),
      point: { x: frame, y: 0 },
      force: 0
    })
    const pressed = Script.Pressed.make({ part: "p" })
    const film = Film.make({
      cast: [{
        name: "hand",
        duration: Duration.millis(200),
        moments: [],
        spans: [],
        contacts: [
          contact(2, pressed),
          contact(3, Script.Held.make({ part: "p" })),
          contact(3, pressed),
          contact(5, pressed),
          contact(7, Script.Dropped.make({ part: "p" })),
          contact(9, pressed)
        ],
        scene: () => Effect.succeed(box),
        point: () => Effect.succeedNone
      }],
      width: 100,
      height: 100
    })
    const due = yield* Effect.forEach(Array.range(0, 10), (i) => Film.inputsOn(film, i), { concurrency: 1 })
    expect(Array.map(due, (d) => d.cues.length)).toEqual([0, 0, 1, 2, 0, 1, 0, 1, 0, 1, 0])
    expect(Array.map(due[3]?.cues ?? [], (c) => c.fact._tag)).toEqual(["Held", "Pressed"])
    expect(Array.map(due, (d) => Option.isSome(d.move))).toEqual(
      Array.map(Array.range(0, 10), (i) => i > 3 && i <= 7)
    )
  }))
