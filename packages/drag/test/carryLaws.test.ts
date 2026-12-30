/**
 * The feel laws on what a drag carries through a change, right at what each allows and just past it: the card through a
 * switch, the start out and back, and an edit from elsewhere, whose marks take a quarter of their way a frame at most and
 * 150 ms to be there. A sample is a 120th of a second, 8.33 ms.
 */
import * as Drag from "@effect-diagram/drag/Drag"
import type * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as String from "effect/String"
import { ALL, cardBy, chosen, DESK, free, PLAIN, saidOf, shifted, SILL, verdict } from "./lawful.ts"
import { at, box, CARD, drawn, HOME, LAMP, nearest, type Place, SHELF } from "./places.ts"
import { isRect } from "./tags.ts"
import { anchorsOf, far, NOWHERE, turns, watch } from "./watched.ts"

describe("handoff: a card under the pointer through a switch", () => {
  it.effect("may come off it by half a px there, and no more", () =>
    Effect.gen(function*() {
      const target = (by: number) =>
        cardBy(() =>
          Drag.during(Drag.withFloating(nearest(ALL)), (scene, p) =>
            p.matchId === ""
              ? scene
              : {
                ...scene,
                marks: Array.map(scene.marks, (m) => m.id === CARD && isRect(m) ? { ...m, y: m.y - by } : m)
              })
        )
      expect(yield* verdict(target(0.4), "handoff")).toMatchObject({ ok: true })
      expect(saidOf(yield* verdict(target(0.6), "handoff"))).toBe("the grab left the pointer by 0.60 px")
      expect(saidOf(yield* verdict(target(0.4), "handoff", 2), 2)).toBe("the grab left the pointer by 0.80 px")
    }))

  it.effect("is tried at every place a px or more from the press", () =>
    Effect.gen(function*() {
      // 0.78 px from home: under a px at zoom 1, over it at 2.
      const near: Place = { at: "near", x: HOME.x + 0.6, y: HOME.y + 0.5 }
      for (const [zoom, runs] of [[1, 1], [2, 2]] as const) {
        const seen = yield* watch("handoff", zoom, () => nearest([HOME, near, { at: "sill", x: 60, y: 130 }]))
        expect(seen.runs).toHaveLength(runs)
      }
    }))
})

describe("chainRoundTrip: out and back", () => {
  it.effect("leaves the picture half a px off the start's at most, on the screen", () =>
    Effect.gen(function*() {
      const target = (by: number) => cardBy(() => Drag.during(nearest(PLAIN), shifted(by)))
      expect(yield* verdict(target(0.4), "chainRoundTrip")).toMatchObject({ ok: true, checked: 3 })
      expect(saidOf(yield* verdict(target(0.6), "chainRoundTrip"))).toBe(
        "back at the press, mark lamp is 0.60 px from the start"
      )
      expect(saidOf(yield* verdict(target(0.4), "chainRoundTrip", 2), 2)).toBe(
        "back at the press, mark lamp is 0.80 px from the start"
      )
    }))

  it.effect("goes by one place, then by two, then by one", () =>
    Effect.gen(function*() {
      const places: ReadonlyArray<Place> = [
        { at: "desk", x: 156, y: 82 },
        { at: "sill", x: 60, y: 130 },
        { at: "loft", x: 210, y: 20 },
        { at: "mat", x: 190, y: 180 },
        { at: "rug", x: 320, y: 230 }
      ]
      // The nearest of them, and the start again near it.
      const away = Drag.custom({
        name: "away",
        specs: Array.map(places, (place) => at(place)),
        choose: ({ distancesPx, pointer }) =>
          Math.hypot(pointer.x - 115, pointer.y - 47) < 25
            ? Option.none()
            : Option.some(distancesPx.indexOf(Number.ReducerMin.combineAll(distancesPx)))
      })
      const seen = yield* watch("chainRoundTrip", 1, () => away)
      const stops = Array.map(seen.runs, (run) => {
        const way = turns(seen.press, run)
        const last = way.at(-1) ?? NOWHERE
        expect(far(last, seen.press)).toBeLessThan(1e-9)
        for (const p of Array.dropRight(way, 1)) {
          expect(Number.ReducerMin.combineAll(Array.map(anchorsOf(seen, places, 1), (a) => far(a, p)))).toBeLessThan(
            1e-6
          )
        }
        return way.length
      })
      // There and back turns at the place and ends at the press; by two, at the first of them again too.
      expect(stops).toEqual([2, 4, 2])
    }))
})

describe("rebase: an edit from elsewhere", () => {
  const lit = (x: number, y = HOME.y - 20): Place => ({ ...HOME, at: `lit ${x},${y}`, lamp: { x, y } })
  /** The card dragged, the lamp's own places the edits; the picture changed by how many samples ago the edit came. */
  const edited = (
    lamp: ReadonlyArray<Place>,
    during: (scene: Scene.Scene, since: number) => Scene.Scene = (scene) => scene
  ) => {
    let first = 0
    return cardBy(() =>
      Drag.during(nearest(PLAIN), (scene, p) => {
        if (p.epoch === 0) first = p.pointerSeq
        return during(scene, p.epoch === 0 ? 0 : p.pointerSeq - first)
      }), { lamp: Drag.closest(Array.map(lamp, (place) => at(place))) })
  }
  /** The lamp `way` px on from (300, 20), by the samples since the edit. */
  const going = (way: (since: number) => number) => (scene: Scene.Scene, since: number): Scene.Scene => ({
    ...scene,
    marks: Array.map(scene.marks, (m) => m.id === LAMP && isRect(m) ? { ...m, x: 300 + way(since) } : m)
  })
  const to350 = [lit(350)]

  it.effect("moves a mark a quarter of its way and half a px a frame, and no more", () =>
    Effect.gen(function*() {
      // 50 px: 13 at most. Three such steps, and the rest once 18 samples, 150 ms, are gone.
      const by = (step: number) => going((since) => since >= 18 ? 50 : Math.min(3, since) * step)
      expect(yield* verdict(edited(to350, by(13)), "rebase")).toMatchObject({ ok: true })
      expect(saidOf(yield* verdict(edited(to350, by(13.25)), "rebase"))).toBe(
        "mark lamp jumped 13.25 of its 50.00 px in one frame after a rebase"
      )
      expect(saidOf(yield* verdict(edited(to350, by(13)), "rebase", 2), 2)).toBe(
        // 26 of 100 px on the screen, where 25.5 is what it may.
        "mark lamp jumped 26.00 of its 100.00 px in one frame after a rebase"
      )
    }))

  it.effect("has it there 150 ms after, and not after 92", () =>
    Effect.gen(function*() {
      const there = (samples: number) =>
        edited(to350, going((since) => since >= samples ? 50 : Math.min(4, since) * 12))
      expect(yield* verdict(there(18), "rebase")).toMatchObject({ ok: true })
      expect(saidOf(yield* verdict(there(11), "rebase"))).toMatch(/^mark lamp reflowed in 91\.7 ms/)
    }))

  it.effect("takes a mark a hundredth of its way short for there", () =>
    Effect.gen(function*() {
      const short = (left: number) =>
        edited(to350, going((since) => since >= 18 ? 50 : Math.min(50 - left, since * 12)))
      expect(yield* verdict(short(0.6), "rebase")).toMatchObject({ ok: true })
      expect(saidOf(yield* verdict(short(0.4), "rebase"))).toMatch(/^mark lamp reflowed in 41\.7 ms/)
    }))

  it.effect("lets a mark that goes under 2 px be there at once", () =>
    Effect.gen(function*() {
      // The shelf goes 30 px, so there is something to see; the lamp `by` px, at once.
      const target = (by: number) =>
        edited(
          [{ ...lit(300 + by, 20), shelf: { x: 50, y: 240, width: 90, height: 30 } }],
          going((since) => since === 0 ? 0 : by)
        )
      expect(yield* verdict(target(1.9), "rebase")).toMatchObject({ ok: true })
      expect(saidOf(yield* verdict(target(2.1), "rebase"))).toBe(
        "mark lamp jumped 2.10 of its 2.10 px in one frame after a rebase"
      )
    }))

  /** How many edits the card's drag is handed, a session each. */
  const runs = (lamp?: Drag.Spec<Place>) =>
    Effect.map(watch("rebase", 1, () => nearest(PLAIN), lamp && { lamp }), (seen) => seen.runs.length)

  it.effect("is one that changes the picture by 5 px or more, and leaves the card in it", () =>
    Effect.gen(function*() {
      expect(yield* runs(at(lit(304.9, 20)))).toBe(0)
      expect(yield* runs(at(lit(305, 20)))).toBe(1)
      // One that makes the state it was is none.
      expect(yield* runs(at(HOME))).toBe(0)
      // And one that is drawn without the card.
      let shown = 0
      const gone = cardBy(() => Drag.during(nearest(PLAIN), (scene) => (shown++, scene)), {
        lamp: at(lit(350)),
        render: (place) => {
          const scene = drawn(place)
          return Effect.succeed(
            place.lamp?.x === 350 ? { ...scene, marks: Array.filter(scene.marks, (m) => m.id !== CARD) } : scene
          )
        }
      })
      yield* verdict(gone, "rebase")
      expect(shown).toBe(0)
    }))

  it.effect("is the others' own, two at most, and the card's where no other part has any", () =>
    Effect.gen(function*() {
      expect(yield* runs(at(lit(350)))).toBe(1)
      expect(yield* runs(Drag.closest(Array.map([350, 320, 280], (x) => at(lit(x)))))).toBe(2)
      // The desk and the sill.
      expect(yield* runs()).toBe(2)
    }))

  it.effect("draws no other part oftener than it is drawn either side of it", () =>
    Effect.gen(function*() {
      const twice = (since: number) => (scene: Scene.Scene, now: number): Scene.Scene =>
        now === since
          ? { ...scene, marks: [...scene.marks, box("other", { x: 9, y: 8, width: 5, height: 4 }, { part: SHELF })] }
          : scene
      expect(saidOf(yield* verdict(edited(to350, twice(20)), "rebase"))).toBe(
        "shelf is drawn by 2 marks in a reflow, 1 at most either side of it"
      )
      // Before the edit it was drawn twice already.
      expect(yield* verdict(edited(to350, twice(0)), "rebase")).toMatchObject({ ok: true })
    }))
})

describe("order: when the pictures come in", () => {
  it.effect("leaves a blend's picture half a px off at most", () =>
    Effect.gen(function*() {
      // Every other drag has the lamp `by` px off.
      const target = (by: number) => {
        let drags = 0
        let before = Infinity
        return cardBy(() =>
          Drag.during(Drag.between(Array.map(PLAIN, (place) => at(place))), (scene, p) => {
            if (p.pointerSeq < before) drags++
            before = p.pointerSeq
            return shifted(by * (drags % 2))(scene, p)
          })
        )
      }
      expect(yield* verdict(target(0.4), "order")).toMatchObject({ ok: true })
      expect(saidOf(yield* verdict(target(0.6), "order"))).toBe(
        "the renders held till the stop and let through first-asked first moved mark lamp 0.60 px from where the renders landing as asked put it"
      )
    }))
})

describe("small: a place given up", () => {
  const goneBy = ({ x, y }: Scene.Point) => (x - HOME.x - 6) * 0.8 + (y - HOME.y - 10) * 0.6
  /** The desk from half way there on, and home again only once `hold` px back from half way. */
  const holding = (hold: number) =>
    cardBy(() =>
      chosen(({ pointer, shown }) => {
        return goneBy(pointer) > (Option.getOrElse(shown, () => 0) === 1 ? 35 - hold : 35) ? 1 : 0
      })
    )
  /**
   * The desk from half way on, and home again more than 5 px back from where it took the desk, said only when asked
   * twice of one point: within the stickiness the drag asks first whether the match would go back, and holds it if so.
   */
  const sly = () =>
    cardBy(() => {
      let asked = NOWHERE
      let took = 0
      return chosen(({ pointer, shown }) => {
        const again = far(asked, pointer) === 0
        asked = pointer
        const gone = goneBy(pointer)
        if (Option.getOrElse(shown, () => 0) === 1) return again && gone < took - 5 ? 0 : 1
        took = gone
        return gone > 35 ? 1 : 0
      })
    })

  it.effect("may be taken again 8 px back, and the drag holds an operator that would sooner", () =>
    Effect.gen(function*() {
      expect(yield* verdict(holding(11), "small")).toMatchObject({ ok: true })
      expect(yield* verdict(holding(3), "small")).toMatchObject({ ok: true })
    }))

  it.effect("is refused where it is taken again sooner all the same", () =>
    Effect.gen(function*() {
      // The law sways across the switch by quarters of the 8 px: 2, 4, and at 6 the operator goes back.
      expect(saidOf(yield* verdict(sly(), "small"))).toMatch(/^the match went (\w*) → (\w*) → \1 in 6\.00 px$/)
    }))
})

describe("reach: what a drop lands on", () => {
  it.effect("is known by its actions where the target gives no keys", () =>
    Effect.gen(function*() {
      const keyless = (spec: Drag.Spec<Place>): Drag.Target<Place> => ({ ...cardBy(() => spec), keyOf: undefined })
      expect(yield* verdict(keyless(nearest(ALL)), "reach")).toMatchObject({ ok: true, checked: 5 })
      const tidied = Drag.onDrop(nearest(ALL), (place: Place) => ({ ...place, width: 31 }))
      expect(saidOf(yield* verdict(keyless(tidied), "reach"))).toBe(
        "the drop landed on a state the spec does not reach"
      )
    }))

  it.effect("is what the places it went by add up to, where the target chains them", () =>
    Effect.gen(function*() {
      // Each step's name is put after those before it.
      const chaining = (chain: (a: Place, b: Place) => Place): Drag.Target<Place> => ({
        ...cardBy(() => Drag.withChaining(nearest([DESK, SILL]))),
        chain
      })
      const added = (a: Place, b: Place): Place => ({ ...b, at: `${a.at}+${b.at}` })
      expect(yield* verdict(chaining(added), "reach")).toMatchObject({ ok: true })
    }))
})

describe("a card whose key changes with its place", () => {
  /** Its own name at home, another in each place, and one in the hand. */
  const nameIn = ({ at }: Place) => at === HOME.at ? CARD : String.includes(",")(at) ? "card in hand" : `card at ${at}`
  const renamed = (spec: (from: Place) => Drag.Spec<Place>, told: boolean): Drag.Target<Place> => ({
    ...cardBy(spec, {
      render: (place) => {
        const scene = drawn(place)
        return Effect.succeed({
          ...scene,
          marks: Array.map(scene.marks, (m) => m.id === CARD ? { ...m, part: nameIn(place) } : m)
        })
      }
    }),
    ...(told ? { heldAfter: (_: string, place: Place) => nameIn(place) } : {})
  })

  it.effect.each(["still", "small", "jitter", "handoff", "chainRoundTrip", "nestedReflow", "order"] as const)(
    "%s finds it by the key the target gives it there",
    (law) =>
      Effect.map(
        verdict(renamed(() => nearest(PLAIN), true), law),
        (result) => expect(result).toMatchObject({ law, ok: true })
      )
  )

  it.effect.each(["follow", "blend", "small", "handoff"] as const)(
    "%s finds it in the hand too",
    (law) => Effect.map(verdict(renamed(free, true), law), (result) => expect(result).toMatchObject({ law, ok: true }))
  )

  it.effect("is found at home alone where the target does not say", () =>
    Effect.map(
      verdict(renamed(() => nearest(PLAIN), false), "handoff"),
      // So there is no place to go to.
      (result) => expect(result).toMatchObject({ law: "handoff", ok: false, checked: 0 })
    ))
})
