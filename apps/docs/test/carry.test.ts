/**
 * The docs character carries a live board's part (DESIGN-3 §11), the core's first real drag: a `Held` and a
 * `Dropped` told to its live line, on a real board as its host (`Board.host`). The place it carries to is the board's
 * own answer (`Carry.dropPlace`, `Drag.targetOf`), staged over the board's stage as the docs host stages it; its grip,
 * the held point on each frame and its release reach the board as a reader's pointer would; and the drop is the
 * board's own: the card lands in the column, by the board's drag, where the character let go of it. Once the drop
 * has landed the host reads the board's model back: a card that lands elsewhere than its drop said is a Problem at
 * the drop's fact, `script/input` (DESIGN-3 §11).
 *
 * And the same carry as a film (§9 item 7): the board one of its cast, under the character's planned line, each frame
 * of the drag replayed from the grip (`Board.cast`). The film gives the same frame for the same time in any order;
 * the card ends where the board's own drop puts it; and `Film.record` sends the grip, the moves and the drop in order.
 */
import { expect, layer } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import * as Diagram from "effect-diagram/Diagram"
import * as Film from "effect-diagram/Film"
import * as Host from "effect-diagram/Host"
import * as HostTesting from "effect-diagram/HostTesting"
import type * as Problem from "effect-diagram/Problem"
import * as Scene from "effect-diagram/Scene"
import * as Script from "effect-diagram/Script"
import * as Stage from "effect-diagram/Stage"
import * as Text from "effect-diagram/Text"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as HashMap from "effect/HashMap"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Ref from "effect/Ref"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as TestClock from "effect/testing/TestClock"
import kanban from "../examples/drag-kanban-cards.ts"
import { actors, start } from "../src/character/Character.ts"
import * as Shapes from "../src/character/Shapes.ts"
import * as Geo from "../src/character/Stage.ts"
import type { Fact, State } from "../src/character/State.ts"
import { prepare } from "../src/draw.ts"
import * as Carry from "../src/islands/Carry.ts"

const Cards = Schema.Struct({
  cards: Schema.Array(Schema.Struct({ id: Schema.optionalKey(Schema.String), column: Schema.String }))
})
const decodeCards = Schema.decodeUnknownEffect(Cards)

const [CARD, INTO] = ["cards/lane_14_character", "columns/merged"]
const [held, into] = [`drawing#${CARD}`, `drawing#${INTO}`]
const view = { x: 0, y: 0, width: 1280, height: 800 }

/** A part's box in a scene: the bounds of its marks. */
const boxOf = (scene: Scene.Scene, part: string): Stage.Box =>
  Scene.bounds(Array.filter(scene.marks, (m) => m.part === part))

/** The column a card is in, by the board's model. */
const columnOf = (model: unknown, card: string) =>
  Effect.map(
    decodeCards(model),
    (m) => Option.getOrUndefined(Array.findFirst(m.cards, (c) => `cards/${c.id ?? ""}` === card))?.column
  )

/** The kanban board the page draws, and where the drop puts the card: its box there, as the board island answers. */
const kanbanBoard = Effect.gen(function*() {
  const p = prepare(kanban.format, kanban.text, "kanban")
  const recorded = yield* Board.makeRecorded(p.diagram)(p.checked, { width: 440 })
  const before = yield* SubscriptionRef.get(recorded.board.state)
  // Where the card's grip goes, as the board island answers: the card's box there staged before the drop is told.
  const grip = Geo.grip(boxOf(before.scene, CARD))
  const target = Diagram.draggable(p.diagram, { look: before.look, width: before.width })
  const place = yield* Carry.dropPlace(target, before.model, before.scene, { part: CARD, into: INTO, at: grip })
  const card = boxOf(before.scene, CARD)
  return { recorded, before, place, lands: { ...card, x: card.x + place.x - grip.x, y: card.y + place.y - grip.y } }
})

/**
 * The board as the page hosts it (`Board.host`), its parts `drawing#…`, with the drop's place staged over its stage
 * as the docs host stages it (`Site.stageDrops`): the card's box where the drop puts it, at `lands`.
 */
const hosted = (board: Board.Board<unknown>, lands: Stage.Box) =>
  Layer.provideMerge(
    Layer.effect(
      Stage.Stage,
      Effect.gen(function*() {
        const stage = yield* Stage.Stage
        const staged = (s: Stage.Snapshot): Stage.Snapshot => {
          const parts = HashMap.set(s.parts, Geo.dropKey(held, into), { box: lands })
          return { ...s, parts, surfaces: Stage.tops(parts) }
        }
        return Stage.Stage.of({ now: Effect.map(stage.now, staged), changes: Stream.map(stage.changes, staged) })
      })
    ),
    Board.host(board, { name: "drawing" })
  )

/**
 * The card carried on a live board, its drop's place staged at `lands`: a grip and a drop told to a live line, the
 * board settled after each frame as a page's frames come, then the drop's travel played out. Each frame the board
 * shows the card held, where it draws the card from the pointer; and the Problems the line finds, as they come.
 */
const carry = (recorded: Board.Recorded<unknown>, lands: Stage.Box) =>
  Effect.gen(function*() {
    const board = recorded.board
    // The page: the board's drawing at the page's origin, each of its parts an anchor of the block `drawing`.
    const live = yield* Script.live(actors.full, start(view)).pipe(Effect.provide(hosted(board, lands)))
    const [drawn, problems] = [
      yield* Ref.make<ReadonlyArray<State>>([]),
      yield* Ref.make<ReadonlyArray<Problem.Problem>>([])
    ]
    yield* Effect.forkChild(Stream.runForEach(live.frames, (s) => Ref.update(drawn, Array.append(s))))
    yield* Effect.forkChild(Stream.runForEach(live.problems, (p) => Ref.update(problems, Array.append(p))))
    yield* Effect.yieldNow
    const facts: ReadonlyArray<Fact> = [
      { _tag: "Held", part: held, id: "grip" },
      { _tag: "Dropped", part: held, into, id: "drop" }
    ]
    const told = yield* Effect.forEach(facts, (f) => Effect.forkChild(live.tell(f)), { concurrency: 1 })
    const carried: Array<Stage.Point> = []
    for (let i = 0; i < 600 && told[1]?.pollUnsafe() === undefined; i++) {
      yield* TestClock.adjust(1000 / 60)
      yield* recorded.settle
      const { interaction: now } = yield* SubscriptionRef.get(board.state)
      if (now._tag !== "Dragging" || now.part !== CARD) continue
      const box = boxOf(now.frame.scene, CARD)
      carried.push({ x: box.x - now.frame.pointer.x, y: box.y - now.frame.pointer.y })
    }
    for (let i = 0; i < 30; i++) {
      yield* TestClock.adjust(1000 / 60)
      yield* recorded.settle
    }
    const moments = yield* Effect.forEach(told, Fiber.join, { concurrency: 1 })
    return { moments, carried, drawn: yield* Ref.get(drawn), problems: yield* Ref.get(problems) }
  })

layer(Text.layerBuiltin)((it) => {
  it.effect(
    "carries a card into a column of a live board, which makes the drop itself, where it was let go",
    () =>
      Effect.scoped(Effect.gen(function*() {
        const { recorded, before, place, lands } = yield* kanbanBoard
        const board = recorded.board
        expect(yield* columnOf(before.model, CARD)).toBe("open")
        const { carried, drawn, moments, problems } = yield* carry(recorded, lands)
        expect(Array.map(moments, (m) => m.name)).toEqual(["grip", "release"])
        const after = yield* SubscriptionRef.get(board.state)
        // The board's own drop: the card in the column, by the reader's hand (a drag), not an edit made for it; read
        // back after the release, it is where the drop said, so the line has no Problem.
        expect(yield* columnOf(after.model, CARD)).toBe("merged")
        expect(after.interaction._tag).toBe("Idle")
        const edits = Array.filter(yield* recorded.events, (e) => e._tag === "Edited")
        expect(Array.map(edits, (e) => e._tag === "Edited" && e.by)).toEqual(["user"])
        expect(problems).toEqual([])
        // Held, the card went with the character as one piece: drawn at one offset from the pointer on every frame.
        const hold = Option.getOrThrow(Array.head(carried))
        expect(carried.length).toBeGreaterThan(30)
        expect(Array.every(carried, (d) => Geo.dist(d, hold) < 0.01)).toBe(true)
        // Let go at the place staged, the card lies where the character left it: the board's drop drew it at the
        // same offset from that place, and the body stands with its grip there.
        const landed = boxOf(after.scene, CARD)
        expect(Geo.dist({ x: landed.x, y: landed.y }, { x: place.x + hold.x, y: place.y + hold.y })).toBeLessThan(0.5)
        const end = Option.getOrThrow(Array.last(drawn))
        const body = Option.getOrThrow(Array.findFirst(Shapes.marksOf(end), (m) => m.id === "ch-body"))
        expect(Geo.dist(Shapes.centreOf(body), { x: place.x, y: place.y - Geo.HOLD })).toBeLessThan(2)
      })),
    { timeout: 60_000 }
  )

  it.effect(
    "a drop that lands elsewhere than it said is script/input at the drop's fact, read back from the board's model",
    () =>
      Effect.scoped(Effect.gen(function*() {
        const { recorded, before } = yield* kanbanBoard
        // The page staged stale: the drop's place is where the card already lies, so it is let go in its own column.
        const { moments, problems } = yield* carry(recorded, boxOf(before.scene, CARD))
        expect(Array.map(moments, (m) => m.name)).toEqual(["grip", "release"])
        expect(yield* columnOf((yield* SubscriptionRef.get(recorded.board.state)).model, CARD)).toBe("open")
        expect(Array.map(problems, (q) => [q.code, q.at, q.message])).toEqual([[
          "script/input",
          "/1",
          `The host's input failed: ${CARD} is in columns/open, not ${INTO}.`
        ]])
      })),
    { timeout: 60_000 }
  )

  /**
   * The character's carry planned on the board's stage: it grips the card, lets it go into the column, and waits
   * while the drop travels. The wait is a workaround: a film ends on the frame showing its last line's end, and a
   * contact due after it is never sent, so a line that ended on its release would never drop. It goes once a film
   * lasts until its last contact is due.
   */
  const planned = (board: Board.Board<unknown>, lands: Stage.Box) => {
    const facts: ReadonlyArray<Fact> = [
      { _tag: "Held", part: held, id: "grip" },
      { _tag: "Dropped", part: held, into, id: "drop" },
      { _tag: "Waited", ms: 400, id: "rest" }
    ]
    return Script.plan(Script.make(Array.map(facts, Script.after)), actors.full, start(view)).pipe(
      Effect.provide(hosted(board, lands))
    )
  }
  /** The carry as a film: the board drawn under the character as it shows at each time (`Board.cast`). */
  const filmOf = <R>(board: Board.Board<unknown>, acting: Film.Cast<R>) =>
    Effect.map(
      Board.cast(board, [acting], { name: "drawing" }),
      (drawing) => Film.make({ cast: [drawing, acting], width: view.width, height: view.height })
    )
  /** A film's frames as a host is shown them, in order, and what the host was asked. */
  const recordedOn = <R>(film: Film.Film<R>) =>
    Effect.gen(function*() {
      const host = yield* HostTesting.recorder()
      const frames = yield* Film.record(film).pipe(Stream.runCollect, Effect.provide(host.layer))
      return { frames: Array.map(frames, (c) => c.frame), calls: yield* host.calls }
    })
  const frameOf = (frames: ReadonlyArray<Film.Frame>, i: number) => Option.getOrThrow(Array.get(frames, i))
  /**
   * The board as a film's recording host (`Board.host`), as the page names it: each input settled as a reader's
   * pointer would be, every render landed; the page's time stepped on the TestClock to each frame's, then settled.
   */
  const recording = (recorded: Board.Recorded<unknown>) =>
    Layer.mergeAll(
      Layer.provideMerge(
        Layer.effect(
          Host.Input,
          Effect.map(Effect.service(Host.Input), (input) =>
            Host.Input.of({
              perform: (contact) => Effect.andThen(input.perform(contact), recorded.settle),
              move: (point) => Effect.andThen(input.move(point), recorded.settle)
            }))
        ),
        Board.host(recorded.board, { name: "drawing" })
      ),
      Layer.effect(
        Host.PageClock,
        Effect.map(Ref.make(0), (now) =>
          Host.PageClock.of({
            hold: Effect.void,
            step: (to) =>
              Ref.getAndSet(now, Duration.toMillis(to)).pipe(
                Effect.flatMap((was) => TestClock.adjust(Duration.toMillis(to) - was)),
                Effect.andThen(recorded.settle)
              ),
            release: Effect.void
          }))
      ),
      Layer.succeed(Host.Capture, Host.Capture.of({ capture: () => Effect.succeed(new Uint8Array()) }))
    )
  /** The carry film of the kanban board, and the character's line and its grip and drop. */
  const carryFilm = Effect.gen(function*() {
    const { recorded, before, lands } = yield* kanbanBoard
    const line = yield* planned(recorded.board, lands)
    expect(line.problems).toEqual([])
    const acting = Film.cast(line, "character")
    const [grip, drop] = line.contacts
    if (grip === undefined || drop === undefined) return yield* Effect.die(new Error("the carry has no contacts"))
    expect([grip.fact._tag, drop.fact._tag]).toEqual(["Held", "Dropped"])
    return { recorded, before, line, acting, grip, drop, film: yield* filmOf(recorded.board, acting) }
  })

  it.effect(
    "a carry film gives the same frame for the same time in any order, the card held at one offset from the grip",
    () =>
      Effect.scoped(Effect.gen(function*() {
        const { recorded, before, line, acting, grip, drop, film } = yield* carryFilm
        const played = (yield* recordedOn(film)).frames
        expect(played.length).toBe(Film.length(film))
        // A second film of the same board, its frames pulled out of order: every seventh, round and round.
        const again = yield* filmOf(recorded.board, acting)
        const n = played.length
        const order = Array.sort(Array.range(0, n - 1), Order.mapInput(Order.Number, (i: number) => (i * 7) % n))
        const pulled = yield* Effect.forEach(order, (i) => Film.frame(again, frameOf(played, i).time), {
          concurrency: 1
        })
        expect(Array.sort(pulled, Order.mapInput(Order.Number, (f: Film.Frame) => f.index))).toEqual(played)
        // Carried, the card goes with the character as one piece: on every frame the board draws it moved until the
        // drop's, it is at one offset from the character's grip. The drop's own frame shows the card a frame into its
        // drop, as a frame shows what happened since the one before it.
        const rest = boxOf(before.scene, CARD)
        const carried = yield* Effect.forEach(Array.range(grip.frame + 1, drop.frame - 1), (i) =>
          Effect.gen(function*() {
            const frame = frameOf(played, i)
            const at = Option.getOrThrow(yield* line.point(frame.time, "grip"))
            const box = boxOf(frame.scene, CARD)
            return Geo.dist(box, rest) < 0.5 ? [] : [{ x: box.x - at.x, y: box.y - at.y }]
          }), { concurrency: 1 })
        const offsets = Array.flatten(carried)
        const hold = Option.getOrThrow(Array.head(offsets))
        expect(offsets.length).toBeGreaterThan(30)
        expect(Array.every(offsets, (d) => Geo.dist(d, hold) < 0.01)).toBe(true)
        // The film changes nothing on the board it draws.
        expect((yield* SubscriptionRef.get(recorded.board.state)).version).toBe(0)
      })),
    { timeout: 60_000 }
  )

  it.effect(
    "a carry film ends the card where the board's own drop puts it: the film recorded on the board as its host",
    () =>
      Effect.scoped(Effect.gen(function*() {
        const { recorded, film } = yield* carryFilm
        // The board's own drop: every frame shown on it, its inputs sent to the board's pointer, its time stepped.
        yield* Film.record(film).pipe(Stream.runDrain, Effect.provide(recording(recorded)))
        for (let i = 0; i < 30; i++) {
          yield* TestClock.adjust(1000 / 60)
          yield* recorded.settle
        }
        const after = yield* SubscriptionRef.get(recorded.board.state)
        expect([after.version, yield* columnOf(after.model, CARD)]).toEqual([1, "merged"])
        // The cast a second after the film's end, the drop's travel played out: the board as its own drop left it.
        const drawing = Option.getOrThrow(Array.head(film.cast))
        const end = yield* drawing.scene(Duration.toMillis(film.duration) + 1000)
        expect(boxOf(end, CARD)).toEqual(boxOf(after.scene, CARD))
        expect(end).toEqual(after.scene)
      })),
    { timeout: 60_000 }
  )

  it.effect(
    "a carry film records the grip, the character's grip on every frame it holds the card, then the drop, in order",
    () =>
      Effect.scoped(Effect.gen(function*() {
        const { line, grip, drop, film } = yield* carryFilm
        const { frames, calls } = yield* recordedOn(film)
        const sent = Array.filter(calls, (c) => c._tag === "Perform" || c._tag === "Move")
        const carried = yield* Effect.forEach(
          Array.range(grip.frame + 1, drop.frame),
          (i) => Effect.map(line.point(frameOf(frames, i).time, "grip"), Option.getOrThrow),
          { concurrency: 1 }
        )
        expect(Array.map(sent, (c) => c._tag === "Perform" ? c.contact.fact._tag : c.point)).toEqual([
          "Held",
          ...carried,
          "Dropped"
        ])
      })),
    { timeout: 60_000 }
  )
})
