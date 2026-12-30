/**
 * A board as one of a film's cast, and a film recorded on a live board as its host, on the kanban guide's board driven by
 * `TestSession`, time on the TestClock. (`packages/board/test/BoardHost.test.ts` holds the host by itself.) A hand that
 * grips the card, carries it and lets it go in Done is drawn with the board under it, each frame of the carry replayed
 * from the grip: the film gives the same frame for the same time in any order, the card ends where the board's own drop
 * puts it, and `Film.record` sends the grip, the moves and the drop in order. At the board's own 16 ms a frame, the film
 * draws what recording it on the live board captures, frame by frame: the kanban's changes two drawings mixed, and the
 * dial's hand of the drag tests (`dial.ts`), as a character with a spring for its join, turning by its manner's move when
 * its pose switches and when it is let go.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import * as Draw from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import * as DragTarget from "effect-diagram/DragTarget"
import * as Film from "effect-diagram/Film"
import * as Host from "effect-diagram/Host"
import * as HostTesting from "effect-diagram/HostTesting"
import * as Manner from "effect-diagram/Manner"
import * as Mix from "effect-diagram/Mix"
import * as Scene from "effect-diagram/Scene"
import * as Script from "effect-diagram/Script"
import * as Testing from "effect-diagram/testing"
import type * as Text from "effect-diagram/Text"
import { Kanban } from "effect-diagram/types/kanban"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Predicate from "effect/Predicate"
import * as Rational from "effect/Rational"
import * as Ref from "effect/Ref"
import * as Schema from "effect/Schema"
import type * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as TestClock from "effect/testing/TestClock"
import { Hand, PlainHand, tipAt, turned } from "./dial.ts"
import { isEllipse } from "./tags.ts"

const { $is: callIs } = /*#__PURE__*/ Data.taggedEnum<HostTesting.Call>()
const isPerform = /*#__PURE__*/ callIs("Perform")
const isMove = /*#__PURE__*/ callIs("Move")

const { TestSession } = Testing
const kanban = Kanban.guide.example as Kanban
const scoped = <A, E>(f: Effect.Effect<A, E, Scope.Scope | Text.TextMetrics>) =>
  f.pipe(Effect.scoped, Effect.provide(Testing.fixedText()))

const CARD = "cards/docs"
const DONE = "columns/done"
const SIXTY = Rational.makeUnsafe(60n, 1n)
/** The board's own frames, one every 16 ms. */
const BOARDS = Rational.makeUnsafe(125n, 2n)
/** A frame's time at a rate, in ms. */
const msAt = (rate: Rational.Rational, frame: number) =>
  (frame * 1000 * globalThis.Number(rate.denominator)) / globalThis.Number(rate.numerator)

const columnOf = (m: Kanban) => Option.getOrUndefined(Array.findFirst(m.cards, (c) => c.id === "docs"))?.column
const middle = (b: Scene.Box): Scene.Point => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })
const along = (a: Scene.Point, b: Scene.Point, t: number): Scene.Point => {
  const k = Number.clamp(t, { minimum: 0, maximum: 1 })
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k }
}
/** A part's box in a scene: the bounds of its marks. */
const boxOf = (scene: Scene.Scene, part: string) => Scene.bounds(Scene.ofPart(scene, part))
const sameBox = (a: Scene.Box | undefined, b: Scene.Box | undefined) =>
  a !== undefined && b !== undefined && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
/** Where the card drops into a column: that column's lane, at the card's height. */
const laneAt = (s: Testing.TestSession.TestSession<Kanban>, column: string) =>
  Effect.gen(function*() {
    const scene = (yield* s.state).scene
    return { x: middle(boxOf(scene, column)).x, y: (yield* s.at(CARD)).y }
  })

const decodeContact = Schema.decodeUnknownEffect(Script.Contact)
/**
 * A hand's contact: its fact, the fact's place in its script, its frame at a rate (60 a second unless said), and where
 * it touches unless it names none.
 */
const contact = (fact: Script.ContactFact, index: number, frame: number, point?: Scene.Point, rate = SIXTY) =>
  Effect.orDie(decodeContact({
    fact,
    index,
    time: msAt(rate, frame),
    frame,
    ...(point === undefined ? {} : { point }),
    with: "hand",
    force: 1
  }))

/** What a hand grips, and the rate its line runs at: the card, 60 frames a second, unless it says otherwise. */
interface Gripping {
  readonly part?: string
  readonly rate?: Rational.Rational
}

/**
 * A hand that grips a part at `from` on frame `grip`, carries it in a straight line and lets it go at `to`, into a
 * part if it names one, on frame `release`, its line lasting to frame `end`. It draws nothing: the board under it is
 * the picture.
 */
const hand = (
  from: Scene.Point,
  to: Scene.Point,
  into: string | undefined,
  [grip, release, end]: readonly [number, number, number],
  { part = CARD, rate = SIXTY }: Gripping = {}
) => {
  const at = (frame: number) => msAt(rate, frame)
  return Effect.map(
    Effect.all([
      contact({ _tag: "Held", part }, 0, grip, from, rate),
      contact({ _tag: "Dropped", part, ...(into === undefined ? {} : { into }) }, 1, release, to, rate)
    ], { concurrency: 1 }),
    (contacts): Film.Cast => ({
      name: "hand",
      rate,
      duration: Duration.millis(at(end)),
      moments: [],
      contacts,
      spans: [],
      scene: () => Effect.succeed(Scene.empty(0, 0)),
      point: (time, name) =>
        Effect.succeed(
          name === "hand" ? Option.some(along(from, to, (time - at(grip)) / (at(release) - at(grip)))) : Option.none()
        )
    })
  )
}

/**
 * A live board as a film's recording host (`Board.host`): each input settled as a hand's would be, every render
 * landed; the page's time stepped on the TestClock to each frame's, then settled; nothing captured.
 */
const recording = <M>(board: Board.Board<M>, settle: Effect.Effect<void>) =>
  Layer.mergeAll(
    Layer.provideMerge(
      Layer.effect(
        Host.Input,
        Effect.map(Effect.service(Host.Input), (input) =>
          Host.Input.of({
            perform: (contact) => Effect.andThen(input.perform(contact), settle),
            move: (point) => Effect.andThen(input.move(point), settle)
          }))
      ),
      Board.host(board)
    ),
    Layer.effect(
      Host.PageClock,
      Effect.map(Ref.make(0), (now) =>
        Host.PageClock.of({
          hold: Effect.void,
          step: (to) =>
            Ref.getAndSet(now, Duration.toMillis(to)).pipe(
              Effect.flatMap((was) => TestClock.adjust(Duration.toMillis(to) - was)),
              Effect.andThen(settle)
            ),
          release: Effect.void
        }))
    ),
    Layer.succeed(Host.Capture, Host.Capture.of({ capture: () => Effect.succeed(new Uint8Array()) }))
  )

/**
 * A live board recorded as a film's host (`recording`), the scene it shows captured on each frame: its own frames, as
 * a page's screenshot is the page's; `first` until it shows one.
 */
const shooting = <M>(
  s: Testing.TestSession.TestSession<M>,
  shots: Ref.Ref<ReadonlyArray<Scene.Scene>>,
  first: Scene.Scene
) =>
  Layer.merge(
    recording(s.board, s.settle),
    Layer.succeed(
      Host.Capture,
      Host.Capture.of({
        capture: () =>
          Effect.map(s.frames, (frames) => Option.getOrElse(Array.last(frames), () => first)).pipe(
            Effect.flatMap((shown) => Ref.update(shots, Array.append(shown))),
            Effect.as(new Uint8Array())
          )
      })
    )
  )

/**
 * A board's frames in a film with a hand, at the board's own 16 ms a frame, twice: as the film draws its cast of the
 * board, and as recording the film on the live board captures.
 */
const bothWays = <M>(s: Testing.TestSession.TestSession<M>, acting: Film.Cast) =>
  Effect.gen(function*() {
    const first = (yield* s.state).scene
    const drawing = yield* Board.cast(s.board, [acting], { rate: BOARDS })
    const film = Film.make({ cast: [drawing, acting], width: 640, height: 480, rate: BOARDS })
    const shots = yield* Ref.make<ReadonlyArray<Scene.Scene>>([])
    const recorded = yield* Film.record(film).pipe(Stream.runCollect, Effect.provide(shooting(s, shots, first)))
    const drawn = yield* Effect.forEach(recorded, (c) => drawing.scene(Duration.toMillis(c.frame.time)), {
      concurrency: 1
    })
    return { drawn, board: yield* Ref.get(shots) }
  })

/** Two runs of frames equal frame by frame, each compared with its index so a failure names the first that differs. */
const sameFrames = (drawn: ReadonlyArray<Scene.Scene>, board: ReadonlyArray<Scene.Scene>) => {
  expect(drawn.length).toBe(board.length)
  for (let i = 0; i < drawn.length; i++) expect([i, drawn[i]]).toEqual([i, board[i]])
}

/** The dial's hand as a character with a spring for its join, as the drag tests turn it (`DragMove.test.ts`). */
const SpringHand = PlainHand.pipe(Draw.moving({
  facts: Script.Fact,
  manner: Manner.blend<Hand>({ join: Mix.spring(Mix.fromSchema(Hand), { frequency: 3, damping: 0.4 }) })
}))
/** A page's drag of the hand: it falls into the nearer of no turn and a quarter turn. */
const poses: Draw.Override<Hand> = () =>
  Drag.closest([Drag.fixed(turned(0), { guess: tipAt(0) }), Drag.fixed(turned(90), { guess: tipAt(90) })])
/** The turn a frame draws the hand's tip at, in degrees. */
const turnIn = (scene: Scene.Scene | undefined) =>
  Option.match(Array.findFirst(scene?.marks ?? [], (m) => m.id === "hands/tip"), {
    onNone: () => NaN,
    onSome: (m) => (isEllipse(m) ? (Math.atan2(m.cy - 200, m.cx - 200) * 180) / Math.PI : NaN)
  })

describe("Board.cast", () => {
  /** The kanban guide's board, and a hand that grips its card on frame 6 and lets it go in Done on frame 36. */
  const carry = Effect.gen(function*() {
    const s = yield* TestSession.make(Kanban)(kanban)
    const from = yield* s.at(CARD)
    const to = yield* laneAt(s, DONE)
    return { s, acting: yield* hand(from, to, DONE, [6, 36, 60]) }
  })
  /** A film of the hand over a board cast of `board`. */
  const filmOf = <M>(board: Board.Board<M>, acting: Film.Cast) =>
    Effect.map(Board.cast(board, [acting]), (drawn) => Film.make({ cast: [drawn, acting], width: 640, height: 480 }))
  /** A film's frames as a host is shown them, in order, and what the host was asked. */
  const recorded = (film: Film.Film) =>
    Effect.gen(function*() {
      const host = yield* HostTesting.recorder()
      const frames = yield* Film.record(film).pipe(Stream.runCollect, Effect.provide(host.layer))
      return { frames: Array.map(frames, (c) => c.frame), calls: yield* host.calls }
    })
  const frameOf = (frames: ReadonlyArray<Film.Frame>, i: number) => Option.getOrThrow(Array.get(frames, i))

  it.effect("gives the same frame for the same time in any order, the card carried at one offset from the hand", () =>
    scoped(Effect.gen(function*() {
      const { s, acting } = yield* carry
      const played = (yield* recorded(yield* filmOf(s.board, acting))).frames
      // A second film of the same board, its frames pulled out of order: every seventh, round and round.
      const again = yield* filmOf(s.board, acting)
      const n = played.length
      expect(n).toBe(Film.length(again))
      const order = Array.sort(Array.range(0, n - 1), Order.mapInput(Order.Number, (i: number) => (i * 7) % n))
      const pulled = yield* Effect.forEach(order, (i) => Film.frame(again, frameOf(played, i).time), {
        concurrency: 1
      })
      expect(Array.sort(pulled, Order.mapInput(Order.Number, (f: Film.Frame) => f.index))).toEqual(played)
      // From the first move until the release, the board draws the card at one offset from the hand: a drag's frames.
      // The release's own frame shows the card a frame into its drop, as a frame shows what happened since the last.
      const offsets = yield* Effect.forEach(Array.range(7, 35), (i) =>
        Effect.gen(function*() {
          const frame = frameOf(played, i)
          const at = Option.getOrThrow(yield* acting.point(Duration.toMillis(frame.time), "hand"))
          const box = boxOf(frame.scene, CARD)
          return { x: box.x - at.x, y: box.y - at.y }
        }), { concurrency: 1 })
      const first = Option.getOrThrow(Array.head(offsets))
      expect(Array.every(offsets, (d) => Math.hypot(d.x - first.x, d.y - first.y) < 0.01)).toBe(true)
      // The board itself is as it was: a film of it changes nothing.
      expect([(yield* s.state).version, columnOf((yield* s.state).model)]).toEqual([0, "todo"])
    })))

  it.effect("ends the card where the board's own drop puts it: the film recorded on the board as its host", () =>
    scoped(Effect.gen(function*() {
      const { s, acting } = yield* carry
      const film = yield* filmOf(s.board, acting)
      // The board's own drop: every frame shown on it, its inputs sent to the board's pointer, its time stepped.
      yield* Film.record(film).pipe(Stream.runDrain, Effect.provide(recording(s.board, s.settle)))
      for (let i = 0; i < 30; i++) yield* s.frame()
      const after = yield* s.state
      expect([after.version, columnOf(after.model)]).toEqual([1, "done"])
      // The cast a second after the film's end, its drop's travel played out: the board as its own drop left it.
      const drawing = Option.getOrThrow(Array.head(film.cast))
      const rest = yield* drawing.scene(Duration.toMillis(film.duration) + 1000)
      expect(boxOf(rest, CARD)).toEqual(boxOf(after.scene, CARD))
      expect(rest).toEqual(after.scene)
    })))

  it.effect("records the grip, the hand's point on every frame it holds the card, then the drop, in order", () =>
    scoped(Effect.gen(function*() {
      const { s, acting } = yield* carry
      const { frames, calls } = yield* recorded(yield* filmOf(s.board, acting))
      const sent = Array.filter(calls, Predicate.or(isPerform, isMove))
      const held = yield* Effect.forEach(
        Array.range(7, 36),
        (i) => Effect.map(acting.point(Duration.toMillis(frameOf(frames, i).time), "hand"), Option.getOrThrow),
        { concurrency: 1 }
      )
      expect(Array.map(sent, (c) => isPerform(c) ? c.contact.fact._tag : c.point)).toEqual([
        "Held",
        ...held,
        "Dropped"
      ])
    })))

  it.effect("draws the board's own frames at 16 ms a frame: what recording the film on the board captures", () =>
    scoped(Effect.gen(function*() {
      const s = yield* TestSession.make(Kanban)(kanban)
      const from = yield* s.at(CARD)
      const to = yield* laneAt(s, DONE)
      const acting = yield* hand(from, to, DONE, [6, 36, 60], { rate: BOARDS })
      const { drawn, board } = yield* bothWays(s, acting)
      sameFrames(drawn, board)
      // Let go on frame 36, the card travels to its place in Done over the drop's 200 ms, a step on each frame.
      const after = yield* s.state
      const card = Array.map(drawn, (f) => boxOf(f, CARD))
      const steps = Array.filter(Array.range(37, card.length - 1), (i) => !sameBox(card[i], card[i - 1]))
      expect(steps).toEqual(Array.range(37, 48))
      expect([columnOf(after.model), Array.last(card)]).toEqual(["done", Option.some(boxOf(after.scene, CARD))])
    })))

  it.effect("plays a character's switch of pose and its drop as its manner's move, as the board plays them", () =>
    scoped(Effect.gen(function*() {
      const s = yield* TestSession.make(SpringHand)({ turn: 0 }, {
        target: DragTarget.make(SpringHand, { drag: poses })
      })
      const acting = yield* hand(tipAt(0), tipAt(90), undefined, [6, 36, 90], { part: "hands/tip", rate: BOARDS })
      const { drawn, board } = yield* bothWays(s, acting)
      sameFrames(drawn, board)
      // The hand turns past the pose and rings back, a spring's move, where two drawings mixed would never pass it.
      expect(Array.some(drawn, (f) => turnIn(f) > 95)).toBe(true)
      expect((yield* s.state).model).toEqual({ turn: 90 })
      expect(turnIn(drawn.at(-1))).toBeCloseTo(90, 9)
    })))
})
