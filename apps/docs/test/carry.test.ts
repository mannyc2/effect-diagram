/**
 * The docs character carries a live board's part (DESIGN-3 §11), the core's first real drag: a `Held` and a
 * `Dropped` told to its live line, on a real board as its host. The place it carries to is the board's own answer
 * (`Carry.dropPlace`, `Drag.targetOf`), staged as the board island stages it; its grip, the held point on each frame
 * and its release reach the board as a reader's pointer would (`board.input`); and the drop is the board's own: the
 * card lands in the column, by the board's drag, where the character let go of it. After the release the host reads
 * the board's model back, as the docs host does (`Carry.landed`, `Site.landing`): a card that lands elsewhere than
 * its drop said is a Problem at the drop's fact, `script/input` (DESIGN-3 §11).
 */
import { expect, layer } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import * as Diagram from "effect-diagram/Diagram"
import * as Host from "effect-diagram/Host"
import type * as Problem from "effect-diagram/Problem"
import * as Scene from "effect-diagram/Scene"
import * as Script from "effect-diagram/Script"
import * as Stage from "effect-diagram/Stage"
import * as Text from "effect-diagram/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Ref from "effect/Ref"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as TestClock from "effect/testing/TestClock"
import kanban from "../examples/drag-kanban-cards.ts"
import { actors, start } from "../src/character/Character.ts"
import * as Shapes from "../src/character/Shapes.ts"
import * as Site from "../src/character/Site.ts"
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

/**
 * The host's input on a board: a grip presses its pointer, each held point moves it, a release lets it go and reads
 * the board's model back once the drop has landed, from its version before the release, as the docs host does.
 */
const pointer = (diagram: Diagram.Any, board: Board.Board<unknown>): Layer.Layer<Host.Input> =>
  Layer.succeed(
    Host.Input,
    Host.Input.of({
      perform: ({ fact, point }) =>
        Effect.gen(function*() {
          if (point === undefined || (fact._tag !== "Held" && fact._tag !== "Dropped")) return
          if (fact._tag === "Held") return yield* board.input({ _tag: "Down", at: point, pointer: 1 })
          const since = (yield* SubscriptionRef.get(board.state)).version
          yield* board.input({ _tag: "Up", at: point, pointer: 1 })
          const drop = { part: CARD, into: INTO }
          return yield* Site.landing(drop, yield* Carry.landed(diagram, board, drop, since))
        }),
      move: (at) => board.input({ _tag: "Move", at, pointer: 1 })
    })
  )

/**
 * The card carried on a live board, its drop's place staged at `lands`: a grip and a drop told to a live line, the
 * board settled after each frame as a page's frames come, then the drop's travel played out. Each frame the board
 * shows the card held, where it draws the card from the pointer; and the Problems the line finds, as they come.
 */
const carry = (recorded: Board.Recorded<unknown>, diagram: Diagram.Any, lands: Stage.Box) =>
  Effect.gen(function*() {
    const board = recorded.board
    const before = yield* SubscriptionRef.get(board.state)
    // The page: the board's drawing at the page's origin, each of its parts an anchor of the block `drawing`.
    const parts = Record.fromEntries(Array.map(Scene.parts(before.scene), (q) => [
      `drawing#${q.part}`,
      { box: boxOf(before.scene, q.part) }
    ]))
    const snapshot = Stage.snapshotOf({ ...parts, [Geo.dropKey(held, into)]: { box: lands } }, view)
    const live = yield* Script.live(actors.full, start(view)).pipe(
      Effect.provide(Layer.merge(Stage.layerOf(snapshot), pointer(diagram, board)))
    )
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
        const p = prepare(kanban.format, kanban.text, "kanban")
        const recorded = yield* Board.makeRecorded(p.diagram)(p.checked, { width: 440 })
        const board = recorded.board
        const before = yield* SubscriptionRef.get(board.state)
        expect(yield* columnOf(before.model, CARD)).toBe("open")
        // Where the card's grip goes, as the board island answers: the card's box there staged before the drop is told.
        const grip = Geo.grip(boxOf(before.scene, CARD))
        const target = Diagram.draggable(p.diagram, { look: before.look, width: before.width })
        const place = yield* Carry.dropPlace(target, before.model, before.scene, { part: CARD, into: INTO, at: grip })
        const card = boxOf(before.scene, CARD)
        const lands = { ...card, x: card.x + place.x - grip.x, y: card.y + place.y - grip.y }
        const { carried, drawn, moments, problems } = yield* carry(recorded, p.diagram, lands)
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
        const p = prepare(kanban.format, kanban.text, "kanban")
        const recorded = yield* Board.makeRecorded(p.diagram)(p.checked, { width: 440 })
        const before = yield* SubscriptionRef.get(recorded.board.state)
        // The page staged stale: the drop's place is where the card already lies, so it is let go in its own column.
        const { moments, problems } = yield* carry(recorded, p.diagram, boxOf(before.scene, CARD))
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
})
