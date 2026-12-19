/**
 * The correct hand-built engine (`../feel/engine.ts`) against previews worked out by hand from the slider's geometry
 * (`../feel/slider.ts`: value v at x = 40 + 100 v, 16 px knobs) and the feel (stickiness 8, jitter 2, admission 64 px
 * or 120 ms, all screen px), so the engine the laws are proven on is itself shown right. Each press grips its knob a
 * quarter of the way across (4 px right of its left edge) and halfway down.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Camera from "effect-diagram/Camera"
import type * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { driver } from "../feel/engine.ts"
import { draw, type Knob, ROW, type Slider, target, xOf } from "../feel/slider.ts"
import { isRect } from "../tags.ts"

const START: Slider = { a: 0, b: 0.5, c: 0, d: 0, e: 0 }

/** A frame at 120 Hz, in ms. */
const FRAME = 1000 / 120

/** Presses `knob` at zoom `zoom` and returns a way to move the pointer (screen px), each move's preview awaited. */
const press = (knob: Knob, zoom = 1) =>
  Effect.gen(function*() {
    const scene = draw(START)
    const at = { x: (xOf(START[knob]) - 4) * zoom, y: ROW[knob] * zoom }
    const session = yield* driver().start(target, {
      state: START,
      scene,
      part: `knob:${knob}`,
      pointer: { at, t: 0, seq: 1 },
      camera: Camera.make({ zoom })
    })
    const clock = { seq: 1, t: 0 }
    const to = (x: number, y = at.y) =>
      Effect.gen(function*() {
        clock.seq += 1
        clock.t += FRAME
        yield* session.move({ at: { x, y }, t: clock.t, seq: clock.seq })
        let latest = yield* session.latest
        while (latest.pointerSeq < clock.seq) {
          yield* Effect.yieldNow
          latest = yield* session.latest
        }
        return latest
      })
    /** Lets every render land, then rests 15 frames (125 ms, over `admitMs`) so each is admitted by time. */
    const ready = Effect.gen(function*() {
      yield* session.awaitSettled
      for (let i = 0; i < 15; i++) yield* to(at.x, at.y)
    })
    return { session, at, to, ready, scene }
  })

/** Steps the pointer by `step` px along x from `from` until `until` holds of the preview; the x it held at. */
const stepUntil = (
  to: (x: number) => Effect.Effect<{ readonly matchId: string; readonly epoch: number }>,
  from: number,
  step: number,
  until: (p: { readonly matchId: string; readonly epoch: number }) => boolean
) =>
  Effect.gen(function*() {
    for (let x = from + step, i = 0; i < 400; x += step, i++) if (until(yield* to(x))) return x
    return Number.NaN
  })

const boxOf = (scene: Scene.Scene, id: string) => {
  const mark = Option.getOrUndefined(Array.findFirst(scene.marks, (m) => m.id === id))
  return isRect(mark) ? { x: mark.x, y: mark.y } : undefined
}

describe("the correct engine, worked by hand", () => {
  it.effect("stops switch 4 px past the middle each way: a=1 at x 93, back at 81 (3 px steps from 36)", () =>
    Effect.gen(function*() {
      const { to } = yield* press("a")
      // a=1's anchor is 136: switch once |x − 136| + 8 < |x − 36|, x > 90; back once |x − 36| + 8 < |x − 136|, x < 82.
      expect(yield* stepUntil(to, 36, 3, (p) => p.matchId === "a=1")).toBe(93)
      expect(yield* stepUntil(to, 93, -3, (p) => p.matchId === "")).toBe(81)
    }).pipe(Effect.scoped))

  it.effect("at zoom 2 the stickiness stays 8 screen px: a=1 at screen x 177 (scene 88.5)", () =>
    Effect.gen(function*() {
      const { to } = yield* press("a", 2)
      // On the screen the anchors are 72 and 272: switch once |X − 272| + 8 < |X − 72|, X > 176.
      expect(yield* stepUntil(to, 72, 3, (p) => p.matchId === "a=1")).toBe(177)
    }).pipe(Effect.scoped))

  it.effect("a vary keeps the grabbed point under the pointer, up to its rail's end", () =>
    Effect.gen(function*() {
      const { to } = yield* press("b")
      const at = yield* to(136)
      // The grip is 4 px into the knob: the pointer at 136 puts the knob's edge at 132, its value at 1.
      expect([at.matchId, at.continuous]).toEqual(["b", true])
      expect(at.choice).toEqual(Option.some({ knob: "b", value: 1 }))
      expect(boxOf(at.scene, "knob:b")).toEqual({ x: 132, y: 92 })
      const past = yield* to(600)
      expect(past.choice).toEqual(Option.some({ knob: "b", value: 4 }))
      expect(boxOf(past.scene, "knob:b")).toEqual({ x: 432, y: 92 })
    }).pipe(Effect.scoped))

  it.effect("a between halfway from anchor 0 to anchor 2 is the even mix of their renders", () =>
    Effect.gen(function*() {
      const { to, ready } = yield* press("c")
      yield* ready
      const at = yield* to(136)
      // Value 1: the knob halfway (edge 32 → 232: 132), the dot halfway up (y 190 → 170: 180, its box 3 px above).
      expect(at.choice).toEqual(Option.some({ knob: "c", value: 1 }))
      expect(boxOf(at.scene, "knob:c")).toEqual({ x: 132, y: 152 })
      expect(boxOf(at.scene, "dot")).toEqual({ x: 137, y: 177 })
    }).pipe(Effect.scoped))

  it.effect("a zone is entered at its drawn edge (x 120) and left 8 px outside it (x 111)", () =>
    Effect.gen(function*() {
      const { to, ready } = yield* press("e")
      yield* ready
      // Zone 1, drawn shown, spans x 120–220; it holds the pointer while it is less than 8 px outside.
      expect(yield* stepUntil(to, 36, 3, (p) => p.matchId === "e=1")).toBe(120)
      expect(yield* stepUntil(to, 120, -3, (p) => p.matchId === "")).toBe(111)
    }).pipe(Effect.scoped))

  it.effect("a chain starts an epoch at each state it reaches and pops back to the start", () =>
    Effect.gen(function*() {
      const { to, at, scene } = yield* press("d")
      expect(yield* stepUntil(to, 36, 3, (p) => p.epoch === 1)).toBe(93)
      // From d=1 (anchor 136), d=2 (anchor 236) once x > 190; back to d=1 once x < 182; to the start once x < 82.
      expect(yield* stepUntil(to, 93, 3, (p) => p.matchId === "d=1>d=2")).toBe(192)
      expect(yield* stepUntil(to, 192, -3, (p) => p.matchId === "d=1")).toBe(180)
      expect(yield* stepUntil(to, 180, -3, (p) => p.matchId === "")).toBe(81)
      const back = yield* to(at.x)
      expect(back.epoch).toBe(4)
      expect(boxOf(back.scene, "knob:d")).toEqual(boxOf(scene, "knob:d"))
    }).pipe(Effect.scoped))

  it.effect("a cancel shows the start scene again", () =>
    Effect.gen(function*() {
      const { session, to, scene } = yield* press("a")
      yield* to(200)
      yield* session.cancel
      const after = yield* session.latest
      expect(after.matchId).toBe("")
      expect(after.choice).toEqual(Option.none())
      expect(after.scene).toBe(scene)
    }).pipe(Effect.scoped))
})
