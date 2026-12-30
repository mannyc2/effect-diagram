/**
 * The feel laws on a state that follows the pointer, right at what each allows and just past it: how far a frame may
 * run ahead of the pointer, two places the pointer can't tell apart, a place that draws a mark of its own, and what of
 * a far blend counts. The tray is 400 × 300, so a whole fade counts as 500 px of a move at zoom 1.
 */
import * as Drag from "@effect-diagram/drag/Drag"
import type * as DragTesting from "@effect-diagram/drag/DragTesting"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as String from "effect/String"
import { ALL, cardBy, DESK, free, lampAs, mixed, PLACES, saidOf, shifted, SILL, verdict } from "./lawful.ts"
import { at, box, CARD, drawn, HOLD, HOME, type Place } from "./places.ts"
import { isRect } from "./tags.ts"

const between = (places: ReadonlyArray<Place> = ALL) => Drag.between(Array.map(places, (place) => at(place)))
const joined = () => Drag.between(PLACES, { join: (_, weighted) => mixed(weighted) })

/** What a law says of a drag that never reached what it checks. */
const unreached = (law: DragTesting.Law): DragTesting.Result => ({
  law,
  ok: false,
  checked: 0,
  message: `${law} checked nothing: no case reached it`
})

/** The card `by` px further down where `when` says so of the pointer. */
const cardOff =
  (by: number, when: (pointer: Scene.Point) => boolean) =>
  (scene: Scene.Scene, { pointer }: Drag.Preview<Place>): Scene.Scene =>
    when(pointer)
      ? { ...scene, marks: Array.map(scene.marks, (m) => m.id === CARD && isRect(m) ? { ...m, y: m.y + by } : m) }
      : scene

/** How far a point is from where the hand holds the card at a place, the press within 9 px of (106, 50) at home. */
const from = (place: Place, p: Scene.Point) => Math.hypot(p.x - place.x - HOLD.x, p.y - place.y - HOLD.y)

describe("blend: a frame shows what the pointer has paid for", () => {
  /** The lamp `by` px off while the picture of what is shown is still to come, some turns after it is asked for. */
  const early = (by: number) =>
    cardBy(() => Drag.during(joined(), lampAs((m, p) => ({ ...m, x: m.x + (p.settled ? 0 : by) }))), {
      render: (place) => Effect.as(Effect.repeat(Effect.yieldNow, { times: 20 }), drawn(place))
    })

  it.effect("refuses an unsettled one that goes past twice the places' rate, half a px and a frame of a fade", () =>
    Effect.gen(function*() {
      const found =
        /^mark lamp moved (\d+\.\d\d) px from the last settled frame, past the (\d+\.\d\d) px the pointer's (\d+\.\d\d) px move explains with the fade it pays for$/
          .exec(saidOf(yield* verdict(early(45), "blend")) ?? "")
      const [moved = 0, allowed = 0, d = 0] = Array.map(Array.drop(found ?? [], 1), globalThis.Number)
      expect(moved).toBeGreaterThan(43)
      expect(moved).toBeLessThan(47)
      expect(d).toBeGreaterThan(1.4)
      expect(d).toBeLessThanOrEqual(1.5)
      // From home to the sill the card goes 90 px down in √(40² + 90²) of the pointer's, the fastest of any mark; a
      // frame at 120 a second is 1 / 14.4 of the 120 ms a fade takes.
      expect(Math.abs(allowed - (2 * d * (90 / Math.hypot(40, 90)) + 0.5 + 500 / 14.4))).toBeLessThan(0.03)
    }))

  it.effect("lets it run ahead by less", () =>
    Effect.map(verdict(early(34), "blend"), (result) => expect(result).toMatchObject({ ok: true })))

  it.effect("holds nothing where every place is one", () =>
    Effect.gen(function*() {
      const one = () => cardBy(() => between([HOME, { ...HOME, at: "again" }]))
      expect(yield* verdict(one(), "blend")).toEqual(unreached("blend"))
    }))

  it.effect("keeps a place that draws a mark of its own, which fades in as the pointer nears", () =>
    Effect.gen(function*() {
      const extra = box("extra", { x: 200, y: 200, width: 20, height: 9 })
      const target = () =>
        cardBy(() => between(), {
          render: (place) => {
            const scene = drawn(place)
            return Effect.succeed(place.at === "sill" ? { ...scene, marks: [...scene.marks, extra] } : scene)
          }
        })
      for (const law of ["blend", "betweenExactAtVertices", "betweenFarField"] as const) {
        expect(yield* verdict(target(), law)).toMatchObject({ law, ok: true })
      }
    }))
})

describe("two places under a px apart", () => {
  /** Half a px from the desk, its lamp 7 px from the desk's. */
  const TWIN: Place = { at: "twin", x: DESK.x + 0.3, y: DESK.y - 0.4, lamp: { x: 337, y: 50 } }
  const twins = () => between([HOME, DESK, TWIN, SILL])
  const byTwins = (p: Scene.Point) => from(DESK, p) < 9

  it.effect("blend: a step past them may show either, and a step elsewhere no more than the others say", () =>
    Effect.gen(function*() {
      expect(yield* verdict(cardBy(twins), "blend")).toMatchObject({ ok: true })
      // 7 px in half a px is no rate: elsewhere 5 px a sample is still a jump.
      const said = saidOf(
        yield* verdict(
          cardBy(() =>
            Drag.during(
              twins(),
              lampAs((m, p) => ({ ...m, x: m.x + (byTwins(p.pointer) ? 0 : 5 * (p.pointerSeq % 2)) }))
            )
          ),
          "blend"
        )
      )
      expect(said).toMatch(/^mark lamp jumped [456]\.\d\d px as the pointer moved 1\.[45]\d px$/)
    }))

  it.effect.each([{ x: 333.5, ok: true }, { x: 330, ok: true }, { x: 337, ok: true }, { x: 337.2, ok: false }])(
    "betweenExactAtVertices: there the lamp may be anywhere between where the two draw it: $x, $ok",
    ({ ok, x }) =>
      Effect.gen(function*() {
        const target = cardBy(() =>
          Drag.during(twins(), lampAs((m, { pointer }) => byTwins(pointer) ? { ...m, x } : m))
        )
        const result = yield* verdict(target, "betweenExactAtVertices")
        if (ok) return expect(result).toEqual({ law: "betweenExactAtVertices", ok: true, checked: 4 })
        // 0.2 past the one's 337, 7.2 past the other's 330, whichever it comes to first.
        const [own, other] = String.includes("lamp is 7.200 px")(saidOf(result) ?? "") ? [7.2, 0.2] : [0.2, 7.2]
        expect(saidOf(result)).toBe(
          `at a listed state's anchor, mark lamp is ${own.toFixed(3)} px off its render and ${
            other.toFixed(3)
          } px off its twin's, past the 7.000 px the twins draw it apart`
        )
      })
  )

  it.effect("follow: at one the card may be as far off as the other is, and half a px", () =>
    Effect.gen(function*() {
      // The twins are half a px apart. Away from every place the card may be as far off as the nearest is.
      const target = (by: number) => cardBy(() => Drag.during(twins(), cardOff(by, byTwins)))
      expect(yield* verdict(target(0.95), "follow")).toMatchObject({ ok: true })
      const found = /^the grabbed point is (\d\.\d\d) px from the pointer, (\d\.\d\d) px from a listed state$/.exec(
        saidOf(yield* verdict(target(1.2), "follow")) ?? ""
      )
      const [miss = 0, reach = 9] = Array.map(Array.drop(found ?? [], 1), globalThis.Number)
      expect(miss).toBeCloseTo(1.2, 1)
      // Within a px of both, the farther of them: half a px at the nearest.
      expect(reach).toBeGreaterThanOrEqual(0.5)
      expect(miss).toBeGreaterThan(reach + 0.5)
    }))
})

describe("follow, past every place and at rest", () => {
  /** Numbers that follow the hand, whose one listed place is home: past 30 px from it only the rest is held. */
  const past = (by: number, spec = free) =>
    cardBy((place) => Drag.during(spec(place), cardOff(by, (p) => from(HOME, p) > 30)))

  it.effect("holds the card too to where its state draws it, unless it floats", () =>
    Effect.gen(function*() {
      expect(yield* verdict(past(0.4), "follow")).toMatchObject({ ok: true })
      expect(saidOf(yield* verdict(past(0.6), "follow"))).toBe(
        "at rest past the anchors, mark card is 0.60 px from where the state shown draws it"
      )
      expect(saidOf(yield* verdict(past(-0.3), "follow", 2), 2)).toBe(
        "at rest past the anchors, mark card is 0.60 px from where the state shown draws it"
      )
      expect(yield* verdict(past(0.4, (place) => Drag.withFloating(free(place))), "follow")).toMatchObject({ ok: true })
      expect(saidOf(yield* verdict(past(0.6, (place) => Drag.withFloating(free(place))), "follow"))).toBe(
        "at rest past the anchors, the floating part's grabbed point is 0.60 px from the pointer"
      )
    }))
})

describe("betweenFarField: what counts as a far blend", () => {
  it.effect("counts none that lies past every place by more than half a px on the screen", () =>
    Effect.gen(function*() {
      // The sill has the card furthest left.
      const beyond = (by: number) =>
        cardBy(() => Drag.during(Drag.between(PLACES), () => drawn({ ...SILL, x: SILL.x - by })))
      expect(yield* verdict(beyond(0.6), "betweenFarField")).toEqual(unreached("betweenFarField"))
      expect(yield* verdict(beyond(0.3), "betweenFarField", 2)).toEqual(unreached("betweenFarField"))
    }))

  it.effect("has nothing to say of one place", () =>
    Effect.map(
      verdict(cardBy(() => between([DESK])), "betweenFarField"),
      (result) => expect(result).toEqual(unreached("betweenFarField"))
    ))

  it.effect("refuses a mark shown fainter than any mix of two shows it, a whole fade the tray's 500 px", () =>
    Effect.gen(function*() {
      const fainter = (by: number) =>
        cardBy(() => Drag.during(Drag.between(PLACES), lampAs((m) => ({ ...m, paint: { opacity: 1 - by } }))))
      expect(saidOf(yield* verdict(fainter(0.1), "betweenFarField"))).toBe(
        "far outside the anchors the blend is 50.00 px from any mix of two listed states"
      )
      expect(saidOf(yield* verdict(fainter(0.1), "betweenFarField", 2), 2)).toBe(
        "far outside the anchors the blend is 100.00 px from any mix of two listed states"
      )
      // 0.0008 of a fade is 0.4 px.
      expect(yield* verdict(fainter(0.0008), "betweenFarField")).toMatchObject({ ok: true })
    }))
})

describe("words that change from place to place", () => {
  it.effect("blend: they fade over from one to the other, and only they may", () =>
    Effect.gen(function*() {
      const said = (words: string): Scene.Text => ({
        _tag: "Text",
        id: "said",
        role: "label",
        x: 200,
        y: 150,
        lines: [words],
        widths: [words.length * 5],
        font: { family: "sans-serif", size: 10 },
        anchor: "start"
      })
      const target = (during?: (scene: Scene.Scene, preview: Drag.Preview<Place>) => Scene.Scene) =>
        cardBy(() => during === undefined ? between() : Drag.during(between(), during), {
          render: (place) => {
            const scene = drawn(place)
            return Effect.succeed({ ...scene, marks: [...scene.marks, said(place.at)] })
          }
        })
      expect(yield* verdict(target(), "blend")).toMatchObject({ ok: true })
      // The lamp says nothing: 14 px of a fade a sample, a fiftieth and a bit, is no word's change.
      const faint = lampAs((m, p) => ({ ...m, paint: { opacity: 1 - 0.028 * (p.pointerSeq % 2) } }))
      expect(saidOf(yield* verdict(target(faint), "blend"))).toMatch(
        /^mark lamp jumped 1[34]\.\d\d px as the pointer moved 1\.[45]\d px$/
      )
      // Moved as far, the words jump too.
      const swayed = (scene: Scene.Scene, p: Drag.Preview<Place>) => ({
        ...scene,
        marks: Array.map(scene.marks, (m) => Scene.isText(m) ? { ...m, x: m.x + 14 * (p.pointerSeq % 2) } : m)
      })
      expect(saidOf(yield* verdict(target(swayed), "blend"))).toMatch(
        /^mark \S+ jumped 1[34]\.\d\d px as the pointer moved 1\.[45]\d px$/
      )
    }))
})

describe("a picture off by the same at every sample", () => {
  it.effect("is no jump: `blend` holds how it goes, `betweenExactAtVertices` where it is", () =>
    Effect.gen(function*() {
      const target = () => cardBy(() => Drag.during(Drag.between(PLACES), shifted(20)))
      expect(yield* verdict(target(), "blend")).toMatchObject({ ok: true })
      expect(saidOf(yield* verdict(target(), "betweenExactAtVertices"))).toBe(
        "at a listed state's anchor, mark lamp is 20.000 px off its render"
      )
    }))
})
