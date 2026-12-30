/**
 * Which state a drag shows for where the pointer is. The card is pressed at (106, 50) and dragged down a 3-4-5 slope, so
 * how far it is from home and from a place `far` down the same slope is counted: `s` px along, home is `s` away and the
 * place `far - s`. The place takes over once it is 8 px nearer (the stickiness), and gives way likewise.
 */
import * as Drag from "@effect-diagram/drag/Drag"
import * as Camera from "@effect-diagram/scene/Camera"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Units from "@effect-diagram/scene/Units"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import {
  at as placed,
  box,
  cardOf,
  down,
  drawn,
  HELD,
  held,
  HOME,
  moved,
  near,
  nearest,
  type Place,
  placeDown,
  press,
  SHELF,
  tray,
  walked
} from "./places.ts"

const DESK = placeDown("desk", 100)

/** The names of the states shown along a way down the slope, `""` for the start. */
const shownAlong = (spec: Drag.Spec<Place>, way: ReadonlyArray<number>, options?: Partial<Drag.StartOptions<Place>>) =>
  Effect.scoped(Effect.gen(function*() {
    const s = yield* held(spec, options)
    return Array.map(yield* walked(s, Array.map(way, (far) => down(far))), (p) => p.matchId)
  }))

const each = (
  cases: ReadonlyArray<
    readonly [name: string, spec: Drag.Spec<Place>, way: ReadonlyArray<number>, shown: ReadonlyArray<string>]
  >
) => {
  for (const [name, spec, way, shown] of cases) {
    it.effect(name, () => Effect.map(shownAlong(spec, way), (got) => expect(got, name).toEqual(shown)))
  }
}

describe("the nearest of two places", () => {
  const two = nearest([HOME, DESK])
  each([
    ["home 53.9 px down, the desk 46.1 off: 7.8 nearer is not enough", two, [53.9], [""]],
    ["the desk 54.1 px down, it is 8.2 nearer", two, [54.1], ["desk"]],
    ["the desk still 46.2 px down on the way back", two, [70, 46.2], ["desk", "desk"]],
    ["home again 45.9 px down on the way back", two, [70, 45.9], ["desk", ""]],
    ["whichever is shown, between 46 and 54", two, [50, 60, 50, 40, 50], ["", "desk", "desk", "", ""]],
    ["no hold where the stickiness is 0", nearest([HOME, DESK], { stickiness: 0 }), [49.9, 53, 49.9], ["", "desk", ""]],
    ["a hold of 20 px where it is 20", nearest([HOME, DESK], { stickiness: 20 }), [59.9], [""]],
    ["and no more than that", nearest([HOME, DESK], { stickiness: 20 }), [60.1], ["desk"]],
    ["home as long as it is within `lockPast`", nearest([HOME, DESK], { lockPast: 80 }), [79.9], [""]],
    ["the desk past `lockPast`", nearest([HOME, DESK], { lockPast: 80 }), [80.1], ["desk"]]
  ])

  it.effect("is the desk after the first px past a tremor, when the spec doesn't list the start", () =>
    Effect.gen(function*() {
      expect(yield* shownAlong(nearest([DESK]), [1.9])).toEqual([""])
      expect(yield* shownAlong(nearest([DESK]), [2.1])).toEqual(["desk"])
    }))

  it.effect("comes in over 64 px of travel where only its drawing says where a part to drop on puts the card", () =>
    Effect.gen(function*() {
      const right: Place = { at: "right", x: HOME.x + 30, y: HOME.y }
      const s = yield* held(Drag.closest([placed(HOME), Drag.dropTarget<Place>(SHELF, right)]))
      const all = yield* walked(s, Array.map([20, 40, 60], (x) => ({ x: HELD.x + x, y: HELD.y })))
      // The shelf is far off. `right` is 10, 10 and 30 px off and owes 44, 24 and 4 px more: 54, 34 and 34 against
      // home's 20, 40 and 60, which holds until another is 8 px nearer.
      expect(Array.map(all, (p) => p.matchId)).toEqual(["", "", "right"])
    }))

  it.effect("is home still at `lockPast` itself", () =>
    Effect.gen(function*() {
      const s = yield* held(nearest([HOME, { at: "right", x: HOME.x + 30, y: HOME.y }], { lockPast: 20 }))
      const all = yield* walked(s, Array.map([20, 24, 10, 5], (x) => ({ x: HELD.x + x, y: HELD.y })))
      // The one shown holds in turn: 20 px from `right` it is `right` still, 25 px from it home.
      expect(Array.map(all, (p) => p.matchId)).toEqual(["", "right", "right", ""])
    }))

  it.effect("is measured across and down, not along one of them", () =>
    Effect.gen(function*() {
      // From (106, 50): `right` lies 60 across, `below` 60 down. At (130, 95) home is 51 off, `right` 57.6
      // and `below` 28.3; at (150, 66) 46.8, 22.6 and 62.2.
      const spec = nearest([HOME, { at: "right", x: 160, y: 40 }, { at: "below", x: 100, y: 100 }])
      const at = (x: number, y: number) =>
        Effect.scoped(Effect.flatMap(held(spec), (s) => Effect.map(moved(s, { x, y }), (p) => p.matchId)))
      expect(yield* at(130, 95)).toBe("below")
      expect(yield* at(150, 66)).toBe("right")
    }))

  it.effect("changes at the same point of the screen when the drawing is zoomed", () =>
    Effect.gen(function*() {
      // At zoom 2 the desk is 200 screen px off: 8 screen px nearer from 104 screen px on, 52 px of the drawing.
      const at = (screen: number) => {
        const from = { x: 2 * HELD.x, y: 2 * HELD.y }
        return Effect.scoped(Effect.gen(function*() {
          const s = yield* held(two, { ...press(HOME, from), camera: Camera.make({ zoom: 2 }) })
          const p = yield* moved(s, down(screen, from))
          return [p.matchId, near(p.pointer.x - HELD.x), near(p.pointer.y - HELD.y)]
        }))
      }
      expect(yield* at(103.8)).toEqual(["", 41.52, 31.14])
      expect(yield* at(104.2)).toEqual(["desk", 41.68, 31.26])
    }))
})

describe("a hand that trembles", () => {
  const two = nearest([HOME, DESK], { stickiness: 0 })
  it.effect("changes nothing within 2 px of where the pointer last moved, and does past them", () =>
    Effect.gen(function*() {
      expect(yield* shownAlong(two, [51, 49.1])).toEqual(["desk", "desk"])
      expect(yield* shownAlong(two, [51, 48.9])).toEqual(["desk", ""])
    }))

  it.effect("trembles as far as the feel says, and is held as long", () =>
    Effect.gen(function*() {
      const feel = {
        ...(yield* Drag.Feel),
        jitterPx: Units.ScreenPx.set(6),
        stickinessPx: Units.ScreenPx.set(30)
      }
      const along = (spec: Drag.Spec<Place>, way: ReadonlyArray<number>) =>
        shownAlong(spec, way).pipe(Effect.provideService(Drag.Feel, feel))
      expect(yield* along(two, [51, 45.1])).toEqual(["desk", "desk"])
      expect(yield* along(two, [51, 44.9])).toEqual(["desk", ""])
      // Home holds till the desk is 30 nearer: 65 px down.
      expect(yield* along(nearest([HOME, DESK]), [64.9])).toEqual([""])
      expect(yield* along(nearest([HOME, DESK]), [65.1])).toEqual(["desk"])
    }))
})

describe("places that are alike", () => {
  const twins = (a: string, b: string) => nearest([HOME, placeDown(a, 100), placeDown(b, 100)])
  each([
    ["the first listed of two at one point", twins("one", "two"), [80, 95, 110], ["one", "one", "one"]],
    ["the first listed, whatever its name", twins("two", "one"), [80, 95, 110], ["two", "two", "two"]]
  ])

  it.effect("the first listed of two as near, one across and one down", () =>
    Effect.gen(function*() {
      const across: Place = { at: "across", x: HOME.x + 100, y: HOME.y }
      const below: Place = { at: "below", x: HOME.x, y: HOME.y + 100 }
      const at = (places: ReadonlyArray<Place>) =>
        Effect.scoped(Effect.flatMap(
          held(nearest(places)),
          (s) => Effect.map(moved(s, { x: HELD.x + 90, y: HELD.y + 90 }), (p) => p.matchId)
        ))
      expect(yield* at([across, below])).toBe("across")
      expect(yield* at([below, across])).toBe("below")
    }))
})

describe("whenFar", () => {
  const TRASH = placeDown("trash", 300)
  // Home alone is near: how far down is how far from it. The trash itself is no nearer place: it only stands behind.
  const far = (gaps: Drag.Gaps) => Drag.whenFar(nearest([HOME]), placed(TRASH), gaps)
  each([
    ["the near state up to `gapOut`", far({ gapIn: 20, gapOut: 60 }), [59.9], [""]],
    ["the background past `gapOut`", far({ gapIn: 20, gapOut: 60 }), [60.1], ["trash"]],
    ["the background till back inside `gapIn`", far({ gapIn: 20, gapOut: 60 }), [70, 20.1], ["trash", "trash"]],
    ["the near state once inside `gapIn`", far({ gapIn: 20, gapOut: 60 }), [70, 19.9], ["trash", ""]],
    ["the larger gap out, given the other way round", far({ gapIn: 60, gapOut: 20 }), [59.9, 63, 23, 19], [
      "",
      "trash",
      "trash",
      ""
    ]],
    ["48 px out when no gap is given", far({}), [47.9], [""]],
    ["past 48 px when no gap is given", far({}), [48.1], ["trash"]],
    ["back inside 40 px when no gap is given", far({}), [60, 40.1, 37], ["trash", "trash", ""]]
  ])

  it.effect("is as far as the feel says, less its stickiness on the way back", () =>
    Effect.gen(function*() {
      const feel = {
        ...(yield* Drag.Feel),
        farPx: Units.ScreenPx.set(90),
        stickinessPx: Units.ScreenPx.set(30)
      }
      const along = (way: ReadonlyArray<number>) =>
        shownAlong(far({}), way).pipe(Effect.provideService(Drag.Feel, feel))
      expect(yield* along([89.9])).toEqual([""])
      expect(yield* along([90.1])).toEqual(["trash"])
      expect(yield* along([120, 60.1])).toEqual(["trash", "trash"])
      expect(yield* along([120, 59.9])).toEqual(["trash", ""])
    }))
})

describe("a place over a part (`dropTarget`)", () => {
  /** On the shelf's right, past home: x 200 to 260, y 120 to 150. The card lies on it at (205, 122), held at (211, 132). */
  const shelf: Scene.Box = { x: 200, y: 120, width: 60, height: 30 }
  const home: Place = { ...HOME, shelf }
  const on: Place = { at: "on", x: 205, y: 122, shelf }
  /** The state at each point, each reached by a drag of its own: pressed at home, a far corner first, then there. */
  const over = (
    spec: Drag.Spec<Place>,
    points: ReadonlyArray<readonly [x: number, y: number]>,
    way: ReadonlyArray<Scene.Point> = []
  ) =>
    Effect.forEach(points, ([x, y]) =>
      Effect.scoped(Effect.gen(function*() {
        const s = yield* Drag.start(tray(() => spec), press(home))
        yield* s.awaitSettled
        const all = yield* walked(s, [...way, { x, y }])
        return all[all.length - 1]?.matchId
      })), { concurrency: 1 })

  /** A state held 6 px past the shelf's right edge: nearer than the shelf's own card, but for the shelf. */
  const beside: Place = { at: "beside", x: 260, y: 125, shelf }

  it.effect("takes the pointer anywhere over the part, and past it from where its card is drawn", () =>
    Effect.gen(function*() {
      const spec = Drag.closest([placed(home), Drag.dropTarget<Place>("shelf", on), placed(beside)])
      // (245, 148): in the shelf, 37.6 from the card's place there, 23.8 from `beside`, held at (266, 135).
      expect(yield* over(spec, [[245, 148], [201, 121], [245, 152], [245, 118]])).toEqual([
        "on",
        "on",
        "beside",
        "beside"
      ])
      // Above the shelf, and past 8 px of it: the nearer of the two places, `on` held at (211, 132).
      expect(yield* over(spec, [[215, 105]], [{ x: 130, y: 160 }, { x: 150, y: 140 }])).toEqual(["on"])
    }))

  it.effect("gives way inside the part to a place drawn within 8 px of the pointer", () =>
    Effect.gen(function*() {
      const inside: Place = { at: "inside", x: 239, y: 130, shelf }
      const spec = Drag.closest([placed(home), Drag.dropTarget<Place>("shelf", on), placed(inside)])
      // `inside` is held at (245, 140).
      expect(yield* over(spec, [[245, 147.9], [245, 131.9], [237.1, 140]])).toEqual(["inside", "on", "inside"])
    }))

  it.effect("holds on 8 px round the part once shown", () =>
    Effect.gen(function*() {
      const spec = Drag.closest([placed(home), Drag.dropTarget<Place>("shelf", on), placed(beside)])
      const before = [{ x: 245, y: 145 }]
      expect(yield* over(spec, [[245, 157.9], [245, 112.1]], before)).toEqual(["on", "on"])
      expect(yield* over(spec, [[245, 158.1], [245, 111.9]], before)).toEqual(["beside", "beside"])
    }))

  it.effect("the smaller of two parts that both hold the pointer, listed first or last", () =>
    Effect.gen(function*() {
      // The lamp is 8 × 20, inside the shelf's 60 × 30; no card is drawn near.
      const lamp = { x: 240, y: 125 }
      const far = { x: 20, y: 200 }
      const under: Place = { at: "under", ...far, shelf, lamp }
      const byLamp: Place = { at: "lamp", ...far, y: 230, shelf, lamp }
      const a = Drag.dropTarget<Place>("shelf", under)
      const b = Drag.dropTarget<Place>("lamp", byLamp)
      const start = { ...home, lamp }
      const at = (specs: ReadonlyArray<Drag.Spec<Place>>, x: number) =>
        Effect.scoped(Effect.gen(function*() {
          const s = yield* Drag.start(tray(() => Drag.closest([placed(start), ...specs])), press(start))
          yield* s.awaitSettled
          return (yield* moved(s, { x, y: 135 })).matchId
        }))
      expect([yield* at([a, b], 244), yield* at([b, a], 244)]).toEqual(["lamp", "lamp"])
      expect([yield* at([a, b], 236), yield* at([b, a], 236)]).toEqual(["under", "under"])
    }))

  it.effect("the part where its state draws it, or where the drag began when asked", () =>
    Effect.gen(function*() {
      // The state moves the shelf from x 200 to x 300; its card goes far off.
      const gone: Place = { at: "gone", x: 20, y: 230, shelf: { ...shelf, x: 300 } }
      const spec = (within: "state" | "start") =>
        Drag.closest([placed(home), Drag.dropTarget<Place>("shelf", gone, { in: within })])
      const way = [{ x: 130, y: 160 }]
      expect(yield* over(spec("start"), [[230, 135], [330, 135]], way)).toEqual(["gone", ""])
      expect(yield* over(spec("state"), [[230, 135], [330, 135]], way)).toEqual(["", "gone"])
    }))
})

describe("a part only the next state draws", () => {
  it.effect("takes the pointer over where that state draws it, once the way there is paid", () =>
    Effect.gen(function*() {
      const into: Place = { at: "into", x: 20, y: 230 }
      const bin = {
        ...drawn(into),
        marks: [...drawn(into).marks, box("bin", { x: 200, y: 100, width: 60, height: 40 })]
      }
      const spec = Drag.closest([placed(HOME), Drag.dropTarget<Place>("bin", into)])
      const s = yield* Drag.start(
        tray(() => spec, { render: (p) => Effect.succeed(p === into ? bin : drawn(p)) }),
        press()
      )
      yield* s.awaitSettled
      const all = yield* walked(s, [{ x: 130, y: 70 }, { x: 170, y: 90 }, { x: 190, y: 120 }, { x: 205, y: 135 }, {
        x: 255,
        y: 105
      }])
      expect([all[0]?.matchId, all[4]?.matchId]).toEqual(["", "into"])
      // Past its edge and the 8 px it holds on, home is as near as the card in the corner.
      expect((yield* moved(s, { x: 270, y: 95 }, 6)).matchId).toBe("")
    }))
})

describe("a camera with no zoom", () => {
  for (const zoom of [0, -2, NaN]) {
    it.effect(`is read as zoom 1: ${zoom}`, () =>
      Effect.gen(function*() {
        const two = nearest([HOME, DESK])
        const at = (far: number) => shownAlong(two, [far], { camera: { ...Camera.make(), zoom } })
        expect([yield* at(53.9), yield* at(54.1)]).toEqual([[""], ["desk"]])
      }))
  }
})

describe("an operator of one's own", () => {
  it.effect("is told where the pointer is, how far each child is on screen, and which is shown", () =>
    Effect.gen(function*() {
      const seen: Array<Drag.CustomView> = []
      const corner = (place: Place) => Drag.state(place, { guess: { x: place.x, y: place.y } })
      const spec = Drag.custom<Place, Place>({
        name: "second",
        specs: [corner(HOME), corner(DESK), Drag.closest<Place, Place>([])],
        choose: (view) => {
          seen.push(view)
          return Option.some(1)
        }
      })
      yield* Effect.scoped(Effect.gen(function*() {
        // Pressed 2 px left of the card and 1 px over it, at zoom 2: held at its corner, that far off.
        const at = { x: 2 * (HOME.x - 2), y: 2 * (HOME.y - 1) }
        const s = yield* held(spec, { ...press(HOME, at), camera: Camera.make({ zoom: 2 }) })
        seen.length = 0
        yield* walked(s, [down(60, at), down(80, at)])
      }))
      const read = Array.map(seen, (v) => ({
        x: near(v.pointer.x),
        y: near(v.pointer.y),
        far: Array.map(v.distancesPx, near),
        shown: Option.getOrUndefined(v.shown)
      }))
      // 60 screen px are 30 of the drawing's; the desk is 200 screen px from home.
      expect(read[0]).toEqual({ x: 122, y: 57, far: [60, 140, Infinity], shown: undefined })
      expect(read[read.length - 1]).toEqual({ x: 130, y: 63, far: [80, 120, Infinity], shown: 1 })
    }))

  it.effect("shows the start when it picks none, or one that isn't there", () =>
    Effect.gen(function*() {
      const picks = (pick: Option.Option<number>) =>
        Drag.custom<Place, Place>({ name: "odd", specs: [placed(DESK)], choose: () => pick })
      expect(yield* shownAlong(picks(Option.none()), [90])).toEqual([""])
      expect(yield* shownAlong(picks(Option.some(3)), [90])).toEqual([""])
      expect(yield* shownAlong(picks(Option.some(0)), [90])).toEqual(["desk"])
    }))

  it.effect("stays at the start it went back to while the hand rests there, and is told no child is shown", () =>
    Effect.gen(function*() {
      const told: Array<number> = []
      const spec = Drag.custom<Place, Place>({
        name: "away",
        specs: [placed(DESK)],
        choose: ({ pointer, shown }) => {
          told.push(Option.getOrElse(shown, () => -1))
          return pointer.x > 130 ? Option.some(0) : Option.none()
        }
      })
      const s = yield* held(spec)
      // To x 154, back to x 114 and a rest there: 16 px short of 130, and 50 px from where the desk was shown.
      const all = yield* walked(s, [down(60), down(10), down(10)])
      expect(Array.map(all, (p) => p.matchId)).toEqual(["desk", "", ""])
      yield* moved(s, down(15), 4)
      expect(told[told.length - 1]).toBe(-1)
      expect(yield* s.drop).toEqual(Option.none())
    }))
})

describe("many places, none guessed", () => {
  it.effect("each takes over where it is drawn, once the pointer has gone 64 px", () =>
    Effect.gen(function*() {
      // One every 40 px: from one to the next, 24 px on, where that is 8 px nearer.
      const places = Array.map(Array.range(1, 12), (i) => Drag.state(placeDown(`${i}`, 40 * i)))
      const way = Array.flatMap(Array.range(1, 11), (i) => [40 * i + 23, 40 * i + 26])
      const shown = yield* shownAlong(Drag.closest([Drag.state(HOME), ...places]), way)
      expect(Array.drop(shown, 6)).toEqual(Array.flatMap(Array.range(4, 11), (i) => [`${i}`, `${i + 1}`]))
    }))
})

describe("nothing to go to", () => {
  each([
    ["the start, for a spec that lists nothing", nearest([]), [10, 90], ["", ""]],
    ["the start, for a spec that lists only the start", nearest([HOME]), [10, 90], ["", ""]]
  ])

  it.effect("a state `apply` refuses is passed over for the next nearest, and is no choice", () =>
    Effect.gen(function*() {
      const near = placeDown("near", 60)
      const target = tray(() => nearest([HOME, near, DESK]), {
        apply: (_, next) => next.at === "near" ? Option.none() : Option.some(next)
      })
      const s = yield* Drag.start(target, press())
      yield* s.awaitSettled
      const [a, b] = yield* walked(s, [down(30), down(65)])
      expect([a?.matchId, b?.matchId]).toEqual(["", "desk"])
      expect(b === undefined ? undefined : cardOf(b)).toEqual({ x: 180, y: 100, width: 30, height: 14 })
    }))
})

describe("how many drawings are kept", () => {
  /** The states drawn again as the pointer goes to each place, after all four were drawn once. */
  const again = (keep: number | undefined) =>
    Effect.scoped(Effect.gen(function*() {
      const places = Array.map([30, 70, 120, 180], (far) => placeDown(`${far}`, far))
      const log: Array<string> = []
      const target = tray(() => nearest([HOME, ...places]), {
        render: (state) =>
          Effect.sync(() => {
            log.push(state.at)
            return drawn(state)
          })
      })
      const s = yield* Drag.start(target, { ...press(), keep })
      yield* s.awaitSettled
      const first = [...log]
      log.length = 0
      yield* walked(s, [down(30), down(70), down(120)])
      return { first, log }
    }))

  it.effect("those nearest the pointer: one let go is drawn again when it is shown", () =>
    Effect.gen(function*() {
      expect(yield* again(2)).toEqual({ first: ["30", "70", "120", "180"], log: ["120"] })
      expect(yield* again(undefined)).toEqual({ first: ["30", "70", "120", "180"], log: [] })
    }))
})
