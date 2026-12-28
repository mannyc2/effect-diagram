/**
 * An edit from elsewhere while the card is held (`Session.rebase`): what the drag had is asked about, the card stays under
 * the pointer, and what else the edit moved goes there over 150 ms. The clock stands still, so the time is the samples'.
 */
import * as Drag from "@effect-diagram/drag/Drag"
import type * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import {
  at,
  box,
  boxOf,
  CARD,
  cardOf,
  down,
  drawn,
  HELD,
  held,
  HOME,
  LAMP,
  moved,
  near,
  nearest,
  painted,
  type Place,
  placeDown,
  press,
  SHELF,
  tray
} from "./places.ts"

const DESK = placeDown("desk", 100)
const SILL: Place = { at: "sill", x: 60, y: 190 }
const names = (choice: Option.Option<Place>) => Option.getOrUndefined(Option.map(choice, (place) => place.at))

describe("what the edit moved", () => {
  /** The lamp 40 px across and 30 down, the shelf 20 px higher, and a plant that wasn't there. */
  const edited: Place = { ...HOME, lamp: { x: 340, y: 50 }, shelf: { x: 20, y: 240, width: 90, height: 50 } }
  const plant = box("plant", { x: 200, y: 200, width: 12, height: 24 })
  const scene: Scene.Scene = { ...drawn(edited), marks: Array.append(drawn(edited).marks, plant) }

  it.effect("goes straight there in 150 ms, what is new fading in, the card as it was", () =>
    Effect.gen(function*() {
      const s = yield* Drag.start(tray((state) => nearest([state, DESK])), press())
      yield* s.awaitSettled
      yield* s.rebase(edited, scene)
      const seen = (p: Drag.Preview<Place>) => ({
        lamp: boxOf(p.scene, LAMP),
        shelf: boxOf(p.scene, SHELF)?.height,
        plant: Array.map(Array.filter(p.scene.marks, (m) => m.id === "plant"), (m) => near(m.paint?.opacity ?? 1)),
        card: cardOf(p)
      })
      const card = { x: 100, y: 40, width: 30, height: 14 }
      expect(seen(yield* s.latest)).toMatchObject({ lamp: { x: 300, y: 20 }, shelf: 30, card })
      // 60 of 150 ms: two fifths of the way.
      expect(seen(yield* moved(s, HELD, 1, 60))).toEqual({
        lamp: { x: 316, y: 32, width: 8, height: 20 },
        shelf: 38,
        plant: [0.4],
        card
      })
      const last = yield* moved(s, HELD, 2, 151)
      expect(seen(last)).toMatchObject({ lamp: { x: 340, y: 50 }, shelf: 50, plant: [1], card })
      expect(painted(last.scene)).toEqual([SHELF, CARD, LAMP, "plant"])
    }))
})

describe("the start, after an edit", () => {
  it.effect("is the edited one: what a cancel goes back to, and what a drop is asked of", () =>
    Effect.gen(function*() {
      const edited: Place = { ...HOME, at: "edited", lamp: { x: 340, y: 50 } }
      const asked: Array<string> = []
      const target = tray((state) => nearest([state, DESK]), {
        apply: (state, next) => {
          asked.push(state.at)
          return Option.some(next)
        }
      })
      const open = Effect.gen(function*() {
        const s = yield* Drag.start(target, press())
        yield* moved(s, down(90))
        const scene = drawn(edited)
        yield* s.rebase(edited, scene)
        asked.length = 0
        return { s, scene }
      })
      const cancelled = yield* open
      yield* cancelled.s.cancel
      expect((yield* cancelled.s.latest).scene).toBe(cancelled.scene)
      const { s } = yield* open
      expect(names(yield* s.drop)).toBe("desk")
      expect(asked[asked.length - 1]).toBe("edited")
    }))
})

describe("the card, when the edit moves it", () => {
  it.effect("stays under the pointer while that rests, and goes to its new place as far as the pointer moves", () =>
    Effect.gen(function*() {
      // The edit draws the card 12 px right and 9 up, 15 px off.
      const elsewhere: Place = { ...HOME, x: 112, y: 31 }
      const s = yield* held(nearest([elsewhere, DESK]))
      yield* s.rebase(elsewhere, drawn(elsewhere))
      expect(cardOf(yield* s.latest)).toMatchObject({ x: 100, y: 40 })
      expect(cardOf(yield* moved(s, { x: HELD.x + 1, y: HELD.y }))).toMatchObject({ x: 100, y: 40 })
      // 5 px of the 15: 4 across and 3 up; then 10 more, and it is there.
      expect(cardOf(yield* moved(s, { x: HELD.x + 1, y: HELD.y - 5 }, 2))).toMatchObject({ x: 104, y: 37 })
      expect(cardOf(yield* moved(s, { x: HELD.x + 1, y: HELD.y - 16 }, 3))).toMatchObject({ x: 112, y: 31 })
    }))
})

describe("the card, when the pointer trembled off it", () => {
  it.effect("is kept where it was within half a px of where it is held, else it goes where the edit draws it", () =>
    Effect.gen(function*() {
      const elsewhere: Place = { ...HOME, x: 112, y: 31 }
      const after = (off: number) =>
        Effect.scoped(Effect.gen(function*() {
          const s = yield* Drag.start(tray((state) => nearest([state, DESK])), press())
          yield* moved(s, { x: HELD.x, y: HELD.y + off })
          yield* s.rebase(elsewhere, drawn(elsewhere))
          return [cardOf(yield* s.latest)?.x, cardOf(yield* s.latest)?.y]
        }))
      expect([yield* after(0.4), yield* after(0.6)]).toEqual([[100, 40], [112, 31]])
    }))
})

describe("what a drag held is asked about", () => {
  it.effect("is told what a drop would land and every choice, and says what was decided", () =>
    Effect.gen(function*() {
      const s = yield* held(nearest([HOME, DESK, SILL]))
      yield* moved(s, down(90))
      const told: Array<Drag.Held<Place>> = []
      const done = yield* s.rebase(HOME, drawn(HOME), {
        decide: (held) => {
          told.push(held)
          return { _tag: "Rebase", keep: [0, 2] }
        }
      })
      expect(Array.map(told, (h) => [names(h.shown), Array.map(h.choices, (c) => c.at)])).toEqual([
        ["desk", ["home", "desk", "sill"]]
      ])
      expect([done.epoch, done.decision, done.held === told[0]]).toEqual([1, { _tag: "Rebase", keep: [0, 2] }, true])
      yield* s.awaitSettled
      // The desk was let go: with the pointer still on it, home is 90 px away and the sill 145.
      expect((yield* s.latest).matchId).toBe("")
      const p = yield* moved(s, { x: 70, y: 190 }, 2)
      expect([p.matchId, p.epoch]).toEqual(["sill", 1])
      expect((yield* moved(s, down(100), 3)).matchId).not.toBe("desk")
    }))

  it.effect("keeps a number that follows the pointer only where it is named", () =>
    Effect.gen(function*() {
      const free = Drag.vary<Place>({
        params: [HOME.x, HOME.y],
        action: ([x = 0, y = 0]) => ({ at: "free", x, y }),
        guess: ([x = 0, y = 0]) => ({ x: x + 6, y: y + 10 })
      })
      const after = (keep: ReadonlyArray<number>) =>
        Effect.scoped(Effect.gen(function*() {
          const s = yield* held(Drag.closest([at(DESK), free]))
          yield* moved(s, down(30))
          const { held: had } = yield* s.rebase(HOME, drawn(HOME), { decide: () => ({ _tag: "Rebase", keep }) })
          yield* s.awaitSettled
          const p = yield* moved(s, down(40), 2)
          return { had: Array.map(had.choices, (c) => c.at), shown: names(p.shown) }
        }))
      expect(yield* after([1])).toEqual({ had: ["desk", "free"], shown: "free" })
      expect(yield* after([0])).toEqual({ had: ["desk", "free"], shown: "desk" })
    }))

  it.effect("asks for the new state's spec where that draws the point held, unless told to keep", () =>
    Effect.gen(function*() {
      const asked: Array<unknown> = []
      const target = tray((state, scene, part, point) => {
        asked.push([state.at, cardOf({ scene })?.x, part, near(point.x), near(point.y)])
        return nearest([state, DESK])
      })
      const s = yield* Drag.start(target, press())
      const moved_: Place = { at: "moved", x: 90, y: 60, width: 60, height: 28 }
      yield* s.rebase(moved_, drawn(moved_))
      yield* s.rebase(HOME, drawn(HOME), { decide: () => ({ _tag: "Rebase", keep: [0, 1] }) })
      expect(asked).toEqual([["home", 100, CARD, 106, 50], ["moved", 90, CARD, 102, 80]])
    }))

  it.effect("answers that it is over, once it is", () =>
    Effect.gen(function*() {
      const s = yield* held(nearest([HOME, DESK]))
      yield* moved(s, down(90))
      yield* s.drop
      const done = yield* s.rebase(HOME, drawn(HOME))
      expect([done.decision, done.epoch, names(done.held.shown)]).toEqual([{ _tag: "Abort" }, 0, "desk"])
    }))
})
