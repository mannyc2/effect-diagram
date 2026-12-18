/**
 * Microbenchmarks of Stage 2, what runs 60 to 120 times a second: a frame of a morph between two drawings, a state a
 * share of the way between two keys, a timeline's frame, and a pointer sample of a drag between states. Each call is one frame, the next along the motion, so a
 * mean is a frame's mean over the whole of it.
 *
 *   bash -lc 'bunx vitest bench --config bench/micro/vitest.config.ts stage2'
 */
import * as Curve from "effect-diagram/Curve"
import * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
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
import * as Exit from "effect/Exit"
import * as Schema from "effect/Schema"
import * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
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

describe("drag", () => {
  interface Place {
    readonly at: number
  }
  /** Where a place's knob is drawn: on a spiral, so that every place is a corner of some triangle. */
  const spot = (i: number): Scene.Point => ({
    x: 200 + 12 * i * Math.cos(2.4 * i),
    y: 200 + 12 * i * Math.sin(2.4 * i)
  })
  const drawn = ({ at }: Place): Scene.Scene => {
    const { x, y } = spot(at)
    return {
      ...Scene.empty(400, 400),
      marks: [{ _tag: "Rect", id: "knob", part: "knob", role: "node", x: x - 5, y: y - 5, width: 10, height: 10 }]
    }
  }
  /** A drag between `count` places, every one drawn, ready to take samples. */
  const between = (count: number, scope: Scope.Scope) =>
    Effect.gen(function*() {
      const places = Array.makeBy(count, (at): Place => ({ at }))
      const target = Drag.target<Place>({
        render: (place) => Effect.succeed(drawn(place)),
        specAt: () => Drag.between(Array.map(places, (p) => Drag.state<Place>(p, { guess: spot(p.at) }))),
        keyOf: (p) => `at=${p.at}`
      })
      const pointer = Drag.sample(spot(0), 0, 0)
      const start = { state: { at: 0 }, scene: drawn({ at: 0 }), part: "knob", pointer }
      const session = yield* Drag.start(target, start).pipe(Scope.provide(scope))
      const state = { seq: 0 }
      const sample = Effect.gen(function*() {
        const seq = ++state.seq
        const turn = seq / 20
        yield* session.move(Drag.sample({ x: 200 + 60 * Math.cos(turn), y: 200 + 60 * Math.sin(turn) }, seq, 16 * seq))
        yield* Stream.runHead(Stream.filter(session.previews, (p) => p.pointerSeq >= seq))
      })
      return { sample }
    })

  test("a sample of a between", async ({ bench }) => {
    const scope = Scope.makeUnsafe()
    const few = await Effect.runPromise(between(4, scope))
    const many = await Effect.runPromise(between(12, scope))
    await bench.compare(
      bench("4 states", () => Effect.runPromise(few.sample)),
      bench("12 states", () => Effect.runPromise(many.sample))
    )
    await Effect.runPromise(Scope.close(scope, Exit.void))
  })
})
