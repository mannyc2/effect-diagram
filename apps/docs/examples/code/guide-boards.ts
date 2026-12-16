// The board's entry point: the one place that names providers. Boards made, edited and undone with no window, then
// two that share a document.
import * as BoardEventLog from "effect-diagram/Board/EventLog"
import * as Layers from "effect-diagram/Layers"
import * as Effect from "effect/Effect"
import * as EventJournal from "effect/eventlog/EventJournal"
import * as EventLog from "effect/eventlog/EventLog"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Redacted from "effect/Redacted"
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

// Two boards on one document: a rename on mine reaches theirs through the log, as the two events it is.
export const sharedMain = Effect.gen(function*() {
  const mine = yield* shared(initial, "signup")
  const theirs = yield* shared(initial, "signup")
  yield* rename(mine)
  const reached = yield* SubscriptionRef.changes(theirs.state).pipe(
    Stream.filter((state) => state.model.nodes[2]?.label === "Jobs"),
    Stream.runHead
  )
  return { reached: Option.map(reached, (state) => state.model), events: yield* BoardEventLog.events("signup") }
}).pipe(Effect.scoped, Effect.provide(layerShared))
