/**
 * A drag by the arrow keys (`Session.towards`), and how fast the pointer goes (`Preview.velocity`). The card is held at
 * (106, 50); each place says how far its own held point lies from there, in screen px.
 */
import * as Drag from "@effect-diagram/drag/Drag"
import * as Camera from "@effect-diagram/scene/Camera"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { CARD, drawn, HELD, held, HOME, moved, near, nearest, type Place, press, tray } from "./places.ts"

const RIGHT = { x: 1, y: 0 }
const LEFT = { x: -1, y: 0 }
const UP = { x: 0, y: -1 }
const DOWN = { x: 0, y: 1 }

/** How far a key takes the pointer from `from`, or nothing. */
const by = <S, A>(
  s: Drag.Session<S, A>,
  direction: Scene.Point,
  big?: boolean,
  from: Scene.Point = HELD
): ReadonlyArray<number> | undefined =>
  Option.getOrUndefined(
    Option.map(s.towards(from, direction, big), (to) => [near(to.x - from.x), near(to.y - from.y)])
  )

const place = (x: number, y: number): Place => ({ at: `${x},${y}`, x: HOME.x + x, y: HOME.y + y })

describe("the arrow keys between places", () => {
  const spec = nearest([HOME, place(120, 10), place(50, 20), place(-70, -30), place(20, 90), place(5, 200)])

  it.effect("go to the nearest place that way, not the one straightest ahead", () =>
    Effect.map(held(spec), (s) => {
      expect([by(s, RIGHT), by(s, LEFT), by(s, DOWN)]).toEqual([[50, 20], [-70, -30], [20, 90]])
      // Five steps at once are for numbers: between places it is one.
      expect([by(s, RIGHT, true), by(s, { x: 7, y: 0 })]).toEqual([[50, 20], [50, 20]])
    }))

  it.effect("go nowhere where no place lies that way, or no way is given", () =>
    Effect.map(held(spec), (s) => expect([by(s, UP), by(s, { x: 0, y: 0 })]).toEqual([undefined, undefined])))

  it.effect("go from where they are asked from, not from where the pointer is", () =>
    Effect.map(held(spec), (s) => {
      const from = { x: HELD.x + 60, y: HELD.y }
      expect([by(s, RIGHT, false, from), by(s, UP, false, from)]).toEqual([[60, 10], undefined])
      // Home itself is 60 to the left; (-10, 20) lies more down than left.
      expect([by(s, LEFT, false, from), by(s, DOWN, false, from)]).toEqual([[-60, 0], [-10, 20]])
    }))

  it.effect("take a place 45° off, and none further round", () =>
    Effect.gen(function*() {
      const only = (x: number, y: number) =>
        Effect.scoped(Effect.map(held(nearest([HOME, place(x, y)])), (s) => [by(s, RIGHT), by(s, DOWN)]))
      expect(yield* only(40, 40)).toEqual([[40, 40], [40, 40]])
      expect(yield* only(40, 41)).toEqual([undefined, [40, 41]])
      expect(yield* only(41, 40)).toEqual([[41, 40], undefined])
    }))

  it.effect("pass over the place shown, and lead back to the start from it", () =>
    Effect.gen(function*() {
      const s = yield* held(spec)
      yield* moved(s, { x: HELD.x + 48, y: HELD.y + 20 })
      const from = { x: HELD.x + 48, y: HELD.y + 20 }
      // The place shown lies 2 px to the right: the next is 70 further than it.
      expect([by(s, RIGHT, false, from), by(s, LEFT, false, from)]).toEqual([[72, -10], [-48, -20]])
    }))

  it.effect("pass over a place the target refused", () =>
    Effect.gen(function*() {
      const target = tray(() => spec, {
        apply: (_, next) => next.at === "50,20" ? Option.none() : Option.some(next)
      })
      const s = yield* Drag.start(target, press())
      yield* s.awaitSettled
      expect(by(s, RIGHT)).toEqual([120, 10])
    }))

  it.effect("lead where the pointer lands a place, on the screen, however the card was pressed", () =>
    Effect.gen(function*() {
      // Zoom 2 from the drawing's (10, 5): the press at (134, 57), 4 px right of the card and 3 under, is at (248, 104).
      const at = { x: 248, y: 104 }
      const corners = Array.map([HOME, place(50, 20)], (p) => Drag.state(p, { guess: { x: p.x + 30, y: p.y + 14 } }))
      const s = yield* held(Drag.closest(corners), {
        ...press(HOME, at),
        camera: Camera.make({ x: 10, y: 5, zoom: 2 })
      })
      expect(by(s, RIGHT, false, at)).toEqual([100, 40])
    }))
})

describe("the arrow keys on numbers (`vary`)", () => {
  const free = (options: Partial<Drag.VaryOptions<Place>>) =>
    Drag.vary<Place>({
      params: [HOME.x, HOME.y],
      action: ([x = 0, y = 0]) => ({ at: "free", x, y }),
      guess: ([x = 0, y = 0]) => ({ x: x + 6, y: y + 10 }),
      ...options
    })
  const ways = <S, A>(s: Drag.Session<S, A>, big: boolean) =>
    Array.map([RIGHT, LEFT, UP, DOWN], (way) => by(s, way, big))

  it.effect("nudge each number by its own step, five with Shift", () =>
    Effect.map(held(free({ step: [5, 12] })), (s) => {
      expect(ways(s, false)).toEqual([[5, 0], [-5, 0], [0, -12], [0, 12]])
      expect(ways(s, true)).toEqual([[25, 0], [-25, 0], [0, -60], [0, 60]])
      // Between two ways, the one more in line.
      expect([by(s, { x: 2, y: 1 }), by(s, { x: 1, y: 2 })]).toEqual([[5, 0], [0, 12]])
      // However much longer the other's step is.
      expect(by(s, { x: 6, y: 5 })).toEqual([5, 0])
    }))

  it.effect("nudge by 8, or 40, when no step is given", () =>
    Effect.map(held(free({})), (s) => {
      expect(ways(s, false)).toEqual([[8, 0], [-8, 0], [0, -8], [0, 8]])
      expect(ways(s, true)).toEqual([[40, 0], [-40, 0], [0, -40], [0, 40]])
    }))

  it.effect("go nowhere a nudge leaves the constraint", () =>
    Effect.map(held(free({ constraints: [([x = 0]) => x - 110, ([, y = 0]) => 30 - y] })), (s) => {
      expect(ways(s, false)).toEqual([[8, 0], [-8, 0], [0, -8], [0, 8]])
      expect(ways(s, true)).toEqual([undefined, [-40, 0], undefined, [0, 40]])
    }))

  it.effect("nudge as far as the number moves the part on the screen", () =>
    Effect.gen(function*() {
      // One number, 3 px across and 1 up for each: a step of 4 is (12, -4), twice that at zoom 2.
      const spec = Drag.vary<Place>({
        params: [0],
        step: [4],
        action: ([a = 0]) => ({ at: "slide", x: HOME.x + 3 * a, y: HOME.y - a }),
        guess: ([a = 0]) => ({ x: HELD.x + 3 * a, y: HELD.y - a })
      })
      const s = yield* held(spec, {
        ...press(HOME, { x: 2 * HELD.x, y: 2 * HELD.y }),
        camera: Camera.make({ zoom: 2 })
      })
      expect(ways(s, false)).toEqual([[24, -8], [-24, 8], undefined, undefined])
    }))
})

describe("how fast the pointer goes", () => {
  type Samples = ReadonlyArray<readonly [t: number, x: number, y: number]>
  /** The velocity after some samples, the first the press. */
  const after = ([first, ...rest]: Samples, zoom = 1) =>
    Effect.scoped(Effect.gen(function*() {
      const [t = 0, x = 0, y = 0] = first ?? []
      const s = yield* Drag.start(tray(() => nearest([HOME])), {
        state: HOME,
        scene: drawn(HOME),
        part: CARD,
        camera: Camera.make({ zoom }),
        pointer: Drag.sample({ x, y }, 0, t)
      })
      for (const [i, [t, x, y]] of rest.entries()) yield* moved(s, { x, y }, i + 1, t)
      const v = (yield* s.latest).velocity
      return [near(v.x), near(v.y)]
    }))
  const each = (
    cases: ReadonlyArray<readonly [name: string, samples: Samples, velocity: readonly [number, number], zoom?: number]>
  ) => {
    for (const [name, samples, velocity, zoom] of cases) {
      it.effect(name, () => Effect.map(after(samples, zoom), (v) => expect(v, name).toEqual(velocity)))
    }
  }
  /** x = 3t + t²/20 and y = 100 - t + t²/50, whose slopes at 30 ms are 6 and 0.2. */
  const curve: Samples = Array.map([0, 10, 20, 30], (t) => [t, 3 * t + t * t / 20, 100 - t + t * t / 50])
  const line = (from: number, to: number, every: number): Samples =>
    Array.map(Array.range(0, (to - from) / every), (i) => {
      const t = from + i * every
      return [t, 2 * t, 50 - 3 * t]
    })
  const wild = (samples: Samples): Samples => Array.map(samples, ([t], i) => [t, i % 2 === 0 ? 900 : -400, 77 * i])

  each([
    ["the slope at the newest sample of a curve through them", curve, [6, 0.2]],
    ["the same on the screen when the drawing is zoomed", curve, [6, 0.2], 2],
    ["none from the press alone", [[0, 106, 50]], [0, 0]],
    ["the way over the time between two samples", [[5, 100, 50], [25, 160, 40]], [3, -0.5]],
    ["still counted 40 ms after the last", [[0, 100, 50], [40, 160, 30]], [1.5, -0.5]],
    ["none once 40 ms went by", [[0, 100, 50], [41, 160, 30]], [0, 0]],
    ["the best line through three when two came at once", [[0, 0, 50], [10, 10, 50], [10, 14, 50]], [1.2, 0]],
    ["none when all came at once", [[10, 0, 50], [10, 10, 50], [10, 14, 50]], [0, 0]],
    ["nothing from over 100 ms ago", [...wild(line(0, 60, 30)), ...line(90, 200, 10)], [2, -3]],
    ["nothing from more than 20 samples ago", [...wild(line(0, 16, 4)), ...line(20, 96, 4)], [2, -3]],
    ["nothing from a sample that is late", [...line(0, 40, 10), [35, 700, 700], [50, 100, -100]], [2, -3]],
    ["nothing from a sample that is no point", [...line(0, 40, 10), [45, NaN, 5], [50, 100, -100]], [2, -3]]
  ])

  it.effect("the samples merged into the press and into a move count too", () =>
    Effect.gen(function*() {
      const [press_, one, two, three] = Array.map(curve, ([t, x, y]) => ({ t, at: { x, y } }))
      if (press_ === undefined || one === undefined || two === undefined || three === undefined) {
        return expect.unreachable()
      }
      const s = yield* Drag.start(tray(() => nearest([HOME])), {
        ...press(),
        pointer: { ...one, seq: 0, coalesced: [press_] }
      })
      yield* s.move({ ...three, seq: 1, coalesced: [two] })
      yield* s.awaitSettled
      const v = (yield* s.latest).velocity
      expect([near(v.x), near(v.y)]).toEqual([6, 0.2])
    }))
})

describe("samples that say nothing", () => {
  it.effect("one that is no point leaves the pointer and the state where they were", () =>
    Effect.gen(function*() {
      const s = yield* held(nearest([HOME, place(80, 60)]))
      const before = yield* moved(s, { x: HELD.x + 70, y: HELD.y + 50 })
      for (const [i, at] of [{ x: NaN, y: 50 }, { x: 106, y: NaN }, { x: Infinity, y: 50 }].entries()) {
        const p = yield* moved(s, at, i + 2)
        expect([p.matchId, p.pointer, p.pointerSeq]).toEqual([before.matchId, before.pointer, i + 2])
      }
    }))

  it.effect("a late one leaves everything as it was; one with the same number is taken", () =>
    Effect.gen(function*() {
      const s = yield* held(nearest([HOME, place(80, 60)]))
      const before = yield* moved(s, { x: HELD.x + 70, y: HELD.y + 50 }, 5)
      expect(yield* moved(s, HELD, 4)).toBe(before)
      const p = yield* moved(s, HELD, 5)
      expect([p.matchId, p.pointer]).toEqual(["", HELD])
    }))

  it.effect("a press that is no point holds the part by its middle", () =>
    Effect.gen(function*() {
      const s = yield* held(Drag.withFloating(nearest([HOME, place(80, 60)])), press(HOME, { x: NaN, y: 50 }))
      const p = yield* moved(s, { x: 150, y: 80 })
      const card = Array.findFirst(p.scene.marks, (m) => m.id === CARD)
      expect(Option.getOrUndefined(Option.map(card, (m) => Scene.bounds([m])))).toMatchObject({ x: 135, y: 73 })
    }))
})
