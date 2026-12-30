/**
 * Where a press takes hold of a part, and where the part is drawn while the pointer has it. The card (30 × 14) is held 6
 * px in and 10 px down, so wherever a floating card is drawn its corner is the pointer less (6, 10).
 */
import * as Drag from "@effect-diagram/drag/Drag"
import * as Camera from "@effect-diagram/scene/Camera"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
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
  tray,
  walked
} from "./places.ts"

const DESK = placeDown("desk", 100)
const card = (x: number, y: number, width = 30, height = 14): Scene.Box => ({ x, y, width, height })

describe("a floating part", () => {
  const floating = Drag.withFloating(nearest([HOME, DESK]))
  for (
    const [name, to, state] of [
      ["over its start", { x: 110, y: 57 }, ""],
      ["between two places", { x: 140, y: 90 }, ""],
      ["over the next place, not in it", { x: 190, y: 105 }, "desk"],
      ["past the drawing's edge", { x: 600, y: 500 }, "desk"],
      ["left of the drawing and over it", { x: -50, y: -20 }, ""]
    ] as const
  ) {
    it.effect(`is on the pointer ${name}`, () =>
      Effect.gen(function*() {
        const p = yield* moved(yield* held(floating), to)
        expect([p.matchId, cardOf(p)]).toEqual([state, card(to.x - 6, to.y - 10)])
      }))
  }

  it.effect("stands in its place when it doesn't float, wherever the pointer is", () =>
    Effect.gen(function*() {
      const s = yield* held(nearest([HOME, DESK]))
      const [a, b] = yield* walked(s, [{ x: 140, y: 70 }, { x: 200, y: 160 }])
      expect(Array.map([a, b], (p) => p === undefined ? undefined : cardOf(p))).toEqual([card(100, 40), card(180, 100)])
    }))

  it.effect("is held by the same share of its box when a state draws it larger", () =>
    Effect.gen(function*() {
      // 60 × 56: 0.2 of the width is 12 px, 5/7 of the height 40.
      const large: Place = { ...DESK, width: 60, height: 56 }
      const p = yield* moved(yield* held(Drag.withFloating(nearest([HOME, large]))), { x: 200, y: 150 })
      expect([p.matchId, cardOf(p)]).toEqual(["desk", card(188, 110, 60, 56)])
    }))

  it.effect("keeps its distance from a press beside it", () =>
    Effect.gen(function*() {
      // Pressed 4 px right of the card and 3 px under it: held at its corner (130, 54), that far from the pointer.
      const s = yield* held(floating, press(HOME, { x: 134, y: 57 }))
      const p = yield* moved(s, { x: 234, y: 107 })
      expect(cardOf(p)).toEqual(card(200, 90))
    }))

  it.effect("is painted over the other parts, the rest of it with it in its own order", () =>
    Effect.gen(function*() {
      const grip = (place: Place): Scene.Scene => {
        const scene = drawn(place)
        const mark = box("grip", { x: place.x + 25, y: place.y + 2, width: 3, height: 9 }, { part: CARD })
        return { ...scene, marks: Array.append(scene.marks, mark) }
      }
      const drag = (spec: Drag.Spec<Place>) =>
        Effect.scoped(Effect.gen(function*() {
          const s = yield* Drag.start(
            tray(() => spec, { render: (place) => Effect.succeed(grip(place)) }),
            { ...press(), scene: grip(HOME) }
          )
          yield* s.awaitSettled
          const p = yield* moved(s, { x: 200, y: 150 })
          return { order: painted(p.scene), grip: boxOf(p.scene, "grip"), lamp: boxOf(p.scene, LAMP) }
        }))
      const lamp = { x: 300, y: 20, width: 8, height: 20 }
      expect(yield* drag(nearest([HOME, DESK]))).toEqual({
        order: [SHELF, CARD, LAMP, "grip"],
        grip: { x: 205, y: 102, width: 3, height: 9 },
        lamp
      })
      expect(yield* drag(floating)).toEqual({
        order: [SHELF, LAMP, CARD, "grip"],
        grip: { x: 219, y: 142, width: 3, height: 9 },
        lamp
      })
    }))

  it.effect("is on the pointer inside a group that turns it and draws it larger", () =>
    Effect.gen(function*() {
      // The group takes (x, y) to (300 - 2y, 2x): the card at (10, 20) is drawn 28 across and 60 down from (232, 20).
      const turned = (place: Place): Scene.Scene => ({
        ...Scene.empty(400, 300),
        groups: [{ id: "g", transform: [0, 2, -2, 0, 300, 0] }],
        marks: [box(CARD, { x: place.x, y: place.y, width: 30, height: 14 }, { group: "g" })]
      })
      const start: Place = { at: "start", x: 10, y: 20 }
      const next: Place = { at: "next", x: 70, y: 40 }
      const s = yield* Drag.start(
        tray(() => Drag.withFloating(Drag.closest([Drag.state(start), Drag.state(next)])), {
          render: (place) => Effect.succeed(turned(place))
        }),
        { state: start, scene: turned(start), part: CARD, pointer: Drag.sample({ x: 240, y: 35 }, 0, 0) }
      )
      yield* s.awaitSettled
      expect(boxOf(turned(start), CARD)).toEqual(card(232, 20, 28, 60))
      const way = yield* walked(s, [{ x: 243, y: 50 }, { x: 220, y: 90 }, { x: 215, y: 120 }, { x: 205, y: 160 }])
      expect(Array.map(way, cardOf)).toEqual([
        card(235, 35, 28, 60),
        card(212, 75, 28, 60),
        card(207, 105, 28, 60),
        card(197, 145, 28, 60)
      ])
      expect(way[3]?.matchId).toBe("next")
    }))
})

describe("a part drawn through a map of its own", () => {
  /** Turned a quarter round (0, 0), the card at (20, -60) is drawn 14 across and 30 down from (46, 20). */
  const card_ = box(CARD, { x: 20, y: -60, width: 30, height: 14 })
  const scenes: ReadonlyArray<readonly [string, Scene.Scene]> = [
    ["a pose about a point", {
      ...Scene.empty(400, 300),
      marks: [{ ...card_, pose: { rotate: 90, origin: { x: 0, y: 0 } } }]
    }],
    ["a map", { ...Scene.empty(400, 300), marks: [{ ...card_, transform: [0, 1, -1, 0, 0, 0] }] }],
    ["the scene's camera, twice as large", {
      ...Scene.empty(400, 300),
      camera: [2, 0, 0, 2, 0, 0],
      marks: [box(CARD, { x: 20, y: 30, width: 7, height: 15 })]
    }]
  ]
  for (const [name, scene] of scenes) {
    it.effect(`floats as far as the pointer goes: ${name}`, () =>
      Effect.gen(function*() {
        const b = boxOf(scene, CARD) ?? { x: NaN, y: NaN, width: NaN, height: NaN }
        expect([b.width, b.height]).toEqual([14, 30])
        const from = { x: b.x + 4, y: b.y + 9 }
        const target = tray(() => Drag.withFloating(Drag.closest([Drag.state(HOME), Drag.state(DESK)])), {
          render: () => Effect.succeed(scene)
        })
        const s = yield* Drag.start(target, {
          state: HOME,
          scene,
          part: CARD,
          pointer: Drag.sample(from, 0, 0)
        })
        yield* s.awaitSettled
        const p = yield* moved(s, { x: from.x + 37, y: from.y + 11 })
        expect(cardOf(p)).toEqual({ ...b, x: near(b.x + 37), y: near(b.y + 11) })
      }))
  }
})

describe("a snap radius", () => {
  // The desk holds the point (186, 110); 3-4-5 slopes again, so `far` px short of it is counted.
  const short = (far: number) => down(100 - far)
  const spec = nearest([HOME, DESK])
  for (
    const [name, snapping, far, snaps] of [
      ["in its place within the radius", Drag.withSnapRadius(spec, 12), 11.9, true],
      ["on the pointer past it", Drag.withSnapRadius(spec, 12), 12.1, false],
      ["the outer of two radii", spec.pipe(Drag.withSnapRadius(12), Drag.withSnapRadius(20)), 19.9, true],
      ["the outer of two, though smaller", spec.pipe(Drag.withSnapRadius(20), Drag.withSnapRadius(12)), 12.1, false]
    ] as const
  ) {
    it.effect(name, () =>
      Effect.gen(function*() {
        const p = yield* moved(yield* held(snapping), short(far))
        const to = short(far)
        expect([p.matchId, cardOf(p)]).toEqual([
          "desk",
          snaps ? card(180, 100) : card(near(to.x - 6), near(to.y - 10))
        ])
      }))
  }

  // On the shelf the card holds the point (66, 260), and the shelf holds the pointer all the way there.
  const shelved: Place = { at: "shelf", x: 60, y: 250 }
  const onShelf = Drag.withSnapRadius(Drag.closest([at(HOME), Drag.dropTarget<Place>(SHELF, shelved)]), 12)
  for (
    const [name, far, snaps] of [
      ["in its place on a part it is dropped on (`dropTarget`), within the radius", 11.9, true],
      ["on the pointer past it, over the same part", 12.1, false]
    ] as const
  ) {
    it.effect(name, () =>
      Effect.gen(function*() {
        const to = { x: 66 + 0.8 * far, y: 260 - 0.6 * far }
        const p = yield* moved(yield* held(onShelf), to)
        expect([p.matchId, cardOf(p)]).toEqual([
          "shelf",
          snaps ? card(60, 250) : card(near(to.x - 6), near(to.y - 10))
        ])
      }))
  }

  it.effect("is counted on the screen, not in the drawing", () =>
    Effect.gen(function*() {
      const from = { x: 2 * HELD.x, y: 2 * HELD.y }
      const xAt = (far: number) =>
        Effect.scoped(Effect.gen(function*() {
          const s = yield* held(Drag.withSnapRadius(spec, 12), {
            ...press(HOME, from),
            camera: Camera.make({ zoom: 2 })
          })
          return cardOf(yield* moved(s, down(200 - far, from)))?.x
        }))
      // 13 screen px short is 6.5 of the drawing's, 5.2 of them across.
      expect(yield* xAt(11.9)).toBe(180)
      expect(yield* xAt(13)).toBe(174.8)
    }))
})

describe("a part that follows its numbers (`vary`)", () => {
  /** The card anywhere on the tray, its corner the two numbers. */
  const free = (constraints?: ReadonlyArray<(q: ReadonlyArray<number>) => number>) =>
    Drag.vary<Place>({
      params: [HOME.x, HOME.y],
      action: ([x = 0, y = 0]) => ({ at: "free", x, y }),
      guess: ([x = 0, y = 0]) => ({ x: x + 6, y: y + 10 }),
      constraints
    })
  const landed = (choice: Option.Option<Place>) => {
    const place = Option.getOrUndefined(choice)
    return place === undefined ? undefined : [Number.round(place.x, 2), Number.round(place.y, 2)]
  }

  it.effect("is under the pointer, and lands its numbers", () =>
    Effect.gen(function*() {
      const s = yield* held(free())
      const p = yield* moved(s, { x: 163, y: 91 })
      expect([p.continuous, cardOf(p)]).toEqual([true, card(157, 81)])
      expect(landed(yield* s.drop)).toEqual([157, 81])
    }))

  it.effect("is under the pointer though its guess is off, by as much everywhere", () =>
    Effect.gen(function*() {
      // Guessed at the card's corner, 6 px left of where it is held and 10 over.
      const spec = Drag.vary<Place>({
        params: [HOME.x, HOME.y],
        action: ([x = 0, y = 0]) => ({ at: "free", x, y }),
        guess: ([x = 0, y = 0]) => ({ x, y })
      })
      const s = yield* held(spec)
      const p = yield* moved(s, { x: 163, y: 91 })
      expect([cardOf(p), landed(p.choice)]).toEqual([card(157, 81), [157, 81]])
    }))

  it.effect("stops at the nearest point its constraint allows, each number kept by its own", () =>
    Effect.gen(function*() {
      // No lower than y 60: 40 px further down moves the card across alone.
      const s = yield* held(free([([, y = 0]) => y - 60]))
      const way = Array.map(Array.range(1, 12), (i) => ({ x: HELD.x + 5 * i, y: HELD.y + 5 * i }))
      const all = yield* walked(s, way)
      const last = all[all.length - 1]
      expect(last === undefined ? undefined : landed(last.choice)).toEqual([160, 60])
    }))
})

describe("numbers whose point is known only by drawing them (`vary` with no guess)", () => {
  /** Two numbers from (10, 20): the first moves the card 3 px across for each, the second 2 px up. */
  const slide = (options?: Partial<Drag.VaryOptions<ReadonlyArray<number>>>) =>
    Drag.vary<ReadonlyArray<number>>({ params: [10, 20], step: [4, 6], action: (q) => q, ...options })
  const drawnAt = ([a = 0, b = 0]: ReadonlyArray<number>) =>
    drawn({ at: "", x: HOME.x + 3 * (a - 10), y: HOME.y - 2 * (b - 20) })
  /** The numbers drawn before the pointer moved (each nudged, then as they stand), and the drag. */
  const opened = (spec: Drag.Spec<ReadonlyArray<number>>, fails: (q: ReadonlyArray<number>) => boolean = () => false) =>
    Effect.gen(function*() {
      const asked: Array<ReadonlyArray<number>> = []
      const target = Drag.target<ReadonlyArray<number>, never, string>({
        render: (q) =>
          Effect.suspend(() => {
            asked.push(q)
            return fails(q) ? Effect.fail("no room") : Effect.succeed(drawnAt(q))
          }),
        specAt: () => spec
      })
      const s = yield* Drag.start(target, {
        state: [10, 20],
        scene: drawnAt([10, 20]),
        part: CARD,
        pointer: Drag.sample(HELD, 0, 0)
      })
      yield* s.awaitSettled
      return { s, first: [...asked] }
    })
  const numbers = (p: Drag.Preview<ReadonlyArray<number>>) =>
    Option.getOrUndefined(Option.map(p.choice, Array.map((n) => Number.round(n, 3))))

  it.effect("each number is drawn a step on first, and then they follow the pointer", () =>
    Effect.gen(function*() {
      const { first, s } = yield* opened(slide())
      expect(first).toEqual([[14, 20], [10, 26], [10, 20]])
      // 30 px across are 10 of the first; 16 px up are 8 of the second.
      const p = yield* moved(s, { x: HELD.x + 30, y: HELD.y - 16 })
      expect([numbers(p), cardOf(p)]).toEqual([[20, 28], card(130, 24)])
    }))

  it.effect("they find the pointer where what is drawn goes by a curve", () =>
    Effect.gen(function*() {
      // Across a + b / 2 + a² / 100, down b - a / 4.
      const curved = ([a = 0, b = 0]: ReadonlyArray<number>) =>
        drawn({ at: "", x: HOME.x + a + b / 2 + a * a / 100, y: HOME.y + b - a / 4 })
      const target = Drag.target<ReadonlyArray<number>>({
        render: curved,
        specAt: () => Drag.vary<ReadonlyArray<number>>({ params: [0, 0], action: (q) => q })
      })
      const s = yield* Drag.start(target, {
        state: [0, 0],
        scene: curved([0, 0]),
        part: CARD,
        pointer: Drag.sample(HELD, 0, 0)
      })
      yield* s.awaitSettled
      yield* walked(s, Array.map(Array.range(1, 10), (i) => ({ x: HELD.x + 6 * i, y: HELD.y + 2 * i })))
      // At rest there: a = 40 and b = 30 give 40 + 15 + 16 = 71 across and 20 down.
      yield* walked(s, Array.replicate({ x: HELD.x + 71, y: HELD.y + 20 }, 8), 11)
      const [a = 0, b = 0] = numbers(yield* s.latest) ?? []
      expect([Math.abs(a - 40) < 0.5, Math.abs(b - 30) < 0.5], `${a}, ${b}`).toEqual([true, true])
    }))

  it.effect("a step back where a step on leaves the constraint", () =>
    Effect.gen(function*() {
      const { first, s } = yield* opened(slide({ constraints: [([a = 0]) => a - 12] }))
      expect(first).toEqual([[6, 20], [10, 26], [10, 20]])
      expect(numbers(yield* moved(s, { x: HELD.x - 21, y: HELD.y + 10 }))).toEqual([3, 15])
    }))

  it.effect("a step back where the step on can't be drawn", () =>
    Effect.gen(function*() {
      const { first, s } = yield* opened(slide(), ([, b = 0]) => b === 26)
      expect(first).toEqual([[14, 20], [10, 26], [10, 14], [10, 20]])
      expect(numbers(yield* moved(s, { x: HELD.x + 15, y: HELD.y + 10 }))).toEqual([15, 15])
    }))

  it.effect("the arrow keys go a step along each axis while nothing is drawn yet", () =>
    Effect.gen(function*() {
      const keys = (step: ReadonlyArray<number> | undefined, big: boolean) =>
        Effect.scoped(Effect.gen(function*() {
          const target = Drag.target<ReadonlyArray<number>>({
            render: () => Effect.never,
            specAt: () => slide({ step })
          })
          const s = yield* Drag.start(target, {
            state: [10, 20],
            scene: { ...drawnAt([10, 20]), marks: [] },
            part: CARD,
            pointer: Drag.sample(HELD, 0, 0)
          })
          return Array.map([{ x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 }], (way) => {
            const to = Option.getOrElse(s.towards(HELD, way, big), () => ({ x: NaN, y: NaN }))
            return [near(to.x - HELD.x), near(to.y - HELD.y)]
          })
        }))
      expect(yield* keys([4, 6], false)).toEqual([[4, 0], [-4, 0], [0, 6], [0, -6]])
      expect(yield* keys([4], true)).toEqual([[20, 0], [-20, 0], [0, 20], [0, -20]])
      expect(yield* keys(undefined, false)).toEqual([[8, 0], [-8, 0], [0, 8], [0, -8]])
    }))
})

describe("where a press takes hold (`grabOf`, `grabPoint`)", () => {
  const scene = drawn(HOME)
  it("a share of the part's box, each side its own, no further than its edges", () => {
    const grab = (x: number, y: number) => Drag.grabOf(scene, CARD, { x, y })
    expect(grab(106, 50.5)).toEqual({ _tag: "Body", u: 0.2, v: 0.75 })
    expect(grab(90, 60)).toEqual({ _tag: "Body", u: 0, v: 1 })
    expect(grab(140, 30)).toEqual({ _tag: "Body", u: 1, v: 0 })
  })

  it("the middle of a box with no width, and of a press that is no point", () => {
    const flat = { ...scene, marks: [box(CARD, { x: 100, y: 40, width: 0, height: 20 })] }
    expect(Drag.grabOf(flat, CARD, { x: 107, y: 45 })).toEqual({ _tag: "Body", u: 0.5, v: 0.25 })
    expect(Drag.grabOf(scene, CARD, { x: NaN, y: 47 })).toEqual({ _tag: "Body", u: 0.5, v: 0.5 })
  })

  it("the middle where the scene draws no such part, and no point there", () => {
    expect(Drag.grabOf(scene, "ghost", { x: 107, y: 45 })).toEqual({ _tag: "Body", u: 0.5, v: 0.5 })
    expect(Drag.grabPoint(scene, "ghost", { _tag: "Body", u: 0, v: 0 })).toBeUndefined()
  })

  it("back at that share of the box in another scene", () => {
    const large = drawn({ at: "large", x: 10, y: 200, width: 50, height: 40 })
    expect(Drag.grabPoint(large, CARD, { _tag: "Body", u: 0.2, v: 0.75 })).toEqual({ x: 20, y: 230 })
    expect(Drag.grabPoint(large, CARD, { _tag: "End", end: "to" })).toEqual({ x: 35, y: 220 })
  })

  /** A wire from (30, 35) to (130, 95), written 10 px left and 5 up and moved there by its own map. */
  const wire = (points: ReadonlyArray<ReadonlyArray<Scene.Point>>, closed = false, scale = 1): Scene.Scene => {
    const empty = Scene.empty(400, 300)
    const contours = Array.flatMap(points, (p) => Scene.polyline(p, { closed }).contours)
    return {
      ...empty,
      fit: { ...empty.fit, scale },
      marks: [{
        _tag: "Path",
        id: "wire",
        role: "edge",
        part: "wire",
        transform: [1, 0, 0, 1, 10, 5],
        outline: Scene.cubicOutline(contours)
      }]
    }
  }
  const line = wire([[{ x: 20, y: 30 }, { x: 120, y: 90 }]])
  const from: Drag.Grab = { _tag: "End", end: "from" }
  const to: Drag.Grab = { _tag: "End", end: "to" }

  it("a line's nearer end, where it is drawn, when the part has ends", () => {
    const grab = (x: number, y: number) => Drag.grabOf(line, "wire", { x, y }, true)
    expect([grab(75, 62), grab(85, 68), grab(NaN, 68)]).toEqual([from, to, from])
    // As far from each: (80, 65) is halfway.
    expect(grab(80, 65)).toEqual(from)
    expect([Drag.grabPoint(line, "wire", from), Drag.grabPoint(line, "wire", to)]).toEqual([
      { x: 30, y: 35 },
      { x: 130, y: 95 }
    ])
  })

  it("the first end of its first stroke and the last of its last", () => {
    const two = wire([[{ x: 20, y: 30 }, { x: 60, y: 40 }], [{ x: 70, y: 80 }, { x: 120, y: 90 }]])
    expect([Drag.grabPoint(two, "wire", from), Drag.grabPoint(two, "wire", to)]).toEqual([
      { x: 30, y: 35 },
      { x: 130, y: 95 }
    ])
  })

  it("its body past 12 px of both ends, when it has one a press moves", () => {
    const grab = (scene: Scene.Scene, x: number, y: number) => Drag.grabOf(scene, "wire", { x, y }, true, true)
    // Straight down from each end.
    expect([grab(line, 30, 46.9), grab(line, 130, 106.9)]).toEqual([from, to])
    expect(grab(line, 30, 47.1)).toMatchObject({ _tag: "Body", u: 0 })
    expect(grab(line, 80, 65)).toEqual({ _tag: "Body", u: 0.5, v: 0.5 })
    // Fitted at twice its size, 12 px on the page are 6 of the scene's.
    const fitted = wire([[{ x: 20, y: 30 }, { x: 120, y: 90 }]], false, 2)
    expect([grab(fitted, 30, 40.9), grab(fitted, 30, 41.1)]).toMatchObject([from, { _tag: "Body" }])
  })

  it("its box when it has no ends, or is closed", () => {
    expect(Drag.grabOf(line, "wire", { x: 55, y: 80 })).toEqual({ _tag: "Body", u: 0.25, v: 0.75 })
    const loop = wire([[{ x: 20, y: 30 }, { x: 120, y: 30 }, { x: 120, y: 90 }]], true)
    expect(Drag.grabOf(loop, "wire", { x: 55, y: 80 }, true)).toEqual({ _tag: "Body", u: 0.25, v: 0.75 })
  })
})

describe("a part's main mark (`mainMarks`)", () => {
  const b = { x: 0, y: 0, width: 5, height: 5 }
  const main = (marks: ReadonlyArray<Scene.Mark>) =>
    Array.map([...Drag.mainMarks({ ...Scene.empty(50, 50), marks })], ([part, mark]) => [part, mark.id])

  it("the mark named as the part, else its first node or series mark, and nothing else", () => {
    expect(main([
      box("a:halo", b, { part: "a" }),
      box("a", b, { role: "label", part: "a" }),
      box("a:late", b, { part: "a" }),
      box("b:words", b, { part: "b", role: "label" }),
      box("b:bar", b, { part: "b", role: "series" }),
      box("b:dot", b, { part: "b" }),
      box("c:words", b, { part: "c", role: "label" }),
      box("loose", b, { part: undefined })
    ])).toEqual([["a", "a"], ["b", "b:bar"]])
  })
})
