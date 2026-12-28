/**
 * Poses blended by motion: one partial state into another (`Pose.blend`), additive fields and fields one of them leaves
 * unset among them; and a clip's and a signal's pose, the point it turns about moving with it, never in a jump.
 */
import * as Mix from "@effect-diagram/motion/Mix"
import * as Motion from "@effect-diagram/motion/Motion"
import * as Pose from "@effect-diagram/motion/Pose"
import * as Signal from "@effect-diagram/motion/Signal"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"

const State = Schema.Struct({
  x: Schema.Finite,
  size: Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 10 })),
  lean: Schema.Finite.annotate(Pose.additive),
  turn: Schema.Finite.annotate(Mix.angle),
  presses: Schema.Int,
  face: Schema.Literals(["rest", "happy"]),
  hand: Schema.Struct({ x: Schema.Finite, y: Schema.Finite })
})
type State = typeof State.Type

const rest: State = { x: 100, size: 4, lean: 2, turn: 350, presses: 0, face: "rest", hand: { x: 0, y: 8 } }
const reducer = Pose.reducer(State)
const blend = Pose.blend(State)
const isState = Schema.is(State)
const laid = (pose: Pose.Pose<State>, under: ReadonlyArray<Pose.Pose<State>> = []): State =>
  Pose.resolve(reducer, rest, [...under, pose])

describe("Pose.blend", () => {
  const empty = Pose.empty(rest)
  const reach = Pose.make(rest, { x: 200, lean: 8, turn: 10, face: "happy", hand: { x: 4, y: 0 } })

  it("takes a pose up from none by the rest's, an additive field from adding nothing", () => {
    const quarter = blend(rest, empty, reach, 0.25)
    expect(quarter).toEqual({
      ...empty,
      x: Option.some(125),
      lean: Option.some(2),
      turn: Option.some(355),
      face: Option.some("rest"),
      hand: Option.some({ x: 1, y: 6 })
    })
    // The rest leans 2 already: what the pose adds is laid over it.
    expect(laid(quarter).lean).toBe(4)
  })

  it("lets a pose go the same way back, and leaves what neither sets unset", () => {
    for (const share of [0.1, 0.4, 0.6, 0.9]) {
      const up = blend(rest, empty, reach, share)
      const down = blend(rest, reach, empty, 1 - share)
      expect(laid(down).x).toBeCloseTo(laid(up).x, 9)
      expect(laid(down).lean).toBeCloseTo(laid(up).lean, 9)
      expect([up.size, up.presses, down.size]).toEqual([Option.none(), Option.none(), Option.none()])
    }
  })

  it("is each pose itself at its end and past it", () => {
    for (const share of [0, -1, globalThis.Number.NaN]) expect(blend(rest, empty, reach, share)).toBe(empty)
    for (const share of [1, 2]) expect(blend(rest, empty, reach, share)).toBe(reach)
  })

  it("laid over the rest, is the two resolved states a share of the way between, as a join mixes them", () => {
    const other = Pose.make(rest, { x: 40, size: 9, lean: -6, presses: 3 })
    const mixer = Mix.fromSchema(State)
    for (const [from, to] of [[empty, reach], [reach, other], [other, empty]] as const) {
      for (const share of [0.01, 0.25, 0.49, 0.51, 0.99]) {
        const direct = mixer.mix(laid(from), laid(to), share)
        const through = laid(blend(rest, from, to, share))
        expect({ ...through, x: 0, lean: 0, size: 0 }).toEqual({ ...direct, x: 0, lean: 0, size: 0 })
        for (const k of ["x", "lean", "size"] as const) expect(through[k]).toBeCloseTo(direct[k], 9)
      }
    }
  })

  it("adds to poses under it, and never jumps", () => {
    const under = Pose.make(rest, { lean: 30 })
    const leans = Array.map(Array.range(0, 200), (i) => laid(blend(rest, empty, reach, i / 200), [under]).lean)
    expect([leans[0], leans[200]]).toEqual([32, 40])
    for (const [a, b] of Array.zip(leans, Array.drop(leans, 1))) expect(b - a).toBeCloseTo(8 / 200, 9)
  })

  it("only gives states: a whole number and a literal step at the middle", () => {
    const pressed = Pose.make(rest, { presses: 3, size: 10, face: "happy" })
    for (const share of [0.01, 0.3, 0.5, 0.7, 0.99]) {
      const state = laid(blend(rest, empty, pressed, share))
      expect([state.presses, state.face]).toEqual(share < 0.5 ? [0, "rest"] : [3, "happy"])
      expect(isState(state)).toBe(true)
    }
  })
})

const box: Scene.Mark = { _tag: "Rect", id: "a", role: "node", x: 100, y: 50, width: 40, height: 20 }
const base = Scene.overlay(Scene.empty(400, 200), [box])
const boundsOf = (s: Scene.Scene): Scene.Box => Scene.boundsOf(s, ["a"], 0)
/** The most any side of what is drawn moves from one frame to the next. */
const jumpOf = (boxes: ReadonlyArray<Scene.Box>): number =>
  Number.ReducerMax.combineAll(
    Array.flatMap(
      Array.zip(boxes, Array.drop(boxes, 1)),
      ([a, b]) => Array.map(["x", "y", "width", "height"] as const, (side) => Math.abs(a[side] - b[side]))
    )
  )

describe("A clip's pose", () => {
  const played = (keyframes: ReadonlyArray<Motion.Keyframe>) => {
    const tl = Motion.empty.pipe(
      Motion.add(Motion.show(base)),
      Motion.add(Motion.animate("a", keyframes, { duration: 400, curve: "linear" }))
    )
    return Array.map(Array.range(0, 400), (ms) => tl.sample(ms))
  }

  it("turns about a point that moves from one keyframe's origin to the next's", () => {
    const frames = played([
      { pose: { scale: 2, origin: "left" } },
      { pose: { scale: 2, origin: "right" } },
      { pose: { scale: 1 } }
    ])
    // Twice as wide about its left edge, then its middle halfway over, then its right edge.
    const at = (ms: number) => boundsOf(frames[ms] ?? base).x
    expect([at(133), at(200), at(267)]).toEqual([
      expect.closeTo(100, 0),
      expect.closeTo(80, 0),
      expect.closeTo(60, 0)
    ])
    expect(jumpOf(Array.map(frames, boundsOf))).toBeLessThan(0.7)
  })

  it("about a corner one keyframe names alone is about it throughout, and a move has no origin to come from", () => {
    const frames = played([{ pose: { x: 30 } }, { pose: { x: 30, rotate: 90, origin: "top-left" } }])
    const [pose] = Array.flatMap(frames[300]?.groups ?? [], (g) => (g.pose === undefined ? [] : [g.pose]))
    expect([pose?.origin, pose?.rotate]).toEqual(["top-left", 45])
    expect(jumpOf(Array.map(frames, boundsOf))).toBeLessThan(0.5)
  })

  it("blends through a timeline's scenes, the later scene's pose reached from the earlier's", () => {
    const at = (pose: Scene.Pose) => Scene.overlay(Scene.empty(400, 200), [{ ...box, pose }])
    const tl = Motion.empty.pipe(
      Motion.add(Motion.show(at({ x: 0 }))),
      Motion.add(Motion.show(at({ x: 80, rotate: 360 }), { transition: { duration: 200, curve: "linear" } }))
    )
    expect(tl.sample(50).marks[0]?.pose).toEqual({ x: 20, rotate: 90 })
    const still = Motion.reduced(tl)
    expect(Array.map(Array.range(0, 200), (ms) => still.sample(ms).marks[0]?.pose?.x)).not.toContain(20)
  })
})

describe("Signal.pose", () => {
  it("moves the point it turns about, and keeps the one that is named where the other end only moves", () => {
    const s = Signal.pose({ scale: 2, origin: "top" }, { scale: 2, origin: [1, 1] }, { duration: 100 })
    expect(Array.map([0, 50, 100], (ms) => s.sample(ms).origin)).toEqual([[0.5, 0], [0.75, 0.5], [1, 1]])
    const taken = Signal.pose({}, { rotate: 40, origin: "bottom" }, { duration: 100 })
    expect(taken.sample(25)).toMatchObject({ rotate: 10, origin: "bottom" })
    expect(Signal.pose({}, { x: 4 }, { duration: 100 }).sample(50)).not.toHaveProperty("origin")
  })
})
