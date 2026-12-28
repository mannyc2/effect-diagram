/** `Move`: keys one after another, their lengths and bounds, moves put together, and a part's move lifted into the whole. */
import * as Mix from "@effect-diagram/motion/Mix"
import * as Move from "@effect-diagram/motion/Move"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import { pipe } from "effect/Function"
import * as Optic from "effect/Optic"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"

const State = Schema.Struct({ x: Schema.Finite, lamp: Schema.Finite, hat: Schema.String })
type State = typeof State.Type

const from: State = { x: 5, lamp: 0, hat: "none" }
const mid: State = { x: 35, lamp: 1, hat: "cap" }
const to: State = { x: 105, lamp: 3, hat: "crown" }

/** A length as its least, its own and its most, in ms. */
const bounds = ({ max, min, natural }: Mix.Length) => Array.map([min, natural, max], Duration.toMillis)
/** The bounds of a move's keys, one after another. */
const lengths = <S>(move: Move.Move<S>) => Array.map(move.keys, (k) => bounds(k.length))
const names = <S>(keys: ReadonlyArray<Move.Key<S>>) => Array.map(keys, (k) => Option.getOrElse(k.name, () => "-"))

/** A join that takes a ms for each px it goes. */
const walk = Mix.paced(Mix.join(Mix.fromSchema(State), "linear"), {
  distance: (a: State, b: State) => b.x - a.x,
  speed: 1000
})

describe("a length", () => {
  const given: ReadonlyArray<readonly [string, Mix.Length, ReadonlyArray<number>]> = [
    ["gives no way unless told", Move.length(300), [300, 300, 300]],
    ["gives down and up as far as it is told", Move.length(300, { min: 100, max: 700 }), [100, 300, 700]],
    ["gives down alone", Move.length("2 seconds", { min: "500 millis" }), [500, 2000, 2000]],
    ["gives up alone", Move.length(300, { max: "1 second" }), [300, 300, 1000]],
    ["is never less than its least, nor more than its most", Move.length(300, { min: 400, max: 200 }), [300, 300, 300]]
  ]
  for (const [name, length, expected] of given) {
    it(name, () => {
      expect(bounds(length)).toEqual(expected)
    })
  }
})

describe("a key", () => {
  it("has no name, no join of its own, no point and no stop unless given", () => {
    const { freeze, join, name, point, state } = Move.key(to)
    expect([name, join, point, freeze, state]).toEqual([Option.none(), Option.none(), Option.none(), 0, to])
  })

  it("has what it is given, a plain length as one that gives no way, a stop in whole frames", () => {
    const key = Move.key(to, { name: "touch", join: walk, point: "foot", freeze: 2.4, length: 250 })
    expect([key.name, key.point, key.freeze]).toEqual([Option.some("touch"), Option.some("foot"), 2])
    expect(Option.getOrThrow(key.join)).toBe(walk)
    expect(bounds(key.length)).toEqual([250, 250, 250])
    expect(bounds(Move.key(to, { length: Move.length(300, { min: 100, max: 700 }) }).length)).toEqual([100, 300, 700])
    expect([Move.key(to, { freeze: 2.6 }).freeze, Move.key(to, { freeze: -3 }).freeze]).toEqual([3, 0])
  })
})

describe("a move", () => {
  it("takes each key's length from its join for the way from the key before it, where the key gives none", () => {
    const move = Move.make(from, [
      Move.key(mid, { join: walk }),
      Move.key(to, { join: walk }),
      Move.key(from, { join: walk, length: 40 }),
      Move.key(to)
    ])
    // 30 px, then 70 from there; then what is given; then nothing that says.
    expect(lengths(move)).toEqual([[30, 30, 30], [70, 70, 70], [40, 40, 40], [0, 0, 0]])
    expect([move.from, move.layers]).toEqual([from, []])
  })

  it("goes nowhere with every key at no length and no stop", () => {
    expect(Move.isStill(Move.still(from))).toBe(true)
    expect([Move.still(from).from, Move.end(Move.still(from))]).toEqual([from, from])
    expect(Move.isStill(Move.make(from, [Move.key(mid), Move.key(to)]))).toBe(true)
    expect(Move.isStill(Move.make(from, [Move.key(mid), Move.key(to, { length: 1 })]))).toBe(false)
    expect(Move.isStill(Move.make(from, [Move.key(mid, { freeze: 1 }), Move.key(to)]))).toBe(false)
  })

  it("then another goes from the first's start through the keys of both, with the layers of both", () => {
    const lamp = Move.layer(Move.track(Optic.id<State>().key("lamp"), "lamp"), [Move.key(mid, { length: 9 })])
    const hat = Move.layer(Move.track(Optic.id<State>().key("hat"), "hat"), [Move.key(to, { length: 8 })])
    const first = Move.alongside(Move.make(from, [Move.key(mid, { name: "one", length: 30 })]), lamp)
    const then = Move.alongside(
      Move.make(mid, [Move.key(from, { name: "two" }), Move.key(to, { name: "three", length: 20 })]),
      hat
    )
    const both = Move.andThen(first, then)
    expect(both.from).toBe(from)
    expect([names(both.keys), lengths(both)]).toEqual([["one", "two", "three"], [[30, 30, 30], [0, 0, 0], [
      20,
      20,
      20
    ]]])
    expect(Array.map(both.layers, (l) => l.focus.name)).toEqual(["lamp", "hat"])
    expect(pipe(first, Move.andThen(then))).toEqual(both)
  })

  it("stops for frames at the key of a name, and at no other", () => {
    const move = Move.make(from, [
      Move.key(mid, { name: "touch" }),
      Move.key(from, { name: "lift", freeze: 5 }),
      Move.key(to)
    ])
    const stops = (m: Move.Move<State>) => Array.map(m.keys, (k) => k.freeze)
    expect(stops(Move.freeze(move, "touch", 3.4))).toEqual([3, 5, 0])
    expect(stops(pipe(move, Move.freeze("lift", -1)))).toEqual([0, 0, 0])
    expect(stops(Move.freeze(move, "none", 3))).toEqual([0, 5, 0])
  })
})

describe("a layer alongside a move", () => {
  const lamp = Move.track(Optic.id<State>().key("lamp"), "lamp")
  const body = Move.make(from, [Move.key({ ...to, lamp: 0 }, { length: 50 })])

  it("takes its track's part from its keys, and leaves the rest of the state", () => {
    expect(lamp.name).toBe("lamp")
    expect(lamp.take(to, from)).toEqual({ ...from, lamp: 3 })
  })

  it("ends the move on its own last part laid over the body's last key", () => {
    const lit = Move.alongside(body, Move.layer(lamp, [Move.key({ ...from, lamp: 1 }), Move.key({ ...from, lamp: 2 })]))
    expect(Move.end(lit)).toEqual({ ...to, lamp: 2 })
    expect(Move.end(body)).toEqual({ ...to, lamp: 0 })
  })

  it("has its lengths from its joins, its first key's from where the move starts", () => {
    const layer = Move.layer(lamp, [Move.key(mid, { join: walk }), Move.key(to, { join: walk })])
    const move = Move.alongside(body, layer)
    expect(Array.map(move.layers, (l) => Array.map(l.keys, (k) => bounds(k.length)[1]))).toEqual([[30, 70]])
    expect(pipe(body, Move.alongside(layer))).toEqual(move)
    expect(lengths(move)).toEqual([[50, 50, 50]])
  })
})

describe("a part's move lifted into the whole", () => {
  const x = Optic.id<State>().key("x")
  /** A join of numbers that says what it is told: its ends and its speed. */
  const told: Mix.Join<number> = {
    carries: true,
    at: (a, b, p) => Effect.succeed(1000 * a + b + p.velocity * p.share),
    length: (a, b) => Move.length(b - a, { min: 1 }),
    moments: (a, b) => [{ name: "half", share: a / b }]
  }
  const part = Move.make(5, [Move.key(20, { name: "far", join: told, point: "toe", freeze: 2 }), Move.key(105)])
  const whole = Move.focus(part, x, mid)

  it("has the part's keys in the base's state, with all they say", () => {
    expect(whole.from).toEqual({ ...mid, x: 5 })
    expect(Array.map(whole.keys, (k) => k.state)).toEqual([{ ...mid, x: 20 }, { ...mid, x: 105 }])
    expect([names(whole.keys), whole.keys[0].point, whole.keys[0].freeze]).toEqual([
      ["far", "-"],
      Option.some("toe"),
      2
    ])
    expect([lengths(whole), whole.layers]).toEqual([[[1, 15, 15], [0, 0, 0]], []])
    expect(pipe(part, Move.focus(x, mid)).from).toEqual(whole.from)
  })

  it.effect("goes by the part's join, read on the part alone, the rest as the key it goes to has it", () =>
    Effect.gen(function*() {
      const join = Option.getOrThrow(whole.keys[0].join)
      const now = yield* join.at(from, to, {
        share: 0.25,
        length: Duration.millis(80),
        velocity: { x: 8, lamp: 99, hat: "" }
      })
      expect(now).toEqual({ ...to, x: 5000 + 105 + 2 })
      expect([join.carries, join.length?.(from, mid).natural]).toEqual([true, Duration.millis(30)])
      expect(join.moments?.(from, mid, Duration.millis(80))).toEqual([{ name: "half", share: 5 / 35 }])
    }))
})
