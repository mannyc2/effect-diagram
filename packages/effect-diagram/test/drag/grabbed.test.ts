/**
 * A press off the grabbed point holds it where it is drawn: the pointer less the press's offset from it
 * (`Memory.offset`, drag-semantics §7). A line is grabbed by its nearer end wherever it is pressed along it, and a
 * small mark pressed beside it, inside the board's 24 px least target but outside its box, by the point of its box
 * nearest the press (`Drag.grabOf` clamps a press to the box). Wherever the engine reads where the grabbed point is or
 * should be, it reads it there, as `Drag.targetOf` answers and a floating part is drawn: the match (each state's gap,
 * a zone, a `whenFar`'s distance, a custom pick's distances), a `between`'s weights, a `vary`'s solve and where its
 * part is drawn, a snap, the order renders run in, and where the keys carry the pointer. Each case worked by hand.
 */
import { expect, layer } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import * as DragTarget from "effect-diagram/DragTarget"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing/text"
import { Flowchart } from "effect-diagram/types/flowchart"
import type { Model_ as Model } from "effect-diagram/types/flowchart"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import { continuous, KNOB, pressAt, restAt, sample, type Slider, slider } from "./slider.ts"

/** Where a line's from-end is drawn along y = 50 (its to-end 100 px right of it), and a node it does not hold. */
interface Line {
  readonly x: number
  readonly node: number
}

const LINE = "edges/a->c"
const NODE = "nodes/n"
const FROM: Drag.Grab = { _tag: "End", end: "from" }

/** The line drawn: a node 10 × 10 centred on (node, 20), and the line from (x, 50) to (x + 100, 50). */
const lineAt = (state: Line): Scene.Scene => ({
  ...Scene.empty(300, 100),
  marks: [
    { _tag: "Rect", id: NODE, part: NODE, role: "node", x: state.node - 5, y: 15, width: 10, height: 10 },
    {
      _tag: "Path",
      id: LINE,
      part: LINE,
      role: "edge",
      outline: Scene.cubicOutline([{
        points: [state.x, 50, state.x, 50, state.x + 100, 50, state.x + 100, 50],
        closed: false
      }])
    }
  ]
})

const START: Line = { x: 100, node: 50 }

/** The line at `x`, guessed where its from-end is drawn there unless it is the start's own. */
const lineState = (x: number): Drag.Spec<Line, Line> =>
  Drag.state<Line>({ ...START, x }, x === START.x ? undefined : { guess: { x, y: 50 } })

/** A target whose line is grabbed by its ends, drawn by `lineAt` unless `render` draws it. */
const lineTarget = (
  spec: Drag.Spec<Line, Line>,
  render: (state: Line) => Scene.Scene = lineAt
): Drag.Target<Line> => ({
  ...Drag.target<Line>({ render, specAt: () => spec }),
  hasEnds: () => true
})

/** The press every line case makes: (103, 54), 5 px from the line's from-end at (100, 50), 3 right and 4 below it. */
const PRESS = { x: 103, y: 54 }

const pressed = (target: Drag.Target<Line>) =>
  Drag.start(target, { state: START, scene: lineAt(START), part: LINE, pointer: Drag.sample(PRESS, 0, 0) })

/** The pointer moved to `at` and rested there past `admitMs`, every render behind it landed: the last preview. */
const restedAt = <S, A>(s: Drag.Session<S, A>, at: Scene.Point) =>
  Effect.gen(function*() {
    for (let seq = 1; seq <= 9; seq++) {
      yield* s.move(sample(at.x, seq, at.y))
      yield* Stream.runHead(Stream.filter(s.previews, (p) => p.pointerSeq >= seq))
    }
    yield* s.awaitSettled
    return yield* s.latest
  })

/** Where a preview draws the line's from-end. */
const endIn = (p: Drag.Preview<Line>) => Drag.grabPoint(p.scene, LINE, FROM)

/** Where a scene draws a grab on a part, which it must draw. */
const grabbedIn = (scene: Scene.Scene, part: string, grab: Drag.Grab): Scene.Point =>
  Option.getOrThrow(Option.fromUndefinedOr(Drag.grabPoint(scene, part, grab)))

/**
 * The pointer carried from `from` to `to` as a hand carries it, in eight even steps a frame apart, each answered and
 * every render behind it landed, then rested there eight frames (128 ms, past `admitMs`): the last preview.
 */
const carried = <S, A>(s: Drag.Session<S, A>, from: Scene.Point, to: Scene.Point) =>
  Effect.gen(function*() {
    for (let k = 1; k <= 8; k++) {
      yield* s.move(
        Drag.sample({ x: from.x + ((to.x - from.x) * k) / 8, y: from.y + ((to.y - from.y) * k) / 8 }, k, 16 * k)
      )
      yield* s.awaitSettled
    }
    for (let k = 9; k <= 16; k++) {
      yield* s.move(Drag.sample(to, k, 16 * k))
      yield* Stream.runHead(Stream.filter(s.previews, (p) => p.pointerSeq >= k))
    }
    yield* s.awaitSettled
    return yield* s.latest
  })

/** A three-rank line, `a` to `b`, beside a node `c` it does not touch: its middle is 69.12 px from either end. */
const LONG = {
  nodes: [{ id: "a", label: "A" }, { id: "b", label: "B" }, { id: "c", label: "C" }],
  edges: [{ from: "a", to: "b", length: 3 }]
} as unknown as Model

const toC = (c: Diagram.Choice) => c.key === "end:from:nodes/c"

layer(Testing.TestTextMetrics.layer())("Drag session: the grabbed point, where it is drawn", (it) => {
  it.effect("a line pressed at its middle, carried to the place targetOf gives a port, lands that port", () =>
    Effect.gen(function*() {
      const target = DragTarget.make(Flowchart)
      const { scene } = yield* Diagram.draw(Flowchart, LONG)
      const part = "edges/a->b"
      // The line runs straight across, a's side to b's: pressed at its middle, the nearer end is its from-end (a tie
      // goes to the from-end), held N px off, N half the line's length.
      const from = grabbedIn(scene, part, FROM)
      const to = grabbedIn(scene, part, { _tag: "End", end: "to" })
      expect(from.y).toBe(to.y)
      const press = { x: (from.x + to.x) / 2, y: from.y }
      const n = (to.x - from.x) / 2
      expect(Drag.grabOf(scene, part, press, true)).toEqual(FROM)
      // N is 69.12 px: past the catalog's `whenFar` (48 px), so a pointer read as the end itself finds no state near.
      expect(n).toBeGreaterThan(48)
      // The port: the from-end moved onto c. Drawn, the line is c→b and its from-end sits on c's side, at E; the press
      // lands N px right of E, as it was N px right of the end at the press.
      const choice = Option.getOrThrow(Array.findFirst(Drag.reach(target.specAt(LONG, scene, part, press)), toC))
      const e = grabbedIn(
        yield* target.render(Option.getOrThrow(target.apply(LONG, choice)), scene),
        "edges/c->b",
        FROM
      )
      const place = yield* Drag.targetOf(target, LONG, scene, part, press, choice)
      expect([place.x, place.y]).toEqual([expect.closeTo(e.x + n, 9), expect.closeTo(e.y, 9)])
      // Carried there, rested and let go: the port lands, its end drawn on E. Read under the pointer instead, the end
      // is N px from E there, and the line floats back to the stay.
      const s = yield* Drag.start(target, { state: LONG, scene, part, pointer: Drag.sample(press, 0, 0) })
      const shown = Drag.grabPoint((yield* carried(s, press, place)).scene, "edges/c->b", FROM)
      expect(shown).toEqual({ x: expect.closeTo(e.x, 9), y: expect.closeTo(e.y, 9) })
      expect(Option.map(yield* s.drop, (c) => c.key)).toEqual(Option.some("end:from:nodes/c"))
    }))

  it.effect("a knob pressed beside its box moves as far as the pointer does, never jumping its edge under it", () =>
    Effect.gen(function*() {
      // The slider's knob is 10 × 10, centred on (150, 50): its box 145 to 155 across. Pressed at (159, 50), 4 px past
      // its right edge (inside the board's 24 px least target, 12 px each way), the press is clamped to the box: the
      // grabbed point is the right edge's middle, (155, 50), held 4 px left of the pointer.
      const target = slider({ spec: (state) => continuous(state) })
      const start = pressAt(150, { at: { x: 159, y: 50 } })
      expect(Drag.grabOf(start.scene, KNOB, { x: 159, y: 50 })).toEqual({ _tag: "Body", u: 1, v: 0.5 })
      const s = yield* Drag.start(target, start)
      yield* s.awaitSettled
      const knob = (p: Drag.Preview<Slider>) => Scene.bounds(Array.fromNullishOr(Drag.mainMarks(p.scene).get(KNOB)))
      // 10 px right: the knob 10 px right, over 155 to 165, its edge at the pointer less 4.
      yield* s.move(sample(169, 1))
      yield* s.awaitSettled
      const first = knob(yield* s.latest)
      // 30 px right in all, rested: over 175 to 185, and a drop lands 180.
      yield* s.move(sample(179, 2))
      yield* s.awaitSettled
      yield* s.move(sample(189, 3))
      yield* s.awaitSettled
      yield* restAt(s, 189, 4)
      const last = knob(yield* s.latest)
      expect([first.x, first.x + first.width, last.x, last.x + last.width]).toEqual([
        expect.closeTo(155, 6),
        expect.closeTo(165, 6),
        expect.closeTo(175, 6),
        expect.closeTo(185, 6)
      ])
      expect(Option.map(yield* s.drop, (v) => v.value)).toEqual(Option.some(expect.closeTo(180, 6)))
    }))

  it.effect("a snap reads the end where it is drawn: within the radius of a state's end, the line snaps there", () =>
    Effect.gen(function*() {
      const s = yield* pressed(lineTarget(Drag.withSnapRadius(Drag.closest([lineState(100), lineState(140)]), 4)))
      // At (141, 55) the end is drawn at (138, 51), 2.24 px from the line at 140's end (140, 50): inside 4 px, so the
      // line is drawn where that state draws it. (The pointer itself is 5.10 px from it.)
      const p = yield* restedAt(s, { x: 141, y: 55 })
      expect([Option.map(p.shown, (l) => l.x), endIn(p)]).toEqual([Option.some(140), { x: 140, y: 50 }])
    }))

  it.effect("a between weighs its states where the end is drawn", () =>
    Effect.gen(function*() {
      // The line at 100 and at 140, joined by their weights. At (123, 54) the end is drawn at (120, 50), halfway along
      // the segment between the states' ends: the weights are a half each, and the join lands the line at 120. (Read at
      // the pointer, 23/40 of the way, it would be 123.)
      const join = (from: Line, weighted: ReadonlyArray<readonly [Line, number]>): Line => ({
        ...from,
        x: Array.reduce(weighted, 0, (x, [l, w]) => x + l.x * w)
      })
      const s = yield* pressed(lineTarget(Drag.withFloating(Drag.between([lineState(100), lineState(140)], { join }))))
      yield* restedAt(s, { x: 123, y: 54 })
      expect(Option.map(yield* s.drop, (l) => l.x)).toEqual(Option.some(expect.closeTo(120, 9)))
    }))

  it.effect("a zone holds the line while its end is drawn inside, wherever the pointer is", () =>
    Effect.gen(function*() {
      // The node's box is 45 to 55 across, 15 to 25 down. At (57, 28) the end is drawn at (54, 24), inside it, though
      // the pointer is not: the drop lands the zone's state, the line's from-end on the node.
      const onNode: Line = { ...START, x: 50 }
      const spec = Drag.withFloating(
        Drag.closest([lineState(100), Drag.dropTarget<Line>(NODE, onNode, { in: "start" })])
      )
      const s = yield* pressed(lineTarget(spec))
      yield* restedAt(s, { x: 57, y: 28 })
      expect(yield* s.drop).toEqual(Option.some(onNode))
    }))

  it.effect("a custom pick is told each state's distance from where the end is drawn, and the pointer itself", () =>
    Effect.gen(function*() {
      const views: Array<Drag.CustomView> = []
      const spec = Drag.withFloating(Drag.custom({
        name: "nearest",
        specs: [lineState(100), lineState(140)],
        choose: (view) => {
          views.push(view)
          return Option.some(
            view.distancesPx[0] === undefined || view.distancesPx[0] <= (view.distancesPx[1] ?? 0) ? 0 : 1
          )
        }
      }))
      const s = yield* pressed(lineTarget(spec))
      // At (143, 54) the end is drawn at (140, 50): 40 px from the start's end, on the line at 140's.
      yield* s.move(sample(143, 1, 54))
      yield* s.awaitSettled
      const seen = Array.last(views)
      expect(Option.map(seen, (v) => [v.pointer, v.distancesPx])).toEqual(Option.some([{ x: 143, y: 54 }, [40, 0]]))
    }))

  it.effect("the renders run nearest the end as drawn first", () =>
    Effect.gen(function*() {
      // Held at the press, the end is drawn at (100, 50): the line at 60 is 40 px from it, the line at 144 is 44 px.
      // (From the pointer, (103, 54), the line at 144 is the nearer: 41.19 px to 43.19.)
      const drawn: Array<number> = []
      const record = (state: Line) => {
        drawn.push(state.x)
        return lineAt(state)
      }
      const s = yield* pressed(
        lineTarget(Drag.withFloating(Drag.closest(Array.map([100, 60, 144], lineState))), record)
      )
      yield* s.awaitSettled
      expect(drawn).toEqual([60, 144])
    }))

  it.effect("a keep lets go of the scene farthest from the end as drawn", () =>
    Effect.gen(function*() {
      // Held at the press, the end is drawn at (100, 50): the line at 80 is 20 px from it and drawn first, the line at
      // 124 24 px and drawn next. A keep of one lets go of the farther, 124's (from the pointer, (103, 54), 80's is the
      // farther: 23.35 px to 21.38). Carried to (127, 54), the end is drawn at (124, 50): 124 shows, drawn again.
      const drawn: Array<number> = []
      const record = (state: Line) => {
        drawn.push(state.x)
        return lineAt(state)
      }
      const target = lineTarget(Drag.closest(Array.map([100, 80, 124], lineState)), record)
      const s = yield* Drag.start(target, {
        state: START,
        scene: lineAt(START),
        part: LINE,
        pointer: Drag.sample(PRESS, 0, 0),
        keep: 1
      })
      yield* s.awaitSettled
      yield* s.move(sample(127, 1, 54))
      yield* s.awaitSettled
      expect([drawn, Option.map((yield* s.latest).shown, (l) => l.x)]).toEqual([[80, 124, 124], Option.some(124)])
    }))

  it.effect("a landed target is adopted nearest the end as drawn first", () =>
    Effect.gen(function*() {
      // Lines at 60 to 150, 10 px apart, none guessed: each render lands at rest, its end owing the admission (64 px),
      // as nothing is matched yet. Pressed at (140, 50), the line's middle, the end is held 40 px left of the pointer.
      const target = lineTarget(
        Drag.closest(
          Array.map([100, 60, 70, 80, 90, 110, 120, 130, 140, 150], (x) => Drag.state<Line>({ ...START, x }))
        )
      )
      const s = yield* Drag.start(target, { state: START, scene: lineAt(START), part: LINE, pointer: sample(140, 0) })
      yield* s.awaitSettled
      // 3 px on, (143, 50) pays 3 px of each debt (61 left) and shows the start, its end at (103, 50). The eight ends
      // nearest it (110 7 px off, 90 13, …, 60 43; not 150, 47) are adopted, owing nothing; from the pointer, 60 is the
      // ninth (83 px), and 150 one of the eight (7 px).
      yield* s.move(sample(143, 1))
      yield* s.awaitSettled
      // At (100, 50) the end is held at (60, 50), on 60's, and 40 px from the start's: 60 shows. Unadopted, 60 would owe
      // 61 − 21.33 (the move pays a third of the admission) = 39.67 px, past 70's 10: 70 would show.
      yield* s.move(sample(100, 2))
      yield* s.awaitSettled
      expect(Option.map((yield* s.latest).shown, (l) => l.x)).toEqual(Option.some(60))
    }))

  it.effect("the keys carry the pointer where it lands each state: its end's place plus the press's offset", () =>
    Effect.gen(function*() {
      // The line at 140 draws its from-end at (140, 50); the press lands 3 right and 4 below it, at (143, 54), where
      // `Drag.targetOf` puts it. The right arrow takes the pointer there, and a drop there lands the line at 140.
      const target = lineTarget(Drag.withFloating(Drag.closest([lineState(100), lineState(140)])))
      const s = yield* pressed(target)
      yield* s.awaitSettled
      const place = yield* Drag.targetOf(target, START, lineAt(START), LINE, PRESS, { ...START, x: 140 })
      const right = s.towards(PRESS, { x: 1, y: 0 })
      expect([right, place]).toEqual([Option.some({ x: 143, y: 54 }), { x: 143, y: 54 }])
      yield* s.move(sample(143, 1, 54))
      yield* s.awaitSettled
      expect(Option.map(yield* s.drop, (l) => l.x)).toEqual(Option.some(140))
    }))
})
