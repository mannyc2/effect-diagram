/**
 * When a script's facts happen on the line planned for them: which moment of a move lands on the fact's time and how
 * the rest lies round it, what gives when there is too little room, what follows what, and what a fact that can't
 * happen leaves. A walk here is 600 ms: up to `lift` in 100, a quarter of the way there; to `touch` in 300, all of it;
 * then 200 more on the spot. A frame is 100 ms.
 */
import * as Manner from "@effect-diagram/motion/Manner"
import * as Move from "@effect-diagram/motion/Move"
import * as Page from "@effect-diagram/motion/Page"
import * as Script from "@effect-diagram/motion/Script"
import { expect, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { at10, page, pinning, spansOf, start, through, to, told, walker, wrong } from "./walker.ts"

const walk = through([
  { share: 0.25, length: 100, name: "lift" },
  { share: 1, length: 300, name: "touch" },
  { share: 1, length: 200 }
])

/** A walk that can hurry: 200 ms to `lift`, 20 at the least; 400 to `touch`, 300 at the least; then 100 more. */
const hurried = through([
  { share: 0.25, length: Move.length(200, { min: 20 }), name: "lift" },
  { share: 1, length: Move.length(400, { min: 300 }), name: "touch" },
  { share: 1, length: Move.length(100, { min: 10 }) }
])

layer(Page.layerOf(page))("a fact with a time", (it) => {
  const pins: ReadonlyArray<readonly [name: string, leaves: number, moments: ReadonlyArray<unknown>]> = [
    ["start", 1000, [["start", 0, 1000, true], ["lift", 0, 1100, false], ["touch", 0, 1400, false]]],
    ["lift", 900, [["lift", 0, 1000, true], ["touch", 0, 1300, false]]],
    ["touch", 600, [["lift", 0, 700, false], ["touch", 0, 1000, true]]],
    ["end", 400, [["lift", 0, 500, false], ["touch", 0, 800, false], ["end", 0, 1000, true]]]
  ]
  it.effect.each(pins)(
    "lands its move's `%s` on it, the rest of the move round it",
    ([name, leaves, moments]) =>
      Effect.gen(function*() {
        const line = yield* Script.plan(Script.make([Script.at(1000, to("far"))]), walker(walk, pinning(name)), start)
        expect(told(line)).toEqual(moments)
        expect(spansOf(line)).toEqual([[leaves, leaves + 600]])
        expect(Duration.toMillis(line.duration)).toBe(leaves + 600)
        expect(wrong(line)).toEqual([])
        // It waits where it is until it leaves, and half-way from `lift` to `touch` it has gone 0.625 of (400, 220).
        expect(yield* line.at(leaves - 1)).toEqual(start)
        expect(yield* line.at(leaves + 250)).toEqual({ x: 250, y: 137.5, lamp: 0 })
      }).pipe(at10)
  )

  it.effect("lands the end of its move when nothing says which moment, or no key has the one that is asked for", () =>
    Effect.gen(function*() {
      const script = Script.make([Script.at(1000, to("far"))])
      const lands = [["lift", 0, 500, false], ["touch", 0, 800, false], ["end", 0, 1000, true]]
      const plain = yield* Script.plan(script, walker(walk), start)
      expect([told(plain), wrong(plain)]).toEqual([lands, []])
      const asked = yield* Script.plan(script, walker(walk, pinning("leap")), start)
      expect([told(asked), wrong(asked)]).toEqual([lands, [["script/unknown-moment", "/0"]]])
      expect(asked.problems[0]?.message).toContain("leap")
    }).pipe(at10))

  it.effect("goes to the first frame at or after it", () =>
    Effect.gen(function*() {
      const landing = (time: number) =>
        Effect.map(
          Script.plan(Script.make([Script.at(time, to("far"))]), walker(walk, pinning("touch")), start),
          (line) => Array.map(line.moments, (m) => [m.name, Duration.toMillis(m.time), m.frame, m.pinned])
        )
      expect(yield* landing(1000)).toEqual([["lift", 700, 7, false], ["touch", 1000, 10, true]])
      expect(yield* landing(1001)).toEqual([["lift", 800, 8, false], ["touch", 1100, 11, true]])
      expect(yield* landing(1099)).toEqual([["lift", 800, 8, false], ["touch", 1100, 11, true]])
    }).pipe(at10))

  it.effect("counts the frames its move stops for on the way there, and stops for those of its own moment after it", () =>
    Effect.gen(function*() {
      const stopping = through([
        { share: 0.25, length: 100, name: "lift", freeze: 2 },
        { share: 1, length: 300, name: "touch", freeze: 1 },
        { share: 1, length: 200 }
      ])
      const line = yield* Script.plan(
        Script.make([Script.at(1000, to("far"))]),
        walker(stopping, pinning("touch")),
        start
      )
      // 100 to `lift`, two frames there, 300 to `touch` at 1000; a frame there, then 200 more.
      expect(told(line)).toEqual([["lift", 0, 500, false], ["touch", 0, 1000, true]])
      expect(spansOf(line)).toEqual([[400, 1300]])
      expect(yield* line.at(500)).toEqual({ x: 100, y: 55, lamp: 0 })
      expect(yield* line.at(699)).toEqual({ x: 100, y: 55, lamp: 0 })
      expect(yield* line.at(850)).toEqual({ x: 250, y: 137.5, lamp: 0 })
    }).pipe(at10))

  // To be at `touch` in 500 or 400 ms both stretches up to it shrink by one share, neither below its least; the rest
  // of the move keeps its length. At the least it is there in 320.
  const short: ReadonlyArray<readonly [time: number, lift: number, touch: number, late: ReadonlyArray<unknown>]> = [
    [600, 200, 600, []],
    [500, 500 / 3, 500, []],
    [400, 100, 400, []],
    [300, 20, 320, [{ late: 20, keys: ["lift", "touch"] }]]
  ]
  it.effect.each(short)(
    "%i ms from the start, hurries what comes before its moment",
    ([time, lift, touch, late]) =>
      Effect.gen(function*() {
        const line = yield* Script.plan(
          Script.make([Script.at(time, to("far"))]),
          walker(hurried, pinning("touch")),
          start
        )
        const [first, second] = line.moments
        expect(first && Duration.toMillis(first.time)).toBeCloseTo(lift, 5)
        expect(second && Duration.toMillis(second.time)).toBeCloseTo(touch, 5)
        expect(second?.pinned).toBe(late.length === 0)
        expect(Duration.toMillis(line.duration)).toBeCloseTo(touch + 100, 5)
        expect(Array.map(line.problems, (p) => p.expected)).toEqual(late)
        expect(wrong(line)).toEqual(Array.map(late, () => ["script/no-room", "/0"]))
      }).pipe(at10)
  )
})

layer(Page.layerOf(page))("facts one after another", (it) => {
  const lands = walker(walk)

  it.effect("a fact with no time leaves when the change before it ends, or as long after as its actor holds", () =>
    Effect.gen(function*() {
      const script = Script.make([Script.at(1000, to("near")), Script.after(to("far")), Script.after(to("near"))])
      expect(spansOf(yield* Script.plan(script, lands, start))).toEqual([[400, 1000], [1000, 1600], [1600, 2200]])
      const holding = walker(walk, { hold: Duration.millis(250) })
      expect(spansOf(yield* Script.plan(script, holding, start))).toEqual([[400, 1000], [1250, 1850], [2100, 2700]])
      // One with a time doesn't wait for that.
      const timed = Script.make([Script.at(1000, to("near")), Script.at(1700, to("far"))])
      const line = yield* Script.plan(timed, holding, start)
      expect([spansOf(line), wrong(line)]).toEqual([[[400, 1000], [1100, 1700]], []])
    }).pipe(at10))

  it.effect("a fact said earlier than the one before it follows that one, and says so", () =>
    Effect.gen(function*() {
      const line = yield* Script.plan(
        Script.make([Script.at(1000, to("near")), Script.at(800, to("far")), Script.at(1900, to("near"))]),
        lands,
        start
      )
      expect(wrong(line)).toEqual([["script/pin-order", "/1"], ["script/no-room", "/2"]])
      expect(line.problems[0]?.related).toEqual(["/0"])
      // The last one waits for the body: it is 300 ms late, for it can't leave before 1600.
      expect(spansOf(line)).toEqual([[400, 1000], [1000, 1600], [1600, 2200]])
      expect(line.problems[1]?.expected).toEqual({ late: 300, keys: ["lift", "touch"] })
    }).pipe(at10))

  it.effect("two facts at one time are in order: the second has no room, and comes as soon as it can", () =>
    Effect.gen(function*() {
      const line = yield* Script.plan(
        Script.make([Script.at(1000, to("near")), Script.at(1000, to("far"))]),
        lands,
        start
      )
      expect(wrong(line)).toEqual([["script/no-room", "/1"]])
      expect(line.problems[0]?.expected).toEqual({ late: 600, keys: ["lift", "touch"] })
      expect(spansOf(line)).toEqual([[400, 1000], [1000, 1600]])
    }).pipe(at10))

  it.effect("a manner is told the time from when its actor is free to the fact's, none left as 0, and no end without one", () =>
    Effect.gen(function*() {
      // It takes all the time there is; 150 ms when there is none, 200 when nothing says how much.
      const filling: Script.Manner<Parameters<typeof lands.draw>[0]> = (from, goal, room) => {
        const length = Duration.isFinite(room.length) ? Duration.toMillis(room.length) : 200
        return through([{ share: 1, length: length === 0 ? 150 : length }])(from, goal, room)
      }
      const line = yield* Script.plan(
        Script.make([
          Script.at(700, to("near")),
          Script.at(1200, to("far")),
          Script.at(1200, to("near")),
          Script.after(to("far"))
        ]),
        walker(filling),
        start
      )
      expect(spansOf(line)).toEqual([[0, 700], [700, 1200], [1200, 1350], [1350, 1550]])
    }).pipe(at10))
})

layer(Page.layerOf(page))("a fact that can't happen, or changes nothing", (it) => {
  it.effect("a fact its actor doesn't know, or on a part the page lacks, is told and moves nothing", () =>
    Effect.gen(function*() {
      const isTyped = Script.Fact.guards.Typed
      const illiterate = walker(walk, {
        facts: Script.Fact.pipe(Schema.check(Schema.makeFilter((fact) => !isTyped(fact))))
      })
      const line = yield* Script.plan(
        Script.make([
          Script.at(300, Script.Typed.make({ part: "near", text: "hello" })),
          Script.at(500, to("elsewhere")),
          Script.at(1200, to("far"))
        ]),
        illiterate,
        start
      )
      expect(wrong(line)).toEqual([["script/unknown-fact", "/0"], ["script/unknown-part", "/1"]])
      expect(line.problems[0]?.message).toContain("Typed")
      expect(line.problems[1]?.message).toContain("elsewhere")
      expect(line.states).toEqual([start, start, { x: 400, y: 220, lamp: 0 }])
      expect(spansOf(line)).toEqual([[600, 1200]])
      expect(line.spans[0]).toMatchObject({ fact: 2, part: "far" })
    }).pipe(at10))

  it.effect("a manner with no such way gives way to a blend, whose end is on the fact's time", () =>
    Effect.gen(function*() {
      const swimming = Manner.by({ stroll: walk }, walk)
      const line = yield* Script.plan(
        Script.make([Script.at(1000, to("far", "swim"))]),
        walker(swimming, pinning("touch")),
        start
      )
      // A blend has no `touch`: that isn't said, for the way is what was wrong.
      expect(wrong(line)).toEqual([["script/unknown-way", "/0"]])
      expect(told(line)).toEqual([["end", 0, 1000, true]])
      expect(yield* line.at(1000)).toEqual({ x: 400, y: 220, lamp: 0 })
    }).pipe(at10))

  it.effect("a fact that changes nothing tells its moment on its time, while its actor is still on the way", () =>
    Effect.gen(function*() {
      // Blending from a state to itself is a move that goes nowhere; the walk before it is on from 1000 to 1600.
      const strolls: typeof walk = (from, goal, room) =>
        from.x === goal.x ? Manner.blend<typeof from>()(from, goal, room) : walk(from, goal, room)
      const press = Script.Pressed.make({ part: "far", id: "again" })
      const script = Script.make([Script.at(1000, to("far")), Script.at(1200, press)])
      const line = yield* Script.plan(script, walker(strolls, pinning("start")), start)
      expect(told(line)).toEqual([
        ["start", 0, 1000, true],
        ["lift", 0, 1100, false],
        ["touch", 0, 1400, false],
        ["start", 1, 1200, true]
      ])
      expect(line.moments[3]?.id).toBe("again")
      expect(spansOf(line)).toEqual([[1000, 1600]])
      expect(yield* line.at(1250)).toEqual({ x: 250, y: 137.5, lamp: 0 })
      // With no moment asked for it is the end that is told.
      const ending = yield* Script.plan(script, walker(strolls), start)
      expect(told(ending)[3]).toEqual(["end", 1, 1200, true])
    }).pipe(at10))

  it.effect("a change at no length comes on its time, or as soon as its actor is free", () =>
    Effect.gen(function*() {
      const jumps: typeof walk = (from, goal, room) =>
        from.lamp === goal.lamp ? walk(from, goal, room) : Effect.succeed(Move.make(from, [Move.key(goal)]))
      const line = yield* Script.plan(
        Script.make([
          Script.at(300, Script.Posed.make({ name: "lit" })),
          Script.at(1000, to("far")),
          Script.at(1000, Script.Posed.make({ name: "dark" }))
        ]),
        walker(jumps, pinning("touch")),
        start
      )
      expect(wrong(line)).toEqual([["script/unknown-moment", "/0"], ["script/unknown-moment", "/2"]])
      expect(yield* line.at(299)).toEqual(start)
      expect(yield* line.at(300)).toEqual({ x: 0, y: 0, lamp: 1 })
      // The walk's end is at 1200: the lamp goes out then, not at 1000, so no time pinned it.
      expect((yield* line.at(1199)).lamp).toBe(1)
      expect(yield* line.at(1200)).toEqual({ x: 400, y: 220, lamp: 0 })
      expect(Array.last(told(line))).toEqual(Array.last([["end", 2, 1200, false]]))
    }).pipe(at10))
})
