/**
 * What a drag lands when it is let go, what it says of it while it lasts, and how it goes on from one state to the next.
 */
import * as Drag from "@effect-diagram/drag/Drag"
import * as Camera from "@effect-diagram/scene/Camera"
import type * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import {
  at,
  CARD,
  cardOf,
  down,
  drawn,
  HELD,
  held,
  holdAt,
  HOME,
  moved,
  near,
  nearest,
  type Place,
  placeDown,
  press,
  tray,
  walked
} from "./places.ts"

const DESK = placeDown("desk", 100)
const names = (choice: Option.Option<Place>) => Option.getOrUndefined(Option.map(choice, (place) => place.at))

describe("letting go", () => {
  it.effect("lands the state shown, and then nothing more", () =>
    Effect.gen(function*() {
      const s = yield* held(nearest([HOME, DESK]))
      yield* moved(s, down(90))
      expect(yield* s.drop).toEqual(Option.some(DESK))
      expect(yield* s.drop).toEqual(Option.none())
      // The drag is over: a move after it shows nothing new.
      expect((yield* moved(s, down(5), 2)).matchId).toBe("desk")
    }))

  it.effect("lands nothing at home, and nothing before the pointer moved", () =>
    Effect.gen(function*() {
      const s = yield* held(nearest([HOME, DESK]))
      yield* walked(s, [down(90), down(20)])
      expect(yield* s.drop).toEqual(Option.none())
      expect(yield* (yield* held(nearest([DESK]))).drop).toEqual(Option.none())
    }))

  it.effect("lands what `onDrop` makes of it, the inner map first, each told the state the drag began on", () =>
    Effect.gen(function*() {
      const told: Array<string> = []
      const mapped = (word: string) => (place: Place, state: Place): Place => {
        told.push(`${word}: ${place.at} from ${state.at}`)
        return { ...place, at: `${place.at}+${word}` }
      }
      const s = yield* held(nearest([HOME, DESK]).pipe(Drag.onDrop(mapped("in")), Drag.onDrop(mapped("out"))))
      const p = yield* moved(s, down(90))
      expect([p.matchId, names(p.shown), names(p.choice)]).toEqual(["desk", "desk", "desk+in+out"])
      told.length = 0
      expect(names(yield* s.drop)).toBe("desk+in+out")
      expect(told).toEqual(["in: desk from home", "out: desk+in from home"])
    }))

  it.effect("lands nothing when the state it began on refuses what `onDrop` made", () =>
    Effect.gen(function*() {
      const asked: Array<string> = []
      const target = tray(() => Drag.onDrop(nearest([HOME, DESK]), (place) => ({ ...place, at: "lost" })), {
        apply: (state, next) => {
          asked.push(`${state.at}: ${next.at}`)
          return next.at === "lost" ? Option.none() : Option.some(next)
        }
      })
      const s = yield* Drag.start(target, press())
      yield* moved(s, down(90))
      expect(yield* s.drop).toEqual(Option.none())
      expect(asked[asked.length - 1]).toBe("home: lost")
    }))

  it.effect("puts everything back on a cancel, wherever the pointer is", () =>
    Effect.gen(function*() {
      const start = press()
      const s = yield* Drag.start(tray(() => Drag.withFloating(nearest([HOME, DESK])), { labelOf: (p) => p.at }), start)
      yield* moved(s, down(90))
      yield* s.cancel
      const p = yield* s.latest
      expect(p.scene).toBe(start.scene)
      expect([p.matchId, p.choice, p.shown, p.label, p.continuous, p.settled]).toEqual([
        "",
        Option.none(),
        Option.none(),
        "",
        false,
        true
      ])
      expect(yield* s.drop).toEqual(Option.none())
    }))
})

describe("what a drag says", () => {
  const words = (place: Place) => `Put it on ${place.at}`
  const labels = (spec: Drag.Spec<Place>, labelOf?: (place: Place) => string) =>
    Effect.scoped(Effect.gen(function*() {
      const s = yield* Drag.start(tray(() => spec, { labelOf }), press())
      yield* s.awaitSettled
      return Array.map(yield* walked(s, [down(10), down(90), down(10)]), (p) => p.label)
    }))

  it.effect("the place's own words before the target's, and none at the start", () =>
    Effect.gen(function*() {
      const own = Drag.closest([at(HOME, { label: "Stay" }), at(DESK, { label: "Onto the desk" })])
      expect(yield* labels(own, words)).toEqual(["", "Onto the desk", ""])
      expect(yield* labels(nearest([HOME, DESK]), words)).toEqual(["", "Put it on desk", ""])
      expect(yield* labels(nearest([HOME, DESK]))).toEqual(["", "", ""])
    }))

  it.effect("the target's words for what a drop makes, the place's own where the target has none", () =>
    Effect.gen(function*() {
      const renamed = Drag.onDrop(
        Drag.closest([at(HOME), at(DESK, { label: "Onto the desk" })]),
        (place) => ({ ...place, at: "the end" })
      )
      expect(yield* labels(renamed, words)).toEqual(["", "Put it on the end", ""])
      expect(yield* labels(renamed)).toEqual(["", "Onto the desk", ""])
    }))

  it.effect("counts the states and those drawn, and shows each map of `during` what the one inside it made", () =>
    Effect.gen(function*() {
      const told: Array<readonly [string, string, string | undefined]> = []
      const titled = (word: string) => (scene: Scene.Scene, p: Drag.Preview<Place>): Scene.Scene => {
        told.push([word, p.scene.title, names(p.choice)])
        return { ...scene, title: `${scene.title}${word}` }
      }
      const s = yield* held(nearest([HOME, DESK]).pipe(Drag.during(titled("a")), Drag.during(titled("b"))))
      told.length = 0
      const p = yield* moved(s, down(90))
      expect([p.scene.title, names(p.choice), p.states, p.drawn]).toEqual(["ab", "desk", 2, 2])
      expect(told).toEqual([["a", "", "desk"], ["b", "a", "desk"]])
    }))
})

describe("a part that goes on from each state (`withChaining`)", () => {
  /** A step across or down, and the steps it is made of. */
  interface Step {
    readonly by: ReadonlyArray<string>
    readonly x: number
    readonly y: number
  }
  const STEPS: ReadonlyArray<Step> = [
    { by: ["stay"], x: 0, y: 0 },
    { by: ["right"], x: 60, y: 0 },
    { by: ["down"], x: 0, y: 50 },
    { by: ["left"], x: -60, y: 0 }
  ]
  const CARD_AT: Place = { ...HOME, at: "card" }
  const stepped = (chain: boolean, labelOf?: (step: Step) => string) => {
    const asked: Array<ReadonlyArray<number>> = []
    const target: Drag.Target<Place, Step> = {
      apply: (state, step) => Option.some({ ...state, x: state.x + step.x, y: state.y + step.y }),
      render: (state) => Effect.succeed(drawn(state)),
      specAt: (state, scene, _, point) => {
        asked.push([state.x, state.y, cardOf({ scene })?.x ?? NaN, near(point.x), near(point.y)])
        const { x, y } = holdAt(state)
        return Drag.withChaining(Drag.closest(
          Array.map(STEPS, (step) => Drag.fixed<Place, Step>(step, { guess: { x: x + step.x, y: y + step.y } }))
        ))
      },
      keyOf: (step) => Array.join(step.by, "+"),
      labelOf,
      ...(chain
        ? { chain: (a: Step, b: Step): Step => ({ by: [...a.by, ...b.by], x: a.x + b.x, y: a.y + b.y }) }
        : {})
    }
    return { target, asked }
  }
  const start: Drag.StartOptions<Place, Step> = {
    state: CARD_AT,
    scene: drawn(CARD_AT),
    part: CARD,
    pointer: Drag.sample(HELD, 0, 0)
  }
  const right = { x: 166, y: 50 }
  const corner = { x: 166, y: 100 }

  it.effect("goes on from each state it reaches, and lands the steps so far as one", () =>
    Effect.gen(function*() {
      const { target, asked } = stepped(true)
      const s = yield* Drag.start(target, start)
      const way = yield* walked(s, [right, corner])
      expect(Array.map(way, (p) => [p.epoch, p.matchId, cardOf(p)?.x, cardOf(p)?.y])).toEqual([
        [1, "right", 160, 40],
        [2, "right>down", 160, 90]
      ])
      // Asked at the press, and again in each state reached, where that state draws the point held.
      expect(asked).toEqual([[100, 40, 100, 106, 50], [160, 40, 160, 166, 50], [160, 90, 160, 166, 100]])
      expect(yield* s.drop).toEqual(Option.some({ by: ["right", "down"], x: 60, y: 50 }))
    }))

  it.effect("lands the last step alone when the target doesn't say how two make one", () =>
    Effect.gen(function*() {
      const s = yield* Drag.start(stepped(false).target, start)
      yield* walked(s, [right, corner])
      expect(yield* s.drop).toEqual(Option.some({ by: ["down"], x: 0, y: 50 }))
    }))

  it.effect("goes back to the scene it was pressed on when it is cancelled, however far it went on", () =>
    Effect.gen(function*() {
      const s = yield* Drag.start(stepped(true).target, start)
      yield* walked(s, [right, corner])
      yield* s.cancel
      const p = yield* s.latest
      expect([p.matchId, p.choice, p.scene === start.scene]).toEqual(["", Option.none(), true])
    }))

  it.effect("is at the start again once a step leads back to it", () =>
    Effect.gen(function*() {
      const s = yield* Drag.start(stepped(true).target, start)
      const way = yield* walked(s, [right, HELD])
      expect(Array.map(way, (p) => p.matchId)).toEqual(["right", ""])
      expect(yield* s.drop).toEqual(Option.none())
    }))

  it.effect("says the words of the last step it made, and none back at the start", () =>
    Effect.gen(function*() {
      const { target } = stepped(true, (step) => `One step ${Array.join(step.by, " and ")}`)
      const labels = (way: ReadonlyArray<Scene.Point>) =>
        Effect.gen(function*() {
          const s = yield* Drag.start(target, start)
          return Array.map(yield* walked(s, way), (p) => p.label)
        })
      expect(yield* labels([right, corner])).toEqual(["One step right", "One step down"])
      expect(yield* labels([right, HELD])).toEqual(["One step right", ""])
    }))
})

describe("a drag that switches to a state and goes on (`switchToStateAndFollow`)", () => {
  it.effect("asks for the spec of the state it reached, and leads with that state's key", () =>
    Effect.gen(function*() {
      const told: Array<string> = []
      const after = placeDown("after", 200)
      const spec = Drag.closest([
        at(HOME),
        Drag.switchToStateAndFollow<Place, Place>(DESK, (state) => {
          told.push(state.at)
          return Drag.closest([at(state), at(after)])
        }, { label: "Onto the desk" })
      ])
      const s = yield* held(spec)
      yield* walked(s, [down(40), down(80), down(98)])
      const there = yield* s.latest
      expect([there.epoch, there.label]).toEqual([1, "Onto the desk"])
      const p = yield* moved(s, down(190), 4)
      expect([told, p.epoch, p.matchId, names(p.choice)]).toEqual([["desk"], 1, "desk>after", "after"])
      expect(yield* s.drop).toEqual(Option.some(after))
    }))
})

describe("without a pointer", () => {
  const wide = { ...DESK, width: 60, height: 56 }

  it.effect("`targetOf`: where the press comes to lie in a state, by the share of the box it was held at", () =>
    Effect.gen(function*() {
      const target = tray(() => nearest([HOME, DESK]))
      const lies = (point: Scene.Point, place: Place) => Drag.targetOf(target, HOME, drawn(HOME), CARD, point, place)
      expect(yield* lies(HELD, wide)).toEqual({ x: 192, y: 140 })
      // Pressed 4 px right of the card and 3 under it, it stays that far off its corner.
      expect(yield* lies({ x: 134, y: 57 }, wide)).toEqual({ x: 244, y: 159 })
      expect(yield* lies({ x: 134, y: 57 }, HOME)).toEqual({ x: 134, y: 57 })
    }))

  it.effect("`targetOf`: fails, in words, where the state is refused or draws no such part", () =>
    Effect.gen(function*() {
      const spec = () => nearest([HOME])
      const why = (target: Drag.Target<Place, Place>) =>
        Effect.map(Effect.flip(Drag.targetOf(target, HOME, drawn(HOME), CARD, HELD, DESK)), (e) => e.reason)
      const refuses = { apply: () => Option.none<Place>() }
      expect(yield* why(tray(spec, { ...refuses, labelOf: () => "the move to the desk" })))
        .toBe("The state refuses the move to the desk.")
      expect(yield* why(tray(spec, refuses))).toBe("The state refuses desk.")
      const bare = tray(spec, { render: () => Effect.succeed({ ...drawn(DESK), marks: [] }) })
      expect(yield* why(bare)).toBe("desk draws no card.")
    }))

  it.effect("`play`: one preview a point, the first the press, seen through the camera", () =>
    Effect.gen(function*() {
      const target = tray(() => nearest([HOME, DESK]))
      const play = (path: ReadonlyArray<Scene.Point>, options?: { readonly camera: Camera.Camera }) =>
        Effect.map(
          Stream.runCollect(Drag.play(target, HOME, drawn(HOME), CARD, path, options)),
          Array.map((p) => [p.pointerSeq, near(p.pointer.x), near(p.pointer.y), p.matchId, p.settled])
        )
      expect(yield* play([])).toEqual([])
      expect(yield* play([HELD, down(30), down(80)])).toEqual([
        [0, 106, 50, "", true],
        [1, 130, 68, "", true],
        [2, 170, 98, "desk", true]
      ])
      // The camera's corner is at (10, 20) and everything twice as large: (192, 60) is (106, 50).
      expect(yield* play([{ x: 192, y: 60 }, { x: 320, y: 156 }], { camera: Camera.make({ x: 10, y: 20, zoom: 2 }) }))
        .toEqual([[0, 106, 50, "", true], [1, 170, 98, "desk", true]])
    }))

  it("`reach`: every action once in the spec's order, a number a step each way within its constraint", () => {
    const by = (words?: Drag.Words) => (x: number): Drag.Spec<string, string> => Drag.fixed(`x${x}`, words)
    const steps = Drag.vary<string, string>({
      params: [10, 100],
      step: [3, 7],
      action: ([a = 0, b = 0]) => `${a}/${b}`,
      constraints: [([a = 0]) => 8 - a]
    })
    const spec = Drag.whenFar(Drag.closest([by()(1), steps, by()(2)]), by()(1), {})
    const keyOf = (action: string) => action
    expect(Drag.reach(spec, { keyOf })).toEqual(["x1", "13/100", "10/93", "10/107", "x2"])
    // With no keys of the target's, one place is one key: the background's `x1` is another.
    expect(Drag.reach(spec)).toEqual(["x1", "13/100", "10/93", "10/107", "x2", "x1"])
    const same = by({ key: "same" })
    expect(Drag.reach(Drag.closest([same(1), same(2)]))).toEqual(["x1"])
    expect([Drag.varies(spec), Drag.varies(by()(1))]).toEqual([true, false])
  })

  it("`transitions`: the first of each a spec names, the outermost before those within", () => {
    const plain = nearest([HOME, DESK])
    expect(Drag.transitions(plain)).toEqual({})
    const inner = plain.pipe(Drag.withDropTransition({ duration: 80 }), Drag.withBranchTransition({ duration: 120 }))
    const spec = Drag.withDropTransition(Drag.whenFar(inner, Drag.withBranchTransition(plain, { duration: 7 }), {}), {
      duration: 200
    })
    expect(Drag.transitions(spec)).toEqual({ drop: { duration: 200 }, branch: { duration: 120 } })
    expect(Drag.transitions(inner)).toEqual({ drop: { duration: 80 }, branch: { duration: 120 } })
  })

  it("`isSpec`: a spec, and nothing that isn't", () => {
    expect(Array.map([nearest([]), {}, null, undefined, "spec", { [Drag.SpecTypeId]: 1 }], Drag.isSpec))
      .toEqual([true, false, false, false, false, false])
    expect(JSON.stringify(nearest([]))).toBe(`{"_id":"Drag.Spec","node":"Closest"}`)
  })

  it("`actionsOf`: a line's drags at both its ends, any other part's at its middle, as a drop lands them", () => {
    const asked: Array<ReadonlyArray<number>> = []
    const target = (ends: boolean): Drag.Target<Place, Place> => ({
      ...tray((_, __, ___, point) => {
        asked.push([point.x, point.y])
        return Drag.onDrop(nearest([HOME, { ...DESK, x: point.x }]), (place) => ({ ...place, at: `${place.at}!` }))
      }),
      hasEnds: () => ends
    })
    const actions = Drag.actionsOf(target(false), HOME, drawn(HOME), CARD)
    expect([asked, Array.map(actions, (p) => p.at)]).toEqual([[[115, 47]], ["home!", "desk!"]])
    asked.length = 0
    // Two presses offer the same keys: each once.
    expect(Drag.actionsOf(target(true), HOME, drawn(HOME), CARD).length).toBe(2)
    expect(asked.length).toBe(2)
  })
})

describe("a `vary`'s numbers solved for a point (`solve`)", () => {
  /** A point that moves 2 px across for each of the first number and 5 down for each of the second. */
  const bench = (constraints?: ReadonlyArray<(q: ReadonlyArray<number>) => number>) =>
    Drag.vary<ReadonlyArray<number>>({
      params: [1, 2],
      action: (q) => q,
      guess: ([a = 0, b = 0]) => ({ x: 30 + 2 * a, y: 10 + 5 * b }),
      constraints
    })
  const solved = (spec: Drag.Spec<ReadonlyArray<number>>, options?: { readonly tolerance?: number }) =>
    Effect.map(Drag.solve(spec, { x: 50, y: 45 }, options), Array.map(near))
  const why = (spec: Drag.Spec<ReadonlyArray<number>>) => Effect.map(Effect.flip(solved(spec)), (e) => e.message)

  it.effect("puts the point there, under modifiers too", () =>
    Effect.gen(function*() {
      const [a = 0, b = 0] = yield* solved(Drag.withFloating(Drag.withSnapRadius(bench(), 3)))
      expect([Math.abs(a - 10) < 0.01, Math.abs(b - 7) < 0.01]).toEqual([true, true])
    }))

  it.effect("as near as it is asked to come, and no less", () =>
    Effect.gen(function*() {
      // The first number no more than 9: the point is 2 px short.
      const short = bench([([a = 0]) => a - 9])
      const [a = 0] = yield* solved(short, { tolerance: 2.1 })
      expect(Math.abs(a - 9)).toBeLessThan(0.01)
      expect(yield* why(short)).toBe("Its point comes no nearer than 2 px to (50, 45) within its constraint.")
    }))

  it.effect("says why it can't", () =>
    Effect.gen(function*() {
      expect(yield* why(Drag.state<ReadonlyArray<number>>([1, 2]))).toBe(
        "Only a vary's numbers are solved, and this spec is none."
      )
      expect(yield* why(Drag.vary({ params: [1], action: (q) => q })))
        .toBe("The vary has no guess: where its point sits is known only by drawing it.")
      expect(yield* why(bench([([a = 0]) => 5 - a]))).toBe("The vary's numbers start outside its constraint.")
    }))
})
