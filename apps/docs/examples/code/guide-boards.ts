// The board's entry point: the one place that names providers. Boards made, edited and undone with no window, an
// input waited for, then two boards that share a document.
import * as BoardEventLog from "effect-diagram/Board/EventLog"
import * as Layers from "effect-diagram/Layers"
import * as Effect from "effect/Effect"
import * as EventJournal from "effect/eventlog/EventJournal"
import * as EventLog from "effect/eventlog/EventLog"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Redacted from "effect/Redacted"
import * as Schedule from "effect/Schedule"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { initial, make, rename, shared } from "../../guides/boards/board.ts"

// A board lives as long as its scope, so the whole session is one `Effect.scoped`. `Layers.test` is a page's services
// with no window; a page provides `Layers.browser` in its own scope, and the rest is the same.
export const main = Effect.gen(function*() {
  const board = yield* make(initial)
  const other = yield* make(initial)
  yield* rename(board)
  const renamed = yield* SubscriptionRef.get(board.state)
  yield* board.undo
  const undone = yield* SubscriptionRef.get(board.state)
  // A batch is on the board it is given: the other board, made from the same model, heard none of it.
  const untouched = yield* SubscriptionRef.get(other.state)
  return { renamed, undone, untouched }
}).pipe(Effect.scoped, Effect.provide(Layers.test))

// An edit completes once it is drawn, so `main` reads the state straight after one. An input does not: `board.input`
// queues the event and returns, and the board handles it after those before it. So a program waits for what the
// input does. `SubscriptionRef.changes` starts with the value now, so the wait cannot miss a change that has landed.
// The board's zoom steps are 0.25, 0.5, 1, 2 and 4: `+` twice from 1 is 4.
export const zoomed = Effect.gen(function*() {
  const board = yield* make(initial)
  yield* board.input({ _tag: "Key", key: "+" })
  yield* board.input({ _tag: "Key", key: "+" })
  const camera = yield* SubscriptionRef.changes(board.camera).pipe(
    Stream.filter((camera) => camera.zoom === 4),
    Stream.runHead
  )
  return Option.map(camera, (now) => now.zoom)
}).pipe(Effect.scoped, Effect.provide(Layers.test))

// The host's side of shared boards: Effect's event log over a journal (in memory here), with the writer's identity.
export const layerLog = EventLog.layerEventLog.pipe(
  Layer.provide(EventJournal.layerMemory),
  Layer.provide(
    Layer.succeed(
      EventLog.Identity,
      EventLog.Identity.of({ publicKey: "docs", privateKey: Redacted.make(new Uint8Array(32)) })
    )
  )
)

// The boards' store over that log, with the log itself still in reach, beside a preset.
export const layerShared = Layer.merge(Layers.test, BoardEventLog.layer.pipe(Layer.provideMerge(layerLog)))

// A commit reaches the log after the edit returns: a fiber of the board's writes it. `events` read straight after an
// edit may not hold it yet, so this asks again until the log holds `count` of the document's events. The 10 ms between
// asks are on the Clock, so a test that keeps a `TestClock` runs it live.
export const logged = (documentId: string, count: number) =>
  BoardEventLog.events(documentId).pipe(
    Effect.repeat({ until: (events) => events.length >= count, schedule: Schedule.spaced("10 millis") })
  )

// Two boards on one document: a rename on mine reaches theirs through the log, as the two events it is.
export const sharedMain = Effect.gen(function*() {
  const mine = yield* shared(initial, "signup")
  const theirs = yield* shared(initial, "signup")
  yield* rename(mine)
  // Theirs is moved by the log, so this wait is also a wait for the log: once it shows the rename, both events are in.
  const reached = yield* SubscriptionRef.changes(theirs.state).pipe(
    Stream.filter((state) => state.model.nodes[2]?.label === "Jobs"),
    Stream.runHead
  )
  return { reached: Option.map(reached, (state) => state.model), events: yield* logged("signup", 2) }
}).pipe(Effect.scoped, Effect.provide(layerShared))

// One board, with no other to wait on: the log is asked until it holds the rename's two events.
export const soloMain = Effect.gen(function*() {
  yield* rename(yield* shared(initial, "solo"))
  return yield* logged("solo", 2)
}).pipe(Effect.scoped, Effect.provide(layerShared))
