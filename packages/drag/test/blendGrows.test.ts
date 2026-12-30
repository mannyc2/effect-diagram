/**
 * A `Drag.between` whose places are not all known from the start: one with no guess is weighed only once its picture has
 * shown where it is, and the others share the blend till then. And a blend of one place, which is that place.
 */
import * as Drag from "@effect-diagram/drag/Drag"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Stream from "effect/Stream"
import { DESK } from "./lawful.ts"
import { at, cardOf, held, HOME, moved, near } from "./places.ts"
import { type Interpolation, mixOf } from "./shares.ts"

interface Dot {
  readonly n: number
  readonly at: Scene.Point
}

/** Three places, no two sides of their triangle alike. */
const THREE: ReadonlyArray<Scene.Point> = [{ x: 20, y: 30 }, { x: 220, y: 60 }, { x: 80, y: 190 }]

const drawn = ({ at }: Dot): Scene.Scene => ({
  ...Scene.empty(400, 300),
  marks: [{ _tag: "Rect", id: "dot", part: "dot", role: "node", x: at.x - 5, y: at.y - 5, width: 10, height: 10 }]
})

describe("a place with no guess", () => {
  it.effect.each<{ readonly interpolation: Interpolation }>([
    { interpolation: "delaunay" },
    { interpolation: "natural-neighbor" }
  ])(
    "is weighed once its picture has come, and the others alone till then: $interpolation",
    ({ interpolation }) =>
      Effect.scoped(Effect.gen(function*() {
        const gate = yield* Deferred.make<void>()
        let told: ReadonlyArray<number> = []
        const target = Drag.target<Dot>({
          render: (dot) => dot.n === 2 ? Effect.as(Deferred.await(gate), drawn(dot)) : Effect.succeed(drawn(dot)),
          specAt: () =>
            Drag.between(
              Array.map(THREE, (at, n) => Drag.state<Dot>({ n, at }, n === 2 ? {} : { guess: at })),
              {
                interpolation,
                join: (_, weighted) => {
                  told = Array.map(
                    [0, 1, 2],
                    (n) =>
                      Number.round(Number.sumAll(Array.map(weighted, ([dot, share]) => (dot.n === n ? share : 0))), 3)
                  )
                  return { n: -1, at: { x: 395, y: 295 } }
                }
              }
            ),
          keyOf: (dot) => `${dot.n}`
        })
        const from = { x: 390, y: 5 }
        const s = yield* Drag.start(target, {
          state: { n: -2, at: from },
          scene: drawn({ n: -2, at: from }),
          part: "dot",
          pointer: Drag.sample(from, 0, 0)
        })
        const p = mixOf(THREE, [0.5, 0.3, 0.2])
        let seq = 0
        // Thirty samples there are 480 ms, past the 120 a picture takes to come in.
        const rested = Effect.gen(function*() {
          for (let i = 0; i < 30; i++) {
            seq++
            const now = seq
            yield* s.move(Drag.sample(p, now, 16 * now))
            yield* Stream.runHead(Stream.filter(s.previews, (preview) => preview.pointerSeq >= now))
          }
          return told
        })
        // (92, 71) is (72 · 200 + 41 · 30) / 40900 = 0.382 along the first side, which goes by (200, 30) from (20, 30).
        expect(yield* rested).toEqual([0.618, 0.382, 0])
        yield* Deferred.succeed(gate, undefined)
        yield* s.awaitSettled
        expect(yield* rested).toEqual([0.5, 0.3, 0.2])
      }))
  )
})

describe("a blend of one place", () => {
  it.effect("comes in by a third a sample at most, and is that place then, wherever the pointer is", () =>
    Effect.scoped(Effect.gen(function*() {
      const s = yield* held(Drag.between([at(DESK)]))
      // Each move is over 21.3 px, a third of the 64 a picture takes to come in: the desk is (56, 42) from home.
      const third = { x: near(HOME.x + 56 / 3), y: HOME.y + 14, width: 30, height: 14 }
      const desk = { x: DESK.x, y: DESK.y, width: 30, height: 14 }
      const way = [
        { to: { x: 130, y: 70 }, shown: third },
        { to: { x: 162, y: 92 }, shown: { ...third, x: near(HOME.x + 112 / 3), y: HOME.y + 28 } },
        { to: { x: 40, y: 210 }, shown: desk },
        { to: { x: 130, y: 70 }, shown: desk },
        { to: { x: 390, y: 5 }, shown: desk }
      ]
      for (const [i, { shown, to }] of way.entries()) {
        expect(cardOf(yield* moved(s, to, i + 1, 200 * (i + 1)))).toEqual(shown)
      }
    })))
})
