/**
 * A character's changes on a board (DESIGN-3 §17), driven through `TestSession` with time on the TestClock: a switch of
 * its drag's state, a drop that lands elsewhere than the state shown and its way home play as its manner's move
 * (`Diagram.DragTarget.move`, which `DragTarget.make` makes of the manner), each frame the character drawn in the state
 * the move is in, where a plain type's changes cross-fade two drawings as they did. The dial's hand that `DragClock.test.ts`
 * drags (`dial.ts`): as a character it turns, its tip on the dial on every frame; mixed, its tip cuts across the chord.
 */
import { expect, layer } from "@effect/vitest"
import * as Actor from "effect-diagram/Actor"
import type * as Board from "effect-diagram/Board"
import * as Draw from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import * as DragTarget from "effect-diagram/DragTarget"
import * as Manner from "effect-diagram/Manner"
import * as Mix from "effect-diagram/Mix"
import * as Page from "effect-diagram/Page"
import * as Preferences from "effect-diagram/Preferences"
import type * as Scene from "effect-diagram/Scene"
import * as Script from "effect-diagram/Script"
import * as Testing from "effect-diagram/testing"
import * as Transition from "effect-diagram/Transition"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import { Hand, MIDDLE, PlainHand, tipAt, turned } from "./dial.ts"
import { isEllipse } from "./tags.ts"

const { TestSession } = Testing
const env = Layer.mergeAll(
  Testing.TestTextMetrics.layer(),
  Page.layerOf(Page.snapshotOf({}, { x: 0, y: 0, width: 400, height: 400 }))
)

/** The hand with a spring for its join: it rings past the state it goes to, then settles on it exactly. */
const SpringHand = PlainHand.pipe(Draw.moving({
  facts: Script.Fact,
  manner: Manner.blend<Hand>({ join: Mix.spring(Mix.fromSchema(Hand), { frequency: 3, damping: 0.4 }) })
}))

/** A page's drag of the hand: it falls into the nearer of no turn and a quarter turn. */
const poses: Draw.Override<Hand> = () =>
  Drag.closest([Drag.fixed(turned(0), { guess: tipAt(0) }), Drag.fixed(turned(90), { guess: tipAt(90) })])

/** The turn a state puts the hand at, by its patch. */
const turnOf = (choice: Option.Option<Draw.Choice> | undefined): number => {
  const op = choice === undefined ? undefined : Option.getOrUndefined(choice)?.patch[0]
  return op !== undefined && op.op === "replace" && typeof op.value === "number" ? op.value : 0
}

/** A page's drag of the hand: it turns with the pointer, and a drop falls into the nearer of no turn and a quarter. */
const snapping: Draw.Override<Hand> = () =>
  Drag.vary<Hand, Draw.Choice>({ params: [0], action: ([t = 0]) => turned(t), guess: ([t = 0]) => tipAt(t) }).pipe(
    Drag.onDrop((choice: Draw.Choice) => turned(turnOf(Option.some(choice)) > 45 ? 90 : 0))
  )
/** The hand on a board, dragged by a page's drags. */
const by = <E>(type: Draw.Diagram<Hand, E>, drag: Draw.Override<Hand>) => ({ target: DragTarget.make(type, { drag }) })

/** Where a frame draws the hand's tip. */
const tipIn = (scene: Scene.Scene | undefined): Scene.Point =>
  Option.match(Array.findFirst(scene?.marks ?? [], (m) => m.id === "hands/tip"), {
    onNone: () => ({ x: NaN, y: NaN }),
    onSome: (m) => (isEllipse(m) ? { x: m.cx, y: m.cy } : { x: NaN, y: NaN })
  })
const gap = (a: Scene.Point, b: Scene.Point) => Math.hypot(a.x - b.x, a.y - b.y)
/** The turn a tip is drawn at, in degrees. */
const turnAt = (p: Scene.Point) => (Math.atan2(p.y - MIDDLE.y, p.x - MIDDLE.x) * 180) / Math.PI
/** Every tip a frame draws sits on the dial, 100 px from its middle. */
const onDial = (frames: ReadonlyArray<Scene.Scene>) =>
  Array.every(frames, (f) => Math.abs(gap(tipIn(f), MIDDLE) - 100) < 1e-9)
const isDragging = /*#__PURE__*/ Data.taggedEnum<Board.Interaction>().$is("Dragging")
const dragOf = <M>(s: Board.State<M>) => (isDragging(s.interaction) ? s.interaction.preview : undefined)
const keyOf = (choice: Option.Option<Draw.Choice> | undefined) =>
  choice === undefined ? undefined : Option.getOrUndefined(choice)?.key

/** A hand's change from one turn to another as a script plans it, by the type's own actor: what a board shows. */
const planned = (from: number, to: number) =>
  Script.plan(
    Script.make([Script.after(Script.Patched.make({ patch: [{ op: "replace", path: "/turn", value: to }] }))]),
    Actor.make(SpringHand),
    { turn: from }
  )

/** The tip a planned change draws each 16 ms, from its start to its end, both included. */
const tipsOf = <R>(line: Script.Line<Hand, R>) =>
  Effect.forEach(
    Array.range(0, Math.ceil(Duration.toMillis(line.duration) / 16) - 1),
    (i) => Effect.map(line.at(16 * i), (hand) => tipAt(hand.turn)),
    { concurrency: 1 }
  )

layer(env)("A character's changes on a board", (it) => {
  it.effect("a character's target plays a change as the plan's line of it: its length a Duration, then its states", () =>
    Effect.gen(function*() {
      expect(DragTarget.make(PlainHand).move).toBeUndefined()
      const move = Option.getOrThrow(Option.fromUndefinedOr(DragTarget.make(SpringHand).move))
      const played = yield* move({ turn: 0 }, { turn: 90 })
      const line = yield* planned(0, 90)
      expect(Duration.equals(played.duration, line.duration)).toBe(true)
      expect(Duration.toMillis(played.duration)).toBe(400)
      for (const t of [0, 16, 100, 250, 399]) expect(yield* played.at(t)).toEqual(yield* line.at(t))
      expect(yield* played.at(Duration.millis(400))).toEqual({ turn: 90 })
      expect(yield* played.at(Duration.seconds(1))).toEqual({ turn: 90 })
    }))

  it.effect("a switch between two poses plays the manner's move: the hand turns on the dial, rings past and settles", () =>
    Effect.scoped(Effect.gen(function*() {
      const s = yield* TestSession.make(SpringHand)({ turn: 0 }, by(SpringHand, poses))
      yield* s.drag(tipAt(0), tipAt(90), { release: false })
      // The drag switched pose on the way: the move's first frame is on screen, and nothing moves until the clock does.
      const before = (yield* s.frames).length
      yield* s.frame(640)
      const moved = (yield* s.frames).slice(before - 1)
      // A frame each 16 ms of the move, each the hand in the state the manner's move is in then, and the end.
      const line = yield* planned(0, 90)
      expect(Duration.toMillis(line.duration)).toBe(400)
      const want = yield* tipsOf(line)
      expect(moved.length).toBe(want.length + 1)
      expect(Array.every(want, (tip, i) => gap(tipIn(moved[i]), tip) < 1e-9)).toBe(true)
      // So the tip stays on the dial, where two drawings mixed would cut its chord, and rings past the pose.
      expect(onDial(moved)).toBe(true)
      expect(Array.some(moved, (f) => turnAt(tipIn(f)) > 95)).toBe(true)
      // It ends on the drag's own frame of the pose, and then nothing moves.
      const shown = dragOf(yield* s.state)
      expect(keyOf(shown?.shown)).toBe("turn:90")
      expect(moved.at(-1)).toEqual(shown?.scene)
      yield* s.frame(160)
      expect((yield* s.frames).length).toBe(before + want.length)
    })))

  it.effect("a drop that snaps plays the manner's move from the state let go, ending on the state landed exactly", () =>
    Effect.scoped(Effect.gen(function*() {
      const s = yield* TestSession.make(SpringHand)({ turn: 0 }, by(SpringHand, snapping))
      yield* s.drag(tipAt(0), tipAt(30), { release: false })
      // The hand turns with the pointer; a drop there falls back to no turn.
      const letGo = dragOf(yield* s.state)
      expect(letGo?.continuous).toBe(true)
      expect(keyOf(letGo?.choice)).toBe("turn:0")
      const from = turnOf(letGo?.shown)
      expect(Math.abs(from - 30)).toBeLessThan(1)
      yield* s.release(tipAt(30))
      const landed = yield* s.state
      expect(landed.model).toEqual({ turn: 0 })
      const before = (yield* s.frames).length
      yield* s.frame(640)
      const moved = (yield* s.frames).slice(before - 1)
      const want = yield* tipsOf(yield* planned(from, 0))
      expect(moved.length).toBe(want.length + 1)
      expect(Array.every(want, (tip, i) => gap(tipIn(moved[i]), tip) < 1e-9)).toBe(true)
      expect(onDial(moved)).toBe(true)
      expect(Array.some(moved, (f) => turnAt(tipIn(f)) < -3)).toBe(true)
      expect(moved.at(-1)).toEqual(landed.scene)
      // A cancel goes home the same way: back to the board's state, by the manner, ending on its drawing.
      yield* s.drag(tipAt(0), tipAt(60), { release: false })
      const away = turnOf(dragOf(yield* s.state)?.shown)
      yield* s.cancel
      const n = (yield* s.frames).length
      yield* s.frame(640)
      const back = (yield* s.frames).slice(n - 1)
      const home = yield* tipsOf(yield* planned(away, 0))
      expect(back.length).toBe(home.length + 1)
      expect(Array.every(home, (tip, i) => gap(tipIn(back[i]), tip) < 1e-9)).toBe(true)
      expect(back.at(-1)).toEqual((yield* s.state).scene)
      expect((yield* s.state).version).toBe(landed.version)
    })))

  it.effect("a plain type's changes play as they did: a switch shows the part at once, a drop cross-fades the two drawings", () =>
    Effect.scoped(Effect.gen(function*() {
      const p = yield* TestSession.make(PlainHand)({ turn: 0 }, by(PlainHand, poses))
      yield* p.drag(tipAt(0), tipAt(90), { release: false })
      const n = (yield* p.frames).length
      yield* p.frame(160)
      // 120 ms of frames and the end, the part held where the new state draws it from the first.
      const switched = (yield* p.frames).slice(n - 1)
      expect(switched.length).toBe(9)
      expect(Array.every(switched, (f) => gap(tipIn(f), tipAt(90)) < 1e-9)).toBe(true)
      const s = yield* TestSession.make(PlainHand)({ turn: 0 }, by(PlainHand, snapping))
      yield* s.drag(tipAt(0), tipAt(30), { release: false })
      const onScreen = Option.getOrThrow(Array.last(yield* s.frames))
      yield* s.release(tipAt(30))
      const landed = (yield* s.state).scene
      const before = (yield* s.frames).length
      yield* s.frame(208)
      const fade = Transition.between(onScreen, landed, { duration: 200 })
      expect((yield* s.frames).slice(before - 1)).toEqual([...Array.makeBy(13, (i) => fade.at(16 * i)), landed])
      // Half way, the tip is inside the dial, on the chord: two drawings mixed. The frame on screen is the drag's first
      // step's, an eighth of the way along the chord to 30°, inside the dial, past the vary's reach: its numbers put the
      // tip on the dial at 3.64°, the nearest point there, and it is drawn there. The chord to 0° has its middle
      // 100 cos 1.82° = 99.95 px from the dial's.
      expect(gap(tipIn(fade.at(96)), MIDDLE)).toBeLessThan(99.96)
    })))

  it.effect("a character's drop for a reader who asks for less motion is the reduced cross-fade, and with none a cut", () =>
    Effect.scoped(Effect.gen(function*() {
      const s = yield* TestSession.make(SpringHand)({ turn: 0 }, by(SpringHand, snapping)).pipe(
        Effect.provide(Preferences.layerStatic(true))
      )
      yield* s.drag(tipAt(0), tipAt(30), { release: false })
      const onScreen = Option.getOrThrow(Array.last(yield* s.frames))
      yield* s.release(tipAt(30))
      const landed = (yield* s.state).scene
      const before = (yield* s.frames).length
      yield* s.frame(208)
      const plan = Transition.reduced(Transition.between(onScreen, landed, { duration: 200 }))
      const frames = (yield* s.frames).slice(before - 1)
      expect(frames).toEqual([...Array.makeBy(13, (i) => plan.at(16 * i)), landed])
      // The hand is only ever where it was let go or where it lands: it never turns.
      const places = [tipIn(onScreen), tipAt(0)]
      const tips = Array.flatMap(
        frames,
        (f) =>
          Array.flatMap(
            f.marks,
            (m) => isEllipse(m) && (m.id === "hands/tip" || m.id === "hands/tip~from") ? [{ x: m.cx, y: m.cy }] : []
          )
      )
      expect(tips.length).toBeGreaterThan(13)
      expect(Array.every(tips, (t) => Array.some(places, (at) => gap(t, at) < 1e-9))).toBe(true)
      // With no motion at all, the drop lands in one frame.
      const still = yield* TestSession.make(SpringHand)({ turn: 0 }, { ...by(SpringHand, snapping), animate: false })
      yield* still.drag(tipAt(0), tipAt(30))
      expect(Array.last(yield* still.frames)).toEqual(Option.some((yield* still.state).scene))
      expect((yield* still.state).model).toEqual({ turn: 0 })
    })))
})
