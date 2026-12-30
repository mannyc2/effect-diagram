/**
 * The feel laws on which place a drag shows, and when: each refuses a drag that breaks just it, and says by how much.
 * That the library's own drags keep them is in `DragTesting.test.ts`.
 */
import * as Drag from "@effect-diagram/drag/Drag"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import { ALL, cardBy, chosen, free, lampAs, PLACES, PLAIN, saidOf, verdict } from "./lawful.ts"
import { at, box, CARD, drawn, holdAt, HOME, nearest, type Place, tray } from "./places.ts"

const between = () => Drag.between(PLACES)

/** Numbers solved 20 px too far to the right. */
const wide = Layer.succeed(
  Drag.VarySolver,
  Drag.VarySolver.of({
    solve: (p) => {
      const [x, y] = p.residual(p.params)
      return [(p.params[0] ?? 0) + x + 20, (p.params[1] ?? 0) + y]
    }
  })
)

describe("reach: a drop lands on what the preview said, and on nothing the drag doesn't list", () => {
  it.effect("refuses a drop that lands on other than the preview's choice", () =>
    Effect.gen(function*() {
      let drops = 0
      const target = cardBy(() => Drag.onDrop(nearest(ALL), (place) => ({ ...place, at: `${place.at} ${drops++}` })))
      expect(saidOf(yield* verdict(target, "reach"))).toBe("the drop is not the latest preview's choice")
    }))

  it.effect("knows a place by its key, however a drop tidies it", () =>
    Effect.gen(function*() {
      const target = cardBy(() => Drag.onDrop(nearest(ALL), (place) => ({ ...place, width: 31 })))
      expect(yield* verdict(target, "reach")).toMatchObject({ ok: true, checked: 5 })
    }))

  it.effect("refuses a drop on a place the drag never listed", () =>
    Effect.gen(function*() {
      const attic: Place = { at: "attic", x: 9, y: 4 }
      const result = yield* verdict(cardBy(() => Drag.onDrop(nearest(ALL), () => attic)), "reach")
      expect(saidOf(result)).toBe("the drop landed on a state the spec does not reach")
      expect(result.counterexample).toMatchObject({ found: { dropped: attic } })
    }))
})

describe("small: a place given up is not taken again within the stickiness", () => {
  it.effect("refuses an operator that goes back on its next look", () =>
    Effect.gen(function*() {
      let looks = 0
      const result = yield* verdict(cardBy(() => chosen(() => looks++ % 3)), "small")
      // It looks once a sample, and the law scans half a px past the 2 px of tremor a sample.
      expect(saidOf(result)).toMatch(/^the match went (\w*) → (\w*) → \1 in 2\.50 px$/)
    }))
})

describe("order: whatever order the pictures come in, the drag settles alike", () => {
  it.effect("refuses an operator that goes by how often it has looked", () =>
    Effect.gen(function*() {
      let looks = 0
      const target = cardBy(() => chosen(() => Math.floor(looks++ / 37) % 3))
      expect(saidOf(yield* verdict(target, "order"))).toMatch(
        /^the renders held till the stop and let through first-asked first settled the match on (\w*), not on (?!\1 )\w* as the renders landing as asked do$/
      )
    }))

  it.effect("refuses a blend whose places are drawn elsewhere each time they are drawn", () =>
    Effect.gen(function*() {
      let drawings = 0
      const target = cardBy(between, {
        render: (place) => Effect.sync(() => drawn({ ...place, lamp: { x: 300 + 10 * drawings++, y: 20 } }))
      })
      expect(saidOf(yield* verdict(target, "order"))).toMatch(
        /^the renders held till the stop and let through first-asked first moved mark lamp \d+\.\d\d px from where the renders landing as asked put it$/
      )
    }))

  it.effect("refuses a drag at rest that asks for a picture each time one comes", () =>
    Effect.gen(function*() {
      let drawings = 0
      // Drawn 3 px off every other time, the card is never where its numbers put it.
      const target = cardBy(free, {
        render: (place) => Effect.sync(() => drawn({ ...place, x: place.x + 3 * (drawings++ % 2) }))
      })
      // Twice the 120 ms a picture takes to come in, at 120 a second: 28.8 samples.
      expect(saidOf(yield* verdict(target, "order"))).toBe(
        "the pointer resting at the stop, the drag asked for another render each time one landed there, 29 times in a row"
      )
    }))
})

describe("escape: a drag let go of ends, its pictures with it", () => {
  it.effect("refuses a picture that can't be stopped", () =>
    Effect.gen(function*() {
      const slow = Effect.forEach(Array.range(1, 9000), () => Effect.yieldNow, { concurrency: 1, discard: true })
      const target = cardBy(() => nearest(ALL), {
        render: (place) => Effect.uninterruptible(Effect.as(slow, drawn(place)))
      })
      expect(saidOf(yield* verdict(target, "escape"))).toBe("the session's scope did not close")
    }))
})

describe("zoomInvariance: a hold is as wide on the screen at every zoom", () => {
  /** The nearest place, the one shown held till another is 16 px nearer in the scene's own px. */
  const held = () =>
    cardBy(() =>
      chosen(({ pointer, shown }) => {
        const far = Array.map(ALL, (place) => {
          const hold = holdAt(place)
          return Math.hypot(pointer.x - hold.x, pointer.y - hold.y)
        })
        const best = far.indexOf(Number.ReducerMin.combineAll(far))
        const now = Option.getOrElse(shown, () => best)
        return (far[now] ?? 0) - (far[best] ?? 0) < 16 ? now : best
      })
    )

  it.effect.each([{ zoom: 2, wide: 32 }, { zoom: 0.5, wide: 8 }])(
    "refuses one measured in the scene, at zoom $zoom",
    ({ wide, zoom }) =>
      Effect.gen(function*() {
        const said = saidOf(yield* verdict(held(), "zoomInvariance", zoom), zoom) ?? ""
        const found = /^a band is (\d+\.\d\d) screen px wide at zoom ([\d.]+), (\d+\.\d\d) at zoom 1$/.exec(said) ?? []
        // Sixteen px there and back is a band of sixteen, each end found to a quarter px on the far side.
        for (const over of [globalThis.Number(found[1]) - wide, globalThis.Number(found[3]) - 16]) {
          expect(over).toBeGreaterThan(0)
          expect(over).toBeLessThanOrEqual(0.75)
        }
        expect(found[2]).toBe(`${zoom}`)
      })
  )

  it.effect("compares no band where one place is always shown", () =>
    Effect.map(
      verdict(cardBy(() => chosen(() => 1)), "zoomInvariance", 2),
      (result) =>
        expect(result).toMatchObject({ checked: 0, message: "zoomInvariance checked nothing: no case reached it" })
    ))

  it.effect("compares no band with the start where two places are it", () =>
    Effect.gen(function*() {
      const again: Place = { ...HOME, at: "again" }
      const off: Place = { ...HOME, at: "off", x: 170, y: 70 }
      const listing = (places: ReadonlyArray<Place>) =>
        tray((_, _scene, part) => part === CARD ? nearest(places) : Drag.closest([]), {
          apply: (_, place) => Option.some(place.at === "again" ? HOME : place)
        })
      expect((yield* verdict(listing([HOME, off]), "zoomInvariance", 2)).checked).toBe(1)
      expect((yield* verdict(listing([HOME, again, off]), "zoomInvariance", 2)).checked).toBe(0)
    }))

  it.effect("has nothing to compare at zoom 1", () =>
    Effect.map(verdict(held(), "zoomInvariance"), (result) => expect(result.checked).toBe(0)))
})

describe("rateInvariance: 60 samples a second show what 120 do", () => {
  it.effect("refuses an operator that goes by how often it has looked", () =>
    Effect.gen(function*() {
      let looks = 0
      const target = cardBy(() => chosen(() => Math.floor(looks++ / 37) % 3))
      expect(saidOf(yield* verdict(target, "rateInvariance"))).toBe(
        "one path matches differently at 120 Hz and at 60 Hz"
      )
    }))
})

describe("handoff: a card under the pointer stays under it from place to place", () => {
  it.effect("refuses a drag that floats at home and not elsewhere", () =>
    Effect.gen(function*() {
      const target = cardBy(() => Drag.closest([Drag.withFloating(at(HOME)), ...Array.drop(PLACES, 1)]))
      expect(saidOf(yield* verdict(target, "handoff"))).toMatch(/^the grab left the pointer by \d+\.\d\d px$/)
    }))

  it.effect("refuses a picture without the card", () =>
    Effect.gen(function*() {
      const target = cardBy(() =>
        Drag.during(nearest(ALL), (scene) => ({ ...scene, marks: Array.filter(scene.marks, (m) => m.id !== CARD) }))
      )
      expect(saidOf(yield* verdict(target, "handoff"))).toBe("a preview does not draw the held part")
    }))
})

describe("chainRoundTrip: out and back is no change", () => {
  /** Always the desk, 56 px across and 42 down from home. */
  const stuck = () => chosen(() => 1)
  /** Whatever is shown, the start's picture. */
  const asBefore = () => drawn(HOME)

  it.effect("refuses a drag that stays where it went", () =>
    Effect.gen(function*() {
      expect(saidOf(yield* verdict(cardBy(stuck), "chainRoundTrip"))).toBe(
        "back at the press, mark card is 56.00 px from the start"
      )
      expect(saidOf(yield* verdict(cardBy(stuck), "chainRoundTrip", 2), 2)).toBe(
        "back at the press, mark card is 112.00 px from the start"
      )
    }))

  it.effect("refuses a drop on it though the picture is the start's", () =>
    Effect.gen(function*() {
      const target = cardBy(() => Drag.during(stuck(), asBefore))
      expect(saidOf(yield* verdict(target, "chainRoundTrip"))).toBe(
        "out and back along one path, the drop does not land on the start"
      )
    }))

  it.effect("refuses numbers that don't come back, though the picture does", () =>
    Effect.gen(function*() {
      const target = cardBy((from) => Drag.during(free(from), asBefore))
      expect(saidOf(yield* Effect.provide(verdict(target, "chainRoundTrip"), wide))).toBe(
        "out and back along one path, the drag ends continuous and its drop lands something"
      )
    }))
})

describe("rebase: an edit from elsewhere leaves the card in hand and moves the rest gently", () => {
  /** The lamp's own drag: 50 px to the right. */
  const lamp = at({ ...HOME, at: "lit", lamp: { x: 350, y: 20 } })

  it.effect("refuses a drag that goes on from where the card was pressed, not where the edit puts it", () =>
    Effect.gen(function*() {
      // The edit moves the card itself, 30 px down.
      const target = cardBy(() => free(HOME), { lamp: at({ ...HOME, at: "lower", y: 70 }) })
      expect(saidOf(yield* verdict(target, "rebase"))).toMatch(
        /^after the rebase the grab is \d+\.\d\d px from the pointer$/
      )
    }))

  it.effect("refuses a second card while the marks move", () =>
    Effect.gen(function*() {
      const ghost = box("ghost", { x: 1, y: 2, width: 3, height: 5 }, { part: CARD })
      const target = cardBy(
        () =>
          Drag.during(nearest(ALL), (scene, { epoch, pointerSeq }) =>
            epoch === 1 && pointerSeq % 7 === 0 ? { ...scene, marks: [...scene.marks, ghost] } : scene),
        { lamp }
      )
      expect(saidOf(yield* verdict(target, "rebase"))).toBe(
        "card is drawn by 2 marks in a reflow, 1 at most either side of it"
      )
    }))

  it.effect("refuses a lamp that is there at once", () =>
    Effect.gen(function*() {
      const atOnce = lampAs((m, { epoch }) => ({ ...m, x: epoch === 1 ? 350 : 300 }))
      const result = yield* verdict(cardBy(() => Drag.during(nearest(PLAIN), atOnce), { lamp }), "rebase")
      expect(saidOf(result)).toBe("mark lamp jumped 50.00 of its 50.00 px in one frame after a rebase")
    }))

  it.effect("refuses a lamp that is there too soon", () =>
    Effect.gen(function*() {
      // Fifths of the way, a sample at 120 a second each: there in five, 41.7 ms.
      let first = 0
      const soon = lampAs((m, { epoch, pointerSeq }) => {
        if (epoch === 0) first = pointerSeq
        return { ...m, x: 300 + 10 * Math.min(5, pointerSeq - first) }
      })
      const result = yield* verdict(cardBy(() => Drag.during(nearest(PLAIN), soon), { lamp }), "rebase")
      expect(saidOf(result)).toBe("mark lamp reflowed in 41.7 ms, under 150")
    }))

  it.effect("checks nothing where no edit changes the picture by 5 px", () =>
    Effect.gen(function*() {
      // Its only edit is the card's own, 4 px across: under 5 px on the screen, but not at zoom 2.
      const target = cardBy(() => nearest([HOME, { ...HOME, at: "beside", x: HOME.x + 4 }]))
      expect((yield* verdict(target, "rebase")).checked).toBe(0)
      expect((yield* verdict(target, "rebase", 2)).checked).toBeGreaterThan(0)
      const further = cardBy(() => nearest([HOME, { ...HOME, at: "beside", x: HOME.x + 5.5 }]))
      expect((yield* verdict(further, "rebase")).checked).toBeGreaterThan(0)
    }))
})
