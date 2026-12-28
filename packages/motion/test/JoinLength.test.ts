/**
 * Joins that say how long they take (a flight its time in the air, a spring its time to settle, a paced join its
 * distance over a speed): a key that gives no length takes its join's when its move is made, and the planner fits it as
 * it fits any key's. A flight fitted into less room flies flatter, down to no clearance, and past that the moment is
 * late; its top is a moment of the line that a layer's key lands on.
 */
import { describe, expect, it, layer } from "@effect/vitest"
import * as Manner from "@effect-diagram/motion/Manner"
import * as Mix from "@effect-diagram/motion/Mix"
import * as Move from "@effect-diagram/motion/Move"
import * as Page from "@effect-diagram/motion/Page"
import * as Script from "@effect-diagram/motion/Script"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Optic from "effect/Optic"
import * as Option from "effect/Option"
import * as Rational from "effect/Rational"
import { dot, page, rest, State } from "./script-actor.ts"

const isArrived = /*#__PURE__*/ Data.taggedEnum<Script.Fact>().$is("Arrived")

const at30 = Effect.provideService(Script.FrameRate, Rational.makeUnsafe(30n, 1n))
const ms = (d: Duration.Duration): number => Duration.toMillis(d)
const mixer = Mix.fromSchema(State)
const FEET = Optic.id<State>().pick(["x", "y"])
const G = 2400

/** A flight of the whole state: the feet on the arc, everything else straight. */
const flight = (clear: number) => Mix.focus(Mix.join(mixer, "linear"), FEET, Mix.arc({ gravity: G, clear }))

/** The highest the feet go over a join of `length` ms, sampled every ms, and when. */
const highest = (join: Mix.Join<State>, from: State, to: State, length: number) =>
  Effect.map(
    Effect.forEach(Array.range(0, length), (t) =>
      Effect.map(
        join.at(from, to, { share: t / length, length: Duration.millis(length), velocity: Mix.still(mixer, from) }),
        (s) => ({ t, y: s.y })
      ), { concurrency: 1 }),
    (samples) => Array.reduce(samples, { t: 0, y: Infinity }, (best, s) => (s.y < best.y ? s : best))
  )

describe("A join that says how long it takes", () => {
  const from: State = { ...rest, x: 100, y: 500 }
  const to: State = { ...rest, x: 400, y: 450 }

  it("gives its length to a key that gives none, and a key that gives one keeps it", () => {
    const join = flight(60)
    const [sized, given, plain] = Move.make(from, [
      Move.key(to, { join }),
      Move.key(from, { join, length: 250 }),
      Move.key(to, { join: Mix.join(mixer) })
    ]).keys
    const said = join.length?.(from, to)
    expect(said).toBeDefined()
    expect(sized?.length).toEqual(said)
    expect(ms(given?.length.natural ?? Duration.zero)).toBe(250)
    expect(ms(plain?.length.natural ?? Duration.infinity)).toBe(0)
  })

  it("asks the join of a copied key that gave no length, as of the key itself (PAT-19: a field, not an identity)", () => {
    const join = flight(60)
    const asked = Move.key(to, { join })
    const copied = { ...asked, length: { ...asked.length } }
    const [sized] = Move.make(from, [copied]).keys
    expect(sized?.length).toEqual(join.length?.(from, to))
  })

  it.effect("an arc clears the higher end by its clearance at its natural length, and by nothing at its least", () =>
    Effect.gen(function*() {
      const arc = Mix.arc({ gravity: G, clear: 60 })
      const length = arc.length({ x: 100, y: 500 }, { x: 400, y: 450 })
      expect(ms(length.min)).toBeLessThan(ms(length.natural))
      const join = flight(60)
      const top = yield* highest(join, from, to, ms(length.natural))
      expect(top.y).toBeCloseTo(450 - 60, 0)
      const flat = yield* highest(join, from, to, ms(length.min))
      expect(flat.y).toBeCloseTo(450, 0)
    }))

  it.effect("an arc names its top apex, where the flight is highest", () =>
    Effect.gen(function*() {
      const join = flight(60)
      const length = join.length?.(from, to)
      const natural = ms(length?.natural ?? Duration.zero)
      const [apex] = join.moments?.(from, to, Duration.millis(natural)) ?? []
      expect(apex?.name).toBe("apex")
      const top = yield* highest(join, from, to, Math.round(natural))
      expect((apex?.share ?? 0) * natural).toBeCloseTo(top.t, -0.5)
      // A fall from rest has its top at its start: nothing between its ends to name.
      expect(Mix.arc({ gravity: G, clear: 0 }).moments?.({ x: 0, y: 0 }, { x: 0, y: 300 }, Duration.seconds(0.5)))
        .toEqual([])
    }))

  it.effect("a spring with `within` takes as long as it takes from rest to come within that distance and stay", () =>
    Effect.gen(function*() {
      const spring = Mix.spring(mixer, { frequency: 1.6, damping: 1, within: 0.8 })
      // A diagonal: 300 across and 400 down, 500 away.
      const target: State = { ...from, x: from.x + 300, y: from.y + 400 }
      const settle = ms(spring.length(from, target).natural)
      expect(settle).toBeGreaterThan(0)
      // Run far longer than it takes, so taking out what is left at the end changes nothing: how far off at a time.
      const long = Duration.seconds(100)
      const offAt = (t: number) =>
        Effect.map(
          spring.at(from, target, { share: t / 100_000, length: long, velocity: Mix.still(mixer, from) }),
          (s) => Math.hypot(s.x - target.x, s.y - target.y)
        )
      expect(yield* offAt(settle)).toBeLessThanOrEqual(0.8 + 1e-6)
      expect(yield* offAt(settle - 5)).toBeGreaterThan(0.8)
      // Nothing to cover takes no time, and without `within` it says nothing.
      expect(ms(spring.length(target, target).natural)).toBe(0)
      expect(Mix.spring(mixer, { frequency: 2 }).length).toBeUndefined()
    }))

  it("a paced join takes its base and a second more for every `speed` of distance, held between least and most", () => {
    const distance = (a: State, b: State) => Math.hypot(b.x - a.x, b.y - a.y)
    const zip = Mix.paced(Mix.join(mixer), { base: 120, speed: 1000, least: 150, most: 600, distance })
    expect(ms(zip.length(from, { ...from, x: 200 }).natural)).toBeCloseTo(220, 9)
    expect(ms(zip.length(from, from).natural)).toBe(150)
    expect(ms(zip.length(from, { ...from, x: 5000 }).natural)).toBe(600)
  })

  it("a join of parts takes as long as the slowest part says, and names each part's moments", () => {
    const slow = Mix.spring(Mix.fromSchema(State.fields.squash), { frequency: 0.5, damping: 1, within: 0.001 })
    const both = Mix.struct(flight(60), { squash: slow })
    const a = { ...from, squash: 0 }
    const b = { ...to, squash: 1 }
    const said = both.length?.(a, b)
    const arc = flight(60).length?.(a, b)
    const spring = slow.length(0, 1)
    expect(ms(said?.natural ?? Duration.zero)).toBe(Math.max(ms(arc?.natural ?? Duration.zero), ms(spring.natural)))
    expect(Array.map(both.moments?.(a, b, Duration.seconds(1)) ?? [], (m) => m.name)).toEqual(["apex"])
  })

  it.effect("the thesis's blend takes its join's length when given none", () =>
    Effect.gen(function*() {
      const join = flight(60)
      const move = yield* Manner.blend<State>({ join })(from, to, { length: Duration.infinity, by: Option.none() })
      expect(Array.map(move.keys, (k) => k.length)).toEqual([join.length?.(from, to)])
    }).pipe(Effect.provide(Page.layerOf(page))))
})

/** The dot, hopping on an arc that says how long it takes: a crouch, then the flight to its touchdown. */
const hopper: Script.Actor<State> = {
  ...dot,
  name: "hopper",
  manner: (from, to) =>
    Effect.succeed(
      Move.make(from, [
        Move.key({ ...from, squash: 0.3 }, { name: "crouch", length: Move.length(120, { min: 100 }) }),
        Move.key({ ...to, squash: -0.2 }, { name: "touchdown", join: flight(80), point: "foot" })
      ]).pipe(Move.alongside(Move.layer(Move.track(Optic.id<State>().key("lean"), "lean"), [
        Move.key({ ...to, lean: 0 }, { name: "crouch" }),
        Move.key({ ...to, lean: 20 }, { name: "apex", length: 100 }),
        Move.key({ ...to, lean: 0 }, { name: "touchdown", length: 100 })
      ])))
    ),
  align: (fact) => (isArrived(fact) ? Option.some("touchdown") : Option.none())
}

layer(Page.layerOf(page))("A flight on a line", (it) => {
  const placed = { ...rest, x: 300, y: 200 }
  const hopTo = (time: number) => Script.make([Script.at(time, Script.Arrived.make({ on: "command" }))])
  const lengthOf = (line: Script.Line<State>) => {
    const named = (name: string) => Array.findFirst(line.moments, (m) => m.name === name)
    return Option.getOrElse(
      Option.zipWith(named("crouch"), named("touchdown"), (a, b) => ms(b.time) - ms(a.time)),
      () => NaN
    )
  }

  it.effect("with room, flies for its natural length and reports its top, where a layer's key named like it lands", () =>
    Effect.gen(function*() {
      const line = yield* Script.plan(hopTo(3000), hopper, placed)
      expect(line.problems).toEqual([])
      const natural = ms(flight(80).length?.(placed, { ...placed, x: 650, y: 440 })?.natural ?? Duration.zero)
      expect(lengthOf(line)).toBeCloseTo(natural, 6)
      const apex = Array.findFirst(line.moments, (m) => m.name === "apex")
      expect(Option.isSome(apex)).toBe(true)
      const at = ms(Option.getOrThrow(apex).time)
      expect((yield* line.at(at)).lean).toBeCloseTo(20, 6)
      expect((yield* line.at(at)).y).toBeLessThan((yield* line.at(at - 30)).y + 1e-9)
      expect((yield* line.at(at)).y).toBeLessThan((yield* line.at(at + 30)).y + 1e-9)
    }).pipe(at30))

  it.effect("with less room, flies flatter and lands on time; with too little, lands late and says so", () =>
    Effect.gen(function*() {
      const to = { ...placed, x: 650, y: 440 }
      const length = flight(80).length?.(placed, to)
      const natural = ms(length?.natural ?? Duration.zero)
      const least = ms(length?.min ?? Duration.zero)
      // Pinned so the crouch and the flight together have a little under their natural lengths.
      const tight = yield* Script.plan(hopTo(120 + (natural + least) / 2), hopper, placed)
      expect(tight.problems).toEqual([])
      expect(lengthOf(tight)).toBeLessThan(natural)
      expect(lengthOf(tight)).toBeGreaterThan(least)
      // Pinned before even a flat flight after the least crouch could land: late, and reported.
      const short = yield* Script.plan(hopTo(100 + least - 100), hopper, placed)
      expect(Array.map(short.problems, (p) => p.code)).toEqual(["script/no-room"])
    }).pipe(at30))
})
