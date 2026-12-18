/**
 * Microbenchmarks of Stage 2, what runs 60 to 120 times a second: a frame of a morph between two drawings. Each call
 * is one frame, the next along the motion, so a mean is a frame's mean over the whole of it.
 *
 *   bash -lc 'bunx vitest bench --config bench/micro/vitest.config.ts stage2'
 */
import * as Curve from "effect-diagram/Curve"
import * as Diagram from "effect-diagram/Diagram"
import * as Morph from "effect-diagram/Morph"
import * as Text from "effect-diagram/Text"
import * as Transition from "effect-diagram/Transition"
import { Flowchart } from "effect-diagram/types/flowchart"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { describe, test } from "vitest"

const FRAMES = 120

/** `frame` at each share of a motion in turn: a call is a frame. */
const along = (frame: (share: number) => unknown) => {
  const state = { next: 0 }
  return () => void frame((state.next++ % FRAMES + 0.5) / FRAMES)
}

/** A chain of 20 nodes, drawn at two widths. */
const drawings = Effect.gen(function*() {
  const nodes = Array.makeBy(20, (i) => ({ id: `n${i}`, label: `Step ${i}` }))
  const edges = Array.makeBy(19, (i) => ({ from: `n${i}`, to: `n${i + 1}` }))
  const at = (width: number) => Diagram.draw(Flowchart, { nodes, edges }, { width })
  return { wide: (yield* at(1440)).scene, narrow: (yield* at(390)).scene }
}).pipe(Effect.provide(Text.layerBuiltin))

describe("morph", () => {
  test("a frame", async ({ bench }) => {
    const { narrow, wide } = await Effect.runPromise(drawings)
    const tr = Transition.between(wide, narrow, { duration: 600 })
    const marks = `${narrow.marks.length} marks`
    await bench.compare(
      bench(`Transition.sample (${marks})`, along((p) => tr.sample(p * 600))),
      bench(`Morph.between (${marks})`, along((p) => Morph.between(wide, narrow, p))),
      bench(
        `Morph.between, scenes not seen before (${marks})`,
        along((p) => Morph.between({ ...wide }, { ...narrow }, p))
      )
    )
  })

  test("a curve's sample", async ({ bench }) => {
    const spring = Curve.spring({ frequency: 2, damping: 0.5 })
    await bench.compare(
      bench("ease-in-out", along((p) => Curve.easeInOut.sample(p))),
      bench("a spring, two durations taking turns", along((p) => spring.sample(p, p < 0.5 ? 400 : 600)))
    )
  })
})
