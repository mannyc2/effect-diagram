/**
 * What a planned line says at a time: the speed one stretch hands to the next, what moves while the actor holds, a
 * layer's part over the body's, where and how hard a contact is made, the moments inside a join, and the drawing of a
 * drawn actor. A frame is 100 ms.
 */
import * as Mix from "@effect-diagram/motion/Mix"
import * as Move from "@effect-diagram/motion/Move"
import * as Page from "@effect-diagram/motion/Page"
import * as Script from "@effect-diagram/motion/Script"
import * as Scene from "@effect-diagram/scene/Scene"
import { expect, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as Optic from "effect/Optic"
import * as Option from "effect/Option"
import { at10, even, mixer, page, pinning, spansOf, start, type State, through, to, told, walker } from "./walker.ts"

layer(Page.layerOf(page))("the speed a stretch ends with", (it) => {
  const spring = Mix.spring(mixer, { frequency: 1, damping: 1 })

  /** A spring once round a second that doesn't ring: `away` from its key and moving at `speed` px a second, `t` s on. */
  const left = (away: number, speed: number, t: number) =>
    (away + (speed + 2 * Math.PI * away) * t) * Math.exp(-2 * Math.PI * t)

  it.effect("goes into a spring after it, which runs on past the key and comes back", () =>
    Effect.gen(function*() {
      // (400, 220) in 500 ms is 800 and 440 px a second.
      const manner = through([{ share: 1, length: 500 }, { share: 1, length: 2000, join: spring }])
      const line = yield* Script.plan(Script.make([Script.after(to("far"))]), walker(manner), start)
      for (const t of [0.05, 0.1, 0.4]) {
        const { x, y } = yield* line.at(500 + t * 1000)
        expect(x).toBeCloseTo(400 + left(0, 800, t), 2)
        expect(y).toBeCloseTo(220 + left(0, 440, t), 2)
      }
    }).pipe(at10))

  it.effect("goes into the next fact's move, when that follows at once", () =>
    Effect.gen(function*() {
      const manner: Script.Manner<State> = (from, goal, room) =>
        through([goal.x === 100 ? { share: 1, length: 500 } : { share: 1, length: 2000, join: spring }])(
          from,
          goal,
          room
        )
      const script = Script.make([Script.after(to("near")), Script.after(to("far"))])
      const line = yield* Script.plan(script, walker(manner), start)
      // (100, 20) in 500 ms is 200 and 40 px a second; `far` is (300, 200) from there.
      const { x, y } = yield* line.at(600)
      expect(x).toBeCloseTo(400 + left(-300, 200, 0.1), 2)
      expect(y).toBeCloseTo(220 + left(-200, 40, 0.1), 2)
    }).pipe(at10))

  it.effect("is none after a stretch that slows to a stop, or a stop of some frames", () =>
    Effect.gen(function*() {
      const slowing = through([
        { share: 1, length: 500, join: Mix.join(mixer, "ease-out") },
        { share: 1, length: 2000, join: spring }
      ])
      const slowed = yield* Script.plan(Script.make([Script.after(to("far"))]), walker(slowing), start)
      // At its full speed it would be 29 px on after 50 ms, and 47 at the most.
      expect(Math.abs((yield* slowed.at(550)).x - 400)).toBeLessThan(2)
      expect(Math.abs((yield* slowed.at(660)).x - 400)).toBeLessThan(2)
      const stopping = through([{ share: 1, length: 500, freeze: 1 }, { share: 1, length: 2000, join: spring }])
      const stopped = yield* Script.plan(Script.make([Script.after(to("far"))]), walker(stopping), start)
      expect((yield* stopped.at(700)).x).toBeCloseTo(400, 6)
    }).pipe(at10))
})

layer(Page.layerOf(page))("what moves while an actor holds", (it) => {
  it.effect("is told how long it has held, and a move leaves from where that has got to", () =>
    Effect.gen(function*() {
      // It sinks a pixel each 10 ms it stands.
      const sinking = walker(through([{ share: 1, length: 400 }]), {
        idle: (state, time) => Effect.succeed({ ...state, y: state.y + Duration.toMillis(time) / 10 })
      })
      const line = yield* Script.plan(Script.make([Script.at(1000, to("far"))]), sinking, start)
      expect(yield* line.at(300)).toEqual({ x: 0, y: 30, lamp: 0 })
      // It leaves at 600, 60 down; half-way to (400, 220) from there is (200, 140).
      expect(yield* line.at(800)).toEqual({ x: 200, y: 140, lamp: 0 })
      expect(yield* line.at(1000)).toEqual({ x: 400, y: 220, lamp: 0 })
      expect(yield* line.at(1100)).toEqual({ x: 400, y: 230, lamp: 0 })
      // Before the line starts it hasn't held at all.
      expect(yield* line.at(-100)).toEqual(start)
    }).pipe(at10))
})

layer(Page.layerOf(page))("a layer over the body's move", (it) => {
  const lamp = Move.track(Optic.id<State>().key("lamp"), "lamp")
  const walk = through([
    { share: 0.25, length: 100, name: "lift" },
    { share: 1, length: 300, name: "touch" },
    { share: 1, length: 200 }
  ])
  type Lit = readonly [lamp: number, length: number, name?: string]
  /** The walk of 600 ms, its lamp going to these on the way. */
  const lit = (...keys: Array.NonEmptyReadonlyArray<Lit>): Script.Manner<State> => (from, goal, room) =>
    Effect.map(walk(from, goal, room), (move) =>
      Move.alongside(
        move,
        Move.layer(
          lamp,
          Array.map(keys, ([bright, length, name]) => Move.key({ ...goal, lamp: bright }, { length, join: even, name }))
        )
      ))
  const far = Script.make([Script.at(1000, to("far"))])
  const lampAt = <R>(line: Script.Line<State, R>, ...times: ReadonlyArray<number>) =>
    Effect.forEach(times, (t) => Effect.map(line.at(t), (s) => s.lamp), { concurrency: 1 })

  it.effect("runs from the fact's time when that is its start, and else ends there; with no time, from its turn", () =>
    Effect.gen(function*() {
      const leaving = yield* Script.plan(far, walker(lit([1, 200]), pinning("start")), start)
      expect(yield* lampAt(leaving, 1000, 1050, 1200, 1500)).toEqual([0, 0.25, 1, 1])
      const touching = yield* Script.plan(far, walker(lit([1, 200]), pinning("touch")), start)
      expect(yield* lampAt(touching, 800, 850, 1000, 1500)).toEqual([0, 0.25, 1, 1])
      const next = Script.make([Script.at(1000, to("near")), Script.after(to("far"))])
      const following = yield* Script.plan(next, walker(lit([1, 200], [0, 100])), start)
      // The first walk ends at 1000, its lamp out by then; the second's is lit from there.
      expect(yield* lampAt(following, 700, 900, 1000, 1050, 1200, 1300)).toEqual([0, 1, 0, 0.25, 1, 0])
      // The body goes its own way: half-way from `lift` to `touch` as ever.
      expect((yield* touching.at(850)).x).toBe(250)
    }).pipe(at10))

  it.effect("holds up what comes after it when it is longer than the body's move", () =>
    Effect.gen(function*() {
      const script = Script.make([Script.at(1000, to("far")), Script.after(to("near"))])
      const line = yield* Script.plan(script, walker(lit([1, 900]), pinning("start")), start)
      // The walk is over at 1600, its lamp at 1900; the next walk's lamp at 2800.
      expect(spansOf(line)).toEqual([[1000, 1600], [1900, 2500]])
      expect(Duration.toMillis(line.duration)).toBe(2800)
    }).pipe(at10))

  it.effect("lands a key named like a moment of the body's with it, those between by their share, the rest at their own", () =>
    Effect.gen(function*() {
      // `lift` is at 700 and `touch` at 1000. From 650 to 700; then 100 of 400 parts of the 300 ms; then 80 more.
      const named = lit([0.2, 50, "lift"], [0.4, 100], [0.8, 300, "touch"], [1, 80])
      const line = yield* Script.plan(far, walker(named, pinning("touch")), start)
      const at = yield* lampAt(line, 650, 675, 700, 737.5, 775, 887.5, 1000, 1040, 1080)
      const by = [0, 0.1, 0.2, 0.3, 0.4, 0.6, 0.8, 0.9, 1]
      expect(at).toEqual(Array.map(by, (n) => expect.closeTo(n, 9)))
      // One that would start before the line does starts with it.
      const early = yield* Script.plan(far, walker(lit([1, 5000, "lift"]), pinning("touch")), start)
      expect(yield* lampAt(early, 0, 175, 700)).toEqual([0, 0.25, 1])
    }).pipe(at10))

  it.effect("goes on from where one before it had got to, which it takes the place of", () =>
    Effect.gen(function*() {
      const rising = lit([0.9, 900])
      const out: Script.Manner<State> = (from, goal, room) =>
        from.lamp > 0
          ? Effect.succeed(
            Move.still(from).pipe(Move.alongside(Move.layer(lamp, [Move.key(goal, { length: 200, join: even })])))
          )
          : rising(from, goal, room)
      const script = Script.make([Script.at(1000, to("far")), Script.at(1300, Script.Posed.make({ name: "dark" }))])
      const line = yield* Script.plan(script, walker(out, pinning("start")), start)
      // By 1300 a third of 0.9 is lit; it is out 200 ms on, and stays so.
      const lamps = yield* lampAt(line, 1200, 1300, 1400, 1500, 1800)
      expect(lamps).toEqual(Array.map([0.2, 0.3, 0.15, 0, 0], (n) => expect.closeTo(n, 9)))
      expect((yield* line.at(1250)).x).toBe(250)
    }).pipe(at10))
})

layer(Page.layerOf(page))("contacts, moments and drawings", (it) => {
  const points = (s: State) => Effect.succeed(HashMap.make(["tip", { x: s.x + 5, y: s.y + 7 }]))
  const press = Script.make([
    Script.at(1000, to("near")),
    Script.at(2000, Script.Pressed.make({ part: "far", id: "go" }))
  ])

  it.effect("a contact is where the key's point is and as hard as it comes, an arrival none", () =>
    Effect.gen(function*() {
      const manner = through([{ share: 1, length: 500, name: "touch", point: "tip" }])
      const line = yield* Script.plan(press, walker(manner, { ...pinning("touch"), points }), start)
      // From (100, 20) to (400, 220) in half a second.
      const speed = Math.hypot(300, 200) / 0.5
      expect(line.contacts).toHaveLength(1)
      const [contact] = line.contacts
      expect(contact).toMatchObject({ index: 1, frame: 20, with: "tip", point: { x: 405, y: 227 } })
      expect(contact?.fact).toMatchObject({ part: "far", id: "go" })
      expect(contact && Duration.toMillis(contact.time)).toBe(2000)
      expect(contact?.force).toBeCloseTo(speed, 6)
      expect(line.moments[1]).toMatchObject({ name: "touch", fact: 1, id: "go", point: { x: 405, y: 227 } })
      expect(line.moments[1]?.speed).toBeCloseTo(speed, 6)
      expect(yield* line.point(1750, "tip")).toEqual(Option.some({ x: 255, y: 127 }))
      expect(yield* line.point(1750, "elbow")).toEqual(Option.none())
    }).pipe(at10))

  it.effect("a contact whose key names no point is at the part's middle, with none and no force", () =>
    Effect.gen(function*() {
      const manner = through([{ share: 1, length: 500, name: "touch" }])
      const line = yield* Script.plan(press, walker(manner, { ...pinning("touch"), points }), start)
      const [contact] = line.contacts
      expect(contact).toMatchObject({ point: { x: 430, y: 235 }, force: 0 })
      expect(contact !== undefined && "with" in contact).toBe(false)
    }).pipe(at10))

  it.effect("a join's own moments are told at their share of it, in order, those at its ends left out", () =>
    Effect.gen(function*() {
      const inner = [{ name: "late", share: 0.75 }, { name: "early", share: 0.25 }, { name: "first", share: 0 }, {
        name: "last",
        share: 1
      }]
      const manner = through([{ share: 1, length: 400, join: { ...even, moments: () => inner } }])
      const line = yield* Script.plan(Script.make([Script.at(1000, to("far"))]), walker(manner), start)
      expect(told(line)).toEqual([["early", 0, 700, false], ["late", 0, 900, false], ["end", 0, 1000, true]])
      const keys = Array.map(line.keys, (k) => [Duration.toMillis(k.time), Option.getOrNull(k.name), k.state.x, k.fact])
      expect(keys).toEqual([[700, "early", 100, 0], [900, "late", 300, 0], [1000, null, 400, 0]])
    }).pipe(at10))

  it.effect("a drawn actor's states are each drawn after the one before, and blended by how far a move has gone", () =>
    Effect.gen(function*() {
      // A drawing is as wide as where it stands and a tenth of the one before it, or 1000 when it is the first; a blend
      // is as wide as the one it leaves, and as high as the one it goes to and the share of the way.
      const line = yield* Script.plan(
        Script.make([Script.at(1000, to("near")), Script.at(2000, to("far"))]),
        walker(through([{ share: 1, length: 400 }]), {
          drawn: {
            after: (s, before) =>
              Effect.succeed(
                Scene.empty(s.x + Option.match(before, { onNone: () => 1000, onSome: (b) => b.width / 10 }), 1)
              ),
            between: (from, goal, length) => (elapsed) =>
              Scene.empty(from.width, goal.width + Duration.toMillis(elapsed) / Duration.toMillis(length))
          }
        }),
        start
      )
      const sizes = yield* Effect.forEach(
        [0, 600, 700, 1000, 1500, 1900, 2000],
        (t) => Effect.map(line.scene(t), (s) => [s.width, s.height]),
        { concurrency: 1 }
      )
      expect(sizes).toEqual([[1000, 1], [1000, 200], [1000, 200.25], [200, 1], [200, 1], [200, 420.75], [420, 1]])
    }).pipe(at10))
})
