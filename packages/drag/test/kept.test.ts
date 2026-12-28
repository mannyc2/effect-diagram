/**
 * What a drag keeps between its samples: a between's triangles, made again once a render lands a target elsewhere; and
 * the starts a chain went on from, the press's own and the latest.
 *
 * On the slider (`slider.ts`) with one stop drawn off the track's line. Three stops guessed on that line, at x 50, 250
 * and 150, weigh as neighbours along it; drawn, the last is 40 px below, so the three are a triangle's corners and a
 * pointer at its centroid takes a third of each: the knob is drawn under the pointer.
 */
import * as Drag from "@effect-diagram/drag/Drag"
import * as Geometry from "@effect-diagram/scene/Geometry"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import { boxOf, KNOB, knobAt, moveTo, pressAt, sample, sceneAt, type Slider, slider } from "./slider.ts"
import { isRect } from "./tags.ts"

describe("Drag session: what it keeps between samples", () => {
  it.effect("weighs a between by where its targets land, not by where they were guessed", () =>
    Effect.gen(function*() {
      // The stop off the line lands last, once the others have and the pointer has been weighed among all three.
      const gate = yield* Deferred.make<void>()
      const target = slider({
        spec: () =>
          Drag.between(Array.map([50, 250, 150], (value) => Drag.state<Slider>({ value }, { guess: knobAt(value) }))),
        render: ({ value }) => {
          const scene = sceneAt(value)
          if (value !== 150) return Effect.succeed(scene)
          const marks = Array.map(scene.marks, (m) => (isRect(m) ? { ...m, y: m.y + 40 } : m))
          return Effect.as(Deferred.await(gate), { ...scene, marks })
        }
      })
      const s = yield* Drag.start(target, pressAt(50))
      const centroid = { x: 150, y: 50 + 40 / 3 }
      yield* Effect.forEach(Array.range(1, 4), (seq) =>
        Effect.andThen(
          s.move(sample(centroid.x, seq, centroid.y)),
          Stream.runHead(Stream.filter(s.previews, (p) => p.pointerSeq >= seq))
        ), { concurrency: 1, discard: true })
      yield* Deferred.succeed(gate, undefined)
      // Then a rest past `admitMs`, which fades every one all the way in.
      yield* Effect.forEach(Array.range(5, 16), (seq) => moveTo(s, centroid.x, centroid.y, seq), {
        concurrency: 1,
        discard: true
      })
      const knob = Option.map(Option.fromNullishOr(boxOf(yield* s.latest, KNOB)), Geometry.center)
      expect(Option.getOrThrow(knob).x).toBeCloseTo(centroid.x, 6)
      expect(Option.getOrThrow(knob).y).toBeCloseTo(centroid.y, 6)
    }))

  it.effect("keeps the latest 128 starts of a chain, and the press's own", () =>
    Effect.gen(function*() {
      // Each state chains to every stop: 200 stops, 20 px apart, reached in turn from 0.
      const all = Array.makeBy(201, (i) => i * 20)
      const near = (value: number) => Array.filter(all, (v) => Math.abs(v - value) <= 20 || v === 0 || v % 1000 === 0)
      const target = slider({
        spec: ({ value }) =>
          Drag.withChaining(
            Drag.closest(Array.map(near(value), (v) => Drag.state<Slider>({ value: v }, { guess: knobAt(v) })))
          )
      })
      const s = yield* Drag.start(target, pressAt(0))
      const seq = { last: 0 }
      const at = (x: number) =>
        Effect.gen(function*() {
          yield* s.move(sample(x, ++seq.last))
          yield* Stream.runHead(Stream.filter(s.previews, (p) => p.pointerSeq >= seq.last))
          yield* s.awaitSettled
          const id = (yield* s.latest).matchId
          return id === "" ? 0 : String.split(id, ">").length
        })
      yield* Effect.forEach(Array.drop(all, 1), at, { concurrency: 1, discard: true })
      // 200 states on: 2000, 100 states back, is gone back to; 1000, 150 back from 200, was let go of and is gone on to
      // as a new state; the press's own start is kept whatever the length, and nothing is chosen there.
      expect([yield* at(3980), yield* at(3000), yield* at(1000), yield* at(0)]).toEqual([199, 150, 151, 0])
      expect(yield* s.drop).toEqual(Option.none())
    }))
})
