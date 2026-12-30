/**
 * A floating part keeps where it was pressed under the pointer (spec 04 law 13: the original grab offset). A line
 * pressed near an end is grabbed by that end (`Drag.grabOf`), the press a few px off it: the line moves as the pointer
 * does, the press's offset from the end kept, so it never jumps, and back at the press it is where it started. A
 * chain's switch and a rebase each go on from a press of their own at the pointer, and the offset carries through
 * both. Worked by hand on a line from (100, 50) to (200, 50), pressed at (103, 54): its from-end, 5 px off (3 right,
 * 4 down), so the end is drawn at the pointer less (3, 4). And a render landing under a floating part at rest fades in
 * where the part was shown, as any render landing at rest does (spec 04 §4.1 law 2: no mark jumps at rest). Where a
 * blend draws the part as two marks, both are held.
 */
import * as Drag from "@effect-diagram/drag/Drag"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import { KNOB, knobAt, moveTo, pressAt, sample, type Slider, slider, stops, TAG, taggedAt } from "./slider.ts"

/** Where a line's from-end is drawn along y = 50 (its to-end 100 px right of it), and a node it does not hold. */
interface Line {
  readonly x: number
  readonly node: number
}

const LINE = "edges/a->c"
const NODE = "nodes/n"

/** A line drawn keyed `key`: its own, unless it is keyed by the nodes its ends are on. */
const lineAt = (state: Line, key = LINE): Scene.Scene => ({
  ...Scene.empty(300, 100),
  marks: [
    { _tag: "Rect", id: NODE, part: NODE, role: "node", x: state.node - 5, y: 15, width: 10, height: 10 },
    {
      _tag: "Path",
      id: key,
      part: key,
      role: "edge",
      outline: Scene.cubicOutline([{
        points: [state.x, 50, state.x, 50, state.x + 100, 50, state.x + 100, 50],
        closed: false
      }])
    }
  ]
})

const START: Line = { x: 100, node: 50 }

/** A target whose line is grabbed by its ends, its ends read off a render. */
const lineTarget = (specAt: (state: Line) => Drag.Spec<Line, Line>): Drag.Target<Line> => ({
  ...Drag.target<Line>({ render: (state) => lineAt(state), specAt }),
  hasEnds: () => true
})

const FROM: Drag.Grab = { _tag: "End", end: "from" }

const pressed = (target: Drag.Target<Line>) =>
  Drag.start(target, { state: START, scene: lineAt(START), part: LINE, pointer: Drag.sample({ x: 103, y: 54 }, 0, 0) })

/** The first preview `p` passes, every render behind it landed: where it draws the from-end, and its epoch. */
const endOn = (s: Drag.Session<Line, Line>, p: (preview: Drag.Preview<Line>) => boolean) =>
  Effect.map(
    Stream.runHead(Stream.filter(s.previews, (q) => q.settled && p(q))),
    (q) => Option.map(q, (preview) => ({ end: Drag.grabPoint(preview.scene, LINE, FROM), epoch: preview.epoch }))
  )

describe("Drag session: a floating part", () => {
  it.effect("keeps the press's offset from the grabbed end, so it moves as the pointer does and comes back", () =>
    Effect.gen(function*() {
      const s = yield* pressed(lineTarget((state) => Drag.withFloating(Drag.closest([Drag.state(state)]))))
      // 10 px right: the end 10 px right of where it started, at (110, 50); back at the press, at (100, 50).
      yield* s.move(sample(113, 1, 54))
      const moved = yield* endOn(s, (p) => p.pointerSeq >= 1)
      yield* s.move(sample(103, 2, 54))
      const back = yield* endOn(s, (p) => p.pointerSeq >= 2)
      expect([moved, back]).toEqual([
        Option.some({ end: { x: 110, y: 50 }, epoch: 0 }),
        Option.some({ end: { x: 100, y: 50 }, epoch: 0 })
      ])
    }))

  it.effect("answers where the press lands in a state (`Drag.targetOf`), so a drag let go there lands where it drew", () =>
    Effect.gen(function*() {
      const target = lineTarget((state) =>
        Drag.withFloating(
          Drag.closest(Array.map([100, 140], (x) =>
            Drag.state<Line>({ ...state, x }, x === state.x ? undefined : { guess: { x, y: 50 } })))
        )
      )
      const AT = { x: 103, y: 54 }
      const MOVED = { ...START, x: 140 }
      // The press lands (3, 4) from the from-end in every state: where it was pressed where the line stays, and at
      // (143, 54) where the line is at 140.
      const [stays, moves] = yield* Effect.all([
        Drag.targetOf(target, START, lineAt(START), LINE, AT, START),
        Drag.targetOf(target, START, lineAt(START), LINE, AT, MOVED)
      ], { concurrency: 1 })
      expect([stays, moves]).toEqual([AT, { x: 143, y: 54 }])
      // Brought there, the drag draws the end where the line at 140 has it, (140, 50), and a drop lands on that line.
      const s = yield* pressed(target)
      yield* s.move(sample(moves.x, 1, moves.y))
      const drawn = yield* endOn(s, (p) => p.pointerSeq >= 1)
      expect([drawn, yield* s.drop]).toEqual([Option.some({ end: { x: 140, y: 50 }, epoch: 0 }), Option.some(MOVED)])
    }))

  it.effect("keeps it through a chain's switch, the drag going on from the state it switched to", () =>
    Effect.gen(function*() {
      // The line at 100 or 140, chained: the state the line is drawn at is its own, unguessed; the other guessed.
      const s = yield* pressed(
        lineTarget((state) =>
          Drag.withChaining(
            Drag.withFloating(Drag.closest(Array.map([100, 140], (x) =>
              Drag.state<Line>({ ...state, x }, x === state.x ? undefined : { guess: { x, y: 50 } }))))
          )
        )
      )
      // At (133, 54) the line at 140 is nearest (its end 8.06 px off, the start's 33.24): drawn, the drag goes on from
      // it in epoch 1, a press at the pointer whose start is the line at 140. The end stays at the pointer less (3, 4).
      yield* s.move(sample(133, 1, 54))
      expect(yield* endOn(s, (p) => p.pointerSeq >= 1)).toEqual(Option.some({ end: { x: 130, y: 50 }, epoch: 1 }))
    }))

  it.effect("keeps it through a rebase, an edit from elsewhere moving a node", () =>
    Effect.gen(function*() {
      const s = yield* pressed(lineTarget((state) => Drag.withFloating(Drag.closest([Drag.state(state)]))))
      yield* s.move(sample(113, 1, 54))
      const moved = yield* endOn(s, (p) => p.pointerSeq >= 1)
      // The node moves from 50 to 80, the line where it was; the drag goes on from the edit, a press at the pointer, in
      // epoch 1.
      const edit: Line = { ...START, node: 80 }
      yield* s.rebase(edit, lineAt(edit))
      const rebased = yield* endOn(s, (p) => p.epoch >= 1)
      expect([moved, rebased]).toEqual([
        Option.some({ end: { x: 110, y: 50 }, epoch: 0 }),
        Option.some({ end: { x: 110, y: 50 }, epoch: 1 })
      ])
    }))

  it.effect("fades a render landing at rest in where the line was shown, a line re-keyed by its moved end too", () =>
    Effect.gen(function*() {
      // A line keyed by its ends: moved to 140, its from-end is on node b, so the line is edges/b->c there
      // (`Target.heldAfter`). The render of the line at 140 waits on the gate.
      const MOVED = "edges/b->c"
      const keyAt = (state: Line) => (state.x === 100 ? LINE : MOVED)
      const gate = yield* Deferred.make<void>()
      const target: Drag.Target<Line> = {
        ...lineTarget((state) =>
          Drag.withFloating(
            Drag.closest(Array.map([100, 140], (x) =>
              Drag.state<Line>({ ...state, x }, x === state.x ? undefined : { guess: { x, y: 50 } })))
          )
        ),
        render: (state) => Effect.as(Deferred.await(gate), lineAt(state, keyAt(state))),
        heldAfter: (_part, action) => keyAt(action)
      }
      const s = yield* pressed(target)
      /** Where a preview draws each line's from-end, the line keyed a->c and the line keyed b->c. */
      const ends = (
        p: Drag.Preview<Line>
      ) => [Drag.grabPoint(p.scene, LINE, FROM), Drag.grabPoint(p.scene, MOVED, FROM)]
      const next = (p: (preview: Drag.Preview<Line>) => boolean) =>
        Effect.map(Stream.runHead(Stream.filter(s.previews, p)), Option.map(ends))
      // At (133, 54) the line at 140 is shown, its render still to land: the start's scene stands in, the line's end at
      // the pointer less (3, 4), (130, 50).
      yield* s.move(sample(133, 1, 54))
      const shown = yield* next((p) => p.pointerSeq >= 1)
      // The render lands with the pointer at rest: the line stays where it was shown, at (130, 50), and fades out as
      // the line keyed b->c fades in there (2/15 of the way a 16 ms sample); 128 ms on, it is all in.
      yield* Deferred.succeed(gate, undefined)
      const landed = yield* next((p) => p.settled)
      const frames = [shown, landed]
      for (let seq = 2; seq <= 10; seq++) {
        yield* s.move(sample(133, seq, 54))
        frames.push(yield* next((p) => p.pointerSeq >= seq))
      }
      const AT = { x: 130, y: 50 }
      const NONE = undefined
      expect([...frames.slice(0, 3), frames[frames.length - 1]]).toEqual([
        Option.some([AT, NONE]),
        Option.some([AT, NONE]),
        Option.some([AT, AT]),
        Option.some([NONE, AT])
      ])
    }))

  it.effect("holds every copy a between's blend draws of the part on the pointer, over the rest", () =>
    Effect.gen(function*() {
      // The slider's knob, its edge solid at 50 and dashed at 150: marks no blend turns into one another, so it draws
      // both, the lighter as a copy (`knob~1`) that draws no part. The tag, at 200, comes after the knob.
      const edgedAt = ({ value }: Slider): Scene.Scene => {
        const scene = taggedAt({ value, tag: 200 })
        const paint = { stroke: "#111111", ...(value === 150 && { dash: [2, 2] }) }
        return { ...scene, marks: Array.map(scene.marks, (mark) => (mark.part === KNOB ? { ...mark, paint } : mark)) }
      }
      const states = Array.map([50, 150], (value) => Drag.state<Slider>({ value }, { guess: knobAt(value) }))
      const target = slider({
        spec: () => Drag.withFloating(Drag.between(states)),
        render: (state) => Effect.succeed(edgedAt(state))
      })
      const s = yield* Drag.start(target, { ...pressAt(50), scene: edgedAt({ value: 50 }) })
      // The pointer rests at (90, 80) for 320 ms, both states faded in: 0.4 of the way from 50 to 150, where the blend
      // draws the knob's box from (85, 45), and 30 px under it. Held, the knob and its copy are drawn from (85, 75),
      // after the tag, whose box is from (195, 15).
      yield* Effect.forEach(Array.range(1, 20), (seq) => moveTo(s, 90, 80, seq), { concurrency: 1, discard: true })
      const { scene } = yield* s.latest
      expect(Array.map(scene.marks, (mark) => ({ id: mark.id, ...Scene.bounds([mark]) }))).toEqual(
        Array.map([[TAG, 195, 15], [KNOB, 85, 75], [`${KNOB}~1`, 85, 75]] as const, ([id, x, y]) => ({
          id,
          x: expect.closeTo(x, 6),
          y: expect.closeTo(y, 6),
          width: expect.closeTo(10, 6),
          height: expect.closeTo(10, 6)
        }))
      )
    }))

  it.effect("leaves a mark of its own where it is, though it is named as a blend names a copy of the part", () =>
    Effect.gen(function*() {
      // Two marks of no part held with none: `knob~1` and the tag. The knob goes 10 px right and 20 px down.
      const drawnAt = ({ value }: Slider): Scene.Scene => {
        const scene = taggedAt({ value, tag: 200 })
        const mark: Scene.Mark = { _tag: "Rect", id: `${KNOB}~1`, role: "node", x: 20, y: 80, width: 10, height: 10 }
        return { ...scene, marks: [...scene.marks, mark] }
      }
      const target = slider({
        spec: () => Drag.withFloating(stops()),
        render: (state) => Effect.succeed(drawnAt(state))
      })
      const s = yield* Drag.start(target, { ...pressAt(50), scene: drawnAt({ value: 50 }) })
      const { scene } = yield* moveTo(s, 60, 70, 1)
      const at = Array.map(scene.marks, (mark) => [mark.id, Scene.bounds([mark]).x, Scene.bounds([mark]).y])
      expect(at).toEqual([[TAG, 195, 15], [`${KNOB}~1`, 20, 80], [KNOB, 55, 65]])
    }))
})
