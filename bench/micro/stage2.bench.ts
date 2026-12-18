/**
 * Microbenchmarks of Stage 2, what runs 60 to 120 times a second: a frame of a morph between two drawings, a state a
 * share of the way between two keys, and a timeline's frame. Each call is one frame, the next along the motion, so a
 * mean is a frame's mean over the whole of it.
 *
 *   bash -lc 'bunx vitest bench --config bench/micro/vitest.config.ts stage2'
 */
import * as Curve from "effect-diagram/Curve"
import * as Diagram from "effect-diagram/Diagram"
import * as Mix from "effect-diagram/Mix"
import * as Morph from "effect-diagram/Morph"
import * as Motion from "effect-diagram/Motion"
import * as Scene from "effect-diagram/Scene"
import * as Text from "effect-diagram/Text"
import * as Transition from "effect-diagram/Transition"
import { Flowchart } from "effect-diagram/types/flowchart"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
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

describe("motion", () => {
  const State = Schema.Struct({
    x: Schema.Finite,
    y: Schema.Finite,
    turn: Schema.Finite.annotate(Mix.angle),
    face: Schema.Literals(["rest", "happy"]),
    presses: Schema.Int
  })
  const from: typeof State.Type = { x: 0, y: 0, turn: 0, face: "rest", presses: 0 }
  const to: typeof State.Type = { x: 90, y: 40, turn: 90, face: "happy", presses: 2 }
  const at = (join: Mix.Join<typeof State.Type>) =>
    along((share) => Effect.runSync(join.at(from, to, { share, length: Duration.millis(300), velocity: from })))

  test("a state between two keys", async ({ bench }) => {
    const mixer = Mix.fromSchema(State)
    const number = Mix.join(Mix.fromSchema(Schema.Finite), "linear")
    const isState = Schema.is(State)
    await bench.compare(
      bench("Schema.is, for scale", along(() => isState(to))),
      bench("Mixer.is", along(() => mixer.is(to))),
      bench("Mix.join", at(Mix.join(mixer))),
      bench("Mix.spring", at(Mix.spring(mixer))),
      bench("Mix.struct, two fields", at(Mix.struct(Mix.join(mixer), { x: number, y: number })))
    )
  })

  test("a timeline's frame", async ({ bench }) => {
    const scene: Scene.Scene = {
      ...Scene.empty(100, 100),
      marks: Array.makeBy(20, (i) => ({ _tag: "Ellipse", id: `m${i}`, role: "node", cx: i, cy: 5, rx: 2, ry: 2 }))
    }
    const turns = (count: number) =>
      Motion.timeline([
        { _tag: "Show", scene },
        ...Array.makeBy(count, (i): Motion.Step => ({
          _tag: i % 2 === 0 ? "Reveal" : "Hide",
          targets: ["m1", "m2", "m3", "m4"],
          duration: 40,
          start: { _tag: "At", time: i * 100 }
        }))
      ])
    const few = turns(10)
    const many = turns(300)
    await bench.compare(
      bench("10 reveals and hides", along((share) => few.sample(share * few.durationMs))),
      bench("300 reveals and hides", along((share) => many.sample(share * many.durationMs)))
    )
  })
})
