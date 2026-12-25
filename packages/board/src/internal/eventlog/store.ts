/**
 * An event log as a board's store (`Board.Persistence`, `EventLog.layer`): each entry written to the log as its
 * document's event, the document its board's sync binds it to (`hub.ts`), and kept in memory as
 * `Board.layerPersistenceMemory` keeps it once the log took it (B18a: an entry the log refused is kept nowhere); an
 * entry made while no sync runs is kept and held, and the next sync writes it.
 */
import * as Effect from "effect/Effect"
import * as EventLog from "effect/eventlog/EventLog"
import * as Layer from "effect/Layer"
import { makeMemory, Persistence } from "../board/persistence.ts"
import { hubOf, route, write } from "./hub.ts"

/** A board's store over the event log in context. */
export const layer: Layer.Layer<Persistence, never, EventLog.EventLog> = /*#__PURE__*/ Layer.effect(
  Persistence,
  /*#__PURE__*/ Effect.gen(function*() {
    const log = yield* EventLog.EventLog
    const hub = yield* hubOf
    const memory = yield* makeMemory
    return Persistence.of({
      append: (entry) =>
        Effect.flatMap(route(hub, entry), (document) =>
          document === undefined
            ? memory.append(entry)
            : Effect.flatMap(write(hub, log, document, entry), (took) => (took ? memory.append(entry) : Effect.void))),
      entries: memory.entries
    })
  })
)
