/**
 * The feel laws on what a drag's picture does: at rest, under tremor, as the pointer moves, and where a blend's places
 * are. Each refuses a picture that breaks just it, and says by how much. The tray is 400 × 300, so a whole fade counts
 * as 500 px of a move at zoom 1. That the library's own drags keep them is in `DragTesting.test.ts`.
 */
import * as Drag from "@effect-diagram/drag/Drag"
import type * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import {
  cardBy,
  DESK,
  flickering,
  free,
  lampAs,
  mixed,
  PLACES,
  PLAIN,
  saidOf,
  shifted,
  SILL,
  verdict
} from "./lawful.ts"
import { at, CARD, drawn, HOME, nearest, type Place } from "./places.ts"
import { isRect } from "./tags.ts"

const plain = (during: (scene: Scene.Scene, preview: Drag.Preview<Place>) => Scene.Scene) =>
  cardBy(() => Drag.during(nearest(PLAIN), during))

/** The lamp painted one way and the other, sample by sample. */
const painted = (even: Scene.Paint, odd: Scene.Paint) =>
  plain(lampAs((m, p) => ({ ...m, paint: p.pointerSeq % 2 === 0 ? even : odd })))

describe("still: at rest nothing goes faster than a fade", () => {
  // A whole fade takes 120 ms, so a sample at 120 a second is 500 / 14.4 = 34.7 px of one, and half a px.
  it.effect("lets a mark move as far as a sample of a fade, and no further", () =>
    Effect.gen(function*() {
      expect((yield* verdict(plain(flickering(34)), "still")).ok).toBe(true)
      expect(saidOf(yield* verdict(plain(flickering(37)), "still"))).toBe("mark lamp jumped 37.00 px at rest")
      expect((yield* verdict(plain(flickering(34)), "still", 2)).ok).toBe(true)
      expect(saidOf(yield* verdict(plain(flickering(37)), "still", 2), 2)).toBe("mark lamp jumped 74.00 px at rest")
    }))

  it.effect.each<{ readonly name: string; readonly even: Scene.Paint; readonly odd: Scene.Paint; readonly px: number }>(
    [
      { name: "a tenth of its opacity", even: { opacity: 1 }, odd: { opacity: 0.9 }, px: 50 },
      { name: "black for white", even: { fill: "#ffffff" }, odd: { fill: "#000000" }, px: 500 },
      { name: "a rim for none", even: { stroke: "none" }, odd: { stroke: "#ff0000" }, px: 500 },
      {
        name: "black for white, two fifths of it seen",
        even: { opacity: 0.4, fill: "#ffffff" },
        odd: { opacity: 0.4, fill: "#000000" },
        px: 200
      },
      {
        name: "white half clear for clear",
        even: { fill: "rgba(255, 255, 255, 0.5)" },
        odd: { fill: "rgba(255, 255, 255, 0)" },
        px: 250
      }
    ]
  )("counts a change of paint as a share of a fade: $name", ({ even, odd, px }) =>
    Effect.gen(function*() {
      expect(saidOf(yield* verdict(painted(even, odd), "still"))).toBe(`mark lamp jumped ${px.toFixed(2)} px at rest`)
    }))

  it.effect.each<{ readonly name: string; readonly even: Scene.Paint; readonly odd: Scene.Paint }>([
    { name: "a twentieth of its opacity", even: { opacity: 1 }, odd: { opacity: 0.95 } },
    { name: "one byte of a dark grey", even: { fill: "#202020" }, odd: { fill: "#212121" } },
    { name: "one colour written two ways", even: { fill: "#ff0000" }, odd: { fill: "rgb(255, 0, 0)" } }
  ])("lets a small one be: $name", ({ even, odd }) =>
    Effect.gen(function*() {
      expect(yield* verdict(painted(even, odd), "still")).toMatchObject({ ok: true })
    }))
})

describe("jitter: a trembling hand moves nothing much", () => {
  /** The lamp led by the pointer, `by` px for each of its own. */
  const led = (by: number) => plain(lampAs((m, p) => ({ ...m, x: m.x + by * p.pointer.x })))

  it.effect("lets a mark go twice as far as the hand's 2 px, and refuses more", () =>
    Effect.gen(function*() {
      expect((yield* verdict(led(1.95), "jitter")).ok).toBe(true)
      expect(saidOf(yield* verdict(led(3), "jitter"))).toMatch(
        /^tremor moved mark lamp [45]\.\d\d px, past the 4\.00 px its rate allows$/
      )
    }))
})

describe("follow: a card that follows the hand is under it", () => {
  it.effect("refuses numbers solved off the pointer, further than a listed place is", () =>
    Effect.gen(function*() {
      const off = Layer.succeed(
        Drag.VarySolver,
        Drag.VarySolver.of({
          solve: (p) => {
            const [x, y] = p.residual(p.params)
            return [(p.params[0] ?? 0) + x + 12, (p.params[1] ?? 0) + y - 16]
          }
        })
      )
      const said = saidOf(yield* Effect.provide(verdict(cardBy(free), "follow"), off)) ?? ""
      const found = /^the grabbed point is (\d+\.\d\d) px from the pointer, (\d+\.\d\d) px from a listed state$/.exec(
        said
      )
      expect(globalThis.Number(found?.[1])).toBeGreaterThan(globalThis.Number(found?.[2]) + 0.5)
    }))

  it.effect("refuses, past every place and at rest, a picture that is not its state's by more than half a px", () =>
    Effect.gen(function*() {
      const target = (by: number) => cardBy((from) => Drag.during(free(from), shifted(by)))
      expect((yield* verdict(target(0.4), "follow")).ok).toBe(true)
      expect(saidOf(yield* verdict(target(0.7), "follow"))).toBe(
        "at rest past the anchors, mark lamp is 0.70 px from where the state shown draws it"
      )
    }))

  it.effect("holds a floating card to the pointer itself", () =>
    Effect.gen(function*() {
      // Off by 2 px only past 30 px from the press, where any listed place is further than that.
      const target = cardBy((from) =>
        Drag.during(Drag.withFloating(free(from)), (scene, { pointer }) => ({
          ...scene,
          marks: Array.map(
            scene.marks,
            (m) =>
              m.id === CARD && isRect(m) && Math.hypot(pointer.x - 106, pointer.y - 50) > 30 ? { ...m, y: m.y + 2 } : m
          )
        }))
      )
      expect(saidOf(yield* verdict(target, "follow"))).toBe(
        "at rest past the anchors, the floating part's grabbed point is 2.00 px from the pointer"
      )
    }))
})

describe("blend: a blend glides with the pointer", () => {
  it.effect("refuses a mark that jumps from one sample to the next, for `small` too", () =>
    Effect.gen(function*() {
      const target = () => cardBy(() => Drag.during(Drag.between(PLACES), flickering(40)))
      const jumped = /^mark lamp jumped (39|40|41)\.\d\d px as the pointer moved (\d\.\d\d) px$/
      expect(jumped.exec(saidOf(yield* verdict(target(), "blend")) ?? "")?.[2]).toMatch(/^1\.[45]/)
      // `small` scans half a px past the tremor a sample.
      expect(jumped.exec(saidOf(yield* verdict(target(), "small")) ?? "")?.[2]).toMatch(/^2\.[45]/)
    }))

  it.effect("refuses a join whose state jumps, though its picture fades in", () =>
    Effect.gen(function*() {
      const target = cardBy(() =>
        Drag.between(PLACES, {
          join: (_, weighted) => {
            const place = mixed(weighted)
            const onDesk = Array.some(weighted, ([{ at }, share]) => at === "desk" && share > 0.5)
            return onDesk ? { ...place, lamp: { x: (place.lamp?.x ?? 0) + 12, y: place.lamp?.y ?? 0 } } : place
          }
        })
      )
      expect(saidOf(yield* verdict(target, "blend"))).toMatch(
        /^the state shown jumped: mark lamp moved 1[123]\.\d\d px as the pointer moved 1\.\d\d px$/
      )
    }))
})

describe("flick: a frame lets in a third of a place at most", () => {
  it.effect("refuses a picture that goes by how far the frame before it went", () =>
    Effect.gen(function*() {
      // The lamp 5 px off after a frame of 96 px, 1.5 times what a place is let in over, and not after one of 22.33.
      let here: Scene.Point = { x: 0, y: 0 }
      let before = here
      const target = cardBy(() =>
        Drag.during(Drag.between(PLACES), (scene, preview) => {
          const { pointer } = preview
          if (Math.hypot(pointer.x - here.x, pointer.y - here.y) > 3) {
            before = here
            here = pointer
          }
          return Math.hypot(before.x - here.x, before.y - here.y) > 90 ? shifted(5)(scene, preview) : scene
        })
      )
      expect(saidOf(yield* verdict(target, "flick"))).toBe(
        "a frame paid more than a third of admitPx: after one of 96.00 px the drag drew mark lamp 5.00 px off where it drew it after one of 22.33 px"
      )
    }))
})

describe("betweenExactAtVertices: at a place, a blend is that place", () => {
  it.effect("refuses a picture off it by more than a twentieth of a px, on the screen", () =>
    Effect.gen(function*() {
      const target = (by: number) => cardBy(() => Drag.during(Drag.between(PLACES), shifted(by)))
      expect((yield* verdict(target(0.04), "betweenExactAtVertices")).ok).toBe(true)
      expect(saidOf(yield* verdict(target(0.04), "betweenExactAtVertices", 2), 2)).toBe(
        "at a listed state's anchor, mark lamp is 0.080 px off its render"
      )
    }))

  it.effect("lets two places under a px apart be either, and no more", () =>
    Effect.gen(function*() {
      // Half a px from the desk, its lamp 7 px from the desk's.
      const twin: Place = { at: "twin", x: DESK.x + 0.3, y: DESK.y - 0.4, lamp: { x: 337, y: 50 } }
      const places = [HOME, DESK, twin, { at: "sill", x: 60, y: 130 }]
      const target = (by: number) =>
        cardBy(() => Drag.during(Drag.between(Array.map(places, (place) => at(place))), shifted(by)))
      expect((yield* verdict(target(0), "betweenExactAtVertices")).ok).toBe(true)
      expect((yield* verdict(target(-60), "betweenExactAtVertices")).ok).toBe(false)
    }))
})

describe("betweenFarField: far out, a blend is of two places at most", () => {
  it.effect("counts a picture that lies past every place by more than half a px as no blend", () =>
    Effect.gen(function*() {
      // The sill has the card furthest left.
      const beyond = (by: number) =>
        cardBy(() => Drag.during(Drag.between(PLACES), () => drawn({ ...SILL, x: 60 - by })))
      expect((yield* verdict(beyond(0.4), "betweenFarField")).checked).toBeGreaterThan(20)
      expect((yield* verdict(beyond(0.6), "betweenFarField")).checked).toBe(0)
      expect((yield* verdict(beyond(0.3), "betweenFarField", 2)).checked).toBe(0)
    }))

  it.effect("refuses one that is of all three", () =>
    Effect.gen(function*() {
      // A third of each: home (100, 40), the desk (156, 82) and the sill (60, 130), and their lamps.
      const third = drawn(
        mixed([[HOME, 1 / 3], [DESK, 1 / 3], [{ at: "sill", x: 60, y: 130, lamp: { x: 310, y: 90 } }, 1 / 3]])
      )
      // Of two places `t` of the way from one to the other: as far off as the card or the lamp is, across or down.
      const places = [[100, 40, 300, 20], [156, 82, 330, 50], [60, 130, 310, 90]] as const
      const own = [316 / 3, 252 / 3, 940 / 3, 160 / 3]
      let least = Infinity
      for (const [a, b] of [[0, 1], [0, 2], [1, 2]] as const) {
        for (let t = 0; t <= 1; t += 1e-5) {
          const between = Array.zipWith(places[a], places[b], (x, y) => x * (1 - t) + y * t)
          least = Math.min(least, Number.ReducerMax.combineAll(Array.zipWith(own, between, (x, y) => Math.abs(x - y))))
        }
      }
      const target = cardBy(() => Drag.during(Drag.between(PLACES), () => third))
      for (const zoom of [1, 2]) {
        expect(saidOf(yield* verdict(target, "betweenFarField", zoom), zoom)).toBe(
          `far outside the anchors the blend is ${(least * zoom).toFixed(2)} px from any mix of two listed states`
        )
      }
    }))
})
