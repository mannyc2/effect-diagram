/**
 * Motion, used badly (curation sheet 02 §5, the motion rows): a player needs a scope (M3), a stagger's `each` and
 * `lagRatio` are one or the other (M4), a signal's `map` infers alike called either way (M5), and `Motion.live` and the
 * v1 blending helpers are gone, not aliased (M6). Each `@ts-expect-error` fails the types gate if the line it covers
 * compiles. M1 and M2 are the morph package's: its own tests check them.
 */
import { describe, expect, expectTypeOf, it } from "@effect/vitest"
import * as Motion from "@effect-diagram/motion/Motion"
import * as Signal from "@effect-diagram/motion/Signal"
import * as Effect from "effect/Effect"
import { pipe } from "effect/Function"

const ran = (_: Effect.Effect<unknown, unknown, never>): boolean => true

describe("Motion", () => {
  it("makes a player only in a scope (M3)", () => {
    // @ts-expect-error TS2379 a player needs a Scope: it ends, its fibers with it, when the scope closes
    // @effect-diagnostics-next-line missingEffectContext:off -- the error this line is here to show
    expect(ran(Motion.player(Motion.hold(100)))).toBe(true)
    expect(ran(Effect.scoped(Motion.player(Motion.hold(100))))).toBe(true)
  })

  it("spaces a stagger by each or by lagRatio, never both (M4)", () => {
    const clips = [Motion.hold(100), Motion.hold(100)]
    // @ts-expect-error TS2345 each and lagRatio are two ways to say one thing
    expect(Motion.stagger(clips, { each: "100 millis", lagRatio: 0.2 })).toBeDefined()
    expect(Motion.stagger(clips, { each: "100 millis" }).durationMs).toBe(200)
    expect(Motion.stagger(clips, { lagRatio: 0.5 }).durationMs).toBe(150)
  })

  it("infers a signal's map alike data-first and data-last (M5)", () => {
    const sig = Signal.number(0, 1, { duration: "1 second" })
    const first = Signal.map(sig, (n) => n.toFixed())
    const last = sig.pipe(Signal.map((n) => n.toFixed()))
    expectTypeOf(first).toEqualTypeOf<Signal.Signal<string>>()
    expectTypeOf(last).toEqualTypeOf<Signal.Signal<string>>()
    expect(pipe(sig, Signal.map((n) => n * 2)).sample(500)).toBe(Signal.map(sig, (n) => n * 2).sample(500))
  })

  it("has no live timeline left (M6)", () => {
    // @ts-expect-error TS2339 Motion.live is Motion.player, in a scope
    expect(Motion.live).toBeUndefined()
    expect(Motion.player).toBeTypeOf("function")
  })

  it("keeps none of the v1 blending helpers (M6)", () => {
    expectTypeOf<typeof Motion>().not.toHaveProperty("lerp")
    expectTypeOf<typeof Motion>().not.toHaveProperty("mixMarks")
    expectTypeOf<typeof Motion>().not.toHaveProperty("between")
    expectTypeOf<typeof Motion>().not.toHaveProperty("curve")
    expectTypeOf<typeof Motion>().not.toHaveProperty("spring")
    expectTypeOf<typeof Motion>().not.toHaveProperty("reducedTransition")
    expect(Motion).not.toHaveProperty("lerp")
    expect(Motion).not.toHaveProperty("mixMarks")
  })
})
